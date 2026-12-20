-- No id: custom items take the next free ids, so SQLite picks one.
-- Only on a database the item seed already filled: elsewhere, the seed adds the potions with its own ids.
INSERT INTO items (name, item_type, properties, description, source, rarity, requires_attunement, weight_g, cost_cp, lot_size, is_custom)
SELECT v.column1, 'equipment', '{"category":"Potion"}',
  'Lorsque vous buvez cette potion, vous regagnez ' || v.column3 || ' points de vie. Quelle que soit sa puissance, le liquide rouge de la potion se met à luire lorsqu''il est agité. Boire ou administrer une potion prend une action.',
  'core', v.column2, 0, v.column4, v.column5, 1, 0
FROM (VALUES
  ('Potion de guérison', 'common', '2d4 + 2', 250, 5000),
  ('Potion de guérison majeure', 'uncommon', '4d4 + 4', NULL, NULL),
  ('Potion de guérison supérieure', 'rare', '8d4 + 8', NULL, NULL),
  ('Potion de guérison suprême', 'very_rare', '10d4 + 20', NULL, NULL)
) AS v
WHERE NOT EXISTS (
  SELECT 1 FROM items
  WHERE items.name = v.column1 AND items.item_type = 'equipment' AND items.is_custom = 0 AND items.pack_id IS NULL
)
AND EXISTS (
  SELECT 1 FROM items
  WHERE items.name = 'Fragment de Féérie' AND items.is_custom = 0 AND items.pack_id IS NULL
);
