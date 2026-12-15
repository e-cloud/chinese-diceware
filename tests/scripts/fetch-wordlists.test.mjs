import { Buffer } from 'node:buffer'
import { access, readdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { fetchWordlists } from '../../scripts/fetch-wordlists.mjs'
import { readExpectedManifest, readExpectedSourceFiles } from '../../scripts/lib/data-files.mjs'
import {
  EXPECTED_MANIFEST_PATH,
  PROVENANCE_PATH,
  buildWordlistArtifacts,
  sha256Hex,
} from '../../scripts/lib/wordlists.mjs'
import {
  WORKSPACE_ROOT,
  copyExpectedManifest,
  copyWorkspaceData,
  silentLogger,
  snapshotFiles,
  withWorkspaceTempDir,
} from './test-helpers.mjs'

const COMMIT = '5a37230adedf91453d8f255e7826415b034b8562'
const WUBI_URL = `https://raw.githubusercontent.com/cfbao/chinese-diceware/${COMMIT}/wubi8k.wordlist`
const CC_URL = 'https://creativecommons.org/licenses/by/4.0/legalcode.txt'

let fixture

beforeAll(async () => {
  const { manifest, manifestBytes } = await readExpectedManifest(WORKSPACE_ROOT)
  const files = await readExpectedSourceFiles(WORKSPACE_ROOT, manifest)
  const sources = new Map(manifest.files.map((file) => [file.sourceUrl, files[file.id]]))
  fixture = { manifest, manifestBytes, files, sources }
})

function createFakeFetch(sources, { corruptUrl, missingUrl, networkErrorUrl } = {}) {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    if (networkErrorUrl === url) {
      throw new TypeError(`simulated network failure for ${url}`)
    }
    if (missingUrl === url) {
      return new Response('missing', { status: 404 })
    }
    let bytes = sources.get(url)
    if (!bytes) throw new TypeError(`unexpected URL ${url}`)
    if (corruptUrl === url) {
      bytes = Buffer.concat([bytes, Buffer.from('corrupt', 'utf8')])
    }
    return new Response(bytes, { status: 200 })
  }
  return { fetchImpl, calls }
}

async function captureAsyncError(promise) {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('预期 Promise 被拒绝，但它成功完成')
}

describe('fetch-wordlists 失败关闭', () => {
  it.each([
    ['错误字节（最后一个文件才失败）', { corruptUrl: CC_URL }, /与期望清单不一致/],
    ['缺文件（HTTP 404）', { missingUrl: WUBI_URL }, /HTTP 状态必须为 200，实际为 404/],
    ['网络失败', { networkErrorUrl: WUBI_URL }, /simulated network failure/],
  ])('%s：不得覆盖既有归档或修改期望清单', async (_name, options, errorPattern) => {
    await withWorkspaceTempDir('fetch-fail-', async (rootDir) => {
      await copyWorkspaceData(rootDir)
      const trackedPaths = [
        EXPECTED_MANIFEST_PATH,
        ...fixture.manifest.files.map((file) => file.path),
      ]
      const before = await snapshotFiles(rootDir, trackedPaths)
      const { fetchImpl, calls } = createFakeFetch(fixture.sources, options)

      const error = await captureAsyncError(
        fetchWordlists({
          rootDir,
          fetchImpl,
          timeoutMs: 1000,
          logger: silentLogger,
        }),
      )

      expect(error).toBeInstanceOf(Error)
      expect(error.message).toMatch(errorPattern)
      expect(calls.length).toBeGreaterThan(0)
      const after = await snapshotFiles(rootDir, trackedPaths)
      expect(after).toEqual(before)
      await expect(access(resolve(rootDir, PROVENANCE_PATH))).rejects.toMatchObject({
        code: 'ENOENT',
      })
    })
  })

  it('响应最终 URL 与请求 URL 不一致（重定向/分支回退）时失败关闭', async () => {
    await withWorkspaceTempDir('fetch-redirect-', async (rootDir) => {
      await copyWorkspaceData(rootDir)
      const trackedPaths = [
        EXPECTED_MANIFEST_PATH,
        ...fixture.manifest.files.map((file) => file.path),
      ]
      const before = await snapshotFiles(rootDir, trackedPaths)
      const fetchImpl = async () => ({
        ok: true,
        status: 200,
        url: `https://raw.githubusercontent.com/cfbao/chinese-diceware/master/pinyin8k.wordlist`,
        arrayBuffer: async () => Buffer.from('ignored', 'utf8'),
      })

      const error = await captureAsyncError(
        fetchWordlists({ rootDir, fetchImpl, timeoutMs: 1000, logger: silentLogger }),
      )

      expect(error.message).toMatch(/下载地址发生重定向\/漂移/)
      const after = await snapshotFiles(rootDir, trackedPaths)
      expect(after).toEqual(before)
      await expect(access(resolve(rootDir, PROVENANCE_PATH))).rejects.toMatchObject({
        code: 'ENOENT',
      })
    })
  })

  it('期望清单缺失时在联网前失败，且不写入任何文件', async () => {
    await withWorkspaceTempDir('fetch-no-manifest-', async (rootDir) => {
      let called = false
      const fetchImpl = async () => {
        called = true
        throw new Error('不应发起网络请求')
      }
      const error = await captureAsyncError(
        fetchWordlists({ rootDir, fetchImpl, timeoutMs: 1000, logger: silentLogger }),
      )
      expect(error.message).toMatch(/读取期望清单失败/)
      expect(called).toBe(false)
    })
  })

  it('非正数 timeoutMs 在联网前被拒绝', async () => {
    let called = false
    const fetchImpl = async () => {
      called = true
      throw new Error('不应发起网络请求')
    }
    await expect(
      fetchWordlists({ rootDir: WORKSPACE_ROOT, fetchImpl, timeoutMs: 0, logger: silentLogger }),
    ).rejects.toThrow(/timeoutMs 必须为正数/)
    expect(called).toBe(false)
  })
})

