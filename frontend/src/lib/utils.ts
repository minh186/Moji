import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import axios from "axios";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const formatOnlineTime = (date: Date) => {
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();

  const diffMins = Math.floor(diffMs / (1000 * 60));
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  const diffMonths = Math.floor(diffDays / 30);
  const diffYears = Math.floor(diffDays / 365);

  if (diffMins < 60) {
    return `${diffMins}m`; // 5m, 45m
  } else if (diffHours < 24) {
    return `${diffHours}h`; // 3h, 20h
  } else if (diffDays < 30) {
    return `${diffDays}d`; // 1d, 12d
  } else if (diffMonths < 12) {
    return `${diffMonths}m`; // 1m, 2m, 11m
  } else {
    return `${diffYears}y`; // 1y, 2y
  }
};

// "5 phút trước", "2 giờ trước", "3 ngày trước". Chưa tới 1 phút thì trả về null
// (kể cả số âm, khi đồng hồ máy này chạy chậm hơn đồng hồ server một chút)
export const formatTimeAgo = (date: Date, now: number) => {
  const minutes = Math.floor((now - date.getTime()) / (1000 * 60));
  if (minutes < 1) return null;
  if (minutes < 60) return `${minutes} phút trước`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} giờ trước`;

  return `${Math.floor(hours / 24)} ngày trước`;
};

export const formatMessageTime = (date: Date) => {
  const now = new Date();

  const isToday =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  const yesterday = new Date();
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getDate() === yesterday.getDate() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getFullYear() === yesterday.getFullYear();

  const timeStr = date.toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  if (isToday) {
    return timeStr; // ví dụ: "14:35"
  } else if (isYesterday) {
    return `Hôm qua ${timeStr}`; // ví dụ: "Hôm qua 23:10"
  } else if (date.getFullYear() === now.getFullYear()) {
    return `${date.getDate()}/${date.getMonth() + 1} ${timeStr}`; // ví dụ: "22/9 09:15"
  } else {
    return `${date.getDate()}/${
      date.getMonth() + 1
    }/${date.getFullYear()} ${timeStr}`; // ví dụ: "15/12/2023 18:40"
  }
};

export const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

// Gọi API lấy dữ liệu, bị lỗi thì thử lại (tối đa 3 lần). Mạng vừa có lại hay chập chờn vài
// giây đầu, gọi đúng 1 lần mà trượt thì dữ liệu thiếu mãi tới khi F5.
// Chỗ đang hiện "Đang tải..." thì truyền thêm stillNeeded: hết 3 lần mà vẫn còn cần dữ liệu
// (vd đoạn chat đó còn đang mở) thì cứ thử tiếp, tới khi có mạng lại.
// Chỉ dùng cho API ĐỌC dữ liệu (gọi mấy lần cũng như nhau), không dùng để gửi tin nhắn
export const withRetry = async <T>(
  getData: () => Promise<T>,
  stillNeeded = () => false,
): Promise<T> => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await getData();
    } catch (error) {
      const status = axios.isAxiosError(error) && error.response?.status;
      // server đã từ chối rõ ràng (vd không còn trong nhóm) thì hỏi lại cũng vậy
      if (status && status < 500) throw error;
      if (attempt >= 3 && !stillNeeded()) throw error;
      await wait(Math.min(attempt, 5) * 1000); // chờ 1, 2, 3, 4 rồi mỗi lần 5 giây
    }
  }
};

// Lấy câu báo lỗi backend trả về (vd: "Chỉ người tạo nhóm mới có quyền..."),
// không có thì dùng câu mặc định
export const getErrorMessage = (error: unknown, fallback: string) => {
  if (axios.isAxiosError(error) && error.response?.data?.message) {
    return error.response.data.message as string;
  }
  return fallback;
};
