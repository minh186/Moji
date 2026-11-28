import { useCallback, useEffect, useRef, useState } from "react";

// idle: chưa ghi | recording: đang ghi | stopped: đã dừng (hết 2 phút), chờ gửi
export type VoiceRecorderStatus = "idle" | "recording" | "stopped";

export interface VoiceRecording {
  file: File; // file ghi âm để upload
  duration: number; // thời lượng (giây)
}

// Định dạng ghi âm theo thứ tự ưu tiên:
// Chrome, Edge, Firefox ghi được webm; Safari chỉ ghi được mp4
const PREFERRED_MIME_TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
];

// Đuôi file tương ứng với từng định dạng
const FILE_EXTENSIONS: Record<string, string> = {
  "audio/webm": "webm",
  "audio/mp4": "m4a",
  "audio/ogg": "ogg",
};

const pickMimeType = () =>
  PREFERRED_MIME_TYPES.find((type) => MediaRecorder.isTypeSupported(type));

// Hook ghi âm bằng MediaRecorder (API có sẵn của trình duyệt)
export const useVoiceRecorder = (maxSeconds: number) => {
  const [status, setStatus] = useState<VoiceRecorderStatus>("idle");
  const [elapsed, setElapsed] = useState(0); // số giây đã ghi

  // useRef: lưu giá trị qua các lần render mà không làm component render lại
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedAtRef = useRef(0);
  const recordingRef = useRef<VoiceRecording | null>(null); // bản ghi đã xong
  const stopPromiseRef = useRef<Promise<VoiceRecording | null> | null>(null);
  const resolveStopRef = useRef<
    ((recording: VoiceRecording | null) => void) | null
  >(null);
  const startingRef = useRef(false); // đang chờ người dùng cho phép micro
  const generationRef = useRef(0); // tăng lên mỗi lần huỷ, để bỏ lần start đang dở

  const clearTimer = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  // Dừng ghi và trả về file ghi âm (Promise vì trình duyệt cần chút thời gian
  // để gom dữ liệu, xong mới gọi onstop)
  const stop = useCallback((): Promise<VoiceRecording | null> => {
    const recorder = recorderRef.current;
    if (!recorder) return Promise.resolve(null);

    // Đã dừng rồi (ví dụ tự dừng khi hết 2 phút): trả lại bản ghi cũ
    if (recorder.state === "inactive") {
      return stopPromiseRef.current ?? Promise.resolve(recordingRef.current);
    }

    clearTimer();
    stopPromiseRef.current = new Promise((resolve) => {
      resolveStopRef.current = resolve;
    });
    recorder.stop(); // trình duyệt sẽ gọi recorder.onstop (khai báo trong start)
    return stopPromiseRef.current;
  }, []);

  // Huỷ: tắt micro và bỏ bản ghi (cũng dùng để dọn dẹp sau khi gửi xong)
  const cancel = useCallback(() => {
    const recorder = recorderRef.current;
    recorderRef.current = null; // đánh dấu đã huỷ để onstop bỏ qua bản ghi
    generationRef.current += 1;

    clearTimer();
    if (recorder && recorder.state !== "inactive") recorder.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;

    recordingRef.current = null;
    stopPromiseRef.current = null;
    setStatus("idle");
    setElapsed(0);
  }, []);

  // Bắt đầu ghi: xin quyền micro rồi ghi
  const start = useCallback(async () => {
    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      throw new Error("Trình duyệt không hỗ trợ ghi âm");
    }

    // Bấm nút micro 2 lần liên tiếp thì chỉ ghi 1 lần
    if (startingRef.current) return;
    startingRef.current = true;
    const generation = generationRef.current;

    let stream: MediaStream;
    try {
      // Trình duyệt sẽ hỏi người dùng có cho phép dùng micro không
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } finally {
      startingRef.current = false;
    }

    // Trong lúc chờ cho phép micro mà người dùng đã huỷ hoặc rời cuộc trò chuyện
    // -> tắt micro luôn, không ghi nữa
    if (generation !== generationRef.current) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }

    const mimeType = pickMimeType();
    const recorder = new MediaRecorder(
      stream,
      mimeType ? { mimeType } : undefined,
    );
    const chunks: Blob[] = []; // các mảnh âm thanh trình duyệt gửi ra

    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };

    recorder.onstop = () => {
      // Tắt micro (biểu tượng micro trên tab trình duyệt cũng tắt theo)
      stream.getTracks().forEach((track) => track.stop());

      // recorderRef đã bị đổi -> người dùng bấm huỷ, không tạo file
      const isCancelled = recorderRef.current !== recorder;
      let recording: VoiceRecording | null = null;

      if (!isCancelled) {
        // "audio/webm;codecs=opus" -> "audio/webm"
        const type = (recorder.mimeType || mimeType || "audio/webm").split(
          ";",
        )[0];
        const duration = Math.min(
          maxSeconds,
          (Date.now() - startedAtRef.current) / 1000,
        );
        const fileName = `voice-${Date.now()}.${FILE_EXTENSIONS[type] ?? "webm"}`;

        recording = {
          file: new File(chunks, fileName, { type }),
          duration,
        };
        recordingRef.current = recording;
        setElapsed(Math.round(duration));
        setStatus("stopped");
      }

      resolveStopRef.current?.(recording);
      resolveStopRef.current = null;
    };

    recordingRef.current = null;
    stopPromiseRef.current = null;
    streamRef.current = stream;
    recorderRef.current = recorder;

    recorder.start();
    startedAtRef.current = Date.now();
    setElapsed(0);
    setStatus("recording");

    // Đếm giây, chạm giới hạn thì tự dừng
    timerRef.current = setInterval(() => {
      const seconds = (Date.now() - startedAtRef.current) / 1000;
      setElapsed(Math.min(maxSeconds, Math.floor(seconds)));
      if (seconds >= maxSeconds) stop();
    }, 200);
  }, [maxSeconds, stop]);

  // Rời khỏi cuộc trò chuyện (component bị gỡ) thì tắt micro
  useEffect(() => {
    return () => cancel();
  }, [cancel]);

  return { status, elapsed, start, stop, cancel };
};
