// A14：三视口布局/触控目标/长内容换行，以及键盘与 ARIA 状态同步。
import type { Page } from '@playwright/test'

import { expect, test } from './fixtures'

import {
  CLEARED_TEXT,
  HTML_HTTP_URL,
  PLACEHOLDER,
  attachPageDiagnostics,
  clickMode,
  clickPreset,
  clearButton,
  copyButton,
  expectedEntropyBits,
  expectCleanNetwork,
  formatEntropy,
  generateButton,
  hidePassword,
  installBrowserInstrumentation,
  memoryHint,
  passwordSpan,
  placeholderSpan,
  readResultMetrics,
  recordObservation,
  resultSection,
  setCountWithStepper,
  showButton,
  generatePassphrase,
  revealPassword,
} from './support'

const VIEWPORTS = [
  { name: '320x568', width: 320, height: 568 },
  { name: '390x844', width: 390, height: 844 },
  { name: '1280x800', width: 1280, height: 800 },
] as const

interface ButtonMeasurement {
  label: string
  width: number
  height: number
}

interface PlaceholderMeasurement {
  text: string
  width: number
  height: number
}

interface ActiveElementInfo {
  tag: string
  label: string
  identity: string
  focusVisible: boolean
}

interface HorizontalOverflowMeasurement {
  documentScrollWidth: number
  bodyScrollWidth: number
  innerWidth: number
}

async function measureHorizontalOverflow(page: Page): Promise<HorizontalOverflowMeasurement> {
  return page.evaluate(() => ({
    documentScrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
    innerWidth: window.innerWidth,
  }))
}

function expectNoHorizontalOverflowMetrics(
  metrics: HorizontalOverflowMeasurement,
  stage: string,
): void {
  expect(metrics.documentScrollWidth, `${stage} 不应出现横向滚动`).toBeLessThanOrEqual(
    metrics.innerWidth,
  )
  expect(metrics.bodyScrollWidth, `${stage} body 不应出现横向滚动`).toBeLessThanOrEqual(
    metrics.innerWidth,
  )
}

async function expectNoHorizontalOverflow(page: Page, stage: string): Promise<void> {
  expectNoHorizontalOverflowMetrics(await measureHorizontalOverflow(page), stage)
}

async function measureVisibleButtons(page: Page): Promise<ButtonMeasurement[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('button'))
      .filter((button) => button.offsetParent !== null)
      .map((button) => {
        const rect = button.getBoundingClientRect()
        return {
          label: button.getAttribute('aria-label') ?? button.textContent?.trim() ?? '',
          width: Math.round(rect.width * 10) / 10,
          height: Math.round(rect.height * 10) / 10,
        }
      }),
  )
}

async function measureTouchTargetViolations(page: Page): Promise<ButtonMeasurement[]> {
  const buttons = await measureVisibleButtons(page)
  return buttons.filter((button) => button.width < 44 || button.height < 44)
}

function expectTouchTargetViolations(tooSmall: ButtonMeasurement[], stage: string): void {
  expect(tooSmall, `${stage} 全部可见按钮触控目标应不小于 44×44px`).toEqual([])
}

async function expectTouchTargets(page: Page, stage: string): Promise<void> {
  expectTouchTargetViolations(await measureTouchTargetViolations(page), stage)
}

async function measurePlaceholder(page: Page): Promise<PlaceholderMeasurement> {
  return page.evaluate(() => {
    const element = document.querySelector('span.select-none')
    if (element === null) throw new Error('隐藏占位符不存在')
    const rect = element.getBoundingClientRect()
    return {
      text: element.textContent ?? '',
      width: Math.round(rect.width * 10) / 10,
      height: Math.round(rect.height * 10) / 10,
    }
  })
}

async function readActiveElement(page: Page): Promise<ActiveElementInfo> {
  return page.evaluate(() => {
    const element = document.activeElement
    if (element === null) {
      return { tag: 'NONE', label: '', identity: 'NONE', focusVisible: false }
    }
    const style = getComputedStyle(element)
    const label =
      element.getAttribute('aria-label') ?? (element.textContent ?? '').trim().slice(0, 40)
    const outlineVisible = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0
    const shadowVisible = style.boxShadow !== 'none' && style.boxShadow !== ''
    return {
      tag: element.tagName,
      label,
      identity: `${element.tagName}:${label}`,
      focusVisible: outlineVisible || shadowVisible,
    }
  })
}

