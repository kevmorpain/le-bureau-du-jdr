-- Écart saisi à la main sur le maximum de PV : le maximum calculé reste lisible à côté. 0 = aucun écart.
ALTER TABLE `character_sheets` ADD COLUMN `hp_adjustment` integer DEFAULT 0 NOT NULL;
