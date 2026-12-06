import { afterEach, expect, test, vi } from 'vitest'
import { DEFAULT_TUNING } from '../src/config/tuning'
import { AUDIO_CLIP_IDS, AudioEngine, base64DataUriToArrayBuffer, resolveResultAnnouncerClip, speechText } from '../src/engine/audioEngine'
import type { AudioClipId } from '../src/engine/audioEngine'
import { CHARACTER_IDS } from '../src/engine/battleTypes'
import type { BattleConfig, CharacterId } from '../src/engine/battleTypes'
import { bank, config, match } from './fixtures'

const INTRO_MS = DEFAULT_TUNING.introMs

class AudioParamStub {
  value = 0
  targets: { value: number; time: number }[] = []
  setValueAtTime = vi.fn()
  linearRampToValueAtTime = vi.fn()
  exponentialRampToValueAtTime = vi.fn()
  setTargetAtTime = vi.fn((value: number, time: number) => {
    this.value = value
    this.targets.push({ value, time })
  })
  cancelScheduledValues = vi.fn((time: number) => {
    this.targets = this.targets.filter((target) => target.time < time)
  })
}

class NodeStub {
  destination?: NodeStub
  connect(node: NodeStub) {
    this.destination = node
    return node
  }
  disconnect = vi.fn(() => { this.destination = undefined })
}

class GainStub extends NodeStub {
  gain = new AudioParamStub()
}

class CompressorStub extends NodeStub {
  threshold = new AudioParamStub()
  knee = new AudioParamStub()
  ratio = new AudioParamStub()
  attack = new AudioParamStub()
  release = new AudioParamStub()
}

class OscillatorStub extends NodeStub {
  frequency = new AudioParamStub()
  onended: (() => void) | null = null
  type = ''
  start = vi.fn()
  failOnForcedStop = false
  stop = vi.fn((time?: number) => {
    if (time === undefined && this.failOnForcedStop) throw new DOMException('Already stopped', 'InvalidStateError')
  })
}

interface FakeAudioBuffer {
  readonly id: AudioClipId
  readonly duration: number
}

class BufferSourceStub extends NodeStub {
  buffer: FakeAudioBuffer | null = null
  loop = false
  playbackRate = Object.assign(new AudioParamStub(), { value: 1 })
  onended: (() => void) | null = null
  started = false
  stopped = false
  start = vi.fn((_when?: number, _offset?: number) => { this.started = true })
  stop = vi.fn(() => {
    this.stopped = true
    this.onended?.()
  })
}

class ContextStub {
  destination = new NodeStub()
  gains: GainStub[] = []
  oscillators: OscillatorStub[] = []
  state = 'running'
  currentTime = 0
  resume = vi.fn(async () => {})
  close = vi.fn(async () => {})
  createDynamicsCompressor() { return new CompressorStub() }
  createGain() {
    const node = new GainStub()
    this.gains.push(node)
    return node
  }
  createOscillator() {
    const oscillator = new OscillatorStub()
    this.oscillators.push(oscillator)
    return oscillator
  }
}

class SampleContextStub extends ContextStub {
  bufferSources: BufferSourceStub[] = []
  decodeShouldFail = false
  createBufferSource() {
    const src = new BufferSourceStub()
    this.bufferSources.push(src)
    return src
  }
  decodeAudioData = vi.fn(async (raw: ArrayBuffer): Promise<FakeAudioBuffer> => {
    if (this.decodeShouldFail) throw new Error('Decode failed')
    const id = new TextDecoder().decode(new Uint8Array(raw)) as AudioClipId
    return { id, duration: id === 'bgm_battle' ? 20 : 0.5 }
  })
}

function makeInlineAudioFixture(): Record<AudioClipId, string> {
  const map = {} as Record<AudioClipId, string>
  for (const id of AUDIO_CLIP_IDS) {
    const b64 = Buffer.from(id, 'utf-8').toString('base64')
    map[id] = `data:audio/mpeg;base64,${b64}`
  }
  return map
}

function playback(options: BattleConfig = config()) {
  const context = new ContextStub()
  const listeners = new Map<string, (event: { isTrusted: boolean }) => void>()
  vi.stubGlobal('window', {
    AudioContext: function () { return context },
    addEventListener: (type: string, listener: (event: { isTrusted: boolean }) => void) => listeners.set(type, listener),
    removeEventListener: (type: string) => listeners.delete(type),
  })
  vi.stubGlobal('KeyboardEvent', class {})
  const sound = new AudioEngine({ inlineAssets: null })
  const release = sound.connect(vi.fn())
  listeners.get('pointerdown')?.({ isTrusted: true })
  expect(context.resume).toHaveBeenCalledOnce()
  const [master, bgm, sfx, voice] = context.gains
  if (!master || !bgm || !sfx || !voice) throw new Error('Audio buses were not created')
  const game = match(options)
  game.step(INTRO_MS)
  game.runtime.subscribeEvents((events, state) => sound.events(events, state))
  const frame = () => sound.frame(context.currentTime * 1000, game.state())
  const playing = (bus: NodeStub) => context.oscillators.filter((oscillator) => oscillator.destination?.destination === bus)
  return { ...game, frame, playing, sound, context, bgm, sfx, voice, release }
}

async function sampledPlayback(options: BattleConfig = config(), { startFighting = true, resultDelayMs = 350 } = {}) {
  const context = new SampleContextStub()
  const listeners = new Map<string, (event: { isTrusted: boolean }) => void>()
  vi.stubGlobal('window', {
    AudioContext: function () { return context },
    addEventListener: (type: string, listener: (event: { isTrusted: boolean }) => void) => listeners.set(type, listener),
    removeEventListener: (type: string) => listeners.delete(type),
  })
  vi.stubGlobal('KeyboardEvent', class {})
  const sound = new AudioEngine({ inlineAssets: makeInlineAudioFixture(), resultDelayMs })
  const release = sound.connect(vi.fn())
  listeners.get('pointerdown')?.({ isTrusted: true })
  await sound.preload()
  const [master, bgm, sfx, voice] = context.gains
  if (!master || !bgm || !sfx || !voice) throw new Error('Audio buses were not created')
  const game = match(options)
  game.runtime.subscribeEvents((events, state) => sound.events(events, state))
  const frame = () => sound.frame(context.currentTime * 1000, game.state())
  if (startFighting) {
    game.step(INTRO_MS)
    context.bufferSources.length = 0
    context.currentTime = 5
  }
  const playedIds = () => context.bufferSources.map((src) => src.buffer?.id)
  return { ...game, frame, playedIds, sound, context, master, bgm, sfx, voice, release }
}

function lobbyPlayback() {
  const context = new SampleContextStub()
  const listeners = new Map<string, (event: { isTrusted: boolean }) => void>()
  const docListeners = new Map<string, () => void>()
  const doc = {
    hidden: false,
    addEventListener: (type: string, listener: () => void) => docListeners.set(type, listener),
    removeEventListener: (type: string) => docListeners.delete(type),
  }
  vi.stubGlobal('document', doc)
  vi.stubGlobal('window', {
    AudioContext: function () { return context },
    addEventListener: (type: string, listener: (event: { isTrusted: boolean }) => void) => listeners.set(type, listener),
    removeEventListener: (type: string) => listeners.delete(type),
  })
  vi.stubGlobal('KeyboardEvent', class {})
  const sound = new AudioEngine({ inlineAssets: makeInlineAudioFixture() })
  const release = sound.connect(vi.fn())
  listeners.get('pointerdown')?.({ isTrusted: true })
  const flush = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
  }
  const lobbySources = () => context.bufferSources.filter((source) => source.buffer?.id === 'bgm_lobby')
  const lobbyGain = () => context.gains[4]
  return { sound, context, listeners, docListeners, doc, release, flush, lobbySources, lobbyGain }
}

