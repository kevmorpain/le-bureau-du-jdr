-- 0154 skipped the items whose fixed id was already taken by a custom item. No id here: SQLite picks a free one.
INSERT INTO items (name, item_type, properties, weight_g, cost_cp, lot_size, is_custom)
SELECT v.column1, 'equipment', v.column2, v.column3, v.column4, v.column5, 0
FROM (VALUES
  ('Flèche', '{"category":"Munition","ammunition_type":"arrow"}', 500, 100, 20),
  ('Carreau d''arbalète', '{"category":"Munition","ammunition_type":"bolt"}', 750, 100, 20),
  ('Bille de fronde', '{"category":"Munition","ammunition_type":"bullet"}', 750, 4, 20),
  ('Aiguille de sarbacane', '{"category":"Munition","ammunition_type":"needle"}', 500, 100, 50),
  ('Carquois', '{"category":"Conteneur"}', 500, 100, 1),
  ('Gourde (pleine)', '{"category":"Conteneur"}', 2500, 20, 1),
  ('Boite d''allume-feu', '{"category":"Outil"}', 500, 50, 1),
  ('Gamelle', '{"category":"Outil"}', 500, 20, 1),
  ('Pied-de-biche', '{"category":"Outil"}', 2500, 200, 1),
  ('Marteau', '{"category":"Outil"}', 1500, 100, 1),
  ('Piton', '{"category":"Outil"}', 125, 5, 1),
  ('Billes (sac de 1000)', '{"category":"Outil"}', 1000, 100, 1),
  ('Chaîne (3 m)', '{"category":"Outil"}', 5000, 500, 1),
  ('Cloche', '{"category":"Outil"}', 0, 100, 1)
) AS v
WHERE NOT EXISTS (
  SELECT 1 FROM items
  WHERE items.name = v.column1 AND items.item_type = 'equipment' AND items.is_custom = 0 AND items.pack_id IS NULL
);
--> statement-breakpoint
-- 0155 wrote, by id, the weight and cost of those items on the custom ones: undone where nobody edited them since.
UPDATE items SET weight_g = NULL, cost_cp = NULL, lot_size = 1
WHERE is_custom = 1 AND pack_id IS NULL AND updated_at < '2026-11-07'
AND (id, weight_g, cost_cp, lot_size) IN (VALUES
  (120, 500, 100, 20),
  (121, 750, 100, 20),
  (122, 750, 4, 20),
  (123, 500, 100, 50),
  (124, 500, 100, 1),
  (125, 2500, 20, 1),
  (126, 500, 50, 1),
  (127, 500, 20, 1),
  (128, 2500, 200, 1),
  (129, 1500, 100, 1),
  (130, 125, 5, 1),
  (131, 1000, 100, 1),
  (132, 5000, 500, 1),
  (133, 0, 100, 1)
);
