// The battle panel's Reset (0.2.103): meterSub takes an earlier copy of a total off a later one. Cut out of the script.
import fs from "node:fs";
import assert from "node:assert/strict";
const text = fs.readFileSync(new URL("../metz-dungeon-stats.user.js", import.meta.url), "utf8");
const { createMeter, meterAdd, meterSub, meterLight, meterAbilityInfo } = new Function(`const num = v => Number(v) || 0;\n${text.slice(text.indexOf("// <meter>"), text.indexOf("// </meter>"))}\nreturn { createMeter, meterAdd, meterSub, meterLight, meterAbilityInfo };`)();
const copy = x => JSON.parse(JSON.stringify(x));
const info = { "/abilities/water_strike": meterAbilityInfo({ abilityEffects: [{ effectType: "/ability_effect_types/damage" }] }) };
const player = (name, id, hp) => ({ isPlayer: true, character: { id, name }, name, currentHitpoints: hp, maxHitpoints: hp, attackAttemptCounter: 0, damageSplatCounter: 0, preparingAbilityHrid: "/abilities/water_strike", isPreparingAutoAttack: false, combatDetails: { combatStats: {} } });
const monster = (name, hp) => ({ isPlayer: false, hrid: `/monsters/${name.toLowerCase()}`, name, currentHitpoints: hp, maxHitpoints: hp, attackAttemptCounter: 0, damageSplatCounter: 0, preparingAbilityHrid: "", isPreparingAutoAttack: true, combatDetails: { combatStats: {} } });
const wave = (battleId, n) => ({ type: "new_battle", battleId, wave: n, players: [player("Mage", 1, 1000), player("Tank", 2, 2000)], monsters: [monster("Imp", 5000)] });
// Fights waves [from, to]: every wave the mage hits for `dmg` twice, the imp hits the tank for 100, and the imp dies.
const fight = (m, id, from, to, dmg, at) => { for (let w = from; w <= to; w++) { m.newBattle(wave(id, w), at); let hp = 5000;
    for (let i = 1; i <= 2; i++) m.update({ battleId: id, pMap: { 0: { cHP: 1000, atkCounter: i, abilityHrid: "/abilities/water_strike" } }, mMap: { 0: { cHP: hp -= dmg, dmgCounter: i } } }, at + i * 1000);
    m.update({ battleId: id, pMap: { 1: { cHP: 1900, dmgCounter: 1 } }, mMap: { 0: { cHP: hp, atkCounter: 1 } } }, at + 3000);
    m.update({ battleId: id, pMap: { 0: { cHP: 1000, atkCounter: 3, abilityHrid: "/abilities/water_strike" } }, mMap: { 0: { cHP: 0, dmgCounter: 3 } } }, at + 4000); at += 5000; } return at; };
const figures = s => Object.fromEntries(Object.entries(s.players).map(([n, p]) => { const a = p.abilities["/abilities/water_strike"] || {}; return [n, [p.dealt, p.hits, p.taken, p.healed, p.deaths, a.dmg || 0, a.hits || 0, a.casts || 0, a.top ?? null, p.takenBy.Imp || 0]]; }));

const m = createMeter({ ability: h => info[h] || null }), T0 = 1e6;
let at = fight(m, 7, 1, 3, 400, T0);
const base = copy(m.snapshot(at)), resetAt = at;
// Straight after the reset everything reads 0.
{ const v = meterSub(m.snapshot(at), base, resetAt); assert.deepEqual(figures(v), { Mage: [0, 0, 0, 0, 0, 0, 0, 0, null, 0], Tank: [0, 0, 0, 0, 0, 0, 0, 0, null, 0] }); assert.equal(v.combatMs, 0); assert.equal(v.startAt, resetAt); }
at = fight(m, 7, 4, 5, 300, at);
const whole = copy(m.snapshot(at)), before = JSON.stringify(m.session);
const since = meterSub(m.snapshot(at), base, resetAt);
// The same two waves on a meter that saw nothing else give the same figures; the 4,400 finishing hit is a new highest.
const alone = createMeter({ ability: h => info[h] || null }); fight(alone, 7, 4, 5, 300, resetAt); const only = alone.snapshot(at);
assert.deepEqual(figures(since), figures(only)); assert.equal(figures(only).Mage[8], 4400); assert.equal(since.players.Mage.dealt, 10000);
assert.equal(since.combatMs, only.combatMs); assert.equal(since.waves, only.waves); assert.deepEqual([only.check.waves, since.check.waves, since.check.balanced], [1, 2, 2], "wave 3 was still open at the reset: it finishes, and is checked, after it");
// Nothing recorded moved: the meter's own session is as it was, and so is the total read without the reset.
assert.equal(JSON.stringify(m.session), before); assert.deepEqual(copy({ ...m.snapshot(at), seq: 0 }), { ...whole, seq: 0 });
// The view without detail gives the same table figures.
assert.equal(meterSub(copy(meterLight(whole)), base, resetAt).players.Mage.dealt, 10000);

