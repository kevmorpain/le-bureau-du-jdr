<template>
  <div
    role="radiogroup"
    :aria-label="label"
    class="themes"
  >
    <button
      v-for="(option, index) in options"
      :key="option.value"
      ref="buttons"
      type="button"
      role="radio"
      :aria-checked="option.value === model"
      :tabindex="getTabindex(option.value, index)"
      class="theme"
      :class="{ 'theme--on': option.value === model }"
      @click="model = option.value"
      @keydown="handleKeydown($event, index)"
    >
      <span class="ds-bevel ds-shape-card theme__edge">
        <span
          class="ds-fill theme__preview"
          :data-ds-theme="option.theme"
        >
          <span class="theme__panel" />
          <span class="theme__panel theme__panel--raised" />
        </span>
      </span>
      <span class="theme__label">{{ option.label }}</span>
    </button>
  </div>
</template>

<script lang="ts" setup generic="T extends string">
import type { SheetTheme } from '~~/shared/rules/preferences'

export interface DsThemeOption<V> { value: V, theme: SheetTheme, label: string }

const { options, label } = defineProps<{ options: DsThemeOption<T>[], label: string }>()
const model = defineModel<T>()
const buttons = useTemplateRef<HTMLButtonElement[]>('buttons')

const { getTabindex, handleKeydown } = useRadioKeyboard<T>({
  values: () => options.map(option => option.value),
  model,
  buttons,
})
</script>

<style scoped>
.themes {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(64px, 1fr));
  gap: 8px;
}

.theme {
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: center;
  font-size: 11.5px;
  font-weight: 700;
  line-height: 1.25;
  color: var(--color-ds-mute);
  text-align: center;
  cursor: pointer;
}

/* The settings keep the labels of their segmented bars on one line; under a thumbnail, they have to wrap. */
.theme__label { white-space: normal; }

.theme:hover,
.theme--on { color: var(--color-ds-ink); }
.theme:focus-visible { outline: 2px solid var(--color-ds-gold-hi); outline-offset: 2px; }

.theme__edge {
  --ds-cut: var(--ds-cut-step);
  --ds-edge-color: var(--color-ds-line);
  width: 100%;
  height: 48px;
}

.theme--on .theme__edge {
  --ds-edge: 2px;
  --ds-edge-color: var(--color-ds-gold);
}

/* `--ds-fill` is resolved by the edge, in the theme of the page: the preview has to read its own background. */
.theme__edge > .theme__preview {
  display: flex;
  flex-direction: column;
  gap: 5px;
  height: 100%;
  padding: 7px;
  background: var(--color-ds-bg);
}

.theme__panel {
  flex: 1;
  background: var(--color-ds-panel);
  border-top: 1px solid var(--color-ds-gold);
}

.theme__panel--raised { background: var(--color-ds-panel-raised); }

@media (max-width: 767px) {
  .themes {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px 10px;
  }
}
</style>
