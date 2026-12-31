// What a used key cost: from the purchases and crafts of the whole record, never from the bag as one device saw it.
import test from "node:test";
import fs from "node:fs";
import assert from "node:assert/strict";
const text = fs.readFileSync(new URL("../metz-dungeon-stats.user.js", import.meta.url), "utf8");
const { deriveMoney } = new Function(`${text.slice(text.indexOf("// <money>"), text.indexOf("// </money>"))}\nreturn { deriveMoney };`)();
const KEY = "/items/constellation_chest_key", MAT = "/items/dragon_key_fragment", CHEST = "/items/constellation_chest", REFINE = "/items/constellation_refinement_chest";
const money = events => deriveMoney(events, { recordStart: 0, isCounted: () => false, isKey: h => h === KEY, isChest: h => h === CHEST || h === REFINE, isDungeonChest: h => h === CHEST || h === REFINE, isDungeonLoot: () => false, isConsumable: () => false, isToken: () => false,
    isOpenable: h => h === CHEST || h === REFINE, isTradable: () => true, held: () => 0, listed: () => 0, bidOf: () => 1, askOf: () => null, avgOf: () => null, keyAvg: () => 1, keyOf: () => null, keyRecipes: {}, consumeTotals: new Map(), heldKeys: () => [], tokenShop: () => [] });
let id = 0;
const buy = (at, item, qty, each) => ({ kind: "buy", id: `b${++id}`, at, item, qty, coins: qty * each });
const craft = (at, qty, mats, unitCost) => ({ kind: "craft", id: `c${++id}`, at, action: "/actions/crafting/constellation_chest_key", inputs: mats ? [{ item: MAT, qty: mats, unitCost: null, covered: 0 }] : [], coins: 0, outputs: [{ item: KEY, qty }], teas: [], unitCost });
const open = (at, count, keyCost, chest = CHEST, gains = []) => ({ kind: "open", id: `o${++id}`, at, chest, count, keyItem: KEY, keyCost, gains });
const per = (M, chest = CHEST) => M.chests[chest].keyCost / M.chests[chest].opened;

test("a stack read as crafted for nothing (page refreshed while crafting) is no craft and prices no key", () => {
    const M = money([buy(1, MAT, 100, 10), craft(2, 10, 10, null), craft(3, 210, 0, 0), open(4, 5, { unitCost: 0, basis: "craft" }), open(5, 5, { unitCost: 0, basis: "unknown" }, REFINE)]);
    assert.equal(per(M), 10); assert.equal(per(M, REFINE), 10); assert.equal(M.keys[KEY].crafted, 10); assert.equal(M.used.chestKeyCost, 100);
});
test("materials bought on one PC price the keys crafted and used on the other", () => {
    assert.equal(per(money([craft(20, 4, 4, null), open(30, 4, { unitCost: 0, basis: "unknown" }), buy(10, MAT, 4, 7)])), 7);
});
test("keys keep the cost of their own materials: a later, cheaper buy changes only the keys made from it", () => {
    const M = money([buy(1, MAT, 4, 10), craft(2, 4, 4, null), buy(3, MAT, 4, 2), craft(4, 4, 4, null), open(5, 4, null), open(6, 4, null, REFINE)]);
    assert.equal(per(M), 10); assert.equal(per(M, REFINE), 2);
});
test("a bought key costs its price, one out of a chest nothing", () => {
    const M = money([buy(1, KEY, 1, 12), open(2, 1, null, CHEST, [{ item: KEY, qty: 1, bid: 1 }]), open(3, 1, null, REFINE)]);
    assert.equal(per(M), 12); assert.equal(per(M, REFINE), 0);
});
