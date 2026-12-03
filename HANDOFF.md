# HANDOFF — dsh-connect-astudio

生成时间：2026-12-03 14:26 (+08:00)
工作目录：`F:\DeepSeek Harness\dsh-plugins\dsh-connect-astudio`

---

## 最新续接：设置页拆成四个横向二级菜单（2026-12-03）

按用户要求把设置页从"一页纵向堆五块"改成参考 dsh-codearts 的四 tab 布局。

**结构**：`账号 / 模型 / 用量 / 显示`，顶部一行下划线标签（`role="tablist"` + `role="tab"`），四个面板始终挂载、只切 `hidden`——别名输入到一半、表格滚动位置切页都能保住。默认停在「账号」，因为登录才让后面几页有意义。

**功能归属**

| 菜单 | 内容 |
|---|---|
| 账号 | 添加账号面板（短信/密码/微信）、账号池列表与扫描 |
| 模型 | 模型目录表、重新加载目录、测试连接 |
| 用量 | 点数余额读数、本地 token 用量 |
| 显示 | 积分胶囊位置（输入栏内 / 输入栏下） |

**过程中发现并修掉的两个真问题**

1. **类名冲突**：登录面板自己也在用 `astudio-tabs`（手机号/微信扫码、验证码/密码两组切换，药丸样式 `inline-flex` + 边框）。页面级 tab 一开始复用了同一个类名，结果源码靠后的药丸规则赢了，下划线 tab 继承了药丸几何。已把页面级改名为 `astudio-sections` / `astudio-section-panel`，登录面板样式原样保留（`astudio-tabs` 现在只剩 3 处，全在登录面板）。
2. **`.astudio-position` 从未生效**：更早一版给位置选择器写了 `.astudio-balance-position` 的 grid 样式，但渲染用的是 `astudio-position`——两个名字不匹配，那段 CSS 一直是死代码。这次补齐正确类名的规则，并加了断言。

**为什么用独立类名而不是提高选择器权重**：两个组件语义不同（页面级导航 vs 表单内切换），共用类名会让任何一方的样式改动都波及另一方；分开命名是根治。

**验收**

- `npm test`：**152 / 152**（新增 4 项：四菜单顺序与 aria、切换后只有对应面板可见、各菜单功能归属、tab 用主题变量且未复用登录面板类名）。
- `npm run check:contract`：**36 / 36**。
- 工作区与 desktop profile 实例的 `client.js`、两个 locale SHA256 一致。

## 上一轮：按 dsh 模型接入规范审计整改（2026-12-03）

对照 `dsh-model-provider-plugin` 六节规范逐条取证。**路线判定**：上游是 AStudio 私有 Responses 协议（需 Cookie/session token），凭据在本机桌面客户端 userdata → 路线 **A + 凭据发现**，未起本地回环代理，符合规范第一节。

**原本符合（有证据，未改动）**

- `providerInfo(provider)` 返回 `{ id: provider, name: 'AStudio' }`，id 严格保真（`lib/adapter.js:20`）。
- 七种 chunk 齐全、无自造字段，`finish.replayState` 已实现（`lib/responses.js:90-185`）。
- `prepareCall` 用闭包快照把元数据与 dispatch 绑在一起（`lib/adapter.js:39-43`）。
- 三处同 id：client `NS`、`settingsNs: name`、patch 行 name 都是包名。
- 错误能跨 adapter 边界：`AStudioError` 带自有 `failure` 且 `failure.code === code`，命中宿主 `normalizeLlmFailure` 的 `carried` 分支（`dsh-llm` 的 `index.js:449-456`），QUOTA / CONTEXT_WINDOW_EXCEEDED 等码不会退化成 UNKNOWN。
- `providerRetryPolicy()` 返回 `undefined` 走默认集 `[EMPTY_RESPONSE, RATE_LIMIT, SERVER, TIMEOUT, TRANSPORT]`，鉴权与额度码不在其中，不会误重试。
- `apply` 不阻塞网络（`void connector.refresh()`）；patch 无凭据字面量。

