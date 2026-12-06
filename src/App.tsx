// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { Suspense, lazy, useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import type { SoundSettings } from './components/TuningDrawer'
import { resolvePerfMode, togglePerfModePreference } from './config/perfMode'
import { DEFAULT_TUNING } from './config/tuning'
import type { Tuning } from './config/tuning'
import { AudioEngine } from './engine/audioEngine'
import type { BankSnapshot, BattleConfig, BattleMode, Outcome, Question, Side } from './engine/battleTypes'
import { HomePage } from './pages/HomePage'
import { activeQuestionsOf, detectBankLanguage } from './storage/bankSchema'
import type { QuestionDraftInput, QuizClashFullBackup } from './storage/bankSchema'
import { BankStore } from './storage/bankStore'
import type { Preferences } from './storage/bankStore'

const LobbyPage = lazy(() =>
  import('./pages/LobbyPage').then((m) => ({ default: m.LobbyPage })),
)
const BattlePage = lazy(() =>
  import('./pages/BattlePage').then((m) => ({ default: m.BattlePage })),
)
const ResultPage = lazy(() =>
  import('./pages/ResultPage').then((m) => ({ default: m.ResultPage })),
)
const BankManagerModal = lazy(() =>
  import('./components/BankManagerModal').then((m) => ({ default: m.BankManagerModal })),
)

type Page = 'home' | 'lobby' | 'battle' | 'result'

const nextSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]!

