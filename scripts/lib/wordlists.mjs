/**
 * 词表供应链共享库（纯 Node ESM，仅依赖 Node 内置模块）。
 *
 * 职责：
 * - 严格解析与校验原始两列词表（BOM、UTF-8、LF、字段、数量、字符集、唯一性、前缀码、重复提示）；
 * - 计算可复现的统计信息；
 * - 确定性生成词表 JSON、provenance 与验证报告内容；
 * - 核对独立固定的期望清单 `data/expected-sha256.json`。
 *
 * 本文件仅供数据脚本与 Vitest 使用，不得被应用运行时代码导入。
 */
import { createHash } from 'node:crypto'

export const EXPECTED_MANIFEST_PATH = 'data/expected-sha256.json'
export const GENERATED_WORDLISTS_PATH = 'data/generated/wordlists.json'
export const PROVENANCE_PATH = 'data/provenance.json'
export const VERIFICATION_REPORT_PATH = 'reports/wordlist-verification.json'

/** 词表模式及固定格式规则；顺序即生成物与报告中的固定顺序。 */
export const WORDLIST_MODE_ORDER = Object.freeze(['pinyin', 'wubi'])

export const WORDLIST_RULES = Object.freeze({
  pinyin: Object.freeze({ entries: 8192, minCodeLength: 3, maxCodeLength: 6 }),
  wubi: Object.freeze({ entries: 8192, minCodeLength: 4, maxCodeLength: 4 }),
})

const MANIFEST_SCHEMA_VERSION = 1
const GENERATED_FORMAT_VERSION = 1
const CODE_PATTERN = /^[a-z]+$/
const SHA256_PATTERN = /^[0-9a-f]{64}$/
const COMMIT_PATTERN = /^[0-9a-f]{40}$/
const ISO_UTC_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/
const REPOSITORY_URL_PATTERN =
  /^https:\/\/github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)\/([A-Za-z0-9._-]+)$/
const CC_BY_4_LEGALCODE_URL = 'https://creativecommons.org/licenses/by/4.0/legalcode.txt'
const ALLOWED_HINT_CHAR_PATTERN = /^[\p{Script=Han}\uFF10-\uFF19\uFF21-\uFF3A\uFF41-\uFF5A]$/u
const HAN_CHAR_PATTERN = /^\p{Script=Han}$/u

const UPSTREAM_FILE_KINDS = new Set(['wordlist', 'upstream-readme', 'upstream-license'])
const ALLOWED_FILE_KINDS = new Set([...UPSTREAM_FILE_KINDS, 'license-text'])

/** 带结构化定位信息的词表/期望清单校验错误。 */
export class WordlistValidationError extends Error {
  constructor(message, details = {}) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause })
    this.name = 'WordlistValidationError'
    this.code = details.code ?? 'WORDLIST_INVALID'
    this.line = details.line ?? null
    this.field = details.field ?? null
    this.details = details
  }
}

function invalid(message, details) {
  throw new WordlistValidationError(message, details)
}

export function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function assertBytes(bytes, label) {
  if (!(bytes instanceof Uint8Array)) {
    invalid(`${label}: 需要 Uint8Array 字节`, { code: 'BYTES_INPUT_INVALID', field: 'bytes' })
  }
}

export function sha256Hex(bytes) {
  assertBytes(bytes, 'sha256 输入')
  return createHash('sha256').update(bytes).digest('hex')
}

export function serializeJson(value) {
  return `${JSON.stringify(value, null, 2)}\n`
}

export function roundAverageCodeLength(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    invalid('平均编码长度不是有限数字', { code: 'INVALID_STATISTIC', field: 'averageCodeLength' })
  }
  return Number(value.toFixed(4))
}

function getWordlistRule(mode, label) {
  if (!Object.hasOwn(WORDLIST_RULES, mode)) {
    invalid(`${label}: 未知词表模式 ${String(mode)}`, {
      code: 'UNKNOWN_MODE',
      field: 'mode',
    })
  }
  return WORDLIST_RULES[mode]
}

function describeCodePoint(character) {
  const codePoint = character.codePointAt(0) ?? 0
  return `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`
}

export function hasUtf8Bom(bytes) {
  assertBytes(bytes, 'BOM 检查输入')
  return bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
}

/**
 * 严格 UTF-8 解码：先检查原始字节前 3 字节 EF BB BF，再使用 fatal TextDecoder。
 * TextDecoder 默认会吞掉 BOM，所以绝不能只检查解码后的文本。
 */
