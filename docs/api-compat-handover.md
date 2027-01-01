# 前端对接交接单（openapi 第五版）

> 对应仓库根目录 `openapi.json`。第五版后端补齐了最后 7 个 `requestBody`、统一了 `page`/`limit` 类型、给排序加了枚举、删掉了重复的 `device-id` header。
> **`scripts/patch-openapi.mjs` 已删除**，`npm run openapi` 现在直接用后端原始 `openapi.json` 生成；`npx tsc --noEmit` 0 错误。
> **2026-11-30 追加**：生成参数开了 `useSingleRequestParameter=true`，所有生成方法改成**单个对象入参**（见第零节）。
> **2026-12-01 追加**：后端又导出一份 spec，主要补齐 32 个接口的 query 参数；`api/generated` 已重新生成，`tsc` 0 错误。见「零之前」。
> 本文分三块：**① 本轮补齐了什么**、**② 还缺什么（要后端补）**、**③ spec 自身的结构问题**。

---

## 零之前、12-01 版 spec 修订

| 变更 | 前端处理 |
| --- | --- |
| 32 个接口补齐 query 参数（列表筛选 / 排序 / 分页 / keyword / type / status），没有新增或删除接口 | 生成产物已更新，native `tsc` 0 错误；App 侧暂未使用这些新参数，无调用点改动 |
| `GET /user/oauth/{qq,wechat,github}/web/callback` 补上 `code` / `state` / `error` query 参数 | 这三个是「[已删除] 重定向模式」的遗留 GET，native 仍走 `POST .../web/callback`，未改链路 |
| `POST /user/register` 一度又出现必填小写 `device-id` header，导致 `DefaultApiUserControllerRegisterUserRequest.deviceId` 变必填 | **后端已撤回**，当前 spec 只留可选的 `Device-Id`；设备号仍由 `api/client.ts` 的 `buildDefaultHeaders` 统一带 |

> 这一版**没有改动任何 OAuth 相关 schema**（`dto.OAuthURLDto` 仍只有 `url` + `state`，
> 没有 `redirect_uri` / App 深链字段），所以二.4 的两个真机前提仍然存在。
> web 侧同一份 spec 已重新生成，补丁表清掉 81 个过时定义、21 处枚举取值按新 spec 对齐，
> 详见 `picart_next/docs/api-compat.md` 第七节。

---

## 零、第五版这次改了什么（2026-11-30）

| 变更 | 前端处理 |
| --- | --- |
| 7 个接口补上 `requestBody`（短信登录 / 发码 / 邮箱验证码 / 改密 / 重置密码 / 点赞 / 分享） | `api/compat.ts` 从「把 body 塞进 `options.data`」改成生成方法的正常 body 参数；生成方法第一个参数变成必填 body，旧写法会触发 `assertParamExists` 直接报错 |
| `page` / `limit` 统一成 `integer` | 搜索标签 / 用户、评论回复、用户评论、标签列表、私聊分页全部去掉 `String(...)` |
| `GET /search/tags` 参数顺序变了：新增 `name` / `sortBy` / `sortOrder`，`page` / `limit` 挪到第 5、6 位 | `app/search/index.tsx`、`components/publish/TopicPickerSheet.tsx` 按新位置补 `undefined` 占位 |
| 排序字段补了 enum | `GET /comment/article/{id}` 的 `latest` / `hot` / `oldest` **后端确认认这三个值**（上一版是我方猜的）；`sortByParam` 返回类型换成生成的 `CommentControllerFindAllSortByEnum` |
| 4 个接口新增必填 body：`整会话已读` / `单条已读` / `拉黑用户` / `申请注销` | 分别传 `{action:"read", message_ids: unreadIds}`、`{}`、`{}`、`{}`（DTO 字段全可选） |
| `/user/register` 只留 `Device-Id`（可选），小写 `device-id` 删掉 | 生成前补丁脚本整个删掉，`package.json` 的 `openapi` 改回直接读 `openapi.json` |
| `GET /article/hot-search` 补了 `limit` | `app/search/index.tsx` 去掉本地 `slice`，直接传 `HOT_LIMIT` |
| **前端生成器开启 `useSingleRequestParameter=true`** | 93 处调用点 / 46 个文件从扁平位置参数改成单对象入参，详见下节 |

### 单对象入参（与后端 spec 无关，纯前端生成器风格）

