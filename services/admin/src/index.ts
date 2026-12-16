import { observe } from "./observe.js";
import { connectDb } from "./config/db.js";
import express from "express";
import dotenv from "dotenv";
import adminRoutes from "./routes/admin.js";
import cors from "cors";

dotenv.config();

const app = express();
observe(app);
await connectDb();
app.use(cors());
app.get("/ready", (_,res) => res.sendStatus(200));
app.use("/api/v1", adminRoutes);

app.listen(process.env.PORT, () => {
  console.log(`Admin Service is running on port ${process.env.PORT}`);
});
