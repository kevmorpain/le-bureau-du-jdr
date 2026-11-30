import type { MaybeRefOrGetter } from 'vue'
import { ABILITY_KEYS, type AbilityKey } from '~~/shared/rules/abilities'
import { getMaxSpellLevel } from '~~/shared/rules/classSpellcasting'
import { abilityMod } from '~~/shared/rules/math'
import type { SpellRules } from '~~/shared/rules/spellRules'
import { evaluate, type Formula } from '~~/shared/utils/formula'

interface SpellPointCaster {
  rules: SpellRules | null
  formula: Formula | null | undefined
  abilities: Partial<Record<AbilityKey, number | null>>
  /** Current level, or the levels before and after a level-up. */
  levels: { level: number, classLevel: number, profBonus: number }[]
}

/** Empty for a class that casts with slots. */
export function useSpellPointStats(caster: MaybeRefOrGetter<SpellPointCaster>) {
  const { t } = useI18n()
  return computed(() => {
    const { rules, formula, abilities, levels } = toValue(caster)
    if (!rules?.points || !formula) return []
    const abilityMods = Object.fromEntries(ABILITY_KEYS.map(key => [`${key}_mod`, abilityMod(abilities[key] ?? 10)])) as Record<`${AbilityKey}_mod`, number>
    const formatChange = (values: number[]) => [...new Set(values)].join(' → ')
    return [
      { label: t('builder.spells.points'), value: formatChange(levels.map(({ level, classLevel, profBonus }) =>
        evaluate(formula, { level, class_level: classLevel, prof_bonus: profBonus, ...abilityMods }))) },
      { label: t('builder.spells.point_cost'), value: t('builder.spells.point_cost_value', { base: rules.points.costBase }) },
      { label: t('builder.spells.max_level'), value: formatChange(levels.map(({ classLevel }) => getMaxSpellLevel({ type: 'points', rules }, classLevel))) },
    ]
  })
}
