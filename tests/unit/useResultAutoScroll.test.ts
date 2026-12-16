// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useResultAutoScroll } from '../../src/composables/useResultAutoScroll'

const DESKTOP_QUERY = '(min-width: 1024px)'
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'
const ORIGINAL_MATCH_MEDIA = window.matchMedia

function installMatchMedia(options: { desktop?: boolean; reducedMotion?: boolean }): void {
  const matchMedia = vi.fn((query: string) => {
    return {
      matches:
        query === DESKTOP_QUERY
          ? options.desktop === true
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

function createAnchor(
  top: number,
  options: { connected?: boolean } = {},
): { element: HTMLElement; scrollIntoViewMock: ReturnType<typeof vi.fn> } {
  const element = document.createElement('div')
  const scrollIntoViewMock = vi.fn()
  element.getBoundingClientRect = () =>
    ({
      top,
      bottom: top + 100,
      left: 0,
      right: 300,
      width: 300,
      height: 100,
      x: 0,
      y: top,
      toJSON: () => ({}),
    }) as DOMRect
  Object.defineProperty(element, 'scrollIntoView', {
    configurable: true,
    value: scrollIntoViewMock,
  })
  if (options.connected !== false) document.body.append(element)
  return { element, scrollIntoViewMock }
}

afterEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: ORIGINAL_MATCH_MEDIA,
  })
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

describe('useResultAutoScroll', () => {
  it('单列移动端结果位于下方时平滑对齐到顶部', async () => {
    installMatchMedia({ desktop: false })
    const { element, scrollIntoViewMock } = createAnchor(500)
    const { resultAnchor, scrollToResultIfNeeded } = useResultAutoScroll()
    resultAnchor.value = element

    await scrollToResultIfNeeded()
    expect(scrollIntoViewMock).toHaveBeenCalledTimes(1)
    expect(scrollIntoViewMock).toHaveBeenCalledWith({ block: 'start', behavior: 'smooth' })
  })

  it('结果顶部已在 16px 间距以上且处于视口上部时不重复滚动', async () => {
    installMatchMedia({ desktop: false })
    const atMargin = createAnchor(16)
    const insideUpperArea = createAnchor(200)
    const composable = useResultAutoScroll()

    composable.resultAnchor.value = atMargin.element
    await composable.scrollToResultIfNeeded()
    expect(atMargin.scrollIntoViewMock).not.toHaveBeenCalled()

    composable.resultAnchor.value = insideUpperArea.element
    await composable.scrollToResultIfNeeded()
    expect(insideUpperArea.scrollIntoViewMock).not.toHaveBeenCalled()
  })

  it('结果已滚出视口上方或位于视口下部时会滚动到顶部间距', async () => {
    installMatchMedia({ desktop: false })
    const above = createAnchor(0)
    const lower = createAnchor(500)
    const composable = useResultAutoScroll()

    composable.resultAnchor.value = above.element
    await composable.scrollToResultIfNeeded()
    expect(above.scrollIntoViewMock).toHaveBeenCalledTimes(1)

    composable.resultAnchor.value = lower.element
    await composable.scrollToResultIfNeeded()
    expect(lower.scrollIntoViewMock).toHaveBeenCalledTimes(1)
  })

  it('桌面双栏布局不触发自动滚动', async () => {
    installMatchMedia({ desktop: true })
    const { element, scrollIntoViewMock } = createAnchor(500)
    const { resultAnchor, scrollToResultIfNeeded } = useResultAutoScroll()
    resultAnchor.value = element

    await scrollToResultIfNeeded()
    expect(scrollIntoViewMock).not.toHaveBeenCalled()
  })

  it('偏好降低动态效果时使用即时滚动', async () => {
    installMatchMedia({ desktop: false, reducedMotion: true })
    const { element, scrollIntoViewMock } = createAnchor(500)
    const { resultAnchor, scrollToResultIfNeeded } = useResultAutoScroll()
    resultAnchor.value = element

    await scrollToResultIfNeeded()
    expect(scrollIntoViewMock).toHaveBeenCalledWith({ block: 'start', behavior: 'auto' })
  })

  it('结果节点尚未挂载或已卸载时安全跳过', async () => {
    installMatchMedia({ desktop: false })
    const { element, scrollIntoViewMock } = createAnchor(500, { connected: false })
    const { resultAnchor, scrollToResultIfNeeded } = useResultAutoScroll()

    await scrollToResultIfNeeded()
    expect(scrollIntoViewMock).not.toHaveBeenCalled()

    resultAnchor.value = element
    await scrollToResultIfNeeded()
    expect(scrollIntoViewMock).not.toHaveBeenCalled()
  })
})
