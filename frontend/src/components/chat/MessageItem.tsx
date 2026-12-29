import { cn, formatMessageTime } from "@/lib/utils";
import type { Conversation, Message, Participant } from "@/types/chat";
import UserAvatar from "./UserAvatar";
import { Card } from "../ui/card";
import { Badge } from "../ui/badge";
import { useState } from "react";
import CallMessageContent from "./CallMessageContent";
import FileMessageContent from "./FileMessageContent";
import ImageMessageContent from "./ImageMessageContent";
import VideoMessageContent from "./VideoMessageContent";
import VoiceMessageContent from "./VoiceMessageContent";
import MediaLightbox from "./MediaLightbox";
import MessageTimeTooltip from "./MessageTimeTooltip";
import { findSender, getParticipantName } from "@/lib/conversation";
import { splitAiMentions } from "@/lib/aiMention";
import { getImage } from "@/lib/attachment";
import { canInteract } from "@/lib/message";
import MessageActions from "../messageActions/MessageActions";
import MessageReactions from "../messageActions/MessageReactions";
import ReplyQuote from "../messageActions/ReplyQuote";
import { Pin } from "lucide-react";

interface MessageItemProps {
  message: Message;
  index: number;
  messages: Message[];
  selectedConvo: Conversation;
  lastMessageStatus: "delivered" | "seen";
  isHighlighted?: boolean; // vừa nhảy tới từ kết quả tìm kiếm → viền sáng quanh bubble
  isUnencrypted?: boolean; // chat 1-1 đã mã hóa đầu cuối mà tin này lại không (getE2eeNotes)
  aiBot?: Participant | null; // tài khoản Moji AI (để hiện tên, avatar khi AI trả lời trong nhóm)
}

