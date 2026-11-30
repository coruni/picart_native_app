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

// 这里现在只是「给生成的请求补默认入参」的薄封装，不再是 spec 补丁。
// requestBody 补齐后生成方法的第一个参数就是 body；带路径参数的接口 body 排在
// 四个 header 占位后面。别再把 body 塞进 options.data，那会发不出去。

export function sendVerificationCode(body: DtoEmailCodeRequest) {
  return api.userControllerSendVerificationCode({ dtoEmailCodeRequest: body });
}

export function changePassword(body: DtoChangePasswordRequest) {
  return api.userControllerChangePassword({ dtoChangePasswordRequest: body });
}

export function resetPassword(body: DtoResetPasswordRequest) {
  return api.userControllerResetPassword({ dtoResetPasswordRequest: body });
}

/** 发送短信验证码（scene 传 login） */
export function sendSmsCode(body: DtoSmsCodeRequest) {
  return api.authControllerSendSmsCode({ dtoSmsCodeRequest: body });
}

/** 手机验证码登录，返回体与账号密码登录一致 */
export function smsLogin(body: DtoSmsLoginRequest) {
  return api.authControllerSmsLogin({ dtoSmsLoginRequest: body });
}

/** 点赞 / 表态。不传 reactionType 时按普通点赞 */
export function reactArticle(
  id: string,
  reactionType: DtoArticleReactionRequestReactionTypeEnum = "like",
) {
  return api.articleControllerLike({
    id: String(id),
    dtoArticleReactionRequest: { reaction_type: reactionType },
  });
}

/** 分享计数，channel 缺省按外链分享 */
export function shareArticle(
  id: string,
  channel: DtoArticleShareRequestChannelEnum = "link",
) {
  return api.articleControllerShare({ id: String(id), dtoArticleShareRequest: { channel } });
}
