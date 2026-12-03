import { appendFileSync } from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'

import { defineConfig, type UserConfig } from 'electron-vite'
import type { Plugin } from 'vite'

function undeclaredInputGuard(groups: string[], report: string): Plugin {
  const root = resolve('.')
  return {
    name: 'cherry-windows-build-inputs',
    generateBundle() {
      for (const id of this.getModuleIds()) {
        const filename = id.split('?')[0]
        if (!isAbsolute(filename)) continue

        const input = relative(root, filename).split(sep).join('/')
        const outside = input.startsWith('../') || input === '..' || isAbsolute(input)
        const declared =
          !outside &&
          (!input.includes('/') ||
            input.startsWith('node_modules/') ||
            input.startsWith('scripts/') ||
            groups.some((group) => input === group || input.startsWith(`${group}/`)))
        if (!declared) appendFileSync(report, `${input}\n`)
      }
    }
  }
}

export default defineConfig(async (): Promise<UserConfig> => {
  const target = process.env.CHERRY_WINDOWS_VITE_TARGET
  const rawGroups = process.env.CHERRY_WINDOWS_VITE_INPUT_GROUPS
  const report = process.env.CHERRY_WINDOWS_VITE_UNDECLARED_INPUTS
  if (!rawGroups || !report) throw new Error('Missing Windows test build cache configuration')

  const groups: string[] = JSON.parse(rawGroups)
  const type = target === 'main' || target === 'preload' || target === 'renderer' ? target : 'main'
  let config: UserConfig
  if (target === 'utility-process') config = (await import('../electron.vite.entries.config')).default as UserConfig
  else if (target === 'pi-acp') config = (await import('../electron.vite.pi.config')).default
  else if (target === type) config = (await import('../electron.vite.config')).default
  else throw new Error(`Unknown Windows test build target ${target}`)

  const selected = config[type]
  if (!selected) throw new Error(`Missing Electron Vite configuration for ${target}`)

  const plugins = selected.plugins ?? []
  // The unsigned Windows installer excludes resources/binaries, including this addon.
  const skipExternalApp = target === 'main' && process.env.CHERRY_WINDOWS_TEST_BUILD === '1'

  return {
    [type]: {
      ...selected,
      plugins: [
        ...plugins.filter(
          (plugin) => !(skipExternalApp && plugin && 'name' in plugin && plugin.name === 'cherry-external-app')
        ),
        undeclaredInputGuard(groups, report)
      ],
      worker: {
        ...selected.worker,
        plugins: () => [...(selected.worker?.plugins?.() ?? []), undeclaredInputGuard(groups, report)]
      }
    }
  }
})
