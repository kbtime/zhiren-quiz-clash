// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { memo, useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { ResolvedPerfMode } from '../config/perfMode'
import { STAGE } from '../config/tuning'
import { spriteUrl } from '../data/characters'
import type { BattleRuntime } from '../engine/battleRuntime'
import { SIDES } from '../engine/battleTypes'
import type { CharacterId } from '../engine/battleTypes'
import { openCanvasStage } from './canvasStage'
import type { CanvasStageHandle } from './canvasStage'
import { loadSpriteMetrics } from './spriteLayout'
import type { SpriteMetrics } from './spriteLayout'

export interface BattleStageProps {
  runtime: BattleRuntime
  p1Id: CharacterId
  p2Id: CharacterId
  perfMode?: ResolvedPerfMode
  onStageReady?: () => void
}

export const BattleStage = memo(function BattleStage({
  runtime,
  p1Id,
  p2Id,
  perfMode = 'standard',
  onStageReady,
}: BattleStageProps) {
  const host = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<CanvasStageHandle | null>(null)
  const perfModeRef = useRef<ResolvedPerfMode>(perfMode)
  perfModeRef.current = perfMode
  const onStageReadyRef = useRef(onStageReady)
  onStageReadyRef.current = onStageReady
  const [renderer, setRenderer] = useState<'loading' | 'canvas2d' | 'fallback'>('loading')
  const [initMs, setInitMs] = useState<number | null>(null)
  const [metrics, setMetrics] = useState<SpriteMetrics | null>(null)

  useEffect(() => {
    sceneRef.current?.setPerfMode(perfMode)
  }, [perfMode])

  useEffect(() => {
    const element = host.current
    if (!element) return
    const abort = new AbortController()
    let release: (() => void) | undefined
    const setup = async () => {
      const startAt = typeof performance !== 'undefined' ? performance.now() : Date.now()
      const data = await loadSpriteMetrics(abort.signal)
      abort.signal.throwIfAborted()
      setMetrics(data)
      const scene = await openCanvasStage(
        element,
        data,
        [p1Id, p2Id],
        perfModeRef.current,
        abort.signal,
      )
      if (abort.signal.aborted) {
        scene.dispose()
        return
      }
      sceneRef.current = scene
      const stopFrames = runtime.subscribeFrame(scene.draw)
      const stopEvents = runtime.subscribeEvents(scene.events)
      release = () => {
        if (sceneRef.current === scene) sceneRef.current = null
        stopFrames()
        stopEvents()
        scene.dispose()
      }
      const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startAt
      setInitMs(Number(elapsed.toFixed(1)))
      setRenderer('canvas2d')
      runtime.notifyStageReady()
      onStageReadyRef.current?.()
    }
    void setup().catch(() => {
      if (!abort.signal.aborted) {
        setRenderer('fallback')
        runtime.notifyStageReady()
        onStageReadyRef.current?.()
      }
    })
    return () => {
      abort.abort()
      release?.()
    }
  }, [runtime])

  const fighterIds = { P1: p1Id, P2: p2Id } as const

  return <>
    <div
      ref={host}
      className="canvas-host"
      data-renderer={renderer}
      data-init-ms={initMs !== null ? String(initMs) : undefined}
      aria-hidden="true"
    />
    {renderer !== 'canvas2d' && <div className="static-fighters" aria-hidden="true">
      {SIDES.map((side) => {
        const id = fighterIds[side]
        const profile = metrics?.[id]
        const idle = profile?.poses.idle
        const style = {
          left: (side === 'P1' ? STAGE.leftX : STAGE.rightX) * 100 + '%',
          top: STAGE.groundY * 100 + '%',
          height: STAGE.bodyHeight / STAGE.height / (idle?.bodyHeightRatio ?? 0.86) * 100 + '%',
          '--anchor-x': (idle?.anchorX ?? 0.5) * 100 + '%',
          '--anchor-y': (idle?.anchorY ?? 0.94) * 100 + '%',
          '--orientation': profile && profile.nativeFacingRight !== (side === 'P1') ? -1 : 1,
        } as CSSProperties
        return <img key={side} data-side={side} src={spriteUrl(id)} style={style} alt="" />
      })}
    </div>}
    {renderer === 'fallback' && <span className="renderer-status">静态舞台</span>}
  </>
})
