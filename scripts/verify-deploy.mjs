#!/usr/bin/env node
/* global window, document */
// 部署后线上核验：HTTP 响应哈希、基本功能、CSP 零违规、仅有主文档请求，并只读记录 Service Worker 状态。
// 不记录密码、不截图、不保存 trace 或视频。
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

import { chromium } from '@playwright/test'

const SHA256_PATTERN = /^[0-9a-f]{64}$/
const DEFAULT_ATTEMPTS = 6
const DEFAULT_DELAY_MS = 10_000
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])

function sleep(ms) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms))
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function parseArguments(argv) {
  const args = {
    reportPath: undefined,
    url: undefined,
    attempts: DEFAULT_ATTEMPTS,
    delayMs: DEFAULT_DELAY_MS,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    let value
    if (token === '--url') {
      value = argv[++index]
      args.url = value
    } else if (token === '--report') {
      value = argv[++index]
      args.reportPath = value
    } else if (token === '--attempts') {
      value = argv[++index]
      args.attempts = Number(value)
    } else if (token === '--delay-ms') {
      value = argv[++index]
      args.delayMs = Number(value)
    } else {
      throw new Error(`未知参数：${token}`)
    }
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`参数 ${token} 缺少值。`)
    }
  }
  if (args.url === undefined) throw new Error('缺少 --url。')
  if (args.reportPath === undefined) throw new Error('缺少 --report。')
  if (!Number.isInteger(args.attempts) || args.attempts < 1) {
    throw new Error('--attempts 必须是正整数。')
  }
  if (!Number.isInteger(args.delayMs) || args.delayMs < 0) {
    throw new Error('--delay-ms 必须是非负整数。')
  }
  return args
}

function normalizeSiteUrl(value) {
  let parsed
  try {
    parsed = new URL(value)
  } catch {
    throw new Error(`部署 URL 非法：${value}`)
  }
  if (
    parsed.protocol !== 'https:' &&
    !(parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname))
  ) {
    throw new Error('部署 URL 必须使用 https；仅本地回环地址允许使用 http 供验证。')
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new Error('部署 URL 不得包含用户名或密码。')
  }
  parsed.hash = ''
  parsed.search = ''
  if (!parsed.pathname.endsWith('/')) parsed.pathname = `${parsed.pathname}/`
  return parsed.toString()
}

function readDeployReport(reportPath) {
  let report
  try {
    report = JSON.parse(readFileSync(resolve(reportPath), 'utf8'))
  } catch (error) {
    throw new Error(`无法读取候选报告 ${reportPath}：${error.message}`, { cause: error })
  }
  if (!SHA256_PATTERN.test(report.htmlSha256 ?? '') || !Number.isInteger(report.htmlBytes)) {
    throw new Error('候选报告缺少合法的 htmlSha256 / htmlBytes。')
  }
  if (typeof report.csp?.content !== 'string' || report.csp.content.length === 0) {
    throw new Error('候选报告缺少 csp.content，无法核对线上 CSP。')
  }
  return report
}

async function waitForDeployedHtml(siteUrl, report, attempts, delayMs) {
  let lastFailure = '未执行 HTTP 检查'
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(siteUrl, {
        redirect: 'follow',
        headers: { 'cache-control': 'no-cache', pragma: 'no-cache' },
        signal: AbortSignal.timeout(15_000),
      })
      const bytes = Buffer.from(await response.arrayBuffer())
      const actualSha256 = sha256(bytes)
      if (
        response.status === 200 &&
        bytes.length === report.htmlBytes &&
        actualSha256 === report.htmlSha256
      ) {
        return { attempts: attempt, bytes: bytes.length, sha256: actualSha256 }
      }
      lastFailure = `HTTP ${response.status}，${bytes.length} 字节，SHA-256=${actualSha256}`
    } catch (error) {
      lastFailure = error instanceof Error ? error.message : String(error)
    }
    console.error(`[verify:deploy] 第 ${attempt}/${attempts} 次 HTTP 检查未通过：${lastFailure}`)
    if (attempt < attempts) await sleep(delayMs)
  }
  throw new Error(
    `线上 HTML 与候选报告不一致（期望 ${report.htmlBytes} 字节，SHA-256=${report.htmlSha256}）：${lastFailure}`,
  )
}

