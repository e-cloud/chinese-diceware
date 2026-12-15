import type { Mode, PassphraseConfig, PresetDefinition, PresetId, Separator } from './types'

/** 词表固定容量（8192 = 2^13）。 */
export const WORDLIST_SIZE = 8192

/** 结果绝对存活时间：5 分钟。 */
export const TTL_MS = 300_000

/** 单次拒绝采样调用允许的最大尝试次数。 */
export const RANDOM_REJECTION_LIMIT = 1024

/** 原始 16 位随机值的取值范围。 */
export const UINT16_RANGE = 65536

/** 每个词条的采样熵（bit）。 */
export const WORD_ENTROPY_BITS = 13

/** 低于该理论熵时界面给出非阻断提醒（严格小于）。 */
export const LOW_ENTROPY_THRESHOLD_BITS = 75

/** 固定数字字符集，顺序即 `randomBelow` 索引顺序。 */
export const DIGITS = '0123456789'

/**
 * 固定符号集合：ASCII 33–126 中全部 32 个非字母、非数字标点（不含空格）。
 * 顺序为 ASCII 码递增：33–47、58–64、91–96、123–126。
 */
export const SYMBOLS = '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~'

/** 模块加载时的内置断言：符号集长度与逐项唯一性必须成立。 */
if (SYMBOLS.length !== 32 || new Set(SYMBOLS).size !== 32) {
  throw new Error('内置符号集必须是 32 个互不相同的 ASCII 标点')
}

/** 支持的编码模式。 */
export const MODES: readonly Mode[] = Object.freeze(['pinyin', 'wubi'])

/** 支持的分隔符。 */
export const SEPARATORS: readonly Separator[] = Object.freeze(['none', 'dash', 'space'])

/** 分隔符到实际插入文本的映射；数字与符号后缀之后不加分隔符。 */
export const SEPARATOR_TEXT: Readonly<Record<Separator, string>> = Object.freeze({
  none: '',
  dash: '-',
  space: ' ',
})

/** 三个计数字段的取值范围。 */
export interface CountLimit {
  readonly min: number
  readonly max: number
}

/** 受数量范围限制的字段名。 */
export type LimitedField = 'wordCount' | 'digitCount' | 'symbolCount'

/** 参数范围唯一来源：校验与界面步进器共用。 */
export const LIMITS: Readonly<Record<LimitedField, CountLimit>> = Object.freeze({
  wordCount: Object.freeze({ min: 3, max: 12 }),
  digitCount: Object.freeze({ min: 0, max: 12 }),
  symbolCount: Object.freeze({ min: 0, max: 6 }),
})

const BALANCED_PRESET: PresetDefinition = Object.freeze({
  id: 'balanced',
  label: '均衡',
  wordCount: 5,
  digitCount: 6,
  symbolCount: 0,
})

/** 四个预设：保留当前 mode 与 separator，只覆盖三个数量。 */
export const PRESETS: readonly PresetDefinition[] = Object.freeze([
  BALANCED_PRESET,
  Object.freeze({ id: 'words', label: '纯词语', wordCount: 7, digitCount: 0, symbolCount: 0 }),
  Object.freeze({ id: 'enhanced', label: '增强', wordCount: 6, digitCount: 6, symbolCount: 0 }),
  Object.freeze({
    id: '128-plus',
    label: '128 bit 以上',
    wordCount: 10,
    digitCount: 0,
    symbolCount: 0,
  }),
])

/** 默认预设（均衡）。 */
export const DEFAULT_PRESET_ID: PresetId = 'balanced'

/** 默认配置；数值与均衡预设来自同一份定义。 */
export const DEFAULT_CONFIG: PassphraseConfig = Object.freeze({
  mode: 'pinyin',
  wordCount: BALANCED_PRESET.wordCount,
  digitCount: BALANCED_PRESET.digitCount,
  symbolCount: BALANCED_PRESET.symbolCount,
  separator: 'none',
})
