import { useEffect, useState } from "react";
import { Play } from "lucide-react";
import { Button } from "../ui/button";
import MediaLightbox from "../chat/MediaLightbox";
import FileMessageContent from "../chat/FileMessageContent";
import { useChatStore } from "@/stores/useChatStore";
import type { SharedAttachmentItem, SharedAttachmentKind } from "@/types/chat";

interface SharedAttachmentListProps {
  conversationId: string;
  kind: SharedAttachmentKind; // "media" = ảnh + video, "file" = tài liệu
}

// Ảnh/video đang xem phóng to
interface Preview {
  src: string;
  type: "image" | "video";
  poster?: string | null;
}

// Danh sách file đã gửi trong đoạn chat, mới nhất trước, có nút "Xem thêm" để tải trang sau
const SharedAttachmentList = ({
  conversationId,
  kind,
}: SharedAttachmentListProps) => {
  const { fetchSharedAttachments } = useChatStore();

  const [items, setItems] = useState<SharedAttachmentItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);

  // mở tab lần đầu → tải trang đầu tiên
  // (setState nằm trong .then để React không phải render dây chuyền)
  useEffect(() => {
    let ignore = false; // đóng tab trước khi tải xong thì bỏ qua kết quả

    fetchSharedAttachments(conversationId, kind, null)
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
  }, [conversationId, kind, fetchSharedAttachments]);

  // bấm "Xem thêm" (có cursor) hoặc "Thử lại" (cursor = null là tải lại trang đầu)
  const handleLoad = async (cursor: string | null) => {
    setLoading(true);
    setError(false);
    try {
      const page = await fetchSharedAttachments(conversationId, kind, cursor);
      // trang đầu thì thay mới, trang sau thì nối vào cuối
      setItems((prev) => (cursor ? [...prev, ...page.items] : page.items));
      setNextCursor(page.nextCursor);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  const emptyText =
    kind === "media"
      ? "Chưa có ảnh hoặc video nào"
      : "Chưa có file nào được gửi";

  return (
    <div className="space-y-3">
      {items.length === 0 && !loading && !error && (
        <p className="py-8 text-center text-sm text-muted-foreground">
          {emptyText}
        </p>
      )}

      {/* ảnh + video: lưới 3 cột ô vuông */}
      {kind === "media" && items.length > 0 && (
        <div className="grid grid-cols-3 gap-1">
          {items.map((item) => {
            const isVideo = item.attachment?.type === "video";
            const thumb = isVideo ? item.attachment?.thumbnailUrl : item.imgUrl;

            return (
              <button
                key={item._id}
                type="button"
                className="relative aspect-square overflow-hidden rounded-md bg-muted hover:opacity-90"
                onClick={() =>
                  setPreview(
                    isVideo
                      ? {
                          src: item.attachment!.url,
                          type: "video",
                          poster: item.attachment?.thumbnailUrl,
                        }
                      : { src: item.imgUrl!, type: "image" },
                  )
                }
              >
                {thumb && (
                  <img
                    src={thumb}
                    alt=""
                    loading="lazy"
                    className="size-full object-cover"
                  />
                )}
                {isVideo && (
                  <span className="absolute inset-0 flex items-center justify-center">
                    <span className="rounded-full bg-black/50 p-1.5 text-white">
                      <Play className="size-4 fill-current" />
                    </span>
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* tài liệu: dùng lại giao diện file của tin nhắn */}
      {kind === "file" &&
        items.map(
          (item) =>
            item.attachment && (
              <div
                key={item._id}
                className="rounded-lg bg-muted/50 p-3 hover:bg-muted"
              >
                <FileMessageContent attachment={item.attachment} />
                <p className="mt-1 text-xs text-muted-foreground">
                  {new Date(item.createdAt).toLocaleDateString("vi-VN")}
                </p>
              </div>
            ),
        )}

      {loading && (
        <p className="py-2 text-center text-sm text-muted-foreground">
          Đang tải...
        </p>
      )}

      {error && (
        <div className="py-2 text-center text-sm text-muted-foreground">
          Không tải được.{" "}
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

      {preview && (
        <MediaLightbox
          src={preview.src}
          type={preview.type}
          poster={preview.poster}
          onClose={() => setPreview(null)}
        />
      )}
    </div>
  );
};

export default SharedAttachmentList;