**不符合项的整改**

| 问题 | 规范 | 改法 |
|---|---|---|
| 出站请求没有 `attributionHeaders()` | 硬约束 2 | `runtime.js` 解析官方构造器，`host.apply` 调 `setAttributionHeaders` 注入，`network.requestRaw` 合并进每个请求头。wire 层因此不必 import dsh-llm，离线测试仍可跑。 |
| `files` 含 `tests` / `scripts` | packaging §3 | 从白名单移除，只剩 `lib`、`locale`、patch、icon、README、LICENSE。 |
| 无 `peerDependencies` | packaging §4 | 补 `@deepseek-ai/dsh-llm`、`dsh-tools`、`schemastery`，全部 optional，区间带显式预发布分支。 |
| 无 `engines.dsh` | packaging §4 | 补 `>=0.2.1-rc.1 <0.3.0`。 |
| 无顶层 `icon` 字段 | packaging §3 | 补 `"icon": "./icon.svg"`。 |
| `icon.svg` 仅 449 B | packaging §3 | 补 title/desc/metadata 与读图说明，现 1284 B，视觉不变。 |
| locale 缺 `meta.detail` | packaging §3 | 两份各补一条（zh 117 字、en 384 字符）。 |
| 三件注册裸调用、无回滚 | 硬约束 7 | 收进一个 `try`，失败按 `handles.reverse()` 逐个释放再抛出。 |
| `defaultMaxTokens` 直传上游 100000 | llm-contract §6 | 封顶 `DEFAULT_OUTPUT_CAP = 32768`，注释写明压缩阈值公式与「随 DSH 升级复核」。 |
| README 无安装与生效方式 | packaging §6 | 补「用包名安装，不要填 GitHub 地址」「host 整体重启 / client Ctrl+Shift+R」。 |

**验收**

- `npm run check:contract`：**36 / 36**（新增常驻闸门 `scripts/check-contract.mjs`，把规范里「失败时不出声」的条款做成静态检查）。
- `npm test`：**147 / 147**（新增 11 项：身份头注入/降级、输出封顶、半失败回滚、manifest 契约）。
- **未完成**：隔离 `DSH_HOME` 的打包真跑（规范三级验收第三级）。需要在干净 profile 里安装 tarball 并真跑一次工具调用、思考档位与图片输入，会消耗上游额度，未擅自执行。

## 上一轮：积分胶囊与位置选择（2026-12-03）

- **功能**：输入区显示 AStudio 当前账号总余额（`balance.values.totalBalance`），点击刷新。位置由设置页「积分胶囊位置」选择：
  - `inside` → `conversation.input.right`（order 4，紧邻模型选择器）
  - `below` → `conversation.composer.dock`（order 12，与宿主轮次/用量胶囊同一行）
  - 默认 `below`；旧配置没有该字段时按 `below` 处理。
