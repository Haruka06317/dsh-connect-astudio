import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { resolveStateLocation, credentialStatus, readCredential } from '../lib/auth.js'
import { readCachedCatalog, modelsFromPayload, toResolvedModel } from '../lib/catalog.js'
import { AStudioConnector } from '../lib/connector.js'
import { AStudioError } from '../lib/protocol.js'

const models = [{ id: 'fixture-model', name: 'Fixture model', contextWindow: 10000, maxTokens: 1000, input: ['text', 'image'], reasoningEfforts: ['off', 'high'] }]
const token = exp => `fixture.${Buffer.from(JSON.stringify({ exp })).toString('base64url')}.fixture`
async function directory(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'astudio-fixture-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  return dir
}
async function session(t, value) {
  const dir = await directory(t)
  await fs.writeFile(path.join(dir, 'astron-session.json'), JSON.stringify(value))
  return dir
}

test('explicit stateDir wins over environment; blank stateDir falls through to environment', async t => {
  const before = process.env.ASTUDIO_STATE_DIR
  t.after(() => { if (before === undefined) delete process.env.ASTUDIO_STATE_DIR; else process.env.ASTUDIO_STATE_DIR = before })
  process.env.ASTUDIO_STATE_DIR = await directory(t)
  const explicit = await directory(t)
  assert.deepEqual(await resolveStateLocation({ stateDir: explicit }), { path: explicit, source: 'config', envOverride: false })
  assert.equal((await resolveStateLocation({ stateDir: '  ' })).source, 'env')
})

test('credential summary preserves expired facts while request authentication rejects expiry', async t => {
  const dir = await session(t, { accountId: 'synthetic-account', modelBearerToken: token(1) })
  const status = await credentialStatus({ stateDir: dir })
  assert.equal(status.credential.expired, true)
  assert.equal(status.sessionFile, true)
  assert.equal(status.ready, false)
  assert.equal(status.error.code, 'AUTH')
  assert.doesNotMatch(JSON.stringify(status), /synthetic-account|modelBearerToken|fixture\.ey/)
  await assert.rejects(readCredential({ stateDir: dir }), { code: 'AUTH' })
})

test('missing and malformed session files have distinct existence and error facts', async t => {
  const dir = await directory(t)
  const missing = await credentialStatus({ stateDir: dir })
  assert.equal(missing.sessionFile, false)
  assert.equal(missing.error.code, 'MISSING_CREDENTIAL')
  await fs.writeFile(path.join(dir, 'astron-session.json'), '{partial')
  const malformed = await credentialStatus({ stateDir: dir })
  assert.equal(malformed.sessionFile, true)
  assert.equal(malformed.error.code, 'INVALID_CREDENTIAL')
})

test('opaque and wrongly typed credentials return stable facts instead of TypeError', async t => {
  const dir = await session(t, { accountId: 'synthetic-account', modelBearerToken: 42, loginMethod: 'sms' })
  assert.equal((await credentialStatus({ stateDir: dir })).credential.present, false)
  await fs.writeFile(path.join(dir, 'astron-session.json'), JSON.stringify({ accountId: 'synthetic-account', modelBearerToken: 'opaque-fixture', loginMethod: 'sms' }))
  const status = await credentialStatus({ stateDir: dir })
  assert.equal(status.ready, true)
  assert.equal(status.credential.expired, null)
  assert.equal(status.credential.length, 14)
  assert.doesNotMatch(JSON.stringify(status), /opaque-fixture/)
})

test('credentials are reread after AStudio changes its session, without writing it', async t => {
  const dir = await session(t, { accountId: 'synthetic-account', modelBearerToken: 'opaque-fixture-one', loginMethod: 'sms' })
  const first = await readCredential({ stateDir: dir })
  const raw = JSON.stringify({ accountId: 'synthetic-account', modelBearerToken: 'opaque-fixture-two', loginMethod: 'sms' })
  await fs.writeFile(path.join(dir, 'astron-session.json'), raw)
  const second = await readCredential({ stateDir: dir })
  assert.notEqual(first.fingerprint, second.fingerprint)
  assert.equal(await fs.readFile(path.join(dir, 'astron-session.json'), 'utf8'), raw)
})

test('aborted authentication uses ABORTED before any directory resolution', async () => {
  const signal = AbortSignal.abort()
  await assert.rejects(readCredential({}, signal), { code: 'ABORTED' })
})

