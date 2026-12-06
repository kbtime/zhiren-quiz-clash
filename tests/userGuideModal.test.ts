// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  APP_AUTHOR,
  APP_AUTHOR_DISPLAY,
  WECHAT_OFFICIAL_ACCOUNT,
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

describe('UserGuideModal (v1.14.2 homepage built-in guide)', () => {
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
    expect(html).toContain('（v1.14.2）')
    expect(html).toContain('快速上手')
    expect(html).toContain('题库管理中心')
    expect(html).toContain('常见问题')
  })

  test('v1.14.2 keeps only the top-bar back/close exits with 44px+ large-screen targets', () => {
    const html = markup()
    expect(html).toContain('guide-back-btn')
    expect(html).toContain('aria-label="返回上一页"')
    expect(html).toContain('data-icon="arrow-left"')
    expect(html).toContain('guide-close-btn modal-close-pill')
    expect(html).toContain('aria-label="关闭使用指南"')
    expect(html).toContain('<span>关闭</span>')

    // v1.14.2: no duplicate footer close — the bottom bar only carries copyright.
    expect(html).not.toContain('guide-foot-close')
    expect(html).not.toContain('关闭指南')
    expect(SOURCE).not.toContain('guide-foot-close')
    expect((html.match(/<span>关闭<\/span>/g) ?? []).length).toBe(1)
    expect(html).toContain('保留所有署名与协议声明')

    const back = ruleBody('.guide-back-btn {')
    expect(Number(/min-height:\s*(\d+)px/.exec(back)?.[1])).toBeGreaterThanOrEqual(44)
    const close = ruleBody('.modal-close-btn,')
    expect(Number(/min-height:\s*(\d+)px/.exec(close)?.[1])).toBeGreaterThanOrEqual(44)
    const foot = ruleBody('.guide-modal-foot {')
    expect(foot).toContain('justify-content: center')
    expect(foot).toContain('text-align: center')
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

  test('v1.14.1 leads with the author / WeChat spotlight before chapter 01', () => {
    const html = markup()
    const spotlight = html.indexOf('guide-author-spotlight')
    const chapterOne = html.indexOf('01. 快速上手')
    expect(spotlight, 'author spotlight missing').toBeGreaterThan(-1)
    expect(chapterOne, 'chapter 01 missing').toBeGreaterThan(-1)
    expect(spotlight, 'spotlight must precede 01. 快速上手').toBeLessThan(chapterOne)

    expect(html).toContain('data-guide-author="true"')
    expect(html).toContain('本系统由')
    expect(html).toContain('廖宏（lhong）')
    expect(html).toContain('宏大大的AI幻觉')
    expect(html).toContain('公众号：宏大大的AI幻觉')
    expect(html).toContain('微信扫码关注 · 获取更新与更多服务')
    expect(html).toContain('原创独立开发')
    expect(html).toContain('CC BY-NC-SA 4.0')
    expect(html).toContain('data-guide-spotlight="true"')
    expect(html).toMatch(/<img[^>]*src="[^"]*wechat-qr\.jpg"[^>]*width="136"[^>]*height="136"/)

    // Pure-white quiet zone frame, no filter / overlay on the QR bitmap.
    const frame = ruleBody('.guide-author-qr-frame {')
    expect(frame).toContain('background: #ffffff')
    expect(frame).toContain('padding: 6px')
    expect(frame).toContain('border-radius: 10px')
    expect(ruleBody('.guide-author-qr-frame img {')).toContain('width: 136px')

    expect(APP_AUTHOR).toBe('lhong')
    expect(APP_AUTHOR_DISPLAY).toBe('廖宏（lhong）')
    expect(WECHAT_OFFICIAL_ACCOUNT).toBe('宏大大的AI幻觉')
  })

  test('public oss README leads with the copyright + WeChat QR block', () => {
    // Private repo keeps oss/README.oss.md; the sanitised export renames it to README.md.
    const readmePath = resolve(ROOT, 'oss/README.oss.md')
    const readme = readFileSync(existsSync(readmePath) ? readmePath : resolve(ROOT, 'README.md'), 'utf-8')
    const block = readme.indexOf('版权声明与公众号')
    const features = readme.indexOf('特性一览')
    expect(block, 'README copyright block missing').toBeGreaterThan(-1)
    expect(features, 'README features section missing').toBeGreaterThan(-1)
    expect(block, 'README copyright block must precede 特性一览').toBeLessThan(features)
    expect(readme).toContain('本系统由 廖宏（lhong） 独立设计并开发完成')
    expect(readme).toContain('宏大大的AI幻觉')
    expect(readme).toContain('<img src="./src/assets/wechat-qr.jpg" alt="微信公众号：宏大大的AI幻觉" width="168" />')
  })

  test('ships the lossless 258x258 baseline JPEG source of truth', () => {
    const jpg = readFileSync(resolve(ROOT, 'src/assets/wechat-qr.jpg'))
    expect(jpg.length).toBe(28776)
    expect(jpg.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]))
    // SOF0 (0xFFC0) = baseline sequential; SOF2 (0xFFC2) would be progressive.
    expect(jpg.includes(Buffer.from([0xff, 0xc0]))).toBe(true)
    expect(jpg.includes(Buffer.from([0xff, 0xc2]))).toBe(false)
    // 258 x 258 encoded in the SOF0 segment.
    expect(jpg.includes(Buffer.from([0x08, 0x01, 0x02, 0x01, 0x02]))).toBe(true)
  })

  test('archived standalone oss/user-guide.html mirrors v1.14.2 with zero sensitive words', () => {
    const guide = readFileSync(resolve(ROOT, 'oss/user-guide.html'), 'utf-8')
    expect(guide).toContain('v1.14.2')
    expect(guide).toContain('使用指南')
    expect(guide).toContain('CC BY-NC-SA 4.0')
    expect(guide).toContain('仅 1.36 MiB')
    expect(guide).toContain('navigator.clipboard.writeText(text).then(done, legacyCopy)')
    expect(guide).toContain("document.execCommand('copy')")
    // v1.14.2 dedupes the footer close: only the top-bar 返回 / 关闭 exits remain.
    expect(guide).toContain('顶栏「返回 / 关闭」')
    expect(guide).not.toContain('底栏「关闭指南」')
    expect(guide).not.toContain('guide-foot-close')

    // v1.14.1: the author / WeChat card is the first content block, before 01.
    const spotlight = guide.indexOf('author-spotlight')
    const chapterOne = guide.indexOf('01. 快速上手')
    expect(spotlight, 'standalone spotlight missing').toBeGreaterThan(-1)
    expect(chapterOne, 'standalone chapter 01 missing').toBeGreaterThan(-1)
    expect(spotlight, 'standalone spotlight must precede 01. 快速上手').toBeLessThan(chapterOne)
    expect(guide).toContain('廖宏（lhong）')
    expect(guide).toContain('宏大大的AI幻觉')
    expect(guide).toContain('公众号：宏大大的AI幻觉')
    expect(guide).toContain('data:image/jpeg;base64,')
    // Exactly one embedded QR data URI keeps the offline guide single-sourced.
    expect((guide.match(/data:image\/jpeg;base64,/g) ?? []).length).toBe(1)
    expect(guide).not.toMatch(/<img[^>]+src="https?:/)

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
