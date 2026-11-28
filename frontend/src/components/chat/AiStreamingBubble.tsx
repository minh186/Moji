import type { Participant } from "@/types/chat";
import { Card } from "../ui/card";
import UserAvatar from "./UserAvatar";

interface AiStreamingBubbleProps {
  bot?: Participant | null; // tài khoản Moji AI (lấy tên, avatar)
  text: string; // phần câu trả lời đã nhận được tới giờ
  showName?: boolean; // chat nhóm: hiện tên "Moji AI" phía trên, giống các tin nhắn nhóm
}

// Câu trả lời Moji AI đang viết dần: trông như 1 tin nhắn bình thường của AI
// (cùng cách xếp avatar, tên với MessageItem), cuối chữ có con trỏ nhấp nháy.
// Trả lời xong thì được thay bằng tin nhắn thật.
const AiStreamingBubble = ({
  bot,
  text,
  showName = false,
}: AiStreamingBubbleProps) => {
  const name = bot?.displayName ?? "Moji AI";

  return (
    <div className="mt-1 flex gap-2">
      <div className="w-8 shrink-0">
        <UserAvatar
          type="chat"
          name={name}
          avatarUrl={bot?.avatarUrl ?? undefined}
        />
      </div>

      <div className="flex max-w-xs flex-col items-start space-y-1 lg:max-w-md">
        {showName && (
          <span className="px-1 text-xs text-muted-foreground">{name}</span>
        )}
        <Card className="chat-bubble-received p-3">
          <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">
            {text}
            <span
              aria-hidden="true"
              className="ml-0.5 inline-block h-4 w-1.5 translate-y-0.5 animate-pulse rounded-sm bg-primary/70"
            />
          </p>
        </Card>
      </div>
    </div>
  );
};

export default AiStreamingBubble;
