import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'

const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
const NS = 'dsh-connect-astudio'
const secret = 'opaque-secret-must-never-render'
const fixture = () => ({
  status: 'available',
  stateDir: { path: 'C:\\Fixture\\userdata', source: 'registry', envOverride: false },
  sessionFile: true,
  credential: { present: true, length: 44, expired: false },
  settings: { stateDir: '', timeoutMs: 600000 },
  canConfigure: true,
  error: null,
  catalog: { source: 'live', models: [{ id: 'fixture-model', name: 'Fixture model', contextWindow: 10000, maxTokens: 1000, input: ['text', 'image'] }] },
})
const flush = () => new Promise(resolve => setImmediate(resolve))
function elements(tree, predicate) {
  if (!tree || typeof tree !== 'object') return []
  return [...(predicate(tree) ? [tree] : []), ...(tree.children ?? []).flat(Infinity).flatMap(child => elements(child, predicate))]
}
function text(tree) {
  if (tree == null || tree === false) return ''
  if (Array.isArray(tree)) return tree.map(text).join(' ')
  if (typeof tree !== 'object') return String(tree)
  return tree.type === 'style' ? '' : text(tree.children)
}

// Module-loader and hook lifecycle fixtures only; no network, browser preview or real credentials.
function mount(locale = 'zh', options = {}) {
  let descriptor
  const windowFixture = { __ModuleLoader__: { load(value) { descriptor = value } } }
  if (options.geetest) windowFixture.initGeetest = options.geetest
  const timers = []
  // A head that records injected sheets, so a test can prove the capsule's CSS exists before any page render.
  const head = { children: [], appendChild(node) { this.children.push(node) } }
  const documentFixture = {
    head,
    createElement: () => ({}),
    getElementById(id) { return head.children.find(node => node.id === id) ?? null },
  }
  runInNewContext(source, {
    window: windowFixture, AbortController,
    setInterval: (callback, delay) => { timers.push({ callback, delay, live: true, id: timers.length + 1 }); return timers.length },
    clearInterval: id => { const timer = timers[id - 1]; if (timer) timer.live = false },
    setTimeout, clearTimeout,
    document: documentFixture,
  }, { filename: 'lib/client.js', timeout: 1000 })
  let dictionaries
  let cleanup
  // Per-component hook frames, so a nested panel (LoginPanel) does not share the page's state slot.
  const frames = new Map()
  let current = null
  const frameFor = type => {
    let frame = frames.get(type)
    if (!frame) { frame = { state: [], refs: [], effects: [], cursor: 0 }; frames.set(type, frame) }
    return frame
  }
  const inside = (type, run) => {
    const frame = frameFor(type)
    const outer = current
    frame.cursor = 0
    current = frame
    try { return run() } finally { current = outer }
  }
  const react = {
    Fragment: 'fragment',
    createElement(type, props, ...children) {
      if (typeof type !== 'function') return { type, props: props ?? {}, children }
      return inside(type, () => type({ ...props, children }))
    },
    useState(initial) {
      const frame = current, index = frame.cursor++
      if (!(index in frame.state)) frame.state[index] = typeof initial === 'function' ? initial() : initial
      return [frame.state[index], next => { frame.state[index] = typeof next === 'function' ? next(frame.state[index]) : next }]
    },
    useRef(initial) {
      const frame = current, index = frame.cursor++
      frame.refs[index] ??= { current: initial }
      return frame.refs[index]
    },
    useEffect(callback) {
      const frame = current, index = frame.cursor++
      frame.effects[index] ??= callback
    },
  }
  const plugin = descriptor.factory(id => { assert.equal(id, 'react'); return react })
  const registrations = [], disposed = [], events = new Map(), calls = [], slots = new Map()
  const subscribe = prefix => (event, callback) => { events.set(`${prefix}:${event}`, callback); return () => { events.delete(`${prefix}:${event}`); disposed.push(`${prefix}:${event}`) } }
  plugin.apply({
    effect(callback) { return callback() },
    locale: {
      register(ns, value) { assert.equal(ns, NS); dictionaries = value },
      bind: () => (key, values = {}) => { assert.ok(dictionaries[locale][key], `missing copy ${locale}/${key}`); return dictionaries[locale][key].replace(/\{(\w+)\}/g, (whole, name) => name in values ? String(values[name]) : whole) },
    },
    on: subscribe('local'),
    remote: { $on: subscribe('remote') },
    connection: { rpc: { async call(channel, endpoint, input, signal) {
      assert.equal(channel, '/astudio'); assert.equal(endpoint, 'manage')
      calls.push(input)
      if (options.call) return options.call(input, signal)
      return { ok: true, value: { ok: true, snapshot: options.snapshot ?? fixture(), ...(input.action === 'test' ? { test: { latencyMs: 12 } } : {}) } }
    } } },
    slots: {
      inject(slot, callback) { if (slot === 'settings.section.icon' && options.iconThrows) throw new Error('icon unavailable'); const dispose = callback(); slots.set(slot, dispose); return dispose },
      register(spec, component) { registrations.push({ spec, component }); return () => disposed.push(spec.name) },
    },
  })
  const section = registrations.find(item => item.spec.name === 'settings.section')
  assert.ok(section)
  const props = section.spec.inject()
  const render = () => inside(section.component, () => section.component(props))
  render()
  const pageFrame = frameFor(section.component)
  return {
    descriptor, plugin, registrations, disposed, events, calls, dictionaries, render, timers, head,
    renderWith: (component, props) => inside(component, () => component(props)),
    state: () => pageFrame.state[0],
    // The nested login panel's own state, addressed by its declared component name. Hook order is
    // [tab, mode, local, ...refs/effects], so the local state bag is index 2.
    panel: () => {
      for (const [type, frame] of frames) if (type.name === 'LoginPanel') return frame.state[2]
      return null
    },
    // Drive the panel's local state directly for render-only assertions (no request, no widget).
    enterWechatQr: (qr, qrStatus) => {
      const frame = [...frames].find(([type]) => type.name === 'LoginPanel')?.[1]
      if (!frame) return
      frame.state[0] = 'wechat'
      frame.state[2] = { ...frame.state[2], qr, qrStatus }
    },
    async start() { cleanup = pageFrame.effects.find(Boolean)(); await flush(); return render() },
    stop() { cleanup?.(); slots.get('settings.section')() },
  }
}
const button = (tree, label) => elements(tree, node => node.type === 'button' && text(node) === label)[0]
const input = (tree, suffix) => elements(tree, node => node.props.id === NS + suffix)[0]

