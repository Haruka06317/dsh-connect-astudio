# dsh-connect-astudio

把本机已登录的 AStudio 3.7.1 接入 DeepSeek Harness，模型路由为 `astudio`。零运行时依赖。

## 安装

```sh
dsh plugin --profile <profile> add dsh-connect-astudio@0.1.0
```

用**包名**安装，不要填 GitHub 地址——从 GitHub 装进去的插件拿不到更新，插件页也不会显示「可更新」。

## 生效方式

改完文件不生效时先看这一条，顺序反了会一直看到旧行为：

- **host 侧**（`lib/host.js` 等、`package.json`、`locale/*.json`）：整体退出客户端再启动。宿主是 Node 进程，没有热重载。
- **client 侧**（`lib/client.js`）：`Ctrl+Shift+R` 硬刷新。`Ctrl+R` 只从内存缓存重载、不重读磁盘，最容易误判成「改了没用」。

## 使用

安装并启用后，在 **设置 → AStudio** 查看登录状态和模型目录，然后在 DSH 模型选择器中选择 **AStudio**。

设置页横向分成四个二级菜单，布局与交互参考 dsh-codearts：顶部一行下划线标签，四个面板始终挂载在 DOM 里，只切换显隐——所以别名输入到一半、表格滚动位置在切页后都不会丢。

**账号**

- **添加账号**：手机号验证码、账号密码或微信扫码登录；成功后自动加入账号池并设为当前账号。每个登录账号使用独立目录，重复登录同一账号会更新已有条目。
- **账号池**：最多 32 个账号，显示登录方式、掩码手机号与会话状态，可设为当前、退出登录或移出账号池。
- **扫描本地账号**：后端启动和读取状态时默认发现 AStudio 的本地会话，页面仅提供一个扫描按钮用于手动重扫。移出账号池后后台扫描会排除该目录；手动重扫可以重新发现它。

**模型**

- **模型目录**：逐模型设置启用/隐藏、显示别名、默认推理档位；隐藏模型立即从模型选择器消失。最大输出、温度和 Top P 不再放在表格里，需要时用 `astudio_manage` 的 `model-settings` 写入。
- **重新加载目录**：重新读取 AStudio 当前登录信息并请求在线目录，同时更新模型选择器。失败时保留本地缓存或内置目录，显示具体错误。
- **测试连接**：仅向选中的一个模型发出短请求，显示成功耗时；测试会消耗少量额度，可取消。打开页面、读取状态和保存配置均不发送推理请求。

**用量**

- **点数余额**：只读调用 AStudio 账号点数接口，显示总余额、会员/购买/活动分项与较上次变化；不发送推理请求。
- **本地用量**：按账号与模型聚合实际收到的 token usage（输入/输出/推理/缓存读取），可选近 7/30/90 天，持久化在 DSH 存储域中。

**显示**

- **积分胶囊位置**：选择胶囊在**输入栏内**（`conversation.input.right`，紧邻模型选择器）还是**输入栏下**（`conversation.composer.dock`，与宿主轮次/用量胶囊同一行）。两个席位都注册、由设置决定渲染哪一个，因此改设置不需要重新注册槽位。
- 胶囊本身在输入区显示当前账号总余额，点击即刷新（5 分钟缓存 + 定时重读，不随重渲染重复请求），仅在会话当前模型属于 AStudio 时出现，不与其他连接器插件抢同一行。

扫描账号直接引用 AStudio 会话文件，页面内登录的账号保存在插件独立目录中；插件每次推理都重新读取对应会话。界面和工具只返回经过白名单处理的摘要，不输出 token。登录失效时可在本页重新登录。

> **为什么会被判定为「读不到已登录账号」**：AStudio 3.7.1 只接受 `loginMethod` 为 `sms` / `password` / `wechat` 的会话，否则在启动时按 `retired-session-cleanup` 删除 `astron-session.json`（旧版写下的文件因此消失，即使客户端界面仍显示已登录）。插件对此返回 `SESSION_RETIRED`，请在本页重新登录（手机号或微信扫码），新写入的会话带 `loginMethod`，客户端与插件都能继续使用。

后台目录解析顺序为 `config.stateDir` → `ASTUDIO_STATE_DIR` → Windows 注册表 `HKCU\Software\AStudioStorage\ProductionDataRoot` 追加 `userdata`。扫描还会读取插件托管账号目录下的一层子目录。目录和请求超时由后端配置管理，设置页集中展示账号池。

## 模型请求

- 使用 AStudio **Responses** 协议，网关为 `https://astronstudio-api-volces-prod.xf-yun.com/model-gateway/v1`。
- 模型目录为同一主机的 `/api/v1/model-manager/models`，保留上下文窗口、最大输出、推理档位与输入能力。
- 支持文本、推理流、函数调用、工具结果、usage、正常完成与输出上限结束；全量历史无状态投影，保留同模型 replay 信息。
- 请求参数：温度、Top P、最大输出、推理档位、工具列表（含逐工具 `strict`）、`tool_choice`、`parallel_tool_calls`、结构化输出（`text`/`json_object`/`json_schema`）。stop 序列在插件本地流层实现（跨增量匹配、保留前缀），不向网关发送该字段。
- 图片仅用于目录声明支持图片的模型，包括用户图片和工具返回的截图；附件读取失败会明确报错。
- 支持请求取消、连接超时、流空闲超时、gzip 响应和断流清理；错误保留 DSH 可识别的认证、额度、限流、上下文、网络等类别。

