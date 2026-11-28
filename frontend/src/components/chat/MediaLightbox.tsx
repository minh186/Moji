import { X } from "lucide-react";

interface MediaLightboxProps {
  src: string;
  type?: "image" | "video";
  poster?: string | null; // ảnh bìa (chỉ dùng cho video)
  onClose: () => void;
}

// Xem ảnh / video phóng to toàn màn hình. Bấm ra ngoài hoặc nút X để đóng
const MediaLightbox = ({
  src,
  type = "image",
  poster,
  onClose,
}: MediaLightboxProps) => (
  <div
    className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-sm"
    onClick={onClose}
  >
    <button
      type="button"
      className="absolute top-4 right-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20"
      onClick={onClose}
      aria-label="Đóng"
    >
      <X className="size-5" />
    </button>

    {type === "video" ? (
      <video
        src={src}
        poster={poster ?? undefined}
        controls
        autoPlay
        className="max-w-[90vw] max-h-[90vh] rounded-lg shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      />
    ) : (
      <img
        src={src}
        alt="Ảnh phóng to"
        className="max-w-[90vw] max-h-[90vh] object-contain rounded-lg shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      />
    )}
  </div>
);

export default MediaLightbox;
