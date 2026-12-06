import { describe, expect, test, vi } from 'vitest'
import { ARCADE_ICON_NAMES } from '../src/components/ui/ArcadeIcon'
import { DEFAULT_TUNING, TUNING_CONTROLS, validateTuning } from '../src/config/tuning'
import {
  FOOTER_SECONDARY_GUARD_MS,
  buildSplashTimeline,
  canSkipSplash,
  computeDefeatEncouragement,
  computeSplashMedals,
  countFighterMistakes,
  formatAccuracyLabel,
  formatDrawBadgeText,
  getSplashStage,
  handleSplashKeyDown,
  isPerfectPerformance,
  isSplashSkipKey,
  resolveSplashVariant,
  shouldMirrorSplashPortrait,
} from '../src/components/mvpSplashModel'
import type { FighterOutcome, Outcome } from '../src/engine/battleTypes'
import { config, match } from './fixtures'

function makeFighter(overrides: Partial<FighterOutcome> = {}): FighterOutcome {
  return {
    answered: 10,
    correct: 10,
    skipped: 0,
    responseTicks: 2400,
    maxCombo: 5,
    ults: 1,
    hp: 450,
    wrong: [],
    characterId: 'astra',
    bankId: 'en-g7',
    bankName: '初中一年级 · 英语核心词汇',
    damageTenths: 10,
    ...overrides,
  }
}

function makeOutcome(overrides: Partial<Outcome> = {}): Outcome {
  return {
    winner: 'P1',
    reason: 'KO',
    decidedBy: 'HP',
    matchFormat: 'BO1',
    wins: { P1: 1, P2: 0 },
    rounds: [{ round: 1, winner: 'P1', reason: 'KO', decidedBy: 'HP', hp: { P1: 450, P2: 0 } }],
    durationTicks: 6400,
    maxHp: 1000,
    finishedByUlt: false,
    fighters: {
      P1: makeFighter(),
      P2: makeFighter({ characterId: 'spark', hp: 0, answered: 8, correct: 5, maxCombo: 2, ults: 0 }),
    },
    ...overrides,
  }
}

