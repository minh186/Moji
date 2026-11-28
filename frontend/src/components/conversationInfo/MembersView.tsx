import { useState } from "react";
import { Crown, UserMinus, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import UserAvatar from "../chat/UserAvatar";
import StatusBadge from "../chat/StatusBadge";
import ConfirmDialog from "./ConfirmDialog";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useSocketStore } from "@/stores/useSocketStore";
import { getParticipantName, isGroupCreator } from "@/lib/conversation";
import { getErrorMessage } from "@/lib/utils";
import type { Conversation, Participant } from "@/types/chat";

interface MembersViewProps {
  convo: Conversation;
  onAddClick: () => void;
}

// Danh sách thành viên nhóm. Người tạo nhóm thấy thêm nút xoá ở từng người
const MembersView = ({ convo, onAddClick }: MembersViewProps) => {
  const { user } = useAuthStore();
  const { removeMember } = useChatStore();
  const { onlineUsers } = useSocketStore();

  // người đang chờ xác nhận xoá (null = không mở hộp thoại)
  const [removing, setRemoving] = useState<Participant | null>(null);

  const iAmCreator = isGroupCreator(convo, user?._id);
  const creatorId = convo.group?.createdBy?.toString();

  const handleRemove = async () => {
    if (!removing) return;
    try {
      await removeMember(convo._id, removing._id);
      toast.success(`Đã xoá ${getParticipantName(removing)} khỏi nhóm`);
    } catch (error) {
      toast.error(
        getErrorMessage(error, "Không xoá được thành viên. Hãy thử lại!"),
      );
      throw error; // giữ hộp thoại xác nhận mở
    }
  };

  return (
    <div className="space-y-1">
      <Button
        variant="ghost"
        className="w-full justify-start gap-3 px-2"
        onClick={onAddClick}
      >
        <span className="flex size-8 items-center justify-center rounded-full bg-muted">
          <UserPlus className="size-4" />
        </span>
        Thêm người
      </Button>

      {convo.participants.map((p) => {
        const isMe = p._id === user?._id;
        const isCreator = p._id === creatorId;

        return (
          <div
            key={p._id}
            className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-muted/50"
          >
            <div className="relative">
              <UserAvatar
                type="chat"
                name={p.displayName}
                avatarUrl={p.avatarUrl ?? undefined}
              />
              <StatusBadge
                status={onlineUsers.includes(p._id) ? "online" : "offline"}
              />
            </div>

            <div className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm font-medium">
                {getParticipantName(p)}
                {isMe && " (Bạn)"}
              </span>
              <span className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                {isCreator ? (
                  <>
                    <Crown className="size-3 text-amber-500" /> Trưởng nhóm
                  </>
                ) : p.nickname ? (
                  p.displayName
                ) : (
                  "Thành viên"
                )}
              </span>
            </div>

            {/* chỉ người tạo nhóm mới thấy nút xoá (và không tự xoá mình) */}
            {iAmCreator && !isMe && (
              <Button
                size="icon-sm"
                variant="ghost"
                title="Xoá khỏi nhóm"
                className="text-destructive hover:text-destructive"
                onClick={() => setRemoving(p)}
              >
                <UserMinus className="size-4" />
              </Button>
            )}
          </div>
        );
      })}

      <ConfirmDialog
        open={!!removing}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="Xoá khỏi nhóm?"
        description={`${getParticipantName(removing)} sẽ không xem được tin nhắn mới và không nhắn được vào nhóm nữa.`}
        confirmLabel="Xoá khỏi nhóm"
        onConfirm={handleRemove}
      />
    </div>
  );
};

export default MembersView;
