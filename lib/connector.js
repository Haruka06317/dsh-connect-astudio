import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { accountKey, credentialStatus, describeAccount, managedAccountDir, managedAccountsRoot, maskMobile, readAccountSession, readCredential, resolveStateDir } from './auth.js'
import { fetchCatalog, fetchPointsBalance, readCachedCatalog, ASTUDIO_BASE_URL, PROVIDER } from './catalog.js'
import { createLoginClient, deleteSessionFile, writeSessionFile, ASTRON_PROFILE, ACCOUNT_NAME_MAX, PASSWORD_MIN, PASSWORD_MAX } from './login.js'
import { AStudioError, checkAbort, redact } from './protocol.js'

export const DEFAULT_TIMEOUT_MS = 600000
const MAX_ACCOUNTS = 32
const MAX_MODEL_OVERRIDES = 500

function get(value) { return typeof value?.get === 'function' ? value.get() : value }
function plainObject(value) { return value !== null && typeof value === 'object' && !Array.isArray(value) }
function clone(value) { return structuredClone(value) }
function same(left, right) {
  try { return JSON.stringify(left) === JSON.stringify(right) } catch { return left === right }
}
function normalizedDirectory(value) { return typeof value === 'string' ? value.replace(/[\\/]+$/, '').toLowerCase() : '' }
function validLoginMethod(value) { return value === 'sms' || value === 'password' || value === 'wechat' }

export function connectionConfig(raw = {}) {
  const accountsValue = get(raw.accounts)
  const accounts = Array.isArray(accountsValue) ? accountsValue.filter(item => plainObject(item)) : []
  const activeAccountId = typeof get(raw.activeAccountId) === 'string' ? get(raw.activeAccountId) : ''
  const balancePosition = get(raw.balancePosition)
  const activeAccount = accounts.find(item => item.id === activeAccountId)
  const overrides = get(raw.modelOverrides)
  const excludedAccountDirs = get(raw.excludedAccountDirs)
  return {
    stateDir: typeof activeAccount?.stateDir === 'string'
      ? activeAccount.stateDir.trim()
      : typeof get(raw.stateDir) === 'string' ? get(raw.stateDir).trim() : '',
    timeoutMs: get(raw.timeoutMs) ?? DEFAULT_TIMEOUT_MS,
    balancePosition: balancePosition === 'inside' || balancePosition === 'below' ? balancePosition : 'below',
    accounts: accounts.map(item => ({ id: item.id, label: item.label, stateDir: item.stateDir })),
    activeAccountId,
    excludedAccountDirs: Array.isArray(excludedAccountDirs) ? excludedAccountDirs.filter(item => typeof item === 'string') : [],
    modelOverrides: plainObject(overrides) ? overrides : {},
  }
}

function failure(error) {
  return {
    code: typeof error?.code === 'string' ? error.code : 'CONNECTOR_ERROR',
    message: redact(error?.message ?? 'AStudio 操作失败，请重试。'),
  }
}

/** Display label for a signed-in session: nickname, then masked mobile, then the login method. */
function accountLabel(session) {
  const nickname = typeof session?.nickname === 'string' ? session.nickname.trim() : ''
  if (nickname) return nickname.slice(0, 80)
  const mobile = maskMobile(session?.mobile)
  if (mobile) return mobile
  const method = session?.loginMethod
  if (method === 'wechat') return '微信账号'
  if (method === 'sms') return '手机号账号'
  return 'AStudio 账号'
}

function validateAccounts(value) {
  if (!Array.isArray(value) || value.length > MAX_ACCOUNTS) throw new AStudioError(`账号目录最多保存 ${MAX_ACCOUNTS} 个条目。`, 'INVALID_CONFIG')
  const ids = new Set(), paths = new Set()
  return value.map(item => {
    if (!plainObject(item) || typeof item.id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(item.id)) throw new AStudioError('账号条目标识格式异常。', 'INVALID_CONFIG')
    const label = typeof item.label === 'string' ? item.label.trim() : ''
    const stateDir = typeof item.stateDir === 'string' ? item.stateDir.trim() : ''
    if (!label || label.length > 80 || /[\0\r\n]/.test(label) || !stateDir || stateDir.length > 32768 || /[\0\r\n]/.test(stateDir)) throw new AStudioError('账号名称或 userdata 目录格式异常。', 'INVALID_CONFIG')
    const normalized = stateDir.replace(/[\\/]+$/, '').toLowerCase()
    if (ids.has(item.id) || paths.has(normalized)) throw new AStudioError('账号标识或 userdata 目录重复。', 'INVALID_CONFIG')
    ids.add(item.id); paths.add(normalized)
    return { id: item.id, label, stateDir }
  })
}

