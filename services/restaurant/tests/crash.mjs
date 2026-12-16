import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import amqp from "amqplib";
import mongoose from "mongoose";
import { connectRabbitMQ, ready, stopBroker } from "../dist/config/rabbitmq.js";
import { Outbox, dispatch, enqueue } from "../dist/config/order.publisher.js";
import { applyPayment } from "../dist/config/payment.consumer.js";
import Order from "../dist/models/Order.js";

// Fixed loopback endpoints and a dedicated, disposable database.
process.env.RABBITMQ_URL="amqp://fixture:fixture@127.0.0.1:5672";
process.env.PAYMENT_QUEUE="crash.payments";
process.env.ORDER_READY_QUEUE="crash.ready";
const queue=process.env.PAYMENT_QUEUE;
const mode=process.argv[2];
await mongoose.connect("mongodb://127.0.0.1:27017/foodflow_crash_test?replicaSet=rs0",
  {maxPoolSize:1,waitQueueTimeoutMS:150,monitorCommands:true});
const db=mongoose.connection.db;
const id=new mongoose.Types.ObjectId("000000000000000000000009");
const envelope={id:"crash",version:1,type:"PAYMENT_SUCCESS",correlationId:"fixture",data:{orderId:String(id)}};
async function until(fn) {
  for(let n=0;n<200;n++) { if(await fn()) return; await sleep(50); }
  throw Error("deadline");
}
if (mode==="publisher") {
  // Observe the real publish call and kill before the asynchronous confirm callback can run.
  const original=amqp.connect;
  amqp.connect=async (...args)=>{
    const conn=await original(...args);
    const create=conn.createConfirmChannel.bind(conn);
    conn.createConfirmChannel=async()=>{
      const channel=await create();
      const send=channel.publish.bind(channel);
      channel.publish=(...args)=>{send(...args); process.kill(process.pid,"SIGKILL");};
      return channel;
    };
    return conn;
  };
  void connectRabbitMQ("crash.unused",async()=>{});
  await until(ready);
  await dispatch();
  throw Error("publisher crash missed");
}
if (mode==="consumer") {
  await connectRabbitMQ(queue,async event=>{
    await applyPayment(event);
    process.kill(process.pid,"SIGKILL");
  });
}
async function killAt(phase) {
  const child=spawn(process.execPath,[fileURLToPath(import.meta.url),phase],{stdio:"inherit",timeout:20000});
  const [,signal]=await once(child,"exit");
  assert.equal(signal,"SIGKILL");
}
const conn=await amqp.connect(process.env.RABBITMQ_URL);
const channel=await conn.createChannel();
for (const name of [queue,"crash.unused","crash.parent"]) await channel.assertQueue(name,{durable:true});
try {
  assert.equal(await Outbox.countDocuments(),0);
  await Order.collection.insertOne({_id:id,restaurantId:"fixture",status:"placed",paymentStatus:"pending",settling:true});
  await db.collection("receipts").insertOne({_id:envelope.id,orderId:String(id)});
  await mongoose.connection.transaction(session=>enqueue(session,queue,envelope.type,envelope.data,envelope.id));
  await killAt("publisher");
  assert.equal(await Outbox.countDocuments({sent:null,lease:{$exists:true}}),1);
  console.log("PASS publisher killed before confirm, lease retained");
  // Advance only the test lease clock, then replay, regardless of whether the first frame arrived.
  await Outbox.updateOne({_id:"crash"},{$set:{next:new Date(0)}});
  const loop=connectRabbitMQ("crash.parent",async()=>{});
  await until(ready);
  await dispatch();
  assert.ok((await Outbox.findById("crash")).sent);
  await killAt("consumer");
  await until(async()=> (await channel.checkQueue(queue)).messageCount>0);
  const msg=await channel.get(queue,{noAck:false});
  assert.ok(msg && msg.fields.redelivered);
  await applyPayment(JSON.parse(msg.content.toString()));
  channel.ack(msg);
  assert.equal(await Outbox.countDocuments({destination:"socket"}),1);
  assert.equal((await Order.findById(id)).paymentStatus,"paid");
  console.log("PASS consumer killed after commit, redelivery preserved one effect");
  await stopBroker(); await loop;
  const stream=db.collection("orders").watch([],{maxAwaitTimeMS:1500});
  const client=mongoose.connection.getClient();
  const occupied=new Promise(resolve=>client.on("commandStarted",e=>{if(e.commandName==="getMore")resolve();}));
  const pending=(async()=>{ await stream.tryNext(); await stream.tryNext(); })();
  await occupied;
  await assert.rejects(db.command({ping:1}),/checkout|wait queue|checking out/i);
  await pending;
  await stream.close();
  assert.equal((await db.command({ping:1})).ok,1);
  assert.equal(await Outbox.countDocuments({destination:"socket"}),1);
  console.log("PASS pool exhaustion bounded and recovered");
} finally {
  await stopBroker();
  await conn.close();
  await mongoose.disconnect();
}
