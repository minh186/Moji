import crypto from "crypto";

// ═════════════════════════════════════════════════════════════════════════════
// Mã hóa đầu cuối (E2EE) - phần của server
// Server KHÔNG mã hóa / giải mã gì cả (không có khóa để làm). Ở đây chỉ:
// - kiểm tra dữ liệu frontend gửi lên đúng "hình dạng" (để không ai nhét rác vào database)
// - so khóa công khai trong tin nhắn với khóa hiện tại của 2 người
// Toàn bộ phần mã hóa thật nằm ở frontend/src/lib/e2ee.ts
// ═════════════════════════════════════════════════════════════════════════════

// Dòng xem trước ở sidebar / chữ thay thế cho tin đã mã hóa.
// Server không đọc được tin nên chỉ lưu dòng này; máy người dùng sẽ tự giải mã để hiện chữ thật
export const ENCRYPTED_PREVIEW = "🔒 Tin nhắn đã mã hóa";

// Số "v" của tin đã mã hóa: bên trong là gì. Server chỉ biết tới đây, không đọc được
export const E2EE_TEXT = 1; // chữ
export const E2EE_FILE = 2; // tên, loại, khóa mở 1 file (bản mã của file nằm trên Cloudinary)

// Số lần nhập sai mã PIN tối đa (Messenger cũng giới hạn số lần thử)
export const MAX_PIN_ATTEMPTS = 10;

// PBKDF2: chấp nhận số vòng lặp trong khoảng này (frontend dùng 600.000)
const MIN_PIN_ITERATIONS = 600_000;
const MAX_PIN_ITERATIONS = 5_000_000;

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

// chuỗi base64 có độ dài trong khoảng [min, max]
const isBase64 = (value, min, max) =>
  typeof value === "string" &&
  value.length >= min &&
  value.length <= max &&
  BASE64.test(value);

// Khóa công khai ECDH P-256 dạng SPKI = 91 byte → 124 ký tự base64
// (chỉ xem hình dạng; khóa trong tin nhắn còn được so với khóa đang lưu của 2 người)
export const isPublicKey = (value) => isBase64(value, 124, 124);

// Có đúng là 1 khóa P-256 dùng được không: thử nạp vào thư viện crypto của Node.
// Nhận bừa 1 chuỗi bất kỳ thì sau này ai nhắn cho người này cũng bị lỗi mã hóa
const isUsablePublicKey = (value) => {
  if (!isPublicKey(value)) return false;
  try {
    const key = crypto.createPublicKey({
      key: Buffer.from(value, "base64"),
      format: "der",
      type: "spki",
    });
    return key.asymmetricKeyDetails?.namedCurve === "prime256v1";
  } catch {
    return false;
  }
};

// Tin nhắn chữ dài tối đa khoảng 20.000 ký tự (tiếng Việt có dấu 1 chữ tới 3 byte)
const MAX_CIPHERTEXT_LENGTH = 100_000;

// ─── Làm sạch phần "encrypted" của tin nhắn do frontend gửi lên ─────────────
// Trả về object chỉ gồm các field cần thiết, hoặc null nếu sai định dạng
export const normalizeEncrypted = (encrypted) => {
  if (!encrypted || typeof encrypted !== "object") return null;

  const { v, sk, rk, iv, ct } = encrypted;

  if (
    ![E2EE_TEXT, E2EE_FILE].includes(v) ||
    !isPublicKey(sk) ||
    !isPublicKey(rk) ||
    !isBase64(iv, 16, 16) || // IV 12 byte = đúng 16 ký tự base64
    !isBase64(ct, 24, MAX_CIPHERTEXT_LENGTH) // ít nhất mã kiểm tra 16 byte
  ) {
    return null;
  }

  return { v, sk, rk, iv, ct };
};

// ─── Kiểm tra dữ liệu khi bật mã hóa / đổi mã PIN ─────────────────────────────
// body: { publicKey, previousPublicKey, backupCiphertext, backupIv, pinSalt, pinIterations, authKey }
// Trả về câu báo lỗi nếu sai, null nếu hợp lệ
export const validateKeySetup = (body) => {
  const {
    publicKey,
    previousPublicKey,
    backupCiphertext,
    backupIv,
    pinSalt,
    pinIterations,
    authKey,
  } = body ?? {};

  if (!isUsablePublicKey(publicKey)) return "Khóa công khai không hợp lệ";
  // null = chưa có khóa. Phải là chuỗi: nhận object như { "$ne": "" } thì MongoDB hiểu
  // thành điều kiện tìm kiếm, bước so khóa cũ trong saveMyKeys thành vô nghĩa
  if (previousPublicKey != null && !isPublicKey(previousPublicKey)) {
    return "Khóa công khai không hợp lệ";
  }
  // khóa bí mật PKCS8 (~138 byte) + 16 byte mã kiểm tra
  if (!isBase64(backupCiphertext, 100, 2000)) return "Bản sao lưu không hợp lệ";
  if (!isBase64(backupIv, 16, 16)) return "Bản sao lưu không hợp lệ";
  if (!isBase64(pinSalt, 16, 64)) return "Mã PIN không hợp lệ";
  if (
    !Number.isInteger(pinIterations) ||
    pinIterations < MIN_PIN_ITERATIONS ||
    pinIterations > MAX_PIN_ITERATIONS
  ) {
    return "Mã PIN không hợp lệ";
  }
  if (!isBase64(authKey, 44, 44)) return "Mã PIN không hợp lệ"; // 32 byte

  return null;
};
