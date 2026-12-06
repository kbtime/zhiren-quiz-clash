// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { memo } from 'react'
import type { ReactNode } from 'react'

export const StageBanner = memo(function StageBanner({ kind = 'rule', beatId, children }: {
  kind?: 'rule' | 'ready' | 'count' | 'fight' | 'ult' | 'ko' | 'time'; beatId?: string; children: ReactNode
}) {
  return <div className={'stage-banner stage-banner-' + kind} data-beat={beatId}>{children}</div>
})
