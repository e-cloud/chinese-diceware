// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import type { DOMWrapper, VueWrapper } from '@vue/test-utils'

import ResultPanel from '../../src/components/ResultPanel.vue'
import type { GeneratedPassphrase, Mode } from '../../src/core/types'
import {
  FIXTURE_CODES,
  FIXTURE_CONFIG,
  FIXTURE_DIGITS,
  FIXTURE_PASSWORD,
  FIXTURE_SYMBOLS,
  FIXTURE_WORDS,
  collectAttributeValues,
  createFixtureResult,
  findFixtureMarker,
} from './support'

interface PanelState {
  result?: GeneratedPassphrase
  passwordVisible?: boolean
  hintVisible?: boolean
  copyInFlight?: boolean
}

function mountPanel(state: PanelState = {}): VueWrapper {
  return mount(ResultPanel, {
    props: {
      result: state.result ?? createFixtureResult(),
      passwordVisible: state.passwordVisible ?? false,
      hintVisible: state.hintVisible ?? false,
      copyInFlight: state.copyInFlight ?? false,
    },
  })
}

function findButtonByText(wrapper: VueWrapper, text: string): DOMWrapper<Element> {
  const button = wrapper.findAll('button').find((candidate) => candidate.text().trim() === text)
  if (button === undefined) throw new Error(`测试中找不到按钮：${text}`)
  return button
}

function expectNoFixtureMarkers(wrapper: VueWrapper): void {
  expect(findFixtureMarker(wrapper.html())).toBeUndefined()
  expect(findFixtureMarker(wrapper.text())).toBeUndefined()
  for (const value of collectAttributeValues(wrapper.element)) {
    expect(findFixtureMarker(value)).toBeUndefined()
  }
}

function withMode(mode: Mode): GeneratedPassphrase {
  return createFixtureResult({ config: { ...FIXTURE_CONFIG, mode } })
}

