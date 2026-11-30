<template>
  <div class="min-h-screen bg-(--ui-bg) flex flex-col">
    <header class="sticky top-0 z-50 flex items-center gap-3 px-4 h-11 bg-(--ui-bg-elevated) border-b border-(--ui-border) shadow-sm">
      <button
        class="text-xs text-muted hover:text-(--ui-text) transition-colors cursor-pointer"
        @click="$emit('back')"
      >
        ← Modifier
      </button>
      <USeparator
        orientation="vertical"
        class="h-4"
      />
      <span class="text-sm font-bold text-(--ui-text)">Récapitulatif</span>
    </header>

    <div class="flex-1 px-4 py-8 max-w-2xl mx-auto w-full">
      <div class="text-center mb-8">
        <div class="text-5xl mb-3">
          {{ classData?.emoji ?? '⚔️' }}
        </div>
        <h1 class="text-3xl font-black text-(--ui-text) mb-2">
          {{ state.name }}
        </h1>
        <div class="text-sm text-muted flex flex-wrap justify-center items-center gap-2">
          <span>{{ raceName }}</span>
          <span
            v-if="classData"
            class="font-medium"
            :style="`color: ${classData.color}`"
          >
            {{ classData.name }} niveau {{ state.level }}
          </span>
          <span v-if="backgroundData">{{ backgroundData.name }}</span>
          <span
            v-if="alignmentData"
            class="px-2 py-0.5 rounded-lg border border-(--ui-border) bg-(--ui-bg-elevated) text-xs"
          >{{ alignmentData.name }}</span>
        </div>
        <div
          v-if="state.subclass"
          class="text-sm text-amber-400 mt-1"
        >
          {{ state.subclass }}
        </div>
      </div>

      <div class="grid grid-cols-3 gap-2.5 mb-4">
        <div
          v-for="stat in keyStats"
          :key="stat.label"
          class="rounded-xl border border-(--ui-border) bg-(--ui-bg-elevated) p-3 text-center"
        >
          <div class="font-black font-mono text-2xl text-(--ui-text)">
            {{ stat.value }}
          </div>
          <div
            class="text-xs text-muted uppercase tracking-wider mt-1"
            style="font-size:12px"
          >
            {{ stat.label }}
          </div>
        </div>
      </div>

      <div class="grid grid-cols-6 gap-2 mb-4">
        <div
          v-for="ab in ABILITIES"
          :key="ab"
          class="rounded-xl border border-(--ui-border) bg-(--ui-bg-elevated) p-2 text-center"
        >
          <div class="font-black font-mono text-xl text-(--ui-text) leading-none">
            {{ finalAbilities[ab] ?? '—' }}
          </div>
          <div
            class="text-xs font-mono mt-0.5 leading-none"
            :class="finalAbilities[ab] != null && abilityMod(finalAbilities[ab]!) >= 0 ? 'text-amber-400' : 'text-red-400'"
          >
            {{ finalAbilities[ab] != null ? formatMod(abilityMod(finalAbilities[ab]!)) : '' }}
          </div>
          <div
            class="text-muted mt-1 leading-none"
            style="font-size:12px"
          >
            {{ ABILITY_SHORT[ab] }}
          </div>
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
        <div class="rounded-xl border border-(--ui-border) bg-(--ui-bg-elevated) p-3">
          <p class="text-xs font-bold uppercase tracking-widest text-muted mb-3">
            Jets de sauvegarde
          </p>
          <div class="space-y-1.5">
            <div
              v-for="ab in ABILITIES"
              :key="ab"
              class="flex items-center gap-2"
            >
              <ProficiencyIndicator :level="savingThrows[ab]!.proficiency" />
              <span class="text-xs text-muted flex-1">{{ ABILITY_LABELS[ab] }}</span>
              <span
                class="text-xs font-mono font-bold"
                :class="savingThrows[ab]!.proficiency !== 'none' ? 'text-amber-400' : 'text-muted'"
              >{{ formatMod(savingThrows[ab]!.modifier) }}</span>
            </div>
          </div>
        </div>

        <div class="rounded-xl border border-(--ui-border) bg-(--ui-bg-elevated) p-3">
          <p class="text-xs font-bold uppercase tracking-widest text-muted mb-3">
            Compétences maîtrisées
          </p>
          <div
            v-if="masteredSkills.length"
            class="space-y-1.5"
          >
            <div
              v-for="sk in masteredSkills"
              :key="sk.key"
              class="flex items-center gap-2"
            >
              <ProficiencyIndicator :level="sk.proficiency" />
              <span class="text-xs text-muted flex-1">{{ sk.label }}</span>
              <span class="text-xs font-mono font-bold text-amber-400">{{ formatMod(sk.modifier) }}</span>
            </div>
          </div>
          <p
            v-else
            class="text-xs text-muted italic"
          >
            Aucune compétence
          </p>
        </div>
      </div>

      <div
        v-if="selectedSpellNames.length"
        class="rounded-xl border border-(--ui-border) bg-(--ui-bg-elevated) p-3 mb-6"
      >
        <p class="text-xs font-bold uppercase tracking-widest text-muted mb-2">
          Sorts <span class="text-amber-400 ml-1">{{ selectedSpellNames.length }}</span>
        </p>
        <div class="flex flex-wrap gap-1">
          <UBadge
            v-for="name in selectedSpellNames"
            :key="name"
            color="neutral"
            variant="subtle"
            size="md"
          >
            {{ name }}
          </UBadge>
        </div>
      </div>

      <div
        v-if="classChoiceSections.length"
        class="rounded-xl border border-(--ui-border) bg-(--ui-bg-elevated) p-3 mb-6"
      >
        <p class="text-xs font-bold uppercase tracking-widest text-muted mb-3">
          Choix de classe
        </p>
        <div class="space-y-2.5">
          <div
            v-for="section in classChoiceSections"
            :key="section.title"
          >
            <p class="text-xs text-muted mb-1">
              {{ section.title }}
            </p>
            <div class="flex flex-wrap gap-1">
              <UBadge
                v-for="name in section.names"
                :key="name"
                color="neutral"
                variant="subtle"
                size="md"
              >
                {{ name }}
              </UBadge>
            </div>
          </div>
        </div>
      </div>

      <div
        v-if="pactBoon"
        class="rounded-xl border border-violet-500/30 bg-violet-500/5 p-3 mb-6"
      >
        <p class="text-xs font-bold uppercase tracking-widest text-violet-400 mb-2">
          Faveur du Pacte
        </p>
        <div class="text-sm text-(--ui-text)">
          {{ pactBoonLabel }}
        </div>
        <div
          v-if="pactBoon === 'blade' && state.pactWeaponItemName"
          class="text-xs text-muted mt-1"
        >
          Arme liée : {{ state.pactWeaponItemName }}
        </div>
      </div>

      <div
        v-if="selectedInvocationNames.length"
        class="rounded-xl border border-violet-500/30 bg-violet-500/5 p-3 mb-6"
      >
        <p class="text-xs font-bold uppercase tracking-widest text-violet-400 mb-2">
          Manifestations occultes <span class="ml-1">{{ selectedInvocationNames.length }}</span>
        </p>
        <div class="flex flex-wrap gap-1">
          <UBadge
            v-for="name in selectedInvocationNames"
            :key="name"
            color="violet"
            variant="subtle"
            size="md"
          >
            {{ name }}
          </UBadge>
        </div>
      </div>

      <div
        v-if="startingEquipment.lines.length"
        class="rounded-xl border border-(--ui-border) bg-(--ui-bg-elevated) p-3 mb-8"
      >
        <p class="text-xs font-bold uppercase tracking-widest text-muted mb-2">
          Équipement <span class="text-amber-400 ml-1">{{ startingEquipment.lines.length }} objets</span>
          <span
            v-if="startingEquipment.po"
            class="text-amber-400 ml-1.5"
          >· {{ startingEquipment.po }} po</span>
        </p>
        <div class="flex flex-wrap gap-1">
          <UBadge
            v-for="line in startingEquipment.lines"
            :key="line.name"
            color="neutral"
            variant="subtle"
            size="md"
          >
            {{ line.quantity > 1 ? `${line.name} ×${line.quantity}` : line.name }}
          </UBadge>
        </div>
      </div>

      <div class="flex gap-3 justify-center">
        <UButton
          size="lg"
          color="warning"
          :loading="submitting"
          @click="$emit('submit')"
        >
          Créer le personnage
        </UButton>
        <UButton
          size="lg"
          variant="ghost"
          color="neutral"
          @click="$emit('back')"
        >
          Modifier
        </UButton>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { ABILITY_LABELS } from '~/data/character-builder'
