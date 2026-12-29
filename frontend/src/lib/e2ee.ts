// ═════════════════════════════════════════════════════════════════════════════
// Mã hóa đầu cuối (E2EE): các phép mã hóa
// Chỉ dùng Web Crypto API có sẵn trong trình duyệt (window.crypto.subtle), không cần
// cài thêm thư viện. Mọi thứ ở đây chạy TRÊN MÁY người dùng; server không có khóa.
//
// Ý tưởng (giống Messenger ở chỗ quan trọng nhất: chỉ 2 đầu đọc được tin):
// 1. Mỗi tài khoản có 1 CẶP KHÓA ECDH (đường cong P-256):
//    - khóa công khai: gửi lên server, ai cũng xem được
//    - khóa bí mật: chỉ nằm trên máy (IndexedDB), không bao giờ gửi đi ở dạng đọc được
// 2. ECDH: "khóa bí mật của A + khóa công khai của B" và "khóa bí mật của B + khóa công khai
//    của A" ra CÙNG 1 bí mật chung. Server có cả 2 khóa công khai nhưng không có khóa bí mật
//    nào nên không tính ra được bí mật chung.
// 3. Từ bí mật chung, HKDF tạo ra 1 khóa AES-GCM 256 bit cho đoạn chat của 2 người.
//    Mỗi tin nhắn mã hóa bằng khóa đó + 1 số ngẫu nhiên (IV) riêng.
// 4. Để đọc lại tin trên máy mới, khóa bí mật được sao lưu lên server SAU KHI đã khóa
//    bằng mã PIN (PBKDF2). PIN 6 số thì dễ đoán, nên server chỉ cho thử 10 lần và còn
//    khóa thêm 1 lớp nữa trước khi lưu (backend/src/utils/e2eeBackup.js).
// 5. Khóa công khai nằm trong tin nhắn thì ai cũng ghi vào được. Nên trước khi tin 1 tin là
//    của Lan, phải so khóa trong tin với khóa mà máy này đã ghi nhớ của Lan
//    (stores/useE2eeStore.ts, hàm tryDecrypt).
// 6. Ảnh, video, file, ghi âm: mỗi file có 1 khóa riêng, khóa đó được gửi trong tin nhắn
//    mã hóa như chữ (lib/e2eeFile.ts).
// ═════════════════════════════════════════════════════════════════════════════

import type { DecryptError, EncryptedPayload } from "@/types/chat";
import type { KeyPair } from "@/types/e2ee";

// crypto.subtle chỉ có ở trang https (hoặc http://localhost)
export const isE2eeSupported = () =>
  !!globalThis.crypto?.subtle && !!globalThis.indexedDB;

export const subtle = () => {
  if (!globalThis.crypto?.subtle) {
    throw new Error("Trình duyệt này không hỗ trợ mã hóa (cần mở bằng https)");
  }
  return globalThis.crypto.subtle;
};

// mảng bytes thường (TypeScript cần ghi rõ ArrayBuffer thì Web Crypto mới nhận)
export type Bytes = Uint8Array<ArrayBuffer>;

// Số "v" của tin đã mã hóa, cho biết bên trong là gì:
export const E2EE_TEXT = 1; // chữ
export const E2EE_FILE = 2; // thông tin của 1 file: tên, loại, khóa mở file (lib/e2eeFile.ts)

// PBKDF2: biến mã PIN 6 số thành khóa. Lặp 600.000 lần (mức OWASP khuyên cho SHA-256)
// để mỗi lần đoán thử 1 PIN tốn thời gian: máy tính thường đoán hết 1 triệu PIN mất nhiều
// giờ. Nhưng card đồ họa mạnh chỉ mất vài phút, nên vòng lặp KHÔNG đủ để bảo vệ PIN ngắn:
// phải thêm giới hạn 10 lần thử và lớp khóa của server
export const PIN_ITERATIONS = 600_000;
export const PIN_LENGTH = 6;

