// ─── Cloudflare Realtime TURN ────────────────────────────────────────────────
// File này là chỗ DUY NHẤT nói chuyện với Cloudflare TURN. Nó làm 2 việc:
//   1. Xin Cloudflare mật khẩu TURN tạm thời (hết hạn sau TURN_TTL_SECONDS)
//   2. "Cầu dao": hỏi Cloudflare tháng này TURN đã dùng bao nhiêu GB,
//      chạm giới hạn thì thôi phát mật khẩu → không bị tính tiền
//
// Cần trong backend/.env (thiếu 1 trong 4 biến đầu thì Cloudflare TURN tự tắt):
//   CLOUDFLARE_TURN_KEY_ID=...       Turn Token ID của TURN key
//   CLOUDFLARE_TURN_API_TOKEN=...    API Token của TURN key đó
//   CLOUDFLARE_ACCOUNT_ID=...        ID tài khoản Cloudflare (32 ký tự)
//   CLOUDFLARE_ANALYTICS_TOKEN=...   API token có quyền Account Analytics: Read
//   TURN_MONTHLY_LIMIT_GB=500        (không bắt buộc, mặc định 500)
//
// Dùng fetch có sẵn của Node 18+, không cần cài thêm thư viện.

const TURN_API_BASE = "https://rtc.live.cloudflare.com/v1/turn/keys";
const GRAPHQL_URL = "https://api.cloudflare.com/client/v4/graphql";
const TURN_TTL_SECONDS = 4 * 60 * 60; // mật khẩu TURN dùng được 4 giờ
const DEFAULT_LIMIT_GB = 500; // một nửa phần miễn phí 1.000 GB/tháng
const USAGE_CACHE_MS = 10 * 60 * 1000; // nhớ kết quả kiểm tra dung lượng 10 phút
const TIMEOUT_MS = 5000; // Cloudflare quá 5 giây chưa trả lời thì bỏ
const BYTES_PER_GB = 1_000_000_000;

// Câu hỏi GraphQL: "từ ngày dateFrom đến ngày dateTo, TURN đã gửi đi tổng cộng bao nhiêu byte?"
// Không xin "dimensions" nên Cloudflare cộng dồn tất cả lại thành 1 dòng duy nhất
const TURN_USAGE_QUERY = `
  query TurnUsage($accountTag: string!, $dateFrom: Date!, $dateTo: Date!) {
    viewer {
      accounts(filter: { accountTag: $accountTag }) {
        callsTurnUsageAdaptiveGroups(
          limit: 1
          filter: { date_geq: $dateFrom, date_leq: $dateTo }
        ) {
          sum {
            egressBytes
          }
        }
      }
    }
  }
`;

// Kết quả kiểm tra gần nhất, lưu trong RAM (checkedAt = 0: chưa kiểm tra lần nào)
let usageCache = { checkedAt: 0, isOverLimit: true };

const isCloudflareTurnConfigured = () =>
  Boolean(
    process.env.CLOUDFLARE_TURN_KEY_ID &&
    process.env.CLOUDFLARE_TURN_API_TOKEN &&
    process.env.CLOUDFLARE_ACCOUNT_ID &&
    process.env.CLOUDFLARE_ANALYTICS_TOKEN,
  );

// Hỏi Cloudflare: từ ngày 1 tháng này (giờ UTC) đến hôm nay, TURN đã gửi đi bao nhiêu byte
const getMonthlyEgressBytes = async () => {
  const today = new Date().toISOString().slice(0, 10); // ví dụ "2026-12-16"
  const firstDayOfMonth = `${today.slice(0, 8)}01`; // ví dụ "2026-12-01"

  const res = await fetch(GRAPHQL_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.CLOUDFLARE_ANALYTICS_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      query: TURN_USAGE_QUERY,
      variables: {
        accountTag: process.env.CLOUDFLARE_ACCOUNT_ID,
        dateFrom: firstDayOfMonth,
        dateTo: today,
      },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  const json = await res.json();

  // GraphQL báo lỗi trong mảng "errors", nhiều khi HTTP vẫn là 200
  if (!res.ok || json.errors?.length) {
    throw new Error(json.errors?.[0]?.message || `HTTP ${res.status}`);
  }

  const account = json.data?.viewer?.accounts?.[0];
  if (!account) {
    throw new Error("Không thấy tài khoản, kiểm tra lại CLOUDFLARE_ACCOUNT_ID");
  }

  // Tháng này chưa ai dùng TURN thì Cloudflare trả về mảng rỗng → 0 byte
  return account.callsTurnUsageAdaptiveGroups[0]?.sum?.egressBytes ?? 0;
};

// "Cầu dao": true = đã chạm giới hạn tháng (hoặc không kiểm tra được) → không dùng Cloudflare TURN
const isOverMonthlyLimit = async () => {
  // chưa quá 10 phút kể từ lần kiểm tra trước → dùng lại kết quả cũ
  if (Date.now() - usageCache.checkedAt < USAGE_CACHE_MS) {
    return usageCache.isOverLimit;
  }

  const limitGB = Number(process.env.TURN_MONTHLY_LIMIT_GB) || DEFAULT_LIMIT_GB;

  // không đọc được số liệu thì coi như đã vượt: thà mất TURN còn hơn mất tiền
  let isOverLimit = true;

  try {
    const usedGB = (await getMonthlyEgressBytes()) / BYTES_PER_GB;
    isOverLimit = usedGB >= limitGB;
    console.log(
      `[TURN] Tháng này đã dùng ${usedGB.toFixed(2)} / ${limitGB} GB`,
    );
  } catch (error) {
    console.error(
      "[TURN] Không đọc được dung lượng, tạm tắt Cloudflare TURN:",
      error.message,
    );
  }

  usageCache = { checkedAt: Date.now(), isOverLimit };
  return isOverLimit;
};

// Xin Cloudflare danh sách ICE servers (STUN + TURN kèm mật khẩu tạm thời).
// Trả về null khi: chưa cấu hình, đã chạm giới hạn tháng, hoặc Cloudflare lỗi
// → controller sẽ dùng STUN / TURN dự phòng.
export const getCloudflareIceServers = async () => {
  if (!isCloudflareTurnConfigured()) return null;

  try {
    if (await isOverMonthlyLimit()) return null;

    const res = await fetch(
      `${TURN_API_BASE}/${process.env.CLOUDFLARE_TURN_KEY_ID}/credentials/generate-ice-servers`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.CLOUDFLARE_TURN_API_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ttl: TURN_TTL_SECONDS }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );

    if (!res.ok) throw new Error(`Cloudflare trả về HTTP ${res.status}`);

    const { iceServers } = await res.json();
    if (!Array.isArray(iceServers))
      throw new Error("Cloudflare trả về dữ liệu lạ");

    return iceServers;
  } catch (error) {
    console.error(
      "[TURN] Lỗi khi xin mật khẩu Cloudflare TURN:",
      error.message,
    );
    return null;
  }
};
