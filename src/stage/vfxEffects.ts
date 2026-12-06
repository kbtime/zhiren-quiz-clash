// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { STAGE } from '../config/tuning'
import { CHARACTERS } from '../data/characters'
import type { CharacterId, HitKind } from '../engine/battleTypes'

type Draw = {
  x: number
  y: number
  from: number
  floor: number
  age: number
  strength: number
  alpha: number
  color: string
  accent: string
}

function star(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  alpha: number,
  points = 4,
  angle = 0,
) {
  if (alpha <= 0 || radius <= 0) return
  ctx.beginPath()
  const total = points * 2
  const step = Math.PI / points
  for (let i = 0; i < total; i++) {
    const a = angle + i * step
    const r = i % 2 ? radius * 0.29 : radius
    const px = x + Math.cos(a) * r
    const py = y + Math.sin(a) * r
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.closePath()
  ctx.globalAlpha = alpha
  ctx.fillStyle = color
  ctx.fill()
}

function strokePolyline(
  ctx: CanvasRenderingContext2D,
  coords: readonly number[],
  color: string,
  alpha: number,
  width: number,
) {
  if (alpha <= 0 || width <= 0 || coords.length < 4) return
  ctx.beginPath()
  ctx.moveTo(coords[0]!, coords[1]!)
  for (let i = 2; i < coords.length; i += 2) {
    ctx.lineTo(coords[i]!, coords[i + 1]!)
  }
  ctx.globalAlpha = alpha
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.stroke()
}

function strokeSegment(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  alpha: number,
  width: number,
) {
  if (alpha <= 0 || width <= 0) return
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
  ctx.globalAlpha = alpha
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.lineCap = 'round'
  ctx.stroke()
}

function arcane(ctx: CanvasRenderingContext2D, v: Draw, ult: boolean) {
  ctx.beginPath()
  ctx.moveTo(v.from, v.y)
  ctx.quadraticCurveTo((v.from + v.x) / 2, v.y - 100 * v.age, v.x, v.y)
  ctx.globalAlpha = v.alpha * 0.45
  ctx.strokeStyle = v.color
  ctx.lineWidth = 14 * v.strength
  ctx.lineCap = 'round'
  ctx.stroke()

  if (ult) {
    ctx.beginPath()
    ctx.ellipse(v.x, 46, Math.max(0.1, 82 * v.strength), 20, 0, 0, Math.PI * 2)
    ctx.globalAlpha = v.alpha
    ctx.strokeStyle = v.color
    ctx.lineWidth = 4
    ctx.stroke()
    strokeSegment(ctx, v.x, 0, v.x, v.floor, v.color, v.alpha * 0.5, 54 * v.strength)
    strokeSegment(ctx, v.x, 0, v.x, v.floor, '#fff0be', v.alpha, 14 * v.strength)
  }
  star(ctx, v.x, v.y, (36 + v.age * 34) * v.strength, v.accent, v.alpha, 4, v.age)
}

function slash(ctx: CanvasRenderingContext2D, v: Draw, ult: boolean) {
  const sign = Math.sign(v.x - v.from) || 1
  const count = ult ? 3 : v.strength > 1 ? 2 : 1
  for (let i = 0; i < count; i++) {
    const x = v.x + (i - (count - 1) / 2) * 58
    const dir = i % 2 ? -sign : sign
    const r = (64 + v.age * 35) * v.strength
    ctx.beginPath()
    ctx.moveTo(x - r * dir, v.y + r * 0.6)
    ctx.quadraticCurveTo(x + r * dir, v.y - r * 0.15, x + r * dir, v.y - r * 0.83)
    ctx.quadraticCurveTo(x + r * 0.3 * dir, v.y - r * 0.04, x - r * dir, v.y + r * 0.6)
    ctx.closePath()
    ctx.globalAlpha = v.alpha * 0.88
    ctx.fillStyle = i % 2 ? v.accent : v.color
    ctx.fill()
  }
}

function flame(ctx: CanvasRenderingContext2D, v: Draw, ult: boolean) {
  const sign = Math.sign(v.x - v.from) || 1
  ctx.beginPath()
  ctx.ellipse(
    v.x,
    v.y + 12,
    Math.max(0.1, 64 * v.age * v.strength + 12),
    Math.max(0.1, 47 * v.age * v.strength + 8),
    0,
    0,
    Math.PI * 2,
  )
  ctx.globalAlpha = v.alpha
  ctx.strokeStyle = v.accent
  ctx.lineWidth = 8 * (1 - v.age) + 2
  ctx.stroke()

  if (ult) {
    for (let i = 0; i < 4; i++) {
      const x = v.x + (i - 1.5) * 23
      ctx.beginPath()
      ctx.moveTo(x - 24, v.floor)
      ctx.quadraticCurveTo(x - 36, v.y, x + 36 * sign, 24 + 30 * i)
      ctx.quadraticCurveTo(x + 9, v.y, x + 33, v.floor)
      ctx.closePath()
      ctx.globalAlpha = v.alpha * 0.82
      ctx.fillStyle = i % 2 ? v.color : v.accent
      ctx.fill()
    }
  } else {
    strokeSegment(ctx, v.x - sign * 115, v.y + 17, v.x, v.y, v.color, v.alpha * 0.6, 28 * v.strength)
    star(ctx, v.x, v.y, 36 * v.strength, v.accent, v.alpha, 7)
  }
}

function hexagon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  alpha: number,
  width: number,
) {
  if (alpha <= 0 || radius <= 0 || width <= 0) return
  ctx.beginPath()
  for (let i = 0; i < 6; i++) {
    const angle = i * Math.PI / 3
    const px = x + radius * Math.cos(angle)
    const py = y + radius * Math.sin(angle)
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.closePath()
  ctx.globalAlpha = alpha
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.lineJoin = 'miter'
  ctx.stroke()
}

function railgun(ctx: CanvasRenderingContext2D, v: Draw, ult: boolean) {
  const lead = (ult ? 36 : 14) * v.strength
  strokeSegment(ctx, v.from, v.y, v.x, v.y, v.color, v.alpha * 0.65, lead * 2)
  strokeSegment(ctx, v.from, v.y, v.x, v.y, '#effbff', v.alpha * 0.9, lead * 0.47)
  hexagon(ctx, v.x, v.y, (16 + v.age * 88) * v.strength, v.color, v.alpha, 4)
  if (ult) {
    const sign = Math.sign(v.x - v.from) || 1
    for (let i = 0; i < 3; i++) {
      hexagon(ctx, v.from + i * 42 * sign, v.y, 30 + i * 12, v.accent, v.alpha, 3)
    }
  }
}

function plasma(ctx: CanvasRenderingContext2D, v: Draw, ult: boolean) {
  const count = ult ? 4 : v.strength > 1 ? 3 : 2
  for (let i = 0; i < count; i++) {
    const d = (i - (count - 1) / 2) * 11
    const end = v.from + (v.x - v.from) * Math.min(1, v.age * 5 + 0.38)
    const midY = v.y - d + (ult ? Math.sin(v.age * 15 + i) * 35 : 0)
    ctx.beginPath()
    ctx.moveTo(v.from, v.y + d)
    ctx.lineTo((v.from + end) / 2, midY)
    ctx.lineTo(end, v.y + d)
    ctx.globalAlpha = v.alpha
    ctx.strokeStyle = i % 2 ? '#FFF3A0' : v.color
    ctx.lineWidth = ult ? 12 : 5
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.stroke()
  }
  const r = (34 + v.age * 39) * v.strength
  ctx.globalAlpha = v.alpha * 0.7
  ctx.strokeStyle = v.color
  ctx.lineWidth = 2
  ctx.strokeRect(v.x - r, v.y - r, r * 2, r * 2)
  strokeSegment(ctx, v.x - r * 1.3, v.y, v.x - r * 0.4, v.y, v.color, v.alpha, 4)
  strokeSegment(ctx, v.x, v.y - r * 1.3, v.x, v.y - r * 0.4, v.color, v.alpha, 4)
}

function yoyo(ctx: CanvasRenderingContext2D, v: Draw, ult: boolean) {
  const r = (ult ? 57 : 26) * v.strength * (1 + v.age * 0.45)
  const x = v.x - (v.x - v.from) * Math.max(0, 0.3 - v.age) * (ult ? 1.7 : 1)
  ctx.beginPath()
  ctx.arc(x, v.y, Math.max(0.1, r), 0, Math.PI * 2)
  ctx.globalAlpha = v.alpha * 0.85
  ctx.strokeStyle = v.color
  ctx.lineWidth = r * 0.36
  ctx.stroke()

  ctx.beginPath()
  ctx.arc(x, v.y, Math.max(0.1, r * 0.81), 0, Math.PI * 2)
  ctx.globalAlpha = v.alpha
  ctx.strokeStyle = v.accent
  ctx.lineWidth = 4
  ctx.stroke()

  star(ctx, x, v.y, r * 1.35, v.accent, v.alpha * 0.68, 5, v.age * 11)
  if (ult) {
    strokePolyline(
      ctx,
      [v.from, v.y + 67, (v.from + x) / 2, v.y - 58, x - 34, v.y + 35, x, v.y],
      v.accent,
      v.alpha * 0.65,
      7,
    )
  }
}

const drawing: Record<CharacterId, (ctx: CanvasRenderingContext2D, v: Draw, ult: boolean) => void> = {
  astra: arcane,
  gale: slash,
  ignis: flame,
  aegis: railgun,
  'zero-x': plasma,
  spark: yoyo,
}
const particleCount: Record<CharacterId, number> = {
  astra: 14,
  gale: 12,
  ignis: 24,
  aegis: 12,
  'zero-x': 16,
  spark: 19,
}

export interface Burst {
  id: CharacterId
  kind: HitKind | 'REFORGE'
  start: number
  shield: boolean
  from: number
  target: number
  seed: number
}

export function drawBursts(
  ctx: CanvasRenderingContext2D,
  bursts: readonly Burst[],
  time: number,
  width: number,
  floor: number,
  scale: number,
  reduced: boolean,
  particleBudget: number = STAGE.particleBudget,
) {
  if (bursts.length === 0 || scale <= 0) return
  ctx.save()
  ctx.scale(scale, scale)
  let budget = particleBudget
  const invScale = 1 / scale
  const y = floor * invScale - 106
  const floorScaled = floor * invScale
  const widthScaled = width * invScale

  for (let b = 0; b < bursts.length; b++) {
    const burst = bursts[b]!
    const ult = burst.kind === 'ULT'
    const age = (time - burst.start) / (ult ? STAGE.vfxUltMs : STAGE.vfxNormalMs)
    if (age < 0 || age >= 1) continue
    const { color, accent } = CHARACTERS[burst.id]
    const x = burst.target * widthScaled
    const alpha = (1 - age) ** 1.7 * (reduced ? 0.62 : 1)
    if (burst.kind === 'REFORGE') {
      hexagon(ctx, x, y - age * 48, 40 + age * 52, '#38BDF8', alpha, 4)
      continue
    }
    const strength = ult ? 1.65 : burst.kind === 'TRIPLE' ? 1.32 : 1
    drawing[burst.id](
      ctx,
      { x, y, from: burst.from * widthScaled, floor: floorScaled, age, strength, alpha, color, accent },
      ult,
    )
    if (burst.shield) hexagon(ctx, x, y, 26 + age * 88, '#38BDF8', alpha, 5)
    const count = Math.min(budget, reduced ? 6 : particleCount[burst.id] * (ult ? 2 : 1))
    budget -= count
    for (let i = 0; i < count; i++) {
      const a = (i * 2.39996 + burst.seed) % (Math.PI * 2)
      const distance = (15 + (i % 7) * 17) * age * strength
      const dx = x + Math.cos(a) * distance
      const dy = y + Math.sin(a) * distance * 0.72 + age ** 2 * 25
      const ink = burst.shield && i % 3 === 0 ? '#38BDF8' : i % 2 ? accent : color
      if (burst.id === 'astra' || burst.id === 'spark') {
        star(ctx, dx, dy, 3 + (i % 5), ink, alpha, 4, a)
      } else if (burst.id === 'ignis') {
        ctx.beginPath()
        ctx.arc(dx, dy - age * 32, 2 + (i % 4), 0, Math.PI * 2)
        ctx.globalAlpha = alpha
        ctx.fillStyle = ink
        ctx.fill()
      } else {
        strokeSegment(ctx, dx, dy, dx + Math.cos(a) * (7 + (i % 6)), dy + Math.sin(a) * 10, ink, alpha, 2 + (i % 2))
      }
    }
  }
  ctx.restore()
}
