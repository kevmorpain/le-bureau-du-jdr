<template>
  <div>
    <div class="flex items-center gap-3 mb-6">
      <span class="text-4xl">📜</span>
      <div>
        <h2 class="text-xl font-bold text-(--ui-text)">
          Description
        </h2>
        <p class="text-sm text-muted mt-0.5">
          Donnez vie à votre personnage avec un nom, une histoire et une vision du monde.
        </p>
      </div>
    </div>

    <div class="mb-6">
      <label class="block text-xs font-bold uppercase tracking-widest text-muted mb-2">Nom</label>
      <input
        v-model="state.name"
        type="text"
        placeholder="Entrez le nom de votre personnage…"
        class="w-full px-4 py-2.5 rounded-xl border text-lg font-bold text-(--ui-text) bg-(--ui-bg-elevated) focus:outline-none transition-colors"
        :class="state.name ? 'border-amber-500/50' : 'border-(--ui-border)'"
      >
    </div>

    <div class="mb-6">
      <p class="text-xs font-bold uppercase tracking-widest text-muted mb-3">
        Alignement
      </p>
      <div class="grid grid-cols-3 gap-2">
        <button
          v-for="al in ALIGNMENTS"
          :key="al.id"
          type="button"
          class="text-left rounded-xl border p-3 transition-colors cursor-pointer"
          :class="state.alignment === al.id
            ? 'border-amber-500 bg-amber-500/10'
            : 'border-(--ui-border) bg-(--ui-bg-elevated) hover:border-amber-500/40'"
          @click="state.alignment = al.id"
        >
          <div
            class="font-black font-mono text-base mb-0.5"
            :class="state.alignment === al.id ? 'text-amber-400' : 'text-(--ui-text)'"
          >
            {{ al.short }}
          </div>
          <div class="font-semibold text-xs text-(--ui-text)">
            {{ al.name }}
          </div>
          <div class="text-xs text-muted mt-0.5 leading-snug">
            {{ al.description }}
          </div>
        </button>
      </div>
    </div>

    <div>
      <p class="text-xs font-bold uppercase tracking-widest text-muted mb-3">
        Traits de personnalité
      </p>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <TraitField
          v-for="field in traitFields"
          :key="field.key"
          :label="field.label"
          :placeholder="field.placeholder"
          :model-value="state[field.key as TraitKey]"
          :suggestions="backgroundData?.suggestions[field.key as keyof typeof backgroundData.suggestions] ?? []"
          @update:model-value="state[field.key as TraitKey] = $event"
        />
      </div>
    </div>

    <div class="mt-6">
      <button
        type="button"
        class="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-muted hover:text-(--ui-text) transition-colors cursor-pointer"
        @click="detailsOpen = !detailsOpen"
      >
        <span>{{ detailsOpen ? '▾' : '▸' }}</span>
        <span>Apparence & histoire</span>
        <span class="text-amber-400/70 normal-case tracking-normal font-medium">facultatif</span>
      </button>

      <div
        v-if="detailsOpen"
        class="mt-3 space-y-4"
      >
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div
            v-for="field in appearanceFields"
            :key="field.key"
          >
            <label class="block text-xs font-bold uppercase tracking-widest text-muted mb-1.5">{{ field.label }}</label>
            <input
              v-model="state[field.key]"
              type="text"
              :placeholder="field.placeholder"
              class="w-full px-3 py-2 rounded-lg border border-(--ui-border) bg-(--ui-bg-elevated) text-xs text-(--ui-text) placeholder-muted focus:border-amber-500/50 focus:outline-none"
            >
          </div>
        </div>

        <div>
          <label class="block text-xs font-bold uppercase tracking-widest text-muted mb-1.5">Portrait (URL)</label>
          <input
            v-model="state.portraitUrl"
            type="url"
            placeholder="https://…"
            class="w-full px-3 py-2 rounded-lg border border-(--ui-border) bg-(--ui-bg-elevated) text-xs text-(--ui-text) placeholder-muted focus:border-amber-500/50 focus:outline-none"
          >
        </div>

        <div
          v-for="field in storyFields"
          :key="field.key"
        >
          <label class="block text-xs font-bold uppercase tracking-widest text-muted mb-1.5">{{ field.label }}</label>
          <textarea
            v-model="state[field.key]"
            :rows="field.rows"
            :placeholder="field.placeholder"
            class="w-full px-3 py-2 rounded-lg border border-(--ui-border) bg-(--ui-bg-elevated) text-xs text-(--ui-text) placeholder-muted focus:border-amber-500/50 focus:outline-none resize-none leading-relaxed"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
type TraitKey = 'personality' | 'ideals' | 'bonds' | 'flaws'
type AppearanceKey = 'age' | 'height' | 'weight' | 'eyes' | 'hair' | 'skin' | 'deity'
type StoryKey = 'backstory' | 'allies'

const {
  state,
  backgroundData,
  ALIGNMENTS,
} = useCharacterBuilder()

const traitFields: { key: TraitKey, label: string, placeholder: string }[] = [
  { key: 'personality', label: 'Personnalité', placeholder: 'Je suis…' },
  { key: 'ideals', label: 'Idéaux', placeholder: 'Je crois que…' },
  { key: 'bonds', label: 'Liens', placeholder: 'Je tiens à…' },
  { key: 'flaws', label: 'Défauts', placeholder: 'Mon point faible…' },
]

const detailsOpen = ref(false)

const appearanceFields: { key: AppearanceKey, label: string, placeholder: string }[] = [
  { key: 'age', label: 'Âge', placeholder: '27 ans' },
  { key: 'height', label: 'Taille', placeholder: '1,75 m' },
  { key: 'weight', label: 'Poids', placeholder: '68 kg' },
  { key: 'eyes', label: 'Yeux', placeholder: 'Verts' },
  { key: 'hair', label: 'Cheveux', placeholder: 'Bruns' },
  { key: 'skin', label: 'Peau', placeholder: 'Hâlée' },
  { key: 'deity', label: 'Divinité', placeholder: 'Tyr' },
]

const storyFields: { key: StoryKey, label: string, placeholder: string, rows: number }[] = [
  { key: 'backstory', label: 'Histoire du personnage', placeholder: 'D\'où vient-il ? Qu\'est-ce qui l\'a mis sur la route ?', rows: 5 },
  { key: 'allies', label: 'Alliés & organisations', placeholder: 'Factions, mentors, contacts, dettes…', rows: 3 },
]
</script>
