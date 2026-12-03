import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import * as plugin from '../lib/host.js'
import { AStudioResponsesAdapter } from '../lib/adapter.js'

const anchor = createRequire(path.join(process.env.DSH_INSTALL_DIR, 'package.json'))
const load = name => import(pathToFileURL(anchor.resolve(name)).href)
const { Context, Service } = await load('@deepseek-ai/cordis')
const { default: LlmRuntime } = await load('@deepseek-ai/dsh-llm')

async function fixture(t, options = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'astudio-host-'))
  await fs.writeFile(path.join(directory, 'astron-session.json'), JSON.stringify({ accountId: 'fixture', modelBearerToken: 'fixture.' + Buffer.from('{"exp":1}').toString('base64url') + '.expired' }))
  const root = new Context()
  const tools = [], routes = new Map()
  class Tools extends Service {
    constructor(ctx) { super(ctx, 'tools') }
    register(tool) { tools.push(tool); return this.ctx.effect(() => () => { tools.splice(tools.indexOf(tool), 1) }) }
  }
  class Connection extends Service {
    constructor(ctx) { super(ctx, 'connection') }
    get rpc() { const ctx = this.ctx; return { handle(channel, handler) { routes.set(channel, handler); return ctx.effect(() => () => { routes.delete(channel) }) } } }
    requestRejection() { return undefined }
    get browserPeer() { return { principal: { kind: 'owner' } } }
  }
  class WebServer extends Service {
    constructor(ctx) { super(ctx, 'webServer'); this.host = '127.0.0.1'; this.protocol = 'http:' }
    register(route) { routes.set(route.path, route); return () => { routes.delete(route.path) } }
  }
  await root.plugin(LlmRuntime)
  await root.plugin(Tools)
  await root.plugin(Connection)
  await root.plugin(WebServer)
  // Squat the provider's directory key so the plugin's second registration throws DUPLICATE_DIRECTORY.
  if (options.squatDirectory) root.llm.registerConfigurableProviders([{ provider: 'astudio', displayName: 'Squatter', settingsNs: 'squatter', settingsPath: [], declared: false }])
  const fiber = root.plugin(plugin, { stateDir: directory, timeoutMs: 30000 })
  t.after(async () => { await root.fiber.dispose(); await fs.rm(directory, { recursive: true, force: true }) })
  if (options.squatDirectory) await assert.rejects(async () => { await fiber })
  else await fiber
  return { root, fiber, tools, routes }
}

test('real Cordis activation registers provider, schema-backed tool and authenticated channel', async t => {
  const { root, tools, routes } = await fixture(t)
  assert.deepEqual(root.llm.listProviders(), [{ id: 'astudio', name: 'AStudio' }])
  assert.equal(root.llm.listConfigurableProviders()[0].settingsNs, 'dsh-connect-astudio')
  assert.equal(tools[0].name, 'astudio_manage')
  // The capsule seat is a persisted preference, so it belongs in the patch-editable Config rather than in page state.
  // Volatile fields resolve their defaults through the JSON-schema projection, not the instance, so assert shape here.
  assert.ok(Object.keys(new plugin.Config({})).includes('balancePosition'))
  assert.ok(routes.has('/astudio'))
  const models = await root.llm.listModels('astudio')
  assert.ok(models.length > 0)
})

function request(route, body) {
  return new Promise((resolve, reject) => {
    const chunks = []
    const req = {
      method: 'POST',
      headers: {},
      async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify(body)) },
    }
    const res = {
      statusCode: 0,
      headers: {},
      writableEnded: false,
      writeHead(code, headers) { this.statusCode = code; Object.assign(this.headers, headers ?? {}) },
      end(text) { this.writableEnded = true; resolve({ status: this.statusCode, body: text ? JSON.parse(text) : undefined }) },
      on() {},
    }
    Promise.resolve(route.handler(req, res)).catch(reject)
  })
}

