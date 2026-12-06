// Copyright (c) 2026 lhong. Licensed under CC BY-NC-SA 4.0 (Non-Commercial, ShareAlike).
// SPDX-License-Identifier: CC-BY-NC-SA-4.0

/**
 * Cross-browser `Blob -> ArrayBuffer` reader.
 *
 * Modern browsers expose `Blob.prototype.arrayBuffer()`, but older WebViews (and a
 * handful of embedded Android / smart-TV shells) only ship the `FileReader` API.
 * This helper prefers the promise API and transparently degrades to `FileReader`
 * so bank imports and full-backup restores keep working on those environments.
 */
export function readFileAsArrayBuffer(file: Blob): Promise<ArrayBuffer> {
  if (file && typeof file.arrayBuffer === 'function') {
    return file.arrayBuffer().catch(() => readViaFileReader(file))
  }
  return readViaFileReader(file)
}

function readViaFileReader(file: Blob): Promise<ArrayBuffer> {
  return new Promise<ArrayBuffer>((resolve, reject) => {
    if (typeof FileReader !== 'function') {
      reject(new Error('当前浏览器不支持读取本地文件，请升级浏览器后重试'))
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const result = reader.result
      if (result instanceof ArrayBuffer) resolve(result)
      else reject(new Error('读取本地文件失败：返回数据格式异常'))
    }
    reader.onerror = () => reject(reader.error ?? new Error('读取本地文件失败'))
    reader.onabort = () => reject(new Error('读取本地文件已取消'))
    try {
      reader.readAsArrayBuffer(file)
    } catch (err) {
      reject(err instanceof Error ? err : new Error('读取本地文件失败'))
    }
  })
}
