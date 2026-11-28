import express from "express";
import {
  addMembers,
  createConversation,
  getConversations,
  getMessages,
  getMessagesAround,
  getNewerMessages,
  getPinnedMessages,
  getSharedAttachments,
  leaveGroup,
  markAsSeen,
  removeMember,
  renameGroup,
  searchMessages,
  updateNickname,
} from "../controllers/conversationController.js";
import { checkFriendship } from "../middlewares/friendMiddleware.js";
import {
  checkConversationMember,
  requireGroup,
  requireGroupCreator,
} from "../middlewares/conversationMiddleware.js";

const router = express.Router();

router.post("/", checkFriendship, createConversation);
router.get("/", getConversations);
// checkConversationMember: chỉ thành viên mới xem được tin nhắn
// (người đã rời / bị xoá khỏi nhóm sẽ không đọc tiếp được)
router.get("/:conversationId/messages", checkConversationMember, getMessages);
// Nhảy tới 1 tin nhắn cũ (bấm vào kết quả tìm kiếm): lấy 1 đoạn tin quanh tin đó
router.get(
  "/:conversationId/messages/around/:messageId",
  checkConversationMember,
  getMessagesAround,
);
// Đang xem đoạn tin cũ, kéo xuống dưới: tải tiếp các tin mới hơn (?after=...)
router.get(
  "/:conversationId/messages/newer",
  checkConversationMember,
  getNewerMessages,
);
router.patch("/:conversationId/seen", checkConversationMember, markAsSeen);

// ── Menu chức năng của cuộc trò chuyện ───────────────────────────────────────
// Tìm kiếm tin nhắn trong đoạn chat (?q=từ khoá&cursor=...)
router.get(
  "/:conversationId/messages/search",
  checkConversationMember,
  searchMessages,
);
// Các tin nhắn đã ghim (ghim gần nhất trước)
router.get(
  "/:conversationId/pinned",
  checkConversationMember,
  getPinnedMessages,
);
// File phương tiện / file đã gửi (?kind=media|file)
router.get(
  "/:conversationId/attachments",
  checkConversationMember,
  getSharedAttachments,
);
// Biệt danh (dùng cho cả chat 1-1 và chat nhóm)
router.patch(
  "/:conversationId/nickname",
  checkConversationMember,
  updateNickname,
);
// Các chức năng chỉ có ở chat nhóm
router.patch(
  "/:conversationId/name",
  checkConversationMember,
  requireGroup,
  renameGroup,
);
router.post(
  "/:conversationId/members",
  checkConversationMember,
  requireGroup,
  checkFriendship, // chỉ thêm được bạn bè của mình (đọc req.body.memberIds)
  addMembers,
);
router.delete(
  "/:conversationId/members/:memberId",
  checkConversationMember,
  requireGroup,
  requireGroupCreator, // chỉ người tạo nhóm mới được xoá thành viên
  removeMember,
);
router.post(
  "/:conversationId/leave",
  checkConversationMember,
  requireGroup,
  leaveGroup,
);

export default router;
