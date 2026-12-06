// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { AI_PRESETS, RULES, STEP_MS } from '../config/tuning'
import { CHARACTERS } from '../data/characters'
import { otherSide } from '../engine/battleTypes'
import type { BattleMode, CharacterId, Difficulty, FighterOutcome, Outcome } from '../engine/battleTypes'
import type { ArcadeIconName } from './ui/ArcadeIcon'

const NATIVE_FACING_RIGHT: Readonly<Record<CharacterId, boolean>> = {
  astra: true,
  ignis: true,
  'zero-x': true,
  aegis: false,
  gale: false,
  spark: false,
}

export function shouldMirrorSplashPortrait(characterId: CharacterId, targetFacing: 'right' | 'left'): boolean {
  const facesRight = NATIVE_FACING_RIGHT[characterId]
  return targetFacing === 'right' ? !facesRight : facesRight
}

export type MvpSplashVariant = 'VICTORY' | 'DEFEAT' | 'DRAW'
export type MvpSplashStage = 'sweep' | 'hold' | 'exit' | 'done'

export interface SplashMedal {
  readonly id: 'ult-finish' | 'ult-pressure' | 'combo' | 'perfect' | 'comeback' | 'accuracy' | 'speed' | 'gap'
  readonly variant: 'gold' | 'crimson' | 'emerald' | 'cyan' | 'slate'
  readonly icon: ArcadeIconName
  readonly title: string
  readonly detail: string
}

export interface SplashTimeline {
  readonly totalMs: number
  readonly sweepEndMs: number
  readonly holdEndMs: number
  readonly skipUnlockMs: number
  readonly reducedMotion: boolean
}

export interface SkipKeyLike {
  readonly code: string
  readonly repeat?: boolean
  readonly isComposing?: boolean
  readonly altKey?: boolean
  readonly ctrlKey?: boolean
  readonly metaKey?: boolean
  readonly shiftKey?: boolean
  readonly defaultPrevented?: boolean
}

export interface SplashKeyboardEventLike extends SkipKeyLike {
  preventDefault: () => void
  stopPropagation: () => void
}

export const FOOTER_SECONDARY_GUARD_MS = 250

export function resolveSplashVariant(result: Outcome, mode: BattleMode): MvpSplashVariant {
  if (result.winner === 'DRAW') return 'DRAW'
  if (mode === 'PVE' && result.winner === 'P2') return 'DEFEAT'
  return 'VICTORY'
}

export function countFighterMistakes(fighter: FighterOutcome): number {
  const fromWrong = fighter.wrong.reduce((sum, item) => sum + item.count, 0)
  const fromTotals = Math.max(0, fighter.answered - fighter.correct)
  return Math.max(fromWrong, fromTotals)
}

export function isPerfectPerformance(fighter: FighterOutcome): boolean {
  return fighter.answered > 0 && countFighterMistakes(fighter) === 0 && fighter.correct === fighter.answered
}

export function accuracyPercent(fighter: FighterOutcome): number | null {
  if (fighter.answered <= 0) return null
  return Math.round((fighter.correct / fighter.answered) * 100)
}

export function formatAccuracyLabel(correct: number, answered: number): string {
  if (answered <= 0) return '—'
  return `${Math.round((correct / answered) * 100)}%`
}

export function formatDrawBadgeText(result: Outcome): string {
  if (result.matchFormat === 'BO3' && result.reason !== 'TIME_OVER') {
    return 'BO3 总分持平 · 势均力敌'
  }
  return 'TIME OVER · 血量与正确率持平'
}

export function avgSecondsText(fighter: FighterOutcome): string | null {
  if (fighter.answered <= 0) return null
  return ((fighter.responseTicks * STEP_MS) / fighter.answered / 1000).toFixed(1)
}

