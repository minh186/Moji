import { Server } from "socket.io";
import http from "http";
import express from "express";
import User from "../models/User.js";
import { socketAuthMiddleware } from "../middlewares/socketMiddleware.js";
import { getUserConversationsForSocketIO } from "../controllers/conversationController.js";
import { registerCallHandlers } from "./callHandler.js";
import {
  registerGroupCallHandlers,
  sendOngoingGroupCalls,
} from "./groupCallHandler.js";
import { registerTypingHandlers } from "./typingHandler.js";

const app = express();

const server = http.createServer(app);

// tạo socket server
const io = new Server(server, {
  cors: {
    origin: process.env.CLIENT_URL,
    credentials: true,
  },
});

io.use(socketAuthMiddleware);

// lưu danh sách user đang online
// key là userId dạng string, value là Set các socketId (1 user có thể mở nhiều tab)
const onlineUsers = new Map(); // {userId: Set<socketId>}

// kiểm tra user có đang online không
const isUserOnline = (userId) => onlineUsers.has(userId.toString());

// Ghi giờ hoạt động gần nhất của 1 người vào database.
// Nơi gọi không chờ (await) nên phải bắt lỗi ngay ở đây, lỗi không ai bắt sẽ làm tắt server
const saveLastActive = async (userId, lastActiveAt) => {
  try {
    // timestamps: false → giữ nguyên updatedAt, vì đây không phải là sửa hồ sơ
    await User.updateOne(
      { _id: userId },
      { lastActiveAt },
      { timestamps: false },
    );
  } catch (error) {
    console.error("Lỗi khi lưu giờ hoạt động", error);
  }
};

// socket lắng nghe sự kiện kết nối
io.on("connection", async (socket) => {
  const user = socket.user;
  const userId = user._id.toString();

  // Chạy trước MỌI sự kiện client gửi lên: dữ liệu là null thì đổi thành {}.
  // Các hàm xử lý bên dưới viết dạng ({ callId } = {}) => ..., giá trị mặc định {}
  // chỉ dùng khi KHÔNG gửi gì (undefined), còn gửi null thì lệnh lấy callId bị lỗi.
  // Lỗi trong hàm xử lý socket không ai bắt → cả server Node.js bị tắt,
  // tức là chỉ 1 người gửi null là mọi người đều mất kết nối.
  socket.use((packet, next) => {
    for (let i = 1; i < packet.length; i++) {
      if (packet[i] === null) packet[i] = {};
    }
    next();
  });

  //   console.log(`${user.displayName} online với socket ${socket.id}`);
  // thêm user vào danh sách online
  if (!onlineUsers.has(userId)) {
    onlineUsers.set(userId, new Set());
  }
  onlineUsers.get(userId).add(socket.id);

  // thông báo cho client biết có người mới online
  io.emit("online-users", Array.from(onlineUsers.keys()));

  // Lưu giờ ngay từ lúc vào app: lỡ server bị tắt đột ngột (không kịp chạy hàm
  // "disconnecting" ở dưới) thì vẫn còn giờ này để hiện
  saveLastActive(userId, new Date());

  // ── Thoát app: đóng tab, đăng xuất, mất mạng ──
  // Phải đăng ký TRƯỚC lệnh await bên dưới. Nếu đăng ký sau, ai vào rồi thoát ngay
  // trong lúc server còn chờ database thì không có hàm nào chạy → bị tính là online mãi.
  // Dùng "disconnecting" (chạy ngay trước "disconnect") vì lúc này socket vẫn còn ở trong
  // các phòng chat, nhờ vậy biết cần báo cho ai.
  socket.on("disconnecting", () => {
    // xóa socket khỏi map, user chỉ offline khi không còn tab nào kết nối
    const sockets = onlineUsers.get(userId);
    sockets?.delete(socket.id);
    if (sockets?.size === 0) {
      onlineUsers.delete(userId);

      // báo giờ thoát cho những người có chung đoạn chat → họ thấy "Hoạt động ... trước"
      const lastActiveAt = new Date();
      socket
        .to([...socket.rooms])
        .emit("user-offline", { userId, lastActiveAt });
      saveLastActive(userId, lastActiveAt);
    }
    // cập nhật lại danh sách online
    io.emit("online-users", Array.from(onlineUsers.keys()));
    console.log(`socket disconnected: ${socket.id}`);
  });

  // lấy danh sách conversation id của user
  const conversationIds = await getUserConversationsForSocketIO(user._id);
  // cho user join vào từng room tương ứng
  conversationIds.forEach((id) => {
    socket.join(id);
  });

  sendOngoingGroupCalls(socket, conversationIds);

  // khi user tạo coversation mới ở frontend thì server sẽ join vào phòng này
  socket.on("join-conversation", (conversationId) => {
    socket.join(conversationId);
  });

  socket.join(userId);

  // các sự kiện gọi thoại / video (WebRTC signaling)
  registerCallHandlers(io, socket);

  registerGroupCallHandlers(io, socket);

  // "đang nhập..." khi có người đang gõ tin nhắn
  registerTypingHandlers(io, socket);
});

export { io, app, server, isUserOnline };