function validateModelOverrides(value) {
  if (!plainObject(value) || Object.keys(value).length > MAX_MODEL_OVERRIDES) throw new AStudioError('模型覆盖配置格式异常。', 'INVALID_CONFIG')
  const result = {}
  for (const [id, item] of Object.entries(value)) {
    if (!id || id.length > 256 || !plainObject(item)) throw new AStudioError('模型覆盖配置格式异常。', 'INVALID_CONFIG')
    const override = {}
    if (item.alias !== undefined) {
      if (typeof item.alias !== 'string' || item.alias.trim().length > 100 || /[\0\r\n]/.test(item.alias)) throw new AStudioError('模型别名最多 100 个字符。', 'INVALID_CONFIG')
      if (item.alias.trim()) override.alias = item.alias.trim()
    }
    if (item.enabled !== undefined) {
      if (typeof item.enabled !== 'boolean') throw new AStudioError('模型启用状态格式异常。', 'INVALID_CONFIG')
      override.enabled = item.enabled
    }
    if (item.reasoningEffort !== undefined) {
      if (typeof item.reasoningEffort !== 'string' || item.reasoningEffort.length > 24) throw new AStudioError('推理档位格式异常。', 'INVALID_CONFIG')
      if (item.reasoningEffort) override.reasoningEffort = item.reasoningEffort
    }
    if (item.maxTokens !== undefined && item.maxTokens !== null && item.maxTokens !== '') {
      if (!Number.isSafeInteger(item.maxTokens) || item.maxTokens < 1 || item.maxTokens > 1000000) throw new AStudioError('单模型最大输出须为 1–1000000。', 'INVALID_CONFIG')
      override.maxTokens = item.maxTokens
    }
    if (item.temperature !== undefined && item.temperature !== null && item.temperature !== '') {
      if (typeof item.temperature !== 'number' || !Number.isFinite(item.temperature) || item.temperature < 0 || item.temperature > 2) throw new AStudioError('温度须为 0–2。', 'INVALID_CONFIG')
      override.temperature = item.temperature
    }
    if (item.topP !== undefined && item.topP !== null && item.topP !== '') {
      if (typeof item.topP !== 'number' || !Number.isFinite(item.topP) || item.topP <= 0 || item.topP > 1) throw new AStudioError('Top P 须大于 0 且不超过 1。', 'INVALID_CONFIG')
      override.topP = item.topP
    }
    if (Object.keys(override).length) result[id] = override
  }
  return result
}

/** One operation implementation shared by the authenticated settings UI and agent tool. */
export class AStudioConnector {
  constructor(options) {
    this.options = options
    this.lifetime = new AbortController()
    this.catalog = { ...readCachedCatalog(), updatedAt: null, error: null }
    this.directory = null
    this.generation = 0
    this.refreshId = 0
    this.appliedRefresh = 0
    this.pending = null
    this.disposed = false
    this.balance = { values: null, updatedAt: null, error: null }
    this.balanceRefreshId = 0
    this.usageDays = 30
    this.loginConfig = null
    this.qr = null
    this.qrResult = null
    this.accountScan = null
    this.publish(this.catalog.models)
  }

  get config() { return connectionConfig(this.options.config) }

  modelSettings(model) {
    const override = this.config.modelOverrides[model.id] ?? {}
    const efforts = model.reasoningEfforts ?? []
    const reasoningEffort = efforts.includes(override.reasoningEffort) ? override.reasoningEffort : model.defaultEffort
    return {
      ...model,
      name: typeof override.alias === 'string' && override.alias ? override.alias : model.name,
      enabled: override.enabled !== false,
      ...(Number.isSafeInteger(override.maxTokens) ? { maxTokens: override.maxTokens } : {}),
      ...(typeof override.temperature === 'number' ? { temperature: override.temperature } : {}),
      ...(typeof override.topP === 'number' ? { topP: override.topP } : {}),
      ...(reasoningEffort ? { defaultEffort: reasoningEffort } : {}),
    }
  }

  allModels() { return this.catalog.models.map(model => this.modelSettings(model)) }
  availableModels() { return this.allModels().filter(model => model.enabled) }

  publish() {
    if (this.disposed) return
    this.options.adapter.setModels(this.availableModels())
    this.options.modelsUpdated?.()
  }

