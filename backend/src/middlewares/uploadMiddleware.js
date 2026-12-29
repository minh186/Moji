import multer from "multer";
import path from "path";
import { randomBytes } from "crypto";
import { v2 as cloudinary } from "cloudinary";

// ─── Avatar upload (1MB, crop 200×200) ────────────────────────────────────────
export const upload = multer({
  storage: multer.memoryStorage(), // lưu file trên ram thay vì ổ cứng
  limits: {
    fileSize: 1024 * 1024 * 1, // 1MB
  },
});

export const uploadImageFromBuffer = (buffer, options) => {
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: "moji_chat/avatars",
        resource_type: "image",
        transformation: [{ width: 200, height: 200, crop: "fill" }],
        ...options,
      },
      (error, result) => {
        if (error) {
          reject(error);
        } else {
          resolve(result);
        }
      },
    );

    uploadStream.end(buffer);
  });
};

// ─── Message image upload (5MB, giữ tỉ lệ gốc, tối đa 1280px) ───────────────
export const uploadMessage = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 1024 * 1024 * 5, // 5MB
  },
  fileFilter: (req, file, cb) => {
    const ALLOWED_MIME = ["image/jpeg", "image/png", "image/gif", "image/webp"];
    if (ALLOWED_MIME.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Chỉ chấp nhận ảnh JPG, PNG, GIF, WebP"), false);
    }
  },
});

export const uploadMessageImageFromBuffer = (buffer, options) => {
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: "moji_chat/messages",
        resource_type: "image",
        // Giữ nguyên tỉ lệ gốc, chỉ giới hạn kích thước tối đa
        transformation: [
          { width: 1280, height: 1280, crop: "limit", quality: "auto:good" },
        ],
        ...options,
      },
      (error, result) => {
        if (error) reject(error);
        else resolve(result);
      },
    );
    uploadStream.end(buffer);
  });
};

// ─── File đính kèm: tài liệu (10MB), video (25MB), ghi âm (5MB) ──────────────
// Muốn hỗ trợ thêm loại file thì thêm đuôi file vào đây,
// nhớ sửa cả FILE_RULES ở frontend/src/lib/attachment.ts
const DOCUMENT_EXTENSIONS = [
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
];
const VIDEO_EXTENSIONS = [".mp4", ".webm", ".mov"];
const VIDEO_MIME = ["video/mp4", "video/webm", "video/quicktime"];
const AUDIO_EXTENSIONS = [".webm", ".m4a", ".mp4", ".ogg", ".mp3", ".wav"];
const AUDIO_MIME = [
  "audio/webm",
  "audio/mp4",
  "audio/ogg",
  "audio/mpeg",
  "audio/wav",
];

// Tạo bộ lọc cho multer: cho qua nếu đuôi file HOẶC MIME type nằm trong danh sách
const createFileFilter =
  ({ extensions, mimeTypes = [], errorMessage }) =>
  (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();

    if (extensions.includes(ext) || mimeTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(errorMessage), false);
    }
  };

export const uploadFile = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 1024 * 1024 * 10, // 10MB (giới hạn file raw của gói Cloudinary miễn phí)
  },
  // Đọc tên file theo UTF-8 để giữ đúng tên tiếng Việt (mặc định multer đọc theo latin1)
  defParamCharset: "utf8",
  fileFilter: createFileFilter({
    extensions: DOCUMENT_EXTENSIONS,
    errorMessage: "Chỉ chấp nhận file PDF, Word, Excel, PowerPoint, TXT, ZIP, RAR",
  }),
});

export const uploadVideo = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 1024 * 1024 * 25, // 25MB
  },
  defParamCharset: "utf8",
  fileFilter: createFileFilter({
    extensions: VIDEO_EXTENSIONS,
    mimeTypes: VIDEO_MIME,
    errorMessage: "Chỉ chấp nhận video MP4, WebM, MOV",
  }),
});

export const uploadAudio = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 1024 * 1024 * 5, // 5MB (2 phút ghi âm chỉ khoảng 1-2MB)
  },
  fileFilter: createFileFilter({
    extensions: AUDIO_EXTENSIONS,
    mimeTypes: AUDIO_MIME,
    errorMessage: "File ghi âm không hợp lệ",
  }),
});

