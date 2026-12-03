/**
 * Contract gate: this plugin against the dsh-model-provider-plugin rules.
 *
 * Static, offline, and fast enough to run on every change. It encodes the rules that fail *quietly* in
 * production — a missing attribution header, a route that leaks into `files`, a peer range that rejects
 * prerelease harness builds, a chunk type the host does not recognise — so a regression shows up here
 * instead of as a mystery in a live session.
 *
 *   npm run check:contract
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const read = name => fs.readFileSync(path.join(root, name), 'utf8')
const pkg = JSON.parse(read('package.json'))
const host = read('lib/host.js')
const adapter = read('lib/adapter.js')
const network = read('lib/network.js')
const catalog = read('lib/catalog.js')
const protocol = read('lib/protocol.js')
const responses = read('lib/responses.js')
const runtime = read('lib/runtime.js')
const client = read('lib/client.js')
const patch = read('cordis.patch.yml')
const readme = read('README.md')

const rows = []
const check = (name, ok, evidence) => rows.push({ name, ok: Boolean(ok), evidence })

// ── attribution: every outbound request carries the harness identity ──────────────────────────
check('attribution: official builder is resolved from the running harness', /attributionHeaders \} = await importRuntime\('@deepseek-ai\/dsh-llm'\)/.test(runtime))
check('attribution: apply() injects it into the wire layer', /setAttributionHeaders\(attributionHeaders\)/.test(host))
check('attribution: the wire layer merges it into every request', /headers: \{ \.\.\.attributionSnapshot\(\), \.\.\.headers/.test(network))
check('attribution: a broken builder cannot break a request', /catch \{ return \{\} \}/.test(network))

// ── adapter surface ──────────────────────────────────────────────────────────────────────────
check('adapter: providerInfo keeps the id it was given', /providerInfo\(provider\) \{ return \{ id: provider, name: 'AStudio' \} \}/.test(adapter))
check('adapter: prepareCall snapshots metadata for dispatch', /return \{ model: info, stream: options => this\.stream\(options, metadata\) \}/.test(adapter))
check('adapter: retry policy defers to the host default', /providerRetryPolicy\(\) \{ return undefined \}/.test(adapter))

// ── chunks: only the seven the host knows ────────────────────────────────────────────────────
const kinds = new Set([...responses.matchAll(/type: '([a-z-]+)'/g)].map(m => m[1]))
// `function` is the wire type of a tool definition in the request body; `tool-call` / `text` / `reasoning`
// are block types. None of those are chunk types, so they are tolerated rather than counted.
const allowed = new Set(['block-start', 'text-delta', 'reasoning-delta', 'tool-call-delta', 'block-end', 'usage', 'finish'])
const tolerated = new Set(['function', 'tool-call', 'text', 'reasoning'])
const extra = [...kinds].filter(k => !allowed.has(k) && !tolerated.has(k))
check('chunk: only the seven contract types are emitted', extra.length === 0, extra.length ? extra.join(',') : 'seven only')
check('chunk: replayState is handed to the next turn', /replayState: \{ response: \{ output: replayOutput \} \}/.test(responses))

// ── ids: one string, three places ────────────────────────────────────────────────────────────
check('id: client NS equals the package name', new RegExp(`const NS = '${pkg.name}'`).test(client))
check('id: settingsNs reuses name', /settingsNs: name/.test(host))
check('id: the patch row names the package', new RegExp(`name: '?${pkg.name}'?`).test(patch))

// ── registration: one transaction, ordered, rollback on failure ──────────────────────────────
check('registration: the three calls share one try', /const handles = \[\]\s*\n\s*try \{[\s\S]*?registerAdapter[\s\S]*?registerConfigurableProviders[\s\S]*?registerModelDiscovery[\s\S]*?\} catch/.test(host))
check('registration: acquired handles are released on failure', /for \(const handle of handles\.reverse\(\)\)/.test(host))
check('apply: never awaits a network call', /void connector\.refresh\(\)/.test(host))

// ── failures: facts survive the adapter boundary ─────────────────────────────────────────────
check('error: failure snapshot and code come from one value', /this\.code = code/.test(protocol) && /this\.failure = Object\.freeze\(\{ \.\.\.details, message, code \}\)/.test(protocol))
check('error: retry-after and request id become facts', /providerRetryAfterMs = delay/.test(protocol) && /facts\.requestId = requestId/.test(protocol))
check('error: every message is redacted', /export function redact/.test(protocol) && /redact\(/.test(protocol))

// ── credentials ──────────────────────────────────────────────────────────────────────────────
check('credential: request secrets are declared for redaction', /secrets: \[credential\.token\]/.test(adapter))
check('credential: no credential literal in the patch', !/sk-[A-Za-z0-9]{16,}|eyJ[A-Za-z0-9_-]{20,}/.test(patch))

// ── packaging ────────────────────────────────────────────────────────────────────────────────
check('packaging: bundle.patch is declared and shipped', pkg.dsh?.bundle?.patch === './cordis.patch.yml' && pkg.files.includes('cordis.patch.yml'))
check('packaging: files excludes test and dev-script trees', !pkg.files.includes('tests') && !pkg.files.includes('test') && !pkg.files.includes('scripts'), pkg.files.join(','))
check('packaging: icon is declared, exported and over 1 KB', pkg.icon === './icon.svg' && pkg.exports['./icon'] === './icon.svg' && fs.statSync(path.join(root, 'icon.svg')).size > 1000)
check('packaging: peers are official domains and optional', Object.keys(pkg.peerDependencies ?? {}).every(n => /^@deepseek-ai\//.test(n) && pkg.peerDependenciesMeta?.[n]?.optional === true), Object.keys(pkg.peerDependencies ?? {}).join(','))
check('packaging: peer ranges admit prerelease builds', Object.values(pkg.peerDependencies ?? {}).every(range => /-rc\.|-0|\*/.test(range)))
check('packaging: engines.dsh declares the compatible line', typeof pkg.engines?.dsh === 'string')
check('packaging: the client entry and platform are declared', Boolean(pkg.exports['./client']) && pkg.dsh?.client?.platform === 'web')
check('packaging: no dependencies copy of the harness', pkg.dependencies === undefined)

