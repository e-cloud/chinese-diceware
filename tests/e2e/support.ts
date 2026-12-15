// E2E 共用辅助：路径/URL、结果区操作、网络与事件取证、存储与剪贴板调用监测。
import { expect, type Page, type TestInfo } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const DIST_DIR = resolve(PROJECT_ROOT, 'dist')
export const HTML_PATH = resolve(DIST_DIR, 'chinese-diceware.html')
export const INDEX_PATH = resolve(DIST_DIR, 'index.html')
export const REPORT_PATH = resolve(PROJECT_ROOT, 'reports', 'release-candidate.json')

export const HTML_FILE_URL = pathToFileURL(HTML_PATH).href
export const INDEX_FILE_URL = pathToFileURL(INDEX_PATH).href
export const BASE_URL = 'http://127.0.0.1:4173'
export const HTML_HTTP_URL = `${BASE_URL}/chinese-diceware.html`
export const INDEX_HTTP_URL = `${BASE_URL}/index.html`

// 与 src/core/constants.ts 的默认均衡预设一致。
export const DEFAULT_WORD_COUNT = 5
export const DEFAULT_DIGIT_COUNT = 6
export const DEFAULT_SYMBOL_COUNT = 0
export const SYMBOL_ALPHABET_SIZE = 32
export const DIGIT_ALPHABET_SIZE = 10
export const WORD_ENTROPY_BITS = 13
export const TTL_MS = 300_000
export const LOW_ENTROPY_THRESHOLD_BITS = 75

export const PLACEHOLDER = '••••••••••••'
export const COPY_SUCCESS_TEXT = '已复制'
export const COPY_FAILURE_TEXT = '复制失败，请点击「显示」后手动复制'
export const CLEARED_TEXT = '结果已清除'
export const EXPIRED_TEXT = '结果已到期，已清除'

export function expectedEntropyBits(config: {
  wordCount: number
  digitCount: number
  symbolCount: number
}): number {
  return (
    config.wordCount * WORD_ENTROPY_BITS +
    config.digitCount * Math.log2(DIGIT_ALPHABET_SIZE) +
    config.symbolCount * Math.log2(SYMBOL_ALPHABET_SIZE)
  )
}

export function formatEntropy(bits: number): string {
  return `${bits.toFixed(1)} bit`
}

export function resultSection(page: Page) {
  return page.locator('section[aria-labelledby="result-heading"]')
}

export function configSection(page: Page) {
  return page.locator('section[aria-labelledby="config-heading"]')
}

export function passwordSpan(page: Page) {
  return resultSection(page).locator('span.whitespace-pre-wrap')
}

export function placeholderSpan(page: Page) {
  return resultSection(page).locator('span.select-none')
}

export function memoryHint(page: Page) {
  return page.locator('#memory-hint')
}

export function statusRegion(page: Page) {
  // <output> 元素也隐式具有 status 角色，这里限定到应用的状态提示容器。
  return page.locator('div[role="status"]')
}

export function generateButton(page: Page) {
  return page.getByRole('button', { name: /^(生成密码短语|重新生成)$/ })
}

export function showButton(page: Page) {
  return page.getByRole('button', { name: '显示', exact: true })
}

export function hideButton(page: Page) {
  return page.getByRole('button', { name: '隐藏', exact: true })
}

export function copyButtonNamePattern(): RegExp {
  return /^(复制|正在复制…)$/
}

export function copyButton(page: Page) {
  return page.getByRole('button', { name: copyButtonNamePattern() })
}

export function clearButton(page: Page) {
  return page.getByRole('button', { name: '清除', exact: true })
}

/** 生成一次；无论当前按钮是“生成密码短语”还是“重新生成”，等待结果区出现。 */
export async function generatePassphrase(page: Page): Promise<void> {
  const button = generateButton(page)
  await expect(button).toBeEnabled()
  await button.click()
  await expect(resultSection(page)).toBeVisible()
}

