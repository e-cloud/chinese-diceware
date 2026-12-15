#!/usr/bin/env node
// 校验 CI artifact 中的 dist 与候选报告：绑定指定提交、要求干净构建、核对四个文件的哈希与字节数。
// 只读取文件；不构建、不修改产物。
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { CANDIDATE_FILES, validateReleaseReport } from './verify-release.mjs'

const COMMIT_PATTERN = /^[0-9a-f]{40}$/
const REPORT_RELATIVE_PATH = 'reports/release-candidate.json'

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

/**
 * 校验构建产物目录：
 * - artifactRoot 下应有 dist/ 与 reports/release-candidate.json；
 * - 报告通过 validateReleaseReport（含 sourceClean=true、提交绑定、文件哈希一致）；
 * - dist/ 恰好是四个白名单文件，且磁盘内容与报告严格一致。
 * 返回错误列表；空数组表示通过。
 */
export function verifyBuiltArtifact({ artifactRoot, expectedCommit }) {
  if (!COMMIT_PATTERN.test(expectedCommit ?? '')) {
    return [`预期提交不是 40 位小写 SHA-1：${JSON.stringify(expectedCommit)}`]
  }
  const root = resolve(artifactRoot)
  const reportPath = join(root, ...REPORT_RELATIVE_PATH.split('/'))

  let report
  let reportText
  try {
    reportText = readFileSync(reportPath, 'utf8')
  } catch {
    return [`找不到候选报告：${REPORT_RELATIVE_PATH}。`]
  }
  try {
    report = JSON.parse(reportText)
  } catch {
    return [`候选报告不是合法 JSON：${REPORT_RELATIVE_PATH}。`]
  }

  const errors = validateReleaseReport(report, expectedCommit)
  const distDir = join(root, 'dist')
  let actualNames
  try {
    actualNames = readdirSync(distDir).sort()
  } catch {
    errors.push('找不到构建产物目录 dist/。')
    return errors
  }

  const expectedNames = [...CANDIDATE_FILES].sort()
  if (
    actualNames.length !== expectedNames.length ||
    actualNames.some((name, index) => name !== expectedNames[index])
  ) {
    errors.push(
      `dist 必须恰好包含：${CANDIDATE_FILES.join('、')}；实际：${actualNames.join('、') || '（空）'}。`,
    )
  }

  for (const name of CANDIDATE_FILES) {
    if (!actualNames.includes(name)) continue
    const filePath = join(distDir, name)
    let bytes
    try {
      const info = lstatSync(filePath)
      if (!info.isFile()) {
        errors.push(`dist/${name} 必须是普通文件（不得为符号链接或目录）。`)
        continue
      }
      bytes = readFileSync(filePath)
    } catch {
      errors.push(`无法读取 dist/${name}。`)
      continue
    }

    const entry = report?.files?.[name]
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue
    if (entry.bytes !== bytes.length) {
      errors.push(
        `dist/${name} 实际字节数=${bytes.length} 与候选报告=${String(entry.bytes)} 不一致。`,
      )
    }
    const actualSha256 = sha256(bytes)
    if (entry.sha256 !== actualSha256) {
      errors.push(`dist/${name} 实际 SHA-256=${actualSha256} 与候选报告不一致。`)
    }
  }

  return errors
}

function parseArguments(argv) {
  const parsed = {}
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (token === '--help' || token === '-h') {
      parsed.help = true
      continue
    }
    if (token !== '--artifact-root' && token !== '--expected-commit') {
      throw new Error(`未知参数：${token}`)
    }
    const value = argv[index + 1]
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`参数 ${token} 缺少值。`)
    }
    parsed[token === '--artifact-root' ? 'artifactRoot' : 'expectedCommit'] = value
    index += 1
  }
  return parsed
}

function main() {
  let args
  try {
    args = parseArguments(process.argv.slice(2))
  } catch (error) {
    console.error(`[verify:built-artifact] ${error.message}`)
    process.exitCode = 1
    return
  }
  if (args.help) {
    console.log(
      '用法：node scripts/verify-built-artifact.mjs --artifact-root <目录> --expected-commit <40 位小写提交>',
    )
    return
  }
  if (args.artifactRoot === undefined || args.expectedCommit === undefined) {
    console.error(
      '[verify:built-artifact] 需要 --artifact-root 与 --expected-commit；可用 --help 查看用法。',
    )
    process.exitCode = 1
    return
  }

  const errors = verifyBuiltArtifact(args)
  if (errors.length > 0) {
    console.error(`[verify:built-artifact] 候选报告/产物校验失败：\n- ${errors.join('\n- ')}`)
    process.exitCode = 1
    return
  }

  let htmlSha256 = ''
  try {
    const report = JSON.parse(
      readFileSync(join(resolve(args.artifactRoot), ...REPORT_RELATIVE_PATH.split('/')), 'utf8'),
    )
    htmlSha256 = String(report.htmlSha256 ?? '')
  } catch {
    // verifyBuiltArtifact 已确认报告可读；此处仅用于输出摘要。
  }
  console.log(
    `[verify:built-artifact] 通过：提交=${args.expectedCommit}；HTML SHA-256=${htmlSha256}；dist 四文件与候选报告一致。`,
  )
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
