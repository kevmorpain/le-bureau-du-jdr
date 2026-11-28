import { z } from 'zod'

export const SHEET_THEMES = ['black', 'plum', 'fir', 'midnight', 'burgundy'] as const

export type SheetTheme = typeof SHEET_THEMES[number]

interface SwitchPreference { default: boolean, label: string, description: string }
interface ChoicePreference { default: string, options: readonly [string, ...string[]] }

// Ensemble canonique des préférences (D18) : le type et le Zod en dérivent, un nouveau réglage est une clé de plus, pas une migration.
export const PREFERENCES = {
  diceRolls: {
    default: true,
    label: 'Lancer les dés dans l\'application',
    description: 'Désactivé, la fiche n\'affiche que les modificateurs : vous lancez vos dés à la table et saisissez le résultat quand la fiche en a besoin.',
  },
  ammunition: {
    default: false,
    label: 'Décompter les munitions',
    description: 'Chaque attaque avec une arme à munitions en consomme une, et l\'arme ne tire plus sans. Désactivé, les munitions restent à l\'inventaire sans être décomptées.',
  },
  encumbrance: {
    default: false,
    label: 'Appliquer l\'encombrement',
    description: 'Variante facultative : au-delà de 2,5 fois la Force en kilogrammes la vitesse baisse de 3 m, au-delà de 5 fois de 6 m avec un désavantage aux jets de Force, de Dextérité et de Constitution, et la colonne Force des armures est ignorée. Désactivé, le poids porté s\'affiche sans effet.',
  },
  newSheet: {
    default: false,
    label: 'Utiliser la nouvelle fiche',
    description: 'Le temps de la refonte, l\'ancienne fiche reste disponible. Désactivé, la fiche s\'ouvre dans l\'ancien design.',
  },
  theme: {
    default: 'black',
    options: SHEET_THEMES,
  },
} as const satisfies Record<string, SwitchPreference | ChoicePreference>

export type PreferenceKey = keyof typeof PREFERENCES

export type PreferenceValue<K extends PreferenceKey>
  = typeof PREFERENCES[K] extends { options: readonly (infer Option)[] } ? Option : boolean

export type SwitchPreferenceKey = { [K in PreferenceKey]: PreferenceValue<K> extends boolean ? K : never }[PreferenceKey]

export const PREFERENCE_KEYS = Object.keys(PREFERENCES) as PreferenceKey[]

export const SWITCH_PREFERENCE_KEYS = PREFERENCE_KEYS.filter(
  (key): key is SwitchPreferenceKey => !('options' in PREFERENCES[key]),
)

// Clé absente : la fiche n'a pas tranché, elle hérite du compte.
export type Preferences = { [K in PreferenceKey]?: PreferenceValue<K> }

export type ResolvedPreferences = { [K in PreferenceKey]: PreferenceValue<K> }

const valueSchema = (preference: SwitchPreference | ChoicePreference) =>
  'options' in preference ? z.enum(preference.options) : z.boolean()

export const preferencesSchema = z.object(
  Object.fromEntries(PREFERENCE_KEYS.map(key => [key, valueSchema(PREFERENCES[key]).optional()])) as unknown as
  { [K in PreferenceKey]: z.ZodOptional<z.ZodType<PreferenceValue<K>>> },
)

type Layer = Preferences | null | undefined

// Héritage live `fiche ?? compte ?? défaut codé` : un défaut de compte modifié se propage aux fiches qui n'ont rien tranché.
export const resolvePreferences = (sheet: Layer, account: Layer): ResolvedPreferences =>
  Object.fromEntries(
    PREFERENCE_KEYS.map(key => [key, sheet?.[key] ?? account?.[key] ?? PREFERENCES[key].default]),
  ) as ResolvedPreferences