test('cache normalization retains image support, reasoning efforts and valid default', async t => {
  const dir = await directory(t)
  await fs.writeFile(path.join(dir, 'provider-model-catalog-v1.json'), JSON.stringify({ models: [{ ...models[0], defaultEffort: 'high' }] }))
  const result = readCachedCatalog(dir)
  assert.equal(result.source, 'cache')
  assert.deepEqual(result.models[0].input, ['text', 'image'])
  assert.deepEqual(result.models[0].reasoningEfforts, ['off', 'high'])
  assert.equal(toResolvedModel('astudio', result.models[0]).reasoning.defaultEffort, 'high')
})

test('catalog de-duplicates ids, retains limits, and drops an unsupported default effort', () => {
  const result = modelsFromPayload({ code: 0, data: { models: [{ ...models[0], defaultEffort: 'undefined' }, models[0], { id: '' }] } })
  assert.equal(result.length, 1)
  assert.equal(result[0].contextWindow, 10000)
  assert.equal(result[0].defaultEffort, undefined)
  assert.throws(() => modelsFromPayload({ code: 0, data: {} }), { code: 'DISCOVERY_FAILED' })
})

function connector(t, overrides = {}) {
  const config = { stateDir: 'fixture', timeoutMs: 1000 }
  const published = []
  let requests = 0
  const controller = new AStudioConnector({
    config,
    adapter: { setModels: value => published.push(value) },
    modelsUpdated() {},
    resolveStateDir: async () => '/fixture/userdata',
    readCredential: async () => ({ token: 'opaque-fixture' }),
    credentialStatus: async () => ({ ready: true, credential: { present: true, length: 14, expired: null }, stateDir: { path: '/fixture/userdata', source: 'config', envOverride: false }, sessionFile: true, error: null }),
    readCachedCatalog: () => ({ source: 'cache', models }),
    fetchCatalog: async () => { ++requests; return models },
    saveConfig: async changes => Object.assign(config, changes),
    managedAccountRoot: () => path.join(os.tmpdir(), 'astudio-fixture-managed-accounts'),
    readAccountDirectories: async () => [],
    stream: async function* () { yield { type: 'text-delta', text: 'OK' }; yield { type: 'finish', reason: { kind: 'stop' } } },
    ...overrides,
  })
  t.after(() => controller.dispose())
  return { controller, config, published, requests: () => requests }
}

test('status does not infer network availability from built-in catalog membership', async t => {
  const { controller, requests } = connector(t)
  const value = await controller.manage({ action: 'status' })
  assert.equal(value.snapshot.status, 'ready')
  assert.equal(value.snapshot.catalog.source, 'builtin')
  assert.equal(requests(), 0)
})

test('refresh updates both public catalog and actual adapter metadata', async t => {
  const { controller, published, requests } = connector(t)
  const value = await controller.manage({ action: 'refresh' })
  assert.equal(value.ok, true)
  assert.equal(value.snapshot.catalog.source, 'live')
  assert.equal(value.snapshot.status, 'available')
  assert.deepEqual(published.at(-1), models.map(model => ({ ...model, enabled: true })))
  assert.equal(requests(), 1)
})

test('failed refresh keeps usable cache but reports failure and a non-connected status', async t => {
  const { controller } = connector(t, { fetchCatalog: async () => { throw new AStudioError('upstream down', 'SERVER') } })
  const value = await controller.manage({ action: 'refresh' })
  assert.equal(value.ok, false)
  assert.equal(value.error.code, 'SERVER')
  assert.equal(value.snapshot.catalog.source, 'cache')
  assert.equal(value.snapshot.catalog.models.length, 1)
  assert.equal(value.snapshot.status, 'ready')
})

test('configuration save validates settings and never performs inference or a catalog request', async t => {
  const { controller, config, requests } = connector(t)
  const value = await controller.manage({ action: 'settings', stateDir: ' new-fixture ', timeoutMs: 2000 })
  assert.equal(value.ok, true)
  assert.equal(config.stateDir, 'new-fixture')
  assert.equal(config.timeoutMs, 2000)
  assert.equal(requests(), 0)
  assert.equal((await controller.manage({ action: 'settings', timeoutMs: 0 })).error.code, 'INVALID_CONFIG')
  assert.equal((await controller.manage({ action: 'settings', stateDir: 'bad\npath' })).error.code, 'INVALID_CONFIG')
})

