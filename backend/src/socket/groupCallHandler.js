import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import { isUserBusy } from "../utils/callManager.js";
import {
  MAX_GROUP_CALL_MEMBERS,
  addMember,
  createGroupCall,
  findGroupCallBySocketId,
  getGroupCall,
  isUserInGroupCall,
  removeGroupCall,
  removeMember,
  updateMemberMedia,
} from "../utils/groupCallManager.js";
import {
  emitNewMessage,
  updateConversationAfterCreateMessage,
} from "../utils/messageHelper.js";

const CALL_TYPES = ["audio", "video"];

// thông tin 1 người trong phòng gửi cho client (kèm trạng thái mic / camera)
const toMemberPayload = (userId, member) => ({
  _id: userId,
  displayName: member.displayName,
  avatarUrl: member.avatarUrl,
  isMicOn: member.isMicOn,
  isCameraOn: member.isCameraOn,
});

// gọi mà sau 60s vẫn không ai vào thì tính là cuộc gọi nhỡ
const ALONE_TIMEOUT_MS = 60 * 1000;

// payload của "group-call:status" (memberCount = 0 nghĩa là đã kết thúc)
// endReason chỉ có khi memberCount = 0:
// "ended" (mọi người đã rời) | "missed" (hết 60s không ai vào) | "cancelled" (người gọi huỷ)
const buildStatus = (room, isNew = false, endReason = null) => ({
  conversationId: room.conversationId,
  callType: room.callType,
  memberCount: room.members.size,
  startedBy: room.startedBy,
  isNew,
  endReason,
});

// báo cho cả nhóm (room của conversation) biết tình trạng cuộc gọi
const emitStatus = (io, room, isNew = false, endReason = null) => {
  io.to(room.conversationId).emit(
    "group-call:status",
    buildStatus(room, isNew, endReason),
  );
};

// ─── Lưu lịch sử cuộc gọi nhóm thành 1 tin nhắn ─────────────────────────────────
const saveGroupCallMessage = async (io, room, endReason) => {
  try {
    const conversation = await Conversation.findById(room.conversationId);
    if (!conversation) return;

    const answered = !!room.answeredAt;

    let status = "completed";
    if (!answered) status = endReason === "cancelled" ? "cancelled" : "missed";

    const message = await Message.create({
      conversationId: room.conversationId,
      senderId: room.startedBy._id,
      content: null,
      imgUrl: null,
      call: {
        callType: room.callType,
        status,
        duration: answered
          ? Math.round((Date.now() - room.answeredAt) / 1000)
          : 0,
        isGroup: true,
        participantCount: room.maxMembers,
      },
    });

    updateConversationAfterCreateMessage(
      conversation,
      message,
      room.startedBy._id,
    );
    await conversation.save();

    emitNewMessage(io, conversation, message);
  } catch (error) {
    console.error("Lỗi khi lưu lịch sử cuộc gọi nhóm", error);
  }
};

// ─── Kết thúc hẳn cuộc gọi: xoá phòng, báo cả nhóm, lưu lịch sử ───────────────
const endGroupCall = async (io, conversationId, endReason = "ended") => {
  const room = removeGroupCall(conversationId);
  if (!room) return;

  room.members.clear();
  emitStatus(io, room, false, endReason); // memberCount = 0
  await saveGroupCallMessage(io, room, endReason);
};

// ─── 1 người rời phòng (bấm Rời hoặc mất kết nối) ────────────────────────────
const leaveGroupCall = async (io, room, userId) => {
  removeMember(room, userId);

  if (room.members.size === 0) {
    // chưa ai vào mà người gọi đã rời → coi là huỷ (giống call:cancel của 1-1)
    const reason = room.answeredAt ? "ended" : "cancelled";
    await endGroupCall(io, room.conversationId, reason);
    return;
  }

  // báo những người còn lại đóng kết nối với người vừa rời
  room.members.forEach((member) => {
    io.to(member.socketId).emit("group-call:member-left", {
      conversationId: room.conversationId,
      userId,
    });
  });

  emitStatus(io, room);
};

// gửi các cuộc gọi đang diễn ra cho socket vừa kết nối (vd: user vừa F5)
export const sendOngoingGroupCalls = (socket, conversationIds) => {
  conversationIds.forEach((id) => {
    const room = getGroupCall(id);
    if (room) socket.emit("group-call:status", buildStatus(room));
  });
};

