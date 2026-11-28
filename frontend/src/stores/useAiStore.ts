import { create } from "zustand";
import { toast } from "sonner";
import { aiService } from "@/services/aiService";
import type { AiState } from "@/types/store";
import { useChatStore } from "./useChatStore";
import { useAuthStore } from "./useAuthStore";

// ─── Moji AI ─────────────────────────────────────────────────────────────────
// Cuộc trò chuyện với AI nằm chung trong useChatStore.conversations (type "ai"),
// nên tin nhắn, đã xem, chưa đọc... dùng lại hết code có sẵn.
// Store này chỉ giữ phần riêng của AI: câu trả lời đang được viết dần (streaming).
export const useAiStore = create<AiState>((set, get) => ({
  streamingText: {},
  sending: false,

  fetchAiConversation: async () => {
    try {
      // server cũng tự cho socket của mình vào room của cuộc trò chuyện này
      // (để nhận câu trả lời), frontend không cần báo "join-conversation"
      const convo = await aiService.fetchAiConversation();

      // đưa lên sidebar (đã có thì cập nhật cho mới nhất)
      const chat = useChatStore.getState();
      if (chat.conversations.some((c) => c._id === convo._id)) {
        chat.updateConversation(convo);
      } else {
        chat.receiveConvo(convo);
      }
    } catch (error) {
      console.error("Lỗi xảy ra khi lấy cuộc trò chuyện Moji AI", error);
    }
  },

  sendAiMessage: async (content, imgUrl, attachment) => {
    try {
      set({ sending: true });
      const message = await aiService.sendAiMessage(
        content,
        imgUrl,
        attachment,
      );

      // giống chat thường: gửi tin mới thì reset danh sách đã xem
      useChatStore.setState((state) => ({
        conversations: state.conversations.map((c) =>
          c._id === message.conversationId ? { ...c, seenBy: [] } : c,
        ),
      }));
    } catch (error) {
      console.error("Lỗi xảy ra khi gửi câu hỏi cho Moji AI", error);
      throw error; // ném ra để ô nhập báo lỗi và giữ lại câu hỏi
    } finally {
      set({ sending: false });
    }
  },

  // socket "ai-stream": nối thêm 1 đoạn chữ vào câu trả lời đang viết
  appendStream: (conversationId, delta) => {
    set((state) => ({
      streamingText: {
        ...state.streamingText,
        [conversationId]: (state.streamingText[conversationId] ?? "") + delta,
      },
    }));
  },

  // trả lời xong (đã có tin nhắn thật) hoặc bị lỗi → bỏ bong bóng đang viết
  clearStream: (conversationId) => {
    if (get().streamingText[conversationId] === undefined) return;
    set((state) => {
      const rest = { ...state.streamingText };
      delete rest[conversationId];
      return { streamingText: rest };
    });
  },

  // socket "ai-error": Moji AI không trả lời được
  // - conversationId: bỏ bong bóng đang viết dở trong đoạn chat đó (nếu có)
  // - askerId: người đã hỏi. Chỉ người đó thấy thông báo lỗi
  //   (gọi @Moji AI trong nhóm bị lỗi thì các thành viên khác không cần biết)
  onAiError: ({ conversationId, askerId, message }) => {
    if (conversationId) get().clearStream(conversationId);
    if (askerId === useAuthStore.getState().user?._id) {
      toast.error(message);
    }
  },

  // mất kết nối socket giữa lúc AI đang viết → có thể lỡ mất phần cuối câu trả lời,
  // bỏ các bong bóng đang viết dở để ô nhập không bị khoá mãi
  onSocketDisconnected: () => set({ streamingText: {} }),

  reset: () =>
    set({
      streamingText: {},
      sending: false,
    }),
}));
