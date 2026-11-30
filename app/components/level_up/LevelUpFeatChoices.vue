<template>
  <div
    v-if="featOptionChoices.length || featPickChoices.length"
    class="mt-6 space-y-3"
  >
    <p class="text-xs font-bold uppercase tracking-widest text-muted">
      {{ $t('level_up.feat_options') }}
    </p>
    <FeaturePickPicker
      v-for="choice in featOptionChoices"
      :key="choice.progressionId"
      v-model="state.featurePicks[choice.progressionId]"
      v-model:replaced="state.featureReplacements[choice.progressionId]"
      :title="getChoiceTitle(choice) ?? $t('private_content.choice')"
      :count="choice.count"
      :options="choice.options"
      :owner-level="choice.classLevel"
      :unlock-level="choice.ownerLevelRequired"
      :accent="choiceAccent(choice)"
      :replaceable-ids="replaceableIdsOf(choice)"
      :excluded-ids="featurePicksUnavailable(choice.progressionId)"
    />
    <template
      v-for="choice in featPickChoices"
      :key="choice.progressionId"
    >
      <ChoicePointPicker
        v-if="choice.options.length"
        v-model="state.choicePicks[choice.progressionId]"
        :kind="choice.kind"
        :count="choice.count"
        :options="choice.options.map(optionPickValue).filter((value): value is string | number => value != null)"
        :title="getChoiceTitle(choice)"
      />
      <p
        v-else
        class="text-xs text-muted italic px-1"
      >
        {{ $t('private_content.no_option', { choice: getChoiceTitle(choice) ?? $t('private_content.choice') }) }}
      </p>
    </template>
  </div>
</template>

<script lang="ts" setup>
import { optionPickValue } from '~~/shared/rules/resolve'

const { state, featOptionChoices, featPickChoices, replaceableIdsOf, featurePicksUnavailable } = useLevelUp(injectLevelUpSheet())
const getChoiceTitle = useChoiceTitle()
</script>
