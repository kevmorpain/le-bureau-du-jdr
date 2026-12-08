<template>
  <div>
    <div class="flex items-center gap-3 mb-6">
      <span class="text-4xl">✨</span>
      <div>
        <h2 class="text-xl font-bold text-(--ui-text)">
          Sorts
        </h2>
        <p class="text-sm text-muted mt-0.5">
          Choisissez les sorts que vous maîtrisez. Cliquez sur ▾ pour voir la description complète.
        </p>
      </div>
    </div>

    <SpellRulesMissing v-if="areSpellRulesMissing" />

    <div
      v-else-if="!spellcastingInfo"
      class="rounded-xl border border-(--ui-border) bg-(--ui-bg-elevated) p-8 text-center text-sm text-muted"
    >
      Votre classe ({{ classData?.name ?? '—' }}) n'utilise pas de magie. Passez à l'étape suivante.
    </div>

    <template v-else>
      <div class="flex flex-wrap gap-2 mb-4">
        <div
          v-for="stat in spellCastStats"
          :key="stat.label"
          class="px-3 py-1.5 rounded-lg border border-(--ui-border) bg-(--ui-bg-elevated) text-center"
        >
          <div class="font-mono font-bold text-sm text-amber-400">
            {{ stat.value }}
          </div>
          <div
            class="text-xs text-muted/60 uppercase tracking-wider mt-0.5"
            style="font-size:12px"
          >
            {{ stat.label }}
          </div>
        </div>
      </div>

      <div
        v-if="slotsWithCount.length"
        class="rounded-xl border border-(--ui-border) bg-(--ui-bg-elevated) p-3 mb-5"
      >
        <p class="text-xs font-bold uppercase tracking-widest text-muted mb-2">
          Emplacements de sorts
        </p>
        <div class="space-y-1.5">
          <div
            v-for="row in slotsWithCount"
            :key="row.level"
            class="flex items-center gap-2"
          >
            <span class="text-xs text-muted w-4 text-right font-mono">{{ row.level }}</span>
            <div class="flex gap-1">
              <span
                v-for="i in row.count"
                :key="i"
                class="size-3.5 rounded-full border-2 border-amber-500/60"
              />
            </div>
            <span class="text-xs text-muted ml-1">
              {{ row.count }} {{ $t('emplacement', row.count) }}
            </span>
          </div>
        </div>
      </div>

      <div
        v-for="lvl in arcaneMysteriumSpellLevels"
        :key="`arcanum-${lvl}`"
        class="mb-6"
      >
        <div class="flex items-center justify-between mb-2">
          <p class="text-xs font-bold uppercase tracking-widest text-muted">
            ✨ Arcanum mystique (niv.&nbsp;{{ lvl }})
          </p>
          <span
            class="text-xs font-semibold"
            :class="state.arcaneMysteriumSpellIds[lvl] != null ? 'text-green-400' : 'text-amber-400'"
          >{{ state.arcaneMysteriumSpellIds[lvl] != null ? '1/1' : '0/1' }}</span>
        </div>
        <p class="text-xs text-muted mb-3">
          Choisissez un sort de niveau {{ lvl }} dans la liste de sorts d'occultiste.
          Vous pourrez le lancer une fois par repos long sans dépenser d'emplacement.
        </p>
        <div
          v-if="pending"
          class="text-sm text-muted py-4 text-center"
        >
          Chargement…
        </div>
        <div
          v-else-if="!arcanumCandidates(lvl).length"
          class="px-4 py-3 rounded-xl border border-rose-500/30 bg-rose-500/8 text-xs text-rose-400"
        >
          Aucun sort de niveau {{ lvl }} dans la liste d'occultiste — relancez les seeds.
        </div>
        <div
          v-else
          class="grid grid-cols-1 sm:grid-cols-2 gap-1.5"
        >
          <SpellCardBuilder
            v-for="spell in arcanumCandidates(lvl)"
            :key="spell.id"
            :spell="spell"
            :selected="state.arcaneMysteriumSpellIds[lvl] === spell.id"
            :character-level="state.level"
            :spellcasting-mod="spellcastingMod"
            @click="toggleArcanumSpell(lvl, spell.id)"
          />
        </div>
      </div>

      <div
        v-if="showBookOfAncientSecrets"
        class="mb-6"
      >
        <div class="flex items-center justify-between mb-2">
          <p class="text-xs font-bold uppercase tracking-widest text-muted">
            📜 Livre des secrets anciens — sorts rituels
          </p>
          <span
            class="text-xs font-semibold"
            :class="state.bookOfAncientSecretsSpellIds.length >= 2 ? 'text-green-400' : 'text-amber-400'"
          >{{ state.bookOfAncientSecretsSpellIds.length }}/2</span>
        </div>
        <p class="text-xs text-muted mb-3">
          Choisissez 2 sorts <strong>rituels</strong> de niveau 1 dans la liste de n'importe quelle classe.
          Ils seront inscrits dans votre Livre des Ombres et lançables uniquement en tant que rituel.
        </p>
        <div
          v-if="ritualsPending"
          class="text-sm text-muted py-4 text-center"
        >
          Chargement…
        </div>
        <div
          v-else-if="!ritualSpellsLvl1.length"
          class="px-4 py-3 rounded-xl border border-rose-500/30 bg-rose-500/8 text-xs text-rose-400"
        >
          Aucun sort rituel de niveau 1 dans la base — relancez les seeds.
        </div>
        <div
          v-else
          class="grid grid-cols-1 sm:grid-cols-2 gap-1.5"
        >
          <SpellCardBuilder
            v-for="spell in ritualSpellsLvl1"
            :key="spell.id"
            :spell="spell"
            :selected="state.bookOfAncientSecretsSpellIds.includes(spell.id)"
            :character-level="state.level"
            :spellcasting-mod="spellcastingMod"
            @click="toggleRitualSpell(spell.id)"
          />
        </div>
      </div>

      <div
        v-if="pactBoon === 'chain'"
        class="mb-6"
      >
        <div class="flex items-center justify-between mb-2">
          <p class="text-xs font-bold uppercase tracking-widest text-muted">
            Sorts du Pacte de la Chaîne
          </p>
          <UBadge
            color="violet"
            variant="subtle"
            size="md"
          >
            Auto-ajouté
          </UBadge>
        </div>
        <div v-if="familiarSpell">
          <SpellCardBuilder
            :spell="familiarSpell"
            :selected="true"
            :character-level="state.level"
            :spellcasting-mod="spellcastingMod"
            @click="() => {}"
          />
        </div>
        <div
          v-else
          class="px-4 py-3 rounded-xl border border-(--ui-border) bg-(--ui-bg-elevated) text-xs text-muted italic"
        >
          Sort "Appel de familier" introuvable — relancez les seeds.
        </div>
      </div>

      <div
        v-if="pactBoon === 'tome'"
        class="mb-6"
      >
        <div class="flex items-center justify-between mb-2">
          <p class="text-xs font-bold uppercase tracking-widest text-muted">
            Sorts du Pacte du Tome
          </p>
          <span
            class="text-xs font-semibold"
            :class="state.selectedPactBoonCantripIds.length >= 3 ? 'text-green-400' : 'text-amber-400'"
          >{{ state.selectedPactBoonCantripIds.length }}/3</span>
        </div>
        <p class="text-xs text-muted mb-3">
          Choisissez 3 sorts mineurs de n'importe quelle classe.
        </p>
        <div
          v-if="pactCantripsPending"
          class="text-sm text-muted py-4 text-center"
        >
          Chargement…
        </div>
        <div
          v-else
          class="grid grid-cols-1 sm:grid-cols-2 gap-1.5"
        >
          <UTooltip
            v-for="spell in filteredPactCantrips"
            :key="spell.id"
            :text="isRegularCantrip(spell.id) && !state.selectedPactBoonCantripIds.includes(spell.id) ? 'Déjà dans vos sorts mineurs classiques' : ''"
          >
            <div :class="isRegularCantrip(spell.id) && !state.selectedPactBoonCantripIds.includes(spell.id) ? 'opacity-50' : ''">
              <SpellCardBuilder
                :spell="spell"
                :selected="state.selectedPactBoonCantripIds.includes(spell.id)"
                :character-level="state.level"
                :spellcasting-mod="spellcastingMod"
                @click="togglePactBoonCantrip(spell.id)"
              />
            </div>
          </UTooltip>
        </div>
        <p
          v-if="!pactCantripsPending && filteredPactCantrips.length === 0"
          class="text-sm text-muted italic py-3"
        >
          Aucun sort mineur correspondant.
        </p>
      </div>

      <div class="flex gap-2 mb-4">
        <button
          v-if="cantripsNeeded > 0"
          type="button"
          class="px-4 py-1.5 rounded-md border text-xs font-semibold transition-all cursor-pointer"
          :class="activeTab === 'cantrips'
            ? 'border-amber-500 bg-amber-500/10 text-amber-400'
            : 'border-(--ui-border) bg-transparent text-muted hover:border-amber-500/40'"
          @click="activeTab = 'cantrips'"
        >
          Sorts mineurs
          <span
            class="ml-1"
            :class="state.selectedCantrips.length >= cantripsNeeded ? 'text-green-400' : ''"
          >
            {{ state.selectedCantrips.length }}/{{ cantripsNeeded }}
          </span>
        </button>

        <button
          v-if="hasSpellsTab"
          type="button"
          class="px-4 py-1.5 rounded-md border text-xs font-semibold transition-all cursor-pointer"
          :class="activeTab === 'spells'
            ? 'border-amber-500 bg-amber-500/10 text-amber-400'
            : 'border-(--ui-border) bg-transparent text-muted hover:border-amber-500/40'"
          @click="activeTab = 'spells'"
        >
          {{ spellsTabLabel }}
          <span
            class="ml-1"
            :class="state.selectedSpells.length >= spellsNeeded ? 'text-green-400' : ''"
          >
            {{ state.selectedSpells.length }}/{{ spellsNeeded }}
          </span>
        </button>
      </div>

      <div
        v-if="activeTab === 'spells' && (isPrepared || isGrimoire)"
        class="mb-4 px-3 py-2 rounded-lg border text-xs text-muted"
        style="background: rgba(96,165,250,0.08); border-color: rgba(96,165,250,0.2)"
      >
        <template v-if="isGrimoire">
          Votre grimoire contient <strong class="text-(--ui-text)">{{ spellsNeeded }}</strong> {{ $t('sort', spellsNeeded) }} au niveau {{ state.level }}.
          Vous en préparez chaque jour <strong class="text-(--ui-text)">{{ preparedLimit }}</strong>
          (mod {{ ABILITY_SHORT[spellcastingInfo.ability] }} + niveau).
        </template>
        <template v-else>
          En tant que {{ classData!.name }}, vous préparez vos sorts chaque matin. Vous pouvez préparer
          <strong class="text-(--ui-text)">{{ spellsNeeded }}</strong> {{ $t('sort', spellsNeeded) }}
          <template v-if="preparedLevelDivisor !== null">
            (mod {{ ABILITY_SHORT[spellcastingInfo.ability] }} + niveau{{ preparedLevelDivisor > 1 ? `/${preparedLevelDivisor}` : '' }})
          </template>.
          Vous avez accès à toute la liste jusqu'au niveau {{ maxSpellLevel }}.
        </template>
      </div>

      <div
        v-if="activeTab === 'spells' && isGrimoire && state.selectedSpells.length"
        class="mb-4 rounded-xl border border-(--ui-border) bg-(--ui-bg-elevated) p-3"
      >
        <div class="flex items-center justify-between mb-2">
          <p class="text-xs font-bold uppercase tracking-widest text-muted">
            Sorts préparés
          </p>
          <span
            class="text-xs font-semibold"
            :class="state.preparedSpells.length >= (preparedLimit ?? 0) ? 'text-green-400' : 'text-amber-400'"
          >{{ state.preparedSpells.length }}/{{ preparedLimit }}</span>
        </div>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="id in state.selectedSpells"
            :key="id"
            type="button"
            class="px-2.5 py-1 rounded-md border text-xs transition-colors cursor-pointer"
            :class="state.preparedSpells.includes(id)
              ? 'border-amber-500 bg-amber-500/10 text-amber-400'
              : 'border-(--ui-border) text-muted hover:border-amber-500/40'"
            @click="togglePreparedSpell(id)"
          >
            {{ spellNamesById[id] ?? id }}
          </button>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2 mb-4">
        <input
          v-model="filterText"
          type="text"
          placeholder="Rechercher…"
          class="w-52 px-3 py-1.5 rounded-lg border border-(--ui-border) bg-(--ui-bg-elevated) text-xs text-(--ui-text) placeholder-muted focus:border-amber-500/60 focus:outline-none"
        >
        <USelect
          v-model="filterSchool"
          :items="schoolOptions"
          size="sm"
          class="w-40"
        />
        <button
          type="button"
          class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer"
          :class="filterConc
            ? 'border-amber-500 bg-amber-500/10 text-amber-400'
            : 'border-(--ui-border) text-muted hover:border-amber-500/40'"
          @click="filterConc = !filterConc"
        >
          <ConcentrationIcon class="size-3.5" />
          Concentration
        </button>
        <button
          type="button"
          class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer"
          :class="filterRitual
            ? 'border-emerald-500 bg-emerald-500/10 text-emerald-400'
            : 'border-(--ui-border) text-muted hover:border-amber-500/40'"
          @click="filterRitual = !filterRitual"
        >
          <MagicSquareIcon class="size-3.5" />
          Rituel
        </button>
      </div>

      <div
        v-if="pending"
        class="text-sm text-muted py-8 text-center"
      >
        Chargement des sorts…
      </div>

      <template v-if="activeTab === 'cantrips' && !pending">
        <div class="text-xs text-muted mb-3">
          Sélectionnez {{ cantripsNeeded }} {{ $t('sort', cantripsNeeded) }} mineur{{ cantripsNeeded > 1 ? 's' : '' }}
          <span
            class="ml-1.5 font-semibold"
            :class="state.selectedCantrips.length >= cantripsNeeded ? 'text-green-400' : 'text-amber-400'"
          >{{ state.selectedCantrips.length }}/{{ cantripsNeeded }}</span>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          <UTooltip
            v-for="spell in filteredCantrips"
            :key="spell.id"
            :text="state.selectedPactBoonCantripIds.includes(spell.id) && !state.selectedCantrips.includes(spell.id) ? 'Déjà dans vos sorts du Pacte du Tome' : ''"
          >
            <div :class="state.selectedPactBoonCantripIds.includes(spell.id) && !state.selectedCantrips.includes(spell.id) ? 'opacity-50' : ''">
              <SpellCardBuilder
                :spell="spell"
                :selected="state.selectedCantrips.includes(spell.id)"
                :character-level="state.level"
                :spellcasting-mod="spellcastingMod"
                @click="toggleCantrip(spell.id)"
              />
            </div>
          </UTooltip>
        </div>
        <div
          v-if="!filteredCantrips.length"
          class="text-sm text-muted italic py-4"
        >
          Aucun sort mineur correspondant.
        </div>
      </template>

      <template v-if="activeTab === 'spells' && !pending">
        <p
          v-if="schoolRestriction"
          class="text-xs text-muted mb-3"
        >
          Les sorts viennent de la liste du Magicien, des écoles
          {{ schoolRestriction.schools.map(school => $t(`schools.${school}`, school)).join(' et ') }}.
          <template v-if="schoolRestriction.freePicks > 0">
            {{ schoolRestriction.freePicks }} {{ $t('sort', schoolRestriction.freePicks) }} peu{{ schoolRestriction.freePicks > 1 ? 'vent' : 't' }} venir d'une autre école ({{ outsideSchoolPicks }}/{{ schoolRestriction.freePicks }}).
          </template>
        </p>
        <p
          v-if="freeListPicks > 0"
          class="text-xs text-muted mb-3"
        >
          Secrets magiques : jusqu'à {{ freeListPicks }} de ces sorts peuvent venir de la liste de n'importe quelle classe.
        </p>
        <div class="text-xs text-muted mb-3">
          Sélectionnez {{ spellsNeeded }} {{ $t('sort', spellsNeeded) }}
          <span
            class="ml-1.5 font-semibold"
            :class="state.selectedSpells.length >= spellsNeeded ? 'text-green-400' : 'text-amber-400'"
          >{{ state.selectedSpells.length }}/{{ spellsNeeded }}</span>
        </div>
        <template
          v-for="(list, lvl) in filteredSpellsByLevel"
          :key="lvl"
        >
          <div class="mb-4">
            <div class="text-xs font-bold uppercase tracking-wider text-muted mb-2 flex items-center gap-2">
              <span>Niveau {{ lvl }}</span>
              <div class="flex gap-0.5 ml-1">
                <span
                  v-for="i in (spellSlots?.[Number(lvl) - 1] ?? 0)"
                  :key="i"
                  class="size-2.5 rounded-full border border-amber-500/50"
                />
              </div>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              <div
                v-for="spell in list"
                :key="spell.id"
                :class="isBlocked(spell) ? 'opacity-50 pointer-events-none' : ''"
              >
                <SpellCardBuilder
                  :spell="spell"
                  :selected="state.selectedSpells.includes(spell.id)"
                  :character-level="state.level"
                  :spellcasting-mod="spellcastingMod"
                  @click="toggleSpell(spell.id)"
                />
              </div>
            </div>
          </div>
        </template>
        <div
          v-if="offListRituals.length"
          class="mb-4"
        >
          <p class="text-xs font-bold uppercase tracking-wider text-muted mb-1">
            {{ $t('builder.spells.off_list_rituals') }}
          </p>
          <p class="text-xs text-muted mb-2">
            {{ $t('builder.spells.off_list_rituals_hint') }}
          </p>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            <SpellCardBuilder
              v-for="spell in offListRituals"
              :key="spell.id"
              :spell="spell"
              :selected="state.selectedSpells.includes(spell.id)"
              :character-level="state.level"
              :spellcasting-mod="spellcastingMod"
              @click="toggleSpell(spell.id)"
            />
          </div>
        </div>
        <div
          v-if="!Object.keys(filteredSpellsByLevel).length && !offListRituals.length"
          class="text-sm text-muted italic py-4"
        >
          Aucun sort correspondant.
        </div>
      </template>
    </template>
  </div>
