import ChatWindowLayout from "@/components/chat/ChatWindowLayout";
import CallWindow from "@/components/call/CallWindow";
import IncomingCallDialog from "@/components/call/IncomingCallDialog";
import { AppSidebar } from "@/components/sidebar/app-sidebar";
import { SidebarProvider } from "@/components/ui/sidebar";
import IncomingGroupCallDialog from "@/components/call/IncomingGroupCallDialog";
import GroupCallWindow from "@/components/call/GroupCallWindow";

const ChatAppPage = () => {
  return (
    <SidebarProvider>
      <AppSidebar />

      {/* min-w-0: cho phép khung chat co lại vừa phần còn trống bên cạnh sidebar.
          Thiếu nó, flexbox không cho khung chat nhỏ hơn nội dung bên trong
          → khung chat bị đẩy tràn ra ngoài màn hình, mất một phần bên phải. */}
      <div className="flex h-screen w-full min-w-0 p-2">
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
