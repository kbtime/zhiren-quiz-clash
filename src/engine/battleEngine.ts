// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { DEFAULT_TUNING, RULES, STEP_MS, ULT_URGENT_PULSE_MS, ticks, ultimateDamage, validDamageTenths, validateTuning } from '../config/tuning'
import type { Tuning } from '../config/tuning'
import { createAiState, planAiTick, resetAiRound } from './aiOpponent'
import { secondsLeft } from './battleIntro'
import { CHARACTER_IDS, CHOICES, SIDES, otherSide } from './battleTypes'
import type {
  BattleAction, BattleConfig, BattleIntent, BattleState, BattleUpdate,
  EventData, FighterState, HitKind, MatchFormat, Outcome, Phase, Question, QuestionSlot, RoundRecord, Side, WrongQuestion,
} from './battleTypes'
import { createDeck, drawQuestion } from './questionDeck'

type Draft = {
  -readonly [Key in keyof BattleState]: BattleState[Key]
}
type Transaction = { draft: Draft; emit: (event: EventData) => void }

// How many completed P1 answer durations the AI is allowed to remember.
const P1_SAMPLE_LIMIT = 5

function snapshot(config: BattleConfig): BattleConfig {
  if (!config.matchId || !Number.isFinite(config.seed) || !Number.isInteger(config.maxHp) || config.maxHp < 1 ||
      !Number.isInteger(config.mistakeHeal) || config.mistakeHeal < 0 ||
      [config.roundMs, config.questionMs].some((ms) => ms !== null && (!Number.isInteger(ms) || ms < STEP_MS))) {
    throw new Error('Invalid battle configuration')
  }
  const fighters = { ...config.fighters }
  for (const side of SIDES) {
    const fighter = fighters[side]
    const { questions } = fighter.bank
    if (!CHARACTER_IDS.includes(fighter.characterId) || questions.length < 4 ||
        new Set(questions.map((question) => question.id)).size !== questions.length ||
        questions.some((q) => !q.id || !q.stem.trim() || !CHOICES.includes(q.answer) || q.options.length !== 4 ||
          q.options.some((option) => !option.trim()))) throw new Error('Invalid fighter or bank: ' + side)
    fighters[side] = {
      ...fighter,
      damageTenths: validDamageTenths(fighter.damageTenths),
      bank: { ...fighter.bank, questions: questions.map((question) => ({ ...question, options: [...question.options] })) },
    }
  }
  const mode = config.mode ?? 'PVP'
  const aiDifficulty = config.aiDifficulty ?? 'normal'
  const matchFormat: MatchFormat = config.matchFormat ?? 'BO1'
  return { ...config, mode, aiDifficulty, matchFormat, fighters }
}

function ready(current: QuestionSlot['current'], openTick: number, questionMs: number | null): QuestionSlot {
  return { kind: 'READY', current, openTick, deadlineTick: questionMs === null ? null : openTick + ticks(questionMs) }
}

function recordWrong(existing: readonly WrongQuestion[], question: Question, chosenText: string): readonly WrongQuestion[] {
  const correctText = question.options[question.answer]
  const index = existing.findIndex((entry) => entry.questionId === question.id)
  if (index === -1) {
    return [...existing, {
      questionId: question.id,
      stem: question.stem,
      correctText,
      count: 1,
      selected: [{ text: chosenText, count: 1 }],
      tag: question.tag,
      explanation: question.explanation,
      speechText: question.speechText,
      phonetic: question.phonetic,
    }]
  }
  const prev = existing[index]!
  const choiceIndex = prev.selected.findIndex((item) => item.text === chosenText)
  const selected = choiceIndex === -1
    ? [...prev.selected, { text: chosenText, count: 1 }]
    : prev.selected.map((item, i) => i === choiceIndex ? { ...item, count: item.count + 1 } : item)
  const updated: WrongQuestion = { ...prev, count: prev.count + 1, selected }
  return existing.map((item, i) => i === index ? updated : item)
}