</template>

<script lang="ts" setup>
const {
  state,
  classData,
  spellcastingInfo,
  spellRules,
  areSpellRulesMissing,
  finalAbilities,
  profBonus,
  spellSlots,
  maxSpellLevel,
  cantripsNeeded,
  spellsNeeded,
  preparedLimit,
  freeListPicks,
  classSpellQuery,
  hasPrivateContent,
  classDbId,
  details,
  schoolRestriction,
  pactBoon,
  ABILITY_SHORT,
  abilityMod,
  arcaneMysteriumSpellLevels,
  picksBookOfAncientSecrets,
  ruleset,
} = useCharacterBuilder()

const activeTab = ref<'cantrips' | 'spells'>('cantrips')
const filterText = ref('')
const filterSchool = ref<string | null>(null)
const filterConc = ref(false)
const filterRitual = ref(false)

const catalogQuery = useCatalogQuery(ruleset)

const spellsUrl = useCatalogUrl('spells')
const { data: allSpells, pending } = useFetch<Spell[]>(spellsUrl, {
  query: computed(() => ({ ...classSpellQuery.value, ...catalogQuery.value })),
  immediate: true,
})

const spellNamesById = useState<Record<number, string>>('builder-spell-names', () => ({}))

function mergeSpellNames(spells: Spell[] | null | undefined) {
  if (!spells?.length) return
  const map = { ...spellNamesById.value }
  for (const s of spells) map[s.id] = s.name
  spellNamesById.value = map
}