  async snapshot(signal) {
    checkAbort(signal)
    const config = this.config
    const auth = await (this.options.credentialStatus ?? credentialStatus)(config, signal)
    const usage = this.options.usageStore?.summary(this.usageDays, config.activeAccountId || 'default')
      ?? { days: this.usageDays, requests: 0, inputTokens: 0, outputTokens: 0, reasoningTokens: 0, cacheReadTokens: 0, models: [] }
    // Per-account rows come from each entry's own directory; they are identity facts only.
    const accounts = await Promise.all(config.accounts.map(async account => {
      const facts = await (this.options.describeAccount ?? describeAccount)(account.stateDir, signal).catch(error => {
        if (error?.code === 'ABORTED') throw error
        return { present: false, ready: false, error: { code: error?.code ?? 'MISSING_CREDENTIAL' } }
      })
      return {
        id: account.id, label: account.label, active: account.id === config.activeAccountId,
        present: facts.present === true, ready: facts.ready === true,
        expired: typeof facts.expired === 'boolean' ? facts.expired : null,
        expiresAt: facts.expiresAt ?? null,
        nickname: facts.nickname ?? null, mobile: facts.mobile ?? null,
        loginMethod: facts.loginMethod ?? null, loggedInAt: facts.loggedInAt ?? null,
        error: facts.error ? { code: facts.error.code } : null,
      }
    }))
    return {
      status: !auth.ready ? 'unavailable' : this.catalog.source === 'live' && !this.catalog.error ? 'available' : 'ready',
      stateDir: auth.stateDir,
      sessionFile: auth.sessionFile,
      credential: auth.credential,
      error: auth.error ?? this.catalog.error,
      gateway: ASTUDIO_BASE_URL,
      settings: config,
      accounts,
      canConfigure: Boolean(this.options.saveConfig),
      login: { available: true, authBaseUrl: ASTRON_PROFILE.authBaseUrl, targetEnvironment: ASTRON_PROFILE.targetEnvironment, wechatQrTtlMs: 60000, password: { min: PASSWORD_MIN, max: PASSWORD_MAX, accountNameMax: ACCOUNT_NAME_MAX } },
      balance: { ...this.balance, accountLabel: config.accounts.find(item => item.id === config.activeAccountId)?.label ?? null },
      usage: { ...usage, persistent: Boolean(this.options.usageStore?.persistent) },
      catalog: {
        source: this.catalog.source,
        updatedAt: this.catalog.updatedAt,
        models: this.allModels().map(model => ({ ...model, input: [...model.input], reasoningEfforts: [...(model.reasoningEfforts ?? [])] })),
      },
    }
  }

  async scanLocalAccounts(signal, { explicit = false } = {}) {
    checkAbort(signal)
    if (!this.options.saveConfig) return { discovered: 0, added: 0, total: this.config.accounts.length, generation: this.generation }
    if (this.accountScan) {
      const pending = this.accountScan
      const result = await pending
      checkAbort(signal)
      if (!explicit) return result
      if (this.accountScan === pending) this.accountScan = null
      return this.scanLocalAccounts(signal, { explicit: true })
    }
    const task = this._scanLocalAccounts(this.lifetime.signal, explicit)
    this.accountScan = task
    try { const result = await task; checkAbort(signal); return result } finally { if (this.accountScan === task) this.accountScan = null }
  }

