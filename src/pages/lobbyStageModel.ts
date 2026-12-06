// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import type { Pose } from '../data/characters'
import type { CharacterId, Difficulty, Side } from '../engine/battleTypes'
import type { AudioPreference, FightRulesPreference } from '../storage/bankStore'
import { defaultRules } from '../storage/bankStore'
import { shouldMirrorHomeFighter } from './homeStageModel'

export const LOBBY_ATTACK_FLASH_MS = 500

export const DEFAULT_LOBBY_AUDIO: Readonly<AudioPreference> = {
  bgm: true,
  sfx: true,
  voice: true,
  en: true,
  autoRead: false,
}

export interface LobbyAiPill {
  readonly id: Difficulty
  readonly label: string
}

export const LOBBY_AI_PILLS: readonly LobbyAiPill[] = [
  { id: 'easy', label: '新手 · 稳健' },
  { id: 'normal', label: '进阶 · 均势' },
  { id: 'hard', label: '宗师 · 高压' },
] as const

export interface MultiplierPreset {
  readonly id: string
  readonly label: string
  readonly note: string
  readonly p1Tenths: number
  readonly p2Tenths: number
}

export const LOBBY_MULTIPLIER_PRESETS: readonly MultiplierPreset[] = [
  { id: '13-8', label: '1.3x vs 0.8x', note: '~1.5倍', p1Tenths: 13, p2Tenths: 8 },
  { id: '17-7', label: '1.7x vs 0.7x', note: '~2倍', p1Tenths: 17, p2Tenths: 7 },
  { id: '10-10', label: '1.0x vs 1.0x', note: '公平基准', p1Tenths: 10, p2Tenths: 10 },
] as const

/**
 * Bench ordering per side so the 5 unselected fighters always form a balanced
 * 3 (back row) + 2 (mid row) echelon matching the approved Lobby 2.0 layout.
 */
const P1_BENCH_ORDER: readonly CharacterId[] = ['ignis', 'aegis', 'gale', 'zero-x', 'spark', 'astra']
const P2_BENCH_ORDER: readonly CharacterId[] = ['astra', 'aegis', 'ignis', 'gale', 'zero-x', 'spark']

export interface LobbyBenchFormation {
  readonly topRow: readonly CharacterId[]
  readonly bottomRow: readonly CharacterId[]
}

export function getLobbyBenchFormation(side: Side, selectedId: CharacterId): LobbyBenchFormation {
  const order = side === 'P1' ? P1_BENCH_ORDER : P2_BENCH_ORDER
  const bench = order.filter((id) => id !== selectedId)
  return {
    topRow: bench.slice(0, 3),
    bottomRow: bench.slice(3, 5),
  }
}

export function shouldMirrorLobbyFighter(id: CharacterId, side: Side): boolean {
  return shouldMirrorHomeFighter(id, side === 'P1' ? 'right' : 'left')
}

export interface SpriteCalibration {
  readonly anchorY: number
  readonly scaleCorrection: number
}

/**
 * Foot baseline anchorY & scaleCorrection extracted from public/assets/characters/sprite-metrics.json
 * (verified by tests/lobbyPage.test.ts) so all 6 fighters stand on the exact floor ring baseline
 * and do not vertically hop during the 500ms attack pose flash.
 */
export const LOBBY_SPRITE_METRICS: Readonly<Record<CharacterId, Readonly<Record<'idle' | 'attack', SpriteCalibration>>>> = {
  aegis: {
    idle: { anchorY: 0.9408, scaleCorrection: 1 },
    attack: { anchorY: 0.9417, scaleCorrection: 0.997 },
  },
  astra: {
    idle: { anchorY: 0.9467, scaleCorrection: 1 },
    attack: { anchorY: 0.9483, scaleCorrection: 1.008 },
  },
  gale: {
    idle: { anchorY: 0.9625, scaleCorrection: 1 },
    attack: { anchorY: 0.9175, scaleCorrection: 1.12 },
  },
  ignis: {
    idle: { anchorY: 0.945, scaleCorrection: 1 },
    attack: { anchorY: 0.9458, scaleCorrection: 0.995 },
  },
  spark: {
    idle: { anchorY: 0.925, scaleCorrection: 1 },
    attack: { anchorY: 0.9333, scaleCorrection: 0.988 },
  },
  'zero-x': {
    idle: { anchorY: 0.9542, scaleCorrection: 1 },
    attack: { anchorY: 0.9558, scaleCorrection: 0.997 },
  },
}

const REFERENCE_ANCHOR_Y = 0.95

export function getLobbyFootOffsetPct(id: CharacterId, pose: Extract<Pose, 'idle' | 'attack'>): number {
  const { anchorY } = LOBBY_SPRITE_METRICS[id][pose]
  return Number(((REFERENCE_ANCHOR_Y - anchorY) * 100).toFixed(2))
}

export function getLobbyPoseScale(id: CharacterId, pose: Extract<Pose, 'idle' | 'attack'>): number {
  return LOBBY_SPRITE_METRICS[id][pose].scaleCorrection
}

