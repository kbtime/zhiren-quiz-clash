// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { ArcadeIcon } from './ui/ArcadeIcon'

interface Props {
  children: ReactNode
}

interface State {
  hasError: boolean
  message: string
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' }

  static getDerivedStateFromError(error: unknown): State {
    const message = error instanceof Error ? error.message : '应用遇到意外错误'
    return { hasError: true, message }
  }

  componentDidCatch(_error: unknown, _info: ErrorInfo) {
    // Error is rendered via fallback UI; keep console clean in production
  }

  private handleReset = () => {
    try {
      window.localStorage?.removeItem('quiz-clash:state:v1')
    } catch {
      // ignore storage errors
    }
    try {
      window.indexedDB?.deleteDatabase('quiz-clash')
    } catch {
      // ignore IDB errors
    }
    this.setState({ hasError: false, message: '' })
    window.location.reload()
  }

  render() {
    if (!this.state.hasError) return this.props.children
    return <main className="page-shell error-fallback-page" role="alert">
      <div className="error-fallback-card">
        <h1><ArcadeIcon name="warning" size={24} /> 页面遇到异常</h1>
        <p>为防止白屏已自动拦截错误：{this.state.message || '未知状态异常'}</p>
        <div className="error-fallback-actions">
          <button type="button" className="primary-button" onClick={this.handleReset}>
            重置配置并返回首页
          </button>
        </div>
      </div>
    </main>
  }
}
