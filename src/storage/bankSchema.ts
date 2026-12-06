// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import type { BankSnapshot, Choice, Difficulty, Question } from '../engine/battleTypes'

export type ImportField =
  | 'question'
  | 'optionA'
  | 'optionB'
  | 'optionC'
  | 'optionD'
  | 'answer'
  | 'speechText'
  | 'tag'
  | 'difficulty'
  | 'explanation'
  | 'phonetic'

export const FIELD_LABELS: Record<ImportField, string> = {
  question: '题目',
  optionA: '选项A',
  optionB: '选项B',
  optionC: '选项C',
  optionD: '选项D',
  answer: '答案',
  speechText: '朗读文本',
  tag: '标签',
  difficulty: '难度',
  explanation: '解析',
  phonetic: '音标',
}

export const UNCATEGORIZED_LABEL = '未分类'
export const MAX_CATEGORY_NAME_LENGTH = 24

export function cleanEdge(text: string): string {
  return text.replace(/^\uFEFF/, '').replace(/^[\s\u3000]+|[\s\u3000]+$/g, '')
}

export function toHalfWidth(text: string): string {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code === 0x3000) out += ' '
    else if (code >= 0xff01 && code <= 0xff5e) out += String.fromCharCode(code - 0xfee0)
    else out += text[i]!
  }
  return out
}

export function parseDifficulty(raw: string): Difficulty | null {
  if (!raw) return 'normal'
  const normalized = toHalfWidth(raw).toLowerCase()
  if (normalized === '简单' || normalized === 'easy' || normalized === '1') return 'easy'
  if (normalized === '中等' || normalized === '普通' || normalized === 'normal' || normalized === 'medium' || normalized === '2') return 'normal'
  if (normalized === '困难' || normalized === '难' || normalized === 'hard' || normalized === '3') return 'hard'
  return null
}

export function validateCategoryName(raw: string):
  | Readonly<{ ok: true; name: string }>
  | Readonly<{ ok: false; error: string }> {
  const name = raw.replace(/^[\s\u3000]+|[\s\u3000]+$/g, '')
  if (!name) return { ok: false, error: '分类名称不能为空' }
  if (name === UNCATEGORIZED_LABEL) return { ok: false, error: `「${UNCATEGORIZED_LABEL}」为系统保留名称，请换一个分类名` }
  if (name.length > MAX_CATEGORY_NAME_LENGTH) return { ok: false, error: `分类名称最多 ${MAX_CATEGORY_NAME_LENGTH} 个字符` }
  return { ok: true, name }
}

export function sanitizeCategoryName(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const res = validateCategoryName(raw)
  return res.ok ? res.name : undefined
}

export function sanitizeCategories(raw: unknown, custom: readonly BankSnapshot[]): string[] {
  const result: string[] = []
  const seen = new Set<string>()
  const push = (candidate: unknown) => {
    const clean = sanitizeCategoryName(candidate)
    const key = clean?.toLowerCase()
    if (clean && key && !seen.has(key)) {
      seen.add(key)
      result.push(clean)
    }
  }
  if (Array.isArray(raw)) {
    for (const item of raw) push(item)
  }
  for (const bank of custom) {
    if (bank.category !== undefined) push(bank.category)
  }
  return result
}

export function activeQuestionsOf(bank: Pick<BankSnapshot, 'questions'>): readonly Question[] {
  return bank.questions.filter((q) => !q.disabled)
}

export function isFormulaText(text: string): boolean {
  return cleanEdge(text).startsWith('=')
}

