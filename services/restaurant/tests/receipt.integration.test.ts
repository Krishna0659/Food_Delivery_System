import jwt from "jsonwebtoken";
import Restaurant from "../src/models/Restaurant";
import express from "express";
import request from "supertest";
import mongoose from "mongoose";
import Order from "../src/models/Order";
import routes from "../src/routes/order";
import { record, applyPayment } from "../src/config/payment.consumer";
import { Outbox } from "../src/config/order.publisher";

const app = express();
app.use(express.json());
app.post("/receipt", record);
app.use("/api/order",routes);
beforeAll(async () => {
  const uri = process.env.MONGO_TEST_URI;
  if (!uri || !/^mongodb:\/\/127\.0\.0\.1:\d+\/restaurant_test\?replicaSet=rs0$/.test(uri))
    throw Error("Requires isolated replica set");
  await mongoose.connect(uri.replace("restaurant_test","receipts_test"), { runtimeAdapters: { os: require("node:os") }, family: 4 });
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

test("concurrent assignments have one winner and stale pickup requests cannot deliver",async()=>{
  const id = new mongoose.Types.ObjectId();
  await Order.collection.insertOne({ _id:id, status:"ready_for_rider", paymentStatus:"paid",
    restaurantId:"test", userId:"owner", riderId:null });
  const put=(path:string,riderId:string,expectedStatus?:string)=>request(app)
    .put("/api/order/"+path).set("x-internal-key",process.env.INTERNAL_SERVICE_KEY!)
    .send({orderId:String(id),riderId,expectedStatus});
  const results=await Promise.all(["a","b"].map(r=>put("assign/rider",r)));
  expect(results.map(r=>r.status).sort()).toEqual([200,409]);
  const winner=(await Order.findById(id))!.riderId!;
  await put("update/status/rider","wrong","rider_assigned").expect(404);
  await put("update/status/rider",winner,"rider_assigned").expect(200);
  await put("update/status/rider",winner,"rider_assigned").expect(409);
  await put("update/status/rider",winner,"picked_up").expect(200);
  expect((await Order.findById(id))!.status).toBe("delivered");
});

test("seller cannot skip preparation or change another restaurant's order", async () => {
  const rest = new mongoose.Types.ObjectId(), id = new mongoose.Types.ObjectId();
  await Restaurant.collection.insertOne({ _id:rest, ownerId:"seller", autoLocation:{type:"Point",coordinates:[77,28]} });
  await Order.collection.insertOne({_id:id,restaurantId:String(rest),userId:"buyer",paymentStatus:"paid",status:"placed"});
  const change=(status:string, owner="seller")=>request(app).put("/api/order/"+id)
    .set("Authorization","Bearer "+jwt.sign({user:{_id:owner,role:"seller"}},process.env.JWT_SEC!)).send({status});
  await change("accepted","other").expect(401);
  await change("ready_for_rider").expect(409);
  for (const status of ["accepted","preparing","ready_for_rider"]) {
    const res=await change(status).expect(200);
    expect(res.body.order.status).toBe(status);
  }
  expect(await Outbox.countDocuments({"envelope.type":"ORDER_READY_FOR_RIDER"})).toBe(1);
});