export function App() {
  const [store] = useState(() => new BankStore())
  const [audio] = useState(() => new AudioEngine())
  const storeView = useSyncExternalStore(store.subscribe, store.getSnapshot)

  const [page, setPage] = useState<Page>('home')
  const [mode, setMode] = useState<BattleMode>('PVP')
  const [bankManagerOpen, setBankManagerOpen] = useState(false)
  const [muted, setMuted] = useState(false)
  const [voice, setVoice] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [battleConfig, setBattleConfig] = useState<BattleConfig | null>(null)
  const [battleNonce, setBattleNonce] = useState(0)
  const [lastOutcome, setLastOutcome] = useState<{ result: Outcome; restartReady: boolean; tuning: Tuning } | null>(null)

  const { custom, categories = [], preferences } = storeView.snapshot
  const sound: SoundSettings = preferences.audio
  const perfMode = resolvePerfMode(preferences.perfMode)

  useEffect(() => {
    void store.open()
    return () => store.close()
  }, [store])

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.perf = perfMode
    }
  }, [perfMode])

  useEffect(() => audio.connect(setVoice), [audio])
  useEffect(() => {
    audio.configure({ ...sound, muted })
  }, [audio, sound, muted])

  useEffect(() => {
    if (page === 'lobby') {
      void import('./pages/BattlePage')
    }
  }, [page])

  // Character-select lobby owns a dedicated seamless BGM loop (decoded on demand).
  // Leaving the lobby for home/battle tears it down so it never stacks with bgm_battle.
  useEffect(() => {
    if (page !== 'lobby') return
    audio.startLobbyBgm()
    return () => audio.stopLobbyBgm()
  }, [audio, page])

  useEffect(() => {
    const syncFs = () => setIsFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', syncFs)
    return () => document.removeEventListener('fullscreenchange', syncFs)
  }, [])

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen?.().catch(() => {})
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => {})
    }
  }, [])

  const togglePerfMode = useCallback(() => {
    const nextPref = togglePerfModePreference(perfMode)
    void store.commit({
      type: 'UPDATE_PREFERENCES',
      updater: (current) => ({ ...current, perfMode: nextPref }),
    })
  }, [perfMode, store])

  const updatePreferences = useCallback((updater: (current: Preferences) => Preferences) => {
    void store.commit({ type: 'UPDATE_PREFERENCES', updater })
  }, [store])

  const setSound = useCallback((nextSound: SoundSettings) => {
    void store.commit({
      type: 'UPDATE_PREFERENCES',
      updater: (current) => ({ ...current, audio: nextSound }),
    })
  }, [store])

  const cancelSpeech = useCallback(() => {
    audio.cancelSpeech()
  }, [audio])

  const startBattleFromLobby = useCallback((banks: { P1: BankSnapshot; P2: BankSnapshot }) => {
    const { snapshot } = store.getSnapshot()
    const picks = snapshot.preferences.picks[mode]
    const rawP1Bank = banks.P1
    const rawP2Bank = banks.P2
    const p1Active = activeQuestionsOf(rawP1Bank)
    const p2Active = activeQuestionsOf(rawP2Bank)
    if (p1Active.length < 4 || p2Active.length < 4) return
    const p1Bank: BankSnapshot = p1Active.length === rawP1Bank.questions.length
      ? rawP1Bank
      : { ...rawP1Bank, questions: p1Active, language: detectBankLanguage(p1Active) }
    const p2Bank: BankSnapshot = p2Active.length === rawP2Bank.questions.length
      ? rawP2Bank
      : { ...rawP2Bank, questions: p2Active, language: detectBankLanguage(p2Active) }
    const nonce = battleNonce + 1
    setBattleNonce(nonce)
    setLastOutcome(null)
    setBattleConfig({
      matchId: `match-${nonce}`,
      seed: nextSeed(),
      mode,
      aiDifficulty: snapshot.preferences.aiDifficulty,
      matchFormat: snapshot.preferences.rules.matchFormat,
      maxHp: snapshot.preferences.rules.maxHp,
      roundMs: snapshot.preferences.rules.roundMs,
      questionMs: snapshot.preferences.rules.questionMs,
      mistakeHeal: snapshot.preferences.rules.mistakeHeal,
      fighters: {
        P1: { characterId: picks.P1.characterId, bank: p1Bank, damageTenths: picks.P1.damageTenths },
        P2: { characterId: picks.P2.characterId, bank: p2Bank, damageTenths: picks.P2.damageTenths },
      },
    })
    setPage('battle')
  }, [battleNonce, mode, store])

  const handleFinish = useCallback((result: Outcome, restartReady: boolean, tuning: Tuning = DEFAULT_TUNING) => {
    setLastOutcome({ result, restartReady, tuning })
    setPage('result')
  }, [])

  const handleRematch = useCallback(() => {
    audio.stopBattleAudio()
    if (!battleConfig) {
      setPage('lobby')
      return
    }
    const nonce = battleNonce + 1
    setBattleNonce(nonce)
    setLastOutcome(null)
    setBattleConfig({
      ...battleConfig,
      matchId: `match-${nonce}`,
      seed: nextSeed(),
    })
    setPage('battle')
  }, [audio, battleConfig, battleNonce])

  const handleImportBank = useCallback(async (bank: BankSnapshot, sides: readonly Side[]) => {
    const res = await store.commit({
      type: 'IMPORT',
      bank,
      useIn: sides.length ? { mode, sides } : undefined,
    })
    return res.ok
  }, [mode, store])

  const handleRenameBank = useCallback(async (bankId: string, name: string) => {
    const res = await store.commit({ type: 'RENAME', bankId, name })
    return res.ok
  }, [store])

  const handleDeleteBank = useCallback(async (bankId: string) => {
    const res = await store.commit({ type: 'DELETE', bankId })
    return res.ok
  }, [store])

  const handleUpdateQuestion = useCallback((bankId: string, questionId: string, nextQuestion: Question) => {
    return store.updateQuestion(bankId, questionId, nextQuestion)
  }, [store])

  const handleCreateCategory = useCallback((name: string) => {
    return store.createCategory(name)
  }, [store])

  const handleRenameCategory = useCallback((oldName: string, newName: string) => {
    return store.renameCategory(oldName, newName)
  }, [store])

  const handleDeleteCategory = useCallback((name: string) => {
    return store.deleteCategory(name)
  }, [store])

  const handleSetBankCategory = useCallback((bankId: string, category: string | undefined) => {
    return store.setBankCategory(bankId, category)
  }, [store])

  const handleAddQuestion = useCallback((bankId: string, nextQuestion: QuestionDraftInput) => {
    return store.addQuestion(bankId, nextQuestion)
  }, [store])

  const handleToggleQuestionDisabled = useCallback((bankId: string, questionId: string, disabled: boolean) => {
    return store.toggleQuestionDisabled(bankId, questionId, disabled)
  }, [store])

  const handleRenameUncategorized = useCallback((newName: string) => {
    return store.renameUncategorizedToCategory(newName)
  }, [store])

  const handleRestoreBackup = useCallback((
    backupData: Readonly<Pick<QuizClashFullBackup, 'categories' | 'custom'>>,
    restoreMode: 'merge' | 'replace',
  ) => {
    return store.restoreBackup(backupData, restoreMode)
  }, [store])

  return <>
    {page === 'home' && (
      <HomePage
        customBanks={custom}
        muted={muted}
        onToggleMute={() => setMuted((m) => !m)}
        onToggleFullscreen={toggleFullscreen}
        isFullscreen={isFullscreen}
        perfMode={perfMode}
        onTogglePerfMode={togglePerfMode}
        onStartPvp={() => { setMode('PVP'); setPage('lobby') }}
        onStartPve={() => { setMode('PVE'); setPage('lobby') }}
        onOpenBankManager={() => setBankManagerOpen(true)}
        onPreviewUltSfx={() => { audio.playPreviewClick() }}
      />
    )}

    {page === 'lobby' && (
      <Suspense fallback={null}>
        <LobbyPage
          mode={mode}
          onChangeMode={setMode}
          preferences={preferences}
          onUpdatePreferences={updatePreferences}
          customBanks={custom}
          categories={categories}
          muted={muted}
          onToggleMute={() => setMuted((m) => !m)}
          onBackHome={() => setPage('home')}
          onOpenBankManager={() => setBankManagerOpen(true)}
          onStartBattle={startBattleFromLobby}
        />
      </Suspense>
    )}

    {page === 'battle' && battleConfig && (
      <Suspense fallback={null}>
        <BattlePage
          key={battleConfig.matchId}
          config={battleConfig}
          audio={audio}
          voice={voice}
          muted={muted}
          onToggleMute={() => setMuted((m) => !m)}
          sound={sound}
          setSound={setSound}
          perfMode={perfMode}
          onFinish={handleFinish}
          onExitLobby={() => { setLastOutcome(null); setPage('lobby') }}
          onExitHome={() => { setLastOutcome(null); setPage('home') }}
        />
      </Suspense>
    )}

    {page === 'result' && lastOutcome && (
      <Suspense fallback={null}>
        <ResultPage
          result={lastOutcome.result}
          mode={battleConfig?.mode ?? mode}
          aiDifficulty={battleConfig?.aiDifficulty ?? preferences.aiDifficulty}
          restartReady={lastOutcome.restartReady}
          mvpSplashMs={lastOutcome.tuning.mvpSplashMs}
          mvpSplashSkipMs={lastOutcome.tuning.mvpSplashSkipMs}
          resultGuardMs={lastOutcome.tuning.resultGuardMs}
          voice={voice && sound.en && !muted}
          onSpeak={(side, text) => audio.speak(side, text)}
          onCancelSpeech={cancelSpeech}
          onRematch={handleRematch}
          onBackLobby={() => { audio.stopBattleAudio(); setPage('lobby') }}
          onBackHome={() => { audio.stopBattleAudio(); setPage('home') }}
        />
      </Suspense>
    )}

    {bankManagerOpen && (
      <Suspense fallback={null}>
        <BankManagerModal
          storeView={storeView}
          activeMode={mode}
          voice={voice && sound.en && !muted}
          onSpeak={(text) => audio.speak('P1', text)}
          onCancelSpeech={cancelSpeech}
          onImportBank={handleImportBank}
          onRenameBank={handleRenameBank}
          onDeleteBank={handleDeleteBank}
          onUpdateQuestion={handleUpdateQuestion}
          onAddQuestion={handleAddQuestion}
          onToggleQuestionDisabled={handleToggleQuestionDisabled}
          onCreateCategory={handleCreateCategory}
          onRenameCategory={handleRenameCategory}
          onRenameUncategorized={handleRenameUncategorized}
          onDeleteCategory={handleDeleteCategory}
          onSetBankCategory={handleSetBankCategory}
          onRestoreBackup={handleRestoreBackup}
          onClose={() => setBankManagerOpen(false)}
        />
      </Suspense>
    )}
  </>
}