/** 通过“显示”按钮揭示密码并返回原始文本；调用方不得把返回值写入日志或断言消息。 */
export async function revealPassword(page: Page): Promise<string> {
  const button = showButton(page)
  await button.click()
  const span = passwordSpan(page)
  await span.waitFor({ state: 'visible' })
  const password = (await span.textContent()) ?? ''
  if (password.length === 0) throw new Error('显示后密码为空')
  return password
}

/** 点击“隐藏”，等待占位符出现。 */
export async function hidePassword(page: Page): Promise<void> {
  const button = hideButton(page)
  await button.click()
  await placeholderSpan(page).waitFor({ state: 'visible' })
}

/** 判断 DOM 序列化结果、属性或表单值是否包含给定文本；只返回布尔值。 */
export function domContainsText(page: Page, text: string): Promise<boolean> {
  return page.evaluate((secret) => {
    if (secret.length === 0) return true
    if (document.documentElement.outerHTML.includes(secret)) return true
    for (const element of Array.from(document.querySelectorAll('*'))) {
      for (const attribute of Array.from(element.attributes)) {
        if (attribute.value.includes(secret)) return true
      }
    }
    for (const field of Array.from(
      document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea'),
    )) {
      if (field.value.includes(secret)) return true
    }
    return false
  }, text)
}

export interface ResultMetrics {
  length: number
  entropyText: string
}

export async function readResultMetrics(page: Page): Promise<ResultMetrics> {
  const texts = await resultSection(page).evaluate((section) => {
    const entries = Array.from(section.querySelectorAll('dt')).map((term) => ({
      label: term.textContent?.trim() ?? '',
      value: term.nextElementSibling?.textContent?.trim() ?? '',
    }))
    return {
      length: entries.find((entry) => entry.label === '字符长度')?.value ?? '',
      entropy: entries.find((entry) => entry.label === '生成时熵')?.value ?? '',
    }
  })
  const lengthMatch = /^(\d+)\s*字符$/.exec(texts.length)
  const entropyMatch = /(\d+(?:\.\d+)?\s*bit)/.exec(texts.entropy)
  if (lengthMatch?.[1] === undefined || entropyMatch?.[1] === undefined) {
    throw new Error('结果区缺少字符长度或熵显示')
  }
  return { length: Number(lengthMatch[1]), entropyText: entropyMatch[1] }
}

export interface ConfigMetrics {
  entropyText: string
  lengthText: string
}

export async function readConfigMetrics(page: Page): Promise<ConfigMetrics> {
  const texts = await configSection(page).evaluate((section) => {
    const entries = Array.from(section.querySelectorAll('dt')).map((term) => ({
      label: term.textContent?.trim() ?? '',
      value: term.nextElementSibling?.textContent?.trim() ?? '',
    }))
    return {
      entropy: entries.find((entry) => entry.label === '理论随机熵')?.value ?? '',
      length: entries.find((entry) => entry.label === '预计长度')?.value ?? '',
    }
  })
  const entropyMatch = /(\d+(?:\.\d+)?\s*bit)/.exec(texts.entropy)
  const lengthMatch = /(\d+\s*[–-]\s*\d+\s*字符)/.exec(texts.length)
  if (entropyMatch?.[1] === undefined || lengthMatch?.[1] === undefined) {
    throw new Error('参数区缺少熵或预计长度显示')
  }
  return { entropyText: entropyMatch[1], lengthText: lengthMatch[1] }
}

/** 选择预设或步进器前断言按钮可操作。 */
export async function clickNamedButton(page: Page, name: string): Promise<void> {
  const button = page.getByRole('button', { name, exact: true })
  await expect(button).toBeEnabled()
  await button.click()
}

export async function clickPreset(page: Page, label: string): Promise<void> {
  await clickNamedButton(page, label)
}

export async function clickMode(page: Page, label: '拼音编码' | '五笔编码'): Promise<void> {
  await clickNamedButton(page, label)
}

export async function clickSeparator(page: Page, label: '无' | '连字符' | '空格'): Promise<void> {
  await clickNamedButton(page, label)
}

