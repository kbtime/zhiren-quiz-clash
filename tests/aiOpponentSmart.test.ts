import { expect, test } from 'vitest'
import { AI_CHARACTER_PROFILES, AI_PRESETS, DEFAULT_TUNING, RULES, STEP_MS, ticks, ultimateDamage } from '../src/config/tuning'
import {
  HUMAN_THINK_FLOOR_MS, ULT_WARNING_FLOOR_MS, aiMoodLabel, aiThinkProgress,
  createAiState, estimateQuestionComplexity, planAiTick, resetAiRound,
} from '../src/engine/aiOpponent'
import { createBattle, reduceBattle } from '../src/engine/battleEngine'
import type {
  AiMood, AiState, BattleIntent, BattleState, CharacterId, Choice, Difficulty, FighterState, Question, QuestionOccurrence,
} from '../src/engine/battleTypes'
import { bank, config, match } from './fixtures'

type MutablePartial<T> = { -readonly [Key in keyof T]?: T[Key] }

const SHORT_EASY: Question = {
  id: 'short-easy',
  stem: '1+1=?',
  options: ['2', '3', '4', '5'],
  answer: 0,
  difficulty: 'easy',
}

const LONG_HARD: Question = {
  id: 'long-hard',
  stem: '根据经典力学与热力学第二定律的综合推导，在绝热不可逆过程中，下列关于系统熵变与内能变化的说法中，哪一项在任意初末状态下都严格成立且不依赖具体路径选择？',
  options: [
    '系统的熵变恒大于零且内能必然增加',
    '系统的熵变不可能小于零且内能变化由做功与热传递共同决定',
    '系统的熵变与内能变化都与过程路径严格成正比关系',
    '系统必然自发向熵减方向演化并伴随内能完全耗散',
  ],
  answer: 1,
  difficulty: 'hard',
}

const PLAIN_NORMAL: Question = {
  id: 'plain-normal',
  stem: '地球自转一周所需的时间最接近下列哪一项？',
  options: ['约 24 小时', '约 12 小时', '约 48 小时', '约 1 小时'],
  answer: 0,
  difficulty: 'normal',
}

function occurrence(question: Question): QuestionOccurrence {
  return { token: 'token-' + question.id, question, shown: question.options, correctIndex: question.answer }
}

function combatState(
  difficulty: Difficulty,
  seed: number,
  question: Question,
  aiOverrides: MutablePartial<AiState> = {},
  characterId: CharacterId = 'ignis',
  p2Overrides: MutablePartial<FighterState> = {},
  overrides: Partial<Parameters<typeof createBattle>[0]> = {},
): BattleState {
  const base = createBattle({
    matchId: 'smart-ai',
    seed: 4242,
    mode: 'PVE',
    aiDifficulty: difficulty,
    maxHp: 1000,
    roundMs: 90_000,
    questionMs: null,
    mistakeHeal: 65,
    fighters: {
      P1: { characterId: 'astra', bank: bank(8), damageTenths: 10 },
      P2: { characterId, bank: bank(8), damageTenths: 10 },
    },
    ...overrides,
  }).state
  return {
    ...base,
    phase: { kind: 'FIGHTING' },
    fightTick: 500,
    fighters: {
      P1: {
        ...base.fighters.P1,
        hp: 900,
        shield: 1,
        slot: { kind: 'READY', current: occurrence(question), openTick: 0, deadlineTick: null },
      },
      P2: {
        ...base.fighters.P2,
        hp: 900,
        charge: 0,
        slot: { kind: 'READY', current: occurrence(question), openTick: 400, deadlineTick: null },
        ...p2Overrides,
      },
    },
    ai: { ...createAiState(seed, difficulty), ...aiOverrides },
  }
}

function withP1(state: BattleState, p1: Partial<FighterState>): BattleState {
  return { ...state, fighters: { ...state.fighters, P1: { ...state.fighters.P1, ...p1 } } }
}

function scheduledThink(state: BattleState) {
  const update = planAiTick(state, 0)
  const think = update.next.think
  expect(think.kind).toBe('THINKING')
  return think.kind === 'THINKING' ? { update, thinkMs: (think.dueTick - think.startTick) * STEP_MS } : null
}

