import axios from "axios";
import { observe } from "./observe.js";
import mongoose from "mongoose";
import express from "express";
import dotenv from "dotenv";
import connectDB from "./config/db.js";
import cors from "cors";
import riderRoutes from "./routes/rider.js";
import { connectRabbitMQ, ready, stopBroker } from "./config/rabbitmq.js";
import { notify } from "./config/orderReady.consumer.js";

dotenv.config();
axios.defaults.timeout = 5000;
await connectDB();
if (!process.env.INTERNAL_SERVICE_KEY) throw Error("Missing internal key");
const broker = connectRabbitMQ(process.env.ORDER_READY_QUEUE!, notify);




const app = express();
observe(app);
app.use(express.json());
app.use(cors());

app.use("/api/rider", riderRoutes);

app.get("/ready", (_, res) => res.sendStatus(mongoose.connection.readyState === 1 && ready() ? 200 : 503));
const server = app.listen(process.env.PORT, () => {
  console.log(`Rider service is running on port ${process.env.PORT}`);

});

async function shutdown() {
  await new Promise<void>(resolve => server.close(() => resolve()));
  
  await stopBroker(); await broker;
  await mongoose.disconnect();
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
