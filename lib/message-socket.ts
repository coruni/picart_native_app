import { API_BASE_PATH, expireSession, refreshSessionForSocket } from "@/api/client";
import { getAuthState } from "@/store/authStore";
import { AppState, type AppStateStatus } from "react-native";
import { io, type Socket } from "socket.io-client";

const SOCKET_REQUEST_TIMEOUT = 10000;
const RECONNECT_DELAY = 2000;
// 401 后最多换两次 token：再不行就是 token 本身有问题，继续重试只会刷屏
const MAX_AUTH_RETRIES = 2;
// 连接前先看 exp：剩余寿命不足这么多秒就先换 token，别等连上再吃一个 401
const TOKEN_REFRESH_SKEW = 60;
// 预刷新最多等这么久，超时就直接用现有 token 连（刷新结果之后生效）
const TOKEN_REFRESH_TIMEOUT = 8000;
// 业务心跳：服务端 presence 的 Redis TTL 是 300s，60s 一次留足余量
const PRESENCE_HEARTBEAT_INTERVAL = 60000;
// presence 的 Redis TTL 是 300s，最后一次 ping 可能发生在进后台前 60s，
// 所以离开满 240s 就认为那条 key 大概率已经没了
const PRESENCE_RESET_THRESHOLD = 240000;
// 回前台探活等 ack 的上限：超时就当链路已死
const ALIVE_PROBE_TIMEOUT = 5000;
// 探活连续超时这么多次才重建连接：engine.io 自己是 45s pingTimeout，
// 单次抖动就掐连接会让弱网下疯狂重连
const MAX_ALIVE_PROBE_FAILURES = 2;

export interface MessageSocketUser {
  id?: string;
  username?: string;
  /** nickname / avatar 后端可能给 null（ws 包未走 dto 层），读的时候必须 ?? "" */
  nickname?: string | null;
  avatar?: string | null;
}

export interface MessageSocketListItem {
  id: string;
  conversation_id?: string;
  sender_id?: string | null;
  receiver_id?: string | null;
  sender?: MessageSocketUser | null;
  receiver?: MessageSocketUser | null;
  counterpart_id?: string;
  content?: string;
  message_kind?: string;
  payload?: Record<string, unknown> | null;
  type?: string;
  is_read?: boolean;
  is_broadcast?: boolean;
  title?: string;
  metadata?: Record<string, unknown> | null;
  created_at?: string;
  updated_at?: string;
  read_at?: string;
  recalled_at?: string;
  recalled_by_id?: string;
  recall_reason?: string;
  is_recalled?: boolean;
  target_id?: string;
  target_type?: string;
  notification_type?: string;
}

export interface MessageSocketConnectedPayload {
  message: string;
  user: MessageSocketUser;
}

export interface MessageSocketErrorPayload {
  message?: string;
  code?: string;
}

export interface MessageSocketUnreadPayload {
  total?: number;
  personal?: number;
  notification?: number;
  direct?: number;
  system?: number;
  private?: number;
  broadcast?: number;
}

export interface MessageSocketPrivateConversationPayload {
  conversation_id?: string;
  counterpart_id?: string;
  counterpart?: MessageSocketUser | null;
  latest_message?: MessageSocketListItem | null;
  unread_count?: number;
  last_message_at?: string | null;
}

export interface MessageSocketCursorMeta {
  limit?: number;
  has_more?: boolean;
  next_cursor?: string | null;
}

/**
 * 游标分页响应：后端过渡期 data 与 list 是同一份切片，
 * data 会在前端迁移完成后删除，所以优先读 list。
 */
export interface MessageSocketCursorResponse<T> {
  list?: T[];
  data?: T[];
  meta?: MessageSocketCursorMeta;
}

export type MessageSocketPrivateConversationsResponse =
  MessageSocketCursorResponse<MessageSocketPrivateConversationPayload>;

export type MessageSocketPrivateHistoryResponse =
  MessageSocketCursorResponse<MessageSocketListItem>;

export type MessageSocketError = Error & { code?: string };

/** 后端错误帧形如 {message, code}，正常载荷没有 code，靠这个区分 */
function toSocketError(payload: MessageSocketErrorPayload): MessageSocketError {
  const error = new Error(payload.message || payload.code || "Message socket error") as MessageSocketError;
  error.code = payload.code;
  return error;
}

function isErrorPayload(value: unknown): value is MessageSocketErrorPayload {
  if (!value || typeof value !== "object") return false;
  const code = (value as MessageSocketErrorPayload).code;
  return typeof code === "string" && /^[A-Z][A-Z0-9_]*$/.test(code);
}

