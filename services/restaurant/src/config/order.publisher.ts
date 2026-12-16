import mongoose, { Schema, type ClientSession } from "mongoose";
import { randomUUID } from "node:crypto";
import axios from "axios";
import { publish, ready, type Event } from "./rabbitmq.js";

const schema = new Schema({
  _id: String, destination: String, envelope: Schema.Types.Mixed,
  next: { type: Date, default: Date.now }, attempts: { type: Number, default: 0 },
  lease: String, sent: Date, dead: Boolean,
}, { timestamps: true });
schema.index({ next: 1 });
schema.index({ sent: 1, dead: 1, createdAt: 1 });
export const Outbox = mongoose.model("Outbox", schema);

export async function enqueue(session: ClientSession, destination: string, type: string,
  data: Record<string, unknown>, id = String(randomUUID()), correlationId = id) {
  const envelope: Event = { id, version: 1, correlationId, type, data };
  await Outbox.create([{ _id: id, envelope, destination }], { session });
}

export async function dispatch() {
  const lease = randomUUID();
  const job = await Outbox.findOneAndUpdate({ next: { $lte: new Date() } },
    { $set: { next: new Date(Date.now() + 30000), lease } }, { sort: { next: 1 }, new: true });
  if (!job) return false;
  const filter = { _id: job._id, lease };
  try {
    if (job.destination === "socket") {
      await axios.post(process.env.REALTIME_SERVICE + "/api/v1/internal/emit", job.envelope.data, {
        timeout: 3000, headers: { "x-internal-key": process.env.INTERNAL_SERVICE_KEY,
          "x-correlation-id": job.envelope.correlationId },
      });
    } else {
      if (!ready()) throw Error("offline");
      await publish(job.destination!, job.envelope);
    }
    await Outbox.updateOne(filter, { $unset: { next: 1, lease: 1 }, $set: { sent: new Date() } });
  } catch {
    const n = job.attempts + 1;
    const delay = Math.min(60000, 500 * 2 ** n) + Math.random() * 500;
    await Outbox.updateOne(filter, n >= 15
      ? { $unset: { next: 1, lease: 1 }, $set: { dead: true, attempts: n } }
      : { $unset: { lease: 1 }, $set: { attempts: n, next: new Date(Date.now() + delay) } });
  }
  return true;
}

export async function relay(signal: AbortSignal) {
  while (!signal.aborted) {
    try { if (await dispatch()) continue; }
    catch { console.error(JSON.stringify({ action: "relay_error" })); }
    await new Promise(r => setTimeout(r, 200));
  }
}