test('the points capsule position defaults to the dock, saves inside, and rejects unknown seats', async t => {
  const { controller, config } = connector(t)
  assert.equal(config.balancePosition, undefined, 'no position is written until the user picks one')
  assert.equal((await controller.manage({ action: 'status' })).snapshot.settings.balancePosition, 'below')
  const saved = await controller.manage({ action: 'settings', balancePosition: 'inside' })
  assert.equal(saved.ok, true)
  assert.equal(config.balancePosition, 'inside')
  assert.equal(saved.snapshot.settings.balancePosition, 'inside')
  assert.equal((await controller.manage({ action: 'settings', balancePosition: 'floating' })).error.code, 'INVALID_CONFIG')
  assert.equal(config.balancePosition, 'inside', 'an invalid value leaves the stored one untouched')
})

test('one explicit selected-model test returns only timing and does not fall through to other models', async t => {
  const calls = []
  const { controller } = connector(t, { stream: async function* (options) { calls.push(options); yield { type: 'text-delta', text: 'private-output' }; yield { type: 'finish', reason: { kind: 'stop' } } } })
  await controller.refresh()
  const value = await controller.manage({ action: 'test', model: 'fixture-model' })
  assert.equal(value.ok, true)
  assert.equal(value.test.model, 'fixture-model')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].reasoningEffort, 'off')
  assert.equal(calls[0].maxTokens, 32)
  assert.doesNotMatch(JSON.stringify(value), /private-output|opaque-fixture/)
  assert.equal((await controller.manage({ action: 'test', model: 'not-in-catalog' })).error.code, 'INVALID_MODEL')
  assert.equal(calls.length, 1)
})

test('canonical error finish and empty output fail a test rather than reporting success', async t => {
  const { controller } = connector(t, { stream: async function* () { yield { type: 'finish', reason: { kind: 'error', failure: { code: 'QUOTA', message: 'quota exhausted' } } } } })
  await controller.refresh()
  assert.equal((await controller.manage({ action: 'test', model: 'fixture-model' })).error.code, 'QUOTA')
  controller.options.stream = async function* () { yield { type: 'finish', reason: { kind: 'stop' } } }
  assert.equal((await controller.manage({ action: 'test', model: 'fixture-model' })).error.code, 'EMPTY_RESPONSE')
})

test('timeout-only settings preserve the live catalog and a directory change loads its local cache', async t => {
  const { controller } = connector(t)
  await controller.refresh()
  const timeout = await controller.manage({ action: 'settings', timeoutMs: 5000 })
  assert.equal(timeout.snapshot.catalog.source, 'live')
  const changed = await controller.manage({ action: 'settings', stateDir: 'new-fixture' })
  assert.equal(changed.snapshot.catalog.source, 'cache')
  assert.equal(changed.snapshot.catalog.models[0].id, 'fixture-model')
})

test('one caller cancellation does not abort another concurrent refresh', async t => {
  const { controller } = connector(t, { fetchCatalog: async (_token, signal) => {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, 15)
      signal.addEventListener('abort', () => { clearTimeout(timer); reject(new AStudioError('cancelled', 'ABORTED')) }, { once: true })
    })
    return models
  } })
  const abort = new AbortController()
  const first = controller.manage({ action: 'refresh' }, abort.signal)
  const second = controller.manage({ action: 'refresh' })
  await new Promise(done => setImmediate(done))
  abort.abort()
  assert.equal((await first).error.code, 'ABORTED')
  assert.equal((await second).ok, true)
  assert.equal(controller.catalog.source, 'live')
})

test('old refresh responses cannot republish after settings change or disposal', async t => {
  let resolve
  const pending = new Promise(done => { resolve = done })
  const { controller, published } = connector(t, { fetchCatalog: () => pending })
  const refresh = controller.manage({ action: 'refresh' })
  await new Promise(done => setImmediate(done))
  assert.equal((await controller.manage({ action: 'settings', stateDir: 'changed' })).ok, true)
  const afterSave = published.length
  resolve(models)
  assert.equal((await refresh).ok, false)
  assert.equal(published.length, afterSave)
  controller.dispose()
  assert.equal((await controller.manage({ action: 'status' })).error.code, 'ABORTED')
})

test('model settings update aliases, visibility, reasoning and sampling defaults', async t => {
  const { controller, config, published } = connector(t)
  await controller.refresh()
  const value = await controller.manage({ action: 'model-settings', model: 'fixture-model', alias: 'Friendly', enabled: false, reasoningEffort: 'high', maxTokens: 2048, temperature: 0, topP: 0.5 })
  assert.equal(value.ok, true)
  assert.equal(value.snapshot.catalog.models[0].name, 'Friendly')
  assert.equal(value.snapshot.catalog.models[0].enabled, false)
  assert.equal(value.snapshot.catalog.models[0].defaultEffort, 'high')
  assert.equal(value.snapshot.catalog.models[0].temperature, 0)
  assert.equal(value.snapshot.catalog.models[0].topP, 0.5)
  assert.deepEqual(published.at(-1), [])
  assert.equal(config.modelOverrides['fixture-model'].maxTokens, 2048)
  assert.equal((await controller.manage({ action: 'test', model: 'fixture-model' })).error.code, 'INVALID_MODEL')
  assert.equal((await controller.manage({ action: 'model-settings', model: 'fixture-model', enabled: true })).ok, true)
  assert.equal(published.at(-1)[0].name, 'Friendly')
  assert.equal((await controller.manage({ action: 'model-settings', model: 'fixture-model', topP: 0 })).error.code, 'INVALID_CONFIG')
})

