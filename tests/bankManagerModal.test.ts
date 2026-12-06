import type { ReactElement, ReactNode } from 'react'
import { createElement, isValidElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { BankSnapshot, BattleMode, Question, Side } from '../src/engine/battleTypes'
import { exportBankJsonString, exportFullBackupJsonString } from '../src/storage/bankParser'
import type { QuestionDraftInput, QuizClashFullBackup } from '../src/storage/bankParser'
import { defaultPreferences } from '../src/storage/bankStore'
import type { BankStoreView } from '../src/storage/bankStore'

// Deterministic lightweight hook harness so we can mount and interact with the real
// BankManagerModal component tree inside Vitest's node environment without external DOM deps.
const hookState: {
  slots: unknown[]
  cursor: number
  pendingEffects: Array<() => void>
  cleanups: Array<() => void>
} = {
  slots: [],
  cursor: 0,
  pendingEffects: [],
  cleanups: [],
}

function depsChanged(prev: readonly unknown[] | undefined, next: readonly unknown[] | undefined): boolean {
  if (!prev || !next || prev.length !== next.length) return true
  return next.some((v, i) => !Object.is(v, prev[i]))
}

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  return {
    ...actual,
    useState: <T,>(initial: T | (() => T)) => {
      const idx = hookState.cursor++
      if (!(idx in hookState.slots)) {
        hookState.slots[idx] = typeof initial === 'function' ? (initial as () => T)() : initial
      }
      const setState = (next: T | ((prev: T) => T)) => {
        const prev = hookState.slots[idx] as T
        hookState.slots[idx] = typeof next === 'function' ? (next as (p: T) => T)(prev) : next
      }
      return [hookState.slots[idx] as T, setState] as const
    },
    useRef: <T,>(initial: T) => {
      const idx = hookState.cursor++
      if (!(idx in hookState.slots)) {
        hookState.slots[idx] = { current: initial }
      }
      return hookState.slots[idx] as { current: T }
    },
    useEffect: (effect: () => void | (() => void), deps?: readonly unknown[]) => {
      const idx = hookState.cursor++
      const prev = hookState.slots[idx] as { deps?: readonly unknown[]; cleanup?: () => void } | undefined
      if (!prev || depsChanged(prev.deps, deps)) {
        hookState.pendingEffects.push(() => {
          prev?.cleanup?.()
          const cleanup = effect()
          hookState.slots[idx] = { deps, cleanup: typeof cleanup === 'function' ? cleanup : undefined }
          if (typeof cleanup === 'function') hookState.cleanups.push(cleanup)
        })
      }
    },
  }
})

import { BankManagerModal } from '../src/components/BankManagerModal'
import { LobbyPage } from '../src/pages/LobbyPage'

interface TreeNode {
  element: ReactElement<Record<string, unknown>>
  parent: TreeNode | null
  children: TreeNode[]
  tagName: string
  className: string
  closest: (selector: string) => TreeNode | null
}

function makeStoreView(overrides?: {
  custom?: readonly BankSnapshot[]
  categories?: readonly string[]
}): BankStoreView {
  return {
    tier: 'indexeddb',
    persisted: true,
    notices: [],
    snapshot: {
      schemaVersion: 1,
      revision: 0,
      changeId: 'init',
      custom: overrides?.custom ?? [],
      categories: overrides?.categories ?? [],
      preferences: defaultPreferences(),
    },
  }
}

function buildTree(node: ReactNode, parent: TreeNode | null = null): TreeNode[] {
  if (node === null || node === undefined || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') {
    return []
  }
  if (Array.isArray(node)) {
    return node.flatMap((child) => buildTree(child, parent))
  }
  if (!isValidElement(node)) {
    return []
  }
  const el = node as ReactElement<Record<string, unknown>>
  const props = (el.props ?? {}) as Record<string, unknown>
  if (typeof el.type === 'symbol') {
    return buildTree(props.children as ReactNode, parent)
  }
  const tagName = typeof el.type === 'string' ? el.type : el.type.name || 'Component'
  const className = typeof props.className === 'string' ? props.className : ''
  const treeNode: TreeNode = {
    element: el,
    parent,
    children: [],
    tagName,
    className,
    closest(selector: string): TreeNode | null {
      let curr: TreeNode | null = treeNode
      while (curr) {
        if (selector.startsWith('.')) {
          const cls = selector.slice(1)
          if (curr.className.split(/\s+/).includes(cls)) return curr
        } else if (curr.tagName.toLowerCase() === selector.toLowerCase()) {
          return curr
        }
        curr = curr.parent
      }
      return null
    },
  }
  treeNode.children = buildTree(props.children as ReactNode, treeNode)
  return [treeNode]
}

function findAll(root: TreeNode, predicate: (n: TreeNode) => boolean): TreeNode[] {
  const out: TreeNode[] = []
  const walk = (n: TreeNode) => {
    if (predicate(n)) out.push(n)
    for (const child of n.children) walk(child)
  }
  walk(root)
  return out
}

function findOne(root: TreeNode, predicate: (n: TreeNode) => boolean, label: string): TreeNode {
  const matches = findAll(root, predicate)
  expect(matches, `Expected to find exactly 1 node for ${label}`).toHaveLength(1)
  return matches[0]!
}

function extractText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(extractText).join('')
  if (isValidElement(node)) {
    const props = node.props as Record<string, unknown>
    return extractText(props.children as ReactNode)
  }
  return ''
}

function dispatchClick(target: TreeNode) {
  let stopped = false
  let curr: TreeNode | null = target
  while (curr && !stopped) {
    const handler = curr.element.props.onClick as ((event: unknown) => void) | undefined
    if (handler) {
      handler({
        target,
        currentTarget: curr,
        stopPropagation: () => {
          stopped = true
        },
        preventDefault: () => {},
      })
    }
    curr = curr.parent
  }
}

function dispatchKeyDown(target: TreeNode, key: string) {
  let stopped = false
  let prevented = false
  let curr: TreeNode | null = target
  while (curr && !stopped) {
    const handler = curr.element.props.onKeyDown as ((event: unknown) => void) | undefined
    if (handler) {
      handler({
        key,
        target,
        currentTarget: curr,
        stopPropagation: () => {
          stopped = true
        },
        preventDefault: () => {
          prevented = true
        },
      })
    }
    curr = curr.parent
  }
  return { prevented }
}

function dispatchChange(target: TreeNode, value: string) {
  const handler = target.element.props.onChange as ((event: { currentTarget: { value: string }; target: { value: string }; stopPropagation: () => void }) => void) | undefined
  expect(handler, `Expected onChange handler on <${target.tagName}>`).toBeDefined()
  handler!({ currentTarget: { value }, target: { value }, stopPropagation: () => {} })
}

