// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { STEP_MS } from '../config/tuning'
import type { BattleState } from './battleTypes'

export type IntroVoiceClip = 'round1' | 'round2' | 'final_round' | 'ready' | 'count3' | 'count2' | 'count1' | 'fight'
export type IntroBeatKind = 'ready' | 'count' | 'fight'
export interface IntroBeat {
  readonly index: 0 | 1 | 2 | 3 | 4
  readonly id: string
  readonly kind: IntroBeatKind
  readonly text: string
  readonly voice: IntroVoiceClip
  readonly isFight: boolean
}

export function getIntroBeat(state: BattleState): IntroBeat | null {
  const { phase, match, config } = state
  if (phase.kind !== 'INTRO' || phase.duration <= 0) return null
  const progress = Math.max(0, Math.min(1, phase.elapsed / phase.duration))
  const make = (index: IntroBeat['index'], kind: IntroBeatKind, text: string, voice: IntroVoiceClip): IntroBeat => ({
    index,
    id: `${config.matchId}:r${match.round}:${index}:${voice}`,
    kind,
    text,
    voice,
    isFight: kind === 'fight',
  })
  const makeReady = (): IntroBeat => {
    if (match.format === 'BO3') {
      if (match.round === 1) return make(0, 'ready', 'ROUND 1', 'round1')
      if (match.round === 2) return make(0, 'ready', 'ROUND 2', 'round2')
      return make(0, 'ready', 'FINAL ROUND', 'final_round')
    }
    return make(0, 'ready', 'READY', 'ready')
  }
  const totalMs = phase.duration * STEP_MS
  if (totalMs < 800) {
    return progress < 0.60 ? makeReady() : make(4, 'fight', 'FIGHT!', 'fight')
  }
  if (progress < 0.35) return makeReady()
  if (progress < 0.52) return make(1, 'count', '3', 'count3')
  if (progress < 0.69) return make(2, 'count', '2', 'count2')
  if (progress < 0.85) return make(3, 'count', '1', 'count1')
  return make(4, 'fight', 'FIGHT!', 'fight')
}

export function secondsLeft(state: BattleState) {
  return state.config.roundMs === null ? null : Math.max(0, Math.ceil((state.config.roundMs - state.fightTick * STEP_MS) / 1000))
}
