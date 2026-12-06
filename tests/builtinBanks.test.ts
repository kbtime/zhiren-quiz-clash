import { expect, test } from 'vitest'
import { BUILTIN_BANK_COUNT, BUILTIN_BANK_IDS, BUILTIN_QUESTION_TOTAL, DEFAULT_BANK_IDS as META_DEFAULT_BANK_IDS } from '../src/data/builtinBankMeta'
import { ARITHMETIC, BUILTIN_BANKS, DEFAULT_BANK_IDS, ENGLISH, POETRY, SCIENCE } from '../src/data/builtinBanks'
import { speechText } from '../src/engine/audioEngine'
import { CHOICES } from '../src/engine/battleTypes'

test('provides exactly 4 built-in banks with 35 unique valid questions each (140 total)', () => {
  expect(BUILTIN_BANKS).toHaveLength(4)
  expect(BUILTIN_BANKS.map((b) => b.id)).toEqual(['grade7-en', 'grade1-math', 'chinese-poetry', 'life-science'])
  expect(BUILTIN_BANKS).toEqual([ENGLISH, ARITHMETIC, POETRY, SCIENCE])

  let total = 0
  const globalIds = new Set<string>()
  for (const bank of BUILTIN_BANKS) {
    expect(bank.builtin).toBe(true)
    expect(bank.questions).toHaveLength(35)
    total += bank.questions.length

    const stems = new Set<string>()
    for (const q of bank.questions) {
      expect(q.id.trim().length).toBeGreaterThan(0)
      expect(globalIds.has(q.id)).toBe(false)
      globalIds.add(q.id)

      expect(q.stem.trim().length).toBeGreaterThan(0)
      expect(stems.has(q.stem)).toBe(false)
      stems.add(q.stem)

      expect(q.options).toHaveLength(4)
      expect(CHOICES).toContain(q.answer)
      const trimmedOpts = q.options.map((opt) => opt.trim())
      expect(trimmedOpts.every((opt) => opt.length > 0)).toBe(true)
      // All 4 options must be mutually exclusive
      expect(new Set(trimmedOpts).size).toBe(4)

      expect(q.tag?.trim().length).toBeGreaterThan(0)
      expect(q.explanation?.trim().length).toBeGreaterThan(0)
    }
  }
  expect(total).toBe(140)
  expect(BUILTIN_BANK_COUNT).toBe(BUILTIN_BANKS.length)
  expect(BUILTIN_QUESTION_TOTAL).toBe(total)
  expect([...BUILTIN_BANK_IDS]).toEqual(BUILTIN_BANKS.map((b) => b.id))
  expect(META_DEFAULT_BANK_IDS).toEqual(DEFAULT_BANK_IDS)
})

test('English built-in bank is marked language=en with phonetics and speechText', () => {
  expect(ENGLISH.language).toBe('en')
  for (const q of ENGLISH.questions) {
    expect(q.speechText).toBe(q.stem)
    expect(q.phonetic?.startsWith('/')).toBe(true)
    expect(speechText(q)).toBe(q.stem)
  }
})