`package.json` 的 `openapi` 命令加了 `--additional-properties=useSingleRequestParameter=true`，签名从
`method(a, b, c, options?)` 变成 `method(requestParameters, options?)`：

```ts
// 之前
api.searchControllerSearchArticles(keyword, categoryId, sort, page, PAGE_SIZE);
// 现在
api.searchControllerSearchArticles({
  keyword,
  categoryId,
  sortBy: sort,
  page,
  limit: PAGE_SIZE,
});
```

要点：

- 对象字段是**扁平的**（`id` / `page` / `limit` / `dtoXxxRequest` 平铺），不是 web 侧 hey-api 的
  `{ path, query, body }` 分组；字段名以 `DefaultApiXxxRequest` 接口为准。
- `options` 从「最后一个位置参数」变成**第二参数**，本次没有调用点传 options，所以没有第二参数。
- 字段顺序与旧位置参数顺序完全一致（322 个方法逐个比对过），所以改造是按序号机械映射的，
  中间那些 `undefined` 占位直接消失。
- 全部参数都可选的方法生成 `requestParameters = {}`，因此 `api.categoryControllerFindAll()`
  这种零参调用仍然合法，不用补 `{}`。
- 有必填字段的方法不写对象会直接编译报错，`assertParamExists` 的运行时兜底也还在。
- `api/client.ts` 的 axios 默认 header / token / refresh / 401 重定向逻辑一行没动；refresh 那一处
  调用保留了原来的 `deviceName: deviceId`（旧写法第 4 个位置参数就是它，会带 `Device-Name` header），
  不是这次新加的。

`api/compat.ts` 的 7 个薄封装同步改成对象入参。**保留理由变了**：以前是为了藏掉中间四个
header 占位参数，现在纯粹是集中放默认值（点赞的 `reaction_type`、分享的 `channel`）和收敛调用点。

---

## 一、本轮补齐了什么（上一版所有降级都恢复了）

| 能力 | 接口 / 字段 | 前端位置 |
| --- | --- | --- |
| 评论内嵌文章 | `DtoCommentDto.article`（`DtoCommentArticleBriefDto`） | `components/profile/CommentCard.tsx`、`app/comment/[id].tsx` |
| 回复显示「@被回复人」 | `DtoCommentDto.parent`（`DtoCommentParentBriefDto.author`） | `components/comment/CommentReplyItem.tsx`、`CommentDetailReplyItem.tsx` |
| 个人主页装扮 | `DtoUserProfileDto.equipped_decorations` / `is_followed` | `app/(tabs)/profile.tsx`、`app/user/[id].tsx` |
| 关注 / 粉丝列表按钮初始态 | `DtoUserDto.is_followed` | `app/follows/[id].tsx`、`components/profile/followedCard.tsx` |
| 首页装扮活动卡片 | `DtoDecorationActivityDto.article` / `decoration` | `components/home/Activity.tsx` |
| 装饰页「已拥有 / 装备中 / 未解锁」 | `DtoDecorationDto.is_owned` / `is_using` / `required_likes` / `required_comments` | `app/settings/decoration.tsx`、`components/decoration/DecorationCard.tsx` |
| 评论区排序 | `GET /comment/article/{id}` 的 `sort_by` | `components/comment/ArticleCommentList.tsx` |
| 通行证 ID 展示 | `DtoUserProfileDto.nick_id_str`（uuid 主键不再对外露） | `app/(tabs)/profile.tsx`、`app/user/[id].tsx` |
| 分类级别「全部已读」 | `POST /message/read-all` 的 `type` | `components/message/MessageCategoryList.tsx` |
| 注册直接拿到登录态 | `POST /user/register` 响应即登录结果（`token` / `refresh_token` / `certification`），header 也不再必填 | `app/auth/index.tsx`（`finishAuth`） |
| 登录响应带认证信息 | `DtoLoginResultDto.certification` | 同上 |

> 上一版已恢复的（话题 / 圈子 / 搜索排序、服务端搜索、浏览历史顺序、消息分类、私聊翻页、通知与隐私开关读写、注册邀请码）保持不变。

顺带清掉的临时手段：

