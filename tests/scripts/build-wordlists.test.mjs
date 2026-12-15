import { Buffer } from 'node:buffer'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { readExpectedManifest, readExpectedSourceFiles } from '../../scripts/lib/data-files.mjs'
import {
  EXPECTED_MANIFEST_PATH,
  GENERATED_WORDLISTS_PATH,
  PROVENANCE_PATH,
  VERIFICATION_REPORT_PATH,
  buildWordlistArtifacts,
  sha256Hex,
} from '../../scripts/lib/wordlists.mjs'
import { checkWordlists, writeWordlists } from '../../scripts/build-wordlists.mjs'
import {
  WORKSPACE_ROOT,
  copyWorkspaceData,
  silentLogger,
  snapshotFiles,
  withWorkspaceTempDir,
} from './test-helpers.mjs'

let expectedArtifacts

beforeAll(async () => {
  const { manifest, manifestBytes } = await readExpectedManifest(WORKSPACE_ROOT)
  const files = await readExpectedSourceFiles(WORKSPACE_ROOT, manifest)
  expectedArtifacts = buildWordlistArtifacts({ manifest, manifestBytes, files })
})

function trackedPaths(manifest) {
  return [
    EXPECTED_MANIFEST_PATH,
    ...manifest.files.map((file) => file.path),
    GENERATED_WORDLISTS_PATH,
    PROVENANCE_PATH,
    VERIFICATION_REPORT_PATH,
  ]
}

async function prepareFixture(rootDir) {
  const manifest = await copyWorkspaceData(rootDir)
  await writeWordlists({ rootDir, logger: silentLogger })
  return manifest
}

async function captureAsyncError(promise) {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('预期 Promise 被拒绝，但它成功完成')
}