export function decodeUtf8Strict(bytes, label = 'wordlist') {
  assertBytes(bytes, label)
  if (hasUtf8Bom(bytes)) {
    invalid(`${label}: 检测到 UTF-8 BOM（原始字节前 3 字节为 EF BB BF），拒绝处理`, {
      code: 'UTF8_BOM',
      field: 'bytes',
    })
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch (cause) {
    invalid(`${label}: 不是合法的 UTF-8 字节序列`, {
      code: 'UTF8_INVALID',
      field: 'bytes',
      cause,
    })
  }
}

function splitStrictLines(text, label) {
  if (text.length === 0) {
    invalid(`${label}: 文件为空`, {
      code: 'ENTRY_COUNT',
      field: 'lines',
      expected: 8192,
      actual: 0,
    })
  }

  const crIndex = text.indexOf('\r')
  if (crIndex !== -1) {
    const line = text.slice(0, crIndex).split('\n').length
    invalid(`${label}: 第 ${line} 行含 CR 字符；仅允许 LF 换行`, {
      code: 'CRLF',
      line,
      field: 'line-ending',
    })
  }

  if (!text.endsWith('\n')) {
    invalid(`${label}: 文件末尾必须恰好有一个 LF`, {
      code: 'FINAL_NEWLINE',
      line: text.split('\n').length,
      field: 'line-ending',
    })
  }

  if (text.endsWith('\n\n')) {
    invalid(`${label}: 文件末尾存在多余空行（仅允许恰好一个 LF 结尾）`, {
      code: 'EXTRA_TRAILING_NEWLINE',
      field: 'line-ending',
    })
  }

  const lines = text.slice(0, -1).split('\n')
  const emptyIndex = lines.findIndex((line) => line === '')
  if (emptyIndex !== -1) {
    invalid(`${label}: 第 ${emptyIndex + 1} 行为空行`, {
      code: 'EMPTY_LINE',
      line: emptyIndex + 1,
      field: 'line',
    })
  }
  return lines
}

function parseWordlistLine(line, lineNumber, rule, label) {
  const fields = line.split('\t')
  if (fields.length !== 2) {
    invalid(
      `${label}: 第 ${lineNumber} 行字段数必须为 2（编码<TAB>提示），实际为 ${fields.length}`,
      {
        code: 'FIELD_COUNT',
        line: lineNumber,
        field: 'line',
        expected: 2,
        actual: fields.length,
      },
    )
  }

  const [code, hint] = fields
  if (!CODE_PATTERN.test(code)) {
    invalid(`${label}: 第 ${lineNumber} 行编码列仅允许小写 ASCII 字母，且不能为空或含空白`, {
      code: 'CODE_FORMAT',
      line: lineNumber,
      field: 'code',
    })
  }

  if (code.length < rule.minCodeLength || code.length > rule.maxCodeLength) {
    const expectation =
      rule.minCodeLength === rule.maxCodeLength
        ? `恰为 ${rule.minCodeLength}`
        : `${rule.minCodeLength}–${rule.maxCodeLength}`
    invalid(`${label}: 第 ${lineNumber} 行编码长度必须${expectation}，实际为 ${code.length}`, {
      code: 'CODE_LENGTH',
      line: lineNumber,
      field: 'code',
      expected: { min: rule.minCodeLength, max: rule.maxCodeLength },
      actual: code.length,
    })
  }

  if (hint.length === 0) {
    invalid(`${label}: 第 ${lineNumber} 行提示列为空`, {
      code: 'HINT_EMPTY',
      line: lineNumber,
      field: 'hint',
    })
  }

  for (const character of hint) {
    if (!ALLOWED_HINT_CHAR_PATTERN.test(character)) {
      invalid(
        `${label}: 第 ${lineNumber} 行提示列包含非法字符（${describeCodePoint(character)}）；仅允许汉字与全角字母/数字`,
        {
          code: 'HINT_CHAR',
          line: lineNumber,
          field: 'hint',
          characterCodePoint: describeCodePoint(character),
        },
      )
    }
  }

  return [code, hint]
}

function collectDuplicateCodeGroups(entries) {
  const byCode = new Map()
  entries.forEach(([code], index) => {
    const lines = byCode.get(code)
    if (lines) {
      lines.push(index + 1)
    } else {
      byCode.set(code, [index + 1])
    }
  })
  const groups = []
  for (const [code, lines] of byCode) {
    if (lines.length > 1) groups.push({ code, lines })
  }
  return groups
}

function findPrefixConflicts(entries) {
  // 只对编码排序副本检查；原始 entries 顺序绝不改变。
  const sortedCodes = entries.map(([code]) => code).sort()
  const conflicts = []
  for (let index = 1; index < sortedCodes.length; index += 1) {
    const previous = sortedCodes[index - 1]
    const next = sortedCodes[index]
    if (next.startsWith(previous)) conflicts.push({ previous, next })
  }
  return conflicts
}

function collectDuplicateHintGroups(entries) {
  const byHint = new Map()
  entries.forEach(([code, hint], index) => {
    const refs = byHint.get(hint)
    const ref = { code, line: index + 1 }
    if (refs) {
      refs.push(ref)
    } else {
      byHint.set(hint, [ref])
    }
  })
  const groups = []
  for (const [hint, refs] of byHint) {
    const distinctCodes = new Set(refs.map((ref) => ref.code))
    if (distinctCodes.size > 1) groups.push({ hint, refs })
  }
  return groups
}

function assertEntryIntegrity(entries, label) {
  const duplicateCodes = collectDuplicateCodeGroups(entries)
  if (duplicateCodes.length > 0) {
    const shown = duplicateCodes.slice(0, 5)
    const sample = shown.map((group) => `${group.code}（行 ${group.lines.join('、')}）`).join('；')
    invalid(
      `${label}: 存在 ${duplicateCodes.length} 组重复编码（仅显示前 ${shown.length} 组：${sample}）`,
      {
        code: 'DUPLICATE_CODE',
        field: 'code',
        count: duplicateCodes.length,
        items: shown,
      },
    )
  }

  const prefixConflicts = findPrefixConflicts(entries)
  if (prefixConflicts.length > 0) {
    const shown = prefixConflicts.slice(0, 5)
    const sample = shown.map((item) => `${item.previous} < ${item.next}`).join('；')
    invalid(
      `${label}: 存在 ${prefixConflicts.length} 对前缀冲突编码（仅显示前 ${shown.length} 对：${sample}）`,
      {
        code: 'PREFIX_CONFLICT',
        field: 'code',
        count: prefixConflicts.length,
        items: shown,
      },
    )
  }

  const duplicateHints = collectDuplicateHintGroups(entries)
  if (duplicateHints.length > 0) {
    const shown = duplicateHints.slice(0, 5).map((group) => ({
      hint: group.hint,
      refs: group.refs.slice(0, 3),
    }))
    const sample = shown
      .map(
        (group) =>
          `${group.hint}（${group.refs.map((ref) => `${ref.code}@行${ref.line}`).join('、')}）`,
      )
      .join('；')
    invalid(
      `${label}: 存在 ${duplicateHints.length} 组重复提示（仅显示前 ${shown.length} 组：${sample}）`,
      {
        code: 'DUPLICATE_HINT',
        field: 'hint',
        count: duplicateHints.length,
        items: shown,
      },
    )
  }
}

function findNonHanHints(entries) {
  const result = []
  entries.forEach(([code, hint], index) => {
    const nonHanCharacters = []
    for (const character of hint) {
      if (!HAN_CHAR_PATTERN.test(character)) {
        nonHanCharacters.push({
          character,
          codePoint: describeCodePoint(character),
        })
      }
    }
    if (nonHanCharacters.length > 0) {
      result.push({
        line: index + 1,
        code,
        hint,
        nonHanCharacters,
      })
    }
  })
  return result
}

/**
 * 统计已解析的条目；不修改、不重排 entries。
 * 对重复编码、前缀冲突与重复提示分别给出数量，供报告与测试使用。
 */
export function analyzeWordlistEntries(entries) {
  if (!Array.isArray(entries)) {
    invalid('统计输入必须是 [code, hint] 数组', { code: 'ENTRIES_INPUT_INVALID', field: 'entries' })
  }
  entries.forEach((entry, index) => {
    if (
      !Array.isArray(entry) ||
      entry.length !== 2 ||
      typeof entry[0] !== 'string' ||
      typeof entry[1] !== 'string'
    ) {
      invalid(`统计输入第 ${index + 1} 项必须为 [code, hint] 两个字符串`, {
        code: 'ENTRIES_INPUT_INVALID',
        line: index + 1,
        field: 'entries',
      })
    }
  })

  const count = entries.length
  const codeLengthCounts = new Map()
  let totalCodeLength = 0
  let minCodeLength = null
  let maxCodeLength = null
  for (const [code] of entries) {
    const length = code.length
    codeLengthCounts.set(length, (codeLengthCounts.get(length) ?? 0) + 1)
    totalCodeLength += length
    if (minCodeLength === null || length < minCodeLength) minCodeLength = length
    if (maxCodeLength === null || length > maxCodeLength) maxCodeLength = length
  }
  const codeLengthDistribution = {}
  for (const length of [...codeLengthCounts.keys()].sort((a, b) => a - b)) {
    codeLengthDistribution[String(length)] = codeLengthCounts.get(length)
  }

  const uniqueCodes = new Set(entries.map(([code]) => code))
  const duplicateCodeGroups = collectDuplicateCodeGroups(entries)
  const prefixConflicts = findPrefixConflicts(entries)
  const duplicateHintGroups = collectDuplicateHintGroups(entries)

  return {
    count,
    uniqueCodeCount: uniqueCodes.size,
    minCodeLength,
    maxCodeLength,
    codeLengthDistribution,
    averageCodeLength: count === 0 ? 0 : totalCodeLength / count,
    duplicateCodeGroupCount: duplicateCodeGroups.length,
    prefixConflictCount: prefixConflicts.length,
    duplicateHintCount: duplicateHintGroups.length,
    nonHanHints: findNonHanHints(entries),
  }
}

/**
 * 严格解析内存文本（字节层 BOM/UTF-8 检查由 validateWordlistBytes 负责）。
 * 返回原始顺序的 entries 与统计；任何规则失败立即抛出。
 */
export function parseWordlistText(text, mode, label = `${mode} 词表`) {
  const rule = getWordlistRule(mode, label)
  if (typeof text !== 'string') {
    invalid(`${label}: 词表文本必须是字符串`, { code: 'TEXT_INPUT_INVALID', field: 'text' })
  }

  const lines = splitStrictLines(text, label)
  if (lines.length !== rule.entries) {
    invalid(`${label}: 条目数必须为 ${rule.entries}，实际为 ${lines.length}`, {
      code: 'ENTRY_COUNT',
      field: 'lines',
      expected: rule.entries,
      actual: lines.length,
    })
  }

  const entries = lines.map((line, index) => parseWordlistLine(line, index + 1, rule, label))
  assertEntryIntegrity(entries, label)
  return { entries, analysis: analyzeWordlistEntries(entries) }
}

/**
 * 对原始字节做完整词表校验：BOM 原始字节检查 → 严格 UTF-8 → 行结构/数量/字段/字符集 →
 * 编码唯一 → 前缀码 → 提示唯一。失败关闭，不自动修复。
 */
export function validateWordlistBytes(bytes, mode, label = `${mode} 词表`) {
  getWordlistRule(mode, label)
  assertBytes(bytes, label)
  const text = decodeUtf8Strict(bytes, label)
  return parseWordlistText(text, mode, label)
}

/** 核对字节长度与 SHA-256 是否与期望文件条目一致。 */
export function assertExpectedFileBytes(bytes, expectedFile, label = expectedFile?.path ?? 'file') {
  assertBytes(bytes, label)
  if (
    !isPlainObject(expectedFile) ||
    !Number.isSafeInteger(expectedFile.bytes) ||
    typeof expectedFile.sha256 !== 'string'
  ) {
    invalid(`${label}: 期望文件条目缺少 bytes/sha256`, {
      code: 'EXPECTED_FILE_INVALID',
      field: 'files',
    })
  }
  const actualSha256 = sha256Hex(bytes)
  const byteCountMatches = bytes.length === expectedFile.bytes
  const shaMatches = actualSha256 === expectedFile.sha256
  if (!byteCountMatches || !shaMatches) {
    const problems = []
    if (!byteCountMatches) {
      problems.push(`字节数期望 ${expectedFile.bytes}，实际 ${bytes.length}`)
    }
    if (!shaMatches) {
      problems.push(`SHA-256 期望 ${expectedFile.sha256}，实际 ${actualSha256}`)
    }
    invalid(`${label}: 与期望清单不一致（${problems.join('；')}）`, {
      code: byteCountMatches ? 'SHA256_MISMATCH' : 'BYTES_MISMATCH',
      field: 'file',
      expectedBytes: expectedFile.bytes,
      actualBytes: bytes.length,
      expectedSha256: expectedFile.sha256,
      actualSha256,
    })
  }
  return actualSha256
}

function assertSafeRelativePath(relativePath, field) {
  if (
    typeof relativePath !== 'string' ||
    relativePath.length === 0 ||
    relativePath.includes('\\') ||
    relativePath.includes('\0') ||
    relativePath.startsWith('/') ||
    /^[A-Za-z]:/.test(relativePath)
  ) {
    invalid(`期望清单无效：${field} 必须是工作区内的相对 POSIX 路径`, {
      code: 'MANIFEST_INVALID',
      field,
    })
  }
  const segments = relativePath.split('/')
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    invalid(`期望清单无效：${field} 含非法路径段`, {
      code: 'MANIFEST_INVALID',
      field,
    })
  }
  return relativePath
}

