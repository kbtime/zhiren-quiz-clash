// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
/// <reference types="vite/client" />

declare const __APP_VERSION__: string
declare const __GIT_SHA__: string

declare module 'virtual:character-assets' {
  export const inlineSprites: Readonly<Record<string, string>> | null
  export const inlineMetrics: { readonly characters: Record<string, unknown> } | null
}

declare module 'virtual:audio-assets' {
  export const inlineAudio: Readonly<Record<string, string>> | null
}

declare module 'virtual:bank-parser-worker' {
  export function createBankParserWorker(): Worker | null
}

interface QuizClashWindowMeta {
  readonly app: string
  readonly version: string
  readonly sha: string
  readonly author: 'lhong'
  readonly license: 'CC-BY-NC-SA-4.0'
  readonly repo: string
}

interface Window {
  readonly __QUIZ_CLASH_META__?: QuizClashWindowMeta
}
