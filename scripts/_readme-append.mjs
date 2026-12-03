import fs from 'node:fs'
const file = 'F:/DeepSeek Harness/dsh-plugins/dsh-connect-astudio/README.md'
const addition = `
### 实机验收记录（2026-12-01）

本节数字均由 DSH 自身工具链在 desktop profile 上实测得到（desktop profile 由 Electron 应用独占管理，\`dsh plugin --profile desktop\` 与 \`dsh --profile desktop --dump-config\` 都会返回 \`error: profile "desktop" is managed exclusively by the Electron application\`，因此改用运行中的插件管理器与 profile 文件取证）。

- 单元测试：\`node tests/protocol.test.mjs\` 14/14 pass、0 fail（duration_ms 42.0975）；\`node tests/response.test.mjs\` 18/18 pass、0 fail（duration_ms 70.0895）。
- 凭据与目录：stateDir = \`F:\\AStudio Data\\userdata\`（来自 \`HKCU\\Software\\AStudioStorage\\ProductionDataRoot\` 追加 \`userdata\`），凭据取 \`astron-session.json\` 的 \`modelBearerToken\`（长度 155，\`banned=false\`）。
- 模型目录（\`node scripts/verify-live.mjs\`，未加 \`--chat\`，exit=0，modelCount=9）：xopglm52 GLM-5.2 1048576/100000(text)、astronclaw-auto Auto 262144/100000(text)、xopdsv4flash0731in DeepSeek-V4-Flash 1048576/100000(text)、xopdeepseekv4pro0813 DeepSeek-V4-Pro 1048576/100000(text)、spark-x2.6 Spark-X2.6 1048576/100000(text)、spark-x2.6-4b Spark-X2.6-Lite 1048576/110000(text)、zhipu/glm-5.3 GLM-5.3 1048576/100000(text)、zhipu/glm-5.3-flash GLM-5.3-Flash 1048576/100000(text)、xdeepseek-flash-in DeepSeek-V4.1-Flash 1048576/100000(text+image)。
- 插件管理器实测：\`list_plugins\` 中 \`entryId=include:dsh-connect-astudio\`、\`moduleName=dsh-connect-astudio\`、\`enabled=true\`、\`fiberPhase=active\`、\`patchId=dsh-connect-astudio\`；\`fiberPhase=active\` 表示该 bundle 已在运行实例内真实挂载，provider route \`astudio\` 已注册。
- 安装与启用记录（\`%APPDATA%\\@deepseek-ai\\dsh-desktop\\plugin-operations\\operations.jsonl\`）：\`65bf1d83-a185-479a-94ca-9ae7311720fa\` 于 2026-12-01T08:25:29.361Z，reason=install、stage=enable、enabled=true、version=0.1.0、application=\`applied\`、changed=true；该记录是 operations.jsonl 中 astudio 的最后一条，其后无卸载或失败记录。
- 依赖与选中事实：\`node_modules/dsh-connect-astudio\` 是指向 \`F:\\DeepSeek Harness\\dsh-plugins\\dsh-connect-astudio\` 的目录链接（Junction）；\`package.json\` 中依赖为 \`link:F:/DeepSeek Harness/dsh-plugins/dsh-connect-astudio\`，\`pnpm-lock.yaml\` 第 50-52 行有同名条目，\`dsh.profile.bundles\` 共 42 项且末项为 \`dsh-connect-astudio\`。本插件不需要 \`cordis.patch.yml\` 覆盖：profile 的 \`cordis.patch.yml\` 中 astudio 命中 0 条。

本次验收未对 AStudio 发起任何推理请求（验证脚本不带 \`--chat\`，只读取模型目录）。
`
const current = fs.readFileSync(file, 'utf8')
if (!current.endsWith('\n')) throw new Error('README does not end with a newline; aborting')
if (current.includes('### 实机验收记录（2026-12-01）')) throw new Error('verification section already present; aborting')
fs.writeFileSync(file, current + addition, 'utf8')
const after = fs.readFileSync(file, 'utf8')
console.log(JSON.stringify({ bytesBefore: current.length, bytesAfter: after.length, appendedBytes: addition.length, endsWithNewline: after.endsWith('\n') }))