function charge(game: { answer: (side: 'P1' | 'P2', correct?: boolean) => void; step: (ms?: number) => void }) {
  for (let i = 0; i < 4; i++) { game.answer('P1'); game.step(160) }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test.each([
  ['9 + 8', 'nine plus eight', 'nine plus eight'],
  ['Well-known', undefined, 'Well-known'],
  ["Don't stop", undefined, "Don't stop"],
  ['That’s right', undefined, 'That’s right'],
  ['选择答案', undefined, ''],
  ['2010', undefined, ''],
  ['Hello!', undefined, ''],
])('resolves English speech for %s', (stem, override, expected) => {
  const question = bank().questions[0]!
  expect(speechText({ ...question, stem, speechText: override })).toBe(expected)
})

test.each([[850, 800, 850], [500, 800, 800], [1600, 800, 1600]])(
  'holds BGM ducking for the longer of cast %ims and duck %ims', (ultMs, duckMs, expectedMs) => {
    const game = playback()
    game.runtime.setTuning({ ultMs })
    expect(game.state().tuning.duckMs).toBe(duckMs)
    charge(game)
    game.context.currentTime = 3
    game.runtime.ult('P1')
    game.step()
    expect(game.state().phase.kind).toBe('ULT_CUTSCENE')
    expect(game.bgm.gain.targets.filter((target) => target.time >= 3)).toEqual([
      { value: 0.17, time: 3 }, { value: 0.48, time: 3 + expectedMs / 1000 },
    ])
    game.release()
  },
)

test.each(['KO_SLOWMO', 'TIME_OVER'] as const)('stops and stays off throughout %s while preserving finish tones', (phase) => {
  const game = playback(phase === 'KO_SLOWMO' ? { ...config(), maxHp: 400 } : { ...config(), roundMs: 660 })
  charge(game)
  game.context.currentTime = 1
  game.runtime.ult('P1')
  game.step()
  game.frame()
  const music = game.playing(game.bgm)
  expect(music.length).toBeGreaterThan(0)
  expect(game.bgm.gain.targets.at(-1)?.value).toBe(0.48)
  game.context.currentTime = 1.85
  game.step(850)
  if (phase === 'TIME_OVER') game.step()
  expect(game.state().phase.kind).toBe(phase)
  expect(music.every((node) => node.disconnect.mock.calls.length === 1)).toBe(true)
  expect(game.bgm.gain.targets.at(-1)).toEqual({ value: 0, time: 1.85 })
  expect(game.playing(game.sfx).some((node) => node.frequency.setValueAtTime.mock.calls.some(([hz]) => hz === 238))).toBe(true)
  const oscillatorCount = game.context.oscillators.length
  game.context.currentTime = 2.8
  game.step(950)
  game.sound.configure({ bgm: true })
  game.frame()
  expect(game.context.oscillators).toHaveLength(oscillatorCount)
  expect(game.bgm.gain.targets.filter((target) => target.time >= 1.85).every((target) => target.value === 0)).toBe(true)
  game.step(1250)
  game.context.currentTime = 3
  game.runtime.restart(42)
  // Step to FIGHT! beat (85% of 2850ms INTRO -> 2430ms) where battle BGM launches
  game.step(Math.ceil((INTRO_MS * 0.85) / 10) * 10)
  game.frame()
  expect(game.bgm.gain.targets.at(-1)).toEqual({ value: 0.48, time: 3 })
  expect(game.playing(game.bgm).length).toBeGreaterThan(0)
  game.release()
})

test('forced stop still disconnects both nodes when the native oscillator is already stopped', () => {
  const game = playback()
  game.answer('P1')
  game.step()
  const oscillator = game.playing(game.sfx)[0]!
  const envelope = oscillator.destination!
  const onEnded = oscillator.onended
  oscillator.failOnForcedStop = true
  expect(() => game.sound.configure({ muted: true })).not.toThrow()
  onEnded?.()
  expect(oscillator.onended).toBeNull()
  expect(oscillator.disconnect).toHaveBeenCalledOnce()
  expect(envelope.disconnect).toHaveBeenCalledOnce()
  expect(game.playing(game.sfx)).toHaveLength(0)
  expect(() => game.release()).not.toThrow()
})

test('keeps no more than 16 SFX oscillators connected and evicts the oldest', () => {
  const game = playback()
  for (let i = 0; i < 10; i++) {
    game.answer('P1')
    game.step(160)
    expect(game.playing(game.sfx).length).toBeLessThanOrEqual(16)
  }
  expect(game.context.oscillators.length).toBeGreaterThan(16)
  expect(game.playing(game.sfx)).toHaveLength(16)
  expect(game.context.oscillators[0]?.disconnect).toHaveBeenCalledOnce()
  game.release()
})

test('cold-start AudioEngine allows manual EN speech before any battle and cancels cleanly', () => {
  const speak = vi.fn()
  const cancel = vi.fn()
  const utteranceClass = class {
    lang = ''
    voice: unknown = null
    rate = 1
    onend: (() => void) | null = null
    onerror: (() => void) | null = null
    constructor(public text: string) {}
  }
  vi.stubGlobal('SpeechSynthesisUtterance', utteranceClass)
  vi.stubGlobal('window', {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    speechSynthesis: {
      getVoices: () => [{ lang: 'en-US', localService: true, name: 'Samantha' }],
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      speak,
      cancel,
    },
  })
  const sound = new AudioEngine({ inlineAssets: null })
  const onVoice = vi.fn()
  const release = sound.connect(onVoice)
  expect(onVoice).toHaveBeenCalledWith(true)
  sound.speak('P1', 'accelerate')
  expect(speak).toHaveBeenCalledOnce()
  sound.cancelSpeech()
  expect(cancel).toHaveBeenCalled()
  release()
})

test('decodes all 32 inline audio assets with zero fetch calls and degrades gracefully on decode failure', async () => {
  const fetchSpy = vi.fn()
  vi.stubGlobal('fetch', fetchSpy)
  const decoded = new TextDecoder().decode(new Uint8Array(base64DataUriToArrayBuffer('data:audio/mpeg;base64,aGVsbG8=')))
  expect(decoded).toBe('hello')
  expect(AUDIO_CLIP_IDS).toHaveLength(32)
  expect(AUDIO_CLIP_IDS).toContain('announcer/defeat')
  expect(AUDIO_CLIP_IDS).toContain('announcer/ult_ready')
  expect(AUDIO_CLIP_IDS).toContain('sfx/ult_expire')

  const ok = await sampledPlayback()
  expect(ok.sound.getLoadedClipCount()).toBe(32)
  expect(ok.sound.isClipLoaded('announcer/defeat')).toBe(true)
  expect(ok.sound.isClipLoaded('announcer/ult_ready')).toBe(true)
  expect(ok.sound.isClipLoaded('sfx/ult_expire')).toBe(true)
  expect(fetchSpy).not.toHaveBeenCalled()
  ok.release()

  // Decode failure must never throw and must fall back cleanly to Web Audio synth
  const badCtx = new SampleContextStub()
  badCtx.decodeShouldFail = true
  const listeners = new Map<string, (event: { isTrusted: boolean }) => void>()
  vi.stubGlobal('window', {
    AudioContext: function () { return badCtx },
    addEventListener: (type: string, listener: (event: { isTrusted: boolean }) => void) => listeners.set(type, listener),
    removeEventListener: (type: string) => listeners.delete(type),
  })
  vi.stubGlobal('KeyboardEvent', class {})
  const fallback = new AudioEngine({ inlineAssets: makeInlineAudioFixture() })
  const release = fallback.connect(vi.fn())
  listeners.get('pointerdown')?.({ isTrusted: true })
  await expect(fallback.preload()).resolves.toBeUndefined()
  expect(fallback.getLoadedClipCount()).toBe(0)
  const game = match()
  game.step(INTRO_MS)
  game.runtime.subscribeEvents((events, state) => fallback.events(events, state))
  game.answer('P1')
  game.step()
  expect(badCtx.oscillators.length).toBeGreaterThan(0)
  release()
})

test('intro announcer plays each of the 5 beats once and never replays completed beats after pause/resume', async () => {
  const game = await sampledPlayback({ ...config(), matchFormat: 'BO3' }, { startFighting: false })

  // Beat 0: ROUND 1 (0%)
  game.frame()
  expect(game.playedIds()).toEqual(['announcer/round1'])

  // Beat 1: 3 (35% of 285 ticks -> tick 100 -> 1000ms)
  game.step(1000)
  game.context.currentTime = 1
  game.frame()
  expect(game.playedIds()).toEqual(['announcer/round1', 'announcer/count3'])

  // Hidden pause mid-INTRO, then resume on the exact same beat -> must NOT replay count3 or round1
  game.runtime.pause('hidden')
  game.frame()
  game.runtime.resume()
  game.context.currentTime = 2
  game.frame()
  expect(game.playedIds()).toEqual(['announcer/round1', 'announcer/count3'])

  // Beat 2: 2 (52% -> tick 149 -> 1490ms), Beat 3: 1 (69% -> tick 197 -> 1970ms), Beat 4: FIGHT! (85% -> tick 243 -> 2430ms)
  game.step(1490 - 1000)
  game.context.currentTime = 3
  game.frame()
  game.step(1970 - 1490)
  game.context.currentTime = 4
  game.frame()
  game.step(2430 - 1970)
  game.context.currentTime = 5
  game.frame()
  expect(game.playedIds()).toEqual([
    'announcer/round1',
    'announcer/count3',
    'announcer/count2',
    'announcer/count1',
    'announcer/fight',
    'bgm_battle',
  ])
  const bgmSrc = game.context.bufferSources.find((src) => src.buffer?.id === 'bgm_battle')
  expect(bgmSrc?.loop).toBe(true)
  game.release()
})

test.each(CHARACTER_IDS)('plays character-specific ult voice ult/%s and sfx/ult_blast on ULT_START', async (charId: CharacterId) => {
  const cfg = config()
  const game = await sampledPlayback({
    ...cfg,
    fighters: { ...cfg.fighters, P1: { ...cfg.fighters.P1, characterId: charId } },
  })
  charge(game)
  game.context.bufferSources.length = 0
  game.context.currentTime = 10
  game.runtime.ult('P1')
  game.step()
  expect(game.playedIds()).toContain(`ult/${charId}`)
  expect(game.playedIds()).toContain('sfx/ult_blast')
  game.release()
})

test('scales hit_light playbackRate by combo, upgrades to hit_heavy on triple/5+, and plays shield_break/wrong/ult_charge', async () => {
  const game = await sampledPlayback({ ...config(), maxHp: 2000 })

  // Hit 1 (combo 1, breaks P2 shield): hit_light (rate 1.0) + sfx/shield_break + announcer/shield_break
  game.answer('P1', true)
  game.step()
  const hit1 = game.context.bufferSources.find((s) => s.buffer?.id === 'sfx/hit_light')
  expect(hit1?.playbackRate.value).toBeCloseTo(1.0, 4)
  expect(game.playedIds()).toContain('sfx/shield_break')
  expect(game.playedIds()).toContain('announcer/shield_break')

  // Hit 2 (combo 2): hit_light with higher pitch rate (1.045)
  game.step(160)
  game.context.bufferSources.length = 0
  game.context.currentTime = 8
  game.answer('P1', true)
  game.step()
  const hit2 = game.context.bufferSources.find((s) => s.buffer?.id === 'sfx/hit_light')
  expect(hit2?.playbackRate.value).toBeCloseTo(1.045, 4)

  // Hit 3 (combo 3 TRIPLE): hit_heavy + announcer/triple
  game.step(160)
  game.context.bufferSources.length = 0
  game.context.currentTime = 9
  game.answer('P1', true)
  game.step()
  expect(game.playedIds()).toContain('sfx/hit_heavy')
  expect(game.playedIds()).toContain('announcer/triple')

  // Hit 4 (combo 4): charges ult 4/4 -> sfx/ult_charge
  game.step(160)
  game.context.bufferSources.length = 0
  game.context.currentTime = 10
  game.answer('P1', true)
  game.step()
  expect(game.playedIds()).toContain('sfx/ult_charge')

  // Hit 5 (combo 5 heavy): sfx/hit_heavy
  game.step(160)
  game.context.bufferSources.length = 0
  game.context.currentTime = 11
  game.answer('P1', true)
  game.step()
  expect(game.playedIds()).toContain('sfx/hit_heavy')

  // Wrong answer: sfx/wrong
  game.step(160)
  game.context.bufferSources.length = 0
  game.answer('P2', false)
  game.step()
  expect(game.playedIds()).toContain('sfx/wrong')

  game.release()
})

test('ramps BGM playbackRate to 1.08 when urgent, ducks on KO/RESULT, fires delayed you_win/draw, and cleans up on stopBattleAudio & voice toggle', async () => {
  vi.useFakeTimers()
  const game = await sampledPlayback({ ...config(), maxHp: 280, roundMs: 90_000 })

  // Normal BGM starts at rate 1.0
  game.frame()
  const bgm = game.context.bufferSources.find((s) => s.buffer?.id === 'bgm_battle')!
  expect(bgm).toBeDefined()
  expect(bgm.playbackRate.value).toBe(1)

  // Drop P2 HP <= 25% (<= 70 HP; 280 - 220 = 60 HP): urgent playbackRate ramps smoothly to 1.08
  for (let i = 0; i < 3; i++) { game.answer('P1', true); game.step(160) }
  expect(game.state().fighters.P2.hp).toBeLessThanOrEqual(70)
  game.context.currentTime = 6
  game.frame()
  expect(bgm.playbackRate.value).toBeCloseTo(1.08, 3)

  // Pause stops BGM cleanly; resume restarts BGM
  game.runtime.pause()
  expect(bgm.stopped).toBe(true)
  game.runtime.resume()
  game.context.currentTime = 7
  game.frame()
  const bgmAfterResume = game.context.bufferSources.filter((s) => s.buffer?.id === 'bgm_battle').at(-1)!
  expect(bgmAfterResume).not.toBe(bgm)
  expect(bgmAfterResume.stopped).toBe(false)

  // KO triggers announcer/ko + sfx/ko_impact + smooth ducking (0.15)
  game.context.currentTime = 8
  game.answer('P1', true)
  game.step()
  expect(game.state().phase.kind).toBe('KO_SLOWMO')
  expect(game.playedIds()).toContain('announcer/ko')
  expect(game.playedIds()).toContain('sfx/ko_impact')
  expect(game.bgm.gain.targets.at(-1)?.value).toBeCloseTo(0.15, 2)

  // Transition to RESULT schedules announcer/you_win after 350ms
  game.context.currentTime = 10
  game.step(1200)
  expect(game.state().phase.kind).toBe('RESULT')
  expect(game.playedIds()).not.toContain('announcer/you_win')
  vi.advanceTimersByTime(350)
  expect(game.playedIds()).toContain('announcer/you_win')

  // stopBattleAudio stops BGM and prevents any lingering timers
  game.sound.stopBattleAudio()
  expect(bgmAfterResume.stopped).toBe(true)
  game.release()

  // DRAW match plays announcer/draw after 350ms when not cancelled, and cancels cleanly if stopBattleAudio() runs first
  const drawPlays = await sampledPlayback({ ...config(), roundMs: 20 })
  drawPlays.context.currentTime = 6
  drawPlays.step(20)
  expect(drawPlays.state().phase.kind).toBe('TIME_OVER')
  expect(drawPlays.playedIds()).toContain('announcer/time_over')
  drawPlays.context.currentTime = 8
  drawPlays.step(1200)
  expect(drawPlays.state().phase.kind).toBe('RESULT')
  vi.advanceTimersByTime(350)
  expect(drawPlays.playedIds()).toContain('announcer/draw')
  drawPlays.release()

  const drawCancelled = await sampledPlayback({ ...config(), roundMs: 20 })
  drawCancelled.context.currentTime = 6
  drawCancelled.step(20)
  drawCancelled.context.currentTime = 8
  drawCancelled.step(1200)
  expect(drawCancelled.state().phase.kind).toBe('RESULT')
  drawCancelled.sound.stopBattleAudio()
  vi.advanceTimersByTime(500)
  expect(drawCancelled.playedIds()).not.toContain('announcer/draw')
  drawCancelled.release()

  // Voice switch disabled prevents announcer & ult voice while allowing SFX
  const mutedVoice = await sampledPlayback()
  mutedVoice.sound.configure({ voice: false })
  charge(mutedVoice)
  mutedVoice.context.bufferSources.length = 0
  mutedVoice.runtime.ult('P1')
  mutedVoice.step()
  expect(mutedVoice.playedIds()).not.toContain('ult/astra')
  expect(mutedVoice.playedIds()).toContain('sfx/ult_blast')
  mutedVoice.release()
})

test('announcer single-channel interrupts lower-priority callout with KO and prevents lower-priority from cutting off higher-priority', async () => {
  const game = await sampledPlayback({ ...config(), maxHp: 220 })
  // Break P2 shield on hit 1, then hit 2, then hit 3 (TRIPLE + KO on same step -> KO interrupts or takes precedence)
  game.answer('P1', true)
  game.step(160)
  game.answer('P1', true)
  game.step(160)
  game.context.bufferSources.length = 0
  game.context.currentTime = 10
  game.answer('P1', true)
  game.step()
  expect(game.state().phase.kind).toBe('KO_SLOWMO')
  const tripleSrc = game.context.bufferSources.find((s) => s.buffer?.id === 'announcer/triple')
  const koSrc = game.context.bufferSources.find((s) => s.buffer?.id === 'announcer/ko')
  expect(koSrc).toBeDefined()
  if (tripleSrc) {
    expect(tripleSrc.stopped).toBe(true)
  }
  expect(koSrc?.stopped).toBe(false)
  game.release()
})

test('KO_SLOWMO and TIME_OVER stop any still-playing ultVoice so ult lines never overlap KO/TIME_OVER', async () => {
  // Case 1: Ult finishes opponent -> KO_SLOWMO stops active ult/astra immediately
  const koGame = await sampledPlayback({ ...config(), maxHp: 400 })
  charge(koGame)
  koGame.context.bufferSources.length = 0
  koGame.context.currentTime = 10
  koGame.runtime.ult('P1')
  koGame.step()
  const ultSrc = koGame.context.bufferSources.find((s) => s.buffer?.id === 'ult/astra')!
  expect(ultSrc).toBeDefined()
  expect(ultSrc.stopped).toBe(false)
  // Finish cutscene -> KO_SLOWMO triggers
  koGame.context.currentTime = 10.3
  koGame.step(850)
  expect(koGame.state().phase.kind).toBe('KO_SLOWMO')
  expect(ultSrc.stopped).toBe(true)
  expect(koGame.playedIds()).toContain('announcer/ko')
  koGame.release()

  // Case 2: TIME_OVER stops active ultVoice too
  const timeGame = await sampledPlayback({ ...config(), maxHp: 2000, roundMs: 660 })
  charge(timeGame)
  timeGame.context.bufferSources.length = 0
  timeGame.context.currentTime = 10
  timeGame.runtime.ult('P1')
  timeGame.step()
  const ultTimeSrc = timeGame.context.bufferSources.find((s) => s.buffer?.id === 'ult/astra')!
  expect(ultTimeSrc.stopped).toBe(false)
  timeGame.step(860) // cutscene ends + final tick hits roundMs -> TIME_OVER
  expect(timeGame.state().phase.kind).toBe('TIME_OVER')
  expect(ultTimeSrc.stopped).toBe(true)
  expect(timeGame.playedIds()).toContain('announcer/time_over')
  timeGame.release()
})

test('RESULT plays you_win on PVP win and PVE P1 win, and plays announcer/defeat (never you_win) when PVE player loses to AI without interrupting or re-triggering', async () => {
  vi.useFakeTimers()

  expect(resolveResultAnnouncerClip('PVE', 'P2')).toBe('defeat')
  expect(resolveResultAnnouncerClip('PVE', 'P1')).toBe('you_win')
  expect(resolveResultAnnouncerClip('PVP', 'P2')).toBe('you_win')
  expect(resolveResultAnnouncerClip('PVP', 'DRAW')).toBe('draw')
  expect(resolveResultAnnouncerClip('PVE', 'DRAW')).toBe('draw')

  // PVE player loses to AI (P2 wins) -> MUST play announcer/defeat at 350ms, never you_win/draw, and never duplicate
  const pveAiWin = await sampledPlayback({ ...config(), mode: 'PVE', aiDifficulty: 'hard', maxHp: 120, roundMs: 20_000 })
  // Let AI defeat P1 while P1 stays idle
  pveAiWin.step(20_000)
  if (pveAiWin.state().phase.kind === 'KO_SLOWMO' || pveAiWin.state().phase.kind === 'TIME_OVER') {
    pveAiWin.step(1200)
  }
  const pveAiPhase = pveAiWin.state().phase
  expect(pveAiPhase.kind).toBe('RESULT')
  if (pveAiPhase.kind === 'RESULT') {
    expect(pveAiPhase.result.winner).toBe('P2')
  }
  expect(pveAiWin.playedIds()).not.toContain('announcer/defeat')
  vi.advanceTimersByTime(350)
  expect(pveAiWin.playedIds()).toContain('announcer/defeat')
  expect(pveAiWin.playedIds()).not.toContain('announcer/you_win')
  expect(pveAiWin.playedIds()).not.toContain('announcer/draw')
  const defeatSources = pveAiWin.context.bufferSources.filter((s) => s.buffer?.id === 'announcer/defeat')
  expect(defeatSources).toHaveLength(1)
  expect(defeatSources[0]?.stopped).toBe(false)
  // Continuing frames during RESULT (e.g. while skipping MvpSplash into ResultPage) must not interrupt or replay defeat
  pveAiWin.context.currentTime = 22
  pveAiWin.frame()
  vi.advanceTimersByTime(1500)
  expect(pveAiWin.context.bufferSources.filter((s) => s.buffer?.id === 'announcer/defeat')).toHaveLength(1)
  expect(defeatSources[0]?.stopped).toBe(false)
  expect(pveAiWin.bgm.gain.targets.at(-1)?.value).toBeCloseTo(0.15, 2)
  // Leaving ResultPage / stopBattleAudio cleanly stops announcer and BGM
  pveAiWin.sound.stopBattleAudio()
  expect(defeatSources[0]?.stopped).toBe(true)
  pveAiWin.release()

  // PVE player wins (P1 wins) -> MUST play announcer/you_win
  const pvePlayerWin = await sampledPlayback({ ...config(), mode: 'PVE', aiDifficulty: 'easy', maxHp: 120, roundMs: 20_000 })
  for (let i = 0; i < 4 && pvePlayerWin.state().phase.kind === 'FIGHTING'; i++) {
    pvePlayerWin.answer('P1', true)
    pvePlayerWin.step(160)
  }
  expect(pvePlayerWin.state().phase.kind).toBe('KO_SLOWMO')
  pvePlayerWin.context.currentTime = 20
  pvePlayerWin.step(1200)
  expect(pvePlayerWin.state().phase.kind).toBe('RESULT')
  vi.advanceTimersByTime(350)
  expect(pvePlayerWin.playedIds()).toContain('announcer/you_win')
  expect(pvePlayerWin.playedIds()).not.toContain('announcer/defeat')
  pvePlayerWin.release()

  // PVP P2 wins -> MUST play announcer/you_win (never defeat)
  const pvpP2Win = await sampledPlayback({ ...config(), mode: 'PVP', maxHp: 120, roundMs: 20_000 })
  for (let i = 0; i < 4 && pvpP2Win.state().phase.kind === 'FIGHTING'; i++) {
    pvpP2Win.answer('P2', true)
    pvpP2Win.step(160)
  }
  expect(pvpP2Win.state().phase.kind).toBe('KO_SLOWMO')
  pvpP2Win.context.currentTime = 20
  pvpP2Win.step(1200)
  expect(pvpP2Win.state().phase.kind).toBe('RESULT')
  vi.advanceTimersByTime(350)
  expect(pvpP2Win.playedIds()).toContain('announcer/you_win')
  expect(pvpP2Win.playedIds()).not.toContain('announcer/defeat')
  pvpP2Win.release()
})

test('unlock falls back when createDynamicsCompressor is missing and rolls back half-constructed context on init error', () => {
  // Case A: no createDynamicsCompressor -> master connects directly to destination
  class NoCompressorContext extends ContextStub {
    override createDynamicsCompressor = undefined as unknown as () => CompressorStub
  }
  const noCompCtx = new NoCompressorContext()
  const listenersA = new Map<string, (event: { isTrusted: boolean }) => void>()
  vi.stubGlobal('window', {
    AudioContext: function () { return noCompCtx },
    addEventListener: (type: string, listener: (event: { isTrusted: boolean }) => void) => listenersA.set(type, listener),
    removeEventListener: (type: string) => listenersA.delete(type),
  })
  vi.stubGlobal('KeyboardEvent', class {})
  const soundA = new AudioEngine({ inlineAssets: null })
  const relA = soundA.connect(vi.fn())
  expect(() => listenersA.get('pointerdown')?.({ isTrusted: true })).not.toThrow()
  expect(noCompCtx.gains[0]?.destination).toBe(noCompCtx.destination)
  relA()

  // Case B: first gesture throws halfway through AudioContext setup -> rolls back so second gesture succeeds
  let attempt = 0
  const goodCtx = new ContextStub()
  const badCtx = new ContextStub()
  badCtx.createGain = () => { throw new Error('Transient AudioNode error') }
  const listenersB = new Map<string, (event: { isTrusted: boolean }) => void>()
  vi.stubGlobal('window', {
    AudioContext: function () { return ++attempt === 1 ? badCtx : goodCtx },
    addEventListener: (type: string, listener: (event: { isTrusted: boolean }) => void) => listenersB.set(type, listener),
    removeEventListener: (type: string) => listenersB.delete(type),
  })
  const soundB = new AudioEngine({ inlineAssets: null })
  const relB = soundB.connect(vi.fn())
  listenersB.get('pointerdown')?.({ isTrusted: true })
  expect(badCtx.close).toHaveBeenCalledOnce()
  listenersB.get('pointerdown')?.({ isTrusted: true })
  expect(goodCtx.resume).toHaveBeenCalledOnce()
  expect(goodCtx.gains).toHaveLength(5)
  relB()
})

test('accumulates BGM offset accurately across playbackRate changes before pause/resume', async () => {
  const game = await sampledPlayback({ ...config(), maxHp: 280, roundMs: 90_000 })
  // Start BGM at t=0, rate=1.0 (buffer duration = 20s)
  game.context.currentTime = 0
  game.frame()
  const firstBgm = game.context.bufferSources.find((s) => s.buffer?.id === 'bgm_battle')!
  expect(firstBgm.start).toHaveBeenCalledWith(0, 0)

  // Drop P2 HP <= 25% and switch to urgent rate (1.08) at t=10 -> accumulated offset should be 10s
  for (let i = 0; i < 3; i++) { game.answer('P1', true); game.step(160) }
  game.context.currentTime = 10
  game.frame()
  expect(firstBgm.playbackRate.value).toBeCloseTo(1.08, 3)

  // Pause at t=15 -> 5s at 1.08x = 5.4s -> total offset = 15.4s (NOT 15 * 1.08 = 16.2s!)
  game.context.currentTime = 15
  game.runtime.pause()
  game.runtime.resume()
  game.context.currentTime = 16
  game.frame()
  const resumedBgm = game.context.bufferSources.filter((s) => s.buffer?.id === 'bgm_battle').at(-1)!
  expect(resumedBgm.start).toHaveBeenCalledTimes(1)
  const resumedOffset = resumedBgm.start.mock.calls[0]?.[1]
  expect(resumedOffset).toBeCloseTo(15.4, 3)
  game.release()
})

test('preload aborts hung fetches via timeout and retries only missing clips on subsequent gesture', async () => {
  vi.useFakeTimers()
  const ctx = new SampleContextStub()
  const listeners = new Map<string, (event: { isTrusted: boolean }) => void>()
  vi.stubGlobal('window', {
    AudioContext: function () { return ctx },
    addEventListener: (type: string, listener: (event: { isTrusted: boolean }) => void) => listeners.set(type, listener),
    removeEventListener: (type: string) => listeners.delete(type),
  })
  vi.stubGlobal('KeyboardEvent', class {})

  let failFirstClip = true
  const fetchedUrls: string[] = []
  vi.stubGlobal('fetch', (url: string, init?: { signal?: AbortSignal }) => {
    fetchedUrls.push(url)
    const id = url.replace(/^.*assets\/audio\//, '').replace(/\.mp3$/, '')
    if (failFirstClip && id === 'bgm_battle') {
      // Simulate a hung request that only settles when AbortController times out
      return new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('Aborted')))
      })
    }
    const bytes = new TextEncoder().encode(id)
    return Promise.resolve({
      ok: true,
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    })
  })

  const sound = new AudioEngine({ inlineAssets: null, fetchTimeoutMs: 50 })
  const release = sound.connect(vi.fn())
  listeners.get('pointerdown')?.({ isTrusted: true })

  // Advance timers so bgm_battle hits timeout while the other 31 clips decode cleanly
  const firstPreload = sound.preload()
  await vi.advanceTimersByTimeAsync(100)
  await firstPreload
  expect(sound.getLoadedClipCount()).toBe(31)
  expect(sound.isClipLoaded('bgm_battle')).toBe(false)

  // Recover network and fire a second gesture -> retries ONLY the 1 missing clip (bgm_battle)
  failFirstClip = false
  fetchedUrls.length = 0
  listeners.get('pointerdown')?.({ isTrusted: true })
  await sound.preload()
  expect(sound.getLoadedClipCount()).toBe(32)
  expect(sound.isClipLoaded('bgm_battle')).toBe(true)
  expect(fetchedUrls).toHaveLength(1)
  expect(fetchedUrls[0]).toContain('bgm_battle.mp3')
  release()
})

