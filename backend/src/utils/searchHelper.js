// ─── Tìm kiếm không dấu tiếng Việt ──────────────────────────────────────────

// Mỗi chữ không dấu ứng với tất cả các dạng có dấu của nó
const VIETNAMESE_LETTERS = {
  a: "aàáảãạăằắẳẵặâầấẩẫậ",
  e: "eèéẻẽẹêềếểễệ",
  i: "iìíỉĩị",
  o: "oòóỏõọôồốổỗộơờớởỡợ",
  u: "uùúủũụưừứửữự",
  y: "yỳýỷỹỵ",
  d: "dđ",
};

// Dấu viết rời (kiểu gõ "Unicode tổ hợp": chữ "ă" được lưu thành "a" + dấu "˘").
// Viết thẳng ký tự (không dùng ̀) vì regex của MongoDB không hiểu cách viết \uXXXX
const TONE_MARKS = "[̀-ͯ]*";

// Bỏ dấu tiếng Việt: "Ăn Cơm" -> "an com", "Đức" -> "duc"
export const removeVietnameseTones = (text) =>
  text
    .normalize("NFD") // tách chữ và dấu: "ă" -> "a" + "˘"
    .replace(/[̀-ͯ]/g, "") // xoá các dấu
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();

// Tạo regex (dạng chuỗi) để MongoDB tìm không dấu, dùng kèm $options: "i" (không phân biệt hoa thường)
// Ví dụ "an com" -> "[aàá...]n c[oòó...]m", khớp được "Ăn cơm", "ăn CƠM", "an com"
export const buildSearchPattern = (keyword) =>
  removeVietnameseTones(keyword)
    // ký tự đặc biệt của regex (. * + ? ( ) [ ] ...) được coi là chữ bình thường,
    // để không ai gõ được 1 regex khiến server phải chạy rất lâu
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/[aeiouyd]/g, (char) =>
      char === "d"
        ? `[${VIETNAMESE_LETTERS.d}]`
        : `[${VIETNAMESE_LETTERS[char]}]${TONE_MARKS}`,
    );
