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
import type { GroupCallState } from "@/types/store";
import type { GroupCallJoinAck, GroupCallJoinError } from "@/types/call";
import { useSocketStore } from "./useSocketStore";
import { useCallStore } from "./useCallStore";
import { useAuthStore } from "./useAuthStore";

// Mesh: mỗi người khác trong phòng = 1 RTCPeerConnection riêng (key = userId).
// Không đưa vào state vì UI không cần render lại khi chúng thay đổi.
const peerConnections = new Map<string, RTCPeerConnection>();
const pendingCandidates = new Map<string, RTCIceCandidateInit[]>();
let iceServers: RTCIceServer[] = DEFAULT_ICE_SERVERS;
let inviteTimer: ReturnType<typeof setTimeout> | null = null;

const JOIN_ERROR_MESSAGES: Record<GroupCallJoinError, string> = {
  invalid: "Không thể tham gia cuộc gọi này",
  "self-busy": "Bạn đang trong một cuộc gọi khác",
  full: "Cuộc gọi đã đủ người",
  error: "Lỗi hệ thống, vui lòng thử lại",
};

// state của 1 cuộc gọi. ongoingCalls và invite không nằm ở đây
// vì chúng phải được giữ lại sau khi cleanup()
const initialCallState = {
  status: "idle" as const,
  conversationId: null,
  callType: null,
  members: {},
  remoteStreams: {},
  localStream: null,
  isMicOn: true,
  isCameraOn: true,
};

const getSocket = () => useSocketStore.getState().socket;