- **`types/compat.ts` 已删除**：`UserProfileView` / `UserView` / `CommentView` / `ActivityView` / `RegisterResultView` 等占位类型全部换成生成的 `DtoUserProfileDto`、`DtoUserDto`、`DtoCommentDto`、`DtoDecorationActivityDto`、`DtoLoginResultDto`，13 个引用文件改完。
- `void 参数` 占位清零：`sortByParam(...)`、`messageControllerMarkAllAsRead(type)` 都真的传了；热词接口仍没有 `limit`，改成本地 `slice(0, HOT_LIMIT)`（见二.2）。
- `/user/register` 的 header 问题第五版已由后端修好（见第零节），生成前补丁脚本删除，`openapi.json` 不再需要任何前端加工。
- 装饰页映射层只填本体字段的写法改掉了，`is_owned` 是 `*bool`，所以按「有值就用、没值当没有归属语境」处理。
- `api/compat.ts` 保留 7 个函数，但**不再是 spec 补丁**：`sendVerificationCode`、`changePassword`、`resetPassword`、`sendSmsCode`、`smsLogin` 只是把 body 包成 `{ dtoXxxRequest: body }` 传给生成方法；`reactArticle`（点赞表情）、`shareArticle`（分享计数）保留是为了集中放默认参数，不用散在 5 个 UI 组件里。
- API 字段相关的 `as unknown as` 断言全部去掉；剩下的 2 处是 socket payload / 上传 Blob 的运行时桥接，与 spec 无关。

**浏览历史不需要额外主键**：一条记录对应一篇文章，看多次记在 `view_count` 里，所以 `article_id` 就是唯一键，单条删除 `DELETE /article/browse/{article_id}` / 批量删除 `POST /article/browse/batch-delete` 都按它来。前端已按这个模型去重。历史页目前只有「清空」，没有做单条删除 UI。

---

## 二、还缺什么（按影响排序）

### 1. ~~7 个接口没有 requestBody~~（第五版已补齐）

7 个接口的 `requestBody` 全都有了，生成方法的第一个参数就是 body。旧版 `options.data` 写法会触发 `assertParamExists` 报错，前端已全部改掉（见第零节）。
发码 / 短信登录入口：`app/auth/index.tsx` 的「短信登录」已写好，但用 `SMS_LOGIN_ENABLED = false` 关着，后端开通后翻成 `true` 即可。

### 2. ~~热词接口没有 `limit`~~（第五版已补）

`GET /article/hot-search` 现在有 `limit`，`app/search/index.tsx` 已去掉本地 `slice(0, HOT_LIMIT)`，直接传 `HOT_LIMIT`。

### 3. `/config/public` 仍是分组结构

`{ site: {...}, upload: {...} }`。前端在 `store/configStore.ts` 摊平一层，能用；如果以后要改扁平，提前说一声，两边一起改。

### 4. native 第三方登录已改走 App 端接口（需要 appid）

`lib/oauth.ts` 现在接的是 App 端两个接口：

- 微信：原生 SDK 拿 `code` → `POST /user/oauth/wechat/app/login`（`dto.OAuthCodeRequest`）
- QQ：原生 SDK 拿 `access_token` + `open_id` → `POST /user/oauth/qq/app/login`（`dto.QqAppLoginRequest`）

之前的 web 那套（`/web/url` + `expo-web-browser` + `/web/callback`）已废弃：微信 `web/url`
是扫码登录，手机浏览器里还得找另一台设备扫，等于不可用。

需要后端确认的三件事：

1. **`dto.QqAppLoginRequest.payload` 到底要什么**。spec 里是可选 string，example 写
   `callback-payload-json`。native 目前**不传**这个字段，只交 `access_token` + `open_id`。
   如果后端要靠 `payload` 校验回调来源，请说明格式（QQ SDK 的 `onLoginFinished` 只回
   `openId` / `accessToken` / `expirationDate`，没有原始回调 JSON）。
2. **微信 appid 必须和开放平台「移动应用」一致**，不能复用公众号/网站应用的 appid，
   否则 SDK 授权拿到的 `code` 后端换不出 `openid`。
3. **QQ access_token 的有效期**。SDK 给的 token 大约 90 天，如果后端拿它去查
   `get_user_info` 时已过期，接口应该回一个可识别的错误码，客户端好提示重新登录。

### 5. 第三方 SDK 的原生配置

appid / 通用链接走环境变量，`app.config.js` 和 `lib/oauth.ts` 读同一份：

