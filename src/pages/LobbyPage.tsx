// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react'
import { ArcadeIcon } from '../components/ui/ArcadeIcon'
import {
  AI_PRESETS,
  HP_OPTIONS,
  MISTAKE_HEAL_OPTIONS,
  QUESTION_MS_OPTIONS,
  ROUND_MS_OPTIONS,
  RULES,
  validDamageTenths,
} from '../config/tuning'
import { BUILTIN_BANKS } from '../data/builtinBanks'
import { CHARACTERS, spriteUrl } from '../data/characters'
import { CHARACTER_IDS, SIDES } from '../engine/battleTypes'
import type { BankSnapshot, BattleMode, CharacterId, MatchFormat, Side } from '../engine/battleTypes'
import { activeQuestionsOf } from '../storage/bankSchema'
import { defaultRules, sanitizeCategories, UNCATEGORIZED_LABEL } from '../storage/bankStore'
import type { AudioPreference, Preferences } from '../storage/bankStore'
import {
  DEFAULT_LOBBY_AUDIO,
  LOBBY_AI_PILLS,
  LOBBY_ATTACK_FLASH_MS,
  LOBBY_MULTIPLIER_PRESETS,
  analyzeCustomRules,
  formatAudioSummary,
  formatMultiplierInfo,
  getLobbyBenchFormation,
  getLobbyFootOffsetPct,
  getLobbyPoseScale,
  prefersReducedMotion,
  shouldMirrorLobbyFighter,
} from './lobbyStageModel'

function isHoverCapablePointer(event?: Pick<ReactPointerEvent<HTMLElement>, 'pointerType'>): boolean {
  return event?.pointerType === 'mouse' || event?.pointerType === 'pen'
}

export interface LobbyPageProps {
  mode: BattleMode
  onChangeMode: (mode: BattleMode) => void
  preferences: Preferences
  onUpdatePreferences: (updater: (current: Preferences) => Preferences) => void
  customBanks: readonly BankSnapshot[]
  categories?: readonly string[]
  muted?: boolean
  onToggleMute?: () => void
  onBackHome: () => void
  onOpenBankManager: () => void
  onStartBattle: (banks: { P1: BankSnapshot; P2: BankSnapshot }) => void
}

const AUDIO_TOGGLES: readonly { key: keyof AudioPreference; label: string }[] = [
  { key: 'bgm', label: 'BGM' },
  { key: 'sfx', label: '街机音效' },
  { key: 'voice', label: '配音播报' },
  { key: 'en', label: 'EN 朗读' },
  { key: 'autoRead', label: '英文自动朗读' },
] as const

