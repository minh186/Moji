import express from "express";
import dotenv from "dotenv";
import { connectDB } from "./libs/db.js";
import authRoute from "./routes/authRoute.js";
import userRoute from "./routes/userRoute.js";
import friendRoute from "./routes/friendRoute.js";
import messageRoute from "./routes/messageRoute.js";
import conversationRoute from "./routes/conversationRoute.js";
import callRoute from "./routes/callRoute.js";
import aiRoute from "./routes/aiRoute.js";
import e2eeRoute from "./routes/e2eeRoute.js";
import cookieParser from "cookie-parser";
import { protectedRoute } from "./middlewares/authMiddleware.js";
import cors from "cors";
import { app, server } from "./socket/index.js";
import { v2 as cloudinary } from "cloudinary";
import { warnIfNoBackupSecret } from "./utils/e2eeBackup.js";

// Load các biến môi trường
dotenv.config();
warnIfNoBackupSecret(); // mã hóa đầu cuối: nhắc nếu thiếu E2EE_BACKUP_SECRET

// Khởi tạo express
// const app = express();

// Cổng để chạy server
const PORT = process.env.PORT || 5001;

// middlewares
app.use(express.json()); // giúp express hiểu và đọc request body dưới dạng json
app.use(cookieParser());
app.use(cors({ origin: process.env.CLIENT_URL, credentials: true }));

// Cloudinary Configuration
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// public routes
app.use("/api/auth", authRoute);

//private routes
app.use(protectedRoute);
app.use("/api/users", userRoute);
app.use("/api/friends", friendRoute);
app.use("/api/messages", messageRoute);
app.use("/api/conversations", conversationRoute);
app.use("/api/calls", callRoute);
app.use("/api/ai", aiRoute);
app.use("/api/e2ee", e2eeRoute); // mã hóa đầu cuối

connectDB().then(() => {
  // Cho server chạy
  server.listen(PORT, () => {
    console.log(`server bắt đầu trên cổng ${PORT}`);
  });
});
