// 产物只读校验：检查 dist/ 四文件、SHA256SUMS、内联 CSP 与结构、许可/来源文本、
// 生产源码禁止模式、最终 HTML 调试标识以及 reports/release-candidate.json 与实际产物的一致性。
// 不重建、不修改 dist；可选写入 reports/artifact-check.json（仅校验结果与扫描统计）。
import { lstat, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  InlineCspError,
  normalizeText,
  validateCspContent,
  verifyArtifactHtml,
} from './lib/csp.mjs'
import {
  CANDIDATE_FILE_NAMES,
  SHA256SUMS_ENTRIES,
  decodeUtf8Strict,
  formatSha256Sums,
  parseSha256Sums,
  sha256Hex,
} from './assemble.mjs'

const PROJECT_ROOT = path.resolve(import.meta.dirname, '..')

export const REPORT_SCHEMA_VERSION = 1
export const REPORT_REQUIRED_FIELDS = Object.freeze([
  'schemaVersion',
  'result',
  'sourceCommit',
  'sourceClean',
  'htmlSha256',
  'htmlBytes',
  'indexSha256',
  'noticesSha256',
  'sha256sumsSha256',
  'files',
  'lockfileSha256',
  'lockfile',
  'toolVersions',
  'csp',
  'generatedAt',
])
export const REQUIRED_TOOL_VERSION_KEYS = Object.freeze([
  'node',
  'pnpm',
  'vite',
  'vue',
  'tailwindcss',
  'typescript',
  'vite-plugin-singlefile',
  'parse5',
])
const TOOL_VERSION_PACKAGES = Object.freeze({
  vite: 'vite',
  vue: 'vue',
  tailwindcss: 'tailwindcss',
  typescript: 'typescript',
  'vite-plugin-singlefile': 'vite-plugin-singlefile',
  parse5: 'parse5',
})

const EXPECTED_WORDLIST_IDS = ['pinyin8k', 'wubi8k']
const EXPECTED_WORDLIST_LICENSE = 'CC-BY-4.0'
const EXPECTED_UPSTREAM_LICENSE = 'GPL-3.0'
const LICENSE_DISPLAY_TOKENS = Object.freeze({
  'CC-BY-4.0': 'CC BY 4.0',
  'CC-BY-3.0': 'CC BY 3.0',
  'GPL-3.0': 'GPL-3.0',
  'GPL-2.0': 'GPL-2.0',
  MIT: 'MIT',
})
const VUE_COPYRIGHT = 'Copyright (c) 2018-present, Yuxi (Evan) You'
const TAILWIND_COPYRIGHT = 'Copyright (c) Tailwind Labs, Inc.'
const MIT_GRANT = 'Permission is hereby granted, free of charge'
const MIT_DISCLAIMER = 'THE SOFTWARE IS PROVIDED'
const NOTICES_HEADING = '第三方许可与署名声明'

/**
 * 生产源码（脚本/模板表达式）禁止模式。pattern 为源正则，flags 由校验器补 g。
 */
