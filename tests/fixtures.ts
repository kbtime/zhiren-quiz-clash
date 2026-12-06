import type { BankSnapshot, BattleConfig } from '../src/engine/battleTypes'
import { BattleRuntime } from '../src/engine/battleRuntime'

export function bank(size = 4): BankSnapshot {
  return {
    id: 'test',
    name: 'Test bank',
    questions: Array.from({ length: size }, (_, i) => ({
      id: String(i), stem: 'Question ' + i, options: ['Correct', 'Wrong B', 'Wrong C', 'Wrong D'], answer: 0,
    })),
  }
}

export function config(): BattleConfig {
  return {
    matchId: 'one',
    seed: 9705,
    fighters: {
      P1: { characterId: 'astra', bank: bank(), damageTenths: 10 },
      P2: { characterId: 'spark', bank: bank(), damageTenths: 10 },
    },
    maxHp: 1000,
    roundMs: 90_000,
    questionMs: null,
    mistakeHeal: 65,
  }
}

export function match(options = config()) {
  let now = 0
  const runtime = new BattleRuntime(options, () => now)
  const step = (ms = 10) => {
    while (ms > 0) {
      const span = Math.min(ms, 250)
      now += span
      runtime.advance(now)
      ms -= span
    }
  }
  const answer = (side: 'P1' | 'P2', correct = true) => {
    const question = runtime.getState().fighters[side].slot.current
    runtime.answer(side, question.token, correct ? question.correctIndex : ((question.correctIndex + 1) % 4) as 0 | 1 | 2 | 3)
  }
  return { runtime, step, answer, state: runtime.getState }
}
