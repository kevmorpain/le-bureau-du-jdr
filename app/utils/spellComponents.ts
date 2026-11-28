import { SpellComponent } from '~~/server/db/schema/spells'

export const SPELL_COMPONENT_KEYS = ['verbal', 'somatic', 'material'] as const
export type SpellComponentKey = typeof SPELL_COMPONENT_KEYS[number]

const COMPONENT_BY_KEY: Record<SpellComponentKey, SpellComponent> = {
  verbal: SpellComponent.Vocal,
  somatic: SpellComponent.Somatic,
  material: SpellComponent.Material,
}

export const hasSpellComponent = (components: readonly SpellComponent[], key: SpellComponentKey): boolean =>
  components.includes(COMPONENT_BY_KEY[key])

export const isCastableWithout = (components: readonly SpellComponent[], missing: readonly SpellComponentKey[]): boolean =>
  missing.every(key => !hasSpellComponent(components, key))
