// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { MAX_FRAME_GAP_MS, STEP_MS } from '../config/tuning'
import type { Tuning } from '../config/tuning'
import { createBattle, getIntroBeat, isStunned, isUltUrgent, reduceBattle, secondsLeft } from './battleEngine'
import { SIDES } from './battleTypes'
import type {
  BattleAction, BattleConfig, BattleEvent, BattleIntent, BattleState, BattleUpdate, CharacterId, Choice, PauseCause, Side,
} from './battleTypes'

type EventListener = (events: readonly BattleEvent[], state: BattleState) => void
type FrameListener = (time: number, state: BattleState) => void
type PendingIntent = { type: 'ANSWER'; token: string; choice: Choice } | { type: 'ULT' }

export class BattleRuntime {
  private state: BattleState
  private view: BattleState
  private lastTime: number
  private carry = 0
  private seq = 0
  private matchNumber = 0
  private pending: BattleIntent[] = []
  private listeners = new Set<() => void>()
  private eventListeners = new Set<EventListener>()
  private frameListeners = new Set<FrameListener>()
  private connected = false
  private hidden = false
  private skipNextGap = false
  private readonly initialMatchId: string

  constructor(config: BattleConfig, private readonly now: () => number = () => performance.now(), overrides?: Partial<Tuning>) {
    this.state = createBattle(config, overrides).state
    this.view = this.state
    this.lastTime = now()
    this.initialMatchId = config.matchId
  }

  getState = () => this.state
  getSnapshot = () => this.view

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  subscribeEvents(listener: EventListener) {
    this.eventListeners.add(listener)
    return () => { this.eventListeners.delete(listener) }
  }

  subscribeFrame(listener: FrameListener) {
    this.frameListeners.add(listener)
    return () => { this.frameListeners.delete(listener) }
  }

  connect() {
    if (this.connected) return () => {}
    this.connected = true
    let running = true
    this.lastTime = this.now()
    const visibility = () => {
      this.hidden = document.hidden
      if (this.hidden) this.pause('hidden')
      else this.lastTime = this.now()
    }
    visibility()
    document.addEventListener('visibilitychange', visibility)
    const frame = (now: number) => {
      if (!running) return
      this.advance(now)
      for (const draw of this.frameListeners) draw(now, this.state)
      if (running) handle = requestAnimationFrame(frame)
    }
    let handle = requestAnimationFrame(frame)
    return () => {
      if (!running) return
      running = false
      this.connected = false
      cancelAnimationFrame(handle)
      document.removeEventListener('visibilitychange', visibility)
      this.resetClock()
    }
  }

  advance(time = this.now()) {
    const delta = Math.max(0, time - this.lastTime)
    this.lastTime = Math.max(time, this.lastTime)
    const { phase, presentationTick } = this.state
    if (this.hidden || phase.kind === 'PAUSED' || (phase.kind === 'RESULT' && presentationTick >= phase.restartReadyTick)) return
    if (delta > MAX_FRAME_GAP_MS) {
      if (this.skipNextGap && phase.kind === 'INTRO') {
        this.skipNextGap = false
        return
      }
      if (phase.kind !== 'KO_SLOWMO' && phase.kind !== 'TIME_OVER' && phase.kind !== 'ROUND_OVER' && phase.kind !== 'RESULT') {
        this.pause('clock-gap')
      }
      return
    }
    this.skipNextGap = false
    this.carry += delta
    while (this.carry >= STEP_MS) {
      this.carry -= STEP_MS
      const intents = this.pending
      this.pending = []
      this.dispatch({ type: 'STEP', intents })
    }
  }

