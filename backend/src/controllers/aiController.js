import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import { io } from "../socket/index.js";
import { isAiConfigured, streamAiReply } from "../libs/gemini.js";
import {
  buildAiHistory,
  buildSystemPrompt,
  getAiBot,
  getOrCreateAiConversation,
} from "../utils/aiHelper.js";
import { formatConversation } from "../utils/conversationHelper.js";
import {
  emitNewMessage,
  updateConversationAfterCreateMessage,
} from "../utils/messageHelper.js";
import {
  AI_NOT_CONFIGURED,
  releaseAiSlot,
  takeAiSlot,
} from "../middlewares/aiMiddleware.js";

// Frontend tự tắt "đang nhập..." nếu 6 giây không nghe báo lại (TYPING_EXPIRE_MS),
// mà Gemini có lúc phải nghĩ lâu hơn thế → cứ 4 giây báo lại 1 lần, giống người thật gõ lâu
const TYPING_REPEAT_MS = 4000;

// Các nhóm đang có Moji AI trả lời. Mỗi nhóm chỉ trả lời 1 câu mỗi lúc,
// để chữ của 2 câu trả lời không bị trộn vào cùng 1 bong bóng "đang viết"
const busyGroups = new Set();

// Cho mọi tab đang mở của user vào room của cuộc trò chuyện với AI, để chắc chắn
// nhận được câu trả lời (cuộc trò chuyện vừa được tạo thì socket chưa ở trong room)
const joinAiRoom = (userId, conversationId) => {
  io.in(userId.toString()).socketsJoin(conversationId.toString());
};

