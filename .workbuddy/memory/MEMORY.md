# picart_native_app 项目长期约定

## UI

- 输入框一律带 `cursorColor` + `selectionColor`（`colors.primary`）；Android 只认前者，iOS 靠后者；`editable={false}` 的假输入框不用。
- 主色只有 `Colors.primary`（#6680ff）；空态 / 次要文字用 `theme.secondary`，`theme.muted` 是表面色不能当文字色。
- 富文本工具栏与功能面板 / 色板 / 表情同底色 `theme.card`；面板内胶囊（`PanelChip`）用 `theme.muted`；面板之间只用 `theme.border` hairline。
- 成功不弹 toast；失败 / 校验不过 / 功能不可用才弹。后端给文案时走 `getApiErrorMessage(error, 兜底)`；**断网（无 response）由 `api/client.ts` 拦截器统一调 `notifyNetworkError()` 弹一条**（6s 冷却 + 提示在屏期间其它文案让位），页面别再各自弹。
- 用户 ID 一律 `nick_id_str`（不用 `id` / `nick_id`），空值 `|| "--"`。设置类页面不挂 section footer、每行不配 hint；后果类文案只在真正执行操作的那页写一次。
- 轻提示统一 `constants/theme.ts` 的 `TipBubble`（`rgba(0,0,0,0.72)` + 白字，圆角 8、横 18 / 纵 8、字号 14）。
- 注释一句口语只写「为什么」，不要装饰线；`eslint-disable` / `@ts-*` / 注释掉的旧代码原样保留。

## 上架合规（国内商店）

- 协议正文在 `locales/legal/`（中英），服务端 config 有值优先；改正文必须递增 `locales/legal/index.ts` 的 `LEGAL_VERSION`。`LEGAL_OPERATOR` 主体名 / 邮箱是占位符。
- 同意前不初始化任何东西：`app/_layout.tsx` 只挂 `PrivacyConsentGate`，网络 / 推送 / socket / 设备号在 `ConsentedApp`。
- 权限改动同步三处：`AndroidManifest.xml`、`app.json`（`blockedPermissions`、image-picker `microphonePermission: false`）、隐私政策第二节 + `docs/store-compliance.md`。没录音 / 录像不留 `RECORD_AUDIO`；`launchCameraAsync` 必须有 `CAMERA`。
- 正式包访问 http：`app.config.js` 的 `expo-build-properties` → `android.usesCleartextTraffic` + iOS `NSAllowsArbitraryLoads`；**iOS 别再叠 `NSAllowsArbitraryLoadsInWebContent` / `ForMedia`**（会让主键在 iOS 10+ 失效）。`android/`、`ios/` 是 prebuild 产物（已 gitignore），切全 https 后删掉这两处。

## 后端 message 是 i18n key

- 响应 `message` 是 key（`auth.need_login`），不能直接弹，一律过 `lib/apiMessage.ts` 的 `translateApiMessage()`。
- 只做中英；`locales/api/*.json` 由 `python scripts/gen-api-i18n.py` 从 `docs/i18n-source.md` 生成，别手改。`t()` 命名空间写错不报错（原样显示键名），改完跑 `python scripts/check-i18n-keys.py`。

## openapi 生成客户端 / 缺字段

- 签名 `method(requestParameters, options?)`：单个扁平字段对象（`{ id, page, limit, dtoXxxRequest }`），字段看 `DefaultApiXxxRequest`；全可选可零参；`options` 是第二参数。header 由 `buildDefaultHeaders` 注入，调用点别传 `deviceId` / `authorization`（refresh 例外）；body 就是对象里的 `dtoXxxRequest`。
- 不删功能：缺字段用 `types/compat.ts` 的 `生成Dto & {...}` 占位（删过一次，需要就重建），spec 漏 requestBody 在 `api/compat.ts` 补；清单记 `docs/api-compat-handover.md`。缺查询参数就降级（拉全量本地过滤 / 只拉第一页），后端补了要真传值（`void 参数` 算未完成）。
- 占位类型别手写对象形状（属性会推成 `{}`），用 `Partial<DtoXxx>`；别 `Omit<交叉, K>`，用 `A & { k?: T }`；临时探针写 `.ts`。
- 搜索接口别混：`GET /search` 回 `DtoSearchArticleItemDto`（无 `author` / `images`）；搜索页帖子 tab 用 `GET /article/search`（回完整 `DtoArticleDto`）。spec 错误：`GET /banners/active` 的 `data` 写成单个 `dto.BannerDto`，实际回数组。

