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
import { useE2eeStore } from "./useE2eeStore";
import { wait } from "@/lib/utils";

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

// ─── Xử lý tin nhắn từ socket LẦN LƯỢT từng cái ──────────────────────────────
// Tin mã hóa phải giải mã (mất một chút thời gian, chạy bất đồng bộ) trước khi hiện.
// Nếu 2 tin tới sát nhau mà xử lý song song, tin sau có thể giải mã xong trước
// → hiện sai thứ tự. Nên xếp hàng: xong việc trước mới làm việc sau.
let socketQueue: Promise<void> = Promise.resolve();
const runInOrder = (job: () => Promise<void> | void) => {
  socketQueue = socketQueue
    .then(job)
    .catch((error) => console.error("Lỗi khi xử lý sự kiện socket", error));
};
const inOrder =
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- payload socket.io không có kiểu
  (handler: (payload: any) => Promise<void> | void) =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (payload: any) =>
      runInOrder(() => handler(payload));

// ─── Tải bù sau khi rớt mạng ─────────────────────────────────────────────────
// Socket giống như nghe radio: mất sóng lúc nào là lỡ đoạn đó, server không phát lại.
// Có mạng lại thì phải tự gọi API hỏi xem trong lúc đó đã có gì mới.
//
// Việc này cũng xếp hàng chung với tin nhắn: tin nào tới trong lúc đang tải bù thì chờ tải
// xong mới xử lý. Nếu không, danh sách vừa tải (server chụp từ TRƯỚC khi có tin đó) sẽ đè lên
// → sidebar quay lại hiện tin cũ hơn.
const SYNC_MAX_WAIT_MS = 5000; // API bị treo thì chỉ bắt tin mới chờ chừng này
let latestSync = 0;
const syncMissedEvents = () => {
  const thisSync = ++latestSync;
  runInOrder(() => {
    // chưa tới lượt mà đã rớt mạng rồi nối lại lần nữa → để lần mới nhất tải là đủ
    if (thisSync !== latestSync) return;
    return Promise.race([
      useChatStore.getState().syncWithServer(),
      wait(SYNC_MAX_WAIT_MS),
    ]);
  });
};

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
    let mayHaveMissed = false; // đã có lúc mất kết nối → có thể đã lỡ tin nhắn
    socket.on("connect", () => {
      socketAuthRetries = 0;
      console.log("Đã kết nối với socket");

      const userId = useAuthStore.getState().user?._id;
      if (mayHaveMissed && userId) {
        // tin mới, tin bị thu hồi, nhóm mới, ai đã thoát app...
        syncMissedEvents();
        // khóa mã hóa có thể đã đổi ở máy khác → kiểm tra lại khóa, giải mã lại
        useE2eeStore.getState().init(userId);
      }
      mayHaveMissed = false;
    });
    socket.on("disconnect", () => {
      mayHaveMissed = true;
    });

    // Kết nối lỗi. Có 2 trường hợp:
    // - lỗi mạng tạm thời (socket.active = true): socket.io tự thử lại, không cần làm gì
    // - server từ chối (socket.active = false): thường do access token đã hết hạn
    //   (token chỉ sống 15 phút; máy ngủ lâu hoặc server khởi động lại thì socket
    //   kết nối lại bằng token cũ). Socket.io sẽ không tự thử lại nữa → không nhận được
    //   tin nhắn realtime cho tới khi F5. Nên xin token mới rồi kết nối lại.
    socket.on("connect_error", async () => {
      mayHaveMissed = true; // kể cả lần kết nối đầu tiên lúc mở app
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

    // có người vừa thoát app (đóng hết các tab) → "Vừa hoạt động", "Hoạt động 5 phút trước"...
    socket.on(
      "user-offline",
      inOrder(({ userId, lastActiveAt }) =>
        useChatStore.getState().setLastActive(userId, lastActiveAt),
      ),
    );

    // new message
    socket.on(
      "new-message",
      inOrder(async ({ message: incoming, conversation, unreadCounts }) => {
        // tin đã mã hóa → giải mã trên máy trước khi hiện
        const message = await useE2eeStore.getState().decryptMessage(incoming);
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

        // tin cuối đã mã hóa → giải mã để sidebar hiện chữ thật
        const lastMessage = await useE2eeStore
          .getState()
          .decryptLastMessage(conversation._id, {
            _id: conversation.lastMessage._id,
            content: conversation.lastMessage.content,
            encrypted: conversation.lastMessage.encrypted ?? null,
            createdAt: conversation.lastMessage.createdAt,
            sender: {
              _id: conversation.lastMessage.senderId,
              displayName: "",
              avatarUrl: null,
            },
          });

        const updatedConversation = {
          ...conversation,
          lastMessage,
          unreadCounts,
        };

        // nếu user đang mở cuộc hội thoại
        if (
          useChatStore.getState().activeConversationId ===
          message.conversationId
        ) {
          // đánh dấu đã đọc
          useChatStore.getState().markAsSeen();
        }

        useChatStore.getState().updateConversation(updatedConversation);
      }),
    );

    // 1 tin nhắn vừa được thả cảm xúc / thu hồi / ghim / bỏ ghim
    socket.on(
      "message-updated",
      inOrder((payload) => useChatStore.getState().applyMessageUpdate(payload)),
    );

    // read message
    socket.on(
      "read-message",
      inOrder(async ({ conversation, lastMessage }) => {
        const updated = {
          _id: conversation._id,
          // tin cuối đã mã hóa → giải mã lại (server chỉ gửi bản mã)
          lastMessage: await useE2eeStore
            .getState()
            .decryptLastMessage(conversation._id, lastMessage),
          lastMessageAt: conversation.lastMessageAt,
          unreadCounts: conversation.unreadCounts,
          seenBy: conversation.seenBy,
        };

        useChatStore.getState().updateConversation(updated);
      }),
    );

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
    const onNewConversation = async (incoming: Conversation) => {
      const [conversation] = await useE2eeStore
        .getState()
        .decryptConversations([incoming]);
      useChatStore.getState().receiveConvo(conversation);
      socket.emit("join-conversation", conversation._id);
    };
    socket.on("new-group", inOrder(onNewConversation));
    socket.on("new-conversation", inOrder(onNewConversation));

    // ── Profile updated (contact đã cập nhật thông tin cá nhân) ─────────────
    // Backend emit tới personal room của từng contact sau khi user save profile
    // Payload: { userId, displayName, bio, phone, avatarUrl }
    socket.on(
      "profile-updated",
      inOrder((payload) => useChatStore.getState().updateParticipant(payload)),
    );

    // ── Menu chức năng của cuộc trò chuyện ───────────────────────────────────
    // Tên nhóm / thành viên / biệt danh thay đổi → cập nhật cho mọi thành viên.
    // (các sự kiện thêm / sửa / bỏ đoạn chat đều xếp hàng chung với tin nhắn: "vào nhóm"
    //  mà xử lý sau "rời nhóm" thì nhóm đã rời lại hiện ra)
    socket.on(
      "conversation-updated",
      inOrder((payload) =>
        useChatStore.getState().applyConversationUpdate(payload),
      ),
    );

    // Mình vừa được thêm vào 1 nhóm (server đã cho socket vào room của nhóm)
    socket.on(
      "added-to-group",
      inOrder((conversation: Conversation) =>
        useChatStore.getState().receiveConvo(conversation),
      ),
    );

    // ── Mã hóa đầu cuối: 1 người (hoặc chính mình ở máy khác) vừa bật / đổi khóa ──
    socket.on("e2ee-key-changed", (payload) => {
      useE2eeStore.getState().onKeyChanged(payload);
    });

    // Mình bị xoá khỏi nhóm, hoặc đã rời nhóm ở tab khác
    socket.on(
      "removed-from-group",
      inOrder(({ conversationId, reason }) => {
        const { conversations, removeConvo } = useChatStore.getState();
        const convo = conversations.find((c) => c._id === conversationId);

        if (convo && reason === "removed") {
          toast.info(`Bạn đã bị xoá khỏi nhóm "${convo.group?.name ?? ""}"`);
        }
        removeConvo(conversationId);
      }),
    );

    // Kết bạn / xoá bạn → mở / khoá khung chat 1-1 với người đó
    socket.on(
      "friend-added",
      inOrder(({ userId }) =>
        useChatStore.getState().setFriendStatus(userId, true),
      ),
    );
    socket.on(
      "friend-removed",
      inOrder(({ userId }) => {
        useChatStore.getState().setFriendStatus(userId, false);
        useFriendStore.setState((state) => ({
          friends: state.friends.filter((f) => f._id !== userId),
        }));
      }),
    );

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
