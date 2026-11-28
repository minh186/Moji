import { useEffect, useState } from "react";
import { Pin, PinOff } from "lucide-react";
import { toast } from "sonner";
import { formatMessageTime, getErrorMessage } from "@/lib/utils";
import { getMessageSummary } from "@/lib/message";
import { findSender, getParticipantName } from "@/lib/conversation";
import type { Conversation, Message, Participant } from "@/types/chat";
import { useChatStore } from "@/stores/useChatStore";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import UserAvatar from "../chat/UserAvatar";

interface PinnedMessagesBarProps {
  convo: Conversation;
  aiBot?: Participant | null;
}

// ─── Thanh tin nhắn đã ghim, nằm ngay dưới tên đoạn chat ──────────────────────
// Hiện tin ghim gần nhất, bấm vào → nhảy tới tin đó.
// "Xem tất cả" → hộp thoại liệt kê mọi tin đã ghim (xem / bỏ ghim từng tin).
// Chưa ghim tin nào thì không hiện gì
const PinnedMessagesBar = ({ convo, aiBot }: PinnedMessagesBarProps) => {
  const {
    pinnedMessages,
    fetchPinnedMessages,
    jumpToMessage,
    togglePinMessage,
  } = useChatStore();
  const [listOpen, setListOpen] = useState(false);

  // mở đoạn chat → tải danh sách tin ghim (về sau socket "message-updated" tự cập nhật)
  useEffect(() => {
    fetchPinnedMessages(convo._id);
  }, [convo._id, fetchPinnedMessages]);

  const pinned = pinnedMessages[convo._id] ?? [];
  if (pinned.length === 0) return null;

  const latest = pinned[0];

  const senderName = (message: Message) =>
    message.isOwn
      ? "Bạn"
      : getParticipantName(findSender(convo, message.senderId, aiBot));

  const goTo = async (message: Message) => {
    setListOpen(false);
    try {
      await jumpToMessage(convo._id, message._id);
    } catch {
      toast.error("Không mở được tin nhắn này");
    }
  };

  const unpin = async (message: Message) => {
    try {
      await togglePinMessage(message);
    } catch (error) {
      toast.error(getErrorMessage(error, "Không bỏ ghim được tin nhắn"));
    }
  };

  return (
    <>
      <div className="flex items-center gap-2 border-b border-border bg-background px-4 py-1.5">
        <button
          type="button"
          onClick={() => goTo(latest)}
          title="Xem tin nhắn đã ghim"
          className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1 py-1 text-left hover:bg-muted/60 cursor-pointer"
        >
          <Pin className="size-4 shrink-0 text-primary" />
          <span className="min-w-0 truncate text-sm">
            <span className="font-medium">{senderName(latest)}:</span>{" "}
            <span className="text-muted-foreground">
              {getMessageSummary(latest)}
            </span>
          </span>
        </button>
        <Button
          variant="ghost"
          size="sm"
          className="shrink-0 text-primary"
          onClick={() => setListOpen(true)}
        >
          {pinned.length > 1 ? `Xem tất cả (${pinned.length})` : "Xem tất cả"}
        </Button>
      </div>

      <Dialog open={listOpen} onOpenChange={setListOpen}>
        <DialogContent className="sm:max-w-[440px] border-none">
          <DialogHeader>
            <DialogTitle>Tin nhắn đã ghim</DialogTitle>
            <DialogDescription>
              Bấm vào 1 tin để xem tin đó trong đoạn chat.
            </DialogDescription>
          </DialogHeader>

          <div className="-mx-2 max-h-[60vh] space-y-1 overflow-y-auto beautiful-scrollbar">
            {pinned.map((message) => {
              const person = findSender(convo, message.senderId, aiBot);
              return (
                <div
                  key={message._id}
                  className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-muted/60"
                >
                  <button
                    type="button"
                    onClick={() => goTo(message)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
                  >
                    <UserAvatar
                      type="chat"
                      name={person?.displayName ?? senderName(message)}
                      avatarUrl={person?.avatarUrl ?? undefined}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline gap-2">
                        <span className="truncate text-sm font-medium">
                          {senderName(message)}
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {formatMessageTime(new Date(message.createdAt))}
                        </span>
                      </span>
                      <span className="line-clamp-2 break-words text-sm text-muted-foreground">
                        {getMessageSummary(message)}
                      </span>
                    </span>
                  </button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 shrink-0"
                    title="Bỏ ghim"
                    aria-label="Bỏ ghim"
                    onClick={() => unpin(message)}
                  >
                    <PinOff className="size-4" />
                  </Button>
                </div>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default PinnedMessagesBar;
