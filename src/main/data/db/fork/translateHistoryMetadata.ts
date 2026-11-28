import { index, sqliteTable, text } from 'drizzle-orm/sqlite-core'

import { translateHistoryTable } from '../schemas/translateHistory'

export const translateHistoryMetadataTable = sqliteTable(
  'translate_history_metadata',
  {
    historyId: text()
      .primaryKey()
      .references(() => translateHistoryTable.id, { onDelete: 'cascade' }),
    modelId: text(),
    cacheKey: text()
  },
  (t) => [index('translate_history_metadata_cache_key_idx').on(t.cacheKey)]
)