function sampleThinkMs(
  difficulty: Difficulty,
  question: Question,
  aiOverrides: MutablePartial<AiState> = {},
  characterId: CharacterId = 'ignis',
  seeds = 240,
): number[] {
  return Array.from({ length: seeds }, (_, seed) => {
    const state = combatState(difficulty, seed, question, aiOverrides, characterId)
    return scheduledThink(state)!.thinkMs
  })
}

function mean(values: readonly number[]) {
  return values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length)
}

function sampleAccuracy(
  difficulty: Difficulty,
  question: Question,
  aiOverrides: MutablePartial<AiState> = {},
  characterId: CharacterId = 'ignis',
  seeds = 480,
): number {
  let correct = 0
  for (let seed = 0; seed < seeds; seed++) {
    const state = combatState(difficulty, seed, question, aiOverrides, characterId)
    const update = planAiTick(state, 0)
    if (update.next.think.kind === 'THINKING' && update.next.think.choice === question.answer) correct++
  }
  return correct / seeds
}

function runScripted(seed: number, difficulty: Difficulty): string[] {
  let state = createBattle({
    ...config(),
    seed,
    mode: 'PVE',
    aiDifficulty: difficulty,
    roundMs: null,
    maxHp: 5000,
  }).state
  const log: string[] = []
  const answered = new Set<string>()
  for (let step = 0; step < 3000; step++) {
    const intents: BattleIntent[] = []
    let seq = 0
    const p1 = state.fighters.P1
    if (state.phase.kind === 'FIGHTING') {
      const slot = p1.slot
      if (slot.kind === 'READY' && !answered.has(slot.current.token) && state.fightTick - slot.openTick >= 200) {
        answered.add(slot.current.token)
        intents.push({
          type: 'ANSWER', side: 'P1', source: 'human', seq: seq++,
          matchId: state.config.matchId, inputEpoch: state.inputEpoch,
          token: slot.current.token, choice: slot.current.correctIndex,
        })
      }
      if (p1.charge === RULES.chargeMax) {
        intents.push({
          type: 'ULT', side: 'P1', source: 'human', seq: seq++,
          matchId: state.config.matchId, inputEpoch: state.inputEpoch,
        })
      }
    }
    const update = reduceBattle(state, { type: 'STEP', intents })
    for (const event of update.events) {
      if (event.type === 'ANSWER' && event.side === 'P2') {
        log.push('A:' + event.fightTick + ':' + event.token + ':' + event.choice + ':' + event.correct)
      } else if (event.type === 'ULT_START' && event.cast.side === 'P2') {
        log.push('U:' + event.fightTick)
      } else if (event.type === 'AI_ULT_WARNING') {
        log.push('W:' + event.fightTick + ':' + event.durationTicks)
      }
    }
    state = update.state
    if (state.phase.kind === 'RESULT') break
  }
  return log
}

test('strict determinism: same seed + same P1 script produces byte-identical AI intent logs', () => {
  for (const difficulty of ['easy', 'normal', 'hard'] as const) {
    const first = runScripted(987654, difficulty)
    const second = runScripted(987654, difficulty)
    expect(second).toEqual(first)
    expect(first.length).toBeGreaterThan(3)
  }
  expect(runScripted(987654, 'hard')).not.toEqual(runScripted(987655, 'hard'))
})

test('question reading weight, length and difficulty sensitivity scale think time', () => {
  const shortEasy = estimateQuestionComplexity(SHORT_EASY)
  const longHard = estimateQuestionComplexity(LONG_HARD)
  const plain = estimateQuestionComplexity(PLAIN_NORMAL)

  expect(shortEasy.readScale).toBeGreaterThanOrEqual(0.78)
  expect(longHard.readScale).toBeLessThanOrEqual(1.28)
  expect(shortEasy.readScale).toBeLessThan(plain.readScale)
  expect(plain.readScale).toBeLessThan(longHard.readScale)
  // Difficulty weighting: easy x0.86 / normal x1.0 / hard x1.18.
  expect(shortEasy.difficultyScale).toBeCloseTo(0.86, 5)
  expect(plain.difficultyScale).toBeCloseTo(1, 5)
  expect(longHard.difficultyScale).toBeCloseTo(1.18, 5)
  expect(shortEasy.accuracyDelta).toBeCloseTo(0.04, 5)
  expect(longHard.accuracyDelta).toBeCloseTo(-0.05, 5)
  expect(longHard.thinkScale).toBeGreaterThan(shortEasy.thinkScale * 1.8)

  for (const difficulty of ['easy', 'normal', 'hard'] as const) {
    const easyMean = mean(sampleThinkMs(difficulty, SHORT_EASY))
    const hardMean = mean(sampleThinkMs(difficulty, LONG_HARD))
    expect(easyMean).toBeLessThan(hardMean * 0.65)
    expect(easyMean).toBeGreaterThanOrEqual(HUMAN_THINK_FLOOR_MS)
  }
})

