import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick, watch } from 'vue'

import { usePassphrase } from '../../src/composables/usePassphrase'
import type {
  PassphraseDocumentLike,
  PassphraseWindowLike,
  UsePassphrase,
} from '../../src/composables/usePassphrase'
import { TTL_MS } from '../../src/core/constants'
import type {
  GeneratedPassphrase,
  Mode,
  PassphraseConfig,
  PresetId,
  RandomSource,
  Separator,
  VerifiedWordlists,
} from '../../src/core/types'
import type { ClipboardWriter } from '../../src/services/clipboard'
import { createConstantRandomSource, createSyntheticWordlists, sameText } from '../helpers/core'

const WORDLIST_ERROR = '词表数据无法通过完整性检查，未生成结果'
const RANDOM_ERROR = '当前浏览器无法提供安全随机数，未生成结果'
const COPY_SUCCESS = '已复制'
const COPY_FAILURE = '复制失败，请点击「显示」后手动复制'
const CLEARED = '结果已清除'
const EXPIRED = '结果已到期，已清除'

interface Deferred<T> {
  promise: Promise<T>
  resolve(value: T): void
  reject(reason: unknown): void
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

interface ScheduledTimer {
  readonly id: number
  readonly handler: () => void
  readonly delayMs: number
  cleared: boolean
  fired: boolean
}

class FakeScheduler {
  readonly timers: ScheduledTimer[] = []
  private nextId = 0

  readonly setTimeout = (handler: () => void, delayMs: number): number => {
    this.nextId += 1
    const timer: ScheduledTimer = {
      id: this.nextId,
      handler,
      delayMs,
      cleared: false,
      fired: false,
    }
    this.timers.push(timer)
    return timer.id
  }

  readonly clearTimeout = (handle: unknown): void => {
    if (typeof handle !== 'number') return
    const timer = this.timers.find((candidate) => candidate.id === handle)
    if (timer !== undefined) timer.cleared = true
  }

  active(): ScheduledTimer[] {
    return this.timers.filter((timer) => !timer.cleared && !timer.fired)
  }

  pending(): ScheduledTimer | undefined {
    const active = this.active()
    return active[active.length - 1]
  }

  fire(timer: ScheduledTimer): void {
    if (timer.cleared || timer.fired) throw new Error('定时器已不处于活动状态')
    timer.fired = true
    timer.handler()
  }

  invokeRaw(timer: ScheduledTimer): void {
    timer.handler()
  }
}

class FakeDocument implements PassphraseDocumentLike {
  visibilityState = 'visible'
  private readonly listeners = new Map<string, Set<() => void>>()

  addEventListener(type: string, listener: () => void): void {
    let bucket = this.listeners.get(type)
    if (bucket === undefined) {
      bucket = new Set()
      this.listeners.set(type, bucket)
    }
    bucket.add(listener)
  }

  removeEventListener(type: string, listener: () => void): void {
    this.listeners.get(type)?.delete(listener)
  }

  dispatch(type: string): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener()
  }

  setVisibility(value: string): void {
    this.visibilityState = value
    this.dispatch('visibilitychange')
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0
  }
}

class FakeWindow implements PassphraseWindowLike {
  private readonly listeners = new Map<string, Set<() => void>>()

  addEventListener(type: string, listener: () => void): void {
    let bucket = this.listeners.get(type)
    if (bucket === undefined) {
      bucket = new Set()
      this.listeners.set(type, bucket)
    }
    bucket.add(listener)
  }

  removeEventListener(type: string, listener: () => void): void {
    this.listeners.get(type)?.delete(listener)
  }

  dispatch(type: string): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener()
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0
  }
}

interface SetupOptions {
  wordlists?: VerifiedWordlists
  clipboard?: ClipboardWriter
  getRandomSource?: () => RandomSource | null | undefined
  wallNow?: () => number
  monoNow?: () => number
}

interface Harness {
  readonly api: UsePassphrase
  readonly scheduler: FakeScheduler
  readonly clock: { wall: number; mono: number }
  readonly doc: FakeDocument
  readonly win: FakeWindow
  readonly writes: string[]
  readonly pendingCopies: Deferred<void>[]
  resolveCopy(): void
  rejectCopy(): void
}