  async _scanLocalAccounts(signal, explicit) {
    const before = this.config
    const generation = this.generation
    const excluded = new Set((explicit ? [] : before.excludedAccountDirs).map(normalizedDirectory))
    const candidates = new Map()
    const addDirectory = value => {
      if (typeof value !== 'string' || !value.trim()) return
      const directory = value.trim()
      const key = normalizedDirectory(directory)
      if (key && !candidates.has(key)) candidates.set(key, directory)
    }
    for (const account of before.accounts) addDirectory(account.stateDir)
    addDirectory(before.stateDir)
    try { addDirectory(await (this.options.resolveStateDir ?? resolveStateDir)({}, signal)) }
    catch (error) { if (error?.code === 'ABORTED') throw error }
    const managedRoot = (this.options.managedAccountRoot ?? managedAccountsRoot)()
    try {
      const entries = await (this.options.readAccountDirectories ?? fs.readdir)(managedRoot, { withFileTypes: true })
      for (const entry of entries) if (entry.isDirectory()) addDirectory(path.join(managedRoot, entry.name))
    } catch (error) { if (error?.code === 'ABORTED') throw error }

    const accounts = [...before.accounts]
    const found = new Set()
    const discoveredEntryIds = []
    let added = 0
    for (const directory of candidates.values()) {
      checkAbort(signal)
      if (excluded.has(normalizedDirectory(directory))) continue
      let session
      try { session = JSON.parse(await fs.readFile(path.join(directory, 'astron-session.json'), { encoding: 'utf8', signal })) }
      catch (error) {
        checkAbort(signal)
        if (error?.code === 'ABORTED') throw error
        continue
      }
      const rawAccountId = typeof session?.accountId === 'string' || typeof session?.accountId === 'number' ? String(session.accountId).trim() : ''
      if (!rawAccountId || !validLoginMethod(session?.loginMethod)) continue
      const id = accountKey(rawAccountId)
      if (found.has(id)) continue
      found.add(id)
      const existing = accounts.find(item => item.id === id || normalizedDirectory(item.stateDir) === normalizedDirectory(directory))
      const entry = { id: existing?.id ?? id, label: existing?.label || accountLabel(session), stateDir: directory }
      const index = existing ? accounts.indexOf(existing) : -1
      if (index >= 0) {
        if (!same(accounts[index], entry)) accounts[index] = entry
        discoveredEntryIds.push(entry.id)
      } else if (accounts.length < MAX_ACCOUNTS) {
        accounts.push(entry)
        discoveredEntryIds.push(entry.id)
        added += 1
      }
    }

    checkAbort(signal)
    if (generation !== this.generation) throw new AStudioError('扫描期间账号配置已变化，请重试。', 'ABORTED')
    const activeAccountId = before.activeAccountId || discoveredEntryIds[0] || ''
    const excludedAccountDirs = explicit ? [] : before.excludedAccountDirs
    const changed = !same(accounts, before.accounts) || activeAccountId !== before.activeAccountId
      || !same(excludedAccountDirs, before.excludedAccountDirs)
    if (changed) {
      await this.save({ accounts, activeAccountId, excludedAccountDirs, expected: {
        accounts: before.accounts, activeAccountId: before.activeAccountId, excludedAccountDirs: before.excludedAccountDirs, stateDir: before.stateDir,
      } }, signal)
    }
    return { discovered: found.size, added, total: this.config.accounts.length, generation: this.generation }
  }

  async refresh(signal) {
    const scan = await this.scanLocalAccounts(signal)
    if (scan.generation !== this.generation) throw new AStudioError('账号配置已变化，请重试目录刷新。', 'ABORTED')
    const key = this.config.stateDir
    if (!signal && this.pending?.key === key) return this.pending.promise
    const generation = this.generation
    const refreshId = ++this.refreshId
    const combined = signal ? AbortSignal.any([signal, this.lifetime.signal]) : this.lifetime.signal
    const task = (async () => {
      try {
        const directory = await (this.options.resolveStateDir ?? resolveStateDir)(this.config, combined)
        checkAbort(combined)
        if (generation !== this.generation || this.disposed) throw new AStudioError('目录配置已变化，请重试。', 'ABORTED')
        if (directory !== this.directory) {
          this.directory = directory
          this.catalog = { ...(this.options.readCachedCatalog ?? readCachedCatalog)(directory), updatedAt: null, error: null }
          this.publish()
        }
        const credential = await (this.options.readCredential ?? readCredential)(this.config, combined)
        const models = await (this.options.fetchCatalog ?? fetchCatalog)(credential.token, combined)
        checkAbort(combined)
        if (generation !== this.generation || this.disposed || this.config.stateDir !== key) throw new AStudioError('目录配置已变化，请重试。', 'ABORTED')
        if (refreshId >= this.appliedRefresh) {
          this.appliedRefresh = refreshId
          this.catalog = { models, source: 'live', updatedAt: new Date().toISOString(), error: null }
          this.publish()
        }
        return this.availableModels()
      } catch (error) {
        if (generation === this.generation && refreshId >= this.appliedRefresh && !this.disposed && !combined.aborted) {
          this.catalog = { ...this.catalog, error: failure(error) }
        }
        throw error
      }
    })()
    const pending = { key, promise: task }
    this.pending = pending
    try { return await task } finally { if (this.pending === pending) this.pending = null }
  }

