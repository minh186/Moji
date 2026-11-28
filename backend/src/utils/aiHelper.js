import crypto from "crypto";
import bcrypt from "bcrypt";
import User from "../models/User.js";
import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import { updateConversationAfterCreateMessage } from "./messageHelper.js";

// ─── Tài khoản Moji AI ───────────────────────────────────────────────────────
// Moji AI là 1 user bình thường trong bảng User, chỉ khác là isBot = true.
// Nhờ vậy tin nhắn của AI có senderId như mọi tin khác, frontend hiện tên + avatar
// của AI mà không cần code gì đặc biệt.
const AI_BOT = {
  username: "__moji_ai__", // có dấu _ ở đầu nên người dùng không đăng ký trùng được
  email: "ai@moji.bot",
  displayName: "Moji AI",
  avatarUrl: "/moji-ai.svg", // ảnh nằm ở frontend/public/moji-ai.svg
  bio: "Trợ lý AI của Moji",
};

export const AI_WELCOME_MESSAGE =
  "Xin chào! Mình là Moji AI 👋 Bạn cứ hỏi mình bất cứ điều gì: giải thích kiến thức, gợi ý ý tưởng, dịch câu, viết tin nhắn... Bạn cũng có thể gửi ảnh hoặc ghi âm câu hỏi cho mình. Lưu ý: tin nhắn, ảnh và giọng nói của bạn được gửi tới Google Gemini để trả lời, nên đừng gửi mật khẩu, giấy tờ hay thông tin riêng tư cho mình nhé.";

// Số tin nhắn gần nhất gửi kèm cho AI để nó nhớ đang nói chuyện gì
const HISTORY_LIMIT = 20;
// Tin quá dài thì chỉ gửi phần đầu cho AI (tin nhóm không giới hạn độ dài như câu hỏi riêng)
const MAX_TEXT_LENGTH = 2000;

let cachedBot = null; // lấy 1 lần rồi nhớ luôn, không phải query lại mỗi tin nhắn

// Lấy tài khoản Moji AI, lần đầu chạy thì tự tạo
export const getAiBot = async () => {
  if (cachedBot) return cachedBot;

  let bot = await User.findOne({ isBot: true, username: AI_BOT.username });

  if (!bot) {
    // mật khẩu ngẫu nhiên không ai biết → không ai đăng nhập được vào tài khoản này
    const hashedPassword = await bcrypt.hash(
      crypto.randomBytes(32).toString("hex"),
      10,
    );
    try {
      bot = await User.create({ ...AI_BOT, hashedPassword, isBot: true });
    } catch (error) {
      // 2 request cùng tạo 1 lúc → request kia tạo trước rồi, lấy lại là được
      bot = await User.findOne({ isBot: true, username: AI_BOT.username });
      if (!bot) throw error;
    }
  }

  cachedBot = bot;
  return bot;
};

// ─── Cuộc trò chuyện với Moji AI ─────────────────────────────────────────────
// Mỗi user có đúng 1 cuộc trò chuyện type "ai" (gồm user đó và Moji AI)
const creating = new Map(); // userId → đang tạo, để 2 request cùng lúc không tạo 2 cái

const createAiConversation = async (userId, bot) => {
  const conversation = new Conversation({
    type: "ai",
    participants: [{ userId }, { userId: bot._id }],
    lastMessageAt: new Date(),
    unreadCounts: new Map(),
  });
  await conversation.save();

  // tin chào mừng đầu tiên của AI
  const welcome = await Message.create({
    conversationId: conversation._id,
    senderId: bot._id,
    content: AI_WELCOME_MESSAGE,
  });
  updateConversationAfterCreateMessage(conversation, welcome, bot._id);
  await conversation.save();

  return conversation;
};