watch(allSpells, mergeSpellNames, { immediate: true })

const { data: allCantripsData, pending: pactCantripsPending } = useFetch<Spell[]>(spellsUrl, {
  ...useSharedRequest(),
  query: catalogQuery,
  immediate: true,
})
const pactCantrips = computed(() =>
  (allCantripsData.value ?? []).filter(s => s.level === 0),
)
const filteredPactCantrips = computed(() =>
  filterText.value
    ? pactCantrips.value.filter(s => s.name.toLowerCase().includes(filterText.value.toLowerCase()))
    : pactCantrips.value,
)
watch(allCantripsData, mergeSpellNames, { immediate: true })

function isRegularCantrip(id: number): boolean {
  return state.value.selectedCantrips.includes(id)
}

const { data: magicianSpells } = useFetch<Spell[]>('/api/spells', {
  query: computed(() => ({ className: 'Magicien', ...catalogQuery.value })),
  immediate: true,
})
const familiarSpell = computed(() =>
  (magicianSpells.value ?? []).find(s => s.name === 'Appel de familier') ?? null,
)
watch(magicianSpells, mergeSpellNames, { immediate: true })

const cantrips = computed(() => (allSpells.value ?? []).filter(s => s.level === 0))

const spellsByLevel = computed(() => {
  const max = maxSpellLevel.value
  const result: Record<number, Spell[]> = {}
  for (const spell of (freeListPicks.value > 0 ? allCantripsData.value : allSpells.value) ?? []) {
    if (spell.level >= 1 && spell.level <= max) {
      if (!result[spell.level]) result[spell.level] = []
      result[spell.level].push(spell)
    }
  }
  return result
})

