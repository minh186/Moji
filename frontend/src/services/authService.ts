import api, { AUTH_API_URL } from "@/lib/axios";

export const authService = {
  signUp: async (
    username: string,
    password: string,
    email: string,
    firstName: string,
    lastName: string,
  ) => {
    const res = await api.post(
      "/auth/signup",
      { username, password, email, firstName, lastName },
      { baseURL: AUTH_API_URL, withCredentials: true },
    );

    return res.data;
  },

  signIn: async (username: string, password: string) => {
    const res = await api.post(
      "/auth/signin",
      { username, password },
      { baseURL: AUTH_API_URL, withCredentials: true },
    );
    return res.data; // access token
  },

  signOut: async () => {
    return api.post(
      "/auth/signout",
      {},
      { baseURL: AUTH_API_URL, withCredentials: true },
    );
  },

  fetchMe: async () => {
    const res = await api.get("/users/me", { withCredentials: true });
    return res.data.user;
  },

  refresh: async () => {
    const res = await api.post(
      "/auth/refresh",
      {},
      { baseURL: AUTH_API_URL, withCredentials: true },
    );
    return res.data.accessToken;
  },
};
