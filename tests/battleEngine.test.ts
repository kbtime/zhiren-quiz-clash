import { expect, test } from 'vitest'
import { DEFAULT_TUNING, STEP_MS, validateTuning } from '../src/config/tuning'
import { createBattle, getIntroBeat, isUltUrgent, reduceBattle, secondsLeft } from '../src/engine/battleEngine'
import { BattleRuntime } from '../src/engine/battleRuntime'
import type { BattleEvent, BattleState, Side } from '../src/engine/battleTypes'
import { config, match } from './fixtures'

const INTRO_MS = DEFAULT_TUNING.introMs

function start(settings = config()) {
  const game = match(settings)
  game.step(INTRO_MS)
  return game
}

function eventsFor(runtime: ReturnType<typeof match>['runtime']) {
  const events: BattleEvent[] = []
  runtime.subscribeEvents((batch) => events.push(...batch))
  return events
}

test('initializes both sides and covers the first six combo damage tiers', () => {
  const { runtime, answer, step, state } = start()
  expect(state().fighters.P2).toMatchObject({ hp: 1000, shield: 1, charge: 0, combo: 0 })
  const events = eventsFor(runtime)
  for (let i = 0; i < 6; i++) {
    answer('P1')
    step(160)
  }
  const hits = events.filter((event) => event.type === 'HIT')
  expect(hits.map((event) => event.rawDamage)).toEqual([70, 77, 122, 77, 88, 133])
  expect(hits.map((event) => event.hpLost)).toEqual([21, 77, 122, 77, 88, 133])
  expect(hits.filter((event) => event.kind === 'TRIPLE')).toHaveLength(2)
  expect(state().fighters.P1.charge).toBe(4)
})

test('TC-CMB-002 an unlimited round stays active beyond the longest timed preset', () => {
  const { runtime, state, step } = start({ ...config(), roundMs: null })
  const events = eventsFor(runtime)
  step(121_000)
  expect(state().phase.kind).toBe('FIGHTING')
  expect(secondsLeft(state())).toBeNull()
  expect(events).toEqual([])
})

test('TC-CMB-007 four consecutive answers leave a full shield untouched', () => {
  const { runtime, state, step, answer } = start()
  const events = eventsFor(runtime)
  for (let i = 0; i < 4; i++) { answer('P1'); step(160) }
  expect(state().fighters.P1).toMatchObject({ combo: 4, shield: 1 })
  expect(events.some((event) => event.type === 'SHIELD_REFORGED')).toBe(false)
})

test('TC-CMB-011 a 122-damage triple hit consumes the shield and removes 37 HP', () => {
  const { runtime, state, step, answer } = start()
  for (let i = 0; i < 2; i++) { answer('P1'); step(160) }
  for (let i = 0; i < 4; i++) { answer('P2'); step(160) }
  const events = eventsFor(runtime)
  const { hp, shield } = state().fighters.P2
  expect(shield).toBe(1)
  answer('P1')
  step()
  expect(state().fighters.P2).toMatchObject({ shield: 0, hp: hp - 37 })
  expect(events).toContainEqual(expect.objectContaining({ type: 'HIT', kind: 'TRIPLE',
    rawDamage: 122, hpLost: 37, shieldBroken: true }))
})

test.each([4, 8, 12])('reforges shield at combo %i before same-step defense', (combo) => {
  const initial = createBattle(config()).state
  const state: BattleState = {
    ...initial,
    phase: { kind: 'FIGHTING' },
    fighters: {
      ...initial.fighters,
      P1: { ...initial.fighters.P1, combo: combo - 1, shield: 0 },
    },
  }
  const intent = (side: Side, seq: number) => ({
    type: 'ANSWER' as const, side, seq, matchId: state.config.matchId, inputEpoch: state.inputEpoch,
    token: state.fighters[side].slot.current.token, choice: state.fighters[side].slot.current.correctIndex,
  })
  const result = reduceBattle(state, { type: 'STEP', intents: [intent('P2', 0), intent('P1', 1)] })
  expect(result.state.fighters.P1.hp).toBe(979)
  expect(result.state.fighters.P1.shield).toBe(0)
  expect(result.events).toContainEqual(expect.objectContaining({ type: 'SHIELD_REFORGED', side: 'P1' }))
})