test('non-uniform human curve keeps both instinct-snap and hesitation tails', () => {
  const samples = sampleThinkMs('normal', PLAIN_NORMAL, {}, 'ignis', 600)
  const center = mean(samples)
  const fast = samples.filter((ms) => ms < center * 0.8).length / samples.length
  const slow = samples.filter((ms) => ms > center * 1.2).length / samples.length
  expect(fast).toBeGreaterThan(0.05)
  expect(slow).toBeGreaterThan(0.05)
  expect(Math.min(...samples)).toBeGreaterThanOrEqual(HUMAN_THINK_FLOOR_MS)
  expect(Math.max(...samples)).toBeLessThanOrEqual(AI_PRESETS.normal.thinkBaseMs * 1.7)
})

test('player pace perception is bounded and never breaks the human floor', () => {
  const fast = [190, 195, 188, 192, 190]
  const slow = [580, 600, 575, 590, 585]
  for (const difficulty of ['normal', 'hard'] as const) {
    const fastMean = mean(sampleThinkMs(difficulty, PLAIN_NORMAL, { p1AnswerSamplesTicks: fast }))
    const slowMean = mean(sampleThinkMs(difficulty, PLAIN_NORMAL, { p1AnswerSamplesTicks: slow }))
    expect(fastMean).toBeLessThan(slowMean)
    expect(fastMean / slowMean).toBeGreaterThan(0.6)
    expect(fastMean / slowMean).toBeLessThan(0.95)
    expect(fastMean).toBeGreaterThanOrEqual(HUMAN_THINK_FLOOR_MS)
  }
  // Easy leans back for very slow children instead of speeding up.
  const baseline = mean(sampleThinkMs('easy', PLAIN_NORMAL, { p1AnswerSamplesTicks: [] }))
  const verySlow = mean(sampleThinkMs('easy', PLAIN_NORMAL, { p1AnswerSamplesTicks: [800, 820, 810, 805, 815] }))
  expect(verySlow).toBeGreaterThan(baseline)
  expect(verySlow / baseline).toBeLessThanOrEqual(1.2)
})

test('soft anti-extreme correction: master recovers from cold streak, rookie eases off after hot streak', () => {
  const hardBase = sampleAccuracy('hard', PLAIN_NORMAL)
  const hardTilt = sampleAccuracy('hard', PLAIN_NORMAL, { streakWrong: 2 })
  expect(hardBase).toBeGreaterThan(0.83)
  expect(hardBase).toBeLessThan(0.94)
  expect(hardTilt).toBeGreaterThan(hardBase + 0.05)
  // Compensation is capped at 0.97; allow deterministic sampling tolerance.
  expect(hardTilt).toBeGreaterThan(0.95)
  expect(hardTilt).toBeLessThan(0.99)

  const normalBase = sampleAccuracy('normal', PLAIN_NORMAL)
  const normalTilt = sampleAccuracy('normal', PLAIN_NORMAL, { streakWrong: 2 })
  expect(normalTilt).toBeGreaterThan(normalBase + 0.03)

  const easyCalm = mean(sampleThinkMs('easy', PLAIN_NORMAL, { streakCorrect: 0 }))
  const easyFatigued = mean(sampleThinkMs('easy', PLAIN_NORMAL, { streakCorrect: 4 }))
  expect(easyFatigued).toBeGreaterThan(easyCalm * 1.03)
  expect(easyFatigued).toBeLessThan(easyCalm * 1.15)
  expect(sampleAccuracy('easy', PLAIN_NORMAL, { streakCorrect: 4 }))
    .toBeLessThan(sampleAccuracy('easy', PLAIN_NORMAL, { streakCorrect: 0 }) - 0.05)
})

