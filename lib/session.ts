import { api, getDeviceId, resetApiInstances } from "@/api";
import { ArticleCache } from "@/hooks/useArticleCache";
import { messageSocketClient } from "@/lib/message-socket";
import { unregisterPushToken } from "@/lib/push";
import { resetArticleCache } from "@/store/articleStore";
import { clearAuth, useAuthStore } from "@/store/authStore";
import { Image } from "expo-image";
import ImageColors from "react-native-image-colors";

/**
 * 丢掉所有跟账号绑定的缓存。
 *
 * 分三类：
 * - 列表缓存（articleStore / ArticleCache）里带 is_liked / is_favorited / is_followed 这种
 *   「当前用户视角」字段，不清理就会用上一个账号的状态渲染；
 * - 图片内存缓存与背景取色缓存按 URL 存，头像 / 背景换号后还在内存里，先清掉最省心（磁盘缓存不动）；
 * - socket 保持的是上一个人的连接，必须断。
 */
export function purgeSessionCaches(): void {
  resetArticleCache();
  ArticleCache.clear();
  // 只清内存不碰磁盘：磁盘清空会让所有人的头像、封面重新下载
  void Image.clearMemoryCache().catch(() => undefined);
  ImageColors.cache.clear();
  messageSocketClient.disconnect();
}

let bound = false;

/**
 * 让「token 被清掉」这件事在任何入口都触发同一套清理。
 *
 * 退出登录只是其中一条路：401 踢下线走的是 api/client.ts 的 redirectToLogin，
 * 那里同样会 clearAuth，但拿不到 socket / store 的引用（client 被它们反向依赖，直接 import 会成环）。
 * 所以用 authStore 的订阅统一收口，在根布局里调一次即可。
 */
export function bindSessionSideEffects(): void {
  if (bound) return;
  bound = true;

  useAuthStore.subscribe((state, previousState) => {
    if (state.token === previousState.token) return;
    // 换号时 token 一定变，但刷新 token 也会变：只有「人变了」或「没登录了」才清缓存
    const sameUser =
      String(state.user?.id ?? "") === String(previousState.user?.id ?? "");
    if (!state.token || !sameUser) purgeSessionCaches();
  });
}

/**
 * 退出登录。服务端登出只是尽力而为，本地状态一定要清干净。
 *
 * 顺带把上一个账号留下的东西一起清掉，否则换号后还会看到旧账号的消息、点赞态、推送。
 */
export async function signOut(): Promise<void> {
  // 解绑推送要用还没被清掉的 token，先发出去，失败不阻塞登出
  void unregisterPushToken();

  try {
    // Authorization 由 axios 默认头统一注入（Bearer <token>）。
    // 这里千万不能传 authorization 参数——它是 Authorization 头，传 deviceId 会把真 token 覆盖掉，
    // 服务端就认不出这是谁在登出，会话一直留着。
    const deviceId = await getDeviceId();
    await api.userControllerLogout({ deviceId });
  } catch {
    // 服务端登出失败不阻塞本地退出
  }

  // clearAuth 会清 store + SecureStore（含 profile 分片）并删聊天库
  await clearAuth();
  // 重建请求器：单清 store 不够，旧 axios 实例的默认头里可能还挂着上一个人的 Bearer
  resetApiInstances();
  purgeSessionCaches();
}
