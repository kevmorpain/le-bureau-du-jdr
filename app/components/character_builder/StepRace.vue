<template>
  <div>
    <div class="flex items-center gap-3 mb-6">
      <span class="text-4xl">🧬</span>
      <div>
        <h2 class="text-xl font-bold text-(--ui-text)">
          Race
        </h2>
        <p class="text-sm text-muted mt-0.5">
          La race détermine vos bonus de caractéristiques, vos traits naturels, votre vitesse et vos langues.
        </p>
      </div>
    </div>

    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      <button
        v-for="race in filteredRaces"
        :key="race.id"
        type="button"
        class="text-left rounded-xl border p-4 transition-colors cursor-pointer flex flex-col justify-start"
        :class="state.raceId === race.id
          ? 'border-amber-500 bg-amber-500/10'
          : 'border-(--ui-border) bg-(--ui-bg-elevated) hover:border-amber-500/40'"
        @click="selectRace(race.id)"
      >
        <div class="flex items-center gap-3 mb-2">
          <span class="text-3xl leading-none">{{ race.emoji }}</span>
          <div class="flex-1 min-w-0">
            <div class="font-bold text-(--ui-text)">
              {{ race.name }}
              <PrivateBadge v-if="race.dbId" />
            </div>
            <div class="text-xs font-semibold text-amber-400 mt-0.5">
              {{ formatBonuses(race.abilityBonuses) }}
              <span
                v-if="race.hasHalfElfBonuses"
                class="text-amber-400/70"
              > · +1+1 au choix</span>
            </div>
          </div>
        </div>

        <div class="text-xs text-muted leading-relaxed">
          {{ race.description }}
        </div>

        <div
          v-if="state.raceId === race.id"
          class="mt-3 pt-3 border-t border-(--ui-border) w-full"
        >
          <div class="text-xs font-bold uppercase tracking-wider text-muted mb-2">
            Traits raciaux
          </div>
          <ul class="space-y-1 mb-3">
            <li
              v-for="trait in race.traits"
              :key="trait"
              class="text-xs text-(--ui-text) flex gap-1.5"
            >
              <span class="text-amber-400 shrink-0">·</span>
              <span>{{ trait }}</span>
            </li>
          </ul>
          <div class="flex flex-wrap gap-1.5">
            <UBadge
              v-if="race.darkvision"
              color="info"
              variant="subtle"
              size="md"
            >
              Vision {{ race.darkvision }}m
            </UBadge>
            <UBadge
              color="neutral"
              variant="subtle"
              size="md"
            >
              {{ race.size }} · {{ race.speed }}m
            </UBadge>
            <UBadge
              v-for="lang in race.languages"
              :key="lang"
              color="amber"
              variant="subtle"
              size="md"
            >
              {{ lang }}
            </UBadge>
          </div>
        </div>
      </button>
    </div>

    <template v-if="subraces.length">
      <USeparator class="my-6" />
      <p class="text-xs font-bold uppercase tracking-widest text-muted mb-3">
        Sous-race — choisissez une spécialisation
      </p>
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <button
          v-for="sub in subraces"
          :key="sub.id"
          type="button"
          class="text-left rounded-xl border p-4 transition-colors cursor-pointer flex flex-col justify-start"
          :class="state.subraceId === sub.id
            ? 'border-amber-500 bg-amber-500/10'
            : 'border-(--ui-border) bg-(--ui-bg-elevated) hover:border-amber-500/40'"
          @click="state.subraceId = sub.id"
        >
          <div class="font-bold text-(--ui-text) text-sm">
            {{ sub.name }}
          </div>
          <div class="text-xs font-semibold text-amber-400 mt-0.5">
            {{ formatBonuses(sub.abilityBonuses) }}
            <span
              v-if="sub.speed && sub.speed !== raceData.speed"
              class="text-amber-400/70"
            > · Vit. {{ sub.speed }}m</span>
          </div>
          <div class="text-xs text-muted mt-1 leading-relaxed">
            {{ sub.description }}
          </div>

          <div
            v-if="state.subraceId === sub.id"
            class="mt-3 pt-3 border-t border-(--ui-border) w-full"
          >
            <ul class="space-y-1">
              <li
                v-for="trait in sub.traits"
                :key="trait"
                class="text-xs text-(--ui-text) flex gap-1.5"
              >
                <span class="text-amber-400 shrink-0">·</span>
                <span>{{ trait }}</span>
              </li>
            </ul>
          </div>
        </button>
      </div>
    </template>

    <template v-if="state.raceId === 'human'">
      <USeparator class="my-6" />
      <p class="text-xs font-bold uppercase tracking-widest text-muted mb-3">
        Variante humaine
      </p>
      <div class="flex gap-2 mb-4">
        <button
          type="button"
          class="flex-1 rounded-xl border p-3 text-sm font-medium transition-colors cursor-pointer"
          :class="!state.isVariantHuman
            ? 'border-amber-500 bg-amber-500/10 text-(--ui-text)'
            : 'border-(--ui-border) bg-(--ui-bg-elevated) text-muted hover:border-amber-500/40'"
          @click="state.isVariantHuman = false"
        >
          Humain classique
          <div class="text-xs font-normal text-amber-400 mt-0.5">
            +1 à toutes les caractéristiques
          </div>
        </button>
        <button
          type="button"
          class="flex-1 rounded-xl border p-3 text-sm font-medium transition-colors cursor-pointer"
          :class="state.isVariantHuman
            ? 'border-amber-500 bg-amber-500/10 text-(--ui-text)'
            : 'border-(--ui-border) bg-(--ui-bg-elevated) text-muted hover:border-amber-500/40'"
          @click="state.isVariantHuman = true"
        >
          Humain variante
          <div class="text-xs font-normal text-amber-400 mt-0.5">
            +1+1 au choix + compétence bonus
          </div>
        </button>
      </div>

      <template v-if="state.isVariantHuman">
        <p class="text-xs font-bold uppercase tracking-widest text-muted mb-2">
          Choisissez 2 caractéristiques (+1 chacune)
        </p>
        <div class="flex flex-wrap gap-2 mb-4">
          <button
            v-for="ab in ABILITIES"
            :key="ab"
            type="button"
            class="rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer"
            :class="state.variantHumanBonuses.includes(ab)
              ? 'border-amber-500 bg-amber-500/10 text-amber-400'
              : 'border-(--ui-border) bg-(--ui-bg-elevated) text-muted hover:border-amber-500/40'"
            @click="toggleVariantHumanBonus(ab)"
          >
            {{ ABILITY_SHORT[ab] }}
          </button>
        </div>

        <p class="text-xs font-bold uppercase tracking-widest text-muted mb-2">
          Compétence bonus
        </p>
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          <button
            v-for="skill in SKILLS"
            :key="skill.key"
            type="button"
            class="text-left rounded-lg border px-3 py-1.5 text-xs transition-colors cursor-pointer"
            :class="state.variantHumanSkill === skill.key
              ? 'border-amber-500 bg-amber-500/10 text-(--ui-text) font-medium'
              : 'border-(--ui-border) bg-(--ui-bg-elevated) text-muted hover:border-amber-500/40'"
            @click="state.variantHumanSkill = skill.key"
          >
            {{ skill.label }}
          </button>
        </div>

        <ChoicePointPicker
          v-if="variantHumanLanguageCount > 0"
          v-model="state.selectedLanguages"
          kind="language"
          :count="variantHumanLanguageCount"
          :options="LANGUAGE_KEYS"
          :owned="['common']"
          class="mt-4"
        />
      </template>
    </template>

    <template v-if="state.raceId === 'half-elf'">
      <USeparator class="my-6" />
      <div class="rounded-xl border border-amber-500/40 bg-(--ui-bg-elevated) p-4">
        <div class="flex items-center gap-2 mb-3">
          <p class="text-xs font-semibold text-amber-400">
            Bonus Demi-Elfe · choisissez 2 caractéristiques pour +1 (pas CHA)
          </p>
          <span
            class="text-xs font-semibold"
            :class="state.halfElfBonuses.length === 2 ? 'text-green-400' : 'text-muted'"
          >{{ state.halfElfBonuses.length }}/2</span>
        </div>
        <div class="flex gap-2">
          <button
            v-for="ab in ABILITIES.filter(a => a !== 'cha')"
            :key="ab"
            type="button"
            class="rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors"
            :class="state.halfElfBonuses.includes(ab)
              ? 'border-amber-500 bg-amber-500/10 text-amber-400 cursor-pointer'
              : state.halfElfBonuses.length >= 2
                ? 'border-(--ui-border) text-muted/40 cursor-not-allowed opacity-45'
                : 'border-(--ui-border) bg-(--ui-bg-elevated) text-muted hover:border-amber-500/40 cursor-pointer'"
            @click="toggleHalfElfBonus(ab)"
          >
            {{ ABILITY_SHORT[ab] }}
          </button>
        </div>
      </div>
    </template>

    <!-- Cas spécial : Fadette — bonus de caractéristiques flexibles (+2/+1 ou +1/+1/+1) -->
    <template v-if="state.raceId === 'fairy'">
      <USeparator class="my-6" />
      <div class="rounded-xl border border-amber-500/40 bg-(--ui-bg-elevated) p-4">
        <div class="flex items-center gap-2 mb-1">
          <p class="text-xs font-semibold text-amber-400">
            Bonus de caractéristiques · répartissez +3 (un +2 et un +1, ou trois +1)
          </p>
          <span
            class="text-xs font-semibold"
            :class="fairyAsiTotal === 3 ? 'text-green-400' : 'text-muted'"
          >{{ fairyAsiTotal }}/3</span>
        </div>
        <p class="text-xs text-muted mb-3">
          Cliquez une caractéristique pour cycler +0 → +1 → +2.
        </p>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="ab in ABILITIES"
            :key="ab"
            type="button"
            class="rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer"
            :class="(state.fairyAsiBonuses[ab] ?? 0) > 0
              ? 'border-amber-500 bg-amber-500/10 text-amber-400'
              : 'border-(--ui-border) bg-(--ui-bg-elevated) text-muted hover:border-amber-500/40'"
            @click="cycleFairyBonus(ab)"
          >
            {{ ABILITY_SHORT[ab] }}
            <span
              v-if="(state.fairyAsiBonuses[ab] ?? 0) > 0"
              class="ml-1 font-mono"
            >+{{ state.fairyAsiBonuses[ab] }}</span>
          </button>
        </div>
      </div>
    </template>

    <!-- Drakéide : l'ascendance draconique est désormais une lignée « Dragon <couleur> » (D17, lot 6),
         rendue par le picker de sous-race générique ci-dessus — plus de bloc dédié. -->

    <template v-if="abilityScoreChoices.length">
      <USeparator class="my-6" />
      <div class="space-y-3">
        <AbilityScorePicker
          v-for="choice in abilityScoreChoices"
          :key="choice.progressionId"
          v-model="state.abilityScorePicks[choice.progressionId]"
          :source="choice.source"
        />
      </div>
    </template>

    <template v-if="speciesChoices.length">
      <USeparator class="my-6" />
      <p class="text-xs font-bold uppercase tracking-widest text-muted mb-3">
        Choix de l'espèce
      </p>
      <div class="space-y-3">
        <ChoicePointPicker
          v-for="choice in speciesChoices"
          :key="choice.progressionId"
          v-model="state.choicePicks[choice.progressionId]"
          :kind="choice.kind"
          :count="choice.count"
          :options="optionValuesOf(choice)"
          :owned="ownedFor(choice)"
        />
      </div>
    </template>
  </div>
