// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import type { DOMWrapper } from '@vue/test-utils'

import App from '../../src/App.vue'
import ConfigPanel from '../../src/components/ConfigPanel.vue'
import InfoSection from '../../src/components/InfoSection.vue'
import ResultPanel from '../../src/components/ResultPanel.vue'
import { FORBIDDEN_UI_SOURCE_RULES, OWNED_UI_FILES, readProjectFile } from './support'

enableAutoUnmount(afterEach)

const DESKTOP_QUERY = '(min-width: 1024px)'
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'
const ORIGINAL_MATCH_MEDIA = window.matchMedia
const scrollIntoViewMock = vi.fn()

beforeEach(() => {
  stubZeroRandomSource()
  setTestMatchMedia({ desktop: true })
  Object.defineProperty(Element.prototype, 'scrollIntoView', {
    configurable: true,
    writable: true,
    value: scrollIntoViewMock,
  })
  scrollIntoViewMock.mockClear()
})

afterEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: ORIGINAL_MATCH_MEDIA,
  })
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function setTestMatchMedia(options: { desktop: boolean; reducedMotion?: boolean }): void {
  const matchMedia = vi.fn((query: string) => {
    return {
      matches:
        query === DESKTOP_QUERY
          ? options.desktop
          : query === REDUCED_MOTION_QUERY
            ? options.reducedMotion === true
            : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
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
}

function stubZeroRandomSource(): void {
  vi.stubGlobal('crypto', {
    getRandomValues<T extends ArrayBufferView | null>(array: T): T {
      if (array !== null) {
        const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength)
        bytes.fill(0)
      }
      return array
    },
  })
}

interface ButtonHost {
  findAll(selector: string): DOMWrapper<Element>[]
}

function findButtonByAccessibleName(
  host: ButtonHost,
  name: string,
): DOMWrapper<Element> | undefined {
  return host
    .findAll('button')
    .find((button) => (button.attributes('aria-label') ?? button.text()).trim() === name)
}

function requireButton(host: ButtonHost, name: string): DOMWrapper<Element> {
  const button = findButtonByAccessibleName(host, name)
  if (button === undefined) throw new Error(`测试中找不到按钮：${name}`)
  return button
}

function hasButton(host: ButtonHost, name: string): boolean {
  return findButtonByAccessibleName(host, name) !== undefined
}

async function clickButton(host: ButtonHost, name: string): Promise<void> {
  await requireButton(host, name).trigger('click')
  await flushPromises()
}

describe('App', () => {
  it('渲染标题、副标题、默认配置、默认熵与长度，不含结果区域', () => {
    const wrapper = mount(App)
    const text = wrapper.text()

    expect(wrapper.find('h1').text()).toBe('中文密码短语生成器')
    expect(wrapper.text()).toContain('本地随机生成 · 不联网 · 不保存')
    expect(wrapper.find('main').exists()).toBe(true)
    expect(wrapper.find('header').exists()).toBe(true)

    expect(wrapper.get('main').classes()).toContain('page')
    expect(wrapper.get('.layout-grid').classes()).toContain('layout-grid')
    const card = wrapper.get('.config-column > .card')
    expect(card.classes()).toContain('card')
    expect(wrapper.get('.result-column').classes()).toContain('result-column')
    const emptyState = wrapper.get('section[aria-labelledby="result-empty-heading"]')
    expect(emptyState.classes()).toContain('card')
    expect(emptyState.text()).toContain('尚未生成密码短语')
    expect(emptyState.text()).toContain('在左侧配置参数并点击「生成密码短语」，结果会显示在这里。')

    expect(wrapper.findAll('h2').map((heading) => heading.text())).toEqual(['生成参数', '生成结果'])
    expect(wrapper.find('[role="tablist"]').exists()).toBe(true)
    expect(wrapper.findAll('output').map((output) => output.text())).toEqual(['5', '6', '0'])
    expect(text).toContain('84.9 bit')
    expect(text).toContain('21–36 字符')
    expect(text).not.toContain('低于 75 bit')

    expect(requireButton(wrapper, '均衡').attributes('aria-pressed')).toBe('true')
    expect(requireButton(wrapper, '拼音编码').attributes('aria-pressed')).toBe('true')
    expect(requireButton(wrapper, '无').attributes('aria-pressed')).toBe('true')

    const generateButton = requireButton(wrapper, '生成密码短语')
    expect(generateButton.attributes('disabled')).toBeUndefined()
    expect(generateButton.attributes('type')).toBe('button')
    expect(generateButton.classes()).toContain('min-h-11')
    expect(generateButton.classes()).toEqual(expect.arrayContaining(['btn-primary', 'btn-block']))

    expect(wrapper.findComponent(ResultPanel).exists()).toBe(false)
    expect(hasButton(wrapper, '显示')).toBe(false)
    expect(hasButton(wrapper, '重新生成')).toBe(false)
    expect(text).not.toContain('••••••••••••')

    const alert = wrapper.get('[role="alert"]')
    const status = wrapper.get('[role="status"]')
    expect(alert.attributes('aria-live')).toBe('assertive')
    expect(status.attributes('aria-live')).toBe('polite')
    expect(alert.text()).toBe('')
    expect(status.text()).toBe('')

    expect(wrapper.findComponent(ConfigPanel).exists()).toBe(true)
    expect(wrapper.findComponent(InfoSection).exists()).toBe(true)
    expect(wrapper.findAll('[autofocus]')).toHaveLength(0)
  })

  it('预设、模式、步进器与分隔符通过控制器更新界面', async () => {
    const wrapper = mount(App)

    await clickButton(wrapper, '增强')
    expect(wrapper.findAll('output').map((output) => output.text())).toEqual(['6', '6', '0'])
    expect(requireButton(wrapper, '增强').attributes('aria-pressed')).toBe('true')
    expect(requireButton(wrapper, '均衡').attributes('aria-pressed')).toBe('false')
    expect(wrapper.text()).toContain('97.9 bit')
    expect(wrapper.text()).toContain('24–42 字符')

    await clickButton(wrapper, '连字符')
    expect(requireButton(wrapper, '连字符').attributes('aria-pressed')).toBe('true')
    expect(wrapper.text()).toContain('29–47 字符')

    await clickButton(wrapper, '增加随机符号数量')
    expect(wrapper.findAll('output').map((output) => output.text())).toEqual(['6', '6', '1'])
    expect(requireButton(wrapper, '增强').attributes('aria-pressed')).toBe('false')
    expect(wrapper.text()).toContain('102.9 bit')

    await clickButton(wrapper, '五笔编码')
    expect(requireButton(wrapper, '五笔编码').attributes('aria-pressed')).toBe('true')
    expect(requireButton(wrapper, '拼音编码').attributes('aria-pressed')).toBe('false')
  })

  it('点击生成后出现默认遮蔽的结果与“重新生成”，清除后回到未生成状态', async () => {
    const wrapper = mount(App)
    await clickButton(wrapper, '生成密码短语')

    const resultPanel = wrapper.findComponent(ResultPanel)
    expect(resultPanel.exists()).toBe(true)
    expect(wrapper.findAll('h2').map((heading) => heading.text())).toEqual(['生成参数', '生成结果'])
    expect(resultPanel.props('passwordVisible')).toBe(false)
    expect(resultPanel.props('hintVisible')).toBe(false)
    expect(resultPanel.props('copyInFlight')).toBe(false)
    expect(resultPanel.find('#memory-hint').exists()).toBe(false)
    expect(resultPanel.find('ol').exists()).toBe(false)
    expect(resultPanel.find('span.whitespace-pre-wrap').exists()).toBe(false)
    expect(resultPanel.text()).toContain('••••••••••••')

    const generatedPassword = String((resultPanel.props('result') as { password: string }).password)
    expect(generatedPassword.length).toBeGreaterThan(0)
    expect(resultPanel.html()).not.toContain(generatedPassword)

    expect(hasButton(wrapper, '重新生成')).toBe(true)
    expect(hasButton(wrapper, '生成密码短语')).toBe(false)
    expect(wrapper.get('[role="alert"]').text()).toBe('')
    expect(wrapper.get('[role="status"]').text()).toBe('')

    await clickButton(resultPanel, '清除')
    expect(wrapper.findComponent(ResultPanel).exists()).toBe(false)
    expect(hasButton(wrapper, '生成密码短语')).toBe(true)
    expect(hasButton(wrapper, '重新生成')).toBe(false)
    expect(wrapper.get('[role="alert"]').text()).toBe('')
    expect(wrapper.get('[role="status"]').text()).toBe('结果已清除')
    expect(wrapper.text()).not.toContain('••••••••••••')

    await clickButton(wrapper, '生成密码短语')
    expect(wrapper.findComponent(ResultPanel).exists()).toBe(true)
    expect(wrapper.get('[role="status"]').text()).toBe('')
  })

  it('移动端未生成时不显示结果卡，首次生成成功会平滑滚动到结果位置', async () => {
    setTestMatchMedia({ desktop: false })
    const wrapper = mount(App, { attachTo: document.body })

    expect(wrapper.find('.result-column').exists()).toBe(false)
    expect(wrapper.find('[aria-labelledby="result-empty-heading"]').exists()).toBe(false)

    await clickButton(wrapper, '生成密码短语')
    await flushPromises()

    expect(wrapper.findComponent(ResultPanel).exists()).toBe(true)
    expect(wrapper.find('.result-column').exists()).toBe(true)
    expect(scrollIntoViewMock).toHaveBeenCalledTimes(1)
    expect(scrollIntoViewMock).toHaveBeenLastCalledWith({ block: 'start', behavior: 'smooth' })

    const resultPanel = wrapper.findComponent(ResultPanel)
    expect(resultPanel.props('passwordVisible')).toBe(false)
    expect(resultPanel.props('hintVisible')).toBe(false)
    const generatedPassword = String((resultPanel.props('result') as { password: string }).password)
    expect(resultPanel.html()).not.toContain(generatedPassword)
    expect(resultPanel.text()).toContain('••••••••••••')

    scrollIntoViewMock.mockClear()
    await clickButton(wrapper, '重新生成')
    await flushPromises()
    expect(scrollIntoViewMock).toHaveBeenCalledTimes(1)
    expect(scrollIntoViewMock).toHaveBeenLastCalledWith({ block: 'start', behavior: 'smooth' })
  })

  it('移动端降低动态效果时使用即时滚动，结果已在合适区域时不滚动', async () => {
    setTestMatchMedia({ desktop: false, reducedMotion: true })
    const wrapper = mount(App, { attachTo: document.body })
    await clickButton(wrapper, '生成密码短语')
    await flushPromises()
    expect(scrollIntoViewMock).toHaveBeenLastCalledWith({ block: 'start', behavior: 'auto' })
    wrapper.unmount()

    scrollIntoViewMock.mockClear()
    setTestMatchMedia({ desktop: false, reducedMotion: false })
    const rectSpy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
      top: 40,
      bottom: 140,
      left: 0,
      right: 300,
      width: 300,
      height: 100,
      x: 0,
      y: 40,
      toJSON: () => ({}),
    } as DOMRect)
    const second = mount(App, { attachTo: document.body })
    await clickButton(second, '生成密码短语')
    await flushPromises()
    expect(scrollIntoViewMock).not.toHaveBeenCalled()
    rectSpy.mockRestore()
  })

  it('桌面端不自动滚动，切换说明、修改参数和清除结果也不滚动', async () => {
    const wrapper = mount(App)
    await clickButton(wrapper, '生成密码短语')
    await flushPromises()
    expect(scrollIntoViewMock).not.toHaveBeenCalled()

    await wrapper.get('#info-tab-security').trigger('click')
    await flushPromises()
    expect(scrollIntoViewMock).not.toHaveBeenCalled()

    await clickButton(wrapper, '五笔编码')
    expect(wrapper.findComponent(ResultPanel).exists()).toBe(false)
    expect(scrollIntoViewMock).not.toHaveBeenCalled()

    await clickButton(wrapper, '生成密码短语')
    await flushPromises()
    await clickButton(wrapper, '清除')
    expect(wrapper.findComponent(ResultPanel).exists()).toBe(false)
    expect(scrollIntoViewMock).not.toHaveBeenCalled()
  })

  it('移动端失败、切换说明、修改参数与清除结果都不触发滚动', async () => {
    setTestMatchMedia({ desktop: false })
    vi.stubGlobal('crypto', {})
    const failed = mount(App)
    await clickButton(failed, '生成密码短语')
    await flushPromises()
    expect(failed.findComponent(ResultPanel).exists()).toBe(false)
    expect(failed.get('[role="alert"]').text()).toBe('当前浏览器无法提供安全随机数，未生成结果')
    expect(scrollIntoViewMock).not.toHaveBeenCalled()
    failed.unmount()

    stubZeroRandomSource()
    const wrapper = mount(App)
    await clickButton(wrapper, '生成密码短语')
    await flushPromises()
    scrollIntoViewMock.mockClear()

    await wrapper.get('details.info-disclosure summary').trigger('click')
    expect(scrollIntoViewMock).not.toHaveBeenCalled()

    await clickButton(wrapper, '五笔编码')
    expect(wrapper.findComponent(ResultPanel).exists()).toBe(false)
    expect(scrollIntoViewMock).not.toHaveBeenCalled()

    await clickButton(wrapper, '生成密码短语')
    await flushPromises()
    scrollIntoViewMock.mockClear()
    await clickButton(wrapper, '清除')
    expect(wrapper.findComponent(ResultPanel).exists()).toBe(false)
    expect(scrollIntoViewMock).not.toHaveBeenCalled()
  })

  it('低熵配置仍可生成，提示不阻断生成按钮', async () => {
    const wrapper = mount(App)
    for (let index = 0; index < 2; index += 1) {
      await clickButton(wrapper, '减少随机词语数量')
    }
    for (let index = 0; index < 6; index += 1) {
      await clickButton(wrapper, '减少随机数字数量')
    }

    expect(wrapper.findAll('output').map((output) => output.text())).toEqual(['3', '0', '0'])
    expect(wrapper.text()).toContain('39.0 bit')
    expect(wrapper.text()).toContain('低于 75 bit')

    const generateButton = requireButton(wrapper, '生成密码短语')
    expect(generateButton.attributes('disabled')).toBeUndefined()
    await clickButton(wrapper, '生成密码短语')
    expect(wrapper.findComponent(ResultPanel).exists()).toBe(true)
    expect(hasButton(wrapper, '重新生成')).toBe(true)
    expect(wrapper.text()).toContain('低于 75 bit')
  })

  it('修改配置会清除已有结果并恢复未生成按钮', async () => {
    const wrapper = mount(App)
    await clickButton(wrapper, '生成密码短语')
    expect(wrapper.findComponent(ResultPanel).exists()).toBe(true)

    await clickButton(wrapper, '五笔编码')
    expect(wrapper.findComponent(ResultPanel).exists()).toBe(false)
    expect(hasButton(wrapper, '生成密码短语')).toBe(true)
    expect(hasButton(wrapper, '重新生成')).toBe(false)
    expect(requireButton(wrapper, '五笔编码').attributes('aria-pressed')).toBe('true')
  })

  it('安全随机源不可用时在 alert 区域显示错误，不产生结果', async () => {
    vi.stubGlobal('crypto', {})
    const wrapper = mount(App)
    await clickButton(wrapper, '生成密码短语')

    expect(wrapper.findComponent(ResultPanel).exists()).toBe(false)
    const alert = wrapper.get('[role="alert"]')
    expect(alert.attributes('aria-live')).toBe('assertive')
    expect(alert.text()).toBe('当前浏览器无法提供安全随机数，未生成结果')
    expect(wrapper.get('[role="status"]').text()).toBe('')
    expect(wrapper.text()).not.toContain('••••••••••••')
    expect(hasButton(wrapper, '生成密码短语')).toBe(true)
    expect(hasButton(wrapper, '重新生成')).toBe(false)
  })

  it('界面源码不含禁止的网络、存储、样式注入与动态执行模式', () => {
    const violations: string[] = []
    for (const file of OWNED_UI_FILES) {
      const source = readProjectFile(file)
      for (const rule of FORBIDDEN_UI_SOURCE_RULES) {
        if (rule.pattern.test(source)) violations.push(`${file}：${rule.label}`)
      }
    }
    expect(violations).toEqual([])

    const appSource = readProjectFile('src/App.vue')
    expect(appSource).not.toMatch(/\bautofocus\b/i)
    expect(appSource).not.toMatch(/\b(?:ref|reactive|shallowRef|watch)\s*\(/)
    expect(appSource).toContain('role="alert"')
    expect(appSource).toContain('role="status"')
    expect(appSource).toMatch(/<ResultPanel\s+v-if="result"/)

    const resultSource = readProjectFile('src/components/ResultPanel.vue')
    const resultScript = resultSource.slice(0, resultSource.indexOf('</script>'))
    expect(resultScript).not.toMatch(/\b(?:ref|reactive|shallowRef|watch)\s*\(/)
    expect(resultScript).not.toMatch(/\bresult\.(?:password|selected|digits|symbols)\b/)
  })

  it('主样式保留 Tailwind 静态入口，不引入外部资源或暗色主题', () => {
    const css = readProjectFile('src/assets/main.css')
    expect(css).toContain("@import 'tailwindcss' source(none);")
    expect(css).toContain('@source "../**/*.{vue,ts}";')
    expect(css).toContain(':focus-visible')
    expect(css).toContain('--color-brand: #336799;')
    expect(css).toContain('--color-page-start: #eaf7f6;')
    expect(css).toContain('--color-page-end: #e7eefb;')
    expect(css).toContain('--radius-card: 18px;')
    expect(css).toContain('.layout-grid')
    expect(css).toContain('@media (min-width: 1024px)')
    expect(css).toContain('scroll-margin-top: 16px;')
    expect(css).toContain('.memory-grid')
    expect(css).toContain('grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr));')
    expect(css).not.toContain('#0891b2')
    expect(css).not.toMatch(/@font-face|url\(|@import\s+url|https?:\/\//)
    expect(css).not.toMatch(/prefers-color-scheme\s*:\s*dark|color-scheme\s*:\s*dark/)
  })
})
