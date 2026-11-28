import { isAiConfigured } from "../libs/gemini.js";
import { isOwnImageUrl, normalizeAttachment } from "../utils/messageHelper.js";

// ─── Kiểm tra tin nhắn gửi cho Moji AI ───────────────────────────────────────
const MAX_LENGTH = 2000; // câu hỏi dài tối đa 2000 ký tự

export const AI_NOT_CONFIGURED =
  "Moji AI chưa được bật (thiếu GEMINI_API_KEY trong backend/.env)";

// Câu hỏi gồm chữ, có thể kèm 1 ảnh HOẶC 1 tin nhắn thoại (frontend upload ảnh,
// ghi âm lên Cloudinary trước, giống tin nhắn thường, rồi gửi link lên đây).
// Hợp lệ thì để câu hỏi đã làm sạch vào req.aiQuestion cho controller dùng
export const checkAiMessage = (req, res, next) => {
  if (!isAiConfigured()) {
    return res.status(503).json({ message: AI_NOT_CONFIGURED });
  }

  const { content, imgUrl, attachment } = req.body ?? {};
  const text = typeof content === "string" ? content.trim() : "";

  if (text.length > MAX_LENGTH) {
    return res
      .status(400)
      .json({ message: `Câu hỏi dài tối đa ${MAX_LENGTH} ký tự` });
  }

  // server sẽ tự tải ảnh về để gửi cho AI → chỉ nhận ảnh nằm trên Cloudinary của app
  if (imgUrl && !isOwnImageUrl(imgUrl)) {
    return res.status(400).json({ message: "Ảnh không hợp lệ" });
  }

  const voice = normalizeAttachment(attachment);
  if (attachment && voice?.type !== "audio") {
    return res
      .status(400)
      .json({ message: "Moji AI chỉ nhận ảnh và tin nhắn thoại" });
  }

  if (imgUrl && voice) {
    return res.status(400).json({
      message: "Mỗi câu hỏi chỉ gửi kèm được 1 ảnh hoặc 1 tin nhắn thoại",
    });
  }

  if (!text && !imgUrl && !voice) {
    return res
      .status(400)
      .json({ message: "Bạn hãy nhập câu hỏi cho Moji AI" });
  }

  req.aiQuestion = { content: text, imgUrl: imgUrl || null, attachment: voice };
  next();
};

// ─── Giới hạn số lần hỏi AI ──────────────────────────────────────────────────
// Gói miễn phí của Gemini có giới hạn số lượt mỗi phút / mỗi ngày, dùng chung cho
// CẢ app. Nên mỗi người:
// - chỉ hỏi được 1 câu mỗi lúc (AI trả lời xong mới hỏi tiếp)
// - tối đa MAX_PER_MINUTE câu mỗi phút
// Lưu trong RAM (giống trạng thái cuộc gọi), khởi động lại server thì mất, không sao.
const MAX_PER_MINUTE = 10;
const busyUsers = new Set(); // những user đang chờ AI trả lời
const recentRequests = new Map(); // userId → các mốc thời gian hỏi trong 1 phút qua

// Giữ chỗ cho 1 câu hỏi của user (dùng chung cho chat riêng với AI và gọi @Moji AI
// trong nhóm). Trả về câu báo lỗi nếu lúc này chưa được hỏi, null nếu được
// (lúc đó user bị đánh dấu "đang chờ AI", AI trả lời xong nhớ gọi releaseAiSlot)
export const takeAiSlot = (userId) => {
  const id = userId.toString();

  if (busyUsers.has(id)) {
    return "Moji AI đang trả lời câu trước, bạn đợi chút nhé!";
  }

  const now = Date.now();
  const times = (recentRequests.get(id) ?? []).filter((t) => now - t < 60_000);
  if (times.length >= MAX_PER_MINUTE) {
    return "Bạn hỏi nhanh quá, nghỉ một phút rồi hỏi tiếp nhé!";
  }

  times.push(now);
  recentRequests.set(id, times);
  busyUsers.add(id);
  return null;
};

export const aiRateLimit = (req, res, next) => {
  const error = takeAiSlot(req.user._id);
  if (error) {
    return res.status(429).json({ message: error });
  }
  next();
};

// Controller gọi hàm này khi AI trả lời xong (hoặc bị lỗi) để user hỏi tiếp được
export const releaseAiSlot = (userId) => {
  busyUsers.delete(userId.toString());
};
