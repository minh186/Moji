import type { CallInfo } from "./call";

export interface Participant {
  _id: string;
  displayName: string;
  avatarUrl?: string | null;
  lastActiveAt?: string | null; // giờ hoạt động gần nhất (null = chưa có, xem ActivityText)
  joinedAt: string;
  nickname?: string | null; // biệt danh trong cuộc trò chuyện (mọi thành viên đều thấy)
}

export interface SeenUser {
  _id: string;
  displayName?: string;
  avatarUrl?: string | null;
}

export interface Group {
  name: string;
  createdBy: string;
}

// Nội dung đã mã hóa đầu cuối (xem lib/e2ee.ts). Server chỉ cất giữ, không đọc được
export interface EncryptedPayload {
  v: number; // bên trong là gì: 1 = chữ, 2 = thông tin của 1 file (tên, khóa mở file...)
  sk: string; // khóa công khai người gửi
  rk: string; // khóa công khai người nhận
  iv: string; // số ngẫu nhiên 12 byte (base64)
  ct: string; // bản mã (base64)
}

// Vì sao tin mã hóa chưa hiện được chữ:
// - loading: máy đang kiểm tra khóa của mình / unsupported: trình duyệt không giải mã được
// - locked: máy này chưa nhập mã PIN
// - old-key: tin được mã hóa cho 1 khóa cũ của mình, máy này không có khóa đó
// - checking: đang hỏi server khóa lạ trong tin có đúng của người kia không
// - unverified: khóa trong tin KHÔNG phải của người kia → có thể là tin giả mạo
// - broken: bản mã bị sửa / hỏng
export type DecryptError =
  | "loading"
  | "unsupported"
  | "locked"
  | "old-key"
  | "checking"
  | "unverified"
  | "broken";

export interface LastMessage {
  _id: string;
  content: string;
  encrypted?: EncryptedPayload | null; // tin cuối đã mã hóa (content lúc đầu là chữ thay thế)
  createdAt: string;
  sender: {
    _id: string;
    displayName: string;
    avatarUrl?: string | null;
  };
}

export interface Conversation {
  _id: string;
  type: "direct" | "group" | "ai"; // ai = trò chuyện với Moji AI
  group: Group;
  participants: Participant[];
  lastMessageAt: string;
  seenBy: SeenUser[];
  lastMessage: LastMessage | null;
  unreadCounts: Record<string, number>; // key = userId, value = unread count
  isFriend?: boolean; // chỉ có ở chat direct: false = đã xoá bạn, không nhắn tiếp được
  createdAt: string;
  updatedAt: string;
}

export interface ConversationResponse {
  conversations: Conversation[];
}

// Loại file đính kèm. audio = tin nhắn thoại, image = ảnh ĐÃ MÃ HÓA đầu cuối
// (ảnh không mã hóa vẫn dùng field imgUrl riêng như cũ)
export type AttachmentType = "file" | "video" | "audio" | "image";

export interface Attachment {
  type: AttachmentType;
  url: string; // file đã mã hóa thì đây là link của BẢN MÃ, không mở thẳng được
  thumbnailUrl?: string | null; // ảnh bìa (chỉ có ở video)
  name?: string | null; // tên file gốc
  size?: number; // dung lượng (byte)
  mimeType?: string | null;
  duration?: number; // thời lượng (giây) của video và tin nhắn thoại

  // ── Chỉ có ở file đã mã hóa đầu cuối (chat 1-1) ──
  nextUrls?: string[]; // file lớn bị cắt thành nhiều phần: link của phần thứ 2, 3...
  // Các field dưới KHÔNG do server gửi: máy mình giải mã tin nhắn mới có (lib/e2eeFile.ts)
  key?: string; // khóa mở file (có key = file đã mã hóa và máy này mở được)
  width?: number; // kích thước ảnh / video, để chừa sẵn chỗ trong lúc giải mã
  height?: number;
}

// 1 cảm xúc của 1 người với tin nhắn (mỗi người tối đa 1 cảm xúc / tin)
export interface Reaction {
  userId: string;
  emoji: string;
}

// Bản tóm tắt tin nhắn gốc mà tin này trả lời (lưu sẵn để hiện trích dẫn)
export interface ReplyTo {
  messageId: string;
  senderId: string;
  content: string | null; // chữ của tin gốc, hoặc "📷 Đã gửi một ảnh"...
  imgUrl?: string | null; // tin gốc là ảnh → hiện ảnh nhỏ
  isRecalled?: boolean; // tin gốc đã bị thu hồi
  encrypted?: EncryptedPayload | null; // tin gốc đã mã hóa → máy mình giải mã ra content
  attachment?: Attachment | null; // tin gốc là ảnh đã mã hóa → giải mã để hiện ảnh nhỏ
}

