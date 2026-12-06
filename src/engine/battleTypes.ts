// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import type { Tuning } from '../config/tuning'

export const SIDES = ['P1', 'P2'] as const
export type Side = typeof SIDES[number]
export type BySide<T> = Readonly<Record<Side, T>>
export const otherSide = (side: Side): Side => side === 'P1' ? 'P2' : 'P1'

export const CHARACTER_IDS = ['astra', 'gale', 'ignis', 'aegis', 'zero-x', 'spark'] as const
export type CharacterId = typeof CHARACTER_IDS[number]
export type Difficulty = 'easy' | 'normal' | 'hard'
export type BattleMode = 'PVP' | 'PVE'
export type MatchFormat = 'BO1' | 'BO3'
export type IntentSource = 'human' | 'ai'
export type Choice = 0 | 1 | 2 | 3
export const CHOICES = [0, 1, 2, 3] as const
export type Options = readonly [string, string, string, string]

export interface Question {
  readonly id: string
  readonly stem: string
  readonly options: Options
  readonly answer: Choice
  readonly difficulty?: Difficulty
  readonly speechText?: string
  readonly tag?: string
  readonly explanation?: string
  readonly phonetic?: string
  readonly disabled?: boolean
}

export interface BankSnapshot {
  readonly id: string
  readonly name: string
  readonly questions: readonly Question[]
  readonly builtin?: boolean
  readonly language?: 'en' | 'zh'
  readonly description?: string
  readonly createdAt?: number
  readonly category?: string
}

export interface FighterConfig {
  readonly characterId: CharacterId
  readonly bank: BankSnapshot
  readonly damageTenths: number
}

export interface BattleConfig {
  readonly matchId: string
  readonly seed: number
  readonly mode?: BattleMode
  readonly aiDifficulty?: Difficulty
  readonly matchFormat?: MatchFormat
  readonly maxHp: number
  readonly roundMs: number | null
  readonly questionMs: number | null
  readonly mistakeHeal: number
  readonly fighters: BySide<FighterConfig>
}

export interface DeckState {
  readonly orderRng: number
  readonly optionRng: number
  readonly order: readonly number[]
  readonly cursor: number
  readonly lastIndex: number | null
  readonly drawSeq: number
}

export interface QuestionOccurrence {
  readonly token: string
  readonly question: Question
  readonly shown: Options
  readonly correctIndex: Choice
}

export type QuestionSlot =
  | { readonly kind: 'WAIT_OPEN'; readonly current: QuestionOccurrence; readonly openTick: number }
  | { readonly kind: 'READY'; readonly current: QuestionOccurrence; readonly openTick: number; readonly deadlineTick: number | null }
  | {
      readonly kind: 'FEEDBACK'
      readonly current: QuestionOccurrence
      readonly chosen: Choice
      readonly correct: boolean
      readonly switchTick: number
      readonly openTick: number
    }

export interface Stats {
  readonly answered: number
  readonly correct: number
  readonly skipped: number
  readonly responseTicks: number
  readonly maxCombo: number
  readonly ults: number
}

export interface WrongSelection {
  readonly text: string
  readonly count: number
}

export interface WrongQuestion {
  readonly questionId: string
  readonly stem: string
  readonly correctText: string
  readonly count: number
  readonly selected: readonly WrongSelection[]
  readonly tag?: string
  readonly explanation?: string
  readonly speechText?: string
  readonly phonetic?: string
}

export interface FighterState {
  readonly hp: number
  readonly shield: 0 | 1
  readonly charge: number
  readonly ultWindowRemainingMs: number
  readonly ultWindowTotalMs: number
  readonly combo: number
  readonly wrongStreak: number
  readonly stunUntilTick: number | null
  readonly stunDuration: number
  readonly slot: QuestionSlot
  readonly deck: DeckState
  readonly stats: Stats
  readonly roundStats: Readonly<{ answered: number; correct: number }>
  readonly wrong: readonly WrongQuestion[]
}

export type AiThink =
  | Readonly<{ kind: 'WAIT_QUESTION' }>
  | Readonly<{ kind: 'THINKING'; token: string; startTick: number; dueTick: number; choice: Choice }>
  | Readonly<{ kind: 'ANSWER_SENT'; token: string }>

export type AiUlt =
  | Readonly<{ kind: 'EMPTY' }>
  | Readonly<{ kind: 'WARNING'; remainingTicks: number; totalTicks: number }>

export type AiMood = 'steady' | 'flow' | 'clutch' | 'rattled' | 'breaker'

export interface AiState {
  readonly rng: number
  readonly difficulty: Difficulty
  readonly think: AiThink
  readonly ult: AiUlt
  // v1.13.0 deterministic "human-like" bookkeeping. Every field is derived only
  // from the engine state plus AiState.rng, never from wall-clock time.
  readonly mood: AiMood
  readonly streakCorrect: number
  readonly streakWrong: number
  readonly rattledQuestionsLeft: number
  // Most recent completed P1 answer durations in ticks (max 5). Recorded by the
  // engine only when a real P1 ANSWER intent is applied; AI never peeks at an
  // in-flight key press.
  readonly p1AnswerSamplesTicks: readonly number[]
  readonly ultHoldSinceTick: number | null
}

