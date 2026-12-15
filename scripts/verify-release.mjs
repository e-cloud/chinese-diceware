#!/usr/bin/env node
// 发布门禁：只接受干净提交上的候选产物。
// 依次执行 verify:fast（含构建）、校验候选绑定、执行 E2E，再确认构建与测试未改写候选。
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const REPORT_PATH = resolve(PROJECT_ROOT, 'reports', 'release-candidate.json')
const HTML_PATH = resolve(PROJECT_ROOT, 'dist', 'chinese-diceware.html')
const COMMIT_PATTERN = /^[0-9a-f]{40}$/
const SHA256_PATTERN = /^[0-9a-f]{64}$/
export const CANDIDATE_FILES = [
  'chinese-diceware.html',
  'index.html',
  'THIRD_PARTY_NOTICES.md',
  'SHA256SUMS.txt',
]

export function isCleanGitStatus(output) {
  return typeof output === 'string' && output.trim() === ''
}

export function validateReleaseReport(report, head) {
  if (!COMMIT_PATTERN.test(head)) {
    return [`当前 HEAD 不是 40 位小写提交：${JSON.stringify(head)}`]
  }
  if (report === null || typeof report !== 'object' || Array.isArray(report)) {
    return ['候选报告必须是普通 JSON 对象。']
  }

  const errors = []
  if (report.schemaVersion !== 1) errors.push('候选报告 schemaVersion 必须为 1。')
  if (report.result !== 'PASS') errors.push('候选报告 result 必须为 "PASS"。')
  if (report.sourceClean !== true) errors.push('候选报告 sourceClean 必须为 true。')
  if (report.sourceCommit !== head) {
    errors.push(`候选报告 sourceCommit=${String(report.sourceCommit)} 与当前 HEAD=${head} 不一致。`)
  }
  if (report.candidateId !== head.slice(0, 12)) {
    errors.push(`候选报告 candidateId=${String(report.candidateId)} 与 HEAD 前 12 位不一致。`)
  }
  if (!SHA256_PATTERN.test(report.htmlSha256 ?? '')) {
    errors.push('候选报告 htmlSha256 不是 64 位小写 SHA-256。')
  }
  if (report.indexSha256 !== report.htmlSha256) {
    errors.push('候选报告 indexSha256 必须与 htmlSha256 相同（两份入口字节一致）。')
  }
  if (!SHA256_PATTERN.test(report.noticesSha256 ?? '')) {
    errors.push('候选报告 noticesSha256 不是 64 位小写 SHA-256。')
  }
  if (!SHA256_PATTERN.test(report.sha256sumsSha256 ?? '')) {
    errors.push('候选报告 sha256sumsSha256 不是 64 位小写 SHA-256。')
  }

  const files = report.files
  if (files === null || typeof files !== 'object' || Array.isArray(files)) {
    errors.push('候选报告 files 必须是对象。')
    return errors
  }
  const actualNames = Object.keys(files).sort()
  const expectedNames = [...CANDIDATE_FILES].sort()
  if (
    actualNames.length !== expectedNames.length ||
    actualNames.some((name, index) => name !== expectedNames[index])
  ) {
    errors.push(`候选报告 files 必须恰好包含：${CANDIDATE_FILES.join('、')}。`)
  }
  const expectedHashes = {
    'chinese-diceware.html': report.htmlSha256,
    'index.html': report.indexSha256,
    'THIRD_PARTY_NOTICES.md': report.noticesSha256,
    'SHA256SUMS.txt': report.sha256sumsSha256,
  }
  for (const name of CANDIDATE_FILES) {
    const entry = files[name]
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push(`候选报告 files.${name} 必须是对象。`)
      continue
    }
    if (!Number.isInteger(entry.bytes) || entry.bytes <= 0) {
      errors.push(`候选报告 files.${name}.bytes 必须是正整数。`)
    }
    if (entry.sha256 !== expectedHashes[name]) {
      errors.push(`候选报告 files.${name}.sha256 与顶层摘要不一致。`)
    }
  }
  if (files['chinese-diceware.html']?.bytes !== report.htmlBytes) {
    errors.push('候选报告 files.chinese-diceware.html.bytes 与 htmlBytes 不一致。')
  }
  if (files['index.html']?.bytes !== report.htmlBytes) {
    errors.push('候选报告 files.index.html.bytes 必须与 htmlBytes 一致。')
  }
  return errors
}

function fail(message) {
  console.error(`[verify:release] ${message}`)
  process.exit(1)
}

