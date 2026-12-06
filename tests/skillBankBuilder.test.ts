import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import {
  SKILL_INSTALL_DOC_URL,
  SKILL_INSTALL_PROMPT,
  SKILL_PAGE_URL,
  SKILL_ZIP_URL,
} from '../src/components/BankManagerModal'
import { parseBankBytes, sanitizeSheetName } from '../src/storage/bankParser'

const REPO_ROOT = resolve(__dirname, '..')
const SKILL_DIR = join(REPO_ROOT, 'skills', 'quiz-clash-bank-builder')
const BUILD_SCRIPT = join(SKILL_DIR, 'scripts', 'build_bank.py')
const PACKAGE_SCRIPT = join(REPO_ROOT, 'scripts', 'package-bank-builder-skill.py')
const EXAMPLES_DIR = join(SKILL_DIR, 'examples')

let tempDir = ''

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'quiz-clash-skill-test-'))
})

afterAll(() => {
  if (tempDir) {
    rmSync(tempDir, { recursive: true, force: true })
  }
})

function runPython(scriptPath: string, args: string[], stdinText?: string) {
  return spawnSync('python3', [scriptPath, ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf-8',
    input: stdinText,
  })
}

function readAsArrayBuffer(filePath: string): ArrayBuffer {
  const buf = readFileSync(filePath)
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
}

const CHOICE_MAP = { A: 0, B: 1, C: 2, D: 3 } as const
const DIFF_MAP = { 简单: 'easy', 中等: 'normal', 困难: 'hard' } as const

