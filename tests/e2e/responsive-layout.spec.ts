// 响应式布局与会话体验：Desktop 双栏 + 说明 Tab，Mobile 单列 + 生成后自动滚动 + 说明 Collapse。
import type { Page, TestInfo } from '@playwright/test'

import { expect, test } from './fixtures'

import {
  HTML_HTTP_URL,
  PLACEHOLDER,
  attachPageDiagnostics,
  expectCleanNetwork,
  generateButton,
  installBrowserInstrumentation,
  passwordSpan,
  placeholderSpan,
  recordObservation,
  resultSection,
} from './support'

const VIEWPORTS = [
  { name: '320x568', width: 320, height: 568, desktop: false },
  { name: '390x844', width: 390, height: 844, desktop: false },
  { name: '768x1024', width: 768, height: 1024, desktop: false },
  { name: '1024x768', width: 1024, height: 768, desktop: true },
  { name: '1280x800', width: 1280, height: 800, desktop: true },
  { name: '1440x900', width: 1440, height: 900, desktop: true },
] as const

interface RectMeasurement {
  top: number
  bottom: number
  left: number
  right: number
  width: number
  height: number
}

interface TouchViolation {
  label: string
  width: number
  height: number
}

interface LayoutMeasurement {
  innerWidth: number
  documentScrollWidth: number
  bodyScrollWidth: number
  gridColumns: number
  config: RectMeasurement | null
  resultColumn: RectMeasurement | null
  grid: RectMeasurement | null
  infoCard: RectMeasurement | null
  emptyStateVisible: boolean
  tablistVisible: boolean
  tabpanelCount: number
  disclosureCount: number
  openDisclosureCount: number
  buttonViolations: TouchViolation[]
  summaryViolations: TouchViolation[]
}

async function installScrollSpy(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const state = window as unknown as { __scrollCalls?: Array<unknown> }
    state.__scrollCalls = []
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (
      this: Element,
      options?: boolean | ScrollIntoViewOptions,
    ): void {
      state.__scrollCalls?.push(options ?? null)
      original.call(this, options)
    }
  })
}

async function readScrollCalls(page: Page): Promise<unknown[]> {
  return page.evaluate(
    () => (window as unknown as { __scrollCalls?: unknown[] }).__scrollCalls ?? [],
  )
}

async function measureLayout(page: Page): Promise<LayoutMeasurement> {
  return page.evaluate(() => {
    const toRect = (element: Element | null): RectMeasurement | null => {
      if (element === null) return null
      const rect = element.getBoundingClientRect()
      return {
        top: Math.round(rect.top * 10) / 10,
        bottom: Math.round(rect.bottom * 10) / 10,
        left: Math.round(rect.left * 10) / 10,
        right: Math.round(rect.right * 10) / 10,
        width: Math.round(rect.width * 10) / 10,
        height: Math.round(rect.height * 10) / 10,
      }
    }
    const isVisible = (element: Element): boolean => element.getClientRects().length > 0
    const grid = document.querySelector('.layout-grid')
    const config = document.querySelector('.config-column > .card')
    const resultColumn = document.querySelector('.result-column')
    const emptyState = document.querySelector('section[aria-labelledby="result-empty-heading"]')
    const tablist = document.querySelector('[role="tablist"]')
    const buttonViolations = Array.from(document.querySelectorAll('button'))
      .filter(isVisible)
      .map((button) => {
        const rect = button.getBoundingClientRect()
        return {
          label: button.getAttribute('aria-label') ?? (button.textContent ?? '').trim(),
          width: Math.round(rect.width * 10) / 10,
          height: Math.round(rect.height * 10) / 10,
        }
      })
      .filter((button) => button.width < 44 || button.height < 44)
    const summaryViolations = Array.from(
      document.querySelectorAll('details.info-disclosure > summary'),
    )
      .filter(isVisible)
      .map((summary) => {
        const rect = summary.getBoundingClientRect()
        return {
          label: (summary.textContent ?? '').trim(),
          width: Math.round(rect.width * 10) / 10,
          height: Math.round(rect.height * 10) / 10,
        }
      })
      .filter((summary) => summary.width < 44 || summary.height < 44)
    const disclosures = Array.from(document.querySelectorAll('details.info-disclosure'))
    return {
      innerWidth: window.innerWidth,
      documentScrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      gridColumns: grid === null ? 0 : getComputedStyle(grid).gridTemplateColumns.split(' ').length,
      config: toRect(config),
      resultColumn: toRect(resultColumn),
      grid: toRect(grid),
      infoCard: toRect(document.querySelector('main.page > .card')),
      emptyStateVisible: emptyState !== null && isVisible(emptyState),
      tablistVisible: tablist !== null && isVisible(tablist),
      tabpanelCount: Array.from(document.querySelectorAll('[role="tabpanel"]')).filter(isVisible)
        .length,
      disclosureCount: disclosures.length,
      openDisclosureCount: disclosures.filter((details) => details.hasAttribute('open')).length,
      buttonViolations,
      summaryViolations,
    }
  })
}

