import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'

const resourcesPath = path.resolve(process.env.DSH_INSTALL_DIR, '..', '..')

test('Electron resources provide a runtime anchor when shell profile variables are absent', async () => {
  const previousProfile = process.env.DSH_PROFILE_DIR
  const previousInstall = process.env.DSH_INSTALL_DIR
  const previousResourcesPath = Object.getOwnPropertyDescriptor(process, 'resourcesPath')

  try {
    delete process.env.DSH_PROFILE_DIR
    delete process.env.DSH_INSTALL_DIR
    Object.defineProperty(process, 'resourcesPath', {
      configurable: true,
      value: resourcesPath,
    })

    const runtime = await import(`../lib/runtime.js?resources-path-test=${Date.now()}`)
    assert.equal(typeof runtime.Schema.object, 'function')
    assert.equal(typeof runtime.defineTool, 'function')
  } finally {
    if (previousProfile === undefined) delete process.env.DSH_PROFILE_DIR
    else process.env.DSH_PROFILE_DIR = previousProfile
    if (previousInstall === undefined) delete process.env.DSH_INSTALL_DIR
    else process.env.DSH_INSTALL_DIR = previousInstall
    if (previousResourcesPath === undefined) delete process.resourcesPath
    else Object.defineProperty(process, 'resourcesPath', previousResourcesPath)
  }
})
