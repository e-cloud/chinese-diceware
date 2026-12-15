// 单文件 HTML 的内联脚本/样式 CSP 哈希、结构校验与 CSP meta 注入。
// 本模块只做解析、校验与序列化，不写文件、不读取环境、不产生副作用。
// 约束：所有失败抛出带非敏感上下文的错误；不静默修复任何结构问题。
import { createHash } from 'node:crypto'
import { parse, serialize } from 'parse5'

const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml'
const CSP_HEADER = 'Content-Security-Policy'
const CSP_META_NAME = 'Content-Security-Policy'

// CSP 指令顺序固定，验证时要求与之一致，避免隐式放宽。
export const CSP_DIRECTIVE_ORDER = Object.freeze([
  'default-src',
  'script-src',
  'style-src',
  'connect-src',
  'object-src',
  'base-uri',
  'form-action',
  'img-src',
  'font-src',
  'media-src',
  'frame-src',
  'worker-src',
  'manifest-src',
  'script-src-attr',
  'style-src-attr',
])

// 固定指令的取值（script-src/style-src 由内联哈希动态组成）。
const FIXED_DIRECTIVE_VALUES = new Map([
  ['default-src', ["'none'"]],
  ['connect-src', ["'none'"]],
  ['object-src', ["'none'"]],
  ['base-uri', ["'none'"]],
  ['form-action', ["'none'"]],
  ['img-src', ['data:']],
  ['font-src', ["'none'"]],
  ['media-src', ["'none'"]],
  ['frame-src', ["'none'"]],
  ['worker-src', ["'none'"]],
  ['manifest-src', ["'none'"]],
  ['script-src-attr', ["'none'"]],
  ['style-src-attr', ["'none'"]],
])

// 明确禁止出现在 CSP 中的放宽关键字/来源。
const FORBIDDEN_CSP_TOKENS = new Set([
  "'unsafe-inline'",
  "'unsafe-eval'",
  "'wasm-unsafe-eval'",
  "'strict-dynamic'",
  'http:',
  'https:',
  '*',
])

// CSP 规范要求 hash-source 必须整体包在单引号内，否则浏览器会把裸 sha256-… 当作无效来源忽略。
const CSP_HASH_PATTERN = /^'sha256-[A-Za-z0-9+/]{43}='$/
const JAVASCRIPT_MIME_TYPES = new Set([
  'text/javascript',
  'application/javascript',
  'application/ecmascript',
  'text/ecmascript',
])

// 文档中允许出现的标签白名单（其余标签一律失败关闭）。
const HEAD_ELEMENTS = new Set(['title', 'meta', 'link', 'style', 'script'])
const BODY_ELEMENTS = new Set([
  'div',
  'span',
  'p',
  'pre',
  'code',
  'samp',
  'kbd',
  'var',
  'a',
  'section',
  'article',
  'main',
  'header',
  'footer',
  'aside',
  'nav',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'blockquote',
  'q',
  'cite',
  'figure',
  'figcaption',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'caption',
  'br',
  'hr',
  'strong',
  'em',
  'b',
  'i',
  'u',
  's',
  'small',
  'sub',
  'sup',
  'details',
  'summary',
  'mark',
  'time',
  'abbr',
  'wbr',
])

// 任何元素上出现都会自动/潜在触发资源加载或提交的属性（href 仅允许 a/link）。
const RESOURCE_ATTRS = new Set([
  'src',
  'srcset',
  'action',
  'formaction',
  'poster',
  'background',
  'data',
  'cite',
  'longdesc',
  'usemap',
  'ping',
  'srcdoc',
  'xlink:href',
  'manifest',
  'codebase',
  'archive',
  'profile',
])

/**
 * 内联文档校验/组装错误。code 为稳定的机器可读标识，message 不包含脚本文本。
 */
export class InlineCspError extends Error {
  constructor(code, message) {
    super(`[${code}] ${message}`)
    this.name = 'InlineCspError'
    this.code = code
  }
}

function fail(code, message) {
  throw new InlineCspError(code, message)
}

function isElement(node) {
  return Boolean(node) && typeof node.tagName === 'string'
}

function tagNameOf(element) {
  return element.tagName.toLowerCase()
}

function isText(node) {
  return Boolean(node) && node.nodeName === '#text'
}

function isWhitespaceText(node) {
  return isText(node) && (node.value ?? '').trim() === ''
}

function getAttr(element, name) {
  const attr = element.attrs?.find((item) => item.name === name)
  return attr ? attr.value : null
}

function hasAttr(element, name) {
  return element.attrs?.some((item) => item.name === name) ?? false
}

function elementChildren(node) {
  return (node.childNodes ?? []).filter(isElement)
}

function walkNodes(node, visitor) {
  visitor(node)
  if (node.childNodes) {
    for (const child of node.childNodes) walkNodes(child, visitor)
  }
  // <template> 的内容在 content 文档片段中；即使模板被禁止，也遍历以记录违规。
  if (node.content?.childNodes) {
    for (const child of node.content.childNodes) walkNodes(child, visitor)
  }
}