describe('ResultPanel', () => {
  it('默认完全遮蔽：密码、词卡、编码、后缀和提示文本都不存在于 DOM 与属性中', () => {
    const wrapper = mountPanel()
    const text = wrapper.text()

    expect(text).toContain('生成结果')
    expect(text).toContain('实际密码是 拼音编码（ASCII 编码），不是汉字。')
    expect(text).toContain('••••••••••••')
    expect(text).not.toContain('•••••••••••••')
    expect(text).toContain('字符长度')
    expect(text).toContain('37 字符')
    expect(text).toContain('生成时熵')
    expect(text).toContain('84.9 bit')

    expect(wrapper.find('#memory-hint').exists()).toBe(false)
    expect(wrapper.find('ol').exists()).toBe(false)
    expect(findButtonByText(wrapper, '展开记忆提示').attributes('aria-expanded')).toBe('false')
    expect(findButtonByText(wrapper, '展开记忆提示').attributes('aria-controls')).toBe(
      'memory-hint',
    )

    expect(wrapper.findAll('style')).toHaveLength(0)
    expect(wrapper.findAll('[style]')).toHaveLength(0)
    expect(wrapper.findAll('[hidden]')).toHaveLength(0)
    expect(wrapper.findAll('script')).toHaveLength(0)
    expectNoFixtureMarkers(wrapper)

    expect(wrapper.findAll('button').map((button) => button.text().trim())).toEqual([
      '显示',
      '复制',
      '清除',
      '展开记忆提示',
    ])
    for (const button of wrapper.findAll('button')) {
      expect(button.attributes('type')).toBe('button')
      expect(button.classes()).toContain('min-h-11')
    }
  })

  it('字符长度与熵为独立字段，遮蔽占位不暗示长度', () => {
    const wrapper = mountPanel({
      result: createFixtureResult({ length: 5, entropyBits: 12.34 }),
    })
    const fields = wrapper.get('dl')
    expect(fields.findAll('dt').map((item) => item.text())).toEqual(['字符长度', '生成时熵'])
    expect(fields.findAll('dd').map((item) => item.text())).toEqual(['5 字符', '12.3 bit'])
    expect(wrapper.text()).toContain('••••••••••••')
  })

  it('点击显示/隐藏与复制、清除、展开提示只 emit 事件，不自行渲染或读取明文', async () => {
    const wrapper = mountPanel()

    await findButtonByText(wrapper, '显示').trigger('click')
    expect(wrapper.emitted('togglePassword')).toEqual([[]])
    expect(wrapper.html()).not.toContain(FIXTURE_PASSWORD)

    await findButtonByText(wrapper, '复制').trigger('click')
    expect(wrapper.emitted('copy')).toEqual([[]])
    expect(wrapper.html()).not.toContain(FIXTURE_PASSWORD)

    const clearButton = findButtonByText(wrapper, '清除')
    expect(clearButton.attributes('disabled')).toBeUndefined()
    await clearButton.trigger('click')
    expect(wrapper.emitted('clear')).toEqual([[]])

    await findButtonByText(wrapper, '展开记忆提示').trigger('click')
    expect(wrapper.emitted('toggleHint')).toEqual([[]])
    expect(wrapper.find('#memory-hint').exists()).toBe(false)
    expectNoFixtureMarkers(wrapper)
  })

  it('显示密码后出现明文与隐藏按钮，取消显示后明文节点被移除', async () => {
    const wrapper = mountPanel()

    await wrapper.setProps({ passwordVisible: true })
    const text = wrapper.text()
    expect(text).toContain(FIXTURE_PASSWORD)
    expect(wrapper.find('#memory-hint').exists()).toBe(false)
    for (const value of collectAttributeValues(wrapper.element)) {
      expect(value).not.toContain(FIXTURE_PASSWORD)
    }

    const passwordSpan = wrapper.findAll('span').find((span) => span.text() === FIXTURE_PASSWORD)
    expect(passwordSpan).toBeDefined()
    expect(passwordSpan?.classes()).toEqual(
      expect.arrayContaining(['whitespace-pre-wrap', 'break-all']),
    )
    expect(wrapper.find('ol').exists()).toBe(false)
    expect(wrapper.html()).not.toContain(FIXTURE_CODES[0])
    expect(wrapper.html()).not.toContain(FIXTURE_WORDS[0])
    expect(wrapper.html()).not.toContain(FIXTURE_DIGITS)
    expect(wrapper.html()).not.toContain(FIXTURE_SYMBOLS)

    await findButtonByText(wrapper, '隐藏').trigger('click')
    expect(wrapper.emitted('togglePassword')).toEqual([[]])
    await wrapper.setProps({ passwordVisible: false })
    expectNoFixtureMarkers(wrapper)
    expect(wrapper.text()).toContain('••••••••••••')
  })

  it('仅显示密码时也提示完整秘密已暴露，不出现另一部分仍受保护的文案', () => {
    const wrapper = mountPanel({ passwordVisible: true, hintVisible: false })
    const text = wrapper.text()

    expect(text).toContain(FIXTURE_PASSWORD)
    expect(text).toContain('完整秘密已暴露')
    expect(text).not.toContain('另一部分')
    expect(text).not.toMatch(/另一部分[^。\n]*(?:保护|安全)/)
    expect(text).toContain('密码与中文记忆提示任一部分可见，都等于完整秘密已暴露。')
    expect(wrapper.find('#memory-hint').exists()).toBe(false)
  })

  it('仅展开记忆提示时也提示完整秘密已暴露，密码仍保持遮蔽', () => {
    const wrapper = mountPanel({ passwordVisible: false, hintVisible: true })
    const text = wrapper.text()

    expect(text).toContain('完整秘密已暴露')
    expect(text).toContain('密码与中文提示任一部分可见，都等于完整秘密已暴露。')
    expect(text).toContain('••••••••••••')
    expect(wrapper.html()).not.toContain(FIXTURE_PASSWORD)
    expect(text).not.toContain('另一部分')
  })

  it('展开提示后按原始顺序渲染编号词卡、汉字、编码、模式标签与独立后缀', () => {
    const wrapper = mountPanel({ hintVisible: true, passwordVisible: false })
    const text = wrapper.text()

    expect(findButtonByText(wrapper, '收起记忆提示').attributes('aria-expanded')).toBe('true')
    expect(findButtonByText(wrapper, '收起记忆提示').attributes('aria-controls')).toBe(
      'memory-hint',
    )
    const hint = wrapper.get('#memory-hint')
    expect(hint.text()).toContain('展开记忆提示即显示完整秘密')
    expect(text).toContain('实际密码是 拼音编码（ASCII 编码），不是汉字。')
    expect(text).not.toContain('标准全拼')

    const cards = hint.findAll('li')
    expect(cards).toHaveLength(2)
    const cardParts = cards.map((card) => card.findAll('span').map((item) => item.text()))
    expect(cardParts[0]).toEqual(['1', FIXTURE_WORDS[0], FIXTURE_CODES[0], '拼音编码'])
    expect(cardParts[1]).toEqual(['2', FIXTURE_WORDS[1], FIXTURE_CODES[1], '拼音编码'])

    const suffix = hint.get('dl')
    expect(suffix.findAll('dt').map((item) => item.text())).toEqual(['数字后缀', '符号后缀'])
    expect(suffix.findAll('dd').map((item) => item.text())).toEqual([
      FIXTURE_DIGITS,
      FIXTURE_SYMBOLS,
    ])
    for (const card of cards) {
      expect(card.text()).not.toContain(FIXTURE_DIGITS)
      expect(card.text()).not.toContain(FIXTURE_SYMBOLS)
    }
    expect(wrapper.html()).not.toContain(FIXTURE_PASSWORD)
  })

  it('五笔模式使用“五笔编码”标签', () => {
    const wrapper = mountPanel({ result: withMode('wubi'), hintVisible: true })
    const text = wrapper.text()

    expect(text).toContain('实际密码是 五笔编码（ASCII 编码），不是汉字。')
    expect(text).not.toContain('拼音编码')
    expect(text).not.toContain('标准全拼')
    for (const card of wrapper.findAll('#memory-hint li')) {
      expect(card.text()).toContain('五笔编码')
    }
  })

  it('没有数字与符号后缀时单独说明，不渲染空后缀', () => {
    const wrapper = mountPanel({
      result: createFixtureResult({ digits: '', symbols: '' }),
      hintVisible: true,
    })
    const hint = wrapper.get('#memory-hint')

    expect(hint.text()).toContain('本次未生成数字或符号后缀。')
    expect(hint.findAll('dt').map((item) => item.text())).not.toContain('数字后缀')
    expect(hint.findAll('dt').map((item) => item.text())).not.toContain('符号后缀')
  })

  it('收起提示后词卡、编码、后缀节点全部被移除', async () => {
    const wrapper = mountPanel({ passwordVisible: true, hintVisible: true })
    expect(wrapper.find('#memory-hint').exists()).toBe(true)
    expect(wrapper.html()).toContain(FIXTURE_PASSWORD)

    await wrapper.setProps({ passwordVisible: false, hintVisible: false })
    expect(wrapper.find('#memory-hint').exists()).toBe(false)
    expect(wrapper.find('ol').exists()).toBe(false)
    expectNoFixtureMarkers(wrapper)
  })

  it('复制进行中显示“正在复制…”并禁用，点击不 emit copy；清除始终可用', async () => {
    const wrapper = mountPanel({ copyInFlight: true })

    const busyButton = findButtonByText(wrapper, '正在复制…')
    expect(busyButton.attributes('disabled')).toBeDefined()
    await busyButton.trigger('click')
    expect(wrapper.emitted('copy')).toBeUndefined()

    expect(findButtonByText(wrapper, '显示').attributes('disabled')).toBeUndefined()
    expect(findButtonByText(wrapper, '展开记忆提示').attributes('disabled')).toBeUndefined()
    const clearButton = findButtonByText(wrapper, '清除')
    expect(clearButton.attributes('disabled')).toBeUndefined()
    await clearButton.trigger('click')
    expect(wrapper.emitted('clear')).toEqual([[]])

    await wrapper.setProps({ copyInFlight: false })
    const idleButton = findButtonByText(wrapper, '复制')
    expect(idleButton.attributes('disabled')).toBeUndefined()
    await idleButton.trigger('click')
    expect(wrapper.emitted('copy')).toEqual([[]])
  })

  it('隐藏密码时也能点击复制与清除，不触碰剪贴板', async () => {
    const wrapper = mountPanel({ passwordVisible: false })
    expect(wrapper.get('dl').text()).toContain('字符长度')

    await findButtonByText(wrapper, '复制').trigger('click')
    await findButtonByText(wrapper, '清除').trigger('click')
    expect(wrapper.emitted('copy')).toEqual([[]])
    expect(wrapper.emitted('clear')).toEqual([[]])
    expect(wrapper.html()).not.toContain(FIXTURE_PASSWORD)
  })
})
