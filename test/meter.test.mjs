// The damage meter (0.2.0): createMeter over synthetic battle messages shaped like the game's, one rule at a time.
// The block is cut out of the userscript, so this exercises the shipped code. With --capture, a capture made with the
// capture command (rows of [ms, message]) is replayed too and every finished wave must check out.
//   node test/meter.test.mjs [--source path] [--capture path]
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const arg = k => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
const text = fs.readFileSync(arg("--source") || path.join(here, "..", "metz-dungeon-stats.user.js"), "utf8");
const { createMeter, meterAbilityInfo } = new Function(`const num = v => Number(v) || 0; // the script's own helper, defined outside the block\n${text.slice(text.indexOf("// <meter>"), text.indexOf("// </meter>"))}\nreturn { createMeter, meterAbilityInfo };`)();

const ABILITIES = {
    "/abilities/water_strike": { abilityEffects: [{ effectType: "/ability_effect_types/damage" }] },
    "/abilities/maim": { abilityEffects: [{ effectType: "/ability_effect_types/damage", damageOverTimeRatio: 1 }] },
    "/abilities/life_drain": { abilityEffects: [{ effectType: "/ability_effect_types/damage", hpDrainRatio: 0.08 }] },
    "/abilities/heal": { abilityEffects: [{ effectType: "/ability_effect_types/heal" }] },
    "/abilities/natures_veil": { abilityEffects: [{ effectType: "/ability_effect_types/damage", blindChance: 0.5 }] },
};
const info = Object.fromEntries(Object.entries(ABILITIES).map(([h, d]) => [h, meterAbilityInfo(d)]));
assert.deepEqual(info["/abilities/maim"], { heal: false, drain: false, dot: true, spendHp: false, cost: 0, cd: 0, buffs: [] });
assert.deepEqual(info["/abilities/life_drain"], { heal: false, drain: true, dot: false, spendHp: false, cost: 0, cd: 0, buffs: [] });
assert.deepEqual(info["/abilities/heal"], { heal: true, drain: false, dot: false, spendHp: false, cost: 0, cd: 0, buffs: [] });

const player = (name, id, hp, prep, extra = {}) => ({ isPlayer: true, character: { id, name }, name, currentHitpoints: hp, maxHitpoints: hp, attackAttemptCounter: 0, damageSplatCounter: 0, preparingAbilityHrid: prep || "", isPreparingAutoAttack: !prep, combatDetails: { combatStats: extra } });
const monster = (name, hp) => ({ isPlayer: false, hrid: `/monsters/${name.toLowerCase()}`, name, currentHitpoints: hp, maxHitpoints: hp, attackAttemptCounter: 0, damageSplatCounter: 0, preparingAbilityHrid: "", isPreparingAutoAttack: true });
const wave = (battleId, n, monsters) => ({ type: "new_battle", battleId, wave: n, players: [player("Mage", 1, 1000, "/abilities/water_strike"), player("Tank", 2, 2000, "", { parry: 0.08 }), player("Healer", 3, 900, "/abilities/heal")], monsters });
const upd = (battleId, pMap, mMap) => ({ type: "battle_updated", battleId, pMap, mMap });

const meter = createMeter({ ability: h => info[h] || null });
meter.newBattle(wave(7, 1, [monster("Imp", 500), monster("Golem", 800)]), 0);
// The mage casts Water Strike (the ability the card showed BEFORE this message); the card now shows the next one.
meter.update(upd(7, { 0: { cHP: 1000, atkCounter: 1, abilityHrid: "/abilities/life_drain" } }, { 0: { cHP: 200, dmgCounter: 1 } }), 1000);
// The tank's auto attack misses the golem: a splat with no HP lost.
meter.update(upd(7, { 1: { cHP: 2000, atkCounter: 1, isAutoAtk: true } }, { 1: { cHP: 800, dmgCounter: 1 } }), 2000);
// The golem attacks the tank, who parries: the golem loses HP, the tank listed with no HP change.
meter.update(upd(7, { 1: { cHP: 2000 } }, { 1: { cHP: 700, atkCounter: 1, dmgCounter: 2 } }), 3000);
// A Nature's Veil style hit (the mage's Life Drain here): the imp's counter moves as its blind lands. The imp did not act.
meter.update(upd(7, { 0: { cHP: 1000, atkCounter: 2, abilityHrid: "/abilities/life_drain" } }, { 0: { cHP: 100, atkCounter: 1, dmgCounter: 2, isBlinded: true } }), 4000);
// The tank's Maim (prepared before), then its bleed with nobody acting, the tank listed.
meter.update(upd(7, { 1: { cHP: 2000, atkCounter: 2, abilityHrid: "/abilities/maim" } }, {}), 4500); // card now shows Maim
meter.update(upd(7, { 1: { cHP: 2000, atkCounter: 3, isAutoAtk: true } }, { 1: { cHP: 600, dmgCounter: 3 } }), 5000); // Maim lands
meter.update(upd(7, { 1: { cHP: 2000 } }, { 1: { cHP: 550, dmgCounter: 4 } }), 6000); // bleed tick
// The imp hits the mage for 300; the healer heals the mage for 250; everyone regenerates 10 with nobody acting.
meter.update(upd(7, { 0: { cHP: 700, dmgCounter: 1 } }, { 0: { cHP: 100, atkCounter: 2 } }), 7000);
meter.update(upd(7, { 0: { cHP: 950 }, 2: { cHP: 900, atkCounter: 1, abilityHrid: "/abilities/heal" } }, {}), 8000);
meter.update(upd(7, { 0: { cHP: 960 }, 1: { cHP: 2000 }, 2: { cHP: 900 } }, {}), 9000);
// The mage kills both (Life Drain was prepared, so this is Life Drain, and the mage drains 40).
meter.update(upd(7, { 0: { cHP: 1000, atkCounter: 3, abilityHrid: "/abilities/water_strike" } }, { 0: { cHP: 0, dmgCounter: 3 }, 1: { cHP: 0, dmgCounter: 5 } }), 10000);

let s = meter.snapshot();
const mage = s.players.Mage, tank = s.players.Tank, healer = s.players.Healer;
assert.equal(mage.abilities["/abilities/water_strike"].dmg, 300, "the first cast was the Water Strike prepared at the start");
assert.equal(mage.abilities["/abilities/life_drain"].dmg, 100 + 100 + 550, "then Life Drain twice, the second killing both");
assert.equal(mage.abilities["/abilities/life_drain"].casts, 2);
// Highest hit (0.2.81): the most HP one number took off one enemy. The last Life Drain took the imp's 100 and the golem's 550.
assert.equal(mage.abilities["/abilities/water_strike"].top, 300);
assert.equal(mage.abilities["/abilities/life_drain"].top, 550, "the largest of its three hits, not their sum");
assert.equal(mage.abilities["/abilities/life_drain"].heal, 40, "Life Drain heals its caster");
assert.equal(mage.healBy.regen, 10);
assert.equal(mage.healBy["Healer: /abilities/heal"], 250);
assert.equal(healer.healDone, 250);
assert.equal(mage.taken, 300); assert.equal(mage.takenBy.Imp, 300, "the imp's attack, though its counter moved earlier with the blind");
assert.equal(mage.takenHits.Imp, 1); assert.equal(mage.healHits.regen, 1); assert.equal(mage.healHits["Healer: /abilities/heal"], 1); assert.equal(mage.healHits["/abilities/life_drain"], 1, "Life Drain's heal counted once");
assert.equal(tank.abilities.auto.misses, 1);
assert.equal(tank.abilities.parry.dmg, 100, "the golem's loss while it attacked the tank");
assert.equal(tank.abilities["/abilities/maim"].dmg, 100);
assert.equal(tank.abilities["dot:/abilities/maim"].dmg, 50, "the bleed goes on Maim");
assert.equal(s.unassigned, 0);
assert.equal(mage.dealt + tank.dealt + healer.dealt, 1300, "every HP the monsters had");
assert.equal(s.check.waves, 0, "the wave has not finished yet");

// The next wave of the same battle: the first one is checked (both monsters at 0, every point credited).
meter.newBattle(wave(7, 2, [monster("Imp", 500)]), 11000);
meter.update(upd(7, { 0: { cHP: 1000, atkCounter: 1 } }, { 0: { cHP: 0, dmgCounter: 1 } }), 12000);
s = meter.snapshot();
assert.deepEqual(s.check, { waves: 1, balanced: 1, gap: 0 });
assert.equal(s.waves, 2);
assert.equal(s.combatMs, 11000 + 1000, "wave 1 from its start to wave 2's start (no pause between waves), wave 2 to its last message");
assert.equal(meter.snapshot(12500).combatMs, 12500, "live: up to now while messages keep coming");
assert.equal(meter.snapshot(40000).combatMs, 12000, "no message for 15 s: the clock stops at the last one");

// A new battle id closes the session; a cleared session counts its last wave.
meter.session.result = "clear";
const closed = meter.newBattle(wave(8, 1, [monster("Imp", 500)]), 20000);
assert.equal(closed.battleId, 7); assert.equal(closed.result, "clear");
assert.deepEqual(closed.check, { waves: 2, balanced: 2, gap: 0 });
assert.equal(meter.session.battleId, 8);

// A wave with a missed message: a monster left with HP when the next wave starts fails the check.
meter.update(upd(8, { 0: { cHP: 1000, atkCounter: 1 } }, { 0: { cHP: 300, dmgCounter: 1 } }), 21000);
meter.newBattle(wave(8, 2, [monster("Imp", 500)]), 22000);
assert.deepEqual(meter.session.check, { waves: 1, balanced: 0, gap: 300 });

// An attack that takes no HP (a splat, HP unchanged, the monster acting) is a miss against the player.
meter.update(upd(8, { 0: { cHP: 1000, dmgCounter: 1 } }, { 0: { cHP: 500, atkCounter: 1 } }), 22500);
assert.equal(meter.session.players.Mage.takenMiss.Imp, 1);
// Deaths: HP to 0 counts once.
meter.update(upd(8, { 2: { cHP: 0, dmgCounter: 1 } }, { 0: { cHP: 500, atkCounter: 2 } }), 23000);
meter.update(upd(8, { 2: { cHP: 0 } }, {}), 23500);
assert.equal(meter.session.players.Healer.deaths, 1);

// A session saved and restored (a page reload) carries on with the same battle.
const saved = JSON.parse(JSON.stringify(meter.snapshot()));
const again = createMeter({ ability: h => info[h] || null });
again.restore(saved);
assert.equal(again.newBattle(wave(8, 3, [monster("Imp", 500)]), 30000), null, "same battle id: no new session");
assert.equal(again.session.waves, 3);
// Stitching: a piece kept by an earlier page joins the session in progress when it comes before it.
const late = createMeter({ ability: h => info[h] || null });
late.newBattle(wave(9, 4, [monster("Imp", 500)]), 50000);
late.update(upd(9, { 0: { cHP: 1000, atkCounter: 1 } }, { 0: { cHP: 0, dmgCounter: 1 } }), 51000);
const piece = { battleId: 9, startAt: 40000, lastAt: 48000, firstWave: 1, lastWave: 3, waves: 3, combatMs: 8000, monsterHpLost: 900, monsterHealed: 0, unassigned: 0, check: { waves: 2, balanced: 2, gap: 0 }, zone: "/actions/combat/x", tier: 1,
    players: { Mage: { name: "Mage", dealt: 900, hits: 3, misses: 0, casts: 3, taken: 0, healed: 0, healDone: 0, deaths: 0, abilities: { "/abilities/water_strike": { dmg: 900, hits: 3, misses: 0, casts: 3, heal: 0 } }, takenBy: {}, healBy: {} } } };
