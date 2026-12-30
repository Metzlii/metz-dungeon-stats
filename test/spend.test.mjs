// The talisman spend record's merge on import (0.2.86): the block is cut out of the userscript.
//   node test/spend.test.mjs
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const text = fs.readFileSync(path.join(here, "..", "metz-dungeon-stats.user.js"), "utf8");
const { mergeTalismanSpend, talismanSpendTotal, addUse, useKey, backfillUses } = new Function(`${text.slice(text.indexOf("// <spend>"), text.indexOf("// </spend>"))}\nreturn { mergeTalismanSpend, talismanSpendTotal, addUse, useKey, backfillUses };`)();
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
// Duplicates (0.2.109). One use is known by the orb, the lines before and after, and how many were left.
{
    const L = (...g) => g.map((x, i) => ({ hrid: `/talisman_modifiers/m${i}`, grade: x })), use = (g0, g1, l, at) => ({ h: ORB, q: 1, l, at, k: useKey(ORB, L(...g0), "", L(...g1)) });
    const pc = () => ({ items: {}, first: 1, last: 1 }), T = 1e9;
    // A second tab of the same browser: once. The same result again with one orb fewer left is another use.
    const a = pc(); assert.equal(addUse(a, use([1, 1], [2, 3], 9, T)), true); assert.equal(addUse(a, use([1, 1], [2, 3], 9, T + 40)), false); assert.equal(addUse(a, use([1, 1], [2, 3], 8, T + 4000)), true);
    assert.equal(a.items[ORB], 2);
    // Two devices that both watched those two, their clocks 40 s apart, and one use only the second saw.
    const b = pc(); for (const u of [use([1, 1], [2, 3], 9, T + 40e3), use([1, 1], [2, 3], 8, T + 44e3), use([2, 3], [4, 1], 7, T + 90e3)]) addUse(b, u);
    a.last = 5; b.last = 6; const A = { 3: a }; mergeTalismanSpend(A, { 3: b }, "B", "A"); assert.equal(talismanSpendTotal(A[3])[ORB], 3);
    // Different uses on each device all count.
    const c = pc(); addUse(c, use([5, 5], [1, 1], 3, T)); c.last = 7; mergeTalismanSpend(A, { 3: c }, "C", "A"); assert.equal(talismanSpendTotal(A[3])[ORB], 4);
    // Counts from before: a roll written twice by two tabs comes off; everything else stays; run once.
    const roll = (at, g) => ({ at, id: 3, orb: ORB, before: L(1, 1), lock: null, roll: L(...g) }), old = { 3: { items: { [ORB]: 5, [CORE]: 6 }, first: T, last: T } }, rolls = [roll(T, [2, 2]), roll(T + 30, [2, 2]), roll(T + 9000, [3, 3])];
    assert.equal(backfillUses(old, rolls), 1); assert.deepEqual(old[3].items, { [ORB]: 4, [CORE]: 6 }); assert.equal(old[3].uses.length, 2); assert.equal(backfillUses(old, rolls), 0);
    // An older copy without uses gives way to the same counts with them.
    const d = {}; mergeTalismanSpend(d, { 3: { items: { [ORB]: 4 }, last: 9 } }, "X", "A"); assert.equal(mergeTalismanSpend(d, { 3: { items: { [ORB]: 4 }, last: 9, uses: old[3].uses } }, "X", "A"), 1); assert.equal(d[3].other.X.uses.length, 2);
}
console.log("spend merge ok");
