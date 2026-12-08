<template>
  <DsSheet
    v-model:open="open"
    :title="$t('sheet.character.skills')"
  >
    <SheetSkillList
      :character-sheet="characterSheet"
      @roll="open = false"
    />
  </DsSheet>
</template>

<script lang="ts" setup>
const { characterSheet } = defineProps<{ characterSheet: CharacterSheet }>()

const open = defineModel<boolean>('open', { default: false })
</script>