function gitText(args) {
  const result = spawnSync('git', args, {
    cwd: PROJECT_ROOT,
    encoding: 'utf8',
    env: process.env,
  })
  if (result.error) fail(`无法执行 git ${args.join(' ')}：${result.error.message}`)
  if (result.status !== 0) {
    fail(`git ${args.join(' ')} 失败：${(result.stderr ?? '').trim() || `退出码 ${result.status}`}`)
  }
  return result.stdout
}

function assertClean(label) {
  const status = gitText(['status', '--porcelain', '--untracked-files=all'])
  if (!isCleanGitStatus(status)) {
    const lines = status.split(/\r?\n/).filter(Boolean).slice(0, 20)
    fail(
      `${label}工作区不干净，发布门禁只接受已提交的干净检出。\n` +
        `${lines.join('\n')}${lines.length === 20 ? '\n（仅显示前 20 行）' : ''}`,
    )
  }
}

function runPnpm(args) {
  const npmExecPath = process.env.npm_execpath
  const useNodeEntry = typeof npmExecPath === 'string' && /\.(?:c?js|mjs)$/i.test(npmExecPath)
  const isWindows = process.platform === 'win32'
  const result = useNodeEntry
    ? spawnSync(process.execPath, [npmExecPath, ...args], {
        cwd: PROJECT_ROOT,
        stdio: 'inherit',
        env: process.env,
      })
    : isWindows
      ? spawnSync(
          process.env.ComSpec ?? 'cmd.exe',
          ['/d', '/s', '/c', ['pnpm.cmd', ...args].join(' ')],
          {
            cwd: PROJECT_ROOT,
            stdio: 'inherit',
            env: process.env,
          },
        )
      : spawnSync('pnpm', args, {
          cwd: PROJECT_ROOT,
          stdio: 'inherit',
          env: process.env,
        })
  if (result.error) fail(`无法执行 pnpm ${args.join(' ')}：${result.error.message}`)
  if (result.status !== 0) {
    fail(`pnpm ${args.join(' ')} 失败（退出码 ${result.status ?? 'unknown'}）。`)
  }
}

function readCandidate() {
  let text
  try {
    text = readFileSync(REPORT_PATH, 'utf8')
  } catch {
    fail('找不到 reports/release-candidate.json；请先通过 verify:fast 生成候选。')
  }
  try {
    return { text, report: JSON.parse(text) }
  } catch {
    fail('reports/release-candidate.json 不是合法 JSON。')
  }
}

function assertCandidateMatchesDisk(report) {
  if (!SHA256_PATTERN.test(report.htmlSha256 ?? '')) return
  let html
  try {
    html = readFileSync(HTML_PATH)
  } catch {
    fail('dist/chinese-diceware.html 不存在。')
  }
  const actual = createHash('sha256').update(html).digest('hex')
  if (actual !== report.htmlSha256) {
    fail(`dist/chinese-diceware.html 实际 SHA-256=${actual} 与候选报告不一致。`)
  }
}

function main() {
  assertClean('执行 verify:release 前')
  const head = gitText(['rev-parse', 'HEAD']).trim()
  if (!COMMIT_PATTERN.test(head)) fail(`当前 HEAD 不是 40 位小写提交：${JSON.stringify(head)}`)
  console.log(`[verify:release] 发布门禁开始：HEAD=${head}，工作区干净。`)

  runPnpm(['verify:fast'])
  assertClean('verify:fast 后')
  const beforeE2e = readCandidate()
  const errors = validateReleaseReport(beforeE2e.report, head)
  if (errors.length > 0) fail(`候选报告校验失败：\n- ${errors.join('\n- ')}`)
  assertCandidateMatchesDisk(beforeE2e.report)
  console.log(
    `[verify:release] 候选绑定通过：sourceClean=true；HTML SHA-256=${beforeE2e.report.htmlSha256}；E2E 使用现有候选（不重建）。`,
  )

  runPnpm(['test:e2e'])
  assertClean('test:e2e 后')
  assertCandidateMatchesDisk(beforeE2e.report)
  const afterE2e = readCandidate()
  if (afterE2e.text !== beforeE2e.text) {
    fail('E2E 运行期间 reports/release-candidate.json 发生变化；候选必须保持不变。')
  }
  const afterErrors = validateReleaseReport(afterE2e.report, head)
  if (afterErrors.length > 0) fail(`E2E 后候选报告校验失败：\n- ${afterErrors.join('\n- ')}`)

  runPnpm(['check:artifact'])
  console.log(
    `[verify:release] 全部通过：HEAD=${head}；HTML SHA-256=${beforeE2e.report.htmlSha256}；HTML 字节=${beforeE2e.report.htmlBytes}。`,
  )
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
