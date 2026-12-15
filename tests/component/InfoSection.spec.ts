// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'

import InfoSection from '../../src/components/InfoSection.vue'
import { FORBIDDEN_UI_SOURCE_RULES, readProjectFile } from './support'

function requireValue<T>(value: T | undefined, message: string): T {
  if (value === undefined) throw new Error(message)
  return value
}

describe('InfoSection', () => {
  it('渲染使用说明、安全边界、记忆说明与关于及署名', () => {
    const wrapper = mount(InfoSection)
    const sections = wrapper.findAll('section')

    expect(sections.map((section) => section.get('h2').text())).toEqual([
      '使用说明',
      '安全边界',
      '记忆说明',
      '关于及署名',
    ])
    for (const section of sections) {
      const labelledby = section.attributes('aria-labelledby')
      expect(labelledby).toBeTruthy()
      expect(section.find(`#${labelledby ?? ''}`).exists()).toBe(true)
    }

    const text = wrapper.text()
    for (const expectedText of [
      '生成结果无法由本工具恢复',
      '并在安全环境建立离线应急备份',
      '先随机抽取，再用画面或故事记忆，不能先编故事再选词',
      '本工具不联网、不保存任何内容',
      '剪贴板历史与跨设备同步可能记录秘密',
      '都不能保证撤销已经写入系统剪贴板的内容',
      '无法保证彻底擦除',
      '更换主密码意味着需要重新迁移网站密码',
      '反复重新生成并挑选“更好记”的结果会改变随机分布',
      '实际密码是拼音或五笔编码组成的 ASCII 字符串，不是汉字',
      '“拼音编码”不保证等同自然全拼或输入法结果',
      '请输入界面显示的原始拼音编码，不要按输入法习惯改写',
      '使所选结果不再具有理论熵保证',
      '中文记忆提示本身也是秘密',
      '5a37230adedf91453d8f255e7826415b034b8562',
      'pinyin8k.wordlist',
      'wubi8k.wordlist',
      'CC BY 4.0',
      'GPL-3.0',
      '未复用其 C++/Qt 程序代码',
      'TAB 分隔的两列原文',
      'MIT 许可',
    ]) {
      expect(text).toContain(expectedText)
    }
    expect(text).not.toMatch(/绝对安全|完全安全|不可破解/)
  })

  it('外链仅出现在关于及署名区块，并具备目标、rel 与外部提示', () => {
    const wrapper = mount(InfoSection)
    const sections = wrapper.findAll('section')
    const allowedHrefs = [
      'https://github.com/cfbao/chinese-diceware',
      'https://github.com/cfbao/chinese-diceware/tree/5a37230adedf91453d8f255e7826415b034b8562',
      'https://creativecommons.org/licenses/by/4.0/',
      'https://www.gnu.org/licenses/gpl-3.0.html',
    ]

    for (let index = 0; index < 3; index += 1) {
      const section = requireValue(sections[index], `缺少第 ${index + 1} 个说明区块`)
      expect(section.findAll('a')).toHaveLength(0)
    }

    const aboutSection = requireValue(sections[3], '缺少关于及署名区块')
    const links = aboutSection.findAll('a')
    expect(links.map((link) => link.attributes('href'))).toEqual(allowedHrefs)
    for (const link of links) {
      expect(link.attributes('target')).toBe('_blank')
      expect(link.attributes('rel')).toBe('noopener noreferrer')
    }

    const hint = requireValue(
      aboutSection
        .findAll('p')
        .find((paragraph) => paragraph.text().trim() === '以下链接将在新窗口打开外部网站：'),
      '缺少新窗口打开外部网站的提示',
    )
    const firstLink = requireValue(links[0], '缺少外部链接')
    expect(
      hint.element.compareDocumentPosition(firstLink.element) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  it('展示完整的 THIRD_PARTY_NOTICES.md，包含 Vue、Tailwind 与自有代码许可文本', () => {
    const wrapper = mount(InfoSection)
    const details = wrapper.get('details')
    expect(details.attributes('open')).toBeUndefined()
    expect(details.get('summary').text()).toBe('第三方许可与署名全文（THIRD_PARTY_NOTICES.md）')

    const renderedNotices = wrapper.get('details pre').element.textContent ?? ''
    const expectedNotices = readProjectFile('THIRD_PARTY_NOTICES.md')
    const normalize = (value: string): string => value.replace(/\r\n/g, '\n').trim()
    expect(normalize(renderedNotices)).toBe(normalize(expectedNotices))

    const noticeText = wrapper.get('details pre').text()
    expect(noticeText.match(/Permission is hereby granted, free of charge/g)).toHaveLength(3)
    for (const expectedText of [
      'Copyright (c) 2026 group-e-cloud contributors',
      'Copyright (c) 2018-present, Yuxi (Evan) You',
      'Copyright (c) Tailwind Labs, Inc.',
      'Vue `3.5.47`',
      'Tailwind CSS `4.3.5`',
      '@vue/runtime-dom',
      '@vue/runtime-core',
      '@vue/reactivity',
      '@vue/shared',
      'THE SOFTWARE IS PROVIDED "AS IS"',
    ]) {
      expect(noticeText).toContain(expectedText)
    }
  })

  it('仅包含静态外部链接，不含图片、脚本、iframe、网络或存储调用', () => {
    const wrapper = mount(InfoSection)
    const html = wrapper.html()

    expect(html).not.toMatch(/<(?:img|iframe|script|link|object|embed)\b/i)
    expect(html).not.toMatch(/\ssrc\s*=/i)
    expect(html).not.toMatch(/\son[a-z]+\s*=/i)
    expect(wrapper.findAll('[style]')).toHaveLength(0)

    const source = readProjectFile('src/components/InfoSection.vue')
    const violations = FORBIDDEN_UI_SOURCE_RULES.filter((rule) => rule.pattern.test(source)).map(
      (rule) => rule.label,
    )
    expect(violations).toEqual([])
  })
})
