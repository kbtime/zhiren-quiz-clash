// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { inlineAudio } from 'virtual:audio-assets'
import { STAGE, STEP_MS } from '../config/tuning'
import { getIntroBeat, secondsLeft } from './battleIntro'
import type { IntroVoiceClip } from './battleIntro'
import type { BattleEvent, BattleMode, BattleState, CharacterId, Question, Side } from './battleTypes'

export type AnnouncerClip =
  | IntroVoiceClip
  | 'triple'
  | 'shield_break'
  | 'ult_ready'
  | 'ko'
  | 'time_over'
  | 'draw'
  | 'you_win'
  | 'defeat'

export type SfxClip =
  | 'sfx/hit_light'
  | 'sfx/hit_heavy'
  | 'sfx/shield_break'
  | 'sfx/wrong'
  | 'sfx/ult_charge'
  | 'sfx/ult_blast'
  | 'sfx/ult_expire'
  | 'sfx/ko_impact'

export type UltClip = `ult/${CharacterId}`

export type AudioClipId = 'bgm_battle' | 'bgm_lobby' | `announcer/${AnnouncerClip}` | UltClip | SfxClip

export const AUDIO_CLIP_IDS: readonly AudioClipId[] = [
  'bgm_battle',
  'bgm_lobby',
  'announcer/round1',
  'announcer/round2',
  'announcer/final_round',
  'announcer/ready',
  'announcer/count3',
  'announcer/count2',
  'announcer/count1',
  'announcer/fight',
  'announcer/triple',
  'announcer/shield_break',
  'announcer/ult_ready',
  'announcer/ko',
  'announcer/time_over',
  'announcer/draw',
  'announcer/you_win',
  'announcer/defeat',
  'ult/astra',
  'ult/gale',
  'ult/ignis',
  'ult/aegis',
  'ult/zero-x',
  'ult/spark',
  'sfx/hit_light',
  'sfx/hit_heavy',
  'sfx/shield_break',
  'sfx/wrong',
  'sfx/ult_charge',
  'sfx/ult_blast',
  'sfx/ult_expire',
  'sfx/ko_impact',
] as const

/**
 * Decodes an audio buffer across both the modern promise form and the legacy
 * callback form still shipped by older Safari / iOS WebViews:
 *
 *   decodeAudioData(buffer)                        // modern promise
 *   decodeAudioData(buffer, resolve, reject)       // legacy callback
 *
 * Older engines return `undefined` from the callback form, so we bridge both
 * shapes behind a single promise and make sure it settles exactly once.
 */
export function decodeAudioBuffer(ctx: BaseAudioContext, arrayBuffer: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise<AudioBuffer>((resolve, reject) => {
    let settled = false
    const settleOk = (buffer: AudioBuffer) => {
      if (settled) return
      settled = true
      resolve(buffer)
    }
    const settleErr = (error: unknown) => {
      if (settled) return
      settled = true
      reject(error instanceof Error ? error : new Error('AUDIO_DECODE_FAILED'))
    }
    if (typeof ctx.decodeAudioData !== 'function') {
      settleErr(new Error('AUDIO_DECODE_UNSUPPORTED'))
      return
    }
    let maybePromise: Promise<AudioBuffer> | undefined
    try {
      // Passing callbacks works on every engine; modern engines also return a promise.
      const decode = ctx.decodeAudioData as (
        data: ArrayBuffer,
        successCallback?: (decoded: AudioBuffer) => void,
        errorCallback?: (error: DOMException) => void,
      ) => Promise<AudioBuffer> | undefined
      maybePromise = decode.call(ctx, arrayBuffer, settleOk, settleErr)
    } catch (err) {
      settleErr(err)
      return
    }
    if (maybePromise && typeof maybePromise.then === 'function') {
      maybePromise.then(settleOk, settleErr)
    }
  })
}

export type AudioPreferences = {
  muted: boolean
  bgm: boolean
  sfx: boolean
  voice: boolean
  en: boolean
  autoRead: boolean
}

export interface AudioEngineOptions {
  readonly inlineAssets?: Readonly<Record<string, string>> | null
  readonly resultDelayMs?: number
  readonly fetchTimeoutMs?: number
}

type Bus = 'bgm' | 'sfx' | 'voice'
type VoiceNode = { stop: () => void; bus: Bus }
type ActiveClip = { stop: () => void; priority: number; clip: AudioClipId; endsAt: number }

const melody = [60, 63, 67, 70, 67, 63, 58, 63, 60, 63, 67, 72, 70, 67, 65, 58]
const bass = [36, 36, 39, 34]
const voicesMax = 16
const lookaheadSeconds = 0.09
const bgmBaseGain = 0.48
const lobbyBgmGain = 0.38
const lobbyFadeInSeconds = 0.15
const duckGain = 0.17
const finishDuckGain = 0.15
const bgmUrgentRate = 1.08
const defaultResultDelayMs = 350
const defaultFetchTimeoutMs = 8000

const CORE_BATTLE_CLIPS: readonly AudioClipId[] = AUDIO_CLIP_IDS.filter(
  (id) => id.startsWith('announcer/') || id.startsWith('sfx/'),
)

export function battleClipListFor(fighters: readonly [CharacterId, CharacterId]): readonly AudioClipId[] {
  const ultClips: AudioClipId[] = []
  const seen = new Set<CharacterId>()
  for (const id of fighters) {
    if (!seen.has(id)) {
      seen.add(id)
      ultClips.push(`ult/${id}`)
    }
  }
  return [...CORE_BATTLE_CLIPS, ...ultClips, 'bgm_battle']
}

const ANNOUNCER_PRIORITY: Readonly<Record<AnnouncerClip, number>> = {
  ko: 3,
  time_over: 3,
  fight: 3,
  you_win: 3,
  defeat: 3,
  draw: 3,
  round1: 2,
  round2: 2,
  final_round: 2,
  ready: 2,
  count3: 2,
  count2: 2,
  count1: 2,
  ult_ready: 2,
  shield_break: 1,
  triple: 1,
}

