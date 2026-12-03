# 离线回归

```powershell
npm test
```

默认命令覆盖 `tests/` 和 `test/`。所有凭据都是合成数据；网络测试只监听随机端口的 `127.0.0.1`，结束后关闭服务并清理临时目录。测试不读取 AStudio 的真实文件，也不向真实网关发送请求。

| 套件 | 验证内容 |
|---|---|
| `protocol.test.mjs` | SSE 分包、多行、UTF-8，OpenAI 兼容流，冻结输入，错误脱敏与失败类别 |
| `response.test.mjs` | Responses 增量与最终快照，reasoning、交错函数调用、replay、usage、截断、取消；使用当前 DSH 的真实 BlockAssembler |
| `connector.test.mjs` | 目录优先级、登录摘要、过期与畸形凭据、缓存能力、刷新、保存、单模型测试、并发取消和旧配置失效 |
| `adapter.test.mjs` | 本地假网关上验证请求头、每次读取新凭据、Responses 请求与结果、准备调用的图片能力稳定性 |
| `host.test.mjs` | 当前安装版真实 Cordis/LLM 激活、工具 DSL、UI/工具结果一致、owner 边界和完整卸载 |
| `transport.test.mjs` | HTTP、gzip、错误响应、连接和流超时、取消、socket 清理、工具图片转换 |
| `../test/client-section.test.mjs` | 模块加载器、slot 配对、主题、双语，保存/刷新/指定模型测试、取消、草稿与资源释放 |

在 DSH 会话之外运行时，需要将 `DSH_INSTALL_DIR` 指向已安装的 `@deepseek-ai/dsh` 所在目录，供 Host 接入测试解析框架。依赖来自本机 DSH，插件不新增运行时依赖。

`node scripts/verify-live.mjs` 是独立的真机检查，不属于离线测试；默认只读取本机凭据摘要与远程模型目录。只有显式提供 `--chat --model MODEL_ID` 才发起一次推理。
