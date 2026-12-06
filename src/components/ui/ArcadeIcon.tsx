// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import type { CSSProperties } from 'react'

export const ARCADE_ICON_NAMES = [
  // 6 Hero Duotone Emblems (viewBox 0 0 32 32)
  'pvp-swords',
  'pve-bot',
  'bank-books',
  'trophy',
  'draw-clash',
  'perfect-crown',
  // 28 Functional & Status Icons (viewBox 0 0 24 24)
  'arrow-left',
  'volume-on',
  'volume-off',
  'fullscreen',
  'exit-fullscreen',
  'settings',
  'home',
  'bolt',
  'flame',
  'shield',
  'warning',
  'timer',
  'sparkle',
  'eye',
  'edit',
  'trash',
  'file-xlsx',
  'file-csv',
  'upload',
  'download',
  'copy',
  'bulb',
  'loader',
  'check',
  'close',
  'code-repo',
  'external-link',
  'book-open',
] as const

export type ArcadeIconName = (typeof ARCADE_ICON_NAMES)[number]

interface VectorPath {
  readonly d: string
  readonly fill?: string
  readonly stroke?: string
  readonly strokeWidth?: number
  readonly strokeLinecap?: 'butt' | 'round' | 'square'
}

interface IconSpec {
  readonly viewBox: '0 0 32 32' | '0 0 24 24'
  readonly defaultSize: number
  readonly spin?: boolean
  readonly paths: readonly VectorPath[]
}

