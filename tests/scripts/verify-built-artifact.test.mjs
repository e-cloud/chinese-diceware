import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { verifyBuiltArtifact } from '../../scripts/verify-built-artifact.mjs'
import { WORKSPACE_ROOT, withWorkspaceTempDir } from './test-helpers.mjs'

const HEAD = '0123456789abcdef0123456789abcdef01234567'
const SCRIPT = resolve(WORKSPACE_ROOT, 'scripts', 'verify-built-artifact.mjs')
const REPORT_RELATIVE_PATH = 'reports/release-candidate.json'

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

async function writeArtifactFixture(root) {
  const html = Buffer.from('<!doctype html><html lang="zh-CN"><body>fixture</body></html>', 'utf8')
  const notices = Buffer.from('# 第三方许可\n', 'utf8')
  const sums = Buffer.from(`${sha256(html)}  chinese-diceware.html\n`, 'utf8')
  const entries = {
    'chinese-diceware.html': html,
    'index.html': html,
    'THIRD_PARTY_NOTICES.md': notices,
    'SHA256SUMS.txt': sums,
  }

  const distDir = join(root, 'dist')
  await mkdir(distDir, { recursive: true })
  for (const [name, bytes] of Object.entries(entries)) {
    await writeFile(join(distDir, name), bytes)
  }

  const files = {}
  for (const [name, bytes] of Object.entries(entries)) {
    files[name] = { bytes: bytes.length, sha256: sha256(bytes) }
  }

  const report = {
    schemaVersion: 1,
    result: 'PASS',
    candidateId: HEAD.slice(0, 12),
    sourceCommit: HEAD,
    sourceClean: true,
    htmlSha256: sha256(html),
    htmlBytes: html.length,
    indexSha256: sha256(html),
    noticesSha256: sha256(notices),
    sha256sumsSha256: sha256(sums),
    files,
  }
  await mkdir(join(root, 'reports'), { recursive: true })
  await writeFile(join(root, REPORT_RELATIVE_PATH), JSON.stringify(report, null, 2))
  return { report, distDir, reportPath: join(root, REPORT_RELATIVE_PATH) }
}

describe('verify-built-artifact 构建产物与候选报告绑定', () => {
  it('接受与预期提交一致的完整产物', async () => {
    await withWorkspaceTempDir('built-artifact-', async (root) => {
      await writeArtifactFixture(root)
      expect(verifyBuiltArtifact({ artifactRoot: root, expectedCommit: HEAD })).toEqual([])
    })
  })

  it('拒绝提交不一致、非 PASS 或 sourceClean=false 的报告', async () => {
    await withWorkspaceTempDir('built-artifact-', async (root) => {
      await writeArtifactFixture(root)
      const commitErrors = verifyBuiltArtifact({
        artifactRoot: root,
        expectedCommit: 'f'.repeat(40),
      }).join('\n')
      expect(commitErrors).toContain('sourceCommit')
      expect(commitErrors).toContain('candidateId')

      const { report, reportPath } = await writeArtifactFixture(join(root, 'dirty'))
      await writeFile(
        reportPath,
        JSON.stringify({ ...report, sourceClean: false, result: 'FAIL' }, null, 2),
      )
      const stateErrors = verifyBuiltArtifact({
        artifactRoot: join(root, 'dirty'),
        expectedCommit: HEAD,
      }).join('\n')
      expect(stateErrors).toContain('sourceClean')
      expect(stateErrors).toContain('result')
    })
  })

  it('拒绝额外文件、缺失文件或内容被篡改的 dist', async () => {
    await withWorkspaceTempDir('built-artifact-', async (root) => {
      const { distDir } = await writeArtifactFixture(root)
      await writeFile(join(distDir, 'extra.txt'), 'extra')
      expect(
        verifyBuiltArtifact({ artifactRoot: root, expectedCommit: HEAD }).join('\n'),
      ).toContain('dist 必须恰好包含')

      await rm(join(distDir, 'extra.txt'))
      await rm(join(distDir, 'SHA256SUMS.txt'))
      expect(
        verifyBuiltArtifact({ artifactRoot: root, expectedCommit: HEAD }).join('\n'),
      ).toContain('SHA256SUMS.txt')

      await writeArtifactFixture(join(root, 'tampered'))
      const tamperedDist = join(root, 'tampered', 'dist')
      await writeFile(join(tamperedDist, 'index.html'), 'tampered')
      expect(
        verifyBuiltArtifact({
          artifactRoot: join(root, 'tampered'),
          expectedCommit: HEAD,
        }).join('\n'),
      ).toContain('index.html')
    })
  })

  it('拒绝无法读取或非法的候选报告', async () => {
    await withWorkspaceTempDir('built-artifact-', async (root) => {
      await writeArtifactFixture(root)
      await writeFile(join(root, REPORT_RELATIVE_PATH), '{')
      expect(
        verifyBuiltArtifact({ artifactRoot: root, expectedCommit: HEAD }).join('\n'),
      ).toContain('JSON')

      await rm(join(root, REPORT_RELATIVE_PATH))
      expect(
        verifyBuiltArtifact({ artifactRoot: root, expectedCommit: HEAD }).join('\n'),
      ).toContain('release-candidate.json')
    })
  })

  it('CLI 通过时退出 0，失败时退出非 0 并写明原因', async () => {
    await withWorkspaceTempDir('built-artifact-cli-', async (root) => {
      await writeArtifactFixture(root)
      const ok = spawnSync(
        process.execPath,
        [SCRIPT, '--artifact-root', root, '--expected-commit', HEAD],
        { cwd: WORKSPACE_ROOT, encoding: 'utf8' },
      )
      expect(ok.status).toBe(0)
      expect(ok.stdout).toContain('通过')
      expect(ok.stderr).toBe('')

      const failed = spawnSync(
        process.execPath,
        [SCRIPT, '--artifact-root', root, '--expected-commit', 'f'.repeat(40)],
        { cwd: WORKSPACE_ROOT, encoding: 'utf8' },
      )
      expect(failed.status).toBe(1)
      expect(failed.stderr).toContain('候选报告')
    })
  })
})
