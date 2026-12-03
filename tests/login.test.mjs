import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createLoginClient, normalizeMobile, normalizeAccountName, validatePassword, validateCaptcha, writeSessionFile, deleteSessionFile } from '../lib/login.js'
import { credentialStatus, readCredential, readAccountSession } from '../lib/auth.js'

const jwt = () => {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
  const payload = Buffer.from(JSON.stringify({ uid: 'fixture-uid', iat: 1, exp: 9999999999 })).toString('base64url')
  return `${header}.${payload}.signature`
}

function fakeUpstream(routes) {
  const calls = []
  const requestJson = async (url, options = {}) => {
    const key = `${options.method ?? 'GET'} ${String(url)}`
    calls.push({ key, url: String(url), options })
    for (const [pattern, handler] of routes) {
      if (String(url).includes(pattern)) {
        const payload = await handler(options)
        return { response: { status: 200, headers: new Headers() }, payload }
      }
    }
    throw Object.assign(new Error(`unexpected ${key}`), { code: 'TRANSPORT' })
  }
  return { requestJson, calls }
}

async function directory(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'astudio-login-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  return dir
}

test('mobile and captcha validation reject malformed input before any request', async () => {
  assert.equal(normalizeMobile(' 13800138000 '), '13800138000')
  assert.throws(() => normalizeMobile('12345'), { code: 'INVALID_MOBILE' })
  assert.throws(() => validateCaptcha({}), { code: 'CAPTCHA_REQUIRED' })
  assert.deepEqual(
    validateCaptcha({ geetestChallenge: 'c', geetestValidate: 'v', geetestSeccode: 's' }),
    { geetestChallenge: 'c', geetestValidate: 'v', geetestSeccode: 's' },
  )
})

test('SMS send posts the exact upstream form fields including base64 seccode', async () => {
  let seen
  const { requestJson } = fakeUpstream([['login/mobile/send-verify-code', options => { seen = options; return { flag: true, code: 0, data: null } }]])
  const client = createLoginClient({ requestJson })
  await client.sendSmsCode({ mobile: '13800138000', captcha: { geetestChallenge: 'ch', geetestValidate: 'va', geetestSeccode: 'se' } })
  const body = seen.rawBody.toString('utf8')
  assert.equal(seen.method, 'POST')
  assert.match(seen.headers['content-type'], /^multipart\/form-data; boundary=/)
  assert.equal(seen.headers.clientType, '21')
  assert.equal(seen.headers.studioVersion, '3.7.1')
  assert.match(body, /name="mobile"\r\n\r\n13800138000/)
  assert.match(body, /name="countryCode"\r\n\r\n86/)
  assert.match(body, new RegExp(`name="geetest_seccode"\\r\\n\\r\\n${Buffer.from('se').toString('base64')}`))
})

test('SMS login completes the session with a real model bearer token and user info', async () => {
  const token = jwt()
  const { requestJson, calls } = fakeUpstream([
    ['login/phone-quick-login', () => ({ flag: true, code: 0, data: { account_id: 'acc-1', uid: 'fixture-uid', token: 'session-token' } })],
    ['userInfo', () => ({ flag: true, code: 0, data: { userInfo: { uid: 'fixture-uid', mobile: '13800138000' } } })],
    ['bearer-token', () => ({ flag: true, code: 0, data: { modelBearerToken: token } })],
    ['init-app', () => ({ flag: true, code: 0, data: { banned: false } })],
  ])
  const client = createLoginClient({ requestJson })
  const session = await client.loginWithSms({ mobile: '13800138000', verifyCode: '123456' })
  assert.equal(session.accountId, 'acc-1')
  assert.equal(session.modelBearerToken, token)
  assert.equal(session.loginMethod, 'sms')
  assert.equal(session.banned, undefined)
  assert.ok(calls.every(call => call.options.headers.clientType === '21'))
  assert.ok(calls.some(call => call.key.includes('bearer-token') && call.options.headers.cookie.includes('account_id=acc-1')))
})

