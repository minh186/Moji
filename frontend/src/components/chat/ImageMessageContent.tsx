import { ImageOff } from "lucide-react";
import { useMediaUrl } from "@/hooks/useMediaUrl";
import { getMediaBox } from "@/lib/attachment";
import { cn } from "@/lib/utils";
import type { Attachment } from "@/types/chat";

interface ImageMessageContentProps {
  attachment: Attachment;
  withText: boolean; // ảnh có kèm chữ thì chừa khoảng cách phía dưới
  onOpen: () => void; // bấm vào ảnh → xem phóng to
}

// Nội dung bubble của tin nhắn ảnh
const ImageMessageContent = ({
  attachment,
  withText,
  onOpen,
}: ImageMessageContentProps) => {
  const { ref, url, failed, retry } = useMediaUrl<HTMLDivElement>(attachment);
  const shape = withText ? "rounded-md mb-2" : "rounded-[inherit]";

  // Ảnh không mã hóa: đưa thẳng link cho trình duyệt
  if (!attachment.key) {
    return (
      <img
        src={url ?? undefined}
        alt="Ảnh tin nhắn"
        className={cn(
          "block max-w-full cursor-pointer object-contain hover:opacity-90 transition-opacity",
          shape,
        )}
        style={{ maxWidth: 280, maxHeight: 320 }}
        onClick={onOpen}
        loading="lazy"
      />
    );
  }

  // Ảnh đã mã hóa: khung có sẵn kích thước, giải mã xong thì hiện ảnh vào
  return (
    <div
      ref={ref}
      className={cn("max-w-full overflow-hidden bg-muted", shape)}
      style={getMediaBox(attachment)}
    >
      {url ? (
        <img
          src={url}
          alt="Ảnh tin nhắn"
          className="size-full cursor-pointer object-contain hover:opacity-90 transition-opacity"
          onClick={onOpen}
        />
      ) : failed ? (
        <button
          type="button"
          onClick={retry}
          className="flex size-full flex-col items-center justify-center gap-1 p-2 text-xs text-muted-foreground"
        >
          <ImageOff className="size-5" />
          Không mở được ảnh. Bấm để thử lại
        </button>
      ) : (
        <div className="size-full animate-pulse bg-muted-foreground/20" />
      )}
    </div>
  );
};

export default ImageMessageContent;
