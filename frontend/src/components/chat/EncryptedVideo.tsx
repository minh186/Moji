import { useEffect, useState, type CSSProperties } from "react";
import { Loader2, Play } from "lucide-react";
import { formatCallDuration } from "@/hooks/useCallDuration";
import { useFileDownload } from "@/hooks/useFileDownload";
import { useMediaUrl } from "@/hooks/useMediaUrl";
import { formatFileSize, getSafeFileName } from "@/lib/attachment";
import { cn } from "@/lib/utils";
import type { Attachment } from "@/types/chat";

interface EncryptedVideoProps {
  attachment: Attachment;
  autoStart?: boolean; // tải và phát luôn, không chờ bấm ▶ (lúc xem phóng to)
  className?: string;
  style?: CSSProperties; // kích thước khung video
}

// Video đã mã hóa đầu cuối. Link trên Cloudinary chỉ là bản mã nên thẻ <video> không phát thẳng
// được: hiện ảnh bìa + nút ▶, bấm vào thì tải cả video về, giải mã xong mới phát
const EncryptedVideo = ({
  attachment,
  autoStart = false,
  className,
  style,
}: EncryptedVideoProps) => {
  // File của 1 tin nhắn không bao giờ đổi, nên giữ lại bản đầu tiên. Nếu không, mỗi lần tin được
  // thả cảm xúc (store tạo object mới) là video đang xem lại bị tải từ đầu
  const [file] = useState(attachment);
  const { ref, url: poster } = useMediaUrl<HTMLDivElement>(
    file,
    "thumbnail",
    !autoStart,
  );
  const { percent, download } = useFileDownload(file);

  const [isStarted, setIsStarted] = useState(autoStart); // đã bấm ▶
  const [videoUrl, setVideoUrl] = useState<string | null>(null); // giải mã xong
  const [canPlay, setCanPlay] = useState(true);

  // bấm ▶ → tải về, giải mã, tạo link tạm. Đóng đoạn chat thì bỏ link để giải phóng bộ nhớ
  useEffect(() => {
    if (!isStarted) return;
    let ignore = false; // đóng đoạn chat trước khi tải xong thì bỏ kết quả
    let url: string | null = null;

    download().then((video) => {
      if (ignore) return;
      if (!video) {
        setIsStarted(false); // lỗi (đã báo) → hiện lại nút ▶ để bấm thử lại
        return;
      }
      url = URL.createObjectURL(video);
      setVideoUrl(url);
    });

    return () => {
      ignore = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [isStarted, download]);

  return (
    <div
      ref={ref}
      className={cn("relative max-w-full overflow-hidden bg-black", className)}
      style={style}
    >
      {videoUrl && canPlay ? (
        <video
          src={videoUrl}
          poster={poster ?? undefined}
          controls
          autoPlay
          playsInline // iPhone: phát ngay trong khung chat, không tự bật toàn màn hình
          className="size-full"
          onError={() => setCanPlay(false)}
          onLoadedMetadata={(e) => {
            // trình duyệt chỉ đọc được tiếng, không đọc được hình (định dạng lạ)
            if (e.currentTarget.videoWidth === 0) setCanPlay(false);
          }}
        />
      ) : videoUrl ? (
        <div className="flex size-full flex-col items-center justify-center gap-2 p-3 text-center text-xs text-white">
          Trình duyệt này không phát được định dạng của video.
          <a
            href={videoUrl}
            download={getSafeFileName("video", file.name) ?? "video.mp4"}
            className="font-medium underline"
          >
            Tải video về máy
          </a>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setIsStarted(true)}
          disabled={isStarted}
          aria-label="Phát video"
          className="group/play block size-full"
        >
          {poster && (
            <img src={poster} alt="" className="size-full object-contain" />
          )}
          <span className="absolute inset-0 m-auto flex size-12 items-center justify-center rounded-full bg-black/50 text-xs font-medium text-white group-hover/play:bg-black/70">
            {!isStarted ? (
              <Play className="ml-0.5 size-5 fill-current" />
            ) : percent ? (
              `${percent}%`
            ) : (
              <Loader2 className="size-5 animate-spin" />
            )}
          </span>
          {/* phải tải cả video mới xem được nên ghi rõ dung lượng */}
          <span className="absolute right-1.5 bottom-1.5 rounded bg-black/50 px-1.5 py-0.5 text-xs text-white">
            {!!file.duration && `${formatCallDuration(file.duration)} · `}
            {formatFileSize(file.size)}
          </span>
        </button>
      )}
    </div>
  );
};

export default EncryptedVideo;
