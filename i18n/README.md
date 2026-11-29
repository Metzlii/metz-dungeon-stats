# Translations

Metz Dungeon Stats shows its own words in the game's language (the eight the game ships, plus English). The
game's nouns (items, abilities, monsters, places, skills) are not here: the script asks the game for them.

- `en-keys.json`: every English string the script translates. A key may hold `{placeholders}`.
- `<lang>.json`: English string -> translation. A missing or empty entry shows in English. (`merge-locales.mjs` folds them into `locales.json`: the English stored once and each language as its translations in the same order.)
- `locales.json`: what the script reads, as its `@resource mdsLocales` from jsDelivr, pinned to a commit. Generated; never edit by hand.
- `game-terms.json`: the game's own words for the few game terms our strings use (Loot & XP Log, Bloom, the
  Combat menu and Battle tab), from `node pull-game-terms.mjs`. Use them when a string mentions those.

To change a translation, edit `<lang>.json`, then run `node merge-locales.mjs` from this folder: it checks every
placeholder (a mismatch stays English and is reported) and writes `locales.json`. Commit it, then run
`node pin-locales.mjs` so the script's `@resource` points at that commit, and push before anyone installs the script
(Tampermonkey fetches the file from GitHub through jsDelivr at install). `node pin-locales.mjs --check` says whether
the pin is current.

To add a string: wrap it in `t("…")` where the code builds a line from parts, or leave plain text in the panel's
markup (the panel translates whole text nodes). Add the English to `en-keys.json` and its translation to each file.
