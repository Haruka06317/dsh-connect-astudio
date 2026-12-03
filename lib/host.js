import { readCredential } from './auth.js'
import { ASTUDIO_BASE_URL, DISPLAY_NAME, PROVIDER, toDshModel } from './catalog.js'
import { AStudioResponsesAdapter } from './adapter.js'
import { AStudioConnector, connectionConfig, DEFAULT_TIMEOUT_MS } from './connector.js'
import { attributionHeaders, Schema, defineTool } from './runtime.js'
import { setAttributionHeaders } from './network.js'
import { AStudioError, redact } from './protocol.js'
import { AStudioUsageStore, ASTUDIO_USAGE_DOMAIN } from './usage.js'

export const name = 'dsh-connect-astudio'
export const inject = ['llm']
export const Config = Schema.object({
  stateDir: Schema.string().default('').volatile(),
  timeoutMs: Schema.number().min(1000).max(1800000).step(1).default(DEFAULT_TIMEOUT_MS).volatile(),
  activeAccountId: Schema.string().default('').volatile(),
  balancePosition: Schema.union(['inside', 'below']).default('below').volatile(),
  accounts: Schema.array(Schema.object({
    id: Schema.string().required(),
    label: Schema.string().required(),
    stateDir: Schema.string().required(),
  })).default([]).volatile(),
  excludedAccountDirs: Schema.array(Schema.string()).default([]).volatile(),
  modelOverrides: Schema.dict(Schema.object({
    alias: Schema.string(),
    enabled: Schema.boolean(),
    reasoningEffort: Schema.string(),
    maxTokens: Schema.number(),
    temperature: Schema.number(),
    topP: Schema.number(),
  })).default({}).volatile(),
})

export const ASTUDIO_MANAGE_PARAMETERS = {
  action: { type: 'string', enum: ['status', 'refresh', 'settings', 'accounts-scan', 'account-add', 'account-select', 'account-remove', 'model-settings', 'balance', 'usage', 'login-captcha', 'login-sms-send', 'login-sms', 'login-password', 'login-qr-create', 'login-qr-poll', 'logout', 'test'], required: true },
  mobile: { type: 'string', description: 'login-sms-send/login-sms: mainland 11-digit mobile number.' },
  captcha: { type: 'object', additionalProperties: true, description: 'login-sms-send/login-password: GeeTest result {geetestChallenge, geetestValidate, geetestSeccode} produced by the settings page widget.' },
  verifyCode: { type: 'string', description: 'login-sms: the SMS code the user received.' },
  accountName: { type: 'string', description: 'login-password: iFlytek account name (up to 254 characters).' },
  accountPwd: { type: 'string', description: 'login-password: account password, 6–20 characters. Never stored or echoed.' },
  fd: { type: 'string', description: 'login-qr-poll: 8-character WeChat QR session id from login-qr-create.' },
  stateDir: { type: 'string', description: 'settings/account-add: userdata directory; empty settings restores automatic discovery.' },
  timeoutMs: { type: 'integer', description: 'settings: request timeout in milliseconds, 1000–1800000.' },
  accountId: { type: 'string', description: 'account-select/account-remove: registered local account entry id.' },
  label: { type: 'string', description: 'account-add: display label; no AStudio account id or credential.' },
  accounts: { type: 'array', items: { type: 'object', properties: { id: { type: 'string', required: true }, label: { type: 'string', required: true }, stateDir: { type: 'string', required: true } }, additionalProperties: false }, description: 'settings: complete account entries [{id,label,stateDir}].' },
  modelOverrides: { type: 'object', additionalProperties: true, description: 'settings: complete per-model override map.' },
  activeAccountId: { type: 'string', description: 'settings: selected account entry id.' },
  balancePosition: { type: 'string', enum: ['inside', 'below'], description: 'settings: points capsule position; inside the composer or below it.' },
  model: { type: 'string', description: 'model-settings/test: one exact model id from the catalog.' },
  alias: { type: 'string', description: 'model-settings: display alias; empty restores the original name.' },
  enabled: { type: 'boolean', description: 'model-settings: whether the model appears in DSH model selection.' },
  reasoningEffort: { type: 'string', description: 'model-settings: default effort supported by this model.' },
  maxTokens: { oneOf: [{ type: 'integer' }, { type: 'string' }, { type: 'null' }], description: 'model-settings: default output cap; empty/null restores catalog default.' },
  temperature: { oneOf: [{ type: 'number' }, { type: 'string' }, { type: 'null' }], description: 'model-settings: temperature 0–2; empty/null uses provider default.' },
  topP: { oneOf: [{ type: 'number' }, { type: 'string' }, { type: 'null' }], description: 'model-settings: nucleus sampling 0–1; empty/null uses provider default.' },
  days: { type: 'integer', enum: [7, 30, 90], description: 'usage: local aggregation window.' },
}