| 变量 | 说明 |
| --- | --- |
| `EXPO_PUBLIC_WECHAT_APP_ID` | 微信开放平台移动应用 appid，形如 `wx1234567890ab` |
| `EXPO_PUBLIC_QQ_APP_ID` | QQ 互联移动应用 appid，纯数字 |
| `EXPO_PUBLIC_OAUTH_UNIVERSAL_LINK` | iOS 通用链接，形如 `https://xxx.com/app/` |

缺值时 `loginWithOAuth` 抛 `not_configured`，界面提示「第三方登录暂未配置」，
不会因为空 appid 调 SDK 而崩。改动这三个值之后必须重跑 `npx expo prebuild`，
清单里的 scheme / activity 才会跟着变。

---

## 三、spec 自身的结构问题（请后端修）

> 25 个重复 `operationId` 已修好（`operationId` 334 个、零重复），`package.json` 的 `--skip-validate-spec` 已经去掉，客户端现在按正常校验生成。

### 1. ~~`/user/register` 的小写 `device-id` header 必填~~（第五版已修）

后端已删掉小写那条，只留 `Device-Id`（可选）。前端 `scripts/patch-openapi.mjs` 和 `.openapi.patched.json` 一并删除，`npm run openapi` 直接读原始 `openapi.json`。设备号仍由 `api/client.ts` 的 `buildDefaultHeaders` 统一带。

### 2. 列表包装字段名不统一

- 分页接口：`{ list, meta }`（`article` / `comment` / `user` / `message` / `tag` / `decoration/activities`）
- 会话列表 `DtoConversationListDto`：`{ data, meta }`
- 私聊历史 `DtoPrivateHistoryDto`：`{ data, meta }`

前端只能按接口分别取值。建议统一成 `list`。

### 3. ~~`page` / `limit` 类型不统一~~（第五版已统一）

全部接口都是 `integer`，前端已去掉所有 `String(page)` / `String(limit)`。

### 4. 排序枚举补了一部分，还剩两个没确认

- **已确认**：`GET /comment/article/{id}` 的 `sort_by` 现在有 enum：`latest` / `hot` / `oldest`，和前端此前猜的三个值完全一致；`GET /search/tags`、`GET /tag` 的 `sort_by` 也补了 `sort` / `hot` / `latest` / `articleCount` / `followCount`。
- `GET /article` 的 `sort`：仍只写 `example(latest)`，前端传 `latest` / `popular`（话题页、圈子页）。**`popular` 后端认不认请确认**，不认的话是静默回退默认排序。
- `GET /search` 的 `sort_by`：仍只写 `example(relevance)`，前端传 `relevance` / `latest` / `views` / `likes`。
- `GET /collection` 的 `sort` 同理。

评论排序这条已经闭环，剩下的几个给 enum 就行。

### 5. socket 事件仍然没有定义

`lib/message-socket.ts` 的类型是按 REST 字段推断的，spec 里查不到 socket 事件。目前依赖这些 key：

- 消息对象：`message_kind`、`is_read`、`is_recalled`、`recalled_at`、`recall_reason`、`sender_id`、`receiver_id`、`created_at`、`conversation_id`
- 会话推送：`counterpart_id`、`latest_message`、`unread_count`、`last_message_at`
- 分页 meta：`has_more`、`next_cursor`

如果服务端下发的是 camelCase，聊天页会解析不出内容。**请给一份 socket 事件定义，或明确回复「与 REST 一致」。**

### 6. 登录类响应都是内联 `allOf`，生成出来的类型名不可读

`/user/login`、`/user/register`、`/auth/sms/login`、三个 OAuth 回调的 200 都是同一个内联结构（`dto.ResponseBody` + `data: dto.LoginResultDto`）。生成器给每个操作各起一个名字，于是「注册拿到的登录态」类型叫 `QqOAuthControllerWebCallback200Response` —— 内容没错，但看类型名完全猜不到这是什么。

- 建议：在 `components/responses` 里抽一个具名响应（如 `LoginResultResponse`），八个接口统一 `$ref` 过去。这样生成出来是 `LoginResultResponse`，前端 `res.data.data` 的类型一眼能对上。

### 7. `GET /banners/active` 的 `data` 被声明成单个对象，实际是数组

