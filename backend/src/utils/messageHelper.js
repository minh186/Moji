import mongoose from "mongoose";
import Message from "../models/Message.js";
import { ENCRYPTED_PREVIEW } from "./e2eeHelper.js";

// Nội dung preview hiển thị ở sidebar cho tin nhắn cuộc gọi
const formatCallPreview = (call) => {
  const icon = call.callType === "video" ? "📹" : "📞";
  const label = call.callType === "video" ? "Cuộc gọi video" : "Cuộc gọi thoại";

  if (call.isGroup) {
    if (call.status === "completed") {
      return `${icon} ${label} nhóm · ${call.participantCount} người`;
    }
    if (call.status === "cancelled") return `${icon} ${label} nhóm đã huỷ`;
    return `${icon} ${label} nhóm nhỡ`;
  }

  if (call.status === "completed") {
    const minutes = Math.floor(call.duration / 60);
    const seconds = String(call.duration % 60).padStart(2, "0");
    return `${icon} ${label} · ${minutes}:${seconds}`;
  }

  if (call.status === "rejected") return `${icon} ${label} bị từ chối`;
  return `${icon} ${label} nhỡ`;
};

// Nội dung preview ở sidebar cho từng loại file đính kèm
const ATTACHMENT_PREVIEWS = {
  file: "📎 Đã gửi một file",
  video: "🎬 Đã gửi một video",
  audio: "🎤 Tin nhắn thoại",
};

// Tin đã thu hồi: sidebar và trích dẫn trả lời chỉ hiện dòng này
export const RECALLED_PREVIEW = "Tin nhắn đã bị thu hồi";

// Nội dung preview của tin nhắn ở sidebar (text, ảnh, file đính kèm hoặc cuộc gọi)
export const getMessagePreview = (message) => {
  if (message.isRecalled) return RECALLED_PREVIEW;
  // tin đã mã hóa: server không đọc được, máy người dùng sẽ tự giải mã để hiện chữ thật
  if (message.encrypted) return ENCRYPTED_PREVIEW;
  if (message.content) return message.content;
  if (message.imgUrl) return "📷 Đã gửi một ảnh";
  if (message.attachment) {
    return ATTACHMENT_PREVIEWS[message.attachment.type] || "📎 Đã gửi một file";
  }
  if (message.call) return formatCallPreview(message.call);
  return "";
};

// ─── Kiểm tra file đính kèm do frontend gửi lên ──────────────────────────────
const ATTACHMENT_TYPES = ["file", "video", "audio"];

// Chỉ nhận link nằm trên tài khoản Cloudinary của app (tức là link do API upload
// của mình trả về), để không ai gửi được link lạ (ví dụ link lừa đảo) giả làm file.
// Moji AI cũng dùng hàm này: server tự tải ảnh / ghi âm về để gửi cho AI,
// nên chỉ được tải từ Cloudinary của app, không tải link lạ
export const isOwnCloudinaryUrl = (url) =>
  typeof url === "string" &&
  url.startsWith(
    `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/`,
  );

// Link ảnh tin nhắn: phải là ảnh do API upload-image của app trả về.
// Nếu nhận link bất kỳ, ai đó có thể gửi ảnh từ trang web lạ: khi người nhận mở
// đoạn chat, trình duyệt tự tải ảnh đó → trang kia biết IP, giờ online của người nhận
export const isOwnImageUrl = (url) =>
  isOwnCloudinaryUrl(url) && url.includes("/image/upload/");

// Trả về attachment đã được làm sạch (chỉ giữ các field cần thiết),
// hoặc null nếu không hợp lệ
export const normalizeAttachment = (attachment) => {
  if (!attachment || typeof attachment !== "object") return null;

  const { type, url, thumbnailUrl, name, size, mimeType, duration } =
    attachment;

  if (!ATTACHMENT_TYPES.includes(type) || !isOwnCloudinaryUrl(url)) {
    return null;
  }

  return {
    type,
    url,
    thumbnailUrl: isOwnCloudinaryUrl(thumbnailUrl) ? thumbnailUrl : null,
    name: typeof name === "string" ? name.slice(0, 255) : null,
    size: Number(size) || 0,
    mimeType: typeof mimeType === "string" ? mimeType : null,
    duration: Number(duration) || 0,
  };
};

