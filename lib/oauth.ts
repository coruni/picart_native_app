import { api, type DtoLoginResultDto } from "@/api";
import ExpoQQ, { type LoginAccessTokenInfo } from "expo-qq";
import ExpoWeChat, { type AuthResultPayload } from "expo-wechat";

export type OAuthProvider = "qq" | "wechat";

export type OAuthLoginResult = DtoLoginResultDto & { token: string };

export class OAuthFlowError extends Error {
  constructor(
    readonly reason:
      | "not_configured"
      | "not_installed"
      | "cancelled"
      | "failed",
  ) {
    super(reason);
  }
}

// appid 不写死在代码里：app.config.js 读同一份环境变量去配原生清单
const WECHAT_APP_ID = process.env.EXPO_PUBLIC_WECHAT_APP_ID ?? "";
const QQ_APP_ID = process.env.EXPO_PUBLIC_QQ_APP_ID ?? "";
const UNIVERSAL_LINK = process.env.EXPO_PUBLIC_OAUTH_UNIVERSAL_LINK ?? "";

// 用户在微信/QQ 里授权要来回切，超时按放弃处理，别让按钮一直转
const AUTH_TIMEOUT = 5 * 60 * 1000;

type Subscription = { remove: () => void };

type EventRead<R> =
  | { kind: "pending" }
  | { kind: "value"; value: R }
  | { kind: "error"; error: OAuthFlowError };

// SDK 的结果只走事件回调，所以要先挂监听再发请求，否则会漏掉同步回来的回调
function awaitEvent<T, R>(
  listen: (handler: (payload: T) => void) => Subscription,
  read: (payload: T) => EventRead<R>,
): Promise<R> {
  return new Promise<R>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let subscription: Subscription | undefined;

    // 只结算一次：事件和超时谁先到算谁
    const finish = () => {
      if (settled) return false;
      settled = true;
      if (timer) clearTimeout(timer);
      subscription?.remove();
      return true;
    };

    subscription = listen((payload) => {
      const outcome = read(payload);
      if (outcome.kind === "pending") return;
      if (!finish()) return;
      if (outcome.kind === "value") resolve(outcome.value);
      else reject(outcome.error);
    });

    timer = setTimeout(() => {
      if (finish()) reject(new OAuthFlowError("cancelled"));
    }, AUTH_TIMEOUT);
  });
}

// 发起动作和等结果并行：动作自己失败要立刻报，不能傻等满超时
function withStart<T>(started: Promise<unknown>, waiting: Promise<T>): Promise<T> {
  return Promise.race([waiting, started.then(() => waiting)]);
}

let wechatReady: Promise<void> | null = null;
// 初始化失败不缓存，用户重试时还能再试一次
function ensureWeChat(): Promise<void> {
  if (!wechatReady) {
    wechatReady = (async () => {
      if (!WECHAT_APP_ID) throw new OAuthFlowError("not_configured");
      const ok = await ExpoWeChat.registerApp(WECHAT_APP_ID, UNIVERSAL_LINK);
      if (!ok) throw new OAuthFlowError("not_configured");
    })().catch((error) => {
      wechatReady = null;
      throw error;
    });
  }
  return wechatReady;
}

let qqReady: Promise<void> | null = null;

function ensureQQ(): Promise<void> {
  if (!qqReady) {
    qqReady = (async () => {
      if (!QQ_APP_ID) throw new OAuthFlowError("not_configured");
      // 安卓侧这个参数是非空 String，别传 null
      await ExpoQQ.init(QQ_APP_ID, UNIVERSAL_LINK);
    })().catch((error) => {
      qqReady = null;
      // 原生模块没编译进去时是 TypeError，同样按「没配好」提示，别抛给用户看类型错误
      throw error instanceof OAuthFlowError
        ? error
        : new OAuthFlowError("not_configured");
    });
  }
  return qqReady;
}

async function requestWeChatCode(): Promise<string> {
  await ensureWeChat();
  if (!(await ExpoWeChat.isWXAppInstalled())) {
    throw new OAuthFlowError("not_installed");
  }

  const state = String(Date.now());
  const waiting = awaitEvent<AuthResultPayload, string>(
    (handler) => ExpoWeChat.addListener("onAuthResult", handler),
    (payload) => {
      if (payload.errorCode === 0) {
        return payload.code
          ? { kind: "value", value: payload.code }
          : { kind: "error", error: new OAuthFlowError("failed") };
      }
      // -2 用户取消、-4 用户拒绝授权，这两个不该当成登录失败弹提示
      if (payload.errorCode === -2 || payload.errorCode === -4) {
        return { kind: "error", error: new OAuthFlowError("cancelled") };
      }
      return { kind: "error", error: new OAuthFlowError("failed") };
    },
  );
  // 发请求本身失败时没人再等这个 Promise，挂个 catch 兜住，免得变成未处理的 rejection
  waiting.catch(() => undefined);

  // 这个 Promise 只在 sendReq 有回调时结算，没回调就一直挂着，所以不能 await 它
  const started = ExpoWeChat.sendAuthRequest("snsapi_userinfo", state)
    .then((sent) => {
      if (!sent) throw new OAuthFlowError("failed");
    })
    .catch((error) => {
      throw error instanceof OAuthFlowError
        ? error
        : new OAuthFlowError("failed");
    });

  return withStart(started, waiting);
}

async function requestQQCredential(): Promise<{
  accessToken: string;
  openId: string;
}> {
  await ensureQQ();

  const waiting = awaitEvent<
    LoginAccessTokenInfo,
    { accessToken: string; openId: string }
  >(
    (handler) => ExpoQQ.addListener("onLoginFinished", handler),
    (payload) => {
      // SDK 里这个字段就拼成 userCancalled，别改
      if (payload.userCancalled) {
        return { kind: "error", error: new OAuthFlowError("cancelled") };
      }
      if (payload.success && payload.accessToken && payload.openId) {
        return {
          kind: "value",
          value: { accessToken: payload.accessToken, openId: payload.openId },
        };
      }
      return { kind: "error", error: new OAuthFlowError("failed") };
    },
  );
  waiting.catch(() => undefined);

  // expo-qq 安卓侧的 login() 声明了 promise 参数却从不 resolve，await 它会永远挂着，
  // 表现就是「点了没反应」。它只负责把 SDK 拉起来，结果一律从 onLoginFinished 回。
  const started = ExpoQQ.login(["get_user_info"])
    .then((result) => {
      if (result < 0) throw new OAuthFlowError("failed");
    })
    .catch((error) => {
      throw error instanceof OAuthFlowError
        ? error
        : new OAuthFlowError("failed");
    });

  return withStart(started, waiting);
}

async function requestQQLogin() {
  const credential = await requestQQCredential();
  return api.qqAppLoginControllerLogin({
    dtoQqAppLoginRequest: {
      access_token: credential.accessToken,
      open_id: credential.openId,
    },
  });
}

async function requestWeChatLogin() {
  const code = await requestWeChatCode();
  return api.wechatOAuthControllerAppLogin({ dtoOAuthCodeRequest: { code } });
}

// 客户端只负责拿到 code / access_token，换本站 token 的活在后端
export async function loginWithOAuth(
  provider: OAuthProvider,
): Promise<OAuthLoginResult> {
  const { data } = await (provider === "qq"
    ? requestQQLogin()
    : requestWeChatLogin());
  const payload = data?.data;
  if (!payload?.token) throw new OAuthFlowError("failed");
  return { ...payload, token: payload.token };
}
