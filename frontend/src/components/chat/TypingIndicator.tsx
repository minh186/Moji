import type { Participant } from "@/types/chat";
import { getTypingNames } from "@/lib/conversation";
import { Card } from "../ui/card";
import UserAvatar from "./UserAvatar";

interface TypingIndicatorProps {
  typers: Participant[]; // những người đang gõ trong đoạn chat đang mở
}

// "Đang nhập...": hiện ở cuối khung chat, trông giống 1 tin nhắn của người kia:
// avatar + bong bóng có 3 chấm nhảy + dòng chữ "Huy đang nhập..."
const TypingIndicator = ({ typers }: TypingIndicatorProps) => {
  const first = typers[0];

  return (
    <div className="mt-1 flex items-end gap-2 animate-in fade-in-0">
      {/* avatar người đang gõ (cùng cột với avatar của các tin nhắn) */}
      <div className="w-8 shrink-0">
        <UserAvatar
          type="chat"
          name={first.displayName}
          avatarUrl={first.avatarUrl ?? undefined}
        />
      </div>

      {/* bong bóng 3 chấm (kiểu chấm nằm trong index.css: .typing-dot) */}
      <Card
        className="chat-bubble-received flex-row items-center gap-1 px-3 py-3"
        aria-hidden
      >
        <span className="typing-dot" />
        <span className="typing-dot" />
        <span className="typing-dot" />
      </Card>

      <span className="pb-1 text-xs text-muted-foreground">
        {getTypingNames(typers)} đang nhập...
      </span>
    </div>
  );
};

export default TypingIndicator;
