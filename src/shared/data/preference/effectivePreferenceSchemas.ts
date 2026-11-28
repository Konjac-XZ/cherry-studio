import { excludedPreferenceKeys, DefaultPreferences as ForkDefaults } from './forkPreferenceSchemas'
import type { PreferenceSchemas as ForkSchemas } from './forkPreferenceSchemas'
import { DefaultPreferences as UpstreamDefaults } from './preferenceSchemas'
import type { PreferenceSchemas as UpstreamSchemas } from './preferenceSchemas'

type ForkPreferences = ForkSchemas['default']
type ReplacedKey = keyof ForkPreferences | (typeof excludedPreferenceKeys)[number]

export interface PreferenceSchemas {
  default: Omit<UpstreamSchemas['default'], ReplacedKey> & ForkPreferences
}

const defaults: Record<string, unknown> = { ...UpstreamDefaults.default, ...ForkDefaults.default }
for (const key of excludedPreferenceKeys) {
  delete defaults[key]
}

// Preserve the generated key order used in the preference seeder version hash.
const entries = Object.keys(defaults)
  .sort()
  .map((key) => [key, defaults[key]])

export const DefaultPreferences: PreferenceSchemas = {
  default: Object.fromEntries(entries) as PreferenceSchemas['default']
}
