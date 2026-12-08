import type { Catalog } from '~~/shared/rules/resolve'
import type { AvailableContent } from '~/utils/pruneDraft'

/** Keeps the draft of the builder in line with what its account may use. */
export function useDraftAccess() {
  const { state } = useCharacterBuilder()
  const { status, hasPrivateContent, loadAccess } = useContentAccess()
  const { t } = useI18n()
  const toast = useToast()

  // Extended content included: turning it off is not losing an access.
  const loadList = <T>(path: string): Promise<T> => $fetch<T>(
    hasPrivateContent.value ? `/api/private-catalog/${path}` : getPublicCatalogUrl(path),
    { query: { extended: '1', ruleset: state.value.ruleset } },
  ) as Promise<T>

  const checkDraft = async () => {
    let content: AvailableContent
    try {
      const [classes, species, backgrounds, feats, spells, items, { progressions }] = await Promise.all([
        loadList<AvailableContent['classes']>('classes'),
        loadList<AvailableContent['species']>('species'),
        loadList<AvailableContent['backgrounds']>('backgrounds'),
        loadList<AvailableContent['feats']>('feats'),
        loadList<AvailableContent['spells']>('spells'),
        loadList<AvailableContent['items']>('items'),
        loadList<Catalog>('progressions'),
      ])
      content = { classes, species, backgrounds, feats, spells, items, progressions }
    } catch {
      return // Without every list, a content that is missing may simply not be loaded.
    }
    if (pruneDraft(state.value, content)) toast.add({ title: t('private_content.draft_pruned'), color: 'warning' })
    state.value.hadPrivateContent = hasPrivateContent.value
  }

  const openDraft = async () => {
    await loadAccess()
    if (status.value !== 'ready') return
    if (state.value.hadPrivateContent) await checkDraft()
    if (hasPrivateContent.value) state.value.hadPrivateContent = true
  }

  const refreshAccess = async () => {
    const hadAccess = hasPrivateContent.value
    await loadAccess()
    if (status.value === 'ready' && hadAccess !== hasPrivateContent.value) await checkDraft()
  }

  return { openDraft, refreshAccess }
}
