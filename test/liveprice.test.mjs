// Live prices: the block both scripts carry, cut out of each and run. node test/liveprice.test.mjs
import fs from "node:fs";
import assert from "node:assert/strict";
const here = new URL("..", import.meta.url);
const cut = file => { const text = fs.readFileSync(new URL(file, here), "utf8").replace(/\r\n/g, "\n");
  const a = text.indexOf("// <liveprice>"), b = text.indexOf("// </liveprice>"); assert.ok(a > 0 && b > a, `${file}: the block is there`);
  return text.slice(a, b); };
const stats = cut("metz-dungeon-stats.user.js"), helper = cut("metz-combat-sim-helper.user.js");
assert.equal(stats, helper, "the two scripts carry the same block");
const { bookTops, mergeSeen, priceQueue } = new Function(`${stats}\nreturn { bookTops, mergeSeen, priceQueue };`)();

// The game's order-book message: one book per enhancement level, asks and bids in any order.
const books = { itemHrid: "/items/kraken_fang", orderBooks: [
  { asks: [{ price: 120, quantity: 3 }, { price: 110, quantity: 1 }], bids: [{ price: 90, quantity: 5 }, { price: 100, quantity: 2 }] },
  { asks: [], bids: [] }, {}, null, { asks: [{ price: 900, quantity: 1 }], bids: [] } ] };
assert.deepEqual(bookTops(books, 1000), { item: "/items/kraken_fang", levels: { 0: [110, 100, 1000], 4: [900, null, 1000] } }, "lowest ask, highest bid, empty levels left out");
assert.deepEqual(bookTops({ itemHrid: "/items/x", orderBooks: [{ asks: [], bids: [] }] }, 5), { item: "/items/x", levels: { 0: [null, null, 5] } }, "an empty book at +0 is still a sighting");
assert.equal(bookTops(null, 1), null); assert.equal(bookTops({ itemHrid: "/items/x" }, 1), null);
assert.deepEqual(bookTops({ itemHrid: "/items/x", orderBooks: [{ asks: [{ price: 0 }, { price: "7" }, { price: -1 }], bids: [{}] }] }, 1).levels, { 0: [7, null, 1] }, "only real prices count");

// Joining: the later sighting of each item and level wins, old ones are dropped.
const a = { "/items/x": { 0: [10, 9, 100], 2: [50, 40, 100] }, "/items/y": { 0: [1, 1, 10] } }, b = { "/items/x": { 0: [12, 11, 200] }, junk: 5 };
assert.deepEqual(mergeSeen(a, b, 50), { "/items/x": { 0: [12, 11, 200], 2: [50, 40, 100] } });
assert.deepEqual(mergeSeen(b, a, 0)["/items/x"][0], [12, 11, 200], "whichever way round");
assert.deepEqual(mergeSeen(null, undefined, 0), {});

// The button: done means seen within the fresh window; a skipped item is passed over but not counted as seen.
const items = [{ itemHrid: "/items/x", name: "X" }, { itemHrid: "/items/y", name: "Y" }, { itemHrid: "/items/z", name: "Z" }, null, {}];
const seen = { "/items/x": { 0: [1, 1, 990] }, "/items/y": { 0: [1, 1, 100] }, "/items/z": { 3: [1, 1, 999] } };
let q = priceQueue(items, seen, 1000, new Set(), 60);
assert.deepEqual([q.total, q.done, q.next.itemHrid, q.skipped], [3, 1, "/items/y", 0], "y was seen too long ago, z only at +3");
q = priceQueue(items, seen, 1000, new Set(["/items/y"]), 60);
assert.deepEqual([q.done, q.next.itemHrid, q.skipped], [1, "/items/z", 1]);
q = priceQueue(items, { ...seen, "/items/y": { 0: [1, 1, 995] }, "/items/z": { 0: [null, null, 999] } }, 1000, new Set(), 60);
assert.deepEqual([q.done, q.next], [3, null], "an empty book counts as seen");
assert.deepEqual(priceQueue(null, {}, 1, null, 60), { total: 0, done: 0, next: null, skipped: 0 });
console.log("liveprice: ok");