async function checkSiteInBrowser(siteUrl, report) {
  const launchOptions = { headless: true }
  if (typeof process.env.CHROME_PATH === 'string' && process.env.CHROME_PATH.length > 0) {
    launchOptions.executablePath = process.env.CHROME_PATH
  } else {
    launchOptions.channel = 'chrome'
  }

  const browser = await chromium.launch(launchOptions)
  let context
  try {
    context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      deviceScaleFactor: 1,
    })
    await context.addInitScript(() => {
      window.__deploymentCspViolations = []
      document.addEventListener('securitypolicyviolation', (event) => {
        window.__deploymentCspViolations.push({
          directive: event.violatedDirective,
          blockedURI: event.blockedURI,
        })
      })
    })

    const page = await context.newPage()
    const requests = []
    const pageErrors = []
    const consoleErrors = []
    page.on('request', (request) => {
      requests.push({
        url: request.url(),
        method: request.method(),
        resourceType: request.resourceType(),
      })
    })
    page.on('pageerror', (error) => {
      pageErrors.push(error.message)
    })
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text())
    })

    await page.goto(siteUrl, { waitUntil: 'load', timeout: 30_000 })
    await page
      .getByRole('heading', { level: 1, name: '中文密码短语生成器', exact: true })
      .waitFor({ state: 'visible', timeout: 15_000 })

    const cspMeta = await page
      .locator('meta[http-equiv="Content-Security-Policy"]')
      .getAttribute('content')
    if (cspMeta !== report.csp.content) {
      throw new Error('线上页面 CSP meta 与候选报告不一致。')
    }

    await page.getByRole('button', { name: '生成密码短语', exact: true }).click()
    await page
      .getByRole('heading', { level: 2, name: '生成结果', exact: true })
      .waitFor({ state: 'visible', timeout: 10_000 })

    const hiddenPlaceholders = await page.locator('span.select-none').count()
    const revealedSecrets = await page.locator('span.whitespace-pre-wrap').count()
    if (hiddenPlaceholders !== 1 || revealedSecrets !== 0) {
      throw new Error('默认遮蔽结果未按预期渲染，或页面出现了已揭示的秘密。')
    }

    await page.getByRole('button', { name: '清除', exact: true }).click()
    await page.waitForFunction(
      () => document.querySelectorAll('span.select-none, span.whitespace-pre-wrap').length === 0,
      undefined,
      { timeout: 10_000 },
    )
    const clearedSecretNodes = await page
      .locator('span.select-none, span.whitespace-pre-wrap')
      .count()
    const emptyResultPlaceholder = page.getByText('尚未生成密码短语', { exact: true })
    if (clearedSecretNodes !== 0 || !(await emptyResultPlaceholder.isVisible())) {
      throw new Error('点击清除后结果未清空，或桌面端空结果占位未显示。')
    }

    const finalUrl = page.url()
    if (finalUrl !== siteUrl) {
      throw new Error(`页面最终 URL=${finalUrl} 与目标 URL=${siteUrl} 不一致。`)
    }
    const cspViolations = await page.evaluate(() => window.__deploymentCspViolations ?? [])
    const serviceWorker = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) {
        return { supported: false, controller: null, registrations: [] }
      }
      const controller = navigator.serviceWorker.controller?.scriptURL ?? null
      if (typeof navigator.serviceWorker.getRegistrations !== 'function') {
        return { supported: true, controller, registrations: [] }
      }
      const registrations = await navigator.serviceWorker.getRegistrations()
      return {
        supported: true,
        controller,
        registrations: registrations.map((registration) => ({
          scope: registration.scope,
          active: registration.active?.scriptURL ?? null,
          waiting: registration.waiting?.scriptURL ?? null,
          installing: registration.installing?.scriptURL ?? null,
        })),
      }
    })

    const unexpectedRequests = requests.filter(
      (request) =>
        !(
          request.url === finalUrl &&
          request.method === 'GET' &&
          request.resourceType === 'document'
        ),
    )
    if (unexpectedRequests.length > 0) {
      throw new Error(`页面出现额外网络请求：${JSON.stringify(unexpectedRequests)}`)
    }
    if (cspViolations.length > 0) {
      throw new Error(`页面出现 CSP 违规：${JSON.stringify(cspViolations)}`)
    }
    if (pageErrors.length > 0) {
      throw new Error(`页面出现未捕获错误：${JSON.stringify(pageErrors)}`)
    }
    if (consoleErrors.length > 0) {
      throw new Error(`浏览器控制台出现错误：${JSON.stringify(consoleErrors)}`)
    }

    return {
      requests: requests.length,
      cspViolations: 0,
      pageErrors: 0,
      consoleErrors: 0,
      serviceWorker,
    }
  } finally {
    await context?.close()
    await browser.close()
  }
}

async function main() {
  const args = parseArguments(process.argv.slice(2))
  const siteUrl = normalizeSiteUrl(args.url)
  const report = readDeployReport(args.reportPath)
  console.log(`[verify:deploy] 开始检查线上站点：${siteUrl}`)

  const httpCheck = await waitForDeployedHtml(siteUrl, report, args.attempts, args.delayMs)
  console.log(
    `[verify:deploy] HTTP 通过：第 ${httpCheck.attempts} 次尝试，${httpCheck.bytes} 字节，SHA-256=${httpCheck.sha256}`,
  )

  const browserCheck = await checkSiteInBrowser(siteUrl, report)
  console.log(
    `[verify:deploy] 浏览器通过：基本功能正常、CSP 零违规、仅 ${browserCheck.requests} 个主文档请求、零页面错误。`,
  )
  if (browserCheck.serviceWorker.controller !== null) {
    console.warn(
      `[verify:deploy] 注意：页面受既有 Service Worker 控制：${browserCheck.serviceWorker.controller}（只读记录，不修改注册）。`,
    )
  }
  console.log(
    `[verify:deploy] Service Worker 只读状态：${JSON.stringify(browserCheck.serviceWorker)}`,
  )
  console.log(
    `[verify:deploy] 全部通过：HTML SHA-256=${httpCheck.sha256} 与候选报告一致；部署验证仅证明本次响应与基本功能。`,
  )
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main().catch((error) => {
    console.error(`[verify:deploy] 失败：${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  })
}