// All runs: a finished run in the total, reset inside the second run, a third run after it.
const run = (id, dmg, start) => { const x = createMeter({ ability: h => info[h] || null }); const end = fight(x, id, 1, 2, dmg, start); return copy(x.snapshot(end)); };
const all = { players: {}, runs: 0 }; meterAdd(all, run(1, 100, T0)); all.runs++; meterAdd(all, run(2, 200, T0 + 1e5)); all.runs++;
const allBase = copy(all), cutAt = T0 + 1.5e5, third = run(3, 300, T0 + 2e5); meterAdd(all, third); all.runs++;
const allSince = meterSub(copy(all), allBase, cutAt); { const want = figures(third); assert.equal(want.Mage[8], 4400); want.Mage[8] = null; /* 4,800 in run 1 still stands */ assert.deepEqual(figures(allSince), want); } assert.equal(allSince.runs, 1); assert.equal(allSince.startAt, cutAt);

// Pieces that are not plain counts: a buff running through the reset keeps what was left of it, deaths before it go,
// a highest hit or fastest time from before it is left out until beaten, one that is beaten shows.
const P = o => ({ players: { A: { name: "A", dealt: 0, abilities: {}, takenBy: {}, ...o } } });
const later = P({ buffs: { b: { ms: 30000, until: 1030000 } }, deathLog: [{ at: 5 }, { at: 1000005 }], abilities: { x: { dmg: 90, hits: 3, top: 50, addedBy: { B: 0.3 } }, y: { dmg: 70, hits: 2, top: 60 }, z: { dmg: 5, hits: 1, top: 5 } }, timing: { fa: [4, 40, 7], fc: [2, 9, 3], fah: [4], fch: [2], sw: [1, 2, 3], swh: [1] } });
const early = P({ buffs: { b: { ms: 20000, until: 1005000 } }, abilities: { x: { dmg: 50, hits: 1, top: 50, addedBy: { B: 0.1 } }, y: { dmg: 10, hits: 1, top: 10 }, z: { dmg: 5, hits: 1, top: 5 } }, timing: { fa: [1, 10, 7], fc: [1, 5, 4], fah: [1], fch: [1], sw: [0, 0, 0], swh: [0] } });
const A = meterSub(copy(later), early, 1000000).players.A;
assert.equal(A.buffs.b.ms, 15000, "20 s counted, 5 of them still to run at the reset"); assert.deepEqual(A.deathLog, [{ at: 1000005 }]);
assert.equal(A.abilities.x.dmg, 40); assert.ok(!("top" in A.abilities.x)); assert.equal(A.abilities.y.top, 60); assert.ok(!A.abilities.z, "an ability not used since is not listed"); assert.ok(Math.abs(A.abilities.x.addedBy.B - 0.2) < 1e-9);
assert.deepEqual(A.timing.fa, [3, 30, null]); assert.deepEqual(A.timing.fc, [1, 4, 3]);
// The highest hits since the reset, as they came in: shown though the earlier one is higher, and a hit the list missed that
// beats the earlier one still counts.
{ const B = meterSub(copy(later), early, 1000000, { A: { x: 45, y: 20 } }).players.A.abilities; assert.equal(B.x.top, 45); assert.equal(B.y.top, 60); }
// The meter reports every hit with its ability, once each, the number itself.
{ const seen = [], x = createMeter({ ability: h => info[h] || null, onHit: (...h) => seen.push(h) }); fight(x, 9, 1, 1, 300, T0); assert.deepEqual(seen, [["Mage", "/abilities/water_strike", 300], ["Mage", "/abilities/water_strike", 300], ["Mage", "/abilities/water_strike", 4400]]); }
// The fastest times the same way, and the meter reports each wave's first cast.
{ const tm = tops => meterSub(copy(later), early, 1000000, tops).players.A.timing; assert.deepEqual(tm({ A: { "first:fa": 12, "first:fc": 8 } }).fa, [3, 30, 12]); assert.equal(tm({ A: { "first:fc": 8 } }).fc[2], 3); assert.equal(tm({ A: { "first:fa": 0 } }).fa[2], 0); }
{ const seen = [], x = createMeter({ ability: h => info[h] || null, onFirst: (...h) => seen.push(h) }); fight(x, 9, 1, 2, 300, T0); assert.deepEqual(seen, [["Mage", "fc", 1000], ["Mage", "fc", 1000]]);
  // Kept and read back before anyone had acted: "none yet" is not 0.
  const y = createMeter({ ability: h => info[h] || null }); const kept = copy(x.snapshot(T0)); kept.players.Mage.timing.fc = [0, 0, null]; y.restore(kept); fight(y, 9, 3, 3, 300, T0 + 1e4); assert.equal(y.session.players.Mage.timing.fc[2], 1000); }
console.log("meter reset: ok");