test('an upstream refusal surfaces as LOGIN_REJECTED instead of a transport error', async () => {
  const { requestJson } = fakeUpstream([['login/phone-quick-login', () => ({ flag: false, code: 42001, desc: '验证码错误' })]])
  const client = createLoginClient({ requestJson })
  await assert.rejects(client.loginWithSms({ mobile: '13800138000', verifyCode: '000000' }), error => {
    assert.equal(error.code, 'LOGIN_REJECTED')
    assert.match(error.message, /验证码错误/)
    return true
  })
})

test('WeChat QR rejects a non-mp.weixin.qq.com image and keeps fd shape', async () => {
  const good = fakeUpstream([['scanlogin/qrcode', () => ({ code: 0, data: 'https://mp.weixin.qq.com/cgi-bin/showqrcode?ticket=x' })]])
  const created = await createLoginClient({ requestJson: good.requestJson }).createWechatQr()
  assert.match(created.fd, /^[A-Za-z0-9]{8}$/)
  assert.match(created.imageUrl, /^https:\/\/mp\.weixin\.qq\.com\//)

  const bad = fakeUpstream([['scanlogin/qrcode', () => ({ code: 0, data: 'https://evil.example/qr.png' })]])
  await assert.rejects(createLoginClient({ requestJson: bad.requestJson }).createWechatQr(), { code: 'MALFORMED_RESPONSE' })
})

test('WeChat polling distinguishes pending, unbound, account choice and success', async () => {
  const token = jwt()
  const pending = fakeUpstream([['scanlogin/uids', () => ({ code: -1 })]])
  assert.deepEqual(await createLoginClient({ requestJson: pending.requestJson }).pollWechatQr({ fd: 'abcd1234' }), { status: 'pending' })

  const unbound = fakeUpstream([['scanlogin/uids', () => ({ code: 0, data: { infoList: [] } })]])
  assert.equal((await createLoginClient({ requestJson: unbound.requestJson }).pollWechatQr({ fd: 'abcd1234' })).status, 'unbound')

  const many = fakeUpstream([['scanlogin/uids', () => ({ code: 0, data: { infoList: [
    { uid: 'u1', ssoSessionId: 's1', username: 'one' },
    { uid: 'u2', ssoSessionId: 's2', username: 'two' },
  ] } })]])
  const choice = await createLoginClient({ requestJson: many.requestJson }).pollWechatQr({ fd: 'abcd1234' })
  assert.equal(choice.status, 'select-account')
  assert.deepEqual(choice.accounts.map(item => item.accountId), ['u1', 'u2'])

  const one = fakeUpstream([
    ['scanlogin/uids', () => ({ code: 0, data: { headimgurl: 'https://wx/q.png', infoList: [{ uid: 'u1', ssoSessionId: 's1' }] } })],
    ['userInfo', () => ({ flag: true, code: 0, data: { userInfo: { uid: 'u1' } } })],
    ['bearer-token', () => ({ flag: true, code: 0, data: { modelBearerToken: token } })],
    ['init-app', () => ({ flag: true, code: 0, data: {} })],
  ])
  const done = await createLoginClient({ requestJson: one.requestJson }).pollWechatQr({ fd: 'abcd1234' })
  assert.equal(done.status, 'authenticated')
  assert.equal(done.session.loginMethod, 'wechat')
  assert.equal(done.session.accountId, 'u1')
  assert.equal(done.session.avatar, 'https://wx/q.png')
})

test('password login posts login/check-account with the captcha triplet and both credentials', async () => {
  let seen
  const token = jwt()
  const { requestJson, calls } = fakeUpstream([
    ['login/check-account', options => { seen = options; return { flag: true, code: 0, data: { account_id: 'acc-pwd', uid: 'fixture-uid', token: 'session-token' } } }],
    ['userInfo', () => ({ flag: true, code: 0, data: { userInfo: { uid: 'fixture-uid', mobile: '13800138000' } } })],
    ['bearer-token', () => ({ flag: true, code: 0, data: { modelBearerToken: token } })],
    ['init-app', () => ({ flag: true, code: 0, data: { banned: false } })],
  ])
  const client = createLoginClient({ requestJson })
  const session = await client.loginWithPassword({
    accountName: '  someone@example.com  ', accountPwd: 'secret123',
    captcha: { geetestChallenge: 'c', geetestValidate: 'v', geetestSeccode: 's' },
  })
  const body = seen.rawBody.toString('utf8')
  assert.equal(seen.method, 'POST')
  assert.ok(calls.some(call => /POST .*login\/check-account$/.test(call.key)), 'posted to login/check-account')
  assert.equal(seen.headers.clientType, '21')
  assert.match(body, /name="accountName"\r\n\r\nsomeone@example\.com/)
  assert.match(body, /name="accountPwd"\r\n\r\nsecret123/)
  assert.match(body, new RegExp(`name="geetest_seccode"\\r\\n\\r\\n${Buffer.from('s').toString('base64')}`))
  // AStudio writes loginMethod 'password'; anything else makes the desktop client delete the file.
  assert.equal(session.loginMethod, 'password')
  assert.equal(session.accountId, 'acc-pwd')
  assert.equal(session.nickname, 'someone@example.com')
})

test('password and account name are validated before any request', async () => {
  const { requestJson, calls } = fakeUpstream([])
  const client = createLoginClient({ requestJson })
  await assert.rejects(client.loginWithPassword({ accountName: '', accountPwd: '123456', captcha: { geetestChallenge: 'c', geetestValidate: 'v', geetestSeccode: 's' } }), { code: 'INVALID_ACCOUNT_NAME' })
  await assert.rejects(client.loginWithPassword({ accountName: 'someone', accountPwd: '12345', captcha: { geetestChallenge: 'c', geetestValidate: 'v', geetestSeccode: 's' } }), { code: 'INVALID_PASSWORD' })
  await assert.rejects(client.loginWithPassword({ accountName: 'someone', accountPwd: '012345678901234567890', captcha: { geetestChallenge: 'c', geetestValidate: 'v', geetestSeccode: 's' } }), { code: 'INVALID_PASSWORD' })
  await assert.rejects(client.loginWithPassword({ accountName: 'someone', accountPwd: '123456', captcha: {} }), { code: 'CAPTCHA_REQUIRED' })
  assert.equal(calls.length, 0)
})

test('a session written by an older AStudio build is reported as retired, not as a missing file', async t => {  const dir = await directory(t)
  await fs.writeFile(path.join(dir, 'astron-session.json'), JSON.stringify({
    accountId: 'acc-legacy', uid: 'u', token: 'old-session-token', modelBearerToken: jwt(),
  }))
  const status = await credentialStatus({ stateDir: dir })
  assert.equal(status.sessionFile, true)
  assert.equal(status.ready, false)
  assert.equal(status.error.code, 'SESSION_RETIRED')
  assert.match(status.error.message, /退役/)
  await assert.rejects(readCredential({ stateDir: dir }), { code: 'SESSION_RETIRED' })
})

test('a written session is what the plugin auth layer reads back, and it is removable', async t => {
  const dir = await directory(t)
  const token = jwt()
  const session = { accountId: 'acc-1', uid: 'fixture-uid', token: 'session-token', modelBearerToken: token, loginMethod: 'sms', loggedInAt: new Date().toISOString() }
  const file = await writeSessionFile(dir, session)
  assert.equal(path.basename(file), 'astron-session.json')

  const status = await credentialStatus({ stateDir: dir })
  assert.equal(status.ready, true)
  assert.equal(status.credential.present, true)
  const credential = await readCredential({ stateDir: dir })
  assert.equal(credential.token, token)
  assert.equal((await readAccountSession({ stateDir: dir })).accountId, 'acc-1')
  assert.doesNotMatch(JSON.stringify(status), /session-token|fixture-uid/)

  assert.equal(await deleteSessionFile(dir), true)
  assert.equal(await deleteSessionFile(dir), false)
  assert.equal((await credentialStatus({ stateDir: dir })).error.code, 'MISSING_CREDENTIAL')
})
