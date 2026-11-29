<template>
  <template v-if="loggedIn">
    <UDropdownMenu :items="menuItems">
      <UButton
        :avatar="user?.avatar ? { src: user.avatar } : undefined"
        :icon="user?.avatar ? undefined : 'heroicons:user-circle'"
        :label="user?.name"
        color="neutral"
        variant="ghost"
        trailing-icon="heroicons:chevron-down-20-solid"
      />
    </UDropdownMenu>
    <AccountPreferencesModal v-model:open="preferencesOpen" />
  </template>

  <UButton
    v-else
    to="/login"
    label="Connexion"
    icon="heroicons:arrow-right-on-rectangle"
    color="neutral"
    variant="subtle"
  />
</template>

<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'

const { t } = useI18n()
const { loggedIn, user } = useUserSession()
const { logout } = useLogout()

const preferencesOpen = ref(false)

const canManageAccess = ref(false)

const loadPermissions = async () => {
  canManageAccess.value = false
  if (!loggedIn.value) return
  try {
    canManageAccess.value = (await $fetch<{ canManageAccess: boolean }>('/api/account/permissions')).canManageAccess
  } catch {
    // Offline or expired session: the menu goes without the link.
  }
}

onMounted(() => watch(loggedIn, loadPermissions, { immediate: true }))

const menuItems = computed<DropdownMenuItem[][]>(() => [
  [{ label: user.value?.name ?? 'Mon compte', type: 'label' }],
  [{
    label: 'Préférences',
    icon: 'i-heroicons:cog-6-tooth',
    onSelect: () => {
      preferencesOpen.value = true
    },
  }],
  ...(canManageAccess.value ? [[{ label: t('admin.link'), icon: 'i-heroicons:key', to: '/admin' }]] : []),
  [{
    label: 'Déconnexion',
    icon: 'heroicons:arrow-left-on-rectangle',
    onSelect: () => logout(),
  }],
])
</script>
