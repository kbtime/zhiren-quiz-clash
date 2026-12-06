import { expect, test } from 'vitest'
import { STEP_MS, ticks } from '../src/config/tuning'
import { HUMAN_THINK_FLOOR_MS, ULT_WARNING_FLOOR_MS } from '../src/engine/aiOpponent'
import { AI_PRESETS } from '../src/config/tuning'
import type { Difficulty } from '../src/engine/battleTypes'
import {
  DIFFICULTIES, GAMES_PER_CELL, PLAYERS, aggregate, simulate,
} from './aiSimHarness'
import type { CellStats, SimResult } from './aiSimHarness'

function runCell(difficulty: Difficulty, playerIndex: number, options = {}) {
  const player = PLAYERS[playerIndex]!
  const results: SimResult[] = []
  for (let i = 0; i < GAMES_PER_CELL; i++) results.push(simulate(difficulty, player, i, options))
  return { player, results, stats: aggregate(results) }
}

function tableRow(label: string, difficulty: Difficulty, stats: CellStats) {
  return {
    '玩家': label,
    '难度': difficulty,
    '场次': stats.games,
    'P1 胜率': (stats.p1WinRate * 100).toFixed(1) + '%',
    'AI 胜率': (stats.p2WinRate * 100).toFixed(1) + '%',
    '平局': stats.draws,
    'AI 均速(ms)': Math.round(stats.avgThinkMs),
    'AI 命中率': (stats.p2Accuracy * 100).toFixed(1) + '%',
    'AI 必杀': stats.p2Ults,
    '破盾必杀率': (stats.shieldBreakUltRate * 100).toFixed(1) + '%',
  }
}

test('3x3 deterministic simulation: strict difficulty gradient, speed gradient and fairness floors', () => {
  const table: Record<string, Record<Difficulty, CellStats>> = {}
  const rows: Record<string, string | number>[] = []
  for (let playerIndex = 0; playerIndex < PLAYERS.length; playerIndex++) {
    const player = PLAYERS[playerIndex]!
    const cells = {} as Record<Difficulty, CellStats>
    table[player.id] = cells
    for (const difficulty of DIFFICULTIES) {
      const { stats } = runCell(difficulty, playerIndex)
      cells[difficulty] = stats
      rows.push(tableRow(player.label, difficulty, stats))
    }
  }
  console.log('[v1.13.0] ' + GAMES_PER_CELL * 9 + ' deterministic PVE games')
  console.table(rows)

  for (const player of PLAYERS) {
    const easy = table[player.id]!.easy
    const normal = table[player.id]!.normal
    const hard = table[player.id]!.hard
    expect(easy.p1WinRate, player.id + ' easy > normal').toBeGreaterThan(normal.p1WinRate)
    expect(normal.p1WinRate, player.id + ' normal > hard').toBeGreaterThan(hard.p1WinRate)
    // Fairness floors hold in every simulated match.
    for (const cell of [easy, normal, hard]) {
      expect(cell.minThinkMs).toBeGreaterThanOrEqual(HUMAN_THINK_FLOOR_MS)
      expect(cell.minWarningTicks).toBeGreaterThanOrEqual(ticks(ULT_WARNING_FLOOR_MS))
    }
    // Tempo gradient: the AI gets faster as difficulty climbs.
    expect(normal.avgThinkMs).toBeLessThan(easy.avgThinkMs)
    expect(hard.avgThinkMs).toBeLessThan(normal.avgThinkMs)
  }

  // Rookie vs Easy is a friendly sparring match, not a despair simulator.
  const rookieEasy = table.rookie!.easy
  expect(rookieEasy.p1WinRate).toBeGreaterThanOrEqual(0.45)
  expect(rookieEasy.p2WinRate).toBeLessThanOrEqual(0.5)

  // A keyboard master no longer trivially stomps the master AI.
  const masterHard = table.master!.hard
  expect(masterHard.p1WinRate).toBeLessThan(0.9)
  expect(masterHard.p2WinRate).toBeGreaterThanOrEqual(0.25)
})

test('target think-time bands and ult warning bands are respected in simulation', () => {
  for (const difficulty of DIFFICULTIES) {
    const preset = AI_PRESETS[difficulty]
    for (let playerIndex = 0; playerIndex < PLAYERS.length; playerIndex++) {
      const { stats } = runCell(difficulty, playerIndex)
      if (difficulty === 'easy') {
        expect(stats.avgThinkMs).toBeGreaterThanOrEqual(4500)
        expect(stats.avgThinkMs).toBeLessThanOrEqual(6800)
      } else if (difficulty === 'normal') {
        expect(stats.avgThinkMs).toBeGreaterThanOrEqual(2600)
        expect(stats.avgThinkMs).toBeLessThanOrEqual(4200)
      } else {
        expect(stats.avgThinkMs).toBeGreaterThanOrEqual(1350)
        expect(stats.avgThinkMs).toBeLessThanOrEqual(2900)
      }
      expect(stats.p2Accuracy).toBeGreaterThanOrEqual(difficulty === 'easy' ? 0.6 : difficulty === 'normal' ? 0.74 : 0.84)
      expect(stats.minWarningTicks).toBeGreaterThanOrEqual(ticks(preset.ultUrgentMinMs))
      expect(stats.minWarningTicks * STEP_MS).toBeGreaterThanOrEqual(ULT_WARNING_FLOOR_MS)
    }
  }
})

test('hard breaks the shield before releasing ult while easy/normal blind-drop it', () => {
  const playerIndex = 1 // regular player
  const easy = runCell('easy', playerIndex, { shieldStress: true }).stats
  const normal = runCell('normal', playerIndex, { shieldStress: true }).stats
  const hard = runCell('hard', playerIndex, { shieldStress: true }).stats
  console.log('[v1.13.0] shielded-player stress scenario (60s rounds, regular player)')
  console.table([
    tableRow('护盾压力玩家', 'easy', easy),
    tableRow('护盾压力玩家', 'normal', normal),
    tableRow('护盾压力玩家', 'hard', hard),
  ])
  // Sanity: the stress scenario actually makes the AI face shields at 4/4.
  expect(hard.breakerTicks).toBeGreaterThan(0)
  expect(easy.breakerTicks).toBe(0)
  // Hard waits for the break, so its warnings start on an unshielded P1 far more
  // often than the blind easy/normal releases.
  expect(hard.shieldBreakUltRate).toBeGreaterThan(easy.shieldBreakUltRate + 0.25)
  expect(hard.shieldBreakUltRate).toBeGreaterThan(normal.shieldBreakUltRate + 0.15)
  expect(hard.shieldBreakUltRate).toBeGreaterThanOrEqual(0.55)
})
