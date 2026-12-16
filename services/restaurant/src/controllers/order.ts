import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { enqueue } from "../config/order.publisher.js";
import { AuthenticatedRequest } from "../middlewares/isAuth.js";
import TryCatch from "../middlewares/trycatch.js";
import Address from "../models/Address.js";
import Cart from "../models/Cart.js";
import { IMenuItem } from "../models/MenuItems.js";
import Order from "../models/Order.js";
import Restaurant, { IRestaurant } from "../models/Restaurant.js";

export const createOrder = TryCatch(async (req: AuthenticatedRequest, res) => {
  const user = req.user;
  if (!user) {
    return res.status(401).json({
      message: "Unauthorized",
    });
  }

  const { paymentMethod, addressId } = req.body;

  if (!addressId) {
    return res.status(400).json({
      message: "Address is required",
    });
  }

  if (!["stripe","razorpay"].includes(paymentMethod) || typeof addressId !== "string" || !mongoose.isObjectIdOrHexString(addressId))
    return res.sendStatus(400);
  const key = req.get("Idempotency-Key");
  if (key && !/^[a-zA-Z0-9_-]{1,96}$/.test(key)) return res.sendStatus(400);
  const checkoutKey = key ? user._id + ":" + key : undefined;
  if (checkoutKey) {
    const prior = await Order.findOne({ checkoutKey });
    if (prior) {
      if (prior.addressId !== addressId || prior.paymentMethod !== paymentMethod) return res.sendStatus(409);
      return res.json({ orderId: prior._id, amount: prior.totalAmount });
    }
  }
  const address = await Address.findOne({
    _id: addressId,
    userId: user._id,
  });

  if (!address) {
    return res.status(404).json({
      message: "Address Not found",
    });
  }

  const getDistanceKm = (
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number
  ): number => {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;

    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return +(R * c).toFixed(2);
  };

  const cartItems = await Cart.find({ userId: user._id })
    .populate<{ itemId: IMenuItem }>("itemId")
    .populate<{ restaurantId: IRestaurant }>("restaurantId");

  if (cartItems.length === 0) {
    return res.status(400).json({ message: "Cart is empty" });
  }

  if (cartItems.some(c=>!c.itemId || !c.itemId.isAvailable || !c.restaurantId ||
      String(c.itemId.restaurantId)!==String(c.restaurantId._id) ||
      String(c.restaurantId._id)!==String(cartItems[0]?.restaurantId?._id) ||
      !Number.isSafeInteger(c.quauntity) || c.quauntity<1 || !Number.isFinite(c.itemId.price) || c.itemId.price<=0))
    return res.status(409).json({message:"Cart contents have changed"});
  const firstCartItem = cartItems[0];

  if (!firstCartItem || !firstCartItem.restaurantId) {
    return res.status(400).json({
      message: "Invailid Cart Data",
    });
  }

  const restaurantId = firstCartItem.restaurantId._id;

  const restaurant = await Restaurant.findById(restaurantId);

  if (!restaurant) {
    return res.status(404).json({
      message: "No restaurant with this id",
    });
  }

  if (!restaurant.isOpen) {
    return res.status(404).json({
      message: "Sorry this restaurant is closed for now",
    });
  }

  const distance = getDistanceKm(
    address.location.coordinates[1],
    address.location.coordinates[0],
    restaurant.autoLocation.coordinates[1],
    restaurant.autoLocation.coordinates[0]
  );

  let subtotal = 0;

  const orderItems = cartItems.map((cart) => {
    const item = cart.itemId;

    if (!item) {
      throw new Error("Invalid cart item");
    }

    const itemTotal = item.price * cart.quauntity;

    subtotal += itemTotal;

    return {
      itemId: (item as any)._id.toString(),
      name: item.name,
      price: item.price,
      quauntity: cart.quauntity,
    };
  });

  const deliveryFee = subtotal < 250 ? 49 : 0;
  const platfromFee = 7;
  const totalAmount = subtotal + deliveryFee + platfromFee;

  const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

  const [longitude, latitude] = address.location.coordinates;

  const riderAmount = Math.ceil(distance) * 17;

  const order = await mongoose.connection.transaction(async session => {
    if (checkoutKey) {
      const existing = await Order.findOne({checkoutKey}).session(session);
      if (existing) return existing.addressId === addressId && existing.paymentMethod === paymentMethod ? existing : null;
    }
    const removed = await Cart.deleteMany({ userId: user._id, $or: cartItems.map(c => ({
      _id: c._id, quauntity: c.quauntity,
    })) }, { session });
    if (removed.deletedCount !== cartItems.length) throw Error("Cart changed");
    const saved = new Order({
      checkoutKey,
    userId: user._id.toString(),
    restaurantId: (restaurantId as any).toString(),
    restaurantName: restaurant.name,
    riderId: null,
    distance,
    riderAmount,
    items: orderItems,
    subtotal,
    deliveryFee,
    platfromFee,
    totalAmount,
    addressId: (address as any)._id.toString(),
    deliveryAddress: {
      fromattedAddress: address.formattedAddress,
      mobile: address.mobile,
      latitude,
      longitude,
    },

    paymentMethod,
    paymentStatus: "pending",
    status: "placed",
    expiresAt,
  });
    return saved.save({ session });
  });

  if (!order) return res.sendStatus(409);
  res.json({
    message: "Order created successfully",
    orderId: (order as any)._id.toString(),
    amount: totalAmount,
  });
});

