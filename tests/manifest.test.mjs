/**
 * The packaging contract as a test rather than a checklist.
 *
 * These are the manifest rules a storefront and a reviewer both read: what the tarball may contain, that the
 * icon is real, that the peer declarations point at the harness instead of shipping a second copy of it, and
 * that the patch line and the client module agree on one id. Every one of them fails quietly in production,
 * which is why they are asserted here.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const read = name => fs.readFile(path.join(root, name), 'utf8')
const pkg = JSON.parse(await read('package.json'))

test('the bundle patch is declared and shipped', () => {
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml')
  assert.ok(pkg.files.includes('cordis.patch.yml'), 'the patch must be inside files')
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.dsh?.client?.platform, 'web')
  assert.ok(pkg.exports['./client'], 'the client entry must be exported')
})

test('files carries only what runs, never the test or dev-script trees', async () => {
  for (const entry of ['lib', 'locale', 'icon.svg', 'README.md', 'LICENSE']) assert.ok(pkg.files.includes(entry), `${entry} ships`)
  for (const excluded of ['tests', 'test', 'scripts', 'docs', 'dev-log']) assert.ok(!pkg.files.includes(excluded), `${excluded} stays out of the package`)
  for (const entry of pkg.files) assert.ok(await fs.stat(path.join(root, entry)), `${entry} exists`)
})

test('the icon is a real file, exported and over the size floor', async () => {
  assert.equal(pkg.icon, './icon.svg')
  assert.equal(pkg.exports['./icon'], './icon.svg')
  assert.ok(pkg.files.includes('icon.svg'))
  assert.ok((await fs.stat(path.join(root, 'icon.svg'))).size > 1000, 'a near-empty icon renders as a blank card')
})

test('harness packages are optional peers, not dependencies', () => {
  assert.equal(pkg.dependencies, undefined, 'a dependency copy gives two LlmAdapter classes and breaks instanceof')
  const peers = Object.keys(pkg.peerDependencies ?? {})
  assert.ok(peers.length > 0)
  for (const name of peers) {
    assert.match(name, /^@deepseek-ai\//, `${name} is an official domain`)
    assert.equal(pkg.peerDependenciesMeta?.[name]?.optional, true, `${name} must be optional so a profile without it still installs`)
  }
  for (const range of Object.values(pkg.peerDependencies)) {
    // A peer range without an explicit prerelease branch silently excludes every prerelease harness build.
    assert.match(range, /-rc\.|-0|\*/, `${range} must admit prerelease harness versions`)
  }
  assert.ok(pkg.engines.dsh, 'engines.dsh declares the compatible harness range')
})

test('the patch line and the client module use the package name as the one id', async () => {
  const patch = await read('cordis.patch.yml')
  assert.match(patch, /- insert:/)
  assert.match(patch, new RegExp(`name: '?${pkg.name}'?`), 'the patch row names the package')
  assert.doesNotMatch(patch, /sk-[A-Za-z0-9]{16,}|eyJ[A-Za-z0-9_-]{20,}/, 'no credential literal in the patch')
  // The client registers with this id, the locale namespace is the same string, and settingsNs reuses it.
  assert.match(await read('lib/client.js'), new RegExp(`const NS = '${pkg.name}'`))
  assert.match(await read('lib/host.js'), /settingsNs: name/)
})

test('both locales carry the storefront meta and matching key sets', async () => {
  const [zh, en] = await Promise.all(['locale/zh.json', 'locale/en.json'].map(async name => JSON.parse(await read(name))))
  for (const [language, value] of [['zh', zh], ['en', en]]) {
    for (const key of ['title', 'description', 'detail']) assert.ok(value.meta[key], `${language}.meta.${key}`)
    assert.ok(value.meta.detail.length < 400, `${language} detail stays under 400 characters`)
  }
  assert.deepEqual(Object.keys(zh.ui).sort(), Object.keys(en.ui).sort())
})

test('the README installs by package name and states how changes take effect', async () => {
  const readme = await read('README.md')
  assert.match(readme, new RegExp(`dsh plugin[^\\n]*add ${pkg.name}@${pkg.version}`), 'the install line names the package and the current version')
  assert.match(readme, /不要填 GitHub 地址|not the GitHub URL/, 'README says to install by package name')
  assert.match(readme, /Ctrl\+Shift\+R/, 'README documents the hard reload for client changes')
})
