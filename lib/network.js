import https from 'node:https'
import http from 'node:http'
import { createGunzip } from 'node:zlib'
import { Readable } from 'node:stream'
import { AStudioError, abortError, httpError, redact } from './protocol.js'

/** timeoutMs bounds connect + headers; the body phase gets a per-chunk inactivity watchdog capped here. */
const BODY_IDLE_CAP_MS = 120000

/**
 * Attribution identity, injected once from `apply()`.
 *
 * Every outbound provider request must carry `user-agent: deepseek-harness/<version>`; omitting it is a
 * compliance gap rather than a functional one, so it fails silently and is easy to forget. The official
 * builder lives in `@deepseek-ai/dsh-llm`, which this wire layer deliberately does not import (see
 * runtime.js), so the host hands it over and the tests keep running offline with an empty object.
 */
let attribution = () => ({})
export function setAttributionHeaders(builder) {
  attribution = typeof builder === 'function' ? builder : () => ({})
}
function attributionSnapshot() {
  try {
    const value = attribution()
    return value !== null && typeof value === 'object' ? value : {}
  } catch { return {} }
}

function responseHeaders(headers) {
  const normalized = {}
  for (const [key, value] of Object.entries(headers ?? {})) if (value !== undefined) normalized[key] = Array.isArray(value) ? value.join(', ') : String(value)
  return new Headers(normalized)
}

function connectFailure(error, { signal, secrets, timedOut }) {
  if (error instanceof AStudioError) return error
  if (signal?.aborted) return abortError(signal)
  if (timedOut) return new AStudioError('AStudio 请求超时。', 'TIMEOUT')
  return new AStudioError(`AStudio 连接失败：${redact(error?.message ?? 'unknown transport error', secrets)}`, 'TRANSPORT')
}

function bodyFailure(error, { signal, secrets }) {
  if (error instanceof AStudioError) return error
  if (signal?.aborted) return abortError(signal)
  if (error?.code === 'ASTUDIO_IDLE_TIMEOUT') return new AStudioError('AStudio 数据流长时间没有输出。', 'TIMEOUT')
  if (/^Z_|header|deflate|zlib/i.test(`${error?.code ?? ''} ${error?.message ?? ''}`)) return new AStudioError(`AStudio 返回体解压失败：${redact(error?.message ?? '', secrets)}`, 'MALFORMED_RESPONSE')
  return new AStudioError(`AStudio 数据流意外中断：${redact(error?.message ?? 'connection lost', secrets)}`, 'STREAM_CLOSED')
}

/** Body stream with structured failures, an inactivity deadline, and guaranteed release on end / error / consumer break. */
function guardedBody(res, gunzip, { signal, secrets, idleMs, release }) {
  const source = gunzip ?? res
  const iterator = source[Symbol.asyncIterator]()
  res.on('error', () => {})
  if (gunzip) {
    gunzip.on('error', () => {})
    res.on('error', (error) => { if (!gunzip.destroyed) gunzip.destroy(error) })
  }
  let consumerDone = false
  const stream = Readable.from((async function* () {
    try {
      for (;;) {
        if (signal?.aborted) throw abortError(signal)
        let timer
        const next = iterator.next()
        next.catch(() => {})
        try {
          const step = await Promise.race([next, new Promise((_, reject) => {
            timer = setTimeout(() => reject(Object.assign(new Error('ASTUDIO_IDLE_TIMEOUT'), { code: 'ASTUDIO_IDLE_TIMEOUT' })), idleMs)
            if (timer.unref) timer.unref()
          })])
          if (step.done) return
          yield step.value
        } catch (error) {
          // Consumer already tore the stream down: the race loser's rejection is an artifact of our own destroy, not a failure.
          if (consumerDone) return
          throw bodyFailure(error, { signal, secrets })
        } finally {
          clearTimeout(timer)
        }
      }
    } finally {
      releaseStream()
    }
  })(), { objectMode: true })
  // The generator may be parked on `await race(...)` when the consumer breaks; Readable.from queues its return() until that
  // await settles, which never happens while the source is silent. Release synchronously on destroy, before that queue stalls.
  const nativeDestroy = stream.destroy
  stream.destroy = function (error) { releaseStream(); return nativeDestroy.call(this, error) }
  stream.once('close', releaseStream)
  return stream

  function releaseStream() {
    if (releaseStream.done) return
    releaseStream.done = true
    consumerDone = true
    if (!source.destroyed) source.destroy()
    if (!res.destroyed) res.destroy()
    // A keep-alive agent parks the socket when only the message is destroyed; an unfinished stream must kill the connection.
    if (!res.readableEnded && res.socket && !res.socket.destroyed) res.socket.destroy()
    release()
  }
}

