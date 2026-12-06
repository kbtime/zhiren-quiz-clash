import { DEFAULT_TUNING, RULES, STEP_MS, ticks } from '../src/config/tuning'
import { createBattle, isStunned, reduceBattle } from '../src/engine/battleEngine'
import type { BankSnapshot, BattleIntent, BattleState, Choice, Difficulty, Question } from '../src/engine/battleTypes'

export type PlayerId = 'rookie' | 'regular' | 'master'

export interface PlayerModel {
  readonly id: PlayerId
  readonly label: string
  readonly answerMs: number
  readonly accuracy: number
}

export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'normal', 'hard']

export const PLAYERS: readonly PlayerModel[] = [
  { id: 'rookie', label: '新手慢速 5.8s / 68%', answerMs: 5800, accuracy: 0.68 },
  { id: 'regular', label: '普通玩家 3.5s / 80%', answerMs: 3500, accuracy: 0.8 },
  { id: 'master', label: '键盘高手 1.9s / 90%', answerMs: 1900, accuracy: 0.9 },
]

export const GAMES_PER_CELL = 100

const OPENERS = ['以下哪一项', '请选出', '在四个选项中', '根据常识', '本题考查']
const NOUNS = ['光合作用', '牛顿第二定律', '唐朝诗人', '二进制运算', '细胞结构', '长江流域']
const OPTION_POOL = ['选项甲内容', '选项乙内容', '选项丙内容', '选项丁内容']

export function simQuestion(index: number): Question {
  const level: Difficulty = index % 3 === 0 ? 'easy' : index % 3 === 1 ? 'normal' : 'hard'
  const width = index % 4 === 0 ? 6 : index % 4 === 1 ? 14 : index % 4 === 2 ? 24 : 40
  const stem = (OPENERS[index % OPENERS.length]! + NOUNS[(index * 3) % NOUNS.length]! + '的说法中，')
    .repeat(Math.max(1, Math.ceil(width / 12))).slice(0, width)
  return {
    id: 'q' + index,
    stem,
    options: OPTION_POOL.map((text, i) => text + (i === index % 4 ? '为正确描述' : '并不正确')) as unknown as Question['options'],
    answer: (index % 4) as Choice,
    difficulty: level,
  }
}

export function buildSimBank(): BankSnapshot {
  return {
    id: 'sim-bank',
    name: '仿真题库',
    questions: Array.from({ length: 60 }, (_, i) => simQuestion(i)),
  }
}

// Small deterministic xorshift32 used only to script the simulated human. The
// AI itself is driven exclusively by AiState.rng inside the engine.
function makeRng(seed: number) {
  let state = seed | 0 || 0x1a2b3c4d
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 4294967296
  }
}

export interface SimOptions {
  // Stress scenario for the break-shield tactic: whenever the AI reaches 4/4
  // while the P1 shield is already down, give P1 a fresh shield once so the AI
  // actually faces a "shielded player" at its ultimate decision point.
  readonly shieldStress?: boolean
}

export interface SimResult {
  readonly winner: 'P1' | 'P2' | 'DRAW'
  readonly fightTicks: number
  readonly p1Answers: number
  readonly p1Correct: number
  readonly p2Answers: number
  readonly p2Correct: number
  readonly p2Ults: number
  readonly p2UltsShieldUp: number
  readonly p2Warnings: number
  readonly p2WarningsShieldUp: number
  readonly p2WarningTicks: readonly number[]
  readonly p2ThinkSamples: readonly number[]
  readonly p2BreakerTicks: number
}

