import { expect, test } from 'vitest'
import { ENGLISH } from '../src/data/builtinBanks'
import {
  MAX_FILE_BYTES,
  activeQuestionsOf,
  analyzeImportDuplicates,
  detectBankLanguage,
  exportBankCsvString,
  exportBankJsonString,
  exportBankXlsxBytes,
  exportFullBackupJsonString,
  generateCsvTemplateString,
  generateXlsxTemplateBytes,
  isEnglishSpeechQuestion,
  isFormulaText,
  normalizeStemForDedup,
  parseBankBytes,
  parseFullBackupBytes,
  validateQuestionDraft,
} from '../src/storage/bankParser'
import type { BankSnapshot } from '../src/engine/battleTypes'
import { BankParserClient } from '../src/storage/bankParserClient'
import { createZipStore, writeXlsxBytes } from '../src/storage/microXlsx'

function toBytes(text: string): ArrayBuffer {
  const encoded = new TextEncoder().encode(text)
  return encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength)
}

function uint8ToArrayBuffer(arr: Uint8Array): ArrayBuffer {
  return arr.buffer.slice(arr.byteOffset, arr.byteOffset + arr.byteLength) as ArrayBuffer
}

test('CSV and XLSX standard templates round-trip with 0 errors and >= 4 valid questions', async () => {
  const csvReport = await parseBankBytes('csv', toBytes(generateCsvTemplateString()))
  expect(csvReport.ok).toBe(true)
  if (csvReport.ok) {
    expect(csvReport.valid.length).toBeGreaterThanOrEqual(4)
    expect(csvReport.invalidRows).toBe(0)
  }

  const xlsxReport = await parseBankBytes('xlsx', uint8ToArrayBuffer(await generateXlsxTemplateBytes()))
  expect(xlsxReport.ok).toBe(true)
  if (xlsxReport.ok) {
    expect(xlsxReport.valid.length).toBeGreaterThanOrEqual(4)
    expect(xlsxReport.invalidRows).toBe(0)
    expect(xlsxReport.sheetName).toBe('标准题库模板')
  }
})

test('CSV handles UTF-8 BOM, CRLF, quoted commas, full-width answers, 1-4 digits, and exact option text', async () => {
  const csv = '\uFEFF' + [
    '题目,选项A,选项B,选项C,选项D,答案,标签,难度',
    '"""Hello, world!"" 是什么？",你好世界,再见世界,谢谢世界,早上好,a,编程,简单',
    '　首尾全角空格　,北京,上海,广州,深圳,Ｂ.,地理,normal',
    '数字答案支持,一,二,三,四,3、,数字,hard',
    '全角数字支持,甲,乙,丙,丁,４）,天干,中等',
    '选项原文匹配,春,夏,秋,冬,冬,季节,简单',
  ].join('\r\n')

  const report = await parseBankBytes('csv', toBytes(csv))
  expect(report.ok).toBe(true)
  if (!report.ok) throw new Error(report.message)
  expect(report.invalidRows).toBe(0)
  expect(report.valid).toHaveLength(5)
  expect(report.valid[0]).toMatchObject({ stem: '"Hello, world!" 是什么？', answer: 0, difficulty: 'easy' })
  expect(report.valid[1]).toMatchObject({ stem: '首尾全角空格', answer: 1 })
  expect(report.valid[2]).toMatchObject({ answer: 2, difficulty: 'hard' })
  expect(report.valid[3]).toMatchObject({ answer: 3, difficulty: 'normal' })
  expect(report.valid[4]).toMatchObject({ answer: 3 })
  expect(report.cleanedRows).toBe(5)
})

