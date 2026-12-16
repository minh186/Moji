import { useEffect, useRef } from "react";
import { MicOff } from "lucide-react";
import { cn } from "@/lib/utils";
import UserAvatar from "../chat/UserAvatar";
import RemoteVideo from "./RemoteVideo";
import type { CallPeer } from "@/types/call";

interface VideoTileProps {
  peer: CallPeer;
  stream: MediaStream | null;
  showVideo: boolean; // cuộc gọi video và đã có hình
  isLocal?: boolean; // ô của chính mình
  isMicOn?: boolean; // false → hiện biểu tượng micro bị tắt cạnh tên
}

// 1 ô trong lưới cuộc gọi nhóm: video nếu có, không thì avatar
const VideoTile = ({
  peer,
  stream,
  showVideo,
  isLocal = false,
  isMicOn = true,
}: VideoTileProps) => {
  const videoRef = useRef<HTMLVideoElement>(null);

  // gắn MediaStream vào thẻ video của mình mỗi khi stream thay đổi
  // (ô của người khác thì RemoteVideo tự gắn)
  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = stream;
  }, [stream]);

  return (
    <div className="relative flex min-h-0 size-full items-center justify-center overflow-hidden rounded-xl bg-zinc-800">
      {/* ô của mình: lấp đầy ô + lật như gương
          ô của người khác: hiện đủ hình + nền mờ (cam điện thoại dọc không bị phóng to) */}
      {isLocal ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={cn(
            "absolute inset-0 size-full object-cover -scale-x-100",
            !showVideo && "invisible",
          )}
        />
      ) : (
        <RemoteVideo
          stream={stream}
          className={cn(!showVideo && "invisible")}
        />
      )}

      {!showVideo && (
        <UserAvatar
          type="profile"
          name={peer.displayName}
          avatarUrl={peer.avatarUrl ?? undefined}
        />
      )}

      <span className="absolute left-2 bottom-2 flex items-center gap-1 rounded bg-black/50 px-2 py-0.5 text-xs">
        {!isMicOn && <MicOff className="size-3 text-red-400" />}
        {isLocal ? "Bạn" : peer.displayName}
      </span>

      {!isLocal && !stream && (
        <span className="absolute right-2 top-2 text-xs text-white/70">
          Đang kết nối...
        </span>
      )}
    </div>
  );
};

export default VideoTile;
