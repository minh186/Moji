// ═════════════════════════════════════════════════════════════════════════════
// Mã hóa đầu cuối cho ảnh, video, file, ghi âm trong chat 1-1
//
// Cách làm giống Messenger:
// 1. Mỗi file có 1 KHÓA RIÊNG, sinh ngẫu nhiên trên máy người gửi, chỉ dùng cho đúng file đó
// 2. Mã hóa file bằng khóa này rồi mới upload. Trên Cloudinary chỉ có BẢN MÃ: ai có link cũng
//    chỉ tải được các byte vô nghĩa
// 3. Khóa + tên file, dung lượng... được mã hóa và gửi đi như 1 tin nhắn chữ (lib/e2ee.ts)
// 4. Người nhận giải mã tin nhắn → có khóa → tải bản mã về → giải mã ngay trên máy → hiện ảnh
//
// Vì sao không mã hóa file bằng luôn khóa của đoạn chat? File upload mất thời gian, lỡ người
// nhận đổi khóa giữa chừng thì chỉ phải mã hóa lại đoạn thông tin ngắn ở bước 3, không phải
// upload lại cả file. Sau này làm chat nhóm cũng chỉ upload 1 lần, rồi gửi khóa cho từng người.
// ═════════════════════════════════════════════════════════════════════════════

import { fromBase64, randomBytes, subtle, toBase64, utf8 } from "./e2ee";
import { FILE_RULES } from "./attachment";
import type { Attachment, AttachmentType } from "@/types/chat";

// Gói Cloudinary miễn phí chỉ nhận file raw tối đa 10MB, mà video được gửi tới 25MB → cắt file
// thành các phần 8MB, mã hóa và upload từng phần (backend cũng giới hạn mỗi lần upload như vậy)
export const FILE_PART_SIZE = 8 * 1024 * 1024;

const IV_LENGTH = 12;

// 1 tin nhắn có thể có 2 thứ phải mã hóa: file chính và ảnh bìa (của video)
export type FileRole = "file" | "thumbnail";

// Số phần của 1 file (file rỗng cũng tính là 1 phần)
export const countParts = (size: number) =>
  Math.max(1, Math.ceil(size / FILE_PART_SIZE));

// ─── Mã hóa / giải mã 1 phần của file ────────────────────────────────────────

export const newFileKey = () => toBase64(randomBytes(32)); // 32 byte = 256 bit

const importFileKey = (key: string) =>
  subtle().importKey("raw", fromBase64(key), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);

// "Dữ liệu đi kèm" (AAD) của mỗi phần: là file hay ảnh bìa, phần thứ mấy trên tổng số mấy phần.
// Nhờ vậy server đổi chỗ các phần, bỏ bớt 1 phần hay tráo ảnh bìa với file thì giải mã báo lỗi
const buildPartAad = (role: FileRole, index: number, total: number) =>
  utf8(`moji-file-v1|${role}|${index}|${total}`);

// Kết quả: [IV 12 byte] + [bản mã] + [mã kiểm tra 16 byte].
// IV không cần giữ bí mật, chỉ cần mỗi lần mã hóa 1 số khác nhau
export const encryptPart = async (
  part: Blob,
  key: string,
  role: FileRole,
  index: number,
  total: number,
): Promise<Blob> => {
  const iv = randomBytes(IV_LENGTH);
  const ciphertext = await subtle().encrypt(
    { name: "AES-GCM", iv, additionalData: buildPartAad(role, index, total) },
    await importFileKey(key),
    await part.arrayBuffer(),
  );
  return new Blob([iv, ciphertext]);
};

// Bản mã bị sửa / hỏng hoặc sai khóa → AES-GCM báo lỗi (ném ra ngoài)
export const decryptPart = async (
  data: ArrayBuffer,
  key: string,
  role: FileRole,
  index: number,
  total: number,
): Promise<ArrayBuffer> =>
  subtle().decrypt(
    {
      name: "AES-GCM",
      iv: data.slice(0, IV_LENGTH),
      additionalData: buildPartAad(role, index, total),
    },
    await importFileKey(key),
    data.slice(IV_LENGTH),
  );

// ─── File đính kèm = địa chỉ (server biết) + phần bí mật (chỉ 2 người biết) ──

// Địa chỉ: loại file + link bản mã. Server cần để cất tin và lọc mục "File phương tiện"
export const getFileAddress = (attachment: Attachment): Attachment => ({
  type: attachment.type,
  url: attachment.url,
  nextUrls: attachment.nextUrls,
  thumbnailUrl: attachment.thumbnailUrl,
});

// Phần bí mật: khóa mở file, tên file, dung lượng...
type FileSecret = Omit<Attachment, "url" | "nextUrls" | "thumbnailUrl">;

// Máy người gửi: phần bí mật → chuỗi JSON, đem đi mã hóa như tin chữ
export const packFileSecret = (attachment: Attachment) => {
  const { type, name, mimeType, size, duration, width, height, key } =
    attachment;
  const secret: FileSecret = {
    type,
    name,
    mimeType,
    size,
    duration,
    width,
    height,
    key,
  };
  return JSON.stringify(secret);
};

const FILE_TYPES: AttachmentType[] = ["image", "video", "file", "audio"];
const FILE_KEY = /^[A-Za-z0-9+/]{43}=$/; // 32 byte dạng base64

const toText = (value: unknown) =>
  typeof value === "string" ? value.slice(0, 255) : null;
const toNumber = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;

// Máy người nhận: chuỗi JSON vừa giải mã → phần bí mật, null nếu dữ liệu sai.
// Chuỗi này do máy NGƯỜI GỬI viết ra và server không đọc được để kiểm tra giúp, nên máy mình
// phải tự kiểm tra từng field (người gửi có thể dùng app đã bị sửa)
export const parseFileSecret = (json: string): FileSecret | null => {
  try {
    const { type, name, mimeType, size, duration, width, height, key } =
      JSON.parse(json);
    if (!FILE_TYPES.includes(type) || !FILE_KEY.test(key)) return null;
    return {
      type,
      name: toText(name),
      mimeType: toText(mimeType),
      size: toNumber(size),
      duration: toNumber(duration),
      width: toNumber(width),
      height: toNumber(height),
      key,
    };
  } catch {
    return null;
  }
};

// Ghép địa chỉ với phần bí mật → file đính kèm mở được. Trả về null nếu 2 phần không khớp:
// dung lượng (người gửi ghi) phải đúng với số phần (số link server đưa)
export const joinFile = (
  address: Attachment,
  secret: FileSecret,
): Attachment | null => {
  const partCount = 1 + (address.nextUrls?.length ?? 0);
  if (countParts(secret.size ?? 0) !== partCount) return null;
  return { ...getFileAddress(address), ...secret };
};

// ─── Loại file được mở ngay trong trang ──────────────────────────────────────
// Loại file (mimeType) cũng do máy người gửi ghi. Mà link tạm "blob:" của file đã giải mã được
// trình duyệt coi là CÙNG trang web với Moji: nhận bừa "text/html" hay "image/svg+xml" thì chỉ cần
// mở link đó ở tab mới là mã của người gửi chạy trong Moji và chép được khóa bí mật.
// → chỉ nhận các loại dưới đây, còn lại coi là file lạ (chỉ tải về máy, trình duyệt không mở)
const SAFE_MIME_TYPES = [
  ...FILE_RULES.image.mimeTypes,
  ...FILE_RULES.video.mimeTypes,
  "audio/wav",
];

export const getSafeMimeType = (mimeType?: string | null) =>
  mimeType && SAFE_MIME_TYPES.includes(mimeType)
    ? mimeType
    : "application/octet-stream";
