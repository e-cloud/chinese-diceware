// A10：TTL 时钟、导航/刷新、BFCache 与可见性切换的真实浏览器生命周期。
import { expect, test } from './fixtures'

import {
  BASE_URL,
  COPY_SUCCESS_TEXT,
  EXPIRED_TEXT,
  HTML_FILE_URL,
  HTML_HTTP_URL,
  PLACEHOLDER,
  TTL_MS,
  attachPageDiagnostics,
  clearButton,
  copyButton,
  domContainsText,
  expectCleanNetwork,
  expectedEntropyBits,
  formatEntropy,
  generateButton,
  generatePassphrase,
  hidePassword,
  installBrowserInstrumentation,
  memoryHint,
  placeholderSpan,
  readConfigMetrics,
  readNavigationInfo,
  readPageshowEvents,
  readResultMetrics,
  recordObservation,
  recordUnverified,
  resultSection,
  revealPassword,
  showButton,
  statusRegion,
  waitForCopyOutcome,
} from './support'

const DEFAULT_CONFIG = { wordCount: 5, digitCount: 6, symbolCount: 0 }

test('A10 时钟：299,999 ms 仍可操作，300,000 ms 自动清除且操作按钮消失', async ({
  browser,
}, testInfo) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE_URL })
  await installBrowserInstrumentation(page)
  const diagnostics = await attachPageDiagnostics(page)
  await page.clock.install({ time: new Date('2026-12-15T12:00:00Z') })
  await page.goto(HTML_HTTP_URL)
  const now = await page.evaluate(() => Date.now())
  // 先暂停时钟并固定在生成前，避免 runFor 后真实时间继续流动越过 300,000 ms。
  await page.clock.pauseAt(now + 5_000)
  await generatePassphrase(page)
  const password = await revealPassword(page)
  await hidePassword(page)
  const metrics = await readResultMetrics(page)
  expect(metrics.entropyText).toBe(formatEntropy(expectedEntropyBits(DEFAULT_CONFIG)))

  await page.clock.runFor(TTL_MS - 1)
  await expect(resultSection(page)).toBeVisible()
  await expect(placeholderSpan(page)).toHaveText(PLACEHOLDER)
  await expect(showButton(page)).toBeEnabled()
  await expect(copyButton(page)).toBeEnabled()
  await expect(clearButton(page)).toBeEnabled()
  await expect(statusRegion(page)).toHaveText('')
  const stillPassword = await revealPassword(page)
  const passwordStillMatches = stillPassword === password
  await hidePassword(page)
  expect(passwordStillMatches).toBe(true)
  await copyButton(page).click()
  const outcome = await waitForCopyOutcome(page)
  expect(outcome).toBe(COPY_SUCCESS_TEXT)
  await expect(resultSection(page)).toBeVisible()

  await page.clock.runFor(1)
  await expect(statusRegion(page)).toHaveText(EXPIRED_TEXT)
  await expect(resultSection(page)).toHaveCount(0)
  await expect(showButton(page)).toHaveCount(0)
  await expect(copyButton(page)).toHaveCount(0)
  await expect(clearButton(page)).toHaveCount(0)
  await expect(placeholderSpan(page)).toHaveCount(0)
  await expect(memoryHint(page)).toHaveCount(0)
  expect(await domContainsText(page, password)).toBe(false)
  await expect(generateButton(page)).toHaveText('生成密码短语')
  await expect(page.locator('output[aria-label="随机词语当前数量"]')).toHaveText('5')
  await expect(page.locator('output[aria-label="随机数字当前数量"]')).toHaveText('6')
  await expect(page.locator('output[aria-label="随机符号当前数量"]')).toHaveText('0')

  await expectCleanNetwork(page, diagnostics, [HTML_HTTP_URL])
  recordObservation(
    testInfo,
    'A10-clock',
    `Playwright clock 暂停后推进 ${TTL_MS - 1} ms 结果仍可显示/复制；再推进 1 ms 后自动清除并显示“${EXPIRED_TEXT}”，显示/复制/清除按钮消失；浏览器=${page.context().browser()?.version() ?? 'unknown'}`,
  )
})

