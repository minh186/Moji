import type { Socket } from "socket.io-client";
import type {
  E2eeDialogMode,
  E2eeStatus,
  MyE2eeInfo,
  MyKeys,
  PeerKeys,
} from "./e2ee";
import type {
  Attachment,
  Conversation,
  EncryptedPayload,
  LastMessage,
  ConversationUpdatedPayload,
  Message,
  MessageSearchPage,
  MessageUpdatedPayload,
  SharedAttachmentKind,
  SharedAttachmentPage,
} from "./chat";
import type { Friend, FriendRequest, User, UserSuggestion } from "./user";
import type {
  CallEndedPayload,
  CallIceCandidatePayload,
  CallIdPayload,
  CallPeer,
  CallSdpPayload,
  CallStatus,
  CallType,
  GroupCallIceCandidatePayload,
  GroupCallMediaStatePayload,
  GroupCallMember,
  GroupCallMemberJoinedPayload,
  GroupCallMemberLeftPayload,
  GroupCallSdpPayload,
  GroupCallStatus,
  GroupCallStatusPayload,
  IncomingCallPayload,
} from "./call";

// ─── Data shapes cho profile update ──────────────────────────────────────────

// Payload gửi lên server (chỉ các field được phép sửa)
export interface UpdateProfileData {
  displayName: string;
  bio?: string;
  phone?: string;
}

// Payload nhận từ socket "profile-updated" (broadcast tới contacts)
export interface ProfileUpdatePayload {
  userId: string;
  displayName: string;
  bio?: string | null;
  phone?: string | null;
  avatarUrl?: string | null;
}

// ─── Auth ────────────────────────────────────────────────────────────────────
export interface AuthState {
  accessToken: string | null;
  user: User | null;
  loading: boolean;

  setAccessToken: (accessToken: string) => void;
  setUser: (user: User) => void;
  clearState: () => void;

  signUp: (
    username: string,
    password: string,
    email: string,
    firstName: string,
    lastName: string,
  ) => Promise<boolean>; // true = đăng ký thành công

  signIn: (username: string, password: string) => Promise<boolean>; // true = đăng nhập thành công
  signOut: () => Promise<void>;
  fetchMe: () => Promise<void>;
  refresh: () => Promise<void>;
}

// ─── Theme ───────────────────────────────────────────────────────────────────
export interface ThemeState {
  isDark: boolean;
  toggleTheme: () => void;
  setTheme: (dark: boolean) => void;
}

// ─── Chat ────────────────────────────────────────────────────────────────────
// Tin nhắn mà khung chat cần cuộn tới
export interface JumpTarget {
  conversationId: string;
  messageId: string | null; // null = cuộn xuống cuối (tin mới nhất)
}

// Tin nhắn đang được trả lời (hiện thanh "Đang trả lời ..." trên ô nhập)
export interface ReplyTarget {
  conversationId: string;
  message: Message;
}

export interface ChatState {
  conversations: Conversation[];
  messages: Record<
    string,
    {
      items: Message[];
      hasMore: boolean; // infinite-scroll
      nextCursor?: string | null; // phân trang
      // 2 field dưới chỉ dùng khi đang xem 1 đoạn tin cũ (nhảy tới từ kết quả tìm kiếm)
      hasNewer?: boolean; // còn tin MỚI hơn chưa tải → kéo xuống để tải tiếp
      newerCursor?: string | null; // mốc để tải tiếp tin mới hơn
    }
  >;
  jumpTarget: JumpTarget | null; // ChatWindowBody thấy có giá trị thì cuộn tới tin đó
  // "đang nhập...": id đoạn chat → id những người đang gõ trong đoạn chat đó
  typingUsers: Record<string, string[]>;
  replyTarget: ReplyTarget | null; // tin đang trả lời (bấm nút ↩ ở 1 tin nhắn)
  // các tin đã ghim của từng đoạn chat: id đoạn chat → danh sách (ghim gần nhất trước)
  pinnedMessages: Record<string, Message[]>;
  activeConversationId: string | null; // lưu id của cuộc trò chuyện đang mở
  convoLoading: boolean; // theo dõi trạng thái request
  messageLoading: boolean;
  loading: boolean;
  reset: () => void;

