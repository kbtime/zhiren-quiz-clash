// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { OpenSourceModal } from '../src/components/OpenSourceModal'
import { ArcadeIcon } from '../src/components/ui/ArcadeIcon'
import {
  APP_AUTHOR,
  APP_AUTHOR_DISPLAY,
  APP_LICENSE,
  APP_LICENSE_LABEL,
  OSS_DOWNLOAD_CENTER_URL,
  OSS_OFFLINE_DOWNLOAD_URL,
  OSS_REPO_URL,
  OSS_SKILL_DIR_URL,
  OSS_SOURCE_ZIP_URL,
  WECHAT_OFFICIAL_ACCOUNT,
  createQuizClashMeta,
} from '../src/config/ossInfo'

const noop = () => {}

function renderModal(): string {
  return renderToStaticMarkup(createElement(OpenSourceModal, { open: true, onClose: noop }))
}

describe('OSS / offline entry (v1.11.0)', () => {
  test('exposes the exact author / license / repository constants', () => {
    expect(APP_AUTHOR).toBe('lhong')
    expect(APP_LICENSE).toBe('CC-BY-NC-SA-4.0')
    expect(APP_LICENSE_LABEL).toBe('CC BY-NC-SA 4.0')
    expect(OSS_REPO_URL).toBe('https://github.com/kbtime/zhiren-quiz-clash')
    expect(OSS_DOWNLOAD_CENTER_URL).toBe('https://zhiren.17m.top/downloads/')
    expect(OSS_OFFLINE_DOWNLOAD_URL).toBe('https://zhiren.17m.top/downloads/quiz-clash-offline-latest.zip')
    expect(OSS_SOURCE_ZIP_URL).toBe('https://zhiren.17m.top/downloads/quiz-clash-source-latest.zip')
    expect(OSS_SKILL_DIR_URL).toBe('https://github.com/kbtime/zhiren-quiz-clash/tree/main/skills/quiz-clash-bank-builder')
  })

  test('createQuizClashMeta returns immutable window metadata', () => {
    const meta = createQuizClashMeta('1.11.0', 'abc1234')
    expect(meta).toEqual({
      app: 'quiz-clash',
      version: '1.11.0',
      sha: 'abc1234',
      author: 'lhong',
      license: 'CC-BY-NC-SA-4.0',
      repo: OSS_REPO_URL,
    })
    expect(Object.isFrozen(meta)).toBe(true)
  })

  test('renders custom code-repo / external-link SVG icons (no emoji)', () => {
    for (const name of ['code-repo', 'external-link'] as const) {
      const html = renderToStaticMarkup(createElement(ArcadeIcon, { name, size: 18 }))
      expect(html).toContain('<svg ')
      expect(html).toContain('viewBox="0 0 24 24"')
      expect(html).toContain(`data-icon="${name}"`)
      expect(html).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u)
    }
  })

  test('modal renders title, copyright badge, license points and 4 safe external links', () => {
    const html = renderModal()
    expect(html).toContain('开源与离线版 · 智刃对决')
    expect(html).toContain('2026 lhong')
    expect(html).toContain('CC BY-NC-SA 4.0')
    expect(html).toContain('role="dialog"')
    expect(html).toContain('aria-modal="true"')

    // License three-point cards.
    expect(html).toContain('data-icon="check"')
    expect(html).toContain('data-icon="sparkle"')
    expect(html).toContain('data-icon="shield"')
    expect(html).toContain('个人学习、家庭亲子、学校教师课堂免费给学生使用')
    expect(html).toContain('二次修改或再分发须同等采用 CC BY-NC-SA 4.0 开源并保留 lhong 署名')
    expect(html).toContain('禁止售卖、嵌入收费产品/课程或商业二次开发')

    // Four download cards, all opening in a new tab with a safe rel.
    for (const url of [OSS_REPO_URL, OSS_OFFLINE_DOWNLOAD_URL, OSS_SOURCE_ZIP_URL, OSS_SKILL_DIR_URL]) {
      expect(html).toContain(`href="${url}"`)
    }
    const githubAnchors = html.match(/<a [^>]*href="https:\/\/github\.com\/kbtime\/zhiren-quiz-clash[^"]*"[^>]*>/g) ?? []
    expect(githubAnchors).toHaveLength(2)
    const domesticAnchors = html.match(/<a [^>]*href="https:\/\/zhiren\.17m\.top\/downloads\/[^"]*"[^>]*>/g) ?? []
    expect(domesticAnchors).toHaveLength(2)
    for (const anchor of [...githubAnchors, ...domesticAnchors]) {
      expect(anchor).toContain('target="_blank"')
      expect(anchor).toContain('rel="noopener noreferrer"')
    }
    expect((html.match(/国内高速直链，免翻墙下载/g) ?? [])).toHaveLength(2)
    expect(html).toContain('解压双击 HTML，老电脑 / 触控电视断网即玩')
    expect(html).toContain('直接打包主分支源码')
  })

  test('file:// protocol renders the offline-mode hint, http(s) does not', () => {
    const originalWindow = (globalThis as { window?: unknown }).window
    try {
      ;(globalThis as { window?: unknown }).window = { location: { protocol: 'file:' } }
      expect(renderModal()).toContain('当前正在本地离线模式运行，联网后可通过上方链接获取最新版与源码。')
      ;(globalThis as { window?: unknown }).window = { location: { protocol: 'https:' } }
      expect(renderModal()).not.toContain('当前正在本地离线模式运行')
    } finally {
      ;(globalThis as { window?: unknown }).window = originalWindow
    }
  })

  test('v1.14.2 renders one labelled header close pill and no duplicate footer close', () => {
    const html = renderModal()
    expect(html).toContain('class="oss-modal-close modal-close-pill"')
    expect(html).toContain('aria-label="关闭开源与离线版弹窗"')
    expect(html).toMatch(/oss-modal-close modal-close-pill[\s\S]*?<span>关闭<\/span>/)
    // v1.14.2: the footer close was removed; exactly one 关闭 affordance remains.
    expect(html).not.toContain('oss-modal-foot-close')
    expect((html.match(/<span>关闭<\/span>/g) ?? []).length).toBe(1)
    expect(html).toContain('保留所有署名与协议声明')
  })

  test('v1.14.1 shows the compact author / WeChat strip between license points and downloads', () => {
    const html = renderModal()
    const strip = html.indexOf('oss-author-strip')
    const downloads = html.indexOf('oss-download-grid')
    expect(strip, 'author strip missing').toBeGreaterThan(-1)
    expect(downloads, 'download grid missing').toBeGreaterThan(-1)
    expect(strip, 'author strip must sit before the download grid').toBeLessThan(downloads)

    expect(html).toContain('data-oss-author="true"')
    expect(html).toContain('本系统由')
    expect(html).toContain('廖宏（lhong）')
    expect(html).toContain('宏大大的AI幻觉')
    expect(html).toContain('公众号：宏大大的AI幻觉')
    expect(html).toContain('微信扫码关注 · 获取更新与更多服务')
    expect(html).toContain('原创独立开发')
    expect(html).toMatch(/<img[^>]*src="[^"]*wechat-qr\.jpg"[^>]*width="104"[^>]*height="104"/)
    expect(APP_AUTHOR_DISPLAY).toBe('廖宏（lhong）')
    expect(WECHAT_OFFICIAL_ACCOUNT).toBe('宏大大的AI幻觉')
  })

  test('closed modal renders nothing', () => {
    expect(renderToStaticMarkup(createElement(OpenSourceModal, { open: false, onClose: noop }))).toBe('')
  })
})