// ─── File đính kèm của tin đã mã hóa đầu cuối ────────────────────────────────
// Ảnh đã mã hóa cũng là file đính kèm (server không biết nó là ảnh thật hay không)
const ENCRYPTED_ATTACHMENT_TYPES = ["image", ...ATTACHMENT_TYPES];
// video lớn nhất (25MB) cắt thành 4 phần 8MB, để dư 1 chút
const MAX_FILE_PARTS = 10;

// Link bản mã: phải là file raw do API upload-encrypted của app trả về
const isOwnEncryptedUrl = (url) =>
  isOwnCloudinaryUrl(url) && url.includes("/raw/upload/");

// Chỉ giữ loại file và LINK của bản mã. Tên file, dung lượng, khóa mở file... phải nằm trong
// phần đã mã hóa của tin nhắn; lỡ có gửi kèm ở đây thì cũng bỏ, không lưu vào database.
// Trả về null nếu không hợp lệ
export const normalizeEncryptedAttachment = (attachment) => {
  if (!attachment || typeof attachment !== "object") return null;

  const { type, url, nextUrls, thumbnailUrl } = attachment;
  const otherParts = nextUrls ?? []; // file lớn: link của phần thứ 2, 3...

  if (
    !ENCRYPTED_ATTACHMENT_TYPES.includes(type) ||
    !isOwnEncryptedUrl(url) ||
    !Array.isArray(otherParts) ||
    otherParts.length >= MAX_FILE_PARTS ||
    !otherParts.every(isOwnEncryptedUrl) ||
    (thumbnailUrl && !isOwnEncryptedUrl(thumbnailUrl))
  ) {
    return null;
  }

  return {
    type,
    url,
    nextUrls: otherParts.length > 0 ? otherParts : undefined,
    thumbnailUrl: thumbnailUrl || null,
  };
};

export const updateConversationAfterCreateMessage = (
  conversation,
  message,
  senderId,
) => {
  // Nếu là ảnh-only hoặc cuộc gọi thì hiển thị preview tương ứng ở sidebar
  const lastMessageContent = getMessagePreview(message);

  conversation.set({
    // khi tin nhắn gửi đi, reset trạng thái đã xem
    seenBy: [],
    // cập nhật thông tin
    lastMessageAt: message.createdAt,
    lastMessage: {
      _id: message._id,
      content: lastMessageContent,
      senderId,
      createdAt: message.createdAt,
      // tin đã mã hóa → gửi kèm bản mã để sidebar tự giải mã trên máy
      encrypted: message.encrypted ?? null,
    },
  });

  // xử lý số tin nhắn chưa đọc của mỗi người
  // khi có tin nhắn mới, tin nhắn chưa đọc của người gửi = 0, của người nhận +1
  conversation.participants.forEach((p) => {
    const memberId = p.userId.toString();
    const isSender = memberId === senderId.toString();
    const prevCount = conversation.unreadCounts.get(memberId) || 0;
    conversation.unreadCounts.set(memberId, isSender ? 0 : prevCount + 1);
  });
};

// Emit event "new-message" tới tất cả thành viên trong conversation
export const emitNewMessage = (io, conversation, message) => {
  io.to(conversation._id.toString()).emit("new-message", {
    message,
    conversation: {
      _id: conversation._id,
      lastMessage: conversation.lastMessage,
      lastMessageAt: conversation.lastMessageAt,
    },
    unreadCounts: conversation.unreadCounts,
  });
};