const ICONS: Readonly<Record<ArcadeIconName, IconSpec>> = {
  // ===== 6 Hero Duotone Emblems (32x32) =====
  'pvp-swords': {
    viewBox: '0 0 32 32',
    defaultSize: 28,
    paths: [
      { d: 'M5 4l5.5 0 13.5 13.5-3 3-13.5-13.5z', fill: '#EF4444', stroke: '#FCA5A5', strokeWidth: 0.9 },
      { d: 'M27 4l-5.5 0-13.5 13.5 3 3 13.5-13.5z', fill: '#DC2626', stroke: '#FFFFFF', strokeWidth: 1.1 },
      { d: 'M5 19l8 8-2 2-8-8z', fill: '#E2E8F0' },
      { d: 'M6.5 23.5l-3 3 2 2 3-3z', fill: '#94A3B8' },
      { d: 'M27 19l-8 8 2 2 8-8z', fill: '#E2E8F0' },
      { d: 'M25.5 23.5l3 3-2 2-3-3z', fill: '#94A3B8' },
      { d: 'M16 7.5l2 5 5 2-5 2-2 5-2-5-5-2 5-2z', fill: '#FACC15', stroke: '#FFFFFF', strokeWidth: 0.8 },
    ],
  },
  'pve-bot': {
    viewBox: '0 0 32 32',
    defaultSize: 28,
    paths: [
      { d: 'M2.5 12l3-1 0 8.5-3-1z', fill: '#0284C7', stroke: '#38BDF8', strokeWidth: 1 },
      { d: 'M29.5 12l-3-1 0 8.5 3-1z', fill: '#0284C7', stroke: '#38BDF8', strokeWidth: 1 },
      { d: 'M10 5l12 0 4.5 5.5 0 10.5-5 6-11 0-5-6 0-10.5z', fill: '#38BDF829', stroke: '#38BDF8', strokeWidth: 1.8 },
      { d: 'M14 2.5l4 0-0.8 6.5-2.4 0z', fill: '#7DD3FC' },
      { d: 'M8 12l16 0-1.8 6-12.4 0z', fill: '#070B14', stroke: '#38BDF8', strokeWidth: 1.2 },
      { d: 'M9.8 15l12.4 0', stroke: '#38BDF8', strokeWidth: 1.6 },
      { d: 'M16 12.6l3.2 2.4-3.2 2.4-3.2-2.4z', fill: '#FFFFFF' },
      { d: 'M11.5 21.5l9 0', stroke: '#7DD3FC', strokeWidth: 1.6 },
      { d: 'M13.5 24.2l5 0', stroke: '#38BDF8', strokeWidth: 1.4 },
    ],
  },
  'bank-books': {
    viewBox: '0 0 32 32',
    defaultSize: 28,
    paths: [
      { d: 'M9.5 4l16 0 2 2.5 0 17-4 0 0-15.5-14 0z', fill: '#FB923C44', stroke: '#FB923C', strokeWidth: 1.5 },
      { d: 'M5 8l16.5 0 2 2.5 0 17.5-16.5 0-2-2z', fill: '#F59E0B2B', stroke: '#FACC15', strokeWidth: 1.8 },
      { d: 'M5 8l4.2 0 0 20-2.4 0-1.8-2z', fill: '#F59E0B' },
      { d: 'M16.5 12.5l3.5 3.5-3.5 3.5-3.5-3.5z', fill: '#FEF08A', stroke: '#FFFFFF', strokeWidth: 0.7 },
      { d: 'M12.5 22.5l8 0', stroke: '#FB923C', strokeWidth: 1.8 },
      { d: 'M12.5 25l5.5 0', stroke: '#FDE047', strokeWidth: 1.4 },
    ],
  },
  trophy: {
    viewBox: '0 0 32 32',
    defaultSize: 28,
    paths: [
      { d: 'M8.5 7l-5 0 1 7.5 5 2', stroke: '#F59E0B', strokeWidth: 1.9 },
      { d: 'M23.5 7l5 0-1 7.5-5 2', stroke: '#F59E0B', strokeWidth: 1.9 },
      { d: 'M8 5l16 0-1.8 12-6.2 4-6.2-4z', fill: '#FACC1533', stroke: '#FACC15', strokeWidth: 1.9 },
      { d: 'M9.8 6.8l5.4 0 0 11.8-3.8-2.6z', fill: '#FEF08A55' },
      { d: 'M16 8.2l2.8 3.3-2.8 3.3-2.8-3.3z', fill: '#FFFFFF' },
      { d: 'M14 21l4 0 0 3.5-4 0z', fill: '#F59E0B' },
      { d: 'M9 24.5l14 0 2 4-18 0z', fill: '#FACC15', stroke: '#FEF08A', strokeWidth: 1 },
    ],
  },
  'draw-clash': {
    viewBox: '0 0 32 32',
    defaultSize: 28,
    paths: [
      { d: 'M3.5 8.5l9.5-3 0 16-5.5 5-4-5.5z', fill: '#E2E8F02B', stroke: '#E2E8F0', strokeWidth: 1.8 },
      { d: 'M28.5 8.5l-9.5-3 0 16 5.5 5 4-5.5z', fill: '#38BDF829', stroke: '#7DD3FC', strokeWidth: 1.8 },
      { d: 'M16 3.5l0 25', stroke: '#F59E0B88', strokeWidth: 1.4 },
      { d: 'M16 8.5l2.4 5.1 5.1 2.4-5.1 2.4-2.4 5.1-2.4-5.1-5.1-2.4 5.1-2.4z', fill: '#FACC15', stroke: '#FFFFFF', strokeWidth: 0.9 },
    ],
  },
  'perfect-crown': {
    viewBox: '0 0 32 32',
    defaultSize: 28,
    paths: [
      { d: 'M4.5 22.5l-1-12 7 5 5.5-9 5.5 9 7-5-1 12z', fill: '#10B98138', stroke: '#10B981', strokeWidth: 1.9 },
      { d: 'M4.5 22.5l23 0-1 4.5-21 0z', fill: '#F59E0B', stroke: '#FDE047', strokeWidth: 1.1 },
      { d: 'M16 12.8l2.8 3.4-2.8 3.4-2.8-3.4z', fill: '#FDE047', stroke: '#FFFFFF', strokeWidth: 0.7 },
      { d: 'M16 1.5l1 2 2 1-2 1-1 2-1-2-2-1 2-1z', fill: '#FFFFFF' },
    ],
  },

  // ===== 27 Functional & Status Icons (24x24) =====
  'arrow-left': {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M20 12l-13.5 0', stroke: '#F8FAFC', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M10.5 5.5l-6.5 6.5 6.5 6.5', stroke: '#EF4444', strokeWidth: 1.9, strokeLinecap: 'square' },
    ],
  },
  'volume-on': {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M3.5 9l4.5 0 5.5-4.5 0 15-5.5-4.5-4.5 0z', fill: '#F8FAFC2B', stroke: '#F8FAFC', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M16.5 8.8l2 2 0 2.4-2 2', stroke: '#38BDF8', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M19.2 6.2l2.6 2.8 0 6-2.6 2.8', stroke: '#F8FAFC', strokeWidth: 1.9, strokeLinecap: 'square' },
    ],
  },
  'volume-off': {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M3.5 9l4.5 0 5.5-4.5 0 15-5.5-4.5-4.5 0z', fill: '#64748B29', stroke: '#94A3B8', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M16.8 9.2l4.7 5.6', stroke: '#EF4444', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M21.5 9.2l-4.7 5.6', stroke: '#EF4444', strokeWidth: 1.9, strokeLinecap: 'square' },
    ],
  },
  fullscreen: {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M4 9l0-5 5 0', stroke: '#F8FAFC', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M15 4l5 0 0 5', stroke: '#F8FAFC', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M20 15l0 5-5 0', stroke: '#F8FAFC', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M9 20l-5 0 0-5', stroke: '#F8FAFC', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M12 9.5l2.5 2.5-2.5 2.5-2.5-2.5z', fill: '#EF444466', stroke: '#EF4444', strokeWidth: 1.2, strokeLinecap: 'square' },
    ],
  },
  'exit-fullscreen': {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M9 4l0 5-5 0', stroke: '#CBD5E1', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M15 4l0 5 5 0', stroke: '#CBD5E1', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M15 20l0-5 5 0', stroke: '#CBD5E1', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M9 20l0-5-5 0', stroke: '#CBD5E1', strokeWidth: 1.9, strokeLinecap: 'square' },
    ],
  },
  settings: {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M9 3l6 0 1.8 3.4 3.7 1.6 0 8-3.7 1.6-1.8 3.4-6 0-1.8-3.4-3.7-1.6 0-8 3.7-1.6z', fill: '#CBD5E12B', stroke: '#CBD5E1', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M10 8.8l4 0 1.8 3.2-1.8 3.2-4 0-1.8-3.2z', fill: '#0A0C12', stroke: '#FACC15', strokeWidth: 1.6, strokeLinecap: 'square' },
    ],
  },
  home: {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M5.5 10.5l6.5-5.5 6.5 5.5 0 9.5-13 0z', fill: '#CBD5E12B', stroke: '#CBD5E1', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M3 11.2l9-7.7 9 7.7', stroke: '#EF4444', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M10 20l0-6 4 0 0 6', stroke: '#CBD5E1', strokeWidth: 1.6, strokeLinecap: 'square' },
    ],
  },
  bolt: {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M13.5 2.5l-8.5 10.5 6 0-1.5 8.5 9.5-11-6 0z', fill: '#FACC1544', stroke: '#FACC15', strokeWidth: 1.9, strokeLinecap: 'square' },
    ],
  },
  flame: {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M12 2.5l5.5 6.7 1.5 5.6-3.8 6-6.4 0-3.8-6 2.4-5.3 2.2 2.5z', fill: '#EF444438', stroke: '#EF4444', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M12 11.2l2.6 4.3-2.6 3.1-2.6-3.1z', fill: '#FACC15' },
    ],
  },
  shield: {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M12 2.8l7.8 3.4 0 7.3-7.8 7.7-7.8-7.7 0-7.3z', fill: '#38BDF82B', stroke: '#38BDF8', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M8.6 11.5l3.4 3.3 3.4-3.3', stroke: '#E0F2FE', strokeWidth: 1.8, strokeLinecap: 'square' },
    ],
  },
  warning: {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M12 3.2l9.2 16.3-18.4 0z', fill: '#EF44442E', stroke: '#EF4444', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M12 9l0 5.2', stroke: '#FACC15', strokeWidth: 2.1, strokeLinecap: 'square' },
      { d: 'M12 16.1l1.2 1.2-1.2 1.2-1.2-1.2z', fill: '#FACC15' },
    ],
  },
  timer: {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M9 2.5l6 0', stroke: '#FACC15', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M8.5 5.5l7 0 4.3 4.3 0 7-4.3 4.3-7 0-4.3-4.3 0-7z', fill: '#38BDF82B', stroke: '#38BDF8', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M12 13.3l4-4', stroke: '#FACC15', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M12 12l1.3 1.3-1.3 1.3-1.3-1.3z', fill: '#FFFFFF' },
    ],
  },
  sparkle: {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M10.5 3l2.1 5.4 5.4 2.1-5.4 2.1-2.1 5.4-2.1-5.4-5.4-2.1 5.4-2.1z', fill: '#FACC153D', stroke: '#FACC15', strokeWidth: 1.7, strokeLinecap: 'square' },
      { d: 'M18.5 14.5l1.1 2.9 2.9 1.1-2.9 1.1-1.1 2.9-1.1-2.9-2.9-1.1 2.9-1.1z', fill: '#FFFFFF' },
    ],
  },
  eye: {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M2.5 12l5-5.5 9 0 5 5.5-5 5.5-9 0z', fill: '#38BDF82B', stroke: '#38BDF8', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M12 9l3 3-3 3-3-3z', fill: '#FFFFFF', stroke: '#38BDF8', strokeWidth: 1.1, strokeLinecap: 'square' },
    ],
  },
  edit: {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M15.2 3.8l4.6 4.6-10.2 10.2-5.1 0.6 0.6-5.1z', fill: '#FACC152B', stroke: '#FACC15', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M13.2 5.8l4.6 4.6', stroke: '#FFFFFF', strokeWidth: 1.6, strokeLinecap: 'square' },
      { d: 'M4.5 21.2l15.3 0', stroke: '#94A3B8', strokeWidth: 1.6, strokeLinecap: 'square' },
    ],
  },
  trash: {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M4 6.8l16 0', stroke: '#EF4444', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M9 6.8l1-3 4 0 1 3', stroke: '#EF4444', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M6 6.8l1.6 13.7 8.8 0 1.6-13.7z', fill: '#EF44442B', stroke: '#EF4444', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M10 10.5l0.5 6.5', stroke: '#FCA5A5', strokeWidth: 1.6, strokeLinecap: 'square' },
      { d: 'M14 10.5l-0.5 6.5', stroke: '#FCA5A5', strokeWidth: 1.6, strokeLinecap: 'square' },
    ],
  },
  'file-xlsx': {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M5 3l9.5 0 4.5 4.5 0 13.5-14 0z', fill: '#10B98129', stroke: '#10B981', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M14.5 3l0 4.5 4.5 0', stroke: '#10B981', strokeWidth: 1.6, strokeLinecap: 'square' },
      { d: 'M8.8 11.2l6.4 6.4', stroke: '#A7F3D0', strokeWidth: 2.1, strokeLinecap: 'square' },
      { d: 'M15.2 11.2l-6.4 6.4', stroke: '#A7F3D0', strokeWidth: 2.1, strokeLinecap: 'square' },
    ],
  },
  'file-csv': {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M5 3l9.5 0 4.5 4.5 0 13.5-14 0z', fill: '#38BDF829', stroke: '#38BDF8', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M14.5 3l0 4.5 4.5 0', stroke: '#38BDF8', strokeWidth: 1.6, strokeLinecap: 'square' },
      { d: 'M8 11.5l8 0', stroke: '#BAE6FD', strokeWidth: 1.7, strokeLinecap: 'square' },
      { d: 'M8 15l8 0', stroke: '#BAE6FD', strokeWidth: 1.7, strokeLinecap: 'square' },
      { d: 'M8 18.2l5 0', stroke: '#BAE6FD', strokeWidth: 1.7, strokeLinecap: 'square' },
      { d: 'M12 11.5l0 6.7', stroke: '#38BDF8', strokeWidth: 1.4, strokeLinecap: 'square' },
    ],
  },
  upload: {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M4 14.5l0 5 1.8 1.3 12.4 0 1.8-1.3 0-5', stroke: '#94A3B8', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M12 15.8l0-11.3', stroke: '#EF4444', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M7.5 9l4.5-4.5 4.5 4.5', stroke: '#EF4444', strokeWidth: 1.9, strokeLinecap: 'square' },
    ],
  },
  download: {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M4 14.5l0 5 1.8 1.3 12.4 0 1.8-1.3 0-5', stroke: '#94A3B8', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M12 3.8l0 11.4', stroke: '#10B981', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M7.5 10.8l4.5 4.4 4.5-4.4', stroke: '#10B981', strokeWidth: 1.9, strokeLinecap: 'square' },
    ],
  },
  copy: {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M4.5 15l0-10.5 10.5 0', stroke: '#94A3B8', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M8.5 8.5l10 0 1.5 1.5 0 10-11.5 0z', fill: '#E2E8F02B', stroke: '#E2E8F0', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M11.5 13l5.5 0', stroke: '#FFFFFF', strokeWidth: 1.5, strokeLinecap: 'square' },
      { d: 'M11.5 16.2l4 0', stroke: '#94A3B8', strokeWidth: 1.5, strokeLinecap: 'square' },
    ],
  },
  bulb: {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M8.5 15l-2-3.8 2-4.7 7 0 2 4.7-2 3.8z', fill: '#FACC1533', stroke: '#FACC15', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M9.2 17.8l5.6 0', stroke: '#CBD5E1', strokeWidth: 1.7, strokeLinecap: 'square' },
      { d: 'M10.4 20.4l3.2 0', stroke: '#94A3B8', strokeWidth: 1.7, strokeLinecap: 'square' },
      { d: 'M12 2.4l0 1.8', stroke: '#FEF08A', strokeWidth: 1.6, strokeLinecap: 'square' },
      { d: 'M4.6 5.4l1.4 1.4', stroke: '#FEF08A', strokeWidth: 1.6, strokeLinecap: 'square' },
      { d: 'M19.4 5.4l-1.4 1.4', stroke: '#FEF08A', strokeWidth: 1.6, strokeLinecap: 'square' },
    ],
  },
  loader: {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    spin: true,
    paths: [
      { d: 'M12 3.5l6 2.5 2.5 6', stroke: '#38BDF8', strokeWidth: 2.3, strokeLinecap: 'square' },
      { d: 'M20.2 15l-2.4 3.5-4 1.9', stroke: '#38BDF899', strokeWidth: 2, strokeLinecap: 'square' },
      { d: 'M9.8 20.4l-3.8-2.4-2.2-5.8 2.2-5.8', stroke: '#38BDF83D', strokeWidth: 1.8, strokeLinecap: 'square' },
    ],
  },
  check: {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M4.5 12.5l5 5 10-11', stroke: '#10B981', strokeWidth: 2.5, strokeLinecap: 'square' },
    ],
  },
  close: {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M5.5 5.5l13 13', stroke: '#EF4444', strokeWidth: 2.4, strokeLinecap: 'square' },
      { d: 'M18.5 5.5l-13 13', stroke: '#EF4444', strokeWidth: 2.4, strokeLinecap: 'square' },
    ],
  },
  'code-repo': {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M7 7l0 10', stroke: '#94A3B8', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M7 12l8 0 0-2', stroke: '#38BDF8', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M5 3l4 0 0 4-4 0z', fill: '#FACC152B', stroke: '#FACC15', strokeWidth: 1.7, strokeLinecap: 'square' },
      { d: 'M5 17l4 0 0 4-4 0z', fill: '#38BDF82B', stroke: '#38BDF8', strokeWidth: 1.7, strokeLinecap: 'square' },
      { d: 'M15 6l4 0 0 4-4 0z', fill: '#F8FAFC2B', stroke: '#F8FAFC', strokeWidth: 1.7, strokeLinecap: 'square' },
    ],
  },
  'external-link': {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M19.5 4.5l0 5-5 0', stroke: '#38BDF8', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M19.5 4.5l-8 8', stroke: '#38BDF8', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M18 13.5l0 6-12.5 0 0-12.5 6 0', stroke: '#CBD5E1', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M15.5 8.5l4 0 0 4-4 0z', fill: '#FACC1533', stroke: '#FACC15', strokeWidth: 1.4, strokeLinecap: 'square' },
    ],
  },
  'book-open': {
    viewBox: '0 0 24 24',
    defaultSize: 16,
    paths: [
      { d: 'M3 5.5l8-3 0 15.5-8 3z', fill: '#EF44442B', stroke: '#F8FAFC', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M21 5.5l-8-3 0 15.5 8 3z', fill: '#FACC152B', stroke: '#F8FAFC', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M12 2.5l0 15.5', stroke: '#EF4444', strokeWidth: 1.9, strokeLinecap: 'square' },
      { d: 'M5.6 8.6l3.3-1.2M5.6 12.4l3.3-1.2M5.6 16.2l3.3-1.2', stroke: '#FACC15', strokeWidth: 1.5, strokeLinecap: 'square' },
      { d: 'M15.1 7.4l3.3 1.2M15.1 11.2l3.3 1.2M15.1 15l3.3 1.2', stroke: '#F8FAFC', strokeWidth: 1.5, strokeLinecap: 'square' },
    ],
  },
}