function applyFilters(list: Spell[]) {
  return list.filter((s) => {
    if (filterText.value && !s.name.toLowerCase().includes(filterText.value.toLowerCase())) return false
    if (filterSchool.value != null && s.school?.name !== filterSchool.value) return false
    if (filterConc.value && !s.concentration) return false
    if (filterRitual.value && !s.ritual) return false
    return true
  })
}

const filteredCantrips = computed(() => applyFilters(cantrips.value))

// A class may prepare the rituals of every class list. A spell in no list is only added by hand, on the sheet.
const canPrepareAnyRitual = computed(() => hasPrivateContent.value && spellRules.value?.ritualCasting === 'any')
const { data: unlistedSpells } = useAsyncData<Spell[] | null>(
  () => `builder-unlisted-spells-${canPrepareAnyRitual.value}-${JSON.stringify(catalogQuery.value)}`,
  () => canPrepareAnyRitual.value
    ? $fetch<Spell[]>('/api/private-catalog/spells', { query: { ...catalogQuery.value, unlisted: '1' } })
    : Promise.resolve(null),
)
const offListRituals = computed<Spell[]>(() => {
  if (!canPrepareAnyRitual.value || !unlistedSpells.value || !allSpells.value) return []
  const excludedIds = new Set([...allSpells.value, ...unlistedSpells.value].map(spell => spell.id))
  return applyFilters(allCantripsData.value ?? [])
    .filter(spell => spell.ritual && spell.level >= 1 && spell.level <= maxSpellLevel.value && !excludedIds.has(spell.id))
})