test('six character personalities stay inside +/-10% and split speed vs accuracy', () => {
  for (const profile of Object.values(AI_CHARACTER_PROFILES)) {
    expect(Math.abs(profile.speedFactor - 1)).toBeLessThanOrEqual(0.1)
    expect(Math.abs(profile.accuracyDelta)).toBeLessThanOrEqual(0.03)
    expect(Math.abs(profile.ultFactor - 1)).toBeLessThanOrEqual(0.1)
  }
  const galeTime = mean(sampleThinkMs('hard', PLAIN_NORMAL, {}, 'gale'))
  const aegisTime = mean(sampleThinkMs('hard', PLAIN_NORMAL, {}, 'aegis'))
  expect(galeTime).toBeLessThan(aegisTime)
  expect(aegisTime / galeTime).toBeLessThan(1.18)

  const galeAccuracy = sampleAccuracy('hard', PLAIN_NORMAL, {}, 'gale')
  const aegisAccuracy = sampleAccuracy('hard', PLAIN_NORMAL, {}, 'aegis')
  expect(aegisAccuracy).toBeGreaterThan(galeAccuracy)
  expect(galeAccuracy).toBeGreaterThanOrEqual(0.8)
})

test('ult fairness: every warning walks the full danger warning for at least 450ms', () => {
  for (const difficulty of ['easy', 'normal', 'hard'] as const) {
    const preset = AI_PRESETS[difficulty]
    const moods: AiMood[] = ['steady', 'flow', 'clutch', 'rattled']
    for (const mood of moods) {
      const aiOverrides: MutablePartial<AiState> = { mood }
      const p2Overrides: MutablePartial<FighterState> = { charge: RULES.chargeMax }
      if (mood === 'flow') p2Overrides.combo = 2
      if (mood === 'clutch') p2Overrides.hp = 300
      if (mood === 'rattled') aiOverrides.rattledQuestionsLeft = 1
      const state = withP1(combatState(difficulty, 11, PLAIN_NORMAL, aiOverrides, 'ignis', p2Overrides), { shield: 0 })
      const update = planAiTick(state, 0)
      expect(update.warned).toBe(true)
      if (update.next.ult.kind === 'WARNING') {
        expect(update.next.ult.totalTicks).toBeGreaterThanOrEqual(ticks(ULT_WARNING_FLOOR_MS))
        expect(update.next.ult.totalTicks * STEP_MS).toBeGreaterThanOrEqual(preset.ultMinMs)
        expect(update.next.ult.totalTicks * STEP_MS).toBeLessThanOrEqual(preset.ultMaxMs + STEP_MS)
      }
    }
  }
})

test('human think floor holds for every difficulty, mood and compressed question time', () => {
  for (const difficulty of ['easy', 'normal', 'hard'] as const) {
    for (const question of [SHORT_EASY, PLAIN_NORMAL, LONG_HARD]) {
      const values = sampleThinkMs(difficulty, question, {}, 'ignis', 60)
      expect(Math.min(...values)).toBeGreaterThanOrEqual(HUMAN_THINK_FLOOR_MS)
    }
  }
  // A harsh per-question timer caps the AI but never below the physiological floor.
  const rushed = combatState('hard', 5, LONG_HARD, {}, 'ignis', {}, { questionMs: 2000 })
  const { thinkMs } = scheduledThink(rushed)!
  expect(thinkMs).toBe(HUMAN_THINK_FLOOR_MS)
})

