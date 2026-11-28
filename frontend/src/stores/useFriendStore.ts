import { friendService } from "@/services/friendService";
import type { FriendState } from "@/types/store";
import { create } from "zustand";
import { useChatStore } from "./useChatStore";

export const useFriendStore = create<FriendState>((set) => ({
  friends: [],
  loading: false,
  receivedList: [],
  sentList: [],
  searchByUsername: async (username) => {
    try {
      set({ loading: true });

      // gọi api trong service
      const user = await friendService.searchByUsername(username);

      return user;
    } catch (error) {
      console.error("Lỗi xảy ra khi tìm user bằng username", error);
      return null;
    } finally {
      set({ loading: false });
    }
  },
  suggestUsers: async (query) => {
    // không bật "loading" chung ở đây, vì gợi ý chạy liên tục khi gõ
    // → tránh làm nút "Tìm" / "Kết Bạn" nhấp nháy
    try {
      const users = await friendService.suggestUsers(query);
      return users ?? [];
    } catch (error) {
      console.error("Lỗi xảy ra khi lấy gợi ý user", error);
      return [];
    }
  },
  addFriend: async (to, message) => {
    try {
      set({ loading: true });

      // gọi api gửi lời mời kết bạn
      const resultMessage = await friendService.sendFriendRequest(to, message);

      return resultMessage;
    } catch (error) {
      console.error("Lỗi xảy ra khi addFriend", error);
      return "Lỗi xảy ra khi gửi kết bạn. Hãy thử lại";
    } finally {
      set({ loading: false });
    }
  },
  getAllFriendRequests: async () => {
    try {
      set({ loading: true });

      const result = await friendService.getAllFriendRequest();

      if (!result) return;

      const { received, sent } = result;

      set({ receivedList: received, sentList: sent });
    } catch (error) {
      console.error("Lỗi xảy ra khi getAllFriendRequests", error);
    } finally {
      set({ loading: false });
    }
  },
  acceptRequest: async (requestId) => {
    try {
      set({ loading: true });
      await friendService.acceptRequest(requestId);

      set((state) => ({
        receivedList: state.receivedList.filter((r) => r._id !== requestId),
      }));
    } catch (error) {
      console.error("Lỗi xảy ra khi acceptRequest", error);
    }
  },
  declineRequest: async (requestId) => {
    try {
      set({ loading: true });
      await friendService.declineRequest(requestId);

      set((state) => ({
        receivedList: state.receivedList.filter((r) => r._id !== requestId),
      }));
    } catch (error) {
      console.error("Lỗi xảy ra khi declineRequest", error);
    } finally {
      set({ loading: false });
    }
  },
  getFriends: async () => {
    try {
      set({ loading: true });
      const friends = await friendService.getFriendList();
      set({ friends: friends });
    } catch (error) {
      console.error("Lỗi xảy ra khi load friends", error);
      set({ friends: [] });
    } finally {
      set({ loading: false });
    }
  },
  removeFriend: async (friendId) => {
    try {
      await friendService.removeFriend(friendId);

      set((state) => ({
        friends: state.friends.filter((f) => f._id !== friendId),
      }));
      // khoá khung chat 1-1 ngay (socket "friend-removed" cũng sẽ báo, cho các tab khác)
      useChatStore.getState().setFriendStatus(friendId, false);
    } catch (error) {
      console.error("Lỗi xảy ra khi xoá bạn bè", error);
      throw error;
    }
  },
}));
