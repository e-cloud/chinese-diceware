/**
 * 正式候选构建流水线。
 *
 * 串行阶段：
 * 1. 把现有 dist/ 整体移入 .build/previous-dist/<runId>/，并隔离旧的发布报告；
 * 2. 词表只读检查（不修改 data/）；
 * 3. Vite 单文件构建到 .build/web（仅输出一个 index.html）；
 * 4. 组装 CSP 与候选目录 .build/candidate-<id>/（四个文件）；
 * 5. 生成候选报告并调用 check-artifact 核心校验新候选；
 * 6. 把候选目录整体换名为 dist/，原子写入 reports/release-candidate.json 与
 *    reports/build-status.json。
 *
 * 任一阶段失败：不回填旧 dist，隔离本次候选，保持 dist 不存在，写 FAILED 状态。
 * sourceClean=false 允许产出开发/E2E 用候选，但会在报告、状态与输出中明确警告；
 * 发布门禁由 verify:release 与 A15 另行要求干净工作区。
 */
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { lstat, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import { checkWordlists } from './build-wordlists.mjs'
import {
  CANDIDATE_FILE_NAMES,
  assembleCandidate,
  decodeUtf8Strict,
  sha256Hex,
} from './assemble.mjs'
import {
  REPORT_SCHEMA_VERSION,
  REQUIRED_TOOL_VERSION_KEYS,
  checkArtifact,
  collectLockfileInfo,
  collectToolVersions,
} from './check-artifact.mjs'
import { verifyArtifactHtml } from './lib/csp.mjs'

const execFileAsync = promisify(execFile)

export const BUILD_STATUS_SCHEMA_VERSION = 1
export const SOURCE_CLEAN_WARNING =
  'sourceClean=false：工作区存在未提交/未跟踪改动，该候选仅供开发与 E2E 使用；verify:release 与 A15 仍要求干净工作区'

const PROJECT_ROOT = resolve(import.meta.dirname, '..')
const RUN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/
const COMMIT_PATTERN = /^[0-9a-f]{40}$/
const TOOL_VERSION_PACKAGES = Object.freeze({
  vite: 'vite',
  vue: 'vue',
  tailwindcss: 'tailwindcss',
  typescript: 'typescript',
  'vite-plugin-singlefile': 'vite-plugin-singlefile',
  parse5: 'parse5',
})

class BuildError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'BuildError'
    this.code = code
  }
}

let tempSequence = 0

function defaultRunId(date) {
  const stamp = date.toISOString().replace(/\D/g, '').slice(0, 14)
  return `${stamp}-${process.pid}-${randomBytes(3).toString('hex')}`
}

function isoNow(nowFn) {
  const value = nowFn()
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) {
    throw new BuildError('invalid-now', '注入的 now() 未返回有效时间')
  }
  return date.toISOString()
}

function sanitizeMessage(error, rootDir) {
  let text = error && typeof error.message === 'string' ? error.message : String(error ?? '')
  const home = homedir()
  const replacements = [
    [rootDir, '<root>'],
    [rootDir.replace(/\\/g, '/'), '<root>'],
    [home, '<home>'],
    [home.replace(/\\/g, '/'), '<home>'],
  ]
  for (const [needle, token] of replacements) {
    if (needle) text = text.split(needle).join(token)
  }
  text = text
    .replace(/\p{Cc}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > 600 ? `${text.slice(0, 600)}…` : text
}

function summarizeError(error, rootDir) {
  const rawCode =
    error && typeof error.code === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(error.code)
      ? error.code
      : null
  const code = rawCode ?? (error instanceof BuildError ? error.code : 'build-error')
  let message = sanitizeMessage(error, rootDir)
  if (rawCode && message.startsWith(`[${rawCode}] `)) {
    message = message.slice(rawCode.length + 3)
  }
  return { code, message }
}

async function pathExists(target) {
  try {
    await lstat(target)
    return true
  } catch (error) {
    if (error?.code === 'ENOENT') return false
    throw error
  }
}

async function availablePath(basePath) {
  for (let index = 0; index < 100; index += 1) {
    const candidate = index === 0 ? basePath : `${basePath}-${index}`
    if (!(await pathExists(candidate))) return candidate
  }
  throw new BuildError('quarantine-path-unavailable', '无法分配可用的隔离路径')
}

async function writeJsonAtomic(targetPath, value) {
  const directory = dirname(targetPath)
  await mkdir(directory, { recursive: true })
  const temporaryPath = `${targetPath}.${process.pid}.${tempSequence}.tmp`
  tempSequence += 1
  const text = `${JSON.stringify(value, null, 2)}\n`
  try {
    await writeFile(temporaryPath, text, 'utf8')
    await rename(temporaryPath, targetPath)
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => {})
    throw error
  }
}

