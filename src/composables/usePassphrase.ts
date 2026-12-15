import { computed, getCurrentScope, onScopeDispose, ref } from 'vue'
import type { ComputedRef } from 'vue'

import { applyPresetToConfig, calculateEntropy, findPreset, validateConfig } from '../core/config'
import { DEFAULT_CONFIG, LOW_ENTROPY_THRESHOLD_BITS, PRESETS, TTL_MS } from '../core/constants'
import { estimateLengthRange, generatePassphrase } from '../core/generator'
import { WordlistStructureError, wordlists as defaultWordlists } from '../core/wordlists'
import type {
  GeneratedPassphrase,
  LengthRange,
  Mode,
  PassphraseConfig,
  PresetId,
  RandomSource,
  Separator,
  VerifiedWordlists,
} from '../core/types'
import { clipboardService } from '../services/clipboard'
import type { ClipboardWriter } from '../services/clipboard'

const WORDLIST_ERROR_MESSAGE = '词表数据无法通过完整性检查，未生成结果'
const RANDOM_SOURCE_ERROR_MESSAGE = '当前浏览器无法提供安全随机数，未生成结果'
const COPY_SUCCESS_MESSAGE = '已复制'
const COPY_FAILURE_MESSAGE = '复制失败，请点击「显示」后手动复制'
const CLEARED_MESSAGE = '结果已清除'
const EXPIRED_MESSAGE = '结果已到期，已清除'

const PATCH_KEYS: ReadonlySet<string> = new Set([
  'mode',
  'wordCount',
  'digitCount',
  'symbolCount',
  'separator',
])

/** 页面可见性监听依赖的最小 document 形状。 */
export interface PassphraseDocumentLike {
  readonly visibilityState: string
  addEventListener(type: string, listener: () => void): void
  removeEventListener(type: string, listener: () => void): void
}

/** pagehide/pageshow 监听依赖的最小 window 形状。 */
export interface PassphraseWindowLike {
  addEventListener(type: string, listener: () => void): void
  removeEventListener(type: string, listener: () => void): void
}

/** 可注入依赖；生产模式全部在动作发生时读取全局对象，测试不通过全局注入。 */
export interface PassphraseDependencies {
  wallNow?: () => number
  monoNow?: () => number
  setTimeout?: (handler: () => void, delayMs: number) => unknown
  clearTimeout?: (handle: unknown) => void
  getRandomSource?: () => RandomSource | null | undefined
  wordlists?: VerifiedWordlists
  clipboard?: ClipboardWriter
  document?: PassphraseDocumentLike | null
  window?: PassphraseWindowLike | null
}

/** usePassphrase 暴露给界面绑定的只读状态与动作。 */
export interface UsePassphrase {
  readonly config: ComputedRef<PassphraseConfig>
  readonly result: ComputedRef<GeneratedPassphrase | null>
  readonly passwordVisible: ComputedRef<boolean>
  readonly hintVisible: ComputedRef<boolean>
  readonly copyInFlight: ComputedRef<boolean>
  readonly errorMessage: ComputedRef<string | null>
  readonly statusMessage: ComputedRef<string | null>
  readonly entropyBits: ComputedRef<number>
  readonly lengthRange: ComputedRef<LengthRange | null>
  readonly activePresetId: ComputedRef<PresetId | null>
  readonly isLowEntropy: ComputedRef<boolean>
  generate(): void
  applyPreset(id: PresetId): boolean
  setMode(mode: Mode): boolean
  setWordCount(value: number): boolean
  setDigitCount(value: number): boolean
  setSymbolCount(value: number): boolean
  setSeparator(separator: Separator): boolean
  updateConfig(patch: Partial<PassphraseConfig>): boolean
  showPassword(): void
  hidePassword(): void
  togglePasswordVisibility(): void
  toggleHintVisibility(): void
  copy(): Promise<void>
  clear(): void
  dispose(): void
}

interface ExpiryState {
  readonly expired: boolean
  readonly remaining: number
}

const EXPIRED_STATE: ExpiryState = Object.freeze({ expired: true, remaining: 0 })

