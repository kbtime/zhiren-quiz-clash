import { expect, test } from 'vitest'
import { DEFAULT_TUNING } from '../src/config/tuning'
import type { BattleEvent, Side } from '../src/engine/battleTypes'
import { bank, config, match } from './fixtures'

const INTRO_MS = DEFAULT_TUNING.introMs

function koSide(game: ReturnType<typeof match>, winner: Side) {
  while (game.state().phase.kind === 'FIGHTING') {
    if (game.state().fighters[winner].slot.kind === 'READY') {
      game.answer(winner, true)
    }
    game.step(10)
  }
}

test('BO3 2:0 wins match after round transition, resetting vitals while preserving stats and wrongbook', () => {
  const game = match({ ...config(), maxHp: 150, matchFormat: 'BO3' })
  const events: BattleEvent[] = []
  game.runtime.subscribeEvents((batch) => events.push(...batch))

  // Enter Round 1 FIGHTING
  game.step(INTRO_MS)
  expect(game.state().match).toMatchObject({ format: 'BO3', round: 1, winsNeeded: 2, wins: { P1: 0, P2: 0 } })

  // P1 makes 1 mistake (recorded in wrongbook), waits stun, then KOs P2
  const wrongQ1 = game.state().fighters.P1.slot.current.question.id
  game.answer('P1', false)
  game.step(1510)
  expect(game.state().fighters.P1.wrong).toHaveLength(1)
  expect(game.state().fighters.P1.wrong[0]?.questionId).toBe(wrongQ1)

  koSide(game, 'P1')
  expect(game.state().phase).toMatchObject({ kind: 'ROUND_OVER', round: 1, winner: 'P1', reason: 'KO' })
  expect(game.state().match.wins).toEqual({ P1: 1, P2: 0 })
  expect(events).toContainEqual(expect.objectContaining({ type: 'ROUND_FINISHED', round: 1, winner: 'P1' }))
  expect(events.some((e) => e.type === 'FINISHED')).toBe(false)

  // Advance through ROUND_OVER (1800ms) -> Round 2 INTRO
  game.step(1800)
  expect(game.state().phase.kind).toBe('INTRO')
  expect(game.state().match).toMatchObject({ round: 2, wins: { P1: 1, P2: 0 } })
  expect(game.state().fightTick).toBe(0)
  expect(game.state().fighters.P1).toMatchObject({ hp: 150, shield: 1, charge: 0, combo: 0, wrongStreak: 0 })
  expect(game.state().fighters.P2).toMatchObject({ hp: 150, shield: 1, charge: 0, combo: 0, wrongStreak: 0 })
  // Wrong questions and cumulative stats survive across BO3 rounds
  expect(game.state().fighters.P1.wrong).toHaveLength(1)
  expect(game.state().fighters.P1.stats.answered).toBeGreaterThan(1)

  // Round 2 FIGHTING -> P1 wins 2:0 -> KO_SLOWMO -> RESULT
  game.step(INTRO_MS)
  koSide(game, 'P1')
  expect(game.state().phase).toMatchObject({
    kind: 'KO_SLOWMO',
    result: { winner: 'P1', matchFormat: 'BO3', wins: { P1: 2, P2: 0 } },
  })
  game.step(1200)
  const phase = game.state().phase
  expect(phase.kind).toBe('RESULT')
  if (phase.kind === 'RESULT') {
    expect(phase.result.rounds).toHaveLength(2)
    expect(phase.result.fighters.P1.wrong).toHaveLength(1)
    expect(phase.result.fighters.P1.wrong[0]?.questionId).toBe(wrongQ1)
  }
})

test('BO3 2:1 comeback completes only when a fighter reaches 2 wins', () => {
  const game = match({ ...config(), maxHp: 120, matchFormat: 'BO3' })
  // R1: P1 wins
  game.step(INTRO_MS)
  koSide(game, 'P1')
  expect(game.state().match.wins).toEqual({ P1: 1, P2: 0 })
  // R2: P2 wins
  game.step(1800 + INTRO_MS)
  koSide(game, 'P2')
  expect(game.state().phase.kind).toBe('ROUND_OVER')
  expect(game.state().match.wins).toEqual({ P1: 1, P2: 1 })
  // R3: P2 wins 2:1
  game.step(1800 + INTRO_MS)
  koSide(game, 'P2')
  expect(game.state().phase).toMatchObject({
    kind: 'KO_SLOWMO',
    result: { winner: 'P2', matchFormat: 'BO3', wins: { P1: 1, P2: 2 } },
  })
  game.step(1200)
  const phase = game.state().phase
  if (phase.kind !== 'RESULT') throw new Error('Expected RESULT')
  expect(phase.result.rounds.map((r) => r.winner)).toEqual(['P1', 'P2', 'P2'])
})

