// A13 正向：生产产物在 file:// 与 HTTP 下正常加载、无 CSP 违规、授权脚本与样式实际生效。
import { expect, test } from './fixtures'

import {
  BASE_URL,
  HTML_FILE_URL,
  HTML_HTTP_URL,
  INDEX_FILE_URL,
  attachPageDiagnostics,
  expectedEntropyBits,
  expectCleanNetwork,
  formatEntropy,
  generatePassphrase,
  installBrowserInstrumentation,
  readCandidateReportCsp,
  readCspViolations,
  readResultMetrics,
  recordObservation,
  resultSection,
} from './support'

const DEFAULT_CONFIG = { wordCount: 5, digitCount: 6, symbolCount: 0 }

const CASES = [
  {
    name: 'file:// chinese-diceware.html',
    url: HTML_FILE_URL,
    allowedDocuments: [HTML_FILE_URL],
    offline: true,
  },
  {
    name: 'file:// index.html',
    url: INDEX_FILE_URL,
    allowedDocuments: [INDEX_FILE_URL],
    offline: true,
  },
  {
    name: 'HTTP chinese-diceware.html',
    url: HTML_HTTP_URL,
    allowedDocuments: [HTML_HTTP_URL],
    offline: false,
  },
  {
    name: 'HTTP 根路径 /',
    url: `${BASE_URL}/`,
    allowedDocuments: [`${BASE_URL}/`],
    offline: false,
  },
] as const

for (const item of CASES) {
  test(`A13 正向 ${item.name} 加载、无违规且授权脚本/样式生效`, async ({ browser }, testInfo) => {
    const context = await browser.newContext({ offline: item.offline })
    const page = await context.newPage()
    await installBrowserInstrumentation(page)
    const diagnostics = await attachPageDiagnostics(page)
    await page.goto(item.url)
    await expect(page.getByRole('heading', { level: 1, name: '中文密码短语生成器' })).toBeVisible()

    const reportCsp = await readCandidateReportCsp()
    await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute(
      'content',
      reportCsp.content,
    )

    // 授权脚本生效：真实点击生成并得到带长度/熵的结果（Vue 事件与渲染均由内联脚本驱动）。
    await generatePassphrase(page)
    await expect(resultSection(page)).toContainText('拼音编码')
    const metrics = await readResultMetrics(page)
    expect(metrics.entropyText).toBe(formatEntropy(expectedEntropyBits(DEFAULT_CONFIG)))

    // 点击后指针仍停在按钮上，hover 会触发 0.15s 背景色过渡；先移开指针并等待回到静止态，避免采到过渡中间色。
    await page.mouse.move(0, 0)
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const generate = document.querySelector('button.btn-primary.btn-block')
          return generate === null ? null : getComputedStyle(generate).backgroundColor
        }),
      )
      .toBe('rgb(51, 103, 153)')

    // 授权样式生效：Tailwind 工具类来自被哈希的内联样式；CSP 阻止样式时这些计算值会回落。
    const styleProbe = await page.evaluate(() => {
      const main = document.querySelector('main.page')
      const generate = document.querySelector('button.btn-primary.btn-block')
      if (main === null || generate === null) return null
      const mainStyle = getComputedStyle(main)
      const bodyStyle = getComputedStyle(document.body)
      const buttonStyle = getComputedStyle(generate)
      const buttonRect = generate.getBoundingClientRect()
      return {
        mainPaddingTop: mainStyle.paddingTop,
        bodyBackgroundImage: bodyStyle.backgroundImage,
        bodyColor: bodyStyle.color,
        buttonHeight: Math.round(buttonRect.height),
        buttonBackground: buttonStyle.backgroundColor,
        buttonColor: buttonStyle.color,
      }
    })
    expect(styleProbe).not.toBeNull()
    expect(styleProbe?.mainPaddingTop).toBe('32px')
    expect(styleProbe?.bodyBackgroundImage).toContain('linear-gradient')
    expect(styleProbe?.bodyColor).toBe('rgb(15, 23, 42)')
    expect(styleProbe?.buttonHeight).toBeGreaterThanOrEqual(44)
    expect(styleProbe?.buttonBackground).toBe('rgb(51, 103, 153)')
    expect(styleProbe?.buttonColor).toBe('rgb(255, 255, 255)')

    expect(await readCspViolations(page)).toEqual([])
    await expectCleanNetwork(page, diagnostics, item.allowedDocuments)
    recordObservation(
      testInfo,
      `A13-positive-${item.name}`,
      `meta CSP 与候选报告逐字符一致；生成结果正常；计算样式显示 OnePass 浅青蓝渐变背景、深蓝主按钮、按钮高度≥44px；零 CSP 违规、零额外请求；浏览器=${browser.version()}`,
    )
  })
}
