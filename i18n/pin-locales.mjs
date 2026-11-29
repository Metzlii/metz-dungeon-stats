// Point the script's @resource mdsLocales at the commit that last changed i18n/locales.json, so every install reads
// exactly that file from jsDelivr (a commit URL never changes). Run after committing a changed locales.json, before
// the release commit; the commit has to be pushed to GitHub before the script can be installed.
//   node i18n/pin-locales.mjs           pin and write
//   node i18n/pin-locales.mjs --check   exit 1 when the pin is missing, stale, or locales.json has uncommitted edits
import fs from "node:fs";
import { execFileSync } from "node:child_process";
const ROOT = new URL("../", import.meta.url);
const SRC = new URL("metz-dungeon-stats.user.js", ROOT);
const git = (...a) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8" }).trim();
const dirty = git("status", "--porcelain", "--", "i18n/locales.json");
const commit = git("log", "-1", "--format=%H", "--", "i18n/locales.json");
const raw = fs.readFileSync(SRC, "utf8");
const re = /(\/\/ @resource\s+mdsLocales https:\/\/cdn\.jsdelivr\.net\/gh\/Metzlii\/metz-dungeon-stats@)([^/]+)(\/i18n\/locales\.json)/;
const m = raw.match(re); if (!m) throw new Error("@resource mdsLocales line not found");
if (process.argv.includes("--check")) {
    const ok = !dirty && commit && m[2] === commit;
    console.log(ok ? `pinned to ${commit}` : `NOT pinned: script has ${m[2]}, locales.json last committed in ${commit || "(never)"}${dirty ? ", and has uncommitted edits" : ""}`);
    process.exit(ok ? 0 : 1);
}
if (dirty) throw new Error("i18n/locales.json has uncommitted edits: commit it first");
if (!commit) throw new Error("i18n/locales.json is not committed yet");
const out = raw.replace(re, (_x, a, _b, c) => a + commit + c);
const tmp = new URL("metz-dungeon-stats.user.js.tmp", ROOT); fs.writeFileSync(tmp, out); fs.renameSync(tmp, SRC);
console.log(`@resource mdsLocales pinned to ${commit}`);
