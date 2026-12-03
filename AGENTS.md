# dsh-connect-astudio

DSH provider 插件：把 AStudio（讯飞星火 Astron Studio）桌面客户端的已登录会话接成 DSH 模型路由，provider key 为 `astudio`。

## 模块系统

- **Host 侧是 ESM**（`"type": "module"`，入口 `lib/host.js`），用 `export` / `import`。
- **Client 侧不是 ESM**。`lib/client.js` 必须包在 `window.__ModuleLoader__.load({ id, factory: (require) => {...} })` 里，末尾 `exports.apply / exports.inject / exports.name`。
- 常量：`NS = 'dsh-connect-astudio'`（slot id 与 locale 命名空间共用）、`PROVIDER = 'astudio'`、`DISPLAY_NAME = 'AStudio'`。

## 文件职责

| 文件 | 职责 |
|---|---|
| `lib/host.js` | 注册 provider 路由 |
| `lib/client.js` | 设置页（`settings.section`，order 33） |
| `lib/catalog.js` | 模型目录，含 `FALLBACK_MODELS`（9 条） |
| `lib/auth.js` | 凭据与状态目录解析 |
| `lib/connector.js` | 连接摘要、目录刷新、配置保存、账号管理、逐模型覆盖、余额/用量和单模型测试；UI 与工具共用 |
| `lib/usage.js` | 本地 token 用量存储（`dsh_connect_astudio_usage` 存储域，zod schema；无存储服务时进程内保留） |
| `lib/login.js` | 手机号短信与微信扫码登录（直连 AStudio 上游账号网关与 SSO），登录成功后按 AStudio 3.7.1 格式原子写入 `astron-session.json` |
| `lib/responses.js` / `lib/protocol.js` | 协议转换；`responseChunks` 外包一层实现本地 stop 序列（跨增量匹配、保留前缀、不发 wire 字段） |
| `lib/network.js` / `lib/openai.js` / `lib/adapter.js` / `lib/runtime.js` | 支撑模块 |
| `locale/zh.json` / `locale/en.json` | 结构 `{ meta, ui }`，`ui` 下是带点扁平键（随当前字典同步），两边必须一致；改 `client.js` 字典后跑 `node scripts/_sync-locale.mjs` 同步 |

**零运行时依赖。**

## 网关与凭据（事实，不要猜）

- `ASTUDIO_API_BASE = 'https://astronstudio-api-volces-prod.xf-yun.com'`
- `ASTUDIO_BASE_URL = ASTUDIO_API_BASE + '/model-gateway/v1'`
- `ASTUDIO_MODELS_URL = ASTUDIO_API_BASE + '/api/v1/model-manager/models'`
- `CLIENT_TYPE = '21'`、`STUDIO_VERSION = '3.7.1'`

状态目录解析顺序（`lib/auth.js` 的 `resolveStateDir`）：

1. `config.stateDir`
2. `process.env.ASTUDIO_STATE_DIR`
3. `reg.exe query HKCU\Software\AStudioStorage /v ProductionDataRoot` 取根再拼 `userdata`

凭据文件：`<stateDir>/astron-session.json`。**绝对不输出 token 值**，只报有无 / 长度 / 是否过期。

**该文件必须带 `loginMethod`，取值只能是 `sms` / `password` / `wechat`。** AStudio 3.7.1 的 `readAstronSessionFile` 认不出其他取值时返回 `retired`，随后以 `retired-session-cleanup` 为由删除该文件——旧版写下的会话就是这样在客户端启动时消失的（本机 2026-12-03 实测：`provider-status/acode.json` 仍是 `authenticated`，但 JSON 已被删）。插件据此返回 `SESSION_RETIRED`，而不是笼统的「找不到凭据」。

## 登录上游接口（`lib/login.js`，均取自 AStudio 3.7.1 本机包，不要猜）