function createHarness(options: SetupOptions = {}): Harness {
  const scheduler = new FakeScheduler()
  const clock = { wall: 0, mono: 0 }
  const doc = new FakeDocument()
  const win = new FakeWindow()
  const writes: string[] = []
  const pendingCopies: Deferred<void>[] = []
  const controlledClipboard: ClipboardWriter = {
    writeText(text: string): Promise<void> {
      writes.push(text)
      const deferred = createDeferred<void>()
      pendingCopies.push(deferred)
      return deferred.promise
    },
  }

  const api = usePassphrase({
    wallNow: options.wallNow ?? (() => clock.wall),
    monoNow: options.monoNow ?? (() => clock.mono),
    setTimeout: scheduler.setTimeout,
    clearTimeout: scheduler.clearTimeout,
    getRandomSource: options.getRandomSource ?? (() => createConstantRandomSource(0)),
    wordlists: options.wordlists ?? createSyntheticWordlists(),
    clipboard: options.clipboard ?? controlledClipboard,
    document: doc,
    window: win,
  })

  return {
    api,
    scheduler,
    clock,
    doc,
    win,
    writes,
    pendingCopies,
    resolveCopy(): void {
      const next = pendingCopies.shift()
      if (next === undefined) throw new Error('没有待结算的复制')
      next.resolve(undefined)
    },
    rejectCopy(): void {
      const next = pendingCopies.shift()
      if (next === undefined) throw new Error('没有待结算的复制')
      next.reject(new Error('剪贴板拒绝'))
    },
  }
}

function configureAndGenerate(
  harness: Harness,
  patch: Partial<PassphraseConfig> = {},
): GeneratedPassphrase {
  if (Object.keys(patch).length > 0) {
    expect(harness.api.updateConfig(patch)).toBe(true)
  }
  harness.api.generate()
  return requireResult(harness)
}

function requireResult(harness: Harness): GeneratedPassphrase {
  const result = harness.api.result.value
  if (result === null) throw new Error('测试前置条件失败：结果不存在')
  return result
}

function requireTimer(harness: Harness): ScheduledTimer {
  const timer = harness.scheduler.pending()
  if (timer === undefined) throw new Error('测试前置条件失败：活动定时器不存在')
  return timer
}

describe('usePassphrase 初始状态与生成', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('初始不生成、默认遮蔽、无定时器，并暴露只读默认配置与派生值', () => {
    const h = createHarness()
    const api = h.api

    expect(api.result.value).toBeNull()
    expect(api.config.value).toEqual({
      mode: 'pinyin',
      wordCount: 5,
      digitCount: 6,
      symbolCount: 0,
      separator: 'none',
    })
    expect(api.passwordVisible.value).toBe(false)
    expect(api.hintVisible.value).toBe(false)
    expect(api.copyInFlight.value).toBe(false)
    expect(api.errorMessage.value).toBeNull()
    expect(api.statusMessage.value).toBeNull()
    expect(api.entropyBits.value).toBeCloseTo(65 + 6 * Math.log2(10), 12)
    expect(api.lengthRange.value).toEqual({ min: 21, max: 36 })
    expect(api.activePresetId.value).toBe('balanced')
    expect(api.isLowEntropy.value).toBe(false)
    expect(h.scheduler.timers).toHaveLength(0)
    expect(api.copyInFlight.value).toBe(false)
  })

  it('派生值随配置变化：最小配置低熵、无活动预设、长度范围收窄且不自动生成', () => {
    const h = createHarness()
    expect(h.api.updateConfig({ wordCount: 3, digitCount: 0, symbolCount: 0 })).toBe(true)
    expect(h.api.result.value).toBeNull()
    expect(h.api.entropyBits.value).toBe(39)
    expect(h.api.isLowEntropy.value).toBe(true)
    expect(h.api.activePresetId.value).toBeNull()
    expect(h.api.lengthRange.value).toEqual({ min: 9, max: 18 })
    expect(h.api.config.value.mode).toBe('pinyin')
    expect(h.api.config.value.separator).toBe('none')
  })

  it('生成成功默认遮蔽、清除旧定时器并按 TTL 安排唯一到期定时器', () => {
    const h = createHarness()
    const result = configureAndGenerate(h, {
      wordCount: 3,
      digitCount: 2,
      symbolCount: 1,
      separator: 'dash',
    })
    const api = h.api
    expect(api.result.value).toBe(result)
    expect(result.config).toEqual(api.config.value)
    expect(api.passwordVisible.value).toBe(false)
    expect(api.hintVisible.value).toBe(false)
    expect(api.copyInFlight.value).toBe(false)
    expect(api.errorMessage.value).toBeNull()
    expect(api.statusMessage.value).toBeNull()
    expect(h.scheduler.active()).toHaveLength(1)
    expect(requireTimer(h).delayMs).toBe(TTL_MS)
    expect(result.password.length).toBe(3 * 3 + 2 + 2 + 1)
  })

  it('显示/隐藏密码与展开/收起提示可独立控制，且不互相取消', () => {
    const h = createHarness()
    configureAndGenerate(h)
    const api = h.api
    api.showPassword()
    expect(api.passwordVisible.value).toBe(true)
    expect(api.hintVisible.value).toBe(false)
    api.showPassword()
    expect(api.passwordVisible.value).toBe(true)
    api.toggleHintVisibility()
    expect(api.hintVisible.value).toBe(true)
    expect(api.passwordVisible.value).toBe(true)
    api.hidePassword()
    expect(api.passwordVisible.value).toBe(false)
    expect(api.hintVisible.value).toBe(true)
    api.togglePasswordVisibility()
    expect(api.passwordVisible.value).toBe(true)
    api.toggleHintVisibility()
    expect(api.hintVisible.value).toBe(false)
  })

  it('生成时无结果或失败后旧结果、旧定时器与旧标志均被清除且不恢复', () => {
    const h = createHarness({
      getRandomSource: () => {
        throw new Error('含秘密的底层错误不应出现')
      },
    })
    h.api.generate()
    expect(h.api.result.value).toBeNull()
    expect(h.api.errorMessage.value).toBe(RANDOM_ERROR)
    expect(h.api.statusMessage.value).toBeNull()
    expect(h.api.passwordVisible.value).toBe(false)
    expect(h.api.hintVisible.value).toBe(false)
    expect(h.scheduler.active()).toHaveLength(0)
    h.api.showPassword()
    expect(h.api.passwordVisible.value).toBe(false)
    expect(h.api.result.value).toBeNull()
  })
})

