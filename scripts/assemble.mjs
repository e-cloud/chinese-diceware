// 将 Vite singlefile 产物组装为可分发候选目录：
//   chinese-diceware.html（注入固定 CSP 的最终 HTML）
//   index.html（与主 HTML 字节相同的副本）
//   THIRD_PARTY_NOTICES.md（仓库根许可/署名文件原样复制）
//   SHA256SUMS.txt（sha256sum 格式清单，覆盖以上三个文件）
// 核心函数供 build-candidate 与测试调用；直接运行本文件才执行 CLI。
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { lstat, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { InlineCspError, assembleHtml, verifyArtifactHtml } from './lib/csp.mjs'

const PROJECT_ROOT = path.resolve(import.meta.dirname, '..')

export const CANDIDATE_FILE_NAMES = Object.freeze({
  html: 'chinese-diceware.html',
  index: 'index.html',
  notices: 'THIRD_PARTY_NOTICES.md',
  sums: 'SHA256SUMS.txt',
})

export const SHA256SUMS_ENTRIES = Object.freeze([
  CANDIDATE_FILE_NAMES.html,
  CANDIDATE_FILE_NAMES.index,
  CANDIDATE_FILE_NAMES.notices,
])

const SAFE_FILE_NAME = /^[A-Za-z0-9._-]+$/
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

function fail(code, message) {
  throw new InlineCspError(code, message)
}

/**
 * 计算字节/字符串的 SHA-256 小写十六进制。
 */
export function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex')
}

function compareNames(left, right) {
  const a = left.toLowerCase()
  const b = right.toLowerCase()
  if (a < b) return -1
  if (a > b) return 1
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

/**
 * 按稳定顺序生成 SHA256SUMS.txt 文本（`<64hex>  <name>`，LF，末尾换行）。
 */
export function formatSha256Sums(entries) {
  if (!Array.isArray(entries) || entries.length === 0) {
    fail('sums-invalid', 'SHA256SUMS 条目必须是非空数组')
  }
  const seen = new Set()
  const normalized = entries.map((entry) => {
    if (!entry || typeof entry.name !== 'string' || !SAFE_FILE_NAME.test(entry.name)) {
      fail('sums-invalid', 'SHA256SUMS 文件名不合法')
    }
    if (entry.name === CANDIDATE_FILE_NAMES.sums) {
      fail('sums-invalid', 'SHA256SUMS 不得列出自身')
    }
    if (seen.has(entry.name)) fail('sums-invalid', `SHA256SUMS 文件名重复：${entry.name}`)
    seen.add(entry.name)
    if (typeof entry.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(entry.sha256)) {
      fail('sums-invalid', `SHA256SUMS 哈希格式不合法：${entry.name}`)
    }
    return { name: entry.name, sha256: entry.sha256 }
  })
  normalized.sort((left, right) => compareNames(left.name, right.name))
  return `${normalized.map((entry) => `${entry.sha256}  ${entry.name}`).join('\n')}\n`
}

/**
 * 解析 SHA256SUMS 文本。返回违规集合而不抛异常，便于校验器汇总。
 * 严格只接受 `64 位小写十六进制 + 两个空格 + 文件名`，LF 换行，末尾必须有换行。
 */
export function parseSha256Sums(text) {
  const violations = []
  const add = (code, message) => violations.push({ code, message })
  const entries = []
  if (typeof text !== 'string') {
    add('sums-type', 'SHA256SUMS 内容必须是字符串')
    return { ok: false, violations, entries }
  }
  if (text.startsWith('\uFEFF')) add('sums-bom', 'SHA256SUMS 不得包含 BOM')
  if (text.includes('\r')) add('sums-line-ending', 'SHA256SUMS 必须使用 LF 换行')
  if (text !== '' && !text.endsWith('\n')) add('sums-trailing-newline', 'SHA256SUMS 末尾必须有换行')
  if (text === '') add('sums-empty', 'SHA256SUMS 不得为空')
  const lines = text.split('\n')
  if (lines[lines.length - 1] === '') lines.pop()
  const seen = new Set()
  lines.forEach((line, index) => {
    const match = /^([0-9a-f]{64}) {2}([A-Za-z0-9._-]+)$/.exec(line)
    if (!match) {
      add('sums-line', `SHA256SUMS 第 ${index + 1} 行格式不合法`)
      return
    }
    const [, sha256, name] = match
    if (name === CANDIDATE_FILE_NAMES.sums) {
      add('sums-self', 'SHA256SUMS 不得列出自身')
      return
    }
    if (seen.has(name)) {
      add('sums-duplicate', `SHA256SUMS 文件名重复：${name}`)
      return
    }
    seen.add(name)
    entries.push({ sha256, name })
  })
  return { ok: violations.length === 0, violations, entries }
}

/**
 * 以严格 UTF-8 解码字节并拒绝 BOM/非法序列。返回 { text }，失败抛错。
 */
export function decodeUtf8Strict(buffer, label = '文件') {
  if (!Buffer.isBuffer(buffer) && !(buffer instanceof Uint8Array)) {
    fail('decode-invalid', `${label} 输入必须是字节`)
  }
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer)
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    fail('bom', `${label} 不得以 UTF-8 BOM 开头`)
  }
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  try {
    return decoder.decode(bytes)
  } catch {
    fail('utf8-invalid', `${label} 不是合法的 UTF-8 文本`)
  }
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

