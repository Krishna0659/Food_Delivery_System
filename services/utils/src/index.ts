import axios from "axios";
import { observe } from "./observe.js";
import { webhook, razorWebhook } from "./controllers/payment.js";
import express from "express";
import dotenv from "dotenv";
import cloudinary from "cloudinary";
import cors from "cors";
import uploadRoutes from "./routes/cloudinary.js";
import paymentRoutes from "./routes/payment.js";

dotenv.config();
axios.defaults.timeout = 5000;



const app = express();
observe(app);

app.use(cors());
app.post("/api/payment/razorpay/webhook", express.raw({type:"application/json",limit:"128kb"}), razorWebhook);
app.post("/api/payment/stripe/webhook", express.raw({type:"application/json",limit:"128kb"}), webhook);

app.use("/api/payment", express.json({ limit: "32kb" }));
app.use(express.json({ limit: "3mb" }));
app.use(express.urlencoded({ limit: "3mb", extended: true }));

const { CLOUD_NAME, CLOUD_API_KEY, CLOUD_SECRET_KEY } = process.env;

if (!CLOUD_NAME || !CLOUD_API_KEY || !CLOUD_SECRET_KEY) {
  throw new Error("Missing Cloudinary environment variables");
}

cloudinary.v2.config({
  cloud_name: CLOUD_NAME,
  api_key: CLOUD_API_KEY,
  api_secret: CLOUD_SECRET_KEY,
});

app.use("/api", uploadRoutes);
app.use("/api/payment", paymentRoutes);

const PORT = process.env.PORT || 5002;

app.get("/ready", (_, res) => res.sendStatus(200));
const server = app.listen(PORT, () => {
  console.log(`Utils service is running on port ${PORT}`);
});

process.once("SIGTERM", () => server.close());
