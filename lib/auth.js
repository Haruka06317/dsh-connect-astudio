import fs from 'node:fs/promises'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { AStudioError, checkAbort } from './protocol.js'

const runFile = promisify(execFile)
const SESSION_FILE = 'astron-session.json'
const suppliedPath = value => typeof value === 'string' ? value.trim() : ''

export async function resolveStateLocation(config = {}, signal) {
  checkAbort(signal)
  const configured = suppliedPath(config.stateDir)
  const environment = suppliedPath(process.env.ASTUDIO_STATE_DIR)
  if (configured || environment) return {
    path: path.resolve(configured || environment),
    source: configured ? 'config' : 'env',
    envOverride: !configured && Boolean(environment),
  }
  if (process.platform === 'win32') {
    try {
      const { stdout } = await runFile('reg.exe', ['query', 'HKCU\\Software\\AStudioStorage', '/v', 'ProductionDataRoot'], { windowsHide: true, timeout: 5000, encoding: 'utf8', signal })
      const root = /^\s*ProductionDataRoot\s+REG_(?:EXPAND_)?SZ\s+(.+)$/m.exec(stdout)?.[1]?.trim()
      if (root) return { path: path.join(root.replace(/%([^%]+)%/g, (match, key) => process.env[key] ?? match), 'userdata'), source: 'registry', envOverride: false }
    } catch { checkAbort(signal) }
  }
  throw new AStudioError('请填写包含 astron-session.json 的 userdata 目录，或在 AStudio 登录后重试自动发现。', 'INVALID_CONFIG')
}

export async function resolveStateDir(config = {}, signal) {
  return (await resolveStateLocation(config, signal)).path
}

/**
 * Accounts signed in from this page live in their own directory: AStudio keeps exactly one
 * `astron-session.json` per userdata root, so two accounts cannot share one without clobbering
 * each other (and without clobbering the desktop client's own login).
 */
export function managedAccountDir(accountId) {
  return path.join(managedAccountsRoot(), accountKey(accountId))
}

export function managedAccountsRoot() {
  return path.join(homedir(), '.dsh-astudio', 'accounts')
}

/** Stable, filename-safe and config-id-safe key for an upstream account id. */
export function accountKey(accountId) {
  return 'a' + createHash('sha256').update(String(accountId)).digest('hex').slice(0, 31)
}

/** Enough of a phone number to recognise the account, never enough to be a credential. */
export function maskMobile(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!/^\d{7,15}$/.test(text)) return undefined
  return `${text.slice(0, 3)}${'*'.repeat(Math.max(0, text.length - 7))}${text.slice(-4)}`
}


