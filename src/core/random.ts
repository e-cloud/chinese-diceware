import { RANDOM_REJECTION_LIMIT, UINT16_RANGE } from './constants'
import type { RandomSource } from './types'

const UINT16_BUFFER_LENGTH = 1

function isRandomSource(value: unknown): value is RandomSource {
  if ((typeof value !== 'object' && typeof value !== 'function') || value === null) return false
  return typeof Reflect.get(value, 'getRandomValues') === 'function'
}

/**
 * 无偏采样：仅接受整数 n ∈ [1, 65536]。
 * 每次由注入随机源填充一个 16 位值；`limit = floor(65536 / n) * n`，
 * 接受 `value < limit` 并返回 `value % n`，否则重抽，最多 1024 次后失败关闭。
 * 16 位缓冲在 finally 中清零。
 */
export function randomBelow(n: number, source: RandomSource): number {
  if (!Number.isInteger(n) || n < 1 || n > UINT16_RANGE) {
    throw new RangeError('随机范围必须是 1–65536 之间的整数')
  }

  const runtimeSource: unknown = source
  if (!isRandomSource(runtimeSource)) {
    throw new TypeError('安全随机源不可用')
  }

  const limit = Math.floor(UINT16_RANGE / n) * n
  const buffer = new Uint16Array(UINT16_BUFFER_LENGTH)
  try {
    for (let attempt = 0; attempt < RANDOM_REJECTION_LIMIT; attempt += 1) {
      runtimeSource.getRandomValues(buffer)
      const value = buffer[0]
      if (value === undefined) {
        throw new Error('安全随机数采样失败')
      }
      if (value < limit) {
        return value % n
      }
    }
    throw new Error('安全随机数采样失败：拒绝次数超过上限')
  } finally {
    buffer.fill(0)
  }
}

/**
 * 生成 count 个彼此独立的随机字符；count 为 0 时直接返回空串且不消耗随机源。
 * 字符集必须是非空字符串，索引始终落在字符集长度范围内。
 */
export function randomChars(alphabet: string, count: number, source: RandomSource): string {
  if (!Number.isInteger(count) || count < 0) {
    throw new RangeError('字符数量必须是非负整数')
  }
  if (typeof alphabet !== 'string') {
    throw new TypeError('字符集必须是字符串')
  }
  if (count === 0) {
    return ''
  }
  if (alphabet.length === 0) {
    throw new TypeError('字符集不能为空')
  }

  let result = ''
  for (let index = 0; index < count; index += 1) {
    const randomIndex = randomBelow(alphabet.length, source)
    result += alphabet.charAt(randomIndex)
  }
  return result
}
