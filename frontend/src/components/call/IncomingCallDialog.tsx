import { Phone, PhoneOff, Video } from "lucide-react";
import { useCallStore } from "@/stores/useCallStore";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../ui/dialog";
import { Button } from "../ui/button";
import UserAvatar from "../chat/UserAvatar";

// Popup cuộc gọi đến: hiện ở mọi màn hình khi có người gọi
const IncomingCallDialog = () => {
  const { status, peer, callType, acceptCall, rejectCall } = useCallStore();

  const open = status === "incoming";
  const isVideo = callType === "video";

  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        // đóng popup (Esc, click ra ngoài) = từ chối
        if (!isOpen) rejectCall();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="sm:max-w-sm flex flex-col items-center gap-6 py-8"
      >
        <UserAvatar
          type="profile"
          name={peer?.displayName ?? "Moji"}
          avatarUrl={peer?.avatarUrl ?? undefined}
          className="animate-pulse"
        />

        <div className="text-center space-y-1">
          <DialogTitle className="text-xl">{peer?.displayName}</DialogTitle>
          <DialogDescription className="flex items-center justify-center gap-1.5">
            {isVideo ? (
              <Video className="size-4" />
            ) : (
              <Phone className="size-4" />
            )}
            {isVideo ? "Cuộc gọi video đến..." : "Cuộc gọi thoại đến..."}
          </DialogDescription>
        </div>

        <div className="flex items-center gap-10">
          <div className="flex flex-col items-center gap-2">
            <Button
              size="icon-lg"
              className="rounded-full size-14 bg-destructive hover:bg-destructive/90 text-white"
              onClick={rejectCall}
            >
              <PhoneOff className="size-6" />
            </Button>
            <span className="text-xs text-muted-foreground">Từ chối</span>
          </div>

          <div className="flex flex-col items-center gap-2">
            <Button
              size="icon-lg"
              className="rounded-full size-14 bg-green-500 hover:bg-green-600 text-white"
              onClick={acceptCall}
            >
              {isVideo ? (
                <Video className="size-6" />
              ) : (
                <Phone className="size-6" />
              )}
            </Button>
            <span className="text-xs text-muted-foreground">Nhận</span>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default IncomingCallDialog;