function validateManifestKnownEntries(knownEntries) {
  if (!Array.isArray(knownEntries)) {
    invalid('期望清单无效：knownEntries 必须是数组', {
      code: 'MANIFEST_INVALID',
      field: 'knownEntries',
    })
  }
  const seen = new Set()
  knownEntries.forEach((entry, index) => {
    const field = `knownEntries[${index}]`
    if (!isPlainObject(entry)) {
      invalid(`期望清单无效：${field} 必须是对象`, { code: 'MANIFEST_INVALID', field })
    }
    const rule = getWordlistRule(entry.mode, `期望清单 ${field}`)
    if (!Number.isInteger(entry.line) || entry.line < 1 || entry.line > rule.entries) {
      invalid(`期望清单无效：${field}.line 必须是 1–${rule.entries} 的整数`, {
        code: 'MANIFEST_INVALID',
        field: `${field}.line`,
      })
    }
    if (
      typeof entry.code !== 'string' ||
      !CODE_PATTERN.test(entry.code) ||
      entry.code.length < rule.minCodeLength ||
      entry.code.length > rule.maxCodeLength
    ) {
      invalid(`期望清单无效：${field}.code 不符合 ${entry.mode} 编码规则`, {
        code: 'MANIFEST_INVALID',
        field: `${field}.code`,
      })
    }
    if (typeof entry.hint !== 'string' || entry.hint.length === 0) {
      invalid(`期望清单无效：${field}.hint 必须是非空字符串`, {
        code: 'MANIFEST_INVALID',
        field: `${field}.hint`,
      })
    }
    for (const character of entry.hint) {
      if (!ALLOWED_HINT_CHAR_PATTERN.test(character)) {
        invalid(`期望清单无效：${field}.hint 含非法字符（${describeCodePoint(character)}）`, {
          code: 'MANIFEST_INVALID',
          field: `${field}.hint`,
        })
      }
    }
    if (typeof entry.note !== 'string' || entry.note.trim().length === 0) {
      invalid(`期望清单无效：${field}.note 必须是非空说明`, {
        code: 'MANIFEST_INVALID',
        field: `${field}.note`,
      })
    }
    const key = `${entry.mode}:${entry.line}`
    if (seen.has(key)) {
      invalid(`期望清单无效：${field} 与已有 knownEntries 行号重复`, {
        code: 'MANIFEST_INVALID',
        field,
      })
    }
    seen.add(key)
  })
}