  async save(input, signal) {
    checkAbort(signal)
    if (!this.options.saveConfig) throw new AStudioError('当前环境未提供配置保存服务。', 'CONFIG_UNAVAILABLE')
    const before = this.config
    const changes = {}
    if (input.stateDir !== undefined) {
      if (typeof input.stateDir !== 'string' || input.stateDir.length > 32768 || /[\0\r\n]/.test(input.stateDir)) throw new AStudioError('请输入有效的 userdata 目录。', 'INVALID_CONFIG')
      const stateDir = input.stateDir.trim()
      changes.stateDir = stateDir
      if (before.activeAccountId) changes.accounts = before.accounts.map(account => account.id === before.activeAccountId ? { ...account, stateDir } : account)
    }
    if (input.timeoutMs !== undefined) {
      if (!Number.isSafeInteger(input.timeoutMs) || input.timeoutMs < 1000 || input.timeoutMs > 1800000) throw new AStudioError('超时应为 1–1800 秒。', 'INVALID_CONFIG')
      changes.timeoutMs = input.timeoutMs
    }
    if (input.balancePosition !== undefined) {
      if (input.balancePosition !== 'inside' && input.balancePosition !== 'below') throw new AStudioError('积分胶囊位置格式异常。', 'INVALID_CONFIG')
      changes.balancePosition = input.balancePosition
    }
    if (input.accounts !== undefined) {
      changes.accounts = validateAccounts(input.accounts)
      const activeId = input.activeAccountId !== undefined ? input.activeAccountId : before.activeAccountId
      if (typeof activeId !== 'string' || activeId && !changes.accounts.some(account => account.id === activeId)) throw new AStudioError('请选择已登记的账号。', 'INVALID_CONFIG')
      changes.activeAccountId = activeId
      if (input.stateDir === undefined) changes.stateDir = changes.accounts.find(account => account.id === activeId)?.stateDir ?? ''
    } else if (input.activeAccountId !== undefined) {
      if (typeof input.activeAccountId !== 'string' || input.activeAccountId && !before.accounts.some(account => account.id === input.activeAccountId)) throw new AStudioError('请选择已登记的账号。', 'INVALID_CONFIG')
      changes.activeAccountId = input.activeAccountId
      if (input.stateDir === undefined) changes.stateDir = before.accounts.find(account => account.id === input.activeAccountId)?.stateDir ?? ''
    }
    if (input.excludedAccountDirs !== undefined) {
      if (!Array.isArray(input.excludedAccountDirs) || input.excludedAccountDirs.length > MAX_ACCOUNTS || input.excludedAccountDirs.some(dir => typeof dir !== 'string' || !dir.trim() || dir.length > 32768 || /[\0\r\n]/.test(dir))) throw new AStudioError('账号扫描排除目录格式异常。', 'INVALID_CONFIG')
      changes.excludedAccountDirs = [...new Set(input.excludedAccountDirs.map(dir => dir.trim()))]
    }
    if (input.modelOverrides !== undefined) changes.modelOverrides = validateModelOverrides(input.modelOverrides)
    if (!Object.keys(changes).length) throw new AStudioError('没有待保存的配置。', 'INVALID_CONFIG')
    const expected = input.expected ?? {}
    await this.options.saveConfig(changes, expected)
    checkAbort(signal)
    const directoryChanged = changes.stateDir !== undefined && changes.stateDir !== before.stateDir
    const modelsChanged = changes.modelOverrides !== undefined && !same(changes.modelOverrides, before.modelOverrides)
    if (directoryChanged) {
      ++this.generation
      let directory
      try { directory = await (this.options.resolveStateDir ?? resolveStateDir)(this.config, signal) }
      catch { checkAbort(signal) }
      this.directory = directory ?? null
      this.catalog = { ...(this.options.readCachedCatalog ?? readCachedCatalog)(directory), updatedAt: null, error: null }
      this.balance = { values: null, updatedAt: null, error: null }
      ++this.balanceRefreshId
    }
    if (directoryChanged || modelsChanged) this.publish()
  }

  async addAccount(input, signal) {
    const before = this.config
    if (!this.options.saveConfig) throw new AStudioError('当前环境未提供配置保存服务。', 'CONFIG_UNAVAILABLE')
    const label = typeof input.label === 'string' ? input.label.trim() : ''
    const stateDir = typeof input.stateDir === 'string' ? input.stateDir.trim() : ''
    if (!label || !stateDir) throw new AStudioError('请输入账号名称和包含 astron-session.json 的 userdata 目录。', 'INVALID_CONFIG')
    const id = randomUUID().replaceAll('-', '')
    const accounts = validateAccounts([...before.accounts, { id, label, stateDir }])
    const excludedAccountDirs = before.excludedAccountDirs.filter(dir => normalizedDirectory(dir) !== normalizedDirectory(stateDir))
    await this.save({ accounts, activeAccountId: id, excludedAccountDirs, expected: { accounts: before.accounts, activeAccountId: before.activeAccountId, excludedAccountDirs: before.excludedAccountDirs } }, signal)
    await this.refresh(signal)
    return id
  }

