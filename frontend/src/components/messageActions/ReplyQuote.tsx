import { Reply } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { getImage } from "@/lib/attachment";
import { RECALLED_TEXT } from "@/lib/message";
import { findSender, getParticipantName } from "@/lib/conversation";
import type { Conversation, Message, Participant } from "@/types/chat";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import MediaThumb from "../chat/MediaThumb";

interface ReplyQuoteProps {
  message: Message; // tin TRẢ LỜI (có field replyTo)
  convo: Conversation;
  aiBot?: Participant | null;
}

// ─── Trích dẫn tin gốc, nằm ngay trên bubble của tin trả lời (giống Messenger) ──
// Dòng trên: "Bạn đã trả lời Lan" / "Lan đã trả lời bạn" / "Lan đã trả lời Huy"
// Bên dưới: bubble mờ chứa nội dung tin gốc. Bấm vào → nhảy tới tin gốc
const ReplyQuote = ({ message, convo, aiBot }: ReplyQuoteProps) => {
  const { user } = useAuthStore();
  const { jumpToMessage } = useChatStore();
  const replyTo = message.replyTo;

  if (!replyTo) return null;

  const myId = user?._id;
  // tên người trả lời và người được trả lời (là mình thì gọi "Bạn" / "bạn")
  const replier =
    message.senderId === myId
      ? "Bạn"
      : getParticipantName(findSender(convo, message.senderId, aiBot));
  const original =
    replyTo.senderId === myId
      ? "bạn"
      : getParticipantName(findSender(convo, replyTo.senderId, aiBot));
  // tự trả lời tin của chính mình
  const target =
    replyTo.senderId === message.senderId ? "chính mình" : original;
  const image = getImage(replyTo); // tin gốc là ảnh → hiện ảnh nhỏ
  // Mã hóa đầu cuối: tin trả lời đã mã hóa nhưng tin gốc thì không (gửi từ trước khi bật mã hóa).
  // Chữ trích dẫn lúc này do server đưa, máy không kiểm tra được → ghi rõ ra
  const isUnencrypted =
    !!message.encrypted && !replyTo.encrypted && !replyTo.isRecalled;

  const handleClick = async () => {
    if (replyTo.isRecalled) return;
    try {
      await jumpToMessage(message.conversationId, replyTo.messageId);
    } catch {
      toast.error("Không tìm thấy tin nhắn gốc");
    }
  };

  return (
    <div
      className={cn(
        // -mb-3: bubble trả lời nằm đè lên phần dưới của trích dẫn (giống Messenger)
        "-mb-3 flex max-w-full flex-col",
        message.isOwn ? "items-end" : "items-start",
      )}
    >
      <span className="flex items-center gap-1 px-1 text-xs text-muted-foreground">
        <Reply className="size-3" />
        {replier} đã trả lời {target}
        {isUnencrypted && " · tin gốc không mã hóa"}
      </span>

      <button
        type="button"
        onClick={handleClick}
        disabled={replyTo.isRecalled}
        title={replyTo.isRecalled ? undefined : "Xem tin nhắn gốc"}
        className="flex max-w-full items-center gap-2 rounded-2xl bg-muted-foreground/10 px-3 pt-2 pb-5 text-left text-sm text-muted-foreground enabled:cursor-pointer enabled:hover:bg-muted/70"
      >
        {image && (
          <MediaThumb
            attachment={image}
            alt="Ảnh được trả lời"
            className="size-10 shrink-0 rounded-md"
          />
        )}
        <span
          className={cn(
            "line-clamp-2 break-words",
            replyTo.isRecalled && "italic",
          )}
        >
          {replyTo.isRecalled ? RECALLED_TEXT : replyTo.content}
        </span>
      </button>
    </div>
  );
};

export default ReplyQuote;
