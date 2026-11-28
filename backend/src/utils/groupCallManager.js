// ---- Quản lý trạng thái cuộc gọi nhóm trong RAM -----
// Mỗi conversation nhóm có tối đa 1 cuộc gọi, nên dùng conversationId làm id phòng

// mesh: mỗi người gửi video của mình cho N-1 người khác, nên giới hạn số người
export const MAX_GROUP_CALL_MEMBERS = 6;

const groupCalls = new Map(); // {conversationId: room}
const userGroupCalls = new Map(); // {userId: conversationId} - để biết user có đang
// bận không

export const getGroupCall = (conversationId) =>
  groupCalls.get(conversationId) ?? null;

export const createGroupCall = ({ conversationId, callType, startedBy }) => {
  const room = {
    conversationId,
    callType,
    startedBy, // {_id, displayName, avatarUrl} của người bắt đầu gọi
    members: new Map(), // {userId: {socketId, displayName, avatarUrl, isMicOn, isCameraOn}}
    maxMembers: 0, // số người đông nhất từng có (để ghi lịch sử)
    startedAt: Date.now(),
    answeredAt: null, // lúc có người thứ 2 vào (bắt đầu tính thời lượng)
    timeoutId: null,
  };

  groupCalls.set(conversationId, room);
  return room;
};

export const addMember = (room, userId, info) => {
  room.members.set(userId, info);
  room.maxMembers = Math.max(room.maxMembers, room.members.size);
  userGroupCalls.set(userId, room.conversationId);
};

export const removeMember = (room, userId) => {
  room.members.delete(userId);
  userGroupCalls.delete(userId);
};

// cập nhật trạng thái mic / camera của 1 người trong phòng
export const updateMemberMedia = (room, userId, { isMicOn, isCameraOn }) => {
  const member = room.members.get(userId);
  if (!member) return null;

  member.isMicOn = isMicOn;
  member.isCameraOn = isCameraOn;
  return member;
};

// xóa cả phòng (khi cuộc gọi kết thúc)
export const removeGroupCall = (conversationId) => {
  const room = groupCalls.get(conversationId);
  if (!room) return null;

  clearTimeout(room.timeoutId);
  room.members.forEach((_, userId) => userGroupCalls.delete(userId));
  groupCalls.delete(conversationId);

  return room;
};

export const isUserInGroupCall = (userId) => userGroupCalls.has(userId);

// tìm phòng mà socket này đang ở (dùng khi socket disconnect)
export const findGroupCallBySocketId = (socketId) => {
  for (const room of groupCalls.values()) {
    for (const [userId, member] of room.members) {
      if (member.socketId === socketId) return { room, userId };
    }
  }
  return null;
};
