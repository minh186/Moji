import { Phone, PhoneMissed, Video } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatCallDuration } from "@/hooks/useCallDuration";
import type { CallInfo } from "@/types/call";

interface CallMessageContentProps {
  call: CallInfo;
  isOwn: boolean; // mình là người gọi
}

// Nội dung bubble của tin nhắn lịch sử cuộc gọi
const CallMessageContent = ({ call, isOwn }: CallMessageContentProps) => {
  const isVideo = call.callType === "video";
  const label = isVideo ? "Cuộc gọi video" : "Cuộc gọi thoại";
  const isMissed = call.status !== "completed";

  let title = label;
  let detail = "";

  if (call.isGroup) {
    const completed = call.status === "completed";
    const cancelled = call.status === "cancelled";
    title = completed
      ? `${label} nhóm`
      : cancelled
        ? `${label} nhóm đã huỷ`
        : `${label} nhóm nhỡ`;
    detail = completed
      ? `${call.participantCount} người · ${formatCallDuration(call.duration)}`
      : cancelled
        ? ""
        : "Không có ai tham gia";
  } else if (call.status === "completed") {
    detail = formatCallDuration(call.duration);
  } else if (call.status === "rejected") {
    title = isOwn ? `${label} bị từ chối` : `Đã từ chối ${label.toLowerCase()}`;
  } else if (isOwn) {
    title = label;
    detail = call.status === "cancelled" ? "Đã huỷ" : "Không có người trả lời";
  } else {
    title = isVideo ? "Cuộc gọi video nhỡ" : "Cuộc gọi thoại nhỡ";
  }

  const Icon = isMissed && !isOwn ? PhoneMissed : isVideo ? Video : Phone;

  return (
    // hàng tin nhắn hẹp hơn 20rem (320px) thì thẻ cuộc gọi nhỏ lại một chút (container query)
    <div className="flex items-center gap-3 min-w-36 @[20rem]:min-w-40">
      <div
        className={cn(
          "flex size-9 shrink-0 items-center justify-center rounded-full",
          isMissed && !isOwn
            ? "bg-destructive/15 text-destructive"
            : "bg-background/30",
        )}
      >
        <Icon className="size-4" />
      </div>
      <div className="flex flex-col">
        <span className="text-sm font-medium">{title}</span>
        {detail && <span className="text-xs opacity-75">{detail}</span>}
      </div>
    </div>
  );
};

export default CallMessageContent;