assert.equal(late.stitch({ ...piece, battleId: 10 }), false, "another battle");
assert.equal(late.stitch({ ...piece, lastWave: 4 }), false, "overlapping waves");
assert.equal(late.stitch(JSON.parse(JSON.stringify(piece))), true);
const st = late.snapshot();
assert.equal(st.firstWave, 1); assert.equal(st.waves, 4); assert.equal(st.startAt, 40000); assert.equal(st.zone, "/actions/combat/x"); assert.equal(st.stitched, 1);
assert.equal(st.players.Mage.dealt, 1400); assert.equal(st.players.Mage.abilities["/abilities/water_strike"].dmg, 1400, "the prepared Water Strike again on the late page");
// Bloom: a cast (not an auto) by a player with the bloom stat heals the lowest-HP ally; credited to the caster.
const bl = createMeter({ ability: h => info[h] || null });
bl.newBattle({ type: "new_battle", battleId: 20, wave: 1, players: [player("Druid", 1, 1000, "/abilities/water_strike", { bloom: 0.38 }), player("Tank", 2, 2000, ""), player("Mage", 3, 1000, "/abilities/water_strike")], monsters: [monster("Imp", 5000)] }, 0);
bl.update(upd(20, { 1: { cHP: 1500 }, 2: { cHP: 600 } }, {}), 500); // both hurt (no actor: not credited to anyone)
bl.update(upd(20, { 0: { cHP: 1000, atkCounter: 1, isAutoAtk: true }, 1: { cHP: 1600 }, 2: { cHP: 700 } }, { 0: { cHP: 4800, dmgCounter: 1 } }), 1000); // the Druid's cast: Mage (60%) is lowest -> Bloom; Tank -> regen
bl.update(upd(20, { 0: { cHP: 1000, atkCounter: 2 }, 2: { cHP: 800 } }, { 0: { cHP: 4700, dmgCounter: 2 } }), 2000); // an auto: no Bloom
const bs = bl.snapshot();
assert.equal(bs.players.Druid.healDone, 100); assert.equal(bs.players.Druid.abilities.bloom.heal, 100); assert.equal(bs.players.Druid.abilities.bloom.hits, 1);
assert.equal(bs.players.Mage.healBy["Druid: bloom"], 100); assert.equal(bs.players.Mage.healBy.regen, 100, "the gain during the auto is not Bloom");
assert.equal(bs.players.Tank.healBy.regen, 100, "the second gain in the cast's message is not Bloom");
// Life steal and mana leech: verified by the stat, the player acting, and the gain within damage x stat.
{
    const m3 = createMeter({ ability: h => info[h] || null });
    const thief = { ...player("Thief", 9, 1000, "", { lifeSteal: 0.02, manaLeech: 0.02 }), currentHitpoints: 800, currentManapoints: 100, maxManapoints: 500 };
    const plain = { ...player("Plain", 8, 1000, ""), currentHitpoints: 800 };
    m3.newBattle({ type: "new_battle", battleId: 9, wave: 1, players: [thief, plain], monsters: [monster("Imp", 5000)] }, 0);
    m3.update(upd(9, { 0: { cHP: 820, cMP: 120, atkCounter: 1, isAutoAtk: true } }, { 0: { cHP: 4000, dmgCounter: 1 } }), 1000);   // 1,000 damage, +20 HP, +20 MP
    m3.update(upd(9, { 0: { cHP: 920, atkCounter: 2, isAutoAtk: true } }, { 0: { cHP: 3900, dmgCounter: 2 } }), 2000);              // 100 damage, +100 HP: too much to be life steal
    m3.update(upd(9, { 1: { cHP: 830, atkCounter: 1, isAutoAtk: true } }, { 0: { cHP: 2900, dmgCounter: 3 } }), 3000);              // no stat: not life steal
    const s3 = m3.close();
    assert.deepEqual(s3.players.Thief.healSub.regen, { lifesteal: { amt: 20, hits: 0, misses: 0, n: 1 }, other: { amt: 100, hits: 0, misses: 0, n: 1 } });
    assert.deepEqual(s3.players.Thief.mana.gain, { leech: { amt: 20, n: 1 } });
    assert.deepEqual(Object.keys(s3.players.Plain.healSub.regen), ["other"]);
}
// Vampirism: the cast gives life steal for its duration; a gain on the caster's own hit inside it is life steal.
{
    const vinfo = meterAbilityInfo({ abilityEffects: [{ effectType: "/ability_effect_types/buff", buffs: [{ typeHrid: "/buff_types/life_steal", flatBoost: 0.08, flatBoostLevelBonus: 0.0008, duration: 20e9 }] }] });
    assert.deepEqual(vinfo.lifeSteal, { flat: 0.08, perLevel: 0.0008, ms: 20000 });
    const m4 = createMeter({ ability: h => (h === "/abilities/vampirism" ? vinfo : null) });
    const v = { ...player("Vamp", 7, 1000, "/abilities/vampirism"), currentHitpoints: 500, combatAbilities: [{ abilityHrid: "/abilities/vampirism", level: 50 }] };
    m4.newBattle({ type: "new_battle", battleId: 4, wave: 1, players: [v], monsters: [monster("Imp", 9000)] }, 0);
    m4.update(upd(4, { 0: { atkCounter: 1, isAutoAtk: true } }, {}), 1000);                                                  // casts Vampirism
    m4.update(upd(4, { 0: { cHP: 560, atkCounter: 2, isAutoAtk: true } }, { 0: { cHP: 8500, dmgCounter: 1 } }), 5000);     // 500 damage x 0.12 = 60
    m4.update(upd(4, { 0: { cHP: 620, atkCounter: 3, isAutoAtk: true } }, { 0: { cHP: 8000, dmgCounter: 2 } }), 30000);    // after the buff ran out
    const s4 = m4.close();
    assert.deepEqual(s4.players.Vamp.healSub.regen, { lifesteal: { amt: 60, hits: 0, misses: 0, n: 1 }, other: { amt: 60, hits: 0, misses: 0, n: 1 } });
}
console.log("meter: rules ok");

// Deaths, time down, time out of mana, buff uptime and wave times.
{
    const T0 = Date.parse("2026-11-23T09:00:00Z");
    const inf = { "/abilities/berserk": meterAbilityInfo({ manaCost: 65, abilityEffects: [{ targetType: "self", effectType: "/ability_effect_types/buff", buffs: [{ uniqueHrid: "/buff_uniques/berserk", duration: 20e9 }] }] }),
        "/abilities/aura": meterAbilityInfo({ manaCost: 100, abilityEffects: [{ targetType: "allAllies", effectType: "/ability_effect_types/buff", buffs: [{ uniqueHrid: "/buff_uniques/aura", duration: 120e9 }] }] }),
        "/abilities/pollen": meterAbilityInfo({ manaCost: 45, abilityEffects: [{ targetType: "allEnemies", effectType: "/ability_effect_types/damage", buffs: [{ uniqueHrid: "/buff_uniques/pollen", duration: 10e9 }] }] }) };
    assert.deepEqual(inf["/abilities/aura"].buffs.map(b => [b.u, b.ms, b.to]), [["/buff_uniques/aura", 120000, "allies"]]);
    assert.equal(inf["/abilities/berserk"].cost, 65);
    const pl = (name, id, hp, mp, prep, abilities, buffs = {}) => ({ ...player(name, id, hp, prep), currentManapoints: mp, maxManapoints: 1000, combatAbilities: abilities.map(h => ({ abilityHrid: h, level: 1 })), combatBuffMap: buffs });
    const w = (n, at, extra = {}) => ({ type: "new_battle", battleId: 9, wave: n, players: [pl("A", 1, 1000, extra.mpA ?? 500, "/abilities/berserk", ["/abilities/berserk", "/abilities/pollen"], extra.buffsA), pl("B", 2, extra.hpB ?? 800, 500, "/abilities/aura", ["/abilities/aura"])], monsters: [monster("Imp", 5000)] });
    const m3 = createMeter({ ability: h => inf[h] || null });
    // Wave 1: a coffee already running for 5 s when the wave starts counts from the session's start only.
    m3.newBattle(w(1, T0, { buffsA: { c: { uniqueHrid: "/buff_uniques/attack_coffee", startTime: new Date(T0 - 5000).toISOString(), duration: 300e9 } } }), T0);
    m3.update(upd(9, { 0: { cHP: 1000, cMP: 435, atkCounter: 1, abilityHrid: "/abilities/pollen" } }, {}), T0 + 1000);          // A casts Berserk: 20 s on A
    m3.update(upd(9, { 1: { cHP: 800, cMP: 400, atkCounter: 1, isAutoAtk: true } }, {}), T0 + 2000);                            // B casts the aura: 120 s on both
    m3.update(upd(9, { 0: { cHP: 1000, cMP: 390, atkCounter: 2, isAutoAtk: true } }, { 0: { cHP: 4000, dmgCounter: 1 } }), T0 + 3000); // A's pollen hits: a debuff applied
    // The imp hits B twice, the second kills; B is down until healed 6 s later.
    m3.update(upd(9, { 1: { cHP: 300, dmgCounter: 1 } }, { 0: { cHP: 4000, atkCounter: 1 } }), T0 + 4000);
    m3.update(upd(9, { 1: { cHP: 0, dmgCounter: 2 } }, { 0: { cHP: 4000, atkCounter: 2 } }), T0 + 5000);
    m3.update(upd(9, { 1: { cHP: 400 } }, {}), T0 + 11000);
    // A drops below the cheapest ability's cost (45 MP) for 4 s, then is back above it.
    m3.update(upd(9, { 0: { cHP: 1000, cMP: 40 } }, {}), T0 + 12000);
    m3.update(upd(9, { 0: { cHP: 1000, cMP: 200 } }, {}), T0 + 16000);
    m3.newBattle(w(2, T0 + 30000), T0 + 30000);
    const s3 = m3.snapshot(T0 + 30000), A = s3.players.A, B = s3.players.B;
    assert.equal(B.deaths, 1); assert.equal(B.deadMs, 6000);
    assert.deepEqual({ wave: B.deathLog[0].wave, by: B.deathLog[0].by, how: B.deathLog[0].how, dmg: B.deathLog[0].dmg, hpBefore: B.deathLog[0].hpBefore, downMs: B.deathLog[0].downMs }, { wave: 1, by: "Imp", how: "auto", dmg: 300, hpBefore: 300, downMs: 6000 });
    assert.deepEqual(B.deathLog[0].recent.map(x => [x.ago, x.dmg]), [[1000, 500], [0, 300]], "the hits of the 10 s before, the killing one last");
    assert.equal(A.oomMs, 4000); assert.equal(B.oomMs, 0);
    assert.deepEqual(A.buffs["/buff_uniques/berserk"], { ms: 20000, until: T0 + 21000 });
    assert.equal(A.buffs["/buff_uniques/aura"].ms, 120000); assert.equal(B.buffs["/buff_uniques/aura"].ms, 120000, "a party buff is on every living player");
    assert.deepEqual(A.buffs["/buff_uniques/attack_coffee"], { ms: 295000, until: T0 + 295000 }, "clipped to the session's start");
    assert.deepEqual(A.debuffs["/buff_uniques/pollen"], { ms: 10000, until: T0 + 13000 });
    assert.deepEqual(s3.waveT, { 1: { ms: 30000, n: 1, mon: "Imp" } });
    console.log("deaths, time down, out of mana, buff windows and wave times check out");
}

