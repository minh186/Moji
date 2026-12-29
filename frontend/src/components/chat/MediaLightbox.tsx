import { Loader2, X } from "lucide-react";
import { useMediaUrl } from "@/hooks/useMediaUrl";
import type { Attachment } from "@/types/chat";
import EncryptedVideo from "./EncryptedVideo";

interface MediaLightboxProps {
  attachment: Attachment; // ảnh hoặc video đang xem
  onClose: () => void;
}

const MEDIA_CLASS = "max-w-[90vw] max-h-[90vh] rounded-lg shadow-2xl";

// Video chiếm tối đa 90% màn hình, giữ đúng tỉ lệ (chưa biết kích thước thì coi như 16:9)
const getVideoSize = ({ width, height }: Attachment) => {
  const ratio = width && height ? width / height : 16 / 9;
  return { width: `min(90vw, ${90 * ratio}vh)`, aspectRatio: `${ratio}` };
};

// Xem ảnh / video phóng to toàn màn hình. Bấm ra ngoài hoặc nút X để đóng
const MediaLightbox = ({ attachment, onClose }: MediaLightboxProps) => {
  const isVideo = attachment.type === "video";
  // ảnh đã mã hóa: vừa giải mã để hiện trong khung chat nên có ngay, không phải tải lại
  const { url, failed } = useMediaUrl(
    isVideo ? null : attachment,
    "file",
    false,
  );

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-sm"
      onClick={onClose}
    >
      <button
        type="button"
        className="absolute top-4 right-4 z-10 rounded-full bg-white/10 p-2 text-white hover:bg-white/20"
        onClick={onClose}
        aria-label="Đóng"
      >
        <X className="size-5" />
      </button>

      {/* bấm vào chính ảnh / video thì không đóng */}
      <div className="contents" onClick={(e) => e.stopPropagation()}>
        {isVideo && attachment.key && (
          <EncryptedVideo
            attachment={attachment}
            autoStart
            className={MEDIA_CLASS}
            style={getVideoSize(attachment)}
          />
        )}
        {isVideo && !attachment.key && (
          <video
            src={attachment.url}
            poster={attachment.thumbnailUrl ?? undefined}
            controls
            autoPlay
            className={MEDIA_CLASS}
          />
        )}
        {!isVideo &&
          (url ? (
            <img
              src={url}
              alt="Ảnh phóng to"
              className={`${MEDIA_CLASS} object-contain`}
            />
          ) : failed ? (
            <p className="text-sm text-white">Không mở được ảnh</p>
          ) : (
            <Loader2 className="size-8 animate-spin text-white" />
          ))}
      </div>
    </div>
  );
};

export default MediaLightbox;
