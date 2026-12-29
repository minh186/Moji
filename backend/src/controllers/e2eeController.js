import mongoose from "mongoose";
import User from "../models/User.js";
import Conversation from "../models/Conversation.js";
import { io } from "../socket/index.js";
import {
  canOpenBackup,
  isCorrectAuthKey,
  lockBackup,
  openBackup,
} from "../utils/e2eeBackup.js";
import { MAX_PIN_ATTEMPTS, validateKeySetup } from "../utils/e2eeHelper.js";

// ═════════════════════════════════════════════════════════════════════════════
// Mã hóa đầu cuối (E2EE): quản lý khóa của người dùng
// Server chỉ giữ khóa CÔNG KHAI và bản sao lưu khóa bí mật ĐÃ KHÓA bằng PIN.
// ═════════════════════════════════════════════════════════════════════════════

const OUT_OF_ATTEMPTS =
  "Bạn đã nhập sai mã PIN quá nhiều lần nên mã PIN này đã bị khóa.";

// Trạng thái mã hóa của chính mình (frontend gọi lúc mở app)
const formatMyE2ee = (e2ee) => ({
  publicKey: e2ee?.publicKey ?? null, // null = chưa bật mã hóa
  keyCreatedAt: e2ee?.keyCreatedAt ?? null,
  // 2 số này không bí mật: máy mới cần để tính lại khóa từ PIN
  pinSalt: e2ee?.pinSalt ?? null,
  pinIterations: e2ee?.pinIterations ?? 0,
  attemptsLeft: Math.max(MAX_PIN_ATTEMPTS - (e2ee?.failedAttempts ?? 0), 0),
});

// Những người có chung ít nhất 1 đoạn chat với user (để báo "khóa đã đổi")
const getContactIds = async (userId) => {
  const conversations = await Conversation.find(
    { "participants.userId": userId },
    { "participants.userId": 1 },
  ).lean();

  const ids = new Set();
  conversations.forEach((convo) =>
    convo.participants.forEach((p) => ids.add(p.userId.toString())),
  );
  ids.delete(userId.toString());
  return [...ids];
};

