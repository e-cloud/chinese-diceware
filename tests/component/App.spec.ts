// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'

import App from '../../src/App.vue'

describe('App（S1 最小应用）', () => {
  it('渲染标题与安全随机数源状态', () => {
    const wrapper = mount(App)

    expect(wrapper.find('h1').text()).toBe('中文 Diceware 密码生成器')
    expect(wrapper.text()).toMatch(/安全随机数源：(可用|不可用)/)
  })
})
