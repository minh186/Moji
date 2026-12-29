import { useState } from "react";
import {
  ArrowLeft,
  ChevronRight,
  FileText,
  Image,
  Lock,
  LogOut,
  PenLine,
  Search,
  ShieldCheck,
  Type,
  UserMinus,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "../ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";
import { Button } from "../ui/button";
import UserAvatar from "../chat/UserAvatar";
import ActivityText from "../chat/ActivityText";
import GroupChatAvatar from "../chat/GroupChatAvatar";
import InfoMenuItem from "./InfoMenuItem";
import NicknameDialog from "./NicknameDialog";
import RenameGroupDialog from "./RenameGroupDialog";
import AddMembersDialog from "./AddMembersDialog";
import MembersView from "./MembersView";
import SharedAttachmentList from "./SharedAttachmentList";
import MessageSearchView from "./MessageSearchView";
import ConfirmDialog from "./ConfirmDialog";
import SafetyNumberDialog from "../e2ee/SafetyNumberDialog";
import { useE2eeStore } from "@/stores/useE2eeStore";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useFriendStore } from "@/stores/useFriendStore";
import {
  getConversationName,
  getOtherParticipant,
  getParticipantName,
} from "@/lib/conversation";
import { getErrorMessage } from "@/lib/utils";
import type { Conversation, SharedAttachmentKind } from "@/types/chat";