for (const language of ['zh', 'en']) {
  const locale = JSON.parse(read(`locale/${language}.json`))
  check(`locale: ${language} carries title, description and a short detail`, Boolean(locale.meta.title && locale.meta.description && locale.meta.detail) && locale.meta.detail.length < 400)
}
const [zh, en] = ['zh', 'en'].map(language => JSON.parse(read(`locale/${language}.json`)))
check('locale: both dictionaries expose the same keys', JSON.stringify(Object.keys(zh.ui).sort()) === JSON.stringify(Object.keys(en.ui).sort()))

// ── model metadata ──────────────────────────────────────────────────────────────────────────
check('metadata: the default output cap cannot eat the compaction headroom', /Math\.min\(model\.maxTokens, DEFAULT_OUTPUT_CAP\)/.test(catalog) && /DEFAULT_OUTPUT_CAP = 32768/.test(catalog))
check('metadata: unknown input modalities are dropped, not passed through', /filter\(v => v === 'text' \|\| v === 'image'\)/.test(catalog))

// ── client shape ────────────────────────────────────────────────────────────────────────────
check('client: module-loader wrapper, no ESM syntax', /^window\.__ModuleLoader__\.load/.test(client) && !/^\s*(?:import |export )/m.test(client))

// ── docs ────────────────────────────────────────────────────────────────────────────────────
check('readme: installs by package name at the current version', new RegExp(`add ${pkg.name}@${pkg.version}`).test(readme))
check('readme: states how host and client changes take effect', /Ctrl\+Shift\+R/.test(readme) && /整体退出客户端/.test(readme))

for (const row of rows) console.log(`${row.ok ? 'ok  ' : 'FAIL'} ${row.name}${row.evidence ? `  [${row.evidence}]` : ''}`)
const failed = rows.filter(row => !row.ok)
console.log(`\n${rows.length - failed.length}/${rows.length} satisfied`)
process.exit(failed.length ? 1 : 0)
