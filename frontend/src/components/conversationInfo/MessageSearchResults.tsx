import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import UserAvatar from "../chat/UserAvatar";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { findAiBot, findSender, getParticipantName } from "@/lib/conversation";
import { getSearchSnippet } from "@/lib/search";
import { formatMessageTime, getErrorMessage } from "@/lib/utils";
import type { Conversation, MessageSearchItem } from "@/types/chat";

interface MessageSearchResultsProps {
  convo: Conversation;
  keyword: string; // từ khoá đã chốt (sau khi ngừng gõ)
  onJump: () => void; // đã nhảy tới tin nhắn → đóng panel để thấy khung chat
}

// Danh sách tin nhắn tìm được cho 1 từ khoá, mới nhất trước, có nút "Xem thêm"
// (cách tải giống SharedAttachmentList). Bấm vào 1 kết quả thì nhảy tới tin đó.
const MessageSearchResults = ({
  convo,
  keyword,
  onJump,
}: MessageSearchResultsProps) => {
  const { user } = useAuthStore();
  const { searchMessages, jumpToMessage, conversations } = useChatStore();
  // tin của Moji AI trong nhóm: AI không phải thành viên nhóm, lấy tên + avatar ở đây
  const aiBot = findAiBot(conversations, user?._id);

  const [items, setItems] = useState<MessageSearchItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null); // kết quả đang mở

  // hiện lần đầu → tìm trang đầu tiên
  useEffect(() => {
    let ignore = false; // đổi từ khoá / đóng panel trước khi có kết quả thì bỏ qua kết quả cũ

    searchMessages(convo._id, keyword, null)
      .then((page) => {
        if (ignore) return;
        setItems(page.items);
        setNextCursor(page.nextCursor);
      })
      .catch(() => !ignore && setError(true))
      .finally(() => !ignore && setLoading(false));

    return () => {
      ignore = true;
    };
  }, [convo._id, keyword, searchMessages]);

  // bấm "Xem thêm" (có cursor) hoặc "Thử lại" (cursor = null là tìm lại từ đầu)
  const handleLoad = async (cursor: string | null) => {
    setLoading(true);
    setError(false);
    try {
      const page = await searchMessages(convo._id, keyword, cursor);
      setItems((prev) => (cursor ? [...prev, ...page.items] : page.items));
      setNextCursor(page.nextCursor);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  // bấm vào 1 kết quả → nhảy tới tin đó trong khung chat (tin cũ chưa tải thì tải trước)
  const handleOpen = async (messageId: string) => {
    setOpeningId(messageId);
    try {
      await jumpToMessage(convo._id, messageId);
      onJump();
    } catch (error) {
      toast.error(
        getErrorMessage(error, "Không mở được tin nhắn này. Hãy thử lại!"),
      );
      setOpeningId(null);
    }
  };

  return (
    <div className="space-y-1">
      {items.length === 0 && !loading && !error && (
        <p className="py-8 text-center text-sm text-muted-foreground">
          Không tìm thấy tin nhắn nào có “{keyword}”
        </p>
      )}

      {items.map((item) => {
        const isOwn = item.senderId === user?._id;
        const sender = findSender(convo, item.senderId, aiBot);
        // tin của mình ghi "Bạn", tin người khác ghi biệt danh (hoặc tên)
        const senderName = isOwn ? "Bạn" : getParticipantName(sender);

        return (
          <button
            key={item._id}
            type="button"
            disabled={!!openingId} // đang mở 1 kết quả thì chưa bấm được kết quả khác
            onClick={() => handleOpen(item._id)}
            className="flex w-full gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-muted disabled:hover:bg-transparent"
          >
            <UserAvatar
              type="chat"
              name={sender?.displayName ?? senderName}
              avatarUrl={sender?.avatarUrl ?? undefined}
            />
            <span className="block min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-2">
                <span className="truncate text-sm font-medium">
                  {senderName}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {openingId === item._id
                    ? "Đang mở..."
                    : formatMessageTime(new Date(item.createdAt))}
                </span>
              </span>
              {/* nội dung tin, phần khớp với từ khoá được tô đậm */}
              <span className="line-clamp-2 text-sm break-words text-muted-foreground">
                {getSearchSnippet(item.content, keyword).map((part, index) =>
                  part.match ? (
                    <mark
                      key={index}
                      className="rounded-sm bg-primary/15 px-0.5 font-medium text-foreground"
                    >
                      {part.text}
                    </mark>
                  ) : (
                    <span key={index}>{part.text}</span>
                  ),
                )}
              </span>
            </span>
          </button>
        );
      })}

      {loading && (
        <p className="py-2 text-center text-sm text-muted-foreground">
          Đang tìm...
        </p>
      )}

      {error && (
        <div className="py-2 text-center text-sm text-muted-foreground">
          Không tìm được.{" "}
          <Button
            variant="link"
            className="h-auto p-0"
            onClick={() => handleLoad(items.length ? nextCursor : null)}
          >
            Thử lại
          </Button>
        </div>
      )}

      {nextCursor && !loading && !error && (
        <Button
          variant="secondary"
          className="w-full"
          onClick={() => handleLoad(nextCursor)}
        >
          Xem thêm
        </Button>
      )}
    </div>
  );
};

export default MessageSearchResults;
