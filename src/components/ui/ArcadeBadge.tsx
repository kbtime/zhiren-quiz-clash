// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import type { ReactNode } from 'react'

type Variant = 'crimson' | 'cyan' | 'gold' | 'emerald' | 'slate'

export function ArcadeBadge({ variant = 'slate', children, className = '' }: {
  variant?: Variant; children: ReactNode; className?: string
}) {
  return <span className={'badge badge-' + variant + ' ' + className}>{children}</span>
}
