import mongoose from "mongoose";
export default async function connectDB() {
  await mongoose.connect(process.env.MONGO_URI!, {
    dbName: process.env.DB_NAME || "Zomato_Clone",
    monitorCommands: true,
    maxPoolSize: Number(process.env.DB_POOL_SIZE || 20),
    waitQueueTimeoutMS: 1500, serverSelectionTimeoutMS: 5000,
  });
  const client = mongoose.connection.getClient();
  client.on("connectionCheckedOut", () => { pool.used++; });
  client.on("connectionCheckedIn", () => { pool.used--; });
  client.on("commandSucceeded", event => { pool.commands++; pool.seconds += event.duration / 1000; });
  client.on("commandFailed", () => { pool.failures++; });
}
export const pool = {used:0, commands:0, seconds:0, failures:0};
