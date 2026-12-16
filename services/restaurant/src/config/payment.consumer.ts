import mongoose, { Schema } from "mongoose";
import type { RequestHandler } from "express";
import Order from "../models/Order.js";
import type { Event } from "./rabbitmq.js";
import { enqueue } from "./order.publisher.js";
import { createHash } from "node:crypto";

const Receipt = mongoose.model("Receipt", new Schema({
  _id: String, orderId: { type: String, unique: true }, amount: Number, provider: String, applied: Date,
}));

export const record: RequestHandler = async (req, res) => {
  if (!process.env.INTERNAL_SERVICE_KEY || req.get("x-internal-key") !== process.env.INTERNAL_SERVICE_KEY)
    return res.sendStatus(403);
  const { orderId, provider, paymentId, amount, currency } = req.body;
  if (typeof orderId !== "string" || !/^[a-f0-9]{24}$/.test(orderId) ||
      !["stripe", "razorpay"].includes(provider) || typeof paymentId !== "string" ||
      !paymentId || !Number.isSafeInteger(amount) || amount <= 0 || currency !== "INR")
    return res.sendStatus(400);
  const id = createHash("sha256").update(provider + ":" + paymentId).digest("hex");
  const accepted = await mongoose.connection.transaction(async session => {
    const existing = await Receipt.findById(id).session(session);
    if (existing) return existing.orderId === orderId && existing.amount === amount;
    const order = await Order.findOne({ _id: orderId, status: "placed", paymentStatus: "pending",
      paymentMethod: provider, expiresAt: { $gt: new Date() } }).session(session);
    if (!order || Math.round(order.totalAmount * 100) !== amount) return false;
    await Receipt.create([{ _id: id, orderId, amount, provider }], { session });
    await Order.updateOne({ _id: orderId }, { $unset: { expiresAt: 1 }, $set: { settling: true } }, { session });
    await enqueue(session, process.env.PAYMENT_QUEUE!, "PAYMENT_SUCCESS", { orderId }, id);
    return true;
  });
  res.sendStatus(accepted ? 202 : 409);
};

export async function applyPayment(event: Event) {
  if (event.type !== "PAYMENT_SUCCESS" || typeof event.data.orderId !== "string") throw Error("schema");
  await mongoose.connection.transaction(async session => {
    const receipt = await Receipt.findOne({ _id: event.id, orderId: event.data.orderId }).session(session);
    if (!receipt?.orderId) throw Error("unknown receipt");
    if (receipt.applied) return;
    const order = await Order.findOneAndUpdate({ _id: receipt.orderId, status: "placed",
      paymentStatus: "pending", settling: true }, { $set: { paymentStatus: "paid", settling: false } },
      { session, new: true });
    if (!order) throw Error("state conflict");
    receipt.applied = new Date();
    await receipt.save({ session });
    await enqueue(session, "socket", "order:new", {
      event: "order:new", room: "restaurant:" + order.restaurantId, payload: { orderId: receipt.orderId },
    }, "notify:" + event.id, event.correlationId);
  });
}