- **实现要点**：两个席位**都注册**、由 `seat` 与快照里的 `balancePosition` 在渲染期决定显隐，因此改设置不必重注册槽位（本仓库已把这类重注册绑定记为脆弱做法）。仅在 `modelSelection` 的 provider 为 `astudio` 时渲染，避免与其他连接器插件抢同一行。
- **样式注入方式（关键）**：胶囊 CSS 单独放在 `capsuleCss`，模块加载时由 `installCapsuleStyle()` 写进 `document.head` 的 `<style id="dsh-connect-astudio/capsule.css">`，按内容比对原地刷新（重复加载不新增节点）。**不能**把胶囊规则留在页面那份 `css` 里——那份 `<style>` 只在设置页渲染时才进 DOM，不打开设置页时胶囊就吃浏览器默认 button 样式（灰底、边框、系统字体），看起来和参考插件完全不是一回事。参考实现的 `installPluginStyle` 就是这个道理。
- **跟随选中模型**：只在会话当前 provider 为 `astudio` 时显示（`next` 优先于 `lastUsed`，与宿主自身取值的优先级一致）。宿主完全不给 `modelSelection` 投影时仍显示——读数静默消失比多显示一个更糟。席位设置只决定出现在哪，不决定出不出现。早先一度去掉过这个守卫（当时是为排查「胶囊不见了」，真因其实是 CSS 没注入），现在样式修好后守卫恢复。
- **视觉照抄 trae / workbuddy**：`.astudio-capsule` 取 `dsh-connect-trae`、`dsh-connect-workbuddy` 的 `.dsm-*-composer-*-trigger` 规格——幽灵药丸，`background: transparent`、`border: 0`、`border-radius: 6px`、`padding: 2px 6px`、`font-size: 12px / line-height: 18px`、`color: label-tertiary`，hover 才出现 `interactive-bg-hover` 填充，`focus-visible` 用 `brand-primary` 2px 描边。正文是一段 `标签 · 数值` 文本（不再是两个 span），与相邻连接器胶囊同一基线。
- **配置**：`Config.balancePosition`（`Schema.union(['inside','below'])`，volatile，默认 `below`），经 `connectionConfig` 规范化，`save()` 校验非法值返回 `INVALID_CONFIG` 且不落盘；`astudio_manage` 的 `settings` 动作新增同名参数。
- **隐私**：胶囊只显示总额数字与固定文案，不显示账号标识或 token；`publicSnapshot` 白名单新增 `settings.balancePosition`。
- **读数缓存**：`readCapsule` 以 5 分钟 TTL 缓存余额快照，并发调用共享同一个 in-flight promise；点击胶囊强制刷新，另有 5 分钟定时刷新（与参考实现的轮询周期一致）。宿主重渲染不会重复打上游。
- **验证**：`npm test` **136 / 136** 通过（新增：另一 provider 下仍显示、席位设置是唯一筛选、总额分组显示、点击触发 balance、样式表在模块加载时已注入 head 且只有一份）。Cordis Inspect 确认两个席位均已注册：`dsh-connect-astudio-composer-points`（input.right, order 4）、`dsh-connect-astudio-stats-points`（composer.dock, order 12）；工作区与 desktop profile 安装实例的 `client.js`/`connector.js`/`host.js`/两个 locale 文件 SHA256 全部一致。
- **事故与恢复**：本轮一次 PowerShell 写回把 `lib/client.js` 的 UTF-8 中文写坏，随后的修复脚本又把文件清空。已按行号从 `~/.dsh/sessions/--F-DeepSeek~0020Harness-dsh-plugins-dsh-connect-astudio--` 的 13 个会话归档重组出 609 行原版（`missing: 0`）后重做改动。**教训：改这个仓库的中文文件不要用 PowerShell 写回，用 edit/write 工具或 Node 脚本；临时脚本用完即删。**
- **仍未验证**：真实浏览器里的胶囊视觉（间距、亮暗主题、320/375px 窄屏是否换行）、点击刷新的真实上游延迟。当前无浏览器自动化配置，视觉验收需人工在设置 → AStudio 切一次位置后观察。