  setActiveConversation: (id: string | null) => void;
  fetchConversations: () => Promise<void>;
  fetchMessages: (conversationId?: string) => Promise<void>;
  sendDirectMessage: (
    recipientId: string,
    content: string,
    imgUrl?: string,
    attachment?: Attachment,
    conversationId?: string, // không truyền thì dùng cuộc trò chuyện đang mở
    replyToId?: string, // id tin nhắn đang trả lời
  ) => Promise<void>;
  sendGroupMessage: (
    conversationId: string,
    content: string,
    imgUrl?: string,
    attachment?: Attachment,
    replyToId?: string, // id tin nhắn đang trả lời
  ) => Promise<void>;

  // add message
  addMessage: (message: Message) => Promise<void>;
  // update convo
  // chỉ cần _id + những field thay đổi, các field khác giữ nguyên
  updateConversation: (
    conversation: Partial<Conversation> & { _id: string },
  ) => void;

  markAsSeen: () => Promise<void>;
  addConvo: (convo: Conversation) => void;
  createConversation: (
    type: "group" | "direct",
    name: string,
    memberIds: string[],
  ) => Promise<void>;
  // Cập nhật thông tin participant sau khi nhận socket "profile-updated"
  updateParticipant: (data: ProfileUpdatePayload) => void;

  // ── Menu chức năng của cuộc trò chuyện (gọi API, lỗi thì ném ra cho component báo) ──
  updateNickname: (
    conversationId: string,
    userId: string,
    nickname: string,
  ) => Promise<void>;
  renameGroup: (conversationId: string, name: string) => Promise<void>;
  addMembers: (conversationId: string, memberIds: string[]) => Promise<void>;
  removeMember: (conversationId: string, memberId: string) => Promise<void>;
  leaveGroup: (conversationId: string) => Promise<void>;
  fetchSharedAttachments: (
    conversationId: string,
    kind: SharedAttachmentKind,
    cursor?: string | null,
  ) => Promise<SharedAttachmentPage>;
  searchMessages: (
    conversationId: string,
    keyword: string,
    cursor?: string | null,
  ) => Promise<MessageSearchPage>;

  // ── Nhảy tới tin nhắn (bấm vào kết quả tìm kiếm) ──
  jumpToMessage: (conversationId: string, messageId: string) => Promise<void>;
  // đang xem đoạn tin cũ, kéo xuống dưới → tải tiếp tin mới hơn
  fetchNewerMessages: (conversationId: string) => Promise<void>;
  // nút "Về tin nhắn mới nhất"
  jumpToLatest: (conversationId: string) => Promise<void>;
  clearJumpTarget: () => void;

  // ── Tải bù những gì đã lỡ lúc mất kết nối ──
  refreshOpenChat: () => Promise<void>; // chỉ đoạn chat đang mở
  syncWithServer: () => Promise<void>; // tất cả: sidebar + mọi đoạn chat đã tải

  // ── Xử lý sự kiện socket ──
  // "conversation-updated": tên nhóm / thành viên / biệt danh thay đổi
  applyConversationUpdate: (payload: ConversationUpdatedPayload) => void;
  // "added-to-group": được thêm vào nhóm → hiện nhóm lên sidebar (không tự mở)
  receiveConvo: (convo: Conversation) => void;
  // "removed-from-group": bị xoá khỏi nhóm / đã rời nhóm → bỏ nhóm khỏi sidebar
  removeConvo: (conversationId: string) => void;
  // "friend-added" / "friend-removed": mở / khoá khung chat 1-1 với người đó
  setFriendStatus: (userId: string, isFriend: boolean) => void;
  // "user-offline": có người vừa thoát app → nhớ giờ để hiện "Hoạt động ... phút trước"
  setLastActive: (userId: string, lastActiveAt: string) => void;
  // "typing" / "stop-typing": 1 người bắt đầu / ngừng gõ trong 1 đoạn chat
  addTypingUser: (conversationId: string, userId: string) => void;
  removeTypingUser: (conversationId: string, userId: string) => void;