async function expectFocusedVisible(page: Page): Promise<void> {
  const active = await readActiveElement(page)
  expect(active.focusVisible, `焦点元素 ${active.tag}:${active.label} 应有可见焦点指示`).toBe(true)
}

interface KeyboardRevealedState {
  resultVisible: boolean
  passwordVisible: boolean
  placeholderVisible: boolean
  statusText: string
}

async function readKeyboardRevealedState(page: Page): Promise<KeyboardRevealedState> {
  return page.evaluate(() => {
    const result = document.querySelector('section[aria-labelledby="result-heading"]')
    const status = document.querySelector('div[role="status"]')
    return {
      resultVisible: result !== null && result.getClientRects().length > 0,
      passwordVisible: document.querySelector('span.whitespace-pre-wrap') !== null,
      placeholderVisible: document.querySelector('span.select-none') !== null,
      statusText: status?.textContent?.trim() ?? '',
    }
  })
}

for (const viewport of VIEWPORTS) {
  test(`A14 ${viewport.name} 布局、触控目标、长密码/长提示与占位符`, async ({
    browser,
  }, testInfo) => {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
    })
    const page = await context.newPage()
    await installBrowserInstrumentation(page)
    const diagnostics = await attachPageDiagnostics(page)
    try {
      await page.goto(HTML_HTTP_URL)
      await expect(
        page.getByRole('heading', { level: 1, name: '中文密码短语生成器' }),
      ).toBeVisible()
      await expectNoHorizontalOverflow(page, `${viewport.name} 初始`)
      await expectTouchTargets(page, `${viewport.name} 初始`)

      // 默认配置生成：隐藏占位符固定为 12 个圆点，结果区按钮也满足触控目标。
      await generatePassphrase(page)
      await expect(placeholderSpan(page)).toHaveText(PLACEHOLDER)
      await expect(passwordSpan(page)).toHaveCount(0)
      await expectNoHorizontalOverflow(page, `${viewport.name} 默认隐藏`)
      await expectTouchTargets(page, `${viewport.name} 默认隐藏`)
      const defaultPlaceholder = await measurePlaceholder(page)

      // 最大配置（五笔 12 词 + 12 数字 + 6 符号，固定 66 字符）的长密码与长记忆提示。
      await clickMode(page, '五笔编码')
      await setCountWithStepper(page, '随机词语', 12)
      await setCountWithStepper(page, '随机数字', 12)
      await setCountWithStepper(page, '随机符号', 6)
      await generatePassphrase(page)
      await expect(placeholderSpan(page)).toHaveText(PLACEHOLDER)
      await expect(passwordSpan(page)).toHaveCount(0)
      const maxPlaceholder = await measurePlaceholder(page)
      expect(defaultPlaceholder.text).toBe(PLACEHOLDER)
      expect(maxPlaceholder.text).toBe(PLACEHOLDER)
      expect(Math.abs(defaultPlaceholder.width - maxPlaceholder.width)).toBeLessThanOrEqual(1)
      expect(Math.abs(defaultPlaceholder.height - maxPlaceholder.height)).toBeLessThanOrEqual(1)
      await expectNoHorizontalOverflow(page, `${viewport.name} 最大配置隐藏`)
      await expectTouchTargets(page, `${viewport.name} 最大配置隐藏`)

      const maxConfig = { wordCount: 12, digitCount: 12, symbolCount: 6 }
      const expectedEntropy = formatEntropy(expectedEntropyBits(maxConfig))
      expect(expectedEntropy).toBe('225.9 bit')
      await expect(resultSection(page)).toContainText(expectedEntropy)
      const maxMetrics = await readResultMetrics(page)
      expect(maxMetrics.entropyText).toBe(expectedEntropy)
      expect(maxMetrics.length).toBe(66)

      const maxPassword = await revealPassword(page)
      const maxPasswordChecks = {
        length: maxPassword.length,
        ascii: /^[\x21-\x7E]+$/.test(maxPassword),
      }
      const revealedOverflow = await measureHorizontalOverflow(page)
      const revealedTouchTargetViolations = await measureTouchTargetViolations(page)
      const passwordLayout = await page.evaluate(() => {
        const span = document.querySelector('span.whitespace-pre-wrap')
        const section = document.querySelector('section[aria-labelledby="result-heading"]')
        if (span === null || section === null) return null
        const range = document.createRange()
        range.selectNodeContents(span)
        const spanRect = span.getBoundingClientRect()
        const sectionRect = section.getBoundingClientRect()
        return {
          lineCount: range.getClientRects().length,
          spanRight: spanRect.right,
          sectionRight: sectionRect.right,
          sectionScrollWidth: section.scrollWidth,
          sectionClientWidth: section.clientWidth,
        }
      })

      await page.getByRole('button', { name: '展开记忆提示', exact: true }).click()
      await page.waitForFunction(() => {
        const button = document.querySelector('button[aria-controls="memory-hint"]')
        return button !== null && button.getAttribute('aria-expanded') === 'true'
      })
      const hintOverflow = await measureHorizontalOverflow(page)
      const hintTouchTargetViolations = await measureTouchTargetViolations(page)
      const hintLayout = await page.evaluate(() => {
        const hint = document.querySelector('#memory-hint')
        const section = document.querySelector('section[aria-labelledby="result-heading"]')
        if (hint === null || section === null) return null
        const toggle = document.querySelector('button[aria-controls="memory-hint"]')
        const items = Array.from(hint.querySelectorAll('li'))
        return {
          itemCount: items.length,
          expandedAttribute: toggle?.getAttribute('aria-expanded') ?? null,
          hintVisible: hint.getClientRects().length > 0,
          hintScrollWidth: hint.scrollWidth,
          hintClientWidth: hint.clientWidth,
          sectionScrollWidth: section.scrollWidth,
          sectionClientWidth: section.clientWidth,
          itemsOverflow: items.filter((item) => item.scrollWidth > item.clientWidth + 1).length,
          documentScrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }
      })

      await hidePassword(page)

      expect(maxPasswordChecks.length).toBe(66)
      expect(maxPasswordChecks.ascii).toBe(true)
      expectNoHorizontalOverflowMetrics(revealedOverflow, `${viewport.name} 长密码揭示`)
      expectTouchTargetViolations(revealedTouchTargetViolations, `${viewport.name} 长密码揭示`)
      expect(passwordLayout).not.toBeNull()
      expect(passwordLayout!.sectionScrollWidth).toBeLessThanOrEqual(
        passwordLayout!.sectionClientWidth + 1,
      )
      expect(passwordLayout!.spanRight).toBeLessThanOrEqual(passwordLayout!.sectionRight + 1)
      const shouldWrapPassword = viewport.width <= 390
      expect(!shouldWrapPassword || passwordLayout!.lineCount > 1).toBe(true)
      expect(hintLayout).not.toBeNull()
      expect(hintLayout!.expandedAttribute).toBe('true')
      expect(hintLayout!.hintVisible).toBe(true)
      expectNoHorizontalOverflowMetrics(hintOverflow, `${viewport.name} 记忆提示展开`)
      expectTouchTargetViolations(hintTouchTargetViolations, `${viewport.name} 记忆提示展开`)
      expect(hintLayout!.itemCount).toBe(12)
      expect(hintLayout!.itemsOverflow).toBe(0)
      expect(hintLayout!.hintScrollWidth).toBeLessThanOrEqual(hintLayout!.hintClientWidth + 1)
      expect(hintLayout!.sectionScrollWidth).toBeLessThanOrEqual(hintLayout!.sectionClientWidth + 1)
      expect(hintLayout!.documentScrollWidth).toBeLessThanOrEqual(hintLayout!.innerWidth)

      // 低熵长提示：纯词语预设再减到 3 词（39 bit），检查警示文本换行且不溢出。
      await clickPreset(page, '纯词语')
      await setCountWithStepper(page, '随机词语', 3)
      const lowEntropyWarning = page.locator('p', { hasText: '低于 75 bit' })
      await expect(lowEntropyWarning).toBeVisible()
      await expectNoHorizontalOverflow(page, `${viewport.name} 低熵提示`)
      const warningLayout = await lowEntropyWarning.evaluate((element) => ({
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
        right: element.getBoundingClientRect().right,
        innerWidth: window.innerWidth,
      }))
      expect(warningLayout.scrollWidth).toBeLessThanOrEqual(warningLayout.clientWidth + 1)
      expect(warningLayout.right).toBeLessThanOrEqual(warningLayout.innerWidth)

      await expectCleanNetwork(page, diagnostics, [HTML_HTTP_URL])
      recordObservation(
        testInfo,
        `A14-layout-${viewport.name}`,
        `${viewport.name}：初始/默认隐藏/最大配置隐藏/长密码揭示/记忆提示展开均无横向滚动；全部可见按钮≥44×44px；隐藏占位符固定 12 个圆点且不同长度下尺寸一致；最大五笔配置 66 字符密码${viewport.width <= 390 ? '实际换行' : '按布局未溢出'}；12 条记忆提示和低熵提示不溢出；浏览器=${browser.version()}`,
      )
    } finally {
      // 由统一 fixture 在 context 关闭前校验存储并清空 DOM。
    }
  })
}