/** 通过步进器把某个数量调到目标值（用于构造最大/最小配置）。 */
export async function setCountWithStepper(
  page: Page,
  label: '随机词语' | '随机数字' | '随机符号',
  target: number,
): Promise<void> {
  const decrease = page.getByRole('button', { name: `减少${label}数量`, exact: true })
  const increase = page.getByRole('button', { name: `增加${label}数量`, exact: true })
  const output = page.locator(`output[aria-label="${label}当前数量"]`)
  const currentText = await output.textContent()
  let current = Number(currentText ?? 'NaN')
  if (!Number.isInteger(current)) throw new Error(`无法读取步进器当前值：${label}`)
  while (current > target) {
    if (await decrease.isDisabled()) throw new Error(`步进器无法继续减少：${label}`)
    await decrease.click()
    current -= 1
  }
  while (current < target) {
    if (await increase.isDisabled()) throw new Error(`步进器无法继续增加：${label}`)
    await increase.click()
    current += 1
  }
  await expect(output).toHaveText(String(target))
}

/** 等待复制写入成功或失败结算完成，并返回无障碍状态区文本。 */
export async function waitForCopyOutcome(page: Page): Promise<string> {
  await expect
    .poll(
      async () => {
        const statusText = await statusRegion(page).innerText()
        const button = copyButton(page)
        if ((await button.count()) === 0) return false
        const enabled = await button.isEnabled()
        return enabled && (statusText === COPY_SUCCESS_TEXT || statusText === COPY_FAILURE_TEXT)
      },
      { message: '复制操作应在超时前完成并给出成功或失败提示', timeout: 10_000 },
    )
    .toBe(true)
  return (await statusRegion(page).innerText()).trim()
}

export interface CspViolationRecord {
  effectiveDirective: string
  violatedDirective: string
  blockedURI: string
  disposition: string
}

export interface FailedRequestRecord {
  url: string
  errorText: string
}

export interface PageDiagnostics {
  requests: string[]
  failedRequests: FailedRequestRecord[]
  consoleErrors: string[]
  pageErrors: string[]
}

/**
 * 必须在首次导航前调用：收集请求、失败连接、控制台错误、页面异常、CSP 违规与 pageshow 事件。
 * 只记录非秘密的结构化信息，不记录请求体/响应体/页面文本，也不截图。
 */
export async function attachPageDiagnostics(page: Page): Promise<PageDiagnostics> {
  const diagnostics: PageDiagnostics = {
    requests: [],
    failedRequests: [],
    consoleErrors: [],
    pageErrors: [],
  }
  page.on('request', (request) => {
    diagnostics.requests.push(request.url())
  })
  page.on('requestfailed', (request) => {
    diagnostics.failedRequests.push({
      url: request.url(),
      errorText: request.failure()?.errorText ?? 'unknown',
    })
  })
  page.on('console', (message) => {
    if (message.type() === 'error') diagnostics.consoleErrors.push(message.text())
  })
  page.on('pageerror', (error) => {
    diagnostics.pageErrors.push(error.message)
  })
  await page.addInitScript(() => {
    const state = window as unknown as {
      __e2eCspViolations?: CspViolationRecord[]
      __e2ePageshowEvents?: { persisted: boolean; type: string }[]
    }
    state.__e2eCspViolations = []
    state.__e2ePageshowEvents = []
    document.addEventListener('securitypolicyviolation', (event) => {
      const violation = event as SecurityPolicyViolationEvent
      state.__e2eCspViolations?.push({
        effectiveDirective: violation.effectiveDirective,
        violatedDirective: violation.violatedDirective,
        blockedURI: violation.blockedURI,
        disposition: violation.disposition,
      })
    })
    window.addEventListener('pageshow', (event) => {
      state.__e2ePageshowEvents?.push({ persisted: event.persisted, type: event.type })
    })
  })
  return diagnostics
}

export async function readCspViolations(page: Page): Promise<CspViolationRecord[]> {
  const result = await page.evaluate(() => {
    const state = window as unknown as { __e2eCspViolations?: CspViolationRecord[] }
    return state.__e2eCspViolations === undefined ? null : state.__e2eCspViolations
  })
  if (result === null) throw new Error('CSP 违规监听脚本未注入或未运行')
  return result
}

