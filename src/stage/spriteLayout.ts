// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { inlineMetrics } from 'virtual:character-assets'
import { STAGE } from '../config/tuning'
import { metricsUrl } from '../data/characters'
import type { Pose } from '../data/characters'
import type { CharacterId } from '../engine/battleTypes'

export interface PoseMetrics {
  anchorX: number
  anchorY: number
  bodyHeightRatio: number
  scaleCorrection: number
}

export type SpriteMetrics = Record<CharacterId, { nativeFacingRight: boolean; poses: Record<Pose, PoseMetrics> }>

let cachedMetrics: SpriteMetrics | null = null

export async function loadSpriteMetrics(signal: AbortSignal) {
  signal.throwIfAborted()
  if (inlineMetrics) {
    return inlineMetrics.characters as SpriteMetrics
  }
  if (cachedMetrics) {
    return cachedMetrics
  }
  const response = await fetch(metricsUrl, { signal })
  if (!response.ok) throw new Error('Fighter metrics failed to load')
  const { characters } = await response.json() as { characters: SpriteMetrics }
  cachedMetrics = characters
  return characters
}

export function stageGeometry(width: number, height: number) {
  const scale = Math.min(width / STAGE.width, height / STAGE.height)
  // Keep space for the camera zoom, jump and fall on a compressed stage.
  const compact = Math.max(0, Math.min(1, (STAGE.height - height) / 20))
  return {
    scale,
    actorScale: scale * (1 - 0.27 * compact),
    floor: height * (STAGE.groundY - 0.11 * compact),
    castLift: scale * (34 - 24 * compact),
    fallAngle: 0.96 - 0.54 * compact,
  }
}

export function spriteLayout(metric: PoseMetrics, idleHeight: number, facingRight: boolean, textureHeight: number, stageScale: number) {
  // scaleCorrection normalizes each pose to the fighter's idle height. Divide
  // by that idle ratio to put every fighter on the same visual height scale.
  const scale = STAGE.bodyHeight * stageScale * metric.scaleCorrection / (Math.max(1, textureHeight) * idleHeight)
  return { anchor: [metric.anchorX, metric.anchorY] as const, scaleX: facingRight ? scale : -scale, scaleY: scale }
}