test('master break-shield hold releases immediately once P1 shield is gone', () => {
  let state = combatState('hard', 21, PLAIN_NORMAL, {}, 'ignis', { charge: RULES.chargeMax })
  const startTick = state.fightTick
  let update = planAiTick(state, 0)
  expect(update.next.ult.kind).toBe('EMPTY')
  expect(update.next.mood).toBe('breaker')
  expect(update.warned).toBe(false)
  expect(update.next.ultHoldSinceTick).toBe(startTick)

  // Keep holding while the shield stays up, but only inside the 3200ms cap.
  for (let tick = 1; tick <= 200; tick++) {
    state = { ...state, fightTick: startTick + tick, ai: update.next }
    update = planAiTick(state, 0)
    expect(update.next.ult.kind).toBe('EMPTY')
    expect(update.next.mood).toBe('breaker')
  }

  // Shield breaks -> the next tick must start the warning, then cast the ult.
  const broken = { ...state, fightTick: state.fightTick + 1, fighters: { ...state.fighters, P1: { ...state.fighters.P1, shield: 0 as const } } }
  const release = planAiTick(broken, 0)
  expect(release.next.ult.kind).toBe('WARNING')
  expect(release.next.ultHoldSinceTick).toBeNull()
  expect(release.next.mood).not.toBe('breaker')
  const totalTicks = release.next.ult.kind === 'WARNING' ? release.next.ult.totalTicks : 0
  expect(totalTicks).toBeGreaterThanOrEqual(ticks(ULT_WARNING_FLOOR_MS))
  expect(totalTicks * STEP_MS).toBeGreaterThanOrEqual(AI_PRESETS.hard.ultMinMs)
  expect(totalTicks * STEP_MS).toBeLessThanOrEqual(AI_PRESETS.hard.ultMaxMs + STEP_MS)

  let castTick = -1
  let warningState = { ...broken, ai: release.next }
  for (let i = 0; i < 200; i++) {
    const stepped = planAiTick(warningState, 0)
    if (stepped.intents.some((intent) => intent.type === 'ULT')) {
      castTick = i
      break
    }
    warningState = { ...warningState, fightTick: warningState.fightTick + 1, ai: stepped.next }
  }
  expect(castTick).toBeGreaterThanOrEqual(0)
  expect((castTick + 1) * STEP_MS).toBeGreaterThanOrEqual(ULT_WARNING_FLOOR_MS)
})

test('master never holds forever: warning fires at the 3200ms cap or when desperate', () => {
  let state = combatState('hard', 22, PLAIN_NORMAL, {}, 'ignis', { charge: RULES.chargeMax })
  const startTick = state.fightTick
  let warnedAt = -1
  let update = planAiTick(state, 0)
  for (let tick = 1; tick <= 400; tick++) {
    state = { ...state, fightTick: startTick + tick, ai: update.next }
    update = planAiTick(state, 0)
    if (update.next.ult.kind === 'WARNING') {
      warnedAt = tick
      break
    }
  }
  expect(warnedAt).toBeGreaterThanOrEqual(ticks(3200))
  expect(warnedAt).toBeLessThanOrEqual(ticks(3200) + 2)

  // Desperate (P2 critical HP) ends the hold immediately.
  const desperate = combatState('hard', 23, PLAIN_NORMAL, {}, 'ignis', { charge: RULES.chargeMax, hp: 210 })
  const urgent = planAiTick(desperate, 0)
  expect(urgent.next.ult.kind).toBe('WARNING')
  const totalTicks = urgent.next.ult.kind === 'WARNING' ? urgent.next.ult.totalTicks : 0
  expect(totalTicks * STEP_MS).toBeGreaterThanOrEqual(AI_PRESETS.hard.ultUrgentMinMs)
  expect(totalTicks * STEP_MS).toBeLessThanOrEqual(AI_PRESETS.hard.ultUrgentMaxMs + STEP_MS)
})

test('easy never waits for a shield break; normal waits at most one think window', () => {
  const easy = planAiTick(combatState('easy', 31, PLAIN_NORMAL, {}, 'ignis', { charge: RULES.chargeMax }), 0)
  expect(easy.next.ult.kind).toBe('WARNING')
  expect(easy.next.mood).not.toBe('breaker')

  const normal = planAiTick(combatState('normal', 32, PLAIN_NORMAL, {}, 'ignis', { charge: RULES.chargeMax }), 0)
  expect(normal.next.ult.kind).toBe('WARNING')
})

