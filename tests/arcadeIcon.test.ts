import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { ARCADE_ICON_NAMES, ArcadeIcon } from '../src/components/ui/ArcadeIcon'
import type { ArcadeIconName } from '../src/components/ui/ArcadeIcon'

const HERO_ICONS: readonly ArcadeIconName[] = [
  'pvp-swords',
  'pve-bot',
  'bank-books',
  'trophy',
  'draw-clash',
  'perfect-crown',
]

const UI_ICONS: readonly ArcadeIconName[] = [
  'arrow-left',
  'volume-on',
  'volume-off',
  'fullscreen',
  'exit-fullscreen',
  'settings',
  'home',
  'bolt',
  'flame',
  'shield',
  'warning',
  'timer',
  'sparkle',
  'eye',
  'edit',
  'trash',
  'file-xlsx',
  'file-csv',
  'upload',
  'download',
  'copy',
  'bulb',
  'loader',
  'check',
  'close',
  'code-repo',
  'external-link',
  'book-open',
]

// Matches all Extended_Pictographic / system Emoji ranges plus retired rough UI glyphs (⬡ / ⌂ / ◖)) / ϟ / ⤢ / ⤡ / ✓ etc.)
const FORBIDDEN_EMOJI_AND_GLYPH_RE =
  /[\p{Extended_Pictographic}\u{1F300}-\u{1FAFF}\u2600-\u27BF\u23F0-\u23FF\u2B00-\u2BFF\u2921-\u2922\u2302\u25D6\u03DF\uFE0F\u200D]|◖\)\)/gu

function collectSourceFiles(dir: string): string[] {
  const results: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(full))
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      results.push(full)
    }
  }
  return results.sort()
}

describe('ArcadeIcon custom SVG icon kit', () => {
  test('exports all 34 unique icon names (6 hero + 28 UI)', () => {
    expect(ARCADE_ICON_NAMES).toHaveLength(34)
    expect(new Set(ARCADE_ICON_NAMES).size).toBe(34)
    expect([...HERO_ICONS, ...UI_ICONS]).toEqual([...ARCADE_ICON_NAMES])
  })

  test('renders non-empty pure vector <svg> with proper viewBox and aria-hidden for all 34 icons', () => {
    const heroSet = new Set<ArcadeIconName>(HERO_ICONS)
    for (const name of ARCADE_ICON_NAMES) {
      const html = renderToStaticMarkup(createElement(ArcadeIcon, { name, size: 20 }))
      const expectedViewBox = heroSet.has(name) ? '0 0 32 32' : '0 0 24 24'

      expect(html, `${name} should render an inline <svg>`).toContain('<svg ')
      expect(html, `${name} should have viewBox ${expectedViewBox}`).toContain(`viewBox="${expectedViewBox}"`)
      expect(html, `${name} should default to aria-hidden="true"`).toContain('aria-hidden="true"')
      expect(html, `${name} should include at least one <path>`).toMatch(/<path\s+[^>]*d="M[^"]+"/)
      expect(html, `${name} should apply explicit size`).toContain('width:20px')
      expect(html, `${name} should avoid fragile url(#...) ID references`).not.toContain('url(#')
      expect(html, `${name} should set data-icon attribute`).toContain(`data-icon="${name}"`)
    }
  })

  test('applies spin class to loader and supports custom className and aria-label', () => {
    const loaderHtml = renderToStaticMarkup(createElement(ArcadeIcon, { name: 'loader', size: 16 }))
    expect(loaderHtml).toContain('arcade-icon-spin')

    const labeledHtml = renderToStaticMarkup(
      createElement(ArcadeIcon, { name: 'trophy', size: 32, className: 'custom-cls', 'aria-label': '胜利奖杯' }),
    )
    expect(labeledHtml).toContain('custom-cls')
    expect(labeledHtml).toContain('aria-label="胜利奖杯"')
    expect(labeledHtml).toContain('role="img"')
    expect(labeledHtml).toContain('width:32px')
  })

  test('zero-emoji static gate: src/App.tsx, src/pages and src/components contain 0 system emojis or retired symbols', () => {
    const repoRoot = resolve(process.cwd())
    const dirs = [join(repoRoot, 'src', 'pages'), join(repoRoot, 'src', 'components')]
    const files = [join(repoRoot, 'src', 'App.tsx'), ...dirs.flatMap(collectSourceFiles)]
    expect(files.length).toBeGreaterThanOrEqual(16)

    const violations: string[] = []
    for (const file of files) {
      const content = readFileSync(file, 'utf8')
      const lines = content.split(/\r?\n/)
      lines.forEach((line, idx) => {
        const matches = line.match(FORBIDDEN_EMOJI_AND_GLYPH_RE)
        if (matches) {
          violations.push(`${relative(repoRoot, file)}:${idx + 1} -> ${matches.join(', ')} (${line.trim()})`)
        }
      })
    }

    expect(violations, `Found forbidden emoji/symbol remnants:\n${violations.join('\n')}`).toEqual([])
  })
})
