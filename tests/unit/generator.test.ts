import { afterEach, describe, expect, it, vi } from 'vitest'

import { calculateEntropy } from '../../src/core/config'
import { DIGITS, SEPARATOR_TEXT, SYMBOLS } from '../../src/core/constants'
import { estimateLengthRange, generatePassphrase } from '../../src/core/generator'
import { WordlistStructureError } from '../../src/core/wordlists'
import type {
  PassphraseConfig,
  RandomSource,
  VerifiedWordlist,
  VerifiedWordlists,
  WordEntry,
} from '../../src/core/types'
import {
  SYNTHETIC_PINYIN_MAX,
  SYNTHETIC_PINYIN_MIN,
  SYNTHETIC_WUBI_LENGTH,
  createConstantRandomSource,
  createSequenceRandomSource,
  createSyntheticWordlists,
  entryAt,
  sameText,
} from '../helpers/core'

const baseConfig: PassphraseConfig = {
  mode: 'pinyin',
  wordCount: 3,
  digitCount: 2,
  symbolCount: 2,
  separator: 'dash',
}

function captureError(action: () => unknown): unknown {
  try {
    action()
  } catch (error) {
    return error
  }
  throw new Error('预期调用抛出错误')
}

function expectedPassword(
  list: VerifiedWordlist,
  indices: readonly number[],
  separator: string,
  digits: string,
  symbols: string,
): string {
  return indices.map((index) => entryAt(list, index)[0]).join(separator) + digits + symbols
}

function replaceEntry(
  list: VerifiedWordlist,
  index: number,
  replacement: unknown,
): VerifiedWordlist {
  const entries = [...list.entries]
  entries[index] = replacement as WordEntry
  return { ...list, entries }
}

