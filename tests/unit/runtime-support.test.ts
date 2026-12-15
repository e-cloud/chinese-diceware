import { afterEach, describe, expect, it, vi } from 'vitest'

import { hasSecureRandom } from '../../src/runtime-support'

describe('hasSecureRandom', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('在 crypto.getRandomValues 可用时返回 true', () => {
    vi.stubGlobal('crypto', {
      getRandomValues: () => new Uint8Array(0),
    })

    expect(hasSecureRandom()).toBe(true)
  })

  it('在 crypto 缺失或没有 getRandomValues 时返回 false', () => {
    vi.stubGlobal('crypto', {})

    expect(hasSecureRandom()).toBe(false)
  })
})
