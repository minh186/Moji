// ═════════════════════════════════════════════════════════════════════════════
// Tìm kiếm ngay trên máy (cho chat 1-1, nơi tin nhắn đã mã hóa đầu cuối)
// Server chỉ có bản mã nên KHÔNG tìm giúp được nữa (Messenger cũng tìm trên máy).
// Cách làm: tải dần tin nhắn của đoạn chat (50 tin / lần, mới nhất trước), giải mã trên máy,
// rồi so với từ khoá (không dấu, như tìm trên server). Các tin đã giải mã được nhớ lại
// trong bộ nhớ (chỉ trong lúc trang còn mở), nên tìm lần 2 rất nhanh.
// Trả kết quả đúng dạng API tìm kiếm cũ ({ items, nextCursor }), nên giao diện
// tìm kiếm (MessageSearchResults) không phải sửa gì.
// ═════════════════════════════════════════════════════════════════════════════

import { chatService } from "@/services/chatService";
import { removeTones } from "./search";
import type {
  Message,
  MessageSearchItem,
  MessageSearchPage,
} from "@/types/chat";

const PAGE_SIZE = 50; // số tin tải mỗi lần
const RESULT_LIMIT = 20; // số kết quả mỗi trang, giống server

interface SearchIndex {
  items: MessageSearchItem[]; // tin chữ đã giải mã, MỚI NHẤT trước
  newestId: string | null; // tin mới nhất từng tải (kể cả tin không phải chữ)
  olderCursor: string | null; // mốc tải tiếp tin cũ hơn
  complete: boolean; // đã tải tới tin đầu tiên của đoạn chat
}

let indexes = new Map<string, SearchIndex>(); // id đoạn chat → chỉ mục

// Tin bị thu hồi sau khi đã nằm trong chỉ mục → không hiện trong kết quả nữa
const recalledIds = new Set<string>();

// Số thứ tự của lần tìm gần nhất. Từ khoá hiếm thì phải tải hết tin nhắn của đoạn chat;
// gõ từ khoá khác thì lần tìm trước dừng lại, không tải tiếp nữa
let latestSearch = 0;

type Decrypt = (messages: Message[]) => Promise<Message[]>;

// chỉ những tin có chữ đọc được mới tìm (bỏ tin hệ thống, đã thu hồi, chưa giải mã được)
const toSearchItems = (messages: Message[]): MessageSearchItem[] =>
  messages
    .filter((m) => m.content && !m.isSystem && !m.isRecalled && !m.decryptError)
    .map((m) => ({
      _id: m._id,
      senderId: m.senderId,
      content: m.content!,
      createdAt: m.createdAt,
    }))
    .reverse(); // server trả cũ → mới, chỉ mục cần mới → cũ

// Tải trang mới nhất, nối các tin mới (gửi sau lần tìm trước) vào đầu chỉ mục
const refreshHead = async (
  conversationId: string,
  index: SearchIndex | undefined,
  decrypt: Decrypt,
): Promise<SearchIndex> => {
  const { messages, cursor } = await chatService.fetchMessages(
    conversationId,
    "",
    PAGE_SIZE,
  );
  const page = await decrypt(messages);
  const newestId = page[page.length - 1]?._id ?? null;

  // lần đầu tìm, hoặc có hơn 50 tin mới (không nối liền được) → làm lại chỉ mục từ đầu
  const overlapAt = index?.newestId
    ? page.findIndex((m) => m._id === index.newestId)
    : -1;
  if (!index || overlapAt === -1) {
    return {
      items: toSearchItems(page),
      newestId,
      olderCursor: cursor ?? null,
      complete: !cursor,
    };
  }

  return {
    ...index,
    items: [...toSearchItems(page.slice(overlapAt + 1)), ...index.items],
    newestId,
  };
};

// Tải thêm 1 trang tin cũ hơn vào cuối chỉ mục
const loadOlder = async (
  conversationId: string,
  index: SearchIndex,
  decrypt: Decrypt,
): Promise<SearchIndex> => {
  if (index.complete || !index.olderCursor) return { ...index, complete: true };

  const { messages, cursor } = await chatService.fetchMessages(
    conversationId,
    index.olderCursor,
    PAGE_SIZE,
  );
  const page = await decrypt(messages);
  return {
    ...index,
    items: [...index.items, ...toSearchItems(page)],
    olderCursor: cursor ?? null,
    complete: !cursor,
  };
};

export const searchLocally = async (
  conversationId: string,
  keyword: string,
  cursor: string | null | undefined,
  decrypt: Decrypt,
): Promise<MessageSearchPage> => {
  const thisSearch = ++latestSearch;
  const startedWith = indexes;

  const key = removeTones(keyword.trim());
  const before = cursor ? new Date(cursor).getTime() : Infinity;
  const results: MessageSearchItem[] = [];
  let position = 0;
  let index = indexes.get(conversationId);

  // tìm từ đầu → cập nhật các tin mới nhất trước
  if (!cursor || !index) {
    index = await refreshHead(conversationId, index, decrypt);
  }

  while (results.length < RESULT_LIMIT) {
    // đã gõ từ khoá khác → kết quả này không ai dùng nữa, dừng lại
    if (thisSearch !== latestSearch) return { items: [], nextCursor: null };
    // khóa vừa đổi, chỉ mục cũ đã bỏ → tìm lại từ đầu
    if (startedWith !== indexes) {
      return searchLocally(conversationId, keyword, cursor, decrypt);
    }
    indexes.set(conversationId, index);

    // hết tin trong chỉ mục → tải thêm tin cũ hơn (nếu còn)
    if (position >= index.items.length) {
      if (index.complete) break;
      index = await loadOlder(conversationId, index, decrypt);
      continue;
    }

    const item = index.items[position++];
    if (
      new Date(item.createdAt).getTime() < before &&
      removeTones(item.content).includes(key) &&
      !recalledIds.has(item._id)
    ) {
      results.push(item);
    }
  }

  // còn tin chưa xem (trong chỉ mục hoặc trên server) → có thể còn kết quả
  const hasMore =
    results.length === RESULT_LIMIT &&
    (position < index.items.length || !index.complete);

  return {
    items: results,
    nextCursor: hasMore ? results[results.length - 1].createdAt : null,
  };
};

// Tin vừa bị thu hồi → không còn tìm thấy nữa
export const removeFromLocalSearch = (messageId: string) =>
  recalledIds.add(messageId);

// Vừa nhập PIN / khóa đổi / mạng có lại / đăng xuất → bỏ hết, lần tìm sau làm lại
export const clearLocalSearch = () => {
  indexes = new Map();
  recalledIds.clear();
};
