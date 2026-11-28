// ─── Gọi Google Gemini (mô hình AI miễn phí) ─────────────────────────────────
// File này là chỗ DUY NHẤT nói chuyện với nhà cung cấp AI.
// Muốn đổi sang nhà cung cấp khác (Groq, OpenRouter...) chỉ cần viết lại hàm
// streamAiReply bên dưới, giữ nguyên đầu vào / đầu ra, phần còn lại của app không phải sửa.
//
// Cần trong backend/.env:
//   GEMINI_API_KEY=...            (bắt buộc, tạo ở https://aistudio.google.com/apikey)
//   GEMINI_MODEL=...              (không bắt buộc, mặc định DEFAULT_MODEL bên dưới)
//
// Dùng fetch có sẵn của Node 18+, không cần cài thêm thư viện.

// Google hay ra mô hình mới và ngừng dần mô hình cũ. Mô hình nào đang miễn phí, được
// hỏi bao nhiêu lần: xem https://aistudio.google.com/rate-limit, muốn đổi thì đặt GEMINI_MODEL
const DEFAULT_MODEL = "gemini-3.1-flash-lite";
const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const TIMEOUT_MS = 60_000; // quá 60 giây chưa trả lời xong thì bỏ
// Giới hạn trên của 1 câu trả lời, tính bằng token (mỗi token là 1 mẩu chữ ngắn).
// Các mô hình Gemini mới "suy nghĩ" trước khi trả lời, và phần suy nghĩ cũng bị tính
// vào giới hạn này → để thấp thì câu trả lời bị cụt hoặc trống trơn.
// Độ dài câu trả lời thật sự do systemPrompt quy định ("thường dưới 150 chữ").
const MAX_OUTPUT_TOKENS = 8192;
// Lỗi "quá tải" của Google thường chỉ thoáng qua → tự thử lại tối đa 2 lần
// (lần 1 sau 2 giây, lần 2 sau 4 giây) rồi mới báo cho người dùng
const RETRY_DELAYS_MS = [2000, 4000];
// Ảnh / ghi âm gửi kèm câu hỏi: server tải về rồi gửi thẳng cho Gemini (xem downloadMedia).
// File của app đều nhỏ (ảnh tối đa 5MB, ghi âm 2 phút chỉ khoảng 1-2MB)
const MEDIA_TIMEOUT_MS = 20_000; // tải quá 20 giây thì bỏ
const MAX_MEDIA_BYTES = 10 * 1024 * 1024; // lớn hơn 10MB là bất thường, không gửi

// Lỗi có kèm câu thông báo dễ hiểu để hiện cho người dùng.
// retryable = true: lỗi thoáng qua (quá tải), thử lại có thể được
export class AiError extends Error {
  constructor(userMessage, detail, retryable = false) {
    super(detail || userMessage);
    this.userMessage = userMessage;
    this.retryable = retryable;
  }
}

export const isAiConfigured = () => !!process.env.GEMINI_API_KEY;

// Đổi mã lỗi HTTP của Gemini thành câu dễ hiểu
const toAiError = (status, body) => {
  if (status === 429) {
    return new AiError(
      "Moji AI đã dùng hết lượt miễn phí, bạn thử lại sau nhé!",
      body,
    );
  }
  if (status === 400 && body.includes("API_KEY")) {
    return new AiError(
      "API key Gemini không hợp lệ (kiểm tra GEMINI_API_KEY)",
      body,
    );
  }
  if (status === 403) {
    return new AiError(
      "API key Gemini không có quyền dùng mô hình này (thử đổi GEMINI_MODEL)",
      body,
    );
  }
  if (status === 404) {
    return new AiError(
      "Không tìm thấy mô hình AI (kiểm tra GEMINI_MODEL)",
      body,
    );
  }
  // 500, 503...: máy chủ của Google lỗi hoặc đang quá đông (gói miễn phí hay gặp)
  if (status >= 500) {
    return new AiError(
      "Moji AI đang quá tải, bạn thử lại sau ít phút nhé!",
      body,
      true,
    );
  }
  return new AiError("Moji AI đang gặp sự cố, bạn thử lại sau nhé!", body);
};

// Lấy chữ trong 1 gói dữ liệu Gemini gửi về (bỏ qua phần "suy nghĩ" nếu có)
const getCandidateText = (candidate) =>
  (candidate?.content?.parts ?? [])
    .filter((part) => !part.thought)
    .map((part) => part.text ?? "")
    .join("");

// Tải ảnh / ghi âm về, trả về dạng "inlineData" của Gemini (file đổi thành chữ base64,
// nằm luôn trong câu hỏi). Chắc chắn hơn là đưa link bắt Gemini tự mở:
// mô hình Gemini nào cũng nhận, không phụ thuộc Google có mở được link hay không
const downloadMedia = async ({ url, mimeType }) => {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(MEDIA_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > MAX_MEDIA_BYTES) {
      throw new Error(`file quá lớn (${bytes.length} byte)`);
    }
    return { mimeType, data: bytes.toString("base64") };
  } catch (error) {
    const what = mimeType.startsWith("image/") ? "ảnh" : "tin nhắn thoại";
    throw new AiError(
      `Moji AI không mở được ${what} của bạn, bạn gửi lại nhé!`,
      `Lỗi tải ${url}: ${error.message}`,
    );
  }
};

