import api from "./client";
import type {
  DtoArticleReactionRequestReactionTypeEnum,
  DtoArticleShareRequestChannelEnum,
  DtoChangePasswordRequest,
  DtoEmailCodeRequest,
  DtoResetPasswordRequest,
  DtoSmsCodeRequest,
  DtoSmsLoginRequest,
} from "./generated";

// 这几个接口后端 openapi 还没写 requestBody（DTO 本身已经在 components 里），
// 生成方法压根没有 body 参数，第一个参数是 Authorization。
// 所以 body 只能塞进最后一个 options —— 生成器会把它展开进 axios 配置，才会真的发出去。
// 别改回「当成第一个参数传」：那会把 body 序列化成 Authorization header。
// 等 spec 补全后删掉本文件、直接调 api。对应 docs/backend-api-gaps.md 第 2 条。

export function sendVerificationCode(body: DtoEmailCodeRequest) {
  return api.userControllerSendVerificationCode(
    undefined,
    undefined,
    undefined,
    undefined,
    { data: body },
  );
}

export function changePassword(body: DtoChangePasswordRequest) {
  return api.userControllerChangePassword(
    undefined,
    undefined,
    undefined,
    undefined,
    { data: body },
  );
}

export function resetPassword(body: DtoResetPasswordRequest) {
  return api.userControllerResetPassword(
    undefined,
    undefined,
    undefined,
    undefined,
    { data: body },
  );
}

/** 发送短信验证码（scene 传 login） */
export function sendSmsCode(body: DtoSmsCodeRequest) {
  return api.authControllerSendSmsCode(
    undefined,
    undefined,
    undefined,
    undefined,
    { data: body },
  );
}

/** 手机验证码登录，返回体与账号密码登录一致 */
export function smsLogin(body: DtoSmsLoginRequest) {
  return api.authControllerSmsLogin(
    undefined,
    undefined,
    undefined,
    undefined,
    { data: body },
  );
}

/** 点赞 / 表态。不传 reactionType 时按普通点赞 */
export function reactArticle(
  id: string,
  reactionType: DtoArticleReactionRequestReactionTypeEnum = "like",
) {
  return api.articleControllerLike(
    String(id),
    undefined,
    undefined,
    undefined,
    undefined,
    { data: { reaction_type: reactionType } },
  );
}

/** 分享计数，channel 缺省按外链分享 */
export function shareArticle(
  id: string,
  channel: DtoArticleShareRequestChannelEnum = "link",
) {
  return api.articleControllerShare(
    String(id),
    undefined,
    undefined,
    undefined,
    undefined,
    { data: { channel } },
  );
}
