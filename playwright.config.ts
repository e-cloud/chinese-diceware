import process from 'node:process'
import { defineConfig } from '@playwright/test'

// S1 基础配置：只使用系统已安装的 Chrome / Edge（channel），不下载额外浏览器。
// 测试用例与 file:// 验收在 S4 补充。
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  expect: {
    timeout: 5_000,
  },
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: 'list',
  use: {
    headless: true,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  projects: [
    {
      name: 'chrome',
      use: {
        channel: 'chrome',
      },
    },
    {
      name: 'msedge',
      use: {
        channel: 'msedge',
      },
    },
  ],
})
