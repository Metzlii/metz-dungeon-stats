// The game's Loot & XP Log as the record's count (design 4.7): logTotals() over synthetic sessions, and what it does to
// the Keys table through deriveMoney(). Both blocks are cut out of the userscript, so this exercises the shipped code.
//   node test/logtotals.test.mjs [--source path]
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const source = args.includes("--source") ? args[args.indexOf("--source") + 1] : path.join(here, "..", "metz-dungeon-stats.user.js");
const text = fs.readFileSync(source, "utf8");
const cut = (a, b) => text.slice(text.indexOf(a), text.indexOf(b));
const logTotals = new Function(`${cut("// <derive>", "// </derive>")}\nreturn logTotals;`)();
const { deriveMoney, dungeonMoney } = new Function(`${cut("// <money>", "// </money>")}\nreturn { deriveMoney, dungeonMoney };`)();

const CHEST = "/items/pirate_chest", REFINE = "/items/pirate_refinement_chest", ENTRY = "/items/pirate_entry_key", CHESTKEY = "/items/pirate_chest_key";
const DUNGEON = "/actions/combat/pirate_cove", CRAFT = "/actions/crafting/pirate_entry_key";
const C = { isDungeon: a => a === DUNGEON, isKeyCraft: a => a === CRAFT, isChest: h => h === CHEST || h === REFINE, isKey: h => h === ENTRY || h === CHESTKEY };

// ---- 1. logTotals
const d = {
    summary: { windowStart: 1000 },
    runs: [
        { result: "clear", endAt: 3000, chests: [{ item: CHEST, qty: 1 }] },   // inside a session the log covers: the log counts it
        { result: "clear", startAt: 6600, endAt: 7000, chests: [{ item: CHEST, qty: 2 }], xpBySkill: { "/skills/magic": 7 } },   // after the log's last reading: the record counts it
        { result: "clear", endAt: 1100, chests: null },                        // before the log's first reading of the running session: the record counts it
        { result: "fail", endAt: 7500, chests: null },
        { result: "clear", endAt: 900, chests: [{ item: CHEST, qty: 1 }] },    // before the record began
    ],
    offline: [{ from: 7600, to: 8000, chests: { [CHEST]: 4 } }, { from: 2100, to: 2500, chests: { [CHEST]: 9 } }],   // the second sits inside a covered session
};
const sessions = [
    { id: 1, action: DUNGEON, start: 2000, end: 5000, count: 10, drops: { [CHEST]: 13, [REFINE]: 13, "/items/pirate_token": 40 }, xp: { "/skills/magic": 500, "/skills/total_level": 1 } },
    // Already running when the record began, read by the log at 1200: counts from that reading, exactly.
    { id: 2, action: DUNGEON, start: 500, end: 1900, count: 8, drops: { [CHEST]: 10 }, xp: { "/skills/magic": 90 }, first: { at: 1200, count: 5, drops: { [CHEST]: 6 }, xp: { "/skills/magic": 50 } } },
    // Already running when the record began and never read inside it: left to the record, and reported.
    { id: 3, action: DUNGEON, start: 100, end: 1500, count: 50, drops: { [CHEST]: 60 } },
    { id: 4, action: CRAFT, start: 6000, end: 6500, count: 100, drops: { [ENTRY]: 100, "/items/pirate_essence": 3 } },
    { id: 5, action: DUNGEON, start: 10, end: 900, count: 99, drops: { [CHEST]: 120 } },                      // over before the record began
    { id: 6, action: "/actions/combat/fly", start: 3000, end: 4000, count: 500, drops: { [CHEST]: 1 } },       // not a dungeon
];
const crafts = [{ at: 6200, outputs: [{ item: ENTRY, qty: 7 }] }, { at: 9000, outputs: [{ item: ENTRY, qty: 5 }] }];
const T = logTotals(sessions, d, { ...C, crafts });
assert.equal(T.read, true);
assert.equal(T.sessions, 2);
assert.equal(T.uncovered, 1);
assert.equal(T.lastEnd, 6500);
assert.deepEqual(T.log, { clears: 13, chests: { [CHEST]: 17, [REFINE]: 13 }, rewards: {}, crafted: { [ENTRY]: 100 }, xp: { "/skills/magic": 540 } });
assert.deepEqual(T.own, { clears: 2, chests: { [CHEST]: 6 }, rewards: {}, crafted: { [ENTRY]: 5 }, xp: { "/skills/magic": 7 } });
assert.deepEqual(T.total, { clears: 15, chests: { [CHEST]: 23, [REFINE]: 13 }, rewards: {}, crafted: { [ENTRY]: 105 }, xp: { "/skills/magic": 547 } });

