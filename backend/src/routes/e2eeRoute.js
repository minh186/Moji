import express from "express";
import {
  getMyE2ee,
  getPublicKey,
  saveMyKeys,
  unlockBackup,
} from "../controllers/e2eeController.js";

const router = express.Router();

// Mã hóa đầu cuối (các route này được bảo vệ bởi protectedRoute ở server.js)
router.get("/me", getMyE2ee); // trạng thái mã hóa của mình
router.put("/keys", saveMyKeys); // bật mã hóa / tạo khóa mới / đổi mã PIN
router.post("/unlock", unlockBackup); // nhập PIN để lấy bản sao lưu khóa
router.get("/keys/:userId", getPublicKey); // khóa công khai của 1 người

export default router;