test('TC-BNK-011 preserves exact 1-based physical line numbers when blank rows are interleaved', async () => {
  const csv = [
    '题目,选项A,选项B,选项C,选项D,答案', // line 1
    '有效题1,1,2,3,4,A',                  // line 2
    '有效题2,1,2,3,4,B',                  // line 3
    ',,,,,',                               // line 4 (blank)
    '',                                    // line 5 (blank)
    '缺选项C的题,甲,乙,,丁,A',             // line 6 (error!)
    '答案非法题,甲,乙,丙,丁,E',            // line 7 (error!)
    '有效题3,1,2,3,4,C',                  // line 8
    '有效题4,1,2,3,4,D',                  // line 9
  ].join('\n')

  const report = await parseBankBytes('csv', toBytes(csv))
  expect(report.ok).toBe(true)
  if (!report.ok) throw new Error(report.message)
  expect(report.valid).toHaveLength(4)
  expect(report.invalidRows).toBe(2)
  expect(report.errors[0]).toMatchObject({ source: { line: 6 }, field: 'optionC', code: 'MISSING' })
  expect(report.errors[1]).toMatchObject({ source: { line: 7 }, field: 'answer', code: 'INVALID_ANSWER' })
})

test('XLSX supports English/mixed headers, preserves physical row numbers across blanks, and rejects formulas', async () => {
  const enc = new TextEncoder()
  const sheetXml =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
    '<row r="1">' +
    '<c r="A1" t="inlineStr"><is><t>question</t></is></c>' +
    '<c r="B1" t="inlineStr"><is><t>optionA</t></is></c>' +
    '<c r="C1" t="inlineStr"><is><t>选项B</t></is></c>' +
    '<c r="D1" t="inlineStr"><is><t>optionC</t></is></c>' +
    '<c r="E1" t="inlineStr"><is><t>选项D</t></is></c>' +
    '<c r="F1" t="inlineStr"><is><t>answer</t></is></c>' +
    '<c r="G1" t="inlineStr"><is><t>difficulty</t></is></c>' +
    '</row>' +
    '<row r="2">' +
    '<c r="A2" t="inlineStr"><is><t>Q1</t></is></c>' +
    '<c r="B2" t="inlineStr"><is><t>A1</t></is></c>' +
    '<c r="C2" t="inlineStr"><is><t>B1</t></is></c>' +
    '<c r="D2" t="inlineStr"><is><t>C1</t></is></c>' +
    '<c r="E2" t="inlineStr"><is><t>D1</t></is></c>' +
    '<c r="F2" t="inlineStr"><is><t>Ａ</t></is></c>' +
    '<c r="G2" t="inlineStr"><is><t>easy</t></is></c>' +
    '</row>' +
    // row 3 blank (skipped)
    '<row r="4">' +
    '<c r="A4" t="inlineStr"><is><t>Q2</t></is></c>' +
    '<c r="B4" t="inlineStr"><is><t>A2</t></is></c>' +
    '<c r="C4" t="inlineStr"><is><t>B2</t></is></c>' +
    '<c r="D4" t="inlineStr"><is><t>C2</t></is></c>' +
    '<c r="E4" t="inlineStr"><is><t>D2</t></is></c>' +
    '<c r="F4" t="inlineStr"><is><t>B2</t></is></c>' +
    '<c r="G4" t="inlineStr"><is><t>中等</t></is></c>' +
    '</row>' +
    '<row r="5">' +
    '<c r="A5" t="inlineStr"><is><t>Q3</t></is></c>' +
    '<c r="B5" t="inlineStr"><is><t>A3</t></is></c>' +
    '<c r="C5" t="inlineStr"><is><t>B3</t></is></c>' +
    '<c r="D5" t="inlineStr"><is><t>C3</t></is></c>' +
    '<c r="E5" t="inlineStr"><is><t>D3</t></is></c>' +
    '<c r="F5"><v>2</v></c>' +
    '</row>' +
    '<row r="6">' +
    '<c r="A6" t="inlineStr"><is><t>Q4</t></is></c>' +
    '<c r="B6" t="inlineStr"><is><t>A4</t></is></c>' +
    '<c r="C6" t="inlineStr"><is><t>B4</t></is></c>' +
    '<c r="D6" t="inlineStr"><is><t>C4</t></is></c>' +
    '<c r="E6" t="inlineStr"><is><t>D4</t></is></c>' +
    '<c r="F6" t="inlineStr"><is><t>D</t></is></c>' +
    '<c r="G6" t="inlineStr"><is><t>invalid-diff</t></is></c>' +
    '</row>' +
    '<row r="7">' +
    '<c r="A7" t="str"><f>&quot;Formula&quot;&amp;&quot;Q&quot;</f><v>FormulaQ</v></c>' +
    '<c r="B7" t="inlineStr"><is><t>1</t></is></c>' +
    '<c r="C7" t="inlineStr"><is><t>2</t></is></c>' +
    '<c r="D7" t="inlineStr"><is><t>3</t></is></c>' +
    '<c r="E7" t="inlineStr"><is><t>4</t></is></c>' +
    '<c r="F7" t="inlineStr"><is><t>A</t></is></c>' +
    '</row>' +
    '</sheetData></worksheet>'
  const bytes = createZipStore([
    { name: 'xl/workbook.xml', data: enc.encode('<?xml version="1.0"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="SheetMix" sheetId="1" r:id="rId1"/></sheets></workbook>') },
    { name: 'xl/_rels/workbook.xml.rels', data: enc.encode('<?xml version="1.0"?><Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>') },
    { name: 'xl/worksheets/sheet1.xml', data: enc.encode(sheetXml) },
  ])

  const report = await parseBankBytes('xlsx', uint8ToArrayBuffer(bytes))
  expect(report.ok).toBe(true)
  if (!report.ok) throw new Error(report.message)
  expect(report.sheetName).toBe('SheetMix')
  expect(report.valid).toHaveLength(3)
  expect(report.invalidRows).toBe(2)
  expect(report.errors).toContainEqual(expect.objectContaining({ source: { line: 6, sheet: 'SheetMix' }, code: 'DIFFICULTY' }))
  expect(report.errors).toContainEqual(expect.objectContaining({ source: { line: 7, sheet: 'SheetMix' }, code: 'FORMULA' }))
})

