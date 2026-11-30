import type { ChoiceKind } from '~~/shared/rules/choices'
import type { ResolvedChoice } from '~~/shared/rules/resolve'

// A class or a feat may have several choices of these kinds: the feature that gives each one tells them apart.
const NAMED_KINDS: readonly ChoiceKind[] = ['class_options', 'origin_options', 'granted_spell']

export function useChoiceTitle() {
  const { details } = usePrivateDetails()
  return (choice: ResolvedChoice): string | undefined => {
    const owner = choice.ownerFeatureId === undefined ? undefined : details.value.choiceOwnerNames[choice.ownerFeatureId]
    return (NAMED_KINDS.includes(choice.kind) ? owner : undefined) ?? choiceTitle(choice)
  }
}
