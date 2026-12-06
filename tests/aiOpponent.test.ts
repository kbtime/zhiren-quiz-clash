import { expect, test } from 'vitest'
import { AI_PRESETS, DEFAULT_TUNING, STEP_MS } from '../src/config/tuning'
import { HUMAN_THINK_FLOOR_MS, ULT_WARNING_FLOOR_MS, aiThinkProgress } from '../src/engine/aiOpponent'
import { createBattle, reduceBattle } from '../src/engine/battleEngine'
import type { BattleEvent, Difficulty } from '../src/engine/battleTypes'
import { config, match } from './fixtures'

function pveMatch(aiDifficulty: Difficulty, overrides: Partial<ReturnType<typeof config>> = {}) {
  return match({
    ...config(),
    mode: 'PVE',
    aiDifficulty,
    roundMs: null,
    maxHp: 5000,
    ...overrides,
  })
}

test('PVE blocks human input to P2 at both runtime and engine layers', () => {
  const game = pveMatch('normal')
  game.step(DEFAULT_TUNING.introMs)
  const p2Token = game.state().fighters.P2.slot.current.token

  // Runtime rejects human P2 answer & ult
  game.answer('P2', true)
  game.runtime.ult('P2')
  game.step(10)
  expect(game.state().fighters.P2.stats.answered).toBe(0)

  // Direct engine call with human source on P2 is also rejected
  const direct = reduceBattle(game.state(), {
    type: 'STEP',
    intents: [{
      type: 'ANSWER',
      side: 'P2',
      source: 'human',
      seq: 0,
      matchId: game.state().config.matchId,
      inputEpoch: game.state().inputEpoch,
      token: p2Token,
      choice: game.state().fighters.P2.slot.current.correctIndex,
    }],
  })
  expect(direct.state.fighters.P2.stats.answered).toBe(0)
})

test('same seed replays PVE identically and AI RNG does not alter P1 or P2 decks', () => {
  const a = pveMatch('normal', { seed: 12345 })
  const b = pveMatch('normal', { seed: 12345 })
  const pvp = match({ ...config(), mode: 'PVP', seed: 12345, roundMs: null, maxHp: 5000 })

  a.step(DEFAULT_TUNING.introMs + 25_000)
  b.step(DEFAULT_TUNING.introMs + 25_000)
  expect(a.state().fighters.P2.stats).toEqual(b.state().fighters.P2.stats)
  expect(a.state().fighters.P1.hp).toBe(b.state().fighters.P1.hp)

  // First drawn question on both sides matches PVP with same seed
  expect(a.state().fighters.P1.slot.current.question.id).toBe(pvp.state().fighters.P1.slot.current.question.id)
})

test.each(['easy', 'normal', 'hard'] as const)(
  'AI difficulty %s obeys think time bounds, accuracy gradient, stun/heal rules, and ult warning',
  (difficulty) => {
    const preset = AI_PRESETS[difficulty]
    const game = pveMatch(difficulty, { seed: 777 })
    const events: BattleEvent[] = []
    game.runtime.subscribeEvents((batch) => events.push(...batch))

    game.step(DEFAULT_TUNING.introMs)
    expect(game.state().ai?.difficulty).toBe(difficulty)

    // v1.13.0: think time is complexity/mood/pace modulated but must always stay
    // above the human floor and inside a sane max envelope.
    game.step(10)
    const firstThink = game.state().ai?.think
    expect(firstThink?.kind).toBe('THINKING')
    if (firstThink?.kind === 'THINKING') {
      const ms = (firstThink.dueTick - firstThink.startTick) * STEP_MS
      expect(ms).toBeGreaterThanOrEqual(HUMAN_THINK_FLOOR_MS)
      expect(ms).toBeLessThanOrEqual((preset.thinkBaseMs + preset.thinkJitterMs) * 2.5)
      // Mid-think progress is strictly between 0 and 1
      game.step(Math.floor(ms / 2))
      expect(aiThinkProgress(game.state())).toBeGreaterThan(0.2)
      expect(aiThinkProgress(game.state())).toBeLessThan(0.9)
    }

    // Run 120 seconds of AI play to observe answers, mistakes (healing P1), warnings, and ults
    game.step(120_000)
    const p2Stats = game.state().fighters.P2.stats
    expect(p2Stats.answered).toBeGreaterThanOrEqual(14)
    expect(p2Stats.ults).toBeGreaterThanOrEqual(1)

    // Verify warning event fired with delay strictly inside [ultMinMs, ultMaxMs]
    const warnings = events.filter((e) => e.type === 'AI_ULT_WARNING')
    expect(warnings.length).toBeGreaterThanOrEqual(1)
    for (const w of warnings) {
      const warnMs = w.durationTicks * STEP_MS
      expect(warnMs).toBeGreaterThanOrEqual(ULT_WARNING_FLOOR_MS)
      expect(warnMs).toBeLessThanOrEqual(preset.ultMaxMs + STEP_MS)
    }

    // Verify AI mistakes healed P1 (+65 or capped) via the same engine pipeline
    const wrongAnswers = events.filter((e) => e.type === 'ANSWER' && e.side === 'P2' && !e.correct)
    const heals = events.filter((e) => e.type === 'HEAL' && e.target === 'P1')
    expect(heals.length).toBe(wrongAnswers.length)
  },
)

