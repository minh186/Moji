import type { Message, Reaction } from "@/types/chat";

// ─── Các hàm nhỏ dùng chung cho cảm xúc, trả lời, thu hồi, ghim ─────────────

// 6 cảm xúc nhanh (giống Messenger). Muốn emoji khác thì bấm "+" để mở bảng emoji
export const QUICK_REACTIONS = ["👍", "❤️", "😆", "😮", "😢", "😡"];

// Tin đã thu hồi: các nơi hiện nội dung tóm tắt (thanh ghim, trích dẫn) đều ghi thế này
export const RECALLED_TEXT = "Tin nhắn đã bị thu hồi";

// Nội dung ngắn gọn của 1 tin nhắn, dùng cho: thanh "Đang trả lời", thanh tin ghim
// (giống dòng xem trước ở sidebar: có chữ thì lấy chữ, không thì ghi loại tin)
export const getMessageSummary = (message: Message) => {
  if (message.isRecalled) return RECALLED_TEXT;
  if (message.content) return message.content;
  if (message.imgUrl) return "📷 Ảnh";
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