test('JSON and XLSX bank export round-trips cleanly including phonetics and illegal sheet-name chars', async () => {
  const jsonText = exportBankJsonString(ENGLISH)
  const jsonReport = await parseBankBytes('json', toBytes(jsonText))
  expect(jsonReport.ok).toBe(true)
  if (jsonReport.ok) {
    expect(jsonReport.suggestedName).toBe(ENGLISH.name)
    expect(jsonReport.valid).toHaveLength(35)
    expect(jsonReport.invalidRows).toBe(0)
    expect(jsonReport.valid[0]?.phonetic).toBe(ENGLISH.questions[0]?.phonetic)
  }

  const trickyBank = { ...ENGLISH, name: 'Unit 1: 核心词 / [2026]?*\\测试超长工作表名防截断' }
  const xlsxBytes = await exportBankXlsxBytes(trickyBank)
  const xlsxReport = await parseBankBytes('xlsx', uint8ToArrayBuffer(xlsxBytes))
  expect(xlsxReport.ok).toBe(true)
  if (xlsxReport.ok) {
    expect(xlsxReport.valid).toHaveLength(35)
    expect(xlsxReport.invalidRows).toBe(0)
    expect(xlsxReport.sheetName).not.toMatch(/[:\\/?*[\]]/)
    expect(xlsxReport.valid[0]?.phonetic).toBe(ENGLISH.questions[0]?.phonetic)
  }
})

test('exact option text takes priority over 1-4 positional fallback on numeric options', async () => {
  const csv = [
    '题目,选项A,选项B,选项C,选项D,答案',
    '3 - 2 = ?,2,3,4,1,1',
    '1 + 1 = ?,2,3,4,1,2',
    '非数字题回退索引,甲,乙,丙,丁,2',
    '带括号字母,甲,乙,丙,丁,(C)',
  ].join('\n')
  const report = await parseBankBytes('csv', toBytes(csv))
  expect(report.ok).toBe(true)
  if (!report.ok) throw new Error(report.message)
  expect(report.invalidRows).toBe(0)
  expect(report.valid[0]?.answer).toBe(3) // "1" matched optionD ("1"), NOT optionA ("2")!
  expect(report.valid[1]?.answer).toBe(0) // "2" matched optionA ("2"), NOT optionB ("3")!
  expect(report.valid[2]?.answer).toBe(1) // "2" fell back to index 1 ("乙")
  expect(report.valid[3]?.answer).toBe(2) // "(C)" matched C
})

