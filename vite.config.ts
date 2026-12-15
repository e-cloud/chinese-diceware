import { fileURLToPath, URL } from 'node:url'

import { configDefaults, defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// S4 构建配置：Vue + Tailwind CSS 4 + vite-plugin-singlefile（唯一内联路径）。
// Vite 中间产物固定写入 .build/web；scripts/build-candidate.mjs 只消费该单文件，
// 再由 scripts/assemble.mjs 注入 CSP、生成四个候选文件并切换到 dist/。
export default defineConfig({
  base: './',
  plugins: [
    vue(),
    tailwindcss(),
    viteSingleFile({
      useRecommendedBuildConfig: true,
      removeViteModuleLoader: true,
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    target: 'es2022',
    outDir: '.build/web',
    emptyOutDir: true,
    sourcemap: false,
    cssCodeSplit: false,
    modulePreload: false,
  },
  test: {
    // 本地构建、干净克隆与报告目录不属于测试源码，避免嵌套克隆中的测试被重复收集。
    exclude: [
      ...configDefaults.exclude,
      '**/.build/**',
      '**/reports/**',
      '**/test-results/**',
      '**/playwright-report/**',
      '**/coverage/**',
    ],
  },
})
