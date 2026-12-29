// ═════════════════════════════════════════════════════════════════════════════
// Chuẩn bị ảnh, video, ghi âm NGAY TRÊN MÁY trước khi mã hóa (chat 1-1 đã mã hóa đầu cuối)
//
// File không mã hóa thì Cloudinary làm giúp: thu nhỏ ảnh, lấy ảnh bìa của video, đổi ghi âm
// sang MP3. File đã mã hóa thì Cloudinary chỉ thấy các byte vô nghĩa, không làm gì được nữa,
// nên máy người gửi phải tự làm trước khi mã hóa.
// ═════════════════════════════════════════════════════════════════════════════

import { FILE_RULES } from "./attachment";
import { E2eeSendError } from "./e2ee";
import type { AttachmentType } from "@/types/chat";

export interface PreparedFile {
  blob: Blob; // nội dung sẽ được mã hóa rồi upload
  mimeType: string;
  name?: string; // tên file gốc
  width?: number; // kích thước ảnh / video
  height?: number;
  duration?: number; // thời lượng video / ghi âm (giây)
  thumbnail?: Blob; // ảnh bìa của video
}

const IMAGE_MAX_EDGE = 1280; // giống mức Cloudinary đang thu nhỏ ảnh không mã hóa
const IMAGE_QUALITY = 0.85;
const POSTER_MAX_EDGE = 640;
const POSTER_QUALITY = 0.8;
// ghi âm: 16.000 mẫu mỗi giây là đủ rõ cho giọng nói (2 phút khoảng 3,8MB)
const VOICE_SAMPLE_RATE = 16_000;
// chờ trình duyệt đọc video tối đa chừng này, lâu hơn thì gửi không có ảnh bìa
const VIDEO_READ_TIMEOUT_MS = 8000;

// ─── Vẽ lên canvas để thu nhỏ ────────────────────────────────────────────────

// Vẽ ảnh (hoặc khung hình đang hiện của video), cạnh dài nhất không quá maxEdge
const drawToCanvas = (
  source: CanvasImageSource,
  width: number,
  height: number,
  maxEdge: number,
) => {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));

  const context = canvas.getContext("2d");
  if (!context) throw new Error("Trình duyệt không vẽ được ảnh");
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
};

const canvasToBlob = (
  canvas: HTMLCanvasElement,
  type: string,
  quality: number,
) =>
  new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error("Không nén được ảnh")),
      type,
      quality,
    );
  });

// Có điểm ảnh nào trong suốt không. Mỗi điểm ảnh gồm 4 số: đỏ, xanh lá, xanh dương, độ đục
const hasTransparency = (canvas: HTMLCanvasElement) => {
  const { data } = canvas
    .getContext("2d")!
    .getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 255) return true;
  }
  return false;
};

// ─── Ảnh ─────────────────────────────────────────────────────────────────────

const loadImage = (file: Blob) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new E2eeSendError("Không đọc được ảnh này nên chưa gửi được"));
    };
    image.src = url;
  });

// Ảnh động (GIF, WebP động): xem vài byte đầu file, trả về loại ảnh, không phải thì null
const getAnimatedType = async (file: Blob) => {
  const head = new Uint8Array(await file.slice(0, 21).arrayBuffer());
  const text = String.fromCharCode(...head);
  if (text.startsWith("GIF8")) return "image/gif";
  // WebP động: có đoạn "VP8X", và bit "animation" ở byte số 20 được bật
  const isAnimatedWebp =
    text.slice(8, 16) === "WEBPVP8X" && (head[20] & 0b10) !== 0;
  return isAnimatedWebp ? "image/webp" : null;
};

// Thu nhỏ và nén lại ảnh. Vì vẽ lại từ đầu nên các thông tin ẩn trong ảnh chụp (nơi chụp, loại
// điện thoại...) cũng bị bỏ, người nhận không đọc được
const prepareImage = async (file: File): Promise<PreparedFile> => {
  const image = await loadImage(file);
  const { naturalWidth: width, naturalHeight: height } = image;

  // ảnh động mà vẽ lên canvas thì chỉ còn 1 khung hình → gửi nguyên file
  const animatedType = await getAnimatedType(file);
  if (animatedType) {
    return { blob: file, mimeType: animatedType, width, height };
  }

  const canvas = drawToCanvas(image, width, height, IMAGE_MAX_EDGE);
  // JPEG không giữ được chỗ trong suốt → dùng WebP (Safari không nén được WebP thì tự ra PNG)
  const type = hasTransparency(canvas) ? "image/webp" : "image/jpeg";
  const blob = await canvasToBlob(canvas, type, IMAGE_QUALITY);
  return {
    blob,
    mimeType: blob.type,
    width: canvas.width,
    height: canvas.height,
  };
};

// ─── Video ───────────────────────────────────────────────────────────────────

// Chờ 1 sự kiện của thẻ <video>. Video lỗi hoặc chờ quá lâu thì báo lỗi
const waitForVideo = (video: HTMLVideoElement, eventName: string) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Đọc video quá lâu")),
      VIDEO_READ_TIMEOUT_MS,
    );
    const finish = (done: () => void) => {
      clearTimeout(timer);
      done();
    };
    video.addEventListener(eventName, () => finish(resolve), { once: true });
    video.addEventListener(
      "error",
      () => finish(() => reject(new Error("Không đọc được video"))),
      { once: true },
    );
  });