import { LABEL_CHOICE_KINDS } from '~~/shared/rules/choices'
import { PACT_BOON_NAMES } from '~~/shared/rules/pactBoon'

defineProps<{ submitting?: boolean }>()
defineEmits<{ back: [], submit: [] }>()

const {
  state,
  classData,
  backgroundData,
  startingEquipment,
  alignmentData,
  raceData,
  subraceData,
  finalAbilities,
  baseAC,
  speed,
  profBonus,
  ABILITIES,
  ABILITY_SHORT,
  abilityMod,
  formatMod,
  classChoices,
  featurePickChoices,
  validFeaturePicks,
  pactBoon,
} = useCharacterBuilder()

const {
  masteredSkills,
  savingThrows,
  passivePerception,
  initiative,
  maxHp,
  selectedInvocations,
} = useBuilderSheetProjection()

const spellNamesById = useState<Record<number, string>>('builder-spell-names', () => ({}))

const raceName = computed(() =>
  subraceData.value?.name ?? raceData.value?.name ?? '—',
)

const keyStats = computed(() => [
  { label: 'PV max', value: maxHp.value != null ? String(maxHp.value) : '—' },
  { label: 'CA', value: String(baseAC.value) },
  { label: 'Vitesse', value: `${speed.value}m` },
  { label: 'Initiative', value: formatMod(initiative.value) },
  { label: 'Maîtrise', value: formatMod(profBonus.value) },
  { label: 'Perc. passive', value: String(passivePerception.value) },
])