describe('MvpSplash tuning and timeline controls', () => {
  test('exposes mvpSplashMs (1900, range 0..3500) and mvpSplashSkipMs (500) in tuning config', () => {
    expect(DEFAULT_TUNING.mvpSplashMs).toBe(1900)
    expect(DEFAULT_TUNING.mvpSplashSkipMs).toBe(500)
    expect(DEFAULT_TUNING.resultGuardMs).toBe(1000)

    const control = TUNING_CONTROLS.find(([key]) => key === 'mvpSplashMs')
    expect(control).toBeDefined()
    expect(control?.[2]).toBe(0)
    expect(control?.[3]).toBe(3500)

    expect(validateTuning(DEFAULT_TUNING, { mvpSplashMs: 0 }).mvpSplashMs).toBe(0)
    expect(validateTuning(DEFAULT_TUNING, { mvpSplashMs: 3500 }).mvpSplashMs).toBe(3500)
    expect(validateTuning(DEFAULT_TUNING, { mvpSplashMs: 9999 }).mvpSplashMs).toBe(3500)
    expect(validateTuning(DEFAULT_TUNING, { mvpSplashMs: -200 }).mvpSplashMs).toBe(0)
  })

  test('computes 3-stage timeline (0-250 / 250-1150 / 1150-1900) and enforces 500ms skip unlock', () => {
    const timeline = buildSplashTimeline(1900, 500, false)
    expect(timeline).toEqual({
      totalMs: 1900,
      sweepEndMs: 250,
      holdEndMs: 1150,
      skipUnlockMs: 500,
      reducedMotion: false,
    })

    expect(getSplashStage(0, timeline)).toBe('sweep')
    expect(getSplashStage(249, timeline)).toBe('sweep')
    expect(getSplashStage(250, timeline)).toBe('hold')
    expect(getSplashStage(650, timeline)).toBe('hold')
    expect(getSplashStage(1149, timeline)).toBe('hold')
    expect(getSplashStage(1150, timeline)).toBe('exit')
    expect(getSplashStage(1899, timeline)).toBe('exit')
    expect(getSplashStage(1900, timeline)).toBe('done')

    expect(canSkipSplash(0, timeline)).toBe(false)
    expect(canSkipSplash(499, timeline)).toBe(false)
    expect(canSkipSplash(500, timeline)).toBe(true)
    expect(canSkipSplash(1200, timeline)).toBe(true)
  })

  test('bypasses splash directly when mvpSplashMs === 0 and shortens to 300ms for prefers-reduced-motion', () => {
    const zero = buildSplashTimeline(0, 500, false)
    expect(zero.totalMs).toBe(0)
    expect(getSplashStage(0, zero)).toBe('done')
    expect(canSkipSplash(0, zero)).toBe(true)

    const reduced = buildSplashTimeline(1900, 500, true)
    expect(reduced.totalMs).toBe(300)
    expect(reduced.reducedMotion).toBe(true)
    expect(getSplashStage(299, reduced)).not.toBe('done')
    expect(getSplashStage(300, reduced)).toBe('done')
  })

  test('accepts only non-repeating Space / Enter / Escape for keyboard skip', () => {
    expect(isSplashSkipKey({ code: 'Space' })).toBe(true)
    expect(isSplashSkipKey({ code: 'Enter' })).toBe(true)
    expect(isSplashSkipKey({ code: 'Escape' })).toBe(true)
    expect(isSplashSkipKey({ code: 'Space', repeat: true })).toBe(false)
    expect(isSplashSkipKey({ code: 'Enter', ctrlKey: true })).toBe(false)
    expect(isSplashSkipKey({ code: 'Escape', altKey: true })).toBe(false)
    expect(isSplashSkipKey({ code: 'KeyA' })).toBe(false)
    expect(isSplashSkipKey({ code: 'Space', defaultPrevented: true })).toBe(false)
  })

  test('handleSplashKeyDown checks skip eligibility BEFORE preventDefault on real cancelable KeyboardEvent', () => {
    const makeCancelableKey = (code: string, opts: { repeat?: boolean; prePrevented?: boolean } = {}) => {
      // Simulate real browser KeyboardEvent({ cancelable: true }) where preventDefault() flips defaultPrevented to true
      const ev = {
        code,
        repeat: opts.repeat ?? false,
        isComposing: false,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        defaultPrevented: opts.prePrevented ?? false,
        preventDefault: vi.fn(() => { ev.defaultPrevented = true }),
        stopPropagation: vi.fn(),
      }
      return ev
    }

    // After 500ms unlock: Space / Enter / Escape MUST call preventDefault() AND still invoke onSkip()
    for (const code of ['Space', 'Enter', 'Escape'] as const) {
      const ev = makeCancelableKey(code)
      const onSkip = vi.fn()
      const skipped = handleSplashKeyDown(ev, true, onSkip)
      expect(skipped).toBe(true)
      expect(ev.preventDefault).toHaveBeenCalledOnce()
      expect(ev.stopPropagation).toHaveBeenCalledOnce()
      expect(ev.defaultPrevented).toBe(true)
      expect(onSkip).toHaveBeenCalledOnce()
    }

    // Before 500ms unlock: consumes key via preventDefault() but MUST NOT skip
    for (const code of ['Space', 'Enter', 'Escape'] as const) {
      const ev = makeCancelableKey(code)
      const onSkip = vi.fn()
      expect(handleSplashKeyDown(ev, false, onSkip)).toBe(false)
      expect(ev.preventDefault).toHaveBeenCalledOnce()
      expect(onSkip).not.toHaveBeenCalled()
    }

    // Repeat or already-prevented events MUST NOT skip
    const repeatEv = makeCancelableKey('Space', { repeat: true })
    const repeatSkip = vi.fn()
    expect(handleSplashKeyDown(repeatEv, true, repeatSkip)).toBe(false)
    expect(repeatSkip).not.toHaveBeenCalled()

    const prePreventedEv = makeCancelableKey('Enter', { prePrevented: true })
    const preSkip = vi.fn()
    expect(handleSplashKeyDown(prePreventedEv, true, preSkip)).toBe(false)
    expect(preSkip).not.toHaveBeenCalled()

    // Non-skip key does nothing
    const otherEv = makeCancelableKey('KeyA')
    const otherSkip = vi.fn()
    expect(handleSplashKeyDown(otherEv, true, otherSkip)).toBe(false)
    expect(otherEv.preventDefault).not.toHaveBeenCalled()
    expect(otherSkip).not.toHaveBeenCalled()
  })

  test('formats 0-answered accuracy as — and BO3 non-TIME_OVER draw badge accurately, plus 250ms footer secondary guard', () => {
    expect(formatAccuracyLabel(0, 0)).toBe('—')
    expect(formatAccuracyLabel(0, 4)).toBe('0%')
    expect(formatAccuracyLabel(16, 17)).toBe('94%')
    expect(formatAccuracyLabel(10, 10)).toBe('100%')

    expect(formatDrawBadgeText(makeOutcome({ winner: 'DRAW', matchFormat: 'BO3', reason: 'KO', wins: { P1: 1, P2: 1 } }))).toBe(
      'BO3 总分持平 · 势均力敌',
    )
    expect(formatDrawBadgeText(makeOutcome({ winner: 'DRAW', matchFormat: 'BO3', reason: 'TIME_OVER', wins: { P1: 1, P2: 1 } }))).toBe(
      'TIME OVER · 血量与正确率持平',
    )
    expect(formatDrawBadgeText(makeOutcome({ winner: 'DRAW', matchFormat: 'BO1', reason: 'TIME_OVER' }))).toBe(
      'TIME OVER · 血量与正确率持平',
    )

    expect(FOOTER_SECONDARY_GUARD_MS).toBe(250)
    expect(FOOTER_SECONDARY_GUARD_MS).toBeLessThan(DEFAULT_TUNING.resultGuardMs)
  })
})

