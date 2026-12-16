<template>
  <van-nav-bar
    :title="title"
    :left-arrow="showBack"
    :fixed="fixed"
    :placeholder="fixed"
    @click-left="onBack"
  >
    <template v-if="$slots.right" #right>
      <slot name="right" />
    </template>
  </van-nav-bar>
</template>

<script setup lang="ts">
import { useAttrs } from 'vue'
import { useRouter } from 'vue-router'

withDefaults(defineProps<{
  title: string
  showBack?: boolean
  fixed?: boolean
}>(), {
  showBack: true,
  fixed: true
})

const attrs = useAttrs()
const router = useRouter()

/**
 * A page that owns a multi-level view (e.g. the knowledge atlas) can bind
 * @back to step down a level; every other page keeps router.back().
 */
function onBack() {
  if (typeof attrs.onBack === 'function') {
    attrs.onBack()
    return
  }
  router.back()
}
</script>