function validateManifestExpectations(mode, expectations, field) {
  const rule = getWordlistRule(mode, '期望清单')
  if (!isPlainObject(expectations)) {
    invalid(`期望清单无效：${field} 必须是对象`, { code: 'MANIFEST_INVALID', field })
  }
  if (expectations.entries !== rule.entries) {
    invalid(`期望清单无效：${field}.entries 必须为 ${rule.entries}`, {
      code: 'MANIFEST_INVALID',
      field: `${field}.entries`,
    })
  }
  if (
    expectations.minCodeLength !== rule.minCodeLength ||
    expectations.maxCodeLength !== rule.maxCodeLength
  ) {
    invalid(
      `期望清单无效：${field} 的最小/最大编码长度必须为 ${rule.minCodeLength}/${rule.maxCodeLength}`,
      {
        code: 'MANIFEST_INVALID',
        field,
      },
    )
  }
  if (!isPlainObject(expectations.codeLengthDistribution)) {
    invalid(`期望清单无效：${field}.codeLengthDistribution 必须是对象`, {
      code: 'MANIFEST_INVALID',
      field: `${field}.codeLengthDistribution`,
    })
  }
  let total = 0
  let weightedLength = 0
  let minObserved = null
  let maxObserved = null
  for (const [key, count] of Object.entries(expectations.codeLengthDistribution)) {
    if (!/^\d+$/.test(key)) {
      invalid(`期望清单无效：${field}.codeLengthDistribution 的键必须为十进制整数`, {
        code: 'MANIFEST_INVALID',
        field: `${field}.codeLengthDistribution`,
      })
    }
    const length = Number(key)
    if (length < rule.minCodeLength || length > rule.maxCodeLength) {
      invalid(`期望清单无效：${field} 的编码长度 ${length} 越界`, {
        code: 'MANIFEST_INVALID',
        field: `${field}.codeLengthDistribution`,
      })
    }
    if (!Number.isSafeInteger(count) || count <= 0) {
      invalid(`期望清单无效：${field} 的编码长度分布数量必须为正整数`, {
        code: 'MANIFEST_INVALID',
        field: `${field}.codeLengthDistribution`,
      })
    }
    total += count
    weightedLength += length * count
    minObserved = minObserved === null ? length : Math.min(minObserved, length)
    maxObserved = maxObserved === null ? length : Math.max(maxObserved, length)
  }
  if (total !== expectations.entries) {
    invalid(
      `期望清单无效：${field}.codeLengthDistribution 合计 ${total} 与 entries ${expectations.entries} 不一致`,
      {
        code: 'MANIFEST_INVALID',
        field: `${field}.codeLengthDistribution`,
      },
    )
  }
  if (minObserved !== expectations.minCodeLength || maxObserved !== expectations.maxCodeLength) {
    invalid(`期望清单无效：${field} 的长度分布与 min/max 编码长度不一致`, {
      code: 'MANIFEST_INVALID',
      field,
    })
  }
  if (
    typeof expectations.averageCodeLength !== 'number' ||
    !Number.isFinite(expectations.averageCodeLength)
  ) {
    invalid(`期望清单无效：${field}.averageCodeLength 必须是有限数字`, {
      code: 'MANIFEST_INVALID',
      field: `${field}.averageCodeLength`,
    })
  }
  const computedAverage = roundAverageCodeLength(weightedLength / expectations.entries)
  if (computedAverage !== expectations.averageCodeLength) {
    invalid(
      `期望清单无效：${field}.averageCodeLength ${expectations.averageCodeLength} 与分布计算值 ${computedAverage} 不一致`,
      {
        code: 'MANIFEST_INVALID',
        field: `${field}.averageCodeLength`,
      },
    )
  }
}