test('lethal and desperate states use the fast urgent warning band', () => {
  const ultDmg = ultimateDamage(10)
  for (const difficulty of ['easy', 'normal', 'hard'] as const) {
    const preset = AI_PRESETS[difficulty]
    const lethalState = combatState(difficulty, 41, PLAIN_NORMAL, {}, 'ignis', { charge: RULES.chargeMax })
    const lethal = planAiTick({
      ...lethalState,
      fighters: {
        ...lethalState.fighters,
        P1: { ...lethalState.fighters.P1, shield: 0, hp: Math.max(1, ultDmg - 10) },
      },
    }, 0)
    expect(lethal.next.ult.kind).toBe('WARNING')
    const lethalTicks = lethal.next.ult.kind === 'WARNING' ? lethal.next.ult.totalTicks : 0
    expect(lethalTicks * STEP_MS).toBeGreaterThanOrEqual(preset.ultUrgentMinMs)
    expect(lethalTicks * STEP_MS).toBeLessThanOrEqual(preset.ultUrgentMaxMs + STEP_MS)
    expect(lethal.next.mood).not.toBe('breaker')

    // Desperate via the 6-second countdown.
    const desperateState = combatState(difficulty, 42, PLAIN_NORMAL, {}, 'ignis', { charge: RULES.chargeMax })
    const desperate = planAiTick({ ...desperateState, fightTick: ticks(90_000) - 500 }, 0)
    expect(desperate.next.ult.kind).toBe('WARNING')
    const desperateTicks = desperate.next.ult.kind === 'WARNING' ? desperate.next.ult.totalTicks : 0
    expect(desperateTicks).toBeGreaterThanOrEqual(ticks(ULT_WARNING_FLOOR_MS))
    expect(desperateTicks * STEP_MS).toBeLessThanOrEqual(preset.ultUrgentMaxMs + STEP_MS)
  }
})

test('aiThinkProgress is monotonic, bounded and follows the three-stage human curve', () => {
  const state = combatState('normal', 51, PLAIN_NORMAL, {
    think: { kind: 'THINKING', token: 'token-plain-normal', startTick: 0, dueTick: 100, choice: 0 },
  })
  const values = Array.from({ length: 101 }, (_, tick) => aiThinkProgress({ ...state, fightTick: tick }))
  expect(values[0]).toBe(0)
  expect(values[100]).toBe(1)
  expect(values[35]).toBeCloseTo(0.48, 5)
  expect(values[72]).toBeCloseTo(0.66, 5)
  for (let i = 1; i < values.length; i++) {
    expect(values[i]!).toBeGreaterThanOrEqual(values[i - 1]!)
    expect(values[i]!).toBeGreaterThanOrEqual(0)
    expect(values[i]!).toBeLessThanOrEqual(1)
  }
  // Mid-band is deliberately the slowest segment (reading -> deliberating).
  expect(values[50]! - values[40]!).toBeLessThan(values[20]! - values[10]!)
  expect(aiThinkProgress({ ...state, ai: { ...state.ai!, think: { kind: 'WAIT_QUESTION' } } })).toBe(0)
})

test('aiMoodLabel covers all five deterministic moods with compact Chinese copy', () => {
  const expected: Record<AiMood, string> = {
    steady: 'AI 读题思考中',
    flow: 'AI 连击起势',
    clutch: 'AI 绝境反扑',
    rattled: 'AI 调整节奏',
    breaker: 'AI 蓄力破盾',
  }
  const base = combatState('normal', 61, PLAIN_NORMAL)
  for (const [mood, label] of Object.entries(expected) as [AiMood, string][]) {
    const state = { ...base, ai: { ...base.ai!, mood } }
    expect(aiMoodLabel(state)).toBe(label)
    expect(label).not.toMatch(/[\u{1f000}-\u{1faff}\u{2600}-\u{27bf}]/u)
  }
})

test('mood priority: breaker > rattled > clutch > flow > steady', () => {
  // breaker beats rattled
  const breaker = combatState('hard', 71, PLAIN_NORMAL, { rattledQuestionsLeft: 1 }, 'ignis', { charge: RULES.chargeMax })
  expect(planAiTick(breaker, 0).next.mood).toBe('breaker')

  // rattled beats clutch
  const rattled = combatState('hard', 72, PLAIN_NORMAL, { rattledQuestionsLeft: 1 }, 'ignis', { hp: 200, combo: 3 })
  expect(planAiTick(rattled, 0).next.mood).toBe('rattled')

  // clutch beats flow
  const clutch = combatState('hard', 73, PLAIN_NORMAL, {}, 'ignis', { hp: 200, combo: 3 })
  expect(planAiTick(clutch, 0).next.mood).toBe('clutch')

  // flow when merely comboing
  const flow = combatState('hard', 74, PLAIN_NORMAL, {}, 'ignis', { combo: 2 })
  expect(planAiTick(flow, 0).next.mood).toBe('flow')

  const steady = planAiTick(combatState('hard', 75, PLAIN_NORMAL), 0)
  expect(steady.next.mood).toBe('steady')
})

