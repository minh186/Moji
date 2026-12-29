import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { Attachment } from "@/types/chat";
import FileTypeIcon from "./FileTypeIcon";
import { useFileDownload } from "@/hooks/useFileDownload";
import {
  formatFileSize,
  getFileExtension,
  getSafeFileName,
  saveFile,
} from "@/lib/attachment";

// Nội dung bubble của tin nhắn tài liệu: icon + tên file + dung lượng
const FileMessageContent = ({ attachment }: { attachment: Attachment }) => {
  const { percent, download } = useFileDownload(attachment);

  const name = attachment.name || "Tệp đính kèm";
  const ext = getFileExtension(name).replace(".", "").toUpperCase() || "FILE";

  // hàng tin nhắn hẹp hơn 22rem (352px) thì thẻ file nhỏ lại một chút
  // (@[22rem]: là container query, đo hàng tin nhắn chứ không đo cả màn hình)
  const className =
    "flex items-center gap-3 min-w-36 @[22rem]:min-w-48 max-w-64 hover:opacity-90 transition-opacity";

  const card = (
    <>
      <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-background/30">
        <FileTypeIcon fileName={name} className="size-5" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium">{name}</span>
        <span className="text-xs opacity-75">
          {percent === null
            ? `${ext} · ${formatFileSize(attachment.size)}`
            : `Đang tải ${percent}%`}
        </span>
      </div>
      {percent === null ? (
        <Download className="size-4 shrink-0 opacity-75" />
      ) : (
        <Loader2 className="size-4 shrink-0 animate-spin opacity-75" />
      )}
    </>
  );

  // File đã mã hóa đầu cuối: link chỉ là bản mã → bấm vào thì tải về, giải mã rồi lưu vào máy
  if (attachment.key) {
    const handleDownload = async () => {
      const safeName = getSafeFileName("file", name);
      if (!safeName) {
        toast.error("Moji không tải loại file này vì có thể gây hại cho máy");
        return;
      }
      const file = await download();
      if (file) saveFile(file, safeName);
    };

    return (
      <button
        type="button"
        onClick={handleDownload}
        disabled={percent !== null} // đang tải thì không bấm thêm được
        title={`Tải ${name}`}
        className={`${className} w-full cursor-pointer text-left`}
      >
        {card}
      </button>
    );
  }

  // File không mã hóa: mở ở tab mới (PDF, TXT xem được ngay; Word, Excel, ZIP... sẽ tải về)
  return (
    <a
      href={attachment.url}
      target="_blank"
      rel="noopener noreferrer"
      title={`Mở ${name}`}
      className={className}
    >
      {card}
    </a>
  );
};

export default FileMessageContent;
