// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import type { Pose } from '../data/characters'
import type { BankSnapshot, CharacterId } from '../engine/battleTypes'

export type HomeTeam = 'left' | 'right'
export type HomeDepth = 'back' | 'mid' | 'front'

export interface HomeStageFighterSpec {
  readonly id: CharacterId
  readonly team: HomeTeam
  readonly depth: HomeDepth
  readonly targetFacing: 'right' | 'left'
  readonly mirrored: boolean
  readonly scaleRatio: number
  readonly idleDelaySec: number
}

/**
 * Native facing directions verified directly against public/assets/characters/sprite-metrics.json
 * and all 18 (idle / attack / ult) WebP sprites.
 */
export const HOME_NATIVE_FACING_RIGHT: Readonly<Record<CharacterId, boolean>> = {
  ignis: true,
  aegis: false,
  astra: true,
  gale: false,
  'zero-x': true,
  spark: false,
}

export function shouldMirrorHomeFighter(id: CharacterId, targetFacing: 'right' | 'left'): boolean {
  const facesRight = HOME_NATIVE_FACING_RIGHT[id]
  return targetFacing === 'right' ? !facesRight : facesRight
}

/**
 * 3v3 symmetric V-formation flanking the center logo, left-to-right visual order:
 * Left squad (facing right):  ignis (back 82%) -> aegis (mid 90%) -> astra (front 100%)
 * Right squad (facing left):  gale (front 100%) -> zero-x (mid 90%) -> spark (back 82%)
 */
export const HOME_STAGE_FIGHTERS: readonly HomeStageFighterSpec[] = [
  {
    id: 'ignis',
    team: 'left',
    depth: 'back',
    targetFacing: 'right',
    mirrored: shouldMirrorHomeFighter('ignis', 'right'),
    scaleRatio: 0.82,
    idleDelaySec: 0,
  },
  {
    id: 'aegis',
    team: 'left',
    depth: 'mid',
    targetFacing: 'right',
    mirrored: shouldMirrorHomeFighter('aegis', 'right'),
    scaleRatio: 0.9,
    idleDelaySec: -0.85,
  },
  {
    id: 'astra',
    team: 'left',
    depth: 'front',
    targetFacing: 'right',
    mirrored: shouldMirrorHomeFighter('astra', 'right'),
    scaleRatio: 1,
    idleDelaySec: -1.7,
  },
  {
    id: 'gale',
    team: 'right',
    depth: 'front',
    targetFacing: 'left',
    mirrored: shouldMirrorHomeFighter('gale', 'left'),
    scaleRatio: 1,
    idleDelaySec: -0.45,
  },
  {
    id: 'zero-x',
    team: 'right',
    depth: 'mid',
    targetFacing: 'left',
    mirrored: shouldMirrorHomeFighter('zero-x', 'left'),
    scaleRatio: 0.9,
    idleDelaySec: -1.3,
  },
  {
    id: 'spark',
    team: 'right',
    depth: 'back',
    targetFacing: 'left',
    mirrored: shouldMirrorHomeFighter('spark', 'left'),
    scaleRatio: 0.82,
    idleDelaySec: -2.15,
  },
] as const

export const HOME_ULT_PREVIEW_MS = 800

export const HOME_TITLE_CHARS = [
  { char: '智', offsetY: 2, tiltDeg: -1.4, delayIndex: 0 },
  { char: '刃', offsetY: -6, tiltDeg: 1.1, delayIndex: 1 },
  { char: '对', offsetY: 3, tiltDeg: -1.0, delayIndex: 2 },
  { char: '决', offsetY: -5, tiltDeg: 1.5, delayIndex: 3 },
] as const

export function resolveHomeFighterPose(
  id: CharacterId,
  hoveredId: CharacterId | null,
  ultId: CharacterId | null,
): Pose {
  if (ultId === id) return 'ult'
  const activeId = ultId ?? hoveredId
  if (activeId === id) return 'attack'
  return 'idle'
}

export function formatHomeBankBadge(
  builtinBankCount: number,
  builtinQuestionTotal: number,
  customBanks: readonly BankSnapshot[],
): string {
  if (customBanks.length > 0) {
    return `${builtinBankCount} 内置 · ${customBanks.length} 自建`
  }
  return `${builtinBankCount} 内置 · ${builtinQuestionTotal} 题`
}
