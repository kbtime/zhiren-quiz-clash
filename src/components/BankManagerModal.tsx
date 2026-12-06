// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { useEffect, useRef, useState } from 'react'
import { BUILTIN_BANKS } from '../data/builtinBanks'
import { speechText } from '../engine/audioEngine'
import type { BankSnapshot, BattleMode, Choice, Difficulty, Question, Side } from '../engine/battleTypes'
import {
  activeQuestionsOf,
  analyzeImportDuplicates,
  detectBankLanguage,
  exportBankCsvString,
  exportBankJsonString,
  exportBankXlsxBytes,
  exportFullBackupJsonString,
  generateCsvTemplateString,
  generateXlsxTemplateBytes,
  parseFullBackupBytes,
  validateQuestionDraft,
} from '../storage/bankParser'
import type { BackupParseResult, ImportReport, QuestionDraftInput, QuizClashFullBackup } from '../storage/bankParser'
import { BankParserClient } from '../storage/bankParserClient'
import { readFileAsArrayBuffer } from '../storage/readFileBytes'
import {
  MAX_CATEGORY_NAME_LENGTH,
  UNCATEGORIZED_LABEL,
  sanitizeCategories,
  validateCategoryName,
} from '../storage/bankStore'
import type { BankStoreView } from '../storage/bankStore'
import { ArcadeBadge } from './ui/ArcadeBadge'
import { ArcadeIcon } from './ui/ArcadeIcon'

const CHOICE_CAPS = ['A', 'B', 'C', 'D'] as const
const CATEGORY_SUGGESTIONS = ['英语', '数学', '语文', '历史', '物理', '科学'] as const
const NEW_CATEGORY_SENTINEL = '__new_category__'

const EMPTY_QUESTION_DRAFT: QuestionEditDraft = {
  stem: '',
  options: ['', '', '', ''],
  answer: 0,
  difficulty: 'normal',
  explanation: '',
  tag: '',
  speechText: '',
  phonetic: '',
}

function formatDateTag(date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function formatBackupTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const DIFFICULTY_LABELS: Readonly<Record<Difficulty, string>> = {
  easy: '简单',
  normal: '中等',
  hard: '困难',
}

export const SKILL_INSTALL_DOC_URL = 'https://zhiren.17m.top/skills/INSTALL.md'
export const SKILL_ZIP_URL = 'https://zhiren.17m.top/skills/quiz-clash-bank-builder.zip'
export const SKILL_PAGE_URL = 'https://zhiren.17m.top/skills/'
export const SKILL_INSTALL_PROMPT =
  '请阅读 https://zhiren.17m.top/skills/INSTALL.md 的安装说明，帮我自动下载并安装《智刃对决》题库制作技能（quiz-clash-bank-builder），完成后跑一遍自检并告诉我怎么发资料给你出题。'

interface QuestionEditDraft {
  readonly stem: string
  readonly options: readonly [string, string, string, string]
  readonly answer: Choice
  readonly difficulty: Difficulty
  readonly explanation: string
  readonly tag: string
  readonly speechText: string
  readonly phonetic: string
}

export interface QuestionDiffItem {
  readonly key: string
  readonly label: string
  readonly before: string
  readonly after: string
  readonly highlight?: 'answer'
}

function questionToDraft(q: Question): QuestionEditDraft {
  return {
    stem: q.stem,
    options: [q.options[0], q.options[1], q.options[2], q.options[3]],
    answer: q.answer,
    difficulty: q.difficulty ?? 'normal',
    explanation: q.explanation ?? '',
    tag: q.tag ?? '',
    speechText: q.speechText ?? '',
    phonetic: q.phonetic ?? '',
  }
}

export function buildQuestionDiff(original: Question, next: Question): QuestionDiffItem[] {
  const diffs: QuestionDiffItem[] = []
  if (original.stem.trim() !== next.stem) {
    diffs.push({ key: 'stem', label: '题干', before: original.stem, after: next.stem })
  }
  for (let i = 0; i < 4; i++) {
    const oldOpt = original.options[i] ?? ''
    const newOpt = next.options[i] ?? ''
    if (oldOpt.trim() !== newOpt) {
      diffs.push({
        key: `option-${i}`,
        label: `选项 ${CHOICE_CAPS[i]}`,
        before: oldOpt,
        after: newOpt,
      })
    }
  }
  if (original.answer !== next.answer) {
    diffs.push({
      key: 'answer',
      label: '正确答案',
      before: `${CHOICE_CAPS[original.answer]} (${original.options[original.answer]})`,
      after: `${CHOICE_CAPS[next.answer]} (${next.options[next.answer]})`,
      highlight: 'answer',
    })
  }
  const origDiff: Difficulty = original.difficulty ?? 'normal'
  const nextDiff: Difficulty = next.difficulty ?? 'normal'
  if (origDiff !== nextDiff) {
    diffs.push({
      key: 'difficulty',
      label: '难度',
      before: DIFFICULTY_LABELS[origDiff],
      after: DIFFICULTY_LABELS[nextDiff],
    })
  }
  if ((original.tag ?? '').trim() !== (next.tag ?? '').trim()) {
    diffs.push({
      key: 'tag',
      label: '知识点标签',
      before: original.tag?.trim() || '（空）',
      after: next.tag?.trim() || '（空）',
    })
  }
  if ((original.explanation ?? '').trim() !== (next.explanation ?? '').trim()) {
    diffs.push({
      key: 'explanation',
      label: '解析',
      before: original.explanation?.trim() || '（空）',
      after: next.explanation?.trim() || '（空）',
    })
  }
  if ((original.speechText ?? '').trim() !== (next.speechText ?? '').trim()) {
    diffs.push({
      key: 'speechText',
      label: '朗读文本',
      before: original.speechText?.trim() || '（空）',
      after: next.speechText?.trim() || '（空）',
    })
  }
  if ((original.phonetic ?? '').trim() !== (next.phonetic ?? '').trim()) {
    diffs.push({
      key: 'phonetic',
      label: '音标',
      before: original.phonetic?.trim() || '（空）',
      after: next.phonetic?.trim() || '（空）',
    })
  }
  return diffs
}

function isDraftDirty(original: Question, draft: QuestionEditDraft): boolean {
  if (original.stem.trim() !== draft.stem.trim()) return true
  for (let i = 0; i < 4; i++) {
    if ((original.options[i] ?? '').trim() !== (draft.options[i] ?? '').trim()) return true
  }
  if (original.answer !== draft.answer) return true
  if ((original.difficulty ?? 'normal') !== draft.difficulty) return true
  if ((original.tag ?? '').trim() !== draft.tag.trim()) return true
  if ((original.explanation ?? '').trim() !== draft.explanation.trim()) return true
  if ((original.speechText ?? '').trim() !== draft.speechText.trim()) return true
  if ((original.phonetic ?? '').trim() !== draft.phonetic.trim()) return true
  return false
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall back to execCommand for file:// offline or restricted contexts
  }
  if (typeof document === 'undefined') return false
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.top = '-9999px'
  textarea.style.left = '-9999px'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  try {
    textarea.focus()
    textarea.select()
    textarea.setSelectionRange(0, text.length)
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    textarea.remove()
  }
}

