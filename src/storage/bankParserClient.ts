// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0
import { createBankParserWorker } from 'virtual:bank-parser-worker'
import { MAX_FILE_BYTES, detectFormat, parseBankBytes } from './bankParser'
import type { BankFormat, ImportReport } from './bankParser'
import { readFileAsArrayBuffer } from './readFileBytes'

const WORKER_TIMEOUT_MS = 12_000

export class BankParserClient {
  private worker: Worker | null = null
  private requestSeq = 0
  private activeResolve: ((report: ImportReport) => void) | null = null
  private timer: ReturnType<typeof setTimeout> | null = null

  private ensureWorker(): Worker | null {
    if (typeof Worker === 'undefined') return null
    if (this.worker) return this.worker
    try {
      this.worker = createBankParserWorker()
      return this.worker
    } catch {
      return null
    }
  }

  private settlePendingAsAborted() {
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }
    if (this.activeResolve) {
      const resolve = this.activeResolve
      this.activeResolve = null
      resolve({ ok: false, code: 'ABORTED', message: '已取消旧解析任务' })
    }
  }

  cancel() {
    this.requestSeq++
    this.settlePendingAsAborted()
    if (this.worker) {
      this.worker.terminate()
      this.worker = null
    }
  }

  async parseFile(file: File): Promise<ImportReport> {
    const format = detectFormat(file.name)
    if (!format) {
      return { ok: false, code: 'FORMAT', message: '不支持的文件格式，请上传 .xlsx / .csv / .json 文件' }
    }
    if (file.size === 0) {
      return { ok: false, code: 'READ', message: '文件为空（0 字节），请选择包含题目的文件' }
    }
    if (file.size > MAX_FILE_BYTES) {
      return { ok: false, code: 'FILE_LIMIT', message: '文件大小超过 16 MiB 上限' }
    }
    let bytes: ArrayBuffer
    try {
      bytes = await readFileAsArrayBuffer(file)
    } catch {
      return { ok: false, code: 'READ', message: '读取文件失败，请重新选择' }
    }
    return this.parseBytes(format, bytes)
  }

  async parseBytes(format: BankFormat, bytes: ArrayBuffer): Promise<ImportReport> {
    // Settle any previous in-flight parse cleanly before starting a new request.
    this.settlePendingAsAborted()
    const requestId = ++this.requestSeq

    const worker = this.ensureWorker()
    if (!worker) {
      try {
        return await parseBankBytes(format, bytes)
      } catch {
        return { ok: false, code: 'READ', message: '解析器发生未知错误，请检查文件内容' }
      }
    }

    const backup = bytes.slice(0)

    return new Promise<ImportReport>((resolve) => {
      this.activeResolve = resolve
      const settle = (report: ImportReport) => {
        if (this.timer !== null) {
          clearTimeout(this.timer)
          this.timer = null
        }
        if (this.activeResolve === resolve) this.activeResolve = null
        if (requestId !== this.requestSeq) {
          resolve({ ok: false, code: 'ABORTED', message: '已取消旧解析任务' })
          return
        }
        resolve(report)
      }

      this.timer = setTimeout(() => {
        if (requestId !== this.requestSeq) return
        this.worker?.terminate()
        this.worker = null
        settle({ ok: false, code: 'ABORTED', message: '文件解析超时（超过 12 秒），请精简表格后重试' })
      }, WORKER_TIMEOUT_MS)

      worker.onmessage = (event: MessageEvent<{ id: number; report: ImportReport }>) => {
        if (event.data.id !== requestId) return
        settle(event.data.report)
      }

      worker.onerror = () => {
        this.worker?.terminate()
        this.worker = null
        void parseBankBytes(format, backup).then(settle, () => settle({ ok: false, code: 'READ', message: '解析器发生未知错误，请检查文件内容' }))
      }

      try {
        worker.postMessage({ id: requestId, format, bytes }, [bytes])
      } catch {
        this.worker?.terminate()
        this.worker = null
        void parseBankBytes(format, backup).then(settle, () => settle({ ok: false, code: 'READ', message: '解析器发生未知错误，请检查文件内容' }))
      }
    })
  }

  dispose() {
    this.cancel()
  }
}
