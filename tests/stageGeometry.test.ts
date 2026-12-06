import { expect, test } from 'vitest'
import { characters } from '../public/assets/characters/sprite-metrics.json'
import { spriteLayout, stageGeometry } from '../src/stage/spriteLayout'

const metric = { anchorX: 0.6, anchorY: 0.9, scaleCorrection: 1.1, bodyHeightRatio: 0.8 }

test('mirror and pose changes preserve the foot position and body height at a matching layout scale', () => {
  const a = spriteLayout(metric, 0.88, true, 720, 1)
  const b = spriteLayout({ ...metric, anchorX: 0.4, anchorY: 0.8, scaleCorrection: 0.88, bodyHeightRatio: 1 }, 0.88, false, 480, 1)
  expect(a.anchor).toEqual([0.6, 0.9])
  expect(b.anchor).toEqual([0.4, 0.8])
  expect(a.scaleX).toBeGreaterThan(0)
  expect(b.scaleX).toBeLessThan(0)
  expect(720 * a.scaleY * 0.8).toBeCloseTo(480 * b.scaleY)
  expect(spriteLayout(metric, 0.88, true, 720, 2).scaleY).toBeCloseTo(2 * a.scaleY)
})

test('a zero-height texture falls back to one pixel and keeps a finite mirrored scale', () => {
  const empty = spriteLayout(metric, 0.88, false, 0, 1)
  expect(Number.isFinite(empty.scaleY)).toBe(true)
  expect(empty).toEqual(spriteLayout(metric, 0.88, false, 1, 1))
})

test.each([110, 165, 220])('fits all six cast and fall poses in a %ipx stage at maximum zoom', (height) => {
  const geometry = stageGeometry(1280, height)
  const largestVerticalShake = 28 * 0.48 * geometry.scale
  for (const { poses } of Object.values(characters)) {
    const idle = poses.idle.bodyHeightRatio
    const ult = poses.ult
    const castScale = spriteLayout(ult, idle, true, ult.height, geometry.actorScale).scaleY
    const castTop = geometry.floor - geometry.castLift + (ult.bbox[1]! - ult.anchorY * ult.height) * castScale
    const castFeet = geometry.floor + (ult.bbox[3]! - ult.anchorY * ult.height) * castScale
    expect(height / 2 + (castTop - height / 2) * 1.35).toBeGreaterThan(0)
    expect(height / 2 + (castFeet - height / 2) * 1.35 + largestVerticalShake).toBeLessThan(height)

    const hurt = poses.hurt
    const fallScale = spriteLayout(hurt, idle, true, hurt.height, geometry.actorScale).scaleY
    const farthestX = Math.max(Math.abs(hurt.bbox[0]! - hurt.anchorX * hurt.width),
      Math.abs(hurt.bbox[2]! - hurt.anchorX * hurt.width))
    const fallBottom = (farthestX * Math.sin(geometry.fallAngle) +
      (hurt.bbox[3]! - hurt.anchorY * hurt.height) * Math.cos(geometry.fallAngle)) * fallScale
    expect(geometry.floor + fallBottom + largestVerticalShake).toBeLessThan(height)
  }
})

test('preserves the desktop scene scale, ground line, and cast lift', () => {
  expect(stageGeometry(1280, 281)).toEqual({ scale: 1, actorScale: 1, floor: 281 * 0.898, castLift: 34, fallAngle: 0.96 })
})
