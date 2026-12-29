import { useMediaUrl } from "@/hooks/useMediaUrl";
import type { FileRole } from "@/lib/e2eeFile";
import { cn } from "@/lib/utils";
import type { Attachment } from "@/types/chat";

interface MediaThumbProps {
  attachment: Attachment;
  role?: FileRole; // "thumbnail" = ảnh bìa của video
  alt?: string;
  className?: string; // kích thước, bo góc của ô ảnh
}

// Ảnh nhỏ trong trích dẫn, thanh "Đang trả lời", mục "File phương tiện".
// Ảnh đã mã hóa thì tự tải về giải mã, trong lúc chờ hiện 1 ô màu xám
const MediaThumb = ({
  attachment,
  role = "file",
  alt = "",
  className,
}: MediaThumbProps) => {
  const { ref, url } = useMediaUrl<HTMLSpanElement>(attachment, role);

  return (
    <span ref={ref} className={cn("block overflow-hidden bg-muted", className)}>
      {url && (
        <img
          src={url}
          alt={alt}
          loading="lazy"
          className="size-full object-cover"
        />
      )}
    </span>
  );
};

export default MediaThumb;