function sameConfig(a: PassphraseConfig, b: PassphraseConfig): boolean {
  return (
    a.mode === b.mode &&
    a.wordCount === b.wordCount &&
    a.digitCount === b.digitCount &&
    a.symbolCount === b.symbolCount &&
    a.separator === b.separator
  )
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function resolveDocument(
  injected: PassphraseDocumentLike | null | undefined,
): PassphraseDocumentLike | null {
  if (injected !== undefined) return injected
  if (typeof document === 'undefined') return null
  return document
}

function resolveWindow(
  injected: PassphraseWindowLike | null | undefined,
): PassphraseWindowLike | null {
  if (injected !== undefined) return injected
  if (typeof window === 'undefined') return null
  return window
}

/**
 * 纯状态机控制器：不依赖 Vue，不访问真实 DOM/存储/剪贴板；
 * 生产默认值与测试注入均通过显式依赖传入。秘密副本只存于 currentResult。
 */
class PassphraseController {
  private readonly deps: PassphraseDependencies
  private readonly onChange: () => void
  private readonly wordlists: VerifiedWordlists
  private readonly clipboard: ClipboardWriter
  private readonly documentTarget: PassphraseDocumentLike | null
  private readonly windowTarget: PassphraseWindowLike | null

  private currentConfig: PassphraseConfig
  private currentResult: GeneratedPassphrase | null = null
  private currentPasswordVisible = false
  private currentHintVisible = false
  private currentCopyInFlight = false
  private currentErrorMessage: string | null = null
  private currentStatusMessage: string | null = null
  private wallStart: number | null = null
  private monoStart: number | null = null
  private generationId = 0
  private timerHandle: unknown = null
  private timerPending = false
  private timerToken = 0
  private disposed = false

  constructor(deps: PassphraseDependencies, onChange: () => void) {
    this.deps = deps
    this.onChange = onChange
    this.currentConfig = validateConfig(DEFAULT_CONFIG)
    this.wordlists = deps.wordlists === undefined ? defaultWordlists : deps.wordlists
    this.clipboard = deps.clipboard === undefined ? clipboardService : deps.clipboard
    this.documentTarget = resolveDocument(deps.document)
    this.windowTarget = resolveWindow(deps.window)
    this.bindLifecycle()
  }

  get config(): PassphraseConfig {
    return this.currentConfig
  }

  get result(): GeneratedPassphrase | null {
    return this.currentResult
  }

  get passwordVisible(): boolean {
    return this.currentPasswordVisible
  }

  get hintVisible(): boolean {
    return this.currentHintVisible
  }

  get copyInFlight(): boolean {
    return this.currentCopyInFlight
  }

  get errorMessage(): string | null {
    return this.currentErrorMessage
  }

  get statusMessage(): string | null {
    return this.currentStatusMessage
  }

  get entropyBits(): number {
    return calculateEntropy(this.currentConfig)
  }

  get lengthRange(): LengthRange | null {
    try {
      return estimateLengthRange(this.currentConfig, this.wordlists)
    } catch {
      return null
    }
  }

  get activePresetId(): PresetId | null {
    const current = this.currentConfig
    const preset = PRESETS.find(
      (candidate) =>
        candidate.wordCount === current.wordCount &&
        candidate.digitCount === current.digitCount &&
        candidate.symbolCount === current.symbolCount,
    )
    return preset === undefined ? null : preset.id
  }

  get isLowEntropy(): boolean {
    return this.entropyBits < LOW_ENTROPY_THRESHOLD_BITS
  }

  generate(): void {
    if (this.disposed) return

    // 生成前先失效旧结果与定时器，复制在途状态不复位。
    this.clearResultState()
    this.currentErrorMessage = null
    this.currentStatusMessage = null

    try {
      const source = this.readRandomSource()
      if (source === null || source === undefined) {
        throw new Error('安全随机源不可用')
      }
      const produced = generatePassphrase(this.currentConfig, this.wordlists, source)
      this.currentResult = produced
      this.currentPasswordVisible = false
      this.currentHintVisible = false
      this.currentErrorMessage = null
      this.currentStatusMessage = null
      this.wallStart = this.readWallNow()
      this.monoStart = this.readMonoNow()
      this.scheduleExpiryTimer()
    } catch (error) {
      this.clearResultState()
      this.currentErrorMessage =
        error instanceof WordlistStructureError
          ? WORDLIST_ERROR_MESSAGE
          : RANDOM_SOURCE_ERROR_MESSAGE
      this.currentStatusMessage = null
    }

    this.notify()
  }

  applyPreset(id: PresetId): boolean {
    if (this.disposed) return false
    const preset = findPreset(id)
    if (preset === undefined) return false
    let next: PassphraseConfig
    try {
      next = applyPresetToConfig(this.currentConfig, preset)
    } catch {
      return false
    }
    return this.commitConfigChange(next, true)
  }

  setMode(mode: Mode): boolean {
    return this.setConfigField('mode', mode)
  }

  setWordCount(value: number): boolean {
    return this.setConfigField('wordCount', value)
  }

  setDigitCount(value: number): boolean {
    return this.setConfigField('digitCount', value)
  }

  setSymbolCount(value: number): boolean {
    return this.setConfigField('symbolCount', value)
  }

  setSeparator(separator: Separator): boolean {
    return this.setConfigField('separator', separator)
  }

  updateConfig(patch: Partial<PassphraseConfig>): boolean {
    if (this.disposed) return false
    if (!isPlainObject(patch)) return false
    for (const key of Reflect.ownKeys(patch)) {
      if (typeof key !== 'string' || !PATCH_KEYS.has(key)) return false
    }

    let next: PassphraseConfig
    try {
      next = validateConfig({ ...this.currentConfig, ...patch })
    } catch {
      return false
    }
    return this.commitConfigChange(next, false)
  }

  showPassword(): void {
    if (this.disposed) return
    if (this.reviewExpiry()) {
      this.notify()
      return
    }
    if (this.currentResult === null || this.currentPasswordVisible) return
    this.currentPasswordVisible = true
    this.notify()
  }

  hidePassword(): void {
    if (this.disposed) return
    if (this.reviewExpiry()) {
      this.notify()
      return
    }
    if (this.currentResult === null || !this.currentPasswordVisible) return
    this.currentPasswordVisible = false
    this.notify()
  }

  togglePasswordVisibility(): void {
    if (this.disposed) return
    if (this.reviewExpiry()) {
      this.notify()
      return
    }
    if (this.currentResult === null) return
    this.currentPasswordVisible = !this.currentPasswordVisible
    this.notify()
  }

  toggleHintVisibility(): void {
    if (this.disposed) return
    if (this.reviewExpiry()) {
      this.notify()
      return
    }
    if (this.currentResult === null) return
    this.currentHintVisible = !this.currentHintVisible
    this.notify()
  }

  copy(): Promise<void> {
    if (this.disposed) return Promise.resolve()

    // 复制前同样先做到期检查；即使已有写入在途，也要检查过期。
    if (this.reviewExpiry()) {
      this.notify()
      return Promise.resolve()
    }
    if (this.currentResult === null || this.currentCopyInFlight) {
      return Promise.resolve()
    }

    const result = this.currentResult
    const generation = this.generationId
    this.currentCopyInFlight = true
    this.currentStatusMessage = null
    this.notify()
    return this.writeToClipboard(result.password, generation)
  }

  clear(): void {
    if (this.disposed) return
    this.clearResultState()
    this.currentErrorMessage = null
    this.currentStatusMessage = CLEARED_MESSAGE
    this.notify()
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.unbindLifecycle()
    this.clearResultState()
    this.currentErrorMessage = null
    this.currentStatusMessage = null
    this.notify()
  }

  private async writeToClipboard(password: string, generation: number): Promise<void> {
    let succeeded = false
    try {
      await this.clipboard.writeText(password)
      succeeded = true
    } catch {
      succeeded = false
    }
    this.finishCopy(generation, succeeded)
  }

  /** 复制结算：只复位单飞标志；仅在 generation 匹配、结果仍在且未到期时更新提示。 */
  private finishCopy(generation: number, succeeded: boolean): void {
    this.currentCopyInFlight = false
    if (!this.disposed && generation === this.generationId && this.currentResult !== null) {
      const state = this.getExpiryState()
      if (state.expired) {
        this.expireCurrentResult()
      } else {
        this.currentStatusMessage = succeeded ? COPY_SUCCESS_MESSAGE : COPY_FAILURE_MESSAGE
      }
    }
    this.notify()
  }

  private setConfigField(field: keyof PassphraseConfig, value: unknown): boolean {
    if (this.disposed) return false
    let next: PassphraseConfig
    try {
      const candidate: Record<string, unknown> = { ...this.currentConfig }
      candidate[field] = value
      next = validateConfig(candidate)
    } catch {
      return false
    }
    return this.commitConfigChange(next, false)
  }

  /**
   * 提交已校验的新配置。相同值且非预设点击时只做到期检查、不失效结果；
   * 其余合法变化（包括点击当前已选预设）先失效旧结果与定时器并不自动生成。
   */
  private commitConfigChange(next: PassphraseConfig, forceInvalidate: boolean): boolean {
    if (!forceInvalidate && sameConfig(this.currentConfig, next)) {
      if (this.reviewExpiry()) this.notify()
      return true
    }

    const expired = this.reviewExpiry()
    if (!expired) {
      this.clearResultState()
      this.currentErrorMessage = null
      this.currentStatusMessage = null
    } else {
      // 到期路径已经清除旧结果并保留“已到期”提示。
      this.currentErrorMessage = null
    }
    this.currentConfig = next
    this.notify()
    return true
  }

  private reviewExpiry(): boolean {
    if (this.currentResult === null) return false
    const state = this.getExpiryState()
    if (!state.expired) return false
    this.expireCurrentResult()
    return true
  }

  private expireCurrentResult(): void {
    this.clearResultState()
    this.currentErrorMessage = null
    this.currentStatusMessage = EXPIRED_MESSAGE
  }

  /** 清除结果、可见标志、双钟起点、定时器并递增 generationId；不改 copyInFlight。 */
  private clearResultState(): void {
    this.clearExpiryTimer()
    this.currentResult = null
    this.currentPasswordVisible = false
    this.currentHintVisible = false
    this.wallStart = null
    this.monoStart = null
    this.generationId += 1
  }

  private getExpiryState(): ExpiryState {
    if (this.currentResult === null || this.wallStart === null || this.monoStart === null) {
      return EXPIRED_STATE
    }

    let wallElapsed: number
    let monoElapsed: number
    try {
      wallElapsed = this.readWallNow() - this.wallStart
      monoElapsed = this.readMonoNow() - this.monoStart
    } catch {
      return EXPIRED_STATE
    }

    const expired =
      !Number.isFinite(wallElapsed) ||
      !Number.isFinite(monoElapsed) ||
      wallElapsed < 0 ||
      wallElapsed >= TTL_MS ||
      monoElapsed < 0 ||
      monoElapsed >= TTL_MS
    if (expired) return EXPIRED_STATE
    return {
      expired: false,
      remaining: Math.min(TTL_MS - wallElapsed, TTL_MS - monoElapsed),
    }
  }

  private clearExpiryTimer(): void {
    this.timerToken += 1
    if (!this.timerPending) return
    const handle = this.timerHandle
    this.timerPending = false
    this.timerHandle = null
    this.cancelTimer(handle)
  }

  private scheduleExpiryTimer(): void {
    this.clearExpiryTimer()
    if (this.currentResult === null) return
    const state = this.getExpiryState()
    if (state.expired) {
      this.expireCurrentResult()
      return
    }

    const token = this.timerToken
    const generation = this.generationId
    this.timerPending = true
    this.timerHandle = this.scheduleTimer(() => {
      this.handleExpiryTimer(token, generation)
    }, state.remaining)
  }

  private handleExpiryTimer(token: number, generation: number): void {
    if (
      this.disposed ||
      generation !== this.generationId ||
      token !== this.timerToken ||
      !this.timerPending
    ) {
      return
    }
    this.timerPending = false
    this.timerHandle = null
    if (this.currentResult === null) return

    const state = this.getExpiryState()
    if (state.expired) {
      this.expireCurrentResult()
    } else {
      // 提前触发：按剩余较小值重排，不能仅凭触发就清除。
      this.scheduleExpiryTimer()
    }
    this.notify()
  }

  private readRandomSource(): RandomSource | null | undefined {
    if (this.deps.getRandomSource !== undefined) return this.deps.getRandomSource()
    return globalThis.crypto
  }

  private readWallNow(): number {
    return this.deps.wallNow === undefined ? Date.now() : this.deps.wallNow()
  }

  private readMonoNow(): number {
    return this.deps.monoNow === undefined ? performance.now() : this.deps.monoNow()
  }

  private scheduleTimer(handler: () => void, delayMs: number): unknown {
    if (this.deps.setTimeout !== undefined) return this.deps.setTimeout(handler, delayMs)
    return globalThis.setTimeout(handler, delayMs)
  }

  private cancelTimer(handle: unknown): void {
    if (this.deps.clearTimeout !== undefined) {
      this.deps.clearTimeout(handle)
      return
    }
    const clear = globalThis.clearTimeout as unknown as (value: unknown) => void
    clear(handle)
  }

  private bindLifecycle(): void {
    this.documentTarget?.addEventListener('visibilitychange', this.handleVisibilityChange)
    this.windowTarget?.addEventListener('pagehide', this.handlePageHide)
    this.windowTarget?.addEventListener('pageshow', this.handlePageShow)
  }

  private unbindLifecycle(): void {
    this.documentTarget?.removeEventListener('visibilitychange', this.handleVisibilityChange)
    this.windowTarget?.removeEventListener('pagehide', this.handlePageHide)
    this.windowTarget?.removeEventListener('pageshow', this.handlePageShow)
  }

  private readonly handleVisibilityChange = (): void => {
    if (this.disposed) return
    const target = this.documentTarget
    if (target === null) return
    const visibility = target.visibilityState
    if (visibility === 'hidden') {
      this.currentPasswordVisible = false
      this.currentHintVisible = false
      this.notify()
      return
    }
    if (visibility !== 'visible') return

    this.currentPasswordVisible = false
    this.currentHintVisible = false
    this.reviewExpiry()
    this.notify()
  }

  private readonly handlePageHide = (): void => {
    if (this.disposed) return
    const hadResult = this.currentResult !== null
    this.clearResultState()
    if (hadResult) {
      this.currentErrorMessage = null
      this.currentStatusMessage = CLEARED_MESSAGE
    }
    this.notify()
  }

  private readonly handlePageShow = (): void => {
    if (this.disposed) return
    if (this.currentResult === null) return
    this.clearResultState()
    this.currentErrorMessage = null
    this.currentStatusMessage = CLEARED_MESSAGE
    this.notify()
  }

  private notify(): void {
    this.onChange()
  }
}

/**
 * 组合式入口：S3 直接调用 `usePassphrase()` 获得只读响应式状态与动作。
 * 控制器持有唯一结果状态；本函数只负责把版本变化映射为 Vue computed。
 */
export function usePassphrase(dependencies: PassphraseDependencies = {}): UsePassphrase {
  const version = ref(0)
  const controller = new PassphraseController(dependencies, () => {
    version.value += 1
  })

  const track = <T>(read: (version: number) => T): ComputedRef<T> =>
    computed(() => {
      // 将版本号作为参数读取，确保控制器每次变更都会让派生 computed 失效并重算；
      // read 回调忽略该参数。
      return read(version.value)
    })

  const api: UsePassphrase = {
    config: track(() => controller.config),
    result: track(() => controller.result),
    passwordVisible: track(() => controller.passwordVisible),
    hintVisible: track(() => controller.hintVisible),
    copyInFlight: track(() => controller.copyInFlight),
    errorMessage: track(() => controller.errorMessage),
    statusMessage: track(() => controller.statusMessage),
    entropyBits: track(() => controller.entropyBits),
    lengthRange: track(() => controller.lengthRange),
    activePresetId: track(() => controller.activePresetId),
    isLowEntropy: track(() => controller.isLowEntropy),
    generate: () => controller.generate(),
    applyPreset: (id) => controller.applyPreset(id),
    setMode: (mode) => controller.setMode(mode),
    setWordCount: (value) => controller.setWordCount(value),
    setDigitCount: (value) => controller.setDigitCount(value),
    setSymbolCount: (value) => controller.setSymbolCount(value),
    setSeparator: (separator) => controller.setSeparator(separator),
    updateConfig: (patch) => controller.updateConfig(patch),
    showPassword: () => controller.showPassword(),
    hidePassword: () => controller.hidePassword(),
    togglePasswordVisibility: () => controller.togglePasswordVisibility(),
    toggleHintVisibility: () => controller.toggleHintVisibility(),
    copy: () => controller.copy(),
    clear: () => controller.clear(),
    dispose: () => controller.dispose(),
  }

  if (getCurrentScope() !== undefined) {
    onScopeDispose(() => controller.dispose())
  }

  return api
}