function requestRaw(url, { method = 'GET', headers = {}, body, rawBody, signal, timeoutMs = 30000, bodyIdleMs, secrets = [] } = {}) {
  return new Promise((resolve, reject) => {
    let target
    try { target = new URL(url) } catch { reject(new AStudioError(`AStudio endpoint 格式异常：${String(url)}`, 'INVALID_CONFIG')); return }
    const payload = rawBody !== undefined
      ? Buffer.from(rawBody)
      : body === undefined ? undefined : Buffer.from(JSON.stringify(body), 'utf8')
    const transport = target.protocol === 'http:' ? http : https
    let active
    let timedOut = false
    let released = false
    let bodyHandedOff = false
    const idle = Math.max(1000, Number.isFinite(bodyIdleMs) && bodyIdleMs > 0 ? Math.min(bodyIdleMs, BODY_IDLE_CAP_MS) : Math.min(timeoutMs, BODY_IDLE_CAP_MS))
    const abort = () => { if (active && !active.destroyed) active.destroy(abortError(signal)) }
    const release = () => {
      if (released) return
      released = true
      if (signal) signal.removeEventListener('abort', abort)
      clearTimeout(deadline)
    }
    const req = transport.request({
      hostname: target.hostname,
      port: target.port || (target.protocol === 'http:' ? 80 : 443),
      path: `${target.pathname}${target.search}`,
      method,
      // Attribution first so a caller header can still win an explicit conflict; content-length last so it
      // always matches the bytes actually written.
      headers: { ...attributionSnapshot(), ...headers, ...(payload ? { 'content-length': String(payload.byteLength) } : {}) },
      family: 4,
      timeout: timeoutMs,
    }, (res) => {
      clearTimeout(deadline)
      req.setTimeout(0)
      let headersView
      try { headersView = responseHeaders(res.headers) }
      catch (error) { res.on('error', () => {}); res.resume(); release(); reject(new AStudioError(`AStudio 返回了无法解析的响应头：${redact(error?.message, secrets)}`, 'MALFORMED_RESPONSE')); return }
      const response = { status: res.statusCode ?? 0, headers: headersView, body: undefined }
      active = res
      // Body is now the live resource: release on its close so an early req close cannot drop the abort listener mid-stream.
      res.once('close', release)
      const encoding = res.headers['content-encoding']?.trim().toLowerCase()
      if (encoding && encoding !== 'gzip' && encoding !== 'identity') {
        res.destroy()
        release()
        reject(new AStudioError(`AStudio 返回了不支持的压缩编码：${encoding}`, 'MALFORMED_RESPONSE', { status: response.status }))
        return
      }
      const gunzip = encoding === 'gzip' ? createGunzip() : undefined
      if (gunzip) res.pipe(gunzip)
      response.body = guardedBody(res, gunzip, {
        signal,
        secrets,
        idleMs: idle,
        release: () => { if (gunzip && !gunzip.destroyed) gunzip.destroy(); release() },
      })
      bodyHandedOff = true
      resolve(response)
    })
    active = req
    // A headers deadline independent of the socket idle timer: an accepted-but-silent connect must still fail as TIMEOUT.
    const deadline = setTimeout(() => { timedOut = true; req.destroy(new AStudioError('AStudio 请求超时。', 'TIMEOUT')) }, timeoutMs)
    if (deadline.unref) deadline.unref()
    req.once('error', (error) => { release(); reject(connectFailure(error, { signal, secrets, timedOut })) })
    // Only release on request close while the response is still pending; once handed off, the body owns release.
    req.once('close', () => { if (!bodyHandedOff) release() })
    req.once('timeout', () => { timedOut = true; req.destroy(new AStudioError('AStudio 请求超时。', 'TIMEOUT')) })
    if (signal) {
      if (signal.aborted) { abort(); return }
      signal.addEventListener('abort', abort, { once: true })
    }
    if (payload) req.write(payload)
    req.end()
  })
}

async function readBytes(stream, limit = 16 * 1024 * 1024) {
  const chunks = []
  let size = 0
  for await (const chunk of stream) {
    size += chunk.length
    if (size > limit) throw new AStudioError('AStudio 返回体超过大小上限。', 'MALFORMED_RESPONSE')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

export async function requestJson(url, options = {}) {
  const response = await requestRaw(url, options)
  const bytes = await readBytes(response.body)
  const text = bytes.toString('utf8')
  const ok = response.status >= 200 && response.status < 300
  let payload
  try { payload = JSON.parse(text) }
  catch {
    if (ok && !text.trim()) throw new AStudioError('AStudio 返回了空响应。', 'EMPTY_RESPONSE', { status: response.status })
    if (ok) throw new AStudioError(`AStudio 返回了格式异常的 JSON：${redact(text.slice(0, 200), options.secrets)}`, 'MALFORMED_RESPONSE', { status: response.status })
    payload = { message: text.slice(0, 400) || `HTTP ${response.status}` }
  }
  if (!ok) throw httpError(response.status, payload, response.headers, options.secrets)
  return { response, payload }
}

export async function requestSse(url, options = {}) {
  const response = await requestRaw(url, options)
  if (response.status < 200 || response.status >= 300) {
    const bytes = await readBytes(response.body)
    let payload
    try { payload = JSON.parse(bytes.toString('utf8')) } catch { payload = { message: bytes.toString('utf8').slice(0, 400) } }
    throw httpError(response.status, payload, response.headers, options.secrets)
  }
  return response
}

export { requestRaw, readBytes }
