/**
 * 剪贴板只写服务。
 * 只调用 `clipboard.writeText(text)` 一次，不读取、不清除、不重试、不追加换行。
 */

/** 控制器依赖的最小剪贴板写入接口。 */
export interface ClipboardWriter {
  writeText(text: string): Promise<void>
}

/** 获取剪贴板对象；返回 `null`/非对象或缺少 `writeText` 时写入失败。 */
export type ClipboardProvider = () => unknown

/** 不携带秘密的固定失败提示。 */
export const CLIPBOARD_WRITE_ERROR = '无法写入剪贴板'

/** 懒读取浏览器剪贴板，不在模块加载或创建服务时访问 `navigator`。 */
function readBrowserClipboard(): unknown {
  if (typeof navigator === 'undefined') return null
  return navigator.clipboard
}

/**
 * 创建只写剪贴板服务。生产默认从 `navigator.clipboard` 取对象；
 * 测试可注入 provider 返回假剪贴板或异常场景。
 */
export function createClipboardService(
  provider: ClipboardProvider = readBrowserClipboard,
): ClipboardWriter {
  return {
    async writeText(text: string): Promise<void> {
      try {
        const clipboard: unknown = provider()
        if (
          (typeof clipboard !== 'object' && typeof clipboard !== 'function') ||
          clipboard === null
        ) {
          throw new Error(CLIPBOARD_WRITE_ERROR)
        }
        const writeText: unknown = Reflect.get(clipboard, 'writeText')
        if (typeof writeText !== 'function') {
          throw new Error(CLIPBOARD_WRITE_ERROR)
        }
        // 方法调用保证 this 指向剪贴板对象本身；仅写入调用方给出的精确文本。
        await (clipboard as ClipboardWriter).writeText(text)
      } catch {
        throw new Error(CLIPBOARD_WRITE_ERROR)
      }
    },
  }
}

/** 生产默认服务：调用 `writeText` 时才访问 `navigator.clipboard`。 */
export const clipboardService: ClipboardWriter = createClipboardService()
