# WebSocket 协议对接说明（源自 fantwo-core docs/32、docs/35、fixes/F-015）

> 后端事实来源：`E:\project\fantwo-core\docs\35-WebSocket连接指南.md`（socket.io 实证）
> 与 `docs/32-socket事件契约.md`（原生 WS 逐帧实证）。两者**事件名与载荷完全一致**，
> 只差传输层封装。本仓库只用 socket.io。
> 本文记录「协议要点 + 本仓库落点 + 已修问题」，改协议时两边一起改。

## 一、传输层速查

| 项 | 值 |
|---|---|
| 地址 | `https://testend.cerylab.com`（`EXPO_PUBLIC_API_URL` 去掉 `/api/v1`） |
| namespace | `/ws-message`（**写进 URL 路径**：`io("https://host/ws-message")`） |
| 传输 path | `/socket.io/`（默认值，不在 `/api/v1` 下） |
| 协议 | socket.io v4（`EIO=4`）；v2/v3 客户端会被拒 400 |
| 传输方式 | `polling` 握手后升级 `websocket`；也支持 ws-only 直连。**本仓库用 ws-only**（`transports: ["websocket"]`）：实测这台后端的 polling 会静默挂起，不报错也不连上，放进 `transports` 里只会让开局卡到超时 |
| 心跳 | Engine.IO 自动 `pingInterval=25s` / `pingTimeout=20s`，业务层不用管 |
| 业务心跳 | 客户端每 60s 发一次 `ping` 事件（服务端回 `pong`），只为续 presence 的 Redis TTL |
| 多实例 | Redis adapter，跨实例广播（字段名靠 JSON parser 保 snake_case） |

`io("https://host")` 连的是根 namespace `/`，**收不到任何业务事件** —— 这是最容易踩的一条。

## 二、鉴权

token 取用优先级（第一个非空即用）：`auth.token` → `auth.authorization` → header `Authorization` → query `token`。
`Bearer ` 前缀自动剥离。token 是 `POST /user/login` 返回的 JWT。

失败表现：`connect_error`，message 为 `Please log in first`（没传）或 `Invalid token`（无效/过期），`data.status_code = 401`。

`Device-Id` header 可选，只影响 presence 多端区分，不传也能连。

## 三、事件表

### 客户端 → 服务端

| 事件 | 入参（snake_case） | 应答事件 |
|---|---|---|
| `sendMessage` | `content` / `to_user_id` / `receiver_ids` / `is_broadcast` / `type` / `message_kind` / `payload` | `privateMessage`、`newMessage` |
| `getHistory` | `page` / `limit` | `history` |
| `getPrivateConversations` | `cursor` / `limit` | `privateConversations` |
| `getPrivateHistory` | `user_id` / `cursor` / `limit` | `privateHistory` |
| `readPrivateMessages` | `message_ids: string[]` | `privateMessagesRead` |
| `readPrivateConversation` | `user_id` | 无独立 emit，回执由服务端推 |
| `recallPrivateMessage` | `message_id` / `reason` | `privateMessageRecalled` |
| `getUnreadCount` | 无 | `unreadCount` |
| `markAllAsRead` | `type` / `is_broadcast` | `allMarkedAsRead` + `unreadCount` |
| `batchOperation` | `message_ids` / `action`(read/delete) | `batchOperationResult` |
| `readMessage` | `message_id` | `read` + `unreadCount` |
| `ping` / `join` / `leave` / `getProfile` | 无 | `pong` / `joined` / `leaved` / `profile` |

其中 `ping` 已在客户端定时发（60s，见第九节），其余三个本仓库未使用。
| `subscribeUserStatus` / `getUserStatus` / `unsubscribeUserStatus` | `user_id` | `userStatus` |

**每个业务事件都有 ack**，内容与该事件的响应帧相同。有 ack 就别再监听响应事件 ——
监听事件名会把「别人的广播」当成自己的回包。

### 服务端 → 客户端（主动推送，不用先请求）

