import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    hashedPassword: {
      type: String,
      required: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    displayName: {
      type: String,
      required: true,
      trim: true,
    },
    avatarUrl: {
      type: String, // link CDN để hiển thị hình
    },
    avatarId: {
      type: String, // lưu Cloudinary public_id, dùng để xóa hình trên cloudinary
    },
    bio: {
      type: String,
      maxLength: 500,
    },
    phone: {
      type: String,
      sparse: null, // cho phép null, nhưng khi có giá trị thì không được trùng
    },
    // true = tài khoản máy (bot), ví dụ "Moji AI". Không đăng nhập được,
    // không hiện khi tìm kiếm / gợi ý kết bạn
    isBot: {
      type: Boolean,
      default: false,
    },
    // Giờ hoạt động gần nhất (lúc vào app, rồi lúc thoát app), để bạn chat thấy
    // "Hoạt động 5 phút trước". null = chưa vào app lần nào từ khi có chức năng này
    lastActiveAt: {
      type: Date,
      default: null,
    },
    // ── Mã hóa đầu cuối (E2EE) ──
    // Server chỉ giữ KHÓA CÔNG KHAI (ai cũng được xem) và 1 bản sao lưu khóa bí mật
    // ĐÃ BỊ KHÓA bằng mã PIN. Mã PIN không bao giờ được gửi lên server.
    e2ee: {
      publicKey: {
        type: String, // khóa công khai ECDH P-256 (dạng SPKI, base64). null = chưa bật
        default: null,
      },
      // các khóa công khai trước đây (mỗi lần quên PIN là 1 lần tạo khóa mới). Máy của bạn bè
      // cần danh sách này để biết tin cũ đúng là của mình, không phải tin giả mạo
      oldPublicKeys: {
        type: [String],
        default: [],
      },
      keyCreatedAt: {
        type: Date, // lần tạo / đặt lại khóa gần nhất
        default: null,
      },
      // bản sao lưu khóa bí mật, đã mã hóa AES-GCM bằng khóa sinh ra từ mã PIN
      // select: false → không bao giờ tự trả về (kể cả /users/me), chỉ trả khi mở khóa đúng PIN
      backupCiphertext: { type: String, default: null, select: false },
      backupIv: { type: String, default: null, select: false },
      // "muối" + số vòng lặp để biến PIN thành khóa (PBKDF2). Không bí mật:
      // máy mới cần 2 số này để tự tính lại khóa từ PIN người dùng nhập
      pinSalt: { type: String, default: null },
      pinIterations: { type: Number, default: 0 },
      // mã băm của "authKey" (1 nửa kết quả PBKDF2 từ PIN). Dùng để kiểm tra PIN đúng
      // trước khi trả bản sao lưu, và đếm số lần nhập sai (giống Messenger giới hạn số lần thử)
      authKeyHash: { type: String, default: null, select: false },
      // bản sao lưu còn được server khóa thêm 1 lớp bằng E2EE_BACKUP_SECRET (utils/e2eeBackup.js).
      // Đây là tên ngắn của bí mật đã dùng, null = không có lớp này
      secretId: { type: String, default: null, select: false },
      failedAttempts: { type: Number, default: 0 },
    },
  },
  {
    timestamps: true, // mongo tự động thêm 2 trường createdAt, updatedAt
  },
);

const User = mongoose.model("User", userSchema);
export default User;
