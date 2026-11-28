import { useEffect, useState } from "react";

// định dạng số giây thành mm:ss (hoặc h:mm:ss nếu quá 1 giờ)
export const formatCallDuration = (totalSeconds: number) => {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = String(totalSeconds % 60).padStart(2, "0");

  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
};

// đếm thời lượng cuộc gọi từ thời điểm startedAt, cập nhật mỗi giây
export const useCallDuration = (startedAt: number | null) => {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!startedAt) return;

    const intervalId = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(intervalId);
  }, [startedAt]);

  if (!startedAt) return null;

  return formatCallDuration(Math.max(0, Math.floor((now - startedAt) / 1000)));
};
