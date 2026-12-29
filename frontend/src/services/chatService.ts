import api from "@/lib/axios";
import axios, { type AxiosProgressEvent } from "axios";
import type {
  Attachment,
  ConversationResponse,
  EncryptedPayload,
  Message,
  MessagesAroundPage,
  MessageSearchPage,
  NewerMessagesPage,
  SharedAttachmentKind,
  SharedAttachmentPage,
} from "@/types/chat";

interface FetchMessageProps {
  messages: Message[];
  cursor?: string;
}

const pageLimit = 20;

// Hàm nhận % upload (0-100) để hiện tiến độ cho người dùng
type UploadProgressHandler = (percent: number) => void;

// Upload 1 file lên backend dạng multipart/form-data và báo % đã gửi
const uploadForm = (
  url: string,
  formData: FormData,
  onProgress?: UploadProgressHandler,
) =>
  api.post(url, formData, {
    headers: { "Content-Type": "multipart/form-data" },
    onUploadProgress: (event: AxiosProgressEvent) => {
      if (onProgress && event.total) {
        onProgress(Math.round((event.loaded * 100) / event.total));
      }
    },
  });

export const chatService = {
  async fetchConversations(): Promise<ConversationResponse> {
    const res = await api.get("/conversations");
    return res.data;
  },

  // limit: số tin mỗi trang (tìm kiếm trong chat mã hóa lấy 50 tin / lần cho nhanh)
  async fetchMessages(
    id: string,
    cursor?: string,
    limit: number = pageLimit,
  ): Promise<FetchMessageProps> {
    const res = await api.get(
      `/conversations/${id}/messages?limit=${limit}&cursor=${cursor}`,
    );

    return { messages: res.data.messages, cursor: res.data.nextCursor };
  },

  // Bấm vào kết quả tìm kiếm: lấy 1 đoạn tin quanh tin đó (mỗi phía tối đa 20 tin)
  async fetchMessagesAround(
    conversationId: string,
    messageId: string,
  ): Promise<MessagesAroundPage> {
    const res = await api.get(
      `/conversations/${conversationId}/messages/around/${messageId}`,
      { params: { limit: pageLimit } },
    );
    return res.data;
  },

  // Đang xem đoạn tin cũ, kéo xuống: lấy các tin mới hơn mốc `after`
  async fetchNewerMessages(
    conversationId: string,
    after: string,
  ): Promise<NewerMessagesPage> {
    const res = await api.get(
      `/conversations/${conversationId}/messages/newer`,
      {
        params: { after, limit: pageLimit },
      },
    );
    return res.data;
  },

  // Upload ảnh lên Cloudinary qua backend, trả về URL để gắn vào message
  async uploadMessageImage(
    file: File,
    onProgress?: UploadProgressHandler,
  ): Promise<string> {
    const formData = new FormData();
    formData.append("image", file);
    const res = await uploadForm(
      "/messages/upload-image",
      formData,
      onProgress,
    );
    return res.data.imgUrl as string;
  },

  // Upload tài liệu (PDF, Word, Excel...), trả về attachment để gắn vào message
  async uploadMessageFile(
    file: File,
    onProgress?: UploadProgressHandler,
  ): Promise<Attachment> {
    const formData = new FormData();
    formData.append("file", file);
    const res = await uploadForm("/messages/upload-file", formData, onProgress);
    return res.data.attachment as Attachment;
  },

  // Upload video, trả về attachment để gắn vào message
  async uploadMessageVideo(
    file: File,
    onProgress?: UploadProgressHandler,
  ): Promise<Attachment> {
    const formData = new FormData();
    formData.append("video", file);
    const res = await uploadForm(
      "/messages/upload-video",
      formData,
      onProgress,
    );
    return res.data.attachment as Attachment;
  },

  // Upload file ghi âm kèm thời lượng (giây), trả về attachment của tin nhắn thoại
  async uploadMessageAudio(file: File, duration: number): Promise<Attachment> {
    const formData = new FormData();
    formData.append("duration", String(Math.round(duration)));
    formData.append("audio", file);
    const res = await uploadForm("/messages/upload-audio", formData);
    return res.data.attachment as Attachment;
  },

  // ─── File đã mã hóa đầu cuối (chat 1-1) ────────────────────────────────────

  // Upload 1 phần (đã mã hóa) của file, trả về link của bản mã
  async uploadEncryptedPart(
    part: Blob,
    onProgress?: UploadProgressHandler,
  ): Promise<string> {
    const formData = new FormData();
    formData.append("file", part);
    const res = await uploadForm(
      "/messages/upload-encrypted",
      formData,
      onProgress,
    );
    return res.data.url as string;
  },

  // Tải 1 phần bản mã thẳng từ Cloudinary về (lib/encryptedFiles.ts sẽ giải mã).
  // Dùng axios thường chứ không dùng `api`: api tự gắn accessToken vào request,
  // mà Cloudinary không phải server của Moji nên không được thấy token
  async downloadEncryptedPart(
    url: string,
    onProgress?: (loadedBytes: number) => void,
  ): Promise<ArrayBuffer> {
    const res = await axios.get(url, {
      responseType: "arraybuffer",
      onDownloadProgress: (event) => onProgress?.(event.loaded),
    });
    return res.data;
  },

  async sendDirectMessage(
    recipientId: string,
    content: string = "",
    imgUrl?: string,
    conversationId?: string,
    attachment?: Attachment,
    replyToId?: string, // id tin nhắn đang trả lời
    encrypted?: EncryptedPayload | null, // nội dung đã mã hóa (khi đó content = "")
  ) {
    const res = await api.post("/messages/direct", {
      recipientId,
      content,
      imgUrl,
      conversationId,
      attachment,
      replyToId,
      encrypted: encrypted ?? undefined,
    });

    return res.data.message;
  },

  async sendGroupMessage(
    conversationId: string,
    content: string = "",
    imgUrl?: string,
    attachment?: Attachment,
    replyToId?: string, // id tin nhắn đang trả lời
  ) {
    const res = await api.post("/messages/group", {
      conversationId,
      content,
      imgUrl,
      attachment,
      replyToId,
    });

    return res.data.message;
  },

  // ─── Cảm xúc, thu hồi, ghim tin nhắn ────────────────────────────────────────
  // Mỗi hàm trả về tin nhắn đã cập nhật (server cũng gửi socket "message-updated" cho cả đoạn chat)

  // Thả cảm xúc (emoji = null là bỏ cảm xúc của mình)
  async reactToMessage(
    messageId: string,
    emoji: string | null,
  ): Promise<Message> {
    const res = await api.put(`/messages/${messageId}/reaction`, { emoji });
    return res.data.message;
  },

  // Thu hồi tin nhắn của mình
  async recallMessage(messageId: string): Promise<Message> {
    const res = await api.post(`/messages/${messageId}/recall`);
    return res.data.message;
  },

  async pinMessage(messageId: string): Promise<Message> {
    const res = await api.post(`/messages/${messageId}/pin`);
    return res.data.message;
  },

  async unpinMessage(messageId: string): Promise<Message> {
    const res = await api.delete(`/messages/${messageId}/pin`);
    return res.data.message;
  },

  // Các tin đã ghim của 1 đoạn chat (ghim gần nhất trước)
  async fetchPinnedMessages(conversationId: string): Promise<Message[]> {
    const res = await api.get(`/conversations/${conversationId}/pinned`);
    return res.data.messages;
  },

  async markAsSeen(conversationId: string) {
    const res = await api.patch(`/conversations/${conversationId}/seen`);
    return res.data;
  },

  async createConversation(
    type: "direct" | "group",
    name: string,
    memberIds: string[],
  ) {
    const res = await api.post("/conversations", { type, name, memberIds });
    return res.data.conversation;
  },

  // ─── Menu chức năng của cuộc trò chuyện ────────────────────────────────────

  // Đặt biệt danh cho 1 thành viên (nickname rỗng = xoá biệt danh)
  async updateNickname(
    conversationId: string,
    userId: string,
    nickname: string,
  ) {
    await api.patch(`/conversations/${conversationId}/nickname`, {
      userId,
      nickname,
    });
  },

  async renameGroup(conversationId: string, name: string) {
    await api.patch(`/conversations/${conversationId}/name`, { name });
  },

  async addMembers(conversationId: string, memberIds: string[]) {
    await api.post(`/conversations/${conversationId}/members`, { memberIds });
  },

  async removeMember(conversationId: string, memberId: string) {
    await api.delete(`/conversations/${conversationId}/members/${memberId}`);
  },

  async leaveGroup(conversationId: string) {
    await api.post(`/conversations/${conversationId}/leave`);
  },

  // Lấy ảnh/video (kind = "media") hoặc tài liệu (kind = "file") đã gửi, mới nhất trước
  async fetchSharedAttachments(
    conversationId: string,
    kind: SharedAttachmentKind,
    cursor?: string | null,
  ): Promise<SharedAttachmentPage> {
    const res = await api.get(`/conversations/${conversationId}/attachments`, {
      params: { kind, cursor: cursor ?? undefined },
    });
    return res.data;
  },

  // Tìm tin nhắn trong 1 đoạn chat (không dấu), 20 kết quả mỗi lần
  async searchMessages(
    conversationId: string,
    keyword: string,
    cursor?: string | null,
  ): Promise<MessageSearchPage> {
    const res = await api.get(
      `/conversations/${conversationId}/messages/search`,
      { params: { q: keyword, cursor: cursor ?? undefined } },
    );
    return res.data;
  },
};
