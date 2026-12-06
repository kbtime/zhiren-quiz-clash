import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { ReactElement, ReactNode } from 'react'
import { isValidElement } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { BUILTIN_BANKS } from '../src/data/builtinBanks'
import { CHARACTERS, spriteUrl } from '../src/data/characters'
import type { BankSnapshot, CharacterId } from '../src/engine/battleTypes'
import {
  HOME_STAGE_FIGHTERS,
  HOME_TITLE_CHARS,
  HOME_ULT_PREVIEW_MS,
  formatHomeBankBadge,
  resolveHomeFighterPose,
  shouldMirrorHomeFighter,
} from '../src/pages/homeStageModel'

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

import { HomePage } from '../src/pages/HomePage'
import type { HomePageProps } from '../src/pages/HomePage'

interface TreeNode {
  element: ReactElement<Record<string, unknown>>
  children: TreeNode[]
  tagName: string
  className: string
}

function buildTree(node: ReactNode): TreeNode[] {
  if (
    node === null ||
    node === undefined ||
    typeof node === 'boolean' ||
    typeof node === 'string' ||
    typeof node === 'number'
  ) {
    return []
  }
  if (Array.isArray(node)) {
    return node.flatMap((child) => buildTree(child))
  }
  if (!isValidElement(node)) return []
  const el = node as ReactElement<Record<string, unknown>>
  if (typeof el.type === 'function') {
    const rendered = (el.type as (props: Record<string, unknown>) => ReactNode)(el.props)
    return buildTree(rendered)
  }
  const treeNode: TreeNode = {
    element: el,
    children: [],
    tagName: typeof el.type === 'string' ? el.type : 'fragment',
    className: typeof el.props.className === 'string' ? el.props.className : '',
  }
  treeNode.children = buildTree(el.props.children as ReactNode)
  return [treeNode]
}

function walk(nodes: readonly TreeNode[], predicate: (n: TreeNode) => boolean): TreeNode[] {
  const found: TreeNode[] = []
  for (const n of nodes) {
    if (predicate(n)) found.push(n)
    found.push(...walk(n.children, predicate))
  }
  return found
}

function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (isValidElement(node)) {
    const el = node as ReactElement<Record<string, unknown>>
    if (typeof el.type === 'function') {
      return textOf((el.type as (props: Record<string, unknown>) => ReactNode)(el.props))
    }
    return textOf(el.props.children as ReactNode)
  }
  return ''
}

function makeCustomBank(id: string, name: string): BankSnapshot {
  return {
    id,
    name,
    language: 'zh',
    createdAt: 1,
    questions: [
      { id: `${id}-1`, stem: '1+1', options: ['1', '2', '3', '4'], answer: 1, difficulty: 'easy' },
      { id: `${id}-2`, stem: '2+2', options: ['2', '3', '4', '5'], answer: 2, difficulty: 'easy' },
      { id: `${id}-3`, stem: '3+3', options: ['5', '6', '7', '8'], answer: 1, difficulty: 'easy' },
      { id: `${id}-4`, stem: '4+4', options: ['6', '7', '8', '9'], answer: 2, difficulty: 'easy' },
    ],
  }
}

function createHarness(overrides: Partial<HomePageProps> = {}) {
  hookState.slots = []
  hookState.cursor = 0
  hookState.pendingEffects = []
  hookState.cleanups = []

  const props: HomePageProps = {
    customBanks: [],
    muted: false,
    onToggleMute: vi.fn(),
    onToggleFullscreen: vi.fn(),
    isFullscreen: false,
    onStartPvp: vi.fn(),
    onStartPve: vi.fn(),
    onOpenBankManager: vi.fn(),
    onPreviewUltSfx: vi.fn(),
    ...overrides,
  }

  let currentTree: TreeNode[] = []

  const render = (nextOverrides?: Partial<HomePageProps>) => {
    if (nextOverrides) Object.assign(props, nextOverrides)
    hookState.cursor = 0
    hookState.pendingEffects = []
    const rootEl = HomePage(props)
    currentTree = buildTree(rootEl)
    const effects = [...hookState.pendingEffects]
    hookState.pendingEffects = []
    for (const run of effects) run()
    return currentTree
  }

  const unmount = () => {
    for (const cleanup of [...hookState.cleanups].reverse()) cleanup()
    hookState.cleanups = []
  }

  const findAll = (predicate: (n: TreeNode) => boolean) => walk(currentTree, predicate)
  const findFighter = (id: CharacterId) =>
    findAll((n) => n.tagName === 'button' && n.element.props['data-fighter-id'] === id)[0]
  const findChip = (id: CharacterId) =>
    findAll((n) => n.tagName === 'button' && n.element.props['data-roster-id'] === id)[0]
  const findNameplate = () =>
    findAll((n) => n.className.split(/\s+/).includes('hero-nameplate'))[0]

  render()

  return { props, render, unmount, findAll, findFighter, findChip, findNameplate, getTree: () => currentTree }
}

