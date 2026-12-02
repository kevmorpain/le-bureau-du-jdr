<template>
  <div>
    <div class="flex items-center gap-3 mb-6">
      <span class="text-4xl">🏛️</span>
      <div>
        <h2 class="text-xl font-bold text-(--ui-text)">
          {{ $t('builder.background.title') }}
        </h2>
        <p class="text-sm text-muted mt-0.5">
          {{ $t('builder.background.description') }}
        </p>
      </div>
    </div>

    <div class="mb-6">
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <button
          v-for="bg in filteredBackgrounds"
          :key="bg.id"
          type="button"
          class="text-left rounded-xl border p-3 transition-colors cursor-pointer flex flex-col justify-start"
          :class="state.backgroundId === bg.id
            ? 'border-amber-500 bg-amber-500/10'
            : 'border-(--ui-border) bg-(--ui-bg-elevated) hover:border-amber-500/40'"
          @click="selectBackground(bg.id)"
        >
          <div class="font-bold text-sm text-(--ui-text) mb-1">
            {{ bg.name }}
            <PrivateBadge v-if="bg.dbId" />
          </div>
          <div class="text-xs text-muted leading-relaxed mb-2">
            {{ bg.description }}
          </div>
          <div class="flex flex-wrap gap-1">
            <span
              v-for="sk in bg.skillProficiencies"
              :key="sk"
              class="text-xs px-1.5 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/40 text-amber-400"
            >{{ SKILLS.find(s => s.key === sk)?.label ?? sk }}</span>
            <span
              v-for="tool in bg.toolProficiencies"
              :key="tool"
              class="text-xs px-1.5 py-0.5 rounded-full bg-(--ui-bg) border border-(--ui-border) text-muted"
            >{{ tool }}</span>
            <span
              v-for="language in bg.fixedLanguages"
              :key="language"
              class="text-xs px-1.5 py-0.5 rounded-full bg-(--ui-bg) border border-(--ui-border) text-muted"
            >{{ languageLabel(language) }}</span>
            <span
              v-if="bg.languages > 0"
              class="text-xs px-1.5 py-0.5 rounded-full bg-(--ui-bg) border border-(--ui-border) text-muted"
            >+{{ bg.languages }} langue{{ bg.languages > 1 ? 's' : '' }}</span>
          </div>

          <div
            v-if="state.backgroundId === bg.id && bg.featureName"
            class="mt-3 pt-3 border-t border-(--ui-border) w-full"
          >
            <div class="text-xs font-semibold text-amber-400 mb-0.5">
              {{ bg.featureName }}
            </div>
            <LightMarkdown
              v-if="bg.featureDescription"
              :source="bg.featureDescription"
              class="text-xs text-muted leading-relaxed"
            />
          </div>
        </button>
      </div>

      <p
        v-if="unmetCreatureType"
        class="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-300"
      >
        ⚠️ {{ creatureTypeWarning }}
      </p>

      <p
        v-if="classSkillConflicts.length"
        class="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-300"
      >
        ⚠️ Doublon avec tes compétences de classe : <strong>{{ classSkillConflictLabels }}</strong>. Ce choix de classe est gaspillé.
        <button
          type="button"
          class="underline font-semibold ml-1 hover:text-amber-200"
          @click="goTo('class')"
        >
          Revenir aux compétences de classe
        </button>
      </p>

      <p
        v-if="speciesSkillConflicts.length"
        class="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-300"
      >
        ⚠️ Doublon avec les compétences choisies pour ton espèce : <strong>{{ speciesSkillConflictLabels }}</strong>. Ce choix d'espèce est gaspillé.
        <button
          type="button"
          class="underline font-semibold ml-1 hover:text-amber-200"
          @click="goTo('race')"
        >
          Revenir aux choix de l'espèce
        </button>
      </p>

      <div
        v-if="state.backgroundId === 'custom'"
        class="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/5 p-4 flex flex-col gap-4"
      >
        <div>
          <label class="block text-xs font-bold uppercase tracking-widest text-muted mb-2">Nom de l'historique</label>
          <input
            v-model="state.customBackgroundName"
            type="text"
            placeholder="Ex : Aventurier de fortune, Fugitif…"
            class="w-full px-3 py-2 rounded-lg border border-(--ui-border) bg-(--ui-bg-elevated) text-sm text-(--ui-text) focus:outline-none"
          >
        </div>
        <div>
          <p class="text-xs font-bold uppercase tracking-widest text-muted mb-2">
            Maîtrises de compétences
            <span class="text-amber-400 ml-1">(choisissez 2)</span>
          </p>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="sk in SKILLS"
              :key="sk.key"
              type="button"
              class="px-2.5 py-1 rounded-lg border text-xs transition-colors cursor-pointer"
              :class="state.customBackgroundSkills.includes(sk.key)
                ? 'border-amber-500 bg-amber-500/10 text-amber-400 font-medium'
                : 'border-(--ui-border) bg-(--ui-bg) text-muted hover:border-amber-500/40'"
              :disabled="!state.customBackgroundSkills.includes(sk.key) && state.customBackgroundSkills.length >= 2"
              @click="toggleCustomSkill(sk.key)"
            >
              {{ sk.label }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <div
      v-if="backgroundChoices.length"
      class="mb-6"
    >
      <p class="text-xs font-bold uppercase tracking-widest text-muted mb-3">
        Choix de l'historique
      </p>
      <div class="space-y-3">
        <ChoicePointPicker
          v-for="choice in backgroundChoices"
          :key="choice.progressionId"
          v-model="state.choicePicks[choice.progressionId]"
          :kind="choice.kind"
          :count="choice.count"
          :options="optionValuesOf(choice)"
          :owned="ownedFor(choice)"
        />
      </div>
    </div>

    <div
      v-if="backgroundOptionChoices.length"
      class="mb-6"
    >
      <BuilderChoices :choices="backgroundOptionChoices" />
    </div>

    <div
      v-for="feat in givenFeats"
      :key="feat.id"
      class="mb-6 rounded-xl border border-amber-500/40 bg-amber-500/5 p-4 space-y-3"
    >
      <div>
        <p class="text-xs font-bold uppercase tracking-widest text-muted mb-1">
          {{ $t('private_content.given_feat') }}
        </p>
        <p class="text-sm font-semibold text-amber-400">
          {{ feat.name }}
        </p>
        <LightMarkdown
          v-if="feat.description"
          :source="feat.description"
          class="text-xs text-muted leading-relaxed mt-1"
        />
      </div>
      <BuilderChoices :choices="featChoicesOf(feat.id)" />
    </div>

    <div
      v-if="replacementChoices.length"
      class="mb-6"
    >
      <p class="text-xs font-bold uppercase tracking-widest text-muted mb-1">
        Maîtrise en double
      </p>
      <p class="text-xs text-muted mb-3">
        Reçue de deux sources : <strong class="text-(--ui-text)">{{ duplicateLabels }}</strong>. Vous pouvez choisir
        une autre maîtrise de même nature à la place.
      </p>
      <div class="space-y-3">
        <ChoicePointPicker
          v-for="choice in replacementChoices"
          :key="choice.progressionId"
          v-model="state.choicePicks[choice.progressionId]"
          :kind="choice.kind"
          :count="choice.count"
          :options="optionValuesOf(choice)"
          :owned="ownedFor(choice)"
          :title="choice.kind === 'skill' ? 'Compétence de remplacement' : 'Outil de remplacement'"
        />
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { languageLabel } from '~~/shared/rules/languages'
import { isGatedSource } from '~~/shared/rules/source'

const {
  state,
  backgroundCards,
  SKILLS,
  backgroundChoices,
  backgroundOptionChoices,
  givenFeats,
  featChoicesOf,
  replacementChoices,
  duplicateSkills,
  duplicateTools,
  ownedFor,
  optionValuesOf,
  classSkillConflicts,
  classSkillConflictLabels,
  speciesSkillConflicts,
  speciesSkillConflictLabels,
  unmetCreatureType,
  selectBackground,
  goTo,
} = useCharacterBuilder()

const { t } = useI18n()

// Gating : les historiques d'extension (source gatée) ne sont visibles qu'avec le toggle « Étendu ».
const { extended } = useExtendedContent()
const filteredBackgrounds = computed(() =>
  backgroundCards.value.filter(b => !b.source || !isGatedSource(b.source) || extended.value),
)

const duplicateLabels = computed(() => [
  ...duplicateSkills.value.map(k => SKILLS.find(s => s.key === k)?.label ?? k),
  ...duplicateTools.value,
].join(', '))

const creatureTypeWarning = computed(() => {
  const unmet = unmetCreatureType.value
  if (!unmet) return ''
  const status = unmet.isUnknown ? 'unknown' : unmet.isExcluded ? 'excluded' : 'required'
  return t(`sheet.character.background_type_${status}`, { type: t(`creature_types.${unmet.creatureType}`) })
})

function toggleCustomSkill(key: string) {
  const idx = state.value.customBackgroundSkills.indexOf(key)
  if (idx >= 0) {
    state.value.customBackgroundSkills.splice(idx, 1)
  } else if (state.value.customBackgroundSkills.length < 2) {
    state.value.customBackgroundSkills.push(key)
  }
}
</script>