async function expectResultColumnScrolledIntoView(page: Page): Promise<void> {
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const element = document.querySelector('.result-column')
          if (element === null) return false
          const top = Math.round(element.getBoundingClientRect().top)
          const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
          const atMaxScroll = window.scrollY >= maxScroll - 2
          return top >= 8 && (top <= 40 || (atMaxScroll && top < window.innerHeight))
        }),
      { message: '结果列应滚动到顶部附近；页面已滚到底时至少应进入视口' },
    )
    .toBe(true)
}

test.beforeEach(async ({ page }) => {
  await installBrowserInstrumentation(page)
})

async function verifyViewportLayouts(page: Page, testInfo: TestInfo): Promise<void> {
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await page.goto(HTML_HTTP_URL)
    await expect(page.getByRole('heading', { level: 1, name: '中文密码短语生成器' })).toBeVisible()
    const layout = await measureLayout(page)

    expect(layout.innerWidth, viewport.name).toBe(viewport.width)
    expect(layout.documentScrollWidth, `${viewport.name} 文档不应横向溢出`).toBeLessThanOrEqual(
      layout.innerWidth,
    )
    expect(layout.bodyScrollWidth, `${viewport.name} body 不应横向溢出`).toBeLessThanOrEqual(
      layout.innerWidth,
    )
    expect(layout.buttonViolations, `${viewport.name} 可见按钮应≥44×44px`).toEqual([])
    expect(layout.summaryViolations, `${viewport.name} 折叠标题应整行且≥44px 高`).toEqual([])
    expect(layout.config, `${viewport.name} 缺少参数卡片`).not.toBeNull()
    expect(layout.grid, `${viewport.name} 缺少布局网格`).not.toBeNull()
    expect(layout.infoCard, `${viewport.name} 缺少说明通栏卡片`).not.toBeNull()

    if (viewport.desktop) {
      expect(layout.gridColumns, `${viewport.name} 应为双栏`).toBe(2)
      expect(layout.resultColumn, `${viewport.name} 应保留桌面结果列`).not.toBeNull()
      expect(
        Math.abs(layout.resultColumn!.top - layout.config!.top),
        `${viewport.name} 两栏顶部应对齐`,
      ).toBeLessThanOrEqual(1)
      expect(
        Math.abs(layout.resultColumn!.width - layout.config!.width),
        `${viewport.name} 两栏应约 1:1`,
      ).toBeLessThanOrEqual(1.5)
      expect(layout.resultColumn!.left, `${viewport.name} 结果列应在参数列右侧`).toBeGreaterThan(
        layout.config!.right,
      )
      expect(layout.emptyStateVisible, `${viewport.name} 应有桌面空状态`).toBe(true)
      expect(layout.tablistVisible, `${viewport.name} 应有说明 Tab`).toBe(true)
      expect(layout.tabpanelCount, `${viewport.name} 应只显示一个说明面板`).toBe(1)
      expect(layout.disclosureCount, `${viewport.name} 不应出现移动端 Collapse`).toBe(0)
      expect(
        Math.abs(layout.infoCard!.width - layout.grid!.width),
        `${viewport.name} 说明卡片应与整体网格同宽`,
      ).toBeLessThanOrEqual(1.5)
    } else {
      expect(layout.gridColumns, `${viewport.name} 应为单栏`).toBe(1)
      expect(layout.resultColumn, `${viewport.name} 未生成前不应渲染结果列`).toBeNull()
      expect(layout.emptyStateVisible, `${viewport.name} 不应显示桌面空状态`).toBe(false)
      expect(layout.tablistVisible, `${viewport.name} 不应出现桌面说明 Tab`).toBe(false)
      expect(layout.tabpanelCount, `${viewport.name} 不应有桌面说明面板`).toBe(0)
      expect(layout.disclosureCount, `${viewport.name} 应显示三个说明 Collapse`).toBe(3)
      expect(layout.openDisclosureCount, `${viewport.name} 说明 Collapse 默认应全部收起`).toBe(0)
      expect(
        Math.abs(layout.infoCard!.width - layout.grid!.width),
        `${viewport.name} 说明卡片应与内容同宽`,
      ).toBeLessThanOrEqual(1.5)
    }
  }
  recordObservation(
    testInfo,
    'responsive-layout-viewports',
    '320/390/768 单列无空结果卡、说明 Collapse 默认收起；1024/1280/1440 双栏约 1:1 顶对齐、桌面空状态与说明 Tab；六视口无横向溢出且按钮/折叠标题触控≥44px',
  )
}

