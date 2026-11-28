// ─── Gọi "@Moji AI" trong nhóm chat ──────────────────────────────────────────
// Trong nhóm, tin nhắn có "@Moji AI" thì Moji AI đọc 20 tin gần nhất của nhóm rồi
// trả lời ngay trong nhóm (phần đó do backend làm: messageController.sendGroupMessage)

export const AI_MENTION = "@Moji AI";

// Nhận ra "@Moji AI" giống hệt backend (backend/src/utils/aiHelper.js): không phân biệt
// hoa thường, "@mojiai" cũng được, và phải đứng đầu tin hoặc ngay sau dấu cách
// ((?<=^|\s) nghĩa là "đứng trước nó là đầu tin hoặc dấu cách"), để email như
// "ban@mojiai.com" không bị tính là gọi AI. Chữ "g": tìm hết các lần gọi trong 1 tin
const AI_MENTION_REGEX = /(?<=^|\s)@moji\s?ai\b/gi;

// 1 đoạn của tin nhắn: isMention = true là đoạn "@Moji AI" (sẽ được tô đậm)
export interface MentionPart {
  text: string;
  isMention: boolean;
}

// Cắt tin nhắn thành các đoạn thường và đoạn "@Moji AI".
// Ví dụ: "@Moji AI tối nay ăn gì?" -> [{ "@Moji AI", gọi AI }, { " tối nay ăn gì?", thường }]
export const splitAiMentions = (text: string): MentionPart[] => {
  const parts: MentionPart[] = [];
  let last = 0; // đã cắt tới vị trí nào

  for (const match of text.matchAll(AI_MENTION_REGEX)) {
    if (match.index > last) {
      parts.push({ text: text.slice(last, match.index), isMention: false });
    }
    parts.push({ text: match[0], isMention: true });
    last = match.index + match[0].length;
  }

  if (last < text.length) {
    parts.push({ text: text.slice(last), isMention: false });
  }
  return parts;
};

// Ô nhập có đang gõ dở "@Moji AI" ở cuối không (vd "@", "@mo", "@moji a")?
// Có thì trả về vị trí dấu @ (để thay phần gõ dở bằng "@Moji AI "), không thì trả về -1
export const findMentionDraft = (text: string) => {
  const at = text.lastIndexOf("@");
  if (at === -1) return -1;
  // dấu @ phải đứng đầu hoặc ngay sau dấu cách (không tính email như "ban@gmail")
  if (at > 0 && !/\s/.test(text[at - 1])) return -1;

  const typed = text.slice(at + 1).toLowerCase(); // phần đã gõ sau dấu @
  // còn đang gõ dở (gõ đủ "@Moji AI" rồi thì thôi gợi ý)
  const isDraftOf = (full: string) =>
    typed.length < full.length && full.startsWith(typed);

  return isDraftOf("moji ai") || isDraftOf("mojiai") ? at : -1;
};

// Thay phần đang gõ dở bằng "@Moji AI " (có sẵn dấu cách để gõ tiếp câu hỏi luôn)
export const insertAiMention = (text: string, at: number) =>
  `${text.slice(0, at)}${AI_MENTION} `;