- 账号网关：`https://agent.xfyun.cn/xingchen-studio/`（pre → `pre-agent.xfyun.cn`，dev → `dev-agent.xfyun.cn`）；SSO：`https://sso.xfyun.cn/`（pre → `ssodev.xfyun.cn`）。可用 `ASTRON_DESKTOP_TARGET_ENV` 切换。
- 请求头必须带 `clientType: 21`（macOS 为 22）与 `studioVersion: 3.7.1`。
- `GET chat/gee-captcha` → `{ gt, challenge, success, new_captcha }`（短信前置滑动验证配置）。
- `POST login/mobile/send-verify-code`（multipart：`geetest_challenge` / `geetest_validate` / `geetest_seccode`=seccode 的 base64 / `mobile` / `countryCode=86`）。
- `POST login/phone-quick-login`（multipart：`mobile` / `verifyCode` / `countryCode=86`）→ `{ account_id, uid, token, ssoSessionId? }`。
- `POST auth/bearer-token`（Cookie）→ `data.modelBearerToken`，必须是 `alg=HS256` 且含 `uid/iat/exp` 的 JWT，否则视为未签发。
- `GET userInfo`、`POST tenant-app/v2/init-app`（Cookie）补齐 uid / mobile / banned。
- 微信：`GET {SSO}SSOService/wx/scanlogin/qrcode?fd=<8位>` → `data` 为 `https://mp.weixin.qq.com/...` 图片地址（60 秒有效）；`GET {SSO}SSOService/wx/scanlogin/uids?fd=` → `code:-1` 未扫，`data.infoList[]` 含 `uid`/`ssoSessionId`/`username`，多账号需二次选择；随后用 `ssoSessionId` 走 `loginWithSsoSession` 同一套 `completeLogin`。
- 写入为原子替换，模式 `0600`（Windows 依 ACL）。

只读点数余额接口（`lib/catalog.js` 的 `fetchPointsBalance`）：`https://agent.xfyun.cn/xingchen-studio/points/balance`（pre/dev 环境换 host），GET + Cookie（`ssoSessionId`/`sso_sessionid`/`account_id`/`token`，均来自 session 文件），响应 `{ flag:true, code:0, data:{ totalAmount, totalBalance, member*, buy*, activity*, spark* } }`。不发推理请求。

## 模型对象字段

`{ id, name, contextWindow, maxTokens, input: ['text' | 'image'], reasoningEfforts, defaultEffort, enabled, temperature, topP }`。后五个来自目录或 `modelOverrides` 覆盖（alias→name、enabled、reasoningEffort、maxTokens、temperature、topP）。

## 配置与管理动作

Config 字段：`stateDir`、`timeoutMs`、`accounts: [{id,label,stateDir}]`（≤32）、`activeAccountId`、`excludedAccountDirs`、`modelOverrides`（≤500 个模型）。账号只存 userdata 目录引用，不复制凭据；`activeAccountId` 为空时走自动发现。移出账号会将目录放入扫描排除项；显式扫描或该目录中新登录会话会解除排除。

`astudio_manage` 动作：`status` / `refresh` / `settings` / `accounts-scan` / `account-add` / `account-select` / `account-remove` / `model-settings` / `balance` / `usage`（7/30/90 天）/ `login-captcha` / `login-sms-send` / `login-sms` / `login-password` / `login-qr-create` / `login-qr-poll` / `logout` / `test`。`status` 和 `refresh` 默认执行本地账号发现，`accounts-scan` 执行显式重扫；扫描仅枚举已知 userdata 与插件托管账号目录。余额刷新有代次与账号键双重保护，账号切换后旧响应不会覆盖新状态。登录动作与设置页共用同一实现；`login-qr-poll` 返回 `pending`/`unbound`/`select-account`/`authenticated`，只有 `authenticated` 才落盘。

## 设置页注册（硬约束）

`settings.section` 与 `settings.section.icon` **必须同 id**（用 `NS`）。

- 不要写能力探测（`ctx.slots.specOf` 之类）。`ctx.slots.inject()` 本身就是探测。
- 图标注册失败内层 try/catch，不拖垮页面。
- 样式只用 `var(--dsw-*)` CSS 变量，**不硬编码 hex**。
- 页面分块：标题行、添加账号（始终可见：手机号验证码 / 账号密码 / 微信扫码）、账号池（单一扫描按钮、设为当前/退出/移出）、模型目录、点数余额、本地用量；旧连接配置、凭据和手填目录登记板块已移除。所有快照字段经 `publicSnapshot` 白名单投影，token、上游 accountId、ssoSessionId、userdata 路径绝不进 UI state。模型测试仅保留凭据存在/过期布尔摘要。滑动验证按需加载 GeeTest v3 的 `https://static.geetest.com/static/tools/gt.js`，通过 `window.initGeetest` 初始化；加载失败给出微信扫码提示。

## 测试（注意 `test/` 与 `tests/` 两个目录都有）

```bash
npm test                                 # 两个目录的全部离线回归
node tests/protocol.test.mjs              # 14 项
node tests/response.test.mjs              # 18 项
node --test test/client-section.test.mjs  # 16 项
node scripts/verify-live.mjs              # 真机验证
```

## 不要做的事

- 不改 `package.json` 的 `main` / `exports` / `files`，除非同时更新 `cordis.patch.yml`。
- 不引入新依赖（当前零依赖）。
- 测试里不发真实请求、不读真实凭据文件。
