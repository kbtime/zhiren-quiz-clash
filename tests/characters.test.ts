import { describe, expect, test } from 'vitest'
import { CHARACTERS } from '../src/data/characters'
import { CHARACTER_IDS } from '../src/engine/battleTypes'

const EXPECTED_NAMES: Record<(typeof CHARACTER_IDS)[number], string> = {
  astra: '星语',
  gale: '凌风',
  ignis: '赤焰',
  aegis: '雷盾',
  'zero-x': '零号机',
  spark: '小闪电',
}

const LEGACY_ENGLISH_NAMES = /\b(ASTRA|GALE|IGNIS|AEGIS|ZERO-X|SPARK)\b/i
const PURE_CHINESE_NAME = /^[\u4e00-\u9fff]+$/

describe('characters pure-Chinese naming (v1.4.1)', () => {
  test('all 6 characters use pure Chinese display names without legacy English tokens', () => {
    expect(CHARACTER_IDS).toEqual(['astra', 'gale', 'ignis', 'aegis', 'zero-x', 'spark'])

    for (const id of CHARACTER_IDS) {
      const fighter = CHARACTERS[id]
      expect(fighter.name).toBe(EXPECTED_NAMES[id])
      expect(fighter.name).toMatch(PURE_CHINESE_NAME)
      expect(fighter.name).not.toMatch(LEGACY_ENGLISH_NAMES)
      expect(fighter.name).not.toContain('·')
      expect(fighter.quote).not.toMatch(/PROTOCOL ZERO/i)
    }

    expect(CHARACTERS['zero-x'].quote).toBe('执行终结协议——零度超载！')
  })
})