describe('MvpSplash tri-state variant and strict data-driven medals', () => {
  test('routes PVP wins, PVE player wins, PVE AI wins, and DRAW into the three variants', () => {
    expect(resolveSplashVariant(makeOutcome({ winner: 'P1' }), 'PVP')).toBe('VICTORY')
    expect(resolveSplashVariant(makeOutcome({ winner: 'P2' }), 'PVP')).toBe('VICTORY')
    expect(resolveSplashVariant(makeOutcome({ winner: 'P1' }), 'PVE')).toBe('VICTORY')
    expect(resolveSplashVariant(makeOutcome({ winner: 'P2' }), 'PVE')).toBe('DEFEAT')
    expect(resolveSplashVariant(makeOutcome({ winner: 'DRAW' }), 'PVP')).toBe('DRAW')
    expect(resolveSplashVariant(makeOutcome({ winner: 'DRAW' }), 'PVE')).toBe('DRAW')
  })

  test('NEVER displays 零错完美 when accuracy is 94% (<100%) or wrongCount > 0 or answered === 0', () => {
    // 16/17 = 94% with 1 wrong entry
    const ninetyFour = makeOutcome({
      finishedByUlt: true,
      fighters: {
        P1: makeFighter({
          answered: 17,
          correct: 16,
          maxCombo: 7,
          ults: 1,
          hp: 412,
          wrong: [{
            questionId: 'q-1',
            stem: 'ephemeral',
            correctText: '短暂的',
            count: 1,
            selected: [{ text: '永恒的', count: 1 }],
          }],
        }),
        P2: makeFighter({ characterId: 'spark', hp: 0 }),
      },
    })
    expect(countFighterMistakes(ninetyFour.fighters.P1)).toBe(1)
    expect(isPerfectPerformance(ninetyFour.fighters.P1)).toBe(false)

    const medals94 = computeSplashMedals(ninetyFour, 'PVP')
    expect(medals94).toHaveLength(3)
    expect(medals94.map((m) => m.title)).toEqual(['必杀终结', '最高 7 连击', '命中率 94%'])
    expect(medals94.map((m) => m.icon)).toEqual(['flame', 'bolt', 'check'])
    expect(medals94.some((m) => m.title.includes('零错完美') || m.detail.includes('零错完美'))).toBe(false)

    // Even if wrong[] is empty but correct < answered (16/17), still MUST NOT emit 零错完美
    const mismatchTotals = makeOutcome({
      fighters: {
        P1: makeFighter({ answered: 17, correct: 16, wrong: [], ults: 0, maxCombo: 2 }),
        P2: makeFighter({ hp: 0 }),
      },
    })
    expect(isPerfectPerformance(mismatchTotals.fighters.P1)).toBe(false)
    const medalsMismatch = computeSplashMedals(mismatchTotals, 'PVP')
    expect(medalsMismatch.some((m) => m.title.includes('零错完美') || m.detail.includes('零错完美'))).toBe(false)
    expect(medalsMismatch.some((m) => m.title === '命中率 94%')).toBe(true)

    // answered === 0 MUST NOT emit 零错完美
    const zeroAnswered = makeOutcome({
      fighters: {
        P1: makeFighter({ answered: 0, correct: 0, wrong: [], ults: 0, maxCombo: 0 }),
        P2: makeFighter({ hp: 0 }),
      },
    })
    expect(isPerfectPerformance(zeroAnswered.fighters.P1)).toBe(false)
    expect(computeSplashMedals(zeroAnswered, 'PVP').some((m) => m.title.includes('零错完美'))).toBe(false)
  })

  test('awards 零错完美 · 命中率 100% ONLY when answered > 0 and wrongCount === 0', () => {
    const perfect = makeOutcome({
      finishedByUlt: false,
      fighters: {
        P1: makeFighter({ answered: 12, correct: 12, wrong: [], maxCombo: 6, ults: 1, hp: 720 }),
        P2: makeFighter({ hp: 0 }),
      },
    })
    expect(isPerfectPerformance(perfect.fighters.P1)).toBe(true)
    const medals = computeSplashMedals(perfect, 'PVP')
    expect(medals).toHaveLength(3)
    expect(medals.map((m) => m.title)).toEqual(['必杀压制', '最高 6 连击', '零错完美 · 命中率 100%'])
  })

  test('awards 残血逆转 when winner survives with <= 25% HP and caps total medals at 3', () => {
    const clutch = makeOutcome({
      maxHp: 1000,
      finishedByUlt: true,
      fighters: {
        P1: makeFighter({ hp: 180, answered: 12, correct: 10, maxCombo: 4, ults: 1 }),
        P2: makeFighter({ hp: 0 }),
      },
    })
    const medals = computeSplashMedals(clutch, 'PVE')
    expect(medals).toHaveLength(3)
    expect(medals.map((m) => m.id)).toEqual(['ult-finish', 'combo', 'comeback'])
    expect(medals.map((m) => m.icon)).toEqual(['flame', 'bolt', 'shield'])
    expect(medals[2]?.title).toBe('残血逆转')

    // Without ult, clutch + combo + accuracy fill all 3 slots cleanly
    const clutchNoUlt = makeOutcome({
      maxHp: 1000,
      finishedByUlt: false,
      fighters: {
        P1: makeFighter({ hp: 250, answered: 10, correct: 8, maxCombo: 3, ults: 0 }),
        P2: makeFighter({ hp: 0 }),
      },
    })
    const medalsNoUlt = computeSplashMedals(clutchNoUlt, 'PVP')
    expect(medalsNoUlt).toHaveLength(3)
    expect(medalsNoUlt.map((m) => m.id)).toEqual(['combo', 'comeback', 'accuracy'])
    expect(medalsNoUlt.map((m) => m.icon)).toEqual(['bolt', 'shield', 'check'])
    for (const m of [...medals, ...medalsNoUlt]) {
      expect(ARCADE_ICON_NAMES).toContain(m.icon)
    }
  })

  test('computes encouraging PVE DEFEAT medals and DRAW empty medal list', () => {
    const defeat = makeOutcome({
      winner: 'P2',
      maxHp: 1000,
      fighters: {
        P1: makeFighter({ hp: 0, answered: 10, correct: 8, maxCombo: 4, ults: 0 }),
        P2: makeFighter({ characterId: 'ignis', hp: 190, answered: 11, correct: 10 }),
      },
    })
    const defeatMedals = computeSplashMedals(defeat, 'PVE')
    expect(defeatMedals.length).toBeGreaterThanOrEqual(2)
    expect(defeatMedals.length).toBeLessThanOrEqual(3)
    expect(defeatMedals[0]?.title).toBe('最高 4 连击')
    expect(defeatMedals[0]?.icon).toBe('flame')
    expect(defeatMedals[1]?.title).toBe('命中率 80%')
    expect(defeatMedals[1]?.icon).toBe('check')
    expect(defeatMedals[2]?.icon).toBe('bolt')

    // Defeat with 0 answered falls back to gap medal with pvp-swords icon
    const defeatZero = makeOutcome({
      winner: 'P2',
      fighters: {
        P1: makeFighter({ hp: 0, answered: 0, correct: 0, maxCombo: 0, ults: 0 }),
        P2: makeFighter({ hp: 500 }),
      },
    })
    expect(computeSplashMedals(defeatZero, 'PVE')[0]?.icon).toBe('pvp-swords')

    // Victory with speed fallback uses timer icon
    const speedWin = makeOutcome({
      finishedByUlt: false,
      fighters: {
        P1: makeFighter({ hp: 900, answered: 4, correct: 3, maxCombo: 2, ults: 0 }),
        P2: makeFighter({ hp: 0 }),
      },
    })
    expect(computeSplashMedals(speedWin, 'PVP').map((m) => m.icon)).toEqual(['check', 'timer'])
    expect(computeDefeatEncouragement(defeat, 'hard')).toContain('宗师')
    expect(computeDefeatEncouragement(defeat, 'hard')).toContain('190 HP')

    const draw = makeOutcome({
      winner: 'DRAW',
      reason: 'TIME_OVER',
      decidedBy: 'TIE',
      fighters: {
        P1: makeFighter({ hp: 420 }),
        P2: makeFighter({ characterId: 'spark', hp: 420 }),
      },
    })
    expect(computeSplashMedals(draw, 'PVP')).toEqual([])

    // Native right-facing (astra/ignis/zero-x) mirror when facing left; native left-facing (aegis/gale/spark) mirror when facing right
    expect(shouldMirrorSplashPortrait('astra', 'right')).toBe(false)
    expect(shouldMirrorSplashPortrait('astra', 'left')).toBe(true)
    expect(shouldMirrorSplashPortrait('spark', 'left')).toBe(false)
    expect(shouldMirrorSplashPortrait('spark', 'right')).toBe(true)
  })
})

