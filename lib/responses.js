import { AStudioError, callId, checkAbort, httpError, parseEventJson, parseSse } from './protocol.js'

export function textOf(content) {
  if (typeof content === 'string') return content
  return (content ?? []).filter(b => b.type === 'text' || b.type === 'output_text').map(b => b.text).join('')
}

/** Responses history is stateless: full input is serialized on every attempt. */
async function inputImage(block, resolveImage, options) {
  if (!resolveImage) throw new AStudioError('当前 AStudio 模型没有启用图片输入。', 'UNSUPPORTED_CONTENT')
  const image = await resolveImage(block.attachment, options.signal)
  if (!image) throw new AStudioError('AStudio 图片附件无法解析为数据。', 'UNSUPPORTED_CONTENT')
  if (typeof image.mediaType !== 'string' || !image.mediaType || image.data === undefined || image.data === null) throw new AStudioError('AStudio 图片附件缺少 mediaType 或数据。', 'UNSUPPORTED_CONTENT')
  return { type: 'input_image', image_url: `data:${image.mediaType};base64,${Buffer.from(image.data).toString('base64')}` }
}

export async function toResponseBody(options, resolveImage) {
  const input = []
  for (const message of options.messages ?? []) {
    if (message.role === 'tool') {
      const blocks = message.content ?? []
      if (!blocks.some(block => block.type === 'image')) {
        input.push({ type: 'function_call_output', call_id: message.toolCallId, output: textOf(message.content) })
        continue
      }
      // function_call_output.output accepts string | Array<input_text | input_image | input_file>.
      const output = []
      for (const block of blocks) {
        if (block.type === 'image') output.push(await inputImage(block, resolveImage, options))
        else if (typeof block.text === 'string' && block.text) output.push({ type: 'input_text', text: block.text })
      }
      input.push({ type: 'function_call_output', call_id: message.toolCallId, output: output.length ? output : textOf(message.content) })
      continue
    }
    if (message.role === 'assistant') {
      const replay = message.source?.provider === options.provider && message.source?.model === options.model
        ? message.source?.replayState?.response?.output : undefined
      if (Array.isArray(replay) && replay.length) { input.push(...structuredClone(replay)); continue }
      for (const block of message.content ?? []) {
        if (block.type === 'text' && block.text) input.push({ role: 'assistant', content: [{ type: 'output_text', text: block.text }] })
        else if (block.type === 'tool-call') input.push({ type: 'function_call', call_id: block.id, name: block.name, arguments: block.arguments })
      }
      continue
    }
    const content = []
    for (const block of message.content ?? []) {
      if (block.type === 'text') content.push({ type: 'input_text', text: block.text })
      else if (block.type === 'image') content.push(await inputImage(block, resolveImage, options))
    }
    input.push({ role: message.role, content: content.length ? content : [{ type: 'input_text', text: '' }] })
  }
  const body = { model: options.model, input, stream: true, store: false }
  if (options.system) body.instructions = options.system
  if (options.tools?.length) body.tools = options.tools.map(t => ({ type: 'function', name: t.name, description: t.description, parameters: t.parameters, strict: t.strict === true }))
  if (options.toolChoice !== undefined) {
    if (typeof options.toolChoice === 'string') body.tool_choice = options.toolChoice
    else if (options.toolChoice?.type === 'function' && typeof options.toolChoice.name === 'string') body.tool_choice = { type: 'function', name: options.toolChoice.name }
    else throw new AStudioError('工具选择策略格式异常。', 'UNSUPPORTED_OPTION')
  }
  if (options.parallelToolCalls !== undefined) body.parallel_tool_calls = options.parallelToolCalls === true
  if (options.responseFormat !== undefined) {
    const format = typeof options.responseFormat === 'string' ? { type: options.responseFormat } : options.responseFormat
    if (format?.type === 'text' || format?.type === 'json_object') body.text = { format: { type: format.type } }
    else if (format?.type === 'json_schema') {
      const schema = format.json_schema ?? format
      if (typeof schema.name !== 'string' || !schema.name || !schema.schema || typeof schema.schema !== 'object' || Array.isArray(schema.schema)) throw new AStudioError('JSON Schema 输出配置格式异常。', 'UNSUPPORTED_OPTION')
      body.text = { format: { type: 'json_schema', name: schema.name, schema: structuredClone(schema.schema), strict: schema.strict === true } }
    } else throw new AStudioError('结构化输出配置格式异常。', 'UNSUPPORTED_OPTION')
  }
  if (options.reasoningEffort !== undefined) body.reasoning = { effort: options.reasoningEffort }
  if (options.maxTokens !== undefined) body.max_output_tokens = options.maxTokens
  if (options.temperature !== undefined) body.temperature = options.temperature
  if (options.topP !== undefined) body.top_p = options.topP
  return body
}