function mountModal(
  activeMode: BattleMode = 'PVP',
  storeOverrides?: { custom?: readonly BankSnapshot[]; categories?: readonly string[] },
) {
  hookState.slots = []
  hookState.cursor = 0
  hookState.pendingEffects = []
  hookState.cleanups = []

  const fileInputClick = vi.fn()
  const mockInput = { click: fileInputClick, value: '' }
  const backupFileInputClick = vi.fn()
  const mockBackupInput = { click: backupFileInputClick, value: '' }

  const props = {
    storeView: makeStoreView(storeOverrides),
    activeMode,
    voice: false,
    onSpeak: vi.fn(),
    onCancelSpeech: vi.fn(),
    onImportBank: vi.fn<(bank: BankSnapshot, useSides: readonly Side[]) => Promise<boolean>>(async () => true),
    onRenameBank: vi.fn(async () => true),
    onDeleteBank: vi.fn(async () => true),
    onUpdateQuestion: vi.fn<(bankId: string, questionId: string, nextQuestion: Question) => Promise<boolean>>(async () => true),
    onAddQuestion: vi.fn<(bankId: string, nextQuestion: QuestionDraftInput) => Promise<{ ok: boolean; question?: Question; error?: string }>>(
      async (bankId, q) => ({
        ok: true,
        question: {
          id: `${bankId}-added`,
          stem: q.stem,
          options: [q.options[0] ?? '', q.options[1] ?? '', q.options[2] ?? '', q.options[3] ?? ''],
          answer: q.answer as 0 | 1 | 2 | 3,
        },
      }),
    ),
    onToggleQuestionDisabled: vi.fn<(bankId: string, questionId: string, disabled: boolean) => Promise<{ ok: boolean; error?: string }>>(async () => ({ ok: true })),
    onCreateCategory: vi.fn<(name: string) => Promise<{ ok: boolean; name?: string; error?: string }>>(async (name) => ({ ok: true, name })),
    onRenameCategory: vi.fn<(oldName: string, newName: string) => Promise<{ ok: boolean; error?: string }>>(async () => ({ ok: true })),
    onRenameUncategorized: vi.fn<(newName: string) => Promise<{ ok: boolean; targetCategory?: string; movedCount?: number; merged?: boolean; error?: string }>>(
      async (newName) => ({ ok: true, targetCategory: newName, movedCount: 1, merged: false }),
    ),
    onDeleteCategory: vi.fn<(name: string) => Promise<boolean>>(async () => true),
    onSetBankCategory: vi.fn<(bankId: string, category: string | undefined) => Promise<boolean>>(async () => true),
    onRestoreBackup: vi.fn<(backupData: Readonly<Pick<QuizClashFullBackup, 'categories' | 'custom'>>, mode: 'merge' | 'replace') => Promise<{ ok: boolean; importedBanks: number; renamedBanks: number; totalCategories: number; error?: string }>>(
      async (data) => ({ ok: true, importedBanks: data.custom.length, renamedBanks: 0, totalCategories: data.categories.length }),
    ),
    onClose: vi.fn(),
  }

  const render = (): TreeNode => {
    hookState.cursor = 0
    const rootEl = BankManagerModal(props)
    const roots = buildTree(rootEl)
    expect(roots).toHaveLength(1)
    const root = roots[0]!

    // Attach refs to both mounted top-level <input type="file"> controls
    const bankInputNode = findAll(root, (n) => n.tagName === 'input' && n.element.props.type === 'file' && n.element.props['aria-label'] === '选择本地题库文件')[0]
    if (bankInputNode) {
      const refObj = bankInputNode.element.props.ref as { current: unknown } | undefined
      if (refObj && typeof refObj === 'object') {
        refObj.current = mockInput
      }
    }
    const backupInputNode = findAll(root, (n) => n.tagName === 'input' && n.element.props.type === 'file' && n.element.props['aria-label'] === '选择全量备份文件')[0]
    if (backupInputNode) {
      const refObj = backupInputNode.element.props.ref as { current: unknown } | undefined
      if (refObj && typeof refObj === 'object') {
        refObj.current = mockBackupInput
      }
    }

    const effects = hookState.pendingEffects.splice(0)
    for (const runEffect of effects) runEffect()

    return root
  }

  return { render, fileInputClick, mockInput, backupFileInputClick, mockBackupInput, props }
}

describe('BankManagerModal file picker trigger interactions (Issue #15)', () => {
  beforeEach(() => {
    hookState.slots = []
    hookState.cursor = 0
    hookState.pendingEffects = []
    hookState.cleanups = []
    vi.stubGlobal('window', {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })
  })

  afterEach(() => {
    for (const cleanup of hookState.cleanups.splice(0)) cleanup()
    vi.unstubAllGlobals()
  })

  test('default import view: clicking "+ 导入新题库" triggers input[type="file"].click() exactly once synchronously', () => {
    const { render, fileInputClick } = mountModal()
    const root = render()

    // File input is mounted at top level outside .upload-dropzone
    const fileInput = findOne(root, (n) => n.tagName === 'input' && n.element.props.type === 'file' && n.element.props['aria-label'] === '选择本地题库文件', 'file input')
    expect(fileInput.closest('.upload-dropzone')).toBeNull()
    expect(fileInput.element.props.accept).toBe('.xlsx,.csv,.json')

    const importBtn = findOne(
      root,
      (n) => n.tagName === 'button' && n.className.split(/\s+/).includes('sidebar-mode-btn'),
      '+ 导入新题库 button',
    )
    expect(extractText(importBtn.element)).toContain('+ 导入新题库')

    dispatchClick(importBtn)
    expect(fileInputClick).toHaveBeenCalledTimes(1)
  })

  test('preview view: file input stays mounted and clicking "+ 导入新题库" switches back to import view and triggers click() exactly once', () => {
    const { render, fileInputClick } = mountModal()
    let root = render()

    // Switch to preview mode by clicking the first builtin bank item
    const firstBankItem = findAll(root, (n) => n.className.split(/\s+/).includes('bank-list-item'))[0]
    expect(firstBankItem).toBeDefined()
    dispatchClick(firstBankItem!)

    root = render()
    // Confirm we are now in preview mode (.bank-preview-view rendered, .upload-dropzone unmounted)
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('bank-preview-view'))).toHaveLength(1)
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('upload-dropzone'))).toHaveLength(0)

    // File input MUST remain mounted in DOM even while in preview mode
    findOne(root, (n) => n.tagName === 'input' && n.element.props.type === 'file' && n.element.props['aria-label'] === '选择本地题库文件', 'top-level file input in preview mode')

    // Click "+ 导入新题库" from preview mode
    const importBtn = findOne(
      root,
      (n) => n.tagName === 'button' && n.className.split(/\s+/).includes('sidebar-mode-btn'),
      '+ 导入新题库 button in preview mode',
    )
    dispatchClick(importBtn)

    // Synchronous single invocation during the same user click gesture stack
    expect(fileInputClick).toHaveBeenCalledTimes(1)

    // Re-render confirms rightMode switched back to import view
    root = render()
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('bank-import-view'))).toHaveLength(1)
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('upload-dropzone'))).toHaveLength(1)
  })

  test('clicking .upload-dropzone, its inner copy, and its nested "选择文件" button each trigger click() exactly once (zero double-trigger)', () => {
    const { render, fileInputClick } = mountModal()
    const root = render()

    const dropzone = findOne(root, (n) => n.className.split(/\s+/).includes('upload-dropzone'), '.upload-dropzone')
    expect(dropzone.element.props.role).toBe('button')
    expect(dropzone.element.props.tabIndex).toBe(0)

    const dropzoneStrong = findOne(dropzone, (n) => n.tagName === 'strong', '.upload-dropzone <strong> copy')
    const selectFileBtn = findOne(dropzone, (n) => n.tagName === 'button', 'nested 选择文件 button')
    expect(extractText(selectFileBtn.element)).toContain('选择文件')

    // 1. Clicking dropzone container directly -> exact 1 trigger
    dispatchClick(dropzone)
    expect(fileInputClick).toHaveBeenCalledTimes(1)

    // 2. Clicking text inside .dropzone-info (bubbles up to .upload-dropzone) -> exact +1 trigger
    dispatchClick(dropzoneStrong)
    expect(fileInputClick).toHaveBeenCalledTimes(2)

    // 3. Clicking nested "选择文件" button (must stopPropagation & avoid dropzone double-fire) -> exact +1 trigger
    dispatchClick(selectFileBtn)
    expect(fileInputClick).toHaveBeenCalledTimes(3)

    // 4. Keyboard Enter & Space on .upload-dropzone -> exact +1 trigger each with preventDefault
    const enterRes = dispatchKeyDown(dropzone, 'Enter')
    expect(enterRes.prevented).toBe(true)
    expect(fileInputClick).toHaveBeenCalledTimes(4)

    const spaceRes = dispatchKeyDown(dropzone, ' ')
    expect(spaceRes.prevented).toBe(true)
    expect(fileInputClick).toHaveBeenCalledTimes(5)

    // 5. Keyboard Enter/Space originating from nested button must NOT trigger dropzone onKeyDown
    const nestedEnter = dispatchKeyDown(selectFileBtn, 'Enter')
    expect(nestedEnter.prevented).toBe(false)
    expect(fileInputClick).toHaveBeenCalledTimes(5)
  })

  test('file input onChange resets event.target.value to empty string so re-selecting the same filename works', () => {
    const { render } = mountModal()
    const root = render()
    const fileInput = findOne(root, (n) => n.tagName === 'input' && n.element.props.type === 'file' && n.element.props['aria-label'] === '选择本地题库文件', 'file input')
    const onChange = fileInput.element.props.onChange as (event: {
      target: { files: File[]; value: string }
    }) => void

    const target = { files: [] as File[], value: 'C:\\fakepath\\same-bank.csv' }
    onChange({ target })
    expect(target.value).toBe('')
  })

  test.each(['PVP', 'PVE'] as const)(
    'import commit bar (%s mode) omits P1/P2/AI binding checkboxes and commits bank with empty side list []',
    async (mode) => {
      const { render, props } = mountModal(mode)
      let root = render()

      const csvText = [
        '题目,选项A,选项B,选项C,选项D,答案',
        '1+1=?,1,2,3,4,B',
        '2+2=?,3,4,5,6,B',
        '3+3=?,5,6,7,8,B',
        '4+4=?,7,8,9,10,B',
      ].join('\r\n')
      const file = new File([csvText], '纯入库测试题库.csv', { type: 'text/csv' })

      const fileInput = findOne(root, (n) => n.tagName === 'input' && n.element.props.type === 'file' && n.element.props['aria-label'] === '选择本地题库文件', 'file input')
      const onChange = fileInput.element.props.onChange as (event: {
        target: { files: File[]; value: string }
      }) => void

      onChange({ target: { files: [file], value: 'C:\\fakepath\\纯入库测试题库.csv' } })
      await vi.waitFor(() => {
        root = render()
        expect(findAll(root, (n) => n.className.split(/\s+/).includes('import-commit-bar'))).toHaveLength(1)
      })

      const commitBar = findOne(root, (n) => n.className.split(/\s+/).includes('import-commit-bar'), '.import-commit-bar')
      const commitBarText = extractText(commitBar.element)
      expect(commitBarText).not.toContain('设为 P1 题库')
      expect(commitBarText).not.toContain('设为 P2 题库')
      expect(commitBarText).not.toContain('设为 AI 题库')
      expect(findAll(commitBar, (n) => n.tagName === 'input' && n.element.props.type === 'checkbox')).toHaveLength(0)
      expect(findAll(commitBar, (n) => n.className.split(/\s+/).includes('import-check'))).toHaveLength(0)

      const commitBtn = findOne(commitBar, (n) => n.tagName === 'button' && n.className.split(/\s+/).includes('import-confirm-btn'), 'confirm import button')
      expect(commitBtn.element.props.disabled).toBe(false)
      dispatchClick(commitBtn)

      await vi.waitFor(() => {
        expect(props.onImportBank).toHaveBeenCalledTimes(1)
      })
      const [committedBank, useSides] = props.onImportBank.mock.calls[0]!
      expect(committedBank.name).toBe('纯入库测试题库')
      expect(committedBank.questions).toHaveLength(4)
      expect(useSides).toEqual([])

      root = render()
      const statusToast = findOne(root, (n) => n.className.split(/\s+/).includes('bank-status-toast'), 'status toast')
      expect(extractText(statusToast.element)).toContain('已成功导入「纯入库测试题库」（共 4 题），可在备战大厅为 P1 / P2 选用')
    },
  )
})