function collectElements(document) {
  const elements = []
  walkNodes(document, (node) => {
    if (isElement(node)) elements.push(node)
  })
  return elements
}

function textOfNode(node) {
  const parts = []
  walkNodes(node, (current) => {
    if (isText(current)) parts.push(current.value ?? '')
  })
  return parts.join('')
}

/**
 * 归一化文本：折叠所有空白并去掉首尾空白，用于许可/来源文本比对。
 */
export function normalizeText(text) {
  return String(text).replace(/\s+/g, ' ').trim()
}

/**
 * 提取文档中全部文本节点（含内联脚本/样式文本），按节点顺序以换行连接。
 * 单文件 SPA 的许可文本位于脚本字符串中，因此不能只看渲染后的可见 DOM。
 */
export function collectDocumentText(input) {
  const document = typeof input === 'string' ? parseHtml(input) : input
  const parts = []
  walkNodes(document, (node) => {
    if (isText(node)) parts.push(node.value ?? '')
  })
  return parts.join('\n')
}

function isDescendantOf(node, ancestor) {
  let current = node?.parentNode ?? null
  while (current) {
    if (current === ancestor) return true
    current = current.parentNode ?? null
  }
  return false
}

function findAncestor(node, predicate) {
  let current = node?.parentNode ?? null
  while (current) {
    if (isElement(current) && predicate(current)) return current
    current = current.parentNode ?? null
  }
  return null
}

function isInsideAboutSection(anchor) {
  return Boolean(
    findAncestor(
      anchor,
      (el) =>
        tagNameOf(el) === 'section' &&
        (getAttr(el, 'aria-labelledby') ?? '')
          .split(/\s+/)
          .filter(Boolean)
          .includes('about-heading'),
    ),
  )
}

// 去掉 ASCII 控制字符与空白后转小写，用于识别被拆开的危险 URL 协议。
function compactUrlValue(value) {
  let result = ''
  for (const char of String(value)) {
    const code = char.codePointAt(0)
    if (code > 0x20 && code !== 0x7f) result += char
  }
  return result.toLowerCase()
}

function countTagBoundaries(html) {
  const count = (pattern) => (html.match(pattern) ?? []).length
  return {
    scriptStart: count(/<script(?=[\s/>])/gi),
    scriptEnd: count(/<\/script(?=[\s/>])/gi),
    styleStart: count(/<style(?=[\s/>])/gi),
    styleEnd: count(/<\/style(?=[\s/>])/gi),
  }
}

/**
 * 计算内联文本的 SHA-256 base64 哈希，返回带单引号的 CSP hash-source `'sha256-…'`。
 */
export function hashInlineText(text) {
  if (typeof text !== 'string') fail('invalid-text', 'CSP 哈希输入必须是字符串')
  return `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`
}

/**
 * 按出现顺序计算并去重内联文本哈希。
 */
export function hashInlineTexts(texts) {
  if (!Array.isArray(texts)) fail('invalid-text-list', 'CSP 哈希输入必须是字符串数组')
  const seen = new Set()
  const hashes = []
  for (const text of texts) {
    const hash = hashInlineText(text)
    if (seen.has(hash)) continue
    seen.add(hash)
    hashes.push(hash)
  }
  return hashes
}

function assertHashList(hashes, label) {
  if (!Array.isArray(hashes) || hashes.length === 0) {
    fail('invalid-hash-list', `${label} 哈希列表必须是非空数组`)
  }
  for (const hash of hashes) {
    if (typeof hash !== 'string' || !CSP_HASH_PATTERN.test(hash)) {
      fail('invalid-hash', `${label} 存在不合法的 sha256 哈希`)
    }
  }
}

/**
 * 生成固定策略 CSP 字符串。script-src/style-src 由全部内联哈希组成。
 */
export function buildCspContent({ scriptHashes, styleHashes }) {
  assertHashList(scriptHashes, 'script-src')
  assertHashList(styleHashes, 'style-src')
  const parts = []
  for (const name of CSP_DIRECTIVE_ORDER) {
    if (name === 'script-src') {
      parts.push(`script-src ${scriptHashes.join(' ')}`)
    } else if (name === 'style-src') {
      parts.push(`style-src ${styleHashes.join(' ')}`)
    } else {
      const values = FIXED_DIRECTIVE_VALUES.get(name)
      parts.push(`${name} ${values.join(' ')}`)
    }
  }
  return parts.join('; ')
}

/**
 * 解析并校验 CSP 内容。返回违规列表、解析出的指令与哈希；不抛异常。
 * 要求：指令集合与顺序固定、取值固定、哈希为带单引号的 'sha256-…'、不含任何放宽关键字。
 */
