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
const GUIDE_MEMBER = `quiz-clash-offline-v${VERSION}/使用指南.html`

let tempDir = ''

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'quiz-clash-package-offline-'))
})

afterAll(() => {
  if (tempDir) rmSync(tempDir, { recursive: true, force: true })
})

function listZipMembers(zipPath: string): string[] {
  const result = spawnSync(
    'python3',
    ['-c', 'import sys, zipfile; sys.stdout.write("\\n".join(zipfile.ZipFile(sys.argv[1]).namelist()))', zipPath],
    { encoding: 'utf-8' },
  )
  expect(result.status, result.stderr).toBe(0)
  return result.stdout.split('\n').filter(Boolean)
}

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

    // The approved standalone guide ships at the top level of the offline zip.
    expect(readZipMember(zipPath, GUIDE_MEMBER)).toContain(`v${VERSION}`)
    expect(readZipMember(zipPath, GUIDE_MEMBER)).toContain('CC BY-NC-SA 4.0')
    expect(readZipMember(zipPath, GUIDE_MEMBER)).toContain('廖宏（lhong）')
    expect(readZipMember(zipPath, GUIDE_MEMBER)).toContain('data:image/jpeg;base64,')
    const usage = readZipMember(zipPath, `quiz-clash-offline-v${VERSION}/使用说明.txt`)
    expect(usage).toContain('版权与作者：本系统由廖宏（lhong）独立设计并开发完成')
    expect(usage).toContain('Copyright (c) 2026 廖宏 (lhong)')
    expect(usage).toContain('微信公众号【宏大大的AI幻觉】')
    const members = listZipMembers(zipPath)
    expect(members).toContain(GUIDE_MEMBER)
    expect(members).toContain(`quiz-clash-offline-v${VERSION}/使用说明.txt`)
    expect(members.some((name) => name.includes('/._') || name.startsWith('._'))).toBe(false)
    expect(members.some((name) => name.endsWith('.DS_Store'))).toBe(false)
  })

})
