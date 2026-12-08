<template>
  <UPageHeader
    :title="$t('admin.title')"
    :description="status === 'ready' ? $t('admin.description') : undefined"
  />

  <UPageBody>
    <p v-if="status === 'loading'">
      {{ $t('admin.loading') }}
    </p>

    <template v-else-if="status === 'ready'">
      <p v-if="!packs.length">
        {{ $t('admin.empty') }}
      </p>
      <PackAccessCard
        v-for="pack in packs"
        :key="pack.id"
        :pack
        :search-users="searchUsers"
        :grant-access="grantAccess"
        :revoke-access="revokeAccess"
      />
    </template>

    <UAlert
      v-else
      color="error"
      variant="subtle"
      :title="$t(`admin.status.${status}`)"
      :actions="status === 'failed' ? [{ label: $t('admin.retry'), onClick: () => load() }] : undefined"
    />
  </UPageBody>
</template>

<script lang="ts" setup>
const { packs, status, load, grantAccess, revokeAccess, searchUsers } = usePackAccess()

onMounted(load)
</script>
