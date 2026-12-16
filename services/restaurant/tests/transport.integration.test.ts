import amqp from "amqplib";
import { randomUUID } from "node:crypto";
import { connectRabbitMQ, ready, stopBroker, publish, type Event } from "../src/config/rabbitmq";

async function until(check:()=>boolean|Promise<boolean>) {
  for (let i=0;i<150;i++) {
    if (await check()) return;
    await new Promise(r=>setTimeout(r,50));
  }
  throw Error("Condition not met");
}

test("confirm, unroutable return, delayed redelivery and poison quarantine on RabbitMQ",async()=>{
  const url=process.env.RABBITMQ_URL || "";
  if (!/^amqp:\/\/[^@]+@127\.0\.0\.1:5672$/.test(url)) throw Error("Requires loopback lab broker");
  const queue="lab."+randomUUID();
  process.env.PAYMENT_QUEUE=queue;
  process.env.ORDER_READY_QUEUE=queue+".ready";
  const conn=await amqp.connect(url);
  const channel=await conn.createChannel();
  let calls=0;
  const loop=connectRabbitMQ(queue,async()=>{
    calls++;
    if(calls===1) throw Error("injected transient failure");
  });
  try {
    await until(ready);
    const event:Event={id:randomUUID(),version:1,type:"TEST",correlationId:randomUUID(),data:{orderId:"fixture"}};
    await expect(publish(queue+".missing",event)).rejects.toThrow("publish failed");
    await publish(queue,event);
    await until(()=>calls===2);
    channel.sendToQueue(queue,Buffer.from("invalid json"));
    await until(async()=> (await channel.checkQueue(queue+".dlq")).messageCount===1);
    expect(calls).toBe(2);

  } finally {
    await stopBroker();
    await loop;
    await conn.close();
  }
  expect(ready()).toBe(false);
},20000);