function frequency(note: number) {
  return 440 * 2 ** ((note - 69) / 12)
}

type AudioPhase = BattleState['phase']['kind'] | 'IDLE'

function isDuckedFinishPhase(phase: AudioPhase) {
  return phase === 'KO_SLOWMO' || phase === 'TIME_OVER' || phase === 'ROUND_OVER' || phase === 'RESULT'
}

export function resolveResultAnnouncerClip(mode: BattleMode | undefined, winner: Side | 'DRAW'): AnnouncerClip {
  if (winner === 'DRAW') return 'draw'
  if (mode === 'PVE' && winner === 'P2') return 'defeat'
  return 'you_win'
}

export function speechText(question: Question) {
  return question.speechText || (/^[a-z][a-z '\u2019-]*$/i.test(question.stem) ? question.stem : '')
}

export function base64DataUriToArrayBuffer(dataUri: string): ArrayBuffer {
  const comma = dataUri.indexOf(',')
  const base64 = comma >= 0 ? dataUri.slice(comma + 1) : dataUri
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes.buffer
}

export class AudioEngine {
  private context: AudioContext | null = null
  private master: GainNode | null = null
  private bgm: GainNode | null = null
  private sfx: GainNode | null = null
  private voice: GainNode | null = null
  private limiter: DynamicsCompressorNode | null = null
  private voices = new Set<VoiceNode>()
  private ultPulseVoices = new Set<VoiceNode>()
  private buffers = new Map<AudioClipId, AudioBuffer>()
  private clipPromises = new Map<AudioClipId, Promise<void>>()
  private battleFighters: readonly [CharacterId, CharacterId] | null = null
  private preloadInFlight: Promise<void> | null = null
  private lobby: GainNode | null = null
  private lobbySource: AudioBufferSourceNode | null = null
  private lobbyBgmActive = false
  private lobbyDecodeTask: Promise<void> | null = null
  private bgmSource: AudioBufferSourceNode | null = null
  private bgmStartedAt = 0
  private bgmPausedOffset = 0
  private bgmRate = 1
  private announcerActive: ActiveClip | null = null
  private ultActive: ActiveClip | null = null
  private resultVoiceTimer: ReturnType<typeof setTimeout> | null = null
  private playedIntroBeats = new Set<string>()
  private introBgmReady = false
  private nextBeat = 0
  private beat = 0
  private duckUntil = 0
  private matchId = ''
  private phase: AudioPhase = 'IDLE'
  private preferences: AudioPreferences = { muted: false, bgm: true, sfx: true, voice: true, en: true, autoRead: false }
  private englishVoice: SpeechSynthesisVoice | null = null
  private speaking: { utterance: SpeechSynthesisUtterance; side: Side } | null = null
  private autoQueue: { side: Side; text: string }[] = []
  private readonly inlineAssets: Readonly<Record<string, string>> | null
  private readonly resultDelayMs: number
  private readonly fetchTimeoutMs: number

  constructor(options: AudioEngineOptions = {}) {
    this.inlineAssets = options.inlineAssets !== undefined ? options.inlineAssets : inlineAudio
    this.resultDelayMs = options.resultDelayMs ?? defaultResultDelayMs
    this.fetchTimeoutMs = options.fetchTimeoutMs ?? defaultFetchTimeoutMs
  }

  connect(voiceChanged: (available: boolean) => void) {
    const unlock = (event: Event) => {
      if (event.isTrusted && !(event instanceof KeyboardEvent && event.repeat)) this.unlock()
    }
    const gestures = ['pointerdown', 'keydown', 'pointerup', 'touchend'] as const
    for (const type of gestures) window.addEventListener(type, unlock, { capture: true, passive: true })
    const refreshVoices = () => {
      const voices = window.speechSynthesis?.getVoices() ?? []
      this.englishVoice = voices.find((voice) => voice.localService && /^en(?:-|_|$)/i.test(voice.lang)) ?? null
      voiceChanged(this.englishVoice !== null)
    }
    refreshVoices()
    window.speechSynthesis?.addEventListener('voiceschanged', refreshVoices)
    // Pause the lobby loop while the tab is hidden; resume it when the player returns.
    const onVisibilityChange = () => {
      if (!this.lobbyBgmActive) return
      if (document.hidden) this.stopLobbyBgmSource()
      else this.ensureLobbyBgm()
    }
    const watchVisibility = typeof document !== 'undefined' && typeof document.addEventListener === 'function'
    if (watchVisibility) document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      for (const type of gestures) window.removeEventListener(type, unlock, true)
      window.speechSynthesis?.removeEventListener('voiceschanged', refreshVoices)
      if (watchVisibility) document.removeEventListener('visibilitychange', onVisibilityChange)
      this.dispose()
    }
  }

  isClipLoaded(id: AudioClipId): boolean {
    return this.buffers.has(id)
  }

  getLoadedClipCount(): number {
    return this.buffers.size
  }

  private loadSingleClip(ctx: AudioContext, id: AudioClipId): Promise<void> {
    if (this.buffers.has(id)) return Promise.resolve()
    const inFlight = this.clipPromises.get(id)
    if (inFlight) return inFlight

    const baseUrl = (import.meta.env?.BASE_URL ?? './') + 'assets/audio/'
    let task: Promise<void> | null = null
    task = (async () => {
      let timer: ReturnType<typeof setTimeout> | null = null
      try {
        let raw: ArrayBuffer | null = null
        const embedded = this.inlineAssets?.[id]
        if (embedded) {
          raw = base64DataUriToArrayBuffer(embedded)
        } else if (typeof fetch === 'function') {
          const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
          const fetchPromise = fetch(baseUrl + id + '.mp3', controller ? { signal: controller.signal } : undefined)
          const timeoutPromise = new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              controller?.abort()
              reject(new Error('AUDIO_FETCH_TIMEOUT'))
            }, this.fetchTimeoutMs)
          })
          const response = await Promise.race([fetchPromise, timeoutPromise])
          if (!response.ok) return
          raw = await response.arrayBuffer()
        }
        if (!raw || this.context !== ctx) return
        const decoded = await decodeAudioBuffer(ctx, raw.slice(0))
        if (this.context !== ctx || !decoded) return
        this.buffers.set(id, decoded)
      } catch {
        // Gracefully fall back to synthesized tones; missing clips remain retryable on future gestures.
      } finally {
        if (timer !== null) clearTimeout(timer)
        if (this.clipPromises.get(id) === task) this.clipPromises.delete(id)
      }
    })()

    this.clipPromises.set(id, task)
    return task
  }

  private async loadClipBatch(ctx: AudioContext, ids: readonly AudioClipId[]): Promise<void> {
    const pending = ids.filter((id) => !this.buffers.has(id))
    const batchSize = 6
    for (let i = 0; i < pending.length; i += batchSize) {
      if (this.context !== ctx) return
      await Promise.all(pending.slice(i, i + batchSize).map((id) => this.loadSingleClip(ctx, id)))
    }
  }

  preload(): Promise<void> {
    if (!this.context || typeof this.context.decodeAudioData !== 'function') return Promise.resolve()
    if (this.buffers.size >= AUDIO_CLIP_IDS.length) return Promise.resolve()
    if (this.preloadInFlight) return this.preloadInFlight
    const ctx = this.context
    const task = this.loadClipBatch(ctx, AUDIO_CLIP_IDS).finally(() => {
      if (this.preloadInFlight === task) this.preloadInFlight = null
    })
    this.preloadInFlight = task
    return task
  }

  preloadForBattle(fighters: readonly [CharacterId, CharacterId]): Promise<void> {
    this.battleFighters = fighters
    if (!this.context || typeof this.context.decodeAudioData !== 'function') return Promise.resolve()
    const ctx = this.context
    const priorityClips = battleClipListFor(fighters).filter((id) => id !== 'bgm_battle')
    return (async () => {
      await this.loadClipBatch(ctx, priorityClips)
      if (this.context !== ctx) return
      await this.loadSingleClip(ctx, 'bgm_battle')
    })()
  }

  private unlock() {
    const firstGesture = this.context === null
    try {
      if (!this.context) {
        const WebAudio = window.AudioContext ??
          (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        if (!WebAudio) return
        const context = new WebAudio()
        this.context = context
        this.master = context.createGain()
        this.bgm = context.createGain()
        this.sfx = context.createGain()
        this.voice = context.createGain()
        this.lobby = context.createGain()
        this.bgm.connect(this.master)
        this.sfx.connect(this.master)
        this.voice.connect(this.master)
        this.lobby.connect(this.master)
        this.lobby.gain.value = 0
        if (typeof context.createDynamicsCompressor === 'function') {
          this.limiter = context.createDynamicsCompressor()
          if (this.limiter && 'threshold' in this.limiter && this.limiter.threshold) {
            this.limiter.threshold.value = -6
            this.limiter.knee.value = 12
            this.limiter.ratio.value = 6
            this.limiter.attack.value = 0.003
            this.limiter.release.value = 0.15
          }
          this.master.connect(this.limiter)
          this.limiter.connect(context.destination)
        } else {
          this.limiter = null
          this.master.connect(context.destination)
        }
        this.master.gain.value = this.preferences.muted ? 0 : 0.63
        this.bgm.gain.value = this.shouldPlayBgmNow() ? bgmBaseGain : 0
        this.sfx.gain.value = this.preferences.sfx ? 0.85 : 0
        this.voice.gain.value = this.preferences.voice ? 0.95 : 0
      }
      if (firstGesture || this.context.state !== 'running') {
        const ctx = this.context
        void ctx.resume().then(() => {
          if (this.context === ctx && this.lobbyBgmActive) this.ensureLobbyBgm()
        }).catch(() => {})
      }
      // A gesture can arrive while the player is already waiting in the lobby: honour the pending request.
      if (this.lobbyBgmActive) this.ensureLobbyBgm()
      // Home gestures only unlock AudioContext (0 bulk MP3 decoding).
      // Only decode active battle clips once a battle matchup has been registered.
      if (this.battleFighters) {
        void this.preloadForBattle(this.battleFighters)
      }
    } catch {
      // Roll back partially constructed context so future gestures can cleanly retry.
      if (firstGesture && this.context) {
        try { this.bgm?.disconnect() } catch { /* ignore */ }
        try { this.sfx?.disconnect() } catch { /* ignore */ }
        try { this.voice?.disconnect() } catch { /* ignore */ }
        try { this.lobby?.disconnect() } catch { /* ignore */ }
        try { this.master?.disconnect() } catch { /* ignore */ }
        try { this.limiter?.disconnect() } catch { /* ignore */ }
        try { void this.context.close?.().catch(() => {}) } catch { /* ignore */ }
        this.context = this.master = this.bgm = this.sfx = this.voice = this.lobby = this.limiter = null
      }
    }
  }

  private hasBgmSample() {
    return this.buffers.has('bgm_battle') && typeof this.context?.createBufferSource === 'function'
  }

  private shouldPlayBgmNow(): boolean {
    if (this.preferences.muted || !this.preferences.bgm) return false
    if (this.phase === 'FIGHTING' || this.phase === 'ULT_CUTSCENE') return true
    if (this.phase === 'INTRO') return this.introBgmReady
    if (isDuckedFinishPhase(this.phase)) return this.hasBgmSample()
    return false
  }

  configure(changes: Partial<AudioPreferences>) {
    this.preferences = { ...this.preferences, ...changes }
    if (this.context) {
      const { currentTime: now } = this.context
      this.master?.gain.setTargetAtTime(this.preferences.muted ? 0 : 0.63, now, 0.02)
      this.sfx?.gain.setTargetAtTime(this.preferences.sfx ? 0.85 : 0, now, 0.02)
      this.voice?.gain.setTargetAtTime(this.preferences.voice ? 0.95 : 0, now, 0.02)
      this.updateBgmGain(now)
    }
    if (this.preferences.muted || !this.preferences.bgm) {
      this.stopBgmLoop(false)
      this.stopVoices('bgm')
      this.nextBeat = 0
      // Muting or turning BGM off in the lobby stops the loop immediately; the
      // active flag survives so re-enabling it while still in the lobby resumes playback.
      this.stopLobbyBgmSource()
    } else if (this.lobbyBgmActive) {
      this.ensureLobbyBgm()
    }
    if (this.preferences.muted || !this.preferences.sfx) {
      this.stopUltPulseVoices()
      this.stopVoices('sfx')
    }
    if (this.preferences.muted || !this.preferences.voice) {
      this.stopVoiceChannels()
      this.clearResultTimer()
    }
    if (this.preferences.muted || !this.preferences.en) this.cancelSpeech()
    if (!this.preferences.autoRead) this.autoQueue = []
  }

  /** Arm the lobby (character-select) loop. Decodes only `bgm_lobby` on demand. */
  startLobbyBgm() {
    this.lobbyBgmActive = true
    this.ensureLobbyBgm()
  }

  /** Leave the lobby or hand the mix over to battle audio: stop and disconnect the loop. */
  stopLobbyBgm() {
    this.lobbyBgmActive = false
    this.stopLobbyBgmSource()
  }

  private stopLobbyBgmSource() {
    const source = this.lobbySource
    this.lobbySource = null
    if (source) {
      source.onended = null
      try { source.stop() } catch { /* ignore already-stopped sources */ }
      try { source.disconnect() } catch { /* ignore disconnect errors */ }
    }
    const gain = this.lobby?.gain
    if (!gain) return
    const now = this.context?.currentTime ?? 0
    gain.cancelScheduledValues(now)
    if (this.context) gain.setTargetAtTime(0, now, 0.02)
    else gain.value = 0
  }

  private ensureLobbyBgm() {
    if (!this.lobbyBgmActive) return
    const context = this.context
    const destination = this.lobby
    if (!context || !destination || this.lobbySource) return
    // The battle mix owns the BGM bus once a match is live; never stack both loops.
    if (this.phase !== 'IDLE') return
    if (context.state !== 'running') return
    if (this.preferences.muted || !this.preferences.bgm) return
    if (typeof document !== 'undefined' && document.hidden) return
    const buffer = this.buffers.get('bgm_lobby')
    if (!buffer) {
      if (!this.lobbyDecodeTask) {
        this.lobbyDecodeTask = this.loadSingleClip(context, 'bgm_lobby').then(() => {
          this.lobbyDecodeTask = null
          // Only retry when the decode actually produced a buffer; a failed clip stays silent.
          if (this.context === context && this.buffers.has('bgm_lobby')) this.ensureLobbyBgm()
        })
      }
      return
    }
    if (typeof context.createBufferSource !== 'function') return
    const source = context.createBufferSource()
    source.buffer = buffer
    source.loop = true
    source.connect(destination)
    const now = context.currentTime
    destination.gain.cancelScheduledValues(now)
    destination.gain.setValueAtTime(0.0001, now)
    destination.gain.linearRampToValueAtTime(lobbyBgmGain, now + lobbyFadeInSeconds)
    source.onended = () => {
      if (this.lobbySource === source) this.lobbySource = null
      try { source.disconnect() } catch { /* ignore */ }
    }
    this.lobbySource = source
    source.start(now)
  }

  speak(side: Side, text: string) {
    if (!this.canSpeak(true) || !text) return
    this.cancelSpeech()
    this.read(side, text)
  }

  playPreviewClick(): boolean {
    const context = this.context
    if (!context || context.state !== 'running' || this.preferences.muted || !this.preferences.sfx) {
      return false
    }
    const now = context.currentTime
    const lead = this.sound('sfx', 'triangle', 520, 880, now, 0.085, 0.09)
    const shimmer = this.sound('sfx', 'sine', 1040, 1320, now + 0.025, 0.07, 0.05)
    return lead !== null || shimmer !== null
  }

  stopBattleAudio() {
    this.clearResultTimer()
    this.stopBgmLoop(false)
    this.stopLobbyBgm()
    this.bgmPausedOffset = 0
    this.stopUltPulseVoices()
    this.stopVoiceChannels()
    this.stopVoices()
    this.cancelSpeech()
    this.playedIntroBeats.clear()
    this.introBgmReady = false
    this.nextBeat = 0
    this.duckUntil = 0
    this.matchId = ''
    this.phase = 'IDLE'
    if (this.context) this.updateBgmGain(this.context.currentTime)
  }

  private clearResultTimer() {
    if (this.resultVoiceTimer !== null) {
      clearTimeout(this.resultVoiceTimer)
      this.resultVoiceTimer = null
    }
  }

  private stopVoiceChannels() {
    this.announcerActive?.stop()
    this.announcerActive = null
    this.ultActive?.stop()
    this.ultActive = null
    this.stopVoices('voice')
  }

  private stopBgmLoop(preserveOffset: boolean) {
    const source = this.bgmSource
    if (!source) return
    const buffer = this.buffers.get('bgm_battle')
    if (preserveOffset && this.context && buffer && buffer.duration > 0) {
      const elapsed = Math.max(0, this.context.currentTime - this.bgmStartedAt) * this.bgmRate
      this.bgmPausedOffset = (this.bgmPausedOffset + elapsed) % buffer.duration
    } else if (!preserveOffset) {
      this.bgmPausedOffset = 0
    }
    this.bgmSource = null
    source.onended = null
    try {
      source.stop()
    } catch {
      // ignore already-stopped sources
    }
    try {
      source.disconnect()
    } catch {
      // ignore disconnect errors
    }
  }

  private ensureBgmLoop(urgent: boolean) {
    const context = this.context
    const destination = this.bgm
    const buffer = this.buffers.get('bgm_battle')
    if (!context || context.state !== 'running' || !destination || !buffer || typeof context.createBufferSource !== 'function') {
      return false
    }
    const now = context.currentTime
    const targetRate = urgent && (this.phase === 'FIGHTING' || this.phase === 'ULT_CUTSCENE') ? bgmUrgentRate : 1
    if (!this.bgmSource) {
      // Stop any synth BGM fallback oscillators seamlessly once sampled loop takes over.
      this.stopVoices('bgm')
      this.nextBeat = 0
      const source = context.createBufferSource()
      source.buffer = buffer
      source.loop = true
      source.playbackRate.value = targetRate
      source.connect(destination)
      const offset = buffer.duration > 0 ? this.bgmPausedOffset % buffer.duration : 0
      source.onended = () => {
        if (this.bgmSource === source) this.bgmSource = null
        try { source.disconnect() } catch { /* ignore */ }
      }
      this.bgmSource = source
      this.bgmStartedAt = now
      this.bgmRate = targetRate
      source.start(now, offset)
      return true
    }
    if (this.bgmRate !== targetRate) {
      if (buffer.duration > 0) {
        const elapsed = Math.max(0, now - this.bgmStartedAt) * this.bgmRate
        this.bgmPausedOffset = (this.bgmPausedOffset + elapsed) % buffer.duration
        this.bgmStartedAt = now
      }
      this.bgmRate = targetRate
      if (typeof this.bgmSource.playbackRate.setTargetAtTime === 'function') {
        this.bgmSource.playbackRate.setTargetAtTime(targetRate, now, 0.25)
      } else {
        this.bgmSource.playbackRate.value = targetRate
      }
    }
    return true
  }

  private playBufferClip(
    id: AudioClipId,
    bus: 'sfx' | 'voice',
    options: { delay?: number; playbackRate?: number; volume?: number; onEnded?: () => void } = {},
  ): { stop: () => void } | null {
    const context = this.context
    const destination = bus === 'voice' ? this.voice : this.sfx
    const buffer = this.buffers.get(id)
    if (
      !context ||
      context.state !== 'running' ||
      !destination ||
      !buffer ||
      typeof context.createBufferSource !== 'function' ||
      this.preferences.muted ||
      !this.preferences[bus]
    ) {
      return null
    }
    if (bus === 'sfx') {
      const activeSfx = [...this.voices].filter((voice) => voice.bus === 'sfx')
      if (activeSfx.length >= voicesMax) activeSfx[0]?.stop()
    }
    const source = context.createBufferSource()
    source.buffer = buffer
    if (options.playbackRate !== undefined && options.playbackRate !== 1) {
      source.playbackRate.value = options.playbackRate
    }
    let gainNode: GainNode | null = null
    if (options.volume !== undefined && options.volume !== 1) {
      gainNode = context.createGain()
      gainNode.gain.value = options.volume
      source.connect(gainNode).connect(destination)
    } else {
      source.connect(destination)
    }
    let released = false
    const release = () => {
      if (released) return
      released = true
      this.voices.delete(voiceNode)
      source.onended = null
      try { source.disconnect() } catch { /* ignore */ }
      try { gainNode?.disconnect() } catch { /* ignore */ }
      options.onEnded?.()
    }
    const stop = () => {
      try {
        source.stop()
      } catch {
        // ignore already-stopped sources
      } finally {
        release()
      }
    }
    const voiceNode: VoiceNode = { bus, stop }
    source.onended = release
    this.voices.add(voiceNode)
    const startAt = context.currentTime + Math.max(0, options.delay ?? 0)
    source.start(startAt)
    return { stop }
  }

  private playAnnouncer(clip: AnnouncerClip): boolean {
    if (this.preferences.muted || !this.preferences.voice || !this.context) return false
    const now = this.context.currentTime
    if (this.announcerActive && now >= this.announcerActive.endsAt) {
      this.announcerActive = null
    }
    const priority = ANNOUNCER_PRIORITY[clip]
    if (this.announcerActive && priority < this.announcerActive.priority) return false
    const clipId: AudioClipId = `announcer/${clip}`
    const buffer = this.buffers.get(clipId)
    if (!buffer) return false
    if (this.announcerActive) {
      const prev = this.announcerActive
      this.announcerActive = null
      prev.stop()
    }
    let active: ActiveClip | null = null
    const handle = this.playBufferClip(clipId, 'voice', {
      onEnded: () => {
        if (this.announcerActive === active) this.announcerActive = null
      },
    })
    if (!handle) return false
    active = {
      clip: clipId,
      priority,
      endsAt: now + Math.max(0.05, buffer.duration || 0.6),
      stop: () => {
        if (this.announcerActive === active) this.announcerActive = null
        handle.stop()
      },
    }
    this.announcerActive = active
    return true
  }

  private playUltVoice(characterId: CharacterId): boolean {
    if (this.preferences.muted || !this.preferences.voice || !this.context) return false
    const now = this.context.currentTime
    const clipId: AudioClipId = `ult/${characterId}`
    const buffer = this.buffers.get(clipId)
    if (!buffer) return false
    if (this.ultActive) {
      const prev = this.ultActive
      this.ultActive = null
      prev.stop()
    }
    let active: ActiveClip | null = null
    const handle = this.playBufferClip(clipId, 'voice', {
      onEnded: () => {
        if (this.ultActive === active) this.ultActive = null
      },
    })
    if (!handle) return false
    active = {
      clip: clipId,
      priority: 3,
      endsAt: now + Math.max(0.05, buffer.duration || 0.85),
      stop: () => {
        if (this.ultActive === active) this.ultActive = null
        handle.stop()
      },
    }
    this.ultActive = active
    return true
  }

  private playSfxSample(clip: SfxClip, options?: { delay?: number; playbackRate?: number; volume?: number }): boolean {
    return this.playBufferClip(clip, 'sfx', options) !== null
  }

  private canSpeak(manual = false) {
    const allowedPhase = manual
      ? (this.phase === 'IDLE' || this.phase === 'FIGHTING' || this.phase === 'RESULT')
      : this.phase === 'FIGHTING'
    return allowedPhase && this.englishVoice !== null && this.preferences.en && !this.preferences.muted
  }

  private read(side: Side, text: string) {
    if (!this.englishVoice) return
    try {
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = this.englishVoice.lang
      utterance.voice = this.englishVoice
      utterance.rate = 0.94
      this.speaking = { utterance, side }
      const ended = () => {
        if (this.speaking?.utterance !== utterance) return
        this.speaking = null
        this.readQueued()
      }
      utterance.onend = ended
      utterance.onerror = ended
      window.speechSynthesis.speak(utterance)
    } catch {
      this.cancelSpeech()
    }
  }

  private readQueued() {
    if (this.speaking || !this.canSpeak()) return
    const next = this.autoQueue.shift()
    if (next) this.read(next.side, next.text)
  }

  cancelSpeech(side?: Side) {
    this.autoQueue = side ? this.autoQueue.filter((item) => item.side !== side) : []
    if (this.speaking && (!side || this.speaking.side === side)) {
      this.speaking = null
      window.speechSynthesis?.cancel()
    }
  }

  private sound(bus: 'bgm' | 'sfx', type: OscillatorType, hz: number, endHz: number, start: number, duration: number, volume: number): VoiceNode | null {
    const context = this.context
    const destination = bus === 'bgm' ? this.bgm : this.sfx
    if (!context || context.state !== 'running' || !destination || this.preferences.muted || !this.preferences[bus]) return null
    if (bus === 'sfx') {
      const sfx = [...this.voices].filter((voice) => voice.bus === 'sfx')
      if (sfx.length >= voicesMax) sfx[0]?.stop()
    }
    const osc = context.createOscillator()
    const env = context.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(hz, start)
    osc.frequency.exponentialRampToValueAtTime(Math.max(15, endHz), start + duration)
    env.gain.setValueAtTime(0.0001, start)
    env.gain.linearRampToValueAtTime(volume, start + Math.min(0.009, duration / 4))
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration)
    osc.connect(env).connect(destination)
    const release = () => {
      if (!this.voices.delete(voice)) return
      this.ultPulseVoices.delete(voice)
      osc.onended = null
      osc.disconnect()
      env.disconnect()
    }
    const voice: VoiceNode = {
      bus,
      stop: () => {
        try {
          osc.stop()
        } catch {
          // Some audio implementations reject stopping a source that already ended.
        } finally {
          release()
        }
      },
    }
    osc.onended = release
    this.voices.add(voice)
    osc.start(start)
    osc.stop(start + duration + 0.008)
    return voice
  }

  private stopUltPulseVoices() {
    for (const voice of [...this.ultPulseVoices]) voice.stop()
    this.ultPulseVoices.clear()
  }

  private playUltUrgentPulse(remainingMs: number, urgentMs: number) {
    const context = this.context
    if (!context) return
    const now = context.currentTime
    const ratio = Math.max(0, Math.min(1, 1 - remainingMs / Math.max(1, urgentMs)))
    const startHz = 920 + Math.round(ratio * 480)
    const endHz = Math.round(startHz * 1.12)
    const lead = this.sound('sfx', 'triangle', startHz, endHz, now, 0.068, 0.13)
    const ping = this.sound('sfx', 'sine', Math.round(startHz * 1.5), Math.round(endHz * 1.45), now + 0.014, 0.048, 0.07)
    if (lead) this.ultPulseVoices.add(lead)
    if (ping) this.ultPulseVoices.add(ping)
  }

  private stopVoices(bus?: Bus) {
    for (const voice of [...this.voices]) if (!bus || voice.bus === bus) voice.stop()
  }

  private duck(durationMs: number) {
    if (!this.context) return
    const now = this.context.currentTime
    this.duckUntil = Math.max(this.duckUntil, now + durationMs / 1000)
    this.updateBgmGain(now)
  }

  private updateBgmGain(now: number) {
    const gain = this.bgm?.gain
    if (!gain) return
    const enabled = this.shouldPlayBgmNow()
    gain.cancelScheduledValues(now)
    if (!enabled) {
      gain.setTargetAtTime(0, now, 0.018)
      return
    }
    if (isDuckedFinishPhase(this.phase)) {
      gain.setTargetAtTime(finishDuckGain, now, 0.04)
      return
    }
    const ducking = now < this.duckUntil
    gain.setTargetAtTime(ducking ? duckGain : bgmBaseGain, now, 0.018)
    if (ducking) gain.setTargetAtTime(bgmBaseGain, this.duckUntil, 0.06)
  }

  private handleIntroBeat(state: BattleState) {
    const beat = getIntroBeat(state)
    if (!beat) return
    const wasReady = this.introBgmReady
    if (beat.isFight) this.introBgmReady = true
    if (!wasReady && this.introBgmReady && this.context) {
      this.updateBgmGain(this.context.currentTime)
    }
    if (this.playedIntroBeats.has(beat.id)) return
    this.playedIntroBeats.add(beat.id)

    const now = this.context?.currentTime
    const playedVoice = this.playAnnouncer(beat.voice)
    if (now === undefined) return
    if (beat.index === 1) {
      this.sound('sfx', 'sine', 660, 620, now, 0.075, 0.11)
    } else if (beat.index === 2) {
      this.sound('sfx', 'sine', 784, 740, now, 0.075, 0.12)
    } else if (beat.index === 3) {
      this.sound('sfx', 'sine', 932, 880, now, 0.085, 0.13)
    } else if (!playedVoice) {
      if (beat.index === 0) {
        this.sound('sfx', 'triangle', 385, 620, now, 0.18, 0.16)
      } else if (beat.index === 4) {
        this.sound('sfx', 'triangle', 385, 744, now, 0.21, 0.19)
        this.sound('sfx', 'sine', 740, 523, now + 0.065, 0.25, 0.1)
      }
    }
  }

  private sync(state: BattleState) {
    const newMatch = this.matchId !== state.config.matchId
    if (newMatch) {
      this.matchId = state.config.matchId
      this.clearResultTimer()
      this.stopBgmLoop(false)
      this.stopLobbyBgm()
      this.stopUltPulseVoices()
      this.stopVoiceChannels()
      this.stopVoices()
      this.cancelSpeech()
      this.playedIntroBeats.clear()
      this.introBgmReady = false
      this.nextBeat = 0
      this.beat = 0
      this.duckUntil = 0
    }
    const phase = state.phase.kind
    const changedPhase = phase !== this.phase
    if (changedPhase) {
      const prevPhase = this.phase
      this.phase = phase
      if (phase !== 'FIGHTING') {
        this.cancelSpeech()
        this.stopUltPulseVoices()
      }
      if (phase !== 'RESULT') this.clearResultTimer()
      if (phase === 'INTRO' && prevPhase !== 'PAUSED') {
        this.introBgmReady = false
        this.stopBgmLoop(false)
        this.stopVoices('bgm')
        this.nextBeat = 0
      } else if (phase === 'PAUSED') {
        this.stopBgmLoop(true)
        this.stopVoices()
        this.nextBeat = 0
      } else if (isDuckedFinishPhase(phase)) {
        if (!this.hasBgmSample()) {
          this.stopVoices(phase === 'RESULT' ? undefined : 'bgm')
          this.nextBeat = 0
        }
      }
    }
    if (phase === 'INTRO') {
      this.handleIntroBeat(state)
    } else if (phase === 'FIGHTING') {
      this.introBgmReady = true
    }
    if ((newMatch || changedPhase) && this.context) this.updateBgmGain(this.context.currentTime)
    if (this.lobbyBgmActive && this.phase !== 'IDLE') this.stopLobbyBgm()
  }

  frame(_time: number, state: BattleState) {
    this.sync(state)
    const context = this.context
    if (!context || context.state !== 'running' || !this.shouldPlayBgmNow()) return
    const seconds = secondsLeft(state)
    const urgent = (seconds !== null && seconds <= state.tuning.urgentSeconds) ||
      Math.min(state.fighters.P1.hp, state.fighters.P2.hp) <= state.config.maxHp * state.tuning.urgentHpRatio
    if (this.hasBgmSample()) {
      this.ensureBgmLoop(urgent)
      return
    }
    if (isDuckedFinishPhase(this.phase)) return
    const step = 30 / (urgent ? state.tuning.urgentBgmBpm : state.tuning.bgmBpm)
    const now = context.currentTime
    if (this.nextBeat < now) this.nextBeat = now + 0.015
    while (this.nextBeat < now + lookaheadSeconds) {
      const beat = this.beat++
      const at = this.nextBeat
      const lead = frequency(melody[beat % melody.length]!)
      const low = frequency(bass[Math.floor(beat / 4) % bass.length]!)
      this.sound('bgm', 'triangle', lead, lead * 0.998, at, step * 0.49, beat % 2 ? 0.055 : 0.085)
      if (beat % 2 === 0) this.sound('bgm', 'sine', low, low, at, step * 1.16, 0.18)
      this.sound('bgm', 'triangle', beat % 4 === 0 ? 118 : 6100, beat % 4 === 0 ? 38 : 2800, at, beat % 4 === 0 ? 0.11 : 0.035, urgent ? 0.115 : 0.065)
      if (urgent && beat % 2 === 0) this.sound('bgm', 'sine', 95, 33, at + step * 0.52, 0.08, 0.095)
      this.nextBeat += step
    }
  }

  events(events: readonly BattleEvent[], state: BattleState) {
    this.sync(state)
    for (const event of events) {
      if (event.type === 'QUESTION_SHOWN') this.cancelSpeech(event.side)
      if (event.type === 'QUESTION_READY' && this.preferences.autoRead && !(state.config.mode === 'PVE' && event.side === 'P2')) {
        const question = state.fighters[event.side].slot.current
        const text = question.token === event.token ? speechText(question.question) : ''
        if (text) this.autoQueue.push({ side: event.side, text })
      }
      const now = this.context?.currentTime
      if (now === undefined) continue
      const tone = (type: OscillatorType, from: number, to: number, duration: number, gain: number, delay = 0) =>
        this.sound('sfx', type, from, to, now + delay, duration, gain)
      switch (event.type) {
        case 'PHASE':
          if (event.to === 'KO_SLOWMO') {
            this.ultActive?.stop()
            this.ultActive = null
            this.playAnnouncer('ko')
            this.playSfxSample('sfx/ko_impact')
          } else if (event.to === 'TIME_OVER') {
            this.ultActive?.stop()
            this.ultActive = null
            this.playAnnouncer('time_over')
          } else if (event.to === 'RESULT' && state.phase.kind === 'RESULT') {
            this.clearResultTimer()
            const clip = resolveResultAnnouncerClip(state.config.mode, state.phase.result.winner)
            const expectedMatchId = state.config.matchId
            this.resultVoiceTimer = setTimeout(() => {
              this.resultVoiceTimer = null
              if (this.phase === 'RESULT' && this.matchId === expectedMatchId) {
                this.playAnnouncer(clip)
              }
            }, this.resultDelayMs)
          }
          break
        case 'ANSWER': {
          if (event.correct) {
            if (!this.buffers.has('sfx/hit_light')) {
              const pitch = frequency(60 + Math.min(20, event.combo * 2))
              tone('triangle', pitch, pitch * 1.29, 0.12, 0.13)
            }
          } else if (!this.playSfxSample('sfx/wrong')) {
            tone('sawtooth', 135, 87, 0.23, 0.12)
          }
          break
        }
        case 'HIT': {
          const delay = event.kind === 'ULT' ? 0 : Math.max(event.tuning.windupMs, STAGE.impactMs) / 1000
          const combo = state.fighters[event.attacker].combo
          const heavy = event.kind === 'TRIPLE' || event.kind === 'ULT' || combo >= 5
          const rate = heavy
            ? 1 + Math.min(Math.max(0, combo - 3), 6) * 0.025
            : 1 + Math.min(Math.max(0, combo - 1), 8) * 0.045
          const playedHit = this.playSfxSample(heavy ? 'sfx/hit_heavy' : 'sfx/hit_light', {
            delay,
            playbackRate: rate,
          })
          if (!playedHit) {
            const power = event.kind === 'ULT' ? 0.52 : event.kind === 'TRIPLE' ? 0.35 : 0.23
            tone('triangle', event.kind === 'ULT' ? 88 : 149, 36, event.kind === 'ULT' ? 0.43 : 0.19, power, delay)
          }
          if (event.shieldBroken) {
            if (!this.playSfxSample('sfx/shield_break', { delay })) {
              tone('square', 1520, 1120, 0.065, 0.075, delay)
              tone('triangle', 984, 615, 0.22, 0.13, delay)
            }
            this.playAnnouncer('shield_break')
          } else if (event.kind === 'TRIPLE') {
            if (!playedHit) tone('triangle', 820, 647, 0.19, 0.12, delay)
            this.playAnnouncer('triple')
          }
          break
        }
        case 'HEAL':
          if (event.restored) tone('sine', 418, 834, 0.22, 0.16)
          break
        case 'STUN_ENDED':
          tone('sine', 890, 1230, 0.1, 0.1)
          break
        case 'SHIELD_REFORGED':
          tone('triangle', 398, 795, 0.24, 0.15)
          tone('sine', 665, 920, 0.19, 0.11, 0.08)
          break
        case 'ULT_READY':
          if (!this.playSfxSample('sfx/ult_charge')) {
            tone('triangle', 398, 795, 0.24, 0.15)
            tone('sine', 665, 920, 0.19, 0.11, 0.08)
          }
          if (!(state.config.mode === 'PVE' && event.side === 'P2')) {
            this.playAnnouncer('ult_ready')
          }
          break
        case 'ULT_URGENT_PULSE':
          if (!(state.config.mode === 'PVE' && event.side === 'P2')) {
            this.playUltUrgentPulse(event.remainingMs, event.tuning.ultUrgentMs)
          }
          break
        case 'ULT_EXPIRED':
          this.stopUltPulseVoices()
          if (!this.playSfxSample('sfx/ult_expire')) {
            tone('sawtooth', 420, 140, 0.24, 0.14)
            tone('triangle', 260, 95, 0.28, 0.11, 0.05)
          }
          break
        case 'AI_ULT_WARNING':
          tone('sawtooth', 720, 480, 0.12, 0.13)
          tone('sawtooth', 880, 560, 0.12, 0.13, 0.13)
          break
        case 'ROUND_FINISHED':
          tone('triangle', 330, 523, 0.28, 0.22)
          tone('sine', 523, 659, 0.34, 0.16, 0.08)
          break
        case 'ULT_START': {
          this.stopUltPulseVoices()
          const castMs = event.cast.duration * STEP_MS
          this.duck(Math.max(event.tuning.duckMs, castMs))
          this.playUltVoice(event.cast.characterId)
          if (!this.playSfxSample('sfx/ult_blast')) {
            tone('sawtooth', 48, 111, castMs / 1000 * 0.78, 0.2)
            tone('triangle', 107, 403, castMs / 1000 * 0.8, 0.15)
          }
          break
        }
        case 'CLOCK_SECOND':
          if (event.secondsLeft <= event.tuning.tickSeconds) tone('sine', 1080, 890, 0.072, 0.14)
          break
        case 'FINISHED':
          if (!this.buffers.has('sfx/ko_impact')) {
            tone('triangle', 238, 86, 0.53, 0.3)
            tone('sine', 511, 216, 0.66, 0.17, 0.07)
          }
          break
      }
    }
    this.readQueued()
  }

  private dispose() {
    this.clearResultTimer()
    this.stopBgmLoop(false)
    this.stopLobbyBgm()
    this.lobbyDecodeTask = null
    this.stopUltPulseVoices()
    this.stopVoiceChannels()
    this.stopVoices()
    this.cancelSpeech()
    this.buffers.clear()
    this.clipPromises.clear()
    this.battleFighters = null
    this.preloadInFlight = null
    this.playedIntroBeats.clear()
    this.bgm?.disconnect()
    this.sfx?.disconnect()
    this.voice?.disconnect()
    this.lobby?.disconnect()
    this.master?.disconnect()
    this.limiter?.disconnect()
    if (this.context) void this.context.close().catch(() => {})
    this.context = this.bgm = this.sfx = this.voice = this.lobby = this.master = this.limiter = null
    this.englishVoice = null
    this.matchId = ''
  }
}
