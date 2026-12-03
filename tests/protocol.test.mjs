import assert from 'node:assert/strict'
import test from 'node:test'

import {
  AStudioError,
  abortError,
  httpError,
  parseEventJson,
  parseSse,
  redact,
} from '../lib/protocol.js'
import { openAiChunks, toBody, toMessages } from '../lib/openai.js'

const encoder = new TextEncoder()

async function* chunksOf(chunks) {
  yield* chunks
}

function responseFromFrames(frames, { status = 200, headers = new Headers() } = {}) {
  const bytes = encoder.encode(frames.join('') + 'data: [DONE]\n\n')
  return { status, headers, body: chunksOf([bytes]) }
}

function dataFrame(value) {
  return `data: ${JSON.stringify(value)}\n\n`
}

async function collect(iterable) {
  const result = []
  for await (const value of iterable) result.push(value)
  return result
}

async function assertCode(promise, code) {
  await assert.rejects(promise, error => {
    assert.ok(error instanceof AStudioError)
    assert.equal(error.code, code)
    assert.equal(error.failure.code, code)
    assert.ok(Object.isFrozen(error.failure))
    return true
  })
}

function assertDshStreamContract(chunks) {
  const started = new Map()
  const ended = new Set()
  let sawFinish = false
  let sawUsage = false

  for (const chunk of chunks) {
    assert.equal(sawFinish, false, 'finish must be the final chunk')
    if (chunk.type === 'block-start') {
      assert.equal(started.has(chunk.index), false, `block ${chunk.index} started twice`)
      started.set(chunk.index, chunk.blockType)
    } else if (chunk.type === 'text-delta' || chunk.type === 'reasoning-delta') {
      assert.equal(started.has(chunk.index), true, `delta for unopened block ${chunk.index}`)
      assert.equal(started.get(chunk.index), chunk.type === 'text-delta' ? 'text' : 'reasoning')
    } else if (chunk.type === 'tool-call-delta') {
      assert.equal(started.get(chunk.index), 'tool-call', `tool delta for unopened block ${chunk.index}`)
      assert.equal(typeof chunk.argumentsDelta, 'string', 'tool argument fragments remain raw strings')
    } else if (chunk.type === 'block-end') {
      assert.equal(started.has(chunk.index), true, `block ${chunk.index} ended before start`)
      assert.equal(ended.has(chunk.index), false, `block ${chunk.index} ended twice`)
      assert.equal(chunk.block.type, started.get(chunk.index))
      ended.add(chunk.index)
    } else if (chunk.type === 'usage') {
      sawUsage = true
    } else if (chunk.type === 'finish') {
      sawFinish = true
    }
  }

  assert.equal(sawFinish, true, 'stream must finish')
  assert.deepEqual([...ended].sort((a, b) => a - b), [...started.keys()].sort((a, b) => a - b), 'every block-start must have one block-end')
  if (sawUsage) assert.ok(chunks.findIndex(chunk => chunk.type === 'usage') < chunks.findIndex(chunk => chunk.type === 'finish'))
  assert.deepEqual([...started.keys()].sort((a, b) => a - b), [...started.keys()].sort((a, b) => a - b).map((_, index) => index), 'block indexes start at zero and increase in first-seen order')
}

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child)
    Object.freeze(value)
  }
  return value
}

test('SSE parser decodes UTF-8 split at every byte boundary', async () => {
  const wire = '\uFEFFdata: {"text":"汉字🙂 café"}\n\n'
  const bytes = encoder.encode(wire)
  const oneByteAtATime = Array.from(bytes, byte => Uint8Array.of(byte))

  assert.deepEqual(await collect(parseSse(chunksOf(oneByteAtATime))), [
    { event: '', data: '{"text":"汉字🙂 café"}' },
  ])
})

test('SSE parser handles CRLF, bare CR, multiline data, comments, and event fields', async () => {
  const wire = [
    ': heartbeat ignored\r\n',
    'event: update\r\n',
    'data: first\r\n',
    'data: second\r\n',
    'id: ignored\r\n',
    '\r\n',
    ': another comment\r',
    'data: third\r',
    'data: fourth\r',
    '\r',
    'event: no-data\r',
    '\r',
  ].join('')

  assert.deepEqual(await collect(parseSse(chunksOf([encoder.encode(wire)]))), [
    { event: 'update', data: 'first\nsecond' },
    { event: '', data: 'third\nfourth' },
  ])
})

