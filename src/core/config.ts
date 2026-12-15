import { DIGITS, LIMITS, MODES, PRESETS, SEPARATORS, SYMBOLS, WORD_ENTROPY_BITS } from './constants'
import type { LimitedField } from './constants'
import type { Mode, PassphraseConfig, PresetDefinition, Separator } from './types'

const CONFIG_KEYS = ['mode', 'wordCount', 'digitCount', 'symbolCount', 'separator'] as const
const CONFIG_KEY_SET: ReadonlySet<string> = new Set(CONFIG_KEYS)

/**
 * 仅接受普通对象：非 null、非数组、原型为 Object.prototype 或 null。
 * 类实例、`{ __proto__: ... }` 对象字面量等会被拒绝。
 */
function isPlainConfigObject(input: unknown): input is Record<string, unknown> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return false
  const prototype: unknown = Object.getPrototypeOf(input)
  return prototype === Object.prototype || prototype === null
}

/** 拒绝访问器属性，避免通过 getter 在多次读取间切换值或触发副作用。 */
function readDataProperty(input: Record<string, unknown>, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(input, key)
  if (descriptor === undefined || !('value' in descriptor)) {
    throw new TypeError('配置必须由五个普通数据属性组成')
  }
  return descriptor.value
}

function validateCount(value: unknown, field: LimitedField): number {
  const limit = LIMITS[field]
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new TypeError(`配置字段 ${field} 必须是整数`)
  }
  if (value < limit.min || value > limit.max) {
    throw new RangeError(`配置字段 ${field} 超出允许范围`)
  }
  return value
}

function validateMode(value: unknown): Mode {
  if (typeof value !== 'string' || !MODES.includes(value as Mode)) {
    throw new TypeError('配置字段 mode 不是受支持的编码模式')
  }
  return value as Mode
}

function validateSeparator(value: unknown): Separator {
  if (typeof value !== 'string' || !SEPARATORS.includes(value as Separator)) {
    throw new TypeError('配置字段 separator 不是受支持的分隔符')
  }
  return value as Separator
}

/**
 * 严格校验并返回仅含五个字段的新配置对象。
 * 缺键、未知键、非普通对象、类型或范围错误分别以 TypeError / RangeError 拒绝；
 * 错误消息只描述约束，不包含输入值、未知键名或秘密。
 */
export function validateConfig(input: unknown): PassphraseConfig {
  if (!isPlainConfigObject(input)) {
    throw new TypeError('配置必须是普通对象')
  }

  const ownKeys = Reflect.ownKeys(input)
  if (ownKeys.length !== CONFIG_KEYS.length) {
    throw new TypeError('配置必须恰好包含五个字段')
  }
  for (const key of ownKeys) {
    if (typeof key !== 'string' || !CONFIG_KEY_SET.has(key)) {
      throw new TypeError('配置包含未知字段')
    }
  }

  const mode = validateMode(readDataProperty(input, 'mode'))
  const wordCount = validateCount(readDataProperty(input, 'wordCount'), 'wordCount')
  const digitCount = validateCount(readDataProperty(input, 'digitCount'), 'digitCount')
  const symbolCount = validateCount(readDataProperty(input, 'symbolCount'), 'symbolCount')
  const separator = validateSeparator(readDataProperty(input, 'separator'))

  return { mode, wordCount, digitCount, symbolCount, separator }
}

/** 理论熵：按完整浮点计算，分隔符与词表选择不增加熵。 */
export function calculateEntropy(config: PassphraseConfig): number {
  const validConfig = validateConfig(config)
  return (
    validConfig.wordCount * WORD_ENTROPY_BITS +
    validConfig.digitCount * Math.log2(DIGITS.length) +
    validConfig.symbolCount * Math.log2(SYMBOLS.length)
  )
}

/** 按标识查找预设；未知标识返回 undefined，不抛错。 */
export function findPreset(id: unknown): PresetDefinition | undefined {
  return PRESETS.find((preset) => preset.id === id)
}

/** 预设定义转换成完整配置：保留当前 mode 与 separator。 */
export function applyPresetToConfig(
  config: PassphraseConfig,
  preset: PresetDefinition,
): PassphraseConfig {
  const validConfig = validateConfig(config)
  return validateConfig({
    mode: validConfig.mode,
    wordCount: preset.wordCount,
    digitCount: preset.digitCount,
    symbolCount: preset.symbolCount,
    separator: validConfig.separator,
  })
}
