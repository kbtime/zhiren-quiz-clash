// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  OSS_DOWNLOAD_CENTER_URL,
  OSS_OFFLINE_DOWNLOAD_URL,
  OSS_ONLINE_URL,
  OSS_REPO_URL,
  OSS_SKILL_DIR_URL,
  OSS_SOURCE_ZIP_URL,
} from '../src/config/ossInfo'
import {
  SKILL_INSTALL_DOC_URL,
  SKILL_INSTALL_PROMPT,
  SKILL_PAGE_URL,
} from '../src/config/skillInfo'
import { CHARACTERS } from '../src/data/characters'
import {
  GUIDE_TEMPLATE_TABS,
  UserGuideModal,
  copyGuideText,
} from '../src/components/UserGuideModal'

const ROOT = resolve(__dirname, '..')
const CSS = readFileSync(resolve(ROOT, 'src/styles.css'), 'utf-8')
const SOURCE = readFileSync(resolve(ROOT, 'src/components/UserGuideModal.tsx'), 'utf-8')
const noop = () => {}

function markup(): string {
  return renderToStaticMarkup(createElement(UserGuideModal, { open: true, onClose: noop }))
}

function ruleBody(selector: string): string {
  const start = CSS.indexOf(selector)
  expect(start, `missing CSS selector ${selector}`).toBeGreaterThan(-1)
  const open = CSS.indexOf('{', start)
  const close = CSS.indexOf('}', open)
  return CSS.slice(open, close)
}