export interface Message {
  _id: string;
  conversationId: string;
  senderId: string;
  content: string | null;
  // tin đã mã hóa đầu cuối: server gửi content = null, store giải mã xong thì điền chữ thật vào
  // content, hoặc điền tên + khóa mở file vào attachment (giao diện vẫn đọc 2 field này như trước)
  encrypted?: EncryptedPayload | null;
  decryptError?: DecryptError | null; // có giá trị = chưa giải mã được (content là chữ thay thế)
  imgUrl?: string | null;
  attachment?: Attachment | null; // file, video, tin nhắn thoại hoặc ảnh đã mã hóa
  call?: CallInfo | null; // chỉ có ở tin nhắn lịch sử cuộc gọi
  isSystem?: boolean; // tin nhắn hệ thống, vd "Minh đã đổi tên nhóm thành ..."
  reactions?: Reaction[]; // cảm xúc của mọi người
  replyTo?: ReplyTo | null; // tin này đang trả lời tin nào
  isRecalled?: boolean; // đã thu hồi → chỉ hiện "... đã thu hồi một tin nhắn"
  pinnedAt?: string | null; // thời điểm ghim (null = chưa ghim)
  pinnedBy?: string | null; // ai đã ghim
  updatedAt?: string | null;
  createdAt: string;
  isOwn?: boolean;
}

// ─── Menu chức năng của cuộc trò chuyện ──────────────────────────────────────

// Loại file khi xem "File phương tiện" (ảnh + video) hoặc "File" (tài liệu)
export type SharedAttachmentKind = "media" | "file";

// 1 tin nhắn có ảnh / video / tài liệu (GET /conversations/:id/attachments).
// Server chỉ gửi các field cần để hiện file. File đã mã hóa thì giải mã như tin nhắn thường
export type SharedAttachmentItem = Pick<
  Message,
  | "_id"
  | "conversationId"
  | "senderId"
  | "imgUrl"
  | "attachment"
  | "encrypted"
  | "decryptError"
  | "createdAt"
>;

export interface SharedAttachmentPage {
  items: SharedAttachmentItem[];
  nextCursor: string | null; // null = hết, không còn trang sau
}

// 1 tin nhắn tìm được khi tìm kiếm trong đoạn chat (GET /conversations/:id/messages/search)
export interface MessageSearchItem {
  _id: string;
  senderId: string;
  content: string;
  createdAt: string;
}

export interface MessageSearchPage {
  items: MessageSearchItem[];
  nextCursor: string | null; // null = hết, không còn trang sau
}

// Bấm vào kết quả tìm kiếm: 1 đoạn tin quanh tin đó
// (GET /conversations/:id/messages/around/:messageId)
export interface MessagesAroundPage {
  messages: Message[]; // cũ → mới, có cả tin được bấm vào
  nextCursor: string | null; // mốc tải tin CŨ hơn (null = hết)
  newerCursor: string | null; // mốc tải tin MỚI hơn (null = đã tới tin mới nhất)
}

// Đang xem đoạn tin cũ, kéo xuống: các tin mới hơn (GET /conversations/:id/messages/newer)
export interface NewerMessagesPage {
  messages: Message[]; // cũ → mới
  newerCursor: string | null; // null = đã tới tin mới nhất
}

// Socket "conversation-updated": tên nhóm / thành viên / biệt danh vừa thay đổi
export interface ConversationUpdatedPayload {
  _id: string;
  group: Group | null;
  participants: Participant[];
}

// Socket "removed-from-group": mình bị xoá khỏi nhóm hoặc đã rời nhóm (ở tab khác)
export interface RemovedFromGroupPayload {
  conversationId: string;
  reason: "removed" | "left";
}

// Socket "message-updated": 1 tin vừa được thả cảm xúc / thu hồi / ghim / bỏ ghim
export interface MessageUpdatedPayload {
  message: Message;
  // chỉ có khi tin cuối ở sidebar thay đổi (vd thu hồi đúng tin cuối cùng)
  conversation: {
    _id: string;
    lastMessage: {
      _id: string;
      content: string;
      encrypted?: EncryptedPayload | null;
      senderId: string;
      createdAt: string;
    } | null;
    lastMessageAt: string;
  } | null;
}
