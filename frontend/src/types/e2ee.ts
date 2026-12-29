// ─── Mã hóa đầu cuối ────────────────────────────────────────────────────────

// 1 cặp khóa của mình trên máy này
export interface KeyPair {
  publicKey: string; // SPKI base64, ai xem cũng được
  privateKey: CryptoKey; // chỉ nằm trên máy này, muốn gửi đi thì phải khóa bằng PIN trước
}

// Khóa của mình trên máy này = khóa đang dùng + các khóa trước đây.
// Quên PIN rồi tạo khóa mới thì tin cũ vẫn cần khóa cũ mới đọc được → giữ lại trên máy
export interface MyKeys extends KeyPair {
  userId: string;
  oldKeys: KeyPair[];
  since: number; // lúc máy này có khóa lần đầu (Date.now())
}

// Khóa công khai của 1 người khác mà máy này đã ghi nhớ
export interface PeerKeys {
  publicKey: string; // khóa đang dùng (để mã hóa tin gửi cho họ)
  oldKeys: string[]; // các khóa trước đây (để nhận ra tin cũ của họ)
  changed: boolean; // khóa vừa đổi, mình chưa bấm "Đã hiểu"
  since: number; // lúc máy này thấy khóa của họ lần đầu (Date.now())
}

// GET /api/e2ee/me
export interface MyE2eeInfo {
  publicKey: string | null; // null = chưa bật mã hóa
  keyCreatedAt: string | null;
  pinSalt: string | null;
  pinIterations: number;
  attemptsLeft: number; // còn bao nhiêu lần nhập sai PIN
}

// GET /api/e2ee/keys/:userId
export interface PeerKeysInfo {
  publicKey: string | null; // null = người này chưa bật mã hóa
  oldPublicKeys: string[];
}

// PUT /api/e2ee/keys
export interface E2eeKeySetup {
  publicKey: string;
  previousPublicKey: string | null; // khóa mà máy này nghĩ là đang dùng (null = chưa bật)
  backupCiphertext: string;
  backupIv: string;
  pinSalt: string;
  pinIterations: number;
  authKey: string;
}

// POST /api/e2ee/unlock (PIN đúng)
export interface E2eeBackup {
  publicKey: string;
  backupCiphertext: string;
  backupIv: string;
}

// Trạng thái mã hóa trên máy này
// - loading: đang kiểm tra
// - off: tài khoản chưa bật mã hóa → tin gửi đi chưa được mã hóa
// - locked: tài khoản đã bật, nhưng máy này chưa có khóa đang dùng (máy mới, Safari xoá
//   dữ liệu, vừa đăng xuất, vừa tạo khóa mới ở máy khác) → phải nhập PIN
// - ready: máy này đã có khóa, đọc và gửi tin mã hóa được
// - unsupported: trình duyệt không mã hóa được, hoặc server chưa có chức năng này
export type E2eeStatus = "loading" | "off" | "locked" | "ready" | "unsupported";

// Hộp thoại mã hóa đang mở
// - setup: bật mã hóa (tạo PIN) / unlock: nhập PIN / change-pin: đổi mã PIN
// - reset-pin: quên PIN nhưng máy này còn khóa → đặt PIN mới, không mất tin cũ
// - reset: quên PIN và máy này không có khóa → tạo khóa mới
export type E2eeDialogMode =
  | "setup"
  | "unlock"
  | "change-pin"
  | "reset-pin"
  | "reset"
  | null;