export function validateCspContent(content) {
  const violations = []
  const add = (code, message) => violations.push({ code, message })
  const result = {
    ok: false,
    violations,
    content: typeof content === 'string' ? content : '',
    directives: new Map(),
    scriptHashes: [],
    styleHashes: [],
  }
  if (typeof content !== 'string' || content.trim() === '') {
    add('csp-content', 'CSP content 必须是非空字符串')
    return result
  }
  const segments = content.trim().split(';')
  const names = []
  for (const rawSegment of segments) {
    const segment = rawSegment.trim()
    if (segment === '') {
      add('csp-empty-directive', 'CSP 存在空指令段')
      continue
    }
    const tokens = segment.split(/\s+/)
    const name = tokens[0]
    const values = tokens.slice(1)
    if (result.directives.has(name)) {
      add('csp-duplicate-directive', `CSP 指令重复：${name}`)
      continue
    }
    result.directives.set(name, values)
    names.push(name)
    for (const token of values) {
      const lower = token.toLowerCase()
      if (
        FORBIDDEN_CSP_TOKENS.has(lower) ||
        token.includes('*') ||
        lower.includes('http:') ||
        lower.includes('https:')
      ) {
        add('csp-forbidden-token', `CSP 指令 ${name} 含被禁止的取值`)
      }
    }
    if (FIXED_DIRECTIVE_VALUES.has(name)) {
      const expected = FIXED_DIRECTIVE_VALUES.get(name)
      if (
        values.length !== expected.length ||
        values.some((value, index) => value !== expected[index])
      ) {
        add('csp-directive-value', `CSP 指令 ${name} 取值必须为 ${expected.join(' ')}`)
      }
    } else if (name === 'script-src' || name === 'style-src') {
      if (values.length === 0) {
        add('csp-source-empty', `CSP 指令 ${name} 必须包含内联哈希`)
      }
      const seen = new Set()
      for (const value of values) {
        if (!CSP_HASH_PATTERN.test(value)) {
          add('csp-source-token', `CSP 指令 ${name} 只允许 sha256-… 哈希`)
          continue
        }
        if (seen.has(value)) {
          add('csp-source-duplicate', `CSP 指令 ${name} 存在重复哈希`)
          continue
        }
        seen.add(value)
      }
      if (name === 'script-src')
        result.scriptHashes = values.filter((v) => CSP_HASH_PATTERN.test(v))
      else result.styleHashes = values.filter((v) => CSP_HASH_PATTERN.test(v))
    } else {
      add('csp-unknown-directive', `CSP 含未知指令：${name}`)
    }
  }
  // 固定顺序校验：names 必须与标准顺序完全一致。
  if (
    names.length !== CSP_DIRECTIVE_ORDER.length ||
    names.some((name, index) => name !== CSP_DIRECTIVE_ORDER[index])
  ) {
    add('csp-directive-set', 'CSP 指令集合或顺序与固定策略不一致')
  }
  result.ok = violations.length === 0
  return result
}

/**
 * 解析 HTML（parse5）。输入必须是字符串。
 */
export function parseHtml(html) {
  if (typeof html !== 'string') fail('invalid-html', 'HTML 输入必须是字符串')
  return parse(html)
}

/**
 * 序列化 parse5 文档/节点。
 */
export function serializeHtml(node) {
  return serialize(node)
}

/**
 * 仅移除 CSS 字符串之外的真实注释，避免字符串内的注释起止符被误当成真实注释边界。
 */
function stripCssComments(css) {
  let output = ''
  let quote = null
  let index = 0
  while (index < css.length) {
    const char = css[index]
    if (quote !== null) {
      output += char
      if (char === '\\' && index + 1 < css.length) {
        // 字符串中的反斜杠转义：原样保留被转义的字符，不改变字符串状态。
        output += css[index + 1]
        index += 2
        continue
      }
      if (char === quote) quote = null
      index += 1
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      output += char
      index += 1
      continue
    }
    if (char === '/' && css[index + 1] === '*') {
      const commentEnd = css.indexOf('*/', index + 2)
      output += ' '
      index = commentEnd === -1 ? css.length : commentEnd + 2
      continue
    }
    output += char
    index += 1
  }
  return output
}