const selectedSpellNames = computed(() => {
  const map = spellNamesById.value
  const s = state.value
  const names: string[] = [
    ...s.selectedCantrips.map(id => map[id]).filter(Boolean) as string[],
    ...s.selectedSpells.map(id => map[id]).filter(Boolean) as string[],
    ...s.selectedPactBoonCantripIds.map(id => map[id]).filter(Boolean) as string[],
  ]
  if (pactBoon.value === 'chain') names.push('Appel de familier')
  return names
})

const pactBoonLabel = computed(() => pactBoon.value ? PACT_BOON_NAMES[pactBoon.value] : '')

const selectedInvocationNames = computed(() => selectedInvocations.value.map(i => i.name))

// Choix de la classe que la fiche affichera : ennemis jurés et terrains (libellés), puis options de feature (styles de
// combat, Métamagie, manœuvres, disciplines élémentaires), dont le catalogue donne les noms. Le pacte et les manifestations ont leur encart.
const getChoiceTitle = useChoiceTitle()
const ownBlockKinds: ReadonlyArray<string> = ['pact_boon', 'invocations']
const featurePickGroups = computed(() => featurePickChoices.value
  .filter(c => !ownBlockKinds.includes(c.kind))
  .map(c => ({ title: getChoiceTitle(c) ?? 'Choix', ids: validFeaturePicks(c) }))
  .filter(g => g.ids.length))
const { data: pickedFeatures } = useFetch<Array<{ id: number, name: string }>>(useCatalogUrl('feature-options'), {
  query: { ids: computed(() => featurePickGroups.value.flatMap(g => g.ids).join(',')) },
  default: () => [],
})

const classChoiceSections = computed(() => [
  ...classChoices.value
    .filter(c => (LABEL_CHOICE_KINDS as readonly string[]).includes(c.kind))
    .map(c => ({ title: choiceTitle(c) ?? 'Choix', names: (state.value.choicePicks[c.progressionId] ?? []).slice(0, c.count).map(String) })),
  ...featurePickGroups.value
    .map(g => ({ title: g.title, names: g.ids.flatMap(id => pickedFeatures.value?.find(f => f.id === id)?.name ?? []) })),
].filter(s => s.names.length))
</script>
