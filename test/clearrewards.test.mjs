// What a clear gives that is no chest (the Purity Rune): counted by logTotals() and turned into loot rows by deriveMoney().
// The blocks are cut out of the userscript, so this exercises the shipped code.
import test from "node:test";
import fs from "node:fs";
import assert from "node:assert/strict";
const text = fs.readFileSync(new URL("../metz-dungeon-stats.user.js", import.meta.url), "utf8");
const cut = (a, b) => text.slice(text.indexOf(a), text.indexOf(b));
const { logTotals, derive } = new Function(`${cut("// <derive>", "// </derive>")}\nreturn { logTotals, derive };`)();
const { deriveMoney, dungeonMoney } = new Function(`${cut("// <money>", "// </money>")}\nreturn { deriveMoney, dungeonMoney };`)();
const RUNE = "/items/purity_rune", CHEST = "/items/pirate_chest", Z = "/actions/combat/pirate_cove", Y = "/actions/combat/sinister_circus";
const isReward = h => h === RUNE, isChest = h => h === CHEST;
const money = (events, extra = {}) => deriveMoney(events, { recordStart: 0, isCounted: () => false, isKey: () => false, isChest, isReward, isDungeonChest: isChest, isDungeonLoot: () => false, isConsumable: () => false, isToken: () => false,
    isOpenable: isChest, isTradable: () => true, held: h => (h === RUNE ? 2 : 0), listed: () => 0, bidOf: h => (h === RUNE ? 4e6 : null), askOf: () => null, avgOf: () => null, keyAvg: () => null, keyOf: () => null, keyRecipes: {}, consumeTotals: new Map(), heldKeys: () => [], ...extra });

test("the log's count and the record's own clears add up, without counting a clear twice", () => {
    const T = logTotals([{ action: Z, start: 2000, end: 5000, count: 9, drops: { [CHEST + "::0"]: 9, [RUNE + "::0"]: 3 } }],
        { summary: { windowStart: 1000 }, offline: [], runs: [{ result: "clear", startAt: 2500, endAt: 3000, rewards: [{ item: RUNE, qty: 1 }] }, { result: "clear", startAt: 6000, endAt: 7000, rewards: [{ item: RUNE, qty: 1 }] }] },
        { isDungeon: a => a === Z, isKeyCraft: () => false, isChest, isReward, isKey: () => false });
    assert.equal(T.total.rewards[RUNE], 4); assert.equal(T.total.chests[RUNE], undefined); assert.equal(T.total.chests[CHEST], 9);
});
test("runes from clears are a loot row, priced, and their sales stand under the dungeon that gave them", () => {
    const M = money([{ kind: "clear", id: "a", at: 10, zone: Z, chests: [], rewards: [{ item: RUNE, qty: 1, bid: 5e6 }] }, { kind: "clear", id: "b", at: 11, zone: Y, chests: [{ item: RUNE, qty: 1 }] },
        { kind: "sell", id: "s", at: 20, item: RUNE, qty: 2, unitPrice: 5e6, gross: 10e6, tax: 4e5, net: 9.6e6 }], { clearRewards: () => ({ [Z]: { [RUNE]: 3 } }) });
    const r = M.rows.find(x => x.item === RUNE);
    assert.equal(r.kind, "loot"); assert.equal(r.gained, 4); assert.equal(r.sold, 2); assert.equal(r.held, 2); assert.equal(r.holdover, 0); assert.equal(r.heldValue, 8e6);
    assert.equal(M.loot.atOpen, 5e6 + 3 * 4e6); assert.equal(M.sold.loot.net, 9.6e6);
    // The two of the Cove no clear was seen for are the oldest stock.
    assert.equal(M.soldByChest[Z].qty, 2);
    const D = dungeonMoney(M, { zone: Z, chests: [CHEST], chestKeys: [] });
    assert.equal(D.loot.atOpen, 5e6 + 2 * 4e6); assert.equal(D.sold.net, 9.6e6); assert.equal(D.heldLoot, 8e6 * 3 / 4);
});
test("one more in the bag than the record can explain is holdover, with its own value", () => {
    const r = money([{ kind: "clear", id: "a", at: 10, zone: Z, chests: [], rewards: [{ item: RUNE, qty: 1, bid: 5e6 }] }]).rows.find(x => x.item === RUNE);
    assert.equal(r.held, 1); assert.equal(r.holdover, 1); assert.equal(r.heldValue, 4e6); assert.equal(r.holdoverValue, 4e6);
});
test("a clear's runes are not chests in the run list", () => {
    const D = derive([{ kind: "start", id: "s", at: 1000, runId: "r", zone: Z, tier: 1, party: [] }, { kind: "clear", id: "c", at: 9000, runId: "r", zone: Z, tier: 1, waves: 5, chests: [{ item: CHEST, qty: 1 }, { item: RUNE, qty: 1 }] }], 20000, { isChest, isReward, keyOf: () => null });
    assert.equal(D.summary.chestTotal, 1); assert.deepEqual(D.runs[0].rewards, [{ item: RUNE, qty: 1 }]);
});
