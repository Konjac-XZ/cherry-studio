import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

import { expect, it, vi } from 'vitest'

import PreferencesGenerator from '../data-classify/scripts/generate-preferences.js'

it('generates a fork-only preference change without rewriting the upstream schema', () => {
  const root = mkdtempSync(join(tmpdir(), 'cherry-preferences-'))
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
  try {
    const generator = new PreferencesGenerator()
    const files = [
      'targetFile',
      'forkTargetFile',
      'classificationFile',
      'forkClassificationFile',
      'targetKeyDefinitionsFile',
      'forkTargetKeyDefinitionsFile'
    ] as const
    for (const key of files) {
      const source = generator[key]
      generator[key] = join(root, basename(source))
      copyFileSync(source, generator[key])
    }

    const upstream = readFileSync(generator.targetFile, 'utf8')
    const fork = readFileSync(generator.forkTargetFile, 'utf8')
    generator.generate()
    expect(readFileSync(generator.targetFile, 'utf8')).toBe(upstream)
    expect(readFileSync(generator.forkTargetFile, 'utf8')).toBe(fork)

    const definitions = JSON.parse(readFileSync(generator.forkTargetKeyDefinitionsFile, 'utf8'))
    const nextAssistant = definitions.definitions.find(
      (item: { targetKey: string }) => item.targetKey === 'shortcut.assistant.next'
    )
    nextAssistant.defaultValue.binding = ['CommandOrControl', 'F8']
    writeFileSync(generator.forkTargetKeyDefinitionsFile, JSON.stringify(definitions))
    generator.generate()

    expect(readFileSync(generator.targetFile, 'utf8')).toBe(upstream)
    const updatedFork = readFileSync(generator.forkTargetFile, 'utf8')
    expect(updatedFork).toContain("'shortcut.assistant.next': { binding: ['CommandOrControl', 'F8'], enabled: true }")
    generator.generate()
    expect(readFileSync(generator.forkTargetFile, 'utf8')).toBe(updatedFork)
  } finally {
    log.mockRestore()
    rmSync(root, { recursive: true })
  }
})
