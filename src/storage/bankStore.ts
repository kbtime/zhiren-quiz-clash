// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { isPerfModePreference } from '../config/perfMode'
import type { PerfModePreference } from '../config/perfMode'
import { RULES } from '../config/tuning'
import { BUILTIN_BANK_IDS, DEFAULT_BANK_IDS } from '../data/builtinBankMeta'
import type { BankSnapshot, BattleMode, BySide, CharacterId, Difficulty, MatchFormat, Question, Side } from '../engine/battleTypes'
import { CHARACTER_IDS, CHOICES, SIDES } from '../engine/battleTypes'
import {
  MAX_CATEGORY_NAME_LENGTH,
  UNCATEGORIZED_LABEL,
  activeQuestionsOf,
  detectBankLanguage,
  sanitizeCategories,
  sanitizeCategoryName,
  validateCategoryName,
  validateQuestionDraft,
} from './bankSchema'
import type { QuestionDraftInput, QuizClashFullBackup } from './bankSchema'

export {
  MAX_CATEGORY_NAME_LENGTH,
  UNCATEGORIZED_LABEL,
  sanitizeCategories,
  sanitizeCategoryName,
  validateCategoryName,
}

function findCategoryCaseInsensitive(categories: readonly string[], candidate: string, ignoreExact?: string): string | undefined {
  const key = candidate.toLowerCase()
  return categories.find((cat) => (ignoreExact !== undefined && cat === ignoreExact ? false : cat.toLowerCase() === key))
}

function stripUndefinedCategory(bank: BankSnapshot, category: string | undefined): BankSnapshot {
  const { category: _prev, ...rest } = bank
  return category ? { ...rest, category } : rest
}

function normalizeQuestionDisabled(q: Question): Question {
  if (q.disabled === true) return q
  if (!('disabled' in q)) return q
  const { disabled: _d, ...rest } = q
  return rest
}

function computeBankLanguage(questions: readonly Question[]): 'en' | 'zh' {
  const active = activeQuestionsOf({ questions })
  return detectBankLanguage(active.length > 0 ? active : questions)
}

export type StorageTier = 'indexeddb' | 'localStorage' | 'memory'

export interface LobbySidePreference {
  readonly characterId: CharacterId
  readonly bankId: string
  readonly damageTenths: number
}

export interface FightRulesPreference {
  readonly maxHp: number
  readonly roundMs: number | null
  readonly questionMs: number | null
  readonly mistakeHeal: number
  readonly matchFormat: MatchFormat
}

export interface AudioPreference {
  readonly bgm: boolean
  readonly sfx: boolean
  readonly voice: boolean
  readonly en: boolean
  readonly autoRead: boolean
}

export interface Preferences {
  readonly picks: Readonly<Record<BattleMode, BySide<LobbySidePreference>>>
  readonly rules: FightRulesPreference
  readonly aiDifficulty: Difficulty
  readonly audio: AudioPreference
  readonly perfMode?: PerfModePreference
}

export interface StoredBanks {
  readonly schemaVersion: 1
  readonly revision: number
  readonly changeId: string
  readonly custom: readonly BankSnapshot[]
  readonly categories?: readonly string[]
  readonly preferences: Preferences
}

export interface BankStoreView {
  readonly snapshot: StoredBanks
  readonly tier: StorageTier
  readonly persisted: boolean
  readonly notices: readonly ('TEMPORARY' | 'PREVIOUS_DATA_UNAVAILABLE')[]
}

export type StoreMutation =
  | Readonly<{ type: 'IMPORT'; bank: BankSnapshot; useIn?: Readonly<{ mode: BattleMode; sides: readonly Side[] }> }>
  | Readonly<{ type: 'RENAME'; bankId: string; name: string }>
  | Readonly<{ type: 'DELETE'; bankId: string }>
  | Readonly<{ type: 'UPDATE_QUESTION'; bankId: string; questionId: string; nextQuestion: Question }>
  | Readonly<{ type: 'ADD_QUESTION'; bankId: string; question: Question }>
  | Readonly<{ type: 'TOGGLE_QUESTION_DISABLED'; bankId: string; questionId: string; disabled: boolean }>
  | Readonly<{ type: 'CREATE_CATEGORY'; name: string }>
  | Readonly<{ type: 'RENAME_CATEGORY'; oldName: string; newName: string }>
  | Readonly<{ type: 'RENAME_UNCATEGORIZED'; newName: string }>
  | Readonly<{ type: 'DELETE_CATEGORY'; name: string }>
  | Readonly<{ type: 'SET_BANK_CATEGORY'; bankId: string; category: string | undefined }>
  | Readonly<{ type: 'RESTORE_BACKUP'; backup: Readonly<Pick<QuizClashFullBackup, 'categories' | 'custom'>>; mode: 'merge' | 'replace' }>
  | Readonly<{ type: 'PREFERENCES'; preferences: Preferences }>
  | Readonly<{ type: 'UPDATE_PREFERENCES'; updater: (current: Preferences) => Preferences }>

export type StoreCommit =
  | Readonly<{ ok: true; view: BankStoreView }>
  | Readonly<{ ok: false; reason: 'INVALID'; view: BankStoreView }>

const IDB_NAME = 'quiz-clash'
const IDB_STORE = 'state'
const IDB_KEY = 'current'
const IDB_TIMEOUT_MS = 1500
const LS_KEY = 'quiz-clash:state:v1'

