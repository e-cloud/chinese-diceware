<script setup lang="ts">
import ConfigPanel from './components/ConfigPanel.vue'
import InfoSection from './components/InfoSection.vue'
import ResultPanel from './components/ResultPanel.vue'
import { DESKTOP_MEDIA_QUERY, useMediaQuery } from './composables/useMediaQuery'
import { usePassphrase } from './composables/usePassphrase'
import { useResultAutoScroll } from './composables/useResultAutoScroll'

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

const isDesktop = useMediaQuery(DESKTOP_MEDIA_QUERY)
const { resultAnchor, scrollToResultIfNeeded } = useResultAutoScroll()

function handleGenerate(): void {
  generate()
  if (result.value !== null) {
    void scrollToResultIfNeeded()
  }
}
</script>

<template>
  <main class="page">
    <header class="mb-4 flex w-full items-center gap-3 lg:mb-6">
      <div
        aria-hidden="true"
        class="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-brand text-white"
      >
        <svg viewBox="0 0 24 24" class="h-5 w-5" fill="currentColor" aria-hidden="true">
          <circle cx="7" cy="7" r="2" />
          <circle cx="17" cy="7" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="7" cy="17" r="2" />
          <circle cx="17" cy="17" r="2" />
        </svg>
      </div>
      <div class="min-w-0">
        <h1
          class="text-[21px] leading-tight font-semibold tracking-[0.01em] text-ink sm:text-[22px]"
        >
          中文密码短语生成器
        </h1>
        <p class="mt-1 text-[12.5px] leading-snug text-muted">本地随机生成 · 不联网 · 不保存</p>
      </div>
      <span class="badge badge-accent ml-auto hidden shrink-0 sm:inline-flex">单文件 · 离线</span>
    </header>

    <div class="layout-grid">
      <div class="config-column min-w-0">
        <div class="card">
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

          <div class="mt-5">
            <button type="button" class="btn-primary btn-block min-h-11" @click="handleGenerate">
              {{ result ? '重新生成' : '生成密码短语' }}
            </button>
          </div>

          <div class="mt-3 space-y-2">
            <div role="alert" aria-live="assertive">
              <p v-if="errorMessage" class="notice-danger">
                {{ errorMessage }}
              </p>
            </div>
            <div role="status" aria-live="polite">
              <p v-if="statusMessage" class="notice-ok">
                {{ statusMessage }}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div v-if="result || isDesktop" ref="resultAnchor" class="result-column">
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
        <section v-else class="card" aria-labelledby="result-empty-heading">
          <h2 id="result-empty-heading" class="card-title text-[17px]">生成结果</h2>
          <div
            class="surface mt-4 flex min-h-[220px] flex-col items-center justify-center p-6 text-center"
          >
            <p class="text-[14px] font-medium text-ink">尚未生成密码短语</p>
            <p class="mt-1.5 text-[13px] leading-relaxed text-muted">
              在左侧配置参数并点击「生成密码短语」，结果会显示在这里。
            </p>
          </div>
        </section>
      </div>
    </div>

    <InfoSection class="mt-4 lg:mt-6" />
  </main>
</template>