## 图片 / 视频

- 取图统一 `lib/image.ts` 的 `getImageUrl(source, size)`：列表 `small`（`thumbnail` 同义），详情 `large`，点「查看原图」用 `original`（对应新 DTO 的 `origin`）；头像 / 背景一律 `large`。兼容平铺 `origin/large/medium/small`、旧 `url/original/thumbnails` 和字符串，本地 URI 不变。不要把响应图片对象直接传 `uri` 或提交给字符串请求字段。
- **图片字段是新 DTO 对象，不能当布尔判**：没有图时后端照样下发 `{ origin: "", large: "", medium: "", small: "" }`（不是 null/undefined），`if (data.cover)` 恒真 → 画出一块空图和占位图。判断有无图一律 `hasImage(source)`。
- **原图只认 `origin`**：`getImageUrl(_, "original")` 不回退到 large/medium/small，否则发布页回填会把压缩图当原图重新提交，越编辑越糊。
- **缩略图档位逐级兜底**：`SIZE_FALLBACKS` 里 small→medium→large、medium→small→large、large→medium→small，走完全部档位仍为空才用 `origin`。所以四档里只要任意一档有地址就有图，不会因为 small 缺失显示空图。
- **封面不拿首图顶替**：图集卡（`ArticleCard`）按 `images.length` 铺 1/2/3 图；`getCoverUrl(cover, images)` 只给「封面缺失就整块不显示」的场景（活动卡、合集行、内联卡片）用。
- **正文 WebView（`ArticleHtmlWebView`）靠上报高度、外层 RN ScrollView 负责滚动**：文档里绝不能出现自带滚动的元素——任一轴 `overflow: auto/scroll` 会把另一轴从 `visible` 变 `auto`，元素就成了独立滚动容器，`scrollHeight` 不再包含它，内容被裁。测量一律量 `#article-body` 的 `getBoundingClientRect().height`，别用 `body.scrollHeight`；外层容器用 `minHeight`，不写 `overflow: hidden`，WebView 显式 `height`、不写 `flex: 1`。

- 相册选图 `quality` 必须 `1`（< 1 时安卓重压，GIF 只剩首帧）；压缩走 `prepareContentImage`（跳过 GIF）；抽帧逐帧串行（并发 OOM / SIGSEGV）。
- 头像 / 背景必须 `uploadAvatarImage()`（`POST /upload/avatar`，只有它过图片审核）；正文 / 封面 / 视频 / 评论图用 `uploadSingleImage()`。sheet 内 `VideoView` 必须 `surfaceType="textureView"`，否则盖住圆角。
- 预览播放用 `react-native-video` 的 `paused`，不要 expo-video 的 `player.play()`（play 后 0.1~0.4s 被原生 pause）。抽帧仍用 `generateThumbnailsAsync`，但**先抽帧、后挂播放器**；抽帧期间挂一个与预览区等大的隐藏 `VideoView`（缩 1x1 抽不动），抽完立刻卸载，否则吃点击。
- 抽帧 effect 依赖里不要放播放器 status（cleanup 打断 → 只剩一两帧）；抽帧 / 抓帧都包 `withTimeout`（1.5~2s），抓帧超时回退到最接近的已抽帧。TextureView 不吃父层 `overflow:hidden`，圆角用 SVG `evenodd` 遮罩（`buildCornerMaskPath`），遮罩放 `stage` 外面。
- media3 只能对齐 expo-video 预编译 AAR，`android/build.gradle` 的 `@media3-pin` 钉 1.9.0，降级抛 `AbstractMethodError`；`react-native-video` ≥ 6.19.3。

## 富文本编辑器（react-native-enriched-html，patch-package）