/**
 * 校验 `data/expected-sha256.json` 的结构、来源 URL 与期望统计的内部一致性。
 * 只做结构与规则校验，不访问文件系统、不联网、更不自动改写期望值。
 */
export function validateExpectedManifest(manifest) {
  if (!isPlainObject(manifest)) {
    invalid('期望清单无效：顶层必须是 JSON 对象', { code: 'MANIFEST_INVALID', field: '$' })
  }
  if (manifest.schemaVersion !== MANIFEST_SCHEMA_VERSION) {
    invalid(`期望清单无效：schemaVersion 必须为 ${MANIFEST_SCHEMA_VERSION}`, {
      code: 'MANIFEST_INVALID',
      field: 'schemaVersion',
    })
  }

  const repository = manifest.repository
  if (!isPlainObject(repository)) {
    invalid('期望清单无效：repository 必须是对象', {
      code: 'MANIFEST_INVALID',
      field: 'repository',
    })
  }
  const repositoryMatch =
    typeof repository.url === 'string' ? REPOSITORY_URL_PATTERN.exec(repository.url) : null
  if (!repositoryMatch) {
    invalid('期望清单无效：repository.url 必须为 https://github.com/<owner>/<repo>', {
      code: 'MANIFEST_INVALID',
      field: 'repository.url',
    })
  }
  const [, owner, repositoryName] = repositoryMatch
  if (typeof repository.commit !== 'string' || !COMMIT_PATTERN.test(repository.commit)) {
    invalid('期望清单无效：repository.commit 必须是 40 位小写十六进制 commit', {
      code: 'MANIFEST_INVALID',
      field: 'repository.commit',
    })
  }
  if (
    typeof repository.commitDate !== 'string' ||
    !ISO_UTC_TIMESTAMP_PATTERN.test(repository.commitDate) ||
    Number.isNaN(Date.parse(repository.commitDate))
  ) {
    invalid('期望清单无效：repository.commitDate 必须是 UTC ISO 8601 时间（以 Z 结尾）', {
      code: 'MANIFEST_INVALID',
      field: 'repository.commitDate',
    })
  }

  if (!isPlainObject(manifest.licenses)) {
    invalid('期望清单无效：licenses 必须是对象', {
      code: 'MANIFEST_INVALID',
      field: 'licenses',
    })
  }
  for (const licenseKey of ['wordlists', 'upstreamCode']) {
    const license = manifest.licenses[licenseKey]
    if (!isPlainObject(license)) {
      invalid(`期望清单无效：licenses.${licenseKey} 必须是对象`, {
        code: 'MANIFEST_INVALID',
        field: `licenses.${licenseKey}`,
      })
    }
    for (const licenseField of ['identifier', 'name', 'url']) {
      if (typeof license[licenseField] !== 'string' || license[licenseField].trim().length === 0) {
        invalid(`期望清单无效：licenses.${licenseKey}.${licenseField} 必须是非空字符串`, {
          code: 'MANIFEST_INVALID',
          field: `licenses.${licenseKey}.${licenseField}`,
        })
      }
    }
    if (!/^https:\/\//.test(license.url)) {
      invalid(`期望清单无效：licenses.${licenseKey}.url 必须使用 HTTPS`, {
        code: 'MANIFEST_INVALID',
        field: `licenses.${licenseKey}.url`,
      })
    }
  }
  if (manifest.licenses.wordlists.identifier !== 'CC-BY-4.0') {
    invalid('期望清单无效：license.wordlists.identifier 必须为 CC-BY-4.0', {
      code: 'MANIFEST_INVALID',
      field: 'licenses.wordlists.identifier',
    })
  }
  if (!manifest.licenses.wordlists.url.startsWith('https://creativecommons.org/licenses/by/4.0')) {
    invalid('期望清单无效：licenses.wordlists.url 必须指向 Creative Commons 官方 CC BY 4.0', {
      code: 'MANIFEST_INVALID',
      field: 'licenses.wordlists.url',
    })
  }

  validateManifestKnownEntries(manifest.knownEntries)

  if (!Array.isArray(manifest.files) || manifest.files.length === 0) {
    invalid('期望清单无效：files 必须是非空数组', {
      code: 'MANIFEST_INVALID',
      field: 'files',
    })
  }

  const ids = new Set()
  const paths = new Set()
  const seenModes = new Set()
  manifest.files.forEach((file, index) => {
    const field = `files[${index}]`
    if (!isPlainObject(file)) {
      invalid(`期望清单无效：${field} 必须是对象`, { code: 'MANIFEST_INVALID', field })
    }
    if (
      typeof file.id !== 'string' ||
      !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(file.id) ||
      ids.has(file.id)
    ) {
      invalid(`期望清单无效：${field}.id 非法或重复`, {
        code: 'MANIFEST_INVALID',
        field: `${field}.id`,
      })
    }
    ids.add(file.id)
    if (!ALLOWED_FILE_KINDS.has(file.kind)) {
      invalid(`期望清单无效：${field}.kind 不受支持`, {
        code: 'MANIFEST_INVALID',
        field: `${field}.kind`,
      })
    }
    assertSafeRelativePath(file.path, `${field}.path`)
    if (paths.has(file.path)) {
      invalid(`期望清单无效：${field}.path 与已有文件重复`, {
        code: 'MANIFEST_INVALID',
        field: `${field}.path`,
      })
    }
    paths.add(file.path)
    if (!Number.isSafeInteger(file.bytes) || file.bytes <= 0) {
      invalid(`期望清单无效：${field}.bytes 必须是正整数`, {
        code: 'MANIFEST_INVALID',
        field: `${field}.bytes`,
      })
    }
    if (typeof file.sha256 !== 'string' || !SHA256_PATTERN.test(file.sha256)) {
      invalid(`期望清单无效：${field}.sha256 必须是 64 位小写十六进制`, {
        code: 'MANIFEST_INVALID',
        field: `${field}.sha256`,
      })
    }
    if (typeof file.sourceUrl !== 'string') {
      invalid(`期望清单无效：${field}.sourceUrl 必须是字符串`, {
        code: 'MANIFEST_INVALID',
        field: `${field}.sourceUrl`,
      })
    }
    let parsedUrl
    try {
      parsedUrl = new URL(file.sourceUrl)
    } catch {
      parsedUrl = null
    }
    if (!parsedUrl || parsedUrl.protocol !== 'https:') {
      invalid(`期望清单无效：${field}.sourceUrl 必须是 HTTPS URL`, {
        code: 'MANIFEST_INVALID',
        field: `${field}.sourceUrl`,
      })
    }
    if (file.license !== undefined && (typeof file.license !== 'string' || !file.license.trim())) {
      invalid(`期望清单无效：${field}.license 必须是非空字符串`, {
        code: 'MANIFEST_INVALID',
        field: `${field}.license`,
      })
    }

    if (UPSTREAM_FILE_KINDS.has(file.kind)) {
      if (file.sourceCommit !== repository.commit) {
        invalid(`期望清单无效：${field}.sourceCommit 必须等于 repository.commit`, {
          code: 'MANIFEST_INVALID',
          field: `${field}.sourceCommit`,
        })
      }
      const rawPrefix = `https://raw.githubusercontent.com/${owner}/${repositoryName}/${repository.commit}/`
      if (!file.sourceUrl.startsWith(rawPrefix)) {
        invalid(
          `期望清单无效：${field}.sourceUrl 必须为 raw.githubusercontent.com 上固定 commit 的显式 URL，禁止分支名回退`,
          {
            code: 'MANIFEST_INVALID',
            field: `${field}.sourceUrl`,
          },
        )
      }
      const relativeSource = file.sourceUrl.slice(rawPrefix.length)
      if (
        relativeSource.length === 0 ||
        !/^[A-Za-z0-9._/-]+$/.test(relativeSource) ||
        relativeSource
          .split('/')
          .some((segment) => segment === '' || segment === '.' || segment === '..')
      ) {
        invalid(`期望清单无效：${field}.sourceUrl 路径非法`, {
          code: 'MANIFEST_INVALID',
          field: `${field}.sourceUrl`,
        })
      }
    } else {
      if (Object.hasOwn(file, 'sourceCommit')) {
        invalid(`期望清单无效：${field}.sourceCommit 不适用于许可文本`, {
          code: 'MANIFEST_INVALID',
          field: `${field}.sourceCommit`,
        })
      }
      if (file.sourceUrl !== CC_BY_4_LEGALCODE_URL) {
        invalid(
          `期望清单无效：${field}.sourceUrl 必须为 Creative Commons 官方 CC BY 4.0 法律文本`,
          {
            code: 'MANIFEST_INVALID',
            field: `${field}.sourceUrl`,
          },
        )
      }
    }

    if (file.kind === 'wordlist') {
      const rule = getWordlistRule(file.mode, `期望清单 ${field}`)
      if (seenModes.has(file.mode)) {
        invalid(`期望清单无效：${field}.mode ${file.mode} 出现多次`, {
          code: 'MANIFEST_INVALID',
          field: `${field}.mode`,
        })
      }
      seenModes.add(file.mode)
      if (file.license !== 'CC-BY-4.0') {
        invalid(`期望清单无效：${field}.license 必须为 CC-BY-4.0`, {
          code: 'MANIFEST_INVALID',
          field: `${field}.license`,
        })
      }
      validateManifestExpectations(file.mode, file.expectations, `${field}.expectations`)
      if (rule.entries !== 8192) {
        invalid('期望清单无效：固定词表条目数必须为 8192', {
          code: 'MANIFEST_INVALID',
          field: `${field}.expectations`,
        })
      }
    } else {
      if (Object.hasOwn(file, 'mode')) {
        invalid(`期望清单无效：${field}.mode 仅适用于词表`, {
          code: 'MANIFEST_INVALID',
          field: `${field}.mode`,
        })
      }
      if (Object.hasOwn(file, 'expectations')) {
        invalid(`期望清单无效：${field}.expectations 仅适用于词表`, {
          code: 'MANIFEST_INVALID',
          field: `${field}.expectations`,
        })
      }
    }
  })

  for (const mode of WORDLIST_MODE_ORDER) {
    if (!seenModes.has(mode)) {
      invalid(`期望清单无效：缺少 ${mode} 词表`, {
        code: 'MANIFEST_INVALID',
        field: 'files',
      })
    }
  }
}

