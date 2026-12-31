// Loot luck and own sale prices (0.2.120): the block is cut out of the userscript.
//   node test/luck.test.mjs
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const text = fs.readFileSync(path.join(here, "..", "metz-dungeon-stats.user.js"), "utf8");
const { spawnAverage, planetRolls, expectOf, partyFrom, luckOf, salesByItem, withPlanetLive } = new Function(`${text.slice(text.indexOf("// <planets>"), text.indexOf("// </planets>"))}\nreturn { spawnAverage, planetRolls, expectOf, partyFrom, luckOf, salesByItem, withPlanetLive };`)();
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e * Math.max(1, Math.abs(b)), `${a} is not ${b}`);

// Two picks at most, strength 3 at most: a (1) then a or b, b (2) then only a.
const mobs = spawnAverage({ maxSpawnCount: 2, maxTotalStrength: 3, spawns: [{ combatMonsterHrid: "a", rate: 1, strength: 1 }, { combatMonsterHrid: "b", rate: 3, strength: 2 }] });
near(mobs.a, 0.25 + 0.25 * 0.25 + 0.75 * 0.25); near(mobs.b, 0.75 + 0.25 * 0.75);

// The boss is every tenth fight; tier, drop rate, rare find, drop quantity and party share each count once.
const row = (item, rate, perTier, min, max, rare, from) => ({ item, rate, perTier, min, max, rare: !!rare, from: from || 0 });
const zone = { boss: ["boss"], every: 10, mobs: { m: 2 }, drops: { boss: [row("key", 0.05, 0.1, 1, 1), row("rune", -0.06, 0.06, 1, 1)], m: [row("hide", 1, 0, 1, 1), row("box", 0.01, 0, 1, 3, true), row("late", 0.5, 0, 1, 1, false, 3)] } };
const by = { n: 3, rate: 0.08, rare: 0.5, qty: 0.3, gap: 0 };
const E = expectOf(planetRolls(zone, 2, 100, by, 0.2));
near(E.key, 10 * (1.4 * 0.25 * 1.08) / 3 * 1.3); near(E.rune, 10 * (1.4 * 0.06 * 1.08) / 3 * 1.3);
near(E.hide, 180 / 3 * 1.3); near(E.box, 180 * 0.01 * 1.5 / 3 * 2 * 1.3); assert.equal(E.late, undefined);
assert.equal(expectOf(planetRolls(zone, 1, 100, by, 0.2)).rune, undefined); // no chance below its tier

// The party size comes from what always drops; too little of it says nothing.
const solo = planetRolls(zone, 2, 100, { ...by, n: 1 }, 0.2);
assert.equal(partyFrom(solo, { hide: 78 }), 3); assert.equal(partyFrom(solo, { hide: 234 }), 1); assert.equal(partyFrom(planetRolls(zone, 2, 5, { ...by, n: 1 }, 0.2), { hide: 4 }), null);

// The average is right against the dice themselves, and the same loot always reads the same.
const price = i => ({ key: 1e6, hide: 100 }[i] || 0), rolls = [{ item: "key", n: 100, p: 0.02, min: 1, max: 1, q: 0 }, { item: "hide", n: 1000, p: 1, min: 1, max: 1, q: 0 }, { item: "odd", n: 10, p: 0.5, min: 1, max: 1, q: 0 }];
const at = key => luckOf(rolls, { key, hide: 1000 }, price);
near(at(2).ratio, 1); near(at(2).better, 0.135 + 0.271 + 0.271 / 2, 0.04); // Poisson 2: under, and half of the ties
near(at(0).better, 0.135 / 2, 0.03); assert.ok(at(6).better > 0.98); assert.equal(at(2).better, at(2).better);
assert.equal(at(2).items.odd.expected, 5); // no price: listed, worth nothing
assert.equal(luckOf([rolls[2]], {}, price), null);

// Many tries come out as a bell curve: 1,000 coin tosses, one spread above the average is luckier than 84%.
near(luckOf([{ item: "key", n: 1000, p: 0.5, min: 1, max: 1, q: 0 }], { key: 516 }, price).better, 0.844, 0.03);

// Own sales: a listing in both sources counts once, the fuller one; purchases and enhanced items stay out; tax is taken off.
const sales = salesByItem([{ id: 1, item: "hide", qty: 10, price: 100, isSell: true, level: 0, at: 1 }, { id: 2, item: "hide", qty: 5, price: 999, isSell: false }, { id: 3, item: "hide", qty: 1, price: 999, isSell: true, level: 5 }], [{ listingId: 1, item: "hide", qty: 4, net: 380 }, { listingId: 7, item: "hide", qty: 6, net: 600 }, { listingId: 7, item: "hide", qty: 4, net: 400 }, { listingId: null, item: "key", qty: 1, net: 5 }], () => 0.05);
near(sales.hide.net, 950 + 1000); assert.equal(sales.hide.qty, 20); assert.equal(sales.key.qty, 1);

// A session keeps the drop stats it was fought with when the log and the fight messages meet.
const L = { action: "z", tier: 1, start: 1e6, end: 2e6, count: 5, drops: {}, xp: {}, by };
const e = { action: "z", tier: 1, start: 1e6 - 1e4, end: 3e6, count: 9, drops: {}, xp: {} };
assert.ok(withPlanetLive([e], [L], 0).some(x => x.by && x.by.n === 3));
console.log("luck ok");
