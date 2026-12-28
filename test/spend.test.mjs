// The talisman spend record's merge on import (0.2.86): the block is cut out of the userscript.
//   node test/spend.test.mjs
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const text = fs.readFileSync(path.join(here, "..", "metz-dungeon-stats.user.js"), "utf8");
const { mergeTalismanSpend, talismanSpendTotal } = new Function(`${text.slice(text.indexOf("// <spend>"), text.indexOf("// </spend>"))}\nreturn { mergeTalismanSpend, talismanSpendTotal };`)();
const ORB = "/items/reforging_orb", CORE = "/items/basic_talisman_core";
const home = { 3: { items: { [CORE]: 6 }, first: 100, last: 200 } };
const work = { 3: { items: { [ORB]: 12 }, first: 50, last: 300 }, 10: { items: { [ORB]: 2 }, first: 60, last: 70 } };
// Work's file imported at home: both talismans change, nothing of home's is lost.
assert.equal(mergeTalismanSpend(home, work, "WORK", "HOME"), 2);
assert.deepEqual(talismanSpendTotal(home[3]), { [CORE]: 6, [ORB]: 12 });
assert.deepEqual(talismanSpendTotal(home[10]), { [ORB]: 2 });
assert.equal(home[3].first, 50);
// The same file again changes nothing and counts nothing twice.
assert.equal(mergeTalismanSpend(home, work, "WORK", "HOME"), 0);
assert.deepEqual(talismanSpendTotal(home[3]), { [CORE]: 6, [ORB]: 12 });
// Home's file imported at work carries work's own numbers back: they are ignored there, home's are added once.
const work2 = JSON.parse(JSON.stringify(work));
assert.equal(mergeTalismanSpend(work2, home, "HOME", "WORK"), 1);
assert.deepEqual(talismanSpendTotal(work2[3]), { [ORB]: 12, [CORE]: 6 });
assert.deepEqual(talismanSpendTotal(work2[10]), { [ORB]: 2 });
// More used at work later: the newer copy replaces the older one. An older copy never replaces a newer one.
const later = { 3: { items: { [ORB]: 15 }, first: 50, last: 400 } };
assert.equal(mergeTalismanSpend(home, later, "WORK", "HOME"), 1);
assert.deepEqual(talismanSpendTotal(home[3]), { [CORE]: 6, [ORB]: 15 });
assert.equal(mergeTalismanSpend(home, work, "WORK", "HOME"), 0);
assert.deepEqual(talismanSpendTotal(home[3]), { [CORE]: 6, [ORB]: 15 });
// A third browser's numbers pass through a file from the second.
const third = { 3: { items: {}, first: 1, last: 1, other: { LAPTOP: { items: { [ORB]: 1 }, last: 5 } } } };
assert.equal(mergeTalismanSpend(home, third, "WORK2", "HOME"), 1);
assert.deepEqual(talismanSpendTotal(home[3]), { [CORE]: 6, [ORB]: 16 });
// Rubbish in a file is not taken.
assert.equal(mergeTalismanSpend({}, { 9: { items: { "<b>": 3, [ORB]: -1 } }, 8: null }, "X", "HOME"), 0);
console.log("spend merge ok");
