import { describe, expect, it } from 'vitest'

import {
  applyPresetToConfig,
  calculateEntropy,
  findPreset,
  validateConfig,
} from '../../src/core/config'
import { LIMITS, PRESETS } from '../../src/core/constants'
import type { PassphraseConfig } from '../../src/core/types'

const validConfig: PassphraseConfig = {
  mode: 'pinyin',
  wordCount: 5,
  digitCount: 6,
  symbolCount: 0,
  separator: 'none',
}

function captureError(action: () => unknown): unknown {
  try {
    action()
  } catch (error) {
    return error
  }
  throw new Error('预期调用抛出错误')
}

function independentEntropy(config: PassphraseConfig): number {
  return 13 * config.wordCount + Math.log2(10) * config.digitCount + 5 * config.symbolCount
}

describe('validateConfig 严格校验', () => {
  it('接受全部合法边界与枚举，并返回仅五个字段的新对象', () => {
    for (const mode of ['pinyin', 'wubi'] as const) {
      expect(validateConfig({ ...validConfig, mode })).toEqual({ ...validConfig, mode })
    }
    for (const separator of ['none', 'dash', 'space'] as const) {
      expect(validateConfig({ ...validConfig, separator })).toEqual({ ...validConfig, separator })
    }
    for (const field of ['wordCount', 'digitCount', 'symbolCount'] as const) {
      const limit = LIMITS[field]
      expect(validateConfig({ ...validConfig, [field]: limit.min })[field]).toBe(limit.min)
      expect(validateConfig({ ...validConfig, [field]: limit.max })[field]).toBe(limit.max)
    }
    const input = { ...validConfig }
    const validated = validateConfig(input)
    expect(validated).not.toBe(input)
    expect(Object.keys(validated).sort()).toEqual(
      ['mode', 'wordCount', 'digitCount', 'symbolCount', 'separator'].sort(),
    )
    expect(Object.isFrozen(validated)).toBe(false)
  })

  it('接受 null 原型的普通对象，但拒绝 null、数组、原始值与类实例', () => {
    expect(validateConfig(Object.assign(Object.create(null), validConfig))).toEqual(validConfig)
    expect(() => validateConfig(null)).toThrow(TypeError)
    expect(() => validateConfig(undefined)).toThrow(TypeError)
    expect(() => validateConfig([])).toThrow(TypeError)
    expect(() => validateConfig('config')).toThrow(TypeError)
    expect(() => validateConfig(42)).toThrow(TypeError)
    expect(() => validateConfig(() => validConfig)).toThrow(TypeError)
    class ConfigInstance {
      mode = 'pinyin'
      wordCount = 5
      digitCount = 6
      symbolCount = 0
      separator = 'none'
    }
    expect(() => validateConfig(new ConfigInstance())).toThrow(TypeError)
    const customPrototype = Object.assign(Object.create({ extra: 1 }), validConfig)
    expect(() => validateConfig(customPrototype)).toThrow(TypeError)
  })

  it('拒绝缺键、未知键、Symbol 键与 __proto__ 自有键', () => {
    for (const key of ['mode', 'wordCount', 'digitCount', 'symbolCount', 'separator']) {
      const missing: Record<string, unknown> = { ...validConfig }
      delete missing[key]
      expect(() => validateConfig(missing)).toThrow(TypeError)
    }
    expect(() => validateConfig({ ...validConfig, extra: 1 })).toThrow(TypeError)
    expect(() => validateConfig({ ...validConfig, [Symbol('extra')]: 1 })).toThrow(TypeError)

    const withOwnProto = JSON.parse(
      '{"mode":"pinyin","wordCount":5,"digitCount":6,"symbolCount":0,"separator":"none","__proto__":{"polluted":true}}',
    ) as unknown
    expect(() => validateConfig(withOwnProto)).toThrow(TypeError)

    const pollutedLiteral = { ...validConfig, __proto__: { polluted: true } }
    expect(() => validateConfig(pollutedLiteral)).toThrow(TypeError)
  })

  it('拒绝访问器属性且不调用其 getter', () => {
    const accessor: Record<string, unknown> = { ...validConfig }
    let getterCalled = false
    Object.defineProperty(accessor, 'mode', {
      enumerable: true,
      configurable: true,
      get() {
        getterCalled = true
        return 'pinyin'
      },
    })
    expect(() => validateConfig(accessor)).toThrow(TypeError)
    expect(getterCalled).toBe(false)
  })

  it('按字段拒绝错误类型与越界值，不做隐式转换', () => {
    const typeErrors: unknown[] = ['5', true, null, undefined, NaN, Infinity, 5.5, {}, []]
    for (const field of ['wordCount', 'digitCount', 'symbolCount'] as const) {
      for (const value of typeErrors) {
        expect(() => validateConfig({ ...validConfig, [field]: value })).toThrow(TypeError)
      }
    }
    const rangeCases: Array<[string, unknown]> = [
      ['wordCount', 2],
      ['wordCount', 13],
      ['digitCount', -1],
      ['digitCount', 13],
      ['symbolCount', -1],
      ['symbolCount', 7],
    ]
    for (const [field, value] of rangeCases) {
      expect(() => validateConfig({ ...validConfig, [field]: value })).toThrow(RangeError)
    }
    expect(() => validateConfig({ ...validConfig, mode: 'hex' })).toThrow(TypeError)
    expect(() => validateConfig({ ...validConfig, mode: 1 })).toThrow(TypeError)
    expect(() => validateConfig({ ...validConfig, separator: 'comma' })).toThrow(TypeError)
    expect(() => validateConfig({ ...validConfig, separator: null })).toThrow(TypeError)
  })

  it('错误消息不包含输入值、未知键名或秘密标记', () => {
    const marker = 'SECRET_MARKER_7391'
    const unknownError = captureError(() =>
      validateConfig({ ...validConfig, [`UNKNOWN_KEY_${marker}`]: `VALUE_${marker}` }),
    )
    expect(unknownError).toBeInstanceOf(TypeError)
    expect((unknownError as Error).message).not.toContain(marker)

    const typeError = captureError(() =>
      validateConfig({ ...validConfig, wordCount: `5-${marker}` }),
    )
    expect(typeError).toBeInstanceOf(TypeError)
    expect((typeError as Error).message).not.toContain(marker)

    const rangeError = captureError(() => validateConfig({ ...validConfig, wordCount: 13 }))
    expect(rangeError).toBeInstanceOf(RangeError)
    expect((rangeError as Error).message).not.toContain('13')
  })
})