test('rejects duplicate options, unclosed CSV quotes, prototype header names, and overly wide XLSX sheets', async () => {
  const missingCol = await parseBankBytes('csv', toBytes('题目,选项A,选项B,选项C,答案\n1,a,b,c,A'))
  expect(missingCol).toMatchObject({ ok: false, code: 'HEADER' })

  const ambiguous = await parseBankBytes('csv', toBytes('题目,选项A,选项B,选项C,选项D,答案\n重复选项,同值,同值,丙,丁,同值'))
  expect(ambiguous.ok).toBe(true)
  if (ambiguous.ok) {
    expect(ambiguous.valid).toHaveLength(0)
    expect(ambiguous.errors[0]?.code).toBe('AMBIGUOUS_ANSWER')
    expect(ambiguous.errors.some((e) => e.code === 'DUPLICATE_OPTION')).toBe(true)
  }

  const dupWithLetter = await parseBankBytes('csv', toBytes('题目,选项A,选项B,选项C,选项D,答案\n重复选项字母,同值,同值,丙,丁,A'))
  expect(dupWithLetter.ok).toBe(true)
  if (dupWithLetter.ok) {
    expect(dupWithLetter.valid).toHaveLength(0)
    expect(dupWithLetter.errors[0]?.code).toBe('DUPLICATE_OPTION')
  }

  const unclosedQuote = await parseBankBytes('csv', toBytes('题目,选项A,选项B,选项C,选项D,答案\n"未闭合引号,1,2,3,4,A'))
  expect(unclosedQuote).toMatchObject({ ok: false, code: 'READ' })

  const protoHeader = await parseBankBytes('csv', toBytes('constructor,toString,题目,选项A,选项B,选项C,选项D,答案\nx,y,Q1,1,2,3,4,A'))
  expect(protoHeader.ok).toBe(true)
  if (protoHeader.ok) expect(protoHeader.valid).toHaveLength(1)

  const wideRow = Array.from({ length: 105 }, (_, i) => `col${i}`)
  const wideBuf = writeXlsxBytes('Wide', [wideRow])
  expect(await parseBankBytes('xlsx', uint8ToArrayBuffer(wideBuf))).toMatchObject({ ok: false, code: 'FILE_LIMIT' })

  expect(await parseBankBytes('csv', new ArrayBuffer(0))).toMatchObject({ ok: false, code: 'READ' })
  expect(await parseBankBytes('json', toBytes('{broken json'))).toMatchObject({ ok: false, code: 'READ' })
  expect(await parseBankBytes('xlsx', toBytes('not a real zip file'))).toMatchObject({ ok: false, code: 'FILE_LIMIT' })
})

test('BankParserClient handles zero-dependency microXlsx parsing cleanly without Web Worker', async () => {
  const client = new BankParserClient()
  const xlsxBytes = await generateXlsxTemplateBytes()
  const report = await client.parseBytes('xlsx', uint8ToArrayBuffer(xlsxBytes))
  expect(report.ok).toBe(true)
  if (report.ok) {
    expect(report.valid.length).toBeGreaterThanOrEqual(4)
    expect(report.sheetName).toBe('标准题库模板')
  }
  client.dispose()
})

test('parseBankBytes returns structured READ error without rejecting on corrupted XLSX archive', async () => {
  const enc = new TextEncoder()
  const brokenZip = createZipStore([
    { name: 'xl/workbook.xml', data: enc.encode('<?xml version="1.0"?><workbook><sheets></sheets></workbook>') },
  ])
  const res = await parseBankBytes('xlsx', uint8ToArrayBuffer(brokenZip))
  expect(res).toMatchObject({ ok: false, code: 'READ' })
})