  // ── Cảm xúc, trả lời, thu hồi, ghim tin nhắn ──
  // bấm ↩ ở 1 tin → hiện thanh "Đang trả lời"; null = bỏ trả lời
  setReplyTarget: (target: ReplyTarget | null) => void;
  // thả cảm xúc: bấm lại đúng emoji đang thả là bỏ cảm xúc
  reactToMessage: (message: Message, emoji: string) => Promise<void>;
  recallMessage: (messageId: string) => Promise<void>;
  togglePinMessage: (message: Message) => Promise<void>;
  fetchPinnedMessages: (conversationId: string) => Promise<void>;
  // socket "message-updated" (hoặc API vừa trả về): thay tin đó trong mọi danh sách
  applyMessageUpdate: (payload: MessageUpdatedPayload) => Promise<void>;

  // ── Mã hóa đầu cuối ──
  // vừa nhập đúng PIN / khóa đổi → giải mã lại mọi tin đang có trong store
  refreshDecryption: () => Promise<void>;
}

// ─── Mã hóa đầu cuối ─────────────────────────────────────────────────────────
export interface E2eeState {
  status: E2eeStatus;
  myKeys: MyKeys | null; // khóa của mình trên máy này (gửi được tin khi status = ready)
  info: MyE2eeInfo | null; // thông tin trên server (khóa công khai, muối PIN...)
  // khóa công khai của người khác: userId → khóa
  // (null = đã hỏi server, người đó chưa bật mã hóa; không có = chưa hỏi)
  peerKeys: Record<string, PeerKeys | null>;
  dialog: E2eeDialogMode; // hộp thoại mã hóa đang mở

  init: (userId: string) => Promise<void>;
  openDialog: (dialog: E2eeDialogMode) => void;
  closeDialog: () => void;
  // 4 hàm dưới trả về null nếu thành công, hoặc câu báo lỗi để hộp thoại hiện ra
  createKeys: (userId: string, pin: string) => Promise<string | null>;
  unlockWithPin: (userId: string, pin: string) => Promise<string | null>;
  changePin: (oldPin: string, newPin: string) => Promise<string | null>;
  resetPin: (newPin: string) => Promise<string | null>; // quên PIN, máy này còn khóa

  ensurePeerKeys: (peerId: string, force?: boolean) => Promise<PeerKeys | null>;
  acceptPeerKeyChange: (peerId: string) => Promise<void>;
  onKeyChanged: (payload: {
    userId: string;
    publicKey: string;
  }) => Promise<void>;

  encryptForPeer: (
    peerId: string,
    text: string,
    v?: number, // text là chữ (mặc định) hay thông tin của 1 file
  ) => Promise<EncryptedPayload | null>;
  // file gửi cho người này có phải mã hóa không (hỏi trước khi upload)
  mustEncryptFor: (peerId: string) => Promise<boolean>;
  handleSendError: (error: unknown, peerId: string) => Promise<boolean>;
  decryptMessage: (message: Message) => Promise<Message>;
  decryptMessages: (messages: Message[]) => Promise<Message[]>;
  decryptLastMessage: <T extends LastMessage | null | undefined>(
    conversationId: string,
    lastMessage: T,
  ) => Promise<T>;
  decryptConversations: (
    conversations: Conversation[],
  ) => Promise<Conversation[]>;

  reset: () => void;
  clearDevice: (userId?: string) => Promise<void>;
}

// ─── Moji AI ─────────────────────────────────────────────────────────────────
export interface AiState {
  // câu trả lời AI đang viết dần: id cuộc trò chuyện → chữ đã nhận được tới giờ
  streamingText: Record<string, string>;
  sending: boolean; // đang gửi câu hỏi lên server

  fetchAiConversation: () => Promise<void>;
  // câu hỏi có thể kèm 1 ảnh hoặc 1 tin nhắn thoại (đã upload lên Cloudinary)
  sendAiMessage: (
    content: string,
    imgUrl?: string,
    attachment?: Attachment,
  ) => Promise<void>;
  appendStream: (conversationId: string, delta: string) => void;
  clearStream: (conversationId: string) => void;
  onAiError: (payload: {
    conversationId?: string; // không có: lỗi không dính tới câu trả lời đang viết nào
    askerId?: string; // người đã hỏi (chỉ người đó thấy thông báo lỗi)
    message: string;
  }) => void;
  onSocketDisconnected: () => void;
  reset: () => void;
}

