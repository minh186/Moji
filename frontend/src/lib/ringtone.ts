// ─── Tiếng chuông tạo bằng Web Audio API (không cần file âm thanh) ───────────
// incoming: chuông cuộc gọi đến (2 tiếng "tít tít" ngắn, lặp lại)
// outgoing: tiếng chờ khi đang gọi đi (1 tiếng "tuuu" dài, lặp lại)

type RingtoneKind = "incoming" | "outgoing";

// mỗi pattern: danh sách [tần số (Hz), thời điểm bắt đầu (s), độ dài (s)] và chu kỳ lặp (ms)
const PATTERNS: Record<
  RingtoneKind,
  { tones: [number[], number, number][]; interval: number; volume: number }
> = {
  incoming: {
    tones: [
      [[659, 880], 0, 0.35],
      [[659, 880], 0.5, 0.35],
    ],
    interval: 2000,
    volume: 0.15,
  },
  outgoing: {
    tones: [[[440, 480], 0, 1.5]],
    interval: 4000,
    volume: 0.08,
  },
};

let audioContext: AudioContext | null = null;
let intervalId: ReturnType<typeof setInterval> | null = null;
// mọi tiếng chuông đi qua node này, ngắt node là tắt tiếng ngay lập tức
let output: GainNode | null = null;

const playTone = (
  ctx: AudioContext,
  destination: AudioNode,
  frequencies: number[],
  start: number,
  duration: number,
  volume: number,
) => {
  const gain = ctx.createGain();
  const startAt = ctx.currentTime + start;
  const endAt = startAt + duration;

  // fade in/out để không bị tiếng "bụp"
  gain.gain.setValueAtTime(0, startAt);
  gain.gain.linearRampToValueAtTime(volume, startAt + 0.02);
  gain.gain.setValueAtTime(volume, endAt - 0.05);
  gain.gain.linearRampToValueAtTime(0, endAt);
  gain.connect(destination);

  frequencies.forEach((frequency) => {
    const oscillator = ctx.createOscillator();
    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    oscillator.connect(gain);
    oscillator.start(startAt);
    oscillator.stop(endAt);
  });
};

export const ringtone = {
  play(kind: RingtoneKind) {
    ringtone.stop();

    try {
      audioContext ??= new AudioContext();
      // trình duyệt có thể chặn âm thanh nếu user chưa tương tác với trang
      void audioContext.resume();

      const ctx = audioContext;
      const destination = ctx.createGain();
      destination.connect(ctx.destination);
      output = destination;

      const { tones, interval, volume } = PATTERNS[kind];
      const ring = () =>
        tones.forEach(([frequencies, start, duration]) =>
          playTone(ctx, destination, frequencies, start, duration, volume),
        );

      ring();
      intervalId = setInterval(ring, interval);
    } catch (error) {
      console.error("Không phát được chuông", error);
    }
  },

  stop() {
    if (intervalId) {
      clearInterval(intervalId);
      intervalId = null;
    }

    output?.disconnect();
    output = null;
  },
};