| 事件 | 触发 |
|---|---|
| `privateMessage` / `newMessage` | 新私信（同一份载荷推给收发双方，各两帧，去重靠 `id`） |
| `privateConversationUpdated` | 会话摘要变化（会话双方） |
| `unreadCount` | 新消息 / 已读后 |
| `privateMessagesReadReceipt` | 对方读了我的消息（推给发送者） |
| `privateConversationRead` | 自己整会话已读（多端同步） |
| `privateMessageRecalled` | 撤回（双方） |
| `userStatusChanged` | 被订阅者上/下线 |

REST 发私信（`POST /message/private/{user_id}`）**也会推 WS**，不需要轮询兜底。

## 四、载荷口径（踩过的坑都在这）

1. **事件名 camelCase，载荷字段 snake_case**。`sendMessage` 的参数是 `to_user_id` / `message_kind`，
   不是 `toUserId` / `messageKind` —— 写错不报错，只回 `{"code":"MESSAGE_SEND_FAILED"}`。
2. **`to_user_id` 是 UUID 字符串**。`Number(uuid)` 得 `NaN`，`JSON.stringify` 后是 `null`，服务端当没填。
3. **`is_read` / `is_recalled` 永远存在**（false 也传）；`read_at` / `recalled_at` / `recall_reason` / `payload` 是「有才传」（omitempty）。
4. **判断撤回用 `is_recalled`**，不是 `content === ""`（撤回后正文被清空只是副作用）。
5. **`nick_id` 可能超 JS 安全整数**，展示与回传一律 `nick_id_str`。
6. **`{data, list, meta}` 三字段并存**：`data` 与 `list` 是同一份切片，新代码读 `list`，`data` 后续会删。
   `next_cursor` 最后一页是 `""` 不是 `null`。
7. **已读回执不同构**：REST 是 `ReadResultDto`（带 `counterpart_id`），WS 是 `ReadReceiptDto`（带 `message_ids` + `read_at`）。
8. **`connected` / `profile` 的 `nickname` / `avatar` 可能是 `null`**（ws 包没走 dto 层），读的时候 `?? ""`。
   这是全站唯一允许 null 的地方。
9. `allMarkedAsRead` / `batchOperationResult` 的 `message` 是中文文案，不是 i18n key。
10. **错误码是大写蛇形字符串**（`MESSAGE_SEND_FAILED`），不是 REST 那套数字 `status_code`。

## 五、本仓库落点

| 职责 | 文件 |
|---|---|
| 连接 / 重连 / ack 封装 / 业务心跳 | `lib/message-socket.ts` |
| 生命周期挂载（登录后连、登出断） | `hooks/useMessageSocket.ts`（挂在 `app/_layout.tsx`） |
| 会话列表、未读红点 | `app/(tabs)/messages/index.tsx` |
| 聊天页收发 / 已读 / 撤回 | `app/chat/[id].tsx` |
| 本地缓存 | `lib/chat-cache.ts` |

`lib/message-socket.ts` 对外只有这几个口子，页面不要再直接 `socket.emit`：

```ts
messageSocketClient.sendPrivateMessage(toUserId, content, kind?, payload?)
messageSocketClient.markPrivateMessagesRead(messageIds)
messageSocketClient.readPrivateConversation(userId)
messageSocketClient.recallPrivateMessage(messageId, reason?)
messageSocketClient.request<T>(event, payload?, timeoutMs?)   // 其它事件 + ack
messageSocketClient.on(event, handler) / off(event, handler)
messageSocketClient.isConnected
```

## 六、本次修复（2026-12-03）

