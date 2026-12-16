import axios from "axios";
import { Rider } from "../model/Rider.js";
import type { AuthenticatedRequest } from "../middlewares/isAuth.js";
import express from "express";
import { isAuth } from "../middlewares/isAuth.js";
import {
  acceptOrder,
  addRiderProfile,
  fetchMyCurrentOrder,
  fetchMyProfile,
  toggleRiderAvailablity,
  updateOrderStatus,
} from "../controllers/rider.js";
import uploadFile from "../middlewares/multer.js";

const router = express.Router();

router.post("/new", isAuth, uploadFile, addRiderProfile);

router.get("/myprofile", isAuth, fetchMyProfile);
router.patch("/toggle", isAuth, toggleRiderAvailablity);
router.post("/accept/:orderId", isAuth, acceptOrder);
router.get("/order/current", isAuth, fetchMyCurrentOrder);
router.put("/order/update/:orderId", isAuth, updateOrderStatus);

router.post("/location/:id", isAuth, async (req: AuthenticatedRequest, res) => {
  const { latitude, longitude } = req.body;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return res.sendStatus(400);
  if (!req.user) return res.sendStatus(401);
  const rider = await Rider.findOne({ userId: req.user._id, isVerified: true });
  if (!rider) return res.sendStatus(403);
  const config = { timeout: 3000, headers: { "x-internal-key": process.env.INTERNAL_SERVICE_KEY } };
  const { data } = await axios.get(process.env.RESTAURANT_SERVICE + "/api/order/current/rider?riderId=" + rider._id, config);
  if (data._id !== req.params.id) return res.sendStatus(403);
  await axios.post(process.env.REALTIME_SERVICE + "/api/v1/internal/emit", {
    event: "rider:location", room: "user:" + data.userId, payload: { latitude, longitude },
  }, config);
  res.sendStatus(204);
});

export default router;
