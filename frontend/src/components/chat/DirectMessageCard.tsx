import type { Conversation } from "@/types/chat";
import ChatCard from "./ChatCard";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { cn } from "@/lib/utils";
import UserAvatar from "./UserAvatar";
import StatusBadge from "./StatusBadge";
import UnreadCountBadge from "./UnreadCountBadge";
import { useSocketStore } from "@/stores/useSocketStore";
import { getParticipantName } from "@/lib/conversation";

const DirectMessageCard = ({ convo }: { convo: Conversation }) => {
  const { user } = useAuthStore();
  const {
    activeConversationId,
    setActiveConversation,
    messages,
    fetchMessages,
    typingUsers,
  } = useChatStore();
  const { onlineUsers } = useSocketStore();

  if (!user) return null;

  // tìm người còn lại trong cuộc trò chuyện (lọc participants có id khác với user hiện tại)
  const otherUser = convo.participants.find((p) => p._id !== user._id);
  if (!otherUser) return null;

  // tin nhắn chưa đọc của user
  const unreadCount = convo.unreadCounts[user._id];
  // tin nhắn cuối cùng nếu có
  const lastMessage = convo.lastMessage?.content ?? "";
  // người kia đang gõ → hiện "Đang nhập..." thay cho tin nhắn cuối
  const isTyping = (typingUsers[convo._id] ?? []).includes(otherUser._id);

  // khi người dùng click vào conversation
  const handleSelectConversation = async (id: string) => {
    setActiveConversation(id);
    // nếu conversation chưa có tin nhắn
    if (!messages[id]) {
      await fetchMessages();
    }
  };

  return (
    <ChatCard
      convoId={convo._id}
      name={getParticipantName(otherUser)} // có biệt danh thì hiện biệt danh
      timestamp={
        convo.lastMessage?.createdAt
          ? new Date(convo.lastMessage.createdAt)
          : undefined
      }
      isActive={activeConversationId === convo._id}
      onSelect={handleSelectConversation}
      unreadCount={unreadCount}
      leftSection={
        <>
          {/* user avatar */}
          <UserAvatar
            type="sidebar"
            name={getParticipantName(otherUser)} // có biệt danh thì hiện biệt danh
            avatarUrl={otherUser.avatarUrl ?? undefined}
          />
          {/* status badge */}
          <StatusBadge
            status={
              onlineUsers.includes(otherUser?._id ?? "") ? "online" : "offline"
            }
          />
          {/* todo: unread count */}
          {unreadCount > 0 && <UnreadCountBadge unreadCount={unreadCount} />}
        </>
      }
      subtitle={
        isTyping ? (
          <p className="text-sm truncate italic text-primary">Đang nhập...</p>
        ) : (
          <p
            className={cn(
              "text-sm truncate",
              unreadCount > 0
                ? "font-medium text-foreground"
                : "text-muted-foreground",
            )}
          >
            {lastMessage}
          </p>
        )
      }
    />
  );
};

export default DirectMessageCard;
