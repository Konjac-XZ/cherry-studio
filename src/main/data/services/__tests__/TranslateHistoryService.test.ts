import { setupTestDatabase } from '@test-helpers/db'
import { describe, expect, it } from 'vitest'
import { ZodError } from 'zod'

import { translateHistoryMetadataTable } from '@data/db/fork/translateHistoryMetadata'
import { fileEntryTable } from '@data/db/schemas/file'
import { translateHistoryFileRefTable } from '@data/db/schemas/fileRelations'
import { translateHistoryTable } from '@data/db/schemas/translateHistory'
import { translateLanguageTable } from '@data/db/schemas/translateLanguage'
import { translateHistoryService } from '@data/services/TranslateHistoryService'
import type { CreateTranslateHistoryDto, UpdateTranslateHistoryDto } from '@shared/data/api/schemas/translate'
import { parsePersistedLangCode } from '@shared/data/preference/preferenceTypes'

describe('TranslateHistoryService', () => {
  const dbh = setupTestDatabase()

  async function seedHistory(
    overrides: Partial<
      typeof translateHistoryTable.$inferInsert &
        Pick<typeof translateHistoryMetadataTable.$inferInsert, 'modelId' | 'cacheKey'>
    > = {}
  ) {
    const { modelId, cacheKey, ...history } = overrides
    const values: typeof translateHistoryTable.$inferInsert = {
      id: '550e8400-e29b-41d4-a716-446655440000',
      sourceText: 'Hello',
      targetText: 'Bonjour',
      sourceLanguage: null,
      targetLanguage: null,
      star: false,
      ...history
    }
    const row = dbh.db.insert(translateHistoryTable).values(values).returning().get()
    if (modelId != null || cacheKey != null) {
      dbh.db.insert(translateHistoryMetadataTable).values({ historyId: row.id, modelId, cacheKey }).run()
    }
    return { ...row, modelId: modelId ?? null, cacheKey: cacheKey ?? null }
  }

  const TRANSLATED_ENTRY_ID = '019606a0-0000-7000-8000-000000000001'
  const SOURCE_ENTRY_ID = '019606a0-0000-7000-8000-000000000002'

  async function seedFileEntries() {
    const now = Date.now()
    await dbh.db.insert(fileEntryTable).values([
      {
        id: TRANSLATED_ENTRY_ID,
        origin: 'internal',
        name: 'paper.zh-CN',
        ext: 'pdf',
        size: 2048,
        cleanupPolicy: 'delete_when_unreferenced',
        createdAt: now,
        updatedAt: now
      },
      {
        id: SOURCE_ENTRY_ID,
        origin: 'external',
        name: 'paper',
        ext: 'pdf',
        externalPath: '/tmp/paper.pdf',
        cleanupPolicy: 'delete_when_unreferenced',
        createdAt: now,
        updatedAt: now
      }
    ])
  }

  function createFileHistory(includeSource = true) {
    return translateHistoryService.createFileTx(dbh.db, {
      sourceText: 'paper.pdf',
      targetText: 'paper.zh-CN.pdf',
      sourceLanguage: null,
      targetLanguage: null,
      targetFileEntryId: TRANSLATED_ENTRY_ID,
      ...(includeSource ? { sourceFileEntryId: SOURCE_ENTRY_ID } : {})
    })
  }

  describe('list', () => {
    it('should return cursor paginated results with defaults', async () => {
      await seedHistory()

      const result = translateHistoryService.list({ limit: 20 })
      expect(result.items).toHaveLength(1)
      expect(result.total).toBe(1)
      expect(result.nextCursor).toBeUndefined()
    })

    it('should return empty results', async () => {
      const result = translateHistoryService.list({ limit: 20 })
      expect(result.items).toHaveLength(0)
      expect(result.total).toBe(0)
      expect(result.nextCursor).toBeUndefined()
    })

    it('should page by createdAt and id cursor', async () => {
      const newest = await seedHistory({
        id: '550e8400-e29b-41d4-a716-446655440010',
        createdAt: 3000,
        updatedAt: 3000
      })
      const middle = await seedHistory({
        id: '550e8400-e29b-41d4-a716-446655440011',
        createdAt: 2000,
        updatedAt: 2000
      })
      const oldest = await seedHistory({
        id: '550e8400-e29b-41d4-a716-446655440012',
        createdAt: 1000,
        updatedAt: 1000
      })

      const firstPage = translateHistoryService.list({ limit: 2 })
      expect(firstPage.items.map((item) => item.id)).toEqual([newest.id, middle.id])
      expect(firstPage.nextCursor).toBe(`${middle.createdAt}:${middle.id}`)

      const secondPage = translateHistoryService.list({ cursor: firstPage.nextCursor, limit: 2 })
      expect(secondPage.items.map((item) => item.id)).toEqual([oldest.id])
      expect(secondPage.nextCursor).toBeUndefined()
    })

    it('should search by text', async () => {
      await seedHistory({ sourceText: 'Hello world' })
      await seedHistory({ id: '550e8400-e29b-41d4-a716-446655440001', sourceText: 'Goodbye' })

      const result = translateHistoryService.list({ limit: 20, search: 'Hello' })
      expect(result.items.length).toBeGreaterThanOrEqual(1)
      expect(result.items.some((i) => i.sourceText.includes('Hello'))).toBe(true)
    })

    it('should search by localized date text and renderer-resolved language codes', async () => {
      await dbh.db.insert(translateLanguageTable).values({ langCode: 'en-us', value: 'English', emoji: '🇺🇸' })
      await seedHistory({
        sourceLanguage: 'en-us',
        createdAt: new Date(2026, 0, 2, 3, 4).getTime(),
        updatedAt: new Date(2026, 0, 2, 3, 4).getTime()
      })

      expect(
        translateHistoryService.list({
          limit: 20,
          search: 'English',
          languageCodes: [parsePersistedLangCode('en-us')]
        }).items
      ).toHaveLength(1)
      expect(translateHistoryService.list({ limit: 20, search: '01/02 03:04' }).items).toHaveLength(1)
    })

    it('should find histories by exact source text for pre-detection reuse', async () => {
      translateHistoryService.create({
        sourceText: 'exact source',
        targetText: 'target one',
        sourceLanguage: null,
        targetLanguage: null
      })
      translateHistoryService.create({
        sourceText: 'exact source extended',
        targetText: 'target two',
        sourceLanguage: null,
        targetLanguage: null
      })

      const result = translateHistoryService.list({ limit: 20, sourceText: 'exact source' })

      expect(result.items).toHaveLength(1)
      expect(result.items[0].sourceText).toBe('exact source')
    })

    it('looks up fork cache metadata without including ordinary history rows', async () => {
      await seedHistory()
      const cached = translateHistoryService.create({
        sourceText: 'saved source',
        targetText: 'saved target',
        sourceLanguage: null,
        targetLanguage: null,
        cacheKey: 'saved-cache',
        modelId: 'openai::gpt-5'
      })

      expect(translateHistoryService.list({ limit: 20, cacheKey: 'saved-cache' })).toMatchObject({
        items: [cached],
        total: 1
      })
      translateHistoryService.delete(cached.id)
      expect(translateHistoryService.list({ limit: 20, cacheKey: 'saved-cache' })).toMatchObject({
        items: [],
        total: 0
      })
      expect(dbh.db.select().from(translateHistoryMetadataTable).all()).toEqual([])
    })

    it('should filter by star', async () => {
      await seedHistory({ star: true })
      await seedHistory({ id: '550e8400-e29b-41d4-a716-446655440002', star: false })

      const result = translateHistoryService.list({ limit: 20, star: true })
      expect(result.items.every((i) => i.star === true)).toBe(true)
    })
  })

  describe('getById', () => {
    it('should return a translate history by id', async () => {
      const seeded = await seedHistory()

      const result = translateHistoryService.getById(seeded.id!)
      expect(result.id).toBe(seeded.id)
      expect(result.sourceText).toBe('Hello')
      expect(result.targetText).toBe('Bonjour')
    })

    it('should throw NotFound for non-existent id', async () => {
      expect(() => translateHistoryService.getById('non-existent')).toThrow()
    })

    it('should reject an invalid persisted history kind at the read boundary', async () => {
      const seeded = await seedHistory({ kind: 'corrupt' as never })

      expect(() => translateHistoryService.getById(seeded.id!)).toThrow(ZodError)
    })
  })

  describe('create', () => {
    it('should validate and create a translate history', async () => {
      // sourceLanguage/targetLanguage are FK → translate_language(lang_code).
      // The parent table starts empty, so omit them to avoid FK violation.
      const dto = {
        sourceText: 'Hello',
        targetText: 'Bonjour'
      } as CreateTranslateHistoryDto

      const result = translateHistoryService.create(dto)
      expect(result.sourceText).toBe('Hello')

      const rows = await dbh.db.select().from(translateHistoryTable)
      expect(rows).toHaveLength(1)
      expect(rows[0].kind).toBe('text')
    })

    it('persists the provider-qualified model and canonical cache key', async () => {
      const dto: CreateTranslateHistoryDto = {
        sourceText: '  Hello\n world ',
        targetText: '你好',
        sourceLanguage: null,
        targetLanguage: null,
        modelId: 'openai::gpt-5'
      }

      const withoutLanguages = translateHistoryService.create(dto)
      expect(withoutLanguages.modelId).toBe('openai::gpt-5')
      expect(withoutLanguages.cacheKey).toBeNull()
    })
  })

  describe('createFileTx', () => {
    it('should write the history row and both file refs', async () => {
      await seedFileEntries()

      const created = createFileHistory()

      expect(created.kind).toBe('file')
      const refs = await dbh.db.select().from(translateHistoryFileRefTable)
      expect(refs.map((ref) => [ref.role, ref.fileEntryId, ref.sourceId])).toEqual([
        ['target', TRANSLATED_ENTRY_ID, created.id],
        ['source', SOURCE_ENTRY_ID, created.id]
      ])
    })

    it('should write the required target without an optional source', async () => {
      await seedFileEntries()

      const created = createFileHistory(false)

      expect(await dbh.db.select().from(translateHistoryFileRefTable)).toEqual([
        expect.objectContaining({ role: 'target', fileEntryId: TRANSLATED_ENTRY_ID, sourceId: created.id })
      ])
    })

    it('should reject a second file for the same history role', async () => {
      await seedFileEntries()
      const created = createFileHistory()

      expect(() =>
        dbh.db
          .insert(translateHistoryFileRefTable)
          .values({ sourceId: created.id, fileEntryId: SOURCE_ENTRY_ID, role: 'target' })
          .run()
      ).toThrow(/UNIQUE constraint failed/)
    })

    it('should cascade its refs away when the history row is deleted', async () => {
      await seedFileEntries()
      const created = createFileHistory()

      translateHistoryService.delete(created.id)

      // The cascade is what releases the translated PDF to the cleanup anti-join.
      expect(await dbh.db.select().from(translateHistoryFileRefTable)).toHaveLength(0)
      // Deleting refs must not touch the entries themselves — reclaiming them is the
      // cleanup pass's call, and the source entry only ever referenced the user's file.
      expect(await dbh.db.select().from(fileEntryTable)).toHaveLength(2)
    })

    it('should cascade its refs away when history is cleared', async () => {
      await seedFileEntries()
      createFileHistory()

      translateHistoryService.clearAll()

      expect(await dbh.db.select().from(translateHistoryFileRefTable)).toHaveLength(0)
    })
  })

  describe('update', () => {
    it('should update a translate history', async () => {
      const seeded = await seedHistory()

      const dto: UpdateTranslateHistoryDto = { star: true }
      const result = translateHistoryService.update(seeded.id!, dto)
      expect(result.star).toBe(true)

      const [row] = await dbh.db.select().from(translateHistoryTable)
      expect(row.star).toBe(true)
    })

    it('should return existing record on empty update', async () => {
      const seeded = await seedHistory()

      const result = translateHistoryService.update(seeded.id!, {})
      expect(result.id).toBe(seeded.id)
    })

    it('recomputes cache identity when the source text or model changes', async () => {
      const seeded = await seedHistory({
        sourceLanguage: null,
        targetLanguage: null,
        modelId: 'openai::gpt-4.1',
        cacheKey: 'old-key'
      })

      const result = translateHistoryService.update(seeded.id!, {
        sourceText: 'Updated',
        modelId: 'openai::gpt-5'
      })

      expect(result.modelId).toBe('openai::gpt-5')
      expect(result.cacheKey).toBeNull()
    })

    it('should allow starring a file history without changing its snapshot', async () => {
      await seedFileEntries()
      const created = createFileHistory()

      const result = translateHistoryService.update(created.id, { star: true })

      expect(result.star).toBe(true)
      expect(result.sourceText).toBe('paper.pdf')
      expect(result.targetText).toBe('paper.zh-CN.pdf')
    })

    it.each([
      ['source text', { sourceText: 'renamed.pdf' }],
      ['target text', { targetText: 'renamed.zh-CN.pdf' }],
      ['source language', { sourceLanguage: null }],
      ['target language', { targetLanguage: null }],
      ['model ID', { modelId: 'openai::gpt-5' }]
    ] satisfies [string, UpdateTranslateHistoryDto][])(
      'should reject %s changes for file histories',
      async (_field, dto) => {
        await seedFileEntries()
        const created = createFileHistory()

        expect(() => translateHistoryService.update(created.id, dto)).toThrow('only star can be changed')
      }
    )
  })

  describe('delete', () => {
    it('should delete an existing translate history', async () => {
      const seeded = await seedHistory()

      expect(translateHistoryService.delete(seeded.id!)).toBeUndefined()

      const rows = await dbh.db.select().from(translateHistoryTable)
      expect(rows).toHaveLength(0)
    })

    it('should throw NotFound for non-existent id', async () => {
      expect(() => translateHistoryService.delete('non-existent')).toThrow()
    })
  })

  describe('clearAll', () => {
    it('should clear all translate histories', async () => {
      await seedHistory()
      await seedHistory({ id: '550e8400-e29b-41d4-a716-446655440003', sourceText: 'Another' })

      expect(translateHistoryService.clearAll()).toBeUndefined()

      const rows = await dbh.db.select().from(translateHistoryTable)
      expect(rows).toHaveLength(0)
    })
  })
})