test('A14 键盘 Tab 顺序、Enter/Space、焦点可见、Esc、无陷阱与 ARIA 状态同步', async ({
  browser,
}, testInfo) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  await installBrowserInstrumentation(page)
  const diagnostics = await attachPageDiagnostics(page)
  try {
    await page.goto(HTML_HTTP_URL)
    await expect(page.getByRole('heading', { level: 1, name: '中文密码短语生成器' })).toBeVisible()

    // 初始禁用态：符号为 0，减少符号按钮禁用；增加按钮可用。
    await expect(page.getByRole('button', { name: '减少随机符号数量', exact: true })).toBeDisabled()
    await expect(page.getByRole('button', { name: '增加随机符号数量', exact: true })).toBeEnabled()

    const initialButtonOrder = ['拼音编码', '五笔编码', '均衡', '纯词语', '增强', '128 bit 以上']
    for (const name of initialButtonOrder) {
      await page.keyboard.press('Tab')
      await expect(page.getByRole('button', { name, exact: true })).toBeFocused()
      await expectFocusedVisible(page)
    }

    // 步进器顺序：减少符号按钮因禁用被跳过，点击目标后的 Tab 顺序自然。
    const stepperOrder = [
      '减少随机词语数量',
      '增加随机词语数量',
      '减少随机数字数量',
      '增加随机数字数量',
      '增加随机符号数量',
    ]
    for (const name of stepperOrder) {
      await page.keyboard.press('Tab')
      await expect(page.getByRole('button', { name, exact: true })).toBeFocused()
    }
    for (let index = 0; index < 4; index += 1) {
      await page.keyboard.press('Tab')
    }
    await expect(generateButton(page)).toBeFocused()
    await expectFocusedVisible(page)

    // Enter 激活生成，焦点保持在生成按钮。
    await page.keyboard.press('Enter')
    await expect(resultSection(page)).toBeVisible()
    await expect(placeholderSpan(page)).toHaveText(PLACEHOLDER)
    await expect(passwordSpan(page)).toHaveCount(0)

    // Tab 到显示按钮，Enter 揭示密码；Esc 不应清除结果或隐藏秘密；Space 隐藏。
    await page.keyboard.press('Tab')
    await expect(showButton(page)).toBeFocused()
    await expectFocusedVisible(page)
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => {
      const active = document.activeElement
      return active instanceof HTMLButtonElement && (active.textContent ?? '').trim() === '隐藏'
    })
    const focusedAfterReveal = await readActiveElement(page)
    const revealedState = await readKeyboardRevealedState(page)
    await page.keyboard.press('Escape')
    await page.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0))),
    )
    const afterEscapeState = await readKeyboardRevealedState(page)
    await page.keyboard.press('Space')
    await placeholderSpan(page).waitFor({ state: 'visible' })
    await page.waitForFunction(() => {
      const active = document.activeElement
      return active instanceof HTMLButtonElement && (active.textContent ?? '').trim() === '显示'
    })
    const focusedAfterHide = await readActiveElement(page)

    expect(focusedAfterReveal.label).toBe('隐藏')
    expect(focusedAfterReveal.focusVisible).toBe(true)
    expect(revealedState.passwordVisible).toBe(true)
    expect(afterEscapeState.passwordVisible, 'Esc 不应隐藏密码').toBe(true)
    expect(afterEscapeState.resultVisible, 'Esc 不应清除结果').toBe(true)
    expect(afterEscapeState.statusText).not.toContain(CLEARED_TEXT)
    expect(focusedAfterHide.label).toBe('显示')
    await expect(placeholderSpan(page)).toHaveText(PLACEHOLDER)
    await expect(showButton(page)).toBeFocused()

    // 结果区后续顺序：复制、清除、展开记忆提示。
    await page.keyboard.press('Tab')
    await expect(copyButton(page)).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(clearButton(page)).toBeFocused()
    await page.keyboard.press('Tab')
    const hintToggle = page.getByRole('button', { name: '展开记忆提示', exact: true })
    await expect(hintToggle).toBeFocused()
    await expect(hintToggle).toHaveAttribute('aria-controls', 'memory-hint')
    await expect(hintToggle).toHaveAttribute('aria-expanded', 'false')
    await expectFocusedVisible(page)

    // Enter 展开记忆提示，Space 收起，aria-expanded 同步。
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: '收起记忆提示', exact: true })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    await expect(memoryHint(page)).toBeVisible()
    await page.keyboard.press('Space')
    await expect(page.getByRole('button', { name: '展开记忆提示', exact: true })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
    await expect(memoryHint(page)).toHaveCount(0)

    // 从记忆提示按钮继续 Tab，越过信息区并离开页面后回到首个按钮，证明无键盘陷阱。
    const tabSequence: ActiveElementInfo[] = []
    for (let index = 0; index < 12; index += 1) {
      await page.keyboard.press('Tab')
      tabSequence.push(await readActiveElement(page))
    }
    const consecutiveDistinct = tabSequence.every(
      (item, index) => index === 0 || item.identity !== tabSequence[index - 1]!.identity,
    )
    expect(consecutiveDistinct, '连续 Tab 不应停留在同一焦点元素').toBe(true)
    const bodyIndex = tabSequence.findIndex((item) => item.tag === 'BODY')
    expect(bodyIndex, 'Tab 应能离开页面焦点链（到达 body）而不是陷入陷阱').toBeGreaterThanOrEqual(0)
    const buttonAfterBody = tabSequence.slice(bodyIndex + 1).find((item) => item.tag === 'BUTTON')
    expect(buttonAfterBody, 'Tab 应在离开页面后回到首个按钮').toBeDefined()

    // 点击验证 aria-pressed 同步。
    await page.getByRole('button', { name: '五笔编码', exact: true }).click()
    await expect(page.getByRole('button', { name: '五笔编码', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(page.getByRole('button', { name: '拼音编码', exact: true })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    await page.getByRole('button', { name: '拼音编码', exact: true }).click()
    await expect(page.getByRole('button', { name: '拼音编码', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await page.getByRole('button', { name: '增强', exact: true }).click()
    await expect(page.getByRole('button', { name: '增强', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(page.getByRole('button', { name: '均衡', exact: true })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    await page.getByRole('button', { name: '均衡', exact: true }).click()
    await expect(page.getByRole('button', { name: '均衡', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    // 禁用态同步：增加符号后减少按钮启用，减回 0 后重新禁用。
    const symbolOutput = page.locator('output[aria-label="随机符号当前数量"]')
    await expect(symbolOutput).toHaveText('0')
    await page.getByRole('button', { name: '增加随机符号数量', exact: true }).click()
    await expect(symbolOutput).toHaveText('1')
    await expect(page.getByRole('button', { name: '减少随机符号数量', exact: true })).toBeEnabled()
    await page.getByRole('button', { name: '减少随机符号数量', exact: true }).click()
    await expect(symbolOutput).toHaveText('0')
    await expect(page.getByRole('button', { name: '减少随机符号数量', exact: true })).toBeDisabled()

    await expectCleanNetwork(page, diagnostics, [HTML_HTTP_URL])
    recordObservation(
      testInfo,
      'A14-keyboard',
      `390x844：Tab 顺序、Enter/Space 激活、焦点指示可见、Esc 不清除、aria-expanded/aria-pressed/禁用态同步、记忆提示收起后可 Tab 越过信息区到达 body 并回到首个按钮（无陷阱）；浏览器=${browser.version()}`,
    )
  } finally {
    // 由统一 fixture 在 context 关闭前校验存储并清空 DOM。
  }
})
