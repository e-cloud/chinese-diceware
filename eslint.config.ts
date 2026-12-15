import { globalIgnores } from 'eslint/config'
import { defineConfigWithVueTs, vueTsConfigs } from '@vue/eslint-config-typescript'
import js from '@eslint/js'
import pluginVue from 'eslint-plugin-vue'
import pluginPlaywright from 'eslint-plugin-playwright'
import pluginVitest from '@vitest/eslint-plugin'
import skipFormatting from 'eslint-config-prettier/flat'
import globals from 'globals'

// S1 基础 ESLint 配置：Vue/TS、Vitest、Playwright 与 Node 侧 .mjs 脚本。
// 不使用 oxlint（方案要求只保留一套 lint 工具链），也不对安全规则做行内禁用。
export default defineConfigWithVueTs(
  {
    name: 'app/files-to-lint',
    files: ['**/*.{vue,ts,mts,tsx}'],
  },

  globalIgnores([
    '**/dist/**',
    '**/dist-ssr/**',
    '**/coverage/**',
    '**/.build/**',
    '**/reports/**',
    '**/test-results/**',
    '**/playwright-report/**',
    '**/data/upstream/**',
    '**/data/generated/**',
    '**/.scaffold-tmp/**',
  ]),

  ...pluginVue.configs['flat/essential'],
  vueTsConfigs.recommended,

  {
    ...pluginVitest.configs.recommended,
    name: 'app/vitest',
    files: [
      'tests/unit/**/*.{test,spec}.{ts,tsx}',
      'tests/component/**/*.{test,spec}.{ts,tsx}',
      'tests/scripts/**/*.{test,spec}.{ts,tsx}',
      'src/**/__tests__/**/*.{test,spec}.{ts,tsx}',
    ],
  },

  {
    ...pluginPlaywright.configs['flat/recommended'],
    name: 'app/playwright',
    files: ['tests/e2e/**/*.{test,spec}.{ts,tsx}'],
  },

  {
    ...js.configs.recommended,
    name: 'app/node-scripts',
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: {
      globals: globals.node,
    },
  },

  {
    name: 'app/node-config',
    files: ['vite.config.ts', 'vitest.config.ts', 'playwright.config.ts', 'eslint.config.ts'],
    languageOptions: {
      globals: globals.node,
    },
  },

  skipFormatting,
)
