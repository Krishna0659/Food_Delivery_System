import mongoose from "mongoose";
import express from "express";
import dotenv from "dotenv";
import connectDB from "./config/db.js";
import authRoute from "./routes/auth.js";
import cors from "cors";

dotenv.config();
await connectDB();



const app = express();

app.use(cors());

app.use(express.json());

app.use("/api/auth", authRoute);

const PORT = process.env.PORT || 5000;

app.get("/ready", (_, res) => res.sendStatus(mongoose.connection.readyState === 1 ? 200 : 503));
const server = app.listen(PORT, () => {
  console.log(`Auth service is running on port ${PORT}`);

});

async function shutdown() {
  server.close();
  
  
  await mongoose.disconnect();
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
