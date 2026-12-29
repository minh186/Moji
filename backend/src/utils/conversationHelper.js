import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import {
  emitNewMessage,
  updateConversationAfterCreateMessage,
} from "./messageHelper.js";

// Những field của mỗi thành viên gửi về cho frontend.
// lastActiveAt: giờ hoạt động gần nhất, để hiện "Hoạt động 5 phút trước" ở chat 1-1
export const PARTICIPANT_FIELDS = "displayName avatarUrl lastActiveAt";

// Những field của user cần lấy kèm khi trả conversation về cho frontend
export const CONVERSATION_POPULATE = [
  { path: "participants.userId", select: PARTICIPANT_FIELDS },
  { path: "seenBy", select: "displayName avatarUrl" },
  { path: "lastMessage.senderId", select: "displayName avatarUrl" },
];

// Đổi participants (đã populate) sang dạng frontend dùng:
// [{ _id, displayName, avatarUrl, lastActiveAt, joinedAt, nickname }]
export const formatParticipants = (conversation) =>
  (conversation.participants || []).map((p) => ({
    _id: p.userId?._id,
    displayName: p.userId?.displayName,
    avatarUrl: p.userId?.avatarUrl ?? null,
    lastActiveAt: p.userId?.lastActiveAt ?? null,
    joinedAt: p.joinedAt,
    nickname: p.nickname ?? null,
  }));

// Lấy conversation mới nhất từ DB kèm thông tin user, trả về dạng frontend dùng
// (dùng khi gửi cho người vừa được thêm vào nhóm)
// Lưu ý: query lại bằng .lean() thay vì populate thẳng vào document đang sửa,
// để document gốc vẫn giữ userId dạng ObjectId (các hàm khác cần userId.toString())
export const formatConversation = async (conversationId) => {
  const conversation = await Conversation.findById(conversationId)
    .populate(CONVERSATION_POPULATE)
    .lean();

  if (!conversation) return null;

  return {
    ...conversation,
    participants: formatParticipants(conversation),
  };
};

// Phần thông tin nhóm thay đổi sau khi đổi tên, đặt biệt danh, thêm/xoá thành viên...
// Gửi kèm socket "conversation-updated" để các thành viên cập nhật giao diện ngay
export const emitConversationUpdated = async (io, conversationId) => {
  const conversation = await Conversation.findById(conversationId)
    .select("group participants")
    .populate({ path: "participants.userId", select: PARTICIPANT_FIELDS })
    .lean();

  if (!conversation) return;

  io.to(conversationId.toString()).emit("conversation-updated", {
    _id: conversation._id,
    group: conversation.group ?? null,
    participants: formatParticipants(conversation),
  });
};

// Tìm participant trong conversation theo userId (null nếu không có)
export const findParticipant = (conversation, userId) =>
  conversation.participants.find(
    (p) => p.userId.toString() === userId.toString(),
  ) ?? null;

// Tạo 1 tin nhắn hệ thống (vd: "Minh đã rời nhóm") và gửi realtime cho cả nhóm
// Tin nhắn hệ thống cũng cập nhật lastMessage để sidebar hiện thông báo mới nhất
export const createSystemMessage = async (
  io,
  conversation,
  actorId,
  content,
) => {
  const message = await Message.create({
    conversationId: conversation._id,
    senderId: actorId,
    content,
    isSystem: true,
  });

  updateConversationAfterCreateMessage(conversation, message, actorId);
  await conversation.save();

  emitNewMessage(io, conversation, message);

  return message;
};