// Damage a buff added: two buffs that multiply each other share the hit's gain, and the shares add up to it exactly.
{
    const T0 = Date.parse("2026-11-23T10:00:00Z");
    const inf = { "/abilities/strike": meterAbilityInfo({ abilityEffects: [{ targetType: "enemy", effectType: "/ability_effect_types/damage", damageType: "/damage_types/water", combatStyleHrid: "/combat_styles/magic" }] }) };
    const buff = (u, type, flat, ratio) => ({ uniqueHrid: u, typeHrid: "/buff_types/" + type, flatBoost: flat, ratioBoost: ratio, startTime: new Date(T0 - 1000).toISOString(), duration: 20e9 });
    const a = { ...player("A", 1, 1000, "/abilities/strike", { waterAmplify: 0.5, damageType: "/damage_types/water", combatStyleHrids: ["/combat_styles/magic"] }), combatAbilities: ["/abilities/strike", "/abilities/ea", "/abilities/ins"].map(h => ({ abilityHrid: h, level: 1 })),
        combatBuffMap: { x: buff("/buff_uniques/ea", "water_amplify", 0.5, 0), y: buff("/buff_uniques/ins", "damage", 0, 0.25) } };
    const m4 = createMeter({ ability: h => inf[h] || null, buffSource: u => ({ "/buff_uniques/ea": "/abilities/ea", "/buff_uniques/ins": "/abilities/ins" })[u] || null });
    m4.newBattle({ type: "new_battle", battleId: 11, wave: 1, players: [a], monsters: [monster("Imp", 5000)] }, T0);
    m4.update(upd(11, { 0: { cHP: 1000, atkCounter: 1, isAutoAtk: true } }, { 0: { cHP: 3500, dmgCounter: 1 } }), T0 + 1000);
    const ab = m4.snapshot(T0 + 1000).players.A.abilities;
    // The product is 1.5 x 1.25 = 1.875: amplify alone gives 1.5, the damage buff alone 1.25. Shapley: 0.5625 and 0.3125 of it.
    assert.ok(Math.abs(ab["/abilities/ea"].added - 450) < 1e-6, `amplify's share, got ${ab["/abilities/ea"].added}`);
    assert.ok(Math.abs(ab["/abilities/ins"].added - 250) < 1e-6, `the damage buff's share, got ${ab["/abilities/ins"].added}`);
    assert.ok(Math.abs(ab["/abilities/ea"].added + ab["/abilities/ins"].added - 1500 * (1 - 1 / 1.875)) < 1e-6, "the shares add up to the hit's whole gain");
    console.log("buff shares add up to the combined gain");
}

// A slow on a monster: the attacks it had no time for are damage prevented.
{
    const T0 = Date.parse("2026-11-23T11:00:00Z");
    const inf = { "/abilities/ice": meterAbilityInfo({ abilityEffects: [{ targetType: "enemy", effectType: "/ability_effect_types/damage", damageType: "/damage_types/water", combatStyleHrid: "/combat_styles/magic", buffs: [{ uniqueHrid: "/buff_uniques/ice", typeHrid: "/buff_types/attack_speed", ratioBoost: -0.25, duration: 8e9 }] }] }) };
    const a = { ...player("A", 1, 1000, "/abilities/ice"), combatAbilities: [{ abilityHrid: "/abilities/ice", level: 0 }], combatBuffMap: {} };
    const m5 = createMeter({ ability: h => inf[h] || null });
    m5.newBattle({ type: "new_battle", battleId: 12, wave: 1, players: [a], monsters: [monster("Imp", 5000)] }, T0);
    m5.update(upd(12, { 0: { cHP: 1000, atkCounter: 1, isAutoAtk: true } }, { 0: { cHP: 4000, dmgCounter: 1 } }), T0 + 1000);   // the ice lands
    m5.update(upd(12, { 0: { cHP: 900, dmgCounter: 1 } }, { 0: { cHP: 4000, atkCounter: 1, isAutoAtk: true } }), T0 + 2000);   // an attack started before it; the next one starts slowed
    m5.update(upd(12, { 0: { cHP: 600, dmgCounter: 2 } }, { 0: { cHP: 4000, atkCounter: 2, isAutoAtk: true } }), T0 + 5000);   // the slowed attack lands for 300
    const row = m5.snapshot(T0 + 5000).players.A.abilities["/abilities/ice"];
    // Slowed by 25% its interval is 1 / 0.75 as long: a third more attacks would have fitted, 100 of damage.
    assert.ok(Math.abs(row.prevented - 100) < 1e-6, `prevented by the slow, got ${row.prevented}`);
    assert.deepEqual(Object.keys(row.preventedBy), ["A"]);
    console.log("a slow's prevented damage checks out");
}

// 0.2.74: Smite's share of a hit follows the target's max HP: all of the line from 10,000 HP, half of it at 5,000,
// whether or not the game data calls the monster a boss.
{
    const smiteOn = maxHp => { const tm = createMeter({ ability: h => info[h] || null, isBoss: () => false });
        tm.newBattle({ type: "new_battle", battleId: 131, wave: 1, players: [player("Tal", 1, 1000, "", { smite: 0.08 })], monsters: [monster("Dragon", maxHp)] }, 0);
        tm.update(upd(131, { 0: { atkCounter: 1, isAutoAtk: true } }, { 0: { cHP: maxHp - 1000, dmgCounter: 1 } }), 1000);
        return tm.snapshot(1000).players.Tal.abilities.smite.added; };
    assert.ok(Math.abs(smiteOn(90000) - 1000 * 0.08 / 1.08) < 1e-6, "full value past 10,000 max HP");
    assert.ok(Math.abs(smiteOn(10000) - 1000 * 0.08 / 1.08) < 1e-6, "full value at 10,000 max HP");
    assert.ok(Math.abs(smiteOn(5000) - 1000 * 0.04 / 1.04) < 1e-6, "half the line at 5,000 max HP");
    console.log("Smite follows the target's max HP");
}

// Talisman lines (test server, 2026-11-25): rows of their own on the player wearing them.
{
    const tm = createMeter({ ability: h => info[h] || null, isBoss: h => h === "/monsters/boss" });
    const solo = (n, monsters, cs) => ({ type: "new_battle", battleId: 31, wave: n, players: [player("Tal", 1, 1000, "", cs)], monsters });
    const cs = { overkill: 0.5, smite: 0.25, echo: 0.2, fortify: 0.05, consistency: 0.2 };
    tm.newBattle(solo(1, [monster("Rat", 300), monster("Rat", 100)], cs), 0);
    // A plain crit of 200 on the first rat teaches the crit; then a crit kills the second (100 HP): 200 - 100 over,
    // half of it (50) banked.
    tm.update(upd(31, { 0: { atkCounter: 1, isAutoAtk: true } }, { 0: { cHP: 100, dmgCounter: 1, critCounter: 1 } }), 1000);
    tm.update(upd(31, { 0: { atkCounter: 2, isAutoAtk: true } }, { 1: { cHP: 0, dmgCounter: 1, critCounter: 1 } }), 2000);
    // A miss keeps the store; the next hit that lands carries all 50.
    tm.update(upd(31, { 0: { atkCounter: 3, isAutoAtk: true } }, { 0: { cHP: 100, dmgCounter: 2 } }), 3000);
    tm.update(upd(31, { 0: { atkCounter: 4, abilityHrid: "/abilities/water_strike" } }, { 0: { cHP: 10, dmgCounter: 3 } }), 4000);
    let me = tm.snapshot(4000).players.Tal;
    assert.equal(Math.round(me.abilities.overkill.added), 50, "Overkill: half of the crit's excess, landed on the next hit");
    assert.equal(me.abilities.overkill.casts, 1);
    // Crit rate (2026-11-28): the marker moving onto the new number is a crit; a miss is not a landed hit.
    // Four autos (the message names the NEXT action): crit, crit that kills, miss, plain hit.
    assert.deepEqual([me.abilities.auto.crits, me.abilities.auto.critable, me.crits, me.critable], [2, 3, 2, 3]);
    assert.ok(me.abilities.consistency.added > 0, "Consistency on auto attacks");
    // 0.2.74: Smite follows the target's max HP, so a 300 HP rat earns 3% of the line: a little, not nothing.
    assert.ok(me.abilities.smite.added > 0 && me.abilities.smite.added < me.abilities.consistency.added / 10, "Smite on a small monster is small");
    // Water Strike with two damage numbers on the target: Echo's repeat, a x 1.5 on the 10 damage, shared with the
    // Smite on the same hit (0.25 x 300 / 10,000 on this rat): together 10 x (1 - 1 / (1.5 x 1.0075)), Echo's part
    // the mean of going first and going last (0.2.79; a flat third of the damage before).
    const smiteBefore = me.abilities.smite.added;
    tm.update(upd(31, { 0: { atkCounter: 5, isAutoAtk: true } }, { 0: { cHP: 0, dmgCounter: 5 } }), 5000);
    me = tm.snapshot(5000).players.Tal;
    assert.equal(me.abilities.echo.casts, 1);
    { const a = 1.5, b = 1.0075, echoPart = 10 * 0.5 * (1 + b) / 2 / (a * b), smitePart = 10 * 0.0075 * (1 + a) / 2 / (a * b);
      assert.ok(Math.abs(me.abilities.echo.added - echoPart) < 1e-9, `Echo's share ${me.abilities.echo.added} against ${echoPart}`);
      assert.ok(Math.abs(me.abilities.smite.added - smiteBefore - smitePart) < 1e-9, "Smite's share of the same hit");
      assert.ok(me.abilities.echo.added < 10 / 3 && Math.abs(echoPart + smitePart - 10 * (1 - 1 / (a * b))) < 1e-9); }
    // A boss: Smite's share of a hit is 0.25 / 1.25 when nothing else is credited... with Consistency beside it the
    // two shares add up to 1 - 1 / (1.25 x 1.2).
    tm.newBattle(solo(2, [{ ...monster("Boss", 5000), combatDetails: {} }], cs), 6000);
    tm.update(upd(31, { 0: { atkCounter: 1, isAutoAtk: true } }, { 0: { cHP: 4700, dmgCounter: 1 } }), 7000);
    me = tm.snapshot(7000).players.Tal;
    const before = me.abilities.consistency.added;
    assert.ok(me.abilities.smite.added > 0);
    // Fortify: the boss lands two hits; the second meets one stack (resistance + 5% of its base, here armor 100).
    const tf = createMeter({ ability: h => info[h] || null });
    const tank = { ...player("Tal", 1, 1000, "", { fortify: 0.5 }) }; tank.combatDetails.totalArmor = 100;
    tf.newBattle({ type: "new_battle", battleId: 32, wave: 1, players: [tank], monsters: [monster("Rat", 300)] }, 0);
    tf.update(upd(32, { 0: { cHP: 900, dmgCounter: 1 } }, { 0: { atkCounter: 1 } }), 1000);
    assert.ok(!tf.snapshot(1000).players.Tal.abilities.fortify, "the first hit meets no stack");
    tf.update(upd(32, { 0: { cHP: 800, dmgCounter: 2 } }, { 0: { atkCounter: 2 } }), 2000);
    // armor 100 -> 150: the hit of 100 would have been 100 x (100/200) / (100/250) = 125 without it.
    assert.ok(Math.abs(tf.snapshot(2000).players.Tal.abilities.fortify.prevented - 25) < 1e-6, "Fortify: one stack on the second hit");
    tf.update(upd(32, { 0: { cHP: 700, dmgCounter: 3 } }, { 0: { atkCounter: 3 } }), 9000);
    assert.ok(Math.abs(tf.snapshot(9000).players.Tal.abilities.fortify.prevented - 25) < 1e-6, "the stacks ran out after 5 s");
    void before;
    console.log("talisman rows: ok");
}

// Finisher (the Taurus Slasher, test server 2026-12-13): +30% on a hit at an enemy below half its HP, the hitter's own row.
{
    const fm = createMeter({ ability: h => info[h] || null });
    fm.newBattle({ type: "new_battle", battleId: 33, wave: 1, players: [player("Fin", 1, 1000, "", { finisher: 0.3 })], monsters: [monster("Rat", 1000)] }, 0);
    // From full HP (1000 -> 400): not below half as the hit rolled, nothing to Finisher.
    fm.update(upd(33, { 0: { atkCounter: 1, isAutoAtk: true } }, { 0: { cHP: 400, dmgCounter: 1 } }), 1000);
    assert.ok(!fm.snapshot(1000).players.Fin.abilities.finisher, "no Finisher above half HP");
    // From 400 of 1000: its share of the 130 is 0.3 / 1.3, 30.
    fm.update(upd(33, { 0: { atkCounter: 2, isAutoAtk: true } }, { 0: { cHP: 270, dmgCounter: 2 } }), 2000);
    assert.ok(Math.abs(fm.snapshot(2000).players.Fin.abilities.finisher.added - 30) < 1e-9, "Finisher: 0.3 / 1.3 of the hit");
    console.log("finisher row: ok");
}

