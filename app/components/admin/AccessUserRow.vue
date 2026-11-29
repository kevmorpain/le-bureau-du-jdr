<template>
  <div class="flex flex-wrap items-center gap-3 py-2">
    <UAvatar
      :src="user.avatar ?? undefined"
      :alt="user.name"
    />
    <div class="min-w-0 flex-1 basis-40 wrap-anywhere">
      <p class="font-medium">
        {{ user.name }}
      </p>
      <p class="text-sm text-muted">
        {{ user.email ?? $t('admin.user.no_email') }}
      </p>
      <p class="flex items-center gap-1 text-sm text-muted">
        <UIcon :name="PROVIDER_ICONS[user.provider]" />
        {{ $t('admin.user.account', { provider: $t(`admin.user.providers.${user.provider}`), id: user.id }) }}
      </p>
    </div>
    <slot />
  </div>
</template>

<script lang="ts" setup>
import type { AccessUser } from '~~/shared/utils/packAccess'

const { user } = defineProps<{ user: AccessUser }>()

const PROVIDER_ICONS = { discord: 'simple-icons:discord', google: 'simple-icons:google' } as const
</script>
