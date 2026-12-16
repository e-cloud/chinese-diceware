// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'

import InfoSection from '../../src/components/InfoSection.vue'
import { FORBIDDEN_UI_SOURCE_RULES, readProjectFile } from './support'

enableAutoUnmount(afterEach)

const DESKTOP_QUERY = '(min-width: 1024px)'
const originalMatchMedia = window.matchMedia
let desktopMatches = true
let desktopListeners: Array<(event: MediaQueryListEvent) => void> = []

function installMatchMedia(initialDesktop: boolean): {
  setDesktop(next: boolean): void
} {
  desktopMatches = initialDesktop
  desktopListeners = []
  const matchMedia = vi.fn((query: string) => {
    return {
      get matches(): boolean {
        return query === DESKTOP_QUERY ? desktopMatches : false
      },
      media: query,
      onchange: null,
      addEventListener: vi.fn(
        (eventName: string, listener: (event: MediaQueryListEvent) => void) => {
          if (eventName === 'change' && query === DESKTOP_QUERY) {
            desktopListeners.push(listener)
          }
        },
      ),
      removeEventListener: vi.fn(
        (eventName: string, listener: (event: MediaQueryListEvent) => void) => {
          if (eventName !== 'change' || query !== DESKTOP_QUERY) return
          const index = desktopListeners.indexOf(listener)
          if (index >= 0) desktopListeners.splice(index, 1)
        },
      ),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(() => false),
    } as unknown as MediaQueryList
  })
  vi.stubGlobal('matchMedia', matchMedia)
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: matchMedia,
  })
  return {
    setDesktop(next: boolean): void {
      desktopMatches = next
      for (const listener of [...desktopListeners]) {
        listener({ matches: next } as MediaQueryListEvent)
      }
    },
  }
}

afterEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: originalMatchMedia,
  })
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const CATEGORY_LABELS = ['使用与记忆', '安全说明', '关于及署名']
const USAGE_TEXTS = [
  '生成结果无法由本工具恢复',
  '并在安全环境建立离线应急备份',
  '先随机抽取，再用画面或故事记忆，不能先编故事再选词',
  '实际密码是拼音或五笔编码组成的 ASCII 字符串，不是汉字',
  '“拼音编码”不保证等同自然全拼或输入法结果',
  '请输入界面显示的原始拼音编码，不要按输入法习惯改写',
  '修改参数不会自动重新生成',
  '反复重新生成并挑选“更好记”的结果会改变随机分布',
  '使所选结果不再具有理论熵保证',
]
const SECURITY_TEXTS = [
  '本工具不联网、不保存任何内容',
  '本工具使用浏览器安全随机源随机生成密码短语',
  '生成结果默认遮蔽',
  '5 分钟后自动清除',
  '切换浏览器标签页或离开页面时会隐藏或移除显示内容',
  '中文记忆提示本身也是秘密',
  '剪贴板历史与跨设备同步可能记录秘密',
  '都不能保证撤销已经写入系统剪贴板的内容',
  '无法保证彻底擦除',
  '更换主密码意味着需要重新迁移网站密码',
]
const ABOUT_TEXTS = [
  '纯前端单文件工具',
  '5a37230adedf91453d8f255e7826415b034b8562',
  'pinyin8k.wordlist',
  'wubi8k.wordlist',
  'CC BY 4.0',
  'GPL-3.0',
  '未复用其 C++/Qt 程序代码',
  'TAB 分隔的两列原文',
  'MIT 许可',
]
const ALLOWED_HREFS = [
  'https://github.com/cfbao/chinese-diceware',
  'https://github.com/cfbao/chinese-diceware/tree/5a37230adedf91453d8f255e7826415b034b8562',
  'https://creativecommons.org/licenses/by/4.0/',
  'https://www.gnu.org/licenses/gpl-3.0.html',
]

function compactText(wrapper: VueWrapper): string {
  return wrapper.text().replace(/\s+/g, ' ')
}