- **短信发送状态**：用户已人工确认短信验证码可以正常发送；此前的“需人工拖动滑块确认”待办已关闭。此处记录为用户实测结果，本地自动化未发送真实短信。
- **设置页**：移除旧“连接”配置板块（目录、超时、凭据）和旧“账号”登记板块；改为“添加账号”登录入口 + “账号池”列表。账号可设为当前、退出登录、移出账号池；登录成功自动加入账号池。
- **扫描入口**：页面仅保留一个“扫描本地账号”按钮。后台 `status` 与模型目录 `refresh` 默认自动扫描；扫描的确定目录为配置账号目录、AStudio 默认 userdata（环境变量/注册表解析）及插件托管账号目录下的一层子目录。只解析 `astron-session.json` 的账号身份字段，不复制会话文件或凭据。
- **移除语义**：移出账号池后，该目录会被后台扫描暂时排除；再次点击扫描会清除排除项并重新发现。新的登录会话也会自动解除对应目录的排除状态。
- **界面快照**：UI 仅收到账号条目标识与显示名，不收到 userdata 路径；仍保留模型测试需要的凭据存在/过期布尔摘要，不展示凭据区块。
- **回归**：`npm test` **130 / 130** 通过；覆盖自动扫描、移出后不被后台立即加回、显式重扫恢复、账号切换/移除、本地路径不进入 UI 状态，以及扫码成功提示、切换页签停止轮询、二维码到期、重新获取二维码。
- **独立 UI 复核后的修正**：成功/错误提示从页面末尾移到页头下方（操作位置可见）；微信扫码成功补上“登录成功”反馈并刷新账号池；切走微信页签会停止轮询并清掉未消费的二维码/验证码；轮询次数只在一次轮询完成后递增，24 次后显示“二维码已过期”并移除旧图；“重新获取二维码”一键重新取票；登录说明补上“成功后设为当前账号”，切换/移出提示带上账号名。
- **复核发现的旧问题（非本轮引入，已一并修正）**：轮询原先在 await 前递增，并发 tick 时计数被重复累计；`login-password` 成功没有提示；错误文案仍提到已移除的目录/超时字段。
- **扫描并发保护**：扫描开始时记录配置代次，扫描结束时代次变化即返回 `ABORTED`，避免把旧扫描结果写回用户刚切换的账号配置。
- **账号行操作语义**：当前账号行只给“退出登录”（插件托管账号会连同目录移除）；非当前行给“设为当前”和“移出账号池”。这样不会留下 activeAccountId 已失效而目录仍被删除的状态。
- **本地会话状态**：`credentialStatus` 现在带上 `present`，账号行可以区分“可正常使用 / 会话已失效 / 未找到会话文件”。
- **未验证**：`npm test` 里扫码轮询用可控的 setInterval fixture 驱动，不是真实计时；真实浏览器里的扫码轮询、亮暗主题与 320/375px 布局均无截图证据。

## 一、本轮改动（短信验证码发送链路）

### 1. 登录流程简化：一次点击跑完 滑块 → 发送 → 冷却
- **旧流程**：点「滑动验证」→ 拉配置并弹滑块 → 拖过之后按钮变「发送验证码」→ **还要再点一次**才知道短信发了没。用户实际反馈「验证码是否成功发送未知」，正是这个二次点击缺口。
- **新流程**：按钮文案统一为「获取验证码」。一次点击内部串联三步：
  1. `login-captcha` 拿 `gt/challenge/success/new_captcha`
  2. 挂载 GeeTest v3 滑块，`onReady → verify()`，成功后 `getValidate()` 取三元组
  3. 立刻 `login-sms-send`，`ok` 后进入 **60 秒冷却**
- 三态文案：`获取验证码` → `发送中…` → `重新获取`（禁用，提示「验证码已发送，{seconds} 秒后可重新获取」）。
- 冷却用 `useRef` 计时并本地 tick，**不碰页面 busy 标志**（否则会重演上一版整页锁死的自激循环）。
- 每次请求都新建滑块实例：GeeTest challenge 是一次性的，旧实例不能复用。

### 2. 手机号登录拆成两种方式
`手机号` tab 下新增二级切换：
- **验证码登录**（默认）：手机号 → 获取验证码 → 填 6–8 位码 → 登录
- **账号密码**：账号名称 + 密码 → 点「密码登录」时**先弹滑块**，过了之后带着三元组提交

