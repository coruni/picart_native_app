import { api, type DtoLoginResultDto } from "@/api";
import ExpoQQ, { type LoginAccessTokenInfo } from "expo-qq";
import ExpoWeChat, { type AuthResultPayload } from "expo-wechat";
import { AppState } from "react-native";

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

// 安卓原生只把带下划线的 key 转驼峰，openid 原样透传，iOS 侧给的是 openId，两个都得认
type QQLoginEvent = LoginAccessTokenInfo & { openid?: string };

type EventRead<R> =
  | { kind: "pending" }
  | { kind: "value"; value: R }
  | { kind: "error"; error: OAuthFlowError };

// SDK 的结果只走事件回调，所以要先挂监听再发请求，否则会漏掉同步回来的回调
function awaitEvent<T, R>(
  listen: (handler: (payload: T) => void) => Subscription,
  read: (payload: T) => EventRead<R>,
  start: () => Promise<unknown>,
): Promise<R> {
  return new Promise<R>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let subscription: Subscription | undefined;
    let appStateSubscription: Subscription | undefined;
    let returnTimer: ReturnType<typeof setTimeout> | undefined;
    let leftApp = false;

    // 只结算一次：事件和超时谁先到算谁
    const finish = () => {
      if (settled) return false;
      settled = true;
      if (timer) clearTimeout(timer);
      if (returnTimer) clearTimeout(returnTimer);
      subscription?.remove();
      appStateSubscription?.remove();
      return true;
    };

    subscription = listen((payload) => {
      const outcome = read(payload);
      if (outcome.kind === "pending") return;
      if (!finish()) return;
      if (outcome.kind === "value") resolve(outcome.value);
      else reject(outcome.error);
    });

    appStateSubscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        leftApp = true;
        if (returnTimer) clearTimeout(returnTimer);
      } else if (leftApp) {
        // 回跳事件可能晚于前台事件，留出时间接收凭据，再释放没有回调的授权。
        returnTimer = setTimeout(() => {
          if (finish()) reject(new OAuthFlowError("cancelled"));
        }, 3000);
      }
    });
    timer = setTimeout(() => {
      if (finish()) reject(new OAuthFlowError("cancelled"));
    }, AUTH_TIMEOUT);
    // 拉起失败也走同一处清理，否则旧监听会吞掉下一次登录的回调。
    Promise.resolve().then(start).catch((error: unknown) => {
      if (finish()) reject(error instanceof OAuthFlowError
        ? error : new OAuthFlowError("failed"));
    });
  });
}

// 微信 SDK 重复 registerApp 会返回 false，所以先看原生那边的注册状态
async function ensureWeChat(): Promise<void> {
  if (!WECHAT_APP_ID) throw new OAuthFlowError("not_configured");
  if (ExpoWeChat.isRegistered === true) return;
  try {
    const ok = await ExpoWeChat.registerApp(WECHAT_APP_ID, UNIVERSAL_LINK);
    if (!ok) throw new OAuthFlowError("not_configured");
  } catch (error) {
    throw error instanceof OAuthFlowError
      ? error
      : new OAuthFlowError("not_configured");
  }
}

// 每次登录前都重建 QQ 实例：上一次授权失败会把 Tencent 留在半登录状态，
// 复用同一个实例再拉起就是「点了没反应」，重建是唯一干净的复位方式
async function initQQ(): Promise<void> {
  if (!QQ_APP_ID) throw new OAuthFlowError("not_configured");
  try {
    // 安卓侧这个参数是非空 String，别传 null
    await ExpoQQ.init(QQ_APP_ID, UNIVERSAL_LINK);
  } catch (error) {
    throw error instanceof OAuthFlowError
      ? error
      : new OAuthFlowError("not_configured");
  }
}

async function requestWeChatCode(): Promise<string> {
  await ensureWeChat();
  if (!(await ExpoWeChat.isWXAppInstalled())) {
    throw new OAuthFlowError("not_installed");
  }

  const state = String(Date.now());
  return awaitEvent<AuthResultPayload, string>(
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
    async () => {
      const sent = await ExpoWeChat.sendAuthRequest("snsapi_userinfo", state);
      if (!sent) throw new OAuthFlowError("failed");
    },
  );
}

async function requestQQCredential(): Promise<{
  accessToken: string;
  openId: string;
}> {
  await initQQ();

  return awaitEvent<
    QQLoginEvent,
    { accessToken: string; openId: string }
  >(
    (handler) => ExpoQQ.addListener("onLoginFinished", handler),
    (payload) => {
      // SDK 里这个字段就拼成 userCancalled，别改
      if (payload.userCancalled) {
        return { kind: "error", error: new OAuthFlowError("cancelled") };
      }
      const openId = payload.openId ?? payload.openid;
      if (payload.success && payload.accessToken && openId) {
        return {
          kind: "value",
          value: { accessToken: payload.accessToken, openId },
        };
      }
      // 授权成功却缺字段时把回来的 key 打出来，否则只剩一句「登录失败」没法查
      if (payload.success) {
        console.warn("[oauth] QQ 授权成功但缺少凭据字段:", Object.keys(payload));
      }
      return { kind: "error", error: new OAuthFlowError("failed") };
    },
    async () => {
      // 安卓 login 不 resolve，授权结果仍由事件结算，不等待拉起 Promise。
      const result = await ExpoQQ.login(["get_user_info"]);
      if (result < 0) throw new OAuthFlowError("failed");
    },
  );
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
  console.log(`Starting OAuth login with provider: ${provider}`);
  const { data } = await (provider === "qq"
    ? requestQQLogin()
    : requestWeChatLogin());
  const payload = data?.data;
  if (!payload?.token) throw new OAuthFlowError("failed");
  return { ...payload, token: payload.token };
}