test('ULT_READY plays sfx/ult_charge + announcer/ult_ready, respects voice toggle & priority, and ULT_EXPIRED plays sfx/ult_expire with synth fallback', async () => {
  // Sampled playback: ULT_READY triggers both sfx/ult_charge and announcer/ult_ready
  const game = await sampledPlayback({ ...config(), maxHp: 2000 })
  for (let i = 0; i < 3; i++) { game.answer('P1', true); game.step(160) }
  game.context.bufferSources.length = 0
  game.context.currentTime = 10
  game.answer('P1', true)
  game.step(10)
  expect(game.playedIds()).toContain('sfx/ult_charge')
  expect(game.playedIds()).toContain('announcer/ult_ready')

  // Let 5s window expire -> plays sfx/ult_expire and clears charge
  game.context.bufferSources.length = 0
  game.context.currentTime = 15
  game.step(5000)
  expect(game.state().fighters.P1.charge).toBe(0)
  expect(game.playedIds()).toContain('sfx/ult_expire')
  game.release()

  // Voice disabled -> plays sfx/ult_charge but suppresses announcer/ult_ready
  const voiceOff = await sampledPlayback({ ...config(), maxHp: 2000 })
  voiceOff.sound.configure({ voice: false })
  for (let i = 0; i < 3; i++) { voiceOff.answer('P1', true); voiceOff.step(160) }
  voiceOff.context.bufferSources.length = 0
  voiceOff.context.currentTime = 10
  voiceOff.answer('P1', true)
  voiceOff.step(10)
  expect(voiceOff.playedIds()).toContain('sfx/ult_charge')
  expect(voiceOff.playedIds()).not.toContain('announcer/ult_ready')
  voiceOff.release()

  // Higher-priority KO on same step interrupts announcer/ult_ready
  const koSameStep = await sampledPlayback({ ...config(), maxHp: 250 })
  for (let i = 0; i < 3; i++) { koSameStep.answer('P1', true); koSameStep.step(160) }
  koSameStep.context.bufferSources.length = 0
  koSameStep.context.currentTime = 10
  koSameStep.answer('P1', true)
  koSameStep.step(10)
  expect(koSameStep.state().phase.kind).toBe('KO_SLOWMO')
  const ultReadySrc = koSameStep.context.bufferSources.find((s) => s.buffer?.id === 'announcer/ult_ready')
  const koSrc = koSameStep.context.bufferSources.find((s) => s.buffer?.id === 'announcer/ko')
  expect(koSrc).toBeDefined()
  expect(koSrc?.stopped).toBe(false)
  if (ultReadySrc) expect(ultReadySrc.stopped).toBe(true)
  koSameStep.release()

  // Synth fallback when MP3 buffers are not decoded -> ULT_EXPIRED plays descending synth expire tone
  const synth = playback({ ...config(), maxHp: 2000 })
  for (let i = 0; i < 4; i++) { synth.answer('P1', true); synth.step(i === 3 ? 10 : 160) }
  synth.step(4990)
  const oscBeforeExpire = synth.context.oscillators.length
  synth.step(10)
  expect(synth.state().fighters.P1.charge).toBe(0)
  const expireOscs = synth.context.oscillators.slice(oscBeforeExpire)
  expect(expireOscs.some((osc) => osc.frequency.setValueAtTime.mock.calls.some(([hz]) => hz === 420))).toBe(true)
  synth.release()
})

