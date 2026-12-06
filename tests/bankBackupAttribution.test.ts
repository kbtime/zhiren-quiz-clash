// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { describe, expect, test } from 'vitest'
import type { BankSnapshot } from '../src/engine/battleTypes'
import { exportFullBackupJsonString, parseFullBackupBytes } from '../src/storage/bankParser'

function makeBank(): BankSnapshot {
  return {
    id: 'bank-oss',
    name: '开源版权测试题库',
    language: 'zh',
    createdAt: 1,
    category: '测试分类',
    questions: [
      { id: 'q1', stem: '1+1=?', options: ['1', '2', '3', '4'], answer: 1, difficulty: 'easy' },
      { id: 'q2', stem: '2+2=?', options: ['2', '3', '4', '5'], answer: 2, difficulty: 'easy' },
      { id: 'q3', stem: '3+3=?', options: ['5', '6', '7', '8'], answer: 1, difficulty: 'normal' },
      { id: 'q4', stem: '4+4=?', options: ['6', '7', '8', '9'], answer: 2, difficulty: 'normal' },
    ],
  }
}

const snapshot = { categories: ['测试分类'], custom: [makeBank()] }

function toArrayBuffer(text: string): ArrayBuffer {
  const bytes = new TextEncoder().encode(text)
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

describe('full backup attribution fields (v1.11.0)', () => {
  test('exported full backup carries author + license metadata', () => {
    const json = exportFullBackupJsonString(snapshot, '1.11.0')
    const parsed = JSON.parse(json) as Record<string, unknown>
    expect(parsed.author).toBe('lhong')
    expect(parsed.license).toBe('CC-BY-NC-SA-4.0')
    expect(parsed.kind).toBe('quiz-clash-backup')
    expect(parsed.appVersion).toBe('1.11.0')
  })

  test('exported backup with attribution re-imports losslessly', () => {
    const json = exportFullBackupJsonString(snapshot, '1.11.0')
    const result = parseFullBackupBytes(toArrayBuffer(json))
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.bankCount).toBe(1)
      expect(result.backup.custom[0]!.name).toBe('开源版权测试题库')
    }
  })

  test('legacy v1.10.0 backups without author/license still import (100% backward compatible)', () => {
    const json = JSON.parse(exportFullBackupJsonString(snapshot, '1.10.0')) as Record<string, unknown>
    delete json.author
    delete json.license
    const result = parseFullBackupBytes(toArrayBuffer(JSON.stringify(json)))
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.bankCount).toBe(1)
      expect(result.categoryCount).toBe(1)
    }
  })
})
