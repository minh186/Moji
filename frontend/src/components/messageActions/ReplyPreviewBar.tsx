import { X } from "lucide-react";
import { getMessageSummary } from "@/lib/message";
import { findSender, getParticipantName } from "@/lib/conversation";
import type { Conversation, Message, Participant } from "@/types/chat";
import { Button } from "../ui/button";

interface ReplyPreviewBarProps {
  message: Message; // tin đang được trả lời
  convo: Conversation;
  aiBot?: Participant | null;
  onCancel: () => void;
}

// ─── Thanh "Đang trả lời ..." nằm ngay trên ô nhập tin nhắn ──────────────────
const ReplyPreviewBar = ({
  message,
  convo,
  aiBot,
  onCancel,
}: ReplyPreviewBarProps) => {
  const name = message.isOwn
    ? "chính mình"
    : getParticipantName(findSender(convo, message.senderId, aiBot));

  return (
    <div className="flex items-center gap-3 border-l-4 border-primary/60 pl-3">
      {message.imgUrl && (
        <img
          src={message.imgUrl}
          alt="Ảnh đang trả lời"
          className="size-10 shrink-0 rounded-md object-cover"
        />
      )}
      <div className="min-w-0 flex-1">
        <p className="text-sm">
          Đang trả lời <span className="font-semibold">{name}</span>
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {getMessageSummary(message)}
        </p>
      </div>
      <Button
        variant="ghost"
        size="icon"
        className="size-8 shrink-0"
        title="Huỷ trả lời"
        aria-label="Huỷ trả lời"
        onClick={onCancel}
      >
        <X className="size-4" />
      </Button>
    </div>
  );
};

export default ReplyPreviewBar;
