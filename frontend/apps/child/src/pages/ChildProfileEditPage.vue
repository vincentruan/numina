<template>
  <div class="profile-edit-page">
    <PageHeader :title="t('profileEdit.title')" />

    <div class="content">
      <button type="button" class="avatar-section" @click="showPicker = true">
        <UserAvatar
          :avatar-url="form.avatar_url"
          :avatar-color="form.avatar_color"
          :display-name="form.display_name"
          :size="96"
        />
        <span class="avatar-hint">{{ t('profileEdit.tapToChange') }}</span>
      </button>

      <div class="profile-form-card">
        <label class="profile-form-label" for="profile-display-name">
          {{ t('profileEdit.displayName') }}
        </label>
        <input
          id="profile-display-name"
          v-model="form.display_name"
          class="profile-form-input"
          type="text"
          :placeholder="t('profileEdit.displayNamePlaceholder')"
          maxlength="50"
          required
        />
      </div>

      <button type="button" class="profile-save-btn" :disabled="!canSave || saving" @click="onSave">
        {{ t('common.save') }}
      </button>
    </div>

    <ChildAvatarPicker
      v-model:show="showPicker"
      :current-avatar-url="form.avatar_url?.startsWith('/') ? form.avatar_url : undefined"
      @select-image="onSelectImage"
      @select-emoji="onSelectEmoji"
      @delete="onDeleteAvatar"
    />
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: 'ChildProfileEdit' })
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { showSuccessToast, showFailToast } from 'vant'
import { useAuthStore, useChildAuthStore } from '@numina/auth'
import PageHeader from '@/components/common/PageHeader.vue'
import UserAvatar from '@/components/common/UserAvatar.vue'
import ChildAvatarPicker from '@/components/common/ChildAvatarPicker.vue'
import http from '@/api'
import { toChildUser } from '@/utils/childSession'

const { t } = useI18n()
const router = useRouter()
const childAuthStore = useChildAuthStore()
const authStore = useAuthStore()

const form = ref({
  display_name: '',
  avatar_color: '#4F46E5',
  avatar_url: null as string | null,
})

const saving = ref(false)
const showPicker = ref(false)

onMounted(() => {
  const user = childAuthStore.childUser
  if (user) {
    form.value.display_name = user.display_name
    form.value.avatar_color = user.avatar_color
    form.value.avatar_url = user.avatar_url ?? null
  }
})

const canSave = computed(() => form.value.display_name.trim().length > 0)

async function onSave() {
  if (!canSave.value || saving.value) return

  saving.value = true
  try {
    await http.put('/auth/me', {
      display_name: form.value.display_name,
      avatar_color: form.value.avatar_color,
      avatar_url: form.value.avatar_url,
    })
    // Keep both stores in sync from the authoritative /auth/child/me response
    // so every avatar surface and a later refresh render the same profile.
    await authStore.fetchChildMe()
    childAuthStore.childUser = toChildUser(authStore.user!)
    showSuccessToast(t('common.success'))
    router.push('/settings')
  } catch {
    showFailToast(t('common.failed'))
  } finally {
    saving.value = false
  }
}

function onSelectImage(url: string) {
  form.value.avatar_url = url
  showPicker.value = false
}

function onSelectEmoji(emoji: string) {
  form.value.avatar_url = emoji
  showPicker.value = false
}

function onDeleteAvatar() {
  form.value.avatar_url = null
  showPicker.value = false
}
</script>

<style scoped>
.profile-edit-page {
  min-height: 100vh;
  background: var(--color-canvas);
}

.content {
  padding: var(--space-lg) var(--space-md) 48px;
  display: flex;
  flex-direction: column;
  gap: var(--space-lg);
}

.avatar-section {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 24px 16px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-md);
  background: var(--color-surface-card);
  cursor: pointer;
}

.avatar-hint {
  font-size: 13px;
  color: var(--color-muted);
}

.profile-form-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px;
  background: var(--color-surface-card);
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-md);
}

.profile-form-label {
  font-size: 14px;
  font-weight: 600;
  color: var(--color-muted);
}

.profile-form-input {
  width: 100%;
  min-height: 44px;
  padding: 10px 12px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-md);
  background: var(--color-surface-soft);
  color: var(--color-ink);
  font-family: Inter, sans-serif;
  font-size: 15px;
  outline: none;
}

.profile-form-input:focus {
  border-color: var(--color-primary);
}

.profile-save-btn {
  width: 100%;
  min-height: 48px;
  padding: 14px;
  border: none;
  border-radius: var(--radius-md);
  background: var(--color-primary);
  color: var(--color-on-primary);
  font-family: Inter, sans-serif;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
}

.profile-save-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.profile-save-btn:active {
  transform: scale(0.97);
}
</style>