// With no log at all, the record's own events are the count, and it says the log was not read.
const none = logTotals([], d, { ...C, crafts });
assert.equal(none.read, false);
assert.deepEqual(none.total, { clears: 3, chests: { [CHEST]: 16 }, rewards: {}, crafted: { [ENTRY]: 12 }, xp: { "/skills/magic": 7 } });

// One dungeon at one tier (the Overview since 0.2.68): only the chosen sessions count, while a session of another tier
// still covers its time, so a run or an offline block inside it is never added as "not in the log yet".
{
    const OTHER = "/actions/combat/sinister_circus", OCHEST = "/items/sinister_chest";
    const ss = [
        { id: 1, action: DUNGEON, tier: 1, start: 2000, end: 5000, count: 10, drops: { [CHEST]: 10 }, xp: { "/skills/magic": 100 } },
        { id: 2, action: DUNGEON, tier: 2, start: 5100, end: 6000, count: 3, drops: { [CHEST]: 3 }, xp: { "/skills/magic": 60 } },
        { id: 3, action: OTHER, tier: 2, start: 6100, end: 6900, count: 4, drops: { [OCHEST]: 4 } },
    ];
    const dd = {
        summary: { windowStart: 1000 },
        runs: [{ result: "clear", startAt: 6950, endAt: 7000, chests: [{ item: CHEST, qty: 1 }], xpBySkill: { "/skills/magic": 9, "/skills/crafting": 500 } },
            { result: "clear", startAt: 5900, endAt: 6050, chests: [], xpBySkill: { "/skills/magic": 40 } }],   // began inside a session the log holds: its XP is in that session's already   // derive() has already kept only the scope's runs
        offline: [{ from: 2100, to: 2500, chests: { [CHEST]: 9 }, runsInLedger: 0 }, { from: 7100, to: 7500, chests: { [CHEST]: 2, [OCHEST]: 5 }, runsInLedger: 1 }, { from: 7600, to: 7900, chests: { [CHEST]: 8 }, runsInLedger: 0 }],
    };
    const S = logTotals(ss, dd, { isDungeon: a => a === DUNGEON || a === OTHER, isKeyCraft: () => false, isChest: h => h === CHEST, isKey: () => false, crafts: [], only: e => e.action === DUNGEON && e.tier === 2, isCombatSkill: k => k === "/skills/magic" });
    assert.equal(S.sessions, 1);
    assert.deepEqual(S.log, { clears: 3, chests: { [CHEST]: 3 }, rewards: {}, crafted: {}, xp: { "/skills/magic": 60 } });
    assert.deepEqual(S.own, { clears: 1, chests: { [CHEST]: 3 }, rewards: {}, crafted: {}, xp: { "/skills/magic": 9 } }, "the block with one of our runs in it counts, our chest only");
    assert.equal(S.total.clears, 4, "the run begun inside the session is the session's last clear, counted there (0.2.112)");
    assert.equal(S.xpMs, 900 + 50, "the chosen session's time plus the one run counted for XP");
}

// The last clear of a session is recorded about 3 s after the log closes it: it is in the log already. One well after the
// session is not.
{
    const ss = [{ id: 1, action: DUNGEON, tier: 2, start: 10000, end: 900000, count: 2, drops: { [CHEST]: 3 } }];
    const run = endAt => ({ result: "clear", startAt: endAt - 800000, endAt, chests: [{ item: CHEST, qty: 1 }] });
    const S = logTotals(ss, { summary: { windowStart: 1000 }, runs: [run(903010), run(1703010)], offline: [] }, { isDungeon: a => a === DUNGEON, isKeyCraft: () => false, isChest: h => h === CHEST, isKey: () => false, crafts: [] });
    assert.equal(S.own.clears, 1); assert.equal(S.total.clears, 3); assert.equal(S.total.chests[CHEST], 4);
}

// ---- 2. deriveMoney: entry keys and crafts by the game's count
const stub = base => new Proxy(base, { get: (t, k) => (k in t ? t[k] : () => null) });
const X = extra => stub({ recordStart: 0, reviewPct: 0.5, consumeTotals: new Map(), keyRecipes: {}, isKey: h => h === ENTRY || h === CHESTKEY, isEntryKey: h => h === ENTRY, isRealKey: h => h === ENTRY || h === CHESTKEY,
    isChest: h => h === CHEST || h === REFINE, isDungeonChest: h => h === CHEST || h === REFINE, isCounted: () => false, isConsumable: () => false, isToken: () => false, isOpenable: () => false, isDungeonLoot: () => false, isTradable: () => true,
    tokenShop: () => [], heldKeys: () => [ENTRY], held: () => 0, listed: () => 0, keyOf: z => (z === DUNGEON ? ENTRY : null), keyAvg: h => (h === ENTRY ? 1000 : null), ...extra });
