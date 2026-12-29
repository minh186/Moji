import { chatService } from "@/services/chatService";
import type { Attachment, Conversation, Message } from "@/types/chat";
import type { ChatState } from "@/types/store";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useAuthStore } from "./useAuthStore";
import { useSocketStore } from "./useSocketStore";
import { useAiStore } from "./useAiStore";
import { useE2eeStore } from "./useE2eeStore";
import { E2EE_FILE, E2eeSendError, ENCRYPTED_PREVIEW } from "@/lib/e2ee";
import { getFileAddress, packFileSecret } from "@/lib/e2eeFile";
import { forgetFile } from "@/lib/encryptedFiles";
import {
  clearLocalSearch,
  removeFromLocalSearch,
  searchLocally,
} from "@/lib/localSearch";
import { withRetry } from "@/lib/utils";

// các tin đã tải của 1 đoạn chat, kèm mốc để tải tiếp
type MessageList = ChatState["messages"][string];

// ─── Nhảy tới tin nhắn (bấm vào kết quả tìm kiếm) ────────────────────────────
// Bình thường khung chat có các tin MỚI NHẤT, kéo lên thì tải thêm tin cũ hơn.
// Bấm vào 1 kết quả nằm rất xa thì app chỉ tải 1 đoạn tin quanh tin đó, thay cho
// danh sách đang có. Lúc đó khung chat đang "xem đoạn tin cũ" (hasNewer = true):
// phía dưới còn tin mới hơn chưa tải → kéo xuống để tải tiếp, hoặc bấm "Về tin nhắn mới nhất".

// đánh dấu tin nào là tin của mình (tin của mình hiện bên phải)
const markOwn = (messages: Message[]) => {
  const { user } = useAuthStore.getState();
  return messages.map((m) => ({ ...m, isOwn: m.senderId === user?._id }));
};

// ─── Mã hóa đầu cuối ─────────────────────────────────────────────────────────
// Tin từ server / socket đi qua đây trước khi vào store: tin đã mã hóa được giải mã
// ngay trên máy và điền chữ thật vào content. Nhờ vậy các component (MessageItem,
// trích dẫn, thanh ghim, tìm kiếm...) vẫn chỉ cần đọc content như tin thường.
const e2ee = () => useE2eeStore.getState();
const prepareMessages = async (messages: Message[]) =>
  markOwn(await e2ee().decryptMessages(messages));

// Mã hóa nội dung 1 tin 1-1 ngay trước khi gửi. Trả về bản mã (null = gửi không mã hóa vì mình
// hoặc người nhận chưa bật mã hóa) và phần file đính kèm được phép cho server thấy
const encryptOutgoing = async (
  recipientId: string,
  text: string,
  imgUrl?: string,
  attachment?: Attachment,
) => {
  // File đã mã hóa (lib/encryptedFiles.ts): khóa mở file, tên file... là bí mật nên đem đi
  // mã hóa như tin chữ, server chỉ nhận link của bản mã.
  // (chat 1-1 gửi mỗi file là 1 tin riêng, không kèm chữ, nên ở đây không có text)
  if (attachment?.key) {
    const encrypted = await e2ee().encryptForPeer(
      recipientId,
      packFileSecret(attachment),
      E2EE_FILE,
    );
    if (!encrypted) throw new E2eeSendError("Chưa mã hóa được, hãy gửi lại.");
    return { encrypted, attachment: getFileAddress(attachment) };
  }

  // Ảnh, file không mã hóa: đúng lúc đang upload thì cả 2 người vừa bật mã hóa → không gửi nữa
  if (imgUrl || attachment) {
    if (await e2ee().mustEncryptFor(recipientId)) {
      throw new E2eeSendError(
        "Đoạn chat vừa bật mã hóa đầu cuối. Hãy bấm gửi lại để file được mã hóa.",
      );
    }
    return { encrypted: null, attachment };
  }

  return { encrypted: await e2ee().encryptForPeer(recipientId, text) };
};

// Lần giải mã lại gần nhất (refreshDecryption). Khóa đổi 2 lần liền nhau thì chỉ lấy
// kết quả của lần sau, lần trước xong muộn hơn cũng không đè lên
let latestRefresh = 0;

// Các trang tin nhắn đang tải: "id đoạn chat|cursor" → lần tải đó.
// 5 tin tới liền nhau vào 1 đoạn chat chưa mở thì cả 5 đều gọi fetchMessages. Nếu mỗi lần
// gọi lại tải và nối thêm 1 trang giống nhau thì mỗi tin hiện 5 lần → dùng chung 1 lần tải
const loadingPages = new Map<string, Promise<void>>();

// mốc để tải tiếp tin cũ hơn ("" = chưa tải lần nào, null = đã hết tin cũ)
const getOlderCursor = (list?: MessageList) =>
  list?.nextCursor === undefined ? "" : list.nextCursor;

