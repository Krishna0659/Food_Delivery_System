import axios from "axios";
import { Rider } from "../model/Rider.js";
import type { Event } from "./rabbitmq.js";

export async function notify(event: Event) {
  if (event.type !== "ORDER_READY_FOR_RIDER") throw Error("schema");
  const { orderId, restaurantId, location } = event.data;
  const riders = await Rider.find({ isAvailble: true, isVerified: true,
    location: { $near: { $geometry: location, $maxDistance: 500 } } }).limit(30);
  if (!riders.length) throw Error("No available riders");
  for (const rider of riders) {
    await axios.post(process.env.REALTIME_SERVICE + "/api/v1/internal/emit", {
      event: "order:available", room: "user:" + rider.userId,
      payload: { orderId, restaurantId, eventId: event.id },
    }, { timeout: 3000, headers: { "x-internal-key": process.env.INTERNAL_SERVICE_KEY } });
  }
}
