import mongoose from "mongoose";
import Conversation from "../models/Conversation.js";

// ─── Kiểm tra user có trong cuộc trò chuyện (lấy id từ URL :conversationId) ────
// Dùng cho các route dạng /api/conversations/:conversationId/...
// Nếu hợp lệ: gắn conversation vào req.conversation để controller dùng luôn
export const checkConversationMember = async (req, res, next) => {
  try {
    const { conversationId } = req.params;
    const userId = req.user._id.toString();

    if (!mongoose.isValidObjectId(conversationId)) {
      return res.status(400).json({ message: "conversationId không hợp lệ" });
    }

    const conversation = await Conversation.findById(conversationId);

    if (!conversation) {
      return res
        .status(404)
        .json({ message: "Không tìm thấy cuộc trò chuyện" });
    }

    const isMember = conversation.participants.some(
      (p) => p.userId.toString() === userId,
    );

    if (!isMember) {
      return res
        .status(403)
        .json({ message: "Bạn không ở trong cuộc trò chuyện này" });
    }

    req.conversation = conversation;
    next();
  } catch (error) {
    console.error("Lỗi checkConversationMember", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// ─── Chỉ cho phép với chat nhóm (đặt SAU checkConversationMember) ──────────────
export const requireGroup = (req, res, next) => {
  if (req.conversation?.type !== "group") {
    return res
      .status(400)
      .json({ message: "Chức năng này chỉ dùng cho chat nhóm" });
  }

  next();
};

// ─── Chỉ người tạo nhóm mới được làm (đặt SAU requireGroup) ───────────────────
export const requireGroupCreator = (req, res, next) => {
  const creatorId = req.conversation.group?.createdBy?.toString();

  if (creatorId !== req.user._id.toString()) {
    return res
      .status(403)
      .json({ message: "Chỉ người tạo nhóm mới có quyền làm việc này" });
  }

  next();
};

// ─── Gửi tin 1-1: tìm và kiểm tra đoạn chat (đặt SAU checkFriendship) ──────────
// Dùng cho POST /api/messages/direct   body: { recipientId, conversationId?, ... }
// KHÔNG tin conversationId do client gửi lên. Nếu không kiểm tra, ai đó có thể gửi
// id đoạn chat của người khác (hoặc của 1 nhóm mình không ở trong) để chèn tin nhắn vào đó.
// - Có conversationId: đoạn chat đó phải là chat 1-1 (direct) của đúng mình và người nhận
// - Không có conversationId: tìm đoạn chat 1-1 sẵn có giữa 2 người (để không tạo trùng)
// Kết quả gắn vào req.conversation (null = 2 người chưa có đoạn chat, controller sẽ tạo mới)
export const checkDirectConversation = async (req, res, next) => {
  try {
    const me = req.user._id.toString();
    const { recipientId, conversationId } = req.body ?? {};

    if (!mongoose.isValidObjectId(recipientId)) {
      return res.status(400).json({ message: "recipientId không hợp lệ" });
    }

    // không gửi conversationId → tìm đoạn chat 1-1 sẵn có giữa 2 người
    if (!conversationId) {
      req.conversation = await Conversation.findOne({
        type: "direct",
        "participants.userId": { $all: [me, recipientId] },
      });
      return next();
    }

    if (!mongoose.isValidObjectId(conversationId)) {
      return res.status(400).json({ message: "conversationId không hợp lệ" });
    }

    const conversation = await Conversation.findById(conversationId);

    if (!conversation) {
      return res
        .status(404)
        .json({ message: "Không tìm thấy cuộc trò chuyện" });
    }

    // giống kiểm tra khi gọi thoại 1-1: phải là chat direct, có cả mình và người nhận
    const memberIds = conversation.participants.map((p) => p.userId.toString());
    const isOurDirectChat =
      conversation.type === "direct" &&
      memberIds.includes(me) &&
      memberIds.includes(recipientId.toString());

    if (!isOurDirectChat) {
      return res
        .status(403)
        .json({ message: "Bạn không ở trong cuộc trò chuyện này" });
    }

    req.conversation = conversation;
    next();
  } catch (error) {
    console.error("Lỗi checkDirectConversation", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};