export interface ArcadeIconProps {
  name: ArcadeIconName
  size?: number | string
  className?: string
  title?: string
  'aria-hidden'?: boolean | 'true' | 'false'
  'aria-label'?: string
}

export function ArcadeIcon({
  name,
  size,
  className,
  title,
  'aria-hidden': ariaHidden,
  'aria-label': ariaLabel,
}: ArcadeIconProps) {
  const spec = ICONS[name]
  const resolvedSize = size ?? spec.defaultSize
  const cssSize = typeof resolvedSize === 'number' ? `${resolvedSize}px` : resolvedSize
  const hidden = ariaLabel ? ariaHidden : (ariaHidden ?? true)
  const classes = [
    'arcade-icon',
    spec.spin ? 'arcade-icon-spin' : '',
    className ?? '',
  ].filter(Boolean).join(' ')
  const style: CSSProperties = { width: cssSize, height: cssSize }

  return (
    <span
      className={classes}
      style={style}
      data-icon={name}
      aria-hidden={hidden}
      aria-label={ariaLabel}
      role={ariaLabel ? 'img' : undefined}
      title={title}
    >
      <svg
        viewBox={spec.viewBox}
        width="100%"
        height="100%"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        focusable="false"
      >
        {spec.paths.map((path, index) => (
          <path
            key={index}
            d={path.d}
            fill={path.fill ?? 'none'}
            stroke={path.stroke}
            strokeWidth={path.strokeWidth}
            strokeLinecap={path.strokeLinecap}
            strokeLinejoin="miter"
          />
        ))}
      </svg>
    </span>
  )
}
