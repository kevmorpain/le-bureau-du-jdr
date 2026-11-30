import type { MaybeRefOrGetter } from 'vue'
import { BACKGROUNDS, CLASSES, RACES } from '~/data/character-builder'
import type { Ruleset } from '~~/shared/rules/ruleset'

/** Cards of the wizards: the public ones, then those that the private catalog adds. */
export function useContentCards(ruleset: MaybeRefOrGetter<Ruleset>) {
  // Not `useI18n`, which only works in a `setup`.
  const { t } = useNuxtApp().$i18n
  const { classes, species, backgrounds } = useBuilderEntities(ruleset)
  const { details, areDetailsReady } = usePrivateDetails()

  const classLabels = computed(() => ({ role: t('private_content.badge'), subclass: t('private_content.subclass') }))
  const isPrivate = ({ packId }: { packId?: number | null }) => packId != null

  const classCards = computed<ClassCard[]>(() => [
    ...CLASSES,
    ...(classes.value ?? []).filter(isPrivate).map(row =>
      createClassCard(row, details.value.classes.find(cls => cls.id === row.id), classLabels.value)),
  ])
  const raceCards = computed<RaceCard[]>(() => [
    ...RACES,
    ...(species.value ?? []).filter(isPrivate).flatMap((row) => {
      const found = details.value.species.find(({ id }) => id === row.id)
      return found ? [createRaceCard(row, found)] : []
    }),
  ])
  const backgroundCards = computed<BackgroundCard[]>(() => [
    ...BACKGROUNDS,
    // Its proficiencies are in the details: without them, the card would say that it gives none.
    ...(areDetailsReady.value ? backgrounds.value ?? [] : []).filter(isPrivate).map(row =>
      createBackgroundCard(row, details.value.backgrounds.find(({ id }) => id === row.id))),
  ])

  return { classCards, raceCards, backgroundCards, classLabels, details, areDetailsReady }
}