/** Canonical Responses events, including function arguments split across packets. */
async function* rawResponseChunks(response, { signal, secrets = [] } = {}) {
  const blocks = new Map()
  const output = new Map()
  let next = 0
  let completed
  let toolCount = 0
  let terminal = false
  function* open(key, type, fields = {}) {
    let block = blocks.get(key)
    if (!block) {
      block = { type, index: next++, text: '', arguments: '', ...fields }
      blocks.set(key, block)
      yield { type: 'block-start', index: block.index, blockType: type }
    }
  }
  function* textDelta(key, type, text, full = false) {
    if (typeof text !== 'string' || !text) return
    yield* open(key, type)
    const block = blocks.get(key)
    if (full && block.text) {
      if (!text.startsWith(block.text)) throw new AStudioError('AStudio 文本结束事件与已输出内容不一致。', 'MALFORMED_RESPONSE')
      text = text.slice(block.text.length)
    }
    if (!text) return
    block.text += text
    yield { type: type === 'text' ? 'text-delta' : 'reasoning-delta', index: block.index, text }
  }
  function* tool(key, item, full = false) {
    const existed = blocks.has(key)
    yield* open(key, 'tool-call', { id: item.call_id || item.id || callId(), name: item.name || '' })
    const block = blocks.get(key)
    if (item.call_id && block.id !== item.call_id) throw new AStudioError('AStudio 在同一工具调用中更改了调用标识。', 'MALFORMED_RESPONSE')
    if (item.id && !item.call_id && block.id !== item.id) throw new AStudioError('AStudio 在同一工具调用中更改了调用标识。', 'MALFORMED_RESPONSE')
    if (!existed) {
      toolCount++
      yield { type: 'tool-call-delta', index: block.index, id: block.id, name: block.name, argumentsDelta: '' }
    }
    if (item.name) block.name = item.name
    let delta = item.arguments ?? ''
    if (typeof delta !== 'string') throw new AStudioError('AStudio 工具参数不是 JSON 文本。', 'MALFORMED_RESPONSE')
    if (full && block.arguments) {
      if (!delta.startsWith(block.arguments)) throw new AStudioError('AStudio 工具参数结束事件与流内容不一致。', 'MALFORMED_RESPONSE')
      delta = delta.slice(block.arguments.length)
    }
    if (delta) {
      block.arguments += delta
      yield { type: 'tool-call-delta', index: block.index, id: block.id, name: block.name, argumentsDelta: delta }
    }
  }
  function* itemDone(index, item) {
    if (!item) return
    output.set(index, structuredClone(item))
    if (item.type === 'function_call') yield* tool(`${index}:tool`, item, true)
    if (item.type === 'message') {
      for (const [i, part] of (item.content ?? []).entries()) {
        if (part.type === 'output_text') yield* textDelta(`${index}:text:${i}`, 'text', part.text, true)
        else if (part.type === 'refusal') throw new AStudioError('AStudio 返回了内容过滤结果。', 'CONTENT_REFUSED')
      }
    }
    if (item.type === 'reasoning') {
      for (const [i, part] of (item.summary ?? []).entries()) yield* textDelta(`${index}:reasoning:${i}`, 'reasoning', part.text, true)
    }
  }
  for await (const record of parseSse(response.body, { signal })) {
    if (record.data === '[DONE]') break
    const event = parseEventJson(record)
    const type = event.type ?? record.event
    const index = event.output_index ?? 0
    const key = `${index}:tool`
    if (type === 'error' || event.error || type === 'response.failed') {
      const value = event.response?.error ?? event.error ?? event
      throw httpError(response.status === 200 ? 500 : response.status, { error: value }, response.headers, secrets)
    }
    if (type === 'response.output_item.added' && event.item?.type === 'function_call') yield* tool(key, event.item)
    else if (type === 'response.output_text.delta') yield* textDelta(`${index}:text:${event.content_index ?? 0}`, 'text', event.delta)
    else if (type === 'response.output_text.done') yield* textDelta(`${index}:text:${event.content_index ?? 0}`, 'text', event.text, true)
    else if (type === 'response.reasoning_summary_text.delta' || type === 'response.reasoning_text.delta') yield* textDelta(`${index}:reasoning:${event.summary_index ?? event.content_index ?? 0}`, 'reasoning', event.delta)
    else if (type === 'response.reasoning_summary_text.done' || type === 'response.reasoning_text.done') yield* textDelta(`${index}:reasoning:${event.summary_index ?? event.content_index ?? 0}`, 'reasoning', event.text, true)
    else if (type === 'response.function_call_arguments.delta') {
      if (!blocks.has(key)) throw new AStudioError('AStudio 工具参数事件缺少调用开始事件。', 'MALFORMED_RESPONSE')
      yield* tool(key, { arguments: event.delta })
    } else if (type === 'response.function_call_arguments.done') yield* tool(key, { arguments: event.arguments, name: event.name }, true)
    else if (type === 'response.output_item.done') yield* itemDone(index, event.item)
    else if (type === 'response.refusal.delta') throw new AStudioError('AStudio 返回了内容过滤结果。', 'CONTENT_REFUSED')
    else if (type === 'response.completed' || type === 'response.incomplete') {
      completed = event.response
      terminal = true
      for (const [i, item] of (completed?.output ?? []).entries()) yield* itemDone(i, item)
      break
    }
  }
  checkAbort(signal)
  if (!terminal) throw new AStudioError('AStudio Responses 流未正常结束。', 'STREAM_CLOSED')
  const incomplete = completed?.incomplete_details?.reason
  if (incomplete && incomplete !== 'max_output_tokens') throw new AStudioError('AStudio 返回了未完成的响应。', incomplete === 'content_filter' ? 'CONTENT_REFUSED' : 'INVALID_RESPONSE')
  if (!blocks.size) throw new AStudioError('AStudio 未返回文本或工具调用。', 'EMPTY_RESPONSE')
  for (const block of blocks.values()) {
    if (block.type === 'tool-call' && !block.name) throw new AStudioError('AStudio 工具调用缺少名称。', 'MALFORMED_RESPONSE')
    yield { type: 'block-end', index: block.index, block: block.type === 'tool-call' ? { type: 'tool-call', id: block.id, name: block.name, arguments: block.arguments } : { type: block.type, text: block.text } }
  }
  if (completed?.usage) {
    const u = completed.usage
    yield { type: 'usage', usage: { inputTokens: u.input_tokens ?? 0, outputTokens: u.output_tokens ?? 0, ...(u.total_tokens !== undefined ? { totalTokens: u.total_tokens } : {}), ...(u.input_tokens_details?.cached_tokens !== undefined ? { cacheReadTokens: u.input_tokens_details.cached_tokens } : {}), ...(u.output_tokens_details?.reasoning_tokens !== undefined ? { reasoningTokens: u.output_tokens_details.reasoning_tokens } : {}) } }
  }
  const replayOutput = incomplete === 'max_output_tokens'
    ? [...output.entries()].sort((a, b) => a[0] - b[0]).map(([, item]) => item).filter(item => item?.type !== 'function_call')
    : [...output.entries()].sort((a, b) => a[0] - b[0]).map(([, item]) => item)
  yield { type: 'finish', reason: { kind: incomplete === 'max_output_tokens' ? 'max-tokens' : toolCount ? 'tool-calls' : 'stop' }, replayState: { response: { output: replayOutput } } }
}

