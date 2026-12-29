import { cn } from "@/lib/utils";
import { getMediaBox } from "@/lib/attachment";
import type { Attachment } from "@/types/chat";
import EncryptedVideo from "./EncryptedVideo";

interface VideoMessageContentProps {
  attachment: Attachment;
  withText: boolean; // video có kèm chữ thì chừa khoảng cách phía dưới
}

// Nội dung bubble của tin nhắn video: dùng trình phát video có sẵn của trình duyệt
const VideoMessageContent = ({
  attachment,
  withText,
}: VideoMessageContentProps) => {
  const shape = withText ? "rounded-md mb-2" : "rounded-[inherit]";

  if (attachment.key) {
    return (
      <EncryptedVideo
        attachment={attachment}
        className={shape}
        style={getMediaBox(attachment)}
      />
    );
  }

  return (
    <video
      src={attachment.url}
      poster={attachment.thumbnailUrl ?? undefined} // ảnh bìa hiện trước khi bấm play
      controls
      playsInline // iPhone: phát ngay trong khung chat, không tự bật toàn màn hình
      preload="metadata" // chỉ tải thông tin video, bấm play mới tải cả video
      className={cn("block max-w-full bg-black", shape)}
      style={{ maxWidth: 280, maxHeight: 320 }}
    />
  );
};

export default VideoMessageContent;
