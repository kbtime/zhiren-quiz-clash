// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { inlineSprites } from 'virtual:character-assets'
import type { CharacterId } from '../engine/battleTypes'

export const POSES = ['idle', 'attack', 'hurt', 'ult'] as const
export type Pose = typeof POSES[number]

const assets = import.meta.env.BASE_URL + 'assets/characters/'
export const metricsUrl = assets + 'sprite-metrics.json'
export const spriteUrl = (id: CharacterId, pose: Pose = 'idle') =>
  inlineSprites?.[id + '/' + pose] ?? (assets + id + '/' + pose + '.webp')

export interface FighterIdentity {
  name: string
  title: string
  color: string
  accent: string
  skill: string
  intro: string
  quote: string
}

export const CHARACTERS: Record<CharacterId, FighterIdentity> = {
  astra: { name: '星语', title: '星界书官', color: '#A855F7', accent: '#F59E0B',
    skill: '星穹崩裂', intro: '你的破绽，早已写在书页里。', quote: '星轨归位——终局宣判！' },
  gale: { name: '凌风', title: '翠影浪客', color: '#10B981', accent: '#E2E8F0',
    skill: '青冥绝影', intro: '出招吧，别慢半拍。', quote: '疾风无影——一刀断魂！' },
  ignis: { name: '赤焰', title: '烈拳暴徒', color: '#EF4444', accent: '#FB923C',
    skill: '赤焰升龙破', intro: '热身结束，接我一拳！', quote: '燃起来吧——赤焰升龙破！' },
  aegis: { name: '雷盾', title: '铁壁机甲师', color: '#38BDF8', accent: '#CBD5E1',
    skill: '天穹电磁炮', intro: '防线已就位，尽管攻过来。', quote: '能量超载——天穹炮击！' },
  'zero-x': { name: '零号机', title: '脉冲战机', color: '#FACC15', accent: '#64748B',
    skill: '零度超载', intro: '目标锁定，胜率测算中……99.8%。', quote: '执行终结协议——零度超载！' },
  spark: { name: '小闪电', title: '疾电少年', color: '#EC4899', accent: '#22D3EE',
    skill: '超能炫光连击', intro: '别小看我个子小，答题你可跟不上！', quote: '超级充能——炫光全开！' },
}
