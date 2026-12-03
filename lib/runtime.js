import { createRequire } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const roots = [createRequire(import.meta.url)]
const electronInstallDir = process.resourcesPath
  ? path.join(process.resourcesPath, 'app', 'dsh')
  : undefined
for (const directory of [process.env.DSH_PROFILE_DIR, process.env.DSH_INSTALL_DIR, electronInstallDir]) {
  if (!directory) continue
  try { roots.push(createRequire(path.join(directory, 'package.json'))) } catch { /* optional runtime anchor */ }
}
function resolveRuntime(name) {
  for (const requireFrom of roots) {
    try { return requireFrom.resolve(name) } catch (error) {
      if (error?.code !== 'MODULE_NOT_FOUND' && error?.code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') throw error
    }
  }
  throw new Error(`dsh-connect-astudio: ${name} is missing from the running DSH profile`)
}
export const Schema = roots[0](resolveRuntime('@deepseek-ai/schemastery'))
export async function importRuntime(name) {
  return import(pathToFileURL(resolveRuntime(name)).href)
}
export const { defineTool } = await importRuntime('@deepseek-ai/dsh-tools')
