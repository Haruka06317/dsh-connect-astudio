import fs from 'node:fs'
import path from 'node:path'
import { requestJson } from './network.js'
import { AStudioError, httpError } from './protocol.js'

export const PROVIDER = 'astudio'
export const DISPLAY_NAME = 'AStudio'
export const ASTUDIO_API_BASE = 'https://astronstudio-api-volces-prod.xf-yun.com'
export const ASTUDIO_BASE_URL = `${ASTUDIO_API_BASE}/model-gateway/v1`
export const ASTUDIO_MODELS_URL = `${ASTUDIO_API_BASE}/api/v1/model-manager/models`
export const CLIENT_TYPE = '21'
export const STUDIO_VERSION = '3.7.1'

/**
 * A ceiling on the default output cap, independent of what the gateway declares.
 *
 * DSH derives its compaction threshold from `min(C × 0.8, C − defaultMaxTokens − 65536)`. Forwarding a
 * declared "max output" of 100k against a 262k window leaves only ~96k usable — the session starts
 * reporting `compaction still above threshold` long before the context is actually full, and to the user
 * that reads as "switching to this model broke the chat". The headroom constant is not public API, so
 * re-check this number when DSH changes; a larger cap can still be set per model on the settings page.
 */
export const DEFAULT_OUTPUT_CAP = 32768

const FALLBACK_MODELS = Object.freeze([
  ['astronclaw-auto', 'Auto', 262144, 100000, ['text'], ['off', 'high']],
  ['spark-x2.6', 'Spark-X2.6', 1048576, 100000, ['text'], ['off', 'high']],
  ['spark-x2.6-4b', 'Spark-X2.6-Lite', 1048576, 110000, ['text'], ['off', 'high']],
  ['xopglm52', 'GLM-5.2', 1048576, 100000, ['text'], ['off', 'high', 'max']],
  ['xdeepseek-flash-in', 'DeepSeek-V4.1-Flash', 1048576, 100000, ['text', 'image'], ['off', 'high', 'max']],
  ['xopdeepseekv4pro0813', 'DeepSeek-V4-Pro', 1048576, 100000, ['text'], ['off', 'high', 'max']],
  ['xopdsv4flash0731in', 'DeepSeek-V4-Flash', 1048576, 100000, ['text'], ['off', 'high', 'max']],
  ['zhipu/glm-5.3', 'GLM-5.3', 1048576, 100000, ['text'], ['off', 'high', 'max']],
  ['zhipu/glm-5.3-flash', 'GLM-5.3-Flash', 1048576, 100000, ['text'], ['off', 'high', 'max']],
])

function effort(id) {
  return id === 'none' ? 'off' : id === 'off' ? 'off' : String(id)
}
function normalizeModel(raw) {
  if (!raw || typeof raw !== 'object') return undefined
  const id = String(raw.slug ?? raw.id ?? raw.model ?? '').trim()
  if (!id) return undefined
  const name = String(raw.display_name ?? raw.name ?? id).trim() || id
  const contextWindow = Number(raw.context_window ?? raw.max_context_window ?? raw.contextWindow)
  const maxTokens = Number(raw.max_output_tokens ?? raw.maxTokens)
  const inputValues = raw.input_modalities ?? raw.inputModalities ?? raw.input
  const modalities = Array.isArray(inputValues) ? inputValues.filter(v => v === 'text' || v === 'image') : ['text']
  const rawEfforts = raw.supported_reasoning_levels ?? raw.supportedReasoningEfforts ?? raw.reasoningEfforts ?? raw.reasoning?.efforts ?? []
  const reasoningEfforts = Array.isArray(rawEfforts)
    ? rawEfforts.map(v => effort(typeof v === 'string' ? v : v?.effort ?? v?.value)).filter(v => ['off', 'low', 'medium', 'high', 'xhigh', 'max'].includes(v))
    : []
  return {
    id,
    name,
    ...(raw.description ? { description: String(raw.description) } : {}),
    ...(Number.isFinite(contextWindow) && contextWindow > 0 ? { contextWindow } : {}),
    ...(Number.isFinite(maxTokens) && maxTokens > 0 ? { maxTokens } : {}),
    input: modalities.length ? modalities : ['text'],
    ...(reasoningEfforts.length ? {
      reasoningEfforts: [...new Set(reasoningEfforts)],
      ...(reasoningEfforts.includes(effort(raw.default_reasoning_level ?? raw.defaultReasoningEffort ?? raw.defaultEffort))
        ? { defaultEffort: effort(raw.default_reasoning_level ?? raw.defaultReasoningEffort ?? raw.defaultEffort) } : {}),
    } : {}),
    ...(raw.badge ? { badge: raw.badge } : {}),
  }
}

export function modelsFromPayload(payload) {
  const data = payload?.code !== undefined ? (payload.code === 0 || payload.code === '0' ? payload.data : undefined) : payload
  const raw = data?.models
  if (!Array.isArray(raw)) throw new AStudioError('AStudio 模型目录格式异常。', 'DISCOVERY_FAILED')
  const seen = new Set()
  const models = raw.map(normalizeModel).filter(model => model && !seen.has(model.id) && seen.add(model.id))
  if (raw.length > 0 && models.length === 0) throw new AStudioError('AStudio 模型目录没有可用模型。', 'DISCOVERY_FAILED')
  return models
}

function modelsFromCacheValue(value) {
  const builtins = value?.builtins?.models ?? value?.models
  return Array.isArray(builtins) ? builtins.map(normalizeModel).filter(Boolean) : []
}