test('last 1.5s ult urgent pulse plays for human side, skips PVE AI, and stops immediately on pause/cast/expire/mute', async () => {
  // PVP / P1 urgent pulse ticks at 1500, 1200, 900, 600, 300ms and stops cleanly on pause & cast
  const game = await sampledPlayback({ ...config(), maxHp: 2000 })
  for (let i = 0; i < 4; i++) { game.answer('P1', true); game.step(i === 3 ? 10 : 160) }

  // Before 1.5s threshold (3490ms elapsed -> 1510ms remaining): zero pulse oscillators
  game.context.oscillators.length = 0
  game.step(3490)
  expect(game.context.oscillators).toHaveLength(0)

  // Step 10ms -> 1500ms remaining -> triggers first urgent pulse pair (triangle + sine)
  game.step(10)
  expect(game.context.oscillators.length).toBe(2)
  const firstPulseOscs = [...game.context.oscillators]

  // Pause immediately stops active urgent pulse oscillators and emits zero pulses while paused
  game.runtime.pause()
  expect(firstPulseOscs.every((osc) => osc.stop.mock.calls.length >= 1)).toBe(true)
  const countAtPause = game.context.oscillators.length
  game.step(3000)
  expect(game.context.oscillators.length).toBe(countAtPause)

  // Resume and step to 1200ms -> emits next pulse, then casting ULT immediately stops it
  game.runtime.resume()
  game.step(300)
  expect(game.context.oscillators.length).toBeGreaterThan(countAtPause)
  const preCastOsc = game.context.oscillators.at(-1)!
  game.runtime.ult('P1')
  game.step(10)
  expect(game.state().phase.kind).toBe('ULT_CUTSCENE')
  expect(preCastOsc.stop.mock.calls.length).toBeGreaterThanOrEqual(1)
  game.release()

  // SFX disabled suppresses urgent pulse completely
  const sfxOff = await sampledPlayback({ ...config(), maxHp: 2000 })
  sfxOff.sound.configure({ sfx: false })
  for (let i = 0; i < 4; i++) { sfxOff.answer('P1', true); sfxOff.step(i === 3 ? 10 : 160) }
  sfxOff.context.oscillators.length = 0
  sfxOff.step(4990)
  expect(sfxOff.context.oscillators).toHaveLength(0)
  sfxOff.release()

  // PVE AI (P2) urgent window does NOT play human urgent pulse ticks
  const pve = await sampledPlayback({ ...config(), mode: 'PVE', aiDifficulty: 'hard', seed: 777, maxHp: 5000, roundMs: null })
  pve.runtime.setTuning({ ultWindowMs: 1200, ultUrgentMs: 1200 })
  // Advance until AI reaches 4/4 charge
  let aiCharged = false
  for (let t = 0; t < 120_000; t += 10) {
    pve.step(10)
    if (pve.state().fighters.P2.charge === 4) {
      aiCharged = true
      break
    }
  }
  expect(aiCharged).toBe(true)
  // Step 10ms so AI_ULT_WARNING fires first, then clear oscillators and step through urgent countdown
  pve.step(10)
  pve.context.oscillators.length = 0
  pve.step(350)
  // Zero urgent pulse oscillators emitted for PVE AI P2
  const pulseOscs = pve.context.oscillators.filter((osc) =>
    osc.frequency.setValueAtTime.mock.calls.some(([hz]) => typeof hz === 'number' && hz >= 920),
  )
  expect(pulseOscs).toHaveLength(0)
  pve.release()
})