describe('calculateEntropy 理论熵', () => {
  it('四个预设与最小/最大配置与独立数学计算一致且保留完整浮点', () => {
    const presetsWithExpected: Array<[number, number, number, number]> = [
      [5, 6, 0, 84.93156856932417],
      [7, 0, 0, 91],
      [6, 6, 0, 97.93156856932417],
      [10, 0, 0, 130],
      [3, 0, 0, 39],
      [12, 12, 6, 225.86313713864835],
    ]
    for (const [wordCount, digitCount, symbolCount, expected] of presetsWithExpected) {
      const config = { ...validConfig, wordCount, digitCount, symbolCount }
      const entropy = calculateEntropy(config)
      expect(entropy).toBeCloseTo(expected, 12)
      expect(entropy).toBeCloseTo(independentEntropy(config), 12)
    }
    const balanced = calculateEntropy(validConfig)
    expect(balanced).not.toBe(84.9)
    expect(balanced).toBe(65 + 6 * Math.log2(10))
  })

  it('分隔符不参与熵，预设与默认值的理论值覆盖 75 bit 两侧', () => {
    const values = (['none', 'dash', 'space'] as const).map((separator) =>
      calculateEntropy({ ...validConfig, separator }),
    )
    expect(new Set(values).size).toBe(1)
    expect(calculateEntropy({ ...validConfig, wordCount: 5, digitCount: 3 })).toBeLessThan(75)
    expect(calculateEntropy({ ...validConfig, wordCount: 5, digitCount: 4 })).toBeGreaterThan(75)
    for (const preset of PRESETS) {
      const presetConfig: PassphraseConfig = {
        ...validConfig,
        wordCount: preset.wordCount,
        digitCount: preset.digitCount,
        symbolCount: preset.symbolCount,
      }
      expect(calculateEntropy(presetConfig)).toBeCloseTo(independentEntropy(presetConfig), 12)
    }
  })

  it('拒绝未知字段与非法配置', () => {
    const withUnknown: unknown = { ...validConfig, extra: 1 }
    expect(() => calculateEntropy(withUnknown as PassphraseConfig)).toThrow(TypeError)
    expect(() => calculateEntropy({ ...validConfig, digitCount: 5.5 })).toThrow(TypeError)
    expect(() => calculateEntropy({ ...validConfig, symbolCount: 7 })).toThrow(RangeError)
  })
})

describe('预设辅助函数', () => {
  it('preset 查找拒绝未知标识，应用时只覆盖三个数量', () => {
    expect(findPreset('balanced')).toEqual(PRESETS[0])
    expect(findPreset('unknown')).toBeUndefined()
    expect(findPreset(null)).toBeUndefined()
    const current = { ...validConfig, mode: 'wubi', separator: 'space' } as const
    const preset = findPreset('128-plus')
    expect(preset).toBeDefined()
    if (preset === undefined) throw new Error('测试预设缺失')
    expect(applyPresetToConfig(current, preset)).toEqual({
      mode: 'wubi',
      wordCount: 10,
      digitCount: 0,
      symbolCount: 0,
      separator: 'space',
    })
    expect(() =>
      applyPresetToConfig({ ...validConfig, extra: 1 } as PassphraseConfig, preset),
    ).toThrow(TypeError)
  })
})
