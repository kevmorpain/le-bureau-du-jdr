import type { MaybeRefOrGetter } from 'vue'
import type { Ruleset } from '~~/shared/rules/ruleset'
import { matchesSearch } from '~~/shared/utils/search'

export type CatalogSpell = Spell & { school?: { name: string } | null, packId?: number | null }

interface SearchOptions {
  /** Public by default. */
  url?: MaybeRefOrGetter<string>
  /** Query of the list that a value of the class filter stands for; by default, the value is the name of a public class. */
  getListQuery?: (list: string) => Record<string, unknown>
}

export const useSpellCatalogSearch = (
  ruleset: MaybeRefOrGetter<Ruleset>,
  { url = getPublicCatalogUrl('spells'), getListQuery = className => ({ className }) }: SearchOptions = {},
) => {
  const catalogQuery = useCatalogQuery(ruleset)
  const { data: spells, pending } = useFetch<CatalogSpell[]>(() => toValue(url), { query: catalogQuery })

  const query = ref('')
  const levels = ref<number[]>([])
  const schools = ref<string[]>([])
  const classNames = ref<string[]>([])
  const isRitualOnly = ref(false)

  // The catalogue lists a class's spells one class at a time: each list is fetched once, then kept for this URL and query.
  const spellIdsByList = ref(new Map<string, Set<number>>())
  const selectedLists = computed(() => classNames.value.map((list) => {
    const listQuery = { ...catalogQuery.value, ...getListQuery(list) }
    return { url: toValue(url), query: listQuery, key: `${toValue(url)}:${JSON.stringify(listQuery)}` }
  }))
  watch(selectedLists, async (lists) => {
    for (const { url: listUrl, query: listQuery, key } of lists) {
      if (spellIdsByList.value.has(key)) continue
      const listed: CatalogSpell[] = await $fetch(listUrl, { query: listQuery })
      spellIdsByList.value = new Map(spellIdsByList.value).set(key, new Set(listed.map(spell => spell.id)))
    }
  }, { immediate: true })

  const isClassListLoading = computed(() => selectedLists.value.some(({ key }) => !spellIdsByList.value.has(key)))

  const filteredSpells = computed(() => (spells.value ?? []).filter(spell =>
    matchesSearch(spell.name, query.value)
    && (!levels.value.length || levels.value.includes(spell.level))
    && (!schools.value.length || schools.value.includes(spell.school?.name ?? ''))
    && (!isRitualOnly.value || spell.ritual)
    && (!selectedLists.value.length || selectedLists.value.some(({ key }) => spellIdsByList.value.get(key)?.has(spell.id)))))

  const reset = (defaultClassNames: string[] = []) => {
    query.value = ''
    levels.value = []
    schools.value = []
    isRitualOnly.value = false
    classNames.value = defaultClassNames
  }

  return { spells, pending, query, levels, schools, classNames, isRitualOnly, filteredSpells, isClassListLoading, reset }
}