export function createBattle(input: BattleConfig, overrides: Partial<Tuning> = {}): BattleUpdate {
  const config = snapshot(input)
  const tuning = validateTuning(DEFAULT_TUNING, overrides)
  const phase: Phase = { kind: 'INTRO', elapsed: 0, duration: ticks(tuning.introMs) }
  const format: MatchFormat = config.matchFormat ?? 'BO1'
  const winsNeeded: 1 | 2 = format === 'BO3' ? 2 : 1
  function fighter(side: Side): FighterState {
    const { current, deck } = drawQuestion(createDeck(config.seed, side), config.fighters[side].bank.questions, config.matchId, side)
    return {
      hp: config.maxHp, shield: 1, charge: 0, ultWindowRemainingMs: 0, ultWindowTotalMs: 0, combo: 0, wrongStreak: 0,
      stunUntilTick: null, stunDuration: 0, slot: ready(current, 0, config.questionMs), deck,
      stats: { answered: 0, correct: 0, skipped: 0, responseTicks: 0, maxCombo: 0, ults: 0 },
      roundStats: { answered: 0, correct: 0 },
      wrong: [],
    }
  }
  const ai = config.mode === 'PVE' ? createAiState(config.seed, config.aiDifficulty ?? 'normal') : null
  return {
    state: {
      config,
      fighters: { P1: fighter('P1'), P2: fighter('P2') },
      tuning,
      phase,
      match: { format, round: 1, winsNeeded, wins: { P1: 0, P2: 0 }, history: [], totalFightTicks: 0 },
      ai,
      fightTick: 0,
      presentationTick: 0,
      inputEpoch: 0,
      nextEventSeq: 1,
    },
    events: [{ type: 'PHASE', from: null, to: 'INTRO', matchId: config.matchId, eventSeq: 0, fightTick: 0, tuning }],
  }
}

export { getIntroBeat, secondsLeft } from './battleIntro'
export type { IntroBeat, IntroBeatKind, IntroVoiceClip } from './battleIntro'

export function isStunned(fighter: FighterState, tick: number) {
  return fighter.stunUntilTick !== null && fighter.stunUntilTick > tick
}

export function isUltUrgent(state: BattleState, side: Side) {
  if (state.config.mode === 'PVE' && side === 'P2') return false
  const fighter = state.fighters[side]
  const urgentMs = state.tuning.ultUrgentMs
  return fighter.charge === RULES.chargeMax &&
    fighter.ultWindowTotalMs > 0 &&
    urgentMs > 0 &&
    fighter.ultWindowRemainingMs > 0 &&
    fighter.ultWindowRemainingMs <= urgentMs
}

function transition({ draft, emit }: Transaction, to: Phase) {
  const from = draft.phase.kind
  if (from === 'FIGHTING' || to.kind === 'FIGHTING' || from === 'PAUSED' || to.kind === 'PAUSED') draft.inputEpoch++
  draft.phase = to
  emit({ type: 'PHASE', from, to: to.kind })
}

function setFighter(draft: Draft, side: Side, fighter: FighterState) {
  draft.fighters = { ...draft.fighters, [side]: fighter }
}

function drawNext({ draft, emit }: Transaction, side: Side, openTick: number) {
  const fighter = draft.fighters[side]
  const { current, deck } = drawQuestion(fighter.deck, draft.config.fighters[side].bank.questions, draft.config.matchId, side)
  const slot: QuestionSlot = draft.fightTick >= openTick
    ? ready(current, openTick, draft.config.questionMs)
    : { kind: 'WAIT_OPEN', current, openTick }
  emit({ type: 'QUESTION_SHOWN', side, token: current.token })
  if (slot.kind === 'READY') emit({ type: 'QUESTION_READY', side, token: current.token })
  setFighter(draft, side, { ...fighter, deck, slot })
}

