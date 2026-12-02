# picart_native_app 项目长期约定

## UI

- 输入框（`TextInput` / `BottomSheetTextInput`）一律带 `cursorColor` + `selectionColor`（取
  `colors.primary`）。Android 只认 cursorColor，iOS 的 tintColor 取 selectionColor，两个都要。
  `editable={false}` 的假输入框（文章底栏、评论区入口）不需要。
- 主色只有 `Colors.primary` (#6680ff)，亮暗主题一致。
- 富文本工具栏与它下面所有面板（功能面板 / 色板 / 表情）同一底色 `theme.card`；面板内胶囊
  （`PanelChip`）反过来用 `theme.muted`；面板之间只用 `theme.border` 的 hairline 分隔。
- **成功不弹 toast**：只有失败 / 校验不过 / 功能不可用才弹 `getApiErrorMessage(error, 兜底)`。
  保存、发布、装扮、复制、清缓存靠界面自身变化体现（返回、列表移除、输入框清空、倒计时）。
- 展示用户 ID 一律 `nick_id_str`：不要 `id`（uuid），不要 `nick_id`（bigint 超 2^53-1 时
  `JSON.parse` 就丢精度）。空值 `|| "--"` 兜住。
- 说明文字能省就省：设置类页面不挂 section `footer`、不给每行配 `hint`；后果类文案只在
  真正执行操作的那一页写一次。
- 轻提示统一 `constants/theme.ts` 的 `TipBubble`（`rgba(0,0,0,0.72)` + 白字，圆角 8、
  横 18 / 纵 8、字号 14）。全局 toast 和页面内失败提示都取这个常量。
- 空态 / 次要文字一律 `theme.secondary`，不要 `theme.muted`（它是表面色，当文字色看不见）。

## 上架合规（国内商店）

- 协议正文在 `locales/legal/`（中英）；服务端 config 有值优先用，为空回落本地。改正文必须
  递增 `locales/legal/index.ts` 的 `LEGAL_VERSION`，否则老用户不重新弹窗。
- `LEGAL_OPERATOR` 的主体名 / 邮箱是占位符，上架前必须换真实信息。
- 同意前不能初始化任何东西：`app/_layout.tsx` 只挂 `PrivacyConsentGate`，网络、推送、
  socket、设备号上报都在 `ConsentedApp` 里。
- 权限改动同步三处：`AndroidManifest.xml`、`app.json`（`blockedPermissions`、
  image-picker `microphonePermission: false`）、隐私政策第二节 + `docs/store-compliance.md`。
- 没录音 / 录像功能就不要留 `RECORD_AUDIO`；`launchCameraAsync` 必须有 `CAMERA`。

## 后端 message 是 i18n key

- 响应 `message` 回的是 key（`auth.need_login`），不能直接弹，一律过
  `lib/apiMessage.ts` 的 `translateApiMessage()`。
- 语言包只做中英。`locales/api/*.json` 是脚本产物：表在 `docs/i18n-source.md`，
  跑 `python scripts/gen-api-i18n.py` 生成，别手改。后端 key 挂 `api.*` 命名空间。

## 注释规范

- 一条注释只写一句口语，别写多行 JSDoc；优先写「为什么」，纯描述代码干嘛的不写。
- 没有 `// ─── 分区标题 ───` 装饰线。
- `eslint-disable` / `@ts-*` / 被注释掉的旧代码块原样保留。

## 后端 openapi 缺字段时

- **不要删功能**。缺字段在 `types/compat.ts` 用 `生成Dto & { 缺的字段?: ... }` 占位，
  spec 漏写 requestBody 的在 `api/compat.ts` 手补 body。缺失清单记在
  `docs/api-compat-handover.md`，代码注释只写「见该文档」。
- `types/compat.ts` 已被删过一次（openapi 第四版补齐了大部分）。再需要占位层就重建该文件，
  别把 `生成Dto & {...}` 散到各页面。
- 缺查询参数（排序 / 分类 / type / cursor）就降级：拉全量本地过滤，或只拉第一页，别删入口。
  后端补了参数就把值真传进去（`void 参数` 视为未完成）。
- 占位类型别手写对象形状（会让属性推断成 `{}`，`x.images[0]` 报 TS7053），用
  `Partial<DtoArticleDto>`。`Omit<交叉, K>` 会把另一侧属性搞成 `{}`，用 `A & { k?: T }`。
- 临时类型探针写成 `.ts`：根目录新建的 `.tsx` 不被 tsconfig 收录。
- **两个文章搜索接口别混**：`GET /search`（`searchControllerSearchArticles`）回的是
  `DtoSearchArticleItemDto`，只有 `author_id` / `cover`，**没有 `author` 和 `images`**，卡片头像和配图
  都拿不到；`GET /article/search`（`articleControllerSearch`）回完整 `DtoArticleDto`，排序枚举
  （relevance/latest/views/likes）和参数完全一致，搜索页的帖子 tab 用它。

## 图片 / 视频

- 相册选图 `quality` 必须给 `1`（< 1 时 Android 解码重压，GIF 只剩首帧）。压缩走
  `lib/uploadImage.ts` 的 `prepareContentImage`（内部跳过 GIF）。
- 视频抽帧逐帧串行（并发会在 Android OOM / SIGSEGV）。
- `VideoView` 在 sheet 内必须 `surfaceType="textureView"`，否则 SurfaceView 盖住圆角和浮层。
- 头像 / 背景图必须走 `POST /upload/avatar`（只有这条过图片审核），用
  `uploadAvatarImage()`；正文 / 封面 / 视频 / 评论配图才用 `uploadSingleImage()`。

## 视频预览播放（2026-11-14 重写）

- 预览播放一律 `react-native-video` 的 `paused`，不要 expo-video 的 `player.play()`
  （本机每次 play 后 0.1~0.4s 被原生 pause，各种 audioMixingMode / AppState 都救不过来）。
- 抽帧仍用 expo-video 的 `generateThumbnailsAsync`，但必须**先抽帧、后挂播放器**：两个播放器
  同时读同一份视频时抽帧从第 3 帧起永久挂死。
- 抽帧期间需要一个与预览区等大的隐藏 `VideoView`（缩 1x1 抽不动），抽完立刻卸载，否则吃点击。
- 抽帧 effect 依赖里不要放播放器 status（loading→readyToPlay 会 cleanup 打断抽帧，重启又被
  uri guard 挡住 → 「只有一两帧」）。
- RNV 的 TextureView 不吃父层 `overflow:hidden`，圆角要用 SVG path 遮罩：`evenodd` 的
  「外矩形 + 内圆角矩形」，只填四角弧形三角（见 `VideoEditorSheet.tsx` 的
  `buildCornerMaskPath`）。`borderRadius` 拼不出；遮罩必须放在 `stage` 外面，否则被
  `stage` 自己的 `overflow:hidden` 裁掉。
- 抽帧 / 抓帧一律包 `withTimeout`（1.5~2s），抓帧超时回退到最接近的已抽帧。

## Android 原生依赖

- media3 只能对齐 expo-video 的预编译 AAR（`node_modules/expo-video/local-maven-repo`），
  不可降级。`android/build.gradle` 的 `@media3-pin` 钉 1.9.0，降级会抛
  `AbstractMethodError`（打开视频闪退）。
- `react-native-video` ≥ 6.19.3：它用 `DefaultLoadControl.Builder` + 反射兼容两版 LoadControl，
  6.19.2 在 1.9.0 上抛 `NoSuchMethodError`。

## 富文本编辑器（react-native-enriched-html，走 patch-package）

- `Color.parseColor` 不认 `rgb()` / `rgba()`：原生 `InlineStyles.parseCssColor` 必须自己解
  （`constants/editorTextStyles.ts` 的色板全是函数写法）。解析失败会被当成「清除」→ 选色不生效。
- 单验原生改动：`android/gradlew :react-native-enriched-html:compileDebugKotlin`（约 3.5 分钟）。
- 工具栏上的浮层必须计入 `onOverlayChange`（表情 / sheet / 功能面板）：父级只在
  `keyboardShown || toolbarOverlayOpen` 时挂工具栏，键盘一收会把面板 state 一起卸载。
- 面板里的 ScrollView 要 `keyboardShouldPersistTaps="handled"`，否则第一次点击被吃掉。
- 收起键盘后要唤回：走 `ArticleRichTextToolbar.tsx` 的 `resumeKeyboard()`
  （`KeyboardController.setFocusTo("current")` + `editor.focus()` + `setSelection(end,end)`），
  只 `editor.focus()` 在 iOS 上无效（keepFocus 把 inputView 换成空 UIView）。
- 色板 / 表情面板和键盘互斥：打开时 `dismiss({keepFocus:true})`、高度取 `panelHeight`
  （键盘高 - 工具栏行高），关闭时 `resumeKeyboard()`；键盘自弹时自动收面板。
- 生成补丁见 `.workbuddy/memory/2026-11-13.md`（Windows：先 `mv` 掉包的 `android/build`
  再 `npx patch-package`）。
- 编辑器存不下富块（如内联帖子 `ql-inline-article-list`）：`EnrichedParser.fromHtml` 把 HTML
  转 span，自定义属性（`data-articles`）会丢。富内容只能在 React 侧存元数据，正文放普通链接，
  发布时用 `lib/inlineArticle.ts` 的 `upgradeInlinePosts` 升级成卡片块；阅读端样式在
  `ArticleHtmlWebView.buildStyleBlock`。

## 发布页话题（= 标签）

- `PublishTopic` 就是 `DtoTagDto`。手动输入的话题**没有 id**，面板里只存 `{ name }`：发布时
  `tag_ids` 传已选标签的 id、`tag_names` 传手动输入的名字（后端自动建），**两个字段可以一起传**
  （spec 里「二选一」的描述不准）。
- 判重 / 删除用 `TopicPickerSheet.tsx` 的 `isSameTopic()`（有 id 比 id，没有比小写名字），不要直接比
  `id`——手动话题的 id 是 undefined；列表 key 用 `getTopicKey()`。

## 打开 BottomSheet

- 面板打开前先 `KeyboardController.dismiss()`（`app/publish/index.tsx` 的
  `dismissKeyboardBeforeSheet()`），否则键盘把面板顶到上沿。
- **带搜索 / 内容会变的 sheet 不要用 `enableDynamicSizing`**：面板高度跟着内容走，每敲一个字
  结果条数一变面板就上下弹（话题面板就是这么「跳」的）。改固定 `snapPoints={[高度]}` +
  `enableDynamicSizing={false}`，`snapPoints` 用 `useMemo` 固定引用；标题 / 搜索框 / 已选 chip
  放滚动区外面，只让列表滚（参考 `SectionPickerSheet.tsx`、`TopicPickerSheet.tsx`）。
- 列表换数据后 `scrollTo({ y: 0, animated: false })`：新结果比旧的短时，原偏移会被强行拉回，
  看起来也像列表在跳。
- **键盘避让（本机实测）**：`keyboardBehavior="extend"` 在安卓 edge-to-edge 下**根本不抬面板**
  （adjustResize 没有压掉窗口，容器没变化），面板直接被键盘盖住。要
  `keyboardBehavior="interactive"` + `keyboardBlurBehavior="restore"` +
  `android_keyboardInputMode="adjustResize"`：interactive 抬起面板，restore 在键盘收起时回原位
  （默认 `none` 会让面板停在半空）。再加 `topInset={insets.top}`，抬起时不会切到状态栏。
- 高度就用 `useWindowDimensions().height * 0.55`（`useMemo` 固定引用）：本机 edge-to-edge，
  键盘弹出不改窗口高度，这个值本来就是稳定的。别改回 `enableDynamicSizing`（会跳），也别改成
  挂载时的 `Dimensions.get` 常量（多余的一层）。

## 图片查看器长按保存

- `react-native-gesture-image-viewer` 没有 onLongPress，要在 `renderItem` 里套
  `GestureDetector` + `Gesture.LongPress()`（`.runOnJS(true)`）。
- useMemo 里捕获的回调不能碰 ref（React Compiler 的 `react-hooks/refs`）。长按回调只 setState，
  `BottomSheetModal.present()` 放 effect；在 effect 里读过的 ref 不要在别处赋值。
- `expo-media-library` 会带回 `WRITE_EXTERNAL_STORAGE(maxSdkVersion=32)`，按「仅 ≤Android 12、
  仅保存图片」保留；插件必须配 `granularPermissions: ["photo","video"]`，否则多一条
  `READ_MEDIA_AUDIO`。
- 保存成功不用 toast：面板行文案切成「已保存到相册」再自动关。
- SDK 56 起 `saveToLibraryAsync` / `createAssetAsync` / `getAssetsAsync` 全部废弃（调用直接抛）。
  写相册用 `MediaLibrary.Asset.create(localUri)`，查相册用 `Query`，建相册用 `Album.create`。

## 状态栏

- 页面级改状态栏只能用声明式 `<StatusBar>`（全仓已无 `StatusBar.setStyle` / `setTranslucent`）。
  命令式不进 RN 的 `_propsStack`，会被下一次 `_updatePropsStack` 覆盖 → 切 tab 偶发不生效。
- 写法固定：`const isFocused = useIsFocused()`（从 `expo-router`）+ `{isFocused ? <StatusBar
  style="light" /> : null}`。失焦必须卸载，栈顶才是当前页。
- 需随 state 变（搜索页 `isSearchMode || isDark ? "light" : "dark"`）就直接把计算值传给 `style`。
- 亮色图标场景：我的页 / 圈子页 / 话题页 / 用户页（顶部深色头图或遮罩）。
- 用户页要 `translucent`：`<RNStatusBar barStyle="light-content" translucent />`，卸载自动回落。
- `app/_layout.tsx` 的全局 `<StatusBar style={isDark ? "light" : "dark"} animated />` 是栈底兜底，
  不要删。

## 登录 / 注册

- 注册接口直接回 `token` + `refresh_token`，别再补一次登录。两条路径都走
  `app/auth/index.tsx` 的 `finishAuth()`：`setAuth` 后异步补拉 `GET /user/profile` 存 store，
  失败静默。

## 文案键

- `t("xxx")` 命名空间写错不会报错，i18next 会把键名原样显示。改完跑
  `python scripts/check-i18n-keys.py`（扫静态 key，缺失退出 1）。
- `message` 是字符串不是命名空间：消息页的键都在 `messagePage.*`。

## openapi 生成客户端

- `npm run openapi` 用 `typescript-axios` + `useSingleRequestParameter=true`：方法是
  `method(requestParameters, options?)`，单个**扁平字段**对象入参（`{ id, page, limit,
  dtoXxxRequest }`），不是 web 的 `{path, query, body}`。字段名以 `DefaultApiXxxRequest` 为准。
- `options` 是第二参数不是字段。全可选的方法 `requestParameters = {}`，零参调用合法。
- header 由 `api/client.ts` 的 `buildDefaultHeaders` 注入，调用点不要自己传 `deviceId` /
  `authorization`（refresh 那处例外）。
- 别再写 `options.data` 塞 body：body 就是对象里的 `dtoXxxRequest` 字段。
- 生成器换参数风格时新旧位置参数顺序一致，可机械映射，但先比对确认。

## 第三方登录

- 走 App 端接口：微信 `POST /user/oauth/wechat/app/login`（交 `code`）、QQ
  `POST /user/oauth/qq/app/login`（交 `access_token` + `open_id`）。全流程在 `lib/oauth.ts`。
- 原生 SDK 是 `expo-wechat`（`enablePay: false`）+ `expo-qq`，两者都是 config plugin，
  appid 必须同时出现在 `app.config.js` 和 `lib/oauth.ts` 读的环境变量里
  （`EXPO_PUBLIC_WECHAT_APP_ID` / `EXPO_PUBLIC_QQ_APP_ID` / `EXPO_PUBLIC_OAUTH_UNIVERSAL_LINK`），
  改完要 `npx expo prebuild`。
- `app.config.js` 包着 `app.json`：plugins 从 `app.json` 读、sdk 插件在这里追加，别写两遍。
  `expo-qq` 的 options 必填，没 appid 不要挂，否则 prebuild 崩。
- SDK 结果只走事件回调（`onAuthResult` / `onLoginFinished`），先挂监听再发请求；
  `lib/oauth.ts` 的 `awaitEvent` 处理「只结算一次 + 超时按放弃」。
- 微信 `errorCode` -2 / -4 是取消，不要当失败弹提示；QQ 的取消字段在库里拼成 `userCancalled`
  （少一个 l），照抄。
- 微信 `WXEntryActivity` 由库的 AndroidManifest 合并进来，不用手写；`QqAppLoginRequest.payload`
  目前不传，格式待后端确认。

### QQ 登录的坑（改 appid 必看）

- `ExpoQQ.login()` 在安卓上永不 resolve（库声明了 promise 参数却不调），别 `await`；
  `lib/oauth.ts` 的 `withStart()` 只当「发起信号」，结果等 `onLoginFinished`。微信
  `sendAuthRequest` 同理。
- 换 appid 后必须重建 `android/`：`expo prebuild` 只追加 scheme 不删旧的，`AuthActivity` 留着旧
  `tencent<appid>` 时 QQ 回调匹配不上。`--clean` 会被 safe-delete 挡，手动
  `mv android android.bak` 再 prebuild。
- `ExpoQQ.init(appId, universalLink)` 第二个参数安卓侧非空，不能传 `null`。

## Android 正式签名

- 证书与密码在 `keystore/signing.properties`（`storeFile` / `storePassword` / `keyAlias` /
  `keyPassword`，`/keystore` 已 gitignore）。别名 `com.xboundless.tool`，SHA1
  `D4:EB:8B:C4:83:B3:19:2C:9F:B5:45:2A:DF:03:39:B5:CB:EA:75:4C`，2046 年到期（微信 / QQ 开放平台
  要填这个指纹）。
- 签名由 `plugins/withReleaseSigning.js` 注入：往 `app/build.gradle` 末尾追加一段
  `@release-signing-*` 标记的 `android { signingConfigs.release … }`，**别手改
  `android/app/build.gradle`**，prebuild 会覆盖。
- `keystore/signing.properties` 缺失时插件只 warn、release 退回 debug 签名（不要当成能上架的包）。
- 校验：`android/gradlew :app:signingReport`，看 `Variant: release` 那段的 Store / Alias。
