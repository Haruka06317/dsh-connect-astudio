import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { AStudioError } from '../lib/protocol.js'
import { responseChunks, toResponseBody } from '../lib/responses.js'

// Resolve the real installed DSH package, never a test copy of its assembler.
const pluginDir = fileURLToPath(new URL('..', import.meta.url))
const installAnchor = process.env.DSH_INSTALL_DIR || resolve(pluginDir, '../../resources/app/dsh/node_modules/@deepseek-ai/dsh')
const runtimeRequire = createRequire(join(installAnchor, 'package.json'))
const llmEntry = runtimeRequire.resolve('@deepseek-ai/dsh-llm')
const { BlockAssembler } = await import(pathToFileURL(llmEntry).href)
const llmManifest = runtimeRequire('@deepseek-ai/dsh-llm/package.json')
console.log(`DSH fixture assembler: ${llmManifest.name}@${llmManifest.version} (${llmEntry})`)

const encoder = new TextEncoder()
const provider = 'astudio'
const model = 'fixture-responses-model'

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child)
    Object.freeze(value)
  }
  return value
}

function frame(value) { return `event: ${value.type}\r\ndata: ${JSON.stringify(value)}\r\n\r\n` }

function responseFrom(events, { oneByte = false, tail = '', status = 200, headers = {} } = {}) {
  const bytes = encoder.encode(events.map(frame).join('') + tail)
  return {
    status,
    headers: new Headers(headers),
    body: (async function* () {
      if (oneByte) for (const byte of bytes) yield Uint8Array.of(byte)
      else yield bytes
    })(),
  }
}

function completed(output, extra = {}) {
  return { type: 'response.completed', response: { id: 'resp-fixture', status: 'completed', output, ...extra } }
}

function textItem(text, id = 'msg-fixture') {
  return { id, type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] }
}

function reasoningItem(text) {
  return { id: 'rs-fixture', type: 'reasoning', encrypted_content: 'fixture-encrypted-reasoning', summary: [{ type: 'summary_text', text }] }
}

function toolItem(id, name, args) {
  return { id: `fc-${id}`, type: 'function_call', call_id: id, name, arguments: args, status: 'completed' }
}

async function collect(iterable) {
  const values = []
  for await (const value of iterable) values.push(value)
  return values
}

async function assertCode(promise, code) {
  await assert.rejects(promise, error => {
    assert.ok(error instanceof AStudioError, 'protocol failure has the plugin error type')
    assert.equal(error.code, code)
    assert.equal(error.failure.code, code)
    assert.ok(Object.isFrozen(error.failure))
    return true
  })
}

function assemble(chunks) {
  const assembler = new BlockAssembler()
  const open = new Map()
  const closed = new Set()
  let finish = false
  for (const chunk of chunks) {
    assert.equal(finish, false, 'no chunks after finish')
    if (chunk.type === 'block-start') {
      assert.equal(open.has(chunk.index), false, 'one start per index')
      assert.equal(chunk.index, open.size, 'first-seen indexes increase from zero')
      open.set(chunk.index, chunk.blockType)
    } else if (chunk.type === 'block-end') {
      assert.equal(open.get(chunk.index), chunk.block.type)
      assert.equal(closed.has(chunk.index), false, 'one end per index')
      closed.add(chunk.index)
    } else if (chunk.type.endsWith('-delta')) {
      assert.ok(open.has(chunk.index), 'delta refers to a started block')
      assert.equal(closed.has(chunk.index), false, 'no delta after close')
      if (chunk.type === 'tool-call-delta') assert.equal(typeof chunk.argumentsDelta, 'string')
    } else if (chunk.type === 'finish') {
      finish = true
    }
    assembler.push(chunk)
  }
  assert.equal(finish, true)
  assert.deepEqual([...closed].sort((a, b) => a - b), [...open.keys()].sort((a, b) => a - b))
  assert.equal(chunks.at(-1).type, 'finish')
  const usageIndex = chunks.findIndex(chunk => chunk.type === 'usage')
  if (usageIndex >= 0) assert.ok(usageIndex < chunks.length - 1)
  return assembler
}

