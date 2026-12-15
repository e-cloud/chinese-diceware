// E2E 前置校验：只读检查当前候选报告与 dist，不重建产物、不修改任何文件。
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { checkArtifact } from '../../scripts/check-artifact.mjs'

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const REPORT_PATH = resolve(PROJECT_ROOT, 'reports', 'release-candidate.json')
const DIST_DIR = resolve(PROJECT_ROOT, 'dist')

const REBUILD_HINT = '请先运行 pnpm build 生成与当前 HEAD 一致的候选产物（E2E 不会重建 dist）。'

function fail(message: string): never {
  throw new Error(`[E2E 前置校验失败] ${message} ${REBUILD_HINT}`)
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export default async function globalSetup(): Promise<void> {
  let reportText: string
  try {
    reportText = await readFile(REPORT_PATH, 'utf8')
  } catch {
    fail('找不到或无法读取 reports/release-candidate.json。')
  }

  let report: Record<string, unknown> | null
  try {
    report = asRecord(JSON.parse(reportText))
  } catch {
    fail('reports/release-candidate.json 不是合法 JSON。')
  }
  if (report === null) fail('reports/release-candidate.json 必须是 JSON 对象。')
  if (report.result !== 'PASS') {
    fail(`候选报告 result=${JSON.stringify(report.result)}，要求 "PASS"。`)
  }

  let head: string
  try {
    head = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: PROJECT_ROOT,
      encoding: 'utf8',
    }).trim()
  } catch {
    fail('无法通过 git rev-parse HEAD 获取当前提交。')
  }
  if (!/^[0-9a-f]{40}$/.test(head)) fail(`当前 HEAD 不是 40 位小写提交：${head}`)
  if (report.sourceCommit !== head) {
    fail(
      `候选报告 sourceCommit=${String(report.sourceCommit)} 与当前 HEAD=${head} 不一致，` +
        '候选产物与当前源码提交不对应。',
    )
  }

  let htmlBytes: Buffer
  let indexBytes: Buffer
  try {
    htmlBytes = await readFile(resolve(DIST_DIR, 'chinese-diceware.html'))
    indexBytes = await readFile(resolve(DIST_DIR, 'index.html'))
  } catch {
    fail('dist/ 中缺少 chinese-diceware.html 或 index.html。')
  }

  const actualHtmlSha256 = sha256Hex(htmlBytes)
  const actualIndexSha256 = sha256Hex(indexBytes)
  if (report.htmlSha256 !== actualHtmlSha256) {
    fail(
      `主 HTML 实际 SHA-256=${actualHtmlSha256} 与报告 htmlSha256=${String(report.htmlSha256)} 不一致。`,
    )
  }
  if (report.indexSha256 !== actualIndexSha256) {
    fail(
      `index.html 实际 SHA-256=${actualIndexSha256} 与报告 indexSha256=${String(report.indexSha256)} 不一致。`,
    )
  }

  const check = await checkArtifact({ rootDir: PROJECT_ROOT })
  if (!check.ok) {
    const details = check.failures
      .slice(0, 10)
      .map((item) => `[${item.code}] ${item.message}`)
      .join('；')
    const extra =
      check.failures.length > 10 ? `（另有 ${check.failures.length - 10} 项失败未展示）` : ''
    fail(`checkArtifact 未通过（result=${check.result}）：${details}${extra}`)
  }

  // sourceClean=false 允许用于开发期 E2E；仅提示，不拒绝。发布门禁由 verify:release/A15 另行要求。
  console.log(
    `[E2E 前置校验] 候选报告 PASS；HEAD=${head}；sourceClean=${String(report.sourceClean)}；` +
      `HTML SHA-256=${actualHtmlSha256}；checkArtifact 通过（检查项 ${check.checks.length}）。`,
  )
}
