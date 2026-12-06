import { expect, test, vi } from 'vitest'
import { ARITHMETIC, DEFAULT_BANK_IDS, ENGLISH, resolveBank } from '../src/data/builtinBanks'
import type { BankSnapshot, Question } from '../src/engine/battleTypes'
import { BankStore, isValidBank, sanitizePreferences, UNCATEGORIZED_LABEL } from '../src/storage/bankStore'

class MemoryLocalStorage implements Storage {
  private map = new Map<string, string>()
  quotaFail = false
  get length() { return this.map.size }
  clear() { this.map.clear() }
  getItem(key: string) { return this.map.get(key) ?? null }
  key(index: number) { return [...this.map.keys()][index] ?? null }
  removeItem(key: string) { this.map.delete(key) }
  setItem(key: string, value: string) {
    if (this.quotaFail) throw new DOMException('Quota exceeded', 'QuotaExceededError')
    this.map.set(key, value)
  }
}

const sampleCustomBank = (id = 'custom-1', name = '自定义期末卷'): BankSnapshot => ({
  id,
  name,
  builtin: false,
  questions: ENGLISH.questions.slice(0, 6),
})

test('degrades cleanly from blocked IndexedDB -> localStorage -> memory without throwing', async () => {
  const brokenIdb = {
    open() { throw new DOMException('Blocked by privacy mode', 'SecurityError') },
  } as unknown as IDBFactory
  const ls = new MemoryLocalStorage()

  const store1 = new BankStore({ indexedDB: brokenIdb, localStorage: ls })
  const opened1 = await store1.open()
  expect(opened1.tier).toBe('localStorage')
  expect(opened1.persisted).toBe(true)

  const imported = await store1.commit({
    type: 'IMPORT',
    bank: sampleCustomBank(),
    useIn: { mode: 'PVP', sides: ['P1'] },
  })
  expect(imported.ok).toBe(true)
  expect(imported.view.snapshot.custom).toHaveLength(1)
  expect(imported.view.snapshot.preferences.picks.PVP.P1.bankId).toBe('custom-1')

  const store2 = new BankStore({ indexedDB: brokenIdb, localStorage: ls })
  const opened2 = await store2.open()
  expect(opened2.snapshot.custom[0]?.name).toBe('自定义期末卷')
  expect(opened2.snapshot.preferences.picks.PVP.P1.bankId).toBe('custom-1')

  ls.quotaFail = true
  const renamed = await store2.commit({ type: 'RENAME', bankId: 'custom-1', name: '改名后题库' })
  expect(renamed.ok).toBe(true)
  expect(renamed.view.tier).toBe('memory')
  expect(renamed.view.persisted).toBe(false)
  expect(renamed.view.notices).toContain('TEMPORARY')
  expect(renamed.view.snapshot.custom[0]?.name).toBe('改名后题库')

  store1.close()
  store2.close()
})

test('deleting a selected custom bank atomically falls back to default built-in banks', async () => {
  const ls = new MemoryLocalStorage()
  const store = new BankStore({ indexedDB: undefined, localStorage: ls })
  await store.open()

  const bank = sampleCustomBank('custom-x', '临时测试库')
  await store.commit({ type: 'IMPORT', bank, useIn: { mode: 'PVP', sides: ['P1', 'P2'] } })
  await store.commit({
    type: 'UPDATE_PREFERENCES',
    updater: (pref) => ({
      ...pref,
      picks: {
        ...pref.picks,
        PVE: {
          P1: { ...pref.picks.PVE.P1, bankId: 'custom-x' },
          P2: { ...pref.picks.PVE.P2, bankId: 'custom-x' },
        },
      },
    }),
  })

  const deleted = await store.commit({ type: 'DELETE', bankId: 'custom-x' })
  expect(deleted.ok).toBe(true)
  expect(deleted.view.snapshot.custom).toHaveLength(0)
  expect(deleted.view.snapshot.preferences.picks.PVP.P1.bankId).toBe(DEFAULT_BANK_IDS.P1)
  expect(deleted.view.snapshot.preferences.picks.PVP.P2.bankId).toBe(DEFAULT_BANK_IDS.P2)
  expect(deleted.view.snapshot.preferences.picks.PVE.P1.bankId).toBe(DEFAULT_BANK_IDS.P1)
  expect(deleted.view.snapshot.preferences.picks.PVE.P2.bankId).toBe(DEFAULT_BANK_IDS.P2)

  expect(resolveBank('nonexistent-id', [], 'P1').id).toBe(DEFAULT_BANK_IDS.P1)
  expect(resolveBank('nonexistent-id', [], 'P2').id).toBe(DEFAULT_BANK_IDS.P2)
  store.close()
})

