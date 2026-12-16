export default function getBuffer(file: Express.Multer.File) {
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.mimetype)) return undefined;
  return { content: "data:" + file.mimetype + ";base64," + file.buffer.toString("base64") };
}
