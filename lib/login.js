import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { requestJson, requestRaw, readBytes } from './network.js'
import { AStudioError, checkAbort } from './protocol.js'

// Everything here mirrors AStudio 3.7.1's own account gateway (packages/shared/src/astronAccountGateway.ts).
// Inference never depends on the desktop client being signed in; the same is true for login.
const TARGET_ENV = String(process.env.ASTRON_DESKTOP_TARGET_ENV ?? 'production').trim().toLowerCase()

function profileFor(environment) {
  if (environment === 'pre' || environment === 'preproduction') return { targetEnvironment: 'preproduction', authBaseUrl: 'https://pre-agent.xfyun.cn/xingchen-studio/', ssoBaseUrl: 'https://ssodev.xfyun.cn/' }
  if (environment === 'dev' || environment === 'develop' || environment === 'development') return { targetEnvironment: 'development', authBaseUrl: 'http://dev-agent.xfyun.cn/xingchen-studio/', ssoBaseUrl: 'https://sso.xfyun.cn/' }
  return { targetEnvironment: 'production', authBaseUrl: 'https://agent.xfyun.cn/xingchen-studio/', ssoBaseUrl: 'https://sso.xfyun.cn/' }
}

export const ASTRON_PROFILE = profileFor(TARGET_ENV)
export const AUTH_BASE_URL = ASTRON_PROFILE.authBaseUrl
export const SSO_BASE_URL = ASTRON_PROFILE.ssoBaseUrl
export const WECHAT_QR_TTL_MS = 60000
const STUDIO_VERSION = '3.7.1'
const CLIENT_TYPE = process.platform === 'darwin' ? '22' : '21'
const MAINLAND_MOBILE = /^1[3-9]\d{9}$/
const SMS_CODE = /^\d{4,8}$/
const WECHAT_FD = /^[A-Za-z0-9]{8}$/
const UID_PATTERN = /^[A-Za-z0-9._@-]+$/
const WECHAT_QR_HOST = 'mp.weixin.qq.com'

function headers(extra = {}) {
  return { accept: 'application/json', clientType: CLIENT_TYPE, studioVersion: STUDIO_VERSION, ...extra }
}

/** Upstream rejects or ignores requests without the desktop client identity headers. */
function withIdentity(url) { return typeof url === 'string' ? url : url.href }

function multipart(fields) {
  const boundary = `----astudio${randomBytes(12).toString('hex')}`
  const parts = Object.entries(fields).map(([name, value]) => Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`, 'utf8',
  ))
  parts.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'))
  return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` }
}

function messageFrom(payload) {
  if (!payload || typeof payload !== 'object') return null
  for (const key of ['message', 'msg', 'error', 'desc']) {
    const value = payload[key]
    if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 300)
  }
  return null
}

/** Unwrap `{ flag, code, data }`; a non-zero code is an upstream refusal, not a transport failure. */
function unwrap(payload, fallback) {
  if (!payload || typeof payload !== 'object') return payload
  if (payload.flag === false || (payload.code !== undefined && payload.code !== 0 && payload.code !== '0')) {
    const authFailure = payload.code === 1002 || payload.code === 1005
    throw new AStudioError(messageFrom(payload) ?? fallback, authFailure ? 'AUTH' : 'LOGIN_REJECTED', { status: payload.code })
  }
  return payload.data === undefined ? payload : payload.data
}

export function normalizeMobile(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!MAINLAND_MOBILE.test(text)) throw new AStudioError('请输入 11 位手机号。', 'INVALID_MOBILE')
  return text
}

/** AStudio's own limits (`isValidAstronPasswordAccount` / `isValidAstronPassword`). */
export const ACCOUNT_NAME_MAX = 254
export const PASSWORD_MIN = 6
export const PASSWORD_MAX = 20

export function normalizeAccountName(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text) throw new AStudioError('请输入账号名称。', 'INVALID_ACCOUNT_NAME')
  if (text.length > ACCOUNT_NAME_MAX) throw new AStudioError('账号名称过长。', 'INVALID_ACCOUNT_NAME')
  if (/[\0\r\n]/.test(text)) throw new AStudioError('账号名称包含不可用字符。', 'INVALID_ACCOUNT_NAME')
  return text
}

export function validatePassword(value) {
  const text = typeof value === 'string' ? value : ''
  if (text.length < PASSWORD_MIN || text.length > PASSWORD_MAX) throw new AStudioError(`密码长度必须为 ${PASSWORD_MIN}–${PASSWORD_MAX} 位。`, 'INVALID_PASSWORD')
  return text
}

