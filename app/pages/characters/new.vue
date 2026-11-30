<template>
  <UAlert
    v-if="!online"
    color="warning"
    variant="subtle"
    icon="i-heroicons:signal-slash"
    title="Hors-ligne"
    description="La création de personnage nécessite une connexion."
    class="m-3"
  />

  <BuilderSummary
    v-if="showSummary"
    :submitting="submitting"
    @back="showSummary = false"
    @submit="handleSubmit"
  />

  <BuilderShell
    v-else
    @finish="showSummary = true"
  >
    <div v-if="currentStepId === 'race'">
      <StepRace />
    </div>
    <div v-else-if="currentStepId === 'class'">
      <StepClass />
    </div>
    <div v-else-if="currentStepId === 'background'">
      <StepBackground />
    </div>
    <div v-else-if="currentStepId === 'abilities'">
      <StepAbilities />
    </div>
    <div v-else-if="currentStepId === 'asi'">
      <StepAsi />
    </div>
    <div v-else-if="currentStepId === 'feats'">
      <StepFeats />
    </div>
    <div v-else-if="currentStepId === 'spells'">
      <StepSpells />
    </div>
    <div v-else-if="currentStepId === 'description'">
      <StepDescription />
    </div>
    <div v-else-if="currentStepId === 'equipment'">
      <StepEquipment />
    </div>
  </BuilderShell>
</template>

<script lang="ts" setup>
import { useEventListener, useOnline } from '@vueuse/core'
import { resolveLines } from '~~/shared/rules/startingEquipment'

definePageMeta({ layout: 'blank' })

const {
  currentStepId,
  state,
  classData,
  classDbId,
  subclassDbId,
  abilityScoreChoicesPayload,
  startingEquipment,
  selectedLineageId,
  speciesDbId,
  backgroundDbId,
  choicePicksPayload,
  featurePicksPayload,
  hpBase,
  resetBuilder,
  pactBoon,
  spellRules,
  asiLevelsForCharacter,
  isVariantHuman,
  isCustomBackground,
} = useCharacterBuilder()

const {
  items,
} = useBuilderEntities(() => state.value.ruleset)

const { openDraft, refreshAccess } = useDraftAccess()
await openDraft()
// The access may be removed while the wizard is open.
useEventListener(document, 'visibilitychange', () => {
  if (!document.hidden) void refreshAccess()
})

const router = useRouter()
const online = useOnline()
const showSummary = ref(false)
const submitting = ref(false)
const toast = useToast()

const FIELD_LABELS: Record<string, string> = {
  name: 'Nom du personnage',
  hpBase: 'Points de vie',
  classId: 'Classe',
  abilityScores: 'Caractéristiques',
  classSkills: 'Compétences de classe',
  customBackgroundSkills: 'Compétences d\'historique',
  variantHumanSkill: 'Compétence de l\'Humain variant',
  spellIds: 'Sorts',
  inventory: 'Équipement',
  alignment: 'Alignement',
  speciesId: 'Race',
  backgroundId: 'Historique',
}

