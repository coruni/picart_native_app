import type { DtoLoginResultDto, DtoUserProfileDto } from "@/api/generated";
import { clearChatCache } from "@/lib/chat-cache";
import * as SecureStore from "expo-secure-store";
import { create } from "zustand";

export type AuthUser = DtoLoginResultDto;
export type AuthProfile = DtoUserProfileDto;

const KEYS = {
  token: "auth.token",
  refreshToken: "auth.refreshToken",
  user: "auth.user",
  profile: "auth.profile",
} as const;

const SECURE_STORE_CHUNK_SIZE = 1800;
let hydratePromise: Promise<void> | null = null;
let authMutationVersion = 0;

// SecureStore 的写入按调用顺序串行：401 清理和手动登录可能撞在一起，
// 并发落盘会出现「后完成的旧操作把新会话的 token 删掉」，重启后就掉登录。
let storageQueue: Promise<unknown> = Promise.resolve();

function enqueueStorage<T>(task: () => Promise<T>): Promise<T> {
  const next = storageQueue.then(task, task);
  storageQueue = next.catch(() => undefined);
  return next;
}

// SecureStore 单 key 最大 2048 字节，逐字段存储规避限制
async function secureRead<T>(key: string): Promise<T | null> {
  try {
    const raw = await SecureStore.getItemAsync(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function secureWrite(key: string, value: unknown): Promise<void> {
  await SecureStore.setItemAsync(key, JSON.stringify(value));
}

async function secureDelete(key: string): Promise<void> {
  await SecureStore.deleteItemAsync(key);
}

async function secureReadChunked<T>(key: string): Promise<T | null> {
  try {
    const count = await secureRead<number>(`${key}.count`);
    if (!count) return secureRead<T>(key);

    const chunks = await Promise.all(
      Array.from({ length: count }, (_, index) =>
        SecureStore.getItemAsync(`${key}.${index}`),
      ),
    );
    if (chunks.some((chunk) => chunk === null)) return null;

    return JSON.parse(chunks.join("")) as T;
  } catch {
    return null;
  }
}

async function secureWriteChunked(key: string, value: unknown): Promise<void> {
  const raw = JSON.stringify(value);
  const chunks = raw.match(new RegExp(`.{1,${SECURE_STORE_CHUNK_SIZE}}`, "g"));

  await secureDeleteChunked(key);
  if (!chunks?.length) return;

  await Promise.all(
    chunks.map((chunk, index) =>
      SecureStore.setItemAsync(`${key}.${index}`, chunk),
    ),
  );
  await secureWrite(`${key}.count`, chunks.length);
}

async function secureDeleteChunked(key: string): Promise<void> {
  const count = await secureRead<number>(`${key}.count`);
  await Promise.all([
    secureDelete(key),
    secureDelete(`${key}.count`),
    ...(count
      ? Array.from({ length: count }, (_, index) =>
          secureDelete(`${key}.${index}`),
        )
      : []),
  ]);
}

function profileFromUser(user: AuthUser): AuthProfile {
  return user as unknown as AuthProfile;
}

interface AuthState {
  token: string | null;
  refreshToken: string | null;
  user: AuthUser | null;
  profile: AuthProfile | null;
  isLoggedIn: boolean;
  hasHydrated: boolean;
  setAuth: (
    token: string,
    refreshToken: string,
    user: AuthUser,
  ) => Promise<void>;
  setToken: (token: string) => Promise<void>;
  setProfile: (profile: AuthProfile) => Promise<void>;
  clearAuth: () => Promise<void>;
  hydrate: () => Promise<void>;
}

export const useAuthStore = create<AuthState>()((set, get) => ({
  token: null,
  refreshToken: null,
  user: null,
  profile: null,
  isLoggedIn: false,
  hasHydrated: false,

  setAuth: async (token, refreshToken, user) => {
    authMutationVersion += 1;
    const version = authMutationVersion;
    const profile = profileFromUser(user);
    set({
      token,
      refreshToken,
      user,
      profile,
      isLoggedIn: true,
      hasHydrated: true,
    });
    await enqueueStorage(async () => {
      // 排队期间又被登出/换号了，这次落盘作废，否则会把旧会话写回去
      if (version !== authMutationVersion) return;
      await Promise.all([
        secureWrite(KEYS.token, token),
        secureWrite(KEYS.refreshToken, refreshToken),
        secureWrite(KEYS.user, user),
        secureWriteChunked(KEYS.profile, profile),
      ]);
    });
  },

  setToken: async (token) => {
    // 刷新结果可能在登出之后才回来，此时不能再写，否则磁盘上又留下一份已作废的 token
    if (!get().isLoggedIn) return;
    set({
      token,
      isLoggedIn: true,
      hasHydrated: true,
    });
    // 刷新 token 也走队列：和登出的删除动作交错时会写回一个已作废的 token
    await enqueueStorage(() => secureWrite(KEYS.token, token));
  },

  setProfile: async (profile) => {
    const state = get();
    // 资料是异步回填的：上一个人的请求可能在换号之后才回来，
    // 直接写会把旧用户盖回状态和磁盘（重启后也还是旧用户）。
    if (!state.isLoggedIn) return;
    const currentId = state.user?.id;
    const nextId = profile?.id;
    if (currentId && nextId && String(currentId) !== String(nextId)) return;

    set({ profile });
    // profile 数据较大，使用分片写入 SecureStore。
    await enqueueStorage(() => secureWriteChunked(KEYS.profile, profile));
  },

  clearAuth: async () => {
    authMutationVersion += 1;
    const version = authMutationVersion;
    const viewerId = get().user?.id;
    set({
      token: null,
      refreshToken: null,
      user: null,
      profile: null,
      isLoggedIn: false,
      hasHydrated: true,
    });
    // 聊天库按 viewerId 分文件，登出必须立刻删，不能排进落盘队列。
    // 带上 id 是为了连「这次没打开过会话」的库文件一起删，否则别人的聊天记录会留在沙盒里。
    void clearChatCache(viewerId == null ? undefined : String(viewerId));
    await enqueueStorage(async () => {
      // 期间已经登录了新账号：旧会话的删除动作作废，别把新 token 删了
      if (version !== authMutationVersion) return;
      await Promise.all([
        secureDelete(KEYS.token),
        secureDelete(KEYS.refreshToken),
        secureDelete(KEYS.user),
        secureDeleteChunked(KEYS.profile),
      ]);
    });
  },

  hydrate: async () => {
    if (useAuthStore.getState().hasHydrated) return;
    if (hydratePromise) return hydratePromise;

    const hydrateVersion = authMutationVersion;
    hydratePromise = (async () => {
      const [token, refreshToken, user, profile] = await Promise.all([
        secureRead<string>(KEYS.token),
        secureRead<string>(KEYS.refreshToken),
        secureRead<AuthUser>(KEYS.user),
        secureReadChunked<AuthProfile>(KEYS.profile),
      ]);

      if (hydrateVersion !== authMutationVersion) return;

      set({
        token,
        refreshToken,
        user,
        profile: profile ?? (user ? profileFromUser(user) : null),
        isLoggedIn: !!token,
        hasHydrated: true,
      });
    })().finally(() => {
      hydratePromise = null;
    });

    return hydratePromise;
  },
}));

/** api/client.ts 读取 token 用（非 React 环境） */
export function getAuthState() {
  return useAuthStore.getState();
}

export async function ensureAuthHydrated(): Promise<void> {
  const state = useAuthStore.getState();
  if (state.hasHydrated) return;
  await state.hydrate();
}

/** 便捷导出，供非 hook 场景使用 */
export const setAuth = (token: string, refreshToken: string, user: AuthUser) =>
  useAuthStore.getState().setAuth(token, refreshToken, user);

export const setToken = (token: string) =>
  useAuthStore.getState().setToken(token);

export const setProfile = (profile: AuthProfile) =>
  useAuthStore.getState().setProfile(profile);

export const clearAuth = () => useAuthStore.getState().clearAuth();

export function isAuthenticated(): boolean {
  return useAuthStore.getState().isLoggedIn;
}
