import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { ReactElement, ReactNode } from 'react'
import { isValidElement } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { HP_OPTIONS, MISTAKE_HEAL_OPTIONS, QUESTION_MS_OPTIONS, ROUND_MS_OPTIONS } from '../src/config/tuning'
import { CHARACTERS, spriteUrl } from '../src/data/characters'
import { CHARACTER_IDS } from '../src/engine/battleTypes'
import type { BankSnapshot, BattleMode, CharacterId, Side } from '../src/engine/battleTypes'
import { defaultPreferences } from '../src/storage/bankStore'
import type { Preferences } from '../src/storage/bankStore'
import {
  LOBBY_ATTACK_FLASH_MS,
  LOBBY_SPRITE_METRICS,
  analyzeCustomRules,
  formatAudioSummary,
  formatMultiplierInfo,
  getLobbyBenchFormation,
  shouldMirrorLobbyFighter,
} from '../src/pages/lobbyStageModel'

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

import { LobbyPage } from '../src/pages/LobbyPage'
import type { LobbyPageProps } from '../src/pages/LobbyPage'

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

function makeCustomBank(id: string, name: string, activeCount = 4, category?: string): BankSnapshot {
  const questions = Array.from({ length: 4 }, (_, idx) => ({
    id: `${id}-q${idx + 1}`,
    stem: `${idx + 1}+${idx + 1}`,
    options: ['1', '2', '3', '4'] as readonly [string, string, string, string],
    answer: 1 as const,
    difficulty: 'easy' as const,
    disabled: idx >= activeCount ? true : undefined,
  }))
  return {
    id,
    name,
    language: 'zh',
    createdAt: 1,
    ...(category ? { category } : {}),
    questions,
  }
}

