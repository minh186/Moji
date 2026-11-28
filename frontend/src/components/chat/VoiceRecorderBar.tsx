import { Loader2, Send, Trash2 } from "lucide-react";
import { Button } from "../ui/button";
import { cn } from "@/lib/utils";
import { formatCallDuration } from "@/hooks/useCallDuration";
import type { VoiceRecorderStatus } from "@/hooks/useVoiceRecorder";

interface VoiceRecorderBarProps {
  status: VoiceRecorderStatus;
  elapsed: number; // số giây đã ghi
  maxSeconds: number;
  sending: boolean;
  onCancel: () => void;
  onSend: () => void;
}

// Thanh ghi âm thay cho ô nhập chữ khi đang ghi: [huỷ] [● 0:12 / 2:00] [gửi]
const VoiceRecorderBar = ({
  status,
  elapsed,
  maxSeconds,
  sending,
  onCancel,
  onSend,
}: VoiceRecorderBarProps) => {
  const isRecording = status === "recording";
  const percent = Math.min(100, (elapsed / maxSeconds) * 100);

  const label = sending
    ? "Đang gửi..."
    : isRecording
      ? "Đang ghi âm..."
      : "Đã đủ 2 phút, bấm gửi hoặc huỷ";

  return (
    <div className="flex items-center gap-2">
      {/* Nút huỷ */}
      <Button
        variant="ghost"
        size="icon"
        className="shrink-0 text-destructive hover:bg-destructive/10 transition-smooth"
        onClick={onCancel}
        disabled={sending}
        title="Huỷ ghi âm"
      >
        <Trash2 className="size-4" />
      </Button>

      {/* Thời gian ghi + thanh tiến độ chạy dần tới giới hạn */}
      <div className="relative flex h-9 flex-1 items-center gap-2 overflow-hidden rounded-md border border-border/50 bg-muted/50 px-3">
        <div
          className="absolute inset-y-0 left-0 bg-primary/15 transition-[width] duration-200"
          style={{ width: `${percent}%` }}
        />
        <span
          className={cn(
            "relative size-2.5 shrink-0 rounded-full bg-destructive",
            isRecording && "animate-pulse",
          )}
        />
        <span className="relative truncate text-sm text-muted-foreground">
          {label}
        </span>
        <span className="relative ml-auto shrink-0 text-sm font-medium tabular-nums">
          {formatCallDuration(elapsed)} / {formatCallDuration(maxSeconds)}
        </span>
      </div>

      {/* Nút gửi */}
      <Button
        onClick={onSend}
        className="bg-gradient-chat hover:shadow-glow transition-smooth hover:scale-105 shrink-0"
        disabled={sending}
        title="Gửi tin nhắn thoại"
      >
        {sending ? (
          <Loader2 className="size-4 text-white animate-spin" />
        ) : (
          <Send className="size-4 text-white" />
        )}
      </Button>
    </div>
  );
};

export default VoiceRecorderBar;