export async function readPageshowEvents(
  page: Page,
): Promise<{ persisted: boolean; type: string }[]> {
  const result = await page.evaluate(() => {
    const state = window as unknown as {
      __e2ePageshowEvents?: { persisted: boolean; type: string }[]
    }
    return state.__e2ePageshowEvents === undefined ? null : state.__e2ePageshowEvents
  })
  if (result === null) throw new Error('pageshow 监听脚本未注入或未运行')
  return result
}

export interface NavigationInfo {
  type: string | null
  notRestoredReasons: unknown
}

export async function readNavigationInfo(page: Page): Promise<NavigationInfo> {
  return page.evaluate(() => {
    const entry = performance.getEntriesByType('navigation')[0] as
      PerformanceNavigationTiming | undefined
    const record = entry as unknown as { type?: string; notRestoredReasons?: unknown } | undefined
    let reasons: unknown = null
    if (record !== undefined && 'notRestoredReasons' in record) {
      try {
        reasons =
          record.notRestoredReasons === undefined
            ? null
            : (JSON.parse(JSON.stringify(record.notRestoredReasons)) as unknown)
      } catch {
        reasons = null
      }
    }
    return { type: record?.type ?? null, notRestoredReasons: reasons }
  })
}

/**
 * 正向页面的网络/错误断言：除允许的主文档 URL 外零请求、零失败连接、零页面异常、
 * 零 CSP 违规、默认零控制台错误。
 */
export async function expectCleanNetwork(
  page: Page,
  diagnostics: PageDiagnostics,
  allowedDocumentUrls: readonly string[],
  options: { allowConsoleErrors?: boolean } = {},
): Promise<void> {
  const unexpectedRequests = diagnostics.requests.filter(
    (url) => !allowedDocumentUrls.includes(url),
  )
  const violations = await readCspViolations(page)
  expect(unexpectedRequests, '除主文档外不应产生网络请求').toEqual([])
  expect(diagnostics.failedRequests, '不应出现失败连接').toEqual([])
  expect(diagnostics.pageErrors, '不应出现页面异常').toEqual([])
  expect(violations, '不应出现 CSP 违规').toEqual([])
  if (options.allowConsoleErrors !== true) {
    expect(diagnostics.consoleErrors, '不应出现控制台错误').toEqual([])
  }
}

export type InstrumentationKind =
  'storage' | 'cookie' | 'indexedDB' | 'cache' | 'serviceWorker' | 'clipboard'

export interface InstrumentationState {
  ops: Record<InstrumentationKind, string[]>
  errors: string[]
  unavailable: string[]
}

/**
 * 必须在首次导航前调用：包装写入类 API 以记录应用是否尝试写入存储或操作剪贴板。
 * 不吞掉包装异常：包装失败会进入 errors，测试会断言其为空。
 */
