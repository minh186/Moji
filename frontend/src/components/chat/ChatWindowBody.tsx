import { useChatStore } from "@/stores/useChatStore";
import ChatWelcomeScreen from "./ChatWelcomeScreen";
import MessageItem from "./MessageItem";
import TypingIndicator from "./TypingIndicator";
import AiStreamingBubble from "./AiStreamingBubble";
import { useAiStore } from "@/stores/useAiStore";
import { useAuthStore } from "@/stores/useAuthStore";
import { useE2eeStore } from "@/stores/useE2eeStore";
import {
  findAiBot,
  getOtherParticipant,
  getParticipantName,
  getTypers,
} from "@/lib/conversation";
import { getE2eeNotes } from "@/lib/message";
import KeyChangedLine from "../e2ee/KeyChangedLine";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import InfiniteScroll from "react-infinite-scroll-component";
import { ArrowDown, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";

// tin vừa nhảy tới (bấm vào kết quả tìm kiếm) được tô sáng trong bao lâu
const HIGHLIGHT_MS = 2500;
// kéo lên xa khỏi cuối hơn bao nhiêu px thì hiện nút mũi tên "Về tin nhắn mới nhất"
const SCROLL_BUTTON_OFFSET = 300;

// mép trên của 1 tin đang cách đáy khung chat bao nhiêu px (null = khung chat không có tin đó)
const getRowOffset = (container: HTMLElement, messageId?: string) => {
  const row = container.querySelector(`[data-message-id="${messageId}"]`);
  if (!row) return null;
  return (
    row.getBoundingClientRect().top - container.getBoundingClientRect().bottom
  );
};

// Lưu chỗ đang xem vào sessionStorage
const saveScroll = (
  container: HTMLElement,
  key: string,
  newestId: string | undefined,
  hasNewer: boolean,
) => {
  sessionStorage.setItem(
    key,
    JSON.stringify({
      scrollTop: container.scrollTop, // vị trí cuộn hiện tại
      newestId, // tin mới nhất đang có trong khung chat...
      newestOffset: getRowOffset(container, newestId), // ...và nó đang nằm ở đâu
      hasNewer, // đang xem đoạn tin cũ, phía dưới còn tin mới hơn chưa tải
    }),
  );
};

const ChatWindowBody = () => {
  const {
    activeConversationId,
    conversations,
    messages: allMessages,
    fetchMessages,
    jumpTarget,
    clearJumpTarget,
    fetchNewerMessages,
    jumpToLatest,
    typingUsers,
  } = useChatStore();

  const [lastMessageStatus, setLastMessageStatus] = useState<
    "delivered" | "seen"
  >("delivered");
  // tin vừa nhảy tới, đang được tô sáng
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  // nút "Về tin nhắn mới nhất" đang tải
  const [isGoingToLatest, setIsGoingToLatest] = useState(false);
  // id của đoạn chat đang bị kéo lên xa khỏi cuối (null = đang ở gần cuối).
  // Lưu id thay vì true/false: đổi sang đoạn chat khác thì tự coi như chưa kéo lên
  const [awayFromBottomId, setAwayFromBottomId] = useState<string | null>(
    null,
  );

  // lấy những tin nhắn thuộc cuộc hội thoại đang active và tìm cuộc hội thoại đang mở
  const messages = allMessages[activeConversationId!]?.items ?? [];
  const reversedMessages = [...messages].reverse();
  const newestId = messages[messages.length - 1]?._id;
  const hasMore = allMessages[activeConversationId!]?.hasMore ?? false;
  const olderCursor = allMessages[activeConversationId!]?.nextCursor; // mốc của trang cũ hơn sắp tải
  // đang xem đoạn tin cũ (nhảy tới từ kết quả tìm kiếm): phía dưới còn tin mới hơn chưa tải
  const hasNewer = allMessages[activeConversationId!]?.hasNewer ?? false;
  const newerCursor = allMessages[activeConversationId!]?.newerCursor; // mốc của trang mới hơn sắp tải
  const selectedConvo = conversations.find(
    (c) => c._id === activeConversationId,
  );
  // tài khoản Moji AI: để hiện tên, avatar của AI (tin nhắn, "đang nhập...", câu trả lời
  // đang viết dần), cả khi AI trả lời trong nhóm chat (AI không phải thành viên nhóm)
  const { user } = useAuthStore();
  const aiBot = findAiBot(conversations, user?._id);
  // những người đang gõ tin nhắn trong đoạn chat này ("đang nhập..."), có thể có Moji AI
  const typingIds = typingUsers[activeConversationId!] ?? [];
  const typers = selectedConvo
    ? getTypers(selectedConvo, typingIds, aiBot)
    : [];
  // Mã hóa đầu cuối (chỉ chat 1-1): tin nào chưa được mã hóa, khóa của bạn chat đổi từ tin nào
  const peer =
    selectedConvo?.type === "direct"
      ? getOtherParticipant(selectedConvo, user?._id)
      : null;
  const peerKeys = useE2eeStore((s) => s.peerKeys[peer?._id ?? ""]);
  const myKeys = useE2eeStore((s) => s.myKeys);
  const e2eeNotes = getE2eeNotes(peer ? messages : [], myKeys, peerKeys);
  const key = `chat-scroll-${activeConversationId}`;
  // Moji AI đang viết dần câu trả lời (undefined = không viết gì)
  const { streamingText } = useAiStore();
  const aiText = streamingText[activeConversationId!];

  // ref
  const containerRef = useRef<HTMLDivElement>(null);
  const newerLoaderRef = useRef<HTMLParagraphElement>(null); // dòng "Đang tải tin nhắn mới hơn..."
  const isAtBottomRef = useRef(true); // đang ở (gần) cuối khung chat không

  // seen status
  useEffect(() => {
    const lastMessage = selectedConvo?.lastMessage;
    if (!lastMessage) {
      return;
    }

    const seenBy = selectedConvo?.seenBy ?? [];

    setLastMessageStatus(seenBy.length > 0 ? "seen" : "delivered");
  }, [selectedConvo]);

  // Mở 1 đoạn chat (bấm vào đoạn chat, hoặc lần đầu hiện ra sau khi tải lại trang)
  // → luôn hiện tin nhắn mới nhất ở dưới cùng.
  // Trước hết quên vị trí cuộn đã lưu của lần xem trước (sessionStorage vẫn còn sau khi
  // tải lại trang), để effect "cuộn đến vị trí đã lưu" ở dưới không kéo về chỗ cũ.
  // Chỉ cuộn khung tin nhắn (scrollTop), không dùng scrollIntoView vì nó cuộn cả trang.
  // Khung chat xếp ngược (flex-col-reverse) nên scrollTop = 0 là dưới cùng
  useLayoutEffect(() => {
    sessionStorage.removeItem(key);

    const container = containerRef.current;
    if (!container) return;
    container.scrollTop = 0;
  }, [key]);

  const fetchMoreMessages = async () => {
    if (!activeConversationId) {
      return;
    }

    try {
      await fetchMessages(activeConversationId);
    } catch (error) {
      console.error("Lỗi xảy ra khi fetch thêm tin", error);
    }
  };

  // lưu vị trí cuộn hiện tại vào session storage
  const handleScrollSave = () => {
    const container = containerRef.current;
    if (!container || !activeConversationId) {
      return;
    }

    saveScroll(container, key, newestId, hasNewer);
  };

  // Kéo lên xa khỏi cuối thì hiện nút mũi tên (giống Messenger).
  // Khung chat xếp ngược nên scrollTop = 0 là dưới cùng, kéo lên thì thành số âm
  // → -scrollTop là khoảng cách từ chỗ đang xem tới cuối khung chat
  const updateScrollButton = () => {
    const container = containerRef.current;
    if (!container || !activeConversationId) return;

    isAtBottomRef.current = -container.scrollTop < 50;
    const isAway = -container.scrollTop > SCROLL_BUTTON_OFFSET;
    setAwayFromBottomId(isAway ? activeConversationId : null);
  };

  // Kéo tới đầu khung chat thì tải thêm tin cũ. Bình thường InfiniteScroll (ở dưới) đã tự gọi,
  // nhưng lúc máy chậm nó có thể bỏ lỡ: trình duyệt gom 2 lần báo "chưa thấy", "đã thấy" vào
  // 1 lượt, mà thư viện này chỉ đọc lần báo đầu tiên → không tải nữa.
  // Gọi thêm ở đây không sợ tải trùng, vì cùng 1 trang thì fetchMessages chỉ tải 1 lần
  const loadMoreAtTop = () => {
    const container = containerRef.current;
    if (!container || !hasMore) return;

    const { scrollHeight, clientHeight, scrollTop } = container;
    const distanceToTop = scrollHeight - clientHeight + scrollTop; // scrollTop là số âm
    if (distanceToTop < 50) fetchMoreMessages();
  };

  const handleScroll = () => {
    handleScrollSave();
    updateScrollButton();
    loadMoreAtTop();
  };

  // Có tin được thêm vào phía DƯỚI → giữ nguyên chỗ đang đọc. Có 2 trường hợp:
  // - đang xem đoạn tin cũ, kéo xuống nên vừa tải thêm tin mới hơn
  // - đang kéo lên xa (nút mũi tên đang hiện) để đọc tin cũ mà có tin mới, nhất là vừa có mạng
  //   lại, tải bù 1 lúc nhiều tin. Còn đang ở gần cuối thì thôi, để thấy luôn tin mới
  // Khung chat xếp ngược (flex-col-reverse) nên scrollTop tính từ DƯỚI lên:
  // thêm tin ở dưới mà không chỉnh gì thì đoạn đang đọc bị đẩy lên, mất chỗ đang đọc.
  // Lấy tin mới nhất LÚC CUỘN GẦN NHẤT làm mốc: khi đó đã lưu nó nằm ở đâu (saveScroll),
  // giờ nó bị đẩy đi bao nhiêu px thì cuộn bù lại bấy nhiêu.
  // Rồi lưu lại vị trí mới, để effect khôi phục ngay bên dưới không kéo về chỗ cũ
  useLayoutEffect(() => {
    const container = containerRef.current;
    const item = sessionStorage.getItem(key);
    if (!container || !item) return;

    const saved = JSON.parse(item);
    const offset = getRowOffset(container, saved.newestId);
    // không có gì mới ở dưới, hoặc vừa thay cả danh sách nên không còn tin làm mốc
    if (saved.newestId === newestId || offset === null) return;

    const isFarFromBottom = -saved.scrollTop > SCROLL_BUTTON_OFFSET;
    if (!saved.hasNewer && !isFarFromBottom) return;

    container.scrollTop += offset - saved.newestOffset;
    saveScroll(container, key, newestId, hasNewer);
  }, [messages.length, newestId, hasNewer, key]);

  // cuộn đến vị trí đã lưu trong session storage khi component render
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const item = sessionStorage.getItem(key);

    if (item) {
      const { scrollTop } = JSON.parse(item);
      requestAnimationFrame(() => {
        container.scrollTop = scrollTop;
      });
    }
  }, [messages.length]);

  // Nhảy tới 1 tin (bấm vào kết quả tìm kiếm) hoặc về tin mới nhất
  useEffect(() => {
    if (!jumpTarget || jumpTarget.conversationId !== activeConversationId) {
      return;
    }

    // Đợi 1 khung hình (requestAnimationFrame) để chạy SAU effect khôi phục vị trí cũ
    // ở trên (effect đó cũng đợi 1 khung hình), nếu không vị trí cũ sẽ đè lên chỗ vừa nhảy tới
    const frame = requestAnimationFrame(() => {
      const container = containerRef.current;
      const { messageId } = jumpTarget;

      if (container && messageId) {
        // đưa tin đó ra giữa khung chat rồi tô sáng
        container
          .querySelector(`[data-message-id="${messageId}"]`)
          ?.scrollIntoView({ block: "center" });
        setHighlightedId(messageId);
      } else if (container) {
        container.scrollTop = 0; // khung chat xếp ngược nên 0 là dưới cùng
      }

      clearJumpTarget();
    });

    return () => cancelAnimationFrame(frame);
  }, [jumpTarget, activeConversationId, clearJumpTarget]);

  // Bong bóng "đang nhập" hiện ra / mất đi ở cuối khung chat. Nếu đang ở cuối khung chat
  // thì giữ ở cuối để thấy bong bóng (không thì trình duyệt có thể giữ nguyên các tin
  // đang xem và đẩy bong bóng xuống dưới, ra ngoài tầm nhìn)
  // (bong bóng Moji AI đang viết dần câu trả lời cũng vậy, có chữ rồi thì thay cho 3 chấm)
  const showAiText = aiText !== undefined && !hasNewer;
  const showTyping = typers.length > 0 && !hasNewer && !showAiText;
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container || !isAtBottomRef.current) return;
    container.scrollTop = 0; // xếp ngược nên 0 là dưới cùng
  }, [showTyping, showAiText]);

  // tắt tô sáng sau 2,5 giây
  useEffect(() => {
    if (!highlightedId) return;

    const timer = setTimeout(() => setHighlightedId(null), HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [highlightedId]);

  // Đang xem đoạn tin cũ: kéo xuống gần cuối, thấy dòng "Đang tải tin nhắn mới hơn..."
  // thì tải tiếp các tin mới hơn. IntersectionObserver là công cụ có sẵn của trình duyệt:
  // tự báo khi 1 phần tử lọt vào vùng nhìn thấy của khung chat
  useEffect(() => {
    const loader = newerLoaderRef.current;
    const container = containerRef.current;
    const convoId = activeConversationId;
    if (!newerCursor || !loader || !container || !convoId) return;

    let isLoading = false;
    const observer = new IntersectionObserver(
      (entries) => {
        // đang tải dở thì thôi, không gửi thêm yêu cầu trùng
        if (isLoading || !entries.some((e) => e.isIntersecting)) return;

        isLoading = true;
        fetchNewerMessages(convoId).finally(() => {
          isLoading = false;
        });
      },
      // báo sớm từ lúc dòng đó còn cách 200px, để tin mới kịp hiện trước khi kéo tới
      { root: container, rootMargin: "200px 0px" },
    );

    observer.observe(loader);
    return () => observer.disconnect();
    // newerCursor: tải xong 1 trang thì theo dõi lại, nếu dòng đó vẫn đang hiện thì tải tiếp
  }, [activeConversationId, newerCursor, fetchNewerMessages]);

  // nút mũi tên hiện khi: đang kéo lên xa khỏi cuối,
  // hoặc đang xem đoạn tin cũ (phía dưới còn tin mới hơn chưa tải)
  const showScrollButton =
    hasNewer ||
    (!!awayFromBottomId && awayFromBottomId === activeConversationId);

  // bấm nút mũi tên "Về tin nhắn mới nhất"
  const handleJumpToLatest = async () => {
    const container = containerRef.current;
    if (!activeConversationId || !container) return;

    // danh sách đang liền tới tin mới nhất → chỉ cần cuộn mượt xuống dưới cùng
    if (!hasNewer) {
      container.scrollTo({ top: 0, behavior: "smooth" }); // xếp ngược nên 0 là dưới cùng
      return;
    }

    // đang xem đoạn tin cũ → tải lại các tin mới nhất rồi nhảy xuống dưới cùng
    setIsGoingToLatest(true);
    try {
      await jumpToLatest(activeConversationId);
    } catch {
      toast.error("Không tải được tin nhắn mới nhất. Hãy thử lại!");
    } finally {
      setIsGoingToLatest(false);
    }
  };

  if (!selectedConvo) {
    return <ChatWelcomeScreen />;
  }

  if (!messages.length) {
    return (
      <div className="flex h-full items-center justify-center text-muted-foreground">
        Chưa có tin nhắn nào trong cuộc trò chuyện này.
      </div>
    );
  }

  return (
    <div className="relative p-4 bg-primary-foreground h-full flex flex-col overflow-hidden">
      <div
        id="scrollableDiv"
        ref={containerRef}
        onScroll={handleScroll}
        className="flex flex-col-reverse overflow-y-auto overflow-x-hidden beautiful-scrollbar"
      >
        {/* "Đang nhập...": nằm sát cuối khung chat, ngay dưới tin mới nhất
            (khung xếp ngược nên phần tử đứng trước trong code nằm dưới cùng).
            Đang xem đoạn tin cũ thì không hiện, vì phía dưới chưa phải tin mới nhất */}
        {showTyping && <TypingIndicator typers={typers} />}
        {/* Moji AI đang viết dần câu trả lời */}
        {showAiText && (
          <AiStreamingBubble
            bot={aiBot}
            text={aiText}
            showName={selectedConvo.type === "group"}
          />
        )}
        {/* đang xem đoạn tin cũ: kéo xuống tới dòng này thì tải tiếp tin mới hơn */}
        {hasNewer && (
          <p
            ref={newerLoaderRef}
            className="py-2 text-center text-sm text-muted-foreground"
          >
            Đang tải tin nhắn mới hơn...
          </p>
        )}
        {/* bạn chat vừa tạo khóa mới, chưa có tin nào dùng khóa đó
            (đang có cảnh báo trên ô nhập thì thôi, khỏi báo 2 lần) */}
        {e2eeNotes.keyChangedAtEnd && !hasNewer && !peerKeys?.changed && (
          <KeyChangedLine peerName={getParticipantName(peer)} />
        )}
        <div className="flex flex-col-reverse">
          {reversedMessages.map((message, index) => (
            <Fragment key={message._id ?? index}>
              <MessageItem
                message={message}
                index={index}
                messages={reversedMessages}
                selectedConvo={selectedConvo}
                lastMessageStatus={lastMessageStatus}
                isHighlighted={message._id === highlightedId}
                isUnencrypted={e2eeNotes.unencryptedIds.has(message._id)}
                aiBot={aiBot}
              />
              {/* khung xếp ngược nên phần tử đứng SAU trong code hiện ở phía TRÊN tin này */}
              {e2eeNotes.keyChangedIds.has(message._id) && (
                <KeyChangedLine peerName={getParticipantName(peer)} />
              )}
            </Fragment>
          ))}
        </div>
        {/* Dòng "Đang tải tin nhắn cũ hơn..." ở trên cùng: lọt vào khung chat thì InfiniteScroll
            gọi next đúng 1 lần rồi tự khóa, chờ số tin (dataLength) thay đổi mới mở. Nên:
            - tải lỗi (mất mạng) thì fetchMessages phải tự thử lại tới khi được
            - mỗi trang 1 key riêng: tải xong 1 trang, sang đoạn chat khác hay danh sách vừa
              được thay thì React tạo InfiniteScroll mới, không dính khóa của lần trước
              (các tin nằm ngoài, chứ bọc vào trong thì đổi key là vẽ lại hết các tin) */}
        <InfiniteScroll
          key={`${activeConversationId}-${olderCursor}`}
          dataLength={messages.length}
          next={fetchMoreMessages}
          hasMore={hasMore}
          scrollableTarget="scrollableDiv"
          loader={
            <p className="py-2 text-center text-sm text-muted-foreground">
              Đang tải tin nhắn cũ hơn...
            </p>
          }
          inverse={true}
          style={{ overflow: "visible" }}
        >
          {null}
        </InfiniteScroll>
      </div>

      {/* nút tròn mũi tên quay về tin mới nhất (giống Messenger) */}
      {showScrollButton && (
        <Button
          size="icon-lg"
          variant="outline"
          title="Về tin nhắn mới nhất"
          aria-label="Về tin nhắn mới nhất"
          className="absolute bottom-6 left-1/2 -translate-x-1/2 rounded-full text-primary shadow-lg animate-in fade-in-0 zoom-in-75"
          disabled={isGoingToLatest}
          onClick={handleJumpToLatest}
        >
          {isGoingToLatest ? (
            <Loader2 className="size-5 animate-spin" />
          ) : (
            <ArrowDown className="size-5" />
          )}
        </Button>
      )}
    </div>
  );
};

export default ChatWindowBody;
