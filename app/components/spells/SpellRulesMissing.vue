<template>
  <UAlert
    color="warning"
    variant="subtle"
    :title="$t('spell_rules.missing.title')"
    :description="$t('spell_rules.missing.description')"
    :actions="[{ label: $t('spell_rules.missing.reload'), color: 'neutral', variant: 'outline', onClick: handleReload }]"
  />
</template>

<script lang="ts" setup>
const handleReload = () => window.location.reload()
</script>
