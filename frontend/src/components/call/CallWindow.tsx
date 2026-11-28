import { cn } from "@/lib/utils";
import { useCallStore } from "@/stores/useCallStore";
import { useCallDuration } from "@/hooks/useCallDuration";
import UserAvatar from "../chat/UserAvatar";
import CallControls from "./CallControls";

// callback ref gắn MediaStream vào thẻ <video>/<audio> mỗi khi element hoặc stream thay đổi
const bindStream =
  (stream: MediaStream | null) => (element: HTMLMediaElement | null) => {
    if (element && element.srcObject !== stream) {
      element.srcObject = stream;
    }
  };

// Màn hình cuộc gọi: hiện khi đang gọi đi, đang kết nối hoặc đang nói chuyện
const CallWindow = () => {
  const {
    status,
    callType,
    peer,
    localStream,
    remoteStream,
    isCameraOn,
    startedAt,
    isMicOn,
    toggleMic,
    toggleCamera,
    endCall,
  } = useCallStore();

  const duration = useCallDuration(startedAt);

  const visible =
    status === "outgoing" || status === "connecting" || status === "in-call";

  if (!visible) return null;

  const isVideo = callType === "video";
  const showRemoteVideo = isVideo && status === "in-call" && !!remoteStream;

  const statusText =
    status === "outgoing"
      ? "Đang gọi..."
      : status === "connecting"
        ? "Đang kết nối..."
        : duration;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-zinc-950 text-white">
      {/* video của người bên kia (full màn hình) */}
      {isVideo ? (
        <video
          ref={bindStream(remoteStream)}
          autoPlay
          playsInline
          className={cn(
            "absolute inset-0 size-full object-cover",
            !showRemoteVideo && "hidden",
          )}
        />
      ) : (
        <audio ref={bindStream(remoteStream)} autoPlay />
      )}

      {/* thông tin người bên kia (ẩn bớt khi đang xem video) */}
      <div
        className={cn(
          "relative z-10 flex flex-col items-center gap-3",
          showRemoteVideo ? "pt-6" : "flex-1 justify-center",
        )}
      >
        {!showRemoteVideo && (
          <UserAvatar
            type="profile"
            name={peer?.displayName ?? "Moji"}
            avatarUrl={peer?.avatarUrl ?? undefined}
            className={cn(status !== "in-call" && "animate-pulse")}
          />
        )}
        <h2 className="text-2xl font-semibold drop-shadow">
          {peer?.displayName}
        </h2>
        <p className="text-sm text-white/70 drop-shadow">{statusText}</p>
      </div>

      {showRemoteVideo && <div className="flex-1" />}

      {/* video của mình (góc phải) */}
      {isVideo && localStream && (
        <video
          ref={bindStream(localStream)}
          autoPlay
          playsInline
          muted
          className={cn(
            "absolute z-20 right-4 bottom-28 w-32 sm:w-48 aspect-[3/4] sm:aspect-video object-cover rounded-xl border border-white/20 shadow-lg -scale-x-100",
            !isCameraOn && "invisible",
          )}
        />
      )}

      {/* thanh điều khiển */}
      <div className="relative z-10 pb-8 pt-4">
        <CallControls
          callType={callType}
          isMicOn={isMicOn}
          isCameraOn={isCameraOn}
          onToggleMic={toggleMic}
          onToggleCamera={toggleCamera}
          onEnd={endCall}
        />
      </div>
    </div>
  );
};

export default CallWindow;