// ─── Lấy cuộc trò chuyện với Moji AI ─────────────────────────────────────────
// GET /api/ai/conversation
export const getAiConversation = async (req, res) => {
  try {
    const conversation = await getOrCreateAiConversation(req.user._id);
    joinAiRoom(req.user._id, conversation._id);

    // trả về cùng dạng với GET /api/conversations để frontend dùng chung
    const formatted = await formatConversation(conversation._id);

    return res.status(200).json({ conversation: formatted });
  } catch (error) {
    console.error("Lỗi khi lấy cuộc trò chuyện Moji AI", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// Moji AI "đang nhập...": báo ngay, rồi cứ TYPING_REPEAT_MS báo lại 1 lần.
// Trả về hàm để báo "ngừng nhập" (gọi mấy lần cũng chỉ báo 1 lần)
const startBotTyping = (room, botId) => {
  const payload = { conversationId: room, userId: botId };
  io.to(room).emit("typing", payload);
  const timer = setInterval(
    () => io.to(room).emit("typing", payload),
    TYPING_REPEAT_MS,
  );

  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    io.to(room).emit("stop-typing", payload);
  };
};

// ─── AI trả lời (chạy ngầm, người hỏi không phải chờ) ────────────────────────
// conversation: cuộc trò chuyện riêng với AI, hoặc nhóm chat vừa gọi @Moji AI
// user: người vừa hỏi
// 1. báo "đang nhập..." (dùng lại sự kiện typing có sẵn, userId = id của Moji AI)
// 2. gửi lịch sử chat cho Gemini, có đoạn chữ nào thì gửi ngay đoạn đó qua socket "ai-stream"
//    (có chữ đầu tiên thì thôi "đang nhập...", frontend hiện bong bóng chữ)
// 3. trả lời xong: lưu thành tin nhắn thật của Moji AI, gửi "new-message" như mọi tin khác
// Lỗi: gửi "ai-error" (không lưu gì vào database), chỉ người hỏi thấy thông báo lỗi
const replyWithAi = async (conversation, user, bot) => {
  const conversationId = conversation._id;
  const room = conversationId.toString();
  const isGroup = conversation.type === "group";
  const stopTyping = startBotTyping(room, bot._id.toString());

  try {
    const history = await buildAiHistory(conversationId, bot._id, isGroup);

    const text = await streamAiReply({
      systemPrompt: buildSystemPrompt(
        user,
        isGroup ? (conversation.group?.name ?? "") : null,
      ),
      history,
      onText: (delta) => {
        io.to(room).emit("ai-stream", { conversationId: room, delta });
        stopTyping();
      },
    });

    const reply = await Message.create({
      conversationId,
      senderId: bot._id,
      content: text.trim(),
    });

    // lấy lại conversation mới nhất: trong lúc AI trả lời, mọi người có thể đã
    // đánh dấu đã xem, nhắn thêm tin (seenBy, unreadCounts thay đổi), dùng bản cũ sẽ ghi đè mất
    const latest = await Conversation.findById(conversationId);
    updateConversationAfterCreateMessage(latest, reply, bot._id);
    await latest.save();

    emitNewMessage(io, latest, reply);
  } catch (error) {
    console.error("Lỗi khi Moji AI trả lời:", error.message);
    // gửi cho cả cuộc trò chuyện (để ai cũng bỏ bong bóng đang viết dở nếu có),
    // askerId: frontend chỉ hiện thông báo lỗi cho người đã hỏi
    io.to(room).emit("ai-error", {
      conversationId: room,
      askerId: user._id.toString(),
      message:
        error.userMessage ?? "Moji AI đang gặp sự cố, bạn thử lại sau nhé!",
    });
  } finally {
    stopTyping();
  }
};

// ─── Gửi câu hỏi cho Moji AI ─────────────────────────────────────────────────
// POST /api/ai/messages  body: { content, imgUrl?, attachment? }
// (checkAiMessage đã kiểm tra và để câu hỏi đã làm sạch ở req.aiQuestion)
export const sendAiMessage = async (req, res) => {
  const user = req.user;
  const { content, imgUrl, attachment } = req.aiQuestion;

  try {
    const bot = await getAiBot();
    const conversation = await getOrCreateAiConversation(user._id);
    joinAiRoom(user._id, conversation._id);

    // lưu câu hỏi như 1 tin nhắn bình thường (chữ, có thể kèm 1 ảnh hoặc ghi âm)
    const message = await Message.create({
      conversationId: conversation._id,
      senderId: user._id,
      content: content || null,
      imgUrl,
      attachment,
    });

    updateConversationAfterCreateMessage(conversation, message, user._id);
    await conversation.save();
    emitNewMessage(io, conversation, message);

    // AI bắt đầu trả lời: báo "đang nhập..." ngay (trước khi trả response, để ô nhập
    // chuyển thẳng sang "Moji AI đang trả lời..."), phần còn lại chạy ngầm nên không "await".
    // Xong (kể cả lỗi) thì cho người đó hỏi câu tiếp theo
    replyWithAi(conversation, user, bot)
      .catch((error) => console.error("Lỗi replyWithAi", error))
      .finally(() => releaseAiSlot(user._id));

    return res.status(201).json({ message });
  } catch (error) {
    console.error("Lỗi khi gửi tin nhắn cho Moji AI", error);
    releaseAiSlot(user._id);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// ─── Gọi "@Moji AI" trong nhóm chat ──────────────────────────────────────────
// messageController gọi hàm này sau khi đã gửi xong 1 tin nhắn nhóm có "@Moji AI".
// Tin của người gọi vẫn được gửi bình thường. Nếu lúc này AI chưa trả lời được
// (chưa bật, nhóm đang bận, hỏi nhanh quá...) thì chỉ báo riêng cho người gọi
export const replyToGroupMention = async (conversation, user) => {
  const userId = user._id.toString();
  const groupId = conversation._id.toString();
  // gửi vào room riêng của người gọi, không kèm conversationId: không đụng tới
  // câu trả lời đang viết dở cho người khác trong nhóm
  const notifyAsker = (message) =>
    io.to(userId).emit("ai-error", { askerId: userId, message });

  if (!isAiConfigured()) return notifyAsker(AI_NOT_CONFIGURED);
  if (busyGroups.has(groupId)) {
    return notifyAsker(
      "Moji AI đang trả lời câu khác trong nhóm, bạn đợi chút nhé!",
    );
  }
  const slotError = takeAiSlot(userId);
  if (slotError) return notifyAsker(slotError);

  busyGroups.add(groupId);
  try {
    const bot = await getAiBot();
    await replyWithAi(conversation, user, bot);
  } catch (error) {
    console.error("Lỗi khi Moji AI trả lời trong nhóm", error);
    notifyAsker("Moji AI đang gặp sự cố, bạn thử lại sau nhé!");
  } finally {
    busyGroups.delete(groupId);
    releaseAiSlot(userId);
  }
};