// 0.2.54, the operator's recording of 2026-12-24 with thorns on both players: one breath hits both, the monster loses
// one figure. Shared by their thorns figures at first, then by each one's average thorns hit.
{
    const both = { type: "new_battle", battleId: 51, wave: 1, players: [player("Big", 1, 2000, "", { physicalThorns: 0.015, elementalThorns: 0.015 }), player("Small", 2, 2800, "", { parry: 0.084, physicalThorns: 0.005, elementalThorns: 0.005 })], monsters: [monster("Dragon", 30000)] };
    const bm = createMeter({ ability: h => info[h] || null });
    bm.newBattle(both, 0);
    bm.update(upd(51, { 0: { cHP: 1900, dmgCounter: 1 }, 1: { cHP: 2700, dmgCounter: 1 } }, { 0: { cHP: 29960, atkCounter: 1, dmgCounter: 1 } }), 1000);
    let b = bm.snapshot(1000);
    assert.equal(b.unassigned, 0, "two thorns holders hit by one attack share the monster's loss");
    assert.equal(b.players.Big.abilities.thorns.dmg, 30); assert.equal(b.players.Small.abilities.thorns.dmg, 10);
    bm.update(upd(51, { 0: { cHP: 1800, dmgCounter: 2 }, 1: { cHP: 2600, dmgCounter: 2 } }, { 0: { cHP: 29940, atkCounter: 2, dmgCounter: 2 } }), 2000);
    b = bm.snapshot(2000);
    assert.equal(b.players.Big.abilities.thorns.dmg + b.players.Small.abilities.thorns.dmg, 60, "the total stays what the monster lost");
    assert.equal(b.players.Big.abilities.thorns.dmg, 45); assert.equal(b.unassigned, 0);
    console.log("two thorns holders, one attack: ok");
}
// 0.2.88, the operator's recording of 2026-12-29. Messages missed in a dropped connection: a unit's attack counter up
// by more than one in a message that takes HP off a monster. That HP is lost while offline, nobody's and no gap.
{
    const om = createMeter({ ability: h => info[h] || null });
    om.newBattle(wave(88, 1, [monster("Dragon", 30000), monster("Colossus", 3000)]), 0);
    om.update(upd(88, { 0: { atkCounter: 1, abilityHrid: "/abilities/water_strike" } }, { 0: { cHP: 29000, dmgCounter: 1 } }), 1000);
    om.update(upd(88, { 0: { atkCounter: 6, abilityHrid: "/abilities/water_strike" } }, { 0: { cHP: 500, dmgCounter: 12 } }), 5000);
    om.update(upd(88, {}, { 1: { cHP: 0, atkCounter: 2, dmgCounter: 2 } }), 6000);
    om.update(upd(88, { 0: { atkCounter: 7, abilityHrid: "/abilities/water_strike" } }, { 0: { cHP: 0, dmgCounter: 13 } }), 7000);
    om.newBattle(wave(88, 2, [monster("Crab", 500)]), 8000);
    const so = om.close();
    assert.equal(so.players.Mage.dealt, 1500, "only what was seen dealt is credited"); assert.equal(so.offline, 31500); assert.equal(so.unassigned, 0);
    assert.deepEqual([so.check.waves, so.check.balanced, so.check.gap], [1, 1, 0]);
    // A player the monster's attack has just blinded shows a counter rise without attacking: the thorns still answer.
    const tm = createMeter({ ability: h => info[h] || null });
    tm.newBattle({ type: "new_battle", battleId: 89, wave: 1, players: [player("Thorny", 1, 2000, "", { physicalThorns: 0.012, elementalThorns: 0.012 }), player("Parrier", 2, 2000, "", { parry: 0.08 }), player("Other", 3, 2000, "")], monsters: [monster("Empress", 15000)] }, 0);
    tm.update(upd(89, { 0: { cHP: 1901, dmgCounter: 1, atkCounter: 1, isBlinded: true }, 1: { cHP: 1962, dmgCounter: 1 }, 2: { cHP: 1954, dmgCounter: 1, atkCounter: 1, isBlinded: true } }, { 0: { cHP: 14999, atkCounter: 1, dmgCounter: 1 } }), 1000);
    const st = tm.snapshot(1000);
    assert.equal(st.unassigned, 0, "the thorns holder is credited"); assert.equal(st.players.Thorny.abilities.thorns.dmg, 1);
    // One thorns holder and a Parry holder who took the hit, against a monster with thorns of its own: the thorns.
    const pm = createMeter({ ability: h => info[h] || null });
    pm.newBattle({ type: "new_battle", battleId: 90, wave: 1, players: [player("Thorny", 1, 2000, "", { physicalThorns: 0.012, elementalThorns: 0.012 }), player("Parrier", 2, 2000, "", { parry: 0.08 })], monsters: [{ ...monster("Empress", 15000), combatDetails: { combatStats: { physicalThorns: 0.1, elementalThorns: 0.1 } } }] }, 0);
    pm.update(upd(90, { 0: { cHP: 1901, dmgCounter: 1 }, 1: { cHP: 1962, dmgCounter: 1 } }, { 0: { cHP: 14999, atkCounter: 1, dmgCounter: 1 } }), 1000);
    const sp = pm.snapshot(1000);
    assert.equal(sp.unassigned, 0, "one thorns holder beside a parrier who was hit"); assert.equal(sp.players.Thorny.abilities.thorns.dmg, 1);
    // 0.2.108 (operator's recording of 2026-12-30): the drop shows on one monster; the other, heard from a message later,
    // died in it with several damage numbers, one attack and no player listed. A lone number after a drop is a plain hit.
    for (const [numbers, offline, dealt] of [[7, 600, 0], [1, 100, 500]]) {
        const mt = createMeter({ ability: h => info[h] || null });
        mt.newBattle(wave(88, 1, [monster("Imp", 500), monster("Golem", 800)]), 0);
        mt.update(upd(88, { 1: { cHP: 2000, atkCounter: 4, isAutoAtk: true } }, { 1: { cHP: 700, dmgCounter: 5 } }), 4400);
        mt.update(upd(88, numbers > 1 ? {} : { 0: { cHP: 1000, atkCounter: 1, isAutoAtk: true } }, { 0: { cHP: 0, atkCounter: numbers > 1 ? 1 : 0, dmgCounter: numbers } }), 4545);
        const sl = mt.snapshot();
        assert.deepEqual([sl.offline, sl.unassigned, sl.players.Mage ? sl.players.Mage.dealt : 0], [offline, 0, dealt]);
    }
    console.log("offline HP and thorns under a blind: ok");
}

// 0.2.50, from the operator's duo recording of 2026-12-24 (a Parry holder and a player with thorns on a talisman).
{
    const duo = (id, mons) => ({ type: "new_battle", battleId: id, wave: 1, players: [player("Thorn", 1, 2000, "", { physicalThorns: 0.015, elementalThorns: 0.015 }), player("Sword", 2, 2800, "", { parry: 0.084 })], monsters: mons });
    const dm = createMeter({ ability: h => info[h] || null });
    dm.newBattle(duo(41, [monster("Dragon", 30000)]), 0);
    // An attack on both: each gets a damage number, the sword holder loses HP, the monster loses 8 to the thorns.
    dm.update(upd(41, { 0: { cHP: 2000, dmgCounter: 1 }, 1: { cHP: 2700, dmgCounter: 1 } }, { 0: { cHP: 29992, atkCounter: 1, dmgCounter: 1 } }), 1000);
    let d = dm.snapshot(1000);
    assert.equal(d.unassigned, 0, "two listed players with a counter each: the one with thorns and a number on them did it");
    assert.equal(d.players.Thorn.abilities.thorns.dmg, 8);
    // The sword holder parries (no number on them) and the counter hits for 900; the parry heals the ally lowest on HP: them.
    dm.update(upd(41, { 1: { cHP: 2800, dmgCounter: 1 } }, { 0: { cHP: 29092, atkCounter: 2, dmgCounter: 2 } }), 2000);
    d = dm.snapshot(2000);
    assert.equal(d.players.Sword.abilities.parry.dmg, 900);
    assert.equal(d.players.Sword.abilities.parry.heal, 100, "Parry's 100 is the parrier's healing");
    assert.equal(d.players.Sword.healDone, 100); assert.equal(d.players.Sword.healBy.parry, 100);
    // A parry at full HP heals the other player: both listed, neither with a number, the thorns holder up 100.
    dm.update(upd(41, { 0: { cHP: 1900, dmgCounter: 2 } }, { 0: { cHP: 29092, atkCounter: 3 } }), 3000);
    dm.update(upd(41, { 0: { cHP: 2000, dmgCounter: 2 }, 1: { cHP: 2800, dmgCounter: 1 } }, { 0: { cHP: 28092, atkCounter: 4, dmgCounter: 3 } }), 4000);
    d = dm.snapshot(4000);
    assert.equal(d.unassigned, 0, "the healed ally has no Parry and no number on them: the parry is the sword holder's");
    assert.equal(d.players.Sword.abilities.parry.dmg, 1900); assert.equal(d.players.Sword.healDone, 200); assert.equal(d.players.Thorn.healBy["Sword: parry"], 100);
    // A parry whose counter missed still heals; a gain that is not 100 and does not fill the player is not Parry's.
    dm.update(upd(41, { 0: { cHP: 1800, dmgCounter: 3 } }, { 0: { cHP: 28092, atkCounter: 5 } }), 5000);
    dm.update(upd(41, { 0: { cHP: 1900, dmgCounter: 3 }, 1: { cHP: 2800, dmgCounter: 1 } }, { 0: { cHP: 28092, atkCounter: 6, dmgCounter: 4 } }), 6000);
    dm.update(upd(41, { 0: { cHP: 1950, dmgCounter: 3 } }, { 0: { cHP: 28092, atkCounter: 7 } }), 7000);
    d = dm.snapshot(7000);
    assert.equal(d.players.Sword.healDone, 300, "the counter missed, the heal still landed"); assert.equal(d.players.Thorn.healBy["Sword: parry"], 200);
    // A parry and thorns in one message: the thorns holder gets their average thorns hit (8), the parry the rest.
    dm.update(upd(41, { 0: { cHP: 1900, dmgCounter: 4 }, 1: { cHP: 2800, dmgCounter: 1 } }, { 0: { cHP: 27084, atkCounter: 8, dmgCounter: 5 } }), 8000);
    d = dm.snapshot(8000);
    assert.equal(d.unassigned, 0); assert.equal(d.players.Thorn.abilities.thorns.dmg, 16); assert.equal(d.players.Sword.abilities.parry.dmg, 2900);
    // 0.2.51, the second duo recording: the monster has thorns from a buff (Spike Shell), which its card never shows.
    // The parry's counter hits for 700 and the thorns take 4 off the parrier, who carries a number; the ally is healed.
    const before = dm.snapshot(8000).players.Sword.abilities.parry.dmg;
    dm.update(upd(41, { 0: { cHP: 1800, dmgCounter: 5 } }, { 0: { cHP: 27084, atkCounter: 9 } }), 9000);
    dm.update(upd(41, { 0: { cHP: 1900, dmgCounter: 5 }, 1: { cHP: 2796, dmgCounter: 2 } }, { 0: { cHP: 26384, atkCounter: 10, dmgCounter: 6 } }), 10000);
    d = dm.snapshot(10000);
    assert.equal(d.unassigned, 0, "nobody else can answer for the monster's loss: the listed Parry holder did it");
    assert.equal(d.players.Sword.abilities.parry.dmg, before + 700); assert.equal(d.players.Thorn.healBy["Sword: parry"], 300);
    // The parrier lowest on HP heals themself while the thorns answer: one figure under 100, counter hit or missed.
    const done = d.players.Sword.healDone;
    dm.update(upd(41, { 1: { cHP: 2000, dmgCounter: 3 } }, { 0: { cHP: 26384, atkCounter: 11 } }), 11000);
    dm.update(upd(41, { 1: { cHP: 2094, dmgCounter: 4 } }, { 0: { cHP: 25884, atkCounter: 12, dmgCounter: 7 } }), 12000);
    dm.update(upd(41, { 1: { cHP: 2184, dmgCounter: 5 } }, { 0: { cHP: 25884, atkCounter: 13, dmgCounter: 8 } }), 13000);
    d = dm.snapshot(13000);
    assert.equal(d.players.Sword.healDone, done + 94 + 90, "what is left of the 100 after the monster's thorns is Parry's heal");
    assert.equal(d.unassigned, 0);
    console.log("duo counters and Parry's heal: ok");
}

