import { calculateEntropy, validateConfig } from './config'
import { DIGITS, SEPARATOR_TEXT, SYMBOLS, WORDLIST_SIZE } from './constants'
import { randomBelow, randomChars } from './random'
import { WordlistStructureError, validateVerifiedWordlist } from './wordlists'
import type {
  GeneratedPassphrase,
  LengthRange,
  Mode,
  PassphraseConfig,
  RandomSource,
  VerifiedWordlist,
  VerifiedWordlists,
  WordEntry,
} from './types'

/**
 * 取出并校验当前模式的词表；任何缺失、模式不符或结构问题都抛 WordlistStructureError，
 * 不静默回退到其他词表或样例。
 */
function readVerifiedWordlist(wordlists: unknown, mode: Mode): VerifiedWordlist {
  if (typeof wordlists !== 'object' || wordlists === null) {
    throw new WordlistStructureError('词表集合缺失')
  }
  const candidate: unknown = Reflect.get(wordlists, mode)
  return validateVerifiedWordlist(candidate, mode)
}

/**
 * 生成密码短语：先严格校验配置与当前模式词表，再按
 * “wordCount 次独立有放回选词 → digitCount 个数字 → symbolCount 个符号”的顺序抽取。
 * 每一步都向同一注入随机源取新的 16 位值；不做去重、过滤、重抽或规范化。
 */
export function generatePassphrase(
  config: PassphraseConfig,
  wordlists: VerifiedWordlists,
  source: RandomSource,
): GeneratedPassphrase {
  const validConfig = validateConfig(config)
  const list = readVerifiedWordlist(wordlists, validConfig.mode)

  const selected: WordEntry[] = []
  for (let draw = 0; draw < validConfig.wordCount; draw += 1) {
    const entryIndex = randomBelow(WORDLIST_SIZE, source)
    const entry = list.entries[entryIndex]
    if (entry === undefined) {
      throw new WordlistStructureError('词表条目索引无效')
    }
    selected.push(entry)
  }

  const digits = randomChars(DIGITS, validConfig.digitCount, source)
  const symbols = randomChars(SYMBOLS, validConfig.symbolCount, source)

  const codes = selected.map((entry) => entry[0])
  const password = codes.join(SEPARATOR_TEXT[validConfig.separator]) + digits + symbols

  return {
    config: validConfig,
    selected,
    digits,
    symbols,
    password,
    entropyBits: calculateEntropy(validConfig),
    length: password.length,
  }
}

/**
 * 生成前长度估算：最小/最大编码长度来自经过轻量校验的词表，不使用平均值。
 * 数字与符号后缀长度固定相加；分隔符只在词间且非 none 时占 wordCount - 1 个字符。
 */
export function estimateLengthRange(
  config: PassphraseConfig,
  wordlists: VerifiedWordlists,
): LengthRange {
  const validConfig = validateConfig(config)
  const list = readVerifiedWordlist(wordlists, validConfig.mode)
  const separatorLength = validConfig.separator === 'none' ? 0 : validConfig.wordCount - 1
  const suffixLength = validConfig.digitCount + validConfig.symbolCount
  return {
    min: validConfig.wordCount * list.minCodeLength + separatorLength + suffixLength,
    max: validConfig.wordCount * list.maxCodeLength + separatorLength + suffixLength,
  }
}