## Agent 操作

插件提供 `astudio_manage`，与设置页使用同一组 Host 操作：

| action | 参数 | 作用 |
|---|---|---|
| `status` | 无 | 默认执行本地账号发现，读取账号池、凭据摘要、余额、用量与模型目录 |
| `accounts-scan` | 无 | 手动重扫已知本地会话目录，重新发现移出的账号，返回发现/新增/总数 |
| `refresh` | 无 | 重新获取在线目录并更新模型路由 |
| `settings` | `stateDir`、`timeoutMs`、`balancePosition`、`accounts`、`activeAccountId`、`modelOverrides` 至少一项 | 通过 DSH 配置编辑器保存，保留其他配置 |
| `account-add` | `label`、`stateDir` | 登记一个已登录的 userdata 目录并切换过去 |
| `account-select` | `accountId`（空串回自动发现） | 切换当前账号并刷新目录 |
| `account-remove` | `accountId` | 移除登记条目，不删除任何文件 |
| `model-settings` | `model` + `alias`/`enabled`/`reasoningEffort`/`maxTokens`/`temperature`/`topP` 任意项 | 保存逐模型覆盖；空值恢复目录默认 |
| `balance` | 无 | 只读查询当前账号点数余额 |
| `usage` | `days`：7/30/90 | 切换本地用量聚合范围并读取汇总 |
| `login-captcha` | 无 | 取滑动验证配置（`gt` / `challenge`），短信登录前置 |
| `login-sms-send` | `mobile`、`captcha` | 发送短信验证码 |
| `login-sms` | `mobile`、`verifyCode` | 短信登录并写入独立账号会话 |
| `login-password` | `accountName`、`accountPwd`、`captcha` | 带滑动验证三元组的账号密码登录 |
| `login-qr-create` | 无 | 取微信登录二维码（8 位 `fd` + `mp.weixin.qq.com` 图片地址，60 秒） |
| `login-qr-poll` | `fd`、`accountId`? | 轮询：`pending` / `unbound` / `select-account` / `authenticated` |
| `logout` | 无 | 删除本地登录文件 |
| `test` | `model` | 显式测试单个已启用模型；仅在用户要求时调用 |

登录类动作只写 `astron-session.json`，不改客户端其他文件；工具不回传 token、短信验证码或微信 `fd` 之外的会话标识。

设置保存遵循当前 profile 的配置层级；冲突或保存服务缺失会返回失败。

## 验证

先跑契约闸门——它把 dsh 模型接入规范里那些「失败时不出声」的条款做成静态检查（身份头、包白名单、peer 区间、chunk 词表、单事务注册、replayState）：

```powershell
npm run check:contract
```

再跑全部离线回归：

```powershell
npm test
```

也可分别运行：

```powershell
node tests/protocol.test.mjs
node tests/response.test.mjs
node --test test/client-section.test.mjs
node --test tests/connector.test.mjs tests/adapter.test.mjs tests/host.test.mjs tests/transport.test.mjs
```

测试使用合成会话、假服务和本地 HTTP 网关，不读取真实凭据、不访问真实模型网关。Host 接入和 Responses 组装测试从 `DSH_INSTALL_DIR` 解析当前安装版的 Cordis、LLM 与工具接口。

只读真机登录摘要与在线目录：

```powershell
node scripts/verify-live.mjs
```

显式测试一个模型：

```powershell
node scripts/verify-live.mjs --chat --model MODEL_ID
```

脚本只输出凭据摘要、模型元数据和测试耗时，不输出 token、账号标识、提示词或模型回复。

### 本次验收（2026-12-03）

- `npm run check:contract`：**36 / 36** 满足（对照 dsh 模型接入规范逐条自检：身份头、包白名单、peer 区间、chunk 词表、单事务注册、replayState、输出上限封顶）。
- `npm test`：**153 / 153** 通过（新增：出站身份头注入与降级、默认输出上限封顶、半失败注册回滚、manifest 打包契约；本轮再加一条「模型表七列且三个数值输入框已移除」的表结构回归）。
- 运行实例热重载：`include:dsh-connect-astudio` disable/enable 后 `application: applied`，`astudio_manage status` 返回 `login.available: true`，动作枚举已含登录类动作。
- 真机只读：`login-qr-create` 取到真实票据（`fd` 8 位、`https://mp.weixin.qq.com/cgi-bin/showqrcode?...`，60 秒）；`login-qr-poll` 在未扫码时返回 `pending`；`login-captcha` 返回真实 `gt` 与 `challenge`。
- 未完成：隔离 `DSH_HOME` 的打包真跑（第三级验收）。现有覆盖是离线单测 + 真机只读，工具调用/思考档位/图片在真实打包安装下的表现尚未取证。
- 用户已确认短信验证码正常发送；本轮自动化未发送真实短信。账号池改版的最终测试与运行验收见 HANDOFF。

### 上一轮验收（2026-12-02）

- `npm test`：102 项通过；真机余额只读返回总点数 1400、余额 1216；逐模型覆盖写入后已恢复。