// PIN quá dễ đoán: người lạ chỉ có 10 lần thử và sẽ thử những số này trước tiên
export const isWeakPin = (pin: string) =>
  /^(\d)\1+$/.test(pin) || // 000000, 111111...
  /^(\d{2,3})\1+$/.test(pin) || // 121212, 123123...
  /^(\d)\1(\d)\2(\d)\3$/.test(pin) || // 112233, 998877...
  "01234567890".includes(pin) || // 123456, 234567...
  "09876543210".includes(pin) || // 654321, 987654...
  ["789456", "159753", "147258"].includes(pin); // hàng, đường chéo, cột trên bàn phím số

const ECDH_PARAMS: EcKeyImportParams = { name: "ECDH", namedCurve: "P-256" };

// ─── Đổi qua lại giữa bytes và base64 (để gửi qua JSON) ─────────────────────
export const toBase64 = (data: ArrayBuffer | Bytes) => {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
};

export const fromBase64 = (text: string) =>
  Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export const utf8 = (text: string) => new TextEncoder().encode(text);

export const randomBytes = (length: number) =>
  crypto.getRandomValues(new Uint8Array(length));

// ─── 1. Cặp khóa của tài khoản ───────────────────────────────────────────────

// Khóa bí mật được phép XUẤT RA (extractable = true). Nhờ vậy quên PIN mà máy này còn khóa
// thì chỉ cần xuất khóa ra, khóa lại bằng PIN mới, không mất tin cũ (useE2eeStore.resetPin).
// Đổi lại: trang bị chèn mã độc thì mã đó cũng chép được khóa mang đi. Nên không bao giờ hiện
// chữ người khác gửi dưới dạng HTML (dangerouslySetInnerHTML)

// Tạo cặp khóa mới (bật mã hóa lần đầu, hoặc quên PIN mà máy này không có khóa)
export const generateIdentityKeys = async (): Promise<KeyPair> => {
  const pair = await subtle().generateKey(ECDH_PARAMS, true, ["deriveBits"]);
  const publicKey = toBase64(await subtle().exportKey("spki", pair.publicKey));
  return { publicKey, privateKey: pair.privateKey };
};

export const importPrivateKey = (pkcs8: Bytes) =>
  subtle().importKey("pkcs8", pkcs8, ECDH_PARAMS, true, ["deriveBits"]);

// Khóa bí mật → bytes, CHỈ dùng để tạo bản sao lưu (khóa bằng PIN)
export const exportPrivateKey = async (privateKey: CryptoKey): Promise<Bytes> =>
  new Uint8Array(await subtle().exportKey("pkcs8", privateKey));

