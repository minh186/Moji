export type CallType = "audio" | "video";

// idle: không có cuộc gọi
// outgoing: đang gọi đi, chờ người kia nhận
// incoming: có cuộc gọi đến, đang đổ chuông
// connecting: đã nhận máy, đang thiết lập kết nối WebRTC
// in-call: đang nói chuyện
export type CallStatus =
  | "idle"
  | "outgoing"
  | "incoming"
  | "connecting"
  | "in-call";

// lý do kết thúc cuộc gọi (server gửi kèm "call:ended")
export type CallEndReason =
  | "hangup"
  | "rejected"
  | "cancelled"
  | "missed"
  | "disconnect"
  | "failed";

// lý do server từ chối "call:invite"
export type CallInviteError =
  | "invalid"
  | "not-friend"
  | "self-busy"
  | "offline"
  | "busy"
  | "error";

export interface CallPeer {
  _id: string;
  displayName: string;
  avatarUrl?: string | null;
}

// thông tin cuộc gọi lưu trong Message (lịch sử cuộc gọi)
export interface CallInfo {
  callType: CallType;
  status: "completed" | "missed" | "rejected" | "cancelled";
  duration: number; // giây
  isGroup?: boolean;
  participantCount?: number;
}

// ─── Payload socket ──────────────────────────────────────────────────────────
export interface CallInviteAck {
  ok: boolean;
  callId?: string;
  reason?: CallInviteError;
}

export interface IncomingCallPayload {
  callId: string;
  conversationId: string;
  callType: CallType;
  caller: CallPeer;
}

export interface CallIdPayload {
  callId: string;
}

export interface CallEndedPayload {
  callId: string;
  reason: CallEndReason;
}

export interface CallSdpPayload {
  callId: string;
  sdp: RTCSessionDescriptionInit;
}

export interface CallIceCandidatePayload {
  callId: string;
  candidate: RTCIceCandidateInit;
}

export interface IceServersResponse {
  iceServers: RTCIceServer[];
}

// ─── Gọi nhóm ───────────────────────────────────────────────────────────────────────
// idle: không ở cuộc gọi nhóm nào
// joining: đang xin quyền mic/camera và chờ server cho vào
// in-call: đã ở trong phòng (có thể đang chờ người khác vào)
export type GroupCallStatus = "idle" | "joining" | "in-call";

export type GroupCallJoinError = "invalid" | "self-busy" | "full" | "error";

// 1 người trong cuộc gọi nhóm: thông tin cơ bản + trạng thái mic / camera
export interface GroupCallMember extends CallPeer {
  isMicOn: boolean;
  isCameraOn: boolean;
}

export interface GroupCallJoinAck {
  ok: boolean;
  callType?: CallType;
  members?: GroupCallMember[]; // những người đã ở trong phòng trước mình
  reason?: GroupCallJoinError;
}

export interface GroupCallStatusPayload {
  conversationId: string;
  callType: CallType;
  memberCount: number; // 0 = cuộc gọi đã kết thúc
  startedBy: CallPeer;
  isNew: boolean; // true = vừa bắt đầu, cần đổ chuông
  endReason?: "ended" | "missed" | "cancelled" | null; // chỉ có khi memberCount = 0
}

export interface GroupCallMemberJoinedPayload {
  conversationId: string;
  member: GroupCallMember;
}

export interface GroupCallMemberLeftPayload {
  conversationId: string;
  userId: string;
}

export interface GroupCallMediaStatePayload {
  conversationId: string;
  userId: string; // người vừa bật/tắt mic hoặc camera
  isMicOn: boolean;
  isCameraOn: boolean;
}

export interface GroupCallSdpPayload {
  conversationId: string;
  from: string; // userId người gửi
  sdp: RTCSessionDescriptionInit;
}

export interface GroupCallIceCandidatePayload {
  conversationId: string;
  from: string;
  candidate: RTCIceCandidateInit;
}
