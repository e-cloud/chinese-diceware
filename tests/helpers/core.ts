import type {
  RandomSource,
  VerifiedWordlist,
  VerifiedWordlists,
  WordEntry,
} from '../../src/core/types'

const BASE26 = 'abcdefghijklmnopqrstuvwxyz'
export const SYNTHETIC_LIST_SIZE = 8192
export const SYNTHETIC_PINYIN_MIN = 3
export const SYNTHETIC_PINYIN_MAX = 6
export const SYNTHETIC_WUBI_LENGTH = 4

/** 将非负整数转为标准 base26 小写串（无前导 a）。 */
export function toBase26(value: number): string {
  let current = value
  let result = ''
  do {
    result = BASE26.charAt(current % 26) + result
    current = Math.floor(current / 26)
  } while (current > 0)
  return result
}

/** 合成拼音编码：唯一、仅小写 ASCII，实际长度为 3–6。 */
export function syntheticPinyinCode(index: number): string {
  const prefixLength = 2 + (index % 2)
  return 'a'.repeat(prefixLength) + toBase26(index)
}

/** 合成五笔编码：唯一、仅小写 ASCII，固定长度 4。 */
export function syntheticWubiCode(index: number): string {
  return toBase26(index).padStart(4, 'a')
}

export function createSyntheticPinyinEntries(): WordEntry[] {
  const entries: WordEntry[] = []
  for (let index = 0; index < SYNTHETIC_LIST_SIZE; index += 1) {
    entries.push([syntheticPinyinCode(index), `拼音词${index}`])
  }
  return entries
}

export function createSyntheticWubiEntries(): WordEntry[] {
  const entries: WordEntry[] = []
  for (let index = 0; index < SYNTHETIC_LIST_SIZE; index += 1) {
    entries.push([syntheticWubiCode(index), `五笔词${index}`])
  }
  return entries
}

/** 恰 8192 项的合成拼音词表，不读取真实数据。 */
export function createSyntheticPinyinWordlist(): VerifiedWordlist {
  return {
    mode: 'pinyin',
    entries: createSyntheticPinyinEntries(),
    minCodeLength: SYNTHETIC_PINYIN_MIN,
    maxCodeLength: SYNTHETIC_PINYIN_MAX,
  }
}

/** 恰 8192 项的合成五笔词表，不读取真实数据。 */
export function createSyntheticWubiWordlist(): VerifiedWordlist {
  return {
    mode: 'wubi',
    entries: createSyntheticWubiEntries(),
    minCodeLength: SYNTHETIC_WUBI_LENGTH,
    maxCodeLength: SYNTHETIC_WUBI_LENGTH,
  }
}

/** 两份合成词表，供生成与长度估算测试使用。 */
export function createSyntheticWordlists(): VerifiedWordlists {
  return {
    pinyin: createSyntheticPinyinWordlist(),
    wubi: createSyntheticWubiWordlist(),
  }
}

/** 取得指定索引的合成词条；越界时抛测试辅助错误。 */
export function entryAt(list: VerifiedWordlist, index: number): WordEntry {
  const entry = list.entries[index]
  if (entry === undefined) throw new Error('测试词表索引越界')
  return entry
}

/** 不以失败输出展示两段秘密文本的内容。 */
export function sameText(actual: string, expected: string): boolean {
  return actual === expected
}

export interface RawSyntheticStats {
  count: number
  minCodeLength: number
  maxCodeLength: number
}

export interface RawSyntheticList {
  entries: [string, string][]
  stats: RawSyntheticStats
}

export interface RawSyntheticWordlists {
  formatVersion: number
  sourceCommit: string
  lists: {
    pinyin: RawSyntheticList
    wubi: RawSyntheticList
  }
}

/** 与生产 JSON 同形的合成原始对象，仅用于校验器测试。 */
export function createRawWordlistsFixture(): RawSyntheticWordlists {
  return {
    formatVersion: 1,
    sourceCommit: '0'.repeat(40),
    lists: {
      pinyin: {
        entries: createSyntheticPinyinEntries().map(([code, word]): [string, string] => [
          code,
          word,
        ]),
        stats: { count: SYNTHETIC_LIST_SIZE, minCodeLength: 3, maxCodeLength: 6 },
      },
      wubi: {
        entries: createSyntheticWubiEntries().map(([code, word]): [string, string] => [code, word]),
        stats: { count: SYNTHETIC_LIST_SIZE, minCodeLength: 4, maxCodeLength: 4 },
      },
    },
  }
}

export interface SequenceRandomSource extends RandomSource {
  readonly calls: number
  readonly receivedBuffers: readonly Uint16Array[]
  push(...values: number[]): void
}

/** 按序返回给定 16 位值的测试随机源；值耗尽时抛错而非回退。 */
export function createSequenceRandomSource(initial: readonly number[] = []): SequenceRandomSource {
  const queue = [...initial]
  let position = 0
  let calls = 0
  const receivedBuffers: Uint16Array[] = []
  return {
    get calls() {
      return calls
    },
    get receivedBuffers() {
      return receivedBuffers
    },
    push(...values: number[]) {
      queue.push(...values)
    },
    getRandomValues<T extends ArrayBufferView | null>(array: T): T {
      if (!(array instanceof Uint16Array) || array.length !== 1) {
        throw new Error('测试随机源只接受长度为 1 的 Uint16Array')
      }
      const value = queue[position]
      if (value === undefined) throw new Error('测试随机值不足')
      position += 1
      calls += 1
      receivedBuffers.push(array)
      array[0] = value
      return array
    },
  }
}

export interface CountingRandomSource extends RandomSource {
  readonly calls: number
}

/** 每次返回同一个 16 位值的测试随机源。 */
export function createConstantRandomSource(value: number): CountingRandomSource {
  let calls = 0
  return {
    get calls() {
      return calls
    },
    getRandomValues<T extends ArrayBufferView | null>(array: T): T {
      if (!(array instanceof Uint16Array) || array.length !== 1) {
        throw new Error('测试随机源只接受长度为 1 的 Uint16Array')
      }
      calls += 1
      array[0] = value
      return array
    },
  }
}
