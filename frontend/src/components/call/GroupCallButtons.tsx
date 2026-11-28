import { Phone, Video } from "lucide-react";
import { Button } from "../ui/button";
import { useCallStore } from "@/stores/useCallStore";
import { useGroupCallStore } from "@/stores/useGroupCallStore";

// Nút gọi trên header của cuộc trò chuyện nhóm
const GroupCallButtons = ({ conversationId }: { conversationId: string }) => {
  const { status, ongoingCalls, joinGroupCall } = useGroupCallStore();
  const callStatus = useCallStore((s) => s.status);

  const ongoing = ongoingCalls[conversationId];
  const disabled = status !== "idle" || callStatus !== "idle";

  // nhóm đang có cuộc gọi → nút Tham gia
  if (ongoing) {
    return (
      <Button
        size="sm"
        className="ml-auto shrink-0 bg-green-500 hover:bg-green-600 text-white"
        disabled={disabled}
        onClick={() => joinGroupCall(conversationId, ongoing.callType)}
      >
        {ongoing.callType === "video" ? (
          <Video className="size-4" />
        ) : (
          <Phone className="size-4" />
        )}
        Tham gia ({ongoing.memberCount})
      </Button>
    );
  }

  return (
    <div className="flex items-center gap-1 ml-auto shrink-0">
      <Button
        variant="ghost"
        size="icon"
        className="text-primary"
        disabled={disabled}
        title="Gọi thoại nhóm"
        onClick={() => joinGroupCall(conversationId, "audio")}
      >
        <Phone className="size-5" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="text-primary"
        disabled={disabled}
        title="Gọi video nhóm"
        onClick={() => joinGroupCall(conversationId, "video")}
      >
        <Video className="size-5" />
      </Button>
    </div>
  );
};

export default GroupCallButtons;
