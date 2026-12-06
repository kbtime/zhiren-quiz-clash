// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import type { MouseEvent, PointerEvent } from 'react'

export function onPress(action: () => void) {
  return {
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      if (event.button === 0) action()
    },
    onClick(event: MouseEvent<HTMLButtonElement>) {
      // Keyboard and assistive activation have no pointer click count.
      if (event.detail === 0) action()
    },
  }
}