- `Color.parseColor` 不认 `rgb()` / `rgba()`：原生 `InlineStyles.parseCssColor` 自己解（色板 `constants/editorTextStyles.ts`），解析失败当「清除」→ 选色不生效。单验：`android/gradlew :react-native-enriched-html:compileDebugKotlin`（约 3.5 分钟）。
- 工具栏浮层（表情 / sheet / 功能面板）都要计入 `onOverlayChange`，否则键盘一收把面板 state 一起卸载；面板 ScrollView 要 `keyboardShouldPersistTaps="handled"`。收起键盘后唤回走 `resumeKeyboard()`（`setFocusTo("current")` + `editor.focus()` + `setSelection(end,end)`），只 `focus()` 在 iOS 无效。
- 生成补丁见 `.workbuddy/memory/2026-11-13.md`（Windows 先 `mv` 掉包的 `android/build` 再 `npx patch-package`）。
- 编辑器存不下富块：`EnrichedParser.fromHtml` 会丢自定义属性（如 `data-articles`），元数据只能存 React 侧、正文放普通链接，发布时用 `upgradeInlinePosts` 升级成卡片块；阅读端样式在 `ArticleHtmlWebView.buildStyleBlock`。

## 发布页话题（= 标签）

- `PublishTopic` 就是 `DtoTagDto`；手输话题没有 id，只存 `{ name }`：发布时 `tag_ids` 传已选 id、`tag_names` 传手输名字，**两个可同时传**（spec 的「二选一」不准）。判重 / 删除用 `isSameTopic()`，列表 key 用 `getTopicKey()`。

## BottomSheet

- 打开前先 `KeyboardController.dismiss()`。带搜索 / 内容会变的 sheet 不要 `enableDynamicSizing`，用 `useMemo` 固定 `snapPoints`，标题 / 搜索框 / 已选 chip 放滚动区外（参考 `SectionPickerSheet`、`TopicPickerSheet`），换数据后 `scrollTo({ y: 0, animated: false })`。
- 键盘避让（实测）：`extend` 在安卓 edge-to-edge 下不抬面板；要 `keyboardBehavior="interactive"` + `keyboardBlurBehavior="restore"` + `android_keyboardInputMode="adjustResize"` + `topInset={insets.top}`。高度用 `useWindowDimensions().height * 0.55`（`useMemo` 固定）。

## 图片查看器长按保存

- 库没有 onLongPress：`renderItem` 里套 `GestureDetector` + `Gesture.LongPress()`（`.runOnJS(true)`）；useMemo 里捕获的回调不能碰 ref，长按只 setState，`present()` 放 effect。
- `expo-media-library` 带回 `WRITE_EXTERNAL_STORAGE(maxSdkVersion=32)`，按「仅 ≤Android 12、仅存图片」保留；插件配 `granularPermissions: ["photo","video"]`；保存成功不 toast，行文案切「已保存到相册」再自动关。SDK 56 起 `saveToLibraryAsync` / `createAssetAsync` / `getAssetsAsync` 废弃：写用 `MediaLibrary.Asset.create(uri)`，查用 `Query`，建相册用 `Album.create`。

## 状态栏

- 页面级只能用声明式 `<StatusBar>`（命令式不进 `_propsStack`，会被覆盖 → 切 tab 偶发不生效）：`useIsFocused()` + `{isFocused ? <StatusBar style="light" /> : null}`，失焦必须卸载；亮色图标场景：我的 / 圈子 / 话题 / 用户页（用户页用 `<RNStatusBar barStyle="light-content" translucent />`）。
- `app/_layout.tsx` 全局 `<StatusBar style={isDark ? "light" : "dark"} animated />` 是栈底兜底，别删。

## 登录 / 登出 / 换号