test('commits both sides together with independent multipliers and two rounding passes', () => {
  const options = config()
  const { runtime, answer, step, state } = start({
    ...options,
    fighters: { P1: { ...options.fighters.P1, damageTenths: 17 }, P2: { ...options.fighters.P2, damageTenths: 7 } },
  })
  answer('P1')
  answer('P2')
  step()
  expect([state().fighters.P1.hp, state().fighters.P2.hp]).toEqual([985, 964])
  const initial = createBattle(config()).state
  const altered: BattleState = {
    ...initial,
    config: { ...initial.config, fighters: { ...initial.config.fighters, P1: { ...initial.config.fighters.P1, damageTenths: 8 } } },
    phase: { kind: 'FIGHTING' },
    fighters: { ...initial.fighters, P1: { ...initial.fighters.P1, combo: 1 } },
  }
  expect(reduceBattle(altered, { type: 'STEP', intents: [{
    type: 'ANSWER', side: 'P1', seq: 0, matchId: altered.config.matchId, inputEpoch: altered.inputEpoch,
    token: altered.fighters.P1.slot.current.token, choice: altered.fighters.P1.slot.current.correctIndex,
  }] }).state.fighters.P2.hp).toBe(981)
  runtime.ult('P1')
  step()
  expect(state().phase.kind).toBe('FIGHTING')
})

test.each(['P1', 'P2'] as const)('first valid same-step ultimate belongs to %s', (first) => {
  const { runtime, answer, step, state } = start()
  const second = first === 'P1' ? 'P2' : 'P1'
  for (let i = 0; i < 4; i++) {
    answer('P1')
    answer('P2')
    step(i === 3 ? 10 : 160)
  }
  expect(state().fighters[first].slot.kind).toBe('FEEDBACK')
  runtime.ult(first)
  runtime.ult(second)
  step()
  const frozen = state().fightTick
  const hp = state().fighters[second].hp
  expect(state().phase).toMatchObject({ kind: 'ULT_CUTSCENE', cast: { side: first } })
  expect([state().fighters[first].charge, state().fighters[second].charge]).toEqual([0, 4])
  step(840)
  expect(state().fightTick).toBe(frozen)
  expect(state().fighters[second].hp).toBe(hp)
  step()
  expect(state().fighters[second].hp).toBe(hp - 190)
  expect(state().fightTick).toBe(frozen)
  expect(state().phase.kind).toBe('FIGHTING')
})

test('ultimate pierces a shield with cast-time damage and timing despite live changes', () => {
  const settings = config()
  const { runtime, answer, step, state } = start({
    ...settings,
    fighters: { ...settings.fighters, P1: { ...settings.fighters.P1, damageTenths: 17 } },
  })
  for (let i = 0; i < 3; i++) { answer('P1'); step(160) }
  answer('P1')
  runtime.ult('P1')
  step()
  expect(state().phase.kind).toBe('FIGHTING')
  runtime.ult('P1')
  step()
  expect(state().phase).toMatchObject({ cast: { rawDamage: 323 } })
  const opening = createBattle(config()).state
  const shielded: BattleState = { ...state(), fighters: { ...state().fighters, P2: { ...opening.fighters.P2 } } }
  const phase = state().phase
  if (phase.kind !== 'ULT_CUTSCENE') throw new Error('Expected accepted ultimate')
  const impact = reduceBattle({ ...shielded, phase: { ...phase, elapsed: 84 } }, { type: 'STEP', intents: [] })
  expect(impact.state.fighters.P2).toMatchObject({ hp: 677, shield: 0 })
  const hp = state().fighters.P2.hp
  runtime.setDamage('P1', 5)
  runtime.setCharacter('P1', 'gale')
  runtime.setTuning({ ultMs: 200, cameraZoom: 1.3 })
  expect(state().phase).toMatchObject({ cast: { characterId: 'astra', duration: 85, zoom: 1.15 } })
  step(840)
  expect(state().fighters.P2.hp).toBe(hp)
  step()
  expect(state().fighters.P2.hp).toBe(hp - 323)
})

test('wrong answer reveals for 500ms, extends only this side’s lock, and heals with a cap', () => {
  const { answer, step, state, runtime } = start()
  const events = eventsFor(runtime)
  answer('P1')
  answer('P2')
  step(160)
  let previous = state().fighters.P2.slot.current.token
  for (const duration of [1500, 2000, 2500, 3000, 3000]) {
    answer('P2', false)
    step()
    expect(state().fighters.P2.stunUntilTick! - state().fightTick).toBe(duration / 10)
    expect(state().fighters.P2).toMatchObject({ combo: 0, charge: 0 })
    expect(state().fighters.P1.hp).toBe(1000)
    step(490)
    expect(state().fighters.P2.slot.current.token).toBe(previous)
    step()
    expect(state().fighters.P2.slot.kind).toBe('WAIT_OPEN')
    previous = state().fighters.P2.slot.current.token
    step(duration - 510)
    expect(state().fighters.P2.slot.kind).toBe('WAIT_OPEN')
    step()
    expect(state().fighters.P2.slot.kind).toBe('READY')
  }
  expect(events).toContainEqual(expect.objectContaining({ type: 'HEAL', target: 'P1', restored: 21 }))
  expect(events).toContainEqual(expect.objectContaining({ type: 'HEAL', target: 'P1', atCap: true }))
})