const filteredSpellsByLevel = computed(() => {
  const result: Record<number, Spell[]> = {}
  for (const [lvl, list] of Object.entries(spellsByLevel.value)) {
    const filtered = applyFilters(list)
    if (filtered.length) result[Number(lvl)] = filtered
  }
  return result
})

const { t } = useI18n()

const schoolOptions = computed(() => {
  const seen = new Set<string>()
  const options: { label: string, value: string | null }[] = [{ label: 'Toutes les écoles', value: null }]
  for (const s of (allSpells.value ?? []).sort((a, b) => (a.school?.name ?? '').localeCompare(b.school?.name ?? ''))) {
    if (s.school?.name && !seen.has(s.school.name)) {
      seen.add(s.school.name)
      options.push({ label: t(`schools.${s.school.name}`, s.school.name), value: s.school.name })
    }
  }
  return options
})

// null: the class has a table instead of a formula.
const preparedLevelDivisor = computed(() => (spellRules.value && 'preparedLevelDivisor' in spellRules.value ? spellRules.value.preparedLevelDivisor ?? null : null))
const isPrepared = computed(() => spellRules.value?.learning === 'prepared' || isGrimoire.value)
const isGrimoire = computed(() => spellRules.value?.learning === 'spellbook')

const hasSpellsTab = computed(() => Object.keys(spellsByLevel.value).length > 0)

