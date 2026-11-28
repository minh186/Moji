import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useAiReplying } from "@/hooks/useAiReplying";
import { cn } from "@/lib/utils";
import { getOtherParticipant, getParticipantName } from "@/lib/conversation";
import ChatCard from "./ChatCard";
import UserAvatar from "./UserAvatar";
import UnreadCountBadge from "./UnreadCountBadge";

// Thẻ "Moji AI" ghim trên cùng sidebar (giống Meta AI trong Messenger)
const AiChatCard = () => {
  const { user } = useAuthStore();
  const {
    conversations,
    activeConversationId,
    setActiveConversation,
    messages,
    fetchMessages,
  } = useChatStore();

  // mỗi người chỉ có 1 cuộc trò chuyện type "ai"
  const convo = conversations.find((c) => c.type === "ai");
  const isReplying = useAiReplying(convo); // AI đang suy nghĩ / đang viết câu trả lời
  if (!user || !convo) return null;

  const bot = getOtherParticipant(convo, user._id);
  const unreadCount = convo.unreadCounts?.[user._id] ?? 0;

  const handleSelect = async (id: string) => {
    setActiveConversation(id);
    if (!messages[id]) {
      await fetchMessages();
    }
  };

  return (
    <ChatCard
      convoId={convo._id}
      name={getParticipantName(bot)}
      timestamp={
        convo.lastMessage?.createdAt
          ? new Date(convo.lastMessage.createdAt)
          : undefined
      }
      isActive={activeConversationId === convo._id}
      onSelect={handleSelect}
      unreadCount={unreadCount}
      leftSection={
        <>
          <UserAvatar
            type="sidebar"
            name={getParticipantName(bot)}
            avatarUrl={bot?.avatarUrl ?? undefined}
          />
          {unreadCount > 0 && <UnreadCountBadge unreadCount={unreadCount} />}
        </>
      }
      subtitle={
        isReplying ? (
          <p className="text-sm truncate italic text-primary">
            Đang trả lời...
          </p>
        ) : (
          <p
            className={cn(
              "text-sm truncate",
              unreadCount > 0
                ? "font-medium text-foreground"
                : "text-muted-foreground",
            )}
          >
            {convo.lastMessage?.content ?? "Hỏi mình bất cứ điều gì"}
          </p>
        )
      }
    />
  );
};

export default AiChatCard;
