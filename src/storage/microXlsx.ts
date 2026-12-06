// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
const ZIP_LOCAL_HEADER_SIG = 0x04034b50
const ZIP_CENTRAL_DIR_SIG = 0x02014b50
const ZIP_EOCD_SIG = 0x06054b50

export const MICRO_XLSX_MAX_ENTRIES = 512
export const MICRO_XLSX_MAX_ENTRY_BYTES = 16 * 1024 * 1024
export const MICRO_XLSX_MAX_TOTAL_BYTES = 32 * 1024 * 1024

export class MicroXlsxError extends Error {
  readonly code: 'FILE_LIMIT' | 'READ'
  constructor(code: 'FILE_LIMIT' | 'READ', message: string) {
    super(message)
    this.name = 'MicroXlsxError'
    this.code = code
  }
}

export type MicroXlsxCell =
  | Readonly<{ kind: 'text'; value: string }>
  | Readonly<{ kind: 'formula'; value: string }>
  | Readonly<{ kind: 'error'; value: string }>

export interface MicroXlsxRow {
  readonly rowNumber: number // 1-based physical Excel row number
  readonly cells: ReadonlyMap<number, MicroXlsxCell> // 0-based column index -> cell
}

export interface MicroXlsxSheet {
  readonly sheetName: string
  readonly rows: readonly MicroXlsxRow[]
  readonly minCol: number
  readonly maxCol: number
  readonly minRow: number
  readonly maxRow: number
}

const utf8Decoder = new TextDecoder('utf-8')
const utf8Encoder = new TextEncoder()

// Standard IEEE 802.3 CRC-32 lookup table
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    }
    table[i] = c >>> 0
  }
  return table
})()

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < data.length; i++) {
    crc = CRC32_TABLE[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

export function encodeCol(colIndex: number): string {
  let n = colIndex + 1
  let out = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    out = String.fromCharCode(65 + rem) + out
    n = Math.floor((n - 1) / 26)
  }
  return out
}

export function decodeCol(colLetters: string): number {
  let col = 0
  for (let i = 0; i < colLetters.length; i++) {
    const code = colLetters.charCodeAt(i)
    const upper = code >= 97 && code <= 122 ? code - 32 : code
    if (upper < 65 || upper > 90) return -1
    col = col * 26 + (upper - 64)
  }
  return col - 1
}

function parseCellRef(ref: string): { col: number; row: number } | null {
  const match = /^([A-Za-z]+)(\d+)$/.exec(ref.trim())
  if (!match) return null
  const col = decodeCol(match[1]!)
  const row = Number(match[2])
  if (col < 0 || !Number.isInteger(row) || row <= 0) return null
  return { col, row }
}

export interface ZipEntryInput {
  readonly name: string
  readonly data: Uint8Array
}

export function createZipStore(entries: readonly ZipEntryInput[]): Uint8Array {
  const localParts: Uint8Array[] = []
  const centralParts: Uint8Array[] = []
  let offset = 0

  for (const entry of entries) {
    const nameBytes = utf8Encoder.encode(entry.name)
    const data = entry.data
    const checksum = crc32(data)

    const local = new Uint8Array(30 + nameBytes.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, ZIP_LOCAL_HEADER_SIG, true)
    lv.setUint16(4, 20, true) // version needed: 2.0
    lv.setUint16(6, 0x0800, true) // UTF-8 filename flag
    lv.setUint16(8, 0, true) // method: Store
    lv.setUint16(10, 0, true) // mod time
    lv.setUint16(12, 0x5421, true) // mod date (2022-01-01)
    lv.setUint32(14, checksum, true)
    lv.setUint32(18, data.length, true)
    lv.setUint32(22, data.length, true)
    lv.setUint16(26, nameBytes.length, true)
    lv.setUint16(28, 0, true)
    local.set(nameBytes, 30)

    localParts.push(local, data)

    const central = new Uint8Array(46 + nameBytes.length)
    const cv = new DataView(central.buffer)
    cv.setUint32(0, ZIP_CENTRAL_DIR_SIG, true)
    cv.setUint16(4, 20, true) // version made by
    cv.setUint16(6, 20, true) // version needed
    cv.setUint16(8, 0x0800, true) // UTF-8 filename flag
    cv.setUint16(10, 0, true) // method: Store
    cv.setUint16(12, 0, true)
    cv.setUint16(14, 0x5421, true)
    cv.setUint32(16, checksum, true)
    cv.setUint32(20, data.length, true)
    cv.setUint32(24, data.length, true)
    cv.setUint16(28, nameBytes.length, true)
    cv.setUint16(30, 0, true)
    cv.setUint16(32, 0, true)
    cv.setUint16(34, 0, true)
    cv.setUint16(36, 0, true)
    cv.setUint32(38, 0, true)
    cv.setUint32(42, offset, true)
    central.set(nameBytes, 46)

    centralParts.push(central)
    offset += local.length + data.length
  }

  let centralSize = 0
  for (const part of centralParts) centralSize += part.length

  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, ZIP_EOCD_SIG, true)
  ev.setUint16(4, 0, true)
  ev.setUint16(6, 0, true)
  ev.setUint16(8, entries.length, true)
  ev.setUint16(10, entries.length, true)
  ev.setUint32(12, centralSize, true)
  ev.setUint32(16, offset, true)
  ev.setUint16(20, 0, true)

  const totalSize = offset + centralSize + eocd.length
  const out = new Uint8Array(totalSize)
  let pos = 0
  for (const part of localParts) {
    out.set(part, pos)
    pos += part.length
  }
  for (const part of centralParts) {
    out.set(part, pos)
    pos += part.length
  }
  out.set(eocd, pos)
  return out
}