// Mayhem and Pierce (the patch of 2026-12-23): an auto attack at the last enemy deals 5% more (Mayhem) or carries 10% more
// armour penetration (Pierce), on the hitter's own rows; nothing while another enemy stands.
{
    const armoured = (name, hp) => ({ ...monster(name, hp), combatDetails: { totalArmor: 100, combatStats: {} } });
    const mm = createMeter({ ability: h => info[h] || null });
    mm.newBattle({ type: "new_battle", battleId: 51, wave: 1, players: [player("Flail", 1, 1000, "", { mayhem: 0.8 }), player("Bow", 2, 1000, "", { pierce: 0.25 })], monsters: [armoured("Rat", 1000), armoured("Crab", 1000)] }, 0);
    mm.update(upd(51, { 0: { atkCounter: 1, isAutoAtk: true } }, { 0: { cHP: 0, dmgCounter: 1 } }), 1000);
    let s2 = mm.snapshot(1000);
    assert.ok(!s2.players.Flail.abilities.mayhem, "two enemies standing as the flail swung: no Mayhem bonus");
    // The crab is the last one now. 105 from the flail: 5 is Mayhem's. 110 from the bow: armour 100 at 10% penetration
    // is 90.9, so the hit is 1 / 1.909 against 1 / 2 without: 4.545% of it.
    mm.update(upd(51, { 0: { atkCounter: 2, isAutoAtk: true } }, { 1: { cHP: 895, dmgCounter: 1 } }), 2000);
    mm.update(upd(51, { 1: { atkCounter: 1, isAutoAtk: true } }, { 1: { cHP: 785, dmgCounter: 2 } }), 2500);
    s2 = mm.snapshot(2500);
    assert.ok(Math.abs(s2.players.Flail.abilities.mayhem.added - 5) < 1e-9, "Mayhem: 0.05 / 1.05 of the hit");
    assert.ok(Math.abs(s2.players.Bow.abilities.pierce.added - 110 * (1 - 0.5 / (100 / (100 + 100 / 1.1)))) < 1e-9, "Pierce: what 10% armour penetration added");
    assert.ok(!s2.players.Bow.abilities.mayhem && !s2.players.Flail.abilities.pierce);
    console.log("mayhem and pierce rows: ok");
}
// 0.2.87: Mayhem's carried swing. A flail's auto misses the first enemy and lands on the next in the same message:
// that hit exists only because of Mayhem, so with nothing else on the hit the whole of it is Mayhem's. A plain hit on
// the second enemy with no miss before it is not, and neither is another player's auto in the same shape.
{
    const mm = createMeter({ ability: h => info[h] || null });
    const plain = (name, hp) => ({ ...monster(name, hp), combatDetails: { totalArmor: 0, combatStats: {} } });
    mm.newBattle({ type: "new_battle", battleId: 52, wave: 1, players: [player("Flail", 1, 1000, "", { mayhem: 0.8 }), player("Sword", 2, 1000, "")], monsters: [plain("Rat", 1000), plain("Crab", 1000), plain("Bat", 1000)] }, 0);
    mm.update(upd(52, { 0: { atkCounter: 1, isAutoAtk: true } }, { 0: { cHP: 1000, dmgCounter: 1 }, 1: { cHP: 800, dmgCounter: 1 } }), 1000);
    let s3 = mm.snapshot(1000);
    assert.equal(s3.players.Flail.dealt, 200); assert.equal(s3.players.Flail.misses, 1);
    assert.ok(Math.abs(s3.players.Flail.abilities.mayhem.added - 200) < 1e-9, "the carried hit is Mayhem's");
    // A miss that carries and misses again, then a plain hit on the first enemy: nothing more for Mayhem.
    mm.update(upd(52, { 0: { atkCounter: 2, isAutoAtk: true } }, { 0: { cHP: 1000, dmgCounter: 2 }, 1: { cHP: 800, dmgCounter: 2 } }), 2000);
    mm.update(upd(52, { 0: { atkCounter: 3, isAutoAtk: true } }, { 0: { cHP: 900, dmgCounter: 3 } }), 3000);
    // A chain: miss, carried miss, carried hit on the third.
    mm.update(upd(52, { 0: { atkCounter: 4, isAutoAtk: true } }, { 0: { cHP: 900, dmgCounter: 4 }, 1: { cHP: 800, dmgCounter: 3 }, 2: { cHP: 700, dmgCounter: 1 } }), 4000);
    s3 = mm.snapshot(4000);
    assert.ok(Math.abs(s3.players.Flail.abilities.mayhem.added - 500) < 1e-9, "200 + the chained 300, and nothing from the plain hit");
    // The same shape from a player without Mayhem is not credited.
    mm.update(upd(52, { 1: { atkCounter: 1, isAutoAtk: true } }, { 0: { cHP: 900, dmgCounter: 5 }, 1: { cHP: 700, dmgCounter: 4 } }), 5000);
    s3 = mm.snapshot(5000);
    assert.ok(!s3.players.Sword.abilities.mayhem && Math.abs(s3.players.Flail.abilities.mayhem.added - 500) < 1e-9);
    console.log("mayhem carried swing: ok");
}

const capture = arg("--capture");
if (capture) {
    const gd = JSON.parse(fs.readFileSync(arg("--game-data") || path.join(here, "..", "..", "metz-combat-simulator-source", "dist", "zone-site", "init_client_data.json"), "utf8")).abilityDetailMap;
    // A capture is the capture command's { rows: [[ms, message], ...] }, or the rows on their own (a slice cut out of one).
    const readRows = () => { const j = JSON.parse(fs.readFileSync(capture, "utf8")); return Array.isArray(j) ? j : j.rows; };
    const m2 = createMeter({ ability: h => (gd[h] ? meterAbilityInfo(gd[h]) : null) }), out = [];
    for (const [t, m] of readRows()) { if (m.type === "new_battle") { const c = m2.newBattle(m, t); if (c) out.push(c); } else if (m.type === "battle_updated") m2.update(m, t); }
    out.push(m2.close());
    // A reload in the middle of wave 30 of the first whole run: the old page's piece, then a new page from wave 31.
    const rows = readRows();
    const first = out.find(x => x.firstWave === 1 && x.lastWave >= 65);
    if (first) {
        const before = createMeter({ ability: h => (gd[h] ? meterAbilityInfo(gd[h]) : null) }), after = createMeter({ ability: h => (gd[h] ? meterAbilityInfo(gd[h]) : null) });
        let phase = 0, kept = null, inWave30 = 0;
        for (const [t, m] of rows) {
            if (m.battleId !== first.battleId) continue;
            if (phase === 0) { if (m.type === "new_battle") before.newBattle(m, t); else if (m.type === "battle_updated") { before.update(m, t); if (before.snapshot().lastWave === 30 && ++inWave30 === 20) { kept = JSON.parse(JSON.stringify(before.snapshot())); phase = 1; } } }
            else if (phase === 1) { if (m.type === "new_battle" && m.wave === 31) { after.newBattle(m, t); assert.equal(after.stitch(kept), true); phase = 2; } }
            else if (m.type === "new_battle") after.newBattle(m, t); else if (m.type === "battle_updated") after.update(m, t);
        }
        const whole = after.close(undefined, true);
        assert.equal(whole.firstWave, 1); assert.equal(whole.waves, whole.lastWave, "no wave missing after the stitch");
        const lost = first.monsterHpLost - whole.monsterHpLost;
        assert.ok(lost > 0 && lost < first.monsterHpLost * 0.02, "only the rest of wave 30 is missing");
        assert.equal(whole.check.balanced, whole.check.waves - 0, "every wave counted as finished still checks out");
        console.log(`capture stitch: waves 1-${whole.lastWave} whole after a reload in wave 30, ${lost} HP of wave 30 not seen, ${whole.check.balanced}/${whole.check.waves} waves checked`);
    }
    for (const x of out) {
        const credited = Object.values(x.players).reduce((a, p) => a + p.dealt, 0);
        assert.equal(credited, x.monsterHpLost, `battle ${x.battleId}: every HP lost credited`);
        assert.equal(x.check.balanced, x.check.waves, `battle ${x.battleId}: every finished wave checks out`);
        console.log(`capture battle ${x.battleId}: waves ${x.firstWave}-${x.lastWave}, ${credited} HP credited, ${x.check.balanced}/${x.check.waves} waves checked`);
    }
}

// Low HP time (0.2.28): the time between messages, credited by the HP each living player held; overall and per wave.
{
    const lp = (name, id, hp) => ({ isPlayer: true, character: { id, name }, name, currentHitpoints: hp, maxHitpoints: hp, attackAttemptCounter: 0, damageSplatCounter: 0, preparingAbilityHrid: "", isPreparingAutoAttack: true, combatDetails: { combatStats: {} } });
    const lm = createMeter({ ability: () => null });
    lm.newBattle({ type: "new_battle", battleId: 90, wave: 7, players: [lp("A", 1, 1000)], monsters: [monster("Imp", 5000)] }, 0);
    const lu = (pMap, mMap, at) => lm.update({ type: "battle_updated", battleId: 90, pMap, mMap }, at);
    lu({ 0: { cHP: 1000 } }, { 0: { cHP: 4900, dmgCounter: 1 } }, 10000);
    lu({ 0: { cHP: 400 } }, { 0: { cHP: 4900, atkCounter: 1 } }, 20000);
    lu({ 0: { cHP: 400 } }, { 0: { cHP: 4800, dmgCounter: 2 } }, 30000);
    lu({ 0: { cHP: 200 } }, { 0: { cHP: 4800, atkCounter: 2 } }, 40000);
    lu({ 0: { cHP: 200 } }, { 0: { cHP: 4700, dmgCounter: 3 } }, 50000);
    const lowA = lm.snapshot(50000).players.A;
    assert.deepEqual(lowA.lowHp, [50000, 30000, 10000]);
    assert.deepEqual(lowA.lowByWave, { 7: [50000, 30000, 10000] });
    console.log("low HP time: ok");
}

// 0.2.30 (2026-12-02): the game names the counter stats physicalThorns / elementalThorns (a real new_battle: Stalactite
// Golem "physicalThorns":0.1). The meter read a "thorns" field the game never sends, so a thorny monster was not
// known to counter and the HP a player lost on hitting it went to "Own actions (HP cost)". And a player wearing
// thorns who dodged the swing still counters with thorns, not a parry.
{
    const tp = (name, id, hp, stats = {}) => ({ isPlayer: true, character: { id, name }, name, currentHitpoints: hp, maxHitpoints: hp, attackAttemptCounter: 0, damageSplatCounter: 0, preparingAbilityHrid: "", isPreparingAutoAttack: true, combatDetails: { combatStats: stats } });
    const golem = { ...monster("Golem", 5000), combatDetails: { combatStats: { physicalThorns: 0.1 } } };
    const tm = createMeter({ ability: () => null });
    tm.newBattle({ type: "new_battle", battleId: 91, wave: 1, players: [tp("A", 1, 1000), tp("B", 2, 1500, { physicalThorns: 0.2 })], monsters: [golem] }, 0);
    const tu = (pMap, mMap, at) => tm.update({ type: "battle_updated", battleId: 91, pMap, mMap }, at);
    // A's auto attack lands for 100 and the golem's thorns take 20 off A.
    tu({ 0: { cHP: 980, atkCounter: 1, isAutoAtk: true } }, { 0: { cHP: 4900, dmgCounter: 1 } }, 1000);
    // The golem swings at B and misses; B's thorns take 30 off the golem.
    tu({ 1: { cHP: 1500, dmgCounter: 1 } }, { 0: { cHP: 4870, atkCounter: 1, dmgCounter: 2 } }, 2000);
    const ts = tm.snapshot(2000), A = ts.players.A, B = ts.players.B;
    assert.equal(A.takenBy.Golem, 20, "the golem's thorns, under the golem");
    assert.equal(A.takenBy["Own actions (HP cost)"], undefined, "not an HP cost of A's own action");
    assert.equal(A.takenSub.Golem.thorns.amt, 20);
    assert.equal(B.abilities.thorns?.dmg, 30, "B's thorns on a dodged swing are thorns, not a parry");
    assert.equal(B.abilities.parry, undefined);
    console.log("thorns from the game's stat names: ok");
}

