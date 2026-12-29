import { useChatStore } from "@/stores/useChatStore";
import ChatWelcomeScreen from "./ChatWelcomeScreen";
import ChatWindowSkeleton from "../skeleton/ChatWindowSkeleton";
import { SidebarInset } from "../ui/sidebar";
import ChatWindowHeader from "./ChatWindowHeader";
import ChatWindowBody from "./ChatWindowBody";
import MessageInput from "./MessageInput";
import { useEffect } from "react";
import PinnedMessagesBar from "../messageActions/PinnedMessagesBar";
import { useAuthStore } from "@/stores/useAuthStore";
import {
  findAiBot,
  getOtherParticipant,
  getParticipantName,
} from "@/lib/conversation";
import { useE2eeStore } from "@/stores/useE2eeStore";
import E2eeNotice from "../e2ee/E2eeNotice";

const ChatWindowLayout = () => {
  const {
    activeConversationId,
    conversations,
    messageLoading: loading,
    messages,
    markAsSeen,
  } = useChatStore();
  const { user } = useAuthStore();

  // kiểm tra convo nào được chọn
  const selectedConvo =
    conversations.find((c) => c._id === activeConversationId) ?? null;

  useEffect(() => {
    if (!selectedConvo) {
      return;
    }

    const markSeen = async () => {
      try {
        await markAsSeen();
      } catch (error) {
        console.error("Lỗi khi markSeen", error);
      }
    };

    markSeen();
  }, [markAsSeen, selectedConvo]);

  // Mã hóa đầu cuối (chỉ chat 1-1): mở đoạn chat thì hỏi server khóa công khai mới nhất
  // của người kia, để biết tin gửi đi có được mã hóa không
  const e2eeStatus = useE2eeStore((s) => s.status);
  const ensurePeerKeys = useE2eeStore((s) => s.ensurePeerKeys);
  const peer =
    selectedConvo?.type === "direct"
      ? getOtherParticipant(selectedConvo, user?._id)
      : null;
  const peerId = peer?._id;

  useEffect(() => {
    if (!peerId || e2eeStatus !== "ready") return;
    ensurePeerKeys(peerId, true).catch((error) =>
      console.error("Lỗi khi lấy khóa công khai", error),
    );
  }, [peerId, e2eeStatus, ensurePeerKeys]);

  if (!selectedConvo) {
    return <ChatWelcomeScreen />;
  }

  // Chỉ hiện màn hình chờ (skeleton) khi đang tải LẦN ĐẦU đoạn chat đang mở,
  // tức là trong store chưa có tin nào của đoạn chat này.
  // "loading" (messageLoading) còn bật cả khi kéo lên tải thêm tin cũ, hoặc khi
  // tải ngầm tin của 1 đoạn chat khác vừa có tin mới. Nếu lúc đó cũng đổi sang
  // skeleton thì header, khung tin nhắn và ô nhập bị gỡ ra rồi tạo lại từ đầu:
  // mất chữ đang gõ, file đã chọn, panel thông tin đang mở...
  if (loading && !messages[selectedConvo._id]) {
    return <ChatWindowSkeleton />;
  }

  return (
    <SidebarInset className="flex flex-col h-full flex-1 overflow-hidden rounded-sm shadow-md">
      {/* Header */}
      {/* key: đổi cuộc trò chuyện thì header tạo mới → panel thông tin tự đóng */}
      <ChatWindowHeader
        key={`header-${selectedConvo._id}`}
        chat={selectedConvo}
      />

      {/* Tin nhắn đã ghim (chưa ghim tin nào thì không hiện; Moji AI không có ghim)
          key: đổi đoạn chat thì tạo mới để tải đúng danh sách ghim của đoạn chat đó */}
      {selectedConvo.type !== "ai" && (
        <PinnedMessagesBar
          key={`pinned-${selectedConvo._id}`}
          convo={selectedConvo}
          aiBot={findAiBot(conversations, user?._id)}
        />
      )}

      {/* Body */}
      <div className="flex-1 overflow-y-auto bg-primary-foreground">
        <ChatWindowBody />
      </div>

      {/* Footer */}
      {/* key: đổi cuộc trò chuyện thì ô nhập được tạo mới (xoá chữ đang gõ,
          file đang chọn, tắt ghi âm) để không gửi nhầm sang người khác */}
      {/* chat 1-1 mà đã xoá bạn → không cho nhắn tiếp, hiện thông báo thay ô nhập */}
      {selectedConvo.type === "direct" && selectedConvo.isFriend === false ? (
        <div className="border-t bg-background px-4 py-4 text-center text-sm text-muted-foreground">
          Hai bạn không còn là bạn bè. Hãy kết bạn lại để tiếp tục nhắn tin.
        </div>
      ) : (
        <>
          {/* nhắc về mã hóa đầu cuối (chưa bật, chưa nhập PIN, khóa của bạn chat đã đổi...).
              Nằm TRÊN ô nhập chứ không thay ô nhập: khóa đổi lúc đang gõ dở
              (vd vừa tạo khóa mới ở máy khác) thì không mất chữ đang gõ */}
          {peer && (
            <E2eeNotice peerId={peer._id} peerName={getParticipantName(peer)} />
          )}
          <MessageInput key={selectedConvo._id} selectedConvo={selectedConvo} />
        </>
      )}
    </SidebarInset>
  );
};

export default ChatWindowLayout;
