import type { CallType } from "@/types/call";

// STUN dự phòng khi không lấy được ICE servers từ backend
export const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
];

// Xin quyền và lấy stream micro (+ camera nếu là cuộc gọi video)
export const getLocalStream = (
  callType: CallType,
  quality: "high" | "low" = "high",
) =>
  navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
    video:
      callType !== "video"
        ? false
        : quality === "high"
          ? {
              width: { ideal: 1280 },
              height: { ideal: 720 },
              facingMode: "user",
            }
          : {
              width: { ideal: 640 },
              height: { ideal: 360 },
              frameRate: { max: 24 },
              facingMode: "user",
            },
  });

export const createPeerConnection = (iceServers: RTCIceServer[]) =>
  new RTCPeerConnection({ iceServers });

// Dừng toàn bộ track để tắt đèn camera / micro
export const stopStream = (stream: MediaStream | null) => {
  stream?.getTracks().forEach((track) => track.stop());
};