export const getOrCreateAiConversation = async (userId) => {
  const key = userId.toString();
  const bot = await getAiBot();

  const existing = await Conversation.findOne({
    type: "ai",
    "participants.userId": userId,
  });
  if (existing) return existing;

  if (!creating.has(key)) {
    creating.set(
      key,
      createAiConversation(userId, bot).finally(() => creating.delete(key)),
    );
  }
  return creating.get(key);
};

// ─── Gọi "@Moji AI" trong nhóm chat ──────────────────────────────────────────
// Nhận cả "@moji ai", "@MojiAI"... (không phân biệt hoa thường). Phải đứng đầu tin
// hoặc sau dấu cách, để địa chỉ email như "ban@mojiai.com" không bị tính là gọi AI
const AI_MENTION_REGEX = /(^|\s)@moji\s?ai\b/i;

export const mentionsAi = (content) =>
  !!content && AI_MENTION_REGEX.test(content);

// ─── Chuẩn bị dữ liệu gửi cho AI ────────────────────────────────────────────

// "Tính cách" và luật của Moji AI.
// groupName: tên nhóm khi Moji AI được gọi bằng @Moji AI trong nhóm chat,
// null khi đang chat riêng với AI
export const buildSystemPrompt = (user, groupName = null) => {
  const lines = [
    "Bạn là Moji AI, trợ lý thân thiện trong ứng dụng nhắn tin Moji.",
  ];

  if (groupName !== null) {
    lines.push(
      `Bạn đang ở trong nhóm chat "${groupName}", ${user.displayName} vừa gọi bạn bằng @Moji AI.`,
      'Tin nhắn của các thành viên có dạng "Tên: nội dung". Hãy trả lời tin gọi bạn mới nhất, các tin khác dùng để hiểu mọi người đang nói gì.',
      "[Ảnh], [Tin nhắn thoại], [Video], [File: tên file] là thứ các thành viên đã gửi, bạn không xem được nội dung của chúng.",
    );
  } else {
    lines.push(
      `Bạn đang trò chuyện với ${user.displayName}.`,
      "Người dùng có thể gửi kèm 1 ảnh hoặc 1 tin nhắn thoại. Ảnh: xem kỹ rồi trả lời câu hỏi về ảnh, nếu không có câu hỏi thì mô tả ngắn gọn ảnh. Tin nhắn thoại: nghe rồi trả lời như thể người dùng vừa nhắn câu đó.",
      "[Ảnh], [Tin nhắn thoại], [Video], [File: tên file] trong các tin cũ là thứ người dùng đã gửi trước đó, bạn không còn xem hay nghe được. Nếu cần thì nhờ người dùng gửi lại.",
    );
  }

  lines.push(
    `Hôm nay là ${new Date().toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}.`,
    "Trả lời bằng đúng ngôn ngữ người dùng đang dùng (mặc định tiếng Việt).",
    "Trả lời ngắn gọn, dễ hiểu như đang nhắn tin, thường dưới 150 chữ, trừ khi người dùng muốn chi tiết.",
    "Không dùng định dạng Markdown (không dùng **, #, bảng). Cần liệt kê thì mỗi ý 1 dòng, bắt đầu bằng dấu -.",
    "Nếu không chắc chắn thì nói là không chắc, không bịa thông tin.",
    "Không hỏi và không yêu cầu người dùng cung cấp mật khẩu hay thông tin cá nhân nhạy cảm.",
  );

  return lines.join("\n");
};

// Định dạng ảnh Gemini xem được (app còn nhận ảnh GIF, nhưng Gemini không đọc được GIF)
const AI_IMAGE_TYPES = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

