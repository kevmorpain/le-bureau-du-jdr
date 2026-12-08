<template>
  <UCard :aria-label="pack.name">
    <template #header>
      <h2 class="text-lg font-semibold wrap-anywhere">
        {{ pack.name }}
      </h2>
      <p class="text-sm text-muted wrap-anywhere">
        {{ pack.key }}
      </p>
    </template>

    <div class="space-y-6">
      <section>
        <h3 class="font-medium">
          {{ $t('admin.members.title', pack.users.length) }}
        </h3>
        <p
          v-if="!pack.users.length"
          class="text-sm text-muted"
        >
          {{ $t('admin.members.empty') }}
        </p>
        <AccessUserRow
          v-for="user in pack.users"
          :key="user.id"
          :user
          data-test="member"
        >
          <UButton
            color="error"
            variant="soft"
            :label="$t('admin.members.revoke')"
            :aria-label="$t('admin.members.revoke_aria', getAccountLabel(user))"
            :disabled="isBusy"
            @click="handleRevokeClick(user)"
          />
        </AccessUserRow>
      </section>

      <section class="space-y-2">
        <h3 class="font-medium">
          {{ $t('admin.search.title') }}
        </h3>
        <form
          class="flex flex-wrap gap-2"
          @submit.prevent="handleSearch"
        >
          <UInput
            v-model="query"
            class="flex-1 basis-60"
            icon="heroicons:magnifying-glass"
            :placeholder="$t('admin.search.placeholder')"
            :aria-label="$t('admin.search.title')"
            :maxlength="100"
          />
          <UButton
            type="submit"
            :label="$t('admin.search.submit')"
            :disabled="isBusy || !isUserSearchLongEnough(query)"
          />
        </form>
        <p class="text-sm text-muted">
          {{ $t('admin.search.help', { min: MIN_USER_SEARCH_LENGTH }) }}
        </p>

        <div
          v-if="result"
          aria-live="polite"
        >
          <p v-if="!result.users.length">
            {{ $t('admin.search.empty') }}
          </p>
          <AccessUserRow
            v-for="user in result.users"
            :key="user.id"
            :user
            data-test="search-result"
          >
            <span
              v-if="isMember(user)"
              class="text-sm text-muted"
            >{{ $t('admin.search.already_member') }}</span>
            <UButton
              v-else
              variant="soft"
              :label="$t('admin.search.grant')"
              :aria-label="$t('admin.search.grant_aria', getAccountLabel(user))"
              :disabled="isBusy"
              @click="handleGrant(user)"
            />
          </AccessUserRow>
          <p
            v-if="result.hasMore"
            class="text-sm text-muted"
          >
            {{ $t('admin.search.has_more', { max: MAX_USER_SEARCH_RESULTS }) }}
          </p>
        </div>
      </section>
    </div>
  </UCard>

  <UModal
    v-model:open="isRevokeOpen"
    :title="$t('admin.revoke.title')"
    :description="$t('admin.revoke.description', { pack: pack.name })"
  >
    <template #body>
      <AccessUserRow
        v-if="userToRevoke"
        :user="userToRevoke"
      />
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton
          color="neutral"
          variant="ghost"
          :label="$t('admin.revoke.cancel')"
          @click="isRevokeOpen = false"
        />
        <UButton
          color="error"
          :label="$t('admin.revoke.confirm')"
          :disabled="isBusy"
          data-test="confirm-revoke"
          @click="handleRevokeConfirm"
        />
      </div>
    </template>
  </UModal>
</template>

<script lang="ts" setup>
import {
  isUserSearchLongEnough, MAX_USER_SEARCH_RESULTS, MIN_USER_SEARCH_LENGTH,
  type AccessPack, type AccessUser, type UserSearchResult,
} from '~~/shared/utils/packAccess'

const { pack, searchUsers, grantAccess, revokeAccess } = defineProps<{
  pack: AccessPack
  searchUsers: (query: string) => Promise<UserSearchResult | null>
  grantAccess: (packId: number, userId: number) => Promise<void>
  revokeAccess: (packId: number, userId: number) => Promise<void>
}>()

const { t } = useI18n()

const query = ref('')
const result = ref<UserSearchResult | null>(null)
const isBusy = ref(false)
const isRevokeOpen = ref(false)
const userToRevoke = ref<AccessUser | null>(null)

// Two accounts of one person often share their name.
const getAccountLabel = (user: AccessUser) => ({
  name: user.name,
  account: t('admin.user.account', { provider: t(`admin.user.providers.${user.provider}`), id: user.id }),
})

const isMember = (user: AccessUser) => pack.users.some(member => member.id === user.id)

const runAction = async (action: () => Promise<void>) => {
  isBusy.value = true
  await action()
  isBusy.value = false
}

const handleSearch = () => runAction(async () => {
  result.value = await searchUsers(query.value)
})

const handleGrant = (user: AccessUser) => runAction(() => grantAccess(pack.id, user.id))

const handleRevokeClick = (user: AccessUser) => {
  userToRevoke.value = user
  isRevokeOpen.value = true
}

const handleRevokeConfirm = () => runAction(async () => {
  if (userToRevoke.value) await revokeAccess(pack.id, userToRevoke.value.id)
  isRevokeOpen.value = false
})
</script>