async function runGit(rootDir, args, env) {
  try {
    const { stdout } = await execFileAsync('git', ['-C', rootDir, ...args], {
      encoding: 'utf8',
      windowsHide: true,
      maxBuffer: 8 * 1024 * 1024,
      env: { ...env, GIT_OPTIONAL_LOCKS: '0' },
    })
    return stdout
  } catch (error) {
    const stderr =
      typeof error?.stderr === 'string'
        ? error.stderr.trim()
        : Buffer.isBuffer(error?.stderr)
          ? error.stderr.toString('utf8').trim()
          : ''
    const detail = stderr || error?.message || '未知错误'
    throw new BuildError(
      'git-failed',
      `执行 git ${args[0]} 失败：${sanitizeMessage({ message: detail }, rootDir)}`,
    )
  }
}

async function defaultGetGitInfo({ rootDir, env }) {
  const gitEnv = { ...env, GIT_OPTIONAL_LOCKS: '0' }
  const commit = (await runGit(rootDir, ['rev-parse', '--verify', 'HEAD'], gitEnv)).trim()
  const status = await runGit(rootDir, ['status', '--porcelain', '--untracked-files=all'], gitEnv)
  return { commit, clean: status.trim() === '' }
}

function normalizeGitInfo(value) {
  if (!value || typeof value.commit !== 'string' || !COMMIT_PATTERN.test(value.commit)) {
    throw new BuildError('git-info-invalid', '无法取得有效的 40 位小写 git commit')
  }
  if (typeof value.clean !== 'boolean') {
    throw new BuildError('git-info-invalid', 'git 工作区状态必须为布尔值')
  }
  return { commit: value.commit, clean: value.clean }
}

async function defaultBuildWeb({ rootDir }) {
  const { build } = await import('vite')
  await build({
    root: rootDir,
    configFile: resolve(rootDir, 'vite.config.ts'),
    logLevel: 'info',
  })
}

async function collectCandidateFiles(candidateDir) {
  const expectedNames = Object.values(CANDIDATE_FILE_NAMES)
  const entries = await readdir(candidateDir, { withFileTypes: true })
  const actualNames = entries.map((entry) => entry.name).sort()
  const expectedSorted = [...expectedNames].sort()
  if (
    actualNames.length !== expectedSorted.length ||
    actualNames.some((name, index) => name !== expectedSorted[index])
  ) {
    throw new BuildError(
      'candidate-files-invalid',
      `候选目录必须恰含四个文件，实际为：${actualNames.join(', ') || '（空）'}`,
    )
  }
  const files = {}
  for (const name of expectedNames) {
    const fullPath = join(candidateDir, name)
    const stats = await lstat(fullPath)
    if (!stats.isFile() || stats.isSymbolicLink()) {
      throw new BuildError('candidate-files-invalid', `候选文件不是常规文件：${name}`)
    }
    const data = await readFile(fullPath)
    files[name] = { bytes: data.length, sha256: sha256Hex(data) }
  }
  return files
}

