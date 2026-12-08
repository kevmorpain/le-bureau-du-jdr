<template>
  <DsModal
    v-model:open="open"
    :title="$t('sheet.add_spell.title')"
    :description="$t('sheet.add_spell.description')"
    width="xl"
  >
    <DsTextField
      v-model="query"
      :label="$t('sheet.add_spell.search')"
      :placeholder="$t('sheet.add_spell.search')"
      icon="search"
      width="full"
    />
    <div class="filters">
      <span class="ds-label">{{ $t('sheet.add_spell.filters.class') }}</span>
      <DsChips
        v-model="classNames"
        :options="classOptions"
        :label="$t('sheet.add_spell.filters.class')"
      />
      <span class="ds-label">{{ $t('sheet.add_spell.filters.school') }}</span>
      <DsChips
        v-model="schools"
        :options="schoolOptions"
        :label="$t('sheet.add_spell.filters.school')"
      />
      <span class="ds-label">{{ $t('sheet.add_spell.filters.level') }}</span>
      <DsChips
        v-model="levels"
        :options="levelOptions"
        :label="$t('sheet.add_spell.filters.level')"
      />
      <span class="ds-label">{{ $t('sheet.grimoire.columns.traits') }}</span>
      <DsCheckbox v-model="isRitualOnly">
        {{ $t('sheet.grimoire.flags.ritual') }}
      </DsCheckbox>
    </div>

    <div
      class="catalog"
      :class="{ 'catalog--preview': isPreviewShown }"
    >
      <ul
        class="catalog__list"
        :aria-busy="pending || isClassListLoading"
      >
        <li
          v-for="spell in filteredSpells"
          :key="spell.id"
          class="result"
          :class="{ 'result--focused': spell.id === focusedSpell?.id, 'result--owned': isOwned(spell.id) }"
        >
          <DsCheckbox
            :model-value="isOwned(spell.id) || addedIds.includes(spell.id)"
            :disabled="isOwned(spell.id) || busyIds.includes(spell.id)"
            class="result__box"
            @update:model-value="handleToggle(spell)"
          >
            <span class="sr-only">{{ $t(isOwned(spell.id) ? 'sheet.add_spell.owned' : 'sheet.add_spell.toggle', { name: spell.name }) }}</span>
          </DsCheckbox>
          <button
            type="button"
            class="result__body"
            @click="handleFocus(spell.id)"
          >
            <span class="result__name">
              <DsCostTag
                v-if="spellCostTagOf(spell.castingTime)"
                :cost="spellCostTagOf(spell.castingTime)!"
              />
              {{ spell.name }}
              <DsIcon
                v-if="spell.concentration"
                name="concentration"
                :size="11"
                :label="$t('sheet.grimoire.flags.concentration')"
              />
            </span>
            <span class="result__sub">{{ levelLabel(spell.level) }} · {{ schoolOf(spell) }} · {{ formatSpellRange(spell) }}<template v-if="spell.packId"> · {{ $t('private_content.badge') }}</template></span>
          </button>
          <span
            v-if="isOwned(spell.id)"
            class="result__owned"
          >{{ $t('sheet.add_spell.in_grimoire') }}</span>
        </li>
        <li
          v-if="!pending && !isClassListLoading && !filteredSpells.length"
          class="hint"
        >
          {{ $t('sheet.add_spell.no_result') }}
        </li>
      </ul>

      <div
        v-if="focusedSpell"
        class="preview"
      >
        <DsLinkButton
          :label="$t('sheet.add_spell.back')"
          class="preview__back"
          @click="isPreviewShown = false"
        />
        <p class="ds-label">
          {{ levelLabel(focusedSpell.level) }} · {{ schoolOf(focusedSpell) }}
        </p>
        <p class="preview__name">
          {{ focusedSpell.name }}
        </p>
        <dl class="preview__facts">
          <div>
            <dt class="ds-label">
              {{ $t('sheet.play.tiles.casting_time') }}
            </dt>
            <dd>{{ focusedSpell.castingTime }}</dd>
          </div>
          <div>
            <dt class="ds-label">
              {{ $t('sheet.play.tiles.range') }}
            </dt>
            <dd>{{ formatSpellRange(focusedSpell) }}</dd>
          </div>
          <div>
            <dt class="ds-label">
              {{ $t('sheet.play.tiles.duration') }}
            </dt>
            <dd>{{ focusedSpell.duration }}</dd>
          </div>
          <div v-if="focusedSpell.concentration || focusedSpell.ritual">
            <dt class="ds-label">
              {{ $t('sheet.grimoire.columns.traits') }}
            </dt>
            <dd>{{ [focusedSpell.concentration ? $t('sheet.grimoire.flags.concentration') : '', focusedSpell.ritual ? $t('sheet.grimoire.flags.ritual') : ''].filter(Boolean).join(', ') }}</dd>
          </div>
        </dl>
        <LightMarkdown
          v-if="focusedSpell.description"
          :source="focusedSpell.description"
          class="preview__description"
        />
        <p class="hint preview__status">
          {{ $t(`sheet.add_spell.status.${isOwned(focusedSpell.id) ? 'owned' : addedIds.includes(focusedSpell.id) ? 'added' : 'absent'}`) }}
        </p>
      </div>
    </div>

    <p
      v-if="error"
      class="error"
      role="alert"
    >
      {{ $t(`sheet.add_spell.errors.${error}`) }}
    </p>

    <template #footer="{ close }">
      <span
        v-if="addedIds.length"
        class="hint footer__count"
      >{{ $t('sheet.add_spell.added_count', addedIds.length) }}</span>
      <DsButton
        :label="$t('sheet.add_spell.done')"
        @click="close"
      />
    </template>
  </DsModal>
