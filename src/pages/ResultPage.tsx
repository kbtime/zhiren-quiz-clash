// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DEFAULT_TUNING, STEP_MS } from '../config/tuning'
import { CHARACTERS, spriteUrl } from '../data/characters'
import { speechText } from '../engine/audioEngine'
import { SIDES } from '../engine/battleTypes'
import type { BattleMode, Difficulty, Outcome, Side, WrongQuestion } from '../engine/battleTypes'
import { MvpSplash } from '../components/MvpSplash'
import { FOOTER_SECONDARY_GUARD_MS, buildSplashTimeline } from '../components/mvpSplashModel'
import { ArcadeBadge } from '../components/ui/ArcadeBadge'
import { ArcadeIcon } from '../components/ui/ArcadeIcon'

function accuracyText(correct: number, answered: number): string {
  if (answered === 0) return '—'
  return ((correct / answered) * 100).toFixed(1) + '%'
}

function avgSpeedText(responseTicks: number, answered: number): string {
  if (answered === 0) return '—'
  return ((responseTicks * STEP_MS) / answered / 1000).toFixed(1) + ' 秒 / 题'
}

function formatWrongBookText(side: Side, label: string, bankName: string, wrong: readonly WrongQuestion[]): string {
  const header = `【Quiz Clash · ${side} ${label} 错题复盘】（题库：${bankName}，去重 ${wrong.length} 题）`
  const lines = wrong.map((item, idx) => {
    const picked = item.selected.map((s) => `${s.text}${s.count > 1 ? ` ×${s.count}` : ''}`).join(' / ')
    const extra = [item.tag ? `标签：${item.tag}` : '', item.explanation ? `解析：${item.explanation}` : ''].filter(Boolean).join('；')
    return `${idx + 1}. ${item.stem}（错 ${item.count} 次）\n   误选：${picked}\n   正解：${item.correctText}${extra ? `\n   ${extra}` : ''}`
  })
  return [header, ...lines].join('\n\n')
}

