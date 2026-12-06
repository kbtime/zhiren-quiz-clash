// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0

/**
 * Centralised open-source / copyright constants for 智刃对决 · QUIZ CLASH.
 *
 * A single source of truth for the author, license and public repository links so
 * that the home page, the "open source & offline" modal and the startup window
 * metadata never drift apart.
 */
export const APP_AUTHOR = 'lhong'
/** Human-readable author name used by the v1.14.1 copyright spotlights. */
export const APP_AUTHOR_DISPLAY = '廖宏（lhong）'
/** Official WeChat account that publishes updates, bank templates and licensing. */
export const WECHAT_OFFICIAL_ACCOUNT = '宏大大的AI幻觉'
export const APP_LICENSE = 'CC-BY-NC-SA-4.0'
export const APP_LICENSE_LABEL = 'CC BY-NC-SA 4.0'
export const OSS_REPO_URL = 'https://github.com/kbtime/zhiren-quiz-clash'
export const OSS_ONLINE_URL = 'https://zhiren.17m.top/'
export const OSS_DOWNLOAD_CENTER_URL = 'https://zhiren.17m.top/downloads/'
export const OSS_OFFLINE_DOWNLOAD_URL = 'https://zhiren.17m.top/downloads/quiz-clash-offline-latest.zip'
export const OSS_SOURCE_ZIP_URL = 'https://zhiren.17m.top/downloads/quiz-clash-source-latest.zip'
export const OSS_SKILL_DIR_URL = 'https://github.com/kbtime/zhiren-quiz-clash/tree/main/skills/quiz-clash-bank-builder'

export interface QuizClashMeta {
  readonly app: string
  readonly version: string
  readonly sha: string
  readonly author: typeof APP_AUTHOR
  readonly license: typeof APP_LICENSE
  readonly repo: typeof OSS_REPO_URL
}

export function createQuizClashMeta(version: string, sha: string): QuizClashMeta {
  return Object.freeze({
    app: 'quiz-clash',
    version,
    sha,
    author: APP_AUTHOR,
    license: APP_LICENSE,
    repo: OSS_REPO_URL,
  })
}
