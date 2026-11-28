import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import {
  buildReplyTo,
  emitMessageUpdated,
  emitNewMessage,
  isOwnImageUrl,
  isValidEmoji,
  MessageActionError,
  normalizeAttachment,
  RECALLED_PREVIEW,
  updateConversationAfterCreateMessage,
} from "../utils/messageHelper.js";
import {
  createSystemMessage,
  formatConversation,
} from "../utils/conversationHelper.js";
import { io } from "../socket/index.js";
import { mentionsAi } from "../utils/aiHelper.js";
import { replyToGroupMention } from "./aiController.js";
import {
  getMediaUrl,
  uploadMessageFileFromBuffer,
  uploadMessageImageFromBuffer,
  uploadMessageMediaFromBuffer,
} from "../middlewares/uploadMiddleware.js";

// ─── Upload ảnh tin nhắn lên Cloudinary ───────────────────────────────────────
// POST /api/messages/upload-image
export const uploadMessageImage = async (req, res) => {
  try {
    const file = req.file;

    if (!file) {
      return res.status(400).json({ message: "Không tìm thấy file ảnh" });
    }

    const result = await uploadMessageImageFromBuffer(file.buffer);

    return res.status(200).json({
      imgUrl: result.secure_url,
      publicId: result.public_id, // giữ lại để xoá sau nếu cần
    });
  } catch (error) {
    console.error("Lỗi khi upload ảnh tin nhắn", error);
    return res.status(500).json({ message: "Lỗi upload ảnh" });
  }
};

// ─── Upload tài liệu (PDF, Word, Excel...) lên Cloudinary ─────────────────────
// POST /api/messages/upload-file
export const uploadMessageFile = async (req, res) => {
  try {
    const file = req.file;

    if (!file) {
      return res.status(400).json({ message: "Không tìm thấy file" });
    }

    const result = await uploadMessageFileFromBuffer(
      file.buffer,
      file.originalname,
    );

    // Trả về thông tin file đính kèm, frontend gắn nó vào tin nhắn khi gửi
    return res.status(200).json({
      attachment: {
        type: "file",
        url: result.secure_url,
        name: file.originalname,
        size: file.size,
        mimeType: file.mimetype,
      },
    });
  } catch (error) {
    console.error("Lỗi khi upload file tin nhắn", error);
    return res.status(500).json({ message: "Lỗi upload file" });
  }
};

// ─── Upload video lên Cloudinary ──────────────────────────────────────────────
// POST /api/messages/upload-video
export const uploadMessageVideo = async (req, res) => {
  try {
    const file = req.file;

    if (!file) {
      return res.status(400).json({ message: "Không tìm thấy file video" });
    }

    const result = await uploadMessageMediaFromBuffer(file.buffer, "videos");

    return res.status(200).json({
      attachment: {
        type: "video",
        // Luôn phát dạng MP4 để trình duyệt nào cũng xem được (kể cả video .mov của iPhone)
        url: getMediaUrl(result.public_id, "mp4"),
        thumbnailUrl: getMediaUrl(result.public_id, "jpg"),
        name: file.originalname,
        size: file.size,
        mimeType: "video/mp4",
        duration: Math.round(result.duration || 0),
      },
    });
  } catch (error) {
    console.error("Lỗi khi upload video tin nhắn", error);
    return res.status(500).json({ message: "Lỗi upload video" });
  }
};

// ─── Upload tin nhắn thoại (ghi âm) lên Cloudinary ────────────────────────────
// POST /api/messages/upload-audio
export const uploadMessageAudio = async (req, res) => {
  try {
    const file = req.file;

    if (!file) {
      return res.status(400).json({ message: "Không tìm thấy file ghi âm" });
    }

    const result = await uploadMessageMediaFromBuffer(file.buffer, "voices");

    // File ghi âm từ Chrome thường không ghi sẵn thời lượng, nên ưu tiên số giây
    // Cloudinary đọc được, nếu không có thì dùng số giây frontend gửi kèm
    const duration = Math.round(
      result.duration || Number(req.body.duration) || 0,
    );

    return res.status(200).json({
      attachment: {
        type: "audio",
        // Chrome ghi ra webm, Safari ghi ra mp4 -> đổi hết sang MP3 để máy nào cũng nghe được
        url: getMediaUrl(result.public_id, "mp3"),
        size: file.size,
        mimeType: "audio/mpeg",
        duration,
      },
    });
  } catch (error) {
    console.error("Lỗi khi upload ghi âm", error);
    return res.status(500).json({ message: "Lỗi upload ghi âm" });
  }
};