test('exportBankCsvString outputs UTF-8 BOM + CRLF + 11 columns with RFC 4180 escaping and lossless parseBankBytes round-trip', async () => {
  const csv = exportBankCsvString(ENGLISH)
  expect(csv.startsWith('\uFEFF')).toBe(true)
  expect(csv).toContain('\r\n')
  const firstLine = csv.slice(1).split('\r\n')[0]!
  expect(firstLine.split(',')).toEqual(['题目', '选项A', '选项B', '选项C', '选项D', '答案', '朗读文本', '音标', '标签', '难度', '解析'])

  const roundTrip = await parseBankBytes('csv', toBytes(csv))
  expect(roundTrip.ok).toBe(true)
  if (!roundTrip.ok) throw new Error(roundTrip.message)
  expect(roundTrip.invalidRows).toBe(0)
  expect(roundTrip.valid).toHaveLength(ENGLISH.questions.length)
  expect(roundTrip.valid[0]).toMatchObject({
    stem: ENGLISH.questions[0]!.stem,
    options: ENGLISH.questions[0]!.options,
    answer: ENGLISH.questions[0]!.answer,
    speechText: ENGLISH.questions[0]!.speechText,
    phonetic: ENGLISH.questions[0]!.phonetic,
    tag: ENGLISH.questions[0]!.tag,
    difficulty: ENGLISH.questions[0]!.difficulty,
    explanation: ENGLISH.questions[0]!.explanation,
  })

  // RFC 4180 escaping: commas, double-quotes, and embedded newlines survive round-trip
  const trickyCsv = exportBankCsvString({
    id: 'tricky-csv',
    name: '特殊符号库',
    questions: [
      {
        id: 'q1',
        stem: '"Hello, world!" 表示什么？',
        options: ['你好，世界', '再见,世界', '谢谢"世界"', '早上好'],
        answer: 0,
        difficulty: 'hard',
        tag: '逗号,引号',
        explanation: '包含,逗号和"引号"的解析',
      },
      ...ENGLISH.questions.slice(0, 3),
    ],
  })
  const trickyParsed = await parseBankBytes('csv', toBytes(trickyCsv))
  expect(trickyParsed.ok).toBe(true)
  if (!trickyParsed.ok) throw new Error(trickyParsed.message)
  expect(trickyParsed.invalidRows).toBe(0)
  expect(trickyParsed.valid[0]).toMatchObject({
    stem: '"Hello, world!" 表示什么？',
    options: ['你好，世界', '再见,世界', '谢谢"世界"', '早上好'],
    answer: 0,
    difficulty: 'hard',
    tag: '逗号,引号',
    explanation: '包含,逗号和"引号"的解析',
  })
})

