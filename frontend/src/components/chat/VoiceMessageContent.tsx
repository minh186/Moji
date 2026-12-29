import { useRef, useState, type MouseEvent } from "react";
import { Loader2, Pause, Play, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { formatCallDuration } from "@/hooks/useCallDuration";
import { useMediaUrl } from "@/hooks/useMediaUrl";
import type { Attachment } from "@/types/chat";

// Tin nhắn thoại đang phát (dùng chung cho mọi bubble):
// bấm phát tin khác thì tin đang phát tự dừng, giống Messenger
let playingAudio: HTMLAudioElement | null = null;

// Nội dung bubble của tin nhắn thoại: [▶] [thanh tiến độ] [thời gian]
const VoiceMessageContent = ({ attachment }: { attachment: Attachment }) => {
  // ghi âm đã mã hóa: phải tải về giải mã xong mới có url để phát
  const { ref, url, failed, retry } = useMediaUrl<HTMLDivElement>(attachment);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(attachment.duration ?? 0);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;

    if (!audio.paused) {
      audio.pause();
      return;
    }

    if (playingAudio && playingAudio !== audio) playingAudio.pause();
    playingAudio = audio;
    audio.play().catch(() => toast.error("Không phát được tin nhắn thoại"));
  };

  // Bấm vào thanh tiến độ để tua tới đoạn đó
  const handleSeek = (e: MouseEvent<HTMLDivElement>) => {
    const audio = audioRef.current;
    if (!audio || !duration) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(
      1,
      Math.max(0, (e.clientX - rect.left) / rect.width),
    );
    audio.currentTime = ratio * duration;
    setCurrentTime(audio.currentTime);
  };

  const progress =
    duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  // Chưa phát: hiện tổng thời lượng. Đang phát: đếm ngược thời gian còn lại
  const shownSeconds = Math.max(0, Math.round(duration - currentTime));

  return (
    // hàng tin nhắn hẹp hơn 22rem (352px) thì thanh ghi âm ngắn lại một chút (container query)
    <div
      ref={ref}
      className="flex items-center gap-3 min-w-36 @[22rem]:min-w-48"
    >
      <audio
        ref={audioRef}
        src={url ?? undefined}
        preload="metadata"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(0);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          // Lấy thời lượng thật của file nếu trình duyệt đọc được
          const realDuration = e.currentTarget.duration;
          if (Number.isFinite(realDuration) && realDuration > 0) {
            setDuration(realDuration);
          }
        }}
      />

      <button
        type="button"
        onClick={failed ? retry : togglePlay}
        disabled={!url && !failed} // đang giải mã
        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-background/30 hover:bg-background/50 transition-colors"
        title={failed ? "Tải lại" : isPlaying ? "Tạm dừng" : "Nghe"}
      >
        {failed ? (
          <RotateCw className="size-4" />
        ) : !url ? (
          <Loader2 className="size-4 animate-spin" />
        ) : isPlaying ? (
          <Pause className="size-4" />
        ) : (
          <Play className="size-4 ml-0.5" />
        )}
      </button>

      {/* Thanh tiến độ: bg-current = dùng màu chữ của bubble (trắng hoặc tối) */}
      <div className="flex-1 cursor-pointer py-2" onClick={handleSeek}>
        <div className="relative h-1.5 rounded-full">
          <div className="absolute inset-0 rounded-full bg-current opacity-25" />
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-current"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      <span className="shrink-0 text-xs tabular-nums opacity-75">
        {formatCallDuration(shownSeconds)}
      </span>
    </div>
  );
};

export default VoiceMessageContent;
