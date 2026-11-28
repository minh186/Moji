import { create } from "zustand";
import { io, type Socket } from "socket.io-client";
import { useAuthStore } from "./useAuthStore";
import type { SocketState } from "@/types/store";
import type { Conversation } from "@/types/chat";
import { useChatStore } from "./useChatStore";
import { useCallStore } from "./useCallStore";
import { useGroupCallStore } from "./useGroupCallStore";
import { useFriendStore } from "./useFriendStore";
import { useAiStore } from "./useAiStore";
import { toast } from "sonner";
import { findAiBot } from "@/lib/conversation";
import { authService } from "@/services/authService";

// đường dẫn để socket connect lên server
const baseUrl = import.meta.env.VITE_SOCKET_URL;

// ─── "Đang nhập..." (phía mình đang gõ) ──────────────────────────────────────
// Không báo "typing" ở mỗi lần bấm phím (gõ 1 câu là vài chục lần gửi), mà:
// - gõ liên tục: 2 giây mới báo lại 1 lần (để bên kia biết mình vẫn đang gõ)
// - ngừng gõ 3 giây: tự báo "stop-typing"
const TYPING_RESEND_MS = 2000;
const TYPING_IDLE_MS = 3000;
// các đoạn chat mình đang báo "đang nhập": lúc báo gần nhất + hẹn giờ tự báo ngừng
const myTyping = new Map<
  string,
  { lastSentAt: number; idleTimer: ReturnType<typeof setTimeout> }
>();

// Số lần liên tiếp đã thử xin token mới vì server từ chối kết nối socket
// (kết nối được thì đặt lại về 0). Giới hạn để không thử mãi nếu lỗi vì lý do khác
const MAX_SOCKET_AUTH_RETRIES = 3;
let socketAuthRetries = 0;

