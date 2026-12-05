<template>
  <div class="subject-tabs">
    <div class="subject-tabs__row" role="tablist">
      <button
        v-for="tab in tabs"
        :key="tab.subject"
        type="button"
        class="subject-tab"
        :class="{ 'subject-tab--active': tab.subject === modelValue }"
        role="tab"
        :aria-selected="tab.subject === modelValue"
        @click="$emit('update:modelValue', tab.subject)"
      >
        <span class="subject-tab__icon">{{ subjectIcon(tab.subject) }}</span>
        <span class="subject-tab__label">{{ subjectLabel(tab.subject) }}</span>
        <span class="subject-tab__badge">{{ tab.count }}</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: 'SubjectTabs' })

import { useI18n } from 'vue-i18n'
import { getContinentTheme } from '@/data/continentThemes'

export interface SubjectTab {
  subject: string
  count: number
}

defineProps<{
  modelValue: string
  tabs: SubjectTab[]
}>()

defineEmits<{
  'update:modelValue': [value: string]
}>()

const { t } = useI18n()

function subjectLabel(subject: string): string {
  const key = `learning.subject.${subject}`
  const translated = t(key)
  // If i18n returns the key itself, fall back to capitalized subject
  return translated === key ? subject.charAt(0).toUpperCase() + subject.slice(1) : translated
}

function subjectIcon(subject: string): string {
  return getContinentTheme(subject).icon
}
</script>

<style scoped>
.subject-tabs {
  position: sticky;
  top: 0;
  z-index: 10;
  background: var(--color-canvas);
  padding: 8px 0;
}

.subject-tabs__row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 0 var(--space-md);
}

.subject-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 14px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-pill);
  background: var(--color-surface-card);
  font-family: Inter, sans-serif;
  font-size: 14px;
  font-weight: 500;
  color: var(--color-body);
  white-space: nowrap;
  min-height: 44px;
  cursor: pointer;
}

.subject-tab--active {
  background: var(--color-primary);
  color: var(--color-on-dark);
  border-color: var(--color-primary);
}

.subject-tab__icon {
  font-size: 16px;
  line-height: 1;
}

.subject-tab__label {
  line-height: 1;
}

.subject-tab__badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  min-height: 22px;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background: var(--color-brand-ochre);
  color: var(--color-ink);
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum';
}

.subject-tab--active .subject-tab__badge {
  background: var(--color-surface-card);
  color: var(--color-ink);
}
</style>
