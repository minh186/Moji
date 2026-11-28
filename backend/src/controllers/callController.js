// ─── Lấy danh sách ICE servers (STUN/TURN) cho WebRTC ────────────────────────
// GET /api/calls/ice-servers
// TURN credential đọc từ biến môi trường để không lộ trong bundle frontend
export const getIceServers = async (req, res) => {
  try {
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

    return res.status(200).json({ iceServers });
  } catch (error) {
    console.error("Lỗi khi lấy ICE servers", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};