function updateQuestion(tx: Transaction, side: Side) {
  const { draft, emit } = tx
  let fighter = draft.fighters[side]
  const { slot } = fighter
  const now = draft.fightTick
  if (fighter.stunUntilTick !== null && now >= fighter.stunUntilTick) {
    fighter = { ...fighter, stunUntilTick: null, stunDuration: 0 }
    setFighter(draft, side, fighter)
    emit({ type: 'STUN_ENDED', side })
    // Recovering from the stun shakes the AI: the next question runs rattled.
    if (side === 'P2' && draft.ai) draft.ai = { ...draft.ai, rattledQuestionsLeft: 1 }
  }
  if (slot.kind === 'FEEDBACK' && now >= slot.switchTick) {
    drawNext(tx, side, slot.openTick)
  } else if (slot.kind === 'WAIT_OPEN' && now >= slot.openTick) {
    setFighter(draft, side, { ...fighter, slot: ready(slot.current, slot.openTick, draft.config.questionMs) })
    emit({ type: 'QUESTION_READY', side, token: slot.current.token })
  } else if (slot.kind === 'READY' && slot.deadlineTick !== null && now >= slot.deadlineTick) {
    emit({ type: 'QUESTION_SKIPPED', side, token: slot.current.token })
    setFighter(draft, side, { ...fighter, combo: 0, wrongStreak: 0, stats: { ...fighter.stats, skipped: fighter.stats.skipped + 1 } })
    drawNext(tx, side, now)
  }
}

function updateUltWindow({ draft, emit }: Transaction, side: Side) {
  if (draft.config.mode === 'PVE' && side === 'P2') return
  const fighter = draft.fighters[side]
  if (fighter.charge < RULES.chargeMax || fighter.ultWindowTotalMs <= 0) return
  const prev = fighter.ultWindowRemainingMs
  const next = Math.max(0, prev - STEP_MS)
  if (next === 0) {
    setFighter(draft, side, { ...fighter, charge: 0, ultWindowRemainingMs: 0, ultWindowTotalMs: 0 })
    emit({ type: 'ULT_EXPIRED', side })
    return
  }
  setFighter(draft, side, { ...fighter, ultWindowRemainingMs: next })
  const urgentMs = draft.tuning.ultUrgentMs
  if (urgentMs > 0 && next <= urgentMs) {
    const enteredUrgent = prev > urgentMs
    const crossedPulse = Math.ceil(next / ULT_URGENT_PULSE_MS) < Math.ceil(prev / ULT_URGENT_PULSE_MS)
    if (enteredUrgent || crossedPulse) {
      emit({ type: 'ULT_URGENT_PULSE', side, remainingMs: next })
    }
  }
}

function hit({ draft, emit }: Transaction, attacker: Side, kind: HitKind, rawDamage: number,
  characterId = draft.config.fighters[attacker].characterId) {
  const target = otherSide(attacker)
  const fighter = draft.fighters[target]
  const shieldBroken = fighter.shield === 1
  const damage = shieldBroken && kind !== 'ULT' ? Math.round(rawDamage * (100 - RULES.shieldMitigation) / 100) : rawDamage
  const hpLost = Math.min(fighter.hp, damage)
  setFighter(draft, target, { ...fighter, shield: 0, hp: fighter.hp - hpLost })
  emit({ type: 'HIT', attacker, target, characterId, kind, rawDamage, hpLost, shieldBroken })
}

function buildOutcome(draft: Draft, winner: Side | 'DRAW', reason: Outcome['reason'], decidedBy: Outcome['decidedBy'],
  wins: BattleState['match']['wins'], history: readonly RoundRecord[], totalFightTicks: number, finishedByUlt: boolean): Outcome {
  const sideOutcome = (side: Side) => {
    const fighter = draft.fighters[side]
    const cfg = draft.config.fighters[side]
    return {
      ...fighter.stats,
      hp: fighter.hp,
      wrong: fighter.wrong,
      characterId: cfg.characterId,
      bankId: cfg.bank.id,
      bankName: cfg.bank.name,
      damageTenths: cfg.damageTenths,
    }
  }
  return {
    winner,
    reason,
    decidedBy,
    matchFormat: draft.match.format,
    wins,
    rounds: history,
    durationTicks: totalFightTicks,
    maxHp: draft.config.maxHp,
    finishedByUlt: reason === 'KO' && finishedByUlt,
    fighters: { P1: sideOutcome('P1'), P2: sideOutcome('P2') },
  }
}