// Đổi lịch sử chat sang dạng Gemini cần.
// Gemini gọi tin của AI là "model", tin của người dùng là "user".
// Lượt có ảnh / ghi âm: file đứng trước, chữ đứng sau (Google khuyên đặt ảnh trước câu hỏi)
const buildContents = (history) =>
  Promise.all(
    history.map(async (m) => {
      const parts = [];
      if (m.media) parts.push({ inlineData: await downloadMedia(m.media) });
      if (m.text) parts.push({ text: m.text });
      return { role: m.role === "assistant" ? "model" : "user", parts };
    }),
  );

// Gọi Gemini 1 lần. contents: lịch sử chat đã đổi sang dạng của Gemini (buildContents).
// Trả về giống streamAiReply ở cuối file
const streamOnce = async ({ systemPrompt, contents, onText }) => {
  // bỏ khoảng trắng thừa, nhận cả tên dạng "models/gemini-..." (cách Google ghi tên)
  const model = (process.env.GEMINI_MODEL || DEFAULT_MODEL)
    .trim()
    .replace(/^models\//, "");

  // alt=sse: Gemini gửi câu trả lời thành nhiều gói nhỏ, có đoạn nào gửi đoạn đó
  const res = await fetch(
    `${API_BASE}/${model}:streamGenerateContent?alt=sse`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": process.env.GEMINI_API_KEY, // key để trong header, không để trên URL
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        // không đặt temperature: Google khuyên để mặc định với các mô hình Gemini mới
        generationConfig: { maxOutputTokens: MAX_OUTPUT_TOKENS },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    },
  ).catch((error) => {
    throw new AiError(
      "Không kết nối được tới Moji AI, bạn thử lại sau nhé!",
      error.message,
    );
  });

  if (!res.ok) {
    throw toAiError(res.status, await res.text());
  }

  // Đọc dần dữ liệu trả về. Mỗi gói có dạng 1 dòng "data: {...json...}"
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = ""; // phần chữ chưa đủ 1 dòng, chờ gói sau nối tiếp
  let fullText = "";
  let blocked = false; // câu hỏi bị Google chặn (vi phạm quy định an toàn)
  let finishReason = null; // lý do Gemini dừng, "STOP" = trả lời xong bình thường

  const handleLine = (line) => {
    if (!line.startsWith("data:")) return;

    let chunk;
    try {
      chunk = JSON.parse(line.slice(5));
    } catch {
      return; // dòng hỏng thì bỏ qua
    }

    // Google cũng có thể báo lỗi giữa chừng (vd quá tải) ngay trong dữ liệu trả về
    if (chunk.error) {
      throw toAiError(chunk.error.code, JSON.stringify(chunk.error));
    }
    if (chunk.promptFeedback?.blockReason) blocked = true;

    const candidate = chunk.candidates?.[0];
    if (candidate?.finishReason) finishReason = candidate.finishReason;

    const delta = getCandidateText(candidate);
    if (delta) {
      fullText += delta;
      onText?.(delta);
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop(); // dòng cuối có thể chưa trọn, giữ lại
      lines.forEach((line) => handleLine(line.trim()));
    }
    handleLine(buffer.trim());
  } catch (error) {
    reader.cancel().catch(() => {}); // thôi không đọc nữa, đóng kết nối với Google
    // đứt giữa chừng (mất mạng, quá 60 giây...) mà đã có chữ: giữ phần đã nhận
    if (fullText.trim()) return `${fullText.trimEnd()}…`;
    if (error instanceof AiError) throw error;
    throw new AiError(
      "Moji AI bị ngắt giữa chừng, bạn thử lại nhé!",
      error.message,
    );
  }

  // dừng trước khi trả lời xong: hết giới hạn token, bị chặn vì lý do an toàn...
  const stoppedEarly = !!finishReason && finishReason !== "STOP";

  if (!fullText.trim()) {
    throw new AiError(
      blocked || stoppedEarly
        ? "Moji AI không thể trả lời câu này, bạn hỏi câu khác nhé!"
        : "Moji AI chưa nghĩ ra câu trả lời, bạn hỏi lại nhé!",
    );
  }

  return stoppedEarly ? `${fullText.trimEnd()}…` : fullText;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ─── Hỏi AI và nhận câu trả lời từng đoạn một (streaming) ───────────────────
// systemPrompt: "tính cách" và luật cho AI
// history: [{ role: "user" | "assistant", text, media }] cũ → mới, tin cuối là câu hỏi mới.
//   media: { url, mimeType } ảnh / ghi âm gửi kèm lượt đó cho AI xem / nghe, không có thì null
// onText(delta): được gọi mỗi khi có thêm 1 đoạn chữ mới
// Trả về: toàn bộ câu trả lời (bị cắt giữa chừng thì cuối câu có "…")
//
// Google quá tải thì tự thử lại (xem RETRY_DELAYS_MS). streamOnce chỉ báo lỗi khi
// CHƯA có chữ nào (có chữ rồi mà bị đứt thì trả về phần đã có), nên thử lại
// không làm người dùng thấy câu trả lời bị lặp
export const streamAiReply = async ({ history, ...options }) => {
  // tải ảnh / ghi âm (nếu có) 1 lần, các lần thử lại dùng lại luôn
  const contents = await buildContents(history);

  for (let attempt = 0; ; attempt++) {
    try {
      return await streamOnce({ ...options, contents });
    } catch (error) {
      const delay = RETRY_DELAYS_MS[attempt];
      // lỗi khác (sai key, hết lượt...) hoặc đã thử lại đủ số lần → báo luôn
      if (!error.retryable || delay === undefined) throw error;

      console.warn(
        `Gemini đang quá tải, thử lại lần ${attempt + 1} sau ${delay / 1000} giây`,
      );
      await sleep(delay);
    }
  }
};