function expectTexts(text: string, expected: readonly string[]): void {
  for (const value of expected) expect(text).toContain(value)
}

function getAboutDisclosure(wrapper: VueWrapper) {
  const about = wrapper
    .findAll('details.info-disclosure')
    .find((details) => details.get('summary').text() === '关于及署名')
  if (about === undefined) throw new Error('缺少关于及署名折叠面板')
  return about
}

describe('InfoSection', () => {
  it('桌面端渲染三个 ARIA 标签页，默认展示使用与记忆且一次只显示一个面板', async () => {
    installMatchMedia(true)
    const wrapper = mount(InfoSection)

    expect(wrapper.classes()).toContain('card')
    expect(wrapper.find('[role="tablist"]').attributes('aria-label')).toBe('说明与署名')
    const tabs = wrapper.findAll('[role="tab"]')
    expect(tabs.map((tab) => tab.text())).toEqual(CATEGORY_LABELS)
    expect(tabs[0]?.attributes('aria-selected')).toBe('true')
    expect(tabs[0]?.attributes('tabindex')).toBe('0')
    expect(tabs[1]?.attributes('aria-selected')).toBe('false')
    expect(tabs[1]?.attributes('tabindex')).toBe('-1')
    expect(tabs[0]?.classes()).toContain('info-tab-active')
    expect(wrapper.findAll('[role="tabpanel"]')).toHaveLength(1)
    expect(wrapper.get('[role="tabpanel"]').attributes('aria-labelledby')).toBe('info-tab-usage')

    expectTexts(compactText(wrapper), USAGE_TEXTS)
    expect(compactText(wrapper)).not.toContain('剪贴板历史与跨设备同步可能记录秘密')
    expect(wrapper.findAll('a')).toHaveLength(0)

    await tabs[1]?.trigger('click')
    expect(wrapper.findAll('[role="tabpanel"]')).toHaveLength(1)
    expect(wrapper.get('[role="tabpanel"]').attributes('aria-labelledby')).toBe('info-tab-security')
    expectTexts(compactText(wrapper), SECURITY_TEXTS)
    expect(wrapper.findAll('[role="tab"]')[1]?.attributes('aria-selected')).toBe('true')
    expect(wrapper.findAll('[role="tab"]')[0]?.attributes('aria-selected')).toBe('false')
    expect(wrapper.findAll('a')).toHaveLength(0)

    await wrapper.findAll('[role="tab"]')[2]?.trigger('click')
    expect(wrapper.findAll('[role="tabpanel"]')).toHaveLength(1)
    expect(wrapper.get('[role="tabpanel"]').attributes('aria-labelledby')).toBe('info-tab-about')
    const aboutText = compactText(wrapper)
    expectTexts(aboutText, ABOUT_TEXTS)
    expect(aboutText).not.toContain('生成结果无法由本工具恢复')
    const links = wrapper.findAll('a')
    expect(links.map((link) => link.attributes('href'))).toEqual(ALLOWED_HREFS)
    for (const link of links) {
      expect(link.attributes('target')).toBe('_blank')
      expect(link.attributes('rel')).toBe('noopener noreferrer')
    }
    const hint = wrapper
      .findAll('p')
      .find((paragraph) => paragraph.text().trim() === '以下链接将在新窗口打开外部网站：')
    if (hint === undefined) throw new Error('缺少新窗口打开外部网站的提示')
    const firstLink = links[0]
    if (firstLink === undefined) throw new Error('缺少外部链接')
    expect(
      hint.element.compareDocumentPosition(firstLink.element) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(wrapper.text()).not.toMatch(/绝对安全|完全安全|不可破解/)
  })

  it('桌面端标签页支持方向键、Home、End 与 roving tabindex', async () => {
    installMatchMedia(true)
    const wrapper = mount(InfoSection, { attachTo: document.body })
    const firstTab = wrapper.get('#info-tab-usage').element as HTMLButtonElement
    firstTab.focus()
    expect(document.activeElement).toBe(firstTab)

    await wrapper.get('#info-tab-usage').trigger('keydown', { key: 'ArrowRight' })
    await flushPromises()
    expect(wrapper.get('#info-tab-security').attributes('aria-selected')).toBe('true')
    expect(wrapper.get('#info-tab-usage').attributes('tabindex')).toBe('-1')
    expect(document.activeElement).toBe(wrapper.get('#info-tab-security').element)
    expect(wrapper.get('[role="tabpanel"]').text()).toContain('剪贴板历史与跨设备同步可能记录秘密')

    await wrapper.get('#info-tab-security').trigger('keydown', { key: 'End' })
    await flushPromises()
    expect(wrapper.get('#info-tab-about').attributes('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(wrapper.get('#info-tab-about').element)

    await wrapper.get('#info-tab-about').trigger('keydown', { key: 'Home' })
    await flushPromises()
    expect(wrapper.get('#info-tab-usage').attributes('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(wrapper.get('#info-tab-usage').element)

    await wrapper.get('#info-tab-usage').trigger('keydown', { key: 'ArrowLeft' })
    await flushPromises()
    expect(wrapper.get('#info-tab-about').attributes('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(wrapper.get('#info-tab-about').element)
  })

  it('移动端渲染三个默认收起的 Collapse，全部文案与许可全文都在同一卡片内', () => {
    installMatchMedia(false)
    const wrapper = mount(InfoSection)

    expect(wrapper.classes()).toContain('card')
    expect(wrapper.find('[role="tablist"]').exists()).toBe(false)
    expect(wrapper.find('[role="tabpanel"]').exists()).toBe(false)
    const disclosures = wrapper.findAll('details.info-disclosure')
    expect(disclosures).toHaveLength(3)
    expect(disclosures.map((details) => details.get('summary').text())).toEqual(CATEGORY_LABELS)
    for (const details of disclosures) {
      expect(details.attributes('open')).toBeUndefined()
      const summary = details.get('summary')
      expect(summary.classes()).toContain('info-summary')
      expect(summary.find('svg').exists()).toBe(false)
      expect(summary.find('.info-chevron').exists()).toBe(false)
    }
    expect(wrapper.findAll('details.info-disclosure > .info-disclosure-body')).toHaveLength(3)

    const text = compactText(wrapper)
    expectTexts(text, [...USAGE_TEXTS, ...SECURITY_TEXTS, ...ABOUT_TEXTS])
    expect(text).not.toMatch(/绝对安全|完全安全|不可破解/)

    const aboutDetails = getAboutDisclosure(wrapper)
    for (const details of disclosures.slice(0, 2)) {
      expect(details.findAll('a')).toHaveLength(0)
    }
    const links = aboutDetails.findAll('a')
    expect(links.map((link) => link.attributes('href'))).toEqual(ALLOWED_HREFS)
    for (const link of links) {
      expect(link.attributes('target')).toBe('_blank')
      expect(link.attributes('rel')).toBe('noopener noreferrer')
    }
    const license = aboutDetails.get('details.license-disclosure')
    expect(license.attributes('open')).toBeUndefined()
    expect(license.get('summary').text()).toBe('第三方许可与署名全文（THIRD_PARTY_NOTICES.md）')
    const renderedNotices = license.get('pre').element.textContent ?? ''
    const normalize = (value: string): string => value.replace(/\r\n/g, '\n').trim()
    expect(normalize(renderedNotices)).toBe(normalize(readProjectFile('THIRD_PARTY_NOTICES.md')))
    expect(renderedNotices.match(/Permission is hereby granted, free of charge/g)).toHaveLength(3)
    for (const expectedText of [
      'Copyright (c) 2026 group-e-cloud contributors',
      'Copyright (c) 2018-present, Yuxi (Evan) You',
      'Copyright (c) Tailwind Labs, Inc.',
      'Vue `3.5.47`',
      'Tailwind CSS `4.3.5`',
      'THE SOFTWARE IS PROVIDED "AS IS"',
    ]) {
      expect(renderedNotices).toContain(expectedText)
    }
  })

  it('移动端 Collapse 可独立展开与收起，并允许同时展开多个', async () => {
    installMatchMedia(false)
    const wrapper = mount(InfoSection)
    const usage = wrapper.findAll('details.info-disclosure')[0]
    const security = wrapper.findAll('details.info-disclosure')[1]
    if (usage === undefined || security === undefined) throw new Error('缺少折叠面板')
    expect(usage.attributes('open')).toBeUndefined()
    expect(security.attributes('open')).toBeUndefined()

    await usage.get('summary').trigger('click')
    expect(usage.attributes('open')).toBeDefined()
    expect(security.attributes('open')).toBeUndefined()

    await security.get('summary').trigger('click')
    expect(usage.attributes('open')).toBeDefined()
    expect(security.attributes('open')).toBeDefined()

    await usage.get('summary').trigger('click')
    expect(usage.attributes('open')).toBeUndefined()
    expect(security.attributes('open')).toBeDefined()
  })

  it('桌面与移动端复用 InfoContent，分类文案不在 InfoSection 中重复', () => {
    const sectionSource = readProjectFile('src/components/InfoSection.vue')
    const contentSource = readProjectFile('src/components/InfoContent.vue')
    expect(sectionSource).toContain("import InfoContent from './InfoContent.vue'")
    expect(sectionSource.match(/<InfoContent\b/g)).toHaveLength(2)
    expect(sectionSource).not.toContain('生成结果无法由本工具恢复')
    expect(contentSource).toContain('生成结果无法由本工具恢复')
    expect(contentSource).toContain('中文记忆提示本身也是秘密')
    expect(contentSource.replace(/\s+/g, ' ')).toContain('TAB 分隔的两列原文')
    expect(sectionSource).not.toMatch(/\b(?:localStorage|sessionStorage|indexedDB)\b/)
  })

  it('桌面与移动端可随断点即时切换，不持久化状态', async () => {
    const media = installMatchMedia(true)
    const wrapper = mount(InfoSection)
    expect(wrapper.find('[role="tablist"]').exists()).toBe(true)
    expect(wrapper.findAll('details.info-disclosure')).toHaveLength(0)

    media.setDesktop(false)
    await nextTick()
    await flushPromises()
    expect(wrapper.find('[role="tablist"]').exists()).toBe(false)
    expect(wrapper.findAll('details.info-disclosure')).toHaveLength(3)
    for (const details of wrapper.findAll('details.info-disclosure')) {
      expect(details.attributes('open')).toBeUndefined()
    }

    media.setDesktop(true)
    await nextTick()
    await flushPromises()
    expect(wrapper.find('[role="tablist"]').exists()).toBe(true)
    expect(wrapper.findAll('details.info-disclosure')).toHaveLength(0)
  })

  it('仅包含静态外部链接，不含图片、脚本、iframe、网络或存储调用', () => {
    const sourceFiles = [
      'src/components/InfoSection.vue',
      'src/components/InfoContent.vue',
      'src/components/infoCategories.ts',
    ]
    for (const file of sourceFiles) {
      const source = readProjectFile(file)
      const violations = FORBIDDEN_UI_SOURCE_RULES.filter((rule) => rule.pattern.test(source)).map(
        (rule) => `${file}：${rule.label}`,
      )
      expect(violations).toEqual([])
    }

    installMatchMedia(false)
    const wrapper = mount(InfoSection)
    const html = wrapper.html()
    expect(html).not.toMatch(/<(?:img|iframe|script|link|object|embed)\b/i)
    expect(html).not.toMatch(/\ssrc\s*=/i)
    expect(html).not.toMatch(/\son[a-z]+\s*=/i)
    expect(wrapper.findAll('[style]')).toHaveLength(0)
  })
})
