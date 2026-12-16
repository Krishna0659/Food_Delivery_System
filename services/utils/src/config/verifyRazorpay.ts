import crypto from "crypto";

export const verifyRazorpaySignature = (
  orderId: string,
  paymentId: string,
  signature: string
) => {
  const body = `${orderId}|${paymentId}`;

  const expectedSignature = crypto
    .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET!)
    .update(body)
    .digest("hex");

  return typeof signature === "string" && /^[0-9a-f]{64}$/.test(signature) &&
    crypto.timingSafeEqual(Buffer.from(expectedSignature), Buffer.from(signature));
};