test('local account add/select/remove uses directory identities without exposing account credentials', async t => {
  const { controller, config } = connector(t)
  const added = await controller.manage({ action: 'account-add', label: 'Second', stateDir: 'D:\\second\\userdata' })
  assert.equal(added.ok, true)
  assert.equal(config.accounts.length, 1)
  assert.equal(config.activeAccountId, config.accounts[0].id)
  assert.equal(config.stateDir, 'D:\\second\\userdata')
  assert.equal(added.snapshot.settings.accounts[0].label, 'Second')
  assert.equal((await controller.manage({ action: 'account-select', accountId: '' })).ok, true)
  assert.equal(config.activeAccountId, '')
  assert.equal((await controller.manage({ action: 'account-remove', accountId: config.accounts[0].id })).ok, true)
  assert.equal(config.accounts.length, 0)
  assert.doesNotMatch(JSON.stringify(added), /modelBearerToken|accountId":"synthetic/)
})

test('status scans known local sessions by default; removal sticks until an explicit rescan', async t => {
  const desktop = await session(t, { accountId: 'desktop-fixture', nickname: 'Desktop', loginMethod: 'sms', mobile: '13800138000', modelBearerToken: token(Math.floor(Date.now() / 1000) + 3600) })
  const { controller, config } = connector(t, {
    resolveStateDir: async () => desktop,
    managedAccountRoot: () => path.join(os.tmpdir(), 'astudio-fixture-managed-accounts'),
    readAccountDirectories: async () => [],
  })
  const status = await controller.manage({ action: 'status' })
  assert.equal(status.ok, true)
  assert.equal(status.accountScan.discovered, 1)
  assert.equal(config.accounts.length, 1)
  assert.equal(config.accounts[0].label, 'Desktop')
  assert.equal(config.activeAccountId, config.accounts[0].id)
  const id = config.accounts[0].id
  assert.equal((await controller.manage({ action: 'account-remove', accountId: id })).ok, true)
  assert.equal(config.accounts.length, 0)
  assert.equal((await controller.manage({ action: 'status' })).ok, true)
  assert.equal(config.accounts.length, 0, 'background scanning respects the removed directory')
  const rescanned = await controller.manage({ action: 'accounts-scan' })
  assert.equal(rescanned.ok, true)
  assert.equal(rescanned.accountScan.added, 1)
  assert.equal(config.accounts.length, 1)
})

test('a successful sign-in registers its own account directory and becomes active', async t => {
  const root = await directory(t)
  const written = []
  const { controller, config } = connector(t, {
    managedAccountDir: id => path.join(root, id ? 'a' + id : ''),
    ensureDir: async () => {},
    writeSession: async (dir, session) => { written.push({ dir, session }) },
    loginClient: {
      loginWithPassword: async input => {
        assert.deepEqual(input, { accountName: 'someone', accountPwd: 'secret123', captcha: { geetestChallenge: 'c', geetestValidate: 'v', geetestSeccode: 's' } })
        return { accountId: 'acc-42', nickname: 'Someone', mobile: '13800138000', modelBearerToken: 'opaque-fixture', loginMethod: 'password' }
      },
    },
  })
  const result = await controller.manage({ action: 'login-password', accountName: 'someone', accountPwd: 'secret123', captcha: { geetestChallenge: 'c', geetestValidate: 'v', geetestSeccode: 's' } })
  assert.equal(result.ok, true)
  assert.equal(config.accounts.length, 1)
  assert.equal(config.activeAccountId, config.accounts[0].id)
  assert.equal(config.accounts[0].label, 'Someone')
  // The session goes to a directory owned by that account id, never to the shared desktop userdata.
  assert.equal(written.length, 1)
  assert.equal(path.basename(written[0].dir), 'aacc-42')
  assert.equal(config.stateDir, written[0].dir)
  // The public snapshot carries identity facts but no session token.
  assert.equal(result.snapshot.accounts[0].label, 'Someone')
  assert.doesNotMatch(JSON.stringify(result), /opaque-fixture|secret123/)
})