export function defaultRules(): FightRulesPreference {
  return {
    maxHp: RULES.maxHp,
    roundMs: RULES.roundMs,
    questionMs: RULES.questionMs,
    mistakeHeal: RULES.mistakeHeal,
    matchFormat: 'BO1',
  }
}

export function defaultPreferences(): Preferences {
  return {
    picks: {
      PVP: {
        P1: { characterId: 'astra', bankId: DEFAULT_BANK_IDS.P1, damageTenths: 17 },
        P2: { characterId: 'spark', bankId: DEFAULT_BANK_IDS.P2, damageTenths: 7 },
      },
      PVE: {
        P1: { characterId: 'astra', bankId: DEFAULT_BANK_IDS.P1, damageTenths: 10 },
        P2: { characterId: 'zero-x', bankId: 'chinese-poetry', damageTenths: 10 },
      },
    },
    rules: defaultRules(),
    aiDifficulty: 'normal',
    audio: { bgm: true, sfx: true, voice: true, en: true, autoRead: false },
    perfMode: 'auto',
  }
}

function defaultSnapshot(): StoredBanks {
  return {
    schemaVersion: 1,
    revision: 0,
    changeId: 'init',
    custom: [],
    categories: [],
    preferences: defaultPreferences(),
  }
}

function makeChangeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return 'chg-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8)
}

export function isValidQuestion(value: unknown): value is Question {
  if (!value || typeof value !== 'object') return false
  const q = value as Partial<Question>
  if (typeof q.id !== 'string' || !q.id.trim()) return false
  if (typeof q.stem !== 'string' || !q.stem.trim()) return false
  if (!Array.isArray(q.options) || q.options.length !== 4) return false
  const trimmedOpts: string[] = []
  for (const opt of q.options) {
    if (typeof opt !== 'string' || !opt.trim()) return false
    trimmedOpts.push(opt.trim())
  }
  if (new Set(trimmedOpts).size !== 4) return false
  if (typeof q.answer !== 'number' || !Number.isInteger(q.answer) || !CHOICES.includes(q.answer as 0 | 1 | 2 | 3)) {
    return false
  }
  if (q.disabled !== undefined && typeof q.disabled !== 'boolean') {
    return false
  }
  return true
}

export function isValidBank(value: unknown): value is BankSnapshot {
  if (!value || typeof value !== 'object') return false
  const bank = value as Partial<BankSnapshot>
  if (typeof bank.id !== 'string' || !bank.id.trim()) return false
  if (typeof bank.name !== 'string' || !bank.name.trim()) return false
  if (!Array.isArray(bank.questions) || bank.questions.length < 4) return false
  const seenIds = new Set<string>()
  for (const q of bank.questions) {
    if (!isValidQuestion(q)) return false
    if (seenIds.has(q.id)) return false
    seenIds.add(q.id)
  }
  return true
}

export function sanitizePreferences(raw: unknown, custom: readonly BankSnapshot[]): Preferences {
  const base = defaultPreferences()
  if (!raw || typeof raw !== 'object') return base
  const pref = raw as Partial<Preferences>
  const validBankIds = new Set([...BUILTIN_BANK_IDS, ...custom.map((b) => b.id)])
  const cleanSide = (mode: BattleMode, side: Side): LobbySidePreference => {
    const src = pref.picks?.[mode]?.[side]
    const fallback = base.picks[mode][side]
    const characterId = src && CHARACTER_IDS.includes(src.characterId) ? src.characterId : fallback.characterId
    const bankId = src && typeof src.bankId === 'string' && validBankIds.has(src.bankId) ? src.bankId : DEFAULT_BANK_IDS[side]
    const damageTenths = src && typeof src.damageTenths === 'number' && Number.isFinite(src.damageTenths)
      ? Math.max(RULES.minDamageTenths, Math.min(RULES.maxDamageTenths, Math.round(src.damageTenths)))
      : fallback.damageTenths
    return { characterId, bankId, damageTenths }
  }
  const rulesSrc = pref.rules
  const rules: FightRulesPreference = {
    maxHp: rulesSrc && typeof rulesSrc.maxHp === 'number' && Number.isInteger(rulesSrc.maxHp) &&
      rulesSrc.maxHp >= 100 && rulesSrc.maxHp <= 10_000
      ? rulesSrc.maxHp : base.rules.maxHp,
    roundMs: rulesSrc && (
      rulesSrc.roundMs === null ||
      (typeof rulesSrc.roundMs === 'number' && Number.isInteger(rulesSrc.roundMs) &&
        rulesSrc.roundMs >= 10_000 && rulesSrc.roundMs <= 3_600_000)
    ) ? rulesSrc.roundMs : base.rules.roundMs,
    questionMs: rulesSrc && (
      rulesSrc.questionMs === null ||
      (typeof rulesSrc.questionMs === 'number' && Number.isInteger(rulesSrc.questionMs) &&
        rulesSrc.questionMs >= 5_000 && rulesSrc.questionMs <= 600_000)
    ) ? rulesSrc.questionMs : base.rules.questionMs,
    mistakeHeal: rulesSrc && typeof rulesSrc.mistakeHeal === 'number' && Number.isInteger(rulesSrc.mistakeHeal) &&
      rulesSrc.mistakeHeal >= 0 && rulesSrc.mistakeHeal <= 5_000
      ? rulesSrc.mistakeHeal : base.rules.mistakeHeal,
    matchFormat: rulesSrc && (rulesSrc.matchFormat === 'BO1' || rulesSrc.matchFormat === 'BO3')
      ? rulesSrc.matchFormat : base.rules.matchFormat,
  }
  const aiDifficulty: Difficulty = pref.aiDifficulty === 'easy' || pref.aiDifficulty === 'normal' || pref.aiDifficulty === 'hard'
    ? pref.aiDifficulty : base.aiDifficulty
  const audio: AudioPreference = {
    bgm: typeof pref.audio?.bgm === 'boolean' ? pref.audio.bgm : base.audio.bgm,
    sfx: typeof pref.audio?.sfx === 'boolean' ? pref.audio.sfx : base.audio.sfx,
    voice: typeof pref.audio?.voice === 'boolean' ? pref.audio.voice : base.audio.voice,
    en: typeof pref.audio?.en === 'boolean' ? pref.audio.en : base.audio.en,
    autoRead: typeof pref.audio?.autoRead === 'boolean' ? pref.audio.autoRead : base.audio.autoRead,
  }
  const perfMode: PerfModePreference = isPerfModePreference(pref.perfMode) ? pref.perfMode : 'auto'
  return {
    picks: {
      PVP: { P1: cleanSide('PVP', 'P1'), P2: cleanSide('PVP', 'P2') },
      PVE: { P1: cleanSide('PVE', 'P1'), P2: cleanSide('PVE', 'P2') },
    },
    rules,
    aiDifficulty,
    audio,
    perfMode,
  }
}