/** 比较实际统计与期望清单中的固定断言，不一致时报告实际值并失败关闭。 */
export function assertWordlistExpectations(analysis, expectations, mode, label) {
  validateManifestExpectations(mode, expectations, `${label}.expectations`)

  const issues = []
  if (analysis.count !== expectations.entries) {
    issues.push(`条目数期望 ${expectations.entries}，实际 ${analysis.count}`)
  }
  if (analysis.minCodeLength !== expectations.minCodeLength) {
    issues.push(`最小编码长度期望 ${expectations.minCodeLength}，实际 ${analysis.minCodeLength}`)
  }
  if (analysis.maxCodeLength !== expectations.maxCodeLength) {
    issues.push(`最大编码长度期望 ${expectations.maxCodeLength}，实际 ${analysis.maxCodeLength}`)
  }
  const expectedDistribution = expectations.codeLengthDistribution
  const actualDistribution = analysis.codeLengthDistribution
  const expectedKeys = Object.keys(expectedDistribution).sort((a, b) => Number(a) - Number(b))
  const actualKeys = Object.keys(actualDistribution).sort((a, b) => Number(a) - Number(b))
  const distributionMatches =
    expectedKeys.length === actualKeys.length &&
    expectedKeys.every(
      (key, index) =>
        actualKeys[index] === key && actualDistribution[key] === expectedDistribution[key],
    )
  if (!distributionMatches) {
    issues.push(
      `编码长度分布期望 ${JSON.stringify(expectedDistribution)}，实际 ${JSON.stringify(actualDistribution)}`,
    )
  }
  const actualAverage = roundAverageCodeLength(analysis.averageCodeLength)
  if (actualAverage !== expectations.averageCodeLength) {
    issues.push(
      `平均编码长度（4 位小数）期望 ${expectations.averageCodeLength}，实际 ${actualAverage}`,
    )
  }
  if (issues.length > 0) {
    invalid(`${label}: 实际统计与期望清单不一致：${issues.join('；')}`, {
      code: 'EXPECTED_STATS_MISMATCH',
      field: 'statistics',
      issues,
    })
  }
}