export function validateCaptcha(value) {
  if (!value || typeof value !== 'object') throw new AStudioError('请先完成滑动验证。', 'CAPTCHA_REQUIRED')
  const fields = ['geetestChallenge', 'geetestValidate', 'geetestSeccode']
  for (const field of fields) {
    if (typeof value[field] !== 'string' || !value[field].trim()) throw new AStudioError('滑动验证结果不完整，请重新验证。', 'CAPTCHA_REQUIRED')
    if (value[field].length > 4096) throw new AStudioError('滑动验证结果格式异常。', 'CAPTCHA_REQUIRED')
  }
  return { geetestChallenge: value.geetestChallenge.trim(), geetestValidate: value.geetestValidate.trim(), geetestSeccode: value.geetestSeccode.trim() }
}

function cookieHeader(session) {
  return [
    session.ssoSessionId ? `ssoSessionId=${session.ssoSessionId}` : null,
    session.ssoSessionId ? `sso_sessionid=${session.ssoSessionId}` : null,
    `account_id=${session.accountId}`,
    `token=${session.token}`,
  ].filter(Boolean).join('; ')
}

function normalizeUid(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  return text && text.length <= 256 && UID_PATTERN.test(text) ? text : undefined
}

/** The model bearer token is the JWT the inference gateway accepts; reject anything else. */
function isModelBearerJwt(value) {
  if (typeof value !== 'string' || value !== value.trim() || !value || value.length > 4096) return false
  const segments = value.split('.')
  if (segments.length !== 3 || segments.some(segment => !/^[A-Za-z0-9_-]+$/.test(segment))) return false
  try {
    const header = JSON.parse(Buffer.from(segments[0], 'base64url').toString('utf8'))
    const payload = JSON.parse(Buffer.from(segments[1], 'base64url').toString('utf8'))
    return header.alg === 'HS256' && typeof payload.uid === 'string' && Boolean(payload.uid.trim())
      && Number.isInteger(payload.iat) && Number.isInteger(payload.exp) && payload.exp > payload.iat
  } catch { return false }
}