export function computeSplashMedals(result: Outcome, mode: BattleMode): readonly SplashMedal[] {
  const variant = resolveSplashVariant(result, mode)
  const maxHp = Math.max(1, result.maxHp || RULES.maxHp)

  if (variant === 'DRAW') {
    return []
  }

  if (variant === 'DEFEAT') {
    const player = result.fighters.P1
    const ai = result.fighters.P2
    const medals: SplashMedal[] = []
    const pct = accuracyPercent(player)
    const avg = avgSecondsText(player)

    if (player.maxCombo >= 2) {
      medals.push({
        id: 'combo',
        variant: 'cyan',
        icon: 'flame',
        title: `最高 ${player.maxCombo} 连击`,
        detail: `COMBO ×${player.maxCombo}`,
      })
    }

    if (player.answered > 0 && pct !== null) {
      if (isPerfectPerformance(player)) {
        medals.push({
          id: 'perfect',
          variant: 'emerald',
          icon: 'check',
          title: '零错完美 · 命中率 100%',
          detail: `${player.answered} 题全中`,
        })
      } else {
        medals.push({
          id: 'accuracy',
          variant: 'emerald',
          icon: 'check',
          title: `命中率 ${pct}%`,
          detail: `答对 ${player.correct}/${player.answered}`,
        })
      }
    }

    if (player.answered > 0 && avg) {
      medals.push({
        id: 'speed',
        variant: 'slate',
        icon: 'bolt',
        title: `均速 ${avg}s/题`,
        detail: `作答 ${player.answered} 题`,
      })
    }

    if (medals.length === 0) {
      medals.push({
        id: 'gap',
        variant: 'slate',
        icon: 'pvp-swords',
        title: `AI 剩余 ${ai.hp} HP`,
        detail: '复盘再战一局',
      })
    }

    return medals.slice(0, 3)
  }

  // VICTORY
  const winnerSide = result.winner === 'DRAW' ? 'P1' : result.winner
  const winner = result.fighters[winnerSide]
  const winnerChar = CHARACTERS[winner.characterId]
  const medals: SplashMedal[] = []
  const pct = accuracyPercent(winner)
  const avg = avgSecondsText(winner)
  const perfect = isPerfectPerformance(winner)
  const clutch = winner.hp > 0 && winner.hp / maxHp <= 0.25

  if (result.finishedByUlt && result.reason === 'KO') {
    medals.push({
      id: 'ult-finish',
      variant: 'gold',
      icon: 'flame',
      title: '必杀终结',
      detail: `${winnerChar.skill} 一击 K.O.`,
    })
  } else if (winner.ults > 0) {
    medals.push({
      id: 'ult-pressure',
      variant: 'gold',
      icon: 'bolt',
      title: '必杀压制',
      detail: `必杀技 ×${winner.ults} 火力压制`,
    })
  }

  if (winner.maxCombo >= 3) {
    medals.push({
      id: 'combo',
      variant: 'crimson',
      icon: 'bolt',
      title: `最高 ${winner.maxCombo} 连击`,
      detail: `COMBO ×${winner.maxCombo} 火力压制`,
    })
  }

  if (perfect) {
    medals.push({
      id: 'perfect',
      variant: 'emerald',
      icon: 'check',
      title: '零错完美 · 命中率 100%',
      detail: avg ? `${winner.answered} 题全中 · 均速 ${avg}s` : `${winner.answered} 题全中`,
    })
  } else if (clutch) {
    medals.push({
      id: 'comeback',
      variant: 'crimson',
      icon: 'shield',
      title: '残血逆转',
      detail: `仅剩 ${winner.hp} HP 绝地翻盘`,
    })
  } else if (winner.answered > 0 && pct !== null) {
    medals.push({
      id: 'accuracy',
      variant: 'emerald',
      icon: 'check',
      title: `命中率 ${pct}%`,
      detail: avg ? `答对 ${winner.correct}/${winner.answered} · 均速 ${avg}s` : `答对 ${winner.correct}/${winner.answered}`,
    })
  }

  // Fill up to 3 medals when earlier high-priority slots were unused
  if (medals.length < 3 && clutch && !medals.some((m) => m.id === 'comeback')) {
    medals.push({
      id: 'comeback',
      variant: 'crimson',
      icon: 'shield',
      title: '残血逆转',
      detail: `仅剩 ${winner.hp} HP 绝地翻盘`,
    })
  }

  if (medals.length < 3 && !perfect && winner.answered > 0 && pct !== null && !medals.some((m) => m.id === 'accuracy')) {
    medals.push({
      id: 'accuracy',
      variant: 'emerald',
      icon: 'check',
      title: `命中率 ${pct}%`,
      detail: avg ? `答对 ${winner.correct}/${winner.answered} · 均速 ${avg}s` : `答对 ${winner.correct}/${winner.answered}`,
    })
  }

  if (medals.length < 2 && winner.answered > 0 && avg) {
    medals.push({
      id: 'speed',
      variant: 'cyan',
      icon: 'timer',
      title: `均速 ${avg}s/题`,
      detail: `共作答 ${winner.answered} 题`,
    })
  }

  return medals.slice(0, 3)
}

