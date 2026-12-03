import type { DtoPrivateMessageDto } from "@/api/generated";
import {
  deleteDatabaseAsync,
  openDatabaseSync,
  type SQLiteDatabase,
} from "expo-sqlite";

export type CachedChatMessage = DtoPrivateMessageDto;

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS messages (
  viewer_id TEXT NOT NULL,
  counterpart_id TEXT NOT NULL,
  id TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  receiver_id TEXT NOT NULL,
  content TEXT,
  message_kind TEXT,
  payload TEXT,
  created_at TEXT NOT NULL,
  is_read INTEGER,
  is_recalled INTEGER,
  recalled_at TEXT,
  recall_reason TEXT,
  sender_json TEXT,
  receiver_json TEXT,
  PRIMARY KEY (viewer_id, counterpart_id, id)
);
CREATE INDEX IF NOT EXISTS idx_messages_conv_created
  ON messages (viewer_id, counterpart_id, created_at DESC, id DESC);
`;

// busy_timeout：撞上写锁时先等一会儿，别直接 BUSY。
// journal_mode / busy_timeout 都是连接级设置，
// 换号时正好有别的连接在写就拿不到锁，失败也不影响用，所以两条分开跑、各自带 try。
const PRAGMA_SQL = [
  "PRAGMA journal_mode = WAL;",
  "PRAGMA busy_timeout = 5000;",
];

const DEFAULT_PAGE_SIZE = 50;

type DBHandle = { viewerId: string; db: SQLiteDatabase };

let current: DBHandle | null = null;

// 换号时旧的连接不能在事务进行中被关掉：事务里的语句 finalize 会失败。
// 先挂着，等在途写结束再关。
let pendingCloses: DBHandle[] = [];
let inFlightWrites = 0;

// 写操作全部串行。
// withExclusiveTransactionAsync 会另开一个 native 连接指向同一个文件，
// 它一写，主连接上的其它写语句就 SQLITE_BUSY（database is locked）；
// 分页拉取、socket 收消息、撤回标记又都是并发触发的，所以这里排成一条队。
let writeQueue: Promise<unknown> = Promise.resolve();

function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(task, task);
  writeQueue = next.catch(() => undefined);
  return next;
}

function closeHandle(handle: DBHandle): void {
  try {
    handle.db.closeSync();
  } catch {}
}

function releasePendingCloses(): void {
  if (inFlightWrites > 0 || pendingCloses.length === 0) return;
  const handles = pendingCloses;
  pendingCloses = [];
  handles.forEach(closeHandle);
}

async function runWrite<T>(task: () => Promise<T>): Promise<T> {
  inFlightWrites += 1;
  try {
    return await task();
  } finally {
    inFlightWrites -= 1;
    releasePendingCloses();
  }
}

function dbNameFor(viewerId: string): string {
  return `chat-cache-${viewerId.replace(/[^A-Za-z0-9_-]/g, "_")}.db`;
}

function ensureDB(viewerId: string): SQLiteDatabase | null {
  if (!viewerId) return null;
  if (current && current.viewerId === viewerId) return current.db;

  // Viewer changed (login switch). Close previous handle.
  const previous = current;
  current = null;
  if (previous) {
    if (inFlightWrites > 0) {
      pendingCloses.push(previous);
    } else {
      closeHandle(previous);
    }
  }

  try {
    const db = openDatabaseSync(dbNameFor(viewerId));
    for (const pragma of PRAGMA_SQL) {
      try {
        db.execSync(pragma);
      } catch {
        // ignore：拿不到 WAL / busy_timeout 也能用，只是并发时更容易撞锁
      }
    }
    db.execSync(SCHEMA_SQL);
    current = { viewerId, db };
    return db;
  } catch (e) {
    console.warn("chat-cache: open failed", e);
    return null;
  }
}

type Row = {
  id: string;
  sender_id: string;
  receiver_id: string;
  content: string | null;
  message_kind: string | null;
  payload: string | null;
  created_at: string;
  is_read: number | null;
  is_recalled: number | null;
  recalled_at: string | null;
  recall_reason: string | null;
  sender_json: string | null;
  receiver_json: string | null;
};

function rowToMessage(row: Row): CachedChatMessage {
  const payload = row.payload ? safeJSONParse(row.payload) : undefined;
  const sender = row.sender_json ? safeJSONParse(row.sender_json) : undefined;
  const receiver = row.receiver_json
    ? safeJSONParse(row.receiver_json)
    : undefined;
  return {
    id: row.id,
    sender_id: row.sender_id,
    receiver_id: row.receiver_id,
    content: row.content ?? undefined,
    message_kind: (row.message_kind ??
      undefined) as CachedChatMessage["message_kind"],
    payload: (payload ?? undefined) as Record<string, unknown> | undefined,
    created_at: row.created_at,
    is_read: row.is_read == null ? undefined : Boolean(row.is_read),
    is_recalled: row.is_recalled == null ? undefined : Boolean(row.is_recalled),
    recalled_at: row.recalled_at ?? undefined,
    recall_reason: row.recall_reason ?? undefined,
    sender: sender as CachedChatMessage["sender"],
    receiver: receiver as CachedChatMessage["receiver"],
  };
}

function safeJSONParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function safeJSONStringify(value: unknown): string | null {
  if (value == null) return null;
  try {
    return JSON.stringify(value);
  } catch {
    return null;
  }
}

// 同步取最近 N 条缓存消息（新的在前），没有就返回空数组
export function loadCachedMessagesSync(
  viewerId: string,
  counterpartId: string,
  limit: number = DEFAULT_PAGE_SIZE,
): CachedChatMessage[] {
  const db = ensureDB(viewerId);
  if (!db || !counterpartId) return [];
  try {
    const rows = db.getAllSync<Row>(
      `SELECT id, sender_id, receiver_id, content, message_kind, payload,
              created_at, is_read, is_recalled, recalled_at, recall_reason,
              sender_json, receiver_json
       FROM messages
       WHERE viewer_id = ? AND counterpart_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT ?`,
      [viewerId, counterpartId, limit],
    );
    return rows.map(rowToMessage);
  } catch (e) {
    console.warn("chat-cache: read failed", e);
    return [];
  }
}

// Upsert a batch of messages into the cache.
export async function upsertCachedMessages(
  viewerId: string,
  counterpartId: string,
  messages: readonly CachedChatMessage[],
): Promise<void> {
  const rows = messages.filter((m) => !!m.id && !!m.created_at);
  if (!viewerId || !counterpartId || rows.length === 0) return;

  await enqueueWrite(async () => {
    // 连接在队列里取：排队期间可能换号，用旧连接会写进上一个人的库
    const db = ensureDB(viewerId);
    if (!db) return;

    await runWrite(async () => {
      try {
        // 用 withTransactionAsync（同一个连接），不用 withExclusiveTransactionAsync：
        // 后者会另开一个连接写同一个文件，主连接上的写全被 database is locked 顶掉。
        // 语句也不自己 prepare/finalize，交给 runAsync 管，
        // 省得 finalize 在事务里失败时把真正的错误盖掉。
        await db.withTransactionAsync(async () => {
          for (const m of rows) {
            await db.runAsync(
              `INSERT OR REPLACE INTO messages (
                viewer_id, counterpart_id, id, sender_id, receiver_id,
                content, message_kind, payload, created_at, is_read,
                is_recalled, recalled_at, recall_reason, sender_json, receiver_json
              ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
              [
                viewerId,
                counterpartId,
                m.id!,
                String(m.sender_id ?? ""),
                String(m.receiver_id ?? ""),
                m.content ?? null,
                m.message_kind ?? null,
                safeJSONStringify(m.payload),
                m.created_at!,
                m.is_read == null ? null : m.is_read ? 1 : 0,
                m.is_recalled == null ? null : m.is_recalled ? 1 : 0,
                m.recalled_at ?? null,
                m.recall_reason ?? null,
                safeJSONStringify(m.sender),
                safeJSONStringify(m.receiver),
              ],
            );
          }
        });
      } catch (e) {
        console.warn("chat-cache: upsert failed", e);
      }
    });
  });
}

