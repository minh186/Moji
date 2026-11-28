import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { findAiBot, getParticipantName } from "@/lib/conversation";
import UserAvatar from "./UserAvatar";

interface AiMentionSuggestionProps {
  onPick: () => void; // chọn gợi ý → ô nhập điền sẵn "@Moji AI "
}

// Gợi ý gọi Moji AI trong nhóm chat: hiện phía trên ô nhập khi đang gõ dở "@..."
// (giống gợi ý tag tên khi gõ @ trong Messenger). Bấm vào hoặc nhấn Enter để chọn
const AiMentionSuggestion = ({ onPick }: AiMentionSuggestionProps) => {
  const { user } = useAuthStore();
  const { conversations } = useChatStore();
  const aiBot = findAiBot(conversations, user?._id);
  const name = aiBot ? getParticipantName(aiBot) : "Moji AI";

  return (
    <div className="absolute bottom-full left-0 z-10 mb-2 w-80 max-w-full rounded-lg border border-border bg-popover p-1 shadow-lg animate-in fade-in-0">
      <button
        type="button"
        // bấm vào gợi ý mà ô nhập không bị mất con trỏ → chọn xong gõ tiếp câu hỏi luôn
        onMouseDown={(e) => e.preventDefault()}
        onClick={onPick}
        className="flex w-full items-center gap-3 rounded-md bg-muted px-2 py-1.5 text-left"
      >
        <UserAvatar
          type="chat"
          name={name}
          avatarUrl={aiBot?.avatarUrl ?? undefined}
        />
        <span className="min-w-0">
          <span className="block text-sm font-medium">{name}</span>
          {/* nói trước cho rõ: AI sẽ đọc tin nhắn của cả nhóm */}
          <span className="block text-xs text-muted-foreground">
            Đọc 20 tin gần nhất của nhóm để trả lời
          </span>
        </span>
      </button>
    </div>
  );
};

export default AiMentionSuggestion;
