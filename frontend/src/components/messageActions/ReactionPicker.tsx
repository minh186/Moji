import { useState, type ReactElement } from "react";
import { Plus } from "lucide-react";
import Picker from "@emoji-mart/react";
import data from "@emoji-mart/data";
import { toast } from "sonner";
import { cn, getErrorMessage } from "@/lib/utils";
import { QUICK_REACTIONS } from "@/lib/message";
import type { Message } from "@/types/chat";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useThemeStore } from "@/stores/useThemeStore";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";

interface ReactionPickerProps {
  message: Message;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  side?: "top" | "bottom";
  align?: "start" | "center" | "end";
  children: ReactElement; // nút bấm để mở bảng cảm xúc
}

// ─── Bảng chọn cảm xúc: 6 emoji nhanh + nút "+" mở bảng emoji đầy đủ ──────────
// Emoji mình đang thả có nền tô đậm. Bấm lại đúng emoji đó là bỏ cảm xúc
const ReactionPicker = ({
  message,
  open,
  onOpenChange,
  side = "top",
  align = "center",
  children,
}: ReactionPickerProps) => {
  const { user } = useAuthStore();
  const { reactToMessage } = useChatStore();
  const { isDark } = useThemeStore();
  // đang xem bảng emoji đầy đủ (sau khi bấm "+")
  const [showFullPicker, setShowFullPicker] = useState(false);

  const myEmoji = message.reactions?.find((r) => r.userId === user?._id)?.emoji;

  const handleOpenChange = (value: boolean) => {
    if (!value) setShowFullPicker(false); // đóng rồi mở lại thì về 6 emoji nhanh
    onOpenChange(value);
  };

  const pick = async (emoji: string) => {
    handleOpenChange(false);
    try {
      await reactToMessage(message, emoji);
    } catch (error) {
      toast.error(getErrorMessage(error, "Không thả được cảm xúc"));
    }
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        side={side}
        align={align}
        className={cn(
          "w-auto",
          showFullPicker
            ? "border-none bg-transparent p-0 shadow-none ring-0"
            : "rounded-full px-2 py-1.5",
        )}
      >
        {showFullPicker ? (
          <Picker
            theme={isDark ? "dark" : "light"}
            data={data}
            onEmojiSelect={(emoji: { native: string }) => pick(emoji.native)}
            emojiSize={22}
            previewPosition="none"
            autoFocus
          />
        ) : (
          <div className="flex items-center gap-1">
            {QUICK_REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                aria-label={`Thả cảm xúc ${emoji}`}
                aria-pressed={myEmoji === emoji}
                onClick={() => pick(emoji)}
                className={cn(
                  "flex size-9 items-center justify-center rounded-full text-2xl leading-none transition-transform hover:scale-125 cursor-pointer",
                  myEmoji === emoji && "bg-primary/15",
                )}
              >
                {emoji}
              </button>
            ))}
            {/* emoji khác: mở bảng emoji đầy đủ */}
            <button
              type="button"
              title="Emoji khác"
              aria-label="Emoji khác"
              onClick={() => setShowFullPicker(true)}
              className={cn(
                "flex size-9 items-center justify-center rounded-full bg-muted text-muted-foreground hover:bg-muted/70 cursor-pointer",
                // đang thả 1 emoji không nằm trong 6 emoji nhanh → hiện emoji đó ở nút này
                myEmoji &&
                  !QUICK_REACTIONS.includes(myEmoji) &&
                  "bg-primary/15 text-xl",
              )}
            >
              {myEmoji && !QUICK_REACTIONS.includes(myEmoji) ? (
                myEmoji
              ) : (
                <Plus className="size-4" />
              )}
            </button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
};

export default ReactionPicker;
