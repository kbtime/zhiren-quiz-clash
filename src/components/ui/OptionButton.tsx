// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { ArcadeIcon } from './ArcadeIcon'
import type { ArcadeIconName } from './ArcadeIcon'
import { onPress } from './press'

export type OptionState = 'ready' | 'correct' | 'wrong' | 'solution' | 'locked'
const note: Partial<Record<OptionState, { icon: ArcadeIconName; label: string }>> = {
  correct: { icon: 'check', label: '命中' },
  wrong: { icon: 'close', label: '选错' },
  solution: { icon: 'check', label: '正解' },
}

export function OptionButton({ hotkey, option, state, enabled, choose }: {
  hotkey: string; option: string; state: OptionState; enabled: boolean; choose: () => void
}) {
  const feedback = note[state]
  return <button type="button" className="option-button" data-state={state} disabled={!enabled} {...onPress(choose)}>
    <kbd>{hotkey}</kbd><span className="option-text">{option}</span>
    {feedback && (
      <span className="answer-note">
        <ArcadeIcon name={feedback.icon} size="1.05em" />
        <span>{feedback.label}</span>
      </span>
    )}
  </button>
}
