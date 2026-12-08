<template>
  <div v-if="lines.length">
    <div
      v-for="line in lines"
      :key="line.key"
    >
      <p
        v-if="line.label"
        class="text-xs text-muted"
      >
        {{ line.label }}
      </p>

      <p
        v-if="isSpellbook && line.rangeText"
        class="text-2xl"
      >
        {{ line.rangeText }}
      </p>

      <p
        :class="[
          `text-${line.damageType}`,
          {
            'text-2xl': !isSpellbook,
            'text-lg': isSpellbook,
          },
        ]"
      >
        {{ line.dieText }}
      </p>
    </div>
  </div>
  <p
    v-else
    class="text-sm text-muted italic"
  >
    Dégâts non disponibles au niveau actuel
  </p>
</template>

<script lang="ts" setup>
import { baseCastLevels, diceRange, resolveDamageDie } from '~~/shared/rules/spellScaling'

const props = defineProps<{
  spell: Spell
}>()

type DamageEntry = NonNullable<Spell['damages']>[number]

const { t } = useI18n()

const isSpellbook = inject<boolean>('isSpellbook', false)
const { characterLevel, spellcastingModifier } = useSpellLens()

// Sort lancé SANS montée en puissance : la progression par emplacement est rendue à part, par
// `UpcastSection` (l'encart « Aux niveaux supérieurs ») et à l'endroit où l'emplacement se choisit.
const levels = computed(() => baseCastLevels(props.spell, characterLevel.value))

const bonusForEntry = (entry: DamageEntry): number =>
  entry.isSpellcastingModifierAdded ? spellcastingModifier.value ?? 0 : 0

type Line = { key: string, label?: string, damageType: string, dieText: string, rangeText: string }

const lines = computed<Line[]>(() => {
  const damages = props.spell.damages ?? []
  const result: Line[] = []

  for (const [i, entry] of damages.entries()) {
    const die = resolveDamageDie(entry, levels.value)
    if (!die) continue

    const bonus = bonusForEntry(entry)

    let dieText = die
    if (bonus !== 0) dieText += isSpellbook ? ` ${formatModifier(bonus)}` : ' + mod'
    if (!isSpellbook) {
      const count = isNumeric(die) ? Number(die) : 0
      dieText += ` ${t(`damage_types.${entry.damage_type}`, count)}`
    }

    let rangeText = ''
    if (isSpellbook) {
      const range = diceRange(die, bonus)
      if (range) {
        const { min, max } = range
        rangeText = `${min}${min !== max ? `~${max}` : ''} ${t(`damage_types.${entry.damage_type}`, Math.max(min, max))}`
      }
    }

    result.push({
      key: `${entry.damage_type}-${i}`,
      label: entry.label,
      damageType: entry.damage_type,
      dieText,
      rangeText,
    })
  }

  return result
})
</script>