// Tính hasNewer + newerCursor cho danh sách vừa tải về. Thường thì làm theo server
// (newerCursor = null nghĩa là đã tới tin mới nhất). Nhưng nếu có tin mới tới ĐÚNG LÚC
// đang tải thì addMessage đã bỏ qua tin đó (vì lúc đó còn đang xem đoạn tin cũ).
// Nên so thêm với tin cuối cùng ở sidebar (socket luôn cập nhật): sidebar có tin
// mới hơn thì coi như vẫn còn tin để tải tiếp, tin đó sẽ không bị sót
const getNewerState = (
  conversations: Conversation[],
  conversationId: string,
  items: Message[],
  newerCursor: string | null,
) => {
  if (newerCursor) return { hasNewer: true, newerCursor };

  const lastMessage = conversations.find(
    (c) => c._id === conversationId,
  )?.lastMessage;
  const newest = items[items.length - 1];
  const missed =
    !!lastMessage &&
    !!newest &&
    new Date(lastMessage.createdAt).getTime() >
      new Date(newest.createdAt).getTime();

  return { hasNewer: missed, newerCursor: missed ? newest.createdAt : null };
};

// ─── Tải bù sau khi rớt mạng (refreshOpenChat) ───────────────────────────────
// Lúc tải lại đoạn chat đang mở: lấy đúng bằng số tin đang hiện, nhưng ít nhất 20 (như 1 trang
// bình thường) và nhiều nhất 100 (đã kéo lên xem cả nghìn tin thì cũng không tải lại hết)
const REFRESH_MIN = 20;
const REFRESH_MAX = 100;

const sentAt = (message: Message) => new Date(message.createdAt).getTime();

// Ghép trang tin MỚI NHẤT vừa tải lại vào danh sách đang hiện.
// newestBefore: tin mới nhất đang có trước khi tải
const mergeLatestPage = (
  current: MessageList,
  page: Message[],
  cursor: string | undefined,
  newestBefore: Message | undefined,
): MessageList => {
  if (page.length === 0) return current;

  // Lỡ quá nhiều tin: cả trang vừa tải đều mới hơn tin cuối đang có, tức là ở giữa còn tin
  // chưa tải. Ghép vào thì khung chat bị hổng 1 đoạn mà không ai biết → bỏ các tin cũ đi,
  // chỉ dùng trang mới. Kéo lên sẽ tải tiếp từ đó như bình thường
  const pageStart = sentAt(page[0]);
  const hasGap = !newestBefore || pageStart > sentAt(newestBefore);
  const kept = hasGap
    ? current.items.filter((m) => sentAt(m) > pageStart)
    : current.items;

  // Mỗi tin chỉ giữ 1 bản: bản vừa tải (có thể đã thu hồi, có thêm cảm xúc...), trừ khi bản
  // đang có còn mới hơn (vd mình vừa thả cảm xúc đúng lúc đang tải)
  const byId = new Map(kept.map((m) => [m._id, m]));
  for (const message of page) {
    if (!isOlder(message, byId.get(message._id))) {
      byId.set(message._id, message);
    }
  }

  return {
    ...current,
    items: [...byId.values()].sort((a, b) => sentAt(a) - sentAt(b)),
    ...(hasGap && { hasMore: !!cursor, nextCursor: cursor ?? null }),
  };
};

// Các đoạn chat (không mở) đang giữ sẵn tin mà thiếu tin cuối của server, tức là đã lỡ tin
// → quên đi, lúc mở sẽ tải lại từ server
const forgetOutdated = (
  { messages, activeConversationId }: ChatState,
  conversations: Conversation[],
) => {
  const kept = { ...messages };
  for (const { _id, lastMessage } of conversations) {
    if (!lastMessage || !kept[_id] || _id === activeConversationId) continue;
    if (!kept[_id].items.some((m) => m._id === lastMessage._id)) {
      delete kept[_id];
    }
  }
  return kept;
};

// ─── "Đang nhập..." ──────────────────────────────────────────────────────────
// Người kia gõ liên tục thì cứ vài giây lại báo "typing" 1 lần. Quá 6 giây không nghe
// báo nữa (vd mất mạng, tắt tab nên không kịp báo "stop-typing") thì tự coi như đã ngừng gõ
const TYPING_EXPIRE_MS = 6000;
// hẹn giờ tự tắt của từng người, key = "conversationId:userId"
const typingExpireTimers = new Map<string, ReturnType<typeof setTimeout>>();

// ─── Cảm xúc, thu hồi, ghim ──────────────────────────────────────────────────
// Tin nhắn vừa thay đổi tới từ 2 nơi: API trả về (cho người vừa bấm) và socket
// "message-updated" (cho cả đoạn chat). Nếu tới lệch thứ tự (bản cũ tới sau bản mới)
// thì bỏ bản cũ, dựa vào updatedAt (server tự cập nhật mỗi lần tin nhắn thay đổi)
const isOlder = (incoming: Message, current?: Message) =>
  !!current?.updatedAt &&
  !!incoming.updatedAt &&
  new Date(incoming.updatedAt).getTime() <
    new Date(current.updatedAt).getTime();

// Tin gốc vừa bị thu hồi → các tin đang trích dẫn nó cũng thôi hiện nội dung cũ
const hideRecalledQuote = (message: Message, recalledId: string): Message =>
  message.replyTo?.messageId === recalledId
    ? {
        ...message,
        replyTo: {
          ...message.replyTo,
          content: null,
          imgUrl: null,
          attachment: null,
          isRecalled: true,
        },
      }
    : message;

// tin ghim gần nhất đứng đầu
const sortByPinnedAt = (list: Message[]) =>
  [...list].sort(
    (a, b) =>
      new Date(b.pinnedAt ?? 0).getTime() - new Date(a.pinnedAt ?? 0).getTime(),
  );