</template>

<script lang="ts" setup>
import type { AbilityKey } from '~/data/character-builder'
import { isGatedSource } from '~~/shared/rules/source'
import { LANGUAGE_KEYS } from '~~/shared/rules/languages'

const {
  state,
  raceData,
  subraces,
  raceCards,
  ABILITY_SHORT,
  ABILITIES,
  SKILLS,
  speciesChoices,
  abilityScoreChoices,
  variantHumanLanguageCount,
  ownedFor,
  optionValuesOf,
} = useCharacterBuilder()

// Gating : les races d'extension (source gatée) ne sont visibles qu'avec le toggle « Étendu ».
const { extended } = useExtendedContent()
const filteredRaces = computed(() =>
  raceCards.value.filter(r => !r.source || !isGatedSource(r.source) || extended.value),
)

function formatBonuses(bonuses: Partial<Record<AbilityKey, number>>): string {
  return Object.entries(bonuses)
    .filter(([, v]) => v)
    .map(([k, v]) => `+${v} ${ABILITY_SHORT[k as AbilityKey]}`)
    .join(' ')
}

function selectRace(id: string) {
  const race = raceCards.value.find(r => r.id === id)
  state.value.raceId = id
  state.value.subraceId = race?.subraces?.length === 1 ? race.subraces[0].id : null
  state.value.halfElfBonuses = []
  state.value.variantHumanBonuses = []
  state.value.variantHumanSkill = null
  state.value.selectedLanguages = []
  state.value.isVariantHuman = false
  state.value.fairyAsiBonuses = {}
}

