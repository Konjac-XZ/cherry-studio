import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const require = createRequire(import.meta.url)
const { createBuildCache } = require('../build-win-x64-cache.js')
const { hasCustomNativeEnvironment } = require('../packaging/windows-test-native-cache.js')
let repo: string
let cache: string
let sandbox: string

function put(file: string, value: string) {
  writeFileSync(join(repo, file), value)
}

function git(...args: string[]) {
  execFileSync('git', args, { cwd: repo, stdio: 'ignore' })
}

function commit() {
  git('add', '.')
  git(
    '-c',
    'user.name=Build Test',
    '-c',
    'user.email=build@example.invalid',
    'commit',
    '--no-gpg-sign',
    '-m',
    'fixture'
  )
}

function run(action: () => void | false) {
  createBuildCache(cache, repo).run('electron-main', ['src/main', 'src/shared'], ['out/main'], action)
}

beforeEach(() => {
  sandbox = mkdtempSync(join(tmpdir(), 'cherry-build-cache-'))
  repo = join(sandbox, 'repo')
  cache = join(sandbox, 'cache')
  mkdirSync(repo)
  git('init', '--template=')
  for (const directory of ['src/main', 'src/shared', 'src/renderer', 'out/main'])
    mkdirSync(join(repo, directory), { recursive: true })
  put('.gitignore', '/out/\n/src/local.ts\n/mcp_server/\n')
  put('src/main/main.ts', 'export const main = 1')
  put('src/shared/shared.ts', 'export const shared = 1')
  put('src/renderer/view.ts', 'export const view = 1')
  commit()
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(sandbox, { recursive: true })
})

describe('Windows build component cache', () => {
  const compile = () => vi.fn(() => put('out/main/main.js', 'compiled'))

  it('reuses verified main output after changing a renderer file', () => {
    const build = compile()
    run(build)
    put('src/renderer/view.ts', 'export const view = 42')
    commit()
    run(build)
    expect(build).toHaveBeenCalledTimes(1)

    put('src/shared/shared.ts', 'export const shared = 2')
    commit()
    run(build)
    expect(build).toHaveBeenCalledTimes(2)
  })

  it('repairs changed or missing output and ignores unverifiable runs', () => {
    const build = compile()
    run(build)
    put('out/main/main.js', 'stale')
    run(build)
    run(build)
    rmSync(join(repo, 'out/main/main.js'))
    run(() => {
      put('out/main/main.js', 'untracked input')
      return false
    })
    run(build)
    expect(build).toHaveBeenCalledTimes(3)
  })

  it('bypasses caches in a checkout with ignored source input', () => {
    const build = compile()
    run(build)
    put('src/local.ts', 'export const local = 1')
    run(build)
    expect(build).toHaveBeenCalledTimes(2)
  })

  it('bypasses caches when an ignored directory can be included in the installer', () => {
    const build = compile()
    run(build)
    mkdirSync(join(repo, 'mcp_server'))
    put('mcp_server/local.js', 'local output')
    run(build)
    expect(build).toHaveBeenCalledTimes(2)
  })

  it('ignores SSH connection metadata but invalidates on build environment changes', () => {
    const build = compile()
    vi.stubEnv('SSH_CONNECTION', 'session-a')
    run(build)
    vi.stubEnv('SSH_CONNECTION', 'session-b')
    run(build)
    expect(build).toHaveBeenCalledTimes(1)

    vi.stubEnv('MAIN_VITE_BUILD_FIXTURE', 'different')
    run(build)
    expect(build).toHaveBeenCalledTimes(2)
  })

  it('reuses workspace and main outputs on renderer file additions', () => {
    const workspace = vi.fn(() => put('out/main/workspace.js', 'checked'))
    const electron = vi.fn(() => put('out/main/main.js', 'compiled'))
    const build = () => {
      const session = createBuildCache(cache, repo)
      session.run('workspace', ['packages'], ['out/main/workspace.js'], workspace)
      session.run('bundle', ['src/main'], ['out/main/main.js'], electron)
    }

    build()
    put('src/renderer/new.ts', 'export const added = 1')
    commit()
    build()
    expect(workspace).toHaveBeenCalledTimes(1)
    expect(electron).toHaveBeenCalledTimes(1)
  })

  it('rebuilds a changed workspace and its consumers in one batch', () => {
    const stages = [
      { name: 'a', groups: ['packages/a'], outputs: ['out/main/a.js'] },
      { name: 'b', groups: ['packages/b', 'packages/a'], outputs: ['out/main/b.js'] },
      { name: 'c', groups: ['packages/c'], outputs: ['out/main/c.js'] }
    ]
    for (const { name } of stages) {
      mkdirSync(join(repo, 'packages', name), { recursive: true })
      put(`packages/${name}/index.ts`, 'initial')
    }
    commit()
    const build = vi.fn((names: string[]) => {
      for (const name of names) put(`out/main/${name}.js`, 'compiled')
    })
    createBuildCache(cache, repo).runBatch(stages, build)
    expect(build).toHaveBeenLastCalledWith(['a', 'b', 'c'])

    put('packages/a/index.ts', 'updated')
    commit()
    createBuildCache(cache, repo).runBatch(stages, build)
    expect(build).toHaveBeenLastCalledWith(['a', 'b'])
    createBuildCache(cache, repo).runBatch(stages, build)
    expect(build).toHaveBeenCalledTimes(2)
  })
})

it('bypasses the Windows native cache when GYP parameters are overridden', () => {
  expect(hasCustomNativeEnvironment({ GYP_DEFINES: 'sqlite_enable_fts5=0' })).toBe(true)
  expect(hasCustomNativeEnvironment({ gyp_msvs_version: '2022' })).toBe(true)
  expect(hasCustomNativeEnvironment({ GYP_DEFINES: '', NODE_ENV: 'production' })).toBe(false)
})
