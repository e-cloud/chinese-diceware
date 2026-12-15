import { describe, expect, it } from 'vitest'

import { WordlistStructureError, createWordlistsFromRaw, wordlists } from '../../src/core/wordlists'
import type { RawSyntheticWordlists } from '../helpers/core'
import { createRawWordlistsFixture } from '../helpers/core'

function captureError(action: () => unknown): unknown {
  try {
    action()
  } catch (error) {
    return error
  }
  throw new Error('预期调用抛出错误')
}

function rawTextWith(mutate: (raw: RawSyntheticWordlists) => void): string {
  const raw = createRawWordlistsFixture()
  mutate(raw)
  return JSON.stringify(raw)
}

function replaceRawEntry(
  raw: RawSyntheticWordlists,
  list: 'pinyin' | 'wubi',
  value: unknown,
): void {
  raw.lists[list].entries[0] = value as [string, string]
}

describe('生产词表模块加载（真实 data/generated/wordlists.json）', () => {
  it('两种模式均为 8192 项且实际编码长度与声明一致', () => {
    expect(wordlists.pinyin.mode).toBe('pinyin')
    expect(wordlists.wubi.mode).toBe('wubi')
    for (const list of [wordlists.pinyin, wordlists.wubi]) {
      expect(list.entries).toHaveLength(8192)
      let min = Number.POSITIVE_INFINITY
      let max = 0
      let invalidCodes = 0
      for (const [code] of list.entries) {
        const length = code.length
        if (length < min) min = length
        if (length > max) max = length
        if (!/^[a-z]+$/.test(code)) invalidCodes += 1
      }
      expect(min).toBe(list.minCodeLength)
      expect(max).toBe(list.maxCodeLength)
      expect(invalidCodes).toBe(0)
    }
    expect(wordlists.pinyin.minCodeLength).toBe(3)
    expect(wordlists.pinyin.maxCodeLength).toBe(6)
    expect(wordlists.wubi.minCodeLength).toBe(4)
    expect(wordlists.wubi.maxCodeLength).toBe(4)
  })

  it('代表条目 aqiu → 阿Ｑ 可取到且仅出现一次', () => {
    const matches = wordlists.pinyin.entries.filter(([code]) => code === 'aqiu')
    expect(matches).toHaveLength(1)
    expect(matches[0]).toEqual(['aqiu', '阿Ｑ'])
  })

  it('顶层、两份词表、条目数组与每个元组均递归冻结', () => {
    expect(Object.isFrozen(wordlists)).toBe(true)
    for (const list of [wordlists.pinyin, wordlists.wubi]) {
      expect(Object.isFrozen(list)).toBe(true)
      expect(Object.isFrozen(list.entries)).toBe(true)
      expect(list.entries.every((entry) => Object.isFrozen(entry))).toBe(true)
    }
  })
})

