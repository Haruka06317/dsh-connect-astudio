import { readCredential, credentialStatus } from '../lib/auth.js'
import { fetchCatalog } from '../lib/catalog.js'
import { AStudioResponsesAdapter } from '../lib/adapter.js'
import { AStudioConnector } from '../lib/connector.js'

const argument = key => { const index = process.argv.indexOf(key); return index >= 0 ? process.argv[index + 1] : undefined }
const config = { stateDir: argument('--state-dir'), timeoutMs: 30000 }
try {
  const status = await credentialStatus(config)
  console.log(JSON.stringify({ stateDir: status.stateDir, sessionFile: status.sessionFile, credential: status.credential, ...(status.error ? { error: { code: status.error.code, message: status.error.message } } : {}) }, null, 2))
  if (!status.ready) { process.exitCode = 1 }
  else {
    const credential = await readCredential(config)
    const models = await fetchCatalog(credential.token)
    console.log(JSON.stringify({ modelCount: models.length, models: models.map(model => ({ id: model.id, name: model.name, input: model.input, contextWindow: model.contextWindow, maxTokens: model.maxTokens })) }, null, 2))
    // Only an explicit --chat flag sends an inference request.
    if (process.argv.includes('--chat')) {
      const selected = argument('--model')
      if (!selected) throw Object.assign(new Error('Provide --model MODEL_ID with --chat to test one model.'), { code: 'INVALID_MODEL' })
      const adapter = new AStudioResponsesAdapter({ models, resolveCredential: signal => readCredential(config, signal) })
      const connector = new AStudioConnector({ config, adapter, stream: options => adapter.stream(options) })
      connector.catalog = { models, source: 'live', updatedAt: null, error: null }
      adapter.setModels(models)
      try {
        const result = await connector.manage({ action: 'test', model: selected })
        console.log(JSON.stringify(result.ok ? { ok: true, test: result.test } : { ok: false, error: result.error }, null, 2))
        if (!result.ok) process.exitCode = 1
      } finally { connector.dispose() }
    }
  }
} catch (error) {
  // Do not dump an upstream body, credential, or stack trace.
  console.error(JSON.stringify({ ok: false, error: { code: error?.code ?? 'VERIFY_FAILED' } }))
  process.exitCode = 1
}
