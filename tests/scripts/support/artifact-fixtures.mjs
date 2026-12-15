/**
 * 产物构建/校验测试共用夹具。
 *
 * 临时根目录由测试通过 withWorkspaceTempDir 创建（位于工作区 .build/data-tmp/），
 * 夹具中的许可文本、provenance、lockfile、package.json 与 src 均从真实仓库复制，
 * 只有 HTML 与候选报告是可控的合成数据。
 */
import { copyFile, cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { CANDIDATE_FILE_NAMES, formatSha256Sums, sha256Hex } from '../../../scripts/assemble.mjs'
import {
  REPORT_SCHEMA_VERSION,
  collectLockfileInfo,
  collectToolVersions,
} from '../../../scripts/check-artifact.mjs'
import { assembleHtml } from '../../../scripts/lib/csp.mjs'
import { WORKSPACE_ROOT } from '../test-helpers.mjs'

export const FIXTURE_SOURCE_COMMIT = '0123456789abcdef0123456789abcdef01234567'
export const FIXTURE_GENERATED_AT = '2026-12-15T00:00:00.000Z'
export const DEFAULT_FIXTURE_SCRIPT = 'const value = "夹具中文"\nconsole.log(value)\n'
export const DEFAULT_FIXTURE_STYLE = ':root { color: #111; }\n'

export function escapeHtml(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** 生成一个结构合规、包含真实 notices 与 About 外链的基础 HTML（尚未注入 CSP）。 */
export function buildFixtureBaseHtml({
  noticesText,
  scriptText = DEFAULT_FIXTURE_SCRIPT,
  styleText = DEFAULT_FIXTURE_STYLE,
  extraBody = '',
} = {}) {
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E" />
    <title>Chinese Diceware 测试夹具</title>
    <style>${styleText}</style>
    <script type="module">${scriptText}</script>
  </head>
  <body>
    <div id="app"></div>
    <section aria-labelledby="about-heading">
      <h2 id="about-heading">第三方许可与署名声明</h2>
      <pre>${escapeHtml(noticesText)}</pre>
      <p><a href="https://github.com/cfbao/chinese-diceware" rel="noopener noreferrer">上游仓库</a></p>
    </section>${extraBody}
  </body>
</html>
`
}

/**
 * 把真实仓库的 notices、provenance、lockfile、package.json 与 src 复制到临时根目录。
 * 这些正是 check-artifact 的源码/许可/provenance/版本核对所读取的输入。
 */
export async function prepareSupportFiles(rootDir) {
  const noticesText = await readFile(join(WORKSPACE_ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8')
  await mkdir(join(rootDir, 'data'), { recursive: true })
  await copyFile(
    join(WORKSPACE_ROOT, 'THIRD_PARTY_NOTICES.md'),
    join(rootDir, 'THIRD_PARTY_NOTICES.md'),
  )
  await copyFile(
    join(WORKSPACE_ROOT, 'data', 'provenance.json'),
    join(rootDir, 'data', 'provenance.json'),
  )
  await copyFile(join(WORKSPACE_ROOT, 'pnpm-lock.yaml'), join(rootDir, 'pnpm-lock.yaml'))
  await copyFile(join(WORKSPACE_ROOT, 'package.json'), join(rootDir, 'package.json'))
  // 先确保目标 src 不存在，避免不同 Node 版本下 cp 目录合并语义差异。
  await cp(join(WORKSPACE_ROOT, 'src'), join(rootDir, 'src'), { recursive: true })
  return { noticesText }
}

/**
 * 在临时根目录生成一个完整、可通过 check-artifact 的候选：
 * dist 四个文件 + reports/release-candidate.json。
 */
export async function createCheckFixture(rootDir, options = {}) {
  const { noticesText } = await prepareSupportFiles(rootDir)
  const baseHtml = buildFixtureBaseHtml({
    noticesText,
    scriptText: options.scriptText,
    styleText: options.styleText,
    extraBody: options.extraBody,
  })
  const assembled = assembleHtml(baseHtml)
  const htmlBytes = Buffer.from(assembled.html, 'utf8')
  const noticesBytes = Buffer.from(noticesText, 'utf8')

  const distDir = join(rootDir, 'dist')
  await mkdir(distDir, { recursive: true })
  await writeFile(join(distDir, CANDIDATE_FILE_NAMES.html), htmlBytes)
  await writeFile(join(distDir, CANDIDATE_FILE_NAMES.index), htmlBytes)
  await writeFile(join(distDir, CANDIDATE_FILE_NAMES.notices), noticesBytes)

  const files = {
    [CANDIDATE_FILE_NAMES.html]: { bytes: htmlBytes.length, sha256: sha256Hex(htmlBytes) },
    [CANDIDATE_FILE_NAMES.index]: { bytes: htmlBytes.length, sha256: sha256Hex(htmlBytes) },
    [CANDIDATE_FILE_NAMES.notices]: { bytes: noticesBytes.length, sha256: sha256Hex(noticesBytes) },
  }
  const sumsText = formatSha256Sums([
    { name: CANDIDATE_FILE_NAMES.html, sha256: files[CANDIDATE_FILE_NAMES.html].sha256 },
    { name: CANDIDATE_FILE_NAMES.index, sha256: files[CANDIDATE_FILE_NAMES.index].sha256 },
    { name: CANDIDATE_FILE_NAMES.notices, sha256: files[CANDIDATE_FILE_NAMES.notices].sha256 },
  ])
  const sumsBytes = Buffer.from(sumsText, 'utf8')
  await writeFile(join(distDir, CANDIDATE_FILE_NAMES.sums), sumsBytes)
  files[CANDIDATE_FILE_NAMES.sums] = { bytes: sumsBytes.length, sha256: sha256Hex(sumsBytes) }

  const lockfileInfo = await collectLockfileInfo({
    rootDir,
    lockfilePath: join(rootDir, 'pnpm-lock.yaml'),
  })
  const toolVersions =
    options.toolVersions ?? (await collectToolVersions({ rootDir: WORKSPACE_ROOT }))
  const sourceClean = options.sourceClean ?? true
  const lockfile = { lockfileVersion: lockfileInfo.lockfileVersion }
  if (typeof lockfileInfo.packageManager === 'string' && lockfileInfo.packageManager !== '') {
    lockfile.packageManager = lockfileInfo.packageManager
  }
  const report = {
    schemaVersion: REPORT_SCHEMA_VERSION,
    result: 'PASS',
    sourceCommit: options.sourceCommit ?? FIXTURE_SOURCE_COMMIT,
    sourceClean,
    htmlSha256: files[CANDIDATE_FILE_NAMES.html].sha256,
    htmlBytes: files[CANDIDATE_FILE_NAMES.html].bytes,
    indexSha256: files[CANDIDATE_FILE_NAMES.index].sha256,
    noticesSha256: files[CANDIDATE_FILE_NAMES.notices].sha256,
    sha256sumsSha256: files[CANDIDATE_FILE_NAMES.sums].sha256,
    files,
    lockfileSha256: lockfileInfo.sha256,
    lockfile,
    toolVersions,
    csp: assembled.csp,
    generatedAt: options.generatedAt ?? FIXTURE_GENERATED_AT,
    warnings: sourceClean
      ? []
      : [
          {
            code: 'source-clean-false',
            message: 'sourceClean=false：夹具模拟未提交改动，仅供开发与 E2E 使用',
          },
        ],
  }
  const reportPath = join(rootDir, 'reports', 'release-candidate.json')
  await mkdir(join(rootDir, 'reports'), { recursive: true })
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')

  return {
    rootDir,
    distDir,
    reportPath,
    noticesText,
    html: assembled.html,
    csp: assembled.csp,
    files,
    report,
  }
}