// 0.2.34: a buff cast that came as the wave's own last message (the party goes on casting after the kill) is counted
// once: the next wave does not name it again from its buff.
{
    const tp = (name, id, counter, buffs = {}) => ({ isPlayer: true, character: { id, name }, name, currentHitpoints: 1000, maxHitpoints: 1000, attackAttemptCounter: counter, damageSplatCounter: 0, preparingAbilityHrid: "", isPreparingAutoAttack: true, combatDetails: { combatStats: {} }, combatAbilities: [{ abilityHrid: "/abilities/elemental_affinity", level: 1 }], combatBuffMap: buffs });
    const tm = createMeter({ ability: () => null, buffSource: u => (u === "/buff_uniques/affinity" ? "/abilities/elemental_affinity" : null) });
    tm.newBattle({ type: "new_battle", battleId: 93, wave: 1, players: [tp("A", 1, 0)], monsters: [monster("Imp", 500)] }, 200000);
    const tu = (pMap, mMap, at) => tm.update({ type: "battle_updated", battleId: 93, pMap, mMap }, at);
    // The kill; A starts casting the buff.
    tu({ 0: { cHP: 1000, atkCounter: 1, abilityHrid: "/abilities/elemental_affinity", int: 180e6 } }, { 0: { cHP: 0, dmgCounter: 1 } }, 201500);
    // The buff lands after the kill, with a message of its own: the wave's last.
    tu({ 0: { cHP: 1000, cMP: 900, atkCounter: 2, isAutoAtk: true, int: 1500e6 } }, {}, 201680);
    // The next wave: the counter moved once more (the restart), and the buff is on the card with its start 40 ms before that last message.
    const buffs = { x: { uniqueHrid: "/buff_uniques/affinity", startTime: new Date(201640).toISOString(), duration: 20e9 } };
    tm.newBattle({ type: "new_battle", battleId: 93, wave: 2, players: [tp("A", 1, 3, buffs)], monsters: [monster("Imp", 500)] }, 204500);
    const A = tm.snapshot(204500).players.A, row = A.abilities["/abilities/elemental_affinity"];
    assert.equal(row.casts, 1, "the cast is counted once, from its own message");
    assert.equal(row.gapCasts, 1, "as a cast between waves (0.2.35: it came after the last kill), and not again from the buff at the next wave");
    assert.deepEqual(A.gap, { waves: 1, actions: 1, casts: { "/abilities/elemental_affinity": 1 } }, "the one the new wave adds to the counter is not an action");
    // A cast of the same ability a cooldown later, with no message of its own, is still named.
    tu({ 0: { cHP: 1000, atkCounter: 4, isAutoAtk: true, int: 1500e6 } }, { 0: { cHP: 0, dmgCounter: 1 } }, 226000);
    const later = { x: { uniqueHrid: "/buff_uniques/affinity", startTime: new Date(227000).toISOString(), duration: 20e9 } };
    tm.newBattle({ type: "new_battle", battleId: 93, wave: 3, players: [tp("A", 1, 6, later)], monsters: [monster("Imp", 500)] }, 229000);
    const A2 = tm.snapshot(229000).players.A;
    assert.equal(A2.abilities["/abilities/elemental_affinity"].casts, 2);
    assert.equal(A2.abilities["/abilities/elemental_affinity"].gapCasts, 2, "a buff that started well after the last counted cast is a new one");
    assert.equal(A2.gap.actions, 2, "the counter rose 2 at the new wave: the wave's own one, and that cast");
}
// 0.2.35: what the players do after a wave's last kill is counted between waves from the game's own messages (a mage's
// cast at nothing sends one; another player's swings at nothing ride along in it), the new wave's own +1 on the counter
// is not an action, and a swing that ended after the kill is out of the swing timing.
{
    const tp = (name, id, atk) => ({ isPlayer: true, character: { id, name }, name, currentHitpoints: 1000, maxHitpoints: 1000, currentManapoints: 1000, maxManapoints: 1000, attackAttemptCounter: atk, damageSplatCounter: 0, preparingAbilityHrid: name === "M" ? "/abilities/water_strike" : "", isPreparingAutoAttack: name !== "M", combatDetails: { combatStats: {} }, combatAbilities: name === "M" ? [{ abilityHrid: "/abilities/water_strike", level: 10 }] : [] });
    const tm = createMeter({ ability: () => null, buffSource: () => null });
    tm.newBattle({ type: "new_battle", battleId: 94, wave: 1, players: [tp("M", 1, 0), tp("W", 2, 0)], monsters: [monster("Imp", 500)] }, 300000);
    const tu = (pMap, mMap, at) => tm.update({ type: "battle_updated", battleId: 94, pMap, mMap }, at);
    tu({ 1: { cHP: 1000, atkCounter: 1, isAutoAtk: true, int: 1500e6 } }, { 0: { cHP: 300, dmgCounter: 1 } }, 301500);
    // On time, and the kill.
    tu({ 1: { cHP: 1000, atkCounter: 2, isAutoAtk: true, int: 1500e6 } }, { 0: { cHP: 0, dmgCounter: 2 } }, 303000);
    // After the kill: the mage casts at nothing with a message of its own, in which W's two swings at nothing show.
    tu({ 0: { cHP: 1000, cMP: 990, atkCounter: 1, abilityHrid: "/abilities/water_strike", int: 1800e6 }, 1: { cHP: 1000, atkCounter: 4, isAutoAtk: true, int: 1500e6 } }, {}, 304900);
    tm.newBattle({ type: "new_battle", battleId: 94, wave: 2, players: [tp("M", 1, 2), tp("W", 2, 6)], monsters: [monster("Imp", 500)] }, 306000);
    const s = tm.snapshot(306000), M = s.players.M, Wp = s.players.W;
    assert.deepEqual(M.gap, { waves: 1, actions: 1, casts: { "/abilities/water_strike": 1 } }, "the mage's cast at nothing, from its message; the wave's own +1 is not one");
    assert.equal(M.abilities["/abilities/water_strike"].casts, 1); assert.equal(M.abilities["/abilities/water_strike"].gapCasts, 1);
    assert.deepEqual(Wp.gap, { waves: 1, actions: 3, casts: { auto: 1 } }, "two swings shown in the mage's message and one more no message showed");
    assert.equal(Wp.abilities.auto.casts, 3); assert.equal(Wp.abilities.auto.gapCasts, 1);
    assert.equal(Wp.timing.sw[0], 1, "the swing reported after the kill is not in the swing timing"); assert.equal(Wp.timing.sw[1], 0, "and the one before it was on time");
    console.log("between waves from the game's messages: ok");
}
// 0.2.31: every player acting in one message counts a use; a wave's fighting and transition; actions between waves,
// a cast named from a buff that started in the gap; first actions; a parry whose counter hit a thorny monster; the log.
{
    const tp = (name, id, hp, stats = {}, buffs = {}) => ({ isPlayer: true, character: { id, name }, name, currentHitpoints: hp, maxHitpoints: hp, attackAttemptCounter: 0, damageSplatCounter: 0, preparingAbilityHrid: "", isPreparingAutoAttack: true, combatDetails: { combatStats: stats }, combatAbilities: name === "A" ? [{ abilityHrid: "/abilities/water_strike", level: 1 }] : [], combatBuffMap: buffs });
    const thorny = name => ({ ...monster(name, 1000), combatDetails: { combatStats: { physicalThorns: 0.1 } } });
    const log = [];
    const tm = createMeter({ ability: () => null, buffSource: u => (u === "/buff_uniques/strike_buff" ? "/abilities/water_strike" : null), onTiming: c => log.push(c) });
    tm.newBattle({ type: "new_battle", battleId: 92, wave: 1, players: [tp("A", 1, 1000), tp("B", 2, 1500, { parry: 0.1 })], monsters: [thorny("Golem")] }, 100000);
    const tu = (pMap, mMap, at) => tm.update({ type: "battle_updated", battleId: 92, pMap, mMap }, at);
    // Both act in one message (the wave's opening batch): two uses.
    tu({ 0: { cHP: 1000, atkCounter: 1, isAutoAtk: true, int: 1500e6 }, 1: { cHP: 1500, atkCounter: 1, isAutoAtk: true, int: 1400e6 } }, {}, 100300);
    // A's next swing lands on time.
    tu({ 0: { cHP: 1000, atkCounter: 2, isAutoAtk: true, int: 1500e6 } }, { 0: { cHP: 900, dmgCounter: 1 } }, 101800);
    // The golem swings at B, B parries: the golem loses HP to the parry and B loses 20 to the golem's thorns.
    tu({ 1: { cHP: 1480, dmgCounter: 1 } }, { 0: { cHP: 600, atkCounter: 1, dmgCounter: 2 } }, 102500);
    // The last kill.
    tu({ 0: { cHP: 1000, atkCounter: 3, isAutoAtk: true, int: 1500e6 } }, { 0: { cHP: 0, dmgCounter: 3 } }, 103300);
    // Next wave, 3 s later: A's counter moved 2 between waves, and A's Water Strike buff started in the gap.
    const t0 = 106300, buffs = { x: { uniqueHrid: "/buff_uniques/strike_buff", startTime: new Date(t0 - 1000).toISOString(), duration: 10e9 } };
    tm.newBattle({ type: "new_battle", battleId: 92, wave: 2, players: [{ ...tp("A", 1, 1000, {}, buffs), attackAttemptCounter: 5 }, { ...tp("B", 2, 1480, { parry: 0.1 }), attackAttemptCounter: 1 }], monsters: [monster("Imp", 500)] }, t0);
    const s = tm.snapshot(t0), A = s.players.A, B = s.players.B;
    assert.equal(A.abilities.auto.casts, 3, "the opening batch counts A's use");
    assert.equal(B.abilities.auto.casts, 1, "and B's");
    assert.equal(s.fightMs, 3300, "wave 1 fought from its start to the last kill");
    assert.equal(s.gapMs, 3000, "then waited for the next wave");
    assert.deepEqual(A.gap, { waves: 1, actions: 1, casts: { "/abilities/water_strike": 1 } }, "0.2.35: the counter rose 2, one of them the new wave's own");
    assert.equal(A.abilities["/abilities/water_strike"].gapCasts, 1);
    assert.equal(B.gap.actions, 0);
    assert.equal(A.timing.fa[0], 1); assert.equal(A.timing.fa[1], 300, "first auto 300 ms after the wave began");
    assert.equal(A.timing.sw[0], 2); assert.equal(A.timing.sw[1], 0, "both swings on their interval");
    assert.equal(B.takenSub.Golem.thorns.amt, 20, "the golem's thorns, not its attack");
    assert.equal(B.abilities.parry.dmg, 300);
    tm.close(110000);
    assert.equal(log.reduce((a, c) => a + c.rows.length, 0), 4, "four actions logged");
    assert.deepEqual(log[0].rows[0], [300, 1, 0, 0, 1500]);
    console.log("0.2.31 counts: ok");
}

