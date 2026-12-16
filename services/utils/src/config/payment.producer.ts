import axios from "axios";

// The order service owns the durable receipt and the RabbitMQ outbox.
export async function publishPaymentSuccess(payload: {
  orderId: string; paymentId: string; provider: "stripe" | "razorpay"; amount: number; currency: string;
}) {
  await axios.post(process.env.RESTAURANT_SERVICE + "/api/order/receipt", payload, {
    timeout: 4000, headers: { "x-internal-key": process.env.INTERNAL_SERVICE_KEY },
  });
}
