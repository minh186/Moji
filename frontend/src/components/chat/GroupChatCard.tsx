import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useAiStore } from "@/stores/useAiStore";
import type { Conversation } from "@/types/chat";
import ChatCard from "./ChatCard";
import UnreadCountBadge from "./UnreadCountBadge";
import GroupChatAvatar from "./GroupChatAvatar";
import { findAiBot, getTypers, getTypingNames } from "@/lib/conversation";

const GroupChatCard = ({ convo }: { convo: Conversation }) => {
  const { user } = useAuthStore();
  const {
    activeConversationId,
    setActiveConversation,
    messages,
    fetchMessages,
    typingUsers,
    conversations,
  } = useChatStore();
  const { streamingText } = useAiStore();

  if (!user) return null;

  // số tin nhắn chưa đọc của user
  const unreadCount = convo.unreadCounts[user._id];
  // lấy tên nhóm nếu có
  const name = convo.group?.name ?? "";
  // thành viên đang gõ → hiện "Huy đang nhập..." thay cho số thành viên
  // (được gọi @Moji AI thì Moji AI cũng "đang nhập..." trong lúc nghĩ câu trả lời)
  const typingIds = typingUsers[convo._id] ?? [];
  const typers = getTypers(
    convo,
    typingIds,
    findAiBot(conversations, user._id),
  );
  // Moji AI đang viết dần câu trả lời trong nhóm
  const aiAnswering = streamingText[convo._id] !== undefined;
  // khi chọn cuộc trò chuyện mới
  const handleSelectConversation = async (id: string) => {
    setActiveConversation(id);
    if (!messages[id]) {
      await fetchMessages();
    }
  };
  return (
    <ChatCard
      convoId={convo._id}
      name={name}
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
          {unreadCount > 0 && <UnreadCountBadge unreadCount={unreadCount} />}
          <GroupChatAvatar participants={convo.participants} type="chat" />
        </>
      }
      subtitle={
        typers.length > 0 || aiAnswering ? (
          <p className="text-sm truncate italic text-primary">
            {typers.length > 0
              ? `${getTypingNames(typers)} đang nhập...`
              : "Moji AI đang trả lời..."}
          </p>
        ) : (
          <p className="text-sm truncate text-muted-foreground">
            {convo.participants.length} thành viên
          </p>
        )
      }
    />
  );
};

export default GroupChatCard;
