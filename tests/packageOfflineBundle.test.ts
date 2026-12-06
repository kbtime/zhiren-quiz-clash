// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

const ROOT = resolve(__dirname, '..')
const SCRIPT = join(ROOT, 'scripts', 'package-offline-bundle.py')
const VERSION = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8')) as { version: string }).version
const HTML_MEMBER = `quiz-clash-offline-v${VERSION}/智刃对决-直接双击打开.html`

let tempDir = ''

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'quiz-clash-package-offline-'))
})

afterAll(() => {
  if (tempDir) rmSync(tempDir, { recursive: true, force: true })
})

function readZipMember(zipPath: string, member: string): string {
  const result = spawnSync(
    'python3',
    ['-c', 'import sys, zipfile; sys.stdout.write(zipfile.ZipFile(sys.argv[1]).read(sys.argv[2]).decode("utf-8"))', zipPath, member],
    { encoding: 'utf-8' },
  )
  expect(result.status, result.stderr).toBe(0)
  return result.stdout
}

describe('package-offline-bundle.py --dist passthrough', () => {
  test('packages the HTML supplied via --dist instead of the hard-coded dist-offline path', () => {
    const customDist = join(tempDir, 'custom-offline.html')
    const sentinel = 'CUSTOM-DIST-PASSTHROUGH-SENTINEL-9f2c'
    writeFileSync(
      customDist,
      `<!doctype html><html><head><meta charset="UTF-8"></head><body>${sentinel}</body></html>`,
      'utf-8',
    )
    const outDir = join(tempDir, 'release-artifacts')
    const result = spawnSync(
      'python3',
      [SCRIPT, '--dist', customDist, '--outdir', outDir],
      { cwd: ROOT, encoding: 'utf-8' },
    )
    expect(result.status, result.stderr).toBe(0)

    const zipPath = join(outDir, `quiz-clash-offline-v${VERSION}.zip`)
    expect(readZipMember(zipPath, HTML_MEMBER)).toContain(sentinel)
  })

})
