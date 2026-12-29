import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { computeSafetyNumber } from "@/lib/e2ee";
import { useE2eeStore } from "@/stores/useE2eeStore";

interface SafetyNumberDialogProps {
  peerId: string;
  peerName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

// "Mã bảo mật" của đoạn chat: 60 chữ số tính từ khóa công khai của 2 người.
// 2 máy hiện cùng 1 mã = không ai đánh tráo khóa ở giữa (giống Messenger / Signal)
const SafetyNumberDialog = ({
  peerId,
  peerName,
  open,
  onOpenChange,
}: SafetyNumberDialogProps) => {
  const myKeys = useE2eeStore((s) => s.myKeys);
  const peerPublicKey = useE2eeStore((s) => s.peerKeys[peerId]?.publicKey);
  const [groups, setGroups] = useState<string[]>([]);

  useEffect(() => {
    if (!myKeys || !peerPublicKey) return;
    let ignore = false;
    computeSafetyNumber(
      { userId: myKeys.userId, publicKey: myKeys.publicKey },
      { userId: peerId, publicKey: peerPublicKey },
    ).then((result) => !ignore && setGroups(result));
    return () => {
      ignore = true;
    };
  }, [myKeys, peerId, peerPublicKey]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[425px] border-none">
        <DialogHeader>
          <DialogTitle>Mã bảo mật</DialogTitle>
          <DialogDescription>
            So mã này với mã trên máy của {peerName} (gặp mặt hoặc gọi video; mở
            Thông tin về đoạn chat, bấm Xem mã bảo mật). Hai mã giống nhau nghĩa
            là không ai đánh tráo khóa ở giữa. Khác nhau thì đừng nhắn chuyện
            riêng tư ở đây.
          </DialogDescription>
        </DialogHeader>
        <div
          data-testid="safety-number"
          className="grid grid-cols-4 gap-x-2 gap-y-3 rounded-lg bg-muted p-4 text-center font-mono text-base tabular-nums"
        >
          {groups.map((group, index) => (
            <span key={index}>{group}</span>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default SafetyNumberDialog;