function validateToolVersions(toolVersions) {
  if (!toolVersions || typeof toolVersions !== 'object' || Array.isArray(toolVersions)) {
    throw new BuildError('tool-versions-invalid', 'toolVersions 必须为对象')
  }
  for (const key of REQUIRED_TOOL_VERSION_KEYS) {
    if (typeof toolVersions[key] !== 'string' || toolVersions[key].trim() === '') {
      throw new BuildError('tool-versions-invalid', `toolVersions 缺少版本字段：${key}`)
    }
  }
  return { ...toolVersions }
}

function validateLockfileInfo(lockfileInfo) {
  if (
    !lockfileInfo ||
    typeof lockfileInfo !== 'object' ||
    typeof lockfileInfo.sha256 !== 'string' ||
    typeof lockfileInfo.lockfileVersion !== 'string' ||
    lockfileInfo.lockfileVersion === ''
  ) {
    throw new BuildError(
      'lockfile-info-invalid',
      '无法取得 pnpm-lock.yaml 的哈希与 lockfileVersion',
    )
  }
  return lockfileInfo
}

/**
 * 运行完整候选构建流水线。所有外部阶段都可注入，便于测试失败与成功路径。
 * @param {object} [options]
 * @returns {Promise<object>} 结构化结果；失败时 ok=false 且已写状态文件。
 */