describe('usePassphrase 生成失败与词表校验', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('随机源失败清除旧结果/旧定时器/旧标志，提示固定且与词表错误不同', () => {
    let source: RandomSource | null = createConstantRandomSource(0)
    const h = createHarness({ getRandomSource: () => source })
    configureAndGenerate(h)
    h.api.showPassword()
    h.api.toggleHintVisibility()
    const oldTimer = requireTimer(h)
    const oldResult = requireResult(h)
    source = null

    h.api.generate()
    expect(h.api.result.value).toBeNull()
    expect(h.api.passwordVisible.value).toBe(false)
    expect(h.api.hintVisible.value).toBe(false)
    expect(h.api.copyInFlight.value).toBe(false)
    expect(h.api.errorMessage.value).toBe(RANDOM_ERROR)
    expect(h.api.errorMessage.value).not.toBe(WORDLIST_ERROR)
    expect(h.api.statusMessage.value).toBeNull()
    expect(oldTimer.cleared).toBe(true)
    expect(h.scheduler.active()).toHaveLength(0)
    expect(h.api.result.value).not.toBe(oldResult)

    // 恢复随机源后可重新生成，且旧错误不复活。
    source = createConstantRandomSource(0)
    h.api.generate()
    expect(h.api.result.value).not.toBeNull()
    expect(h.api.errorMessage.value).toBeNull()
  })

  it('词表结构失败（8191 项）清除旧结果并提示固定词表错误，不回退其他模式', () => {
    const base = createSyntheticWordlists()
    let pinyinEntries = base.pinyin.entries
    const dynamicWordlists: VerifiedWordlists = {
      get pinyin() {
        return { ...base.pinyin, entries: pinyinEntries }
      },
      wubi: base.wubi,
    }
    const h = createHarness({ wordlists: dynamicWordlists })
    configureAndGenerate(h)
    h.api.showPassword()
    const oldTimer = requireTimer(h)
    const oldResult = requireResult(h)

    pinyinEntries = base.pinyin.entries.slice(0, 8191)
    h.api.generate()
    expect(h.api.result.value).toBeNull()
    expect(h.api.result.value).not.toBe(oldResult)
    expect(h.api.passwordVisible.value).toBe(false)
    expect(h.api.hintVisible.value).toBe(false)
    expect(h.api.errorMessage.value).toBe(WORDLIST_ERROR)
    expect(h.api.statusMessage.value).toBeNull()
    expect(oldTimer.cleared).toBe(true)
    expect(h.scheduler.active()).toHaveLength(0)
    expect(h.api.lengthRange.value).toBeNull()
  })
})

