// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { AI_PRESETS, RULES, ticks } from '../config/tuning'
import { CHOICES } from './battleTypes'
import type { AiState, AiThink, AiUlt, BattleIntent, BattleState, Choice, Difficulty } from './battleTypes'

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
  }
}

export function resetAiRound(ai: AiState): AiState {
  return {
    rng: ai.rng,
    difficulty: ai.difficulty,
    think: { kind: 'WAIT_QUESTION' },
    ult: { kind: 'EMPTY' },
  }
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
  const fighter = state.fighters.P2
  const { slot } = fighter
  const now = state.fightTick
  const stunned = fighter.stunUntilTick !== null && fighter.stunUntilTick > now
  let rng = ai.rng
  let think: AiThink = ai.think
  let ult: AiUlt = ai.ult
  let seq = startSeq
  let warned = false
  const intents: BattleIntent[] = []

  // Answer track: strictly follows P2 slot readiness and stun state.
  if (slot.kind !== 'READY' || stunned) {
    if (think.kind === 'THINKING' && (slot.kind !== 'READY' || think.token !== slot.current.token)) {
      think = { kind: 'WAIT_QUESTION' }
    } else if (think.kind === 'ANSWER_SENT' && slot.current.token !== think.token) {
      think = { kind: 'WAIT_QUESTION' }
    }
  } else {
    const token = slot.current.token
    if (think.kind === 'WAIT_QUESTION' || think.token !== token) {
      const [rng1, jitterUnit] = nextRandom(rng)
      const [rng2, accuracyUnit] = nextRandom(rng1)
      rng = rng2
      const thinkMs = preset.thinkBaseMs + (jitterUnit * 2 - 1) * preset.thinkJitterMs
      const thinkTicks = Math.max(1, ticks(thinkMs))
      let choice: Choice = slot.current.correctIndex
      if (accuracyUnit >= preset.accuracy) {
        const wrongChoices = CHOICES.filter((index) => index !== slot.current.correctIndex)
        const [rng3, wrongUnit] = nextRandom(rng)
        rng = rng3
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

  // Ultimate track: warn when charge reaches 4/4, only count down when not stunned.
  if (fighter.charge < RULES.chargeMax) {
    ult = { kind: 'EMPTY' }
  } else {
    if (ult.kind === 'EMPTY') {
      const [rng1, delayUnit] = nextRandom(rng)
      rng = rng1
      const delayMs = preset.ultMinMs + delayUnit * (preset.ultMaxMs - preset.ultMinMs)
      const totalTicks = Math.max(1, ticks(delayMs))
      ult = { kind: 'WARNING', remainingTicks: totalTicks, totalTicks }
      warned = true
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
  }

  return {
    next: { rng, difficulty: ai.difficulty, think, ult },
    intents,
    warned,
  }
}

export function aiThinkProgress(state: BattleState): number {
  const think = state.ai?.think
  if (!think || think.kind !== 'THINKING') return 0
  const span = Math.max(1, think.dueTick - think.startTick)
  return Math.max(0, Math.min(1, (state.fightTick - think.startTick) / span))
}