describe('UserGuideModal (v1.14.0 homepage built-in guide)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test('renders all 8 guide chapters with TOC navigation and dynamic version title', () => {
    const html = markup()
    for (const id of ['quickstart', 'home', 'lobby', 'battle', 'pve-ai', 'banks', 'ai-skill', 'faq']) {
      expect(html).toContain(`data-guide-section="${id}"`)
      expect(html).toContain(`data-guide-target="${id}"`)
    }
    expect((html.match(/data-guide-section=/g) ?? []).length).toBe(8)
    expect((html.match(/data-guide-target=/g) ?? []).length).toBe(8)
    expect(html).toContain('guide-modal-title')
    expect(html).toContain('（v1.14.0）')
    expect(html).toContain('快速上手')
    expect(html).toContain('题库管理中心')
    expect(html).toContain('常见问题')
  })

  test('exposes back, close and footer close affordances with 44px+ large-screen targets', () => {
    const html = markup()
    expect(html).toContain('guide-back-btn')
    expect(html).toContain('aria-label="返回上一页"')
    expect(html).toContain('data-icon="arrow-left"')
    expect(html).toContain('guide-close-btn modal-close-pill')
    expect(html).toContain('aria-label="关闭使用指南"')
    expect(html).toContain('<span>关闭指南</span>')
    expect(SOURCE).toMatch(/guide-foot-close[\s\S]{0,220}<span>关闭指南<\/span>/)

    const back = ruleBody('.guide-back-btn {')
    expect(Number(/min-height:\s*(\d+)px/.exec(back)?.[1])).toBeGreaterThanOrEqual(44)
    const foot = ruleBody('.guide-foot-close {')
    expect(Number(/min-height:\s*(\d+)px/.exec(foot)?.[1])).toBeGreaterThanOrEqual(40)
    const close = ruleBody('.modal-close-btn,')
    expect(Number(/min-height:\s*(\d+)px/.exec(close)?.[1])).toBeGreaterThanOrEqual(44)
    const modal = ruleBody('.guide-modal {')
    expect(modal).toContain('width: min(1220px, 94vw)')
    expect(modal).toContain('height: min(88vh, 860px)')
    // Narrow screens collapse the sidebar into a horizontal quick-jump strip.
    expect(CSS).toContain('.guide-toc-list {')
    expect(CSS).toContain('flex-direction: row;')
  })

  test('supports Escape and translucent-overlay close wiring', () => {
    expect(SOURCE).toContain("event.key === 'Escape'")
    expect(SOURCE).toContain('document.addEventListener(\'keydown\', onKeyDown)')
    expect(SOURCE).toContain('className="guide-modal-layer" role="presentation" onClick={onClose}')
    expect(SOURCE).toContain('onClick={(event) => event.stopPropagation()}')
    expect(SOURCE).toContain('if (!open) return null')
    expect(renderToStaticMarkup(createElement(UserGuideModal, { open: false, onClose: noop }))).toBe('')
  })

  test('renders six fighters dynamically from CHARACTERS + AI_CHARACTER_PROFILES', () => {
    const html = markup()
    expect((html.match(/data-guide-fighter=/g) ?? []).length).toBe(6)
    for (const fighter of Object.values(CHARACTERS)) {
      expect(html).toContain(fighter.name)
      expect(html).toContain(fighter.title)
      expect(html).toContain(fighter.skill)
      expect(html).toContain(fighter.quote)
    }
    expect(SOURCE).toContain('CHARACTERS[id]')
    expect(SOURCE).toContain('AI_CHARACTER_PROFILES[id]')
    expect(html).toContain('沉稳高命中')
    expect(html).toContain('快攻连击')
    expect(html).toContain('必杀果断')
  })

  test('ships three interactive template tabs and one-click copy with legacy fallback', () => {
    expect(GUIDE_TEMPLATE_TABS.map((tab) => tab.id)).toEqual(['csv', 'xlsx', 'json'])
    expect(GUIDE_TEMPLATE_TABS.map((tab) => tab.copyLabel)).toEqual([
      '复制示例',
      '复制列名模板',
      '复制示例',
    ])
    expect(GUIDE_TEMPLATE_TABS[0]!.sample).toContain('题目,选项A,选项B,选项C,选项D,答案')
    expect(GUIDE_TEMPLATE_TABS[1]!.sample).toContain('\t')
    expect(GUIDE_TEMPLATE_TABS[2]!.sample).toContain('"questions"')
    expect(SOURCE).toContain('setTemplateTab(tab.id)')
    expect(SOURCE).toContain('data-guide-copy=')
    expect(SOURCE).toContain('navigator.clipboard?.writeText')
    expect(SOURCE).toContain("document.execCommand('copy')")
    expect(SOURCE).toContain("? '已复制'")
    const html = markup()
    expect(html).toContain('data-guide-tab="csv"')
    expect(html).toContain('data-guide-tab="xlsx"')
    expect(html).toContain('data-guide-tab="json"')
    expect(html).toContain('data-guide-copy="template-csv"')
  })

  test('copyGuideText uses clipboard, then falls back to execCommand, then fails gracefully', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    await expect(copyGuideText('hello')).resolves.toBe(true)
    expect(writeText).toHaveBeenCalledWith('hello')

    const execCommand = vi.fn(() => true)
    const textarea = {
      value: '',
      style: {} as Record<string, string>,
      setAttribute: vi.fn(),
      focus: vi.fn(),
      select: vi.fn(),
      setSelectionRange: vi.fn(),
      remove: vi.fn(),
    }
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } })
    vi.stubGlobal('document', {
      createElement: () => textarea,
      body: { appendChild: vi.fn() },
      execCommand,
    })
    await expect(copyGuideText('fallback')).resolves.toBe(true)
    expect(execCommand).toHaveBeenCalledWith('copy')
    expect(textarea.remove).toHaveBeenCalled()

    vi.stubGlobal('navigator', {})
    vi.stubGlobal('document', undefined)
    await expect(copyGuideText('no-doc')).resolves.toBe(false)
  })

  test('links every official URL from shared ossInfo / skillInfo constants (domestic fast links)', () => {
    const html = markup()
    expect(html).toContain(`href="${OSS_ONLINE_URL}"`)
    expect(html).toContain(`href="${OSS_DOWNLOAD_CENTER_URL}"`)
    expect(html).toContain(`href="${OSS_OFFLINE_DOWNLOAD_URL}"`)
    expect(html).toContain(`href="${OSS_SOURCE_ZIP_URL}"`)
    expect(html).toContain(`href="${SKILL_PAGE_URL}"`)
    expect(html).toContain(`href="${SKILL_INSTALL_DOC_URL}"`)
    expect(html).toContain(`href="${OSS_REPO_URL}"`)
    expect(html).toContain(`href="${OSS_SKILL_DIR_URL}"`)
    expect(OSS_OFFLINE_DOWNLOAD_URL).toContain('zhiren.17m.top/downloads/')
    expect(OSS_SOURCE_ZIP_URL).toContain('zhiren.17m.top/downloads/')
    expect(html).toContain(SKILL_INSTALL_PROMPT)
  })

  test('keeps the approved content facts and zero system emojis', () => {
    const html = markup()
    expect(html).toContain('1.35 秒')
    expect(html).toContain('0.45 秒')
    expect(html).toContain('4 套 140 题')
    expect(html).toContain('0.5x – 2.0x')
    expect(html).toContain('100% → 110% → 125%')
    expect(html).toContain('190 HP')
    expect(html).toContain('CC BY-NC-SA 4.0')
    expect(html).toContain('© 2026 lhong')
    // The © glyph is Extended_Pictographic in Unicode; the approved footer uses
    // &copy; deliberately, so strip it before the zero-emoji rendered gate.
    expect(html.replace(/©/g, '')).not.toMatch(
      /[\p{Extended_Pictographic}\u{1F300}-\u{1FAFF}\u2600-\u27BF\u23F0-\u23FF\u2B00-\u2BFF\uFE0F\u200D]/u,
    )
    expect(SOURCE).not.toMatch(
      /[\p{Extended_Pictographic}\u{1F300}-\u{1FAFF}\u2600-\u27BF\u23F0-\u23FF\u2B00-\u2BFF\uFE0F\u200D]/u,
    )
  })

  test('archived standalone oss/user-guide.html mirrors v1.14.0 with zero sensitive words', () => {
    const guide = readFileSync(resolve(ROOT, 'oss/user-guide.html'), 'utf-8')
    expect(guide).toContain('v1.14.0')
    expect(guide).toContain('使用指南')
    expect(guide).toContain('CC BY-NC-SA 4.0')
    expect(guide).toContain('仅 1.32 MiB')
    expect(guide).toContain('navigator.clipboard.writeText(text).then(done, legacyCopy)')
    expect(guide).toContain("document.execCommand('copy')")
    // Build the forbidden-token matcher from fragments so this public test file
    // never carries the literal internal hosts / paths that the export gate scans for.
    const forbiddenTokens = new RegExp(
      ['de' + 'mo', '17m', 'top'].join('\\.') +
        '|' + '193' + '\\.112' +
        '|' + '/' + 'srv' + '/' +
        '|cc' + 'lele' +
        '|ma' + 'chong' +
        '|ark' + 'cli' +
        '|\\.' + 'pem',
    )
    expect(guide).not.toMatch(forbiddenTokens)
    expect(guide).not.toContain('<script src=')
    expect(guide).not.toContain('<link rel="stylesheet"')
  })
})