function parseStoredSnapshot(raw: unknown): StoredBanks | null {
  if (!raw || typeof raw !== 'object') return null
  const data = raw as Partial<StoredBanks>
  if (data.schemaVersion !== 1 || !Array.isArray(data.custom)) return null
  const customRaw = data.custom.filter(isValidBank).map((bank) => {
    const cleanCat = sanitizeCategoryName(bank.category)
    const cleanQuestions = bank.questions.map(normalizeQuestionDisabled)
    return stripUndefinedCategory({ ...bank, builtin: false, questions: cleanQuestions }, cleanCat)
  })
  const categories = sanitizeCategories(data.categories, customRaw)
  const custom = customRaw.map((bank) => {
    if (!bank.category) return bank
    const canonical = findCategoryCaseInsensitive(categories, bank.category) ?? bank.category
    return canonical === bank.category ? bank : { ...bank, category: canonical }
  })
  return {
    schemaVersion: 1,
    revision: typeof data.revision === 'number' && Number.isInteger(data.revision) && data.revision >= 0 ? data.revision : 0,
    changeId: typeof data.changeId === 'string' && data.changeId ? data.changeId : 'migrated',
    custom,
    categories,
    preferences: sanitizePreferences(data.preferences, custom),
  }
}

export interface StorageEnvironment {
  indexedDB?: IDBFactory
  localStorage?: Storage
}

function safeGlobalEnv(): StorageEnvironment {
  let indexedDB: IDBFactory | undefined
  let localStorage: Storage | undefined
  try {
    indexedDB = typeof globalThis !== 'undefined' ? (globalThis as { indexedDB?: IDBFactory }).indexedDB : undefined
  } catch {
    indexedDB = undefined
  }
  try {
    localStorage = typeof globalThis !== 'undefined' ? (globalThis as { localStorage?: Storage }).localStorage : undefined
  } catch {
    localStorage = undefined
  }
  return { indexedDB, localStorage }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('IDB_TIMEOUT')), ms)
    promise.then(
      (value) => { clearTimeout(timer); resolve(value) },
      (err) => { clearTimeout(timer); reject(err) },
    )
  })
}

export class BankStore {
  private view: BankStoreView
  private db: IDBDatabase | null = null
  private listeners = new Set<() => void>()
  private queue: Promise<unknown> = Promise.resolve()
  private closed = false
  private openGeneration = 0
  private hasUserMutation = false
  private readonly env: StorageEnvironment

  constructor(env?: StorageEnvironment) {
    this.env = env ?? safeGlobalEnv()
    this.view = {
      snapshot: defaultSnapshot(),
      tier: 'memory',
      persisted: false,
      notices: [],
    }
  }

  getSnapshot = () => this.view

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private emit() {
    for (const listener of this.listeners) listener()
  }