describe('build-wordlists 写入与检查', () => {
  it('--write 原子生成确定性的词表 JSON、provenance 与验证报告，且不改动原始文件', async () => {
    await withWorkspaceTempDir('build-write-', async (rootDir) => {
      const manifest = await copyWorkspaceData(rootDir)
      const rawPaths = [EXPECTED_MANIFEST_PATH, ...manifest.files.map((file) => file.path)]
      const rawBefore = await snapshotFiles(rootDir, rawPaths)

      const result = await writeWordlists({ rootDir, logger: silentLogger })
      const rawAfter = await snapshotFiles(rootDir, rawPaths)
      expect(rawAfter).toEqual(rawBefore)

      const expectedOutputs = [
        [GENERATED_WORDLISTS_PATH, expectedArtifacts.generatedJson, result.generated],
        [PROVENANCE_PATH, expectedArtifacts.provenanceJson, result.provenance],
        [VERIFICATION_REPORT_PATH, expectedArtifacts.reportJson, result.report],
      ]
      for (const [relativePath, expectedJson, summary] of expectedOutputs) {
        const bytes = await readFile(resolve(rootDir, relativePath))
        const expectedBytes = Buffer.from(expectedJson, 'utf8')
        expect(bytes.equals(expectedBytes)).toBe(true)
        expect(summary).toEqual({
          path: relativePath,
          bytes: expectedBytes.length,
          sha256: sha256Hex(expectedBytes),
        })
      }

      const firstBytes = await Promise.all(
        expectedOutputs.map(([relativePath]) => readFile(resolve(rootDir, relativePath))),
      )
      const secondResult = await writeWordlists({ rootDir, logger: silentLogger })
      expect(secondResult).toEqual(result)
      for (const [index, [relativePath]] of expectedOutputs.entries()) {
        const secondBytes = await readFile(resolve(rootDir, relativePath))
        expect(secondBytes.equals(firstBytes[index])).toBe(true)
      }
    })
  })

  it('--check 在临时夹具中通过且不修改任何跟踪文件', async () => {
    await withWorkspaceTempDir('build-check-ok-', async (rootDir) => {
      const manifest = await prepareFixture(rootDir)
      const paths = trackedPaths(manifest)
      const before = await snapshotFiles(rootDir, paths)
      const result = await checkWordlists({ rootDir })
      const after = await snapshotFiles(rootDir, paths)

      expect(after).toEqual(before)
      expect(result.generated).toEqual({
        path: GENERATED_WORDLISTS_PATH,
        bytes: before[GENERATED_WORDLISTS_PATH].bytes,
        sha256: before[GENERATED_WORDLISTS_PATH].sha256,
      })
      expect(result.provenance).toEqual({
        path: PROVENANCE_PATH,
        bytes: before[PROVENANCE_PATH].bytes,
        sha256: before[PROVENANCE_PATH].sha256,
      })
    })
  })

  it.each([
    ['--write', writeWordlists],
    ['--check', checkWordlists],
  ])('原始词表被篡改时 %s 失败且不改动既有生成物、provenance 与报告', async (_mode, operation) => {
    await withWorkspaceTempDir('build-raw-tamper-', async (rootDir) => {
      const manifest = await prepareFixture(rootDir)
      const pinyinFile = manifest.files.find((file) => file.id === 'pinyin8k')
      await writeFile(
        resolve(rootDir, pinyinFile.path),
        Buffer.concat([await readFile(resolve(rootDir, pinyinFile.path)), Buffer.from('\n')]),
      )
      const outputPaths = [GENERATED_WORDLISTS_PATH, PROVENANCE_PATH, VERIFICATION_REPORT_PATH]
      const before = await snapshotFiles(rootDir, outputPaths)

      const error = await captureAsyncError(operation({ rootDir, logger: silentLogger }))

      expect(error.message).toMatch(/与期望清单不一致/)
      expect(error.message).toContain(pinyinFile.path)
      const after = await snapshotFiles(rootDir, outputPaths)
      expect(after).toEqual(before)
    })
  })

  it.each([[GENERATED_WORDLISTS_PATH], [PROVENANCE_PATH]])(
    '缺失 %s 时 --check 失败且不补写或改动其他文件',
    async (missingPath) => {
      await withWorkspaceTempDir('build-missing-', async (rootDir) => {
        const manifest = await prepareFixture(rootDir)
        await rm(resolve(rootDir, missingPath))
        const remainingPaths = trackedPaths(manifest).filter((path) => path !== missingPath)
        const before = await snapshotFiles(rootDir, remainingPaths)

        const error = await captureAsyncError(checkWordlists({ rootDir }))

        expect(error.message).toContain(`生成物缺失：${missingPath}`)
        const after = await snapshotFiles(rootDir, remainingPaths)
        expect(after).toEqual(before)
      })
    },
  )

  it('--check 检测生成物字段篡改、报告字段路径并且不写文件', async () => {
    await withWorkspaceTempDir('build-generated-tamper-', async (rootDir) => {
      const manifest = await prepareFixture(rootDir)
      const generated = JSON.parse(
        await readFile(resolve(rootDir, GENERATED_WORDLISTS_PATH), 'utf8'),
      )
      generated.lists.pinyin.entries[92][1] = '阿Q'
      await writeFile(
        resolve(rootDir, GENERATED_WORDLISTS_PATH),
        `${JSON.stringify(generated, null, 2)}\n`,
      )
      const paths = trackedPaths(manifest)
      const before = await snapshotFiles(rootDir, paths)

      const error = await captureAsyncError(checkWordlists({ rootDir }))

      expect(error.message).toContain(GENERATED_WORDLISTS_PATH)
      expect(error.message).toMatch(/字段不一致/)
      expect(error.message).toContain('$.lists.pinyin.entries[92][1]')
      expect(error.message).toContain('--check 不会修改任何文件')
      const after = await snapshotFiles(rootDir, paths)
      expect(after).toEqual(before)
    })
  })

  it('--check 检测字段相同但序列化字节不同的篡改', async () => {
    await withWorkspaceTempDir('build-serialization-tamper-', async (rootDir) => {
      const manifest = await prepareFixture(rootDir)
      const generated = JSON.parse(
        await readFile(resolve(rootDir, GENERATED_WORDLISTS_PATH), 'utf8'),
      )
      await writeFile(resolve(rootDir, GENERATED_WORDLISTS_PATH), JSON.stringify(generated))
      const paths = trackedPaths(manifest)
      const before = await snapshotFiles(rootDir, paths)

      const error = await captureAsyncError(checkWordlists({ rootDir }))

      expect(error.message).toContain(GENERATED_WORDLISTS_PATH)
      expect(error.message).toContain('字段内容相同但字节序列化不同')
      const after = await snapshotFiles(rootDir, paths)
      expect(after).toEqual(before)
    })
  })

  it('--check 检测 provenance 字段篡改且不写文件', async () => {
    await withWorkspaceTempDir('build-provenance-tamper-', async (rootDir) => {
      const manifest = await prepareFixture(rootDir)
      const provenance = JSON.parse(await readFile(resolve(rootDir, PROVENANCE_PATH), 'utf8'))
      provenance.expectedSha256.bytes += 1
      await writeFile(resolve(rootDir, PROVENANCE_PATH), `${JSON.stringify(provenance, null, 2)}\n`)
      const paths = trackedPaths(manifest)
      const before = await snapshotFiles(rootDir, paths)

      const error = await captureAsyncError(checkWordlists({ rootDir }))

      expect(error.message).toContain(PROVENANCE_PATH)
      expect(error.message).toMatch(/字段不一致/)
      expect(error.message).toContain('$.expectedSha256.bytes')
      const after = await snapshotFiles(rootDir, paths)
      expect(after).toEqual(before)
    })
  })
})
