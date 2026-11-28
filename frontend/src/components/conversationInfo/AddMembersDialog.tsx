import { useEffect, useState } from "react";
import { UserPlus } from "lucide-react";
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
import IniviteSuggestionList from "../newGroupChat/InviteSuggestionList";
import SelectedUsersList from "../newGroupChat/SelectedUsersList";
import { useFriendStore } from "@/stores/useFriendStore";
import { useChatStore } from "@/stores/useChatStore";
import { getErrorMessage } from "@/lib/utils";
import type { Conversation } from "@/types/chat";
import type { Friend } from "@/types/user";

interface AddMembersDialogProps {
  convo: Conversation;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

// Thêm bạn bè vào nhóm: dùng lại 2 component của màn hình "Tạo nhóm"
// (danh sách gợi ý + danh sách người đã chọn)
const AddMembersDialog = ({
  convo,
  open,
  onOpenChange,
}: AddMembersDialogProps) => {
  const { friends, getFriends } = useFriendStore();
  const { addMembers } = useChatStore();

  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Friend[]>([]);
  const [saving, setSaving] = useState(false);

  // mở hộp thoại thì tải danh sách bạn bè mới nhất
  useEffect(() => {
    getFriends();
  }, [getFriends]);

  // chỉ gợi ý bạn bè CHƯA ở trong nhóm và chưa được chọn, lọc theo ô tìm kiếm
  const memberIds = new Set(convo.participants.map((p) => p._id));
  const suggestions = friends.filter(
    (f) =>
      !memberIds.has(f._id) &&
      !selected.some((u) => u._id === f._id) &&
      f.displayName.toLowerCase().includes(search.trim().toLowerCase()),
  );

  const handleSubmit = async () => {
    if (selected.length === 0) {
      toast.warning("Hãy chọn ít nhất 1 người");
      return;
    }

    setSaving(true);
    try {
      await addMembers(
        convo._id,
        selected.map((u) => u._id),
      );
      onOpenChange(false);
    } catch (error) {
      toast.error(
        getErrorMessage(error, "Không thêm được thành viên. Hãy thử lại!"),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[425px] border-none">
        <DialogHeader>
          <DialogTitle>Thêm người</DialogTitle>
        </DialogHeader>

        <div className="space-y-2">
          <Input
            autoFocus
            placeholder="Tìm bạn bè theo tên..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

          {suggestions.length > 0 ? (
            <IniviteSuggestionList
              filteredFriends={suggestions}
              onSelect={(friend) => {
                setSelected([...selected, friend]);
                setSearch("");
              }}
            />
          ) : (
            <p className="py-4 text-center text-sm text-muted-foreground">
              Không còn bạn bè nào để thêm
            </p>
          )}

          <SelectedUsersList
            invitedUsers={selected}
            onRemove={(friend) =>
              setSelected(selected.filter((u) => u._id !== friend._id))
            }
          />
        </div>

        <DialogFooter>
          <Button
            onClick={handleSubmit}
            disabled={saving || selected.length === 0}
            className="flex-1 bg-gradient-chat text-white hover:opacity-90"
          >
            <UserPlus className="size-4 mr-2" />
            {saving ? "Đang thêm..." : `Thêm (${selected.length})`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default AddMembersDialog;
