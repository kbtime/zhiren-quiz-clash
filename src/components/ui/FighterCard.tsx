// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import type { CSSProperties } from 'react'
import { CHARACTERS, spriteUrl } from '../../data/characters'
import type { CharacterId } from '../../engine/battleTypes'

export function FighterCard({ id, selected, onSelect }: {
  id: CharacterId; selected?: boolean; onSelect?: () => void
}) {
  const info = CHARACTERS[id]
  const style = { '--fighter': info.color } as CSSProperties
  if (onSelect) return <button type="button" className="fighter-card pick-card" onClick={onSelect}
    aria-pressed={selected} title={info.title} style={style}>
    <img src={spriteUrl(id)} alt="" /><span>{info.name}</span>
  </button>
  return <span className="fighter-card fighter-compact" style={style} title={info.title}>
    <img src={spriteUrl(id)} alt="" /><strong>{info.name}</strong>
  </span>
}