test('client keeps the loader wrapper, no ESM or private Harness Client imports, and theme-only styles', () => {
  assert.match(source, /^window\.__ModuleLoader__\.load/)
  assert.doesNotMatch(source, /^\s*(?:import |export )/m)
  assert.doesNotMatch(source, /require\(['"]@deepseek-ai/)
  assert.doesNotMatch(source, /#[0-9a-f]{3,8}\b/i)
  assert.match(source, /prefers-reduced-motion/)
  assert.match(source, /:focus-visible/)
  assert.doesNotMatch(source, /slots\.specOf/)
})

test('section and icon share namespace, order and paired disposal', () => {
  const page = mount()
  assert.equal(page.descriptor.id, NS)
  assert.equal(page.plugin.name, NS + '-client')
  assert.deepEqual([...page.plugin.inject], ['slots', 'locale', 'connection', 'remote'])
  const section = page.registrations.find(item => item.spec.name === 'settings.section')
  const icon = page.registrations.find(item => item.spec.name === 'settings.section.icon')
  assert.equal(section.spec.order, 33)
  assert.equal(section.spec.id, icon.spec.id)
  const seats = page.registrations.filter(item => item.spec.name === 'conversation.input.right' || item.spec.name === 'conversation.composer.dock')
  assert.deepEqual(seats.map(item => [item.spec.name, item.spec.inject().seat]).sort(), [
    ['conversation.composer.dock', 'below'],
    ['conversation.input.right', 'inside'],
  ])
  page.stop()
  assert.ok(page.disposed.includes('settings.section'))
  assert.ok(page.disposed.includes('settings.section.icon'))
})

test('the points capsule follows the selected model and the configured seat', () => {
  const page = mount()
  const snapshotWith = position => ({ ...fixture(), settings: { ...fixture().settings, balancePosition: position }, balance: { values: { totalBalance: 1216 }, updatedAt: '2026-12-03T00:00:00.000Z', change: null, accountLabel: null, error: null } })
  const renderCapsule = (name, provider, snapshot) => {
    const entry = page.registrations.find(item => item.spec.name === name)
    const props = { ...entry.spec.inject(), useProjection: () => ({ next: { provider } }) }
    return page.renderWith(entry.component, { ...props, snapshot })
  }
  // Another provider owns the session, so this pill stays out of the row.
  assert.equal(renderCapsule('conversation.input.right', 'other', snapshotWith('inside')), null, 'hidden while another provider is selected')
  assert.equal(renderCapsule('conversation.composer.dock', 'other', snapshotWith('below')), null, 'hidden in the dock too')
  // The seat setting decides where, never whether.
  assert.equal(renderCapsule('conversation.input.right', 'astudio', snapshotWith('below')), null, 'the dock is the configured seat')
  assert.equal(renderCapsule('conversation.composer.dock', 'astudio', snapshotWith('inside')), null, 'the composer is the configured seat')
  const capsule = renderCapsule('conversation.input.right', 'astudio', snapshotWith('inside'))
  assert.ok(capsule, 'the capsule renders for its own provider in the configured seat')
  assert.equal(capsule.props.className, 'astudio-capsule', 'the wrapper span carries the pill class')
  assert.match(text(capsule), /AStudio/)
  // The trigger is the inner ghost button, mirroring the reference wrapper + trigger split.
  const trigger = capsule.children[0]
  assert.equal(trigger.props.className, 'astudio-capsule-trigger')
  assert.equal(trigger.props['data-seat'], 'inside')
  // `next` outranks `lastUsed`: a selection that landed but has not been sent is still what the composer shows.
  const entry = page.registrations.find(item => item.spec.name === 'conversation.input.right')
  const byLastUsed = page.renderWith(entry.component, { ...entry.spec.inject(), useProjection: () => ({ lastUsed: { provider: 'astudio' } }), snapshot: snapshotWith('inside') })
  assert.ok(byLastUsed, 'a session already on this provider still shows it')
  page.stop()
})

test('a host without the projection keeps the capsule rather than hiding it silently', () => {
  const page = mount()
  const entry = page.registrations.find(item => item.spec.name === 'conversation.input.right')
  const snapshot = { ...fixture(), settings: { ...fixture().settings, balancePosition: 'inside' }, balance: { values: { totalBalance: 1 }, updatedAt: null, change: null, accountLabel: null, error: null } }
  // No useProjection prop at all.
  assert.ok(page.renderWith(entry.component, { ...entry.spec.inject(), snapshot }), 'still rendered')
  // A projection that answers undefined is the same case as none.
  assert.ok(page.renderWith(entry.component, { ...entry.spec.inject(), useProjection: () => undefined, snapshot }), 'still rendered')
  page.stop()
})

test('the capsule shows the total balance and refreshes on click', async () => {
  const page = mount()
  const entry = page.registrations.find(item => item.spec.name === 'conversation.input.right')
  const snapshot = { ...fixture(), settings: { ...fixture().settings, balancePosition: 'inside' }, balance: { values: { totalBalance: 1216 }, updatedAt: null, change: null, accountLabel: null, error: null } }
  const props = entry.spec.inject()
  const tree = page.renderWith(entry.component, { ...props, snapshot })
  assert.match(text(tree), /1,216/, 'the grouped total is shown')
  const trigger = tree.children[0]
  trigger.props.onClick()
  await flush()
  assert.equal(page.calls.at(-1).action, 'balance', 'a click asks the Host for a fresh balance')
  page.stop()
})

test('the capsule stylesheet is injected at module load, not only while the settings page renders', () => {
  // Regression: the rules used to live inside the page's own `<style>`, which only enters the DOM when the
  // settings page renders — so the composer pill fell back to default button chrome and looked nothing
  // like the neighbouring readouts. The sheet must exist as soon as the module evaluates.
  const page = mount()
  const sheet = page.head.children.find(node => node.id === NS + '/capsule.css')
  assert.ok(sheet, 'the sheet is present before any page render')
  assert.match(sheet.textContent, /\.astudio-capsule-trigger \{[^}]*background: transparent/)
  assert.match(sheet.textContent, /\.astudio-capsule-trigger \{[^}]*border: 0;/)
  assert.equal(page.head.children.length, 1, 'exactly one sheet')
  // The page's own style must not carry the capsule rules a second time.
  assert.doesNotMatch(source, /\.astudio-page \.astudio-capsule/)
  page.stop()
})

test('the capsule uses the reference ghost-pill spec and one text run', () => {
  // Copied from dsh-connect-trae / dsh-connect-workbuddy so three connector readouts in one
  // composer row look like siblings: wrapper span + transparent ghost trigger, fill on hover only.
  assert.match(source, /\.astudio-capsule \{ display: inline-flex; align-items: center; min-width: 0 \}/)
  assert.match(source, /\.astudio-capsule-trigger \{[^}]*background: transparent/)
  assert.match(source, /\.astudio-capsule-trigger \{[^}]*border: 0;/)
  assert.match(source, /\.astudio-capsule-trigger \{[^}]*border-radius: 6px/)
  assert.match(source, /\.astudio-capsule-trigger \{[^}]*font-size: 12px/)
  assert.match(source, /\.astudio-capsule-trigger \{[^}]*line-height: 18px/)
  assert.match(source, /\.astudio-capsule-trigger \{[^}]*color: var\(--dsw-alias-label-tertiary\)/)
  assert.match(source, /\.astudio-capsule-trigger:hover \{ background: var\(--dsw-alias-interactive-bg-hover/)
  assert.match(source, /\.astudio-capsule-trigger:focus-visible \{ outline: 2px solid var\(--dsw-alias-brand-primary\); outline-offset: 1px \}/)
  // A single "Label · 1,234" run rather than two spans, matching the reference pill.
  assert.match(source, /t\('balance\.capsule'\) \+ ' · ' \+ \(amount \?\? '—'\)/)
  assert.doesNotMatch(source, /astudio-capsule-label|astudio-capsule-value/)
})

test('the balance section offers the capsule position and saves it through settings', async () => {
  const page = mount('zh')
  const tree = await page.start()
  const select = input(tree, '-balance-position')
  assert.ok(select, 'the position select is rendered')
  assert.equal(select.props.value, 'below')
  select.props.onChange({ target: { value: 'inside' } })
  await flush()
  assert.equal(page.calls.at(-1).action, 'settings')
  assert.equal(page.calls.at(-1).balancePosition, 'inside')
  page.stop()
})

test('the settings page splits into four horizontal sections in order', async () => {
  const page = mount('zh')
  const tree = await page.start()
  const tablist = elements(tree, node => node.props?.role === 'tablist')[0]
  assert.ok(tablist, 'a tablist is rendered')
  const tabs = elements(tablist, node => node.props?.role === 'tab')
  assert.deepEqual(tabs.map(tab => text(tab)), ['账号', '模型', '用量', '显示'], 'four sections, in the requested order')
  for (const tab of tabs) {
    assert.ok(tab.props.id, 'each tab carries an id')
    assert.equal(typeof tab.props['aria-controls'], 'string', 'and points at its panel')
  }
  // Accounts is the default: signing in is what makes the rest meaningful.
  assert.equal(tabs[0].props['aria-selected'], true)
  assert.ok(tabs.slice(1).every(tab => tab.props['aria-selected'] === false))
  page.stop()
})

test('switching sections moves selection and reveals exactly one panel', async () => {
  const page = mount('zh')
  let tree = await page.start()
  const panels = () => elements(tree, node => node.props?.role === 'tabpanel')
  // Every panel stays mounted; only the `hidden` attribute changes, so drafts survive a switch.
  assert.equal(panels().length, 4, 'all four panels live in the DOM')
  assert.deepEqual(panels().map(panel => panel.props.hidden), [false, true, true, true], 'only the selected one is visible')
  // Take the tabs from the page's own tablist: the sign-in panel inside the first section has its own
  // role="tab" switches (SMS/WeChat, code/password), and those must not be mistaken for sections.
  const tabs = () => elements(elements(tree, node => node.props?.role === 'tablist')[0], node => node.props?.role === 'tab')
  assert.deepEqual(tabs().map(tab => text(tab)), ['账号', '模型', '用量', '显示'])
  tabs()[2].props.onClick()
  tree = page.render()
  assert.deepEqual(tabs().map(tab => tab.props['aria-selected']), [false, false, true, false], 'the usage tab is now selected')
  assert.deepEqual(panels().map(panel => panel.props.hidden), [true, true, false, true], 'and its panel is the visible one')
  // The panel each tab controls is the panel that becomes visible.
  assert.equal(tabs()[2].props['aria-controls'], panels()[2].props.id)
  page.stop()
})

test('each section carries the functions that belong to it', async () => {
  const page = mount('zh')
  const tree = await page.start()
  const panels = elements(tree, node => node.props?.role === 'tabpanel')
  const inside = index => text(panels[index])
  assert.match(inside(0), /添加账号/, 'accounts: the sign-in panel')
  assert.match(inside(0), /账号池/, 'accounts: the pool list')
  assert.match(inside(1), /模型/, 'models: the catalog')
  assert.match(inside(1), /测试连接|测试/, 'models: the connection test')
  assert.doesNotMatch(inside(1), /账号池/, 'models does not carry the pool')
  assert.match(inside(2), /点数余额/, 'usage: the points balance readout')
  assert.match(inside(2), /本地用量/, 'usage: the token usage table')
  assert.match(inside(3), /积分胶囊位置/, 'display: where the capsule sits')
  assert.doesNotMatch(inside(3), /点数余额/, 'display does not duplicate the balance readout')
  // Only one place offers the capsule position, and it is the display section.
  assert.equal(elements(tree, node => node.props?.id === NS + '-balance-position').length, 1)
  assert.ok(elements(panels[3], node => node.props?.id === NS + '-balance-position').length === 1)
  page.stop()
})

test('the tab strip is styled from theme tokens, never a literal colour', () => {
  assert.match(source, /\.astudio-page \.astudio-sections \{ display: flex/)
  assert.match(source, /\.astudio-sections > button\[aria-selected="true"\] \{[^}]*border-bottom-color: var\(--dsw-alias-brand-primary\)/)
  assert.match(source, /\.astudio-sections > button \{[^}]*border: 0;/)
  assert.match(source, /\.astudio-section-panel\[hidden\] \{ display: none; \}/)
  // The page strip must not reuse the sign-in panel's class, or the pill rules would win.
  assert.match(source, /\.astudio-page \.astudio-tabs \{ display: inline-flex/, 'the login panel keeps its own pill tabs')
  // The position row had styles but the markup used a different class name, so it never applied.
  assert.match(source, /className: 'astudio-position'/)
  assert.match(source, /\.astudio-page \.astudio-position \{ display: grid/)
})

test('icon failure leaves the settings page available', () => {
  const page = mount('zh', { iconThrows: true })
  assert.equal(page.registrations.filter(item => item.spec.name === 'settings.section').length, 1)
  assert.equal(page.registrations.filter(item => item.spec.name === 'settings.section.icon').length, 0)
  assert.match(text(page.render()), /AStudio/)
  page.stop()
})

test('the model table keeps its seven columns and drops the numeric override inputs', async () => {
  const page = mount('zh')
  const tree = await page.start()
  const heads = elements(tree, node => node.type === 'th').map(node => text(node))
  assert.deepEqual(heads, ['启用', '模型', '别名', '上下文', '推理档位', '输入', '逐模型参数'], 'the header row is the table contract')
  // Each body row must carry exactly one cell per header, or the columns silently shift.
  const row = elements(tree, node => node.props?.className === 'astudio-model-row')[0]
  const cells = elements(row, node => node.type === 'td')
  assert.equal(cells.length, heads.length, 'one cell per header')
  // Max output, temperature and Top P are gone from the page: they stay reachable through
  // `astudio_manage model-settings`, and a stray input would render a column with no header.
  for (const key of ['output', 'temperature', 'topP']) {
    assert.equal(elements(tree, node => node.props?.['aria-label'] === page.dictionaries.zh['catalog.' + key] + ': fixture-model').length, 0, `${key} has no input`)
    assert.equal(page.dictionaries.zh['catalog.' + key], undefined, `catalog.${key} copy is removed with the input`)
  }
  // What remains is wired: the alias field and the reasoning select are both still editable.
  assert.ok(elements(tree, node => node.props?.['aria-label'] === '别名: fixture-model').length === 1, 'the alias input stays')
  page.stop()
})

for (const locale of ['zh', 'en']) {
  test(`${locale}: page shows the account pool and scan control without connection settings`, async () => {
    const page = mount(locale)
    const tree = await page.start()
    assert.match(text(tree), /AStudio/)
    assert.match(text(tree), locale === 'zh' ? /账号池/ : /Account pool/)
    assert.ok(button(tree, locale === 'zh' ? '扫描本地账号' : 'Scan local accounts'))
    assert.equal(elements(tree, node => node.type === 'button' && /扫描本地账号|Scan local accounts/.test(text(node))).length, 1)
    assert.equal(input(tree, '-directory'), undefined)
    assert.equal(input(tree, '-timeout'), undefined)
    assert.doesNotMatch(text(tree), /userdata 目录|State directory|astron-session\.json/)
    assert.match(text(tree), /10000/)
    assert.match(text(tree), /1000/)
    assert.match(text(tree), /fixture-model/)
    assert.ok(button(tree, locale === 'zh' ? '重新加载目录' : 'Reload catalog'))
    assert.ok(button(tree, locale === 'zh' ? '测试连接' : 'Test connection'))
    assert.equal(page.calls[0].action, 'status')
    assert.equal(page.calls.length, 1, 'mount only reads state; no inference or online discovery')
    page.stop()
  })

  test(`${locale}: malformed host reply never exposes raw credentials or account identifiers`, async () => {
    const snapshot = fixture()
    snapshot.credential.token = secret
    snapshot.credential.uid = secret
    snapshot.accountId = secret
    snapshot.error = { code: 'AUTH', message: secret }
    const page = mount(locale, { snapshot })
    const tree = await page.start()
    assert.doesNotMatch(text(tree), new RegExp(secret))
    assert.doesNotMatch(JSON.stringify(page.state()), new RegExp(secret))
    assert.ok(elements(tree, node => node.props.role === 'alert').length)
    page.stop()
  })
}

test('account-pool rows switch and remove accounts without exposing local directories', async () => {
  const snapshot = fixture()
  snapshot.settings = { activeAccountId: 'row-one', accounts: [
    { id: 'row-one', label: 'Primary', stateDir: 'C:\\private\\userdata' },
    { id: 'row-two', label: 'Secondary', stateDir: 'D:\\private\\userdata' },
  ] }
  snapshot.accounts = [
    { id: 'row-one', label: 'Primary', active: true, present: true, ready: true, expired: false, loginMethod: 'sms', mobile: '138****8000' },
    { id: 'row-two', label: 'Secondary', active: false, present: true, ready: true, expired: false, loginMethod: 'wechat' },
  ]
  const page = mount('zh', { snapshot })
  const tree = await page.start()
  assert.match(text(tree), /Primary/)
  assert.match(text(tree), /Secondary/)
  assert.doesNotMatch(text(tree), /private\\\\userdata/)
  assert.doesNotMatch(JSON.stringify(page.state()), /private\\\\userdata/)
  // The active row signs out; removing it is only offered for the other rows, so one target is unambiguous.
  assert.equal(elements(tree, node => node.type === 'button' && text(node) === '移出账号池').length, 1)
  button(tree, '设为当前').props.onClick()
  await flush()
  assert.equal(page.calls.at(-1).action, 'account-select')
  assert.equal(page.calls.at(-1).accountId, 'row-two')
  assert.match(text(page.render()), /已切换到 Secondary/)
  button(page.render(), '移出账号池').props.onClick()
  await flush()
  assert.equal(page.calls.at(-1).action, 'account-remove')
  assert.equal(page.calls.at(-1).accountId, 'row-two')
  assert.match(text(page.render()), /已移出账号池：Secondary/)
  page.stop()
})

test('reload invokes an actual refresh operation rather than rereading model membership', async () => {
  const page = mount()
  const tree = await page.start()
  button(tree, '重新加载目录').props.onClick()
  await flush()
  assert.equal(page.calls.at(-1).action, 'refresh')
  assert.equal(page.calls.length, 2)
  page.stop()
})

test('the single scan button calls the shared backend account-scan action and reports its result', async () => {
  const page = mount('zh', { call: async input => ({ ok: true, value: {
    ok: true, snapshot: fixture(),
    ...(input.action === 'accounts-scan' ? { accountScan: { discovered: 2, added: 1, total: 2 } } : {}),
  } }) })
  const tree = await page.start()
  button(tree, '扫描本地账号').props.onClick()
  await flush()
  assert.equal(page.calls.at(-1).action, 'accounts-scan')
  assert.match(text(page.render()), /发现 2 个，本次新增 1 个，共 2 个/)
  assert.equal(elements(page.render(), node => node.type === 'button' && text(node) === '扫描本地账号').length, 1)
  page.stop()
})

test('a test sends exactly the selected model and reports latency', async () => {
  const snapshot = fixture()
  snapshot.catalog.models.push({ id: 'second', name: 'Second', input: ['text'] })
  const page = mount('zh', { snapshot })
  let tree = await page.start()
  input(tree, '-test-model').props.onChange({ target: { value: 'second' } })
  tree = page.render()
  button(tree, '测试连接').props.onClick()
  await flush()
  assert.equal(page.calls.at(-1).action, 'test')
  assert.equal(page.calls.at(-1).model, 'second')
  assert.match(text(page.render()), /12 ms/)
  page.stop()
})

test('expired credentials and a read-only profile disable the relevant controls', async () => {
  const snapshot = fixture()
  snapshot.credential.expired = true
  snapshot.canConfigure = false
  const page = mount('zh', { snapshot })
  const tree = await page.start()
  assert.equal(button(tree, '扫描本地账号').props.disabled, true)
  assert.equal(button(tree, '测试连接').props.disabled, true)
  page.stop()
})

test('in-flight operations disable duplicate requests and cancellation aborts the request signal', async () => {
  let aborted = false
  const page = mount('zh', { call: async (input, signal) => {
    if (input.action === 'status') return { ok: true, value: { ok: true, snapshot: fixture() } }
    await new Promise((resolve, reject) => signal.addEventListener('abort', () => { aborted = true; reject(new Error('cancelled')) }, { once: true }))
  } })
  let tree = await page.start()
  button(tree, '测试连接').props.onClick()
  tree = page.render()
  assert.equal(button(tree, '测试中…').props.disabled, true)
  button(tree, '重新加载目录').props.onClick()
  assert.equal(page.calls.length, 2)
  button(tree, '取消').props.onClick()
  await flush()
  assert.equal(aborted, true)
  assert.match(text(page.render()), /操作已取消/)
  page.stop()
})

test('late results do not update an unmounted page and all observers are disposed', async () => {
  let finish
  const page = mount('zh', { call: () => new Promise(resolve => { finish = resolve }) })
  await page.start()
  const before = page.state()
  page.stop()
  finish({ ok: true, value: { ok: true, snapshot: fixture() } })
  await flush()
  assert.equal(page.state(), before)
  assert.equal(page.events.size, 0)
})

test('model events are filtered and do not trigger inference', async () => {
  const page = mount()
  await page.start()
  assert.equal(page.events.size, 3)
  page.events.get('remote:llm/models-updated')('other')
  assert.equal(page.calls.length, 1)
  page.events.get('remote:llm/models-updated')('astudio')
  await flush()
  assert.equal(page.calls.at(-1).action, 'status')
  page.stop()
})

test('login actions fire only from clicks, never from a mount effect', () => {
  const start = source.indexOf('function LoginPanel(')
  const end = source.indexOf('function SectionPage(')
  assert.ok(start > 0 && end > start, 'LoginPanel is present')
  const panel = source.slice(start, end)
  // A fetch inside an effect whose dependency includes the busy/disabled flag re-issues itself forever,
  // which leaves every control on the page permanently disabled — the reported "cannot interact" bug.
  assert.doesNotMatch(panel, /useEffect\(\(\)\s*=>\s*\{[^}]*\brun\(/s)
  const effects = panel.match(/useEffect\(/g) ?? []
  assert.equal(effects.length, 1, 'only the poll-cleanup effect remains')
  for (const action of ['login-captcha', 'login-sms-send', 'login-sms', 'login-password', 'login-qr-create', 'login-qr-poll']) {
    const uses = panel.match(new RegExp(`run\\('${action}'`, 'g')) ?? []
    assert.ok(uses.length >= 1, `${action} is wired`)
  }
  assert.match(panel, /onClick:/, 'panel controls are click-driven')
  // Signing out belongs to the account row (it acts on the active account), not to the sign-in panel.
  assert.match(source.slice(source.indexOf('function SectionPage(')), /run\('logout'\)/)
})

test('background QR polling bypasses the page-level busy flag', () => {
  assert.match(source, /quiet\s*=\s*options\.quiet === true/)
  assert.match(source, /if \(quiet\) \{/)
  assert.match(source, /'login-qr-poll', \{ fd: result\.qr\.fd \}, \{ quiet: true \}/)
})

// A quiet QR poll only refreshes the snapshot; the authenticated result must still announce the sign-in, because
// otherwise the QR image vanished and the panel fell back to "scan the QR code" with no result.
test('a QR poll that authenticates reports the sign-in and refreshes the pool', async () => {
  const imageUrl = 'https://mp.weixin.qq.com/cgi-bin/showqrcode?ticket=FIXTURE'
  const scan = { discovered: 1, added: 1, total: 1 }
  const page = mount('zh', {
    snapshot: loggedOut(),
    call: async input => ({ ok: true, value: input.action === 'login-qr-create'
      ? { ok: true, snapshot: loggedOut(), qr: { fd: 'abcdefgh', imageUrl, expiresInMs: 60000 }, accountScan: scan }
      : input.action === 'login-qr-poll' ? { ok: true, snapshot: fixture(), qrStatus: { status: 'authenticated' }, accountScan: scan }
        : { ok: true, snapshot: loggedOut(), accountScan: scan } }),
  })
  let tree = await page.start()
  button(tree, '微信扫码').props.onClick()
  tree = page.render()
  button(tree, '获取登录二维码').props.onClick()
  for (let tick = 0; tick < 4; tick += 1) await flush()
  const poll = page.timers.find(timer => timer.delay === 2500 && timer.live)
  assert.ok(poll, 'the QR poll is scheduled')
  await poll.callback()
  assert.equal(page.calls.at(-1).action, 'login-qr-poll')
  assert.match(text(page.render()), /登录成功|login\.success/)
  assert.ok(!page.timers.some(timer => timer.delay === 2500 && timer.live), 'the poll stops after success')
  assert.equal(page.panel().qr, null, 'the spent QR image is cleared')
  page.stop()
})

// Leaving the WeChat tab must stop polling, otherwise a later scan silently signs in and replaces the current account.
test('switching tabs stops QR polling instead of leaving a hidden sign-in running', async () => {
  const imageUrl = 'https://mp.weixin.qq.com/cgi-bin/showqrcode?ticket=FIXTURE'
  const page = mount('zh', {
    snapshot: loggedOut(),
    call: async input => ({ ok: true, value: input.action === 'login-qr-create'
      ? { ok: true, snapshot: loggedOut(), qr: { fd: 'abcdefgh', imageUrl, expiresInMs: 60000 } }
      : { ok: true, snapshot: loggedOut() } }),
  })
  let tree = await page.start()
  button(tree, '微信扫码').props.onClick()
  tree = page.render()
  button(tree, '获取登录二维码').props.onClick()
  for (let tick = 0; tick < 4; tick += 1) await flush()
  assert.ok(page.timers.some(timer => timer.delay === 2500 && timer.live), 'polling started')
  tree = page.render()
  button(tree, '手机号').props.onClick()
  assert.ok(!page.timers.some(timer => timer.delay === 2500 && timer.live), 'switching away stops the poll')
  page.stop()
})

// A QR code stops being polled after its 60 s lifetime; the panel must say so rather than keep asking for a scan.
test('an exhausted QR poll reports expiry and removes the stale image', async () => {
  const imageUrl = 'https://mp.weixin.qq.com/cgi-bin/showqrcode?ticket=FIXTURE'
  const page = mount('zh', {
    snapshot: loggedOut(),
    call: async input => ({ ok: true, value: input.action === 'login-qr-create'
      ? { ok: true, snapshot: loggedOut(), qr: { fd: 'abcdefgh', imageUrl, expiresInMs: 60000 } }
      : input.action === 'login-qr-poll' ? { ok: true, snapshot: loggedOut(), qrStatus: { status: 'pending' } }
        : { ok: true, snapshot: loggedOut() } }),
  })
  let tree = await page.start()
  button(tree, '微信扫码').props.onClick()
  tree = page.render()
  button(tree, '获取登录二维码').props.onClick()
  for (let tick = 0; tick < 4; tick += 1) await flush()
  const poll = page.timers.find(timer => timer.delay === 2500 && timer.live)
  assert.ok(poll, 'the QR poll is scheduled')
  for (let tick = 0; tick < 25; tick += 1) { await poll.callback(); await flush() }
  // A completed poll drives a tinder-remounted render; read the committed panel state rather than a stale tree.
  // After the exhausted poll the React fixture re-enters the panel through a tinder-remounted render;
  // the committed state must carry the expiry and the image must be gone.
  assert.equal(page.panel().qrStatus?.status, 'exhausted', 'the poll limit reports expiry')

  assert.equal(page.panel().qr, null, 'the expired QR image is removed')
  assert.match(page.dictionaries.zh['login.qrExpired'], /已过期/)
  page.stop()
})

// The refresh control must create a new code in one click, not just blank the old one.
test('refreshing the QR code creates a new ticket immediately', async () => {
  const imageUrl = 'https://mp.weixin.qq.com/cgi-bin/showqrcode?ticket=FIXTURE'
  let creates = 0
  const page = mount('zh', {
    snapshot: loggedOut(),
    call: async input => ({ ok: true, value: input.action === 'login-qr-create'
      ? { ok: true, snapshot: loggedOut(), qr: { fd: `fixture${++creates}`, imageUrl, expiresInMs: 60000 } }
      : { ok: true, snapshot: loggedOut() } }),
  })
  let tree = await page.start()
  button(tree, '微信扫码').props.onClick()
  tree = page.render()
  button(tree, '获取登录二维码').props.onClick()
  for (let tick = 0; tick < 4; tick += 1) await flush()
  assert.equal(page.calls.at(-1).action, 'login-qr-create')
  tree = page.render()
  button(tree, '重新获取二维码').props.onClick()
  for (let tick = 0; tick < 4; tick += 1) await flush()
  assert.equal(page.calls.at(-1).action, 'login-qr-create')
  assert.equal(creates, 2, 'the refresh asked the Host for a second ticket')
  page.stop()
})

// The add-account copy must state the side effect: a sign-in becomes the current account.
test('the sign-in panel promises that an added account becomes the current one', () => {
  const page = mount('zh', { snapshot: loggedOut() })
  const tree = page.render()
  assert.match(text(tree), /设为当前账号/)
  page.stop()
})

// The login panel only mounts while no usable credential is present.
const loggedOut = () => ({ ...fixture(), status: 'unavailable', sessionFile: false, credential: { present: false, length: null, expired: null } })

// Regression: `run()` did not return the Host payload, so `await run('login-qr-create')` resolved to
// undefined and the QR image was never created even though the Host answered 200 with `qr`.
test('the QR image renders from the Host reply', async () => {
  const imageUrl = 'https://mp.weixin.qq.com/cgi-bin/showqrcode?ticket=FIXTURE'
  const page = mount('zh', { snapshot: loggedOut(), call: async input => ({ ok: true, value: input.action === 'login-qr-create'
    ? { ok: true, snapshot: loggedOut(), qr: { fd: 'abcdefgh', imageUrl, expiresInMs: 60000 } }
    : { ok: true, snapshot: loggedOut() } }) })
  let tree = await page.start()
  button(tree, '微信扫码').props.onClick()
  tree = page.render()
  button(tree, '获取登录二维码').props.onClick()
  await flush()
  assert.equal(page.calls.at(-1).action, 'login-qr-create')
  assert.equal(page.panel().qr.imageUrl, imageUrl)
  const image = elements(page.render(), node => node.type === 'img')[0]
  assert.ok(image, 'the QR image element is rendered')
  assert.equal(image.props.src, imageUrl)
  // Nobody has scanned yet, so the prompt must stay the scan prompt (regression: it jumped to "scanned").
  assert.match(text(page.render()), /用微信扫描二维码/)
  assert.doesNotMatch(text(page.render()), /已扫码/)
  page.stop()
})

test('a pending QR poll keeps the scan prompt instead of claiming the code was scanned', async () => {
  const imageUrl = 'https://mp.weixin.qq.com/cgi-bin/showqrcode?ticket=FIXTURE'
  const page = mount('zh', {
    snapshot: loggedOut(),
    call: async input => ({ ok: true, value: input.action === 'login-qr-create'
      ? { ok: true, snapshot: loggedOut(), qr: { fd: 'abcdefgh', imageUrl, expiresInMs: 60000 } }
      : input.action === 'login-qr-poll' ? { ok: true, snapshot: loggedOut(), qrStatus: { status: 'pending' } }
        : { ok: true, snapshot: loggedOut() } }),
  })
  let tree = await page.start()
  button(tree, '微信扫码').props.onClick()
  tree = page.render()
  button(tree, '获取登录二维码').props.onClick()
  await flush()
  assert.equal(page.panel().qrStatus ?? null, null, 'no status until the first poll answers')
  const text0 = text(page.render())
  assert.match(text0, /用微信扫描二维码/)
  assert.doesNotMatch(text0, /已扫码/)
  page.stop()
})

// The QR poll itself reports `pending` before any scan; that must keep the scan prompt, not claim a scan.
test('a pending QR status renders the scan prompt, not the scanned prompt', () => {
  const page = mount('zh', { snapshot: loggedOut() })
  page.enterWechatQr({ fd: 'abcdefgh', imageUrl: 'https://mp.weixin.qq.com/cgi-bin/showqrcode?ticket=F' }, { status: 'pending' })
  const tree = page.render()
  assert.match(text(tree), /用微信扫描二维码/)
  assert.doesNotMatch(text(tree), /已扫码/)
  page.stop()
})

// Regression: the same missing return left the captcha widget un-initialised for the phone tab.
// AStudio 3.7.1 binds GeeTest v3: `initGeetest(config, callback)` returns undefined, and the answer is read
// back with `getValidate()` on success rather than handed to the onSuccess handler.
// One click now runs slider → send → cooldown, so the triplet is consumed by the send rather than parked.
test('one click runs the slider, sends the code and enters the resend cooldown', async () => {
  const page = mount('zh', {
    snapshot: loggedOut(),
    geetest: (config, callback) => {
      assert.equal(config.gt, 'fixture-gt')
      assert.equal(config.challenge, 'fixture-challenge')
      assert.equal(config.offline, false)
      const instance = {
        // v3 calls onReady once the widget is ready, then the caller drives verify().
        onReady(handler) { this.ready = handler; handler() },
        onSuccess(handler) { this.success = handler },
        onError() {},
        verify() { this.success?.() },
        getValidate() { return { geetest_challenge: 'OUT', geetest_validate: 'PASS', geetest_seccode: '1700000000' } },
      }
      callback(instance)
      return undefined
    },
    call: async input => ({ ok: true, value: input.action === 'login-captcha'
      ? { ok: true, snapshot: loggedOut(), captcha: { gt: 'fixture-gt', challenge: 'fixture-challenge', success: true, newCaptcha: true } }
      : { ok: true, snapshot: loggedOut() } }),
  })
  let tree = await page.start()
  input(tree, '-login-mobile').props.onChange({ target: { value: '13800000000' } })
  tree = page.render()
  button(tree, '获取验证码').props.onClick()
  // captcha → widget callback → send, each awaiting the previous.
  for (let tick = 0; tick < 8; tick += 1) await flush()
  assert.equal(page.calls.at(-1).action, 'login-sms-send')
  assert.deepEqual(JSON.parse(JSON.stringify(page.calls.at(-1).captcha)), { geetestChallenge: 'OUT', geetestValidate: 'PASS', geetestSeccode: '1700000000' })
  assert.equal(page.calls.at(-1).mobile, '13800000000')
  assert.ok(page.panel().cooldownUntil > Date.now(), 'the resend cooldown started')
  assert.match(text(page.render()), /秒后可重新获取/)
  // During the cooldown the button says "获取验证码" only when idle; it becomes the resend label and stays disabled.
  const resend = button(page.render(), '重新获取')
  assert.ok(resend, 'the button switched to the resend label')
  assert.equal(resend.props.disabled, true)
  page.stop()
})

// The password tab must send the brand-new triplet, not one already spent by a previous step.
test('password login supplies the slider triplet and never keeps the password', async () => {
  const page = mount('zh', {
    snapshot: loggedOut(),
    geetest: (config, callback) => {
      callback({
        onReady(handler) { this.ready = handler; handler() },
        onSuccess(handler) { this.success = handler },
        onError() {},
        verify() { this.success?.() },
        getValidate() { return { geetest_challenge: 'PC', geetest_validate: 'PV', geetest_seccode: 'PS' } },
      })
      return undefined
    },
    call: async input => ({ ok: true, value: input.action === 'login-captcha'
      ? { ok: true, snapshot: loggedOut(), captcha: { gt: 'fixture-gt', challenge: 'fixture-challenge', success: true, newCaptcha: true } }
      : { ok: true, snapshot: loggedOut() } }),
  })
  let tree = await page.start()
  button(tree, '账号密码').props.onClick()
  tree = page.render()
  input(tree, '-login-account').props.onChange({ target: { value: 'someone@example.com' } })
  tree = page.render()
  input(tree, '-login-password').props.onChange({ target: { value: 'secret123' } })
  tree = page.render()
  assert.equal(button(tree, '密码登录').props.disabled, false)
  button(tree, '密码登录').props.onClick()
  for (let tick = 0; tick < 8; tick += 1) await flush()
  const call = page.calls.at(-1)
  assert.equal(call.action, 'login-password')
  assert.equal(call.accountName, 'someone@example.com')
  assert.equal(call.accountPwd, 'secret123')
  assert.deepEqual(JSON.parse(JSON.stringify(call.captcha)), { geetestChallenge: 'PC', geetestValidate: 'PV', geetestSeccode: 'PS' })
  assert.equal(page.panel().accountPwd, '', 'the password is cleared after the attempt')
  assert.doesNotMatch(JSON.stringify(page.state()), /secret123/)
  page.stop()
})

// Password login requires a 6–20 character password, mirroring AStudio's own validator.
test('the password submit stays disabled outside the 6–20 character window', async () => {
  const page = mount('zh', { snapshot: loggedOut() })
  let tree = await page.start()
  button(tree, '账号密码').props.onClick()
  tree = page.render()
  input(tree, '-login-account').props.onChange({ target: { value: 'someone' } })
  tree = page.render()
  input(tree, '-login-password').props.onChange({ target: { value: '12345' } })
  assert.equal(button(page.render(), '密码登录').props.disabled, true)
  // The DOM maxLength truncates at 20; the handler must not let a longer value through in tests either.
  input(page.render(), '-login-password').props.onChange({ target: { value: '012345678901234567890' } })
  assert.equal(input(page.render(), '-login-password').props.value, '01234567890123456789')
  assert.equal(button(page.render(), '密码登录').props.disabled, false)
  input(page.render(), '-login-password').props.onChange({ target: { value: '123456' } })
  assert.equal(button(page.render(), '密码登录').props.disabled, false)
  page.stop()
})

test('locale files and embedded dictionaries agree, including placeholders', async () => {
  const page = mount()
  const [en, zh] = await Promise.all(['en', 'zh'].map(language => readFile(new URL(`../locale/${language}.json`, import.meta.url), 'utf8').then(JSON.parse)))
  assert.ok(en.meta.title && zh.meta.title)
  assert.deepEqual(Object.keys(en.ui).sort(), Object.keys(zh.ui).sort())
  for (const [language, value] of [['en', en], ['zh', zh]]) assert.deepEqual(JSON.parse(JSON.stringify(page.dictionaries[language])), value.ui)
  const placeholders = value => [...value.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort()
  for (const key of Object.keys(en.ui)) assert.deepEqual(placeholders(en.ui[key]), placeholders(zh.ui[key]), key)
  page.stop()
})
