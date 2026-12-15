// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import type { DOMWrapper } from '@vue/test-utils'

import ConfigPanel from '../../src/components/ConfigPanel.vue'
import { LIMITS, PRESETS } from '../../src/core/constants'
import type { LengthRange, PassphraseConfig, PresetId } from '../../src/core/types'

interface ConfigPanelProps {
  config: PassphraseConfig
  entropyBits: number
  lengthRange: LengthRange | null
  activePresetId: PresetId | null
  isLowEntropy: boolean
}

const BASE_CONFIG: PassphraseConfig = {
  mode: 'pinyin',
  wordCount: 5,
  digitCount: 6,
  symbolCount: 0,
  separator: 'none',
}

function createProps(
  overrides: Partial<Omit<ConfigPanelProps, 'config'>> & {
    config?: Partial<PassphraseConfig>
  } = {},
): ConfigPanelProps {
  return {
    config: { ...BASE_CONFIG, ...overrides.config },
    entropyBits: overrides.entropyBits ?? 84.9,
    lengthRange: overrides.lengthRange === undefined ? { min: 21, max: 36 } : overrides.lengthRange,
    activePresetId: overrides.activePresetId === undefined ? 'balanced' : overrides.activePresetId,
    isLowEntropy: overrides.isLowEntropy ?? false,
  }
}

interface ButtonHost {
  findAll(selector: string): DOMWrapper<Element>[]
}

function findButtonByText(wrapper: ButtonHost, text: string): DOMWrapper<Element> {
  const button = wrapper.findAll('button').find((candidate) => candidate.text().trim() === text)
  if (button === undefined) throw new Error(`测试中找不到按钮：${text}`)
  return button
}