const timeline = [
    { id: "b", kind: "baseline", at: 1, items: [], keys: [{ item: ENTRY, qty: 500, unitCost: 900 }], chests: [] },
    { id: "k", kind: "craft", at: 5, action: CRAFT, outputs: [{ item: ENTRY, qty: 20 }], inputs: [], unitCost: 1000 },
    { id: "c1", kind: "clear", at: 10, zone: DUNGEON, chests: [{ item: CHEST, qty: 2 }], keysCharged: 2, keyCost: { unitCost: 800, basis: "lot" } },
    { id: "c2", kind: "clear", at: 20, zone: DUNGEON, chests: [{ item: CHEST, qty: 1 }], keysCharged: 1, keyCost: { unitCost: 800, basis: "lot" } },
];
const plain = deriveMoney(timeline, X({})).keys[ENTRY];
assert.equal(plain.used, 3);
assert.equal(plain.crafted, 20);
assert.equal(plain.usedByLog, false);
assert.equal(plain.craftedByLog, false);

const byLog = deriveMoney(timeline, X({ logKeys: () => ({ [ENTRY]: 40 }), logCrafted: () => ({ [ENTRY]: 300 }) })).keys[ENTRY];
assert.equal(byLog.used, 40, "the game's count of chests is the keys that went");
assert.equal(byLog.usedByLog, true);
assert.equal(byLog.usedWatched, 3);
assert.equal(byLog.usedExact, 3, "what this record watched has a key of its own to its name");
assert.equal(byLog.usedFallback, 37, "the rest is priced like any unwatched use");
assert.equal(byLog.usedCost, 3 * 900 + 37 * 1000, "the oldest keys on record cost 900; the 800 one device noted at the time is not read (0.2.111)");
assert.equal(byLog.crafted, 300);
assert.equal(byLog.craftedByLog, true);
assert.equal(byLog.craftedWatched, 20);

// A log that has seen less than this record did never lowers what the record watched.
const behind = deriveMoney(timeline, X({ logKeys: () => ({ [ENTRY]: 2 }), logCrafted: () => ({ [ENTRY]: 5 }) })).keys[ENTRY];
assert.equal(behind.used, 3);
assert.equal(behind.usedByLog, false);
assert.equal(behind.crafted, 20);
assert.equal(behind.craftedByLog, false);
// ---- 3. dungeonMoney: one dungeon's share of the keys, the consumables and the loot at open
{
    const LTC = "/items/large_treasure_chest", OCHEST = "/items/sinister_chest", OKEY = "/items/sinister_chest_key", GEM = "/items/gem", PEARL = "/items/pearl";
    const M = {
        soldByChest: { [CHEST]: { qty: 10, gross: 641, tax: 13, net: 628, below: 5, unpriced: 4 }, [OCHEST]: { qty: 4, gross: 41, tax: 1, net: 40, below: 0, unpriced: 4 }, "": { qty: 9, gross: 90, tax: 2, net: 88, below: 0, unpriced: 9 } },
        used: { keys: { [ENTRY]: { cost: 4000 }, [CHESTKEY]: { cost: 600 }, [OKEY]: { cost: 999 } } },
        chests: {
            [CHEST]: { opened: 10, value: 1000 + 4 * 50, coins: 70, tokenValue: 30 },   // its value holds the four containers at their bid of 50
            [OCHEST]: { opened: 5, value: 300 + 4 * 50, coins: 9 },
            [LTC]: { opened: 4, value: 800, coins: 20 },
        },
        rows: [
            { item: LTC, fromChests: 8, byChest: { [CHEST]: 4, [OCHEST]: 4 }, bidAtOpen: 50 },
            { item: GEM, fromChests: 12, byChest: { [CHEST]: 12 }, bidAtOpen: 10, kind: "loot", sold: 6, soldNet: 588, soldTax: 12, belowBid: 5, heldValue: 60, missingValue: 10 },
            // Out of the containers only: half of them came from each dungeon, so half of its sales go to each.
            { item: PEARL, fromChests: 8, byChest: { [LTC]: 8 }, bidAtOpen: 10, kind: "loot", sold: 8, soldNet: 80, soldTax: 2, belowBid: null, heldValue: 0, missingValue: 4 },
        ],
    };
    const R = dungeonMoney(M, { entryKey: ENTRY, chests: [CHEST, REFINE], chestKeys: [CHESTKEY, CHESTKEY], consumed: new Map([["/items/donut", { cost: 250 }], ["/items/coffee", { cost: 50 }]]), offlineCost: 40, unsplit: 15 });
    assert.deepEqual(R.spent, { entryKeys: 4000, chestKeys: 600, consumables: 340, total: 4940, unsplit: 15 });
    // Half the containers came from this dungeon's chests: half of what the four opened ones gave (800), in place of half of their own bid (4 x 50).
    assert.equal(R.loot.atOpen, 1200 + 0.5 * (800 - 200));
    assert.equal(R.loot.coins, 70 + 10);
    assert.equal(R.loot.opened, 10);
    assert.equal(R.loot.nestedOpened, 2);
    assert.equal(R.loot.tokens.value, 30);
    assert.deepEqual(R.gained, { [LTC]: 4, [GEM]: 12 });
    // Both dungeons together give back the whole record's figure: every chest's value, less the opened containers' own bid.
    const R2 = dungeonMoney(M, { entryKey: null, chests: [OCHEST], chestKeys: [OKEY] });
    assert.equal(R.loot.atOpen + R2.loot.atOpen, 1200 + 500 + 800 - 4 * 50);
    assert.equal(R2.spent.total, 999);
    // 0.2.71: what was sold is what deriveMoney matched to this dungeon's chests; held and no-longer-held go by share.
    assert.deepEqual(R.sold, { qty: 6 + 4, gross: 600 + 41, tax: 12 + 1, net: 588 + 40 });
    assert.deepEqual(R.belowBid, { value: 5, unpriced: 4 });
    assert.equal(R.heldLoot, 60); assert.equal(R.missingLoot, 10 + 2);
    assert.equal(R.net, R.sold.net + R.loot.coins - R.spent.total);
    assert.deepEqual(R2.sold, { qty: 4, gross: 41, tax: 1, net: 40 });
}
console.log("ok: logTotals covers, splits and reports; the Keys table follows the game's count; one dungeon's share adds up");

