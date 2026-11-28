import { Phone, Video } from "lucide-react";
import { Button } from "../ui/button";
import { useCallStore } from "@/stores/useCallStore";
import type { CallPeer } from "@/types/call";

interface CallButtonsProps {
  conversationId: string;
  peer: CallPeer;
  isOnline: boolean;
}

// Nút gọi thoại / gọi video trên header của cuộc trò chuyện direct
const CallButtons = ({ conversationId, peer, isOnline }: CallButtonsProps) => {
  const { status, startCall } = useCallStore();

  const disabled = !isOnline || status !== "idle";
  const title = !isOnline ? `${peer.displayName} đang offline` : undefined;

  return (
    <div className="flex items-center gap-1 ml-auto shrink-0">
      <Button
        variant="ghost"
        size="icon"
        className="text-primary"
        disabled={disabled}
        title={title ?? "Gọi thoại"}
        onClick={() => startCall(conversationId, peer, "audio")}
      >
        <Phone className="size-5" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="text-primary"
        disabled={disabled}
        title={title ?? "Gọi video"}
        onClick={() => startCall(conversationId, peer, "video")}
      >
        <Video className="size-5" />
      </Button>
    </div>
  );
};

export default CallButtons;