test('PVE AI P2 full charge suppresses announcer/ult_ready while PVE P1 and PVP P2 announce it normally', async () => {
  // 1. PVE P2 (AI) reaches 4/4 -> plays sfx/ult_charge but MUST NOT play announcer/ult_ready
  const pve = await sampledPlayback({ ...config(), mode: 'PVE', aiDifficulty: 'hard', seed: 777, maxHp: 5000, roundMs: null })
  let aiReachedFull = false
  for (let t = 0; t < 120_000; t += 10) {
    pve.context.bufferSources.length = 0
    pve.step(10)
    if (pve.state().fighters.P2.charge === 4) {
      aiReachedFull = true
      expect(pve.playedIds()).toContain('sfx/ult_charge')
      expect(pve.playedIds()).not.toContain('announcer/ult_ready')
      break
    }
  }
  expect(aiReachedFull).toBe(true)
  pve.release()

  // 2. PVE P1 (human) reaches 4/4 -> DOES play announcer/ult_ready
  const pvePlayer = await sampledPlayback({ ...config(), mode: 'PVE', aiDifficulty: 'easy', maxHp: 5000 })
  for (let i = 0; i < 3; i++) { pvePlayer.answer('P1', true); pvePlayer.step(160) }
  pvePlayer.context.bufferSources.length = 0
  pvePlayer.context.currentTime = 12
  pvePlayer.answer('P1', true)
  pvePlayer.step(10)
  expect(pvePlayer.playedIds()).toContain('sfx/ult_charge')
  expect(pvePlayer.playedIds()).toContain('announcer/ult_ready')
  pvePlayer.release()

  // 3. PVP P2 (human) reaches 4/4 -> DOES play announcer/ult_ready
  const pvp = await sampledPlayback({ ...config(), mode: 'PVP', maxHp: 5000 })
  for (let i = 0; i < 3; i++) { pvp.answer('P2', true); pvp.step(160) }
  pvp.context.bufferSources.length = 0
  pvp.context.currentTime = 12
  pvp.answer('P2', true)
  pvp.step(10)
  expect(pvp.playedIds()).toContain('sfx/ult_charge')
  expect(pvp.playedIds()).toContain('announcer/ult_ready')
  pvp.release()
})