export async function runBuildCandidate(options = {}) {
  const rootDir = resolve(options.rootDir ?? PROJECT_ROOT)
  const env = options.env ?? process.env
  const logger = options.logger ?? console
  const nowFn = options.now ?? (() => new Date())
  const runId = options.runId ?? defaultRunId(nowFn())
  if (typeof runId !== 'string' || !RUN_ID_PATTERN.test(runId)) {
    throw new BuildError('run-id-invalid', 'runId 格式非法')
  }

  const getGitInfoFn = options.getGitInfo ?? defaultGetGitInfo
  const wordlistFn =
    options.checkWordlists ?? (({ rootDir: target }) => checkWordlists({ rootDir: target }))
  const buildWebFn = options.buildWeb ?? defaultBuildWeb
  const assembleFn = options.assemble ?? assembleCandidate
  const checkFn = options.checkArtifact ?? checkArtifact
  const toolVersionsFn = options.collectToolVersions ?? collectToolVersions
  const lockfileInfoFn = options.collectLockfileInfo ?? collectLockfileInfo

  const reportsDir = join(rootDir, 'reports')
  const reportPath = join(reportsDir, 'release-candidate.json')
  const artifactCheckReportPath = join(reportsDir, 'artifact-check.json')
  const statusPath = join(reportsDir, 'build-status.json')
  const distDir = join(rootDir, 'dist')
  const buildDir = join(rootDir, '.build')
  const webDir = join(buildDir, 'web')
  const workDir = join(buildDir, 'runs', runId)
  const previousDistDir = join(buildDir, 'previous-dist', runId)
  const previousReportsDir = join(buildDir, 'previous-reports', runId)
  const candidateReportTarget = join(workDir, 'candidate-report.json')
  const candidateCheckTarget = join(workDir, 'artifact-check.json')

  const ctx = {
    stage: 'prepare',
    git: null,
    candidateId: null,
    candidateDir: null,
    candidateReportPath: null,
    artifactCheckPath: null,
    previousDistPath: null,
    previousReportPath: null,
    previousArtifactCheckPath: null,
    quarantinedCandidatePath: null,
    failedDistPath: null,
    failedReleaseReportPath: null,
    releaseReportWritten: false,
    distSwitched: false,
    report: null,
    checkSummary: null,
    warnings: [],
    cleanupWarnings: [],
    error: null,
  }

  const relativeToRoot = (target) => {
    const rel = relative(rootDir, target)
    if (rel === '') return '.'
    if (rel.startsWith('..') || isAbsolute(rel)) return null
    return rel.split(sep).join('/')
  }

  const startedAt = isoNow(nowFn)

  const buildStatus = async (result, extra = {}) => {
    const distPresent = await pathExists(distDir)
    return {
      schemaVersion: BUILD_STATUS_SCHEMA_VERSION,
      result,
      runId,
      stage: extra.stage ?? ctx.stage,
      failedStage: result === 'FAILED' ? ctx.stage : null,
      error: result === 'FAILED' ? (extra.error ?? ctx.error) : null,
      sourceCommit: ctx.git?.commit ?? null,
      sourceClean: ctx.git?.clean ?? null,
      candidateId: ctx.candidateId,
      startedAt,
      finishedAt: result === 'RUNNING' ? null : isoNow(nowFn),
      distPresent,
      releaseReportPath: result === 'PASS' ? relativeToRoot(reportPath) : null,
      candidateReportPath: ctx.candidateReportPath,
      artifactCheckPath: ctx.artifactCheckPath,
      previousDistPath: ctx.previousDistPath,
      previousReportPath: ctx.previousReportPath,
      previousArtifactCheckPath: ctx.previousArtifactCheckPath,
      quarantinedCandidatePath: ctx.quarantinedCandidatePath,
      failedDistPath: ctx.failedDistPath,
      failedReleaseReportPath: ctx.failedReleaseReportPath,
      workDir: relativeToRoot(workDir),
      warnings: [...ctx.warnings, ...ctx.cleanupWarnings],
      message: extra.message ?? null,
    }
  }

  const writeStatus = async (result, extra = {}) => {
    const status = await buildStatus(result, extra)
    await writeJsonAtomic(statusPath, status)
    return status
  }

  const quarantineFile = async (sourcePath, destinationName, field) => {
    if (!(await pathExists(sourcePath))) return null
    const target = join(previousReportsDir, destinationName)
    if (await pathExists(target)) {
      throw new BuildError('previous-report-exists', '旧报告隔离目录已存在同名文件')
    }
    await mkdir(previousReportsDir, { recursive: true })
    await rename(sourcePath, target)
    ctx[field] = relativeToRoot(target)
    return ctx[field]
  }

  const cleanupAfterFailure = async () => {
    // 无论失败发生在哪一步，reports/release-candidate.json 都不能留下旧/新报告。
    if (await pathExists(reportPath)) {
      try {
        await mkdir(workDir, { recursive: true })
        const target = await availablePath(join(workDir, 'failed-release-candidate.json'))
        await rename(reportPath, target)
        ctx.failedReleaseReportPath = relativeToRoot(target)
      } catch {
        try {
          await rm(reportPath, { recursive: true, force: true })
          ctx.cleanupWarnings.push({
            code: 'failed-release-report-removed',
            message: '无法隔离失败的发布报告，已删除',
          })
        } catch (removeError) {
          ctx.cleanupWarnings.push({
            code: 'failed-release-report-cleanup',
            message: `无法清理发布报告：${sanitizeMessage(removeError, rootDir)}`,
          })
        }
      }
    }

    if (ctx.distSwitched) {
      try {
        await mkdir(workDir, { recursive: true })
        const target = await availablePath(join(workDir, 'failed-dist'))
        await rename(distDir, target)
        ctx.failedDistPath = relativeToRoot(target)
        ctx.distSwitched = false
      } catch {
        try {
          await rm(distDir, { recursive: true, force: true })
          ctx.distSwitched = false
          ctx.cleanupWarnings.push({
            code: 'failed-dist-removed',
            message: '无法隔离失败的 dist，已删除以保证 dist 不存在',
          })
        } catch (removeError) {
          ctx.cleanupWarnings.push({
            code: 'failed-dist-cleanup',
            message: `无法移除 dist：${sanitizeMessage(removeError, rootDir)}`,
          })
        }
      }
    }

    if (ctx.candidateDir && (await pathExists(ctx.candidateDir))) {
      try {
        await mkdir(workDir, { recursive: true })
        const target = await availablePath(join(workDir, 'failed-candidate'))
        await rename(ctx.candidateDir, target)
        ctx.quarantinedCandidatePath = relativeToRoot(target)
      } catch {
        try {
          await rm(ctx.candidateDir, { recursive: true, force: true })
          ctx.cleanupWarnings.push({
            code: 'failed-candidate-removed',
            message: '无法隔离候选目录，已删除',
          })
        } catch (removeError) {
          ctx.cleanupWarnings.push({
            code: 'failed-candidate-cleanup',
            message: `无法清理候选目录：${sanitizeMessage(removeError, rootDir)}`,
          })
        }
      }
    }
  }

  try {
    await mkdir(workDir, { recursive: true })
    await writeStatus('RUNNING', { stage: 'prepare', message: '构建进行中' })

    ctx.stage = 'prepare'
    if (await pathExists(distDir)) {
      if (await pathExists(previousDistDir)) {
        throw new BuildError('previous-dist-exists', '旧 dist 隔离目录已存在')
      }
      await mkdir(dirname(previousDistDir), { recursive: true })
      await rename(distDir, previousDistDir)
      ctx.previousDistPath = relativeToRoot(previousDistDir)
    }
    await quarantineFile(reportPath, 'release-candidate.json', 'previousReportPath')
    await quarantineFile(
      artifactCheckReportPath,
      'artifact-check.json',
      'previousArtifactCheckPath',
    )

    ctx.stage = 'git-info'
    logger.log?.('读取 git 提交与工作区状态…')
    ctx.git = normalizeGitInfo(await getGitInfoFn({ rootDir, env }))
    if (ctx.git.clean === false) {
      ctx.warnings.push({ code: 'source-clean-false', message: SOURCE_CLEAN_WARNING })
    }
    ctx.candidateId = ctx.git.commit.slice(0, 12)
    ctx.candidateDir = join(buildDir, `candidate-${ctx.candidateId}`)

    ctx.stage = 'wordlists'
    logger.log?.('[1/4] 词表只读检查（不修改数据）…')
    ctx.wordlists = await wordlistFn({ rootDir })

    ctx.stage = 'vite-build'
    logger.log?.('[2/4] Vite 单文件构建 → .build/web')
    await rm(webDir, { recursive: true, force: true })
    await buildWebFn({ rootDir, env, logger, runId, webDir })
    const webEntries = await readdir(webDir, { withFileTypes: true })
    const indexEntry = webEntries.find((entry) => entry.name === 'index.html')
    if (
      webEntries.length !== 1 ||
      !indexEntry ||
      !indexEntry.isFile() ||
      indexEntry.isSymbolicLink()
    ) {
      const names =
        webEntries
          .map((entry) => entry.name)
          .sort()
          .join(', ') || '（空）'
      throw new BuildError(
        'vite-output-invalid',
        `Vite 构建应只输出单个 index.html，实际为：${names}`,
      )
    }

    ctx.stage = 'assemble'
    logger.log?.(`[3/4] 组装候选 → .build/candidate-${ctx.candidateId}`)
    await rm(ctx.candidateDir, { recursive: true, force: true })
    await assembleFn({
      rootDir,
      inputPath: join(webDir, 'index.html'),
      outputDir: ctx.candidateDir,
      noticesPath: join(rootDir, CANDIDATE_FILE_NAMES.notices),
      id: ctx.candidateId,
      logger,
    })

    ctx.stage = 'candidate-report'
    const candidateFiles = await collectCandidateFiles(ctx.candidateDir)
    const htmlBuffer = await readFile(join(ctx.candidateDir, CANDIDATE_FILE_NAMES.html))
    const htmlText = decodeUtf8Strict(htmlBuffer, '候选 HTML')
    const verification = verifyArtifactHtml(htmlText)
    if (!verification.ok || !verification.analysis?.csp) {
      const codes =
        verification.violations
          .slice(0, 5)
          .map((violation) => violation.code)
          .join(', ') || 'CSP 缺失'
      throw new BuildError('candidate-html-invalid', `候选 HTML 结构复核失败：${codes}`)
    }
    const lockfileInfo = validateLockfileInfo(
      await lockfileInfoFn({ rootDir, lockfilePath: join(rootDir, 'pnpm-lock.yaml') }),
    )
    const toolVersions = validateToolVersions(await toolVersionsFn({ rootDir, env }))
    const csp = {
      content: verification.analysis.csp.content,
      scriptHashes: [...verification.analysis.csp.scriptHashes],
      styleHashes: [...verification.analysis.csp.styleHashes],
    }
    const files = {}
    for (const name of Object.values(CANDIDATE_FILE_NAMES)) {
      files[name] = {
        bytes: candidateFiles[name].bytes,
        sha256: candidateFiles[name].sha256,
      }
    }
    const lockfile = { lockfileVersion: lockfileInfo.lockfileVersion }
    if (typeof lockfileInfo.packageManager === 'string' && lockfileInfo.packageManager !== '') {
      lockfile.packageManager = lockfileInfo.packageManager
    }
    const report = {
      schemaVersion: REPORT_SCHEMA_VERSION,
      result: 'PASS',
      candidateId: ctx.candidateId,
      sourceCommit: ctx.git.commit,
      sourceClean: ctx.git.clean,
      htmlSha256: files[CANDIDATE_FILE_NAMES.html].sha256,
      htmlBytes: files[CANDIDATE_FILE_NAMES.html].bytes,
      indexSha256: files[CANDIDATE_FILE_NAMES.index].sha256,
      noticesSha256: files[CANDIDATE_FILE_NAMES.notices].sha256,
      sha256sumsSha256: files[CANDIDATE_FILE_NAMES.sums].sha256,
      files,
      lockfileSha256: lockfileInfo.sha256,
      lockfile,
      toolVersions,
      csp,
      generatedAt: isoNow(nowFn),
      warnings: ctx.warnings.map((warning) => ({ ...warning })),
    }
    ctx.report = report
    ctx.candidateReportPath = relativeToRoot(candidateReportTarget)
    await writeJsonAtomic(candidateReportTarget, report)
    logger.log?.('[4/4] 生成候选报告并校验新候选…')

    ctx.stage = 'candidate-check'
    ctx.artifactCheckPath = relativeToRoot(candidateCheckTarget)
    const checkResult = await checkFn({
      rootDir,
      distDir: ctx.candidateDir,
      reportPath: candidateReportTarget,
      noticesPath: join(rootDir, CANDIDATE_FILE_NAMES.notices),
      provenancePath: join(rootDir, 'data', 'provenance.json'),
      lockfilePath: join(rootDir, 'pnpm-lock.yaml'),
      sourceDir: join(rootDir, 'src'),
      jsonPath: candidateCheckTarget,
      env,
    })
    if (!checkResult || checkResult.ok !== true) {
      const failureCodes = Array.isArray(checkResult?.failures)
        ? [...new Set(checkResult.failures.map((failure) => failure?.code ?? 'unknown'))]
        : []
      const detail = failureCodes.slice(0, 5).join(', ') || '未知失败项'
      throw new BuildError('candidate-check-failed', `候选产物检查失败：${detail}`)
    }
    ctx.checkSummary = {
      ok: true,
      checks: Array.isArray(checkResult.checks) ? checkResult.checks.length : null,
      warnings: Array.isArray(checkResult.warnings) ? checkResult.warnings.length : 0,
    }

    ctx.stage = 'switch-dist'
    if (await pathExists(distDir)) {
      throw new BuildError('dist-exists-at-switch', '切换 dist 前发现 dist 仍存在')
    }
    await rename(ctx.candidateDir, distDir)
    ctx.distSwitched = true

    ctx.stage = 'release-report'
    await writeJsonAtomic(reportPath, report)
    ctx.releaseReportWritten = true

    ctx.stage = 'done'
    if (ctx.git.clean === false) logger.warn?.(SOURCE_CLEAN_WARNING)
    const status = await writeStatus('PASS', {
      stage: 'done',
      message: '构建成功：dist 与 reports/release-candidate.json 已写入',
    })
    logger.log?.(
      `构建成功：HTML ${report.htmlBytes} 字节 sha256=${report.htmlSha256}；sourceClean=${report.sourceClean}`,
    )
    return {
      ok: true,
      result: 'PASS',
      runId,
      candidateId: ctx.candidateId,
      sourceCommit: ctx.git.commit,
      sourceClean: ctx.git.clean,
      distDir,
      reportPath,
      statusPath,
      report,
      csp,
      status,
      checkSummary: ctx.checkSummary,
      warnings: [...ctx.warnings],
    }
  } catch (error) {
    ctx.error = summarizeError(error, rootDir)
    await cleanupAfterFailure()
    let status
    let statusWriteError = null
    try {
      status = await writeStatus('FAILED', {
        message: `构建失败于 ${ctx.stage}：${ctx.error.message}`,
      })
    } catch (statusError) {
      statusWriteError = summarizeError(statusError, rootDir)
      ctx.cleanupWarnings.push({
        code: 'build-status-write',
        message: `无法写入 build-status.json：${statusWriteError.message}`,
      })
      try {
        status = await buildStatus('FAILED', {
          message: `构建失败于 ${ctx.stage}：${ctx.error.message}`,
        })
      } catch {
        status = null
      }
    }
    logger.error?.(`构建失败（阶段：${ctx.stage}）：[${ctx.error.code}] ${ctx.error.message}`)
    return {
      ok: false,
      result: 'FAILED',
      runId,
      candidateId: ctx.candidateId,
      failedStage: ctx.stage,
      error: ctx.error,
      status,
      statusWriteError,
      cleanupWarnings: ctx.cleanupWarnings,
      sourceCommit: ctx.git?.commit ?? null,
      sourceClean: ctx.git?.clean ?? null,
      distDir,
      reportPath,
      statusPath,
      candidateReportPath: ctx.candidateReportPath,
      artifactCheckPath: ctx.artifactCheckPath,
      failedDistPath: ctx.failedDistPath,
      failedReleaseReportPath: ctx.failedReleaseReportPath,
      quarantinedCandidatePath: ctx.quarantinedCandidatePath,
    }
  }
}

