import { useEffect, useState } from "react";
import { useSocketStore } from "@/stores/useSocketStore";
import { cn, formatTimeAgo } from "@/lib/utils";
import type { Participant } from "@/types/chat";

// Bao lâu tính lại 1 lần, để "5 phút trước" tự thành "6 phút trước" mà không cần F5
const REFRESH_MS = 30 * 1000;

interface ActivityTextProps {
  participant?: Participant | null;
  className?: string;
}

// Trạng thái của người kia trong chat 1-1 (dưới tên ở header và ở panel thông tin):
// "Đang hoạt động" nếu đang mở app, không thì "Hoạt động 5 phút trước"
const ActivityText = ({ participant, className }: ActivityTextProps) => {
  const { onlineUsers } = useSocketStore();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const intervalId = setInterval(() => setNow(Date.now()), REFRESH_MS);
    return () => clearInterval(intervalId);
  }, []);

  const getParts = () => {
    // Vừa mở app, chưa nhận được danh sách online (có rồi thì luôn có ít nhất mình trong đó)
    // → chưa biết người kia có online không, để trống chứ không đoán
    if (onlineUsers.length === 0) return ["\u00A0"];
    if (onlineUsers.includes(participant?._id ?? "")) return ["Đang hoạt động"];

    // chưa vào app lần nào từ khi server biết lưu giờ hoạt động
    if (!participant?.lastActiveAt) return ["Không hoạt động"];

    const timeAgo = formatTimeAgo(new Date(participant.lastActiveAt), now);
    return timeAgo ? ["Hoạt động", timeAgo] : ["Vừa hoạt động"];
  };

  return (
    // Khung chỉ cao đúng 1 dòng (1lh). Chỗ hẹp không đủ cho cả câu thì "Hoạt động" và
    // "5 phút trước" tự xuống thành 2 dòng, content-end canh theo dòng dưới
    // → còn thấy "5 phút trước", chỉ mất chữ "Hoạt động"
    <span
      className={cn(
        "flex h-[1lh] flex-wrap content-end gap-x-1 overflow-hidden",
        className,
      )}
    >
      {getParts().map((part) => (
        <span key={part} className="truncate">
          {part}
        </span>
      ))}
    </span>
  );
};

export default ActivityText;
