// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0

/**
 * Build-time license banner helpers for 智刃对决 · QUIZ CLASH.
 *
 * The offline build inlines the whole JS bundle into a top-level
 * `<script type="module">` and the CSS into a top-level `<style>` tag. A naive
 * global regex over the final HTML is unsafe: the inlined React DOM source itself
 * contains the string literal ``o.innerHTML=`<script><\/script>` ``, so a global
 * `/(<script[^>]*>)/g` replacement would inject the banner *inside* that JS string.
 *
 * `injectOfflineLicenseBanners` therefore walks the document linearly, skips over
 * `<script>` / `<style>` element bodies, and injects the banner exactly once at the
 * head of the top-level `<script type="module">` and top-level `<style>` elements.
 */
export const LICENSE_BANNER =
  '/*! Quiz Clash (智刃对决) | Copyright (c) 2026 lhong | CC-BY-NC-SA-4.0 | https://github.com/kbtime/zhiren-quiz-clash */\n'

export function prependLicenseBanner(code: string, banner: string = LICENSE_BANNER): string {
  return code.startsWith(banner) ? code : banner + code
}

function hasBannerAt(html: string, contentStart: number, banner: string): boolean {
  // Allow the newline/whitespace our injector prepends before the banner comment.
  const window = html.slice(contentStart, contentStart + banner.length + 16)
  return window.trimStart().startsWith(banner.trimStart())
}

function findOpeningTag(
  lowerHtml: string,
  from: number,
): Readonly<{ index: number; name: 'script' | 'style' }> | null {
  let cursor = from
  while (cursor < lowerHtml.length) {
    const scriptIdx = lowerHtml.indexOf('<script', cursor)
    const styleIdx = lowerHtml.indexOf('<style', cursor)
    if (scriptIdx === -1 && styleIdx === -1) return null
    const useScript = scriptIdx !== -1 && (styleIdx === -1 || scriptIdx < styleIdx)
    const index = useScript ? scriptIdx : styleIdx
    const name = useScript ? 'script' : 'style'
    const after = lowerHtml.charAt(index + name.length + 1)
    if (after === '' || after === '>' || after === '/' || /\s/.test(after)) {
      return { index, name }
    }
    cursor = index + name.length + 1
  }
  return null
}

/**
 * Injects the license banner exactly twice into an offline single-file HTML:
 * once at the head of the first top-level `<script type="module">` and once at the
 * head of the first top-level `<style>`. Never mutates inlined JS/CSS string literals.
 */
export function injectOfflineLicenseBanners(html: string, banner: string = LICENSE_BANNER): string {
  const lowerHtml = html.toLowerCase()
  let result = ''
  let cursor = 0
  let styleInjected = false
  let moduleScriptInjected = false

  while (cursor < html.length) {
    const tag = findOpeningTag(lowerHtml, cursor)
    if (!tag) {
      result += html.slice(cursor)
      break
    }
    const gt = html.indexOf('>', tag.index)
    if (gt === -1) {
      result += html.slice(cursor)
      break
    }
    result += html.slice(cursor, gt + 1)
    const openTag = html.slice(tag.index, gt + 1)

    if (tag.name === 'style') {
      if (!styleInjected && !hasBannerAt(html, gt + 1, banner)) {
        result += '\n' + banner
        styleInjected = true
      }
      const closeIdx = lowerHtml.indexOf('</style', gt + 1)
      if (closeIdx === -1) {
        result += html.slice(gt + 1)
        cursor = html.length
        break
      }
      result += html.slice(gt + 1, closeIdx)
      cursor = closeIdx
      continue
    }

    const isModuleScript = /\btype\s*=\s*["']?module\b/i.test(openTag)
    if (!moduleScriptInjected && isModuleScript && !hasBannerAt(html, gt + 1, banner)) {
      result += '\n' + banner
      moduleScriptInjected = true
    }
    const closeIdx = lowerHtml.indexOf('</script', gt + 1)
    if (closeIdx === -1) {
      result += html.slice(gt + 1)
      cursor = html.length
      break
    }
    result += html.slice(gt + 1, closeIdx)
    cursor = closeIdx
  }

  return result
}