// ─── Kiểm tra nội dung tin nhắn (dùng chung cho tin 1-1 và tin nhóm) ─────────
// Trả về câu báo lỗi nếu không hợp lệ, null nếu hợp lệ
const validateMessageBody = (content, imgUrl, attachment) => {
  if (content != null && typeof content !== "string") {
    return "Nội dung tin nhắn không hợp lệ";
  }

  if (imgUrl && !isOwnImageUrl(imgUrl)) {
    return "Ảnh không hợp lệ";
  }

  // Kiểm tra file đính kèm (nếu có)
  const cleanAttachment = normalizeAttachment(attachment);
  if (attachment && !cleanAttachment) {
    return "File đính kèm không hợp lệ";
  }

  // Phải có ít nhất 1 trong 3: text, ảnh hoặc file đính kèm
  if (!content?.trim() && !imgUrl && !cleanAttachment) {
    return "Tin nhắn phải có nội dung, ảnh hoặc file đính kèm";
  }

  return null;
};

// ─── Gửi tin nhắn trực tiếp (direct) ─────────────────────────────────────────
// POST /api/messages/direct
export const sendDirectMessage = async (req, res) => {
  try {
    const {
      recipientId,
      content,
      imgUrl,
      attachment,
      replyToId, // id tin nhắn đang trả lời (không trả lời tin nào thì không có)
    } = req.body;
    const senderId = req.user._id;

    const invalid = validateMessageBody(content, imgUrl, attachment);
    if (invalid) {
      return res.status(400).json({ message: invalid });
    }
    const cleanAttachment = normalizeAttachment(attachment);

    // đoạn chat 1-1 giữa mình và người nhận: checkDirectConversation đã tìm và kiểm tra
    // (null = 2 người chưa có đoạn chat nào → tạo mới ở bên dưới)
    let conversation = req.conversation;

    // đoạn chat chưa có tin nào (mới tạo ở bên dưới, hoặc vừa tạo bằng nút "Nhắn tin")
    // → người nhận chưa có đoạn chat này trên sidebar
    const isFirstMessage = !conversation?.lastMessage;

    // đang trả lời 1 tin → lấy bản tóm tắt của tin gốc
    // (làm TRƯỚC khi tạo conversation mới, để tin gốc sai thì không tạo thừa đoạn chat)
    const replyTo = await buildReplyTo(conversation, senderId, replyToId);

    // 2 người chưa có đoạn chat 1-1 nào → tạo mới
    if (!conversation) {
      conversation = await Conversation.create({
        type: "direct",
        participants: [
          { userId: senderId, joinedAt: new Date() },
          { userId: recipientId, joinedAt: new Date() },
        ],
        lastMessageAt: new Date(),
        unreadCounts: new Map(),
      });
    }

    // tạo tin nhắn mới
    const message = await Message.create({
      conversationId: conversation._id,
      senderId,
      content: content?.trim() || null,
      imgUrl: imgUrl || null,
      attachment: cleanAttachment,
      replyTo,
    });

    updateConversationAfterCreateMessage(conversation, message, senderId);

    // lưu lại tất cả thay đổi
    await conversation.save();

    // Cho mọi tab đang mở của 2 người vào room của đoạn chat. Lúc kết nối socket,
    // server chỉ cho vào room của những đoạn chat ĐÃ CÓ; đoạn chat vừa tạo thì người
    // nhận chưa ở trong room → không nhận được tin nhắn realtime (phải F5 mới thấy)
    const roomId = conversation._id.toString();
    io.in(senderId.toString()).socketsJoin(roomId);
    io.in(recipientId.toString()).socketsJoin(roomId);

    // tin đầu tiên → gửi cả đoạn chat cho 2 người để hiện lên sidebar.
    // Gửi TRƯỚC "new-message" để lúc tin nhắn tới, frontend đã có đoạn chat này
    if (isFirstMessage) {
      const formatted = await formatConversation(conversation._id);
      // gửi được tin direct nghĩa là 2 người đang là bạn (checkFriendship ở route)
      io.to(senderId.toString())
        .to(recipientId.toString())
        .emit("new-conversation", { ...formatted, isFriend: true });
    }

    emitNewMessage(io, conversation, message);

    return res.status(201).json({ message });
  } catch (error) {
    if (error instanceof MessageActionError) {
      return res.status(error.status).json({ message: error.message });
    }
    console.error("Lỗi xảy ra khi gửi tin nhắn trực tiếp", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// ─── Gửi tin nhắn nhóm (group) ────────────────────────────────────────────────
// POST /api/messages/group
export const sendGroupMessage = async (req, res) => {
  try {
    const { conversationId, content, imgUrl, attachment, replyToId } = req.body;
    const senderId = req.user._id;
    const conversation = req.conversation;

    const invalid = validateMessageBody(content, imgUrl, attachment);
    if (invalid) {
      return res.status(400).json({ message: invalid });
    }
    const cleanAttachment = normalizeAttachment(attachment);

    // đang trả lời 1 tin → lấy bản tóm tắt của tin gốc
    const replyTo = await buildReplyTo(conversation, senderId, replyToId);

    // tạo tin nhắn mới
    const message = await Message.create({
      conversationId,
      senderId,
      content: content?.trim() || null,
      imgUrl: imgUrl || null,
      attachment: cleanAttachment,
      replyTo,
    });

    // cập nhật lại thông tin cuộc trò chuyện
    updateConversationAfterCreateMessage(conversation, message, senderId);

    // lưu lại conversation
    await conversation.save();

    emitNewMessage(io, conversation, message);

    // tin có gọi "@Moji AI" → Moji AI đọc 20 tin gần nhất của nhóm rồi trả lời ngay
    // trong nhóm. Chạy ngầm (không "await"), người gửi không phải chờ AI trả lời
    if (conversation.type === "group" && mentionsAi(message.content)) {
      replyToGroupMention(conversation, req.user);
    }

    return res.status(201).json({ message });
  } catch (error) {
    if (error instanceof MessageActionError) {
      return res.status(error.status).json({ message: error.message });
    }
    console.error("Lỗi xảy ra khi gửi tin nhắn nhóm", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// ═════════════════════════════════════════════════════════════════════════════
// Cảm xúc, thu hồi, ghim tin nhắn
// (checkMessageAccess đã kiểm tra quyền và gắn sẵn req.message, req.conversation)
// Làm xong thì gửi socket "message-updated" để mọi người trong đoạn chat thấy ngay
// ═════════════════════════════════════════════════════════════════════════════

// ─── Thả / đổi / bỏ cảm xúc ───────────────────────────────────────────────────
// PUT /api/messages/:messageId/reaction   body: { emoji }  (emoji rỗng = bỏ cảm xúc)
// Mỗi người chỉ có 1 cảm xúc cho 1 tin: thả emoji mới thì emoji cũ bị thay
export const reactToMessage = async (req, res) => {
  try {
    const userId = req.user._id;
    const emoji = req.body?.emoji || null;

    if (emoji && !isValidEmoji(emoji)) {
      return res.status(400).json({ message: "Cảm xúc không hợp lệ" });
    }

    // Làm trong 1 lệnh duy nhất trên database: bỏ cảm xúc cũ của mình (nếu có),
    // rồi thêm cảm xúc mới vào cuối. Nhờ vậy nhiều người thả cùng lúc cũng không mất của ai
    const message = await Message.findOneAndUpdate(
      { _id: req.message._id, isRecalled: { $ne: true } },
      [
        {
          $set: {
            reactions: {
              $concatArrays: [
                {
                  $filter: {
                    input: { $ifNull: ["$reactions", []] },
                    cond: { $ne: ["$$this.userId", userId] },
                  },
                },
                emoji ? [{ userId, emoji }] : [],
              ],
            },
          },
        },
      ],
      { returnDocument: "after", updatePipeline: true },
    );

    if (!message) {
      return res.status(400).json({ message: "Tin nhắn này đã bị thu hồi" });
    }

    emitMessageUpdated(io, message);

    return res.status(200).json({ message });
  } catch (error) {
    console.error("Lỗi khi thả cảm xúc", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// ─── Thu hồi tin nhắn (chỉ tin của mình) ──────────────────────────────────────
// POST /api/messages/:messageId/recall
// Xoá nội dung, ảnh, file, cảm xúc, bỏ ghim. Tin vẫn nằm đúng chỗ trong đoạn chat
// nhưng chỉ còn dòng "... đã thu hồi một tin nhắn" (giống Messenger)
export const recallMessage = async (req, res) => {
  try {
    const message = req.message;
    const conversation = req.conversation;

    // tin lịch sử cuộc gọi do hệ thống tạo, không phải tin mình gõ → không thu hồi
    if (message.call) {
      return res
        .status(400)
        .json({ message: "Không thể thu hồi lịch sử cuộc gọi" });
    }

    message.set({
      isRecalled: true,
      content: null,
      imgUrl: null,
      attachment: null,
      reactions: [],
      replyTo: null,
      pinnedAt: null,
      pinnedBy: null,
    });
    await message.save();

    // các tin đang trích dẫn tin này cũng không được hiện lại nội dung cũ
    await Message.updateMany(
      { conversationId: conversation._id, "replyTo.messageId": message._id },
      {
        $set: {
          "replyTo.content": null,
          "replyTo.imgUrl": null,
          "replyTo.isRecalled": true,
        },
      },
    );

    // tin bị thu hồi đang là tin cuối hiện ở sidebar → đổi dòng preview
    const isLastMessage =
      conversation.lastMessage?._id?.toString() === message._id.toString();

    if (isLastMessage) {
      conversation.set("lastMessage.content", RECALLED_PREVIEW);
      await conversation.save();
    }

    emitMessageUpdated(io, message, isLastMessage ? conversation : null);

    return res.status(200).json({ message });
  } catch (error) {
    console.error("Lỗi khi thu hồi tin nhắn", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// ─── Ghim / bỏ ghim tin nhắn ──────────────────────────────────────────────────
// POST   /api/messages/:messageId/pin  → ghim
// DELETE /api/messages/:messageId/pin  → bỏ ghim
// Ai trong đoạn chat cũng ghim / bỏ ghim được (giống Messenger),
// và cả đoạn chat thấy thông báo "Minh đã ghim một tin nhắn."
const setPinned = (pinned) => async (req, res) => {
  try {
    const message = req.message;
    const actor = req.user;
    const isPinned = !!message.pinnedAt;

    if (pinned === isPinned) {
      return res.status(400).json({
        message: pinned ? "Tin nhắn đã được ghim" : "Tin nhắn chưa được ghim",
      });
    }

    message.set({
      pinnedAt: pinned ? new Date() : null,
      pinnedBy: pinned ? actor._id : null,
    });
    await message.save();

    emitMessageUpdated(io, message);

    await createSystemMessage(
      io,
      req.conversation,
      actor._id,
      pinned
        ? `${actor.displayName} đã ghim một tin nhắn.`
        : `${actor.displayName} đã bỏ ghim một tin nhắn.`,
    );

    return res.status(200).json({ message });
  } catch (error) {
    console.error("Lỗi khi ghim / bỏ ghim tin nhắn", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

export const pinMessage = setPinned(true);
export const unpinMessage = setPinned(false);