describe('usePassphrase 双时钟与定时器', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('按两个时钟各自剩余时间的较小值安排定时器（mono 更晚时取 mono 剩余）', () => {
    let wallReads = 0
    let monoReads = 0
    const h = createHarness({
      wallNow: () => {
        wallReads += 1
        return wallReads === 1 ? 0 : 1000
      },
      monoNow: () => {
        monoReads += 1
        return monoReads === 1 ? 0 : 2000
      },
    })
    h.api.generate()
    expect(requireTimer(h).delayMs).toBe(TTL_MS - 2000)
  })

  it('TTL 内操作正常；墙钟回拨、单调钟倒退或任一钟达到 TTL 时立即清除', () => {
    interface Scenario {
      readonly wall: (ttl: number) => number
      readonly mono: (ttl: number) => number
      readonly shouldExpire: boolean
    }
    const scenarios: Scenario[] = [
      { wall: (ttl) => ttl - 1, mono: (ttl) => ttl - 1, shouldExpire: false },
      { wall: (ttl) => ttl, mono: () => 0, shouldExpire: true },
      { wall: () => 0, mono: (ttl) => ttl, shouldExpire: true },
      { wall: () => -1, mono: () => 0, shouldExpire: true },
      { wall: () => 0, mono: () => -1, shouldExpire: true },
    ]

    for (const scenario of scenarios) {
      const h = createHarness()
      configureAndGenerate(h)
      const timer = requireTimer(h)
      h.clock.wall = scenario.wall(TTL_MS)
      h.clock.mono = scenario.mono(TTL_MS)
      h.api.showPassword()

      const expired = scenario.shouldExpire
      expect(h.api.result.value === null).toBe(expired)
      expect(h.api.passwordVisible.value).toBe(!expired)
      expect(h.api.statusMessage.value).toBe(expired ? EXPIRED : null)
      expect(h.api.errorMessage.value).toBeNull()
      expect(timer.cleared).toBe(expired)
      expect(h.scheduler.active()).toHaveLength(expired ? 0 : 1)
    }
  })

  it('所有会接触结果的动作在到期时都会先清理，不显示密码也不写入剪贴板', async () => {
    const actions: Array<{ run(api: UsePassphrase): unknown }> = [
      { run: (api) => api.showPassword() },
      { run: (api) => api.hidePassword() },
      { run: (api) => api.togglePasswordVisibility() },
      { run: (api) => api.toggleHintVisibility() },
      { run: (api) => api.copy() },
      { run: (api) => api.setWordCount(4) },
      { run: (api) => api.applyPreset('balanced') },
    ]

    for (const action of actions) {
      const h = createHarness()
      configureAndGenerate(h)
      h.api.showPassword()
      h.api.toggleHintVisibility()
      const timer = requireTimer(h)
      h.clock.wall = TTL_MS
      h.clock.mono = TTL_MS
      const outcome = action.run(h.api)
      if (outcome instanceof Promise) await outcome

      expect(h.api.result.value).toBeNull()
      expect(h.api.passwordVisible.value).toBe(false)
      expect(h.api.hintVisible.value).toBe(false)
      expect(h.api.statusMessage.value).toBe(EXPIRED)
      expect(h.api.errorMessage.value).toBeNull()
      expect(h.writes).toHaveLength(0)
      expect(timer.cleared).toBe(true)
      expect(h.scheduler.active()).toHaveLength(0)
    }
  })

  it('定时器提前触发时只重排、不提前清除；之后到点触发才清除', () => {
    const h = createHarness()
    configureAndGenerate(h)
    const firstTimer = requireTimer(h)
    expect(firstTimer.delayMs).toBe(TTL_MS)

    h.scheduler.fire(firstTimer)
    expect(h.api.result.value).not.toBeNull()
    expect(h.api.passwordVisible.value).toBe(false)
    expect(h.api.statusMessage.value).toBeNull()
    expect(h.scheduler.active()).toHaveLength(1)
    const secondTimer = requireTimer(h)
    expect(secondTimer.id).not.toBe(firstTimer.id)
    expect(secondTimer.delayMs).toBe(TTL_MS)

    h.clock.wall += TTL_MS
    h.clock.mono += TTL_MS
    h.scheduler.fire(secondTimer)
    expect(h.api.result.value).toBeNull()
    expect(h.api.statusMessage.value).toBe(EXPIRED)
    expect(h.scheduler.active()).toHaveLength(0)
  })

  it('定时器延迟、墙钟前跳与单调时钟暂停（墙钟先到 TTL）时清理，不保留旧结果', () => {
    const scenarios: Array<{ wall: number; mono: number }> = [
      { wall: TTL_MS + 60000, mono: TTL_MS + 500 },
      { wall: TTL_MS, mono: 0 },
      { wall: 0, mono: TTL_MS },
    ]
    for (const scenario of scenarios) {
      const h = createHarness()
      configureAndGenerate(h)
      const timer = requireTimer(h)
      h.clock.wall = scenario.wall
      h.clock.mono = scenario.mono
      h.scheduler.fire(timer)
      expect(h.api.result.value).toBeNull()
      expect(h.api.statusMessage.value).toBe(EXPIRED)
      expect(h.scheduler.active()).toHaveLength(0)
    }
  })

  it('旧定时器回调不能误清新结果，新定时器仍保持活动', () => {
    const h = createHarness()
    configureAndGenerate(h)
    const oldTimer = requireTimer(h)
    h.api.showPassword()

    h.api.generate()
    expect(h.api.result.value).not.toBeNull()
    expect(oldTimer.cleared).toBe(true)
    const newTimer = requireTimer(h)
    expect(newTimer.id).not.toBe(oldTimer.id)

    h.scheduler.invokeRaw(oldTimer)
    expect(h.api.result.value).not.toBeNull()
    expect(h.api.passwordVisible.value).toBe(false)
    expect(newTimer.cleared).toBe(false)
    expect(h.scheduler.active()).toEqual([newTimer])
  })
})

