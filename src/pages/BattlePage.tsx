// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { CSSProperties } from 'react'
import type { ResolvedPerfMode } from '../config/perfMode'
import { RULES, STEP_MS } from '../config/tuning'
import type { Tuning } from '../config/tuning'
import { CONTROLS, QuizPanel } from '../components/QuizPanel'
import type { PanelFlash } from '../components/QuizPanel'
import { TuningDrawer } from '../components/TuningDrawer'
import type { SoundSettings } from '../components/TuningDrawer'
import { ArcadeBadge } from '../components/ui/ArcadeBadge'
import { ArcadeIcon } from '../components/ui/ArcadeIcon'
import { ArcadeModal } from '../components/ui/ArcadeModal'
import { FighterCard } from '../components/ui/FighterCard'
import { HealthBar } from '../components/ui/HealthBar'
import { StageBanner } from '../components/ui/StageBanner'
import { UltBurstOrb } from '../components/ui/UltBurstOrb'
import type { UltOrbVisualState } from '../components/ui/UltBurstOrb'
import { EnergySegments } from '../components/ui/UltGaugeButton'
import { CHARACTERS } from '../data/characters'
import { aiMoodLabel, aiThinkProgress } from '../engine/aiOpponent'
import type { AudioEngine } from '../engine/audioEngine'
import { getIntroBeat, isStunned, isUltUrgent, secondsLeft } from '../engine/battleEngine'
import { BattleRuntime } from '../engine/battleRuntime'
import { CHOICES, SIDES } from '../engine/battleTypes'
import type { BattleConfig, BySide, CharacterId, Outcome, Side } from '../engine/battleTypes'
import { BattleStage } from '../stage/BattleStage'

const makeSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]!
const multiplier = (tenths: number) => (tenths / 10).toFixed(1) + 'x'
const ORB_EXPIRE_MS = 360
type HealFeedback = { seq: number; text: string; restored: number }
type ExpiringOrb = { seq: number; skill: string; color: string; accent: string }

interface FighterHudProps {
  side: Side
  characterId: CharacterId
  bankName: string
  damageTenths: number
  hp: number
  maxHp: number
  shield: number
  combo: number
  charge: number
  stunned: boolean
  critical: boolean
  isAi: boolean
  urgent: boolean
  aiWarnMs: number
  ultWindowRemainingMs: number
  ultWindowTotalMs: number
  healthTrailMs: number
  bo3: boolean
  wins: number
  winsNeeded: number
  heal: HealFeedback | null
}

const FighterHud = memo(function FighterHud({
  side,
  characterId,
  bankName,
  damageTenths,
  hp,
  maxHp,
  shield,
  combo,
  charge,
  stunned,
  critical,
  isAi,
  urgent,
  aiWarnMs,
  ultWindowRemainingMs,
  ultWindowTotalMs,
  healthTrailMs,
  bo3,
  wins,
  winsNeeded,
  heal,
}: FighterHudProps) {
  const ready = charge === RULES.chargeMax
  const theme = { '--fighter': CHARACTERS[characterId].color } as CSSProperties

  return <section className="fighter-hud" data-side={side} style={theme} aria-label={side + ' 战况'}>
    <div className="hud-meta">
      <FighterCard id={characterId} />
      {bo3 && (
        <span className="bo3-dots" aria-label={`${side} 胜场 ${wins}/${winsNeeded}`}>
          {Array.from({ length: winsNeeded }, (_, idx) => (
            <i key={idx} data-won={idx < wins} />
          ))}
        </span>
      )}
      <ArcadeBadge variant={shield ? 'cyan' : 'slate'} className="badge-shield">
        <ArcadeIcon name="shield" size="1.15em" /> 防御 {shield}/1
      </ArcadeBadge>
      <ArcadeBadge variant={side === 'P1' ? 'crimson' : 'cyan'} className="badge-bank">{bankName} · {multiplier(damageTenths)}</ArcadeBadge>
      <div className="hud-status">
        {heal && <ArcadeBadge key={heal.seq} variant="emerald" className="heal">{heal.text}</ArcadeBadge>}
        {combo >= 2 && <ArcadeBadge variant="gold" className="combo">COMBO ×{combo}</ArcadeBadge>}
        {stunned && <ArcadeBadge variant="crimson">硬直</ArcadeBadge>}
      </div>
    </div>
    <HealthBar side={side === 'P1' ? 'left' : 'right'} hp={hp} max={maxHp}
      trailMs={healthTrailMs} critical={critical} healSeq={heal?.restored ? heal.seq : undefined} />
    <div className="hud-energy" data-full={ready} data-urgent={urgent ? 'true' : undefined}>
      <EnergySegments charge={charge} />
      <span>
        {ready
          ? (isAi
            ? <><ArcadeIcon name="warning" size="1.15em" /> {aiWarnMs > 0 ? `AI 必杀 ${(aiWarnMs / 1000).toFixed(1)}s` : 'AI 必杀蓄满'}</>
            : (ultWindowTotalMs > 0
              ? <><ArcadeIcon name="bolt" size="1.15em" /> 必杀窗口 {(ultWindowRemainingMs / 1000).toFixed(1)}s</>
              : <><ArcadeIcon name="bolt" size="1.15em" /> 必杀就绪 [{CONTROLS[side].ultCap}]</>))
          : '充能 ' + charge + '/' + RULES.chargeMax}
      </span>
    </div>
  </section>
})