export interface MultiplierDisplayInfo {
  readonly formatted: string
  readonly isDefault: boolean
  readonly badgeText: string
  readonly hintText: string
  readonly popoverBadge: string
}

export function formatMultiplierInfo(tenths: number, side: Side): MultiplierDisplayInfo {
  const formatted = `${(tenths / 10).toFixed(1)}x`
  if (tenths === 10) {
    return {
      formatted,
      isDefault: true,
      badgeText: '标准伤害',
      hintText: side === 'P1' ? '默认公平基准 · 跨级可点自定义微调' : '支持 0.5x – 2.0x 独立调节',
      popoverBadge: `${formatted} · 标准伤害`,
    }
  }
  if (tenths > 10) {
    const pct = Math.round((tenths - 10) * 10)
    return {
      formatted,
      isDefault: false,
      badgeText: `+${pct}% 伤害`,
      hintText: `跨级补偿 +${pct}% · 适合长题/高年级`,
      popoverBadge: `${formatted} · +${pct}% 伤害`,
    }
  }
  const pct = Math.round((10 - tenths) * 10)
  return {
    formatted,
    isDefault: false,
    badgeText: `-${pct}% 伤害`,
    hintText: `平衡微调 -${pct}% · 适合极速口算`,
    popoverBadge: `${formatted} · -${pct}% 伤害`,
  }
}

export function formatAudioSummary(audio: AudioPreference): { shortText: string; detailText: string } {
  const detailText = [
    `BGM ${audio.bgm ? '开' : '关'}`,
    `音效 ${audio.sfx ? '开' : '关'}`,
    `播报 ${audio.voice ? '开' : '关'}`,
    `EN 朗读 ${audio.en ? '开' : '关'}`,
    `自动朗读 ${audio.autoRead ? '开' : '关'}`,
  ].join(' · ')

  const coreOn = Number(audio.bgm) + Number(audio.sfx) + Number(audio.voice) + Number(audio.en)
  if (coreOn === 4 && !audio.autoRead) {
    return { shortText: '开', detailText }
  }
  if (coreOn === 4 && audio.autoRead) {
    return { shortText: '开 · 自动朗读', detailText }
  }
  if (coreOn === 0 && !audio.autoRead) {
    return { shortText: '全关', detailText }
  }
  if (coreOn === 0 && audio.autoRead) {
    return { shortText: '仅自动朗读', detailText }
  }
  return {
    shortText: `${coreOn}/4 开${audio.autoRead ? ' · 自动朗读' : ''}`,
    detailText,
  }
}

export interface CustomRulesAnalysis {
  readonly customCount: number
  readonly hasCustom: boolean
  readonly items: readonly string[]
  readonly summaryText: string
}

export function analyzeCustomRules(
  rules: FightRulesPreference,
  audio: AudioPreference,
): CustomRulesAnalysis {
  const defaults = defaultRules()
  const items: string[] = []

  if (rules.matchFormat !== defaults.matchFormat) {
    items.push(`赛制 ${rules.matchFormat === 'BO3' ? 'BO3 三局两胜' : 'BO1 一局胜负'}`)
  }
  if (rules.maxHp !== defaults.maxHp) {
    items.push(`血量 ${rules.maxHp} HP`)
  }
  if (rules.roundMs !== defaults.roundMs) {
    items.push(`时长 ${rules.roundMs === null ? '无限血战' : `${rules.roundMs / 1000}s`}`)
  }
  if (rules.questionMs !== defaults.questionMs) {
    items.push(`单题限时 ${rules.questionMs === null ? '关' : `${rules.questionMs / 1000}s`}`)
  }
  if (rules.mistakeHeal !== defaults.mistakeHeal) {
    items.push(`答错回血 ${rules.mistakeHeal === 0 ? '关闭' : `+${rules.mistakeHeal} HP`}`)
  }

  if (audio.bgm !== DEFAULT_LOBBY_AUDIO.bgm) items.push(`BGM ${audio.bgm ? '开' : '关'}`)
  if (audio.sfx !== DEFAULT_LOBBY_AUDIO.sfx) items.push(`街机音效 ${audio.sfx ? '开' : '关'}`)
  if (audio.voice !== DEFAULT_LOBBY_AUDIO.voice) items.push(`配音播报 ${audio.voice ? '开' : '关'}`)
  if (audio.en !== DEFAULT_LOBBY_AUDIO.en) items.push(`EN 朗读 ${audio.en ? '开' : '关'}`)
  if (audio.autoRead !== DEFAULT_LOBBY_AUDIO.autoRead) items.push(`英文自动朗读 ${audio.autoRead ? '开' : '关'}`)

  const customCount = items.length
  if (customCount === 0) {
    return {
      customCount: 0,
      hasCustom: false,
      items,
      summaryText: '当前均为默认规则',
    }
  }
  if (customCount <= 2) {
    return {
      customCount,
      hasCustom: true,
      items,
      summaryText: `已自定义 ${customCount} 项：${items.join(' · ')}`,
    }
  }
  return {
    customCount,
    hasCustom: true,
    items,
    summaryText: `已自定义 ${customCount} 项`,
  }
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}