describe('quiz-clash-bank-builder skill (Python stdlib <-> bankParser.ts round-trip)', () => {
  test('committed sample-bank.xlsx and sample-bank.csv parse losslessly via parseBankBytes', async () => {
    const sourceJson = JSON.parse(readFileSync(join(EXAMPLES_DIR, 'sample-input.json'), 'utf-8')) as {
      name: string
      questions: Array<{
        question: string
        options: [string, string, string, string]
        answer: 'A' | 'B' | 'C' | 'D'
        speechText?: string
        phonetic?: string
        tag?: string
        difficulty?: '简单' | '中等' | '困难'
        explanation?: string
      }>
    }

    const xlsxReport = await parseBankBytes('xlsx', readAsArrayBuffer(join(EXAMPLES_DIR, 'sample-bank.xlsx')))
    const csvReport = await parseBankBytes('csv', readAsArrayBuffer(join(EXAMPLES_DIR, 'sample-bank.csv')))

    for (const report of [xlsxReport, csvReport]) {
      expect(report.ok).toBe(true)
      if (!report.ok) throw new Error(report.message)
      expect(report.invalidRows).toBe(0)
      expect(report.errors).toHaveLength(0)
      expect(report.valid).toHaveLength(sourceJson.questions.length)

      sourceJson.questions.forEach((src, i) => {
        const parsed = report.valid[i]!
        expect(parsed.stem).toBe(src.question)
        expect(parsed.options).toEqual(src.options)
        expect(parsed.answer).toBe(CHOICE_MAP[src.answer])
        expect(parsed.difficulty).toBe(DIFF_MAP[src.difficulty ?? '中等'])
        expect(parsed.speechText).toBe(src.speechText)
        expect(parsed.phonetic).toBe(src.phonetic)
        expect(parsed.tag).toBe(src.tag)
        expect(parsed.explanation).toBe(src.explanation)
      })
    }

    // Verify CSV UTF-8 BOM + CRLF
    const rawCsv = readFileSync(join(EXAMPLES_DIR, 'sample-bank.csv'))
    expect(rawCsv[0]).toBe(0xef)
    expect(rawCsv[1]).toBe(0xbb)
    expect(rawCsv[2]).toBe(0xbf)
    expect(rawCsv.toString('utf-8')).toContain('\r\n')
  })

  test('build_bank.py defaults to single-file UTF-8 BOM .csv output when --format is omitted (no .xlsx generated)', async () => {
    const outDir = join(tempDir, 'default-csv-only')
    const bankName = '默认单文件CSV测试'
    const res = runPython(BUILD_SCRIPT, [
      '--input',
      join(EXAMPLES_DIR, 'sample-input.json'),
      '--out-dir',
      outDir,
      '--name',
      bankName,
      '--strict',
    ])
    expect(res.status, res.stderr || res.stdout).toBe(0)
    expect(res.stdout).toContain('总题数：10 题')

    const files = readdirSync(outDir).sort()
    expect(files).toEqual([`${bankName}.csv`])
    expect(existsSync(join(outDir, `${bankName}.xlsx`))).toBe(false)

    const csvPath = join(outDir, `${bankName}.csv`)
    const rawCsv = readFileSync(csvPath)
    expect(rawCsv[0]).toBe(0xef)
    expect(rawCsv[1]).toBe(0xbb)
    expect(rawCsv[2]).toBe(0xbf)
    expect(rawCsv.toString('utf-8')).toContain('\r\n')

    const report = await parseBankBytes('csv', readAsArrayBuffer(csvPath))
    expect(report.ok).toBe(true)
    if (!report.ok) throw new Error(report.message)
    expect(report.invalidRows).toBe(0)
    expect(report.errors).toHaveLength(0)
    expect(report.valid).toHaveLength(10)

    const helpRes = runPython(BUILD_SCRIPT, ['--help'])
    expect(helpRes.status, helpRes.stderr).toBe(0)
    expect(helpRes.stdout).toContain('默认 csv')
  })

  test('build_bank.py preserves fractions (3/4, 1-2), leading zeros (007), quotes/commas/newlines, XML chars (<>&), English speech/phonetic, and tricky sheet names', async () => {
    const trickyName = 'Unit 1: 边界测试 / [2026]?*\\超长工作表名称防截断检查'
    const edgeInput = {
      name: trickyName,
      questions: [
        {
          题干: '“phenomenon” 的中文意思是？',
          选项A: '现象；奇迹',
          选项B: '结论；推论',
          选项C: '原则；规律',
          选项D: '假设；猜想',
          正确答案: 'Ａ.',
          语音: 'phenomenon',
          音标: '/fəˈnɒmɪnən/',
          知识点: '英语核心词',
          难度: 'hard',
          答案解析: 'phenomenon 意为“现象”，复数形式为 phenomena。',
        },
        {
          question: '下列哪个分数等于 0.75？',
          options: ['1/4', '1/2', '3/4', '5/4'],
          answer: '3/4',
          tag: '分数防日期',
          difficulty: 'easy',
          explanation: '3/4 = 0.75，严防 Excel 把 3/4 变成 3 月 4 日。',
        },
        {
          question: '下列哪个是“1-2”与前导零“007”组合测试？',
          options: ['1-2', '007', '0007', '2-3'],
          answer: 1,
          tag: '防日期与丢零',
          difficulty: 'medium',
          explanation: '验证 1-2 不变日期，007 不被转成数字 7。',
        },
        {
          question: '解析 XML 含 <tag attr="a, b"> & \'quote\'\n第二行题干',
          options: ['<a & b>', '"a, b"', "it's ok", '行1\n行2'],
          answer: '(A)',
          tag: '转义与换行',
          difficulty: '',
          explanation: '包含逗号, "双引号", \'单引号\', < > & 与\n换行符。',
        },
        {
          question: '3 - 2 = ?（验证原文优先于 1-4 位置索引）',
          optionA: '2',
          optionB: '3',
          optionC: '4',
          optionD: '1',
          answer: '1',
          tag: '数字答案消歧',
          difficulty: '简单',
          explanation: '答案 "1" 精确匹配选项D，而不是按位置误判为选项A。',
        },
      ],
    }

    const inputPath = join(tempDir, 'edge-input.json')
    const outDir = join(tempDir, 'edge-out')
    writeFileSync(inputPath, JSON.stringify(edgeInput, null, 2), 'utf-8')

    const res = runPython(BUILD_SCRIPT, [
      '--input',
      inputPath,
      '--out-dir',
      outDir,
      '--format',
      'both',
      '--strict',
    ])
    expect(res.status, res.stderr || res.stdout).toBe(0)
    expect(res.stdout).toContain('总题数：5 题')

    // Locate generated files in outDir
    const expectedSafeFile = trickyName.replace(/[<>:"/\\|?*]/g, '_').trim()
    const xlsxPath = join(outDir, `${expectedSafeFile}.xlsx`)
    const csvPath = join(outDir, `${expectedSafeFile}.csv`)

    const xlsxReport = await parseBankBytes('xlsx', readAsArrayBuffer(xlsxPath))
    const csvReport = await parseBankBytes('csv', readAsArrayBuffer(csvPath))

    expect(xlsxReport.ok).toBe(true)
    if (xlsxReport.ok) {
      expect(xlsxReport.sheetName).toBe(sanitizeSheetName(trickyName))
    }

    for (const report of [xlsxReport, csvReport]) {
      expect(report.ok).toBe(true)
      if (!report.ok) throw new Error(report.message)
      expect(report.invalidRows).toBe(0)
      expect(report.errors).toHaveLength(0)
      expect(report.valid).toHaveLength(5)

      // Q1: English speech + phonetic + full-width answer normalization
      expect(report.valid[0]).toMatchObject({
        stem: '“phenomenon” 的中文意思是？',
        options: ['现象；奇迹', '结论；推论', '原则；规律', '假设；猜想'],
        answer: 0,
        speechText: 'phenomenon',
        phonetic: '/fəˈnɒmɪnən/',
        tag: '英语核心词',
        difficulty: 'hard',
        explanation: 'phenomenon 意为“现象”，复数形式为 phenomena。',
      })

      // Q2: 3/4 preserved verbatim as string
      expect(report.valid[1]).toMatchObject({
        options: ['1/4', '1/2', '3/4', '5/4'],
        answer: 2,
        difficulty: 'easy',
      })

      // Q3: 1-2 and 007 preserved verbatim as strings
      expect(report.valid[2]).toMatchObject({
        options: ['1-2', '007', '0007', '2-3'],
        answer: 1,
        difficulty: 'normal',
      })

      // Q4: XML special chars, quotes, commas, newlines preserved verbatim
      expect(report.valid[3]).toMatchObject({
        stem: '解析 XML 含 <tag attr="a, b"> & \'quote\'\n第二行题干',
        options: ['<a & b>', '"a, b"', "it's ok", '行1\n行2'],
        answer: 0,
        difficulty: 'normal',
        explanation: '包含逗号, "双引号", \'单引号\', < > & 与\n换行符。',
      })

      // Q5: exact numeric option match ("1" -> optionD index 3)
      expect(report.valid[4]).toMatchObject({
        options: ['2', '3', '4', '1'],
        answer: 3,
        difficulty: 'easy',
      })
    }
  })

  test('supports stdin root-array input and --validate-only mode', () => {
    const rootArray = [
      { question: 'Q1', options: ['1', '2', '3', '4'], answer: 'A' },
      { question: 'Q2', options: ['1', '2', '3', '4'], answer: 'B' },
      { question: 'Q3', options: ['1', '2', '3', '4'], answer: 'C' },
      { question: 'Q4', options: ['1', '2', '3', '4'], answer: 'D' },
    ]
    const res = runPython(BUILD_SCRIPT, ['--input', '-', '--validate-only', '--strict'], JSON.stringify(rootArray))
    expect(res.status, res.stderr).toBe(0)
    expect(res.stdout).toContain('仅校验（--validate-only）')
    expect(res.stdout).toContain('总题数：4 题')
  })

  test('rejects invalid inputs with non-zero exit code and exact question-number Chinese diagnostics', () => {
    const baseValid = [
      { question: 'Q1', options: ['甲', '乙', '丙', '丁'], answer: 'A', difficulty: '简单' },
      { question: 'Q2', options: ['甲', '乙', '丙', '丁'], answer: 'B', difficulty: '中等' },
      { question: 'Q3', options: ['甲', '乙', '丙', '丁'], answer: 'C', difficulty: '困难' },
      { question: 'Q4', options: ['甲', '乙', '丙', '丁'], answer: 'D', difficulty: '中等' },
    ]

    // 1. Fewer than 4 questions
    const tooFew = runPython(BUILD_SCRIPT, ['--input', '-', '--validate-only'], JSON.stringify(baseValid.slice(0, 3)))
    expect(tooFew.status).not.toBe(0)
    expect(tooFew.stderr).toContain('MIN_QUESTIONS')
    expect(tooFew.stderr).toContain('至少需要 4 道题目')

    // 2. Missing required field
    const missingField = structuredClone(baseValid)
    missingField[1]!.options[2] = ''
    const resMissing = runPython(BUILD_SCRIPT, ['--input', '-', '--validate-only'], JSON.stringify(missingField))
    expect(resMissing.status).not.toBe(0)
    expect(resMissing.stderr).toContain('第 2 题')
    expect(resMissing.stderr).toContain('MISSING')
    expect(resMissing.stderr).toContain('选项C')

    // 3. Duplicate option
    const dupOpt = structuredClone(baseValid)
    dupOpt[2]!.options = ['相同', '相同', '丙', '丁']
    const resDup = runPython(BUILD_SCRIPT, ['--input', '-', '--validate-only'], JSON.stringify(dupOpt))
    expect(resDup.status).not.toBe(0)
    expect(resDup.stderr).toContain('第 3 题')
    expect(resDup.stderr).toContain('DUPLICATE_OPTION')

    // 4. Invalid answer
    const badAns = structuredClone(baseValid)
    badAns[1]!.answer = 'E'
    const resAns = runPython(BUILD_SCRIPT, ['--input', '-', '--validate-only'], JSON.stringify(badAns))
    expect(resAns.status).not.toBe(0)
    expect(resAns.stderr).toContain('第 2 题')
    expect(resAns.stderr).toContain('INVALID_ANSWER')

    // 5. Invalid difficulty
    const badDiff = structuredClone(baseValid)
    badDiff[3]!.difficulty = '地狱级'
    const resDiff = runPython(BUILD_SCRIPT, ['--input', '-', '--validate-only'], JSON.stringify(badDiff))
    expect(resDiff.status).not.toBe(0)
    expect(resDiff.stderr).toContain('第 4 题')
    expect(resDiff.stderr).toContain('DIFFICULTY')

    // 6. Formula cell (=SUM(A1))
    const formulaCase = structuredClone(baseValid)
    formulaCase[0]!.question = '=SUM(A1:A5)'
    const resFormula = runPython(BUILD_SCRIPT, ['--input', '-', '--validate-only'], JSON.stringify(formulaCase))
    expect(resFormula.status).not.toBe(0)
    expect(resFormula.stderr).toContain('第 1 题')
    expect(resFormula.stderr).toContain('FORMULA')

    // 7. --strict rejects position-dependent option ("以上全对")
    const posCase = structuredClone(baseValid)
    posCase[2]!.options[3] = '以上全对'
    const resPosWarn = runPython(BUILD_SCRIPT, ['--input', '-', '--validate-only'], JSON.stringify(posCase))
    expect(resPosWarn.status).toBe(0)
    expect(resPosWarn.stdout).toContain('POSITION_DEPENDENT_OPTION')

    const resPosStrict = runPython(BUILD_SCRIPT, ['--input', '-', '--validate-only', '--strict'], JSON.stringify(posCase))
    expect(resPosStrict.status).not.toBe(0)
    expect(resPosStrict.stderr).toContain('第 3 题')
    expect(resPosStrict.stderr).toContain('POSITION_DEPENDENT_OPTION')

    // 8. --strict rejects duplicate stem
    const dupStem = structuredClone(baseValid)
    dupStem[3]!.question = dupStem[0]!.question
    const resDupStemStrict = runPython(BUILD_SCRIPT, ['--input', '-', '--validate-only', '--strict'], JSON.stringify(dupStem))
    expect(resDupStemStrict.status).not.toBe(0)
    expect(resDupStemStrict.stderr).toContain('第 4 题')
    expect(resDupStemStrict.stderr).toContain('DUPLICATE_STEM')

    // 9. Control-character-only dirty input is stripped before required/duplicate checks
    const ctrlOnly = structuredClone(baseValid)
    ctrlOnly[0]!.question = '\u0000\u000b\u000c  '
    ctrlOnly[1]!.options = ['甲', '甲\u0000', '丙', '丁']
    const resCtrl = runPython(BUILD_SCRIPT, ['--input', '-', '--validate-only'], JSON.stringify(ctrlOnly))
    expect(resCtrl.status).not.toBe(0)
    expect(resCtrl.stderr).toContain('第 1 题')
    expect(resCtrl.stderr).toContain('MISSING')
    expect(resCtrl.stderr).toContain('第 2 题')
    expect(resCtrl.stderr).toContain('DUPLICATE_OPTION')
  })

  test('sanitizes leading/trailing single quotes in Excel sheet names and parses cleanly via parseBankBytes', async () => {
    const minValid = [
      { question: 'Q1', options: ['甲', '乙', '丙', '丁'], answer: 'A' },
      { question: 'Q2', options: ['甲', '乙', '丙', '丁'], answer: 'B' },
      { question: 'Q3', options: ['甲', '乙', '丙', '丁'], answer: 'C' },
      { question: 'Q4', options: ['甲', '乙', '丙', '丁'], answer: 'D' },
    ]
    const outDir = join(tempDir, 'sheet-quote-out')

    const resQuoted = runPython(
      BUILD_SCRIPT,
      ['--input', '-', '--out-dir', outDir, '--name', "'Unit 1'", '--format', 'xlsx'],
      JSON.stringify(minValid),
    )
    expect(resQuoted.status, resQuoted.stderr || resQuoted.stdout).toBe(0)
    const quotedReport = await parseBankBytes('xlsx', readAsArrayBuffer(join(outDir, "'Unit 1'.xlsx")))
    expect(quotedReport.ok).toBe(true)
    if (!quotedReport.ok) throw new Error(quotedReport.message)
    expect(quotedReport.invalidRows).toBe(0)
    expect(quotedReport.valid).toHaveLength(4)
    expect(quotedReport.sheetName).toBe('Unit 1')
    expect(quotedReport.sheetName?.startsWith("'")).toBe(false)
    expect(quotedReport.sheetName?.endsWith("'")).toBe(false)

    const resAllQuotes = runPython(
      BUILD_SCRIPT,
      ['--input', '-', '--out-dir', outDir, '--name', "'''", '--format', 'xlsx'],
      JSON.stringify(minValid),
    )
    expect(resAllQuotes.status, resAllQuotes.stderr || resAllQuotes.stdout).toBe(0)
    const fallbackReport = await parseBankBytes('xlsx', readAsArrayBuffer(join(outDir, "'''.xlsx")))
    expect(fallbackReport.ok).toBe(true)
    if (!fallbackReport.ok) throw new Error(fallbackReport.message)
    expect(fallbackReport.invalidRows).toBe(0)
    expect(fallbackReport.sheetName).toBe('题库')
  })

  test('package-bank-builder-skill.py creates a deterministic, clean zip with quiz-clash-bank-builder/ root', () => {
    const zipPath1 = join(tempDir, 'pkg1', 'quiz-clash-bank-builder.zip')
    const zipPath2 = join(tempDir, 'pkg2', 'quiz-clash-bank-builder.zip')

    const res1 = runPython(PACKAGE_SCRIPT, ['--output', zipPath1])
    expect(res1.status, res1.stderr || res1.stdout).toBe(0)
    expect(res1.stdout).toContain('SHA-256')

    const res2 = runPython(PACKAGE_SCRIPT, ['--output', zipPath2])
    expect(res2.status, res2.stderr || res2.stdout).toBe(0)

    const hash1 = createHash('sha256').update(readFileSync(zipPath1)).digest('hex')
    const hash2 = createHash('sha256').update(readFileSync(zipPath2)).digest('hex')
    expect(hash1).toBe(hash2)

    // Inspect entries via Python stdlib zipfile (cross-platform)
    const listRes = spawnSync(
      'python3',
      ['-c', 'import json, sys, zipfile; zf = zipfile.ZipFile(sys.argv[1]); print(json.dumps(zf.namelist()))', zipPath1],
      { encoding: 'utf-8' },
    )
    expect(listRes.status, listRes.stderr).toBe(0)
    const entries = JSON.parse(listRes.stdout) as string[]

    expect(entries).toHaveLength(8)
    for (const entry of entries) {
      expect(entry.startsWith('quiz-clash-bank-builder/')).toBe(true)
      expect(entry).not.toMatch(/(^|\/)\._/)
      expect(entry).not.toContain('.DS_Store')
      expect(entry).not.toContain('__pycache__')
      expect(entry).not.toMatch(/\.pyc$/)
    }

    const requiredEntries = [
      'quiz-clash-bank-builder/INSTALL.md',
      'quiz-clash-bank-builder/SKILL.md',
      'quiz-clash-bank-builder/README.md',
      'quiz-clash-bank-builder/scripts/build_bank.py',
      'quiz-clash-bank-builder/references/schema.md',
      'quiz-clash-bank-builder/examples/sample-input.json',
      'quiz-clash-bank-builder/examples/sample-bank.xlsx',
      'quiz-clash-bank-builder/examples/sample-bank.csv',
    ]
    for (const req of requiredEntries) {
      expect(entries).toContain(req)
    }

    // Verify BankManagerModal AI Skill constants stay synced with INSTALL.md URLs
    const installDoc = readFileSync(join(SKILL_DIR, 'INSTALL.md'), 'utf-8')
    expect(installDoc).toContain(SKILL_ZIP_URL)
    expect(installDoc).toContain(`${SKILL_ZIP_URL}.sha256`)
    expect(SKILL_INSTALL_PROMPT).toContain(SKILL_INSTALL_DOC_URL)
    expect(SKILL_PAGE_URL).toBe('https://zhiren.17m.top/skills/')
    expect(SKILL_INSTALL_DOC_URL).toBe('https://zhiren.17m.top/skills/INSTALL.md')
    expect(SKILL_ZIP_URL).toBe('https://zhiren.17m.top/skills/quiz-clash-bank-builder.zip')

    // v1.9.1: demo.example.invalid/quiz-clash-skills/ has been fully migrated to the production site.
    for (const url of [SKILL_INSTALL_DOC_URL, SKILL_ZIP_URL, SKILL_PAGE_URL, SKILL_INSTALL_PROMPT]) {
      expect(url).toContain('https://zhiren.17m.top/skills/')
      expect(url).not.toContain('demo.example.invalid')
    }
    expect(installDoc).not.toContain('demo.example.invalid')
  })
})
