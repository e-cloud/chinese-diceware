// A12：file:// 离线入口、基本功能与无存储写入。
import { expect, test } from './fixtures'

import {
  CLEARED_TEXT,
  HTML_FILE_URL,
  INDEX_FILE_URL,
  PLACEHOLDER,
  assertNoStorageStateOrWrites,
  attachPageDiagnostics,
  clickMode,
  clickPreset,
  clickSeparator,
  clearButton,
  configSection,
  domContainsText,
  expectedEntropyBits,
  expectCleanNetwork,
  formatEntropy,
  generateButton,
  generatePassphrase,
  hidePassword,
  installBrowserInstrumentation,
  memoryHint,
  passwordSpan,
  placeholderSpan,
  readConfigMetrics,
  readEntryFiles,
  readResultMetrics,
  recordObservation,
  resultSection,
  revealPassword,
  statusRegion,
} from './support'

const DEFAULT_CONFIG = { wordCount: 5, digitCount: 6, symbolCount: 0 }
const ENTRIES = [
  { name: 'chinese-diceware.html', url: HTML_FILE_URL },
  { name: 'index.html', url: INDEX_FILE_URL },
] as const

test('A12 两个 file:// 入口文件字节一致', async () => {
  const { html, index } = await readEntryFiles()
  expect(html.equals(index)).toBe(true)
})