export function simulate(difficulty: Difficulty, player: PlayerModel, gameIndex: number, options: SimOptions = {}): SimResult {
  const bank = buildSimBank()
  const game = createBattle({
    matchId: `sim-${difficulty}-${player.id}-${gameIndex}${options.shieldStress ? '-shield' : ''}`,
    seed: 1000 + gameIndex * 131 + DIFFICULTIES.indexOf(difficulty) * 17,
    mode: 'PVE',
    aiDifficulty: difficulty,
    matchFormat: 'BO1',
    maxHp: 1000,
    roundMs: 60_000,
    questionMs: null,
    mistakeHeal: 65,
    fighters: {
      P1: { characterId: 'astra', bank, damageTenths: 10 },
      P2: { characterId: 'ignis', bank, damageTenths: 10 },
    },
  })
  let state: BattleState = game.state
  const rng = makeRng(0x9e3779b9 ^ (gameIndex * 2654435761) ^ player.answerMs ^ (DIFFICULTIES.indexOf(difficulty) * 7919))
  let pendingToken: string | null = null
  let p1DueTick = 0
  let recordedThinkToken: string | null = null
  let winner: 'P1' | 'P2' | 'DRAW' = 'DRAW'
  let p1Answers = 0
  let p1Correct = 0
  let p2Answers = 0
  let p2Correct = 0
  let p2Ults = 0
  let p2UltsShieldUp = 0
  let p2Warnings = 0
  let p2WarningsShieldUp = 0
  let p2BreakerTicks = 0
  let stressRestored = false
  const p2WarningTicks: number[] = []
  const p2ThinkSamples: number[] = []
  const maxTicks = ticks(60_000) + ticks(DEFAULT_TUNING.finishMs) + 400

  for (let step = 0; step < maxTicks; step++) {
    if (state.phase.kind === 'RESULT') break
    if (options.shieldStress && state.fighters.P2.charge === RULES.chargeMax &&
      state.ai?.ult.kind === 'EMPTY' && state.fighters.P1.shield === 0 && !stressRestored) {
      stressRestored = true
      state = {
        ...state,
        fighters: { ...state.fighters, P1: { ...state.fighters.P1, shield: 1 } },
      }
    }
    const intents: BattleIntent[] = []
    let seq = 0
    const p1 = state.fighters.P1
    const p1ShieldAtDecision = p1.shield
    if (state.phase.kind === 'FIGHTING') {
      if (state.ai?.think.kind === 'THINKING' && state.ai.think.token !== recordedThinkToken) {
        recordedThinkToken = state.ai.think.token
        p2ThinkSamples.push((state.ai.think.dueTick - state.ai.think.startTick) * STEP_MS)
      }
      if (state.ai?.mood === 'breaker') p2BreakerTicks++
      const slot = p1.slot
      if (slot.kind === 'READY' && !isStunned(p1, state.fightTick)) {
        if (pendingToken !== slot.current.token) {
          pendingToken = slot.current.token
          const jitter = 0.88 + 0.24 * rng()
          p1DueTick = slot.openTick + Math.max(1, ticks(player.answerMs * jitter))
        }
        if (state.fightTick >= p1DueTick) {
          const correct = rng() < player.accuracy
          const wrong = (slot.current.correctIndex + 1 + Math.floor(rng() * 3)) % 4
          const choice = (correct ? slot.current.correctIndex : wrong) as Choice
          intents.push({
            type: 'ANSWER', side: 'P1', source: 'human', seq: seq++,
            matchId: state.config.matchId, inputEpoch: state.inputEpoch, token: slot.current.token, choice,
          })
        }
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
      if (event.type === 'ANSWER') {
        if (event.side === 'P1') {
          p1Answers++
          if (event.correct) p1Correct++
        } else {
          p2Answers++
          if (event.correct) p2Correct++
        }
      } else if (event.type === 'AI_ULT_WARNING') {
        p2Warnings++
        p2WarningTicks.push(event.durationTicks)
        if (p1ShieldAtDecision === 1) p2WarningsShieldUp++
      } else if (event.type === 'ULT_START' && event.cast.side === 'P2') {
        p2Ults++
        if (p1ShieldAtDecision === 1) p2UltsShieldUp++
      } else if (event.type === 'FINISHED') {
        winner = event.result.winner
      }
    }
    state = update.state
    if (state.fighters.P2.charge < RULES.chargeMax) stressRestored = false
  }

  return {
    winner,
    fightTicks: state.fightTick,
    p1Answers,
    p1Correct,
    p2Answers,
    p2Correct,
    p2Ults,
    p2UltsShieldUp,
    p2Warnings,
    p2WarningsShieldUp,
    p2WarningTicks,
    p2ThinkSamples,
    p2BreakerTicks,
  }
}

export interface CellStats {
  readonly games: number
  readonly p1Wins: number
  readonly p2Wins: number
  readonly draws: number
  readonly p1WinRate: number
  readonly p2WinRate: number
  readonly avgThinkMs: number
  readonly minThinkMs: number
  readonly p2Accuracy: number
  readonly p2Ults: number
  readonly p2Warnings: number
  readonly shieldBreakUltRate: number
  readonly minWarningTicks: number
  readonly breakerTicks: number
}

export function aggregate(results: readonly SimResult[]): CellStats {
  const games = results.length
  const p1Wins = results.filter((r) => r.winner === 'P1').length
  const p2Wins = results.filter((r) => r.winner === 'P2').length
  const think = results.flatMap((r) => r.p2ThinkSamples)
  const warnings = results.reduce((sum, r) => sum + r.p2Warnings, 0)
  const warningsShieldUp = results.reduce((sum, r) => sum + r.p2WarningsShieldUp, 0)
  const answered = results.reduce((sum, r) => sum + r.p2Answers, 0)
  const correct = results.reduce((sum, r) => sum + r.p2Correct, 0)
  const warningTicks = results.flatMap((r) => r.p2WarningTicks)
  return {
    games,
    p1Wins,
    p2Wins,
    draws: games - p1Wins - p2Wins,
    p1WinRate: p1Wins / games,
    p2WinRate: p2Wins / games,
    avgThinkMs: think.reduce((sum, ms) => sum + ms, 0) / Math.max(1, think.length),
    minThinkMs: think.reduce((min, ms) => Math.min(min, ms), Infinity),
    p2Accuracy: correct / Math.max(1, answered),
    p2Ults: results.reduce((sum, r) => sum + r.p2Ults, 0),
    p2Warnings: warnings,
    shieldBreakUltRate: (warnings - warningsShieldUp) / Math.max(1, warnings),
    minWarningTicks: warningTicks.reduce((min, value) => Math.min(min, value), Infinity),
    breakerTicks: results.reduce((sum, r) => sum + r.p2BreakerTicks, 0),
  }
}
