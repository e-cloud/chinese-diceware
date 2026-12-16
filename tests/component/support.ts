import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import type { GeneratedPassphrase, PassphraseConfig, WordEntry } from '../../src/core/types'

/** 组件测试使用的虚构秘密标记；不是真实生成结果。 */
export const FIXTURE_PASSWORD = 'SECRET-PASSWORD-EXAMPLE'
export const FIXTURE_CODES = ['secrecodeone', 'secrecodetwo'] as const
export const FIXTURE_WORDS = ['隐藏词甲', '隐藏词乙'] as const
export const FIXTURE_DIGITS = '8462'
export const FIXTURE_SYMBOLS = '#$~'

export const FIXTURE_CONFIG: PassphraseConfig = {
  mode: 'pinyin',
  wordCount: 2,
  digitCount: 4,
  symbolCount: 3,
  separator: 'dash',
}

const FIXTURE_SELECTED: readonly WordEntry[] = [
  [FIXTURE_CODES[0], FIXTURE_WORDS[0]],
  [FIXTURE_CODES[1], FIXTURE_WORDS[1]],
]

/** 构造结构完整、所有秘密字段都可被唯一识别的固定结果。 */
export function createFixtureResult(
  overrides: Partial<GeneratedPassphrase> = {},
): GeneratedPassphrase {
  return {
    config: FIXTURE_CONFIG,
    selected: FIXTURE_SELECTED,
    digits: FIXTURE_DIGITS,
    symbols: FIXTURE_SYMBOLS,
    password: FIXTURE_PASSWORD,
    entropyBits: 84.9,
    length: 37,
    ...overrides,
  }
}

/** 默认遮蔽状态下，页面任何文本与属性中都不应出现的固定标记。 */
export const FIXTURE_MARKERS: readonly string[] = [
  FIXTURE_PASSWORD,
  ...FIXTURE_CODES,
  ...FIXTURE_WORDS,
  FIXTURE_DIGITS,
  FIXTURE_SYMBOLS,
]

/** 返回文本中命中的第一个测试标记，供断言失败时定位；未命中返回 undefined。 */
export function findFixtureMarker(text: string): string | undefined {
  return FIXTURE_MARKERS.find((marker) => text.includes(marker))
}

/** 收集根元素及全部后代的属性值（不读取 CSS 或文本内容）。 */
export function collectAttributeValues(root: Element): string[] {
  const elements = [root, ...Array.from(root.querySelectorAll('*'))]
  const values: string[] = []
  for (const element of elements) {
    for (const attribute of Array.from(element.attributes)) {
      values.push(attribute.value)
    }
  }
  return values
}

/** 仓库根目录，由当前测试辅助文件的真实路径解析，不依赖工作目录。 */
const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

/** 读取仓库内文本文件，供模板静态约束测试使用。 */
export function readProjectFile(relativePath: string): string {
  return readFileSync(resolve(PROJECT_ROOT, relativePath), 'utf8')
}

export interface ForbiddenSourceRule {
  readonly label: string
  readonly pattern: RegExp
}

/** 界面源码与负责布局、媒体查询的客户端工具（模板与入口）。 */
export const OWNED_UI_FILES = [
  'src/App.vue',
  'src/components/ConfigPanel.vue',
  'src/components/ResultPanel.vue',
  'src/components/InfoSection.vue',
  'src/components/InfoContent.vue',
  'src/components/infoCategories.ts',
  'src/composables/useMediaQuery.ts',
  'src/composables/useResultAutoScroll.ts',
  'src/main.ts',
] as const

/** 模板与入口源码中不得出现的危险模式（用于静态回归）。 */
export const FORBIDDEN_UI_SOURCE_RULES: readonly ForbiddenSourceRule[] = [
  { label: 'v-html', pattern: /\bv-html\b/ },
  { label: 'v-show', pattern: /\bv-show\b/ },
  { label: ':style 或 v-bind:style', pattern: /(?::|v-bind:)style\b/ },
  { label: '内联 style 属性', pattern: /\sstyle\s*=/ },
  {
    label: 'innerHTML/outerHTML/insertAdjacentHTML',
    pattern: /\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b/,
  },
  { label: '<component>', pattern: /<component\b/ },
  { label: 'defineAsyncComponent', pattern: /\bdefineAsyncComponent\b/ },
  { label: '动态 import', pattern: /\bimport\s*\(/ },
  { label: '存储 API', pattern: /\b(?:localStorage|sessionStorage|indexedDB|document\.cookie)\b/ },
  { label: 'Cache API 或 Service Worker', pattern: /\b(?:caches\.|serviceWorker\b)/ },
  {
    label: '网络 API',
    pattern: /(?:\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b|\bsendBeacon\b)/,
  },
  { label: '剪贴板 API', pattern: /\b(?:navigator\.clipboard|clipboard\b)/ },
  { label: '定时器', pattern: /\bset(?:Timeout|Interval)\s*\(/ },
  { label: 'console 输出', pattern: /\bconsole\./ },
  { label: 'Math.random', pattern: /\bMath\.random\b/ },
  {
    label: 'URL 或 History 持久化',
    pattern: /\b(?:history\.(?:push|replace)State|location\.(?:hash|search)\s*=)/,
  },
  { label: '外部资源标签', pattern: /<(?:img|iframe|link|object|embed)\b/i },
  { label: 'src 属性', pattern: /\ssrc\s*=/ },
  { label: 'eval 或 new Function', pattern: /\b(?:eval\s*\(|new Function\s*\()/ },
]
