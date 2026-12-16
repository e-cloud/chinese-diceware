import { nextTick, ref } from 'vue'
import type { Ref } from 'vue'

import { DESKTOP_MEDIA_QUERY, useMediaQuery } from './useMediaQuery'

/** scrollIntoView 对齐顶部时保留的间距，与样式中的 scroll-margin-top 保持一致。 */
export const RESULT_SCROLL_MARGIN_PX = 16
/** 结果卡片已位于视口上部该比例范围内时，视为已在合适可视区域。 */
const SUITABLE_TOP_RATIO = 0.35
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

export interface ResultAutoScroll {
  readonly resultAnchor: Ref<HTMLElement | null>
  scrollToResultIfNeeded(): Promise<void>
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia(REDUCED_MOTION_QUERY).matches
  )
}

/**
 * 只在单列布局下把结果卡片滚动到视口上部；不读取或改写结果内容，
 * 不触碰有效期，也不使用定时器。
 */
export function useResultAutoScroll(): ResultAutoScroll {
  const resultAnchor = ref<HTMLElement | null>(null)
  const isDesktop = useMediaQuery(DESKTOP_MEDIA_QUERY)

  async function scrollToResultIfNeeded(): Promise<void> {
    if (isDesktop.value) return
    await nextTick()
    const element = resultAnchor.value
    if (element === null || !element.isConnected) return

    const rect = element.getBoundingClientRect()
    const suitableTop = Math.max(RESULT_SCROLL_MARGIN_PX, window.innerHeight * SUITABLE_TOP_RATIO)
    if (rect.top >= RESULT_SCROLL_MARGIN_PX && rect.top <= suitableTop) return

    element.scrollIntoView({
      block: 'start',
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    })
  }

  return { resultAnchor, scrollToResultIfNeeded }
}