for (const entry of ENTRIES) {
  test(`A12 file:// ${entry.name} 离线基本流程与无存储写入`, async ({ browser }, testInfo) => {
    const context = await browser.newContext({
      offline: true,
      viewport: { width: 1280, height: 900 },
    })
    const page = await context.newPage()
    const diagnostics = await attachPageDiagnostics(page)
    await installBrowserInstrumentation(page)
    await page.goto(entry.url)
    expect(await page.evaluate(() => navigator.onLine)).toBe(false)
    await expect(page.getByRole('heading', { level: 1, name: '中文密码短语生成器' })).toBeVisible()

    // 初始状态：不自动生成，默认参数为拼音/均衡/无分隔符。
    await expect(configSection(page)).toContainText('生成参数')
    await expect(generateButton(page)).toHaveText('生成密码短语')
    await expect(resultSection(page)).toHaveCount(0)
    await expect(placeholderSpan(page)).toHaveCount(0)
    await expect(passwordSpan(page)).toHaveCount(0)
    await expect(memoryHint(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: '显示', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '复制', exact: true })).toHaveCount(0)
    await expect(clearButton(page)).toHaveCount(0)
    await expect(statusRegion(page)).toHaveText('')
    await expect(page.getByRole('button', { name: '拼音编码', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(page.getByRole('button', { name: '五笔编码', exact: true })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    await expect(page.getByRole('button', { name: '均衡', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(page.getByRole('button', { name: '无', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    const initialMetrics = await readConfigMetrics(page)
    expect(initialMetrics.entropyText).toBe(formatEntropy(expectedEntropyBits(DEFAULT_CONFIG)))
    expect(initialMetrics.lengthText).toBe('21–36 字符')
    await assertNoStorageStateOrWrites(page, { allowFileServiceWorkerDenied: true })

    // 拼音生成：隐藏态占位固定、长度/熵正确且与实际密码一致。
    await generatePassphrase(page)
    await expect(statusRegion(page)).toHaveText('')
    await expect(resultSection(page)).toContainText('拼音编码')
    const pinyinHiddenHtml = await page.evaluate(() => document.documentElement.outerHTML)
    await expect(placeholderSpan(page)).toHaveText(PLACEHOLDER)
    await expect(passwordSpan(page)).toHaveCount(0)
    await expect(memoryHint(page)).toHaveCount(0)
    const pinyinMetrics = await readResultMetrics(page)
    expect(pinyinMetrics.entropyText).toBe(formatEntropy(expectedEntropyBits(DEFAULT_CONFIG)))
    expect(pinyinMetrics.length).toBeGreaterThanOrEqual(21)
    expect(pinyinMetrics.length).toBeLessThanOrEqual(36)
    const pinyinPassword = await revealPassword(page)
    const pinyinLengthMatches = pinyinPassword.length === pinyinMetrics.length
    const pinyinShape = /^[a-z]+\d{6}$/.test(pinyinPassword)
    const pinyinIsAscii = /^[\x21-\x7E]+$/.test(pinyinPassword)
    const pinyinNotInHiddenHtml = !pinyinHiddenHtml.includes(pinyinPassword)
    await hidePassword(page)
    expect(pinyinLengthMatches).toBe(true)
    expect(pinyinShape).toBe(true)
    expect(pinyinIsAscii).toBe(true)
    expect(pinyinNotInHiddenHtml).toBe(true)
    await expect(placeholderSpan(page)).toHaveText(PLACEHOLDER)
    expect(await domContainsText(page, pinyinPassword)).toBe(false)

    // 改参数清空：切到五笔编码后旧结果与秘密均不在 DOM。
    await clickMode(page, '五笔编码')
    await expect(page.getByRole('button', { name: '五笔编码', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(page.getByRole('button', { name: '拼音编码', exact: true })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    await expect(resultSection(page)).toHaveCount(0)
    await expect(placeholderSpan(page)).toHaveCount(0)
    await expect(statusRegion(page)).toHaveText('')
    expect(await domContainsText(page, pinyinPassword)).toBe(false)

    // 五笔生成：5 个四字母编码 + 6 位数字 = 26 字符。
    await generatePassphrase(page)
    await expect(resultSection(page)).toContainText('五笔编码')
    await expect(placeholderSpan(page)).toHaveText(PLACEHOLDER)
    const wubiMetrics = await readResultMetrics(page)
    expect(wubiMetrics.entropyText).toBe(formatEntropy(expectedEntropyBits(DEFAULT_CONFIG)))
    expect(wubiMetrics.length).toBe(26)
    const wubiPassword = await revealPassword(page)
    const wubiLengthMatches = wubiPassword.length === 26
    const wubiShape = /^[a-z]{20}\d{6}$/.test(wubiPassword)
    const wubiIsAscii = /^[\x21-\x7E]+$/.test(wubiPassword)
    await hidePassword(page)
    expect(wubiLengthMatches).toBe(true)
    expect(wubiShape).toBe(true)
    expect(wubiIsAscii).toBe(true)

    // 密码可见时直接“重新生成”：旧结果不再出现在 DOM，新结果仍从隐藏占位开始。
    await generatePassphrase(page)
    const visibleRegenerateOld = await revealPassword(page)
    await generateButton(page).click()
    await placeholderSpan(page).waitFor({ state: 'visible' })
    const visibleRegenerateOldAbsent = !(await domContainsText(page, visibleRegenerateOld))
    const visibleRegenerateNewHidden = (await passwordSpan(page).count()) === 0
    const visibleRegenerateResultVisible = await resultSection(page).evaluate(
      (section) => section.getClientRects().length > 0,
    )
    await expect(resultSection(page)).toContainText('五笔编码')
    await expect(placeholderSpan(page)).toHaveText(PLACEHOLDER)
    await expect(passwordSpan(page)).toHaveCount(0)
    expect(visibleRegenerateOldAbsent).toBe(true)
    expect(visibleRegenerateNewHidden).toBe(true)
    expect(visibleRegenerateResultVisible).toBe(true)
    const regeneratedMetrics = await readResultMetrics(page)
    expect(regeneratedMetrics.entropyText).toBe(formatEntropy(expectedEntropyBits(DEFAULT_CONFIG)))
    expect(regeneratedMetrics.length).toBe(26)
    const regeneratedPassword = await revealPassword(page)
    const regeneratedLengthMatches = regeneratedPassword.length === 26
    const regeneratedShape = /^[a-z]{20}\d{6}$/.test(regeneratedPassword)
    await hidePassword(page)
    expect(regeneratedLengthMatches).toBe(true)
    expect(regeneratedShape).toBe(true)

    // 改分隔符清空结果；旧秘密均不再出现在 DOM。
    await clickSeparator(page, '连字符')
    await expect(page.getByRole('button', { name: '连字符', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(resultSection(page)).toHaveCount(0)
    expect(await domContainsText(page, wubiPassword)).toBe(false)
    expect(await domContainsText(page, regeneratedPassword)).toBe(false)

    // 重新生成后清除：无秘密、无结果、状态提示正确。
    await generatePassphrase(page)
    await expect(resultSection(page)).toContainText('五笔编码')
    const clearTestPassword = await revealPassword(page)
    await hidePassword(page)
    await clearButton(page).click()
    await expect(statusRegion(page)).toHaveText(CLEARED_TEXT)
    await expect(resultSection(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: '显示', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '复制', exact: true })).toHaveCount(0)
    await expect(clearButton(page)).toHaveCount(0)
    await expect(placeholderSpan(page)).toHaveCount(0)
    await expect(memoryHint(page)).toHaveCount(0)
    expect(await domContainsText(page, clearTestPassword)).toBe(false)
    await assertNoStorageStateOrWrites(page, { allowFileServiceWorkerDenied: true })

    // 刷新后不自动生成且恢复默认参数。
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: '中文密码短语生成器' })).toBeVisible()
    await expect(resultSection(page)).toHaveCount(0)
    await expect(placeholderSpan(page)).toHaveCount(0)
    await expect(memoryHint(page)).toHaveCount(0)
    await expect(generateButton(page)).toHaveText('生成密码短语')
    await expect(statusRegion(page)).toHaveText('')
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
    await expect(page.locator('output[aria-label="随机词语当前数量"]')).toHaveText('5')
    await expect(page.locator('output[aria-label="随机数字当前数量"]')).toHaveText('6')
    await expect(page.locator('output[aria-label="随机符号当前数量"]')).toHaveText('0')
    expect(await domContainsText(page, clearTestPassword)).toBe(false)
    const reloadMetrics = await readConfigMetrics(page)
    expect(reloadMetrics.entropyText).toBe(formatEntropy(expectedEntropyBits(DEFAULT_CONFIG)))
    expect(reloadMetrics.lengthText).toBe('21–36 字符')
    const storageState = await assertNoStorageStateOrWrites(page, {
      allowFileServiceWorkerDenied: true,
    })

    // 离线上下文只允许主文档自身请求（初始加载与刷新各一次）。
    await expectCleanNetwork(page, diagnostics, [entry.url])
    const serviceWorkerState =
      storageState.serviceWorker.status === 'ok'
        ? '可访问且无注册'
        : `访问被拒绝（${storageState.serviceWorker.errorName}）`
    recordObservation(
      testInfo,
      `A12-file-${entry.name}`,
      `离线 file:// 流程通过；请求仅主文档；本地/会话存储、Cookie、IndexedDB、Cache 均为空或未创建；Service Worker=${serviceWorkerState}；navigator.onLine=false；浏览器=${browser.version()}`,
    )
  })
}

test('A12 预设与步进器清空结果且不写入存储', async ({ browser }) => {
  const context = await browser.newContext({ offline: true })
  const page = await context.newPage()
  const diagnostics = await attachPageDiagnostics(page)
  await installBrowserInstrumentation(page)
  await page.goto(HTML_FILE_URL)
  await generatePassphrase(page)
  const firstPassword = await revealPassword(page)
  await hidePassword(page)
  await clickPreset(page, '增强')
  await expect(page.getByRole('button', { name: '增强', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(resultSection(page)).toHaveCount(0)
  expect(await domContainsText(page, firstPassword)).toBe(false)

  await generatePassphrase(page)
  const enhancedPassword = await revealPassword(page)
  await hidePassword(page)
  await page.getByRole('button', { name: '增加随机词语数量', exact: true }).click()
  await expect(resultSection(page)).toHaveCount(0)
  expect(await domContainsText(page, enhancedPassword)).toBe(false)
  await expect(page.getByRole('button', { name: '增强', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
  await assertNoStorageStateOrWrites(page, { allowFileServiceWorkerDenied: true })
  await expectCleanNetwork(page, diagnostics, [HTML_FILE_URL])
})
