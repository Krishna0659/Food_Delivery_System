import { createHmac } from "node:crypto";
import express from "express";
import request from "supertest";
import Stripe from "stripe";
jest.mock("../src/config/payment.producer", () => ({publishPaymentSuccess:jest.fn()}));
jest.mock("../src/config/razorpay", () => ({razorpay:{orders:{fetch:jest.fn()}}}));
test("Stripe raw body verification binds the signed payment",async()=>{
  process.env.STRIPE_SECRET_KEY="sk_test_fixture";
  process.env.STRIPE_WEBHOOK_SECRET="fixture";
  const { webhook } = await import("../src/controllers/payment");
  const { publishPaymentSuccess } = await import("../src/config/payment.producer");
  const app=express().post("/",express.raw({type:"application/json"}),webhook);
  const payload=JSON.stringify({type:"checkout.session.completed",data:{object:{
    id:"cs_fixture",payment_status:"paid",amount_total:30700,currency:"inr",metadata:{orderId:"test"}
  }}});
  const stripe=new Stripe("sk_test_fixture");
  const signature=stripe.webhooks.generateTestHeaderString({payload,secret:"fixture"});
  const send=(body:string)=>request(app).post("/").set("Content-Type","application/json")
    .set("stripe-signature",signature).send(body);
  await send(payload+" ").expect(400);
  expect(publishPaymentSuccess).not.toHaveBeenCalled();
  await send(payload).expect(204);
  expect(publishPaymentSuccess).toHaveBeenCalledWith({provider:"stripe",paymentId:"cs_fixture",
    orderId:"test",amount:30700,currency:"INR"});
});

test("Razorpay accepts only signed captured payments bound to a receipt", async()=>{
  process.env.RAZORPAY_WEBHOOK_SECRET="local-fixture";
  process.env.STRIPE_SECRET_KEY="sk_test_fixture";
  const { razorWebhook }=await import("../src/controllers/payment");
  const { razorpay }=await import("../src/config/razorpay");
  (razorpay.orders.fetch as jest.Mock).mockResolvedValue({receipt:"fixture",amount:400});
  const app=express().post("/",express.raw({type:"application/json"}),razorWebhook);
  const body=JSON.stringify({event:"payment.captured",payload:{payment:{entity:{
    id:"p",order_id:"o",currency:"INR",amount:400,status:"captured"
  }}}});
  const sig=createHmac("sha256","local-fixture").update(body).digest("hex");
  const post=(s:string)=>request(app).post("/").set("Content-Type","application/json").set("x-razorpay-signature",s).send(body);
  await post("a".repeat(64)).expect(400);
  expect(razorpay.orders.fetch).not.toHaveBeenCalled();
  await post(sig).expect(204);
  expect(razorpay.orders.fetch).toHaveBeenCalledWith("o");
});
