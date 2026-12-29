import { create } from "zustand";
import { toast } from "sonner";
import axios from "axios";
import { e2eeService } from "@/services/e2eeService";
import {
  clearChatKeyCache,
  DECRYPT_PLACEHOLDERS,
  decryptText,
  derivePinKeys,
  E2EE_FILE,
  E2EE_TEXT,
  E2eeSendError,
  ENCRYPTED_PREVIEW,
  encryptText,
  exportPrivateKey,
  generateIdentityKeys,
  importPrivateKey,
  isE2eeSupported,
  newPinSalt,
  openPrivateKey,
  PIN_ITERATIONS,
  sealPrivateKey,
  type Bytes,
} from "@/lib/e2ee";
import {
  deleteSavedKeys,
  finishDeletingKeys,
  loadMyKeys,
  loadPeerKeys,
  saveMyKeys,
  savePeerKeys,
} from "@/lib/e2eeKeyStorage";
import { getFileAddress, joinFile, parseFileSecret } from "@/lib/e2eeFile";
import { clearOpenFiles } from "@/lib/encryptedFiles";
import type { E2eeState } from "@/types/store";
import type {
  KeyPair,
  MyE2eeInfo,
  MyKeys,
  PeerKeys,
  PeerKeysInfo,
} from "@/types/e2ee";
import type {
  Attachment,
  Conversation,
  DecryptError,
  EncryptedPayload,
  LastMessage,
  Message,
} from "@/types/chat";
import { useAuthStore } from "./useAuthStore";
import { useChatStore } from "./useChatStore";
import { clearLocalSearch } from "@/lib/localSearch";
import { getOtherParticipant } from "@/lib/conversation";
import { FILE_PREVIEWS } from "@/lib/message";
import { getErrorMessage } from "@/lib/utils";

// ═════════════════════════════════════════════════════════════════════════════
// Mã hóa đầu cuối: trạng thái trên máy này + các hàm mã hóa / giải mã tin nhắn
// (phép mã hóa thật ở lib/e2ee.ts; store này lo "khi nào", "cho ai" và "có đúng người không")
//
// Nguyên tắc: KHÔNG tin hẳn vào server. Server là nơi đưa cho mình khóa công khai của bạn chat,
// nên server xấu có thể đưa khóa giả, hoặc nói "người này chưa bật mã hóa". Vì vậy máy:
// 1. ghi nhớ khóa của từng người (peerKeys), khóa đổi thì hiện cảnh báo
// 2. chỉ hiện tin nhắn khi khóa trong tin đúng là khóa đã ghi nhớ của người đó
// 3. đã từng thấy khóa của ai thì không bao giờ quay về gửi tin không mã hóa cho người đó
// ═════════════════════════════════════════════════════════════════════════════

// đã tự mở hộp thoại "Bật mã hóa" trong phiên này chưa (bấm "Để sau" thì không hỏi lại)
const SETUP_ASKED_KEY = "e2ee-setup-asked";

// lúc mở app mà mạng lỗi thì thử lại sau chừng này
const INIT_RETRY_MS = 5000;

const EMPTY_STATE = {
  status: "loading" as const,
  myKeys: null,
  info: null,
  peerKeys: {},
  dialog: null,
};

// ─── Biến dùng riêng trong file này (giao diện không cần biết) ───────────────

// Khóa công khai máy này đang gửi lên server. Server báo "khóa đã đổi" cho cả chính tab này,
// có khi tới TRƯỚC câu trả lời của API → nhờ biến này mà không tưởng nhầm máy khác đổi khóa
let savingPublicKey: string | null = null;

// Các lần gọi init xếp hàng, chạy lần lượt (vd mạng có lại đúng lúc đang mở app)
let initQueue: Promise<void> = Promise.resolve();

// Đang hỏi server khóa của ai → chỗ khác cũng cần thì chờ chung 1 câu trả lời
const askingPeers = new Map<string, Promise<void>>();

// Khóa lạ đã hỏi server mà server cũng nói không phải của người đó: "peerId|khóa"
const rejectedKeys = new Set<string>();

let refreshTimer: ReturnType<typeof setTimeout> | undefined;

// Kênh nói chuyện giữa các tab Moji đang mở trên cùng trình duyệt
const tabChannel =
  typeof BroadcastChannel === "undefined"
    ? null
    : new BroadcastChannel("moji-e2ee");

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const getMyId = () => useAuthStore.getState().user?._id;