export const SOURCE_SCRIPT_RULES = Object.freeze([
  {
    id: 'no-math-random',
    label: 'Math.random',
    pattern: /\bMath\s*\.\s*random\b/,
    flags: '',
    scope: 'script',
  },
  {
    id: 'no-web-storage',
    label: 'localStorage/sessionStorage/indexedDB',
    pattern: /\b(?:localStorage|sessionStorage|indexedDB)\b/,
    flags: '',
    scope: 'script',
  },
  {
    id: 'no-network-api',
    label: 'fetch(/XMLHttpRequest/WebSocket/EventSource/sendBeacon',
    pattern: /\b(?:fetch\s*\(|XMLHttpRequest\b|WebSocket\b|EventSource\b|sendBeacon\b)/,
    flags: '',
    scope: 'script',
  },
  {
    id: 'no-dynamic-eval',
    label: 'eval(/new Function',
    pattern: /\b(?:eval\s*\(|new\s+Function\b)/,
    flags: '',
    scope: 'script',
  },
  {
    id: 'no-html-sink',
    label: 'innerHTML/outerHTML/insertAdjacentHTML',
    pattern: /\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b/,
    flags: '',
    scope: 'script',
  },
  {
    id: 'no-clipboard-read',
    label: 'navigator.clipboard.read',
    pattern: /\bnavigator\s*\.\s*clipboard\s*\.\s*read(?:Text)?\b/,
    flags: '',
    scope: 'script',
  },
  {
    id: 'no-exec-command',
    label: 'document.execCommand',
    pattern: /\bdocument\s*\.\s*execCommand\b/,
    flags: '',
    scope: 'script',
  },
  {
    id: 'no-document-cookie',
    label: 'document.cookie',
    pattern: /\bdocument\s*\.\s*cookie\b/,
    flags: '',
    scope: 'script',
  },
  {
    id: 'no-runtime-style',
    label: '运行时 style 操作（.style / setAttribute(style)）',
    pattern: /(?:\.style\b|setAttribute\s*\(\s*['"]style['"])/,
    flags: '',
    scope: 'script',
  },
])

export const SOURCE_TEMPLATE_RULES = Object.freeze([
  {
    id: 'no-v-html',
    label: 'v-html',
    pattern: /\bv-html\b/,
    flags: 'i',
    scope: 'template',
  },
  {
    id: 'no-v-show',
    label: 'v-show',
    pattern: /\bv-show\b/,
    flags: 'i',
    scope: 'template',
  },
  {
    id: 'no-style-binding',
    label: ':style/v-bind:style 绑定',
    pattern: /(?:^|[^A-Za-z0-9_-])(?::style|v-bind:style)\s*=/,
    flags: 'i',
    scope: 'template',
  },
  {
    id: 'no-style-attr',
    label: 'style 静态属性',
    pattern: /(?:^|[\s<])style\s*=/,
    flags: 'i',
    scope: 'template',
  },
])

/**
 * 最终 HTML 调试/测试/本机路径硬性禁止模式（命中即失败）。
 */
export const HTML_DEBUG_RULES = Object.freeze([
  {
    id: 'debug-test-marker',
    label: '__TEST__/__DEV_HOOK__',
    pattern: /__TEST__|__DEV_HOOK__/,
    flags: '',
  },
  {
    id: 'debug-fixture-path',
    label: '测试/夹具路径',
    pattern:
      /(?:^|[^A-Za-z0-9_-])(?:tests|fixtures)[\\/](?:unit|component|scripts|e2e|fixtures|fixture|helpers)[\\/]/i,
    flags: 'i',
  },
  {
    id: 'debug-test-rng',
    label: '测试 RNG 模块名',
    pattern:
      /(?:createSequenceRandomSource|createConstantRandomSource|SequenceRandomSource|CountingRandomSource)/,
    flags: '',
  },
  {
    id: 'debug-vite-client',
    label: 'vite/client 或 @vite/env',
    pattern: /vite\/client\b|@vite\/env\b/,
    flags: '',
  },
  {
    id: 'debug-hmr',
    label: 'import.meta.hot / __vite__ / import.meta.env',
    pattern: /import\.meta\.hot\b|__vite__\b|import\.meta\.env\b/,
    flags: '',
  },
  {
    id: 'debug-source-map',
    label: 'sourceMappingURL',
    pattern: /sourceMappingURL=/,
    flags: '',
  },
  {
    id: 'debug-local-absolute-path',
    label: '本机绝对路径（盘符/用户目录）',
    pattern: /[A-Za-z]:[\\/][A-Za-z0-9_.-]+|\/Users\/[^/\s"'`]+\/|\/home\/[^/\s"'`]+\//,
    flags: '',
  },
  {
    id: 'debug-localhost',
    label: 'localhost/127.0.0.1',
    pattern: /\blocalhost(?::\d+)?\b|\b127\.0\.0\.1(?::\d+)?\b/i,
    flags: 'i',
  },
])

/**
 * 最终 HTML 中通用运行时字面量的信息扫描（仅记录、供人工定位，不单独判定失败）。
 */
export const HTML_RUNTIME_INFO_RULES = Object.freeze([
  {
    id: 'info-math-random',
    label: 'Math.random',
    pattern: /\bMath\s*\.\s*random\b/,
    flags: '',
  },
  {
    id: 'info-storage',
    label: 'localStorage/sessionStorage/indexedDB/document.cookie',
    pattern: /\b(?:localStorage|sessionStorage|indexedDB|document\.cookie)\b/,
    flags: '',
  },
  {
    id: 'info-network-api',
    label: 'fetch(/XMLHttpRequest/WebSocket/EventSource/sendBeacon',
    pattern: /\b(?:fetch\s*\(|XMLHttpRequest\b|WebSocket\b|EventSource\b|sendBeacon\b)/,
    flags: '',
  },
  {
    id: 'info-dynamic-eval',
    label: 'eval(/new Function',
    pattern: /\b(?:eval\s*\(|new\s+Function\b)/,
    flags: '',
  },
  {
    id: 'info-html-sink',
    label: 'innerHTML/outerHTML/insertAdjacentHTML',
    pattern: /\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b/,
    flags: '',
  },
  {
    id: 'info-style-mutation',
    label: '.style',
    pattern: /\.style\b/,
    flags: '',
  },
])

function fail(code, message) {
  throw new InlineCspError(code, message)
}

function resolveOption(rootDir, value, fallback) {
  if (value === undefined || value === null) return path.resolve(rootDir, fallback)
  return path.resolve(rootDir, value)
}

function relativePath(rootDir, target) {
  const relative = path.relative(rootDir, target)
  if (relative === '') return '.'
  return relative.split(path.sep).join('/')
}

function compareNames(left, right) {
  return left < right ? -1 : left > right ? 1 : 0
}

function isPathInside(parent, candidate) {
  const relative = path.relative(parent, candidate)
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
}

function sanitizeMessage(error, rootDir) {
  let message = error instanceof Error ? error.message : String(error)
  const replacements = [
    rootDir,
    rootDir.replaceAll('\\', '/'),
    os.homedir(),
    os.homedir().replaceAll('\\', '/'),
  ]
  for (const value of replacements) {
    if (typeof value === 'string' && value.length >= 3) {
      message = message.split(value).join('<redacted>')
    }
  }
  return message
    .replace(/[A-Za-z]:[\\/][^\s'"`]+/g, '<redacted-path>')
    .replace(/\/Users\/[^/\s'"`]+/g, '<redacted-path>')
    .replace(/\/home\/[^/\s'"`]+/g, '<redacted-path>')
}

function ruleRegex(rule) {
  const flags = rule.flags.includes('g') ? rule.flags : `${rule.flags}g`
  return new RegExp(rule.pattern.source, flags)
}

function countOccurrences(text, token) {
  if (!text || !token) return 0
  let count = 0
  let index = -1
  while ((index = text.indexOf(token, index + 1)) !== -1) count += 1
  return count
}

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function lineNumberAt(source, index) {
  let line = 1
  for (let cursor = 0; cursor < index; cursor += 1) {
    if (source.charCodeAt(cursor) === 10) line += 1
  }
  return line
}

// 计算 JS/TS 注释区间掩码：注释内命中的规则被忽略；字符串/模板字符串内容保持参与扫描。
function buildJsCommentMask(source) {
  const mask = new Uint8Array(source.length)
  let state = 'code'
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    const next = source[index + 1]
    if (state === 'line') {
      if (char === '\n') state = 'code'
      else mask[index] = 1
      continue
    }
    if (state === 'block') {
      if (char === '*' && next === '/') {
        mask[index] = 1
        mask[index + 1] = 1
        index += 1
        state = 'code'
      } else {
        mask[index] = 1
      }
      continue
    }
    if (state === 'single' || state === 'double' || state === 'template') {
      if (char === '\\') {
        index += 1
        continue
      }
      const quote = state === 'single' ? "'" : state === 'double' ? '"' : '`'
      if (char === quote) state = 'code'
      continue
    }
    if (char === "'") state = 'single'
    else if (char === '"') state = 'double'
    else if (char === '`') state = 'template'
    else if (char === '/' && next === '/') {
      mask[index] = 1
      mask[index + 1] = 1
      index += 1
      state = 'line'
    } else if (char === '/' && next === '*') {
      mask[index] = 1
      mask[index + 1] = 1
      index += 1
      state = 'block'
    }
  }
  return mask
}

// 计算 HTML 注释区间掩码（Vue 模板）。
function buildHtmlCommentMask(source) {
  const mask = new Uint8Array(source.length)
  const pattern = /<!--[\s\S]*?(?:-->|$)/g
  for (const match of source.matchAll(pattern)) {
    for (let index = match.index; index < match.index + match[0].length; index += 1) {
      mask[index] = 1
    }
  }
  return mask
}

function collectRuleHits({ source, baseSource, offset, mask, rules, file, hitsByRule }) {
  for (const rule of rules) {
    for (const match of source.matchAll(ruleRegex(rule))) {
      if (mask[match.index] === 1) continue
      const bucket = hitsByRule.get(rule.id)
      if (!bucket) continue
      bucket.hits.push({
        file,
        line: lineNumberAt(baseSource, offset + match.index),
      })
    }
  }
}

function extractVueBlocks(source) {
  const scripts = []
  const scriptPattern = /<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi
  for (const match of source.matchAll(scriptPattern)) {
    scripts.push({
      content: match[1],
      offset: match.index + match[0].indexOf('>') + 1,
    })
  }
  const open = /<template\b[^>]*>/i.exec(source)
  let template = null
  if (open) {
    const contentStart = open.index + open[0].length
    const closeIndex = source.toLowerCase().lastIndexOf('</template')
    if (closeIndex >= contentStart) {
      template = { content: source.slice(contentStart, closeIndex), offset: contentStart }
    }
  }
  return { scripts, template }
}

const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue'])

async function collectSourceFiles(sourceDir, rootDir, addFailure) {
  const files = []
  const skipped = []
  const required = ['App.vue', 'main.ts', 'core', 'composables', 'services', 'components']
  for (const rel of required) {
    try {
      await lstat(path.join(sourceDir, rel))
    } catch {
      addFailure('source-scope-missing', `src 缺少必需覆盖项：${rel}`)
    }
  }
  const walk = async (directory) => {
    const entries = await readdir(directory, { withFileTypes: true })
    entries.sort((left, right) => compareNames(left.name, right.name))
    for (const entry of entries) {
      const fullPath = path.join(directory, entry.name)
      const relPath = relativePath(rootDir, fullPath)
      if (entry.isSymbolicLink()) {
        addFailure('source-symlink', `生产源码中不允许符号链接：${relPath}`)
        skipped.push({ file: relPath, reason: 'symlink' })
        continue
      }
      if (entry.isDirectory()) {
        await walk(fullPath)
        continue
      }
      if (!entry.isFile()) {
        skipped.push({ file: relPath, reason: '非普通文件' })
        continue
      }
      const extension = path.extname(entry.name).toLowerCase()
      if (entry.name.endsWith('.d.ts')) {
        skipped.push({ file: relPath, reason: '纯类型声明（无运行时逻辑）' })
        continue
      }
      if (/(?:^|[\\/])(?:__tests__|tests?)[\\/]|\.(?:test|spec)\.[cm]?[jt]sx?$/.test(relPath)) {
        skipped.push({ file: relPath, reason: '测试文件不纳入生产源码扫描' })
        continue
      }
      if (!SOURCE_EXTENSIONS.has(extension)) {
        skipped.push({
          file: relPath,
          reason: extension === '.css' ? '样式文件由产物结构检查覆盖' : '非脚本/模板文件',
        })
        continue
      }
      files.push({ fullPath, relPath, extension })
    }
  }
  let exists = true
  try {
    const stats = await lstat(sourceDir)
    if (stats.isSymbolicLink() || !stats.isDirectory()) {
      addFailure('source-directory', 'src 必须是常规目录（不得为符号链接）')
      exists = false
    }
  } catch {
    addFailure('source-missing', '生产源码目录 src 不存在')
    exists = false
  }
  if (exists) await walk(sourceDir)
  return { files, skipped }
}

async function scanSource({ rootDir, sourceDir, addFailure }) {
  const { files, skipped } = await collectSourceFiles(sourceDir, rootDir, addFailure)
  const allRules = [...SOURCE_SCRIPT_RULES, ...SOURCE_TEMPLATE_RULES]
  const hitsByRule = new Map(allRules.map((rule) => [rule.id, { rule, hits: [] }]))
  const scannedFiles = []

  for (const file of files) {
    let source
    try {
      source = await readFile(file.fullPath, 'utf8')
    } catch (error) {
      addFailure(
        'source-read',
        `无法读取生产源码 ${file.relPath}：${sanitizeMessage(error, rootDir)}`,
      )
      continue
    }
    scannedFiles.push({
      path: file.relPath,
      bytes: Buffer.byteLength(source, 'utf8'),
      kind: file.extension === '.vue' ? 'vue' : 'script',
    })
    const scanWith = (content, offset, rules, maskKind) => {
      if (content.trim() === '') return
      const mask = maskKind === 'html' ? buildHtmlCommentMask(content) : buildJsCommentMask(content)
      collectRuleHits({
        source: content,
        baseSource: source,
        offset,
        mask,
        rules,
        file: file.relPath,
        hitsByRule,
      })
    }
    if (file.extension === '.vue') {
      const { scripts, template } = extractVueBlocks(source)
      for (const block of scripts) {
        scanWith(block.content, block.offset, SOURCE_SCRIPT_RULES, 'js')
      }
      if (template) {
        // 模板内部的表达式同样可能调用网络/存储/HTML API，因此叠加脚本规则。
        scanWith(
          template.content,
          template.offset,
          [...SOURCE_TEMPLATE_RULES, ...SOURCE_SCRIPT_RULES],
          'html',
        )
      }
    } else {
      scanWith(source, 0, SOURCE_SCRIPT_RULES, 'js')
    }
  }

  const rules = []
  let totalHits = 0
  for (const rule of allRules) {
    const bucket = hitsByRule.get(rule.id)
    const hits = bucket.hits
    totalHits += hits.length
    rules.push({
      id: rule.id,
      label: rule.label,
      scope: rule.scope,
      pattern: rule.pattern.source,
      flags: ruleRegex(rule).flags,
      hits: hits.length,
      locations: hits.slice(0, 100),
    })
  }
  return {
    report: {
      root: relativePath(rootDir, sourceDir),
      files: scannedFiles,
      skipped,
      rules,
      totalHits,
      notes:
        '脚本规则在 JS/TS 与 Vue <script> 中扫描；模板规则及脚本规则同时扫描 Vue <template>；注释区间内的命中被忽略；字符串/模板字符串内容仍参与扫描（fail-closed）。',
    },
    rules,
  }
}

async function readJsonFile(filePath) {
  try {
    const bytes = await readFile(filePath)
    const text = decodeUtf8Strict(bytes, path.basename(filePath))
    return { ok: true, value: JSON.parse(text) }
  } catch (error) {
    return { ok: false, error }
  }
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/**
 * 读取实际安装的工具版本（node_modules/<pkg>/package.json）与 pnpm 版本。
 * 仅构建报告使用；无法确定 pnpm 或缺少已安装包时抛错。
 */
export async function collectToolVersions({ rootDir = PROJECT_ROOT, env = process.env } = {}) {
  const root = path.resolve(rootDir)
  let packageJson
  try {
    packageJson = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
  } catch {
    packageJson = {}
  }
  const userAgent = typeof env.npm_config_user_agent === 'string' ? env.npm_config_user_agent : ''
  const fromUserAgent = /\bpnpm\/(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)/.exec(userAgent)
  const fromPackageManager =
    typeof packageJson.packageManager === 'string'
      ? /^pnpm@(.+)$/.exec(packageJson.packageManager)
      : null
  const pnpm = fromUserAgent?.[1] ?? fromPackageManager?.[1] ?? null
  if (!pnpm)
    fail(
      'tool-version-missing',
      '无法确定 pnpm 版本（缺少 npm_config_user_agent 与 packageManager）',
    )
  const versions = { node: process.versions.node, pnpm }
  for (const [key, packageName] of Object.entries(TOOL_VERSION_PACKAGES)) {
    const packagePath = path.join(root, 'node_modules', packageName, 'package.json')
    let packageData
    try {
      packageData = JSON.parse(await readFile(packagePath, 'utf8'))
    } catch {
      fail('tool-version-missing', `缺少已安装包版本信息：${packageName}`)
    }
    if (typeof packageData?.version !== 'string' || packageData.version.trim() === '') {
      fail('tool-version-invalid', `已安装包缺少 version：${packageName}`)
    }
    versions[key] = packageData.version
  }
  return versions
}

/**
 * 读取 pnpm-lock.yaml 的 hash 与 lockfileVersion，并附带 package.json 的 packageManager。
 */
export async function collectLockfileInfo({ rootDir = PROJECT_ROOT, lockfilePath } = {}) {
  const root = path.resolve(rootDir)
  const resolvedPath = resolveOption(root, lockfilePath, 'pnpm-lock.yaml')
  const bytes = await readFile(resolvedPath)
  const text = bytes.toString('utf8')
  const match = /^lockfileVersion:\s*['"]?([0-9]+(?:\.[0-9]+)?)['"]?\s*$/m.exec(text)
  if (!match) fail('lockfile-format', 'pnpm-lock.yaml 缺少 lockfileVersion')
  let packageManager = null
  try {
    const packageJson = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
    if (typeof packageJson.packageManager === 'string') packageManager = packageJson.packageManager
  } catch {
    packageManager = null
  }
  return {
    path: resolvedPath,
    bytes: bytes.length,
    sha256: sha256Hex(bytes),
    lockfileVersion: match[1],
    packageManager,
  }
}

function detectPnpmVersion(packageManagerText, env = process.env) {
  const userAgent = typeof env.npm_config_user_agent === 'string' ? env.npm_config_user_agent : ''
  const fromUserAgent = /\bpnpm\/(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)/.exec(userAgent)
  const fromPackageManager =
    typeof packageManagerText === 'string' ? /^pnpm@(.+)$/.exec(packageManagerText) : null
  return fromUserAgent?.[1] ?? fromPackageManager?.[1] ?? null
}

function extractGitHubRepoName(repository) {
  try {
    const url = new URL(repository)
    if (url.protocol !== 'https:' || url.hostname !== 'github.com') return null
    const parts = url.pathname.replace(/^\/+|\/+$/g, '').split('/')
    if (parts.length !== 2) return null
    return `${parts[0]}/${parts[1].replace(/\.git$/i, '')}`
  } catch {
    return null
  }
}

async function scanHtmlDebug({ htmlText, rootDir, addCheck }) {
  const results = []
  for (const rule of HTML_DEBUG_RULES) {
    const count = [...htmlText.matchAll(ruleRegex(rule))].length
    const ok = count === 0
    results.push({
      id: rule.id,
      label: rule.label,
      pattern: rule.pattern.source,
      flags: ruleRegex(rule).flags,
      count,
      ok,
    })
    addCheck(`html-debug:${rule.id}`, ok, `最终 HTML 命中禁止标识「${rule.label}」${count} 处`)
  }
  const variants = new Set(
    [
      rootDir,
      rootDir.replaceAll('\\', '/'),
      os.homedir(),
      os.homedir().replaceAll('\\', '/'),
    ].filter((value) => typeof value === 'string' && value.length >= 3),
  )
  const leaked = [...variants].filter((value) => htmlText.includes(value))
  results.push({
    id: 'debug-workspace-path',
    label: '工作区/用户目录绝对路径',
    pattern: '<project root or homedir literal>',
    flags: '',
    count: leaked.length,
    ok: leaked.length === 0,
  })
  addCheck(
    'html-debug:debug-workspace-path',
    leaked.length === 0,
    `最终 HTML 命中共 ${leaked.length} 个本机工作区/用户目录路径`,
  )
  return results
}

function scanHtmlRuntimeInfo(htmlText) {
  const results = []
  for (const rule of HTML_RUNTIME_INFO_RULES) {
    const count = [...htmlText.matchAll(ruleRegex(rule))].length
    results.push({
      id: rule.id,
      label: rule.label,
      pattern: rule.pattern.source,
      flags: ruleRegex(rule).flags,
      count,
      note: '运行时通用字面量计数，仅作人工定位提示；网络访问由 CSP 约束强制禁止，不以字面量单独判定失败',
    })
  }
  return results
}

function addLicenseFailure(checks, failures, id, ok, message) {
  checks.push({ id, ok, ...(ok ? {} : { message }) })
  if (!ok) failures.push({ code: id, message })
}

/**
 * 只读校验候选/产物与报告。
 * 返回 { ok, result, checks, failures, warnings, scan, ... }；不抛出可预期校验错误。
 */
export async function checkArtifact(options = {}) {
  const rootDir = path.resolve(options.rootDir ?? PROJECT_ROOT)
  const distDir = resolveOption(rootDir, options.distDir, 'dist')
  const reportPath = resolveOption(
    rootDir,
    options.reportPath,
    path.join('reports', 'release-candidate.json'),
  )
  const noticesPath = resolveOption(rootDir, options.noticesPath, CANDIDATE_FILE_NAMES.notices)
  const provenancePath = resolveOption(
    rootDir,
    options.provenancePath,
    path.join('data', 'provenance.json'),
  )
  const lockfilePath = resolveOption(rootDir, options.lockfilePath, 'pnpm-lock.yaml')
  const sourceDir = resolveOption(rootDir, options.sourceDir, 'src')
  const env = options.env ?? process.env

  const checks = []
  const failures = []
  const warnings = []
  const scan = {
    source: null,
    htmlDebug: [],
    htmlRuntimeInfo: [],
    licenses: null,
    externalLinks: [],
  }

  const addCheck = (id, ok, message) => {
    checks.push({ id, ok: Boolean(ok), ...(ok ? {} : { message }) })
    if (!ok) failures.push({ code: id, message })
  }
  const addFailure = (code, message) => {
    failures.push({ code, message })
  }

  // 1. dist 目录与四文件白名单。
  let distFiles = null
  let distNames = []
  try {
    const stats = await lstat(distDir)
    if (stats.isSymbolicLink() || !stats.isDirectory()) {
      addCheck('dist-directory', false, 'dist 必须是常规目录（不得为符号链接）')
    } else {
      distNames = (await readdir(distDir)).sort(compareNames)
      const expectedNames = Object.values(CANDIDATE_FILE_NAMES).sort(compareNames)
      const missing = expectedNames.filter((name) => !distNames.includes(name))
      const extra = distNames.filter((name) => !expectedNames.includes(name))
      addCheck(
        'dist-exact-files',
        missing.length === 0 && extra.length === 0,
        `dist 必须恰好包含四个文件；缺少：[${missing.join(', ')}]；多余：[${extra.join(', ')}]`,
      )
      distFiles = {}
      for (const name of expectedNames) {
        if (!distNames.includes(name)) continue
        try {
          const filePath = path.join(distDir, name)
          const fileStats = await lstat(filePath)
          if (fileStats.isSymbolicLink() || !fileStats.isFile()) {
            addCheck('dist-file-regular', false, `${name} 必须是常规文件（不得为符号链接或目录）`)
            continue
          }
          distFiles[name] = await readFile(filePath)
        } catch (error) {
          addCheck('dist-file-read', false, `无法读取 ${name}：${sanitizeMessage(error, rootDir)}`)
        }
      }
    }
  } catch (error) {
    if (error?.code === 'ENOENT') addCheck('dist-exists', false, 'dist/ 目录不存在')
    else addCheck('dist-readable', false, `dist/ 无法读取：${sanitizeMessage(error, rootDir)}`)
  }

  const actualFiles = {}
  if (distFiles) {
    for (const name of Object.values(CANDIDATE_FILE_NAMES)) {
      if (distFiles[name]) {
        actualFiles[name] = { bytes: distFiles[name].length, sha256: sha256Hex(distFiles[name]) }
      }
    }
  }

  // 2. SHA256SUMS.txt 格式、覆盖与重算。
  if (distFiles?.[CANDIDATE_FILE_NAMES.sums]) {
    try {
      const sumsText = decodeUtf8Strict(
        distFiles[CANDIDATE_FILE_NAMES.sums],
        CANDIDATE_FILE_NAMES.sums,
      )
      const parsed = parseSha256Sums(sumsText)
      if (!parsed.ok) {
        parsed.violations.forEach((violation, index) => {
          checks.push({
            id: `sums:${violation.code}:${index}`,
            ok: false,
            message: violation.message,
          })
          failures.push({ code: violation.code, message: violation.message })
        })
      } else {
        checks.push({ id: 'sums:format', ok: true })
      }
      let canonicalOk = false
      if (parsed.ok && parsed.entries.length > 0) {
        try {
          canonicalOk = formatSha256Sums(parsed.entries) === sumsText
        } catch {
          canonicalOk = false
        }
      }
      addCheck(
        'sums:canonical',
        canonicalOk,
        'SHA256SUMS.txt 必须为稳定排序的标准格式（UTF-8、LF）',
      )
      const expectedEntryNames = new Set(SHA256SUMS_ENTRIES)
      const entryNames = new Set(parsed.entries.map((entry) => entry.name))
      const coverageOk =
        parsed.ok &&
        entryNames.size === expectedEntryNames.size &&
        [...expectedEntryNames].every((name) => entryNames.has(name))
      addCheck(
        'sums:coverage',
        coverageOk,
        `SHA256SUMS.txt 必须恰好列出：${SHA256SUMS_ENTRIES.join('、')}`,
      )
      if (coverageOk) {
        const byName = new Map(parsed.entries.map((entry) => [entry.name, entry.sha256]))
        let hashOk = true
        for (const name of SHA256SUMS_ENTRIES) {
          const actual = actualFiles[name]
          if (!actual || actual.sha256 !== byName.get(name)) {
            hashOk = false
            addFailure('sums:hash-mismatch', `SHA256SUMS.txt 中 ${name} 的哈希与实际文件不一致`)
          }
        }
        addCheck('sums:hash-match', hashOk, 'SHA256SUMS.txt 哈希与三个实际文件不一致')
      }
    } catch (error) {
      addCheck('sums:decode', false, `SHA256SUMS.txt 无法解码：${sanitizeMessage(error, rootDir)}`)
    }
  }

  // 3. 主 HTML 与 index.html 字节相同、许可文件与仓库源字节相同。
  if (distFiles?.[CANDIDATE_FILE_NAMES.html] && distFiles?.[CANDIDATE_FILE_NAMES.index]) {
    addCheck(
      'index:byte-identical',
      distFiles[CANDIDATE_FILE_NAMES.html].equals(distFiles[CANDIDATE_FILE_NAMES.index]),
      'index.html 必须与 chinese-diceware.html 字节完全相同（不得重新序列化）',
    )
  }
  // 原始字节必须是 LF；必须在 UTF-8 解码和 parse5 换行归一化之前检查，避免 CR 被静默归一化。
  if (distFiles?.[CANDIDATE_FILE_NAMES.html]) {
    addCheck(
      'html:raw-lf',
      !distFiles[CANDIDATE_FILE_NAMES.html].includes(0x0d),
      'chinese-diceware.html 原始字节不得包含 CR（0x0D），必须为 LF',
    )
  }

  let noticesSourceText = null
  try {
    const stats = await lstat(noticesPath)
    if (stats.isSymbolicLink() || !stats.isFile()) {
      addCheck('notices-source-regular', false, '仓库 THIRD_PARTY_NOTICES.md 必须是常规文件')
    }
    const noticesSourceBytes = await readFile(noticesPath)
    noticesSourceText = decodeUtf8Strict(noticesSourceBytes, CANDIDATE_FILE_NAMES.notices)
    if (distFiles?.[CANDIDATE_FILE_NAMES.notices]) {
      addCheck(
        'notices:copy',
        distFiles[CANDIDATE_FILE_NAMES.notices].equals(noticesSourceBytes),
        '产物中的 THIRD_PARTY_NOTICES.md 必须与仓库源文件字节相同',
      )
    }
  } catch (error) {
    addCheck(
      'notices-source',
      false,
      `无法读取仓库 THIRD_PARTY_NOTICES.md：${sanitizeMessage(error, rootDir)}`,
    )
  }

  // 4. HTML 结构、CSP 与锚点复核。
  let htmlText = null
  let analysis = null
  if (distFiles?.[CANDIDATE_FILE_NAMES.html]) {
    try {
      htmlText = decodeUtf8Strict(distFiles[CANDIDATE_FILE_NAMES.html], CANDIDATE_FILE_NAMES.html)
    } catch (error) {
      addCheck(
        'html:decode',
        false,
        `chinese-diceware.html 无法按严格 UTF-8 解码：${sanitizeMessage(error, rootDir)}`,
      )
    }
    if (htmlText !== null) {
      const verification = verifyArtifactHtml(htmlText)
      analysis = verification.analysis
      if (!verification.ok) {
        for (const violation of verification.violations) {
          checks.push({ id: `html:${violation.code}`, ok: false, message: violation.message })
          failures.push({ code: violation.code, message: violation.message })
        }
      } else {
        addCheck('html:structure-csp', true)
      }
      scan.externalLinks = analysis.externalLinks
      const externalValid = analysis.anchors
        .filter((anchor) => anchor.external)
        .every((anchor) => {
          const relTokens = anchor.rel.toLowerCase().split(/\s+/).filter(Boolean)
          return (
            anchor.inAbout &&
            relTokens.includes('noopener') &&
            relTokens.includes('noreferrer') &&
            !relTokens.includes('opener')
          )
        })
      addCheck(
        'external-links:about-only',
        externalValid,
        '外链 <a> 必须仅在 About 区域且 rel 同时包含 noopener 与 noreferrer',
      )
    }
  }

  // 5. 源码扫描（禁止 API/模式）。
  try {
    const scanned = await scanSource({ rootDir, sourceDir, addFailure })
    scan.source = scanned.report
    for (const rule of scanned.rules) {
      const ok = rule.hits === 0
      addCheck(
        `source-scan:${rule.id}`,
        ok,
        `生产源码命中禁止模式 ${rule.id}（${rule.label}）${rule.hits} 处`,
      )
      if (!ok) {
        for (const location of rule.locations) {
          addFailure(
            'source-forbidden',
            `${location.file}:${location.line} 命中禁止模式 ${rule.id}（${rule.label}）`,
          )
        }
      }
    }
  } catch (error) {
    addCheck('source-scan', false, `生产源码扫描失败：${sanitizeMessage(error, rootDir)}`)
  }

  // 6. 最终 HTML 调试/测试标识与本机路径扫描。
  if (htmlText !== null) {
    scan.htmlDebug = await scanHtmlDebug({ htmlText, rootDir, addCheck })
    scan.htmlRuntimeInfo = scanHtmlRuntimeInfo(htmlText)
    const infoWithHits = scan.htmlRuntimeInfo.filter((item) => item.count > 0)
    if (infoWithHits.length > 0) {
      warnings.push({
        code: 'html-runtime-literals',
        message: `最终 HTML 存在通用运行时字面量（${infoWithHits
          .map((item) => `${item.id}: ${item.count}`)
          .join('，')}）；通常来自 Vue 运行时，需结合源码扫描与 CSP 人工确认`,
      })
    }
  }

  // 7. provenance / notices 与 HTML 文本的许可、来源交叉核对。
  // fail-closed：provenance 必须为 plain object；即使缺失、非对象或字段损坏，
  // 全部 provenance 与许可检查仍必须执行，不能因真值判断被跳过。
  const provenanceResult = await readJsonFile(provenancePath)
  let provenance = {}
  if (!provenanceResult.ok) {
    addCheck(
      'provenance-json',
      false,
      `无法读取或解析 data/provenance.json：${sanitizeMessage(provenanceResult.error, rootDir)}`,
    )
  } else if (!isPlainObject(provenanceResult.value)) {
    addCheck('provenance-object', false, 'data/provenance.json 必须为 JSON 对象')
  } else {
    provenance = provenanceResult.value
    addCheck('provenance-json', true)
  }

  const htmlTextNormalized = analysis?.textNormalized ?? ''
  const noticesNormalized = noticesSourceText !== null ? normalizeText(noticesSourceText) : ''
  const htmlTextAvailable = htmlTextNormalized !== ''
  const noticesTextAvailable = noticesNormalized !== ''
  const licenseChecks = []
  const addLicenseCheck = (id, ok, message) => {
    addLicenseFailure(licenseChecks, failures, id, ok, message)
    checks.push({ id, ok, ...(ok ? {} : { message }) })
  }

  const upstream = isPlainObject(provenance.upstream) ? provenance.upstream : {}
  const repository = typeof upstream.repository === 'string' ? upstream.repository : ''
  const repoName = extractGitHubRepoName(repository)
  addLicenseCheck(
    'provenance-repository',
    Boolean(repoName),
    'provenance.upstream.repository 必须为 GitHub 仓库 URL',
  )
  const commit = typeof upstream.commit === 'string' ? upstream.commit : ''
  addLicenseCheck(
    'provenance-commit',
    /^[0-9a-f]{40}$/.test(commit),
    'provenance.upstream.commit 必须为 40 位小写 commit',
  )
  const files = Array.isArray(provenance.files) ? provenance.files : []
  const wordlists = files.filter((file) => isPlainObject(file) && file.kind === 'wordlist')
  const wordlistIds = wordlists.map((file) => file.id).filter((id) => typeof id === 'string')
  addLicenseCheck(
    'provenance-wordlists',
    EXPECTED_WORDLIST_IDS.every((id) => wordlistIds.includes(id)),
    `provenance.files 必须包含词表：${EXPECTED_WORDLIST_IDS.join('、')}`,
  )
  addLicenseCheck(
    'provenance-wordlist-licenses',
    wordlists.length > 0 &&
      wordlists.every(
        (file) => file.license === EXPECTED_WORDLIST_LICENSE && file.sourceCommit === commit,
      ),
    `provenance 词表必须绑定同一固定 commit，且许可为 ${EXPECTED_WORDLIST_LICENSE}`,
  )
  const licenses = isPlainObject(provenance.licenses) ? provenance.licenses : {}
  const wordlistLicenseId = licenses?.wordlists?.identifier
  const upstreamLicenseId = licenses?.upstreamCode?.identifier
  addLicenseCheck(
    'provenance-license-identifiers',
    wordlistLicenseId === EXPECTED_WORDLIST_LICENSE &&
      upstreamLicenseId === EXPECTED_UPSTREAM_LICENSE,
    `provenance.licenses 必须声明词表 ${EXPECTED_WORDLIST_LICENSE} 与上游程序源码 ${EXPECTED_UPSTREAM_LICENSE}`,
  )
  const wordlistLicenseToken =
    LICENSE_DISPLAY_TOKENS[EXPECTED_WORDLIST_LICENSE] ?? EXPECTED_WORDLIST_LICENSE
  const upstreamLicenseToken =
    LICENSE_DISPLAY_TOKENS[EXPECTED_UPSTREAM_LICENSE] ?? EXPECTED_UPSTREAM_LICENSE

  const verifyLicenseSource = (sourceName, sourceText, available) => {
    const label = sourceName === 'html' ? '最终 HTML 文本' : 'THIRD_PARTY_NOTICES.md'
    const checkToken = (id, token) => {
      addLicenseCheck(
        `license-${sourceName}-${id}`,
        available && Boolean(token) && sourceText.includes(token),
        `${label} 缺少必需文本：${token}`,
      )
    }
    checkToken('repository', repoName ?? '')
    checkToken('commit', commit)
    for (const id of EXPECTED_WORDLIST_IDS) checkToken(`wordlist-${id}`, id)
    checkToken('wordlist-license', wordlistLicenseToken)
    addLicenseCheck(
      `license-${sourceName}-gpl-not-reused`,
      available &&
        Boolean(upstreamLicenseToken) &&
        new RegExp(`${escapeRegExp(upstreamLicenseToken)}[^。]{0,80}未复用`).test(sourceText),
      `${label} 缺少「${upstreamLicenseToken}，未复用」说明`,
    )
    addLicenseCheck(
      `license-${sourceName}-project-mit`,
      available && /本项目[^。]{0,40}MIT[^。]{0,20}许可/.test(sourceText),
      `${label} 缺少本项目自有代码 MIT 许可说明`,
    )
    addLicenseCheck(
      `license-${sourceName}-notices-heading`,
      available && sourceText.includes(NOTICES_HEADING),
      `${label} 缺少第三方许可声明标题「${NOTICES_HEADING}」`,
    )
    checkToken('vue-copyright', VUE_COPYRIGHT)
    addLicenseCheck(
      `license-${sourceName}-vue-mit`,
      available &&
        sourceText.includes('The MIT License (MIT)') &&
        sourceText.includes(VUE_COPYRIGHT),
      `${label} 缺少随产物分发的 Vue 版权与 MIT 许可文本`,
    )
    checkToken('tailwind-copyright', TAILWIND_COPYRIGHT)
    addLicenseCheck(
      `license-${sourceName}-tailwind-mit`,
      available &&
        sourceText.includes('MIT License') &&
        sourceText.includes(TAILWIND_COPYRIGHT) &&
        countOccurrences(sourceText, MIT_GRANT) >= 3 &&
        countOccurrences(sourceText, MIT_DISCLAIMER) >= 3,
      `${label} 缺少随产物分发的 Tailwind CSS 版权与 MIT 许可文本`,
    )
    addLicenseCheck(
      `license-${sourceName}-mit-fulltexts`,
      available &&
        countOccurrences(sourceText, MIT_GRANT) >= 3 &&
        countOccurrences(sourceText, MIT_DISCLAIMER) >= 3,
      `${label} 中 MIT 许可全文数量不足（应含本项目、Vue、Tailwind 三份）`,
    )
  }

  verifyLicenseSource('html', htmlTextNormalized, htmlTextAvailable)
  verifyLicenseSource('notices', noticesNormalized, noticesTextAvailable)

  // 最终 HTML 必须是“实际内嵌”，不能只剩旁边的 notices 文件。
  addLicenseCheck(
    'license-cross-check-notices-embedded',
    htmlTextAvailable &&
      htmlTextNormalized.includes(VUE_COPYRIGHT) &&
      htmlTextNormalized.includes(TAILWIND_COPYRIGHT) &&
      htmlTextNormalized.includes(NOTICES_HEADING),
    '最终 HTML 未实际内嵌 Vue/Tailwind 版权与许可声明正文',
  )
  if (licenseChecks.length === 0) {
    addCheck('license-checks-missing', false, '许可检查未产生任何结果')
  }

  scan.licenses = {
    provenance: {
      repository: repoName,
      repositoryUrl: repository,
      commit,
      wordlists: wordlists.map((file) => ({ id: file.id, license: file.license })),
      licenses: { wordlists: wordlistLicenseId, upstreamCode: upstreamLicenseId },
    },
    checks: licenseChecks,
    htmlTextAvailable,
    noticesTextAvailable,
    method:
      '最终 HTML 为单文件 Vue SPA，许可文本内嵌在脚本字符串中；使用 parse5 提取全部文本节点（含 script/style）并归一化空白后比对，notices 文件按同口径比对。',
  }

  // 8. 报告与实际产物一致性。
  const reportInfo = await readJsonFile(reportPath)
  let report = null
  let reportSummary = {
    path: relativePath(rootDir, reportPath),
    present: false,
    result: null,
    sourceCommit: null,
    sourceClean: null,
  }
  if (!reportInfo.ok) {
    addCheck(
      'report-present',
      false,
      `无法读取或解析 release-candidate.json：${sanitizeMessage(reportInfo.error, rootDir)}`,
    )
  } else if (
    reportInfo.value === null ||
    typeof reportInfo.value !== 'object' ||
    Array.isArray(reportInfo.value)
  ) {
    addCheck('report-object', false, 'release-candidate.json 必须为 JSON 对象')
  } else {
    report = reportInfo.value
    reportSummary = {
      path: relativePath(rootDir, reportPath),
      present: true,
      result: typeof report.result === 'string' ? report.result : null,
      sourceCommit: typeof report.sourceCommit === 'string' ? report.sourceCommit : null,
      sourceClean: typeof report.sourceClean === 'boolean' ? report.sourceClean : null,
    }
    addCheck('report-object', true)
    addCheck(
      'report-schemaVersion',
      report.schemaVersion === REPORT_SCHEMA_VERSION,
      `report.schemaVersion 必须为 ${REPORT_SCHEMA_VERSION}`,
    )
    addCheck('report-result', report.result === 'PASS', 'report.result 必须为 "PASS"')
    addCheck(
      'report-sourceCommit',
      typeof report.sourceCommit === 'string' && /^[0-9a-f]{40}$/.test(report.sourceCommit),
      'report.sourceCommit 必须为 40 位小写 git commit',
    )
    const sourceCleanOk = typeof report.sourceClean === 'boolean'
    addCheck('report-sourceClean', sourceCleanOk, 'report.sourceClean 必须为布尔值')
    if (report.sourceClean === false) {
      warnings.push({
        code: 'source-clean-false',
        message:
          '报告标记 sourceClean=false：该候选来自未提交/未跟踪改动，可供开发与 E2E 使用；发布门禁由 verify:release 与 A15 另行要求干净工作区',
      })
    }
    const matchHash = (field, fileName) => {
      const actual = actualFiles[fileName]
      addCheck(
        `report-${field}`,
        Boolean(actual) && report[field] === actual.sha256,
        `report.${field} 必须与 ${fileName} 的实际 SHA-256 一致`,
      )
    }
    matchHash('htmlSha256', CANDIDATE_FILE_NAMES.html)
    matchHash('indexSha256', CANDIDATE_FILE_NAMES.index)
    matchHash('noticesSha256', CANDIDATE_FILE_NAMES.notices)
    matchHash('sha256sumsSha256', CANDIDATE_FILE_NAMES.sums)
    addCheck(
      'report-htmlBytes',
      actualFiles[CANDIDATE_FILE_NAMES.html] !== undefined &&
        report.htmlBytes === actualFiles[CANDIDATE_FILE_NAMES.html].bytes,
      'report.htmlBytes 必须与 chinese-diceware.html 的实际字节数一致',
    )

    const expectedFileNames = Object.values(CANDIDATE_FILE_NAMES)
    let filesOk =
      Boolean(report.files) && typeof report.files === 'object' && !Array.isArray(report.files)
    if (filesOk) {
      const keys = Object.keys(report.files).sort(compareNames)
      const expectedKeys = [...expectedFileNames].sort(compareNames)
      if (
        keys.length !== expectedKeys.length ||
        keys.some((key, index) => key !== expectedKeys[index])
      ) {
        filesOk = false
      } else {
        for (const name of expectedFileNames) {
          const entry = report.files[name]
          const actual = actualFiles[name]
          if (
            !entry ||
            typeof entry !== 'object' ||
            Array.isArray(entry) ||
            !actual ||
            entry.bytes !== actual.bytes ||
            entry.sha256 !== actual.sha256 ||
            Object.keys(entry).sort(compareNames).join(',') !== 'bytes,sha256'
          ) {
            filesOk = false
            break
          }
        }
      }
    }
    addCheck('report-files', filesOk, 'report.files 必须恰好覆盖四个产物文件的 bytes 与 sha256')

    let lockfileInfo = null
    try {
      lockfileInfo = await collectLockfileInfo({ rootDir, lockfilePath })
      checks.push({ id: 'lockfile-present', ok: true })
    } catch (error) {
      addCheck(
        'lockfile-present',
        false,
        `无法读取 pnpm-lock.yaml：${sanitizeMessage(error, rootDir)}`,
      )
    }
    if (lockfileInfo) {
      addCheck(
        'report-lockfileSha256',
        report.lockfileSha256 === lockfileInfo.sha256,
        'report.lockfileSha256 必须与 pnpm-lock.yaml 的实际 SHA-256 一致',
      )
      const lockOk =
        Boolean(report.lockfile) &&
        typeof report.lockfile === 'object' &&
        !Array.isArray(report.lockfile) &&
        report.lockfile.lockfileVersion === lockfileInfo.lockfileVersion
      addCheck(
        'report-lockfile',
        Boolean(lockOk),
        'report.lockfile.lockfileVersion 必须与 pnpm-lock.yaml 一致',
      )
      if (
        lockOk &&
        report.lockfile.packageManager !== undefined &&
        lockfileInfo.packageManager !== null
      ) {
        addCheck(
          'report-lockfile-packageManager',
          report.lockfile.packageManager === lockfileInfo.packageManager,
          'report.lockfile.packageManager 必须与 package.json 的 packageManager 一致',
        )
      }
      const detectedPnpm = detectPnpmVersion(lockfileInfo.packageManager, env)
      if (
        typeof report.toolVersions?.pnpm === 'string' &&
        detectedPnpm &&
        report.toolVersions.pnpm !== detectedPnpm
      ) {
        warnings.push({
          code: 'pnpm-version-mismatch',
          message: '报告中的 pnpm 版本与当前 pnpm 环境不同（仅提示）',
        })
      }
    }

    const toolVersions = report.toolVersions
    let toolsOk =
      Boolean(toolVersions) && typeof toolVersions === 'object' && !Array.isArray(toolVersions)
    if (toolsOk) {
      for (const key of REQUIRED_TOOL_VERSION_KEYS) {
        if (typeof toolVersions[key] !== 'string' || toolVersions[key].trim() === '') {
          toolsOk = false
          break
        }
      }
    }
    addCheck(
      'report-toolVersions',
      toolsOk,
      `report.toolVersions 必须包含非空字符串：${REQUIRED_TOOL_VERSION_KEYS.join(', ')}`,
    )
    if (toolsOk) {
      const unverified = []
      for (const [key, packageName] of Object.entries(TOOL_VERSION_PACKAGES)) {
        const packageResult = await readJsonFile(
          path.join(rootDir, 'node_modules', packageName, 'package.json'),
        )
        if (!packageResult.ok || typeof packageResult.value?.version !== 'string') {
          unverified.push(key)
          continue
        }
        addCheck(
          `report-toolVersions-${key}`,
          report.toolVersions[key] === packageResult.value.version,
          `report.toolVersions.${key} 必须与 node_modules/${packageName} 的实际版本一致`,
        )
      }
      if (unverified.length > 0) {
        warnings.push({
          code: 'tool-version-unverified',
          message: `环境中缺少已安装包版本信息，未能核对：${unverified.join(', ')}`,
        })
      }
      if (report.toolVersions.node !== process.versions.node) {
        warnings.push({
          code: 'node-version-mismatch',
          message: '报告中的 Node 版本与当前运行时不同（仅提示，可能为跨环境复核）',
        })
      }
    }

    const reportCsp = report.csp
    let cspOk = Boolean(reportCsp) && typeof reportCsp === 'object' && !Array.isArray(reportCsp)
    if (cspOk) {
      cspOk =
        typeof reportCsp.content === 'string' &&
        Array.isArray(reportCsp.scriptHashes) &&
        Array.isArray(reportCsp.styleHashes)
    }
    if (cspOk) {
      const parsed = validateCspContent(reportCsp.content)
      if (!parsed.ok) {
        cspOk = false
        for (const violation of parsed.violations) {
          failures.push({ code: violation.code, message: violation.message })
        }
      }
      const actualCsp = analysis?.csp
      if (!actualCsp) {
        cspOk = false
      } else if (
        reportCsp.content !== actualCsp.content ||
        reportCsp.scriptHashes.length !== actualCsp.scriptHashes.length ||
        reportCsp.scriptHashes.some((hash, index) => hash !== actualCsp.scriptHashes[index]) ||
        reportCsp.styleHashes.length !== actualCsp.styleHashes.length ||
        reportCsp.styleHashes.some((hash, index) => hash !== actualCsp.styleHashes[index])
      ) {
        cspOk = false
      }
    }
    addCheck(
      'report-csp',
      cspOk,
      'report.csp 的 content 与哈希数组必须与实际 HTML 的唯一 CSP 完全一致',
    )
    addCheck(
      'report-generatedAt',
      typeof report.generatedAt === 'string' &&
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(report.generatedAt) &&
        Number.isFinite(Date.parse(report.generatedAt)),
      'report.generatedAt 必须为 ISO 8601 UTC 时间字符串',
    )
  }

  // 9. 结果汇总与可选 artifact-check.json。
  const checkedAt = new Date().toISOString()
  const artifactSummary = {
    dist: relativePath(rootDir, distDir),
    files: actualFiles,
    htmlSha256: actualFiles[CANDIDATE_FILE_NAMES.html]?.sha256 ?? null,
    htmlBytes: actualFiles[CANDIDATE_FILE_NAMES.html]?.bytes ?? null,
    csp: analysis?.csp
      ? {
          content: analysis.csp.content,
          scriptHashes: analysis.csp.scriptHashes,
          styleHashes: analysis.csp.styleHashes,
        }
      : null,
  }
  const ok = failures.length === 0
  const result = {
    schemaVersion: 1,
    ok,
    result: ok ? 'PASS' : 'FAIL',
    checkedAt,
    paths: {
      root: '.',
      dist: relativePath(rootDir, distDir),
      report: relativePath(rootDir, reportPath),
      notices: relativePath(rootDir, noticesPath),
      provenance: relativePath(rootDir, provenancePath),
      lockfile: relativePath(rootDir, lockfilePath),
      source: relativePath(rootDir, sourceDir),
    },
    artifact: artifactSummary,
    report: reportSummary,
    checks,
    failures,
    warnings,
    scan,
    externalLinks: scan.externalLinks,
  }
  if (options.jsonPath !== undefined && options.jsonPath !== null) {
    const jsonPath = resolveOption(rootDir, options.jsonPath, '')
    let unsafe = false
    if (isPathInside(distDir, jsonPath) || jsonPath === distDir) unsafe = true
    for (const inputPath of [reportPath, noticesPath, provenancePath, lockfilePath]) {
      if (jsonPath === inputPath) unsafe = true
    }
    if (unsafe) {
      addCheck(
        'artifact-check-report-path',
        false,
        'artifact-check.json 输出路径不得指向 dist/ 或现有输入文件',
      )
      const failedResult = { ...result, ok: false, result: 'FAIL', failures, checks }
      return failedResult
    }
    try {
      await mkdir(path.dirname(jsonPath), { recursive: true })
      const payload = {
        ...result,
        result: failures.length === 0 ? 'PASS' : 'FAIL',
        ok: failures.length === 0,
      }
      await writeFile(jsonPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
    } catch (error) {
      addCheck(
        'artifact-check-report-write',
        false,
        `无法写入 artifact-check.json：${sanitizeMessage(error, rootDir)}`,
      )
      return { ...result, ok: false, result: 'FAIL', failures, checks }
    }
  }

  return result
}

function parseCliArgs(argv) {
  const parsed = {
    rootDir: PROJECT_ROOT,
    distDir: undefined,
    reportPath: undefined,
    jsonPath: undefined,
    writeJson: true,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (token === '--help' || token === '-h') return { help: true }
    if (token === '--no-json') {
      parsed.writeJson = false
      continue
    }
    const next = argv[index + 1]
    if (next === undefined) fail('cli-arg', `参数 ${token} 缺少取值`)
    index += 1
    if (token === '--root') parsed.rootDir = path.resolve(next)
    else if (token === '--dist') parsed.distDir = next
    else if (token === '--report') parsed.reportPath = next
    else if (token === '--json') parsed.jsonPath = next
    else fail('cli-arg', `未知参数：${token}`)
  }
  return parsed
}

const HELP_TEXT = `用法：node scripts/check-artifact.mjs [--root <dir>] [--dist <path>] [--report <path>] [--json <path>] [--no-json]
  --root    项目根目录（默认：本脚本所在仓库根）
  --dist    产物目录（默认：<root>/dist）
  --report  release-candidate.json 路径（默认：<root>/reports/release-candidate.json）
  --json    artifact-check.json 输出路径（默认：<root>/reports/artifact-check.json）
  --no-json 不写 artifact-check.json（仍可读取，默认写）
说明：只读检查 dist 与报告，不重建、不修改 dist；失败时退出码为 1。`

async function main(argv = process.argv.slice(2)) {
  const options = parseCliArgs(argv)
  if (options.help) {
    console.log(HELP_TEXT)
    return
  }
  const rootDir = path.resolve(options.rootDir)
  const result = await checkArtifact({
    rootDir,
    distDir: options.distDir,
    reportPath: options.reportPath,
    jsonPath: options.writeJson
      ? (options.jsonPath ?? path.join('reports', 'artifact-check.json'))
      : undefined,
  })
  const summary = `产物检查：${result.result}（检查项 ${result.checks.length}，失败 ${result.failures.length}，警告 ${result.warnings.length}）`
  console.log(summary)
  if (result.report?.sourceClean === false) {
    console.log(
      '注意：报告 sourceClean=false；该候选仅用于开发/E2E，发布前需在干净工作区重新构建并通过 verify:release/A15。',
    )
  }
  for (const failure of result.failures.slice(0, 20)) {
    console.error(`- [${failure.code}] ${failure.message}`)
  }
  if (result.failures.length > 20) {
    console.error(`- 其余 ${result.failures.length - 20} 项失败见 reports/artifact-check.json`)
  }
  for (const warning of result.warnings.slice(0, 5)) {
    console.log(`警告 [${warning.code}] ${warning.message}`)
  }
  if (!result.ok) process.exitCode = 1
}

if (import.meta.main) {
  main().catch((error) => {
    const code = error instanceof InlineCspError ? error.code : 'check-artifact-failed'
    console.error(`[${code}] ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  })
}