export function readCachedCatalog(stateDir) {
  const candidates = []
  if (stateDir) {
    candidates.push(path.join(stateDir, 'provider-model-catalog-v1.json'))
    const gateway = path.join(stateDir, 'model-gateway')
    try {
      for (const name of fs.readdirSync(gateway)) if (/^catalog-.*\.json$/i.test(name)) candidates.push(path.join(gateway, name))
    } catch { /* cache directory is optional */ }
  }
  const files = candidates.flatMap(file => {
    try { return [{ file, mtime: fs.statSync(file).mtimeMs }] } catch { return [] }
  }).sort((a, b) => b.mtime - a.mtime)
  for (const { file } of files) {
    try {
      const models = modelsFromCacheValue(JSON.parse(fs.readFileSync(file, 'utf8')))
      if (models.length) return { models, source: 'cache' }
    } catch { /* stale or partial cache: continue */ }
  }
  return {
    models: FALLBACK_MODELS.map(([id, name, contextWindow, maxTokens, input, reasoningEfforts]) => ({ id, name, contextWindow, maxTokens, input: [...input], reasoningEfforts: [...reasoningEfforts] })),
    source: 'builtin',
  }
}

export function readCachedModels(stateDir) { return readCachedCatalog(stateDir).models }

function wireHeaders(token, accept = 'application/json') {
  return {
    authorization: `Bearer ${token}`,
    clientType: CLIENT_TYPE,
    studioVersion: STUDIO_VERSION,
    clientVersion: STUDIO_VERSION,
    accept,
    'accept-encoding': 'gzip',
  }
}

export function catalogHeaders(token) { return wireHeaders(token) }
export function responseHeaders(token) {
  return { ...wireHeaders(token, 'text/event-stream, application/json'), 'content-type': 'application/json' }
}

export async function fetchCatalog(token, signal) {
  const { payload, response } = await requestJson(ASTUDIO_MODELS_URL, { headers: catalogHeaders(token), signal, timeoutMs: 15000, secrets: [token] })
  if (payload?.code !== undefined && payload.code !== 0 && payload.code !== '0') {
    throw httpError(response.status === 200 ? 400 : response.status, payload, response.headers, [token])
  }
  return modelsFromPayload(payload)
}

export async function fetchPointsBalance(session, signal) {
  const environment = String(process.env.ASTRON_DESKTOP_TARGET_ENV ?? 'production').trim().toLowerCase()
  const base = environment === 'pre' || environment === 'preproduction'
    ? 'https://pre-agent.xfyun.cn/xingchen-studio/'
    : environment === 'dev' || environment === 'develop' || environment === 'development'
      ? 'http://dev-agent.xfyun.cn/xingchen-studio/'
      : 'https://agent.xfyun.cn/xingchen-studio/'
  const cookies = [
    session.ssoSessionId ? `ssoSessionId=${session.ssoSessionId}` : null,
    session.ssoSessionId ? `sso_sessionid=${session.ssoSessionId}` : null,
    `account_id=${session.accountId}`,
    `token=${session.token}`,
  ].filter(Boolean).join('; ')
  const secrets = [session.accountId, session.token, session.ssoSessionId].filter(Boolean)
  const { payload, response } = await requestJson(new URL('points/balance', base), {
    headers: { accept: 'application/json', cookie: cookies },
    signal,
    timeoutMs: 15000,
    secrets,
  })
  if (payload?.flag !== true || payload?.code !== 0 || !payload.data || typeof payload.data !== 'object' || Array.isArray(payload.data)) {
    const authFailure = response.status === 401 || response.status === 403 || payload?.code === 1002 || payload?.code === 1005
    throw new AStudioError(authFailure ? 'AStudio 账号会话已失效，请在客户端重新登录。' : 'AStudio 点数余额接口返回异常。', authFailure ? 'AUTH' : 'BALANCE_UNAVAILABLE', { status: response.status })
  }
  const data = payload.data
  const required = ['totalAmount', 'totalBalance', 'memberTotal', 'memberBalance', 'buyTotal', 'buyBalance', 'activityTotal', 'activityBalance']
  if (required.some(key => !Number.isSafeInteger(data[key])) || ['totalAmount', 'memberTotal', 'buyTotal', 'activityTotal'].some(key => data[key] < 0)) {
    throw new AStudioError('AStudio 点数余额响应字段异常。', 'MALFORMED_RESPONSE')
  }
  const optional = ['sparkTotalAmount', 'sparkTotalBalance', 'sparkMemberTotal', 'sparkMemberBalance', 'sparkActivityTotal', 'sparkActivityBalance']
  for (const key of optional) if (data[key] !== undefined && (!Number.isSafeInteger(data[key]) || /Total$/.test(key) && data[key] < 0)) {
    throw new AStudioError('AStudio 星火点数响应字段异常。', 'MALFORMED_RESPONSE')
  }
  return Object.fromEntries([...required, ...optional].filter(key => data[key] !== undefined).map(key => [key, data[key]]))
}

export function toDshModel(provider, model) {
  return {
    provider,
    id: model.id,
    name: model.name,
    ...(model.description ? { description: model.description } : {}),
    inputModalities: model.input,
    ...(model.badge ? { badge: model.badge } : {}),
  }
}

export function toResolvedModel(provider, model) {
  const info = toDshModel(provider, model)
  return {
    ...info,
    ...(model.contextWindow ? { context: { contextWindow: model.contextWindow } } : {}),
    ...(model.maxTokens ? { defaultMaxTokens: Math.min(model.maxTokens, DEFAULT_OUTPUT_CAP) } : {}),
    ...(model.reasoningEfforts?.length ? { reasoning: { efforts: model.reasoningEfforts.map(id => ({ id, name: id })), ...(model.defaultEffort ? { defaultEffort: model.defaultEffort } : {}) } } : {}),
  }
}

export { FALLBACK_MODELS }
