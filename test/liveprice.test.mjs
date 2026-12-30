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

// The Next price box: one block in both scripts, run here on a small stand-in page.
const cutBox = file => { const text = fs.readFileSync(new URL(file, here), "utf8").replace(/\r\n/g, "\n"), a = text.indexOf("// <nextprice>"), b = text.indexOf("// </nextprice>"); assert.ok(a > 0 && b > a, `${file}: the box is there`); return text.slice(a, b); };
const boxCode = cutBox("metz-dungeon-stats.user.js");
assert.equal(boxCode, cutBox("metz-combat-sim-helper.user.js"), "the two scripts carry the same box");
class El { constructor() { this.dataset = {}; this.style = {}; this.kids = []; this.on = {}; this.attrs = {}; this.parent = null; }
  append(...k) { for (const x of k) { x.parent = this; this.kids.push(x); } } appendChild(x) { this.append(x); } remove() { if (this.parent) this.parent.kids = this.parent.kids.filter(k => k !== this); this.parent = null; }
  get isConnected() { return !!this.parent; } setAttribute(k, v) { this.attrs[k] = v; } getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; } addEventListener(k, f) { this.on[k] = f; } }
const page = { store: {}, html: new El(), body: new El() }, tick = () => new Promise(r => setImmediate(r));
const load = (lead, gm) => { const opened = [];
  const api = new Function("location", "document", "localStorage", "window", "setInterval", "clearInterval", "GM_addValueChangeListener", `${stats}\n${boxCode}\nreturn nextPriceBox;`)(
    { hostname: "www.milkywayidle.com" }, { body: page.body, documentElement: page.html, querySelector: () => null, createElement: () => new El(), hidden: false },
    { getItem: k => page.store[k] ?? null, setItem: (k, v) => { page.store[k] = String(v); } }, { innerWidth: 1000 }, () => 1, () => {}, undefined)(
    { gmGet: async k => gm[k], gmSet: async (k, v) => { gm[k] = v; }, listKey: "L", seenKey: "S", from: "test", lead, t: (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => (v && k in v ? v[k] : m)), nameOf: i => i.name, open: h => opened.push(h) });
  return { api, opened }; };
const shown = () => page.body.kids.map(b => b.kids[0].textContent), press = i => page.body.kids[0].kids[i].on.click();
const refresh = () => { page.body.kids = []; page.html.attrs = {}; };
const see = (x, item) => x.api.heard({ itemHrid: item, orderBooks: [{ asks: [{ price: 5 }], bids: [{ price: 4 }] }] });
const at = Date.now(), L = { schema: "metz-price-list/1", at, label: "", items: [{ itemHrid: "/items/x", name: "X" }, { itemHrid: "/items/y", name: "Y" }] };
for (const lead of [true, false]) {
  refresh(); page.store = {}; const gm = { L: { ...L } }; let x = load(lead, gm);
  x.api.startGame(); await tick(); await tick();
  assert.deepEqual(shown(), ["Next price (1 of 2): X"]);
  press(0); assert.deepEqual(x.opened, ["/items/x"], "one click opens one item"); see(x, "/items/x");
  assert.deepEqual(shown(), ["Next price (2 of 2): Y"]); assert.deepEqual(x.opened, ["/items/x"], "nothing opens by itself");
  assert.equal(x.api.setOn(false), true); assert.deepEqual(shown(), [], "off"); x.api.setOn(true); assert.equal(shown().length, 1);
  see(x, "/items/y"); assert.deepEqual(shown(), ["All 2 prices seen. The simulator updates by itself."]);
  refresh(); x = load(lead, gm); x.api.startGame(); await tick(); await tick(); assert.deepEqual(shown(), [], "a finished list stays away over a refresh");
  gm.L = { ...L, at: at + 5, items: [{ itemHrid: "/items/z", name: "Z" }] }; x.api.startGame(); await tick(); await tick(); assert.deepEqual(shown(), ["Next price (1 of 1): Z"], "a new list replaces it");
  gm.L = { schema: L.schema, at: at + 9, clear: true, items: [] }; x.api.startGame(); await tick(); await tick(); assert.deepEqual(shown(), [], "the simulator went on to another zone");
  gm.L = { ...L, at: at + 12 }; x.api.startGame(); await tick(); await tick(); press(page.body.kids[0].kids.length - 1); assert.deepEqual(shown(), [], "put away with the x");
}
// Both installed: one box, whichever starts first, and off or put away in one is so in the other.
for (const order of [[true, false], [false, true]]) {
  refresh(); page.store = {}; const both = order.map(lead => ({ lead, ...load(lead, { L: { ...L } }) }));
  for (const x of both) { x.api.startGame(); await tick(); await tick(); }
  for (const x of both) x.api.redraw(); assert.equal(shown().length, 1, "one box");
  both.find(x => !x.lead).api.setOn(false); for (const x of both) x.api.redraw(); assert.equal(shown().length, 0);
}
console.log("next price: ok");
