import { randomUUID } from 'node:crypto'

/** Serializable failure facts survive DSH's cross-package adapter boundary. */
export class AStudioError extends Error {
  constructor(message, code, details = {}) {
    super(message)
    this.name = 'AStudioError'
    this.code = code
    this.failure = Object.freeze({ ...details, message, code })
  }
}

export function redact(value, secrets = []) {
  let text = String(value ?? '')
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length >= 6) text = text.split(secret).join('[redacted]')
  }
  return text
    .replace(/Bearer\s+[^\s"'<>]+/gi, 'Bearer [redacted]')
    .replace(/\b(?:sk-|eyJ)[A-Za-z0-9_./+=-]{16,}/g, '[redacted]')
    .replace(/((?:api[_-]?key|access[_-]?token|refresh[_-]?token|authorization|cookie)["']?\s*[:=]\s*["']?)[^\s,"'}]+/gi, '$1[redacted]')
    .slice(0, 700)
}

export function abortError(signal) {
  return new AStudioError(
    signal?.reason?.name === 'TimeoutError' ? 'AStudio 请求超时。' : 'AStudio 请求已取消。',
    signal?.reason?.name === 'TimeoutError' ? 'TIMEOUT' : 'ABORTED',
  )
}

export function checkAbort(signal) {
  if (signal?.aborted) throw abortError(signal)
}

export function httpError(status, payload, headers, secrets = []) {
  const detail = payload?.error?.message ?? payload?.message ?? payload?.error?.code ?? `HTTP ${status}`
  const description = typeof detail === 'string' ? detail : JSON.stringify(detail)
  const typeText = `${payload?.error?.type ?? ''} ${payload?.type ?? ''}`
  const codeText = `${typeText} ${payload?.error?.code ?? ''} ${description}`
  let code = `HTTP_${status}`
  if (status === 401 || status === 403 || /permission_error|unauthorized|forbidden|authentication/i.test(typeText)) code = 'AUTH'
  else if (status === 402 || /insufficient[_ -](?:quota|balance|credit)|quota[_ -](?:exceeded|exhausted)|余额不足|积分不足/i.test(codeText)) code = 'QUOTA'
  else if (status === 429 || /rate[_ -](?:limit|limited)|too many requests|频率限制|请求过于频繁/i.test(codeText) || /rate_limit_error/i.test(typeText)) code = 'RATE_LIMIT'
  else if (/context.{0,30}(?:exceed|overflow|too long|limit)|maximum context|上下文.{0,15}(?:超|长)/i.test(codeText)) code = 'CONTEXT_WINDOW_EXCEEDED'
  else if (status >= 500 || /api_error|overloaded_error/i.test(typeText)) code = 'SERVER'
  else if (status === 400 || status === 413 || /invalid_request_error/i.test(typeText)) code = 'INVALID_REQUEST'
  const facts = { status }
  const retry = headers?.get?.('retry-after')
  const delay = retry ? (/^\d+(?:\.\d+)?$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now()) : 0
  if (Number.isFinite(delay) && delay > 0) facts.providerRetryAfterMs = delay
  const requestId = headers?.get?.('x-request-id') ?? headers?.get?.('request-id')
  if (requestId) facts.requestId = requestId
  return new AStudioError(`AStudio HTTP ${status}：${redact(description, secrets)}`, code, facts)
}

/** SSE records, including CR/LF boundaries and UTF-8 characters split across packets. */
export async function* parseSse(body, { signal, maxEventBytes = 8 * 1024 * 1024 } = {}) {
  if (!body) throw new AStudioError('AStudio 返回的响应没有数据流。', 'EMPTY_RESPONSE')
  const decoder = new TextDecoder()
  let line = ''
  let data = []
  let event = ''
  let eventBytes = 0
  let afterCR = false
  let first = true
  const consume = (text) => {
    const records = []
    for (const char of text) {
      if (first) { first = false; if (char === '\uFEFF') continue }
      if (afterCR) { afterCR = false; if (char === '\n') continue }
      if (char === '\n' || char === '\r') {
        if (line === '') {
          if (data.length) records.push({ event, data: data.join('\n') })
          data = []; event = ''; eventBytes = 0
        } else if (!line.startsWith(':')) {
          const colon = line.indexOf(':')
          const field = colon < 0 ? line : line.slice(0, colon)
          let value = colon < 0 ? '' : line.slice(colon + 1)
          if (value.startsWith(' ')) value = value.slice(1)
          if (field === 'data') data.push(value)
          else if (field === 'event') event = value
        }
        line = ''
        afterCR = char === '\r'
      } else {
        line += char
        eventBytes += char.length > 1 ? 4 : char.charCodeAt(0) > 127 ? 3 : 1
        if (eventBytes > maxEventBytes) throw new AStudioError('AStudio 单条流事件超过大小上限。', 'MALFORMED_RESPONSE')
      }
    }
    return records
  }
  try {
    for await (const bytes of body) {
      checkAbort(signal)
      for (const record of consume(typeof bytes === 'string' ? bytes : decoder.decode(bytes, { stream: true }))) yield record
    }
    checkAbort(signal)
    for (const record of consume(decoder.decode() + '\n\n')) yield record
  } catch (error) {
    if (signal?.aborted) throw abortError(signal)
    throw error
  } finally {
    // Terminal completion, consumer break, or throw must all release the underlying network stream.
    if (typeof body?.destroy === 'function') body.destroy()
    else if (typeof body?.return === 'function') { try { await body.return() } catch {} }
  }
}

export function parseEventJson(record) {
  try { return JSON.parse(record.data) }
  catch { throw new AStudioError('AStudio 返回了格式异常的 JSON 流事件。', 'MALFORMED_RESPONSE') }
}

export function callId() { return `astudio_${randomUUID().replaceAll('-', '')}` }
