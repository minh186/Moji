// ─── Tìm kiếm không dấu: tô đậm từ khoá trong kết quả tìm kiếm ──────────────
// (backend đã tìm không dấu, ở đây chỉ cần biết phần nào của câu khớp để tô đậm)

const TONE_MARK = /[̀-ͯ]/; // dấu viết rời (kiểu gõ "Unicode tổ hợp")

// Bỏ dấu: "Ặ" -> "a", "đ" -> "d"
// (export để tìm kiếm ngay trên máy trong chat mã hóa: lib/localSearch.ts)
export const removeTones = (text: string) =>
  text
    .normalize("NFD") // tách chữ và dấu: "ặ" -> "a" + "˘" + "."
    .replace(/[̀-ͯ]/g, "") // xoá các dấu
    .replace(/[đĐ]/g, "d")
    .toLowerCase();

// 1 đoạn của câu: match = true là đoạn khớp với từ khoá (sẽ được tô đậm)
export interface HighlightPart {
  text: string;
  match: boolean;
}

// Cắt câu thành các đoạn khớp / không khớp với từ khoá, so sánh kiểu không dấu.
// Ví dụ: ("Ăn cơm chưa?", "an com") -> [{ "Ăn cơm", khớp }, { " chưa?", không khớp }]
export const splitByKeyword = (
  text: string,
  keyword: string,
): HighlightPart[] => {
  const key = removeTones(keyword.trim());
  if (!key) return [{ text, match: false }];

  // folded = câu đã bỏ dấu, positions[i] = vị trí trong câu gốc của ký tự thứ i trong folded
  // (bỏ dấu từng ký tự 1 để vẫn biết ký tự đó nằm ở đâu trong câu gốc)
  let folded = "";
  const positions: number[] = [];
  for (let i = 0; i < text.length; i++) {
    for (const char of removeTones(text[i])) {
      folded += char;
      positions.push(i);
    }
  }

  const parts: HighlightPart[] = [];
  let last = 0; // đã cắt câu gốc tới vị trí nào

  for (
    let found = folded.indexOf(key);
    found !== -1;
    found = folded.indexOf(key, found + key.length)
  ) {
    const start = Math.max(positions[found], last);
    let end = positions[found + key.length - 1] + 1;
    // lấy luôn các dấu viết rời đứng ngay sau (nếu có)
    while (end < text.length && TONE_MARK.test(text[end])) end++;

    if (start > last)
      parts.push({ text: text.slice(last, start), match: false });
    parts.push({ text: text.slice(start, end), match: true });
    last = end;
  }

  if (last < text.length) parts.push({ text: text.slice(last), match: false });
  return parts;
};

// Giống splitByKeyword, nhưng tin nhắn dài thì cắt bớt phần đầu (thay bằng "…")
// để từ khoá luôn nằm trong 2 dòng hiển thị của kết quả
export const getSearchSnippet = (
  text: string,
  keyword: string,
  maxLead = 40,
): HighlightPart[] => {
  const parts = splitByKeyword(text, keyword);
  const first = parts[0];

  if (parts.length > 1 && !first.match) {
    const lead = Array.from(first.text); // tách theo ký tự để không cắt đôi emoji
    if (lead.length > maxLead) {
      parts[0] = {
        text: "…" + lead.slice(-(maxLead - 10)).join(""),
        match: false,
      };
    }
  }

  return parts;
};
