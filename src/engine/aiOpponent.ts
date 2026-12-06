// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { AI_CHARACTER_PROFILES, AI_PRESETS, RULES, STEP_MS, ticks, ultimateDamage } from '../config/tuning'
import type { AiPreset } from '../config/tuning'
import { secondsLeft } from './battleIntro'
import { CHOICES } from './battleTypes'
import type { AiMood, AiState, AiUlt, BattleIntent, BattleState, Choice, Difficulty, Question } from './battleTypes'

// Absolute fairness red lines (Issue #35 / v1.13.0). These are physical human
// bounds, not tuning knobs: no difficulty, mood or character may breach them.
export const HUMAN_THINK_FLOOR_MS = 1350
export const ULT_WARNING_FLOOR_MS = 450
const P1_SAMPLE_LIMIT = 5
const NORMAL_HOLD_CAP_MS = 1800

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

function round3(value: number) {
  return Math.round(value * 1000) / 1000
}

function nextRandom(state: number): [number, number] {
  let value = state + 0x6d2b79f5 | 0
  const next = value
  value = Math.imul(value ^ value >>> 15, value | 1)
  value ^= value + Math.imul(value ^ value >>> 7, value | 61)
  return [next, ((value ^ value >>> 14) >>> 0) / 4294967296]
}

export function createAiState(seed: number, difficulty: Difficulty): AiState {
  return {
    rng: (seed ^ 0x51a7c3d1) | 0,
    difficulty,
    think: { kind: 'WAIT_QUESTION' },
    ult: { kind: 'EMPTY' },
    mood: 'steady',
    streakCorrect: 0,
    streakWrong: 0,
    rattledQuestionsLeft: 0,
    p1AnswerSamplesTicks: [],
    ultHoldSinceTick: null,
  }
}

// A fresh BO3 round keeps the RNG stream, difficulty and the opponent's answer
// speed memory; everything in-round (mood, streaks, tilt, ult hold) resets.
export function resetAiRound(ai: AiState): AiState {
  return {
    rng: ai.rng,
    difficulty: ai.difficulty,
    think: { kind: 'WAIT_QUESTION' },
    ult: { kind: 'EMPTY' },
    mood: 'steady',
    streakCorrect: 0,
    streakWrong: 0,
    rattledQuestionsLeft: 0,
    p1AnswerSamplesTicks: ai.p1AnswerSamplesTicks,
    ultHoldSinceTick: null,
  }
}

export interface QuestionComplexity {
  readonly weight: number
  readonly readScale: number
  readonly difficultyScale: number
  readonly accuracyDelta: number
  readonly thinkScale: number
}

function isCjk(code: number) {
  return (code >= 0x3000 && code <= 0x303f) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xff00 && code <= 0xffef)
}

function isLatinOrDigit(code: number) {
  return (code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)
}

// Equivalent reading weight: one Han character weighs 1.0 while Latin letters
// and digits weigh 0.45 so English words never inflate a short stem into a
// "long question". Punctuation/spaces are cheap.
export function questionReadingWeight(question: Question): number {
  let weight = 0
  for (const text of [question.stem, ...question.options]) {
    for (const char of text) {
      const code = char.codePointAt(0) ?? 0
      if (code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d) continue
      if (isCjk(code)) weight += 1
      else if (isLatinOrDigit(code)) weight += 0.45
      else weight += 0.3
    }
  }
  return round3(weight)
}

export function estimateQuestionComplexity(question: Question): QuestionComplexity {
  const weight = questionReadingWeight(question)
  const readScale = round3(clamp(0.66 + weight / 90, 0.78, 1.28))
  const level = question.difficulty ?? 'normal'
  const difficultyScale = level === 'easy' ? 0.86 : level === 'hard' ? 1.18 : 1
  const accuracyDelta = level === 'easy' ? 0.04 : level === 'hard' ? -0.05 : 0
  return {
    weight,
    readScale,
    difficultyScale,
    accuracyDelta,
    thinkScale: round3(readScale * difficultyScale),
  }
}

function moodThinkFactor(mood: AiMood) {
  if (mood === 'rattled') return 1.14
  if (mood === 'clutch' || mood === 'flow') return 0.88
  return 1
}

function moodAccuracyDelta(mood: AiMood) {
  if (mood === 'rattled') return -0.03
  if (mood === 'clutch') return 0.03
  if (mood === 'flow') return 0.02
  return 0
}

function accuracyCap(difficulty: Difficulty, streakWrong: number) {
  if (difficulty === 'hard') return streakWrong >= 2 ? 0.97 : 0.94
  if (difficulty === 'normal') return streakWrong >= 2 ? 0.96 : 0.92
  return 0.8
}

function p1AverageMs(ai: AiState): number | null {
  const samples = ai.p1AnswerSamplesTicks
  if (samples.length < 2) return null
  const total = samples.reduce((sum, sample) => sum + sample, 0)
  return (total / samples.length) * STEP_MS
}