  async selectAccount(id, signal) {
    const before = this.config
    if (id !== '' && !before.accounts.some(account => account.id === id)) throw new AStudioError('请选择已登记的账号。', 'INVALID_CONFIG')
    await this.save({ activeAccountId: id, expected: { activeAccountId: before.activeAccountId } }, signal)
    await this.refresh(signal)
  }

  async removeAccount(id, signal) {
    const before = this.config
    if (!before.accounts.some(account => account.id === id)) throw new AStudioError('账号条目不存在。', 'INVALID_CONFIG')
    const accounts = before.accounts.filter(account => account.id !== id)
    const removed = before.accounts.find(account => account.id === id)
    const activeAccountId = before.activeAccountId === id ? accounts[0]?.id ?? '' : before.activeAccountId
    const excludedAccountDirs = [...new Set([...before.excludedAccountDirs, removed.stateDir])].slice(-MAX_ACCOUNTS)
    await this.save({ accounts, activeAccountId, excludedAccountDirs, expected: { accounts: before.accounts, activeAccountId: before.activeAccountId, excludedAccountDirs: before.excludedAccountDirs } }, signal)
    if (before.activeAccountId === id) await this.refresh(signal)
  }

  async saveModelSettings(input, signal) {
    const model = this.catalog.models.find(item => item.id === input.model)
    if (!model) throw new AStudioError('请选择目录中的模型。', 'INVALID_MODEL')
    const before = this.config
    const overrides = clone(before.modelOverrides)
    const current = overrides[model.id] ?? {}
    const next = { ...current }
    if (input.alias !== undefined) next.alias = input.alias
    if (input.enabled !== undefined) next.enabled = input.enabled
    if (input.reasoningEffort !== undefined) {
      const effort = input.reasoningEffort
      if (effort && !model.reasoningEfforts?.includes(effort)) throw new AStudioError('该模型不支持所选推理档位。', 'INVALID_CONFIG')
      next.reasoningEffort = effort
    }
    if (input.maxTokens !== undefined) next.maxTokens = input.maxTokens === '' ? null : input.maxTokens
    if (input.temperature !== undefined) next.temperature = input.temperature === '' ? null : input.temperature
    if (input.topP !== undefined) next.topP = input.topP === '' ? null : input.topP
    if (next.alias === '') delete next.alias
    if (next.reasoningEffort === '') delete next.reasoningEffort
    if (next.maxTokens === null) delete next.maxTokens
    if (next.temperature === null) delete next.temperature
    if (next.topP === null) delete next.topP
    if (Object.keys(next).length) overrides[model.id] = next
    else delete overrides[model.id]
    await this.save({ modelOverrides: overrides, expected: { modelOverrides: before.modelOverrides } }, signal)
  }

  async refreshBalance(signal) {
    const config = this.config
    const key = `${config.activeAccountId}\0${config.stateDir}`
    const refreshId = ++this.balanceRefreshId
    const session = await (this.options.readAccountSession ?? readAccountSession)(config, signal)
    try {
      const values = await (this.options.fetchPointsBalance ?? fetchPointsBalance)(session, signal)
      const current = this.config
      if (refreshId !== this.balanceRefreshId || `${current.activeAccountId}\0${current.stateDir}` !== key) throw new AStudioError('账号配置已变化，请重试余额查询。', 'ABORTED')
      const previous = this.balance.values
      const change = previous && Number.isSafeInteger(previous.totalBalance) && Number.isSafeInteger(values.totalBalance)
        ? values.totalBalance - previous.totalBalance : null
      this.balance = { values, updatedAt: new Date().toISOString(), error: null, change }
      return values
    } catch (error) {
      if (refreshId === this.balanceRefreshId) this.balance = { ...this.balance, error: failure(error) }
      throw error
    }
  }

  async recordUsage(model, usage) {
    try {
      await this.options.usageStore?.record({ account: this.config.activeAccountId || 'default', model, usage })
    } catch (error) {
      this.options.onUsageError?.(error)
    }
  }

  loginClient() {
    return this.options.loginClient ?? createLoginClient({ timeoutMs: Math.min(this.config.timeoutMs, 30000) })
  }