export function BattlePage({
  config,
  audio,
  voice,
  muted,
  onToggleMute,
  sound,
  setSound,
  perfMode = 'standard',
  onFinish,
  onExitLobby,
  onExitHome,
}: {
  config: BattleConfig
  audio: AudioEngine
  voice: boolean
  muted: boolean
  onToggleMute: () => void
  sound: SoundSettings
  setSound: (settings: SoundSettings) => void
  perfMode?: ResolvedPerfMode
  onFinish: (result: Outcome, restartReady: boolean, tuning?: Tuning) => void
  onExitLobby: () => void
  onExitHome: () => void
}) {
  const [runtime] = useState(() => new BattleRuntime(config))
  const state = useSyncExternalStore(runtime.subscribe, runtime.getSnapshot)
  const [stageReady, setStageReady] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const continueButton = useRef<HTMLButtonElement>(null)
  const [nextRound, setNextRound] = useState(config.roundMs ? config.roundMs / 1000 : 90)
  const [flashes, setFlashes] = useState<BySide<PanelFlash | null>>({ P1: null, P2: null })
  const [heals, setHeals] = useState<BySide<HealFeedback | null>>({ P1: null, P2: null })
  const [expiringOrbs, setExpiringOrbs] = useState<BySide<ExpiringOrb | null>>({ P1: null, P2: null })
  const [confirmExit, setConfirmExit] = useState<'lobby' | 'home' | null>(null)
  const deliveredResultRef = useRef<string | null>(null)
  const healTimersRef = useRef<Record<Side, ReturnType<typeof setTimeout> | null>>({ P1: null, P2: null })
  const expireTimersRef = useRef<Record<Side, ReturnType<typeof setTimeout> | null>>({ P1: null, P2: null })

  const p1CharacterId = state.config.fighters.P1.characterId
  const p2CharacterId = state.config.fighters.P2.characterId

  const handleStageReady = useCallback(() => {
    setStageReady(true)
  }, [])

  useEffect(() => {
    if (!stageReady) return
    void audio.preloadForBattle([p1CharacterId, p2CharacterId])
  }, [audio, stageReady, p1CharacterId, p2CharacterId])

  useEffect(() => runtime.connect(), [runtime])
  useEffect(() => {
    const clearHealTimers = () => {
      for (const side of SIDES) {
        const timer = healTimersRef.current[side]
        if (timer !== null) {
          clearTimeout(timer)
          healTimersRef.current[side] = null
        }
      }
    }
    const clearExpireTimers = (side?: Side) => {
      const targets = side ? [side] : SIDES
      for (const target of targets) {
        const timer = expireTimersRef.current[target]
        if (timer !== null) {
          clearTimeout(timer)
          expireTimersRef.current[target] = null
        }
      }
    }
    const stopFrames = runtime.subscribeFrame((now, snapshot) => audio.frame(now, snapshot))
    const stopEvents = runtime.subscribeEvents((events, snapshot) => {
      audio.events(events, snapshot)
      const flash = (side: Side, kind: PanelFlash['kind'], seq: number) =>
        setFlashes((previous) => ({ ...previous, [side]: { kind, seq } }))
      for (const event of events) {
        if (event.type === 'HIT') flash(event.target, 'hit', event.eventSeq)
        if (event.type === 'ANSWER' && event.combo >= 2) flash(event.side, 'combo', event.eventSeq)
        if (event.type === 'STUN_ENDED') flash(event.side, 'unlock', event.eventSeq)
        if (event.type === 'ULT_READY' || event.type === 'ULT_START') {
          const target = event.type === 'ULT_START' ? event.cast.side : event.side
          clearExpireTimers(target)
          setExpiringOrbs((previous) => (previous[target] ? { ...previous, [target]: null } : previous))
        }
        if (event.type === 'ULT_EXPIRED') {
          const target = event.side
          const seq = event.eventSeq
          const char = CHARACTERS[snapshot.config.fighters[target].characterId]
          clearExpireTimers(target)
          setExpiringOrbs((previous) => ({
            ...previous,
            [target]: { seq, skill: char.skill, color: char.color, accent: char.accent },
          }))
          expireTimersRef.current[target] = setTimeout(() => {
            setExpiringOrbs((previous) => (previous[target]?.seq === seq ? { ...previous, [target]: null } : previous))
            expireTimersRef.current[target] = null
          }, ORB_EXPIRE_MS)
        }
        if (event.type === 'HEAL') {
          const target = event.target
          const seq = event.eventSeq
          setHeals((previous) => ({
            ...previous,
            [target]: {
              seq,
              text: event.atCap ? '已满血' : '+' + event.restored + ' HP',
              restored: event.restored,
            },
          }))
          const existingTimer = healTimersRef.current[target]
          if (existingTimer !== null) clearTimeout(existingTimer)
          healTimersRef.current[target] = setTimeout(() => {
            setHeals((previous) => (previous[target]?.seq === seq ? { ...previous, [target]: null } : previous))
            healTimersRef.current[target] = null
          }, 1600)
        }
        if (event.type === 'PHASE' && (
          event.to === 'INTRO' ||
          event.to === 'ROUND_OVER' ||
          event.to === 'KO_SLOWMO' ||
          event.to === 'TIME_OVER' ||
          event.to === 'RESULT'
        )) {
          clearExpireTimers()
          setExpiringOrbs({ P1: null, P2: null })
        }
        if (event.type === 'PHASE' && event.to === 'INTRO') {
          clearHealTimers()
          setFlashes({ P1: null, P2: null })
          setHeals({ P1: null, P2: null })
          setConfirmExit(null)
        }
      }
    })
    return () => {
      clearHealTimers()
      clearExpireTimers()
      stopEvents()
      stopFrames()
      if (runtime.getState().phase.kind !== 'RESULT') {
        audio.stopBattleAudio()
      }
    }
  }, [audio, runtime])

  useEffect(() => {
    if (state.phase.kind === 'RESULT') {
      const key = `${state.config.matchId}:${state.presentationTick >= state.phase.restartReadyTick ? 'ready' : 'guard'}`
      if (deliveredResultRef.current !== key) {
        deliveredResultRef.current = key
        onFinish(state.phase.result, state.presentationTick >= state.phase.restartReadyTick, state.tuning)
      }
    } else {
      deliveredResultRef.current = null
    }
  }, [state, onFinish])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || event.isComposing || event.altKey || event.ctrlKey || event.metaKey ||
        event.shiftKey || event.defaultPrevented) return
      if (event.code === 'Escape') {
        const phase = runtime.getState().phase.kind
        if (phase !== 'FIGHTING' && phase !== 'PAUSED') return
        event.preventDefault()
        runtime.togglePause()
        setDrawer(false)
        setConfirmExit(null)
        return
      }
      const target = event.target instanceof HTMLElement ? event.target : null
      if (target?.closest('input,textarea,select,[contenteditable=true]')) return
      const currentState = runtime.getState()
      const activeSides: readonly Side[] = currentState.config.mode === 'PVE' ? ['P1'] : SIDES
      for (const side of activeSides) {
        const keys = CONTROLS[side]
        const choice = CHOICES.find((index) => keys.answers[index] === event.code)
        if (choice !== undefined) {
          const { current } = currentState.fighters[side].slot
          runtime.answer(side, current.token, choice)
          event.preventDefault()
          return
        }
        if (keys.ultimate.some((code) => code === event.code)) {
          runtime.ult(side)
          event.preventDefault()
          return
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [runtime])

  const speakP1 = useCallback((text: string) => audio.speak('P1', text), [audio])
  const speakP2 = useCallback((text: string) => audio.speak('P2', text), [audio])
  const triggerUltP1 = useCallback(() => runtime.ult('P1'), [runtime])
  const triggerUltP2 = useCallback(() => runtime.ult('P2'), [runtime])

  const { phase, tuning, match } = state
  const remaining = secondsLeft(state)
  const paused = phase.kind === 'PAUSED'
  const finished = phase.kind === 'RESULT' || phase.kind === 'TIME_OVER' || phase.kind === 'KO_SLOWMO'
  const roundOver = phase.kind === 'ROUND_OVER'
  const fighting = phase.kind === 'FIGHTING'
  const activePhase = phase.kind === 'PAUSED' ? phase.resume : phase
  const introCovered = activePhase.kind === 'INTRO' && activePhase.duration > 0
  const voiceEnabled = voice && sound.en && !muted
  const bo3 = match.format === 'BO3'
  const aiProgressPercent = state.config.mode === 'PVE' && state.ai !== null
    ? Math.round(aiThinkProgress(state) * 100)
    : 0
  const aiWarnMs = state.config.mode === 'PVE' && state.ai?.ult.kind === 'WARNING'
    ? state.ai.ult.remainingTicks * STEP_MS
    : 0

  const restart = useCallback(() => {
    const seconds = Math.max(5, Math.min(180, Math.round(nextRound || RULES.roundMs / 1000)))
    setNextRound(seconds)
    setDrawer(false)
    setConfirmExit(null)
    runtime.restart(makeSeed(), state.config.roundMs === null ? null : seconds * 1000)
  }, [nextRound, runtime, state.config.roundMs])

  const ruleBannerText = useMemo(() => (
    `${state.config.mode === 'PVE' ? '单机拟人 AI 对决' : '同步对决'} · 护盾格挡 −${RULES.shieldMitigation}% · 答错硬直 ${(Math.min(tuning.stunBaseMs, tuning.stunMaxMs) / 1000).toFixed(2).replace(/0$/, '').replace(/\.0$/, '')}s 并回复对方 ${state.config.mistakeHeal} HP`
  ), [state.config.mode, state.config.mistakeHeal, tuning.stunBaseMs, tuning.stunMaxMs])

  const introBeat = getIntroBeat(state)
  let stageMessage
  if (introBeat) {
    stageMessage = <StageBanner key={introBeat.id} kind={introBeat.kind} beatId={introBeat.id}>{introBeat.text}</StageBanner>
  } else if (phase.kind === 'ULT_CUTSCENE') {
    const info = CHARACTERS[phase.cast.characterId]
    stageMessage = <StageBanner key={`ult-${phase.cast.side}-${state.fightTick}`} kind="ult"><strong>{info.skill}</strong><small>{info.quote}</small></StageBanner>
  } else if (phase.kind === 'ROUND_OVER') {
    const title = phase.winner === 'DRAW'
      ? `ROUND ${phase.round} · DRAW`
      : `ROUND ${phase.round} · ${phase.winner} WIN!`
    stageMessage = <StageBanner key={`round-over-${phase.round}`} kind="ult">
      <strong>{title}</strong>
      <small>当前比分 {match.wins.P1} : {match.wins.P2} · 即将进入下一小局</small>
    </StageBanner>
  } else if (phase.kind === 'KO_SLOWMO' || phase.kind === 'TIME_OVER') {
    stageMessage = <StageBanner key={phase.kind} kind={phase.kind === 'KO_SLOWMO' ? 'ko' : 'time'}>
      {phase.kind === 'KO_SLOWMO' ? 'K.O.' : 'TIME OVER'}
    </StageBanner>
  }

  const p1Cfg = state.config.fighters.P1
  const p2Cfg = state.config.fighters.P2
  const p1 = state.fighters.P1
  const p2 = state.fighters.P2
  const p1Stunned = isStunned(p1, state.fightTick)
  const p2Stunned = isStunned(p2, state.fightTick)
  const p1StunRem = p1Stunned ? (p1.stunUntilTick! - state.fightTick) * STEP_MS : 0
  const p2StunRem = p2Stunned ? (p2.stunUntilTick! - state.fightTick) * STEP_MS : 0
  const p2IsAi = state.config.mode === 'PVE' && state.ai !== null
  const aiMoodText = p2IsAi ? (fighting ? aiMoodLabel(state) : 'AI 待命') : ''
  const p1Urgent = isUltUrgent(state, 'P1')
  const p2Urgent = !p2IsAi && isUltUrgent(state, 'P2')

  return <main className="battle" data-phase={phase.kind}>
    <header className="battle-hud">
      <FighterHud
        side="P1"
        characterId={p1Cfg.characterId}
        bankName={p1Cfg.bank.name}
        damageTenths={p1Cfg.damageTenths}
        hp={p1.hp}
        maxHp={state.config.maxHp}
        shield={p1.shield}
        combo={p1.combo}
        charge={p1.charge}
        stunned={p1Stunned}
        critical={p1.hp / state.config.maxHp <= tuning.urgentHpRatio}
        isAi={false}
        urgent={p1Urgent}
        aiWarnMs={0}
        ultWindowRemainingMs={p1.ultWindowRemainingMs}
        ultWindowTotalMs={p1.ultWindowTotalMs}
        healthTrailMs={tuning.healthTrailMs}
        bo3={bo3}
        wins={match.wins.P1}
        winsNeeded={match.winsNeeded}
        heal={heals.P1}
      />
      <div className="timer-hub">
        <div className="utility">
          <button type="button" className="utility-pause-btn" disabled={phase.kind !== 'FIGHTING' && !paused}
            onClick={() => { setDrawer(false); setConfirmExit(null); runtime.togglePause() }} title="Esc 暂停">Ⅱ 暂停</button>
          <button type="button" onClick={onToggleMute} aria-pressed={muted} aria-label={muted ? '解除静音' : '静音'}>
            <ArcadeIcon name={muted ? 'volume-off' : 'volume-on'} size="1.15em" />
            <span>{muted ? '静音' : '音效'}</span>
          </button>
          <button type="button" className="utility-tuning-btn" onClick={() => setDrawer(!drawer)} disabled={finished || roundOver} aria-expanded={drawer}
            aria-controls={drawer ? 'tuning-drawer' : undefined}>调参</button>
        </div>
        <div className="timer" data-critical={remaining !== null && remaining <= tuning.tickSeconds}>
          <b>{bo3 ? `R${match.round}/3` : 'VS'}</b>
          <strong aria-label="剩余秒数">{remaining ?? '∞'}</strong>
          <span>SEC<small>/ {state.config.roundMs === null ? '∞' : state.config.roundMs / 1000}s</small></span>
        </div>
      </div>
      <FighterHud
        side="P2"
        characterId={p2Cfg.characterId}
        bankName={p2Cfg.bank.name}
        damageTenths={p2Cfg.damageTenths}
        hp={p2.hp}
        maxHp={state.config.maxHp}
        shield={p2.shield}
        combo={p2.combo}
        charge={p2.charge}
        stunned={p2Stunned}
        critical={p2.hp / state.config.maxHp <= tuning.urgentHpRatio}
        isAi={p2IsAi}
        urgent={p2Urgent}
        aiWarnMs={aiWarnMs}
        ultWindowRemainingMs={p2.ultWindowRemainingMs}
        ultWindowTotalMs={p2.ultWindowTotalMs}
        healthTrailMs={tuning.healthTrailMs}
        bo3={bo3}
        wins={match.wins.P2}
        winsNeeded={match.winsNeeded}
        heal={heals.P2}
      />
    </header>

    <section className="battle-stage" aria-label="赤红街区战斗舞台">
      <div className="stage-slash" aria-hidden="true" />
      <div className="stage-wordmark" aria-hidden="true">QUIZ CLASH</div>
      <span className="district">CRIMSON DISTRICT{bo3 ? ` · BO3 (${match.wins.P1}:${match.wins.P2})` : ''}</span>
      <span className="equalizer" data-quiet={muted || paused || !sound.bgm} aria-hidden="true">{[10, 22, 15, 24, 12, 18].map((height, i) =>
        <i key={i} style={{ '--bar': height + 'px', '--offset': i * -84 + 'ms' } as CSSProperties} />)}</span>
      <BattleStage runtime={runtime} p1Id={p1Cfg.characterId} p2Id={p2Cfg.characterId} perfMode={perfMode} onStageReady={handleStageReady} />
      <div className="ult-orb-layer" aria-live="off">
        {SIDES.map((side) => {
          const fighter = state.fighters[side]
          const isAi = state.config.mode === 'PVE' && side === 'P2'
          const char = CHARACTERS[state.config.fighters[side].characterId]
          const orbPhaseVisible = phase.kind === 'FIGHTING' || phase.kind === 'ULT_CUTSCENE' ||
            (phase.kind === 'PAUSED' && phase.resume.kind === 'FIGHTING')
          const activeFull = orbPhaseVisible && fighter.charge === RULES.chargeMax
          const expiring = expiringOrbs[side]
          if (!activeFull && !expiring) return null

          let visualState: UltOrbVisualState
          let orbRemainingMs = fighter.ultWindowRemainingMs
          let orbTotalMs = fighter.ultWindowTotalMs
          if (!activeFull && expiring) {
            visualState = 'expiring'
            orbRemainingMs = 0
            orbTotalMs = Math.max(1, state.tuning.ultWindowMs)
          } else if (isAi) {
            visualState = 'ai-warning'
            const aiUlt = state.ai?.ult
            if (aiUlt?.kind === 'WARNING') {
              orbRemainingMs = aiUlt.remainingTicks * STEP_MS
              orbTotalMs = aiUlt.totalTicks * STEP_MS
            } else {
              orbRemainingMs = 0
              orbTotalMs = 0
            }
          } else if (isUltUrgent(state, side)) {
            visualState = 'urgent'
          } else {
            visualState = 'ready'
          }

          const stunned = side === 'P1' ? p1Stunned : p2Stunned
          const frozen = phase.kind !== 'FIGHTING'
          const disabled = isAi || visualState === 'expiring' || frozen
          const key = visualState === 'expiring' && expiring ? `exp-${side}-${expiring.seq}` : `orb-${side}`

          return (
            <UltBurstOrb
              key={key}
              side={side}
              visualState={visualState}
              hotkey={CONTROLS[side].ultCap}
              skill={visualState === 'expiring' && expiring ? expiring.skill : char.skill}
              characterColor={visualState === 'expiring' && expiring ? expiring.color : char.color}
              characterAccent={visualState === 'expiring' && expiring ? expiring.accent : char.accent}
              remainingMs={orbRemainingMs}
              totalMs={orbTotalMs}
              frozen={frozen}
              stunned={stunned}
              disabled={disabled}
              onTrigger={side === 'P1' ? triggerUltP1 : triggerUltP2}
            />
          )
        })}
      </div>
      {stageMessage}
      {introBeat && !introBeat.isFight &&
        <div className="intro-lines">{SIDES.map((side) => <span key={side}>{CHARACTERS[state.config.fighters[side].characterId].intro}</span>)}</div>}
      <StageBanner>{ruleBannerText}</StageBanner>
    </section>

    <div className="quiz-section" inert={paused || finished || roundOver} aria-hidden={paused || finished ? true : undefined}>
      <QuizPanel
        side="P1"
        characterId={p1Cfg.characterId}
        bankName={p1Cfg.bank.name}
        bankQuestionCount={p1Cfg.bank.questions.length}
        damageTenths={p1Cfg.damageTenths}
        slot={p1.slot}
        drawSeq={p1.deck.drawSeq}
        charge={p1.charge}
        stunDuration={p1.stunDuration}
        ultWindowRemainingMs={p1.ultWindowRemainingMs}
        ultWindowTotalMs={p1.ultWindowTotalMs}
        fighting={fighting}
        introCovered={introCovered}
        locked={p1Stunned}
        stunRemainingMs={p1StunRem}
        isAi={false}
        aiDifficulty={null}
        aiWarning={false}
        aiWarnRemainingMs={0}
        aiProgressPercent={0}
        aiMoodText=""
        ultUrgent={p1Urgent}
        runtime={runtime}
        voice={voiceEnabled}
        speak={speakP1}
        flash={flashes.P1}
      />
      <div className="center-divider" aria-hidden="true"><span /></div>
      <QuizPanel
        side="P2"
        characterId={p2Cfg.characterId}
        bankName={p2Cfg.bank.name}
        bankQuestionCount={p2Cfg.bank.questions.length}
        damageTenths={p2Cfg.damageTenths}
        slot={p2.slot}
        drawSeq={p2.deck.drawSeq}
        charge={p2.charge}
        stunDuration={p2.stunDuration}
        ultWindowRemainingMs={p2.ultWindowRemainingMs}
        ultWindowTotalMs={p2.ultWindowTotalMs}
        fighting={fighting}
        introCovered={introCovered}
        locked={p2Stunned}
        stunRemainingMs={p2StunRem}
        isAi={p2IsAi}
        aiDifficulty={p2IsAi && state.ai ? state.ai.difficulty : null}
        aiWarning={p2IsAi && state.ai?.ult.kind === 'WARNING'}
        aiWarnRemainingMs={aiWarnMs}
        aiProgressPercent={aiProgressPercent}
        aiMoodText={aiMoodText}
        ultUrgent={p2Urgent}
        runtime={runtime}
        voice={voiceEnabled}
        speak={speakP2}
        flash={flashes.P2}
      />
    </div>

    {drawer && !paused && !finished && !roundOver && <TuningDrawer state={state} runtime={runtime} round={nextRound} setRound={setNextRound}
      restart={restart} sound={sound} setSound={setSound} close={() => setDrawer(false)} />}

    {paused && <ArcadeModal
      title={<span className="pause-title">Ⅱ PAUSED · 暂停</span>}
      initialFocus={continueButton}
      onRequestClose={() => { setConfirmExit(null); runtime.resume() }}
      actions={confirmExit ? (
        <div className="pause-actions-grid pause-confirm-actions">
          <button type="button" className="secondary-button" onClick={() => setConfirmExit(null)}>取消</button>
          <button
            type="button"
            className="primary-button"
            onClick={() => {
              audio.stopBattleAudio()
              if (confirmExit === 'lobby') onExitLobby()
              else onExitHome()
            }}
          >确认离开对局</button>
        </div>
      ) : (
        <div className="pause-actions-grid">
          <button type="button" className="primary-button" onClick={() => runtime.resume()} ref={continueButton}>继续战斗</button>
          <button type="button" className="secondary-button" onClick={restart}>重新开局</button>
          <button type="button" className="secondary-button" onClick={() => setConfirmExit('lobby')}>返回备战大厅</button>
          <button type="button" className="secondary-button" onClick={() => setConfirmExit('home')}>返回首页</button>
        </div>
      )}
    >
      {confirmExit ? (
        <p className="pause-confirm-warning">
          确认放弃当前对局并返回{confirmExit === 'lobby' ? '备战大厅' : '首页'}吗？当前进度与错题不会被保存。
        </p>
      ) : (
        <p>{phase.cause === 'renderer' ? '舞台已暂停，可继续当前对局。' :
          phase.cause === 'hidden' || phase.cause === 'clock-gap' ? '对局已冻结，继续后恢复原计时。' : '双方题面已隐藏，倒计时与 AI 已冻结。'}</p>
      )}
    </ArcadeModal>}
  </main>
}