// 0.2.36: the task monster read from critical hits, and the Task Badge row.
{
    const saved = [];
    const tm = createMeter({ ability: h => info[h] || null, onTask: (name, hrid, isTask) => saved.push([name, hrid, isTask]) });
    // A slash player whose top auto attack is 100 (a crit, with no crit damage, is 100 or 101) and a 20% task badge.
    const slash = (name, id, stats = {}) => { const p = player(name, id, 1000, "", { combatStyleHrids: ["/combat_styles/slash"], damageType: "/damage_types/physical", ...stats }); p.combatDetails.slashMaxDamage = 100; return p; };
    const start = (m, id, at, n = 1) => m.newBattle({ type: "new_battle", battleId: id, wave: n, players: [slash("Tal", 1, { taskDamage: 0.2 }), slash("Pal", 2)], monsters: [monster("Rat", 9000), monster("Bat", 9000)] }, at);
    start(tm, 41, 0);
    let n = 0, rat = 9000, bat = 9000, dR = 0, dB = 0, id = 41;
    const hitOn = m => (who, mon, dmg, crit, at) => { n++; const u = mon === 0 ? { cHP: (rat -= dmg), dmgCounter: ++dR } : { cHP: (bat -= dmg), dmgCounter: ++dB }; if (crit) u.critCounter = u.dmgCounter; m.update(upd(id, { [who]: { atkCounter: who === 0 ? n : 1, isAutoAtk: true } }, { [mon]: u }), at); };
    const hit = hitOn(tm);
    const row = at => tm.snapshot(at).players.Tal.abilities.taskDamage;
    hit(0, 0, 60, false, 1000); hit(0, 0, 50, false, 2000);
    assert.equal(row(2000), undefined, "nothing credited while the monster is unread");
    assert.equal(tm.tasks.Tal["/monsters/rat"].v, -1);
    hit(0, 0, 121, true, 3000);
    assert.equal(tm.tasks.Tal["/monsters/rat"].v, 1, "one task-sized crit: the rat is a task monster");
    assert.deepEqual(saved, [["Tal", "/monsters/rat", true]], "and the answer is handed over to be kept");
    // The three hits so far were held: 231 damage, a sixth of it the badge's (0.2 of 1.2).
    assert.ok(Math.abs(row(3000).added - 231 / 6) < 1e-9, "the held hits are credited from the first one");
    assert.deepEqual(row(3000).byMonN, { Rat: 3 });
    hit(0, 0, 72, false, 5000);
    assert.ok(Math.abs(row(5000).byMon.Rat - 303 / 6) < 1e-9, "a hit on a known task monster is credited at once");
    // The bat: a hit, then a crit at the plain figure. Not a task; what was held is dropped.
    hit(0, 1, 40, false, 6000); hit(0, 1, 100, true, 7000);
    assert.equal(tm.tasks.Tal["/monsters/bat"].v, 0, "a plain crit: not a task monster");
    hit(0, 1, 90, false, 8000);
    let r = row(8000);
    assert.deepEqual(Object.keys(r.byMon), ["Rat"], "nothing for the bat");
    assert.deepEqual(r.byMonN, { Rat: 4 });
    assert.ok(Math.abs(r.added - 303 / 6) < 1e-9); assert.ok(Math.abs(r.addedBy.Tal - 303 / 6) < 1e-9);
    assert.equal(tm.snapshot(8000).players.Tal.taskDmg, 0.2, "the badge's size is kept for the row");
    assert.equal(r.dmg, 0); assert.equal(r.hits, 0, "the row has no hits of its own: the totals do not count it");
    // A player with no badge is never looked at.
    hit(1, 0, 120, true, 9000);
    assert.equal(tm.tasks.Pal, undefined);
    assert.equal(tm.snapshot(9000).players.Pal.abilities.taskDamage, undefined);
    // A crit that fits neither figure says nothing.
    hit(0, 0, 150, true, 15000);
    assert.equal(tm.tasks.Tal["/monsters/rat"].v, 1);
    // The task is done: two plain crits in a row turn the answer, and the hits after add nothing.
    hit(0, 0, 100, true, 21000);
    assert.equal(tm.tasks.Tal["/monsters/rat"].v, 1, "one plain crit does not turn a settled answer");
    hit(0, 0, 101, true, 22000);
    assert.equal(tm.tasks.Tal["/monsters/rat"].v, 0, "two do");
    assert.deepEqual(saved.at(-1), ["Tal", "/monsters/rat", false], "and the kept answer is taken back");
    const before = row(22000).added;
    hit(0, 0, 80, false, 23000);
    assert.equal(row(23000).added, before);
    // A new task on the bat, taken after it read "not a task": one task-sized crit is enough again.
    hit(0, 1, 120, true, 30000);
    assert.equal(tm.tasks.Tal["/monsters/bat"].v, 1);
    tm.close(31000);

    // What is held outlasts the session: hits in one run, the crit in the next, all of it paid then.
    const t2 = createMeter({ ability: h => info[h] || null }); n = 0; rat = bat = 9000; dR = dB = 0; id = 51;
    start(t2, 51, 0); const hit2 = hitOn(t2);
    hit2(0, 0, 60, false, 1000); hit2(0, 0, 60, false, 2000);
    const first = t2.close(3000);
    assert.equal(first.players.Tal.abilities.taskDamage, undefined);
    n = 0; rat = bat = 9000; dR = dB = 0; id = 52; start(t2, 52, 10000);
    hit2(0, 0, 120, true, 11000);
    r = t2.snapshot(11000).players.Tal.abilities.taskDamage;
    assert.ok(Math.abs(r.added - 240 / 6) < 1e-9, "the first run's held hits are paid when the answer comes");
    assert.deepEqual(r.byMonN, { Rat: 3 });
    t2.close(12000);

    // Our own tasks come from the game's list: a task on it counts from the first hit, with no crit needed; when it
    // leaves the list it stops at once; a monster not on it is still read from the crits.
    const mine = new Set(["/monsters/rat"]);
    const t3 = createMeter({ ability: h => info[h] || null, taskKnown: (name, hrid) => (name !== "Tal" ? -1 : mine.has(hrid) ? 1 : 0) }); n = 0; rat = bat = 9000; dR = dB = 0; id = 61;
    start(t3, 61, 0); const hit3 = hitOn(t3), row3 = at => t3.snapshot(at).players.Tal.abilities.taskDamage;
    hit3(0, 0, 60, false, 1000);
    assert.ok(Math.abs(row3(1000).added - 10) < 1e-9, "the first hit on a listed task monster is credited");
    hit3(0, 0, 100, true, 2000); hit3(0, 0, 100, true, 3000);
    assert.equal(t3.tasks.Tal["/monsters/rat"].v, 1, "a listed task is not read from its crits");
    hit3(0, 1, 40, false, 4000); hit3(0, 1, 121, true, 5000);
    assert.equal(t3.tasks.Tal["/monsters/bat"].v, 1, "a monster not on the list is still read");
    assert.ok(Math.abs(row3(5000).byMon.Bat - 161 / 6) < 1e-9);
    mine.clear();
    const was = row3(5000).byMon.Rat;
    hit3(0, 0, 60, false, 6000);
    assert.equal(t3.tasks.Tal["/monsters/rat"].v, 0, "off the list: over at once");
    assert.equal(row3(6000).byMon.Rat, was);
    t3.close(7000);

    // A kept answer: after a reload the first hit counts.
    const t4 = createMeter({ ability: h => info[h] || null, taskSaved: () => ({ Tal: { "/monsters/rat": 1 } }) }); n = 0; rat = bat = 9000; dR = dB = 0; id = 71;
    start(t4, 71, 0); hitOn(t4)(0, 0, 60, false, 1000);
    assert.ok(Math.abs(t4.snapshot(1000).players.Tal.abilities.taskDamage.added - 10) < 1e-9);
    t4.close(2000);
    console.log("task monster from crits: ok");
}