describe('generatePassphrase 确定性与格式（A07）', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('按“词语 → 数字 → 符号”的顺序消费新随机值并保留完整结果字段', () => {
    const wordlists = createSyntheticWordlists()
    const source = createSequenceRandomSource([0, 8191, 65535, 0, 5, 23, 31])
    const config: PassphraseConfig = {
      ...baseConfig,
      wordCount: 3,
      digitCount: 2,
      symbolCount: 2,
      separator: 'dash',
    }
    const result = generatePassphrase(config, wordlists, source)

    const indices = [0, 8191, 65535 % 8192]
    const expectedDigits = DIGITS.charAt(0) + DIGITS.charAt(5)
    const expectedSymbols = SYMBOLS.charAt(23) + SYMBOLS.charAt(31)
    const expected = expectedPassword(
      wordlists.pinyin,
      indices,
      SEPARATOR_TEXT.dash,
      expectedDigits,
      expectedSymbols,
    )

    expect(result.selected.map((entry) => entry[0])).toEqual(
      indices.map((index) => entryAt(wordlists.pinyin, index)[0]),
    )
    expect(sameText(result.password, expected)).toBe(true)
    expect(result.digits).toBe('05')
    expect(result.symbols).toBe(expectedSymbols)
    expect(result.config).toEqual(config)
    expect(result.length).toBe(result.password.length)
    expect(result.length).toBe(expected.length)
    expect(source.calls).toBe(7)
    expect(result.entropyBits).toBe(calculateEntropy(config))
  })

  it('三种分隔符原样插入，数字与符号后缀后不加分隔符，不 trim', () => {
    const wordlists = createSyntheticWordlists()
    const indices = [0, 8191, 0]
    for (const separator of ['none', 'dash', 'space'] as const) {
      const source = createSequenceRandomSource([0, 8191, 0, 0, 5, 0, 31])
      const config: PassphraseConfig = { ...baseConfig, separator }
      const result = generatePassphrase(config, wordlists, source)
      const expected = expectedPassword(
        wordlists.pinyin,
        indices,
        SEPARATOR_TEXT[separator],
        '05',
        SYMBOLS.charAt(0) + SYMBOLS.charAt(31),
      )
      expect(sameText(result.password, expected)).toBe(true)
      expect(result.password).not.toMatch(/^\s|\s$/)
    }
  })

  it('允许有放回重复词、前导零与重复符号，不做去重或过滤', () => {
    const wordlists = createSyntheticWordlists()
    const source = createSequenceRandomSource([7, 7, 7, 0, 0, 5, 0, 0])
    const config: PassphraseConfig = {
      ...baseConfig,
      wordCount: 3,
      digitCount: 3,
      symbolCount: 2,
      separator: 'space',
    }
    const result = generatePassphrase(config, wordlists, source)
    const expected = expectedPassword(wordlists.pinyin, [7, 7, 7], ' ', '005', '!!')

    expect(result.selected.map((entry) => entry[0])).toEqual([
      entryAt(wordlists.pinyin, 7)[0],
      entryAt(wordlists.pinyin, 7)[0],
      entryAt(wordlists.pinyin, 7)[0],
    ])
    expect(result.digits).toBe('005')
    expect(result.symbols).toBe('!!')
    expect(sameText(result.password, expected)).toBe(true)
  })

  it('覆盖 3/12 边界与零后缀组合，且每次抽取只调用一次随机源', () => {
    const wordlists = createSyntheticWordlists()
    const combinations: Array<[number, number, number]> = [
      [3, 0, 0],
      [12, 0, 0],
      [3, 12, 0],
      [3, 0, 6],
      [12, 12, 6],
    ]
    for (const [wordCount, digitCount, symbolCount] of combinations) {
      const source = createConstantRandomSource(0)
      const config: PassphraseConfig = {
        ...baseConfig,
        wordCount,
        digitCount,
        symbolCount,
        separator: 'none',
      }
      const result = generatePassphrase(config, wordlists, source)
      expect(result.selected).toHaveLength(wordCount)
      expect(result.digits).toHaveLength(digitCount)
      expect(result.symbols).toHaveLength(symbolCount)
      expect(result.digits).toBe('0'.repeat(digitCount))
      expect(result.symbols).toBe('!'.repeat(symbolCount))
      expect(source.calls).toBe(wordCount + digitCount + symbolCount)
      expect(result.length).toBe(result.password.length)
      const expected =
        Array.from({ length: wordCount }, () => entryAt(wordlists.pinyin, 0)[0]).join('') +
        '0'.repeat(digitCount) +
        '!'.repeat(symbolCount)
      expect(sameText(result.password, expected)).toBe(true)
    }
  })

  it('生成过程只使用注入随机源，不访问 Math.random、Date.now 或 performance.now', () => {
    const wordlists = createSyntheticWordlists()
    const mathSpy = vi.spyOn(Math, 'random')
    const dateSpy = vi.spyOn(Date, 'now')
    const performanceSpy = vi.spyOn(performance, 'now')
    const result = generatePassphrase(baseConfig, wordlists, createConstantRandomSource(0))
    const calls = [
      mathSpy.mock.calls.length,
      dateSpy.mock.calls.length,
      performanceSpy.mock.calls.length,
    ]
    expect(result.length).toBeGreaterThan(0)
    expect(calls).toEqual([0, 0, 0])
  })

  it('随机源抛错时向上抛出，不吞错、不回退', () => {
    const failure = new Error('随机源故障')
    const source: RandomSource = {
      getRandomValues<T extends ArrayBufferView | null>(): T {
        throw failure
      },
    }
    expect(
      captureError(() => generatePassphrase(baseConfig, createSyntheticWordlists(), source)),
    ).toBe(failure)
  })
})

