import api from "@/lib/axios";
import type {
  E2eeBackup,
  E2eeKeySetup,
  MyE2eeInfo,
  PeerKeysInfo,
} from "@/types/e2ee";

// Gọi API mã hóa đầu cuối. Server chỉ giữ khóa công khai + bản sao lưu đã khóa bằng PIN
export const e2eeService = {
  // trạng thái mã hóa của mình (publicKey = null là chưa bật)
  async fetchMyInfo(): Promise<MyE2eeInfo> {
    const res = await api.get("/e2ee/me");
    return res.data;
  },

  // bật mã hóa / tạo khóa mới / đổi mã PIN
  async saveKeys(setup: E2eeKeySetup): Promise<MyE2eeInfo> {
    const res = await api.put("/e2ee/keys", setup);
    return res.data;
  },

  // gửi authKey (tính từ PIN) để lấy bản sao lưu khóa bí mật
  async unlock(authKey: string): Promise<E2eeBackup> {
    const res = await api.post("/e2ee/unlock", { authKey });
    return res.data;
  },

  // khóa công khai của 1 người (publicKey = null: người đó chưa bật mã hóa)
  async fetchPeerKeys(userId: string): Promise<PeerKeysInfo> {
    const res = await api.get(`/e2ee/keys/${userId}`);
    return res.data;
  },
};