test('signing in again with the same account updates the row instead of duplicating it', async t => {
  const root = await directory(t)
  const session = { accountId: 'acc-42', nickname: 'Someone', loginMethod: 'password', modelBearerToken: 'opaque-fixture' }
  const { controller, config } = connector(t, {
    managedAccountDir: id => path.join(root, id ? 'a' + id : ''),
    ensureDir: async () => {},
    writeSession: async () => {},
    loginClient: { loginWithPassword: async () => session, loginWithSms: async () => session },
  })
  await controller.manage({ action: 'login-password', accountName: 'a', accountPwd: '123456', captcha: { geetestChallenge: 'c', geetestValidate: 'v', geetestSeccode: 's' } })
  await controller.manage({ action: 'login-sms', mobile: '13800138000', verifyCode: '123456' })
  assert.equal(config.accounts.length, 1)
  assert.equal(config.accounts[0].label, 'Someone')
})

test('logout drops a managed account and its directory but leaves a registered one alone', async t => {
  const root = await directory(t)
  const removed = []
  const outside = await session(t, { accountId: 'acc-outside', modelBearerToken: 'opaque-fixture', loginMethod: 'sms' })
  const config = { stateDir: '', timeoutMs: 1000, accounts: [], activeAccountId: '' }
  const controller = new AStudioConnector({
    config,
    adapter: { setModels() {} },
    modelsUpdated() {},
    resolveStateDir: async cfg => cfg.stateDir || path.join(root, 'default-empty'),
    readCredential: async () => ({ token: 'opaque-fixture' }),
    credentialStatus: async () => ({ ready: true, credential: { present: true, length: 14, expired: null }, stateDir: { path: '', source: 'config', envOverride: false }, sessionFile: true, error: null }),
    readCachedCatalog: () => ({ source: 'cache', models }),
    fetchCatalog: async () => models,
    saveConfig: async changes => Object.assign(config, changes),
    managedAccountRoot: () => root,
    readAccountDirectories: async () => [],
    managedAccountDir: id => path.join(root, id ? 'a' + id : ''),
    ensureDir: async () => {},
    writeSession: async () => {},
    removeDir: async dir => { removed.push(dir) },
    deleteSession: async () => true,
    stream: async function* () { yield { type: 'finish', reason: { kind: 'stop' } } },
    loginClient: { loginWithPassword: async () => ({ accountId: 'acc-42', nickname: 'Managed', modelBearerToken: 'opaque-fixture', loginMethod: 'password' }) },
  })
  t.after(() => controller.dispose())
  await controller.manage({ action: 'login-password', accountName: 'a', accountPwd: '123456', captcha: { geetestChallenge: 'c', geetestValidate: 'v', geetestSeccode: 's' } })
  assert.equal(config.accounts.length, 1)
  const managedId = config.accounts[0].id
  const out = await controller.manage({ action: 'logout' })
  assert.equal(out.ok, true)
  assert.equal(config.accounts.length, 0)
  assert.equal(removed.length, 1, 'the managed directory is cleaned up')
  assert.equal(path.basename(removed[0]), 'aacc-42')
  assert.notEqual(managedId, undefined)
  // A directory the user registered by hand is only logged out, never deleted.
  await controller.manage({ action: 'account-add', label: 'Desktop', stateDir: outside })
  const manual = await controller.manage({ action: 'logout' })
  assert.equal(manual.ok, true)
  assert.equal(config.accounts.length, 1)
  assert.equal(removed.length, 1)
})

test('points balance is read without inference and exposes only allowlisted numeric values', async t => {
  const values = { totalAmount: 100, totalBalance: 80, memberTotal: 40, memberBalance: 30, buyTotal: 50, buyBalance: 45, activityTotal: 10, activityBalance: 5 }
  const { controller } = connector(t, {
    readAccountSession: async () => ({ accountId: 'private-account', token: 'private-token', ssoSessionId: 'private-session' }),
    fetchPointsBalance: async session => { assert.equal(session.token, 'private-token'); return values },
  })
  const first = await controller.manage({ action: 'balance' })
  assert.equal(first.ok, true)
  assert.equal(first.snapshot.balance.values.totalBalance, 80)
  assert.equal(first.snapshot.balance.change, null)
  const second = await controller.manage({ action: 'balance' })
  assert.equal(second.snapshot.balance.change, 0)
  assert.doesNotMatch(JSON.stringify(second), /private-account|private-token|private-session/)
})
