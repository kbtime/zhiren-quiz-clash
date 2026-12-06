// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { memo } from 'react'
import type { CSSProperties } from 'react'
import type { Side } from '../../engine/battleTypes'
import { ArcadeIcon } from './ArcadeIcon'
import { onPress } from './press'

export type UltOrbVisualState = 'ready' | 'urgent' | 'expiring' | 'ai-warning'

export interface UltBurstOrbProps {
  side: Side
  visualState: UltOrbVisualState
  hotkey: string
  skill: string
  characterColor: string
  characterAccent: string
  remainingMs: number
  totalMs: number
  frozen: boolean
  stunned: boolean
  disabled: boolean
  onTrigger: () => void
}

const RING_RADIUS = 45
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

function OrbIcon({ state }: { state: UltOrbVisualState }) {
  if (state === 'ai-warning') {
    return (
      <svg className="ult-orb-icon" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M12 3.2L21.4 19.6C21.8 20.3 21.3 21.2 20.5 21.2H3.5C2.7 21.2 2.2 20.3 2.6 19.6L12 3.2Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <path d="M12 9.2V14.4" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
        <circle cx="12" cy="17.6" r="1.35" fill="currentColor" />
      </svg>
    )
  }
  if (state === 'expiring') {
    return (
      <svg className="ult-orb-icon" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" strokeWidth="1.8" opacity="0.65" />
        <path d="M8.8 8.8L15.2 15.2M15.2 8.8L8.8 15.2" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    )
  }
  return (
    <svg className="ult-orb-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M13.6 2L4.8 13.4H11.4L10.2 22L19.2 10.4H12.7L13.6 2Z"
        fill="currentColor"
      />
    </svg>
  )
}

export const UltBurstOrb = memo(function UltBurstOrb({
  side,
  visualState,
  hotkey,
  skill,
  characterColor,
  characterAccent,
  remainingMs,
  totalMs,
  frozen,
  stunned,
  disabled,
  onTrigger,
}: UltBurstOrbProps) {
  const isAiWarning = visualState === 'ai-warning'
  const isExpiring = visualState === 'expiring'
  const isUrgent = visualState === 'urgent'
  const interactive = !isAiWarning && !isExpiring && !disabled
  const progress = isExpiring
    ? 0
    : totalMs > 0
      ? Math.max(0, Math.min(1, remainingMs / totalMs))
      : 1
  const dashOffset = RING_CIRCUMFERENCE * (1 - progress)

  const timeText = isExpiring
    ? '0.0s'
    : totalMs > 0 || (isAiWarning && remainingMs > 0)
      ? `${(Math.max(0, remainingMs) / 1000).toFixed(1)}s`
      : isAiWarning
        ? '预警'
        : 'MAX'

  const primaryLabel = isAiWarning
    ? 'AI 必杀'
    : isExpiring
      ? '已消散'
      : isUrgent
        ? '快点!'
        : '必杀'

  const captionContent = isAiWarning
    ? <><ArcadeIcon name="warning" size={13} /><span>AI 危险预警 · 不可点</span></>
    : isExpiring
      ? <span>能量消散 · 归零重充</span>
      : <><ArcadeIcon name="bolt" size={13} /><span>拍击释放 · {skill}</span></>

  const ariaLabel = isAiWarning
    ? `AI 必杀危险预警，${timeText} 后释放 ${skill}`
    : isExpiring
      ? `${side} 必杀窗口已超时消散`
      : `${side} 释放必杀 ${skill}，剩余 ${timeText}，快捷键 ${hotkey}`

  const style = {
    '--orb-fighter': characterColor,
    '--orb-accent': characterAccent,
  } as CSSProperties

  return (
    <div
      className="ult-orb-anchor"
      data-side={side}
      data-orb-state={visualState}
      data-frozen={frozen ? 'true' : undefined}
      data-stunned={stunned ? 'true' : undefined}
      style={style}
    >
      <div className="ult-orb-shell">
        <div className="ult-orb-vfx" aria-hidden="true">
          <span className="ult-orb-halo" />
          <svg className="ult-orb-arcs" viewBox="0 0 156 156">
            <path
              className="ult-orb-arc-primary"
              d="M78 10 A68 68 0 0 1 138 46"
              fill="none"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
            <path
              className="ult-orb-arc-primary"
              d="M146 84 A68 68 0 0 1 104 142"
              fill="none"
              strokeWidth="3"
              strokeLinecap="round"
            />
            <path
              className="ult-orb-arc-primary"
              d="M66 145 A68 68 0 0 1 14 98"
              fill="none"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
            <path
              className="ult-orb-arc-secondary"
              d="M22 52 A64 64 0 0 1 64 16"
              fill="none"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <path
              className="ult-orb-arc-spike"
              d="M132 30 L144 20 M147 78 L155 78 M124 134 L136 144 M24 126 L12 136 M9 78 L1 78 M32 24 L20 14"
              fill="none"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </svg>
          <svg className="ult-orb-sparks" viewBox="0 0 156 156">
            <circle cx="78" cy="8" r="3.2" />
            <circle cx="136" cy="40" r="2.6" />
            <circle cx="146" cy="100" r="3" />
            <circle cx="102" cy="146" r="2.4" />
            <circle cx="42" cy="140" r="3.2" />
            <circle cx="10" cy="88" r="2.6" />
            <circle cx="24" cy="34" r="2.8" />
          </svg>
          {isExpiring && (
            <svg className="ult-orb-shatter" viewBox="0 0 156 156">
              <circle cx="78" cy="78" r="56" fill="none" strokeWidth="3.2" strokeDasharray="16 14 10 18" />
            </svg>
          )}
        </div>

        <button
          type="button"
          className="ult-orb-button"
          data-side={side}
          data-orb-state={visualState}
          disabled={!interactive}
          aria-disabled={!interactive ? 'true' : undefined}
          tabIndex={isAiWarning || isExpiring ? -1 : 0}
          aria-label={ariaLabel}
          {...(interactive ? onPress(onTrigger) : {})}
        >
          <svg className="ult-orb-ring" viewBox="0 0 100 100" aria-hidden="true">
            <circle className="ult-orb-ring-track" cx="50" cy="50" r={RING_RADIUS} />
            <circle
              className="ult-orb-ring-progress"
              cx="50"
              cy="50"
              r={RING_RADIUS}
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={dashOffset}
            />
          </svg>
          <span className="ult-orb-core">
            <span className="ult-orb-content">
              <OrbIcon state={visualState} />
              <strong className="ult-orb-label">{primaryLabel}</strong>
              <span className="ult-orb-time">{timeText}</span>
            </span>
          </span>
          {!isAiWarning && !isExpiring && (
            <kbd className="ult-orb-keycap" aria-hidden="true">{hotkey}</kbd>
          )}
        </button>
      </div>

      <span className="ult-orb-caption" aria-hidden="true">{captionContent}</span>
    </div>
  )
})
