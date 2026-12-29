import { E2eeSendError } from "@/lib/e2ee";
import { useAuthStore } from "@/stores/useAuthStore";
import type { Attachment, Conversation } from "@/types/chat";
import React, { useEffect, useRef, useState } from "react";
import { Button } from "../ui/button";
import { Paperclip, Mic, Send, Loader2 } from "lucide-react";
import { Input } from "../ui/input";
import EmojiPicker from "./EmojiPicker";
import AttachmentPreview from "./AttachmentPreview";
import VoiceRecorderBar from "./VoiceRecorderBar";
import AiMentionSuggestion from "./AiMentionSuggestion";
import ReplyPreviewBar from "../messageActions/ReplyPreviewBar";
import { useChatStore } from "@/stores/useChatStore";
import { useSocketStore } from "@/stores/useSocketStore";
import { useAiStore } from "@/stores/useAiStore";
import { useE2eeStore } from "@/stores/useE2eeStore";
import { useAiReplying } from "@/hooks/useAiReplying";
import { chatService } from "@/services/chatService";
import { useVoiceRecorder } from "@/hooks/useVoiceRecorder";
import { findMentionDraft, insertAiMention } from "@/lib/aiMention";
import { findAiBot, getOtherParticipant } from "@/lib/conversation";
import { uploadEncryptedFile } from "@/lib/encryptedFiles";
import {
  FILE_INPUT_ACCEPT,
  FILE_RULES,
  IMAGE_INPUT_ACCEPT,
  MAX_FILES_PER_SEND,
  VOICE_MAX_SECONDS,
  VOICE_MIN_SECONDS,
  getUploadErrorMessage,
  validatePickedFile,
  type PickedFileKind,
} from "@/lib/attachment";
import { toast } from "sonner";
import axios from "axios";

// File đã chọn từ nút 📎, đang chờ gửi
interface PickedFile {
  id: number; // mã riêng của file trong danh sách (dùng làm key, để bỏ đúng file)
  file: File;
  kind: PickedFileKind;
  previewUrl: string | null; // link tạm để xem trước (ảnh, video)
}

// File đang được gửi: là file thứ mấy trong lượt gửi (để hiện "2/5")
interface UploadingInfo {
  id: number;
  index: number; // đếm từ 1
  total: number;
}

interface UploadResult {
  imgUrl?: string; // ảnh: dùng field imgUrl như cũ
  attachment?: Attachment; // video, tài liệu: dùng field attachment
}

// Mỗi loại file có 1 hàm upload riêng. Thêm loại mới chỉ cần thêm 1 dòng ở đây
// (đoạn chat đã mã hóa đầu cuối thì loại nào cũng dùng chung uploadEncryptedFile)
const UPLOADERS: Record<
  PickedFileKind,
  (file: File, onProgress: (percent: number) => void) => Promise<UploadResult>
> = {
  image: async (file, onProgress) => ({
    imgUrl: await chatService.uploadMessageImage(file, onProgress),
  }),
  video: async (file, onProgress) => ({
    attachment: await chatService.uploadMessageVideo(file, onProgress),
  }),
  file: async (file, onProgress) => ({
    attachment: await chatService.uploadMessageFile(file, onProgress),
  }),
};

// Lấy câu báo lỗi server gửi về (vd "Moji AI đang trả lời câu trước, bạn đợi chút nhé!")
const getServerMessage = (error: unknown): string | undefined => {
  if (error instanceof E2eeSendError) return error.message; // chưa mã hóa được nên chưa gửi
  return axios.isAxiosError(error) ? error.response?.data?.message : undefined;
};

// Giải phóng link xem trước khi không cần nữa (tránh tốn bộ nhớ)
const revokePreview = (item: PickedFile) => {
  if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
};

