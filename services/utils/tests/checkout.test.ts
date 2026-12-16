import express from "express";
import request from "supertest";
import crypto from "node:crypto";
const mockPublish = jest.fn();
const mockGet = jest.fn();
const mockStripe = { create: jest.fn(), retrieve: jest.fn() };
const mockOrders = { create: jest.fn(), fetch: jest.fn() };
const mockPayment = jest.fn();
jest.mock("stripe", () => jest.fn(() => ({ checkout: { sessions: mockStripe } })));
jest.mock("axios", () => ({ get: mockGet }));
jest.mock("../src/config/razorpay", () => ({ razorpay: { orders: mockOrders, payments: { fetch: mockPayment } } }));
jest.mock("../src/config/payment.producer", () => ({ publishPaymentSuccess: mockPublish }));
import routes from "../src/routes/payment";
const app = express().use(express.json()).use(routes);
const orderId = "0123456789abcdef01234567";
beforeEach(() => jest.clearAllMocks());
test("checkout uses trusted minor units", async () => {
  mockGet.mockResolvedValueOnce({ data: { amount: 12.34, paymentMethod: "stripe" } });
  mockStripe.create.mockResolvedValue({ url: "https://example.invalid" });
  await request(app).post("/stripe/create").send({ orderId }).expect(200);
  expect(mockStripe.create.mock.calls[0][0].line_items[0].price_data.unit_amount).toBe(1234);
  mockGet.mockResolvedValueOnce({ data: { amount: 12.34, paymentMethod: "razorpay" } });
  mockOrders.create.mockResolvedValue({ id: "fixture" });
  await request(app).post("/create").send({ orderId }).expect(200);
  expect(mockOrders.create).toHaveBeenCalledWith({ amount: 1234, currency: "INR", receipt: orderId });
});
test.each(["unpaid","paid"])("Stripe %s", async payment_status => {
  mockStripe.retrieve.mockResolvedValue({ payment_status, amount_total: 1234, currency: "inr", metadata: { orderId } });
  await request(app).post("/stripe/verify").send({ sessionId: "fixture" }).expect(payment_status === "paid" ? 200 : 400);
  expect(mockPublish).toHaveBeenCalledTimes(payment_status === "paid" ? 1 : 0);
});
test("captured Razorpay payment must belong to this order", async () => {
  process.env.RAZORPAY_KEY_SECRET = "fixture";
  const body = { orderId, razorpay_payment_id: "p", razorpay_order_id: "o",
    razorpay_signature: crypto.createHmac("sha256","fixture").update("o|p").digest("hex") };
  mockPayment.mockResolvedValue({ status:"captured", order_id:"o", currency:"INR", amount:1234 });
  mockOrders.fetch.mockResolvedValue({ receipt: orderId, amount:1234 });
  await request(app).post("/verify").send({ ...body, orderId:"other" }).expect(400);
  expect(mockPublish).not.toHaveBeenCalled();
  await request(app).post("/verify").send(body).expect(200);
  expect(mockPublish).toHaveBeenCalledTimes(1);
});
