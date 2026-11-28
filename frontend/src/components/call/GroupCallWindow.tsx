import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useGroupCallStore } from "@/stores/useGroupCallStore";
import CallControls from "./CallControls";
import VideoTile from "./VideoTile";

// Màn hình cuộc gọi nhóm: lưới video của mình và mọi người trong phòng
const GroupCallWindow = () => {
  const {
    status,
    conversationId,
    callType,
    members,
    remoteStreams,
    localStream,
    isMicOn,
    isCameraOn,
    toggleMic,
    toggleCamera,
    leaveGroupCall,
  } = useGroupCallStore();
  const user = useAuthStore((s) => s.user);
  const conversation = useChatStore((s) =>
    s.conversations.find((c) => c._id === conversationId),
  );

  if (status === "idle" || !user) return null;

  const isVideo = callType === "video";
  const others = Object.values(members);
  const total = others.length + 1;

  // số cột của lưới theo số người
  const gridCols =
    total === 1 ? "grid-cols-1" : total <= 4 ? "grid-cols-2" : "grid-cols-3";

  // chưa có ai khác trong phòng → bấm nút đỏ = huỷ cuộc gọi
  const isWaiting = status === "joining" || others.length === 0;

  const statusText =
    status === "joining"
      ? "Đang tham gia..."
      : others.length === 0
        ? "Đang chờ người khác tham gia..."
        : `${total} người`;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-zinc-950 text-white">
      <div className="shrink-0 p-4 text-center">
        <h2 className="text-lg font-semibold">
          {conversation?.group?.name ?? "Cuộc gọi nhóm"}
        </h2>
        <p className="text-sm text-white/70">{statusText}</p>
      </div>

      {/* min-h-0 + auto-rows-[minmax(0,1fr)]: lưới chỉ chiếm phần còn trống, các hàng chia đều chiều cao */}
      <div className={cn("grid flex-1 min-h-0 auto-rows-[minmax(0,1fr)] gap-3 px-4", gridCols)}>
        <VideoTile
          peer={{
            _id: user._id,
            displayName: user.displayName,
            avatarUrl: user.avatarUrl,
          }}
          stream={localStream}
          showVideo={isVideo && isCameraOn}
          isMicOn={isMicOn}
          isLocal
        />

        {/* người kia tắt camera (member.isCameraOn = false) → hiện avatar thay cho khung hình đen */}
        {others.map((member) => (
          <VideoTile
            key={member._id}
            peer={member}
            stream={remoteStreams[member._id] ?? null}
            showVideo={
              isVideo && member.isCameraOn && !!remoteStreams[member._id]
            }
            isMicOn={member.isMicOn}
          />
        ))}
      </div>

      <div className="shrink-0 pb-8 pt-4">
        <CallControls
          callType={callType}
          isMicOn={isMicOn}
          isCameraOn={isCameraOn}
          onToggleMic={toggleMic}
          onToggleCamera={toggleCamera}
          onEnd={leaveGroupCall}
          endLabel={isWaiting ? "Huỷ" : "Rời"}
        />
      </div>
    </div>
  );
};

export default GroupCallWindow;
