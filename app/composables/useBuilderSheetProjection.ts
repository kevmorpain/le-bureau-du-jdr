import type { Effect } from '~~/server/db/schema/effects'
import type { SkillKey } from '~~/shared/rules/skills'
import { ABILITY_KEYS } from '~~/shared/rules/abilities'
import { useCharacterAbilities, type AbilitiesSheet } from './character/useCharacterAbilities'
import { resolveFeatEffects } from '~~/shared/rules/characterEffects'
import { maxHitPoints } from '~~/shared/rules/hitPoints'

type BuilderInvocation = { id: number, name: string, effects: Effect[] }

/**
 * Ce que la fiche créée affichera, calculé par SON calculateur (`useCharacterAbilities`) : l'état du
 * builder est projeté dans les canaux que le GET de la fiche lui fournit (ajouts de l'Humain variant,
 * effets d'espèce, de classe, d'historique, de dons, de manifestations et maîtrises choisies).
 */
export function useBuilderSheetProjection() {
  const {
    state,
    speciesEffects,
    classFeatureEffects,
    classDbId,
    backgroundSkills,
    variantHumanSkills,
    chosenValues,
    heldFeatIds,
    invocationPickIds,
    getFeatById,
    finalAbilities,
    profBonus,
    hpBase,
    SKILLS,
  } = useCharacterBuilder()
  const { classProficienciesFor } = useBuilderEntities(() => state.value.ruleset)

  const { data: invocations } = useFetch<BuilderInvocation[]>(useCatalogUrl('invocations'), {
    ...useSharedRequest(),
    query: useCatalogQuery(() => state.value.ruleset),
    default: () => [],
  })
  const selectedInvocations = computed<BuilderInvocation[]>(() => {
    const byId = new Map((invocations.value ?? []).map(i => [i.id, i]))
    return invocationPickIds.value
      .map(id => byId.get(id))
      .filter((i): i is BuilderInvocation => i != null)
  })

  // Les scores projetés sont déjà finaux (`finalAbilities` inclut espèce, ASI, dons et capacités de classe) : aucun
  // `ability_increase` ne doit être rejoué par le calculateur.
  const sheet = computed<AbilitiesSheet>(() => ({
    baseAbilityScores: ABILITY_KEYS
      .filter(ab => finalAbilities.value[ab] != null)
      .map(ab => ({ abilityId: ab, value: finalAbilities.value[ab]! })),
    proficiencyOverrides: variantHumanSkills.value.map(value => ({ proficiencyType: 'skill', value, action: 'grant' })),
  }))
  const withoutAbilityIncreases = (effects: Effect[]) => effects.filter(e => e.type !== 'ability_increase')
  const skillEffects = (skills: string[]): Effect[] =>
    skills.map(skill => ({ type: 'skill_proficiency', value: { skill: skill as SkillKey } }))
  const expertiseEffects = (skills: string[]): Effect[] =>
    skills.map(skill => ({ type: 'skill_expertise', value: { skill: skill as SkillKey } }))

  const abilities = useCharacterAbilities(sheet, {
    speciesEffects: computed(() => withoutAbilityIncreases(speciesEffects.value)),
    featureEffects: computed(() => withoutAbilityIncreases([
      ...classFeatureEffects.value,
      ...heldFeatIds.value.flatMap(id => resolveFeatEffects(getFeatById(id)?.effects ?? [], state.value.featChoices[id] ?? null)),
      ...selectedInvocations.value.flatMap(i => i.effects),
    ])),
    backgroundEffects: computed(() => skillEffects(backgroundSkills.value)),
    classSavingThrowEffects: computed(() => classProficienciesFor(classDbId.value).savingThrows),
    choiceEffects: computed(() => [
      ...skillEffects([...state.value.skills, ...chosenValues('skill')]),
      ...expertiseEffects(state.value.expertiseSkills),
    ]),
    asiEffects: computed(() => []),
    proficiencyBonus: profBonus,
  })

  const masteredSkills = computed(() => SKILLS
    .map(sk => ({
      ...sk,
      proficiency: abilities.getEffectiveProficiency(sk.key),
      modifier: abilities.getSkillModifier(sk.ability, sk.key),
    }))
    .filter(sk => sk.proficiency !== 'none'))

  // Ce que la fiche affichera : la part « dés » plus la CON et les bonus par niveau, ajoutés à la lecture.
  const maxHp = computed(() => hpBase.value == null
    ? null
    : maxHitPoints({
        hpBase: hpBase.value,
        totalLevel: state.value.level,
        conMod: abilities.abilityModifiers.value.con ?? 0,
        perLevelBonus: abilities.hpPerLevelBonus.value,
        exhaustionLevel: 0,
      }))

  return {
    masteredSkills,
    savingThrows: abilities.savingThrows,
    passivePerception: abilities.passivePerception,
    initiative: abilities.initiativeBonus,
    maxHp,
    selectedInvocations,
  }
}
