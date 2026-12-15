/**
 * `pnpm data:fetch`：按 `data/expected-sha256.json` 拉取全部归档原始文件。
 *
 * - 只接受清单中固定 commit 的 raw.githubusercontent.com 显式 URL 与 CC 官方许可文本；
 * - 不使用 master/main 回退，禁止重定向（fetch redirect: 'error'）；
 * - 每个文件先核对字节数与 SHA-256，全部通过后连同确定性 provenance 一次性原子落盘；
 * - 任何失败都不覆盖已有归档、不修改期望清单；
 * - 导出的 fetchWordlists 支持注入 fetch 实现与工作区路径，便于测试。
 */
import { Buffer } from 'node:buffer'
import { resolve } from 'node:path'
import {
  DEFAULT_TEMP_ROOT,
  readExpectedManifest,
  replaceFilesTransactionally,
} from './lib/data-files.mjs'
import {
  PROVENANCE_PATH,
  assertExpectedFileBytes,
  createProvenance,
  serializeJson,
  sha256Hex,
} from './lib/wordlists.mjs'

const PROJECT_ROOT = resolve(import.meta.dirname, '..')
const DEFAULT_TIMEOUT_MS = 30_000

/**
 * 拉取并验证全部原始文件，随后原子写入原始文件与 `data/provenance.json`。
 *
 * @param {object} [options]
 * @param {string} [options.rootDir] 工作区根目录（测试夹具）
 * @param {typeof fetch} [options.fetchImpl] 可注入的 fetch 实现
 * @param {number} [options.timeoutMs] 单请求超时毫秒数
 * @param {string} [options.tempRoot] 工作区内暂存目录
 * @param {{ log: (...args: unknown[]) => void }} [options.logger] 日志输出
 */
export async function fetchWordlists({
  rootDir = PROJECT_ROOT,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  tempRoot = DEFAULT_TEMP_ROOT,
  logger = console,
} = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('当前环境缺少可用的 fetch 实现，无法拉取词表')
  }
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error(`timeoutMs 必须为正数，实际为 ${String(timeoutMs)}`)
  }

  const { manifest, manifestBytes } = await readExpectedManifest(rootDir)
  const downloaded = []

  for (const file of manifest.files) {
    let response
    try {
      response = await fetchImpl(file.sourceUrl, {
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
        headers: { accept: '*/*' },
      })
    } catch (error) {
      throw new Error(
        `下载失败：${file.id}（${file.sourceUrl}），超时上限 ${timeoutMs} ms；${error.message}`,
        { cause: error },
      )
    }

    if (!response || typeof response.ok !== 'boolean') {
      throw new Error(`下载失败：${file.id}（${file.sourceUrl}），fetch 未返回合法 Response`)
    }
    if (response.status !== 200 || !response.ok) {
      throw new Error(
        `下载失败：${file.id}（${file.sourceUrl}），HTTP 状态必须为 200，实际为 ${response.status}`,
      )
    }
    if (response.url && response.url !== file.sourceUrl) {
      throw new Error(`下载地址发生重定向/漂移：期望 ${file.sourceUrl}，实际 ${response.url}`)
    }

    let bytes
    try {
      bytes = Buffer.from(await response.arrayBuffer())
    } catch (error) {
      throw new Error(`读取响应内容失败：${file.id}（${file.sourceUrl}）；${error.message}`, {
        cause: error,
      })
    }

    const actualSha256 = assertExpectedFileBytes(bytes, file, `${file.id}（${file.sourceUrl}）`)
    downloaded.push({ file, bytes, actualSha256 })
    logger.log(
      `verified ${file.id}: bytes=${bytes.length} sha256=${actualSha256} source=${file.sourceUrl}`,
    )
  }

  // 与 data:build 共用同一确定性函数，最终 provenance 字节完全一致。
  const provenance = createProvenance({ manifest, manifestBytes })
  const provenanceBytes = Buffer.from(serializeJson(provenance), 'utf8')
  const writes = downloaded.map(({ file, bytes }) => ({ path: file.path, bytes }))
  writes.push({ path: PROVENANCE_PATH, bytes: provenanceBytes })

  const transaction = await replaceFilesTransactionally({ rootDir, files: writes, tempRoot })
  logger.log(
    `committed ${transaction.written.length} files atomically: ${transaction.written.join(', ')}`,
  )

  return {
    files: downloaded.map(({ file, bytes, actualSha256 }) => ({
      id: file.id,
      kind: file.kind,
      ...(file.mode === undefined ? {} : { mode: file.mode }),
      path: file.path,
      sourceUrl: file.sourceUrl,
      ...(file.sourceCommit === undefined ? {} : { sourceCommit: file.sourceCommit }),
      bytes: bytes.length,
      sha256: actualSha256,
    })),
    provenance: {
      path: PROVENANCE_PATH,
      bytes: provenanceBytes.length,
      sha256: sha256Hex(provenanceBytes),
    },
  }
}

async function main(argv) {
  if (argv.length > 0) {
    console.error('用法：node scripts/fetch-wordlists.mjs（不接受参数）')
    return 1
  }
  try {
    await fetchWordlists()
    return 0
  } catch (error) {
    console.error(`data:fetch 失败：${error.message}`)
    return 1
  }
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2))
}
