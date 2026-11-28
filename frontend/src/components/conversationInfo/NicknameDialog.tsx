import { useState } from "react";
import { Check, Pencil, X } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Button } from "../ui/button";
import UserAvatar from "../chat/UserAvatar";
import { useChatStore } from "@/stores/useChatStore";
import { useAuthStore } from "@/stores/useAuthStore";
import { getErrorMessage } from "@/lib/utils";
import type { Conversation, Participant } from "@/types/chat";

const NICKNAME_MAX_LENGTH = 50; // giống backend

interface NicknameDialogProps {
  convo: Conversation;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

// Danh sách thành viên, mỗi người 1 dòng. Bấm cây bút để sửa biệt danh ngay tại dòng đó
// (giống Messenger). Lưu xong, server báo cho mọi thành viên qua socket.
const NicknameDialog = ({ convo, open, onOpenChange }: NicknameDialogProps) => {
  const { user } = useAuthStore();
  const { updateNickname } = useChatStore();

  const [editingId, setEditingId] = useState<string | null>(null); // đang sửa của ai
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);

  const startEdit = (participant: Participant) => {
    setEditingId(participant._id);
    setValue(participant.nickname ?? "");
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingId) return;

    setSaving(true);
    try {
      await updateNickname(convo._id, editingId, value.trim());
      setEditingId(null);
    } catch (error) {
      toast.error(
        getErrorMessage(error, "Không đặt được biệt danh. Hãy thử lại!"),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[425px] border-none">
        <DialogHeader>
          <DialogTitle>Biệt danh</DialogTitle>
          <DialogDescription>
            Mọi người trong đoạn chat đều thấy biệt danh này.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[360px] overflow-y-auto space-y-1 -mx-2 beautiful-scrollbar">
          {convo.participants.map((p) => {
            const isMe = p._id === user?._id;
            const isEditing = editingId === p._id;

            return (
              <div
                key={p._id}
                className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-muted/50"
              >
                <UserAvatar
                  type="chat"
                  name={p.displayName}
                  avatarUrl={p.avatarUrl ?? undefined}
                />

                {isEditing ? (
                  // form sửa biệt danh ngay tại dòng
                  <form
                    className="flex flex-1 items-center gap-1"
                    onSubmit={handleSave}
                  >
                    <Input
                      autoFocus
                      value={value}
                      maxLength={NICKNAME_MAX_LENGTH}
                      placeholder={p.displayName}
                      onChange={(e) => setValue(e.target.value)}
                      className="h-8"
                    />
                    <Button
                      type="submit"
                      size="icon-sm"
                      variant="ghost"
                      disabled={saving}
                      title="Lưu"
                    >
                      <Check className="size-4 text-primary" />
                    </Button>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      disabled={saving}
                      title="Huỷ"
                      onClick={() => setEditingId(null)}
                    >
                      <X className="size-4" />
                    </Button>
                  </form>
                ) : (
                  <>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm font-medium">
                        {p.nickname || p.displayName}
                        {isMe && " (Bạn)"}
                      </span>
                      <span className="truncate text-xs text-muted-foreground">
                        {p.nickname ? p.displayName : "Đặt biệt danh"}
                      </span>
                    </div>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      title="Sửa biệt danh"
                      onClick={() => startEdit(p)}
                    >
                      <Pencil className="size-4" />
                    </Button>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default NicknameDialog;
