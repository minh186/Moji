// ═════════════════════════════════════════════════════════════════════════════
// Gửi và mở file đã mã hóa đầu cuối (phép mã hóa ở lib/e2eeFile.ts)
// - gửi: chuẩn bị (thu nhỏ ảnh...) → mã hóa → upload bản mã
// - mở:  tải bản mã về → giải mã → link tạm "blob:" để đưa vào <img>, <audio>, <video>
// ═════════════════════════════════════════════════════════════════════════════

import { chatService } from "@/services/chatService";
import type { Attachment, AttachmentType } from "@/types/chat";
import {
  countParts,
  decryptPart,
  encryptPart,
  FILE_PART_SIZE,
  getSafeMimeType,
  newFileKey,
  type FileRole,
} from "./e2eeFile";
import { prepareFile } from "./media";

type PercentHandler = (percent: number) => void;

const toPercent = (done: number, total: number) =>
  total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 100;

// ─── Link tạm của các file đã giải mã ────────────────────────────────────────
// Ảnh, ảnh bìa, ghi âm giải mã 1 lần rồi nhớ lại, vì 1 ảnh có thể hiện ở nhiều chỗ (khung chat,
// trích dẫn, mục "File phương tiện"). Chỉ nằm trong bộ nhớ của trang, đăng xuất hoặc đóng tab là mất
const openFiles = new Map<string, Promise<string>>();

// Nhớ theo KHÓA của file (mỗi file 1 khóa) chứ không theo link: link do server đưa, server có thể
// gắn link của ảnh này vào tin nhắn khác
const getCacheKey = (attachment: Attachment, role: FileRole) =>
  `${attachment.key}|${role}`;

const remember = (cacheKey: string, file: Promise<Blob>) => {
  const opening = file.then((blob) => URL.createObjectURL(blob));
  openFiles.set(cacheKey, opening);
  // tải lỗi (vd mất mạng) thì quên đi, lần sau tải lại
  opening.catch(() => {
    if (openFiles.get(cacheKey) === opening) openFiles.delete(cacheKey);
  });
  return opening;
};

const forget = (cacheKey: string) => {
  // thu hồi link tạm để trình duyệt giải phóng bộ nhớ (đang tải dở thì tải xong cũng thu hồi)
  openFiles.get(cacheKey)?.then(URL.revokeObjectURL, () => {});
  openFiles.delete(cacheKey);
};

// Tin vừa bị thu hồi → bỏ luôn ảnh, ghi âm đã giải mã của tin đó
export const forgetFile = (attachment?: Attachment | null) => {
  if (!attachment?.key) return;
  forget(getCacheKey(attachment, "file"));
  forget(getCacheKey(attachment, "thumbnail"));
};

// Đăng xuất → bỏ hết
export const clearOpenFiles = () => {
  for (const cacheKey of [...openFiles.keys()]) forget(cacheKey);
};

// ─── Gửi ─────────────────────────────────────────────────────────────────────

// Mã hóa và upload lần lượt từng phần 8MB, nên máy và server mỗi lúc chỉ phải giữ 1 phần
const uploadParts = async (
  file: Blob,
  key: string,
  role: FileRole,
  onProgress?: PercentHandler,
) => {
  const total = countParts(file.size);
  const urls: string[] = [];

  for (let index = 0; index < total; index++) {
    const start = index * FILE_PART_SIZE;
    const part = file.slice(start, start + FILE_PART_SIZE);
    const encrypted = await encryptPart(part, key, role, index, total);
    const url = await chatService.uploadEncryptedPart(encrypted, (percent) =>
      onProgress?.(toPercent(start + (part.size * percent) / 100, file.size)),
    );
    urls.push(url);
  }
  return urls;
};

// Trả về file đính kèm có đủ link bản mã + khóa. Khóa KHÔNG được gửi thẳng cho server:
// useChatStore.sendDirectMessage sẽ mã hóa nó như 1 tin nhắn
export const uploadEncryptedFile = async (
  file: File,
  type: AttachmentType,
  onProgress?: PercentHandler,
): Promise<Attachment> => {
  const { blob, thumbnail, ...info } = await prepareFile(file, type);
  const key = newFileKey();

  const thumbnailUrls = thumbnail
    ? await uploadParts(thumbnail, key, "thumbnail")
    : [];
  const [url, ...nextUrls] = await uploadParts(blob, key, "file", onProgress);

  const attachment: Attachment = {
    ...info,
    type,
    url,
    nextUrls: nextUrls.length > 0 ? nextUrls : undefined,
    thumbnailUrl: thumbnailUrls[0] ?? null,
    size: blob.size,
    key,
  };

  // máy mình có sẵn ảnh, ghi âm vừa gửi → nhớ luôn, khỏi tải bản mã về để giải mã lại
  if (type === "image" || type === "audio") {
    remember(getCacheKey(attachment, "file"), Promise.resolve(blob));
  }
  if (thumbnail) {
    remember(getCacheKey(attachment, "thumbnail"), Promise.resolve(thumbnail));
  }
  return attachment;
};

// ─── Mở ──────────────────────────────────────────────────────────────────────

// Tải bản mã về rồi giải mã. Bản mã bị sửa, thiếu phần, sai khóa... thì ném lỗi
export const downloadEncryptedFile = async (
  attachment: Attachment,
  role: FileRole = "file",
  onProgress?: PercentHandler,
): Promise<Blob> => {
  const { key, url, nextUrls = [], thumbnailUrl, size = 0 } = attachment;
  const urls = role === "file" ? [url, ...nextUrls] : [thumbnailUrl];
  const parts: ArrayBuffer[] = [];

  for (const [index, partUrl] of urls.entries()) {
    if (!key || !partUrl) throw new Error("Thiếu khóa hoặc link của file");
    const data = await chatService.downloadEncryptedPart(partUrl, (loaded) =>
      onProgress?.(toPercent(index * FILE_PART_SIZE + loaded, size)),
    );
    parts.push(await decryptPart(data, key, role, index, urls.length));
  }

  const mimeType = role === "file" ? attachment.mimeType : "image/jpeg";
  return new Blob(parts, { type: getSafeMimeType(mimeType) });
};

// Link tạm để hiện ảnh, ảnh bìa, ghi âm (nhiều chỗ cùng cần thì chỉ tải và giải mã 1 lần)
export const openEncryptedFile = (
  attachment: Attachment,
  role: FileRole = "file",
) => {
  const cacheKey = getCacheKey(attachment, role);
  return (
    openFiles.get(cacheKey) ??
    remember(cacheKey, downloadEncryptedFile(attachment, role))
  );
};