interface CentralEntry {
  readonly name: string
  readonly method: number
  readonly compressedSize: number
  readonly uncompressedSize: number
  readonly localHeaderOffset: number
}

function normalizeZipPath(raw: string): string {
  return raw.replace(/\\/g, '/').replace(/^\/+/, '')
}

function parseZipDirectory(
  bytes: Uint8Array,
  limits: { maxEntries: number; maxEntryBytes: number; maxTotalBytes: number; checkAllDeclared?: boolean },
): Map<string, CentralEntry> {
  if (bytes.byteLength < 22) {
    throw new MicroXlsxError('FILE_LIMIT', '文件不是有效的 XLSX 压缩包')
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const head = view.getUint32(0, true)
  if (head !== ZIP_LOCAL_HEADER_SIG && head !== ZIP_EOCD_SIG) {
    throw new MicroXlsxError('FILE_LIMIT', '文件头不符合 XLSX (ZIP) 格式')
  }

  let eocd = -1
  const minOffset = Math.max(0, bytes.byteLength - 65557)
  for (let offset = bytes.byteLength - 22; offset >= minOffset; offset--) {
    if (view.getUint32(offset, true) === ZIP_EOCD_SIG) {
      const commentLen = view.getUint16(offset + 20, true)
      if (offset + 22 + commentLen === bytes.byteLength) {
        eocd = offset
        break
      }
      if (eocd === -1) eocd = offset
    }
  }
  if (eocd === -1) {
    throw new MicroXlsxError('FILE_LIMIT', 'XLSX 压缩包结构损坏（缺少目录尾记录）')
  }

  const entryCount = view.getUint16(eocd + 10, true)
  if (entryCount > limits.maxEntries) {
    throw new MicroXlsxError('FILE_LIMIT', `XLSX 内部条目数 (${entryCount}) 超过上限 (${limits.maxEntries})`)
  }
  const cdOffset = view.getUint32(eocd + 16, true)
  if (cdOffset > bytes.byteLength) {
    throw new MicroXlsxError('READ', 'XLSX 中央目录偏移无效')
  }

  const entries = new Map<string, CentralEntry>()
  let ptr = cdOffset
  let totalDeclared = 0
  const checkAllDeclared = limits.checkAllDeclared !== false

  for (let i = 0; i < entryCount; i++) {
    if (ptr + 46 > bytes.byteLength) {
      throw new MicroXlsxError('READ', 'XLSX 中央目录记录截断')
    }
    if (view.getUint32(ptr, true) !== ZIP_CENTRAL_DIR_SIG) {
      throw new MicroXlsxError('READ', 'XLSX 中央目录签名损坏')
    }
    const method = view.getUint16(ptr + 10, true)
    const compressedSize = view.getUint32(ptr + 20, true)
    const uncompressedSize = view.getUint32(ptr + 24, true)
    const nameLen = view.getUint16(ptr + 28, true)
    const extraLen = view.getUint16(ptr + 30, true)
    const commentLen = view.getUint16(ptr + 32, true)
    const localHeaderOffset = view.getUint32(ptr + 42, true)

    if (ptr + 46 + nameLen + extraLen + commentLen > bytes.byteLength) {
      throw new MicroXlsxError('READ', 'XLSX 目录条目长度越界')
    }
    if (checkAllDeclared) {
      if (uncompressedSize > limits.maxEntryBytes) {
        throw new MicroXlsxError('FILE_LIMIT', 'XLSX 单条目解压体积超过 16 MiB 安全上限')
      }
      totalDeclared += uncompressedSize
      if (totalDeclared > limits.maxTotalBytes) {
        throw new MicroXlsxError('FILE_LIMIT', 'XLSX 声明解压体积超过 32 MiB 安全上限')
      }
    }

    const name = normalizeZipPath(utf8Decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen)))
    entries.set(name, { name, method, compressedSize, uncompressedSize, localHeaderOffset })
    ptr += 46 + nameLen + extraLen + commentLen
  }

  return entries
}

