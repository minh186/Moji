import crypto from "crypto";

// ═════════════════════════════════════════════════════════════════════════════
// Cất bản sao lưu khóa bí mật (đã khóa bằng PIN) vào database
//
// Vấn đề: mã PIN 6 số chỉ có 1 triệu khả năng. Server chỉ cho thử 10 lần, nhưng ai lấy
// trộm được DATABASE thì không cần hỏi server nữa: họ thử cả 1 triệu PIN ngay trên máy
// của họ. Dù mỗi lần thử phải băm 600.000 vòng, 1 card đồ họa mạnh chỉ mất cỡ vài phút.
//
// Cách chặn: trước khi lưu, server khóa thêm 1 lớp bằng E2EE_BACKUP_SECRET. Giá trị này
// nằm trong .env, KHÔNG nằm trong database → chỉ có database thì không thử được PIN nào.
// (Người giữ cả server lẫn database thì vẫn thử được. Messenger tránh chuyện đó bằng thiết bị
//  phần cứng riêng mà chính Meta cũng không mở ra xem được.)
//
// Nên có trong backend/.env (và trên Render):
//   E2EE_BACKUP_SECRET=...   chuỗi ngẫu nhiên dài, tạo bằng lệnh:
//                            node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
// - Thiếu thì mã hóa đầu cuối vẫn chạy, chỉ là không có lớp khóa thêm này.
// - Đã dùng rồi thì ĐỪNG đổi hoặc xoá: các bản sao lưu cũ sẽ không mở được nữa.
// - Máy mình và Render dùng chung 1 database thì đặt CÙNG 1 giá trị.
// ═════════════════════════════════════════════════════════════════════════════

// Tạo khóa con 32 byte cho từng việc, để 1 bí mật dùng được cho nhiều việc mà không lẫn nhau
const deriveKey = (purpose) =>
  crypto
    .createHmac("sha256", process.env.E2EE_BACKUP_SECRET)
    .update(purpose)
    .digest();

// Tên ngắn của bí mật đang dùng (không suy ngược ra được bí mật), lưu kèm bản sao lưu
// để biết bản đó được khóa bằng bí mật nào. null = server chưa cài bí mật
const currentSecretId = () =>
  process.env.E2EE_BACKUP_SECRET
    ? deriveKey("id").toString("hex").slice(0, 16)
    : null;

// Server chỉ lưu mã băm của authKey, giống cách không lưu mật khẩu thật
const hashAuthKey = (authKey, secretId) => {
  const hash = secretId
    ? crypto.createHmac("sha256", deriveKey("auth"))
    : crypto.createHash("sha256");
  return hash.update(authKey).digest("base64");
};

// ─── Lưu: khóa thêm 1 lớp (nếu có bí mật) ────────────────────────────────────
// Trả về các field để đưa thẳng vào $set khi cập nhật User
export const lockBackup = (userId, backupCiphertext, authKey) => {
  const secretId = currentSecretId();
  let locked = backupCiphertext;

  if (secretId) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv(
      "aes-256-gcm",
      deriveKey("backup"),
      iv,
    );
    // gắn với userId: chép bản sao lưu của người này sang người khác thì không mở được
    cipher.setAAD(Buffer.from(userId.toString()));
    locked = Buffer.concat([
      iv,
      cipher.update(backupCiphertext, "utf8"),
      cipher.final(),
      cipher.getAuthTag(), // mã kiểm tra 16 byte: ai sửa bản sao lưu thì mở ra báo lỗi
    ]).toString("base64");
  }

  return {
    "e2ee.backupCiphertext": locked,
    "e2ee.authKeyHash": hashAuthKey(authKey, secretId),
    "e2ee.secretId": secretId,
  };
};

// Bản sao lưu này có mở được bằng bí mật server đang cài không
// (false = E2EE_BACKUP_SECRET bị thiếu hoặc đã bị đổi)
export const canOpenBackup = (e2ee) =>
  !e2ee.secretId || e2ee.secretId === currentSecretId();

// ─── Lấy ra: gỡ lớp khóa của server ──────────────────────────────────────────
// Kết quả vẫn đang bị khóa bằng PIN, chỉ máy của người dùng mở được
export const openBackup = (userId, e2ee) => {
  if (!e2ee.secretId) return e2ee.backupCiphertext;

  const data = Buffer.from(e2ee.backupCiphertext, "base64");
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    deriveKey("backup"),
    data.subarray(0, 12),
  );
  decipher.setAAD(Buffer.from(userId.toString()));
  decipher.setAuthTag(data.subarray(-16));
  return Buffer.concat([
    decipher.update(data.subarray(12, -16)),
    decipher.final(),
  ]).toString("utf8");
};

// authKey người dùng gửi lên có đúng không (tức là nhập đúng PIN không).
// timingSafeEqual: so sánh mà không để lộ "đúng được bao nhiêu ký tự đầu" qua thời gian so
export const isCorrectAuthKey = (authKey, e2ee) => {
  if (typeof authKey !== "string" || !e2ee.authKeyHash) return false;
  const actual = Buffer.from(hashAuthKey(authKey, e2ee.secretId));
  const expected = Buffer.from(e2ee.authKeyHash);
  return (
    actual.length === expected.length &&
    crypto.timingSafeEqual(actual, expected)
  );
};

// Nhắc trong log lúc server khởi động nếu chưa cài bí mật
export const warnIfNoBackupSecret = () => {
  if (process.env.E2EE_BACKUP_SECRET) return;
  console.warn(
    "Chưa có E2EE_BACKUP_SECRET: nếu database bị lộ, người khác có thể dò ra mã PIN 6 số và mở khóa tin nhắn (xem utils/e2eeBackup.js)",
  );
};
