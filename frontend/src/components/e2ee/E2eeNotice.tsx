import { useState, type ReactNode } from "react";
import { Button } from "../ui/button";
import SafetyNumberDialog from "./SafetyNumberDialog";
import { isE2eeSupported } from "@/lib/e2ee";
import { useE2eeStore } from "@/stores/useE2eeStore";

interface E2eeNoticeProps {
  peerId: string;
  peerName: string;
}

// 1 dòng nhắc: câu chữ, có thể kèm nút bấm
const Notice = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-t bg-background px-4 pt-2 text-center text-xs text-muted-foreground">
    {children}
  </div>
);

const NoticeButton = ({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) => (
  <Button variant="link" className="h-auto p-0 text-xs" onClick={onClick}>
    {label}
  </Button>
);

// Dòng nhắc nằm ngay trên ô nhập của chat 1-1, chỉ hiện khi có việc cần biết:
// chưa nhập PIN, tin gửi đi CHƯA được mã hóa, hoặc khóa của người kia vừa đổi.
// (mọi thứ bình thường thì không cần nhắc, chỉ có dòng "Tin nhắn được mã hóa đầu cuối"
// trong panel thông tin đoạn chat, mở bằng nút ⓘ)
const E2eeNotice = ({ peerId, peerName }: E2eeNoticeProps) => {
  const status = useE2eeStore((s) => s.status);
  // null = đã hỏi server và người kia chưa bật (undefined = chưa hỏi xong)
  const peerKeys = useE2eeStore((s) => s.peerKeys[peerId]);
  const openDialog = useE2eeStore((s) => s.openDialog);
  const acceptPeerKeyChange = useE2eeStore((s) => s.acceptPeerKeyChange);
  const [safetyNumberOpen, setSafetyNumberOpen] = useState(false);

  if (status === "locked") {
    return (
      <Notice>
        <span>Nhập mã PIN để đọc và gửi tin nhắn được mã hóa đầu cuối.</span>
        <Button size="sm" onClick={() => openDialog("unlock")}>
          Nhập mã PIN
        </Button>
      </Notice>
    );
  }

  if (status === "unsupported") {
    return (
      <Notice>
        {isE2eeSupported()
          ? "Mã hóa đầu cuối chưa dùng được lúc này nên tin nhắn gửi đi chưa được mã hóa."
          : "Trình duyệt này không dùng được mã hóa đầu cuối (cần mở Moji bằng https) nên tin nhắn gửi đi chưa được mã hóa."}
      </Notice>
    );
  }

  if (status === "off") {
    return (
      <Notice>
        <span>
          {/* có khóa của người kia = máy này từng mã hóa với họ → không gửi chữ thường nữa */}
          {peerKeys
            ? "Đoạn chat này đang được mã hóa đầu cuối. Hãy bật lại mã hóa để nhắn tiếp."
            : "Bạn chưa bật mã hóa đầu cuối nên tin nhắn gửi đi chưa được mã hóa."}
        </span>
        <NoticeButton label="Bật ngay" onClick={() => openDialog("setup")} />
      </Notice>
    );
  }

  if (status === "ready" && peerKeys === null) {
    return (
      <Notice>
        {peerName} chưa bật mã hóa đầu cuối nên tin nhắn gửi đi chưa được mã
        hóa.
      </Notice>
    );
  }

  if (status === "ready" && peerKeys?.changed) {
    return (
      <Notice>
        <span>
          ⚠️ Khóa mã hóa của {peerName} đã thay đổi. Có thể {peerName} vừa tạo
          khóa mới vì quên mã PIN, nhưng hai bạn nên so lại mã bảo mật cho chắc.
        </span>
        <NoticeButton
          label="Xem mã bảo mật"
          onClick={() => setSafetyNumberOpen(true)}
        />
        <NoticeButton
          label="Đã hiểu"
          onClick={() => acceptPeerKeyChange(peerId)}
        />
        {safetyNumberOpen && (
          <SafetyNumberDialog
            peerId={peerId}
            peerName={peerName}
            open
            onOpenChange={setSafetyNumberOpen}
          />
        )}
      </Notice>
    );
  }

  return null;
};

export default E2eeNotice;