export interface RoundRecord {
  readonly round: number
  readonly winner: Side | 'DRAW'
  readonly reason: 'KO' | 'TIME_OVER'
  readonly decidedBy: 'HP' | 'ACCURACY' | 'TIE'
  readonly hp: BySide<number>
}

export interface MatchProgress {
  readonly format: MatchFormat
  readonly round: number
  readonly winsNeeded: 1 | 2
  readonly wins: BySide<number>
  readonly history: readonly RoundRecord[]
  readonly totalFightTicks: number
}

export type UltCast = Readonly<{ side: Side; characterId: CharacterId; rawDamage: number; duration: number; zoom: number }>
export type PauseCause = 'manual' | 'hidden' | 'clock-gap' | 'renderer'
export type ActivePhase =
  | Readonly<{ kind: 'INTRO'; elapsed: number; duration: number }>
  | Readonly<{ kind: 'FIGHTING' }>
  | Readonly<{ kind: 'ULT_CUTSCENE'; elapsed: number; cast: UltCast }>
export type Phase = ActivePhase
  | Readonly<{ kind: 'PAUSED'; resume: ActivePhase; cause: PauseCause }>
  | Readonly<{
      kind: 'ROUND_OVER'
      elapsed: number
      duration: number
      round: number
      winner: Side | 'DRAW'
      reason: 'KO' | 'TIME_OVER'
      decidedBy: 'HP' | 'ACCURACY' | 'TIE'
    }>
  | Readonly<{ kind: 'KO_SLOWMO' | 'TIME_OVER'; elapsed: number; duration: number; result: Outcome }>
  | Readonly<{ kind: 'RESULT'; result: Outcome; restartReadyTick: number }>

export type FighterOutcome = Readonly<Stats & {
  hp: number
  wrong: readonly WrongQuestion[]
  characterId: CharacterId
  bankId: string
  bankName: string
  damageTenths: number
}>

export interface Outcome {
  readonly winner: Side | 'DRAW'
  readonly reason: 'KO' | 'TIME_OVER'
  readonly decidedBy: 'HP' | 'ACCURACY' | 'TIE'
  readonly matchFormat: MatchFormat
  readonly wins: BySide<number>
  readonly rounds: readonly RoundRecord[]
  readonly durationTicks: number
  readonly maxHp: number
  readonly finishedByUlt: boolean
  readonly fighters: BySide<FighterOutcome>
}

export interface BattleState {
  readonly config: BattleConfig
  readonly fighters: BySide<FighterState>
  readonly tuning: Tuning
  readonly phase: Phase
  readonly match: MatchProgress
  readonly ai: AiState | null
  readonly fightTick: number
  readonly presentationTick: number
  readonly inputEpoch: number
  readonly nextEventSeq: number
}

type Intent = {
  readonly side: Side
  readonly seq: number
  readonly matchId: string
  readonly inputEpoch: number
  readonly source?: IntentSource
}
export type BattleIntent = Intent & (
  | { readonly type: 'ANSWER'; readonly token: string; readonly choice: Choice }
  | { readonly type: 'ULT' }
)

export type BattleAction =
  | { readonly type: 'STEP'; readonly intents: readonly BattleIntent[] }
  | { readonly type: 'PAUSE'; readonly cause: PauseCause }
  | { readonly type: 'RESUME' }
  | { readonly type: 'TUNING'; readonly changes: Partial<Tuning> }
  | { readonly type: 'DAMAGE'; readonly side: Side; readonly tenths: number }
  | { readonly type: 'CHARACTER'; readonly side: Side; readonly id: CharacterId }

export type HitKind = 'NORMAL' | 'TRIPLE' | 'ULT'
export type EventData =
  | { type: 'PHASE'; from: Phase['kind'] | null; to: Phase['kind'] }
  | { type: 'QUESTION_SHOWN' | 'QUESTION_READY' | 'QUESTION_SKIPPED'; side: Side; token: string }
  | { type: 'ANSWER'; side: Side; token: string; choice: Choice; correct: boolean; combo: number }
  | { type: 'SHIELD_REFORGED' | 'ULT_READY' | 'ULT_EXPIRED' | 'STUN_ENDED'; side: Side }
  | { type: 'ULT_URGENT_PULSE'; side: Side; remainingMs: number }
  | { type: 'AI_ULT_WARNING'; side: 'P2'; durationTicks: number }
  | { type: 'ULT_START'; cast: UltCast }
  | { type: 'HIT'; attacker: Side; target: Side; characterId: CharacterId; kind: HitKind; rawDamage: number; hpLost: number; shieldBroken: boolean }
  | { type: 'HEAL'; target: Side; restored: number; atCap: boolean }
  | { type: 'CLOCK_SECOND'; secondsLeft: number }
  | { type: 'ROUND_FINISHED'; round: number; winner: Side | 'DRAW'; reason: 'KO' | 'TIME_OVER'; wins: BySide<number> }
  | { type: 'FINISHED'; result: Outcome }

export type BattleEvent = Readonly<EventData & {
  matchId: string
  eventSeq: number
  fightTick: number
  tuning: Tuning
}>

export interface BattleUpdate {
  readonly state: BattleState
  readonly events: readonly BattleEvent[]
}