describe('ConfigPanel', () => {
  it('渲染当前配置、预设状态、熵与长度，不包含结果动作', () => {
    const wrapper = mount(ConfigPanel, { props: createProps() })

    expect(wrapper.get('h2').text()).toBe('生成参数')
    const text = wrapper.text()
    for (const label of [
      '编码方式',
      '拼音编码',
      '五笔编码',
      '快捷配置',
      '均衡',
      '纯词语',
      '增强',
      '128 bit 以上',
      '随机词语',
      '随机数字',
      '随机符号',
      '词间分隔符',
      '无',
      '连字符',
      '空格',
      '理论随机熵',
      '84.9 bit',
      '预计长度',
      '21–36 字符',
    ]) {
      expect(text).toContain(label)
    }

    expect(wrapper.findAll('output').map((output) => output.text())).toEqual(['5', '6', '0'])
    expect(wrapper.findAll('output').map((output) => output.attributes('aria-label'))).toEqual([
      '随机词语当前数量',
      '随机数字当前数量',
      '随机符号当前数量',
    ])

    expect(findButtonByText(wrapper, '拼音编码').attributes('aria-pressed')).toBe('true')
    expect(findButtonByText(wrapper, '五笔编码').attributes('aria-pressed')).toBe('false')
    expect(findButtonByText(wrapper, '无').attributes('aria-pressed')).toBe('true')
    expect(findButtonByText(wrapper, '连字符').attributes('aria-pressed')).toBe('false')
    expect(findButtonByText(wrapper, '空格').attributes('aria-pressed')).toBe('false')
    for (const preset of PRESETS) {
      expect(findButtonByText(wrapper, preset.label).attributes('aria-pressed')).toBe(
        preset.id === 'balanced' ? 'true' : 'false',
      )
    }

    expect(wrapper.findAll('fieldset').map((fieldset) => fieldset.get('legend').text())).toEqual([
      '编码方式',
      '快捷配置',
      '随机词语',
      '随机数字',
      '随机符号',
      '词间分隔符',
    ])

    for (const button of wrapper.findAll('button')) {
      const accessibleName = (button.attributes('aria-label') ?? button.text()).trim()
      expect(accessibleName.length).toBeGreaterThan(0)
      expect(button.attributes('type')).toBe('button')
      expect(button.classes()).toContain('min-h-11')
    }

    const buttonTexts = wrapper.findAll('button').map((button) => button.text().trim())
    for (const action of ['复制', '显示', '隐藏', '清除', '展开记忆提示', '收起记忆提示']) {
      expect(buttonTexts).not.toContain(action)
    }
  })

  it('点击任意预设都会 emit applyPreset，包括当前已选预设', async () => {
    const wrapper = mount(ConfigPanel, { props: createProps() })

    await findButtonByText(wrapper, '均衡').trigger('click')
    expect(wrapper.emitted('applyPreset')).toEqual([['balanced']])
    await findButtonByText(wrapper, '均衡').trigger('click')
    expect(wrapper.emitted('applyPreset')).toEqual([['balanced'], ['balanced']])

    for (const preset of PRESETS) {
      if (preset.id === 'balanced') continue
      await findButtonByText(wrapper, preset.label).trigger('click')
    }
    expect(wrapper.emitted('applyPreset')).toEqual([
      ['balanced'],
      ['balanced'],
      ['words'],
      ['enhanced'],
      ['128-plus'],
    ])
  })

  it('activePresetId 为 null 时没有预设处于选中态', () => {
    const wrapper = mount(ConfigPanel, {
      props: createProps({ activePresetId: null }),
    })
    for (const preset of PRESETS) {
      expect(findButtonByText(wrapper, preset.label).attributes('aria-pressed')).toBe('false')
    }
  })

  it('模式与分隔符点击按当前值 emit，aria-pressed 随 props 更新', async () => {
    const wrapper = mount(ConfigPanel, { props: createProps() })

    await findButtonByText(wrapper, '五笔编码').trigger('click')
    await findButtonByText(wrapper, '拼音编码').trigger('click')
    expect(wrapper.emitted('setMode')).toEqual([['wubi'], ['pinyin']])

    await findButtonByText(wrapper, '连字符').trigger('click')
    await findButtonByText(wrapper, '空格').trigger('click')
    await findButtonByText(wrapper, '无').trigger('click')
    expect(wrapper.emitted('setSeparator')).toEqual([['dash'], ['space'], ['none']])

    await wrapper.setProps({
      config: { ...BASE_CONFIG, mode: 'wubi', separator: 'dash' },
    })
    expect(findButtonByText(wrapper, '五笔编码').attributes('aria-pressed')).toBe('true')
    expect(findButtonByText(wrapper, '拼音编码').attributes('aria-pressed')).toBe('false')
    expect(findButtonByText(wrapper, '连字符').attributes('aria-pressed')).toBe('true')
    expect(findButtonByText(wrapper, '无').attributes('aria-pressed')).toBe('false')
  })

  it('三个步进器有可访问名称，加减按当前值 emit 相邻数量', async () => {
    const wrapper = mount(ConfigPanel, { props: createProps() })

    for (const label of ['随机词语', '随机数字', '随机符号']) {
      expect(wrapper.find(`button[aria-label="减少${label}数量"]`).exists()).toBe(true)
      expect(wrapper.find(`button[aria-label="增加${label}数量"]`).exists()).toBe(true)
    }

    await wrapper.get('button[aria-label="减少随机词语数量"]').trigger('click')
    await wrapper.get('button[aria-label="增加随机词语数量"]').trigger('click')
    expect(wrapper.emitted('setWordCount')).toEqual([[4], [6]])

    await wrapper.get('button[aria-label="减少随机数字数量"]').trigger('click')
    await wrapper.get('button[aria-label="增加随机数字数量"]').trigger('click')
    expect(wrapper.emitted('setDigitCount')).toEqual([[5], [7]])

    const decreaseSymbol = wrapper.get('button[aria-label="减少随机符号数量"]')
    expect(decreaseSymbol.attributes('disabled')).toBeDefined()
    await decreaseSymbol.trigger('click')
    expect(wrapper.emitted('setSymbolCount')).toBeUndefined()
    await wrapper.get('button[aria-label="增加随机符号数量"]').trigger('click')
    expect(wrapper.emitted('setSymbolCount')).toEqual([[1]])
  })

  it('步进器到达边界时禁用按钮，点击不 emit', async () => {
    const cases = [
      {
        label: '减少随机词语数量',
        event: 'setWordCount',
        config: { wordCount: LIMITS.wordCount.min },
      },
      {
        label: '增加随机词语数量',
        event: 'setWordCount',
        config: { wordCount: LIMITS.wordCount.max },
      },
      {
        label: '减少随机数字数量',
        event: 'setDigitCount',
        config: { digitCount: LIMITS.digitCount.min },
      },
      {
        label: '增加随机数字数量',
        event: 'setDigitCount',
        config: { digitCount: LIMITS.digitCount.max },
      },
      {
        label: '减少随机符号数量',
        event: 'setSymbolCount',
        config: { symbolCount: LIMITS.symbolCount.min },
      },
      {
        label: '增加随机符号数量',
        event: 'setSymbolCount',
        config: { symbolCount: LIMITS.symbolCount.max },
      },
    ] as const

    const results: { label: string; disabled: boolean; emitted: boolean }[] = []
    for (const item of cases) {
      const wrapper = mount(ConfigPanel, {
        props: createProps({ config: item.config }),
      })
      const button = wrapper.get(`button[aria-label="${item.label}"]`)
      const disabled = button.attributes('disabled') !== undefined
      await button.trigger('click')
      results.push({
        label: item.label,
        disabled,
        emitted: wrapper.emitted(item.event) !== undefined,
      })
      wrapper.unmount()
    }
    expect(results).toEqual(
      cases.map((item) => ({ label: item.label, disabled: true, emitted: false })),
    )
  })

  it('低熵提示仅在 isLowEntropy 为真时出现，且不禁用控件', async () => {
    const wrapper = mount(ConfigPanel, { props: createProps({ isLowEntropy: false }) })
    expect(wrapper.text()).not.toContain('低于 75 bit')

    const disabledBefore = wrapper
      .findAll('button')
      .map((button) => button.attributes('disabled') !== undefined)
    await wrapper.setProps({ isLowEntropy: true })
    expect(wrapper.text()).toContain('低于 75 bit')
    const disabledAfter = wrapper
      .findAll('button')
      .map((button) => button.attributes('disabled') !== undefined)
    expect(disabledAfter).toEqual(disabledBefore)
    for (const label of [
      '拼音编码',
      '五笔编码',
      '均衡',
      '纯词语',
      '增强',
      '128 bit 以上',
      '无',
      '连字符',
      '空格',
    ]) {
      expect(findButtonByText(wrapper, label).attributes('disabled')).toBeUndefined()
    }

    await wrapper.setProps({ isLowEntropy: false })
    expect(wrapper.text()).not.toContain('低于 75 bit')
  })

  it('长度范围为空时显示中性占位，不显示数字范围', () => {
    const wrapper = mount(ConfigPanel, { props: createProps({ lengthRange: null }) })
    expect(wrapper.text()).toContain('预计长度')
    expect(wrapper.text()).toContain('暂不可用')
    expect(wrapper.text()).not.toMatch(/\d+–\d+ 字符/)
  })
})
