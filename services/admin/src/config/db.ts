import { MongoClient, Db } from "mongodb";

let client: MongoClient;
let db: Db;

export const connectDb = async (): Promise<Db> => {
  if (db) return db;

  client = new MongoClient(process.env.MONGO_URI!, { maxPoolSize: Number(process.env.DB_POOL_SIZE || 20), waitQueueTimeoutMS: 1500, serverSelectionTimeoutMS: 5000 });
  await client.connect();

  db = client.db(process.env.DB_NAME);

  console.log("Admin service connected to mongodb");

  return db;
};

export const closeDb = async () => client?.close();
