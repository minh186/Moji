import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import { isFriend } from "../middlewares/friendMiddleware.js";
import {
  createCall,
  findCallBySocketId,
  getCall,
  getPeerSocketId,
  isUserBusy,
  markCallAccepted,
  removeCall,
} from "../utils/callManager.js";
import {
  emitNewMessage,
  updateConversationAfterCreateMessage,
} from "../utils/messageHelper.js";
import { isUserOnline } from "./index.js";
import { isUserInGroupCall } from "../utils/groupCallManager.js";

// thời gian đổ chuông tối đa trước khi tính là cuộc gọi nhỡ
const CALL_TIMEOUT_MS = 30 * 1000;

const CALL_TYPES = ["audio", "video"];

// ─── Lưu lịch sử cuộc gọi thành 1 tin nhắn trong conversation ───────────────
const saveCallMessage = async (io, call, status, duration) => {
  try {
    const conversation = await Conversation.findById(call.conversationId);
    if (!conversation) return;

    const message = await Message.create({
      conversationId: call.conversationId,
      senderId: call.callerId,
      content: null,
      imgUrl: null,
      call: { callType: call.callType, status, duration },
    });

    updateConversationAfterCreateMessage(conversation, message, call.callerId);
    await conversation.save();

    emitNewMessage(io, conversation, message);
  } catch (error) {
    console.error("Lỗi khi lưu lịch sử cuộc gọi", error);
  }
};

// ─── Kết thúc cuộc gọi: xoá khỏi bộ nhớ, báo 2 bên, lưu lịch sử ─────────────
// reason: "hangup" | "rejected" | "cancelled" | "missed" | "disconnect" | "failed"
const finishCall = async (io, callId, reason) => {
  const call = removeCall(callId);
  if (!call) return;

  // gửi tới personal room của cả 2 để tắt chuông ở mọi tab
  io.to(call.callerId).to(call.calleeId).emit("call:ended", { callId, reason });

  // xác định trạng thái để lưu lịch sử
  let status;
  let duration = 0;

  if (call.answeredAt) {
    status = "completed";
    duration = Math.round((Date.now() - call.answeredAt) / 1000);
  } else if (reason === "rejected") {
    status = "rejected";
  } else if (reason === "cancelled") {
    status = "cancelled";
  } else {
    status = "missed";
  }

  await saveCallMessage(io, call, status, duration);
};

export const registerCallHandlers = (io, socket) => {
  const user = socket.user;
  const userId = user._id.toString();

  // ── Caller bắt đầu gọi ─────────────────────────────────────────────────────
  // Payload: { conversationId, calleeId, callType }
  // ack: { ok: true, callId } | { ok: false, reason }
  socket.on("call:invite", async (payload, ack) => {
    const reply = typeof ack === "function" ? ack : () => {};

    try {
      const { conversationId, calleeId, callType } = payload ?? {};

      if (!conversationId || !calleeId || !CALL_TYPES.includes(callType)) {
        return reply({ ok: false, reason: "invalid" });
      }

      if (calleeId === userId) {
        return reply({ ok: false, reason: "invalid" });
      }

      // chỉ gọi được trong cuộc trò chuyện direct mà cả 2 đều là thành viên
      const conversation = await Conversation.findById(conversationId).lean();
      const memberIds =
        conversation?.participants.map((p) => p.userId.toString()) ?? [];

      if (
        !conversation ||
        conversation.type !== "direct" ||
        !memberIds.includes(userId) ||
        !memberIds.includes(calleeId)
      ) {
        return reply({ ok: false, reason: "invalid" });
      }

      if (!(await isFriend(userId, calleeId))) {
        return reply({ ok: false, reason: "not-friend" });
      }

      if (isUserBusy(userId) || isUserInGroupCall(userId)) {
        return reply({ ok: false, reason: "self-busy" });
      }

      if (!isUserOnline(calleeId)) {
        return reply({ ok: false, reason: "offline" });
      }

      if (isUserBusy(calleeId) || isUserInGroupCall(calleeId)) {
        return reply({ ok: false, reason: "busy" });
      }

      const call = createCall({
        callerId: userId,
        calleeId,
        callerSocketId: socket.id,
        conversationId,
        callType,
      });

      // hết thời gian đổ chuông mà không ai nhận → cuộc gọi nhỡ
      call.timeoutId = setTimeout(() => {
        finishCall(io, call.callId, "missed");
      }, CALL_TIMEOUT_MS);

      // đổ chuông ở mọi tab của callee
      io.to(calleeId).emit("call:incoming", {
        callId: call.callId,
        conversationId,
        callType,
        caller: {
          _id: userId,
          displayName: user.displayName,
          avatarUrl: user.avatarUrl ?? null,
        },
      });

      return reply({ ok: true, callId: call.callId });
    } catch (error) {
      console.error("Lỗi khi xử lý call:invite", error);
      return reply({ ok: false, reason: "error" });
    }
  });

  // ── Callee nhận máy ────────────────────────────────────────────────────────
  socket.on("call:accept", ({ callId } = {}) => {
    const call = getCall(callId);
    if (!call || call.status !== "ringing" || call.calleeId !== userId) return;

    clearTimeout(call.timeoutId);
    markCallAccepted(callId, socket.id);

    io.to(call.callerSocketId).emit("call:accepted", { callId });
    // tắt chuông ở các tab khác của callee
    socket.to(userId).emit("call:answered-elsewhere", { callId });
  });

  // ── Callee từ chối ─────────────────────────────────────────────────────────
  socket.on("call:reject", ({ callId } = {}) => {
    const call = getCall(callId);
    if (!call || call.status !== "ringing" || call.calleeId !== userId) return;

    finishCall(io, callId, "rejected");
  });

  // ── Caller huỷ khi callee chưa nhận ────────────────────────────────────────
  socket.on("call:cancel", ({ callId } = {}) => {
    const call = getCall(callId);
    if (!call || call.status !== "ringing" || call.callerId !== userId) return;

    finishCall(io, callId, "cancelled");
  });

  // ── Một trong 2 bên kết thúc cuộc gọi đang diễn ra ─────────────────────────
  socket.on("call:end", ({ callId, reason } = {}) => {
    const call = getCall(callId);
    if (!call || !getPeerSocketId(call, socket.id)) return;

    finishCall(io, callId, reason === "failed" ? "failed" : "hangup");
  });

  // ── Relay WebRTC signaling tới đúng tab của người còn lại ──────────────────
  const relay = (event, data) => {
    const call = getCall(data?.callId);
    if (!call || call.status !== "accepted") return;

    const peerSocketId = getPeerSocketId(call, socket.id);
    if (!peerSocketId) return;

    io.to(peerSocketId).emit(event, data);
  };

  socket.on("call:offer", ({ callId, sdp } = {}) =>
    relay("call:offer", { callId, sdp }),
  );
  socket.on("call:answer", ({ callId, sdp } = {}) =>
    relay("call:answer", { callId, sdp }),
  );
  socket.on("call:ice-candidate", ({ callId, candidate } = {}) =>
    relay("call:ice-candidate", { callId, candidate }),
  );

  // ── Socket mất kết nối khi đang trong cuộc gọi ─────────────────────────────
  socket.on("disconnect", () => {
    const call = findCallBySocketId(socket.id);
    if (!call) return;

    // caller rời đi khi đang đổ chuông → coi như huỷ
    const reason = call.status === "ringing" ? "cancelled" : "disconnect";
    finishCall(io, call.callId, reason);
  });
};