describe('fetch-wordlists 成功路径（注入假 fetch，不联网）', () => {
  it('按清单顺序拉取、校验字节/SHA，并原子写入原始文件与和 data:build 一致的 provenance', async () => {
    await withWorkspaceTempDir('fetch-ok-', async (rootDir) => {
      await copyExpectedManifest(rootDir)
      const manifestBefore = await readFile(resolve(rootDir, EXPECTED_MANIFEST_PATH))
      const { fetchImpl, calls } = createFakeFetch(fixture.sources)
      const expectedArtifacts = buildWordlistArtifacts({
        manifest: fixture.manifest,
        manifestBytes: fixture.manifestBytes,
        files: fixture.files,
      })

      const result = await fetchWordlists({
        rootDir,
        fetchImpl,
        timeoutMs: 1000,
        logger: silentLogger,
      })

      expect(calls.map((call) => call.url)).toEqual(
        fixture.manifest.files.map((file) => file.sourceUrl),
      )
      for (const call of calls) {
        expect(call.init.redirect).toBe('error')
        expect(call.init.signal).toBeInstanceOf(globalThis.AbortSignal)
        expect(call.init.signal.aborted).toBe(false)
      }

      for (const file of fixture.manifest.files) {
        const bytes = await readFile(resolve(rootDir, file.path))
        expect(bytes.length).toBe(file.bytes)
        expect(sha256Hex(bytes)).toBe(file.sha256)
        expect(bytes.equals(Buffer.from(fixture.files[file.id]))).toBe(true)
      }
      const manifestAfter = await readFile(resolve(rootDir, EXPECTED_MANIFEST_PATH))
      expect(manifestAfter.equals(manifestBefore)).toBe(true)
      expect(result.files.map((file) => file.id)).toEqual(
        fixture.manifest.files.map((file) => file.id),
      )
      expect(
        result.files.map(({ id, path, bytes, sha256 }) => ({ id, path, bytes, sha256 })),
      ).toEqual(
        fixture.manifest.files.map(({ id, path, bytes, sha256 }) => ({
          id,
          path,
          bytes,
          sha256,
        })),
      )

      const provenanceBytes = await readFile(resolve(rootDir, PROVENANCE_PATH))
      expect(provenanceBytes.equals(Buffer.from(expectedArtifacts.provenanceJson, 'utf8'))).toBe(
        true,
      )
      expect(result.provenance).toEqual({
        path: PROVENANCE_PATH,
        bytes: provenanceBytes.length,
        sha256: sha256Hex(provenanceBytes),
      })

      // 事务暂存目录已清理（父目录本身可保留，内容应为空）。
      expect(await readdir(resolve(rootDir, '.build/data-tmp'))).toEqual([])
    })
  })
})