// 断言位于 verifyViewportLayouts 辅助函数中，避免在测试体内堆叠条件分支。
// eslint-disable-next-line playwright/expect-expect
test('响应式布局六视口：列数、空状态、说明形态、触控目标与无横向溢出', async ({
  page,
}, testInfo) => {
  await verifyViewportLayouts(page, testInfo)
})

async function verifyGeneratedLayout(page: Page, testInfo: TestInfo): Promise<void> {
  await installScrollSpy(page)
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await page.goto(HTML_HTTP_URL)
    await expect(resultSection(page)).toHaveCount(0)
    await generateButton(page).click()
    await expect(resultSection(page)).toBeVisible()
    await expect(placeholderSpan(page)).toHaveText(PLACEHOLDER)
    await expect(passwordSpan(page)).toHaveCount(0)

    if (viewport.desktop) {
      expect(await readScrollCalls(page), `${viewport.name} 桌面端不应自动滚动`).toEqual([])
      const layout = await measureLayout(page)
      expect(layout.emptyStateVisible, `${viewport.name} 生成后空状态应消失`).toBe(false)
      expect(layout.resultColumn, `${viewport.name} 应显示结果列`).not.toBeNull()
      expect(layout.gridColumns, `${viewport.name} 生成后仍应双栏`).toBe(2)
      expect(
        Math.abs(layout.resultColumn!.top - layout.config!.top),
        `${viewport.name} 生成后两栏顶部仍对齐`,
      ).toBeLessThanOrEqual(1)
      expect(layout.documentScrollWidth, `${viewport.name} 生成后不应横向溢出`).toBeLessThanOrEqual(
        layout.innerWidth,
      )
    } else {
      await expectResultColumnScrolledIntoView(page)
      const calls = await readScrollCalls(page)
      expect(calls, `${viewport.name} 应调用一次原生 scrollIntoView`).toHaveLength(1)
      expect(calls[0], `${viewport.name} 应平滑对齐到顶部`).toMatchObject({
        block: 'start',
        behavior: 'smooth',
      })
      const layout = await measureLayout(page)
      expect(layout.config, `${viewport.name} 缺少参数卡片`).not.toBeNull()
      expect(layout.resultColumn, `${viewport.name} 生成后应显示结果列`).not.toBeNull()
      expect(layout.resultColumn!.top, `${viewport.name} 结果应位于参数卡片之后`).toBeGreaterThan(
        layout.config!.bottom,
      )
      expect(layout.gridColumns, `${viewport.name} 生成后仍应单栏`).toBe(1)
      expect(layout.documentScrollWidth, `${viewport.name} 生成后不应横向溢出`).toBeLessThanOrEqual(
        layout.innerWidth,
      )
      expect(layout.tablistVisible, `${viewport.name} 移动端不应出现 Tab`).toBe(false)

      if (viewport.width === 390) {
        await page.evaluate(() => {
          ;(window as unknown as { __scrollCalls?: unknown[] }).__scrollCalls = []
        })
        await generateButton(page).click()
        await expect(resultSection(page)).toBeVisible()
        await expect(placeholderSpan(page)).toHaveText(PLACEHOLDER)
        await expect(passwordSpan(page)).toHaveCount(0)
        await expectResultColumnScrolledIntoView(page)
        const regenerateCalls = await readScrollCalls(page)
        expect(regenerateCalls, '重新生成成功应再次触发滚动').toHaveLength(1)
        expect(regenerateCalls[0]).toMatchObject({ block: 'start', behavior: 'smooth' })
      }
    }
  }
  recordObservation(
    testInfo,
    'responsive-layout-generation',
    '六个视口生成后仍遮蔽：Mobile 首次与重新生成成功均调用平滑 scrollIntoView，结果列位于参数卡之后并进入视口；Desktop 保持双栏且不自动滚动；无横向溢出',
  )
}