### 3. 账号密码登录的上游契约（从 AStudio 3.7.1 包内取证，别猜）
- 前端路由 `/api/astron-auth/login/password` 收 `{ accountName, accountPwd, captcha }`
- 网关实际打 **`POST login/check-account`**（multipart，含 `geetest_challenge`/`geetest_validate`/`geetest_seccode`=base64 / `accountName` / `accountPwd`）
- 校验口径：`accountName` trim 后 1–254 字符；`accountPwd` **6–20 字符**（`ASTRON_PASSWORD_MIN_LENGTH=6` / `MAX=20`）
- 登录成功写 `loginMethod: 'password'`；昵称回退到 `accountName`（纯数字外形则不回退）
- 已实现：`lib/login.js` 的 `loginWithPassword` + `normalizeAccountName` / `validatePassword`

### 4. 多账号管理
- **每个账号独立目录**：`~/.dsh-astudio/accounts/<sha256(accountId)[:31]>`。原因：AStudio 每个 userdata 根只有**一份** `astron-session.json`，两个账号共用就会互相覆盖，还会把桌面客户端自己的登录冲掉。
- 登录成功即**自动登记并设为当前账号**（`commitLogin → registerAccount`），同名账号重复登录是更新而非新增。
- 账号区块列出每个账号：昵称、登录方式（短信/密码/微信）、掩码手机号（`138****8000`）、凭据到期日、是否可用；带「切换到此账号」「移除」「退出登录」。
- **退出登录**只对插件自己管理的账号删除目录并从列表移除；用户手工登记的外部 userdata 目录只删会话文件，**不删目录**。
- 登录面板**始终显示**：这是添加第二个账号的唯一入口，之前「已有会话就隐藏面板」会让多账号无法操作。
- `snapshot.accounts` 只暴露身份事实（无 token / uid / stateDir），由 `publicSnapshot` 白名单投影。

## 二、短信验证码发送确认

用户已在真实流程中确认：滑动拼图通过后，验证码短信可以正常发送。原先等待人工验证的事项已完成；自动化仅覆盖 GeeTest 组件交互和离线请求契约，没有对真实号码发起短信。

## 三、真实 GUI 验收（隔离 web profile + playwright-core 驱动真实 Chrome）

| 检查项 | 结果 |
|---|---|
| 一级 tab | 手机号* / 微信扫码 / 验证码登录* / 账号密码 |
| 验证码登录按钮态 | 手机号为空 → `获取验证码(disabled)`；填满 11 位 → 可点 |
| 点一次后的结果 | `.geetest_panel` ×2、`.geetest_slider` ×1（浮层真的弹出来了，等人工拖动） |
| 密码输入框 | `type="password"`，5 位 → 提交禁用；6 位 → 可提交 |
| 账号区块 | 「还没有登记账号。用下面的登录面板登录后会自动加入列表。」 |
| 控制台错误 | 仅 `Permissions policy violation: unload`（DSH 宿主自身噪声，与本插件无关） |
| `npm test` | **124 / 124**（当时）；账号池改版后 **130 / 130** |
| 账号池界面真实截图 | **未验证**：本轮浏览器无 CDP/Playwright 连接，页面视觉（首屏、亮暗主题、320/375px 换行）仅由结构与 fixture 测试覆盖 |

截图：`F:\hermes\cache\scratch\astudio-probe2\shot-password.png`（账号密码页）、`shot-code.png`（验证码页 + 滑块）、`shot-initial.png`

## 四、复现与取证方法

### 起隔离实例
```powershell
$p="$env:USERPROFILE\.dsh\profiles\web"
cmd /c mklink /J "$p\node_modules\dsh-connect-astudio" "F:\DeepSeek Harness\dsh-plugins\dsh-connect-astudio"
# package.json：dependencies 加 link:，dsh.profile.bundles 追加插件名
# ⚠ 必须无 BOM 写回，否则 dsh 启动即 JSON.parse 失败
cmd /c "cd /d F:\hermes\cache\scratch\astudio-probe2 && dsh --profile web --no-open --port 0 --host 127.0.0.1 > inst.log 2>&1"
```