// ─── File đã mã hóa đầu cuối (chat 1-1): ảnh, video, tài liệu, ghi âm ─────────
// Máy người dùng đã mã hóa xong mới gửi lên. Server chỉ thấy các byte vô nghĩa, không biết
// bên trong là gì, nên ở đây không lọc được loại file như các hàm trên (frontend tự kiểm tra).
// Gói Cloudinary miễn phí chỉ nhận file raw tối đa 10MB, nên frontend cắt file lớn thành các
// phần 8MB, mỗi phần upload 1 lần (FILE_PART_SIZE ở frontend/src/lib/e2eeFile.ts)
export const uploadEncrypted = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 1024 * 1024 * 8 + 1024, // 8MB, dư 1KB cho IV và mã kiểm tra của AES-GCM
  },
});

// Bọc middleware của multer để trả lỗi 400 dạng JSON dễ hiểu cho frontend
// (nếu không bọc, lỗi như "file quá lớn" sẽ thành lỗi 500 trang HTML của Express)
export const handleUpload = (multerMiddleware) => (req, res, next) => {
  multerMiddleware(req, res, (error) => {
    if (!error) return next();

    if (
      error instanceof multer.MulterError &&
      error.code === "LIMIT_FILE_SIZE"
    ) {
      return res
        .status(400)
        .json({ message: "File vượt quá dung lượng cho phép" });
    }

    return res
      .status(400)
      .json({ message: error.message || "Upload file thất bại" });
  });
};

// Bỏ dấu tiếng Việt và ký tự đặc biệt để làm tên file trên Cloudinary
// ví dụ: "Báo cáo tuần 1.docx" -> "Bao_cao_tuan_1"
const toSafeFileName = (fileName) =>
  path
    .parse(fileName)
    .name.normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // bỏ dấu
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^a-zA-Z0-9_-]+/g, "_") // ký tự lạ -> "_"
    .replace(/^_+|_+$/g, "")
    .slice(0, 60) || "file";

// Upload tài liệu lên Cloudinary dạng "raw" (giữ nguyên file gốc, không xử lý gì)
export const uploadMessageFileFromBuffer = (buffer, originalName) => {
  // File raw phải có đuôi file trong public_id thì link tải về mới đúng định dạng.
  // Thêm chuỗi ngẫu nhiên để 2 file trùng tên không ghi đè lên nhau
  const ext = path.extname(originalName).toLowerCase();
  const randomId = randomBytes(4).toString("hex"); // ví dụ "9f86d081"
  const publicId = `${toSafeFileName(originalName)}_${randomId}${ext}`;

  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: "moji_chat/files",
        resource_type: "raw",
        public_id: publicId,
      },
      (error, result) => {
        if (error) reject(error);
        else resolve(result);
      },
    );
    uploadStream.end(buffer);
  });
};

// Upload 1 phần của file đã mã hóa đầu cuối. Tên trên Cloudinary là chuỗi ngẫu nhiên:
// tên thật của file cũng là bí mật, nằm trong tin nhắn đã mã hóa
export const uploadEncryptedFromBuffer = (buffer) => {
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: "moji_chat/encrypted",
        resource_type: "raw",
        public_id: randomBytes(16).toString("hex"),
      },
      (error, result) => {
        if (error) reject(error);
        else resolve(result);
      },
    );
    uploadStream.end(buffer);
  });
};

// Upload video hoặc ghi âm lên Cloudinary.
// Cloudinary xếp file âm thanh chung nhóm "video" nên cả 2 dùng resource_type "video"
export const uploadMessageMediaFromBuffer = (buffer, folder) => {
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: `moji_chat/${folder}`, // "videos" hoặc "voices"
        resource_type: "video",
      },
      (error, result) => {
        if (error) reject(error);
        else resolve(result);
      },
    );
    uploadStream.end(buffer);
  });
};

// Tạo link của video/ghi âm theo định dạng mong muốn, Cloudinary tự chuyển đổi
// ở lần đầu có người mở link. Ví dụ: "mp4" cho video, "mp3" cho ghi âm,
// "jpg" để lấy ảnh bìa (1 khung hình) của video
export const getMediaUrl = (publicId, format) =>
  cloudinary.url(publicId, {
    resource_type: "video",
    format,
    secure: true,
    urlAnalytics: false, // bỏ đuôi thống kê "?_a=..." mà Cloudinary tự thêm vào link
  });