// ---------------------------------------------------------------------------
// Zero-dependency RFC 1951 raw DEFLATE decoder.
//
// Chrome < 103 / older WebViews do not implement `DecompressionStream('deflate-raw')`,
// which used to make every `.xlsx` import fail outright. This pure-JS inflater is a
// compact, allocation-conscious fallback covering STORED (type 0), FIXED Huffman
// (type 1) and DYNAMIC Huffman (type 2) blocks, with an unconditional output cap so
// a malformed / malicious stream can never balloon past `maxOutputBytes`.
// ---------------------------------------------------------------------------

const LENGTH_BASE = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31,
  35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258,
] as const
const LENGTH_EXTRA = [
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
  3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
] as const
const DIST_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129,
  193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
] as const
const DIST_EXTRA = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6,
  7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
] as const
const CODE_LENGTH_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15] as const

interface HuffmanTree {
  readonly byLength: ReadonlyArray<ReadonlyMap<number, number>>
}

function buildHuffmanTree(lengths: ArrayLike<number>): HuffmanTree {
  const counts = new Uint16Array(16)
  for (let i = 0; i < lengths.length; i++) {
    const len = lengths[i]!
    if (len > 0) counts[len] = (counts[len] ?? 0) + 1
  }
  counts[0] = 0
  const nextCode = new Uint16Array(16)
  let code = 0
  for (let bits = 1; bits < 16; bits++) {
    code = (code + (counts[bits - 1] ?? 0)) << 1
    nextCode[bits] = code
  }
  const byLength: Array<Map<number, number>> = []
  for (let bits = 0; bits < 16; bits++) byLength.push(new Map<number, number>())
  for (let sym = 0; sym < lengths.length; sym++) {
    const len = lengths[sym]!
    if (len <= 0) continue
    const slot = nextCode[len] ?? 0
    byLength[len]!.set(slot, sym)
    nextCode[len] = slot + 1
  }
  return { byLength }
}

const FIXED_LITERAL_TREE = (() => {
  const lengths = new Uint8Array(288)
  for (let i = 0; i < 144; i++) lengths[i] = 8
  for (let i = 144; i < 256; i++) lengths[i] = 9
  for (let i = 256; i < 280; i++) lengths[i] = 7
  for (let i = 280; i < 288; i++) lengths[i] = 8
  return buildHuffmanTree(lengths)
})()

const FIXED_DISTANCE_TREE = (() => {
  const lengths = new Uint8Array(32)
  lengths.fill(5)
  return buildHuffmanTree(lengths)
})()