| # | 问题 | 影响 | 修法 |
|---|---|---|---|
| 1 | `sendMessage` 用 `toUserId: Number(userId)` + `messageKind` | **私信完全发不出去**，服务端回 `MESSAGE_SEND_FAILED`，库里 0 行 | 改 `to_user_id`（字符串）+ `message_kind`，走 ack；WS 未连时退回 REST |
| 2 | 已读上报用 `messageIds` | 未读红点不清 | 改 `message_ids` |
| 3 | 撤回用 `messageId` | 撤回必失败（还乐观改成了「已撤回」） | 改 `message_id`，等 ack 成功再改 UI |
| 4 | 乐观气泡匹配用 `Number(sender_id)` | UUID 转 NaN，`NaN !== NaN` 恒 true，pending 永远换不掉 → 同一条消息两个气泡 | 改字符串比较 |
| 5 | 未读判断用 `Number(receiver_id) === Number(user.id)` | 恒 false，进聊天页不上报已读 | 改字符串比较 |
| 6 | `request()` 靠监听响应事件等回包 | 会把别人的广播当成回包（`privateMessage` 是同名广播） | 改成 ack 回调，错误帧按 `code` 转异常 |
| 7 | `reconnectionAttempts: 5` + 固定 token | 断网久一点、token 过期后就永久离线，只能重启 App | 无限重连；`auth` 改成函数，每次重连现取 store 里的 token |
| 8 | 只认 `res.data.data.data` | 后端删 `data` 后列表全空 | 读 `list`，`data` 兜底 |
| 9 | 401 时无限重连、不换 token | 控制台每 2 秒一条 `Invalid token`，永远不会自己恢复 | 收到 401 先换 access token 再重连；连换两次仍失败就停连并按会话失效处理（清会话回登录页） |

验证：用真实账号在 `testend.cerylab.com` 跑通两端 —— ack 回消息体、对端收到
`privateMessage`（13 字段全 snake_case）、`readPrivateMessages` 回执、撤回、会话列表 `{data,list,meta}`。
旧写法（camelCase + `Number(uid)`）实测回 `{"message":"MESSAGE_SEND_FAILED","code":"MESSAGE_SEND_FAILED"}`。

## 七、排查速查

| 现象 | 原因 |
|---|---|
| 连上了收不到事件 | namespace 写成 `/`（URL 少了 `/ws-message`） |
| `Invalid token` 但确认传了 token | token 不是这套后端签发的，或已过期。看 `connect_error` 日志尾部：`token: 无 uid…` = 老 NestJS 的 token（只有 `sub`、数字 id、30 天有效期），换到新后端必然被拒；`剩余 -30s` = 过期 |
| 400 带 Origin | 服务端 CORS 未修（需 ≥ commit `275becb`） |
| 404 | path 写成 `/api/v1/socket.io/` |
| 私信发送失败但连接正常 | 载荷字段名写成 camelCase，或 `to_user_id` 不是字符串 |
| polling 通、ws 不通 | 反代没转发 `Upgrade` / `Connection` 头 |
| 连不上也不报错、十几秒后才超时 | `transports` 里放了 `polling`（本后端该传输会静默挂起） |
| 跨实例后字段变 `ID` / `SenderID` | adapter 用回 msgpack parser（必须 JSON） |
| 对方在线状态挂机几分钟后变「离线」，但没收到下线推送 | presence TTL(300s) 过期；业务 `ping` 没在发（第九节） |
| 回前台后消息发不出去、也没有重连 | 假在线：engine 被系统掐了但 js 层仍 `connected`，靠回前台 ping 探活纠正（第九节） |

健康检查：`curl /health | jq .data.websocket.socketio_connections`。

注：`token: uid=<uuid> · 剩余 Ns` 是本地把 JWT payload 解出来给人看的排查信息，**不参与握手** ——
真正发给服务端的只有整段 JWT。`uid` 是 UUID 是因为这套后端的用户主键就是 UUID（见 4.2）。

## 八、连接前预刷新（2026-12-04）

原来冷启动 / 回前台必连一次过期 token，先吃一个 `401 Invalid token` 再由 `handleAuthFailure` 换 token 重连，
也就是每次必刷一条 WARN。现在改为连接前先看 `exp`：

