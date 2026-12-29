import { useState } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { Button } from "../ui/button";
import PinInput from "./PinInput";
import { isWeakPin, PIN_LENGTH } from "@/lib/e2ee";
import { getErrorMessage } from "@/lib/utils";
import { useAuthStore } from "@/stores/useAuthStore";
import { useE2eeStore } from "@/stores/useE2eeStore";
import type { E2eeDialogMode } from "@/types/e2ee";

type Mode = NonNullable<E2eeDialogMode>;

// Chữ của từng loại hộp thoại
interface DialogTexts {
  title: string;
  description: string;
  submit: string; // chữ trên nút chính
}

// Máy này không có khóa, nhưng máy khác của mình có thể còn → đặt lại PIN ở đó thì không mất tin
const OTHER_DEVICE_TIP =
  "Nếu có máy khác đang đọc được tin nhắn, hãy đặt lại mã PIN trên máy đó để không mất tin: mở menu tài khoản, bấm Đổi Mã PIN rồi Quên mã PIN.";

const TEXTS: Record<Mode, DialogTexts> = {
  setup: {
    title: "Bật mã hóa đầu cuối",
    description:
      "Tin nhắn, ảnh, video, file và ghi âm trong chat 1-1 sẽ được khóa ngay trên máy bạn, chỉ bạn và người nhận mở được. Hãy tạo mã PIN 6 số khó đoán để xem lại tin nhắn khi đăng nhập ở máy khác. Moji không lưu mã này nên không lấy lại giúp bạn được.",
    submit: "Bật mã hóa",
  },
  unlock: {
    title: "Nhập mã PIN",
    description:
      "Máy này chưa có khóa để đọc tin nhắn mã hóa. Hãy nhập mã PIN 6 số bạn đã tạo.",
    submit: "Mở khóa",
  },
  reset: {
    title: "Tạo khóa mới",
    description: `${OTHER_DEVICE_TIP} Còn tạo khóa mới thì tin nhắn đã mã hóa trước đây sẽ không đọc lại được, và bạn bè sẽ thấy thông báo khóa của bạn đã thay đổi.`,
    submit: "Tạo khóa mới",
  },
  "change-pin": {
    title: "Đổi mã PIN",
    description: "Tin nhắn cũ vẫn đọc được bình thường sau khi đổi mã PIN.",
    submit: "Đổi mã PIN",
  },
  "reset-pin": {
    title: "Đặt lại mã PIN",
    description:
      "Máy này vẫn còn khóa của bạn nên không cần mã PIN cũ. Tin nhắn cũ vẫn đọc được bình thường sau khi đặt lại.",
    submit: "Đặt lại mã PIN",
  },
};

// Câu báo khi làm xong
const DONE_TEXTS: Record<Mode, string> = {
  setup: "Đã bật mã hóa đầu cuối",
  unlock: "Đã mở khóa tin nhắn",
  reset: "Đã tạo khóa mới",
  "change-pin": "Đã đổi mã PIN",
  "reset-pin": "Đã đặt lại mã PIN",
};

// Quên PIN (hoặc PIN bị khóa) thì làm gì: máy này còn khóa → chỉ cần đặt PIN mới. Không còn
// → phải tạo khóa mới. (khóa cất từ bản code trước không xuất ra được, coi như không còn)
const useForgotPinMode = () =>
  useE2eeStore((s) =>
    s.status === "ready" && s.myKeys?.privateKey.extractable
      ? "reset-pin"
      : "reset",
  );

