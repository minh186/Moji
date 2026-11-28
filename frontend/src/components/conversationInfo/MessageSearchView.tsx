import { useEffect, useState } from "react";
import { Search, X } from "lucide-react";
import { Input } from "../ui/input";
import MessageSearchResults from "./MessageSearchResults";
import type { Conversation } from "@/types/chat";

interface MessageSearchViewProps {
  convo: Conversation;
  initialKeyword: string; // từ khoá lần trước (mở lại panel sau khi nhảy tới tin nhắn)
  onJump: (keyword: string) => void; // đã nhảy tới 1 kết quả của từ khoá này
}

// giống giới hạn ở backend (conversationController.searchMessages)
const MIN_LENGTH = 2;
const MAX_LENGTH = 100;
const DEBOUNCE_MS = 400;

// Màn hình "Tìm kiếm trong đoạn chat" trong panel thông tin
const MessageSearchView = ({
  convo,
  initialKeyword,
  onJump,
}: MessageSearchViewProps) => {
  const [keyword, setKeyword] = useState(initialKeyword); // chữ đang gõ trong ô
  const [query, setQuery] = useState(initialKeyword); // từ khoá dùng để tìm (chốt sau khi ngừng gõ)

  // Debounce: mỗi lần gõ thì hẹn giờ 0,4 giây rồi mới chốt từ khoá.
  // Gõ tiếp trước 0,4 giây → cleanup huỷ hẹn giờ cũ
  // → gõ "bai tap" chỉ gửi 1 yêu cầu lên server thay vì 7 yêu cầu
  useEffect(() => {
    const timer = setTimeout(() => setQuery(keyword.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [keyword]);

  const typedLength = keyword.trim().length;

  const handleClear = () => {
    setKeyword("");
    setQuery("");
  };

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          autoFocus
          value={keyword}
          maxLength={MAX_LENGTH}
          placeholder="Tìm trong đoạn chat"
          aria-label="Từ khoá tìm kiếm"
          className="px-9"
          onChange={(e) => setKeyword(e.target.value)}
          // bấm Enter thì tìm luôn, không cần đợi
          // (isComposing: đang gõ dở 1 chữ có dấu bằng bộ gõ thì chưa tìm)
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              setQuery(keyword.trim());
            }
          }}
        />
        {keyword && (
          <button
            type="button"
            title="Xoá từ khoá"
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={handleClear}
          >
            <X className="size-4" />
          </button>
        )}
      </div>

      {typedLength < MIN_LENGTH ? (
        <p className="py-8 text-center text-sm text-muted-foreground">
          Nhập ít nhất {MIN_LENGTH} ký tự để tìm tin nhắn
        </p>
      ) : query.length >= MIN_LENGTH ? (
        // key={query}: đổi từ khoá thì React tạo danh sách kết quả mới hoàn toàn
        // (state của từ khoá cũ bị bỏ đi), giống như mở lại từ đầu
        <MessageSearchResults
          key={query}
          convo={convo}
          keyword={query}
          onJump={() => onJump(query)}
        />
      ) : (
        <p className="py-2 text-center text-sm text-muted-foreground">
          Đang tìm...
        </p>
      )}
    </div>
  );
};

export default MessageSearchView;
