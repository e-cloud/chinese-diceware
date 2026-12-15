<script setup lang="ts">
import ConfigPanel from './components/ConfigPanel.vue'
import InfoSection from './components/InfoSection.vue'
import ResultPanel from './components/ResultPanel.vue'
import { usePassphrase } from './composables/usePassphrase'

// App 只负责布局与转发状态/动作；唯一的秘密状态、计时器和剪贴板调用都归 usePassphrase。
const {
  config,
  result,
  passwordVisible,
  hintVisible,
  copyInFlight,
  errorMessage,
  statusMessage,
  entropyBits,
  lengthRange,
  activePresetId,
  isLowEntropy,
  generate,
  applyPreset,
  setMode,
  setWordCount,
  setDigitCount,
  setSymbolCount,
  setSeparator,
  togglePasswordVisibility,
  toggleHintVisibility,
  copy,
  clear,
} = usePassphrase()
</script>

<template>
  <main class="min-h-screen bg-brand-50 px-4 py-8 text-slate-800 sm:px-6">
    <div
      class="mx-auto w-full max-w-2xl rounded-card border border-brand-100 bg-white p-4 shadow-sm sm:p-6"
    >
      <header class="text-center">
        <h1 class="text-2xl font-bold tracking-tight text-brand-800 sm:text-3xl">
          中文密码短语生成器
        </h1>
        <p class="mt-1 text-sm text-slate-600">本地随机生成 · 不联网 · 不保存</p>
      </header>

      <ConfigPanel
        :config="config"
        :entropy-bits="entropyBits"
        :length-range="lengthRange"
        :active-preset-id="activePresetId"
        :is-low-entropy="isLowEntropy"
        @apply-preset="applyPreset"
        @set-mode="setMode"
        @set-word-count="setWordCount"
        @set-digit-count="setDigitCount"
        @set-symbol-count="setSymbolCount"
        @set-separator="setSeparator"
      />

      <div class="mt-4">
        <button
          type="button"
          class="min-h-11 w-full rounded-lg bg-brand-600 px-4 py-3 text-base font-semibold text-white hover:bg-brand-700"
          @click="generate"
        >
          {{ result ? '重新生成' : '生成密码短语' }}
        </button>
      </div>

      <div class="mt-3 space-y-2">
        <div role="alert" aria-live="assertive">
          <p
            v-if="errorMessage"
            class="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
          >
            {{ errorMessage }}
          </p>
        </div>
        <div role="status" aria-live="polite">
          <p
            v-if="statusMessage"
            class="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700"
          >
            {{ statusMessage }}
          </p>
        </div>
      </div>

      <ResultPanel
        v-if="result"
        :result="result"
        :password-visible="passwordVisible"
        :hint-visible="hintVisible"
        :copy-in-flight="copyInFlight"
        @toggle-password="togglePasswordVisibility"
        @toggle-hint="toggleHintVisibility"
        @copy="copy"
        @clear="clear"
      />

      <InfoSection />
    </div>
  </main>
</template>
