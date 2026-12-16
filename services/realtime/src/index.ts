import { createAdapter } from "@socket.io/redis-adapter";
import { createClient } from "redis";
import { observe } from "./observe.js";
import express from "express";
import dotenv from "dotenv";
import cors from "cors";
import http from "http";
import { initSocket } from "./socket.js";
import internalRoute from "./routes/internal.js";

dotenv.config();

const app = express();
observe(app);

app.use(cors());
app.get("/ready", (_,res) => res.sendStatus(200));
app.use(express.json());

app.use("/api/v1/internal", internalRoute);

const server = http.createServer(app);

const io = initSocket(server);
if (process.env.REDIS_URL) {
  const pub = createClient({ url: process.env.REDIS_URL });
  const sub = pub.duplicate();
  for (const client of [pub, sub]) client.on("error", () => console.warn(JSON.stringify({action:"redis_unavailable"})));
  await Promise.all([pub.connect(), sub.connect()]);
  io.adapter(createAdapter(pub,sub));
  process.once("SIGTERM", () => {
    io.close();
    pub.destroy(); sub.destroy();
  });
}

server.listen(process.env.PORT, () => {
  console.log(`Realtime service is running port ${process.env.PORT}`);
});
