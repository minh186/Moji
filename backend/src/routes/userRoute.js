import express from "express";
import {
  authMe,
  searchUserByUsername,
  suggestUsers,
  uploadAvatar,
  updateProfile,
} from "../controllers/userController.js";
import { handleUpload, upload } from "../middlewares/uploadMiddleware.js";

const router = express.Router();

router.get("/me", authMe);
router.get("/search", searchUserByUsername);
// Gợi ý user theo tiền tố username khi đang gõ (ô Kết bạn)
router.get("/suggest", suggestUsers);
// handleUpload: ảnh quá 1MB thì trả lỗi 400 dễ hiểu (thay vì lỗi 500 trang HTML)
router.post("/uploadAvatar", handleUpload(upload.single("file")), uploadAvatar);

// Cập nhật thông tin cá nhân (displayName, bio, phone)
// username và email không cho phép sửa qua đây (là định danh tài khoản)
router.patch("/profile", updateProfile);

export default router;
