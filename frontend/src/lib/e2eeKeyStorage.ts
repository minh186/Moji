// ─── Nơi cất khóa trên máy: IndexedDB ───────────────────────────────────────
// Không dùng localStorage vì localStorage chỉ lưu được chữ. IndexedDB lưu được nguyên
// CryptoKey (khóa của Web Crypto), lấy ra là dùng được ngay, không phải đổi qua lại.
//
// Có 2 kho, kho nào cũng ghi kèm userId (2 người dùng chung 1 máy không lẫn khóa):
// - "keys": khóa của MÌNH, mỗi tài khoản 1 bản ghi
// - "peers": khóa công khai của BẠN CHAT mà máy này đã ghi nhớ, mỗi người 1 bản ghi.
//   Nhờ ghi nhớ mà lần sau server đưa khóa khác thì máy biết để cảnh báo

import type { MyKeys, PeerKeys } from "@/types/e2ee";

const DB_NAME = "moji-e2ee";
// thêm / đổi kho thì tăng số này, trình duyệt sẽ gọi onupgradeneeded
const DB_VERSION = 2;

type StoreName = "keys" | "peers";

interface PeerRecord extends PeerKeys {
  userId: string;
  peerId: string;
}

const openDb = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      // kho đã có từ phiên bản trước thì giữ nguyên dữ liệu, chỉ tạo kho còn thiếu
      if (!db.objectStoreNames.contains("keys")) {
        db.createObjectStore("keys", { keyPath: "userId" });
      }
      if (!db.objectStoreNames.contains("peers")) {
        db.createObjectStore("peers", { keyPath: ["userId", "peerId"] });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

// chạy 1 thao tác trên 1 kho rồi đóng kết nối
const run = async <T>(
  storeName: StoreName,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest,
) => {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const request = action(tx.objectStore(storeName));
      tx.oncomplete = () => resolve(request.result as T);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
};

// mọi bản ghi "peers" của 1 tài khoản: từ peerId nhỏ nhất ("") tới lớn nhất ("\uffff")
const peersOf = (userId: string) =>
  IDBKeyRange.bound([userId, ""], [userId, "\uffff"]);

// ── Khóa của mình ──
export const loadMyKeys = async (userId: string): Promise<MyKeys | null> => {
  const saved = await run<MyKeys | undefined>("keys", "readonly", (s) =>
    s.get(userId),
  );
  if (!saved) return null;
  // bản ghi lưu từ phiên bản trước chưa có 2 field này
  return { ...saved, oldKeys: saved.oldKeys ?? [], since: saved.since ?? 0 };
};

export const saveMyKeys = (keys: MyKeys) =>
  run<IDBValidKey>("keys", "readwrite", (s) => s.put(keys));

// ── Khóa công khai của bạn chat ──
export const loadPeerKeys = async (
  userId: string,
): Promise<Record<string, PeerKeys>> => {
  const records = await run<PeerRecord[]>("peers", "readonly", (s) =>
    s.getAll(peersOf(userId)),
  );
  return Object.fromEntries(
    records.map(({ peerId, publicKey, oldKeys, changed, since }) => [
      peerId,
      { publicKey, oldKeys, changed, since },
    ]),
  );
};

export const savePeerKeys = (userId: string, peerId: string, keys: PeerKeys) =>
  run<IDBValidKey>("peers", "readwrite", (s) =>
    s.put({ userId, peerId, ...keys } satisfies PeerRecord),
  );

// ── Đăng xuất: xoá hết khóa của tài khoản này khỏi máy ──
const DELETING_KEY = "e2ee-deleting";

export const deleteSavedKeys = async (userId: string) => {
  // IndexedDB cần 1 chút thời gian. Bấm đăng xuất rồi đóng tab ngay thì chưa kịp xoá, khóa
  // còn nằm lại trên máy → ghi dấu trước (localStorage ghi xong ngay), lần mở sau xoá nốt
  localStorage.setItem(DELETING_KEY, userId);
  await run<undefined>("keys", "readwrite", (s) => s.delete(userId));
  await run<undefined>("peers", "readwrite", (s) => s.delete(peersOf(userId)));
  localStorage.removeItem(DELETING_KEY);
};

// Gọi lúc mở trang: lần đăng xuất trước chưa xoá xong thì xoá nốt
export const finishDeletingKeys = async () => {
  const userId = localStorage.getItem(DELETING_KEY);
  if (userId) await deleteSavedKeys(userId);
};
