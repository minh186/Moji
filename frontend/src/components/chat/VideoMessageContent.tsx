import { cn } from "@/lib/utils";
import type { Attachment } from "@/types/chat";

interface VideoMessageContentProps {
  attachment: Attachment;
  withText: boolean; // video có kèm chữ thì chừa khoảng cách phía dưới
}

// Nội dung bubble của tin nhắn video: dùng trình phát video có sẵn của trình duyệt
const VideoMessageContent = ({
  attachment,
  withText,
}: VideoMessageContentProps) => (
  <video
    src={attachment.url}
    poster={attachment.thumbnailUrl ?? undefined} // ảnh bìa hiện trước khi bấm play
    controls
    playsInline // iPhone: phát ngay trong khung chat, không tự bật toàn màn hình
    preload="metadata" // chỉ tải thông tin video, bấm play mới tải cả video
    className={cn(
      "block max-w-full bg-black",
      withText ? "rounded-md mb-2" : "rounded-[inherit]",
    )}
    style={{ maxWidth: 280, maxHeight: 320 }}
  />
);

export default VideoMessageContent;
