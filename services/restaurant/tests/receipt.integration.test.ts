import express from "express";
import request from "supertest";
import mongoose from "mongoose";
import Order from "../src/models/Order";
import { record, applyPayment } from "../src/config/payment.consumer";
import { Outbox } from "../src/config/order.publisher";

const app = express();
app.use(express.json());
app.post("/receipt", record);
beforeAll(async () => {
  const uri = process.env.MONGO_TEST_URI;
  if (!uri || !/^mongodb:\/\/127\.0\.0\.1:\d+\/restaurant_test\?replicaSet=rs0$/.test(uri))
    throw Error("Requires isolated replica set");
  await mongoose.connect(uri.replace("restaurant_test","receipts_test"), { family: 4 });
  await Promise.all(Object.values(mongoose.models).map(m => m.init()));
});
afterAll(async () => {
  try { if (mongoose.connection.name === "receipts_test") await mongoose.connection.dropDatabase(); }
  finally { await mongoose.disconnect(); }
});

test("durable handoff survives duplicate verification and missing consumer ack", async () => {
  const id = new mongoose.Types.ObjectId();
  await Order.collection.insertOne({ _id: id, status: "placed", paymentStatus: "pending",
    restaurantId: "test", totalAmount: 45, paymentMethod: "stripe", expiresAt: new Date(Date.now()+60000) });
  const send = (amount: number) => request(app).post("/receipt")
    .set("x-internal-key", process.env.INTERNAL_SERVICE_KEY!)
    .send({ provider: "stripe", orderId: String(id), paymentId: "fixture", amount, currency: "INR" });
  await send(1).expect(409);
  await send(4500).expect(202);
  await send(4500).expect(202);
  expect(await Outbox.countDocuments()).toBe(1);
  const event = (await Outbox.findOne())!.envelope;
  await applyPayment(event);
  await applyPayment(event);
  expect((await Order.findById(id))?.paymentStatus).toBe("paid");
  expect(await Outbox.countDocuments({ destination: "socket", sent: null })).toBe(1);
});
