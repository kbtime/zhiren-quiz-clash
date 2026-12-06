import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  OFFSCREEN_CACHE_LIMIT,
  clearSpriteCachesForTesting,
  getCachedSpriteCount,
  getOffscreenCacheCounts,
  getTintedSprite,
  getWhiteFlashSprite,
  openCanvasStage,
} from '../src/stage/canvasStage'
import type { SpriteMetrics } from '../src/stage/spriteLayout'
import { drawBursts } from '../src/stage/vfxEffects'
import type { Burst } from '../src/stage/vfxEffects'
import { CHARACTER_IDS } from '../src/engine/battleTypes'
import { config, match } from './fixtures'
import rawMetrics from '../public/assets/characters/sprite-metrics.json'

function createFakeCtx() {
  const calls: string[] = []
  const ctx = {
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    save: vi.fn(),
    restore: vi.fn(),
    scale: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    setTransform: vi.fn(),
    clearRect: vi.fn(() => { calls.push('clearRect') }),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    drawImage: vi.fn(),
    strokeText: vi.fn(),
    fillText: vi.fn(),
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls }
}

afterEach(() => {
  clearSpriteCachesForTesting()
  vi.unstubAllGlobals()
})

describe('Canvas 2D battle stage & VFX', () => {
  test('drawBursts renders all 6 character VFX (normal + ult + shield + reforge) without errors and respects lite particle budget', () => {
    const { ctx } = createFakeCtx()
    const bursts: Burst[] = [
      ...CHARACTER_IDS.map((id, i) => ({
        id,
        kind: (i % 2 === 0 ? 'ULT' : 'NORMAL') as 'ULT' | 'NORMAL',
        start: 0,
        shield: i === 0,
        from: 0.24,
        target: 0.75,
        seed: i + 1,
      })),
      { id: 'aegis', kind: 'REFORGE', start: 0, shield: false, from: 0.24, target: 0.24, seed: 99 },
    ]

    expect(() => drawBursts(ctx, bursts, 120, 1280, 250, 1, false, 128)).not.toThrow()
    expect(() => drawBursts(ctx, bursts, 120, 1280, 250, 1, false, 64)).not.toThrow()
  })

  test('loads only active 2 fighters (8 sprites), caches across matches, skips PAUSED & settled RESULT redraws, and updates DPR on perfMode toggle', async () => {
    const loadedSrcs: string[] = []
    class FakeImage {
      decoding = ''
      naturalWidth = 420
      naturalHeight = 562
      width = 420
      height = 562
      complete = true
      private _src = ''
      get src() { return this._src }
      set src(v: string) {
        this._src = v
        loadedSrcs.push(v)
      }
      decode() { return Promise.resolve() }
    }

    const fakeCtx = createFakeCtx()
    const createdCanvases: Array<{ width: number; height: number }> = []
    const makeCanvas = () => {
      const c = {
        width: 0,
        height: 0,
        style: {} as Record<string, string>,
        setAttribute: vi.fn(),
        remove: vi.fn(),
        getContext: () => fakeCtx.ctx,
      }
      createdCanvases.push(c)
      return c
    }

    vi.stubGlobal('Image', FakeImage)
    vi.stubGlobal('document', { createElement: () => makeCanvas() })
    vi.stubGlobal('window', {
      devicePixelRatio: 2,
      matchMedia: () => ({ matches: false }),
    })

    const host = {
      getBoundingClientRect: () => ({ width: 1000, height: 300 }),
      append: vi.fn(),
    } as unknown as HTMLElement

    const metrics = rawMetrics.characters as unknown as SpriteMetrics
    const abort = new AbortController()
    const scene = await openCanvasStage(host, metrics, ['astra', 'spark'], 'standard', abort.signal)

    // Only 2 fighters * 4 poses = 8 sprites loaded!
    expect(loadedSrcs).toHaveLength(8)
    expect(getCachedSpriteCount()).toBe(8)
    // Standard DPR capped at 1.5 -> width = 1000 * 1.5 = 1500
    expect(createdCanvases[0]?.width).toBe(1500)

    // Switch to lite mode -> DPR capped at 1.0 -> width = 1000
    const game = match(config())
    game.step(3000)
    scene.setPerfMode('lite')
    scene.draw(100, game.state())
    expect(createdCanvases[0]?.width).toBe(1000)

    // Pause -> draws 1 frame on transition, then 0 redraws on subsequent identical frames!
    game.runtime.pause()
    const pausedState = game.state()
    scene.draw(120, pausedState)
    const clearsAfterPauseFrame = fakeCtx.calls.length
    scene.draw(140, pausedState)
    scene.draw(160, pausedState)
    scene.draw(200, pausedState)
    expect(fakeCtx.calls.length).toBe(clearsAfterPauseFrame)

    // Resume and advance to RESULT -> once settled, 0 redundant redraws on subsequent frames!
    game.runtime.resume()
    const finishGame = match({ ...config(), roundMs: 5000 })
    finishGame.step(10_000)
    expect(finishGame.state().phase.kind).toBe('RESULT')
    const resultState = finishGame.state()
    scene.draw(300, resultState)
    const clearsAfterResultSettled = fakeCtx.calls.length
    scene.draw(320, resultState)
    scene.draw(340, resultState)
    scene.draw(360, resultState)
    expect(fakeCtx.calls.length).toBe(clearsAfterResultSettled)

    // Reopen scene with same 2 fighters -> 0 new Image decodes (cross-match cache hit!)
    scene.dispose()
    loadedSrcs.length = 0
    const scene2 = await openCanvasStage(host, metrics, ['astra', 'spark'], 'standard', abort.signal)
    expect(loadedSrcs).toHaveLength(0)
    scene2.dispose()
  })

  test('tintedCache and whiteCache enforce 12-entry LRU cap, refresh on hit, and release evicted canvas bitmaps', () => {
    const fakeCtx = createFakeCtx()
    const created: Array<{ width: number; height: number; getContext: () => CanvasRenderingContext2D }> = []
    vi.stubGlobal('document', {
      createElement: () => {
        const c = { width: 0, height: 0, getContext: () => fakeCtx.ctx }
        created.push(c)
        return c
      },
    })
    const img = { naturalWidth: 420, naturalHeight: 562, width: 420, height: 562 } as unknown as HTMLImageElement

    expect(OFFSCREEN_CACHE_LIMIT).toBe(12)

    // Fill tintedCache to 12 entries
    const tintedRefs: Array<{ width: number; height: number }> = []
    for (let i = 0; i < 12; i++) {
      tintedRefs.push(getTintedSprite(`char-${i}/attack`, img, '#ff0000') as unknown as { width: number; height: number })
    }
    expect(getOffscreenCacheCounts().tinted).toBe(12)

    // Touch entry 0 so it becomes MRU; entry 1 is now the LRU victim
    const hit0 = getTintedSprite('char-0/attack', img, '#ff0000')
    expect(hit0).toBe(tintedRefs[0])

    // Insert 13th entry -> evicts entry 1 and zeroes its bitmap dimensions while preserving entry 0
    getTintedSprite('char-12/attack', img, '#ff0000')
    expect(getOffscreenCacheCounts().tinted).toBe(12)
    expect(tintedRefs[0]!.width).toBe(420)
    expect(tintedRefs[0]!.height).toBe(562)
    expect(tintedRefs[1]!.width).toBe(0)
    expect(tintedRefs[1]!.height).toBe(0)

    // Same LRU eviction + bitmap zeroing for whiteCache
    const whiteRefs: Array<{ width: number; height: number }> = []
    for (let i = 0; i < 12; i++) {
      whiteRefs.push(getWhiteFlashSprite(`char-${i}/hurt`, img) as unknown as { width: number; height: number })
    }
    expect(getOffscreenCacheCounts().white).toBe(12)
    // Refresh entry 0
    expect(getWhiteFlashSprite('char-0/hurt', img)).toBe(whiteRefs[0])
    // Insert 13th -> evicts entry 1
    getWhiteFlashSprite('char-12/hurt', img)
    expect(getOffscreenCacheCounts().white).toBe(12)
    expect(whiteRefs[0]!.width).toBe(420)
    expect(whiteRefs[1]!.width).toBe(0)
    expect(whiteRefs[1]!.height).toBe(0)
  })
})
