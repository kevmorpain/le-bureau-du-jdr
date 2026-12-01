import { sql, type SQL } from 'drizzle-orm'
import type { Db } from '~~/server/utils/db'
import type { ContentSection } from '~~/shared/content-packs/pack'

/** `storeItems`: objects that a feature no longer creates. */
export type RemovableKind = ContentSection | 'choices' | 'storeItems'

const choiceCondition = (column: 'selected_subclass_id' | 'selected_lineage_id' | 'selected_spell_id' | 'progression_id', id: SQL) => sql`
  EXISTS (SELECT 1 FROM character_choices ch WHERE ch.character_sheet_id = cs.id AND ch.${sql.raw(column)} = ${id})`

// Features of a class, a species or a background are partly derived from it and stored nowhere on the sheet. Tagged
// ones are options: a sheet only has those it picked.
const featureCondition = (id: SQL) => sql`(
  EXISTS (SELECT 1 FROM character_features cf WHERE cf.character_sheet_id = cs.id AND cf.feature_id = ${id})
  OR EXISTS (SELECT 1 FROM character_inventory si WHERE si.character_sheet_id = cs.id AND si.store_feature_id = ${id})
  OR EXISTS (
    SELECT 1 FROM character_choices ch WHERE ch.character_sheet_id = cs.id
      AND (ch.selected_feature_id = ${id} OR ch.progression_id IN (SELECT pr.id FROM progression pr WHERE pr.feature_id = ${id}))
  )
  OR EXISTS (
    SELECT 1 FROM features uf JOIN character_classes cc
      ON cc.character_sheet_id = cs.id AND (cc.class_id = uf.class_id OR cc.subclass_id = uf.subclass_id)
    WHERE uf.id = ${id} AND uf.tag IS NULL AND cc.level >= COALESCE(uf.level_required, 1)
  )
  OR EXISTS (SELECT 1 FROM species_features sf WHERE sf.feature_id = ${id} AND sf.species_id = cs.species_id)
  OR EXISTS (SELECT 1 FROM background_features bf WHERE bf.feature_id = ${id} AND bf.background_id = cs.background_id)
  OR EXISTS (
    SELECT 1 FROM features lf JOIN character_choices lc ON lc.selected_lineage_id = lf.lineage_id
    WHERE lf.id = ${id} AND lc.character_sheet_id = cs.id
  )
)`

// Spells that loadFreeCastSpells derives. Without a points table, every level up to the free cast counts as used: it
// protects more spells, never fewer.
const freeCastCondition = (id: SQL) => sql`EXISTS (
  SELECT 1 FROM spells fs
    JOIN character_classes fc ON fc.character_sheet_id = cs.id
    JOIN classes fcl ON fcl.id = fc.class_id AND fcl.ruleset = fs.ruleset
    JOIN features ff ON ff.class_id = fc.class_id AND ff.feature_type = 'class_feature' AND fc.level >= COALESCE(ff.level_required, 1)
  WHERE fs.id = ${id}
    AND fs.level <= json_extract(ff.meta, '$.freeCast.spellLevel')
    AND fs.level > COALESCE(json_extract(fcl.spell_rules, '$.points.maxSpellLevel[' || (fc.level - 1) || ']'), 0)
    AND (
      EXISTS (SELECT 1 FROM spell_classes fsc WHERE fsc.spell_id = fs.id AND fsc.class_id = fc.class_id AND fsc.ruleset = fcl.ruleset)
      OR (fc.level >= fcl.subclass_level AND EXISTS (
        SELECT 1 FROM spell_subclasses fss WHERE fss.spell_id = fs.id AND fss.subclass_id = fc.subclass_id
      ))
    )
)`