test('completed-only response assembles exact UTF-8 text from one-byte SSE with usage before finish', async () => {
  const item = textItem('汉字🙂 café')
  const chunks = await collect(responseChunks(responseFrom([completed([item], {
    usage: { input_tokens: 12, output_tokens: 9, total_tokens: 21, input_tokens_details: { cached_tokens: 4 }, output_tokens_details: { reasoning_tokens: 3 } },
  })], { oneByte: true })))
  const assembler = assemble(chunks)

  assert.deepEqual(assembler.blocks(), [{ type: 'text', text: '汉字🙂 café' }])
  assert.deepEqual(assembler.usage, { inputTokens: 12, outputTokens: 9, totalTokens: 21, cacheReadTokens: 4, reasoningTokens: 3 })
  assert.deepEqual(assembler.finish, { kind: 'stop' })
  assert.deepEqual(assembler.replayState, { response: { output: [item] } })
})

test('text delta, done, item done and completed do not duplicate the answer', async () => {
  const item = textItem('hello world')
  const chunks = await collect(responseChunks(responseFrom([
    { type: 'response.output_text.delta', output_index: 0, content_index: 0, delta: 'hello' },
    { type: 'response.output_text.delta', output_index: 0, content_index: 0, delta: ' world' },
    { type: 'response.output_text.done', output_index: 0, content_index: 0, text: 'hello world' },
    { type: 'response.output_item.done', output_index: 0, item },
    completed([item]),
  ])))

  assert.deepEqual(chunks.filter(chunk => chunk.type === 'text-delta').map(chunk => chunk.text), ['hello', ' world'])
  assert.deepEqual(assemble(chunks).blocks(), [{ type: 'text', text: 'hello world' }])
})

test('reasoning summary and text use distinct blocks and preserve replay output', async () => {
  const reasoning = reasoningItem('step one; step two')
  const message = textItem('answer')
  const chunks = await collect(responseChunks(responseFrom([
    { type: 'response.reasoning_summary_text.delta', output_index: 0, summary_index: 0, delta: 'step one; ' },
    { type: 'response.reasoning_summary_text.done', output_index: 0, summary_index: 0, text: 'step one; step two' },
    { type: 'response.output_text.delta', output_index: 1, content_index: 0, delta: 'answer' },
    completed([reasoning, message]),
  ])))
  const assembler = assemble(chunks)

  assert.deepEqual(assembler.blocks(), [{ type: 'reasoning', text: 'step one; step two' }, { type: 'text', text: 'answer' }])
  assert.deepEqual(assembler.replayState.response.output, [reasoning, message])
})

test('interleaved function arguments stay raw and repeated done/completed do not duplicate them', async () => {
  const read = toolItem('call-read', 'read_file', '{"path":"readme"}')
  const lookup = toolItem('call-search', 'search', '{"q":"测试"}')
  const chunks = await collect(responseChunks(responseFrom([
    { type: 'response.output_item.added', output_index: 0, item: { ...read, arguments: '', status: 'in_progress' } },
    { type: 'response.output_item.added', output_index: 1, item: { ...lookup, arguments: '', status: 'in_progress' } },
    { type: 'response.function_call_arguments.delta', output_index: 0, delta: '{"path":' },
    { type: 'response.function_call_arguments.delta', output_index: 1, delta: '{"q":"测' },
    { type: 'response.function_call_arguments.delta', output_index: 0, delta: '"readme"}' },
    { type: 'response.function_call_arguments.delta', output_index: 1, delta: '试"}' },
    { type: 'response.function_call_arguments.done', output_index: 0, name: read.name, arguments: read.arguments },
    { type: 'response.function_call_arguments.done', output_index: 1, name: lookup.name, arguments: lookup.arguments },
    { type: 'response.output_item.done', output_index: 0, item: read },
    { type: 'response.output_item.done', output_index: 1, item: lookup },
    completed([read, lookup]),
  ], { oneByte: true })))
  const assembler = assemble(chunks)

  assert.deepEqual(assembler.blocks(), [
    { type: 'tool-call', id: read.call_id, name: read.name, arguments: read.arguments },
    { type: 'tool-call', id: lookup.call_id, name: lookup.name, arguments: lookup.arguments },
  ])
  assert.deepEqual(assembler.finish, { kind: 'tool-calls' })
  for (const [index, item] of [read, lookup].entries()) {
    assert.equal(chunks.filter(chunk => chunk.type === 'tool-call-delta' && chunk.index === index).map(chunk => chunk.argumentsDelta).join(''), item.arguments)
  }
})

