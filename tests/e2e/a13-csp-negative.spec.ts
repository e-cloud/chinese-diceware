// A13 负向：用同一 CSP 生成逻辑与哈希授权脚本/样式，逐项验证违规载体被阻止。
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { resolve } from 'node:path'

import type { Browser, BrowserContext, Page } from '@playwright/test'

import { buildCspContent, hashInlineText } from '../../scripts/lib/csp.mjs'
import { expect, test } from './fixtures'
import { PROJECT_ROOT, recordObservation } from './support'

const AUTHORIZED_SCRIPT = [
  'window.__e2eState = {',
  '  authorizedScriptRan: true,',
  '  evalAttempted: false,',
  '  evalRan: false,',
  '  evalError: null,',
  '  functionAttempted: false,',
  '  functionRan: false,',
  '  functionError: null,',
  '  fetchStarted: false,',
  '  fetchResolved: false,',
  '  fetchError: null,',
  '  scriptAttempted: false,',
  '  externalScriptRan: false,',
  '  scriptError: false,',
  '  imageAttempted: false,',
  '  imageLoaded: false,',
  '  imageError: false,',
  '  frameAttempted: false,',
  '  frameRan: false,',
  '  frameSettled: false,',
  '  inlineHandlerClicked: false,',
  '  inlineHandlerRan: false,',
  '  javascriptLinkClicked: false,',
  '  javascriptUrlRan: false,',
  '  unauthorizedInlineScriptRan: false,',
  '};',
  "document.getElementById('inline-handler').addEventListener('click', function () {",
  '  window.__e2eState.inlineHandlerClicked = true;',
  '});',
  "document.getElementById('javascript-link').addEventListener('click', function () {",
  '  window.__e2eState.javascriptLinkClicked = true;',
  '});',
  "document.getElementById('trigger-eval').addEventListener('click', function () {",
  '  window.__e2eState.evalAttempted = true;',
  '  try { window.__e2eState.evalRan = Boolean(eval("1 + 1")); }',
  '  catch (error) { window.__e2eState.evalError = error.name; }',
  '});',
  "document.getElementById('trigger-new-function').addEventListener('click', function () {",
  '  window.__e2eState.functionAttempted = true;',
  "  try { window.__e2eState.functionRan = Boolean(new Function('return 2 + 2')()); }",
  '  catch (error) { window.__e2eState.functionError = error.name; }',
  '});',
  "document.getElementById('trigger-fetch').addEventListener('click', function () {",
  '  window.__e2eState.fetchStarted = true;',
  "  fetch('/blocked/fetch').then(function () { window.__e2eState.fetchResolved = true; })",
  '    .catch(function (error) { window.__e2eState.fetchError = error.name; });',
  '});',
  "document.getElementById('trigger-script').addEventListener('click', function () {",
  '  window.__e2eState.scriptAttempted = true;',
  "  var script = document.createElement('script');",
  "  script.src = '/blocked/script.js';",
  '  script.onload = function () { window.__e2eState.externalScriptRan = true; };',
  '  script.onerror = function () { window.__e2eState.scriptError = true; };',
  '  document.head.appendChild(script);',
  '});',
  "document.getElementById('trigger-image').addEventListener('click', function () {",
  '  window.__e2eState.imageAttempted = true;',
  '  var image = new Image();',
  '  image.onload = function () { window.__e2eState.imageLoaded = true; };',
  '  image.onerror = function () { window.__e2eState.imageError = true; };',
  "  image.src = '/blocked/image.png';",
  '  document.body.appendChild(image);',
  '});',
  "document.getElementById('trigger-frame').addEventListener('click', function () {",
  '  window.__e2eState.frameAttempted = true;',
  "  var frame = document.createElement('iframe');",
  "  frame.src = '/blocked/frame.html';",
  "  frame.id = 'blocked-frame';",
  '  frame.onload = function () { window.__e2eState.frameSettled = true; };',
  '  document.body.appendChild(frame);',
  '});',
].join('\n')

