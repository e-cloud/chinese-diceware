// A11：真实剪贴板写入、隐藏态复制、失败降级与 file:// 实际分支。
import type { Page } from '@playwright/test'

import { expect, test } from './fixtures'

import {
  BASE_URL,
  CLEARED_TEXT,
  COPY_FAILURE_TEXT,
  COPY_SUCCESS_TEXT,
  HTML_FILE_URL,
  HTML_HTTP_URL,
  PLACEHOLDER,
  attachPageDiagnostics,
  clearButton,
  copyButton,
  domContainsText,
  expectCleanNetwork,
  generatePassphrase,
  hidePassword,
  installBrowserInstrumentation,
  passwordSpan,
  placeholderSpan,
  readInstrumentation,
  recordObservation,
  recordUnverified,
  resetInstrumentationOps,
  revealPassword,
  showButton,
  statusRegion,
  waitForCopyOutcome,
} from './support'

async function readSystemClipboard(page: Page): Promise<string> {
  return page.evaluate(() => navigator.clipboard.readText())
}

test('A11 HTTP 隐藏态复制、读取系统剪贴板、重复复制与清除不读取不擦除', async ({
  browser,
}, testInfo) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE_URL })
  const diagnostics = await attachPageDiagnostics(page)
  await installBrowserInstrumentation(page)
  await page.goto(HTML_HTTP_URL)
  await generatePassphrase(page)

  const preCopyHtml = await page.evaluate(() => document.documentElement.outerHTML)
  await expect(placeholderSpan(page)).toHaveText(PLACEHOLDER)
  await expect(passwordSpan(page)).toHaveCount(0)
  await expect(showButton(page)).toBeEnabled()
  await resetInstrumentationOps(page, 'clipboard')
  await copyButton(page).click()
  const outcome = await waitForCopyOutcome(page)
  expect(outcome).toBe(COPY_SUCCESS_TEXT)
  await expect(copyButton(page)).toBeEnabled()
  const clipboardOpsAfterCopy = (await readInstrumentation(page)).ops.clipboard
  expect(clipboardOpsAfterCopy).toContain('writeText')
  expect(clipboardOpsAfterCopy).not.toContain('readText')

  // 在揭示密码之前读取系统剪贴板，随后揭示并与完整 ASCII 密码做布尔比较。
  const clipboardText = await readSystemClipboard(page)
  const password = await revealPassword(page)
  const clipboardEqualsPassword = clipboardText === password
  const preCopyHtmlWithoutPassword = !preCopyHtml.includes(password)
  const passwordIsAscii = /^[\x21-\x7E]+$/.test(password)
  const visibleTextMatchesPassword = (await passwordSpan(page).textContent()) === password
  await hidePassword(page)
  expect(clipboardEqualsPassword).toBe(true)
  expect(preCopyHtmlWithoutPassword).toBe(true)
  expect(passwordIsAscii).toBe(true)
  expect(visibleTextMatchesPassword).toBe(true)

  // 重新复制：先写入哨兵，避免旧的“已复制”提示掩盖新的写入。
  await page.evaluate(() => navigator.clipboard.writeText('E2E-CLIPBOARD-SENTINEL'))
  await resetInstrumentationOps(page, 'clipboard')
  await copyButton(page).click()
  await expect
    .poll(async () => (await readSystemClipboard(page)) === password, {
      message: '重新复制完成后系统剪贴板应与首次一致',
      timeout: 10_000,
    })
    .toBe(true)
  await expect(copyButton(page)).toBeEnabled()
  await expect(statusRegion(page)).toHaveText(COPY_SUCCESS_TEXT)

  // 清除前重置剪贴板调用记录；清除动作本身不得读取或写入剪贴板。
  await resetInstrumentationOps(page, 'clipboard')
  await clearButton(page).click()
  await expect(statusRegion(page)).toHaveText(CLEARED_TEXT)
  const clipboardOpsAfterClear = (await readInstrumentation(page)).ops.clipboard
  expect(clipboardOpsAfterClear).toEqual([])
  expect(await domContainsText(page, password)).toBe(false)
  const clipboardAfterClear = await readSystemClipboard(page)
  expect(clipboardAfterClear === password).toBe(true)

  await expectCleanNetwork(page, diagnostics, [HTML_HTTP_URL])
  recordObservation(
    testInfo,
    'A11-http',
    `HTTP 隐藏态复制成功；系统剪贴板与随后揭示的完整 ASCII 密码布尔相等；重复复制一致；清除调用零剪贴板 API 且系统剪贴板内容保留；浏览器=${page.context().browser()?.version() ?? 'unknown'}`,
  )
})