export const fetchOrderForPayment = TryCatch(async (req, res) => {
  if (!process.env.INTERNAL_SERVICE_KEY || req.headers["x-internal-key"] !== process.env.INTERNAL_SERVICE_KEY) {
    return res.status(403).json({
      message: "Forbidden",
    });
  }

  const order = await Order.findById(req.params.id);

  if (!order) {
    return res.status(404).json({
      message: "Order not found",
    });
  }

  if (req.get("x-checkout")) {
    try {
      const claims = jwt.verify((req.get("authorization") || "").replace(/^Bearer /, ""), process.env.JWT_SEC!) as jwt.JwtPayload;
      if (claims.user?._id !== order.userId) return res.sendStatus(403);
    } catch { return res.sendStatus(401); }
  }
  if (order.paymentStatus !== "pending" || order.status !== "placed" || order.settling) {
    return res.status(400).json({
      message: "Order already paid",
    });
  }

  res.json({
    orderId: order._id,
    amount: order.totalAmount,
    paymentMethod: order.paymentMethod,
    currency: "INR",
  });
});

export const fetchRestaurantOrders = TryCatch(
  async (req: AuthenticatedRequest, res) => {
    const user = req.user;

    const { restaurantId } = req.params;

    if (!user) {
      return res.status(401).json({
        message: "Unauthorized",
      });
    }

    if (!restaurantId) {
      return res.status(400).json({
        message: "Restaurant id is required",
      });
    }

    if (!await Restaurant.exists({ _id: restaurantId, ownerId: user._id }))
      return res.sendStatus(403);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));

    const orders = await Order.find({
      restaurantId,
      paymentStatus: "paid",
      ...(req.query.before ? { _id: { $lt: String(req.query.before) } } : {}),
    })
      .sort({ _id: -1 })
      .limit(limit);

    return res.json({
      success: true,
      count: orders.length,
      orders,
    });
  }
);

const ALLOWED_STATUSES = ["accepted", "preparing", "ready_for_rider"] as const;

export const updateOrderStatus = TryCatch(
  async (req: AuthenticatedRequest, res) => {
    const user = req.user;

    const { orderId } = req.params;
    const { status } = req.body;

    if (!user) {
      return res.status(401).json({
        message: "Unauthorized",
      });
    }

    if (!ALLOWED_STATUSES.includes(status)) {
      return res.status(400).json({
        message: "Invalid order status",
      });
    }

    const order = await Order.findById(orderId);

    if (!order) {
      return res.status(404).json({
        message: "Order not found",
      });
    }

    if (order.paymentStatus !== "paid") {
      return res.status(404).json({
        message: "Order not completed",
      });
    }

    const restaurant = await Restaurant.findById(order.restaurantId);

    if (!restaurant) {
      return res.status(404).json({
        message: "Restaurant not found",
      });
    }

    if (restaurant.ownerId !== user._id.toString()) {
      return res.status(401).json({
        message: "You are not allowed to update this order",
      });
    }

    const from: Record<string, Array<import("../models/Order.js").IOrder["status"]>> = {
      accepted: ["placed"], preparing: ["accepted"], ready_for_rider: ["preparing", "ready_for_rider"],
    };
    const updated = await mongoose.connection.transaction(async session => {
      const changed = await Order.findOneAndUpdate({ _id: order._id, paymentStatus: "paid",
        status: { $in: from[status]! } }, { $set: { status } }, { new: true, session });
      if (!changed) return null;
      await enqueue(session, "socket", "order:update", {
        event: "order:update", room: "user:" + order.userId, payload: { orderId, status },
      });
      if (status === "ready_for_rider") await enqueue(session, process.env.ORDER_READY_QUEUE!,
        "ORDER_READY_FOR_RIDER", { orderId, restaurantId: order.restaurantId, location: restaurant.autoLocation });
      return changed;
    });
    if (!updated) return res.sendStatus(409);
    res.json({ message: "order status updated successfully", order: updated });
  }
);
export const getMyOrders = TryCatch(async (req: AuthenticatedRequest, res) => {
  if (!req.user) {
    return res.status(401).json({
      message: "Unauthorized",
    });
  }

  const orders = await Order.find({
    userId: req.user._id.toString(),
    paymentStatus: "paid",
    ...(req.query.before ? { _id: { $lt: String(req.query.before) } } : {}),
  }).sort({ _id: -1 }).limit(Math.min(100, Math.max(1, Number(req.query.limit) || 50)));

  res.json({ orders });
});

