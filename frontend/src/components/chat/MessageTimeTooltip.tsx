import type { ReactElement } from "react";
import { formatMessageTime } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";

interface MessageTimeTooltipProps {
  createdAt: string; // thời điểm gửi tin nhắn
  side?: "top" | "right" | "bottom" | "left"; // ô giờ hiện ở phía nào của tin nhắn
  children: ReactElement; // phần được di chuột vào: bubble tin nhắn, dòng thông báo...
}

// Di chuột vào tin nhắn thì hiện giờ gửi (giống Messenger)
// - asChild: không tạo thêm thẻ mới, gắn sự kiện di chuột thẳng vào phần tử con
// - delayDuration: giữ chuột 300ms mới hiện, để lướt chuột qua nhiều tin nhắn không bị nháy
const MessageTimeTooltip = ({
  createdAt,
  side = "top",
  children,
}: MessageTimeTooltipProps) => (
  <Tooltip delayDuration={300}>
    <TooltipTrigger asChild>{children}</TooltipTrigger>
    <TooltipContent side={side}>
      {formatMessageTime(new Date(createdAt))}
    </TooltipContent>
  </Tooltip>
);

export default MessageTimeTooltip;