test('validateQuestionDraft and formula/language helpers enforce single-question rules consistently with importer', async () => {
  expect(isFormulaText('=SUM(A1:A5)')).toBe(true)
  expect(isFormulaText('  =1+1')).toBe(true)
  expect(isFormulaText('3 + 5 = ?')).toBe(false)

  // CSV importer also rejects '=' formula text identically
  const csvWithFormula = [
    '题目,选项A,选项B,选项C,选项D,答案',
    '=SUM(1,2),1,2,3,4,A',
    '正常题1,1,2,3,4,B',
  ].join('\r\n')
  const csvRep = await parseBankBytes('csv', toBytes(csvWithFormula))
  expect(csvRep.ok).toBe(true)
  if (csvRep.ok) {
    expect(csvRep.invalidRows).toBe(1)
    expect(csvRep.errors[0]).toMatchObject({ code: 'FORMULA', field: 'question' })
  }

  // Valid draft (with trim, Chinese difficulty, and English detection)
  const okRes = validateQuestionDraft({
    id: 'q-1',
    stem: '  ambitious  ',
    options: [' 有雄心的 ', '胆小的', '困惑的', '疲惫的'],
    answer: 0,
    difficulty: '困难',
    speechText: ' ambitious ',
    phonetic: ' /æmˈbɪʃəs/ ',
    tag: ' 形容词 ',
    explanation: ' 词根 ambi- ',
  })
  expect(okRes.ok).toBe(true)
  if (okRes.ok) {
    expect(okRes.isEnglishSpeech).toBe(true)
    expect(okRes.question).toEqual({
      id: 'q-1',
      stem: 'ambitious',
      options: ['有雄心的', '胆小的', '困惑的', '疲惫的'],
      answer: 0,
      difficulty: 'hard',
      speechText: 'ambitious',
      phonetic: '/æmˈbɪʃəs/',
      tag: '形容词',
      explanation: '词根 ambi-',
    })
  }

  // Empty stem / empty option / duplicate trimmed option / '=' formula / bad answer / bad difficulty
  const badMissing = validateQuestionDraft({
    stem: '   ',
    options: ['A', '', 'C', 'D'],
    answer: 5,
    difficulty: '超级难',
  })
  expect(badMissing.ok).toBe(false)
  if (!badMissing.ok) {
    const codes = badMissing.issues.map((i) => i.code)
    expect(codes).toContain('MISSING')
    expect(codes).toContain('INVALID_ANSWER')
    expect(codes).toContain('DIFFICULTY')
  }

  const badDup = validateQuestionDraft({
    stem: '重复选项',
    options: [' 苹果 ', '苹果', '香蕉', '橙子'],
    answer: 0,
    difficulty: '简单',
  })
  expect(badDup.ok).toBe(false)
  if (!badDup.ok) {
    expect(badDup.issues.some((i) => i.code === 'DUPLICATE_OPTION')).toBe(true)
  }

  const badFormula = validateQuestionDraft({
    stem: '正常题干',
    options: ['=1+2', '2', '3', '4'],
    answer: 0,
    explanation: '=HYPERLINK("x")',
  })
  expect(badFormula.ok).toBe(false)
  if (!badFormula.ok) {
    expect(badFormula.issues.filter((i) => i.code === 'FORMULA')).toHaveLength(2)
  }

  expect(isEnglishSpeechQuestion({ stem: '你好世界' })).toBe(false)
  expect(isEnglishSpeechQuestion({ stem: 'hello world' })).toBe(true)
  expect(isEnglishSpeechQuestion({ stem: '中文题干', speechText: 'apple' })).toBe(true)
  expect(detectBankLanguage([{ stem: '3+5=?' }, { stem: '你好' }])).toBe('zh')
  expect(detectBankLanguage([{ stem: '3+5=?' }, { stem: 'apple' }])).toBe('en')
})