describe('createWordlistsFromRaw 合成 8192 项 JSON 加载与耗尽检查', () => {
  it('合法合成 JSON 成功构建并冻结两份词表', () => {
    const loaded = createWordlistsFromRaw(JSON.stringify(createRawWordlistsFixture()))
    expect(loaded.pinyin.mode).toBe('pinyin')
    expect(loaded.wubi.mode).toBe('wubi')
    expect(loaded.pinyin.entries).toHaveLength(8192)
    expect(loaded.wubi.entries).toHaveLength(8192)
    expect(loaded.pinyin.minCodeLength).toBe(3)
    expect(loaded.pinyin.maxCodeLength).toBe(6)
    expect(loaded.wubi.minCodeLength).toBe(4)
    expect(loaded.wubi.maxCodeLength).toBe(4)
    expect(Object.isFrozen(loaded)).toBe(true)
    expect(Object.isFrozen(loaded.pinyin.entries)).toBe(true)
    expect(Object.isFrozen(loaded.wubi.entries[0])).toBe(true)
  })

  it('JSON 解析失败或顶层结构/版本/词表缺失时立即失败，且不带原始内容', () => {
    const marker = 'RAW_SECRET_MARKER_7391'
    const malformed = `{"formatVersion":1,"sourceCommit":"${marker}"`
    const parseError = captureError(() => createWordlistsFromRaw(malformed))
    expect(parseError).toBeInstanceOf(WordlistStructureError)
    expect((parseError as Error).message).not.toContain(marker)

    const invalidTopLevels = ['[]', 'null', '"text"', '42', '{}']
    for (const text of invalidTopLevels) {
      expect(() => createWordlistsFromRaw(text)).toThrow(WordlistStructureError)
    }

    const structureCases: Array<(raw: RawSyntheticWordlists) => void> = [
      (raw) => {
        raw.formatVersion = 101
      },
      (raw) => {
        Reflect.set(raw, 'formatVersion', '1')
      },
      (raw) => {
        Reflect.deleteProperty(raw, 'lists')
      },
      (raw) => {
        Reflect.deleteProperty(raw.lists, 'pinyin')
      },
      (raw) => {
        Reflect.deleteProperty(raw.lists, 'wubi')
      },
    ]
    for (const mutate of structureCases) {
      expect(() => createWordlistsFromRaw(rawTextWith(mutate))).toThrow(WordlistStructureError)
    }
  })

  it('条目数量不是恰 8192、元组结构或编码/提示非法时立即失败', () => {
    const countCases: Array<(raw: RawSyntheticWordlists) => void> = [
      (raw) => {
        raw.lists.pinyin.entries.pop()
      },
      (raw) => {
        raw.lists.pinyin.entries.push(['abc', '重复词'])
      },
      (raw) => {
        raw.lists.wubi.entries.pop()
      },
      (raw) => {
        Reflect.set(raw.lists.pinyin, 'entries', null)
      },
    ]

    const entryCases: unknown[] = [
      ['abc'],
      ['abc', '词', 'extra'],
      ['', '词'],
      ['abc', ''],
      ['ABC', '词'],
      ['ab1', '词'],
      [123, '词'],
      ['abc', 123],
      'not-a-tuple',
      null,
    ]
    const cases: Array<(raw: RawSyntheticWordlists) => void> = [
      ...countCases,
      ...entryCases.map((value) => (raw: RawSyntheticWordlists) => {
        replaceRawEntry(raw, 'pinyin', value)
      }),
    ]

    for (const mutate of cases) {
      expect(() => createWordlistsFromRaw(rawTextWith(mutate))).toThrow(WordlistStructureError)
    }

    const marker = 'SECRET_ENTRY_MARKER_7391'
    const raw = createRawWordlistsFixture()
    raw.lists.pinyin.entries[0] = [`${marker}_BAD`, marker]
    const error = captureError(() => createWordlistsFromRaw(JSON.stringify(raw)))
    expect(error).toBeInstanceOf(WordlistStructureError)
    expect((error as Error).message).not.toContain(marker)
  })

  it('stats 缺失、count 不是 8192、min/max 与内容不符或类型错误时立即失败', () => {
    const statsCases: Array<(raw: RawSyntheticWordlists) => void> = [
      (raw) => {
        Reflect.deleteProperty(raw.lists.pinyin, 'stats')
      },
      (raw) => {
        raw.lists.wubi.stats.count = 8191
      },
      (raw) => {
        Reflect.set(raw.lists.pinyin.stats, 'count', '8192')
      },
      (raw) => {
        raw.lists.pinyin.stats.minCodeLength += 1
      },
      (raw) => {
        raw.lists.pinyin.stats.maxCodeLength -= 1
      },
      (raw) => {
        raw.lists.wubi.stats.minCodeLength = 3
      },
      (raw) => {
        Reflect.set(raw.lists.wubi.stats, 'maxCodeLength', null)
      },
    ]
    for (const mutate of statsCases) {
      expect(() => createWordlistsFromRaw(rawTextWith(mutate))).toThrow(WordlistStructureError)
    }
  })
})
