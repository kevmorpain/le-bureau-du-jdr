UPDATE `features` SET
  `max_uses_formula` = '{"op":"fixed","value":1}',
  `recharge_type` = 'long_rest',
  `description` = 'Une nouvelle page apparaît dans votre Livre des Ombres. Si vous le lui permettez, une créature peut y inscrire son nom par une action ; la page accueille au plus autant de noms que votre bonus de maîtrise. Une créature inscrite qui tombe à 0 point de vie sans être tuée sur le coup en garde 1 à la place. Cette protection ne joue qu''une fois : plus aucune créature n''en profite avant la fin de votre prochain repos long. Par une action, vous pouvez effacer un nom de la page en le touchant.'
WHERE `pack_id` IS NULL AND `ruleset` = '5' AND `feature_type` = 'eldritch_invocation' AND `name` = 'Don des protecteurs';