export function inflateRawFallback(compressed: Uint8Array, maxOutputBytes: number): Uint8Array {
  const src = compressed
  const srcLength = src.byteLength
  let srcPos = 0
  let bitBuffer = 0
  let bitCount = 0

  const truncated = () => new MicroXlsxError('READ', 'XLSX 压缩流损坏，无法解压')
  const limitExceeded = () => new MicroXlsxError('FILE_LIMIT', 'XLSX 实际解压体积超过安全上限，已中止解析')

  const readBit = (): number => {
    if (bitCount === 0) {
      if (srcPos >= srcLength) throw truncated()
      bitBuffer = src[srcPos++]!
      bitCount = 8
    }
    const bit = bitBuffer & 1
    bitBuffer >>>= 1
    bitCount--
    return bit
  }

  const readBits = (count: number): number => {
    let value = 0
    for (let i = 0; i < count; i++) value |= readBit() << i
    return value
  }

  const decodeSymbol = (tree: HuffmanTree): number => {
    let codeValue = 0
    for (let len = 1; len < 16; len++) {
      codeValue = (codeValue << 1) | readBit()
      const slot = tree.byLength[len]!
      if (slot.size === 0) continue
      const symbol = slot.get(codeValue)
      if (symbol !== undefined) return symbol
    }
    throw truncated()
  }

  let out = new Uint8Array(Math.max(0, Math.min(maxOutputBytes, Math.max(256, srcLength * 3))))
  let outPos = 0

  const ensure = (extra: number): void => {
    const required = outPos + extra
    if (extra < 0 || required > maxOutputBytes) throw limitExceeded()
    if (required <= out.length) return
    let next = out.length === 0 ? 256 : out.length
    while (next < required) {
      const doubled = next * 2
      next = doubled > maxOutputBytes ? maxOutputBytes : doubled
      if (next === out.length) break
    }
    if (next < required) next = required
    const grown = new Uint8Array(next)
    grown.set(out.subarray(0, outPos))
    out = grown
  }

  const inflateHuffmanBlock = (literalTree: HuffmanTree, distanceTree: HuffmanTree): void => {
    for (;;) {
      const symbol = decodeSymbol(literalTree)
      if (symbol < 256) {
        ensure(1)
        out[outPos++] = symbol
        continue
      }
      if (symbol === 256) return
      const lengthIndex = symbol - 257
      if (lengthIndex < 0 || lengthIndex >= LENGTH_BASE.length) throw truncated()
      const matchLength = LENGTH_BASE[lengthIndex]! + readBits(LENGTH_EXTRA[lengthIndex]!)
      const distSymbol = decodeSymbol(distanceTree)
      if (distSymbol >= DIST_BASE.length) throw truncated()
      const distance = DIST_BASE[distSymbol]! + readBits(DIST_EXTRA[distSymbol]!)
      if (distance > outPos) throw truncated()
      ensure(matchLength)
      for (let i = 0; i < matchLength; i++) {
        out[outPos + i] = out[outPos - distance + i]!
      }
      outPos += matchLength
    }
  }

  if (srcLength === 0) throw truncated()

  let finalBlock = false
  while (!finalBlock) {
    finalBlock = readBit() === 1
    const blockType = readBits(2)

    if (blockType === 0) {
      // STORED: discard remaining bits, then LEN / NLEN little-endian, then raw bytes.
      bitCount = 0
      bitBuffer = 0
      if (srcPos + 4 > srcLength) throw truncated()
      const storedLength = src[srcPos]! | (src[srcPos + 1]! << 8)
      const storedComplement = src[srcPos + 2]! | (src[srcPos + 3]! << 8)
      srcPos += 4
      if ((storedLength ^ 0xffff) !== storedComplement) throw truncated()
      if (srcPos + storedLength > srcLength) throw truncated()
      ensure(storedLength)
      out.set(src.subarray(srcPos, srcPos + storedLength), outPos)
      srcPos += storedLength
      outPos += storedLength
    } else if (blockType === 1) {
      inflateHuffmanBlock(FIXED_LITERAL_TREE, FIXED_DISTANCE_TREE)
    } else if (blockType === 2) {
      const literalCount = readBits(5) + 257
      const distanceCount = readBits(5) + 1
      const codeLengthCount = readBits(4) + 4
      const codeLengthLengths = new Uint8Array(19)
      for (let i = 0; i < codeLengthCount; i++) {
        codeLengthLengths[CODE_LENGTH_ORDER[i]!] = readBits(3)
      }
      const codeLengthTree = buildHuffmanTree(codeLengthLengths)
      const total = literalCount + distanceCount
      const lengths = new Uint8Array(total)
      let filled = 0
      while (filled < total) {
        const symbol = decodeSymbol(codeLengthTree)
        if (symbol < 16) {
          lengths[filled++] = symbol
        } else if (symbol === 16) {
          if (filled === 0) throw truncated()
          const previous = lengths[filled - 1]!
          const repeat = readBits(2) + 3
          if (filled + repeat > total) throw truncated()
          for (let i = 0; i < repeat; i++) lengths[filled++] = previous
        } else if (symbol === 17) {
          const repeat = readBits(3) + 3
          if (filled + repeat > total) throw truncated()
          filled += repeat
        } else if (symbol === 18) {
          const repeat = readBits(7) + 11
          if (filled + repeat > total) throw truncated()
          filled += repeat
        } else {
          throw truncated()
        }
      }
      const literalTree = buildHuffmanTree(lengths.subarray(0, literalCount))
      const distanceTree = buildHuffmanTree(lengths.subarray(literalCount))
      inflateHuffmanBlock(literalTree, distanceTree)
    } else {
      throw truncated()
    }
  }

  return out.slice(0, outPos)
}

async function inflateWithDecompressionStream(compressed: Uint8Array, maxBytes: number): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw')
  const writer = ds.writable.getWriter()
  const reader = ds.readable.getReader()

  const copy = new Uint8Array(compressed.byteLength)
  copy.set(compressed)
  const writePromise = writer.write(copy).then(() => writer.close()).catch(() => {
    // Stream error is surfaced by reader.read() or size-limit abort.
  })

  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      if (value) {
        total += value.byteLength
        if (total > maxBytes) {
          await reader.cancel().catch(() => {})
          throw new MicroXlsxError('FILE_LIMIT', 'XLSX 实际解压体积超过安全上限，已中止解析')
        }
        chunks.push(value)
      }
    }
  } catch (err) {
    if (err instanceof MicroXlsxError) throw err
    throw new MicroXlsxError('READ', 'XLSX 压缩流损坏，无法解压')
  } finally {
    await writePromise
  }

  const out = new Uint8Array(total)
  let pos = 0
  for (const chunk of chunks) {
    out.set(chunk, pos)
    pos += chunk.byteLength
  }
  return out
}

