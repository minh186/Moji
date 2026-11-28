import { Mic, MicOff, PhoneOff, Video, VideoOff } from "lucide-react";
import { Button } from "../ui/button";
import { cn } from "@/lib/utils";
import type { CallType } from "@/types/call";

interface CallControlsProps {
  callType: CallType | null;
  isMicOn: boolean;
  isCameraOn: boolean;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onEnd: () => void;
  endLabel?: string; // chữ dưới nút đỏ (vd: "Huỷ", "Rời"); không truyền thì không hiện
}

// Thanh điều khiển trong cuộc gọi: tắt mic, tắt camera, cúp máy
const CallControls = ({
  callType,
  isMicOn,
  isCameraOn,
  onToggleMic,
  onToggleCamera,
  onEnd,
  endLabel,
}: CallControlsProps) => {
  const toggleClass = (isOn: boolean) =>
    cn(
      "rounded-full size-14",
      isOn
        ? "bg-white/15 hover:bg-white/25 text-white"
        : "bg-white hover:bg-white/90 text-black",
    );

  return (
    <div className="flex items-center justify-center gap-6">
      <Button
        size="icon-lg"
        className={toggleClass(isMicOn)}
        title={isMicOn ? "Tắt micro" : "Bật micro"}
        onClick={onToggleMic}
      >
        {isMicOn ? <Mic className="size-6" /> : <MicOff className="size-6" />}
      </Button>

      {callType === "video" && (
        <Button
          size="icon-lg"
          className={toggleClass(isCameraOn)}
          title={isCameraOn ? "Tắt camera" : "Bật camera"}
          onClick={onToggleCamera}
        >
          {isCameraOn ? (
            <Video className="size-6" />
          ) : (
            <VideoOff className="size-6" />
          )}
        </Button>
      )}

      <div className="flex flex-col items-center gap-2">
        <Button
          size="icon-lg"
          className="rounded-full size-14 bg-destructive hover:bg-destructive/90 text-white"
          title={endLabel ?? "Kết thúc"}
          onClick={onEnd}
        >
          <PhoneOff className="size-6" />
        </Button>
        {endLabel && <span className="text-xs text-white/70">{endLabel}</span>}
      </div>
    </div>
  );
};

export default CallControls;
