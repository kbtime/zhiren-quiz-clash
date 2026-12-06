// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import {
  OSS_OFFLINE_DOWNLOAD_URL,
  OSS_REPO_URL,
  OSS_SOURCE_ZIP_URL,
} from '../src/config/ossInfo'
import { HomePage } from '../src/pages/HomePage'
import type { HomePageProps } from '../src/pages/HomePage'

const noop = () => {}

function html(props: Partial<HomePageProps> = {}): string {
  return renderToStaticMarkup(createElement(HomePage, {
    customBanks: [],
    muted: false,
    onToggleMute: noop,
    onToggleFullscreen: noop,
    isFullscreen: false,
    perfMode: 'standard',
    onTogglePerfMode: noop,
    onStartPvp: noop,
    onStartPve: noop,
    onOpenBankManager: noop,
    ...props,
  }))
}

describe('HomePage OSS / offline entry (v1.11.0)', () => {
  test('renders the compact open-source topbar button with the code-repo icon', () => {
    const markup = html()
    expect(markup).toContain('top-action-oss')
    expect(markup).toContain('data-icon="code-repo"')
    expect(markup).toContain('开源 &amp; 离线版')
    // Button must sit before the perf-mode toggle inside .topbar-right.
    const topbarRight = markup.slice(markup.indexOf('topbar-right'))
    expect(topbarRight.indexOf('开源 &amp; 离线版')).toBeLessThan(topbarRight.indexOf('标准画质'))
  })

  test('footer exposes repo / offline / source links and the CC license button', () => {
    const markup = html()
    expect(markup).toContain('home-footer-links')
    expect(markup).toContain(`href="${OSS_REPO_URL}"`)
    expect(markup).toContain(`href="${OSS_OFFLINE_DOWNLOAD_URL}"`)
    expect(markup).toContain(`href="${OSS_SOURCE_ZIP_URL}"`)
    expect(OSS_OFFLINE_DOWNLOAD_URL).toBe('https://zhiren.17m.top/downloads/quiz-clash-offline-latest.zip')
    expect(OSS_SOURCE_ZIP_URL).toBe('https://zhiren.17m.top/downloads/quiz-clash-source-latest.zip')
    expect(markup).toContain('开源仓库')
    expect(markup).toContain('离线解压包')
    expect(markup).toContain('源码包')
    expect(markup).toContain('home-footer-license')
    expect(markup).toContain('CC BY-NC-SA 4.0')
  })

  test('footer version line ends with the lhong copyright attribution', () => {
    const markup = html()
    expect(markup).toMatch(/home-version[^>]*>v1\.12\.0 · [^<]+ · © lhong</)
  })

  test('open-source modal stays unmounted until the entry is clicked', () => {
    expect(html()).not.toContain('oss-modal-layer')
  })
})
