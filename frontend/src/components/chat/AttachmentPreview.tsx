import { Loader2, Play, X } from "lucide-react";
import { Button } from "../ui/button";
import FileTypeIcon from "./FileTypeIcon";
import { formatFileSize, type PickedFileKind } from "@/lib/attachment";
import { cn } from "@/lib/utils";

interface AttachmentPreviewProps {
  file: File;
  kind: PickedFileKind;
  previewUrl: string | null; // link tạm để xem trước ảnh/video ngay trên máy
  onRemove: () => void;
  disabled?: boolean; // đang gửi: ẩn nút bỏ file
  progress?: number | null; // % đã tải lên, chỉ có ở file đang được gửi
}

// Xem trước 1 file đã chọn từ nút 📎 (hiện phía trên ô nhập, trước khi gửi)
const AttachmentPreview = ({
  file,
  kind,
  previewUrl,
  onRemove,
  disabled,
  progress = null,
}: AttachmentPreviewProps) => {
  const isSending = progress !== null;

  return (
    <div
      className={cn(
        "relative shrink-0 self-start",
        // Các file đang chờ tới lượt gửi thì làm mờ đi
        disabled && !isSending && "opacity-60",
      )}
    >
      {/* Ảnh */}
      {kind === "image" && previewUrl && (
        <img
          src={previewUrl}
          alt="Ảnh xem trước"
          className="w-24 h-24 object-cover rounded-lg border border-border shadow-sm"
        />
      )}

      {/* Video: hiện khung hình đầu + icon play */}
      {kind === "video" && previewUrl && (
        <div className="relative w-24 h-24">
          <video
            src={previewUrl}
            muted
            playsInline
            preload="metadata"
            className="w-24 h-24 object-cover rounded-lg border border-border shadow-sm bg-black"
          />
          <Play className="absolute inset-0 m-auto size-6 text-white drop-shadow" />
        </div>
      )}

      {/* Tài liệu: icon + tên file + dung lượng (đang gửi thì hiện tiến độ) */}
      {kind === "file" && (
        <div className="relative flex items-center gap-3 max-w-64 overflow-hidden rounded-lg border border-border bg-muted/50 py-2 pl-3 pr-6 shadow-sm">
          <FileTypeIcon
            fileName={file.name}
            className="size-6 shrink-0 text-primary"
          />
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-sm font-medium" title={file.name}>
              {file.name}
            </span>
            <span className="text-xs text-muted-foreground">
              {!isSending
                ? formatFileSize(file.size)
                : progress < 100
                  ? `Đang gửi ${progress}%`
                  : "Đang xử lý..."}
            </span>
          </div>

          {/* Thanh tiến độ mỏng ở đáy thẻ */}
          {isSending && (
            <div
              className="absolute bottom-0 left-0 h-1 bg-primary transition-all"
              style={{ width: `${progress}%` }}
            />
          )}
        </div>
      )}

      {/* Ảnh, video đang gửi: phủ lớp tối và hiện % đã tải lên.
          Tới 100% là server đang xử lý (đẩy lên Cloudinary) nên hiện vòng xoay */}
      {isSending && kind !== "file" && (
        <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/50 text-xs font-semibold text-white">
          {progress < 100 ? (
            `${progress}%`
          ) : (
            <Loader2 className="size-4 animate-spin" />
          )}
        </div>
      )}

      {!disabled && (
        <Button
          variant="destructive"
          size="icon"
          className="absolute -top-2 -right-2 size-5 rounded-full p-0"
          onClick={onRemove}
          title="Bỏ file"
        >
          <X className="size-3" />
        </Button>
      )}
    </div>
  );
};

export default AttachmentPreview;