export function isEnglishSpeechQuestion(question: Pick<Question, 'stem' | 'speechText'>): boolean {
  return Boolean(question.speechText?.trim()) || /^[a-z][a-z '\u2019-]*$/i.test(question.stem.trim())
}

export function detectBankLanguage(questions: readonly Pick<Question, 'stem' | 'speechText'>[]): 'en' | 'zh' {
  return questions.some((q) => isEnglishSpeechQuestion(q)) ? 'en' : 'zh'
}

export interface QuestionDraftInput {
  readonly id?: string
  readonly stem: string
  readonly options: readonly [string, string, string, string] | readonly string[]
  readonly answer: number
  readonly difficulty?: string
  readonly speechText?: string
  readonly phonetic?: string
  readonly tag?: string
  readonly explanation?: string
}

export interface QuestionValidationIssue {
  readonly field: ImportField | null
  readonly code: 'MISSING' | 'INVALID_ANSWER' | 'DUPLICATE_OPTION' | 'DIFFICULTY' | 'FORMULA'
  readonly message: string
}

export type QuestionValidationResult =
  | Readonly<{
      ok: true
      question: Question
      isEnglishSpeech: boolean
    }>
  | Readonly<{
      ok: false
      issues: readonly QuestionValidationIssue[]
    }>

export function validateQuestionDraft(input: QuestionDraftInput, fallbackId = 'q-edit'): QuestionValidationResult {
  const issues: QuestionValidationIssue[] = []
  const rawFields: ReadonlyArray<readonly [ImportField, string]> = [
    ['question', input.stem ?? ''],
    ['optionA', input.options[0] ?? ''],
    ['optionB', input.options[1] ?? ''],
    ['optionC', input.options[2] ?? ''],
    ['optionD', input.options[3] ?? ''],
    ['speechText', input.speechText ?? ''],
    ['phonetic', input.phonetic ?? ''],
    ['tag', input.tag ?? ''],
    ['difficulty', input.difficulty ?? ''],
    ['explanation', input.explanation ?? ''],
  ]

  const cleaned: Record<Exclude<ImportField, 'answer'>, string> = {
    question: '',
    optionA: '',
    optionB: '',
    optionC: '',
    optionD: '',
    speechText: '',
    phonetic: '',
    tag: '',
    difficulty: '',
    explanation: '',
  }

  for (const [field, raw] of rawFields) {
    const val = cleanEdge(typeof raw === 'string' ? raw : '')
    if (val && isFormulaText(val)) {
      issues.push({
        field,
        code: 'FORMULA',
        message: `「${FIELD_LABELS[field]}」不能以 "=" 开头（禁止公式内容），请改为纯文本`,
      })
    }
    cleaned[field as Exclude<ImportField, 'answer'>] = val
  }

  if (!cleaned.question) {
    issues.push({ field: 'question', code: 'MISSING', message: '题干不能为空' })
  }

  const optFields: readonly ImportField[] = ['optionA', 'optionB', 'optionC', 'optionD']
  const options: [string, string, string, string] = [
    cleaned.optionA,
    cleaned.optionB,
    cleaned.optionC,
    cleaned.optionD,
  ]
  for (let i = 0; i < 4; i++) {
    if (!options[i]) {
      const field = optFields[i]!
      issues.push({ field, code: 'MISSING', message: `${FIELD_LABELS[field]}不能为空` })
    }
  }
  if (options.every((opt) => opt.length > 0) && new Set(options).size !== 4) {
    issues.push({
      field: null,
      code: 'DUPLICATE_OPTION',
      message: '4 个选项存在重复内容，请确保 A / B / C / D 互不相同',
    })
  }

  const parsedDifficulty = parseDifficulty(cleaned.difficulty)
  if (!parsedDifficulty) {
    issues.push({
      field: 'difficulty',
      code: 'DIFFICULTY',
      message: `难度「${cleaned.difficulty}」非法（仅支持 简单 / 中等 / 困难）`,
    })
  }

  if (typeof input.answer !== 'number' || !Number.isInteger(input.answer) || input.answer < 0 || input.answer > 3) {
    issues.push({
      field: 'answer',
      code: 'INVALID_ANSWER',
      message: '正确答案必须为 A / B / C / D 之一',
    })
  }

  if (issues.length > 0) {
    return { ok: false, issues }
  }

  const question: Question = {
    id: cleanEdge(input.id ?? '') || fallbackId,
    stem: cleaned.question,
    options,
    answer: input.answer as Choice,
    difficulty: parsedDifficulty!,
    ...(cleaned.speechText ? { speechText: cleaned.speechText } : {}),
    ...(cleaned.tag ? { tag: cleaned.tag } : {}),
    ...(cleaned.explanation ? { explanation: cleaned.explanation } : {}),
    ...(cleaned.phonetic ? { phonetic: cleaned.phonetic } : {}),
  }
  return {
    ok: true,
    question,
    isEnglishSpeech: isEnglishSpeechQuestion(question),
  }
}

export interface QuizClashFullBackup {
  readonly kind: 'quiz-clash-backup'
  readonly schemaVersion: 1
  readonly exportedAt: string
  readonly appVersion: string
  /** Optional v1.11.0+ attribution metadata. Older backups without it stay valid. */
  readonly author?: 'lhong'
  /** Optional v1.11.0+ license metadata. Older backups without it stay valid. */
  readonly license?: 'CC-BY-NC-SA-4.0'
  readonly categories: readonly string[]
  readonly custom: readonly BankSnapshot[]
}
