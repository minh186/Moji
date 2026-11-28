export interface User {
  _id: string;
  username: string;
  email: string;
  displayName: string;
  avatarUrl?: string;
  bio?: string;
  phone?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Friend {
  _id: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
}

// Quan hệ giữa mình và 1 user trong danh sách gợi ý (ô Kết bạn)
// none: chưa có gì | friend: đã là bạn | sent: mình đã gửi lời mời | received: họ đã gửi cho mình
export type FriendRelation = "none" | "friend" | "sent" | "received";

// 1 dòng gợi ý trả về từ GET /api/users/suggest
export interface UserSuggestion extends Friend {
  relation: FriendRelation;
}

export interface FriendRequest {
  _id: string;
  from?: {
    _id: string;
    username: string;
    displayName: string;
    avatarUrl?: string;
  };
  to?: {
    _id: string;
    username: string;
    displayName: string;
    avatarUrl?: string;
  };
  message: string;
  createdAt: string;
  updatedAt: string;
}