| 项 | 值 |
|---|---|
| 判定 | `exp - now <= TOKEN_REFRESH_SKEW`（60s，含已过期）；无 `exp` 的 token 不预判，交给服务端 |
| 动作 | 先 `refreshSessionForSocket()` 换 access token，再 `socket.connect()` |
| 等待上限 | `TOKEN_REFRESH_TIMEOUT`（8s）；超时直接用现有 token 连，刷新结果之后由 `auth` 回调现取 |
| 失败处理 | 预刷新失败**不清会话**，照常连接，由既有 401 分支决定重试还是 `expireSession()` |
| 适用范围 | 首次 `connect(token)`、同 token 重连、`AppState` 回前台、服务端踢人后的补连 |

`socket.io` 因此改为 `autoConnect: false`：建实例时不连接，等预刷新结束再显式 `connect()`。

## 九、心跳与回前台探活（2026-12-09）

### 两层心跳，别混

| 层 | 谁发 | 周期 | 作用 | 前端要不要写 |
|---|---|---|---|---|
| 传输层 Engine.IO | **服务端发 ping**，客户端自动回 pong | 25s / 20s 超时 | 判活连接，45s 无包就 `ping timeout` 断线重连 | 不写，`engine.io-client` 内置 |
| 业务层 `ping` 事件 | 客户端 | 60s | `Presence.Touch()` 续 presence 的 Redis TTL | `lib/message-socket.ts` 里写 |

业务心跳**不是**给传输层判活用的（那是 Engine.IO 的活），它只解决一件事：
服务端 `PresenceTTL = 300s`（`fantwo-core/internal/service/message_presence_service.go:35`），
连接建立时 `HandleConnected` 写一次 TTL，之后没有任何续期 —— 用户挂机 5 分钟后
`IsOnline()` 就返回 false，但**不会有下线广播**（`userStatusChanged` 只在真正 disconnect 时发），状态会悄悄变灰。

### 实现要点

| 项 | 值 / 做法 |
|---|---|
| 周期 | `PRESENCE_HEARTBEAT_INTERVAL = 60000`（TTL 300s 的 1/5，留足抖动余量） |
| 触发点 | `connect` 事件里立刻发一次 + 起 `setInterval`；`disconnect` 时清掉 |
| 接口 | 走 `request("ping", {}, 5000)` 等 ack —— body 里 `code` 判据不命中，正常 resolve |
| 后台行为 | 进后台立即 `stopHeartbeat()`，回前台再起；iOS 会挂起 timer，挂着只会在回前台堆一批超时 |
| 失败处理 | 只有**ack 超时**才算链路死，且**连续 2 次**才 `forceReconnect()`。单次抖动不掐连接，弱网下不会来回重连 |
| 重建方式 | 掐 `socket.io.engine.close()`，让 manager 按 `reconnection` 自己重连；**不能**用 namespace 的 `socket.disconnect()`（会带「手动断开」语义把自动重连关掉） |

### 回前台三种分支

`AppState` 回到 `active` 时按离开时长分流（`PRESENCE_RESET_THRESHOLD = 240000`）：

| 状态 | 动作 |
|---|---|
| `!socket.connected` | `connectWhenTokenFresh()`：先看 `exp` 换 token 再连 |
| 离开 ≥ 240s | `forceReconnect()`：presence key 大概率已过期，必须重连让 `HandleConnected` 重新登记在线（`Touch` 只在 key 还在时续期，**不会重建**） |
| 离开 < 240s | `startHeartbeat()`：立刻发一次 ping 探活，兜住「系统掐了连接但 js 层还是 `connected`」的假在线 |

阈值取 240s 而不是 300s：最后一次 ping 可能发生在进后台前 60s，实际剩余寿命最短只有 240s。

### 已知边界

`userStatusChanged` 只在下线时推，**没有「重新上线」的补偿推送**给之前订阅过的人。
如果将来做「对方是否在线」的实时 UI，需要在回前台重连后主动 `getUserStatus` 拉一次，
或者让服务端在 `HandleConnected` 里对 `PresenceRoom` 成员重发一次状态。