test('playPreviewClick safely no-ops when context is null/suspended or muted/sfx-off, and plays on sfx bus when running', () => {
  const context = new ContextStub()
  const listeners = new Map<string, (event: { isTrusted: boolean }) => void>()
  vi.stubGlobal('window', {
    AudioContext: function () { return context },
    addEventListener: (type: string, listener: (event: { isTrusted: boolean }) => void) => listeners.set(type, listener),
    removeEventListener: (type: string) => listeners.delete(type),
  })
  vi.stubGlobal('KeyboardEvent', class {})

  const sound = new AudioEngine({ inlineAssets: null })
  const release = sound.connect(vi.fn())

  // 1. Before any user unlock gesture (context === null) -> returns false without throwing
  expect(() => sound.playPreviewClick()).not.toThrow()
  expect(sound.playPreviewClick()).toBe(false)
  expect(context.oscillators).toHaveLength(0)

  // Unlock AudioContext
  listeners.get('pointerdown')?.({ isTrusted: true })
  const sfxBus = context.gains[2]
  if (!sfxBus) throw new Error('SFX bus was not created')

  // 2. Suspended context -> returns false, zero oscillators
  context.state = 'suspended'
  expect(sound.playPreviewClick()).toBe(false)
  expect(context.oscillators).toHaveLength(0)

  // 3. Running + muted -> returns false, zero oscillators
  context.state = 'running'
  sound.configure({ muted: true, sfx: true })
  expect(sound.playPreviewClick()).toBe(false)
  expect(context.oscillators).toHaveLength(0)

  // 4. Running + sfx disabled -> returns false, zero oscillators
  sound.configure({ muted: false, sfx: false })
  expect(sound.playPreviewClick()).toBe(false)
  expect(context.oscillators).toHaveLength(0)

  // 5. Running + unmuted + sfx enabled -> returns true and routes 2 preview tones through the sfx bus
  sound.configure({ muted: false, sfx: true })
  expect(sound.playPreviewClick()).toBe(true)
  const sfxOscs = context.oscillators.filter((osc) => osc.destination?.destination === sfxBus)
  expect(sfxOscs).toHaveLength(2)
  expect(sfxOscs.map((osc) => osc.type)).toEqual(['triangle', 'sine'])
  expect(sfxOscs[0]?.frequency.setValueAtTime).toHaveBeenCalledWith(520, 0)
  expect(sfxOscs[1]?.frequency.setValueAtTime).toHaveBeenCalledWith(1040, 0.025)

  release()
})


