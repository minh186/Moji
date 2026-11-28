import { useChatStore } from "@/stores/useChatStore";
import { useGroupCallStore } from "@/stores/useGroupCallStore";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../ui/dialog";
import { Button } from "../ui/button";
import GroupChatAvatar from "../chat/GroupChatAvatar";

// Popup mời tham gia cuộc gọi nhóm
const IncomingGroupCallDialog = () => {
  const { invite, joinGroupCall, dismissInvite } = useGroupCallStore();
  const conversation = useChatStore((s) =>
    s.conversations.find((c) => c._id === invite?.conversationId),
  );

  const isVideo = invite?.callType === "video";

  return (
    <Dialog
      open={!!invite}
      onOpenChange={(isOpen) => {
        if (!isOpen) dismissInvite();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="sm:max-w-sm flex flex-col items-center gap-6 py-8"
      >
        {conversation && (
          <GroupChatAvatar
            participants={conversation.participants}
            type="sidebar"
          />
        )}

        <div className="text-center space-y-1">
          <DialogTitle className="text-xl">
            {conversation?.group?.name ?? "Nhóm"}
          </DialogTitle>
          <DialogDescription>
            {invite?.startedBy.displayName} đã bắt đầu cuộc gọi{" "}
            {isVideo ? "video" : "thoại"}
          </DialogDescription>
        </div>

        <div className="flex items-center gap-4">
          <Button variant="outline" onClick={dismissInvite}>
            Bỏ qua
          </Button>
          <Button
            className="bg-green-500 hover:bg-green-600 text-white"
            onClick={() =>
              invite && joinGroupCall(invite.conversationId, invite.callType)
            }
          >
            Tham gia
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default IncomingGroupCallDialog;
