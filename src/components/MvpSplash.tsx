// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, MouseEvent } from 'react'
import { AI_PRESETS, RULES, STEP_MS } from '../config/tuning'
import { CHARACTERS, spriteUrl } from '../data/characters'
import type { BattleMode, Difficulty, Outcome } from '../engine/battleTypes'
import { ArcadeBadge } from './ui/ArcadeBadge'
import { ArcadeIcon } from './ui/ArcadeIcon'
import {
  canSkipSplash,
  computeDefeatEncouragement,
  computeSplashMedals,
  formatAccuracyLabel,
  formatDrawBadgeText,
  handleSplashKeyDown,
  opponentSideOf,
  resolveSplashVariant,
  shouldMirrorSplashPortrait,
} from './mvpSplashModel'
import type { MvpSplashStage, SplashTimeline } from './mvpSplashModel'

const SKIP_EXIT_MS = 160

export function MvpSplash({
  result,
  mode,
  aiDifficulty = 'normal',
  timeline,
  onStageExit,
  onComplete,
}: {
  result: Outcome
  mode: BattleMode
  aiDifficulty?: Difficulty
  timeline: SplashTimeline
  onStageExit: () => void
  onComplete: () => void
}) {
  const variant = useMemo(() => resolveSplashVariant(result, mode), [result, mode])
  const medals = useMemo(() => computeSplashMedals(result, mode), [result, mode])
  const [stage, setStage] = useState<MvpSplashStage>(() => (timeline.sweepEndMs > 0 ? 'sweep' : 'hold'))
  const [skipReady, setSkipReady] = useState(() => timeline.skipUnlockMs <= 0)
  const [skipped, setSkipped] = useState(false)

  const startedAtRef = useRef<number>(0)
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set())
  const exitedRef = useRef(false)
  const completedRef = useRef(false)
  const onStageExitRef = useRef(onStageExit)
  const onCompleteRef = useRef(onComplete)
  onStageExitRef.current = onStageExit
  onCompleteRef.current = onComplete

  const clearAllTimers = useCallback(() => {
    for (const timer of timersRef.current) clearTimeout(timer)
    timersRef.current.clear()
  }, [])

  const schedule = useCallback((fn: () => void, delayMs: number) => {
    const timer = setTimeout(() => {
      timersRef.current.delete(timer)
      fn()
    }, Math.max(0, delayMs))
    timersRef.current.add(timer)
  }, [])

  const notifyStageExit = useCallback(() => {
    if (exitedRef.current) return
    exitedRef.current = true
    onStageExitRef.current()
  }, [])

  const notifyComplete = useCallback(() => {
    if (completedRef.current) return
    completedRef.current = true
    clearAllTimers()
    notifyStageExit()
    onCompleteRef.current()
  }, [clearAllTimers, notifyStageExit])

  const triggerSkip = useCallback(() => {
    if (completedRef.current || skipped) return
    const elapsed = performance.now() - startedAtRef.current
    if (!canSkipSplash(elapsed, timeline)) return
    clearAllTimers()
    setSkipped(true)
    setStage('exit')
    notifyStageExit()
    if (timeline.reducedMotion) {
      notifyComplete()
      return
    }
    schedule(() => notifyComplete(), SKIP_EXIT_MS)
  }, [clearAllTimers, notifyComplete, notifyStageExit, schedule, skipped, timeline])

  useEffect(() => {
    startedAtRef.current = performance.now()
    exitedRef.current = false
    completedRef.current = false

    if (timeline.totalMs <= 0) {
      notifyComplete()
      return
    }

    if (timeline.sweepEndMs > 0) {
      schedule(() => setStage('hold'), timeline.sweepEndMs)
    } else {
      setStage('hold')
    }

    if (timeline.skipUnlockMs > 0) {
      schedule(() => setSkipReady(true), timeline.skipUnlockMs)
    } else {
      setSkipReady(true)
    }

    schedule(() => {
      setStage('exit')
      notifyStageExit()
    }, timeline.holdEndMs)

    schedule(() => notifyComplete(), timeline.totalMs)

    return () => {
      clearAllTimers()
    }
  }, [clearAllTimers, notifyComplete, notifyStageExit, schedule, timeline])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const elapsed = performance.now() - startedAtRef.current
      handleSplashKeyDown(event, canSkipSplash(elapsed, timeline), triggerSkip)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [timeline, triggerSkip])

  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    triggerSkip()
  }

  const p1 = result.fighters.P1
  const p2 = result.fighters.P2
  const p1Char = CHARACTERS[p1.characterId]
  const p2Char = CHARACTERS[p2.characterId]
  const winnerSide = result.winner === 'DRAW' ? null : result.winner
  const winner = winnerSide ? result.fighters[winnerSide] : null
  const winnerChar = winner ? CHARACTERS[winner.characterId] : null
  const loserSide = opponentSideOf(result)
  const loser = result.fighters[loserSide]
  const loserChar = CHARACTERS[loser.characterId]
  const durationSec = Math.max(1, Math.round((result.durationTicks * STEP_MS) / 1000))
  const maxHp = Math.max(1, result.maxHp || RULES.maxHp)
  const exitDurationMs = skipped ? SKIP_EXIT_MS : Math.max(160, timeline.totalMs - timeline.holdEndMs)

  const themePrimary = variant === 'DEFEAT'
    ? '#38BDF8'
    : variant === 'DRAW'
      ? '#FACC15'
      : (winnerChar?.color ?? '#A855F7')
  const themeAccent = variant === 'DEFEAT'
    ? '#991B1B'
    : variant === 'DRAW'
      ? '#F59E0B'
      : (winnerChar?.accent ?? '#F59E0B')

  const cssVars = {
    '--splash-primary': themePrimary,
    '--splash-accent': themeAccent,
    '--splash-p1': p1Char.color,
    '--splash-p2': p2Char.color,
    '--splash-total-ms': `${timeline.totalMs}ms`,
    '--splash-sweep-ms': `${Math.max(120, timeline.sweepEndMs)}ms`,
    '--splash-stage2-delay': `${timeline.sweepEndMs}ms`,
    '--splash-exit-ms': `${exitDurationMs}ms`,
  } as CSSProperties

  const defeatNote = variant === 'DEFEAT' ? computeDefeatEncouragement(result, aiDifficulty) : ''
  const p1HpPct = Math.max(0, Math.min(100, Math.round((p1.hp / maxHp) * 100)))
  const p2HpPct = Math.max(0, Math.min(100, Math.round((p2.hp / maxHp) * 100)))
  const p1AccLabel = formatAccuracyLabel(p1.correct, p1.answered)
  const p2AccLabel = formatAccuracyLabel(p2.correct, p2.answered)
  const opponentTag = mode === 'PVE' && loserSide === 'P2' ? 'AI' : loserSide

  return (
    <div
      className="mvp-splash"
      role="region"
      aria-label={
        variant === 'VICTORY'
          ? `MVP 胜者结算特写：${winnerChar?.name ?? ''}`
          : variant === 'DEFEAT'
            ? 'PVE 惜败结算过场'
            : '平局结算过场'
      }
      data-variant={variant}
      data-stage={stage}
      data-skip-ready={skipReady}
      data-skipped={skipped}
      data-reduced-motion={timeline.reducedMotion}
      style={cssVars}
      onClick={handleClick}
    >
      {/* Background FX layer — ONLY this layer may subtly shake on impact; text NEVER shakes */}
      <div className="mvp-splash-bg" aria-hidden="true">
        <div className="mvp-splash-glow" />
        <div className="mvp-splash-slash" />
        <div className="mvp-splash-slash-secondary" />
        {variant === 'DRAW' && <div className="mvp-splash-draw-seam" />}
        <div className="mvp-splash-speedlines">
          <i className="sl-1" />
          <i className="sl-2" />
          <i className="sl-3" />
          <i className="sl-4" />
          <i className="sl-5" />
        </div>
        <div className="mvp-splash-watermark">
          {variant === 'VICTORY' ? 'VICTORY' : variant === 'DEFEAT' ? 'RETRY' : 'DRAW'}
        </div>
        <div className="mvp-splash-aura" />
      </div>

      {/* Main Content Stage */}
      <div className="mvp-splash-stage">
        {variant === 'VICTORY' && winner && winnerChar && (
          <div className="mvp-splash-grid">
            <div className="mvp-splash-portrait-col">
              <div className="mvp-splash-portrait-wrap">
                <img
                  className={
                    'mvp-splash-afterimage' +
                    (shouldMirrorSplashPortrait(winner.characterId, 'right') ? ' mvp-splash-portrait-mirror' : '')
                  }
                  src={spriteUrl(winner.characterId, 'idle')}
                  alt=""
                  aria-hidden="true"
                />
                <img
                  className={
                    'mvp-splash-portrait' +
                    (shouldMirrorSplashPortrait(winner.characterId, 'right') ? ' mvp-splash-portrait-mirror' : '')
                  }
                  src={spriteUrl(winner.characterId, 'idle')}
                  alt={winnerChar.name}
                />
              </div>
            </div>

            <div className="mvp-splash-lockup">
              <div className="mvp-splash-top-badges">
                <ArcadeBadge variant="gold" className="mvp-splash-pill mvp-splash-pill-win">
                  <ArcadeIcon name="trophy" size={16} /> {winnerSide} WIN · {result.reason === 'KO' ? 'K.O. 终结' : 'TIME OVER 判定'}
                </ArcadeBadge>
                {result.matchFormat === 'BO3' && (
                  <ArcadeBadge variant="crimson" className="mvp-splash-pill">
                    BO3 {result.wins.P1} : {result.wins.P2}
                  </ArcadeBadge>
                )}
                <ArcadeBadge variant="crimson" className="mvp-splash-pill mvp-splash-pill-sector">
                  01 / CRIMSON DISTRICT
                </ArcadeBadge>
                <span className="mvp-splash-meta-chip">
                  用时 {durationSec}s · 剩余 {winner.hp} HP
                </span>
              </div>

              <div className="mvp-splash-title-row">
                <span className="mvp-splash-kicker-big">MVP</span>
                <div className="mvp-splash-title-stack">
                  <span className="mvp-splash-victory-word">· VICTORY</span>
                  <span className="mvp-splash-sub-zh">智 刃 胜 者 特 写</span>
                </div>
              </div>

              <div className="mvp-splash-nameplate">
                <span className="mvp-splash-nameplate-bar" aria-hidden="true" />
                <div className="mvp-splash-nameplate-body">
                  <div className="mvp-splash-name-line">
                    <strong>{winnerChar.name}</strong>
                    <span>{winnerChar.title}</span>
                  </div>
                  <p className="mvp-splash-quote">“{winnerChar.quote}”</p>
                </div>
              </div>

              {medals.length > 0 && (
                <div className="mvp-splash-medals" data-count={medals.length} aria-label="本局高光勋章">
                  {medals.map((medal, index) => (
                    <div
                      key={medal.id}
                      className={`badge badge-${medal.variant} mvp-splash-medal`}
                      style={{ '--medal-index': index } as CSSProperties}
                      data-medal-id={medal.id}
                    >
                      <span className="mvp-medal-icon" aria-hidden="true">
                        <ArcadeIcon name={medal.icon} size={20} />
                      </span>
                      <div className="mvp-medal-text">
                        <strong>{medal.title}</strong>
                        <small>{medal.detail}</small>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <p className="mvp-splash-context">
                出战题库：{winner.bankName}（{(winner.damageTenths / 10).toFixed(1)}x 倍率）
                <span className="mvp-context-sep" aria-hidden="true">｜</span>
                对手：{opponentTag} {loserChar.name}（{loser.bankName} · {(loser.damageTenths / 10).toFixed(1)}x）
              </p>
            </div>
          </div>
        )}

        {variant === 'DEFEAT' && (
          <div className="mvp-splash-grid mvp-splash-grid-defeat">
            <div className="mvp-splash-portrait-col">
              <div className="mvp-splash-portrait-wrap">
                <img
                  className={
                    'mvp-splash-portrait mvp-splash-portrait-defeat' +
                    (shouldMirrorSplashPortrait(p1.characterId, 'right') ? ' mvp-splash-portrait-mirror' : '')
                  }
                  src={spriteUrl(p1.characterId, 'idle')}
                  alt={p1Char.name}
                />
              </div>
            </div>

            <div className="mvp-splash-lockup mvp-splash-lockup-defeat">
              <div className="mvp-splash-top-badges">
                <ArcadeBadge variant="slate" className="mvp-splash-pill">
                  PVE {AI_PRESETS[aiDifficulty].shortLabel}挑战 · 惜败
                </ArcadeBadge>
                {result.matchFormat === 'BO3' && (
                  <ArcadeBadge variant="crimson" className="mvp-splash-pill">
                    BO3 {result.wins.P1} : {result.wins.P2}
                  </ArcadeBadge>
                )}
                <span className="mvp-splash-meta-chip">
                  用时 {durationSec}s · AI 剩余 {p2.hp} HP
                </span>
              </div>

              <div className="mvp-splash-title-row mvp-splash-defeat-head">
                <h1 className="mvp-splash-defeat-title">DEFEAT</h1>
                <p className="mvp-splash-defeat-sub">再战一局 · 绝地反击</p>
                <p className="mvp-splash-defeat-note">{defeatNote}</p>
              </div>

              {medals.length > 0 && (
                <div className="mvp-splash-medals mvp-splash-medals-defeat" data-count={medals.length} aria-label="本局亮点数据">
                  {medals.map((medal, index) => (
                    <div
                      key={medal.id}
                      className={`badge badge-${medal.variant} mvp-splash-medal`}
                      style={{ '--medal-index': index } as CSSProperties}
                      data-medal-id={medal.id}
                    >
                      <span className="mvp-medal-icon" aria-hidden="true">
                        <ArcadeIcon name={medal.icon} size={20} />
                      </span>
                      <div className="mvp-medal-text">
                        <strong>{medal.title}</strong>
                        <small>{medal.detail}</small>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <p className="mvp-splash-context">
                我方：{p1Char.name}（命中率 {formatAccuracyLabel(p1.correct, p1.answered)}）
                <span className="mvp-context-sep" aria-hidden="true">｜</span>
                AI 对手：{p2Char.name}（{AI_PRESETS[aiDifficulty].shortLabel} · 剩余 {p2.hp} HP）
              </p>
            </div>
          </div>
        )}

        {variant === 'DRAW' && (
          <div className="mvp-splash-draw-grid">
            <div className="mvp-splash-draw-fighter is-p1">
              <div className="mvp-splash-portrait-wrap">
                <img
                  className={
                    'mvp-splash-portrait' +
                    (shouldMirrorSplashPortrait(p1.characterId, 'right') ? ' mvp-splash-portrait-mirror' : '')
                  }
                  src={spriteUrl(p1.characterId, 'idle')}
                  alt={p1Char.name}
                />
              </div>
              <span className="mvp-draw-fighter-tag">P1 · {p1Char.name}</span>
            </div>

            <div className="mvp-splash-draw-center">
              <div className="mvp-splash-top-badges mvp-splash-top-badges-center">
                <ArcadeBadge variant="gold" className="mvp-splash-pill">
                  {formatDrawBadgeText(result)}
                </ArcadeBadge>
                {result.matchFormat === 'BO3' && (
                  <ArcadeBadge variant="slate" className="mvp-splash-pill">
                    BO3 {result.wins.P1} : {result.wins.P2}
                  </ArcadeBadge>
                )}
              </div>

              <div className="mvp-splash-draw-title-wrap">
                <h1 className="mvp-splash-draw-title">DRAW</h1>
                <p className="mvp-splash-draw-sub">势 均 力 敌</p>
              </div>

              <div className="mvp-splash-draw-compare" aria-label="双方血量与命中率对比">
                <div className="mvp-draw-compare-row">
                  <span className="mvp-draw-side-p1">P1 {p1AccLabel} · {p1.hp} HP</span>
                  <strong className="mvp-draw-vs">VS</strong>
                  <span className="mvp-draw-side-p2">{mode === 'PVE' ? 'AI' : 'P2'} {p2AccLabel} · {p2.hp} HP</span>
                </div>
                <div className="mvp-draw-bars" aria-hidden="true">
                  <div className="mvp-draw-bar-track is-left">
                    <i style={{ width: `${p1HpPct}%` }} />
                  </div>
                  <span className="mvp-draw-bar-seam" />
                  <div className="mvp-draw-bar-track is-right">
                    <i style={{ width: `${p2HpPct}%` }} />
                  </div>
                </div>
              </div>
            </div>

            <div className="mvp-splash-draw-fighter is-p2">
              <div className="mvp-splash-portrait-wrap">
                <img
                  className={
                    'mvp-splash-portrait' +
                    (shouldMirrorSplashPortrait(p2.characterId, 'left') ? ' mvp-splash-portrait-mirror' : '')
                  }
                  src={spriteUrl(p2.characterId, 'idle')}
                  alt={p2Char.name}
                />
              </div>
              <span className="mvp-draw-fighter-tag">{mode === 'PVE' ? 'AI' : 'P2'} · {p2Char.name}</span>
            </div>
          </div>
        )}
      </div>

      {/* Dedicated footer row so skip hint NEVER collides with portrait/title/medals */}
      <div className="mvp-splash-footer">
        <div
          className="mvp-splash-skip-hint"
          data-visible={skipReady}
          aria-hidden={!skipReady}
        >
          <span>点击任意处或按 [Space / Enter / Esc] 跳过</span>
          <span className="mvp-skip-arrow" aria-hidden="true">→</span>
        </div>
      </div>

      {/* Bottom auto-advance progress bar */}
      <div className="mvp-splash-progress" aria-hidden="true">
        <div className="mvp-splash-progress-fill" />
      </div>
    </div>
  )
}
