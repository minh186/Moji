import { create } from "zustand";
import { toast } from "sonner";
import { callService } from "@/services/callService";
import {
  createPeerConnection,
  DEFAULT_ICE_SERVERS,
  getLocalStream,
  stopStream,
} from "@/lib/webrtc";
import { ringtone } from "@/lib/ringtone";
import type { CallState } from "@/types/store";
import type {
  CallEndReason,
  CallInviteAck,
  CallInviteError,
} from "@/types/call";
import { useSocketStore } from "./useSocketStore";
import { useGroupCallStore } from "./useGroupCallStore";

// RTCPeerConnection và ICE candidate chờ xử lý không đưa vào state
// (không cần render lại UI khi chúng thay đổi)
let peerConnection: RTCPeerConnection | null = null;
let pendingCandidates: RTCIceCandidateInit[] = [];

const INVITE_ERROR_MESSAGES: Record<CallInviteError, string> = {
  invalid: "Không thể thực hiện cuộc gọi này",
  "not-friend": "Bạn chỉ có thể gọi cho bạn bè",
  "self-busy": "Bạn đang trong một cuộc gọi khác",
  offline: "Người này hiện không trực tuyến",
  busy: "Người này đang bận trong cuộc gọi khác",
  error: "Lỗi hệ thống, vui lòng thử lại",
};

// thông báo cho user khi cuộc gọi kết thúc (không có nghĩa là không cần báo)
const END_REASON_MESSAGES: Partial<Record<CallEndReason, string>> = {
  rejected: "Người nhận đã từ chối cuộc gọi",
  missed: "Không có người trả lời",
  disconnect: "Cuộc gọi bị gián đoạn do mất kết nối",
  failed: "Không thể kết nối cuộc gọi",
};

const initialState = {
  status: "idle" as const,
  callId: null,
  callType: null,
  conversationId: null,
  peer: null,
  localStream: null,
  remoteStream: null,
  isMicOn: true,
  isCameraOn: true,
  startedAt: null,
};

const getSocket = () => useSocketStore.getState().socket;