function finish(tx: Transaction, reason: Outcome['reason'], koByUlt = false) {
  const { draft, emit } = tx
  const { P1, P2 } = draft.fighters
  const hpDiff = P1.hp - P2.hp
  const p1Acc = draft.match.round === 1 ? P1.stats : P1.roundStats
  const p2Acc = draft.match.round === 1 ? P2.stats : P2.roundStats
  const accuracyDiff = reason === 'TIME_OVER'
    ? p1Acc.correct * Math.max(1, p2Acc.answered) - p2Acc.correct * Math.max(1, p1Acc.answered)
    : 0
  const difference = hpDiff || accuracyDiff
  const roundWinner: Side | 'DRAW' = difference === 0 ? 'DRAW' : difference > 0 ? 'P1' : 'P2'
  const decidedBy: Outcome['decidedBy'] = hpDiff ? 'HP' : accuracyDiff ? 'ACCURACY' : 'TIE'
  const wins = {
    P1: draft.match.wins.P1 + (roundWinner === 'P1' ? 1 : 0),
    P2: draft.match.wins.P2 + (roundWinner === 'P2' ? 1 : 0),
  }
  const roundRecord: RoundRecord = {
    round: draft.match.round,
    winner: roundWinner,
    reason,
    decidedBy,
    hp: { P1: P1.hp, P2: P2.hp },
  }
  const history = [...draft.match.history, roundRecord]
  const totalFightTicks = draft.match.totalFightTicks + draft.fightTick
  draft.match = { ...draft.match, wins, history, totalFightTicks }

  const maxRounds = draft.match.format === 'BO3' ? 3 : 1
  const matchEnded = draft.match.format === 'BO1' ||
    wins.P1 >= draft.match.winsNeeded ||
    wins.P2 >= draft.match.winsNeeded ||
    draft.match.round >= maxRounds
  if (!matchEnded) {
    emit({ type: 'ROUND_FINISHED', round: roundRecord.round, winner: roundWinner, reason, wins })
    transition(tx, {
      kind: 'ROUND_OVER',
      elapsed: 0,
      duration: ticks(draft.tuning.roundOverMs),
      round: roundRecord.round,
      winner: roundWinner,
      reason,
      decidedBy,
    })
    return
  }

  const finalWinner: Side | 'DRAW' = draft.match.format === 'BO3'
    ? (wins.P1 > wins.P2 ? 'P1' : wins.P2 > wins.P1 ? 'P2' : 'DRAW')
    : roundWinner
  const finalDecidedBy: Outcome['decidedBy'] = finalWinner === 'DRAW'
    ? 'TIE'
    : (draft.match.format === 'BO3' && roundWinner !== finalWinner ? 'HP' : decidedBy)
  const result = buildOutcome(draft, finalWinner, reason, finalDecidedBy, wins, history, totalFightTicks, koByUlt)
  transition(tx, { kind: reason === 'KO' ? 'KO_SLOWMO' : 'TIME_OVER', elapsed: 0, duration: ticks(draft.tuning.finishMs), result })
  emit({ type: 'FINISHED', result })
}

function startNextRound(tx: Transaction) {
  const { draft } = tx
  draft.fightTick = 0
  draft.match = { ...draft.match, round: draft.match.round + 1 }
  for (const side of SIDES) {
    const prev = draft.fighters[side]
    const { current, deck } = drawQuestion(prev.deck, draft.config.fighters[side].bank.questions, draft.config.matchId, side)
    setFighter(draft, side, {
      hp: draft.config.maxHp,
      shield: 1,
      charge: 0,
      ultWindowRemainingMs: 0,
      ultWindowTotalMs: 0,
      combo: 0,
      wrongStreak: 0,
      stunUntilTick: null,
      stunDuration: 0,
      slot: ready(current, 0, draft.config.questionMs),
      deck,
      stats: prev.stats,
      roundStats: { answered: 0, correct: 0 },
      wrong: prev.wrong,
    })
  }
  if (draft.ai) draft.ai = resetAiRound(draft.ai)
  transition(tx, { kind: 'INTRO', elapsed: 0, duration: ticks(draft.tuning.introMs) })
}

