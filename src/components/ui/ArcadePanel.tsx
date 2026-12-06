// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import type { CSSProperties, ReactNode } from 'react'

export function ArcadePanel({ children, className = '', style, label }: {
  children: ReactNode; className?: string; style?: CSSProperties; label?: string
}) {
  return <section className={'arcade-panel ' + className} style={style} aria-label={label}>{children}</section>
}