### 浏览器自动化关键坑（本轮踩全了）
1. **`playwright-cli eval` 不接受 ≥2 行脚本**（报 `Unexpected token ')'`）。用 `playwright-core` + `chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' })` 更省事。
2. **设置页导航按钮会 re-render 后 detach**：`getByRole('button',{name:'AStudio',exact:true})` 会 timeout。改用 `locator('button',{hasText:/^AStudio$/}).first().click()` 并在失败时重试。
3. **section 挂载是异步的**：点击成功后 `.astudio-page` 要等一帧。用 `waitForFunction(() => document.querySelectorAll('.astudio-login').length > 0)`，别用固定 sleep。
4. **GeeTest 浮层拦截后续点击**：切 tab 前先 `document.querySelectorAll('.geetest_panel').forEach(n=>n.remove())`。
5. `getByRole('button',{name:'滑动验证'})` 在手机号未填满 11 位时是 disabled —— 但现在按钮已改名「获取验证码」。

### 清理（本轮已做完）
```powershell
Stop-Process -Id (Get-NetTCPConnection -State Listen -LocalPort <port>).OwningProcess -Force
Move-Item "$p\cordis.patch.yml.bak-*" "$p\cordis.patch.yml" -Force
Move-Item "$p\package.json.bak-*" "$p\package.json" -Force
cmd /c rmdir "$p\node_modules\dsh-connect-astudio"
```

## 五、关键事实（AStudio 3.7.1 包内取证）

- 账号网关 `https://agent.xfyun.cn/xingchen-studio/`；SSO `https://sso.xfyun.cn/`
- 请求头必须带 `clientType: 21`、`studioVersion: 3.7.1`
- `GET chat/gee-captcha` → `{ gt, challenge, success, new_captcha }`（**GeeTest v3 握手**）
- 验证码运行时 `https://static.geetest.com/static/tools/gt.js` → `window.initGeetest`（v4 的 `gt4.js` 用不了，会 `-50103 not captcha`）
- `POST login/mobile/send-verify-code`（multipart，`geetest_*` 三项必填）
- `POST login/phone-quick-login` → `{ account_id, uid, token, ssoSessionId? }`
- `POST login/check-account`（账号密码）→ 同上
- `POST auth/bearer-token` → `data.modelBearerToken`（须 HS256 JWT，含 `uid/iat/exp`）
- 微信 `GET {SSO}SSOService/wx/scanlogin/qrcode?fd=<8位>`；轮询 `.../uids?fd=`，`code:-1` 未扫
- 会话文件必须带 `loginMethod ∈ {sms,password,wechat}`，否则客户端启动即删
- asar 读取：头部 `readUInt32LE(12)` 得 JSON 长度，数据起始 `16 + jsonLength`

## 六、环境注意

- 插件零运行时依赖，Host 侧 ESM，Client 侧非 ESM（`window.__ModuleLoader__.load`）。
- 改 `lib/client.js` 不需要构建，但 HMR 只通知不替换已物化模块 —— 必须**重开页面**才生效。
- `desktop` profile 用 Junction 指向本仓库；本轮已核对 client/login/connector/auth/host 五个文件 SHA256 全部一致，运行实例读的就是这份代码。
- 本轮续接验证（2026-12-03 15:15）：`npm test` 130 / 130 通过；`node scripts/verify-live.mjs` 只读成功，注册表 userdata 为 `F:\AStudio Data\userdata`，会话存在且未过期，在线目录返回 9 个模型；Host Config schema、Client `settings.section` 实例和主题 token 已通过 Cordis Inspect 复核；工作区与 desktop profile 安装实例的 `client.js`、`connector.js`、`auth.js`、`host.js`、`login.js` SHA256 全部一致。README 验收数字已同步为 130。
- 仍未验证：真实浏览器中的账号池截图、亮/暗主题视觉效果及 320/375px 窄屏换行；当前浏览器自动化偏好文件不存在，需先配置浏览器、信任模式和扩展确认后再执行。
