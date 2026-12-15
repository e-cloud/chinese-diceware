import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { assembleCandidate, CANDIDATE_FILE_NAMES } from '../../scripts/assemble.mjs'
import {
  BUILD_STATUS_SCHEMA_VERSION,
  SOURCE_CLEAN_WARNING,
  runBuildCandidate,
} from '../../scripts/build-candidate.mjs'
import { checkArtifact, collectToolVersions } from '../../scripts/check-artifact.mjs'
import { analyzeHtml } from '../../scripts/lib/csp.mjs'
import { WORKSPACE_ROOT, withWorkspaceTempDir } from './test-helpers.mjs'
import { buildFixtureBaseHtml, prepareSupportFiles } from './support/artifact-fixtures.mjs'

const COMMIT = 'a'.repeat(40)
const CANDIDATE_ID = COMMIT.slice(0, 12)
const RUN_ID = 'test-run-1'
const FIXED_TIME = '2026-12-15T12:00:00.000Z'
const FIXED_NOW = () => new Date(FIXED_TIME)
const OLD_RELEASE_REPORT = '{"old":true}\n'
const OLD_ARTIFACT_CHECK = '{"oldCheck":true}\n'
const TOOL_VERSIONS = {
  node: process.versions.node,
  pnpm: '11.24.0',
  vite: '8.4.3',
  vue: '3.5.47',
  tailwindcss: '4.3.5',
  typescript: '6.0.3',
  'vite-plugin-singlefile': '2.3.4',
  parse5: '8.1.1',
}
const LOCKFILE_INFO = {
  path: 'pnpm-lock.yaml',
  bytes: 1234,
  sha256: 'b'.repeat(64),
  lockfileVersion: '9.0',
  packageManager: 'pnpm@11.24.0',
}

async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'))
}