// 0.2.49: a planet has no waves and gives every fight the next battle id (from 1 each time the action starts), so
// the fights that follow each other are one session, the stretch. A dungeon wave and a planet fight are never one
// session, even with the same id.
{
    const solo = (battleId, hp = 1000) => ({ type: "new_battle", battleId, wave: 0, players: [player("Mage", 1, hp, "")], monsters: [monster("Imp", 400)] });
    const kill = (m, id, n, at) => m.update(upd(id, { 0: { cHP: 1000, atkCounter: n, isAutoAtk: true } }, { 0: { cHP: 0, dmgCounter: 1 } }), at);
    const m = createMeter({ ability: () => null });
    assert.equal(m.newBattle(solo(1), 0), null); m.update(upd(1, { 0: { cHP: 1000, atkCounter: 1, isAutoAtk: true } }, { 0: { cHP: 0, dmgCounter: 1 } }), 1000);
    assert.equal(m.newBattle(solo(2), 2000), null, "the next fight carries the stretch on");
    assert.equal(m.update(upd(1, { 0: { cHP: 1000, atkCounter: 2, isAutoAtk: true } }, { 0: { cHP: 0, dmgCounter: 1 } }), 2500), false, "a message of the fight before is not this fight's");
    m.update(upd(2, { 0: { cHP: 1000, atkCounter: 1, isAutoAtk: true } }, { 0: { cHP: 0, dmgCounter: 1 } }), 3000);
    assert.equal(m.newBattle(solo(3), 4000), null);
    let s = m.snapshot();
    assert.deepEqual([s.stretch, s.battleId, s.fight, s.waves, s.players.Mage.dealt, s.check.waves, s.check.balanced, s.combatMs], [true, 1, 3, 3, 800, 2, 2, 4000], "three fights, one session, time without a break");
    // A dungeon wave with the id the stretch is at: another session. Then a planet fight with the run's id: another again.
    const closed = m.newBattle(wave(3, 1, [monster("Crab", 500)]), 5000);
    assert.deepEqual([closed && closed.stretch, closed && closed.waves, m.session.stretch, m.session.battleId], [true, 3, undefined, 3], "the dungeon run closes the stretch");
    const run = m.newBattle(solo(3), 6000);
    assert.deepEqual([run && run.firstWave, run && run.stretch, m.session.stretch, m.session.fight], [1, undefined, true, 3], "a planet fight closes the run, same id or not");
    // The action started again (ids from 1), or ten quiet minutes: a new stretch.
    assert.equal(m.newBattle(solo(4), 7000), null);
    const again = m.newBattle(solo(1), 8000);
    assert.deepEqual([again && again.waves, m.session.battleId], [2, 1], "ids starting over begin a new stretch");
    const quiet = m.newBattle(solo(2), 8000 + 10 * 60e3);
    assert.deepEqual([quiet && quiet.waves, m.session.battleId], [1, 2], "ten quiet minutes end a stretch");
    // A lost fight (nobody standing) is not a gap in the check; a won one is checked.
    m.update(upd(2, { 0: { cHP: 0, dmgCounter: 1 } }, { 0: { cHP: 400, atkCounter: 1 } }), 9000 + 10 * 60e3);
    m.newBattle(solo(3), 20000 + 10 * 60e3); kill(m, 3, 1, 21000 + 10 * 60e3); m.newBattle(solo(4), 30000 + 10 * 60e3);
    s = m.snapshot();
    assert.deepEqual([s.check.waves, s.check.balanced, s.check.gap, s.players.Mage.deaths], [1, 1, 0, 1], "the lost fight is left out of the check");
    // A reload in a stretch: the piece kept by the page before joins the stretch the new page is in.
    const before = createMeter({ ability: () => null }), after = createMeter({ ability: () => null });
    before.newBattle(solo(7), 0); kill(before, 7, 1, 1000); before.newBattle(solo(8), 2000); kill(before, 8, 1, 3000);
    const kept = JSON.parse(JSON.stringify(before.snapshot()));
    after.newBattle(solo(10), 9000); kill(after, 10, 1, 9500);
    assert.equal(after.stitch(kept), true);
    s = after.snapshot();
    assert.deepEqual([s.battleId, s.fight, s.waves, s.players.Mage.dealt, s.stitched], [7, 10, 3, 1200, 1], "the stretch is whole again, under its first fight's id");
    const fresh = () => { const x = createMeter({ ability: () => null }); return x; };
    let x = fresh(); x.newBattle(solo(8), 9000); assert.equal(x.stitch(kept), false, "the same fight again is not a later piece");
    x = fresh(); x.newBattle(solo(1), 9000); assert.equal(x.stitch(kept), false, "ids starting over: another stretch");
    x = fresh(); x.newBattle(solo(10), 3000 + 10 * 60e3); assert.equal(x.stitch(kept), false, "too long after the piece ended");
    x = fresh(); x.newBattle(wave(9, 2, [monster("Crab", 500)]), 9000); assert.equal(x.stitch(kept), false, "a dungeon run is no piece of a stretch");
    x = fresh(); assert.equal(x.stitch(kept), true); assert.equal(x.newBattle(solo(9), 9000), null, "with no fight seen yet the kept piece is taken up and carried on");
    console.log("planet stretches: ok");
}
// 0.2.57 (operator's party recording, 2026-12-25). A monster paying HP for its own ability (Insanity) is nobody's damage;
// the start of the wave being fought, sent again, is the same wave going on.
{
    const ins = meterAbilityInfo({ abilityEffects: [{ effectType: "/ability_effect_types/spend_hp", spendHpRatio: 0.3 }] });
    assert.equal(ins.spendHp, true);
    const mk = () => createMeter({ ability: h => (h === "/abilities/insanity" ? ins : info[h] || null) });
    const panda = hp => ({ ...monster("Panda", 1000), currentHitpoints: hp, preparingAbilityHrid: "/abilities/insanity", isPreparingAutoAttack: false });
    const a = mk(); a.newBattle(wave(20, 1, [panda(1000)]), 0);
    a.update(upd(20, {}, { 0: { cHP: 700, atkCounter: 1, isAutoAtk: true } }), 1000);                                    // Insanity: 30% of its HP, no player in the message
    a.update(upd(20, { 0: { atkCounter: 1, abilityHrid: "/abilities/water_strike" } }, { 0: { cHP: 0, dmgCounter: 1 } }), 2000);
    a.newBattle(wave(20, 2, [monster("Crab", 500)]), 3000);
    const sa = a.close();
    assert.equal(sa.unassigned, 0, "the HP a monster paid is not left uncredited"); assert.equal(sa.monsterHpLost, 700, "and is not damage done");
    assert.deepEqual([sa.check.waves, sa.check.balanced, sa.check.gap], [1, 1, 0]); assert.equal(sa.players.Mage.dealt, 700);
    // The same message from a monster whose ability costs no HP stays uncredited.
    const b = mk(); b.newBattle(wave(21, 1, [monster("Crab", 1000)]), 0);
    b.update(upd(21, {}, { 0: { cHP: 700, atkCounter: 1, isAutoAtk: true } }), 1000);
    assert.equal(b.close().unassigned, 300);
    // The wave start sent again mid-fight: one wave, its monsters' HP no gap, damage before and after both kept.
    const c = mk(); c.newBattle(wave(22, 1, [monster("Crab", 1000)]), 0);
    c.update(upd(22, { 0: { atkCounter: 1, abilityHrid: "/abilities/water_strike" } }, { 0: { cHP: 600, dmgCounter: 1 } }), 1000);
    const resent = wave(22, 1, [{ ...monster("Crab", 1000), currentHitpoints: 600, damageSplatCounter: 1 }]); resent.players[0].attackAttemptCounter = 1;
    assert.equal(c.newBattle(resent, 1500), null);
    c.update(upd(22, { 0: { atkCounter: 2, abilityHrid: "/abilities/water_strike" } }, { 0: { cHP: 0, dmgCounter: 2 } }), 2000);
    c.newBattle(wave(22, 2, [monster("Crab", 500)]), 3000);
    const sc = c.close();
    assert.equal(sc.waves, 2, "the repeat is not a wave of its own"); assert.deepEqual([sc.check.waves, sc.check.balanced, sc.check.gap], [1, 1, 0]);
    assert.equal(sc.players.Mage.dealt, 1000); assert.equal(sc.unassigned, 0);
    // 0.2.72: messages went missing before the repeat, so its monster has less HP than the meter holds. Still the same
    // wave; only the HP that went in between is counted, as lost while offline (0.2.88) with nobody credited.
    const lateWave = mk(); lateWave.newBattle(wave(124, 1, [monster("Crab", 1000)]), 0);
    lateWave.update(upd(124, { 0: { atkCounter: 1, abilityHrid: "/abilities/water_strike" } }, { 0: { cHP: 600, dmgCounter: 1 } }), 1000);
    const late = wave(124, 1, [{ ...monster("Crab", 1000), currentHitpoints: 450, damageSplatCounter: 2 }]); late.players[0].attackAttemptCounter = 2;
    assert.equal(lateWave.newBattle(late, 6000), null);
    lateWave.update(upd(124, { 0: { atkCounter: 3, abilityHrid: "/abilities/water_strike" } }, { 0: { cHP: 0, dmgCounter: 3 } }), 7000);
    lateWave.newBattle(wave(124, 2, [monster("Crab", 500)]), 8000);
    const sLate = lateWave.close();
    assert.equal(sLate.waves, 2, "the late repeat is not a wave of its own"); assert.deepEqual([sLate.check.waves, sLate.check.balanced, sLate.check.gap], [1, 1, 0], "HP lost while offline is no gap in the check");
    assert.equal(sLate.monsterHpLost, 1000); assert.equal(sLate.unassigned, 0); assert.equal(sLate.offline, 150); assert.equal(sLate.players.Mage.dealt, 850);
    // A wave that really starts over (monsters back at full HP) is the run starting over under the same id (0.2.69: a
    // wipe, then wave 1 again): the run that was going closes with its last wave lost, not finished, so the HP its
    // monsters kept is no gap in the check, and a new session begins.
    const d = mk(); d.newBattle(wave(23, 1, [monster("Crab", 1000)]), 0);
    d.update(upd(23, { 0: { atkCounter: 1, abilityHrid: "/abilities/water_strike" } }, { 0: { cHP: 600, dmgCounter: 1 } }), 1000);
    const lost = d.newBattle(wave(23, 1, [monster("Crab", 1000)]), 2000);
    assert.equal(lost.waves, 1); assert.deepEqual([lost.check.waves, lost.check.gap], [0, 0]); assert.equal(lost.players.Mage.dealt, 400);
    assert.equal(d.close().waves, 1);
    // The same from a later wave: waves 1 and 2 won, a wipe on wave 3, then wave 1 again with the id unchanged.
    const e = mk(); e.newBattle(wave(24, 1, [monster("Crab", 100)]), 0);
    e.update(upd(24, { 0: { atkCounter: 1, abilityHrid: "/abilities/water_strike" } }, { 0: { cHP: 0, dmgCounter: 1 } }), 500);
    e.newBattle(wave(24, 2, [monster("Crab", 100)]), 1000);
    e.update(upd(24, { 0: { atkCounter: 2, abilityHrid: "/abilities/water_strike" } }, { 0: { cHP: 0, dmgCounter: 2 } }), 1500);
    e.newBattle(wave(24, 3, [monster("Boss", 200000)]), 2000);
    e.update(upd(24, { 0: { atkCounter: 3, abilityHrid: "/abilities/water_strike" } }, { 0: { cHP: 199000, dmgCounter: 3 } }), 2500);
    const wiped = e.newBattle(wave(24, 1, [monster("Crab", 100)]), 9000);
    assert.deepEqual([wiped.waves, wiped.check.waves, wiped.check.balanced, wiped.check.gap], [3, 2, 2, 0], "the boss's 199,000 HP is not unexplained");
    assert.equal(e.session.firstWave, 1); assert.equal(e.session.waves, 1);
    console.log("monster HP cost and a repeated wave start: ok");
}

// 0.2.85: a wave that fails its check hands over the messages the game sent for it; a wave that checks out hands over none.
{
    const got = [];
    const m5 = createMeter({ ability: h => info[h] || null, onUnchecked: (i, log) => got.push({ i, types: log.map(f => f.type) }) });
    m5.newBattle(wave(21, 1, [monster("Imp", 500)]), 0);
    m5.update(upd(21, { 0: { cHP: 1000, atkCounter: 1, isAutoAtk: true } }, { 0: { cHP: 0, dmgCounter: 1 } }), 1000);
    m5.newBattle(wave(21, 2, [monster("Imp", 500)]), 2000); // wave 1 checked out
    assert.equal(got.length, 0);
    m5.update(upd(21, { 0: { cHP: 1000, atkCounter: 2, isAutoAtk: true } }, { 0: { cHP: 300, dmgCounter: 1 } }), 3000);
    m5.newBattle(wave(21, 3, [monster("Imp", 500)]), 4000); // wave 2 ended with the imp still at 300
    assert.equal(got.length, 1); assert.equal(got[0].i.wave, 2); assert.equal(got[0].i.left, 300);
    assert.deepEqual(got[0].types, ["new_battle", "battle_updated"]);
}

// 0.2.123: Provoke. A monster that attacks its holder, hit, miss or parried, loses armor and resistances for 6 s, and what
// that adds to the party's hits is the holder's.
{
    const PROVOKE = "/abilities/provoke", ARMOR = "/buff_uniques/expose_armor";
    const abil = { ...info, [PROVOKE]: meterAbilityInfo({ abilityEffects: [{ effectType: "/ability_effect_types/buff", targetType: "self", buffs: [{ uniqueHrid: "/buff_uniques/provoke_expose", typeHrid: "/buff_types/expose", ratioBoost: 0.04, ratioBoostLevelBonus: 0.0004, duration: 65e9 }] }] }) };
    // Overall Resistance (300 + the mean of 100, 100, 100) / 2 = 200; level 101 gives 0.08 for each 100, so 16%.
    const start = () => {
        const w = wave(31, 1, [monster("Golem", 100000), monster("Imp", 100000)]);
        const tank = w.players[1]; tank.combatDetails = { ...tank.combatDetails, totalArmor: 300, totalWaterResistance: 100, totalNatureResistance: 100, totalFireResistance: 100 };
        tank.combatAbilities = [{ abilityHrid: PROVOKE, level: 101 }]; tank.preparingAbilityHrid = PROVOKE; tank.isPreparingAutoAttack = false;
        for (const u of w.monsters) u.combatDetails = { totalArmor: 100, combatStats: {} };
        const m = createMeter({ ability: h => abil[h] || null }); m.newBattle(w, 0);
        m.update(upd(31, { 1: { cHP: 2000, atkCounter: 1, isAutoAtk: true } }, {}), 100); // Provoke is up
        return m;
    };
    const mageHit = (m, at) => m.update(upd(31, { 0: { cHP: 1000, atkCounter: 1, isAutoAtk: true } }, { 0: { cHP: 99000, dmgCounter: 1 } }), at);
    const credit = m => { const a = m.snapshot().players.Tank.abilities[PROVOKE]; return Math.round((a && a.addedBy && a.addedBy.Mage) || 0); };
    const attacks = { hit: { cHP: 1900, dmgCounter: 1 }, miss: { cHP: 2000, dmgCounter: 1 } };
    // 100 armor halves the hit, 84 leaves 100/184 of it: 1,000 dealt holds 80 that Provoke added.
    for (const [how, u] of Object.entries(attacks)) { const m = start(); m.update(upd(31, { 1: u }, { 0: { cHP: 100000, atkCounter: 1 } }), 1000); mageHit(m, 3000); assert.equal(credit(m), 80, how); assert.equal(m.snapshot().players.Tank.debuffs[ARMOR].ms, 2000, how); }
    { const m = start(); m.update(upd(31, { 1: attacks.hit }, { 0: { cHP: 100000, atkCounter: 1 } }), 1000); mageHit(m, 7500); assert.equal(credit(m), 0, "gone after 6 s"); assert.equal(m.snapshot().players.Tank.debuffs[ARMOR].ms, 6000); }
    { const m = start(); m.update(upd(31, { 2: { cHP: 800, dmgCounter: 1 } }, { 0: { cHP: 100000, atkCounter: 1 } }), 1000); mageHit(m, 3000); assert.equal(credit(m), 0, "an attack on another player does nothing"); }
    { const m = start(); m.update(upd(31, { 1: attacks.hit }, { 1: { cHP: 100000, atkCounter: 1 } }), 1000); mageHit(m, 3000); assert.equal(credit(m), 0, "only the monster that attacked"); }
    { const m = start(); m.update(upd(31, { 1: { cHP: 2000 } }, { 0: { cHP: 99900, atkCounter: 1, dmgCounter: 1 } }), 1000); m.update(upd(31, { 0: { cHP: 1000, atkCounter: 1, isAutoAtk: true } }, { 0: { cHP: 98900, dmgCounter: 2 } }), 3000); assert.equal(credit(m), 80, "a parried attack counts"); }
    console.log("Provoke's debuff: ok");
}