function resolveAgainstRoot(rootDir, value, fallback) {
  if (value === undefined || value === null) return path.resolve(rootDir, fallback)
  return path.resolve(rootDir, value)
}

function assertSafeCandidateOutput(rootDir, outputDir) {
  const buildRoot = path.resolve(rootDir, '.build')
  const relative = path.relative(buildRoot, outputDir)
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    fail('output-outside-build', '候选输出目录必须位于项目根 .build/ 之下')
  }
}

/**
 * 从 git HEAD 取短提交作为默认候选 id；失败返回 'local'。
 * 仅在 CLI 默认路径使用，核心函数可显式注入 id。
 */
export function resolveCandidateId({ rootDir = PROJECT_ROOT } = {}) {
  try {
    const output = execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    if (/^[0-9a-f]{7,40}$/i.test(output)) return output.toLowerCase()
  } catch {
    // 无 git 或非仓库时回退到固定标签，不写入 HTML。
  }
  return 'local'
}

/**
 * 组装候选目录核心函数。
 * 组装/复核任一失败时清理自己创建的输出目录并抛错，不留下半成品。
 */
export async function assembleCandidate({
  rootDir = PROJECT_ROOT,
  inputPath,
  outputDir,
  noticesPath,
  id = 'local',
  logger = null,
} = {}) {
  const root = path.resolve(rootDir)
  if (typeof id !== 'string' || !SAFE_ID.test(id)) {
    fail('id-invalid', '候选 id 只允许字母数字与 ._-，且长度不超过 64')
  }
  const resolvedInput = resolveAgainstRoot(
    root,
    inputPath,
    path.join('.build', 'web', 'index.html'),
  )
  const resolvedOutput = resolveAgainstRoot(root, outputDir, path.join('.build', `candidate-${id}`))
  const resolvedNotices = resolveAgainstRoot(root, noticesPath, CANDIDATE_FILE_NAMES.notices)
  assertSafeCandidateOutput(root, resolvedOutput)

  if (await pathExists(resolvedOutput)) {
    fail('output-exists', `候选输出目录已存在：${path.relative(root, resolvedOutput)}`)
  }

  const inputBytes = await readFile(resolvedInput)
  const inputHtml = decodeUtf8Strict(inputBytes, 'Vite 单文件 HTML')
  const noticesBytes = await readFile(resolvedNotices)
  if (noticesBytes.length === 0) fail('notices-empty', 'THIRD_PARTY_NOTICES.md 不得为空')

  // 在创建输出目录前完成 CSP 组装与结构复核（失败不会留下输出目录）。
  const assembled = assembleHtml(inputHtml)
  const htmlBytes = Buffer.from(assembled.html, 'utf8')
  const htmlSha256 = sha256Hex(htmlBytes)
  const noticesSha256 = sha256Hex(noticesBytes)
  const entries = [
    { name: CANDIDATE_FILE_NAMES.html, sha256: htmlSha256 },
    { name: CANDIDATE_FILE_NAMES.index, sha256: htmlSha256 },
    { name: CANDIDATE_FILE_NAMES.notices, sha256: noticesSha256 },
  ]
  const sumsText = formatSha256Sums(entries)

  let created = false
  try {
    await mkdir(path.dirname(resolvedOutput), { recursive: true })
    await mkdir(resolvedOutput, { recursive: false })
    created = true
    await writeFile(path.join(resolvedOutput, CANDIDATE_FILE_NAMES.html), htmlBytes)
    await writeFile(path.join(resolvedOutput, CANDIDATE_FILE_NAMES.index), htmlBytes)
    await writeFile(path.join(resolvedOutput, CANDIDATE_FILE_NAMES.notices), noticesBytes)
    await writeFile(
      path.join(resolvedOutput, CANDIDATE_FILE_NAMES.sums),
      Buffer.from(sumsText, 'utf8'),
    )

    // 逐项回读复核：仅四个常规文件、字节复制一致、清单可重算。
    const names = (await readdir(resolvedOutput)).sort(compareNames)
    const expectedNames = [
      CANDIDATE_FILE_NAMES.html,
      CANDIDATE_FILE_NAMES.index,
      CANDIDATE_FILE_NAMES.notices,
      CANDIDATE_FILE_NAMES.sums,
    ].sort(compareNames)
    if (
      names.length !== expectedNames.length ||
      names.some((name, index) => name !== expectedNames[index])
    ) {
      fail('candidate-files', '候选目录必须恰好包含四个文件')
    }
    for (const name of expectedNames) {
      const stats = await lstat(path.join(resolvedOutput, name))
      if (!stats.isFile() || stats.isSymbolicLink()) {
        fail('candidate-file-type', `候选文件必须是常规文件：${name}`)
      }
    }
    const htmlReadBack = await readFile(path.join(resolvedOutput, CANDIDATE_FILE_NAMES.html))
    const indexReadBack = await readFile(path.join(resolvedOutput, CANDIDATE_FILE_NAMES.index))
    const noticesReadBack = await readFile(path.join(resolvedOutput, CANDIDATE_FILE_NAMES.notices))
    const sumsReadBack = await readFile(path.join(resolvedOutput, CANDIDATE_FILE_NAMES.sums))
    if (!htmlReadBack.equals(htmlBytes))
      fail('html-copy', 'chinese-diceware.html 回读字节与组装结果不一致')
    if (!indexReadBack.equals(htmlBytes)) fail('index-copy', 'index.html 必须是主 HTML 的字节副本')
    if (!noticesReadBack.equals(noticesBytes))
      fail('notices-copy', 'THIRD_PARTY_NOTICES.md 回读字节与仓库源不一致')
    if (!sumsReadBack.equals(Buffer.from(sumsText, 'utf8')))
      fail('sums-copy', 'SHA256SUMS.txt 回读字节不一致')

    const sumsParsed = parseSha256Sums(decodeUtf8Strict(sumsReadBack, 'SHA256SUMS.txt'))
    if (!sumsParsed.ok) {
      fail(
        'sums-invalid',
        `SHA256SUMS.txt 回读校验失败：${sumsParsed.violations[0]?.message ?? '未知原因'}`,
      )
    }
    const expectedEntries = new Map(entries.map((entry) => [entry.name, entry.sha256]))
    if (sumsParsed.entries.length !== expectedEntries.size) {
      fail('sums-invalid', 'SHA256SUMS.txt 条目数量与候选文件不一致')
    }
    for (const entry of sumsParsed.entries) {
      if (expectedEntries.get(entry.name) !== entry.sha256) {
        fail('sums-invalid', `SHA256SUMS.txt 中 ${entry.name} 的哈希与文件不一致`)
      }
    }
    const verified = verifyArtifactHtml(decodeUtf8Strict(htmlReadBack, 'chinese-diceware.html'))
    if (!verified.ok) {
      fail('artifact-invalid', '候选 HTML 复核失败')
    }
    const recomputed = {
      html: sha256Hex(htmlReadBack),
      index: sha256Hex(indexReadBack),
      notices: sha256Hex(noticesReadBack),
      sums: sha256Hex(sumsReadBack),
    }
    if (
      recomputed.html !== htmlSha256 ||
      recomputed.index !== htmlSha256 ||
      recomputed.notices !== noticesSha256
    ) {
      fail('candidate-hash', '候选文件哈希与组装结果不一致')
    }

    const files = {
      [CANDIDATE_FILE_NAMES.html]: { bytes: htmlBytes.length, sha256: htmlSha256 },
      [CANDIDATE_FILE_NAMES.index]: { bytes: indexReadBack.length, sha256: recomputed.index },
      [CANDIDATE_FILE_NAMES.notices]: { bytes: noticesReadBack.length, sha256: recomputed.notices },
      [CANDIDATE_FILE_NAMES.sums]: {
        bytes: sumsReadBack.length,
        sha256: recomputed.sums,
      },
    }
    logger?.info?.(
      `候选目录已生成：${path.relative(root, resolvedOutput)}（HTML ${htmlBytes.length} 字节）`,
    )
    return {
      id,
      rootDir: root,
      inputPath: resolvedInput,
      outputDir: resolvedOutput,
      noticesPath: resolvedNotices,
      htmlSha256,
      htmlBytes: htmlBytes.length,
      indexSha256: recomputed.index,
      noticesSha256,
      sha256sumsSha256: recomputed.sums,
      csp: assembled.csp,
      files,
      verification: assembled.verification,
    }
  } catch (error) {
    if (created) {
      try {
        await rm(resolvedOutput, { recursive: true, force: true })
      } catch (cleanupError) {
        const cleanupMessage =
          cleanupError instanceof Error ? cleanupError.message : String(cleanupError)
        throw new InlineCspError(
          'cleanup-failed',
          `候选组装失败且清理输出目录失败：${cleanupMessage}（原始错误：${error instanceof Error ? error.message : String(error)}）`,
        )
      }
    }
    throw error
  }
}