test('rapid concurrent UPDATE_PREFERENCES commits apply synchronously without clobbering', async () => {
  const ls = new MemoryLocalStorage()
  const store = new BankStore({ indexedDB: undefined, localStorage: ls })
  await store.open()

  // Fire rapid back-to-back mutations without awaiting intermediate promises (simulates rapid clicks & dual touch)
  const p1 = store.commit({ type: 'UPDATE_PREFERENCES', updater: (cur) => ({ ...cur, rules: { ...cur.rules, matchFormat: 'BO3' } }) })
  const p2 = store.commit({ type: 'UPDATE_PREFERENCES', updater: (cur) => ({ ...cur, rules: { ...cur.rules, maxHp: 800 } }) })
  const p3 = store.commit({ type: 'UPDATE_PREFERENCES', updater: (cur) => ({ ...cur, rules: { ...cur.rules, roundMs: 60_000 } }) })
  const p4 = store.commit({
    type: 'UPDATE_PREFERENCES',
    updater: (cur) => ({ ...cur, picks: { ...cur.picks, PVP: { ...cur.picks.PVP, P1: { ...cur.picks.PVP.P1, characterId: 'gale', damageTenths: 14 } } } }),
  })
  const p5 = store.commit({
    type: 'UPDATE_PREFERENCES',
    updater: (cur) => ({ ...cur, picks: { ...cur.picks, PVP: { ...cur.picks.PVP, P2: { ...cur.picks.PVP.P2, characterId: 'ignis', damageTenths: 9 } } } }),
  })

  // Synchronously visible immediately before promises settle!
  const immediate = store.getSnapshot().snapshot.preferences
  expect(immediate.rules).toMatchObject({ matchFormat: 'BO3', maxHp: 800, roundMs: 60_000 })
  expect(immediate.picks.PVP.P1).toMatchObject({ characterId: 'gale', damageTenths: 14 })
  expect(immediate.picks.PVP.P2).toMatchObject({ characterId: 'ignis', damageTenths: 9 })

  await Promise.all([p1, p2, p3, p4, p5])
  const reloaded = new BankStore({ indexedDB: undefined, localStorage: ls })
  await reloaded.open()
  expect(reloaded.getSnapshot().snapshot.preferences.rules).toMatchObject({ matchFormat: 'BO3', maxHp: 800, roundMs: 60_000 })
  expect(reloaded.getSnapshot().snapshot.preferences.picks.PVP.P1.characterId).toBe('gale')
  expect(reloaded.getSnapshot().snapshot.preferences.picks.PVP.P2.characterId).toBe('ignis')
  store.close()
  reloaded.close()
})

