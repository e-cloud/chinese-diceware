<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'

import { DESKTOP_MEDIA_QUERY, useMediaQuery } from '../composables/useMediaQuery'
import InfoContent from './InfoContent.vue'
import { INFO_CATEGORIES } from './infoCategories'
import type { InfoCategoryId } from './infoCategories'

const isDesktop = useMediaQuery(DESKTOP_MEDIA_QUERY)
const activeCategory = ref<InfoCategoryId>('usage')
const tabButtons = ref<HTMLButtonElement[]>([])

const activeCategoryInfo = computed(
  () =>
    INFO_CATEGORIES.find((category) => category.id === activeCategory.value) ?? INFO_CATEGORIES[0],
)

function selectCategory(categoryId: InfoCategoryId): void {
  activeCategory.value = categoryId
}

async function handleTabKeydown(event: KeyboardEvent, index: number): Promise<void> {
  let nextIndex: number | null = null
  if (event.key === 'ArrowRight') nextIndex = (index + 1) % INFO_CATEGORIES.length
  else if (event.key === 'ArrowLeft') {
    nextIndex = (index - 1 + INFO_CATEGORIES.length) % INFO_CATEGORIES.length
  } else if (event.key === 'Home') nextIndex = 0
  else if (event.key === 'End') nextIndex = INFO_CATEGORIES.length - 1
  if (nextIndex === null) return

  event.preventDefault()
  const nextCategory = INFO_CATEGORIES[nextIndex]
  if (nextCategory === undefined) return
  activeCategory.value = nextCategory.id
  await nextTick()
  tabButtons.value[nextIndex]?.focus()
}
</script>

<template>
  <div class="card">
    <div v-if="isDesktop">
      <div role="tablist" aria-label="说明与署名" class="info-tabs">
        <button
          v-for="(category, index) in INFO_CATEGORIES"
          :id="`info-tab-${category.id}`"
          :key="category.id"
          ref="tabButtons"
          type="button"
          role="tab"
          class="info-tab"
          :class="{ 'info-tab-active': activeCategory === category.id }"
          :aria-selected="activeCategory === category.id"
          :aria-controls="`info-panel-${category.id}`"
          :tabindex="activeCategory === category.id ? 0 : -1"
          @click="selectCategory(category.id)"
          @keydown="handleTabKeydown($event, index)"
        >
          {{ category.label }}
        </button>
      </div>

      <section
        :id="`info-panel-${activeCategoryInfo.id}`"
        role="tabpanel"
        :aria-labelledby="`info-tab-${activeCategoryInfo.id}`"
        tabindex="0"
        class="info-tab-panel"
      >
        <InfoContent :category="activeCategoryInfo.id" />
      </section>
    </div>

    <div v-else>
      <template v-for="(category, index) in INFO_CATEGORIES" :key="category.id">
        <details class="info-disclosure">
          <summary class="info-summary">
            <span>{{ category.label }}</span>
          </summary>
          <div class="info-disclosure-body">
            <InfoContent :category="category.id" />
          </div>
        </details>
        <div v-if="index < INFO_CATEGORIES.length - 1" class="divider"></div>
      </template>
    </div>
  </div>
</template>