const AUTHORIZED_STYLE = '#authorized-style-target { color: rgb(12, 34, 56); }'

const CSP_CONTENT = buildCspContent({
  scriptHashes: [hashInlineText(AUTHORIZED_SCRIPT)],
  styleHashes: [hashInlineText(AUTHORIZED_STYLE)],
})

function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

const FIXTURE_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${escapeAttribute(CSP_CONTENT)}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:,">
<title>A13 CSP 负向夹具</title>
<style id="authorized-style">${AUTHORIZED_STYLE}</style>
</head>
<body>
<main id="authorized-style-target">A13 夹具主内容</main>
<div id="unauthorized-style" style="color: rgb(255, 0, 0)">静态未授权内联样式</div>
<button id="inline-handler" type="button" onclick="window.__e2eState.inlineHandlerRan = true">内联事件按钮</button>
<a id="javascript-link" href="javascript:window.__e2eState.javascriptUrlRan = true">JavaScript 链接</a>
<button id="trigger-eval" type="button">eval</button>
<button id="trigger-new-function" type="button">new Function</button>
<button id="trigger-fetch" type="button">fetch</button>
<button id="trigger-script" type="button">外部脚本</button>
<button id="trigger-image" type="button">图片</button>
<button id="trigger-frame" type="button">iframe</button>
<script id="authorized-script">${AUTHORIZED_SCRIPT}</script>
</body>
</html>
`

const FRAME_HTML =
  '<!doctype html><html><body><script>window.parent.__e2eState.frameRan = true;</script></body></html>'

const FIXTURE_DIR = resolve(PROJECT_ROOT, '.build', `e2e-csp-negative-${process.pid}`)
const FIXTURE_FILES: Record<string, string | Buffer> = {
  'index.html': FIXTURE_HTML,
  'fetch.txt': 'unexpected fetch',
  'script.js': 'window.__e2eState.externalScriptRan = true;',
  'image.png': Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  ),
  'frame.html': FRAME_HTML,
}
const FIXTURE_ROUTES: Record<string, { file: string; contentType: string }> = {
  '/fixture': { file: 'index.html', contentType: 'text/html; charset=utf-8' },
  '/blocked/fetch': { file: 'fetch.txt', contentType: 'text/plain; charset=utf-8' },
  '/blocked/script.js': { file: 'script.js', contentType: 'text/javascript; charset=utf-8' },
  '/blocked/image.png': { file: 'image.png', contentType: 'image/png' },
  '/blocked/frame.html': { file: 'frame.html', contentType: 'text/html; charset=utf-8' },
}

interface FixtureState {
  authorizedScriptRan: boolean
  evalAttempted: boolean
  evalRan: boolean
  evalError: string | null
  functionAttempted: boolean
  functionRan: boolean
  functionError: string | null
  fetchStarted: boolean
  fetchResolved: boolean
  fetchError: string | null
  scriptAttempted: boolean
  externalScriptRan: boolean
  scriptError: boolean
  imageAttempted: boolean
  imageLoaded: boolean
  imageError: boolean
  frameAttempted: boolean
  frameRan: boolean
  frameSettled: boolean
  inlineHandlerClicked: boolean
  inlineHandlerRan: boolean
  javascriptLinkClicked: boolean
  javascriptUrlRan: boolean
  unauthorizedInlineScriptRan: boolean
}

const requests: string[] = []
let server: Server | undefined
let fixtureUrl = ''

test.beforeAll(async () => {
  await mkdir(FIXTURE_DIR, { recursive: true })
  await Promise.all(
    Object.entries(FIXTURE_FILES).map(([name, content]) =>
      writeFile(resolve(FIXTURE_DIR, name), content),
    ),
  )
  const created = createServer(async (request, response) => {
    try {
      const url = request.url ?? ''
      requests.push(`${request.method ?? 'GET'} ${url}`)
      const route = FIXTURE_ROUTES[url]
      if (route !== undefined) {
        const body = await readFile(resolve(FIXTURE_DIR, route.file))
        response.writeHead(200, {
          'Cache-Control': 'no-store',
          'Content-Type': route.contentType,
        })
        response.end(body)
        return
      }
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      response.end('not found')
    } catch {
      if (!response.headersSent) {
        response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' })
      }
      response.end('fixture error')
    }
  })
  created.on('clientError', (_error, socket) => {
    socket.destroy()
  })
  server = created
  await new Promise<void>((resolve, reject) => {
    created.once('error', reject)
    created.listen(0, '127.0.0.1', resolve)
  })
  const address = created.address() as AddressInfo
  fixtureUrl = `http://127.0.0.1:${address.port}/fixture`
})

