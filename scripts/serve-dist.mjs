// 仅服务现有 dist/ 四个候选文件的本地静态服务器。
// 绑定 127.0.0.1:4173，不做 SPA fallback，不暴露目录列表、.build/、源码或任何白名单外路径。
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const HOST = '127.0.0.1'
const PORT = 4173
const DIST_DIR = resolve(import.meta.dirname, '..', 'dist')

// 白名单使用字面路径精确匹配：任何百分号编码、点段、反斜杠、查询串之外的变化都会落到 404。
const ROUTES = new Map([
  ['/', { fileName: 'index.html', contentType: 'text/html; charset=utf-8' }],
  ['/index.html', { fileName: 'index.html', contentType: 'text/html; charset=utf-8' }],
  [
    '/chinese-diceware.html',
    { fileName: 'chinese-diceware.html', contentType: 'text/html; charset=utf-8' },
  ],
  [
    '/THIRD_PARTY_NOTICES.md',
    { fileName: 'THIRD_PARTY_NOTICES.md', contentType: 'text/markdown; charset=utf-8' },
  ],
  ['/SHA256SUMS.txt', { fileName: 'SHA256SUMS.txt', contentType: 'text/plain; charset=utf-8' }],
])

function sendText(request, response, statusCode, text, extraHeaders = {}) {
  const body = Buffer.from(text, 'utf8')
  response.writeHead(statusCode, {
    'Cache-Control': 'no-store',
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': body.length,
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  })
  response.end(request.method === 'HEAD' ? undefined : body)
}

function resolveRoute(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.startsWith('/')) return null
  // 只接受 origin-form 的原始字面路径；查询串不参与匹配，但编码或点段路径不会命中白名单。
  const rawPath = rawUrl.split('?', 1)[0]
  return ROUTES.get(rawPath) ?? null
}

const server = createServer(async (request, response) => {
  try {
    const method = request.method ?? ''
    if (method !== 'GET' && method !== 'HEAD') {
      sendText(request, response, 405, 'Method Not Allowed\n', { Allow: 'GET, HEAD' })
      return
    }

    const route = resolveRoute(request.url)
    if (route === null) {
      sendText(request, response, 404, 'Not Found\n')
      return
    }

    let fileBody
    try {
      fileBody = await readFile(join(DIST_DIR, route.fileName))
    } catch (error) {
      if (error && typeof error === 'object' && error.code === 'ENOENT') {
        sendText(request, response, 404, 'Not Found\n')
        return
      }
      sendText(request, response, 500, 'Internal Server Error\n')
      return
    }

    response.writeHead(200, {
      'Cache-Control': 'no-store',
      'Content-Type': route.contentType,
      'Content-Length': fileBody.length,
      'X-Content-Type-Options': 'nosniff',
    })
    response.end(method === 'HEAD' ? undefined : fileBody)
  } catch {
    if (!response.headersSent) {
      sendText(request, response, 500, 'Internal Server Error\n')
    } else {
      response.destroy()
    }
  }
})

server.on('error', (error) => {
  if (error && typeof error === 'object' && error.code === 'EADDRINUSE') {
    console.error(`静态服务启动失败：${HOST}:${PORT} 已被占用；不会复用已有进程，请先释放该端口。`)
  } else {
    console.error(`静态服务启动失败：${error instanceof Error ? error.message : String(error)}`)
  }
  process.exit(1)
})

let shuttingDown = false
function shutdown() {
  if (shuttingDown) return
  shuttingDown = true
  server.close(() => process.exit(0))
  server.closeIdleConnections?.()
  // 兜底：若仍有活动连接，短暂等待后强制关闭，保证 Playwright webServer 停止时能退出。
  setTimeout(() => {
    server.closeAllConnections?.()
    process.exit(0)
  }, 1500).unref()
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

server.listen(PORT, HOST, () => {
  console.log(`静态服务已启动：http://${HOST}:${PORT}（仅提供 dist/ 四个白名单文件）`)
})
