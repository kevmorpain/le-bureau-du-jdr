<template>
  <DsModal
    v-model:open="open"
    :title="$t('ds.concentration')"
    :description="$t('sheet.concentration.save_rule')"
  >
    <template v-if="isConcentrating">
      <div class="current">
        <span class="current__name">{{ concentrationName }}</span>
        <span class="hint">{{ $t('sheet.concentration.save_rule') }}</span>
      </div>
      <p class="hint">
        {{ $t('sheet.concentration.break_hint') }}
      </p>
    </template>
    <template v-else>
      <template v-if="concentrationSpells.length">
        <DsRibbon :label="$t('sheet.concentration.sheet_spells')" />
        <div
          v-for="cs in concentrationSpells"
          :key="cs.spellId"
          class="spell"
        >
          <b>{{ cs.spell.name }}</b>
          <DsLinkButton
            :label="$t('sheet.concentration.start')"
            :aria-label="$t('sheet.concentration.start_on', { name: cs.spell.name })"
            @click="handleStartSpell(cs.spell)"
          />
        </div>
        <p class="hint">
          {{ $t('sheet.concentration.no_slot_spent') }}
        </p>
      </template>
      <DsRibbon :label="$t('sheet.concentration.other')" />
      <form
        class="other"
        @submit.prevent="handleStartFree"
      >
        <DsTextField
          v-model="label"
          :label="$t('sheet.concentration.other_label')"
          :placeholder="$t('sheet.concentration.other_label')"
          :maxlength="100"
          width="full"
        />
        <DsButton
          type="submit"
          variant="secondary"
          :label="$t('sheet.concentration.start')"
          :disabled="!label.trim()"
        />
      </form>
    </template>

    <template
      v-if="isConcentrating"
      #footer="{ close }"
    >
      <DsLinkButton
        :label="$t('sheet.concentration.keep')"
        @click="close"
      />
      <DsButton
        variant="danger"
        :label="$t('sheet.concentration.break')"
        @click="handleBreak(close)"
      />
    </template>
  </DsModal>
</template>

<script lang="ts" setup>
const characterSheet = defineModel<CharacterSheet>('characterSheet', { required: true })
const open = defineModel<boolean>('open', { default: false })

const { isConcentrating, concentrationName, setConcentration, setFreeConcentration, activateSpell, characterSpells } = useCharacterSheet(characterSheet)

const label = ref('')
watch(open, () => {
  label.value = ''
})

const concentrationSpells = computed(() => (characterSpells.value ?? []).filter(cs => cs.spell.concentration))

const handleStartSpell = (spell: Parameters<typeof activateSpell>[0]) => {
  activateSpell(spell)
  open.value = false
}

const handleStartFree = () => {
  if (!label.value.trim()) return
  setFreeConcentration(label.value)
  open.value = false
}

const handleBreak = (close: () => void) => {
  setConcentration(null)
  close()
}
</script>

<style scoped>
.hint {
  font-size: 12px;
  color: var(--color-ds-mute);
}

.current,
.spell {
  display: flex;
  padding: 10px 12px;
  background: var(--color-ds-panel-raised);
}

.current {
  flex-direction: column;
  gap: 4px;
}

.current__name {
  font-family: var(--font-bodoni);
  font-size: 21px;
  font-weight: 700;
}

.spell {
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 13px;
}

.other {
  display: flex;
  align-items: center;
  gap: 8px;
}
</style>