export function computeDefeatEncouragement(result: Outcome, aiDifficulty: Difficulty = 'normal'): string {
  const player = result.fighters.P1
  const ai = result.fighters.P2
  const maxHp = Math.max(1, result.maxHp || RULES.maxHp)
  const diffLabel = AI_PRESETS[aiDifficulty].shortLabel

  if (ai.hp > 0 && ai.hp <= Math.round(maxHp * 0.3)) {
    return `距离击败${diffLabel} AI 仅差 ${ai.hp} HP！复盘错题后马上逆袭`
  }
  const correctGap = ai.correct - player.correct
  if (correctGap > 0 && correctGap <= 3) {
    return `距离击败${diffLabel} AI 仅差 ${correctGap} 题！复盘错题后马上逆袭`
  }
  if (player.wrong.length > 0) {
    return `本局记录 ${player.wrong.length} 道错题，复盘巩固后随时绝地反击`
  }
  return `面对${diffLabel} AI 表现稳健，调整节奏后再战一局！`
}

export function opponentSideOf(result: Outcome): 'P1' | 'P2' {
  return result.winner === 'DRAW' ? 'P2' : otherSide(result.winner)
}

export function buildSplashTimeline(
  mvpSplashMs: number,
  mvpSplashSkipMs: number,
  reducedMotion: boolean,
): SplashTimeline {
  const safeTotal = Math.max(0, Math.round(mvpSplashMs))
  if (safeTotal === 0) {
    return { totalMs: 0, sweepEndMs: 0, holdEndMs: 0, skipUnlockMs: 0, reducedMotion }
  }
  if (reducedMotion) {
    const total = Math.min(safeTotal, 300)
    return {
      totalMs: total,
      sweepEndMs: 0,
      holdEndMs: Math.round(total * 0.55),
      skipUnlockMs: 0,
      reducedMotion: true,
    }
  }
  const scale = safeTotal / 1900
  const sweepEndMs = Math.round(250 * scale)
  const holdEndMs = Math.round(1150 * scale)
  const skipUnlockMs = Math.min(safeTotal, Math.max(0, Math.round(mvpSplashSkipMs)))
  return { totalMs: safeTotal, sweepEndMs, holdEndMs, skipUnlockMs, reducedMotion: false }
}

export function canSkipSplash(elapsedMs: number, timeline: SplashTimeline): boolean {
  if (timeline.totalMs <= 0) return true
  return elapsedMs >= timeline.skipUnlockMs
}

export function getSplashStage(elapsedMs: number, timeline: SplashTimeline): MvpSplashStage {
  if (timeline.totalMs <= 0 || elapsedMs >= timeline.totalMs) return 'done'
  if (elapsedMs < timeline.sweepEndMs) return 'sweep'
  if (elapsedMs < timeline.holdEndMs) return 'hold'
  return 'exit'
}

export function isSplashSkipKey(event: SkipKeyLike): boolean {
  if (
    event.repeat ||
    event.isComposing ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.defaultPrevented
  ) {
    return false
  }
  return event.code === 'Space' || event.code === 'Enter' || event.code === 'Escape'
}

export function handleSplashKeyDown(
  event: SplashKeyboardEventLike,
  canSkipNow: boolean,
  onSkip: () => void,
): boolean {
  const isSkipCode = event.code === 'Space' || event.code === 'Enter' || event.code === 'Escape'
  if (!isSkipCode) return false
  const shouldSkip = isSplashSkipKey(event)
  event.preventDefault()
  event.stopPropagation()
  if (shouldSkip && canSkipNow) {
    onSkip()
    return true
  }
  return false
}