test.beforeEach(() => {
  requests.length = 0
})

test.afterAll(async () => {
  try {
    if (server !== undefined) {
      const current = server
      server = undefined
      current.closeAllConnections()
      await new Promise<void>((resolvePromise) => {
        current.close(() => resolvePromise())
      })
    }
  } finally {
    await rm(FIXTURE_DIR, { recursive: true, force: true })
  }
})

async function openFixture(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto(fixtureUrl)
  return { context, page }
}

async function readFixtureState(page: Page): Promise<FixtureState> {
  return page.evaluate(() => {
    const state = (window as unknown as { __e2eState?: FixtureState }).__e2eState
    if (state === undefined) throw new Error('夹具授权脚本未运行')
    return state
  })
}

async function expectAuthorizedAssets(page: Page): Promise<void> {
  const state = await readFixtureState(page)
  expect(state.authorizedScriptRan, '授权内联脚本应已运行').toBe(true)
  const color = await page
    .locator('#authorized-style-target')
    .evaluate((element) => getComputedStyle(element).color)
  expect(color, '授权内联样式应生效').toBe('rgb(12, 34, 56)')
}

async function expectOnlyFixtureRequest(): Promise<void> {
  expect(requests, '临时服务器应只收到夹具主文档请求').toEqual(['GET /fixture'])
}

test('A13 负向夹具：授权脚本与授权样式实际生效', async ({ browser }) => {
  const { context, page } = await openFixture(browser)
  try {
    await expectAuthorizedAssets(page)
    await expectOnlyFixtureRequest()
    await expect(page.locator('#authorized-style-target')).toBeVisible()
  } finally {
    await context.close()
  }
})

test('A13 负向：未授权内联 script 被阻止', async ({ browser }) => {
  const { context, page } = await openFixture(browser)
  try {
    await expectAuthorizedAssets(page)
    const inserted = await page.evaluate(() => {
      const script = document.createElement('script')
      script.textContent = 'window.__e2eState.unauthorizedInlineScriptRan = true'
      document.body.appendChild(script)
      return true
    })
    expect(inserted).toBe(true)
    const state = await readFixtureState(page)
    expect(state.unauthorizedInlineScriptRan, '未授权内联脚本不得执行').toBe(false)
    await expectOnlyFixtureRequest()
  } finally {
    await context.close()
  }
})

test('A13 负向：eval 被阻止', async ({ browser }) => {
  const { context, page } = await openFixture(browser)
  try {
    await expectAuthorizedAssets(page)
    await page.locator('#trigger-eval').click()
    const state = await readFixtureState(page)
    expect(state.evalAttempted).toBe(true)
    expect(state.evalRan, 'eval 不得执行').toBe(false)
    expect(typeof state.evalError).toBe('string')
    await expectOnlyFixtureRequest()
  } finally {
    await context.close()
  }
})

test('A13 负向：new Function 被阻止', async ({ browser }) => {
  const { context, page } = await openFixture(browser)
  try {
    await expectAuthorizedAssets(page)
    await page.locator('#trigger-new-function').click()
    const state = await readFixtureState(page)
    expect(state.functionAttempted).toBe(true)
    expect(state.functionRan, 'new Function 不得执行').toBe(false)
    expect(typeof state.functionError).toBe('string')
    await expectOnlyFixtureRequest()
  } finally {
    await context.close()
  }
})

