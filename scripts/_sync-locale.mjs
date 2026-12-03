import fs from 'node:fs'
import vm from 'node:vm'
const source = fs.readFileSync('lib/client.js', 'utf8')
let descriptor
vm.runInNewContext(source, { window: { __ModuleLoader__: { load(value) { descriptor = value } } }, AbortController })
let dictionaries
descriptor.factory(() => ({})).apply({
  effect(callback) { callback() },
  locale: { register(ns, value) { dictionaries = value }, bind() { return () => {} } },
  slots: { inject() { return () => {} } },
  remote: { $on() { return () => {} } },
  on() { return () => {} },
})
for (const locale of ['zh', 'en']) {
  const file = `locale/${locale}.json`
  const value = JSON.parse(fs.readFileSync(file, 'utf8'))
  value.ui = dictionaries[locale]
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n')
}
console.log('locale keys:', Object.keys(dictionaries.zh).length, Object.keys(dictionaries.en).length)