// 断言位于 verifyGeneratedLayout 辅助函数中，避免在测试体内堆叠条件分支。
// eslint-disable-next-line playwright/expect-expect
test('生成后：移动端平滑滚动到结果并保持遮蔽，桌面双栏稳定且不自动滚动', async ({
  page,
}, testInfo) => {
  await verifyGeneratedLayout(page, testInfo)
})

test('桌面端说明 Tab：默认使用与记忆、切换不滚动、键盘可用且关于与许可完整', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await installScrollSpy(page)
  await page.goto(HTML_HTTP_URL)

  const tabs = page.getByRole('tab')
  await expect(tabs).toHaveCount(3)
  await expect(tabs).toHaveText(['使用与记忆', '安全说明', '关于及署名'])
  await expect(page.getByRole('tab', { name: '使用与记忆' })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  const panel = page.getByRole('tabpanel')
  await expect(panel).toHaveCount(1)
  await expect(panel).toContainText('生成结果无法由本工具恢复')
  await expect(panel).not.toContainText('剪贴板历史与跨设备同步可能记录秘密')
  await expect(panel.getByRole('link')).toHaveCount(0)

  await tabs.nth(1).click()
  await expect(page.getByRole('tab', { name: '安全说明' })).toHaveAttribute('aria-selected', 'true')
  await expect(panel).toHaveCount(1)
  await expect(panel).toContainText('剪贴板历史与跨设备同步可能记录秘密')
  await expect(panel).not.toContainText('生成结果无法由本工具恢复')
  await expect(panel.getByRole('link')).toHaveCount(0)

  await page.getByRole('tab', { name: '安全说明' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('tab', { name: '关于及署名' })).toBeFocused()
  await expect(page.getByRole('tab', { name: '关于及署名' })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(panel).toContainText('上游词表仓库：cfbao/chinese-diceware')
  const links = panel.getByRole('link')
  await expect(links).toHaveCount(4)
  for (const link of await links.all()) {
    await expect(link).toHaveAttribute('target', '_blank')
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  }
  await expect(panel).toContainText('以下链接将在新窗口打开外部网站：')
  const license = panel.locator('details.license-disclosure')
  await expect(license).toHaveCount(1)
  await expect(license).not.toHaveAttribute('open', '')
  await license.locator('summary').click()
  await expect(license).toHaveAttribute('open', '')
  await expect(license.locator('pre')).toContainText('Permission is hereby granted, free of charge')

  await page.getByRole('tab', { name: '关于及署名' }).focus()
  await page.keyboard.press('Home')
  await expect(page.getByRole('tab', { name: '使用与记忆' })).toBeFocused()
  await expect(page.getByRole('tab', { name: '使用与记忆' })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await page.keyboard.press('End')
  await expect(page.getByRole('tab', { name: '关于及署名' })).toBeFocused()
  expect(await readScrollCalls(page), '说明 Tab 切换不应触发自动滚动').toEqual([])

  const layout = await measureLayout(page)
  expect(layout.tabpanelCount, '桌面端一次只显示一个说明面板').toBe(1)
  expect(layout.disclosureCount, '桌面端不渲染移动端 Collapse').toBe(0)
  expect(layout.documentScrollWidth, '说明展开后不应横向溢出').toBeLessThanOrEqual(
    layout.innerWidth,
  )
  recordObservation(
    testInfo,
    'responsive-layout-desktop-info',
    '1280x800：默认使用与记忆；点击与 ArrowRight/Home/End 切换、aria-selected 与焦点同步；仅一个 tabpanel；关于四个外链与目标/rel；二级许可可展开且全文完整；切换不触发自动滚动',
  )
})

test('移动端说明 Collapse：默认收起、可多开、可收起、整行触控与二级许可完整', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await installScrollSpy(page)
  await page.goto(HTML_HTTP_URL)

  const disclosures = page.locator('details.info-disclosure')
  await expect(disclosures).toHaveCount(3)
  await expect(disclosures.locator(':scope > summary')).toHaveText([
    '使用与记忆',
    '安全说明',
    '关于及署名',
  ])
  for (let index = 0; index < 3; index += 1) {
    const details = disclosures.nth(index)
    await expect(details).not.toHaveAttribute('open', '')
    const summary = details.locator('summary').first()
    const box = await summary.boundingBox()
    expect(box, '折叠标题应可见').not.toBeNull()
    expect(box!.height, '折叠标题行高应≥44px').toBeGreaterThanOrEqual(44 - 0.5)
    expect(box!.width, '折叠标题应整行可点').toBeGreaterThanOrEqual(44)
  }

  await disclosures.nth(0).locator('summary').first().click()
  await expect(disclosures.nth(0)).toHaveAttribute('open', '')
  await expect(disclosures.nth(0).locator('.info-disclosure-body')).toContainText(
    '生成结果无法由本工具恢复',
  )
  await expect(disclosures.nth(1)).not.toHaveAttribute('open', '')

  await disclosures.nth(1).locator('summary').first().click()
  await expect(disclosures.nth(1)).toHaveAttribute('open', '')
  await expect(disclosures.nth(0)).toHaveAttribute('open', '')
  await expect(disclosures.nth(1).locator('.info-disclosure-body')).toContainText(
    '剪贴板历史与跨设备同步可能记录秘密',
  )

  await disclosures.nth(0).locator('summary').first().click()
  await expect(disclosures.nth(0)).not.toHaveAttribute('open', '')
  await expect(disclosures.nth(1)).toHaveAttribute('open', '')

  const about = disclosures.nth(2)
  await about.locator('summary').first().click()
  await expect(about).toHaveAttribute('open', '')
  await expect(about.getByRole('link')).toHaveCount(4)
  const license = about.locator('details.license-disclosure')
  await expect(license).toHaveCount(1)
  await expect(license).not.toHaveAttribute('open', '')
  await license.locator('summary').click()
  await expect(license).toHaveAttribute('open', '')
  await expect(license.locator('pre')).toContainText('Permission is hereby granted, free of charge')
  await expect(license.locator('pre')).toContainText('THE SOFTWARE IS PROVIDED "AS IS"')

  const aboutSummary = about.locator('summary').first()
  await aboutSummary.focus()
  await page.keyboard.press('Enter')
  await expect(about).not.toHaveAttribute('open', '')
  await page.keyboard.press('Space')
  await expect(about).toHaveAttribute('open', '')

  expect(await readScrollCalls(page), '展开/收起说明不应调用滚动 API').toEqual([])
  const layout = await measureLayout(page)
  expect(layout.documentScrollWidth, '说明展开后不应横向溢出').toBeLessThanOrEqual(
    layout.innerWidth,
  )
  expect(layout.summaryViolations).toEqual([])
  recordObservation(
    testInfo,
    'responsive-layout-mobile-info',
    '390x844：三个 Collapse 默认收起；点击标题可独立展开/收起并允许多开；Native details 支持键盘 Enter/Space；标题高度≥44px 且整行可点；关于四个外链、二级许可全文完整；不触发滚动',
  )
})

test('移动端 prefers-reduced-motion 使用即时滚动', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await installScrollSpy(page)
  await page.goto(HTML_HTTP_URL)

  await generateButton(page).click()
  await expect(resultSection(page)).toBeVisible()
  await expect(placeholderSpan(page)).toHaveText(PLACEHOLDER)
  await expect(passwordSpan(page)).toHaveCount(0)
  await expectResultColumnScrolledIntoView(page)
  const calls = await readScrollCalls(page)
  expect(calls).toHaveLength(1)
  expect(calls[0]).toMatchObject({ block: 'start', behavior: 'auto' })

  recordObservation(
    testInfo,
    'responsive-layout-reduced-motion',
    '390x844 + prefers-reduced-motion: reduce：生成后调用一次 scrollIntoView，behavior=auto 即时进入视口；结果保持遮蔽',
  )
})

test('断点动态切换：Tab 与 Collapse 互换、已有结果保留、不自动滚动且无横向溢出', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await installScrollSpy(page)
  await page.goto(HTML_HTTP_URL)
  await generateButton(page).click()
  await expect(resultSection(page)).toBeVisible()
  await expect(placeholderSpan(page)).toHaveText(PLACEHOLDER)
  await expect(page.locator('[role="tablist"]')).toBeVisible()

  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('[role="tablist"]')).toHaveCount(0)
  await expect(page.locator('details.info-disclosure')).toHaveCount(3)
  await expect(resultSection(page)).toBeVisible()
  await expect(placeholderSpan(page)).toHaveText(PLACEHOLDER)
  await expect(passwordSpan(page)).toHaveCount(0)
  let layout = await measureLayout(page)
  expect(layout.gridColumns, '切到移动端后应为单栏').toBe(1)
  expect(layout.resultColumn, '已有结果在移动端仍应显示').not.toBeNull()
  expect(layout.resultColumn!.top, '切到移动端后结果位于参数卡之后').toBeGreaterThan(
    layout.config!.bottom,
  )
  expect(layout.documentScrollWidth, '移动端断点下不应横向溢出').toBeLessThanOrEqual(
    layout.innerWidth,
  )

  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(page.locator('[role="tablist"]')).toBeVisible()
  await expect(page.locator('details.info-disclosure')).toHaveCount(0)
  await expect(resultSection(page)).toBeVisible()
  await expect(placeholderSpan(page)).toHaveText(PLACEHOLDER)
  await expect(passwordSpan(page)).toHaveCount(0)
  layout = await measureLayout(page)
  expect(layout.gridColumns, '切回桌面端后应恢复双栏').toBe(2)
  expect(layout.emptyStateVisible, '已有结果时不应显示空状态').toBe(false)
  expect(
    Math.abs(layout.resultColumn!.top - layout.config!.top),
    '切回桌面端后两栏顶部对齐',
  ).toBeLessThanOrEqual(1)
  expect(layout.documentScrollWidth, '桌面端断点下不应横向溢出').toBeLessThanOrEqual(
    layout.innerWidth,
  )
  expect(await readScrollCalls(page), '断点切换不应触发自动滚动').toEqual([])
  recordObservation(
    testInfo,
    'responsive-layout-breakpoint-switch',
    '1280→390→1280 动态调整视口：说明 UI 在 Tab 与 Collapse 间切换，已有遮蔽结果保持并自动变为单列/双栏布局，不自动滚动、不出现横向溢出',
  )
})

test('说明区无网络依赖：切换 Tab、展开 Collapse 不产生额外请求或 CSP 违规', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const diagnostics = await attachPageDiagnostics(page)
  await page.goto(HTML_HTTP_URL)
  const disclosures = page.locator('details.info-disclosure')
  await disclosures.nth(0).locator('summary').first().click()
  await disclosures.nth(2).locator('summary').first().click()
  await disclosures.nth(2).locator('details.license-disclosure summary').click()
  await expect(page.locator('details.license-disclosure pre')).toContainText(
    'Permission is hereby granted, free of charge',
  )
  await expectCleanNetwork(page, diagnostics, [HTML_HTTP_URL])
  recordObservation(
    testInfo,
    'responsive-layout-info-network',
    '390x844：展开使用说明、关于及署名与二级许可全文后，除主文档外零请求、零 CSP 违规、零页面异常',
  )
})
