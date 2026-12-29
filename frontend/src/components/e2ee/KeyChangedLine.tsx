// Dòng báo trong khung chat 1-1: từ đây trở xuống bạn chat dùng khóa mới
// (kiểu chữ giống thông báo hệ thống trong MessageItem)
const KeyChangedLine = ({ peerName }: { peerName: string }) => (
  <p className="my-2 px-6 text-center text-xs text-muted-foreground break-words">
    🔑 Khóa mã hóa của {peerName} đã thay đổi
  </p>
);

export default KeyChangedLine;