test('A11 file:// 授权上下文隐藏态复制后剪贴板内容与完整密码一致', async ({
  browser,
}, testInfo) => {
  const context = await browser.newContext()
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const page = await context.newPage()
  const diagnostics = await attachPageDiagnostics(page)
  await installBrowserInstrumentation(page)
  await page.goto(HTML_FILE_URL)
  await generatePassphrase(page)

  const preCopyHtml = await page.evaluate(() => document.documentElement.outerHTML)
  await expect(placeholderSpan(page)).toHaveText(PLACEHOLDER)
  await expect(passwordSpan(page)).toHaveCount(0)
  await resetInstrumentationOps(page, 'clipboard')
  await copyButton(page).click()
  const outcome = await waitForCopyOutcome(page)
  expect(outcome).toBe(COPY_SUCCESS_TEXT)
  await expect(copyButton(page)).toBeEnabled()
  const clipboardOpsAfterCopy = (await readInstrumentation(page)).ops.clipboard
  expect(clipboardOpsAfterCopy).toContain('writeText')
  expect(clipboardOpsAfterCopy).not.toContain('readText')

  const clipboardText = await readSystemClipboard(page)
  const password = await revealPassword(page)
  const clipboardEqualsPassword = clipboardText === password
  const preCopyHtmlWithoutPassword = !preCopyHtml.includes(password)
  const passwordIsAscii = /^[\x21-\x7E]+$/.test(password)
  await hidePassword(page)
  expect(clipboardEqualsPassword).toBe(true)
  expect(preCopyHtmlWithoutPassword).toBe(true)
  expect(passwordIsAscii).toBe(true)
  expect(await domContainsText(page, password)).toBe(false)

  await expectCleanNetwork(page, diagnostics, [HTML_FILE_URL])
  recordObservation(
    testInfo,
    'A11-file-authorized',
    `file:// 授权剪贴板上下文中隐藏态复制成功；浏览器 Clipboard API 读回的字符串与随后揭示的完整 ASCII 密码布尔相等；密码仅在复制读取之后揭示并已隐藏；浏览器=${page.context().browser()?.version() ?? 'unknown'}`,
  )
})

