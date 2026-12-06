// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { memo, useCallback } from 'react'
import type { CSSProperties } from 'react'
import { AI_PRESETS, RULES, STEP_MS, ultimateDamage } from '../config/tuning'
import { CHARACTERS } from '../data/characters'
import { speechText } from '../engine/audioEngine'
import type { BattleRuntime } from '../engine/battleRuntime'
import { CHOICES } from '../engine/battleTypes'
import type { CharacterId, Difficulty, QuestionSlot, Side } from '../engine/battleTypes'
import { ArcadeBadge } from './ui/ArcadeBadge'
import { ArcadeIcon } from './ui/ArcadeIcon'
import { ArcadePanel } from './ui/ArcadePanel'
import { OptionButton } from './ui/OptionButton'
import type { OptionState } from './ui/OptionButton'
import { UltGaugeButton } from './ui/UltGaugeButton'

export const CONTROLS = {
  P1: { answers: ['KeyA', 'KeyS', 'KeyD', 'KeyF'], caps: ['A', 'S', 'D', 'F'], ultimate: ['KeyW', 'KeyQ'], ultCap: 'W' },
  P2: { answers: ['KeyJ', 'KeyK', 'KeyL', 'Semicolon'], caps: ['J', 'K', 'L', ';'], ultimate: ['KeyI', 'KeyU'], ultCap: 'I' },
} as const

export type PanelFlash = { seq: number; kind: 'hit' | 'combo' | 'unlock' }

export interface QuizPanelProps {
  side: Side
  characterId: CharacterId
  bankName: string
  bankQuestionCount: number
  damageTenths: number
  slot: QuestionSlot
  drawSeq: number
  charge: number
  stunDuration: number
  ultWindowRemainingMs: number
  ultWindowTotalMs: number
  fighting: boolean
  introCovered: boolean
  locked: boolean
  stunRemainingMs: number
  isAi: boolean
  aiDifficulty: Difficulty | null
  aiWarning: boolean
  aiWarnRemainingMs: number
  aiProgressPercent: number
  aiMoodText: string
  ultUrgent: boolean
  runtime: BattleRuntime
  voice: boolean
  speak: (text: string) => void
  flash: PanelFlash | null
}

