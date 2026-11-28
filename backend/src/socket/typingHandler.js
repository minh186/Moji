// ─── "Đang nhập..." ──────────────────────────────────────────────────────────
// Khi 1 người đang gõ tin nhắn, báo cho các thành viên khác trong đoạn chat.
// Chỉ chuyển tiếp qua socket, không lưu gì vào database.
//
// Client gửi lên:
//   "typing"      { conversationId }  đang gõ (gõ liên tục thì vài giây gửi lại 1 lần)
//   "stop-typing" { conversationId }  ngừng gõ / đã gửi tin / xoá hết chữ / rời đoạn chat
// Server gửi cho các thành viên khác: cùng tên sự kiện, kèm { conversationId, userId }

// Socket chỉ ở trong room của những đoạn chat mà user là thành viên
// (lúc kết nối server cho vào room, bị xoá khỏi nhóm thì server cho ra khỏi room)
// → có trong room thì mới được báo "đang nhập" cho đoạn chat đó
const isInConversation = (socket, conversationId) =>
  typeof conversationId === "string" && socket.rooms.has(conversationId);

export const registerTypingHandlers = (io, socket) => {
  const userId = socket.user._id.toString();

  socket.on("typing", (payload) => {
    const conversationId = payload?.conversationId;
    if (!isInConversation(socket, conversationId)) return;

    // socket.to(room): gửi cho mọi người trong room, trừ chính socket đang gõ
    socket.to(conversationId).emit("typing", { conversationId, userId });
  });

  socket.on("stop-typing", (payload) => {
    const conversationId = payload?.conversationId;
    if (!isInConversation(socket, conversationId)) return;

    socket.to(conversationId).emit("stop-typing", { conversationId, userId });
  });
};