/**
 * Inflates a raw DEFLATE stream, preferring the native `DecompressionStream`
 * implementation and transparently falling back to the pure-JS decoder when the
 * runtime is Chrome < 103 / an older WebView that does not support `deflate-raw`.
 */
export async function inflateRaw(compressed: Uint8Array, maxOutputBytes: number): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'function') {
    try {
      return await inflateWithDecompressionStream(compressed, maxOutputBytes)
    } catch (err) {
      // Real size-limit violations and corrupt streams from a working native decoder
      // are authoritative; only environment/support failures should fall through.
      if (err instanceof MicroXlsxError) throw err
    }
  }
  try {
    return inflateRawFallback(compressed, maxOutputBytes)
  } catch (err) {
    if (err instanceof MicroXlsxError) throw err
    throw new MicroXlsxError('READ', 'XLSX 压缩流损坏，无法解压')
  }
}

async function extractCentralEntry(
  bytes: Uint8Array,
  view: DataView,
  entry: CentralEntry,
  maxEntryBytes: number,
  remainingTotalBudget: number,
): Promise<Uint8Array> {
  if (entry.uncompressedSize > maxEntryBytes) {
    throw new MicroXlsxError('FILE_LIMIT', 'XLSX 单条目解压体积超过 16 MiB 安全上限')
  }
  if (entry.uncompressedSize > remainingTotalBudget) {
    throw new MicroXlsxError('FILE_LIMIT', 'XLSX 声明解压体积超过 32 MiB 安全上限')
  }
  const lh = entry.localHeaderOffset
  if (lh + 30 > bytes.byteLength || view.getUint32(lh, true) !== ZIP_LOCAL_HEADER_SIG) {
    throw new MicroXlsxError('READ', `XLSX 条目「${entry.name}」本地头损坏`)
  }
  const localNameLen = view.getUint16(lh + 26, true)
  const localExtraLen = view.getUint16(lh + 28, true)
  const dataStart = lh + 30 + localNameLen + localExtraLen
  const dataEnd = dataStart + entry.compressedSize
  if (dataEnd > bytes.byteLength) {
    throw new MicroXlsxError('READ', `XLSX 条目「${entry.name}」数据区越界`)
  }
  const slice = bytes.subarray(dataStart, dataEnd)
  const remainingBudget = Math.min(maxEntryBytes, remainingTotalBudget)
  if (remainingBudget < 0) {
    throw new MicroXlsxError('FILE_LIMIT', 'XLSX 实际解压总体积超过 32 MiB 安全上限')
  }

  if (entry.method === 0) {
    if (slice.byteLength > remainingBudget) {
      throw new MicroXlsxError('FILE_LIMIT', 'XLSX 解压体积超过安全上限')
    }
    return slice.slice()
  }
  if (entry.method === 8) {
    return inflateRaw(slice, remainingBudget)
  }
  throw new MicroXlsxError('READ', `XLSX 使用了不受支持的压缩算法 (method=${entry.method})`)
}

export async function unzipEntries(
  input: ArrayBuffer | Uint8Array,
  options?: { maxEntries?: number; maxEntryBytes?: number; maxTotalBytes?: number },
): Promise<Map<string, Uint8Array>> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input)
  const maxEntries = options?.maxEntries ?? MICRO_XLSX_MAX_ENTRIES
  const maxEntryBytes = options?.maxEntryBytes ?? MICRO_XLSX_MAX_ENTRY_BYTES
  const maxTotalBytes = options?.maxTotalBytes ?? MICRO_XLSX_MAX_TOTAL_BYTES

  const dir = parseZipDirectory(bytes, { maxEntries, maxEntryBytes, maxTotalBytes, checkAllDeclared: true })
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const files = new Map<string, Uint8Array>()
  let actualTotal = 0

  for (const [name, entry] of dir.entries()) {
    if (name.endsWith('/')) continue
    const payload = await extractCentralEntry(bytes, view, entry, maxEntryBytes, maxTotalBytes - actualTotal)
    actualTotal += payload.byteLength
    files.set(name, payload)
  }

  return files
}

export function decodeXmlEntities(text: string): string {
  if (!text.includes('&')) return text
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (full, entity: string) => {
    switch (entity) {
      case 'amp': return '&'
      case 'lt': return '<'
      case 'gt': return '>'
      case 'quot': return '"'
      case 'apos': return "'"
      default: {
        if (entity.startsWith('#x') || entity.startsWith('#X')) {
          const code = Number.parseInt(entity.slice(2), 16)
          if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff) {
            try { return String.fromCodePoint(code) } catch { return full }
          }
          return full
        }
        if (entity.startsWith('#')) {
          const code = Number.parseInt(entity.slice(1), 10)
          if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff) {
            try { return String.fromCodePoint(code) } catch { return full }
          }
          return full
        }
        return full
      }
    }
  })
}

