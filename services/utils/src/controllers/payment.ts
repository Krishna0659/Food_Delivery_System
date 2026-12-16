import { createHmac, timingSafeEqual } from "node:crypto";
import { Request, Response } from "express";
import axios from "axios";
import { razorpay } from "../config/razorpay.js";
import { verifyRazorpaySignature } from "../config/verifyRazorpay.js";
import { publishPaymentSuccess } from "../config/payment.producer.js";

export const createRazorpayOrder = async (req: Request, res: Response) => {
  const { orderId } = req.body;
    if (typeof orderId !== "string" || !/^[a-f0-9]{24}$/.test(orderId)) return res.sendStatus(400);

  const { data } = await axios.get(
    `${process.env.RESTAURANT_SERVICE}/api/order/payment/${orderId}`,
    {
      timeout: 4000, headers: {
        authorization: req.get("authorization") || "",
        "x-checkout": "1",
        "x-internal-key": process.env.INTERNAL_SERVICE_KEY,
      },
    }
  );

  if (data.paymentMethod !== "razorpay") return res.sendStatus(409);
  const razorpayOrder = await razorpay.orders.create({
    amount: Math.round(data.amount * 100),
    currency: "INR",
    receipt: orderId,
  });

  res.json({
    razorpayOrderId: razorpayOrder.id,
    key: process.env.RAZORPAY_KEY_ID,
  });
};

export const verifyRazorpayPayment = async (req: Request, res: Response) => {
  const {
    razorpay_order_id,
    razorpay_payment_id,
    razorpay_signature,
    orderId,
  } = req.body;

  const isValid = verifyRazorpaySignature(
    razorpay_order_id,
    razorpay_payment_id,
    razorpay_signature
  );

  if (!isValid) {
    return res.status(400).json({
      message: "Payment verification failed",
    });
  }

  const [payment, providerOrder] = await Promise.all([
    razorpay.payments.fetch(razorpay_payment_id), razorpay.orders.fetch(razorpay_order_id),
  ]);
  if (payment.status !== "captured" || payment.order_id !== razorpay_order_id ||
      providerOrder.receipt !== orderId || payment.currency !== "INR" ||
      Number(providerOrder.amount) !== Number(payment.amount)) return res.sendStatus(400);
  await publishPaymentSuccess({
    amount: Number(payment.amount), currency: payment.currency,
    orderId,
    paymentId: razorpay_payment_id,
    provider: "razorpay",
  });

  res.json({
    message: "Payment verified successfully",
  });
};

import dotenv from "dotenv";

dotenv.config();

import Stripe from "stripe";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
  timeout: 5000, maxNetworkRetries: 0,
  ...(process.env.NODE_ENV === "test" && process.env.STRIPE_SECRET_KEY === "sk_test_foodflow"
    ? { host: "provider", port: 8081, protocol: "http" as const } : {}),
});

export const payWithStripe = async (req: Request, res: Response) => {
  try {
    const { orderId } = req.body;
    if (typeof orderId !== "string" || !/^[a-f0-9]{24}$/.test(orderId)) return res.sendStatus(400);

    const { data } = await axios.get(
      `${process.env.RESTAURANT_SERVICE}/api/order/payment/${orderId}`,
      {
        timeout: 4000, headers: {
        authorization: req.get("authorization") || "",
        "x-checkout": "1",
          "x-internal-key": process.env.INTERNAL_SERVICE_KEY,
        },
      }
    );

    if (data.paymentMethod !== "stripe") return res.sendStatus(409);
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      mode: "payment",

      line_items: [
        {
          price_data: {
            currency: "inr",
            product_data: {
              name: "FoodFlow order",
            },
            unit_amount: Math.round(data.amount * 100),
          },
          quantity: 1,
        },
      ],

      metadata: {
        orderId,
      },

      success_url: `${process.env.FRONTEND_URL}/ordersuccess?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${process.env.FRONTEND_URL}/checkout`,
    }, { idempotencyKey: "checkout-" + orderId });

    res.json({
      url: session.url,
    });
  } catch (error) {
    res.status(500).json({
      message: "stripe payment failed",
    });
  }
};

export const verifyStripe = async (req: Request, res: Response) => {
  const { sessionId } = req.body;

  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);

    if (!session || session.payment_status !== "paid" || session.currency !== "inr" || !session.amount_total) {
      return res.status(400).json({
        message: "Payment verifcation failed",
      });
    }

    const orderId = session.metadata?.orderId;

    if (!orderId) {
      return res.status(400).json({
        message: "orderid not found in stripe session",
      });
    }

    await publishPaymentSuccess({
      orderId,
      paymentId: sessionId, amount: session.amount_total, currency: "INR",
      provider: "stripe",
    });

    res.json({
      message: "payment verified successfully",
    });
  } catch (error) {
    res.status(500).json({
      message: "stripe payment failed",
    });
  }
};

export const webhook = async (req: Request, res: Response) => {
  if (!process.env.STRIPE_WEBHOOK_SECRET) return res.sendStatus(503);
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(req.body, req.get("stripe-signature") || "", process.env.STRIPE_WEBHOOK_SECRET);
  } catch { return res.sendStatus(400); }
  if (event.type !== "checkout.session.completed" && event.type !== "checkout.session.async_payment_succeeded")
    return res.sendStatus(204);
  const session = event.data.object;
  if (session.payment_status !== "paid") return res.sendStatus(204);
  if (!session.metadata?.orderId || session.currency !== "inr" || !session.amount_total) return res.sendStatus(400);
  await publishPaymentSuccess({ orderId: session.metadata.orderId, paymentId: session.id,
    provider: "stripe", amount: session.amount_total, currency: "INR" });
  res.sendStatus(204);
};

export const razorWebhook = async (req: Request, res: Response) => {
  const key = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!key) return res.sendStatus(503);
  const sig = req.get("x-razorpay-signature") || "";
  if (!Buffer.isBuffer(req.body) || !/^[a-f0-9]{64}$/.test(sig) ||
      !timingSafeEqual(createHmac("sha256", key).update(req.body).digest(), Buffer.from(sig,"hex")))
    return res.sendStatus(400);
  let body;
  try { body = JSON.parse(req.body.toString()); } catch { return res.sendStatus(400); }
  if (body?.event !== "payment.captured") return res.sendStatus(204);
  const payment = body.payload?.payment?.entity;
  if (payment?.status !== "captured" || payment.currency !== "INR" || !payment.id || !payment.order_id)
    return res.sendStatus(400);
  const order = await razorpay.orders.fetch(payment.order_id);
  if (!order.receipt || Number(order.amount) !== payment.amount) return res.sendStatus(400);
  await publishPaymentSuccess({ orderId:order.receipt, paymentId:payment.id, amount:payment.amount,
    currency:"INR", provider:"razorpay" });
  res.sendStatus(204);
};