test('normalizeStemForDedup and analyzeImportDuplicates detect name conflict, high content overlap, and internal duplicates', () => {
  expect(normalizeStemForDedup('  “春眠不觉晓”，下一句是？  ')).toBe('春眠不觉晓下一句是')
  expect(normalizeStemForDedup('春眠不觉晓, 下一句是?')).toBe('春眠不觉晓下一句是')
  expect(normalizeStemForDedup('ＡＢＣ（Test）:！；·-')).toBe('abctest')

  const existingCustom: BankSnapshot = {
    id: 'custom-history',
    name: '深圳中考历史',
    builtin: false,
    category: '历史',
    questions: [
      { id: 'h1', stem: '秦始皇统一全国是在哪一年？', options: ['前221年', '前202年', '前209年', '前220年'], answer: 0 },
      { id: 'h2', stem: '《史记》的作者是谁？', options: ['司马迁', '班固', '司马光', '陈寿'], answer: 0 },
      { id: 'h3', stem: '造纸术的改进者是谁？', options: ['蔡伦', '毕昇', '张衡', '华佗'], answer: 0 },
      { id: 'h4', stem: '活字印刷术的发明者是？', options: ['毕昇', '蔡伦', '沈括', '祖冲之'], answer: 0 },
      { id: 'h5', stem: '“贞观之治”对应的皇帝是？', options: ['唐太宗', '唐玄宗', '汉武帝', '宋太祖'], answer: 0 },
      { id: 'h6', stem: '郑和下西洋发生在哪个朝代？', options: ['明朝', '唐朝', '宋朝', '清朝'], answer: 0 },
    ],
  }

  // Case 1: Name conflict ignoring case/whitespace (even against built-in) + high content overlap with custom bank + internal dup
  const incomingQuestions = [
    { id: 'q1', stem: '秦始皇统一全国是在哪一年?', options: ['前221年', '前202年', '前209年', '前220年'] as const, answer: 0 as const },
    { id: 'q2', stem: '史记 的作者是谁', options: ['司马迁', '班固', '司马光', '陈寿'] as const, answer: 0 as const },
    { id: 'q3', stem: '造纸术的改进者是谁！', options: ['蔡伦', '毕昇', '张衡', '华佗'] as const, answer: 0 as const },
    { id: 'q4', stem: '全新不重合的题目一', options: ['A', 'B', 'C', 'D'] as const, answer: 0 as const },
    { id: 'q5', stem: '  全新不重合的题目一？ ', options: ['A', 'B', 'C', 'D'] as const, answer: 0 as const }, // internal duplicate!
  ]
  const analysis = analyzeImportDuplicates('  深圳中考历史  ', incomingQuestions, [ENGLISH, existingCustom])
  expect(analysis.hasAnyWarning).toBe(true)
  expect(analysis.nameConflict).toMatchObject({
    bankId: 'custom-history',
    bankName: '深圳中考历史',
    builtin: false,
    category: '历史',
    questionCount: 6,
  })
  expect(analysis.highOverlaps).toHaveLength(1)
  expect(analysis.highOverlaps[0]).toMatchObject({
    bankId: 'custom-history',
    matchedCount: 3,
    totalCount: 5,
    percent: 60,
    highOverlap: true,
  })
  expect([...analysis.matchedQuestionIndices]).toEqual([0, 1, 2])
  expect([...analysis.internalDuplicateIndices]).toEqual([4])
  expect(analysis.internalDuplicateCount).toBe(1)

  // Case 2: Renamed file still triggers high overlap via >= 5 matched stems even when ratio < 30%
  const twentyQuestions = [
    ...existingCustom.questions.slice(0, 5),
    ...Array.from({ length: 15 }, (_, i) => ({
      id: `uniq-${i}`,
      stem: `独有新题 ${i}`,
      options: ['A', 'B', 'C', 'D'] as const,
      answer: 0 as const,
    })),
  ]
  const renamedHigh = analyzeImportDuplicates('换个名字的历史卷', twentyQuestions, [existingCustom])
  expect(renamedHigh.nameConflict).toBeNull()
  expect(renamedHigh.highOverlaps).toHaveLength(1)
  expect(renamedHigh.highOverlaps[0]?.matchedCount).toBe(5)
  expect(renamedHigh.highOverlaps[0]?.percent).toBe(25)
  expect(renamedHigh.highOverlaps[0]?.highOverlap).toBe(true)

  // Case 3: Low overlap (1/10 = 10%, < 5) does not trigger warning
  const lowOverlapQuestions = [
    existingCustom.questions[0]!,
    ...Array.from({ length: 9 }, (_, i) => ({
      id: `low-${i}`,
      stem: `完全独立题 ${i}`,
      options: ['A', 'B', 'C', 'D'] as const,
      answer: 0 as const,
    })),
  ]
  const lowAnalysis = analyzeImportDuplicates('全新独立库', lowOverlapQuestions, [existingCustom])
  expect(lowAnalysis.hasAnyWarning).toBe(false)
  expect(lowAnalysis.highOverlaps).toHaveLength(0)
  expect(lowAnalysis.matchedQuestionIndices.size).toBe(0)
})

