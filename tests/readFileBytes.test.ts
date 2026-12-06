// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { readFileAsArrayBuffer } from '../src/storage/readFileBytes'

const PAYLOAD = Uint8Array.from([0, 1, 2, 3, 250, 251, 252]).buffer
const originalFileReader = (globalThis as { FileReader?: unknown }).FileReader

type ReaderBehavior = 'success' | 'error' | 'abort'
let behavior: ReaderBehavior = 'success'

class FakeFileReader {
  result: ArrayBuffer | null = null
  error: Error | null = null
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null

  readAsArrayBuffer(_file: Blob): void {
    setTimeout(() => {
      if (behavior === 'success') {
        this.result = PAYLOAD.slice(0)
        this.onload?.()
      } else if (behavior === 'error') {
        this.error = new Error('file reader exploded')
        this.onerror?.()
      } else {
        this.onabort?.()
      }
    }, 0)
  }
}

beforeEach(() => {
  behavior = 'success'
  ;(globalThis as { FileReader?: unknown }).FileReader = FakeFileReader
})

afterEach(() => {
  ;(globalThis as { FileReader?: unknown }).FileReader = originalFileReader
})

describe('readFileAsArrayBuffer cross-browser blob reader', () => {
  test('uses the modern promise API when Blob.prototype.arrayBuffer exists', async () => {
    const file = new Blob([new Uint8Array(PAYLOAD)])
    const bytes = await readFileAsArrayBuffer(file)
    expect(new Uint8Array(bytes)).toEqual(new Uint8Array(PAYLOAD))
  })

  test('degrades to FileReader when file.arrayBuffer is missing (legacy WebView)', async () => {
    const legacyFile = { size: PAYLOAD.byteLength, type: 'application/json' } as unknown as Blob
    const bytes = await readFileAsArrayBuffer(legacyFile)
    expect(new Uint8Array(bytes)).toEqual(new Uint8Array(PAYLOAD))
  })

  test('degrades to FileReader when the promise API rejects mid-flight', async () => {
    const brokenFile = {
      size: PAYLOAD.byteLength,
      arrayBuffer: () => Promise.reject(new Error('not implemented')),
    } as unknown as Blob
    const bytes = await readFileAsArrayBuffer(brokenFile)
    expect(new Uint8Array(bytes)).toEqual(new Uint8Array(PAYLOAD))
  })

  test('rejects when FileReader reports an error', async () => {
    behavior = 'error'
    const legacyFile = { size: 1 } as unknown as Blob
    await expect(readFileAsArrayBuffer(legacyFile)).rejects.toThrow('file reader exploded')
  })

  test('rejects when the read is aborted', async () => {
    behavior = 'abort'
    const legacyFile = { size: 1 } as unknown as Blob
    await expect(readFileAsArrayBuffer(legacyFile)).rejects.toThrow('读取本地文件已取消')
  })

  test('rejects with a friendly message when neither API is available', async () => {
    ;(globalThis as { FileReader?: unknown }).FileReader = undefined
    const legacyFile = { size: 1 } as unknown as Blob
    await expect(readFileAsArrayBuffer(legacyFile)).rejects.toThrow('当前浏览器不支持读取本地文件')
  })
})