export async function installBrowserInstrumentation(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const state = {
      ops: {
        storage: [] as string[],
        cookie: [] as string[],
        indexedDB: [] as string[],
        cache: [] as string[],
        serviceWorker: [] as string[],
        clipboard: [] as string[],
      },
      errors: [] as string[],
      unavailable: [] as string[],
    }
    const target = window as unknown as { __e2eInstrumentation?: typeof state }
    target.__e2eInstrumentation = state

    const record = (kind: keyof typeof state.ops, name: string): void => {
      state.ops[kind].push(name)
    }

    const wrap = (
      proto: object | undefined | null,
      method: string,
      kind: keyof typeof state.ops,
    ): void => {
      if (proto === undefined || proto === null) return
      const source = proto as unknown as Record<string, unknown>
      const original = source[method]
      if (typeof original !== 'function') {
        state.errors.push(`missing:${kind}.${method}`)
        return
      }
      const wrapped = function (this: unknown, ...args: unknown[]): unknown {
        record(kind, method)
        return Reflect.apply(original as (...input: unknown[]) => unknown, this, args)
      }
      try {
        Object.defineProperty(proto, method, {
          value: wrapped,
          configurable: true,
          writable: true,
        })
      } catch {
        state.errors.push(`wrap-failed:${kind}.${method}`)
      }
    }

    if (typeof Storage === 'undefined') {
      state.unavailable.push('Storage')
    } else {
      for (const method of ['setItem', 'removeItem', 'clear']) {
        wrap(Storage.prototype, method, 'storage')
      }
    }

    if (typeof Document === 'undefined') {
      state.unavailable.push('Document.cookie')
    } else {
      const descriptor = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie')
      if (descriptor?.get === undefined || descriptor.set === undefined) {
        state.errors.push('missing:cookie.descriptor')
      } else {
        const originalGet = descriptor.get
        const originalSet = descriptor.set
        try {
          Object.defineProperty(Document.prototype, 'cookie', {
            configurable: descriptor.configurable ?? true,
            enumerable: descriptor.enumerable ?? true,
            get(this: Document): string {
              return Reflect.apply(originalGet, this, []) as string
            },
            set(this: Document, value: string): void {
              record('cookie', 'set')
              Reflect.apply(originalSet, this, [value])
            },
          })
        } catch {
          state.errors.push('wrap-failed:cookie')
        }
      }
    }

    if (typeof IDBFactory === 'undefined') {
      state.unavailable.push('IDBFactory')
    } else {
      wrap(IDBFactory.prototype, 'open', 'indexedDB')
      wrap(IDBFactory.prototype, 'deleteDatabase', 'indexedDB')
    }

    if (typeof CacheStorage === 'undefined') {
      state.unavailable.push('CacheStorage')
    } else {
      wrap(CacheStorage.prototype, 'open', 'cache')
      wrap(CacheStorage.prototype, 'delete', 'cache')
    }
    if (typeof Cache === 'undefined') {
      state.unavailable.push('Cache')
    } else {
      wrap(Cache.prototype, 'put', 'cache')
      wrap(Cache.prototype, 'add', 'cache')
      wrap(Cache.prototype, 'addAll', 'cache')
      wrap(Cache.prototype, 'delete', 'cache')
    }

    if (typeof ServiceWorkerContainer === 'undefined') {
      state.unavailable.push('ServiceWorkerContainer')
    } else {
      wrap(ServiceWorkerContainer.prototype, 'register', 'serviceWorker')
    }

    if (typeof Clipboard === 'undefined') {
      state.unavailable.push('Clipboard')
    } else {
      wrap(Clipboard.prototype, 'readText', 'clipboard')
      wrap(Clipboard.prototype, 'writeText', 'clipboard')
      wrap(Clipboard.prototype, 'read', 'clipboard')
      wrap(Clipboard.prototype, 'write', 'clipboard')
    }
  })
}

export async function readInstrumentation(page: Page): Promise<InstrumentationState> {
  const result = await page.evaluate(() => {
    const state = window as unknown as { __e2eInstrumentation?: InstrumentationState }
    if (state.__e2eInstrumentation === undefined) return null
    return JSON.parse(JSON.stringify(state.__e2eInstrumentation)) as InstrumentationState
  })
  if (result === null) throw new Error('浏览器调用监测脚本未注入或未运行')
  return result
}

export async function resetInstrumentationOps(
  page: Page,
  kind: InstrumentationKind,
): Promise<void> {
  await page.evaluate((targetKind) => {
    const state = window as unknown as {
      __e2eInstrumentation?: { ops: Record<string, string[]> }
    }
    const ops = state.__e2eInstrumentation?.ops
    if (ops !== undefined) ops[targetKind] = []
  }, kind)
}

export interface StorageState {
  secureContext: boolean
  localStorage:
    { status: 'ok'; count: number; keys: string[] } | { status: 'error'; errorName: string }
  sessionStorage:
    { status: 'ok'; count: number; keys: string[] } | { status: 'error'; errorName: string }
  cookie: { status: 'ok'; value: string } | { status: 'error'; errorName: string }
  indexedDB:
    { status: 'ok'; available: boolean; names: string[] } | { status: 'error'; errorName: string }
  cache:
    { status: 'ok'; available: boolean; keys: string[] } | { status: 'error'; errorName: string }
  serviceWorker:
    | { status: 'ok'; available: boolean; registrations: number; controller: boolean }
    | { status: 'error'; errorName: string }
}

