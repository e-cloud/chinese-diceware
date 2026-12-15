<script setup lang="ts">
import { computed } from 'vue'

import type { GeneratedPassphrase } from '../core/types'

interface Props {
  result: GeneratedPassphrase
  passwordVisible: boolean
  hintVisible: boolean
  copyInFlight: boolean
}

const props = defineProps<Props>()

const emit = defineEmits<{
  togglePassword: []
  toggleHint: []
  copy: []
  clear: []
}>()

/** 仅根据结果中的模式标签做静态映射，不缓存任何密码、词卡或后缀内容。 */
const modeLabel = computed<'拼音编码' | '五笔编码'>(() =>
  props.result.config.mode === 'pinyin' ? '拼音编码' : '五笔编码',
)
</script>

<template>
  <section aria-labelledby="result-heading" class="card mt-4">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <h2 id="result-heading" class="card-title text-[17px]">生成结果</h2>
      <span class="badge badge-accent">{{ modeLabel }}</span>
    </div>

    <p class="notice-info mt-2">
      实际密码是 {{ modeLabel }}（ASCII
      编码），不是汉字。密码与中文记忆提示任一部分可见，都等于完整秘密已暴露。
    </p>

    <p v-if="passwordVisible || hintVisible" class="notice-warn mt-2">
      当前已有秘密内容显示在页面上：完整秘密已暴露，请注意周围环境与屏幕记录。
    </p>

    <div class="surface mt-4 p-4">
      <div class="row-between">
        <h3 class="text-[14px] font-medium text-ink">实际密码</h3>
        <div class="row gap-2">
          <button
            type="button"
            class="btn-ghost min-h-11 px-3.5 text-[13.5px]"
            @click="emit('togglePassword')"
          >
            {{ passwordVisible ? '隐藏' : '显示' }}
          </button>
          <button
            type="button"
            class="btn-primary min-h-11 px-3.5 text-[13.5px]"
            :disabled="copyInFlight"
            @click="emit('copy')"
          >
            {{ copyInFlight ? '正在复制…' : '复制' }}
          </button>
          <button
            type="button"
            class="btn-ghost min-h-11 px-3.5 text-[13.5px]"
            @click="emit('clear')"
          >
            清除
          </button>
        </div>
      </div>

      <p class="pw-value mt-3">
        <span v-if="passwordVisible" class="whitespace-pre-wrap break-all">{{
          result.password
        }}</span>
        <span v-else class="select-none text-muted">••••••••••••</span>
      </p>

      <dl class="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
        <div class="flex gap-1">
          <dt class="text-muted">字符长度</dt>
          <dd class="font-semibold text-ink">{{ result.length }} 字符</dd>
        </div>
        <div class="flex gap-1">
          <dt class="text-muted">生成时熵</dt>
          <dd class="font-semibold text-ink">{{ result.entropyBits.toFixed(1) }} bit</dd>
        </div>
      </dl>
    </div>

    <div class="surface mt-4 p-4">
      <div class="row-between">
        <h3 class="text-[14px] font-medium text-ink">中文记忆提示</h3>
        <button
          type="button"
          class="btn-ghost min-h-11 px-3.5 text-[13.5px]"
          :aria-expanded="hintVisible"
          aria-controls="memory-hint"
          @click="emit('toggleHint')"
        >
          {{ hintVisible ? '收起记忆提示' : '展开记忆提示' }}
        </button>
      </div>

      <p class="mt-2 text-[12.5px] leading-[1.6] text-muted">
        中文词卡用于记忆，实际密码仍为上面的 {{ modeLabel }}；数字与符号后缀单独列出。
      </p>

      <div v-if="hintVisible" id="memory-hint" class="mt-3 space-y-3">
        <p class="notice-warn">
          展开记忆提示即显示完整秘密；密码与中文提示任一部分可见，都等于完整秘密已暴露。
        </p>

        <ol class="list-none space-y-2 p-0">
          <li
            v-for="(entry, index) in result.selected"
            :key="index"
            class="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-[12px] border border-line bg-card px-3 py-2"
          >
            <span
              class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#eaf1f8] text-[12px] font-semibold text-brand"
            >
              {{ index + 1 }}
            </span>
            <span class="text-[15px] font-medium text-ink">{{ entry[1] }}</span>
            <span class="ml-auto font-mono text-[13px] break-all text-muted">{{ entry[0] }}</span>
            <span class="badge">{{ modeLabel }}</span>
          </li>
        </ol>

        <dl class="flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
          <div v-if="result.digits.length > 0" class="flex gap-1">
            <dt class="text-muted">数字后缀</dt>
            <dd class="font-mono break-all text-ink">{{ result.digits }}</dd>
          </div>
          <div v-if="result.symbols.length > 0" class="flex gap-1">
            <dt class="text-muted">符号后缀</dt>
            <dd class="font-mono break-all text-ink">{{ result.symbols }}</dd>
          </div>
        </dl>

        <p
          v-if="result.digits.length === 0 && result.symbols.length === 0"
          class="text-[13px] text-muted"
        >
          本次未生成数字或符号后缀。
        </p>
      </div>
    </div>

    <p class="mt-4 text-[12.5px] leading-[1.65] text-muted">
      生成结果会在 5
      分钟后自动清除，刷新或离开页面时也会移除。复制和清除不会读取或清空系统剪贴板，已写入剪贴板的内容无法由本工具撤回；剪贴板历史或跨设备同步可能记录该内容。清除只移除当前页面与内存中的引用，JavaScript
      字符串和浏览器进程内存无法保证彻底擦除。
    </p>
  </section>
</template>
