// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { STAGE } from './tuning'

export type PerfModePreference = 'auto' | 'standard' | 'lite'
export type ResolvedPerfMode = 'standard' | 'lite'

export interface PerfHardwareInfo {
  readonly hardwareConcurrency?: number
  readonly deviceMemory?: number
}

export function isPerfModePreference(value: unknown): value is PerfModePreference {
  return value === 'auto' || value === 'standard' || value === 'lite'
}

export function readHardwareInfo(): PerfHardwareInfo {
  if (typeof navigator === 'undefined') return {}
  const nav = navigator as Navigator & { deviceMemory?: number }
  return {
    hardwareConcurrency: typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : undefined,
    deviceMemory: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : undefined,
  }
}

export function isLowSpecHardware(info: PerfHardwareInfo = readHardwareInfo()): boolean {
  const cores = info.hardwareConcurrency
  if (typeof cores === 'number' && Number.isFinite(cores) && cores > 0 && cores <= 4) {
    return true
  }
  const memory = info.deviceMemory
  if (typeof memory === 'number' && Number.isFinite(memory) && memory > 0 && memory <= 4) {
    return true
  }
  return false
}

export function resolvePerfMode(
  preference: PerfModePreference = 'auto',
  hardware?: PerfHardwareInfo,
): ResolvedPerfMode {
  if (preference === 'lite' || preference === 'standard') return preference
  return isLowSpecHardware(hardware) ? 'lite' : 'standard'
}

export function togglePerfModePreference(resolved: ResolvedPerfMode): Exclude<PerfModePreference, 'auto'> {
  return resolved === 'lite' ? 'standard' : 'lite'
}

export function getStagePerfBudget(mode: ResolvedPerfMode) {
  return mode === 'lite'
    ? { maxDpr: 1, particleBudget: Math.floor(STAGE.particleBudget / 2) }
    : { maxDpr: STAGE.maxDpr, particleBudget: STAGE.particleBudget }
}
