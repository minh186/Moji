import express from "express";
import {
  getAiConversation,
  sendAiMessage,
} from "../controllers/aiController.js";
import { aiRateLimit, checkAiMessage } from "../middlewares/aiMiddleware.js";

const router = express.Router();

// (các route này được bảo vệ bởi protectedRoute ở server.js)
// Lấy cuộc trò chuyện với Moji AI (chưa có thì tạo mới, kèm tin chào mừng)
router.get("/conversation", getAiConversation);
// Gửi câu hỏi cho Moji AI. Câu trả lời KHÔNG nằm trong response mà được gửi
// dần qua socket: "ai-stream" (từng đoạn chữ) rồi "new-message" (tin hoàn chỉnh)
router.post("/messages", checkAiMessage, aiRateLimit, sendAiMessage);

export default router;
