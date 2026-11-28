import api from "@/lib/axios";
import type { Attachment, Conversation, Message } from "@/types/chat";

// ─── Gọi API của Moji AI ─────────────────────────────────────────────────────
export const aiService = {
  // Lấy cuộc trò chuyện với Moji AI (lần đầu server tự tạo, kèm tin chào mừng)
  async fetchAiConversation(): Promise<Conversation> {
    const res = await api.get("/ai/conversation");
    return res.data.conversation;
  },

  // Gửi câu hỏi, có thể kèm 1 ảnh (imgUrl) hoặc 1 tin nhắn thoại (attachment) đã upload xong.
  // Response chỉ có câu hỏi vừa lưu, câu trả lời tới sau qua socket
  async sendAiMessage(
    content: string,
    imgUrl?: string,
    attachment?: Attachment,
  ): Promise<Message> {
    const res = await api.post("/ai/messages", { content, imgUrl, attachment });
    return res.data.message;
  },
};
