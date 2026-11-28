import { useState } from "react";
import {
  MoreVertical,
  Pin,
  PinOff,
  Reply,
  SmilePlus,
  Undo2,
} from "lucide-react";
import { toast } from "sonner";
import { cn, getErrorMessage } from "@/lib/utils";
import type { Message } from "@/types/chat";
import { useChatStore } from "@/stores/useChatStore";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import ReactionPicker from "./ReactionPicker";
import ConfirmDialog from "../conversationInfo/ConfirmDialog";

interface MessageActionsProps {
  message: Message;
  // có popup đang mở (bảng cảm xúc / menu 3 chấm / hộp thoại thu hồi) không:
  // đang mở thì MessageItem giữ thanh nút hiện, kể cả khi chuột đã rời khỏi tin nhắn
  onOpenChange: (open: boolean) => void;
}

// Kiểu chung của 3 nút tròn nhỏ cạnh tin nhắn
const actionButtonClass =
  "flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer data-[state=open]:bg-muted data-[state=open]:text-foreground";

// ─── Thanh 3 nút hiện ra khi di chuột vào tin nhắn (giống Messenger) ──────────
// [☺ cảm xúc] [↩ trả lời] [⋮ thu hồi / ghim]
// Tin của mình: thanh nằm bên TRÁI bubble và xếp ngược lại: [⋮] [↩] [☺]
const MessageActions = ({ message, onOpenChange }: MessageActionsProps) => {
  const { setReplyTarget, recallMessage, togglePinMessage } = useChatStore();

  const [pickerOpen, setPickerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmRecall, setConfirmRecall] = useState(false);

  const isOwn = !!message.isOwn;
  // chỉ thu hồi được tin của mình, và không thu hồi lịch sử cuộc gọi
  const canRecall = isOwn && !message.call;

  // báo cho MessageItem biết còn popup nào đang mở không
  const update = (picker: boolean, menu: boolean, confirm: boolean) =>
    onOpenChange(picker || menu || confirm);

  const handlePickerOpen = (open: boolean) => {
    setPickerOpen(open);
    update(open, menuOpen, confirmRecall);
  };
  const handleMenuOpen = (open: boolean) => {
    setMenuOpen(open);
    update(pickerOpen, open, confirmRecall);
  };
  const handleConfirmOpen = (open: boolean) => {
    setConfirmRecall(open);
    update(pickerOpen, menuOpen, open);
  };

  // bấm ↩ → hiện thanh "Đang trả lời ..." trên ô nhập (MessageInput đọc từ store)
  const handleReply = () =>
    setReplyTarget({ conversationId: message.conversationId, message });

  const handleTogglePin = async () => {
    try {
      await togglePinMessage(message);
    } catch (error) {
      toast.error(
        getErrorMessage(
          error,
          message.pinnedAt
            ? "Không bỏ ghim được tin nhắn"
            : "Không ghim được tin nhắn",
        ),
      );
    }
  };

  const handleRecall = async () => {
    try {
      await recallMessage(message._id);
      toast.success("Đã thu hồi tin nhắn");
    } catch (error) {
      toast.error(getErrorMessage(error, "Không thu hồi được tin nhắn"));
      throw error; // giữ hộp thoại mở để thử lại
    }
  };

  const buttons = [
    <ReactionPicker
      key="react"
      message={message}
      open={pickerOpen}
      onOpenChange={handlePickerOpen}
      side="top"
      align={isOwn ? "end" : "start"}
    >
      <button
        type="button"
        className={actionButtonClass}
        title="Bày tỏ cảm xúc"
        aria-label="Bày tỏ cảm xúc"
      >
        <SmilePlus className="size-4" />
      </button>
    </ReactionPicker>,

    <button
      key="reply"
      type="button"
      className={actionButtonClass}
      title="Trả lời"
      aria-label="Trả lời"
      onClick={handleReply}
    >
      <Reply className="size-4" />
    </button>,

    // modal={false}: menu đóng xong mở được ngay hộp thoại "Thu hồi" mà không bị khoá chuột
    <DropdownMenu
      key="more"
      modal={false}
      open={menuOpen}
      onOpenChange={handleMenuOpen}
    >
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={actionButtonClass}
          title="Xem thêm"
          aria-label="Xem thêm"
        >
          <MoreVertical className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align={isOwn ? "end" : "start"}
        className="w-auto min-w-36"
      >
        {canRecall && (
          <DropdownMenuItem onSelect={() => handleConfirmOpen(true)}>
            <Undo2 />
            Thu hồi
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={handleTogglePin}>
          {message.pinnedAt ? <PinOff /> : <Pin />}
          {message.pinnedAt ? "Bỏ ghim" : "Ghim"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>,
  ];

  return (
    <>
      <div
        className={cn(
          "flex items-center gap-0.5",
          // tin của mình: xếp ngược để nút ☺ nằm sát bubble
          isOwn && "flex-row-reverse",
        )}
      >
        {buttons}
      </div>

      <ConfirmDialog
        open={confirmRecall}
        onOpenChange={handleConfirmOpen}
        title="Thu hồi tin nhắn?"
        description="Tin nhắn sẽ bị thu hồi với mọi người trong đoạn chat. Mọi người sẽ thấy dòng thông báo bạn đã thu hồi một tin nhắn."
        confirmLabel="Thu hồi"
        onConfirm={handleRecall}
      />
    </>
  );
};

export default MessageActions;