function parseCliArgs(argv) {
  const args = {
    rootDir: PROJECT_ROOT,
    inputPath: undefined,
    outputDir: undefined,
    noticesPath: undefined,
    id: undefined,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (token === '--help' || token === '-h') return { help: true }
    const next = argv[index + 1]
    if (next === undefined) fail('cli-arg', `参数 ${token} 缺少取值`)
    index += 1
    if (token === '--root') args.rootDir = path.resolve(next)
    else if (token === '--input') args.inputPath = next
    else if (token === '--output') args.outputDir = next
    else if (token === '--notices') args.noticesPath = next
    else if (token === '--id') args.id = next
    else fail('cli-arg', `未知参数：${token}`)
  }
  return args
}

function printHelp() {
  console.log(`用法：node scripts/assemble.mjs [--root <dir>] [--input <path>] [--output <path>] [--notices <path>] [--id <id>]
  --root     项目根目录（默认：本脚本所在仓库根）
  --input    Vite 单文件 HTML（默认：<root>/.build/web/index.html，相对 root）
  --output   候选输出目录（默认：<root>/.build/candidate-<id>，须位于 .build/ 下）
  --notices  THIRD_PARTY_NOTICES.md 路径（默认：<root>/THIRD_PARTY_NOTICES.md）
  --id       候选标识（默认：git HEAD 短提交，失败回退 local）`)
}

async function main(argv = process.argv.slice(2)) {
  const options = parseCliArgs(argv)
  if (options.help) {
    printHelp()
    return
  }
  const rootDir = path.resolve(options.rootDir)
  const id = options.id ?? resolveCandidateId({ rootDir })
  const result = await assembleCandidate({
    rootDir,
    inputPath: options.inputPath,
    outputDir: options.outputDir,
    noticesPath: options.noticesPath,
    id,
    logger: console,
  })
  console.log(`HTML SHA-256：${result.htmlSha256}`)
  console.log(`清单 SHA-256：${result.sha256sumsSha256}`)
  console.log(`候选文件：${Object.keys(result.files).join(', ')}`)
}

if (import.meta.main) {
  main().catch((error) => {
    const code = error instanceof InlineCspError ? error.code : 'assemble-failed'
    console.error(`[${code}] ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  })
}