describe('usePassphrase 配置与预设', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('相同值更新不清结果/定时器；非法值、未知字段、非对象与未知预设均拒绝且不破坏状态', () => {
    const h = createHarness()
    configureAndGenerate(h)
    h.api.showPassword()
    const result = requireResult(h)
    const config = { ...h.api.config.value }
    const timer = requireTimer(h)

    expect(h.api.setWordCount(5)).toBe(true)
    expect(h.api.updateConfig({})).toBe(true)
    expect(h.api.setWordCount(2)).toBe(false)
    expect(h.api.setDigitCount(13)).toBe(false)
    expect(h.api.setSymbolCount(0)).toBe(true)
    expect(h.api.setMode('unknown' as Mode)).toBe(false)
    expect(h.api.setSeparator('tab' as Separator)).toBe(false)
    expect(h.api.updateConfig({ extra: 1 } as unknown as Partial<PassphraseConfig>)).toBe(false)
    expect(h.api.updateConfig(null as unknown as Partial<PassphraseConfig>)).toBe(false)
    expect(h.api.applyPreset('unknown' as PresetId)).toBe(false)

    expect(h.api.result.value).toBe(result)
    expect(h.api.config.value).toEqual(config)
    expect(h.api.passwordVisible.value).toBe(true)
    expect(h.api.statusMessage.value).toBeNull()
    expect(h.api.errorMessage.value).toBeNull()
    expect(timer.cleared).toBe(false)
    expect(h.scheduler.active()).toEqual([timer])
  })

  it('合法计数/模式/分隔符变更与 updateConfig 合并会清除结果和定时器且不自动生成', () => {
    const h = createHarness()
    configureAndGenerate(h)
    h.api.showPassword()
    h.api.toggleHintVisibility()
    const timer = requireTimer(h)

    expect(h.api.setWordCount(4)).toBe(true)
    expect(h.api.result.value).toBeNull()
    expect(h.api.passwordVisible.value).toBe(false)
    expect(h.api.hintVisible.value).toBe(false)
    expect(h.api.errorMessage.value).toBeNull()
    expect(h.api.statusMessage.value).toBeNull()
    expect(timer.cleared).toBe(true)
    expect(h.scheduler.active()).toHaveLength(0)
    expect(h.api.config.value).toEqual({
      mode: 'pinyin',
      wordCount: 4,
      digitCount: 6,
      symbolCount: 0,
      separator: 'none',
    })

    h.api.generate()
    const secondTimer = requireTimer(h)
    expect(h.api.result.value).not.toBeNull()
    expect(
      h.api.updateConfig({
        mode: 'wubi',
        digitCount: 2,
        symbolCount: 1,
        separator: 'space',
      }),
    ).toBe(true)
    expect(h.api.result.value).toBeNull()
    expect(secondTimer.cleared).toBe(true)
    expect(h.scheduler.active()).toHaveLength(0)
    expect(h.api.config.value).toEqual({
      mode: 'wubi',
      wordCount: 4,
      digitCount: 2,
      symbolCount: 1,
      separator: 'space',
    })
  })

  it('预设保留当前 mode 与 separator；点击当前已选预设也清结果且不自动生成', () => {
    const h = createHarness()
    expect(h.api.setMode('wubi')).toBe(true)
    expect(h.api.setSeparator('space')).toBe(true)
    expect(h.api.applyPreset('words')).toBe(true)
    expect(h.api.result.value).toBeNull()
    expect(h.api.config.value).toEqual({
      mode: 'wubi',
      wordCount: 7,
      digitCount: 0,
      symbolCount: 0,
      separator: 'space',
    })
    expect(h.scheduler.active()).toHaveLength(0)

    h.api.generate()
    expect(h.api.result.value).not.toBeNull()
    h.api.showPassword()
    const sameConfig = { ...h.api.config.value }
    const timer = requireTimer(h)
    expect(h.api.applyPreset('words')).toBe(true)
    expect(h.api.result.value).toBeNull()
    expect(h.api.passwordVisible.value).toBe(false)
    expect(h.api.errorMessage.value).toBeNull()
    expect(h.api.statusMessage.value).toBeNull()
    expect(h.api.config.value).toEqual(sameConfig)
    expect(timer.cleared).toBe(true)
    expect(h.scheduler.active()).toHaveLength(0)

    expect(h.api.applyPreset('128-plus')).toBe(true)
    expect(h.api.config.value).toEqual({
      mode: 'wubi',
      wordCount: 10,
      digitCount: 0,
      symbolCount: 0,
      separator: 'space',
    })
    expect(h.api.result.value).toBeNull()
  })
})

