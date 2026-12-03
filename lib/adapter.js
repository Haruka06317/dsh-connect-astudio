import { requestSse } from './network.js'
import { responseChunks, toResponseBody } from './responses.js'
import { fetchCatalog, PROVIDER, ASTUDIO_BASE_URL, toDshModel, toResolvedModel, responseHeaders } from './catalog.js'
import { AStudioError } from './protocol.js'

function hasImage(options) {
  return (options.messages ?? []).some(message => (message.content ?? []).some(block => block?.type === 'image' && !block.offloaded))
}

function wireEffort(value) { return value === 'off' ? 'none' : value }

export class AStudioResponsesAdapter {
  constructor(options) {
    this.options = options
    this.baseURL = String(options.baseURL ?? ASTUDIO_BASE_URL).replace(/\/+$/, '')
    this.models = new Map((options.models ?? []).map(model => [model.id, model]))
  }

  setModels(models) { this.models = new Map(models.map(model => [model.id, model])) }
  providerInfo(provider) { return { id: provider, name: 'AStudio' } }
  providerRetryPolicy() { return undefined }
  imageRequestPricing() { return undefined }
  imageRequestTarget(_provider, _model, image) {
    const width = image.width ?? 1
    const height = image.height ?? 1
    const scale = Math.min(1, 1568 / Math.max(width, height, 1))
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), maxBytes: 4 * 1024 * 1024 }
  }
  async listModels(provider = PROVIDER) { return [...this.models.values()].map(model => toDshModel(provider, model)) }
  async resolveModel(provider, model) { return toResolvedModel(provider, this.models.get(model) ?? { id: model, name: model, input: ['text'] }) }
  async discoverModels(request, signal) {
    const supplied = request?.apiKey?.trim()
    const models = this.options.refreshModels && !supplied
      ? await this.options.refreshModels(signal)
      : await fetchCatalog(supplied || (await this.options.resolveCredential(signal)).token, signal)
    if (!supplied) this.setModels(models)
    return models.map(model => ({ id: model.id, name: model.name, contextWindow: model.contextWindow, maxTokens: model.maxTokens, inputModalities: model.input }))
  }
  async prepareCall(provider, model, signal) {
    const metadata = this.models.get(model) ?? { id: model, name: model, input: ['text'] }
    const info = toResolvedModel(provider, metadata)
    return { model: info, stream: options => this.stream(options, metadata) }
  }

  async *stream(options, metadata) {
    const credential = await this.options.resolveCredential(options.signal)
    const model = metadata ?? this.models.get(options.model)
    if (hasImage(options) && (!model?.input?.includes('image') || !this.options.resolveImage)) {
      throw new AStudioError(`AStudio 模型「${options.model}」不支持图片输入，请选择带 image 能力的模型。`, 'UNSUPPORTED_CONTENT')
    }
    const body = await toResponseBody({
      ...options,
      temperature: options.temperature ?? model?.temperature,
      topP: options.topP ?? model?.topP,
      reasoningEffort: wireEffort(options.reasoningEffort),
    }, model?.input?.includes('image') ? ((ref, signal) => this.options.resolveImage(ref, options.model, signal)) : undefined)
    if (credential.uid) body.user = credential.uid
    const response = await requestSse(`${this.baseURL}/responses`, {
      method: 'POST',
      headers: responseHeaders(credential.token),
      body,
      signal: options.signal,
      timeoutMs: this.options.timeoutMs,
      secrets: [credential.token],
    })
    for await (const chunk of responseChunks(response, { signal: options.signal, secrets: [credential.token], stop: options.stop })) {
      if (chunk.type === 'usage') await this.options.onUsage?.(options.model, chunk.usage)
      yield chunk
    }
  }
}