// Video gửi nguyên file (nén lại trên trình duyệt rất lâu). Chỉ mở thử để lấy thời lượng,
// kích thước và chụp 1 khung hình làm ảnh bìa. Máy này không đọc được video (vd định dạng lạ)
// thì vẫn gửi, chỉ là không có ảnh bìa
const prepareVideo = async (file: File): Promise<PreparedFile> => {
  const prepared: PreparedFile = {
    blob: file,
    name: file.name,
    // máy không biết loại file (vd Windows với file .mov) thì ghi là MP4, trình duyệt tự nhận ra
    mimeType: FILE_RULES.video.mimeTypes.includes(file.type)
      ? file.type
      : "video/mp4",
  };

  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";

  try {
    const metadataLoaded = waitForVideo(video, "loadedmetadata");
    video.src = url;
    await metadataLoaded;
    const { videoWidth, videoHeight, duration } = video;
    prepared.width = videoWidth;
    prepared.height = videoHeight;
    // video quay bằng trình duyệt có khi không ghi thời lượng (Infinity)
    const seconds = Number.isFinite(duration) ? duration : 0;
    prepared.duration = Math.round(seconds);

    // tới giây thứ 1 rồi mới chụp, vì khung hình đầu hay bị đen
    const seeked = waitForVideo(video, "seeked");
    video.currentTime = Math.min(1, seconds / 2);
    await seeked;
    prepared.thumbnail = await canvasToBlob(
      drawToCanvas(video, videoWidth, videoHeight, POSTER_MAX_EDGE),
      "image/jpeg",
      POSTER_QUALITY,
    );
  } catch (error) {
    console.error("Không lấy được ảnh bìa của video", error);
  } finally {
    video.removeAttribute("src"); // bỏ video khỏi bộ nhớ
    video.load();
    URL.revokeObjectURL(url);
  }
  return prepared;
};

// ─── Ghi âm ──────────────────────────────────────────────────────────────────

// Trộn các kênh (trái, phải) thành 1 kênh
const mixToMono = (audio: AudioBuffer) => {
  const mono = new Float32Array(audio.length);
  for (let channel = 0; channel < audio.numberOfChannels; channel++) {
    const samples = audio.getChannelData(channel);
    for (let i = 0; i < mono.length; i++) {
      mono[i] += samples[i] / audio.numberOfChannels;
    }
  }
  return mono;
};

// Ghi file WAV: 44 byte mô tả, sau đó là từng mẫu âm thanh (mỗi mẫu 2 byte)
const encodeWav = (samples: Float32Array, sampleRate: number) => {
  const dataSize = samples.length * 2;
  const view = new DataView(new ArrayBuffer(44 + dataSize));
  const writeText = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeText(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true); // true = byte thấp đứng trước (quy định của WAV)
  writeText(8, "WAVEfmt ");
  view.setUint32(16, 16, true); // độ dài phần mô tả định dạng
  view.setUint16(20, 1, true); // 1 = PCM (không nén)
  view.setUint16(22, 1, true); // số kênh
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // số byte mỗi giây
  view.setUint16(32, 2, true); // số byte mỗi mẫu
  view.setUint16(34, 16, true); // số bit mỗi mẫu
  writeText(36, "data");
  view.setUint32(40, dataSize, true);

  // mẫu âm thanh từ -1..1 → số nguyên 16 bit
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, sample * 0x7fff, true);
  }
  return new Blob([view], { type: "audio/wav" });
};

// Chrome ghi ra WebM, Safari ghi ra MP4, mà iPhone cũ không phát được WebM. Đổi hết sang WAV
// thì máy nào cũng nghe được (file to hơn MP3, nhưng trình duyệt không có sẵn hàm nén MP3)
const prepareVoice = async (file: File): Promise<PreparedFile> => {
  // decodeAudioData đọc file ghi âm và đổi luôn về 16.000 mẫu mỗi giây
  const context = new OfflineAudioContext(1, 1, VOICE_SAMPLE_RATE);
  const audio = await context
    .decodeAudioData(await file.arrayBuffer())
    .catch(() => {
      throw new E2eeSendError("Không đọc được bản ghi âm. Bạn hãy ghi lại!");
    });
  return {
    blob: encodeWav(mixToMono(audio), VOICE_SAMPLE_RATE),
    mimeType: "audio/wav",
    duration: Math.round(audio.duration),
  };
};

// ─── Mỗi loại file 1 cách chuẩn bị. Thêm loại mới chỉ cần thêm 1 dòng ở đây ──
const PREPARERS: Record<AttachmentType, (file: File) => Promise<PreparedFile>> =
  {
    image: prepareImage,
    video: prepareVideo,
    audio: prepareVoice,
    file: async (file) => ({
      blob: file,
      name: file.name,
      mimeType: file.type,
    }),
  };

export const prepareFile = (file: File, type: AttachmentType) =>
  PREPARERS[type](file);
