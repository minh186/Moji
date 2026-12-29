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
  normalizeEncryptedAttachment,
  RECALLED_PREVIEW,
  updateConversationAfterCreateMessage,
} from "../utils/messageHelper.js";
import {
  createSystemMessage,
  formatConversation,
} from "../utils/conversationHelper.js";
import { io } from "../socket/index.js";
import User from "../models/User.js";
import { E2EE_FILE, normalizeEncrypted } from "../utils/e2eeHelper.js";
import { mentionsAi } from "../utils/aiHelper.js";
import { replyToGroupMention } from "./aiController.js";
import {
  getMediaUrl,
  uploadEncryptedFromBuffer,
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

// ─── Upload 1 phần của file đã mã hóa đầu cuối (chat 1-1) ─────────────────────
// POST /api/messages/upload-encrypted
// Máy người gửi đã mã hóa ảnh / video / tài liệu / ghi âm rồi mới gửi lên. Server chỉ cất hộ
// lên Cloudinary và trả link, không biết bên trong là gì
export const uploadEncryptedFile = async (req, res) => {
  try {
    const file = req.file;

    if (!file) {
      return res.status(400).json({ message: "Không tìm thấy file" });
    }

    const result = await uploadEncryptedFromBuffer(file.buffer);

    return res.status(200).json({ url: result.secure_url });
  } catch (error) {
    console.error("Lỗi khi upload file đã mã hóa", error);
    return res.status(500).json({ message: "Lỗi upload file" });
  }
};

// ─── Kiểm tra nội dung tin nhắn (dùng chung cho tin 1-1 và tin nhóm) ─────────
// Trả về câu báo lỗi nếu không hợp lệ, null nếu hợp lệ
const validateMessageBody = (content, imgUrl, attachment, encrypted) => {
  if (content != null && typeof content !== "string") {
    return "Nội dung tin nhắn không hợp lệ";
  }

  // Tin đã mã hóa đầu cuối: nội dung thật nằm trong "encrypted", không được gửi kèm chữ, ảnh
  // chưa mã hóa (nếu không, chúng nằm trong database mà người dùng tưởng đã được mã hóa)
  if (encrypted != null) {
    const cleanEncrypted = normalizeEncrypted(encrypted);
    if (!cleanEncrypted) return "Tin nhắn mã hóa không hợp lệ hoặc quá dài";
    if (content?.trim() || imgUrl) {
      return "Tin nhắn mã hóa không được kèm chữ hoặc ảnh chưa mã hóa";
    }

    // tin có file thì phải kèm link bản mã của file, tin chữ thì không được kèm file nào
    const isValidAttachment =
      cleanEncrypted.v === E2EE_FILE
        ? normalizeEncryptedAttachment(attachment)
        : !attachment;
    return isValidAttachment ? null : "File đính kèm không hợp lệ";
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

// ─── Mã hóa đầu cuối: kiểm tra tin 1-1 trước khi lưu ──────────────────────────
// Server không đọc được tin mã hóa, nhưng vẫn kiểm tra được 2 điều để tránh lỗi:
// 1. Tin mã hóa phải dùng ĐÚNG khóa hiện tại của 2 người. Nếu 1 người vừa tạo khóa mới
//    (vd quên PIN) mà máy kia vẫn dùng khóa cũ, người nhận sẽ không giải mã được
//    → báo lỗi 409 để máy người gửi lấy khóa mới rồi mã hóa lại
// 2. Cả 2 người đều đã bật mã hóa thì KHÔNG nhận chữ, ảnh, file chưa mã hóa nữa (vd 1 tab cũ
//    chưa tải lại trang sau khi cập nhật app), để tin không bị lưu dạng đọc được
// Trả về { status, message, code } nếu không hợp lệ, null nếu hợp lệ
const checkDirectE2ee = async (sender, recipientId, encrypted) => {
  const recipient = await User.findById(recipientId)
    .select("e2ee.publicKey")
    .lean();
  const senderKey = sender.e2ee?.publicKey ?? null;
  const recipientKey = recipient?.e2ee?.publicKey ?? null;

  if (encrypted) {
    if (!senderKey || encrypted.sk !== senderKey) {
      return {
        status: 409,
        code: "SENDER_KEY_CHANGED",
        message: "Khóa mã hóa của bạn đã thay đổi. Hãy nhập lại mã PIN.",
      };
    }
    // hiếm gặp (vd vừa xoá dữ liệu trong database). Báo riêng để app không quay về gửi
    // chữ thường: người gửi đang tưởng tin được mã hóa
    if (!recipientKey) {
      return {
        status: 409,
        code: "RECIPIENT_KEY_MISSING",
        message:
          "Server không còn khóa mã hóa của người nhận nên tin chưa được gửi. Nhờ họ mở Moji và bật lại mã hóa đầu cuối.",
      };
    }
    if (encrypted.rk !== recipientKey) {
      return {
        status: 409,
        code: "RECIPIENT_KEY_CHANGED",
        message: "Khóa mã hóa của người nhận đã thay đổi. Hãy gửi lại.",
      };
    }
    return null;
  }

  if (senderKey && recipientKey) {
    return {
      status: 409,
      code: "E2EE_REQUIRED",
      message:
        "Đoạn chat này đã được mã hóa đầu cuối. Hãy tải lại trang rồi gửi lại.",
    };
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
      encrypted, // nội dung đã mã hóa đầu cuối (khi cả 2 người đã bật mã hóa)
    } = req.body;
    const senderId = req.user._id;

    const invalid = validateMessageBody(content, imgUrl, attachment, encrypted);
    if (invalid) {
      return res.status(400).json({ message: invalid });
    }
    const cleanEncrypted = normalizeEncrypted(encrypted);
    const cleanAttachment = cleanEncrypted
      ? normalizeEncryptedAttachment(attachment)
      : normalizeAttachment(attachment);

    const e2eeError = await checkDirectE2ee(
      req.user,
      recipientId,
      cleanEncrypted,
    );
    if (e2eeError) {
      return res
        .status(e2eeError.status)
        .json({ message: e2eeError.message, code: e2eeError.code });
    }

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
      encrypted: cleanEncrypted,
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

    // chat nhóm chưa mã hóa đầu cuối (bước sau mới làm) → không nhận "encrypted"
    if (req.body.encrypted != null) {
      return res
        .status(400)
        .json({ message: "Chat nhóm chưa hỗ trợ mã hóa đầu cuối" });
    }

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
      encrypted: null, // xoá luôn bản mã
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
          "replyTo.encrypted": null,
          "replyTo.attachment": null,
          "replyTo.isRecalled": true,
        },
      },
    );

    // tin bị thu hồi đang là tin cuối hiện ở sidebar → đổi dòng preview
    const isLastMessage =
      conversation.lastMessage?._id?.toString() === message._id.toString();

    if (isLastMessage) {
      conversation.set("lastMessage.content", RECALLED_PREVIEW);
      conversation.set("lastMessage.encrypted", null);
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
