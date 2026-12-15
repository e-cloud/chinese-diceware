import { describe, expect, it, vi } from 'vitest'

import { randomBelow, randomChars } from '../../src/core/random'
import type { RandomSource } from '../../src/core/types'
import { createConstantRandomSource, createSequenceRandomSource } from '../helpers/core'

function captureError(action: () => unknown): unknown {
  try {
    action()
  } catch (error) {
    return error
  }
  throw new Error('预期调用抛出错误')
}

describe('randomBelow 无偏拒绝采样（A03/A04/A05）', () => {
  it('穷举全部 65536 个 16 位输入：n=10/32/8192/65536/1 的映射与计数准确', () => {
    let current = 0
    let second = 0
    let calls = 0
    const source: RandomSource = {
      getRandomValues<T extends ArrayBufferView | null>(buffer: T): T {
        if (!(buffer instanceof Uint16Array) || buffer.length !== 1) {
          throw new Error('测试随机源收到非法缓冲')
        }
        buffer[0] = calls === 0 ? current : second
        calls += 1
        return buffer
      },
    }

    for (const n of [10, 32, 8192, 65536, 1]) {
      const limit = Math.floor(65536 / n) * n
      const counts = new Array<number>(n).fill(0)
      let accepted = 0
      let mismatches = 0
      for (let value = 0; value < 65536; value += 1) {
        current = value
        second = 0
        calls = 0
        const result = randomBelow(n, source)
        if (value < limit) {
          accepted += 1
          if (calls !== 1) mismatches += 1
          if (result !== value % n) mismatches += 1
          counts[result] = (counts[result] ?? 0) + 1
        } else {
          if (calls !== 2) mismatches += 1
          if (result !== 0) mismatches += 1
        }
      }
      expect(mismatches, `n=${n} 映射错误`).toBe(0)
      expect(accepted, `n=${n} 接受值数量`).toBe(limit)
      const expectedPerIndex = limit / n
      expect(
        counts.every((count) => count === expectedPerIndex),
        `n=${n} 各索引计数`,
      ).toBe(true)
    }
  })

  it('n=10 只拒绝 65530–65535 并从后续新值重试；n=32/8192 接受全部输入', () => {
    const rejected = createSequenceRandomSource([65530, 65531, 65532, 65533, 65534, 65535, 9])
    expect(randomBelow(10, rejected)).toBe(9)
    expect(rejected.calls).toBe(7)

    const accepted = createSequenceRandomSource([65529])
    expect(randomBelow(10, accepted)).toBe(9)
    expect(accepted.calls).toBe(1)

    for (const value of [0, 31, 32, 8191, 8192, 65535]) {
      const source = createSequenceRandomSource([value])
      expect(randomBelow(32, source)).toBe(value % 32)
      expect(source.calls).toBe(1)
      const big = createSequenceRandomSource([value])
      expect(randomBelow(8192, big)).toBe(value % 8192)
      expect(big.calls).toBe(1)
    }
  })

  it('单次调用最多尝试 1024 次，拒绝耗尽即失败；第 1024 次接受仍可成功', () => {
    const exhausted = createSequenceRandomSource(Array.from({ length: 1024 }, () => 65530))
    const error = captureError(() => randomBelow(10, exhausted))
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).not.toContain('65530')
    expect(exhausted.calls).toBe(1024)

    const lastChance = createSequenceRandomSource([...Array.from({ length: 1023 }, () => 65530), 5])
    expect(randomBelow(10, lastChance)).toBe(5)
    expect(lastChance.calls).toBe(1024)
  })

  it('非法范围不做隐式转换', () => {
    const source = createConstantRandomSource(0)
    const invalidRanges: unknown[] = [0, -1, 1.5, 65537, NaN, Infinity, '10', null, undefined]
    for (const value of invalidRanges) {
      expect(() => randomBelow(value as number, source)).toThrow(RangeError)
    }
    expect(source.calls).toBe(0)
  })

  it('随机源缺失、类型不符或抛错时失败关闭并向上传递异常', () => {
    const invalidSources: unknown[] = [null, undefined, {}, { getRandomValues: 'no' }]
    for (const candidate of invalidSources) {
      expect(() => randomBelow(10, candidate as RandomSource)).toThrow(TypeError)
    }

    const failure = new Error('随机源故障')
    const throwing: RandomSource = {
      getRandomValues<T extends ArrayBufferView | null>(): T {
        throw failure
      },
    }
    const caught = captureError(() => randomBelow(10, throwing))
    expect(caught).toBe(failure)
  })

  it('缓冲为单个 Uint16Array(1)，成功、耗尽与抛错路径均在 finally 清零', () => {
    let retained: Uint16Array | undefined
    const successSource: RandomSource = {
      getRandomValues<T extends ArrayBufferView | null>(buffer: T): T {
        if (!(buffer instanceof Uint16Array)) throw new Error('缓冲类型不符')
        retained = buffer
        buffer[0] = 12345
        return buffer
      },
    }
    expect(randomBelow(65536, successSource)).toBe(12345)
    expect(retained).toBeInstanceOf(Uint16Array)
    expect(retained?.length).toBe(1)
    expect(retained?.byteLength).toBe(2)
    expect(retained?.[0]).toBe(0)

    let exhaustedBuffer: Uint16Array | undefined
    const exhaustedSource: RandomSource = {
      getRandomValues<T extends ArrayBufferView | null>(buffer: T): T {
        if (!(buffer instanceof Uint16Array)) throw new Error('缓冲类型不符')
        exhaustedBuffer = buffer
        buffer[0] = 65530
        return buffer
      },
    }
    expect(() => randomBelow(10, exhaustedSource)).toThrow(Error)
    expect(exhaustedBuffer?.[0]).toBe(0)

    let throwingBuffer: Uint16Array | undefined
    const failingSource: RandomSource = {
      getRandomValues<T extends ArrayBufferView | null>(buffer: T): T {
        if (!(buffer instanceof Uint16Array)) throw new Error('缓冲类型不符')
        throwingBuffer = buffer
        buffer[0] = 777
        throw new Error('读取失败')
      },
    }
    expect(() => randomBelow(10, failingSource)).toThrow(Error)
    expect(throwingBuffer?.[0]).toBe(0)
  })

  it('不使用 Math.random', () => {
    const spy = vi.spyOn(Math, 'random')
    try {
      expect(randomBelow(10, createSequenceRandomSource([7]))).toBe(7)
      expect(randomChars('abc', 3, createSequenceRandomSource([0, 1, 2]))).toBe('abc')
      expect(spy).not.toHaveBeenCalled()
    } finally {
      spy.mockRestore()
    }
  })
})