describe('usePassphrase 复制单飞与旧 Promise', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('copy 只写一次精确密码；Promise 未兑现前显示进行中并禁用再次写入，兑现后才显示已复制', async () => {
    const h = createHarness()
    const result = configureAndGenerate(h)
    const api = h.api

    const first = api.copy()
    expect(h.writes).toHaveLength(1)
    expect(sameText(h.writes[0] ?? '', result.password)).toBe(true)
    expect(api.copyInFlight.value).toBe(true)
    expect(api.statusMessage.value).toBeNull()

    const second = api.copy()
    await second
    expect(h.writes).toHaveLength(1)
    expect(h.pendingCopies).toHaveLength(1)
    expect(api.copyInFlight.value).toBe(true)

    h.resolveCopy()
    await first
    expect(api.copyInFlight.value).toBe(false)
    expect(api.statusMessage.value).toBe(COPY_SUCCESS)
    expect(api.passwordVisible.value).toBe(false)
    expect(api.hintVisible.value).toBe(false)
  })

  it('新一次复制会清空旧“已复制”提示，结算后才重新显示成功', async () => {
    const h = createHarness()
    configureAndGenerate(h)
    h.api.showPassword()
    h.api.hidePassword()

    const first = h.api.copy()
    h.resolveCopy()
    await first
    expect(h.api.statusMessage.value).toBe(COPY_SUCCESS)

    const second = h.api.copy()
    expect(h.writes).toHaveLength(2)
    expect(h.api.statusMessage.value).toBeNull()
    expect(h.api.copyInFlight.value).toBe(true)
    h.resolveCopy()
    await second
    expect(h.api.statusMessage.value).toBe(COPY_SUCCESS)
  })

  it('拒绝时不重试、不自动显示密码、不显示成功，复位单飞后可再次手动复制', async () => {
    const h = createHarness()
    const result = configureAndGenerate(h)

    const first = h.api.copy()
    h.rejectCopy()
    await first
    expect(h.api.copyInFlight.value).toBe(false)
    expect(h.api.statusMessage.value).toBe(COPY_FAILURE)
    expect(h.api.statusMessage.value).not.toContain(result.password)
    expect(h.api.passwordVisible.value).toBe(false)
    expect(h.api.hintVisible.value).toBe(false)
    expect(h.writes).toHaveLength(1)

    const second = h.api.copy()
    expect(h.pendingCopies).toHaveLength(1)
    expect(h.writes).toHaveLength(2)
    expect(h.api.statusMessage.value).toBeNull()
    h.resolveCopy()
    await second
    expect(h.api.statusMessage.value).toBe(COPY_SUCCESS)
  })

  it('同步抛错按失败结算且只调用一次，不自动揭示', async () => {
    let calls = 0
    const throwing: ClipboardWriter = {
      writeText(): Promise<void> {
        calls += 1
        throw new Error('同步异常含秘密')
      },
    }
    const h = createHarness({ clipboard: throwing })
    configureAndGenerate(h)
    await h.api.copy()
    expect(calls).toBe(1)
    expect(h.api.copyInFlight.value).toBe(false)
    expect(h.api.statusMessage.value).toBe(COPY_FAILURE)
    expect(h.api.passwordVisible.value).toBe(false)
    expect(h.api.hintVisible.value).toBe(false)
  })

  it('复制在途时新生成、清除、参数变更或应用预设均不提前复位 copyInFlight，旧 Promise 结束后只复位标志', async () => {
    interface Invalidation {
      run(harness: Harness): void
      expectStatus: string | null
      expectResult: boolean
    }
    const invalidations: Invalidation[] = [
      {
        run: (harness) => harness.api.generate(),
        expectStatus: null,
        expectResult: true,
      },
      {
        run: (harness) => harness.api.clear(),
        expectStatus: CLEARED,
        expectResult: false,
      },
      {
        run: (harness) => {
          expect(harness.api.setWordCount(4)).toBe(true)
        },
        expectStatus: null,
        expectResult: false,
      },
      {
        run: (harness) => {
          expect(harness.api.applyPreset('words')).toBe(true)
        },
        expectStatus: null,
        expectResult: false,
      },
    ]

    for (const invalidation of invalidations) {
      const h = createHarness()
      configureAndGenerate(h)
      const first = h.api.copy()
      invalidation.run(h)

      expect(h.api.copyInFlight.value).toBe(true)
      expect(h.writes).toHaveLength(1)
      expect(h.api.result.value !== null).toBe(invalidation.expectResult)
      expect(h.api.statusMessage.value).toBe(invalidation.expectStatus)

      h.resolveCopy()
      await first
      expect(h.api.copyInFlight.value).toBe(false)
      expect(h.writes).toHaveLength(1)
      expect(h.api.result.value !== null).toBe(invalidation.expectResult)
      expect(h.api.statusMessage.value).toBe(invalidation.expectStatus)
    }
  })

  it('复制在途时 Promise 永不结算则复制锁不因清除、到期、新生成或页面离开而释放', async () => {
    const h = createHarness()
    configureAndGenerate(h)
    void h.api.copy()
    await Promise.resolve()
    expect(h.api.copyInFlight.value).toBe(true)

    h.api.showPassword()
    h.clock.wall = TTL_MS
    h.clock.mono = TTL_MS
    await h.api.copy()
    expect(h.api.result.value).toBeNull()
    expect(h.api.copyInFlight.value).toBe(true)
    expect(h.writes).toHaveLength(1)

    h.api.generate()
    expect(h.api.result.value).not.toBeNull()
    await h.api.copy()
    expect(h.writes).toHaveLength(1)
    expect(h.api.copyInFlight.value).toBe(true)
    expect(h.api.passwordVisible.value).toBe(false)

    h.win.dispatch('pagehide')
    expect(h.api.result.value).toBeNull()
    expect(h.api.copyInFlight.value).toBe(true)
    await h.api.copy()
    expect(h.writes).toHaveLength(1)
  })

  it('结算时仍匹配但已到期则清除结果并提示到期，不显示成功', async () => {
    const h = createHarness()
    configureAndGenerate(h)
    const timer = requireTimer(h)
    const copy = h.api.copy()
    h.clock.wall = TTL_MS
    h.clock.mono = TTL_MS

    h.resolveCopy()
    await copy
    expect(h.api.result.value).toBeNull()
    expect(h.api.copyInFlight.value).toBe(false)
    expect(h.api.statusMessage.value).toBe(EXPIRED)
    expect(timer.cleared).toBe(true)
    expect(h.scheduler.active()).toHaveLength(0)
  })

  it('到期定时器在复制在途时触发只清除结果，不复位 copyInFlight，旧 Promise 结束后提示仍未到期', async () => {
    const h = createHarness()
    configureAndGenerate(h)
    const timer = requireTimer(h)
    const copy = h.api.copy()
    h.clock.wall = TTL_MS
    h.clock.mono = TTL_MS
    h.scheduler.fire(timer)

    expect(h.api.result.value).toBeNull()
    expect(h.api.copyInFlight.value).toBe(true)
    h.resolveCopy()
    await copy
    expect(h.api.copyInFlight.value).toBe(false)
    expect(h.api.statusMessage.value).toBe(EXPIRED)
  })

  it('复制在途时隐藏密码与页面隐藏均不取消写入或提前复位，结算时不自动揭示', async () => {
    const h = createHarness()
    configureAndGenerate(h)
    h.api.showPassword()
    h.api.toggleHintVisibility()
    const copy = h.api.copy()

    h.api.hidePassword()
    h.doc.setVisibility('hidden')
    expect(h.api.result.value).not.toBeNull()
    expect(h.api.passwordVisible.value).toBe(false)
    expect(h.api.hintVisible.value).toBe(false)
    expect(h.api.copyInFlight.value).toBe(true)
    expect(h.writes).toHaveLength(1)

    h.resolveCopy()
    await copy
    expect(h.api.copyInFlight.value).toBe(false)
    expect(h.api.statusMessage.value).toBe(COPY_SUCCESS)
    expect(h.api.passwordVisible.value).toBe(false)
    expect(h.api.hintVisible.value).toBe(false)
    expect(h.api.result.value).not.toBeNull()
  })
})

