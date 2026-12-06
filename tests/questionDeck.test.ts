import { expect, test } from 'vitest'
import { createDeck, drawQuestion } from '../src/engine/questionDeck'
import { bank } from './fixtures'

test.each([4, 35])('completes 1000 shuffled cycles of %i without adjacent repeats', (size) => {
  const questions = bank(size).questions
  let deck = createDeck(64, 'P1')
  let last = ''
  for (let round = 0; round < 1000; round++) {
    const seen = new Set()
    for (let i = 0; i < size; i++) {
      const draw = drawQuestion(deck, questions, 'match', 'P1')
      const { question, shown, correctIndex } = draw.current
      expect(question.id).not.toBe(last)
      expect(shown[correctIndex]).toBe(question.options[question.answer])
      seen.add(question.id)
      last = question.id
      deck = draw.deck
    }
    expect(seen.size).toBe(size)
  }
})

test('same seed replays while sides and draws maintain separate sequences and tokens', () => {
  const { questions } = bank()
  function sequence(side: 'P1' | 'P2') {
    let deck = createDeck(0, side)
    return Array.from({ length: 200 }, () => {
      const draw = drawQuestion(deck, questions, 'one', side)
      deck = draw.deck
      return draw.current
    })
  }
  const p1 = sequence('P1')
  expect(p1).toEqual(sequence('P1'))
  expect(p1.map((draw) => draw.question.id)).not.toEqual(sequence('P2').map((draw) => draw.question.id))
  expect(new Set(p1.map((draw) => draw.correctIndex)).size).toBe(4)
  expect(new Set(p1.map((draw) => draw.token)).size).toBe(200)
  expect(drawQuestion(createDeck(0, 'P1'), questions, 'two', 'P1').current.token).not.toBe(p1[0]?.token)
})
