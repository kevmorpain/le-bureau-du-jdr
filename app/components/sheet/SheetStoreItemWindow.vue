<template>
  <DsModal
    v-model:open="open"
    :title="store?.name ?? ''"
    :description="$t('sheet.store_item.description')"
  >
    <template v-if="store">
      <LightMarkdown
        v-if="store.description"
        :source="store.description"
        class="text"
      />

      <div
        v-if="store.entry"
        class="warning"
        role="note"
      >
        <p>{{ $t('sheet.store_item.replaces', { name: store.entry.item?.name ?? '' }) }}</p>
        <template v-if="store.held > 0">
          <p>{{ $t('sheet.store_item.loses', store.held) }}</p>
          <p v-if="!store.canTransfer">
            {{ $t('sheet.store_item.equip_first', store.held) }}
          </p>
          <DsButton
            v-else-if="takeable > 0"
            variant="secondary"
            :label="$t('sheet.store_item.take_back', takeable)"
            :disabled="isSaving"
            @click="handleTakeBack"
          />
          <p v-else>
            {{ $t('sheet.store_item.pool_full', store.held) }}
          </p>
        </template>
      </div>

      <p
        v-if="hasLoadError"
        class="text"
        role="alert"
      >
        {{ $t('sheet.store_item.load_error') }}
      </p>
      <DsCard
        v-for="item in items"
        :key="item.id"
        as="article"
      >
        <div class="item">
          <b>{{ item.name }}</b>
          <DsButton
            :variant="store.held > 0 ? 'danger' : 'primary'"
            :label="$t('sheet.store_item.create')"
            :aria-label="$t('sheet.store_item.create_named', { name: item.name })"
            :disabled="isSaving"
            @click="handleCreate(item.id)"
          />
        </div>
        <LightMarkdown
          v-if="item.description"
          :source="item.description"
          class="text"
        />
      </DsCard>
    </template>
  </DsModal>
</template>

<script lang="ts" setup>
import { useClassResources } from '~/composables/character/useClassResources'
import { usePointStores } from '~/composables/character/usePointStores'
import { sheetServerChangeKey } from '~/composables/character/useSheetServerChange'
import { transferPoints } from '~~/shared/rules/spellPoints'

interface StoreItem { id: number, name: string, description: string | null }

const { characterSheet, featureId } = defineProps<{ characterSheet: CharacterSheet, featureId: number | null }>()
const open = defineModel<boolean>('open', { default: false })

const { t } = useI18n()
const toast = useToast()
const changeOnServer = inject(sheetServerChangeKey)!
const characterSheetRef = toRef(() => characterSheet)
const sheet = useCharacterSheet(characterSheetRef)
const { resourceGroups } = sheet
const { getStore } = usePointStores(sheet)
const { transferToStore } = useClassResources(characterSheetRef)

const store = computed(() => getStore(featureId))
const group = computed(() => resourceGroups.value.find(({ key }) => key === store.value?.resource))
const url = computed(() => `/api/character_sheets/${characterSheet.id}/point-stores/${featureId}`)

const items = ref<StoreItem[]>([])
const hasLoadError = ref(false)

watch([open, url], async ([isOpen, requested]) => {
  items.value = []
  hasLoadError.value = false
  if (!isOpen) return
  try {
    const loaded = await $fetch<StoreItem[]>(requested)
    if (open.value && url.value === requested) items.value = loaded
  } catch {
    if (url.value === requested) hasLoadError.value = true
  }
}, { immediate: true })

const takeable = computed(() => {
  if (!store.value || !group.value) return 0
  const { held, max } = store.value
  return held - transferPoints({ spent: group.value.spent, poolMax: group.value.max ?? 0, held, storeMax: max }, -held).held
})

// Nothing else starts before the end: a late transfer would fill the new object.
const isSaving = ref(false)
const runAlone = async (action: () => Promise<void>) => {
  if (isSaving.value) return
  isSaving.value = true
  try {
    await action()
  } finally {
    isSaving.value = false
  }
}

const handleTakeBack = () => runAlone(async () => {
  if (store.value && group.value) await transferToStore(group.value, store.value, -takeable.value)
})

const handleCreate = (itemId: number) => runAlone(async () => {
  try {
    const isDone = await changeOnServer(() => $fetch(url.value, { method: 'POST', body: { itemId } }))
    if (isDone) open.value = false
    else toast.add({ title: t('sheet.store_item.offline'), color: 'warning' })
  } catch {
    toast.add({ title: t('sheet.store_item.error'), color: 'error' })
  }
})
</script>

<style scoped>
.item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.text {
  font-size: 13px;
  color: var(--color-ds-mute);
}

.warning {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  padding: 8px 12px;
  font-size: 13px;
  background: var(--color-ds-panel-raised);
  box-shadow: inset 3px 0 0 var(--color-ds-bad);
}
</style>