function triggerDownload(filename: string, content: BlobPart, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function tierLabel(view: BankStoreView): { text: string; variant: 'emerald' | 'gold' | 'crimson' } {
  const total = BUILTIN_BANKS.length + view.snapshot.custom.length
  if (view.tier === 'indexeddb') return { text: `IndexedDB 已就绪 · 共 ${total} 套题库`, variant: 'emerald' }
  if (view.tier === 'localStorage') return { text: `localStorage 降级存储 · 共 ${total} 套题库`, variant: 'gold' }
  return { text: `内存临时模式（刷新不保留）· 共 ${total} 套题库`, variant: 'crimson' }
}

export function BankManagerModal({
  storeView,
  activeMode,
  voice,
  onSpeak,
  onCancelSpeech,
  onImportBank,
  onRenameBank,
  onDeleteBank,
  onUpdateQuestion,
  onAddQuestion,
  onToggleQuestionDisabled,
  onCreateCategory,
  onRenameCategory,
  onRenameUncategorized,
  onDeleteCategory,
  onSetBankCategory,
  onRestoreBackup,
  onClose,
}: {
  storeView: BankStoreView
  activeMode: BattleMode
  voice: boolean
  onSpeak: (text: string) => void
  onCancelSpeech: () => void
  onImportBank: (bank: BankSnapshot, useSides: readonly Side[]) => Promise<boolean>
  onRenameBank: (bankId: string, name: string) => Promise<boolean>
  onDeleteBank: (bankId: string) => Promise<boolean>
  onUpdateQuestion?: (bankId: string, questionId: string, nextQuestion: Question) => Promise<boolean>
  onAddQuestion?: (bankId: string, nextQuestion: QuestionDraftInput) => Promise<{ ok: boolean; question?: Question; error?: string }>
  onToggleQuestionDisabled?: (bankId: string, questionId: string, disabled: boolean) => Promise<{ ok: boolean; error?: string }>
  onCreateCategory?: (name: string) => Promise<{ ok: boolean; name?: string; error?: string }>
  onRenameCategory?: (oldName: string, newName: string) => Promise<{ ok: boolean; error?: string }>
  onRenameUncategorized?: (newName: string) => Promise<{ ok: boolean; targetCategory?: string; movedCount?: number; merged?: boolean; error?: string }>
  onDeleteCategory?: (name: string) => Promise<boolean>
  onSetBankCategory?: (bankId: string, category: string | undefined) => Promise<boolean>
  onRestoreBackup?: (
    backupData: Readonly<Pick<QuizClashFullBackup, 'categories' | 'custom'>>,
    mode: 'merge' | 'replace',
  ) => Promise<{ ok: boolean; importedBanks: number; renamedBanks: number; totalCategories: number; error?: string }>
  onClose: () => void
}) {
  const parserRef = useRef<BankParserClient | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const backupFileInputRef = useRef<HTMLInputElement>(null)
  const skillPromptRef = useRef<HTMLDivElement>(null)
  const skillCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const handleSeqRef = useRef(0)
  const mountedRef = useRef(true)
  const downloadingRef = useRef(false)
  const [rightMode, setRightMode] = useState<'import' | 'preview'>('import')
  const [selectedBankId, setSelectedBankId] = useState<string>(BUILTIN_BANKS[0]!.id)
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'enabled' | 'disabled'>('all')
  const [pageSize, setPageSize] = useState<20 | 50>(20)
  const [currentPage, setCurrentPage] = useState(1)
  const [pageJumpDraft, setPageJumpDraft] = useState('')
  const [dragging, setDragging] = useState(false)
  const [parsing, setParsing] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [fileName, setFileName] = useState<string>('')
  const [report, setReport] = useState<ImportReport | null>(null)
  const [skillCardExpanded, setSkillCardExpanded] = useState(true)
  const [skillPromptCopied, setSkillPromptCopied] = useState(false)
  const [importName, setImportName] = useState('')
  const [importCategory, setImportCategory] = useState('')
  const [importNewCategoryName, setImportNewCategoryName] = useState('')
  const [importCategoryError, setImportCategoryError] = useState<string | null>(null)
  const [pendingBankId, setPendingBankId] = useState('')
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [errorToast, setErrorToast] = useState<string | null>(null)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  // Module A: Single-question inline editor & manual add state
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState<QuestionEditDraft | null>(null)
  const [editStep, setEditStep] = useState<'form' | 'diff' | 'discard'>('form')
  const [savingQuestion, setSavingQuestion] = useState(false)
  const [addingQuestion, setAddingQuestion] = useState(false)
  const [addDraft, setAddDraft] = useState<QuestionEditDraft>(EMPTY_QUESTION_DRAFT)
  const [addTouched, setAddTouched] = useState(false)
  const [savingNewQuestion, setSavingNewQuestion] = useState(false)

  // Module B: Level-1 category management & sidebar accordion state
  const [builtinCollapsed, setBuiltinCollapsed] = useState(() => storeView.snapshot.custom.length > 0)
  const [creatingCategory, setCreatingCategory] = useState(false)
  const [newCategoryDraft, setNewCategoryDraft] = useState('')
  const [categoryError, setCategoryError] = useState<string | null>(null)
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({})
  const [renamingCategory, setRenamingCategory] = useState<string | null>(null)
  const [renameCategoryDraft, setRenameCategoryDraft] = useState('')
  const [renameCategoryError, setRenameCategoryError] = useState<string | null>(null)
  const [renamingUncategorized, setRenamingUncategorized] = useState(false)
  const [renameUncatDraft, setRenameUncatDraft] = useState('')
  const [renameUncatError, setRenameUncatError] = useState<string | null>(null)
  const [confirmDeleteCategory, setConfirmDeleteCategory] = useState<string | null>(null)

  // Module C: Full backup / migration panel state
  const [backupPanelOpen, setBackupPanelOpen] = useState(false)
  const [backupError, setBackupError] = useState<string | null>(null)
  const [pendingBackup, setPendingBackup] = useState<Extract<BackupParseResult, { ok: true }> | null>(null)
  const [backupConfirmReplace, setBackupConfirmReplace] = useState(false)
  const [restoringBackup, setRestoringBackup] = useState(false)

  const clearSkillCopyTimer = () => {
    if (skillCopyTimerRef.current !== null) {
      clearTimeout(skillCopyTimerRef.current)
      skillCopyTimerRef.current = null
    }
  }

  const closeQuestionEditor = () => {
    setEditingQuestionId(null)
    setEditDraft(null)
    setEditStep('form')
    setSavingQuestion(false)
  }

  const closeAddQuestionForm = () => {
    setAddingQuestion(false)
    setAddDraft(EMPTY_QUESTION_DRAFT)
    setAddTouched(false)
    setSavingNewQuestion(false)
  }

  useEffect(() => {
    mountedRef.current = true
    parserRef.current = new BankParserClient()
    return () => {
      mountedRef.current = false
      clearSkillCopyTimer()
      parserRef.current?.dispose()
      parserRef.current = null
      onCancelSpeech()
    }
  }, [onCancelSpeech])

  useEffect(() => {
    if (rightMode !== 'import') {
      clearSkillCopyTimer()
      setSkillPromptCopied(false)
    }
  }, [rightMode])

  useEffect(() => {
    setSkillCardExpanded(report === null)
  }, [report])

  const { custom, preferences } = storeView.snapshot
  const categories = sanitizeCategories(storeView.snapshot.categories, custom)
  const activePicks = preferences.picks[activeMode]
  const allBanks: readonly BankSnapshot[] = [...BUILTIN_BANKS, ...custom]
  const previewBank = allBanks.find((b) => b.id === selectedBankId) ?? BUILTIN_BANKS[0]!
  const badge = tierLabel(storeView)

  const editingOriginal = editingQuestionId
    ? previewBank.questions.find((q) => q.id === editingQuestionId) ?? null
    : null
  const editDirty = Boolean(editingOriginal && editDraft && isDraftDirty(editingOriginal, editDraft))

  const handleEscapeFromEditor = () => {
    if (editStep === 'diff' || editStep === 'discard') {
      setEditStep('form')
      return
    }
    if (editDirty) {
      setEditStep('discard')
      return
    }
    closeQuestionEditor()
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (event.defaultPrevented) return
      if (backupPanelOpen) {
        event.preventDefault()
        setBackupPanelOpen(false)
        setBackupConfirmReplace(false)
        return
      }
      if (addingQuestion) {
        event.preventDefault()
        closeAddQuestionForm()
        return
      }
      if (editingQuestionId !== null) {
        event.preventDefault()
        handleEscapeFromEditor()
        return
      }
      if (renamingId !== null) {
        event.preventDefault()
        setRenamingId(null)
        return
      }
      if (renamingUncategorized) {
        event.preventDefault()
        setRenamingUncategorized(false)
        setRenameUncatError(null)
        return
      }
      if (renamingCategory !== null) {
        event.preventDefault()
        setRenamingCategory(null)
        setRenameCategoryError(null)
        return
      }
      if (creatingCategory) {
        event.preventDefault()
        setCreatingCategory(false)
        setCategoryError(null)
        return
      }
      if (confirmDeleteCategory !== null) {
        event.preventDefault()
        setConfirmDeleteCategory(null)
        return
      }
      event.preventDefault()
      onCancelSpeech()
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [
    onClose,
    onCancelSpeech,
    backupPanelOpen,
    addingQuestion,
    renamingId,
    renamingUncategorized,
    renamingCategory,
    creatingCategory,
    confirmDeleteCategory,
    editingQuestionId,
    editStep,
    editDirty,
  ])

  const safeDownload = async (
    filename: string,
    makeContent: () => BlobPart | Promise<BlobPart>,
    mime: string,
    successToast?: string,
  ) => {
    if (downloadingRef.current) return
    downloadingRef.current = true
    setDownloading(true)
    try {
      setErrorToast(null)
      const content = await makeContent()
      if (!mountedRef.current) return
      triggerDownload(filename, content, mime)
      if (successToast) setStatusMessage(successToast)
    } catch {
      if (mountedRef.current) {
        setErrorToast(`导出文件「${filename}」失败，请重试或换用 JSON 格式导出`)
      }
    } finally {
      downloadingRef.current = false
      if (mountedRef.current) setDownloading(false)
    }
  }

  const switchToPreviewBank = (bankId: string) => {
    closeQuestionEditor()
    closeAddQuestionForm()
    setSelectedBankId(bankId)
    setRightMode('preview')
    setSearchQuery('')
    setStatusFilter('all')
    setCurrentPage(1)
    setPageJumpDraft('')
  }

  const switchToImportMode = () => {
    closeQuestionEditor()
    closeAddQuestionForm()
    setRightMode('import')
  }

  const handleCancelImport = () => {
    handleSeqRef.current++
    setParsing(false)
    setReport(null)
    setFileName('')
    setImportName('')
    setImportCategory('')
    setImportNewCategoryName('')
    setImportCategoryError(null)
    setPendingBankId('')
    setSkillCardExpanded(true)
  }

  const handleFile = async (file: File) => {
    const seq = ++handleSeqRef.current
    closeQuestionEditor()
    setRightMode('import')
    setStatusMessage(null)
    setErrorToast(null)
    setImportCategoryError(null)
    setParsing(true)
    setFileName(file.name)
    setReport(null)
    const baseName = file.name.replace(/\.(xlsx|csv|json)$/i, '').trim() || '自定义题库'
    setImportName(baseName)
    setPendingBankId('custom-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6))
    const parser = parserRef.current
    if (!parser) {
      setParsing(false)
      return
    }
    try {
      const result = await parser.parseFile(file)
      if (!mountedRef.current || seq !== handleSeqRef.current) return
      if (result.ok && result.suggestedName) setImportName(result.suggestedName)
      setReport(result)
    } catch {
      if (!mountedRef.current || seq !== handleSeqRef.current) return
      setReport({ ok: false, code: 'READ', message: '解析文件失败，请检查文件格式或网络后重试' })
    } finally {
      if (mountedRef.current && seq === handleSeqRef.current) {
        setParsing(false)
      }
    }
  }

  const handleCommitImport = async () => {
    if (!report || !report.ok || report.valid.length < 4) return
    const trimmed = importName.trim() || '自定义题库'
    let targetCategory: string | undefined
    if (importCategory === NEW_CATEGORY_SENTINEL) {
      const check = validateCategoryName(importNewCategoryName)
      if (!check.ok) {
        setImportCategoryError(check.error)
        return
      }
      targetCategory = check.name
    } else if (importCategory.trim()) {
      targetCategory = importCategory.trim()
    }
    setImportCategoryError(null)

    const questions = report.valid.map((q, idx) => ({ ...q, id: `${pendingBankId}-q${idx}` }))
    const bank: BankSnapshot = {
      id: pendingBankId || ('custom-' + Date.now().toString(36)),
      name: trimmed,
      builtin: false,
      language: detectBankLanguage(questions),
      createdAt: Date.now(),
      questions,
      ...(targetCategory ? { category: targetCategory } : {}),
    }
    const ok = await onImportBank(bank, [])
    if (ok) {
      if (targetCategory) {
        setCollapsedCategories((prev) => ({ ...prev, [targetCategory!]: false }))
      }
      const catSuffix = targetCategory ? `，已归入「${targetCategory}」` : ''
      setStatusMessage(`已成功导入「${bank.name}」（共 ${bank.questions.length} 题${catSuffix}），可在备战大厅为 P1 / P2 选用`)
      setSelectedBankId(bank.id)
      setReport(null)
      setFileName('')
      setImportCategory('')
      setImportNewCategoryName('')
      setRightMode('preview')
    }
  }

  const handleConfirmRename = async (bankId: string) => {
    const trimmed = renameDraft.trim()
    if (!trimmed) return
    const ok = await onRenameBank(bankId, trimmed)
    if (ok) {
      setRenamingId(null)
      setStatusMessage(`已重命名为「${trimmed}」`)
    }
  }

  const handleConfirmDelete = async (bankId: string) => {
    const target = custom.find((b) => b.id === bankId)
    const ok = await onDeleteBank(bankId)
    if (ok) {
      setConfirmDeleteId(null)
      if (selectedBankId === bankId) {
        closeQuestionEditor()
        setSelectedBankId(BUILTIN_BANKS[0]!.id)
      }
      setStatusMessage(`已删除「${target?.name ?? '自定义题库'}」，若正被备战厅选中已自动回退至默认内置库`)
    }
  }

  const handleCreateCategory = async () => {
    const check = validateCategoryName(newCategoryDraft)
    if (!check.ok) {
      setCategoryError(check.error)
      return
    }
    const existingConflict = categories.find((cat) => cat.toLowerCase() === check.name.toLowerCase())
    if (existingConflict) {
      setCategoryError(`分类「${existingConflict}」已存在`)
      return
    }
    const res = onCreateCategory
      ? await onCreateCategory(check.name)
      : { ok: false, error: '当前暂不支持创建分类' }
    if (!mountedRef.current) return
    if (res.ok) {
      const created = res.name ?? check.name
      setCreatingCategory(false)
      setNewCategoryDraft('')
      setCategoryError(null)
      setCollapsedCategories((prev) => ({ ...prev, [created]: false }))
      setStatusMessage(`已新建分类「${created}」`)
    } else {
      setCategoryError(res.error ?? '创建分类失败，请检查分类名称')
    }
  }

  const handleConfirmRenameCategory = async (oldName: string) => {
    const check = validateCategoryName(renameCategoryDraft)
    if (!check.ok) {
      setRenameCategoryError(check.error)
      return
    }
    if (check.name === oldName) {
      setRenamingCategory(null)
      setRenameCategoryError(null)
      return
    }
    const existingConflict = categories.find((cat) => cat !== oldName && cat.toLowerCase() === check.name.toLowerCase())
    if (existingConflict) {
      setRenameCategoryError(`分类「${existingConflict}」已存在`)
      return
    }
    const res = onRenameCategory
      ? await onRenameCategory(oldName, check.name)
      : { ok: false, error: '当前暂不支持重命名分类' }
    if (!mountedRef.current) return
    if (res.ok) {
      setRenamingCategory(null)
      setRenameCategoryError(null)
      if (importCategory === oldName) setImportCategory(check.name)
      setCollapsedCategories((prev) => {
        if (!(oldName in prev)) return prev
        const next = { ...prev, [check.name]: prev[oldName]! }
        delete next[oldName]
        return next
      })
      setStatusMessage(`已将分类「${oldName}」重命名为「${check.name}」`)
    } else {
      setRenameCategoryError(res.error ?? '重命名分类失败')
    }
  }

  const handleConfirmDeleteCategory = async (catName: string) => {
    const movedCount = custom.filter((b) => b.category === catName).length
    const ok = onDeleteCategory ? await onDeleteCategory(catName) : false
    if (!mountedRef.current) return
    if (ok) {
      setConfirmDeleteCategory(null)
      if (importCategory === catName) setImportCategory('')
      setStatusMessage(
        movedCount > 0
          ? `已删除分类「${catName}」，下属 ${movedCount} 套题库已安全移至「${UNCATEGORIZED_LABEL}」`
          : `已删除空分类「${catName}」`,
      )
    }
  }

  const handleChangeBankCategory = async (bankId: string, rawCategory: string) => {
    const nextCategory = rawCategory.trim() ? rawCategory.trim() : undefined
    const target = custom.find((b) => b.id === bankId)
    const ok = onSetBankCategory ? await onSetBankCategory(bankId, nextCategory) : false
    if (!mountedRef.current) return
    if (ok) {
      const groupKey = nextCategory ?? UNCATEGORIZED_LABEL
      setCollapsedCategories((prev) => ({ ...prev, [groupKey]: false }))
      setStatusMessage(`已将「${target?.name ?? previewBank.name}」移至「${nextCategory ?? UNCATEGORIZED_LABEL}」`)
    }
  }

  const handleConfirmRenameUncategorized = async () => {
    const check = validateCategoryName(renameUncatDraft)
    if (!check.ok) {
      setRenameUncatError(check.error)
      return
    }
    const res = onRenameUncategorized
      ? await onRenameUncategorized(check.name)
      : { ok: false, error: '当前暂不支持重命名未分类' }
    if (!mountedRef.current) return
    if (res.ok) {
      const targetCat = res.targetCategory ?? check.name
      setRenamingUncategorized(false)
      setRenameUncatDraft('')
      setRenameUncatError(null)
      setCollapsedCategories((prev) => ({ ...prev, [targetCat]: false }))
      setStatusMessage(
        res.merged
          ? `已将 ${res.movedCount ?? uncategorizedBanks.length} 套未分类题库并入已有分类「${targetCat}」`
          : `已新建分类「${targetCat}」并一键移入 ${res.movedCount ?? uncategorizedBanks.length} 套未分类题库`,
      )
    } else {
      setRenameUncatError(res.error ?? '归类未分类题库失败')
    }
  }

  const openQuestionEditor = (q: Question) => {
    if (previewBank.builtin) return
    closeAddQuestionForm()
    setEditingQuestionId(q.id)
    setEditDraft(questionToDraft(q))
    setEditStep('form')
    setSavingQuestion(false)
  }

  const handleConfirmSaveQuestion = async (q: Question, questionNumber: number, nextQuestion: Question) => {
    if (savingQuestion || previewBank.builtin || !onUpdateQuestion) return
    setSavingQuestion(true)
    try {
      const ok = await onUpdateQuestion(previewBank.id, q.id, nextQuestion)
      if (!mountedRef.current) return
      if (ok) {
        closeQuestionEditor()
        setStatusMessage(`已更新第 #${questionNumber} 题并保存`)
      } else {
        setErrorToast('保存单题修改失败，请检查题目内容是否合法')
        setSavingQuestion(false)
      }
    } catch {
      if (mountedRef.current) {
        setErrorToast('保存单题修改时出现异常，请重试')
        setSavingQuestion(false)
      }
    }
  }

  const handleSubmitAddQuestion = async (continueAdding: boolean) => {
    if (savingNewQuestion || previewBank.builtin || !onAddQuestion) return
    const validation = validateQuestionDraft({
      stem: addDraft.stem,
      options: addDraft.options,
      answer: addDraft.answer,
      difficulty: addDraft.difficulty,
      explanation: addDraft.explanation,
      tag: addDraft.tag,
      speechText: addDraft.speechText,
      phonetic: addDraft.phonetic,
    })
    if (!validation.ok) {
      setAddTouched(true)
      return
    }
    setSavingNewQuestion(true)
    try {
      const nextNum = previewBank.questions.length + 1
      const res = await onAddQuestion(previewBank.id, {
        stem: addDraft.stem,
        options: addDraft.options,
        answer: addDraft.answer,
        difficulty: addDraft.difficulty,
        explanation: addDraft.explanation,
        tag: addDraft.tag,
        speechText: addDraft.speechText,
        phonetic: addDraft.phonetic,
      })
      if (!mountedRef.current) return
      if (res.ok) {
        if (continueAdding) {
          setAddDraft(EMPTY_QUESTION_DRAFT)
          setAddTouched(false)
          setSavingNewQuestion(false)
          setStatusMessage(`已新增第 #${nextNum} 题并保存，可继续录入下一题`)
        } else {
          closeAddQuestionForm()
          setStatusMessage(`已新增第 #${nextNum} 题并保存`)
        }
      } else {
        setErrorToast(res.error ?? '新增题目失败，请检查内容')
        setSavingNewQuestion(false)
      }
    } catch {
      if (mountedRef.current) {
        setErrorToast('新增题目时出现异常，请重试')
        setSavingNewQuestion(false)
      }
    }
  }

  const handleToggleDisabled = async (q: Question, number: number) => {
    if (previewBank.builtin || !onToggleQuestionDisabled) return
    const nextDisabled = !q.disabled
    const res = await onToggleQuestionDisabled(previewBank.id, q.id, nextDisabled)
    if (!mountedRef.current) return
    if (res.ok) {
      setErrorToast(null)
      setStatusMessage(
        nextDisabled
          ? `已屏蔽第 #${number} 题（对战与默认导出将自动跳过）`
          : `已恢复启用第 #${number} 题`,
      )
    } else {
      setErrorToast(res.error ?? '更新题目启用状态失败')
    }
  }

  const handleExportFullBackup = () => {
    if (custom.length === 0 && categories.length === 0) {
      setBackupError('当前暂无自定义题库或分类可导出备份')
      return
    }
    setBackupError(null)
    const appVer = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '1.6.1'
    const filename = `quiz-clash-backup-${formatDateTag()}.json`
    void safeDownload(
      filename,
      () => exportFullBackupJsonString(storeView.snapshot, appVer),
      'application/json;charset=utf-8',
      `已导出全量备份「${filename}」（${categories.length} 个分类 · ${custom.length} 套自定义题库）`,
    )
  }

  const handleBackupFile = async (file: File) => {
    setBackupError(null)
    setPendingBackup(null)
    setBackupConfirmReplace(false)
    try {
      const buf = await readFileAsArrayBuffer(file)
      if (!mountedRef.current) return
      const parsed = parseFullBackupBytes(buf)
      if (!parsed.ok) {
        setBackupError(parsed.message)
      } else {
        setPendingBackup(parsed)
      }
    } catch {
      if (mountedRef.current) {
        setBackupError('读取备份文件失败，请重试')
      }
    }
  }

  const handleConfirmRestoreBackup = async (restoreMode: 'merge' | 'replace') => {
    if (!pendingBackup || restoringBackup || !onRestoreBackup) return
    setRestoringBackup(true)
    try {
      const res = await onRestoreBackup(pendingBackup.backup, restoreMode)
      if (!mountedRef.current) return
      if (res.ok) {
        setPendingBackup(null)
        setBackupConfirmReplace(false)
        setBackupError(null)
        setBackupPanelOpen(false)
        if (restoreMode === 'replace') {
          const stillExists = BUILTIN_BANKS.some((b) => b.id === selectedBankId) ||
            pendingBackup.backup.custom.some((b) => b.id === selectedBankId)
          if (!stillExists) setSelectedBankId(BUILTIN_BANKS[0]!.id)
          setStatusMessage(`已全量覆盖恢复：${res.totalCategories} 个分类 · ${res.importedBanks} 套自定义题库`)
        } else {
          const renameNote = res.renamedBanks > 0 ? `（其中 ${res.renamedBanks} 套重名库已自动追加备份后缀）` : ''
          setStatusMessage(`已合并导入 ${res.importedBanks} 套自定义题库${renameNote}`)
        }
      } else {
        setBackupError(res.error ?? '恢复备份失败')
      }
    } catch {
      if (mountedRef.current) {
        setBackupError('恢复备份时发生异常，请重试')
      }
    } finally {
      if (mountedRef.current) setRestoringBackup(false)
    }
  }

  const selectSkillPrompt = () => {
    const node = skillPromptRef.current
    if (!node || typeof window === 'undefined') return
    const selection = window.getSelection()
    if (!selection) return
    const range = document.createRange()
    range.selectNodeContents(node)
    selection.removeAllRanges()
    selection.addRange(range)
  }

  const handleCopySkillPrompt = async () => {
    const ok = await copyTextWithFallback(SKILL_INSTALL_PROMPT)
    if (!mountedRef.current) return
    if (ok) {
      setErrorToast(null)
      setSkillPromptCopied(true)
      setStatusMessage('已复制 AI 制题助手安装提示词，直接发送给 WorkBuddy 或任意 AI Agent 即可自动安装')
      clearSkillCopyTimer()
      skillCopyTimerRef.current = setTimeout(() => {
        skillCopyTimerRef.current = null
        if (mountedRef.current) setSkillPromptCopied(false)
      }, 2600)
    } else {
      setSkillCardExpanded(true)
      selectSkillPrompt()
      setErrorToast('浏览器未授权自动复制，已为你选中上方安装提示词，请按 Ctrl/Cmd + C 手动复制')
    }
  }

  const previewActiveCount = activeQuestionsOf(previewBank).length
  const previewDisabledCount = previewBank.questions.length - previewActiveCount

  const indexedQuestions = previewBank.questions.map((q, index) => ({ q, number: index + 1 }))
  const rawSearch = searchQuery.trim()
  const hashNumMatch = /^#(\d+)$/.exec(rawSearch)
  const pureNumMatch = /^\d+$/.exec(rawSearch)
  const lowerSearch = rawSearch.toLowerCase()

  const filteredQuestions = indexedQuestions.filter(({ q, number }) => {
    if (q.id === editingQuestionId) return true
    if (!previewBank.builtin) {
      if (statusFilter === 'enabled' && q.disabled) return false
      if (statusFilter === 'disabled' && !q.disabled) return false
    }
    if (!rawSearch) return true
    if (hashNumMatch) return number === Number(hashNumMatch[1])
    if (pureNumMatch && number === Number(pureNumMatch[1])) return true
    return (
      q.stem.toLowerCase().includes(lowerSearch) ||
      q.options.some((o) => o.toLowerCase().includes(lowerSearch)) ||
      (q.tag?.toLowerCase().includes(lowerSearch) ?? false) ||
      (q.explanation?.toLowerCase().includes(lowerSearch) ?? false)
    )
  })

  const totalFiltered = filteredQuestions.length
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize))
  const safePage = Math.min(Math.max(1, currentPage), totalPages)
  const pageStart = (safePage - 1) * pageSize
  const basePagedQuestions = filteredQuestions.slice(pageStart, pageStart + pageSize)
  const pagedQuestions = editingQuestionId && !basePagedQuestions.some((item) => item.q.id === editingQuestionId)
    ? [
        ...filteredQuestions.filter((item) => item.q.id === editingQuestionId),
        ...basePagedQuestions,
      ]
    : basePagedQuestions

  const dupAnalysis = report && report.ok
    ? analyzeImportDuplicates(importName, report.valid, allBanks)
    : null

  const backupConflictCount = pendingBackup
    ? pendingBackup.backup.custom.filter((inc) =>
        custom.some(
          (cur) => cur.id === inc.id || cur.name.trim().toLowerCase() === inc.name.trim().toLowerCase(),
        ),
      ).length
    : 0

  const triggerFilePicker = () => {
    fileInputRef.current?.click()
  }

  const triggerBackupFilePicker = () => {
    backupFileInputRef.current?.click()
  }

  const isNestedButtonTarget = (target: EventTarget | null, currentTarget: EventTarget | null): boolean => {
    if (!target || target === currentTarget) return false
    const maybeEl = target as { closest?: (selector: string) => unknown }
    return typeof maybeEl.closest === 'function' && Boolean(maybeEl.closest('button'))
  }

  const isInteractiveCardTarget = (target: EventTarget | null, currentTarget: EventTarget | null): boolean => {
    if (!target || target === currentTarget) return false
    const maybeEl = target as { closest?: (selector: string) => unknown }
    if (typeof maybeEl.closest !== 'function') return false
    return Boolean(
      maybeEl.closest('button') ||
      maybeEl.closest('select') ||
      maybeEl.closest('input') ||
      maybeEl.closest('.bank-item-ops') ||
      maybeEl.closest('.bank-delete-confirm') ||
      maybeEl.closest('.bank-rename-row'),
    )
  }

  const canSaveImport = Boolean(
    report &&
    report.ok &&
    report.valid.length >= 4 &&
    importName.trim().length > 0 &&
    (importCategory !== NEW_CATEGORY_SENTINEL || importNewCategoryName.trim().length > 0),
  )

  const uncategorizedBanks = custom.filter((bank) => !bank.category)
  const customGroupKeys = [...categories, ...(uncategorizedBanks.length > 0 ? [UNCATEGORIZED_LABEL] : [])]
  const allCustomCollapsed = customGroupKeys.length > 0 && customGroupKeys.every((key) => Boolean(collapsedCategories[key]))

  const toggleCategoryCollapse = (key: string) => {
    setCollapsedCategories((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const toggleAllCustomGroups = () => {
    const nextCollapsed = !allCustomCollapsed
    setCollapsedCategories((prev) => {
      const next = { ...prev }
      for (const key of customGroupKeys) next[key] = nextCollapsed
      return next
    })
  }

  const renderCustomBankItem = (bank: BankSnapshot) => {
    const inP1 = activePicks.P1.bankId === bank.id
    const inP2 = activePicks.P2.bankId === bank.id
    const selected = rightMode === 'preview' && selectedBankId === bank.id
    const isRenaming = renamingId === bank.id
    const isDeleting = confirmDeleteId === bank.id
    const activeCount = activeQuestionsOf(bank).length
    const disabledCount = bank.questions.length - activeCount
    const countLabel = disabledCount > 0
      ? `${activeCount} 启用 / 共 ${bank.questions.length}`
      : `${activeCount} 题`

    return <div
      key={bank.id}
      className={'bank-list-item custom-item ' + (selected ? 'selected' : '')}
      onClick={(e) => {
        if (isRenaming || isInteractiveCardTarget(e.target, e.currentTarget)) return
        switchToPreviewBank(bank.id)
      }}
    >
      {isRenaming ? (
        <div className="bank-rename-row" onClick={(e) => e.stopPropagation()}>
          <input
            type="text"
            value={renameDraft}
            aria-label="新题库名称"
            onChange={(e) => setRenameDraft(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleConfirmRename(bank.id)
              if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                setRenamingId(null)
              }
            }}
          />
          <button type="button" onClick={() => void handleConfirmRename(bank.id)}>保存</button>
          <button type="button" className="bank-cancel-btn bank-cancel-btn--compact" onClick={() => setRenamingId(null)}>取消</button>
        </div>
      ) : (
        <>
          <div className="bank-item-top">
            <strong>{bank.name}</strong>
            <div className="bank-item-badges">
              <ArcadeBadge variant="gold">自定义</ArcadeBadge>
              {inP1 && <ArcadeBadge variant="crimson">P1</ArcadeBadge>}
              {inP2 && <ArcadeBadge variant="cyan">{activeMode === 'PVE' ? 'AI' : 'P2'}</ArcadeBadge>}
            </div>
          </div>
          <div className="bank-item-sub">
            <span>{countLabel}{bank.language === 'en' ? ' · EN' : ''}</span>
            <div className="bank-item-ops" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                title="重命名"
                aria-label="重命名"
                onClick={(e) => {
                  e.stopPropagation()
                  setRenamingId(bank.id)
                  setRenameDraft(bank.name)
                  setConfirmDeleteId(null)
                }}
              >
                <ArcadeIcon name="edit" size={14} />
              </button>
              <select
                className="bank-card-cat-select"
                aria-label={`快捷移动分类 ${bank.name}`}
                title="快捷移动分类"
                value={bank.category ?? ''}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => {
                  e.stopPropagation()
                  void handleChangeBankCategory(bank.id, e.currentTarget.value)
                }}
              >
                <option value="">{UNCATEGORIZED_LABEL}</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
              <button
                type="button"
                title="删除题库"
                aria-label="删除题库"
                onClick={(e) => {
                  e.stopPropagation()
                  setConfirmDeleteId(isDeleting ? null : bank.id)
                  setRenamingId(null)
                }}
              >
                <ArcadeIcon name="trash" size={14} />
              </button>
            </div>
          </div>
          {isDeleting && (
            <div className="bank-delete-confirm" onClick={(e) => e.stopPropagation()}>
              <span>确认删除？若正被选中将自动回退内置库</span>
              <div>
                <button type="button" className="bank-cancel-btn bank-cancel-btn--compact" onClick={() => setConfirmDeleteId(null)}>取消</button>
                <button type="button" className="danger-btn" onClick={() => void handleConfirmDelete(bank.id)}>删除</button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  }

  return <div className="bank-modal-backdrop" role="dialog" aria-modal="true" aria-label="题库管理中心">
    <div className="bank-modal-window">
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.csv,.json"
        className="sr-only"
        aria-label="选择本地题库文件"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void handleFile(file)
          e.target.value = ''
        }}
      />
      <input
        ref={backupFileInputRef}
        type="file"
        accept=".json"
        className="sr-only"
        aria-label="选择全量备份文件"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void handleBackupFile(file)
          e.target.value = ''
        }}
      />
      <header className="bank-modal-head">
        <button
          type="button"
          className="bank-back-btn"
          onClick={onClose}
          aria-label="返回上一页"
        >
          <ArcadeIcon name="arrow-left" size={18} />
          <span>返回</span>
        </button>
        <div className="bank-head-title">
          <span className="bank-head-icon" aria-hidden="true"><ArcadeIcon name="bank-books" size={26} /></span>
          <div>
            <h2>题库管理中心 <span>QUESTION BANK MANAGER</span></h2>
            <p>内置 4 套演示题库（140 题）+ 自定义本地导入 · 支持查重校验、增改屏蔽、分页检索与全量备份迁移</p>
          </div>
        </div>
        <div className="bank-head-actions">
          <ArcadeBadge variant={badge.variant}>{badge.text}</ArcadeBadge>
          <button
            type="button"
            className={'backup-trigger-btn ' + (backupPanelOpen ? 'active' : '')}
            aria-expanded={backupPanelOpen}
            aria-label="备份与迁移"
            onClick={() => {
              setBackupPanelOpen((open) => !open)
              setBackupError(null)
              setBackupConfirmReplace(false)
            }}
          >
            <ArcadeIcon name="download" size={14} />
            <span>备份 / 迁移</span>
          </button>
          <button
            type="button"
            className="modal-close-btn modal-close-pill"
            onClick={onClose}
            aria-label="关闭题库管理中心"
          >
            <ArcadeIcon name="close" size={16} />
            <span>关闭</span>
          </button>
        </div>
      </header>

      {backupPanelOpen && (
        <div
          className="backup-panel-layer"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setBackupPanelOpen(false)
              setBackupConfirmReplace(false)
            }
          }}
        >
          <section className="backup-panel" aria-label="全量备份与迁移面板">
            <div className="backup-panel-head">
              <div>
                <strong>全量备份 / 跨浏览器迁移</strong>
                <p>一键导出或恢复全部自定义分类与题库（含单题屏蔽状态），支持换机或清缓存前留档</p>
              </div>
              <button
                type="button"
                className="backup-panel-close modal-close-pill"
                aria-label="收起备份面板"
                onClick={() => {
                  setBackupPanelOpen(false)
                  setBackupConfirmReplace(false)
                }}
              >
                <ArcadeIcon name="close" size={15} />
                <span>收起</span>
              </button>
            </div>

            <div className="backup-panel-actions">
              <button
                type="button"
                className="secondary-button backup-export-btn"
                disabled={downloading}
                onClick={handleExportFullBackup}
              >
                <ArcadeIcon name="download" size={15} />
                <span>导出全部备份 (.json)</span>
              </button>
              <button
                type="button"
                className="primary-button backup-import-btn"
                onClick={triggerBackupFilePicker}
              >
                <ArcadeIcon name="upload" size={15} />
                <span>从备份恢复 / 迁移</span>
              </button>
            </div>

            {backupError && (
              <div className="backup-error" role="alert">
                <ArcadeIcon name="warning" size={15} className="arcade-icon-inline" />
                <span>{backupError}</span>
              </div>
            )}

            {pendingBackup && (
              <div className="backup-preview-card" role="region" aria-label="备份文件校验摘要">
                <div className="backup-preview-title">
                  <ArcadeIcon name="check" size={15} />
                  <strong>备份校验通过，请选择恢复方式</strong>
                </div>
                <div className="backup-preview-meta">
                  <span>导出时间：<b>{formatBackupTime(pendingBackup.backup.exportedAt)}</b></span>
                  <span>分类：<b>{pendingBackup.categoryCount} 个</b></span>
                  <span>题库：<b>{pendingBackup.bankCount} 套</b></span>
                  <span>
                    题目：<b>{pendingBackup.totalQuestions} 题</b>
                    {pendingBackup.disabledQuestions > 0 ? `（含 ${pendingBackup.disabledQuestions} 屏蔽）` : ''}
                  </span>
                  <span>冲突库：<b>{backupConflictCount} 套</b></span>
                </div>
                {backupConfirmReplace ? (
                  <div className="backup-replace-confirm" role="alert">
                    <p>
                      <ArcadeIcon name="warning" size={15} className="arcade-icon-inline" />
                      <strong>全量覆盖警告：</strong>将清空当前 {custom.length} 套自定义题库与 {categories.length} 个分类，并完全替换为备份中的 {pendingBackup.bankCount} 套题库（若原选中自定义库不存在将自动安全回退至内置库）。
                    </p>
                    <div className="backup-preview-btns">
                      <button
                        type="button"
                        className="secondary-button bank-cancel-btn"
                        disabled={restoringBackup}
                        onClick={() => setBackupConfirmReplace(false)}
                      >返回</button>
                      <button
                        type="button"
                        className="danger-btn backup-confirm-replace-btn"
                        disabled={restoringBackup}
                        onClick={() => void handleConfirmRestoreBackup('replace')}
                      >{restoringBackup ? '恢复中...' : '确认全量覆盖'}</button>
                    </div>
                  </div>
                ) : (
                  <div className="backup-preview-btns">
                    <button
                      type="button"
                      className="primary-button backup-merge-btn"
                      disabled={restoringBackup}
                      onClick={() => void handleConfirmRestoreBackup('merge')}
                    >
                      <ArcadeIcon name="check" size={14} />
                      <span>{restoringBackup ? '导入中...' : '合并导入（推荐）'}</span>
                    </button>
                    <button
                      type="button"
                      className="danger-btn backup-replace-btn"
                      disabled={restoringBackup}
                      onClick={() => setBackupConfirmReplace(true)}
                    >全量覆盖恢复</button>
                    <button
                      type="button"
                      className="secondary-button backup-cancel-btn bank-cancel-btn"
                      disabled={restoringBackup}
                      onClick={() => {
                        setPendingBackup(null)
                        setBackupError(null)
                        setBackupConfirmReplace(false)
                      }}
                    >取消</button>
                  </div>
                )}
              </div>
            )}
            <div className="backup-panel-foot">
              <button
                type="button"
                className="bank-cancel-btn backup-panel-foot-close"
                onClick={() => {
                  setBackupPanelOpen(false)
                  setBackupConfirmReplace(false)
                }}
              >
                收起面板
              </button>
            </div>
          </section>
        </div>
      )}

      <div className="bank-modal-body">
        <aside className="bank-sidebar" aria-label="题库列表">
          <div className="bank-sidebar-actions">
            <button
              type="button"
              className={'sidebar-mode-btn ' + (rightMode === 'import' ? 'active' : '')}
              onClick={() => {
                switchToImportMode()
                triggerFilePicker()
              }}
            >+ 导入新题库</button>
          </div>

          <div className="cat-accordion-group builtin-accordion-group" data-group="builtin">
            <div className="cat-group-header">
              <button
                type="button"
                className="cat-toggle-btn builtin-toggle-btn"
                aria-expanded={!builtinCollapsed}
                onClick={() => setBuiltinCollapsed((prev) => !prev)}
              >
                <span className="cat-chevron" aria-hidden="true">{builtinCollapsed ? '▸' : '▾'}</span>
                <strong className="cat-name">内置演示题库</strong>
                <span className="cat-count">{BUILTIN_BANKS.length} 套 · {BUILTIN_BANKS.reduce((s, b) => s + b.questions.length, 0)} 题</span>
              </button>
              <ArcadeBadge variant="slate">只读</ArcadeBadge>
            </div>
            {!builtinCollapsed && (
              <div className="cat-group-items">
                {BUILTIN_BANKS.map((bank) => {
                  const inP1 = activePicks.P1.bankId === bank.id
                  const inP2 = activePicks.P2.bankId === bank.id
                  const selected = rightMode === 'preview' && selectedBankId === bank.id
                  return <div
                    key={bank.id}
                    className={'bank-list-item ' + (selected ? 'selected' : '')}
                    onClick={() => switchToPreviewBank(bank.id)}
                  >
                    <div className="bank-item-top">
                      <strong>{bank.name}</strong>
                      <div className="bank-item-badges">
                        <ArcadeBadge variant="slate">内置</ArcadeBadge>
                        {inP1 && <ArcadeBadge variant="crimson">P1</ArcadeBadge>}
                        {inP2 && <ArcadeBadge variant="cyan">{activeMode === 'PVE' ? 'AI' : 'P2'}</ArcadeBadge>}
                      </div>
                    </div>
                    <div className="bank-item-sub">
                      <span>{bank.questions.length} 题{bank.language === 'en' ? ' · EN 朗读' : ''}</span>
                      <span className="bank-preview-link">预览题目 ›</span>
                    </div>
                  </div>
                })}
              </div>
            )}
          </div>

          <div className="bank-group-head bank-custom-head">
            <span>自定义题库（{custom.length} 套）</span>
            <div className="bank-custom-head-ops">
              {customGroupKeys.length >= 1 && (
                <button
                  type="button"
                  className="sidebar-collapse-all-btn"
                  onClick={toggleAllCustomGroups}
                >{allCustomCollapsed ? '全部展开' : '全部折叠'}</button>
              )}
              <button
                type="button"
                className="sidebar-add-cat-btn"
                onClick={() => {
                  setCreatingCategory((open) => !open)
                  setCategoryError(null)
                  setRenamingCategory(null)
                  setConfirmDeleteCategory(null)
                }}
              >+ 新建分类</button>
            </div>
          </div>

          {creatingCategory && (
            <div className="cat-create-box">
              <div className="bank-rename-row">
                <input
                  type="text"
                  value={newCategoryDraft}
                  maxLength={MAX_CATEGORY_NAME_LENGTH}
                  placeholder="输入一级分类名（≤24字）"
                  aria-label="新分类名称"
                  onChange={(e) => {
                    setNewCategoryDraft(e.currentTarget.value)
                    setCategoryError(null)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      void handleCreateCategory()
                    }
                    if (e.key === 'Escape') {
                      e.preventDefault()
                      e.stopPropagation()
                      setCreatingCategory(false)
                      setCategoryError(null)
                    }
                  }}
                />
                <button type="button" className="cat-save-btn" onClick={() => void handleCreateCategory()}>创建</button>
                <button type="button" className="bank-cancel-btn bank-cancel-btn--compact" onClick={() => { setCreatingCategory(false); setCategoryError(null) }}>取消</button>
              </div>
              <div className="cat-chip-row" role="group" aria-label="快捷学科分类建议">
                {CATEGORY_SUGGESTIONS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    className="cat-chip-btn"
                    onClick={() => {
                      setNewCategoryDraft(chip)
                      setCategoryError(null)
                    }}
                  >{chip}</button>
                ))}
              </div>
              {categoryError && <p className="cat-inline-error" role="alert">{categoryError}</p>}
            </div>
          )}

          <div className="bank-list">
            {categories.length === 0 && custom.length === 0 ? (
              <p className="bank-empty-hint">暂无自定义题库，可在右侧下载模板或直接拖入 .xlsx / .csv / .json 文件导入。</p>
            ) : (
              <>
                {categories.map((cat) => {
                  const banksInCat = custom.filter((b) => b.category === cat)
                  const collapsed = Boolean(collapsedCategories[cat])
                  const isRenamingCat = renamingCategory === cat
                  const isDeletingCat = confirmDeleteCategory === cat
                  return <div key={cat} className="cat-accordion-group" data-category={cat}>
                    {isRenamingCat ? (
                      <div className="cat-rename-wrap">
                        <div className="bank-rename-row">
                          <input
                            type="text"
                            value={renameCategoryDraft}
                            maxLength={MAX_CATEGORY_NAME_LENGTH}
                            aria-label={`重命名分类 ${cat}`}
                            onChange={(e) => {
                              setRenameCategoryDraft(e.currentTarget.value)
                              setRenameCategoryError(null)
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault()
                                void handleConfirmRenameCategory(cat)
                              }
                              if (e.key === 'Escape') {
                                e.preventDefault()
                                e.stopPropagation()
                                setRenamingCategory(null)
                                setRenameCategoryError(null)
                              }
                            }}
                          />
                          <button type="button" onClick={() => void handleConfirmRenameCategory(cat)}>保存</button>
                          <button type="button" className="bank-cancel-btn bank-cancel-btn--compact" onClick={() => { setRenamingCategory(null); setRenameCategoryError(null) }}>取消</button>
                        </div>
                        {renameCategoryError && <p className="cat-inline-error" role="alert">{renameCategoryError}</p>}
                      </div>
                    ) : (
                      <div className="cat-group-header">
                        <button
                          type="button"
                          className="cat-toggle-btn"
                          aria-expanded={!collapsed}
                          onClick={() => toggleCategoryCollapse(cat)}
                        >
                          <span className="cat-chevron" aria-hidden="true">{collapsed ? '▸' : '▾'}</span>
                          <strong className="cat-name">{cat}</strong>
                          <span className="cat-count">{banksInCat.length} 套</span>
                        </button>
                        <div className="cat-group-ops">
                          <button
                            type="button"
                            title="重命名分类"
                            aria-label={`重命名分类 ${cat}`}
                            onClick={() => {
                              setRenamingCategory(cat)
                              setRenameCategoryDraft(cat)
                              setRenameCategoryError(null)
                              setConfirmDeleteCategory(null)
                            }}
                          >
                            <ArcadeIcon name="edit" size={13} />
                          </button>
                          <button
                            type="button"
                            title="删除分类"
                            aria-label={`删除分类 ${cat}`}
                            onClick={() => {
                              setConfirmDeleteCategory(isDeletingCat ? null : cat)
                              setRenamingCategory(null)
                            }}
                          >
                            <ArcadeIcon name="trash" size={13} />
                          </button>
                        </div>
                      </div>
                    )}

                    {isDeletingCat && (
                      <div className="bank-delete-confirm cat-delete-confirm">
                        <span>确认删除分类「{cat}」？下属 {banksInCat.length} 套题库不会被删除，将自动移至{UNCATEGORIZED_LABEL}</span>
                        <div>
                          <button type="button" className="bank-cancel-btn bank-cancel-btn--compact" onClick={() => setConfirmDeleteCategory(null)}>取消</button>
                          <button type="button" className="danger-btn" onClick={() => void handleConfirmDeleteCategory(cat)}>确认删除分类</button>
                        </div>
                      </div>
                    )}

                    {!collapsed && (
                      <div className="cat-group-items">
                        {banksInCat.length === 0 ? (
                          <p className="cat-empty-slot">暂无题库，可在导入时归入或从题库预览页移动至此</p>
                        ) : (
                          banksInCat.map(renderCustomBankItem)
                        )}
                      </div>
                    )}
                  </div>
                })}

                {uncategorizedBanks.length > 0 && (
                  <div className="cat-accordion-group uncategorized-group" data-category={UNCATEGORIZED_LABEL}>
                    {renamingUncategorized ? (
                      <div className="cat-rename-wrap">
                        <div className="bank-rename-row">
                          <input
                            type="text"
                            value={renameUncatDraft}
                            maxLength={MAX_CATEGORY_NAME_LENGTH}
                            placeholder="输入目标分类名（如：历史）"
                            aria-label={`重命名分类 ${UNCATEGORIZED_LABEL}`}
                            onChange={(e) => {
                              setRenameUncatDraft(e.currentTarget.value)
                              setRenameUncatError(null)
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault()
                                void handleConfirmRenameUncategorized()
                              }
                              if (e.key === 'Escape') {
                                e.preventDefault()
                                e.stopPropagation()
                                setRenamingUncategorized(false)
                                setRenameUncatError(null)
                              }
                            }}
                          />
                          <button type="button" onClick={() => void handleConfirmRenameUncategorized()}>保存</button>
                          <button type="button" className="bank-cancel-btn bank-cancel-btn--compact" onClick={() => { setRenamingUncategorized(false); setRenameUncatError(null) }}>取消</button>
                        </div>
                        {renameUncatError && <p className="cat-inline-error" role="alert">{renameUncatError}</p>}
                      </div>
                    ) : (
                      <div className="cat-group-header">
                        <button
                          type="button"
                          className="cat-toggle-btn"
                          aria-expanded={!collapsedCategories[UNCATEGORIZED_LABEL]}
                          onClick={() => toggleCategoryCollapse(UNCATEGORIZED_LABEL)}
                        >
                          <span className="cat-chevron" aria-hidden="true">{collapsedCategories[UNCATEGORIZED_LABEL] ? '▸' : '▾'}</span>
                          <strong className="cat-name">{UNCATEGORIZED_LABEL}</strong>
                          <span className="cat-count">{uncategorizedBanks.length} 套</span>
                        </button>
                        <div className="cat-group-ops">
                          <button
                            type="button"
                            title="将未分类题库一键归入分类"
                            aria-label={`重命名分类 ${UNCATEGORIZED_LABEL}`}
                            onClick={() => {
                              setRenamingUncategorized(true)
                              setRenameUncatDraft('')
                              setRenameUncatError(null)
                              setRenamingCategory(null)
                              setConfirmDeleteCategory(null)
                            }}
                          >
                            <ArcadeIcon name="edit" size={13} />
                          </button>
                        </div>
                      </div>
                    )}
                    {!collapsedCategories[UNCATEGORIZED_LABEL] && (
                      <div className="cat-group-items">
                        {uncategorizedBanks.map(renderCustomBankItem)}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
          <p className="bank-sidebar-tip">提示：删除分类绝不会删除题库，下属题库将自动安全移至「未分类」；若删除正被备战厅选中的自定义库，将自动回退至默认内置库。</p>
        </aside>

        <section className="bank-workspace" aria-label={rightMode === 'import' ? '导入与校验工作区' : '题库题目预览'}>
          {statusMessage && (
            <div className="bank-status-toast" role="status">
              <span><ArcadeIcon name="check" size={15} /> {statusMessage}</span>
              <button type="button" onClick={() => setStatusMessage(null)} aria-label="关闭提示">
                <ArcadeIcon name="close" size={14} />
              </button>
            </div>
          )}
          {errorToast && (
            <div className="import-fatal-error" role="alert">
              <strong><ArcadeIcon name="close" size={15} /> {errorToast}</strong>
            </div>
          )}

          {rightMode === 'import' ? (
            <div className="bank-import-view">
              <div className="template-bar">
                <div>
                  <h3>1. 下载标准题库导入模板（支持中英表头）</h3>
                  <p>必填：题目 / 选项A–D / 答案（A–D、1–4 或正确选项原文）｜选填：朗读文本 / 音标 / 标签 / 难度 / 解析</p>
                </div>
                <div className="template-buttons">
                  <button
                    type="button"
                    className="template-btn template-xlsx"
                    disabled={downloading}
                    onClick={() => void safeDownload('quiz-clash-template.xlsx', async () => (await generateXlsxTemplateBytes()) as BlobPart, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')}
                  >
                    {downloading
                      ? <><ArcadeIcon name="loader" size={16} /> 正在生成 Excel...</>
                      : <><ArcadeIcon name="file-xlsx" size={16} /> 下载 Excel (.xlsx)</>}
                  </button>
                  <button
                    type="button"
                    className="template-btn template-csv"
                    disabled={downloading}
                    onClick={() => void safeDownload('quiz-clash-template.csv', () => generateCsvTemplateString(), 'text/csv;charset=utf-8')}
                  >
                    <ArcadeIcon name="file-csv" size={16} /> 下载 CSV (.csv)
                  </button>
                </div>
              </div>

              <div
                className={'upload-dropzone ' + (dragging ? 'dragging' : '')}
                role="button"
                tabIndex={0}
                aria-label="拖拽或点击选择本地题库文件"
                onClick={(e) => {
                  if (isNestedButtonTarget(e.target, e.currentTarget)) return
                  triggerFilePicker()
                }}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    triggerFilePicker()
                  }
                }}
                onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault()
                  setDragging(false)
                  const file = e.dataTransfer.files?.[0]
                  if (file) void handleFile(file)
                }}
              >
                <div className="dropzone-info">
                  <span className="dropzone-icon" aria-hidden="true">
                    <ArcadeIcon name={parsing ? 'loader' : 'upload'} size={22} />
                  </span>
                  <div>
                    <strong>{parsing ? '正在解析并校验题库...' : fileName ? `已载入：${fileName}` : '拖拽 .xlsx / .csv / .json 文件到此处，或点击选择'}</strong>
                    <p>自动去除 UTF-8 BOM、跳过空行并保真行号、清洗全角字母/标点、支持 1/2/3/4 与选项原文映射</p>
                  </div>
                </div>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={(e) => {
                    e.stopPropagation()
                    triggerFilePicker()
                  }}
                >
                  {fileName ? '重新选择文件' : '选择文件'}
                </button>
              </div>

              <div
                className={'skill-helper-card ' + (skillCardExpanded ? 'expanded' : 'collapsed')}
                data-collapsed={!skillCardExpanded ? 'true' : undefined}
              >
                <div className="skill-helper-head">
                  <div className="skill-helper-title">
                    <span className="skill-helper-badge" aria-hidden="true">
                      <ArcadeIcon name="sparkle" size={16} />
                    </span>
                    <h3>AI 制题助手 Skill（把笔记 / 课件一键转为合规题库）</h3>
                  </div>
                  <div className="skill-helper-head-right">
                    <a
                      className="skill-page-link"
                      href={SKILL_PAGE_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                    >查看下载说明页 ›</a>
                    <button
                      type="button"
                      className="skill-toggle-btn"
                      aria-expanded={skillCardExpanded}
                      onClick={() => setSkillCardExpanded((open) => !open)}
                    >{skillCardExpanded ? '收起 ▲' : '展开 ▼'}</button>
                  </div>
                </div>

                {skillCardExpanded && (
                  <div className="skill-helper-body">
                    <p className="skill-helper-desc">
                      复制下方提示词发给你的 <strong>WorkBuddy</strong> 或任意 AI Agent，即可自动读取安装指南完成配置；也可直接下载离线 <code>.zip</code> 包。
                    </p>
                    <div
                      ref={skillPromptRef}
                      className="skill-prompt-preview"
                      role="textbox"
                      aria-readonly="true"
                      aria-label="AI 制题助手安装提示词"
                      tabIndex={0}
                      title="点击选中全部提示词"
                      onClick={selectSkillPrompt}
                    >{SKILL_INSTALL_PROMPT}</div>
                    <div className="skill-helper-actions">
                      <button
                        type="button"
                        className={'primary-button skill-copy-btn ' + (skillPromptCopied ? 'copied' : '')}
                        onClick={() => void handleCopySkillPrompt()}
                      >
                        <ArcadeIcon name={skillPromptCopied ? 'check' : 'copy'} size={15} />
                        <span>{skillPromptCopied ? '已复制，去发给 Agent' : '一键复制安装提示词'}</span>
                      </button>
                      <a
                        className="secondary-button skill-zip-btn"
                        href={SKILL_ZIP_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        download="quiz-clash-bank-builder.zip"
                      >
                        <ArcadeIcon name="download" size={15} />
                        <span>下载 Skill (.zip)</span>
                      </a>
                    </div>
                  </div>
                )}
              </div>

              {report && !report.ok && (
                <div className="import-fatal-error import-fatal-error-row" role="alert">
                  <div>
                    <strong><ArcadeIcon name="close" size={15} /> 导入校验失败（{report.code}）</strong>
                    <p>{report.message}</p>
                  </div>
                  <button
                    type="button"
                    className="secondary-button import-cancel-btn bank-cancel-btn"
                    onClick={handleCancelImport}
                  >取消 / 清空</button>
                </div>
              )}

              {report && report.ok && (
                <div className="import-preview-block">
                  <div className="preview-summary-bar">
                    <h3>
                      2. 校验预览与异常行标红
                      {report.sheetName && <small>（工作表：{report.sheetName}）</small>}
                    </h3>
                    <div className="preview-badges">
                      <ArcadeBadge variant="emerald"><ArcadeIcon name="check" size={13} /> 有效 {report.valid.length} 题</ArcadeBadge>
                      <ArcadeBadge variant={report.invalidRows > 0 ? 'crimson' : 'slate'}><ArcadeIcon name="close" size={13} /> 异常 {report.invalidRows} 行</ArcadeBadge>
                      {report.cleanedRows > 0 && <ArcadeBadge variant="gold">自动清洗 {report.cleanedRows} 行</ArcadeBadge>}
                    </div>
                  </div>

                  {dupAnalysis?.hasAnyWarning && (
                    <div className="import-dup-banner" role="alert">
                      <div className="import-dup-head">
                        <ArcadeIcon name="warning" size={16} />
                        <strong>检测到疑似重复内容（不阻断导入，建议核对后再确认）</strong>
                      </div>
                      <ul className="import-dup-list">
                        {dupAnalysis.nameConflict && (
                          <li>
                            重名题库：已有同名题库「{dupAnalysis.nameConflict.bankName}」（{dupAnalysis.nameConflict.builtin ? '内置演示库' : (dupAnalysis.nameConflict.category ?? UNCATEGORIZED_LABEL)} · {dupAnalysis.nameConflict.questionCount} 题），不会覆盖旧库，建议改名区分。
                          </li>
                        )}
                        {dupAnalysis.highOverlaps.map((item) => (
                          <li key={item.bankId}>
                            内容高度重合：与已有题库「{item.bankName}」共有 {item.matchedCount}/{item.totalCount} 道相同题干（重合度 {item.percent}%）
                          </li>
                        ))}
                        {dupAnalysis.internalDuplicateCount > 0 && (
                          <li>
                            文件内部重复：本文件包含 {dupAnalysis.internalDuplicateCount} 道重复题干，已在下方预览行标出「重复」。
                          </li>
                        )}
                      </ul>
                    </div>
                  )}

                  {report.valid.length < 4 && (
                    <div className="import-min-warning" role="alert">
                      <ArcadeIcon name="warning" size={15} className="arcade-icon-inline" />有效题目不足 4 题（当前仅 {report.valid.length} 题），无法导入。请修正下方标红行后重新上传。
                    </div>
                  )}

                  <div className="preview-table-wrap">
                    <table className="preview-table">
                      <thead>
                        <tr>
                          <th>行号</th>
                          <th>状态</th>
                          <th>题目内容</th>
                          <th>答案</th>
                          <th>校验结果 / 错误原因</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(() => {
                          let validCursor = 0
                          return report.previewRows.slice(0, 120).map((row, idx) => {
                            const rowValidIndex = row.status === 'error' ? -1 : validCursor++
                            const isDup = rowValidIndex >= 0 && Boolean(
                              dupAnalysis?.matchedQuestionIndices.has(rowValidIndex) ||
                              dupAnalysis?.internalDuplicateIndices.has(rowValidIndex),
                            )
                            return (
                              <tr
                                key={`${row.source.line}-${idx}`}
                                data-status={row.status}
                                data-duplicate={isDup ? 'true' : undefined}
                              >
                                <td className="col-line">第 {row.source.line} 行</td>
                                <td className="col-status">
                                  <ArcadeBadge variant={row.status === 'error' ? 'crimson' : row.status === 'cleaned' ? 'gold' : 'emerald'}>
                                    <ArcadeIcon name={row.status === 'error' ? 'close' : 'check'} size={12} />
                                    {row.status === 'error' ? '错行' : row.status === 'cleaned' ? '清洗' : '有效'}
                                  </ArcadeBadge>
                                  {isDup && <ArcadeBadge variant="gold">重复</ArcadeBadge>}
                                </td>
                                <td className="col-stem">{row.stem}</td>
                                <td className="col-ans">{row.answerDisplay}</td>
                                <td className="col-note">{row.note}</td>
                              </tr>
                            )
                          })
                        })()}
                      </tbody>
                    </table>
                    {report.previewRows.length > 120 && (
                      <p className="preview-truncated">仅展示前 120 行预览（共 {report.previewRows.length} 行），导入将包含全部 {report.valid.length} 道有效题。</p>
                    )}
                  </div>

                  <div className="import-commit-bar">
                    <select
                      className="import-category-select"
                      aria-label="所属分类"
                      value={importCategory}
                      onChange={(e) => {
                        setImportCategory(e.currentTarget.value)
                        setImportCategoryError(null)
                      }}
                    >
                      <option value="">{UNCATEGORIZED_LABEL}</option>
                      {categories.map((cat) => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                      <option value={NEW_CATEGORY_SENTINEL}>+ 新建分类</option>
                    </select>
                    {importCategory === NEW_CATEGORY_SENTINEL && (
                      <input
                        type="text"
                        className="import-new-category-input"
                        value={importNewCategoryName}
                        maxLength={MAX_CATEGORY_NAME_LENGTH}
                        placeholder="新分类名称（如：英语）"
                        aria-label="导入新分类名称"
                        onChange={(e) => {
                          setImportNewCategoryName(e.currentTarget.value)
                          setImportCategoryError(null)
                        }}
                      />
                    )}
                    <input
                      type="text"
                      className="import-name-input"
                      value={importName}
                      placeholder="输入题库名称"
                      aria-label="自定义题库名称"
                      onChange={(e) => setImportName(e.currentTarget.value)}
                    />
                    <button
                      type="button"
                      className="secondary-button import-cancel-btn bank-cancel-btn"
                      onClick={handleCancelImport}
                    >取消</button>
                    <button
                      type="button"
                      className="primary-button import-confirm-btn"
                      disabled={!canSaveImport}
                      onClick={() => void handleCommitImport()}
                    >
                      <ArcadeIcon name="bolt" size={16} />
                      <span>
                        {report.invalidRows > 0
                          ? `跳过 ${report.invalidRows} 行错题并导入 ${report.valid.length} 题`
                          : `确认导入 ${report.valid.length} 题`}
                      </span>
                    </button>
                    {importCategoryError && (
                      <p className="import-category-error" role="alert">{importCategoryError}</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="bank-preview-view">
              <div className="preview-bank-header">
                <div className="preview-bank-title-wrap">
                  <h3>
                    {previewBank.name}
                    <ArcadeBadge variant={previewBank.builtin ? 'slate' : 'gold'}>
                      {previewBank.builtin ? '内置只读' : '自定义'}
                    </ArcadeBadge>
                    <ArcadeBadge variant="cyan">
                      {previewDisabledCount > 0
                        ? `${previewActiveCount} 启用 / 共 ${previewBank.questions.length} 题`
                        : `${previewBank.questions.length} 题`}
                    </ArcadeBadge>
                    {previewDisabledCount > 0 && (
                      <ArcadeBadge variant="slate">已屏蔽 {previewDisabledCount}</ArcadeBadge>
                    )}
                  </h3>
                  {previewBank.description && <p>{previewBank.description}</p>}
                  {!previewBank.builtin && (
                    <div className="preview-cat-row">
                      <label className="preview-cat-picker">
                        <span>分类：</span>
                        <select
                          aria-label="当前题库所属分类"
                          value={previewBank.category ?? ''}
                          onChange={(e) => void handleChangeBankCategory(previewBank.id, e.currentTarget.value)}
                        >
                          <option value="">{UNCATEGORIZED_LABEL}</option>
                          {categories.map((cat) => (
                            <option key={cat} value={cat}>{cat}</option>
                          ))}
                        </select>
                      </label>
                    </div>
                  )}
                </div>
                <div className="preview-bank-ops">
                  {!previewBank.builtin && (
                    <button
                      type="button"
                      className="primary-button add-question-btn"
                      onClick={() => {
                        if (addingQuestion) {
                          closeAddQuestionForm()
                        } else {
                          closeQuestionEditor()
                          setAddingQuestion(true)
                          setAddDraft(EMPTY_QUESTION_DRAFT)
                          setAddTouched(false)
                        }
                      }}
                    >
                      <ArcadeIcon name="bolt" size={14} />
                      <span>+ 新增题目</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={downloading}
                    onClick={() => void safeDownload(
                      `${previewBank.name}.csv`,
                      () => exportBankCsvString(previewBank),
                      'text/csv;charset=utf-8',
                      previewDisabledCount > 0
                        ? `已导出 ${previewActiveCount} 道启用题为 CSV（已跳过 ${previewDisabledCount} 道已屏蔽题）`
                        : undefined,
                    )}
                  ><ArcadeIcon name="file-csv" size={15} /> 导出 CSV</button>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={downloading}
                    onClick={() => void safeDownload(
                      `${previewBank.name}.json`,
                      () => exportBankJsonString(previewBank),
                      'application/json;charset=utf-8',
                      previewDisabledCount > 0
                        ? `已导出 ${previewActiveCount} 道启用题为 JSON（已跳过 ${previewDisabledCount} 道已屏蔽题）`
                        : undefined,
                    )}
                  ><ArcadeIcon name="download" size={15} /> 导出 JSON</button>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={downloading}
                    onClick={() => void safeDownload(
                      `${previewBank.name}.xlsx`,
                      async () => (await exportBankXlsxBytes(previewBank)) as BlobPart,
                      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                      previewDisabledCount > 0
                        ? `已导出 ${previewActiveCount} 道启用题为 XLSX（已跳过 ${previewDisabledCount} 道已屏蔽题）`
                        : undefined,
                    )}
                  >
                    {downloading
                      ? <><ArcadeIcon name="loader" size={15} /> 导出中...</>
                      : <><ArcadeIcon name="download" size={15} /> 导出 XLSX</>}
                  </button>
                </div>
              </div>

              <div className="preview-search-bar">
                <div className="preview-search-input-wrap">
                  <input
                    type="search"
                    placeholder="搜索题干、选项、解析、标签或 #题号..."
                    aria-label="搜索题目"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.currentTarget.value)
                      setCurrentPage(1)
                    }}
                  />
                  {searchQuery.length > 0 && (
                    <button
                      type="button"
                      className="preview-search-clear-btn"
                      aria-label="清空搜索"
                      onClick={() => {
                        setSearchQuery('')
                        setCurrentPage(1)
                      }}
                    >
                      <ArcadeIcon name="close" size={12} />
                    </button>
                  )}
                </div>
                {!previewBank.builtin && (
                  <div className="preview-filter-chips" role="group" aria-label="题目状态筛选">
                    <button
                      type="button"
                      className={'filter-chip-btn ' + (statusFilter === 'all' ? 'active' : '')}
                      aria-pressed={statusFilter === 'all'}
                      onClick={() => { setStatusFilter('all'); setCurrentPage(1) }}
                    >全部 ({previewBank.questions.length})</button>
                    <button
                      type="button"
                      className={'filter-chip-btn ' + (statusFilter === 'enabled' ? 'active' : '')}
                      aria-pressed={statusFilter === 'enabled'}
                      onClick={() => { setStatusFilter('enabled'); setCurrentPage(1) }}
                    >仅启用 ({previewActiveCount})</button>
                    <button
                      type="button"
                      className={'filter-chip-btn ' + (statusFilter === 'disabled' ? 'active' : '')}
                      aria-pressed={statusFilter === 'disabled'}
                      onClick={() => { setStatusFilter('disabled'); setCurrentPage(1) }}
                    >已屏蔽 ({previewDisabledCount})</button>
                  </div>
                )}
                <span className="preview-search-count">命中 {totalFiltered} 题 · 第 {safePage}/{totalPages} 页</span>
              </div>

              <div className="preview-question-list">
                {addingQuestion && !previewBank.builtin && (() => {
                  const addValidation = validateQuestionDraft({
                    stem: addDraft.stem,
                    options: addDraft.options,
                    answer: addDraft.answer,
                    difficulty: addDraft.difficulty,
                    explanation: addDraft.explanation,
                    tag: addDraft.tag,
                    speechText: addDraft.speechText,
                    phonetic: addDraft.phonetic,
                  })
                  const handleAddKeyDown = (e: { key: string; preventDefault: () => void; stopPropagation: () => void }) => {
                    if (e.key === 'Escape') {
                      e.preventDefault()
                      e.stopPropagation()
                      closeAddQuestionForm()
                    }
                  }
                  return <div className="preview-q-card preview-q-card-editing q-add-card" data-adding="true" onKeyDown={handleAddKeyDown}>
                    <div className="q-edit-head">
                      <span className="preview-q-num">#{previewBank.questions.length + 1}</span>
                      <strong>手动新增单题</strong>
                      <ArcadeBadge variant="emerald">追加到当前题库</ArcadeBadge>
                      <button
                        type="button"
                        className="q-edit-cancel-top bank-cancel-btn bank-cancel-btn--compact"
                        onClick={closeAddQuestionForm}
                      >取消</button>
                    </div>
                    <div className="q-edit-form">
                      <div className="q-edit-field">
                        <label htmlFor="q-add-stem">题干（必填）</label>
                        <input
                          id="q-add-stem"
                          type="text"
                          value={addDraft.stem}
                          aria-label="新增题干"
                          placeholder="输入题目题干（禁止以 = 开头）"
                          onChange={(e) => {
                            const val = e.currentTarget.value
                            setAddDraft((prev) => ({ ...prev, stem: val }))
                            setAddTouched(true)
                          }}
                        />
                      </div>

                      <div className="q-edit-options-grid">
                        {CHOICE_CAPS.map((cap, optIdx) => {
                          const isCorrect = addDraft.answer === optIdx
                          return <div key={cap} className={'q-edit-opt-row ' + (isCorrect ? 'is-answer' : '')}>
                            <label className="q-edit-radio-label">
                              <input
                                type="radio"
                                name="q-add-answer"
                                aria-label={`设为新增正确答案 ${cap}`}
                                checked={isCorrect}
                                onChange={() => {
                                  setAddDraft((prev) => ({ ...prev, answer: optIdx as Choice }))
                                  setAddTouched(true)
                                }}
                              />
                              <span className="q-edit-opt-cap">{cap}</span>
                            </label>
                            <input
                              type="text"
                              value={addDraft.options[optIdx]}
                              aria-label={`新增选项 ${cap}`}
                              placeholder={`选项 ${cap}`}
                              onChange={(e) => {
                                const val = e.currentTarget.value
                                setAddDraft((prev) => {
                                  const nextOpts: [string, string, string, string] = [
                                    prev.options[0],
                                    prev.options[1],
                                    prev.options[2],
                                    prev.options[3],
                                  ]
                                  nextOpts[optIdx] = val
                                  return { ...prev, options: nextOpts }
                                })
                                setAddTouched(true)
                              }}
                            />
                          </div>
                        })}
                      </div>

                      <div className="q-edit-optional-grid">
                        <div className="q-edit-field">
                          <label htmlFor="q-add-diff">难度</label>
                          <select
                            id="q-add-diff"
                            aria-label="新增难度"
                            value={addDraft.difficulty}
                            onChange={(e) => {
                              const val = e.currentTarget.value as Difficulty
                              setAddDraft((prev) => ({ ...prev, difficulty: val }))
                            }}
                          >
                            <option value="easy">简单</option>
                            <option value="normal">中等</option>
                            <option value="hard">困难</option>
                          </select>
                        </div>
                        <div className="q-edit-field">
                          <label htmlFor="q-add-tag">知识点标签（选填）</label>
                          <input
                            id="q-add-tag"
                            type="text"
                            value={addDraft.tag}
                            aria-label="新增标签"
                            placeholder="例如：核心动词"
                            onChange={(e) => {
                              const val = e.currentTarget.value
                              setAddDraft((prev) => ({ ...prev, tag: val }))
                            }}
                          />
                        </div>
                        <div className="q-edit-field">
                          <label htmlFor="q-add-speech">朗读文本（选填）</label>
                          <input
                            id="q-add-speech"
                            type="text"
                            value={addDraft.speechText}
                            aria-label="新增朗读文本"
                            placeholder="英文发音内容"
                            onChange={(e) => {
                              const val = e.currentTarget.value
                              setAddDraft((prev) => ({ ...prev, speechText: val }))
                            }}
                          />
                        </div>
                        <div className="q-edit-field">
                          <label htmlFor="q-add-phonetic">音标（选填）</label>
                          <input
                            id="q-add-phonetic"
                            type="text"
                            value={addDraft.phonetic}
                            aria-label="新增音标"
                            placeholder="例如：/əkˈseləreɪt/"
                            onChange={(e) => {
                              const val = e.currentTarget.value
                              setAddDraft((prev) => ({ ...prev, phonetic: val }))
                            }}
                          />
                        </div>
                        <div className="q-edit-field q-edit-field-wide">
                          <label htmlFor="q-add-exp">解析（选填）</label>
                          <input
                            id="q-add-exp"
                            type="text"
                            value={addDraft.explanation}
                            aria-label="新增解析"
                            placeholder="简要解析或记忆要点"
                            onChange={(e) => {
                              const val = e.currentTarget.value
                              setAddDraft((prev) => ({ ...prev, explanation: val }))
                            }}
                          />
                        </div>
                      </div>

                      {addTouched && !addValidation.ok && (
                        <div className="q-edit-errors" role="alert">
                          {addValidation.issues.map((issue, i) => (
                            <p key={`${issue.code}-${i}`}>
                              <ArcadeIcon name="warning" size={13} className="arcade-icon-inline" />
                              {issue.message}
                            </p>
                          ))}
                        </div>
                      )}

                      <div className="q-edit-footer">
                        <span className="q-edit-status-hint">
                          {!addValidation.ok
                            ? '请填写题干与 4 个互异选项'
                            : '校验通过，可直接保存入库'}
                        </span>
                        <div className="q-edit-actions">
                          <button
                            type="button"
                            className="secondary-button bank-cancel-btn"
                            disabled={savingNewQuestion}
                            onClick={closeAddQuestionForm}
                          >取消</button>
                          <button
                            type="button"
                            className="secondary-button q-add-continue-btn"
                            disabled={!addValidation.ok || savingNewQuestion}
                            onClick={() => void handleSubmitAddQuestion(true)}
                          >保存并继续新增</button>
                          <button
                            type="button"
                            className="primary-button q-add-submit-btn"
                            disabled={!addValidation.ok || savingNewQuestion}
                            onClick={() => void handleSubmitAddQuestion(false)}
                          >
                            <ArcadeIcon name="check" size={15} />
                            <span>{savingNewQuestion ? '保存中...' : '确认添加'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                })()}

                {pagedQuestions.length === 0 && !addingQuestion && (
                  <p className="bank-empty-hint">未匹配到符合条件的题目，请调整搜索关键词或状态筛选。</p>
                )}

                {pagedQuestions.map(({ q, number }) => {
                  const isEditing = !previewBank.builtin && editingQuestionId === q.id && editDraft !== null
                  const readText = speechText(q)

                  if (isEditing && editDraft) {
                    const validation = validateQuestionDraft({
                      id: q.id,
                      stem: editDraft.stem,
                      options: editDraft.options,
                      answer: editDraft.answer,
                      difficulty: editDraft.difficulty,
                      explanation: editDraft.explanation,
                      tag: editDraft.tag,
                      speechText: editDraft.speechText,
                      phonetic: editDraft.phonetic,
                    }, q.id)
                    const diffItems = validation.ok ? buildQuestionDiff(q, validation.question) : []
                    const hasChanges = validation.ok ? diffItems.length > 0 : isDraftDirty(q, editDraft)
                    const canRequestSave = validation.ok && diffItems.length > 0

                    const handleEditorKeyDown = (e: { key: string; preventDefault: () => void; stopPropagation: () => void }) => {
                      if (e.key === 'Escape') {
                        e.preventDefault()
                        e.stopPropagation()
                        handleEscapeFromEditor()
                      }
                    }

                    return <div key={q.id} className="preview-q-card preview-q-card-editing" data-editing="true">
                      <div className="q-edit-head">
                        <span className="preview-q-num">#{number}</span>
                        <strong>正在编辑单题</strong>
                        <ArcadeBadge variant="gold">自定义可编辑</ArcadeBadge>
                        {editStep === 'form' && (
                          <button
                            type="button"
                            className="q-edit-cancel-top bank-cancel-btn bank-cancel-btn--compact"
                            onClick={() => {
                              if (hasChanges) setEditStep('discard')
                              else closeQuestionEditor()
                            }}
                          >取消</button>
                        )}
                      </div>

                      {editStep === 'diff' && validation.ok ? (
                        <div className="q-diff-confirm" role="region" aria-label="修改内容二次确认">
                          <div className="q-diff-head">
                            <ArcadeIcon name="warning" size={16} />
                            <strong>确认保存第 #{number} 题的 {diffItems.length} 项修改？</strong>
                          </div>
                          <ul className="q-diff-list">
                            {diffItems.map((item) => (
                              <li key={item.key} className={'q-diff-item ' + (item.highlight === 'answer' ? 'q-diff-answer' : '')}>
                                <span className="q-diff-label">{item.label}</span>
                                <span className="q-diff-before">{item.before}</span>
                                <span className="q-diff-arrow" aria-hidden="true">→</span>
                                <span className="q-diff-after">{item.after}</span>
                              </li>
                            ))}
                          </ul>
                          <div className="q-diff-actions">
                            <button
                              type="button"
                              className="secondary-button bank-cancel-btn"
                              disabled={savingQuestion}
                              onClick={() => setEditStep('form')}
                            >返回继续改</button>
                            <button
                              type="button"
                              className="primary-button"
                              disabled={savingQuestion}
                              onClick={() => void handleConfirmSaveQuestion(q, number, validation.question)}
                            >
                              <ArcadeIcon name="check" size={15} />
                              <span>{savingQuestion ? '保存中...' : '确认保存修改'}</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="q-edit-form" onKeyDown={handleEditorKeyDown}>
                          <div className="q-edit-field">
                            <label htmlFor={`q-edit-stem-${q.id}`}>题干（必填）</label>
                            <input
                              id={`q-edit-stem-${q.id}`}
                              type="text"
                              value={editDraft.stem}
                              aria-label="编辑题干"
                              onChange={(e) => {
                                const val = e.currentTarget.value
                                setEditDraft((prev) => prev ? { ...prev, stem: val } : prev)
                                if (editStep === 'discard') setEditStep('form')
                              }}
                            />
                          </div>

                          <div className="q-edit-options-grid">
                            {CHOICE_CAPS.map((cap, optIdx) => {
                              const isCorrect = editDraft.answer === optIdx
                              return <div key={cap} className={'q-edit-opt-row ' + (isCorrect ? 'is-answer' : '')}>
                                <label className="q-edit-radio-label">
                                  <input
                                    type="radio"
                                    name={`q-edit-answer-${q.id}`}
                                    aria-label={`设为正确答案 ${cap}`}
                                    checked={isCorrect}
                                    onChange={() => {
                                      setEditDraft((prev) => prev ? { ...prev, answer: optIdx as Choice } : prev)
                                      if (editStep === 'discard') setEditStep('form')
                                    }}
                                  />
                                  <span className="q-edit-opt-cap">{cap}</span>
                                </label>
                                <input
                                  type="text"
                                  value={editDraft.options[optIdx]}
                                  aria-label={`编辑选项 ${cap}`}
                                  placeholder={`选项 ${cap}`}
                                  onChange={(e) => {
                                    const val = e.currentTarget.value
                                    setEditDraft((prev) => {
                                      if (!prev) return prev
                                      const nextOpts: [string, string, string, string] = [
                                        prev.options[0],
                                        prev.options[1],
                                        prev.options[2],
                                        prev.options[3],
                                      ]
                                      nextOpts[optIdx] = val
                                      return { ...prev, options: nextOpts }
                                    })
                                    if (editStep === 'discard') setEditStep('form')
                                  }}
                                />
                              </div>
                            })}
                          </div>

                          <div className="q-edit-optional-grid">
                            <div className="q-edit-field">
                              <label htmlFor={`q-edit-diff-${q.id}`}>难度</label>
                              <select
                                id={`q-edit-diff-${q.id}`}
                                aria-label="编辑难度"
                                value={editDraft.difficulty}
                                onChange={(e) => {
                                  const val = e.currentTarget.value as Difficulty
                                  setEditDraft((prev) => prev ? { ...prev, difficulty: val } : prev)
                                  if (editStep === 'discard') setEditStep('form')
                                }}
                              >
                                <option value="easy">简单</option>
                                <option value="normal">中等</option>
                                <option value="hard">困难</option>
                              </select>
                            </div>
                            <div className="q-edit-field">
                              <label htmlFor={`q-edit-tag-${q.id}`}>知识点标签（选填）</label>
                              <input
                                id={`q-edit-tag-${q.id}`}
                                type="text"
                                value={editDraft.tag}
                                aria-label="编辑标签"
                                placeholder="例如：核心动词"
                                onChange={(e) => {
                                  const val = e.currentTarget.value
                                  setEditDraft((prev) => prev ? { ...prev, tag: val } : prev)
                                  if (editStep === 'discard') setEditStep('form')
                                }}
                              />
                            </div>
                            <div className="q-edit-field">
                              <label htmlFor={`q-edit-speech-${q.id}`}>朗读文本（选填）</label>
                              <input
                                id={`q-edit-speech-${q.id}`}
                                type="text"
                                value={editDraft.speechText}
                                aria-label="编辑朗读文本"
                                placeholder="英文发音内容"
                                onChange={(e) => {
                                  const val = e.currentTarget.value
                                  setEditDraft((prev) => prev ? { ...prev, speechText: val } : prev)
                                  if (editStep === 'discard') setEditStep('form')
                                }}
                              />
                            </div>
                            <div className="q-edit-field">
                              <label htmlFor={`q-edit-phonetic-${q.id}`}>音标（选填）</label>
                              <input
                                id={`q-edit-phonetic-${q.id}`}
                                type="text"
                                value={editDraft.phonetic}
                                aria-label="编辑音标"
                                placeholder="例如：/əkˈseləreɪt/"
                                onChange={(e) => {
                                  const val = e.currentTarget.value
                                  setEditDraft((prev) => prev ? { ...prev, phonetic: val } : prev)
                                  if (editStep === 'discard') setEditStep('form')
                                }}
                              />
                            </div>
                            <div className="q-edit-field q-edit-field-wide">
                              <label htmlFor={`q-edit-exp-${q.id}`}>解析（选填）</label>
                              <input
                                id={`q-edit-exp-${q.id}`}
                                type="text"
                                value={editDraft.explanation}
                                aria-label="编辑解析"
                                placeholder="简要解析或记忆要点"
                                onChange={(e) => {
                                  const val = e.currentTarget.value
                                  setEditDraft((prev) => prev ? { ...prev, explanation: val } : prev)
                                  if (editStep === 'discard') setEditStep('form')
                                }}
                              />
                            </div>
                          </div>

                          {!validation.ok && (
                            <div className="q-edit-errors" role="alert">
                              {validation.issues.map((issue, i) => (
                                <p key={`${issue.code}-${i}`}>
                                  <ArcadeIcon name="warning" size={13} className="arcade-icon-inline" />
                                  {issue.message}
                                </p>
                              ))}
                            </div>
                          )}

                          {editStep === 'discard' && (
                            <div className="q-discard-confirm" role="alert">
                              <span>当前有未保存的修改，确定放弃编辑吗？</span>
                              <div className="q-discard-actions">
                                <button type="button" className="bank-cancel-btn bank-cancel-btn--compact" onClick={() => setEditStep('form')}>继续编辑</button>
                                <button type="button" className="danger-btn" onClick={closeQuestionEditor}>放弃修改</button>
                              </div>
                            </div>
                          )}

                          <div className="q-edit-footer">
                            <span className="q-edit-status-hint">
                              {!validation.ok
                                ? '请修正上方标红错误后保存'
                                : !hasChanges
                                  ? '暂无变更'
                                  : `检测到 ${diffItems.length} 项改动，点击保存后进入核对`}
                            </span>
                            <div className="q-edit-actions">
                              <button
                                type="button"
                                className="secondary-button bank-cancel-btn"
                                onClick={() => {
                                  if (hasChanges) setEditStep('discard')
                                  else closeQuestionEditor()
                                }}
                              >取消</button>
                              <button
                                type="button"
                                className="primary-button"
                                disabled={!canRequestSave}
                                onClick={() => setEditStep('diff')}
                              >
                                <ArcadeIcon name="check" size={15} />
                                <span>保存修改</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  }

                  const isDisabled = q.disabled === true
                  const disableBlocked = !isDisabled && previewActiveCount <= 4

                  return <div
                    key={q.id}
                    className={'preview-q-card ' + (isDisabled ? 'preview-q-card-disabled' : '')}
                    data-disabled={isDisabled ? 'true' : undefined}
                  >
                    <div className="preview-q-head">
                      <span className="preview-q-num">#{number}</span>
                      <strong>{q.stem}</strong>
                      {q.phonetic && <span className="wrong-phonetic">{q.phonetic}</span>}
                      {isDisabled && <ArcadeBadge variant="slate">已屏蔽</ArcadeBadge>}
                      <div className="preview-q-tags">
                        {readText && (
                          <button type="button" className="en-button" disabled={!voice} onClick={() => onSpeak(readText)}>
                            <ArcadeIcon name="volume-on" size={14} /> EN
                          </button>
                        )}
                        {q.difficulty && <ArcadeBadge variant="slate">{DIFFICULTY_LABELS[q.difficulty]}</ArcadeBadge>}
                        {q.tag && <ArcadeBadge variant="slate">{q.tag}</ArcadeBadge>}
                        {!previewBank.builtin && (
                          <>
                            <button
                              type="button"
                              className="q-card-edit-btn"
                              aria-label={`编辑第 ${number} 题`}
                              onClick={() => openQuestionEditor(q)}
                            >
                              <ArcadeIcon name="edit" size={13} /> 编辑
                            </button>
                            <button
                              type="button"
                              className={'q-card-toggle-btn ' + (isDisabled ? 'is-restore' : 'is-disable')}
                              aria-label={isDisabled ? `恢复启用第 ${number} 题` : `屏蔽第 ${number} 题`}
                              disabled={disableBlocked}
                              title={disableBlocked ? '至少保留 4 道启用题' : (isDisabled ? '恢复启用该题' : '屏蔽该题（对战与默认导出跳过）')}
                              onClick={() => void handleToggleDisabled(q, number)}
                            >
                              <ArcadeIcon name={isDisabled ? 'check' : 'close'} size={13} />
                              <span>{isDisabled ? '恢复启用' : '屏蔽'}</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="preview-q-options">
                      {q.options.map((opt, optIdx) => (
                        <span key={optIdx} className={optIdx === q.answer ? 'correct-opt' : ''}>
                          <b>{CHOICE_CAPS[optIdx]}</b> {opt}
                        </span>
                      ))}
                    </div>
                    {q.explanation && <p className="preview-q-exp"><ArcadeIcon name="bulb" size={14} className="arcade-icon-inline" />{q.explanation}</p>}
                  </div>
                })}
              </div>

              {totalFiltered > pageSize && (
                <div className="preview-pagination-bar" role="navigation" aria-label="题目分页导航">
                  <div className="pagination-size-group" role="group" aria-label="每页题数">
                    {([20, 50] as const).map((size) => (
                      <button
                        key={size}
                        type="button"
                        className={'pagination-size-btn ' + (pageSize === size ? 'active' : '')}
                        aria-pressed={pageSize === size}
                        onClick={() => {
                          setPageSize(size)
                          setCurrentPage(1)
                        }}
                      >{size} 题/页</button>
                    ))}
                  </div>
                  <div className="pagination-nav-group">
                    <button
                      type="button"
                      className="secondary-button pagination-prev-btn"
                      disabled={safePage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    >上一页</button>
                    <span className="pagination-indicator">第 {safePage} / {totalPages} 页</span>
                    <button
                      type="button"
                      className="secondary-button pagination-next-btn"
                      disabled={safePage >= totalPages}
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    >下一页</button>
                  </div>
                  <div className="pagination-jump-group">
                    <input
                      type="number"
                      min={1}
                      max={totalPages}
                      className="pagination-jump-input"
                      aria-label="跳转页码"
                      placeholder={`1-${totalPages}`}
                      value={pageJumpDraft}
                      onChange={(e) => setPageJumpDraft(e.currentTarget.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          const target = Number.parseInt(pageJumpDraft, 10)
                          if (Number.isFinite(target) && target >= 1) {
                            setCurrentPage(Math.min(totalPages, Math.max(1, target)))
                            setPageJumpDraft('')
                          }
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="secondary-button pagination-jump-btn"
                      onClick={() => {
                        const target = Number.parseInt(pageJumpDraft, 10)
                        if (Number.isFinite(target) && target >= 1) {
                          setCurrentPage(Math.min(totalPages, Math.max(1, target)))
                          setPageJumpDraft('')
                        }
                      }}
                    >跳转</button>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  </div>
}