test('TC-CMB-018 a correct answer resets the next wrong-answer stun to 1500ms', () => {
  const { state, step, answer } = start()
  answer('P1', false)
  step(1510)
  answer('P1', false)
  step(2010)
  expect(state().fighters.P1.wrongStreak).toBe(2)
  answer('P1')
  step(160)
  expect(state().fighters.P1.wrongStreak).toBe(0)
  answer('P1', false)
  step()
  expect(state().fighters.P1).toMatchObject({ wrongStreak: 1, stunUntilTick: state().fightTick + 150 })
})

test('full charge survives a wrong answer and human fighter can cast ultimate immediately during stun', () => {
  const { answer, step, state, runtime } = start({ ...config(), maxHp: 1500 })
  for (let i = 0; i < 4; i++) { answer('P1'); step(160) }
  expect(state().fighters.P1).toMatchObject({ charge: 4, ultWindowTotalMs: 5000 })
  expect(state().fighters.P1.ultWindowRemainingMs).toBe(4850)

  // Intentionally answer wrong -> enters 1500ms stun, charge & window stay active
  answer('P1', false)
  step(10)
  expect(state().phase.kind).toBe('FIGHTING')
  expect(state().fighters.P1.charge).toBe(4)
  expect(state().fighters.P1.stunUntilTick).toBe(state().fightTick + 150)

  // Mid-stun (500ms in): human ULT must fire immediately, clearing charge & 5s window while preserving stun lock
  step(500)
  const stunUntilBeforeCast = state().fighters.P1.stunUntilTick
  const p2HpBeforeCast = state().fighters.P2.hp
  runtime.ult('P1')
  step(10)
  expect(state().phase).toMatchObject({ kind: 'ULT_CUTSCENE', cast: { side: 'P1' } })
  expect(state().fighters.P1).toMatchObject({ charge: 0, ultWindowRemainingMs: 0, ultWindowTotalMs: 0 })

  // Finish 850ms cutscene -> deals 190 ult damage and returns to FIGHTING with remaining stun intact
  step(850)
  expect(state().phase.kind).toBe('FIGHTING')
  expect(state().fighters.P2.hp).toBe(p2HpBeforeCast - 190)
  expect(state().fighters.P1.stunUntilTick).toBe(stunUntilBeforeCast)
  expect(state().fighters.P1.charge).toBe(0)
})

test('the earliest same-step human ultimate request succeeds even if that side answered wrong on the same step', () => {
  const { answer, runtime, state, step } = start()
  for (let i = 0; i < 4; i++) {
    answer('P1')
    answer('P2')
    step(160)
  }
  answer('P1', false)
  runtime.ult('P1')
  runtime.ult('P2')
  step()
  expect(state().phase).toMatchObject({ kind: 'ULT_CUTSCENE', cast: { side: 'P1' } })
  expect([state().fighters.P1.charge, state().fighters.P2.charge]).toEqual([0, 4])
  expect(state().fighters.P1).toMatchObject({ ultWindowRemainingMs: 0, ultWindowTotalMs: 0 })
  expect(state().fighters.P2.ultWindowRemainingMs).toBeGreaterThan(0)
})

test('answer input arriving just before stun expiry cannot ride the unlock step, while human ult fires immediately during stun', () => {
  const { answer, runtime, state, step } = start()
  for (let i = 0; i < 4; i++) {
    answer('P1')
    step(160)
  }
  answer('P1', false)
  step(10)
  step(1499)
  // Answer press captured 1ms before stun expiry must be rejected and NOT ride into the unlock step
  answer('P1')
  step(1)
  expect(state().phase.kind).toBe('FIGHTING')
  expect(state().fighters.P1.slot.kind).toBe('READY')
  expect(state().fighters.P1.stats.answered).toBe(5)
  expect(state().fighters.P1.charge).toBe(4)

  // Answering wrong again enters stun, and human ULT still triggers immediately mid-stun
  answer('P1', false)
  step(10)
  expect(state().fighters.P1.stunUntilTick).not.toBeNull()
  runtime.ult('P1')
  step()
  expect(state().phase.kind).toBe('ULT_CUTSCENE')
  expect(state().fighters.P1).toMatchObject({ charge: 0, ultWindowRemainingMs: 0, ultWindowTotalMs: 0 })
})

