import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import { AStudioResponsesAdapter } from '../lib/adapter.js'

async function server(t) {
  const requests = []
  const fixture = http.createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    requests.push({ path: req.url, body: JSON.parse(Buffer.concat(chunks).toString('utf8')), headers: req.headers })
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end('data: ' + JSON.stringify({ type: 'response.completed', response: { output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'fixture response' }] }], usage: { input_tokens: 3, output_tokens: 2 } } }) + '\n\n')
  })
  fixture.listen(0, '127.0.0.1')
  await once(fixture, 'listening')
  t.after(async () => { fixture.closeAllConnections(); await new Promise(resolve => fixture.close(resolve)) })
  return { requests, baseURL: `http://127.0.0.1:${fixture.address().port}/v1` }
}
const model = { id: 'fixture', name: 'Fixture', contextWindow: 10000, maxTokens: 100, input: ['text', 'image'], reasoningEfforts: ['off', 'high'] }
const options = () => ({ provider: 'astudio', model: 'fixture', system: 'fixture system', messages: [{ role: 'user', content: [{ type: 'text', text: 'fixture prompt' }] }], reasoningEffort: 'off', maxTokens: 12 })

test('adapter sends Responses requests with current credentials, sampling and canonical usage', async t => {
  const endpoint = await server(t)
  let reads = 0
  const adapter = new AStudioResponsesAdapter({ ...endpoint, models: [model], resolveCredential: async () => ({ token: `synthetic-token-${++reads}` }) })
  for (let i = 0; i < 2; i++) {
    const chunks = await Array.fromAsync(adapter.stream(options()))
    assert.equal(chunks.find(chunk => chunk.type === 'text-delta').text, 'fixture response')
    assert.equal(chunks.at(-2).type, 'usage')
    assert.equal(chunks.at(-1).reason.kind, 'stop')
  }
  assert.equal(endpoint.requests.length, 2)
  assert.equal(endpoint.requests[0].path, '/v1/responses')
  assert.notEqual(endpoint.requests[0].headers.authorization, endpoint.requests[1].headers.authorization)
  assert.equal(endpoint.requests[0].body.instructions, 'fixture system')
  assert.equal(endpoint.requests[0].body.reasoning.effort, 'none')
  assert.equal(endpoint.requests[0].body.max_output_tokens, 12)
  assert.equal(endpoint.requests[0].body.store, false)
})

test('prepared call retains image capability across a catalog update and resolves actual image bytes', async t => {
  const endpoint = await server(t)
  const adapter = new AStudioResponsesAdapter({ ...endpoint, models: [model], resolveCredential: async () => ({ token: 'synthetic-token' }), resolveImage: async () => ({ mediaType: 'image/png', data: Buffer.from([1, 2, 3]) }) })
  const prepared = await adapter.prepareCall('astudio', 'fixture')
  adapter.setModels([{ ...model, input: ['text'] }])
  const request = options()
  request.messages[0].content.push({ type: 'image', attachment: { id: 'fixture-image' } })
  const chunks = await Array.fromAsync(prepared.stream(request))
  assert.equal(chunks.at(-1).reason.kind, 'stop')
  assert.match(endpoint.requests[0].body.input[0].content[1].image_url, /^data:image\/png;base64,/)
  await assert.rejects(Array.fromAsync(adapter.stream(request)), { code: 'UNSUPPORTED_CONTENT' })
})
