<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { TopicIndexRow } from '@/api/learning'
import { domainLabel } from '@/utils/domainLabel'

const props = defineProps<{
  rows: TopicIndexRow[]
  placeholder?: string
}>()
const emit = defineEmits<{
  pick: [row: TopicIndexRow]
}>()

const { t, locale } = useI18n()

const rawQuery = ref('')
const query = ref('')
let debounceTimer: ReturnType<typeof setTimeout> | undefined

/** Case-insensitive match over the display/searchable fields, capped at 20. */
function matches(term: string): TopicIndexRow[] {
  const needle = term.trim().toLowerCase()
  if (!needle) return []
  return props.rows
    .filter((row) =>
      [row.name, row.name_zh, row.subject, row.domain].some(
        (field) => field != null && field.toLowerCase().includes(needle),
      ),
    )
    .slice(0, 20)
}

const filtered = computed(() => matches(query.value))
const hasQuery = computed(() => query.value.trim().length > 0)
const resolvedPlaceholder = computed(
  () => props.placeholder ?? t('knowledgeAtlas.searchPlaceholder'),
)

function onInput(event: Event) {
  const value = (event.target as HTMLInputElement).value
  rawQuery.value = value
  clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    query.value = value
  }, 150)
}

function onEnter() {
  // Pick from the *rendered* results, not the raw input: within the debounce
  // window the panel still shows the previous query (or nothing), so Enter must
  // only act on what the child actually sees.
  const first = filtered.value[0]
  if (first) emit('pick', first)
}

onBeforeUnmount(() => clearTimeout(debounceTimer))

/** Topic display name — prefer the localized title the child actually reads. */
function displayName(row: TopicIndexRow): string {
  return locale.value.startsWith('zh') && row.name_zh ? row.name_zh : row.name || row.id
}

function subjectLabel(subject: string): string {
  const key = `knowledgeAtlas.subject.${subject}`
  const value = t(key)
  return value === key ? domainLabel(t, subject) : value
}

function subtitle(row: TopicIndexRow): string {
  return t('knowledgeAtlas.searchResultSubtitle', {
    subject: subjectLabel(row.subject),
    domain: domainLabel(t, row.domain),
  })
}
</script>

<template>
  <div class="nka-search">
    <input
      class="nka-search-input"
      type="search"
      :value="rawQuery"
      :placeholder="resolvedPlaceholder"
      :aria-label="resolvedPlaceholder"
      @input="onInput"
      @keydown.enter="onEnter"
    />
    <div v-if="hasQuery" class="nka-search-results">
      <p v-if="filtered.length === 0" class="nka-search-empty">
        {{ t('knowledgeAtlas.searchEmpty') }}
      </p>
      <template v-else>
        <button
          v-for="row in filtered"
          :key="row.id"
          class="nka-search-result"
          type="button"
          :data-topic-id="row.id"
          @click="emit('pick', row)"
        >
          <span class="nka-search-result-name">{{ displayName(row) }}</span>
          <span class="nka-search-result-subtitle">{{ subtitle(row) }}</span>
        </button>
      </template>
    </div>
  </div>
</template>

<style scoped>
/* Tokens are inherited from the atlas host (.nka-root, including its dark-mode
   overrides) rather than re-declared here; the literal fallbacks only apply when
   the panel is mounted standalone, outside any .nka-root. */
.nka-search {
  display: flex;
  flex-direction: column;
  gap: 10px;
  color: var(--nka-ink, #494267);
  font-family: inherit;
}
.nka-search-input {
  width: 100%;
  padding: 10px 14px;
  border: 2px solid transparent;
  border-radius: 14px;
  background: var(--nka-paper, #fff8e8);
  color: var(--nka-ink, #494267);
  font: inherit;
  font-size: 15px;
  outline: none;
  -webkit-tap-highlight-color: transparent;
}
.nka-search-input:focus {
  border-color: var(--nka-accent, #59bdb5);
}
.nka-search-input::placeholder {
  color: #9a93b3;
}
.nka-search-results {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 320px;
  overflow-y: auto;
}
.nka-search-empty {
  margin: 0;
  padding: 14px;
  text-align: center;
  color: #9a93b3;
  font-size: 14px;
}
.nka-search-result {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  width: 100%;
  padding: 10px 14px;
  border: 0;
  border-radius: 12px;
  background: var(--nka-paper, #fff8e8);
  color: var(--nka-ink, #494267);
  text-align: left;
  cursor: pointer;
  font: inherit;
  -webkit-tap-highlight-color: transparent;
}
.nka-search-result:active {
  background: #efe7d2;
}
.nka-search-result-name {
  font-size: 15px;
  font-weight: 600;
}
.nka-search-result-subtitle {
  font-size: 12px;
  color: #6f678c;
}
</style>