export const registerGroupCallHandlers = (io, socket) => {
  const user = socket.user;
  const userId = user._id.toString();
  const me = {
    _id: userId,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl ?? null,
  };

  // ── Bắt đầu hoặc tham gia cuộc gọi nhóm ──────────────────────────────────────
  // Payload: { conversationId, callType, isMicOn, isCameraOn }
  // ack: { ok: true, callType, members } | { ok: false, reason }
  socket.on("group-call:join", async (payload, ack) => {
    const reply = typeof ack === "function" ? ack : () => {};

    try {
      const { conversationId, callType, isMicOn, isCameraOn } = payload ?? {};
      if (!conversationId) return reply({ ok: false, reason: "invalid" });

      // chỉ thành viên của conversation nhóm mới được vào
      const conversation = await Conversation.findById(conversationId).lean();
      const memberIds =
        conversation?.participants.map((p) => p.userId.toString()) ?? [];

      if (
        !conversation ||
        conversation.type !== "group" ||
        !memberIds.includes(userId)
      ) {
        return reply({ ok: false, reason: "invalid" });
      }

      // đang gọi 1-1, hoặc đang ở cuộc gọi nhóm khác (kể cả ở tab khác)
      if (isUserBusy(userId) || isUserInGroupCall(userId)) {
        return reply({ ok: false, reason: "self-busy" });
      }

      let room = getGroupCall(conversationId);
      const isNew = !room;

      if (isNew) {
        if (!CALL_TYPES.includes(callType)) {
          return reply({ ok: false, reason: "invalid" });
        }

        room = createGroupCall({ conversationId, callType, startedBy: me });

        // không ai vào sau 60s → kết thúc, lưu là cuộc gọi nhỡ
        room.timeoutId = setTimeout(() => {
          if (!room.answeredAt) endGroupCall(io, conversationId, "missed");
        }, ALONE_TIMEOUT_MS);
      } else if (room.members.size >= MAX_GROUP_CALL_MEMBERS) {
        return reply({ ok: false, reason: "full" });
      }

      // những người đã ở trong phòng TRƯỚC khi mình vào → mình sẽ gửi offer cho họ
      // (kèm trạng thái mic / camera để mình biết ai đang tắt camera)
      const existingMembers = [...room.members].map(([id, member]) =>
        toMemberPayload(id, member),
      );

      addMember(room, userId, {
        socketId: socket.id,
        displayName: me.displayName,
        avatarUrl: me.avatarUrl,
        // trạng thái lúc vào phòng do client gửi kèm (không gửi thì coi như đang bật)
        isMicOn: isMicOn !== false,
        isCameraOn: room.callType === "video" && isCameraOn !== false,
      });

      // có người thứ 2 → cuộc gọi thật sự bắt đầu
      if (room.members.size === 2 && !room.answeredAt) {
        room.answeredAt = Date.now();
        clearTimeout(room.timeoutId);
      }

      // báo người trong phòng có người mới (họ sẽ chờ offer của người này)
      const newMember = toMemberPayload(userId, room.members.get(userId));
      room.members.forEach((member, id) => {
        if (id === userId) return;
        io.to(member.socketId).emit("group-call:member-joined", {
          conversationId,
          member: newMember,
        });
      });

      emitStatus(io, room, isNew);

      return reply({
        ok: true,
        callType: room.callType,
        members: existingMembers,
      });
    } catch (error) {
      console.error("Lỗi khi xử lý group-call:join", error);
      return reply({ ok: false, reason: "error" });
    }
  });

  // ── Relay WebRTC signaling tới đúng 1 người trong phòng ───────────────────────
  const relay = (event, { conversationId, to, ...data }) => {
    const room = getGroupCall(conversationId);

    // người gửi phải đang ở trong phòng, và đúng tab đã tham gia
    if (!room || room.members.get(userId)?.socketId !== socket.id) return;

    const target = room.members.get(to);
    if (!target) return;

    io.to(target.socketId).emit(event, {
      conversationId,
      from: userId,
      ...data,
    });
  };

  socket.on("group-call:offer", ({ conversationId, to, sdp } = {}) =>
    relay("group-call:offer", { conversationId, to, sdp }),
  );
  socket.on("group-call:answer", ({ conversationId, to, sdp } = {}) =>
    relay("group-call:answer", { conversationId, to, sdp }),
  );
  socket.on(
    "group-call:ice-candidate",
    ({ conversationId, to, candidate } = {}) =>
      relay("group-call:ice-candidate", { conversationId, to, candidate }),
  );

  // ── Bật / tắt mic, camera → báo những người còn lại trong phòng ───────────────
  // Payload: { conversationId, isMicOn, isCameraOn }
  // Lý do cần event này: khi tắt camera, WebRTC vẫn gửi khung hình đen,
  // bên kia không tự biết là mình đã tắt camera để hiện avatar.
  socket.on(
    "group-call:media-state",
    ({ conversationId, isMicOn, isCameraOn } = {}) => {
      const room = getGroupCall(conversationId);
      if (!room || room.members.get(userId)?.socketId !== socket.id) return;
      if (typeof isMicOn !== "boolean" || typeof isCameraOn !== "boolean") {
        return;
      }

      // lưu lại để người vào sau cũng biết (gửi kèm trong ack của group-call:join)
      updateMemberMedia(room, userId, { isMicOn, isCameraOn });

      room.members.forEach((member, id) => {
        if (id === userId) return;
        io.to(member.socketId).emit("group-call:media-state", {
          conversationId,
          userId,
          isMicOn,
          isCameraOn,
        });
      });
    },
  );

  // ── Rời cuộc gọi ────────────────────────────────────────────────────────────────────
  socket.on("group-call:leave", ({ conversationId } = {}) => {
    const room = getGroupCall(conversationId);
    if (!room || room.members.get(userId)?.socketId !== socket.id) return;

    leaveGroupCall(io, room, userId);
  });

  // ── Đóng tab / mất mạng = rời cuộc gọi ────────────────────────────────────────
  socket.on("disconnect", () => {
    const found = findGroupCallBySocketId(socket.id);
    if (found) leaveGroupCall(io, found.room, found.userId);
  });
};
