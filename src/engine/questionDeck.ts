// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { CHOICES } from './battleTypes'
import type { Choice, DeckState, Options, Question, QuestionOccurrence, Side } from './battleTypes'

function random(state: number): [number, number] {
  let value = state + 0x6d2b79f5 | 0
  const next = value
  value = Math.imul(value ^ value >>> 15, value | 1)
  value ^= value + Math.imul(value ^ value >>> 7, value | 61)
  return [next, ((value ^ value >>> 14) >>> 0) / 4294967296]
}

function shuffled<T>(input: readonly T[], state: number): [T[], number] {
  const values = [...input]
  for (let i = values.length - 1; i > 0; i--) {
    const [next, unit] = random(state)
    const j = Math.floor(unit * (i + 1))
    ;[values[i], values[j]] = [values[j]!, values[i]!]
    state = next
  }
  return [values, state]
}

export function createDeck(seed: number, side: Side): DeckState {
  const salt = side === 'P1' ? 0x727fbb10 : 0x928fdca7
  return {
    orderRng: seed ^ salt,
    optionRng: seed ^ salt ^ 0x9e3779b9,
    cursor: 0,
    order: [],
    lastIndex: null,
    drawSeq: 0,
  }
}

export function drawQuestion(deck: DeckState, questions: readonly Question[], matchId: string, side: Side) {
  let { order, orderRng, cursor } = deck
  if (cursor >= order.length) {
    const [cycle, next] = shuffled(questions.map((_, i) => i), orderRng)
    orderRng = next
    if (cycle.length > 1 && cycle[0] === deck.lastIndex) {
      const [swapRng, unit] = random(orderRng)
      const index = 1 + Math.floor(unit * (cycle.length - 1))
      ;[cycle[0], cycle[index]] = [cycle[index]!, cycle[0]!]
      orderRng = swapRng
    }
    order = cycle
    cursor = 0
  }
  const index = order[cursor]
  const question = index === undefined ? undefined : questions[index]
  if (!question) throw new Error('Cannot draw from an empty or inconsistent question deck')
  const [permutation, optionRng] = shuffled(CHOICES, deck.optionRng)
  const drawSeq = deck.drawSeq + 1
  const current: QuestionOccurrence = {
    question,
    token: matchId + '/' + side + '/' + drawSeq,
    shown: permutation.map((choice) => question.options[choice]) as unknown as Options,
    correctIndex: permutation.indexOf(question.answer) as Choice,
  }
  return {
    current,
    deck: { order, orderRng, optionRng, cursor: cursor + 1, lastIndex: index!, drawSeq },
  }
}
