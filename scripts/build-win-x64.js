const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const { createBuildCache } = require('./build-win-x64-cache')
const { compileElectron } = require('./build-win-x64-electron')
const { prepareWorkspace, checkTypes } = require('./build-win-x64-workspace')
const { createWindowsTestNativeCache } = require('./packaging/windows-test-native-cache')

function run(stage, command, args, env, shell = process.platform === 'win32') {
  const started = performance.now()
  console.log(`[build:win:x64:test] ${stage} started`)
  const result = spawnSync(command, args, {
    env,
    shell,
    stdio: 'inherit'
  })

  const status = result.status ?? 1
  console.log(
    `[build:win:x64:test] ${stage} finished in ${((performance.now() - started) / 1000).toFixed(1)}s (exit ${status})`
  )
  if (result.error) console.error(result.error)
  if (status !== 0) process.exit(status)
}

function verifyWorkspaceBetterSqlite3(env) {
  const electronExecutable = require('electron')
  const betterSqlite3Entry = require.resolve('better-sqlite3')
  const script = `
    try {
      const Database = require(${JSON.stringify(betterSqlite3Entry)})
      const database = new Database(':memory:')
      try {
        if (database.prepare('SELECT 42 AS value').get().value !== 42) {
          throw new Error('Workspace SQLite returned an unexpected query result')
        }
      } finally {
        database.close()
      }
      console.log('[build:win:x64:test] better-sqlite3 Electron ABI verification passed')
    } catch (error) {
      console.error(error)
      process.exit(1)
    }
  `

  run('Workspace SQLite ABI', electronExecutable, ['-e', script], { ...env, ELECTRON_RUN_AS_NODE: '1' }, false)
}

function verifyPackagedBetterSqlite3(env) {
  const unpackedDir = path.resolve(__dirname, '..', 'dist', 'win-unpacked')
  const packagedExecutable = path.join(unpackedDir, 'Cherry Studio.exe')
  const archivePath = path.join(unpackedDir, 'resources', 'app.asar')

  if (!fs.existsSync(packagedExecutable) || !fs.existsSync(archivePath)) {
    throw new Error(`Cannot verify packaged better-sqlite3: ${packagedExecutable} or ${archivePath} is missing`)
  }

  const script = `
    try {
      const path = require('node:path')
      const archivePath = ${JSON.stringify(archivePath)}
      const requireFromApp = require('node:module').createRequire(path.join(archivePath, 'package.json'))
      const entry = requireFromApp.resolve('better-sqlite3')
      if (!entry.startsWith(archivePath + path.sep)) {
        throw new Error('better-sqlite3 resolved outside the packaged app: ' + entry)
      }
      const Database = requireFromApp('better-sqlite3')
      const database = new Database(':memory:')
      try {
        if (database.prepare('SELECT 42 AS value').get().value !== 42) {
          throw new Error('Packaged SQLite returned an unexpected query result')
        }
      } finally {
        database.close()
      }
      console.log('[build:win:x64:test] Packaged better-sqlite3 ABI verification passed')
    } catch (error) {
      console.error(error)
      process.exit(1)
    }
  `

  run('Packaged SQLite ABI', packagedExecutable, ['-e', script], { ...env, ELECTRON_RUN_AS_NODE: '1' }, false)
}

const localBin = path.resolve(__dirname, '..', 'node_modules', '.bin')
const env = {
  ...process.env,
  PATH: `${localBin}${path.delimiter}${process.env.PATH || ''}`,
  CSC_IDENTITY_AUTO_DISCOVERY: 'false',
  CSC_LINK: '',
  CSC_KEY_PASSWORD: '',
  CSC_NAME: '',
  WIN_CSC_LINK: '',
  WIN_CSC_KEY_PASSWORD: '',
  WIN_CSC_NAME: '',
  WIN_SIGN: '',
  CHERRY_CERT_PATH: '',
  CHERRY_CERT_KEY: '',
  CHERRY_CERT_CSP: '',
  CHERRY_WINDOWS_TEST_BUILD: '1'
}

if (process.argv[2] === '--workspace') {
  const cache = createBuildCache(env.CHERRY_WINDOWS_BUILD_CACHE)
  prepareWorkspace(run, env, cache)
  checkTypes(run, env, cache)
  process.exit(0)
}

run('Workspace and type checks', 'dotenv', ['--', 'node', 'scripts/build-win-x64.js', '--workspace'], env)
const cache = createBuildCache(env.CHERRY_WINDOWS_BUILD_CACHE)
compileElectron(run, env, cache.enabled ? cache : null)
if (!fs.existsSync(require('electron'))) run('Electron runtime installation', 'install-electron', [], env)
const { version } = require('../package.json')
const installer = `dist/Cherry-Studio-${version}-win-x64-setup.exe`
function verifySqlite() {
  verifyWorkspaceBetterSqlite3(env)
  verifyPackagedBetterSqlite3(env)
}

function packageInstaller() {
  const started = Date.now()
  run(
    'NSIS packaging',
    'electron-builder',
    [
      '--win',
      'nsis',
      '--x64',
      '--config.compression=store',
      '--config.nsis.differentialPackage=false',
      '--config.npmRebuild=false',
      '--publish',
      'never'
    ],
    env
  )
  if (fs.statSync(installer).mtimeMs < started)
    throw new Error(`Packaging did not produce a fresh installer: ${installer}`)
  verifySqlite()
}

const nativeCache = cache.enabled && createWindowsTestNativeCache()
if (nativeCache) {
  const hit = cache.run('installer', ['.'], [installer, 'dist/latest.yml', 'dist/win-unpacked'], packageInstaller, {
    key: [env.ELECTRON_BUILDER_COMPRESSION_LEVEL, nativeCache.toolchain],
    inputs: [
      'node_modules/.modules.yaml',
      ...['main', 'preload', 'renderer', 'utility-process', 'pi-acp'].map((target) => `out/${target}`)
    ]
  })
  if (hit) verifySqlite()
} else packageInstaller()