const MessageItem = ({
  message,
  index,
  messages,
  selectedConvo,
  lastMessageStatus,
  isHighlighted = false,
  isUnencrypted = false,
  aiBot,
}: MessageItemProps) => {
  const [lightboxOpen, setLightboxOpen] = useState(false); // đang xem ảnh phóng to
  // bảng cảm xúc / menu 3 chấm / hộp thoại thu hồi đang mở → giữ thanh nút luôn hiện
  const [actionsOpen, setActionsOpen] = useState(false);

  // Lấy phần tin nhắn trước (tin cũ hơn, gửi ngay trước tin này)
  const prev = index + 1 < messages.length ? messages[index + 1] : undefined;

  // Hiện mốc thời gian khi:
  // - đây là tin cũ nhất đang có (không có tin trước), hoặc
  // - tin này gửi cách tin trước hơn 5 phút
  const isShowTime =
    !prev ||
    new Date(message.createdAt).getTime() - new Date(prev.createdAt).getTime() >
      300000; // 5 phút

  // tạo cờ để quyết định có tách nhóm tin nhắn không
  // (sau 1 tin nhắn hệ thống cũng tách nhóm để hiện lại avatar)
  const isGroupBreak =
    isShowTime || message.senderId !== prev?.senderId || !!prev?.isSystem;

  // lấy thông tin người gửi hiện tại để hiển thị tên và avatar
  // (Moji AI không phải thành viên nhóm, findSender tự tìm cả Moji AI)
  const participant = findSender(selectedConvo, message.senderId, aiBot);

  // tên người gửi: có biệt danh thì dùng biệt danh
  const senderName = getParticipantName(participant);

  // Mốc thời gian, luôn nằm phía TRÊN tin nhắn của nó.
  // Lưu ý: khung chat (ChatWindowBody) xếp tin nhắn bằng "flex-col-reverse",
  // tức là phần tử đứng TRƯỚC trong code sẽ hiện ở DƯỚI màn hình.
  // Nếu trả về nhiều phần tử rời nhau (<>...</>) thì mốc thời gian bị đảo xuống dưới tin nhắn,
  // nên bên dưới bọc mốc thời gian + tin nhắn trong 1 thẻ <div>:
  // bên trong thẻ đó các phần tử xếp bình thường từ trên xuống.
  const timeLabel = isShowTime && (
    <span className="mt-3 mb-1 flex justify-center px-1 text-xs text-muted-foreground">
      {formatMessageTime(new Date(message.createdAt))}
    </span>
  );

  // ── Tin nhắn hệ thống (đổi tên nhóm, đặt biệt danh, thêm/xoá thành viên...) ──
  // hiện chữ nhỏ ở giữa khung chat, không có bubble
  // data-message-id: để ChatWindowBody tìm đúng tin cần cuộn tới (bấm kết quả tìm kiếm)
  if (message.isSystem) {
    return (
      <div data-message-id={message._id}>
        {timeLabel}
        <p className="my-1 px-6 text-center text-xs text-muted-foreground break-words">
          {/* di chuột vào dòng thông báo cũng hiện giờ (ô giờ hiện bên phải,
              để không che mốc thời gian phía trên) */}
          <MessageTimeTooltip createdAt={message.createdAt} side="right">
            <span>{message.content}</span>
          </MessageTimeTooltip>
        </p>
      </div>
    );
  }

  // Hiện thanh nút cảm xúc / trả lời / 3 chấm khi di chuột vào tin không?
  // Không hiện ở: đoạn chat với Moji AI, chat 1-1 đã xoá bạn (không nhắn tiếp được),
  // thông báo hệ thống và tin đã thu hồi
  const showActions =
    selectedConvo.type !== "ai" &&
    selectedConvo.isFriend !== false &&
    canInteract(message);

  // Xác định loại nội dung
  const hasText = !!message.content;
  const image = getImage(message);
  // file, video hoặc tin nhắn thoại. decryptError: file đã mã hóa mà máy này chưa mở được
  // → chỉ hiện dòng chữ báo lý do (nằm sẵn trong content)
  const attachment = message.decryptError ? null : message.attachment;
  const hasVideo = attachment?.type === "video";
  // Ảnh/video không kèm chữ thì hiển thị sát viền bubble
  const isMediaOnly = (!!image || hasVideo) && !hasText;

  // Thanh 3 nút [☺] [↩] [⋮]: bình thường ẩn (invisible: vẫn giữ chỗ nhưng không thấy,
  // không bấm được), di chuột vào hàng tin nhắn thì hiện (group-hover/message:visible).
  // Đang mở bảng cảm xúc / menu thì luôn hiện, để menu không biến mất khi chuột rời đi
  const actionBar = (
    <div
      className={cn(
        "shrink-0 self-center",
        actionsOpen
          ? "visible"
          : "invisible group-hover/message:visible group-focus-within/message:visible",
      )}
    >
      <MessageActions message={message} onOpenChange={setActionsOpen} />
    </div>
  );

  return (
    <div data-message-id={message._id}>
      {/* Lightbox */}
      {lightboxOpen && image && (
        <MediaLightbox
          attachment={image}
          onClose={() => setLightboxOpen(false)}
        />
      )}

      {/* Mốc thời gian (ở trên tin nhắn) */}
      {timeLabel}

      {/* group/message: di chuột vào BẤT KỲ chỗ nào trên hàng của tin nhắn (cả khoảng trống
          bên cạnh) thì thanh nút hiện ra (Tailwind: group-hover/message:...)
          @container: hàng tin nhắn là một "container". Bên trong (thẻ cuộc gọi, file,
          ghi âm) dùng @[20rem]:, @[22rem]:... để đo độ rộng HÀNG TIN NHẮN chứ không đo cả
          màn hình (container query). Khi chia đôi màn hình, khung chat hẹp hơn màn hình nhiều. */}
      <div
        className={cn(
          "@container group/message flex gap-2 message-bounce mt-1",
          message.isOwn ? "justify-end" : "justify-start",
        )}
      >
        {/* avatar (nếu là tin nhắn của người khác mới cần hiện avatar) */}
        {!message.isOwn && (
          <div className="w-8 shrink-0">
            {isGroupBreak && (
              <UserAvatar
                type="chat"
                name={participant?.displayName ?? senderName}
                avatarUrl={participant?.avatarUrl ?? undefined}
              />
            )}
          </div>
        )}

        {/* thanh nút của tin mình: nằm bên TRÁI bubble */}
        {showActions && message.isOwn && actionBar}

        {/* tin nhắn */}
        <div
          className={cn(
            // min-w-0: khung chat hẹp thì bubble được co lại (ảnh thu nhỏ theo),
            // không đẩy thanh nút [☺][↩][⋮] tràn ra ngoài khung chat
            "min-w-0 max-w-xs lg:max-w-md space-y-1 flex flex-col",
            message.isOwn ? "items-end" : "items-start",
          )}
        >
          {/* chat nhóm: hiện tên (biệt danh) người gửi ở tin đầu tiên của mỗi cụm */}
          {selectedConvo.type === "group" && !message.isOwn && isGroupBreak && (
            <span className="px-1 text-xs text-muted-foreground">
              {senderName}
            </span>
          )}

          {/* đang trả lời 1 tin → trích dẫn tin gốc ở trên bubble */}
          {message.replyTo && !message.isRecalled && (
            <ReplyQuote message={message} convo={selectedConvo} aiBot={aiBot} />
          )}

          {/* tin đã ghim */}
          {message.pinnedAt && (
            <span className="flex items-center gap-1 px-1 text-xs text-muted-foreground">
              <Pin className="size-3" />
              Đã ghim
            </span>
          )}

          {/* đoạn chat đã mã hóa đầu cuối mà ảnh, file này lại không
              (tin chữ thì ghi ngay trong bubble, ở dưới) */}
          {isUnencrypted && !hasText && (
            <span className="px-1 text-xs text-muted-foreground">
              ⚠️ Tin này không được mã hóa đầu cuối
            </span>
          )}

          {/* di chuột vào bubble thì hiện giờ gửi (ô giờ hiện phía trên,
              để không che thanh nút cảm xúc / trả lời nằm bên cạnh bubble) */}
          <MessageTimeTooltip createdAt={message.createdAt} side="top">
            {message.isRecalled ? (
              // tin đã thu hồi: chỉ còn 1 dòng chữ nghiêng, không còn nội dung
              <div className="rounded-2xl border border-border px-3 py-2 text-sm italic text-muted-foreground">
                {message.isOwn
                  ? "Bạn đã thu hồi một tin nhắn"
                  : `${senderName} đã thu hồi một tin nhắn`}
              </div>
            ) : (
              <Card
                className={cn(
                  message.isOwn
                    ? "chat-bubble-sent border-0"
                    : "chat-bubble-received",
                  // Bỏ padding nếu chỉ có ảnh/video để sát viền bubble
                  isMediaOnly ? "p-0 overflow-hidden" : "p-3",
                  // max-w-full: bubble không bao giờ rộng hơn chỗ được chia (khung chat hẹp
                  // thì tên file dài tự rút gọn "...", không đè lên thanh nút ☺ ↩ ⋮)
                  "max-w-full",
                  // tin vừa nhảy tới: viền sáng, tắt dần sau vài giây
                  // (viền vẽ BÊN TRONG bubble, vì tin của mình sát mép phải khung chat,
                  //  vẽ ra ngoài thì mép phải bị cắt mất)
                  "transition-shadow duration-500",
                  isHighlighted &&
                    (message.isOwn
                      ? "inset-ring-3 inset-ring-white"
                      : "inset-ring-2 inset-ring-primary"),
                )}
              >
                {/* Ảnh (nếu có) */}
                {image && (
                  <ImageMessageContent
                    attachment={image}
                    withText={hasText}
                    onOpen={() => setLightboxOpen(true)}
                  />
                )}

                {/* Video (nếu có) */}
                {attachment?.type === "video" && (
                  <VideoMessageContent
                    attachment={attachment}
                    withText={hasText}
                  />
                )}

                {/* Tài liệu (nếu có) */}
                {attachment?.type === "file" && (
                  <div className={cn(hasText && "mb-2")}>
                    <FileMessageContent attachment={attachment} />
                  </div>
                )}

                {/* Tin nhắn thoại (nếu có) */}
                {attachment?.type === "audio" && (
                  <VoiceMessageContent attachment={attachment} />
                )}

                {/* Lịch sử cuộc gọi (nếu có) */}
                {message.call && (
                  <CallMessageContent
                    call={message.call}
                    isOwn={!!message.isOwn}
                  />
                )}

                {/* Text (nếu có) */}
                {hasText && (
                  // whitespace-pre-wrap: giữ nguyên xuống dòng (câu trả lời của AI hay có nhiều dòng)
                  // decryptError: tin mã hóa chưa đọc được → chữ nghiêng (nội dung là câu báo)
                  <p
                    className={cn(
                      "text-sm leading-relaxed break-words whitespace-pre-wrap",
                      message.decryptError && "italic opacity-80",
                    )}
                  >
                    {selectedConvo.type === "group"
                      ? // chat nhóm: tô đậm chữ "@Moji AI" (gọi Moji AI trả lời)
                        splitAiMentions(message.content!).map((part, i) => (
                          <span
                            key={i}
                            className={cn(
                              part.isMention && "font-semibold",
                              part.isMention &&
                                !message.isOwn &&
                                "text-primary",
                            )}
                          >
                            {part.text}
                          </span>
                        ))
                      : message.content}
                    {isUnencrypted && (
                      <span className="mt-1 block text-xs opacity-80">
                        ⚠️ Tin này không được mã hóa đầu cuối
                      </span>
                    )}
                  </p>
                )}
              </Card>
            )}
          </MessageTimeTooltip>

          {/* các cảm xúc (nằm đè lên mép dưới bubble) */}
          <MessageReactions
            message={message}
            convo={selectedConvo}
            aiBot={aiBot}
          />

          {/* seen/ delivered */}
          {message.isOwn && message._id === selectedConvo.lastMessage?._id && (
            <Badge
              variant="outline"
              className={cn(
                "text-xs px-1.5 py-0.5 h-4 border-0",
                lastMessageStatus === "seen"
                  ? "bg-primary/20 text-primary"
                  : "bg-muted text-muted-foreground",
              )}
            >
              {lastMessageStatus}
            </Badge>
          )}
        </div>

        {/* thanh nút của tin người khác: nằm bên PHẢI bubble */}
        {showActions && !message.isOwn && actionBar}
      </div>
    </div>
  );
};

export default MessageItem;
