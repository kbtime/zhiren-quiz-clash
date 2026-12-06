import { spawnSync } from 'node:child_process'
import { deflateRawSync } from 'node:zlib'
import { describe, expect, test } from 'vitest'
import {
  MicroXlsxError,
  crc32,
  createZipStore,
  decodeCol,
  decodeXmlEntities,
  decodeXmlText,
  encodeCol,
  escapeXml,
  readXlsxFirstSheet,
  unzipEntries,
  writeXlsxBytes,
} from '../src/storage/microXlsx'

const enc = new TextEncoder()

/**
 * Helper to build a custom ZIP archive supporting Deflate (method=8),
 * custom compression method override, data descriptor flag (bit 3), and EOCD comments.
 */
function buildCustomZip(
  entries: Array<{
    name: string
    data: Uint8Array
    deflate?: boolean
    methodOverride?: number
    useDataDescriptor?: boolean
    spoofUncompressedSize?: number
  }>,
  eocdComment = '',
): Uint8Array {
  const localParts: Uint8Array[] = []
  const centralParts: Uint8Array[] = []
  let offset = 0

  for (const entry of entries) {
    const nameBytes = enc.encode(entry.name)
    const raw = entry.data
    const method = entry.methodOverride ?? (entry.deflate ? 8 : 0)
    const payload = entry.deflate ? new Uint8Array(deflateRawSync(raw)) : raw
    const checksum = crc32(raw)
    const flags = 0x0800 | (entry.useDataDescriptor ? 0x0008 : 0)
    const declaredUncompressed = entry.spoofUncompressedSize ?? raw.length

    const local = new Uint8Array(30 + nameBytes.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(6, flags, true)
    lv.setUint16(8, method, true)
    lv.setUint32(14, entry.useDataDescriptor ? 0 : checksum, true)
    lv.setUint32(18, entry.useDataDescriptor ? 0 : payload.length, true)
    lv.setUint32(22, entry.useDataDescriptor ? 0 : declaredUncompressed, true)
    lv.setUint16(26, nameBytes.length, true)
    lv.setUint16(28, 0, true)
    local.set(nameBytes, 30)

    localParts.push(local, payload)
    let entryLocalSize = local.length + payload.length
    if (entry.useDataDescriptor) {
      const dd = new Uint8Array(16)
      const dv = new DataView(dd.buffer)
      dv.setUint32(0, 0x08074b50, true)
      dv.setUint32(4, checksum, true)
      dv.setUint32(8, payload.length, true)
      dv.setUint32(12, declaredUncompressed, true)
      localParts.push(dd)
      entryLocalSize += dd.length
    }

    const central = new Uint8Array(46 + nameBytes.length)
    const cv = new DataView(central.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(8, flags, true)
    cv.setUint16(10, method, true)
    cv.setUint32(16, checksum, true)
    cv.setUint32(20, payload.length, true)
    cv.setUint32(24, declaredUncompressed, true)
    cv.setUint16(28, nameBytes.length, true)
    cv.setUint32(42, offset, true)
    central.set(nameBytes, 46)

    centralParts.push(central)
    offset += entryLocalSize
  }

  let centralSize = 0
  for (const part of centralParts) centralSize += part.length

  const commentBytes = enc.encode(eocdComment)
  const eocd = new Uint8Array(22 + commentBytes.length)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, entries.length, true)
  ev.setUint16(10, entries.length, true)
  ev.setUint32(12, centralSize, true)
  ev.setUint32(16, offset, true)
  ev.setUint16(20, commentBytes.length, true)
  eocd.set(commentBytes, 22)

  const total = offset + centralSize + eocd.length
  const out = new Uint8Array(total)
  let pos = 0
  for (const p of localParts) { out.set(p, pos); pos += p.length }
  for (const p of centralParts) { out.set(p, pos); pos += p.length }
  out.set(eocd, pos)
  return out
}

describe('microXlsx zero-dependency OOXML reader/writer', () => {
  test('column encoding/decoding and XML escaping/unescaping handle edge cases', () => {
    expect(encodeCol(0)).toBe('A')
    expect(encodeCol(25)).toBe('Z')
    expect(encodeCol(26)).toBe('AA')
    expect(encodeCol(51)).toBe('AZ')
    expect(encodeCol(701)).toBe('ZZ')

    expect(decodeCol('A')).toBe(0)
    expect(decodeCol('Z')).toBe(25)
    expect(decodeCol('AA')).toBe(26)
    expect(decodeCol('AZ')).toBe(51)
    expect(decodeCol('ZZ')).toBe(701)

    expect(decodeXmlEntities('&lt;a &amp; b&gt; &quot;hi&quot; &apos;ok&apos; &#65; &#x4E2D;')).toBe('<a & b> "hi" \'ok\' A 中')
    expect(escapeXml('a<b>c&"d"\'e\x00\x0b\n\t')).toBe('a&lt;b&gt;c&amp;&quot;d&quot;&apos;e\n\t')
  })

  test('unzipEntries supports Store, Deflate, data descriptor (bit 3), UTF-8 names, and EOCD comments', async () => {
    const zip = buildCustomZip(
      [
        { name: 'plain/存储.txt', data: enc.encode('Store payload 中文'), deflate: false },
        { name: 'deflate/压缩.xml', data: enc.encode('<root>Deflate with data descriptor! '.repeat(50) + '</root>'), deflate: true, useDataDescriptor: true },
      ],
      'Quiz Clash archive trailing comment',
    )

    const files = await unzipEntries(zip)
    expect(new TextDecoder().decode(files.get('plain/存储.txt'))).toBe('Store payload 中文')
    expect(new TextDecoder().decode(files.get('deflate/压缩.xml'))).toBe('<root>Deflate with data descriptor! '.repeat(50) + '</root>')
  })

  test('blocks ZIP bombs both on declared size and spoofed-header streaming inflation', async () => {
    // 1. Declared size exceeds limit
    const declaredHuge = buildCustomZip([
      { name: 'xl/worksheets/sheet1.xml', data: enc.encode('tiny'), deflate: true, spoofUncompressedSize: 20 * 1024 * 1024 },
    ])
    await expect(unzipEntries(declaredHuge)).rejects.toThrow(MicroXlsxError)
    await expect(unzipEntries(declaredHuge)).rejects.toMatchObject({ code: 'FILE_LIMIT' })

    // 2. Spoofed small declared size, actual deflate stream expands beyond custom limit (4 KiB)
    const bombPayload = new Uint8Array(64 * 1024).fill(65)
    const spoofedBomb = buildCustomZip([
      { name: 'xl/worksheets/sheet1.xml', data: bombPayload, deflate: true, spoofUncompressedSize: 16 },
    ])
    await expect(
      unzipEntries(spoofedBomb, { maxEntryBytes: 4096, maxTotalBytes: 8192 }),
    ).rejects.toMatchObject({ code: 'FILE_LIMIT' })
  })

  test('parses sharedStrings (rich text + preserve spaces + ruby strip), inlineStr, bool, numeric, sparse cols, leading-slash rels, and formulas with leading "="', async () => {
    const workbookXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets><sheet name="综合 &amp; 测试表" sheetId="1" r:id="rId9"/></sheets>' +
      '</workbook>'

    const relsXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId9" Target="/xl/worksheets/customSheet.xml"/>' +
      '</Relationships>'

    const sstXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="3" uniqueCount="3">' +
      '<si><t xml:space="preserve">  Hello </t></si>' +
      '<si><r><t xml:space="preserve">Rich </t></r><r><rPr><b/></rPr><t>Text &amp; &#x4E2D;</t></r><rPh sb="0" eb="1"><t>ignored</t></rPh></si>' +
      '<si><t>Plain</t></si>' +
      '</sst>'

    const sheetXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
      '<row r="1">' +
      '<c r="A1" t="s"><v>0</v></c>' +
      '<c r="C1" t="s"><v>1</v></c>' + // sparse skip B1
      '<c r="AA1" t="inlineStr"><is><r><t>Inline</t></r><r><t> Str</t></r></is></c>' +
      '</row>' +
      '<row r="4">' + // skipped rows 2 & 3
      '<c r="A4" t="b"><v>1</v></c>' +
      '<c r="B4"><v>42.5</v></c>' +
      '<c r="C4" t="str"><v>ComputedStr</v></c>' +
      '<c r="D4"><f>SUM(A1:B2)</f><v>10</v></c>' +
      '<c r="E4" t="e"><v>#DIV/0!</v></c>' +
      '</row>' +
      '</sheetData></worksheet>'

    const zip = buildCustomZip([
      { name: 'xl/workbook.xml', data: enc.encode(workbookXml), deflate: true },
      { name: 'xl/_rels/workbook.xml.rels', data: enc.encode(relsXml), deflate: true },
      { name: 'xl/sharedStrings.xml', data: enc.encode(sstXml), deflate: true },
      { name: 'xl/worksheets/customSheet.xml', data: enc.encode(sheetXml), deflate: true, useDataDescriptor: true },
    ])

    const sheet = await readXlsxFirstSheet(zip)
    expect(sheet.sheetName).toBe('综合 & 测试表')
    expect(sheet.rows).toHaveLength(2)

    const row1 = sheet.rows[0]!
    expect(row1.rowNumber).toBe(1)
    expect(row1.cells.get(0)).toEqual({ kind: 'text', value: '  Hello ' })
    expect(row1.cells.get(1)).toBeUndefined()
    expect(row1.cells.get(2)).toEqual({ kind: 'text', value: 'Rich Text & 中' })
    expect(row1.cells.get(26)).toEqual({ kind: 'text', value: 'Inline Str' })

    const row4 = sheet.rows[1]!
    expect(row4.rowNumber).toBe(4)
    expect(row4.cells.get(0)).toEqual({ kind: 'text', value: 'TRUE' })
    expect(row4.cells.get(1)).toEqual({ kind: 'text', value: '42.5' })
    expect(row4.cells.get(2)).toEqual({ kind: 'text', value: 'ComputedStr' })
    expect(row4.cells.get(3)).toEqual({ kind: 'formula', value: '=SUM(A1:B2)' })
    expect(row4.cells.get(4)).toEqual({ kind: 'error', value: '#DIV/0!' })
  })

  test('writeXlsxBytes produces CRC-valid ZIP readable by both readXlsxFirstSheet and Python zipfile', async () => {
    const rows = [
      ['题目', '选项A', '选项B', '选项C', '选项D', '答案'],
      ['<tag attr="1"> & \'quote\'\n第二行', '  首尾空格  ', '3/4', '007', '中文测试', 'A'],
    ]
    const bytes = writeXlsxBytes('往返测试表', rows)

    // Self round-trip
    const parsed = await readXlsxFirstSheet(bytes)
    expect(parsed.sheetName).toBe('往返测试表')
    expect(parsed.rows).toHaveLength(2)
    expect(parsed.rows[1]!.cells.get(0)).toEqual({ kind: 'text', value: '<tag attr="1"> & \'quote\'\n第二行' })
    expect(parsed.rows[1]!.cells.get(1)).toEqual({ kind: 'text', value: '  首尾空格  ' })
    expect(parsed.rows[1]!.cells.get(2)).toEqual({ kind: 'text', value: '3/4' })
    expect(parsed.rows[1]!.cells.get(3)).toEqual({ kind: 'text', value: '007' })

    // Verify ZIP CRC32 & structure with Python stdlib zipfile
    const pyCheck = spawnSync(
      'python3',
      ['-c', 'import io, sys, zipfile; zf = zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); assert zf.testzip() is None; print(len(zf.namelist()))'],
      { input: Buffer.from(bytes) },
    )
    expect(pyCheck.status, pyCheck.stderr.toString()).toBe(0)
    expect(pyCheck.stdout.toString().trim()).toBe('5')

    // Ensure createZipStore creates valid archive even for empty file list
    const emptyZip = createZipStore([])
    expect((await unzipEntries(emptyZip)).size).toBe(0)
  })

  test('handles self-closing XML tags (<si/>, <row/>, <t/>, <rPh/>, <is/>, <v/>) without cross-tag swallowing', async () => {
    const wbXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets><sheet name="SelfClosing" sheetId="1" r:id="rId1"/></sheets></workbook>'
    const relsXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'
    const sstXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<sst count="4" uniqueCount="4">' +
      '<si><t>Zero</t></si>' +
      '<si/>' + // index 1 must stay "" so index 2 & 3 do NOT shift left!
      '<si><r><t xml:space="preserve"/></r><r><t>Two</t></r><rPh sb="0" eb="1"/></si>' +
      '<si><rPh sb="0" eb="1"/><t>Three</t></si>' +
      '</sst>'
    const sheetXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<worksheet><sheetData>' +
      '<row r="1">' +
      '<c r="A1" t="s"><v>0</v></c>' +
      '<c r="B1" t="s"><v>1</v></c>' +
      '<c r="C1" t="s"><v>2</v></c>' +
      '<c r="D1" t="s"><v>3</v></c>' +
      '</row>' +
      '<row r="5" ht="20"/>' + // self-closing empty row must NOT swallow row 6!
      '<row>' + // omitted r attribute must become row 6 (lastRowNum + 1)
      '<c r="A6" t="inlineStr"><is><t xml:space="preserve"/><t>AfterEmptyT</t></is></c>' +
      '<c r="B6" t="inlineStr"><is/></c>' +
      '<c r="C6"><v/></c>' +
      '<c r="D6"><f/></c>' +
      '</row>' +
      '</sheetData></worksheet>'

    const zip = buildCustomZip([
      { name: 'xl/workbook.xml', data: enc.encode(wbXml), deflate: true },
      { name: 'xl/_rels/workbook.xml.rels', data: enc.encode(relsXml), deflate: true },
      { name: 'xl/sharedStrings.xml', data: enc.encode(sstXml), deflate: true },
      { name: 'xl/worksheets/sheet1.xml', data: enc.encode(sheetXml), deflate: true },
    ])

    const sheet = await readXlsxFirstSheet(zip)
    expect(sheet.rows).toHaveLength(2)

    const r1 = sheet.rows[0]!
    expect(r1.rowNumber).toBe(1)
    expect(r1.cells.get(0)).toEqual({ kind: 'text', value: 'Zero' })
    expect(r1.cells.get(1)).toEqual({ kind: 'text', value: '' })
    expect(r1.cells.get(2)).toEqual({ kind: 'text', value: 'Two' })
    expect(r1.cells.get(3)).toEqual({ kind: 'text', value: 'Three' })

    const r6 = sheet.rows[1]!
    expect(r6.rowNumber).toBe(6)
    expect(r6.cells.get(0)).toEqual({ kind: 'text', value: 'AfterEmptyT' })
    expect(r6.cells.get(1)).toEqual({ kind: 'text', value: '' })
    expect(r6.cells.get(2)).toBeUndefined()
    expect(r6.cells.get(3)).toEqual({ kind: 'formula', value: '=' })
  })

  test('strips <![CDATA[...]]> without decoding entities inside CDATA while decoding entities outside CDATA', async () => {
    expect(decodeXmlText('<![CDATA[A &amp; B < 3]]>')).toBe('A &amp; B < 3')
    expect(decodeXmlText('L &lt; <![CDATA[A &amp; B < 3]]> &amp; R')).toBe('L < A &amp; B < 3 & R')

    const wbXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets><sheet name="CdataSheet" sheetId="1" r:id="rId1"/></sheets></workbook>'
    const relsXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'
    const sstXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<sst><si><t><![CDATA[A &amp; B < 3]]></t></si></sst>'
    const sheetXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<worksheet><sheetData><row r="1">' +
      '<c r="A1" t="s"><v>0</v></c>' +
      '<c r="B1" t="inlineStr"><is><t>Pre &amp; <![CDATA[X &lt; Y &amp; Z]]> &gt; Post</t></is></c>' +
      '</row></sheetData></worksheet>'

    const zip = buildCustomZip([
      { name: 'xl/workbook.xml', data: enc.encode(wbXml) },
      { name: 'xl/_rels/workbook.xml.rels', data: enc.encode(relsXml) },
      { name: 'xl/sharedStrings.xml', data: enc.encode(sstXml) },
      { name: 'xl/worksheets/sheet1.xml', data: enc.encode(sheetXml) },
    ])

    const sheet = await readXlsxFirstSheet(zip)
    expect(sheet.rows[0]?.cells.get(0)).toEqual({ kind: 'text', value: 'A &amp; B < 3' })
    expect(sheet.rows[0]?.cells.get(1)).toEqual({ kind: 'text', value: 'Pre & X &lt; Y &amp; Z > Post' })
  })

  test('readXlsxFirstSheet lazily skips unused large media and unsupported-method entries in ZIP', async () => {
    const wbXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets><sheet name="WithMedia" sheetId="1" r:id="rId1"/></sheets></workbook>'
    const relsXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'
    const sheetXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>OK</t></is></c></row></sheetData></worksheet>'

    const zip = buildCustomZip([
      { name: 'xl/workbook.xml', data: enc.encode(wbXml), deflate: true },
      { name: 'xl/_rels/workbook.xml.rels', data: enc.encode(relsXml), deflate: true },
      { name: 'xl/worksheets/sheet1.xml', data: enc.encode(sheetXml), deflate: true },
      // Unused 40 MiB declared image (exceeds 32 MiB limit) + unused Deflate64 (method=9) theme!
      { name: 'xl/media/huge.png', data: enc.encode('fake-png'), spoofUncompressedSize: 40 * 1024 * 1024 },
      { name: 'xl/theme/theme1.xml', data: enc.encode('fake-theme'), methodOverride: 9 },
      { name: 'xl/styles.xml', data: enc.encode('<styleSheet/>'), methodOverride: 14 },
    ])

    const sheet = await readXlsxFirstSheet(zip)
    expect(sheet.sheetName).toBe('WithMedia')
    expect(sheet.rows[0]?.cells.get(0)).toEqual({ kind: 'text', value: 'OK' })
  })
})