function scanCssText(css, add) {
  const withoutComments = stripCssComments(css)
  if (/@import\b/i.test(withoutComments)) {
    add('css-import', '内联样式含 @import')
  }
  const urlPattern = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/gi
  for (const match of withoutComments.matchAll(urlPattern)) {
    const target = (match[1] ?? match[2] ?? match[3] ?? '').trim()
    if (!/^(data:|#)/i.test(target)) {
      add('css-url', '内联样式含非 data:/# 的 url() 引用')
    }
  }
}

function checkAttributes(element, tag, add) {
  for (const attr of element.attrs ?? []) {
    const name = attr.name
    const value = attr.value ?? ''
    if (name === 'style') add('style-attr', `<${tag}> 上存在 style 属性`)
    if (/^on[a-z]/i.test(name)) add('event-handler-attr', `<${tag}> 上存在事件属性 ${name}`)
    if (name.includes(':') && name !== 'xml:lang' && name !== 'xml:space') {
      add('namespaced-attr', `<${tag}> 上存在命名空间属性 ${name}`)
    }
    if (RESOURCE_ATTRS.has(name)) {
      add('resource-attr', `<${tag}> 上存在资源/提交属性 ${name}`)
    }
    if (name === 'href' && tag !== 'a' && tag !== 'link') {
      add('href-attr', `<${tag}> 上不允许 href 属性`)
    }
    const compact = compactUrlValue(value)
    if (compact.startsWith('javascript:') || compact.startsWith('vbscript:')) {
      add('javascript-url', `<${tag}> 的 ${name} 属性含 javascript:/vbscript: 协议`)
    }
  }
}

function isAllowedStyleAttr(element) {
  for (const attr of element.attrs ?? []) {
    if (attr.name === 'rel') {
      if ((attr.value ?? '').trim().toLowerCase() !== 'stylesheet') return false
    } else if (attr.name === 'crossorigin') {
      const value = (attr.value ?? '').trim().toLowerCase()
      if (!['', 'anonymous', 'use-credentials'].includes(value)) return false
    } else {
      return false
    }
  }
  return true
}

function isAllowedScriptAttr(element) {
  for (const attr of element.attrs ?? []) {
    if (attr.name === 'type') {
      const value = (attr.value ?? '').trim().toLowerCase()
      if (value !== 'module' && !JAVASCRIPT_MIME_TYPES.has(value)) return false
    } else if (attr.name === 'crossorigin') {
      const value = (attr.value ?? '').trim().toLowerCase()
      if (!['', 'anonymous', 'use-credentials'].includes(value)) return false
    } else {
      return false
    }
  }
  return true
}

function describeViolations(violations, limit = 5) {
  const shown = violations.slice(0, limit).map((item) => `[${item.code}] ${item.message}`)
  const rest = violations.length > limit ? `；另有 ${violations.length - limit} 项` : ''
  return `${shown.join('；')}${rest}`
}

/**
 * 结构分析。默认要求 CSP 已存在（用于产物复核）；组装输入时传 requireCsp:false。
 * 返回 { ok, violations, scriptTexts, styleTexts, scriptHashes, styleHashes, csp, anchors, textNormalized, ... }。
 */
export function analyzeHtml(inputHtml, { requireCsp = true, checkSerialization = false } = {}) {
  if (typeof inputHtml !== 'string') fail('invalid-html', 'HTML 输入必须是字符串')
  const violations = []
  const add = (code, message) => violations.push({ code, message })

  if (inputHtml.startsWith('\uFEFF')) add('bom', 'HTML 不得包含 UTF-8 BOM')
  if (inputHtml.includes('\r')) add('carriage-return', 'HTML 输入不得包含 CR（换行必须为 LF）')
  const document = parseHtml(inputHtml)
  const allElements = collectElements(document)
  const tagCounts = new Map()
  for (const element of allElements) {
    const tag = tagNameOf(element)
    tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1)
  }

  // 标签边界完整性：原始文本中的 script/style 起止标签数量必须与解析出的元素数一致。
  // 这能捕获脚本文本里字面 `</script>` 导致解析器提前截断等异常内容（不依赖 onParseError）。
  const boundaries = countTagBoundaries(inputHtml)
  const scriptElements = allElements.filter((el) => tagNameOf(el) === 'script')
  const styleElements = allElements.filter((el) => tagNameOf(el) === 'style')
  if (
    boundaries.scriptStart !== scriptElements.length ||
    boundaries.scriptEnd !== scriptElements.length
  ) {
    add('script-boundary', `script 标签边界数量异常（解析到 ${scriptElements.length} 个脚本）`)
  }
  if (
    boundaries.styleStart !== styleElements.length ||
    boundaries.styleEnd !== styleElements.length
  ) {
    add('style-boundary', `style 标签边界数量异常（解析到 ${styleElements.length} 个样式）`)
  }

  // 文档根与 doctype。
  const rootChildren = document.childNodes ?? []
  const doctypes = rootChildren.filter((node) => node.nodeName === '#documentType')
  if (doctypes.length !== 1 || (doctypes[0].name ?? '').toLowerCase() !== 'html') {
    add('doctype', '文档必须且只能包含一个 <!DOCTYPE html>')
  }
  const rootElements = rootChildren.filter(isElement)
  const root =
    rootElements.length === 1 && tagNameOf(rootElements[0]) === 'html' ? rootElements[0] : null
  if (!root) {
    add('root-element', '文档必须且只能包含一个 <html> 根元素')
    return finalizeAnalysis({
      violations,
      document,
      allElements,
      scriptElements,
      styleElements,
      root: null,
    })
  }
  for (const child of elementChildren(root)) {
    const tag = tagNameOf(child)
    if (tag !== 'head' && tag !== 'body') {
      add('root-child', `<html> 直接子元素只允许 <head>/<body>，发现 <${tag}>`)
    }
  }
  const heads = elementChildren(root).filter((el) => tagNameOf(el) === 'head')
  const bodies = elementChildren(root).filter((el) => tagNameOf(el) === 'body')
  if (heads.length !== 1) add('head-count', `<head> 元素必须恰好一个，实际 ${heads.length}`)
  if (bodies.length !== 1) add('body-count', `<body> 元素必须恰好一个，实际 ${bodies.length}`)
  const head = heads.length === 1 ? heads[0] : null
  const body = bodies.length === 1 ? bodies[0] : null

  // 命名空间与标签位置/白名单。
  for (const element of allElements) {
    if (element.namespaceURI !== HTML_NAMESPACE) {
      add('foreign-namespace', `<${tagNameOf(element)}> 不在 HTML 命名空间`)
      continue
    }
    if (element === root || element === head || element === body) continue
    const tag = tagNameOf(element)
    if (HEAD_ELEMENTS.has(tag)) {
      if (!head || !isDescendantOf(element, head)) {
        add('tag-location', `<${tag}> 只能位于 <head>`)
      }
      continue
    }
    if (BODY_ELEMENTS.has(tag)) {
      if (!body || !isDescendantOf(element, body)) {
        add('tag-location', `<${tag}> 只能位于 <body>`)
      }
      continue
    }
    if (tag === 'script') {
      if (!((head && isDescendantOf(element, head)) || (body && isDescendantOf(element, body)))) {
        add('tag-location', '<script> 必须位于 <head> 或 <body>')
      }
      continue
    }
    add('tag-not-allowed', `不允许的标签 <${tag}>`)
  }

  // 全局属性检查（style/on*/javascript:/资源属性/命名空间属性）。
  for (const element of allElements) {
    checkAttributes(element, tagNameOf(element), add)
  }

  // <head> 文本节点只允许空白。
  if (head) {
    for (const node of head.childNodes ?? []) {
      if (isText(node) && (node.value ?? '').trim() !== '') {
        add('head-text', '<head> 中不允许非空白文本节点')
      }
    }
  }

  // 字符集 meta：唯一、UTF-8、必须是 <head> 的第一个元素。
  const charsetMetas = allElements.filter((el) => {
    const tag = tagNameOf(el)
    return tag === 'meta' && hasAttr(el, 'charset')
  })
  let charsetMeta = null
  if (charsetMetas.length !== 1) {
    add('charset-count', `charset meta 必须恰好一个，实际 ${charsetMetas.length}`)
  } else {
    charsetMeta = charsetMetas[0]
    const value = (getAttr(charsetMeta, 'charset') ?? '').trim().toLowerCase()
    if (value !== 'utf-8') add('charset-value', 'charset 必须为 UTF-8')
    if ((charsetMeta.attrs ?? []).length !== 1) add('charset-attr', 'charset meta 不得带其他属性')
    if (!head || !isDescendantOf(charsetMeta, head))
      add('charset-location', 'charset meta 必须位于 <head>')
    if (head && elementChildren(head)[0] !== charsetMeta) {
      add('charset-order', 'charset meta 必须是 <head> 的第一个元素')
    }
  }

  // 标题：恰好一个非空。
  const titles = head ? elementChildren(head).filter((el) => tagNameOf(el) === 'title') : []
  if (titles.length !== 1) {
    add('title-count', `<title> 必须恰好一个，实际 ${titles.length}`)
  } else if (textOfNode(titles[0]).trim() === '') {
    add('title-empty', '<title> 不得为空')
  }

  // meta 规则与 CSP meta。
  const cspMetas = []
  for (const element of allElements) {
    if (tagNameOf(element) !== 'meta') continue
    if (!head || !isDescendantOf(element, head)) {
      add('meta-outside-head', 'meta 元素只能位于 <head>')
    }
    const attrNames = (element.attrs ?? []).map((attr) => attr.name)
    for (const name of attrNames) {
      if (!['charset', 'name', 'http-equiv', 'content'].includes(name)) {
        add('meta-attr', `meta 上存在不允许的属性 ${name}`)
      }
    }
    const charsetAttr = getAttr(element, 'charset')
    if (charsetAttr !== null) {
      if (attrNames.some((name) => name !== 'charset')) {
        add('meta-charset-attr', 'charset meta 不得带其他属性')
      }
      continue
    }
    const httpEquiv = getAttr(element, 'http-equiv')
    if (httpEquiv !== null) {
      const lower = httpEquiv.trim().toLowerCase()
      if (lower === CSP_HEADER.toLowerCase()) {
        cspMetas.push(element)
      } else {
        add(
          'meta-http-equiv',
          `meta http-equiv 只允许 Content-Security-Policy，发现：${httpEquiv.trim().slice(0, 40)}`,
        )
      }
      continue
    }
    const name = getAttr(element, 'name')
    if (name !== null) {
      if (getAttr(element, 'content') === null) {
        add('meta-name-content', `meta name="${name.trim().slice(0, 40)}" 缺少 content`)
      }
      continue
    }
    add('meta-unknown', 'meta 缺少 charset/name/http-equiv 属性')
  }

  let cspInfo = null
  if (cspMetas.length === 0) {
    if (requireCsp) add('csp-meta-missing', '缺少 CSP meta')
  } else if (cspMetas.length > 1) {
    add('csp-meta-duplicate', `CSP meta 必须唯一，实际 ${cspMetas.length}`)
  } else {
    const cspMeta = cspMetas[0]
    const attrNames = (cspMeta.attrs ?? []).map((attr) => attr.name).sort()
    if (attrNames.length !== 2 || attrNames[0] !== 'content' || attrNames[1] !== 'http-equiv') {
      add('csp-meta-attr', 'CSP meta 只允许 http-equiv 与 content 两个属性')
    }
    if (getAttr(cspMeta, 'http-equiv')?.trim().toLowerCase() !== CSP_META_NAME.toLowerCase()) {
      add('csp-meta-header', 'CSP meta 的 http-equiv 取值异常')
    }
    const content = getAttr(cspMeta, 'content')
    if (content === null || content.trim() === '') {
      add('csp-meta-content', 'CSP meta 缺少 content')
    } else {
      const parsed = validateCspContent(content)
      for (const violation of parsed.violations) add(violation.code, violation.message)
      cspInfo = {
        content,
        valid: parsed.ok,
        scriptHashes: parsed.scriptHashes,
        styleHashes: parsed.styleHashes,
      }
      // 位置：紧跟 charset meta（字符集之后），位于所有 script/style/link 之前。
      if (head) {
        const headElements = elementChildren(head)
        const cspIndex = headElements.indexOf(cspMeta)
        if (cspIndex !== 1 || headElements[0] !== charsetMeta) {
          add('csp-meta-position', 'CSP meta 必须紧跟在 charset meta 之后、任何脚本/样式/链接之前')
        }
      }
    }
  }

  // 唯一资源：data: favicon 的 <link rel="icon">。
  const links = allElements.filter((el) => tagNameOf(el) === 'link')
  if (links.length > 1) add('link-count', `<link> 只允许一个 favicon，实际 ${links.length}`)
  for (const link of links) {
    if (!head || !isDescendantOf(link, head)) add('link-location', '<link> 只能位于 <head>')
    const attrNames = (link.attrs ?? []).map((attr) => attr.name)
    for (const name of attrNames) {
      if (!['rel', 'href'].includes(name)) add('link-attr', `<link> 上存在不允许的属性 ${name}`)
    }
    const rel = (getAttr(link, 'rel') ?? '').trim().toLowerCase()
    const tokens = rel.split(/\s+/).filter(Boolean)
    if (tokens.length !== 1 || tokens[0] !== 'icon') {
      add('link-rel', '<link> 只允许 rel="icon"')
    }
    const href = getAttr(link, 'href')
    if (href === null || !/^data:image\/[a-z0-9.+-]+[,;]/i.test(href.trim())) {
      add('link-href', 'favicon 必须为 data:image/... 资源')
    }
  }

  // 内联样式。
  const styleTexts = []
  for (const style of styleElements) {
    const attrNames = (style.attrs ?? []).map((attr) => attr.name)
    if (!isAllowedStyleAttr(style)) {
      add('style-attr', '<style> 只允许 rel="stylesheet" 与合法的 crossorigin 属性')
      for (const name of attrNames) {
        if (!['rel', 'crossorigin'].includes(name))
          add('style-attr', `<style> 上存在不允许的属性 ${name}`)
      }
    }
    const text = textOfNode(style)
    if (text.trim() === '') add('style-empty', '<style> 不得为空')
    styleTexts.push(text)
    scanCssText(text, add)
  }
  if (styleElements.length === 0) add('style-missing', '至少需要一个内联 <style>')

  // 内联脚本。
  const scriptTexts = []
  const moduleScripts = []
  for (const script of scriptElements) {
    if (!isAllowedScriptAttr(script)) {
      add('script-attr', '<script> 只允许 type="module"/JS MIME 与合法的 crossorigin 属性')
      for (const attr of script.attrs ?? []) {
        if (attr.name === 'src') add('script-src-attr', '<script> 不允许 src 属性')
        else if (!['type', 'crossorigin'].includes(attr.name)) {
          add('script-attr', `<script> 上存在不允许的属性 ${attr.name}`)
        }
      }
    } else if (hasAttr(script, 'src')) {
      add('script-src-attr', '<script> 不允许 src 属性')
    }
    const type = (getAttr(script, 'type') ?? '').trim().toLowerCase()
    if (type === 'module') moduleScripts.push(script)
    const text = textOfNode(script)
    if (text.trim() === '') add('script-empty', '<script> 不得为空')
    scriptTexts.push(text)
  }
  if (moduleScripts.length !== 1) {
    add('module-script-count', `必须恰好有一个 module 脚本，实际 ${moduleScripts.length}`)
  }

  // 锚点：仅允许无 href、# 或 About 区域内的 http(s) 外链（rel 必须同时含 noopener 与 noreferrer）。
  const anchors = []
  for (const element of allElements) {
    if (tagNameOf(element) !== 'a') continue
    const hrefAttr = getAttr(element, 'href')
    if (hrefAttr === null) {
      anchors.push({ href: null, external: false, inAbout: false, rel: '' })
      continue
    }
    const href = hrefAttr.trim()
    const rel = (getAttr(element, 'rel') ?? '').trim()
    if (href === '#') {
      anchors.push({ href, external: false, inAbout: false, rel })
      continue
    }
    if (!/^https?:\/\//i.test(href)) {
      add('anchor-href', '<a> 的 href 只允许 # 或 http(s) 外链')
      anchors.push({ href: href.slice(0, 120), external: false, inAbout: false, rel })
      continue
    }
    let url
    try {
      url = new URL(href)
    } catch {
      url = null
    }
    if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
      add('anchor-href', '<a> 的外链不是合法的 http(s) URL')
      anchors.push({ href: href.slice(0, 120), external: false, inAbout: false, rel })
      continue
    }
    const inAbout = isInsideAboutSection(element)
    const relTokens = rel.toLowerCase().split(/\s+/).filter(Boolean)
    if (!inAbout)
      add('anchor-location', '外链 <a> 必须位于 aria-labelledby="about-heading" 的 About 区域')
    if (
      !relTokens.includes('noopener') ||
      !relTokens.includes('noreferrer') ||
      relTokens.includes('opener')
    ) {
      add('anchor-rel', '外链 <a> 的 rel 必须同时包含 noopener 与 noreferrer，且不得包含 opener')
    }
    anchors.push({ href, external: true, inAbout, rel })
  }

  // 计算哈希与 CSP 哈希一致性。
  const scriptHashes = hashInlineTexts(scriptTexts)
  const styleHashes = hashInlineTexts(styleTexts)
  if (cspInfo && cspInfo.valid) {
    if (
      cspInfo.scriptHashes.length !== scriptHashes.length ||
      cspInfo.scriptHashes.some((hash, index) => hash !== scriptHashes[index])
    ) {
      add('csp-script-hashes-mismatch', 'CSP script-src 哈希集合与文档内联脚本不一致')
    }
    if (
      cspInfo.styleHashes.length !== styleHashes.length ||
      cspInfo.styleHashes.some((hash, index) => hash !== styleHashes[index])
    ) {
      add('csp-style-hashes-mismatch', 'CSP style-src 哈希集合与文档内联样式不一致')
    }
  }

  // 序列化后的字符集位置、换行与幂等性检查。
  const serialized = serialize(document)
  if (serialized.startsWith('\uFEFF')) add('serialized-bom', '序列化结果不得包含 BOM')
  if (serialized.includes('\r')) add('carriage-return', '序列化结果不得包含 CR（必须为 LF）')
  // 字符集位置必须以重新解析后的真实 <meta> 标签边界为准，不能用全文正则；
  // 否则注释中的伪 "<meta charset=" 会抢在真实声明之前。
  const serializedDocument = parse(serialized, { sourceCodeLocationInfo: true })
  const serializedCharsetMetas = collectElements(serializedDocument).filter(
    (element) => tagNameOf(element) === 'meta' && hasAttr(element, 'charset'),
  )
  let charsetByteOffset = null
  if (serializedCharsetMetas.length === 1) {
    const startTag = serializedCharsetMetas[0].sourceCodeLocation?.startTag
    if (
      startTag &&
      typeof startTag.startOffset === 'number' &&
      typeof startTag.endOffset === 'number'
    ) {
      const startBytes = Buffer.byteLength(serialized.slice(0, startTag.startOffset), 'utf8')
      const endBytes = Buffer.byteLength(serialized.slice(0, startTag.endOffset), 'utf8')
      charsetByteOffset = startBytes
      if (endBytes > 1024)
        add('charset-position', `charset 声明结束位置超出前 1024 字节（${endBytes}）`)
    } else if (charsetMeta) {
      add('charset-position', '序列化结果中找不到 charset 声明的真实标签边界')
    }
  } else if (serializedCharsetMetas.length > 1) {
    add('charset-position', `序列化结果中 charset 声明不唯一（${serializedCharsetMetas.length}）`)
  } else if (charsetMeta) {
    add('charset-position', '序列化结果中找不到 charset 声明')
  }
  if (checkSerialization) {
    const reparsed = parseHtml(serialized)
    if (serialize(reparsed) !== serialized) {
      add('serialization-unstable', 'HTML 二次解析后再序列化结果不一致')
    }
  }

  return finalizeAnalysis({
    violations,
    document,
    allElements,
    scriptElements,
    styleElements,
    root,
    scriptTexts,
    styleTexts,
    scriptHashes,
    styleHashes,
    cspInfo,
    anchors,
    charsetByteOffset,
    serialized,
  })
}