export function LobbyPage({
  mode,
  onChangeMode,
  preferences,
  onUpdatePreferences,
  customBanks,
  categories = [],
  muted = false,
  onToggleMute,
  onBackHome,
  onOpenBankManager,
  onStartBattle,
}: LobbyPageProps) {
  const [rulesOpen, setRulesOpen] = useState(false)
  const [openPopoverSide, setOpenPopoverSide] = useState<Side | null>(null)
  const [attackFlash, setAttackFlash] = useState<Record<Side, CharacterId | null>>({ P1: null, P2: null })
  const [hoveredBench, setHoveredBench] = useState<Record<Side, CharacterId | null>>({ P1: null, P2: null })

  const flashTimersRef = useRef<Record<Side, ReturnType<typeof setTimeout> | null>>({ P1: null, P2: null })
  const popoverRefs = useRef<Record<Side, HTMLDivElement | null>>({ P1: null, P2: null })
  const popoverTriggerRefs = useRef<Record<Side, HTMLButtonElement | null>>({ P1: null, P2: null })
  const rulesTriggerRef = useRef<HTMLButtonElement | null>(null)
  const rulesModalRef = useRef<HTMLDivElement | null>(null)
  const wasRulesOpenRef = useRef(false)

  const clearFlashTimer = (side: Side) => {
    const timer = flashTimersRef.current[side]
    if (timer !== null) {
      clearTimeout(timer)
      flashTimersRef.current[side] = null
    }
  }

  useEffect(() => {
    return () => {
      clearFlashTimer('P1')
      clearFlashTimer('P2')
    }
  }, [])

  // Prewarm attack sprites asynchronously so switching fighters flashes attack.webp instantaneously
  useEffect(() => {
    if (typeof Image === 'undefined') return
    let cancelled = false
    const preloaded: HTMLImageElement[] = []

    const warmAttackSprites = () => {
      if (cancelled) return
      for (const id of CHARACTER_IDS) {
        const img = new Image()
        img.decoding = 'async'
        img.src = spriteUrl(id, 'attack')
        preloaded.push(img)
      }
    }

    const win = typeof window !== 'undefined'
      ? (window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
        cancelIdleCallback?: (handle: number) => void
      })
      : null

    let idleHandle: number | null = null
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null

    if (win && typeof win.requestIdleCallback === 'function') {
      idleHandle = win.requestIdleCallback(warmAttackSprites, { timeout: 600 })
    } else {
      timeoutHandle = setTimeout(warmAttackSprites, 160)
    }

    return () => {
      cancelled = true
      if (idleHandle !== null && win && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleHandle)
      }
      if (timeoutHandle !== null) {
        clearTimeout(timeoutHandle)
      }
      preloaded.length = 0
    }
  }, [])

  // Click-outside dismissal for custom multiplier popover (allow both P1 & P2 triggers so direct switch has zero flash)
  useEffect(() => {
    if (openPopoverSide === null) return
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return

    const onPointerDown = (event: PointerEvent | MouseEvent) => {
      const target = event.target as Node | null
      if (!target) return
      const popEl = popoverRefs.current[openPopoverSide]
      const p1Trigger = popoverTriggerRefs.current.P1
      const p2Trigger = popoverTriggerRefs.current.P2
      if (popEl && popEl.contains(target)) return
      if (p1Trigger && p1Trigger.contains(target)) return
      if (p2Trigger && p2Trigger.contains(target)) return
      setOpenPopoverSide(null)
    }

    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [openPopoverSide])

  // Escape key closes rules modal first, otherwise closes multiplier popover (respecting upper modals via defaultPrevented)
  useEffect(() => {
    if (!rulesOpen && openPopoverSide === null) return
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (event.key !== 'Escape') return
      if (rulesOpen) {
        event.preventDefault()
        setRulesOpen(false)
      } else if (openPopoverSide !== null) {
        const closingSide = openPopoverSide
        event.preventDefault()
        setOpenPopoverSide(null)
        popoverTriggerRefs.current[closingSide]?.focus?.()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [rulesOpen, openPopoverSide])

  // Move focus into rules modal when opened and return focus to trigger when closed
  useEffect(() => {
    if (rulesOpen) {
      wasRulesOpenRef.current = true
      rulesModalRef.current?.focus?.()
    } else if (wasRulesOpenRef.current) {
      wasRulesOpenRef.current = false
      rulesTriggerRef.current?.focus?.()
    }
  }, [rulesOpen])

  const allBanks: readonly BankSnapshot[] = [...BUILTIN_BANKS, ...customBanks]
  const orderedCategories = sanitizeCategories(categories, customBanks)
  const categorizedBankGroups = orderedCategories
    .map((category) => ({
      category,
      banks: customBanks.filter((b) => b.category === category),
    }))
    .filter((group) => group.banks.length > 0)
  const uncategorizedBanks = customBanks.filter((b) => !b.category)
  const picks = preferences.picks[mode]
  const { rules, aiDifficulty, audio } = preferences

  const findBank = (bankId: string) => allBanks.find((bank) => bank.id === bankId) ?? null
  const p1Bank = findBank(picks.P1.bankId)
  const p2Bank = findBank(picks.P2.bankId)

  const sideError = (bank: BankSnapshot | null): string | null => {
    if (!bank) return '当前所选题库不存在或已被移除，请重新选择题库'
    const activeCount = activeQuestionsOf(bank).length
    if (activeCount < 4) return `题库「${bank.name}」有效启用题目不足 4 题（当前 ${activeCount} 题），无法开战`
    return null
  }
  const p1Error = sideError(p1Bank)
  const p2Error = sideError(p2Bank)
  const canStart = !p1Error && !p2Error

  const updateSide = (side: Side, patch: Partial<{ characterId: CharacterId; bankId: string; damageTenths: number }>) => {
    onUpdatePreferences((current) => ({
      ...current,
      picks: {
        ...current.picks,
        [mode]: {
          ...current.picks[mode],
          [side]: { ...current.picks[mode][side], ...patch },
        },
      },
    }))
  }

  const handleSelectFighter = (side: Side, id: CharacterId) => {
    if (picks[side].characterId === id) return
    updateSide(side, { characterId: id })
    setHoveredBench((prev) => (prev[side] === id ? { ...prev, [side]: null } : prev))
    clearFlashTimer(side)

    if (prefersReducedMotion()) {
      setAttackFlash((prev) => (prev[side] === null ? prev : { ...prev, [side]: null }))
      return
    }

    setAttackFlash((prev) => ({ ...prev, [side]: id }))
    flashTimersRef.current[side] = setTimeout(() => {
      flashTimersRef.current[side] = null
      setAttackFlash((prev) => (prev[side] === id ? { ...prev, [side]: null } : prev))
    }, LOBBY_ATTACK_FLASH_MS)
  }

  const handleModeSwitch = (nextMode: BattleMode) => {
    if (nextMode === mode) return
    clearFlashTimer('P1')
    clearFlashTimer('P2')
    setAttackFlash({ P1: null, P2: null })
    setHoveredBench({ P1: null, P2: null })
    setOpenPopoverSide(null)
    onChangeMode(nextMode)
  }

  const syncBanks = () => {
    onUpdatePreferences((current) => ({
      ...current,
      picks: {
        ...current.picks,
        [mode]: {
          ...current.picks[mode],
          P2: { ...current.picks[mode].P2, bankId: current.picks[mode].P1.bankId },
        },
      },
    }))
  }

  const applyPresetMultipliers = (p1Tenths: number, p2Tenths: number) => {
    onUpdatePreferences((current) => ({
      ...current,
      picks: {
        ...current.picks,
        [mode]: {
          P1: { ...current.picks[mode].P1, damageTenths: validDamageTenths(p1Tenths) },
          P2: { ...current.picks[mode].P2, damageTenths: validDamageTenths(p2Tenths) },
        },
      },
    }))
  }

  const updateRules = (patch: Partial<Preferences['rules']>) => {
    onUpdatePreferences((current) => ({ ...current, rules: { ...current.rules, ...patch } }))
  }

  const updateAudio = (patch: Partial<Preferences['audio']>) => {
    onUpdatePreferences((current) => ({ ...current, audio: { ...current.audio, ...patch } }))
  }

  const resetDefaults = () => {
    onUpdatePreferences((current) => ({
      ...current,
      rules: defaultRules(),
      audio: { ...DEFAULT_LOBBY_AUDIO },
    }))
  }

  const handleBenchPointerEnter = (side: Side, id: CharacterId, event?: ReactPointerEvent<HTMLElement>) => {
    if (!isHoverCapablePointer(event)) return
    setHoveredBench((prev) => (prev[side] === id ? prev : { ...prev, [side]: id }))
  }

  const handleBenchPointerLeave = (side: Side, id: CharacterId, event?: ReactPointerEvent<HTMLElement>) => {
    if (!isHoverCapablePointer(event)) return
    setHoveredBench((prev) => (prev[side] === id ? { ...prev, [side]: null } : prev))
  }

  const handleBenchPointerDown = (side: Side, event?: ReactPointerEvent<HTMLElement>) => {
    if (event?.pointerType === 'touch') {
      setHoveredBench((prev) => (prev[side] === null ? prev : { ...prev, [side]: null }))
    }
  }

  const formatLabel = rules.matchFormat === 'BO3' ? 'BO3 三局两胜' : 'BO1 一局胜负'
  const roundLabel = rules.roundMs === null ? '无限' : `${rules.roundMs / 1000}s`
  const questionLabel = rules.questionMs === null ? '关' : `${rules.questionMs / 1000}s`
  const healLabel = rules.mistakeHeal === 0 ? '关闭' : `+${rules.mistakeHeal} HP`
  const audioSummary = formatAudioSummary(audio)
  const rulesAnalysis = analyzeCustomRules(rules, audio)

  const p1Character = CHARACTERS[picks.P1.characterId]
  const p2Character = CHARACTERS[picks.P2.characterId]

  const stageStyle = {
    '--p1-hero-color': p1Character.color,
    '--p2-hero-color': p2Character.color,
  } as CSSProperties

  return (
    <main className="page-shell lobby-page" data-mode={mode}>
      <div className="lobby-backdrop" aria-hidden="true">
        <span className="lobby-backdrop-slash" />
        <span className="lobby-backdrop-watermark">SELECT FIGHTER</span>
        <span className="lobby-backdrop-floor" />
      </div>

      <header className="page-topbar lobby-topbar">
        <button type="button" className="top-action-btn lobby-back-btn" onClick={onBackHome}>
          <ArcadeIcon name="arrow-left" size={17} />
          <span>返回首页</span>
        </button>

        <div className="lobby-title-group">
          <h1>
            备战大厅 <span>BATTLE LOBBY</span>
          </h1>
          <div className="mode-switch" role="tablist" aria-label="对战模式">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'PVP'}
              className={mode === 'PVP' ? 'active' : ''}
              onClick={() => handleModeSwitch('PVP')}
            >
              双人同屏 PK
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'PVE'}
              className={mode === 'PVE' ? 'active' : ''}
              onClick={() => handleModeSwitch('PVE')}
            >
              单机街机 PVE
            </button>
          </div>
        </div>

        <div className="lobby-topbar-right">
          <button type="button" className="top-action-btn bank-entry-btn" onClick={onOpenBankManager}>
            <ArcadeIcon name="bank-books" size={16} />
            <span>题库管理中心 ({allBanks.length}库)</span>
          </button>
          {onToggleMute && (
            <button
              type="button"
              className="top-action-btn lobby-mute-btn"
              onClick={onToggleMute}
              aria-pressed={muted}
              aria-label={muted ? '当前已静音，点击开启声音' : '声音开启中，点击静音'}
              title={muted ? '音效已静音' : '音效开启中'}
            >
              <ArcadeIcon name={muted ? 'volume-off' : 'volume-on'} size={16} />
            </button>
          )}
        </div>
      </header>

      <div className="lobby-body">
        {/* 1. Frameless Character Direct-Tap Stage */}
        <section className="lobby-stage" style={stageStyle} aria-label="无框人物立绘选人舞台">
          {SIDES.map((side) => {
            const pick = picks[side]
            const hero = CHARACTERS[pick.characterId]
            const isAiSide = mode === 'PVE' && side === 'P2'
            const sideLabel = side === 'P1' ? 'P1' : isAiSide ? 'AI' : 'P2'
            const heroPose: 'attack' | 'idle' = attackFlash[side] === pick.characterId ? 'attack' : 'idle'
            const heroMirrored = shouldMirrorLobbyFighter(pick.characterId, side)
            const heroFootShift = getLobbyFootOffsetPct(pick.characterId, heroPose)
            const heroPoseScale = getLobbyPoseScale(pick.characterId, heroPose)
            const bench = getLobbyBenchFormation(side, pick.characterId)

            const heroStyle = {
              '--fighter': hero.color,
              '--fighter-accent': hero.accent,
              '--foot-shift': `${heroFootShift}%`,
              '--pose-scale': heroPoseScale,
            } as CSSProperties

            return (
              <div key={side} className="lobby-stage-side" data-side={side}>
                <div className="lobby-camp-header" data-side={side}>
                  {side === 'P1' ? (
                    <>
                      <span className="lobby-camp-pill lobby-camp-pill-p1">
                        <i aria-hidden="true" />
                        <span>P1 阵营 · 左侧出战</span>
                      </span>
                      <span className="lobby-camp-hint">键位 A/S/D/F · W 必杀 ｜ 直接点人物切换上场</span>
                    </>
                  ) : (
                    <>
                      {isAiSide ? (
                        <div className="lobby-ai-pills" role="group" aria-label="AI 难度选择">
                          {LOBBY_AI_PILLS.map((pill) => {
                            const preset = AI_PRESETS[pill.id]
                            const active = aiDifficulty === pill.id
                            return (
                              <button
                                key={pill.id}
                                type="button"
                                className={`lobby-ai-pill ${active ? 'active' : ''}`}
                                data-ai-diff={pill.id}
                                aria-pressed={active}
                                title={`${preset.tagline}（约 ${(preset.thinkBaseMs / 1000).toFixed(1)}s · ${Math.round(preset.accuracy * 100)}% 正确率）`}
                                onClick={() => onUpdatePreferences((current) => ({ ...current, aiDifficulty: pill.id }))}
                              >
                                {pill.label}
                              </button>
                            )
                          })}
                        </div>
                      ) : (
                        <span className="lobby-camp-hint">直接点人物切换上场 ｜ 键位 J/K/L/; · I 必杀</span>
                      )}
                      <span className="lobby-camp-pill lobby-camp-pill-p2">
                        {isAiSide && <ArcadeIcon name="pve-bot" size={14} />}
                        <span>{isAiSide ? 'AI 阵营 · 电脑对手' : 'P2 阵营 · 右侧出战'}</span>
                        <i aria-hidden="true" />
                      </span>
                    </>
                  )}
                </div>

                <div className="lobby-stage-arena" data-side={side}>
                  {/* 5 Unselected Bench Fighters (3+2 Echelon) */}
                  <div className="lobby-bench" data-side={side} role="group" aria-label={`${sideLabel} 候场斗士`}>
                    <div className="lobby-bench-row lobby-bench-row-top">
                      {bench.topRow.map((id) => {
                        const fighter = CHARACTERS[id]
                        const mirrored = shouldMirrorLobbyFighter(id, side)
                        const footShift = getLobbyFootOffsetPct(id, 'idle')
                        const isHovered = hoveredBench[side] === id
                        return (
                          <button
                            key={id}
                            type="button"
                            className="lobby-bench-fighter"
                            data-side={side}
                            data-fighter-id={id}
                            data-row="top"
                            data-mirrored={mirrored ? 'true' : 'false'}
                            data-hovered={isHovered ? 'true' : 'false'}
                            aria-label={`切换 ${sideLabel} 为 ${fighter.name}（${fighter.title}）`}
                            style={{
                              '--fighter': fighter.color,
                              '--foot-shift': `${footShift}%`,
                            } as CSSProperties}
                            onPointerEnter={(event) => handleBenchPointerEnter(side, id, event)}
                            onPointerLeave={(event) => handleBenchPointerLeave(side, id, event)}
                            onPointerDown={(event) => handleBenchPointerDown(side, event)}
                            onClick={() => handleSelectFighter(side, id)}
                          >
                            <span className="lobby-bench-art" aria-hidden="true">
                              <span className="lobby-bench-pad" />
                              <img
                                className="lobby-bench-sprite"
                                src={spriteUrl(id, 'idle')}
                                alt=""
                                draggable={false}
                              />
                            </span>
                            <span className="lobby-bench-tag">
                              <i aria-hidden="true" />
                              <span>{fighter.name}</span>
                            </span>
                          </button>
                        )
                      })}
                    </div>

                    <div className="lobby-bench-row lobby-bench-row-bottom">
                      {bench.bottomRow.map((id) => {
                        const fighter = CHARACTERS[id]
                        const mirrored = shouldMirrorLobbyFighter(id, side)
                        const footShift = getLobbyFootOffsetPct(id, 'idle')
                        const isHovered = hoveredBench[side] === id
                        return (
                          <button
                            key={id}
                            type="button"
                            className="lobby-bench-fighter"
                            data-side={side}
                            data-fighter-id={id}
                            data-row="bottom"
                            data-mirrored={mirrored ? 'true' : 'false'}
                            data-hovered={isHovered ? 'true' : 'false'}
                            aria-label={`切换 ${sideLabel} 为 ${fighter.name}（${fighter.title}）`}
                            style={{
                              '--fighter': fighter.color,
                              '--foot-shift': `${footShift}%`,
                            } as CSSProperties}
                            onPointerEnter={(event) => handleBenchPointerEnter(side, id, event)}
                            onPointerLeave={(event) => handleBenchPointerLeave(side, id, event)}
                            onPointerDown={(event) => handleBenchPointerDown(side, event)}
                            onClick={() => handleSelectFighter(side, id)}
                          >
                            <span className="lobby-bench-art" aria-hidden="true">
                              <span className="lobby-bench-pad" />
                              <img
                                className="lobby-bench-sprite"
                                src={spriteUrl(id, 'idle')}
                                alt=""
                                draggable={false}
                              />
                            </span>
                            <span className="lobby-bench-tag">
                              <i aria-hidden="true" />
                              <span>{fighter.name}</span>
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  {/* Selected Front Hero Fighter */}
                  <div
                    className="lobby-hero-slot"
                    data-side={side}
                    data-fighter-id={pick.characterId}
                    data-pose={heroPose}
                    data-mirrored={heroMirrored ? 'true' : 'false'}
                    style={heroStyle}
                  >
                    <div className="lobby-hero-figure">
                      <span className="lobby-hero-spotlight" aria-hidden="true" />
                      <span className="lobby-hero-floor-aura" aria-hidden="true" />
                      <span className="lobby-hero-floor-ring" aria-hidden="true" />
                      <img
                        className="lobby-hero-sprite"
                        src={spriteUrl(pick.characterId, heroPose)}
                        alt={`${sideLabel} 主力斗士：${hero.name}`}
                        draggable={false}
                      />
                    </div>

                    <div className="lobby-hero-nameplate" data-side={side}>
                      <div className="lobby-nameplate-left">
                        <span className="lobby-nameplate-bar" aria-hidden="true" />
                        <strong className="lobby-nameplate-name">{hero.name}</strong>
                        <span className="lobby-nameplate-title">{hero.title}</span>
                      </div>
                      <span className="lobby-nameplate-ult">
                        <ArcadeIcon name="flame" size={12} />
                        <span>{hero.skill}</span>
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )
          })}

          <div className="lobby-vs-divider" aria-hidden="true">
            <span className="lobby-vs-line lobby-vs-line-top" />
            <div className="lobby-vs-badge">VS</div>
            <span className="lobby-vs-line lobby-vs-line-bottom" />
          </div>
        </section>

        {/* 2. Middle Compact Config Strip (Independent Bank + Default/Custom Multiplier) */}
        <section className="lobby-config-strip" aria-label="双方题库与伤害倍率配置">
          {SIDES.map((side) => {
            const pick = picks[side]
            const bank = side === 'P1' ? p1Bank : p2Bank
            const error = side === 'P1' ? p1Error : p2Error
            const isAiSide = mode === 'PVE' && side === 'P2'
            const sideLabel = side === 'P1' ? 'P1' : isAiSide ? 'AI' : 'P2'
            const multInfo = formatMultiplierInfo(pick.damageTenths, side)
            const isPopoverOpen = openPopoverSide === side
            const activeCount = bank ? activeQuestionsOf(bank).length : 0
            const disabledCount = bank ? bank.questions.length - activeCount : 0

            return (
              <div key={side} className="lobby-config-card" data-side={side}>
                {/* Row 1: Independent Bank Selector */}
                <div className="lobby-bank-row">
                  <div className={`lobby-bank-select-box ${error ? 'invalid' : ''}`}>
                    <ArcadeIcon name="bank-books" size={15} className="lobby-bank-icon" />
                    <select
                      id={`bank-select-${side}`}
                      className="lobby-bank-select"
                      aria-label={isAiSide ? 'AI 独立题库' : `${side} 独立题库`}
                      value={bank ? bank.id : ''}
                      onChange={(event) => updateSide(side, { bankId: event.currentTarget.value })}
                    >
                      {!bank && <option value="">（当前题库不可用）</option>}
                      <optgroup label="内置演示题库（4 套 · 140 题）">
                        {BUILTIN_BANKS.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name}（{item.questions.length} 题{item.language === 'en' ? ' · EN 朗读' : ''}）
                          </option>
                        ))}
                      </optgroup>
                      {categorizedBankGroups.map((group) => (
                        <optgroup key={group.category} label={`${group.category}（${group.banks.length} 套）`}>
                          {group.banks.map((item) => {
                            const count = activeQuestionsOf(item).length
                            const countText = count < item.questions.length
                              ? `${count} 启用 / 共 ${item.questions.length} 题`
                              : `${count} 题`
                            return (
                              <option key={item.id} value={item.id}>
                                {item.name}（{countText}{item.language === 'en' ? ' · EN 朗读' : ''}）
                              </option>
                            )
                          })}
                        </optgroup>
                      ))}
                      {uncategorizedBanks.length > 0 && (
                        <optgroup label={`自定义 · ${UNCATEGORIZED_LABEL}（${uncategorizedBanks.length} 套）`}>
                          {uncategorizedBanks.map((item) => {
                            const count = activeQuestionsOf(item).length
                            const countText = count < item.questions.length
                              ? `${count} 启用 / 共 ${item.questions.length} 题`
                              : `${count} 题`
                            return (
                              <option key={item.id} value={item.id}>
                                {item.name}（{countText}{item.language === 'en' ? ' · EN 朗读' : ''} · 自定义）
                              </option>
                            )
                          })}
                        </optgroup>
                      )}
                    </select>
                    {bank && (
                      <span className="lobby-bank-meta-pill" aria-hidden="true">
                        <span>{disabledCount > 0 ? `${activeCount}/${bank.questions.length} 题` : `${activeCount} 题`}</span>
                        {bank.language === 'en' && <span className="lobby-bank-en-tag">EN 朗读</span>}
                      </span>
                    )}
                  </div>

                  {side === 'P1' ? (
                    <button type="button" className="lobby-sync-bank-btn" onClick={syncBanks}>
                      ↻ 同步双方题库
                    </button>
                  ) : (
                    <span className="lobby-cross-tag">{isAiSide ? 'AI 独立题库' : '跨级独立出题'}</span>
                  )}
                </div>

                {error && (
                  <div className="bank-error-alert lobby-bank-error" role="alert">
                    <span>
                      <ArcadeIcon name="warning" size={14} /> {error}
                    </span>
                    <button type="button" onClick={onOpenBankManager}>
                      去题库中心
                    </button>
                  </div>
                )}

                {/* Row 2: Minimal Multiplier Segmented Row + Floating Popover */}
                <div className="lobby-mult-row" data-side={side}>
                  <div className="lobby-mult-left">
                    <span className="lobby-mult-label">伤害倍率</span>
                    <div className="lobby-mult-segment" role="group" aria-label={`${sideLabel} 伤害倍率`}>
                      <button
                        type="button"
                        className={`lobby-mult-btn lobby-mult-default-btn ${multInfo.isDefault ? 'active' : ''}`}
                        data-mult-default={side}
                        aria-pressed={multInfo.isDefault}
                        onClick={() => {
                          updateSide(side, { damageTenths: 10 })
                          if (openPopoverSide === side) setOpenPopoverSide(null)
                        }}
                      >
                        1.0x 默认
                      </button>
                      <button
                        ref={(el) => { popoverTriggerRefs.current[side] = el }}
                        type="button"
                        className={`lobby-mult-btn lobby-mult-custom-btn ${!multInfo.isDefault || isPopoverOpen ? 'active' : ''}`}
                        data-mult-custom={side}
                        aria-expanded={isPopoverOpen}
                        aria-haspopup="dialog"
                        onClick={() => setOpenPopoverSide((curr) => (curr === side ? null : side))}
                      >
                        {multInfo.isDefault ? '自定义' : `${multInfo.formatted} · 自定义 ▾`}
                      </button>
                    </div>
                  </div>

                  <span className={`lobby-mult-hint ${multInfo.isDefault ? '' : 'is-custom'}`}>
                    {isPopoverOpen ? `${multInfo.badgeText} · 点击外部可收起` : multInfo.hintText}
                  </span>

                  {isPopoverOpen && (
                    <div
                      ref={(el) => { popoverRefs.current[side] = el }}
                      className="lobby-mult-popover"
                      data-side={side}
                      role="dialog"
                      aria-label={`自定义 ${sideLabel} 伤害倍率`}
                    >
                      <div className="lobby-pop-head">
                        <div className="lobby-pop-title-group">
                          <strong>自定义 {sideLabel} 伤害倍率</strong>
                          <output className="lobby-pop-badge" aria-live="polite">
                            {multInfo.popoverBadge}
                          </output>
                        </div>
                        <button
                          type="button"
                          className="lobby-pop-close"
                          aria-label="关闭倍率气泡"
                          onClick={() => {
                            setOpenPopoverSide(null)
                            popoverTriggerRefs.current[side]?.focus?.()
                          }}
                        >
                          <ArcadeIcon name="close" size={16} />
                        </button>
                      </div>

                      <div className="lobby-pop-slider-row">
                        <button
                          type="button"
                          className="lobby-pop-step-btn"
                          data-step="dec"
                          aria-label="降低 0.1x 倍率"
                          disabled={pick.damageTenths <= RULES.minDamageTenths}
                          onClick={() => updateSide(side, { damageTenths: validDamageTenths(pick.damageTenths - 1) })}
                        >
                          −
                        </button>
                        <input
                          type="range"
                          className="lobby-pop-range"
                          min={RULES.minDamageTenths}
                          max={RULES.maxDamageTenths}
                          step={1}
                          value={pick.damageTenths}
                          aria-label={`${sideLabel} 攻击伤害倍率`}
                          onChange={(event) =>
                            updateSide(side, { damageTenths: validDamageTenths(event.currentTarget.valueAsNumber) })
                          }
                        />
                        <button
                          type="button"
                          className="lobby-pop-step-btn"
                          data-step="inc"
                          aria-label="提高 0.1x 倍率"
                          disabled={pick.damageTenths >= RULES.maxDamageTenths}
                          onClick={() => updateSide(side, { damageTenths: validDamageTenths(pick.damageTenths + 1) })}
                        >
                          +
                        </button>
                      </div>

                      <div className="lobby-pop-ticks" aria-hidden="true">
                        <span>0.5x</span>
                        <span>1.0x 默认</span>
                        <span>1.5x</span>
                        <span>2.0x</span>
                      </div>

                      <div className="lobby-pop-presets" role="group" aria-label="跨级快捷推荐预设">
                        <span className="lobby-pop-presets-label">
                          <ArcadeIcon name="sparkle" size={13} />
                          <span>跨级快捷</span>
                        </span>
                        <div className="lobby-pop-preset-list">
                          {LOBBY_MULTIPLIER_PRESETS.map((preset) => {
                            const matched =
                              picks.P1.damageTenths === preset.p1Tenths && picks.P2.damageTenths === preset.p2Tenths
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                className={`lobby-pop-preset-btn ${matched ? 'active' : ''}`}
                                data-preset={preset.id}
                                aria-pressed={matched}
                                onClick={() => applyPresetMultipliers(preset.p1Tenths, preset.p2Tenths)}
                              >
                                {preset.label}
                              </button>
                            )
                          })}
                        </div>
                      </div>

                      <button
                        type="button"
                        className="lobby-pop-done-btn"
                        onClick={() => {
                          setOpenPopoverSide(null)
                          popoverTriggerRefs.current[side]?.focus?.()
                        }}
                      >
                        <ArcadeIcon name="check" size={15} />
                        <span>完成</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </section>

        {/* 3. Explicit Always-Visible Current Rules Summary Bar */}
        <section className="lobby-rules-bar" aria-label="当前生效对局规则摘要">
          <div className="lobby-rules-items">
            <span className="lobby-rules-prefix">当前规则</span>
            <span className="lobby-rule-chip" data-rule-chip="format">
              <span className="lobby-rule-k">赛制：</span>
              <strong className="lobby-rule-v lobby-rule-v-gold">{formatLabel}</strong>
            </span>
            <span className="lobby-rule-chip" data-rule-chip="hp">
              <span className="lobby-rule-k">血量：</span>
              <strong className="lobby-rule-v">{rules.maxHp} HP</strong>
            </span>
            <span className="lobby-rule-chip" data-rule-chip="round">
              <span className="lobby-rule-k">时长：</span>
              <strong className="lobby-rule-v">{roundLabel}</strong>
            </span>
            <span className="lobby-rule-chip" data-rule-chip="question">
              <span className="lobby-rule-k">单题限时：</span>
              <strong className="lobby-rule-v lobby-rule-v-muted">{questionLabel}</strong>
            </span>
            <span className="lobby-rule-chip" data-rule-chip="heal">
              <span className="lobby-rule-k">答错回血：</span>
              <strong className="lobby-rule-v lobby-rule-v-emerald">{healLabel}</strong>
            </span>
            <span className="lobby-rule-chip" data-rule-chip="audio" title={audioSummary.detailText}>
              <span className="lobby-rule-k">音效/朗读：</span>
              <strong className="lobby-rule-v lobby-rule-v-cyan">{audioSummary.shortText}</strong>
            </span>
          </div>

          <button
            ref={rulesTriggerRef}
            type="button"
            className="lobby-adjust-rules-btn"
            data-modified={rulesAnalysis.hasCustom ? 'true' : 'false'}
            aria-haspopup="dialog"
            aria-expanded={rulesOpen}
            aria-label={rulesAnalysis.hasCustom ? `调整规则（已自定义 ${rulesAnalysis.customCount} 项）` : '调整规则'}
            onClick={() => {
              setOpenPopoverSide(null)
              setRulesOpen(true)
            }}
          >
            {rulesAnalysis.hasCustom && <span className="rules-modified-dot" aria-hidden="true" />}
            <ArcadeIcon name="settings" size={15} />
            <span>调整规则</span>
          </button>
        </section>

        {/* 4. Launch Fight Main CTA */}
        <div className="lobby-start-row">
          <button
            type="button"
            className="primary-button start-fight-btn"
            disabled={!canStart}
            onClick={() => {
              if (p1Bank && p2Bank) onStartBattle({ P1: p1Bank, P2: p2Bank })
            }}
          >
            <ArcadeIcon name="bolt" size={22} />
            <span>开始对决</span>
            <span className="start-fight-en">FIGHT!</span>
          </button>
          {!canStart && <p className="start-block-reason">请先为双方选择不少于 4 题的有效题库后再开战</p>}
        </div>

        {/* 5. Natural Player Hint Row */}
        <footer className="lobby-footer-hint">
          <span>双人同屏独立选人与出题 · 触控大屏 / 键盘即刻开战</span>
          <span>点击任意候场立绘即刻切换上场 · 满 4 格必杀限时 5s 爆发</span>
        </footer>
      </div>

      {/* Centered Arcade Rules Settings Modal */}
      {rulesOpen && (
        <div
          className="lobby-rules-backdrop"
          data-testid="rules-modal-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) setRulesOpen(false)
          }}
        >
          <div
            ref={rulesModalRef}
            className="lobby-rules-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="lobby-rules-modal-title"
            tabIndex={-1}
          >
            <header className="lobby-rules-modal-head">
              <div className="lobby-rules-modal-head-left">
                <span className="lobby-rules-icon-box" aria-hidden="true">
                  <ArcadeIcon name="settings" size={18} />
                </span>
                <div>
                  <h2 id="lobby-rules-modal-title">
                    对局规则设置 <span>BATTLE RULES</span>
                  </h2>
                  <p>所有设置实时同步至备战大厅底部摘要条，并自动本地保存</p>
                </div>
              </div>
              <button
                type="button"
                className="lobby-rules-close-btn modal-close-pill"
                aria-label="关闭规则设置"
                onClick={() => setRulesOpen(false)}
              >
                <ArcadeIcon name="close" size={16} />
                <span>关闭</span>
              </button>
            </header>

            <div className="lobby-rules-modal-body">
              <div className="lobby-rule-card">
                <div className="lobby-rule-card-head">
                  <strong>1. 赛制模式</strong>
                  <span>BO3 顶部自动显示胜场圆点</span>
                </div>
                <div className="lobby-rule-pills lobby-rule-pills-2">
                  {(['BO1', 'BO3'] as const).map((fmt: MatchFormat) => (
                    <button
                      key={fmt}
                      type="button"
                      className={`lobby-rule-opt lobby-rule-opt-gold ${rules.matchFormat === fmt ? 'active' : ''}`}
                      aria-pressed={rules.matchFormat === fmt}
                      onClick={() => updateRules({ matchFormat: fmt })}
                    >
                      {fmt === 'BO1' ? 'BO1 · 一局胜负' : 'BO3 · 三局两胜'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="lobby-rule-card">
                <div className="lobby-rule-card-head">
                  <strong>2. 基础血量（HP）</strong>
                  <span>默认 1000 HP（约 35–60s）</span>
                </div>
                <div className="lobby-rule-pills lobby-rule-pills-4">
                  {HP_OPTIONS.map((hp) => (
                    <button
                      key={hp}
                      type="button"
                      className={`lobby-rule-opt lobby-rule-opt-crimson ${rules.maxHp === hp ? 'active' : ''}`}
                      aria-pressed={rules.maxHp === hp}
                      onClick={() => updateRules({ maxHp: hp })}
                    >
                      {hp === RULES.maxHp ? `${hp} HP · 默认` : `${hp} HP`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="lobby-rule-card">
                <div className="lobby-rule-card-head">
                  <strong>3. 单局总时长</strong>
                  <span>归零触发 TIME OVER 判定</span>
                </div>
                <div className="lobby-rule-pills lobby-rule-pills-4">
                  {ROUND_MS_OPTIONS.map((ms) => (
                    <button
                      key={String(ms)}
                      type="button"
                      className={`lobby-rule-opt lobby-rule-opt-crimson ${rules.roundMs === ms ? 'active' : ''}`}
                      aria-pressed={rules.roundMs === ms}
                      onClick={() => updateRules({ roundMs: ms })}
                    >
                      {ms === null ? '无限血战' : ms === RULES.roundMs ? `${ms / 1000}s · 默认` : `${ms / 1000}s`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="lobby-rule-card">
                <div className="lobby-rule-card-head">
                  <strong>4. 单题限时</strong>
                  <span>超时自动换题并断连击</span>
                </div>
                <div className="lobby-rule-pills lobby-rule-pills-3">
                  {QUESTION_MS_OPTIONS.map((ms) => (
                    <button
                      key={String(ms)}
                      type="button"
                      className={`lobby-rule-opt lobby-rule-opt-cyan ${rules.questionMs === ms ? 'active' : ''}`}
                      aria-pressed={rules.questionMs === ms}
                      onClick={() => updateRules({ questionMs: ms })}
                    >
                      {ms === null ? '关闭 · 默认' : `${ms / 1000}s`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="lobby-rule-card">
                <div className="lobby-rule-card-head">
                  <strong>5. 答错给对方回血</strong>
                  <span>压制瞎蒙盲点，上限满血</span>
                </div>
                <div className="lobby-rule-pills lobby-rule-pills-5">
                  {MISTAKE_HEAL_OPTIONS.map((heal) => (
                    <button
                      key={heal}
                      type="button"
                      className={`lobby-rule-opt lobby-rule-opt-emerald ${rules.mistakeHeal === heal ? 'active' : ''}`}
                      aria-pressed={rules.mistakeHeal === heal}
                      onClick={() => updateRules({ mistakeHeal: heal })}
                    >
                      {heal === 0 ? '0' : heal === RULES.mistakeHeal ? `+${heal} 默认` : `+${heal}`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="lobby-rule-card">
                <div className="lobby-rule-card-head">
                  <strong>6. 视听与英文朗读</strong>
                  <span>独立静音/语音总线</span>
                </div>
                <div className="lobby-audio-switches">
                  {AUDIO_TOGGLES.map((item) => {
                    const checked = audio[item.key]
                    return (
                      <label
                        key={item.key}
                        className={`lobby-audio-switch ${checked ? 'is-on' : ''}`}
                        data-audio-key={item.key}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(event) => updateAudio({ [item.key]: event.currentTarget.checked })}
                        />
                        <span className="lobby-audio-label">{item.label}</span>
                        <span className="lobby-switch-track" aria-hidden="true">
                          <span className="lobby-switch-thumb" />
                        </span>
                      </label>
                    )
                  })}
                </div>
              </div>
            </div>

            <footer className="lobby-rules-modal-foot">
              <button
                type="button"
                className="lobby-rules-reset-btn"
                disabled={!rulesAnalysis.hasCustom}
                onClick={resetDefaults}
              >
                恢复全部默认
              </button>
              <div className="lobby-rules-foot-right">
                <span className={`lobby-rules-diff-summary ${rulesAnalysis.hasCustom ? 'is-custom' : ''}`}>
                  {rulesAnalysis.summaryText}
                </span>
                <button
                  type="button"
                  className="primary-button lobby-rules-apply-btn"
                  onClick={() => setRulesOpen(false)}
                >
                  <ArcadeIcon name="check" size={15} />
                  <span>完成设置</span>
                </button>
              </div>
            </footer>
          </div>
        </div>
      )}
    </main>
  )
}
