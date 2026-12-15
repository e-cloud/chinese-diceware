/**
 * S1 临时最小构建脚本：调用 Vite（含 vite-plugin-singlefile）生成单文件 HTML，
 * 并复制为 dist/index.html。S4 会用正式的候选构建、CSP 组装与产物检查脚本替换本文件。
 */
import { cp, mkdir, readdir, readFile, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { build } from 'vite'

const rootDir = resolve(import.meta.dirname, '..')
const webOutDir = resolve(rootDir, '.build/web')
const distDir = resolve(rootDir, 'dist')

// 先移除旧产物，避免构建失败时留下可被误用的旧 dist
await rm(distDir, { recursive: true, force: true })

await build({
  root: rootDir,
  configFile: resolve(rootDir, 'vite.config.ts'),
  logLevel: 'info',
})

const outputs = await readdir(webOutDir)
if (outputs.length !== 1 || outputs[0] !== 'index.html') {
  throw new Error(`单文件构建失败：.build/web 期望只有 index.html，实际为 ${outputs.join(', ')}`)
}

const htmlPath = resolve(webOutDir, 'index.html')
const html = await readFile(htmlPath, 'utf8')

// 最小单文件断言：不允许外部脚本/样式引用或 modulepreload
if (
  /<script[^>]+\bsrc\s*=/.test(html) ||
  /<link[^>]+rel=["']stylesheet["'][^>]*\bhref\s*=/.test(html) ||
  /<link[^>]+\brel=["'](?:modulepreload|preload)["']/.test(html)
) {
  throw new Error('单文件构建失败：产物仍包含外部脚本/样式引用或预加载标签')
}

await mkdir(distDir, { recursive: true })
await cp(htmlPath, resolve(distDir, 'index.html'))

console.log('S1 候选构建完成：dist/index.html')