function assertKnownEntries(analysis, knownEntries, mode, label) {
  const declared = knownEntries
    .filter((entry) => entry.mode === mode)
    .map(({ line, code, hint }) => ({ line, code, hint }))
    .sort((left, right) => left.line - right.line)
  const actual = analysis.nonHanHints.map(({ line, code, hint }) => ({ line, code, hint }))
  const matches =
    declared.length === actual.length &&
    actual.every(
      (item, index) =>
        item.line === declared[index].line &&
        item.code === declared[index].code &&
        item.hint === declared[index].hint,
    )
  if (!matches) {
    invalid(
      `${label}: 期望清单 knownEntries 与实际非纯汉字提示不一致（声明 ${declared.length} 条，实际 ${actual.length} 条）；请人工复核，不得自动改写`,
      {
        code: 'KNOWN_ENTRY_MISMATCH',
        field: 'knownEntries',
        declared,
        actual,
      },
    )
  }
}

function buildWordlistReportEntry(file, analysis) {
  return {
    id: file.id,
    mode: file.mode,
    path: file.path,
    bytes: file.bytes,
    sha256: file.sha256,
    count: analysis.count,
    minCodeLength: analysis.minCodeLength,
    maxCodeLength: analysis.maxCodeLength,
    codeLengthDistribution: { ...analysis.codeLengthDistribution },
    averageCodeLength: roundAverageCodeLength(analysis.averageCodeLength),
    uniqueCodeCount: analysis.uniqueCodeCount,
    prefixConflictCount: analysis.prefixConflictCount,
    duplicateHintCount: analysis.duplicateHintCount,
    nonHanHintCount: analysis.nonHanHints.length,
    nonHanHints: analysis.nonHanHints,
    checks: {
      expectedBytes: true,
      expectedSha256: true,
      noUtf8Bom: true,
      strictUtf8: true,
      lfLineStructure: true,
      fieldCount: true,
      entryCount: true,
      codeFormat: true,
      codeLength: true,
      hintCharset: true,
      uniqueCodes: true,
      prefixFree: true,
      uniqueHints: true,
      expectedStatistics: true,
      knownEntries: true,
    },
  }
}

/**
 * 由已通过校验的清单字节、原始文件字节与期望清单，确定性地生成：
 * - 词表 JSON 对象与序列化字节（text）
 * - provenance 对象与序列化字节（text）
 * - 验证报告对象与序列化字节（text）
 *
 * 不写时间戳、不写本机绝对路径；键顺序由构造顺序固定。任何断言失败即抛出。
 */