const MessageInput = ({ selectedConvo }: { selectedConvo: Conversation }) => {
  const { user } = useAuthStore();
  const {
    sendDirectMessage,
    sendGroupMessage,
    replyTarget,
    setReplyTarget,
    conversations,
  } = useChatStore();
  const { startTyping, stopTyping } = useSocketStore();
  const { sendAiMessage } = useAiStore();
  const mustEncryptFor = useE2eeStore((s) => s.mustEncryptFor);

  // Chat với Moji AI: gửi chữ, 1 ảnh (đi chung với câu hỏi) hoặc 1 tin nhắn thoại,
  // và AI đang trả lời thì chờ trả lời xong mới hỏi tiếp
  const isAi = selectedConvo.type === "ai";
  const aiReplying = useAiReplying(selectedConvo);
  // Chat nhóm: gõ "@Moji AI" để gọi Moji AI trả lời ngay trong nhóm
  const isGroup = selectedConvo.type === "group";

  const [text, setText] = useState("");
  const [pickedFiles, setPickedFiles] = useState<PickedFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadingInfo, setUploadingInfo] = useState<UploadingInfo | null>(
    null,
  );
  const [uploadProgress, setUploadProgress] = useState(0); // % đã upload của file đang gửi

  // Đang trả lời 1 tin của đoạn chat này (bấm nút ↩ ở tin nhắn đó)
  const replyingTo =
    replyTarget?.conversationId === selectedConvo._id
      ? replyTarget.message
      : null;
  const aiBot = findAiBot(conversations, user?._id);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textInputRef = useRef<HTMLInputElement>(null);
  const previewRowRef = useRef<HTMLDivElement>(null); // hàng xem trước file
  const nextFileIdRef = useRef(1); // tăng dần, mỗi file được chọn nhận 1 mã mới

  const {
    status: recordStatus,
    elapsed,
    start: startRecording,
    stop: stopRecording,
    cancel: cancelRecording,
  } = useVoiceRecorder(VOICE_MAX_SECONDS);

  // Rời cuộc trò chuyện thì giải phóng link xem trước của các file còn lại.
  // Hàm dọn dẹp chỉ chạy lúc ô nhập bị gỡ, nên lưu danh sách mới nhất vào ref
  const pickedFilesRef = useRef<PickedFile[]>([]);
  useEffect(() => {
    pickedFilesRef.current = pickedFiles;
  }, [pickedFiles]);
  useEffect(() => {
    return () => pickedFilesRef.current.forEach(revokePreview);
  }, []);

  // Rời đoạn chat (ô nhập bị gỡ, vd đổi sang đoạn chat khác) → báo "ngừng nhập"
  // và bỏ luôn thanh "Đang trả lời" (giống chữ đang gõ dở, đổi đoạn chat là mất)
  useEffect(() => {
    const conversationId = selectedConvo._id;
    return () => {
      stopTyping(conversationId);
      const { replyTarget: current, setReplyTarget: clear } =
        useChatStore.getState();
      if (current?.conversationId === conversationId) clear(null);
    };
  }, [selectedConvo._id, stopTyping]);

  // Vừa bấm "Trả lời" ở 1 tin → đưa con trỏ vào ô nhập để gõ luôn
  const replyingToId = replyingTo?._id;
  useEffect(() => {
    if (replyingToId) textInputRef.current?.focus();
  }, [replyingToId]);

  if (!user) return null;

  // ── Chọn file từ nút 📎 (chọn được nhiều file một lúc) ─────────────────────
  // Chat với Moji AI: chỉ chọn được 1 ảnh
  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    // Reset input để có thể chọn lại cùng file
    e.target.value = "";
    if (files.length === 0) return;

    // Xem từng file là ảnh, video hay tài liệu và có quá dung lượng không
    const validFiles: { file: File; kind: PickedFileKind }[] = [];
    for (const file of files) {
      const { kind, error } = validatePickedFile(file);
      if (kind && isAi && kind !== "image") {
        toast.error(`${file.name}: Moji AI chỉ xem được ảnh`);
      } else if (kind) {
        validFiles.push({ file, kind });
      } else {
        toast.error(`${file.name}: ${error}`);
      }
    }

    // Tối đa maxFiles file mỗi lần gửi, tính cả file đã chọn trước đó
    const maxFiles = isAi ? 1 : MAX_FILES_PER_SEND;
    const slotsLeft = maxFiles - pickedFiles.length;
    if (validFiles.length > slotsLeft) {
      toast.error(
        isAi
          ? "Mỗi câu hỏi chỉ gửi kèm được 1 ảnh"
          : `Mỗi lần chỉ gửi được tối đa ${MAX_FILES_PER_SEND} file`,
      );
    }

    const newItems: PickedFile[] = validFiles
      .slice(0, Math.max(slotsLeft, 0))
      .map(({ file, kind }) => ({
        id: nextFileIdRef.current++,
        file,
        kind,
        // Ảnh, video thì tạo link tạm để xem trước ngay trên máy (chưa upload)
        previewUrl: kind === "file" ? null : URL.createObjectURL(file),
      }));

    // Thêm vào sau các file đã chọn, không thay thế file cũ
    if (newItems.length > 0) {
      setPickedFiles((prev) => [...prev, ...newItems]);
    }
  };

  // ── Bỏ 1 file khỏi danh sách đã chọn ──────────────────────────────────────
  const removePickedFile = (item: PickedFile) => {
    revokePreview(item);
    setPickedFiles((prev) => prev.filter((f) => f.id !== item.id));
  };

  // ── Đoạn chat này có mã hóa đầu cuối không? (chỉ chat 1-1 mới có) ──────────
  // Có thì ảnh, file phải mã hóa ngay trên máy rồi mới được upload
  const mustEncryptFile = async () => {
    if (selectedConvo.type !== "direct") return false;
    const peer = getOtherParticipant(selectedConvo, user._id);
    return !!peer && (await mustEncryptFor(peer._id));
  };

  // ── Gửi tin nhắn vào cuộc trò chuyện của ô nhập này (1-1 hoặc nhóm) ───────
  // replyToId: tin nhắn đang trả lời (chỉ gắn vào 1 tin nhắn của lượt gửi)
  const sendToConversation = async (
    content: string,
    imgUrl?: string,
    attachment?: Attachment,
    replyToId?: string,
  ) => {
    if (isAi) {
      await sendAiMessage(content, imgUrl, attachment);
    } else if (selectedConvo.type === "direct") {
      const otherUser = selectedConvo.participants.find(
        (p) => p._id !== user._id,
      );
      if (!otherUser) return;
      // Truyền id cuộc trò chuyện để file gửi xong vẫn vào đúng chỗ,
      // kể cả khi người dùng đã chuyển sang cuộc trò chuyện khác
      await sendDirectMessage(
        otherUser._id,
        content,
        imgUrl,
        attachment,
        selectedConvo._id,
        replyToId,
      );
    } else {
      await sendGroupMessage(
        selectedConvo._id,
        content,
        imgUrl,
        attachment,
        replyToId,
      );
    }
    // tin trả lời đã gửi xong → tắt thanh "Đang trả lời"
    if (replyToId) setReplyTarget(null);
  };

  // ── Gửi các file đã chọn: mỗi file là 1 tin nhắn riêng ────────────────────
  // Upload lần lượt từng file, xong file nào gửi tin nhắn file đó, nên server
  // mỗi lúc chỉ phải giữ 1 file. Trả về false nếu có file bị lỗi.
  // caption: chữ gửi chung với file (chỉ dùng khi hỏi Moji AI về 1 ảnh)
  // replyToId: gửi file mà không kèm chữ khi đang trả lời → file ĐẦU TIÊN là tin trả lời
  const sendPickedFiles = async (caption = "", replyToId?: string) => {
    const queue = pickedFiles;
    setUploading(true);
    // File đang gửi luôn là file đầu hàng, nên cuộn hàng xem trước về đầu
    previewRowRef.current?.scrollTo({ left: 0 });

    try {
      for (let i = 0; i < queue.length; i++) {
        const item = queue[i];

        setUploadingInfo({ id: item.id, index: i + 1, total: queue.length });
        setUploadProgress(0);

        try {
          const { file, kind } = item;
          const { imgUrl, attachment }: UploadResult = (await mustEncryptFile())
            ? {
                attachment: await uploadEncryptedFile(
                  file,
                  kind,
                  setUploadProgress,
                ),
              }
            : await UPLOADERS[kind](file, setUploadProgress);
          await sendToConversation(
            caption,
            imgUrl,
            attachment,
            i === 0 ? replyToId : undefined,
          );
        } catch (error) {
          console.error(error);
          // Moji AI từ chối câu hỏi (vd đang trả lời câu trước) → hiện đúng lý do server gửi
          const reason =
            (isAi && getServerMessage(error)) ||
            getUploadErrorMessage(error, FILE_RULES[item.kind].label);
          toast.error(
            queue.length > 1 ? `${item.file.name}: ${reason}` : reason,
          );
          // Dừng lại: file lỗi và các file sau vẫn nằm trong danh sách,
          // bấm gửi lần nữa để gửi tiếp
          return false;
        }

        // Gửi xong file nào thì bỏ file đó khỏi danh sách
        removePickedFile(item);
      }
      return true;
    } finally {
      setUploading(false);
      setUploadingInfo(null);
    }
  };

  // ── Gõ chữ → báo "đang nhập..." cho người kia, xoá hết chữ → báo ngừng ──
  const handleTextChange = (value: string) => {
    setText(value);
    if (isAi) return; // Moji AI không cần biết mình đang gõ
    if (value.trim()) {
      startTyping(selectedConvo._id);
    } else {
      stopTyping(selectedConvo._id);
    }
  };

  // ── Gửi tin nhắn (chữ và/hoặc các file đã chọn) ───────────────────────────
  const sendMessage = async () => {
    if (uploading || aiReplying) return;

    const trimmedText = text.trim();
    const hasFiles = pickedFiles.length > 0;
    if (!trimmedText && !hasFiles) return;

    setText("");
    stopTyping(selectedConvo._id); // gửi rồi thì thôi "đang nhập"

    // Hỏi Moji AI về 1 ảnh: chữ đi chung với ảnh trong 1 tin nhắn,
    // để AI biết câu hỏi đang hỏi về ảnh nào
    const textGoesWithFile = isAi && hasFiles;

    // Đang trả lời 1 tin: có chữ thì tin CHỮ là tin trả lời, chỉ có file thì file đầu tiên
    const replyToId = replyingTo?._id;

    // 1. Gửi các file trước (nếu có)
    if (hasFiles) {
      const allFilesSent = await sendPickedFiles(
        textGoesWithFile ? trimmedText : "",
        trimmedText ? undefined : replyToId,
      );
      if (!allFilesSent) {
        setText(trimmedText); // khôi phục chữ, gửi tiếp cùng các file còn lại
        return;
      }
    }

    // 2. Chữ (nếu có) là 1 tin nhắn riêng, nằm sau các file
    if (!trimmedText || textGoesWithFile) return;

    try {
      await sendToConversation(trimmedText, undefined, undefined, replyToId);
    } catch (error) {
      console.error(error);
      toast.error(
        getServerMessage(error) ||
          "Lỗi xảy ra khi gửi tin nhắn. Bạn hãy thử lại!",
      );
      setText(trimmedText); // khôi phục chữ để gửi lại
    }
  };

  // ── Ghi âm ────────────────────────────────────────────────────────────────
  const handleStartRecording = async () => {
    try {
      await startRecording();
    } catch (error) {
      console.error(error);
      toast.error(
        "Không mở được micro. Hãy cho phép trình duyệt dùng micro rồi thử lại!",
      );
    }
  };

  const sendVoiceMessage = async () => {
    // Dừng ghi (nếu đang ghi) và lấy file ghi âm
    const recording = await stopRecording();
    if (!recording) return;

    if (recording.duration < VOICE_MIN_SECONDS) {
      toast.error("Tin nhắn thoại quá ngắn");
      cancelRecording();
      return;
    }

    try {
      setUploading(true);
      const attachment = (await mustEncryptFile())
        ? await uploadEncryptedFile(recording.file, "audio")
        : await chatService.uploadMessageAudio(
            recording.file,
            recording.duration,
          );
      await sendToConversation("", undefined, attachment, replyingTo?._id);
      cancelRecording(); // gửi xong thì bỏ bản ghi, quay lại ô nhập chữ
    } catch (error) {
      console.error(error);
      // Bản ghi vẫn được giữ lại, người dùng bấm gửi lần nữa để thử lại
      toast.error(
        (isAi && getServerMessage(error)) ||
          getUploadErrorMessage(error, "tin nhắn thoại"),
      );
    } finally {
      setUploading(false);
    }
  };

  // ── Gợi ý gọi Moji AI (chỉ có ở chat nhóm) ────────────────────────────────
  // đang gõ dở "@..." ở cuối ô nhập (vd "@", "@mo") → hiện gợi ý Moji AI phía trên ô nhập
  const mentionAt = isGroup && !uploading ? findMentionDraft(text) : -1;
  const showAiMention = mentionAt !== -1;

  // chọn gợi ý → thay phần đang gõ dở bằng "@Moji AI "
  const pickAiMention = () =>
    handleTextChange(insertAiMention(text, mentionAt));

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      // đang hiện gợi ý Moji AI thì Enter là chọn gợi ý, chưa gửi tin
      if (showAiMention) {
        pickAiMention();
        return;
      }
      sendMessage();
    }
  };

  const canSend =
    (!!text.trim() || pickedFiles.length > 0) && !uploading && !aiReplying;

  // Gửi nhiều file thì cho biết đang gửi file thứ mấy, ví dụ " 2/5"
  const fileCounter =
    uploadingInfo && uploadingInfo.total > 1
      ? ` ${uploadingInfo.index}/${uploadingInfo.total}`
      : "";

  // chat nhóm: nhắc là có thể gõ @ để gọi Moji AI
  const idlePlaceholder = isGroup
    ? "Soạn tin nhắn... (gõ @ để gọi Moji AI)"
    : "Soạn tin nhắn...";

  // chat với Moji AI: đã chọn ảnh thì nhắc là gõ câu hỏi về ảnh đó
  // (viết ngắn để màn hình điện thoại hiện đủ chữ)
  const aiPlaceholder = aiReplying
    ? "Moji AI đang trả lời..."
    : pickedFiles.length > 0
      ? "Hỏi về ảnh..."
      : "Hỏi Moji AI...";

  const placeholder = uploading
    ? uploadProgress < 100
      ? `Đang tải lên${fileCounter}... ${uploadProgress}%`
      : `Đang xử lý${fileCounter}...`
    : isAi
      ? aiPlaceholder
      : idlePlaceholder;

  return (
    <div className="flex flex-col p-3 bg-background gap-2 min-h-[56px]">
      {/* ── Đang trả lời 1 tin nhắn ── */}
      {replyingTo && (
        <ReplyPreviewBar
          message={replyingTo}
          convo={selectedConvo}
          aiBot={aiBot}
          onCancel={() => setReplyTarget(null)}
        />
      )}

      {/* ── Xem trước các file đã chọn (nhiều file thì kéo ngang để xem) ── */}
      {pickedFiles.length > 0 && (
        <div
          ref={previewRowRef}
          className="flex gap-3 overflow-x-auto pt-2 pr-2 pb-1"
        >
          {pickedFiles.map((item) => (
            <AttachmentPreview
              key={item.id}
              file={item.file}
              kind={item.kind}
              previewUrl={item.previewUrl}
              onRemove={() => removePickedFile(item)}
              disabled={uploading}
              progress={uploadingInfo?.id === item.id ? uploadProgress : null}
            />
          ))}
        </div>
      )}

      {recordStatus !== "idle" ? (
        // ── Đang ghi âm: thay ô nhập bằng thanh ghi âm ──
        <VoiceRecorderBar
          status={recordStatus}
          elapsed={elapsed}
          maxSeconds={VOICE_MAX_SECONDS}
          sending={uploading}
          onCancel={cancelRecording}
          onSend={sendVoiceMessage}
        />
      ) : (
        // ── Input row ──
        <div className="flex items-center gap-2">
          {/* Hidden file input (multiple: chọn được nhiều file một lúc,
              chat với Moji AI thì chỉ chọn 1 ảnh) */}
          <input
            ref={fileInputRef}
            type="file"
            multiple={!isAi}
            accept={isAi ? IMAGE_INPUT_ACCEPT : FILE_INPUT_ACCEPT}
            className="hidden"
            onChange={handleFileSelect}
          />

          {/* Nút 📎: chọn ảnh, video hoặc tài liệu (chat với Moji AI: chỉ ảnh) */}
          <Button
            variant="ghost"
            size="icon"
            className="hover:bg-primary/10 transition-smooth shrink-0"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            title={isAi ? "Gửi ảnh cho Moji AI" : "Gửi ảnh, video hoặc file"}
          >
            <Paperclip className="size-4" />
          </Button>

          {/* Nút 🎤: ghi âm tin nhắn thoại (chat với Moji AI: hỏi bằng giọng nói,
              AI đang trả lời thì chờ xong mới ghi được) */}
          <Button
            variant="ghost"
            size="icon"
            className="hover:bg-primary/10 transition-smooth shrink-0"
            onClick={handleStartRecording}
            disabled={uploading || pickedFiles.length > 0 || aiReplying}
            title={
              isAi ? "Hỏi Moji AI bằng giọng nói" : "Ghi âm tin nhắn thoại"
            }
          >
            <Mic className="size-4" />
          </Button>

          {/* Text input */}
          <div className="flex-1 relative">
            {/* Gợi ý gọi Moji AI (chat nhóm, đang gõ dở "@...") */}
            {showAiMention && <AiMentionSuggestion onPick={pickAiMention} />}

            <Input
              ref={textInputRef}
              onKeyDown={(e) => {
                // Esc: thôi trả lời (onKeyPress không nhận phím Esc nên bắt ở đây)
                if (e.key === "Escape" && replyingTo) setReplyTarget(null);
              }}
              onKeyPress={handleKeyPress}
              value={text}
              onChange={(e) => handleTextChange(e.target.value)}
              placeholder={placeholder}
              disabled={uploading}
              className="pr-10 h-9 bg-white border-border/50 focus:border-primary/50 transition-smooth"
            />

            {/* Emoji picker */}
            <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center">
              <Button
                asChild
                variant="ghost"
                size="icon"
                className="size-8 hover:bg-primary/10 transition-smooth"
              >
                <div>
                  <EmojiPicker
                    onChange={(emoji: string) =>
                      handleTextChange(`${text}${emoji}`)
                    }
                  />
                </div>
              </Button>
            </div>
          </div>

          {/* Nút gửi */}
          <Button
            onClick={sendMessage}
            className="bg-gradient-chat hover:shadow-glow transition-smooth hover:scale-105 shrink-0"
            disabled={!canSend}
            title="Gửi"
          >
            {uploading ? (
              <Loader2 className="size-4 text-white animate-spin" />
            ) : (
              <Send className="size-4 text-white" />
            )}
          </Button>
        </div>
      )}
    </div>
  );
};

export default MessageInput;
