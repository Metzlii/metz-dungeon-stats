// Whose stock an item in the bag is: this record's loot, or bought/held before (deriveMoney's rows).
import test from "node:test";
import fs from "node:fs";
import assert from "node:assert/strict";
const text = fs.readFileSync(new URL("../metz-dungeon-stats.user.js", import.meta.url), "utf8");
const { deriveMoney } = new Function(`${text.slice(text.indexOf("// <money>"), text.indexOf("// </money>"))}\nreturn { deriveMoney };`)();
const JADE = "/items/jade", RUNE = "/items/purity_rune", CHEST = "/items/constellation_chest", LTC = "/items/large_treasure_chest", Z = "/actions/combat/constellation_temple";
const row = (events, item, bag, extra) => money(events, bag, extra).rows.find(r => r.item === item);
const money = (events, bag, extra = {}) => deriveMoney(events, { recordStart: 0, isCounted: () => false, isKey: () => false, isChest: h => h === CHEST, isReward: h => h === RUNE, isDungeonChest: h => h === CHEST, isDungeonLoot: h => h === LTC, isConsumable: () => false, isToken: () => false,
    isOpenable: h => h === CHEST || h === LTC, isTradable: () => true, held: h => bag[h] || 0, listed: () => 0, bidOf: () => 100, askOf: () => null, avgOf: () => null, keyAvg: () => null, keyOf: () => null, keyRecipes: {}, consumeTotals: new Map(), heldKeys: () => [], ...extra });
const open = (id, at, chest, count, ...gains) => ({ kind: "open", id, at, chest, count, gains: gains.map(([item, qty]) => ({ item, qty, bid: 100 })) });
const sell = (id, at, item, qty) => ({ kind: "sell", id, at, item, qty, unitPrice: 100, gross: 100 * qty, tax: 4 * qty, net: 96 * qty });

test("gems bought for orbs and sold again are no debt: the next chest's gems are held loot, not holdover", () => {
    const ev = [open("a", 10, CHEST, 5, [LTC, 5]), open("b", 11, LTC, 5, [JADE, 12]), { kind: "buy", id: "c", at: 20, item: JADE, qty: 600, coins: 6e4 }, sell("d", 30, JADE, 224), open("e", 40, CHEST, 4, [LTC, 4]), open("f", 41, LTC, 4, [JADE, 4])];
    const r = row(ev, JADE, { [JADE]: 4 });
    assert.equal(r.gained, 16); assert.equal(r.sold, 12, "the loot sold; the other 212 were bought"); assert.equal(r.soldNet, 12 * 96); assert.equal(r.missing, 0); assert.equal(r.held, 4); assert.equal(r.holdover, 0); assert.equal(r.heldValue, 400);
    // More in the bag than the chests gave since is still holdover.
    assert.deepEqual((x => [x.held, x.holdover])(row(ev, JADE, { [JADE]: 10 })), [4, 6]);
});
test("a sale takes the loot in stock first, and chests opened from an older stock are no debt either", () => {
    const r = row([open("a", 10, LTC, 50, [JADE, 10]), sell("b", 20, JADE, 7), open("c", 30, CHEST, 1, [LTC, 3])], JADE, { [JADE]: 5 });
    assert.equal(r.held, 3); assert.equal(r.holdover, 2);
    const c = row([open("a", 10, CHEST, 1, [LTC, 1]), open("b", 20, LTC, 50, [JADE, 10]), open("c", 30, CHEST, 1, [LTC, 3])], LTC, { [LTC]: 3 });
    assert.equal(c.held, 3); assert.equal(c.holdover, 0);
});
test("runes from clears: watched ones at their clear, the log's at the end of their session, never twice", () => {
    const clear = (id, at, q) => ({ kind: "clear", id, at, zone: Z, chests: [], rewards: q ? [{ item: RUNE, qty: q, bid: 100 }] : null });
    const ev = [clear("a", 10, 1), sell("b", 20, RUNE, 6), clear("c", 60, 1)];
    const lots = [{ zone: Z, item: RUNE, qty: 1, start: 5, end: 15 }, { zone: Z, item: RUNE, qty: 3, start: 50, end: 70 }];
    const r = row(ev, RUNE, { [RUNE]: 5 }, { clearRewards: () => ({ [Z]: { [RUNE]: 4 } }), rewardLots: () => lots });
    assert.equal(r.gained, 4); assert.equal(r.held, 3); assert.equal(r.holdover, 2);
    // With no log to say when, what was not watched is the oldest stock.
    assert.equal(row(ev, RUNE, { [RUNE]: 5 }, { clearRewards: () => ({ [Z]: { [RUNE]: 4 } }) }).held, 1);
});
test("sold beyond the loot is another sale: out of loot sold and net, and the chests' sales add up to loot sold", () => {
    const M = money([open("a", 10, CHEST, 5, [LTC, 5]), open("b", 11, LTC, 5, [JADE, 12]), sell("d", 30, JADE, 224), sell("e", 31, "/items/log", 5)], {});
    assert.ok(Math.abs(M.sold.loot.net - 12 * 96) < 1e-6 && Math.abs(M.sold.loot.gross - 1200) < 1e-6 && Math.abs(M.net - 12 * 96) < 1e-6);
    assert.ok(Math.abs(M.sold.other.net - (212 + 5) * 96) < 1e-6);
    assert.ok(Math.abs(M.soldByChest[CHEST].net - M.sold.loot.net) < 1e-6);
});
