// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { getStagePerfBudget } from '../config/perfMode'
import type { ResolvedPerfMode } from '../config/perfMode'
import { STAGE } from '../config/tuning'
import type { Tuning } from '../config/tuning'
import { CHARACTERS, POSES, spriteUrl } from '../data/characters'
import type { Pose } from '../data/characters'
import { getIntroBeat } from '../engine/battleEngine'
import { SIDES, otherSide } from '../engine/battleTypes'
import type { BattleEvent, BattleState, CharacterId, HitKind, Side } from '../engine/battleTypes'
import { spriteLayout, stageGeometry } from './spriteLayout'
import type { SpriteMetrics } from './spriteLayout'
import { drawBursts } from './vfxEffects'
import type { Burst } from './vfxEffects'

type Action = { pose: 'attack' | 'hurt'; start: number; tuning: Tuning }
type Impact = {
  event: Extract<BattleEvent, { type: 'HIT' }>
  id: CharacterId
  at: number
}
type Shake = { from: number; until: number; side: Side; strength: number }
type Popup = {
  text: string
  detail: string
  fill: string
  detailFill: string
  start: number
  side: Side
}
type ActorState = {
  action: Action | null
  flashUntil: number
  lastX: number
}

const clamp = (n: number) => Math.max(0, Math.min(n, 1))
const easeOut = (p: number) => 1 - (1 - clamp(p)) ** 3
const facing = (side: Side) => (side === 'P1' ? 1 : -1)
const baseX = (side: Side) => (side === 'P1' ? STAGE.leftX : STAGE.rightX)
const spriteKey = (id: CharacterId, pose: Pose) => `${id}/${pose}`

// Module-level cross-match caches so rematches with same fighters are near 0ms.
const spriteCache = new Map<string, HTMLImageElement>()
const inFlightSprites = new Map<string, Promise<HTMLImageElement>>()
const tintedCache = new Map<string, HTMLCanvasElement>()
const whiteCache = new Map<string, HTMLCanvasElement>()

function loadSingleSprite(id: CharacterId, pose: Pose): Promise<HTMLImageElement> {
  const key = spriteKey(id, pose)
  const cached = spriteCache.get(key)
  if (cached) return Promise.resolve(cached)
  const pending = inFlightSprites.get(key)
  if (pending) return pending

  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.decoding = 'async'
    img.src = spriteUrl(id, pose)
    const finish = () => {
      spriteCache.set(key, img)
      inFlightSprites.delete(key)
      resolve(img)
    }
    const fail = (err: unknown) => {
      inFlightSprites.delete(key)
      reject(err instanceof Error ? err : new Error(`Failed to load sprite ${key}`))
    }
    if (typeof img.decode === 'function') {
      img.decode().then(finish, () => {
        if (img.complete && img.naturalWidth > 0) finish()
        else fail(new Error(`Decode failed for ${key}`))
      })
    } else {
      img.onload = finish
      img.onerror = fail
    }
  })

  inFlightSprites.set(key, promise)
  return promise
}

export async function preloadCharacterSprites(ids: readonly CharacterId[], signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted()
  const unique = new Set<CharacterId>(ids)
  const tasks: Promise<HTMLImageElement>[] = []
  for (const id of unique) {
    for (const pose of POSES) {
      const key = spriteKey(id, pose)
      if (!spriteCache.has(key)) {
        tasks.push(loadSingleSprite(id, pose))
      }
    }
  }
  if (tasks.length === 0) return
  if (!signal) {
    await Promise.all(tasks)
    return
  }
  await new Promise<void>((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
    if (signal.aborted) {
      onAbort()
      return
    }
    signal.addEventListener('abort', onAbort, { once: true })
    Promise.all(tasks).then(
      () => {
        signal.removeEventListener('abort', onAbort)
        resolve()
      },
      (err) => {
        signal.removeEventListener('abort', onAbort)
        reject(err)
      },
    )
  })
}

export const OFFSCREEN_CACHE_LIMIT = 12

function lruGet(cache: Map<string, HTMLCanvasElement>, key: string): HTMLCanvasElement | undefined {
  const hit = cache.get(key)
  if (!hit) return undefined
  cache.delete(key)
  cache.set(key, hit)
  return hit
}