async function prepareRoot(rootDir) {
  await writeFile(
    join(rootDir, 'THIRD_PARTY_NOTICES.md'),
    await readFile(join(WORKSPACE_ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8'),
    'utf8',
  )
}

function makeBuildWeb({ extraFile = false } = {}) {
  return async ({ rootDir }) => {
    const noticesText = await readFile(join(rootDir, 'THIRD_PARTY_NOTICES.md'), 'utf8')
    const webDir = join(rootDir, '.build', 'web')
    await mkdir(webDir, { recursive: true })
    await writeFile(join(webDir, 'index.html'), buildFixtureBaseHtml({ noticesText }), 'utf8')
    if (extraFile) await writeFile(join(webDir, 'extra.js'), 'console.log("extra")\n', 'utf8')
  }
}

function makeLogger() {
  const records = { logs: [], warns: [], errors: [] }
  return {
    logger: {
      log(message) {
        records.logs.push(message)
      },
      warn(message) {
        records.warns.push(message)
      },
      error(message) {
        records.errors.push(message)
      },
    },
    records,
  }
}

function baseDependencies(rootDir, overrides = {}) {
  return {
    rootDir,
    runId: RUN_ID,
    now: FIXED_NOW,
    getGitInfo: async () => ({ commit: COMMIT, clean: true }),
    checkWordlists: async () => ({ checked: true }),
    buildWeb: makeBuildWeb(),
    collectToolVersions: async () => ({ ...TOOL_VERSIONS }),
    collectLockfileInfo: async () => ({ ...LOCKFILE_INFO }),
    checkArtifact: async () => ({ ok: true, checks: [], failures: [], warnings: [] }),
    ...overrides,
  }
}

describe('build-candidate 成功路径', () => {
  it('隔离旧 dist 与旧报告，新候选换名 dist，报告与状态自洽且校验新候选自身', async () => {
    await withWorkspaceTempDir('build-success-', async (rootDir) => {
      await prepareRoot(rootDir)
      // 旧 dist、旧报告与旧候选残留都必须处理掉。
      await mkdir(join(rootDir, 'dist'), { recursive: true })
      await writeFile(join(rootDir, 'dist', 'old.txt'), 'old dist\n', 'utf8')
      await mkdir(join(rootDir, 'reports'), { recursive: true })
      await writeFile(
        join(rootDir, 'reports', 'release-candidate.json'),
        OLD_RELEASE_REPORT,
        'utf8',
      )
      await writeFile(join(rootDir, 'reports', 'artifact-check.json'), OLD_ARTIFACT_CHECK, 'utf8')
      await mkdir(join(rootDir, '.build', `candidate-${CANDIDATE_ID}`), { recursive: true })
      await writeFile(
        join(rootDir, '.build', `candidate-${CANDIDATE_ID}`, 'stale.txt'),
        'stale',
        'utf8',
      )

      const checkCalls = []
      const { logger, records } = makeLogger()
      const dependencies = baseDependencies(rootDir, {
        logger,
        checkArtifact: async (options) => {
          checkCalls.push({
            ...options,
            candidateEntries: (await readdir(options.distDir)).sort(),
            candidateReport: await readJson(options.reportPath),
          })
          return { ok: true, checks: [{ id: 'fake', ok: true }], failures: [], warnings: [] }
        },
      })
      const result = await runBuildCandidate(dependencies)

      expect(result.ok).toBe(true)
      expect(result.result).toBe('PASS')
      expect(result.candidateId).toBe(CANDIDATE_ID)
      expect(result.sourceCommit).toBe(COMMIT)
      expect(result.sourceClean).toBe(true)
      expect(records.errors).toEqual([])

      // 旧内容移入隔离目录，不留在 dist/reports。
      expect(await readdir(join(rootDir, '.build', 'previous-dist', RUN_ID))).toEqual(['old.txt'])
      expect(
        await readFile(
          join(rootDir, '.build', 'previous-reports', RUN_ID, 'release-candidate.json'),
          'utf8',
        ),
      ).toBe(OLD_RELEASE_REPORT)
      expect(
        await readFile(
          join(rootDir, '.build', 'previous-reports', RUN_ID, 'artifact-check.json'),
          'utf8',
        ),
      ).toBe(OLD_ARTIFACT_CHECK)

      // dist 恰四文件，旧文件与旧候选均不残留。
      const distEntries = (await readdir(join(rootDir, 'dist'))).sort()
      expect(distEntries).toEqual(Object.values(CANDIDATE_FILE_NAMES).sort())
      await expect(
        readdir(join(rootDir, '.build', `candidate-${CANDIDATE_ID}`)),
      ).rejects.toMatchObject({ code: 'ENOENT' })
      await expect(
        readFile(join(rootDir, 'reports', 'artifact-check.json'), 'utf8'),
      ).rejects.toMatchObject({ code: 'ENOENT' })

      // 报告字段与真实 dist 一致。
      const report = await readJson(join(rootDir, 'reports', 'release-candidate.json'))
      expect(report).toEqual(result.report)
      expect(report.schemaVersion).toBe(1)
      expect(report.result).toBe('PASS')
      expect(report.sourceCommit).toBe(COMMIT)
      expect(report.sourceClean).toBe(true)
      expect(report.candidateId).toBe(CANDIDATE_ID)
      expect(report.generatedAt).toBe(FIXED_TIME)
      expect(report.lockfileSha256).toBe(LOCKFILE_INFO.sha256)
      expect(report.lockfile).toEqual({ lockfileVersion: '9.0', packageManager: 'pnpm@11.24.0' })
      expect(report.toolVersions).toEqual(TOOL_VERSIONS)
      expect(report.warnings).toEqual([])
      expect(report.htmlSha256).toBe(
        await sha256File(join(rootDir, 'dist', CANDIDATE_FILE_NAMES.html)),
      )
      expect(report.indexSha256).toBe(report.htmlSha256)
      expect(report.noticesSha256).toBe(
        await sha256File(join(rootDir, 'dist', CANDIDATE_FILE_NAMES.notices)),
      )
      expect(report.sha256sumsSha256).toBe(
        await sha256File(join(rootDir, 'dist', CANDIDATE_FILE_NAMES.sums)),
      )
      expect(report.htmlBytes).toBe(
        (await readFile(join(rootDir, 'dist', CANDIDATE_FILE_NAMES.html))).length,
      )
      expect(Object.keys(report.files).sort()).toEqual(Object.values(CANDIDATE_FILE_NAMES).sort())
      for (const name of Object.values(CANDIDATE_FILE_NAMES)) {
        expect(Object.keys(report.files[name]).sort()).toEqual(['bytes', 'sha256'])
      }
      const html = await readFile(join(rootDir, 'dist', CANDIDATE_FILE_NAMES.html), 'utf8')
      const analysis = analyzeHtml(html)
      expect(analysis.ok).toBe(true)
      expect(report.csp).toEqual({
        content: analysis.csp.content,
        scriptHashes: analysis.csp.scriptHashes,
        styleHashes: analysis.csp.styleHashes,
      })

      // 候选检查必须针对新候选目录与新候选报告，而不是旧 dist/旧发布报告。
      expect(checkCalls).toHaveLength(1)
      expect(checkCalls[0].distDir).toBe(join(rootDir, '.build', `candidate-${CANDIDATE_ID}`))
      expect(checkCalls[0].reportPath).toBe(
        join(rootDir, '.build', 'runs', RUN_ID, 'candidate-report.json'),
      )
      expect(checkCalls[0].candidateEntries).toEqual(Object.values(CANDIDATE_FILE_NAMES).sort())
      expect(checkCalls[0].candidateReport.sourceCommit).toBe(COMMIT)
      expect(checkCalls[0].candidateReport.htmlSha256).toBe(report.htmlSha256)
      expect(checkCalls[0].jsonPath).toBe(
        join(rootDir, '.build', 'runs', RUN_ID, 'artifact-check.json'),
      )

      // 状态文件。
      const status = await readJson(join(rootDir, 'reports', 'build-status.json'))
      expect(status.schemaVersion).toBe(BUILD_STATUS_SCHEMA_VERSION)
      expect(status.result).toBe('PASS')
      expect(status.runId).toBe(RUN_ID)
      expect(status.stage).toBe('done')
      expect(status.failedStage).toBeNull()
      expect(status.error).toBeNull()
      expect(status.sourceCommit).toBe(COMMIT)
      expect(status.sourceClean).toBe(true)
      expect(status.distPresent).toBe(true)
      expect(status.releaseReportPath).toBe('reports/release-candidate.json')
      expect(status.previousDistPath).toBe(`.build/previous-dist/${RUN_ID}`)
      expect(status.previousReportPath).toBe(
        `.build/previous-reports/${RUN_ID}/release-candidate.json`,
      )
      expect(status.previousArtifactCheckPath).toBe(
        `.build/previous-reports/${RUN_ID}/artifact-check.json`,
      )
      expect(status.candidateReportPath).toBe(`.build/runs/${RUN_ID}/candidate-report.json`)
      expect(status.artifactCheckPath).toBe(`.build/runs/${RUN_ID}/artifact-check.json`)
      expect(status.workDir).toBe(`.build/runs/${RUN_ID}`)
      expect(status.startedAt).toBe(FIXED_TIME)
      expect(status.finishedAt).toBe(FIXED_TIME)
      expect(status.warnings).toEqual([])
    })
  })

  it('sourceClean=false 仍成功写出报告，但在报告、状态与输出中明确警告', async () => {
    await withWorkspaceTempDir('build-clean-false-', async (rootDir) => {
      await prepareRoot(rootDir)
      const { logger, records } = makeLogger()
      const result = await runBuildCandidate(
        baseDependencies(rootDir, {
          logger,
          getGitInfo: async () => ({ commit: COMMIT, clean: false }),
        }),
      )
      expect(result.ok).toBe(true)
      expect(result.sourceClean).toBe(false)
      expect(result.report.sourceClean).toBe(false)
      expect(result.report.warnings).toContainEqual({
        code: 'source-clean-false',
        message: SOURCE_CLEAN_WARNING,
      })
      expect(records.warns).toContain(SOURCE_CLEAN_WARNING)
      const status = await readJson(join(rootDir, 'reports', 'build-status.json'))
      expect(status.result).toBe('PASS')
      expect(status.sourceClean).toBe(false)
      expect(status.warnings).toContainEqual({
        code: 'source-clean-false',
        message: SOURCE_CLEAN_WARNING,
      })
      expect(status.releaseReportPath).toBe('reports/release-candidate.json')
    })
  })

  it('真实 assembler + 真实 check-artifact 校验新候选与最终 dist 自洽', async () => {
    await withWorkspaceTempDir('build-integration-', async (rootDir) => {
      await prepareSupportFiles(rootDir)
      const toolVersions = await collectToolVersions({ rootDir: WORKSPACE_ROOT })
      const result = await runBuildCandidate(
        baseDependencies(rootDir, {
          rootDir,
          getGitInfo: async () => ({ commit: COMMIT, clean: true }),
          collectToolVersions: async () => toolVersions,
          // 使用真实的 collectLockfileInfo 与 check-artifact（默认值）。
          collectLockfileInfo: undefined,
          checkArtifact: undefined,
        }),
      )
      // 让默认实现生效：undefined 会回退到真实依赖。
      expect(result.ok).toBe(true)
      expect(result.report.sourceCommit).toBe(COMMIT)
      const finalCheck = await checkArtifact({
        rootDir,
        jsonPath: join(rootDir, 'reports', 'artifact-check.json'),
      })
      expect(finalCheck.ok).toBe(true)
      expect(finalCheck.result).toBe('PASS')
      expect(finalCheck.failures).toEqual([])
      expect(finalCheck.report.sourceCommit).toBe(COMMIT)
      expect(finalCheck.report.sourceClean).toBe(true)
    })
  })
})

describe('build-candidate 失败路径', () => {
  it('词表只读检查失败：不回填旧 dist、无旧报告残留、状态准确', async () => {
    await withWorkspaceTempDir('build-wordlist-fail-', async (rootDir) => {
      await prepareRoot(rootDir)
      await mkdir(join(rootDir, 'dist'), { recursive: true })
      await writeFile(join(rootDir, 'dist', 'old.txt'), 'old dist\n', 'utf8')
      await mkdir(join(rootDir, 'reports'), { recursive: true })
      await writeFile(
        join(rootDir, 'reports', 'release-candidate.json'),
        OLD_RELEASE_REPORT,
        'utf8',
      )
      let buildWebCalled = false
      let checkCalled = false
      const result = await runBuildCandidate(
        baseDependencies(rootDir, {
          checkWordlists: async () => {
            const error = new Error('wordlist mismatch')
            error.code = 'wordlist-mismatch'
            throw error
          },
          buildWeb: async () => {
            buildWebCalled = true
          },
          checkArtifact: async () => {
            checkCalled = true
            return { ok: true, checks: [], failures: [], warnings: [] }
          },
        }),
      )
      expect(result.ok).toBe(false)
      expect(result.failedStage).toBe('wordlists')
      expect(result.error.code).toBe('wordlist-mismatch')
      expect(result.error.message).toContain('wordlist mismatch')
      expect(buildWebCalled).toBe(false)
      expect(checkCalled).toBe(false)
      await expect(readdir(join(rootDir, 'dist'))).rejects.toMatchObject({ code: 'ENOENT' })
      expect(await readdir(join(rootDir, '.build', 'previous-dist', RUN_ID))).toEqual(['old.txt'])
      await expect(
        readFile(join(rootDir, 'reports', 'release-candidate.json'), 'utf8'),
      ).rejects.toMatchObject({ code: 'ENOENT' })
      await expect(
        readFile(join(rootDir, 'reports', 'artifact-check.json'), 'utf8'),
      ).rejects.toMatchObject({ code: 'ENOENT' })
      const status = await readJson(join(rootDir, 'reports', 'build-status.json'))
      expect(status.result).toBe('FAILED')
      expect(status.failedStage).toBe('wordlists')
      expect(status.stage).toBe('wordlists')
      expect(status.error).toEqual({ code: 'wordlist-mismatch', message: 'wordlist mismatch' })
      expect(status.sourceCommit).toBe(COMMIT)
      expect(status.sourceClean).toBe(true)
      expect(status.distPresent).toBe(false)
      expect(status.releaseReportPath).toBeNull()
      expect(status.candidateReportPath).toBeNull()
      expect(status.artifactCheckPath).toBeNull()
      expect(status.previousDistPath).toBe(`.build/previous-dist/${RUN_ID}`)
      expect(status.previousReportPath).toBe(
        `.build/previous-reports/${RUN_ID}/release-candidate.json`,
      )
      expect(status.quarantinedCandidatePath).toBeNull()
    })
  })

  it('Vite 产物不唯一时失败，且不进入组装', async () => {
    await withWorkspaceTempDir('build-vite-fail-', async (rootDir) => {
      await prepareRoot(rootDir)
      let assembleCalled = false
      const result = await runBuildCandidate(
        baseDependencies(rootDir, {
          buildWeb: makeBuildWeb({ extraFile: true }),
          assemble: async () => {
            assembleCalled = true
          },
        }),
      )
      expect(result.ok).toBe(false)
      expect(result.failedStage).toBe('vite-build')
      expect(result.error.code).toBe('vite-output-invalid')
      expect(result.error.message).toContain('extra.js')
      expect(assembleCalled).toBe(false)
      await expect(readdir(join(rootDir, 'dist'))).rejects.toMatchObject({ code: 'ENOENT' })
      const status = await readJson(join(rootDir, 'reports', 'build-status.json'))
      expect(status.result).toBe('FAILED')
      expect(status.failedStage).toBe('vite-build')
      expect(status.distPresent).toBe(false)
      expect(status.error.code).toBe('vite-output-invalid')
    })
  })

  it('组装阶段失败：隔离半成品候选目录并保持 dist 不存在', async () => {
    await withWorkspaceTempDir('build-assemble-fail-', async (rootDir) => {
      await prepareRoot(rootDir)
      const result = await runBuildCandidate(
        baseDependencies(rootDir, {
          assemble: async ({ outputDir }) => {
            await mkdir(outputDir, { recursive: true })
            await writeFile(join(outputDir, 'partial.txt'), 'partial', 'utf8')
            const error = new Error('assembled structure invalid')
            error.code = 'structure-invalid'
            throw error
          },
        }),
      )
      expect(result.ok).toBe(false)
      expect(result.failedStage).toBe('assemble')
      expect(result.error.code).toBe('structure-invalid')
      await expect(
        readdir(join(rootDir, '.build', `candidate-${CANDIDATE_ID}`)),
      ).rejects.toMatchObject({ code: 'ENOENT' })
      expect(result.quarantinedCandidatePath).toBe(`.build/runs/${RUN_ID}/failed-candidate`)
      expect(await readdir(join(rootDir, '.build', 'runs', RUN_ID, 'failed-candidate'))).toEqual([
        'partial.txt',
      ])
      await expect(readdir(join(rootDir, 'dist'))).rejects.toMatchObject({ code: 'ENOENT' })
      const status = await readJson(join(rootDir, 'reports', 'build-status.json'))
      expect(status.failedStage).toBe('assemble')
      expect(status.quarantinedCandidatePath).toBe(`.build/runs/${RUN_ID}/failed-candidate`)
      expect(status.distPresent).toBe(false)
      expect(status.releaseReportPath).toBeNull()
    })
  })

  it('候选检查失败：使用新候选报告，旧发布报告不残留，候选被隔离', async () => {
    await withWorkspaceTempDir('build-check-fail-', async (rootDir) => {
      await prepareRoot(rootDir)
      await mkdir(join(rootDir, 'reports'), { recursive: true })
      await writeFile(
        join(rootDir, 'reports', 'release-candidate.json'),
        OLD_RELEASE_REPORT,
        'utf8',
      )
      const result = await runBuildCandidate(
        baseDependencies(rootDir, {
          checkArtifact: async () => ({
            ok: false,
            checks: [{ id: 'report-result', ok: false }],
            failures: [{ code: 'report-result', message: 'report.result 必须为 PASS' }],
            warnings: [],
          }),
        }),
      )
      expect(result.ok).toBe(false)
      expect(result.failedStage).toBe('candidate-check')
      expect(result.error.code).toBe('candidate-check-failed')
      expect(result.error.message).toContain('report-result')
      await expect(readdir(join(rootDir, 'dist'))).rejects.toMatchObject({ code: 'ENOENT' })
      await expect(
        readFile(join(rootDir, 'reports', 'release-candidate.json'), 'utf8'),
      ).rejects.toMatchObject({ code: 'ENOENT' })
      expect(result.quarantinedCandidatePath).toBe(`.build/runs/${RUN_ID}/failed-candidate`)
      expect(
        (await readdir(join(rootDir, '.build', 'runs', RUN_ID, 'failed-candidate'))).sort(),
      ).toEqual(Object.values(CANDIDATE_FILE_NAMES).sort())
      // 候选报告已生成且属于新候选，而不是旧报告。
      const candidateReport = await readJson(
        join(rootDir, '.build', 'runs', RUN_ID, 'candidate-report.json'),
      )
      expect(candidateReport.sourceCommit).toBe(COMMIT)
      expect(candidateReport.htmlSha256).toMatch(/^[0-9a-f]{64}$/)
      expect(candidateReport.result).toBe('PASS')
      const status = await readJson(join(rootDir, 'reports', 'build-status.json'))
      expect(status.failedStage).toBe('candidate-check')
      expect(status.error.code).toBe('candidate-check-failed')
      expect(status.candidateReportPath).toBe(`.build/runs/${RUN_ID}/candidate-report.json`)
      expect(status.artifactCheckPath).toBe(`.build/runs/${RUN_ID}/artifact-check.json`)
      expect(status.distPresent).toBe(false)
      expect(status.releaseReportPath).toBeNull()
      expect(status.previousReportPath).toBe(
        `.build/previous-reports/${RUN_ID}/release-candidate.json`,
      )
      expect(status.quarantinedCandidatePath).toBe(`.build/runs/${RUN_ID}/failed-candidate`)
    })
  })

  it('dist 换名后写入发布报告失败：隔离 dist 与报告，保持 dist 不存在', async () => {
    await withWorkspaceTempDir('build-release-report-fail-', async (rootDir) => {
      await prepareRoot(rootDir)
      const result = await runBuildCandidate(
        baseDependencies(rootDir, {
          assemble: async (options) => {
            const assembled = await assembleCandidate(options)
            // 在 switch-dist 之后写入发布报告时制造目标冲突（同名目录）。
            await mkdir(join(rootDir, 'reports', 'release-candidate.json', 'blocker'), {
              recursive: true,
            })
            return assembled
          },
        }),
      )
      expect(result.ok).toBe(false)
      expect(result.failedStage).toBe('release-report')
      await expect(readdir(join(rootDir, 'dist'))).rejects.toMatchObject({ code: 'ENOENT' })
      expect(result.failedDistPath).toBe(`.build/runs/${RUN_ID}/failed-dist`)
      expect(result.failedReleaseReportPath).toBe(
        `.build/runs/${RUN_ID}/failed-release-candidate.json`,
      )
      expect(await readdir(join(rootDir, '.build', 'runs', RUN_ID, 'failed-dist'))).toEqual(
        expect.arrayContaining(Object.values(CANDIDATE_FILE_NAMES)),
      )
      // 作为冲突源的目录被整体移入隔离路径，原报告路径不再存在。
      await expect(
        readFile(join(rootDir, 'reports', 'release-candidate.json'), 'utf8'),
      ).rejects.toMatchObject({ code: 'ENOENT' })
      expect(
        await readdir(join(rootDir, '.build', 'runs', RUN_ID, 'failed-release-candidate.json')),
      ).toEqual(['blocker'])
      const status = await readJson(join(rootDir, 'reports', 'build-status.json'))
      expect(status.result).toBe('FAILED')
      expect(status.failedStage).toBe('release-report')
      expect(status.distPresent).toBe(false)
      expect(status.failedDistPath).toBe(`.build/runs/${RUN_ID}/failed-dist`)
      expect(status.releaseReportPath).toBeNull()
    })
  })

  it('git 信息缺失或非法时失败，且 sourceClean 不得误称 clean', async () => {
    await withWorkspaceTempDir('build-git-fail-', async (rootDir) => {
      await prepareRoot(rootDir)
      const result = await runBuildCandidate(
        baseDependencies(rootDir, {
          getGitInfo: async () => {
            throw new Error('fatal: not a git repository')
          },
        }),
      )
      expect(result.ok).toBe(false)
      expect(result.failedStage).toBe('git-info')
      expect(result.error.message).toContain('not a git repository')
      expect(result.sourceCommit).toBeNull()
      expect(result.sourceClean).toBeNull()
      await expect(readdir(join(rootDir, 'dist'))).rejects.toMatchObject({ code: 'ENOENT' })
      const status = await readJson(join(rootDir, 'reports', 'build-status.json'))
      expect(status.sourceCommit).toBeNull()
      expect(status.sourceClean).toBeNull()
      expect(status.failedStage).toBe('git-info')
      expect(status.releaseReportPath).toBeNull()
    })

    await withWorkspaceTempDir('build-git-invalid-', async (rootDir) => {
      await prepareRoot(rootDir)
      const result = await runBuildCandidate(
        baseDependencies(rootDir, {
          getGitInfo: async () => ({ commit: 'abc', clean: true }),
        }),
      )
      expect(result.ok).toBe(false)
      expect(result.failedStage).toBe('git-info')
      expect(result.error.code).toBe('git-info-invalid')
      expect(result.sourceClean).toBeNull()
    })
  })
})

async function sha256File(path) {
  const { sha256Hex } = await import('../../scripts/assemble.mjs')
  return sha256Hex(await readFile(path))
}