function stopMatch(text, stops) {
  let match = null
  for (const stop of stops) {
    const index = text.indexOf(stop)
    if (index >= 0 && (match === null || index < match)) match = index
  }
  return match
}

function stopCarry(text, stops) {
  let length = 0
  for (const stop of stops) {
    const maximum = Math.min(text.length, stop.length - 1)
    for (let size = maximum; size > length; --size) {
      if (stop.startsWith(text.slice(-size))) { length = size; break }
    }
  }
  return length
}

/** Responses has no stop field: withhold a possible suffix and finish locally on the first match. */
export async function* responseChunks(response, { signal, secrets = [], stop = [] } = {}) {
  const stops = [...new Set(stop.filter(value => typeof value === 'string' && value.length > 0))]
  if (!stops.length) { yield* rawResponseChunks(response, { signal, secrets }); return }
  const open = new Map()
  let carry = ''
  let stopped = false
  const iterator = rawResponseChunks(response, { signal, secrets })[Symbol.asyncIterator]()
  try {
    while (!stopped) {
      const { done, value: chunk } = await iterator.next()
      if (done) break
      if (chunk.type === 'block-start') {
        open.set(chunk.index, { type: chunk.blockType, text: '', name: chunk.name, arguments: '' })
        yield chunk
        continue
      }
      if (chunk.type === 'text-delta') {
        const block = open.get(chunk.index)
        const combined = carry + chunk.text
        const match = stopMatch(combined, stops)
        const emit = match === null ? combined.slice(0, combined.length - stopCarry(combined, stops)) : combined.slice(0, match)
        carry = match === null ? combined.slice(emit.length) : ''
        if (emit) {
          if (block) block.text += emit
          yield { ...chunk, text: emit }
        }
        if (match !== null) {
          for (const [index, block] of open) {
            if (block.type === 'tool-call') throw new AStudioError('stop 序列出现在尚未结束的工具调用之后。', 'MALFORMED_RESPONSE')
            yield { type: 'block-end', index, block: { type: block.type, text: block.text } }
          }
          open.clear()
          stopped = true
          yield { type: 'finish', reason: { kind: 'stop' } }
        }
        continue
      }
      if (chunk.type === 'reasoning-delta' || chunk.type === 'tool-call-delta') {
        const block = open.get(chunk.index)
        if (block) {
          if (chunk.type === 'reasoning-delta') block.text += chunk.text
          else { block.name = chunk.name ?? block.name; block.arguments += chunk.argumentsDelta }
        }
        yield chunk
        continue
      }
      if (chunk.type === 'block-end') {
        const block = open.get(chunk.index)
        if (carry && block?.type === 'text') {
          block.text += carry
          yield { type: 'text-delta', index: chunk.index, text: carry }
          carry = ''
        }
        open.delete(chunk.index)
        yield chunk
        continue
      }
      yield chunk
    }
  } finally {
    if (stopped) await iterator.return?.()
  }
}