export function decodeXmlText(xmlText: string): string {
  if (!xmlText.includes('<![CDATA[')) return decodeXmlEntities(xmlText)
  let out = ''
  let pos = 0
  while (pos < xmlText.length) {
    const start = xmlText.indexOf('<![CDATA[', pos)
    if (start === -1) {
      out += decodeXmlEntities(xmlText.slice(pos))
      break
    }
    if (start > pos) {
      out += decodeXmlEntities(xmlText.slice(pos, start))
    }
    const contentStart = start + 9
    const end = xmlText.indexOf(']]>', contentStart)
    if (end === -1) {
      out += xmlText.slice(contentStart)
      break
    }
    // Preserve CDATA body verbatim without XML entity decoding
    out += xmlText.slice(contentStart, end)
    pos = end + 3
  }
  return out
}

export function escapeXml(text: string): string {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    // Strip illegal XML 1.0 control characters while preserving \t (0x09), \n (0x0A), \r (0x0D)
    if (
      (code <= 0x08) ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0xfffe ||
      code === 0xffff
    ) {
      continue
    }
    switch (code) {
      case 38: out += '&amp;'; break
      case 60: out += '&lt;'; break
      case 62: out += '&gt;'; break
      case 34: out += '&quot;'; break
      case 39: out += '&apos;'; break
      default: out += text[i]!
    }
  }
  return out
}

function parseAttributes(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = Object.create(null) as Record<string, string>
  const re = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
  let match: RegExpExecArray | null
  while ((match = re.exec(attrText)) !== null) {
    const key = match[1]!
    const val = match[2] ?? match[3] ?? ''
    attrs[key] = decodeXmlEntities(val)
  }
  return attrs
}

function findEntryCaseInsensitive<T>(map: ReadonlyMap<string, T>, targetPath: string): T | undefined {
  const direct = map.get(targetPath)
  if (direct !== undefined) return direct
  const lower = targetPath.toLowerCase()
  for (const [key, val] of map.entries()) {
    if (key.toLowerCase() === lower) return val
  }
  return undefined
}

function resolveWorkbookTarget(target: string): string {
  const cleaned = target.replace(/\\/g, '/')
  if (cleaned.startsWith('/')) return cleaned.replace(/^\/+/, '')
  const segments = ('xl/' + cleaned).split('/')
  const resolved: string[] = []
  for (const seg of segments) {
    if (!seg || seg === '.') continue
    if (seg === '..') resolved.pop()
    else resolved.push(seg)
  }
  return resolved.join('/')
}

function extractTextRuns(xmlFragment: string): string {
  // Remove phonetic ruby guide runs (<rPh .../> or <rPh>...</rPh>) so they don't pollute cell text.
  const withoutRuby = xmlFragment.replace(/<(?:[\w-]+:)?rPh\b[^>]*?(?:\/>|>[\s\S]*?<\/(?:[\w-]+:)?rPh>)/g, '')
  const tRe = /<(?:[\w-]+:)?t\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:[\w-]+:)?t>)/g
  let out = ''
  let match: RegExpExecArray | null
  while ((match = tRe.exec(withoutRuby)) !== null) {
    if (match[1] !== undefined) {
      out += decodeXmlText(match[1])
    }
  }
  return out
}

function parseSharedStrings(xml: string): string[] {
  const list: string[] = []
  const siRe = /<(?:[\w-]+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:[\w-]+:)?si>)/g
  let match: RegExpExecArray | null
  while ((match = siRe.exec(xml)) !== null) {
    list.push(match[1] !== undefined ? extractTextRuns(match[1]) : '')
  }
  return list
}