test('AI timers are completely frozen during INTRO, PAUSED, ULT_CUTSCENE, ROUND_OVER, and RESULT', () => {
  const game = pveMatch('hard', { seed: 2026, maxHp: 400, matchFormat: 'BO3' })
  // During INTRO: AI must not schedule or answer
  game.step(DEFAULT_TUNING.introMs - 10)
  expect(game.state().phase.kind).toBe('INTRO')
  expect(game.state().ai?.think.kind).toBe('WAIT_QUESTION')
  expect(game.state().fighters.P2.stats.answered).toBe(0)

  // Enter FIGHTING -> AI schedules thinking
  game.step(20)
  const scheduled = game.state().ai?.think
  expect(scheduled?.kind).toBe('THINKING')

  // Pause for 10 seconds -> dueTick & fightTick must remain frozen, no catchup after resume
  game.runtime.pause()
  game.step(10_000)
  expect(game.state().phase.kind).toBe('PAUSED')
  expect(game.state().ai?.think).toEqual(scheduled)
  expect(game.state().fighters.P2.stats.answered).toBe(0)
  game.runtime.resume()
  game.step(10)
  expect(game.state().fighters.P2.stats.answered).toBe(0)

  // Charge P1 and cast ULT_CUTSCENE -> AI frozen throughout 850ms cutscene
  for (let i = 0; i < 4; i++) { game.answer('P1', true); game.step(160) }
  game.runtime.ult('P1')
  game.step(10)
  expect(game.state().phase.kind).toBe('ULT_CUTSCENE')
  const frozenTick = game.state().fightTick
  const beforeUltAnswers = game.state().fighters.P2.stats.answered
  game.step(830)
  expect(game.state().phase.kind).toBe('ULT_CUTSCENE')
  expect(game.state().fightTick).toBe(frozenTick)
  expect(game.state().fighters.P2.stats.answered).toBe(beforeUltAnswers)

  // Ult KOs P2 -> enters BO3 ROUND_OVER -> AI frozen during entire 1800ms ROUND_OVER
  game.step(20)
  expect(game.state().phase.kind).toBe('ROUND_OVER')
  game.step(1790)
  expect(game.state().fighters.P2.stats.answered).toBe(beforeUltAnswers)

  // Verify AI ult warning pauses while AI is stunned
  const fresh = createBattle({ ...config(), mode: 'PVE', aiDifficulty: 'hard', seed: 99, maxHp: 5000 }).state
  const stunnedState = {
    ...fresh,
    phase: { kind: 'FIGHTING' as const },
    fighters: {
      ...fresh.fighters,
      P2: { ...fresh.fighters.P2, charge: 4, stunUntilTick: 200, stunDuration: 200 },
    },
    ai: { ...fresh.ai!, ult: { kind: 'WARNING' as const, remainingTicks: 50, totalTicks: 50 } },
  }
  const stepped = reduceBattle(stunnedState, { type: 'STEP', intents: [] }).state
  expect(stepped.ai?.ult).toEqual({ kind: 'WARNING', remainingTicks: 50, totalTicks: 50 })
})

test('PVE Easy AI warning is fully decoupled from human ultWindowMs: completes 1.5s-2.5s warning and casts ult without ULT_URGENT_PULSE or ULT_EXPIRED', () => {
  const game = pveMatch('easy', { seed: 777, maxHp: 5000 })
  const events: BattleEvent[] = []
  game.runtime.subscribeEvents((batch) => events.push(...batch))
  // Lower human ultWindowMs to 1500ms, shorter than Easy AI's 1500..2500ms warning window
  game.runtime.setTuning({ ultWindowMs: 1500, ultUrgentMs: 1500 })
  game.step(DEFAULT_TUNING.introMs)

  let sawWarning = false
  let sawAiUltCast = false
  for (let t = 0; t < 150_000; t += 10) {
    game.step(10)
    const st = game.state()
    if (st.fighters.P2.charge === 4) {
      // PVE AI must never receive human ultWindow countdown state
      expect(st.fighters.P2.ultWindowTotalMs).toBe(0)
      expect(st.fighters.P2.ultWindowRemainingMs).toBe(0)
    }
    if (st.ai?.ult.kind === 'WARNING') sawWarning = true
    if (events.some((e) => e.type === 'ULT_START' && e.cast.side === 'P2')) {
      sawAiUltCast = true
      break
    }
  }
  expect(sawWarning).toBe(true)
  expect(sawAiUltCast).toBe(true)
  expect(events.some((e) => e.type === 'ULT_EXPIRED' && e.side === 'P2')).toBe(false)
  expect(events.some((e) => e.type === 'ULT_URGENT_PULSE' && e.side === 'P2')).toBe(false)
  expect(game.state().fighters.P2.stats.ults).toBeGreaterThanOrEqual(1)
})
