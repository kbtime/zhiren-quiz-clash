// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import './styles.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import { createQuizClashMeta } from './config/ossInfo'

// Attach immutable, read-only build metadata for debugging and downstream tooling.
// Object.defineProperty + Object.freeze keeps the descriptor non-writable and the
// payload non-mutable even if a third-party script tries to tamper with it.
if (typeof window !== 'undefined') {
  const meta = createQuizClashMeta(__APP_VERSION__, __GIT_SHA__)
  try {
    Object.defineProperty(window, '__QUIZ_CLASH_META__', {
      value: meta,
      writable: false,
      configurable: false,
      enumerable: false,
    })
  } catch {
    // Extremely defensive: never let metadata plumbing block app boot.
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
