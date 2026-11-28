import type { FriendRelation, UserSuggestion } from "@/types/user";
import UserAvatar from "../chat/UserAvatar";
import { cn } from "@/lib/utils";

interface UsernameSuggestionListProps {
  suggestions: UserSuggestion[];
  onSelect: (user: UserSuggestion) => void;
}

// Nhãn hiển thị bên phải cho từng loại quan hệ
const relationLabel: Record<FriendRelation, string | null> = {
  none: null,
  friend: "Đã là bạn",
  sent: "Đã gửi lời mời",
  received: "Đã mời bạn",
};

const UsernameSuggestionList = ({
  suggestions,
  onSelect,
}: UsernameSuggestionListProps) => {
  if (suggestions.length === 0) {
    return null;
  }

  return (
    <div className="border rounded-lg mt-2 max-h-[220px] overflow-y-auto divide-y">
      {suggestions.map((user) => {
        // chỉ cho chọn người chưa có quan hệ gì
        const canSelect = user.relation === "none";
        const label = relationLabel[user.relation];

        return (
          <button
            type="button"
            key={user._id}
            disabled={!canSelect}
            onClick={() => onSelect(user)}
            className={cn(
              "w-full flex items-center gap-3 p-2 text-left transition",
              canSelect
                ? "cursor-pointer hover:bg-muted"
                : "cursor-not-allowed opacity-60",
            )}
          >
            <UserAvatar
              type="chat"
              name={user.displayName}
              avatarUrl={user.avatarUrl}
            />

            <div className="flex-1 min-w-0">
              <p className="font-medium truncate">{user.displayName}</p>
              <p className="text-xs text-muted-foreground truncate">
                @{user.username}
              </p>
            </div>

            {label && (
              <span className="text-xs text-muted-foreground shrink-0">
                {label}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};

export default UsernameSuggestionList;