// ─── 2. Mã PIN → khóa mở bản sao lưu + authKey ──────────────────────────────
// PBKDF2 ra 64 byte:
// - 32 byte đầu: khóa AES mở bản sao lưu. KHÔNG BAO GIỜ rời khỏi máy
// - 32 byte sau: authKey, gửi lên để server biết PIN đúng hay sai (và đếm số lần sai)
export const derivePinKeys = async (
  pin: string,
  saltBase64: string,
  iterations: number,
) => {
  // Số vòng lặp do server gửi về. Server xấu có thể gửi số rất nhỏ để từ authKey dò ra PIN
  // thật nhanh → không nhận số thấp hơn mức app vẫn dùng
  if (iterations < PIN_ITERATIONS) {
    throw new Error("Số vòng lặp PBKDF2 thấp bất thường");
  }

  const baseKey = await subtle().importKey("raw", utf8(pin), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = new Uint8Array(
    await subtle().deriveBits(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        salt: fromBase64(saltBase64),
        iterations,
      },
      baseKey,
      512,
    ),
  );
  const backupKey = await subtle().importKey(
    "raw",
    bits.slice(0, 32),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
  return { backupKey, authKey: toBase64(bits.slice(32)) };
};

export const newPinSalt = () => toBase64(randomBytes(16));

// Khóa (mã hóa) khóa bí mật bằng khóa sinh từ PIN → bản sao lưu gửi lên server
export const sealPrivateKey = async (
  privateKeyPkcs8: Bytes,
  backupKey: CryptoKey,
  publicKey: string, // gắn kèm (AAD): bản sao lưu chỉ mở được khi đi cùng đúng khóa công khai này
) => {
  const iv = randomBytes(12);
  const ciphertext = await subtle().encrypt(
    { name: "AES-GCM", iv, additionalData: utf8(publicKey) },
    backupKey,
    privateKeyPkcs8,
  );
  return { backupCiphertext: toBase64(ciphertext), backupIv: toBase64(iv) };
};

// Mở bản sao lưu (sai PIN thì AES-GCM báo lỗi vì mã kiểm tra không khớp)
export const openPrivateKey = async (
  backupCiphertext: string,
  backupIv: string,
  backupKey: CryptoKey,
  publicKey: string,
) =>
  new Uint8Array(
    await subtle().decrypt(
      {
        name: "AES-GCM",
        iv: fromBase64(backupIv),
        additionalData: utf8(publicKey),
      },
      backupKey,
      fromBase64(backupCiphertext),
    ),
  );

// ─── 3. Khóa của 1 đoạn chat 1-1 ─────────────────────────────────────────────
// ECDH(khóa bí mật của mình, khóa công khai của bạn) → bí mật chung → HKDF → khóa AES.
// Tính 1 lần rồi nhớ lại (cache), vì mỗi đoạn chat có hàng trăm tin dùng chung khóa này
const chatKeyCache = new Map<string, Promise<CryptoKey>>();

const getChatKey = (
  myPrivateKey: CryptoKey,
  myPublicKey: string,
  peerPublicKey: string,
) => {
  // xếp 2 khóa công khai theo thứ tự cố định → 2 bên tính ra đúng 1 khóa giống nhau
  const pair = [myPublicKey, peerPublicKey].sort().join("|");
  const cached = chatKeyCache.get(pair);
  if (cached) return cached;

  const promise = (async () => {
    const peerKey = await subtle().importKey(
      "spki",
      fromBase64(peerPublicKey),
      ECDH_PARAMS,
      false,
      [],
    );
    const shared = await subtle().deriveBits(
      { name: "ECDH", public: peerKey },
      myPrivateKey,
      256,
    );
    const hkdfKey = await subtle().importKey("raw", shared, "HKDF", false, [
      "deriveKey",
    ]);
    return subtle().deriveKey(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: utf8("moji-e2ee-v1"),
        info: utf8(`direct-chat|${pair}`),
      },
      hkdfKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  })();

  chatKeyCache.set(pair, promise);
  promise.catch(() => chatKeyCache.delete(pair)); // lỗi thì lần sau tính lại
  return promise;
};

// Quên hết khóa đoạn chat đã tính (đăng xuất, đổi khóa)
export const clearChatKeyCache = () => chatKeyCache.clear();

// "Dữ liệu đi kèm" (AAD): không bị mã hóa nhưng bị KHÓA CHẶT vào bản mã.
// Ai sửa 1 trong các giá trị này (vd server đổi senderId để giả làm người khác gửi,
// đổi khóa công khai trong tin, hay đổi v để tin chữ bị hiểu thành file) thì giải mã sẽ báo lỗi
const buildAad = (v: number, senderId: string, sk: string, rk: string) =>
  utf8(`moji-e2ee-v${v}|${senderId}|${sk}|${rk}`);

// ─── 4. Mã hóa / giải mã nội dung 1 tin nhắn ─────────────────────────────────
// (chữ người dùng gõ, hoặc thông tin của file ở dạng JSON)
export const encryptText = async (
  text: string,
  me: KeyPair & { userId: string },
  peerPublicKey: string,
  v = E2EE_TEXT,
): Promise<EncryptedPayload> => {
  const key = await getChatKey(me.privateKey, me.publicKey, peerPublicKey);
  // IV (số dùng 1 lần): 12 byte ngẫu nhiên, mỗi tin 1 số khác.
  // Dùng lại IV với cùng khóa là lỗi nghiêm trọng của AES-GCM, nên luôn sinh mới
  const iv = randomBytes(12);
  const ciphertext = await subtle().encrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData: buildAad(v, me.userId, me.publicKey, peerPublicKey),
    },
    key,
    utf8(text),
  );

  return {
    v,
    sk: me.publicKey, // khóa của người gửi (mình)
    rk: peerPublicKey, // khóa của người nhận
    iv: toBase64(iv),
    ct: toBase64(ciphertext),
  };
};

