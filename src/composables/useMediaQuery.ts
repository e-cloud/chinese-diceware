import { getCurrentScope, onScopeDispose, readonly, ref } from 'vue'
import type { Ref } from 'vue'

/** 与 Tailwind 默认 lg 断点保持一致的桌面布局条件。 */
export const DESKTOP_MEDIA_QUERY = '(min-width: 1024px)'

/** 订阅单个媒体查询；只返回只读响应式布尔值，不读写任何存储。 */
export function useMediaQuery(query: string): Readonly<Ref<boolean>> {
  const isMatch = ref(false)
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return readonly(isMatch)
  }

  const media = window.matchMedia(query)
  isMatch.value = media.matches
  const handleChange = (event: MediaQueryListEvent): void => {
    isMatch.value = event.matches
  }
  const supportsListener = typeof media.addEventListener === 'function'
  if (supportsListener) {
    media.addEventListener('change', handleChange)
  }

  if (getCurrentScope() !== undefined) {
    onScopeDispose(() => {
      if (supportsListener) media.removeEventListener('change', handleChange)
    })
  }

  return readonly(isMatch)
}
