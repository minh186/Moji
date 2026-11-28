import mongoose from "mongoose";
import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";

// ─── Kiểm tra user được thao tác trên 1 tin nhắn (lấy id từ URL :messageId) ────
// Dùng cho các route dạng /api/messages/:messageId/... (thả cảm xúc, thu hồi, ghim)
// Hợp lệ khi: tin nhắn có thật, user là thành viên của đoạn chat chứa tin đó,
// tin đó không phải thông báo hệ thống và chưa bị thu hồi.
// Nếu hợp lệ: gắn req.message và req.conversation để controller dùng luôn
export const checkMessageAccess = async (req, res, next) => {
  try {
    const { messageId } = req.params;
    const userId = req.user._id.toString();

    if (!mongoose.isValidObjectId(messageId)) {
      return res.status(400).json({ message: "messageId không hợp lệ" });
    }

    const message = await Message.findById(messageId);

    if (!message) {
      return res.status(404).json({ message: "Không tìm thấy tin nhắn" });
    }

    const conversation = await Conversation.findById(message.conversationId);

    const isMember = conversation?.participants.some(
      (p) => p.userId.toString() === userId,
    );

    // không phải thành viên → trả về 404 như không có tin này,
    // để người ngoài không dò được id tin nhắn của đoạn chat khác
    if (!isMember) {
      return res.status(404).json({ message: "Không tìm thấy tin nhắn" });
    }

    // Moji AI không có các chức năng này
    if (conversation.type === "ai") {
      return res
        .status(400)
        .json({
          message: "Đoạn chat với Moji AI không dùng được chức năng này",
        });
    }

    if (message.isSystem) {
      return res
        .status(400)
        .json({ message: "Không thể thao tác với thông báo hệ thống" });
    }

    if (message.isRecalled) {
      return res.status(400).json({ message: "Tin nhắn này đã bị thu hồi" });
    }

    req.message = message;
    req.conversation = conversation;
    next();
  } catch (error) {
    console.error("Lỗi checkMessageAccess", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// ─── Chỉ người gửi tin mới được làm (đặt SAU checkMessageAccess) ───────────────
// Dùng cho thu hồi: chỉ thu hồi được tin của chính mình
export const requireMessageSender = (req, res, next) => {
  if (req.message.senderId.toString() !== req.user._id.toString()) {
    return res
      .status(403)
      .json({ message: "Bạn chỉ có thể thu hồi tin nhắn của mình" });
  }

  next();
};
