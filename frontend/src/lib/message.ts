import type { AttachmentType, Message, Reaction } from "@/types/chat";
import type { MyKeys, PeerKeys } from "@/types/e2ee";

// ─── Các hàm nhỏ dùng chung cho cảm xúc, trả lời, thu hồi, ghim ─────────────

// 6 cảm xúc nhanh (giống Messenger). Muốn emoji khác thì bấm "+" để mở bảng emoji
export const QUICK_REACTIONS = ["👍", "❤️", "😆", "😮", "😢", "😡"];

// Tin đã thu hồi: các nơi hiện nội dung tóm tắt (thanh ghim, trích dẫn) đều ghi thế này
export const RECALLED_TEXT = "Tin nhắn đã bị thu hồi";

// Dòng xem trước ở sidebar và trong trích dẫn khi tin gốc là file. File không mã hóa thì server
// ghi sẵn (ATTACHMENT_PREVIEWS ở backend), file đã mã hóa thì server không biết nên máy mình tự ghi
export const FILE_PREVIEWS: Record<AttachmentType, string> = {
  image: "📷 Đã gửi một ảnh",
  video: "🎬 Đã gửi một video",
  audio: "🎤 Tin nhắn thoại",
  file: "📎 Đã gửi một file",
};

// Nội dung ngắn gọn của 1 tin nhắn, dùng cho: thanh "Đang trả lời", thanh tin ghim
// (giống dòng xem trước ở sidebar: có chữ thì lấy chữ, không thì ghi loại tin)
export const getMessageSummary = (message: Message) => {
  if (message.isRecalled) return RECALLED_TEXT;
  if (message.content) return message.content;
  if (message.imgUrl || message.attachment?.type === "image") return "📷 Ảnh";
  if (message.attachment?.type === "video") return "🎬 Video";
  if (message.attachment?.type === "audio") return "🎤 Tin nhắn thoại";
  if (message.attachment) return `📎 ${message.attachment.name ?? "File"}`;
  if (message.call) return "📞 Cuộc gọi";
  return "";
};

// Tin này có các nút cảm xúc / trả lời / 3 chấm không
// (thông báo hệ thống và tin đã thu hồi thì không)
export const canInteract = (message: Message) =>
  !message.isSystem && !message.isRecalled;

// ─── Ghi chú về mã hóa đầu cuối trong khung chat 1-1 ─────────────────────────
// Server quyết định đưa cho mình tin nào và theo thứ tự nào. Nên 2 chuyện dưới đây phải ghi
// ngay trong khung chat, đừng để người đọc tưởng tin nào cũng được bảo vệ như nhau:
// - unencryptedIds: đoạn chat đã mã hóa rồi mà tin này (chữ, ảnh, file) lại không. Server thật
//   không nhận tin như vậy nữa, nên có thể nó bị chèn vào
// - keyChangedIds: từ tin này trở đi bạn chat dùng khóa khác (Messenger cũng báo chuyện này).
//   Mã bảo mật chỉ xác nhận khóa ĐANG dùng, không nói gì về các tin nằm phía trên dòng báo đó
// - keyChangedAtEnd: khóa đã đổi, nhưng chưa có tin nào dùng khóa mới
export const getE2eeNotes = (
  messages: Message[],
  myKeys?: MyKeys | null,
  peerKeys?: PeerKeys | null,
) => {
  const unencryptedIds = new Set<string>();
  const keyChangedIds = new Set<string>();
  // Từ lúc máy này biết cả 2 người đều đã có khóa. Không thể chỉ xem "phía trên có tin mã hóa
  // chưa": chèn 1 lúc cả trang tin giả thì trong các tin vừa tải không có tin mã hóa nào
  const encryptedSince =
    myKeys && peerKeys ? Math.max(myKeys.since, peerKeys.since) : Infinity;
  let hasEncrypted = false;
  let peerKey: string | undefined; // khóa của bạn chat trong tin mã hóa ngay trước đó

  // từ tin cũ nhất tới tin mới nhất
  for (const m of messages) {
    if (!m.encrypted) {
      const shouldBeEncrypted =
        hasEncrypted || new Date(m.createdAt).getTime() > encryptedSince;
      const hasContent = m.content || m.imgUrl || m.attachment;
      if (shouldBeEncrypted && hasContent && !m.isSystem) {
        unencryptedIds.add(m._id);
      }
      continue;
    }
    hasEncrypted = true;
    if (m.decryptError) continue; // không hiện nội dung → không cần ghi chú về khóa

    const key = m.isOwn ? m.encrypted.rk : m.encrypted.sk;
    if (peerKey && key !== peerKey) keyChangedIds.add(m._id);
    peerKey = key;
  }

  return {
    unencryptedIds,
    keyChangedIds,
    keyChangedAtEnd: !!peerKey && !!peerKeys && peerKey !== peerKeys.publicKey,
  };
};

// Gom cảm xúc theo emoji, emoji nhiều người thả nhất đứng trước
// vd [{ emoji: "❤️", userIds: [a, b] }, { emoji: "😆", userIds: [c] }]
export const groupReactions = (reactions: Reaction[] = []) => {
  const groups = new Map<string, string[]>();
  for (const r of reactions) {
    groups.set(r.emoji, [...(groups.get(r.emoji) ?? []), r.userId]);
  }
  return [...groups.entries()]
    .map(([emoji, userIds]) => ({ emoji, userIds }))
    .sort((a, b) => b.userIds.length - a.userIds.length);
};
