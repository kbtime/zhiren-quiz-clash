// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { describe, expect, test } from 'vitest'
import {
  LICENSE_BANNER,
  injectOfflineLicenseBanners,
  prependLicenseBanner,
} from '../src/build/licenseBanner'

const BANNER_RE = /\/\*! Quiz Clash/g

/**
 * Build a realistic viteSingleFile document. The inlined JS deliberately contains
 * React DOM's ``o.innerHTML=`<script><\/script>` `` string literal, which the old
 * global `/<script[^>]*>/g` replacement corrupted by injecting the banner inside it.
 */
function singleFileHtml(): string {
  const js =
    'var ReactDOM=function(){};' +
    'o.innerHTML=`<script><\\/script>`;' +
    'var styleLiteral=`<style>`;' +
    'var topLevelLookalike="<script type=\\"module\\">";'
  return (
    '<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8">' +
    '<script type="module" crossorigin>' + js + '</script>' +
    '<style rel="stylesheet" crossorigin>body{color:#fff}</style>' +
    '</head><body><div id="root"></div></body></html>'
  )
}

describe('offline license banner injection (viteSingleFile safety)', () => {
  test('injects the banner exactly twice: top-level script and top-level style only', () => {
    const html = singleFileHtml()
    const output = injectOfflineLicenseBanners(html)
    expect(output.match(BANNER_RE)).toHaveLength(2)
    expect(output).toContain(`<script type="module" crossorigin>\n${LICENSE_BANNER}`)
    expect(output).toContain(`<style rel="stylesheet" crossorigin>\n${LICENSE_BANNER}`)
  })

  test('never touches the React DOM `<script><\\/script>` string literal or lookalike tags', () => {
    const html = singleFileHtml()
    const output = injectOfflineLicenseBanners(html)

    // The literal must survive byte-for-byte and must not contain an injected banner.
    expect(output).toContain('o.innerHTML=`<script><\\/script>`;')
    expect(output).not.toContain(`o.innerHTML=\`<script>\n${LICENSE_BANNER}`)
    expect(output).toContain('var styleLiteral=`<style>`;')
    expect(output).toContain('var topLevelLookalike="<script type=\\"module\\">";')

    // No third banner sneaked into the inlined JS body.
    const scriptOpen = output.indexOf('<script type="module"')
    const scriptClose = output.indexOf('</script>', scriptOpen)
    const scriptBody = output.slice(scriptOpen, scriptClose)
    expect(scriptBody.match(BANNER_RE)).toHaveLength(1)
  })

  test('injection is idempotent and never duplicates an existing banner', () => {
    const once = injectOfflineLicenseBanners(singleFileHtml())
    const twice = injectOfflineLicenseBanners(once)
    expect(twice).toBe(once)
    expect(twice.match(BANNER_RE)).toHaveLength(2)
  })

  test('handles documents where the style tag comes before the module script', () => {
    const html =
      '<!doctype html><html><head><style>a{color:red}</style>' +
      '<script type="module">var x=`<script>`;</script></head><body></body></html>'
    const output = injectOfflineLicenseBanners(html)
    expect(output.match(BANNER_RE)).toHaveLength(2)
    expect(output).toContain(`<style>\n${LICENSE_BANNER}`)
    expect(output).toContain(`<script type="module">\n${LICENSE_BANNER}`)
    expect(output).toContain('var x=`<script>`;')
  })

  test('prependLicenseBanner is idempotent for online JS/CSS assets', () => {
    expect(prependLicenseBanner('const a = 1\n')).toBe(LICENSE_BANNER + 'const a = 1\n')
    expect(prependLicenseBanner(LICENSE_BANNER + 'const a = 1\n')).toBe(LICENSE_BANNER + 'const a = 1\n')
  })
})
