import { describe, expect, it } from 'vitest'

import {
  DEFAULT_CONFIG,
  DEFAULT_PRESET_ID,
  DIGITS,
  LIMITS,
  LOW_ENTROPY_THRESHOLD_BITS,
  MODES,
  PRESETS,
  RANDOM_REJECTION_LIMIT,
  SEPARATORS,
  SEPARATOR_TEXT,
  SYMBOLS,
  TTL_MS,
  WORDLIST_SIZE,
} from '../../src/core/constants'

describe('核心常量与预设', () => {
  it('固定数字集与完整 32 个 ASCII 标点符号集', () => {
    expect(DIGITS).toBe('0123456789')
    const expected = '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~'
    expect(SYMBOLS).toBe(expected)
    expect(SYMBOLS).toHaveLength(32)
    expect(new Set(SYMBOLS).size).toBe(32)
    expect(SYMBOLS).not.toMatch(/[A-Za-z0-9 ]/)
    const asciiPunctuation = Array.from({ length: 94 }, (_, index) =>
      String.fromCharCode(index + 33),
    )
      .filter((char) => !/[A-Za-z0-9]/.test(char))
      .join('')
    expect(SYMBOLS).toBe(asciiPunctuation)
  })

  it('参数限制、默认配置与四个预设唯一固定', () => {
    expect(TTL_MS).toBe(300_000)
    expect(WORDLIST_SIZE).toBe(8192)
    expect(RANDOM_REJECTION_LIMIT).toBe(1024)
    expect(LOW_ENTROPY_THRESHOLD_BITS).toBe(75)
    expect(MODES).toEqual(['pinyin', 'wubi'])
    expect(SEPARATORS).toEqual(['none', 'dash', 'space'])
    expect(SEPARATOR_TEXT).toEqual({ none: '', dash: '-', space: ' ' })
    expect(LIMITS).toEqual({
      wordCount: { min: 3, max: 12 },
      digitCount: { min: 0, max: 12 },
      symbolCount: { min: 0, max: 6 },
    })
    expect(DEFAULT_CONFIG).toEqual({
      mode: 'pinyin',
      wordCount: 5,
      digitCount: 6,
      symbolCount: 0,
      separator: 'none',
    })
    expect(DEFAULT_PRESET_ID).toBe('balanced')
    expect(
      PRESETS.map((preset) => [preset.id, preset.wordCount, preset.digitCount, preset.symbolCount]),
    ).toEqual([
      ['balanced', 5, 6, 0],
      ['words', 7, 0, 0],
      ['enhanced', 6, 6, 0],
      ['128-plus', 10, 0, 0],
    ])
    expect(PRESETS.map((preset) => preset.label)).toEqual([
      '均衡',
      '纯词语',
      '增强',
      '128 bit 以上',
    ])
    expect(Object.isFrozen(DEFAULT_CONFIG)).toBe(true)
    expect(Object.isFrozen(LIMITS)).toBe(true)
    expect(Object.isFrozen(PRESETS)).toBe(true)
    expect(PRESETS.every((preset) => Object.isFrozen(preset))).toBe(true)
  })
})