// ═════════════════════════════════════════════════════════════════════════════
// Cảm xúc, trả lời, thu hồi, ghim tin nhắn
// ═════════════════════════════════════════════════════════════════════════════

// Lỗi có kèm mã HTTP (vd 400, 404) để controller trả về đúng câu báo lỗi cho frontend
export class MessageActionError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ─── Trả lời tin nhắn ─────────────────────────────────────────────────────────
// Tìm tin gốc (phải nằm trong ĐÚNG cuộc trò chuyện đang gửi) và tạo bản tóm tắt
// để lưu vào field replyTo của tin mới. Không trả lời tin nào thì trả về null.
// Tin gốc không hợp lệ (không có, ở đoạn chat khác, tin hệ thống, đã thu hồi) → ném lỗi 400
export const buildReplyTo = async (conversation, senderId, replyToId) => {
  if (!replyToId) return null;

  // người gửi phải ở trong đoạn chat này thì mới được trích dẫn tin của đoạn chat đó
  const isMember = conversation?.participants.some(
    (p) => p.userId.toString() === senderId.toString(),
  );

  if (!isMember || !mongoose.isValidObjectId(replyToId)) {
    throw new MessageActionError(400, "Tin nhắn trả lời không hợp lệ");
  }

  const original = await Message.findOne({
    _id: replyToId,
    conversationId: conversation._id,
  }).lean();

  if (!original || original.isSystem) {
    throw new MessageActionError(400, "Không tìm thấy tin nhắn để trả lời");
  }

  if (original.isRecalled) {
    throw new MessageActionError(400, "Tin nhắn này đã bị thu hồi");
  }

  return {
    messageId: original._id,
    senderId: original.senderId,
    // chữ dài thì chỉ lưu 200 ký tự đầu, trích dẫn chỉ hiện 1-2 dòng
    // (tin gốc đã mã hóa thì server không cắt được, để null và chép nguyên bản mã ở dưới)
    content: original.encrypted
      ? null
      : getMessagePreview(original).slice(0, 200),
    imgUrl: original.imgUrl || null,
    isRecalled: false,
    encrypted: original.encrypted ?? null,
    // tin gốc là ảnh đã mã hóa → chép link bản mã để máy người xem tự mở ảnh nhỏ
    attachment:
      original.encrypted && original.attachment?.type === "image"
        ? original.attachment
        : null,
  };
};

// ─── Cảm xúc ──────────────────────────────────────────────────────────────────
const EMOJI_MAX_LENGTH = 16; // 1 emoji (kể cả emoji ghép như 👨‍👩‍👧) chỉ dài vài ký tự

// Chỉ nhận đúng 1 emoji (không nhận chữ thường, để không ai "thả cảm xúc" bằng 1 câu dài)
export const isValidEmoji = (emoji) =>
  typeof emoji === "string" &&
  emoji.length > 0 &&
  emoji.length <= EMOJI_MAX_LENGTH &&
  /^[\p{Extended_Pictographic}\p{Emoji_Component}\u200d\ufe0f]+$/u.test(
    emoji,
  ) &&
  // phải có ít nhất 1 hình emoji thật (cờ 🇻🇳 và phím số 1️⃣ ghép từ ký tự riêng)
  /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(emoji);

// ─── Báo cho mọi người trong đoạn chat: 1 tin nhắn vừa thay đổi ──────────────
// (thả cảm xúc, thu hồi, ghim / bỏ ghim). Gửi cả tin nhắn đã cập nhật để frontend
// thay thẳng vào danh sách. conversation: chỉ gửi kèm khi tin cuối ở sidebar đổi (thu hồi)
export const emitMessageUpdated = (io, message, conversation = null) => {
  io.to(message.conversationId.toString()).emit("message-updated", {
    message,
    conversation: conversation
      ? {
          _id: conversation._id,
          lastMessage: conversation.lastMessage,
          lastMessageAt: conversation.lastMessageAt,
        }
      : null,
  });
};
