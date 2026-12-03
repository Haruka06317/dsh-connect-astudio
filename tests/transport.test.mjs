import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'
import { requestJson, requestSse, setAttributionHeaders } from '../lib/network.js'
import { AStudioError, httpError, parseSse } from '../lib/protocol.js'
import { responseChunks, toResponseBody } from '../lib/responses.js'

const TOKEN = 'synthetic-token-abcdefghijkl'
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

async function until(predicate, ms = 2000) {
  const start = Date.now()
  while (Date.now() - start < ms) { if (predicate()) return true; await sleep(25) }
  return predicate()
}

/** Loopback-only fixture server; every socket is tracked so stream-release can be observed. */
async function serve(handler) {
  const sockets = new Set()
  const server = http.createServer((req, res) => handler(req, res, server))
  server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)) })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${server.address().port}/fixture`
  return { url, sockets, close: () => new Promise(resolve => { for (const s of sockets) s.destroy(); server.close(resolve) }) }
}

async function failureOf(promise) {
  try { await promise; return null }
  catch (error) { return error }
}

function memoryBody(frames, state = {}) {
  let index = 0
  const body = (async function* () {
    try {
      while (index < frames.length) yield frames[index++]
      for (;;) { state.hung = true; await sleep(5) }
    } finally { state.released = true }
  })()
  return { state, body }
}

function memoryResponse(frames, state = {}) {
  const wrapped = memoryBody(frames, state)
  return { status: 200, headers: new Headers({ 'x-request-id': 'req-memory-1' }), body: wrapped.body, state: wrapped.state }
}

test('gzip response bodies decode into JSON payloads', async () => {
  const server = await serve((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip' })
    res.end(gzipSync(Buffer.from(JSON.stringify({ models: ['a'] }), 'utf8')))
  })
  try {
    const { payload } = await requestJson(server.url, { secrets: [TOKEN] })
    assert.deepEqual(payload, { models: ['a'] })
  } finally { await server.close() }
})

test('gzip SSE stream projects through responseChunks', async () => {
  const frames = Buffer.from([
    'data: {"type":"response.output_item.added","output_index":0,"item":{"type":"message","content":[]}}\n\n',
    'data: {"type":"response.output_text.delta","output_index":0,"delta":"hi"}\n\n',
    'data: {"type":"response.completed","response":{"output":[{"type":"message","content":[{"type":"output_text","text":"hi"}]}]}}\n\n',
  ].join(''), 'utf8')
  const gz = gzipSync(frames)
  const server = await serve(async (req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'content-encoding': 'gzip' })
    // split mid-gzip-block to exercise the pipe through chunked transfer
    res.write(gz.subarray(0, 9)); await sleep(15); res.end(gz.subarray(9))
  })
  try {
    const response = await requestSse(server.url, { secrets: [TOKEN] })
    const chunks = []
    for await (const chunk of responseChunks(response, { secrets: [TOKEN] })) chunks.push(chunk)
    assert.ok(chunks.some(c => c.type === 'text' || c.type === 'text-delta'))
    assert.equal(chunks.at(-1).type, 'finish')
  } finally { await server.close() }
})

test('corrupt gzip bytes fail as structured MALFORMED_RESPONSE', async () => {
  const server = await serve((req, res) => {
    res.writeHead(200, { 'content-encoding': 'gzip' })
    res.end(Buffer.from([0x00, 0x11, 0x22, 0x33, 0xff, 0xee, 0xdd]))
  })
  const error = await failureOf(requestJson(server.url, { secrets: [TOKEN] })).finally(() => server.close())
  assert.ok(error instanceof AStudioError)
  assert.equal(error.code, 'MALFORMED_RESPONSE')
})

test('unsupported content-encoding fails structurally before consuming the body', async () => {
  const server = await serve((req, res) => {
    res.writeHead(200, { 'content-encoding': 'br' })
    res.end('x')
  })
  const error = await failureOf(requestJson(server.url, { secrets: [TOKEN] })).finally(() => server.close())
  assert.equal(error.code, 'MALFORMED_RESPONSE')
  assert.match(error.failure.message, /压缩编码/)
})

test('mid-stream socket kill surfaces retryable STREAM_CLOSED', async () => {
  const server = await serve((req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write('data: {"type":"response.output_text.delta","delta":"hi"}\n\n')
    setTimeout(() => res.socket?.destroy(), 30)
  })
  try {
    const response = await requestSse(server.url, { headers: { authorization: `Bearer ${TOKEN}` }, secrets: [TOKEN] })
    const error = await failureOf((async () => { for await (const record of parseSse(response.body)) assert.ok(record) })())
    assert.ok(error instanceof AStudioError)
    assert.equal(error.code, 'STREAM_CLOSED')
    assert.equal(error.failure.code, 'STREAM_CLOSED')
  } finally { await server.close() }
})

test('cancelling during connect reports ABORTED without retry semantics', async () => {
  const server = await serve(() => {})
  try {
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 40)
    const error = await failureOf(requestJson(server.url, { signal: controller.signal, secrets: [TOKEN] }))
    assert.equal(error.code, 'ABORTED')
    assert.equal(error.failure.code, 'ABORTED')
  } finally { await server.close() }
})

test('aborting mid-body stream reports ABORTED and releases the socket', async () => {
  const server = await serve((req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write('data: {"type":"response.output_text.delta","delta":"one"}\n\n')
  })
  try {
    const controller = new AbortController()
    const response = await requestSse(server.url, { signal: controller.signal, secrets: [TOKEN] })
    const seen = []
    const error = await failureOf((async () => {
      for await (const record of parseSse(response.body, { signal: controller.signal })) {
        seen.push(record)
        controller.abort()
      }
    })())
    assert.equal(seen.length, 1)
    assert.equal(error.code, 'ABORTED')
    assert.ok(await until(() => server.sockets.size === 0), 'socket must close after abort')
  } finally { await server.close() }
})

test('silent connect fails as TIMEOUT near the configured deadline', async () => {
  const server = await serve(() => {})
  try {
    const start = Date.now()
    const error = await failureOf(requestJson(server.url, { timeoutMs: 300, secrets: [TOKEN] }))
    assert.equal(error.code, 'TIMEOUT')
    assert.ok(Date.now() - start < 2000)
  } finally { await server.close() }
})

test('parked body stream trips the inactivity watchdog as TIMEOUT', async () => {
  const server = await serve((req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write('data: {"type":"response.output_text.delta","delta":"one"}\n\n')
  })
  try {
    const response = await requestSse(server.url, { timeoutMs: 20000, bodyIdleMs: 1000, secrets: [TOKEN] })
    const error = await failureOf((async () => { for await (const record of parseSse(response.body)) assert.ok(record) })())
    assert.equal(error.code, 'TIMEOUT')
    assert.match(error.failure.message, /长时间没有输出/)
  } finally { await server.close() }
})

test('settled requests remove their abort listeners', async () => {
  const server = await serve((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}') })
  try {
    const controller = new AbortController()
    const signal = controller.signal
    let added = 0, removed = 0
    const add = signal.addEventListener.bind(signal)
    const remove = signal.removeEventListener.bind(signal)
    signal.addEventListener = (...args) => { added++; return add(...args) }
    signal.removeEventListener = (...args) => { removed++; return remove(...args) }
    for (let i = 0; i < 5; i++) await requestJson(server.url, { signal, timeoutMs: 5000, secrets: [TOKEN] })
    assert.ok(added > 0)
    assert.ok(await until(() => added === removed), `abort listeners leaked: added=${added} removed=${removed}`)
  } finally { await server.close() }
})

test('breaking out of the stream consumer releases the socket', async () => {
  const server = await serve((req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write('data: {"type":"response.output_text.delta","delta":"first"}\n\n')
  })
  try {
    const response = await requestSse(server.url, { secrets: [TOKEN] })
    for await (const record of parseSse(response.body)) { assert.ok(record.data); break }
    assert.ok(await until(() => server.sockets.size === 0), 'socket must close after consumer break')
  } finally { await server.close() }
})

test('parseSse releases plain async-generator bodies on terminal break', async () => {
  const response = memoryResponse([
    'data: {"type":"response.output_text.delta","delta":"hi"}\n\n',
    'data: [DONE]\n\n',
  ])
  const error = await failureOf((async () => { for await (const r of responseChunks(response, { secrets: [TOKEN] })) assert.ok(r) })())
  assert.equal(error.code, 'STREAM_CLOSED', 'DONE without response.completed is truncated output')
  assert.equal(response.state.released, true)
})

test('responseChunks completes on terminal event and releases the body', async () => {
  const response = memoryResponse([
    'data: {"type":"response.output_item.added","output_index":0,"item":{"type":"message","content":[]}}\n\n',
    'data: {"type":"response.output_text.delta","output_index":0,"delta":"hello"}\n\n',
    'data: {"type":"response.completed","response":{"output":[{"type":"message","content":[{"type":"output_text","text":"hello"}]}],"usage":{"input_tokens":3,"output_tokens":2}}}\n\n',
  ])
  const chunks = []
  for await (const chunk of responseChunks(response, { secrets: [TOKEN] })) chunks.push(chunk)
  assert.equal(chunks.at(-1).type, 'finish')
  assert.equal(chunks.at(-1).reason.kind, 'stop')
  assert.equal(response.state.released, true)
})

test('empty 2xx JSON body reports EMPTY_RESPONSE', async () => {
  const server = await serve((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('') })
  const error = await failureOf(requestJson(server.url, { secrets: [TOKEN] })).finally(() => server.close())
  assert.equal(error.code, 'EMPTY_RESPONSE')
})

test('unparsable 2xx bodies echo a redacted excerpt, never the credential', async () => {
  const server = await serve((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(`{"broken": ${TOKEN}`)
  })
  const error = await failureOf(requestJson(server.url, { secrets: [TOKEN] })).finally(() => server.close())
  assert.equal(error.code, 'MALFORMED_RESPONSE')
  assert.ok(!error.message.includes(TOKEN))
  assert.match(error.message, /\[redacted\]/)
})

test('non-2xx responses map through httpError with redaction and retry facts', async () => {
  const server = await serve((req, res) => {
    res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '2', 'x-request-id': 'req-77' })
    res.end(JSON.stringify({ error: { type: 'rate_limit_error', message: `slow down ${TOKEN}` } }))
  })
  const error = await failureOf(requestJson(server.url, { secrets: [TOKEN] })).finally(() => server.close())
  assert.equal(error.code, 'RATE_LIMIT')
  assert.equal(error.failure.providerRetryAfterMs, 2000)
  assert.equal(error.failure.requestId, 'req-77')
  assert.ok(!error.message.includes(TOKEN))
})

test('resolveImage gaps fail with explicit UNSUPPORTED_CONTENT instead of TypeError', async () => {
  const imageMessage = { id: 'u1', role: 'user', content: [{ type: 'image', attachment: { id: 'att-1' } }] }
  const base = { provider: 'astudio', model: 'm1', messages: [imageMessage] }
  for (const [name, resolveImage] of [
    ['undefined result', async () => undefined],
    ['missing mediaType', async () => ({ data: Buffer.from([1]) })],
    ['missing data', async () => ({ mediaType: 'image/png' })],
  ]) {
    const error = await failureOf(toResponseBody(base, resolveImage))
    assert.ok(error instanceof AStudioError, name)
    assert.equal(error.code, 'UNSUPPORTED_CONTENT', name)
  }
  const noResolver = await failureOf(toResponseBody(base, undefined))
  assert.equal(noResolver.code, 'UNSUPPORTED_CONTENT')
})

test('tool images project into function_call_output with call_id and original order', async () => {
  const call = { role: 'tool', toolCallId: 'call-shot', content: [
    { type: 'text', text: 'screenshot taken' },
    { type: 'image', attachment: { id: 'att-9' } },
  ] }
  const resolveImage = async () => ({ mediaType: 'image/png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47]) })
  const body = await toResponseBody({ provider: 'astudio', model: 'm1', messages: [call] }, resolveImage)
  const item = body.input.find(entry => entry.type === 'function_call_output')
  assert.equal(item.call_id, 'call-shot')
  assert.deepEqual(item.output.map(part => part.type), ['input_text', 'input_image'])
  assert.equal(item.output[0].text, 'screenshot taken')
  assert.match(item.output[1].image_url, /^data:image\/png;base64,/)
})

test('unresolvable tool image fails explicitly instead of dropping silently', async () => {
  const call = { role: 'tool', toolCallId: 'call-shot', content: [{ type: 'image', attachment: { id: 'att-9' } }] }
  const error = await failureOf(toResponseBody({ provider: 'astudio', model: 'm1', messages: [call] }, async () => undefined))
  assert.equal(error.code, 'UNSUPPORTED_CONTENT')
})

test('httpError matches the reference classification priorities', async () => {
  const headers = new Headers()
  assert.equal(httpError(400, { error: { type: 'invalid_request_error', message: 'bad param' } }, headers).code, 'INVALID_REQUEST')
  assert.equal(httpError(413, { message: 'payload too large' }, headers).code, 'INVALID_REQUEST')
  assert.equal(httpError(200, { error: { type: 'api_error', message: 'oops' } }, headers).code, 'SERVER')
  assert.equal(httpError(403, { error: { type: 'permission_error', message: 'denied' } }, headers).code, 'AUTH')
  assert.equal(httpError(503, { message: 'overloaded' }, headers).code, 'SERVER')
  assert.equal(httpError(404, { message: 'no route' }, headers).code, 'HTTP_404')
})

// Every outbound request must carry the harness identity; it fails silently when missed, so the wire layer is
// asserted here rather than trusted. The builder is injected by apply() because this layer must stay offline.
test('outbound requests carry the injected attribution headers and keep caller headers authoritative', async () => {
  const seen = []
  const server = await serve((req, res) => {
    seen.push(req.headers)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end('{"ok":true}')
  })
  try {
    setAttributionHeaders(() => ({ 'user-agent': 'deepseek-harness/9.9.9 (+fixture)' }))
    await requestJson(server.url, { headers: { accept: 'application/json', 'user-agent': 'caller-wins' } })
    assert.equal(seen[0]['user-agent'], 'caller-wins', 'an explicit caller header still wins')
    assert.equal(seen[0].accept, 'application/json')
    await requestJson(server.url)
    assert.match(seen[1]['user-agent'], /deepseek-harness/, 'the attribution header is present when the caller sets none')
  } finally {
    setAttributionHeaders(undefined)
    await server.close()
  }
})

test('a throwing or absent attribution builder never breaks a request', async () => {
  const server = await serve((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}') })
  try {
    setAttributionHeaders(undefined)
    assert.deepEqual((await requestJson(server.url)).payload, { ok: true }, 'unset builder')
    setAttributionHeaders(() => { throw new Error('boom') })
    assert.deepEqual((await requestJson(server.url)).payload, { ok: true }, 'throwing builder')
  } finally {
    setAttributionHeaders(undefined)
    await server.close()
  }
})

// Forwarding a gateway's declared max output verbatim eats DSH's compaction headroom.
test('resolveModel caps the default output at the shared ceiling', async () => {
  const { DEFAULT_OUTPUT_CAP, toResolvedModel } = await import('../lib/catalog.js')
  assert.equal(toResolvedModel('astudio', { id: 'x', name: 'x', maxTokens: 100000 }).defaultMaxTokens, DEFAULT_OUTPUT_CAP)
  assert.equal(toResolvedModel('astudio', { id: 'y', name: 'y', maxTokens: 500 }).defaultMaxTokens, 500, 'a smaller declared cap is left alone')
  assert.ok(DEFAULT_OUTPUT_CAP <= 32768)
})
