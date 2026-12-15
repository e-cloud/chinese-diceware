import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// S1 最小构建配置：Vue + Tailwind CSS 4 + vite-plugin-singlefile（唯一内联路径）。
// Vite 中间产物固定写入 .build/web，最终单文件由 scripts/build-candidate.mjs 复制到 dist/index.html。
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
})
