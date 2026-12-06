// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { useId, useLayoutEffect, useRef } from 'react'
import type { ReactNode, RefObject } from 'react'

export function ArcadeModal({ title, children, actions, initialFocus, onRequestClose }: {
  title: ReactNode; children: ReactNode; actions: ReactNode
  initialFocus?: RefObject<HTMLElement | null>; onRequestClose?: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const label = useId()
  useLayoutEffect(() => {
    const element = dialog.current
    element?.showModal()
    initialFocus?.current?.focus()
    return () => element?.close()
  }, [initialFocus])

  return <dialog className="arcade-modal" ref={dialog} aria-labelledby={label} onCancel={(event) => {
    event.preventDefault()
    onRequestClose?.()
  }}>
    <header id={label}>{title}</header>
    <div className="modal-body">{children}</div>
    <footer>{actions}</footer>
  </dialog>
}
