// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import type { Side } from '../engine/battleTypes'

export const BUILTIN_BANK_IDS = [
  'grade7-en',
  'grade1-math',
  'chinese-poetry',
  'life-science',
] as const

export const DEFAULT_BANK_IDS: Readonly<Record<Side, string>> = {
  P1: 'grade7-en',
  P2: 'grade1-math',
}

export const BUILTIN_BANK_COUNT = 4
export const BUILTIN_QUESTION_TOTAL = 140