export function ResultPage({
  result,
  mode,
  aiDifficulty = 'normal',
  restartReady,
  mvpSplashMs = DEFAULT_TUNING.mvpSplashMs,
  mvpSplashSkipMs = DEFAULT_TUNING.mvpSplashSkipMs,
  resultGuardMs = DEFAULT_TUNING.resultGuardMs,
  voice,
  onSpeak,
  onCancelSpeech,
  onRematch,
  onBackLobby,
  onBackHome,
}: {
  result: Outcome
  mode: BattleMode
  aiDifficulty?: Difficulty
  restartReady: boolean
  mvpSplashMs?: number
  mvpSplashSkipMs?: number
  resultGuardMs?: number
  voice: boolean
  onSpeak: (side: Side, text: string) => void
  onCancelSpeech: () => void
  onRematch: () => void
  onBackLobby: () => void
  onBackHome: () => void
}) {
  const [filter, setFilter] = useState<'ALL' | Side>('ALL')
  const [copiedSide, setCopiedSide] = useState<Side | null>(null)
  const [fallbackCopy, setFallbackCopy] = useState<{ side: Side; text: string } | null>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const reducedMotion = useMemo(
    () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true,
    [],
  )
  const splashTimeline = useMemo(
    () => buildSplashTimeline(mvpSplashMs, mvpSplashSkipMs, reducedMotion),
    [mvpSplashMs, mvpSplashSkipMs, reducedMotion],
  )
  const [splashMounted, setSplashMounted] = useState(() => splashTimeline.totalMs > 0)
  const [resultEntering, setResultEntering] = useState(() => splashTimeline.totalMs === 0)
  const [guardOpen, setGuardOpen] = useState(() => splashTimeline.totalMs === 0 && restartReady)
  const [secondaryGuardOpen, setSecondaryGuardOpen] = useState(() => splashTimeline.totalMs === 0)

  useEffect(() => () => {
    onCancelSpeech()
    if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current)
  }, [onCancelSpeech])

  const prevResultRef = useRef(result)
  const prevTotalRef = useRef(splashTimeline.totalMs)
  useEffect(() => {
    if (prevResultRef.current !== result || prevTotalRef.current !== splashTimeline.totalMs) {
      prevResultRef.current = result
      prevTotalRef.current = splashTimeline.totalMs
      const hasSplash = splashTimeline.totalMs > 0
      setSplashMounted(hasSplash)
      setResultEntering(!hasSplash)
    }
  }, [result, splashTimeline.totalMs])

  useEffect(() => {
    if (splashMounted) {
      setGuardOpen(false)
      return
    }
    if (splashTimeline.totalMs === 0 && restartReady) {
      setGuardOpen(true)
      return
    }
    setGuardOpen(false)
    const timer = setTimeout(() => setGuardOpen(true), Math.max(0, resultGuardMs))
    return () => clearTimeout(timer)
  }, [splashMounted, splashTimeline.totalMs, restartReady, resultGuardMs, result])

  useEffect(() => {
    if (splashMounted) {
      setSecondaryGuardOpen(false)
      return
    }
    if (splashTimeline.totalMs === 0) {
      setSecondaryGuardOpen(true)
      return
    }
    setSecondaryGuardOpen(false)
    const timer = setTimeout(() => setSecondaryGuardOpen(true), FOOTER_SECONDARY_GUARD_MS)
    return () => clearTimeout(timer)
  }, [splashMounted, splashTimeline.totalMs, result])

  const handleSplashStageExit = useCallback(() => {
    setResultEntering(true)
  }, [])

  const handleSplashComplete = useCallback(() => {
    setResultEntering(true)
    setSplashMounted(false)
  }, [])

  const p1 = result.fighters.P1
  const p2 = result.fighters.P2
  const winnerSide = result.winner === 'DRAW' ? null : result.winner
  const winnerData = winnerSide ? result.fighters[winnerSide] : null
  const winnerChar = winnerData ? CHARACTERS[winnerData.characterId] : null
  const durationSec = Math.max(1, Math.round((result.durationTicks * STEP_MS) / 1000))
  const heroStamp = result.winner === 'DRAW' ? 'DRAW' : result.reason === 'KO' ? 'K.O.' : 'TIME OVER'

  const handleCopy = async (side: Side) => {
    const fighter = result.fighters[side]
    const charName = CHARACTERS[fighter.characterId].name
    const text = formatWrongBookText(side, charName, fighter.bankName, fighter.wrong)
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
        setCopiedSide(side)
        setFallbackCopy(null)
        if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current)
        copyTimerRef.current = setTimeout(() => {
          setCopiedSide((prev) => (prev === side ? null : prev))
          copyTimerRef.current = null
        }, 2200)
        return
      }
    } catch {
      // fall through to manual selectable copy box
    }
    setFallbackCopy({ side, text })
  }

  const visibleSides: readonly Side[] = filter === 'ALL' ? SIDES : [filter]

  const shellClass = [
    'page-shell',
    'result-page',
    splashMounted ? 'result-splash-active' : '',
    !resultEntering && splashMounted ? 'result-hidden-behind-splash' : '',
    resultEntering && splashTimeline.totalMs > 0 ? 'result-entering' : '',
  ].filter(Boolean).join(' ')

  return <main className={shellClass} data-splash-active={splashMounted}>
    {splashMounted && (
      <MvpSplash
        result={result}
        mode={mode}
        aiDifficulty={aiDifficulty}
        timeline={splashTimeline}
        onStageExit={handleSplashStageExit}
        onComplete={handleSplashComplete}
      />
    )}
    <div className="result-scroll" inert={splashMounted} aria-hidden={splashMounted ? true : undefined}>
      <section className="result-top-grid">
        <div className={'result-hero-card ' + (winnerData ? '' : 'result-hero-draw')}>
          {winnerData && (
            <div className="result-hero-art">
              <img src={spriteUrl(winnerData.characterId)} alt={winnerChar?.name ?? ''} />
            </div>
          )}
          <div className="result-hero-meta">
            <ArcadeBadge variant={winnerSide ? 'gold' : 'slate'}>
              {winnerSide
                ? <><ArcadeIcon name="trophy" size={16} /> {winnerSide}{mode === 'PVE' && winnerSide === 'P2' ? ' (AI)' : ''} 获胜 · {result.reason === 'KO' ? '必杀/KO 终结' : '时间结束判定'}</>
                : <><ArcadeIcon name="draw-clash" size={16} /> 势均力敌 · 平局</>}
            </ArcadeBadge>
            <h1 className="result-stamp">{heroStamp}</h1>
            <h2 className="result-winner-name">{winnerChar ? winnerChar.name : '双方平手'}</h2>
            <p className="result-winner-quote">
              {winnerChar ? `“${winnerChar.quote}”` : result.decidedBy === 'TIE' ? '双方血量与正确率完全一致' : ''}
            </p>
            {result.matchFormat === 'BO3' && (
              <div className="result-bo3-summary">
                <ArcadeBadge variant="crimson">BO3 总比分 {result.wins.P1} : {result.wins.P2}</ArcadeBadge>
                {result.rounds.map((r) => (
                  <span key={r.round} className="round-pill">
                    R{r.round}: {r.winner === 'DRAW' ? '平' : r.winner}
                  </span>
                ))}
              </div>
            )}
            <div className="result-hero-pills">
              <span>总用时 {durationSec}s</span>
              {winnerData && <span>剩余 {winnerData.hp} HP</span>}
              {winnerData && <span>{(winnerData.damageTenths / 10).toFixed(1)}x 倍率</span>}
            </div>
          </div>
        </div>

        <div className="result-stats-card">
          <div className="stats-header">
            <span className="stats-side-p1">
              ● P1 · {CHARACTERS[p1.characterId].name}{result.winner === 'P1' ? ' (胜)' : ''}
              <small>{p1.bankName} · {(p1.damageTenths / 10).toFixed(1)}x</small>
            </span>
            <span className="stats-center-title">本局战绩对比 · MATCH STATS</span>
            <span className="stats-side-p2">
              <small>{p2.bankName} · {(p2.damageTenths / 10).toFixed(1)}x</small>
              {mode === 'PVE' ? 'AI' : 'P2'} · {CHARACTERS[p2.characterId].name}{result.winner === 'P2' ? ' (胜)' : ''} ●
            </span>
          </div>

          <div className="stats-rows">
            <div className="stats-row">
              <strong>{p1.hp} HP</strong>
              <span>剩余血量</span>
              <strong>{p2.hp} HP</strong>
            </div>
            <div className="stats-row">
              <strong>{p1.answered} 题（对 {p1.correct}）</strong>
              <span>总答题 / 答对题数</span>
              <strong>{p2.answered} 题（对 {p2.correct}）</strong>
            </div>
            <div className="stats-row">
              <strong className="stat-accent-green">{accuracyText(p1.correct, p1.answered)}</strong>
              <span>本局答题正确率</span>
              <strong className="stat-accent-cyan">{accuracyText(p2.correct, p2.answered)}</strong>
            </div>
            <div className="stats-row">
              <strong>{avgSpeedText(p1.responseTicks, p1.answered)}</strong>
              <span>平均答题用时</span>
              <strong>{avgSpeedText(p2.responseTicks, p2.answered)}</strong>
            </div>
            <div className="stats-row">
              <strong className="stat-accent-gold">× {p1.maxCombo} 连击</strong>
              <span>最高连击 MAX COMBO</span>
              <strong className="stat-accent-gold">× {p2.maxCombo} 连击</strong>
            </div>
            <div className="stats-row">
              <strong>{p1.ults} 次</strong>
              <span>主动必杀技释放</span>
              <strong>{p2.ults} 次</strong>
            </div>
          </div>
        </div>
      </section>

      <section className="wrongbook-section" aria-label="本局错题复盘">
        <div className="wrongbook-toolbar">
          <h2>错题复盘本 <span>WRONG ANSWER REVIEW</span></h2>
          <div className="wrongbook-tabs" role="tablist" aria-label="按阵营筛选错题">
            <button type="button" role="tab" aria-selected={filter === 'ALL'} className={filter === 'ALL' ? 'active' : ''}
              onClick={() => setFilter('ALL')}>
              全员对比 ({p1.wrong.length + p2.wrong.length})
            </button>
            <button type="button" role="tab" aria-selected={filter === 'P1'} className={filter === 'P1' ? 'active' : ''}
              onClick={() => setFilter('P1')}>
              P1 错题 ({p1.wrong.length})
            </button>
            <button type="button" role="tab" aria-selected={filter === 'P2'} className={filter === 'P2' ? 'active' : ''}
              onClick={() => setFilter('P2')}>
              {mode === 'PVE' ? 'AI' : 'P2'} 错题 ({p2.wrong.length})
            </button>
          </div>
        </div>

        <div className={'wrongbook-grid ' + (visibleSides.length === 1 ? 'single-col' : '')}>
          {visibleSides.map((side) => {
            const fighter = result.fighters[side]
            const charInfo = CHARACTERS[fighter.characterId]
            const totalMistakes = fighter.wrong.reduce((sum, item) => sum + item.count, 0)
            const sideLabel = mode === 'PVE' && side === 'P2' ? 'AI' : side

            return <article key={side} className="wrongbook-column" data-side={side}>
              <header className="wrongbook-col-head">
                <div>
                  <h3>
                    {sideLabel} 错题复盘本 · {charInfo.name}
                    <ArcadeBadge variant={fighter.wrong.length ? 'crimson' : 'emerald'}>
                      {fighter.wrong.length ? `${fighter.wrong.length} 道去重错题（共错 ${totalMistakes} 次）` : '0 错题'}
                    </ArcadeBadge>
                  </h3>
                  <p>使用题库：{fighter.bankName}（同题已自动合并去重）</p>
                </div>
                {fighter.wrong.length > 0 && (
                  <button type="button" className="copy-wrong-btn" onClick={() => void handleCopy(side)}>
                    <ArcadeIcon name={copiedSide === side ? 'check' : 'copy'} size={14} />
                    <span>{copiedSide === side ? '已复制' : '一键复制错题'}</span>
                  </button>
                )}
              </header>

              {fallbackCopy?.side === side && (
                <div className="fallback-copy-box">
                  <small>浏览器未授权剪贴板，请手动全选复制：</small>
                  <textarea readOnly value={fallbackCopy.text} rows={4} onFocus={(e) => e.currentTarget.select()} />
                </div>
              )}

              {fighter.wrong.length === 0 ? (
                <div className="wrongbook-perfect">
                  <span className="perfect-icon" aria-hidden="true"><ArcadeIcon name="perfect-crown" size={30} /></span>
                  <div>
                    <strong>本局零错题 · 完美发挥！</strong>
                    <p>{fighter.answered > 0 ? `共作答 ${fighter.answered} 题全部命中，保持这份手感！` : '本局未产生错题记录。'}</p>
                  </div>
                </div>
              ) : (
                <div className="wrongbook-list">
                  {fighter.wrong.map((item) => {
                    const readText = speechText({
                      id: item.questionId,
                      stem: item.stem,
                      options: ['', '', '', ''],
                      answer: 0,
                      speechText: item.speechText,
                    })
                    return <div key={item.questionId} className="wrong-item">
                      <div className="wrong-item-head">
                        <div className="wrong-stem-line">
                          <strong>{item.stem}</strong>
                          {item.phonetic && <span className="wrong-phonetic">{item.phonetic}</span>}
                        </div>
                        <div className="wrong-item-badges">
                          {readText && (
                            <button
                              type="button"
                              className="en-button"
                              disabled={!voice}
                              aria-label={voice ? `朗读 ${readText}` : '暂无离线英语语音'}
                              onClick={() => onSpeak(side, readText)}
                            ><ArcadeIcon name="volume-on" size={14} /> EN</button>
                          )}
                          {item.tag && <ArcadeBadge variant="slate">{item.tag}</ArcadeBadge>}
                          <ArcadeBadge variant="crimson">错 {item.count} 次</ArcadeBadge>
                        </div>
                      </div>
                      <div className="wrong-compare">
                        <div className="wrong-picked">
                          <span>你的误选：</span>
                          <strong>
                            {item.selected.map((s) => `${s.text}${s.count > 1 ? ` (×${s.count})` : ''}`).join('、')}
                          </strong>
                        </div>
                        <div className="wrong-correct">
                          <span><ArcadeIcon name="check" size={14} /> 正确答案：</span>
                          <strong>{item.correctText}</strong>
                        </div>
                      </div>
                      {item.explanation && <p className="wrong-explanation"><ArcadeIcon name="bulb" size={14} className="arcade-icon-inline" />{item.explanation}</p>}
                    </div>
                  })}
                </div>
              )}
            </article>
          })}
        </div>
      </section>
    </div>

    <footer
      className="result-footer"
      data-secondary-guard={!secondaryGuardOpen}
      inert={splashMounted}
      aria-hidden={splashMounted ? true : undefined}
    >
      <button
        type="button"
        className="primary-button replay-cta"
        disabled={!guardOpen}
        onClick={onRematch}
      >
        {guardOpen ? '↻ 再来一局（原班角色与题库）' : '↻ 防误触解锁中...'}
      </button>
      <button
        type="button"
        className="secondary-button"
        aria-disabled={!secondaryGuardOpen || undefined}
        onClick={() => { if (secondaryGuardOpen) onBackLobby() }}
      ><ArcadeIcon name="settings" size={16} /> 返回备战大厅（换角色/换题库）</button>
      <button
        type="button"
        className="secondary-button"
        aria-disabled={!secondaryGuardOpen || undefined}
        onClick={() => { if (secondaryGuardOpen) onBackHome() }}
      ><ArcadeIcon name="home" size={16} /> 返回首页</button>
    </footer>
  </main>
}
