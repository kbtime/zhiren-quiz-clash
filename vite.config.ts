// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { execSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { LICENSE_BANNER, injectOfflineLicenseBanners, prependLicenseBanner } from './src/build/licenseBanner.ts'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

function resolveBuildMeta() {
  const pkg = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf-8')) as { version?: string }
  let sha = 'local'
  try {
    sha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString('utf-8').trim() || 'local'
  } catch {
    sha = 'local'
  }
  return { version: pkg.version ?? '0.0.0', sha }
}

const VIRTUAL_ID = 'virtual:character-assets'
const RESOLVED_ID = '\0' + VIRTUAL_ID
const AUDIO_VIRTUAL_ID = 'virtual:audio-assets'
const AUDIO_RESOLVED_ID = '\0' + AUDIO_VIRTUAL_ID
const WORKER_VIRTUAL_ID = 'virtual:bank-parser-worker'
const WORKER_RESOLVED_ID = '\0' + WORKER_VIRTUAL_ID
const CHARACTER_IDS = ['astra', 'gale', 'ignis', 'aegis', 'zero-x', 'spark'] as const
const POSES = ['idle', 'attack', 'hurt', 'ult'] as const
const AUDIO_ASSET_KEYS = [
  'bgm_battle',
  'bgm_lobby',
  'announcer/round1',
  'announcer/round2',
  'announcer/final_round',
  'announcer/ready',
  'announcer/count3',
  'announcer/count2',
  'announcer/count1',
  'announcer/fight',
  'announcer/triple',
  'announcer/shield_break',
  'announcer/ult_ready',
  'announcer/ko',
  'announcer/time_over',
  'announcer/draw',
  'announcer/you_win',
  'announcer/defeat',
  'ult/astra',
  'ult/gale',
  'ult/ignis',
  'ult/aegis',
  'ult/zero-x',
  'ult/spark',
  'sfx/hit_light',
  'sfx/hit_heavy',
  'sfx/shield_break',
  'sfx/wrong',
  'sfx/ult_charge',
  'sfx/ult_blast',
  'sfx/ult_expire',
  'sfx/ko_impact',
] as const

/**
 * Injects the CC BY-NC-SA 4.0 license banner into the final build output.
 *
 * Runs in `closeBundle` (after every plugin, including `viteSingleFile`) so that:
 *  - online builds get the banner at the head of every emitted `.js` / `.css` file;
 *  - the offline single-file build gets the banner at the head of the inlined
 *    `<style>` / `<script>` blocks, without breaking `viteSingleFile` inlining.
 */
function licenseBannerPlugin(): Plugin {
  let outDir = ''
  let isOfflineBuild = false
  return {
    name: 'quiz-clash-license-banner',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
      isOfflineBuild = config.mode === 'offline'
    },
    closeBundle() {
      if (!outDir || !existsSync(outDir)) return
      if (isOfflineBuild) {
        const htmlPath = join(outDir, 'index.html')
        if (!existsSync(htmlPath)) return
        const html = readFileSync(htmlPath, 'utf-8')
        const withBanners = injectOfflineLicenseBanners(html)
        if (withBanners !== html) writeFileSync(htmlPath, withBanners)
        return
      }
      const visit = (dir: string) => {
        for (const entry of readdirSync(dir)) {
          const full = join(dir, entry)
          const stats = statSync(full)
          if (stats.isDirectory()) {
            visit(full)
          } else if (entry.endsWith('.js') || entry.endsWith('.css')) {
            const source = readFileSync(full, 'utf-8')
            if (!source.startsWith(LICENSE_BANNER)) writeFileSync(full, prependLicenseBanner(source))
          }
        }
      }
      visit(outDir)
    },
  }
}

function offlineAudioAssetsPlugin(isOffline: boolean): Plugin {
  return {
    name: 'quiz-clash-offline-audio-assets',
    resolveId(id) {
      if (id === AUDIO_VIRTUAL_ID) return AUDIO_RESOLVED_ID
      return null
    },
    load(id) {
      if (id !== AUDIO_RESOLVED_ID) return null
      if (!isOffline) {
        return 'export const inlineAudio = null;\n'
      }
      const root = resolve(process.cwd(), 'public/assets/audio')
      const clips: Record<string, string> = {}
      for (const key of AUDIO_ASSET_KEYS) {
        const filePath = resolve(root, `${key}.mp3`)
        const base64 = readFileSync(filePath).toString('base64')
        clips[key] = `data:audio/mpeg;base64,${base64}`
      }
      return `export const inlineAudio = ${JSON.stringify(clips)};\n`
    },
  }
}

