import test from 'node:test'
import assert from 'node:assert/strict'
import { AStudioUsageStore, ASTUDIO_USAGE_DOMAIN } from '../lib/usage.js'

function domainFixture() {
  const rows = new Map()
  const table = {
    get(key) { return rows.get(key) },
    entries() { return [...rows.entries()][Symbol.iterator]() },
    async put(key, value) { rows.set(key, structuredClone(value)) },
    async update(key, transform) { const next = transform(rows.get(key)); rows.set(key, structuredClone(next)); return next },
  }
  return { table(name) { assert.equal(name, 'daily'); return table }, async close() { this.closed = true }, rows }
}

test('usage declaration is accepted by the real storage-domain package', () => {
  assert.equal(ASTUDIO_USAGE_DOMAIN.name, 'dsh_connect_astudio_usage')
  assert.equal(ASTUDIO_USAGE_DOMAIN.version, 1)
})

test('memory usage aggregates disjoint token counters by model and account', async () => {
  const store = new AStudioUsageStore()
  await store.record({ account: 'one', model: 'model-a', usage: { inputTokens: 10, outputTokens: 4, reasoningTokens: 2, cacheReadTokens: 3 } })
  await store.record({ account: 'one', model: 'model-a', usage: { inputTokens: 5, outputTokens: 2 } })
  await store.record({ account: 'two', model: 'model-a', usage: { inputTokens: 100, outputTokens: 50 } })
  const summary = store.summary(30, 'one')
  assert.equal(summary.requests, 2)
  assert.equal(summary.inputTokens, 15)
  assert.equal(summary.outputTokens, 6)
  assert.equal(summary.reasoningTokens, 2)
  assert.equal(summary.cacheReadTokens, 3)
  assert.equal(summary.models.length, 1)
  assert.equal(store.persistent, false)
})

test('opening durable storage merges pre-open memory without losing existing rows', async () => {
  const store = new AStudioUsageStore()
  const domain = domainFixture()
  const date = new Date().toISOString().slice(0, 10)
  await store.record({ account: 'one', model: 'model-a', usage: { inputTokens: 2, outputTokens: 1 } })
  await domain.table('daily').put('existing', { date, account: 'one', model: 'model-b', requests: 3, inputTokens: 20, outputTokens: 8, reasoningTokens: 0, cacheReadTokens: 0 })
  await store.setDomain(domain)
  assert.equal(store.persistent, true)
  await store.record({ account: 'one', model: 'model-a', usage: { inputTokens: 3, outputTokens: 2 } })
  const summary = store.summary(30, 'one')
  assert.equal(summary.requests, 5)
  assert.equal(summary.inputTokens, 25)
  assert.equal(summary.outputTokens, 11)
  assert.equal(summary.models.length, 2)
  await store.close()
  assert.equal(domain.closed, true)
  assert.equal(store.persistent, false)
})