test('BO3 caps strictly at 3 rounds for 0:0 triple draw, 1:0 win, and 1:1 draw', () => {
  // 0:0 triple draw -> ends after Round 3 as DRAW (never R4/3!)
  const tripleDraw = match({ ...config(), maxHp: 1000, roundMs: 20, matchFormat: 'BO3' })
  tripleDraw.step(INTRO_MS + 20)
  expect(tripleDraw.state().phase).toMatchObject({ kind: 'ROUND_OVER', round: 1, winner: 'DRAW' })
  tripleDraw.step(1800 + INTRO_MS + 20)
  expect(tripleDraw.state().phase).toMatchObject({ kind: 'ROUND_OVER', round: 2, winner: 'DRAW' })
  tripleDraw.step(1800 + INTRO_MS + 20)
  expect(tripleDraw.state().phase).toMatchObject({
    kind: 'TIME_OVER',
    result: { winner: 'DRAW', decidedBy: 'TIE', wins: { P1: 0, P2: 0 } },
  })
  tripleDraw.step(1200)
  const finalPhase = tripleDraw.state().phase
  expect(finalPhase.kind).toBe('RESULT')
  if (finalPhase.kind === 'RESULT') {
    expect(finalPhase.result.rounds).toHaveLength(3)
  }

  // 1:0 (P1 wins R1, R2 draw, R3 draw) -> P1 wins 1:0 after Round 3
  const oneZero = match({ ...config(), maxHp: 120, roundMs: 300, matchFormat: 'BO3' })
  oneZero.step(INTRO_MS)
  koSide(oneZero, 'P1')
  expect(oneZero.state().match.wins).toEqual({ P1: 1, P2: 0 })
  oneZero.step(1800 + INTRO_MS + 300) // R2 draw
  expect(oneZero.state().phase).toMatchObject({ kind: 'ROUND_OVER', round: 2, winner: 'DRAW' })
  oneZero.step(1800 + INTRO_MS + 300) // R3 draw -> match ends with P1 1:0
  expect(oneZero.state().phase).toMatchObject({
    kind: 'TIME_OVER',
    result: { winner: 'P1', wins: { P1: 1, P2: 0 } },
  })

  // 1:1 (P1 wins R1, P2 wins R2, R3 draw) -> DRAW after Round 3
  const oneOne = match({ ...config(), maxHp: 120, roundMs: 300, matchFormat: 'BO3' })
  oneOne.step(INTRO_MS)
  koSide(oneOne, 'P1')
  oneOne.step(1800 + INTRO_MS)
  koSide(oneOne, 'P2')
  expect(oneOne.state().match.wins).toEqual({ P1: 1, P2: 1 })
  oneOne.step(1800 + INTRO_MS + 300) // R3 draw
  expect(oneOne.state().phase).toMatchObject({
    kind: 'TIME_OVER',
    result: { winner: 'DRAW', decidedBy: 'TIE', wins: { P1: 1, P2: 1 } },
  })
})

test('wrongbook deduplicates repeated mistakes by questionId and tracks selection counts', () => {
  const smallBank = bank(4)
  const game = match({
    ...config(),
    maxHp: 1500,
    roundMs: null,
    fighters: {
      P1: { characterId: 'astra', bank: smallBank, damageTenths: 10 },
      P2: { characterId: 'spark', bank: smallBank, damageTenths: 10 },
    },
  })
  game.step(INTRO_MS)

  // Answer 8 questions wrong sequentially across a 4-question deck so every question repeats twice
  for (let i = 0; i < 8; i++) {
    const slot = game.state().fighters.P1.slot
    const wrongIdx = ((slot.current.correctIndex + 1 + (i % 2)) % 4) as 0 | 1 | 2 | 3
    game.runtime.answer('P1', slot.current.token, wrongIdx)
    game.step(3010)
  }

  const wrong = game.state().fighters.P1.wrong
  expect(wrong).toHaveLength(4)
  const totalCount = wrong.reduce((sum, item) => sum + item.count, 0)
  expect(totalCount).toBe(8)
  for (const item of wrong) {
    expect(item.count).toBe(2)
    expect(item.correctText).toBe('Correct')
    expect(item.selected.reduce((sum, s) => sum + s.count, 0)).toBe(2)
  }
})