test('slow open() never overwrites an earlier user commit and closes late IDB handles after close()', async () => {
  const closeSpy = vi.fn()
  let finishOpen!: () => void
  const fakeDb = {
    close: closeSpy,
    objectStoreNames: { contains: () => true },
    transaction: () => ({
      objectStore: () => {
        const req: { onsuccess?: () => void; result?: unknown } = {}
        queueMicrotask(() => {
          req.result = {
            schemaVersion: 1,
            revision: 1,
            changeId: 'old-disk',
            custom: [],
            preferences: { rules: { maxHp: 1500, matchFormat: 'BO1' } },
          }
          req.onsuccess?.()
        })
        return { get: () => req, put: () => ({}) }
      },
      set oncomplete(fn: () => void) { queueMicrotask(fn) },
    }),
  } as unknown as IDBDatabase

  const delayedIdb = {
    open() {
      const req: { onsuccess?: () => void; result?: IDBDatabase } = {}
      finishOpen = () => {
        req.result = fakeDb
        req.onsuccess?.()
      }
      return req as unknown as IDBOpenDBRequest
    },
  } as unknown as IDBFactory

  // Case A: user commits before slow open() resolves -> user commit survives!
  const store = new BankStore({ indexedDB: delayedIdb, localStorage: new MemoryLocalStorage() })
  const opening = store.open()
  void store.commit({
    type: 'UPDATE_PREFERENCES',
    updater: (cur) => ({ ...cur, rules: { ...cur.rules, matchFormat: 'BO3', maxHp: 600 } }),
  })
  finishOpen()
  const openedView = await opening
  expect(openedView.snapshot.preferences.rules).toMatchObject({ matchFormat: 'BO3', maxHp: 600 })
  store.close()

  // Case B: store.close() called before delayed IDB open finishes -> late DB is immediately closed!
  closeSpy.mockClear()
  const store2 = new BankStore({ indexedDB: delayedIdb, localStorage: new MemoryLocalStorage() })
  const opening2 = store2.open()
  store2.close()
  finishOpen()
  await opening2
  expect(closeSpy).toHaveBeenCalledOnce()
})

test('handles corrupt localStorage JSON without degrading to memory, rejects dirty banks/rules, and survives SecurityError getters', async () => {
  const ls = new MemoryLocalStorage()
  ls.setItem('quiz-clash:state:v1', '{broken-json!!!')
  const store = new BankStore({ indexedDB: undefined, localStorage: ls })
  const view = await store.open()
  expect(view.tier).toBe('localStorage')
  expect(view.persisted).toBe(true)
  expect(view.notices).toContain('PREVIOUS_DATA_UNAVAILABLE')
  store.close()

  // Dirty question bank validation
  expect(isValidBank({
    id: 'bad-dup',
    name: '重复选项库',
    questions: Array.from({ length: 4 }, (_, i) => ({
      id: `q-${i}`,
      stem: `Q${i}`,
      options: ['A', 'A', 'C', 'D'],
      answer: 0,
    })),
  })).toBe(false)
  expect(isValidBank({
    id: 'bad-ans',
    name: '越界答案库',
    questions: Array.from({ length: 4 }, (_, i) => ({
      id: `q-${i}`,
      stem: `Q${i}`,
      options: ['A', 'B', 'C', 'D'],
      answer: 9,
    })),
  })).toBe(false)

  // Dirty non-integer/NaN rules sanitized cleanly, and legacy audio preferences without `voice` default to true
  const clean = sanitizePreferences({
    rules: { maxHp: 999.5, roundMs: NaN, questionMs: 123.4, mistakeHeal: -50, matchFormat: 'BO99' },
    audio: { bgm: false, sfx: true, en: true, autoRead: true },
  }, [])
  expect(clean.rules).toMatchObject({ maxHp: 1000, roundMs: 90_000, questionMs: null, mistakeHeal: 65, matchFormat: 'BO1' })
  expect(clean.audio).toEqual({ bgm: false, sfx: true, voice: true, en: true, autoRead: true })

  // SecurityError thrown on property access
  const hostileEnv = {} as { indexedDB?: IDBFactory; localStorage?: Storage }
  Object.defineProperty(hostileEnv, 'indexedDB', { get() { throw new DOMException('denied', 'SecurityError') } })
  Object.defineProperty(hostileEnv, 'localStorage', { get() { throw new DOMException('denied', 'SecurityError') } })
  const hostileStore = new BankStore(hostileEnv)
  const hostileView = await hostileStore.open()
  expect(hostileView.tier).toBe('memory')
  expect(hostileView.notices).toContain('TEMPORARY')
  hostileStore.close()
})