/** 读取真实存储状态：区分“可访问且为空/未创建”和“访问抛错”，不把异常当空。 */
export async function readStorageState(page: Page): Promise<StorageState> {
  const result = await page.evaluate(async () => {
    const attempt = async <T>(
      runner: () => T | Promise<T>,
    ): Promise<{ status: 'ok'; value: T } | { status: 'error'; errorName: string }> => {
      try {
        return { status: 'ok', value: await runner() }
      } catch (error) {
        return {
          status: 'error',
          errorName: error instanceof Error ? error.name : 'UnknownError',
        }
      }
    }

    const local = await attempt(() => {
      const keys: string[] = []
      for (let index = 0; index < localStorage.length; index += 1) {
        keys.push(localStorage.key(index) ?? '')
      }
      return { count: localStorage.length, keys }
    })
    const session = await attempt(() => {
      const keys: string[] = []
      for (let index = 0; index < sessionStorage.length; index += 1) {
        keys.push(sessionStorage.key(index) ?? '')
      }
      return { count: sessionStorage.length, keys }
    })
    const cookie = await attempt(() => document.cookie)
    const indexed = await attempt(async () => {
      if (typeof indexedDB === 'undefined' || typeof indexedDB.databases !== 'function') {
        return { available: false, names: [] as string[] }
      }
      const databases = await indexedDB.databases()
      return {
        available: true,
        names: databases.map((database) => database.name ?? ''),
      }
    })
    const cache = await attempt(async () => {
      if (typeof caches === 'undefined') return { available: false, keys: [] as string[] }
      return { available: true, keys: await caches.keys() }
    })
    const serviceWorker = await attempt(async () => {
      if (!('serviceWorker' in navigator)) {
        return { available: false, registrations: 0, controller: false }
      }
      const registrations = await navigator.serviceWorker.getRegistrations()
      return {
        available: true,
        registrations: registrations.length,
        controller: navigator.serviceWorker.controller !== null,
      }
    })

    const toStorage = (
      value:
        | { status: 'ok'; value: { count: number; keys: string[] } }
        | { status: 'error'; errorName: string },
    ) =>
      value.status === 'ok'
        ? { status: 'ok' as const, count: value.value.count, keys: value.value.keys }
        : { status: 'error' as const, errorName: value.errorName }
    const toCookie = (
      value: { status: 'ok'; value: string } | { status: 'error'; errorName: string },
    ) =>
      value.status === 'ok'
        ? { status: 'ok' as const, value: value.value }
        : { status: 'error' as const, errorName: value.errorName }
    const toIndexed = (
      value:
        | { status: 'ok'; value: { available: boolean; names: string[] } }
        | { status: 'error'; errorName: string },
    ) =>
      value.status === 'ok'
        ? { status: 'ok' as const, available: value.value.available, names: value.value.names }
        : { status: 'error' as const, errorName: value.errorName }
    const toCache = (
      value:
        | { status: 'ok'; value: { available: boolean; keys: string[] } }
        | { status: 'error'; errorName: string },
    ) =>
      value.status === 'ok'
        ? { status: 'ok' as const, available: value.value.available, keys: value.value.keys }
        : { status: 'error' as const, errorName: value.errorName }
    const toServiceWorker = (
      value:
        | {
            status: 'ok'
            value: { available: boolean; registrations: number; controller: boolean }
          }
        | { status: 'error'; errorName: string },
    ) =>
      value.status === 'ok'
        ? {
            status: 'ok' as const,
            available: value.value.available,
            registrations: value.value.registrations,
            controller: value.value.controller,
          }
        : { status: 'error' as const, errorName: value.errorName }

    return {
      secureContext: window.isSecureContext,
      localStorage: toStorage(local),
      sessionStorage: toStorage(session),
      cookie: toCookie(cookie),
      indexedDB: toIndexed(indexed),
      cache: toCache(cache),
      serviceWorker: toServiceWorker(serviceWorker),
    }
  })
  return result as StorageState
}