function parseWorksheetXml(xml: string, sharedStrings: readonly string[], sheetName: string): MicroXlsxSheet {
  const rows: MicroXlsxRow[] = []
  let minCol = Infinity
  let maxCol = -1
  let minRow = Infinity
  let maxRow = -1

  const sheetDataMatch = /<(?:[\w-]+:)?sheetData\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:[\w-]+:)?sheetData>)/.exec(xml)
  if (!sheetDataMatch || sheetDataMatch[1] === undefined) {
    return { sheetName, rows, minCol: 0, maxCol: -1, minRow: 0, maxRow: -1 }
  }
  const sheetData = sheetDataMatch[1]

  const rowRe = /<(?:[\w-]+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[\w-]+:)?row>)/g
  const cellRe = /<(?:[\w-]+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[\w-]+:)?c>)/g
  let lastRowNum = 0
  let rowMatch: RegExpExecArray | null

  while ((rowMatch = rowRe.exec(sheetData)) !== null) {
    const rowAttrs = parseAttributes(rowMatch[1]!)
    const parsedRowNum = rowAttrs.r ? Number(rowAttrs.r) : NaN
    const rowNumber = Number.isInteger(parsedRowNum) && parsedRowNum > 0 ? parsedRowNum : lastRowNum + 1
    lastRowNum = rowNumber

    const rowBody = rowMatch[2]
    if (rowBody === undefined) continue
    const cells = new Map<number, MicroXlsxCell>()
    let nextCol = 0
    cellRe.lastIndex = 0
    let cellMatch: RegExpExecArray | null

    while ((cellMatch = cellRe.exec(rowBody)) !== null) {
      const attrs = parseAttributes(cellMatch[1]!)
      const body = cellMatch[2] ?? ''
      let col = nextCol
      if (attrs.r) {
        const ref = parseCellRef(attrs.r)
        if (ref) col = ref.col
      }
      nextCol = col + 1

      if (!body) continue

      // Formula detection: preserve/restore leading '=' so downstream security checks reject formulas.
      const formulaMatch = /<(?:[\w-]+:)?f\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:[\w-]+:)?f>)/.exec(body)
      if (formulaMatch) {
        const rawFormula = decodeXmlText(formulaMatch[1] ?? '').trim()
        const normalized = rawFormula.startsWith('=') ? rawFormula : '=' + rawFormula
        cells.set(col, { kind: 'formula', value: normalized })
        if (col < minCol) minCol = col
        if (col > maxCol) maxCol = col
        continue
      }

      const cellType = attrs.t ?? ''
      if (cellType === 'e') {
        const vMatch = /<(?:[\w-]+:)?v\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:[\w-]+:)?v>)/.exec(body)
        cells.set(col, { kind: 'error', value: vMatch && vMatch[1] !== undefined ? decodeXmlText(vMatch[1]) : '#ERROR!' })
        if (col < minCol) minCol = col
        if (col > maxCol) maxCol = col
        continue
      }

      if (cellType === 'inlineStr') {
        const isMatch = /<(?:[\w-]+:)?is\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:[\w-]+:)?is>)/.exec(body)
        const text = isMatch && isMatch[1] !== undefined ? extractTextRuns(isMatch[1]) : ''
        cells.set(col, { kind: 'text', value: text })
        if (col < minCol) minCol = col
        if (col > maxCol) maxCol = col
        continue
      }

      const vMatch = /<(?:[\w-]+:)?v\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:[\w-]+:)?v>)/.exec(body)
      if (!vMatch || vMatch[1] === undefined) continue
      const rawV = decodeXmlText(vMatch[1])

      if (cellType === 's') {
        const idx = Number(rawV)
        const str = Number.isInteger(idx) && idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx]! : ''
        cells.set(col, { kind: 'text', value: str })
      } else if (cellType === 'b') {
        cells.set(col, { kind: 'text', value: rawV === '1' || rawV.toLowerCase() === 'true' ? 'TRUE' : 'FALSE' })
      } else {
        // 'str', 'n', or omitted (numeric stored as string verbatim)
        cells.set(col, { kind: 'text', value: rawV })
      }
      if (col < minCol) minCol = col
      if (col > maxCol) maxCol = col
    }

    if (cells.size > 0) {
      if (rowNumber < minRow) minRow = rowNumber
      if (rowNumber > maxRow) maxRow = rowNumber
      rows.push({ rowNumber, cells })
    }
  }

  return {
    sheetName,
    rows,
    minCol: minCol === Infinity ? 0 : minCol,
    maxCol,
    minRow: minRow === Infinity ? 0 : minRow,
    maxRow,
  }
}