test('updateQuestion persists edits, recalculates bank language, and rejects built-in banks or invalid drafts', async () => {
  const ls = new MemoryLocalStorage()
  const store = new BankStore({ indexedDB: undefined, localStorage: ls })
  await store.open()

  const zhBank: BankSnapshot = {
    id: 'custom-zh',
    name: '数学随堂练',
    builtin: false,
    language: 'zh',
    questions: ARITHMETIC.questions.slice(0, 5),
  }
  await store.commit({ type: 'IMPORT', bank: zhBank })

  // Built-in bank is strictly read-only
  const targetBuiltInQ = ENGLISH.questions[0]!
  expect(await store.updateQuestion(ENGLISH.id, targetBuiltInQ.id, { ...targetBuiltInQ, stem: 'hacked' })).toBe(false)

  // Invalid drafts (empty stem, duplicate options, formula prefix, invalid answer) are rejected
  const origQ = zhBank.questions[0]!
  expect(await store.updateQuestion('custom-zh', origQ.id, { ...origQ, stem: '   ' })).toBe(false)
  expect(await store.updateQuestion('custom-zh', origQ.id, { ...origQ, options: ['1', '1', '3', '4'] })).toBe(false)
  expect(await store.updateQuestion('custom-zh', origQ.id, { ...origQ, stem: '=SUM(1,2)' })).toBe(false)
  expect(await store.updateQuestion('custom-zh', 'missing-id', origQ)).toBe(false)

  // Valid update adding English speechText upgrades bank.language to 'en' and persists
  const editedEn: Question = {
    ...origQ,
    stem: '  accelerate  ',
    options: ['加速', '减速', '停止', '倒退'],
    answer: 2,
    difficulty: 'hard',
    speechText: 'accelerate',
    phonetic: '/əkˈseləreɪt/',
    tag: '核心动词',
    explanation: '更新后的解析',
  }
  expect(await store.updateQuestion('custom-zh', origQ.id, editedEn)).toBe(true)
  const afterEn = store.getSnapshot().snapshot.custom.find((b) => b.id === 'custom-zh')!
  expect(afterEn.language).toBe('en')
  expect(afterEn.questions[0]).toMatchObject({
    id: origQ.id,
    stem: 'accelerate',
    options: ['加速', '减速', '停止', '倒退'],
    answer: 2,
    difficulty: 'hard',
    speechText: 'accelerate',
    phonetic: '/əkˈseləreɪt/',
    tag: '核心动词',
    explanation: '更新后的解析',
  })

  // Reloading from localStorage preserves the edited question and recalculated language
  const reloaded = new BankStore({ indexedDB: undefined, localStorage: ls })
  await reloaded.open()
  const persisted = reloaded.getSnapshot().snapshot.custom.find((b) => b.id === 'custom-zh')!
  expect(persisted.language).toBe('en')
  expect(persisted.questions[0]?.stem).toBe('accelerate')
  expect(persisted.questions[0]?.answer).toBe(2)

  // Removing speechText & switching stem back to Chinese recalculates language back to 'zh'
  expect(await reloaded.updateQuestion('custom-zh', origQ.id, {
    id: origQ.id,
    stem: '3 + 5 = ?',
    options: ['6', '7', '8', '9'],
    answer: 2,
    difficulty: 'easy',
  })).toBe(true)
  expect(reloaded.getSnapshot().snapshot.custom.find((b) => b.id === 'custom-zh')?.language).toBe('zh')

  store.close()
  reloaded.close()
})