function makeCustomBank(id = 'custom-edit-1', name = '自建英语词库', category?: string): BankSnapshot {
  return {
    id,
    name,
    builtin: false,
    language: 'en',
    ...(category ? { category } : {}),
    questions: [
      {
        id: `${id}-q0`,
        stem: 'accelerate',
        options: ['加速', '减速', '停止', '倒退'],
        answer: 0,
        difficulty: 'normal',
        speechText: 'accelerate',
        phonetic: '/əkˈseləreɪt/',
        tag: '核心动词',
        explanation: '原解析',
      },
      {
        id: `${id}-q1`,
        stem: 'abandon',
        options: ['坚持', '放弃', '发现', '鼓励'],
        answer: 1,
        difficulty: 'easy',
      },
      {
        id: `${id}-q2`,
        stem: 'ambitious',
        options: ['懒惰的', '谦虚的', '有雄心的', '胆小的'],
        answer: 2,
        difficulty: 'hard',
      },
      {
        id: `${id}-q3`,
        stem: 'benefit',
        options: ['损害', '阻止', '忽视', '益处'],
        answer: 3,
        difficulty: 'easy',
      },
    ],
  }
}

describe('BankManagerModal v1.6.0: inline question editing with highlighted Diff, CSV export, and level-1 categories (Issue #17)', () => {
  let windowKeyHandlers: Array<(event: { key: string; defaultPrevented: boolean; preventDefault: () => void }) => void> = []

  beforeEach(() => {
    hookState.slots = []
    hookState.cursor = 0
    hookState.pendingEffects = []
    hookState.cleanups = []
    windowKeyHandlers = []
    vi.stubGlobal('window', {
      addEventListener: vi.fn((type: string, fn: (e: { key: string; defaultPrevented: boolean; preventDefault: () => void }) => void) => {
        if (type === 'keydown') windowKeyHandlers.push(fn)
      }),
      removeEventListener: vi.fn((type: string, fn: (e: { key: string; defaultPrevented: boolean; preventDefault: () => void }) => void) => {
        if (type === 'keydown') windowKeyHandlers = windowKeyHandlers.filter((h) => h !== fn)
      }),
    })
  })

  afterEach(() => {
    for (const cleanup of hookState.cleanups.splice(0)) cleanup()
    vi.unstubAllGlobals()
  })

  test('inline editor enforces validation (empty/duplicate/formula/unchanged), requires highlighted Diff confirmation, and blocks Esc from closing modal', async () => {
    const customBank = makeCustomBank('custom-edit-1', '测试编辑库', '英语')
    const { render, props } = mountModal('PVP', { custom: [customBank], categories: ['英语'] })
    let root = render()

    // 1. Built-in accordion starts collapsed when custom banks exist; expand it and confirm read-only (0 edit buttons)
    const builtinToggle = findOne(root, (n) => n.className.split(/\s+/).includes('builtin-toggle-btn'), 'builtin toggle btn')
    expect(builtinToggle.element.props['aria-expanded']).toBe(false)
    dispatchClick(builtinToggle)
    root = render()
    const firstBuiltin = findAll(root, (n) => n.className.split(/\s+/).includes('bank-list-item') && !n.className.includes('custom-item'))[0]!
    dispatchClick(firstBuiltin)
    root = render()
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('q-card-edit-btn'))).toHaveLength(0)

    // 2. Switch to custom bank preview -> edit buttons appear
    const customItemTop = findOne(
      root,
      (n) => n.className.split(/\s+/).includes('bank-item-top') && extractText(n.element).includes('测试编辑库'),
      'custom bank item',
    )
    dispatchClick(customItemTop)
    root = render()
    const editBtns = findAll(root, (n) => n.className.split(/\s+/).includes('q-card-edit-btn'))
    expect(editBtns).toHaveLength(4)

    // 3. Click edit on #1 -> unchanged disables save & shows "暂无变更"
    dispatchClick(editBtns[0]!)
    root = render()
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('preview-q-card-editing'))).toHaveLength(1)
    const getSaveBtn = (r: TreeNode) => findOne(
      r,
      (n) => n.tagName === 'button' && extractText(n.element).includes('保存修改') && !extractText(n.element).includes('确认保存修改'),
      '保存修改 button',
    )
    expect(getSaveBtn(root).element.props.disabled).toBe(true)
    expect(extractText(root.element)).toContain('暂无变更')

    // 4. Clean Esc inside edit mode exits editor WITHOUT closing modal
    const stemInputClean = findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '编辑题干', 'stem input')
    dispatchKeyDown(stemInputClean, 'Escape')
    root = render()
    expect(props.onClose).not.toHaveBeenCalled()
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('preview-q-card-editing'))).toHaveLength(0)

    // Re-open editor on #1 and verify active search query never hides the editing question card
    dispatchClick(findAll(root, (n) => n.className.split(/\s+/).includes('q-card-edit-btn'))[0]!)
    root = render()
    const searchInput = findOne(root, (n) => n.tagName === 'input' && n.element.props.type === 'search', 'preview search input')
    dispatchChange(searchInput, 'NON_EXISTENT_KEYWORD_XYZ')
    root = render()
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('preview-q-card-editing'))).toHaveLength(1)
    dispatchChange(findOne(root, (n) => n.tagName === 'input' && n.element.props.type === 'search', 'preview search input'), '')
    root = render()

    // 5. Validation errors: empty stem, duplicate options, '=' formula all disable save
    const stemInput = findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '编辑题干', 'stem input')
    dispatchChange(stemInput, '   ')
    root = render()
    expect(getSaveBtn(root).element.props.disabled).toBe(true)
    expect(extractText(findOne(root, (n) => n.className.split(/\s+/).includes('q-edit-errors'), 'edit errors').element)).toContain('题干不能为空')

    dispatchChange(findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '编辑题干', 'stem input'), '=SUM(A1:A2)')
    root = render()
    expect(getSaveBtn(root).element.props.disabled).toBe(true)
    expect(extractText(findOne(root, (n) => n.className.split(/\s+/).includes('q-edit-errors'), 'edit errors').element)).toContain('不能以 "=" 开头')

    dispatchChange(findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '编辑题干', 'stem input'), 'accelerate (v.)')
    dispatchChange(findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '编辑选项 B', 'optB input'), '加速')
    root = render()
    expect(getSaveBtn(root).element.props.disabled).toBe(true)
    expect(extractText(findOne(root, (n) => n.className.split(/\s+/).includes('q-edit-errors'), 'edit errors').element)).toContain('重复')

    // 6. Fix option B and switch correct answer from A -> C
    dispatchChange(findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '编辑选项 B', 'optB input'), '放慢速度')
    const radioC = findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '设为正确答案 C', 'radio C')
    dispatchChange(radioC, 'on')
    root = render()
    expect(getSaveBtn(root).element.props.disabled).toBe(false)

    // Dirty Esc via window keydown shows discard prompt & NEVER closes modal
    for (const h of [...windowKeyHandlers]) {
      h({ key: 'Escape', defaultPrevented: false, preventDefault: vi.fn() })
    }
    root = render()
    expect(props.onClose).not.toHaveBeenCalled()
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('q-discard-confirm'))).toHaveLength(1)
    // Click "继续编辑" to return to form keeping draft
    dispatchClick(findOne(root, (n) => n.tagName === 'button' && extractText(n.element) === '继续编辑', '继续编辑 button'))
    root = render()

    // 7. Click "保存修改" -> opens highlighted Diff confirmation WITHOUT writing yet
    dispatchClick(getSaveBtn(root))
    root = render()
    expect(props.onUpdateQuestion).not.toHaveBeenCalled()
    const diffPanel = findOne(root, (n) => n.className.split(/\s+/).includes('q-diff-confirm'), 'diff confirm panel')
    const diffText = extractText(diffPanel.element)
    expect(diffText).toContain('正确答案')
    expect(diffText).toContain('A (加速)')
    expect(diffText).toContain('C (停止)')
    expect(findAll(diffPanel, (n) => n.className.split(/\s+/).includes('q-diff-answer'))).toHaveLength(1)

    // 8. Click "返回继续改" preserves draft in form
    dispatchClick(findOne(diffPanel, (n) => n.tagName === 'button' && extractText(n.element) === '返回继续改', '返回继续改 button'))
    root = render()
    expect(props.onUpdateQuestion).not.toHaveBeenCalled()
    expect(findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '编辑题干', 'stem input').element.props.value).toBe('accelerate (v.)')

    // 9. Re-open Diff and click "确认保存修改" -> persists & shows green toast
    dispatchClick(getSaveBtn(root))
    root = render()
    const confirmSaveBtn = findOne(
      root,
      (n) => n.tagName === 'button' && extractText(n.element).includes('确认保存修改'),
      '确认保存修改 button',
    )
    dispatchClick(confirmSaveBtn)
    await vi.waitFor(() => {
      expect(props.onUpdateQuestion).toHaveBeenCalledTimes(1)
    })
    const [bankId, qId, savedQ] = props.onUpdateQuestion.mock.calls[0]!
    expect(bankId).toBe('custom-edit-1')
    expect(qId).toBe('custom-edit-1-q0')
    expect(savedQ).toMatchObject({ stem: 'accelerate (v.)', answer: 2, options: ['加速', '放慢速度', '停止', '倒退'] })

    root = render()
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('preview-q-card-editing'))).toHaveLength(0)
    expect(extractText(findOne(root, (n) => n.className.split(/\s+/).includes('bank-status-toast'), 'status toast').element)).toContain('已更新第 #1 题并保存')
  })

  test('preview header "导出 CSV" triggers UTF-8 BOM CSV file download', async () => {
    const customBank = makeCustomBank('custom-csv-1', '可导出题库')
    const { render } = mountModal('PVP', { custom: [customBank], categories: [] })
    let root = render()

    const customItemTop = findOne(
      root,
      (n) => n.className.split(/\s+/).includes('bank-item-top') && extractText(n.element).includes('可导出题库'),
      'custom bank item',
    )
    dispatchClick(customItemTop)
    root = render()

    const linkClick = vi.fn()
    const linkRemove = vi.fn()
    const fakeLink = { href: '', download: '', click: linkClick, remove: linkRemove }
    const createdBlobs: Blob[] = []
    vi.stubGlobal('document', {
      createElement: vi.fn(() => fakeLink),
      body: { appendChild: vi.fn() },
    })
    const createObjectURL = vi.fn((blob: Blob) => {
      createdBlobs.push(blob)
      return 'blob:mock-csv'
    })
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })

    const exportCsvBtn = findOne(
      root,
      (n) => n.tagName === 'button' && extractText(n.element).includes('导出 CSV'),
      '导出 CSV button',
    )
    dispatchClick(exportCsvBtn)
    await vi.waitFor(() => {
      expect(linkClick).toHaveBeenCalledTimes(1)
    })
    expect(fakeLink.download).toBe('可导出题库.csv')
    expect(createdBlobs).toHaveLength(1)
    const rawBytes = new Uint8Array(await createdBlobs[0]!.arrayBuffer())
    expect(Array.from(rawBytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf])
    const csvText = await createdBlobs[0]!.text()
    expect(csvText.startsWith('题目,选项A,选项B,选项C,选项D,答案,朗读文本,音标,标签,难度,解析\r\n')).toBe(true)
  })

  test('category management (create with chip, rename, delete with safety confirmation), import categorization, and preview category switcher', async () => {
    const bankEn = makeCustomBank('custom-en-1', '7年级英语', '英语')
    const { render, props } = mountModal('PVP', { custom: [bankEn], categories: ['英语', '历史'] })
    let root = render()

    // 1. Create category via "+ 新建分类" + quick chip "物理"
    dispatchClick(findOne(root, (n) => n.className.split(/\s+/).includes('sidebar-add-cat-btn'), '+ 新建分类 button'))
    root = render()
    dispatchClick(findOne(root, (n) => n.className.split(/\s+/).includes('cat-chip-btn') && extractText(n.element) === '物理', '物理 chip'))
    root = render()
    expect(findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '新分类名称', 'new cat input').element.props.value).toBe('物理')
    dispatchClick(findOne(root, (n) => n.className.split(/\s+/).includes('cat-save-btn'), '创建 button'))
    await vi.waitFor(() => {
      expect(props.onCreateCategory).toHaveBeenCalledWith('物理')
    })

    // 2. Rename category "历史" -> Esc cancels without closing modal, Enter commits
    dispatchClick(findOne(root, (n) => n.tagName === 'button' && n.element.props['aria-label'] === '重命名分类 历史', 'rename 历史 btn'))
    root = render()
    const renameCatInput = findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '重命名分类 历史', 'rename cat input')
    dispatchKeyDown(renameCatInput, 'Escape')
    root = render()
    expect(props.onClose).not.toHaveBeenCalled()
    expect(findAll(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '重命名分类 历史')).toHaveLength(0)

    dispatchClick(findOne(root, (n) => n.tagName === 'button' && n.element.props['aria-label'] === '重命名分类 历史', 'rename 历史 btn'))
    root = render()
    const renameCatInput2 = findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '重命名分类 历史', 'rename cat input')
    dispatchChange(renameCatInput2, '中国历史')
    root = render()
    dispatchKeyDown(findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '重命名分类 历史', 'rename cat input'), 'Enter')
    await vi.waitFor(() => {
      expect(props.onRenameCategory).toHaveBeenCalledWith('历史', '中国历史')
    })

    // 3. Delete category "英语" -> shows explicit safety confirmation copy before deleting
    dispatchClick(findOne(root, (n) => n.tagName === 'button' && n.element.props['aria-label'] === '删除分类 英语', 'delete 英语 btn'))
    root = render()
    const delConfirm = findOne(root, (n) => n.className.split(/\s+/).includes('cat-delete-confirm'), 'category delete confirm')
    expect(extractText(delConfirm.element)).toContain('确认删除分类「英语」？下属 1 套题库不会被删除，将自动移至未分类')
    expect(props.onDeleteCategory).not.toHaveBeenCalled()
    dispatchClick(findOne(delConfirm, (n) => n.className.split(/\s+/).includes('danger-btn'), '确认删除分类 btn'))
    await vi.waitFor(() => {
      expect(props.onDeleteCategory).toHaveBeenCalledWith('英语')
    })

    // 4. Preview header category switcher calls onSetBankCategory
    dispatchClick(findOne(root, (n) => n.className.split(/\s+/).includes('bank-item-top') && extractText(n.element).includes('7年级英语'), '7年级英语 item'))
    root = render()
    const previewCatSelect = findOne(root, (n) => n.tagName === 'select' && n.element.props['aria-label'] === '当前题库所属分类', 'preview category select')
    dispatchChange(previewCatSelect, '历史')
    await vi.waitFor(() => {
      expect(props.onSetBankCategory).toHaveBeenCalledWith('custom-en-1', '历史')
    })

    // 5. Import commit bar: choose "+ 新建分类", type "化学", confirm import -> bank carries category "化学" and 0 checkboxes
    const csvText = [
      '题目,选项A,选项B,选项C,选项D,答案',
      '水的化学式,H2O,CO2,O2,NaCl,A',
      '氧气化学式,H2O,CO2,O2,N2,C',
      '食盐主要成分,H2O,CO2,O2,NaCl,D',
      '二氧化碳,H2O,CO2,O2,NaCl,B',
    ].join('\r\n')
    const file = new File([csvText], '初三化学基础.csv', { type: 'text/csv' })
    const fileInput = findOne(root, (n) => n.tagName === 'input' && n.element.props.type === 'file' && n.element.props['aria-label'] === '选择本地题库文件', 'file input')
    ;(fileInput.element.props.onChange as (e: { target: { files: File[]; value: string } }) => void)({
      target: { files: [file], value: 'C:\\fakepath\\初三化学基础.csv' },
    })
    await vi.waitFor(() => {
      root = render()
      expect(findAll(root, (n) => n.className.split(/\s+/).includes('import-commit-bar'))).toHaveLength(1)
    })

    const importCatSelect = findOne(root, (n) => n.className.split(/\s+/).includes('import-category-select'), 'import category select')
    dispatchChange(importCatSelect, '__new_category__')
    root = render()
    const newCatInput = findOne(root, (n) => n.className.split(/\s+/).includes('import-new-category-input'), 'import new category input')
    dispatchChange(newCatInput, '化学')
    root = render()

    const commitBar = findOne(root, (n) => n.className.split(/\s+/).includes('import-commit-bar'), '.import-commit-bar')
    expect(findAll(commitBar, (n) => n.tagName === 'input' && n.element.props.type === 'checkbox')).toHaveLength(0)
    dispatchClick(findOne(commitBar, (n) => n.tagName === 'button' && n.className.split(/\s+/).includes('import-confirm-btn'), 'confirm import button'))
    await vi.waitFor(() => {
      expect(props.onImportBank).toHaveBeenCalledTimes(1)
    })
    const [importedBank, useSides] = props.onImportBank.mock.calls[0]!
    expect(importedBank.name).toBe('初三化学基础')
    expect(importedBank.category).toBe('化学')
    expect(useSides).toEqual([])
  })

  test('LobbyPage renders <optgroup> sections ordered by builtin -> populated categories -> uncategorized', () => {
    const html = renderToStaticMarkup(
      createElement(LobbyPage, {
        mode: 'PVP',
        onChangeMode: vi.fn(),
        preferences: defaultPreferences(),
        onUpdatePreferences: vi.fn(),
        customBanks: [
          makeCustomBank('b-en', '7年级英语', '英语'),
          makeCustomBank('b-his', '深圳中考历史50题', '历史'),
          makeCustomBank('b-uncat', '综合练习题库'),
        ],
        categories: ['英语', '空分类', '历史'],
        onBackHome: vi.fn(),
        onOpenBankManager: vi.fn(),
        onStartBattle: vi.fn(),
      }),
    )

    expect(html).toContain('label="内置演示题库（4 套 · 140 题）"')
    expect(html).toContain('label="英语（1 套）"')
    expect(html).toContain('label="历史（1 套）"')
    expect(html).toContain('label="自定义 · 未分类（1 套）"')
    expect(html).not.toContain('label="空分类')

    // Verify group ordering in P1 select: 内置 -> 英语 -> 历史 -> 自定义 · 未分类
    const idxBuiltin = html.indexOf('label="内置演示题库（4 套 · 140 题）"')
    const idxEn = html.indexOf('label="英语（1 套）"')
    const idxHis = html.indexOf('label="历史（1 套）"')
    const idxUncat = html.indexOf('label="自定义 · 未分类（1 套）"')
    expect(idxBuiltin).toBeGreaterThan(-1)
    expect(idxEn).toBeGreaterThan(idxBuiltin)
    expect(idxHis).toBeGreaterThan(idxEn)
    expect(idxUncat).toBeGreaterThan(idxHis)
  })

  test('sidebar built-in accordion defaults expanded when empty / collapsed when custom banks exist, supports collapse-all toggle and case-insensitive category UI guards', async () => {
    // Case A: no custom banks -> built-in accordion defaults expanded (aria-expanded=true) and toggles cleanly
    const emptyModal = mountModal('PVP', { custom: [], categories: [] })
    let emptyRoot = emptyModal.render()
    const emptyBuiltinBtn = findOne(emptyRoot, (n) => n.className.split(/\s+/).includes('builtin-toggle-btn'), 'builtin toggle (empty)')
    expect(emptyBuiltinBtn.element.props['aria-expanded']).toBe(true)
    expect(findAll(emptyRoot, (n) => n.className.split(/\s+/).includes('bank-list-item'))).toHaveLength(4)
    expect(findAll(emptyRoot, (n) => n.className.split(/\s+/).includes('sidebar-collapse-all-btn'))).toHaveLength(0)

    dispatchClick(emptyBuiltinBtn)
    emptyRoot = emptyModal.render()
    expect(findOne(emptyRoot, (n) => n.className.split(/\s+/).includes('builtin-toggle-btn'), 'builtin toggle collapsed').element.props['aria-expanded']).toBe(false)
    expect(findAll(emptyRoot, (n) => n.className.split(/\s+/).includes('bank-list-item'))).toHaveLength(0)

    // Case B: custom banks exist -> built-in defaults collapsed (aria-expanded=false), "全部折叠 / 全部展开" toggles all custom + uncategorized groups
    const bankEn = makeCustomBank('b-en', '7年级英语', 'English')
    const bankUncat = makeCustomBank('b-uncat', '综合练习')
    const { render, props } = mountModal('PVP', { custom: [bankEn, bankUncat], categories: ['English', '历史'] })
    let root = render()

    const builtinBtn = findOne(root, (n) => n.className.split(/\s+/).includes('builtin-toggle-btn'), 'builtin toggle (with custom)')
    expect(builtinBtn.element.props['aria-expanded']).toBe(false)

    const getCustomToggles = (r: TreeNode) =>
      findAll(r, (n) => n.className.split(/\s+/).includes('cat-toggle-btn') && !n.className.includes('builtin-toggle-btn'))
    expect(getCustomToggles(root)).toHaveLength(3) // English, 历史, 未分类
    expect(getCustomToggles(root).every((btn) => btn.element.props['aria-expanded'] === true)).toBe(true)

    const collapseAllBtn = findOne(root, (n) => n.className.split(/\s+/).includes('sidebar-collapse-all-btn'), 'collapse-all button')
    expect(extractText(collapseAllBtn.element)).toBe('全部折叠')

    dispatchClick(collapseAllBtn)
    root = render()
    expect(getCustomToggles(root).every((btn) => btn.element.props['aria-expanded'] === false)).toBe(true)
    const expandAllBtn = findOne(root, (n) => n.className.split(/\s+/).includes('sidebar-collapse-all-btn'), 'expand-all button')
    expect(extractText(expandAllBtn.element)).toBe('全部展开')

    dispatchClick(expandAllBtn)
    root = render()
    expect(getCustomToggles(root).every((btn) => btn.element.props['aria-expanded'] === true)).toBe(true)
    expect(extractText(findOne(root, (n) => n.className.split(/\s+/).includes('sidebar-collapse-all-btn'), 'collapse-all restored').element)).toBe('全部折叠')

    // Case C: UI guards reject case-insensitive duplicate 'english' when 'English' exists, but allow 'English' -> 'ENGLISH'
    dispatchClick(findOne(root, (n) => n.className.split(/\s+/).includes('sidebar-add-cat-btn'), '+ 新建分类 button'))
    root = render()
    dispatchChange(findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '新分类名称', 'new cat input'), 'english')
    root = render()
    dispatchClick(findOne(root, (n) => n.className.split(/\s+/).includes('cat-save-btn'), '创建 button'))
    root = render()
    expect(props.onCreateCategory).not.toHaveBeenCalled()
    expect(extractText(findOne(root, (n) => n.className.split(/\s+/).includes('cat-inline-error'), 'cat inline error').element)).toContain('已存在')

    dispatchClick(findOne(root, (n) => n.tagName === 'button' && n.element.props['aria-label'] === '重命名分类 English', 'rename English btn'))
    root = render()
    dispatchChange(findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '重命名分类 English', 'rename English input'), 'ENGLISH')
    root = render()
    dispatchKeyDown(findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '重命名分类 English', 'rename English input'), 'Enter')
    await vi.waitFor(() => {
      expect(props.onRenameCategory).toHaveBeenCalledWith('English', 'ENGLISH')
    })
  })
})