function finalizeAnalysis({
  violations,
  document,
  allElements,
  scriptElements,
  styleElements,
  root,
  scriptTexts = [],
  styleTexts = [],
  scriptHashes = [],
  styleHashes = [],
  cspInfo = null,
  anchors = [],
  charsetByteOffset = null,
  serialized = '',
}) {
  return {
    ok: violations.length === 0,
    violations,
    scriptTexts,
    styleTexts,
    scriptHashes,
    styleHashes,
    csp: cspInfo,
    anchors,
    externalLinks: anchors.filter((anchor) => anchor.external).map((anchor) => anchor.href),
    textNormalized: normalizeText(textOfNode(document)),
    charsetByteOffset,
    counts: {
      elements: allElements.length,
      scripts: scriptElements.length,
      moduleScripts: scriptElements.filter(
        (script) => (getAttr(script, 'type') ?? '').trim().toLowerCase() === 'module',
      ).length,
      styles: styleElements.length,
      anchors: anchors.length,
    },
    serialized,
    root,
    document,
  }
}

/**
 * 复核最终产物 HTML：必须已有唯一 CSP、哈希与文档一致、结构安全、序列化稳定。
 */
export function verifyArtifactHtml(inputHtml) {
  const analysis = analyzeHtml(inputHtml, { requireCsp: true, checkSerialization: true })
  return { ok: analysis.ok, violations: analysis.violations, analysis }
}