test('category lifecycle: create, rename, delete (never deletes banks), setBankCategory auto-register, and validation', async () => {
  const ls = new MemoryLocalStorage()
  const store = new BankStore({ indexedDB: undefined, localStorage: ls })
  await store.open()

  // Validation rejections
  expect((await store.createCategory('   ')).ok).toBe(false)
  expect((await store.createCategory(UNCATEGORIZED_LABEL)).ok).toBe(false)
  expect((await store.createCategory('一'.repeat(25))).ok).toBe(false)

  // Valid creations (including trim and empty category persistence)
  expect(await store.createCategory('  英语  ')).toEqual({ ok: true, name: '英语' })
  expect(await store.createCategory('历史')).toEqual({ ok: true, name: '历史' })
  expect((await store.createCategory('英语')).ok).toBe(false) // duplicate rejected

  await store.commit({
    type: 'IMPORT',
    bank: { ...sampleCustomBank('b-en-1', '7年级英语'), category: '英语' },
  })
  await store.commit({
    type: 'IMPORT',
    bank: { ...sampleCustomBank('b-en-2', '8年级英语'), category: '英语' },
  })
  await store.commit({
    type: 'IMPORT',
    bank: sampleCustomBank('b-math', '小一口算'),
  })

  // setBankCategory rejects built-in banks & reserved names, auto-registers valid new category
  expect(await store.setBankCategory(ENGLISH.id, '英语')).toBe(false)
  expect(await store.setBankCategory('b-math', UNCATEGORIZED_LABEL)).toBe(false)
  expect(await store.setBankCategory('b-math', '数学')).toBe(true)
  expect(store.getSnapshot().snapshot.categories).toEqual(['英语', '历史', '数学'])
  expect(store.getSnapshot().snapshot.custom.find((b) => b.id === 'b-math')?.category).toBe('数学')

  // renameCategory updates category list order AND all banks belonging to that category
  expect((await store.renameCategory('英语', '数学')).ok).toBe(false) // collision
  expect((await store.renameCategory('英语', UNCATEGORIZED_LABEL)).ok).toBe(false) // reserved
  expect(await store.renameCategory('英语', '初中英语')).toEqual({ ok: true })
  expect(store.getSnapshot().snapshot.categories).toEqual(['初中英语', '历史', '数学'])
  expect(store.getSnapshot().snapshot.custom.find((b) => b.id === 'b-en-1')?.category).toBe('初中英语')
  expect(store.getSnapshot().snapshot.custom.find((b) => b.id === 'b-en-2')?.category).toBe('初中英语')

  // deleteCategory NEVER deletes any bank; moves subordinate banks safely to uncategorized (undefined)
  expect(await store.deleteCategory('初中英语')).toBe(true)
  expect(store.getSnapshot().snapshot.categories).toEqual(['历史', '数学'])
  expect(store.getSnapshot().snapshot.custom).toHaveLength(3)
  expect(store.getSnapshot().snapshot.custom.find((b) => b.id === 'b-en-1')?.category).toBeUndefined()
  expect(store.getSnapshot().snapshot.custom.find((b) => b.id === 'b-en-2')?.category).toBeUndefined()

  // Move bank explicitly back to uncategorized
  expect(await store.setBankCategory('b-math', undefined)).toBe(true)
  expect(store.getSnapshot().snapshot.custom.find((b) => b.id === 'b-math')?.category).toBeUndefined()

  // Persistence check across store reload (including empty category '历史' & '数学')
  const reloaded = new BankStore({ indexedDB: undefined, localStorage: ls })
  await reloaded.open()
  expect(reloaded.getSnapshot().snapshot.categories).toEqual(['历史', '数学'])
  expect(reloaded.getSnapshot().snapshot.custom).toHaveLength(3)
  expect(reloaded.getSnapshot().snapshot.custom.every((b) => b.category === undefined)).toBe(true)

  store.close()
  reloaded.close()
})