// ─── Trạng thái mã hóa của mình ───────────────────────────────────────────────
// GET /api/e2ee/me
export const getMyE2ee = async (req, res) => {
  try {
    return res.status(200).json(formatMyE2ee(req.user.e2ee));
  } catch (error) {
    console.error("Lỗi khi getMyE2ee", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// ─── Bật mã hóa lần đầu / tạo khóa mới / đổi mã PIN / đặt lại mã PIN ──────────
// PUT /api/e2ee/keys
// body: { publicKey, previousPublicKey, backupCiphertext, backupIv, pinSalt, pinIterations, authKey }
// - publicKey khác khóa cũ (bật lần đầu, hoặc quên PIN nên tạo khóa mới):
//   báo cho mọi người có chung đoạn chat để họ dùng khóa mới khi gửi tin
// - publicKey giữ nguyên: đổi mã PIN, hoặc quên PIN nên đặt lại trên máy còn khóa
//   (khóa bí mật được khóa lại bằng PIN mới, và được đủ lượt thử trở lại)
// - previousPublicKey: khóa mà máy này NGHĨ là đang dùng (null = chưa bật). Khác với khóa
//   thật trên server thì từ chối: có 1 máy khác vừa tạo khóa mà máy này chưa biết (vd lúc đó
//   mất mạng). Cứ lưu đè thì mọi tin đã mã hóa bằng khóa kia sẽ không máy mới nào đọc được nữa
export const saveMyKeys = async (req, res) => {
  try {
    const invalid = validateKeySetup(req.body);
    if (invalid) {
      return res.status(400).json({ message: invalid });
    }

    const {
      publicKey,
      previousPublicKey = null,
      backupCiphertext,
      backupIv,
      pinSalt,
      pinIterations,
      authKey,
    } = req.body;
    const userId = req.user._id;
    const isNewKey = previousPublicKey !== publicKey;

    // so khóa cũ và lưu khóa mới trong CÙNG 1 lệnh: 2 máy bấm "Bật mã hóa" cùng lúc
    // thì chỉ 1 máy lưu được
    const updated = await User.findOneAndUpdate(
      { _id: userId, "e2ee.publicKey": previousPublicKey },
      {
        $set: {
          "e2ee.publicKey": publicKey,
          ...(isNewKey && { "e2ee.keyCreatedAt": new Date() }),
          ...lockBackup(userId, backupCiphertext, authKey),
          "e2ee.backupIv": backupIv,
          "e2ee.pinSalt": pinSalt,
          "e2ee.pinIterations": pinIterations,
          "e2ee.failedAttempts": 0,
        },
        // khóa vừa bị thay thì chuyển vào danh sách khóa cũ (giữ 20 khóa gần nhất)
        ...(isNewKey &&
          previousPublicKey && {
            $push: {
              "e2ee.oldPublicKeys": { $each: [previousPublicKey], $slice: -20 },
            },
          }),
      },
      { returnDocument: "after" },
    );

    if (!updated) {
      return res.status(409).json({
        code: "KEY_CHANGED_ELSEWHERE",
        message:
          "Khóa mã hóa của bạn vừa được tạo ở máy khác. Hãy nhập mã PIN của khóa đó.",
      });
    }

    const payload = { userId: userId.toString(), publicKey };
    // các máy / tab khác của chính mình: khóa đang giữ đã cũ → phải nhập PIN lại.
    // Chỉ đổi PIN thì máy có khóa không phải làm gì, còn máy đang chờ nhập PIN sẽ hỏi lại
    // server (vd đang bị khóa vì nhập sai 10 lần thì được nhập PIN mới ngay)
    io.to(userId.toString()).emit("e2ee-key-changed", payload);
    if (isNewKey) {
      // người có chung đoạn chat: lần gửi tới sẽ dùng khóa mới
      const contactIds = await getContactIds(userId);
      contactIds.forEach((id) => io.to(id).emit("e2ee-key-changed", payload));
    }

    return res.status(200).json(formatMyE2ee(updated.e2ee));
  } catch (error) {
    console.error("Lỗi khi saveMyKeys", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// ─── Mở bản sao lưu bằng mã PIN (đăng nhập máy mới / trình duyệt bị xoá dữ liệu) ──
// POST /api/e2ee/unlock   body: { authKey }
// PIN đúng → trả bản sao lưu (vẫn đang bị khóa, máy người dùng tự mở bằng PIN).
// PIN sai → đếm số lần sai; sai quá MAX_PIN_ATTEMPTS lần thì khóa luôn,
// chỉ còn cách tạo khóa mới (tin nhắn mã hóa cũ sẽ không đọc lại được)
export const unlockBackup = async (req, res) => {
  try {
    const { authKey } = req.body ?? {};
    const userId = req.user._id;

    if (!req.user.e2ee?.publicKey) {
      return res
        .status(404)
        .json({ message: "Bạn chưa bật mã hóa đầu cuối", attemptsLeft: 0 });
    }

    // Server thiếu / sai E2EE_BACKUP_SECRET thì PIN đúng cũng không mở được. Đó là lỗi
    // cài đặt server, không phải người dùng nhập sai → báo riêng, không trừ lượt thử
    const { e2ee: saved } =
      await User.findById(userId).select("+e2ee.secretId");
    if (!canOpenBackup(saved)) {
      console.error(
        "E2EE_BACKUP_SECRET bị thiếu hoặc khác với lúc tạo bản sao lưu",
      );
      return res.status(503).json({
        message: "Server chưa mở được bản sao lưu khóa. Bạn thử lại sau nhé.",
      });
    }

    // Trừ 1 lượt thử TRƯỚC rồi mới so PIN, gộp "còn lượt không" và "trừ lượt" trong 1 lệnh
    // database. Nếu làm 2 bước rời, ai đó gửi 1000 yêu cầu cùng lúc thì cả 1000 đều thấy
    // "vẫn còn lượt" → giới hạn 10 lần thành vô nghĩa
    const user = await User.findOneAndUpdate(
      { _id: userId, "e2ee.failedAttempts": { $lt: MAX_PIN_ATTEMPTS } },
      { $inc: { "e2ee.failedAttempts": 1 } },
      { returnDocument: "after" },
    ).select(
      "+e2ee.backupCiphertext +e2ee.backupIv +e2ee.authKeyHash +e2ee.secretId",
    );

    if (!user) {
      return res
        .status(423)
        .json({ message: OUT_OF_ATTEMPTS, attemptsLeft: 0 });
    }

    const e2ee = user.e2ee;

    if (!isCorrectAuthKey(authKey, e2ee)) {
      const attemptsLeft = Math.max(MAX_PIN_ATTEMPTS - e2ee.failedAttempts, 0);
      return res.status(attemptsLeft > 0 ? 400 : 423).json({
        message:
          attemptsLeft > 0
            ? `Mã PIN không đúng. Bạn còn ${attemptsLeft} lần thử.`
            : OUT_OF_ATTEMPTS,
        attemptsLeft,
      });
    }

    const backupCiphertext = openBackup(userId, e2ee);

    // đúng PIN → trả lại đủ lượt thử. Nhân lúc có authKey thì khóa lại bản sao lưu luôn:
    // bản được tạo từ TRƯỚC khi server có E2EE_BACKUP_SECRET sẽ có thêm lớp khóa này.
    // (kèm authKeyHash trong điều kiện: vừa đổi PIN ở máy khác thì không đè lên bản mới)
    await User.updateOne(
      { _id: userId, "e2ee.authKeyHash": e2ee.authKeyHash },
      {
        $set: {
          "e2ee.failedAttempts": 0,
          ...lockBackup(userId, backupCiphertext, authKey),
        },
      },
    );

    return res.status(200).json({
      publicKey: e2ee.publicKey,
      backupCiphertext,
      backupIv: e2ee.backupIv,
    });
  } catch (error) {
    console.error("Lỗi khi unlockBackup", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// ─── Khóa công khai của 1 người (để mã hóa tin gửi cho người đó) ───────────────
// GET /api/e2ee/keys/:userId
// Khóa công khai đúng như tên gọi: ai biết cũng không sao, chỉ dùng để KHÓA tin lại
export const getPublicKey = async (req, res) => {
  try {
    const { userId } = req.params;

    if (!mongoose.isValidObjectId(userId)) {
      return res.status(400).json({ message: "userId không hợp lệ" });
    }

    const user = await User.findById(userId)
      .select("e2ee.publicKey e2ee.oldPublicKeys")
      .lean();

    if (!user) {
      return res.status(404).json({ message: "Người dùng không tồn tại" });
    }

    return res.status(200).json({
      publicKey: user.e2ee?.publicKey ?? null, // null = chưa bật mã hóa
      oldPublicKeys: user.e2ee?.oldPublicKeys ?? [], // để nhận ra tin cũ của người này
    });
  } catch (error) {
    console.error("Lỗi khi getPublicKey", error);
    return res.status(500).json({ message: "Lỗi hệ thống" });
  }
};