function createHarness(overrides: Partial<LobbyPageProps> = {}) {
  hookState.slots = []
  hookState.cursor = 0
  hookState.pendingEffects = []
  hookState.cleanups = []

  let currentMode: BattleMode = overrides.mode ?? 'PVP'
  let currentPrefs: Preferences = overrides.preferences ?? defaultPreferences()

  const onChangeMode = vi.fn((next: BattleMode) => {
    currentMode = next
  })
  const onUpdatePreferences = vi.fn((updater: (curr: Preferences) => Preferences) => {
    currentPrefs = updater(currentPrefs)
  })
  const onBackHome = vi.fn()
  const onOpenBankManager = vi.fn()
  const onStartBattle = vi.fn()
  const onToggleMute = vi.fn()

  const props: LobbyPageProps = {
    mode: currentMode,
    onChangeMode,
    preferences: currentPrefs,
    onUpdatePreferences,
    customBanks: [],
    categories: [],
    muted: false,
    onToggleMute,
    onBackHome,
    onOpenBankManager,
    onStartBattle,
    ...overrides,
  }

  let currentTree: TreeNode[] = []

  const render = (nextOverrides?: Partial<LobbyPageProps>) => {
    if (nextOverrides) Object.assign(props, nextOverrides)
    props.mode = nextOverrides?.mode ?? currentMode
    props.preferences = nextOverrides?.preferences ?? currentPrefs
    hookState.cursor = 0
    hookState.pendingEffects = []
    const rootEl = LobbyPage(props)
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
  const findHero = (side: Side) =>
    findAll((n) => n.className.split(/\s+/).includes('lobby-hero-slot') && n.element.props['data-side'] === side)[0]
  const findBench = (side: Side, id?: CharacterId) =>
    findAll(
      (n) =>
        n.tagName === 'button' &&
        n.className.split(/\s+/).includes('lobby-bench-fighter') &&
        n.element.props['data-side'] === side &&
        (id === undefined || n.element.props['data-fighter-id'] === id),
    )

  render()

  return {
    props,
    getMode: () => currentMode,
    getPrefs: () => currentPrefs,
    onChangeMode,
    onUpdatePreferences,
    onOpenBankManager,
    onStartBattle,
    render,
    unmount,
    findAll,
    findHero,
    findBench,
    getTree: () => currentTree,
  }
}

const LEGACY_ENGLISH_FIGHTER_RE = /\b(ASTRA|GALE|IGNIS|AEGIS|ZERO-X|SPARK)\b/i

describe('LobbyPage 2.0 (v1.9.0) visual stage, multiplier popover & rules modal', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  test('verifies all 6 fighters facing & foot anchor metrics directly against sprite-metrics.json', () => {
    const metricsRaw = readFileSync(
      resolve(process.cwd(), 'public/assets/characters/sprite-metrics.json'),
      'utf8',
    )
    const metrics = JSON.parse(metricsRaw) as {
      characters: Record<
        CharacterId,
        {
          nativeFacingRight: boolean
          poses: Record<'idle' | 'attack', { anchorY: number; scaleCorrection: number }>
        }
      >
    }

    for (const id of CHARACTER_IDS) {
      const entry = metrics.characters[id]
      const mirrorP1 = shouldMirrorLobbyFighter(id, 'P1')
      const mirrorP2 = shouldMirrorLobbyFighter(id, 'P2')
      // Left squad (P1) must face right; right squad (P2) must face left
      expect(mirrorP1 ? !entry.nativeFacingRight : entry.nativeFacingRight, `${id} P1 must face right`).toBe(true)
      expect(mirrorP2 ? !entry.nativeFacingRight : entry.nativeFacingRight, `${id} P2 must face left`).toBe(false)

      // Foot baseline metrics must stay locked to sprite-metrics.json
      expect(LOBBY_SPRITE_METRICS[id].idle.anchorY).toBeCloseTo(entry.poses.idle.anchorY, 4)
      expect(LOBBY_SPRITE_METRICS[id].attack.anchorY).toBeCloseTo(entry.poses.attack.anchorY, 4)
      expect(LOBBY_SPRITE_METRICS[id].attack.scaleCorrection).toBeCloseTo(entry.poses.attack.scaleCorrection, 3)

      // Bench formation always yields 3 top + 2 bottom, never duplicating selected hero
      for (const side of ['P1', 'P2'] as const) {
        const formation = getLobbyBenchFormation(side, id)
        expect(formation.topRow).toHaveLength(3)
        expect(formation.bottomRow).toHaveLength(2)
        const combined = [...formation.topRow, ...formation.bottomRow]
        expect(combined).not.toContain(id)
        expect(new Set(combined).size).toBe(5)
      }
    }
  })

  test('supports PVP / PVE mode switching with compact 3-tier AI pills in PVE header and zero dev-spec copy', () => {
    const h = createHarness({ mode: 'PVP' })
    const pvpText = h.getTree().map((n) => textOf(n.element)).join('')

    expect(pvpText).toContain('P1 阵营 · 左侧出战')
    expect(pvpText).toContain('P2 阵营 · 右侧出战')
    expect(pvpText).not.toContain('1440×900')
    expect(pvpText).not.toContain('1280×720')
    expect(pvpText).not.toContain('一屏零滚动')
    expect(h.findAll((n) => Boolean(n.element.props['data-ai-diff']))).toHaveLength(0)

    // Switch to PVE via mode tab
    const pveTab = h.findAll((n) => n.tagName === 'button' && n.element.props.role === 'tab' && textOf(n.element).includes('PVE'))[0]!
    ;(pveTab.element.props.onClick as () => void)()
    h.render()
    expect(h.getMode()).toBe('PVE')

    const aiPills = h.findAll((n) => n.tagName === 'button' && Boolean(n.element.props['data-ai-diff']))
    expect(aiPills).toHaveLength(3)
    expect(aiPills.map((p) => textOf(p.element))).toEqual(['新手 · 稳健', '进阶 · 均势', '宗师 · 高压'])
    expect(aiPills[1]!.element.props['aria-pressed']).toBe(true)

    // Switch AI difficulty to hard
    ;(aiPills[2]!.element.props.onClick as () => void)()
    h.render()
    expect(h.getPrefs().aiDifficulty).toBe('hard')
    expect(h.findAll((n) => n.element.props['data-ai-diff'] === 'hard')[0]!.element.props['aria-pressed']).toBe(true)

    h.unmount()
  })

  test('direct-tap bench selection updates pure-Chinese nameplate, flashes attack.webp for 500ms, handles rapid clicks/unmount, and respects prefers-reduced-motion & touch anti-sticky hover', () => {
    const h = createHarness()

    // Initial P1 hero is astra, 5 bench fighters (3 top + 2 bottom)
    expect(h.findHero('P1')!.element.props['data-fighter-id']).toBe('astra')
    expect(h.findHero('P1')!.element.props['data-pose']).toBe('idle')
    expect(h.findBench('P1')).toHaveLength(5)
    expect(h.findBench('P2')).toHaveLength(5)

    // Nameplates are pure Chinese with zero English fighter suffixes
    const nameplates = h.findAll((n) => n.className.split(/\s+/).includes('lobby-hero-nameplate'))
    expect(nameplates).toHaveLength(2)
    for (const np of nameplates) {
      expect(textOf(np.element)).not.toMatch(LEGACY_ENGLISH_FIGHTER_RE)
    }

    // Touch pointerEnter on bench fighter must NOT trigger sticky hover; mouse pointerEnter does
    const p1GaleBench = h.findBench('P1', 'gale')[0]!
    ;(p1GaleBench.element.props.onPointerEnter as (e: { pointerType: string }) => void)({ pointerType: 'touch' })
    h.render()
    expect(h.findBench('P1', 'gale')[0]!.element.props['data-hovered']).toBe('false')

    ;(h.findBench('P1', 'gale')[0]!.element.props.onPointerEnter as (e: { pointerType: string }) => void)({ pointerType: 'mouse' })
    h.render()
    expect(h.findBench('P1', 'gale')[0]!.element.props['data-hovered']).toBe('true')

    // Click P1 gale -> switches hero to gale with attack.webp flash
    expect(LOBBY_ATTACK_FLASH_MS).toBeGreaterThanOrEqual(450)
    expect(LOBBY_ATTACK_FLASH_MS).toBeLessThanOrEqual(550)
    ;(h.findBench('P1', 'gale')[0]!.element.props.onClick as () => void)()
    h.render()

    const p1HeroGale = h.findHero('P1')!
    expect(p1HeroGale.element.props['data-fighter-id']).toBe('gale')
    expect(p1HeroGale.element.props['data-pose']).toBe('attack')
    expect(walk([p1HeroGale], (n) => n.tagName === 'img')[0]!.element.props.src).toBe(spriteUrl('gale', 'attack'))
    const p1NpText = textOf(walk([p1HeroGale], (n) => n.className.includes('lobby-hero-nameplate'))[0]!.element)
    expect(p1NpText).toContain(CHARACTERS.gale.name)
    expect(p1NpText).toContain(CHARACTERS.gale.title)
    expect(p1NpText).toContain(CHARACTERS.gale.skill)
    expect(p1NpText).not.toMatch(LEGACY_ENGLISH_FIGHTER_RE)

    // Rapid switch at 300ms to ignis must cancel gale timer so ignis stays in attack at 550ms
    vi.advanceTimersByTime(300)
    ;(h.findBench('P1', 'ignis')[0]!.element.props.onClick as () => void)()
    h.render()
    expect(h.findHero('P1')!.element.props['data-fighter-id']).toBe('ignis')
    expect(h.findHero('P1')!.element.props['data-pose']).toBe('attack')

    // P2 independent switch while P1 is flashing
    ;(h.findBench('P2', 'aegis')[0]!.element.props.onClick as () => void)()
    h.render()
    expect(h.findHero('P2')!.element.props['data-fighter-id']).toBe('aegis')
    expect(h.findHero('P2')!.element.props['data-pose']).toBe('attack')

    vi.advanceTimersByTime(250)
    h.render()
    // 250ms after ignis/aegis clicks -> still in attack
    expect(h.findHero('P1')!.element.props['data-pose']).toBe('attack')
    expect(h.findHero('P2')!.element.props['data-pose']).toBe('attack')

    // After full 500ms -> both return cleanly to idle.webp
    vi.advanceTimersByTime(250)
    h.render()
    expect(h.findHero('P1')!.element.props['data-pose']).toBe('idle')
    expect(h.findHero('P2')!.element.props['data-pose']).toBe('idle')
    expect(walk([h.findHero('P1')!], (n) => n.tagName === 'img')[0]!.element.props.src).toBe(spriteUrl('ignis', 'idle'))

    // prefers-reduced-motion: reduce -> direct static idle switch with zero attack flash
    vi.stubGlobal('window', {
      matchMedia: (q: string) => ({ matches: q.includes('prefers-reduced-motion') }),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })
    ;(h.findBench('P1', 'zero-x')[0]!.element.props.onClick as () => void)()
    h.render()
    expect(h.findHero('P1')!.element.props['data-fighter-id']).toBe('zero-x')
    expect(h.findHero('P1')!.element.props['data-pose']).toBe('idle')
    expect(walk([h.findHero('P1')!], (n) => n.tagName === 'img')[0]!.element.props.src).toBe(spriteUrl('zero-x', 'idle'))

    // Unmount with pending timer cleans up safely
    vi.unstubAllGlobals()
    ;(h.findBench('P1', 'astra')[0]!.element.props.onClick as () => void)()
    h.render()
    h.unmount()
    vi.advanceTimersByTime(1000)
  })

  test('multiplier segmented controls, floating popover stepping/slider/presets, P1/P2 mutual exclusion, outside click & Esc dismiss, and 1.0x default reset', () => {
    const docListeners: Record<string, Array<(e: unknown) => void>> = {}
    const winListeners: Record<string, Array<(e: unknown) => void>> = {}
    vi.stubGlobal('document', {
      addEventListener: (type: string, cb: (e: unknown) => void) => {
        ;(docListeners[type] ??= []).push(cb)
      },
      removeEventListener: (type: string, cb: (e: unknown) => void) => {
        docListeners[type] = (docListeners[type] ?? []).filter((fn) => fn !== cb)
      },
    })
    vi.stubGlobal('window', {
      addEventListener: (type: string, cb: (e: unknown) => void) => {
        ;(winListeners[type] ??= []).push(cb)
      },
      removeEventListener: (type: string, cb: (e: unknown) => void) => {
        winListeners[type] = (winListeners[type] ?? []).filter((fn) => fn !== cb)
      },
    })

    // Start in PVE where defaults are 1.0x / 1.0x
    const h = createHarness({ mode: 'PVE' })
    const p1Def = () => h.findAll((n) => n.element.props['data-mult-default'] === 'P1')[0]!
    const p1Cust = () => h.findAll((n) => n.element.props['data-mult-custom'] === 'P1')[0]!
    const p2Cust = () => h.findAll((n) => n.element.props['data-mult-custom'] === 'P2')[0]!
    const popovers = () => h.findAll((n) => n.className.split(/\s+/).includes('lobby-mult-popover'))

    expect(p1Def().element.props['aria-pressed']).toBe(true)
    expect(textOf(p1Cust().element)).toBe('自定义')
    expect(popovers()).toHaveLength(0)

    // Open P1 popover
    ;(p1Cust().element.props.onClick as () => void)()
    h.render()
    expect(popovers()).toHaveLength(1)
    expect(popovers()[0]!.element.props['data-side']).toBe('P1')
    expect(textOf(popovers()[0]!.element)).toContain('1.0x · 标准伤害')

    // Click '+' step button -> 1.1x (+10% 伤害)
    const incBtn = walk([popovers()[0]!], (n) => n.element.props['data-step'] === 'inc')[0]!
    ;(incBtn.element.props.onClick as () => void)()
    h.render()
    expect(h.getPrefs().picks.PVE.P1.damageTenths).toBe(11)
    expect(textOf(p1Cust().element)).toBe('1.1x · 自定义 ▾')
    expect(textOf(popovers()[0]!.element)).toContain('+10% 伤害')

    // Range slider to 20 (2.0x) disables '+' button
    const slider = walk([popovers()[0]!], (n) => n.tagName === 'input' && n.element.props.type === 'range')[0]!
    ;(slider.element.props.onChange as (e: { currentTarget: { valueAsNumber: number } }) => void)({
      currentTarget: { valueAsNumber: 20 },
    })
    h.render()
    expect(h.getPrefs().picks.PVE.P1.damageTenths).toBe(20)
    expect(walk([popovers()[0]!], (n) => n.element.props['data-step'] === 'inc')[0]!.element.props.disabled).toBe(true)

    // Range slider to 5 (0.5x) disables '−' button
    ;(walk([popovers()[0]!], (n) => n.tagName === 'input')[0]!.element.props.onChange as (e: { currentTarget: { valueAsNumber: number } }) => void)({
      currentTarget: { valueAsNumber: 5 },
    })
    h.render()
    expect(h.getPrefs().picks.PVE.P1.damageTenths).toBe(5)
    expect(walk([popovers()[0]!], (n) => n.element.props['data-step'] === 'dec')[0]!.element.props.disabled).toBe(true)

    // Apply cross-grade preset 1.7x vs 0.7x -> sets BOTH P1 and P2
    const preset17 = walk([popovers()[0]!], (n) => n.element.props['data-preset'] === '17-7')[0]!
    ;(preset17.element.props.onClick as () => void)()
    h.render()
    expect(h.getPrefs().picks.PVE.P1.damageTenths).toBe(17)
    expect(h.getPrefs().picks.PVE.P2.damageTenths).toBe(7)
    expect(textOf(p1Cust().element)).toBe('1.7x · 自定义 ▾')
    expect(textOf(p2Cust().element)).toBe('0.7x · 自定义 ▾')

    // Mutual exclusion: opening P2 popover automatically closes P1 popover
    ;(p2Cust().element.props.onClick as () => void)()
    h.render()
    expect(popovers()).toHaveLength(1)
    expect(popovers()[0]!.element.props['data-side']).toBe('P2')
    expect(textOf(popovers()[0]!.element)).toContain('-30% 伤害')

    // Escape closes open popover
    for (const cb of winListeners.keydown ?? []) cb({ key: 'Escape', preventDefault: vi.fn() })
    h.render()
    expect(popovers()).toHaveLength(0)

    // Reopen P1 popover and click outside -> closes popover
    ;(p1Cust().element.props.onClick as () => void)()
    h.render()
    expect(popovers()).toHaveLength(1)
    for (const cb of docListeners.pointerdown ?? []) cb({ target: {} })
    h.render()
    expect(popovers()).toHaveLength(0)

    // Clicking '1.0x 默认' resets P1 back to 10 (1.0x)
    ;(p1Def().element.props.onClick as () => void)()
    h.render()
    expect(h.getPrefs().picks.PVE.P1.damageTenths).toBe(10)
    expect(p1Def().element.props['aria-pressed']).toBe(true)
    expect(textOf(p1Cust().element)).toBe('自定义')

    // Helper sanity
    expect(formatMultiplierInfo(10, 'P1').badgeText).toBe('标准伤害')
    expect(formatMultiplierInfo(13, 'P1').badgeText).toBe('+30% 伤害')
    expect(formatMultiplierInfo(8, 'P2').badgeText).toBe('-20% 伤害')

    h.unmount()
  })

  test('explicit rules summary bar reflects all 6 values live, shows gold dot when non-default, and rules modal exposes all 6 groups (4 HP + 5 audio) with reset & close', () => {
    const winListeners: Record<string, Array<(e: unknown) => void>> = {}
    vi.stubGlobal('window', {
      addEventListener: (type: string, cb: (e: unknown) => void) => {
        ;(winListeners[type] ??= []).push(cb)
      },
      removeEventListener: (type: string, cb: (e: unknown) => void) => {
        winListeners[type] = (winListeners[type] ?? []).filter((fn) => fn !== cb)
      },
    })

    const h = createHarness()
    const chipText = (key: string) =>
      textOf(h.findAll((n) => n.element.props['data-rule-chip'] === key)[0]!.element)
    const adjustBtn = () =>
      h.findAll((n) => n.tagName === 'button' && n.className.split(/\s+/).includes('lobby-adjust-rules-btn'))[0]!

    // Default 6 chips
    expect(chipText('format')).toContain('BO1 一局胜负')
    expect(chipText('hp')).toContain('1000 HP')
    expect(chipText('round')).toContain('90s')
    expect(chipText('question')).toContain('关')
    expect(chipText('heal')).toContain('+65 HP')
    expect(chipText('audio')).toContain('开')
    expect(adjustBtn().element.props['data-modified']).toBe('false')
    expect(walk([adjustBtn()], (n) => n.className.includes('rules-modified-dot'))).toHaveLength(0)

    // Open rules modal
    ;(adjustBtn().element.props.onClick as () => void)()
    h.render()

    const dialog = () => h.findAll((n) => n.element.props.role === 'dialog' && n.element.props['aria-modal'] === 'true')[0]
    expect(dialog()).toBeDefined()
    const modalText = textOf(dialog()!.element)

    // All 4 HP options, 4 round options, 3 question options, 5 heal options, 5 audio switches
    for (const hp of HP_OPTIONS) expect(modalText).toContain(`${hp} HP`)
    for (const ms of ROUND_MS_OPTIONS) expect(modalText).toContain(ms === null ? '无限血战' : `${ms / 1000}s`)
    for (const ms of QUESTION_MS_OPTIONS) expect(modalText).toContain(ms === null ? '关闭' : `${ms / 1000}s`)
    for (const heal of MISTAKE_HEAL_OPTIONS) expect(modalText).toContain(heal === 0 ? '0' : `+${heal}`)

    const audioChecks = walk([dialog()!], (n) => n.tagName === 'input' && n.element.props.type === 'checkbox')
    expect(audioChecks).toHaveLength(5)
    expect(modalText).toContain('BGM')
    expect(modalText).toContain('街机音效')
    expect(modalText).toContain('配音播报')
    expect(modalText).toContain('EN 朗读')
    expect(modalText).toContain('英文自动朗读')
    expect(modalText).toContain('当前均为默认规则')

    // Reset button is disabled when all defaults
    const resetBtn = () =>
      walk([dialog()!], (n) => n.tagName === 'button' && n.className.includes('lobby-rules-reset-btn'))[0]!
    expect(resetBtn().element.props.disabled).toBe(true)

    // Select BO3, 600 HP, 无限血战, 15s question, 0 heal, toggle autoRead ON & bgm OFF
    const findOpt = (label: string) =>
      walk([dialog()!], (n) => n.tagName === 'button' && textOf(n.element).includes(label))[0]!
    ;(findOpt('BO3 · 三局两胜').element.props.onClick as () => void)()
    ;(findOpt('600 HP').element.props.onClick as () => void)()
    ;(findOpt('无限血战').element.props.onClick as () => void)()
    ;(findOpt('15s').element.props.onClick as () => void)()
    const zeroHealBtn = walk([dialog()!], (n) => n.tagName === 'button' && textOf(n.element) === '0')[0]!
    ;(zeroHealBtn.element.props.onClick as () => void)()

    const autoReadLabel = walk([dialog()!], (n) => n.element.props['data-audio-key'] === 'autoRead')[0]!
    const autoReadInput = walk([autoReadLabel], (n) => n.tagName === 'input')[0]!
    ;(autoReadInput.element.props.onChange as (e: { currentTarget: { checked: boolean } }) => void)({
      currentTarget: { checked: true },
    })
    const bgmLabel = walk([dialog()!], (n) => n.element.props['data-audio-key'] === 'bgm')[0]!
    const bgmInput = walk([bgmLabel], (n) => n.tagName === 'input')[0]!
    ;(bgmInput.element.props.onChange as (e: { currentTarget: { checked: boolean } }) => void)({
      currentTarget: { checked: false },
    })
    h.render()

    // Live summary bar & gold modified indicator dot updated immediately
    expect(chipText('format')).toContain('BO3 三局两胜')
    expect(chipText('hp')).toContain('600 HP')
    expect(chipText('round')).toContain('无限')
    expect(chipText('question')).toContain('15s')
    expect(chipText('heal')).toContain('关闭')
    expect(chipText('audio')).toContain('3/4 开 · 自动朗读')
    expect(adjustBtn().element.props['data-modified']).toBe('true')
    expect(walk([adjustBtn()], (n) => n.className.includes('rules-modified-dot'))).toHaveLength(1)
    expect(textOf(dialog()!.element)).toContain('已自定义 7 项')
    expect(resetBtn().element.props.disabled).toBe(false)

    // Reset all defaults restores all 6 groups & hides gold dot
    ;(resetBtn().element.props.onClick as () => void)()
    h.render()
    expect(adjustBtn().element.props['data-modified']).toBe('false')
    expect(chipText('format')).toContain('BO1 一局胜负')
    expect(chipText('hp')).toContain('1000 HP')
    expect(chipText('audio')).toContain('开')
    expect(textOf(dialog()!.element)).toContain('当前均为默认规则')

    // Esc closes modal
    for (const cb of winListeners.keydown ?? []) cb({ key: 'Escape', preventDefault: vi.fn() })
    h.render()
    expect(dialog()).toBeUndefined()

    // Reopen & backdrop click closes modal
    ;(adjustBtn().element.props.onClick as () => void)()
    h.render()
    expect(dialog()).toBeDefined()
    const backdrop = h.findAll((n) => n.element.props['data-testid'] === 'rules-modal-backdrop')[0]!
    const fakeTarget = {}
    ;(backdrop.element.props.onClick as (e: { target: unknown; currentTarget: unknown }) => void)({
      target: fakeTarget,
      currentTarget: fakeTarget,
    })
    h.render()
    expect(dialog()).toBeUndefined()

    // Pure helpers sanity
    expect(formatAudioSummary({ bgm: false, sfx: false, voice: false, en: false, autoRead: false }).shortText).toBe('全关')
    expect(analyzeCustomRules(h.getPrefs().rules, h.getPrefs().audio).hasCustom).toBe(false)

    h.unmount()
  })

  test('blocks start with precise alert when bank has fewer than 4 active questions and preserves 3-level optgroups + sync banks', () => {
    const lowBank = makeCustomBank('low-bank', '残缺自建库', 3, '数学')
    const uncatBank = makeCustomBank('uncat-bank', '未分类库', 4)
    const prefs = defaultPreferences()
    const customPrefs: Preferences = {
      ...prefs,
      picks: {
        ...prefs.picks,
        PVP: {
          ...prefs.picks.PVP,
          P1: { ...prefs.picks.PVP.P1, bankId: 'low-bank' },
        },
      },
    }

    const h = createHarness({
      mode: 'PVP',
      preferences: customPrefs,
      customBanks: [lowBank, uncatBank],
      categories: ['数学'],
    })

    // 3 optgroup levels on P1 select (builtin + 数学 + uncategorized)
    const p1Select = h.findAll((n) => n.tagName === 'select' && n.element.props.id === 'bank-select-P1')[0]!
    const optgroups = walk([p1Select], (n) => n.tagName === 'optgroup')
    expect(optgroups).toHaveLength(3)
    expect(optgroups[0]!.element.props.label).toContain('内置演示题库')
    expect(optgroups[1]!.element.props.label).toContain('数学')
    expect(optgroups[2]!.element.props.label).toContain('未分类')

    // Alert rendered & start button disabled
    const alerts = h.findAll((n) => n.element.props.role === 'alert')
    expect(alerts).toHaveLength(1)
    expect(textOf(alerts[0]!.element)).toContain('有效启用题目不足 4 题（当前 3 题）')

    const startBtn = h.findAll((n) => n.tagName === 'button' && n.className.includes('start-fight-btn'))[0]!
    expect(startBtn.element.props.disabled).toBe(true)

    // Clicking '去题库中心' triggers onOpenBankManager
    const gotoBtn = walk([alerts[0]!], (n) => n.tagName === 'button')[0]!
    ;(gotoBtn.element.props.onClick as () => void)()
    expect(h.onOpenBankManager).toHaveBeenCalledTimes(1)

    // Switch P1 to valid uncatBank, sync both banks, and verify start enabled
    ;(p1Select.element.props.onChange as (e: { currentTarget: { value: string } }) => void)({
      currentTarget: { value: 'uncat-bank' },
    })
    h.render()

    const syncBtn = h.findAll((n) => n.tagName === 'button' && n.className.includes('lobby-sync-bank-btn'))[0]!
    ;(syncBtn.element.props.onClick as () => void)()
    h.render()
    expect(h.getPrefs().picks.PVP.P2.bankId).toBe('uncat-bank')

    const startBtnReady = h.findAll((n) => n.tagName === 'button' && n.className.includes('start-fight-btn'))[0]!
    expect(startBtnReady.element.props.disabled).toBe(false)
    ;(startBtnReady.element.props.onClick as () => void)()
    expect(h.onStartBattle).toHaveBeenCalledTimes(1)

    h.unmount()
  })

  test('P2 edge cases: mode switch clears attack flash/timer/hover, popover Esc/close restores trigger focus, defaultPrevented Esc is ignored, and P1->P2 popover pointerdown+click switches in a single step', () => {
    const docListeners: Record<string, Array<(e: unknown) => void>> = {}
    const winListeners: Record<string, Array<(e: unknown) => void>> = {}
    vi.stubGlobal('document', {
      addEventListener: (type: string, cb: (e: unknown) => void) => {
        ;(docListeners[type] ??= []).push(cb)
      },
      removeEventListener: (type: string, cb: (e: unknown) => void) => {
        docListeners[type] = (docListeners[type] ?? []).filter((fn) => fn !== cb)
      },
    })
    vi.stubGlobal('window', {
      addEventListener: (type: string, cb: (e: unknown) => void) => {
        ;(winListeners[type] ??= []).push(cb)
      },
      removeEventListener: (type: string, cb: (e: unknown) => void) => {
        winListeners[type] = (winListeners[type] ?? []).filter((fn) => fn !== cb)
      },
    })

    const h = createHarness({ mode: 'PVP' })

    // 1. Trigger 500ms attack flash on P1 & hover a bench fighter, then switch PVP -> PVE within 500ms
    ;(h.findBench('P1', 'gale')[0]!.element.props.onClick as () => void)()
    h.render()
    expect(h.findHero('P1')!.element.props['data-pose']).toBe('attack')
    ;(h.findBench('P1', 'ignis')[0]!.element.props.onPointerEnter as (e: { pointerType: string }) => void)({
      pointerType: 'mouse',
    })
    h.render()
    expect(h.findBench('P1', 'ignis')[0]!.element.props['data-hovered']).toBe('true')

    const pveTab = h.findAll((n) => n.tagName === 'button' && n.element.props.role === 'tab' && textOf(n.element).includes('PVE'))[0]!
    ;(pveTab.element.props.onClick as () => void)()
    h.render()
    expect(h.getMode()).toBe('PVE')
    // Both P1 & P2 attack flash and bench hover must be immediately cleared
    expect(h.findHero('P1')!.element.props['data-pose']).toBe('idle')
    expect(h.findHero('P2')!.element.props['data-pose']).toBe('idle')
    for (const benchBtn of h.findBench('P1')) {
      expect(benchBtn.element.props['data-hovered']).toBe('false')
    }
    // Verify no stale flash timer fires later when switching back to PVP
    const pvpTab = h.findAll((n) => n.tagName === 'button' && n.element.props.role === 'tab' && textOf(n.element).includes('双人同屏 PK'))[0]!
    ;(pvpTab.element.props.onClick as () => void)()
    h.render()
    expect(h.findHero('P1')!.element.props['data-pose']).toBe('idle')
    vi.advanceTimersByTime(600)
    h.render()
    expect(h.findHero('P1')!.element.props['data-pose']).toBe('idle')

    // Wire fake trigger DOM elements via callback refs so focus() & contains() are genuinely exercised
    const p1Focus = vi.fn()
    const p2Focus = vi.fn()
    const p1TriggerEl = { focus: p1Focus, contains: (target: unknown) => target === p1TriggerEl }
    const p2TriggerEl = { focus: p2Focus, contains: (target: unknown) => target === p2TriggerEl }
    const p1Cust = () => h.findAll((n) => n.element.props['data-mult-custom'] === 'P1')[0]!
    const p2Cust = () => h.findAll((n) => n.element.props['data-mult-custom'] === 'P2')[0]!
    const popovers = () => h.findAll((n) => n.className.split(/\s+/).includes('lobby-mult-popover'))

    ;(p1Cust().element.props.ref as (el: unknown) => void)(p1TriggerEl)
    ;(p2Cust().element.props.ref as (el: unknown) => void)(p2TriggerEl)

    // 2. Open P1 popover -> defaultPrevented Escape must NOT close popover or move focus
    ;(p1Cust().element.props.onClick as () => void)()
    h.render()
    expect(popovers()).toHaveLength(1)
    expect(popovers()[0]!.element.props['data-side']).toBe('P1')

    for (const cb of winListeners.keydown ?? []) cb({ key: 'Escape', defaultPrevented: true, preventDefault: vi.fn() })
    h.render()
    expect(popovers()).toHaveLength(1)
    expect(p1Focus).not.toHaveBeenCalled()

    // 3. Normal Escape closes P1 popover and returns focus to P1 trigger button
    const escPrevent = vi.fn()
    for (const cb of winListeners.keydown ?? []) cb({ key: 'Escape', defaultPrevented: false, preventDefault: escPrevent })
    h.render()
    expect(escPrevent).toHaveBeenCalledTimes(1)
    expect(popovers()).toHaveLength(0)
    expect(p1Focus).toHaveBeenCalledTimes(1)

    // 4. Open P1 popover -> click '×' close button -> closes popover and returns focus to P1 trigger button
    ;(p1Cust().element.props.onClick as () => void)()
    h.render()
    const closeBtn = walk([popovers()[0]!], (n) => n.className.includes('lobby-pop-close'))[0]!
    ;(closeBtn.element.props.onClick as () => void)()
    h.render()
    expect(popovers()).toHaveLength(0)
    expect(p1Focus).toHaveBeenCalledTimes(2)

    // 5. Open P1 popover -> simulate pointerdown on P2 trigger button + click on P2 trigger -> single-step switch without closing flash
    ;(p1Cust().element.props.onClick as () => void)()
    h.render()
    expect(popovers()).toHaveLength(1)
    expect(popovers()[0]!.element.props['data-side']).toBe('P1')

    for (const cb of docListeners.pointerdown ?? []) cb({ target: p2TriggerEl })
    h.render()
    // P1 popover stays mounted between pointerdown and click (zero empty-flash)
    expect(popovers()).toHaveLength(1)
    expect(popovers()[0]!.element.props['data-side']).toBe('P1')

    ;(p2Cust().element.props.onClick as () => void)()
    h.render()
    expect(popovers()).toHaveLength(1)
    expect(popovers()[0]!.element.props['data-side']).toBe('P2')

    // Esc closes P2 popover and returns focus to P2 trigger button
    for (const cb of winListeners.keydown ?? []) cb({ key: 'Escape', defaultPrevented: false, preventDefault: vi.fn() })
    h.render()
    expect(popovers()).toHaveLength(0)
    expect(p2Focus).toHaveBeenCalledTimes(1)

    // 6. Rules modal also respects defaultPrevented Escape (collaborates with BankManagerModal)
    const adjustBtn = h.findAll((n) => n.tagName === 'button' && n.className.includes('lobby-adjust-rules-btn'))[0]!
    ;(adjustBtn.element.props.onClick as () => void)()
    h.render()
    const dialog = () => h.findAll((n) => n.element.props.role === 'dialog' && n.element.props['aria-modal'] === 'true')[0]
    expect(dialog()).toBeDefined()

    for (const cb of winListeners.keydown ?? []) cb({ key: 'Escape', defaultPrevented: true, preventDefault: vi.fn() })
    h.render()
    expect(dialog()).toBeDefined()

    for (const cb of winListeners.keydown ?? []) cb({ key: 'Escape', defaultPrevented: false, preventDefault: vi.fn() })
    h.render()
    expect(dialog()).toBeUndefined()

    h.unmount()
  })
})