test('100% backward compatible with legacy snapshots lacking categories/category and sanitizes dirty category fields', async () => {
  const ls = new MemoryLocalStorage()
  // Legacy v1.5 snapshot: no `categories` property, custom bank has no `category`
  ls.setItem('quiz-clash:state:v1', JSON.stringify({
    schemaVersion: 1,
    revision: 3,
    changeId: 'legacy-1',
    custom: [sampleCustomBank('legacy-bank', '旧版自定义题库')],
    preferences: sanitizePreferences({}, []),
  }))

  const store1 = new BankStore({ indexedDB: undefined, localStorage: ls })
  const view1 = await store1.open()
  expect(view1.notices).not.toContain('PREVIOUS_DATA_UNAVAILABLE')
  expect(view1.snapshot.custom).toHaveLength(1)
  expect(view1.snapshot.custom[0]?.name).toBe('旧版自定义题库')
  expect(view1.snapshot.custom[0]?.category).toBeUndefined()
  expect(view1.snapshot.categories).toEqual([])
  store1.close()

  // Snapshot with dirty categories (duplicates, blank, reserved '未分类', >24 chars) and unlisted valid bank.category
  ls.setItem('quiz-clash:state:v1', JSON.stringify({
    schemaVersion: 1,
    revision: 4,
    changeId: 'dirty-cats',
    categories: ['  英语 ', '', '未分类', '英语', '超长分类名称'.repeat(6), '物理'],
    custom: [
      { ...sampleCustomBank('b1', '历史库'), category: '  历史  ' },
      { ...sampleCustomBank('b2', '非法分类库'), category: '未分类' },
    ],
    preferences: sanitizePreferences({}, []),
  }))

  const store2 = new BankStore({ indexedDB: undefined, localStorage: ls })
  const view2 = await store2.open()
  expect(view2.snapshot.categories).toEqual(['英语', '物理', '历史'])
  expect(view2.snapshot.custom.find((b) => b.id === 'b1')?.category).toBe('历史')
  expect(view2.snapshot.custom.find((b) => b.id === 'b2')?.category).toBeUndefined()
  store2.close()
})

test('category deduplication ignores ASCII case on create/sanitize while allowing case-only rename', async () => {
  const ls = new MemoryLocalStorage()
  const store = new BankStore({ indexedDB: undefined, localStorage: ls })
  await store.open()

  expect(await store.createCategory('English')).toEqual({ ok: true, name: 'English' })
  expect((await store.createCategory('english')).ok).toBe(false)
  expect((await store.createCategory('ENGLISH')).ok).toBe(false)
  expect(await store.createCategory('Math')).toEqual({ ok: true, name: 'Math' })

  await store.commit({
    type: 'IMPORT',
    bank: { ...sampleCustomBank('b-en-case', 'Case Test'), category: 'english' },
  })
  // Canonicalizes bank category to existing 'English' instead of creating a duplicate 'english'
  expect(store.getSnapshot().snapshot.categories).toEqual(['English', 'Math'])
  expect(store.getSnapshot().snapshot.custom.find((b) => b.id === 'b-en-case')?.category).toBe('English')

  // Case-only rename 'English' -> 'ENGLISH' is permitted and propagates to banks
  expect(await store.renameCategory('English', 'ENGLISH')).toEqual({ ok: true })
  expect(store.getSnapshot().snapshot.categories).toEqual(['ENGLISH', 'Math'])
  expect(store.getSnapshot().snapshot.custom.find((b) => b.id === 'b-en-case')?.category).toBe('ENGLISH')

  // Renaming into a case-insensitive collision with another category is still rejected
  expect((await store.renameCategory('ENGLISH', 'math')).ok).toBe(false)

  store.close()
})