export async function readXlsxFirstSheet(
  input: ArrayBuffer | Uint8Array,
  options?: { maxEntries?: number; maxEntryBytes?: number; maxTotalBytes?: number },
): Promise<MicroXlsxSheet> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input)
  const maxEntries = options?.maxEntries ?? MICRO_XLSX_MAX_ENTRIES
  const maxEntryBytes = options?.maxEntryBytes ?? MICRO_XLSX_MAX_ENTRY_BYTES
  const maxTotalBytes = options?.maxTotalBytes ?? MICRO_XLSX_MAX_TOTAL_BYTES

  // Parse directory without rejecting unused entries (e.g. large xl/media/* images or exotic compression).
  const dir = parseZipDirectory(bytes, { maxEntries, maxEntryBytes, maxTotalBytes, checkAllDeclared: false })
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let actualTotal = 0

  const readRequiredOptional = async (targetPath: string): Promise<Uint8Array | undefined> => {
    const entry = findEntryCaseInsensitive(dir, targetPath)
    if (!entry) return undefined
    const payload = await extractCentralEntry(bytes, view, entry, maxEntryBytes, maxTotalBytes - actualTotal)
    actualTotal += payload.byteLength
    return payload
  }

  const wbBytes = await readRequiredOptional('xl/workbook.xml')
  let sheetName = 'Sheet1'
  let relId = ''
  if (wbBytes) {
    const wbXml = utf8Decoder.decode(wbBytes)
    const sheetMatch = /<(?:[\w-]+:)?sheet\b([^>]*?)(?:\/>|>[\s\S]*?<\/(?:[\w-]+:)?sheet>)/.exec(wbXml)
    if (!sheetMatch) {
      throw new MicroXlsxError('READ', 'XLSX 文件中不包含任何工作表')
    }
    const attrs = parseAttributes(sheetMatch[1]!)
    if (attrs.name) sheetName = attrs.name
    relId = attrs['r:id'] ?? attrs.id ?? ''
  }

  let sheetPath = 'xl/worksheets/sheet1.xml'
  if (relId) {
    const relsBytes = await readRequiredOptional('xl/_rels/workbook.xml.rels')
    if (relsBytes) {
      const relsXml = utf8Decoder.decode(relsBytes)
      const relRe = /<(?:[\w-]+:)?Relationship\b([^>]*?)(?:\/>|>[\s\S]*?<\/(?:[\w-]+:)?Relationship>)/g
      let match: RegExpExecArray | null
      while ((match = relRe.exec(relsXml)) !== null) {
        const attrs = parseAttributes(match[1]!)
        if (attrs.Id === relId && attrs.Target) {
          sheetPath = resolveWorkbookTarget(attrs.Target)
          break
        }
      }
    }
  }

  const sheetBytes =
    (await readRequiredOptional(sheetPath)) ??
    (sheetPath.toLowerCase() !== 'xl/worksheets/sheet1.xml'
      ? await readRequiredOptional('xl/worksheets/sheet1.xml')
      : undefined)
  if (!sheetBytes) {
    throw new MicroXlsxError('READ', '无法找到 XLSX 工作表数据，文件可能已损坏')
  }

  const sstBytes = await readRequiredOptional('xl/sharedStrings.xml')
  const sharedStrings = sstBytes ? parseSharedStrings(utf8Decoder.decode(sstBytes)) : []
  const sheetXml = utf8Decoder.decode(sheetBytes)
  return parseWorksheetXml(sheetXml, sharedStrings, sheetName)
}

export function writeXlsxBytes(sheetName: string, rows: readonly (readonly string[])[]): Uint8Array {
  const safeSheetName = escapeXml(sheetName || 'Sheet1')
  const maxCols = rows.reduce((max, row) => Math.max(max, row.length), 0)
  const rowCount = rows.length
  const dimRef = rowCount > 0 && maxCols > 0
    ? `A1:${encodeCol(maxCols - 1)}${rowCount}`
    : 'A1'

  const rowXmlParts: string[] = []
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r]!
    const rowNum = r + 1
    const cellXmlParts: string[] = []
    for (let c = 0; c < row.length; c++) {
      const val = row[c] ?? ''
      const ref = `${encodeCol(c)}${rowNum}`
      const escaped = escapeXml(val)
      const needsPreserve = /^\s|\s$|[\r\n\t]/.test(val)
      const spaceAttr = needsPreserve ? ' xml:space="preserve"' : ''
      cellXmlParts.push(`<c r="${ref}" t="inlineStr"><is><t${spaceAttr}>${escaped}</t></is></c>`)
    }
    rowXmlParts.push(`<row r="${rowNum}">${cellXmlParts.join('')}</row>`)
  }

  const contentTypesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '</Types>'

  const rootRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>'

  const workbookXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<sheets><sheet name="${safeSheetName}" sheetId="1" r:id="rId1"/></sheets>` +
    '</workbook>'

  const workbookRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
    '</Relationships>'

  const sheetXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<dimension ref="${dimRef}"/>` +
    `<sheetData>${rowXmlParts.join('')}</sheetData>` +
    '</worksheet>'

  return createZipStore([
    { name: '[Content_Types].xml', data: utf8Encoder.encode(contentTypesXml) },
    { name: '_rels/.rels', data: utf8Encoder.encode(rootRelsXml) },
    { name: 'xl/workbook.xml', data: utf8Encoder.encode(workbookXml) },
    { name: 'xl/_rels/workbook.xml.rels', data: utf8Encoder.encode(workbookRelsXml) },
    { name: 'xl/worksheets/sheet1.xml', data: utf8Encoder.encode(sheetXml) },
  ])
}
