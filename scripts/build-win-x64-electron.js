const { existsSync, mkdirSync, rmSync } = require('node:fs')
const path = require('node:path')

const { scripts } = require('../package.json')

const dotenvFiles = ['.env', '.env.local', '.env.production', '.env.production.local']
const appInputs = ['packages', 'resources', 'src/shared', 'native', 'public', 'build', 'tests', 'migrations', 'config']
const targets = [
  { name: 'main', inputs: [...appInputs, 'src/main'], global: true },
  { name: 'preload', inputs: [...appInputs, 'src/preload'], global: true },
  { name: 'renderer', inputs: [...appInputs, 'src/renderer'], global: true },
  { name: 'utility-process', inputs: [...appInputs, 'src/main'] },
  { name: 'pi-acp', inputs: ['packages/agent-runtime-pi-acp', 'public'] }
]

function compileElectron(run, env, cache) {
  if (
    !cache ||
    scripts['build:utility-process'] !==
      'electron-vite build --config electron.vite.entries.config.ts && pnpm build:pi-acp' ||
    scripts['build:pi-acp'] !== 'electron-vite build --config electron.vite.pi.config.ts' ||
    dotenvFiles.some((file) => existsSync(file)) ||
    env.SENTRY_SOURCE_MAP_UPLOAD === 'true' ||
    Object.keys(env).some((name) => name.startsWith('VISUALIZER_') && env[name])
  ) {
    run('Electron compilation', 'dotenv', ['-v', 'CHERRY_EDITION=global', '--', 'electron-vite', 'build'], env)
    run('Utility process compilation', 'dotenv', ['pnpm', 'run', 'build:utility-process'], env)
    return
  }

  for (const { name, inputs, global } of targets) {
    const output = `out/${name}`
    const undeclaredInputs = path.resolve('out', `.windows-x64-${name}-undeclared-inputs`)
    const build = () => {
      mkdirSync(path.dirname(undeclaredInputs), { recursive: true })
      rmSync(undeclaredInputs, { force: true })
      run(
        `Electron ${name} compilation`,
        'electron-vite',
        ['build', '--config', 'scripts/build-win-x64.vite.config.ts', '--ignoreConfigWarning'],
        {
          ...env,
          ...(global ? { CHERRY_EDITION: 'global' } : {}),
          CHERRY_WINDOWS_VITE_TARGET: name,
          CHERRY_WINDOWS_VITE_INPUT_GROUPS: JSON.stringify(inputs),
          CHERRY_WINDOWS_VITE_UNDECLARED_INPUTS: undeclaredInputs
        }
      )
      if (!existsSync(undeclaredInputs)) return true

      rmSync(undeclaredInputs, { force: true })
      console.log(`[build:win:x64:test] Electron ${name} cache bypassed for undeclared inputs`)
      return false
    }
    cache.run(`electron-${name}`, inputs, [output], build)
  }
}

module.exports = { compileElectron }