const E2eeForm = ({ mode }: { mode: Mode }) => {
  const userId = useAuthStore((s) => s.user?._id);
  const {
    status,
    createKeys,
    unlockWithPin,
    changePin,
    resetPin,
    openDialog,
    closeDialog,
  } = useE2eeStore();
  const forgotPinMode = useForgotPinMode();

  const [currentPin, setCurrentPin] = useState(""); // PIN đang dùng (mở khóa, đổi PIN)
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const needsCurrent = mode === "unlock" || mode === "change-pin";
  const needsNew = mode !== "unlock";
  // mở từ nút "Quên mã PIN?" → có nút quay lại màn hình trước đó
  const canGoBack = mode === "reset" || mode === "reset-pin";

  const isFilled =
    (!needsCurrent || currentPin.length === PIN_LENGTH) &&
    (!needsNew ||
      (newPin.length === PIN_LENGTH && confirmPin.length === PIN_LENGTH));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId || !isFilled || saving) return;

    if (needsNew && isWeakPin(newPin)) {
      setError(
        "Mã PIN này quá dễ đoán. Đừng dùng dãy số liền nhau hoặc lặp lại nhé.",
      );
      return;
    }
    if (needsNew && newPin !== confirmPin) {
      setError("Hai mã PIN không giống nhau");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      let problem: string | null;
      if (mode === "unlock") problem = await unlockWithPin(userId, currentPin);
      else if (mode === "change-pin")
        problem = await changePin(currentPin, newPin);
      else if (mode === "reset-pin") problem = await resetPin(newPin);
      else problem = await createKeys(userId, newPin);

      if (problem) {
        setError(problem);
        setCurrentPin("");
        return;
      }
      toast.success(DONE_TEXTS[mode]);
    } catch (error) {
      console.error("Lỗi mã hóa đầu cuối", error);
      setError(getErrorMessage(error, "Có lỗi xảy ra. Hãy thử lại!"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      {needsCurrent && (
        <PinInput
          id="e2ee-current-pin"
          label={mode === "unlock" ? "Mã PIN" : "Mã PIN hiện tại"}
          value={currentPin}
          onChange={setCurrentPin}
          autoFocus
        />
      )}
      {needsNew && (
        <>
          <PinInput
            id="e2ee-new-pin"
            label="Mã PIN mới"
            value={newPin}
            onChange={setNewPin}
            autoFocus={!needsCurrent}
          />
          <PinInput
            id="e2ee-confirm-pin"
            label="Nhập lại mã PIN"
            value={confirmPin}
            onChange={setConfirmPin}
          />
        </>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {needsCurrent && (
        <Button
          type="button"
          variant="link"
          className="h-auto p-0"
          onClick={() => openDialog(forgotPinMode)}
        >
          Quên mã PIN?
        </Button>
      )}

      <DialogFooter>
        <Button
          type="button"
          variant="ghost"
          disabled={saving}
          onClick={() => {
            if (!canGoBack) closeDialog();
            else openDialog(status === "ready" ? "change-pin" : "unlock");
          }}
        >
          {canGoBack ? "Quay lại" : mode === "change-pin" ? "Huỷ" : "Để sau"}
        </Button>
        <Button
          type="submit"
          variant={mode === "reset" ? "destructive" : "default"}
          disabled={!isFilled || saving}
        >
          {saving ? "Đang xử lý..." : TEXTS[mode].submit}
        </Button>
      </DialogFooter>
    </form>
  );
};

// Hộp thoại mã hóa đầu cuối: bật / nhập PIN / đổi PIN / đặt lại PIN / tạo khóa mới.
// Đặt 1 lần ở ChatAppPage, mở từ bất kỳ đâu bằng useE2eeStore.openDialog(...)
const E2eeDialog = () => {
  const dialog = useE2eeStore((s) => s.dialog);
  const openDialog = useE2eeStore((s) => s.openDialog);
  const closeDialog = useE2eeStore((s) => s.closeDialog);
  const attemptsLeft = useE2eeStore((s) => s.info?.attemptsLeft);
  const forgotPinMode = useForgotPinMode();

  if (!dialog) return null;

  // Hết lượt thử: nhập đúng PIN cũng không được nữa → phải có PIN mới
  const isPinLocked =
    attemptsLeft === 0 && (dialog === "unlock" || dialog === "change-pin");
  const texts = isPinLocked
    ? {
        title: "Mã PIN đã bị khóa",
        description: `Mã PIN này đã bị nhập sai quá nhiều lần nên không dùng được nữa. ${
          forgotPinMode === "reset-pin"
            ? "Máy này vẫn còn khóa nên bạn đặt lại được mã PIN mà không mất tin nhắn."
            : OTHER_DEVICE_TIP
        }`,
      }
    : TEXTS[dialog];

  return (
    <Dialog open onOpenChange={(open) => !open && closeDialog()}>
      <DialogContent className="sm:max-w-[425px] border-none">
        <DialogHeader>
          <DialogTitle>{texts.title}</DialogTitle>
          <DialogDescription>{texts.description}</DialogDescription>
        </DialogHeader>
        {isPinLocked ? (
          <DialogFooter>
            <Button variant="ghost" onClick={closeDialog}>
              Để sau
            </Button>
            <Button onClick={() => openDialog(forgotPinMode)}>
              {TEXTS[forgotPinMode].submit}
            </Button>
          </DialogFooter>
        ) : (
          // key: đổi loại hộp thoại thì các ô nhập bắt đầu lại từ đầu
          <E2eeForm key={dialog} mode={dialog} />
        )}
      </DialogContent>
    </Dialog>
  );
};

export default E2eeDialog;
