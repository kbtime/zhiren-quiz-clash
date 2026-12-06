// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { RULES, TUNING_CONTROLS } from '../config/tuning'
import { CHARACTER_IDS, SIDES } from '../engine/battleTypes'
import type { BattleState } from '../engine/battleTypes'
import type { BattleRuntime } from '../engine/battleRuntime'
import { ArcadeIcon } from './ui/ArcadeIcon'
import { ArcadePanel } from './ui/ArcadePanel'
import { FighterCard } from './ui/FighterCard'

export interface SoundSettings {
  bgm: boolean; sfx: boolean; voice: boolean; en: boolean; autoRead: boolean
}

export function TuningDrawer({ state, runtime, round, setRound, restart, sound, setSound, close }: {
  state: BattleState; runtime: BattleRuntime; round: number; setRound: (value: number) => void; restart: () => void
  sound: SoundSettings; setSound: (settings: SoundSettings) => void; close: () => void
}) {
  return <aside className="tuning-drawer" id="tuning-drawer" aria-label="Tuning 手感调参">
    <ArcadePanel className="tuning-panel">
      <div className="tuning-title"><h2>TUNING <span>手感调参</span></h2><button type="button" className="modal-close-pill tuning-close-pill" onClick={close} aria-label="关闭调参"><ArcadeIcon name="close" size={16} /><span>关闭</span></button></div>
      <div className="tuning-content">
        {SIDES.map((side) => {
          const fighter = state.config.fighters[side]
          return <section key={side} className="tuning-side" aria-label={side + ' 设置'}>
            <div className="tuning-side-title"><strong>{side}</strong>
              <label>攻击倍率 <input type="range" min={RULES.minDamageTenths} max={RULES.maxDamageTenths} step="1"
                value={fighter.damageTenths} aria-label={side + ' 攻击倍率'}
                onChange={(event) => runtime.setDamage(side, event.currentTarget.valueAsNumber)} />
              <output>{(fighter.damageTenths / 10).toFixed(1)}×</output></label>
            </div>
            <div className="fighter-picks">
              {CHARACTER_IDS.map((id) => <FighterCard key={id} id={id} selected={id === fighter.characterId}
                onSelect={() => runtime.setCharacter(side, id)} />)}
            </div>
          </section>
        })}
        <fieldset className="sound-settings">
          <legend>音频</legend>
          {([['bgm', 'BGM'], ['sfx', '音效'], ['voice', '配音播报'], ['en', 'EN 朗读'], ['autoRead', '自动朗读']] as const).map(([key, label]) =>
            <label key={key}><input type="checkbox" checked={sound[key]} onChange={(event) =>
              setSound({ ...sound, [key]: event.currentTarget.checked })} /> {label}</label>)}
        </fieldset>
        <fieldset className="tuning-grid">
          <legend>节奏与演出 · 新操作生效</legend>
          {TUNING_CONTROLS.map(([key, label, min, max, step]) => <label key={key}>
            <span>{label}</span><input type="range" min={min} max={max} step={step} value={state.tuning[key]}
              aria-label={label} onChange={(event) => runtime.setTuning({ [key]: event.currentTarget.valueAsNumber })} />
            <output>{state.tuning[key]}</output>
          </label>)}
        </fieldset>
      </div>
      <footer className="tuning-footer">
        <label>下一局时长 <input type="number" min="5" max="180" step="1" value={round || ''}
          onChange={(event) => setRound(event.currentTarget.valueAsNumber || 0)} /> 秒</label>
        <div className="tuning-footer-actions">
          <button type="button" className="secondary-button tuning-done-btn" onClick={close}>完成并关闭</button>
          <button type="button" className="primary-button" onClick={restart}>重新开局</button>
        </div>
      </footer>
    </ArcadePanel>
  </aside>
}