// Bản mã bị sửa / hỏng, sai khóa hoặc sai người gửi → AES-GCM báo lỗi (ném ra ngoài).
// Hàm này KHÔNG biết peerPublicKey có đúng là khóa của người kia không,
// nơi gọi phải kiểm tra trước (xem tryDecrypt trong stores/useE2eeStore.ts)
export const decryptText = async (
  payload: EncryptedPayload,
  senderId: string,
  myKey: KeyPair,
  peerPublicKey: string,
): Promise<string> => {
  const { v, sk, rk } = payload;
  if (v !== E2EE_TEXT && v !== E2EE_FILE) throw new Error("Loại tin mã hóa lạ");

  const key = await getChatKey(
    myKey.privateKey,
    myKey.publicKey,
    peerPublicKey,
  );
  const plain = await subtle().decrypt(
    {
      name: "AES-GCM",
      iv: fromBase64(payload.iv),
      additionalData: buildAad(v, senderId, sk, rk),
    },
    key,
    fromBase64(payload.ct),
  );
  return new TextDecoder().decode(plain);
};

// ─── 5. Mã bảo mật (để 2 người tự so với nhau) ───────────────────────────────
// Server có thể "đánh tráo" khóa công khai: đưa khóa của chính server cho A và nói
// đó là khóa của B (tấn công người đứng giữa). Cách phát hiện: A và B so mã bảo mật
// trên 2 máy (gặp mặt, gọi video). Mã giống nhau = đúng khóa của nhau.
// Mã gồm 60 chữ số (12 nhóm 5 số), tính từ 2 khóa công khai + 2 user id.
const fingerprintDigits = async (userId: string, publicKey: string) => {
  const hash = new Uint8Array(
    await subtle().digest(
      "SHA-256",
      new Uint8Array([...utf8(userId), ...fromBase64(publicKey)]),
    ),
  );
  const groups: string[] = [];
  for (let i = 0; i < 6; i++) {
    // 5 byte → 1 số, lấy 5 chữ số cuối
    let value = 0;
    for (let j = 0; j < 5; j++) value = value * 256 + hash[i * 5 + j];
    groups.push(String(value % 100000).padStart(5, "0"));
  }
  return groups;
};

export const computeSafetyNumber = async (
  a: { userId: string; publicKey: string },
  b: { userId: string; publicKey: string },
) => {
  // sắp theo user id → 2 bên ra cùng 1 thứ tự, cùng 1 mã.
  // (so bằng dấu <, không dùng localeCompare: localeCompare phụ thuộc ngôn ngữ của máy,
  //  vd máy tiếng Đan Mạch xếp "aa" sau "z" → 2 máy ra 2 mã khác nhau)
  const [first, second] = a.userId < b.userId ? [a, b] : [b, a];
  return [
    ...(await fingerprintDigits(first.userId, first.publicKey)),
    ...(await fingerprintDigits(second.userId, second.publicKey)),
  ];
};

// ─── 6. Chữ hiện trên giao diện ──────────────────────────────────────────────

// Dòng xem trước ở sidebar / trích dẫn khi chưa giải mã được
export const ENCRYPTED_PREVIEW = "🔒 Tin nhắn đã mã hóa";

// Chữ hiện thay cho tin mã hóa chưa đọc được (ý nghĩa từng loại: types/chat.ts)
export const DECRYPT_PLACEHOLDERS: Record<DecryptError, string> = {
  loading: ENCRYPTED_PREVIEW,
  unsupported: "🔒 Trình duyệt này không đọc được tin nhắn đã mã hóa",
  locked: "🔒 Nhập mã PIN để xem tin nhắn này",
  "old-key": "🔒 Tin nhắn này được mã hóa bằng khóa cũ, máy này không xem được",
  checking: "🔒 Đang kiểm tra khóa của người gửi...",
  unverified:
    "⚠️ Không xác minh được người gửi nên Moji không hiện tin nhắn này",
  broken: "⚠️ Không thể giải mã tin nhắn này",
};

// Lỗi khi gửi tin mà chưa mã hóa được (vd chưa nhập PIN). MessageInput hiện message này
export class E2eeSendError extends Error {}