test('OpenAI stream separates reasoning and answer into complete DSH blocks', async () => {
  const response = responseFromFrames([
    dataFrame({ choices: [{ index: 0, delta: { reasoning_content: '先分析' } }] }),
    dataFrame({ choices: [{ index: 0, delta: { reasoning_content: '再归纳' } }] }),
    dataFrame({ choices: [{ index: 0, delta: { content: '结论' } }] }),
    dataFrame({ choices: [], usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 } }),
  ])
  const chunks = await collect(openAiChunks(response))

  assertDshStreamContract(chunks)
  assert.deepEqual(chunks.filter(chunk => chunk.type === 'block-start'), [
    { type: 'block-start', index: 0, blockType: 'reasoning' },
    { type: 'block-start', index: 1, blockType: 'text' },
  ])
  assert.deepEqual(chunks.filter(chunk => chunk.type === 'block-end').map(chunk => chunk.block), [
    { type: 'reasoning', text: '先分析再归纳' },
    { type: 'text', text: '结论' },
  ])
  assert.deepEqual(chunks.at(-2), { type: 'usage', usage: { inputTokens: 11, outputTokens: 7, totalTokens: 18 } })
  assert.deepEqual(chunks.at(-1), { type: 'finish', reason: { kind: 'stop' } })
})

test('OpenAI stream keeps interleaved tool-call names and raw argument fragments separate', async () => {
  const response = responseFromFrames([
    dataFrame({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call-read', function: { name: 'read_', arguments: '{"path":' } }] } }] }),
    dataFrame({ choices: [{ index: 0, delta: { tool_calls: [{ index: 1, id: 'call-search', function: { name: 'search', arguments: '{"query":"' } }] } }] }),
    dataFrame({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { name: 'file', arguments: '"README.md"}' } }] } }] }),
    dataFrame({ choices: [{ index: 0, delta: { tool_calls: [{ index: 1, function: { arguments: 'adapter docs"}' } }] } }] }),
    dataFrame({ choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] }),
  ])
  const chunks = await collect(openAiChunks(response))

  assertDshStreamContract(chunks)
  const toolDeltas = chunks.filter(chunk => chunk.type === 'tool-call-delta')
  assert.deepEqual(toolDeltas.map(({ index, id, name, argumentsDelta }) => ({ index, id, name, argumentsDelta })), [
    { index: 0, id: 'call-read', name: 'read_', argumentsDelta: '{"path":' },
    { index: 1, id: 'call-search', name: 'search', argumentsDelta: '{"query":"' },
    { index: 0, id: 'call-read', name: 'file', argumentsDelta: '"README.md"}' },
    { index: 1, id: 'call-search', name: undefined, argumentsDelta: 'adapter docs"}' },
  ])
  assert.deepEqual(chunks.filter(chunk => chunk.type === 'block-end').map(chunk => chunk.block), [
    { type: 'tool-call', id: 'call-read', name: 'read_file', arguments: '{"path":"README.md"}' },
    { type: 'tool-call', id: 'call-search', name: 'search', arguments: '{"query":"adapter docs"}' },
  ])
  assert.deepEqual(chunks.at(-1), { type: 'finish', reason: { kind: 'tool-calls' } })
})

test('request history maps assistant tool_call and tool_result without losing identity or raw arguments', () => {
  const options = {
    system: 'system instruction',
    messages: [
      { role: 'user', content: 'inspect the adapter' },
      {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'I should inspect the docs.' },
          { type: 'text', text: 'Reading now.' },
          { type: 'tool-call', id: 'call-docs', name: 'read_file', arguments: '{"path":"README.md"}' },
        ],
      },
      { role: 'tool', toolCallId: 'call-docs', content: [{ type: 'text', text: 'Adapter contract.' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'The contract is satisfied.' }] },
    ],
  }

  assert.deepEqual(toMessages(options), [
    { role: 'system', content: 'system instruction' },
    { role: 'user', content: 'inspect the adapter' },
    {
      role: 'assistant',
      content: 'Reading now.',
      tool_calls: [{ id: 'call-docs', type: 'function', function: { name: 'read_file', arguments: '{"path":"README.md"}' } }],
      reasoning_content: 'I should inspect the docs.',
    },
    { role: 'tool', tool_call_id: 'call-docs', content: 'Adapter contract.' },
    { role: 'assistant', content: 'The contract is satisfied.' },
  ])
})

test('request conversion leaves deeply frozen inputs unchanged', () => {
  const options = deepFreeze({
    model: 'fixture-model',
    system: 'system',
    messages: [
      { role: 'developer', content: 'developer note' },
      { role: 'user', content: [{ type: 'text', text: 'hello' }, { type: 'image', data: 'opaque' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'done' }] },
    ],
    tools: [{ name: 'lookup', description: 'find item', parameters: { type: 'object', properties: { q: { type: 'string' } } } }],
    temperature: 0,
    maxTokens: 0,
    stop: ['END', 'HALT'],
  })
  const before = structuredClone(options)
  const body = toBody(options)

  assert.deepEqual(options, before)
  assert.deepEqual(body.messages, [
    { role: 'system', content: 'system' },
    { role: 'system', content: 'developer note' },
    { role: 'user', content: 'hello' },
    { role: 'assistant', content: 'done' },
  ])
  assert.deepEqual(body.stop, ['END', 'HALT'])
  assert.notEqual(body.stop, options.stop)
  assert.equal(body.temperature, 0)
  assert.equal(body.max_tokens, 0)
  assert.equal(body.stream, true)
  assert.deepEqual(body.stream_options, { include_usage: true })
  assert.deepEqual(body.tools, [{ type: 'function', function: options.tools[0] }])
})

