import { getCloudflareIceServers } from "../libs/cloudflareTurn.js";

// STUN miễn phí của Google + TURN cố định (TURN_URLS...) nếu có trong .env.
// Dùng khi Cloudflare TURN chưa cấu hình, đã chạm giới hạn tháng, hoặc bị lỗi.
const getFallbackIceServers = () => {
  const iceServers = [
    {
      urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"],
    },
  ];

  // TURN là tuỳ chọn: chỉ thêm khi đã cấu hình trong .env
  if (process.env.TURN_URLS) {
    iceServers.push({
      urls: process.env.TURN_URLS.split(",").map((url) => url.trim()),
      username: process.env.TURN_USERNAME,
      credential: process.env.TURN_CREDENTIAL,
    });
  }

  return iceServers;
};

// ─── Lấy danh sách ICE servers (STUN/TURN) cho WebRTC ────────────────────────
// GET /api/calls/ice-servers
// TURN credential đọc từ biến môi trường để không lộ trong bundle frontend
export const getIceServers = async (req, res) => {
  try {
    // Ưu tiên Cloudflare TURN; nhận về null thì dùng danh sách dự phòng
    const iceServers =
      (await getCloudflareIceServers()) ?? getFallbackIceServers();

    return res.status(200).json({ iceServers });
  } catch (error) {
    console.error("Lỗi khi lấy ICE servers", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};
