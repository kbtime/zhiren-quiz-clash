// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { ARCADE_ICON_NAMES, ArcadeIcon } from '../src/components/ui/ArcadeIcon'

const ROOT = resolve(__dirname, '..')
const CSS = readFileSync(resolve(ROOT, 'src/styles.css'), 'utf-8')
const readSource = (relativePath: string): string => readFileSync(resolve(ROOT, relativePath), 'utf-8')

const BANK_MANAGER = readSource('src/components/BankManagerModal.tsx')
const OSS_MODAL = readSource('src/components/OpenSourceModal.tsx')
const LOBBY_PAGE = readSource('src/pages/LobbyPage.tsx')
const BATTLE_PAGE = readSource('src/pages/BattlePage.tsx')
const TUNING_DRAWER = readSource('src/components/TuningDrawer.tsx')

/** First declaration block for an exact selector prefix. */
function ruleBody(selector: string): string {
  const start = CSS.indexOf(selector)
  expect(start, `missing CSS selector ${selector}`).toBeGreaterThan(-1)
  const open = CSS.indexOf('{', start)
  const close = CSS.indexOf('}', open)
  return CSS.slice(open, close)
}

function pxValue(body: string, property: string): number {
  const match = new RegExp(`${property}\\s*:\\s*(\\d+)px`).exec(body)
  expect(match, `missing ${property} in ${body.slice(0, 48)}`).not.toBeNull()
  return Number(match![1])
}

describe('v1.12.0 large-screen navigation UX baseline', () => {
  test('ArcadeIcon ships the geometric arrow-left glyph in the 24x24 UI set', () => {
    expect(ARCADE_ICON_NAMES).toContain('arrow-left')
    const html = renderToStaticMarkup(createElement(ArcadeIcon, { name: 'arrow-left', size: 18 }))
    expect(html).toContain('data-icon="arrow-left"')
    expect(html).toContain('viewBox="0 0 24 24"')
    expect(html).toContain('width:18px')
    expect(html).toMatch(/<path\s+[^>]*d="M[^"]+"/)
    expect(html).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u)
  })

  test('BankManagerModal has a top-left back button and a labelled close pill', () => {
    expect(BANK_MANAGER).toContain('className="bank-back-btn"')
    expect(BANK_MANAGER).toContain('aria-label="返回上一页"')
    expect(BANK_MANAGER).toContain('<ArcadeIcon name="arrow-left" size={18} />')
    expect(BANK_MANAGER).toContain('className="modal-close-btn modal-close-pill"')
    expect(BANK_MANAGER).toContain('aria-label="关闭题库管理中心"')
    expect(BANK_MANAGER).toMatch(/modal-close-pill[\s\S]{0,200}<span>关闭<\/span>/)
    // 11+ in-page cancel / return affordances share the bright secondary class.
    expect((BANK_MANAGER.match(/bank-cancel-btn/g) ?? []).length).toBeGreaterThanOrEqual(11)
    expect(BANK_MANAGER).toContain('className="backup-panel-close modal-close-pill"')
    expect(BANK_MANAGER).toContain('<span>收起</span>')
    expect(BANK_MANAGER).toContain('backup-panel-foot-close')
  })

  test('OpenSourceModal exposes header close pill plus footer close button', () => {
    expect(OSS_MODAL).toContain('className="oss-modal-close modal-close-pill"')
    expect(OSS_MODAL).toContain('aria-label="关闭开源与离线版弹窗"')
    expect(OSS_MODAL).toContain('className="oss-modal-foot-close"')
    expect(OSS_MODAL).toMatch(/oss-modal-close modal-close-pill[\s\S]{0,220}<span>关闭<\/span>/)
    expect(OSS_MODAL).toMatch(/oss-modal-foot-close[\s\S]{0,200}<span>关闭<\/span>/)
  })

  test('LobbyPage swaps the text arrow for arrow-left and adds explicit popover/rules exits', () => {
    expect(LOBBY_PAGE).toContain('<ArcadeIcon name="arrow-left" size={17} />')
    expect(LOBBY_PAGE).toContain('<span>返回首页</span>')
    expect(LOBBY_PAGE).not.toContain('← 返回首页')
    expect(LOBBY_PAGE).toContain('className="lobby-pop-done-btn"')
    expect(LOBBY_PAGE).toContain('<span>完成</span>')
    expect(LOBBY_PAGE).toContain('className="lobby-rules-close-btn modal-close-pill"')
    expect(LOBBY_PAGE).toContain('aria-label="关闭规则设置"')
    expect(LOBBY_PAGE).toContain('<span>完成设置</span>')
  })

  test('BattlePage uses the Chinese 调参 label and TuningDrawer has a close pill plus done button', () => {
    expect(BATTLE_PAGE).toContain('>调参</button>')
    expect(BATTLE_PAGE).not.toContain('>Tuning</button>')
    expect(BATTLE_PAGE).toContain("aria-controls={drawer ? 'tuning-drawer' : undefined}")
    expect(BATTLE_PAGE).toContain('utility-pause-btn')
    expect(TUNING_DRAWER).toContain('className="modal-close-pill tuning-close-pill"')
    expect(TUNING_DRAWER).toContain('aria-label="关闭调参"')
    expect(TUNING_DRAWER).toContain('>完成并关闭</button>')
  })

  test('touch targets never regress below the large-screen minimums', () => {
    expect(pxValue(ruleBody('.nav-back-btn,'), 'min-height')).toBeGreaterThanOrEqual(44)
    expect(pxValue(ruleBody('.lobby-back-btn,'), 'min-height')).toBeGreaterThanOrEqual(44)
    expect(pxValue(ruleBody('.modal-close-btn,'), 'min-height')).toBeGreaterThanOrEqual(44)
    expect(ruleBody('.modal-close-btn,')).toContain('padding: 0 16px;')
    expect(pxValue(ruleBody('.bank-cancel-btn {'), 'min-height')).toBeGreaterThanOrEqual(38)
    expect(pxValue(ruleBody('.bank-cancel-btn.bank-cancel-btn--compact {'), 'min-height')).toBeGreaterThanOrEqual(34)
    expect(pxValue(ruleBody('.lobby-pop-close {'), 'min-width')).toBeGreaterThanOrEqual(36)
    expect(pxValue(ruleBody('.lobby-pop-close {'), 'min-height')).toBeGreaterThanOrEqual(36)
    expect(pxValue(ruleBody('.lobby-pop-done-btn {'), 'min-height')).toBeGreaterThanOrEqual(38)
    expect(pxValue(ruleBody('.lobby-rules-close-btn {'), 'min-height')).toBeGreaterThanOrEqual(40)
    expect(pxValue(ruleBody('.lobby-rules-apply-btn {'), 'min-height')).toBeGreaterThanOrEqual(44)
    expect(pxValue(ruleBody('.oss-modal-close {'), 'min-height')).toBeGreaterThanOrEqual(40)
    expect(pxValue(ruleBody('.oss-modal-foot-close {'), 'min-height')).toBeGreaterThanOrEqual(40)
    expect(pxValue(ruleBody('.utility button {'), 'min-height')).toBeGreaterThanOrEqual(34)
    expect(pxValue(ruleBody('.pause-actions-grid > button {'), 'min-height')).toBeGreaterThanOrEqual(44)
  })

  test('legacy fallbacks stay intact for the new touch rules', () => {
    expect(CSS).not.toMatch(/(?:^|[;{])[ \t\r\n]*inset\s*:/m)
    expect(CSS).toContain('height: 100vh;')
    expect(CSS).toContain('height: 100dvh;')
  })
})
