<template>
  <UModal
    v-model:open="open"
    :title="title"
    :description="description"
    :dismissible="dismissible"
    :close="false"
    :ui="{
      overlay: 'bg-black/70',
      content: `bg-transparent ring-0 shadow-none rounded-none divide-y-0 ${WIDTH[width]} ${PHONE_FULLSCREEN}`,
    }"
  >
    <template #content="{ close }">
      <DsWindowLayout
        :title="title"
        :closable="dismissible"
        @close="close"
      >
        <template
          v-if="$slots.modes"
          #modes
        >
          <slot name="modes" />
        </template>
        <slot :close="close" />
        <template
          v-if="$slots.footer"
          #footer
        >
          <slot
            name="footer"
            :close="close"
          />
        </template>
      </DsWindowLayout>
    </template>
  </UModal>
</template>

<script lang="ts" setup>
const { title, description, dismissible = true, width = 'md' } = defineProps<{
  title: string
  description?: string
  dismissible?: boolean
  width?: 'md' | 'lg' | 'xl'
}>()

defineSlots<{
  default?: (props: { close: () => void }) => unknown
  modes?: () => unknown
  footer?: (props: { close: () => void }) => unknown
}>()

const open = defineModel<boolean>('open', { default: false })

// Nuxt UI se règle par classes Tailwind : elles doivent figurer en entier dans le source.
const WIDTH = { md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-5xl' }
// max-md matches the sheet's phone breakpoint (under 768px).
const PHONE_FULLSCREEN = 'max-md:inset-0 max-md:w-full max-md:max-w-none max-md:h-dvh max-md:max-h-none max-md:translate-x-0 max-md:translate-y-0'
</script>
