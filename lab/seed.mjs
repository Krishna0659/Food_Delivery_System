import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import fs from "node:fs";
import Order from "./dist/models/Order.js";
import Cart from "./dist/models/Cart.js";
import Address from "./dist/models/Address.js";
import Restaurant from "./dist/models/Restaurant.js";
import Menu from "./dist/models/MenuItems.js";
if (process.env.NODE_ENV !== "test" || process.env.MONGO_URI !== "mongodb://mongo:27017/foodflow_test?replicaSet=rs0") throw Error("Lab only");
await mongoose.connect(process.env.MONGO_URI);
const db = mongoose.connection.db;
const id = n => new mongoose.Types.ObjectId(n.toString(16).padStart(24,"0"));
const count = Number(process.argv[2] || 1);
const fixtures = [];
const point = {type:"Point",coordinates:[77.58,28.45]};
async function user(n, role, restaurantId) {
  const u = {_id:id(n),role,name:"Fixture",email:n+"@example.invalid",image:"fixture"};
  await db.collection("users").insertOne(u);
  return jwt.sign({user:{...u,restaurantId}},process.env.JWT_SEC,{expiresIn:"3h"});
}
for (let i=1;i<=count;i++) {
  const n = i*10;
  const restaurantId = id(n+1), addressId = id(n+2), itemId = id(n+3);
  const customer = await user(n,"customer");
  const seller = await user(n+4,"seller",restaurantId);
  const rider = await user(n+5,"rider");
  await Restaurant.create({_id:restaurantId,ownerId:String(id(n+4)),name:"Lab"+i,image:"fixture",
    phone:1111111111,isVerified:true,isOpen:true,autoLocation:point});
  await Menu.create({_id:itemId,restaurantId,name:"Meal",price:300,image:"fixture"});
  await Address.create({_id:addressId,userId:String(id(n)),mobile:1111111111,formattedAddress:"Lab",location:point});
  await Cart.create({userId:id(n),restaurantId,itemId,quauntity:1});
  await Order.create({_id:id(n+7),userId:String(id(n)),restaurantId:String(restaurantId),restaurantName:"Lab"+i,
    addressId:String(addressId),paymentStatus:"paid",paymentMethod:"stripe",status:"delivered",distance:1,riderAmount:17,
    totalAmount:307,deliveryAddress:{fromattedAddress:"Lab",mobile:1111111111,latitude:28.45,longitude:77.58}});
  await db.collection("riders").insertOne({_id:id(n+6),userId:String(id(n+5)),picture:"fixture",
    phoneNumber:"1111111111",aadharNumber:"fixture"+i,drivingLicenseNumber:"fixture"+i,
    location:point,isVerified:true,isAvailble:true});
  fixtures.push({customer,seller,rider,restaurantId,addressId,itemId});
}
fs.writeFileSync("/tmp/fixtures.json",JSON.stringify(fixtures),{mode:0o600});
const plan = await Order.find({userId:String(id(10)),paymentStatus:"paid"}).sort({_id:-1}).limit(50).explain("executionStats");
console.log(JSON.stringify({count,keys:plan.executionStats.totalKeysExamined,documents:plan.executionStats.totalDocsExamined}));
await mongoose.disconnect();
