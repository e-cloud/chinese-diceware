// 静态服务器验证：白名单、内容一致性、缓存头、方法限制、路径安全与端口占用失败。
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

import { expect, test } from './fixtures'

import { BASE_URL, DIST_DIR, PROJECT_ROOT } from './support'

const FILE_ROUTES = [
  { path: '/', file: 'index.html', contentType: 'text/html; charset=utf-8' },
  { path: '/index.html', file: 'index.html', contentType: 'text/html; charset=utf-8' },
  {
    path: '/chinese-diceware.html',
    file: 'chinese-diceware.html',
    contentType: 'text/html; charset=utf-8',
  },
  {
    path: '/THIRD_PARTY_NOTICES.md',
    file: 'THIRD_PARTY_NOTICES.md',
    contentType: 'text/markdown; charset=utf-8',
  },
  { path: '/SHA256SUMS.txt', file: 'SHA256SUMS.txt', contentType: 'text/plain; charset=utf-8' },
] as const

const FORBIDDEN_PATHS = [
  '/package.json',
  '/src/main.ts',
  '/.build/e2e-fixture.txt',
  '/dist/index.html',
  '/scripts/serve-dist.mjs',
  '/.git/config',
  '/index.html/',
  '/chinese-diceware.html/',
  '/%2e%2e/package.json',
  '/..%2fpackage.json',
  '/%2e%2e%2fpackage.json',
  '/..%5cpackage.json',
  '/%69ndex.html',
  '/index%2ehtml',
  '/THIRD_PARTY_NOTICES.md%00',
] as const

for (const route of FILE_ROUTES) {
  test(`serve-dist GET ${route.path} 返回白名单文件原文与安全头`, async ({ request }) => {
    const response = await request.get(`${BASE_URL}${route.path}`)
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toBe(route.contentType)
    expect(response.headers()['cache-control']).toBe('no-store')
    expect(response.headers()['x-content-type-options']).toBe('nosniff')
    const body = await response.body()
    const expected = await readFile(resolve(DIST_DIR, route.file))
    expect(body.equals(expected)).toBe(true)
    const bodyHash = createHash('sha256').update(body).digest('hex')
    const expectedHash = createHash('sha256').update(expected).digest('hex')
    expect(bodyHash).toBe(expectedHash)
  })

  test(`serve-dist HEAD ${route.path} 返回元数据且无响应体`, async ({ request }) => {
    const response = await request.head(`${BASE_URL}${route.path}`)
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toBe(route.contentType)
    expect(response.headers()['cache-control']).toBe('no-store')
    const expected = await readFile(resolve(DIST_DIR, route.file))
    expect(response.headers()['content-length']).toBe(String(expected.length))
    expect((await response.body()).length).toBe(0)
  })
}

test('serve-dist 查询串不改变白名单匹配且路径编码保持拒绝', async ({ request }) => {
  const response = await request.get(`${BASE_URL}/index.html?e2e=1`)
  expect(response.status()).toBe(200)
  expect(response.headers()['content-type']).toBe('text/html; charset=utf-8')
  for (const path of ['/index.html%3Fe2e=1', '/index.html%2f..%2fpackage.json']) {
    const denied = await request.get(`${BASE_URL}${path}`)
    expect(denied.status(), `应拒绝 ${path}`).toBe(404)
    expect(denied.headers()['cache-control']).toBe('no-store')
  }
})

test('serve-dist 不提供目录列表、源码、构建目录或路径穿越', async ({ request }) => {
  for (const path of FORBIDDEN_PATHS) {
    const response = await request.get(`${BASE_URL}${path}`)
    expect(response.status(), `应拒绝 ${path}`).toBe(404)
    expect(response.headers()['content-type']).toBe('text/plain; charset=utf-8')
    expect(response.headers()['cache-control']).toBe('no-store')
    expect(await response.text()).toBe('Not Found\n')
  }
})

test('serve-dist 只允许 GET/HEAD，其余方法返回 405 且不提供内容', async ({ request }) => {
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS']) {
    const response = await request.fetch(`${BASE_URL}/index.html`, { method })
    expect(response.status(), `${method} 应返回 405`).toBe(405)
    expect(response.headers().allow).toBe('GET, HEAD')
    expect(response.headers()['cache-control']).toBe('no-store')
    const body = await response.text()
    expect(body).toBe('Method Not Allowed\n')
  }
})

test('serve-dist 端口被占用时明确失败且不复用已有进程', async () => {
  const result = await new Promise<{ code: number | null; output: string }>(
    (resolvePromise, reject) => {
      const child = spawn(process.execPath, ['scripts/serve-dist.mjs'], {
        cwd: PROJECT_ROOT,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      let output = ''
      child.stdout.on('data', (chunk: Buffer) => {
        output += chunk.toString()
      })
      child.stderr.on('data', (chunk: Buffer) => {
        output += chunk.toString()
      })
      const timer = setTimeout(() => {
        child.kill()
        reject(new Error('端口占用场景下静态服务子进程未在超时内退出'))
      }, 10_000)
      child.on('error', (error) => {
        clearTimeout(timer)
        reject(error)
      })
      child.on('exit', (code) => {
        clearTimeout(timer)
        resolvePromise({ code, output })
      })
    },
  )
  expect(result.code).toBe(1)
  expect(result.output).toContain('已被占用')
  expect(result.output).not.toContain('静态服务已启动')
})