describe('randomChars 独立字符抽取', () => {
  it('按顺序为每个字符取新的随机值', () => {
    const source = createSequenceRandomSource([0, 1, 2, 1])
    expect(randomChars('abc', 4, source)).toBe('abcb')
    expect(source.calls).toBe(4)
    expect(source.receivedBuffers.every((buffer) => buffer.length === 1)).toBe(true)
  })

  it('count=0 返回空串且不消耗随机源、不访问不存在的值', () => {
    const source = createSequenceRandomSource([])
    expect(randomChars('abc', 0, source)).toBe('')
    expect(randomChars('', 0, source)).toBe('')
    expect(source.calls).toBe(0)
  })

  it('拒绝非法 count 与空字符集', () => {
    const source = createSequenceRandomSource([])
    for (const count of [-1, 1.5, NaN, Infinity, '2' as unknown as number]) {
      expect(() => randomChars('abc', count, source)).toThrow(RangeError)
    }
    expect(() => randomChars('', 1, source)).toThrow(TypeError)
    expect(() => randomChars(null as unknown as string, 1, source)).toThrow(TypeError)
    expect(source.calls).toBe(0)
  })

  it('随机源异常向上抛出', () => {
    const failure = new Error('字符随机源故障')
    const source: RandomSource = {
      getRandomValues<T extends ArrayBufferView | null>(): T {
        throw failure
      },
    }
    expect(captureError(() => randomChars('abc', 1, source))).toBe(failure)
  })
})
