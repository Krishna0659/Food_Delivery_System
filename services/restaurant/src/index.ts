import { Outbox } from "./config/order.publisher.js";
import axios from "axios";
import { observe } from "./observe.js";
import mongoose from "mongoose";
import { relay } from "./config/order.publisher.js";
import express from "express";
import connectDB from "./config/db.js";
import dotenv from "dotenv";
import restaurantRoutes from "./routes/restaraunt.js";
import itemRoutes from "./routes/menuitem.js";
import cartRoutes from "./routes/cart.js";
import addressRoutes from "./routes/address.js";
import orderRoutes from "./routes/order.js";
import cors from "cors";
import { connectRabbitMQ, ready, stopBroker } from "./config/rabbitmq.js";
import { applyPayment } from "./config/payment.consumer.js";

dotenv.config();
axios.defaults.timeout = 5000;
await connectDB();
if (!process.env.INTERNAL_SERVICE_KEY) throw Error("Missing internal key");
const broker = connectRabbitMQ(process.env.PAYMENT_QUEUE!, applyPayment);
const abort = new AbortController();
const worker = relay(abort.signal);



const app = express();
observe(app);

app.use(cors());

app.use(express.json());

const PORT = process.env.PORT || 5001;

app.use("/api/restaurant", restaurantRoutes);
app.use("/api/item", itemRoutes);
app.use("/api/cart", cartRoutes);
app.use("/api/address", addressRoutes);
app.use("/api/order", orderRoutes);

app.get("/workflow-metrics", async (_, res) => {
  const oldest = await Outbox.findOne({sent:null,dead:null}).sort({createdAt:1}).lean();
  const lag = oldest ? (Date.now()-oldest.createdAt.getTime())/1000 : 0;
  const dead = await Outbox.countDocuments({dead:true});
  res.type("text/plain").send("outbox_oldest_seconds "+lag+"\n"+"outbox_dead "+dead+"\n");
});
app.get("/ready", (_, res) => res.sendStatus(mongoose.connection.readyState === 1 && ready() ? 200 : 503));
const server = app.listen(PORT, () => {
  console.log(`Restaurant service is running on port ${PORT}`);

});

async function shutdown() {
  await new Promise<void>(resolve => server.close(() => resolve()));
  abort.abort(); await worker;
  await stopBroker(); await broker;
  await mongoose.disconnect();
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