  private openIdb(): Promise<IDBDatabase> {
    return withTimeout(new Promise<IDBDatabase>((resolve, reject) => {
      let factory: IDBFactory | undefined
      try {
        factory = this.env.indexedDB
      } catch (err) {
        reject(err)
        return
      }
      if (!factory) {
        reject(new Error('NO_IDB'))
        return
      }
      let req: IDBOpenDBRequest
      try {
        req = factory.open(IDB_NAME, 1)
      } catch (err) {
        reject(err)
        return
      }
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE)
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error ?? new Error('IDB_OPEN_FAILED'))
      req.onblocked = () => reject(new Error('IDB_BLOCKED'))
    }), IDB_TIMEOUT_MS)
  }

  private readIdb(db: IDBDatabase): Promise<{ data: StoredBanks | null; corrupted: boolean }> {
    return withTimeout(new Promise<{ data: StoredBanks | null; corrupted: boolean }>((resolve, reject) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly')
        const req = tx.objectStore(IDB_STORE).get(IDB_KEY)
        req.onsuccess = () => {
          if (req.result === undefined || req.result === null) {
            resolve({ data: null, corrupted: false })
            return
          }
          const parsed = parseStoredSnapshot(req.result)
          resolve({ data: parsed, corrupted: parsed === null })
        }
        req.onerror = () => reject(req.error ?? new Error('IDB_READ_FAILED'))
      } catch (err) {
        reject(err)
      }
    }), IDB_TIMEOUT_MS)
  }

  private writeIdb(db: IDBDatabase, snapshot: StoredBanks): Promise<void> {
    return withTimeout(new Promise<void>((resolve, reject) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite')
        tx.objectStore(IDB_STORE).put(snapshot, IDB_KEY)
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error ?? new Error('IDB_WRITE_FAILED'))
        tx.onabort = () => reject(tx.error ?? new Error('IDB_ABORTED'))
      } catch (err) {
        reject(err)
      }
    }), IDB_TIMEOUT_MS)
  }

  private readLocalStorage(): { ok: true; data: StoredBanks | null; corrupted: boolean } | { ok: false } {
    let storage: Storage | undefined
    try {
      storage = this.env.localStorage
    } catch {
      return { ok: false }
    }
    if (!storage) return { ok: false }

    let raw: string | null
    try {
      raw = storage.getItem(LS_KEY)
    } catch {
      return { ok: false }
    }

    if (raw === null) {
      try {
        const probe = '__qc_probe__'
        storage.setItem(probe, '1')
        storage.removeItem(probe)
        return { ok: true, data: null, corrupted: false }
      } catch {
        return { ok: false }
      }
    }

    let parsed: StoredBanks | null = null
    try {
      parsed = parseStoredSnapshot(JSON.parse(raw))
    } catch {
      parsed = null
    }

    if (parsed !== null) {
      return { ok: true, data: parsed, corrupted: false }
    }

    // Corrupt JSON/schema: verify whether localStorage is still writable instead of degrading to memory.
    try {
      const probe = '__qc_probe__'
      storage.setItem(probe, '1')
      storage.removeItem(probe)
      return { ok: true, data: null, corrupted: true }
    } catch {
      return { ok: false }
    }
  }

  private writeLocalStorage(snapshot: StoredBanks): boolean {
    try {
      const storage = this.env.localStorage
      if (!storage) return false
      storage.setItem(LS_KEY, JSON.stringify(snapshot))
      return true
    } catch {
      return false
    }
  }

  private async persistSnapshot(snapshot: StoredBanks) {
    let tier = this.view.tier
    let persisted = false
    const notices = new Set<'TEMPORARY' | 'PREVIOUS_DATA_UNAVAILABLE'>(
      this.view.notices.filter((n) => n === 'PREVIOUS_DATA_UNAVAILABLE'),
    )

    if (tier === 'indexeddb' && this.db) {
      try {
        await this.writeIdb(this.db, snapshot)
        persisted = true
      } catch {
        this.closeIdb()
        tier = 'localStorage'
      }
    }

    if (!persisted && tier === 'localStorage') {
      if (this.writeLocalStorage(snapshot)) {
        persisted = true
      } else {
        tier = 'memory'
      }
    }

    if (!persisted) {
      tier = 'memory'
      notices.add('TEMPORARY')
    }

    const nextNotices = [...notices]
    const changed = this.view.tier !== tier || this.view.persisted !== persisted ||
      this.view.notices.length !== nextNotices.length ||
      this.view.notices.some((n, i) => n !== nextNotices[i])
    if (changed) {
      // Never roll back newer optimistic this.view.snapshot when updating storage tier metadata.
      this.view = { ...this.view, tier, persisted, notices: nextNotices }
      this.emit()
    }
  }

  async open(): Promise<BankStoreView> {
    this.closed = false
    const gen = ++this.openGeneration
    const notices: ('TEMPORARY' | 'PREVIOUS_DATA_UNAVAILABLE')[] = []
    let idbData: StoredBanks | null = null
    let idbReady = false
    let idbCorrupted = false
    let openedDb: IDBDatabase | null = null

    try {
      const db = await this.openIdb()
      if (this.closed || gen !== this.openGeneration) {
        try { db.close() } catch { /* ignore */ }
        return this.view
      }
      openedDb = db
      const readRes = await this.readIdb(db)
      if (this.closed || gen !== this.openGeneration) {
        try { db.close() } catch { /* ignore */ }
        return this.view
      }
      this.closeIdb()
      this.db = db
      idbData = readRes.data
      idbCorrupted = readRes.corrupted
      idbReady = true
    } catch {
      if (openedDb) {
        try { openedDb.close() } catch { /* ignore */ }
      }
      this.closeIdb()
    }

    if (this.closed || gen !== this.openGeneration) return this.view

    const lsProbe = this.readLocalStorage()
    const lsData = lsProbe.ok ? lsProbe.data : null
    const lsCorrupted = lsProbe.ok && lsProbe.corrupted
    if (idbCorrupted || lsCorrupted) notices.push('PREVIOUS_DATA_UNAVAILABLE')

    const nextTier: StorageTier = idbReady ? 'indexeddb' : lsProbe.ok ? 'localStorage' : 'memory'
    const nextPersisted = nextTier !== 'memory'
    if (!nextPersisted) notices.push('TEMPORARY')

    // If the user already mutated preferences/banks before slow open() resolved, never clobber their changes!
    if (this.hasUserMutation) {
      const mergedNotices = [...new Set([...this.view.notices.filter((n) => n !== 'TEMPORARY'), ...notices])]
      this.view = {
        ...this.view,
        tier: nextTier,
        persisted: nextPersisted,
        notices: mergedNotices,
      }
      this.emit()
      if (nextPersisted) {
        const toFlush = this.view.snapshot
        const flushTask = this.queue.then(() => this.persistSnapshot(toFlush))
        this.queue = flushTask.catch(() => {})
        await flushTask
      }
      return this.view
    }

    if (idbReady) {
      const chosen = idbData && (!lsData || idbData.revision >= lsData.revision)
        ? idbData
        : (lsData ?? defaultSnapshot())
      this.view = { snapshot: chosen, tier: 'indexeddb', persisted: true, notices }
      this.emit()
      return this.view
    }

    if (lsProbe.ok) {
      this.view = { snapshot: lsData ?? defaultSnapshot(), tier: 'localStorage', persisted: true, notices }
      this.emit()
      return this.view
    }

    this.view = { snapshot: defaultSnapshot(), tier: 'memory', persisted: false, notices }
    this.emit()
    return this.view
  }

  private applyMutation(current: StoredBanks, mutation: StoreMutation): StoredBanks | null {
    const nextRevision = current.revision + 1
    const changeId = makeChangeId()
    const currentCategories = sanitizeCategories(current.categories, current.custom)

    switch (mutation.type) {
      case 'IMPORT': {
        if (!isValidBank(mutation.bank)) return null
        const rawCleanCat = sanitizeCategoryName(mutation.bank.category)
        const cleanCategory = rawCleanCat
          ? (findCategoryCaseInsensitive(currentCategories, rawCleanCat) ?? rawCleanCat)
          : undefined
        const bank = stripUndefinedCategory({
          ...mutation.bank,
          builtin: false,
          createdAt: mutation.bank.createdAt ?? Date.now(),
        }, cleanCategory)
        const exists = current.custom.some((item) => item.id === bank.id)
        const custom = exists
          ? current.custom.map((item) => item.id === bank.id ? bank : item)
          : [bank, ...current.custom]
        const categories = cleanCategory && !currentCategories.includes(cleanCategory)
          ? [...currentCategories, cleanCategory]
          : currentCategories
        let preferences = current.preferences
        if (mutation.useIn && mutation.useIn.sides.length > 0) {
          const { mode, sides } = mutation.useIn
          const updatedMode = { ...preferences.picks[mode] }
          for (const side of sides) {
            updatedMode[side] = { ...updatedMode[side], bankId: bank.id }
          }
          preferences = { ...preferences, picks: { ...preferences.picks, [mode]: updatedMode } }
        }
        return { ...current, revision: nextRevision, changeId, custom, categories, preferences }
      }
      case 'RENAME': {
        const trimmed = mutation.name.trim()
        if (!trimmed) return null
        if (!current.custom.some((item) => item.id === mutation.bankId)) return null
        const custom = current.custom.map((item) => item.id === mutation.bankId ? { ...item, name: trimmed } : item)
        return { ...current, revision: nextRevision, changeId, custom, categories: currentCategories }
      }
      case 'DELETE': {
        if (!current.custom.some((item) => item.id === mutation.bankId)) return null
        const custom = current.custom.filter((item) => item.id !== mutation.bankId)
        const fallbackMode = (mode: BattleMode) => {
          const next = { ...current.preferences.picks[mode] }
          for (const side of SIDES) {
            if (next[side].bankId === mutation.bankId) {
              next[side] = { ...next[side], bankId: DEFAULT_BANK_IDS[side] }
            }
          }
          return next
        }
        const preferences: Preferences = {
          ...current.preferences,
          picks: { PVP: fallbackMode('PVP'), PVE: fallbackMode('PVE') },
        }
        return { ...current, revision: nextRevision, changeId, custom, categories: currentCategories, preferences }
      }
      case 'UPDATE_QUESTION': {
        if ((BUILTIN_BANK_IDS as readonly string[]).includes(mutation.bankId)) return null
        const target = current.custom.find((item) => item.id === mutation.bankId)
        if (!target) return null
        const existingQ = target.questions.find((q) => q.id === mutation.questionId)
        if (!existingQ) return null
        const validated = validateQuestionDraft({
          id: mutation.questionId,
          stem: mutation.nextQuestion.stem,
          options: mutation.nextQuestion.options,
          answer: mutation.nextQuestion.answer,
          difficulty: mutation.nextQuestion.difficulty,
          speechText: mutation.nextQuestion.speechText,
          phonetic: mutation.nextQuestion.phonetic,
          tag: mutation.nextQuestion.tag,
          explanation: mutation.nextQuestion.explanation,
        }, mutation.questionId)
        if (!validated.ok) return null
        const savedQ: Question = existingQ.disabled ? { ...validated.question, disabled: true } : validated.question
        const nextQuestions = target.questions.map((q) =>
          q.id === mutation.questionId ? savedQ : q,
        )
        const nextLanguage = computeBankLanguage(nextQuestions)
        const custom = current.custom.map((item) =>
          item.id === mutation.bankId
            ? { ...item, questions: nextQuestions, language: nextLanguage }
            : item,
        )
        return { ...current, revision: nextRevision, changeId, custom, categories: currentCategories }
      }
      case 'ADD_QUESTION': {
        if ((BUILTIN_BANK_IDS as readonly string[]).includes(mutation.bankId)) return null
        const target = current.custom.find((item) => item.id === mutation.bankId)
        if (!target) return null
        const validated = validateQuestionDraft({
          id: mutation.question.id,
          stem: mutation.question.stem,
          options: mutation.question.options,
          answer: mutation.question.answer,
          difficulty: mutation.question.difficulty,
          speechText: mutation.question.speechText,
          phonetic: mutation.question.phonetic,
          tag: mutation.question.tag,
          explanation: mutation.question.explanation,
        }, mutation.question.id)
        if (!validated.ok) return null
        const existingIds = new Set(target.questions.map((q) => q.id))
        let qId = validated.question.id
        let suffix = 1
        while (existingIds.has(qId)) {
          qId = `${validated.question.id}-${suffix++}`
        }
        const appended: Question = qId === validated.question.id ? validated.question : { ...validated.question, id: qId }
        const nextQuestions = [...target.questions, appended]
        const nextLanguage = computeBankLanguage(nextQuestions)
        const custom = current.custom.map((item) =>
          item.id === mutation.bankId
            ? { ...item, questions: nextQuestions, language: nextLanguage }
            : item,
        )
        return { ...current, revision: nextRevision, changeId, custom, categories: currentCategories }
      }
      case 'TOGGLE_QUESTION_DISABLED': {
        if ((BUILTIN_BANK_IDS as readonly string[]).includes(mutation.bankId)) return null
        const target = current.custom.find((item) => item.id === mutation.bankId)
        if (!target) return null
        const existingQ = target.questions.find((q) => q.id === mutation.questionId)
        if (!existingQ) return null
        const alreadyDisabled = existingQ.disabled === true
        if (mutation.disabled && !alreadyDisabled) {
          if (activeQuestionsOf(target).length <= 4) return null
        }
        const nextQuestions = target.questions.map((q) => {
          if (q.id !== mutation.questionId) return q
          if (mutation.disabled) return { ...q, disabled: true }
          return normalizeQuestionDisabled({ ...q, disabled: false })
        })
        const nextLanguage = computeBankLanguage(nextQuestions)
        const custom = current.custom.map((item) =>
          item.id === mutation.bankId
            ? { ...item, questions: nextQuestions, language: nextLanguage }
            : item,
        )
        return { ...current, revision: nextRevision, changeId, custom, categories: currentCategories }
      }
      case 'CREATE_CATEGORY': {
        const check = validateCategoryName(mutation.name)
        if (!check.ok) return null
        if (findCategoryCaseInsensitive(currentCategories, check.name)) return null
        return {
          ...current,
          revision: nextRevision,
          changeId,
          categories: [...currentCategories, check.name],
        }
      }
      case 'RENAME_CATEGORY': {
        const oldName = mutation.oldName.trim()
        if (!oldName || !currentCategories.includes(oldName)) return null
        const check = validateCategoryName(mutation.newName)
        if (!check.ok) return null
        if (check.name === oldName || findCategoryCaseInsensitive(currentCategories, check.name, oldName)) return null
        const categories = currentCategories.map((cat) => (cat === oldName ? check.name : cat))
        const custom = current.custom.map((bank) =>
          bank.category === oldName ? { ...bank, category: check.name } : bank,
        )
        return { ...current, revision: nextRevision, changeId, custom, categories }
      }
      case 'RENAME_UNCATEGORIZED': {
        const check = validateCategoryName(mutation.newName)
        if (!check.ok) return null
        const hasUncategorized = current.custom.some((bank) => !bank.category)
        if (!hasUncategorized) return null
        const existingMatch = findCategoryCaseInsensitive(currentCategories, check.name)
        const targetCategory = existingMatch ?? check.name
        const categories = existingMatch ? currentCategories : [...currentCategories, targetCategory]
        const custom = current.custom.map((bank) =>
          !bank.category ? { ...bank, category: targetCategory } : bank,
        )
        return { ...current, revision: nextRevision, changeId, custom, categories }
      }
      case 'DELETE_CATEGORY': {
        const targetName = mutation.name.trim()
        if (!targetName) return null
        const existsInList = currentCategories.includes(targetName)
        const existsOnBank = current.custom.some((bank) => bank.category === targetName)
        if (!existsInList && !existsOnBank) return null
        const categories = currentCategories.filter((cat) => cat !== targetName)
        const custom = current.custom.map((bank) =>
          bank.category === targetName ? stripUndefinedCategory(bank, undefined) : bank,
        )
        return { ...current, revision: nextRevision, changeId, custom, categories }
      }
      case 'SET_BANK_CATEGORY': {
        if ((BUILTIN_BANK_IDS as readonly string[]).includes(mutation.bankId)) return null
        if (!current.custom.some((item) => item.id === mutation.bankId)) return null
        let targetCategory: string | undefined
        if (mutation.category !== undefined) {
          const check = validateCategoryName(mutation.category)
          if (!check.ok) return null
          targetCategory = findCategoryCaseInsensitive(currentCategories, check.name) ?? check.name
        }
        const custom = current.custom.map((item) =>
          item.id === mutation.bankId ? stripUndefinedCategory(item, targetCategory) : item,
        )
        const categories = targetCategory && !currentCategories.includes(targetCategory)
          ? [...currentCategories, targetCategory]
          : currentCategories
        return { ...current, revision: nextRevision, changeId, custom, categories }
      }
      case 'RESTORE_BACKUP': {
        const validIncoming = mutation.backup.custom
          .filter(isValidBank)
          .map((bank) => {
            const cleanCat = sanitizeCategoryName(bank.category)
            const cleanQuestions = bank.questions.map(normalizeQuestionDisabled)
            return stripUndefinedCategory({
              ...bank,
              builtin: false,
              language: computeBankLanguage(cleanQuestions),
              questions: cleanQuestions,
            }, cleanCat)
          })

        if (mutation.mode === 'replace') {
          const categories = sanitizeCategories(mutation.backup.categories, validIncoming)
          const seenIds = new Set<string>(BUILTIN_BANK_IDS)
          const custom = validIncoming.map((bank, idx) => {
            let id = bank.id
            let n = 2
            while (seenIds.has(id)) id = `${bank.id}-${idx}-${n++}`
            seenIds.add(id)
            const canonicalCat = bank.category
              ? (findCategoryCaseInsensitive(categories, bank.category) ?? bank.category)
              : undefined
            return stripUndefinedCategory({ ...bank, id }, canonicalCat)
          })
          const preferences = sanitizePreferences(current.preferences, custom)
          return { ...current, revision: nextRevision, changeId, custom, categories, preferences }
        }

        // mode === 'merge': preserve all current categories & custom banks; deduplicate & auto-rename conflicts
        const categories = sanitizeCategories(
          [...currentCategories, ...mutation.backup.categories],
          [...current.custom, ...validIncoming],
        )
        const usedIds = new Set<string>([
          ...BUILTIN_BANK_IDS,
          ...current.custom.map((b) => b.id),
        ])
        const usedNamesLower = new Set<string>(
          current.custom.map((b) => b.name.trim().toLowerCase()),
        )

        const mergedIncoming: BankSnapshot[] = []
        for (const bank of validIncoming) {
          let nextId = bank.id
          if (usedIds.has(nextId)) {
            let idx = 1
            do {
              nextId = `${bank.id}-bak-${idx++}`
            } while (usedIds.has(nextId))
          }
          usedIds.add(nextId)

          const baseName = bank.name.trim()
          let nextName = baseName
          if (usedNamesLower.has(nextName.toLowerCase())) {
            let suffix = 1
            do {
              nextName = suffix === 1 ? `${baseName} (备份)` : `${baseName} (备份 ${suffix})`
              suffix++
            } while (usedNamesLower.has(nextName.toLowerCase()))
          }
          usedNamesLower.add(nextName.toLowerCase())

          const canonicalCat = bank.category
            ? (findCategoryCaseInsensitive(categories, bank.category) ?? bank.category)
            : undefined
          mergedIncoming.push(
            stripUndefinedCategory({ ...bank, id: nextId, name: nextName }, canonicalCat),
          )
        }

        const custom = [...current.custom, ...mergedIncoming]
        return { ...current, revision: nextRevision, changeId, custom, categories }
      }
      case 'PREFERENCES': {
        const preferences = sanitizePreferences(mutation.preferences, current.custom)
        return { ...current, revision: nextRevision, changeId, categories: currentCategories, preferences }
      }
      case 'UPDATE_PREFERENCES': {
        const updated = mutation.updater(current.preferences)
        const preferences = sanitizePreferences(updated, current.custom)
        return { ...current, revision: nextRevision, changeId, categories: currentCategories, preferences }
      }
    }
  }

  commit(mutation: StoreMutation): Promise<StoreCommit> {
    // Synchronously compute and apply optimistic snapshot so rapid/concurrent UI clicks never lose updates.
    const next = this.applyMutation(this.view.snapshot, mutation)
    if (!next) return Promise.resolve({ ok: false, reason: 'INVALID', view: this.view })

    this.hasUserMutation = true
    this.view = { ...this.view, snapshot: next }
    this.emit()

    const task = this.queue.then(async (): Promise<StoreCommit> => {
      await this.persistSnapshot(next)
      return { ok: true, view: this.view }
    })
    this.queue = task.catch(() => {})
    return task
  }

  async updateQuestion(bankId: string, questionId: string, nextQuestion: Question): Promise<boolean> {
    const res = await this.commit({ type: 'UPDATE_QUESTION', bankId, questionId, nextQuestion })
    return res.ok
  }

  async createCategory(name: string): Promise<{ ok: boolean; name?: string; error?: string }> {
    const check = validateCategoryName(name)
    if (!check.ok) return { ok: false, error: check.error }
    const existing = sanitizeCategories(this.view.snapshot.categories, this.view.snapshot.custom)
    const conflict = findCategoryCaseInsensitive(existing, check.name)
    if (conflict) {
      return { ok: false, error: `分类「${conflict}」已存在` }
    }
    const res = await this.commit({ type: 'CREATE_CATEGORY', name: check.name })
    return res.ok ? { ok: true, name: check.name } : { ok: false, error: '创建分类失败，请重试' }
  }

  async renameCategory(oldName: string, newName: string): Promise<{ ok: boolean; error?: string }> {
    const trimmedOld = oldName.trim()
    const existing = sanitizeCategories(this.view.snapshot.categories, this.view.snapshot.custom)
    if (!trimmedOld || !existing.includes(trimmedOld)) {
      return { ok: false, error: '原分类不存在' }
    }
    const check = validateCategoryName(newName)
    if (!check.ok) return { ok: false, error: check.error }
    if (check.name === trimmedOld) {
      return { ok: false, error: '新分类名称与原名称相同' }
    }
    const conflict = findCategoryCaseInsensitive(existing, check.name, trimmedOld)
    if (conflict) {
      return { ok: false, error: `分类「${conflict}」已存在` }
    }
    const res = await this.commit({ type: 'RENAME_CATEGORY', oldName: trimmedOld, newName: check.name })
    return res.ok ? { ok: true } : { ok: false, error: '重命名分类失败，请重试' }
  }

  async deleteCategory(name: string): Promise<boolean> {
    const res = await this.commit({ type: 'DELETE_CATEGORY', name })
    return res.ok
  }

  async setBankCategory(bankId: string, category: string | undefined): Promise<boolean> {
    const res = await this.commit({ type: 'SET_BANK_CATEGORY', bankId, category })
    return res.ok
  }

  async addQuestion(
    bankId: string,
    nextQuestion: QuestionDraftInput,
  ): Promise<{ ok: boolean; question?: Question; error?: string }> {
    if ((BUILTIN_BANK_IDS as readonly string[]).includes(bankId)) {
      return { ok: false, error: '内置演示题库为只读，无法新增题目' }
    }
    const target = this.view.snapshot.custom.find((b) => b.id === bankId)
    if (!target) return { ok: false, error: '目标自定义题库不存在' }
    const existingIds = new Set(target.questions.map((q) => q.id))
    let generatedId = nextQuestion.id?.trim() || `${bankId}-q${Date.now().toString(36)}-${target.questions.length}`
    let suffix = 1
    while (existingIds.has(generatedId)) {
      generatedId = `${bankId}-q${Date.now().toString(36)}-${target.questions.length}-${suffix++}`
    }
    const validated = validateQuestionDraft({ ...nextQuestion, id: generatedId }, generatedId)
    if (!validated.ok) {
      return { ok: false, error: validated.issues[0]?.message ?? '题目内容校验未通过' }
    }
    const res = await this.commit({ type: 'ADD_QUESTION', bankId, question: validated.question })
    if (!res.ok) return { ok: false, error: '新增题目失败，请重试' }
    const updatedBank = res.view.snapshot.custom.find((b) => b.id === bankId)
    const saved = updatedBank?.questions[updatedBank.questions.length - 1]
    return { ok: true, question: saved ?? validated.question }
  }

  async toggleQuestionDisabled(
    bankId: string,
    questionId: string,
    disabled: boolean,
  ): Promise<{ ok: boolean; error?: string }> {
    if ((BUILTIN_BANK_IDS as readonly string[]).includes(bankId)) {
      return { ok: false, error: '内置演示题库为只读，无法屏蔽题目' }
    }
    const target = this.view.snapshot.custom.find((b) => b.id === bankId)
    if (!target) return { ok: false, error: '目标自定义题库不存在' }
    const existingQ = target.questions.find((q) => q.id === questionId)
    if (!existingQ) return { ok: false, error: '目标题目不存在' }
    if (disabled && !existingQ.disabled && activeQuestionsOf(target).length <= 4) {
      return { ok: false, error: '至少保留 4 道启用题，无法继续屏蔽' }
    }
    const res = await this.commit({ type: 'TOGGLE_QUESTION_DISABLED', bankId, questionId, disabled })
    return res.ok ? { ok: true } : { ok: false, error: '更新题目状态失败，请重试' }
  }

  async renameUncategorizedToCategory(
    newName: string,
  ): Promise<{ ok: boolean; targetCategory?: string; movedCount?: number; merged?: boolean; error?: string }> {
    const check = validateCategoryName(newName)
    if (!check.ok) return { ok: false, error: check.error }
    const uncatCount = this.view.snapshot.custom.filter((b) => !b.category).length
    if (uncatCount === 0) return { ok: false, error: '当前没有未分类题库' }
    const existing = sanitizeCategories(this.view.snapshot.categories, this.view.snapshot.custom)
    const matched = findCategoryCaseInsensitive(existing, check.name)
    const targetCategory = matched ?? check.name
    const res = await this.commit({ type: 'RENAME_UNCATEGORIZED', newName: check.name })
    if (!res.ok) return { ok: false, error: '归类未分类题库失败，请重试' }
    return { ok: true, targetCategory, movedCount: uncatCount, merged: Boolean(matched) }
  }

  async restoreBackup(
    backupData: Readonly<Pick<QuizClashFullBackup, 'categories' | 'custom'>>,
    mode: 'merge' | 'replace',
  ): Promise<{ ok: boolean; importedBanks: number; renamedBanks: number; totalCategories: number; error?: string }> {
    const prevCustom = this.view.snapshot.custom
    const prevNamesLower = new Set(prevCustom.map((b) => b.name.trim().toLowerCase()))
    const validIncoming = backupData.custom.filter(isValidBank)
    let expectedRenamed = 0
    if (mode === 'merge') {
      const seenNames = new Set(prevNamesLower)
      for (const b of validIncoming) {
        const key = b.name.trim().toLowerCase()
        if (seenNames.has(key)) expectedRenamed++
        seenNames.add(key)
      }
    }
    const res = await this.commit({ type: 'RESTORE_BACKUP', backup: backupData, mode })
    if (!res.ok) {
      return { ok: false, importedBanks: 0, renamedBanks: 0, totalCategories: 0, error: '恢复备份失败，请检查备份文件' }
    }
    const nextSnapshot = res.view.snapshot
    return {
      ok: true,
      importedBanks: validIncoming.length,
      renamedBanks: expectedRenamed,
      totalCategories: nextSnapshot.categories?.length ?? 0,
    }
  }

  private closeIdb() {
    try {
      this.db?.close()
    } catch {
      // ignore close errors
    }
    this.db = null
  }

  close() {
    this.closed = true
    this.openGeneration++
    this.closeIdb()
    this.listeners.clear()
  }
}
