// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { RULES } from '../../config/tuning'
import { ArcadeIcon } from './ArcadeIcon'
import { onPress } from './press'

export function EnergySegments({ charge }: { charge: number }) {
  return <span className="energy-segments" aria-hidden="true">
    {Array.from({ length: RULES.chargeMax }, (_, i) => <i key={i} data-filled={i < charge} />)}
  </span>
}

export function UltGaugeButton({
  hotkey,
  skill,
  charge,
  damage,
  enabled,
  trigger,
  aiWarning = false,
  isAi = false,
  ultWindowRemainingMs = 0,
  ultWindowTotalMs = 0,
  ultUrgent = false,
  aiWarnRemainingMs = 0,
}: {
  hotkey: string
  skill: string
  charge: number
  damage: number
  enabled: boolean
  trigger: () => void
  aiWarning?: boolean
  isAi?: boolean
  ultWindowRemainingMs?: number
  ultWindowTotalMs?: number
  ultUrgent?: boolean
  aiWarnRemainingMs?: number
}) {
  const full = charge === RULES.chargeMax
  if (isAi && (aiWarning || full)) {
    const warnSec = aiWarnRemainingMs > 0 ? `${(aiWarnRemainingMs / 1000).toFixed(1)}s` : ''
    return <button type="button" className="ult-slot ult-ai-warning" data-ready="false" data-ai-warning="true" disabled>
      <span className="ult-name">
        <ArcadeIcon name="warning" size="1.15em" className="ult-slot-icon" />
        <span className="ult-name-text">
          {warnSec ? `AI 必杀预警 · ${warnSec} 后释放「${skill}」` : `AI 必杀就绪！即将释放 · ${skill}`}
        </span>
      </span>
      <span className="ult-damage ult-damage-warn">破盾 {damage} 伤</span>
    </button>
  }
  const canCast = full && enabled && !isAi
  const timedWindow = full && ultWindowTotalMs > 0 && ultWindowRemainingMs > 0
  const windowSec = timedWindow ? `${(ultWindowRemainingMs / 1000).toFixed(1)}s` : ''
  return <button type="button" className="ult-slot" data-ready={canCast} data-urgent={canCast && ultUrgent ? 'true' : undefined}
    disabled={!canCast} {...(isAi ? {} : onPress(trigger))}>
    <span className="ult-name">
      <ArcadeIcon name="bolt" size="1.15em" className="ult-slot-icon" />
      <span className="ult-name-text">
        {full && !isAi
          ? (timedWindow
            ? `必杀窗口 ${windowSec} [${hotkey}] · ${skill}`
            : `[${hotkey}] 释放必杀 · ${skill}`)
          : (isAi ? 'AI · ' : '') + skill + ' · 充能 ' + charge + '/' + RULES.chargeMax}
      </span>
    </span>
    {canCast ? <span className="ult-damage">破盾 {damage} 伤</span> : <EnergySegments charge={charge} />}
  </button>
}