export interface StorageAssertionOptions {
  /** file:// 下 Service Worker API 被浏览器以 SecurityError 拒绝；只对这种明确情况放宽。 */
  allowFileServiceWorkerDenied?: boolean
}

/**
 * 断言真实存储为空/未创建，并断言应用没有尝试写入；任何存储 API 访问异常都会失败。
 */
export async function assertNoStorageStateOrWrites(
  page: Page,
  options: StorageAssertionOptions = {},
): Promise<StorageState> {
  const state = await readStorageState(page)
  const instrumentation = await readInstrumentation(page)

  expect(state.localStorage, 'localStorage 应可读取且为空').toEqual({
    status: 'ok',
    count: 0,
    keys: [],
  })
  expect(state.sessionStorage, 'sessionStorage 应可读取且为空').toEqual({
    status: 'ok',
    count: 0,
    keys: [],
  })
  expect(state.cookie, 'document.cookie 应可读取且为空').toEqual({ status: 'ok', value: '' })
  expect(state.indexedDB, 'IndexedDB 应可访问且没有已创建数据库').toEqual({
    status: 'ok',
    available: true,
    names: [],
  })
  expect(state.cache, 'Cache Storage 应可访问且没有缓存').toEqual({
    status: 'ok',
    available: true,
    keys: [],
  })
  if (state.serviceWorker.status === 'ok') {
    expect(state.serviceWorker, 'Service Worker 应可访问且无注册').toEqual({
      status: 'ok',
      available: true,
      registrations: 0,
      controller: false,
    })
  } else {
    expect(
      options.allowFileServiceWorkerDenied === true &&
        state.serviceWorker.errorName === 'SecurityError',
      `Service Worker 访问异常只允许 file:// 下的 SecurityError，实际为 ${state.serviceWorker.errorName}`,
    ).toBe(true)
  }

  expect(instrumentation.errors, '调用监测脚本不应出现包装失败').toEqual([])
  expect(instrumentation.ops.storage, '不应调用 localStorage/sessionStorage 写入 API').toEqual([])
  expect(instrumentation.ops.cookie, '不应写入 document.cookie').toEqual([])
  expect(instrumentation.ops.indexedDB, '不应调用 IndexedDB 打开/删除 API').toEqual([])
  expect(instrumentation.ops.cache, '不应调用 Cache Storage 写入 API').toEqual([])
  expect(instrumentation.ops.serviceWorker, '不应调用 Service Worker register').toEqual([])
  return state
}

export interface CandidateReportCsp {
  content: string
  scriptHashes: string[]
  styleHashes: string[]
}

export async function readCandidateReportCsp(): Promise<CandidateReportCsp> {
  const raw = JSON.parse(await readFile(REPORT_PATH, 'utf8')) as {
    csp?: { content?: unknown; scriptHashes?: unknown; styleHashes?: unknown }
  }
  const content = raw.csp?.content
  const scriptHashes = raw.csp?.scriptHashes
  const styleHashes = raw.csp?.styleHashes
  if (
    typeof content !== 'string' ||
    !Array.isArray(scriptHashes) ||
    !scriptHashes.every((item) => typeof item === 'string') ||
    !Array.isArray(styleHashes) ||
    !styleHashes.every((item) => typeof item === 'string')
  ) {
    throw new Error('候选报告缺少有效的 CSP 字段')
  }
  return {
    content,
    scriptHashes: scriptHashes as string[],
    styleHashes: styleHashes as string[],
  }
}

export function recordObservation(testInfo: TestInfo, type: string, description: string): void {
  testInfo.annotations.push({ type, description })
  console.log(`[E2E观察][${type}] ${description}`)
}

/** 机器可读地标记未验证/部分验证分支，避免只依赖 console 日志。 */
export function recordUnverified(
  testInfo: TestInfo,
  type: 'PARTIAL' | 'UNVERIFIED',
  description: string,
): void {
  testInfo.annotations.push({ type, description })
  console.log(`[E2E${type}] ${description}`)
}

export async function readEntryFiles(): Promise<{ html: Buffer; index: Buffer }> {
  const [html, index] = await Promise.all([readFile(HTML_PATH), readFile(INDEX_PATH)])
  return { html, index }
}