export function buildWordlistArtifacts({ manifest, manifestBytes, files }) {
  validateExpectedManifest(manifest)
  assertBytes(manifestBytes, '期望清单字节')
  if (!isPlainObject(files)) {
    invalid('原始文件字节映射必须是对象', { code: 'SOURCE_FILES_INVALID', field: 'files' })
  }

  const verifiedFiles = []
  const parsedByMode = new Map()
  const wordlistReports = {}

  for (const file of manifest.files) {
    const bytes = files[file.id]
    if (!(bytes instanceof Uint8Array)) {
      invalid(`缺少原始文件字节：${file.id}（${file.path}）`, {
        code: 'MISSING_SOURCE_FILE',
        field: file.path,
      })
    }
    const actualSha256 = assertExpectedFileBytes(bytes, file, `${file.id}（${file.path}）`)
    const verifiedFile = {
      id: file.id,
      kind: file.kind,
    }
    if (file.mode !== undefined) verifiedFile.mode = file.mode
    verifiedFile.path = file.path
    verifiedFile.sourceUrl = file.sourceUrl
    if (file.sourceCommit !== undefined) verifiedFile.sourceCommit = file.sourceCommit
    verifiedFile.bytes = bytes.length
    verifiedFile.sha256 = actualSha256
    verifiedFile.expectedBytes = file.bytes
    verifiedFile.expectedSha256 = file.sha256
    verifiedFile.verified = true
    if (file.license !== undefined) verifiedFile.license = file.license
    verifiedFiles.push(verifiedFile)

    if (file.kind !== 'wordlist') continue

    const { entries, analysis } = validateWordlistBytes(bytes, file.mode, file.path)
    assertWordlistExpectations(analysis, file.expectations, file.mode, file.path)
    assertKnownEntries(analysis, manifest.knownEntries, file.mode, file.path)
    parsedByMode.set(file.mode, { entries, analysis, file })
    wordlistReports[file.mode] = buildWordlistReportEntry(file, analysis)
  }

  for (const mode of WORDLIST_MODE_ORDER) {
    if (!parsedByMode.has(mode)) {
      invalid(`期望清单缺少 ${mode} 词表`, { code: 'MANIFEST_INVALID', field: 'files' })
    }
  }

  const document = {
    formatVersion: GENERATED_FORMAT_VERSION,
    sourceCommit: manifest.repository.commit,
    lists: {},
  }
  for (const mode of WORDLIST_MODE_ORDER) {
    const { entries, analysis } = parsedByMode.get(mode)
    document.lists[mode] = {
      entries: entries.map(([code, hint]) => [code, hint]),
      stats: {
        count: analysis.count,
        minCodeLength: analysis.minCodeLength,
        maxCodeLength: analysis.maxCodeLength,
      },
    }
  }

  const generatedJson = serializeJson(document)
  const provenance = createProvenance({ manifest, manifestBytes })
  const provenanceJson = serializeJson(provenance)
  const generatedBytes = Buffer.from(generatedJson, 'utf8')
  const provenanceBytes = Buffer.from(provenanceJson, 'utf8')

  const report = {
    formatVersion: GENERATED_FORMAT_VERSION,
    result: 'pass',
    repository: manifest.repository.url,
    sourceCommit: manifest.repository.commit,
    expectedManifest: {
      path: EXPECTED_MANIFEST_PATH,
      bytes: manifestBytes.length,
      sha256: sha256Hex(manifestBytes),
    },
    sourceFiles: verifiedFiles,
    wordlists: {
      pinyin: wordlistReports.pinyin,
      wubi: wordlistReports.wubi,
    },
    generated: {
      path: GENERATED_WORDLISTS_PATH,
      bytes: generatedBytes.length,
      sha256: sha256Hex(generatedBytes),
    },
    provenance: {
      path: PROVENANCE_PATH,
      bytes: provenanceBytes.length,
      sha256: sha256Hex(provenanceBytes),
    },
  }

  return {
    document,
    provenance,
    report,
    generatedJson,
    provenanceJson,
    reportJson: serializeJson(report),
  }
}

/**
 * 由期望清单内容确定性生成 provenance；`data:fetch` 与 `data:build` 共用同一函数，
 * 因此两者写出的 `data/provenance.json` 字节完全一致。
 */
export function createProvenance({
  manifest,
  manifestBytes,
  manifestPath = EXPECTED_MANIFEST_PATH,
}) {
  validateExpectedManifest(manifest)
  assertBytes(manifestBytes, '期望清单字节')

  return {
    formatVersion: GENERATED_FORMAT_VERSION,
    upstream: {
      repository: manifest.repository.url,
      commit: manifest.repository.commit,
      commitDate: manifest.repository.commitDate,
    },
    expectedSha256: {
      path: manifestPath,
      bytes: manifestBytes.length,
      sha256: sha256Hex(manifestBytes),
    },
    files: manifest.files.map((file) => {
      const entry = {
        id: file.id,
        kind: file.kind,
      }
      if (file.mode !== undefined) entry.mode = file.mode
      entry.path = file.path
      entry.sourceUrl = file.sourceUrl
      if (file.sourceCommit !== undefined) entry.sourceCommit = file.sourceCommit
      entry.bytes = file.bytes
      entry.sha256 = file.sha256
      if (file.license !== undefined) entry.license = file.license
      return entry
    }),
    licenses: {
      wordlists: {
        identifier: manifest.licenses.wordlists.identifier,
        name: manifest.licenses.wordlists.name,
        url: manifest.licenses.wordlists.url,
      },
      upstreamCode: {
        identifier: manifest.licenses.upstreamCode.identifier,
        name: manifest.licenses.upstreamCode.name,
        url: manifest.licenses.upstreamCode.url,
      },
    },
    conversion: {
      description:
        '将两份 8k 词表的原始两列 TAB 行（编码<TAB>提示）按原始行序转换为 [code, hint] 数组；不排序、不重排、不去重、不改写编码或提示。',
      inputFormat: 'UTF-8（无 BOM），LF 换行，每行两列：编码<TAB>提示，共 8192 行且末尾恰好一个 LF',
      outputPath: GENERATED_WORDLISTS_PATH,
      entryShape: '[code, hint]',
      ordering: 'original-file-order',
      mutations: 'none',
    },
    knownEntries: manifest.knownEntries.map((entry) => ({
      mode: entry.mode,
      line: entry.line,
      code: entry.code,
      hint: entry.hint,
      note: entry.note,
    })),
  }
}