test('malformed SSE JSON becomes MALFORMED_RESPONSE', async () => {
  assert.throws(() => parseEventJson({ data: '{broken' }), error => {
    assert.equal(error.code, 'MALFORMED_RESPONSE')
    return true
  })
  const response = responseFromFrames(['data: {broken\n\n'])
  await assertCode(collect(openAiChunks(response)), 'MALFORMED_RESPONSE')
})

test('empty and terminal-empty protocol responses use distinct stable errors', async () => {
  await assertCode(collect(parseSse(null)), 'EMPTY_RESPONSE')
  await assertCode(collect(openAiChunks(responseFromFrames([]))), 'EMPTY_RESPONSE')
  await assertCode(collect(openAiChunks({ status: 200, headers: new Headers(), body: chunksOf([]) })), 'STREAM_CLOSED')
})

test('unterminated content stream becomes STREAM_CLOSED', async () => {
  const response = {
    status: 200,
    headers: new Headers(),
    body: chunksOf([encoder.encode(dataFrame({ choices: [{ index: 0, delta: { content: 'partial answer' } }] }))]),
  }
  await assertCode(collect(openAiChunks(response)), 'STREAM_CLOSED')
})

test('pre-aborted signals produce stable ABORTED and TIMEOUT errors', async () => {
  const cancelled = new AbortController()
  cancelled.abort()
  await assertCode(collect(openAiChunks(responseFromFrames([]), { signal: cancelled.signal })), 'ABORTED')

  const timedOut = new AbortController()
  timedOut.abort(new DOMException('deadline exceeded', 'TimeoutError'))
  assert.equal(abortError(timedOut.signal).code, 'TIMEOUT')
  await assertCode(collect(parseSse(chunksOf([encoder.encode('data: ignored\n\n')]), { signal: timedOut.signal })), 'TIMEOUT')
})

test('redaction removes configured and recognizable credential forms and caps output', () => {
  const clean = redact('token=private-fixture Bearer bearer-fixture sk-1234567890abcdef api_key: api-fixture', ['private-fixture'])

  assert.equal(clean.includes('private-fixture'), false)
  assert.equal(clean.includes('bearer-fixture'), false)
  assert.equal(clean.includes('sk-1234567890abcdef'), false)
  assert.equal(clean.includes('api-fixture'), false)
  assert.equal(redact('x'.repeat(900)).length, 700)
})

test('HTTP quota error preserves structured status and request id while redacting details', () => {
  const error = httpError(
    402,
    { error: { type: 'insufficient_quota', message: 'insufficient quota; api_key: fixture-secret-value' } },
    new Headers({ 'x-request-id': 'req-quota-17' }),
    ['fixture-secret-value'],
  )

  assert.equal(error.code, 'QUOTA')
  assert.deepEqual(error.failure, {
    message: error.message,
    code: 'QUOTA',
    status: 402,
    requestId: 'req-quota-17',
  })
  assert.equal(error.message.includes('fixture-secret-value'), false)
})

test('HTTP authentication and rate-limit errors carry stable categories and retry facts', () => {
  const auth = httpError(401, { error: { message: 'invalid credentials' } }, new Headers())
  assert.equal(auth.code, 'AUTH')
  assert.equal(auth.failure.status, 401)

  const forbidden = httpError(403, { message: 'account disabled' }, new Headers())
  assert.equal(forbidden.code, 'AUTH')
  assert.equal(forbidden.failure.status, 403)

  const rate = httpError(429, { error: { message: 'too many requests' } }, new Headers({ 'retry-after': '2.5', 'request-id': 'req-rate-9' }))
  assert.equal(rate.code, 'RATE_LIMIT')
  assert.equal(rate.failure.status, 429)
  assert.equal(rate.failure.providerRetryAfterMs, 2500)
  assert.equal(rate.failure.requestId, 'req-rate-9')
})

test('HTTP context-window failures retain their provider-neutral code', () => {
  const error = httpError(400, { error: { message: 'maximum context length exceeded' } }, new Headers())
  assert.equal(error.code, 'CONTEXT_WINDOW_EXCEEDED')
  assert.equal(error.failure.status, 400)
})