describe('estimateLengthRange 与生成时熵（A08）', () => {
  it('默认配置与两模式范围符合词表实际最小/最大编码长度', () => {
    const wordlists = createSyntheticWordlists()
    const defaultConfig: PassphraseConfig = {
      mode: 'pinyin',
      wordCount: 5,
      digitCount: 6,
      symbolCount: 0,
      separator: 'none',
    }
    expect(estimateLengthRange(defaultConfig, wordlists)).toEqual({ min: 21, max: 36 })

    const pinyinRange = estimateLengthRange(
      {
        ...defaultConfig,
        mode: 'pinyin',
        wordCount: 5,
        digitCount: 2,
        symbolCount: 1,
        separator: 'space',
      },
      wordlists,
    )
    expect(pinyinRange).toEqual({
      min: 5 * SYNTHETIC_PINYIN_MIN + 4 + 3,
      max: 5 * SYNTHETIC_PINYIN_MAX + 4 + 3,
    })

    const wubiConfig: PassphraseConfig = {
      ...baseConfig,
      mode: 'wubi',
      wordCount: 3,
      digitCount: 2,
      symbolCount: 1,
      separator: 'dash',
    }
    const wubiRange = estimateLengthRange(wubiConfig, wordlists)
    expect(wubiRange).toEqual({
      min: 3 * SYNTHETIC_WUBI_LENGTH + 2 + 3,
      max: 3 * SYNTHETIC_WUBI_LENGTH + 2 + 3,
    })

    const pinyinSource = createSequenceRandomSource([0, 677, 0, 0, 5, 0])
    const pinyinResult = generatePassphrase(
      {
        ...baseConfig,
        mode: 'pinyin',
        wordCount: 3,
        digitCount: 2,
        symbolCount: 1,
        separator: 'dash',
      },
      wordlists,
      pinyinSource,
    )
    const pinyinMin = estimateLengthRange(
      {
        ...baseConfig,
        mode: 'pinyin',
        wordCount: 3,
        digitCount: 2,
        symbolCount: 1,
        separator: 'dash',
      },
      wordlists,
    )
    expect(pinyinResult.length).toBeGreaterThanOrEqual(pinyinMin.min)
    expect(pinyinResult.length).toBeLessThanOrEqual(pinyinMin.max)
    expect(pinyinResult.length).toBe(
      SYNTHETIC_PINYIN_MIN + SYNTHETIC_PINYIN_MAX + SYNTHETIC_PINYIN_MIN + 2 + 2 + 1,
    )

    const wubiSource = createSequenceRandomSource([0, 8191, 0, 0, 5, 0])
    const wubiResult = generatePassphrase(wubiConfig, wordlists, wubiSource)
    expect(wubiResult.length).toBe(wubiRange.min)
    expect(wubiResult.selected.every((entry) => entry[0].length === SYNTHETIC_WUBI_LENGTH)).toBe(
      true,
    )
    expect(wubiResult.selected.map((entry) => entry[0])).toEqual(
      [0, 8191, 0].map((index) => entryAt(wordlists.wubi, index)[0]),
    )
  })

  it('estimateLengthRange 拒绝未知字段、非法配置与错误的当前模式词表', () => {
    const wordlists = createSyntheticWordlists()
    const withUnknown: unknown = { ...baseConfig, extra: 1 }
    expect(() => estimateLengthRange(withUnknown as PassphraseConfig, wordlists)).toThrow(TypeError)
    expect(() => estimateLengthRange({ ...baseConfig, digitCount: -1 }, wordlists)).toThrow(
      RangeError,
    )

    const brokenWubi: VerifiedWordlists = {
      ...wordlists,
      wubi: { ...wordlists.wubi, entries: wordlists.wubi.entries.slice(0, 8191) },
    }
    expect(() => estimateLengthRange({ ...baseConfig, mode: 'wubi' }, brokenWubi)).toThrow(
      WordlistStructureError,
    )
    const swapped: VerifiedWordlists = { pinyin: wordlists.wubi, wubi: wordlists.pinyin }
    expect(() => estimateLengthRange({ ...baseConfig, mode: 'pinyin' }, swapped)).toThrow(
      WordlistStructureError,
    )
  })
})