test('A13 负向：静态内联事件属性被阻止', async ({ browser }) => {
  const { context, page } = await openFixture(browser)
  try {
    await expectAuthorizedAssets(page)
    await page.locator('#inline-handler').click()
    const state = await readFixtureState(page)
    expect(state.inlineHandlerClicked).toBe(true)
    expect(state.inlineHandlerRan, '静态 onclick 属性不得执行').toBe(false)
    await expectOnlyFixtureRequest()
  } finally {
    await context.close()
  }
})

test('A13 负向：静态标记中的未授权 style 属性被阻止', async ({ browser }) => {
  const { context, page } = await openFixture(browser)
  try {
    await expectAuthorizedAssets(page)
    const unauthorizedColor = await page
      .locator('#unauthorized-style')
      .evaluate((element) => getComputedStyle(element).color)
    expect(unauthorizedColor, '未授权静态 style 属性不得生效').not.toBe('rgb(255, 0, 0)')
    await expectOnlyFixtureRequest()
  } finally {
    await context.close()
  }
})

test('A13 负向：javascript: URL 被阻止', async ({ browser }) => {
  const { context, page } = await openFixture(browser)
  try {
    await expectAuthorizedAssets(page)
    const beforeUrl = page.url()
    await page.locator('#javascript-link').click()
    const state = await readFixtureState(page)
    expect(state.javascriptLinkClicked).toBe(true)
    expect(state.javascriptUrlRan, 'javascript: URL 不得执行').toBe(false)
    expect(page.url()).toBe(beforeUrl)
    await expectOnlyFixtureRequest()
  } finally {
    await context.close()
  }
})

test('A13 负向：fetch、外部脚本、图片、iframe 被阻止且临时服务器零请求', async ({
  browser,
}, testInfo) => {
  const { context, page } = await openFixture(browser)
  try {
    await expectAuthorizedAssets(page)

    await page.locator('#trigger-fetch').click()
    await expect
      .poll(async () => (await readFixtureState(page)).fetchError, {
        message: 'fetch 应被 CSP 拒绝并进入 catch',
        timeout: 5_000,
      })
      .not.toBeNull()
    let state = await readFixtureState(page)
    expect(state.fetchStarted).toBe(true)
    expect(state.fetchResolved).toBe(false)
    expect(requests, 'fetch 不应到达临时服务器').toEqual(['GET /fixture'])

    await page.locator('#trigger-script').click()
    await page.locator('#trigger-image').click()
    await page.locator('#trigger-frame').click()
    await expect
      .poll(async () => {
        const current = await readFixtureState(page)
        return current.scriptError || current.externalScriptRan
      })
      .toBe(true)
    await expect
      .poll(async () => {
        const current = await readFixtureState(page)
        return current.imageError || current.imageLoaded
      })
      .toBe(true)
    await expect.poll(async () => (await readFixtureState(page)).frameSettled).toBe(true)
    state = await readFixtureState(page)
    expect(state.scriptAttempted).toBe(true)
    expect(state.externalScriptRan, '外部脚本不得加载执行').toBe(false)
    expect(state.imageAttempted).toBe(true)
    expect(state.imageLoaded, '图片不得加载').toBe(false)
    expect(state.frameAttempted).toBe(true)
    expect(state.frameRan, 'iframe 内容不得运行').toBe(false)
    expect(requests, '外部脚本、图片、iframe 均不应到达临时服务器').toEqual(['GET /fixture'])
    recordObservation(
      testInfo,
      'A13-resources',
      `fetch/外部脚本/图片/iframe 均被阻止，临时服务器只收到夹具主文档请求；浏览器=${browser.version()}`,
    )
  } finally {
    await context.close()
  }
})