function decodeBase64Url(input: string): string {
  const base64 = input.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const atobFn = (globalThis as { atob?: (value: string) => string }).atob;
  if (!atobFn) throw new Error("atob unavailable");
  return atobFn(padded);
}

/**
 * connect_error 时打一行人话：token 里的 uid 是这套后端签发的凭证，
 * 老 NestJS 的 token 只有 sub（数字 id）、有效期 30 天 —— 这种 token 换到
 * testend 必然 Invalid token，光看「我传了 token」是看不出来的。
 */
function readTokenPayload(token: string): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  try {
    return JSON.parse(decodeBase64Url(parts[1])) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** 预刷新窗口：常规 60s；token 本身寿命很短时按 20% 折算，避免「每次连都先刷新」 */
function resolveRefreshSkew(payload: Record<string, unknown> | null): number {
  const exp = typeof payload?.exp === "number" ? payload.exp : null;
  const iat = typeof payload?.iat === "number" ? payload.iat : null;
  if (exp === null || iat === null || exp <= iat) return TOKEN_REFRESH_SKEW;
  return Math.min(
    TOKEN_REFRESH_SKEW,
    Math.max(10, Math.round((exp - iat) * 0.2)),
  );
}

/** 剩余寿命不足预刷新窗口（含已过期）就先换 token；无 exp 的交给服务端判断 */
function isTokenExpiringSoon(token: string | null | undefined): boolean {
  if (!token) return false;
  const payload = readTokenPayload(token);
  if (typeof payload?.exp !== "number") return false;
  return payload.exp - Date.now() / 1000 <= resolveRefreshSkew(payload);
}

function describeToken(token: string | null | undefined): string {
  if (!token) return "没有 token";
  const parts = token.split(".");
  if (parts.length !== 3) return `不是 JWT（长度 ${token.length}）`;

  const payload = readTokenPayload(token);
  if (!payload) return "载荷解析失败";

  const exp = typeof payload.exp === "number" ? payload.exp : null;
  const iat = typeof payload.iat === "number" ? payload.iat : null;
  const left = exp === null ? "无 exp" : `剩余 ${Math.round(exp - Date.now() / 1000)}s`;
  // exp - iat 是后端签发的有效期，和「剩余」不是一回事：剩余为负只说明这一刻已过期
  const ttl = exp !== null && iat !== null ? `有效期 ${Math.round(exp - iat)}s · ` : "";
  const owner = payload.uid ? `uid=${String(payload.uid)}` : "无 uid（不是这套后端签发的）";
  return `${owner} · ${ttl}${left}`;
}

function resolveMessageSocketUrl(): string {
  const baseUrl = API_BASE_PATH || "https://localhost:3000";
  try {
    const url = new URL(baseUrl);
    const apiIndex = url.pathname.toLowerCase().indexOf("/api");
    url.pathname = apiIndex >= 0 ? url.pathname.slice(0, apiIndex) || "/" : "/";
    // namespace 写在 URL 路径上，传输协议仍走 /socket.io/
    url.pathname = `${url.pathname.replace(/\/$/, "")}/ws-message`;
    url.search = "";
    url.hash = "";
    return url.toString().replace(/\/$/, "");
  } catch {
    return `${baseUrl}/ws-message`;
  }
}

type SocketEventHandler = (...args: unknown[]) => void;

type PendingSocketListener = {
  eventName: string;
  handler: SocketEventHandler;
};

class MessageSocketClient {
  private socket: Socket | null = null;
  private token: string | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private isManualDisconnect = false;
  private appStateSubscription: { remove: () => void } | null = null;
  private pendingListeners: PendingSocketListener[] = [];
  private authRetryInFlight = false;
  private authRetryCount = 0;
  /** 连续探活失败次数，成功一次就清零 */
  private aliveProbeFailures = 0;
  /** presence 心跳定时器（业务层 ping，不是 engine.io 的传输心跳） */
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  /** 进后台的时刻，回前台用来判断 presence 是否已经过期 */
  private backgroundedAt: number | null = null;
  private appState: AppStateStatus = "active";

  connect(token: string): Socket {
    if (this.socket && this.token === token) {
      if (!this.socket.connected) {
        void this.connectWhenTokenFresh(this.socket);
      }
      return this.socket;
    }

    this.disconnect();

    this.token = token;
    this.isManualDisconnect = false;
    this.authRetryCount = 0;
    this.authRetryInFlight = false;
    this.aliveProbeFailures = 0;
    this.appState = AppState.currentState;

    this.socket = io(resolveMessageSocketUrl(), {
      path: "/socket.io/",
      // 只用 ws：这台后端的 polling 握手会静默挂起（不报错也不连上），
      // 放进 transports 里等于让 socket.io 开局卡死十几秒才超时
      transports: ["websocket"],
      // 先不自动连：token 快过期时先换新的再连，免得必吃一个 401
      autoConnect: false,
      // 每次（重）连都现取 token：REST 刷新过 token 后，重连自动用新值，不必重建 socket
      auth: (cb) => cb({ token: getAuthState().token ?? token }),
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: RECONNECT_DELAY,
      reconnectionDelayMax: 10000,
      timeout: 15000,
    });

    this.setupEventHandlers();
    this.setupAppStateHandler();
    this.flushPendingListeners();

    void this.connectWhenTokenFresh(this.socket);

    return this.socket;
  }

  /**
   * 连接前的最后一道检查：token 已过期或快过期就先换一个。
   * 换不到也照样连 —— 让既有的 401 分支去决定是否按会话失效处理，
   * 这里不能替它清会话（网络抖动时 refresh 失败过一次并不代表 token 废了）。
   */
  private async connectWhenTokenFresh(socket: Socket): Promise<void> {
    if (this.socket !== socket || this.isManualDisconnect) return;

    const current = getAuthState().token ?? this.token;
    if (isTokenExpiringSoon(current)) {
      // 预刷新只是为了少一条 401 日志，不能把连接卡在 30s 的接口超时上：
      // 超时就先用现有 token 连，失败的刷新若后来成功，重连时会自动取到新值。
      await Promise.race([
        refreshSessionForSocket(),
        new Promise<null>((resolve) =>
          setTimeout(() => resolve(null), TOKEN_REFRESH_TIMEOUT),
        ),
      ]);
      // 刷新期间可能已经换号 / 登出，socket 被替换就不要再连
      if (this.socket !== socket || this.isManualDisconnect) return;
    }

    if (!socket.connected) {
      socket.connect();
    }
  }

  private flushPendingListeners() {
    if (!this.socket) return;

    for (const { eventName, handler } of this.pendingListeners) {
      this.socket.on(eventName, handler);
    }
    this.pendingListeners = [];
  }

  private setupEventHandlers() {
    if (!this.socket) return;

    this.socket.on("disconnect", (reason) => {
      // 断开后定时器空转没意义，重连成功时 connect 会再起
      this.stopHeartbeat();

      if (this.isManualDisconnect) {
        return;
      }

      // 服务端主动踢人（换号、鉴权失效）不会自动重连，要自己补
      if (
        reason === "io client disconnect" ||
        reason === "io server disconnect"
      ) {
        this.scheduleReconnect();
      }
    });

    this.socket.on("connect", () => {
      this.authRetryCount = 0;
      this.aliveProbeFailures = 0;
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      // 每次连上（含重连）都重新起心跳，并让服务端 presence 重新计时
      this.startHeartbeat();
    });

    this.socket.on("connect_error", (error: Error & { data?: unknown }) => {
      const data = error?.data as { status_code?: number } | undefined;
      console.warn(
        "MessageSocket: connect_error",
        error?.message,
        data,
        "| 后端:",
        API_BASE_PATH,
        "| token:",
        describeToken(getAuthState().token ?? this.token),
      );

      // 401 = token 被拒（过期，或压根不是这套后端签发的）。先换 token 再重连，
      // 换不到就收手 —— 无限重连只会每 2 秒刷一条同样的日志。
      if (data?.status_code === 401 || /invalid token|please log in/i.test(error?.message ?? "")) {
        void this.handleAuthFailure(error?.message ?? "");
      }
    });

    this.socket.on("error", (payload: MessageSocketErrorPayload) => {
      console.warn(
        "MessageSocket: server error",
        payload?.code,
        payload?.message,
      );
    });
  }

  private setupAppStateHandler() {
    this.appStateSubscription?.remove();

    this.appStateSubscription = AppState.addEventListener(
      "change",
      (nextAppState: AppStateStatus) => {
        const previous = this.appState;
        this.appState = nextAppState;

        if (nextAppState !== "active") {
          // 进后台就停心跳：iOS 反正会挂起定时器，留着只会在回前台时堆一批超时
          this.backgroundedAt = Date.now();
          this.stopHeartbeat();
          return;
        }

        if (previous === "active" && this.backgroundedAt === null) {
          return;
        }

        const awayMs = this.backgroundedAt === null ? 0 : Date.now() - this.backgroundedAt;
        this.backgroundedAt = null;

        const socket = this.socket;
        if (!socket || !this.token) return;

        if (!socket.connected) {
          // 挂后台久了 token 多半过期，回前台先换 token 再连
          void this.connectWhenTokenFresh(socket);
          return;
        }

        if (awayMs >= PRESENCE_RESET_THRESHOLD) {
          // 后台够久，服务端那条 presence 已经过期。Touch 只在 key 还在时续期，
          // 不会重建 —— 必须先断开重连，让 Connected 重新登记在线。
          this.forceReconnect();
          return;
        }

        // 后台时间不长（或刚开始就切回来）：连接可能已被系统掐断但 js 层还是 connected，
        // startHeartbeat 会立刻发一次 ping 探活，ack 不回就重建连接。
        this.startHeartbeat();
      },
    );
  }

  /** 业务心跳：服务端靠它续 presence TTL；同时当链路探针，ack 不回就重建连接 */
  private sendPresencePing() {
    const socket = this.socket;
    if (!socket || !socket.connected) return;

    void this.request("ping", {}, ALIVE_PROBE_TIMEOUT).then(
      () => {
        this.aliveProbeFailures = 0;
      },
      (error: Error) => {
        if (this.isManualDisconnect || this.socket !== socket) return;

        // 只有「等不到 ack」才算链路死。服务端明确回了错误帧、或这一发因为
        // 刚好正在断开而没发出去，都不该往重连上计票。
        if (!/timed out/i.test(error?.message ?? "")) {
          console.warn("MessageSocket: ping 被拒", error?.message);
          return;
        }

        this.aliveProbeFailures += 1;
        console.warn(
          "MessageSocket: ping 超时",
          `${this.aliveProbeFailures}/${MAX_ALIVE_PROBE_FAILURES}`,
        );

        if (this.aliveProbeFailures < MAX_ALIVE_PROBE_FAILURES) return;
        this.aliveProbeFailures = 0;
        this.forceReconnect();
      },
    );
  }

  private startHeartbeat() {
    this.stopHeartbeat();

    // 后台不起定时器：iOS 会把 timer 挂起，攒下的几次会在回前台时一起触发
    if (this.appState !== "active") return;

    // 连上就先发一次：服务端 Connected 已写过 TTL，这一发是为了尽早确认链路可用
    this.sendPresencePing();
    this.heartbeatTimer = setInterval(() => {
      this.sendPresencePing();
    }, PRESENCE_HEARTBEAT_INTERVAL);
  }

  private stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  /**
   * 掐掉底层 engine 强制重连。不走 namespace 的 disconnect()：
   * 那条路会带上「手动断开」语义，把自动重连一起关掉。
   * engine.close() → manager.onclose → 按 reconnection 配置自己重连。
   */
  private forceReconnect() {
    if (this.isManualDisconnect) return;
    const socket = this.socket;
    if (!socket) return;

    this.stopHeartbeat();

    const manager = socket.io;
    const engine = manager?.engine as
      | { readyState?: string; close?: () => void }
      | undefined;

    // engine 只在 open / opening 时 close() 才有效，其它状态是空操作 ——
    // 那种情况 onclose 不会来，交给 connect()（它自己判断要不要 open，避开重连竞态）
    if (engine && (engine.readyState === "open" || engine.readyState === "opening")) {
      engine.close?.();
      return;
    }

    if (!socket.connected) {
      void this.connectWhenTokenFresh(socket);
    }
  }

  private scheduleReconnect() {
    if (this.reconnectTimer || this.isManualDisconnect) return;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.socket && !this.socket.connected && this.token) {
        void this.connectWhenTokenFresh(this.socket);
      }
    }, RECONNECT_DELAY);
  }

  /** 401：先拿 refresh_token 换新的 access token 再重连；换不到就按会话失效处理 */
  private async handleAuthFailure(message: string): Promise<void> {
    if (this.authRetryInFlight || this.isManualDisconnect) return;

    if (this.authRetryCount >= MAX_AUTH_RETRIES) {
      console.warn(
        "MessageSocket: token 仍被拒，停止重连（大概率是用另一套后端签发的 token）",
        message,
      );
      this.disconnect();
      await expireSession();
      return;
    }

    this.authRetryCount += 1;
    this.authRetryInFlight = true;

    try {
      const nextToken = await refreshSessionForSocket();
      if (!nextToken) {
        console.warn("MessageSocket: 刷新 token 失败，按会话失效处理");
        this.disconnect();
        await expireSession();
        return;
      }

      // auth 是函数，重连时会现取 store 里的新 token
      this.socket?.connect();
    } finally {
      this.authRetryInFlight = false;
    }
  }

  disconnect() {
    this.isManualDisconnect = true;

    this.stopHeartbeat();
    this.backgroundedAt = null;
    this.appState = "active";

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.appStateSubscription?.remove();
    this.appStateSubscription = null;

    this.socket?.disconnect();
    this.socket = null;
    this.token = null;
    this.pendingListeners = [];
    this.authRetryCount = 0;
    this.authRetryInFlight = false;
  }

  /**
   * 请求 + ack 回调。服务端对业务事件都回 ack（内容与同名响应事件一致），
   * 比「监听响应事件」稳：不会串到别的请求或别人的广播上。
   */
  request<TResponse>(
    eventName: string,
    payload?: Record<string, unknown>,
    timeoutMs = SOCKET_REQUEST_TIMEOUT,
  ): Promise<TResponse> {
    return new Promise((resolve, reject) => {
      const socket = this.socket;

      if (!socket || !socket.connected) {
        reject(new Error("Message websocket is not connected"));
        return;
      }

      let settled = false;
      const timer = setTimeout(() => {
        if (settled) {
          return;
        }

        settled = true;
        reject(new Error(`Message websocket request timed out: ${eventName}`));
      }, timeoutMs);

      socket.emit(eventName, payload ?? {}, (response: unknown) => {
        if (settled) {
          return;
        }

        settled = true;
        clearTimeout(timer);

        if (isErrorPayload(response)) {
          reject(toSocketError(response));
          return;
        }

        resolve(response as TResponse);
      });
    });
  }

  /** 发私信：字段 snake_case，to_user_id 必须是字符串 uid（UUID 转 number 会变 NaN） */
  sendPrivateMessage(
    toUserId: string,
    content: string,
    messageKind = "text",
    payload?: Record<string, unknown>,
  ): Promise<MessageSocketListItem> {
    return this.request<MessageSocketListItem>("sendMessage", {
      to_user_id: toUserId,
      type: "private",
      message_kind: messageKind,
      content,
      ...(payload ? { payload } : {}),
    });
  }

  markPrivateMessagesRead(messageIds: string[]): Promise<unknown> {
    if (messageIds.length === 0) return Promise.resolve(null);
    return this.request("readPrivateMessages", { message_ids: messageIds });
  }

  readPrivateConversation(userId: string): Promise<unknown> {
    return this.request("readPrivateConversation", {
      user_id: userId,
    });
  }

  recallPrivateMessage(
    messageId: string,
    reason?: string,
  ): Promise<MessageSocketListItem> {
    return this.request<MessageSocketListItem>("recallPrivateMessage", {
      message_id: messageId,
      ...(reason ? { reason } : {}),
    });
  }

  emit(eventName: string, payload?: Record<string, unknown>) {
    const socket = this.socket;
    if (!socket || !socket.connected) {
      console.warn(`MessageSocket: Cannot emit ${eventName}, not connected`);
      return;
    }

    socket.emit(eventName, payload);
  }

  on<T = unknown>(eventName: string, handler: (payload: T) => void) {
    const wrappedHandler = handler as SocketEventHandler;
    if (this.socket) {
      this.socket.on(eventName, wrappedHandler);
    } else {
      this.pendingListeners.push({ eventName, handler: wrappedHandler });
    }
  }

  off<T = unknown>(eventName: string, handler?: (payload: T) => void) {
    const wrappedHandler = handler as SocketEventHandler | undefined;

    if (this.socket) {
      if (wrappedHandler) {
        this.socket.off(eventName, wrappedHandler);
      } else {
        this.socket.off(eventName);
      }
    }

    if (wrappedHandler) {
      this.pendingListeners = this.pendingListeners.filter(
        (listener) =>
          listener.eventName !== eventName ||
          listener.handler !== wrappedHandler,
      );
    } else {
      this.pendingListeners = this.pendingListeners.filter(
        (listener) => listener.eventName !== eventName,
      );
    }
  }

  get instance(): Socket | null {
    return this.socket;
  }

  get isConnected(): boolean {
    return this.socket !== null && this.socket.connected;
  }
}

export const messageSocketClient = new MessageSocketClient();
