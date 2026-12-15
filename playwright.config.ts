import process from 'node:process'
import { defineConfig } from '@playwright/test'

// 只使用系统已安装的 Chrome / Edge（channel），不下载额外浏览器。
// 双项目串行执行；不保留 trace/截图/视频，避免取证物含秘密。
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
  // 只读校验现有候选报告与 dist；不重建产物。
  globalSetup: './tests/e2e/global-setup.ts',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    headless: true,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  webServer: {
    command: 'node scripts/serve-dist.mjs',
    url: 'http://127.0.0.1:4173/',
    reuseExistingServer: false,
    timeout: 20_000,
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