describe('BankManagerModal v1.6.1: all 8 bank polish, dedup, pagination, add/disable & full backup interactions (Issue #19)', () => {
  let windowKeyHandlers: Array<(event: { key: string; defaultPrevented: boolean; preventDefault: () => void }) => void> = []

  beforeEach(() => {
    hookState.slots = []
    hookState.cursor = 0
    hookState.pendingEffects = []
    hookState.cleanups = []
    windowKeyHandlers = []
    vi.stubGlobal('window', {
      addEventListener: vi.fn((type: string, fn: (e: { key: string; defaultPrevented: boolean; preventDefault: () => void }) => void) => {
        if (type === 'keydown') windowKeyHandlers.push(fn)
      }),
      removeEventListener: vi.fn((type: string, fn: (e: { key: string; defaultPrevented: boolean; preventDefault: () => void }) => void) => {
        if (type === 'keydown') windowKeyHandlers = windowKeyHandlers.filter((h) => h !== fn)
      }),
    })
  })

  afterEach(() => {
    for (const cleanup of hookState.cleanups.splice(0)) cleanup()
    vi.unstubAllGlobals()
  })

  test('1 & 2: import dual-layer dedup banner + duplicate row badge + cancel button (both preview and error cards) resets to initial import view', async () => {
    const existing = makeCustomBank('custom-en-exist', '自建英语词库', '英语')
    const { render, props } = mountModal('PVP', { custom: [existing], categories: ['英语'] })
    let root = render()

    const csvDup = [
      '题目,选项A,选项B,选项C,选项D,答案',
      'accelerate,加速,减速,停止,倒退,A',
      'abandon,坚持,放弃,发现,鼓励,B',
      'ambitious,懒惰的,谦虚的,有雄心的,胆小的,C',
      'unique-q,甲,乙,丙,丁,A',
      'unique-q？,甲,乙,丙,丁,A',
    ].join('\r\n')
    const file = new File([csvDup], '自建英语词库.csv', { type: 'text/csv' })
    const fileInput = findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '选择本地题库文件', 'bank file input')
    ;(fileInput.element.props.onChange as (e: { target: { files: File[]; value: string } }) => void)({
      target: { files: [file], value: 'C:\\fakepath\\自建英语词库.csv' },
    })

    await vi.waitFor(() => {
      root = render()
      expect(findAll(root, (n) => n.className.split(/\s+/).includes('import-dup-banner'))).toHaveLength(1)
    })
    root = render() // flush useEffect(() => setSkillCardExpanded(report === null), [report])

    // AI Skill card collapsed while preview is shown
    expect(findOne(root, (n) => n.className.split(/\s+/).includes('skill-helper-card'), 'skill card').element.props['data-collapsed']).toBe('true')

    // Amber-gold warning banner displays name conflict + high content overlap + internal duplicate
    const banner = findOne(root, (n) => n.className.split(/\s+/).includes('import-dup-banner'), 'dup banner')
    const bannerText = extractText(banner.element)
    expect(bannerText).toContain('重名题库')
    expect(bannerText).toContain('自建英语词库')
    expect(bannerText).toContain('内容高度重合')
    expect(bannerText).toContain('3/5')
    expect(bannerText).toContain('60%')
    expect(bannerText).toContain('文件内部重复')

    // Duplicate preview rows marked with data-duplicate="true" and 重复 badge
    const dupRows = findAll(root, (n) => n.tagName === 'tr' && n.element.props['data-duplicate'] === 'true')
    expect(dupRows).toHaveLength(4) // 3 overlapping with existing + 1 internal dup
    expect(extractText(dupRows[0]!.element)).toContain('重复')

    // Cancel button sits directly to the left of confirm import button in .import-commit-bar
    const commitBar = findOne(root, (n) => n.className.split(/\s+/).includes('import-commit-bar'), 'commit bar')
    const commitBtns = findAll(commitBar, (n) => n.tagName === 'button')
    expect(commitBtns).toHaveLength(2)
    expect(extractText(commitBtns[0]!.element)).toBe('取消')
    expect(extractText(commitBtns[1]!.element)).toContain('确认导入')

    // Clicking Cancel clears preview, re-expands AI Skill card, does NOT close modal
    dispatchClick(commitBtns[0]!)
    root = render()
    expect(props.onClose).not.toHaveBeenCalled()
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('import-preview-block'))).toHaveLength(0)
    expect(findOne(root, (n) => n.className.split(/\s+/).includes('skill-helper-card'), 'skill card').element.props['data-collapsed']).toBeUndefined()

    // Error card also has 取消 / 清空 button that clears error without closing modal
    const badFile = new File(['{broken'], 'bad.json', { type: 'application/json' })
    const fileInput2 = findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '选择本地题库文件', 'bank file input')
    ;(fileInput2.element.props.onChange as (e: { target: { files: File[]; value: string } }) => void)({
      target: { files: [badFile], value: 'C:\\fakepath\\bad.json' },
    })
    await vi.waitFor(() => {
      root = render()
      expect(findAll(root, (n) => n.className.split(/\s+/).includes('import-fatal-error'))).toHaveLength(1)
    })
    const cancelErrBtn = findOne(root, (n) => n.className.split(/\s+/).includes('import-cancel-btn'), 'error cancel btn')
    dispatchClick(cancelErrBtn)
    root = render()
    expect(props.onClose).not.toHaveBeenCalled()
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('import-fatal-error'))).toHaveLength(0)
  })

  test('3 & 4: uncategorized header supports inline rename (no trash button), and sidebar custom cards have 0 eye/JSON buttons + 3 clean ops + whole-card click preview', async () => {
    const bankUncat = makeCustomBank('custom-uncat-1', '综合测试卷')
    const { render, props } = mountModal('PVP', { custom: [bankUncat], categories: ['英语', '历史'] })
    let root = render()

    // Uncategorized group has edit button and ZERO trash buttons
    const uncatGroup = findOne(root, (n) => n.className.split(/\s+/).includes('uncategorized-group'), 'uncategorized group')
    const uncatOps = findOne(uncatGroup, (n) => n.className.split(/\s+/).includes('cat-group-ops'), 'uncat group ops')
    expect(findAll(uncatOps, (n) => n.tagName === 'button')).toHaveLength(1)
    expect(findAll(uncatOps, (n) => n.element.props['aria-label'] === '重命名分类 未分类')).toHaveLength(1)
    expect(findAll(uncatOps, (n) => n.element.props.name === 'trash')).toHaveLength(0)

    // Clicking edit on uncategorized -> Esc cancels without closing modal; Enter calls onRenameUncategorized
    dispatchClick(findOne(uncatOps, (n) => n.tagName === 'button', 'rename uncat btn'))
    root = render()
    const uncatInput = findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '重命名分类 未分类', 'uncat rename input')
    dispatchKeyDown(uncatInput, 'Escape')
    root = render()
    expect(props.onClose).not.toHaveBeenCalled()
    expect(findAll(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '重命名分类 未分类')).toHaveLength(0)

    const uncatGroup2 = findOne(root, (n) => n.className.split(/\s+/).includes('uncategorized-group'), 'uncat group 2')
    dispatchClick(findOne(uncatGroup2, (n) => n.tagName === 'button' && n.element.props['aria-label'] === '重命名分类 未分类', 'rename uncat btn'))
    root = render()
    dispatchChange(findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '重命名分类 未分类', 'uncat rename input'), '历史')
    root = render()
    dispatchKeyDown(findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '重命名分类 未分类', 'uncat rename input'), 'Enter')
    await vi.waitFor(() => {
      expect(props.onRenameUncategorized).toHaveBeenCalledWith('历史')
    })

    // Sidebar custom card: NO eye icon, NO JSON button, exact 3 ops (edit button, category select, trash button)
    const customCard = findOne(root, (n) => n.className.split(/\s+/).includes('custom-item'), 'custom bank card')
    const cardOps = findOne(customCard, (n) => n.className.split(/\s+/).includes('bank-item-ops'), 'card ops')
    expect(findAll(cardOps, (n) => n.tagName === 'button')).toHaveLength(2) // edit + trash
    expect(findAll(cardOps, (n) => n.tagName === 'select')).toHaveLength(1) // quick move category
    expect(findAll(cardOps, (n) => n.element.props.name === 'eye')).toHaveLength(0)
    expect(extractText(cardOps.element)).not.toContain('JSON')

    // Quick category select stops propagation (stays in import mode, does NOT switch to preview) and calls onSetBankCategory
    const quickCatSelect = findOne(cardOps, (n) => n.tagName === 'select', 'quick category select')
    dispatchClick(quickCatSelect)
    dispatchChange(quickCatSelect, '英语')
    await vi.waitFor(() => {
      expect(props.onSetBankCategory).toHaveBeenCalledWith('custom-uncat-1', '英语')
    })
    root = render()
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('bank-import-view'))).toHaveLength(1)

    // Clicking custom card body switches directly to preview mode
    const customCard2 = findOne(root, (n) => n.className.split(/\s+/).includes('custom-item'), 'custom bank card 2')
    dispatchClick(customCard2)
    root = render()
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('bank-preview-view'))).toHaveLength(1)
  })

  test('5 & 6: manual "+ 新增题目" (add & save-and-continue) + single-question disable/restore with >=4 floor guard and export skipped toast', async () => {
    const fiveQuestions = [
      ...makeCustomBank('custom-5q', '五题测试库', '英语').questions,
      {
        id: 'custom-5q-q4',
        stem: '第五道启用题',
        options: ['甲', '乙', '丙', '丁'] as const,
        answer: 0 as const,
        difficulty: 'normal' as const,
      },
    ]
    const bank5: BankSnapshot = {
      id: 'custom-5q',
      name: '五题测试库',
      builtin: false,
      category: '英语',
      questions: fiveQuestions,
    }
    const { render, props } = mountModal('PVP', { custom: [bank5], categories: ['英语'] })
    let root = render()

    // Built-in bank preview has 0 "+ 新增题目" buttons and 0 disable buttons
    dispatchClick(findOne(root, (n) => n.className.split(/\s+/).includes('builtin-toggle-btn'), 'builtin toggle'))
    root = render()
    dispatchClick(findAll(root, (n) => n.className.split(/\s+/).includes('bank-list-item') && !n.className.includes('custom-item'))[0]!)
    root = render()
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('add-question-btn'))).toHaveLength(0)
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('q-card-toggle-btn'))).toHaveLength(0)

    // Switch to custom bank -> "+ 新增题目" appears
    dispatchClick(findOne(root, (n) => n.className.split(/\s+/).includes('custom-item'), 'custom bank item'))
    root = render()
    dispatchClick(findOne(root, (n) => n.className.split(/\s+/).includes('add-question-btn'), '+ 新增题目 button'))
    root = render()
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('q-add-card'))).toHaveLength(1)

    // Fill valid question and click "保存并继续新增" -> keeps form open and resets stem
    dispatchChange(findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '新增题干', 'add stem'), '新题干1')
    dispatchChange(findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '新增选项 A', 'add optA'), '答A')
    dispatchChange(findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '新增选项 B', 'add optB'), '答B')
    dispatchChange(findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '新增选项 C', 'add optC'), '答C')
    dispatchChange(findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '新增选项 D', 'add optD'), '答D')
    root = render()

    dispatchClick(findOne(root, (n) => n.className.split(/\s+/).includes('q-add-continue-btn'), '保存并继续新增 btn'))
    await vi.waitFor(() => {
      expect(props.onAddQuestion).toHaveBeenCalledTimes(1)
    })
    root = render()
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('q-add-card'))).toHaveLength(1)
    expect(findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '新增题干', 'add stem').element.props.value).toBe('')

    // Esc closes add form WITHOUT closing modal
    for (const h of [...windowKeyHandlers]) {
      h({ key: 'Escape', defaultPrevented: false, preventDefault: vi.fn() })
    }
    root = render()
    expect(props.onClose).not.toHaveBeenCalled()
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('q-add-card'))).toHaveLength(0)

    // With 5 active questions, clicking 屏蔽 on #5 calls onToggleQuestionDisabled(..., true)
    const disableBtn5 = findOne(root, (n) => n.tagName === 'button' && n.element.props['aria-label'] === '屏蔽第 5 题', '屏蔽第 5 题')
    expect(disableBtn5.element.props.disabled).toBe(false)
    dispatchClick(disableBtn5)
    await vi.waitFor(() => {
      expect(props.onToggleQuestionDisabled).toHaveBeenCalledWith('custom-5q', 'custom-5q-q4', true)
    })

    // Simulate updated storeView where #5 is disabled (4 active remain) -> remaining 4 屏蔽 buttons disabled with tooltip!
    props.storeView = makeStoreView({
      custom: [{
        ...bank5,
        questions: bank5.questions.map((q, i) => (i === 4 ? { ...q, disabled: true } : q)),
      }],
      categories: ['英语'],
    })
    root = render()
    expect(extractText(root.element)).toContain('4 启用 / 共 5 题')
    const disabledCard = findOne(root, (n) => n.element.props['data-disabled'] === 'true', 'disabled card')
    expect(extractText(disabledCard.element)).toContain('已屏蔽')
    const restoreBtn5 = findOne(disabledCard, (n) => n.tagName === 'button' && n.element.props['aria-label'] === '恢复启用第 5 题', 'restore btn')
    expect(restoreBtn5.element.props.disabled).toBe(false)

    const blockedDisableBtn1 = findOne(root, (n) => n.tagName === 'button' && n.element.props['aria-label'] === '屏蔽第 1 题', 'blocked disable btn')
    expect(blockedDisableBtn1.element.props.disabled).toBe(true)
    expect(blockedDisableBtn1.element.props.title).toBe('至少保留 4 道启用题')

    // Export CSV skips disabled question & shows skipped toast
    const linkClick = vi.fn()
    const fakeLink = { href: '', download: '', click: linkClick, remove: vi.fn() }
    vi.stubGlobal('document', { createElement: vi.fn(() => fakeLink), body: { appendChild: vi.fn() } })
    vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:mock'), revokeObjectURL: vi.fn() })
    dispatchClick(findOne(root, (n) => n.tagName === 'button' && extractText(n.element).includes('导出 CSV'), 'export csv btn'))
    await vi.waitFor(() => {
      expect(linkClick).toHaveBeenCalledTimes(1)
    })
    root = render()
    expect(extractText(findOne(root, (n) => n.className.split(/\s+/).includes('bank-status-toast'), 'skipped toast').element)).toContain('已跳过 1 道已屏蔽题')
  })

  test('7: local pagination (20/50 toggle, Prev/Next, jump, auto-hide <= pageSize) + #number & disabled filter chips', () => {
    const bank25: BankSnapshot = {
      id: 'custom-25q',
      name: '25题分页测试库',
      builtin: false,
      questions: Array.from({ length: 25 }, (_, i) => ({
        id: `q25-${i}`,
        stem: `第${i + 1}题题干内容`,
        options: ['甲', '乙', '丙', '丁'] as const,
        answer: 0 as const,
        explanation: i === 24 ? '独家解析关键字OMEGA' : undefined,
        ...(i === 23 ? { disabled: true } : {}),
      })),
    }
    const { render } = mountModal('PVP', { custom: [bank25], categories: [] })
    let root = render()

    dispatchClick(findOne(root, (n) => n.className.split(/\s+/).includes('custom-item'), '25q bank card'))
    root = render()

    // Page 1 shows 20 cards, pagination bar visible with 第 1 / 2 页
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('preview-q-card'))).toHaveLength(20)
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('preview-pagination-bar'))).toHaveLength(1)
    expect(extractText(findOne(root, (n) => n.className.split(/\s+/).includes('preview-search-count'), 'count').element)).toContain('命中 25 题 · 第 1/2 页')

    // Next page -> shows remaining 5 cards (#21..#25)
    dispatchClick(findOne(root, (n) => n.className.split(/\s+/).includes('pagination-next-btn'), '下一页 btn'))
    root = render()
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('preview-q-card'))).toHaveLength(5)
    expect(extractText(root.element)).toContain('第25题题干内容')

    // Switch to 50 题/页 -> shows all 25 cards and auto-hides pagination bar (25 <= 50)
    dispatchClick(findOne(root, (n) => n.className.split(/\s+/).includes('pagination-size-btn') && extractText(n.element) === '50 题/页', '50/page btn'))
    root = render()
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('preview-q-card'))).toHaveLength(25)
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('preview-pagination-bar'))).toHaveLength(0)

    // Filter chip "已屏蔽" shows only #24
    dispatchClick(findOne(root, (n) => n.className.split(/\s+/).includes('filter-chip-btn') && extractText(n.element).includes('已屏蔽'), '已屏蔽 chip'))
    root = render()
    const disCards = findAll(root, (n) => n.className.split(/\s+/).includes('preview-q-card'))
    expect(disCards).toHaveLength(1)
    expect(extractText(disCards[0]!.element)).toContain('#24')

    // Back to 全部, search "#25" hits #25 directly, search explanation keyword hits #25, clear button resets
    dispatchClick(findOne(root, (n) => n.className.split(/\s+/).includes('filter-chip-btn') && extractText(n.element).includes('全部'), '全部 chip'))
    root = render()
    dispatchChange(findOne(root, (n) => n.tagName === 'input' && n.element.props.type === 'search', 'search input'), '#25')
    root = render()
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('preview-q-card'))).toHaveLength(1)
    expect(extractText(findAll(root, (n) => n.className.split(/\s+/).includes('preview-q-card'))[0]!.element)).toContain('第25题题干内容')

    dispatchChange(findOne(root, (n) => n.tagName === 'input' && n.element.props.type === 'search', 'search input'), 'OMEGA')
    root = render()
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('preview-q-card'))).toHaveLength(1)

    dispatchClick(findOne(root, (n) => n.className.split(/\s+/).includes('preview-search-clear-btn'), 'clear search btn'))
    root = render()
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('preview-q-card'))).toHaveLength(25)
  })

  test('8: top-bar backup/migration panel exports JSON, rejects single-bank JSON, merges backup, and requires secondary confirm for replace', async () => {
    const existing = makeCustomBank('custom-bak-ui', '现有英语库', '英语')
    const { render, backupFileInputClick, props } = mountModal('PVP', { custom: [existing], categories: ['英语'] })
    let root = render()

    // Open backup panel
    dispatchClick(findOne(root, (n) => n.className.split(/\s+/).includes('backup-trigger-btn'), '备份 / 迁移 button'))
    root = render()
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('backup-panel'))).toHaveLength(1)

    // Clicking "从备份恢复 / 迁移" triggers hidden backup input click synchronously
    dispatchClick(findOne(root, (n) => n.className.split(/\s+/).includes('backup-import-btn'), 'restore backup btn'))
    expect(backupFileInputClick).toHaveBeenCalledTimes(1)

    // Uploading a single-bank JSON shows exact error message without crashing
    const singleFile = new File([exportBankJsonString(existing)], 'single.json', { type: 'application/json' })
    const backupInput = findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '选择全量备份文件', 'backup file input')
    ;(backupInput.element.props.onChange as (e: { target: { files: File[]; value: string } }) => void)({
      target: { files: [singleFile], value: 'C:\\fakepath\\single.json' },
    })
    await vi.waitFor(() => {
      root = render()
      expect(findAll(root, (n) => n.className.split(/\s+/).includes('backup-error'))).toHaveLength(1)
    })
    expect(extractText(findOne(root, (n) => n.className.split(/\s+/).includes('backup-error'), 'backup error').element)).toContain('这是单套题库文件，请点击「+ 导入新题库」导入')

    // Uploading a valid full backup JSON displays summary & conflict count
    const validBackupJson = exportFullBackupJsonString({ categories: ['英语', '历史'], custom: [existing] }, '1.6.1')
    const validFile = new File([validBackupJson], 'quiz-clash-backup-2026-12-03.json', { type: 'application/json' })
    const backupInput2 = findOne(root, (n) => n.tagName === 'input' && n.element.props['aria-label'] === '选择全量备份文件', 'backup file input')
    ;(backupInput2.element.props.onChange as (e: { target: { files: File[]; value: string } }) => void)({
      target: { files: [validFile], value: 'C:\\fakepath\\backup.json' },
    })
    await vi.waitFor(() => {
      root = render()
      expect(findAll(root, (n) => n.className.split(/\s+/).includes('backup-preview-card'))).toHaveLength(1)
    })
    const previewCard = findOne(root, (n) => n.className.split(/\s+/).includes('backup-preview-card'), 'backup preview card')
    expect(extractText(previewCard.element)).toContain('冲突库：1 套')

    // Clicking "全量覆盖恢复" shows red warning secondary confirmation WITHOUT calling onRestoreBackup yet
    dispatchClick(findOne(previewCard, (n) => n.className.split(/\s+/).includes('backup-replace-btn'), 'replace btn'))
    root = render()
    expect(props.onRestoreBackup).not.toHaveBeenCalled()
    expect(findAll(root, (n) => n.className.split(/\s+/).includes('backup-replace-confirm'))).toHaveLength(1)

    // Going back then clicking "合并导入（推荐）" invokes onRestoreBackup(..., 'merge')
    const previewCardBack = findOne(root, (n) => n.className.split(/\s+/).includes('backup-preview-card'), 'backup preview card (return)')
    dispatchClick(findOne(previewCardBack, (n) => n.tagName === 'button' && extractText(n.element) === '返回', '返回 btn'))
    root = render()
    dispatchClick(findOne(root, (n) => n.className.split(/\s+/).includes('backup-merge-btn'), 'merge btn'))
    await vi.waitFor(() => {
      expect(props.onRestoreBackup).toHaveBeenCalledWith(expect.objectContaining({ categories: ['英语', '历史'] }), 'merge')
    })
  })

  test('LobbyPage displays active question count and blocks battle start when active questions < 4', () => {
    const lowActiveBank: BankSnapshot = {
      id: 'custom-low-active',
      name: '不足四题库',
      builtin: false,
      questions: makeCustomBank('custom-low-active', '不足四题库').questions.map((q, i) => (i === 0 ? { ...q, disabled: true } : q)),
    }
    const prefs = defaultPreferences()
    const html = renderToStaticMarkup(
      createElement(LobbyPage, {
        mode: 'PVP',
        onChangeMode: vi.fn(),
        preferences: {
          ...prefs,
          picks: {
            ...prefs.picks,
            PVP: {
              ...prefs.picks.PVP,
              P1: { ...prefs.picks.PVP.P1, bankId: 'custom-low-active' },
            },
          },
        },
        onUpdatePreferences: vi.fn(),
        customBanks: [lowActiveBank],
        categories: [],
        onBackHome: vi.fn(),
        onOpenBankManager: vi.fn(),
        onStartBattle: vi.fn(),
      }),
    )
    expect(html).toContain('3 启用 / 共 4 题')
    expect(html).toContain('有效启用题目不足 4 题（当前 3 题），无法开战')
  })
})
