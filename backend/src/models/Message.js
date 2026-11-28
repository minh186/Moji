import mongoose from "mongoose";

// Thông tin cuộc gọi (chỉ có ở tin nhắn lịch sử cuộc gọi)
const callSchema = new mongoose.Schema(
  {
    callType: {
      type: String,
      enum: ["audio", "video"],
      required: true,
    },
    status: {
      type: String,
      enum: ["completed", "missed", "rejected", "cancelled"],
      required: true,
    },
    duration: {
      type: Number, // thời lượng cuộc gọi (giây), chỉ > 0 khi completed
      default: 0,
    },
    isGroup: {
      type: Boolean, // true = cuộc gọi nhóm
      default: false,
    },
    participantCount: {
      type: Number, // số người đông nhất từng có trong cuộc gọi nhóm
      default: 0,
    },
  },
  {
    _id: false,
  },
);

// File đính kèm: tài liệu, video hoặc tin nhắn thoại (ảnh vẫn dùng field imgUrl như cũ)
const attachmentSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ["file", "video", "audio"], // audio = tin nhắn thoại (ghi âm)
      required: true,
    },
    url: {
      type: String, // link file trên Cloudinary
      required: true,
    },
    thumbnailUrl: {
      type: String, // ảnh bìa, chỉ có ở video
      default: null,
    },
    name: {
      type: String, // tên file gốc, ví dụ "Báo cáo tuần 1.docx"
      default: null,
    },
    size: {
      type: Number, // dung lượng file (byte)
      default: 0,
    },
    mimeType: {
      type: String, // định dạng file, ví dụ "application/pdf"
      default: null,
    },
    duration: {
      type: Number, // thời lượng (giây), chỉ có ở video và tin nhắn thoại
      default: 0,
    },
  },
  {
    _id: false,
  },
);

// Cảm xúc (reaction) của 1 người với tin nhắn. Mỗi người chỉ thả được 1 cảm xúc
// cho 1 tin (giống Messenger): thả emoji khác thì thay emoji cũ
const reactionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    emoji: {
      type: String, // ví dụ "❤️"
      required: true,
    },
  },
  {
    _id: false,
  },
);

// Tin nhắn gốc mà tin này trả lời. Lưu sẵn 1 bản tóm tắt (ai gửi, nội dung ngắn)
// để hiện trích dẫn ngay, không phải tìm lại tin gốc mỗi lần mở đoạn chat
const replyToSchema = new mongoose.Schema(
  {
    messageId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Message",
      required: true,
    },
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    content: {
      type: String, // chữ của tin gốc, hoặc "📷 Đã gửi một ảnh", "🎤 Tin nhắn thoại"...
      default: null,
    },
    imgUrl: {
      type: String, // tin gốc là ảnh → hiện ảnh nhỏ trong trích dẫn
      default: null,
    },
    isRecalled: {
      type: Boolean, // tin gốc đã bị thu hồi → trích dẫn chỉ ghi "Tin nhắn đã bị thu hồi"
      default: false,
    },
  },
  {
    _id: false,
  },
);

const messageSchema = new mongoose.Schema(
  {
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Conversation",
      required: true,
      index: true,
    },
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    content: {
      type: String,
      trim: true,
    },
    imgUrl: {
      type: String,
    },
    call: {
      type: callSchema,
      default: null,
    },
    attachment: {
      type: attachmentSchema,
      default: null,
    },
    // tin nhắn hệ thống: thông báo hiện ở giữa khung chat,
    // ví dụ "Minh đã đổi tên nhóm thành Lớp 12A" (nội dung nằm ở field content)
    isSystem: {
      type: Boolean,
      default: false,
    },
    // ── Cảm xúc, trả lời, thu hồi, ghim ──
    reactions: {
      type: [reactionSchema],
      default: [],
    },
    replyTo: {
      type: replyToSchema, // null = không trả lời tin nào
      default: null,
    },
    // đã thu hồi: nội dung, ảnh, file đều bị xoá, chỉ còn dòng "đã thu hồi một tin nhắn"
    isRecalled: {
      type: Boolean,
      default: false,
    },
    pinnedAt: {
      type: Date, // null = chưa ghim
      default: null,
    },
    pinnedBy: {
      type: mongoose.Schema.Types.ObjectId, // người đã ghim tin này
      ref: "User",
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

messageSchema.index({ conversationId: 1, createdAt: -1 }); // tin nhắn mới nhất hiện lên đầu
// lấy nhanh các tin đã ghim của 1 đoạn chat (chỉ lưu các tin CÓ ghim nên index rất nhỏ)
messageSchema.index(
  { conversationId: 1, pinnedAt: -1 },
  { partialFilterExpression: { pinnedAt: { $type: "date" } } },
);

const Message = mongoose.model("Message", messageSchema);
export default Message;