  /**
   * Persist a freshly issued session, then make it the active account.
   *
   * Every account signed in from this page gets its own directory: AStudio reads a single
   * `astron-session.json` per userdata root, so sharing one would make two accounts overwrite each other
   * (and would overwrite the desktop client's own login). The file is still exactly the shape AStudio reads.
   */
  async commitLogin(session, signal) {
    const accountId = typeof session?.accountId === 'string' ? session.accountId.trim() : ''
    if (!accountId) throw new AStudioError('登录响应缺少账号标识。', 'MALFORMED_RESPONSE')
    const directory = (this.options.managedAccountDir ?? managedAccountDir)(accountId)
    await (this.options.ensureDir ?? fs.mkdir)(directory, { recursive: true, mode: 0o700 })
    await (this.options.writeSession ?? writeSessionFile)(directory, session)
    const entry = await this.registerAccount({ accountId, stateDir: directory, session }, signal)
    this.directory = directory
    ++this.generation
    ++this.balanceRefreshId
    this.balance = { values: null, updatedAt: null, error: null }
    try { await this.refresh(signal) } catch (error) {
      checkAbort(signal)
      this.catalog = { ...this.catalog, error: failure(error) }
    }
    return { directory, account: entry }
  }

  /** Add or refresh the account row for a signed-in session, and make it active. */
  async registerAccount({ accountId, stateDir, session }, signal) {
    const before = this.config
    const id = (this.options.accountKey ?? accountKey)(accountId)
    const label = accountLabel(session)
    const existing = before.accounts.find(account => account.id === id)
    const accounts = existing
      ? before.accounts.map(account => account.id === id ? { ...account, label, stateDir } : account)
      : [...before.accounts, { id, label, stateDir }]
    const excludedAccountDirs = before.excludedAccountDirs.filter(dir => normalizedDirectory(dir) !== normalizedDirectory(stateDir))
    await this.save({ accounts, activeAccountId: id, excludedAccountDirs, expected: { accounts: before.accounts, activeAccountId: before.activeAccountId, excludedAccountDirs: before.excludedAccountDirs } }, signal)
    return { id, label, stateDir }
  }

  async fetchGeetest(signal) {
    return this.loginClient().fetchGeetestConfig(signal)
  }

  async sendLoginSms(input, signal) {
    const result = await this.loginClient().sendSmsCode({ mobile: input.mobile, captcha: input.captcha }, signal)
    return { mobile: result.mobile }
  }

  async loginWithSms(input, signal) {
    const session = await this.loginClient().loginWithSms({ mobile: input.mobile, verifyCode: input.verifyCode }, signal)
    return this.commitLogin(session, signal)
  }

  async loginWithPassword(input, signal) {
    const session = await this.loginClient().loginWithPassword({ accountName: input.accountName, accountPwd: input.accountPwd, captcha: input.captcha }, signal)
    return this.commitLogin(session, signal)
  }

  async createWechatQr(signal) {
    return this.loginClient().createWechatQr(signal)
  }

  async pollWechatQr(input, signal) {
    const result = await this.loginClient().pollWechatQr({ fd: input.fd, accountId: input.accountId }, signal)
    if (result.status !== 'authenticated') return result
    const committed = await this.commitLogin(result.session, signal)
    return { status: 'authenticated', account: committed.account }
  }

  /**
   * Sign out of the active account. Managed accounts (signed in from this page) are dropped from the list as
   * well: their directory exists only to hold that account's session file.
   */
  async logout(signal) {
    const before = this.config
    const directory = await (this.options.resolveStateDir ?? resolveStateDir)(this.config, signal)
    await (this.options.deleteSession ?? deleteSessionFile)(directory)
    this.balance = { values: null, updatedAt: null, error: null }
    ++this.balanceRefreshId
    ++this.generation
    this.catalog = { ...this.catalog, error: null }
    const entry = before.accounts.find(account => account.id === before.activeAccountId)
    const managedRoot = (this.options.managedAccountRoot ?? managedAccountsRoot)()
    const managed = typeof entry?.stateDir === 'string' && normalizedDirectory(path.dirname(path.resolve(entry.stateDir))) === normalizedDirectory(path.resolve(managedRoot))
    if (entry && managed && this.options.saveConfig) {
      const accounts = before.accounts.filter(account => account.id !== entry.id)
      const activeAccountId = accounts[0]?.id ?? ''
      await this.save({ accounts, activeAccountId, expected: { accounts: before.accounts, activeAccountId: before.activeAccountId } }, signal)
      await (this.options.removeDir ?? fs.rm)(entry.stateDir, { recursive: true, force: true })
      try { await this.refresh(signal) } catch (error) { checkAbort(signal); this.catalog = { ...this.catalog, error: failure(error) } }
      return { loggedOut: true, removedAccount: entry.id, activeAccountId }
    }
    return { loggedOut: true, removedAccount: null, activeAccountId: before.activeAccountId }
  }

