import amqp from "amqplib";
import { randomUUID } from "node:crypto";

export interface Event {
  id: string;
  version: 1;
  correlationId: string;
  type: string;
  data: Record<string, any>;
}

let active: amqp.ConfirmChannel | undefined;
let stopping = false;
export const brokerStats = { retries: 0, dead: 0 };
let inflight = 0;
let close = async () => {};
const returns = new Set<string>();
export const ready = () => !!active && !stopping;

export async function publish(queue: string, event: Event, attempt = 0) {
  const ch = active;
  if (!ch || stopping) throw Error("broker offline");
  const key = randomUUID();
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      void ch.close().catch(() => {});
      reject(Error("confirm deadline"));
    }, 5000);
    try {
      const dead = queue.endsWith(".dlq");
      ch.publish(dead ? queue.slice(0,-4) + ".dead" : "", dead ? "dead" : queue, Buffer.from(JSON.stringify(event)), {
        persistent: true, mandatory: true, messageId: key,
        correlationId: event.correlationId, headers: { attempt },
      }, (err: unknown) => {
        clearTimeout(timer);
        if (returns.delete(key) || err) reject(Error("publish failed"));
        else resolve();
      });
    } catch (e) { clearTimeout(timer); reject(e); }
  });
}

export async function connectRabbitMQ(queue: string, handler: (event: Event) => Promise<void>) {
  const delays = [1000, 3000, 8000, 20000];
  let failures = 0;
  while (!stopping) {
    let connection: Awaited<ReturnType<typeof amqp.connect>> | undefined;
    try {
      connection = await amqp.connect(process.env.RABBITMQ_URL!, { timeout: 5000 });
      const conn = connection;
      conn.on("error", () => {});
      let done!: () => void;
      const disconnected = new Promise<void>(resolve => { done = resolve; });
      conn.once("close", done);
      const ch = await conn.createConfirmChannel();
      ch.on("error", () => {});
      ch.once("close", done);
      ch.on("return", msg => returns.add(msg.properties.messageId));
      for (const name of new Set([queue,process.env.PAYMENT_QUEUE!,process.env.ORDER_READY_QUEUE!])) {
        await ch.assertQueue(name, { durable: true });
      }
      await ch.assertExchange(queue + ".dead", "direct", { durable: true });
      await ch.assertQueue(queue + ".dlq", { durable: true });
      await ch.bindQueue(queue + ".dlq", queue + ".dead", "dead");
      for (const delay of delays) {
        await ch.assertQueue(queue + ".retry." + delay, {
          durable: true, messageTtl: delay, deadLetterExchange: "", deadLetterRoutingKey: queue,
        });
      }
      await ch.prefetch(8);
      active = ch;
      const sub = await ch.consume(queue, msg => {
        if (!msg) { done(); return; }
        inflight++;
        const processOne = async () => {
          const attempt = Number(msg.properties.headers?.attempt || 0);
          let event: Event | undefined;
          try {
            event = JSON.parse(msg.content.toString());
            if (!event?.id || event.version !== 1 || !event.data?.orderId) throw Error("schema");
            await handler(event);
          } catch {
            const delay = delays[attempt];
            const retry = event?.version === 1 && event.id && event.data?.orderId && delay;
            if (retry) brokerStats.retries++; else brokerStats.dead++;
            console.info(JSON.stringify({ action: retry ? "retry" : "dead", queue, attempt }));
            if (retry && event) {
              await new Promise(r => setTimeout(r, Math.random() * 300));
              await publish(queue + ".retry." + delay, event, attempt + 1);
            } else {
              await publish(queue + ".dlq", event || {
                id: randomUUID(), version: 1, type: "INVALID", correlationId: randomUUID(),
                data: { raw: msg.content.toString("base64") },
              });
            }
          }
          ch.ack(msg);
        };
        void processOne().catch(done).finally(() => { inflight--; });
      });
      failures = 0;
      close = async () => {
        await ch.cancel(sub.consumerTag).catch(() => {});
        for (let i = 0; inflight && i < 100; i++) await new Promise(r => setTimeout(r, 100));
        done();
      };
      if (stopping) done();
      await disconnected;
    } catch { console.warn(JSON.stringify({ action: "broker_reconnect" })); }
    finally {
      active = undefined;
      await connection?.close().catch(() => {});
      returns.clear();
    }
    if (!stopping) await new Promise(r => setTimeout(r, Math.random() * Math.min(10000, 500 * 2 ** failures++)));
  }
}

export async function stopBroker() {
  stopping = true;
  await close();
}
