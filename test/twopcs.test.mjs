// 0.2.125: a market listing one PC watched and the other took from Toolasha's history counts once in a synced record.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const text = fs.readFileSync(new URL("../metz-dungeon-stats.user.js", import.meta.url), "utf8");
const settle = new Function(`${text.slice(text.indexOf("// <money>"), text.indexOf("// </money>"))}\nreturn settleListings;`)();
const sell = (qty, more = {}) => ({ kind: "sell", listingId: 7, item: "/items/shard", qty, unitPrice: 100, gross: qty * 100, tax: qty * 4, net: qty * 96, ...more });
const qty = list => list.reduce((a, e) => a + e.qty, 0), history = [{ id: 7, qty: 483 }];

test("watched in fills on one PC, imported whole on the other: the imported copy goes", () => {
    const out = settle([sell(200), sell(283), sell(483, { imported: true, fromRecord: "work" })], history);
    assert.equal(qty(out), 483); assert.ok(out.every(e => !e.imported));
});
test("the imported copy keeps the fills nobody watched, its coins in step", () => {
    const out = settle([sell(200), sell(483, { imported: true, fromRecord: "work" })], history), left = out.find(e => e.imported);
    assert.equal(left.qty, 283); assert.equal(left.net, 283 * 96); assert.equal(qty(out), 483);
});
test("what adds up, one PC's own events, and a listing the history does not know are left alone", () => {
    for (const [events, known] of [[[sell(200), sell(283, { imported: true, fromRecord: "work" })], history], [[sell(283, { imported: true }), sell(400)], history], [[sell(483), sell(483, { imported: true, fromRecord: "work" })], []]]) assert.equal(settle(events, known), events);
});
test("buys settle the same way and the record's own events are not changed", () => {
    const own = { kind: "buy", listingId: 9, item: "/items/x", qty: 10, coins: 50 }, copy = { ...own, qty: 12, coins: 60, imported: true, fromRecord: "work" }, out = settle([own, copy], [{ id: 9, qty: 12 }]);
    assert.deepEqual(out.map(e => [e.qty, e.coins]), [[10, 50], [2, 10]]); assert.equal(copy.qty, 12);
});