// Fadette (MPMM) — bonus flexibles : chaque carac. cyclée 0 → +1 → +2 → 0, somme plafonnée à 3.
// Ce stepper couvre nativement « +2 et +1 » ET « +1/+1/+1 » (pas besoin de sélecteur de mode).
const fairyAsiTotal = computed(() =>
  Object.values(state.value.fairyAsiBonuses).reduce((a, b) => a + (b ?? 0), 0),
)

function cycleFairyBonus(ab: AbilityKey) {
  const cur = state.value.fairyAsiBonuses[ab] ?? 0
  const others = fairyAsiTotal.value - cur
  let next = cur + 1
  if (next > 2) next = 0
  if (others + next > 3) next = 0 // dépasserait le budget de 3 → on remet à 0
  const { [ab]: _previous, ...map } = state.value.fairyAsiBonuses
  if (next !== 0) map[ab] = next
  state.value.fairyAsiBonuses = map
}

function toggleHalfElfBonus(ab: AbilityKey) {
  const list = state.value.halfElfBonuses
  const idx = list.indexOf(ab)
  if (idx >= 0) {
    list.splice(idx, 1)
  } else if (list.length < 2) {
    list.push(ab)
  }
}

function toggleVariantHumanBonus(ab: AbilityKey) {
  const list = state.value.variantHumanBonuses
  const idx = list.indexOf(ab)
  if (idx >= 0) {
    list.splice(idx, 1)
  } else if (list.length < 2) {
    list.push(ab)
  }
}
</script>
