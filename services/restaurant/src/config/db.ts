import mongoose from "mongoose";
export default async function connectDB() {
  await mongoose.connect(process.env.MONGO_URI!, {
    dbName: process.env.DB_NAME || "Zomato_Clone",
    maxPoolSize: Number(process.env.DB_POOL_SIZE || 20),
    waitQueueTimeoutMS: 1500, serverSelectionTimeoutMS: 5000,
  });
}