// Bounded player-pace perception: the AI mirrors the opponent's tempo inside a
// tight, difficulty-specific clamp so it never snowballs or freezes.
function paceFactor(ai: AiState, preset: AiPreset): number {
  const avgMs = p1AverageMs(ai)
  if (avgMs === null) return 1
  const ratio = avgMs / preset.thinkBaseMs
  if (ai.difficulty === 'hard') return clamp(ratio, 0.72, 1.08)
  if (ai.difficulty === 'normal') return clamp(ratio, 0.82, 1.18)
  if (avgMs > 6500) return clamp(0.95 + (avgMs - 6500) / 20000, 0.95, 1.15)
  return 1
}

export interface AiTickUpdate {
  readonly next: AiState
  readonly intents: readonly BattleIntent[]
  readonly warned: boolean
}

export function planAiTick(state: BattleState, startSeq: number): AiTickUpdate {
  const ai = state.ai
  if (!ai || state.phase.kind !== 'FIGHTING') {
    return { next: ai!, intents: [], warned: false }
  }

  const preset = AI_PRESETS[ai.difficulty]
  const profile = AI_CHARACTER_PROFILES[state.config.fighters.P2.characterId]
  const fighter = state.fighters.P2
  const p1 = state.fighters.P1
  const { slot } = fighter
  const now = state.fightTick
  const stunned = fighter.stunUntilTick !== null && fighter.stunUntilTick > now
  const remainingSec = secondsLeft(state)
  const maxHp = state.config.maxHp
  let rng = ai.rng
  let think = ai.think
  let ult = ai.ult
  let ultHoldSinceTick = ai.ultHoldSinceTick
  let seq = startSeq
  let warned = false
  const intents: BattleIntent[] = []

  // ---- Ultimate track: break-shield hold, lethal/desperate urgency, warning ----
  let holdForBreak = false
  if (fighter.charge < RULES.chargeMax) {
    ult = { kind: 'EMPTY' }
    ultHoldSinceTick = null
  } else if (ult.kind === 'EMPTY') {
    const ultDmg = ultimateDamage(state.config.fighters.P2.damageTenths)
    const lethal = p1.shield === 0 && p1.hp <= ultDmg
    const desperate = fighter.hp <= 220 || (remainingSec !== null && remainingSec <= 6)
    const canBreak = !lethal && !desperate && p1.shield > 0
    if (canBreak) {
      const holdCapTicks = ticks(preset.ultHoldMaxMs)
      if (ultHoldSinceTick === null) {
        const normalCanWait = ai.difficulty === 'normal' &&
          (think.kind === 'THINKING'
            ? think.dueTick - now <= ticks(NORMAL_HOLD_CAP_MS)
            : slot.kind === 'FEEDBACK' || slot.kind === 'WAIT_OPEN')
        if (ai.difficulty === 'hard' || normalCanWait) ultHoldSinceTick = now
      }
      holdForBreak = ultHoldSinceTick !== null && holdCapTicks > 0 && now - ultHoldSinceTick < holdCapTicks
    }
    if (!holdForBreak) {
      ultHoldSinceTick = null
      const urgent = lethal || desperate
      const minMs = urgent ? preset.ultUrgentMinMs : preset.ultMinMs
      const maxMs = urgent ? preset.ultUrgentMaxMs : preset.ultMaxMs
      const [nextRng, delayUnit] = nextRandom(rng)
      rng = nextRng
      // Character personality only nudges the warning inside the difficulty
      // band; the band itself stays intact and the 450ms floor is absolute.
      const delayMs = clamp((minMs + delayUnit * (maxMs - minMs)) * profile.ultFactor, minMs, maxMs)
      const totalTicks = Math.max(ticks(ULT_WARNING_FLOOR_MS), ticks(delayMs))
      ult = { kind: 'WARNING', remainingTicks: totalTicks, totalTicks }
      warned = true
    }
  } else if (!stunned) {
    const remainingTicks = Math.max(0, ult.remainingTicks - 1)
    ult = { ...ult, remainingTicks }
    if (remainingTicks === 0) {
      intents.push({
        type: 'ULT',
        side: 'P2',
        source: 'ai',
        seq: seq++,
        matchId: state.config.matchId,
        inputEpoch: state.inputEpoch,
      })
    }
  }

  // ---- Mood: breaker > rattled > clutch > flow > steady ----
  let mood: AiMood
  if (fighter.charge === RULES.chargeMax && holdForBreak) mood = 'breaker'
  else if (ai.rattledQuestionsLeft > 0) mood = 'rattled'
  else if (fighter.hp <= 0.35 * maxHp ||
    p1.hp - fighter.hp >= 0.25 * maxHp ||
    (remainingSec !== null && remainingSec <= 15)) mood = 'clutch'
  else if (fighter.combo >= 2) mood = 'flow'
  else mood = 'steady'

  // ---- Answer track: strictly follows P2 slot readiness and stun state ----
  if (slot.kind !== 'READY' || stunned) {
    if (think.kind === 'THINKING' && (slot.kind !== 'READY' || think.token !== slot.current.token)) {
      think = { kind: 'WAIT_QUESTION' }
    } else if (think.kind === 'ANSWER_SENT' && slot.current.token !== think.token) {
      think = { kind: 'WAIT_QUESTION' }
    }
  } else {
    const token = slot.current.token
    if (think.kind === 'WAIT_QUESTION' || think.token !== token) {
      const complexity = estimateQuestionComplexity(slot.current.question)
      const [rng1, jitterA] = nextRandom(rng)
      const [rng2, jitterB] = nextRandom(rng1)
      const [rng3, flourishUnit] = nextRandom(rng2)
      const [rng4, accuracyUnit] = nextRandom(rng3)
      rng = rng4

      // Two deterministic draws -> triangular-ish, slightly right-skewed spread.
      const triangular = (jitterA + jitterB) / 2
      let thinkMs = preset.thinkBaseMs + (triangular * 2 - 1) * preset.thinkJitterMs
      // ~12% instant "saw it at a glance", ~12% hesitant "stuck on it".
      const flourishFactor = flourishUnit < 0.12 ? 0.76 : flourishUnit >= 0.88 ? 1.24 : 1
      thinkMs *= complexity.thinkScale * flourishFactor * profile.speedFactor * paceFactor(ai, preset) * moodThinkFactor(mood)

      let accuracy = preset.accuracy + complexity.accuracyDelta + profile.accuracyDelta + moodAccuracyDelta(mood)
      if (ai.difficulty === 'easy' && ai.streakCorrect >= 4) {
        // Gentle anti-runaway fatigue so the rookie never bullies a child.
        accuracy -= 0.1
        thinkMs *= 1.08
      }
      if (ai.difficulty === 'hard' && ai.streakWrong >= 2) accuracy += 0.14
      if (ai.difficulty === 'normal' && ai.streakWrong >= 2) accuracy += 0.08
      accuracy = clamp(accuracy, 0.3, accuracyCap(ai.difficulty, ai.streakWrong))

      let rushed = false
      if (state.config.questionMs !== null) {
        const capMs = Math.max(HUMAN_THINK_FLOOR_MS, state.config.questionMs - 1400)
        if (thinkMs > capMs) {
          thinkMs = capMs
          rushed = true
        }
      }
      if (rushed) accuracy = Math.max(0.3, accuracy - 0.06)
      // Absolute human floor: no sub-1.35s cheat snap answers at any difficulty.
      thinkMs = Math.max(HUMAN_THINK_FLOOR_MS, thinkMs)
      const thinkTicks = Math.max(ticks(HUMAN_THINK_FLOOR_MS), ticks(thinkMs))

      let choice: Choice = slot.current.correctIndex
      if (accuracyUnit >= accuracy) {
        const wrongChoices = CHOICES.filter((index) => index !== slot.current.correctIndex)
        const [rng5, wrongUnit] = nextRandom(rng)
        rng = rng5
        choice = wrongChoices[Math.floor(wrongUnit * wrongChoices.length)] ?? wrongChoices[0]!
      }
      think = { kind: 'THINKING', token, startTick: now, dueTick: now + thinkTicks, choice }
    }
    if (think.kind === 'THINKING' && now >= think.dueTick) {
      intents.push({
        type: 'ANSWER',
        side: 'P2',
        source: 'ai',
        seq: seq++,
        matchId: state.config.matchId,
        inputEpoch: state.inputEpoch,
        token: think.token,
        choice: think.choice,
      })
      think = { kind: 'ANSWER_SENT', token: think.token }
    }
  }

  return {
    next: {
      ...ai,
      rng,
      think,
      ult,
      mood,
      ultHoldSinceTick,
    },
    intents,
    warned,
  }
}

// Non-linear, monotonic human reading curve:
//   0-35%   -> fast scan to 0.48
//   35-72%  -> hesitant deliberation to 0.66
//   72-100% -> accelerate and lock in to 1.0
export function aiThinkProgress(state: BattleState): number {
  const think = state.ai?.think
  if (!think || think.kind !== 'THINKING') return 0
  const span = Math.max(1, think.dueTick - think.startTick)
  const t = clamp((state.fightTick - think.startTick) / span, 0, 1)
  const progress = t <= 0.35
    ? (t / 0.35) * 0.48
    : t <= 0.72
      ? 0.48 + ((t - 0.35) / 0.37) * 0.18
      : 0.66 + ((t - 0.72) / 0.28) * 0.34
  return clamp(progress, 0, 1)
}

const AI_MOOD_LABELS: Readonly<Record<AiMood, string>> = {
  steady: 'AI 读题思考中',
  flow: 'AI 连击起势',
  clutch: 'AI 绝境反扑',
  rattled: 'AI 调整节奏',
  breaker: 'AI 蓄力破盾',
}

export function aiMoodLabel(state: BattleState): string {
  return AI_MOOD_LABELS[state.ai?.mood ?? 'steady']
}
