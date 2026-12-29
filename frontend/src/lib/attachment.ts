import axios from "axios";
import { E2eeSendError } from "./e2ee";
import type { Attachment, Message } from "@/types/chat";

// ─── Quy định file đính kèm (nút 📎 và ghi âm) ───────────────────────────────
// Muốn hỗ trợ thêm loại file: sửa ở đây VÀ ở backend (uploadMiddleware.js)

// Loại file người dùng chọn từ nút 📎
export type PickedFileKind = "image" | "video" | "file";

interface FileRule {
  label: string; // tên hiển thị trong thông báo
  maxSizeMB: number; // dung lượng tối đa
  mimeTypes: string[];
  extensions: string[];
}

export const FILE_RULES: Record<PickedFileKind, FileRule> = {
  image: {
    label: "Ảnh",
    maxSizeMB: 5,
    mimeTypes: ["image/jpeg", "image/png", "image/gif", "image/webp"],
    extensions: [".jpg", ".jpeg", ".png", ".gif", ".webp"],
  },
  video: {
    label: "Video",
    maxSizeMB: 25,
    mimeTypes: ["video/mp4", "video/webm", "video/quicktime"],
    extensions: [".mp4", ".webm", ".mov"],
  },
  file: {
    label: "File",
    maxSizeMB: 10,
    mimeTypes: [],
    extensions: [
      ".pdf",
      ".doc",
      ".docx",
      ".xls",
      ".xlsx",
      ".ppt",
      ".pptx",
      ".txt",
      ".zip",
      ".rar",
    ],
  },
};

// Số file tối đa chọn trong 1 lần gửi. Mỗi file vẫn được upload và gửi
// thành 1 tin nhắn riêng, lần lượt từng file
export const MAX_FILES_PER_SEND = 10;

const UNSUPPORTED_FILE_MESSAGE =
  "Chỉ hỗ trợ ảnh (JPG, PNG, GIF, WebP), video (MP4, WebM, MOV) và tài liệu (PDF, Word, Excel, PowerPoint, TXT, ZIP, RAR)";

// Chuỗi accept cho <input type="file">: hộp chọn file chỉ hiện những file được hỗ trợ
const toInputAccept = (rules: FileRule[]) =>
  rules.flatMap((rule) => [...rule.mimeTypes, ...rule.extensions]).join(",");

export const FILE_INPUT_ACCEPT = toInputAccept(Object.values(FILE_RULES));
// Chat với Moji AI chỉ gửi được ảnh
export const IMAGE_INPUT_ACCEPT = toInputAccept([FILE_RULES.image]);

// Lấy đuôi file (viết thường), ví dụ "Bao Cao.PDF" -> ".pdf"
export const getFileExtension = (fileName: string) => {
  const dotIndex = fileName.lastIndexOf(".");
  return dotIndex >= 0 ? fileName.slice(dotIndex).toLowerCase() : "";
};

// Xem file thuộc loại nào (ảnh / video / tài liệu), null nếu không hỗ trợ
export const detectFileKind = (file: File): PickedFileKind | null => {
  const ext = getFileExtension(file.name);
  const kinds = Object.keys(FILE_RULES) as PickedFileKind[];

  return (
    kinds.find(
      (kind) =>
        FILE_RULES[kind].mimeTypes.includes(file.type) ||
        FILE_RULES[kind].extensions.includes(ext),
    ) ?? null
  );
};

type FileCheckResult =
  | { kind: PickedFileKind; error: null }
  | { kind: null; error: string };

// Kiểm tra file trước khi gửi: trả về loại file, hoặc câu báo lỗi
export const validatePickedFile = (file: File): FileCheckResult => {
  const kind = detectFileKind(file);

  if (!kind) {
    return { kind: null, error: UNSUPPORTED_FILE_MESSAGE };
  }

  const { label, maxSizeMB } = FILE_RULES[kind];
  if (file.size > maxSizeMB * 1024 * 1024) {
    return {
      kind: null,
      error: `${label} không được vượt quá ${maxSizeMB}MB`,
    };
  }

  return { kind, error: null };
};

// Câu báo lỗi khi upload thất bại: ưu tiên lý do backend trả về (vd: file quá lớn)
export const getUploadErrorMessage = (error: unknown, label: string) => {
  // đoạn chat đã mã hóa đầu cuối mà máy này chưa mã hóa được (vd chưa nhập mã PIN)
  if (error instanceof E2eeSendError) return error.message;

  // 400: file không hợp lệ, 409: khóa mã hóa của 1 trong 2 người vừa đổi
  if (
    axios.isAxiosError(error) &&
    [400, 409].includes(error.response?.status ?? 0) &&
    error.response?.data?.message
  ) {
    return error.response.data.message as string;
  }

  return `Lỗi upload ${label.toLowerCase()}. Hãy thử lại!`;
};

// Đổi số byte thành chữ dễ đọc, ví dụ 1536 -> "1.5 KB"
export const formatFileSize = (bytes = 0) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

// ─── Hiện ảnh, video ─────────────────────────────────────────────────────────

// Ảnh của 1 tin nhắn (hoặc của tin được trích dẫn), null nếu tin không có ảnh:
// - ảnh không mã hóa: link nằm ở imgUrl
// - ảnh đã mã hóa đầu cuối: là file đính kèm loại "image" (có key = máy này mở được)
export const getImage = ({
  imgUrl,
  attachment,
}: Pick<Message, "imgUrl" | "attachment">): Attachment | null => {
  if (imgUrl) return { type: "image", url: imgUrl };
  return attachment?.type === "image" && attachment.key ? attachment : null;
};

// Kích thước khung của ảnh, video đã mã hóa trong bubble (không quá 280×320, giữ đúng tỉ lệ).
// Phải giải mã xong mới có ảnh, nên chừa sẵn chỗ để khung chat không bị giật
export const getMediaBox = ({ width, height }: Attachment) => {
  if (!width || !height) return { width: 240, aspectRatio: "4 / 3" };
  const scale = Math.min(1, 280 / width, 320 / height);
  return {
    width: Math.round(width * scale),
    aspectRatio: `${width} / ${height}`,
  };
};

// Tên để lưu file đã mã hóa vào máy, null nếu là loại file Moji không cho gửi (vd "phim.exe").
// Server không đọc được tên file nên không chặn giúp nữa → máy người nhận tự xem lại đuôi file
export const getSafeFileName = (
  kind: "video" | "file",
  name?: string | null,
) =>
  name && FILE_RULES[kind].extensions.includes(getFileExtension(name))
    ? name
    : null;

// Lưu 1 file (đang nằm trong bộ nhớ của trang) vào máy người dùng
export const saveFile = (file: Blob, name: string) => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name; // có "download" thì trình duyệt tải về, không mở ra
  link.click();
  // chờ trình duyệt chép xong rồi mới bỏ link tạm
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
};

// ─── Ghi âm ──────────────────────────────────────────────────────────────────
export const VOICE_MAX_SECONDS = 120; // tối đa 2 phút, hết giờ thì tự dừng
export const VOICE_MIN_SECONDS = 1; // ngắn hơn 1 giây coi như bấm nhầm, không gửi