  private commit(update: BattleUpdate, force = false) {
    const previous = this.state
    this.state = update.state
    if (previous.inputEpoch !== this.state.inputEpoch) this.pending = []
    if (update.events.length) for (const listener of this.eventListeners) listener(update.events, this.state)
    const { phase, presentationTick } = this.state
    const aiThinking = phase.kind === 'FIGHTING' && this.state.ai !== null &&
      (this.state.ai.think.kind === 'THINKING' || this.state.ai.ult.kind === 'WARNING')
    const ultCountdown = phase.kind === 'FIGHTING' &&
      (this.state.fighters.P1.ultWindowRemainingMs > 0 || this.state.fighters.P2.ultWindowRemainingMs > 0)
    const timedUi = presentationTick !== this.view.presentationTick &&
      (phase.kind === 'INTRO' || phase.kind === 'ROUND_OVER' || phase.kind === 'RESULT' || aiThinking || ultCountdown ||
        this.state.fighters.P1.stunUntilTick !== null ||
        this.state.fighters.P2.stunUntilTick !== null) && presentationTick % 5 === 0
    const resultUnlocked = phase.kind === 'RESULT' && presentationTick === phase.restartReadyTick
    const introBeatChanged = getIntroBeat(this.state)?.id !== getIntroBeat(this.view)?.id
    const ultUrgentChanged = SIDES.some((side) => isUltUrgent(this.state, side) !== isUltUrgent(this.view, side))
    if (force || update.events.length || timedUi || introBeatChanged || ultUrgentChanged || resultUnlocked || secondsLeft(this.state) !== secondsLeft(this.view)) {
      this.view = this.state
      for (const listener of this.listeners) listener()
    }
  }

  private dispatch(action: BattleAction) {
    this.commit(reduceBattle(this.state, action), action.type !== 'STEP')
  }

  private enqueue(side: Side, intent: PendingIntent) {
    this.advance()
    if (this.hidden || this.state.phase.kind !== 'FIGHTING') return
    if (this.state.config.mode === 'PVE' && side === 'P2') return
    // An answer press captured while stunned must not be carried into the unlock step;
    // human ULT remains triggerable during stun so an active 5s ult window is never wasted.
    if (intent.type === 'ANSWER' && isStunned(this.state.fighters[side], this.state.fightTick)) return
    this.pending.push({
      ...intent,
      side,
      source: 'human',
      seq: this.seq++,
      matchId: this.state.config.matchId,
      inputEpoch: this.state.inputEpoch,
    })
  }

  answer(side: Side, token: string, choice: Choice) {
    this.enqueue(side, { type: 'ANSWER', token, choice })
  }

  ult(side: Side) {
    this.enqueue(side, { type: 'ULT' })
  }

  pause(cause: PauseCause = 'manual') {
    if (cause === 'manual') {
      if (this.state.phase.kind !== 'FIGHTING') return
      this.advance()
    }
    const previousPhase = this.state.phase
    this.dispatch({ type: 'PAUSE', cause })
    if (this.state.phase !== previousPhase) this.resetClock()
  }

  resume() {
    if (this.hidden) return
    this.dispatch({ type: 'RESUME' })
    this.resetClock()
  }

  notifyStageReady() {
    this.lastTime = this.now()
    this.carry = 0
    this.skipNextGap = true
    if (
      !this.hidden &&
      this.state.phase.kind === 'PAUSED' &&
      this.state.phase.cause === 'clock-gap' &&
      this.state.phase.resume.kind === 'INTRO'
    ) {
      this.resume()
    }
  }

  togglePause() {
    if (this.state.phase.kind === 'PAUSED') this.resume()
    else this.pause()
  }

  setDamage(side: Side, tenths: number) {
    this.advance()
    this.dispatch({ type: 'DAMAGE', side, tenths })
  }

  setCharacter(side: Side, id: CharacterId) {
    this.advance()
    this.dispatch({ type: 'CHARACTER', side, id })
  }

  setTuning(changes: Partial<Tuning>) {
    this.advance()
    this.dispatch({ type: 'TUNING', changes })
  }

  restart(seed: number, roundMs = this.state.config.roundMs) {
    const phase = this.state.phase
    if (phase.kind === 'KO_SLOWMO' || phase.kind === 'TIME_OVER' || phase.kind === 'ROUND_OVER' ||
      (phase.kind === 'RESULT' && this.state.presentationTick < phase.restartReadyTick)) return
    const { config, tuning } = this.state
    this.resetClock()
    this.seq = 0
    this.matchNumber++
    this.commit(createBattle({ ...config, seed, roundMs, matchId: this.initialMatchId + '-restart-' + this.matchNumber }, tuning), true)
    if (this.hidden) this.pause('hidden')
  }

  private resetClock() {
    this.lastTime = this.now()
    this.carry = 0
    this.pending = []
  }
}
