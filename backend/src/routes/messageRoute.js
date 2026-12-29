import express from "express";

import {
  uploadMessageImage,
  uploadMessageFile,
  uploadMessageVideo,
  uploadMessageAudio,
  uploadEncryptedFile,
  sendDirectMessage,
  sendGroupMessage,
  reactToMessage,
  recallMessage,
  pinMessage,
  unpinMessage,
} from "../controllers/messageController.js";
import {
  checkFriendship,
  checkGroupMembership,
} from "../middlewares/friendMiddleware.js";
import {
  handleUpload,
  uploadMessage,
  uploadFile,
  uploadVideo,
  uploadAudio,
  uploadEncrypted,
} from "../middlewares/uploadMiddleware.js";
import {
  checkMessageAccess,
  requireMessageSender,
} from "../middlewares/messageMiddleware.js";
import { checkDirectConversation } from "../middlewares/conversationMiddleware.js";

const router = express.Router();

// Upload file lên Cloudinary trước, nhận về link rồi mới gửi message:
// - ảnh: trả về imgUrl
// - tài liệu / video / ghi âm: trả về attachment
// - file đã mã hóa đầu cuối (chat 1-1, loại nào cũng vậy): trả về url của bản mã
// handleUpload: đổi lỗi upload (file quá lớn, sai định dạng) thành lỗi 400 dễ hiểu
// (các route này được bảo vệ bởi protectedRoute ở server.js)
router.post(
  "/upload-image",
  handleUpload(uploadMessage.single("image")),
  uploadMessageImage,
);
router.post(
  "/upload-file",
  handleUpload(uploadFile.single("file")),
  uploadMessageFile,
);
router.post(
  "/upload-video",
  handleUpload(uploadVideo.single("video")),
  uploadMessageVideo,
);
router.post(
  "/upload-audio",
  handleUpload(uploadAudio.single("audio")),
  uploadMessageAudio,
);
router.post(
  "/upload-encrypted",
  handleUpload(uploadEncrypted.single("file")),
  uploadEncryptedFile,
);

// checkDirectConversation: kiểm tra conversationId client gửi lên đúng là
// đoạn chat 1-1 của mình với người nhận (không chèn tin vào đoạn chat của người khác được)
router.post(
  "/direct",
  checkFriendship,
  checkDirectConversation,
  sendDirectMessage,
);
router.post("/group", checkGroupMembership, sendGroupMessage);

// ── Cảm xúc, thu hồi, ghim 1 tin nhắn ──
// checkMessageAccess: chỉ thành viên của đoạn chat chứa tin đó mới làm được
router.put("/:messageId/reaction", checkMessageAccess, reactToMessage);
// thu hồi: chỉ người gửi tin
router.post(
  "/:messageId/recall",
  checkMessageAccess,
  requireMessageSender,
  recallMessage,
);
router.post("/:messageId/pin", checkMessageAccess, pinMessage);
router.delete("/:messageId/pin", checkMessageAccess, unpinMessage);

export default router;
