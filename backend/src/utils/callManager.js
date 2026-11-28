import { randomUUID } from "crypto";

// ─── Quản lý trạng thái cuộc gọi trong RAM ───────────────────────────────────
// Backend chạy 1 instance nên lưu trong Map là đủ.
// Nếu sau này chạy nhiều instance thì chuyển phần này sang Redis.

const activeCalls = new Map(); // {callId: call}
const userCalls = new Map(); // {userId: callId} — dùng để biết user có đang bận không

// tạo cuộc gọi mới (trạng thái "ringing")
export const createCall = ({
  callerId,
  calleeId,
  callerSocketId,
  conversationId,
  callType,
}) => {
  const call = {
    callId: randomUUID(),
    callerId,
    calleeId,
    callerSocketId,
    calleeSocketId: null, // gán khi callee nhận máy (callee có thể mở nhiều tab)
    conversationId,
    callType,
    status: "ringing",
    createdAt: Date.now(),
    answeredAt: null,
    timeoutId: null,
  };

  activeCalls.set(call.callId, call);
  userCalls.set(callerId, call.callId);
  userCalls.set(calleeId, call.callId);

  return call;
};

export const getCall = (callId) => activeCalls.get(callId) ?? null;

// user đang trong 1 cuộc gọi khác (đang đổ chuông hoặc đang nói chuyện)
export const isUserBusy = (userId) => userCalls.has(userId);

// callee nhận máy ở tab có socketId này
export const markCallAccepted = (callId, calleeSocketId) => {
  const call = activeCalls.get(callId);
  if (!call) return null;

  call.status = "accepted";
  call.calleeSocketId = calleeSocketId;
  call.answeredAt = Date.now();

  return call;
};

// socketId của người còn lại trong cuộc gọi (dùng để relay offer/answer/ICE)
export const getPeerSocketId = (call, socketId) => {
  if (socketId === call.callerSocketId) return call.calleeSocketId;
  if (socketId === call.calleeSocketId) return call.callerSocketId;
  return null;
};

// tìm cuộc gọi mà socket này đang tham gia (dùng khi socket disconnect)
export const findCallBySocketId = (socketId) => {
  for (const call of activeCalls.values()) {
    if (call.callerSocketId === socketId || call.calleeSocketId === socketId) {
      return call;
    }
  }
  return null;
};

// xoá cuộc gọi khỏi bộ nhớ
export const removeCall = (callId) => {
  const call = activeCalls.get(callId);
  if (!call) return null;

  clearTimeout(call.timeoutId);
  activeCalls.delete(callId);
  userCalls.delete(call.callerId);
  userCalls.delete(call.calleeId);

  return call;
};