interface ConversationInfoSheetProps {
  convo: Conversation;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

// Màn hình đang hiện trong panel: menu chính, danh sách thành viên, file đã gửi, hoặc tìm kiếm
type View = "main" | "members" | "attachments" | "search";

// Tiêu đề của từng màn hình con
const SUB_VIEW_TITLES: Record<Exclude<View, "main">, string> = {
  members: "Thành viên",
  attachments: "File phương tiện và file",
  search: "Tìm kiếm trong đoạn chat",
};

// Hộp thoại đang mở (chỉ mở 1 cái 1 lúc)
type DialogName =
  | "nickname"
  | "rename"
  | "add"
  | "unfriend"
  | "leave"
  | "safety-number"
  | null;

// Panel "Thông tin về đoạn chat" trượt ra từ bên phải (giống cột phải của Messenger)
const ConversationInfoSheet = ({
  convo,
  open,
  onOpenChange,
}: ConversationInfoSheetProps) => {
  const { user } = useAuthStore();
  const { leaveGroup } = useChatStore();
  const { removeFriend } = useFriendStore();

  const [view, setView] = useState<View>("main");
  const [attachmentTab, setAttachmentTab] =
    useState<SharedAttachmentKind>("media");
  const [dialog, setDialog] = useState<DialogName>(null);
  // từ khoá vừa tìm trước khi bấm vào 1 kết quả: mở lại panel thì thấy lại danh sách đó
  const [lastKeyword, setLastKeyword] = useState("");

  const isGroup = convo.type === "group";
  const otherUser = isGroup ? null : getOtherParticipant(convo, user?._id);
  const name = getConversationName(convo, user?._id);

  // chat 1-1 và cả 2 người đã bật → tin nhắn gửi đi (chữ, ảnh, file...) được mã hóa đầu cuối
  const e2eeStatus = useE2eeStore((s) => s.status);
  const peerKeys = useE2eeStore((s) => s.peerKeys[otherUser?._id ?? ""]);
  const isEncrypted = !isGroup && e2eeStatus === "ready" && !!peerKeys;

  const closeDialog = (value: boolean) => !value && setDialog(null);

  const openAttachments = (tab: SharedAttachmentKind) => {
    setAttachmentTab(tab);
    setView("attachments");
  };

  // ── Xoá bạn (chat 1-1) ──
  const handleUnfriend = async () => {
    if (!otherUser) return;
    try {
      await removeFriend(otherUser._id);
      toast.success(
        `Đã xoá ${getParticipantName(otherUser)} khỏi danh sách bạn bè`,
      );
    } catch (error) {
      toast.error(getErrorMessage(error, "Không xoá được bạn. Hãy thử lại!"));
      throw error;
    }
  };

  // ── Rời nhóm (chat nhóm) ──
  const handleLeave = async () => {
    try {
      await leaveGroup(convo._id);
      onOpenChange(false);
      toast.success(`Bạn đã rời nhóm "${name}"`);
    } catch (error) {
      toast.error(getErrorMessage(error, "Không rời được nhóm. Hãy thử lại!"));
      throw error;
    }
  };

  // ── Bấm vào 1 kết quả tìm kiếm (khung chat đã nhảy tới tin đó) ──
  // Đóng panel để thấy tin nhắn, nhưng giữ màn hình tìm kiếm + từ khoá:
  // mở lại panel là thấy lại danh sách kết quả, bấm tiếp kết quả khác được ngay
  const handleJump = (keyword: string) => {
    setLastKeyword(keyword);
    onOpenChange(false);
  };

  // tiêu đề + nút quay lại khi đang ở màn hình con
  const subViewTitle = view === "main" ? "" : SUB_VIEW_TITLES[view];

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={(value) => {
          onOpenChange(value);
          // tự đóng panel (nút X, Esc, bấm ra ngoài) thì lần sau mở lại ở menu chính
          if (!value) {
            setView("main");
            setLastKeyword("");
          }
        }}
      >
        <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-sm beautiful-scrollbar">
          {view === "main" ? (
            <>
              {/* ── Avatar + tên ── */}
              <SheetHeader className="items-center pt-8 text-center">
                {isGroup ? (
                  <GroupChatAvatar
                    participants={convo.participants}
                    type="sidebar"
                  />
                ) : (
                  <UserAvatar
                    type="profile"
                    name={otherUser?.displayName ?? ""}
                    avatarUrl={otherUser?.avatarUrl ?? undefined}
                  />
                )}
                <SheetTitle className="mt-2 text-lg">{name}</SheetTitle>
                <SheetDescription>
                  {isGroup ? (
                    `${convo.participants.length} thành viên`
                  ) : (
                    <ActivityText
                      participant={otherUser}
                      className="justify-center"
                    />
                  )}
                </SheetDescription>
              </SheetHeader>

              {isEncrypted && (
                <p className="flex items-center justify-center gap-1 px-4 pb-4 text-xs text-muted-foreground">
                  <Lock className="size-3 shrink-0" />
                  Tin nhắn được mã hóa đầu cuối
                </p>
              )}

              {/* ── Nút tròn "Tìm kiếm" dưới tên (giống Messenger) ── */}
              <div className="flex justify-center pb-4">
                <button
                  type="button"
                  className="flex flex-col items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                  onClick={() => setView("search")}
                >
                  <span className="flex size-9 items-center justify-center rounded-full bg-muted">
                    <Search className="size-4" />
                  </span>
                  Tìm kiếm
                </button>
              </div>

              <div className="space-y-4 px-3 pb-6">
                {/* ── Tuỳ chỉnh đoạn chat ── */}
                <section>
                  <h3 className="px-2 pb-1 text-xs font-semibold uppercase text-muted-foreground">
                    Tuỳ chỉnh đoạn chat
                  </h3>
                  {isGroup && (
                    <InfoMenuItem
                      icon={<Type />}
                      label="Đổi tên đoạn chat"
                      onClick={() => setDialog("rename")}
                    />
                  )}
                  <InfoMenuItem
                    icon={<PenLine />}
                    label="Chỉnh sửa biệt danh"
                    onClick={() => setDialog("nickname")}
                  />
                </section>

                {/* ── Thành viên (chỉ chat nhóm) ── */}
                {isGroup && (
                  <section>
                    <h3 className="px-2 pb-1 text-xs font-semibold uppercase text-muted-foreground">
                      Thành viên trong đoạn chat
                    </h3>
                    <InfoMenuItem
                      icon={<Users />}
                      label={`Xem thành viên (${convo.participants.length})`}
                      onClick={() => setView("members")}
                      trailing={<ChevronRight />}
                    />
                    <InfoMenuItem
                      icon={<UserPlus />}
                      label="Thêm người"
                      onClick={() => setDialog("add")}
                    />
                  </section>
                )}

                {/* ── File đã gửi ── */}
                <section>
                  <h3 className="px-2 pb-1 text-xs font-semibold uppercase text-muted-foreground">
                    File phương tiện và file
                  </h3>
                  <InfoMenuItem
                    icon={<Image />}
                    label="File phương tiện"
                    onClick={() => openAttachments("media")}
                    trailing={<ChevronRight />}
                  />
                  <InfoMenuItem
                    icon={<FileText />}
                    label="File"
                    onClick={() => openAttachments("file")}
                    trailing={<ChevronRight />}
                  />
                </section>

                {/* ── Mã hóa đầu cuối (chỉ chat 1-1, khi cả 2 bên đã có khóa) ── */}
                {isEncrypted && (
                  <section>
                    <h3 className="px-2 pb-1 text-xs font-semibold uppercase text-muted-foreground">
                      Mã hóa đầu cuối
                    </h3>
                    <InfoMenuItem
                      icon={<ShieldCheck />}
                      label="Xem mã bảo mật"
                      onClick={() => setDialog("safety-number")}
                    />
                  </section>
                )}

                {/* ── Hành động khó hoàn tác ── */}
                <section>
                  <h3 className="px-2 pb-1 text-xs font-semibold uppercase text-muted-foreground">
                    Quyền riêng tư
                  </h3>
                  {isGroup ? (
                    <InfoMenuItem
                      icon={<LogOut />}
                      label="Rời nhóm"
                      destructive
                      onClick={() => setDialog("leave")}
                    />
                  ) : convo.isFriend === false ? (
                    <p className="px-2 py-2 text-sm text-muted-foreground">
                      Hai bạn không còn là bạn bè.
                    </p>
                  ) : (
                    <InfoMenuItem
                      icon={<UserMinus />}
                      label="Xoá bạn bè"
                      destructive
                      onClick={() => setDialog("unfriend")}
                    />
                  )}
                </section>
              </div>
            </>
          ) : (
            <>
              {/* ── Màn hình con: có nút quay lại ── */}
              <SheetHeader className="flex-row items-center gap-2 border-b px-3 py-3">
                <Button
                  size="icon-sm"
                  variant="ghost"
                  title="Quay lại"
                  onClick={() => setView("main")}
                >
                  <ArrowLeft className="size-4" />
                </Button>
                <SheetTitle>{subViewTitle}</SheetTitle>
                <SheetDescription className="sr-only">{name}</SheetDescription>
              </SheetHeader>

              <div className="px-3 py-3">
                {view === "search" && (
                  <MessageSearchView
                    convo={convo}
                    initialKeyword={lastKeyword}
                    onJump={handleJump}
                  />
                )}

                {view === "members" && (
                  <MembersView
                    convo={convo}
                    onAddClick={() => setDialog("add")}
                  />
                )}

                {view === "attachments" && (
                  <Tabs
                    value={attachmentTab}
                    onValueChange={(value) =>
                      setAttachmentTab(value as SharedAttachmentKind)
                    }
                  >
                    <TabsList className="w-full">
                      <TabsTrigger value="media">File phương tiện</TabsTrigger>
                      <TabsTrigger value="file">File</TabsTrigger>
                    </TabsList>
                    <TabsContent value="media">
                      <SharedAttachmentList
                        conversationId={convo._id}
                        kind="media"
                      />
                    </TabsContent>
                    <TabsContent value="file">
                      <SharedAttachmentList
                        conversationId={convo._id}
                        kind="file"
                      />
                    </TabsContent>
                  </Tabs>
                )}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      {/* ── Các hộp thoại: chỉ render khi mở, để mỗi lần mở là dữ liệu mới ── */}
      {dialog === "nickname" && (
        <NicknameDialog convo={convo} open onOpenChange={closeDialog} />
      )}
      {dialog === "rename" && (
        <RenameGroupDialog convo={convo} open onOpenChange={closeDialog} />
      )}
      {dialog === "add" && (
        <AddMembersDialog convo={convo} open onOpenChange={closeDialog} />
      )}
      {dialog === "safety-number" && otherUser && (
        <SafetyNumberDialog
          peerId={otherUser._id}
          peerName={getParticipantName(otherUser)}
          open
          onOpenChange={closeDialog}
        />
      )}
      <ConfirmDialog
        open={dialog === "unfriend"}
        onOpenChange={closeDialog}
        title="Xoá bạn bè?"
        description={`Bạn và ${name} sẽ không còn là bạn bè và không nhắn tin cho nhau được nữa. Tin nhắn cũ vẫn được giữ lại.`}
        confirmLabel="Xoá bạn bè"
        onConfirm={handleUnfriend}
      />
      <ConfirmDialog
        open={dialog === "leave"}
        onOpenChange={closeDialog}
        title="Rời nhóm?"
        description="Bạn sẽ không nhận được tin nhắn của nhóm này nữa. Nếu bạn là trưởng nhóm, quyền trưởng nhóm sẽ chuyển cho thành viên vào nhóm sớm nhất."
        confirmLabel="Rời nhóm"
        onConfirm={handleLeave}
      />
    </>
  );
};

export default ConversationInfoSheet;
