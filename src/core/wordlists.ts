import rawWordlists from '../../data/generated/wordlists.json?raw'
import { WORDLIST_SIZE } from './constants'
import type { Mode, VerifiedWordlist, VerifiedWordlists, WordEntry } from './types'

/**
 * 词表轻量结构检查失败时抛出的错误。
 * 消息只包含固定约束说明，不包含词条、编码、原始 JSON 或秘密。
 */
export class WordlistStructureError extends Error {
  constructor(detail: string) {
    super(`词表数据无法通过完整性检查：${detail}`)
    this.name = 'WordlistStructureError'
  }
}

function fail(detail: string): never {
  throw new WordlistStructureError(detail)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const CODE_PATTERN = /^[a-z]+$/

/** 单个条目必须是恰含两个非空字符串的数组；编码只允许小写 ASCII 字母。 */
function isWordEntry(value: unknown): value is WordEntry {
  if (!Array.isArray(value) || value.length !== 2) return false
  const code: unknown = value[0]
  const word: unknown = value[1]
  return (
    typeof code === 'string' &&
    typeof word === 'string' &&
    code.length > 0 &&
    word.length > 0 &&
    CODE_PATTERN.test(code)
  )
}

interface EntryInspection {
  readonly entries: WordEntry[]
  readonly minCodeLength: number
  readonly maxCodeLength: number
}

/**
 * 运行期轻量检查：恰 8192 项、每项两字段、编码/提示非空、编码格式合法，
 * 并计算实际最小/最大编码长度供调用方与声明值比对。
 * 不重算全表唯一性、前缀码或中文重复（由构建期完整校验保证）。
 */
function inspectEntries(rawEntries: unknown): EntryInspection {
  if (!Array.isArray(rawEntries)) fail('条目数组缺失')
  if (rawEntries.length !== WORDLIST_SIZE) fail('条目数量不是 8192')

  const entries: WordEntry[] = []
  let minCodeLength = Number.POSITIVE_INFINITY
  let maxCodeLength = 0
  for (const rawEntry of rawEntries) {
    if (!isWordEntry(rawEntry)) fail('条目结构或编码格式无效')
    entries.push(rawEntry)
    const codeLength = rawEntry[0].length
    if (codeLength < minCodeLength) minCodeLength = codeLength
    if (codeLength > maxCodeLength) maxCodeLength = codeLength
  }
  return { entries, minCodeLength, maxCodeLength }
}

function inspectRawList(rawList: unknown, mode: Mode): VerifiedWordlist {
  if (!isRecord(rawList)) fail(`${mode} 词表缺失或不是对象`)
  const inspected = inspectEntries(rawList.entries)

  const stats: unknown = rawList.stats
  if (!isRecord(stats)) fail('统计信息缺失')
  if (stats.count !== WORDLIST_SIZE) fail('统计条目数量不一致')
  if (stats.minCodeLength !== inspected.minCodeLength) fail('最小编码长度与统计不一致')
  if (stats.maxCodeLength !== inspected.maxCodeLength) fail('最大编码长度与统计不一致')

  for (const entry of inspected.entries) Object.freeze(entry)
  Object.freeze(inspected.entries)
  return Object.freeze({
    mode,
    entries: inspected.entries,
    minCodeLength: inspected.minCodeLength,
    maxCodeLength: inspected.maxCodeLength,
  })
}

/**
 * 从原始 JSON 文本构建并冻结两份词表；任何结构问题立即抛错，不返回部分数据。
 * 纯函数，供模块加载与测试（合成 8192 项 JSON）共用。
 */
export function createWordlistsFromRaw(rawText: string): VerifiedWordlists {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    fail('JSON 解析失败')
  }
  if (!isRecord(parsed)) fail('顶层结构无效')
  if (parsed.formatVersion !== 1) fail('格式版本不受支持')

  const lists: unknown = parsed.lists
  if (!isRecord(lists)) fail('词表集合缺失')
  const pinyin = inspectRawList(lists.pinyin, 'pinyin')
  const wubi = inspectRawList(lists.wubi, 'wubi')
  return Object.freeze({ pinyin, wubi })
}

/**
 * 校验调用方传入的 `VerifiedWordlist`：模式对应、8192 项、条目结构与编码格式、
 * 声明的最小/最大编码长度与实际内容一致。生成器与长度估算共用。
 */
export function validateVerifiedWordlist(value: unknown, expectedMode: Mode): VerifiedWordlist {
  if (!isRecord(value)) fail('词表对象无效')
  if (value.mode !== expectedMode) fail('词表模式不匹配')

  const inspected = inspectEntries(value.entries)
  if (value.minCodeLength !== inspected.minCodeLength) fail('最小编码长度与词表不一致')
  if (value.maxCodeLength !== inspected.maxCodeLength) fail('最大编码长度与词表不一致')

  return {
    mode: expectedMode,
    entries: inspected.entries,
    minCodeLength: inspected.minCodeLength,
    maxCodeLength: inspected.maxCodeLength,
  }
}

/** 构建期生成并纳入版本跟踪的词表，经轻量结构检查与递归冻结后的只读视图。 */
export const wordlists: VerifiedWordlists = createWordlistsFromRaw(rawWordlists)