function applyAnswer(tx: Transaction, intent: Extract<BattleIntent, { type: 'ANSWER' }>) {
  const { draft, emit } = tx
  const { side, choice } = intent
  const fighter = draft.fighters[side]
  const { slot } = fighter
  if (slot.kind !== 'READY' || slot.current.token !== intent.token || !CHOICES.includes(choice)) return null

  const correct = choice === slot.current.correctIndex
  const combo = correct ? fighter.combo + 1 : 0
  const wrongStreak = correct ? 0 : fighter.wrongStreak + 1
  const { tuning, fightTick } = draft
  const stunDuration = correct ? 0 : ticks(Math.min(tuning.stunMaxMs, tuning.stunBaseMs + (wrongStreak - 1) * tuning.stunStepMs))
  const reveal = correct ? ticks(tuning.correctMs) : Math.min(stunDuration, ticks(tuning.wrongRevealMs))
  const charge = correct ? Math.min(RULES.chargeMax, fighter.charge + 1)
    : fighter.charge === RULES.chargeMax ? fighter.charge : Math.max(0, fighter.charge - 1)
  const reachedFull = charge === RULES.chargeMax && fighter.charge < charge
  const aiControlled = draft.config.mode === 'PVE' && side === 'P2'
  const ultWindowTotalMs = reachedFull ? (aiControlled ? 0 : tuning.ultWindowMs) : fighter.ultWindowTotalMs
  const ultWindowRemainingMs = reachedFull ? (aiControlled ? 0 : tuning.ultWindowMs) : fighter.ultWindowRemainingMs
  const reforged = correct && combo % RULES.shieldCombo === 0 && fighter.shield === 0
  const wrong = correct ? fighter.wrong : recordWrong(fighter.wrong, slot.current.question, slot.current.shown[choice])
  setFighter(draft, side, {
    ...fighter, combo, wrongStreak, charge, ultWindowRemainingMs, ultWindowTotalMs, stunDuration, wrong,
    shield: reforged ? 1 : fighter.shield,
    stunUntilTick: correct ? null : fightTick + stunDuration,
    slot: {
      kind: 'FEEDBACK', current: slot.current, chosen: choice, correct,
      switchTick: fightTick + reveal, openTick: fightTick + (correct ? reveal : stunDuration),
    },
    stats: {
      ...fighter.stats,
      answered: fighter.stats.answered + 1,
      correct: fighter.stats.correct + Number(correct),
      responseTicks: fighter.stats.responseTicks + fightTick - slot.openTick,
      maxCombo: Math.max(fighter.stats.maxCombo, combo),
    },
    roundStats: {
      answered: fighter.roundStats.answered + 1,
      correct: fighter.roundStats.correct + Number(correct),
    },
  })
  emit({ type: 'ANSWER', side, token: slot.current.token, choice, correct, combo })
  if (reforged) emit({ type: 'SHIELD_REFORGED', side })
  if (reachedFull) emit({ type: 'ULT_READY', side })
  if (draft.ai) {
    if (side === 'P1') {
      // Only a completed P1 answer is ever observed; an in-flight press stays hidden.
      // Cap a single ambushed/idle answer so one AFK question cannot skew the recent-5 pace window.
      const sample = Math.min(ticks(15_000), Math.max(0, fightTick - slot.openTick))
      const samples = [...draft.ai.p1AnswerSamplesTicks, sample].slice(-P1_SAMPLE_LIMIT)
      draft.ai = { ...draft.ai, p1AnswerSamplesTicks: samples }
    } else if (draft.config.mode === 'PVE') {
      draft.ai = {
        ...draft.ai,
        streakCorrect: correct ? draft.ai.streakCorrect + 1 : 0,
        streakWrong: correct ? 0 : draft.ai.streakWrong + 1,
        rattledQuestionsLeft: 0,
      }
    }
  }
  if (reveal === 0) drawNext(tx, side, fightTick + stunDuration)
  return { side, correct, combo }
}