export const useCallStore = create<CallState>((set, get) => {
  // dọn dẹp toàn bộ tài nguyên của cuộc gọi và về trạng thái idle
  const cleanup = () => {
    ringtone.stop();
    peerConnection?.close();
    peerConnection = null;
    pendingCandidates = [];
    stopStream(get().localStream);
    set(initialState);
  };

  // tạo RTCPeerConnection, gắn stream local và các event handler
  const setupPeerConnection = async () => {
    let iceServers = DEFAULT_ICE_SERVERS;
    try {
      iceServers = await callService.getIceServers();
    } catch (error) {
      console.error("Lỗi khi lấy ICE servers, dùng STUN mặc định", error);
    }

    // cuộc gọi đã kết thúc trong lúc chờ lấy ICE servers
    if (get().status === "idle") return null;

    const pc = createPeerConnection(iceServers);
    peerConnection = pc;

    const { localStream } = get();
    localStream
      ?.getTracks()
      .forEach((track) => pc.addTrack(track, localStream));

    // gửi ICE candidate cho người bên kia qua server
    pc.onicecandidate = (event) => {
      const { callId } = get();
      if (event.candidate && callId) {
        getSocket()?.emit("call:ice-candidate", {
          callId,
          candidate: event.candidate.toJSON(),
        });
      }
    };

    // nhận stream audio/video của người bên kia
    pc.ontrack = (event) => {
      set({ remoteStream: event.streams[0] ?? new MediaStream([event.track]) });
    };

    pc.onconnectionstatechange = () => {
      if (peerConnection !== pc) return;

      if (pc.connectionState === "connected" && !get().startedAt) {
        set({ status: "in-call", startedAt: Date.now() });
      }

      if (pc.connectionState === "failed") {
        const { callId } = get();
        getSocket()?.emit("call:end", { callId, reason: "failed" });
        toast.error(END_REASON_MESSAGES.failed);
        cleanup();
      }
    };

    return pc;
  };

  // thêm các ICE candidate đến sớm (trước khi có remote description)
  const flushPendingCandidates = async () => {
    const pc = peerConnection;
    if (!pc) return;

    const candidates = pendingCandidates;
    pendingCandidates = [];

    for (const candidate of candidates) {
      await pc.addIceCandidate(candidate);
    }
  };

  return {
    ...initialState,

    // ── Caller bấm nút gọi ───────────────────────────────────────────────────
    startCall: async (conversationId, peer, callType) => {
      const socket = getSocket();

      if (
        get().status !== "idle" ||
        useGroupCallStore.getState().status !== "idle"
      ) {
        toast.error(INVITE_ERROR_MESSAGES["self-busy"]);
        return;
      }

      if (!socket?.connected) {
        toast.error("Mất kết nối tới máy chủ, vui lòng thử lại");
        return;
      }

      set({
        status: "outgoing",
        callType,
        conversationId,
        peer,
        isMicOn: true,
        isCameraOn: callType === "video",
      });

      try {
        const localStream = await getLocalStream(callType);

        // user đã huỷ trong lúc trình duyệt hỏi quyền
        if (get().status !== "outgoing") {
          stopStream(localStream);
          return;
        }

        set({ localStream });
      } catch (error) {
        console.error("Lỗi khi lấy micro/camera", error);
        toast.error(
          "Không truy cập được micro/camera. Hãy cấp quyền và thử lại",
        );
        cleanup();
        return;
      }

      socket.emit(
        "call:invite",
        { conversationId, calleeId: peer._id, callType },
        (res: CallInviteAck) => {
          // user đã huỷ trước khi server trả lời
          if (get().status !== "outgoing") {
            if (res.ok && res.callId) {
              socket.emit("call:cancel", { callId: res.callId });
            }
            return;
          }

          if (!res.ok || !res.callId) {
            toast.error(INVITE_ERROR_MESSAGES[res.reason ?? "error"]);
            cleanup();
            return;
          }

          set({ callId: res.callId });
          ringtone.play("outgoing");
        },
      );
    },

    // ── Callee bấm Nhận ──────────────────────────────────────────────────────
    acceptCall: async () => {
      const { status, callId, callType } = get();
      if (status !== "incoming" || !callId || !callType) return;

      ringtone.stop();
      set({ status: "connecting" });

      try {
        const localStream = await getLocalStream(callType);

        // cuộc gọi đã bị huỷ trong lúc trình duyệt hỏi quyền
        if (get().callId !== callId) {
          stopStream(localStream);
          return;
        }

        set({ localStream });
      } catch (error) {
        console.error("Lỗi khi lấy micro/camera", error);
        toast.error(
          "Không truy cập được micro/camera. Hãy cấp quyền và thử lại",
        );
        if (get().callId === callId) {
          getSocket()?.emit("call:reject", { callId });
          cleanup();
        }
        return;
      }

      // tạo peer connection trước khi báo nhận máy để sẵn sàng nhận offer
      const pc = await setupPeerConnection();
      if (pc) {
        getSocket()?.emit("call:accept", { callId });
      }
    },

    // ── Callee bấm Từ chối ───────────────────────────────────────────────────
    rejectCall: () => {
      const { status, callId } = get();
      if (status !== "incoming" || !callId) return;

      getSocket()?.emit("call:reject", { callId });
      cleanup();
    },

    // ── Kết thúc / huỷ cuộc gọi (dùng cho nút cúp máy) ───────────────────────
    endCall: () => {
      const { status, callId } = get();

      if (status === "incoming") {
        get().rejectCall();
        return;
      }

      if (callId) {
        // đang đổ chuông thì huỷ, đã nhận máy thì kết thúc
        const event = status === "outgoing" ? "call:cancel" : "call:end";
        getSocket()?.emit(event, { callId, reason: "hangup" });
      }

      cleanup();
    },

    toggleMic: () => {
      const { localStream, isMicOn } = get();
      localStream?.getAudioTracks().forEach((track) => {
        track.enabled = !isMicOn;
      });
      set({ isMicOn: !isMicOn });
    },

    toggleCamera: () => {
      const { localStream, isCameraOn } = get();
      localStream?.getVideoTracks().forEach((track) => {
        track.enabled = !isCameraOn;
      });
      set({ isCameraOn: !isCameraOn });
    },

    // ── Socket: có cuộc gọi đến ──────────────────────────────────────────────
    onIncomingCall: ({ callId, conversationId, callType, caller }) => {
      // server đã chặn khi user bận, đây chỉ là chốt chặn phụ
      if (get().status !== "idle") return;

      set({
        status: "incoming",
        callId,
        callType,
        conversationId,
        peer: caller,
        isMicOn: true,
        isCameraOn: callType === "video",
      });
      ringtone.play("incoming");
    },

    // ── Socket: callee đã nhận máy → caller tạo offer ────────────────────────
    onCallAccepted: async ({ callId }) => {
      if (get().callId !== callId || get().status !== "outgoing") return;

      ringtone.stop();
      set({ status: "connecting" });

      try {
        const pc = await setupPeerConnection();
        if (!pc) return;

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        getSocket()?.emit("call:offer", { callId, sdp: offer });
      } catch (error) {
        console.error("Lỗi khi tạo offer", error);
        getSocket()?.emit("call:end", { callId, reason: "failed" });
        toast.error(END_REASON_MESSAGES.failed);
        cleanup();
      }
    },

    // ── Socket: đã nhận máy ở tab/thiết bị khác ──────────────────────────────
    onAnsweredElsewhere: ({ callId }) => {
      if (get().callId !== callId || get().status !== "incoming") return;

      toast.info("Cuộc gọi đã được nhận trên thiết bị khác");
      cleanup();
    },

    // ── Socket: callee nhận offer → trả answer ───────────────────────────────
    onOffer: async ({ callId, sdp }) => {
      const pc = peerConnection;
      if (get().callId !== callId || !pc) return;

      try {
        await pc.setRemoteDescription(sdp);
        await flushPendingCandidates();

        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        getSocket()?.emit("call:answer", { callId, sdp: answer });
      } catch (error) {
        console.error("Lỗi khi xử lý offer", error);
        getSocket()?.emit("call:end", { callId, reason: "failed" });
        toast.error(END_REASON_MESSAGES.failed);
        cleanup();
      }
    },

    // ── Socket: caller nhận answer ───────────────────────────────────────────
    onAnswer: async ({ callId, sdp }) => {
      const pc = peerConnection;
      if (get().callId !== callId || !pc) return;

      try {
        await pc.setRemoteDescription(sdp);
        await flushPendingCandidates();
      } catch (error) {
        console.error("Lỗi khi xử lý answer", error);
      }
    },

    // ── Socket: nhận ICE candidate của người bên kia ─────────────────────────
    onIceCandidate: async ({ callId, candidate }) => {
      const pc = peerConnection;
      if (get().callId !== callId || !pc) return;

      // chưa có remote description thì để dành, thêm sau
      if (!pc.remoteDescription) {
        pendingCandidates.push(candidate);
        return;
      }

      try {
        await pc.addIceCandidate(candidate);
      } catch (error) {
        console.error("Lỗi khi thêm ICE candidate", error);
      }
    },

    // ── Socket: cuộc gọi kết thúc (bên kia cúp, từ chối, nhỡ, mất kết nối) ───
    onCallEnded: ({ callId, reason }) => {
      const { callId: currentCallId, status, peer } = get();
      if (currentCallId !== callId) return;

      if (status === "incoming") {
        // phía người nhận: chỉ báo khi lỡ cuộc gọi
        if (reason === "missed" || reason === "cancelled") {
          toast.info(`Cuộc gọi nhỡ từ ${peer?.displayName ?? "bạn bè"}`);
        }
      } else {
        const message = END_REASON_MESSAGES[reason];
        if (message) toast.info(message);
      }

      cleanup();
    },

    // ── Socket bị ngắt: server đã tự kết thúc cuộc gọi ───────────────────────
    onSocketDisconnected: () => {
      if (get().status === "idle") return;

      toast.error(END_REASON_MESSAGES.disconnect);
      cleanup();
    },
  };
});