spec 里 `data` 是 `$ref: dto.BannerDto`，但 example 写的是 `{ list, total }`，线上实际回 `data: []`（数组）。
首页 `HomeBanner` 已按数组取值，用一处断言收口（`components/home/HomeBanner.tsx`）。
建议把 `data` 改成 `array<dto.BannerDto>`，前端就能去掉断言。

---

## 四、前端兼容层位置（就剩这些）

| 位置 | 现在还留着什么 | 收尾动作 |
| --- | --- | --- |
| ~~`types/compat.ts`~~ | **已删除**，六个占位类型全部由生成的 `Dto*` 接替 | — |
| `api/compat.ts` | 7 个「带默认入参的薄封装」，已改成单对象入参，不再是 spec 补丁 | 保持即可；放默认值用，header 占位参数已不存在 |
| ~~`scripts/patch-openapi.mjs`~~ | **已删除**，`openapi.json` 不再需要前端加工 | — |
| ~~`app/search/index.tsx`~~ | 本地截热词已删除，第五版直接传 `limit` | — |
| `app/settings/decoration.tsx` | DTO → 卡片模型的映射（已填 `is_owned` / `is_using` / 门槛） | 保持即可，`*bool` 的「没值 = 没有归属语境」语义已按注释处理 |

`void 参数` 占位已经清零，不再需要单独追踪。

---

## 五、建议补齐顺序

> 第五版已做掉：7 个 `requestBody`、评论 / 标签排序 enum、`page`/`limit` 类型、`device-id` header。下面是剩下的。

1. **socket 事件定义**（聊天页全靠推断的字段名，camelCase 一改就白屏式失效）
2. **`GET /article` 的 `sort` 取值**（前端传 `popular`，后端认不认没确认）
3. **列表包装字段统一成 `list`**（会话 / 私聊历史还是 `data`）
4. ~~`GET /article/hot-search` 的 `limit`~~（第五版已补）
5. **`GET /config/public` 扁平化、登录类响应抽具名 response**（都不急）

---

## 六、i18n（message 改回 key）已接完，两件事想请后端定

**已接**：按 `27-i18n文案对照表.md`（337 key）生成 `locales/api/en.json` + `locales/api/zh.json`，**只取 en / zh-CN 两列**，繁中 / 日 / 韩没有进包（以后要的话改脚本里的取值下标重跑即可，代码不用动）。

- 生成器：`python scripts/gen-api-i18n.py`，默认读 `docs/i18n-source.md`，也可传表路径；产物 `locales/api/*.json` 不要手改。
- 查表入口：`lib/apiMessage.ts` 的 `translateApiMessage(raw, values?)`。查不到 key 就原样返回，所以老接口回的纯中文也不会变成空白。
- 已经接上的位置（7 处，都是原来直接把服务端原文弹给用户的）：登录 / 注册 / 找回密码（`app/auth/index.tsx`）、改密码（`account-password.tsx`）、实名认证（`account-verify.tsx`）、举报（`hooks/useReport.tsx`）、发布与上传（`app/publish/index.tsx` → `lib/uploadImage.ts` 的 `getServerErrorMessage`）。
- 后端 key 挂在 `api.*` 下，和界面自己的 `auth.login`、`auth.smsLogin` 这类文案不撞名（这边是 `api.auth.login_success`）。

**请后端定两件事：**

1. **带占位符的 38 个 key 拿不到实参**
   `message` 只有 key，没有值。比如 `category.name_exists` 回来的是「分类名已存在：%s」，前端不知道 `%s` 是什么，只能把占位符抹掉，显示成「分类名已存在」。
   建议二选一：① 响应里加 `message_args: []`，前端按顺序填；② 这类 key 明确告知前端「不要展示，自己攒文案」（现在已经是这么兜的，但得知道哪些属于这类）。
   影响最明显的是 `upload.file_too_large`（%fMB / %dMB）——现在前端不走这个 key，用自己拿到的 size 和 limit 拼文案。

2. **337 条打进包里，新 key 在旧版本上是裸 key**
   现在语言包是编译期打包的。后端加新 key 后，没升级的 App 会把 `user.some_new_thing` 原样显示出来。
   建议加一个 `GET /i18n/{lang}` 返回整份 key→文案（带 ETag），前端启动时拉一次覆盖本地包，本地包只做离线兜底。或者至少约定：**新增 key 只用于日志 / 管理端这类 App 不会展示的地方**。