- 注册接口直接回 `token` + `refresh_token`，别再补登录；两条路径都走 `app/auth/index.tsx` 的 `finishAuth()`（`setAuth` 后异步补拉 `GET /user/profile`，失败静默）。
- 退出只走 `lib/session.ts` 的 `signOut()`：解绑推送 → 服务端登出 → `clearAuth` → `resetApiInstances` → `purgeSessionCaches`。**`userControllerLogout` 绝不能传 `authorization`**（那是 Authorization 头，塞 deviceId 会盖掉 `Bearer <token>`，会话不注销），只传 `{ deviceId }`。
- **旧 token 残留的根源**：`createAxios({ headers })` 把 Authorization 放在 `defaults.headers` 顶层，后续赋值写 `common`，axios 合并时顶层优先 → 只删 common 清不掉。`updateAxiosAuthorization` 两处都管；`resetApiInstances` 直接重建实例（别置空变量，否则上传走 `getAxiosInstance()` 会抛未初始化），并重置 `refreshTokenPromise` / `authRedirectInFlight`。
- `setProfile` 校验 `profile.id` 与 `user.id`，不一致丢弃；写盘走 `enqueueStorage()` 串行队列 + `authMutationVersion`；`setToken` 也要判 `isLoggedIn`（刷新可能晚于登出）。
- `purgeSessionCaches()`（authStore 订阅触发，401 也走这条）：`resetArticleCache()`（带 generation）/ `ArticleCache.clear()` / `Image.clearMemoryCache()` / `ImageColors.cache.clear()` / socket 断开。
- 「我的」页：`localBackground` 存 `{ ownerId, uri }` 按账号过滤；`TabView` 按 `profileOwnerId` 换 key 重挂；收藏 / 历史 / 话题 tab 的 fetch 依赖 `currentUserId`（少这个依赖就永远显示上一个人的列表）。首页 Feed、圈子、话题列表也按 `user?.id` 变化清空重拉。
- 聊天库按 viewerId 分文件，`clearChatCache(viewerId)` 连没打开过的库一起删。

## 第三方登录

- App 端接口：微信 `POST /user/oauth/wechat/app/login`（交 `code`）、QQ `POST /user/oauth/qq/app/login`（`access_token` + `open_id`），全流程 `lib/oauth.ts`。SDK 是 `expo-wechat`（`enablePay: false`）+ `expo-qq`，都是 config plugin；appid 只在运行时给（`EXPO_PUBLIC_WECHAT_APP_ID` / `EXPO_PUBLIC_QQ_APP_ID` / `EXPO_PUBLIC_OAUTH_UNIVERSAL_LINK`），改完 `npx expo prebuild`；`expo-qq` 的 options 必填，没 appid 别挂。
- **不要把 `<appid>` 加进 `expo.scheme`**：登录不走 URL scheme（微信靠 `WXEntryActivity`，QQ 的 `tencent<appid>` intent-filter 由插件注入），加了只会让 expo-linking warn「Provide the preferred URI scheme」。scheme 保持 `xboundless` 单值；iOS 回跳靠 Universal Link（当前为空）。
- 结果只走事件回调（`onAuthResult` / `onLoginFinished`），先挂监听再发请求。微信 `errorCode` -2 / -4 是取消；QQ 取消字段拼成 `userCancalled`（少一个 l）；QQ openid 两边不一样：安卓 `openid` 原样透传，iOS 是 `openId`，必须 `payload.openId ?? payload.openid`。
- `ExpoQQ.login()` 在安卓永不 resolve，别 `await`；换 appid 后要重建 `android/`（`--clean` 被挡 → 手动 `mv android android.bak`）；`ExpoQQ.init(appId, universalLink)` 第二参安卓侧非空。

## Android 签名（debug 与 release 同证书）

- 证书 / 密码在 `keystore/signing.properties`（`/keystore` 已 gitignore）。别名 `com.xboundless.tool`，SHA1 `D4:EB:8B:C4:83:B3:19:2C:9F:B5:45:2A:DF:03:39:B5:CB:EA:75:4C`，2046 到期（微信 / QQ 平台填这个）。
- `plugins/withReleaseSigning.js` 往 `app/build.gradle` 末尾追加 `@release-signing-*` 段，**debug 也挂同一张证书**（SDK 按指纹校验；包名相同、签名不同没法覆盖安装）；别手改 `android/app/build.gradle`；证书缺失时插件只 warn，两个变体退回 debug 签名。
- 校验 `android/gradlew :app:signingReport`：debug / release / debugOptimized 的 Store 与 SHA1 必须一致；换签名后旧包要先卸载。

## 主键一律 UUID 字符串

- 后端所有主键（user / article / comment / message / conversation / topic）都是 **UUID 字符串**，不是自增数字。判断「是不是本人 / 是不是作者」一律 `String(a) === String(b)`（`store/authStore.ts` 的 `setProfile` 早就是这个写法）。
- **不要写 `Number(id)`**：UUID 过 `Number()` 得 `NaN`，`NaN === NaN` 恒 false → 判定永远不成立（历史坑：`isViewingSelf`、`isCommentOwner`、文章作者判断、推送点击跳转都中过）。`nick_id` 是数字但只用于展示，取 `nick_id_str`。
