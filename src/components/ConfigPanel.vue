<script setup lang="ts">
import { LIMITS, MODES, PRESETS, SEPARATORS } from '../core/constants'
import type { LimitedField } from '../core/constants'
import type { LengthRange, Mode, PassphraseConfig, PresetId, Separator } from '../core/types'

interface Props {
  config: PassphraseConfig
  entropyBits: number
  lengthRange: LengthRange | null
  activePresetId: PresetId | null
  isLowEntropy: boolean
}

const props = defineProps<Props>()

const emit = defineEmits<{
  applyPreset: [id: PresetId]
  setMode: [mode: Mode]
  setWordCount: [value: number]
  setDigitCount: [value: number]
  setSymbolCount: [value: number]
  setSeparator: [separator: Separator]
}>()

const MODE_LABELS: Readonly<Record<Mode, string>> = {
  pinyin: '拼音编码',
  wubi: '五笔编码',
}

const SEPARATOR_LABELS: Readonly<Record<Separator, string>> = {
  none: '无',
  dash: '连字符',
  space: '空格',
}

interface CountStepper {
  readonly field: LimitedField
  readonly label: string
}

const COUNT_STEPPERS: readonly CountStepper[] = [
  { field: 'wordCount', label: '随机词语' },
  { field: 'digitCount', label: '随机数字' },
  { field: 'symbolCount', label: '随机符号' },
]

/** 只按当前 props 计算下一个值并交给父级；不在组件内保存或直接修改配置。 */
function emitCount(field: LimitedField, value: number): void {
  if (field === 'wordCount') emit('setWordCount', value)
  else if (field === 'digitCount') emit('setDigitCount', value)
  else emit('setSymbolCount', value)
}

function decreaseCount(field: LimitedField): void {
  const limit = LIMITS[field]
  const value = props.config[field]
  if (value <= limit.min) return
  emitCount(field, value - 1)
}

function increaseCount(field: LimitedField): void {
  const limit = LIMITS[field]
  const value = props.config[field]
  if (value >= limit.max) return
  emitCount(field, value + 1)
}
</script>

<template>
  <section aria-labelledby="config-heading" class="mt-6">
    <h2 id="config-heading" class="text-lg font-semibold text-slate-900">生成参数</h2>

    <div class="mt-3 space-y-3">
      <fieldset class="rounded-xl border border-slate-200 p-3">
        <legend class="px-1 text-sm font-medium text-slate-700">编码方式</legend>
        <div class="grid grid-cols-2 gap-2">
          <button
            v-for="mode in MODES"
            :key="mode"
            type="button"
            class="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 aria-pressed:border-brand-600 aria-pressed:bg-brand-600 aria-pressed:text-white"
            :aria-pressed="config.mode === mode"
            @click="emit('setMode', mode)"
          >
            {{ MODE_LABELS[mode] }}
          </button>
        </div>
      </fieldset>

      <fieldset class="rounded-xl border border-slate-200 p-3">
        <legend class="px-1 text-sm font-medium text-slate-700">快捷配置</legend>
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <button
            v-for="preset in PRESETS"
            :key="preset.id"
            type="button"
            class="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 aria-pressed:border-brand-600 aria-pressed:bg-brand-600 aria-pressed:text-white"
            :aria-pressed="activePresetId === preset.id"
            @click="emit('applyPreset', preset.id)"
          >
            {{ preset.label }}
          </button>
        </div>
      </fieldset>

      <div class="space-y-3">
        <fieldset
          v-for="stepper in COUNT_STEPPERS"
          :key="stepper.field"
          class="rounded-xl border border-slate-200 p-3"
        >
          <legend class="px-1 text-sm font-medium text-slate-700">{{ stepper.label }}</legend>
          <div class="flex items-center justify-between gap-3">
            <span class="text-xs text-slate-500">
              范围 {{ LIMITS[stepper.field].min }}–{{ LIMITS[stepper.field].max }}
            </span>
            <div class="flex items-center gap-2">
              <button
                type="button"
                class="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-slate-300 bg-white text-lg font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                :aria-label="`减少${stepper.label}数量`"
                :disabled="config[stepper.field] <= LIMITS[stepper.field].min"
                @click="decreaseCount(stepper.field)"
              >
                −
              </button>
              <output
                class="min-w-10 text-center text-base font-semibold tabular-nums text-slate-900"
                :aria-label="`${stepper.label}当前数量`"
              >
                {{ config[stepper.field] }}
              </output>
              <button
                type="button"
                class="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-slate-300 bg-white text-lg font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                :aria-label="`增加${stepper.label}数量`"
                :disabled="config[stepper.field] >= LIMITS[stepper.field].max"
                @click="increaseCount(stepper.field)"
              >
                +
              </button>
            </div>
          </div>
        </fieldset>
      </div>

      <fieldset class="rounded-xl border border-slate-200 p-3">
        <legend class="px-1 text-sm font-medium text-slate-700">词间分隔符</legend>
        <div class="grid grid-cols-3 gap-2">
          <button
            v-for="separator in SEPARATORS"
            :key="separator"
            type="button"
            class="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 aria-pressed:border-brand-600 aria-pressed:bg-brand-600 aria-pressed:text-white"
            :aria-pressed="config.separator === separator"
            @click="emit('setSeparator', separator)"
          >
            {{ SEPARATOR_LABELS[separator] }}
          </button>
        </div>
      </fieldset>

      <dl class="grid gap-2 rounded-xl bg-brand-50 p-3 text-sm sm:grid-cols-2">
        <div>
          <dt class="text-slate-600">理论随机熵</dt>
          <dd class="font-semibold text-slate-900">{{ entropyBits.toFixed(1) }} bit</dd>
        </div>
        <div>
          <dt class="text-slate-600">预计长度</dt>
          <dd class="font-semibold text-slate-900">
            {{ lengthRange === null ? '暂不可用' : `${lengthRange.min}–${lengthRange.max} 字符` }}
          </dd>
        </div>
      </dl>

      <p
        v-if="isLowEntropy"
        class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
      >
        当前配置的理论随机熵低于 75 bit，可考虑增加随机词语或数字数量。
      </p>
    </div>
  </section>
</template>