export const QuizPanel = memo(function QuizPanel({
  side,
  characterId,
  bankName,
  bankQuestionCount,
  damageTenths,
  slot,
  drawSeq,
  charge,
  stunDuration,
  ultWindowRemainingMs,
  ultWindowTotalMs,
  fighting,
  introCovered,
  locked,
  stunRemainingMs,
  isAi,
  aiDifficulty,
  aiWarning,
  aiWarnRemainingMs,
  aiProgressPercent,
  aiMoodText,
  ultUrgent,
  runtime,
  voice,
  speak,
  flash,
}: QuizPanelProps) {
  const character = CHARACTERS[characterId]
  const { current } = slot
  const keys = CONTROLS[side]
  const aiPreset = isAi && aiDifficulty ? AI_PRESETS[aiDifficulty] : null
  const enabled = !isAi && fighting && slot.kind === 'READY'
  const text = speechText(current.question)
  const triggerUlt = useCallback(() => runtime.ult(side), [runtime, side])
  const variables = {
    '--fighter': character.color,
    '--stun-progress': stunRemainingMs / (stunDuration * STEP_MS || 1),
    '--ai-progress': aiProgressPercent / 100,
  } as CSSProperties
  const stemSize = current.question.stem.length <= 12 ? 'short' : current.question.stem.length <= 28 ? 'medium' : 'long'

  return <ArcadePanel className={'quiz-panel ' + (locked ? 'stunned ' : '') + (isAi ? 'ai-controlled ' : '') + (introCovered ? 'intro-covered ' : '')} style={variables} label={side + ' 答题区'}>
    {flash && <span className="panel-impact" key={flash.seq} data-flash={flash.kind} aria-hidden="true" />}
    <UltGaugeButton
      hotkey={keys.ultCap}
      skill={character.skill}
      charge={charge}
      damage={ultimateDamage(damageTenths)}
      enabled={fighting}
      trigger={triggerUlt}
      aiWarning={aiWarning}
      isAi={isAi}
      ultWindowRemainingMs={ultWindowRemainingMs}
      ultWindowTotalMs={ultWindowTotalMs}
      ultUrgent={ultUrgent}
      aiWarnRemainingMs={aiWarnRemainingMs}
    />
    <div className="question-box" data-covered={introCovered ? 'true' : undefined}>
      <div className="question-kicker">
        <ArcadeBadge variant={locked ? 'crimson' : isAi ? 'gold' : side === 'P1' ? 'slate' : 'cyan'}>
          {locked ? '硬直锁盘' : isAi && aiPreset ? 'AI · ' + aiPreset.shortLabel : side}
        </ArcadeBadge>
        <span>{bankName} · {bankQuestionCount} 题 · 第 {drawSeq} 题</span>
        {text && !isAi && <button className="en-button" type="button" disabled={!voice || !enabled}
          aria-label={voice ? 'EN 英文朗读' : 'EN 暂无可用离线英语语音'} onClick={() => speak(text)}>
          <ArcadeIcon name="volume-on" size={14} /> EN 朗读
        </button>}
        {isAi && <span className="ai-live-tag" aria-live="off">{locked ? 'AI 失误硬直' : fighting ? aiMoodText : 'AI 待命'}</span>}
      </div>
      <div className="question-line" aria-hidden={introCovered ? true : undefined}>
        <strong className={'question-stem stem-' + stemSize}>{current.question.stem}</strong>
        {text && !isAi && <span className="question-help">请选择正确中文释义</span>}
      </div>
      {isAi && <div className="ai-think-track" aria-label="AI 思考进度" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={aiProgressPercent}>
        <i style={{ width: `${aiProgressPercent}%` }} />
      </div>}
      {introCovered && <div className="intro-cover-veil" aria-live="off">
        <span><ArcadeIcon name="pvp-swords" size={16} /> 准备迎战 · 倒计时结束翻牌</span>
      </div>}
    </div>
    <div className="options" data-side={side} data-ai={isAi ? 'true' : undefined} data-covered={introCovered ? 'true' : undefined} aria-hidden={introCovered ? true : undefined}>
      {CHOICES.map((choice) => {
        let answerState: OptionState = isAi ? 'locked' : enabled ? 'ready' : 'locked'
        if (slot.kind === 'FEEDBACK') {
          if (slot.chosen === choice) answerState = slot.correct ? 'correct' : 'wrong'
          else if (!slot.correct && choice === current.correctIndex) answerState = 'solution'
        }
        return <OptionButton key={choice} hotkey={isAi ? String(choice + 1) : keys.caps[choice]} option={current.shown[choice]}
          state={answerState} enabled={enabled} choose={() => runtime.answer(side, current.token, choice)} />
      })}
      {introCovered && <div className="options-cover-veil" aria-hidden="true">
        <strong><ArcadeIcon name="pvp-swords" size={18} /> 题牌锁定中</strong>
        <small>{isAi ? 'AI 同步待命 · FIGHT! 后开战' : `按 ${keys.caps.join('/')} 抢答 · 倒计时结束翻牌`}</small>
      </div>}
      {locked && slot.kind === 'WAIT_OPEN' && <div className="stun-notice" role="status">
        <strong>{isAi ? 'AI 答错硬直 · 冷却中' : '硬直锁定 · 解锁后自动开放'}</strong><small>{(stunRemainingMs / 1000).toFixed(1)}s</small><i />
      </div>}
    </div>
    <div className="key-hint">
      <span>{isAi && aiPreset ? `AI 自动作答（${aiPreset.label}）· 禁止代点` : `${keys.caps.join('/')} 选项 · ${keys.ultCap} 释放必杀`}</span>
      <span>{locked ? '连续答错延长硬直' : '答对自动出招 · ' + RULES.shieldCombo + ' 连重铸护盾'}</span>
    </div>
  </ArcadePanel>
})