test('home gesture unlocks AudioContext with 0 bulk MP3 decodes, and preloadForBattle decodes only active 2 fighters ult + announcer/sfx before bgm', async () => {
  const ctx = new SampleContextStub()
  const decodeOrder: AudioClipId[] = []
  const origDecode = ctx.decodeAudioData
  ctx.decodeAudioData = vi.fn(async (raw: ArrayBuffer) => {
    const res = await origDecode(raw)
    decodeOrder.push(res.id)
    return res
  })

  const listeners = new Map<string, (event: { isTrusted: boolean }) => void>()
  vi.stubGlobal('window', {
    AudioContext: function () { return ctx },
    addEventListener: (type: string, listener: (event: { isTrusted: boolean }) => void) => listeners.set(type, listener),
    removeEventListener: (type: string) => listeners.delete(type),
  })
  vi.stubGlobal('KeyboardEvent', class {})

  const sound = new AudioEngine({ inlineAssets: makeInlineAudioFixture() })
  const release = sound.connect(vi.fn())

  // First gesture on Home page -> unlocks AudioContext, decodes 0 MP3 clips!
  listeners.get('pointerdown')?.({ isTrusted: true })
  await Promise.resolve()
  await Promise.resolve()
  expect(ctx.decodeAudioData).not.toHaveBeenCalled()
  expect(sound.getLoadedClipCount()).toBe(0)

  // Enter battle with astra vs spark -> decodes 16 announcer + 8 sfx + 2 active ults + 1 bgm = 27 clips (skips 4 unused ults)
  await sound.preloadForBattle(['astra', 'spark'])
  expect(sound.getLoadedClipCount()).toBe(27)
  expect(sound.isClipLoaded('ult/astra')).toBe(true)
  expect(sound.isClipLoaded('ult/spark')).toBe(true)
  expect(sound.isClipLoaded('ult/gale')).toBe(false)
  expect(sound.isClipLoaded('ult/ignis')).toBe(false)
  expect(sound.isClipLoaded('ult/aegis')).toBe(false)
  expect(sound.isClipLoaded('ult/zero-x')).toBe(false)
  expect(sound.isClipLoaded('bgm_battle')).toBe(true)
  // bgm_battle is decoded last after priority clips
  expect(decodeOrder.at(-1)).toBe('bgm_battle')

  // Switching to a new matchup only decodes the newly added fighter's ult clip
  await sound.preloadForBattle(['astra', 'gale'])
  expect(sound.getLoadedClipCount()).toBe(28)
  expect(sound.isClipLoaded('ult/gale')).toBe(true)

  release()
})