function fighting(tx: Transaction, intents: readonly BattleIntent[]) {
  const { draft, emit } = tx
  const previousSeconds = secondsLeft(draft)
  draft.fightTick++
  const remaining = secondsLeft(draft)
  if (remaining === 0) {
    finish(tx, 'TIME_OVER')
    return
  }
  if (remaining !== null && remaining !== previousSeconds) emit({ type: 'CLOCK_SECOND', secondsLeft: remaining })

  for (const side of SIDES) {
    updateQuestion(tx, side)
    updateUltWindow(tx, side)
  }

  const maxSeq = intents.reduce((max, intent) => Math.max(max, intent.seq), -1)
  let combined: readonly BattleIntent[] = intents
  if (draft.ai) {
    const planned = planAiTick(draft, maxSeq + 1)
    draft.ai = planned.next
    if (planned.warned && planned.next.ult.kind === 'WARNING') {
      emit({ type: 'AI_ULT_WARNING', side: 'P2', durationTicks: planned.next.ult.totalTicks })
    }
    if (planned.intents.length) combined = [...intents, ...planned.intents]
  }

  const beforeAnswers = draft.fighters
  const isPve = draft.config.mode === 'PVE'
  const ordered = combined.filter((intent) => {
    if (intent.matchId !== draft.config.matchId || intent.inputEpoch !== draft.inputEpoch || !SIDES.includes(intent.side)) {
      return false
    }
    if (isPve && intent.side === 'P2' && intent.source !== 'ai') return false
    if (!isPve && intent.source === 'ai') return false
    return true
  }).sort((a, b) => a.seq - b.seq)

  const applied = new Set<Side>()
  const answers = []
  for (const intent of ordered) {
    if (intent.type !== 'ANSWER' || applied.has(intent.side)) continue
    const answer = applyAnswer(tx, intent)
    if (answer) {
      applied.add(intent.side)
      answers.push(answer)
    }
  }

  // Answer effects on both shields are committed before either attack is applied.
  for (const { side, correct, combo } of answers) {
    if (!correct) continue
    const triple = combo % 3 === 0
    const per = RULES.comboPercent[combo < 2 ? 0 : combo < 5 ? 1 : 2]
    const rawDamage = Math.round((RULES.baseDamage * per + (triple ? RULES.tripleBonus * 100 : 0)) *
      draft.config.fighters[side].damageTenths / 1000)
    hit(tx, side, triple ? 'TRIPLE' : 'NORMAL', rawDamage)
  }
  if (SIDES.some((side) => draft.fighters[side].hp === 0)) {
    finish(tx, 'KO')
    return
  }

  for (const { side, correct } of answers) {
    if (correct || draft.config.mistakeHeal === 0) continue
    const target = otherSide(side)
    const fighter = draft.fighters[target]
    const restored = Math.min(draft.config.maxHp - fighter.hp, draft.config.mistakeHeal)
    if (restored > 0) setFighter(draft, target, { ...fighter, hp: fighter.hp + restored })
    emit({ type: 'HEAL', target, restored, atCap: restored === 0 })
  }

  const request = ordered.find(({ type, side, source }) =>
    type === 'ULT' &&
    beforeAnswers[side].charge === RULES.chargeMax &&
    (source !== 'ai' || !isStunned(draft.fighters[side], draft.fightTick)))
  if (request) {
    const { side } = request
    const fighter = draft.fighters[side]
    const config = draft.config.fighters[side]
    const cast = { side, characterId: config.characterId, rawDamage: ultimateDamage(config.damageTenths),
      duration: ticks(draft.tuning.ultMs), zoom: draft.tuning.cameraZoom }
    setFighter(draft, side, {
      ...fighter,
      charge: 0,
      ultWindowRemainingMs: 0,
      ultWindowTotalMs: 0,
      stats: { ...fighter.stats, ults: fighter.stats.ults + 1 },
    })
    if (side === 'P2' && draft.ai) {
      draft.ai = { ...draft.ai, ult: { kind: 'EMPTY' }, ultHoldSinceTick: null }
    }
    transition(tx, { kind: 'ULT_CUTSCENE', elapsed: 0, cast })
    emit({ type: 'ULT_START', cast })
  }
}