// ---- 4. deriveMoney: each sale goes to the chest its items came from, oldest stock first
{
    const LTC = "/items/large_treasure_chest", OCHEST = "/items/other_chest", GEM = "/items/gem", TOK = "/items/token", HAT = "/items/hat";
    const ev = [
        { id: "o1", kind: "open", at: 100, chest: CHEST, count: 2, gains: [{ item: GEM, qty: 10, bid: 10 }, { item: LTC, qty: 2, bid: 50 }, { item: TOK, qty: 4, bid: 0 }] },
        { id: "o2", kind: "open", at: 200, chest: OCHEST, count: 1, gains: [{ item: GEM, qty: 6, bid: 12 }, { item: LTC, qty: 2, bid: 50 }] },
        { id: "s1", kind: "sell", at: 300, item: GEM, qty: 12, gross: 240, unitPrice: 20, tax: 0 },      // 10 from the first chest, 2 from the second
        { id: "o3", kind: "open", at: 400, chest: LTC, count: 4, gains: [{ item: GEM, qty: 8, bid: 10 }] },   // two containers from each: 4 gems each
        { id: "r1", kind: "redeem", at: 450, token: TOK, qty: 4, item: HAT, itemQty: 1, bid: 500 },
        { id: "s2", kind: "sell", at: 500, item: GEM, qty: 14, gross: 140, unitPrice: 10, tax: 0 },      // 4 left of the second chest, 4 + 4 from the containers, 2 with no opening behind them
        { id: "s3", kind: "sell", at: 600, item: HAT, qty: 1, gross: 400, unitPrice: 400, tax: 0 },
    ];
    const M = deriveMoney(ev, X({ isChest: h => h === CHEST || h === OCHEST, isDungeonChest: h => h === CHEST || h === OCHEST, isDungeonLoot: h => h === LTC, isOpenable: h => h === LTC }));
    const B = M.soldByChest, q = k => Math.round((B[k] || { qty: 0 }).qty * 1000) / 1000, g = k => Math.round((B[k] || { gross: 0 }).gross * 1000) / 1000;
    assert.equal(q(CHEST), 10 + 4 + 1); assert.equal(q(OCHEST), 2 + 4 + 4); assert.equal(q(""), 2);
    assert.equal(g(CHEST), 200 + 40 + 400); assert.equal(g(OCHEST), 40 + 80); assert.equal(g(""), 20);
    assert.equal(g(CHEST) + g(OCHEST), Math.round(M.sold.loot.gross * 1000) / 1000); assert.equal(Math.round(M.sold.other.gross * 1000) / 1000, g(""), "what no opening gave is another sale");
}
console.log("ok: each sale goes to the chest its items came from");
