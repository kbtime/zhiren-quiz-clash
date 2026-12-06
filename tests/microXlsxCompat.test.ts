// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { constants, deflateRawSync } from 'node:zlib'
import { afterEach, describe, expect, test } from 'vitest'
import {
  MicroXlsxError,
  crc32,
  inflateRaw,
  inflateRawFallback,
  readXlsxFirstSheet,
  unzipEntries,
} from '../src/storage/microXlsx'

const enc = new TextEncoder()
const dec = new TextDecoder()

const REAL_SAMPLE = resolve(__dirname, '..', 'skills', 'quiz-clash-bank-builder', 'examples', 'sample-bank.xlsx')

interface ZipEntrySpec {
  name: string
  data: Uint8Array
  /** 'store' keeps bytes verbatim; 'deflate' compresses; 'raw' injects a pre-built raw-deflate payload. */
  mode?: 'store' | 'deflate' | 'raw'
  payload?: Uint8Array
  spoofUncompressedSize?: number
}

function buildZip(entries: ZipEntrySpec[]): Uint8Array {
  const localParts: Uint8Array[] = []
  const centralParts: Uint8Array[] = []
  let offset = 0

  for (const entry of entries) {
    const nameBytes = enc.encode(entry.name)
    const raw = entry.data
    const deflated = entry.mode === 'deflate'
    const payload = entry.payload ?? (deflated ? new Uint8Array(deflateRawSync(raw)) : raw)
    const method = entry.mode === 'store' ? 0 : 8
    const checksum = crc32(raw)
    const declaredUncompressed = entry.spoofUncompressedSize ?? raw.length

    const local = new Uint8Array(30 + nameBytes.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(6, 0x0800, true)
    lv.setUint16(8, method, true)
    lv.setUint32(14, checksum, true)
    lv.setUint32(18, payload.length, true)
    lv.setUint32(22, declaredUncompressed, true)
    lv.setUint16(26, nameBytes.length, true)
    local.set(nameBytes, 30)
    localParts.push(local, payload)

    const central = new Uint8Array(46 + nameBytes.length)
    const cv = new DataView(central.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(8, 0x0800, true)
    cv.setUint16(10, method, true)
    cv.setUint32(16, checksum, true)
    cv.setUint32(20, payload.length, true)
    cv.setUint32(24, declaredUncompressed, true)
    cv.setUint16(28, nameBytes.length, true)
    cv.setUint32(42, offset, true)
    central.set(nameBytes, 46)
    centralParts.push(central)

    offset += local.length + payload.length
  }

  let centralSize = 0
  for (const part of centralParts) centralSize += part.length
  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, entries.length, true)
  ev.setUint16(10, entries.length, true)
  ev.setUint32(12, centralSize, true)
  ev.setUint32(16, offset, true)

  const total = offset + centralSize + eocd.length
  const out = new Uint8Array(total)
  let pos = 0
  for (const part of [...localParts, ...centralParts]) {
    out.set(part, pos)
    pos += part.length
  }
  out.set(eocd, pos)
  return out
}

function fixturePayloads(): Uint8Array[] {
  return [
    enc.encode(''),
    enc.encode('a'),
    enc.encode('Quiz Clash deflate parity — 智刃对决 · 中文题干 · 3/4 · café'),
    enc.encode('A'.repeat(70_000)),
    enc.encode('重复模式 repeat-pattern-'.repeat(4_000)),
    Uint8Array.from({ length: 4_096 }, (_, i) => (i * 31 + 7) & 0xff),
  ]
}

const originalDecompressionStream = globalThis.DecompressionStream

function disableNativeDecompression() {
  ;(globalThis as { DecompressionStream?: unknown }).DecompressionStream = undefined
}

afterEach(() => {
  ;(globalThis as { DecompressionStream?: unknown }).DecompressionStream = originalDecompressionStream
})

describe('zero-dependency RFC1951 inflate fallback (Chrome < 103 / old WebViews)', () => {
  test('pure-JS fallback round-trips STORED, FIXED Huffman and DYNAMIC Huffman streams byte-for-byte', () => {
    for (const raw of fixturePayloads()) {
      const stored = new Uint8Array(deflateRawSync(raw, { level: 0 }))
      const fixed = new Uint8Array(deflateRawSync(raw, { strategy: constants.Z_FIXED }))
      const dynamic = new Uint8Array(deflateRawSync(raw))
      for (const compressed of [stored, fixed, dynamic]) {
        const out = inflateRawFallback(compressed, 1024 * 1024)
        expect(dec.decode(out)).toBe(dec.decode(raw))
      }
    }
  })

  test('fallback enforces maxOutputBytes for every block type (ZIP-bomb guard)', () => {
    const raw = new Uint8Array(64 * 1024).fill(65)
    const stored = new Uint8Array(deflateRawSync(raw, { level: 0 }))
    const fixed = new Uint8Array(deflateRawSync(raw, { strategy: constants.Z_FIXED }))
    const dynamic = new Uint8Array(deflateRawSync(raw))
    for (const compressed of [stored, fixed, dynamic]) {
      expect(() => inflateRawFallback(compressed, 4096)).toThrow(MicroXlsxError)
      try {
        inflateRawFallback(compressed, 4096)
      } catch (err) {
        expect((err as MicroXlsxError).code).toBe('FILE_LIMIT')
      }
    }
  })

  test('fallback rejects truncated / corrupt deflate byte streams', () => {
    const compressed = new Uint8Array(deflateRawSync(enc.encode('hello world'.repeat(100))))
    expect(() => inflateRawFallback(compressed.subarray(0, compressed.length - 4), 1_000_000)).toThrow(MicroXlsxError)
    expect(() => inflateRawFallback(new Uint8Array([0xff, 0xff, 0xff, 0xff]), 1_000_000)).toThrow(MicroXlsxError)
  })

  test('inflateRaw native path and pure-JS fallback agree exactly', async () => {
    for (const raw of fixturePayloads()) {
      const compressed = new Uint8Array(deflateRawSync(raw))
      const nativeOut = await inflateRaw(compressed, 4 * 1024 * 1024)
      const fallbackOut = inflateRawFallback(compressed, 4 * 1024 * 1024)
      expect(Array.from(nativeOut)).toEqual(Array.from(fallbackOut))
      expect(dec.decode(fallbackOut)).toBe(dec.decode(raw))
    }
  })

  test('parses the committed real sample-bank.xlsx identically with DecompressionStream disabled', async () => {
    const bytes = new Uint8Array(readFileSync(REAL_SAMPLE))
    const nativeSheet = await readXlsxFirstSheet(bytes)
    expect(nativeSheet.rows.length).toBeGreaterThan(4)

    disableNativeDecompression()
    expect(typeof DecompressionStream === 'function').toBe(false)
    const fallbackSheet = await readXlsxFirstSheet(bytes)
    expect(fallbackSheet).toEqual(nativeSheet)

    const files = await unzipEntries(bytes)
    expect(files.size).toBeGreaterThan(3)
  })

  test('parses a multi-sheet Chinese workbook with sharedStrings + formulas + FIXED Huffman under fallback', async () => {
    const workbookXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets><sheet name="语文题库" sheetId="1" r:id="rId1"/><sheet name="备用表" sheetId="2" r:id="rId2"/></sheets>' +
      '</workbook>'
    const relsXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Target="worksheets/sheet2.xml"/>' +
      '</Relationships>'
    const sstXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="3" uniqueCount="3">' +
      '<si><t>题目</t></si>' +
      '<si><r><t>选</t></r><r><t>项A · 中文</t></r></si>' +
      '<si><t xml:space="preserve"> 首尾空格 </t></si>' +
      '</sst>'
    const sheetXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>' +
      '<row r="2"><c r="A2" t="inlineStr"><is><t>公式与中文混合</t></is></c><c r="B2"><f>SUM(1,2)</f><v>3</v></c></row>' +
      '</sheetData></worksheet>'
    const secondSheetXml = '<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData/></worksheet>'

    const fixed = (raw: Uint8Array) => new Uint8Array(deflateRawSync(raw, { strategy: constants.Z_FIXED }))
    const zip = buildZip([
      { name: 'xl/workbook.xml', data: enc.encode(workbookXml), mode: 'raw', payload: fixed(enc.encode(workbookXml)) },
      { name: 'xl/_rels/workbook.xml.rels', data: enc.encode(relsXml), mode: 'deflate' },
      { name: 'xl/sharedStrings.xml', data: enc.encode(sstXml), mode: 'raw', payload: fixed(enc.encode(sstXml)) },
      { name: 'xl/worksheets/sheet1.xml', data: enc.encode(sheetXml), mode: 'deflate' },
      { name: 'xl/worksheets/sheet2.xml', data: enc.encode(secondSheetXml), mode: 'store' },
    ])

    const nativeSheet = await readXlsxFirstSheet(zip)
    expect(nativeSheet.sheetName).toBe('语文题库')
    expect(nativeSheet.rows).toHaveLength(2)
    expect(nativeSheet.rows[0]!.cells.get(0)).toEqual({ kind: 'text', value: '题目' })
    expect(nativeSheet.rows[0]!.cells.get(1)).toEqual({ kind: 'text', value: '选项A · 中文' })
    expect(nativeSheet.rows[0]!.cells.get(2)).toEqual({ kind: 'text', value: ' 首尾空格 ' })
    expect(nativeSheet.rows[1]!.cells.get(1)).toEqual({ kind: 'formula', value: '=SUM(1,2)' })

    disableNativeDecompression()
    const fallbackSheet = await readXlsxFirstSheet(zip)
    expect(fallbackSheet).toEqual(nativeSheet)
  })

  test('unzipEntries still blocks spoofed ZIP bombs when native DecompressionStream is missing', async () => {
    const bomb = new Uint8Array(96 * 1024).fill(66)
    const zip = buildZip([
      { name: 'xl/worksheets/sheet1.xml', data: bomb, mode: 'deflate', spoofUncompressedSize: 8 },
    ])
    disableNativeDecompression()
    await expect(unzipEntries(zip, { maxEntryBytes: 4096, maxTotalBytes: 8192 })).rejects.toMatchObject({
      code: 'FILE_LIMIT',
    })
  })
})
