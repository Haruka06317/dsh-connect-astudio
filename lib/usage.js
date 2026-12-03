import { createHash } from 'node:crypto'
import { importRuntime } from './runtime.js'

const [{ defineDomain, domainTable }, { z }] = await Promise.all([
  importRuntime('@deepseek-ai/dsh-storage-domain'),
  importRuntime('zod'),
])

const usageRecord = z.object({
  date: z.string(),
  account: z.string(),
  model: z.string(),
  requests: z.number().int().nonnegative().default(0),
  inputTokens: z.number().int().nonnegative().default(0),
  outputTokens: z.number().int().nonnegative().default(0),
  reasoningTokens: z.number().int().nonnegative().default(0),
  cacheReadTokens: z.number().int().nonnegative().default(0),
})

export const ASTUDIO_USAGE_DOMAIN = defineDomain({
  name: 'dsh_connect_astudio_usage',
  version: 1,
  tables: { daily: domainTable(usageRecord) },
})

const COUNT_FIELDS = ['requests', 'inputTokens', 'outputTokens', 'reasoningTokens', 'cacheReadTokens']
function dayKey(date) { return date.toISOString().slice(0, 10) }
function validCount(value) { return Number.isSafeInteger(value) && value >= 0 ? value : 0 }
function recordKey(date, account, model) {
  const digest = createHash('sha256').update(`${account}\0${model}`).digest('hex').slice(0, 24)
  return `${date}-${digest}`
}
function blank(date, account, model) {
  return { date, account, model, requests: 0, inputTokens: 0, outputTokens: 0, reasoningTokens: 0, cacheReadTokens: 0 }
}
function add(row, usage) {
  const next = { ...row }
  for (const field of COUNT_FIELDS) next[field] = validCount(row[field]) + (field === 'requests' ? 1 : validCount(usage[field]))
  return next
}

export class AStudioUsageStore {
  constructor(onError = () => {}) {
    this.domain = null
    this.memory = new Map()
    this.pending = Promise.resolve()
    this.onError = onError
  }

  get persistent() { return this.domain !== null }

  async setDomain(domain) {
    this.domain = domain ?? null
    if (!domain) return
    for (const [key, value] of this.memory) {
      const current = domain.table('daily').get(key)
      if (current) {
        await domain.table('daily').update(key, row => {
          const next = { ...row }
          for (const field of COUNT_FIELDS) next[field] = validCount(row[field]) + validCount(value[field])
          return next
        })
      } else await domain.table('daily').put(key, value)
    }
    this.memory.clear()
  }

  record({ account = 'default', model, usage = {} }) {
    if (typeof model !== 'string' || !model) return Promise.resolve()
    const date = dayKey(new Date())
    const accountKey = typeof account === 'string' && account ? account : 'default'
    const key = recordKey(date, accountKey, model)
    if (!this.domain) {
      this.memory.set(key, add(this.memory.get(key) ?? blank(date, accountKey, model), usage))
      return this.pending
    }
    this.pending = this.pending.then(async () => {
      if (!this.domain) {
        this.memory.set(key, add(this.memory.get(key) ?? blank(date, accountKey, model), usage))
        return
      }
      const table = this.domain.table('daily')
      if (table.get(key)) await table.update(key, row => add(row, usage))
      else await table.put(key, add(blank(date, accountKey, model), usage))
    }).catch(error => { this.onError(error) })
    return this.pending
  }

  summary(days = 30, account) {
    const cutoff = new Date(Date.now() - (days - 1) * 86400000).toISOString().slice(0, 10)
    const rows = new Map(this.domain ? this.domain.table('daily').entries() : [])
    for (const [key, value] of this.memory) rows.set(key, value)
    const total = { days, requests: 0, inputTokens: 0, outputTokens: 0, reasoningTokens: 0, cacheReadTokens: 0, models: [] }
    const models = new Map()
    for (const row of rows.values()) {
      if (row.date < cutoff || account && row.account !== account) continue
      for (const field of COUNT_FIELDS) total[field] += validCount(row[field])
      const aggregate = models.get(row.model) ?? { model: row.model, requests: 0, inputTokens: 0, outputTokens: 0, reasoningTokens: 0, cacheReadTokens: 0 }
      for (const field of COUNT_FIELDS) aggregate[field] += validCount(row[field])
      models.set(row.model, aggregate)
    }
    total.models = [...models.values()].sort((a, b) => b.outputTokens - a.outputTokens)
    return total
  }

  async close() {
    await this.pending
    const domain = this.domain
    this.domain = null
    await domain?.close()
  }
}