const LEGACY_ENGLISH_FIGHTER_RE = /\b(ASTRA|GALE|IGNIS|AEGIS|ZERO-X|SPARK)\b/i

describe('HomePage 2.0 (v1.7.0) visual model & interactive stage', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  test('verifies all 6 fighters native facing against sprite-metrics.json so left team faces right and right team faces left', () => {
    const metricsRaw = readFileSync(
      resolve(process.cwd(), 'public/assets/characters/sprite-metrics.json'),
      'utf8',
    )
    const metrics = JSON.parse(metricsRaw) as {
      characters: Record<CharacterId, { nativeFacingRight: boolean }>
    }

    expect(HOME_STAGE_FIGHTERS).toHaveLength(6)
    expect(HOME_STAGE_FIGHTERS.map((f) => f.id)).toEqual([
      'ignis',
      'aegis',
      'astra',
      'gale',
      'zero-x',
      'spark',
    ])

    for (const spec of HOME_STAGE_FIGHTERS) {
      const nativeRight = metrics.characters[spec.id].nativeFacingRight
      const effectiveFacesRight = spec.mirrored ? !nativeRight : nativeRight
      if (spec.team === 'left') {
        expect(spec.targetFacing).toBe('right')
        expect(effectiveFacesRight, `${spec.id} on left squad must face right`).toBe(true)
      } else {
        expect(spec.targetFacing).toBe('left')
        expect(effectiveFacesRight, `${spec.id} on right squad must face left`).toBe(false)
      }
      expect(shouldMirrorHomeFighter(spec.id, spec.targetFacing)).toBe(spec.mirrored)
    }

    // Explicitly verify the two mirrored fighters: aegis (native left -> mirrored right) and zero-x (native right -> mirrored left)
    expect(HOME_STAGE_FIGHTERS.find((f) => f.id === 'aegis')?.mirrored).toBe(true)
    expect(HOME_STAGE_FIGHTERS.find((f) => f.id === 'zero-x')?.mirrored).toBe(true)
    expect(HOME_STAGE_FIGHTERS.find((f) => f.id === 'ignis')?.mirrored).toBe(false)
    expect(HOME_STAGE_FIGHTERS.find((f) => f.id === 'astra')?.mirrored).toBe(false)
    expect(HOME_STAGE_FIGHTERS.find((f) => f.id === 'gale')?.mirrored).toBe(false)
    expect(HOME_STAGE_FIGHTERS.find((f) => f.id === 'spark')?.mirrored).toBe(false)
  })

  test('renders all 6 fighters in idle pose, splits kinetic title into 4 chars, omits tutorial capsule, and shows compact Dock with live bank counts', () => {
    const h = createHarness({ customBanks: [] })
    const fullText = h.getTree().map((n) => textOf(n.element)).join('')

    // 4 individual kinetic logo char spans
    const charSpans = h.findAll((n) => n.tagName === 'span' && n.className.includes('hero-title-char'))
    expect(charSpans).toHaveLength(4)
    expect(charSpans.map((n) => textOf(n.element))).toEqual(HOME_TITLE_CHARS.map((c) => c.char))
    expect(charSpans.map((n) => textOf(n.element)).join('')).toBe('智刃对决')

    // Eyebrow, engine pill & forbidden tutorial hint check
    expect(fullText).toContain('全学科跨级答题格斗 · ARCADE QUIZ FIGHTER')
    expect(fullText).toContain('60 FPS 极速引擎')
    expect(fullText).not.toContain('60 FPS WebGL')
    expect(fullText).not.toContain('悬浮或点击任意斗士')
    expect(fullText).not.toContain('悬停或点击')

    // All 6 stage fighters rendered with idle sprite & proper mirror flag
    const fighterButtons = h.findAll((n) => n.tagName === 'button' && Boolean(n.element.props['data-fighter-id']))
    expect(fighterButtons).toHaveLength(6)
    for (const btn of fighterButtons) {
      const id = btn.element.props['data-fighter-id'] as CharacterId
      expect(btn.element.props['data-pose']).toBe('idle')
      expect(btn.element.props['data-active']).toBe('false')
      expect(btn.element.props['data-dimmed']).toBe('false')
      const img = walk([btn], (n) => n.tagName === 'img')[0]
      expect(img?.element.props.src).toBe(spriteUrl(id, 'idle'))
    }

    // No nameplate in default idle state
    expect(h.findNameplate()).toBeUndefined()

    // 6 interactive roster chips
    const chips = h.findAll((n) => n.tagName === 'button' && Boolean(n.element.props['data-roster-id']))
    expect(chips).toHaveLength(6)
    expect(chips.map((c) => textOf(c.element))).toEqual(['赤焰', '雷盾', '星语', '凌风', '零号机', '小闪电'])

    // Compact 3-mode Dock without custom banks
    const builtinTotal = BUILTIN_BANKS.reduce((sum, bank) => sum + bank.questions.length, 0)
    const modeCards = h.findAll((n) => n.tagName === 'button' && n.className.includes('mode-card'))
    expect(modeCards).toHaveLength(3)
    expect(fullText).toContain('双人同屏 PK')
    expect(fullText).toContain('主推 · PVP')
    expect(fullText).toContain('双人开战 →')
    expect(fullText).toContain('单机街机对战')
    expect(fullText).toContain('3 档 AI')
    expect(fullText).toContain('挑战 AI →')
    expect(fullText).toContain('题库管理中心')
    expect(fullText).toContain(`4 内置 · ${builtinTotal} 题`)
    expect(fullText).toContain('管理题库 →')

    // Re-render with 2 custom banks -> switches badge to "4 内置 · 2 自建"
    h.render({ customBanks: [makeCustomBank('c1', '自建1'), makeCustomBank('c2', '自建2')] })
    const customText = h.getTree().map((n) => textOf(n.element)).join('')
    expect(customText).toContain('4 内置 · 2 自建')
    expect(formatHomeBankBadge(4, 140, [])).toBe('4 内置 · 140 题')

    h.unmount()
  })

  test('hovering a stage fighter or roster chip with mouse/pen switches to attack pose, dims the other 5, highlights chip, and displays pure-Chinese nameplate', () => {
    const h = createHarness()

    // Hover astra on stage via mouse pointer
    const astraBtn = h.findFighter('astra')
    expect(astraBtn).toBeDefined()
    ;(astraBtn!.element.props.onPointerEnter as (e: { pointerType: string }) => void)({ pointerType: 'mouse' })
    h.render()

    const astraAfter = h.findFighter('astra')!
    expect(astraAfter.element.props['data-pose']).toBe('attack')
    expect(astraAfter.element.props['data-active']).toBe('true')
    expect(astraAfter.element.props['data-dimmed']).toBe('false')
    const astraImg = walk([astraAfter], (n) => n.tagName === 'img')[0]
    expect(astraImg?.element.props.src).toBe(spriteUrl('astra', 'attack'))

    // Other 5 fighters are dimmed and stay in idle
    for (const spec of HOME_STAGE_FIGHTERS) {
      if (spec.id === 'astra') continue
      const other = h.findFighter(spec.id)!
      expect(other.element.props['data-pose']).toBe('idle')
      expect(other.element.props['data-dimmed']).toBe('true')
    }

    // Roster chip synced
    expect(h.findChip('astra')?.element.props['data-active']).toBe('true')
    expect(h.findChip('gale')?.element.props['data-active']).toBe('false')

    // Pure Chinese nameplate content (name / title / skill / intro, zero legacy English)
    const nameplate = h.findNameplate()
    expect(nameplate).toBeDefined()
    const npText = textOf(nameplate!.element)
    expect(npText).toContain(CHARACTERS.astra.name)
    expect(npText).toContain(CHARACTERS.astra.title)
    expect(npText).toContain(`必杀：${CHARACTERS.astra.skill}`)
    expect(npText).toContain(CHARACTERS.astra.intro)
    expect(npText).toContain('点击预览必杀姿态')
    expect(npText).not.toMatch(LEGACY_ENGLISH_FIGHTER_RE)

    // Leave stage fighter -> returns to idle
    ;(astraAfter.element.props.onPointerLeave as (e: { pointerType: string }) => void)({ pointerType: 'mouse' })
    h.render()
    expect(h.findFighter('astra')?.element.props['data-pose']).toBe('idle')
    expect(h.findNameplate()).toBeUndefined()

    // Hover roster chip for zero-x via pen pointer -> stage zero-x switches to attack & mirrored stays true
    ;(h.findChip('zero-x')!.element.props.onPointerEnter as (e: { pointerType: string }) => void)({ pointerType: 'pen' })
    h.render()
    const zeroXStage = h.findFighter('zero-x')!
    expect(zeroXStage.element.props['data-pose']).toBe('attack')
    expect(zeroXStage.element.props['data-mirrored']).toBe('true')
    expect(zeroXStage.element.props['data-active']).toBe('true')
    const zeroXNpText = textOf(h.findNameplate()!.element)
    expect(zeroXNpText).toContain('零号机')
    expect(zeroXNpText).toContain(CHARACTERS['zero-x'].title)
    expect(zeroXNpText).toContain(`必杀：${CHARACTERS['zero-x'].skill}`)
    expect(zeroXNpText).toContain(CHARACTERS['zero-x'].intro)
    expect(zeroXNpText).not.toMatch(LEGACY_ENGLISH_FIGHTER_RE)

    h.unmount()
  })

  test('clicking a fighter or chip triggers 800ms ult pose + ult quote, resets cleanly on rapid re-clicks, switching fighters, and unmount', () => {
    const onPreviewUltSfx = vi.fn()
    const h = createHarness({ onPreviewUltSfx, muted: false })

    expect(HOME_ULT_PREVIEW_MS).toBeGreaterThanOrEqual(750)
    expect(HOME_ULT_PREVIEW_MS).toBeLessThanOrEqual(850)

    // Click aegis chip -> ult pose + ult quote + preview SFX
    ;(h.findChip('aegis')!.element.props.onClick as () => void)()
    h.render()

    expect(onPreviewUltSfx).toHaveBeenCalledTimes(1)
    const aegisStage = h.findFighter('aegis')!
    expect(aegisStage.element.props['data-pose']).toBe('ult')
    expect(aegisStage.element.props['data-ult']).toBe('true')
    expect(aegisStage.element.props['data-mirrored']).toBe('true')
    expect(walk([aegisStage], (n) => n.tagName === 'img')[0]?.element.props.src).toBe(spriteUrl('aegis', 'ult'))

    const ultNpText = textOf(h.findNameplate()!.element)
    expect(ultNpText).toContain(CHARACTERS.aegis.quote)
    expect(ultNpText).not.toContain(CHARACTERS.aegis.intro)
    expect(ultNpText).toContain('必杀姿态预览中')

    // Rapid second click at 500ms must clear old timer so ult stays active at 900ms (400ms after 2nd click)
    vi.advanceTimersByTime(500)
    ;(h.findFighter('aegis')!.element.props.onClick as () => void)()
    h.render()
    expect(onPreviewUltSfx).toHaveBeenCalledTimes(2)

    vi.advanceTimersByTime(400)
    h.render()
    expect(h.findFighter('aegis')!.element.props['data-pose']).toBe('ult')

    // After full 800ms from 2nd click, auto-restores to idle
    vi.advanceTimersByTime(400)
    h.render()
    expect(h.findFighter('aegis')!.element.props['data-pose']).toBe('idle')
    expect(h.findNameplate()).toBeUndefined()

    // Click gale then immediately hover ignis with mouse -> clears gale ult timer and switches cleanly to ignis attack
    ;(h.findFighter('gale')!.element.props.onClick as () => void)()
    h.render()
    expect(h.findFighter('gale')!.element.props['data-pose']).toBe('ult')
    ;(h.findFighter('ignis')!.element.props.onPointerEnter as (e: { pointerType: string }) => void)({ pointerType: 'mouse' })
    h.render()
    expect(h.findFighter('gale')!.element.props['data-pose']).toBe('idle')
    expect(h.findFighter('ignis')!.element.props['data-pose']).toBe('attack')

    // Muted state must suppress preview SFX
    h.render({ muted: true })
    const callsBeforeMuted = onPreviewUltSfx.mock.calls.length
    ;(h.findFighter('spark')!.element.props.onClick as () => void)()
    h.render()
    expect(onPreviewUltSfx).toHaveBeenCalledTimes(callsBeforeMuted)
    expect(h.findFighter('spark')!.element.props['data-pose']).toBe('ult')

    // Unmount while ult timer is pending -> clears timer without error
    h.unmount()
    vi.advanceTimersByTime(2000)
  })

  test('touch taps on stage fighters and roster chips never cause sticky hover after 800ms ult ends, while keyboard focus/blur highlights accessibly', () => {
    const keydownListeners: Array<() => void> = []
    vi.stubGlobal('window', {
      addEventListener: (type: string, cb: () => void) => {
        if (type === 'keydown') keydownListeners.push(cb)
      },
      removeEventListener: vi.fn(),
    })

    const h = createHarness()

    const assertAllIdleClean = () => {
      for (const spec of HOME_STAGE_FIGHTERS) {
        const btn = h.findFighter(spec.id)!
        expect(btn.element.props['data-pose'], `${spec.id} should return to idle`).toBe('idle')
        expect(btn.element.props['data-active'], `${spec.id} should not stay active`).toBe('false')
        expect(btn.element.props['data-dimmed'], `${spec.id} should not stay dimmed`).toBe('false')
        expect(h.findChip(spec.id)?.element.props['data-active']).toBe('false')
      }
      expect(h.findNameplate()).toBeUndefined()
    }

    // 1. Touch tap sequence on stage fighter (astra): pointerEnter(touch) + pointerDown(touch) + focus + click
    const astraBtn = h.findFighter('astra')!
    ;(astraBtn.element.props.onPointerEnter as (e: { pointerType: string }) => void)({ pointerType: 'touch' })
    ;(astraBtn.element.props.onPointerDown as (e: { pointerType: string }) => void)({ pointerType: 'touch' })
    ;(astraBtn.element.props.onFocus as (e: { currentTarget: { matches: () => boolean } }) => void)({
      currentTarget: { matches: () => false },
    })
    h.render()
    // Touch pointerEnter + touch focus must NOT enter sticky attack state before click
    expect(h.findFighter('astra')!.element.props['data-pose']).toBe('idle')

    ;(h.findFighter('astra')!.element.props.onClick as () => void)()
    h.render()
    expect(h.findFighter('astra')!.element.props['data-pose']).toBe('ult')
    expect(textOf(h.findNameplate()!.element)).toContain(CHARACTERS.astra.quote)

    // After 800ms ult expires, ALL 6 fighters cleanly return to idle, 0 dimmed, nameplate gone
    vi.advanceTimersByTime(HOME_ULT_PREVIEW_MS)
    h.render()
    assertAllIdleClean()

    // 2. Touch tap sequence on bottom roster chip (gale), even if focus matches(':focus-visible') returns true
    const galeChip = h.findChip('gale')!
    ;(galeChip.element.props.onPointerEnter as (e: { pointerType: string }) => void)({ pointerType: 'touch' })
    ;(galeChip.element.props.onPointerDown as (e: { pointerType: string }) => void)({ pointerType: 'touch' })
    ;(galeChip.element.props.onFocus as (e: { currentTarget: { matches: () => boolean } }) => void)({
      currentTarget: { matches: () => true },
    })
    ;(galeChip.element.props.onClick as () => void)()
    h.render()
    expect(h.findFighter('gale')!.element.props['data-pose']).toBe('ult')
    expect(h.findFighter('astra')!.element.props['data-dimmed']).toBe('true')

    vi.advanceTimersByTime(HOME_ULT_PREVIEW_MS)
    h.render()
    assertAllIdleClean()

    // 3. Keyboard Tab navigation (keydown resets pointer guard) -> focus-visible highlights & blur clears
    for (const cb of keydownListeners) cb()
    const ignisBtn = h.findFighter('ignis')!
    ;(ignisBtn.element.props.onFocus as (e: { currentTarget: { matches: (sel: string) => boolean } }) => void)({
      currentTarget: { matches: (sel: string) => sel === ':focus-visible' },
    })
    h.render()
    expect(h.findFighter('ignis')!.element.props['data-pose']).toBe('attack')
    expect(h.findFighter('astra')!.element.props['data-dimmed']).toBe('true')
    expect(textOf(h.findNameplate()!.element)).toContain(CHARACTERS.ignis.intro)

    ;(h.findFighter('ignis')!.element.props.onBlur as () => void)()
    h.render()
    assertAllIdleClean()

    // 4. Safe fallback if :focus-visible throws in a legacy selector engine (still works for keyboard focus)
    const sparkChip = h.findChip('spark')!
    ;(sparkChip.element.props.onFocus as (e: { currentTarget: { matches: () => boolean } }) => void)({
      currentTarget: {
        matches: () => {
          throw new SyntaxError('Unsupported pseudo-class')
        },
      },
    })
    h.render()
    expect(h.findFighter('spark')!.element.props['data-pose']).toBe('attack')
    ;(h.findChip('spark')!.element.props.onBlur as () => void)()
    h.render()
    assertAllIdleClean()

    h.unmount()
  })

  test('hovering kinetic logo with mouse increments glint nonce (touch ignored) and mount prewarms all 12 attack/ult sprites asynchronously', () => {
    const loadedSrcs: string[] = []
    class FakeImage {
      decoding = ''
      private _src = ''
      get src() { return this._src }
      set src(val: string) {
        this._src = val
        loadedSrcs.push(val)
      }
    }
    vi.stubGlobal('Image', FakeImage)

    const h = createHarness()
    // Before idle timer fires, nothing preloaded synchronously
    expect(loadedSrcs).toHaveLength(0)

    vi.advanceTimersByTime(200)
    expect(loadedSrcs).toHaveLength(12)
    for (const spec of HOME_STAGE_FIGHTERS) {
      expect(loadedSrcs).toContain(spriteUrl(spec.id, 'attack'))
      expect(loadedSrcs).toContain(spriteUrl(spec.id, 'ult'))
    }

    // Touch pointerEnter on logo is ignored; mouse pointerEnter triggers instant blade glint
    const lockupBefore = h.findAll((n) => n.className.includes('hero-logo-lockup'))[0]!
    expect(lockupBefore.element.props['data-glint-nonce']).toBe(0)
    ;(lockupBefore.element.props.onPointerEnter as (e: { pointerType: string }) => void)({ pointerType: 'touch' })
    h.render()
    expect(h.findAll((n) => n.className.includes('hero-logo-lockup'))[0]!.element.props['data-glint-nonce']).toBe(0)

    ;(lockupBefore.element.props.onPointerEnter as (e: { pointerType: string }) => void)({ pointerType: 'mouse' })
    h.render()
    const lockupAfter = h.findAll((n) => n.className.includes('hero-logo-lockup'))[0]!
    expect(lockupAfter.element.props['data-glint-nonce']).toBe(1)
    expect(h.findAll((n) => n.className.includes('hero-blade-sweep-instant'))).toHaveLength(1)

    // Pose helper sanity
    expect(resolveHomeFighterPose('astra', null, null)).toBe('idle')
    expect(resolveHomeFighterPose('astra', 'astra', null)).toBe('attack')
    expect(resolveHomeFighterPose('astra', 'astra', 'astra')).toBe('ult')
    expect(resolveHomeFighterPose('astra', 'gale', 'astra')).toBe('ult')
    expect(resolveHomeFighterPose('gale', 'gale', 'astra')).toBe('idle')

    h.unmount()
  })

  test('renders compact perfMode toggle button in topbar and switches label cleanly between standard and lite', () => {
    const onTogglePerfMode = vi.fn()
    const h = createHarness({ perfMode: 'standard', onTogglePerfMode })
    const btnStd = h.findAll((n) => n.tagName === 'button' && n.element.props['data-perf-mode'] === 'standard')[0]
    expect(btnStd).toBeDefined()
    expect(textOf(btnStd!.element)).toContain('标准画质')
    expect(btnStd!.element.props['aria-pressed']).toBe(false)
    ;(btnStd!.element.props.onClick as () => void)()
    expect(onTogglePerfMode).toHaveBeenCalledTimes(1)

    h.render({ perfMode: 'lite', onTogglePerfMode })
    const btnLite = h.findAll((n) => n.tagName === 'button' && n.element.props['data-perf-mode'] === 'lite')[0]
    expect(btnLite).toBeDefined()
    expect(textOf(btnLite!.element)).toContain('流畅省电')
    expect(btnLite!.element.props['aria-pressed']).toBe(true)

    h.unmount()
  })
})