function log(ctx, level, message, detail) {
  try {
    const logger = ctx.logger
    if (typeof logger === 'function') logger(name)?.[level]?.(message, detail)
    else logger?.[level]?.(message, detail)
  } catch { /* diagnostics never break registration */ }
}

export function apply(ctx, rawConfig) {
  const config = rawConfig ?? {}
  // Every outbound request carries the harness identity; the wire layer cannot import dsh-llm itself.
  setAttributionHeaders(attributionHeaders)
  let connector
  const adapter = new AStudioResponsesAdapter({
    baseURL: ASTUDIO_BASE_URL,
    get timeoutMs() { return connectionConfig(config).timeoutMs },
    resolveCredential: signal => readCredential(connectionConfig(config), signal),
    refreshModels: async signal => { await connector.refresh(signal); return connector.availableModels() },
    onUsage: (model, usage) => connector.recordUsage(model, usage),
    resolveImage: async (ref, model, signal) => {
      const attachments = ctx.get('attachments')
      if (!attachments?.readImageRequest) return undefined
      const target = adapter.imageRequestTarget(PROVIDER, model, ref)
      const request = await attachments.readImageRequest(ref, target, signal)
      if (!request?.data) return undefined
      return { data: request.data, mediaType: request.mediaType }
    },
  })
  const entry = ctx.fiber?.entry
  const editor = ctx.get('configEditor')
  const usageStore = new AStudioUsageStore(error => log(ctx, 'warn', 'AStudio usage persistence failed', { message: redact(error?.message) }))
  connector = new AStudioConnector({
    config, adapter, usageStore,
    stream: options => ctx.llm.stream(options),
    modelsUpdated: () => ctx.emit('llm/models-updated', PROVIDER),
    ...(entry && editor ? { saveConfig: async (changes, expected) => {
      await editor.edit(entry, current => {
        if (expected && Object.entries(expected).some(([key, value]) => JSON.stringify(connectionConfig(current)[key]) !== JSON.stringify(value))) {
          throw new AStudioError('配置已被其他窗口更新，请刷新后再保存。', 'CONFIG_CONFLICT')
        }
        return { ...current, ...changes }
      })
    } } : {}),
  })
  ctx.effect(() => () => connector.dispose())
  ctx.inject(['storageDomain'], child => {
    const opening = child.storageDomain.open(ASTUDIO_USAGE_DOMAIN).then(domain => usageStore.setDomain(domain))
    child.effect(() => async () => {
      await opening.catch(error => log(ctx, 'warn', 'AStudio usage storage could not be opened', { message: redact(error?.message) }))
      await usageStore.close()
    })
  })

  // Order is fixed and the three are one transaction: a half-mounted plugin (adapter without a directory,
  // or a discovery key with nothing behind it) is harder to diagnose than no plugin at all. Any failure
  // releases what was already acquired before rethrowing.
  const handles = []
  try {
    handles.push(ctx.llm.registerAdapter([PROVIDER], adapter))
    handles.push(ctx.llm.registerConfigurableProviders([{
      provider: PROVIDER,
      displayName: DISPLAY_NAME,
      settingsNs: name,
      settingsPath: [],
      declared: false,
      defaultBaseURL: ASTUDIO_BASE_URL,
      nativeAuth: { env: [], oauth: false },
    }]))
    handles.push(ctx.llm.registerModelDiscovery(name, async (_request, signal) => {
      return (await connector.refresh(signal)).map(model => ({
        ...toDshModel(PROVIDER, model),
        contextWindow: model.contextWindow,
        maxTokens: model.maxTokens,
      }))
    }))
  } catch (error) {
    for (const handle of handles.reverse()) {
      try {
        if (typeof handle === 'function') handle()
        else handle?.dispose?.()
      } catch { /* keep unwinding: the original failure is the useful one */ }
    }
    throw error
  }

  // The carrier supplies authentication, trust checks and cancellation. This channel is owner-only.
  // `connection.rpc.handle` registers the channel through `owner.webServer`; in this composition that scope did
  // not receive the route (verified live: the static fallback answered 405 for POST /astudio/manage), so the
  // route is registered on webServer directly and speaks the official `client-request` → `server-response`
  // envelope the browser RPC client already sends and parses.
  ctx.inject(['connection', 'webServer'], child => {
    const carrier = child.connection
    const dispatch = async (endpoint, payload, signal, peer) => {
      if (peer?.principal?.kind !== 'owner') return { ok: false, error: { code: 'FORBIDDEN', message: 'Owner access required.', details: {} } }
      if (endpoint !== 'manage') return { ok: false, error: { code: 'NOT_FOUND', message: 'Unknown AStudio operation.', details: {} } }
      try { return { ok: true, value: await connector.manage(payload, signal) } }
      catch (error) {
        return { ok: false, error: { code: typeof error?.code === 'string' ? error.code : 'CONNECTOR_ERROR', message: redact(error?.message ?? 'AStudio operation failed.'), details: {} } }
      }
    }
    child.effect(() => child.webServer.register({
      kind: 'prefix',
      path: '/astudio',
      handler: async (req, res) => {
        const rejection = carrier.requestRejection(req)
        if (rejection !== undefined) { res.writeHead(rejection); res.end(rejection === 401 ? 'unauthorized' : 'forbidden'); return }
        if (req.method !== 'POST') { res.writeHead(405, { allow: 'POST' }); res.end(); return }
        const chunks = []
        let size = 0
        for await (const chunk of req) {
          size += chunk.length
          if (size > 1_048_576) { res.writeHead(413); res.end(); req.destroy(); return }
          chunks.push(chunk)
        }
        let message
        try { message = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { message = undefined }
        if (!message || message.type !== 'client-request' || typeof message.rpcId !== 'string' || typeof message.method !== 'string') {
          res.writeHead(400, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ type: 'server-response', rpcId: String(message?.rpcId ?? ''), result: { ok: false, error: { code: 'gateway/bad-request', message: 'invalid client-request message', details: {} } } }))
          return
        }
        const controller = new AbortController()
        res.on('close', () => { if (!res.writableEnded) controller.abort() })
        const result = await dispatch(message.method, message.payload, controller.signal, carrier.browserPeer)
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        res.end(JSON.stringify({ type: 'server-response', rpcId: message.rpcId, result }))
      },
    }), 'astudio: POST /astudio/manage')
  })

  ctx.inject(['tools'], child => {
    child.tools.register(defineTool({
      name: 'astudio_manage',
      description: 'Manage the AStudio local account pool (status scans known local session directories by default; accounts-scan rescans on demand), model visibility/aliases/defaults, points balance and local token usage, and sign in with SMS or WeChat. status and usage are local reads; refresh, balance and login endpoints contact AStudio without inference. test spends upstream credits; run it only when the user asks. Never returns tokens, SMS codes or WeChat session ids beyond the poll response, and never changes AStudio files other than the session file it writes on login.',
      parameters: ASTUDIO_MANAGE_PARAMETERS,
      output: { schema: { type: 'json' }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }] },
      execute: (args, execution) => connector.manage(args, execution.signal),
    }))
  })

  ctx.inject(['settings'], child => child.settings.configure({ auto: false }, ctx.fiber))

  void connector.refresh().catch(error => {
    if (error?.code !== 'ABORTED') log(ctx, 'warn', 'AStudio catalog refresh failed; local models remain available', { code: error?.code, message: redact(error?.message) })
  })
  log(ctx, 'info', `registered provider route "${PROVIDER}"`)
}
