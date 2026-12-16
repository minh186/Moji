import { useAuthStore } from "@/stores/useAuthStore";
import axios from "axios";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL,
  withCredentials: true,
});

// Địa chỉ riêng cho các API cần cookie refreshToken (signin, signup, refresh, signout).
// Trên Vercel nó là "/api" → request đi qua chính tên miền của web rồi Vercel chuyển
// sang backend (xem vercel.json). Nhờ vậy cookie là cookie "của trang web" (first-party),
// Safari trên iPhone không chặn → reload trang không bị đăng xuất.
// Các API khác vẫn gọi thẳng backend vì chúng dùng accessToken trong header, không cần cookie.
export const AUTH_API_URL =
  import.meta.env.VITE_AUTH_API_URL || import.meta.env.VITE_API_URL;

// gắn access token vào req header
api.interceptors.request.use((config) => {
  const { accessToken } = useAuthStore.getState();

  if (accessToken) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }

  return config;
});

api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const originalRequest = error.config;

    // những api không cần check
    if (
      originalRequest.url.includes("/auth/signin") ||
      originalRequest.url.includes("/auth/signup") ||
      originalRequest.url.includes("/auth/refresh")
    ) {
      return Promise.reject(error);
    }

    originalRequest._retryCount = originalRequest._retryCount || 0;

    if (error.response?.status === 403 && originalRequest._retryCount < 4) {
      originalRequest._retryCount += 1;

      try {
        const res = await api.post(
          "/auth/refresh",
          {},
          { baseURL: AUTH_API_URL, withCredentials: true },
        );
        const newAccessToken = res.data.accessToken;

        useAuthStore.getState().setAccessToken(newAccessToken);

        originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
        return api(originalRequest);
      } catch (refreshError) {
        useAuthStore.getState().clearState();
        return Promise.reject(refreshError);
      }
    }
    return Promise.reject(error);
  },
);

export default api;