function lruSet(cache: Map<string, HTMLCanvasElement>, key: string, canvas: HTMLCanvasElement): void {
  if (cache.has(key)) {
    cache.delete(key)
  } else if (cache.size >= OFFSCREEN_CACHE_LIMIT) {
    const oldestKey = cache.keys().next().value
    if (oldestKey !== undefined) {
      const oldest = cache.get(oldestKey)
      cache.delete(oldestKey)
      if (oldest) {
        oldest.width = 0
        oldest.height = 0
      }
    }
  }
  cache.set(key, canvas)
}

export function getCachedSpriteCount(): number {
  return spriteCache.size
}

export function getOffscreenCacheCounts(): { tinted: number; white: number } {
  return { tinted: tintedCache.size, white: whiteCache.size }
}

export function clearSpriteCachesForTesting(): void {
  spriteCache.clear()
  inFlightSprites.clear()
  for (const canvas of tintedCache.values()) {
    canvas.width = 0
    canvas.height = 0
  }
  for (const canvas of whiteCache.values()) {
    canvas.width = 0
    canvas.height = 0
  }
  tintedCache.clear()
  whiteCache.clear()
}

export function getTintedSprite(key: string, img: HTMLImageElement, color: string): HTMLCanvasElement | HTMLImageElement {
  const cacheKey = `${key}#${color}`
  const cached = lruGet(tintedCache, cacheKey)
  if (cached) return cached
  const w = img.naturalWidth || img.width
  const h = img.naturalHeight || img.height
  if (w <= 0 || h <= 0) return img
  const off = document.createElement('canvas')
  off.width = w
  off.height = h
  const octx = off.getContext('2d')
  if (!octx) return img
  // Replicate multiplicative RGB tint while preserving original alpha channel.
  octx.drawImage(img, 0, 0, w, h)
  octx.globalCompositeOperation = 'multiply'
  octx.fillStyle = color
  octx.fillRect(0, 0, w, h)
  octx.globalCompositeOperation = 'destination-in'
  octx.drawImage(img, 0, 0, w, h)
  octx.globalCompositeOperation = 'source-over'
  lruSet(tintedCache, cacheKey, off)
  return off
}

export function getWhiteFlashSprite(key: string, img: HTMLImageElement): HTMLCanvasElement | HTMLImageElement {
  const cached = lruGet(whiteCache, key)
  if (cached) return cached
  const w = img.naturalWidth || img.width
  const h = img.naturalHeight || img.height
  if (w <= 0 || h <= 0) return img
  const off = document.createElement('canvas')
  off.width = w
  off.height = h
  const octx = off.getContext('2d')
  if (!octx) return img
  octx.drawImage(img, 0, 0, w, h)
  octx.globalCompositeOperation = 'source-in'
  octx.fillStyle = '#FFFFFF'
  octx.fillRect(0, 0, w, h)
  octx.globalCompositeOperation = 'source-over'
  lruSet(whiteCache, key, off)
  return off
}

function effects(kind: HitKind, tuning: Tuning) {
  if (kind === 'ULT') return { stop: tuning.hitstopUltMs, shake: tuning.shakeUlt }
  if (kind === 'TRIPLE') return { stop: tuning.hitstopTripleMs, shake: tuning.shakeTriple }
  return { stop: tuning.hitstopNormalMs, shake: tuning.shakeNormal }
}

export interface CanvasStageHandle {
  draw: (now: number, state: BattleState) => void
  events: (batch: readonly BattleEvent[], state: BattleState) => void
  setPerfMode: (mode: ResolvedPerfMode) => void
  dispose: () => void
}