function tokenFacts(session) {
  const token = typeof session?.modelBearerToken === 'string' ? session.modelBearerToken.trim() : ''
  let expiry
  try { expiry = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')).exp } catch { /* opaque tokens have no readable expiry */ }
  const expiresAt = typeof expiry === 'number' && Number.isFinite(expiry) && Math.abs(expiry * 1000) <= 8640000000000000
    ? new Date(expiry * 1000).toISOString() : null
  return {
    token,
    present: token.length > 0,
    length: token.length,
    expiresAt,
    expired: expiresAt === null ? null : expiry * 1000 <= Date.now(),
  }
}

const LOGIN_METHODS = new Set(['sms', 'password', 'wechat'])

/**
 * AStudio 3.7.1 reads astron-session.json itself and treats any session whose loginMethod is not
 * sms/password/wechat as retired, then deletes the file (`retired-session-cleanup`). A file written by
 * an older build therefore disappears on the next client start instead of being reusable.
 */
function sessionIsCurrent(session) {
  return LOGIN_METHODS.has(session?.loginMethod)
}

function validateSession(session, facts) {
  if (!facts.present || !session?.accountId) throw new AStudioError('未找到模型凭据，请在 AStudio 中登录并打开一次模型对话后重试。', 'MISSING_CREDENTIAL')
  if (session.banned === true) throw new AStudioError('账号状态异常，请在 AStudio 中检查账号。', 'AUTH')
  if (/[^\x21-\x7e]/.test(facts.token)) throw new AStudioError('模型凭据格式异常，请在 AStudio 中重新登录。', 'INVALID_CREDENTIAL')
  if (facts.expired === true) throw new AStudioError('模型凭据已过期，请在 AStudio 中重新登录后刷新目录。', 'AUTH')
  if (facts.token && !sessionIsCurrent(session)) throw new AStudioError('该登录文件由旧版 AStudio 写入，3.7.1 启动时会将其判定为已退役并删除；请在本页重新登录（手机号或微信扫码）。', 'SESSION_RETIRED')
}

async function readSession(stateDir, signal) {
  checkAbort(signal)
  try {
    const session = JSON.parse(await fs.readFile(path.join(stateDir, SESSION_FILE), { encoding: 'utf8', signal }))
    checkAbort(signal)
    return session
  } catch (error) {
    checkAbort(signal)
    if (error.code === 'ENOENT') throw new AStudioError('未找到 astron-session.json，请确认目录并在 AStudio 中完成登录。', 'MISSING_CREDENTIAL')
    if (error instanceof SyntaxError) throw new AStudioError('登录文件格式异常，请在 AStudio 中重新登录。', 'INVALID_CREDENTIAL')
    throw new AStudioError('读取登录文件失败，请检查目录及文件访问权限。', 'MISSING_CREDENTIAL')
  }
}

/** Public, allowlisted facts only. No token, uid, account id or token fingerprint crosses the Host boundary. */
export async function credentialStatus(config = {}, signal) {
  let location
  try { location = await resolveStateLocation(config, signal) }
  catch (error) {
    checkAbort(signal)
    return { stateDir: null, sessionFile: null, credential: null, ready: false, error: { code: error.code, message: error.message } }
  }
  let session
  try { session = await readSession(location.path, signal) }
  catch (error) {
    checkAbort(signal)
    let exists = null
    try { exists = (await fs.stat(path.join(location.path, SESSION_FILE))).isFile() } catch (cause) { if (cause.code === 'ENOENT') exists = false }
    return { stateDir: location, sessionFile: exists, credential: null, ready: false, error: { code: error.code, message: error.message } }
  }
  const { token, ...summary } = tokenFacts(session)
  let error = null
  try { validateSession(session, { token, ...summary }) } catch (cause) { error = { code: cause.code, message: cause.message } }
  // A readable session file is reported as present even when its token is unusable, so an account row can say
  // "sign in again" instead of "no session file" when only the login method or token is stale.
  return { stateDir: location, sessionFile: true, credential: { ...summary, present: summary.present === true }, ready: error === null, error }
}

export async function readAccountSession(config = {}, signal) {
  const stateDir = await resolveStateDir(config, signal)
  const session = await readSession(stateDir, signal)
  const accountId = typeof session.accountId === 'string' || typeof session.accountId === 'number' ? String(session.accountId).trim() : ''
  const token = typeof session.token === 'string' ? session.token.trim() : ''
  const ssoSessionId = typeof session.ssoSessionId === 'string' ? session.ssoSessionId.trim() : ''
  if (!accountId || !token || /[;\r\n]/.test(accountId) || /[;\r\n]/.test(token) || /[;\r\n]/.test(ssoSessionId)) {
    throw new AStudioError('账号点数凭据不完整，请在 AStudio 中重新登录。', 'MISSING_CREDENTIAL')
  }
  checkAbort(signal)
  return { accountId, token, ssoSessionId }
}

/** Read AStudio's current session for every request; never save a credential copy. */
export async function readCredential(config = {}, signal) {
  const stateDir = await resolveStateDir(config, signal)
  const session = await readSession(stateDir, signal)
  const facts = tokenFacts(session)
  validateSession(session, facts)
  return {
    token: facts.token,
    uid: typeof session.uid === 'string' ? session.uid : undefined,
    account: createHash('sha256').update(String(session.accountId)).digest('hex'),
    fingerprint: createHash('sha256').update(`${session.accountId}\0${facts.token}`).digest('hex'),
    stateDir,
    expiresAt: facts.expiresAt ?? undefined,
  }
}

/**
 * Per-account row for the account list: identity facts only. No token, no uid, no account id, no state
 * directory — the caller already knows which entry it asked about.
 */
export async function describeAccount(stateDir, signal) {
  try {
    const session = await readSession(stateDir, signal)
    const facts = tokenFacts(session)
    let error = null
    try { validateSession(session, facts) } catch (cause) { error = { code: cause.code, message: cause.message } }
    return {
      present: true,
      ready: error === null,
      expired: facts.expired,
      expiresAt: facts.expiresAt,
      nickname: typeof session.nickname === 'string' && session.nickname.trim() ? session.nickname.trim().slice(0, 80) : undefined,
      mobile: maskMobile(session.mobile),
      loginMethod: LOGIN_METHODS.has(session.loginMethod) ? session.loginMethod : undefined,
      loggedInAt: typeof session.loggedInAt === 'string' ? session.loggedInAt : undefined,
      error,
    }
  } catch (error) {
    checkAbort(signal)
    return { present: false, ready: false, expired: null, expiresAt: null, error: { code: error.code, message: error.message } }
  }
}