test('uses absolute timing from committed feedback and validates live override values', () => {
  const { answer, step, state, runtime } = start()
  answer('P1')
  step()
  runtime.setTuning({ correctMs: 52, wrongRevealMs: -30, cameraZoom: NaN, hitstopNormalMs: 59 })
  expect(state().tuning).toMatchObject({ correctMs: 50, wrongRevealMs: 0, cameraZoom: 1.15, hitstopNormalMs: 59 })
  step(140)
  expect(state().fighters.P1.slot.kind).toBe('FEEDBACK')
  step()
  expect(state().fighters.P1.slot.kind).toBe('READY')
  answer('P1')
  step(50)
  expect(state().fighters.P1.slot.kind).toBe('FEEDBACK')
  step()
  expect(state().fighters.P1.slot.kind).toBe('READY')
})

test('intro and pause keep clocks still, and duplicate, stale and prior-match inputs are discarded', () => {
  const { runtime, step, answer, state } = match()
  const first = state().fighters.P1.slot.current.token
  answer('P1')
  step(INTRO_MS - 10)
  expect(state().phase.kind).toBe('INTRO')
  expect(state().fightTick).toBe(0)
  step()
  answer('P1')
  answer('P1')
  runtime.pause()
  step(1000)
  expect(state().phase.kind).toBe('PAUSED')
  expect(state().fightTick).toBe(0)
  runtime.resume()
  step()
  expect(state().fighters.P1.stats.answered).toBe(0)
  answer('P1')
  answer('P1')
  step(160)
  runtime.answer('P1', first, 0)
  step()
  expect(state().fighters.P1.stats.answered).toBe(1)
  runtime.restart(42)
  step(INTRO_MS)
  runtime.answer('P1', first, 0)
  step()
  expect(state().fighters.P1.stats.answered).toBe(0)
})

test('round deadline wins over answers and rejects late combat through result', () => {
  const { runtime, step, answer, state } = start({ ...config(), roundMs: 30 })
  const events = eventsFor(runtime)
  step(20)
  answer('P1')
  runtime.ult('P2')
  step()
  expect(state().phase).toMatchObject({ kind: 'TIME_OVER', result: { winner: 'DRAW' } })
  expect(state().fighters.P2.hp).toBe(1000)
  step(1200)
  expect(state().phase.kind).toBe('RESULT')
  answer('P2', false)
  step(100)
  expect(events.filter((event) => event.type === 'FINISHED')).toHaveLength(1)
})

test('KO locks the result before same-step wrong answer healing and rejects late input', () => {
  const { runtime, step, answer, state } = start({ ...config(), maxHp: 25 })
  answer('P1')
  step(160)
  const events = eventsFor(runtime)
  answer('P1')
  answer('P2', false)
  step()
  expect(state().phase).toMatchObject({ kind: 'KO_SLOWMO', result: { winner: 'P1' } })
  expect(state().fighters.P2.hp).toBe(0)
  expect(events.some((event) => event.type === 'HEAL')).toBe(false)
  answer('P1', false)
  step(1200)
  expect(state().fighters.P2.hp).toBe(0)
})

test('a delayed frame pauses within the same runtime without charging either clock', () => {
  let now = 0
  const runtime = new BattleRuntime(config(), () => now)
  now = 251
  runtime.advance(now)
  expect(runtime.getState().phase).toMatchObject({ kind: 'PAUSED', cause: 'clock-gap', resume: { elapsed: 0 } })
})

test('TC-FSM-011 ignores manual pause in INTRO and preserves the remaining fractional step', () => {
  const { runtime, state, step } = match()
  step(INTRO_MS - 1)
  expect(reduceBattle(state(), { type: 'PAUSE', cause: 'manual' }).state).toBe(state())
  runtime.pause()
  expect(state().phase).toMatchObject({ kind: 'INTRO', elapsed: INTRO_MS / STEP_MS - 1 })
  step(1)
  expect(state().phase.kind).toBe('FIGHTING')
})