export async function openCanvasStage(
  host: HTMLElement,
  metrics: SpriteMetrics,
  initialFighters: readonly [CharacterId, CharacterId],
  initialPerfMode: ResolvedPerfMode,
  signal: AbortSignal,
): Promise<CanvasStageHandle> {
  signal.throwIfAborted()
  await preloadCharacterSprites(initialFighters, signal)
  signal.throwIfAborted()

  const canvas = document.createElement('canvas')
  canvas.setAttribute('aria-hidden', 'true')
  canvas.style.display = 'block'
  canvas.style.width = '100%'
  canvas.style.height = '100%'
  const rawCtx = canvas.getContext('2d', { alpha: true })
  if (!rawCtx) {
    throw new Error('Canvas 2D context unavailable')
  }
  const ctx: CanvasRenderingContext2D = rawCtx

  const reducedMotion = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : ({ matches: false } as MediaQueryList)

  let perfMode: ResolvedPerfMode = initialPerfMode
  let disposed = false
  let dirty = true
  let lastRenderedState: BattleState | null = null
  let resultSettled = false

  const bounds = host.getBoundingClientRect()
  let width = Math.round(bounds.width)
  let height = Math.round(bounds.height)
  let currentDpr = 1
  let needsResize = true

  let time = 0
  let motionTime = 0
  let previousFrame: number | null = null
  let freezeUntil = 0
  let matchId = ''
  let fightShakeRoundKey = ''

  const impacts: Impact[] = []
  const bursts: Burst[] = []
  const shakes: Shake[] = []
  const loadingChars = new Set<CharacterId>()
  const actors: Record<Side, ActorState> = {
    P1: { action: null, flashUntil: 0, lastX: 0 },
    P2: { action: null, flashUntil: 0, lastX: 0 },
  }
  const popups: Popup[] = Array.from({ length: 16 }, () => ({
    text: '',
    detail: '',
    fill: '#FDE047',
    detailFill: '#FDE047',
    start: -Infinity,
    side: 'P1',
  }))

  host.append(canvas)

  const observer = typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver(([entry]) => {
      if (!entry) return
      const nextW = Math.round(entry.contentRect.width)
      const nextH = Math.round(entry.contentRect.height)
      if (nextW !== width || nextH !== height) {
        width = nextW
        height = nextH
        needsResize = true
        dirty = true
        resultSettled = false
      }
    })
    : undefined
  observer?.observe(host)

  function applyResize() {
    if (width <= 0 || height <= 0) return
    const { maxDpr } = getStagePerfBudget(perfMode)
    const rawDpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1
    currentDpr = Math.min(rawDpr, maxDpr, STAGE.maxRenderWidth / width, STAGE.maxRenderHeight / height)
    const targetW = Math.max(1, Math.round(width * currentDpr))
    const targetH = Math.max(1, Math.round(height * currentDpr))
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW
      canvas.height = targetH
    }
    needsResize = false
  }

  applyResize()

  function ensureCharacterLoaded(id: CharacterId) {
    if (loadingChars.has(id)) return
    let missing = false
    for (const pose of POSES) {
      if (!spriteCache.has(spriteKey(id, pose))) {
        missing = true
        break
      }
    }
    if (!missing) return
    loadingChars.add(id)
    void preloadCharacterSprites([id]).then(() => {
      loadingChars.delete(id)
      if (!disposed) {
        dirty = true
        resultSettled = false
      }
    }, () => {
      loadingChars.delete(id)
    })
  }

  function clearMatch(id: string) {
    matchId = id
    fightShakeRoundKey = ''
    impacts.length = 0
    bursts.length = 0
    shakes.length = 0
    freezeUntil = 0
    dirty = true
    resultSettled = false
    for (const side of SIDES) {
      actors[side].action = null
      actors[side].flashUntil = 0
    }
    for (let i = 0; i < popups.length; i++) {
      const popup = popups[i]!
      popup.start = -Infinity
      popup.text = ''
      popup.detail = ''
    }
  }

  function events(batch: readonly BattleEvent[], state: BattleState) {
    const roundKey = state.config.matchId + '#r' + state.match.round
    if (roundKey !== matchId) clearMatch(roundKey)
    if (batch.length > 0) {
      dirty = true
      resultSettled = false
    }
    for (let i = 0; i < batch.length; i++) {
      const event = batch[i]!
      if (event.type === 'ANSWER') {
        actors[event.side].action = { pose: event.correct ? 'attack' : 'hurt', start: motionTime, tuning: event.tuning }
      }
      if (event.type === 'HIT') {
        const id = event.characterId
        const delay = event.kind === 'ULT' ? 0 : Math.max(STAGE.impactMs, event.tuning.windupMs)
        impacts.push({ event, id, at: time + delay })
      }
      if (event.type === 'SHIELD_REFORGED') {
        const x = baseX(event.side)
        bursts.push({
          id: state.config.fighters[event.side].characterId,
          kind: 'REFORGE',
          start: time,
          from: x,
          target: x,
          seed: event.eventSeq,
          shield: false,
        })
      }
    }
  }

  function triggerImpact({ event, id }: Impact) {
    const { target, attacker, kind, tuning } = event
    const { stop, shake } = effects(kind, tuning)
    freezeUntil = Math.max(freezeUntil, time + stop)
    actors[target].action = { pose: 'hurt', start: motionTime, tuning }
    actors[target].flashUntil = time + tuning.flashMs
    shakes.push({ from: time, until: time + tuning.shakeMs, side: target, strength: shake })
    bursts.push({
      id,
      kind,
      start: time,
      from: baseX(attacker),
      target: baseX(target),
      shield: event.shieldBroken,
      seed: event.eventSeq,
    })

    let chosen: Popup | null = null
    let oldest = popups[0]!
    for (let i = 0; i < popups.length; i++) {
      const entry = popups[i]!
      if (entry.side === target && time - entry.start < STAGE.damageLabelMs) {
        chosen = entry
        break
      }
      if (entry.start < oldest.start) oldest = entry
    }
    const popup = chosen ?? oldest
    popup.start = time
    popup.side = target
    popup.fill = kind === 'NORMAL' ? '#fff4dc' : '#FDE047'
    const tag = kind === 'TRIPLE' ? 'TRIPLE' : kind === 'ULT' ? '必杀' : ''
    const shield = event.shieldBroken && kind !== 'ULT' ? '格挡 −70%' : ''
    popup.text = '−' + event.hpLost
    popup.detail = tag && shield ? `${tag} · ${shield}` : tag || shield
    popup.detailFill = shield ? '#7dd3fc' : '#FDE047'
  }

  function isActionActive(actor: ActorState, tuning: Tuning): boolean {
    const action = actor.action
    if (!action) return false
    const age = motionTime - action.start
    const settings = action.tuning ?? tuning
    const windup = action.pose === 'attack' ? settings.windupMs : 0
    return age < windup + settings.poseHoldMs + settings.recoveryMs
  }

  function hasActiveTransients(state: BattleState): boolean {
    if (impacts.length > 0 || bursts.length > 0 || shakes.length > 0) return true
    for (let i = 0; i < popups.length; i++) {
      if (time - popups[i]!.start < STAGE.damageLabelMs) return true
    }
    for (const side of SIDES) {
      const actor = actors[side]
      if (time < actor.flashUntil) return true
      if (isActionActive(actor, state.tuning)) return true
    }
    return false
  }

  function drawSpriteTransformed(
    context: CanvasRenderingContext2D,
    source: HTMLImageElement | HTMLCanvasElement,
    x: number,
    y: number,
    anchorX: number,
    anchorY: number,
    scaleX: number,
    scaleY: number,
    rotation: number,
    alpha: number,
  ) {
    const w = 'naturalWidth' in source ? (source.naturalWidth || source.width) : source.width
    const h = 'naturalHeight' in source ? (source.naturalHeight || source.height) : source.height
    if (w <= 0 || h <= 0 || alpha <= 0) return
    context.save()
    context.globalAlpha = alpha
    context.translate(x, y)
    if (rotation !== 0) context.rotate(rotation)
    context.scale(scaleX, scaleY)
    context.drawImage(source, -anchorX * w, -anchorY * h, w, h)
    context.restore()
  }

  function drawActor(
    context: CanvasRenderingContext2D,
    state: BattleState,
    side: Side,
    geometry: ReturnType<typeof stageGeometry>,
    motion: number,
    ultProgress: number,
  ) {
    const { floor, actorScale, castLift, fallAngle } = geometry
    const fighter = actors[side]
    const direction = facing(side)
    const { phase, tuning } = state
    const active = phase.kind === 'PAUSED' ? phase.resume : phase
    const ko = state.fighters[side].hp === 0
    const cast = active.kind === 'ULT_CUTSCENE' && active.cast.side === side ? active.cast : null
    const id = cast?.characterId ?? state.config.fighters[side].characterId
    ensureCharacterLoaded(id)
    const profile = metrics[id]
    if (!profile) return
    const { poses, nativeFacingRight } = profile
    const action = fighter.action
    const age = action ? motionTime - action.start : Infinity
    const settings = action?.tuning ?? tuning
    const windup = action?.pose === 'attack' ? settings.windupMs : 0
    const poseDuration = windup + settings.poseHoldMs
    const recovery = clamp((age - poseDuration) / settings.recoveryMs)
    let pose: Pose = age < windup ? 'idle' : age < poseDuration ? action!.pose : 'idle'
    const blow = action?.pose === 'attack'
    const drive = age < windup
      ? -Math.sin(clamp(age / Math.max(1, windup)) * Math.PI / 2) * 0.18
      : age < poseDuration
        ? easeOut((age - windup) / 82)
        : Math.cos(recovery * Math.PI * 2) * (1 - recovery) ** 2
    let offset = age < poseDuration + settings.recoveryMs
      ? direction * drive * width * (blow ? settings.lungeRatio : -0.045) * motion
      : 0
    let tilt = !blow && age < poseDuration + settings.recoveryMs ? -direction * 0.12 * drive * motion : 0
    let squashX = 1
    let squashY = 1
    if (age < windup) {
      const buildup = easeOut(age / Math.max(1, windup)) * motion
      squashX = 1 + (settings.squashX - 1) * buildup
      squashY = 1 + (settings.squashY - 1) * buildup
    } else if (pose === 'idle' && active.kind !== 'RESULT') {
      squashY += Math.sin(motionTime * (Math.PI * 2) / tuning.breathMs + direction) * tuning.breathAmount * motion
    }
    const introRatio = active.kind === 'INTRO' && active.duration > 0 ? clamp(active.elapsed / active.duration) : 1
    const introDashing = active.kind === 'INTRO' && active.duration > 0 && introRatio < 0.42
    const introDashProgress = introDashing ? clamp(introRatio / 0.42) : 1
    if (active.kind === 'INTRO' && active.duration > 0) {
      if (introRatio < 0.42) {
        const dashEase = 1 - (1 - introDashProgress) ** 3.2
        offset -= direction * width * 0.36 * (1 - dashEase) * motion
        tilt += direction * 0.085 * (1 - introDashProgress) * motion
      } else if (introRatio < 0.56) {
        const landProgress = clamp((introRatio - 0.42) / 0.14)
        const bounce = Math.sin(landProgress * Math.PI * 2) * (1 - landProgress)
        squashX = 1 + 0.11 * bounce * motion
        squashY = 1 - 0.12 * bounce * motion
      }
    }
    if (cast) {
      pose = 'ult'
      offset = direction * Math.sin(ultProgress * Math.PI / 2) * width * 0.17 * motion
    }
    if (ko) {
      pose = 'hurt'
      const fall = phase.kind === 'KO_SLOWMO'
        ? easeOut(phase.elapsed / phase.duration)
        : phase.kind === 'ROUND_OVER'
          ? easeOut(phase.elapsed / Math.max(1, phase.duration * 0.55))
          : 1
      offset = -direction * width * 0.11 * fall * motion
      tilt = -direction * fallAngle * fall * motion
    }

    const key = spriteKey(id, pose)
    const img = spriteCache.get(key)
    const imgHeight = img ? (img.naturalHeight || img.height) : 0
    const layout = spriteLayout(
      poses[pose],
      poses.idle.bodyHeightRatio,
      nativeFacingRight === (side === 'P1'),
      imgHeight,
      actorScale,
    )
    const x = width * baseX(side) + offset
    const y = floor - (cast ? Math.sin(ultProgress * Math.PI) * castLift * motion : 0)
    fighter.lastX = x
    if (!img) return

    const sx = layout.scaleX * squashX
    const sy = layout.scaleY * squashY
    const [ax, ay] = layout.anchor

    // 3-layer themed afterimages (pre-tinted offscreen canvas cached across matches)
    const showGhosts = !ko && (cast || introDashing || (blow && age >= windup && age < poseDuration)) && !reducedMotion.matches
    if (showGhosts) {
      const color = CHARACTERS[id].color
      const tinted = getTintedSprite(key, img, color)
      const trailStep = introDashing ? STAGE.trailSpacing * 1.4 : STAGE.trailSpacing
      const fadeFactor = cast
        ? 1
        : introDashing
          ? Math.max(0.1, 1 - introDashProgress * 0.88)
          : 1 - clamp((age - windup) / settings.poseHoldMs)
      for (let index = STAGE.afterimages - 1; index >= 0; index--) {
        const ghostAlpha = settings.afterimageAlpha * (1 - index / (STAGE.afterimages + 1)) * fadeFactor
        if (ghostAlpha <= 0.005) continue
        const gx = x - direction * (index + 1) * trailStep * actorScale
        const gy = y + index * 2 * actorScale
        drawSpriteTransformed(context, tinted, gx, gy, ax, ay, sx, sy, tilt, ghostAlpha)
      }
    }

    // Main fighter sprite (or cached white hit-flash silhouette)
    const flashed = !reducedMotion.matches && time < fighter.flashUntil
    const mainSource = flashed ? getWhiteFlashSprite(key, img) : img
    drawSpriteTransformed(context, mainSource, x, y, ax, ay, sx, sy, tilt, 1)
  }

  function draw(now: number, state: BattleState) {
    if (disposed || width <= 0 || height <= 0) return

    const roundKey = state.config.matchId + '#r' + state.match.round
    if (roundKey !== matchId) clearMatch(roundKey)

    const isPaused = state.phase.kind === 'PAUSED'
    const isResult = state.phase.kind === 'RESULT'

    // Zero idle redraws in PAUSED when nothing changed.
    if (isPaused && !dirty && !needsResize && state === lastRenderedState) {
      previousFrame = now
      return
    }

    // Zero idle redraws in settled RESULT when all transients finished and nothing changed.
    if (isResult && resultSettled && !dirty && !needsResize && state === lastRenderedState) {
      previousFrame = now
      return
    }

    const was = previousFrame ?? now
    previousFrame = now
    const motion = reducedMotion.matches ? STAGE.motionReduction : 1

    if (!isPaused) {
      const delta = Math.min(40, Math.max(0, now - was))
      const previousTime = time
      time += delta
      motionTime += Math.max(0, time - Math.max(previousTime, freezeUntil))
    }

    if (needsResize) {
      applyResize()
    }

    // In-place compaction of pending impacts (0 per-frame GC allocation).
    if (!isPaused && impacts.length > 0) {
      let write = 0
      for (let i = 0; i < impacts.length; i++) {
        const entry = impacts[i]!
        if (entry.at > time) {
          impacts[write++] = entry
        } else {
          triggerImpact(entry)
        }
      }
      impacts.length = write
    }

    const geometry = stageGeometry(width, height)
    const { scale, floor } = geometry
    const active = isPaused ? state.phase.resume : state.phase
    if (getIntroBeat(state)?.isFight && fightShakeRoundKey !== roundKey) {
      fightShakeRoundKey = roundKey
      shakes.push({ from: time, until: time + 210, side: 'P1', strength: 4.5 })
    }
    const cast = active.kind === 'ULT_CUTSCENE' ? active.cast : null
    const progress = active.kind === 'ULT_CUTSCENE' ? active.elapsed / active.cast.duration : 0
    const zoom = 1 + ((cast?.zoom ?? 1) - 1) * Math.sin(progress * Math.PI * 0.92) * motion

    // In-place compaction of shakes + directional accumulation.
    let shakeP1 = 0
    let shakeP2 = 0
    if (shakes.length > 0) {
      let write = 0
      for (let i = 0; i < shakes.length; i++) {
        const entry = shakes[i]!
        if (entry.until > time) {
          shakes[write++] = entry
          const val = -facing(entry.side) * entry.strength * Math.cos((time - entry.from) * 0.081) *
            (entry.until - time) / (entry.until - entry.from)
          if (entry.side === 'P1') shakeP1 += val
          else shakeP2 += val
        }
      }
      shakes.length = write
    }

    const limit = Math.max(state.tuning.shakeNormal, state.tuning.shakeTriple, state.tuning.shakeUlt)
    const shake = Math.max(-limit, Math.min(limit, shakeP1 + shakeP2))
    const overlap = shakeP1 * shakeP2 < 0
      ? Math.min(limit, Math.abs(shakeP1), Math.abs(shakeP2))
      : 0

    // In-place compaction of bursts.
    if (bursts.length > 0) {
      let write = 0
      for (let i = 0; i < bursts.length; i++) {
        const burst = bursts[i]!
        if (time - burst.start < STAGE.vfxUltMs) {
          bursts[write++] = burst
        }
      }
      bursts.length = write
    }

    // Begin Canvas 2D frame
    ctx.setTransform(currentDpr, 0, 0, currentDpr, 0, 0)
    ctx.clearRect(0, 0, width, height)

    // Scene camera transform (zoom + directional shake)
    ctx.save()
    ctx.translate(
      width / 2 + shake * scale * motion,
      height / 2 + (Math.abs(shake) + overlap) * 0.24 * scale * motion,
    )
    if (zoom !== 1) ctx.scale(zoom, zoom)
    ctx.translate(-width / 2, -height / 2)

    // 1. 4-layer radial-feel ground shadows
    for (const side of SIDES) {
      const color = CHARACTERS[state.config.fighters[side].characterId].color
      const introSlide = active.kind === 'INTRO' && active.duration > 0 && active.elapsed / active.duration < 0.42
        ? -facing(side) * width * 0.36 * (1 - clamp((active.elapsed / active.duration) / 0.42)) ** 3.2 * motion
        : 0
      const cx = baseX(side) * width + introSlide
      const cy = floor + 2 * scale
      ctx.fillStyle = color
      for (let i = 0; i < 4; i++) {
        ctx.beginPath()
        ctx.ellipse(cx, cy, Math.max(0.1, (105 - 15 * i) * scale), Math.max(0.1, (17 - 2 * i) * scale), 0, 0, Math.PI * 2)
        ctx.globalAlpha = 0.055 + i * 0.018
        ctx.fill()
      }
    }

    // 2. Ult cutscene dimmer (behind fighters, matches PixiJS z-order)
    const fade = cast ? easeOut(progress * 4) : 0
    if (cast && fade > 0) {
      ctx.globalAlpha = fade * 0.4
      ctx.fillStyle = '#030409'
      ctx.fillRect(-width, -height, width * 3, height * 3)
    }

    // 3. Fighters + afterimages + hit-flash
    for (const side of SIDES) {
      drawActor(ctx, state, side, geometry, motion, progress)
    }

    // 4. Character-specific VFX bursts & particles
    const { particleBudget } = getStagePerfBudget(perfMode)
    drawBursts(ctx, bursts, time, width, floor, scale, reducedMotion.matches, particleBudget)

    // 5. Ult 3-layer pulsing aura rings
    if (cast && fade > 0) {
      const color = CHARACTERS[cast.characterId].color
      const ax = actors[cast.side].lastX || width * baseX(cast.side)
      const ay = floor - 90 * scale
      ctx.strokeStyle = color
      for (let i = 0; i < 3; i++) {
        const radius = (34 + ((progress * 2 + i / 3) % 1) * 96) * scale
        ctx.beginPath()
        ctx.arc(ax, ay, Math.max(0.1, radius), 0, Math.PI * 2)
        ctx.lineWidth = (4 - i) * scale
        ctx.globalAlpha = fade * (0.32 + 0.12 * i)
        ctx.stroke()
      }
    }

    ctx.restore()

    // 6. 16-slot floating damage popups (un-zoomed screen space)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    for (let i = 0; i < popups.length; i++) {
      const popup = popups[i]!
      const age = (time - popup.start) / STAGE.damageLabelMs
      if (age < 0 || age >= 1 || !popup.text) continue
      const alpha = Math.min(1, (1 - age) * 2.5)
      const px = baseX(popup.side) * width - facing(otherSide(popup.side)) * 112 * scale
      const py = height * 0.27 - age * 42 * scale * motion
      const labelScale = scale * (1 + Math.sin(age * Math.PI * 5) * (1 - age) * 0.19 * motion)

      ctx.save()
      ctx.globalAlpha = alpha
      ctx.translate(px, py)
      ctx.scale(labelScale, labelScale)
      ctx.font = 'italic 900 42px Impact, "Arial Narrow", sans-serif'
      ctx.lineWidth = 5
      ctx.strokeStyle = '#401219'
      ctx.strokeText(popup.text, 0, 0)
      ctx.fillStyle = popup.fill
      ctx.fillText(popup.text, 0, 0)
      ctx.restore()

      if (popup.detail) {
        ctx.save()
        ctx.globalAlpha = alpha
        ctx.translate(px, py - 30 * scale)
        ctx.scale(scale, scale)
        ctx.font = '900 14px system-ui, sans-serif'
        ctx.lineWidth = 3
        ctx.strokeStyle = '#111520'
        ctx.strokeText(popup.detail, 0, 0)
        ctx.fillStyle = popup.detailFill
        ctx.fillText(popup.detail, 0, 0)
        ctx.restore()
      }
    }

    ctx.globalAlpha = 1
    dirty = false
    lastRenderedState = state
    if (isResult && !hasActiveTransients(state)) {
      resultSettled = true
    } else if (!isResult) {
      resultSettled = false
    }
  }

  function setPerfMode(nextMode: ResolvedPerfMode) {
    if (perfMode === nextMode) return
    perfMode = nextMode
    needsResize = true
    dirty = true
    resultSettled = false
  }

  function dispose() {
    if (disposed) return
    disposed = true
    observer?.disconnect()
    canvas.remove()
  }

  return { draw, events, setPerfMode, dispose }
}
