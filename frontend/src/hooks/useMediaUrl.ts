import { useCallback, useEffect, useRef, useState } from "react";
import { openEncryptedFile } from "@/lib/encryptedFiles";
import type { FileRole } from "@/lib/e2eeFile";
import type { Attachment } from "@/types/chat";

// Kết quả mở 1 file đã mã hóa. url = null: không mở được (mất mạng, bản mã hỏng...)
interface OpenedFile {
  key: string; // khóa của file, để biết kết quả này là của file nào
  url: string | null;
}

// Link để đưa vào <img>, <audio> của 1 file đính kèm (role = "thumbnail": ảnh bìa của video)
// - file không mã hóa: là link Cloudinary, có ngay
// - file đã mã hóa: chờ khung chứa (ref) lọt vào màn hình rồi mới tải bản mã về và giải mã,
//   nên mở đoạn chat nhiều ảnh cũng chỉ tải những ảnh đang nhìn thấy
//   (lazy = false: mở luôn, không chờ. Dùng lúc xem phóng to)
export const useMediaUrl = <T extends Element>(
  attachment: Attachment | null | undefined,
  role: FileRole = "file",
  lazy = true,
) => {
  const ref = useRef<T>(null);
  const [opened, setOpened] = useState<OpenedFile | null>(null);

  const key = attachment?.key;
  const link = role === "file" ? attachment?.url : attachment?.thumbnailUrl;

  const open = useCallback(() => {
    if (!attachment || !key || !link) return;
    openEncryptedFile(attachment, role)
      .then((url) => setOpened({ key, url }))
      .catch((error) => {
        console.error("Không mở được file đã mã hóa", error);
        setOpened({ key, url: null });
      });
  }, [attachment, key, link, role]);

  useEffect(() => {
    if (!key) return;
    if (!lazy) {
      open();
      return;
    }

    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        open();
      },
      // khung chat thì tải sớm hơn 1 chút, lúc cuộn tới nơi là ảnh đã hiện
      { root: element.closest("#scrollableDiv"), rootMargin: "300px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [key, lazy, open]);

  if (!key) return { ref, url: link, failed: false, retry: open };

  // vừa đổi sang file khác thì chưa dùng kết quả của file cũ
  const current = opened?.key === key ? opened : null;
  return {
    ref,
    url: current?.url,
    failed: current?.url === null,
    retry: () => {
      setOpened(null); // hiện lại trạng thái đang tải
      open();
    },
  };
};