</template>

<script lang="ts" setup>
import type { CharacterSpellWithSpell } from '~/composables/character/useCharacterSpells'
import { spellCostTagOf } from '~~/shared/rules/actionCost'
import { getActiveSubclass } from '~~/shared/rules/classSpellcasting'
import { isGrantSource } from '~~/shared/rules/spellGrants'
import { ConnectionRequiredError } from '~/composables/useOfflineMutation'
import type { DbClass } from '~/composables/useBuilderEntities'
import type { CatalogSpell } from '~/composables/useSpellCatalogSearch'

const { characterSheet } = defineProps<{ characterSheet: CharacterSheet }>()
const open = defineModel<boolean>('open', { default: false })

const { t } = useI18n()
const sheetRef = toRef(() => characterSheet)
const { characterSpells, activeCasterClass, addSpell, removeSpell } = useCharacterSheet(sheetRef)

const { hasPrivateContent, loadAccess } = useContentAccess()
const catalogQuery = useCatalogQuery(() => characterSheet.ruleset)
// The public classes are only known by their name here: their ids are needed with the private catalog.
const { data: catalogClasses } = useAsyncData<DbClass[]>(
  () => `sheet-classes-${hasPrivateContent.value}-${JSON.stringify(catalogQuery.value)}`,
  () => hasPrivateContent.value
    ? $fetch<DbClass[]>('/api/private-catalog/classes', { query: catalogQuery.value })
    : Promise.resolve([]),
  { server: false, default: () => [] },
)

const UNLISTED = 'unlisted'
const CASTER_CLASSES = ['Barde', 'Clerc', 'Druide', 'Ensorceleur', 'Magicien', 'Occultiste', 'Paladin', 'Rôdeur']
const SCHOOLS = ['Abjuration', 'Conjuration', 'Divination', 'Enchantment', 'Evocation', 'Illusion', 'Necromancy', 'Transmutation']

// A private class may share its name with a public one: its option is its id.
const getListValue = (cls: { id: number, name: string, packId?: number | null }) => cls.packId == null ? cls.name : getPrivateCardId(cls.id)
const privateCasters = computed(() => (catalogClasses.value ?? []).filter(cls => cls.packId != null && cls.spellcastingType !== 'none'))
const classOptions = computed(() => [
  ...CASTER_CLASSES.map(value => ({ value, label: value })),
  ...privateCasters.value.map(cls => ({ value: getListValue(cls), label: `${cls.name} · ${t('private_content.badge')}` })),
  ...(hasPrivateContent.value ? [{ value: UNLISTED, label: t('sheet.add_spell.unlisted') }] : []),
])

// The list of a class of the character includes the spells that its subclass and its background add to it.
const getListQuery = (list: string) => {
  if (list === UNLISTED) return { unlisted: '1' }
  const owner = (characterSheet.classes ?? []).find(({ class: cls }) => cls && getListValue(cls) === list)
  const subclass = owner?.class && getActiveSubclass(owner.class, owner.subclass, owner.level)
  return getClassSpellQuery(hasPrivateContent.value, {
    classId: getPrivateCardDbId(list) ?? catalogClasses.value?.find(cls => cls.packId == null && cls.name === list)?.id,
    listClassName: list,
    subclassId: subclass?.id,
    backgroundId: owner ? characterSheet.backgroundId : null,
  })
}
const { query, levels, schools, classNames, isRitualOnly, filteredSpells, pending, isClassListLoading, reset }
  = useSpellCatalogSearch(() => characterSheet.ruleset, { url: useCatalogUrl('spells'), getListQuery })
// Without the access, the options that came with it are gone: they would keep filtering unseen.
watch(hasPrivateContent, () => {
  classNames.value = classNames.value.filter(list => CASTER_CLASSES.includes(list))
})
const schoolOptions = computed(() => SCHOOLS.map(value => ({ value, label: t(`schools.${value}`) })))
const levelOptions = computed(() => Array.from({ length: 10 }, (_, value) => ({ value, label: value === 0 ? t('sheet.add_spell.cantrips') : t('sheet.grimoire.level_short', { level: value }) })))

const levelLabel = (spellLevel: number) => (spellLevel === 0 ? t('sheet.add_spell.cantrip') : t('sheet.grimoire.level', { level: spellLevel }))
const schoolOf = (spell: CatalogSpell) => (spell.school?.name ? t(`schools.${spell.school.name}`) : '')

