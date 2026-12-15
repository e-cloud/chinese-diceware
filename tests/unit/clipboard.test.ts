import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  CLIPBOARD_WRITE_ERROR,
  clipboardService,
  createClipboardService,
} from '../../src/services/clipboard'
import type { ClipboardWriter } from '../../src/services/clipboard'

interface FakeClipboard {
  writeText: (text: string) => Promise<void>
  calls: string[]
  lastThis: unknown
  written: string[]
}

function createFakeClipboard(options?: { reject?: boolean; throwSync?: boolean }): FakeClipboard {
  const calls: string[] = []
  const written: string[] = []
  const fake: FakeClipboard = {
    calls,
    written,
    lastThis: undefined,
    writeText(text: string): Promise<void> {
      calls.push(text)
      fake.lastThis = this
      if (options?.throwSync === true) {
        throw new Error('同步抛错')
      }
      if (options?.reject === true) {
        return Promise.reject(new Error('拒绝'))
      }
      written.push(text)
      return Promise.resolve()
    },
  }
  return fake
}

async function captureAsyncError(action: () => Promise<unknown>): Promise<unknown> {
  try {
    await action()
  } catch (error) {
    return error
  }
  throw new Error('预期 Promise 被拒绝')
}

describe('剪贴板只写服务', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('只调用一次 writeText，传递精确文本并保持 this 指向剪贴板对象', async () => {
    const fake = createFakeClipboard()
    const service: ClipboardWriter = createClipboardService(() => fake)
    const text = 'exact-password-!NoNewline'
    await service.writeText(text)

    expect(fake.calls).toEqual([text])
    expect(fake.written).toEqual([text])
    expect(fake.lastThis).toBe(fake)
    expect(fake.written[0]?.endsWith('\n')).toBe(false)
    expect(Object.keys(fake)).not.toContain('readText')
    expect(Object.keys(fake)).not.toContain('clear')
  })

  it('等待写入 Promise 兑现后才成功；拒绝时不重试且错误不含秘密', async () => {
    const marker = 'SECRET_CLIPBOARD_7391'
    let settle: (() => void) | undefined
    const calls: string[] = []
    const fake = {
      calls,
      writeText(text: string): Promise<void> {
        calls.push(text)
        return new Promise<void>((resolve) => {
          settle = resolve
        })
      },
    }
    const service = createClipboardService(() => fake)

    let resolved = false
    const pending = service.writeText(marker).then(() => {
      resolved = true
    })
    await Promise.resolve()
    expect(resolved).toBe(false)
    expect(calls).toEqual([marker])
    settle?.()
    await pending
    expect(resolved).toBe(true)

    const rejectCalls: string[] = []
    const rejecting = {
      writeText(text: string): Promise<void> {
        rejectCalls.push(text)
        return Promise.reject(new Error(`内部拒绝包含 ${text}`))
      },
    }
    const rejection = await captureAsyncError(() =>
      createClipboardService(() => rejecting).writeText(marker),
    )
    expect(rejection).toBeInstanceOf(Error)
    expect((rejection as Error).message).toBe(CLIPBOARD_WRITE_ERROR)
    expect((rejection as Error).message).not.toContain(marker)
    expect(rejectCalls).toEqual([marker])
  })

  it('同步抛错转换为固定错误 reject 且只尝试一次', async () => {
    const marker = 'SECRET_SYNC_7391'
    const fake = createFakeClipboard({ throwSync: true })
    const error = await captureAsyncError(() =>
      createClipboardService(() => fake).writeText(marker),
    )
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe(CLIPBOARD_WRITE_ERROR)
    expect((error as Error).message).not.toContain(marker)
    expect(fake.calls).toHaveLength(1)
  })

  it('provider 抛错、返回空值或缺失 writeText/readText 之外的能力时固定错误 reject', async () => {
    const marker = 'SECRET_MISSING_7391'
    const providerCases: Array<() => unknown> = [
      () => {
        throw new Error(`读取剪贴板失败 ${marker}`)
      },
      () => null,
      () => undefined,
      () => 'not-clipboard',
      () => ({}),
      () => ({ writeText: 'not-a-function', readText: () => Promise.resolve('secret') }),
    ]
    for (const provider of providerCases) {
      const error = await captureAsyncError(() =>
        createClipboardService(provider).writeText(marker),
      )
      expect(error).toBeInstanceOf(Error)
      expect((error as Error).message).toBe(CLIPBOARD_WRITE_ERROR)
      expect((error as Error).message).not.toContain(marker)
    }
  })

  it('生产默认服务调用时读取 navigator.clipboard，且不读取、不清除剪贴板', async () => {
    const text = 'exact-default-password'
    const calls: string[] = []
    const fake = {
      calls,
      writeText(value: string): Promise<void> {
        calls.push(value)
        return Promise.resolve()
      },
    }
    vi.stubGlobal('navigator', { clipboard: fake })
    try {
      await clipboardService.writeText(text)
      expect(calls).toEqual([text])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('生产默认服务在缺少 navigator.clipboard 时拒绝且不抛秘密', async () => {
    const marker = 'SECRET_NO_NAV_7391'
    vi.stubGlobal('navigator', {})
    try {
      const error = await captureAsyncError(() => clipboardService.writeText(marker))
      expect(error).toBeInstanceOf(Error)
      expect((error as Error).message).toBe(CLIPBOARD_WRITE_ERROR)
      expect((error as Error).message).not.toContain(marker)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