test('addQuestion and toggleQuestionDisabled enforce >=4 active floor, recalculate language, preserve disabled across edits, and persist', async () => {
  const ls = new MemoryLocalStorage()
  const store = new BankStore({ indexedDB: undefined, localStorage: ls })
  await store.open()

  const zhBank: BankSnapshot = {
    id: 'custom-add-dis',
    name: '数学基础库',
    builtin: false,
    language: 'zh',
    questions: ARITHMETIC.questions.slice(0, 4),
  }
  await store.commit({ type: 'IMPORT', bank: zhBank })

  // Rejects built-in bank add/disable
  expect((await store.addQuestion(ENGLISH.id, {
    stem: 'test',
    options: ['1', '2', '3', '4'],
    answer: 0,
  })).ok).toBe(false)
  expect((await store.toggleQuestionDisabled(ENGLISH.id, ENGLISH.questions[0]!.id, true)).ok).toBe(false)

  // Hard floor: with exactly 4 active questions, disabling any question is refused
  const blocked = await store.toggleQuestionDisabled('custom-add-dis', zhBank.questions[0]!.id, true)
  expect(blocked.ok).toBe(false)
  expect(blocked.error).toContain('至少保留 4 道启用题')

  // Invalid draft on addQuestion is refused
  expect((await store.addQuestion('custom-add-dis', {
    stem: '=SUM(1,2)',
    options: ['1', '2', '3', '4'],
    answer: 0,
  })).ok).toBe(false)

  // Valid English addQuestion appends unique ID and upgrades bank.language to 'en'
  const added = await store.addQuestion('custom-add-dis', {
    stem: '  accelerate  ',
    options: ['加速', '减速', '停止', '倒退'],
    answer: 0,
    difficulty: 'hard',
    speechText: 'accelerate',
    phonetic: '/əkˈseləreɪt/',
    tag: '核心动词',
    explanation: '手动新增测试',
  })
  expect(added.ok).toBe(true)
  expect(added.question?.id).toBeTruthy()
  const afterAdd = store.getSnapshot().snapshot.custom.find((b) => b.id === 'custom-add-dis')!
  expect(afterAdd.questions).toHaveLength(5)
  expect(afterAdd.language).toBe('en')

  // Now with 5 active questions, disabling the English question succeeds and downgrades bank.language back to 'zh'!
  const disabledRes = await store.toggleQuestionDisabled('custom-add-dis', added.question!.id, true)
  expect(disabledRes.ok).toBe(true)
  const afterDisable = store.getSnapshot().snapshot.custom.find((b) => b.id === 'custom-add-dis')!
  expect(afterDisable.questions[4]?.disabled).toBe(true)
  expect(afterDisable.language).toBe('zh')

  // Updating a disabled question preserves disabled: true
  const editedDisabled = await store.updateQuestion('custom-add-dis', added.question!.id, {
    ...added.question!,
    explanation: '修改屏蔽题的解析',
  })
  expect(editedDisabled).toBe(true)
  expect(store.getSnapshot().snapshot.custom.find((b) => b.id === 'custom-add-dis')?.questions[4]).toMatchObject({
    disabled: true,
    explanation: '修改屏蔽题的解析',
  })

  // Now only 4 active remain -> disabling another question is strictly blocked
  expect((await store.toggleQuestionDisabled('custom-add-dis', zhBank.questions[1]!.id, true)).ok).toBe(false)

  // Persistence across reload preserves disabled: true and legacy questions without disabled
  const reloaded = new BankStore({ indexedDB: undefined, localStorage: ls })
  await reloaded.open()
  const persisted = reloaded.getSnapshot().snapshot.custom.find((b) => b.id === 'custom-add-dis')!
  expect(persisted.questions).toHaveLength(5)
  expect(persisted.questions[4]?.disabled).toBe(true)
  expect(persisted.questions[0]?.disabled).toBeUndefined()

  // Restoring the disabled English question re-upgrades language to 'en'
  expect((await reloaded.toggleQuestionDisabled('custom-add-dis', added.question!.id, false)).ok).toBe(true)
  const restored = reloaded.getSnapshot().snapshot.custom.find((b) => b.id === 'custom-add-dis')!
  expect(restored.questions[4]?.disabled).toBeUndefined()
  expect(restored.language).toBe('en')

  store.close()
  reloaded.close()
})

test('renameUncategorizedToCategory validates name, creates new category or merges case-insensitively into existing category', async () => {
  const ls = new MemoryLocalStorage()
  const store = new BankStore({ indexedDB: undefined, localStorage: ls })
  await store.open()

  // Rejects when no uncategorized banks exist
  expect((await store.renameUncategorizedToCategory('历史')).ok).toBe(false)

  await store.createCategory('English')
  await store.commit({ type: 'IMPORT', bank: sampleCustomBank('u1', '未归类库1') })
  await store.commit({ type: 'IMPORT', bank: sampleCustomBank('u2', '未归类库2') })

  // Rejects reserved or blank names
  expect((await store.renameUncategorizedToCategory('  ')).ok).toBe(false)
  expect((await store.renameUncategorizedToCategory(UNCATEGORIZED_LABEL)).ok).toBe(false)

  // Creates new category '历史' and moves both uncategorized banks
  const res1 = await store.renameUncategorizedToCategory('  历史  ')
  expect(res1).toEqual({ ok: true, targetCategory: '历史', movedCount: 2, merged: false })
  expect(store.getSnapshot().snapshot.categories).toEqual(['English', '历史'])
  expect(store.getSnapshot().snapshot.custom.every((b) => b.category === '历史')).toBe(true)

  // Add another uncategorized bank and merge case-insensitively into existing 'English'
  await store.commit({ type: 'IMPORT', bank: sampleCustomBank('u3', '未归类英文库') })
  const res2 = await store.renameUncategorizedToCategory('english')
  expect(res2).toEqual({ ok: true, targetCategory: 'English', movedCount: 1, merged: true })
  expect(store.getSnapshot().snapshot.categories).toEqual(['English', '历史'])
  expect(store.getSnapshot().snapshot.custom.find((b) => b.id === 'u3')?.category).toBe('English')

  store.close()
})

