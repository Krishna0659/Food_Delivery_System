import express from "express";
import cloudinary from "cloudinary";

const router = express.Router();

router.post("/upload", async (req, res) => {
  try {
    if (!process.env.INTERNAL_SERVICE_KEY || req.get("x-internal-key") !== process.env.INTERNAL_SERVICE_KEY)
      return res.sendStatus(403);
    const { buffer } = req.body;
    if (typeof buffer !== "string" || buffer.length > 3000000 ||
        !/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/.test(buffer))
      return res.sendStatus(400);
    const cloud = await cloudinary.v2.uploader.upload(buffer);

    res.json({
      url: cloud.secure_url,
    });
  } catch (error: any) {
    res.status(500).json({
      message: "Upload failed",
    });
  }
});

export default router;
