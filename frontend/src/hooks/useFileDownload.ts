import { useCallback, useState } from "react";
import { toast } from "sonner";
import { downloadEncryptedFile } from "@/lib/encryptedFiles";
import type { Attachment } from "@/types/chat";

// Tải video / tài liệu đã mã hóa khi người dùng BẤM vào (file lớn nên không tự tải).
// percent: % đã tải để hiện tiến độ, null = không tải gì
export const useFileDownload = (attachment: Attachment) => {
  const [percent, setPercent] = useState<number | null>(null);

  // Trả về file đã giải mã, hoặc null nếu lỗi (đã báo lỗi cho người dùng)
  const download = useCallback(async (): Promise<Blob | null> => {
    setPercent(0);
    try {
      return await downloadEncryptedFile(attachment, "file", setPercent);
    } catch (error) {
      console.error("Không tải được file đã mã hóa", error);
      toast.error("Không tải được file. Hãy thử lại!");
      return null;
    } finally {
      setPercent(null);
    }
  }, [attachment]);

  return { percent, download };
};