function step(tx: Transaction, intents: readonly BattleIntent[]) {
  const { draft, emit } = tx
  const { phase } = draft
  if (phase.kind === 'PAUSED' || (phase.kind === 'RESULT' && draft.presentationTick >= phase.restartReadyTick)) return
  draft.presentationTick++
  switch (phase.kind) {
    case 'INTRO':
      if (phase.elapsed + 1 >= phase.duration) {
        transition(tx, { kind: 'FIGHTING' })
        for (const side of SIDES) emit({ type: 'QUESTION_READY', side, token: draft.fighters[side].slot.current.token })
      } else draft.phase = { ...phase, elapsed: phase.elapsed + 1 }
      break
    case 'FIGHTING':
      fighting(tx, intents)
      break
    case 'ULT_CUTSCENE':
      if (phase.elapsed + 1 < phase.cast.duration) {
        draft.phase = { ...phase, elapsed: phase.elapsed + 1 }
      } else {
        hit(tx, phase.cast.side, 'ULT', phase.cast.rawDamage, phase.cast.characterId)
        // Taking a full P1 ultimate leaves the AI shaken for the next question.
        if (phase.cast.side === 'P1' && draft.ai) draft.ai = { ...draft.ai, rattledQuestionsLeft: 1 }
        if (draft.fighters[otherSide(phase.cast.side)].hp === 0) finish(tx, 'KO', true)
        else transition(tx, { kind: 'FIGHTING' })
      }
      break
    case 'ROUND_OVER':
      if (phase.elapsed + 1 >= phase.duration) {
        startNextRound(tx)
      } else draft.phase = { ...phase, elapsed: phase.elapsed + 1 }
      break
    case 'KO_SLOWMO':
    case 'TIME_OVER':
      if (phase.elapsed + 1 >= phase.duration) {
        transition(tx, { kind: 'RESULT', result: phase.result, restartReadyTick: draft.presentationTick + ticks(draft.tuning.resultGuardMs) })
      } else draft.phase = { ...phase, elapsed: phase.elapsed + 1 }
      break
  }
}

export function reduceBattle(state: BattleState, action: BattleAction): BattleUpdate {
  const draft: Draft = { ...state }
  const events: BattleUpdate['events'][number][] = []
  const tx: Transaction = {
    draft,
    emit: (event) => events.push({
      ...event, matchId: draft.config.matchId, eventSeq: draft.nextEventSeq++, fightTick: draft.fightTick, tuning: draft.tuning,
    }),
  }
  const { phase } = draft
  switch (action.type) {
    case 'STEP':
      step(tx, action.intents)
      if (draft.presentationTick === state.presentationTick) return { state, events }
      break
    case 'PAUSE':
      if (phase.kind === 'FIGHTING' || (action.cause !== 'manual' &&
        (phase.kind === 'INTRO' || phase.kind === 'ULT_CUTSCENE'))) {
        transition(tx, { kind: 'PAUSED', resume: phase, cause: action.cause })
      } else return { state, events }
      break
    case 'RESUME':
      if (phase.kind === 'PAUSED') transition(tx, phase.resume)
      break
    case 'TUNING':
      draft.tuning = validateTuning(state.tuning, action.changes)
      break
    case 'DAMAGE':
    case 'CHARACTER': {
      const { side } = action
      const fighter = draft.config.fighters[side]
      const update = action.type === 'DAMAGE'
        ? { damageTenths: validDamageTenths(action.tenths, fighter.damageTenths) }
        : { characterId: CHARACTER_IDS.includes(action.id) ? action.id : fighter.characterId }
      draft.config = { ...draft.config, fighters: { ...draft.config.fighters, [side]: { ...fighter, ...update } } }
      break
    }
  }
  return { state: draft, events }
}