test('restoreBackup supports merge (auto-renames conflicts without overwriting) and replace (safely falls back preferences.picks)', async () => {
  const ls = new MemoryLocalStorage()
  const store = new BankStore({ indexedDB: undefined, localStorage: ls })
  await store.open()

  const existingBank: BankSnapshot = {
    ...sampleCustomBank('custom-same', '英语精选'),
    category: '英语',
  }
  await store.commit({
    type: 'IMPORT',
    bank: existingBank,
    useIn: { mode: 'PVP', sides: ['P1'] },
  })
  expect(store.getSnapshot().snapshot.preferences.picks.PVP.P1.bankId).toBe('custom-same')

  // Merge backup containing conflicting id & name + new category
  const incomingBackup = {
    categories: ['英语', '历史'],
    custom: [
      {
        ...sampleCustomBank('custom-same', '英语精选'),
        category: '英语',
        questions: ENGLISH.questions.slice(0, 6).map((q, i) => (i === 0 ? { ...q, disabled: true } : q)),
      },
      {
        ...sampleCustomBank('custom-hist', '中考历史'),
        category: '历史',
      },
    ],
  }

  const mergeRes = await store.restoreBackup(incomingBackup, 'merge')
  expect(mergeRes).toEqual({ ok: true, importedBanks: 2, renamedBanks: 1, totalCategories: 2 })
  const afterMerge = store.getSnapshot().snapshot
  expect(afterMerge.categories).toEqual(['英语', '历史'])
  expect(afterMerge.custom).toHaveLength(3)
  // Original bank untouched!
  expect(afterMerge.custom[0]?.id).toBe('custom-same')
  expect(afterMerge.custom[0]?.name).toBe('英语精选')
  // Conflicting bank got new ID + "(备份)" suffix and preserved disabled: true
  const renamedCopy = afterMerge.custom.find((b) => b.name === '英语精选 (备份)')
  expect(renamedCopy).toBeDefined()
  expect(renamedCopy?.id).not.toBe('custom-same')
  expect(renamedCopy?.questions[0]?.disabled).toBe(true)

  // Merging a second time auto-increments to "(备份 2)"
  const mergeRes2 = await store.restoreBackup({
    categories: ['英语'],
    custom: [{ ...sampleCustomBank('custom-same', '英语精选'), category: '英语' }],
  }, 'merge')
  expect(mergeRes2.ok).toBe(true)
  expect(store.getSnapshot().snapshot.custom.some((b) => b.name === '英语精选 (备份 2)')).toBe(true)

  // Replace backup with completely different banks -> preferences.picks.PVP.P1 safely falls back to default builtin!
  const replaceRes = await store.restoreBackup({
    categories: ['科学'],
    custom: [{ ...sampleCustomBank('custom-sci', '趣味科学库'), category: '科学' }],
  }, 'replace')
  expect(replaceRes).toEqual({ ok: true, importedBanks: 1, renamedBanks: 0, totalCategories: 1 })
  const afterReplace = store.getSnapshot().snapshot
  expect(afterReplace.categories).toEqual(['科学'])
  expect(afterReplace.custom).toHaveLength(1)
  expect(afterReplace.custom[0]?.id).toBe('custom-sci')
  expect(afterReplace.preferences.picks.PVP.P1.bankId).toBe(DEFAULT_BANK_IDS.P1)

  store.close()
})