// ─── Socket ──────────────────────────────────────────────────────────────────
export interface SocketState {
  socket: Socket | null;
  onlineUsers: string[];
  connectSocket: () => void;
  disconnectSocket: () => void;
  // mình đang gõ / ngừng gõ trong 1 đoạn chat → báo cho người khác qua socket
  startTyping: (conversationId: string) => void;
  stopTyping: (conversationId: string) => void;
}

// ─── Call ────────────────────────────────────────────────────────────────────
export interface CallState {
  status: CallStatus;
  callId: string | null;
  callType: CallType | null;
  conversationId: string | null;
  peer: CallPeer | null; // người ở đầu dây bên kia
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  isMicOn: boolean;
  isCameraOn: boolean;
  startedAt: number | null; // thời điểm kết nối thành công (để tính thời lượng)

  // hành động của user
  startCall: (
    conversationId: string,
    peer: CallPeer,
    callType: CallType,
  ) => Promise<void>;
  acceptCall: () => Promise<void>;
  rejectCall: () => void;
  endCall: () => void;
  toggleMic: () => void;
  toggleCamera: () => void;

  // xử lý sự kiện socket
  onIncomingCall: (payload: IncomingCallPayload) => void;
  onCallAccepted: (payload: CallIdPayload) => Promise<void>;
  onAnsweredElsewhere: (payload: CallIdPayload) => void;
  onOffer: (payload: CallSdpPayload) => Promise<void>;
  onAnswer: (payload: CallSdpPayload) => Promise<void>;
  onIceCandidate: (payload: CallIceCandidatePayload) => Promise<void>;
  onCallEnded: (payload: CallEndedPayload) => void;
  onSocketDisconnected: () => void;
}

export interface GroupCallState {
  status: GroupCallStatus;
  conversationId: string | null; // nhóm đang gọi
  callType: CallType | null;
  members: Record<string, GroupCallMember>; // những người KHÁC trong phòng, key = userId
  remoteStreams: Record<string, MediaStream>; // key = userId
  localStream: MediaStream | null;
  isMicOn: boolean;
  isCameraOn: boolean;
  ongoingCalls: Record<string, GroupCallStatusPayload>; // các nhóm đang có cuộc gọi, key = conversationId
  invite: GroupCallStatusPayload | null; // lời mời đang đổ chuông

  // hành động của user
  joinGroupCall: (conversationId: string, callType: CallType) => Promise<void>;
  leaveGroupCall: () => void;
  dismissInvite: () => void;
  toggleMic: () => void;
  toggleCamera: () => void;

  // xử lý sự kiện socket
  onStatus: (payload: GroupCallStatusPayload) => void;
  onMemberJoined: (payload: GroupCallMemberJoinedPayload) => void;
  onMemberLeft: (payload: GroupCallMemberLeftPayload) => void;
  onMediaState: (payload: GroupCallMediaStatePayload) => void;
  onOffer: (payload: GroupCallSdpPayload) => Promise<void>;
  onAnswer: (payload: GroupCallSdpPayload) => Promise<void>;
  onIceCandidate: (payload: GroupCallIceCandidatePayload) => Promise<void>;
  onSocketDisconnected: () => void;
}

// ─── Friend ──────────────────────────────────────────────────────────────────
export interface FriendState {
  friends: Friend[];
  loading: boolean;
  receivedList: FriendRequest[];
  sentList: FriendRequest[];
  searchByUsername: (username: string) => Promise<User | null>;
  suggestUsers: (query: string) => Promise<UserSuggestion[]>;
  addFriend: (to: string, message?: string) => Promise<string>;
  getAllFriendRequests: () => Promise<void>;
  acceptRequest: (requestId: string) => Promise<void>;
  declineRequest: (requestId: string) => Promise<void>;
  getFriends: () => Promise<void>;
  removeFriend: (friendId: string) => Promise<void>;
}

// ─── User ────────────────────────────────────────────────────────────────────
export interface UserState {
  updateAvatarUrl: (formData: FormData) => Promise<void>;
  updateProfile: (data: UpdateProfileData) => Promise<void>;
}