test('stateless tool roundtrip carries replay reasoning, function call and matching function output', async () => {
  const reasoning = reasoningItem('inspect first')
  const call = toolItem('call-history', 'inspect', '{"name":"fixture"}')
  const chunks = await collect(responseChunks(responseFrom([completed([reasoning, call])])))
  const assembler = assemble(chunks)
  const assistant = assembler.message({ provider, model })
  const history = deepFreeze({
    provider,
    model,
    messages: [
      { id: 'user-1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'inspect fixture' }] },
      { ...assistant, source: { ...assistant.source, replayState: assembler.replayState } },
      { id: 'tool-1', role: 'tool', source: { kind: 'tool', callId: call.call_id }, toolCallId: call.call_id, isError: false, content: [{ type: 'text', text: '{"found":true}' }] },
    ],
  })
  const snapshot = structuredClone(history)
  const body = await toResponseBody(history)

  assert.deepEqual(body.input, [
    { role: 'user', content: [{ type: 'input_text', text: 'inspect fixture' }] },
    reasoning,
    call,
    { type: 'function_call_output', call_id: call.call_id, output: '{"found":true}' },
  ])
  assert.deepEqual(history, snapshot)
  assert.notEqual(body.input[1], history.messages[1].source.replayState.response.output[0])
  body.input[1].summary[0].text = 'mutated returned body'
  assert.deepEqual(history, snapshot, 'output mutation does not alter frozen replay history')
  assert.equal(body.previous_response_id, undefined, 'full stateless history is used')
})

test('foreign provider/model replay falls back to current canonical history', async () => {
  const body = await toResponseBody({
    provider,
    model,
    messages: [{
      role: 'assistant',
      source: { provider: 'other-provider', model, replayState: { response: { output: [textItem('old unrelated replay')] } } },
      content: [{ type: 'reasoning', text: 'opaque previous thought' }, { type: 'text', text: 'current text' }, { type: 'tool-call', id: 'call-fallback', name: 'lookup', arguments: '{"x":1}' }],
    }],
  })

  assert.deepEqual(body.input, [
    { role: 'assistant', content: [{ type: 'output_text', text: 'current text' }] },
    { type: 'function_call', call_id: 'call-fallback', name: 'lookup', arguments: '{"x":1}' },
  ])
})

test('deeply frozen parameters remain unchanged during body serialization', async () => {
  const options = deepFreeze({
    provider, model, system: 'system prompt',
    messages: [{ role: 'developer', content: [{ type: 'text', text: 'developer context' }] }],
    tools: [{ name: 'lookup', description: 'find item', parameters: { type: 'object', properties: { q: { type: 'string' } }, required: ['q'] } }],
    reasoningEffort: 'high', maxTokens: 128, temperature: 0,
  })
  const snapshot = structuredClone(options)
  const body = await toResponseBody(options)

  assert.deepEqual(options, snapshot)
  assert.equal(body.instructions, 'system prompt')
  assert.equal(body.max_output_tokens, 128)
  assert.equal(body.temperature, 0)
  assert.deepEqual(body.reasoning, { effort: 'high' })
  assert.deepEqual(body.tools, [{ type: 'function', ...options.tools[0], strict: false }])
  assert.equal(body.stream, true)
  assert.equal(body.store, false)
  assert.deepEqual(body.input, [{ role: 'developer', content: [{ type: 'input_text', text: 'developer context' }] }])
})

test('image input resolver receives original attachment and signal without mutating options', async () => {
  const controller = new AbortController()
  const attachment = deepFreeze({ id: 'image-fixture' })
  const options = { provider, model, signal: controller.signal, messages: [{ role: 'user', content: [{ type: 'image', attachment }] }] }
  const body = await toResponseBody(options, async (actual, signal) => {
    assert.equal(actual, attachment)
    assert.equal(signal, controller.signal)
    return { mediaType: 'image/png', data: Uint8Array.of(1, 2, 3) }
  })
  assert.deepEqual(body.input, [{ role: 'user', content: [{ type: 'input_image', image_url: 'data:image/png;base64,AQID' }] }])
})

test('Responses optional parameters map to their native fields without mutating JSON schemas', async () => {
  const schema = deepFreeze({ type: 'object', properties: { answer: { type: 'string' } }, required: ['answer'] })
  const body = await toResponseBody({ model, messages: [], topP: 0.25, toolChoice: { type: 'function', name: 'lookup' }, parallelToolCalls: false,
    responseFormat: { type: 'json_schema', name: 'answer', schema, strict: true },
    tools: [{ name: 'lookup', description: 'lookup', parameters: { type: 'object' }, strict: true }] })
  assert.equal(body.top_p, 0.25)
  assert.deepEqual(body.tool_choice, { type: 'function', name: 'lookup' })
  assert.equal(body.parallel_tool_calls, false)
  assert.equal(body.tools[0].strict, true)
  assert.deepEqual(body.text, { format: { type: 'json_schema', name: 'answer', schema, strict: true } })
  assert.notEqual(body.text.format.schema, schema)
  assert.deepEqual((await toResponseBody({ model, messages: [], responseFormat: 'json_object' })).text, { format: { type: 'json_object' } })
})

test('stop sequences preserve the prefix, match across deltas and close the stream canonically', async () => {
  const chunks = await collect(responseChunks(responseFrom([
    { type: 'response.output_text.delta', output_index: 0, content_index: 0, delta: 'visible EN' },
    { type: 'response.output_text.delta', output_index: 0, content_index: 0, delta: 'D hidden' },
    { type: 'response.output_text.done', output_index: 0, content_index: 0, text: 'visible END hidden' },
    completed([textItem('visible END hidden')]),
  ]), { stop: ['END'] }))
  assert.equal(chunks.filter(chunk => chunk.type === 'text-delta').map(chunk => chunk.text).join(''), 'visible ')
  assert.deepEqual(assemble(chunks).blocks(), [{ type: 'text', text: 'visible ' }])
  assert.deepEqual(assemble(chunks).finish, { kind: 'stop' })
  assert.equal(chunks.some(chunk => chunk.type === 'usage'), false)
})

test('ordinary text with a stop-like suffix flushes completely at block end', async () => {
  const item = textItem('value END')
  const chunks = await collect(responseChunks(responseFrom([completed([item])]), { stop: ['HALT'] }))
  assert.deepEqual(assemble(chunks).blocks(), [{ type: 'text', text: 'value END' }])
})

test('stop stays local to the stream and unconfigured image input uses an explicit error', async () => {
  const body = await toResponseBody({ model, messages: [], stop: ['END'] })
  assert.equal(body.stop, undefined)
  await assertCode(toResponseBody({ model, messages: [{ role: 'user', content: [{ type: 'image', attachment: { id: 'image' } }] }] }), 'UNSUPPORTED_CONTENT')
})

test('truncated partial output and DONE without response.completed fail with STREAM_CLOSED', async () => {
  const delta = { type: 'response.output_text.delta', output_index: 0, content_index: 0, delta: 'partial' }
  await assertCode(collect(responseChunks(responseFrom([delta]))), 'STREAM_CLOSED')
  await assertCode(collect(responseChunks(responseFrom([delta], { tail: 'data: [DONE]\n\n' }))), 'STREAM_CLOSED')
})

test('malformed JSON, missing tool start and inconsistent final arguments fail structurally', async () => {
  await assertCode(collect(responseChunks(responseFrom([], { tail: 'data: {broken\n\n' }))), 'MALFORMED_RESPONSE')
  await assertCode(collect(responseChunks(responseFrom([{ type: 'response.function_call_arguments.delta', output_index: 0, delta: '{}' }]))), 'MALFORMED_RESPONSE')
  await assertCode(collect(responseChunks(responseFrom([
    { type: 'response.output_item.added', output_index: 0, item: { type: 'function_call', call_id: 'call-invalid', name: 'lookup', arguments: '' } },
    { type: 'response.function_call_arguments.delta', output_index: 0, delta: '{"x":' },
    { type: 'response.function_call_arguments.done', output_index: 0, arguments: '{"y":1}' },
  ]))), 'MALFORMED_RESPONSE')
})

test('empty completed output is EMPTY_RESPONSE', async () => {
  await assertCode(collect(responseChunks(responseFrom([completed([])]))), 'EMPTY_RESPONSE')
})

test('max-output-tokens retains partial text and canonical assembler drops incomplete tool calls', async () => {
  const partialTool = toolItem('call-partial', 'lookup', '{"q":')
  const chunks = await collect(responseChunks(responseFrom([
    { type: 'response.output_text.delta', output_index: 0, delta: 'partial answer' },
    { type: 'response.output_item.added', output_index: 1, item: { ...partialTool, arguments: '' } },
    { type: 'response.function_call_arguments.delta', output_index: 1, delta: partialTool.arguments },
    { type: 'response.incomplete', response: { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [textItem('partial answer'), partialTool], usage: { input_tokens: 8, output_tokens: 4 } } },
  ])))
  const assembler = assemble(chunks)
  assert.deepEqual(assembler.finish, { kind: 'max-tokens' })
  assert.deepEqual(assembler.blocks(), [{ type: 'text', text: 'partial answer' }])
  assert.deepEqual(assembler.usage, { inputTokens: 8, outputTokens: 4 })
})

test('max-token replay history does not resurrect a tool call discarded by the real assembler', async () => {
  const partialTool = toolItem('call-discard', 'lookup', '{"q":')
  const chunks = await collect(responseChunks(responseFrom([
    { type: 'response.incomplete', response: { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [textItem('partial answer'), partialTool] } },
  ])))
  const assembler = assemble(chunks)
  const assistant = assembler.message({ provider, model })
  const body = await toResponseBody({ provider, model, messages: [{ ...assistant, source: { ...assistant.source, replayState: assembler.replayState } }] })

  assert.equal(body.input.some(item => item.type === 'function_call'), false, 'dropped partial tool call must stay absent from the next request')
})

test('partial provider failure preserves streamed prefix and never emits success finish', async () => {
  const seen = []
  const response = responseFrom([
    { type: 'response.output_text.delta', output_index: 0, delta: 'already streamed' },
    { type: 'response.failed', response: { status: 'failed', error: { code: 'insufficient_quota', message: 'quota exhausted; Bearer fixture-sensitive-value' } } },
  ], { headers: { 'x-request-id': 'req-failed-fixture' } })
  await assertCode((async () => { for await (const chunk of responseChunks(response)) seen.push(chunk) })(), 'QUOTA')
  assert.equal(seen.some(chunk => chunk.type === 'finish'), false)
  const assembler = new BlockAssembler()
  seen.forEach(chunk => assembler.push(chunk))
  assert.deepEqual(assembler.interruptedBlocks(), [{ type: 'text', text: 'already streamed' }])
})

test('pre-aborted and mid-stream cancellation settle with ABORTED without finish', async () => {
  const before = new AbortController()
  before.abort()
  await assertCode(collect(responseChunks(responseFrom([completed([textItem('ignored')])]), { signal: before.signal })), 'ABORTED')

  const during = new AbortController()
  const seen = []
  const response = {
    status: 200,
    headers: new Headers(),
    body: (async function* () {
      yield encoder.encode(frame({ type: 'response.output_text.delta', delta: 'visible prefix' }))
      during.abort()
      yield encoder.encode(frame(completed([textItem('visible prefix')])) )
    })(),
  }
  await assertCode((async () => { for await (const chunk of responseChunks(response, { signal: during.signal })) seen.push(chunk) })(), 'ABORTED')
  assert.equal(seen.some(chunk => chunk.type === 'text-delta'), true)
  assert.equal(seen.some(chunk => chunk.type === 'finish'), false)
})

test('timeout cancellation retains the stable TIMEOUT category', async () => {
  const controller = new AbortController()
  controller.abort(new DOMException('fixture timeout', 'TimeoutError'))
  await assertCode(collect(responseChunks(responseFrom([completed([textItem('ignored')])]), { signal: controller.signal })), 'TIMEOUT')
})

test('in-band rate-limit failure keeps provider-neutral rate classification', async () => {
  await assertCode(collect(responseChunks(responseFrom([
    { type: 'response.failed', response: { error: { code: 'rate_limit_exceeded', message: 'Too many requests' } } },
  ], { headers: { 'retry-after': '3' } }))), 'RATE_LIMIT')
})