test('mid-match character swap via preloadForBattle incrementally decodes only the new fighter ult voice and plays it on ULT_START without re-decoding cached clips', async () => {
  const ctx = new SampleContextStub()
  const listeners = new Map<string, (event: { isTrusted: boolean }) => void>()
  vi.stubGlobal('window', {
    AudioContext: function () { return ctx },
    addEventListener: (type: string, listener: (event: { isTrusted: boolean }) => void) => listeners.set(type, listener),
    removeEventListener: (type: string) => listeners.delete(type),
  })
  vi.stubGlobal('KeyboardEvent', class {})

  const sound = new AudioEngine({ inlineAssets: makeInlineAudioFixture() })
  const release = sound.connect(vi.fn())
  listeners.get('pointerdown')?.({ isTrusted: true })

  const game = match({ ...config(), maxHp: 2000 })
  game.runtime.subscribeEvents((events, state) => sound.events(events, state))

  // Initial battle matchup: astra vs spark -> 27 decodes
  await sound.preloadForBattle([game.state().config.fighters.P1.characterId, game.state().config.fighters.P2.characterId])
  expect(ctx.decodeAudioData).toHaveBeenCalledTimes(27)
  expect(sound.isClipLoaded('ult/ignis')).toBe(false)

  // Mid-match TuningDrawer swaps P1 from astra -> ignis
  game.step(INTRO_MS)
  game.runtime.setCharacter('P1', 'ignis')
  expect(game.state().config.fighters.P1.characterId).toBe('ignis')
  await sound.preloadForBattle([game.state().config.fighters.P1.characterId, game.state().config.fighters.P2.characterId])

  // Exactly 1 incremental decode (ult/ignis), 0 redundant decodes for existing 27 clips
  expect(ctx.decodeAudioData).toHaveBeenCalledTimes(28)
  expect(sound.isClipLoaded('ult/ignis')).toBe(true)

  // Swapping back to astra or repeating current pair decodes 0 additional clips
  await sound.preloadForBattle(['astra', 'spark'])
  await sound.preloadForBattle(['ignis', 'spark'])
  expect(ctx.decodeAudioData).toHaveBeenCalledTimes(28)

  // Charge P1 (ignis) to 4/4 and cast ULT -> ult/ignis plays from decoded sample buffer!
  for (let i = 0; i < 4; i++) {
    game.answer('P1', true)
    game.step(160)
  }
  ctx.bufferSources.length = 0
  ctx.currentTime = 12
  game.runtime.ult('P1')
  game.step(10)
  expect(ctx.bufferSources.map((s) => s.buffer?.id)).toContain('ult/ignis')

  release()
})

test('lobby BGM decodes only bgm_lobby on demand, loops and fades in gently', async () => {
  const { sound, context, flush, lobbySources, lobbyGain, release } = lobbyPlayback()
  expect(sound.getLoadedClipCount()).toBe(0)
  sound.startLobbyBgm()
  await flush()

  // Only the single lobby loop is decoded; none of the 31 battle clips are touched.
  expect(sound.getLoadedClipCount()).toBe(1)
  expect(sound.isClipLoaded('bgm_lobby')).toBe(true)
  expect(sound.isClipLoaded('bgm_battle')).toBe(false)
  expect(context.decodeAudioData).toHaveBeenCalledTimes(1)

  const source = lobbySources().at(-1)!
  expect(source.loop).toBe(true)
  expect(source.started).toBe(true)
  expect(source.stopped).toBe(false)
  const gain = lobbyGain()!
  expect(gain.gain.setValueAtTime).toHaveBeenCalledWith(0.0001, 0)
  expect(gain.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.38, 0.15)
  release()
})

test('lobby BGM stops on mute or BGM-off and resumes when re-enabled while still in the lobby', async () => {
  const { sound, flush, lobbySources, release } = lobbyPlayback()
  sound.startLobbyBgm()
  await flush()
  const first = lobbySources().at(-1)!
  expect(first.stopped).toBe(false)

  sound.configure({ muted: true })
  expect(first.stopped).toBe(true)
  expect(lobbySources().filter((source) => !source.stopped)).toHaveLength(0)

  sound.configure({ muted: false })
  await flush()
  const afterUnmute = lobbySources().at(-1)!
  expect(afterUnmute).not.toBe(first)
  expect(afterUnmute.started).toBe(true)

  sound.configure({ bgm: false })
  expect(afterUnmute.stopped).toBe(true)
  sound.configure({ bgm: true })
  await flush()
  expect(lobbySources().filter((source) => !source.stopped)).toHaveLength(1)
  release()
})

test('lobby BGM never stacks with battle audio and stopBattleAudio tears it down', async () => {
  const { sound, context, flush, lobbySources, release } = lobbyPlayback()
  await sound.preloadForBattle(['astra', 'spark'])
  sound.startLobbyBgm()
  await flush()
  const lobby = lobbySources().at(-1)!
  expect(lobby.started).toBe(true)

  const game = match()
  game.step(INTRO_MS)
  game.runtime.subscribeEvents((events, state) => sound.events(events, state))
  sound.frame(0, game.state())

  expect(lobby.stopped).toBe(true)
  expect(lobbySources().filter((source) => source.started && !source.stopped)).toHaveLength(0)
  const battle = context.bufferSources.filter((source) => source.buffer?.id === 'bgm_battle').at(-1)!
  expect(battle.started).toBe(true)
  expect(battle.loop).toBe(true)

  sound.stopBattleAudio()
  expect(battle.stopped).toBe(true)
  release()
})

test('lobby BGM pauses while the page is hidden and resumes when the player returns', async () => {
  const { sound, doc, docListeners, flush, lobbySources, release } = lobbyPlayback()
  sound.startLobbyBgm()
  await flush()
  const first = lobbySources().at(-1)!

  doc.hidden = true
  docListeners.get('visibilitychange')?.()
  expect(first.stopped).toBe(true)

  doc.hidden = false
  docListeners.get('visibilitychange')?.()
  await flush()
  const resumed = lobbySources().at(-1)!
  expect(resumed).not.toBe(first)
  expect(resumed.started).toBe(true)
  release()
})

test('lobby BGM requested before AudioContext unlock starts on the first trusted gesture', async () => {
  const context = new SampleContextStub()
  const listeners = new Map<string, (event: { isTrusted: boolean }) => void>()
  vi.stubGlobal('window', {
    AudioContext: function () { return context },
    addEventListener: (type: string, listener: (event: { isTrusted: boolean }) => void) => listeners.set(type, listener),
    removeEventListener: (type: string) => listeners.delete(type),
  })
  vi.stubGlobal('KeyboardEvent', class {})
  const sound = new AudioEngine({ inlineAssets: makeInlineAudioFixture() })
  const release = sound.connect(vi.fn())

  sound.startLobbyBgm()
  expect(context.decodeAudioData).not.toHaveBeenCalled()

  listeners.get('pointerdown')?.({ isTrusted: true })
  for (let i = 0; i < 10; i++) await Promise.resolve()
  expect(sound.isClipLoaded('bgm_lobby')).toBe(true)
  const lobby = context.bufferSources.filter((source) => source.buffer?.id === 'bgm_lobby').at(-1)!
  expect(lobby.started).toBe(true)
  release()
})
