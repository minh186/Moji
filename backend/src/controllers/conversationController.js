import mongoose from "mongoose";
import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import User from "../models/User.js";
import Friend from "../models/Friend.js";
import { io } from "../socket/index.js";
import {
  createSystemMessage,
  emitConversationUpdated,
  findParticipant,
  formatConversation,
  formatParticipants,
  PARTICIPANT_FIELDS,
} from "../utils/conversationHelper.js";
import { buildSearchPattern } from "../utils/searchHelper.js";

export const createConversation = async (req, res) => {
  try {
    const { type, name, memberIds } = req.body;
    const userId = req.user._id;

    if (
      !type ||
      (type === "group" && !name) ||
      !memberIds ||
      !Array.isArray(memberIds) ||
      memberIds.length === 0
    ) {
      return res
        .status(400)
        .json({ message: "Tên nhóm và danh sách thành viên là bắt buộc" });
    }

    // bỏ id trùng và chính mình (checkFriendship ở route đã kiểm tra id hợp lệ)
    const uniqueMemberIds = [...new Set(memberIds.map(String))].filter(
      (id) => id !== userId.toString(),
    );

    if (uniqueMemberIds.length === 0) {
      return res
        .status(400)
        .json({ message: "Danh sách thành viên không hợp lệ" });
    }

    // biến để lưu conversation
    let conversation;

    if (type === "direct") {
      const participantId = uniqueMemberIds[0];

      // kiểm tra giữa 2 user đã có cuộc trò chuyện trực tiếp nào tồn tại chưa
      conversation = await Conversation.findOne({
        type: "direct",
        "participants.userId": { $all: [userId, participantId] },
      });

      // nếu query không có kết quả, tạo conversation mới
      if (!conversation) {
        conversation = new Conversation({
          type: "direct",
          participants: [{ userId }, { userId: participantId }],
          lastMessageAt: new Date(),
        });

        await conversation.save();
      }
    }

    // nếu type là group, tạo conversation mới
    if (type === "group") {
      conversation = new Conversation({
        type: "group",
        participants: [
          { userId },
          ...uniqueMemberIds.map((id) => ({ userId: id })),
        ], // thêm userId và các thành viên còn lại
        group: {
          name,
          createdBy: userId,
        },
        lastMessageAt: new Date(),
      });

      await conversation.save();
    }

    if (!conversation) {
      return res
        .status(400)
        .json({ message: "Conversation type không hợp lệ" });
    }

    // nếu conversation tạo xong, nạp thêm thông tin user cho các trường liên quan
    await conversation.populate([
      { path: "participants.userId", select: PARTICIPANT_FIELDS },
      { path: "seenBy", select: "displayName avatarUrl" },
      { path: "lastMessage.senderId", select: "displayName avatarUrl" },
    ]);

    const participants = formatParticipants(conversation);

    // chat direct chỉ tạo được khi 2 người là bạn bè (checkFriendship ở route)
    const formatted = {
      ...conversation.toObject(),
      participants,
      ...(type === "direct" && { isFriend: true }),
    };

    if (type === "group") {
      uniqueMemberIds.forEach((memberId) => {
        io.to(memberId).emit("new-group", formatted);
      });
    }

    // if (type === "direct") {
    //   io.to(userId).emit("new-group", formatted);
    //   io.to(memberIds[0]).emit("new-group", formatted);
    // }

    return res.status(201).json({ conversation: formatted });
  } catch (error) {
    console.error("Lỗi khi tạo conversation", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

export const getConversations = async (req, res) => {
  try {
    const userId = req.user._id;
    const conversations = await Conversation.find({
      "participants.userId": userId,
    })
      .sort({ lastMessageAt: -1, updatedAt: -1 })
      .populate({
        path: "participants.userId",
        select: PARTICIPANT_FIELDS,
      })
      .populate({
        path: "lastMessage.senderId",
        select: "displayName avatarUrl",
      })
      .populate({
        path: "seenBy",
        select: "displayName avatarUrl",
      });

    // lấy danh sách id bạn bè để biết chat direct nào vẫn còn là bạn (isFriend)
    const friendships = await Friend.find({
      $or: [{ userA: userId }, { userB: userId }],
    }).lean();
    const friendIds = new Set(
      friendships.map((f) =>
        f.userA.toString() === userId.toString()
          ? f.userB.toString()
          : f.userA.toString(),
      ),
    );

    // format lại các conversation để frontend dễ dùng
    const formatted = conversations.map((convo) => {
      // nếu participants undefine thì là [] (kèm biệt danh của từng người)
      const participants = formatParticipants(convo);

      const result = {
        ...convo.toObject(), // toObject() để giữ lại các trường có trong schema, loại bỏ các meta data không cần thiết
        unreadCounts: convo.unreadCounts || {},
        participants,
      };

      // chat direct: người còn lại có còn là bạn bè không (đã xoá bạn thì không nhắn được nữa)
      if (convo.type === "direct") {
        const other = participants.find(
          (p) => p._id?.toString() !== userId.toString(),
        );
        result.isFriend = !!other && friendIds.has(other._id.toString());
      }

      return result;
    });

    return res.status(200).json({ conversations: formatted });
  } catch (error) {
    console.error("Lỗi xảy ra khi lấy conversations", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

export const getMessages = async (req, res) => {
  try {
    const { conversationId } = req.params;
    const { limit = 50, cursor } = req.query;

    const query = { conversationId };

    // nếu có cursor(đang load thêm tin nhắn cũ), cần query các tin cũ hơn mốc thời điểm hiện tại
    if (cursor) {
      query.createdAt = { $lt: new Date(cursor) };
    }

    // truy vấn bảng message theo điều kiện trong query
    let messages = await Message.find(query)
      .sort({ createdAt: -1 }) // sắp xếp tin mới nhất trước
      .limit(Number(limit) + 1); // chuyển limit về dạng số và lấy dư 1 tin để kiểm tra còn trang tiếp không

    let nextCursor = null;

    // nếu còn trang tiếp theo: bỏ tin dư ra trước, rồi lấy tin cũ nhất CÒN LẠI làm mốc.
    // (trang sau lấy các tin cũ hơn mốc này, nên tin dư sẽ là tin đầu tiên của trang sau.
    //  Nếu lấy mốc từ tin dư thì tin dư bị bỏ sót, không bao giờ hiện ra)
    if (messages.length > Number(limit)) {
      messages.pop(); // bỏ tin dư ra
      const lastMessage = messages[messages.length - 1];
      nextCursor = lastMessage.createdAt.toISOString(); // đánh dấu vị trí phân trang tiếp theo
    }

    messages = messages.reverse(); // đảo ngược để tin mới nhất nằm ở cuối

    return res.status(200).json({ messages, nextCursor });
  } catch (error) {
    console.error("Lỗi xảy ra khi lấy messages", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// ─── Nhảy tới 1 tin nhắn cũ (bấm vào kết quả tìm kiếm) ─────────────────────────
// Khung chat chỉ tải các tin mới nhất, kéo lên mới tải tiếp tin cũ hơn.
// Muốn nhảy tới 1 tin nằm rất xa thì KHÔNG tải hết mọi tin ở giữa (chậm, tốn mạng),
// mà chỉ tải 1 đoạn quanh tin đó. Đang xem đoạn tin cũ này thì:
// - kéo lên: tải tiếp tin cũ hơn bằng getMessages như bình thường (dùng nextCursor)
// - kéo xuống: tải tiếp tin mới hơn bằng getNewerMessages (dùng newerCursor)
const MESSAGE_PAGE_DEFAULT = 20;
const MESSAGE_PAGE_MAX = 50; // không cho xin quá nhiều tin trong 1 lần

// đọc ?limit=... thành số từ 1 tới MESSAGE_PAGE_MAX (sai hoặc thiếu thì dùng mặc định)
const parseMessageLimit = (value) =>
  Math.min(
    Math.max(Number.parseInt(value, 10) || MESSAGE_PAGE_DEFAULT, 1),
    MESSAGE_PAGE_MAX,
  );

// GET /api/conversations/:conversationId/messages/around/:messageId?limit=20
// Trả về: tối đa `limit` tin cũ hơn + chính tin đó + tối đa `limit` tin mới hơn (cũ → mới)
export const getMessagesAround = async (req, res) => {
  try {
    const { messageId } = req.params;
    const conversationId = req.conversation._id;
    const limit = parseMessageLimit(req.query.limit);

    if (!mongoose.isValidObjectId(messageId)) {
      return res.status(400).json({ message: "messageId không hợp lệ" });
    }

    // chỉ tìm trong đúng cuộc trò chuyện này (không mở được tin của đoạn chat khác)
    const target = await Message.findOne({ _id: messageId, conversationId });

    if (!target) {
      return res.status(404).json({ message: "Không tìm thấy tin nhắn" });
    }

    // Lấy 2 phía cùng lúc, mỗi phía lấy dư 1 tin để biết phía đó còn tin nữa không
    const [older, newer] = await Promise.all([
      Message.find({ conversationId, createdAt: { $lt: target.createdAt } })
        .sort({ createdAt: -1 }) // các tin ngay TRƯỚC tin đó (gần nhất trước)
        .limit(limit + 1),
      Message.find({ conversationId, createdAt: { $gt: target.createdAt } })
        .sort({ createdAt: 1 }) // các tin ngay SAU tin đó (gần nhất trước)
        .limit(limit + 1),
    ]);

    // mốc để tải tiếp tin CŨ hơn (giống nextCursor của getMessages)
    let nextCursor = null;
    if (older.length > limit) {
      older.pop(); // bỏ tin dư
      nextCursor = older[older.length - 1].createdAt.toISOString();
    }

    // mốc để tải tiếp tin MỚI hơn (null = đoạn này đã tới tin mới nhất)
    let newerCursor = null;
    if (newer.length > limit) {
      newer.pop();
      newerCursor = newer[newer.length - 1].createdAt.toISOString();
    }

    // ghép lại theo thứ tự cũ → mới, giống getMessages
    const messages = [...older.reverse(), target, ...newer];

    return res.status(200).json({ messages, nextCursor, newerCursor });
  } catch (error) {
    console.error("Lỗi khi getMessagesAround", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// GET /api/conversations/:conversationId/messages/newer?after=...&limit=20
// Các tin MỚI hơn mốc `after` (dùng khi đang xem tin cũ và kéo xuống dưới), cũ → mới
export const getNewerMessages = async (req, res) => {
  try {
    const after = new Date(req.query.after);
    const limit = parseMessageLimit(req.query.limit);

    if (!req.query.after || Number.isNaN(after.getTime())) {
      return res.status(400).json({ message: "after không hợp lệ" });
    }

    const messages = await Message.find({
      conversationId: req.conversation._id,
      createdAt: { $gt: after },
    })
      .sort({ createdAt: 1 }) // các tin ngay sau mốc trước
      .limit(limit + 1); // lấy dư 1 để biết còn tin mới hơn nữa không

    let newerCursor = null;
    if (messages.length > limit) {
      messages.pop();
      newerCursor = messages[messages.length - 1].createdAt.toISOString();
    }

    return res.status(200).json({ messages, newerCursor });
  } catch (error) {
    console.error("Lỗi khi getNewerMessages", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

export const getUserConversationsForSocketIO = async (userId) => {
  try {
    const conversations = await Conversation.find(
      { "participants.userId": userId },
      { _id: 1 },
    );

    return conversations.map((c) => c._id.toString());
  } catch (error) {
    console.error("Lỗi khi fetch conversations: ", error);
    return [];
  }
};

// đánh dấu đã đọc tin nhắn
export const markAsSeen = async (req, res) => {
  try {
    const { conversationId } = req.params;
    const userId = req.user._id.toString();

    const conversation = await Conversation.findById(conversationId).lean();

    if (!conversation) {
      return res.status(404).json({ message: "Conversation không tồn tại" });
    }

    // lấy tin nhắn cuối cùng của convo
    const last = conversation.lastMessage;

    if (!last) {
      return res
        .status(200)
        .json({ message: "Không có tin nhắn để mark as seen" });
    }

    // kiểm tra người gửi cuối cùng có phải user gửi request không
    if (last.senderId.toString() === userId) {
      return res.status(200).json({ message: "Sender không cần mark as seen" });
    }

    // đánh dấu đã đọc (thêm user vào danh sách seenBy và reset số tin chưa đọc về 0)
    const updated = await Conversation.findByIdAndUpdate(
      conversationId,
      {
        $addToSet: { seenBy: userId },
        $set: { [`unreadCounts.${userId}`]: 0 },
      },
      {
        new: true,
      },
    );

    // emit sự kiện với socket io để tất cả thành viên trong cuộc hội thoại biết tin đã đọc
    io.to(conversationId).emit("read-message", {
      conversation: updated,
      lastMessage: {
        _id: updated?.lastMessage._id,
        content: updated?.lastMessage.content,
        encrypted: updated?.lastMessage.encrypted ?? null, // tin cuối đã mã hóa
        createdAt: updated?.lastMessage.createdAt,
        sender: {
          _id: updated?.lastMessage.senderId,
        },
      },
    });

    // trả response về client
    return res.status(200).json({
      message: "Marked as seen",
      seenBy: updated?.seenBy || [],
      myUnreadCount: updated?.unreadCounts[userId] || 0,
    });
  } catch (error) {
    console.error("Lỗi khi mark as seen", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// ═════════════════════════════════════════════════════════════════════════════
// MENU CHỨC NĂNG CỦA CUỘC TRÒ CHUYỆN (biệt danh, tên nhóm, thành viên, file đã gửi)
// Các route này đều chạy qua checkConversationMember → có sẵn req.conversation
// ═════════════════════════════════════════════════════════════════════════════

const NICKNAME_MAX_LENGTH = 50;
const GROUP_NAME_MAX_LENGTH = 100;

// lấy tên thật (displayName) của 1 user
const getDisplayName = async (userId) => {
  const user = await User.findById(userId).select("displayName").lean();
  return user?.displayName ?? "Người dùng Moji";
};

// ─── Đặt / xoá biệt danh của 1 thành viên ─────────────────────────────────────
// PATCH /api/conversations/:conversationId/nickname   body: { userId, nickname }
// nickname rỗng = xoá biệt danh. Ai trong cuộc trò chuyện cũng đặt được cho bất kỳ ai
// (giống Messenger), và tất cả thành viên đều thấy biệt danh mới.
export const updateNickname = async (req, res) => {
  try {
    const conversation = req.conversation;
    const actor = req.user;
    const { userId } = req.body;
    const nickname = (req.body.nickname ?? "").toString().trim();

    if (nickname.length > NICKNAME_MAX_LENGTH) {
      return res.status(400).json({
        message: `Biệt danh không được vượt quá ${NICKNAME_MAX_LENGTH} ký tự`,
      });
    }

    const participant = userId && findParticipant(conversation, userId);

    if (!participant) {
      return res
        .status(404)
        .json({ message: "Người này không ở trong cuộc trò chuyện" });
    }

    const oldNickname = participant.nickname ?? "";

    // không có gì thay đổi thì thôi, khỏi tạo tin nhắn hệ thống
    if (oldNickname === nickname) {
      return res.status(200).json({ message: "Biệt danh không thay đổi" });
    }

    participant.nickname = nickname || null;

    // nội dung thông báo cho cả cuộc trò chuyện
    const isSelf = userId.toString() === actor._id.toString();
    const targetName = isSelf ? "" : await getDisplayName(userId);
    let content;

    if (nickname) {
      content = isSelf
        ? `${actor.displayName} đã tự đặt biệt danh là ${nickname}.`
        : `${actor.displayName} đã đặt biệt danh cho ${targetName} là ${nickname}.`;
    } else {
      content = isSelf
        ? `${actor.displayName} đã xoá biệt danh của mình.`
        : `${actor.displayName} đã xoá biệt danh của ${targetName}.`;
    }

    // createSystemMessage sẽ lưu conversation (kèm biệt danh mới) rồi gửi tin nhắn realtime
    await createSystemMessage(io, conversation, actor._id, content);
    await emitConversationUpdated(io, conversation._id);

    return res.status(200).json({ message: "Đã cập nhật biệt danh" });
  } catch (error) {
    console.error("Lỗi khi updateNickname", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// ─── Đổi tên nhóm ─────────────────────────────────────────────────────────────
// PATCH /api/conversations/:conversationId/name   body: { name }
export const renameGroup = async (req, res) => {
  try {
    const conversation = req.conversation;
    const actor = req.user;
    const name = (req.body.name ?? "").toString().trim();

    if (!name) {
      return res.status(400).json({ message: "Tên nhóm không được để trống" });
    }

    if (name.length > GROUP_NAME_MAX_LENGTH) {
      return res.status(400).json({
        message: `Tên nhóm không được vượt quá ${GROUP_NAME_MAX_LENGTH} ký tự`,
      });
    }

    if (conversation.group.name === name) {
      return res.status(200).json({ message: "Tên nhóm không thay đổi" });
    }

    conversation.group.name = name;

    await createSystemMessage(
      io,
      conversation,
      actor._id,
      `${actor.displayName} đã đổi tên nhóm thành ${name}.`,
    );
    await emitConversationUpdated(io, conversation._id);

    return res.status(200).json({ message: "Đã đổi tên nhóm" });
  } catch (error) {
    console.error("Lỗi khi renameGroup", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// ─── Thêm thành viên vào nhóm ─────────────────────────────────────────────────
// POST /api/conversations/:conversationId/members   body: { memberIds: [] }
// Thành viên nào trong nhóm cũng thêm được, nhưng chỉ thêm được BẠN BÈ của mình
// (checkFriendship ở route đã kiểm tra)
export const addMembers = async (req, res) => {
  try {
    const conversation = req.conversation;
    const actor = req.user;
    const conversationId = conversation._id.toString();

    // bỏ id trùng, id sai định dạng và người đã ở trong nhóm
    const newMemberIds = [...new Set(req.body.memberIds.map(String))].filter(
      (id) =>
        mongoose.isValidObjectId(id) && !findParticipant(conversation, id),
    );

    if (newMemberIds.length === 0) {
      return res
        .status(400)
        .json({ message: "Những người này đã ở trong nhóm rồi" });
    }

    newMemberIds.forEach((userId) => {
      conversation.participants.push({ userId, joinedAt: new Date() });
    });
    await conversation.save();

    // cho các tab đang mở của người mới vào room của nhóm (để nhận tin nhắn realtime)
    // rồi gửi cho họ cả cuộc trò chuyện để hiện lên sidebar
    const formatted = await formatConversation(conversationId);
    newMemberIds.forEach((userId) => {
      io.in(userId).socketsJoin(conversationId);
      io.to(userId).emit("added-to-group", formatted);
    });

    const newMembers = await User.find({ _id: { $in: newMemberIds } })
      .select("displayName")
      .lean();
    const names = newMembers.map((u) => u.displayName).join(", ");

    await createSystemMessage(
      io,
      conversation,
      actor._id,
      `${actor.displayName} đã thêm ${names} vào nhóm.`,
    );
    await emitConversationUpdated(io, conversationId);

    return res.status(200).json({ message: "Đã thêm thành viên" });
  } catch (error) {
    console.error("Lỗi khi addMembers", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// gỡ 1 người khỏi danh sách thành viên (kèm số tin chưa đọc và trạng thái đã xem)
const removeParticipant = (conversation, userId) => {
  const id = userId.toString();
  conversation.participants = conversation.participants.filter(
    (p) => p.userId.toString() !== id,
  );
  conversation.seenBy = conversation.seenBy.filter((u) => u.toString() !== id);
  conversation.unreadCounts.delete(id);
};

// cho tất cả tab của user rời room nhóm và báo frontend xoá nhóm khỏi sidebar
const kickFromRoom = (userId, conversationId, reason) => {
  io.in(userId.toString()).socketsLeave(conversationId);
  io.to(userId.toString()).emit("removed-from-group", {
    conversationId,
    reason, // "removed" (bị xoá) | "left" (tự rời)
  });
};

// ─── Xoá thành viên khỏi nhóm (chỉ người tạo nhóm) ────────────────────────────
// DELETE /api/conversations/:conversationId/members/:memberId
export const removeMember = async (req, res) => {
  try {
    const conversation = req.conversation;
    const actor = req.user;
    const { memberId } = req.params;
    const conversationId = conversation._id.toString();

    if (memberId === actor._id.toString()) {
      return res.status(400).json({
        message: "Không thể tự xoá mình, hãy dùng chức năng Rời nhóm",
      });
    }

    if (!findParticipant(conversation, memberId)) {
      return res.status(404).json({ message: "Người này không ở trong nhóm" });
    }

    removeParticipant(conversation, memberId);

    // rời room trước, để người bị xoá không nhận các tin nhắn sau đó nữa
    kickFromRoom(memberId, conversationId, "removed");

    const memberName = await getDisplayName(memberId);
    await createSystemMessage(
      io,
      conversation,
      actor._id,
      `${actor.displayName} đã xoá ${memberName} khỏi nhóm.`,
    );
    await emitConversationUpdated(io, conversationId);

    return res.status(200).json({ message: "Đã xoá thành viên khỏi nhóm" });
  } catch (error) {
    console.error("Lỗi khi removeMember", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// ─── Rời nhóm ─────────────────────────────────────────────────────────────────
// POST /api/conversations/:conversationId/leave
// Nếu người tạo nhóm rời đi → quyền quản lý chuyển cho người vào nhóm sớm nhất còn lại.
// Nếu không còn ai → xoá luôn nhóm và tin nhắn.
export const leaveGroup = async (req, res) => {
  try {
    const conversation = req.conversation;
    const actor = req.user;
    const actorId = actor._id.toString();
    const conversationId = conversation._id.toString();

    removeParticipant(conversation, actorId);
    kickFromRoom(actorId, conversationId, "left");

    // người cuối cùng rời nhóm → xoá nhóm
    if (conversation.participants.length === 0) {
      await Message.deleteMany({ conversationId: conversation._id });
      await Conversation.findByIdAndDelete(conversation._id);
      return res.status(200).json({ message: "Đã rời nhóm" });
    }

    // người tạo nhóm rời đi → chuyển quyền cho người vào nhóm sớm nhất
    let newCreatorId = null;
    if (conversation.group.createdBy?.toString() === actorId) {
      const [earliest] = [...conversation.participants].sort(
        (a, b) => new Date(a.joinedAt) - new Date(b.joinedAt),
      );
      newCreatorId = earliest.userId;
      conversation.group.createdBy = newCreatorId;
    }

    await createSystemMessage(
      io,
      conversation,
      actor._id,
      `${actor.displayName} đã rời nhóm.`,
    );

    if (newCreatorId) {
      const newCreatorName = await getDisplayName(newCreatorId);
      await createSystemMessage(
        io,
        conversation,
        newCreatorId,
        `${newCreatorName} giờ là trưởng nhóm.`,
      );
    }

    await emitConversationUpdated(io, conversationId);

    return res.status(200).json({ message: "Đã rời nhóm" });
  } catch (error) {
    console.error("Lỗi khi leaveGroup", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// ─── Xem file phương tiện / file đã gửi trong cuộc trò chuyện ──────────────────
// GET /api/conversations/:conversationId/attachments?kind=media|file&cursor=...
// media = ảnh + video, file = tài liệu (PDF, Word...). Phân trang bằng cursor như getMessages
const ATTACHMENT_PAGE_LIMIT = 30;

const ATTACHMENT_FILTERS = {
  media: {
    $or: [
      { imgUrl: { $nin: [null, ""] } },
      { "attachment.type": { $in: ["video", "image"] } }, // image = ảnh đã mã hóa
    ],
  },
  file: { "attachment.type": "file" },
};

export const getSharedAttachments = async (req, res) => {
  try {
    const { kind = "media", cursor } = req.query;
    const filter = ATTACHMENT_FILTERS[kind];

    if (!filter) {
      return res.status(400).json({ message: "kind phải là media hoặc file" });
    }

    const query = { conversationId: req.conversation._id, ...filter };

    if (cursor) {
      query.createdAt = { $lt: new Date(cursor) };
    }

    const items = await Message.find(query)
      // encrypted: file đã mã hóa thì máy người dùng cần phần này mới mở được file
      .select("conversationId senderId imgUrl attachment encrypted createdAt")
      .sort({ createdAt: -1 }) // mới nhất trước
      .limit(ATTACHMENT_PAGE_LIMIT + 1) // lấy dư 1 để biết còn trang sau không
      .lean();

    let nextCursor = null;
    if (items.length > ATTACHMENT_PAGE_LIMIT) {
      items.pop();
      nextCursor = items[items.length - 1].createdAt.toISOString();
    }

    return res.status(200).json({ items, nextCursor });
  } catch (error) {
    console.error("Lỗi khi getSharedAttachments", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// ─── Tìm kiếm tin nhắn trong cuộc trò chuyện ──────────────────────────────────
// GET /api/conversations/:conversationId/messages/search?q=...&cursor=...
// Tìm không dấu, không phân biệt hoa thường ("an com" ra "Ăn cơm"), mới nhất trước.
// Chỉ tìm trong tin của đoạn chat này: index { conversationId, createdAt } giúp MongoDB
// chỉ phải xem tin của 1 đoạn chat chứ không xem cả database
const SEARCH_PAGE_LIMIT = 20;
const SEARCH_MIN_LENGTH = 2;
const SEARCH_MAX_LENGTH = 100;

export const searchMessages = async (req, res) => {
  try {
    const keyword = (req.query.q ?? "").toString().trim();
    const { cursor } = req.query;

    if (
      keyword.length < SEARCH_MIN_LENGTH ||
      keyword.length > SEARCH_MAX_LENGTH
    ) {
      return res.status(400).json({
        message: `Từ khoá phải dài từ ${SEARCH_MIN_LENGTH} đến ${SEARCH_MAX_LENGTH} ký tự`,
      });
    }

    if (cursor && Number.isNaN(new Date(cursor).getTime())) {
      return res.status(400).json({ message: "cursor không hợp lệ" });
    }

    const query = {
      conversationId: req.conversation._id,
      isSystem: { $ne: true }, // bỏ qua thông báo hệ thống (đổi tên nhóm, đặt biệt danh...)
      isRecalled: { $ne: true }, // bỏ qua tin đã thu hồi
      content: { $regex: buildSearchPattern(keyword), $options: "i" },
    };

    if (cursor) {
      query.createdAt = { $lt: new Date(cursor) };
    }

    const items = await Message.find(query)
      .select("senderId content createdAt")
      .sort({ createdAt: -1 }) // mới nhất trước
      .limit(SEARCH_PAGE_LIMIT + 1) // lấy dư 1 để biết còn trang sau không
      .lean();

    let nextCursor = null;
    if (items.length > SEARCH_PAGE_LIMIT) {
      items.pop();
      nextCursor = items[items.length - 1].createdAt.toISOString();
    }

    return res.status(200).json({ items, nextCursor });
  } catch (error) {
    console.error("Lỗi khi searchMessages", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// ─── Các tin nhắn đã ghim ─────────────────────────────────────────────────────
// GET /api/conversations/:conversationId/pinned
// Ghim gần nhất đứng đầu. Trả về cả tin nhắn để hiện đúng như trong khung chat
const PINNED_LIMIT = 100;

export const getPinnedMessages = async (req, res) => {
  try {
    const messages = await Message.find({
      conversationId: req.conversation._id,
      pinnedAt: { $ne: null },
    })
      .sort({ pinnedAt: -1 })
      .limit(PINNED_LIMIT)
      .lean();

    return res.status(200).json({ messages });
  } catch (error) {
    console.error("Lỗi khi getPinnedMessages", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};