function parseCliArgs(argv) {
  if (argv.length === 0) return { help: false }
  if (argv.length === 1 && (argv[0] === '--help' || argv[0] === '-h')) return { help: true }
  return { error: `未知参数：${argv.join(' ')}` }
}

async function main(argv) {
  const parsed = parseCliArgs(argv)
  if (parsed.error) {
    console.error(`用法：node scripts/build-candidate.mjs\n${parsed.error}`)
    return 2
  }
  if (parsed.help) {
    console.log('用法：node scripts/build-candidate.mjs')
    return 0
  }
  try {
    const result = await runBuildCandidate()
    if (result.ok) {
      console.log(
        `完成：dist 恰 4 文件；chinese-diceware.html ${result.report.htmlBytes} 字节 sha256=${result.report.htmlSha256}`,
      )
      console.log(
        `报告：reports/release-candidate.json；sourceClean=${result.report.sourceClean}；状态：reports/build-status.json`,
      )
      if (result.report.sourceClean === false) {
        console.warn(`警告：${SOURCE_CLEAN_WARNING}`)
      }
      return 0
    }
    console.error(
      `构建失败（阶段 ${result.failedStage}）：[${result.error.code}] ${result.error.message}`,
    )
    console.error(
      `状态：reports/build-status.json；候选隔离/报告路径：${result.quarantinedCandidatePath ?? '无'} / ${result.candidateReportPath ?? '无'}`,
    )
    return 1
  } catch (error) {
    console.error(`构建失败：${sanitizeMessage(error, PROJECT_ROOT)}`)
    return 1
  }
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2))
}

export { parseCliArgs, sanitizeMessage, TOOL_VERSION_PACKAGES }
