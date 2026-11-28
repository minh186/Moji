import { toast } from "sonner";
import { cn, getErrorMessage } from "@/lib/utils";
import { groupReactions } from "@/lib/message";
import { findSender, getParticipantName } from "@/lib/conversation";
import type { Conversation, Message, Participant } from "@/types/chat";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import UserAvatar from "../chat/UserAvatar";

interface MessageReactionsProps {
  message: Message;
  convo: Conversation;
  aiBot?: Participant | null;
}

// ─── Các cảm xúc của 1 tin nhắn: ô nhỏ nằm đè lên mép dưới bubble ─────────────
// Hiện tối đa 3 emoji khác nhau + tổng số người, vd "❤️😆 3".
// Bấm vào → xem ai đã thả cảm xúc gì; bấm vào dòng của mình để gỡ cảm xúc
const MessageReactions = ({ message, convo, aiBot }: MessageReactionsProps) => {
  const { user } = useAuthStore();
  const { reactToMessage } = useChatStore();

  const reactions = message.reactions ?? [];
  if (reactions.length === 0) return null;

  const groups = groupReactions(reactions);

  const removeMine = async (emoji: string) => {
    try {
      // gửi lại đúng emoji đang thả = bỏ cảm xúc
      await reactToMessage(message, emoji);
    } catch (error) {
      toast.error(getErrorMessage(error, "Không gỡ được cảm xúc"));
    }
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Xem cảm xúc"
          className={cn(
            "relative z-[1] -mt-2.5 flex items-center gap-0.5 rounded-full border-0.9 bg-background px-1.5 py-0.5 text-sm leading-none shadow-sm cursor-pointer hover:bg-muted",
            // tin của mình: ô cảm xúc lệch về bên phải bubble, tin người khác: bên trái
            message.isOwn ? "mr-2 self-end" : "ml-2 self-start",
          )}
        >
          {groups.slice(0, 3).map((g) => (
            <span key={g.emoji}>{g.emoji}</span>
          ))}
          {reactions.length > 1 && (
            <span className="ml-0.5 text-xs text-muted-foreground">
              {reactions.length}
            </span>
          )}
        </button>
      </PopoverTrigger>

      <PopoverContent className="w-64 gap-1 p-2" side="top">
        <p className="px-2 py-1 text-sm font-semibold">Cảm xúc về tin nhắn</p>
        {reactions.map((r) => {
          const isMine = r.userId === user?._id;
          const person = findSender(convo, r.userId, aiBot);
          const name = isMine ? "Bạn" : getParticipantName(person);

          return (
            <button
              key={r.userId}
              type="button"
              disabled={!isMine}
              onClick={() => removeMine(r.emoji)}
              className="flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left enabled:cursor-pointer enabled:hover:bg-muted"
            >
              <UserAvatar
                type="chat"
                name={person?.displayName ?? name}
                avatarUrl={person?.avatarUrl ?? undefined}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{name}</span>
                {isMine && (
                  <span className="block text-xs text-muted-foreground">
                    Bấm để gỡ
                  </span>
                )}
              </span>
              <span className="text-xl">{r.emoji}</span>
            </button>
          );
        })}
      </PopoverContent>
    </Popover>
  );
};

export default MessageReactions;
