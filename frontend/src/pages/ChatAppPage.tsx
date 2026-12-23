import ChatWindowLayout from "@/components/chat/ChatWindowLayout";
import CallWindow from "@/components/call/CallWindow";
import IncomingCallDialog from "@/components/call/IncomingCallDialog";
import { AppSidebar } from "@/components/sidebar/app-sidebar";
import { SidebarProvider } from "@/components/ui/sidebar";
import IncomingGroupCallDialog from "@/components/call/IncomingGroupCallDialog";
import GroupCallWindow from "@/components/call/GroupCallWindow";
import { useEffect } from "react";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";

// rời app (ẩn tab / khoá màn hình) lâu hơn chừng này thì quay lại sẽ tải lại danh sách chat
const REFRESH_AFTER_HIDDEN_MS = 30 * 1000;

const ChatAppPage = () => {
  const userId = useAuthStore((s) => s.user?._id);
  const fetchConversations = useChatStore((s) => s.fetchConversations);

  // Luôn lấy danh sách cuộc trò chuyện mới từ server mỗi lần mở app (kể cả F5).
  // Trước đây chỉ lấy lúc đăng nhập, còn F5 thì dùng bản lưu trong localStorage.
  // Safari iPhone tự xoá localStorage của web không mở trong 7 ngày (cookie đăng nhập
  // thì vẫn còn) → mở lại vẫn đăng nhập được nhưng NHÓM CHAT / BẠN BÈ trống.
  useEffect(() => {
    if (userId) fetchConversations();
  }, [userId, fetchConversations]);

  // Safari tạm dừng tab nền → socket rớt, tin nhắn / nhóm mới trong lúc đó bị lỡ.
  // Quay lại app sau một lúc thì tải lại danh sách cho đúng.
  useEffect(() => {
    let hiddenAt = 0;
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        return;
      }
      if (hiddenAt && Date.now() - hiddenAt >= REFRESH_AFTER_HIDDEN_MS) {
        if (useAuthStore.getState().user) fetchConversations();
      }
      hiddenAt = 0;
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [fetchConversations]);

  return (
    <SidebarProvider>
      <AppSidebar />

      {/* min-w-0: cho phép khung chat co lại vừa phần còn trống bên cạnh sidebar.
          Thiếu nó, flexbox không cho khung chat nhỏ hơn nội dung bên trong
          → khung chat bị đẩy tràn ra ngoài màn hình, mất một phần bên phải.
          h-dvh: cao đúng phần màn hình đang nhìn thấy. h-screen (100vh) trên Safari iPhone
          tính cả chỗ thanh địa chỉ → ô nhập bị che, cuộn trang thì mất header. */}
      <div className="flex h-dvh w-full min-w-0 overflow-hidden p-2">
        <ChatWindowLayout />
      </div>

      {/* voice / video call: hiện đè lên mọi màn hình */}
      <IncomingCallDialog />
      <CallWindow />
      <IncomingGroupCallDialog />
      <GroupCallWindow />
    </SidebarProvider>
  );
};

export default ChatAppPage;
