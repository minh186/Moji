import api from "@/lib/axios";
import type { IceServersResponse } from "@/types/call";

export const callService = {
  // Lấy danh sách STUN/TURN server để tạo RTCPeerConnection
  async getIceServers(): Promise<RTCIceServer[]> {
    const res = await api.get<IceServersResponse>("/calls/ice-servers");
    return res.data.iceServers;
  },
};