test.each([
  [5, 35, 11, 61, 95], [7, 49, 15, 85, 133], [10, 70, 21, 122, 190],
  [13, 91, 27, 159, 247], [17, 119, 36, 207, 323], [20, 140, 42, 244, 380],
])('multiplier %i preserves the shield, triple, and ultimate rounding matrix', (tenths, raw, blocked, triple, ult) => {
  const { runtime, state, step, answer } = start({ ...config(), maxHp: 1500 })
  runtime.setDamage('P1', tenths)
  const events = eventsFor(runtime)
  for (let i = 0; i < 4; i++) { answer('P1'); step(160) }
  const first = events.find((event) => event.type === 'HIT')
  expect(first).toMatchObject({ rawDamage: raw, hpLost: blocked, shieldBroken: true })
  expect(events).toContainEqual(expect.objectContaining({ type: 'HIT', kind: 'TRIPLE', hpLost: triple }))
  runtime.ult('P1')
  step(860)
  expect(events).toContainEqual(expect.objectContaining({ type: 'HIT', kind: 'ULT', hpLost: ult }))
  expect(state().fighters.P1.combo).toBe(4)
})

test('unshielded opponents can both KO on the same step', () => {
  const { state, step, answer } = start({ ...config(), maxHp: 25 })
  answer('P1')
  answer('P2')
  step(160)
  answer('P2')
  answer('P1')
  step()
  expect(state().phase).toMatchObject({ kind: 'KO_SLOWMO', result: { winner: 'DRAW', decidedBy: 'TIE' } })
  expect([state().fighters.P1.hp, state().fighters.P2.hp]).toEqual([0, 0])
})

test('Time Over compares exact accuracy after a tie in HP', () => {
  const opening = createBattle({ ...config(), roundMs: 10 }).state
  const state: BattleState = {
    ...opening,
    phase: { kind: 'FIGHTING' },
    fighters: {
      P1: { ...opening.fighters.P1, stats: { ...opening.fighters.P1.stats, answered: 13, correct: 9 } },
      P2: { ...opening.fighters.P2, stats: { ...opening.fighters.P2.stats, answered: 19, correct: 13 } },
    },
  }
  expect(reduceBattle(state, { type: 'STEP', intents: [] }).state.phase)
    .toMatchObject({ kind: 'TIME_OVER', result: { winner: 'P1', decidedBy: 'ACCURACY' } })
})

test('wrong-answer recovery starts the next question deadline at unlock and skips without healing', () => {
  const { runtime, state, step, answer } = start({ ...config(), questionMs: 15_000, mistakeHeal: 0 })
  const events = eventsFor(runtime)
  answer('P1')
  step(160)
  answer('P1', false)
  step(10)
  expect(state().fighters.P2.hp).toBe(979)
  expect(state().fighters.P1.charge).toBe(0)
  step(1490)
  expect(state().fighters.P1.slot.kind).toBe('WAIT_OPEN')
  step()
  const { slot, stats } = state().fighters.P1
  expect(slot).toMatchObject({ kind: 'READY', openTick: state().fightTick, deadlineTick: state().fightTick + 1500 })
  step(14_990)
  runtime.answer('P1', slot.current.token, slot.current.correctIndex)
  step()
  expect(state().fighters.P1.stats).toMatchObject({ answered: stats.answered, skipped: 1 })
  expect(state().fighters.P1.slot.current.token).not.toBe(slot.current.token)
  expect(events.some((event) => event.type === 'HEAL')).toBe(false)
})

test('TC-FSM-011 ignores manual pause during a cast and resumes its exact progress after a hidden pause', () => {
  const { runtime, state, step, answer } = start({ ...config(), maxHp: 400 })
  for (let i = 0; i < 4; i++) { answer('P1'); step(160) }
  answer('P2', false)
  runtime.ult('P1')
  step()
  const frozen = state().fightTick
  step(240)
  expect(reduceBattle(state(), { type: 'PAUSE', cause: 'manual' }).state).toBe(state())
  runtime.pause()
  expect(state().phase).toMatchObject({ kind: 'ULT_CUTSCENE', elapsed: 24 })
  runtime.pause('hidden')
  step(1600)
  expect(state().phase).toMatchObject({ kind: 'PAUSED', cause: 'hidden', resume: { kind: 'ULT_CUTSCENE', elapsed: 24 } })
  runtime.resume()
  answer('P2')
  step(600)
  expect(state().phase).toMatchObject({ kind: 'ULT_CUTSCENE', elapsed: 84 })
  step(10)
  expect(state().phase).toMatchObject({ kind: 'KO_SLOWMO', result: { winner: 'P1' } })
  expect(state().fightTick).toBe(frozen)
  expect(state().fighters.P2.stats.answered).toBe(1)
  for (const cause of ['manual', 'hidden', 'clock-gap', 'renderer'] as const) runtime.pause(cause)
  expect(state().phase.kind).toBe('KO_SLOWMO')
})

