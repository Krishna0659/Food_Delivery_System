import mongoose from "mongoose";
import axios from "axios";
import { Rider } from "../model/Rider.js";
import type { Event } from "./rabbitmq.js";

const Inbox = mongoose.model("OfferInbox", new mongoose.Schema({
  _id: String, sent: [String], complete: Date,
}));

export async function notify(event: Event) {
  if (event.type !== "ORDER_READY_FOR_RIDER") throw Error("schema");
  const { orderId, restaurantId, location } = event.data;
  const entry = await Inbox.findOneAndUpdate({_id:event.id},{$setOnInsert:{sent:[]}},
    {upsert:true,new:true});
  if (!entry) throw Error("inbox unavailable");
  if (entry.complete) return;
  const riders = await Rider.find({ isAvailble: true, isVerified: true,
    location: { $near: { $geometry: location, $maxDistance: 500 } } }).limit(30);
  if (!riders.length) throw Error("No available riders");
  for (const rider of riders) {
    if (entry.sent.includes(rider.userId)) continue;
    await axios.post(process.env.REALTIME_SERVICE + "/api/v1/internal/emit", {
      event: "order:available", room: "user:" + rider.userId,
      payload: { orderId, restaurantId, eventId: event.id },
    }, { timeout: 3000, headers: { "x-internal-key": process.env.INTERNAL_SERVICE_KEY } });
    await Inbox.updateOne({_id:event.id},{$addToSet:{sent:rider.userId}});
  }
  await Inbox.updateOne({_id:event.id},{$set:{complete:new Date()}});
}
