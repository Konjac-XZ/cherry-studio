const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')

function run(command, args, env) {
  const result = spawnSync(command, args, {
    env,
    shell: process.platform === 'win32',
    stdio: 'inherit'
  })

  if (result.status !== 0) {
    process.exit(result.status || 1)
  }
}

function runNative(command, args, env) {
  const result = spawnSync(command, args, {
    env,
    shell: false,
    stdio: 'inherit'
  })

  if (result.status !== 0) {
    process.exit(result.status || 1)
  }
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

  runNative(electronExecutable, ['-e', script], { ...env, ELECTRON_RUN_AS_NODE: '1' })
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

  runNative(packagedExecutable, ['-e', script], { ...env, ELECTRON_RUN_AS_NODE: '1' })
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

run('dotenv', ['pnpm', 'run', 'build'], env)
run('pnpm', ['run', 'rebuild:electron'], env)
verifyWorkspaceBetterSqlite3(env)
run('electron-builder', ['--win', 'nsis', '--x64', '--config.compression=store'], env)
verifyPackagedBetterSqlite3(env)