describe('usePassphrase 页面生命周期与销毁', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('visibilitychange 隐藏立即遮蔽并保留结果/双钟/定时器；到期前恢复仍遮蔽且结果仍在', () => {
    const h = createHarness()
    configureAndGenerate(h)
    h.api.showPassword()
    h.api.toggleHintVisibility()
    const timer = requireTimer(h)

    h.doc.setVisibility('hidden')
    expect(h.api.passwordVisible.value).toBe(false)
    expect(h.api.hintVisible.value).toBe(false)
    expect(h.api.result.value).not.toBeNull()
    expect(timer.cleared).toBe(false)
    expect(h.scheduler.active()).toEqual([timer])

    h.clock.wall = 1000
    h.clock.mono = 1000
    h.doc.setVisibility('visible')
    expect(h.api.result.value).not.toBeNull()
    expect(h.api.passwordVisible.value).toBe(false)
    expect(h.api.hintVisible.value).toBe(false)
    expect(timer.cleared).toBe(false)
    expect(h.scheduler.active()).toEqual([timer])
  })

  it('隐藏不做到期检查；恢复可见时立即检查并按到期清除', () => {
    const h = createHarness()
    configureAndGenerate(h)
    h.api.showPassword()
    const timer = requireTimer(h)
    h.clock.wall = TTL_MS
    h.clock.mono = 0

    h.doc.setVisibility('hidden')
    expect(h.api.result.value).not.toBeNull()
    expect(h.api.passwordVisible.value).toBe(false)
    expect(timer.cleared).toBe(false)

    h.doc.setVisibility('visible')
    expect(h.api.result.value).toBeNull()
    expect(h.api.passwordVisible.value).toBe(false)
    expect(h.api.statusMessage.value).toBe(EXPIRED)
    expect(timer.cleared).toBe(true)
    expect(h.scheduler.active()).toHaveLength(0)
  })

  it('pagehide 清除结果/标志/定时器并令旧回调失效；copyInFlight 不复位', async () => {
    const h = createHarness()
    configureAndGenerate(h)
    h.api.showPassword()
    const timer = requireTimer(h)
    const copy = h.api.copy()
    h.win.dispatch('pagehide')

    expect(h.api.result.value).toBeNull()
    expect(h.api.passwordVisible.value).toBe(false)
    expect(h.api.hintVisible.value).toBe(false)
    expect(h.api.copyInFlight.value).toBe(true)
    expect(timer.cleared).toBe(true)
    expect(h.scheduler.active()).toHaveLength(0)
    expect(h.api.statusMessage.value).toBe(CLEARED)

    h.scheduler.invokeRaw(timer)
    expect(h.api.result.value).toBeNull()

    h.resolveCopy()
    await copy
    expect(h.api.copyInFlight.value).toBe(false)
    expect(h.api.statusMessage.value).toBe(CLEARED)
    expect(h.api.result.value).toBeNull()
  })

  it('pageshow（含 BFCache 恢复）时若结果仍存在立即清除，且不复活旧结果', () => {
    const h = createHarness()
    configureAndGenerate(h)
    h.api.showPassword()
    const timer = requireTimer(h)
    h.win.dispatch('pageshow')
    expect(h.api.result.value).toBeNull()
    expect(h.api.passwordVisible.value).toBe(false)
    expect(h.api.hintVisible.value).toBe(false)
    expect(h.api.statusMessage.value).toBe(CLEARED)
    expect(timer.cleared).toBe(true)
    expect(h.scheduler.active()).toHaveLength(0)

    const second = createHarness()
    configureAndGenerate(second)
    const oldTimer = requireTimer(second)
    second.win.dispatch('pagehide')
    second.win.dispatch('pageshow')
    second.scheduler.invokeRaw(oldTimer)
    expect(second.api.result.value).toBeNull()
    expect(second.api.statusMessage.value).toBe(CLEARED)
    expect(second.scheduler.active()).toHaveLength(0)
  })

  it('dispose 解绑所有监听、清定时器与结果、状态置空且幂等，后续动作不再生效', () => {
    const h = createHarness()
    configureAndGenerate(h)
    h.api.showPassword()
    const timer = requireTimer(h)
    expect(h.doc.listenerCount('visibilitychange')).toBe(1)
    expect(h.win.listenerCount('pagehide')).toBe(1)
    expect(h.win.listenerCount('pageshow')).toBe(1)

    h.api.dispose()
    expect(h.doc.listenerCount('visibilitychange')).toBe(0)
    expect(h.win.listenerCount('pagehide')).toBe(0)
    expect(h.win.listenerCount('pageshow')).toBe(0)
    expect(h.api.result.value).toBeNull()
    expect(h.api.passwordVisible.value).toBe(false)
    expect(h.api.copyInFlight.value).toBe(false)
    expect(h.api.errorMessage.value).toBeNull()
    expect(h.api.statusMessage.value).toBeNull()
    expect(timer.cleared).toBe(true)
    expect(h.scheduler.active()).toHaveLength(0)

    h.api.dispose()
    h.api.generate()
    h.api.showPassword()
    h.api.clear()
    expect(h.api.result.value).toBeNull()
    expect(h.api.passwordVisible.value).toBe(false)
    expect(h.api.statusMessage.value).toBeNull()
    h.doc.setVisibility('hidden')
    h.win.dispatch('pagehide')
    expect(h.api.result.value).toBeNull()
    expect(h.scheduler.active()).toHaveLength(0)
  })
})

describe('usePassphrase Vue 响应式绑定', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('只读 computed 在生成、复制结算与清除时触发视图更新', async () => {
    const h = createHarness()
    const resultChanges: boolean[] = []
    const stopResult = watch(h.api.result, (value) => {
      resultChanges.push(value !== null)
    })

    h.api.generate()
    await nextTick()
    expect(resultChanges).toEqual([true])

    const statusChanges: Array<string | null> = []
    const stopStatus = watch(h.api.statusMessage, (value) => {
      statusChanges.push(value)
    })
    const copy = h.api.copy()
    h.resolveCopy()
    await copy
    await nextTick()
    expect(statusChanges).toEqual([COPY_SUCCESS])

    h.api.clear()
    await nextTick()
    expect(resultChanges).toEqual([true, false])
    stopResult()
    stopStatus()
  })
})
