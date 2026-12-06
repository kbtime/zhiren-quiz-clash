// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import type { CSSProperties } from 'react'

export function HealthBar({ side, hp, max, critical, trailMs, healSeq }: {
  side: 'left' | 'right'; hp: number; max: number; critical: boolean; trailMs: number; healSeq?: number
}) {
  const fill = hp * 100 / max
  const percent = Math.ceil(fill)
  const variables = { '--fill': fill + '%', '--trail-ms': trailMs + 'ms' } as CSSProperties
  return <div className="health-bar" data-side={side} data-critical={critical} style={variables}
    role="progressbar" aria-label={side === 'left' ? 'P1 生命' : 'P2 生命'} aria-valuenow={hp} aria-valuemin={0} aria-valuemax={max}>
    <span className="health-trail" key={healSeq} aria-hidden="true" />
    <span className="health-fill" aria-hidden="true" />
    <span className="health-value">{hp} / {max} HP</span>
    <span className="health-percent">{percent}%</span>
  </div>
}
