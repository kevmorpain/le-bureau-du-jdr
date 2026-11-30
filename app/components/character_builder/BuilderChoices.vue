<template>
  <div class="space-y-3">
    <template
      v-for="choice in choices"
      :key="choice.progressionId"
    >
      <FeaturePickPicker
        v-if="isFeaturePickChoice(choice)"
        v-model="state.featurePicks[choice.progressionId]"
        :title="getChoiceTitle(choice) ?? $t('private_content.choice')"
        :count="choice.count"
        :options="choice.options"
        :owner-level="choice.classLevel"
        :unlock-level="choice.ownerLevelRequired"
        :accent="choiceAccent(choice)"
        :excluded-ids="featurePicksElsewhere(choice.progressionId)"
      />
      <p
        v-else-if="!choice.options.length"
        class="text-xs text-muted italic px-1"
      >
        {{ $t('private_content.no_option', { choice: getChoiceTitle(choice) ?? $t('private_content.choice') }) }}
      </p>
      <ChoicePointPicker
        v-else
        v-model="state.choicePicks[choice.progressionId]"
        :kind="choice.kind"
        :count="choice.count"
        :options="optionValuesOf(choice)"
        :owned="ownedFor(choice)"
        :title="getChoiceTitle(choice)"
      />
    </template>
  </div>
</template>

<script lang="ts" setup>
import { isFeaturePickChoice } from '~~/shared/rules/featurePicks'
import type { ResolvedChoice } from '~~/shared/rules/resolve'

defineProps<{ choices: ResolvedChoice[] }>()

const { state, featurePicksElsewhere, optionValuesOf, ownedFor } = useCharacterBuilder()
const getChoiceTitle = useChoiceTitle()
</script>