function bankParserWorkerPlugin(isOffline: boolean): Plugin {
  return {
    name: 'quiz-clash-bank-parser-worker',
    resolveId(id) {
      if (id === WORKER_VIRTUAL_ID) return WORKER_RESOLVED_ID
      return null
    },
    load(id) {
      if (id !== WORKER_RESOLVED_ID) return null
      if (isOffline) {
        return 'export function createBankParserWorker() { return null }\n'
      }
      return "export function createBankParserWorker() {\n  return new Worker(new URL('/src/storage/bankParser.worker.ts', import.meta.url), { type: 'module' })\n}\n"
    },
  }
}

const OFFLINE_FAVICON_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#0d111b"/><path d="M18 3L7 17h7l-2 12 13-15h-7z" fill="#ef4444"/><path d="M18 5l-8 10h6l-1.5 9.5L23 15h-5.5z" fill="#facc15"/></svg>',
  )

function offlineCharacterAssetsPlugin(isOffline: boolean): Plugin {
  return {
    name: 'quiz-clash-offline-character-assets',
    resolveId(id) {
      if (id === VIRTUAL_ID) return RESOLVED_ID
      return null
    },
    load(id) {
      if (id !== RESOLVED_ID) return null
      if (!isOffline) {
        return 'export const inlineSprites = null;\nexport const inlineMetrics = null;\n'
      }
      const root = resolve(process.cwd(), 'public/assets/characters')
      const sprites: Record<string, string> = {}
      for (const charId of CHARACTER_IDS) {
        for (const pose of POSES) {
          const filePath = resolve(root, charId, `${pose}.webp`)
          const base64 = readFileSync(filePath).toString('base64')
          sprites[`${charId}/${pose}`] = `data:image/webp;base64,${base64}`
        }
      }
      const metricsRaw = readFileSync(resolve(root, 'sprite-metrics.json'), 'utf-8')
      return `export const inlineSprites = ${JSON.stringify(sprites)};\nexport const inlineMetrics = ${metricsRaw};\n`
    },
    transformIndexHtml(html) {
      if (!isOffline) return html
      return html.replace('./assets/characters/astra/idle.webp', OFFLINE_FAVICON_SVG)
    },
  }
}

export default defineConfig(({ mode }) => {
  const isOffline = mode === 'offline'
  const buildMeta = resolveBuildMeta()
  return {
    base: './',
    define: {
      __APP_VERSION__: JSON.stringify(buildMeta.version),
      __GIT_SHA__: JSON.stringify(buildMeta.sha),
    },
    publicDir: isOffline ? false : 'public',
    plugins: [
      react(),
      offlineCharacterAssetsPlugin(isOffline),
      offlineAudioAssetsPlugin(isOffline),
      bankParserWorkerPlugin(isOffline),
      licenseBannerPlugin(),
      ...(isOffline ? [viteSingleFile({ removeViteModuleLoader: true })] : []),
    ],
    worker: {
      format: 'es',
    },
    build: {
      outDir: isOffline ? 'dist-offline' : 'dist',
      target: ['chrome80', 'safari14', 'firefox90'],
      cssTarget: ['chrome80', 'safari14', 'firefox90'],
      // esbuild's CSS minifier drops the first of two same-property declarations,
      // which would silently strip the Chrome 80 rgba() fallbacks that precede each
      // color-mix(). Keep CSS unminified (nginx gzip keeps transfer size small) so
      // every legacy fallback survives to the final bundle.
      cssMinify: false,
      ...(isOffline
        ? { assetsInlineLimit: 100_000_000, cssCodeSplit: false }
        : {
            rollupOptions: {
              output: {
                manualChunks(id) {
                  if (
                    id.includes('node_modules/react/') ||
                    id.includes('node_modules/react-dom/') ||
                    id.includes('node_modules/scheduler/')
                  ) {
                    return 'vendor-react'
                  }
                },
              },
            },
          }),
    },
    test: { environment: 'node' },
  }
})
