// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'

const ROOT = resolve(__dirname, '..')
const CSS = readFileSync(resolve(ROOT, 'src/styles.css'), 'utf-8')
const VITE_CONFIG = readFileSync(resolve(ROOT, 'vite.config.ts'), 'utf-8')

/** Replace comment + string contents with spaces so structural scans ignore them. */
function maskCss(source: string): string {
  const out = source.split('')
  let i = 0
  while (i < source.length) {
    if (source[i] === '/' && source[i + 1] === '*') {
      const close = source.indexOf('*/', i + 2)
      const end = close < 0 ? source.length : close + 2
      for (let k = i; k < end; k++) if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' '
      i = end
    } else if (source[i] === '"' || source[i] === "'") {
      const quote = source[i]!
      let j = i + 1
      while (j < source.length && source[j] !== quote) {
        if (source[j] === '\\') j++
        j++
      }
      for (let k = i; k <= Math.min(j, source.length - 1); k++) {
        if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' '
      }
      i = j + 1
    } else {
      i++
    }
  }
  return out.join('')
}

interface Bounds {
  start: number
  end: number
}

function declarationBoundsAt(masked: string, pos: number): Bounds | null {
  let depth = 0
  let end = pos
  while (end < masked.length) {
    const ch = masked[end]!
    if (ch === '(') depth++
    else if (ch === ')') depth--
    else if (depth <= 0 && (ch === ';' || ch === '}')) break
    end++
  }
  let start = pos - 1
  depth = 0
  while (start >= 0) {
    const ch = masked[start]!
    if (ch === ')') depth++
    else if (ch === '(') depth--
    else if (depth <= 0 && (ch === ';' || ch === '{')) break
    start--
  }
  start += 1
  if (start > pos || end <= pos) return null
  return { start, end }
}

/**
 * The fallback is emitted as its own declaration immediately before the original
 * one (`prop: <rgba fallback>; prop: <color-mix value>`), so inspect the previous
 * declaration in the same block rather than the declaration containing color-mix.
 */
function hasLegacyFallback(css: string, bounds: Bounds, prop: string): boolean {
  if (css[bounds.start - 1] !== ';') return false
  const before = css.slice(0, bounds.start - 1)
  const prevStart = Math.max(before.lastIndexOf(';'), before.lastIndexOf('{')) + 1
  const previous = css.slice(prevStart, bounds.start - 1).trim()
  if (!previous) return false
  if (!previous.startsWith(prop + ':')) return false
  return !previous.includes('color-mix(')
}

describe('styles.css legacy browser compatibility (Chrome 80+ / Safari 14+)', () => {
  test('every dvh declaration is preceded by an equivalent vh fallback', () => {
    const lines = CSS.split('\n')
    const missing: string[] = []
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!
      if (!line.includes('dvh') || line.trimStart().startsWith('/*')) continue
      const fallback = line.replace(/dvh/g, 'vh').trim()
      if ((lines[i - 1] ?? '').trim() !== fallback) missing.push(line.trim())
    }
    expect(missing, `dvh without vh fallback:\n${missing.join('\n')}`).toEqual([])
  })

  test('no CSS `inset:` shorthand declarations remain (Chrome 80–86 positioning bug)', () => {
    const masked = maskCss(CSS)
    const matches = masked.match(/(?:^|[;{])[ \t\r\n]*inset\s*:/g)
    expect(matches, 'inset shorthand must be expanded to top/right/bottom/left').toBeNull()
    // `inset` as a box-shadow keyword must still be allowed.
    expect(CSS).toMatch(/box-shadow:[^;{}]*inset /)
  })

  test('every color-mix() declaration carries a legacy rgba/rgb fallback declared first', () => {
    const masked = maskCss(CSS)
    const seen = new Set<string>()
    const orphans: string[] = []
    let cursor = 0
    while (true) {
      const idx = masked.indexOf('color-mix(', cursor)
      if (idx < 0) break
      const bounds = declarationBoundsAt(masked, idx)
      if (!bounds) {
        orphans.push(masked.slice(Math.max(0, idx - 60), idx + 60))
        cursor = idx + 1
        continue
      }
      const key = `${bounds.start}:${bounds.end}`
      if (!seen.has(key)) {
        seen.add(key)
        const declaration = CSS.slice(bounds.start, bounds.end)
        const propMatch = /^\s*((?:--)?[A-Za-z][\w-]*)\s*:/.exec(declaration)
        const prop = propMatch?.[1] ?? ''
        if (!prop || !hasLegacyFallback(CSS, bounds, prop)) {
          orphans.push(declaration.trim())
        }
      }
      cursor = bounds.end > idx ? bounds.end : idx + 1
    }
    expect(seen.size, 'expected the color-mix scan to find the stylesheet declarations').toBeGreaterThan(50)
    expect(orphans, `color-mix without legacy fallback:\n${orphans.join('\n---\n')}`).toEqual([])
  })

  test('aspect-ratio:1 elements also declare an explicit height / padding fallback', () => {
    const ruleBody = (selector: string): string => {
      const start = CSS.indexOf(selector)
      expect(start, `missing selector ${selector}`).toBeGreaterThan(-1)
      const open = CSS.indexOf('{', start)
      const close = CSS.indexOf('}', open)
      return CSS.slice(open, close)
    }
    expect(ruleBody('.fighter-compact img {')).toContain('height:')
    expect(ruleBody('.option-button kbd {')).toContain('height:')
    expect(ruleBody('.stage-fighter-burst {')).toContain('padding-bottom:')
    expect(ruleBody('.stage-fighter-halo {')).toContain('padding-bottom:')
    expect((CSS.match(/aspect-ratio:\s*1\s*;/g) ?? []).length).toBe(4)
  })

  test('vite build + css targets are lowered to chrome80 / safari14 / firefox90', () => {
    expect(VITE_CONFIG).toContain("target: ['chrome80', 'safari14', 'firefox90']")
    expect(VITE_CONFIG).toContain("cssTarget: ['chrome80', 'safari14', 'firefox90']")
    expect(VITE_CONFIG).toContain('CC-BY-NC-SA-4.0')
  })
})