// Ảnh / tin nhắn thoại của 1 tin nhắn → { url, mimeType } để gửi cho AI xem / nghe.
// Tin không có ảnh, ghi âm thì trả về null
const getAiMedia = (m) => {
  if (m.imgUrl) {
    const ext = m.imgUrl.split(".").pop().toLowerCase(); // ".../abc.png" → "png"
    if (AI_IMAGE_TYPES[ext]) {
      return { url: m.imgUrl, mimeType: AI_IMAGE_TYPES[ext] };
    }
    // ảnh GIF: đổi đuôi link thành .jpg, Cloudinary tự đổi sang ảnh JPG (khung hình đầu tiên)
    return { url: m.imgUrl.replace(/\.\w+$/, ".jpg"), mimeType: "image/jpeg" };
  }
  if (m.attachment?.type === "audio") {
    // tin nhắn thoại luôn được lưu dạng MP3 (xem uploadMessageAudio)
    return { url: m.attachment.url, mimeType: "audio/mp3" };
  }
  return null;
};

// Ghi chú thay cho ảnh, ghi âm, video, file trong lịch sử, ví dụ "[Ảnh]".
// AI chỉ xem / nghe ảnh, ghi âm của câu hỏi mới nhất. Tin cũ hơn không gửi lại file nữa
// (lần nào gửi lại cũng tốn token), chỉ cần AI biết chỗ đó từng có 1 cái ảnh
const describeAttachment = (m) => {
  if (m.imgUrl) return "[Ảnh]";
  if (!m.attachment) return "";
  if (m.attachment.type === "audio") return "[Tin nhắn thoại]";
  if (m.attachment.type === "video") return "[Video]";
  return `[File: ${m.attachment.name || "không tên"}]`;
};

// Lấy các tin nhắn gần nhất (có chữ, ảnh hoặc file), đổi sang dạng
// [{ role, text, media }] cũ → mới.
// - isGroup: nhóm chat → mỗi tin của người dùng ghi kèm tên người gửi ("Lan: đi ăn không?")
//   để AI biết ai nói gì
// - media: ảnh / tin nhắn thoại của câu hỏi mới nhất (chỉ ở chat riêng với AI) để AI
//   xem / nghe, các lượt khác là null. Trong nhóm, AI chỉ thấy ghi chú "[Ảnh]"...
export const buildAiHistory = async (
  conversationId,
  botId,
  isGroup = false,
) => {
  const recent = await Message.find({
    conversationId,
    isSystem: { $ne: true },
    // bỏ qua tin không có gì cho AI đọc (vd tin lịch sử cuộc gọi)
    $or: [
      { content: { $nin: [null, ""] } },
      { imgUrl: { $nin: [null, ""] } },
      { attachment: { $ne: null } },
    ],
  })
    .sort({ createdAt: -1 })
    .limit(HISTORY_LIMIT)
    .populate("senderId", "displayName") // lấy tên người gửi
    .lean();

  const newest = recent[0]; // tin mới nhất (lúc này danh sách đang xếp mới → cũ)
  const history = [];
  for (const m of recent.reverse()) {
    const sender = m.senderId; // { _id, displayName }, null nếu tài khoản đã bị xoá
    const role =
      sender?._id.toString() === botId.toString() ? "assistant" : "user";

    // câu hỏi mới nhất trong chat riêng có ảnh / ghi âm → gửi chính file đó cho AI,
    // còn lại thì ghi chú "[Ảnh]"... đứng trước chữ của tin đó
    const media =
      !isGroup && role === "user" && m === newest ? getAiMedia(m) : null;
    const content = [
      media ? "" : describeAttachment(m),
      m.content?.slice(0, MAX_TEXT_LENGTH),
    ]
      .filter(Boolean)
      .join(" ");
    const text =
      isGroup && role === "user"
        ? `${sender?.displayName ?? "Ai đó"}: ${content}`
        : content;
    const last = history[history.length - 1];

    // các tin liền nhau cùng phía (người dùng / AI) thì gộp lại thành 1 lượt
    if (last && last.role === role) {
      last.text = [last.text, text].filter(Boolean).join("\n");
      if (media) last.media = media;
    } else {
      history.push({ role, text, media });
    }
  }

  // lượt đầu tiên phải là của người dùng (bỏ tin chào mừng của AI ở đầu)
  while (history.length > 0 && history[0].role === "assistant") {
    history.shift();
  }

  return history;
};