/**
 * 组装最终 HTML：校验输入结构 → 计算哈希 → 注入唯一 CSP meta → 序列化 → 逐项复核。
 * 不修改脚本/样式源码；两次对同一输入组装结果字节一致。
 */
export function assembleHtml(inputHtml) {
  if (typeof inputHtml !== 'string') fail('invalid-html', 'HTML 输入必须是字符串')
  const input = analyzeHtml(inputHtml, { requireCsp: false, checkSerialization: false })
  if (input.violations.length > 0) {
    fail('structure-invalid', `输入 HTML 未通过结构检查：${describeViolations(input.violations)}`)
  }
  if (input.csp) fail('csp-already-present', '输入 HTML 已包含 CSP meta，拒绝再次组装')
  if (input.scriptTexts.length === 0) fail('script-missing', '输入 HTML 缺少内联脚本')
  if (input.styleTexts.length === 0) fail('style-missing', '输入 HTML 缺少内联样式')

  const scriptHashes = hashInlineTexts(input.scriptTexts)
  const styleHashes = hashInlineTexts(input.styleTexts)
  const content = buildCspContent({ scriptHashes, styleHashes })
  const check = validateCspContent(content)
  if (!check.ok)
    fail('csp-build-invalid', `生成的 CSP 未通过校验：${describeViolations(check.violations)}`)

  // 在全新解析的文档上注入，避免依赖 analyze 阶段的节点引用。
  const document = parseHtml(inputHtml)
  const elements = collectElements(document)
  const head = elements.find((element) => tagNameOf(element) === 'head')
  if (!head) fail('head-missing', '找不到 <head>')
  const charsetMeta = elementChildren(head).find(
    (element) => tagNameOf(element) === 'meta' && hasAttr(element, 'charset'),
  )
  if (!charsetMeta) fail('charset-missing', '找不到 charset meta')
  const charsetIndex = head.childNodes.indexOf(charsetMeta)
  if (charsetIndex < 0) fail('charset-missing', 'charset meta 不在 <head> 子节点中')

  const cspMeta = {
    nodeName: 'meta',
    tagName: 'meta',
    attrs: [
      { name: 'http-equiv', value: CSP_META_NAME },
      { name: 'content', value: content },
    ],
    namespaceURI: HTML_NAMESPACE,
    childNodes: [],
    parentNode: head,
  }
  const inserted = []
  const previous = head.childNodes[charsetIndex - 1]
  if (isWhitespaceText(previous) && (previous.value ?? '').includes('\n')) {
    inserted.push({ nodeName: '#text', value: previous.value })
  }
  inserted.push(cspMeta)
  head.childNodes.splice(charsetIndex + 1, 0, ...inserted)

  const outputHtml = serializeHtml(document)
  if (outputHtml.startsWith('\uFEFF')) fail('bom', '组装结果包含 BOM')
  if (outputHtml.includes('\r')) fail('carriage-return', '组装结果包含 CR（必须为 LF）')

  const output = analyzeHtml(outputHtml, { requireCsp: true, checkSerialization: true })
  if (output.violations.length > 0) {
    fail('verification-failed', `组装结果复核失败：${describeViolations(output.violations)}`)
  }
  if (!output.csp || output.csp.content !== content) {
    fail('verification-failed', '组装结果中的 CSP 与生成值不一致')
  }
  if (
    output.scriptHashes.length !== scriptHashes.length ||
    output.scriptHashes.some((hash, index) => hash !== scriptHashes[index]) ||
    output.styleHashes.length !== styleHashes.length ||
    output.styleHashes.some((hash, index) => hash !== styleHashes[index])
  ) {
    fail('verification-failed', '组装后脚本/样式哈希与输入不一致')
  }
  if (output.scriptTexts.length !== input.scriptTexts.length) {
    fail('script-content-modified', '组装后脚本数量发生变化')
  }
  for (let index = 0; index < input.scriptTexts.length; index += 1) {
    if (input.scriptTexts[index] !== output.scriptTexts[index]) {
      fail('script-content-modified', `第 ${index + 1} 个脚本内联文本在组装过程中被改写`)
    }
  }
  if (output.styleTexts.length !== input.styleTexts.length) {
    fail('style-content-modified', '组装后样式数量发生变化')
  }
  for (let index = 0; index < input.styleTexts.length; index += 1) {
    if (input.styleTexts[index] !== output.styleTexts[index]) {
      fail('style-content-modified', `第 ${index + 1} 个样式内联文本在组装过程中被改写`)
    }
  }

  return {
    html: outputHtml,
    csp: { content, scriptHashes, styleHashes },
    verification: {
      ok: true,
      scriptCount: output.scriptTexts.length,
      styleCount: output.styleTexts.length,
      charsetByteOffset: output.charsetByteOffset,
      serializedSize: Buffer.byteLength(outputHtml, 'utf8'),
    },
  }
}
