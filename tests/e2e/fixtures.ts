// 所有 E2E 的统一入口：测试结束后（含失败）先在 context 关闭前校验存储并清空 DOM，
// 避免 Playwright 生成的 error-context.md 或断言消息写入已揭示的密码。
// secretGuard 依赖内置 context fixture，确保其 teardown 早于该 context 关闭；
// 各测试自行创建的 context 也会在此统一校验、清空并关闭（依赖内置 context 的那一个除外）。
import { test as base, expect, type Page } from '@playwright/test'

import { BASE_URL, HTML_FILE_URL, INDEX_FILE_URL, assertNoStorageStateOrWrites } from './support'

const APP_HTTP_PREFIX = `${BASE_URL}/`

function isApplicationPage(page: Page): boolean {
  const url = page.url()
  return url === HTML_FILE_URL || url === INDEX_FILE_URL || url.startsWith(APP_HTTP_PREFIX)
}

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.split('\n')[0]?.slice(0, 200) ?? '未知错误'
}

function isClosedOrCrashed(page: Page, error: unknown): boolean {
  if (page.isClosed()) return true
  return /Target page, context or browser has been closed|Target crashed|Browser has been closed|browser has been closed/i.test(
    errorMessage(error),
  )
}

async function clearDom(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const field of Array.from(
      document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea'),
    )) {
      field.value = ''
    }
    document.documentElement.innerHTML = ''
    document.title = ''
  })
}

export const test = base.extend<{ secretGuard: void }>({
  secretGuard: [
    async ({ browser, context: guardContext }, use) => {
      await use()
      const failures: string[] = []
      for (const context of [...browser.contexts()]) {
        for (const page of [...context.pages()]) {
          if (page.isClosed()) continue
          if (isApplicationPage(page)) {
            try {
              await assertNoStorageStateOrWrites(page, {
                allowFileServiceWorkerDenied: page.url().startsWith('file:'),
              })
            } catch (error) {
              if (!isClosedOrCrashed(page, error)) {
                failures.push(`应用页面存储校验失败：${errorMessage(error)}`)
              }
            }
          }
          try {
            if (!page.isClosed()) await clearDom(page)
          } catch (error) {
            if (!isClosedOrCrashed(page, error)) {
              failures.push(`清空页面 DOM 失败：${errorMessage(error)}`)
            }
          }
        }
        if (context !== guardContext) {
          try {
            await context.close()
          } catch (error) {
            if (!/closed|crashed/i.test(errorMessage(error))) {
              failures.push(`关闭浏览器上下文失败：${errorMessage(error)}`)
            }
          }
        }
      }
      if (failures.length > 0) {
        throw new Error(`E2E 秘密清理或存储校验失败：${failures.join('；')}`)
      }
    },
    { auto: true },
  ],
})

export { expect }