export const fetchSingleOrder = TryCatch(
  async (req: AuthenticatedRequest, res) => {
    if (!req.user) {
      return res.status(401).json({
        message: "Unauthorized",
      });
    }

    const order = await Order.findById(req.params.id);

    if (!order) {
      return res.status(404).json({
        message: "Order not found",
      });
    }

    if (order.userId !== req.user._id.toString()) {
      return res.status(401).json({
        message: "You are not allowed to view this order",
      });
    }

    res.json(order);
  }
);


async function transition(filter: Record<string, unknown>, change: Record<string, unknown>) {
  return mongoose.connection.transaction(async session => {
    const order = await Order.findOneAndUpdate({ ...filter, paymentStatus: "paid" },
      { $set: change }, { new: true, session });
    if (order) {
      for (const room of ["user:" + order.userId, "restaurant:" + order.restaurantId])
        await enqueue(session, "socket", "order:rider_assigned", {
          event: "order:rider_assigned", room, payload: order.toJSON(),
        });
    }
    return order;
  });
}
export const assignRiderToOrder = TryCatch(async (req, res) => {
  if (!process.env.INTERNAL_SERVICE_KEY || req.headers["x-internal-key"] !== process.env.INTERNAL_SERVICE_KEY) {
    return res.status(403).json({
      message: "Forbidden",
    });
  }

  const { orderId, riderId, riderName, riderPhone } = req.body;

  if (typeof riderId !== "string" || !riderId || typeof orderId !== "string" || !mongoose.isObjectIdOrHexString(orderId)) return res.sendStatus(400);
  const orderUpdated = await transition({ _id: orderId, riderId: null, status: "ready_for_rider" },
    { riderId, riderName, riderPhone, status: "rider_assigned" }).catch(e => {
      if (e.code === 11000) return null;
      throw e;
    });
  if (!orderUpdated) return res.sendStatus(409);
  res.json({
    message: "Rider Assigned Successfully",
    success: true,
    order: orderUpdated,
  });
});

export const getCurrentOrderForRider = TryCatch(async (req, res) => {
  if (!process.env.INTERNAL_SERVICE_KEY || req.headers["x-internal-key"] !== process.env.INTERNAL_SERVICE_KEY) {
    return res.status(403).json({
      message: "Forbidden",
    });
  }

  const riderId = req.query.riderId as string;

  if (!riderId) {
    return res.status(400).json({
      message: "Rider id is required",
    });
  }

  const order = await Order.findOne({
    riderId,
    status: { $ne: "delivered" },
  }).populate("restaurantId");

  if (!order) {
    return res.status(404).json({
      message: "Order not found",
    });
  }

  res.json(order);
});

export const updateOrderStatusRider = TryCatch(async (req, res) => {
  if (!process.env.INTERNAL_SERVICE_KEY || req.headers["x-internal-key"] !== process.env.INTERNAL_SERVICE_KEY) {
    return res.status(403).json({
      message: "Forbidden",
    });
  }

  const { orderId, riderId, expectedStatus } = req.body;
  if (typeof riderId !== "string" || !riderId || typeof orderId !== "string") return res.sendStatus(400);
  const order = await Order.findOne({ _id: orderId, riderId });
  if (!order) return res.sendStatus(404);
  if (expectedStatus && expectedStatus !== order.status) return res.sendStatus(409);
  const status = order.status === "rider_assigned" ? "picked_up" :
    order.status === "picked_up" ? "delivered" : null;
  if (!status || !await transition({ _id: orderId, riderId, status: order.status }, { status }))
    return res.sendStatus(409);
  res.json({ message: "Order updated Successfully" });
});

export const cancel = TryCatch(async (req: AuthenticatedRequest, res) => {
  if (!req.user) return res.sendStatus(401);
  const order = await Order.findOneAndUpdate({ _id: String(req.params.id), userId: req.user._id,
    paymentStatus: "pending", status: "placed", settling: { $ne: true } },
    { $set: { status: "cancelled" }, $unset: { expiresAt: 1 } }, { new: true });
  res.sendStatus(order ? 200 : 409);
});