export const useChatStore = create<ChatState>()(
  persist(
    (set, get) => ({
      conversations: [],
      messages: {},
      jumpTarget: null,
      typingUsers: {},
      replyTarget: null,
      pinnedMessages: {},
      activeConversationId: null,
      convoLoading: false,
      messageLoading: false,
      loading: false,

      setActiveConversation: (id) => {
        const { activeConversationId: prevId, messages } = get();

        // Rời khỏi đoạn chat đang xem đoạn tin cũ (nhảy tới từ kết quả tìm kiếm)
        // → bỏ đoạn tin đó, lần sau mở lại sẽ thấy tin mới nhất như bình thường
        if (prevId && prevId !== id && messages[prevId]?.hasNewer) {
          const rest = { ...messages };
          delete rest[prevId];
          // quên luôn vị trí cuộn mà ChatWindowBody đã lưu cho đoạn tin cũ đó
          sessionStorage.removeItem(`chat-scroll-${prevId}`);
          set({ activeConversationId: id, messages: rest });
          return;
        }

        set({ activeConversationId: id });
      },
      reset: () => {
        set({
          conversations: [],
          messages: {},
          jumpTarget: null,
          typingUsers: {},
          replyTarget: null,
          pinnedMessages: {},
          activeConversationId: null,
          convoLoading: false,
          messageLoading: false,
        });
      },
      fetchConversations: async () => {
        try {
          // đã có danh sách (tải lại ngầm khi quay lại app) thì không hiện skeleton,
          // tránh sidebar nháy trống rồi hiện lại
          if (get().conversations.length === 0) set({ convoLoading: true });
          const { conversations: fetched } = await withRetry(
            chatService.fetchConversations,
          );
          // giải mã dòng xem trước của các chat có tin cuối đã mã hóa
          const conversations = await e2ee().decryptConversations(fetched);

          set((state) => ({
            conversations,
            convoLoading: false,
            messages: forgetOutdated(state, conversations),
          }));

          // lấy (hoặc tạo lần đầu) cuộc trò chuyện với Moji AI
          await useAiStore.getState().fetchAiConversation();
        } catch (error) {
          console.error("Lỗi xảy ra khi fetchConversations:", error);
          set({ convoLoading: false });
        }
      },
      fetchMessages: async (conversationId) => {
        const { activeConversationId, messages } = get();

        const convoId = conversationId ?? activeConversationId;

        if (!convoId) return;

        // lấy dữ liệu tin nhắn của cuộc trò chuyện hiện tại
        const nextCursor = getOlderCursor(messages[convoId]);

        // nếu hết tin nhắn cũ thì dừng lại, tranh lấy trùng tin nhắn
        if (nextCursor === null) return;

        const loadPage = async () => {
          set({ messageLoading: true });

          // gọi api để lấy tin nhắn mới
          try {
            const { messages: fetched, cursor } = await withRetry(
              () => chatService.fetchMessages(convoId, nextCursor),
              () => get().activeConversationId === convoId, // còn mở thì thử tới khi được
            );

            // giải mã tin đã mã hóa (nếu có), rồi đánh dấu tin nào là của mình
            const processed = await prepareMessages(fetched);

            set((state) => {
              // trong lúc tải, danh sách đã được thay bằng danh sách khác (vd tải bù sau khi
              // rớt mạng) → trang này không còn nối liền với danh sách đó, bỏ đi
              if (getOlderCursor(state.messages[convoId]) !== nextCursor) {
                return state;
              }

              // lấy danh sách tin nhắn cũ
              const prev = state.messages[convoId]?.items ?? [];
              // nối thêm tin mới vào đầu danh sách (bỏ tin đã có sẵn)
              const loadedIds = new Set(prev.map((m) => m._id));
              const merged = [
                ...processed.filter((m) => !loadedIds.has(m._id)),
                ...prev,
              ];

              // trả về object cập nhật state (giữ nguyên các cuộc trò chuyện khác và ghi đè cuộc trò chuyện hiện tại)
              return {
                messages: {
                  ...state.messages,
                  [convoId]: {
                    // giữ các field khác (vd hasNewer khi đang xem đoạn tin cũ)
                    ...state.messages[convoId],
                    items: merged,
                    hasMore: !!cursor, // flag kiểm tra còn load được không
                    nextCursor: cursor ?? null, // con trỏ cho lần load kế tiếp
                  },
                },
              };
            });
          } catch (error) {
            console.error("Lỗi xảy ra khi fetchMessages:", error);
          }
        };

        // trang này đang được tải rồi thì chờ chung, không tải thêm lần nữa
        const pageKey = `${convoId}|${nextCursor}`;
        if (!loadingPages.has(pageKey)) {
          loadingPages.set(
            pageKey,
            loadPage().finally(() => {
              loadingPages.delete(pageKey);
              // trang của đoạn chat khác có thể vẫn đang tải
              set({ messageLoading: loadingPages.size > 0 });
            }),
          );
        }
        return loadingPages.get(pageKey);
      },
      sendDirectMessage: async (
        recipientId,
        content,
        imgUrl,
        attachment,
        conversationId,
        replyToId,
      ) => {
        try {
          // Ưu tiên cuộc trò chuyện được truyền vào: gửi nhiều file mất thời gian,
          // lúc gửi xong người dùng có thể đã mở cuộc trò chuyện khác
          const convoId = conversationId ?? get().activeConversationId;
          const text = content?.trim() ?? "";

          // Mã hóa đầu cuối: mã hóa trên máy trước khi gửi (encryptOutgoing)
          const send = async () => {
            const outgoing = await encryptOutgoing(
              recipientId,
              text,
              imgUrl,
              attachment,
            );
            await chatService.sendDirectMessage(
              recipientId,
              outgoing.encrypted ? "" : content, // đã mã hóa thì KHÔNG gửi kèm chữ thường
              imgUrl,
              convoId || undefined,
              outgoing.attachment,
              replyToId,
              outgoing.encrypted,
            );
          };

          try {
            await send();
          } catch (error) {
            // server báo khóa của mình / người nhận vừa đổi (hoặc họ vừa bật mã hóa)
            // → cập nhật khóa, mã hóa lại và gửi thêm 1 lần
            const shouldRetry = await e2ee().handleSendError(
              error,
              recipientId,
            );
            if (!shouldRetry) throw error;
            await send();
          }

          // sau khi gửi tin nhắn mới thì reset lại danh sách đã đọc của hội thoại
          set((state) => ({
            conversations: state.conversations.map((c) =>
              c._id === convoId ? { ...c, seenBy: [] } : c,
            ),
          }));

          // đang xem đoạn tin cũ → quay về tin mới nhất để thấy tin vừa gửi
          // (lỗi thì thôi, tin nhắn vẫn đã gửi được)
          if (convoId && get().messages[convoId]?.hasNewer) {
            get()
              .jumpToLatest(convoId)
              .catch(() => {});
          }
        } catch (error) {
          console.error("Lỗi xảy ra khi gửi direct message:", error);
          // Ném lỗi ra để ô nhập tin nhắn biết mà báo lỗi, giữ lại chữ và file chưa gửi
          throw error;
        }
      },
      sendGroupMessage: async (
        conversationId,
        content,
        imgUrl,
        attachment,
        replyToId,
      ) => {
        try {
          await chatService.sendGroupMessage(
            conversationId,
            content,
            imgUrl,
            attachment,
            replyToId,
          );

          set((state) => ({
            conversations: state.conversations.map((c) =>
              c._id === conversationId ? { ...c, seenBy: [] } : c,
            ),
          }));

          // đang xem đoạn tin cũ → quay về tin mới nhất để thấy tin vừa gửi
          if (get().messages[conversationId]?.hasNewer) {
            get()
              .jumpToLatest(conversationId)
              .catch(() => {});
          }
        } catch (error) {
          console.error("Lỗi xảy ra khi gửi group message:", error);
          throw error;
        }
      },
      addMessage: async (message) => {
        try {
          const { user } = useAuthStore.getState();
          const { fetchMessages } = get();

          message.isOwn = message.senderId === user?._id;

          const convoId = message.conversationId;

          // Đoạn chat chưa có trên sidebar (vd vừa đăng nhập, danh sách đang tải): bỏ qua,
          // lúc mở đoạn chat sẽ tải đủ tin. Chưa biết đang chat với ai thì cũng chưa
          // xác minh được người gửi của tin đã mã hóa
          if (!get().conversations.some((c) => c._id === convoId)) return;

          // Đang xem đoạn tin cũ (nhảy tới từ kết quả tìm kiếm): chưa nối tin mới vào,
          // vì giữa đoạn tin cũ và tin mới còn nhiều tin chưa tải (sẽ bị hổng ở giữa).
          // Tin này sẽ hiện khi kéo xuống tải tiếp, hoặc bấm "Về tin nhắn mới nhất"
          if (get().messages[convoId]?.hasNewer) {
            return;
          }

          // lấy danh sách hiện có trong store
          let prevItems = get().messages[convoId]?.items ?? [];

          // nếu client chưa có tin nhắn nào thì fetch tin nhắn cũ trước
          if (prevItems.length === 0) {
            await fetchMessages(message.conversationId);
            // vẫn chưa tải được (API lỗi): bỏ qua, lúc mở đoạn chat sẽ tải đủ. Nếu thêm mỗi tin
            // này thì đoạn chat chỉ hiện đúng 1 tin, kéo lên cũng không có tin cũ
            if (!get().messages[convoId]) return;
            prevItems = get().messages[convoId]?.items ?? [];
          }

          set((state) => {
            if (prevItems.some((m) => m._id === message._id)) {
              return state;
            }

            return {
              messages: {
                ...state.messages,
                [convoId]: {
                  ...state.messages[convoId], // giữ hasMore, nextCursor...
                  items: [...prevItems, message],
                },
              },
            };
          });
        } catch (error) {
          console.error("Lỗi xảy ra khi add message", error);
        }
      },
      updateConversation: (conversation) => {
        set((state) => ({
          conversations: state.conversations.map((c) =>
            c._id === conversation._id ? { ...c, ...conversation } : c,
          ),
        }));
      },

      // Cập nhật thông tin participant trong tất cả conversations
      // Được gọi khi nhận socket "profile-updated" hoặc sau khi user tự cập nhật
      updateParticipant: (data) => {
        set((state) => ({
          conversations: state.conversations.map((convo) => ({
            ...convo,
            participants: convo.participants.map((p) =>
              p._id?.toString() === data.userId
                ? {
                    ...p,
                    displayName: data.displayName,
                    // Chỉ cập nhật avatarUrl nếu payload có giá trị
                    avatarUrl:
                      data.avatarUrl !== undefined
                        ? data.avatarUrl
                        : p.avatarUrl,
                  }
                : p,
            ),
          })),
        }));
      },

      // ── Menu chức năng của cuộc trò chuyện ────────────────────────────────
      // Chỉ cần gọi API: server sẽ gửi socket "conversation-updated" + tin nhắn hệ thống
      // cho TẤT CẢ thành viên (kể cả mình), nên giao diện tự cập nhật ở mọi máy cùng lúc
      updateNickname: async (conversationId, userId, nickname) => {
        try {
          await chatService.updateNickname(conversationId, userId, nickname);
        } catch (error) {
          console.error("Lỗi xảy ra khi đặt biệt danh", error);
          throw error; // ném ra để component hiện thông báo lỗi
        }
      },
      renameGroup: async (conversationId, name) => {
        try {
          await chatService.renameGroup(conversationId, name);
        } catch (error) {
          console.error("Lỗi xảy ra khi đổi tên nhóm", error);
          throw error;
        }
      },
      addMembers: async (conversationId, memberIds) => {
        try {
          await chatService.addMembers(conversationId, memberIds);
        } catch (error) {
          console.error("Lỗi xảy ra khi thêm thành viên", error);
          throw error;
        }
      },
      removeMember: async (conversationId, memberId) => {
        try {
          await chatService.removeMember(conversationId, memberId);
        } catch (error) {
          console.error("Lỗi xảy ra khi xoá thành viên", error);
          throw error;
        }
      },
      leaveGroup: async (conversationId) => {
        try {
          await chatService.leaveGroup(conversationId);
          // bỏ nhóm khỏi sidebar ngay, không cần chờ socket
          get().removeConvo(conversationId);
        } catch (error) {
          console.error("Lỗi xảy ra khi rời nhóm", error);
          throw error;
        }
      },
      fetchSharedAttachments: async (conversationId, kind, cursor) => {
        try {
          const page = await chatService.fetchSharedAttachments(
            conversationId,
            kind,
            cursor,
          );
          // file đã mã hóa: giải mã như tin nhắn thường để có tên file, khóa mở file
          const items = await e2ee().decryptMessages(page.items as Message[]);
          return { ...page, items };
        } catch (error) {
          console.error("Lỗi xảy ra khi lấy file đã gửi", error);
          throw error;
        }
      },
      searchMessages: async (conversationId, keyword, cursor) => {
        try {
          // Chat 1-1 có thể có tin mã hóa: server không đọc được → tìm ngay trên máy.
          // (chưa bật mã hóa thì để server tìm như cũ, nhanh hơn vì khỏi tải hết tin về)
          const convo = get().conversations.find(
            (c) => c._id === conversationId,
          );
          const { status } = e2ee();
          const canDecrypt = status === "ready" || status === "locked";
          if (convo?.type === "direct" && canDecrypt) {
            return await searchLocally(
              conversationId,
              keyword,
              cursor,
              e2ee().decryptMessages,
            );
          }
          return await chatService.searchMessages(
            conversationId,
            keyword,
            cursor,
          );
        } catch (error) {
          console.error("Lỗi xảy ra khi tìm kiếm tin nhắn", error);
          throw error;
        }
      },

      // ── Nhảy tới tin nhắn (bấm vào kết quả tìm kiếm) ──────────────────────
      // (không bật messageLoading: cờ đó dành cho lúc mở đoạn chat lần đầu, khi khung chat hiện màn hình chờ)
      jumpToMessage: async (conversationId, messageId) => {
        const isLoaded = get().messages[conversationId]?.items.some(
          (m) => m._id === messageId,
        );

        // tin chưa có trong khung chat → tải 1 đoạn quanh tin đó, thay cho danh sách đang có
        if (!isLoaded) {
          try {
            const page = await chatService.fetchMessagesAround(
              conversationId,
              messageId,
            );
            const items = await prepareMessages(page.messages);

            set((state) => ({
              messages: {
                ...state.messages,
                [conversationId]: {
                  items,
                  hasMore: !!page.nextCursor,
                  nextCursor: page.nextCursor,
                  ...getNewerState(
                    state.conversations,
                    conversationId,
                    items,
                    page.newerCursor,
                  ),
                },
              },
            }));
          } catch (error) {
            console.error("Lỗi xảy ra khi nhảy tới tin nhắn", error);
            throw error; // ném ra để component báo lỗi
          }
        }

        // ChatWindowBody thấy jumpTarget thì cuộn tới tin đó và tô sáng
        set({ jumpTarget: { conversationId, messageId } });
      },
      fetchNewerMessages: async (conversationId) => {
        const cursor = get().messages[conversationId]?.newerCursor;
        if (!cursor) return; // đã tới tin mới nhất

        try {
          const page = await withRetry(
            () => chatService.fetchNewerMessages(conversationId, cursor),
            () => get().activeConversationId === conversationId, // còn mở thì thử tới khi được
          );
          const newItems = await prepareMessages(page.messages);

          set((state) => {
            const current = state.messages[conversationId];

            // trong lúc tải, đoạn tin đã đổi (vd vừa bấm "Về tin nhắn mới nhất") → bỏ kết quả này
            if (!current || current.newerCursor !== cursor) return state;

            const items = [...current.items, ...newItems]; // nối vào cuối (phía dưới)

            return {
              messages: {
                ...state.messages,
                [conversationId]: {
                  ...current,
                  items,
                  // server không trả thêm tin nào → chắc chắn đã tới tin mới nhất
                  ...(newItems.length > 0
                    ? getNewerState(
                        state.conversations,
                        conversationId,
                        items,
                        page.newerCursor,
                      )
                    : { hasNewer: false, newerCursor: null }),
                },
              },
            };
          });
        } catch (error) {
          console.error("Lỗi xảy ra khi tải tin nhắn mới hơn", error);
        }
      },
      jumpToLatest: async (conversationId) => {
        try {
          // tải lại trang tin mới nhất, giống lúc mới mở đoạn chat
          const { messages: fetched, cursor } = await chatService.fetchMessages(
            conversationId,
            "",
          );
          const items = await prepareMessages(fetched);

          set((state) => ({
            messages: {
              ...state.messages,
              [conversationId]: {
                items,
                hasMore: !!cursor,
                nextCursor: cursor ?? null,
                ...getNewerState(
                  state.conversations,
                  conversationId,
                  items,
                  null,
                ),
              },
            },
            // messageId = null → ChatWindowBody cuộn xuống cuối
            jumpTarget: { conversationId, messageId: null },
          }));
        } catch (error) {
          console.error("Lỗi xảy ra khi về tin nhắn mới nhất", error);
          throw error;
        }
      },
      clearJumpTarget: () => set({ jumpTarget: null }),

      // ── Tải bù những gì đã lỡ lúc mất kết nối ─────────────────────────────
      // Đoạn chat đang mở: thêm tin bị lỡ, cập nhật tin vừa bị thu hồi, thả cảm xúc, ghim...
      refreshOpenChat: async () => {
        const { activeConversationId: convoId, messages } = get();
        if (!convoId) return;
        get().fetchPinnedMessages(convoId);

        const loaded = messages[convoId];
        // bấm mở đúng lúc rớt mạng nên chưa có tin nào → tải như lúc mới mở
        if (!loaded) return get().fetchMessages(convoId);
        // đang xem đoạn tin cũ: kéo xuống (hoặc bấm nút mũi tên) vẫn tải được tin mới hơn
        if (loaded.hasNewer) return;

        try {
          const limit = Math.min(
            Math.max(loaded.items.length, REFRESH_MIN),
            REFRESH_MAX,
          );
          const { messages: fetched, cursor } = await withRetry(() =>
            chatService.fetchMessages(convoId, "", limit),
          );
          const page = await prepareMessages(fetched);

          set((state) => {
            const current = state.messages[convoId];
            // trong lúc tải đã nhảy sang xem đoạn tin cũ → bỏ kết quả này
            if (!current || current.hasNewer) return state;

            return {
              messages: {
                ...state.messages,
                [convoId]: mergeLatestPage(
                  current,
                  page,
                  cursor,
                  loaded.items[loaded.items.length - 1],
                ),
              },
            };
          });
        } catch (error) {
          console.error("Lỗi xảy ra khi tải lại đoạn chat đang mở", error);
        }
      },
      // Gọi khi socket kết nối lại (useSocketStore)
      syncWithServer: async () => {
        // Các đoạn chat không mở: chỉ cần quên tin đã tải, lúc bấm vào sẽ tải lại từ server
        set(({ activeConversationId: openId, messages }) => ({
          messages:
            openId && messages[openId] ? { [openId]: messages[openId] } : {},
        }));

        await Promise.all([
          get().fetchConversations(),
          get().refreshOpenChat(),
        ]);
      },

      applyConversationUpdate: (payload) => {
        set((state) => ({
          conversations: state.conversations.map((c) =>
            c._id === payload._id
              ? {
                  ...c,
                  participants: payload.participants,
                  group: payload.group ?? c.group,
                }
              : c,
          ),
        }));
      },
      receiveConvo: (convo) => {
        set((state) =>
          state.conversations.some((c) => c._id === convo._id)
            ? state
            : { conversations: [convo, ...state.conversations] },
        );
      },
      removeConvo: (conversationId) => {
        set((state) => {
          // xoá tin nhắn đã tải của nhóm này
          const messages = { ...state.messages };
          delete messages[conversationId];

          return {
            conversations: state.conversations.filter(
              (c) => c._id !== conversationId,
            ),
            messages,
            // đang mở đúng nhóm đó thì quay về màn hình chào
            activeConversationId:
              state.activeConversationId === conversationId
                ? null
                : state.activeConversationId,
          };
        });
      },
      setFriendStatus: (userId, isFriend) => {
        set((state) => ({
          conversations: state.conversations.map((c) =>
            c.type === "direct" && c.participants.some((p) => p._id === userId)
              ? { ...c, isFriend }
              : c,
          ),
        }));
      },

      // ── Giờ hoạt động gần nhất ("Hoạt động 5 phút trước") ──
      setLastActive: (userId, lastActiveAt) => {
        set((state) => ({
          conversations: state.conversations.map((c) =>
            c.participants.some((p) => p._id === userId)
              ? {
                  ...c,
                  participants: c.participants.map((p) =>
                    p._id === userId ? { ...p, lastActiveAt } : p,
                  ),
                }
              : c,
          ),
        }));
      },

      // ── "Đang nhập..." ──
      addTypingUser: (conversationId, userId) => {
        // mỗi lần nghe báo "typing" thì hẹn lại giờ tự tắt (6 giây)
        const key = `${conversationId}:${userId}`;
        clearTimeout(typingExpireTimers.get(key));
        typingExpireTimers.set(
          key,
          setTimeout(
            () => get().removeTypingUser(conversationId, userId),
            TYPING_EXPIRE_MS,
          ),
        );

        set((state) => {
          const current = state.typingUsers[conversationId] ?? [];
          if (current.includes(userId)) return state; // đang hiện rồi, giữ nguyên

          return {
            typingUsers: {
              ...state.typingUsers,
              [conversationId]: [...current, userId],
            },
          };
        });
      },

      removeTypingUser: (conversationId, userId) => {
        const key = `${conversationId}:${userId}`;
        clearTimeout(typingExpireTimers.get(key));
        typingExpireTimers.delete(key);

        set((state) => {
          const current = state.typingUsers[conversationId] ?? [];
          if (!current.includes(userId)) return state;

          return {
            typingUsers: {
              ...state.typingUsers,
              [conversationId]: current.filter((id) => id !== userId),
            },
          };
        });
      },

      // ── Cảm xúc, trả lời, thu hồi, ghim tin nhắn ──────────────────────────
      setReplyTarget: (target) => set({ replyTarget: target }),

      reactToMessage: async (message, emoji) => {
        try {
          const { user } = useAuthStore.getState();
          const mine = message.reactions?.find((r) => r.userId === user?._id);
          // bấm lại đúng emoji mình đang thả → bỏ cảm xúc (gửi null)
          const nextEmoji = mine?.emoji === emoji ? null : emoji;

          const updated = await chatService.reactToMessage(
            message._id,
            nextEmoji,
          );
          await get().applyMessageUpdate({
            message: updated,
            conversation: null,
          });
        } catch (error) {
          console.error("Lỗi xảy ra khi thả cảm xúc", error);
          throw error; // ném ra để component báo lỗi
        }
      },

      recallMessage: async (messageId) => {
        try {
          const updated = await chatService.recallMessage(messageId);
          await get().applyMessageUpdate({
            message: updated,
            conversation: null,
          });
        } catch (error) {
          console.error("Lỗi xảy ra khi thu hồi tin nhắn", error);
          throw error;
        }
      },

      togglePinMessage: async (message) => {
        try {
          const updated = message.pinnedAt
            ? await chatService.unpinMessage(message._id)
            : await chatService.pinMessage(message._id);
          await get().applyMessageUpdate({
            message: updated,
            conversation: null,
          });
        } catch (error) {
          console.error("Lỗi xảy ra khi ghim / bỏ ghim tin nhắn", error);
          throw error;
        }
      },

      fetchPinnedMessages: async (conversationId) => {
        try {
          const list = await prepareMessages(
            await withRetry(() =>
              chatService.fetchPinnedMessages(conversationId),
            ),
          );
          set((state) => ({
            pinnedMessages: {
              ...state.pinnedMessages,
              [conversationId]: list,
            },
          }));
        } catch (error) {
          console.error("Lỗi xảy ra khi lấy tin nhắn đã ghim", error);
        }
      },

      // Thay tin nhắn vừa thay đổi vào: khung chat, danh sách tin ghim, thanh "Đang trả lời"
      applyMessageUpdate: async ({ message: incoming, conversation }) => {
        const { user } = useAuthStore.getState();
        // tin đã mã hóa: giải mã lại (vd vừa thả cảm xúc, server gửi lại cả tin)
        const message = await e2ee().decryptMessage(incoming);
        const updated = { ...message, isOwn: message.senderId === user?._id };
        const convoId = message.conversationId;

        // tin bị thu hồi → không còn tìm thấy trong tìm kiếm trên máy nữa,
        // ảnh / ghi âm đã giải mã của tin đó cũng bỏ khỏi bộ nhớ
        if (message.isRecalled) {
          removeFromLocalSearch(message._id);
          const old = get().messages[convoId]?.items.find(
            (m) => m._id === message._id,
          );
          forgetFile(old?.attachment);
        }

        set((state) => {
          // 1. khung chat (nếu đã tải đoạn chat này)
          let messages = state.messages;
          const current = state.messages[convoId];
          if (current) {
            const old = current.items.find((m) => m._id === message._id);
            if (isOlder(updated, old)) return state; // bản cũ tới muộn → bỏ qua

            messages = {
              ...state.messages,
              [convoId]: {
                ...current,
                items: current.items.map((m) => {
                  if (m._id === message._id) return updated;
                  return message.isRecalled
                    ? hideRecalledQuote(m, message._id)
                    : m;
                }),
              },
            };
          }

          // 2. danh sách tin ghim (nếu đã tải): ghim → thêm / cập nhật, bỏ ghim → xoá
          let pinnedMessages = state.pinnedMessages;
          const pinnedList = state.pinnedMessages[convoId];
          if (pinnedList) {
            const rest = pinnedList
              .filter((m) => m._id !== message._id)
              .map((m) =>
                message.isRecalled ? hideRecalledQuote(m, message._id) : m,
              );
            pinnedMessages = {
              ...state.pinnedMessages,
              [convoId]: updated.pinnedAt
                ? sortByPinnedAt([updated, ...rest])
                : rest,
            };
          }

          // 3. đang trả lời đúng tin vừa bị thu hồi → tắt thanh "Đang trả lời"
          const replyTarget =
            message.isRecalled && state.replyTarget?.message._id === message._id
              ? null
              : state.replyTarget;

          return { messages, pinnedMessages, replyTarget };
        });

        // thu hồi đúng tin cuối cùng → đổi dòng xem trước ở sidebar
        if (conversation?.lastMessage) {
          const { lastMessage } = conversation;
          get().updateConversation({
            _id: conversation._id,
            lastMessageAt: conversation.lastMessageAt,
            lastMessage: {
              _id: lastMessage._id,
              content: lastMessage.content,
              encrypted: lastMessage.encrypted ?? null,
              createdAt: lastMessage.createdAt,
              sender: {
                _id: lastMessage.senderId,
                displayName: "",
                avatarUrl: null,
              },
            },
          });
        }
      },

      // ── Mã hóa đầu cuối: giải mã lại mọi thứ đang có trong store ──────────
      // Gọi khi vừa nhập đúng PIN (tin đang hiện "Nhập mã PIN để xem" → hiện chữ thật),
      // hoặc khi khóa trên máy bị bỏ (tin đang hiện chữ → hiện lại dòng khóa)
      refreshDecryption: async () => {
        const thisRefresh = ++latestRefresh;
        clearLocalSearch();
        const state = get();

        const conversations = await e2ee().decryptConversations(
          state.conversations,
        );
        const messageLists = await Promise.all(
          Object.entries(state.messages).map(
            async ([id, list]) =>
              [id, await e2ee().decryptMessages(list.items)] as const,
          ),
        );
        const pinnedLists = await Promise.all(
          Object.entries(state.pinnedMessages).map(
            async ([id, list]) =>
              [id, await e2ee().decryptMessages(list)] as const,
          ),
        );

        if (thisRefresh !== latestRefresh) return; // đã có lần giải mã lại mới hơn

        // Trong lúc giải mã, store có thể đã đổi (tin mới tới, tải thêm tin cũ...)
        // → chỉ thay đúng những tin vừa giải mã, theo id, giữ nguyên phần còn lại
        set((current) => {
          const byId = (list: Message[]) =>
            new Map(list.map((m) => [m._id, m]));
          const replace = (items: Message[], fresh: Map<string, Message>) =>
            items.map((m) => {
              const f = fresh.get(m._id);
              return f && f.updatedAt === m.updatedAt
                ? { ...f, isOwn: m.isOwn }
                : m;
            });

          const oldConvos = new Map(state.conversations.map((c) => [c._id, c]));
          const freshConvos = new Map(conversations.map((c) => [c._id, c]));
          const messages = { ...current.messages };
          for (const [id, items] of messageLists) {
            if (messages[id]) {
              messages[id] = {
                ...messages[id],
                items: replace(messages[id].items, byId(items)),
              };
            }
          }
          const pinnedMessages = { ...current.pinnedMessages };
          for (const [id, items] of pinnedLists) {
            if (pinnedMessages[id]) {
              pinnedMessages[id] = replace(pinnedMessages[id], byId(items));
            }
          }

          return {
            conversations: current.conversations.map((c) => {
              const f = freshConvos.get(c._id);
              // tin cuối đã thay đổi (có tin mới, vừa bị thu hồi...) → giữ bản đang có
              return f && c.lastMessage === oldConvos.get(c._id)?.lastMessage
                ? { ...c, lastMessage: f.lastMessage }
                : c;
            }),
            messages,
            pinnedMessages,
          };
        });
      },

      markAsSeen: async () => {
        try {
          const { user } = useAuthStore.getState();
          const { activeConversationId, conversations } = get();

          if (!activeConversationId || !user) {
            return;
          }

          const convo = conversations.find(
            (c) => c._id === activeConversationId,
          );

          if (!convo) {
            return;
          }

          if ((convo.unreadCounts?.[user._id] ?? 0) === 0) {
            return;
          }

          await chatService.markAsSeen(activeConversationId);

          set((state) => ({
            conversations: state.conversations.map((c) =>
              c._id === activeConversationId && c.lastMessage
                ? {
                    ...c,
                    unreadCounts: {
                      ...c.unreadCounts,
                      [user._id]: 0,
                    },
                  }
                : c,
            ),
          }));
        } catch (error) {
          console.error("Lỗi xảy ra khi gọi markAsSeen trong store", error);
        }
      },

      addConvo: (convo) => {
        set((state) => {
          const exists = state.conversations.some(
            (c) => c._id.toString() === convo._id.toString(),
          );

          return {
            conversations: exists
              ? state.conversations
              : [convo, ...state.conversations],
            activeConversationId: convo._id,
          };
        });
      },
      createConversation: async (type, name, memberIds) => {
        try {
          set({ loading: true });
          // (chat 1-1 đã có sẵn thì tin cuối có thể đã mã hóa → giải mã dòng xem trước)
          const [conversation] = await e2ee().decryptConversations([
            await chatService.createConversation(type, name, memberIds),
          ]);

          get().addConvo(conversation);

          useSocketStore
            .getState()
            .socket?.emit("join-conversation", conversation._id);
        } catch (error) {
          console.error(
            "Lỗi xảy ra khi gọi createConversation trong store",
            error,
          );
        } finally {
          set({ loading: false });
        }
      },
    }),
    {
      name: "chat-storage",
      // Lưu danh sách chat vào localStorage để mở app hiện ngay. Dòng xem trước của
      // tin mã hóa KHÔNG lưu chữ thật (localStorage ai mở máy cũng đọc được),
      // chỉ lưu dòng "🔒 Tin nhắn đã mã hóa"; mở app sẽ giải mã lại từ bản mã
      partialize: (state) => ({
        conversations: state.conversations.map((c) =>
          c.lastMessage?.encrypted
            ? {
                ...c,
                lastMessage: { ...c.lastMessage, content: ENCRYPTED_PREVIEW },
              }
            : c,
        ),
      }),
    },
  ),
);