export async function markCachedMessageRecalled(
  viewerId: string,
  messageId: string,
  recalledAt?: string,
  recallReason?: string,
): Promise<void> {
  if (!viewerId || !messageId) return;

  await enqueueWrite(async () => {
    const db = ensureDB(viewerId);
    if (!db) return;

    await runWrite(async () => {
      try {
        await db.runAsync(
          `UPDATE messages
           SET is_recalled = 1,
               recalled_at = COALESCE(?, recalled_at),
               recall_reason = COALESCE(?, recall_reason)
           WHERE viewer_id = ? AND id = ?`,
          [recalledAt ?? null, recallReason ?? null, viewerId, messageId],
        );
      } catch (e) {
        console.warn("chat-cache: mark recalled failed", e);
      }
    });
  });
}

// Wipe a user's cache. 传 viewerId 就能删掉没打开过的那个账号的库文件。
export async function clearChatCache(viewerId?: string): Promise<void> {
  // 等在途写事务结束：事务里把连接关掉，里面的语句 finalize 会失败
  await writeQueue.catch(() => undefined);

  const handle = current;
  current = null;

  const targets = new Set<string>();
  if (handle) {
    closeHandle(handle);
    targets.add(handle.viewerId);
  }
  for (const stale of pendingCloses) {
    closeHandle(stale);
    targets.add(stale.viewerId);
  }
  pendingCloses = [];

  if (viewerId) targets.add(viewerId);

  for (const id of targets) {
    try {
      await deleteDatabaseAsync(dbNameFor(id));
    } catch (e) {
      console.warn("chat-cache: delete failed", e);
    }
  }
}
