import { Download } from "lucide-react";
import type { Attachment } from "@/types/chat";
import FileTypeIcon from "./FileTypeIcon";
import { formatFileSize, getFileExtension } from "@/lib/attachment";

// Nội dung bubble của tin nhắn tài liệu: icon + tên file + dung lượng.
// Bấm vào sẽ mở file ở tab mới (PDF, TXT xem được ngay; Word, Excel, ZIP... sẽ tải về)
const FileMessageContent = ({ attachment }: { attachment: Attachment }) => {
  const name = attachment.name || "Tệp đính kèm";
  const ext = getFileExtension(name).replace(".", "").toUpperCase() || "FILE";

  return (
    <a
      href={attachment.url}
      target="_blank"
      rel="noopener noreferrer"
      title={`Mở ${name}`}
      // hàng tin nhắn hẹp hơn 22rem (352px) thì thẻ file nhỏ lại một chút
      // (@[22rem]: là container query, đo hàng tin nhắn chứ không đo cả màn hình)
      className="flex items-center gap-3 min-w-36 @[22rem]:min-w-48 max-w-64 hover:opacity-90 transition-opacity"
    >
      <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-background/30">
        <FileTypeIcon fileName={name} className="size-5" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium">{name}</span>
        <span className="text-xs opacity-75">
          {ext} · {formatFileSize(attachment.size)}
        </span>
      </div>
      <Download className="size-4 shrink-0 opacity-75" />
    </a>
  );
};

export default FileMessageContent;