describe('generatePassphrase 配置与词表失败关闭（A06/A07）', () => {
  it('先校验配置：未知字段与非法值被拒绝且不消耗随机源', () => {
    const wordlists = createSyntheticWordlists()
    const source = createSequenceRandomSource([])
    const withUnknown: unknown = { ...baseConfig, extra: 1 }
    expect(() => generatePassphrase(withUnknown as PassphraseConfig, wordlists, source)).toThrow(
      TypeError,
    )
    expect(() => generatePassphrase({ ...baseConfig, wordCount: 2 }, wordlists, source)).toThrow(
      RangeError,
    )
    expect(() => generatePassphrase({ ...baseConfig, digitCount: 1.5 }, wordlists, source)).toThrow(
      TypeError,
    )
    expect(source.calls).toBe(0)
  })

  it('拒绝非 8192 项、模式不符、缺失词表与坏元组，且不进入生成路径', () => {
    const wordlists = createSyntheticWordlists()
    const source = createSequenceRandomSource([])
    const entries8191 = wordlists.pinyin.entries.slice(0, 8191)
    const entries8193 = [...wordlists.pinyin.entries, entryAt(wordlists.pinyin, 0)]

    const cases: VerifiedWordlists[] = [
      { ...wordlists, pinyin: { ...wordlists.pinyin, entries: entries8191 } },
      { ...wordlists, pinyin: { ...wordlists.pinyin, entries: entries8193 } },
      { ...wordlists, pinyin: { ...wordlists.pinyin, mode: 'wubi' } },
      {
        ...wordlists,
        pinyin: {
          mode: 'pinyin',
          entries: [],
          minCodeLength: 3,
          maxCodeLength: 6,
        } as unknown as VerifiedWordlist,
      },
    ]
    for (const candidate of cases) {
      expect(() => generatePassphrase(baseConfig, candidate, source)).toThrow(
        WordlistStructureError,
      )
    }
    expect(source.calls).toBe(0)

    expect(() =>
      generatePassphrase(baseConfig, null as unknown as VerifiedWordlists, source),
    ).toThrow(WordlistStructureError)
    const brokenWubi: VerifiedWordlists = {
      ...wordlists,
      wubi: { ...wordlists.wubi, entries: wordlists.wubi.entries.slice(0, 8191) },
    }
    expect(() => generatePassphrase({ ...baseConfig, mode: 'wubi' }, brokenWubi, source)).toThrow(
      WordlistStructureError,
    )
    const missingWubi = { pinyin: wordlists.pinyin } as unknown as VerifiedWordlists
    expect(() => generatePassphrase({ ...baseConfig, mode: 'wubi' }, missingWubi, source)).toThrow(
      WordlistStructureError,
    )
    expect(source.calls).toBe(0)
  })

  it('拒绝空编码、空提示、非法编码与非字符串元组，错误不带词条内容', () => {
    const wordlists = createSyntheticWordlists()
    const replacements: unknown[] = [
      [''],
      ['abc', '词', 'extra'],
      ['', '词'],
      ['abc', ''],
      ['ABC', '词'],
      ['ab1', '词'],
      [123, '词'],
      ['abc', 123],
      'abc',
      null,
    ]
    for (const replacement of replacements) {
      const candidate: VerifiedWordlists = {
        ...wordlists,
        pinyin: replaceEntry(wordlists.pinyin, 0, replacement),
      }
      const source = createSequenceRandomSource([])
      expect(() => generatePassphrase(baseConfig, candidate, source)).toThrow(
        WordlistStructureError,
      )
      expect(source.calls).toBe(0)
    }

    const marker = 'SECRET_WORDLIST_MARKER_7391'
    const bad: VerifiedWordlists = {
      ...wordlists,
      pinyin: replaceEntry(wordlists.pinyin, 0, [marker, marker]),
    }
    const error = captureError(() =>
      generatePassphrase(baseConfig, bad, createSequenceRandomSource([])),
    )
    expect(error).toBeInstanceOf(WordlistStructureError)
    expect((error as Error).message).not.toContain(marker)
  })

  it('拒绝声明的最小/最大编码长度与实际不一致的词表', () => {
    const wordlists = createSyntheticWordlists()
    const source = createSequenceRandomSource([])
    for (const field of ['minCodeLength', 'maxCodeLength'] as const) {
      const candidate: VerifiedWordlists = {
        ...wordlists,
        pinyin: { ...wordlists.pinyin, [field]: 7 },
      }
      expect(() => generatePassphrase(baseConfig, candidate, source)).toThrow(
        WordlistStructureError,
      )
    }
    expect(source.calls).toBe(0)
  })
})
