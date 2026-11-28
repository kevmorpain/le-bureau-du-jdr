import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { SHEET_THEMES } from '../../shared/rules/preferences'
import fr from '../../i18n/locales/fr.json'

const css = readFileSync('app/assets/css/ds.css', 'utf8')

const readTokens = (block: string) =>
  Object.fromEntries([...block.matchAll(/(--color-ds-[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value]))

const themes = Object.fromEntries(
  [...css.matchAll(/\[data-ds-theme='(\w+)'\]\s*\{([^}]*)\}/g)].map(([, name, block]) => [name, readTokens(block!)]),
)
const defaults = readTokens(css.match(/@theme static\s*\{([^}]*)\}/)![1]!)

describe('thèmes de fond', () => {
  it('chaque thème a son bloc de jetons et son nom, et aucun autre', () => {
    expect(Object.keys(themes)).toEqual([...SHEET_THEMES])
    expect(Object.keys(fr.sheet.settings.themes)).toEqual([...SHEET_THEMES])
  })

  it('chaque thème change le fond, les panneaux, les filets et les encres, jamais l\'or ni les couleurs de sens', () => {
    const tokens = ['bg', 'panel', 'panel-raised', 'line', 'ink', 'mute', 'faint'].map(name => `--color-ds-${name}`)
    for (const theme of SHEET_THEMES) expect(Object.keys(themes[theme]!)).toEqual(tokens)
  })

  it('le noir répète les jetons par défaut', () => {
    expect(defaults).toMatchObject(themes.black!)
  })
})
