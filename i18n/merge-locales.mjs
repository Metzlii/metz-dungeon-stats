// Fold the translators' files into the userscript's locale block, checked:
//   - every key must be one of en-keys.json (a stray key is reported and dropped);
//   - every {placeholder} of the key must be in the translation, and no other (else the string stays English);
//   - empty or identical-to-English translations are left out (English is the fallback anyway).
// Writes i18n/locales.json (the script's @resource mdsLocales); then pin it with i18n/pin-locales.mjs.
//   node merge-locales.mjs [--dry]
import fs from "node:fs";
const DIR = new URL("./", import.meta.url);
const LANGS = ["es", "fr", "ja", "ko", "pt", "ru", "zh", "zh-Hant"];
const keys = JSON.parse(fs.readFileSync(new URL("en-keys.json", DIR), "utf8"));
const keySet = new Set(keys);
const ph = s => (s.match(/\{[a-z0-9_]+\}/gi) || []).sort().join(",");
const out = {}, report = [];
for (const lang of LANGS) {
    const f = new URL(`${lang}.json`, DIR);
    if (!fs.existsSync(f)) { report.push(`${lang}: no file`); continue; }
    const tr = JSON.parse(fs.readFileSync(f, "utf8"));
    const kept = {}; let bad = 0, stray = 0, same = 0;
    for (const [k, v] of Object.entries(tr)) {
        if (!keySet.has(k)) { stray++; continue; }
        if (typeof v !== "string" || !v.trim()) continue;
        if (v === k && /[A-Za-z]{3}/.test(k)) { same++; continue; }
        if (ph(k) !== ph(v)) { bad++; report.push(`${lang} placeholder mismatch: ${JSON.stringify(k)} -> ${JSON.stringify(v)}`); continue; }
        kept[k] = v;
    }
    const missing = keys.filter(k => !(k in tr));
    report.push(`${lang}: ${Object.keys(kept).length}/${keys.length} kept, ${missing.length} missing, ${bad} placeholder mismatches, ${stray} stray, ${same} left as English`);
    out[lang] = Object.fromEntries(Object.keys(kept).sort().map(k => [k, kept[k]]));
}
console.log(report.join("\n"));
if (process.argv.includes("--dry")) process.exit(0);
// Written to i18n/locales.json, which the script loads as the @resource mdsLocales (2026-11-28: the tables made the
// script pass 1 MB). The English strings once; each language as its translations in the same order (null = English).
// After committing a changed locales.json, run  node i18n/pin-locales.mjs  so the script's @resource points at it.
const data = { keys, ...Object.fromEntries(Object.entries(out).map(([l, m]) => [l, keys.map(k => (k in m ? m[k] : null))])) };
const json = "{\n" + Object.entries(data).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n") + "\n}\n";
const dest = new URL("locales.json", DIR), tmp = new URL("locales.json.tmp", DIR);
fs.writeFileSync(tmp, json); fs.renameSync(tmp, dest);
console.log("written i18n/locales.json");