async function handleSubmit() {
  if (!classData.value || !hpBase.value) return
  if (!online.value) {
    toast.add({ title: 'Création indisponible hors-ligne', description: 'Reconnecte-toi pour créer le personnage.', color: 'warning' })
    return
  }
  submitting.value = true

  try {
    const { entries: inventory, unresolved } = resolveLines(startingEquipment.value.lines, items.value)
    if (unresolved.length) {
      toast.add({
        title: 'Équipement introuvable en base',
        description: `${unresolved.join(', ')} — vérifier le catalogue d'objets.`,
        color: 'error',
      })
      submitting.value = false
      return
    }

    const classId = classDbId.value
    if (!classId) {
      toast.add({
        title: 'Classe introuvable en base',
        description: `Aucune classe "${classData.value.dbName}" en DB — vérifier le seed.`,
        color: 'error',
      })
      submitting.value = false
      return
    }
    const subclassId = subclassDbId.value
    if (state.value.subclass && !subclassId) {
      toast.add({
        title: 'Sous-classe introuvable',
        description: `"${state.value.subclass}" n'existe pas pour ${classData.value.dbName} — vérifier le seed.`,
        color: 'error',
      })
      submitting.value = false
      return
    }
    // Espèce « base + lignée » (D17) : une sous-race du catalogue envoie l'espèce de base + le choix de
    // lignée ; l'Humain variant n'envoie aucune espèce (pas de cumul du +1 universel).
    const lineageId = selectedLineageId.value
    const speciesId = speciesDbId.value
    const backgroundId = backgroundDbId.value
    const pactWeaponItemId = pactBoon.value === 'blade' && state.value.pactWeaponItemName
      ? resolveLines(startingEquipment.value.lines.filter(line => line.name === state.value.pactWeaponItemName), items.value).entries[0]?.itemId ?? null
      : null

    const isGrimoire = spellRules.value?.learning === 'spellbook'
    const payload = {
      name: state.value.name,
      alignment: state.value.alignment ?? undefined,
      hpBase: hpBase.value,
      classId,
      subclassId,
      expertiseSkills: state.value.expertiseSkills,
      level: state.value.level,
      speciesId,
      selectedLineageId: lineageId,
      backgroundId,
      customBackgroundName: isCustomBackground.value ? state.value.customBackgroundName : null,
      personality: state.value.personality,
      ideals: state.value.ideals,
      bonds: state.value.bonds,
      flaws: state.value.flaws,
      age: state.value.age,
      height: state.value.height,
      weight: state.value.weight,
      eyes: state.value.eyes,
      hair: state.value.hair,
      skin: state.value.skin,
      deity: state.value.deity,
      backstory: state.value.backstory,
      allies: state.value.allies,
      portraitUrl: state.value.portraitUrl,
      abilityScores: (() => {
        const scores: Record<string, number> = Object.fromEntries(
          Object.entries(state.value.abilities).filter(([, v]) => v != null),
        ) as Record<string, number>
        // Les bonus d'espèce FIXES viennent des effets : les ajouter ici les compterait deux fois.
        for (const [ab, amount] of Object.entries(chosenRaceAbilityBonuses(state.value)))
          scores[ab] = (scores[ab] ?? 0) + (amount ?? 0)
        return scores
      })(),
      classSkills: state.value.skills,
      abilityScoreChoices: abilityScoreChoicesPayload.value,
      choicePicks: choicePicksPayload.value,
      featurePicks: featurePicksPayload.value,
      // classSavingThrows retiré : les JS sont DÉRIVÉS du porteur de la classe principale (F3 tranche 2).
      // F5 : plus de `armorProficiencyKeys`/`weaponProficiencyKeys` — les maîtrises de base de
      // classe sont DÉRIVÉES côté serveur du porteur de classe (volet B), ces champs étaient
      // vestigiaux (acceptés puis ignorés par createCharacter). Le schéma les garde optionnels.
      customBackgroundSkills: isCustomBackground.value ? state.value.customBackgroundSkills : [],
      // Humain variant seulement : sans espèce liée, ni son commun, ni sa langue et sa compétence au choix ne sont dérivés.
      variantHumanSkill: isVariantHuman.value ? state.value.variantHumanSkill : null,
      selectedLanguages: isVariantHuman.value ? ['common', ...state.value.selectedLanguages] : [],
      spellIds: [...state.value.selectedCantrips, ...state.value.selectedSpells],
      // Grimoire : seuls les sorts préparés (et les sorts mineurs) le sont ; les autres restent dans le grimoire.
      preparedSpellIds: isGrimoire
        ? [...state.value.selectedCantrips, ...state.value.preparedSpells.filter(id => state.value.selectedSpells.includes(id))]
        : undefined,
      pactWeaponItemId,
      pactBoonCantripIds: pactBoon.value === 'tome' ? state.value.selectedPactBoonCantripIds : [],
      inventory,
      // Seuls les paliers où le joueur a choisi 'asi' (pas 'feat') sont envoyés.
      asiBonuses: asiLevelsForCharacter.value
        .filter(lvl => state.value.asiChoice[lvl] === 'asi')
        .flatMap(lvl =>
          Object.entries(state.value.asiBonuses[lvl] ?? {})
            .filter(([, amount]) => (amount ?? 0) > 0)
            .map(([ability, amount]) => ({
              classLevel: lvl,
              ability: ability as string,
              amount: amount as number,
            })),
        ),
      asiFeats: asiLevelsForCharacter.value
        .filter(lvl => state.value.asiChoice[lvl] === 'feat')
        .map(lvl => ({
          classLevel: lvl,
          featureId: state.value.asiFeats[lvl],
          choices: state.value.featChoices[state.value.asiFeats[lvl]] ?? null,
        }))
        .filter(f => f.featureId != null),
      bonusFeatureId: state.value.bonusFeatureId,
      bonusFeatChoices: state.value.bonusFeatureId != null
        ? (state.value.featChoices[state.value.bonusFeatureId] ?? null)
        : null,
      arcaneMysteria: Object.entries(state.value.arcaneMysteriumSpellIds)
        .map(([spellLevel, spellId]) => ({ spellLevel: Number(spellLevel), spellId })),
      bookOfAncientSecretsSpellIds: state.value.bookOfAncientSecretsSpellIds,
      ...(startingEquipment.value.po ? { po: startingEquipment.value.po } : {}),
    }

    const result = await $fetch<{ id: number }>('/api/character_sheets', {
      method: 'POST',
      body: payload,
    })

    await router.push(`/characters/${result.id}`)
    resetBuilder()
  } catch (e) {
    type ValidationIssue = { path?: PropertyKey[] }
    const error = e as { data?: { issues?: ValidationIssue[] }, cause?: { data?: { issues?: ValidationIssue[] } } } | null
    const issues = error?.data?.issues ?? error?.cause?.data?.issues
    if (issues?.length) {
      const fields = [...new Set(issues.map((i) => {
        const field = i.path?.[0]
        return field == null ? 'Champ inconnu' : FIELD_LABELS[String(field)] ?? String(field)
      }))]
      toast.add({
        title: 'Impossible de créer le personnage',
        description: `Champ(s) manquant(s) ou invalide(s) : ${fields.join(', ')}`,
        color: 'error',
        duration: 6000,
      })
    } else {
      toast.add({
        title: 'Erreur lors de la création',
        description: 'Une erreur inattendue s\'est produite.',
        color: 'error',
      })
    }
    console.error('[builder] Erreur création :', e)
    submitting.value = false
  }
}
</script>
