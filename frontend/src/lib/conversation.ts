import type { Conversation, Participant } from "@/types/chat";

// ─── Các hàm nhỏ dùng chung cho cuộc trò chuyện ──────────────────────────────

// Tên hiển thị của 1 thành viên: có biệt danh thì dùng biệt danh, không thì dùng tên thật
export const getParticipantName = (participant?: Participant | null) =>
  participant?.nickname || participant?.displayName || "Moji";

// Chat 1-1: tìm người còn lại (không phải mình)
export const getOtherParticipant = (
  convo: Conversation,
  myId?: string,
): Participant | null => convo.participants.find((p) => p._id !== myId) ?? null;

// Tên của cuộc trò chuyện: chat nhóm = tên nhóm, chat 1-1 = tên (biệt danh) người kia
// (chat với Moji AI cũng là 1-1: người kia chính là tài khoản Moji AI)
export const getConversationName = (convo: Conversation, myId?: string) =>
  convo.type === "group"
    ? (convo.group?.name ?? "")
    : getParticipantName(getOtherParticipant(convo, myId));

// Mình có phải người tạo (trưởng) nhóm không
export const isGroupCreator = (convo: Conversation, myId?: string) =>
  !!myId && convo.group?.createdBy?.toString() === myId;

// ─── Moji AI ─────────────────────────────────────────────────────────────────

// Tài khoản Moji AI. Mỗi người đều có 1 cuộc trò chuyện riêng với AI (type "ai"),
// người còn lại trong đó chính là Moji AI → lấy id, tên, avatar của AI ở đây.
// (gọi @Moji AI trong nhóm: AI không phải thành viên nhóm nên phải tìm ở đây)
export const findAiBot = (
  conversations: Conversation[],
  myId?: string,
): Participant | null => {
  const aiConvo = conversations.find((c) => c.type === "ai");
  return aiConvo ? getOtherParticipant(aiConvo, myId) : null;
};

// Người gửi 1 tin nhắn: tìm trong các thành viên của cuộc trò chuyện.
// Không thấy thì có thể là Moji AI (trả lời trong nhóm khi được gọi @Moji AI)
export const findSender = (
  convo: Conversation,
  senderId: string,
  aiBot?: Participant | null,
): Participant | undefined =>
  convo.participants.find((p) => p._id === senderId) ??
  (aiBot && aiBot._id === senderId ? aiBot : undefined);

// Những người đang gõ trong đoạn chat ("đang nhập..."),
// tính cả Moji AI đang nghĩ câu trả lời (Moji AI cũng báo "đang nhập" như người thật)
export const getTypers = (
  convo: Conversation,
  typingIds: string[],
  aiBot?: Participant | null,
) =>
  typingIds
    .map((id) => findSender(convo, id, aiBot))
    .filter((p): p is Participant => !!p);

// "Đang nhập...": tên những người đang gõ
// 1 người: "Huy", 2 người: "Huy và Lan", từ 3 người: "Huy và 2 người khác"
export const getTypingNames = (typers: Participant[]) => {
  const names = typers.map((p) => getParticipantName(p));
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} và ${names[1]}`;
  return `${names[0]} và ${names.length - 1} người khác`;
};
