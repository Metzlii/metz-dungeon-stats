// Planet income (0.2.117): the block is cut out of the userscript.
//   node test/planets.test.mjs
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const text = fs.readFileSync(path.join(here, "..", "metz-dungeon-stats.user.js"), "utf8");
const { derivePlanets, withPlanetLive } = new Function(`${text.slice(text.indexOf("// <planets>"), text.indexOf("// </planets>"))}\nreturn { derivePlanets, withPlanetLive };`)();
const H = 3600e3, M = 60e3, D = "/actions/combat/dragon_planet", F = "/actions/combat/fly";
const X = { priceOf: i => ({ "/items/coin": 1, "/items/scale": 100 }[i] ?? null), foodPrice: i => (i === "/items/tea" ? 50 : null), isConsumable: i => i !== "/items/key" };
const none = { at: [], item: [], qty: [], unit: [] };
const log = (action, tier, start, end, count, drops) => ({ action, tier, start, end, count, drops, xp: { "/skills/magic": 1000 } });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b)), `${a} is not ${b}`);

// Two sessions of one tier add up; the other tier is its own row; a drop with no price is listed and adds nothing.
let rows = derivePlanets([log(D, 2, 0, H, 10, { "/items/coin": 500, "/items/scale": 5 }), log(D, 2, 2 * H, 3 * H, 20, { "/items/scale": 5, "/items/odd": 3 }), log(D, 1, 5 * H, 6 * H, 4, {})], none, [], X);
assert.equal(rows.length, 2);
let g = rows.find(r => r.tier === 2);
assert.deepEqual([g.sessions, g.fights, g.ms, g.loot, g.lootH, g.xpH], [2, 30, 2 * H, 1500, 750, 1000]);
assert.equal(g.items.find(i => i.item === "/items/odd").value, null);
// No food seen: no food cost and no profit, never a zero.
assert.deepEqual([g.foodH, g.profitH], [null, null]);

// Food seen in half the session: the cost per hour is over the half that was seen. Read out of order on purpose.
const uses = { at: [], item: [], qty: [], unit: [] };
for (let t = 30 * M; t > 0; t -= M) { uses.at.push(t); uses.item.push("/items/yogurt"); uses.qty.push(2); uses.unit.push(10); }
uses.at.push(90 * M); uses.item.push("/items/yogurt"); uses.qty.push(99); uses.unit.push(10); // outside the session
[g] = derivePlanets([log(D, 2, 0, H, 1, { "/items/coin": 5000 })], uses, [], X);
assert.equal(g.food, 600); assert.equal(g.seenMs, 36 * M); near(g.foodH, 1000); near(g.profitH, 4000);

// An offline block half inside the session gives half its food; a key is not food; a use with no price takes the average.
const off = [{ from: 30 * M, to: 90 * M, at: 91 * M, items: [{ item: "/items/yogurt", delta: -10, unitCost: 10 }, { item: "/items/tea", delta: -4 }, { item: "/items/key", delta: -1, unitCost: 1e6 }] }];
[g] = derivePlanets([log(D, 2, 0, H, 1, {})], none, off, X);
assert.equal(g.food, 150); assert.equal(g.seenMs, 30 * M);

// Best profit first, then those without a profit by their loot.
const u2 = { at: [M], item: ["/items/yogurt"], qty: [1], unit: [1] };
rows = derivePlanets([log(F, 0, 10 * H, 11 * H, 1, { "/items/coin": 9e6 }), log(F, 1, 12 * H, 13 * H, 1, { "/items/coin": 9e7 }), log(D, 0, 0, H, 1, { "/items/coin": 5000 })], u2, [], X);
assert.deepEqual(rows.map(r => r.tier + r.action.slice(-3)), ["0net", "1fly", "0fly"]);

// The session in progress, told by the fight messages. The log's own copy starts up to 20 s earlier: one session, the further count.
const S = 1e3, live = { id: "live", action: D, tier: 2, start: 100 * S, end: 900 * S, count: 30, drops: { "/items/coin": 300 }, xp: {} };
let m = withPlanetLive([log(D, 2, 85 * S, 400 * S, 12, { "/items/coin": 120 })], [live]);
assert.equal(m.length, 1); assert.deepEqual([m[0].start, m[0].end, m[0].count, m[0].drops["/items/coin"]], [85 * S, 900 * S, 30, 300]);
// The log read later than the last fight message wins.
m = withPlanetLive([log(D, 2, 85 * S, 950 * S, 32, { "/items/coin": 330 })], [live]);
assert.deepEqual([m.length, m[0].count, m[0].drops["/items/coin"]], [1, 32, 330]);
// Not in the log yet: added. Another planet's session before it stays its own.
assert.equal(withPlanetLive([log(F, 0, 0, 80 * S, 3, {})], [live]).length, 2);
// The same planet stopped and started again: two sessions.
assert.equal(withPlanetLive([log(D, 2, 10 * S, 70 * S, 3, {})], [live]).length, 2);
// Inside a longer session of the log: never counted twice.
assert.equal(withPlanetLive([log(D, 2, 0, 2000 * S, 80, {})], [{ ...live, start: 500 * S }]).length, 1);
console.log("planet income: ok");