// Added during this visit: they can be taken back here. A spell owned before stays locked.
const addedIds = ref<number[]>([])
const busyIds = ref<number[]>([])
const error = ref<'failed' | 'offline' | null>(null)
const ownedBefore = ref(new Set<number>())
// The class can still learn a spell that something else gives.
const canLearn = ({ grants, classId, source }: CharacterSpellWithSpell) =>
  !!activeCasterClass.value && !!grants?.length && (classId === null || isGrantSource(source))
const isOwned = (spellId: number) => ownedBefore.value.has(spellId)

const focusedId = ref<number | null>(null)
const focusedSpell = computed(() => filteredSpells.value.find(spell => spell.id === focusedId.value) ?? filteredSpells.value[0] ?? null)
// Phone only: the list and the preview take turns, so the preview shows once a spell is tapped.
const isPreviewShown = ref(false)

const handleFocus = (spellId: number) => {
  focusedId.value = spellId
  isPreviewShown.value = true
}

const handleToggle = async (spell: CatalogSpell) => {
  if (isOwned(spell.id) || busyIds.value.includes(spell.id)) return
  focusedId.value = spell.id
  busyIds.value = [...busyIds.value, spell.id]
  error.value = null
  try {
    if (addedIds.value.includes(spell.id)) {
      await removeSpell(spell.id)
      addedIds.value = addedIds.value.filter(id => id !== spell.id)
    } else {
      await addSpell(spell.id, activeCasterClass.value?.classId ?? null, { isPrivate: spell.packId != null })
      addedIds.value = [...addedIds.value, spell.id]
    }
  } catch (cause) {
    error.value = cause instanceof ConnectionRequiredError ? 'offline' : 'failed'
  } finally {
    busyIds.value = busyIds.value.filter(id => id !== spell.id)
  }
}

const getDefaultLists = (): string[] => {
  const owner = (characterSheet.classes ?? []).find(cc => cc.classId === activeCasterClass.value?.classId)
  const list = owner?.class && getListValue(owner.class)
  return list && classOptions.value.some(option => option.value === list) ? [list] : []
}

watch(open, (isOpen) => {
  if (!isOpen) return
  ownedBefore.value = new Set((characterSpells.value ?? []).filter(cs => !canLearn(cs)).map(cs => cs.spellId))
  addedIds.value = []
  error.value = null
  focusedId.value = null
  isPreviewShown.value = false
  reset(getDefaultLists())
  isDefaultPending.value = !classNames.value.length
  void loadAccess()
})

// The option of a private class only comes with its catalog: it is then selected, unless another one already is.
const isDefaultPending = ref(false)
watch(classOptions, () => {
  if (!open.value || !isDefaultPending.value || classNames.value.length) return
  classNames.value = getDefaultLists()
  isDefaultPending.value = !classNames.value.length
})
</script>

<style scoped>
.hint {
  font-size: 12px;
  color: var(--color-ds-mute);
}

.error {
  font-size: 12.5px;
  color: var(--color-ds-bad);
}

.filters {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 6px 12px;
}

.catalog {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
  gap: 12px;
  min-height: 240px;
}

.catalog__list {
  display: flex;
  flex-direction: column;
  max-height: 320px;
  overflow-y: auto;
}

.result {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 6px;
  border-bottom: 1px solid var(--color-ds-line);
}

.result--focused { background: var(--color-ds-panel-raised); }
.result--owned .result__name { color: var(--color-ds-mute); }

.result__box { flex-shrink: 0; }

.result__body {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  text-align: left;
  color: inherit;
}

.result__name {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 700;
}

.result__sub {
  font-size: 11px;
  color: var(--color-ds-mute);
}

.result__owned {
  flex-shrink: 0;
  font-size: 10.5px;
  color: var(--color-ds-gold);
}

.preview {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  background: var(--color-ds-panel-raised);
}

.preview__name {
  font-family: var(--font-bodoni);
  font-size: 20px;
  font-weight: 700;
}

.preview__facts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px 10px;
  font-size: 12.5px;
}

.preview__description {
  max-height: 140px;
  overflow-y: auto;
  font-size: 12px;
  line-height: 1.5;
  color: var(--color-ds-mute);
}

.preview__status { margin-top: auto; }

.footer__count { margin-right: auto; }

.preview__back { display: none; }

@media (max-width: 767px) {
  .filters { grid-template-columns: minmax(0, 1fr); }

  .filters :deep(.chips) {
    flex-wrap: nowrap;
    overflow-x: auto;
  }

  .filters :deep(.chip) { flex-shrink: 0; }

  .catalog {
    grid-template-columns: minmax(0, 1fr);
    min-height: 0;
  }

  .catalog__list { max-height: none; }

  .catalog .preview,
  .catalog--preview .catalog__list { display: none; }

  .catalog--preview .preview { display: flex; }

  .preview__back {
    display: inline-flex;
    align-self: flex-start;
  }

  .preview__description { max-height: none; }
}
</style>