test('the result restart guard protects a full second', () => {
  const { runtime, state, step } = start({ ...config(), roundMs: 10 })
  step(10)
  for (const cause of ['manual', 'hidden', 'clock-gap', 'renderer'] as const) runtime.pause(cause)
  expect(state().phase.kind).toBe('TIME_OVER')
  step(1200)
  for (const cause of ['manual', 'hidden', 'clock-gap', 'renderer'] as const) runtime.pause(cause)
  step(990)
  runtime.restart(44)
  expect(state().phase.kind).toBe('RESULT')
  step()
  runtime.restart(44)
  expect(state().phase.kind).toBe('INTRO')
  expect(state().fighters.P2.hp).toBe(1000)
})

test('getIntroBeat splits BO1 and BO3 R1/R2/R3 into 5 distinct beats, collapses short intro <800ms to 2 beats, and supports introMs=0 & 4000ms range', () => {
  expect(DEFAULT_TUNING.introMs).toBe(2850)
  expect(validateTuning(DEFAULT_TUNING, { introMs: 4000 }).introMs).toBe(4000)
  expect(validateTuning(DEFAULT_TUNING, { introMs: 0 }).introMs).toBe(0)

  // BO1: READY [0,0.35) -> 3 [0.35,0.52) -> 2 [0.52,0.69) -> 1 [0.69,0.85) -> FIGHT! [0.85,1.00]
  const bo1 = createBattle({ ...config(), matchFormat: 'BO1' }).state
  const atRatio = (base: BattleState, ratio: number) => {
    const duration = base.phase.kind === 'INTRO' ? base.phase.duration : 285
    return getIntroBeat({ ...base, phase: { kind: 'INTRO', elapsed: Math.min(duration - 1, Math.ceil(duration * ratio)), duration } })
  }
  expect(atRatio(bo1, 0.00)).toMatchObject({ index: 0, kind: 'ready', text: 'READY', voice: 'ready', isFight: false })
  expect(atRatio(bo1, 0.34)).toMatchObject({ index: 0, kind: 'ready', text: 'READY', voice: 'ready' })
  expect(atRatio(bo1, 0.35)).toMatchObject({ index: 1, kind: 'count', text: '3', voice: 'count3', isFight: false })
  expect(atRatio(bo1, 0.52)).toMatchObject({ index: 2, kind: 'count', text: '2', voice: 'count2', isFight: false })
  expect(atRatio(bo1, 0.69)).toMatchObject({ index: 3, kind: 'count', text: '1', voice: 'count1', isFight: false })
  expect(atRatio(bo1, 0.85)).toMatchObject({ index: 4, kind: 'fight', text: 'FIGHT!', voice: 'fight', isFight: true })
  expect(atRatio(bo1, 0.99)).toMatchObject({ index: 4, kind: 'fight', text: 'FIGHT!', voice: 'fight', isFight: true })
  const bo1Ids = [0.0, 0.35, 0.52, 0.69, 0.85].map((r) => atRatio(bo1, r)?.id)
  expect(new Set(bo1Ids).size).toBe(5)

  // BO3: ROUND 1 / ROUND 2 / FINAL ROUND with unique ids per round
  const bo3R1 = createBattle({ ...config(), matchFormat: 'BO3' }).state
  const bo3R2: BattleState = { ...bo3R1, match: { ...bo3R1.match, round: 2 } }
  const bo3R3: BattleState = { ...bo3R1, match: { ...bo3R1.match, round: 3 } }
  expect(atRatio(bo3R1, 0.05)).toMatchObject({ index: 0, text: 'ROUND 1', voice: 'round1' })
  expect(atRatio(bo3R2, 0.05)).toMatchObject({ index: 0, text: 'ROUND 2', voice: 'round2' })
  expect(atRatio(bo3R3, 0.05)).toMatchObject({ index: 0, text: 'FINAL ROUND', voice: 'final_round' })
  expect(atRatio(bo3R1, 0.85)?.id).not.toBe(atRatio(bo3R2, 0.85)?.id)

  // Short intro (0 < introMs < 800): collapses cleanly to 2 beats (READY / ROUND X -> FIGHT!)
  const shortBo1 = createBattle({ ...config(), matchFormat: 'BO1' }, { introMs: 500 }).state
  expect(atRatio(shortBo1, 0.00)).toMatchObject({ index: 0, kind: 'ready', text: 'READY', voice: 'ready' })
  expect(atRatio(shortBo1, 0.55)).toMatchObject({ index: 0, kind: 'ready', text: 'READY', voice: 'ready' })
  expect(atRatio(shortBo1, 0.60)).toMatchObject({ index: 4, kind: 'fight', text: 'FIGHT!', voice: 'fight', isFight: true })
  const shortBo3R3: BattleState = {
    ...createBattle({ ...config(), matchFormat: 'BO3' }, { introMs: 600 }).state,
    match: { format: 'BO3', round: 3, winsNeeded: 2, wins: { P1: 1, P2: 1 }, history: [], totalFightTicks: 0 },
  }
  expect(atRatio(shortBo3R3, 0.50)).toMatchObject({ index: 0, kind: 'ready', text: 'FINAL ROUND', voice: 'final_round' })
  expect(atRatio(shortBo3R3, 0.65)).toMatchObject({ index: 4, kind: 'fight', text: 'FIGHT!', voice: 'fight' })

  // Non-INTRO and introMs=0 return null, and introMs=0 skips immediately to FIGHTING on first step
  expect(getIntroBeat({ ...bo1, phase: { kind: 'FIGHTING' } })).toBeNull()
  const zeroIntro = createBattle(config(), { introMs: 0 }).state
  expect(getIntroBeat(zeroIntro)).toBeNull()
  expect(reduceBattle(zeroIntro, { type: 'STEP', intents: [] }).state.phase.kind).toBe('FIGHTING')
})