describe('BattleEngine Outcome metadata for MvpSplash', () => {
  test('records finishedByUlt=true on ultimate KO and false on normal answer KO, plus maxHp', () => {
    const ultGame = match({ ...config(), maxHp: 400 })
    ultGame.step(DEFAULT_TUNING.introMs)
    for (let i = 0; i < 4; i++) {
      ultGame.answer('P1', true)
      ultGame.step(160)
    }
    ultGame.runtime.ult('P1')
    ultGame.step(DEFAULT_TUNING.ultMs + 20)
    expect(ultGame.state().phase.kind).toBe('KO_SLOWMO')
    ultGame.step(DEFAULT_TUNING.finishMs)
    const ultPhase = ultGame.state().phase
    expect(ultPhase.kind).toBe('RESULT')
    if (ultPhase.kind === 'RESULT') {
      expect(ultPhase.result.maxHp).toBe(400)
      expect(ultPhase.result.finishedByUlt).toBe(true)
      expect(computeSplashMedals(ultPhase.result, 'PVP')[0]?.title).toBe('必杀终结')
    }

    const normalGame = match({ ...config(), maxHp: 120 })
    normalGame.step(DEFAULT_TUNING.introMs)
    for (let i = 0; i < 4 && normalGame.state().phase.kind === 'FIGHTING'; i++) {
      normalGame.answer('P1', true)
      normalGame.step(160)
    }
    expect(normalGame.state().phase.kind).toBe('KO_SLOWMO')
    normalGame.step(DEFAULT_TUNING.finishMs)
    const normalPhase = normalGame.state().phase
    expect(normalPhase.kind).toBe('RESULT')
    if (normalPhase.kind === 'RESULT') {
      expect(normalPhase.result.maxHp).toBe(120)
      expect(normalPhase.result.finishedByUlt).toBe(false)
    }
  })
})