for (const scenario of [
  {
    name: 'writeText 拒绝',
    init: () => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: () => Promise.reject(new Error('E2E 注入的剪贴板写入拒绝')),
        },
      })
    },
  },
  {
    name: 'clipboard 不存在',
    init: () => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: undefined,
      })
    },
  },
] as const) {
  test(`A11 HTTP 注入 ${scenario.name} 时失败降级且不揭示`, async ({ browser }, testInfo) => {
    const context = await browser.newContext()
    const page = await context.newPage()
    const diagnostics = await attachPageDiagnostics(page)
    await installBrowserInstrumentation(page)
    await page.addInitScript(scenario.init)
    await page.goto(HTML_HTTP_URL)

    // 先证明注入确实生效，排除权限缺失等其他失败原因造成的假阳性。
    const injectionProof = await page.evaluate(async (scenarioName) => {
      const clipboard = navigator.clipboard as Clipboard | undefined
      if (scenarioName === 'clipboard 不存在') return clipboard === undefined
      if (scenarioName === 'writeText 拒绝') {
        if (clipboard === undefined) return false
        try {
          await clipboard.writeText('E2E-INJECTION-PROBE')
          return false
        } catch (error) {
          return error instanceof Error && error.message === 'E2E 注入的剪贴板写入拒绝'
        }
      }
      return false
    }, scenario.name)
    expect(injectionProof, `${scenario.name} 注入应实际生效`).toBe(true)

    await generatePassphrase(page)
    const preFailureHtml = await page.evaluate(() => document.documentElement.outerHTML)
    await expect(placeholderSpan(page)).toHaveText(PLACEHOLDER)
    await expect(passwordSpan(page)).toHaveCount(0)
    await expect(showButton(page)).toBeEnabled()

    await copyButton(page).click()
    const outcome = await waitForCopyOutcome(page)
    expect(outcome).toBe(COPY_FAILURE_TEXT)
    await expect(statusRegion(page)).not.toContainText(COPY_SUCCESS_TEXT)
    await expect(statusRegion(page)).toContainText('手动复制')
    await expect(copyButton(page)).toBeEnabled()
    await expect(passwordSpan(page)).toHaveCount(0)
    await expect(placeholderSpan(page)).toHaveText(PLACEHOLDER)
    await expect(showButton(page)).toHaveText('显示')
    await expect(showButton(page)).toBeEnabled()

    const password = await revealPassword(page)
    const preFailureHtmlWithoutPassword = !preFailureHtml.includes(password)
    const passwordIsAscii = /^[\x21-\x7E]+$/.test(password)
    await hidePassword(page)
    expect(preFailureHtmlWithoutPassword).toBe(true)
    expect(passwordIsAscii).toBe(true)
    expect(await domContainsText(page, password)).toBe(false)
    await expectCleanNetwork(page, diagnostics, [HTML_HTTP_URL])
    recordObservation(
      testInfo,
      'A11-failure',
      `${scenario.name}：注入已证明生效；显示失败提示与手动复制指引，复制按钮恢复可用，未提示成功且未自动揭示；浏览器=${browser.version()}`,
    )
  })
}

test('A11 file:// 真实复制尝试：按成功或拒绝分支断言并记录限制', async ({ browser }, testInfo) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  const diagnostics = await attachPageDiagnostics(page)
  await installBrowserInstrumentation(page)
  await page.goto(HTML_FILE_URL)
  await generatePassphrase(page)
  const preCopyHtml = await page.evaluate(() => document.documentElement.outerHTML)
  await expect(placeholderSpan(page)).toHaveText(PLACEHOLDER)
  await expect(passwordSpan(page)).toHaveCount(0)

  await copyButton(page).click()
  const outcome = await waitForCopyOutcome(page)
  const succeeded = outcome === COPY_SUCCESS_TEXT
  const failed = outcome === COPY_FAILURE_TEXT
  expect(succeeded || failed).toBe(true)
  await expect(copyButton(page)).toBeEnabled()
  await expect(passwordSpan(page)).toHaveCount(0)
  await expect(placeholderSpan(page)).toHaveText(PLACEHOLDER)
  await expect(showButton(page)).toBeEnabled()
  const guidanceShown = outcome.includes('显示') && outcome.includes('手动复制')
  expect(!failed || guidanceShown).toBe(true)
  expect(!succeeded || !guidanceShown).toBe(true)

  const password = await revealPassword(page)
  const preCopyHtmlWithoutPassword = !preCopyHtml.includes(password)
  const passwordIsAscii = /^[\x21-\x7E]+$/.test(password)
  await hidePassword(page)
  expect(preCopyHtmlWithoutPassword).toBe(true)
  expect(passwordIsAscii).toBe(true)
  expect(await domContainsText(page, password)).toBe(false)
  await expectCleanNetwork(page, diagnostics, [HTML_FILE_URL])
  recordObservation(
    testInfo,
    'A11-file',
    succeeded
      ? `file:// 真实复制成功（状态=${COPY_SUCCESS_TEXT}）；需在 HTTP 授权场景验证系统剪贴板内容；浏览器=${browser.version()}`
      : `file:// 真实复制被拒绝（状态=${COPY_FAILURE_TEXT}），显示手动复制指引；浏览器=${browser.version()}`,
  )
  recordUnverified(
    testInfo,
    'PARTIAL',
    succeeded
      ? 'file:// 复制成功状态已验证；系统剪贴板内容与密码的一致性未验证（仅 HTTP 授权场景比对）'
      : 'file:// 复制被拒绝；file:// 成功写入分支与系统剪贴板内容一致性未验证',
  )
})