export function createLoginClient(options = {}) {
  const authBase = options.authBaseUrl ?? AUTH_BASE_URL
  const ssoBase = options.ssoBaseUrl ?? SSO_BASE_URL
  const timeoutMs = options.timeoutMs ?? 15000
  const call = options.requestJson ?? requestJson
  const callRaw = options.requestRaw ?? requestRaw
  const read = options.readBytes ?? readBytes

  const authUrl = pathname => new URL(pathname, authBase).href

  async function authRead(pathname, signal) {
    checkAbort(signal)
    const { payload } = await call(authUrl(pathname), { method: 'GET', headers: headers(), signal, timeoutMs })
    return unwrap(payload, `AStudio 登录接口返回异常（${pathname}）。`)
  }

  async function authPost(pathname, fields, signal) {
    checkAbort(signal)
    const { body, contentType } = multipart(fields)
    const { payload } = await call(authUrl(pathname), {
      method: 'POST', rawBody: body, headers: headers({ 'content-type': contentType }), signal, timeoutMs,
    })
    return unwrap(payload, `AStudio 登录接口返回异常（${pathname}）。`)
  }

  async function fetchGeetestConfig(signal) {
    const data = await authRead('chat/gee-captcha', signal)
    if (!data || typeof data !== 'object' || typeof data.gt !== 'string' || !data.gt.trim()
      || typeof data.challenge !== 'string' || !data.challenge.trim()
      || typeof data.new_captcha !== 'boolean') throw new AStudioError('滑动验证配置格式异常。', 'MALFORMED_RESPONSE')
    return { gt: data.gt, challenge: data.challenge, success: Boolean(data.success), newCaptcha: data.new_captcha }
  }

  async function sendSmsCode({ mobile, captcha }, signal) {
    const number = normalizeMobile(mobile)
    const value = validateCaptcha(captcha)
    const fields = {
      geetest_challenge: value.geetestChallenge,
      geetest_validate: value.geetestValidate,
      geetest_seccode: Buffer.from(value.geetestSeccode, 'utf8').toString('base64'),
      mobile: number,
      countryCode: '86',
    }
    await authPost('login/mobile/send-verify-code', fields, signal)
    return { mobile: number }
  }

  /** Exchange an upstream login result for the durable session AStudio itself stores. */
  async function completeLogin(login, loginMethod, signal, extra = {}) {
    const token = typeof login?.token === 'string' && login.token.trim() ? login.token.trim()
      : typeof login?.ssoSessionId === 'string' ? login.ssoSessionId.trim() : ''
    const accountId = typeof login?.account_id === 'string' || typeof login?.account_id === 'number' ? String(login.account_id).trim() : ''
    if (!accountId || !token) throw new AStudioError('AStudio 登录响应缺少账号或令牌。', 'MALFORMED_RESPONSE')

    let session = {
      accountId,
      uid: normalizeUid(login.uid) ?? '',
      token,
      ...typeof login.ssoSessionId === 'string' && login.ssoSessionId.trim() ? { ssoSessionId: login.ssoSessionId.trim() } : {},
    }
    let mobile = [login.mobile, login.phoneNum, login.phone].find(value => typeof value === 'string' && value.trim())?.trim()

    if (!session.uid || !mobile) {
      const identity = await authGetJson('userInfo', cookieHeader(session), signal)
      const uid = normalizeUid(identity?.userInfo?.uid)
      if (!session.uid && !uid) throw new AStudioError('无法解析账号身份，请重试登录。', 'AUTH')
      if (uid) session = { ...session, uid }
      mobile ??= [identity?.userInfo?.mobile, identity?.userInfo?.telephone].find(value => typeof value === 'string' && value.trim())?.trim()
    }

    const modelBearerToken = await authGetJson('auth/bearer-token', cookieHeader(session), signal, 'POST')
      .then(data => {
        const value = typeof data?.modelBearerToken === 'string' ? data.modelBearerToken.trim() : ''
        if (!isModelBearerJwt(value)) throw new AStudioError('AStudio 未签发可用的模型凭据。', 'AUTH')
        return value
      })

    const tenant = await authGetJson('tenant-app/v2/init-app', cookieHeader(session), signal, 'POST')
    const nickname = [login.nickname, login.displayName, login.username, login.userName, login.nickName]
      .find(value => typeof value === 'string' && value.trim())?.trim()
    const avatar = [login.avatar, login.avatarUrl].find(value => typeof value === 'string' && value.trim())?.trim()

    return {
      ...session,
      modelBearerToken,
      ...(nickname ? { nickname } : {}),
      ...(avatar ? { avatar } : {}),
      ...(mobile ? { mobile } : {}),
      ...(tenant?.banned === true ? { banned: true } : {}),
      loginMethod,
      loggedInAt: new Date().toISOString(),
      ...extra,
    }
  }

  /** Account-scoped endpoints answer `{ flag, code, data }`; transport failures stay AStudioError. */
  async function authGetJson(pathname, cookie, signal, method = 'GET') {
    checkAbort(signal)
    const url = authUrl(pathname.startsWith('/') ? pathname.slice(1) : pathname)
    const { payload } = await call(withIdentity(url), { method, headers: headers({ cookie }), signal, timeoutMs })
    return unwrap(payload, `AStudio 账号接口返回异常（${pathname}）。`)
  }

  async function loginWithSms({ mobile, verifyCode }, signal) {
    const number = normalizeMobile(mobile)
    const code = typeof verifyCode === 'string' ? verifyCode.trim() : ''
    if (!SMS_CODE.test(code)) throw new AStudioError('请输入收到的短信验证码。', 'INVALID_CODE')
    checkAbort(signal)
    const login = await authPost('login/phone-quick-login', { mobile: number, verifyCode: code, countryCode: '86' }, signal)
    if (!login || typeof login !== 'object') throw new AStudioError('AStudio 登录响应格式异常。', 'MALFORMED_RESPONSE')
    return completeLogin(login, 'sms', signal)
  }

  /**
   * AStudio's password path posts `login/check-account` with the same GeeTest triplet, `accountName` and
   * `accountPwd` (verified against 3.7.1's astronAccountGateway.loginWithPassword).
   */
  async function loginWithPassword({ accountName, accountPwd, captcha }, signal) {
    const name = normalizeAccountName(accountName)
    const password = validatePassword(accountPwd)
    const value = validateCaptcha(captcha)
    checkAbort(signal)
    const login = await authPost('login/check-account', {
      geetest_challenge: value.geetestChallenge,
      geetest_validate: value.geetestValidate,
      geetest_seccode: Buffer.from(value.geetestSeccode, 'utf8').toString('base64'),
      accountName: name,
      accountPwd: password,
    }, signal)
    if (!login || typeof login !== 'object') throw new AStudioError('AStudio 登录响应格式异常。', 'MALFORMED_RESPONSE')
    // AStudio falls back to the account name as the display name when the upstream returns none.
    const nickname = [login.nickname, login.displayName, login.username].find(item => typeof item === 'string' && item.trim())?.trim()
      ?? (/^\+?\d{7,}$/u.test(name) ? undefined : name)
    return completeLogin(login, 'password', signal, nickname ? { nickname } : {})
  }

  async function createWechatQr(signal) {
    checkAbort(signal)
    const alphabet = 'ABCDEFGHJKMNPQRSTWXYZabcdefhijkmnprstwxyz2345678'
    const fd = Array.from(randomBytes(8), byte => alphabet[byte % 48]).join('')
    const url = new URL('SSOService/wx/scanlogin/qrcode', ssoBase)
    url.searchParams.set('fd', fd)
    const { payload } = await call(url.href, { method: 'GET', headers: { accept: 'application/json', 'x-requested-with': 'XMLHttpRequest' }, signal, timeoutMs })
    const data = unwrap(payload, '无法获取微信登录二维码。')
    const imageUrl = typeof data === 'string' ? data.trim() : ''
    let parsed
    try { parsed = new URL(imageUrl) } catch { parsed = null }
    if (!parsed || parsed.protocol !== 'https:' || parsed.hostname !== WECHAT_QR_HOST) throw new AStudioError('微信登录二维码响应异常。', 'MALFORMED_RESPONSE')
    return { fd, imageUrl, expiresInMs: WECHAT_QR_TTL_MS }
  }

  async function pollWechatQr({ fd, accountId }, signal) {
    if (typeof fd !== 'string' || !WECHAT_FD.test(fd.trim())) throw new AStudioError('微信登录会话已失效，请重新获取二维码。', 'INVALID_CONFIG')
    checkAbort(signal)
    const url = new URL('SSOService/wx/scanlogin/uids', ssoBase)
    url.searchParams.set('fd', fd.trim())
    const { payload } = await call(url.href, { method: 'GET', headers: { accept: 'application/json', 'x-requested-with': 'XMLHttpRequest' }, signal, timeoutMs })
    if (payload?.code === -1 || payload?.code === '-1') return { status: 'pending' }
    const data = unwrap(payload, '微信登录轮询失败。')
    const record = data && typeof data === 'object' ? data : {}
    const accounts = (Array.isArray(record.infoList) ? record.infoList : []).flatMap(entry => {
      if (!entry || typeof entry !== 'object') return []
      let uid = typeof entry.uid === 'string' ? entry.uid.trim() : ''
      let ssoSessionId = typeof entry.ssoSessionId === 'string' ? entry.ssoSessionId.trim() : ''
      const ssoUrl = typeof entry.ssoUrl === 'string' ? entry.ssoUrl.trim() : ''
      if ((!uid || !ssoSessionId) && ssoUrl) {
        try {
          const parsed = new URL(ssoUrl)
          if (parsed.origin === new URL(ssoBase).origin) {
            uid ||= parsed.searchParams.get('account_id')?.trim() ?? ''
            ssoSessionId ||= parsed.searchParams.get('ssoSessionId')?.trim() ?? ''
          }
        } catch { /* ignore malformed sso url */ }
      }
      if (!uid || !ssoSessionId) return []
      const username = typeof entry.username === 'string' && entry.username.trim() ? entry.username.trim() : undefined
      return [{ uid, ssoSessionId, ...(username ? { username } : {}) }]
    })
    const avatar = typeof record.headimgurl === 'string' && record.headimgurl.trim() ? record.headimgurl.trim() : undefined
    if (!accounts.length) return { status: 'unbound', ...(avatar ? { avatar } : {}) }
    const selected = accountId ? accounts.find(account => account.uid === accountId) : accounts.length === 1 ? accounts[0] : undefined
    if (!selected) return { status: 'select-account', accounts: accounts.map(account => ({ accountId: account.uid, username: account.username })), ...(avatar ? { avatar } : {}) }
    const session = await completeLogin(
      { account_id: selected.uid, ssoSessionId: selected.ssoSessionId, ...selected.username ? { username: selected.username } : {}, ...avatar ? { avatar } : {} },
      'wechat', signal,
    )
    return { status: 'authenticated', session }
  }

  return { fetchGeetestConfig, sendSmsCode, loginWithSms, loginWithPassword, createWechatQr, pollWechatQr }
}

/** AStudio writes this file with mode 0600; replicate that so the credential is not world-readable. */
export async function writeSessionFile(stateDir, session) {
  const file = path.join(stateDir, 'astron-session.json')
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`
  await fs.writeFile(temporary, `${JSON.stringify(session, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  await fs.rename(temporary, file)
  try { await fs.chmod(file, 0o600) } catch { /* Windows honours the ACL, not the mode */ }
  return file
}

export async function deleteSessionFile(stateDir) {
  const file = path.join(stateDir, 'astron-session.json')
  try { await fs.unlink(file); return true } catch (error) {
    if (error.code === 'ENOENT') return false
    throw new AStudioError('删除登录文件失败，请检查目录权限。', 'INVALID_CONFIG')
  }
}