// lỗi axios có mã (code) do server gửi kèm
const getServerCode = (error: unknown) =>
  axios.isAxiosError(error) ? error.response?.data?.code : undefined;

// Khóa này có phải của người đó không (khóa đang dùng hoặc 1 khóa trước đây)
const isKeyOf = (keys: PeerKeys | null | undefined, publicKey: string) =>
  !!keys && (keys.publicKey === publicKey || keys.oldKeys.includes(publicKey));

// Người còn lại trong đoạn chat 1-1 (undefined: chat nhóm, hoặc chưa tải đoạn chat này)
const getPeerId = (conversation?: Conversation) =>
  conversation?.type === "direct"
    ? getOtherParticipant(conversation, getMyId())?._id
    : undefined;

const findPeerId = (conversationId: string): string | undefined =>
  getPeerId(
    useChatStore.getState().conversations.find((c) => c._id === conversationId),
  );

// Tìm id người gửi của tin cuối ở sidebar (server trả về senderId đã populate,
// socket trả về senderId dạng chuỗi, frontend đổi thành sender._id)
const getLastSenderId = (lastMessage: LastMessage) => {
  const raw = lastMessage as LastMessage & {
    senderId?: string | { _id: string };
  };
  if (typeof raw.senderId === "string") return raw.senderId;
  return raw.senderId?._id ?? raw.sender?._id ?? "";
};

