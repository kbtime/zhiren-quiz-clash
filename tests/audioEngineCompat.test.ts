// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { describe, expect, test } from 'vitest'
import { decodeAudioBuffer } from '../src/engine/audioEngine'

const FAKE_BUFFER = { duration: 1.25, sampleRate: 24000 } as unknown as AudioBuffer

type DecodeFn = (
  data: ArrayBuffer,
  success?: (decoded: AudioBuffer) => void,
  error?: (err: DOMException) => void,
) => Promise<AudioBuffer> | undefined

function makeContext(decodeAudioData: DecodeFn | undefined): BaseAudioContext {
  return { decodeAudioData } as unknown as BaseAudioContext
}

describe('decodeAudioBuffer legacy/modern AudioContext bridge', () => {
  test('resolves through the legacy callback form returning undefined', async () => {
    const ctx = makeContext((_data, success) => {
      success?.(FAKE_BUFFER)
      return undefined
    })
    await expect(decodeAudioBuffer(ctx, new ArrayBuffer(8))).resolves.toBe(FAKE_BUFFER)
  })

  test('resolves through the modern promise form even when callbacks are ignored', async () => {
    const ctx = makeContext(() => Promise.resolve(FAKE_BUFFER))
    await expect(decodeAudioBuffer(ctx, new ArrayBuffer(8))).resolves.toBe(FAKE_BUFFER)
  })

  test('settles exactly once when both callback and promise fire', async () => {
    const ctx = makeContext((_data, success) => {
      success?.(FAKE_BUFFER)
      return Promise.resolve(FAKE_BUFFER)
    })
    await expect(decodeAudioBuffer(ctx, new ArrayBuffer(8))).resolves.toBe(FAKE_BUFFER)
  })

  test('rejects when the legacy error callback fires', async () => {
    const ctx = makeContext((_data, _success, error) => {
      error?.(new DOMException('bad data', 'EncodingError'))
      return undefined
    })
    await expect(decodeAudioBuffer(ctx, new ArrayBuffer(8))).rejects.toBeInstanceOf(DOMException)
  })

  test('rejects when decodeAudioData throws synchronously', async () => {
    const ctx = makeContext(() => {
      throw new TypeError('decode exploded')
    })
    await expect(decodeAudioBuffer(ctx, new ArrayBuffer(8))).rejects.toThrow('decode exploded')
  })

  test('rejects with AUDIO_DECODE_UNSUPPORTED when the context cannot decode', async () => {
    const ctx = makeContext(undefined)
    await expect(decodeAudioBuffer(ctx, new ArrayBuffer(8))).rejects.toThrow('AUDIO_DECODE_UNSUPPORTED')
  })
})
