import express from "express";
import request from "supertest";
import Stripe from "stripe";
jest.mock("../src/config/payment.producer", () => ({publishPaymentSuccess:jest.fn()}));
jest.mock("../src/config/razorpay", () => ({razorpay:{}}));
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