const spellsTabLabel = computed(() => {
  if (isGrimoire.value) return 'Grimoire'
  if (isPrepared.value) return 'Sorts préparés'
  return 'Sorts connus'
})

const classSpellIds = computed(() => new Set((allSpells.value ?? []).map(s => s.id as number)))
const isOutsideClassList = (id: number) => freeListPicks.value > 0 && !classSpellIds.value.has(id)
const canPickOutsideClassList = computed(() => state.value.selectedSpells.filter(isOutsideClassList).length < freeListPicks.value)
const isOutsideBlocked = (id: number) =>
  isOutsideClassList(id) && !state.value.selectedSpells.includes(id) && !canPickOutsideClassList.value

// Chevalier occulte, Escroc arcanique : la plupart des sorts viennent de deux écoles ; quelques-uns sont d'école libre.
const isOutsideSchool = (spell: Spell) => !!schoolRestriction.value && !schoolRestriction.value.schools.includes(spell.school?.name)
const outsideSchoolPicks = computed(() => state.value.selectedSpells
  .filter(id => (allSpells.value ?? []).some(s => s.id === id && isOutsideSchool(s))).length)
const isSchoolBlocked = (spell: Spell) =>
  isOutsideSchool(spell) && !state.value.selectedSpells.includes(spell.id) && outsideSchoolPicks.value >= (schoolRestriction.value?.freePicks ?? 0)
const isBlocked = (spell: Spell) => isOutsideBlocked(spell.id) || isSchoolBlocked(spell)