test('UI carrier and agent tool read exactly the same credential summary through the installed tool DSL', async t => {
  const { tools, routes } = await fixture(t)
  const signal = new AbortController().signal
  const reply = await request(routes.get('/astudio'), { type: 'client-request', rpcId: 'fixture', method: 'manage', payload: { action: 'status' } })
  const ui = reply.body.result.value
  const agent = await tools[0].execute({ action: 'status' }, { signal })
  assert.deepEqual(ui, agent)
  assert.equal(agent.snapshot.credential.expired, true)
  assert.equal(agent.snapshot.canConfigure, false)
  assert.doesNotMatch(JSON.stringify(agent), /modelBearerToken|\.expired|accountId/)
})

test('the browser route answers a malformed envelope and a wrong method without leaking details', async t => {
  const { routes } = await fixture(t)
  const malformed = await request(routes.get('/astudio'), { not: 'an envelope' })
  assert.equal(malformed.status, 400)
  assert.equal(malformed.body.type, 'server-response')
  assert.equal(malformed.body.result.ok, false)
  const unknown = await request(routes.get('/astudio'), { type: 'client-request', rpcId: 'fixture', method: 'nope', payload: {} })
  assert.equal(unknown.body.result.ok, false)
  assert.equal(unknown.body.result.error.code, 'NOT_FOUND')
  const getReply = await new Promise(resolve => {
    const res = { statusCode: 0, headers: {}, writableEnded: false, writeHead(code, headers) { this.statusCode = code; Object.assign(this.headers, headers ?? {}) }, end() { this.writableEnded = true; resolve({ status: this.statusCode }) }, on() {} }
    routes.get('/astudio').handler({ method: 'GET', headers: {} }, res)
  })
  assert.equal(getReply.status, 405)
})

test('the plugin registers a real POST route the browser can reach, not just an in-process RPC channel', async t => {
  const { routes } = await fixture(t)
  // `connection.rpc.handle` never reached the caller scope in this composition (verified live: the static
  // fallback answered 405), so the browser route must be registered on webServer itself.
  assert.ok(routes.has('/astudio'), 'webServer route /astudio is registered')
  const route = routes.get('/astudio')
  assert.equal(route.kind, 'prefix')
  assert.equal(typeof route.handler, 'function')
})

test('plugin teardown withdraws provider, tool and UI channel together', async t => {
  const { fiber, root, tools, routes } = await fixture(t)
  await fiber.dispose()
  assert.equal(root.llm.listProviders().length, 0)
  assert.equal(root.llm.listConfigurableProviders().length, 0)
  assert.equal(tools.length, 0)
  assert.equal(routes.size, 0)
})

test('discovery updates adapter metadata without losing capabilities', async () => {
  const adapter = new AStudioResponsesAdapter({ models: [], resolveCredential: async () => ({ token: 'fixture' }), refreshModels: async () => [{ id: 'new', name: 'New', contextWindow: 12345, maxTokens: 500, input: ['text', 'image'] }] })
  const discovered = await adapter.discoverModels({ provider: 'astudio' })
  assert.equal(discovered[0].contextWindow, 12345)
  assert.equal((await adapter.resolveModel('astudio', 'new')).defaultMaxTokens, 500)
  assert.deepEqual((await adapter.listModels('astudio'))[0].inputModalities, ['text', 'image'])
})

// The three registrations are one transaction: the adapter lands first, so a directory collision on the second
// call would otherwise leave a route with no settings entry behind — a half-mounted plugin is harder to read
// than a plugin that never mounted.
test('a collision on a later registration rolls the adapter back', async t => {
  const { root, routes } = await fixture(t, { squatDirectory: true })
  assert.equal(root.llm.listProviders().filter(entry => entry.id === 'astudio').length, 0, 'the adapter was released')
  assert.equal(routes.size, 0, 'and nothing downstream was mounted either')
})
