import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useAiStore } from "@/stores/useAiStore";
import { getOtherParticipant } from "@/lib/conversation";
import type { Conversation } from "@/types/chat";

// Moji AI có đang trả lời trong đoạn chat này không: đang gửi câu hỏi lên server,
// đang "suy nghĩ" (3 chấm "đang nhập") hoặc đang viết dần câu trả lời.
// Dùng chung cho ô nhập (chờ AI trả lời xong mới gửi tiếp) và thẻ Moji AI ở sidebar
export const useAiReplying = (convo?: Conversation) => {
  const { user } = useAuthStore();
  const { typingUsers } = useChatStore();
  const { sending, streamingText } = useAiStore();

  if (convo?.type !== "ai") return false;

  const bot = getOtherParticipant(convo, user?._id);
  const botTyping = !!bot && (typingUsers[convo._id] ?? []).includes(bot._id);

  return sending || botTyping || streamingText[convo._id] !== undefined;
};
