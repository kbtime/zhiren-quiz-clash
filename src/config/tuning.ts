// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
export const STEP_MS = 10
export const MAX_FRAME_GAP_MS = 250
export const ULT_URGENT_PULSE_MS = 300

export const RULES = {
  maxHp: 1000,
  roundMs: 90_000,
  questionMs: null,
  mistakeHeal: 65,
  baseDamage: 70,
  tripleBonus: 45,
  comboPercent: [100, 110, 125],
  shieldMitigation: 70,
  shieldCombo: 4,
  chargeMax: 4,
  ultDamage: 190,
  minDamageTenths: 5,
  maxDamageTenths: 20,
} as const

export const HP_OPTIONS = [600, 800, 1000, 1500] as const
export const ROUND_MS_OPTIONS = [60_000, 90_000, 120_000, null] as const
export const QUESTION_MS_OPTIONS = [null, 15_000, 20_000] as const
export const MISTAKE_HEAL_OPTIONS = [0, 50, 65, 80, 100] as const

export const AI_PRESETS = {
  easy: {
    label: '新手 · Rookie',
    shortLabel: '新手',
    tagline: '稳健慢速 · 适合热身体验',
    thinkBaseMs: 5800,
    thinkJitterMs: 1000,
    accuracy: 0.7,
    ultMinMs: 1500,
    ultMaxMs: 2500,
  },
  normal: {
    label: '进阶 · Challenger',
    shortLabel: '进阶',
    tagline: '快攻博弈 · 攻防节奏均衡',
    thinkBaseMs: 4000,
    thinkJitterMs: 800,
    accuracy: 0.8,
    ultMinMs: 800,
    ultMaxMs: 1400,
  },
  hard: {
    label: '宗师 · Master',
    shortLabel: '宗师',
    tagline: '高压连击 · 极速破盾压制',
    thinkBaseMs: 3200,
    thinkJitterMs: 600,
    accuracy: 0.86,
    ultMinMs: 400,
    ultMaxMs: 800,
  },
} as const

export const DEFAULT_TUNING = {
  introMs: 2850,
  finishMs: 1200,
  roundOverMs: 1800,
  mvpSplashMs: 1900,
  mvpSplashSkipMs: 500,
  resultGuardMs: 1000,
  ultMs: 850,
  ultWindowMs: 5000,
  ultUrgentMs: 1500,
  correctMs: 150,
  wrongRevealMs: 500,
  stunBaseMs: 1500,
  stunStepMs: 500,
  stunMaxMs: 3000,
  windupMs: 40,
  poseHoldMs: 260,
  recoveryMs: 170,
  hitstopNormalMs: 55,
  hitstopTripleMs: 90,
  hitstopUltMs: 140,
  flashMs: 85,
  shakeMs: 230,
  shakeNormal: 4,
  shakeTriple: 8,
  shakeUlt: 15,
  cameraZoom: 1.15,
  lungeRatio: 0.15,
  squashX: 1.1,
  squashY: 0.87,
  breathAmount: 0.013,
  breathMs: 2400,
  afterimageAlpha: 0.32,
  healthTrailMs: 450,
  urgentSeconds: 15,
  urgentHpRatio: 0.25,
  tickSeconds: 10,
  bgmBpm: 116,
  urgentBgmBpm: 153,
  duckMs: 800,
}

export type Tuning = Readonly<typeof DEFAULT_TUNING>
export type TuningKey = keyof Tuning

type Control = readonly [key: TuningKey, label: string, min: number, max: number, step: number]
export const TUNING_CONTROLS = [
  ['introMs', '入场 ms', 0, 4000, 10],
  ['mvpSplashMs', 'MVP 过场 ms', 0, 3500, 10],
  ['correctMs', '答对切题 ms', 10, 600, 10],
  ['wrongRevealMs', '正解停留 ms', 0, 1400, 10],
  ['stunBaseMs', '初次硬直 ms', 150, 3000, 10],
  ['stunStepMs', '连错递增 ms', 0, 1000, 10],
  ['stunMaxMs', '硬直上限 ms', 150, 5000, 10],
  ['ultMs', '必杀停表 ms', 200, 2000, 10],
  ['ultWindowMs', '必杀窗口 ms', 0, 10000, 100],
  ['ultUrgentMs', '必杀急闪 ms', 0, 5000, 100],
  ['windupMs', '前摇挤压 ms', 0, 160, 5],
  ['poseHoldMs', '姿态驻留 ms', 60, 700, 10],
  ['hitstopNormalMs', '普攻顿帧 ms', 0, 250, 1],
  ['hitstopTripleMs', '暴击顿帧 ms', 0, 250, 1],
  ['hitstopUltMs', '必杀顿帧 ms', 0, 300, 1],
  ['shakeNormal', '普攻震幅', 0, 22, 1],
  ['shakeTriple', '暴击震幅', 0, 24, 1],
  ['shakeUlt', '必杀震幅', 0, 28, 1],
  ['cameraZoom', '必杀变焦', 1, 1.35, 0.01],
  ['urgentSeconds', '音乐提速 ≤ 秒', 0, 30, 1],
  ['urgentHpRatio', '音乐提速 ≤ 血量比例', 0.05, 0.5, 0.01],
] as const satisfies readonly Control[]

export const STAGE = {
  width: 1280,
  height: 280,
  leftX: 0.243,
  rightX: 0.752,
  groundY: 0.898,
  bodyHeight: 219,
  afterimages: 3,
  particleBudget: 128,
  trailSpacing: 18,
  impactMs: 70,
  damageLabelMs: 570,
  vfxNormalMs: 390,
  vfxUltMs: 580,
  maxDpr: 1.5,
  maxRenderWidth: 1920,
  maxRenderHeight: 720,
  motionReduction: 0.18,
} as const

export function ticks(ms: number) {
  return Math.ceil(ms / STEP_MS)
}

export function validateTuning(current: Tuning, changes: Partial<Tuning>): Tuning {
  const next = { ...current }
  for (const [key, , min, max, step] of TUNING_CONTROLS) {
    const value = changes[key]
    if (typeof value === 'number' && Number.isFinite(value)) {
      const bounded = Math.max(min, Math.min(max, value))
      next[key] = Number((Math.round(bounded / step) * step).toFixed(2))
    }
  }
  return next
}

export function validDamageTenths(value: number, fallback = 10) {
  return Number.isFinite(value)
    ? Math.max(RULES.minDamageTenths, Math.min(RULES.maxDamageTenths, Math.round(value)))
    : fallback
}

export function ultimateDamage(damageTenths: number) {
  return Math.round(RULES.ultDamage * damageTenths / 10)
}