// Whether the sheet `cs` uses the row `id`. These conditions cover what a deletion would erase from the sheet, and what
// the sheet derives without storing it. One expression of `EXISTS`: D1 refuses more than 5 terms in a compound SELECT.
const USAGE_CONDITIONS: Record<RemovableKind, (id: SQL) => SQL> = {
  classes: id => sql`(
    EXISTS (SELECT 1 FROM character_classes cc WHERE cc.character_sheet_id = cs.id AND cc.class_id = ${id})
    OR EXISTS (SELECT 1 FROM character_spells sp WHERE sp.character_sheet_id = cs.id AND sp.class_id = ${id})
    OR EXISTS (SELECT 1 FROM character_ability_score_improvements ai WHERE ai.character_sheet_id = cs.id AND ai.class_id = ${id})
  )`,
  subclasses: id => sql`(
    EXISTS (SELECT 1 FROM character_classes cc WHERE cc.character_sheet_id = cs.id AND cc.subclass_id = ${id})
    OR ${choiceCondition('selected_subclass_id', id)}
  )`,
  species: id => sql`(cs.species_id = ${id})`,
  lineages: id => sql`(${choiceCondition('selected_lineage_id', id)})`,
  backgrounds: id => sql`(cs.background_id = ${id})`,
  rollTables: id => sql`EXISTS (SELECT 1 FROM features tf WHERE tf.roll_table_id = ${id} AND ${featureCondition(sql`tf.id`)})`,
  features: featureCondition,
  spells: id => sql`(
    cs.concentrating_spell_id = ${id}
    OR EXISTS (SELECT 1 FROM character_spells sp WHERE sp.character_sheet_id = cs.id AND sp.spell_id = ${id})
    OR ${choiceCondition('selected_spell_id', id)}
    OR EXISTS (
      SELECT 1 FROM character_features cf WHERE cf.character_sheet_id = cs.id AND json_extract(cf.choices, '$.spellId') = ${id}
    )
    OR EXISTS (
      SELECT 1 FROM json_each(cs.temporary_effects) te WHERE json_extract(te.value, '$.spellId') = ${id}
    )
    OR EXISTS (
      SELECT 1 FROM spells gs
        JOIN effects ge ON ge.type IN ('spell_grant', 'always_prepared_spell') AND json_extract(ge.value, '$.spellName') = gs.name
        JOIN feature_effects gfe ON gfe.effect_id = ge.id
        JOIN features gf ON gf.id = gfe.feature_id AND gf.pack_id = gs.pack_id
      WHERE gs.id = ${id} AND ${featureCondition(sql`gf.id`)}
    )
    OR ${freeCastCondition(id)}
  )`,
  items: id => sql`(
    EXISTS (SELECT 1 FROM character_inventory ci WHERE ci.character_sheet_id = cs.id AND ci.item_id = ${id})
  )`,
  choices: id => sql`(${choiceCondition('progression_id', id)})`,
  storeItems: id => sql`EXISTS (
    SELECT 1 FROM character_inventory ci WHERE ci.character_sheet_id = cs.id AND ci.item_id = ${id} AND ci.store_feature_id IS NOT NULL
  )`,
}

// The ids travel in one JSON parameter: a list would pass the 100 parameters of D1.
const usedBySheet = (kind: RemovableKind, ids: readonly number[]): SQL => sql`
  FROM json_each(${JSON.stringify(ids)}) removed JOIN character_sheets cs ON ${USAGE_CONDITIONS[kind](sql`removed.value`)}`

/** True when a sheet uses at least one of these rows. */
export const isAnyUsed = (kind: RemovableKind, ids: readonly number[]): SQL =>
  sql`EXISTS (SELECT 1 ${usedBySheet(kind, ids)})`

/** Number of sheets that use each row, without the unused ones. */
export async function countSheetsUsing(db: Db, kind: RemovableKind, ids: readonly number[]): Promise<Map<number, number>> {
  if (!ids.length) return new Map()
  const rows = await db.all<{ id: number, sheets: number }>(
    sql`SELECT removed.value AS id, COUNT(DISTINCT cs.id) AS sheets ${usedBySheet(kind, ids)} GROUP BY removed.value`,
  )
  return new Map(rows.map(row => [Number(row.id), Number(row.sheets)]))
}