export const useE2eeStore = create<E2eeState>((set, get) => {
  // ═══ Khóa của mình ═════════════════════════════════════════════════════════

  // Giải mã lại mọi tin đang có trong store (sau khi khóa trên máy thay đổi)
  const refreshMessages = () => useChatStore.getState().refreshDecryption();
  // nhiều khóa tới gần như cùng lúc thì gom lại, chỉ giải mã lại 1 lần
  const refreshMessagesSoon = () => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(refreshMessages, 50);
  };

  // Máy này vừa có khóa đang dùng (vừa tạo, hoặc vừa nhập đúng PIN)
  const startUsingKey = async (userId: string, key: KeyPair) => {
    // đăng xuất trong lúc đang xử lý → không cất khóa lên máy nữa
    if (getMyId() !== userId) return;

    // khóa trước đó (nếu có) chuyển vào oldKeys để vẫn đọc được tin cũ
    const before = get().myKeys;
    const oldKeys = before
      ? [
          { publicKey: before.publicKey, privateKey: before.privateKey },
          ...before.oldKeys,
        ].filter((k) => k.publicKey !== key.publicKey)
      : [];
    const since = before?.since ?? Date.now();
    const myKeys: MyKeys = { ...key, userId, oldKeys, since };
    set({ status: "ready", myKeys, dialog: null });

    try {
      await saveMyKeys(myKeys);
      tabChannel?.postMessage({ type: "keys-changed", userId });
    } catch (error) {
      // trình duyệt không cho lưu (vd hết dung lượng): vẫn dùng được tới khi đóng trang
      console.error("Không lưu được khóa trên máy", error);
      toast.warning(
        "Trình duyệt không lưu được khóa trên máy này. Lần sau mở Moji bạn phải nhập lại mã PIN.",
      );
    }
    await refreshMessages();
  };

  // Khóa bí mật + mã PIN → bản sao lưu để gửi lên server
  const makeBackup = async (pkcs8: Bytes, pin: string, publicKey: string) => {
    const pinSalt = newPinSalt();
    const { backupKey, authKey } = await derivePinKeys(
      pin,
      pinSalt,
      PIN_ITERATIONS,
    );
    const sealed = await sealPrivateKey(pkcs8, backupKey, publicKey);
    pkcs8.fill(0); // xoá bytes khóa bí mật khỏi bộ nhớ, không cần nữa
    return { ...sealed, pinSalt, pinIterations: PIN_ITERATIONS, authKey };
  };

  // Khóa giữ nguyên, chỉ khóa lại bản sao lưu bằng PIN mới (đổi PIN, đặt lại PIN)
  // → tin cũ vẫn đọc được, người khác không bị ảnh hưởng
  const saveNewPin = async (pkcs8: Bytes, publicKey: string, pin: string) => {
    const backup = await makeBackup(pkcs8, pin, publicKey);
    const info = await e2eeService.saveKeys({
      publicKey,
      previousPublicKey: publicKey,
      ...backup,
    });
    set({ info, dialog: null });
  };

  // Lưu khóa lên server bị từ chối vì máy khác vừa tạo khóa mới → chuyển sang nhập mã PIN
  // của khóa đó, trả về câu báo. Lỗi khác thì ném tiếp cho hộp thoại hiện ra
  const askPinOfNewKey = async (userId: string, error: unknown) => {
    if (getServerCode(error) !== "KEY_CHANGED_ELSEWHERE") throw error;
    const problem = getErrorMessage(error, "Khóa vừa được tạo ở máy khác");
    await get().init(userId);
    set({ dialog: "unlock" });
    toast.info(problem);
    return problem;
  };

  // Mã PIN → lấy bản sao lưu từ server rồi mở ra ngay trên máy.
  // Trả về { problem } nếu không mở được (sai PIN, hết lượt thử...)
  const openBackupWithPin = async (
    pin: string,
  ): Promise<{ problem: string } | { publicKey: string; pkcs8: Bytes }> => {
    // luôn hỏi lại server: PIN có thể vừa được đổi ở máy khác (muối cũng đổi theo)
    const info = await e2eeService.fetchMyInfo();
    set({ info });
    if (!info.publicKey || !info.pinSalt) {
      return { problem: "Tài khoản chưa bật mã hóa đầu cuối" };
    }

    const { backupKey, authKey } = await derivePinKeys(
      pin,
      info.pinSalt,
      info.pinIterations,
    );
    try {
      // server kiểm tra authKey: PIN đúng mới trả bản sao lưu
      const backup = await e2eeService.unlock(authKey);
      const pkcs8 = await openPrivateKey(
        backup.backupCiphertext,
        backup.backupIv,
        backupKey,
        backup.publicKey,
      );
      return { publicKey: backup.publicKey, pkcs8 };
    } catch (error) {
      if (!axios.isAxiosError(error) || !error.response?.data?.message) {
        throw error;
      }
      const { message, attemptsLeft } = error.response.data;
      if (typeof attemptsLeft === "number") {
        set({ info: { ...info, attemptsLeft } });
      }
      return { problem: message };
    }
  };

  // Mở app (và mỗi lần mạng có lại): máy này có khóa chưa, có phải khóa đang dùng không?
  const runInit = async (userId: string) => {
    if (getMyId() !== userId) return;

    if (!isE2eeSupported()) {
      set({ status: "unsupported" });
      await refreshMessages();
      return;
    }

    // 1. Lấy khóa đã cất trên máy ra dùng LUÔN, không chờ server. Nếu khóa đã cũ
    //    thì bước 2 sẽ phát hiện, còn server cũng không nhận tin mã hóa bằng khóa cũ
    const [savedKeys, savedPeers] = await Promise.all([
      loadMyKeys(userId),
      loadPeerKeys(userId),
    ]).catch((error) => {
      console.error("Không đọc được khóa trên máy", error);
      return [null, {}] as const;
    });
    if (getMyId() !== userId) return;

    set((state) => ({
      myKeys: state.myKeys ?? savedKeys,
      peerKeys: { ...state.peerKeys, ...savedPeers },
      status: savedKeys && state.status === "loading" ? "ready" : state.status,
    }));
    await refreshMessages();

    // 2. Hỏi server khóa đang dùng của tài khoản
    let info: MyE2eeInfo;
    try {
      info = await e2eeService.fetchMyInfo();
    } catch (error) {
      if (getMyId() !== userId) return;
      // server chưa có chức năng này (backend chưa cập nhật)
      if (axios.isAxiosError(error) && error.response?.status === 404) {
        set({ status: "unsupported" });
        await refreshMessages();
        return;
      }
      console.error("Lỗi khi kiểm tra mã hóa đầu cuối", error);
      // lỗi mạng: đã có khóa thì cứ dùng tiếp, chưa có thì thử lại sau ít giây
      if (get().status === "loading") {
        setTimeout(() => get().init(userId), INIT_RETRY_MS);
      }
      return;
    }
    // trong lúc chờ đã đăng xuất / đổi tài khoản → bỏ kết quả này
    if (getMyId() !== userId) return;

    const { status, myKeys, dialog } = get();
    // khóa đang dùng: có thể ở trong bộ nhớ, hoặc 1 tab khác vừa cất vào máy
    const currentKeys = [myKeys, savedKeys].find(
      (keys) => keys?.publicKey === info.publicKey,
    );
    if (!info.publicKey) {
      // tài khoản chưa bật mã hóa → hỏi bật (1 lần mỗi phiên)
      const asked = sessionStorage.getItem(SETUP_ASKED_KEY);
      sessionStorage.setItem(SETUP_ASKED_KEY, "1");
      set({ info, status: "off", dialog: asked ? dialog : "setup" });
    } else if (currentKeys) {
      // máy này có đúng khóa đang dùng. Hộp thoại nhập PIN / bật mã hóa mà đang mở
      // (vd vừa nhập PIN xong ở tab khác) thì đóng lại
      const isDone = dialog === "unlock" || dialog === "setup";
      set({
        info,
        status: "ready",
        myKeys: currentKeys,
        dialog: isDone ? null : dialog,
      });
    } else {
      // máy mới / trình duyệt bị xoá dữ liệu / khóa vừa tạo lại ở máy khác → nhập PIN
      // (đang chờ nhập PIN từ trước mà đã bấm "Để sau" thì không tự mở hộp thoại nữa)
      set({
        info,
        status: "locked",
        dialog: status === "locked" ? dialog : "unlock",
      });
    }
    await refreshMessages();
  };

  // ═══ Khóa của bạn chat ═════════════════════════════════════════════════════

  const setPeerKeys = async (peerId: string, keys: PeerKeys | null) => {
    set((state) => ({ peerKeys: { ...state.peerKeys, [peerId]: keys } }));
    const userId = getMyId();
    if (!userId || !keys) return;
    try {
      await savePeerKeys(userId, peerId, keys);
    } catch (error) {
      console.error("Không lưu được khóa của bạn chat", error);
    }
  };

  // Server vừa cho biết khóa của 1 người → so với khóa máy này đã ghi nhớ
  const rememberPeerKeys = (
    peerId: string,
    { publicKey, oldPublicKeys = [] }: PeerKeysInfo,
  ) => {
    const known = get().peerKeys[peerId];

    if (!publicKey) {
      // Đã từng thấy khóa của người này thì GIỮ NGUYÊN, dù server nói họ "chưa bật".
      // Nếu nghe theo, app sẽ quay về gửi chữ thường và server đọc được hết
      // (kiểu tấn công "hạ cấp": lừa 2 bên thôi mã hóa)
      if (!known) setPeerKeys(peerId, null);
      return;
    }

    const isNothingNew =
      known?.publicKey === publicKey &&
      oldPublicKeys.every((key) => known.oldKeys.includes(key));
    if (isNothingNew) return;

    const knownKeys = known ? [known.publicKey, ...known.oldKeys] : [];
    setPeerKeys(peerId, {
      publicKey,
      oldKeys: [...new Set([...knownKeys, ...oldPublicKeys])].filter(
        (key) => key !== publicKey,
      ),
      // Đã ghi nhớ khóa khác từ trước mà giờ thấy khóa mới → báo cho mình biết (giống
      // Messenger): có thể họ quên PIN nên tạo khóa mới, cũng có thể khóa bị đánh tráo.
      // Lần đầu thấy khóa thì chưa có gì để so nên không báo
      changed: !!known,
      since: known?.since ?? Date.now(),
    });
    refreshMessagesSoon(); // tin đang chờ xác minh có thể hiện được rồi
  };

  // Gặp 1 khóa mà máy chưa từng thấy của người này. Có thể họ vừa tạo khóa mới mà máy
  // chưa biết → hỏi server. Server cũng không nhận khóa này thì coi là tin giả mạo
  const askAboutKey = async (peerId: string, publicKey: string) => {
    try {
      const keys = await get().ensurePeerKeys(peerId, true);
      if (isKeyOf(keys, publicKey)) return;
      rejectedKeys.add(`${peerId}|${publicKey}`);
      refreshMessagesSoon();
    } catch (error) {
      // mất mạng: tin vẫn hiện "Đang kiểm tra...", lần giải mã sau (vd mạng có lại) hỏi tiếp
      console.error("Lỗi khi lấy khóa công khai", error);
    }
  };

  // ═══ Giải mã ═══════════════════════════════════════════════════════════════

  // Giải mã 1 bản mã trong đoạn chat 1-1 với peerId.
  // Trả về { text } hoặc { error } (không bao giờ ném lỗi ra ngoài)
  const tryDecrypt = async (
    payload: EncryptedPayload,
    senderId: string,
    peerId: string | undefined,
  ): Promise<
    { text: string; error: null } | { text: null; error: DecryptError }
  > => {
    const { status, info, myKeys, peerKeys } = get();

    // trong tin có 2 khóa công khai: sk của người gửi, rk của người nhận
    const isMine = senderId === getMyId();
    const myPublicKey = isMine ? payload.sk : payload.rk;
    const peerPublicKey = isMine ? payload.rk : payload.sk;

    // 1. Máy này có khóa bí mật để đọc tin này không
    const myKey =
      myKeys &&
      [myKeys, ...myKeys.oldKeys].find((k) => k.publicKey === myPublicKey);
    if (!myKey) {
      if (status === "loading" || status === "unsupported") {
        return { text: null, error: status };
      }
      const needsPin = status === "locked" && info?.publicKey === myPublicKey;
      return { text: null, error: needsPin ? "locked" : "old-key" };
    }

    // 2. Khóa còn lại có đúng là của người đang chat với mình không.
    // Bỏ bước này thì server tự tạo 1 cặp khóa, viết tin rồi ghi "người gửi: Lan" là xong:
    // giải mã vẫn thành công, vì khóa nằm sẵn trong tin
    if (!peerId) return { text: null, error: "unverified" };
    if (!isKeyOf(peerKeys[peerId], peerPublicKey)) {
      if (rejectedKeys.has(`${peerId}|${peerPublicKey}`)) {
        return { text: null, error: "unverified" };
      }
      askAboutKey(peerId, peerPublicKey); // chạy ngầm, có câu trả lời sẽ giải mã lại
      return { text: null, error: "checking" };
    }

    // 3. Giải mã
    try {
      const text = await decryptText(payload, senderId, myKey, peerPublicKey);
      return { text, error: null };
    } catch {
      return { text: null, error: "broken" };
    }
  };

  // Đang giải mã dở mà khóa trên máy thay đổi (vd vừa nhập đúng PIN) thì kết quả
  // đã cũ, đưa lên màn hình sẽ hiện sai → làm lại
  const withLatestKeys = async <T>(decrypt: () => Promise<T>): Promise<T> => {
    for (;;) {
      const before = get();
      const result = await decrypt();
      const after = get();
      if (
        before.status === after.status &&
        before.myKeys === after.myKeys &&
        before.peerKeys === after.peerKeys
      ) {
        return result;
      }
    }
  };

  // Giải mã nội dung chính của 1 tin (hoặc của tin được trích dẫn). Trả về các field để điền
  // vào tin: tin chữ có content, tin file có attachment (đủ khóa để mở file).
  // file: link bản mã do server gửi kèm (tin chữ thì không có)
  const openContent = async (
    payload: EncryptedPayload,
    senderId: string,
    peerId: string | undefined,
    file: Attachment | null | undefined,
  ) => {
    const { text, error } = await tryDecrypt(payload, senderId, peerId);
    // chưa mở được: chỉ giữ link bản mã, để lúc có khóa thì giải mã lại
    const failed = (decryptError: DecryptError) => ({
      content: DECRYPT_PLACEHOLDERS[decryptError],
      decryptError,
      attachment: file ? getFileAddress(file) : null,
    });

    if (text === null) return failed(error);
    if (payload.v !== E2EE_FILE) {
      return { content: text, decryptError: null, attachment: null };
    }
    const secret = parseFileSecret(text);
    const attachment = file && secret && joinFile(file, secret);
    return attachment
      ? { content: null, decryptError: null, attachment }
      : failed("broken");
  };

  // Chữ ngắn để hiện ở sidebar và trong trích dẫn
  const openPreview = async (
    payload: EncryptedPayload,
    senderId: string,
    peerId: string | undefined,
  ) => {
    const { text } = await tryDecrypt(payload, senderId, peerId);
    if (text === null) return ENCRYPTED_PREVIEW;
    if (payload.v !== E2EE_FILE) return text;
    const type = parseFileSecret(text)?.type;
    return type ? FILE_PREVIEWS[type] : ENCRYPTED_PREVIEW;
  };

  const decryptOne = async (message: Message) => {
    const { encrypted, replyTo, senderId } = message;
    const peerId = findPeerId(message.conversationId);
    let result = message;

    if (encrypted && !message.isRecalled) {
      result = {
        ...result,
        ...(await openContent(encrypted, senderId, peerId, message.attachment)),
        // tin mã hóa không bao giờ kèm ảnh thường. Có thì là do server tự gắn vào → bỏ
        imgUrl: null,
      };
    }

    // trích dẫn tin gốc đã mã hóa (chỉ hiện 200 ký tự đầu như tin thường)
    if (replyTo?.encrypted && !replyTo.isRecalled) {
      const quoted = [replyTo.encrypted, replyTo.senderId, peerId] as const;
      const content = await openPreview(...quoted);
      // ảnh đã mã hóa: có thêm link bản mã → hiện được ảnh nhỏ
      const image =
        replyTo.attachment &&
        (await openContent(...quoted, replyTo.attachment));
      result = {
        ...result,
        replyTo: {
          ...replyTo,
          content: content.slice(0, 200),
          imgUrl: null,
          attachment: image ? image.attachment : null,
        },
      };
    }

    return result;
  };

  const decryptPreview = async <T extends LastMessage | null | undefined>(
    lastMessage: T,
    peerId: string | undefined,
  ): Promise<T> => {
    if (!lastMessage?.encrypted) return lastMessage;
    const senderId = getLastSenderId(lastMessage);
    return {
      ...lastMessage,
      content: await openPreview(lastMessage.encrypted, senderId, peerId),
    };
  };

  // ═══ Mã hóa ════════════════════════════════════════════════════════════════

  // Khóa để mã hóa tin gửi cho 1 người. Trả về null nếu tin được gửi KHÔNG mã hóa (mình hoặc
  // người nhận chưa bật mã hóa). Đáng lẽ phải mã hóa mà máy này chưa làm được thì ném lỗi
  const getSendingKeys = async (peerId: string, askServer = false) => {
    const { status, myKeys, peerKeys } = get();

    if (status === "ready" && myKeys) {
      const peer = await get().ensurePeerKeys(peerId, askServer);
      return peer ? { myKeys, peerPublicKey: peer.publicKey } : null;
    }
    if (status === "loading") {
      throw new E2eeSendError(
        "Đang kiểm tra khóa mã hóa, bạn thử gửi lại sau vài giây nhé.",
      );
    }
    if (status === "locked") {
      set({ dialog: "unlock" });
      throw new E2eeSendError(
        "Hãy nhập mã PIN để gửi tin nhắn được mã hóa đầu cuối.",
      );
    }

    // off / unsupported → gửi không mã hóa. Trừ khi máy này từng mã hóa với người này:
    // không được lặng lẽ thôi mã hóa chỉ vì server nói mình "chưa bật mã hóa"
    if (peerKeys[peerId]) {
      if (status === "off") set({ dialog: "setup" });
      throw new E2eeSendError(
        "Đoạn chat này đang được mã hóa đầu cuối nhưng máy này chưa mã hóa được, nên tin chưa được gửi.",
      );
    }
    return null;
  };

  return {
    ...EMPTY_STATE,

    init: (userId) => {
      initQueue = initQueue
        .then(() => runInit(userId))
        .catch((error) => console.error("Lỗi khi mở khóa mã hóa", error));
      return initQueue;
    },

    openDialog: (dialog) => set({ dialog }),
    closeDialog: () => set({ dialog: null }),

    // ── Bật mã hóa lần đầu, hoặc quên PIN mà máy này không có khóa ─────────
    // (tạo khóa mới: máy nào đang giữ khóa cũ thì vẫn đọc được tin cũ, máy mới thì không)
    createKeys: async (userId, pin) => {
      const { info, myKeys } = get();
      // khóa mà máy này nghĩ là đang dùng. Server so với khóa thật trước khi cho thay:
      // khác nhau nghĩa là máy khác vừa tạo khóa, không được đè lên
      const previousPublicKey = info
        ? info.publicKey
        : (myKeys?.publicKey ?? null);

      const { publicKey, privateKey } = await generateIdentityKeys();
      const pkcs8 = await exportPrivateKey(privateKey);
      const backup = await makeBackup(pkcs8, pin, publicKey);

      savingPublicKey = publicKey;
      try {
        set({
          info: await e2eeService.saveKeys({
            publicKey,
            previousPublicKey,
            ...backup,
          }),
        });
        await startUsingKey(userId, { publicKey, privateKey });
        return null;
      } catch (error) {
        return await askPinOfNewKey(userId, error);
      } finally {
        savingPublicKey = null;
      }
    },

    // ── Nhập PIN để lấy lại khóa (máy mới) ─────────────────────────────────
    unlockWithPin: async (userId, pin) => {
      const result = await openBackupWithPin(pin);
      if ("problem" in result) return result.problem;

      const privateKey = await importPrivateKey(result.pkcs8);
      result.pkcs8.fill(0);
      await startUsingKey(userId, { publicKey: result.publicKey, privateKey });
      return null;
    },

    // ── Đổi mã PIN: mở bản sao lưu bằng PIN cũ, khóa lại bằng PIN mới ──────
    changePin: async (oldPin, newPin) => {
      const result = await openBackupWithPin(oldPin);
      if ("problem" in result) return result.problem;

      await saveNewPin(result.pkcs8, result.publicKey, newPin);
      return null;
    },

    // ── Quên PIN nhưng máy này còn khóa: lấy khóa trên máy ra, khóa lại bằng PIN mới ──
    // (không cần PIN cũ vì không phải mở bản sao lưu trên server)
    resetPin: async (newPin) => {
      const { myKeys } = get();
      if (!myKeys) return "Máy này không có khóa nên không đặt lại mã PIN được";

      const { userId, publicKey, privateKey } = myKeys;
      try {
        await saveNewPin(await exportPrivateKey(privateKey), publicKey, newPin);
        return null;
      } catch (error) {
        return await askPinOfNewKey(userId, error);
      }
    },

    // ── Khóa công khai của người khác ──────────────────────────────────────
    // Trả về null nếu người đó chưa bật mã hóa.
    // force = true: hỏi lại server (mở đoạn chat, gặp khóa lạ, server báo khóa đã đổi)
    ensurePeerKeys: async (peerId, force = false) => {
      const known = get().peerKeys[peerId];
      if (!force && known !== undefined) return known;

      let asking = askingPeers.get(peerId);
      if (!asking) {
        const userId = getMyId();
        asking = e2eeService
          .fetchPeerKeys(peerId)
          .then((keys) => {
            // trong lúc chờ đã đăng xuất → bỏ kết quả này
            if (getMyId() === userId) rememberPeerKeys(peerId, keys);
          })
          .finally(() => askingPeers.delete(peerId));
        askingPeers.set(peerId, asking);
      }
      await asking;
      return get().peerKeys[peerId] ?? null;
    },

    // Đã đọc cảnh báo "khóa của ... đã đổi" (bấm "Đã hiểu")
    acceptPeerKeyChange: async (peerId) => {
      const keys = get().peerKeys[peerId];
      if (!keys) return;
      await setPeerKeys(peerId, { ...keys, changed: false });
      // tab khác cũng thôi hiện cảnh báo này
      tabChannel?.postMessage({ type: "keys-changed", userId: getMyId() });
    },

    // Socket "e2ee-key-changed": 1 người vừa bật mã hóa / tạo khóa mới, hoặc chính mình vừa
    // đổi (đặt lại) mã PIN ở máy khác
    onKeyChanged: async ({ userId, publicKey }) => {
      if (userId !== getMyId()) {
        // chưa từng hỏi khóa của người này thì thôi, lúc cần sẽ hỏi server đầy đủ
        if (get().peerKeys[userId] !== undefined) {
          rememberPeerKeys(userId, { publicKey, oldPublicKeys: [] });
        }
        return;
      }

      // chính mình: do tab này vừa làm (hoặc đã có đúng khóa) thì không cần làm gì
      const { status, myKeys } = get();
      if (publicKey === savingPublicKey || publicKey === myKeys?.publicKey) {
        return;
      }

      // Khóa vừa được tạo (hoặc PIN vừa đổi) ở nơi khác → hỏi lại server. Nếu là tab khác của
      // CÙNG trình duyệt thì tab đó đang cất khóa vào máy → chờ 1 giây, khỏi hỏi PIN thừa
      await wait(1000);
      await get().init(userId);
      if (status === "ready" && get().status === "locked") {
        toast.info(
          "Khóa mã hóa của bạn vừa được tạo lại ở máy khác. Hãy nhập mã PIN mới.",
        );
      }
    },

    // ── Mã hóa trước khi gửi tin 1-1 ───────────────────────────────────────
    // Trả về bản mã, hoặc null nếu gửi không mã hóa (mình / người nhận chưa bật mã hóa).
    // v: text là chữ người dùng gõ, hay là thông tin của 1 file (lib/e2eeFile.ts)
    encryptForPeer: async (peerId, text, v = E2EE_TEXT) => {
      const keys = await getSendingKeys(peerId);
      return keys && encryptText(text, keys.myKeys, keys.peerPublicKey, v);
    },

    // File gửi cho người này có phải mã hóa không? Hỏi TRƯỚC khi upload, vì file đã lên
    // Cloudinary ở dạng đọc được thì không rút lại được nữa. Vì vậy nếu máy này đang nghĩ
    // "họ chưa bật mã hóa" thì hỏi lại server cho chắc, có thể họ vừa bật
    mustEncryptFor: async (peerId) => {
      const askServer = !get().peerKeys[peerId];
      return (await getSendingKeys(peerId, askServer)) !== null;
    },

    // Server từ chối tin vì khóa trên máy này đã cũ → cập nhật khóa.
    // Trả về true nếu nên mã hóa lại và gửi thêm 1 lần
    handleSendError: async (error, peerId) => {
      const code = getServerCode(error);

      // người nhận vừa tạo khóa mới
      if (code === "RECIPIENT_KEY_CHANGED") {
        await get().ensurePeerKeys(peerId, true);
        return true;
      }

      // mình vừa tạo khóa mới ở máy khác, hoặc 1 trong 2 người vừa bật mã hóa
      if (code === "SENDER_KEY_CHANGED" || code === "E2EE_REQUIRED") {
        if (get().status === "unsupported") {
          throw new E2eeSendError(
            "Hai bạn đã bật mã hóa đầu cuối nhưng trình duyệt này không mã hóa được (cần mở Moji bằng https), nên tin chưa được gửi.",
          );
        }
        const userId = getMyId();
        if (userId) await get().init(userId);
        await get().ensurePeerKeys(peerId, true);
        // máy này chưa có khóa mới thì lần gửi lại sẽ mở hộp thoại nhập PIN (encryptForPeer)
        return true;
      }
      return false;
    },

    // ── Giải mã tin nhắn (store gọi mỗi khi có tin từ server / socket) ──────
    // Điền chữ thật vào content, để mọi chỗ trong giao diện hiện như tin thường
    decryptMessage: (message) => withLatestKeys(() => decryptOne(message)),

    decryptMessages: (messages) =>
      withLatestKeys(() => Promise.all(messages.map(decryptOne))),

    // Dòng xem trước ở sidebar
    decryptLastMessage: (conversationId, lastMessage) =>
      withLatestKeys(() =>
        decryptPreview(lastMessage, findPeerId(conversationId)),
      ),

    decryptConversations: (conversations) =>
      withLatestKeys(() =>
        Promise.all(
          conversations.map(async (conversation) => ({
            ...conversation,
            lastMessage: await decryptPreview(
              conversation.lastMessage,
              getPeerId(conversation),
            ),
          })),
        ),
      ),

    // ── Đăng xuất / hết phiên đăng nhập ─────────────────────────────────────
    // Bỏ khóa khỏi bộ nhớ của trang (khóa cất trên máy vẫn còn)
    reset: () => {
      clearTimeout(refreshTimer);
      clearChatKeyCache();
      clearLocalSearch();
      clearOpenFiles();
      askingPeers.clear();
      rejectedKeys.clear();
      set(EMPTY_STATE);
    },

    // Đăng xuất: xoá luôn khóa cất trên máy (lần sau đăng nhập phải nhập PIN).
    // Nhờ vậy trên máy dùng chung, người sau không đọc được tin của mình
    clearDevice: async (userId) => {
      get().reset();
      if (!userId) return;
      try {
        await deleteSavedKeys(userId);
      } catch (error) {
        console.error("Không xoá được khóa trên máy", error);
      }
      tabChannel?.postMessage({ type: "signed-out", userId });
    },
  };
});

// Lần đăng xuất trước bị đóng tab giữa chừng → xoá nốt khóa còn sót trên máy
finishDeletingKeys().catch((error) =>
  console.error("Không xoá được khóa trên máy", error),
);

// Tab Moji khác (cùng trình duyệt) vừa báo tin:
// - keys-changed: vừa nhập PIN / tạo khóa → tab này đọc lại khóa trên máy, khỏi hỏi PIN lần nữa
// - signed-out: vừa đăng xuất → tab này cũng thoát, không giữ khóa và tin đã giải mã trên màn hình
tabChannel?.addEventListener("message", ({ data }) => {
  if (!data?.userId || data.userId !== getMyId()) return;
  if (data.type === "signed-out") useAuthStore.getState().clearState();
  else useE2eeStore.getState().init(data.userId);
});