test('A10 导航 about:blank 返回与刷新：旧结果不复活，尝试 BFCache 并记录实际状态', async ({
  browser,
}, testInfo) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  await installBrowserInstrumentation(page)
  const diagnostics = await attachPageDiagnostics(page)
  await page.goto(HTML_FILE_URL)
  await generatePassphrase(page)
  const password = await revealPassword(page)
  await hidePassword(page)

  await page.goto('about:blank')
  expect(await page.evaluate(() => location.href)).toBe('about:blank')
  await page.goBack({ waitUntil: 'commit' })
  await expect(page.getByRole('heading', { level: 1, name: '中文密码短语生成器' })).toBeVisible()
  await expect(resultSection(page)).toHaveCount(0)
  await expect(placeholderSpan(page)).toHaveCount(0)
  await expect(memoryHint(page)).toHaveCount(0)
  await expect(generateButton(page)).toHaveText('生成密码短语')
  expect(await domContainsText(page, password)).toBe(false)
  await expect(page.locator('output[aria-label="随机词语当前数量"]')).toHaveText('5')
  await expect(page.locator('output[aria-label="随机数字当前数量"]')).toHaveText('6')
  await expect(page.locator('output[aria-label="随机符号当前数量"]')).toHaveText('0')
  await expect(page.getByRole('button', { name: '拼音编码', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.getByRole('button', { name: '均衡', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.getByRole('button', { name: '无', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.getByRole('button', { name: '显示', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '复制', exact: true })).toHaveCount(0)
  const metricsAfterReturn = await readConfigMetrics(page)
  expect(metricsAfterReturn.entropyText).toBe(formatEntropy(expectedEntropyBits(DEFAULT_CONFIG)))
  expect(metricsAfterReturn.lengthText).toBe('21–36 字符')

  const pageshowEvents = await readPageshowEvents(page)
  const bfcacheRestored = pageshowEvents.some((event) => event.persisted)
  const navigationInfo = await readNavigationInfo(page)

  // 刷新同样不自动生成且恢复默认参数。
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: '中文密码短语生成器' })).toBeVisible()
  await expect(resultSection(page)).toHaveCount(0)
  await expect(placeholderSpan(page)).toHaveCount(0)
  await expect(memoryHint(page)).toHaveCount(0)
  await expect(generateButton(page)).toHaveText('生成密码短语')
  await expect(page.getByRole('button', { name: '显示', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '复制', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '拼音编码', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.getByRole('button', { name: '均衡', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  expect(await domContainsText(page, password)).toBe(false)

  await expectCleanNetwork(page, diagnostics, [HTML_FILE_URL, 'about:blank'])
  recordObservation(
    testInfo,
    'A10-bfcache',
    bfcacheRestored
      ? `BFCache 实际发生（pageshow.persisted=true）；旧结果未复活；刷新后恢复默认且不自动生成；浏览器=${browser.version()}`
      : `BFCache 未发生（pageshow.persisted 全部为 false；navigation.type=${navigationInfo.type ?? 'null'}；notRestoredReasons=${JSON.stringify(navigationInfo.notRestoredReasons)}）；旧结果未复活；刷新后恢复默认且不自动生成；BFCache 在 ${browser.version()} 的该测试环境下未验证，浏览器生命周期清理由既有单元测试 tests/unit/usePassphrase.test.ts 覆盖`,
  )
  if (!bfcacheRestored) {
    recordUnverified(
      testInfo,
      'UNVERIFIED',
      'BFCache 未实际发生（pageshow.persisted 全为 false）；BFCache 生命周期在浏览器级未验证，仅既有单元测试 tests/unit/usePassphrase.test.ts 覆盖',
    )
  }
})

test('A10 可见性切换尝试：记录 headless 实际状态，不使用合成事件', async ({
  browser,
}, testInfo) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  await installBrowserInstrumentation(page)
  const diagnostics = await attachPageDiagnostics(page)
  await page.goto(HTML_HTTP_URL)
  await generatePassphrase(page)
  const password = await revealPassword(page)
  const initialVisibility = await page.evaluate(() => document.visibilityState)

  const secondPage = await context.newPage()
  await secondPage.goto('about:blank')
  await secondPage.bringToFront()
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, 300)
      }),
  )
  const afterSwitch = await page.evaluate(() => ({
    visibility: document.visibilityState,
    passwordVisible: document.querySelector('span.whitespace-pre-wrap') !== null,
    placeholder: document.querySelector('span.select-none')?.textContent ?? null,
  }))
  const hiddenObserved = afterSwitch.visibility === 'hidden'
  const hiddenBehaviorOk =
    !hiddenObserved || (!afterSwitch.passwordVisible && afterSwitch.placeholder === PLACEHOLDER)

  await page.bringToFront()
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, 300)
      }),
  )
  const afterReturn = await page.evaluate(() => ({
    visibility: document.visibilityState,
    passwordVisible: document.querySelector('span.whitespace-pre-wrap') !== null,
    placeholder: document.querySelector('span.select-none')?.textContent ?? null,
  }))
  const returnBehaviorOk =
    !hiddenObserved || (!afterReturn.passwordVisible && afterReturn.placeholder === PLACEHOLDER)
  if (afterReturn.passwordVisible) await hidePassword(page)
  const domHasPassword = await domContainsText(page, password)

  expect(initialVisibility).toBe('visible')
  expect(hiddenBehaviorOk, '若真实进入 hidden 状态，应用应隐藏密码并保留结果占位').toBe(true)
  expect(
    hiddenObserved || afterSwitch.passwordVisible,
    'headless 未进入 hidden 时不应出现无来源的密码隐藏',
  ).toBe(true)
  expect(returnBehaviorOk, '若真实经历 hidden→visible，返回后密码应保持隐藏').toBe(true)
  expect(!hiddenObserved || !domHasPassword).toBe(true)
  await expect(resultSection(page)).toBeVisible()

  await expectCleanNetwork(page, diagnostics, [HTML_HTTP_URL])
  recordObservation(
    testInfo,
    'A10-visibility',
    hiddenObserved
      ? `真实切换标签页后 visibilityState=${afterSwitch.visibility}，进入 hidden 时密码已隐藏且结果占位保留；返回后 visibilityState=${afterReturn.visibility}；浏览器=${browser.version()}`
      : `headless 下 bringToFront 后 visibilityState 仍为 visible（切换前后均为 ${afterSwitch.visibility}），未触发真实 visibilitychange；该生命周期在浏览器级未验证，由既有单元测试 tests/unit/usePassphrase.test.ts 覆盖；未用合成事件冒充；作为补充检查组，真实可见态下切换前后密码保持显示；浏览器=${browser.version()}`,
  )
  if (!hiddenObserved) {
    recordUnverified(
      testInfo,
      'UNVERIFIED',
      'headless 未触发真实 visibilitychange/hidden；可见性生命周期在浏览器级未验证，仅既有单元测试 tests/unit/usePassphrase.test.ts 覆盖',
    )
  }
})