test('5s ult window starts at 4/4 charge, ticks with fightTick, emits urgent pulses, expires to 0/4, and supports ultWindowMs=0 unlimited mode', () => {
  expect(DEFAULT_TUNING.ultWindowMs).toBe(5000)
  expect(DEFAULT_TUNING.ultUrgentMs).toBe(1500)
  expect(validateTuning(DEFAULT_TUNING, { ultWindowMs: 0, ultUrgentMs: 1200 })).toMatchObject({
    ultWindowMs: 0,
    ultUrgentMs: 1200,
  })

  // Case 1: Default 5000ms window counts down and expires cleanly to 0/4 with ULT_EXPIRED
  const { runtime, state, step, answer } = start({ ...config(), maxHp: 2000 })
  const events = eventsFor(runtime)
  for (let i = 0; i < 4; i++) {
    answer('P1')
    step(i === 3 ? 10 : 160)
  }
  expect(state().fighters.P1).toMatchObject({ charge: 4, ultWindowRemainingMs: 5000, ultWindowTotalMs: 5000 })
  expect(isUltUrgent(state(), 'P1')).toBe(false)

  // Step 3490ms -> 1510ms left, still regular burst state
  step(3490)
  expect(state().fighters.P1.ultWindowRemainingMs).toBe(1510)
  expect(isUltUrgent(state(), 'P1')).toBe(false)

  // Step 10ms -> 1500ms left, enters urgent state and emits first ULT_URGENT_PULSE
  step(10)
  expect(state().fighters.P1.ultWindowRemainingMs).toBe(1500)
  expect(isUltUrgent(state(), 'P1')).toBe(true)

  // Step 1490ms -> 10ms left, still alive and castable
  step(1490)
  expect(state().fighters.P1).toMatchObject({ charge: 4, ultWindowRemainingMs: 10 })
  expect(events.filter((e) => e.type === 'ULT_URGENT_PULSE').map((e) => e.remainingMs)).toEqual([1500, 1200, 900, 600, 300])
  expect(events.some((e) => e.type === 'ULT_EXPIRED')).toBe(false)

  // Final 10ms -> hits 0, resets charge to 0/4 and emits ULT_EXPIRED
  step(10)
  expect(state().fighters.P1).toMatchObject({ charge: 0, ultWindowRemainingMs: 0, ultWindowTotalMs: 0 })
  expect(isUltUrgent(state(), 'P1')).toBe(false)
  expect(events).toContainEqual(expect.objectContaining({ type: 'ULT_EXPIRED', side: 'P1' }))

  // Trying to cast after expiry is rejected
  runtime.ult('P1')
  step(10)
  expect(state().phase.kind).toBe('FIGHTING')

  // Case 2: Casting within the 5s window clears charge & window immediately
  const castCase = start({ ...config(), maxHp: 2000 })
  for (let i = 0; i < 4; i++) { castCase.answer('P1'); castCase.step(i === 3 ? 10 : 160) }
  castCase.step(4200)
  expect(castCase.state().fighters.P1.ultWindowRemainingMs).toBe(800)
  castCase.runtime.ult('P1')
  castCase.step(10)
  expect(castCase.state().phase.kind).toBe('ULT_CUTSCENE')
  expect(castCase.state().fighters.P1).toMatchObject({ charge: 0, ultWindowRemainingMs: 0, ultWindowTotalMs: 0 })

  // Case 3: ultWindowMs = 0 disables timeout (unlimited compatibility)
  const unlimited = start({ ...config(), maxHp: 2000, roundMs: null })
  unlimited.runtime.setTuning({ ultWindowMs: 0 })
  const unlimEvents = eventsFor(unlimited.runtime)
  for (let i = 0; i < 4; i++) { unlimited.answer('P1'); unlimited.step(i === 3 ? 10 : 160) }
  expect(unlimited.state().fighters.P1).toMatchObject({ charge: 4, ultWindowRemainingMs: 0, ultWindowTotalMs: 0 })
  unlimited.step(12_000)
  expect(unlimited.state().fighters.P1.charge).toBe(4)
  expect(unlimEvents.some((e) => e.type === 'ULT_EXPIRED' || e.type === 'ULT_URGENT_PULSE')).toBe(false)
  unlimited.runtime.ult('P1')
  unlimited.step(10)
  expect(unlimited.state().phase.kind).toBe('ULT_CUTSCENE')
})