const spellcastingMod = computed(() => {
  const ab = spellcastingInfo.value?.ability
  if (!ab) return null
  return abilityMod(finalAbilities.value[ab] ?? 10)
})

const pointStats = useSpellPointStats(() => ({
  rules: spellRules.value,
  formula: details.value.classes.find(cls => cls.id === classDbId.value)?.spellPoints,
  abilities: finalAbilities.value,
  levels: [{ level: state.value.level, classLevel: state.value.level, profBonus: profBonus.value }],
}))

const spellCastStats = computed(() => {
  if (!spellcastingInfo.value) return []
  const mod = spellcastingMod.value ?? 0
  return [
    { label: 'DD de sort', value: String(8 + profBonus.value + mod) },
    { label: 'Attaque de sort', value: `+${profBonus.value + mod}` },
    { label: 'Caractéristique', value: ABILITY_SHORT[spellcastingInfo.value.ability] },
    ...pointStats.value,
  ]
})

const slotsWithCount = computed(() => {
  const slots = spellSlots.value ?? []
  return slots
    .map((count, i) => ({ level: i + 1, count }))
    .filter(r => r.count > 0)
})

watch(() => cantripsNeeded.value, (n) => {
  if (n === 0) activeTab.value = 'spells'
}, { immediate: true })

function toggleCantrip(id: number) {
  const list = state.value.selectedCantrips
  const idx = list.indexOf(id)
  if (idx >= 0) list.splice(idx, 1)
  else if (list.length < cantripsNeeded.value) list.push(id)
}

function togglePactBoonCantrip(id: number) {
  const list = state.value.selectedPactBoonCantripIds
  const idx = list.indexOf(id)
  if (idx >= 0) list.splice(idx, 1)
  else if (list.length < 3) list.push(id)
}

function toggleSpell(id: number) {
  const list = state.value.selectedSpells
  const idx = list.indexOf(id)
  if (idx >= 0) {
    list.splice(idx, 1)
    state.value.preparedSpells = state.value.preparedSpells.filter(p => p !== id)
  } else if (list.length < spellsNeeded.value && !isOutsideBlocked(id)) {
    const spell = (allSpells.value ?? []).find(s => s.id === id)
    if (!spell || !isSchoolBlocked(spell)) list.push(id)
  }
}

function togglePreparedSpell(id: number) {
  const list = state.value.preparedSpells
  const idx = list.indexOf(id)
  if (idx >= 0) list.splice(idx, 1)
  else if (list.length < (preparedLimit.value ?? 0)) list.push(id)
}

function arcanumCandidates(level: number) {
  return (allSpells.value ?? []).filter(s => s.level === level)
}

function toggleArcanumSpell(level: number, id: number) {
  if (state.value.arcaneMysteriumSpellIds[level] === id) {
    const { [level]: _cleared, ...others } = state.value.arcaneMysteriumSpellIds
    state.value.arcaneMysteriumSpellIds = others
  } else {
    state.value.arcaneMysteriumSpellIds[level] = id
  }
}

// Livre des secrets anciens : sorts rituels niv 1 toutes classes

const { data: allRitualSpellsData, pending: ritualsPending } = useFetch<Spell[]>(spellsUrl, {
  ...useSharedRequest(),
  query: catalogQuery,
  immediate: true,
})

const { data: allInvocationsData } = useFetch<Array<{ id: number, name: string }>>(useCatalogUrl('invocations'), {
  ...useSharedRequest(),
  query: catalogQuery,
  default: () => [],
})
const invocationsByName = computed<Record<string, number>>(() => {
  const out: Record<string, number> = {}
  for (const inv of (allInvocationsData.value ?? [])) out[inv.name] = inv.id
  return out
})

const showBookOfAncientSecrets = computed(() =>
  picksBookOfAncientSecrets(invocationsByName.value),
)

watchEffect(() => {
  state.value.bookOfAncientSecretsRequired = showBookOfAncientSecrets.value
})

const ritualSpellsLvl1 = computed(() =>
  (allRitualSpellsData.value ?? [])
    .filter(s => s.level === 1 && s.ritual === true),
)

function toggleRitualSpell(id: number) {
  const list = state.value.bookOfAncientSecretsSpellIds
  const idx = list.indexOf(id)
  if (idx >= 0) list.splice(idx, 1)
  else if (list.length < 2) list.push(id)
}
</script>