  async test(model, signal) {    checkAbort(signal)
    const metadata = this.availableModels().find(item => item.id === model)
    if (!metadata) throw new AStudioError('请选择已启用目录中的一个模型。', 'INVALID_MODEL')
    const started = Date.now()
    const deadline = AbortSignal.timeout(Math.min(this.config.timeoutMs, 30000))
    const combined = AbortSignal.any([this.lifetime.signal, deadline, ...(signal ? [signal] : [])])
    const effort = metadata.reasoningEfforts?.includes('off') ? 'off' : metadata.defaultEffort ?? metadata.reasoningEfforts?.[0]
    let textChars = 0
    let finished = false
    for await (const chunk of this.options.stream({
      provider: PROVIDER, model,
      messages: [{ role: 'user', content: [{ type: 'text', text: 'Reply with OK.' }] }],
      maxTokens: 32,
      ...(effort ? { reasoningEffort: effort } : {}),
      signal: combined,
    })) {
      checkAbort(combined)
      if (chunk.type === 'text-delta') textChars += chunk.text.length
      if (chunk.type === 'finish') {
        if (chunk.reason.kind === 'error' || chunk.reason.kind === 'aborted') {
          throw new AStudioError(chunk.reason.failure?.message ?? '连接测试失败。', chunk.reason.failure?.code ?? 'SERVER')
        }
        finished = true
      }
    }
    checkAbort(combined)
    if (!finished || !textChars) throw new AStudioError('模型未返回文本，请稍后重试或选择其他模型。', 'EMPTY_RESPONSE')
    return { model, latencyMs: Date.now() - started }
  }

  async manage(input = {}, signal) {
    const combined = signal ? AbortSignal.any([signal, this.lifetime.signal]) : this.lifetime.signal
    try {
      checkAbort(combined)
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new AStudioError('操作参数格式异常。', 'INVALID_CONFIG')
      const action = input.action ?? 'status'
      let test
      let accountScan
      if (action === 'status') accountScan = await this.scanLocalAccounts(combined)
      else if (action === 'accounts-scan') accountScan = await this.scanLocalAccounts(combined, { explicit: true })
      else if (action === 'refresh') await this.refresh(combined)
      else if (action === 'settings') await this.save(input, combined)
      else if (action === 'account-add') await this.addAccount(input, combined)
      else if (action === 'account-select') await this.selectAccount(input.accountId, combined)
      else if (action === 'account-remove') await this.removeAccount(input.accountId, combined)
      else if (action === 'model-settings') await this.saveModelSettings(input, combined)
      else if (action === 'login-captcha') { this.loginConfig = await this.fetchGeetest(combined) }
      else if (action === 'login-sms-send') await this.sendLoginSms(input, combined)
      else if (action === 'login-sms') await this.loginWithSms(input, combined)
      else if (action === 'login-password') await this.loginWithPassword(input, combined)
      else if (action === 'login-qr-create') this.qr = await this.createWechatQr(combined)
      else if (action === 'login-qr-poll') this.qrResult = await this.pollWechatQr(input, combined)
      else if (action === 'logout') await this.logout(combined)
      else if (action === 'balance') await this.refreshBalance(combined)
      else if (action === 'usage') {
        if (![7, 30, 90].includes(input.days)) throw new AStudioError('用量范围须为 7、30 或 90 天。', 'INVALID_CONFIG')
        this.usageDays = input.days
      } else if (action === 'test') test = await this.test(input.model, combined)
      else if (!['status', 'accounts-scan'].includes(action)) throw new AStudioError('未知的 AStudio 操作。', 'INVALID_CONFIG')
      const pending = {}
      if (this.loginConfig) { pending.captcha = this.loginConfig; this.loginConfig = null }
      if (this.qr) { pending.qr = this.qr; this.qr = null }
      if (this.qrResult) { pending.qrStatus = this.qrResult; this.qrResult = null }
      return { ok: true, snapshot: await this.snapshot(combined), ...(test ? { test } : {}), ...(accountScan ? { accountScan } : {}), ...pending }
    } catch (error) {
      let snapshot
      if (!combined.aborted) {
        try { snapshot = await this.snapshot(combined) } catch { /* retain the original operation failure */ }
      }
      return { ok: false, error: failure(error), ...(snapshot ? { snapshot } : {}) }
    }
  }

  dispose() {
    this.disposed = true
    ++this.generation
    this.lifetime.abort()
  }
}