test('ult window strictly freezes during PAUSED, opponent ULT_CUTSCENE, and ROUND_OVER, and resets cleanly on BO3 next round', () => {
  const { runtime, state, step, answer } = start({ ...config(), maxHp: 1200, matchFormat: 'BO3' })
  // Charge both P1 and P2 to 4/4
  for (let i = 0; i < 4; i++) {
    answer('P1')
    answer('P2')
    step(i === 3 ? 10 : 160)
  }
  expect(state().fighters.P1.ultWindowRemainingMs).toBe(5000)
  expect(state().fighters.P2.ultWindowRemainingMs).toBe(5000)

  // Advance 1000ms -> 4000ms left
  step(1000)
  expect(state().fighters.P1.ultWindowRemainingMs).toBe(4000)

  // Pause for 8000ms -> must remain strictly 4000ms
  runtime.pause()
  step(8000)
  expect(state().phase.kind).toBe('PAUSED')
  expect(state().fighters.P1.ultWindowRemainingMs).toBe(4000)
  runtime.resume()

  // Opponent P2 casts ULT_CUTSCENE (850ms) -> P1's 4000ms window must stay strictly frozen at 3990ms (1 step to commit P2's ult)
  runtime.ult('P2')
  step(10)
  expect(state().phase.kind).toBe('ULT_CUTSCENE')
  const frozenRemaining = state().fighters.P1.ultWindowRemainingMs
  expect(frozenRemaining).toBe(3990)
  step(840)
  expect(state().phase.kind).toBe('ULT_CUTSCENE')
  expect(state().fighters.P1.ultWindowRemainingMs).toBe(frozenRemaining)
  step(10) // cutscene finishes -> back to FIGHTING without ticking fightTick
  expect(state().phase.kind).toBe('FIGHTING')
  expect(state().fighters.P1.ultWindowRemainingMs).toBe(frozenRemaining)

  // Now KO P2 to trigger BO3 ROUND_OVER while P2 has active ult window
  const bo3 = start({ ...config(), maxHp: 320, matchFormat: 'BO3' })
  for (let i = 0; i < 4; i++) { bo3.answer('P1'); bo3.step(160) } // P2 HP = 320 - (21+77+122+77) = 23
  for (let i = 0; i < 4; i++) { bo3.answer('P2'); bo3.step(i === 3 ? 10 : 160) } // P1 HP = 23, P2 charge = 4
  const p2BeforeKo = bo3.state().fighters.P2.ultWindowRemainingMs
  expect(p2BeforeKo).toBe(5000)
  bo3.answer('P1')
  bo3.step(10)
  expect(bo3.state().phase.kind).toBe('ROUND_OVER')
  const p2AtRoundOver = bo3.state().fighters.P2.ultWindowRemainingMs
  expect(p2AtRoundOver).toBe(4990)
  // Frozen throughout 1800ms ROUND_OVER
  bo3.step(1790)
  expect(bo3.state().fighters.P2.ultWindowRemainingMs).toBe(p2AtRoundOver)
  // Next round starts -> completely reset to 0/4 & 0ms window
  bo3.step(10)
  expect(bo3.state().phase.kind).toBe('INTRO')
  expect(bo3.state().fighters.P1).toMatchObject({ charge: 0, ultWindowRemainingMs: 0, ultWindowTotalMs: 0 })
  expect(bo3.state().fighters.P2).toMatchObject({ charge: 0, ultWindowRemainingMs: 0, ultWindowTotalMs: 0 })
})