test('resetAiRound keeps RNG, difficulty and P1 pace memory, clears in-round state', () => {
  const ai: AiState = {
    ...createAiState(777, 'hard'),
    mood: 'flow',
    streakCorrect: 3,
    streakWrong: 1,
    rattledQuestionsLeft: 1,
    p1AnswerSamplesTicks: [120, 150, 180],
    ultHoldSinceTick: 450,
    think: { kind: 'THINKING', token: 't', startTick: 1, dueTick: 2, choice: 2 },
    ult: { kind: 'WARNING', remainingTicks: 3, totalTicks: 10 },
  }
  const reset = resetAiRound(ai)
  expect(reset.rng).toBe(ai.rng)
  expect(reset.difficulty).toBe('hard')
  expect(reset.p1AnswerSamplesTicks).toEqual([120, 150, 180])
  expect(reset.think).toEqual({ kind: 'WAIT_QUESTION' })
  expect(reset.ult).toEqual({ kind: 'EMPTY' })
  expect(reset.mood).toBe('steady')
  expect(reset.streakCorrect).toBe(0)
  expect(reset.streakWrong).toBe(0)
  expect(reset.rattledQuestionsLeft).toBe(0)
  expect(reset.ultHoldSinceTick).toBeNull()
})

test('engine records only completed P1 answers and preserves the memory into the next BO3 round', () => {
  const game = match({
    ...config(),
    mode: 'PVE',
    aiDifficulty: 'normal',
    matchFormat: 'BO3',
    maxHp: 200,
    roundMs: null,
  })
  game.step(DEFAULT_TUNING.introMs)
  expect(game.state().ai?.p1AnswerSamplesTicks).toEqual([])
  // AI must not see an in-flight human press: no samples while P1 never answers.
  game.step(1000)
  expect(game.state().ai?.p1AnswerSamplesTicks).toEqual([])

  // P1 answers a few times to erase P2 (200 HP).
  for (let round = 0; round < 20; round++) {
    const phase = game.state().phase.kind
    if (phase === 'ROUND_OVER') break
    if (game.state().fighters.P2.hp === 0 || phase === 'KO_SLOWMO') break
    game.answer('P1', true)
    game.step(200)
  }
  expect(game.state().ai!.p1AnswerSamplesTicks.length).toBeGreaterThanOrEqual(2)
  const samplesBeforeRound2 = game.state().ai!.p1AnswerSamplesTicks
  expect(samplesBeforeRound2.length).toBeLessThanOrEqual(5)
  expect(samplesBeforeRound2.every((tick) => tick > 0)).toBe(true)

  game.step(3000)
  expect(game.state().match.round).toBe(2)
  expect(game.state().ai?.mood).toBe('steady')
  expect(game.state().ai?.streakCorrect).toBe(0)
  expect(game.state().ai?.streakWrong).toBe(0)
  expect(game.state().ai?.rattledQuestionsLeft).toBe(0)
  expect(game.state().ai?.ultHoldSinceTick).toBeNull()
  expect(game.state().ai?.p1AnswerSamplesTicks).toEqual(samplesBeforeRound2)
})

test('an idle 60s P1 answer is capped to a 15s pace sample', () => {
  const base = combatState('normal', 91, PLAIN_NORMAL)
  // P1 has been hanging on this question for 6000 ticks (60 seconds).
  const state = { ...base, fightTick: 6000 }
  const slot = state.fighters.P1.slot
  if (slot.kind !== 'READY') throw new Error('P1 slot must be ready')
  const update = reduceBattle(state, {
    type: 'STEP',
    intents: [{
      type: 'ANSWER', side: 'P1', source: 'human', seq: 0,
      matchId: state.config.matchId, inputEpoch: state.inputEpoch,
      token: slot.current.token, choice: slot.current.correctIndex,
    }],
  })
  expect(update.state.fighters.P1.stats.answered).toBe(1)
  // The AFK wait is clamped to the 15s ceiling, not the raw 60s.
  expect(update.state.ai?.p1AnswerSamplesTicks).toEqual([ticks(15_000)])
})
