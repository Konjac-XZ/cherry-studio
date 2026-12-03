const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')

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
      database.close()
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

run('Workspace preparation', 'dotenv', ['pnpm', 'run', 'postinstall'], {
  ...env,
  VALIDATION_SKIP_WORKSPACE_BUILD: 'false'
})
run('Type checks', 'dotenv', ['pnpm', 'run', 'typecheck'], {
  ...env,
  VALIDATION_WORKSPACE_PREPARED: 'true'
})
run('Electron compilation', 'dotenv', ['-v', 'CHERRY_EDITION=global', '--', 'electron-vite', 'build'], env)
run('Utility process compilation', 'dotenv', ['pnpm', 'run', 'build:utility-process'], env)
run('Native rebuild', 'pnpm', ['run', 'rebuild:electron'], env)
verifyWorkspaceBetterSqlite3(env)
run(
  'NSIS packaging',
  'electron-builder',
  [
    '--win',
    'nsis',
    '--x64',
    '--config.compression=store',
    '--config.nsis.differentialPackage=false',
    '--publish',
    'never'
  ],
  env
)
verifyPackagedBetterSqlite3(env)
