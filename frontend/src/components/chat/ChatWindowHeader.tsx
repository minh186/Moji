import { useChatStore } from "@/stores/useChatStore";
import type { Conversation } from "@/types/chat";
import { SidebarTrigger } from "../ui/sidebar";
import { useAuthStore } from "@/stores/useAuthStore";
import { Separator } from "../ui/separator";
import UserAvatar from "./UserAvatar";
import StatusBadge from "./StatusBadge";
import GroupChatAvatar from "./GroupChatAvatar";
import { useSocketStore } from "@/stores/useSocketStore";
import CallButtons from "../call/CallButtons";
import GroupCallButtons from "../call/GroupCallButtons";
import ConversationInfoSheet from "../conversationInfo/ConversationInfoSheet";
import { Button } from "../ui/button";
import { Info, Lock } from "lucide-react";
import { useState } from "react";
import { getParticipantName } from "@/lib/conversation";
import { cn } from "@/lib/utils";
import { useE2eeStore } from "@/stores/useE2eeStore";

const ChatWindowHeader = ({ chat }: { chat?: Conversation }) => {
  const { conversations, activeConversationId } = useChatStore();
  const { user } = useAuthStore();
  const { onlineUsers } = useSocketStore();
  // mở / đóng panel "Thông tin về đoạn chat" (bấm vào tên hoặc nút ⓘ)
  const [infoOpen, setInfoOpen] = useState(false);
  const e2eeStatus = useE2eeStore((s) => s.status);
  const peerKeys = useE2eeStore((s) => s.peerKeys);

  let otherUser;

  chat = chat ?? conversations.find((c) => c._id === activeConversationId);

  // nếu chưa có chat, hiển thị nút mở sidebar
  if (!chat) {
    return (
      <header className="sm:hidden sticky top-0 z-10 flex items-center gap-2 px-4 py-2 w-full">
        <SidebarTrigger className="-ml-1 text-foreground" />
      </header>
    );
  }

  const isAi = chat.type === "ai"; // trò chuyện với Moji AI

  // nếu là chat trực tiếp (hoặc với Moji AI), tìm ra người còn lại để lấy avatar
  if (chat.type !== "group") {
    const otherUsers = chat.participants.filter((p) => p._id !== user?._id);
    otherUser = otherUsers.length > 0 ? otherUsers[0] : null;

    if (!user || !otherUser) return;
  }

  // chat 1-1 và cả 2 người đã bật → tin nhắn gửi đi (chữ, ảnh, file...) được mã hóa đầu cuối
  const isEncrypted =
    chat.type === "direct" &&
    e2eeStatus === "ready" &&
    !!peerKeys[otherUser?._id ?? ""];

  return (
    <header className="sticky top-0 z-10 px-4 py-2 flex items-center bg-background">
      {/* @container: cho các phần tử bên trong biết header rộng bao nhiêu (container query).
          @[22rem]:  = khi header rộng từ 22rem (352px) trở lên
          @lg:       = khi header rộng từ 32rem (512px) trở lên
          Header hẹp (chia đôi màn hình) thì bỏ bớt khoảng trống để còn chỗ hiện tên. */}
      <div className="@container flex items-center gap-2 w-full min-w-0">
        <SidebarTrigger className="-ml-1 text-foreground" />
        <Separator
          orientation="vertical"
          className="hidden @[22rem]:block mr-2 data-[orientation=vertical]:h-4"
        />

        {/* khung hẹp: tên nhóm / tên bạn bè co lại và hiện "..." (truncate),
            còn avatar và các nút gọi / thông tin giữ nguyên kích thước (shrink-0) */}
        <div className="py-2 @[22rem]:px-2 w-full min-w-0 flex items-center gap-2 @[22rem]:gap-3">
          {/* avatar + tên: bấm vào để mở panel thông tin đoạn chat
              (chat với Moji AI không có panel thông tin nên không bấm được) */}
          <button
            type="button"
            title={isAi ? undefined : "Thông tin về đoạn chat"}
            disabled={isAi}
            onClick={() => setInfoOpen(true)}
            className="flex flex-1 min-w-0 items-center gap-2 @[22rem]:gap-3 rounded-lg -m-1 p-1 text-left enabled:hover:bg-muted/60 transition-colors"
          >
            {/* avatar
                Nhóm: avatar khá rộng (tới 4 hình chồng nhau) nên khi header hẹp hơn
                32rem (512px) thì ẩn đi (@lg), nhường chỗ cho tên nhóm */}
            <div
              className={cn(
                "relative shrink-0",
                chat.type === "group" && "hidden @lg:block",
              )}
            >
              {isAi ? (
                <UserAvatar
                  type={"sidebar"}
                  name={otherUser?.displayName || "Moji AI"}
                  avatarUrl={otherUser?.avatarUrl || undefined}
                />
              ) : chat.type === "direct" ? (
                <>
                  <UserAvatar
                    type={"sidebar"}
                    name={otherUser?.displayName || "Moji"}
                    avatarUrl={otherUser?.avatarUrl || undefined}
                  />
                  {/* todo : socket io */}
                  <StatusBadge
                    status={
                      onlineUsers.includes(otherUser?._id ?? "")
                        ? "online"
                        : "offline"
                    }
                  />
                </>
              ) : (
                <GroupChatAvatar
                  participants={chat.participants}
                  type="sidebar"
                />
              )}
            </div>

            {/* name (chat 1-1: ưu tiên biệt danh) */}
            <div className="min-w-0">
              <h2 className="font-semibold text-foreground truncate">
                {chat.type !== "group"
                  ? getParticipantName(otherUser)
                  : chat.group?.name}
              </h2>
              {isEncrypted && (
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Lock className="size-3 shrink-0" />
                  {/* header hẹp (điện thoại) thì ghi ngắn lại cho khỏi bị cắt chữ */}
                  <span className="truncate @lg:hidden">Mã hóa đầu cuối</span>
                  <span className="hidden truncate @lg:block">
                    Tin nhắn được mã hóa đầu cuối
                  </span>
                </p>
              )}
              {isAi && (
                <p className="text-xs text-muted-foreground truncate">
                  Trợ lý AI · có thể trả lời chưa chính xác
                </p>
              )}
            </div>
          </button>

          {/* nút gọi thoại / video (chỉ có ở chat direct) */}
          {chat.type === "direct" && otherUser && (
            <CallButtons
              conversationId={chat._id}
              peer={{
                ...otherUser,
                displayName: getParticipantName(otherUser),
              }}
              isOnline={onlineUsers.includes(otherUser._id)}
            />
          )}

          {/* nút gọi nhóm (chỉ có ở chat group) */}
          {chat.type === "group" && (
            <GroupCallButtons conversationId={chat._id} />
          )}

          {/* nút mở panel thông tin đoạn chat (giống nút ⓘ của Messenger) */}
          {!isAi && (
            <Button
              variant="ghost"
              size="icon"
              className="text-primary shrink-0"
              title="Thông tin về đoạn chat"
              onClick={() => setInfoOpen(true)}
            >
              <Info className="size-5" />
            </Button>
          )}

          {!isAi && (
            <ConversationInfoSheet
              convo={chat}
              open={infoOpen}
              onOpenChange={setInfoOpen}
            />
          )}
        </div>
      </div>
    </header>
  );
};

export default ChatWindowHeader;
