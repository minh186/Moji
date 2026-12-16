import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

interface RemoteVideoProps {
  stream: MediaStream | null;
  className?: string; // class thêm cho khung ngoài, vd. "hidden" / "invisible"
}

// Video của người bên kia: luôn hiện ĐỦ hình, không bị phóng to / cắt mất.
// Vd. cam điện thoại (khung dọc) trên màn hình máy tính (khung ngang):
// - lớp trên: object-contain → thu nhỏ hình cho vừa khung, thấy đủ từ đầu đến vai
// - lớp dưới: chính video đó phóng to + làm mờ → lấp phần trống 2 bên (giống Messenger)
const RemoteVideo = ({ stream, className }: RemoteVideoProps) => {
  const backgroundRef = useRef<HTMLVideoElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  // gắn MediaStream vào cả 2 thẻ video mỗi khi stream thay đổi
  useEffect(() => {
    if (backgroundRef.current) backgroundRef.current.srcObject = stream;
    if (videoRef.current) videoRef.current.srcObject = stream;
  }, [stream]);

  return (
    <div className={cn("absolute inset-0 overflow-hidden", className)}>
      {/* lớp nền mờ: muted để tiếng không bị phát 2 lần;
          scale-110 đẩy phần mép bị nhoè (do blur) ra ngoài khung */}
      <video
        ref={backgroundRef}
        autoPlay
        playsInline
        muted
        aria-hidden
        className="absolute inset-0 size-full scale-110 object-cover blur-2xl brightness-50"
      />

      {/* lớp chính: hiện đủ hình + phát tiếng của người bên kia */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        className="absolute inset-0 size-full object-contain"
      />
    </div>
  );
};

export default RemoteVideo;