export const useSocketStore = create<SocketState>((set, get) => ({
  socket: null,
  onlineUsers: [],
  // hàm tạo socket và connect lên server
  connectSocket: () => {
    const accessToken = useAuthStore.getState().accessToken;
    const existingSocket = get().socket;

    if (existingSocket) {
      // tránh tạo nhiều kết nối trùng nhau
      // khi access token được refresh chỉ cập nhật token cho lần reconnect sau,
      // không ngắt kết nối hiện tại (nếu ngắt sẽ làm rớt cuộc gọi đang diễn ra)
      existingSocket.auth = { token: accessToken };
      // server đã từ chối kết nối (vd token hết hạn) thì socket.io KHÔNG tự thử lại
      // (active = false) → phải tự kết nối lại bằng token mới
      if (!existingSocket.connected && !existingSocket.active) {
        existingSocket.connect();
      }
      return;
    }

    // tạo socket mới
    const socket: Socket = io(baseUrl, {
      auth: { token: accessToken },
      transports: ["websocket"],
    });

    set({ socket });

    // thêm sự kiện connect
    socket.on("connect", () => {
      socketAuthRetries = 0;
      console.log("Đã kết nối với socket");
    });

    // Kết nối lỗi. Có 2 trường hợp:
    // - lỗi mạng tạm thời (socket.active = true): socket.io tự thử lại, không cần làm gì
    // - server từ chối (socket.active = false): thường do access token đã hết hạn
    //   (token chỉ sống 15 phút; máy ngủ lâu hoặc server khởi động lại thì socket
    //   kết nối lại bằng token cũ). Socket.io sẽ không tự thử lại nữa → không nhận được
    //   tin nhắn realtime cho tới khi F5. Nên xin token mới rồi kết nối lại.
    socket.on("connect_error", async () => {
      if (socket.active) return;
      if (socketAuthRetries >= MAX_SOCKET_AUTH_RETRIES) return;
      socketAuthRetries += 1;

      try {
        const accessToken = await authService.refresh();
        useAuthStore.getState().setAccessToken(accessToken);
        socket.auth = { token: accessToken };
        socket.connect();
      } catch (error) {
        // phiên đăng nhập hết hạn hẳn: lần gọi API tiếp theo sẽ đưa về trang đăng nhập
        console.error("Không kết nối lại được socket", error);
      }
    });

    // online users
    socket.on("online-users", (userIds) => {
      set({ onlineUsers: userIds });
    });

    // new message
    socket.on("new-message", ({ message, conversation, unreadCounts }) => {
      useChatStore.getState().addMessage(message);
      // người gửi vừa gửi xong → thôi hiện "đang nhập..." của người đó
      useChatStore
        .getState()
        .removeTypingUser(message.conversationId, message.senderId);
      // Moji AI trả lời xong → tin thật đã tới, bỏ bong bóng đang viết dần
      // (chỉ tin của Moji AI: trong nhóm, người khác nhắn xen vào thì AI vẫn đang viết tiếp)
      const aiBot = findAiBot(
        useChatStore.getState().conversations,
        useAuthStore.getState().user?._id,
      );
      if (message.senderId === aiBot?._id) {
        useAiStore.getState().clearStream(message.conversationId);
      }

      const lastMessage = {
        _id: conversation.lastMessage._id,
        content: conversation.lastMessage.content,
        createdAt: conversation.lastMessage.createdAt,
        sender: {
          _id: conversation.lastMessage.senderId,
          displayName: "",
          avatarUrl: null,
        },
      };

      const updatedConversation = {
        ...conversation,
        lastMessage,
        unreadCounts,
      };

      // nếu user đang mở cuộc hội thoại
      if (
        useChatStore.getState().activeConversationId === message.conversationId
      ) {
        // đánh dấu đã đọc
        useChatStore.getState().markAsSeen();
      }

      useChatStore.getState().updateConversation(updatedConversation);
    });

    // 1 tin nhắn vừa được thả cảm xúc / thu hồi / ghim / bỏ ghim
    socket.on("message-updated", (payload) => {
      useChatStore.getState().applyMessageUpdate(payload);
    });

    // read message
    socket.on("read-message", ({ conversation, lastMessage }) => {
      const updated = {
        _id: conversation._id,
        lastMessage,
        lastMessageAt: conversation.lastMessageAt,
        unreadCounts: conversation.unreadCounts,
        seenBy: conversation.seenBy,
      };

      useChatStore.getState().updateConversation(updated);
    });

    // ── "Đang nhập..." (người khác đang gõ) ──
    socket.on("typing", ({ conversationId, userId }) => {
      // chính mình đang gõ ở 1 tab khác thì không hiện
      if (userId === useAuthStore.getState().user?._id) return;
      useChatStore.getState().addTypingUser(conversationId, userId);
    });
    socket.on("stop-typing", ({ conversationId, userId }) => {
      useChatStore.getState().removeTypingUser(conversationId, userId);
    });

    // ── Moji AI: câu trả lời tới từng đoạn một ──
    // (có chữ đầu tiên thì server báo "stop-typing" để tắt 3 chấm của AI)
    const ai = useAiStore.getState();
    socket.on("ai-stream", ({ conversationId, delta }) => {
      ai.appendStream(conversationId, delta);
    });
    socket.on("ai-error", ai.onAiError);
    socket.on("disconnect", ai.onSocketDisconnected);

    // Có người tạo nhóm có mình, hoặc nhắn tin 1-1 đầu tiên cho mình
    // → thêm đoạn chat lên sidebar. Dùng receiveConvo chứ không dùng addConvo:
    // addConvo còn MỞ luôn đoạn chat đó, đang nhắn với người khác sẽ bị nhảy sang
    const onNewConversation = (conversation: Conversation) => {
      useChatStore.getState().receiveConvo(conversation);
      socket.emit("join-conversation", conversation._id);
    };
    socket.on("new-group", onNewConversation);
    socket.on("new-conversation", onNewConversation);

    // ── Profile updated (contact đã cập nhật thông tin cá nhân) ─────────────
    // Backend emit tới personal room của từng contact sau khi user save profile
    // Payload: { userId, displayName, bio, phone, avatarUrl }
    socket.on("profile-updated", (payload) => {
      useChatStore.getState().updateParticipant(payload);
    });

    // ── Menu chức năng của cuộc trò chuyện ───────────────────────────────────
    // Tên nhóm / thành viên / biệt danh thay đổi → cập nhật cho mọi thành viên
    socket.on("conversation-updated", (payload) => {
      useChatStore.getState().applyConversationUpdate(payload);
    });

    // Mình vừa được thêm vào 1 nhóm (server đã cho socket vào room của nhóm)
    socket.on("added-to-group", (conversation) => {
      useChatStore.getState().receiveConvo(conversation);
    });

    // Mình bị xoá khỏi nhóm, hoặc đã rời nhóm ở tab khác
    socket.on("removed-from-group", ({ conversationId, reason }) => {
      const { conversations, removeConvo } = useChatStore.getState();
      const convo = conversations.find((c) => c._id === conversationId);

      if (convo && reason === "removed") {
        toast.info(`Bạn đã bị xoá khỏi nhóm "${convo.group?.name ?? ""}"`);
      }
      removeConvo(conversationId);
    });

    // Kết bạn / xoá bạn → mở / khoá khung chat 1-1 với người đó
    socket.on("friend-added", ({ userId }) => {
      useChatStore.getState().setFriendStatus(userId, true);
    });
    socket.on("friend-removed", ({ userId }) => {
      useChatStore.getState().setFriendStatus(userId, false);
      useFriendStore.setState((state) => ({
        friends: state.friends.filter((f) => f._id !== userId),
      }));
    });

    // ── Voice / video call (WebRTC signaling) ───────────────────────────────
    const call = useCallStore.getState();
    socket.on("call:incoming", call.onIncomingCall);
    socket.on("call:accepted", call.onCallAccepted);
    socket.on("call:answered-elsewhere", call.onAnsweredElsewhere);
    socket.on("call:offer", call.onOffer);
    socket.on("call:answer", call.onAnswer);
    socket.on("call:ice-candidate", call.onIceCandidate);
    socket.on("call:ended", call.onCallEnded);

    // ── Gọi nhóm (mesh WebRTC signaling) ───────────────────────────────────────
    const groupCall = useGroupCallStore.getState();
    socket.on("group-call:status", groupCall.onStatus);
    socket.on("group-call:member-joined", groupCall.onMemberJoined);
    socket.on("group-call:member-left", groupCall.onMemberLeft);
    socket.on("group-call:media-state", groupCall.onMediaState);
    socket.on("group-call:offer", groupCall.onOffer);
    socket.on("group-call:answer", groupCall.onAnswer);
    socket.on("group-call:ice-candidate", groupCall.onIceCandidate);
    socket.on("disconnect", groupCall.onSocketDisconnected);

    // mất kết nối socket → server sẽ tự kết thúc cuộc gọi
    socket.on("disconnect", call.onSocketDisconnected);
  },

  disconnectSocket: () => {
    const socket = get().socket;
    if (socket) {
      socket.disconnect();
      set({ socket: null });
    }
  },

  // ── "Đang nhập..." (phía mình đang gõ) ──
  // gọi mỗi khi chữ trong ô nhập thay đổi (vẫn còn chữ)
  startTyping: (conversationId) => {
    const socket = get().socket;
    if (!socket) return;

    const current = myTyping.get(conversationId);
    clearTimeout(current?.idleTimer);

    // lần đầu gõ, hoặc đã 2 giây từ lần báo trước → báo "typing"
    let lastSentAt = current?.lastSentAt ?? 0;
    if (Date.now() - lastSentAt >= TYPING_RESEND_MS) {
      socket.emit("typing", { conversationId });
      lastSentAt = Date.now();
    }

    // hẹn giờ: 3 giây nữa mà không gõ thêm thì báo "ngừng nhập"
    const idleTimer = setTimeout(
      () => get().stopTyping(conversationId),
      TYPING_IDLE_MS,
    );
    myTyping.set(conversationId, { lastSentAt, idleTimer });
  },

  // gọi khi xoá hết chữ, gửi tin, rời đoạn chat (hoặc tự gọi sau 3 giây không gõ)
  stopTyping: (conversationId) => {
    const current = myTyping.get(conversationId);
    if (!current) return; // chưa báo "đang nhập" thì không cần báo ngừng

    clearTimeout(current.idleTimer);
    myTyping.delete(conversationId);
    get().socket?.emit("stop-typing", { conversationId });
  },
}));
