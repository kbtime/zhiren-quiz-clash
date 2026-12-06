import { describe, expect, test } from 'vitest'
import {
  getStagePerfBudget,
  isLowSpecHardware,
  isPerfModePreference,
  resolvePerfMode,
  togglePerfModePreference,
} from '../src/config/perfMode'
import { BankStore, sanitizePreferences } from '../src/storage/bankStore'

class MemoryStorage implements Storage {
  private map = new Map<string, string>()
  get length() { return this.map.size }
  clear() { this.map.clear() }
  getItem(key: string) { return this.map.get(key) ?? null }
  key(index: number) { return [...this.map.keys()][index] ?? null }
  removeItem(key: string) { this.map.delete(key) }
  setItem(key: string, value: string) { this.map.set(key, value) }
}

describe('perfMode auto-detection, toggling, budgets, and backward-compatible persistence', () => {
  test('auto detects low-spec hardware via hardwareConcurrency <= 4 or deviceMemory <= 4', () => {
    expect(isLowSpecHardware({ hardwareConcurrency: 4, deviceMemory: 8 })).toBe(true)
    expect(isLowSpecHardware({ hardwareConcurrency: 2, deviceMemory: 16 })).toBe(true)
    expect(isLowSpecHardware({ hardwareConcurrency: 8, deviceMemory: 4 })).toBe(true)
    expect(isLowSpecHardware({ hardwareConcurrency: 8, deviceMemory: 2 })).toBe(true)
    expect(isLowSpecHardware({ hardwareConcurrency: 8, deviceMemory: 8 })).toBe(false)
    expect(isLowSpecHardware({})).toBe(false)

    expect(resolvePerfMode('auto', { hardwareConcurrency: 4 })).toBe('lite')
    expect(resolvePerfMode('auto', { hardwareConcurrency: 8, deviceMemory: 8 })).toBe('standard')
    expect(resolvePerfMode('standard', { hardwareConcurrency: 2 })).toBe('standard')
    expect(resolvePerfMode('lite', { hardwareConcurrency: 16, deviceMemory: 32 })).toBe('lite')
  })

  test('validates preferences, toggles cleanly, and enforces DPR/particle budgets', () => {
    expect(isPerfModePreference('auto')).toBe(true)
    expect(isPerfModePreference('standard')).toBe(true)
    expect(isPerfModePreference('lite')).toBe(true)
    expect(isPerfModePreference('ultra')).toBe(false)

    expect(togglePerfModePreference('standard')).toBe('lite')
    expect(togglePerfModePreference('lite')).toBe('standard')

    expect(getStagePerfBudget('standard')).toEqual({ maxDpr: 1.5, particleBudget: 128 })
    expect(getStagePerfBudget('lite')).toEqual({ maxDpr: 1, particleBudget: 64 })
  })

  test('BankStore defaults legacy snapshots without perfMode to auto and persists manual overrides', async () => {
    // Legacy preference object without perfMode
    const legacy = sanitizePreferences({ aiDifficulty: 'hard' }, [])
    expect(legacy.perfMode).toBe('auto')

    const ls = new MemoryStorage()
    const store1 = new BankStore({ indexedDB: undefined, localStorage: ls })
    await store1.open()
    expect(store1.getSnapshot().snapshot.preferences.perfMode).toBe('auto')

    await store1.commit({
      type: 'UPDATE_PREFERENCES',
      updater: (cur) => ({ ...cur, perfMode: 'lite' }),
    })
    expect(store1.getSnapshot().snapshot.preferences.perfMode).toBe('lite')
    store1.close()

    const store2 = new BankStore({ indexedDB: undefined, localStorage: ls })
    await store2.open()
    expect(store2.getSnapshot().snapshot.preferences.perfMode).toBe('lite')
    store2.close()
  })
})
