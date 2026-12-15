<script setup lang="ts">
import { hasSecureRandom } from './runtime-support'

// S1 临时最小应用：只展示标题与 Web Crypto 随机源状态，后续由正式界面替换。
const secureRandomAvailable = hasSecureRandom()
</script>

<template>
  <main class="mx-auto max-w-xl p-6">
    <h1 class="text-2xl font-bold text-cyan-700">中文 Diceware 密码生成器</h1>
    <p class="mt-4 text-slate-700">安全随机数源：{{ secureRandomAvailable ? '可用' : '不可用' }}</p>
  </main>
</template>