export const useGroupCallStore = create<GroupCallState>((set, get) => {
  // dọn dẹp toàn bộ kết nối và về trạng thái idle
  const cleanup = () => {
    peerConnections.forEach((pc) => pc.close());
    peerConnections.clear();
    pendingCandidates.clear();
    stopStream(get().localStream);
    set(initialCallState);
  };

  // đóng kết nối với 1 người (người đó rời phòng)
  const closePeer = (userId: string) => {
    peerConnections.get(userId)?.close();
    peerConnections.delete(userId);
    pendingCandidates.delete(userId);

    set((state) => {
      const members = { ...state.members };
      const remoteStreams = { ...state.remoteStreams };
      delete members[userId];
      delete remoteStreams[userId];
      return { members, remoteStreams };
    });
  };

  // tạo kết nối tới 1 người: giống setupPeerConnection của 1-1, thêm userId
  const createPeer = (userId: string) => {
    peerConnections.get(userId)?.close(); // phòng khi còn kết nối cũ

    const pc = createPeerConnection(iceServers);
    peerConnections.set(userId, pc);

    const { localStream, conversationId } = get();
    localStream
      ?.getTracks()
      .forEach((track) => pc.addTrack(track, localStream));

    // ICE candidate của kết nối này chỉ gửi cho đúng người này
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        getSocket()?.emit("group-call:ice-candidate", {
          conversationId,
          to: userId,
          candidate: event.candidate.toJSON(),
        });
      }
    };

    // stream của người này → lưu theo userId để vẽ đúng ô
    pc.ontrack = (event) => {
      const stream = event.streams[0] ?? new MediaStream([event.track]);
      set((state) => ({
        remoteStreams: { ...state.remoteStreams, [userId]: stream },
      }));
    };

    // trong nhóm, 1 kết nối hỏng không làm hỏng cả cuộc gọi
    pc.onconnectionstatechange = () => {
      if (
        pc.connectionState === "failed" &&
        peerConnections.get(userId) === pc
      ) {
        const name = get().members[userId]?.displayName ?? "một thành viên";
        toast.error(`Không kết nối được với ${name}`);
      }
    };

    return pc;
  };

  // thêm các ICE candidate đến sớm của 1 người
  const flushPendingCandidates = async (userId: string) => {
    const pc = peerConnections.get(userId);
    const candidates = pendingCandidates.get(userId) ?? [];
    pendingCandidates.delete(userId);

    for (const candidate of candidates) {
      await pc?.addIceCandidate(candidate);
    }
  };

  // báo cho những người khác trong phòng biết mình vừa bật/tắt mic hoặc camera
  const emitMediaState = () => {
    const { status, conversationId, isMicOn, isCameraOn } = get();
    if (status !== "in-call" || !conversationId) return;

    getSocket()?.emit("group-call:media-state", {
      conversationId,
      isMicOn,
      isCameraOn,
    });
  };

  return {
    ...initialCallState,
    ongoingCalls: {},
    invite: null,

    // ── Bấm gọi (nhóm chưa có cuộc gọi) hoặc bấm Tham gia ──────────────────
    joinGroupCall: async (conversationId, callType) => {
      const socket = getSocket();

      if (
        get().status !== "idle" ||
        useCallStore.getState().status !== "idle"
      ) {
        toast.error(JOIN_ERROR_MESSAGES["self-busy"]);
        return;
      }

      if (!socket?.connected) {
        toast.error("Mất kết nối tới máy chủ, vui lòng thử lại");
        return;
      }

      get().dismissInvite();

      // nhóm đang có cuộc gọi thì theo loại của cuộc gọi đó
      const type = get().ongoingCalls[conversationId]?.callType ?? callType;

      set({
        status: "joining",
        conversationId,
        callType: type,
        isMicOn: true,
        isCameraOn: type === "video",
      });

      try {
        iceServers = await callService.getIceServers();
      } catch (error) {
        console.error("Lỗi khi lấy ICE servers, dùng STUN mặc định", error);
        iceServers = DEFAULT_ICE_SERVERS;
      }

      try {
        const localStream = await getLocalStream(type, "low");

        // user đã rời trong lúc trình duyệt hỏi quyền
        if (get().conversationId !== conversationId) {
          stopStream(localStream);
          return;
        }

        // user có thể đã bấm tắt mic/camera trong lúc trình duyệt hỏi quyền
        const { isMicOn, isCameraOn } = get();
        localStream.getAudioTracks().forEach((track) => {
          track.enabled = isMicOn;
        });
        localStream.getVideoTracks().forEach((track) => {
          track.enabled = isCameraOn;
        });

        set({ localStream });
      } catch (error) {
        console.error("Lỗi khi lấy micro/camera", error);
        toast.error(
          "Không truy cập được micro/camera. Hãy cấp quyền và thử lại",
        );
        cleanup();
        return;
      }

      // gửi kèm trạng thái mic/camera để mọi người biết ngay mình có tắt camera không
      const joinState = {
        isMicOn: get().isMicOn,
        isCameraOn: get().isCameraOn,
      };

      socket.emit(
        "group-call:join",
        { conversationId, callType: type, ...joinState },
        async (res: GroupCallJoinAck) => {
          // user đã rời trước khi server trả lời
          if (get().conversationId !== conversationId) {
            if (res.ok) socket.emit("group-call:leave", { conversationId });
            return;
          }

          if (!res.ok || !res.members) {
            toast.error(JOIN_ERROR_MESSAGES[res.reason ?? "error"]);
            cleanup();
            return;
          }

          set({
            status: "in-call",
            members: Object.fromEntries(res.members.map((m) => [m._id, m])),
          });

          // lỡ bấm tắt mic/camera trong lúc chờ server trả lời → gửi lại trạng thái mới
          if (
            get().isMicOn !== joinState.isMicOn ||
            get().isCameraOn !== joinState.isCameraOn
          ) {
            emitMediaState();
          }

          // QUY TẮC VÀNG: người mới vào gửi offer cho từng người đã ở trong phòng
          for (const member of res.members) {
            try {
              const pc = createPeer(member._id);
              const offer = await pc.createOffer();
              await pc.setLocalDescription(offer);
              socket.emit("group-call:offer", {
                conversationId,
                to: member._id,
                sdp: offer,
              });
            } catch (error) {
              console.error("Lỗi khi tạo offer", error);
            }
          }
        },
      );
    },

    // ── Bấm Rời ────────────────────────────────────────────────────────────────
    leaveGroupCall: () => {
      const { status, conversationId } = get();
      if (status === "idle") return;

      getSocket()?.emit("group-call:leave", { conversationId });
      cleanup();
    },

    // ── Tắt popup mời (bấm Bỏ qua, hết 30s, hoặc cuộc gọi đã kết thúc) ────
    dismissInvite: () => {
      if (!get().invite) return;

      if (inviteTimer) clearTimeout(inviteTimer);
      inviteTimer = null;
      ringtone.stop();
      set({ invite: null });
    },

    toggleMic: () => {
      const { localStream, isMicOn } = get();
      localStream?.getAudioTracks().forEach((track) => {
        track.enabled = !isMicOn;
      });
      set({ isMicOn: !isMicOn });
      emitMediaState();
    },

    toggleCamera: () => {
      const { localStream, isCameraOn } = get();
      localStream?.getVideoTracks().forEach((track) => {
        track.enabled = !isCameraOn;
      });
      set({ isCameraOn: !isCameraOn });
      emitMediaState();
    },

    // ── Socket: tình trạng cuộc gọi của 1 nhóm thay đổi ────────────────────────
    onStatus: (payload) => {
      const { conversationId, memberCount, startedBy, isNew } = payload;

      // 1) cập nhật danh sách nhóm đang gọi (để header hiện nút Tham gia)
      set((state) => {
        const ongoingCalls = { ...state.ongoingCalls };
        if (memberCount > 0) ongoingCalls[conversationId] = payload;
        else delete ongoingCalls[conversationId];
        return { ongoingCalls };
      });

      // 2) cuộc gọi đã kết thúc
      if (memberCount === 0) {
        // đang đổ chuông ở máy mình mà cuộc gọi kết thúc
        if (get().invite?.conversationId === conversationId) {
          get().dismissInvite();
          if (payload.endReason === "cancelled") {
            toast.info(`${startedBy.displayName} đã huỷ cuộc gọi nhóm`);
          }
        }

        // mình vẫn đang ở trong đó = server hết 60s chờ mà không ai vào
        if (
          get().conversationId === conversationId &&
          get().status !== "idle"
        ) {
          toast.info("Không có ai tham gia cuộc gọi");
          cleanup();
        }
        return;
      }

      // 3) cuộc gọi mới → đổ chuông (trừ khi mình là người gọi hoặc đang bận)
      const myId = useAuthStore.getState().user?._id;
      const busy =
        get().status !== "idle" || useCallStore.getState().status !== "idle";

      if (isNew && startedBy._id !== myId && !busy && !get().invite) {
        set({ invite: payload });
        ringtone.play("incoming");
        inviteTimer = setTimeout(() => get().dismissInvite(), 30 * 1000);
      }
    },

    // ── Socket: có người mới vào → chỉ thêm vào danh sách, chờ họ gửi offer ──
    onMemberJoined: ({ conversationId, member }) => {
      if (get().conversationId !== conversationId) return;

      set((state) => ({ members: { ...state.members, [member._id]: member } }));
    },

    // ── Socket: có người rời → đóng kết nối tới người đó ──────────────────────
    onMemberLeft: ({ conversationId, userId }) => {
      if (get().conversationId !== conversationId) return;

      closePeer(userId);
    },

    // ── Socket: 1 người trong phòng bật/tắt mic hoặc camera ──────────────────
    onMediaState: ({ conversationId, userId, isMicOn, isCameraOn }) => {
      if (get().conversationId !== conversationId) return;

      set((state) => {
        const member = state.members[userId];
        if (!member) return {};

        return {
          members: {
            ...state.members,
            [userId]: { ...member, isMicOn, isCameraOn },
          },
        };
      });
    },

    // ── Socket: người mới gửi offer cho mình → trả answer ─────────────────────
    onOffer: async ({ conversationId, from, sdp }) => {
      if (get().conversationId !== conversationId || get().status !== "in-call")
        return;

      try {
        const pc = createPeer(from);
        await pc.setRemoteDescription(sdp);
        await flushPendingCandidates(from);

        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        getSocket()?.emit("group-call:answer", {
          conversationId,
          to: from,
          sdp: answer,
        });
      } catch (error) {
        console.error("Lỗi khi xử lý offer", error);
      }
    },

    // ── Socket: người cũ trả answer cho offer của mình ─────────────────────────
    onAnswer: async ({ conversationId, from, sdp }) => {
      const pc = peerConnections.get(from);
      if (get().conversationId !== conversationId || !pc) return;

      try {
        await pc.setRemoteDescription(sdp);
        await flushPendingCandidates(from);
      } catch (error) {
        console.error("Lỗi khi xử lý answer", error);
      }
    },

    // ── Socket: ICE candidate của 1 người ──────────────────────────────────────
    onIceCandidate: async ({ conversationId, from, candidate }) => {
      if (get().conversationId !== conversationId) return;

      const pc = peerConnections.get(from);

      // chưa có kết nối hoặc chưa có remote description → để dành theo userId
      if (!pc || !pc.remoteDescription) {
        const list = pendingCandidates.get(from) ?? [];
        list.push(candidate);
        pendingCandidates.set(from, list);
        return;
      }

      try {
        await pc.addIceCandidate(candidate);
      } catch (error) {
        console.error("Lỗi khi thêm ICE candidate", error);
      }
    },

    // ── Socket bị ngắt: server đã tự cho mình rời phòng ────────────────────────
    onSocketDisconnected: () => {
      get().dismissInvite();
      set({ ongoingCalls: {} }); // kết nối lại, server sẽ gửi lại danh sách

      if (get().status === "idle") return;

      toast.error("Cuộc gọi nhóm bị gián đoạn do mất kết nối");
      cleanup();
    },
  };
});
