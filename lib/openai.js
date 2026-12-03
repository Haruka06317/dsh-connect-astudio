import { AStudioError, callId, checkAbort, httpError, parseEventJson, parseSse } from './protocol.js'

export function textOf(content) {
  if (typeof content === 'string') return content
  return (content ?? []).filter(block => block.type === 'text').map(block => block.text).join('')
}

/** Serialize only supplied DSH content; no hidden instructions or agent tools. */
export function toMessages(options) {
  const messages = []
  if (options.system) messages.push({ role: 'system', content: options.system })
  for (const message of options.messages ?? []) {
    const content = textOf(message.content)
    if (message.role === 'assistant') {
      const toolCalls = (message.content ?? []).filter(block => block.type === 'tool-call').map(block => ({
        id: block.id, type: 'function', function: { name: block.name, arguments: block.arguments },
      }))
      const wire = { role: 'assistant', content: content || null }
      if (toolCalls.length) wire.tool_calls = toolCalls
      // Some reasoning routes require the previous reasoning beside tool calls.
      const reasoning = (message.content ?? []).filter(block => block.type === 'reasoning').map(block => block.text).join('')
      if (reasoning) wire.reasoning_content = reasoning
      messages.push(wire)
    } else if (message.role === 'tool') {
      messages.push({ role: 'tool', tool_call_id: message.toolCallId, content })
    } else {
      messages.push({ role: message.role === 'developer' ? 'system' : message.role, content })
    }
  }
  return messages
}

export function toBody(options) {
  const body = { model: options.model, messages: toMessages(options), stream: true, stream_options: { include_usage: true } }
  if (options.tools?.length) body.tools = options.tools.map(tool => ({ type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.parameters } }))
  if (options.temperature !== undefined) body.temperature = options.temperature
  if (options.maxTokens !== undefined) body.max_tokens = options.maxTokens
  if (options.stop?.length) body.stop = [...options.stop]
  return body
}

/** OpenAI SSE -> canonical DSH blocks; keep tool arguments as raw JSON strings. */
export async function* openAiChunks(response, { signal, secrets = [] } = {}) {
  let nextIndex = 0
  let active
  const blocks = []
  const tools = new Map()
  let reason
  let sawDone = false
  let usage
  const close = (block) => {
    if (!block || block.closed) return []
    block.closed = true
    const value = block.type === 'tool-call'
      ? { type: 'tool-call', id: block.id, name: block.name, arguments: block.arguments }
      : { type: block.type, text: block.text }
    if (block.type === 'tool-call' && !block.name) throw new AStudioError('AStudio 返回的工具调用缺少名称。', 'MALFORMED_RESPONSE')
    return [{ type: 'block-end', index: block.index, block: value }]
  }
  for await (const record of parseSse(response.body, { signal })) {
    if (record.data === '[DONE]') { sawDone = true; break }
    const event = parseEventJson(record)
    if (event.error || record.event === 'error') throw httpError(response.status === 200 ? 500 : response.status, event, response.headers, secrets)
    if (event.usage) {
      const value = event.usage
      usage = { inputTokens: value.prompt_tokens ?? value.input_tokens ?? 0, outputTokens: value.completion_tokens ?? value.output_tokens ?? 0 }
      if (value.total_tokens !== undefined) usage.totalTokens = value.total_tokens
      if (value.prompt_tokens_details?.cached_tokens !== undefined) usage.cacheReadTokens = value.prompt_tokens_details.cached_tokens
      if (value.completion_tokens_details?.reasoning_tokens !== undefined) usage.reasoningTokens = value.completion_tokens_details.reasoning_tokens
    }
    const choice = event.choices?.find(value => value.index === 0) ?? event.choices?.[0]
    if (!choice) continue
    if (choice.finish_reason != null) reason = choice.finish_reason
    const delta = choice.delta ?? {}
    for (const [type, text] of [['reasoning', delta.reasoning_content ?? delta.reasoning], ['text', delta.content]]) {
      if (typeof text !== 'string' || text === '') continue
      if (!active || active.type !== type || active.closed) {
        yield* close(active)
        active = { index: nextIndex++, type, text: '', closed: false }
        blocks.push(active)
        yield { type: 'block-start', index: active.index, blockType: type }
      }
      active.text += text
      yield { type: type === 'text' ? 'text-delta' : 'reasoning-delta', index: active.index, text }
    }
    for (const value of delta.tool_calls ?? []) {
      yield* close(active)
      active = undefined
      const key = value.index ?? 0
      let block = tools.get(key)
      if (!block) {
        block = { type: 'tool-call', index: nextIndex++, id: value.id || callId(), name: '', arguments: '', closed: false }
        tools.set(key, block)
        blocks.push(block)
        yield { type: 'block-start', index: block.index, blockType: 'tool-call' }
      }
      if (value.id && value.id !== block.id) throw new AStudioError('AStudio 在工具调用中途更改了调用标识。', 'MALFORMED_RESPONSE')
      if (value.function?.name) block.name += value.function.name
      const argumentsDelta = value.function?.arguments ?? ''
      if (typeof argumentsDelta !== 'string') throw new AStudioError('AStudio 工具参数的格式异常。', 'MALFORMED_RESPONSE')
      block.arguments += argumentsDelta
      yield { type: 'tool-call-delta', index: block.index, id: block.id, ...(value.function?.name ? { name: value.function.name } : {}), argumentsDelta }
    }
  }
  checkAbort(signal)
  if (!sawDone && !reason) throw new AStudioError('AStudio 数据流提前断开，请重试。', 'STREAM_CLOSED')
  if (!blocks.length) throw new AStudioError('AStudio 未返回文本或工具调用。', 'EMPTY_RESPONSE')
  if (reason === 'content_filter') throw new AStudioError('AStudio 返回了内容过滤状态。', 'CONTENT_REFUSED')
  for (const block of blocks) yield* close(block)
  if (usage) yield { type: 'usage', usage }
  yield { type: 'finish', reason: { kind: reason === 'length' ? 'max-tokens' : tools.size ? 'tool-calls' : 'stop' } }
}