test('activeQuestionsOf and CSV/JSON/XLSX exports skip disabled questions by default', async () => {
  const bankWithDisabled: BankSnapshot = {
    id: 'custom-dis-exp',
    name: '屏蔽导出测试库',
    builtin: false,
    questions: ENGLISH.questions.slice(0, 6).map((q, i) => (i === 1 || i === 4 ? { ...q, disabled: true } : q)),
  }
  expect(activeQuestionsOf(bankWithDisabled)).toHaveLength(4)

  const csvDefault = exportBankCsvString(bankWithDisabled)
  const csvParsed = await parseBankBytes('csv', toBytes(csvDefault))
  expect(csvParsed.ok).toBe(true)
  if (csvParsed.ok) {
    expect(csvParsed.valid).toHaveLength(4)
    expect(csvParsed.valid.some((q) => q.stem === bankWithDisabled.questions[1]!.stem)).toBe(false)
  }

  const jsonDefault = exportBankJsonString(bankWithDisabled)
  const jsonParsed = await parseBankBytes('json', toBytes(jsonDefault))
  expect(jsonParsed.ok).toBe(true)
  if (jsonParsed.ok) expect(jsonParsed.valid).toHaveLength(4)

  const xlsxDefault = await exportBankXlsxBytes(bankWithDisabled)
  const xlsxParsed = await parseBankBytes('xlsx', uint8ToArrayBuffer(xlsxDefault))
  expect(xlsxParsed.ok).toBe(true)
  if (xlsxParsed.ok) expect(xlsxParsed.valid).toHaveLength(4)

  // Optional onlyEnabled=false exports all 6 questions
  const csvAll = await parseBankBytes('csv', toBytes(exportBankCsvString(bankWithDisabled, false)))
  expect(csvAll.ok && csvAll.valid.length).toBe(6)
})

test('exportFullBackupJsonString and parseFullBackupBytes round-trip with disabled flags and reject single-bank/corrupt/oversized files', () => {
  const customBank: BankSnapshot = {
    id: 'custom-bak-1',
    name: '初一英语单元卷',
    builtin: false,
    category: '英语',
    language: 'en',
    questions: ENGLISH.questions.slice(0, 6).map((q, i) => (i === 2 ? { ...q, disabled: true } : q)),
  }
  const backupStr = exportFullBackupJsonString(
    { categories: ['英语', '历史'], custom: [customBank] },
    '1.6.1',
  )
  const parsed = parseFullBackupBytes(toBytes(backupStr))
  expect(parsed.ok).toBe(true)
  if (!parsed.ok) throw new Error(parsed.message)
  expect(parsed.backup.kind).toBe('quiz-clash-backup')
  expect(parsed.backup.schemaVersion).toBe(1)
  expect(parsed.backup.appVersion).toBe('1.6.1')
  expect(parsed.categoryCount).toBe(2)
  expect(parsed.bankCount).toBe(1)
  expect(parsed.totalQuestions).toBe(6)
  expect(parsed.disabledQuestions).toBe(1)
  expect(parsed.backup.custom[0]?.questions[2]?.disabled).toBe(true)
  expect(parsed.backup.custom[0]?.questions[0]?.disabled).toBeUndefined()

  // Rejects single-bank JSON object with exact prompt message
  const singleBankObj = exportBankJsonString(ENGLISH)
  const singleObjRes = parseFullBackupBytes(toBytes(singleBankObj))
  expect(singleObjRes).toEqual({
    ok: false,
    code: 'SINGLE_BANK',
    message: '这是单套题库文件，请点击「+ 导入新题库」导入',
  })

  // Rejects bare question array JSON with exact prompt message
  const singleArrayRes = parseFullBackupBytes(toBytes(JSON.stringify([{ question: 'Q', optionA: '1', optionB: '2', optionC: '3', optionD: '4', answer: 'A' }])))
  expect(singleArrayRes).toEqual({
    ok: false,
    code: 'SINGLE_BANK',
    message: '这是单套题库文件，请点击「+ 导入新题库」导入',
  })

  // Rejects empty, broken JSON, wrong schema, and >16 MiB files
  expect(parseFullBackupBytes(new ArrayBuffer(0))).toMatchObject({ ok: false, code: 'READ' })
  expect(parseFullBackupBytes(toBytes('{broken-json'))).toMatchObject({ ok: false, code: 'READ' })
  expect(parseFullBackupBytes(toBytes(JSON.stringify({ kind: 'other', schemaVersion: 1, custom: [] })))).toMatchObject({ ok: false, code: 'SCHEMA' })
  expect(parseFullBackupBytes(new ArrayBuffer(MAX_FILE_BYTES + 1))).toMatchObject({ ok: false, code: 'FILE_LIMIT' })
})
