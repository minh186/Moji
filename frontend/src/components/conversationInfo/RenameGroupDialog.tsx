import { useState } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Button } from "../ui/button";
import { useChatStore } from "@/stores/useChatStore";
import { getErrorMessage } from "@/lib/utils";
import type { Conversation } from "@/types/chat";

const GROUP_NAME_MAX_LENGTH = 100; // giống backend

interface RenameGroupDialogProps {
  convo: Conversation;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const RenameGroupDialog = ({
  convo,
  open,
  onOpenChange,
}: RenameGroupDialogProps) => {
  const { renameGroup } = useChatStore();
  const [name, setName] = useState(convo.group?.name ?? "");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;

    setSaving(true);
    try {
      await renameGroup(convo._id, trimmed);
      onOpenChange(false);
    } catch (error) {
      toast.error(
        getErrorMessage(error, "Không đổi được tên nhóm. Hãy thử lại!"),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    // Component cha chỉ render hộp thoại này khi mở, nên mỗi lần mở
    // ô nhập lại được điền sẵn tên nhóm hiện tại (useState ở trên chạy lại)
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[425px] border-none">
        <DialogHeader>
          <DialogTitle>Đổi tên đoạn chat</DialogTitle>
        </DialogHeader>

        <form className="space-y-4" onSubmit={handleSubmit}>
          <Input
            autoFocus
            value={name}
            maxLength={GROUP_NAME_MAX_LENGTH}
            placeholder="Tên nhóm"
            onChange={(e) => setName(e.target.value)}
          />
          <p className="text-xs text-muted-foreground text-right">
            {name.length}/{GROUP_NAME_MAX_LENGTH}
          </p>

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
            >
              Huỷ
            </Button>
            <Button
              type="submit"
              disabled={saving || !name.trim()}
              className="bg-gradient-chat text-white hover:opacity-90"
            >
              {saving ? "Đang lưu..." : "Lưu"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default RenameGroupDialog;
