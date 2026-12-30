// ==UserScript==
// @name         Metz Dungeon Stats
// @namespace    metzlii
// @version      0.2.103
// @description  One permanent record of your XP, your dungeon runs and the dungeon cash flow: keys crafted, consumables used, chests opened, loot sold. A damage meter per run, by player and ability. Tracked from the game's own messages, nothing estimated.
// @author       Metzli
// @license      MIT
// @homepageURL  https://github.com/Metzlii/metz-dungeon-stats
// @supportURL   https://github.com/Metzlii/metz-dungeon-stats/issues
// @downloadURL  https://update.greasyfork.org/scripts/603399/Metz%20Dungeon%20Stats.user.js
// @updateURL    https://update.greasyfork.org/scripts/603399/Metz%20Dungeon%20Stats.meta.js
// @match        https://www.milkywayidle.com/*
// @match        https://milkywayidle.com/*
// @match        https://www.milkywayidlecn.com/*
// @match        https://milkywayidlecn.com/*
// @match        https://test.milkywayidle.com/*
// @match        https://metzlii.github.io/metz-combat-simulator/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM_addValueChangeListener
// @grant        GM_getResourceText
// @noframes
// @require      https://cdn.jsdelivr.net/npm/lz-string@1.5.0/libs/lz-string.min.js
// @resource     mdsLocales https://cdn.jsdelivr.net/gh/Metzlii/metz-dungeon-stats@05128744c2f4ad5b4fe150710788022d167e7cbb/i18n/locales.json
// ==/UserScript==

/*
 * Milestones 1 and 2: capture and record; runs and time.
 *
 * Everything this script knows comes from the game's WebSocket. Each message is read once, turned into zero or more
 * small events, and each event is written once to IndexedDB. Nothing is estimated; where a value cannot be observed
 * the event says so. The Data panel shows the events newest first with the message each came from, so a run, a
 * chest or a sale that went missing or doubled can be seen rather than guessed at.
 *
 * Open questions from docs/design.md section 9 are answered by retained raw frames ("frames" store): the first
 * frames of every type, every party system chat message, every loot_opened, every action_completed that moved items,
 * every consumable cooldown message, and the login summary. Export them from the panel.
 */
(function () {
    "use strict";

    const VERSION = "0.2.103";
    // Which build of that version this file is: the version number moves once a release, so builds handed over in
    // between are told apart by this (shown on hovering the version in the panel, and as __mds.build).
    const BUILD = "2026-12-30.3";
    const LOG = "[Metz Dungeon Stats]";
    const W = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;
    // The script's own storage, the one store the simulator's page and the game's page both reach (operator,
    // 2026-11-26: Stats leads and works without the Metz Combat Sim Helper). GM_* where it exists, GM.* otherwise.
    const gmGet = async key => {
        try { if (typeof GM_getValue === "function") return GM_getValue(key, null); if (typeof GM !== "undefined" && GM && typeof GM.getValue === "function") return await GM.getValue(key, null); } catch (_e) { /* no storage */ }
        return null;
    };
    const gmSet = (key, value) => {
        try { if (typeof GM_setValue === "function") return GM_setValue(key, value); if (typeof GM !== "undefined" && GM && typeof GM.setValue === "function") return GM.setValue(key, value); } catch (_e) { /* no storage */ }
        return undefined;
    };
    // BEGIN talismanTables carrier (the same text in metz-dungeon-stats.user.js and metz-combat-sim-helper.user.js; change both)
    // The simulator's solver answers "what next" from tables too large to solve in the game tab (operator, 2026-12-29:
    // "send the tables from the site to the game. That way we keep the heavy load on the site"). The simulator's page
    // hands them over one price step at a time through #zone-talisman-tables (a megabyte or so each, packed); on that page
    // each piece goes into this script's storage, the one store both pages reach. In the game tab each piece is moved
    // into the game tab's own IndexedDB and blanked here, so the script's storage only ever holds what is in flight.
    function talismanTablesCarrier({ gmGet, gmSet, prefix, log }) {
        const HEAD = prefix + ".head", ACK = prefix + ".ack", KERNEL = prefix + ".kernel", pieceKey = (id, i) => `${prefix}.p.${id}.${i}`;
        const listen = (key, f) => { try { if (typeof GM_addValueChangeListener === "function") GM_addValueChangeListener(key, () => { f(); }); } catch (_e) { /* not offered */ } };
        // On the simulator's page. `yieldTo`: another script of ours leads there (Metz Dungeon Stats over the Helper).
        const site = ({ yieldTo = () => false } = {}) => {
            document.addEventListener("zone-talisman-tables", async () => {
                const node = document.getElementById("zone-talisman-tables");
                if (!node || yieldTo()) return;
                let p = null; try { p = JSON.parse(node.textContent || "null"); } catch (_e) { p = null; }
                if (!p || p.schema !== "metz-talisman-tables/1" || typeof p.id !== "string" || !/^[a-z0-9]{6,24}$/.test(p.id) || !(p.n > 0 && p.n <= 64) || !(p.i >= 0 && p.i < p.n) || typeof p.data !== "string" || !p.meta) {
                    node.dataset.stored = `${p && p.id}:${p && p.i}:error`; return; }
                try {
                    // A send the game never took is cleared when the next one starts.
                    if (p.i === 0) { const old = await gmGet(HEAD); if (old && old.id && old.id !== p.id) for (let i = 0; i < (old.n || 0); i++) await gmSet(pieceKey(old.id, i), ""); }
                    await gmSet(pieceKey(p.id, p.i), { m: p.meta, d: p.data });
                    await gmSet(HEAD, { id: p.id, n: p.n, have: p.i + 1, at: Date.now() });
                    node.dataset.stored = `${p.id}:${p.i}:ok`;
                } catch (e) { log("talisman tables: a piece was not stored", e); node.dataset.stored = `${p.id}:${p.i}:error`; }
            });
            // The solver's kernel file on its own (#zone-talisman-kernel): the simulator sends it with the weights, so a plan can
            // be worked out in the game tab (talismanGameSolve). Kept once; the page is told which one is held.
            const held = () => gmGet(KERNEL).then(k => { if (k && k.v) document.documentElement.dataset.talismanKernelHeld = String(k.v); }, () => {});
            document.addEventListener("zone-talisman-kernel", async () => {
                const node = document.getElementById("zone-talisman-kernel");
                if (!node || yieldTo()) return;
                let p = null; try { p = JSON.parse(node.textContent || "null"); } catch (_e) { p = null; }
                if (!p || p.schema !== "metz-talisman-kernel/1" || typeof p.v !== "string" || !/^[a-z0-9]{6,40}$/.test(p.v) || typeof p.data !== "string") return;
                try { await gmSet(KERNEL, { v: p.v, d: p.data, at: Date.now() }); node.dataset.stored = `${p.v}:ok`; node.textContent = ""; held(); } catch (e) { log("talisman kernel: not stored", e); node.dataset.stored = `${p.v}:error`; }
            });
            held();
            // How far the game tab has got, for the page's progress bar.
            const ack = () => gmGet(ACK).then(a => { if (a && a.id) document.documentElement.dataset.talismanTablesInGame = `${a.id}:${a.got}:${a.n}`; }, () => {});
            ack(); listen(ACK, ack); setInterval(ack, 1500);
        };
        // In the game tab: the store, and the pull that fills it.
        const DB = "metz-talisman-tables", KEEP = 4;
        const open = () => new Promise((res, rej) => { const q = indexedDB.open(DB, 1);
            q.onupgradeneeded = () => { q.result.createObjectStore("pieces"); q.result.createObjectStore("sets"); };
            q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
        const tx = (db, store, mode, f) => new Promise((res, rej) => { const t = db.transaction(store, mode), r = f(t.objectStore(store));
            t.oncomplete = () => res(r ? r.result : undefined); t.onerror = t.onabort = () => rej(t.error); });
        const unpack = async text => { const bin = atob(text), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer(); };
        const game = ({ yieldTo = () => false } = {}) => {
            let busy = false, again = false, onSet = () => {};
            const pull = async () => {
                if (yieldTo()) return;
                if (busy) { again = true; return; }
                busy = true;
                try {
                    const head = await gmGet(HEAD);
                    if (head && head.id && head.n > 0) {
                        const db = await open();
                        try {
                            const set = (await tx(db, "sets", "readonly", s => s.get(head.id))) || { id: head.id, n: head.n, have: [], at: Date.now() };
                            const have = new Set(set.have), before = have.size;
                            for (let i = 0; i < head.n; i++) {
                                if (have.has(i)) continue;
                                const v = await gmGet(pieceKey(head.id, i));
                                if (!v || !v.d || !v.m) continue;
                                const value = v.m.kind === "manifest" ? JSON.parse(v.d) : await unpack(v.d);
                                await tx(db, "pieces", "readwrite", s => s.put(value, `${head.id}:${i}`));
                                have.add(i); set.have = [...have]; set.at = Date.now();
                                await tx(db, "sets", "readwrite", s => s.put(set, head.id));
                                await gmSet(pieceKey(head.id, i), "");
                                await gmSet(ACK, { id: head.id, got: have.size, n: head.n, at: Date.now() });
                            }
                            if (have.size === head.n && before < head.n) {
                                // The newest few sets stay; an older one goes with its pieces.
                                await prune(db);
                                onSet(head.id);
                            }
                        } finally { db.close(); }
                    }
                } catch (e) { log("talisman tables: not taken from the script's storage", e); }
                busy = false;
                if (again) { again = false; pull(); }
            };
pull(); listen(HEAD, pull); setInterval(() => { if (!document.hidden) pull(); }, 3000);
            const prune = async db => { const all = (await tx(db, "sets", "readonly", s => s.getAll())) || [];
                for (const old of all.sort((a, b) => b.at - a.at).slice(KEEP)) {
                    await tx(db, "pieces", "readwrite", s => s.delete(IDBKeyRange.bound(`${old.id}:`, `${old.id}:\uffff`)));
                    await tx(db, "sets", "readwrite", s => s.delete(old.id)); } };
            return {
                onSet: f => { onSet = f; },
                // The kernel file from an imported weights file, kept as the simulator's own send is.
                keepKernel: k => (k && k.v && k.data ? gmSet(KERNEL, { v: String(k.v), d: String(k.data), at: Date.now() }) : Promise.resolve()),
                // The kernel file the simulator sent with the weights; else the one that came with the newest sent set.
                engine: async () => { const k = await gmGet(KERNEL); if (k && k.d) return unpack(k.d);
                    const db = await open(); try { const all = ((await tx(db, "sets", "readonly", s => s.getAll())) || []).filter(x => x.have.length === x.n).sort((a, b) => b.at - a.at);
                        return all.length ? await tx(db, "pieces", "readonly", s => s.get(`${all[0].id}:${all[0].n - 1}`)) : null; } finally { db.close(); } },
                // A set worked out in the game tab, kept as a sent one is: the manifest, one table per step, the kernel file last.
                store: async (manifest, tables, kernel) => { const db = await open(); try { const id = manifest.id, n = tables.length + 2;
                    await tx(db, "pieces", "readwrite", s => s.put(manifest, `${id}:0`));
                    for (let q = 0; q < tables.length; q++) await tx(db, "pieces", "readwrite", s => s.put(tables[q].buffer, `${id}:${q + 1}`));
                    await tx(db, "pieces", "readwrite", s => s.put(kernel, `${id}:${n - 1}`));
                    await tx(db, "sets", "readwrite", s => s.put({ id, n, have: Array.from({ length: n }, (_, i) => i), at: Date.now() }, id));
                    await prune(db); } finally { db.close(); } onSet(manifest.id); },
                // The complete sets, newest first, each with its manifest; and one table of a set (step q of the manifest's steps).
                sets: async () => { const db = await open(); try { const all = ((await tx(db, "sets", "readonly", s => s.getAll())) || []).filter(x => x.have.length === x.n).sort((a, b) => b.at - a.at), out = [];
                    for (const x of all) { const manifest = await tx(db, "pieces", "readonly", s => s.get(`${x.id}:0`)); if (manifest) out.push({ id: x.id, at: x.at, n: x.n, manifest }); } return out; } finally { db.close(); } },
                // The solver's kernel file: the last piece of a set.
                kernel: async (id, n) => { const db = await open(); try { return await tx(db, "pieces", "readonly", s => s.get(`${id}:${n - 1}`)); } finally { db.close(); } },
                table: async (id, q) => { const db = await open(); try { const b = await tx(db, "pieces", "readonly", s => s.get(`${id}:${q + 1}`)); return b ? new Float32Array(b) : null; } finally { db.close(); } },
            };
        };
        return { site, game };
    }
    // BEGIN talismanGameSolve
    // The in-game solve (operator, 2026-12-29: "add the in game crafting solver ... It'd still need to have weights sent
    // from the site"). The kernel does all of it (kernel-talisman/src/game.rs: the setup, one solve per price of money,
    // and the choice of how hard to push); this lays out what the script knows as the numbers it takes and reads the
    // answer back. `model` is talismanPlanner's value model for the talisman (line, best, specialCap).
    //   mods: the simulator's modifier list in its order ({ hrid, group, weight }); start: [{ hrid, grade, locked }];
    //   prices: coins by item key (reforging ... binding, basicCore, advancedCore, expertCore), null when unknown.
    const TALISMAN_GAME_ITEMS = { reforging: "/items/reforging_orb", reshaping: "/items/reshaping_orb", mutation: "/items/mutation_orb", focus: "/items/focus_orb", attunement: "/items/attunement_orb",
        exchange: "/items/exchange_orb", binding: "/items/binding_orb", basicCore: "/items/basic_talisman_core", advancedCore: "/items/advanced_talisman_core", expertCore: "/items/expert_talisman_core" };
    const TALISMAN_GAME_PRICES = ["reforging", "reshaping", "mutation", "focus", "attunement", "exchange", "binding", "expertCore"];
    function talismanGameInput({ mods, model, start, budget, prices, seed = 1, tries = 1000, rules = {}, perPoint = 0 }) {
        const r = { gradeWeights: [32, 16, 8, 4, 2, 1], shiftDown: 0.65, shiftUp: 0.15, maxGrade: 6, focusWeight: 5, exchangeShuffles: false, ...rules };
        const at = new Map(mods.map((m, i) => [m.hrid, i])), coin = k => (prices[k] == null ? NaN : Number(prices[k]));
        if (start.length > 4 || start.some(l => !at.has(l.hrid))) return null;
        // Built to three lines before anything is rolled: a first line is one Basic Talisman Core, the second five, the third one Advanced.
        const build = (start.length ? 0 : coin("basicCore")) + (start.length < 2 ? 5 * coin("basicCore") : 0) + (start.length < 3 ? coin("advancedCore") : 0);
        const head = [budget, model.best, model.specialCap, seed, tries, r.exchangeShuffles ? 1 : 0, start.length < 3 ? build : NaN, r.shiftDown, r.shiftUp, r.maxGrade, r.focusWeight, mods.length, start.length];
        for (let i = 0; i < 4; i++) { const l = start[i]; head.push(l ? at.get(l.hrid) : 0, l ? l.grade : 0, l && l.locked ? 1 : 0); }
        head.push(...r.gradeWeights, ...TALISMAN_GAME_PRICES.map(coin));
        for (const m of mods) head.push(Number(m.weight), m.group === "special" ? 1 : 0, ...[1, 2, 3, 4, 5, 6].map(g => model.line(m.hrid, g)));
        // The most a 1% of the best talisman may cost, as a price of money (best talismans per 1e9 coins; 0: none).
        head.push(Number(perPoint) > 0 ? 1e7 / Number(perPoint) : 0);
        return Float64Array.from(head);
    }
    // Runs it. `tick(done, total)` after each piece of work; `pause()` between pieces (a promise) keeps the page alive
    // when this runs on the page's own thread. Resolves what a sent set's manifest holds, and one table per step.
    async function talismanGameRun(kernelBytes, input, mods, tick = () => {}, pause = () => null) {
        const { instance } = await WebAssembly.instantiate(kernelBytes, {}), ex = instance.exports;
        if (typeof ex.tg_new !== "function") throw new Error("old kernel");
        // A price for a 1% was given: an engine from before it could read one would work the plan out without it.
        if (input[input.length - 1] > 0 && typeof ex.tg_coin !== "function") throw new Error("old kernel");
        const p = ex.ts_alloc(input.length) >>> 0; new Float64Array(ex.memory.buffer).set(input, p / 8);
        const g = ex.tg_new(p, input.length) >>> 0; ex.ts_free(p, input.length);
        try {
            const total = ex.tg_work(g) >>> 0;
            for (let left = total; left > 0;) { left = ex.tg_step(g) >>> 0; tick(total - left, total); await pause(); }
            // The kernel's memory can move whenever it allocates: a view is made after the call it is for, never before.
            const outAt = ex.tg_out(g) >>> 0, o = new Float64Array(ex.memory.buffer, outAt, ex.tg_out_len(g) >>> 0).slice();
            const [k, mean, spend, states, steps, classes, sets, setupLen] = o;
            let q = 8; const take = n => { const part = Array.from(o.subarray(q, q + n)); q += n; return part; };
            const js = take(steps), lambdas = take(steps), cfg = take(setupLen), classOf = take(mods.length), focusSets = [];
            for (let f = 0; f < sets; f++) focusSets.push(take(take(1)[0]).map(i => mods[i].hrid));
            const tables = js.map((_, i) => { const at = ex.tg_table(g, i) >>> 0; return new Float32Array(ex.memory.buffer, at, states).slice(); });
            return { k, mean, spend, states, steps: js.map((j, i) => ({ j, lambda: lambdas[i] })), tables,
                kernel: { cfg, prices: Array.from(input.subarray(31, 39), v => (Number.isNaN(v) ? null : v)), classes, classOf: Object.fromEntries(mods.map((m, i) => [m.hrid, classOf[i]])), focusSets } };
        } finally { ex.tg_drop(g); }
    }
    // END talismanGameSolve
    // What to do next with a talisman, read from the tables the simulator sent (operator, 2026-12-29). The decision is the
    // simulator's own (talismanSolver.mjs playBudget): the table for the price of money nearest k x the best talisman /
    // the coins left, the best action whose cost the coins left cover, and a new roll kept when the talisman it gives is
    // worth more to carry on from. Each sent set is tied to one talisman (operator: "Yes tie to 1 talisman"): by the
    // game's id when the simulator knew it, else by its lines as sent, else by hand (attach). What was spent on it is
    // counted here (used) and can be corrected (setLeft). Kept in the game page's own storage.
    function talismanSolverGame({ carry, log, onChange }) {
        const STATE_KEY = "metz-talisman-plans", PRICE_OF = ["reforging", "reshaping", "mutation", "focus", "attunement", "exchange", "binding", "expertCore"];
        // Between two actions of the same worth: the kernel's own order (lib.rs options), but Unlock last. Unlocking and then
        // locking another line (or adding the line) is worth exactly what doing that directly is, and is one click more.
        const ORDER = [0, 1, 3, 2, 5, 4, 6, 7, 8];
        const ACTS = ["reforging", "reshaping", "mutation", "focus", "attunement", "exchange", "lock", "addLine", "unlock"];
        const ITEM_PRICE = { reforging_orb: "reforging", reshaping_orb: "reshaping", mutation_orb: "mutation", focus_orb: "focus", attunement_orb: "attunement", exchange_orb: "exchange", binding_orb: "binding",
            basic_talisman_core: "basicCore", advanced_talisman_core: "advancedCore", expert_talisman_core: "expertCore" };
        let sets = [], loaded = false, reading = false;
        const state = () => { try { return JSON.parse(localStorage.getItem(STATE_KEY) || "{}") || {}; } catch (_e) { return {}; } };
        const save = s => { try { localStorage.setItem(STATE_KEY, JSON.stringify(s)); } catch (_e) { /* storage full */ } };
        const reload = () => { if (reading) return; reading = true;
            carry.sets().then(list => { sets = list; loaded = true; reading = false;
                const st = state(), live = new Set(list.map(x => x.id)); let changed = false;
                for (const id of Object.keys(st)) if (!live.has(id)) { delete st[id]; changed = true; }
                if (changed) save(st); onChange(); }, e => { reading = false; log("talisman plan: the sent sets were not read", e); }); };
        carry.onSet(() => reload());
        // One kernel at a time: the set whose talisman is being looked at, holding one price step's table.
        let kern = null;
        const fail = (e, error) => { e.failed = true; e.busy = false; log("talisman plan: not read", error); onChange(); };
        const open = set => { if (kern && kern.id === set.id) return kern;
            const e = kern = { id: set.id, k: null, q: -1, sid: -1, busy: true, failed: false };
            carry.kernel(set.id, set.n).then(bytes => WebAssembly.instantiate(bytes, {})).then(({ instance }) => { const ex = instance.exports, cfg = set.manifest.kernel.cfg, f64 = () => new Float64Array(ex.memory.buffer);
                const p = ex.ts_alloc(cfg.length) >>> 0; f64().set(cfg, p / 8); const h = ex.ts_new(p, cfg.length) >>> 0; ex.ts_free(p, cfg.length);
                const n = ex.ts_states(h) >>> 0; if (n !== set.manifest.states) throw new Error("the kernel and the tables do not match");
                e.k = { ex, h, n, f64, pp: ex.ts_alloc(8) >>> 0, io: ex.ts_alloc(80) >>> 0, wp: ex.ts_alloc(n) >>> 0 }; e.busy = false; onChange(); }).catch(error => fail(e, error));
            return e; };
        const hold = (set, e, q) => { if (e.q === q) return true; if (e.busy || !e.k) return false; e.busy = true;
            carry.table(set.id, q).then(tab => { const { ex, h, n, f64, pp, wp } = e.k; if (!tab || tab.length !== n) throw new Error("a table is missing");
                if (e.sid >= 0) ex.ts_forget(h, e.sid);
                f64().set(tab, wp / 8); f64().set(set.manifest.kernel.prices.map(v => (v == null ? NaN : v)), pp / 8);
                e.sid = ex.ts_keep(h, set.manifest.steps[q].lambda, pp, wp) >>> 0; e.q = q; e.busy = false; onChange(); }).catch(error => fail(e, error));
            return false; };
        const sig = ls => ls.map(l => `${l.hrid}:${l.grade}`).sort().join("|");
        const setFor = (tl, lines) => { const st = state(), tid = String(tl.id), free = x => !(st[x.id] && st[x.id].tid);
            let s = sets.find(x => st[x.id] && st[x.id].tid === tid); if (s) return { set: s };
            s = sets.find(x => free(x) && x.manifest.talismanId != null && String(x.manifest.talismanId) === tid)
                || sets.find(x => free(x) && x.manifest.talismanId == null && (x.manifest.start || []).length && sig(x.manifest.start) === sig(lines));
            if (s) { st[s.id] = { tid, spent: 0 }; save(st); return { set: s }; }
            return { offer: sets.find(x => free(x) && x.manifest.talismanId == null) || null }; };
        // lines: { hrid, grade, locked }. worth(line): the line's worth on the weights, to choose between two lines of a kind.
        function step(tl, lines, worth) {
            if (!loaded) { reload(); return null; }
            if (!sets.length) return null;
            const { set, offer } = setFor(tl, lines);
            if (!set) return { none: true, offer: offer ? offer.id : null };
            const m = set.manifest, spent = Number((state()[set.id] || {}).spent) || 0, left = Math.max(0, m.budget - spent), base = { set: set.id, budget: m.budget, left, best: Number(m.best) || 0, madeHere: !!m.madeHere, perPoint: Number(m.perPoint) || 0, ...(m.madeHere && m.mean > 0 && m.best > 0 ? { share: m.mean / m.best, spend: m.spend } : {}) };
            if (lines.length < 3) return { ...base, act: "build" };
            const byBudget = (Number(m.k) || 0.12) * m.best / Math.max(left, 1e-9);
            if (byBudget > 6 * m.best / m.budget) return { ...base, act: "stop", why: "budget" };
            // The player's own price for a 1% of the best talisman: money is never held cheaper than it.
            const want = Math.max(byBudget, Number(m.perPoint) > 0 ? 0.01 * m.best / Number(m.perPoint) : 0);
            let q = 0, near = Infinity; m.steps.forEach((s, i) => { const r = s.lambda / want, d = r > 1 ? r : 1 / r; if (d < near) { near = d; q = i; } });
            const e = open(set);
            if (e.failed) return { ...base, act: "error" };
            if (!e.k || !hold(set, e, q)) return { ...base, loading: true };
            const C = m.kernel.classes, kindOf = l => (m.kernel.classOf[l.hrid] != null ? m.kernel.classOf[l.hrid] : C - 1) * 6 + l.grade - 1, NONE = C * 6;
            const stateOf = ls => { const kk = ls.map(kindOf), li = ls.findIndex(l => l.locked); return li < 0 ? [NONE, kk] : [kk[li], kk.filter((_, i) => i !== li)]; };
            const { ex, h, f64, io } = e.k;
            const valueOf = ls => { const [L, us] = stateOf(ls); f64().set(us, io / 8); return ex.ts_value_of(h, e.sid, ls.length, L, io, us.length); };
            const [L, us] = stateOf(lines); f64().set(us, io / 8); ex.ts_options(h, e.sid, lines.length, L, io, us.length, io + 32);
            const o = new Float64Array(ex.memory.buffer, io + 32, 67).slice(), list = Array.from({ length: o[0] }, (_, i) => ({ act: o[3 + i * 4], extra: o[4 + i * 4], v: o[5 + i * 4] }));
            // The tables arrive as 32-bit numbers, so two actions the simulator holds exactly equal can come out a hair apart
            // here (7 of 400 random talismans). Within a millionth they are treated as equal, as the simulator has them:
            // nothing a hair over stopping is taken, and between equals ORDER decides.
            const cost = a => (a === 8 ? 0 : Number(m.prices[PRICE_OF[a]]) || 0), tol = 1e-6 * Math.max(Math.abs(o[1]), 1e-12);
            const can = list.filter(a => cost(a.act) <= left && a.v > o[1] + tol);
            const pick = can.length ? can.filter(a => a.v >= can[0].v - tol).reduce((x, y) => (ORDER[y.act] < ORDER[x.act] ? y : x)) : null;
            // A new roll is kept when it is worth more to carry on from (the same line count: a roll never adds a line).
            // Worth the same to carry on from (the plan rolls again whatever is kept): the one worth more as it stands is kept
            // (operator, 2026-12-29: "it chooses not to keep clearly better rolls").
            const sum = ls => ls.reduce((a, l) => a + (Number(worth(l)) || 0), 0);
            // more: the caller's own word that the roll is worth more as it stands (it knows the whole belt); without it the
            // lines' worths are added up. The tables are 32-bit, so equal is within a millionth, as above.
            const accept = (cand, _lines, more) => { if (cand.length !== lines.length) return false; const was = valueOf(lines), now = valueOf(cand), eq = 1e-6 * Math.max(Math.abs(was), 1e-12);
                return now > was + eq || (now >= was - eq && (typeof more === "boolean" ? more : sum(cand) > sum(lines) + 1e-13)); };
            if (!pick) return { ...base, act: "stop", why: "worth", accept };
            const out = { ...base, act: ACTS[pick.act], coins: cost(pick.act), accept };
            if (pick.act === 3) out.focus = (m.kernel.focusSets[pick.extra] || []).slice();
            if (pick.act === 6) { let p = -1; lines.forEach((l, i) => { if (!l.locked && kindOf(l) === pick.extra && (p < 0 || worth(l) > worth(lines[p]))) p = i; }); out.lock = p; }
            return out;
        }
        // A plan worked out here (talismanGameSolve): off the page's thread when the page allows a worker, else in pieces on
        // it. One at a time. The answer is kept as a sent set is, tied to the talisman it was made for.
        let working = null, failed = null;
        const away = (bytes, input, mods, tick) => new Promise((res, rej) => {
            let w = null, url = null, heard = false;
            const end = (f, v) => { try { if (w) w.terminate(); } catch (_e) { /* gone */ } try { if (url) URL.revokeObjectURL(url); } catch (_e) { /* gone */ } f(v); };
            const none = () => Object.assign(new Error("no worker"), { noWorker: true });
            try { url = URL.createObjectURL(new Blob([`${talismanGameRun.toString()}\nonmessage = e => talismanGameRun(e.data.bytes, e.data.input, e.data.mods, (done, total) => postMessage({ done, total })).then(out => postMessage({ out }, out.tables.map(x => x.buffer)), error => postMessage({ error: String((error && error.message) || error) }));`], { type: "text/javascript" }));
                w = new Worker(url); } catch (_e) { end(rej, none()); return; }
            w.onmessage = e => { heard = true; const d = e.data || {}; if (d.out) end(res, d.out); else if (d.error) end(rej, new Error(d.error)); else tick(d.done, d.total); };
            w.onerror = e => { if (e && e.preventDefault) e.preventDefault(); end(rej, heard ? new Error((e && e.message) || "worker") : none()); };
            w.postMessage({ bytes, input, mods });
        });
        // { tl, lines, mods, model, budget, prices }: see talismanGameInput. Resolves true when the plan is kept.
        const solve = async ({ tl, lines, mods, model, budget, prices, perPoint = 0 }) => {
            if (working) return false;
            const tid = String(tl.id); failed = null; working = { tid, done: 0, total: 0 }; onChange();
            try {
                const bytes = await carry.engine();
                if (!bytes) throw Object.assign(new Error("no kernel"), { code: "kernel" });
                const input = talismanGameInput({ mods, model, start: lines, budget, prices, perPoint });
                if (!input) throw new Error("a line of this talisman is not in the simulator's list");
                const tick = (done, total) => { if (working) { working = { tid, done, total }; onChange(); } };
                let out; try { out = await away(bytes.slice(0), input, mods, tick); }
                catch (e) { if (!e.noWorker) throw e; out = await talismanGameRun(bytes, input, mods, tick, () => new Promise(r => setTimeout(r, 0))); }
                const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
                await carry.store({ schema: "metz-talisman-tables/1", id, at: new Date().toISOString(), madeHere: true, states: out.states, steps: out.steps, best: model.best, budget, prices, k: out.k, perPoint: Number(perPoint) > 0 ? Number(perPoint) : 0,
                    mean: out.mean, spend: out.spend, start: lines.map(l => ({ hrid: l.hrid, grade: l.grade })), talismanId: tid, kernel: out.kernel }, out.tables, bytes);
                const st = state(); for (const key of Object.keys(st)) if (st[key] && st[key].tid === tid) delete st[key]; st[id] = { tid, spent: 0 }; save(st);
                working = null; loaded = false; reload(); return true;
            } catch (e) { log("talisman plan: not worked out here", e); working = null; failed = { tid, code: e && e.code === "kernel" ? "kernel" : /old kernel/.test(String(e && e.message)) ? "kernel" : "failed" }; onChange(); return false; }
        };
        return { step, reload, solve,
            // How far a plan being worked out here has got ({ done, total }), and why the last one failed ("kernel": none was sent).
            working: tid => (working && working.tid === String(tid) ? working : null), busy: () => !!working,
            failed: tid => (failed && failed.tid === String(tid) ? failed.code : null),
            // Ties the set to this talisman (a new talisman has nothing to be matched by).
            attach: (setId, tid) => { const st = state(); st[setId] = { tid: String(tid), spent: 0 }; save(st); onChange(); },
            // Orbs and cores used on a talisman, { item hrid: count }: their cost at the sent prices comes off its coins left.
            used: (tid, items) => { const st = state(), set = sets.find(x => st[x.id] && st[x.id].tid === String(tid)); if (!set) return;
                let coins = 0; for (const [hrid, qty] of Object.entries(items || {})) { const key = ITEM_PRICE[String(hrid).split("/").pop()]; coins += (Number(set.manifest.prices[key]) || 0) * (Number(qty) || 0); }
                if (coins > 0) { st[set.id].spent = (Number(st[set.id].spent) || 0) + coins; save(st); onChange(); } },
            setLeft: (setId, coins) => { const st = state(), set = sets.find(x => x.id === setId); if (!set || !st[setId] || !(coins >= 0)) return; st[setId].spent = Math.max(0, set.manifest.budget - coins); save(st); onChange(); },
            drop: setId => { const st = state(); delete st[setId]; save(st); onChange(); } };
    }
    // END talismanTables carrier
    const talismanTablesCarry = talismanTablesCarrier({ gmGet, gmSet, prefix: "mds.talTables", log: (what, error) => console.warn(LOG, what, error) });
    const TALISMAN_GM_KEY = "mds.talismanAdvice", GAME_TALISMAN_KEY = "mds.gameTalisman";
    // The simulator's Send to game: the page writes the package into #zone-talisman-to-game and fires the event; the
    // answer is an attribute on that node. Nothing else of this script runs on the simulator's page.
    if (location.hostname === "metzlii.github.io") {
        talismanTablesCarry.site();
        try { document.documentElement.dataset.mdsTalisman = VERSION; } catch (_e) { /* fine */ }
        document.addEventListener("zone-talisman-to-game", () => {
            const node = document.getElementById("zone-talisman-to-game");
            let pkg = null;
            try { pkg = JSON.parse((node && node.textContent) || "null"); } catch (_e) { pkg = null; }
            if (!pkg || typeof pkg !== "object" || pkg.schema !== "metz-talisman-advice/1" || !pkg.weights) { if (node && !node.dataset.stored) node.dataset.stored = "error"; return; }
            Promise.resolve(gmSet(TALISMAN_GM_KEY, pkg)).then(() => { if (node) node.dataset.stored = "ok"; console.log(LOG, `stored talisman advice for ${pkg.player || "?"}`); }, () => { if (node && !node.dataset.stored) node.dataset.stored = "error"; });
        });
        // A talisman sent from the game's talisman window (Send to simulator): handed to the simulator's page in
        // #game-talisman-to-site and the game-talisman-to-site event, at once and again whenever the game tab sends one.
        const pullGameTalisman = (() => { let seen = ""; return () => gmGet(GAME_TALISMAN_KEY).then(p => {
            const at = (p && p.at) || ""; if (!at || at === seen || !document.body) return; seen = at;
            let node = document.getElementById("game-talisman-to-site");
            if (!node) { node = document.createElement("script"); node.type = "application/json"; node.id = "game-talisman-to-site"; document.body.appendChild(node); }
            node.textContent = JSON.stringify(p); document.dispatchEvent(new CustomEvent("game-talisman-to-site"));
        }, () => {}); })();
        if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", pullGameTalisman); else pullGameTalisman();
        try { if (typeof GM_addValueChangeListener === "function") GM_addValueChangeListener(GAME_TALISMAN_KEY, () => { pullGameTalisman(); }); } catch (_e) { /* not offered */ }
        setInterval(() => { if (!document.hidden) pullGameTalisman(); }, 3000);

        return;
    }
    // In the game: the tables the simulator sent are taken into this tab's own store as they arrive.
    const talismanTables = talismanTablesCarry.game();
    // What to do next with a talisman, from those tables; the talisman window is drawn again when an answer is ready.
    let talismanSolverRedraw = () => {};
    const talismanSolver = talismanSolverGame({ carry: talismanTables, log: (what, error) => console.warn(LOG, what, error), onChange: () => talismanSolverRedraw() });
    const DEVICE_KEY = "mds-device-v1";
    const PANEL_KEY = "mds-panel-v1";

    // ---------------------------------------------------------------------------------------------------------------
    // Small helpers
    // ---------------------------------------------------------------------------------------------------------------
    const warn = (...a) => { try { console.warn(LOG, ...a); } catch (_e) { /* quiet */ } };
    // Performance monitor (operator, 2026-11-28, after a 927 ms run summary froze every sale). Two readings:
    //   this script: every message handler, redraw and calculation is timed, per label: count, total, slowest, and
    //     the last 5 minutes in one-minute buckets;
    //   the page: every frame later than 50 ms (the game, every script and the browser together). Where the browser
    //     reports long animation frames (Chrome 123+), each long frame's script time is credited to the script it
    //     came from, so other userscripts show by name; Firefox has no such report, so there only the stalls show.
    // Read it in Data > Diagnostics, or window.__mds.perf() in the console.
    // 2026-11-28 (operator: "it saw a 600 ms freeze but not when or by what"): every freeze keeps its time, how much of
    // it was this script's own work and which of its steps took the most, and the ten longest are kept apart from the
    // latest ones so a long freeze does not scroll away.
    const PERF = { start: performance.now(), startAt: Date.now(), stats: new Map(), stalls: { n: 0, ms: 0, worst: 0, list: [], longest: [] }, scripts: new Map(), loaf: false, depth: 0, spans: [] };
    // Page load (operator, 2026-11-28: the longest freezes were all at load): the steps of the load on the page's clock,
    // so each freeze in the first half minute sits between the steps it came between.
    PERF.marks = [{ name: "this script started", t: PERF.start }];
    const perfMark = (name, extra) => { if (PERF.marks.length < 40) PERF.marks.push({ name, t: performance.now(), extra: extra || "" }); };
    try { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => perfMark("page structure ready (DOMContentLoaded)"), { once: true }); W.addEventListener("load", () => perfMark("page and its files loaded (load event)"), { once: true }); } catch (_e) { /* fine */ }
    // A test set (operator, 2026-11-28: "a proper test set" to replay at home): from a page load on, every game message
    // as it arrived, kept in memory until Stop and save (or 25 minutes / 60 MB), then one gzip file with the record and
    // the live meter state. Turned on by a flag in this browser, so the reload that starts it is recorded from its start.
    const TESTSET_KEY = "mds-testset", TESTSET_MAX_MS = 25 * 60e3, TESTSET_MAX_BYTES = 60e6;
    let TESTSET = null, testsetSaving = false, diagExportRef = null;
    try { const v = Number(localStorage.getItem(TESTSET_KEY)); if (v && Date.now() - v < 3600e3) TESTSET = { startedAt: Date.now(), t0: performance.now(), msgs: [], bytes: 0, dropped: 0, stopped: null }; else if (v) localStorage.removeItem(TESTSET_KEY); } catch (_e) { /* no flag */ }
    const perfMinute = () => Math.floor(performance.now() / 60000);
    function perfAdd(label, ms, top, t0) {
        if (top) { PERF.topMs = (PERF.topMs || 0) + ms; const mm = perfMinute(); PERF.topMin = PERF.topMin || new Map(); PERF.topMin.set(mm, (PERF.topMin.get(mm) || 0) + ms); }
        if (t0 != null) { PERF.spans.push({ t0, t1: t0 + ms, label, top: !!top }); if (PERF.spans.length > 800) PERF.spans.splice(0, 200); }
        let st = PERF.stats.get(label); if (!st) PERF.stats.set(label, st = { n: 0, ms: 0, max: 0, min: new Map() });
        st.n++; st.ms += ms; if (ms > st.max) st.max = ms;
        const m = perfMinute(); st.min.set(m, (st.min.get(m) || 0) + ms); if (st.min.size > 6) for (const k of st.min.keys()) if (k < m - 5) st.min.delete(k);
    }
    function perfTime(label, fn) { const t = performance.now(), top = PERF.depth++ === 0; try { return fn(); } finally { PERF.depth--; perfAdd(label, performance.now() - t, top, t); } }
    // This script's work inside [from, to] (performance.now() clock): its outermost steps' time, and the steps that took
    // the most (inner ones too, so "panel redraw" can show the run summary under it).
    function perfWithin(from, to) {
        let own = 0; const by = new Map();
        for (const sp of PERF.spans) { if (sp.t1 < from || sp.t0 > to) continue; const ms = Math.min(sp.t1, to) - Math.max(sp.t0, from); if (ms <= 0) continue; if (sp.top) own += ms; by.set(sp.label, (by.get(sp.label) || 0) + ms); }
        return { own: Math.round(own), steps: [...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([label, ms]) => ({ label, ms: Math.round(ms) })) };
    }
    // Clues for what froze the page when it was not this script (Firefox cannot say which script ran): the game's
    // messages as they arrive (type and size), page changes by the area they hit, the player's clicks and keys, the tab
    // coming back to the front, and downloads finishing. Kept for ten seconds.
    const CLUES = [];
    const clue = c => { c.t = performance.now(); CLUES.push(c); if (CLUES.length > 600) CLUES.splice(0, 150); };
    const areaSeen = new WeakMap();
    const areaOf = el => { if (!el) return "page"; let a = areaSeen.get(el); if (!a) { a = areaFind(el); areaSeen.set(el, a); } return a; };
    const areaFind = el => {
        for (let n = el && el.nodeType === 1 ? el : el && el.parentElement, i = 0; n && i < 4; n = n.parentElement, i++) {
            const c = typeof n.className === "string" ? n.className.trim().split(/\s+/)[0] : ""; if (!c) continue;
            if (/^mds/.test(c) || n.id === "mds-root") return "Dungeon Stats panel";
            const mod = c.match(/^([A-Z][A-Za-z0-9]+)_/); if (mod) return `game ${mod[1]}`;
            return c.slice(0, 40);
        }
        return "page";
    };
    try {
        new MutationObserver(recs => perfTime("freeze clues (watching page changes)", () => { const areas = new Map(); let n = 0; for (let i = 0; i < recs.length; i++) { const r = recs[i]; const k = r.addedNodes.length + r.removedNodes.length || 1; n += k; const a = areaOf(r.target); areas.set(a, (areas.get(a) || 0) + k); } clue({ kind: "dom", n, areas }); }))
            .observe(document.documentElement, { childList: true, subtree: true, characterData: true });
        const said = e => { const el = e.target && e.target.closest ? e.target.closest("button, a, [role=button], [role=tab], [class]") : null; return el ? (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 30) || areaOf(el) : ""; };
        document.addEventListener("pointerdown", e => clue({ kind: "input", what: `click on "${said(e)}"` }), true);
        document.addEventListener("keydown", e => clue({ kind: "input", what: `key ${e.key && e.key.length === 1 ? "press" : e.key}` }), true);
        document.addEventListener("visibilitychange", () => { if (!document.hidden) clue({ kind: "front" }); });
        if (typeof PerformanceObserver === "function" && (PerformanceObserver.supportedEntryTypes || []).includes("resource"))
            new PerformanceObserver(l => { for (const e of l.getEntries()) if ((e.transferSize || e.encodedBodySize || 0) > 100000) clue({ kind: "download", what: String(e.name).split(/[?#]/)[0].split("/").pop().slice(0, 40), kb: Math.round((e.encodedBodySize || e.transferSize) / 1024) }); }).observe({ type: "resource", buffered: false });
    } catch (_e) { /* clues are best effort */ }
    // The likeliest causes of a freeze over [from, to], strongest first.
    function perfCauses(ms, from, to, own, steps, loading) {
        const near = CLUES.filter(c => c.t >= from - 300 && c.t <= to), out = [];
        if (near.some(c => c.kind === "front")) out.push("the tab coming back to the front (the browser catching up)");
        if (own >= ms * 0.4 && steps[0]) out.push(`this script: ${steps[0].label}`);
        const msgs = near.filter(c => c.kind === "msg" && c.t >= from - 50).sort((a, b) => b.kb - a.kb);
        if (msgs[0] && (msgs[0].kb >= 100 || /^init_|market|loot_log|guild_/.test(msgs[0].type))) out.push(`the game handling ${msgs[0].type} (${msgs[0].kb.toLocaleString()} KB)`);
        const dom = near.filter(c => c.kind === "dom" && c.t >= from); const changes = dom.reduce((a, c) => a + c.n, 0);
        if (changes >= 200) { const areas = new Map(); for (const c of dom) for (const [k, v] of c.areas) areas.set(k, (areas.get(k) || 0) + v); const top = [...areas.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => k).join(" and "); out.push(`a page redraw: ${changes.toLocaleString()} changes, mostly ${top}`); }
        const dl = near.find(c => c.kind === "download"); if (dl) out.push(`a ${dl.kb.toLocaleString()} KB download finishing (${dl.what})`);
        const inp = near.filter(c => c.kind === "input").pop(); if (inp) out.push(`right after a ${inp.what}`);
        const firstMsg = PERF.marks.find(m => m.name === "first game message");
        if (!out.length && loading && (!firstMsg || to <= firstMsg.t)) out.push("start-up before the game connected: the game's and the userscripts' code loading and starting (the browser's profiler can split this by script)");
        if (!out.length && loading) out.push("the page loading (nothing more specific seen)");
        if (!out.length) out.push(msgs[0] ? `the game handling ${msgs[0].type}` : "nothing the page could see: likely the browser itself (memory clean-up) or another tab or extension");
        return out.slice(0, 3);
    }
    {
        let last = 0;
        // Frame gaps stand in only where the browser does not report long frames itself: a background window gets one
        // frame a second, which a gap cannot tell from a freeze (the browser's own report counts only blocked time).
        const stall = (ms, from, to, by) => {
            const st = PERF.stalls; st.n++; st.ms += ms; if (ms > st.worst) st.worst = ms;
            const w = perfWithin(from, to);
            const loading = from - PERF.start < 30000;
            const x = { at: Date.now() - Math.max(0, performance.now() - to), tp: from, ms: Math.round(ms), own: w.own, steps: w.steps, by: by || null, loading, causes: perfCauses(ms, from, to, w.own, w.steps, loading) };
            st.list.push(x); if (st.list.length > 50) st.list.shift();
            if (loading) { (st.all = st.all || []).push(x); if (st.all.length > 60) st.all.shift(); }
            st.longest.push(x); st.longest.sort((a, b) => b.ms - a.ms); if (st.longest.length > 10) st.longest.length = 10;
        };
        const frame = now => { if (PERF.loaf) return; if (last && !document.hidden) { const gap = now - last; if (gap > 50) stall(gap, last, now); } last = document.hidden ? 0 : now; requestAnimationFrame(frame); };
        try { requestAnimationFrame(frame); } catch (_e) { /* no frames, no stall reading */ }
        document.addEventListener("visibilitychange", () => { last = 0; });
        const nameOf = url => { const u = String(url || ""); const q = u.match(/[?&]name=([^&#]+)/); if (q) { try { return decodeURIComponent(q[1].replace(/\+/g, " ")); } catch (_e) { return q[1]; } } if (!u) return "(page or browser)"; if (/milkywayidle/.test(u)) return "the game"; return u.replace(/^[a-z-]+:\/\/[^/]+\//, "").split(/[?#]/)[0].split("/").pop() || u; };
        try {
            if (typeof PerformanceObserver === "function" && (PerformanceObserver.supportedEntryTypes || []).includes("long-animation-frame")) {
                PERF.loaf = true;
                new PerformanceObserver(list => { for (const e of list.getEntries()) { const blocked = Number(e.blockingDuration) || 0; if (blocked > 0) { const per = new Map(); for (const sc of e.scripts || []) { const k = nameOf(sc.sourceURL); per.set(k, (per.get(k) || 0) + sc.duration); } const top = [...per.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k, v]) => `${k} ${Math.round(v)} ms`).join(", "); stall(blocked + 50, e.startTime, e.startTime + e.duration, top || null); } } /* blockingDuration: the part past 50 ms that blocked input; waiting in a background window is not in it */ for (const e of list.getEntries()) for (const sc of e.scripts || []) { const k = nameOf(sc.sourceURL); const r = PERF.scripts.get(k) || { n: 0, ms: 0, max: 0 }; r.n++; r.ms += sc.duration; if (sc.duration > r.max) r.max = sc.duration; PERF.scripts.set(k, r); } }).observe({ type: "long-animation-frame", buffered: true });
            }
        } catch (_e) { PERF.loaf = false; }
    }
    // Clear (operator, 2026-11-28: so readings from before a change do not mix with the ones after). The page-load
    // timeline stays: it happened once and does not come back without a reload.
    function perfClear() {
        PERF.since = performance.now(); PERF.topMs = 0; PERF.stats.clear(); PERF.scripts.clear(); PERF.spans.length = 0;
        const st = PERF.stalls; st.n = 0; st.ms = 0; st.worst = 0; st.list = []; st.longest = [];
        state.counts.byType.clear();
    }
    function perfReport() {
        const mins = Math.max(1 / 60, (performance.now() - (PERF.since || PERF.start)) / 60000), m = perfMinute();
        const rows = [...PERF.stats.entries()].map(([label, st]) => ({ label, count: st.n, totalMs: Math.round(st.ms), perMinMs: +(st.ms / mins).toFixed(1), last5MinMs: Math.round([...st.min.entries()].filter(([k]) => k > m - 5).reduce((a, [, v]) => a + v, 0)), slowestMs: +st.max.toFixed(1) })).sort((a, b) => b.totalMs - a.totalMs);
        const busy = Math.round(PERF.topMs || 0); // outermost steps only: inner steps (the run summary inside a redraw) are in their own rows too
        const scripts = [...PERF.scripts.entries()].map(([name, r]) => ({ name, longFrames: r.n, totalMs: Math.round(r.ms), slowestMs: Math.round(r.max) })).sort((a, b) => b.totalMs - a.totalMs);
        return { minutes: +mins.toFixed(1), thisScript: { busyMs: busy, busyPerMinMs: +(busy / mins).toFixed(1), shareOfTime: `${(100 * busy / (mins * 60000)).toFixed(2)}%`, rows },
            page: { source: PERF.loaf ? "the browser's long-frame report" : "frame gaps (only true while the game tab is in front)", stallsOver50ms: PERF.stalls.n, stallMs: Math.round(PERF.stalls.ms), worstMs: Math.round(PERF.stalls.worst), recent: PERF.stalls.list.slice(-10).map(x => `${new Date(x.at).toLocaleTimeString()} ${x.ms} ms`), list: PERF.stalls.list.slice(), longest: PERF.stalls.longest.slice() },
            byScript: PERF.loaf ? scripts : "this browser does not report which script a long frame came from (Chrome 123+ does); use the browser's profiler for that" };
    }
    const info = (...a) => { try { console.info(LOG, ...a); } catch (_e) { /* quiet */ } };
    const num = v => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
    const isObj = v => v !== null && typeof v === "object";
    const clone = v => { try { return structuredClone(v); } catch (_e) { return JSON.parse(JSON.stringify(v)); } };
    const pad2 = n => String(n).padStart(2, "0");
    // Compact, unambiguous dates: 1Nov26 11:44:01 (operator's preference: readable from anywhere, no day/month order to guess).
    const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const fmtDate = ms => { const d = new Date(ms); return `${d.getDate()}${MONTHS[d.getMonth()]}${String(d.getFullYear()).slice(2)}`; };
    const fmtClock = ms => { const d = new Date(ms); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
    const fmtTime = ms => { const d = new Date(ms); return `${fmtDate(ms)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`; };
    const fmtDur = ms => { if (!(ms >= 0)) return "?"; const s = Math.round(ms / 1000); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60; return h ? `${h}:${pad2(m)}:${pad2(r)}` : `${m}:${pad2(r)}`; };
    // One number formatter, made once (2026-11-28: toLocaleString builds one on every call, about 20 times slower).
    const NUM_FMT = (() => { try { return new Intl.NumberFormat(); } catch (_e) { return null; } })();
    const fmtInt = v => (NUM_FMT && typeof v === "number" ? NUM_FMT.format(v) : Number(v).toLocaleString());
    const fmtCoins = n => { if (n == null) return "?"; const a = Math.abs(n); const sign = n < 0 ? "-" : ""; if (a >= 1e9) return `${sign}${(a / 1e9).toFixed(2)}b`; if (a >= 1e6) return `${sign}${(a / 1e6).toFixed(2)}m`; if (a >= 1e3) return `${sign}${(a / 1e3).toFixed(1)}k`; return `${sign}${Math.round(a)}`; };
    const parseServerTime = s => { if (!s) return null; const t = Date.parse(typeof s === "string" && s.length > 24 ? s.replace(/(\.\d{3})\d+Z$/, "$1Z") : s); return Number.isFinite(t) ? t : null; };
    const shortItem = hrid => (typeof hrid === "string" ? hrid.replace(/^\/items\//, "") : String(hrid));
    const shortAction = hrid => (typeof hrid === "string" ? hrid.replace(/^\/actions\/[a-z_]+\//, "") : String(hrid));

    function deviceId() {
        try {
            let id = localStorage.getItem(DEVICE_KEY);
            if (!id) { id = Math.random().toString(36).slice(2, 8); localStorage.setItem(DEVICE_KEY, id); }
            return id;
        } catch (_e) { return "nodev"; }
    }
    const DEVICE = deviceId();
    let idCounter = 0;
    const newId = () => `${DEVICE}-${Date.now().toString(36)}-${(idCounter++).toString(36)}`;

    // Server clock: offset = server - local, measured from init_character_data.currentTimestamp.
    const clock = { offset: 0, known: false };
    const serverNow = () => Date.now() + clock.offset;

    // ---------------------------------------------------------------------------------------------------------------
    // IndexedDB record: one database per character, small writes, batched into one transaction per second.
    // ---------------------------------------------------------------------------------------------------------------
    // A newer version on Greasy Fork (operator, 2026-12-24: a member a version behind hit a problem already fixed; a
    // script cannot make Tampermonkey update): the listing's own version line is read half a minute after the page
    // loads and every six hours, and the panel says so with a link that opens the script manager's install prompt.
    const UPDATE_META = "https://update.greasyfork.org/scripts/603399/Metz%20Dungeon%20Stats.meta.js", UPDATE_SCRIPT = "https://update.greasyfork.org/scripts/603399/Metz%20Dungeon%20Stats.user.js";
    const UPDATE = { latest: null, dismissed: null, checkedAt: 0 };
    const versionNewer = (a, b) => { const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0; } return false; };
    function checkUpdate() {
        return fetch(UPDATE_META, { credentials: "omit", cache: "no-store" }).then(r => (r.ok ? r.text() : "")).then(text => {
            const m = /^\/\/\s*@version\s+([0-9][0-9.]*)\s*$/m.exec(text); UPDATE.checkedAt = Date.now();
            const latest = m && versionNewer(m[1], VERSION) ? m[1] : null;
            if (latest !== UPDATE.latest) { UPDATE.latest = latest; try { panel.touch(); } catch (_e) { /* no panel yet */ } }
            return latest;
        }).catch(() => null);
    }
    if (/milkywayidle/.test(location.hostname)) { setTimeout(checkUpdate, 30e3); setInterval(checkUpdate, 6 * 3600e3); }
    const STORES = { events: { keyPath: "id" }, runs: { keyPath: "id" }, inventory: { keyPath: "hash" }, meta: { keyPath: "key" }, frames: { keyPath: "id" }, xp: { keyPath: "id" } };

    function openDb(characterId) {
        return new Promise((resolve, reject) => {
            const req = indexedDB.open(`metz-dungeon-stats-${characterId}`, 1);
            req.onupgradeneeded = () => {
                const db = req.result;
                for (const [name, opts] of Object.entries(STORES)) if (!db.objectStoreNames.contains(name)) {
                    const store = db.createObjectStore(name, opts);
                    if (name === "events") { store.createIndex("at", "at"); store.createIndex("kind", "kind"); }
                    if (name === "frames") store.createIndex("type", "type");
                    if (name === "runs") store.createIndex("startAt", "startAt");
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
            req.onblocked = () => warn("database open blocked (another tab upgrading?)");
        });
    }

    function createRecord(db) {
        const pending = new Map(); // store -> Map(key -> value | DELETE)
        const DELETE = Symbol("delete");
        let timer = null, flushing = null, written = 0, failures = 0, lastError = null;
        const failed = (what, error) => { failures++; lastError = String((error && (error.message || error.name)) || error || what); warn(what, error); };
        const keyOf = (store, v) => v[STORES[store].keyPath];
        function queue(store, value) { let m = pending.get(store); if (!m) pending.set(store, m = new Map()); m.set(keyOf(store, value), value); schedule(); }
        function remove(store, key) { let m = pending.get(store); if (!m) pending.set(store, m = new Map()); m.set(key, DELETE); schedule(); }
        function schedule() { if (!timer) timer = setTimeout(flush, 1000); }
        function flush() {
            timer = null;
            if (!pending.size) return Promise.resolve();
            const batch = new Map(pending); pending.clear();
            flushing = new Promise(resolve => {
                try {
                    const tx = db.transaction([...batch.keys()], "readwrite");
                    for (const [store, m] of batch) { const os = tx.objectStore(store); for (const [k, v] of m) { if (v === DELETE) os.delete(k); else os.put(v); written++; } }
                    tx.oncomplete = () => resolve();
                    let bad = false; const fail = what => { if (!bad) { bad = true; failed(what, tx.error); } resolve(); };
                    tx.onerror = () => fail("write failed");
                    tx.onabort = () => fail("write aborted");
                } catch (error) { failed("write failed", error); resolve(); }
            });
            return flushing;
        }
        function getAll(store, indexName, range, direction, limit) {
            return new Promise(resolve => {
                try {
                    const tx = db.transaction(store, "readonly"); const os = tx.objectStore(store);
                    const src = indexName ? os.index(indexName) : os;
                    if (!direction && !limit) { const r = src.getAll(range || undefined); r.onsuccess = () => resolve(r.result || []); r.onerror = () => resolve([]); return; }
                    const out = []; const c = src.openCursor(range || undefined, direction || "next");
                    c.onsuccess = () => { const cur = c.result; if (!cur || (limit && out.length >= limit)) return resolve(out); out.push(cur.value); cur.continue(); };
                    c.onerror = () => resolve(out);
                } catch (_e) { resolve([]); }
            });
        }
        // A store read a batch at a time in key order, so a long combat-lab recording (hundreds of MB) is never held
        // whole. `fn(rows)` may be async; each batch is its own short read.
        async function eachBatch(store, size, fn) {
            let last = null;
            for (;;) {
                const rows = await new Promise(resolve => { try { const r = db.transaction(store, "readonly").objectStore(store).getAll(last == null ? undefined : IDBKeyRange.lowerBound(last, true), size); r.onsuccess = () => resolve(r.result || []); r.onerror = () => resolve([]); } catch (_e) { resolve([]); } });
                if (!rows.length) return;
                last = keyOf(store, rows[rows.length - 1]);
                await fn(rows);
                if (rows.length < size) return;
            }
        }
        function get(store, key) { return new Promise(resolve => { try { const r = db.transaction(store, "readonly").objectStore(store).get(key); r.onsuccess = () => resolve(r.result); r.onerror = () => resolve(undefined); } catch (_e) { resolve(undefined); } }); }
        // Keep the newest `cap(rule, type)` frames of each rule and type, delete the rest (2026-11-28: the caps were
        // counted per page load only and nothing removed old frames, so every reload could add thousands more).
        // A cursor reads one frame at a time; only ids and times are held.
        function pruneFrames(cap) {
            return new Promise(resolve => {
                try {
                    const groups = new Map(), c = db.transaction("frames", "readonly").objectStore("frames").openCursor();
                    c.onsuccess = () => {
                        const cur = c.result;
                        if (cur) { const v = cur.value || {}, k = `${v.rule}:${v.type}`; let g = groups.get(k); if (!g) groups.set(k, g = { rule: v.rule, type: v.type, list: [] }); g.list.push([v.at || 0, cur.primaryKey]); cur.continue(); return; }
                        const drop = [];
                        for (const g of groups.values()) { const keep = cap(g.rule, g.type); if (g.list.length <= keep) continue; g.list.sort((a, b) => b[0] - a[0]); for (const [, key] of g.list.slice(keep)) drop.push(key); }
                        if (!drop.length) return resolve(0);
                        const tx = db.transaction("frames", "readwrite"), os = tx.objectStore("frames"); for (const key of drop) os.delete(key);
                        tx.oncomplete = () => resolve(drop.length); tx.onerror = tx.onabort = () => resolve(0);
                    };
                    c.onerror = () => resolve(0);
                } catch (_e) { resolve(0); }
            });
        }
        // Keep the newest `keep` events of a kind; hand each older one to `fold` and delete it, 200 at a time, the
        // value `metaOf()` returns written in the same step so a tab closed half way loses nothing. Only keys and
        // times are held: the events are never all in memory (0.2.53: a record of 54,000 damage sessions).
        async function foldOld(kind, keep, timeOf, fold, metaOf) {
            const only = IDBKeyRange.only(kind);
            const total = await new Promise(resolve => { try { const r = db.transaction("events", "readonly").objectStore("events").index("kind").count(only); r.onsuccess = () => resolve(r.result || 0); r.onerror = () => resolve(0); } catch (_e) { resolve(0); } });
            if (total <= keep) return { folded: 0, before: 0 };
            const list = await new Promise(resolve => { const out = []; try { const c = db.transaction("events", "readonly").objectStore("events").index("kind").openCursor(only); c.onsuccess = () => { const cur = c.result; if (!cur) return resolve(out); out.push([timeOf(cur.value), cur.primaryKey]); cur.continue(); }; c.onerror = () => resolve([]); } catch (_e) { resolve([]); } });
            list.sort((a, b) => b[0] - a[0]);
            const drop = list.slice(keep); let folded = 0;
            for (let i = 0; i < drop.length; i += 200) {
                const part = drop.slice(i, i + 200);
                const ok = await new Promise(resolve => {
                    try {
                        const tx = db.transaction(["events", "meta"], "readwrite"), os = tx.objectStore("events"); let left = part.length;
                        for (const [, key] of part) { const g = os.get(key); g.onsuccess = () => { if (g.result) { fold(g.result); os.delete(key); } if (--left === 0) tx.objectStore("meta").put(metaOf(drop[0][0])); }; }
                        tx.oncomplete = () => resolve(true); tx.onerror = tx.onabort = () => resolve(false);
                    } catch (_e) { resolve(false); }
                });
                if (!ok) break; folded += part.length;
            }
            return { folded, before: drop.length ? drop[0][0] : 0 };
        }
        // Delete the frames `pick(frame)` says yes to, one at a time under a cursor. Returns how many.
        function deleteFrames(pick) {
            return new Promise(resolve => {
                try {
                    let n = 0; const tx = db.transaction("frames", "readwrite"), c = tx.objectStore("frames").openCursor();
                    c.onsuccess = () => { const cur = c.result; if (!cur) return; if (pick(cur.value || {})) { cur.delete(); n++; } cur.continue(); };
                    tx.oncomplete = () => resolve(n); tx.onerror = tx.onabort = () => resolve(n);
                } catch (_e) { resolve(0); }
            });
        }
        function count(store) { return new Promise(resolve => { try { const r = db.transaction(store, "readonly").objectStore(store).count(); r.onsuccess = () => resolve(r.result); r.onerror = () => resolve(0); } catch (_e) { resolve(0); } }); }
        function clearAll() { return new Promise(resolve => { try { const names = [...db.objectStoreNames]; const tx = db.transaction(names, "readwrite"); for (const n of names) tx.objectStore(n).clear(); tx.oncomplete = () => resolve(true); tx.onerror = () => resolve(false); } catch (_e) { resolve(false); } }); }
        const api = { queue, remove, flush, getAll, eachBatch, get, count, foldOld, deleteFrames, clearAll, pruneFrames, stats: () => ({ written, pending: [...pending.values()].reduce((s, m) => s + m.size, 0), failures, lastError }) };
        const settle = () => { try { if (state.ready) queue("meta", { key: "ledger", value: ledgerState() }); } catch (_e) { /* fine */ } flush(); };
        W.addEventListener("pagehide", settle);
        document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") settle(); });
        return api;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Static reference: dungeons, key recipes, openables, item facts. From init_client_data (message or cache).
    // ---------------------------------------------------------------------------------------------------------------
    const ref = { ready: false, dungeons: {}, keyActions: {}, keyItems: new Set(), realKeys: new Set(), dungeonLoot: new Set(), chestItems: {}, opens: {}, items: {}, tokenShop: {}, skills: {}, abilities: {}, books: {}, levelTable: [], version: null, source: null };

    function buildRef(data) {
        if (!isObj(data) || !isObj(data.actionDetailMap) || !isObj(data.itemDetailMap)) return false;
        // Test server data marks bosses (isBoss); absent on live, where the set stays empty.
        ref.bosses = new Set(Object.entries(data.combatMonsterDetailMap || {}).filter(([, v]) => v && v.isBoss).map(([h]) => h));
        ref.monsterNames = Object.fromEntries(Object.entries(data.combatMonsterDetailMap || {}).map(([h, v]) => [h, (v && v.name) || h.split("/").pop()]));
        ref.dungeons = {}; ref.keyActions = {}; ref.keyItems = new Set(); ref.realKeys = new Set(); ref.dungeonLoot = new Set(); ref.chestItems = {}; ref.items = {}; ref.buffItems = {};
        for (const [hrid, item] of Object.entries(data.itemDetailMap)) {
            ref.items[hrid] = { name: item.name, category: item.categoryHrid, openable: !!item.isOpenable, openKey: item.openKeyItemHrid || null, tradable: item.isTradable === true, sellPrice: num(item.sellPrice), hp: num(item.consumableDetail && item.consumableDetail.hitpointRestore), hpOverMs: num(item.consumableDetail && item.consumableDetail.recoveryDuration) / 1e6, cdMs: num(item.consumableDetail && item.consumableDetail.cooldownDuration) / 1e6 };
            if (item.categoryHrid === "/item_categories/dungeon_key") ref.keyItems.add(hrid);
            for (const bf of (item.consumableDetail && item.consumableDetail.buffs) || []) if (bf && bf.uniqueHrid) ((ref.buffItems || (ref.buffItems = {}))[bf.uniqueHrid] || (ref.buffItems[bf.uniqueHrid] = [])).push(hrid);
        }
        for (const [hrid, action] of Object.entries(data.actionDetailMap)) {
            const zone = action.combatZoneInfo;
            if (zone && zone.isDungeon && zone.dungeonInfo) {
                const d = zone.dungeonInfo;
                const chests = (d.rewardDropTable || []).map(r => r.itemHrid).filter(Boolean);
                // 0.2.75: each stretch of waves has its own spawn table (keyed by the wave before its first), some waves a fixed line-up.
                const tail = h => String(h || "").split("/").pop();
                const spawn = { keys: Object.keys(d.randomSpawnInfoMap || {}).map(Number).filter(Number.isFinite).sort((a, b) => a - b), own: {}, fixed: {} };
                for (const k of spawn.keys) spawn.own[k] = ((d.randomSpawnInfoMap[k] || {}).spawns || []).map(x => tail(x.combatMonsterHrid));
                for (const [w, list] of Object.entries(d.fixedSpawnsMap || {})) spawn.fixed[w] = (list || []).map(x => tail(x.combatMonsterHrid));
                ref.dungeons[hrid] = { name: action.name, sortIndex: num(action.sortIndex), maxWaves: num(d.maxWaves), keyItem: d.keyItemHrid || null, chests, spawn };
                for (const c of chests) ref.chestItems[c] = { zone: hrid, key: ref.items[c] ? ref.items[c].openKey : null };
            }
            if (action.category === "/action_categories/crafting/dungeon_keys") {
                ref.keyActions[hrid] = { name: action.name, type: action.type || "/action_types/crafting", seconds: num(action.baseTimeCost) / 1e9 || 10, inputs: (action.inputItems || []).map(i => ({ item: i.itemHrid, qty: num(i.count) })), outputs: (action.outputItems || []).map(i => ({ item: i.itemHrid, qty: num(i.count) })) };
            }
        }
        for (const [hrid, item] of Object.entries(data.itemDetailMap)) if (item.isOpenable && item.openKeyItemHrid && !ref.chestItems[hrid]) ref.chestItems[hrid] = { zone: null, key: item.openKeyItemHrid };
        Object.entries(ref.dungeons).sort((a, b) => a[1].sortIndex - b[1].sortIndex).forEach(([, dg], i) => { dg.index = i + 1; });
        ref.dungeonLoot = new Set(); for (const [chest, c] of Object.entries(ref.chestItems)) if (c.zone) for (const d of ((data.openableLootDropMap || {})[chest] || [])) if (d && d.itemHrid) ref.dungeonLoot.add(d.itemHrid);
        // 0.2.83: what each openable holds, for the Next price list of the dungeon being run.
        ref.opens = {}; for (const [hrid, drops] of Object.entries(data.openableLootDropMap || {})) ref.opens[hrid] = [...new Set((drops || []).map(d => d && d.itemHrid).filter(Boolean))];
        ref.realKeys = new Set([...Object.values(ref.dungeons).map(d => d.keyItem), ...Object.values(ref.chestItems).map(c => c.key)].filter(Boolean));
        // Token shop: shop items paid with exactly one kind of token (the site's chestValue.mjs rule, ZONE-12).
        ref.tokenShop = {};
        for (const entry of Object.values(data.shopItemDetailMap || {})) {
            const costs = Array.isArray(entry.costs) ? entry.costs : []; if (costs.length !== 1 || !/_token$/.test(costs[0].itemHrid || "") || !(num(costs[0].count) > 0)) continue;
            (ref.tokenShop[costs[0].itemHrid] = ref.tokenShop[costs[0].itemHrid] || []).push({ item: entry.itemHrid, tokens: num(costs[0].count), count: num(entry.count) || 1, shop: entry.hrid, category: entry.category || null });
        }
        ref.abilities = {}; for (const [hrid, ab] of Object.entries(data.abilityDetailMap || {})) ref.abilities[hrid] = { name: ab.name || hrid.split("/").pop(), sortIndex: num(ab.sortIndex), special: !!ab.isSpecialAbility, meter: meterAbilityInfo(ab) };
        ref.levelTable = Array.isArray(data.levelExperienceTable) ? data.levelExperienceTable.map(num) : [];
        ref.books = {}; for (const [hrid, item] of Object.entries(data.itemDetailMap)) { const bd = item.abilityBookDetail; if (bd && bd.abilityHrid && num(bd.experienceGain) > 0) ref.books[bd.abilityHrid] = { item: hrid, xp: num(bd.experienceGain) }; }
        ref.skills = {}; for (const [hrid, sk] of Object.entries(data.skillDetailMap || {})) if (hrid !== "/skills/total_level") ref.skills[hrid] = { name: sk.name || hrid.split("/").pop(), sortIndex: num(sk.sortIndex), combat: !!sk.isCombat };
        ref.version = data.gameVersion || null;
        ref.ready = Object.keys(ref.dungeons).length > 0;
        return ref.ready;
    }

    // The script's own copy of what it takes from the game data (operator, 2026-11-28: unpacking the game's 2.6 MB copy
    // was 170 ms at every page load). Kept with a fingerprint of the game's packed copy (its length and both ends) and of
    // the code that made it (REF_CODE), so a game update or a change to that code reads the game's copy again, once.
    const REF_OWN_KEY = "mds-gamedata-v1";
    // The code that builds the copy, as a short hash: a build that changes it reads the game's copy again; any other
    // build keeps the copy (operator, 2026-11-28: tying it to the build number unpacked once after every install).
    const REF_CODE = (() => { const src = String(buildRef) + String(meterAbilityInfo); let h = 7; for (let i = 0; i < src.length; i++) h = (h * 31 + src.charCodeAt(i)) | 0; return `${src.length}:${h}`; })();
    const refFingerprint = packed => `${packed.length}|${packed.slice(0, 48)}|${packed.slice(-48)}`;
    const ownGet = () => { try { if (typeof GM_getValue === "function") return GM_getValue(REF_OWN_KEY, null); } catch (_e) { /* fall through */ } try { return W.localStorage.getItem(REF_OWN_KEY); } catch (_e) { return null; } };
    const ownSet = v => { try { if (typeof GM_setValue === "function") { GM_setValue(REF_OWN_KEY, v); return; } } catch (_e) { /* fall through */ } try { W.localStorage.setItem(REF_OWN_KEY, v); } catch (_e) { /* no room: the next load unpacks again */ } };
    function refSaveOwn(fp) {
        try { ownSet(JSON.stringify({ fp, code: REF_CODE, ref: Object.fromEntries(Object.entries(ref).map(([k, v]) => [k, v instanceof Set ? { __set: [...v] } : v])) })); } catch (error) { warn("could not keep a copy of the game data", error); }
    }
    function refFromOwn(fp) {
        try {
            const text = ownGet(); if (!text) return false;
            const o = JSON.parse(text);
            if (!o || o.fp !== fp || o.code !== REF_CODE || !isObj(o.ref)) return false;
            for (const [k, v] of Object.entries(o.ref)) ref[k] = v && Array.isArray(v.__set) ? new Set(v.__set) : v;
            ref.source = "cache"; return !!ref.ready;
        } catch (_e) { return false; }
    }
    function refFromCache() {
        try {
            const packed = W.localStorage.getItem("initClientData");
            if (!packed) return false;
            const fp = refFingerprint(packed);
            if (perfTime("load: game data from this script's own copy", () => refFromOwn(fp))) { ref.copy = "own"; return true; }
            const LZ = (typeof LZString !== "undefined" && LZString) || W.LZString;
            if (!LZ || typeof LZ.decompressFromUTF16 !== "function") { warn("lz-string missing; cannot read the cached game data until the game sends it"); return false; }
            const text = LZ.decompressFromUTF16(packed);
            if (!text) return false;
            if (buildRef(JSON.parse(text))) { ref.source = "cache"; ref.copy = "game"; refSaveOwn(fp); return true; }
        } catch (error) { warn("cached game data unreadable", error); }
        return false;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Languages (0.2.3, operator 2026-11-23: every language the game ships, like the other Metz scripts)
    // ---------------------------------------------------------------------------------------------------------------
    // Two sources, the site's rule (zone-page/i18n.js):
    //   - The game's own NOUNS (items, abilities, monsters, places, skills, its tab names) come from the game itself:
    //     its components carry react-i18next's `i18n`, and `i18n.t("itemNames./items/…")` is exactly what the
    //     player's screen shows. Nothing shipped, nothing to go stale; English from the game data if it is not found.
    //   - OUR words are keyed by their English. I18N[lang] maps an English string to its translation; a key may hold
    //     {placeholders}, which then match the same text with any values in them. A string with no translation stays
    //     English, so a half-done language is always safe. localize() translates what the panel wrote, text nodes
    //     and title/placeholder/aria-label/label attributes, and never inside translate="no" (player names).
    // The tables (i18n/locales.json, the @resource mdsLocales): the English strings listed once, and each language as the
    // list of its translations in the same order (null = shown in English). Read with the first language other than
    // English; an English player never reads them.
    let I18N_LISTS = null, I18N_KEYS = null;
    function i18nLists() {
        if (I18N_LISTS) return I18N_LISTS;
        I18N_LISTS = {};
        try {
            const text = typeof GM_getResourceText === "function" ? GM_getResourceText("mdsLocales") : (typeof W.__mdsLocalesText === "function" ? W.__mdsLocalesText() : null);
            if (!text) { warn("translation tables not available (resource mdsLocales); the panel stays in English"); return I18N_LISTS; }
            const o = JSON.parse(text); I18N_KEYS = Array.isArray(o.keys) ? o.keys : [];
            for (const [l, v] of Object.entries(o)) if (l !== "keys" && Array.isArray(v)) I18N_LISTS[l] = v;
        } catch (error) { warn("translation tables unreadable", error); }
        return I18N_LISTS;
    }
    const I18N = {}; // lang -> parsed dictionary, only for the languages actually used
    const LANGS = ["en", "es", "fr", "ja", "ko", "pt", "ru", "zh", "zh-Hant"];
    let gameI18nNode = null, gameI18nAt = 0;
    function gameI18n() {
        if (gameI18nNode && typeof gameI18nNode.t === "function") return gameI18nNode;
        if (Date.now() - gameI18nAt < 3000) return null; gameI18nAt = Date.now();
        try {
            const rootEl = document.getElementById("root"); if (!rootEl) return null;
            const c = rootEl._reactRootContainer; let first = (c && (c.current || (c._internalRoot && c._internalRoot.current))) || null;
            if (!first) { const k = Object.keys(rootEl).find(x => x.startsWith("__reactContainer$")); if (k) first = rootEl[k]; }
            const pending = first ? [first] : [], seen = new Set();
            while (pending.length && seen.size < 8000) {
                const f = pending.pop(); if (!f || seen.has(f)) continue; seen.add(f);
                const i = f.memoizedProps && f.memoizedProps.i18n;
                if (i && typeof i.t === "function" && typeof i.language === "string") { gameI18nNode = i; return i; }
                if (f.child) pending.push(f.child); if (f.sibling) pending.push(f.sibling);
            }
        } catch (_e) { /* not reachable: English names */ }
        return null;
    }
    function uiLang() {
        let l = "";
        const g = gameI18n(); if (g) l = g.language;
        if (!l) { try { l = String(W.localStorage.getItem("i18nextLng") || "").replace(/^"|"$/g, ""); } catch (_e) { l = ""; } }
        l = l || "en";
        if (/^zh[-_](tw|hk|mo|hant)/i.test(l)) return "zh-Hant";
        if (/^zh/i.test(l)) return "zh";
        const base = l.slice(0, 2).toLowerCase();
        return LANGS.includes(base) ? base : "en";
    }
    // The game's name for a thing in the player's language, else the English one.
    function gameName(section, hrid, english) {
        if (!hrid || uiLang() === "en") return english;
        const g = gameI18n(); if (!g) return english;
        try { const k = `${section}.${hrid}`, v = g.t(k); return v && v !== k && typeof v === "string" ? v : english; } catch (_e) { return english; }
    }
    const i18nCache = new Map(); // lang -> { exact: Map, patterns: [{re, to, anchor}] }
    function i18nTable(lang) {
        let tb = i18nCache.get(lang); if (tb) return tb;
        tb = { exact: new Map(), patterns: [], all: new Map() };
        if (!I18N[lang] && lang !== "en" && i18nLists()[lang]) {
            try {
                const list = i18nLists()[lang], dict = {};
                for (let i = 0; i < I18N_KEYS.length; i++) if (list[i] != null) dict[I18N_KEYS[i]] = list[i];
                I18N[lang] = dict;
            } catch (error) { warn(`translations for ${lang} unreadable`, error); I18N[lang] = {}; }
        }
        for (const [en, to] of Object.entries(I18N[lang] || {})) {
            if (!to) continue;
            tb.all.set(en, to); // t() looks a template up by its English, placeholders and all
            if (!/\{[a-z0-9_]+\}/i.test(en)) { tb.exact.set(en, to); continue; }
            const names = []; const anchor = en.split(/\{[a-z0-9_]+\}/i).sort((a, b) => b.length - a.length)[0];
            const re = new RegExp("^" + en.split(/(\{[a-z0-9_]+\})/i).map(part => { const m = /^\{([a-z0-9_]+)\}$/i.exec(part); if (m) { names.push(m[1]); return "([^·]+?)"; } return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }).join("") + "$");
            tb.patterns.push({ re, to, names, anchor });
        }
        tb.patterns.sort((a, b) => b.anchor.length - a.anchor.length);
        tb.memo = new Map();
        i18nCache.set(lang, tb); return tb;
    }
    // One string: exact, else the first pattern that matches it whole.
    function trText(text, lang) {
        lang = lang || uiLang(); if (lang === "en" || !text) return text;
        const core = text.trim(); if (!core || !/\p{L}/u.test(core)) return text;
        const tb = i18nTable(lang);
        let out = tb.memo.get(core);
        if (out === undefined) {
            out = tb.exact.get(core);
            if (out === undefined) {
                out = null;
                for (const p of tb.patterns) { if (p.anchor && !core.includes(p.anchor)) continue; const m = p.re.exec(core); if (m) { out = p.to.replace(/\{([a-z0-9_]+)\}/gi, (all, n) => { const i = p.names.indexOf(n); return i >= 0 ? trText(m[i + 1], lang) : all; }); break; } }
            }
            if (tb.memo.size > 20000) tb.memo.clear();
            tb.memo.set(core, out);
        }
        if (out == null) { if (W.__mdsI18nMissing) W.__mdsI18nMissing.add(core); return text; }
        return text.replace(core, out);
    }
    // In code: t("Damage taken {n}", { n }) -> the translation with the values in.
    function t(en, vars) {
        const lang = uiLang(); let out = en;
        if (W.__mdsI18nCollect) W.__mdsI18nCollect.add(en);
        if (lang !== "en") { const tb = i18nTable(lang), v = tb.all.get(en); if (v) out = v; else if (W.__mdsI18nMissing) W.__mdsI18nMissing.add(en); }
        return vars ? out.replace(/\{([a-z0-9_]+)\}/gi, (all, n) => (vars[n] != null ? String(vars[n]) : all)) : out;
    }
    const L10N_ATTRS = ["title", "placeholder", "aria-label", "label"];
    // Translate what the panel wrote under `el`. Cheap when nothing changed: every string is memoised.
    // Each text and attribute remembers the English it was translated from, so a change of the game's language (or
    // back to English) is translated from the English again rather than from the last language.
    const l10nText = new WeakMap(), l10nAttr = new WeakMap(); // node -> {en, out}; element -> {attr: {en, out}}
    let l10nUsed = false;
    function localize(el) {
        const lang = uiLang(); if (!el || (lang === "en" && !l10nUsed && !W.__mdsI18nCollect)) return;
        if (lang !== "en") l10nUsed = true;
        const collect = W.__mdsI18nCollect;
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, { acceptNode: n => (n.nodeType === 1 && (n.getAttribute("translate") === "no" || n.tagName === "STYLE" || n.tagName === "SCRIPT") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
        const one = s => { if (collect) { const c = s.trim(); if (c && /\p{L}/u.test(c)) collect.add(c); } return lang === "en" ? s : trText(s, lang); };
        // The English behind what is shown: the remembered one while the text is still what we put there, else the
        // text itself (the panel wrote new English over it).
        const english = (cur, memo) => (memo && cur === memo.out ? memo.en : cur);
        for (let n = el; n; n = walker.nextNode()) {
            if (n.nodeType === 3) { const en = english(n.data, l10nText.get(n)), v = one(en); if (v !== n.data) n.data = v; if (v !== en) l10nText.set(n, { en, out: v }); else l10nText.delete(n); }
            else if (n.nodeType === 1) for (const a of L10N_ATTRS) {
                const v0 = n.getAttribute(a); if (!v0) continue;
                let m = l10nAttr.get(n); const en = english(v0, m && m[a]), v = one(en);
                if (v !== v0) n.setAttribute(a, v);
                if (v !== en) { if (!m) l10nAttr.set(n, m = {}); m[a] = { en, out: v }; } else if (m) delete m[a];
            }
        }
    }

    const itemName = hrid => gameName("itemNames", hrid, (ref.items[hrid] && ref.items[hrid].name) || shortItem(hrid));
    const isConsumable = hrid => { const c = ref.items[hrid] && ref.items[hrid].category; return c === "/item_categories/food" || c === "/item_categories/drink"; };
    // Items that cannot be sold for coins: counted and averaged per chest, never priced (same as the simulator site).
    const COUNT_ONLY = new Set(["/items/cowbell"]);
    const isCounted = hrid => COUNT_ONLY.has(hrid);

    // ---------------------------------------------------------------------------------------------------------------
    // Prices: marketplace.json, lowest ask (instant buy) and highest bid (instant sell), 15 minute cache.
    // ---------------------------------------------------------------------------------------------------------------
    const prices = { at: 0, map: null, fetching: null, error: null };
    function fetchPrices(force) {
        if (!force && prices.map && Date.now() - prices.at < 15 * 60 * 1000) return Promise.resolve(prices.map);
        if (prices.fetching) return prices.fetching;
        const origin = location.hostname.includes("milkywayidlecn") ? "https://www.milkywayidlecn.com" : "https://www.milkywayidle.com";
        prices.fetching = fetch(`${origin}/game_data/marketplace.json`, { credentials: "omit", cache: "no-store" })
            .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
            .then(json => {
                const map = {}; const md = json && json.marketData;
                if (isObj(md)) for (const [hrid, levels] of Object.entries(md)) { const l0 = levels && levels["0"]; if (l0) map[hrid] = { a: num(l0.a) > 0 ? num(l0.a) : null, b: num(l0.b) > 0 ? num(l0.b) : null }; }
                prices.map = map; prices.at = Date.now(); prices.error = null; prices.serverTs = num(json && json.timestamp) * 1000 || null;
                if (state.record) state.record.queue("meta", { key: "prices", at: prices.at, serverTs: prices.serverTs, count: Object.keys(map).length });
                return map;
            })
            .catch(error => { prices.error = String(error); warn("prices fetch failed", error); return prices.map; })
            .finally(() => { prices.fetching = null; });
        return prices.fetching;
    }
    // <liveprice>
    // LIVE PRICES (Star's idea; the rule Toolasha uses): when the player opens an item in the marketplace the game
    // sends that item's order book. Its best ask and bid are kept with the time seen. Nothing is asked of the game for
    // it. The same block is in Metz Combat Sim Helper and Metz Dungeon Stats; test/liveprice.test.mjs cuts it out.
    // The best ask and best bid of each enhancement level in one order-book message: { item, levels: { "0": [ask, bid, at] } },
    // a side with nothing listed as null. Level 0 is always there (an empty book is a fact too).
    function bookTops(books, at) {
        const item = books && books.itemHrid, list = books && books.orderBooks;
        if (typeof item !== "string" || !Array.isArray(list)) return null;
        const best = (orders, pick) => (Array.isArray(orders) ? orders : []).reduce((m, o) => { const p = Number(o && o.price); return p > 0 && (m == null || pick(p, m)) ? p : m; }, null);
        const levels = {};
        list.forEach((b, level) => {
            const ask = best(b && b.asks, (p, m) => p < m), bid = best(b && b.bids, (p, m) => p > m);
            if (level === 0 || ask != null || bid != null) levels[level] = [ask, bid, at];
        });
        return { item, levels };
    }
    // Two sets of seen prices as one: per item and level the later sighting, anything seen before `olderThan` dropped.
    function mergeSeen(a, b, olderThan) {
        const out = {};
        for (const set of [a, b]) for (const item of Object.keys(set && typeof set === "object" ? set : {})) {
            const levels = set[item]; if (!levels || typeof levels !== "object") continue;
            for (const level of Object.keys(levels)) { const e = levels[level];
                if (!Array.isArray(e) || !(Number(e[2]) >= (olderThan || 0))) continue;
                if (!out[item] || !out[item][level] || out[item][level][2] < e[2]) (out[item] = out[item] || {})[level] = e; }
        }
        return out;
    }
    // Where the Next price button stands on a list of items: an item whose price was seen within `freshMs` is done,
    // one the player skipped is passed over. { total, done, next: the first item still to open or null }.
    function priceQueue(items, seen, now, skipped, freshMs) {
        const list = (Array.isArray(items) ? items : []).filter(i => i && typeof i.itemHrid === "string");
        const fresh = i => { const e = seen && seen[i.itemHrid] && seen[i.itemHrid]["0"]; return !!e && now - e[2] < freshMs; };
        const left = list.filter(i => !fresh(i));
        return { total: list.length, done: list.length - left.length, next: left.find(i => !(skipped && skipped.has(i.itemHrid))) || null, skipped: left.filter(i => skipped && skipped.has(i.itemHrid)).length };
    }
    // </liveprice>
    // 0.2.58. A price seen in the marketplace after the feed was made is used in the feed's place, until a newer feed
    // arrives. Kept per site in the browser (the Chinese server's market is its own), for an hour: the feed is remade hourly, so an older sighting is older than the feed.
    const LIVE_KEY = "mds-liveprices-v1", LIVE_KEEP_MS = 3600e3, LIVE_FRESH_MS = 20 * 60e3;
    const live = { seen: {}, rev: 0, asked: new Set(), skipped: new Set() };
    try { live.seen = mergeSeen(JSON.parse(localStorage.getItem(LIVE_KEY) || "null"), null, Date.now() - LIVE_KEEP_MS); } catch (_e) { live.seen = {}; }
    let liveSave = null;
    function onOrderBooks(m) {
        if (ON_TEST_SERVER) return; // the test server's market is not the one the feed describes
        const tops = bookTops(m && m.marketItemOrderBooks, Date.now()); if (!tops) return;
        live.seen = mergeSeen(live.seen, { [tops.item]: tops.levels }, Date.now() - LIVE_KEEP_MS); live.rev++;
        if (live.onChange) { try { live.onChange(); } catch (_e) { /* the box is best-effort */ } }
        if (!liveSave) liveSave = setTimeout(() => { liveSave = null; try { localStorage.setItem(LIVE_KEY, JSON.stringify(live.seen)); } catch (_e) { /* kept until the tab closes */ } }, 500);
    }
    // The seen price of an item, when it is newer than the feed held: [ask, bid, at], else null.
    const liveOf = hrid => { const e = live.seen[hrid] && live.seen[hrid]["0"]; return e && e[2] > (prices.serverTs || 0) ? e : null; };
    const liveCount = () => { let n = 0; for (const h of Object.keys(live.seen)) if (liveOf(h)) n++; return n; };
    // What every price-dependent cache keys on: the feed held and the prices seen since.
    const priceRev = () => `${prices.at}:${live.rev}`;
    const askOf = hrid => { if (prices.map) live.asked.add(hrid); const e = liveOf(hrid); return e ? e[0] : (prices.map && prices.map[hrid] && prices.map[hrid].a) || null; };
    const bidOf = hrid => { if (prices.map) live.asked.add(hrid); const e = liveOf(hrid); return e ? e[1] : (prices.map && prices.map[hrid] && prices.map[hrid].b) || null; };
    // 0.2.83 (operator, 2026-12-27: "The price checker is checking everything in my log, vice the things in my current
    // dungeon's pool"). Everything the dungeon being run is priced by: what its chests hold (and the chests inside
    // them), what its tokens buy, its keys and what they are crafted from, and the food and drinks in use. null when
    // no dungeon is being run.
    function dungeonPool() {
        const zone = currentDungeonZone(), dg = zone && ref.dungeons[zone]; if (!dg) return null;
        const pool = new Set(), open = h => { if (!h || pool.has(h)) return; pool.add(h); for (const d of (ref.opens && ref.opens[h]) || []) open(d); for (const e of ref.tokenShop[h] || []) open(e.item); };
        const keys = new Set([dg.keyItem, ...dg.chests.map(c => ref.chestItems[c] && ref.chestItems[c].key)].filter(Boolean));
        for (const c of dg.chests) open(c);
        for (const k of keys) { pool.add(k); for (const a of Object.values(ref.keyActions)) if (a.outputs.some(o => o.item === k)) for (const i of a.inputs) pool.add(i.item); }
        for (const h of state.battleItems) pool.add(h);
        return pool;
    }
    // The Next price button's list, the most coins first (what is in the bag times the feed's price): in a dungeon, that
    // dungeon's pool; anywhere else, every item a price was looked up for since the page loaded.
    function liveQueue() {
        const feed = h => (prices.map && prices.map[h] && (prices.map[h].b || prices.map[h].a)) || 0;
        const pool = dungeonPool();
        const items = [...(pool || live.asked)].filter(h => prices.map && prices.map[h] && ref.items[h] && ref.items[h].tradable)
            .map(h => ({ itemHrid: h, worth: Math.max(1, held(h)) * feed(h) })).sort((a, b) => b.worth - a.worth || (a.itemHrid < b.itemHrid ? -1 : 1)).slice(0, 40);
        return priceQueue(items, live.seen, Date.now(), live.skipped, LIVE_FRESH_MS);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // State
    // ---------------------------------------------------------------------------------------------------------------
    const state = {
        characterId: null, characterName: null, record: null, ready: false, startedAt: Date.now(),
        meta: {}, // loaded meta rows by key
        inventory: new Map(), // hash -> row (inventory location and others)
        lifetimeXp: {}, // skillHrid -> experience (lifetime)
        lifetimeAbilityXp: {}, // abilityHrid -> experience (lifetime), from characterAbilities / endCharacterAbilities
        levels: {}, // skill or ability hrid -> level the game last reported
        listings: new Map(), // listing id -> {filledQuantity, taxTaken, unclaimedCoinCount, unclaimedItemCount, isSell, itemHrid, price, status}
        pendingOrders: [], // outgoing post_market_order frames waiting for their inventory rows
        battleItems: new Set(), // consumables slotted in the current battle (self)
        run: null, // live run in progress
        chatRun: null, // run opened by the party chat ledger
        lastBattle: null, // {battleId, wave}
        lastChatAt: 0,
        chatSeen: new Set(), // "id:<chat id>" and "tm:<t>|<m>" of recorded party system messages (replay dedupe)
        timeline: [], timelineRev: 0, // every non-consume event, oldest first: what derive() reads
        consumeByZone: new Map(), // short zone name (a run id's first part) -> itemHrid -> {qty, cost, unknownQty}, as consumeTotals
        consumeTotals: new Map(), // itemHrid -> {qty, cost, unknownQty} over every consume event (they stay out of the timeline)
        artisan: {}, // actionType -> {rate, tea, at}: the game's artisan buff (tea × pouch), from consumableActionTypeBuffsMap
        lootLog: new Map(), // characterActionId -> session from the game's Loot & XP Log (loot_log_updated) and Toolasha's copy
        lootLogRev: 0, lootLogAt: 0, lootLogReadThisSession: false,
        marketHistory: new Map(), // listing id -> {id, at, item, level, price, qty, ordered, isSell, src}: this PC's Toolasha store + imported files
        ledger: new Map(), // itemHrid -> {qty, cost} running purchase ledger (average cost)
        keyLots: new Map(), // keyItem -> [{qty, unitCost, basis, craftId}]
        counts: { frames: 0, byType: new Map(), events: 0 },
        frameCounts: new Map(), // type -> retained count
        reviews: 0,
        events: [], // recent events for the panel (newest first, capped)
        sockets: 0, viaData: 0,
        triggers: { ability: null, consumable: null }, // our own combat triggers, for the change log (0.2.12)
        meter: null, // the damage meter's live session (0.2.0)
        damage: [], // saved damage sessions: the record's "damage" events
        streak: null, // the battle tab's running total: every session since the party went into combat, this page only
    };

    // <lab>
    // Talisman lab (operator, 2026-11-25). TEST SERVER ONLY. A plain log of every hit, read off the same battle
    // messages the damage meter reads but kept apart from it, so that what an unreleased modifier does can be seen
    // in the numbers: label a stretch ("smite on, boss"), fight, read the table, export.
    //   new_battle: every unit whole (HP, counters, the ability in hand, combatDetails with its combatStats).
    //   battle_updated (pMap/mMap by index): only what changed: cHP, atkCounter (attacks attempted), dmgCounter
    //     (damage numbers shown on the unit), critCounter (critical ones), abilityHrid / isAutoAtk (what it prepares
    //     NEXT, so the action just taken is the one named before this message).
    // A row is one target in one message:
    //   "hit"    exactly one player acted and a monster lost HP or was shown a damage number
    //   "taken"  exactly one monster acted, no player did, and a player lost HP
    //   "other"  anything else that moved HP (two actors in one message, damage with nobody acting): kept, never
    //            counted in a summary, so nothing is hidden and nothing is guessed
    // Nothing here is an estimate. What the lab cannot see: a killing hit's damage past the HP that was left (the
    // message carries the HP, floored at 0), and a unit's armor between waves unless its card is clicked.
    function createLab(opts) {
        const LIMIT = (opts && opts.limit) || 300000, FORTIFY_MS = 5000, LAB_FLAGS = ["isBlinded", "isStunned", "isSilenced"];
        let battle = null, label = "", labels = [], rows = [], cards = [], armor = [], login = null, dropped = 0, lastKill = {}, hitsOn = {}, chain = {}, lastCast = null;
        // Armor track (operator, 2026-11-25: "verify fortify stacks by tracking my armor and resistance stat"). The
        // game states a player's total armor and resistances, and every buff on them with its start and duration,
        // in each new_battle and on a clicked card; battle_updated carries no stats. So each wave start and each
        // click is one reading, kept with how many hits had landed on that player just before it. With one monster
        // at a time a wave starts every few seconds, which makes this a track rather than a guess from damage.
        const STAT_KEYS = ["totalArmor", "totalWaterResistance", "totalNatureResistance", "totalFireResistance"];
        function reading(source, at, name, details, buffMap) {
            if (!details || details.totalArmor == null) return;
            const list = (hitsOn[name] || []).filter(t => at - t < FORTIFY_MS), c = chain[name];
            const buffs = Object.values(buffMap || {}).filter(b => b && b.uniqueHrid).map(b => ({ u: b.uniqueHrid, type: b.typeHrid, ratio: num(b.ratioBoost), flat: num(b.flatBoost), start: b.startTime, ms: num(b.duration) / 1e6 }));
            if (armor.length < LIMIT) armor.push({ at, label, source, name, armor: num(details.totalArmor), water: num(details.totalWaterResistance), nature: num(details.totalNatureResistance), fire: num(details.totalFireResistance), hitsBefore: list.length, chain: c && at - c.at < FORTIFY_MS ? c.n : 0, sinceHit: c ? at - c.at : null, buffs });
        }
        const num = v => Number(v) || 0;
        const nameOf = (u, isPlayer, i) => (isPlayer ? (u.character && u.character.name) || u.name : u.name || String(u.hrid || "").split("/").pop()) || `#${i}`;
        function unit(u, i, isPlayer) {
            return { i, isPlayer, name: nameOf(u, isPlayer, i), hrid: isPlayer ? null : u.hrid || null, hp: num(u.currentHitpoints), mhp: num(u.maxHitpoints), atk: num(u.attackAttemptCounter), dmg: num(u.damageSplatCounter), crit: num(u.criticalDamageSplatCounter), prep: u.isPreparingAutoAttack ? "auto" : (u.preparingAbilityHrid || "auto"), flags: Object.fromEntries(LAB_FLAGS.map(f => [f, !!u[f]])) };
        }
        const push = r => { if (rows.length >= LIMIT) { dropped++; return; } r.label = label; rows.push(r); };
        function card(source, at, name, details) {
            const text = JSON.stringify(details); const prev = [...cards].reverse().find(c => c.name === name && c.source === source);
            if (prev && prev.text === text && prev.label === label) return;
            cards.push({ at, label, source, name, text, details });
        }
        function mark(next, at) {
            const open = labels[labels.length - 1]; if (open && open.to == null) open.to = at;
            label = String(next || "").trim(); if (label) labels.push({ label, from: at, to: null });
            // What happened just before a label began still happened: a kill then leaves its Overkill on the label's
            // first hit, and hits then count toward a run (first capture, 2026-11-25: a 549 crit read as "not after a kill").
        }
        function newBattle(m, at) {
            const players = (m.players || []).map((u, i) => unit(u, i, true)), monsters = (m.monsters || []).map((u, i) => unit(u, i, false));
            battle = { id: m.battleId, wave: num(m.wave), p: players, m: monsters };
            (m.players || []).forEach((u, i) => { if (u && u.combatDetails) { card("new_battle", at, players[i].name, u.combatDetails); reading("new_battle", at, players[i].name, u.combatDetails, u.combatBuffMap); } });
            (m.monsters || []).forEach((u, i) => { if (u && u.combatDetails) card("new_battle", at, monsters[i].name, u.combatDetails); });
        }
        function update(m, at) {
            if (!battle) return;
            const ch = [];
            for (const [side, map] of [["p", m.pMap], ["m", m.mMap]]) for (const [k, u] of Object.entries(map || {})) {
                const s = battle[side][Number(k)]; if (!s || !u) continue;
                const hp = u.cHP != null ? num(u.cHP) : s.hp, atk = u.atkCounter != null ? num(u.atkCounter) : s.atk, dmg = u.dmgCounter != null ? num(u.dmgCounter) : s.dmg, crit = u.critCounter != null ? num(u.critCounter) : s.crit;
                // A monster's counter also moves when a blind, stun or silence lands on it (the meter's finding): not an action.
                const newly = LAB_FLAGS.some(f => u[f] === true && !s.flags[f]);
                // critCounter is not a count: it is the number of the latest damage number that was a crit (lab frames,
                // 2026-11-28: 384 of 389 moves landed exactly on the new dmgCounter, the 5 others were reconnect jumps).
                // So a crit is the marker moving onto one of this message's new numbers; with 2+ numbers in one message
                // only the latest one's crit is known, so such a row counts at most 1.
                const crits = crit !== s.crit && crit > s.dmg && crit <= dmg ? 1 : 0;
                ch.push({ s, side, hpBefore: s.hp, dhp: hp - s.hp, datk: atk - s.atk, splats: dmg - s.dmg, crits, used: s.prep, newly });
                s.hp = hp; s.atk = atk; s.dmg = dmg; s.crit = crit;
                for (const f of LAB_FLAGS) if (f in u) s.flags[f] = !!u[f];
                if ("isAutoAtk" in u || "abilityHrid" in u) s.prep = u.isAutoAtk ? "auto" : (u.abilityHrid || "auto");
            }
            const pa = ch.filter(e => e.side === "p" && e.datk > 0), ma = ch.filter(e => e.side === "m" && e.datk > 0 && !e.newly);
            const base = { at, wave: battle.wave };
            const oneHitter = pa.length === 1 && !ma.length, oneMonster = !pa.length && ma.length === 1;
            if (oneHitter) {
                const a = pa[0], who = a.s.name; let first = true;
                for (const e of ch) {
                    if (e.side !== "m" || (e.dhp >= 0 && e.splats <= 0)) continue;
                    const dmg = e.dhp < 0 ? -e.dhp : 0, kill = e.hpBefore > 0 && e.s.hp <= 0;
                    // afterKill: this player's previous hit killed its target, and this is the first target of this action
                    // (where Overkill's stored damage would land).
                    push({ ...base, kind: "hit", by: who, key: a.used, on: e.s.name, hrid: e.s.hrid, dmg, miss: dmg === 0, splats: e.splats, crits: e.crits, hpBefore: e.hpBefore, mhp: e.s.mhp, kill, afterKill: first && !!lastKill[who] });
                    if (first && dmg > 0) lastKill[who] = false;
                    if (kill) lastKill[who] = true;
                    first = false;
                }
                lastCast = { at, by: who, key: a.used };
            } else if (oneMonster) {
                const a = ma[0];
                for (const e of ch) {
                    if (e.side !== "p" || e.dhp >= 0) continue;
                    // Two readings of "stacking up to 4 times" for 5 s, both kept:
                    //   hitsBefore: landed hits on this player in the 5 s before this one (each stack on its own timer)
                    //   chain: hits before this one in an unbroken run, each within 5 s of the one before it (every hit
                    //          restarts the timer for all stacks). A lone monster swinging every 3 s tells the two apart.
                    const list = (hitsOn[e.s.name] || (hitsOn[e.s.name] = [])).filter(t => at - t < FORTIFY_MS);
                    const c = chain[e.s.name], run = c && at - c.at < FORTIFY_MS ? c.n : 0;
                    push({ ...base, kind: "taken", by: a.s.name, hrid: a.s.hrid, key: a.used, on: e.s.name, dmg: -e.dhp, splats: e.splats, crits: e.crits, hpBefore: e.hpBefore, mhp: e.s.mhp, kill: e.s.hp <= 0, hitsBefore: list.length, chain: run });
                    list.push(at); hitsOn[e.s.name] = list; chain[e.s.name] = { at, n: run + 1 };
                }
            }
            if (!oneHitter && !oneMonster) {
                for (const e of ch) {
                    if (e.dhp >= 0) continue;
                    // sinceCast: ms since the last single-player action, and whose: damage arriving on its own right after
                    // a cast is what a delayed repeat (Echo) would look like.
                    push({ ...base, kind: "other", on: e.s.name, side: e.side, dmg: -e.dhp, splats: e.splats, crits: e.crits, hpBefore: e.hpBefore, actors: pa.length + ma.length, sinceCast: lastCast ? at - lastCast.at : null, castBy: lastCast ? lastCast.by : null, castKey: lastCast ? lastCast.key : null });
                }
            }
        }
        // The first object anywhere inside a message that has a combatDetails: a clicked unit's card, whatever wraps it.
        function findDetails(v, depth) {
            if (!v || typeof v !== "object" || depth > 5) return null;
            if (v.combatDetails && typeof v.combatDetails === "object") return v;
            for (const x of Object.values(v)) { const r = findDetails(x, depth + 1); if (r) return r; }
            return null;
        }
        function unitCard(m, at) {
            const u = findDetails(m, 0);
            card("clicked", at, u ? nameOf(u, !!(u.character || u.isPlayer), 0) : "?", u ? u.combatDetails : m);
            if (u && (u.character || u.isPlayer)) reading("clicked", at, nameOf(u, true, 0), u.combatDetails, u.combatBuffMap);
            return u ? u.combatDetails : null;
        }
        function setLogin(body) { login = body; }
        const stat = list => { if (!list.length) return null; let lo = Infinity, hi = -Infinity, sum = 0; for (const v of list) { if (v < lo) lo = v; if (v > hi) hi = v; sum += v; } return { n: list.length, min: lo, max: hi, mean: sum / list.length }; };
        function summary() {
            const out = [];
            const groups = new Map();
            for (const r of rows) {
                if (r.kind === "other") continue;
                const k = [r.label, r.kind, r.by, r.key, r.on].join("\u0001");
                (groups.get(k) || groups.set(k, []).get(k)).push(r);
            }
            for (const list of groups.values()) {
                const r0 = list[0], landed = list.filter(r => !r.miss && r.dmg > 0);
                // A killing hit shows only the HP that was left, so it says nothing about the hit's size.
                const full = landed.filter(r => !r.kill), plain = full.filter(r => !(r.crits > 0)), crit = full.filter(r => r.crits > 0);
                // Crit rate (operator, 2026-11-28): crit numbers out of all damage numbers on the hits that landed, kills
                // included (a killing hit still says whether it crit). Hit rate: landed out of attempted on this target.
                const hitList = list.filter(r => !r.miss), splats = hitList.reduce((a, r) => a + Math.max(1, r.splats || 0), 0), crits = hitList.reduce((a, r) => a + Math.max(0, r.crits || 0), 0);
                const row = { label: r0.label, kind: r0.kind, by: r0.by, key: r0.key, on: r0.on, hrid: r0.hrid || null, n: list.length, misses: list.filter(r => r.miss).length, kills: list.filter(r => r.kill).length,
                    landed: hitList.length, splats, crits, hitRate: list.length ? hitList.length / list.length : null, critRate: splats ? crits / splats : null,
                    plain: stat(plain.map(r => r.dmg)), crit: stat(crit.map(r => r.dmg)), multiSplat: list.filter(r => r.splats > 1).length };
                if (r0.kind === "hit") { row.afterKill = stat(full.filter(r => r.afterKill).map(r => r.dmg)); row.notAfterKill = stat(full.filter(r => !r.afterKill).map(r => r.dmg)); }
                else {
                    row.byHitsBefore = [0, 1, 2, 3, 4].map(n => stat(full.filter(r => (n < 4 ? r.hitsBefore === n : r.hitsBefore >= 4)).map(r => r.dmg)));
                    row.byChain = [0, 1, 2, 3, 4].map(n => stat(full.filter(r => (n < 4 ? r.chain === n : r.chain >= 4)).map(r => r.dmg)));
                }
                out.push(row);
            }
            const other = rows.filter(r => r.kind === "other");
            // Armor and resistances per player under each label, by the run of hits just before the reading.
            const track = [], seen = new Map();
            for (const a of armor) { const k = a.label + "\u0001" + a.name; (seen.get(k) || seen.set(k, []).get(k)).push(a); }
            for (const list of seen.values()) {
                const by = key => [0, 1, 2, 3, 4].map(n => stat(list.filter(a => (n < 4 ? a.chain === n : a.chain >= 4)).map(a => a[key])));
                const last = list[list.length - 1];
                track.push({ label: last.label, name: last.name, n: list.length, last: { armor: last.armor, water: last.water, nature: last.nature, fire: last.fire, chain: last.chain }, armor: stat(list.map(a => a.armor)), armorByChain: by("armor"), waterByChain: by("water"), natureByChain: by("nature"), fireByChain: by("fire"),
                    fortifyBuffs: [...new Set(list.flatMap(a => a.buffs.filter(b => /fortif/i.test(b.u)).map(b => `${b.u} ${b.type} ratio ${b.ratio} flat ${b.flat} ${Math.round(b.ms)} ms`)))].slice(0, 12) });
            }
            // Each player's stated crit rate and combat style, from their latest wave-start card (the game's own numbers).
            const stated = {};
            for (const c of cards) if (c.source === "new_battle" && c.details && c.details.combatStats) {
                const cs = c.details.combatStats;
                stated[c.name] = { critRate: Number(cs.criticalRate) || 0, style: String((cs.combatStyleHrids || [])[0] || "").split("/").pop() };
            }
            return { track, groups: out, stated, other: other.length, otherSoonAfterCast: other.filter(r => r.side === "m" && r.sinceCast != null && r.sinceCast <= 400).length, rows: rows.length, dropped };
        }
        function clear() { rows = []; cards = []; armor = []; labels = label ? [{ label, from: labels.length ? labels[labels.length - 1].from : 0, to: null }] : []; dropped = 0; lastKill = {}; hitsOn = {}; chain = {}; lastCast = null; }
        const dump = () => ({ labels, rows, armor, cards: cards.map(c => ({ at: c.at, label: c.label, source: c.source, name: c.name, details: c.details })), login, dropped });
        return { newBattle, update, unitCard, mark, setLogin, summary, clear, dump, label: () => label, count: () => rows.length };
    }
    // </lab>

    // <meter>
    // Damage meter (0.2.0). Built from the game's own battle messages and checked against them, never against another
    // meter. Read in a capture of three Pirate Cove clears (2026-11-23, 169 waves):
    //   new_battle: every unit with its current HP and MP, attack counter (attackAttemptCounter), the ability it is
    //     preparing (preparingAbilityHrid, isPreparingAutoAttack) and its status flags.
    //   battle_updated (pMap/mMap by unit index): only the units that changed: cHP, cMP, atkCounter, dmgCounter,
    //     abilityHrid / isAutoAtk, isBlinded / isStunned / isSilenced.
    // Every HP point is visible: in all 169 waves, spawn HP less the losses plus the self-heals is exactly what is left.
    // Who did it:
    //   - The unit whose atkCounter rose is the one acting; HP its enemies lost in that message is its damage.
    //   - The ability it used is the one its card named BEFORE this message: a unit's abilityHrid is what it prepares
    //     next. By mana spent, the previous name gives each ability one fixed cost; the current name scatters.
    //   - A monster whose counter rises in the same message as a debuff landing on it (Nature's Veil's blind: 67 of 67)
    //     did not act; the counter moved with the debuff.
    //   - A monster losing HP while it acts, with a player listed whose HP did not move: that player's parry (a
    //     counter-attack) or thorns. With two listed, the one with parry or thorns in their stats.
    //   - HP lost with nobody acting, a player listed: that player's damage over time, put on the last DoT ability
    //     that player hit this monster with (Maim's bleed). A player losing HP with nobody acting: a monster's DoT.
    // Healing: a heal ability's gains go to its caster; Life Drain (hpDrainRatio) heals the caster; every other gain is
    // regeneration, food or a passive, and counts as healing received, not done.
    // Mana (0.2.8, operator 2026-11-23), read in the same capture, every MP change of 14 minutes classified:
    //   - MP lost in the message where the player's own counter rose is that ability's cost (1,275 of 1,275 losses;
    //     one fixed cost per ability, two when its level changed).
    //   - MP gained by two or more players in one message is the regeneration tick (every 10 s, also when someone
    //     acts in that message); gained by one player alone with nobody acting is food or drink; anything else "other".
    //   - A difference between waves' new_battle values (a refill at a run's start) is not counted.
    // Deaths, time out of mana, buff uptime and wave times (0.2.12, operator 2026-11-23):
    //   - A death is the hit that took a player to 0 HP: the monster, its ability, the amount, the HP before it and
    //     the hits of the 10 s before. Time down runs to the first message with the player above 0 HP again.
    //   - Out of mana: the time a living player's MP is below the cost of the cheapest ability they carry (the game's
    //     manaCost, replaced by the cost seen when that ability is cast). Below it the game auto attacks instead.
    //   - Buffs: new_battle lists every buff on every player with its start and duration (combatBuffMap), so at each
    //     wave start the windows are exact. A cast between waves adds its own window (the ability's buffs and their
    //     durations in the game data): on the caster, or on every living player for a party buff. The windows of
    //     one buff are joined, never counted twice. A debuff on monsters is kept from the cast that hit them and
    //     counts only while a monster carrying it is alive.
    //   - A wave's time is from its start to the next wave's start (the run's last wave: to its last message).
    // Damage a buff added (0.2.12, operator 2026-11-23: "what is Elemental Affinity actually adding to my damage").
    // An ESTIMATE, the one figure here that is calculated and not seen. The game's damage formula (the simulator's
    // kernel, attack.rs): a hit is  amplify of its damage type x damage buffs x the crit expectation x the target's
    // damage taken x the target's armour or resistance ratio.  For each hit, each ability with a buff on the hitter or
    // a debuff on the monster is credited its share of  damage x (1 - the product with none of them / the product with
    // all): its Shapley value, so the credits on a hit add up to the true combined gain. Gross, the cast's own time
    // and mana not taken off.
    //   - What is on a player: combatBuffMap at each wave start gives every buff with its final amount; the gear part
    //     of a stat is the stat less the buffs running then (in the capture that came out the same in all 67 waves:
    //     water amplify 1.0991, crit rate 0.1168). A cast between waves adds its buffs at the amount last seen for
    //     that player, else the ability's own figures at its level.
    //   - What is on a monster is never sent, so it is kept from the cast: a debuff lands on the monsters the cast
    //     took HP from, for its duration, and counts for every player's hits on that monster until then.
    //   - Crits and hits are the real ones (the monster's crit counter rises with a crit on it); a drink's buffs are
    //     credited to the drink on its drinker's own list.
    //   - Speed buffs are credited by the time they saved on each action (speedShares); what a defensive buff or a
    //     debuff on a monster kept off a player is the damage prevented (guardShares); a slow on a monster by the
    //     attacks it had no time for.
    function createMeter(cfg) {
        cfg = cfg || {};
        const abilityOf = h => (cfg.ability && h && cfg.ability(h)) || null;
        const FLAGS = ["isBlinded", "isStunned", "isSilenced"];
        let cur = null, battle = null, seq = 0;
        // The regeneration clock (operator, 2026-11-23: one tick shown as "Other"). Regeneration ticks every 10 s for
        // everyone at once; in the capture two or more players gain MP with nobody acting only on that clock (gaps
        // of exactly 10 or 20 s). A heal or mana gain on one player alone is that tick too when it lands on the
        // clock (within 0.4 s) AND is the amount that player's tick is known to give, or less with the player ending
        // full. On the clock alone is not enough: about 8% of food and Bloom heals land there by chance.
        let regenAt = null; const regenHp = {}, regenMp = {};
        const onRegenClock = at => { if (regenAt == null) return false; const x = (((at - regenAt) % 10000) + 10000) % 10000; return Math.min(x, 10000 - x) <= 400; };
        const regenTick = (known, gain, full) => known > 0 && (gain === known || (gain < known && full));
        // Life steal and mana leech (operator, 2026-11-23) come only from gear (game data: Vampire Fang Dirk and
        // Vampiric Bow, lifeSteal; Soul Hunter Crossbow, manaLeech), so they can be verified: the player has the stat,
        // acts in this message, monsters lose HP in it, and the gain is no more than that damage times the stat.
        // Anything that cannot be verified stays in "other", never folded into food or Bloom.
        const stolen = (stat, dmg, gain) => stat > 0 && dmg > 0 && gain <= Math.ceil(dmg * stat) + 1;
        // Vampirism (game data: a self buff of type life_steal, 0.08 + 0.0008 a level, for 20 s) is life steal too:
        // battle_updated carries no buffs, so the buff is kept from the cast, by player name across waves.
        const vamp = {};
        const lifeStealOf = (u, at) => u.lifeSteal + (vamp[u.name] && at <= vamp[u.name].until ? vamp[u.name].amt : 0);
        // By player name, across the waves of a session: who is down and since when, the last hits each took, each
        // carried ability's mana cost, and since when each has been out of mana.
        let down = {}, recent = {}, costs = {}, oomSince = {}, okState = {};
        // Buff amounts last seen on each player (name -> unique -> { flat, ratio }), for a cast between waves.
        const seenAmt = {};
        const camelType = h => String(h || "").split("/").pop().replace(/_(\w)/g, (_x, c) => c.toUpperCase());
        const AMP = { physical: "physicalAmplify", water: "waterAmplify", nature: "natureAmplify", fire: "fireAmplify" };
        const RES = { physical: ["armor", "totalArmor", "armorPenetration"], water: ["waterResistance", "totalWaterResistance", "waterPenetration"], nature: ["natureResistance", "totalNatureResistance", "naturePenetration"], fire: ["fireResistance", "totalFireResistance", "firePenetration"] };
        const resistRatio = (r, pen) => { if (pen > 0 && r > 0) r = r / (1 + pen); return r < 0 ? (100 - r) / 100 : 100 / (100 + r); };
        // Smite "scales with the enemy's max HP, reaching its full value at 10,000 max HP": the share of the line a hit on
        // this target gets (linear from zero, the developer 2026-12-04).
        const smiteShare = t => Math.min(1, Math.max(0, (Number(t && t.mhp) || 0) / 10000));
        const hitChance = (acc, eva) => { const a = Math.pow(Math.max(0, acc), 1.4), e = Math.pow(Math.max(0, eva), 1.4); return a + e > 0 ? a / (a + e) : 1; };
        // What a hit's damage carries, as the kernel builds it (attack.rs, unit.rs): amplify of its damage type, the
        // damage buffs (one pool, 1 + their sum), 10 + the style's level, the chance to hit (accuracy against
        // evasion), the target's damage taken and its armour or resistance ratio (base + flat + base x ratio), and for
        // a hit that crit, 1 + crit damage. `mask` says which credited abilities and drinks count as present.
        //   Real crits and real hits (operator, 2026-11-23: no estimates). A crit is a crit because the roll was under
        // the crit chance: with less crit chance p' it stays a crit with probability p'/p exactly, else it is an
        // ordinary roll (half the maximum on average). A hit that did not crit owes crit buffs nothing. The same for
        // accuracy: a hit that landed stays landed with probability h'/h.
        // The same Shapley split, worked out without repeating itself (2026-11-28, operator's test set: this was 85% of
        // the meter's work on each battle message). The product reads 17 sums (a buff type and field on the hitter or
        // the target); each contributor's share of each sum is taken once, the subsets are visited in Gray-code order
        // so each differs from the last by one contributor and the sums move by that one's share, and the Shapley sum
        // is one pass over the subsets with the weights worked out once.
        //   The Task Badge (0.2.36) is not one of the contributors walked: on a task monster it multiplies the hit by
        // f = 1 + Task Damage whatever else is on, so the value of any subset with it is f x the value without. Its
        // Shapley share and the others' with it in the game come from the same table: with n others, a subset of size
        // k weighs w(k) = k! (n - k)! / (n + 1)!; the badge gets the sum of w(k) (f - 1) M[S], each other one the sum of
        // (w(k) + f w(k + 1)) (M[S + it] - M[S]), out of f x M[all]. `task`: 0 without it, 1 with it, 2 both (the
        // shares without it, and the ones with it as `.alt`), for a monster not yet known to be a task or not.
        const finisherOn = tgt => { const m = Number(tgt.mhp) || 0, before = (Number(tgt.hp) || 0) - (Number(tgt.dhpNow) || 0); return m > 0 && before < 0.5 * m; };
        function hitShares(src, tgt, key, at, isCrit, task, echo) {
            if (!src.fx || !tgt.debuffs) return [];
            const hk = /^dot:/.test(key) ? key.slice(4) : key; if (hk !== "auto" && !/^\/abilities\//.test(hk)) return [];
            const info = hk === "auto" ? null : abilityOf(hk);
            const d = String((info && info.dtype) || src.cs.damageType || "").split("/").pop(), st = String((info && info.style) || (src.cs.combatStyleHrids || [])[0] || "").split("/").pop();
            const rk0 = RES[d] || RES.physical, lvKey0 = st === "magic" ? "magicLevel" : st === "ranged" ? "rangedLevel" : "meleeLevel";
            const readM = new Set([AMP[d], "damage", lvKey0, "attackLevel", "accuracy", "criticalRate", "criticalDamage"]), readT = new Set(["evasion", rk0[0], "damageTaken"]);
            const mine = [...src.fx.list.values()].filter(x => x.until > at && readM.has(x.type)), theirs = [...tgt.debuffs.values()].filter(x => x.until > at && readT.has(x.type));
            // 0.2.74: Smite follows the target's max HP (its full value from 10,000 up, in proportion below), boss or not.
            const tal = (k, on) => { const v = (Number(on) || 0) * (Number(src.cs[k]) || 0); if (v > 0) mine.push({ type: k, flat: v, ratio: 0, until: Infinity, src: k, by: src.name }); };
            tal("smite", smiteShare(tgt)); tal("shatter", isCrit); tal("consistency", hk === "auto");
            // Finisher (the Taurus Slasher, test server 2026-12-13): +30% on a direct hit at an enemy below half its HP
            // as the hit is rolled (the kernel's rule, attack.rs). Its own factor on the hit, credited to the hitter.
            tal("finisher", !/^dot:/.test(key) && finisherOn(tgt));
            // 0.2.79: Echo's repeat (half strength, in the cast's own message) is one more factor on the message's damage,
            // x 1.5, shared like the others (operator, 2026-12-27). Before, Echo took the repeat's whole damage, a third of
            // the message, while Smite beside it was shared down with the drinks and buffs, so Echo read above Smite when
            // alone it is worth less (6.8% against 8.9% of his damage at G6; the simulator's 78 against 100).
            if (echo) mine.push({ type: "echoRep", flat: 0.5, ratio: 0, until: Infinity, src: "echo", by: src.name });
            // Mayhem and Pierce (the patch of 2026-12-23; 0.2.50): an auto attack at the last enemy deals 5% more damage
            // (Mayhem) or carries 10% more armour penetration (Pierce); one enemy alone is the last. The two figures
            // are the game's rule and in no data. "Last" as the kernel reads it: the only one standing as the swing
            // starts. Each is its own factor on the hit, credited to the hitter's own row.
            if (key === "auto" && tgt.lastNow) {
                if (Number(src.cs.mayhem) > 0) mine.push({ type: "mayhemLast", flat: 0.05, ratio: 0, until: Infinity, src: "mayhem", by: src.name });
                if (Number(src.cs.pierce) > 0 && rk0[0] === "armor") mine.push({ type: "pierceLast", flat: 0.1, ratio: 0, until: Infinity, src: "pierce", by: src.name });
            }
            // 0.2.87: Mayhem's carried swing (operator, 2026-12-28). A missed auto attack carries to the next enemy at
            // the flail's chance, and the hit it lands there exists only because of Mayhem: without it the swing was a
            // miss and nothing else. So Mayhem is a gate on that hit -- the hit is worth nothing without it -- and
            // shares it with the buffs that sized it, like every other factor here. The row used to hold only the 5%
            // on the last enemy while the carried hits sat in Auto attack: on the party recording of 12-27 they
            // were 6.3% of the flail's auto damage, and no other player's auto ever reached a second enemy in 21,700
            // swings.
            const carried = key === "auto" && !!tgt.carriedNow && Number(src.cs.mayhem) > 0;
            if (carried) mine.push({ type: "mayhemCarry", flat: 1, ratio: 0, until: Infinity, src: "mayhem", by: src.name });
            const tf = task ? 1 + (Number(src.cs.taskDamage) || 0) : 1, badge = frac => ({ by: src.name, src: "taskDamage", frac });
            const ids = [], seen = new Map();
            for (const x of mine.concat(theirs)) { x.bit = -1; if (!x.src || !x.by) continue; const k = x.src + "|" + x.by; if (!seen.has(k)) { if (ids.length >= 14) continue; seen.set(k, ids.length); ids.push(x); } x.bit = seen.get(k); }
            const n = ids.length;
            if (!n) { if (!(tf > 1)) return []; const only = [badge((tf - 1) / tf)]; if (task === 1) return only; const none = []; none.alt = only; return none; }
            const rk = RES[d] || RES.physical, lvKey = st === "magic" ? "magicLevel" : st === "ranged" ? "rangedLevel" : "meleeLevel", pen = Number(src.cs[rk[2]]) || 0, baseRes = Number(tgt.res[rk[1]]) || 0;
            const C = [[mine, AMP[d], "flat"], [mine, "damage", "ratio"], [mine, lvKey, "ratio"], [mine, lvKey, "flat"], [mine, "attackLevel", "ratio"], [mine, "attackLevel", "flat"], [mine, "accuracy", "ratio"],
                [mine, "criticalRate", "flat"], [mine, "criticalDamage", "flat"], [mine, "smite", "flat"], [mine, "shatter", "flat"], [mine, "consistency", "flat"],
                [theirs, "evasion", "ratio"], [theirs, "evasion", "flat"], [theirs, rk[0], "ratio"], [theirs, rk[0], "flat"], [theirs, "damageTaken", "flat"], [mine, "finisher", "flat"], [mine, "mayhemLast", "flat"], [mine, "pierceLast", "flat"], [mine, "echoRep", "flat"], [mine, "mayhemCarry", "flat"]];
            const nc = C.length, base = new Float64Array(nc), coef = new Float64Array(nc * n);
            for (let c = 0; c < nc; c++) { const l = C[c][0], type = C[c][1], f = C[c][2]; for (const x of l) if (x.type === type) { if (x.bit < 0) base[c] += x[f]; else coef[c * n + x.bit] += x[f]; } }
            const lvBase = src.fx.lvBase, fb = src.fx.base, accSt = src.acc[st] || 0, accDen = (10 + (src.lv.attackLevel || 0)) * (1 + src.fx.acc0), evaSt = tgt.eva[st] || 0;
            const ampBase = 1 + (fb[AMP[d]] || 0), lvB = lvBase[lvKey] || 0, atkB = lvBase.attackLevel || 0, crB = fb.criticalRate || 0, cdB = fb.criticalDamage || 0;
            const val = S => {
                const acc = accSt * (10 + atkB * (1 + S[4]) + S[5]) / accDen * (1 + S[6]);
                const h = hitChance(acc, evaSt * (1 + S[12]) + S[13]);
                let pc = crB + S[7]; if (st === "ranged") pc += 0.3 * h;
                const r = baseRes * (1 + S[14]) + S[15];
                const v0 = (ampBase + S[0]) * (1 + S[1]) * (10 + lvB * (1 + S[2]) + S[3]) * h * (1 + S[16]) * (1 + S[9]) * (1 + S[17]) * (1 + S[18]) * (1 + S[20]) * (carried ? Math.min(1, S[21]) : 1);
                return { v: v0 * resistRatio(r, pen + S[19]), vc: v0 * resistRatio(r, pen + S[19] + S[10]), roll: 1 + S[11], pc: Math.max(0, Math.min(1, pc)), cd: cdB + S[8] };
            };
            const all = (1 << n) - 1, Sall = base.slice(); for (let c = 0; c < nc; c++) for (let i = 0; i < n; i++) Sall[c] += coef[c * n + i];
            const top = val(Sall), crit = isCrit && top.pc > 0;
            const worth = r => { const q = crit ? Math.min(1, r.pc / top.pc) : 0; return isCrit ? q * (1 + r.cd) * r.vc + (1 - q) * 0.5 * r.roll * r.v : r.v * r.roll; };
            const M = new Float64Array(all + 1), S = base.slice();
            M[0] = worth(val(S));
            for (let g = 1, mask = 0; g <= all; g++) {
                const b = 31 - Math.clz32(g & -g); mask ^= 1 << b;
                if ((mask >> b) & 1) for (let c = 0; c < nc; c++) S[c] += coef[c * n + b]; else for (let c = 0; c < nc; c++) S[c] -= coef[c * n + b];
                M[mask] = mask === all ? worth(top) : worth(val(S));
            }
            const full = M[all]; if (!(full > 0)) return [];
            const fact = [1]; for (let i = 1; i <= n; i++) fact[i] = fact[i - 1] * i;
            const w = new Float64Array(n); for (let k = 0; k < n; k++) w[k] = fact[k] * fact[n - k - 1] / fact[n];
            const phi = new Float64Array(n), withT = tf > 1, phiA = withT ? new Float64Array(n) : null, w2 = withT ? new Float64Array(n + 2) : null; let phiT = 0;
            if (withT) for (let k = 0; k <= n; k++) w2[k] = fact[k] * fact[n - k] / (fact[n] * (n + 1));
            for (let mask = 0; mask < all; mask++) { let k = 0; for (let x = mask; x; x &= x - 1) k++; const wk = w[k], here = M[mask];
                if (withT) { const wa = w2[k] + tf * w2[k + 1]; phiT += w2[k] * (tf - 1) * here; for (let i = 0; i < n; i++) if (!((mask >> i) & 1)) { const dv = M[mask | (1 << i)] - here; phi[i] += wk * dv; phiA[i] += wa * dv; } }
                else for (let i = 0; i < n; i++) if (!((mask >> i) & 1)) phi[i] += wk * (M[mask | (1 << i)] - here); }
            // Above rounding: a contributor that adds nothing comes out at about 1e-17 rather than 0 here.
            const list = (ph, den, extra) => { const o = []; for (let i = 0; i < n; i++) { const frac = ph[i] / den; if (frac > 1e-15) o.push({ by: ids[i].by, src: ids[i].src, frac }); } if (extra > 1e-15) o.push(badge(extra)); return o; };
            if (!withT) return list(phi, full, 0);
            phiT += w2[n] * (tf - 1) * full;
            const alt = list(phiA, tf * full, phiT / (tf * full)); if (task === 1) return alt;
            const out = list(phi, full, 0); out.alt = alt; return out;
        }
        // Speed (operator, 2026-11-23). The game sends how long each action takes as it starts (`int`, nanoseconds: in
        // the capture the next action of that player comes that long after). An auto attack's time is divided by
        // 1 + the attack speed buffs; a cast's by 1 + cast speed (the kernel). So the time a buff saved on that action
        // is exact: T x (1 + all) / (1 + all - the credited ones) - T, shared among them by size (one pool). A mage
        // who never auto attacks gets nothing from attack speed; a cast-speed buff saves time on every cast,
        // Frenzy and Berserk included. Kept as time saved on each player's actions; the view turns it into damage.
        function speedShares(u, isAuto, ms, at) {
            if (!u.fx || !(ms > 0)) return null;
            const type = isAuto ? "attackSpeed" : "castSpeed", f = isAuto ? "ratio" : "flat";
            const act = [...u.fx.list.values()].filter(x => x.until > at && x.type === type && x[f] > 0);
            const all = (isAuto ? 0 : u.fx.cs0) + act.reduce((a, x) => a + x[f], 0), mineSum = act.reduce((a, x) => a + (x.src && x.by ? x[f] : 0), 0);
            if (!(mineSum > 0) || !(1 + all - mineSum > 0)) return null;
            const saved = ms * (1 + all) / (1 + all - mineSum) - ms;
            return act.filter(x => x.src && x.by).map(x => ({ by: x.by, src: x.src, ms: saved * x[f] / mineSum }));
        }
        function paySaved(u) {
            for (const x of u.pend || []) { const pl = cur.players[x.by]; if (!pl) continue; const row = abilityRow(pl, x.src), by = row.savedBy || (row.savedBy = {}); by[u.name] = (by[u.name] || 0) + x.ms; }
            u.pend = null;
        }
        // An action done: its time goes on its row; the time saved on a filler action (an auto attack or an ability
        // with no cooldown) is kept apart, the view needs both.
        function actionDone(u) {
            const a = u.act; u.act = null; if (!a) return;
            const pl = cur.players[u.name]; if (!pl) return;
            const row = abilityRow(pl, a.key); row.timeMs = (row.timeMs || 0) + a.ms;
            const inf = a.key === "auto" ? null : abilityOf(a.key);
            if (a.key === "auto" || (inf && inf.cd === 0)) pl.savedFill = (pl.savedFill || 0) + (u.pend || []).reduce((x, y) => x + y.ms, 0);
        }
        // Damage prevented (operator, 2026-11-23): what a monster's attack on a player would have done without each
        // defensive buff on the player (armour, resistances, evasion) and each debuff on the monster (its damage,
        // its accuracy). For a hit that landed: the damage with the buff taken away, less the damage taken. For an
        // attack that missed: it would have landed with probability (h' - h) / (1 - h) exactly, for the damage that
        // monster's attack has averaged on this player so far. Shared by Shapley value like the damage added.
        function guardShares(mon, pl, how, at, landed, dmg) {
            if (!pl.fx || !mon.debuffs || !(dmg > 0)) return [];
            const info = how === "auto" ? null : abilityOf(how);
            const d = String((info && info.dtype) || mon.cs.damageType || "").split("/").pop(), st = String((info && info.style) || (mon.cs.combatStyleHrids || [])[0] || "").split("/").pop();
            const rk = RES[d] || RES.physical;
            const mine = [...pl.fx.list.values()].filter(x => x.until > at && (x.type === rk[0] || x.type === "evasion")), theirs = [...mon.debuffs.values()].filter(x => x.until > at && (x.type === "damage" || x.type === "accuracy"));
            const ids = [], seen = new Map();
            for (const x of mine.concat(theirs)) { x.bit = -1; if (!x.src || !x.by) continue; const k = x.src + "|" + x.by; if (!seen.has(k)) { if (ids.length >= 12) continue; seen.set(k, ids.length); ids.push(x); } x.bit = seen.get(k); }
            const n = ids.length; if (!n) return [];
            const pen = Number(mon.cs[rk[2]]) || 0;
            const g = mask => {
                const sum = (l, type, f) => { let a = 0; for (const x of l) if (x.type === type && (x.bit < 0 || (mask >> x.bit) & 1)) a += x[f]; return a; };
                const r = (pl.fx.resBase[rk[0]] || 0) * (1 + sum(mine, rk[0], "ratio")) + sum(mine, rk[0], "flat");
                const eva = (pl.fx.evaBase[st] || 0) * (1 + sum(mine, "evasion", "ratio")) + sum(mine, "evasion", "flat");
                return { m: Math.max(0, 1 + sum(theirs, "damage", "ratio")) * resistRatio(r, pen), h: hitChance((mon.acc[st] || 0) * Math.max(0, 1 + sum(theirs, "accuracy", "ratio")), eva) };
            };
            const all = (1 << n) - 1, top = g(all); if (!(top.m > 0)) return [];
            const W = new Array(1 << n);
            for (let mask = 0; mask <= all; mask++) { const r = mask === all ? top : g(mask); W[mask] = landed ? dmg * r.m / top.m : top.h < 1 ? dmg * r.m / top.m * Math.max(0, r.h - top.h) / (1 - top.h) : 0; }
            const fact = [1]; for (let i = 1; i <= n; i++) fact[i] = fact[i - 1] * i;
            const bits = m => { let c = 0; for (; m; m &= m - 1) c++; return c; };
            const out = [];
            for (let i = 0; i < n; i++) {
                let phi = 0;
                for (let mask = 0; mask <= all; mask++) { if ((mask >> i) & 1) continue; const k = bits(mask); phi += fact[k] * fact[n - k - 1] / fact[n] * (W[mask] - W[mask | (1 << i)]); }
                if (phi > 0) out.push({ by: ids[i].by, src: ids[i].src, amt: phi });
            }
            return out;
        }
        function payGuard(shares, victim) {
            for (const x of shares) { const pl = cur.players[x.by]; if (!pl) continue; const row = abilityRow(pl, x.src); row.prevented = (row.prevented || 0) + x.amt; const by = row.preventedBy || (row.preventedBy = {}); by[victim] = (by[victim] || 0) + x.amt; }
        }
        // Weapon and armour passives (operator, 2026-11-23), by the kernel's rules, each stacking to 5 and lasting 15 s
        // from its last stack:
        //   Curse (the hitter's stat): each hit adds a stack on the monster, damage taken + curse x stacks.
        //   Fury (the attacker's stat): a hit adds a stack, a miss halves them; accuracy and damage + fury x stacks,
        //     in the pools the other accuracy and damage buffs are in.
        //   Weaken (the defender's stat): each attack by a monster on that player adds a stack on the monster, its
        //     damage - weaken x stacks.
        // They are rows of their own ("curse", "fury", "weaken") on the player whose gear has them.
        const stackUp = (map, key, at, rec, hit) => { const cur0 = map.get(key), had = cur0 && cur0.until > at ? cur0.stacks : 0, st = hit === false ? had / 2 : Math.min(5, had + 1); if (st > 0) map.set(key, { ...rec(st), stacks: st, until: at + 15000 }); else map.delete(key); return st; };
        function furyAttack(u, hit, at) {
            const f = Number(u.cs.fury) || 0; if (!(f > 0) || !u.fx) return;
            const had = u.fx.list.get("/buff_uniques/fury_damage"), st = had && had.until > at ? (had.stacks != null ? had.stacks : had.ratio / f) : 0, now = hit ? Math.min(5, st + 1) : st / 2;
            for (const [k, type] of [["/buff_uniques/fury_damage", "damage"], ["/buff_uniques/fury_accuracy", "accuracy"]]) { if (now > 0) u.fx.list.set(k, { type, flat: 0, ratio: f * now, stacks: now, until: at + 15000, src: "fury", by: u.name }); else u.fx.list.delete(k); }
        }
        // Talisman lines with a state of their own (test server, 2026-11-25; kernel-zone/test-server/README.md). Rows
        // of their own, like the gear passives: "smite", "shatter", "consistency", "echo", "overkill", "fortify".
        //   Fortify: each hit a monster lands on the player adds a stack, up to 4, for 5 s from the last one; armor
        //     and the three resistances + fortify x stacks of their own base. What it kept off is damage prevented.
        const FORTIFY = [["/buff_uniques/fortify_armor", "armor"], ["/buff_uniques/fortify_water_resistance", "waterResistance"], ["/buff_uniques/fortify_nature_resistance", "natureResistance"], ["/buff_uniques/fortify_fire_resistance", "fireResistance"]];
        function fortifyHit(u, at) {
            const f = Number(u.cs.fortify) || 0; if (!(f > 0) || !u.fx) return;
            const had = u.fx.list.get(FORTIFY[0][0]), st = had && had.until > at ? (had.stacks != null ? had.stacks : Math.round(had.ratio / f)) : 0, now = Math.min(4, st + 1);
            for (const [k, type] of FORTIFY) u.fx.list.set(k, { type, flat: 0, ratio: f * now, stacks: now, until: at + 5000, src: "fortify", by: u.name });
        }
        //   Overkill: a kill by a direct hit banks  floor(overkill x min(the hit, the hit + what it carried - the HP
        //     that was left))  for each kill of the action; the sum is added, after mitigation, to the first hit that
        //     lands in a later action (a miss keeps it). The messages floor a dying monster's HP at 0, so the killing
        //     hit's size is not seen: a crit is taken at the last plain crit of that attack on that monster (crits are
        //     the top roll, the same each time), an ordinary hit at the middle of the plain hits seen that would have
        //     killed. So the store, and the damage it added, is an estimate, exact after a crit kill.
        //     Not counted: what the stored damage adds to a damage-over-time ability's ticks.
        const okOf = name => okState[name] || (okState[name] = { store: 0, gained: 0, seen: {} });
        function overkillHit(who, e, key, dmg, first) {
            const ov = Number(who.s.cs.overkill) || 0; if (!(ov > 0)) return 0;
            const o = okOf(who.s.name), sk = key + "|" + (e.s.hrid || e.s.name), st = o.seen[sk] || (o.seen[sk] = {}), crit = e.dcrit > 0, one = e.ddmg === 1;
            const S = first ? o.store : 0; if (first) o.store = 0;
            const hpBefore = e.s.hp + dmg;
            if (e.s.hp > 0) {
                if (!S && one) { if (crit) st.crit = dmg; else { st.lo = st.lo == null ? dmg : Math.min(st.lo, dmg); st.hi = st.hi == null ? dmg : Math.max(st.hi, dmg); } }
                return Math.min(S, dmg);
            }
            const need = Math.max(0, hpBefore - S);
            let h = need;
            if (crit && st.crit > 0) h = Math.max(need, st.crit);
            else if (!crit && st.hi > 0) h = need <= st.lo ? (st.lo + st.hi) / 2 : need <= st.hi ? (need + st.hi) / 2 : need;
            o.gained += Math.floor(ov * Math.max(0, Math.min(h, h + S - hpBefore)));
            return Math.max(0, Math.min(S, dmg - Math.min(h, hpBefore)));
        }
        // A parry (operator, 2026-11-24): the monster's attack is turned back on it and hits nobody (the kernel checks
        // the parry before the attack is rolled). What it kept off the party is what that attack does on average:
        // the damage that monster's same attack has landed on the party, over its hits and misses together. Who it
        // was aimed at is not in the messages, so there is no per-player split. A parry seen before that monster has
        // landed that attack on anyone waits for the first such hit. Only a parry whose counter landed can be seen.
        function parryPay() {
            if (!cur.parryWait || !cur.parryWait.length) return;
            cur.parryWait = cur.parryWait.filter(w => {
                let amt = 0, n = 0;
                for (const pl of Object.values(cur.players)) { const r = pl.takenSub && pl.takenSub[w.src] && pl.takenSub[w.src][w.how]; if (r) { amt += r.amt; n += r.hits + r.misses; } }
                if (!(amt > 0) || !n) return true;
                const pl = cur.players[w.by]; if (pl) { const row = abilityRow(pl, "parry"); row.prevented = (row.prevented || 0) + amt / n; }
                return false;
            });
        }
        // The shares paid out: on the ability's row for whoever cast it, with whose hits it was (the breakdown).
        function payShares(shares, dmg, hitter, mon) {
            for (const x of shares) { const pl = cur.players[x.by]; if (!pl) continue; const row = abilityRow(pl, x.src), amt = dmg * x.frac; row.added = (row.added || 0) + amt; const by = row.addedBy || (row.addedBy = {}); by[hitter] = (by[hitter] || 0) + amt;
                if (x.src === "taskDamage" && mon) { const bm = row.byMon || (row.byMon = {}), bn = row.byMonN || (row.byMonN = {}); bm[mon] = (bm[mon] || 0) + amt; bn[mon] = (bn[mon] || 0) + 1; } }
        }
        // Task Badge (0.2.36, operator 2026-12-03). Task Damage counts only against the monsters of the player's own combat
        // tasks, and nothing in the messages says which those are. A critical hit says it: a crit has no roll, it is the
        // top of the range times 1 + crit damage, so its size is one number for the state it lands in (lab frames,
        // 2026-12-03: 55 of 55 undebuffed Toxic Pollen crits within 1 of it, on 18 monsters). The kernel's order
        // (attack.rs): amplify x (ratio x max damage + flat) x (1 + crit damage), rounded down or up to a whole number,
        // x task damage x the target's damage taken x Smite x (1 + ability damage, or auto attack damage), then the
        // armour or resistance ratio, rounded up. A crit at that number says "not a task monster"; one at that number
        // times 1 + Task Damage says "a task monster"; any other crit (a state the messages do not show) says nothing.
        //   The hitter's state is the wave start's stats moved by the buffs that came or went since (amplify and crit
        // damage add, damage buffs multiply the max damage; a level buff changing leaves the crit unread); the target's
        // is its own stats with the debuffs kept from the casts that hit it.
        //   Per player and monster: unknown until read; one plain crit settles "not a task" and one crit at the task
        // figure settles "task" (it was two until the operator's own Soul Hunter task took many waves to register,
        // 2026-12-03: a dungeon shows a task monster a few times a run and most of its crits kill it or go unread. A
        // crit matches a figure to within 1 in thousands, so one is enough: with a made-up badge on the players who
        // have no task, none of their crits in the two recordings read as a task). A "task" answer goes back to "not
        // a task" only on two plain crits in a row (a task finished). While it is unknown each hit's shares are worked
        // out both ways and the difference is held, paid when the answer is "task" and dropped otherwise, so the
        // badge is credited from the first hit. What is held outlasts the session (a dungeon run is a session and shows
        // a task monster a few times, so the answer often comes a run or two later): it is then paid into the session
        // in progress, a few hits dated late rather than lost. Measured on the 3 Dec frames against the task known
        // from the start: two crits credited 53% of Dripyy's badge damage, one crit 89%, one crit with the held hits
        // carried over all of it. The answers live as long as the page and "task" answers are kept across a reload
        // (cfg.taskSaved / cfg.onTask), where two plain crits put a finished one right.
        //   Our own tasks come from the game: it sends our task list (cfg.taskKnown: 1 a task in progress, 0 not on
        // the list, -1 not known). A task on the list counts from the first hit with nothing read or held; one that
        // leaves the list stops at once. A monster not on the list is still read like another player's, so nothing
        // rests on the list being complete.
        //   Cost: the shares both ways come from one pass (hitShares); a pair that stays unread stops being held after
        // TASK_TRIES hits, and a settled pair's crits are read once in 5 s unless the last reading disagreed.
        const taskOf = {}, TASK_TRIES = 200, TASK_EVERY = 5000;
        const taskRec = (u, tgt) => { if (!(Number(u.cs.taskDamage) > 0) || !tgt.hrid) return null; const o = taskOf[u.name] || (taskOf[u.name] = {}); return o[tgt.hrid] || (o[tgt.hrid] = { v: ((taskSaved || (taskSaved = (cfg.taskSaved && cfg.taskSaved()) || {}))[u.name] || {})[tgt.hrid] ? 1 : -1, run: 0, tries: 0, pend: null, at: 0 }); };
        let taskSaved = null;
        const tailOf = h => String(h || "").split("/").pop();
        function critSeen(src, tgt, key, at, dmg) {
            const info = key === "auto" ? null : abilityOf(key), t0 = src.fx && src.fx.t0; if (!t0 || (key !== "auto" && !(info && info.dtype))) return -1;
            const d = tailOf(info ? info.dtype : src.cs.damageType), st = tailOf((info && info.style) || (src.cs.combatStyleHrids || [])[0]), rk = RES[d], ak = AMP[d]; if (!rk || !ak || !st) return -1;
            const lvKey = st === "magic" ? "magicLevel" : st === "ranged" ? "rangedLevel" : "meleeLevel";
            let amp = 0, dm = 0, cd = 0, lv = 0;
            for (const x of src.fx.list.values()) { if (!(x.until > at)) continue; if (x.type === ak) amp += x.flat; else if (x.type === "damage") dm += x.ratio; else if (x.type === "criticalDamage") cd += x.flat; else if (x.type === lvKey) lv += x.flat + 1000 * x.ratio; }
            if (Math.abs(lv - (t0[lvKey] || 0)) > 1e-9) return -1;
            const up = key === "auto" ? 0 : Math.max(0, (Number(src.levels[key]) || 1) - 1);
            const ratio = info ? (info.ratio || 0) + (info.ratioLv || 0) * up : 1, flat = info ? (info.flat || 0) + (info.flatLv || 0) * up + ((info.armor || 0) + (info.armorLv || 0) * up) * (Number(src.res.totalArmor) || 0) : 0;
            const maxD = (Number(src.res[st + "MaxDamage"]) || 0) * (1 + dm) / (1 + t0.damage); if (!(maxD > 0)) return -1;
            const top = Math.floor((1 + (Number(src.cs[ak]) || 0) + amp - t0[ak]) * (ratio * maxD + flat) * (1 + (Number(src.cs.criticalDamage) || 0) + cd - t0.criticalDamage));
            let rr = 0, rf = 0, dt = Number(tgt.cs.damageTaken) || 0;
            for (const x of tgt.debuffs.values()) { if (!(x.until > at)) continue; if (x.type === rk[0]) { rr += x.ratio; rf += x.flat; } else if (x.type === "damageTaken") dt += x.flat; }
            const k = resistRatio((Number(tgt.res[rk[1]]) || 0) * (1 + rr) + rf, (Number(src.cs[rk[2]]) || 0) + (Number(src.cs.shatter) || 0)) * (1 + dt) * (1 + (Number(src.cs.smite) || 0) * smiteShare(tgt)) * (key !== "auto" && !/^\/abilities\//.test(key) || !finisherOn(tgt) ? 1 : 1 + (Number(src.cs.finisher) || 0)) * (1 + (Number(src.cs[key === "auto" ? "autoAttackDamage" : "abilityDamage"]) || 0));
            const near = f => dmg >= Math.ceil(top * k * f) - 1 && dmg <= Math.ceil((top + 1) * k * f) + 1;
            return near(1) ? 0 : near(1 + Number(src.cs.taskDamage)) ? 1 : -1;
        }
        function taskPend(rec, base, alt, dmg, mon) {
            const m = rec.pend || (rec.pend = { mon, n: 0, by: new Map() }); m.n++;
            const put = (x, sign) => { const k = x.by + "|" + x.src, r = m.by.get(k); if (r) r.amt += sign * dmg * x.frac; else m.by.set(k, { by: x.by, src: x.src, amt: sign * dmg * x.frac }); };
            for (const x of alt) put(x, 1); for (const x of base) put(x, -1);
        }
        function taskSee(rec, ev, hitter, hrid) {
            // How its crits read so far: plain, task, unread.
            const c = rec.n || (rec.n = [0, 0, 0]); c[ev < 0 ? 2 : ev]++;
            if (ev < 0) return;
            if (rec.v === ev) { rec.run = 0; return; }
            if (rec.v === 1 && ++rec.run < 2) return;
            taskSet(rec, ev, hitter);
            if (cfg.onTask) { try { cfg.onTask(hitter, hrid, ev === 1); } catch (_e) { /* keeping it is a convenience */ } }
        }
        // The answer for a pair; "task" pays what was held for it, anything else drops it.
        function taskSet(rec, v, hitter) {
            rec.run = 0; rec.v = v;
            const m = rec.pend; rec.pend = null;
            if (v !== 1 || !m || !cur) return;
            for (const x of m.by.values()) { const pl = cur.players[x.by]; if (!pl || !x.amt) continue; const row = abilityRow(pl, x.src); row.added = (row.added || 0) + x.amt; const by = row.addedBy || (row.addedBy = {}); by[hitter] = (by[hitter] || 0) + x.amt;
                if (x.src === "taskDamage") { const bm = row.byMon || (row.byMon = {}), bn = row.byMonN || (row.byMonN = {}); bm[m.mon] = (bm[m.mon] || 0) + x.amt; bn[m.mon] = (bn[m.mon] || 0) + m.n; } }
        }
        const addWin = (o, k, a, b) => { const r = o[k] || (o[k] = { ms: 0, until: 0 }); if (cur && a < cur.startAt) a = cur.startAt; if (b <= r.until || b <= a) return; r.ms += b - Math.max(a, r.until); r.until = b; };
        const oomLine = name => { const c = Object.values(costs[name] || {}).filter(v => v > 0); return c.length ? Math.min(...c) : 0; };
        function oomMark(u, at) {
            const p = cur.players[u.name]; if (!p) return;
            if (oomSince[u.name] != null) p.oomMs = (p.oomMs || 0) + Math.min(15000, Math.max(0, at - oomSince[u.name]));
            const line = oomLine(u.name); oomSince[u.name] = line > 0 && u.hp > 0 && u.mp < line ? at : null;
        }
        // Timing (0.2.31): per player, the delay from a wave's start to its first auto attack and its first cast, and each
        // auto-to-auto gap against the game's own interval for that action (`int` in the message). Histograms in 100 ms
        // (first actions, 0-5 s) and 10 ms (gap less interval, -100..+300 ms) bins.
        const T_FIRST = 50, T_SWING = 40;
        function timingStep(s, used, u, at, steps, late) {
            const pl = cur && cur.players[s.name]; if (!pl || !battle) return;
            const tm = pl.timing || (pl.timing = { fa: [0, 0, Infinity], fc: [0, 0, Infinity], fah: new Array(T_FIRST).fill(0), fch: new Array(T_FIRST).fill(0), sw: [0, 0, 0], swh: new Array(T_SWING).fill(0) });
            const auto = used === "auto", since = at - battle.startAt;
            const first = (arr, hist) => { arr[0]++; arr[1] += since; arr[2] = Math.min(arr[2], since); hist[Math.max(0, Math.min(T_FIRST - 1, Math.floor(since / 100)))]++; };
            if (auto && !s.seenAuto) { s.seenAuto = true; first(tm.fa, tm.fah); }
            if (!auto && !s.seenCast) { s.seenCast = true; first(tm.fc, tm.fch); }
            // 0.2.35: not a swing that ended after the wave's last kill. Those are reported late, inside another player's
            // message (7-8% of the gaps in the operator's 9.5 h session, which put the average 90-100 ms over a middle of 0).
            if (auto && steps === 1 && !late && s.lastAct && s.lastAct.auto && s.lastAct.int > 0) {
                const dev = at - s.lastAct.at - s.lastAct.int;
                if (dev > -1000 && dev < 5000) { tm.sw[0]++; tm.sw[1] += dev; tm.sw[2] += Math.abs(dev); tm.swh[Math.max(0, Math.min(T_SWING - 1, Math.floor((dev + 100) / 10)))]++; }
            }
            const int = u.int != null ? Number(u.int) / 1e6 : null;
            s.lastAct = { at, auto, int };
            logTiming(at, s.i, used, int);
        }
        // The action log for the timing export: one row an action, [ms since the session start, wave, player slot, kind,
        // interval ms]; kinds are listed once. Handed to `cfg.onTiming` in chunks to keep (the session's own checkpoint
        // would grow with it), the rest at the session's end.
        let tlog = null;
        function logTiming(at, slot, used, int) {
            if (!cfg.onTiming || !cur) return;
            if (!tlog || tlog.battleId !== cur.battleId) { flushTiming(); tlog = { battleId: cur.battleId, startAt: cur.startAt, kinds: [], idx: {}, players: battle ? battle.p.map(x => x.name) : [], rows: [], part: 0 }; }
            let k = tlog.idx[used]; if (k == null) { k = tlog.idx[used] = tlog.kinds.length; tlog.kinds.push(used); }
            tlog.rows.push([Math.round(at - cur.startAt), battle ? battle.wave : 0, slot, k, int != null ? Math.round(int * 10) / 10 : null]);
            if (tlog.rows.length >= 2000) flushTiming(true);
        }
        function flushTiming(keepOpen) {
            if (!tlog || !tlog.rows.length) { if (!keepOpen) tlog = null; return; }
            try { cfg.onTiming({ battleId: tlog.battleId, startAt: tlog.startAt, part: tlog.part, players: tlog.players.slice(), kinds: tlog.kinds.slice(), rows: tlog.rows }); } catch (_e) { /* the log is a convenience */ }
            tlog.part++; tlog.rows = [];
            if (!keepOpen) tlog = null;
        }
        function revive(name, at) { const d = down[name]; if (!d) return; d.rec.downMs = Math.max(0, at - d.at); const p = cur && cur.players[name]; if (p) p.deadMs = (p.deadMs || 0) + d.rec.downMs; delete down[name]; }
        const blankPlayer = (name, id) => ({ name, id: id != null ? String(id) : null, dealt: 0, hits: 0, misses: 0, casts: 0, taken: 0, healed: 0, healDone: 0, deaths: 0, abilities: {}, takenBy: {}, healBy: {}, takenHits: {}, takenMiss: {}, healHits: {}, takenSub: {}, healSub: {}, mpSpent: 0, mpGain: 0, mana: { spent: {}, gain: {} }, deathLog: [], deadMs: 0, oomMs: 0, buffs: {}, debuffs: {} });
        const abilityRow = (p, key) => p.abilities[key] || (p.abilities[key] = { dmg: 0, hits: 0, misses: 0, casts: 0, heal: 0 });
        function open(m, at) {
            cur = { v: 1, battleId: m.battleId, startAt: at, lastAt: at, firstWave: Number(m.wave) || 0, lastWave: Number(m.wave) || 0, waves: 0, combatMs: 0, players: {}, monsters: {}, monsterHpLost: 0, monsterHealed: 0, unassigned: 0, check: { waves: 0, balanced: 0, gap: 0 } };
            // A planet (no waves): the session is the whole stretch. `battleId` stays its first fight's id, `fight` is the
            // id of the fight in progress.
            if (!(Number(m.wave) > 0)) { cur.stretch = true; cur.fight = m.battleId; }
            return cur;
        }
        // The longest quiet between two fights of one stretch on a planet (a respawn is well inside it).
        const STRETCH_GAP_MS = 10 * 60e3;
        // The check, for a wave that ended in a win (the next wave began, or the run was cleared): every monster was
        // seen going to 0 HP and every point it lost was credited to a player. A missed message leaves HP standing.
        // Time in combat runs without a break (operator, 2026-11-23: it paused between waves): a wave counts from its
        // start to the next wave's start, the last wave to its last message.
        // The current wave's messages as the game sent them, kept only until the wave has been checked (see closeWave).
        const WAVE_LOG_MAX = 3000;
        let waveLog = null;
        function closeWave(complete, endAt) {
            if (!battle || !cur) return;
            if (complete) {
                const left = battle.m.reduce((s, u) => s + (u ? Math.max(0, u.hp) : 0), 0);
                cur.check.waves++; if (left === 0 && battle.unassigned === 0) cur.check.balanced++; else {
                    cur.check.gap += left + battle.unassigned;
                    // 0.2.85 (operator, 2026-12-28, after a run showed "4 not credited" with nothing kept to find it from):
                    // the game's own messages for a wave that failed its check are handed over to be kept.
                    if (cfg.onUnchecked && waveLog && waveLog.length) { try { cfg.onUnchecked({ battleId: cur.battleId, wave: battle.wave, left, unassigned: battle.unassigned, cut: waveLog.cut || 0 }, waveLog); } catch (_e) { /* keeping it is optional */ } }
                }
            }
            const end = endAt != null ? endAt : battle.lastAt, ms = Math.max(0, end - battle.startAt);
            cur.combatMs += ms; waveLog = null;
            for (const u of battle.p) { oomMark(u, end); oomSince[u.name] = null; }
            if (complete && battle.wave > 0) { const w = cur.waveT || (cur.waveT = {}); if (w[battle.wave] || Object.keys(w).length < 300) { const r = w[battle.wave] || (w[battle.wave] = { ms: 0, n: 0 }); r.ms += ms; r.n++; r.mon = battle.mon;
                // 0.2.31: the fighting (wave start to its last kill) and the transition (last kill to the next wave), for
                // comparing with a simulator that models the two apart.
                if (battle.clearAt) { const fight = Math.max(0, battle.clearAt - battle.startAt), gap = Math.max(0, end - battle.clearAt); r.fight = (r.fight || 0) + fight; r.gap = (r.gap || 0) + gap; r.nf = (r.nf || 0) + 1; cur.fightMs = (cur.fightMs || 0) + fight; cur.gapMs = (cur.gapMs || 0) + gap; cur.nSplit = (cur.nSplit || 0) + 1; } } }
            battle = null;
        }
        function close(at, complete) {
            if (!cur) return null;
            closeWave(!!complete);
            flushTiming();
            const s = cur; if (at) s.endAt = at; else s.endAt = s.lastAt;
            for (const name of Object.keys(down)) revive(name, s.endAt);
            cur = null; down = {}; recent = {}; oomSince = {}; okState = {};
            return s;
        }
        function unit(u, i, isPlayer) {
            const det = (u.combatDetails && u.combatDetails.combatStats) || {};
            return { i, isPlayer, name: (isPlayer ? (u.character && u.character.name) || u.name : u.name || String(u.hrid || "").split("/").pop()) || `#${i}`, id: isPlayer && u.character ? u.character.id : null,
                hp: Number(u.currentHitpoints) || 0, mhp: Number(u.maxHitpoints) || 0, mp: Number(u.currentManapoints) || 0, mmp: Number(u.maxManapoints) || 0, lifeSteal: Number(det.lifeSteal) || 0, levels: Object.fromEntries((u.combatAbilities || []).filter(a => a && a.abilityHrid).map(a => [a.abilityHrid, Number(a.level) || 0])), manaLeech: Number(det.manaLeech) || 0, bloom: Number(det.bloom) || 0, atk: Number(u.attackAttemptCounter) || 0, dmg: Number(u.damageSplatCounter) || 0,
                prep: u.isPreparingAutoAttack ? "auto" : (u.preparingAbilityHrid || "auto"), flags: Object.fromEntries(FLAGS.map(f => [f, !!u[f]])),
                // 0.2.30: the game sends physicalThorns / elementalThorns, never "thorns" (a thorny monster's reflected HP went
                // to the hitter's "Own actions (HP cost)"); `parries` tells a parry from thorns when the counter took no HP.
                counters: (Number(det.parry) || 0) + (Number(det.physicalThorns) || 0) + (Number(det.elementalThorns) || 0) + (Number(det.retaliation) || 0) > 0, parries: (Number(det.parry) || 0) > 0, thorny: (Number(det.physicalThorns) || 0) + (Number(det.elementalThorns) || 0) > 0, reflects: (Number(det.physicalThorns) || 0) + (Number(det.elementalThorns) || 0) + (Number(det.retaliation) || 0) > 0, thornPow: (Number(det.physicalThorns) || 0) + (Number(det.elementalThorns) || 0) + (Number(det.retaliation) || 0), dotBy: {}, dotFrom: null, hrid: isPlayer ? null : u.hrid || null, boss: !isPlayer && !!(cfg.isBoss && cfg.isBoss(u.hrid)),
                cs: det, res: u.combatDetails || {}, debuffs: new Map(), fx: null, crit: Number(u.criticalDamageSplatCounter) || 0,
                lv: Object.fromEntries(["attackLevel", "magicLevel", "meleeLevel", "rangedLevel"].map(k => [k, Number((u.combatDetails || {})[k]) || 0])), cons: (u.combatConsumables || []).filter(c => c && c.itemHrid).map(c => c.itemHrid),
                acc: Object.fromEntries(["stab", "slash", "smash", "ranged", "magic"].map(k => [k, Number((u.combatDetails || {})[k + "AccuracyRating"]) || 0])), eva: Object.fromEntries(["stab", "slash", "smash", "ranged", "magic"].map(k => [k, Number((u.combatDetails || {})[k + "EvasionRating"]) || 0])) };
        }
        // A new wave. Returns the session it closed, if this battle is not the session's battle.
        function newBattle(m, at) {
            // 0.2.31: the wave just ended, for the actions the players took between it and this one.
            // 0.2.49 (operator, 2026-12-22: solo after the dungeon group stops). A dungeon run keeps one battle id from
            // wave 1 to its end. A planet has no waves (wave 0) and every fight gets the next battle id, from 1 each
            // time the action starts (the test server's frames of 12-04 to 12-07: 1,094 wave starts, every planet
            // fight its own id with wave 0, both dungeon runs one id with waves 1 up). So a stretch on a planet is the
            // fights that follow each other: the id went up and the quiet between them was short. A dungeon wave
            // after a planet fight, or the other way round, is another session even when the two ids are the same
            // number (run 1 of a dungeon, fight 1 of a planet). Each planet fight used to be a session of its own.
            const planet = !(Number(m.wave) > 0);
            const same = !!cur && (planet ? !!cur.stretch && m.battleId > cur.fight && at - cur.lastAt < STRETCH_GAP_MS : !cur.stretch && cur.battleId === m.battleId);
            // The between-waves rule below was measured on dungeon waves only; a planet's fights keep out of it.
            let prevB = battle && same && !planet ? battle : null;
            let closed = null;
            const players = (m.players || []).map((u, i) => unit(u, i, true)), monsters = (m.monsters || []).map((u, i) => unit(u, i, false));
            // 0.2.57 (operator's party recording of 2026-12-25: 9 waves unchecked, 968,735 HP "unexplained"). The game can
            // send the start of the wave that is already being fought a second time: same run, same wave number, the
            // same monsters at the HP they have now (all 9 came within a second of the last message, 6 of them with
            // monsters already dead). That is the same wave going on, not a new one: it used to close the wave with its
            // monsters standing and count one wave more. The wave keeps its start, its tallies and what each unit has
            // on it; the players' buffs and figures are read again from the message, as at any wave start.
            // 0.2.72 (operator's overnight recording of 2026-12-27: one wave, 38,197 HP "unexplained"). When messages went
            // missing before the repeat (4.5 s there), its monsters have less HP than the meter holds. Still the same wave:
            // the HP that went in between (9,713 there) is lost with nobody credited, and that is all that is counted.
            // A monster with more HP than the meter holds is not this case (a run starting over, below).
            const again = !planet && same && !!battle && (Number(m.wave) || 0) === battle.wave && monsters.length === battle.m.length && monsters.every((u, i) => battle.m[i] && battle.m[i].name === u.name && u.hp <= battle.m[i].hp);
            // A dungeon run that starts over under the same id (operator's party, 2026-12-26: a wipe on wave 50, then wave 1
            // again with battle id 1; "216.0k HP unexplained" was the boss wave's monsters, still standing). The wave number
            // did not go up, so this is another run: the wave being fought was lost, not finished, and the HP its monsters
            // kept is no gap in the check. The session closes as a run with another id would.
            // The same wave number counts only with every monster at full HP (a wipe on wave 1): the same wave sent again
            // with other HP than the meter holds is left as it was.
            const restart = !planet && same && !!battle && !again && ((Number(m.wave) || 0) < battle.wave || ((Number(m.wave) || 0) === battle.wave && monsters.length > 0 && monsters.every(u => u.hp > 0 && u.hp === u.mhp)));
            if (restart) prevB = null;
            if (again) {
                const carry = (fresh, old) => { for (const [i, u] of fresh.entries()) { const o = old[i]; if (o && o.name === u.name) for (const k of Object.keys(o)) if (!(k in u)) u[k] = o[k]; } };
                const missed = monsters.reduce((t, u, i) => t + Math.max(0, battle.m[i].hp - u.hp), 0);
                if (missed > 0) { battle.lost += missed; cur.monsterHpLost += missed; cur.offline = (cur.offline || 0) + missed; }
                carry(monsters, battle.m); carry(players, battle.p);
                for (const [i, u] of monsters.entries()) { const o = battle.m[i]; u.debuffs = o.debuffs; }
                battle.p = players; battle.m = monsters; battle.lastAt = at; cur.lastAt = at;
            } else {
            if (cur && (!same || restart)) closed = close(undefined, cur.result === "clear");
            // A planet fight that ended with nobody standing was lost: the HP its monsters kept is no gap in the check.
            else closeWave(!planet || !battle || battle.p.some(u => u.hp > 0), at);
            if (!cur) open(m, at);
            if (cur.stretch) cur.fight = m.battleId;
            battle = { p: players, m: monsters, startAt: at, lastAt: at, spawnHp: monsters.reduce((s, u) => s + u.hp, 0), lost: 0, healed: 0, unassigned: 0, wave: Number(m.wave) || 0, mon: [...new Set(monsters.map(u => u.name))].join(", ") };
            cur.waves++; cur.lastWave = Number(m.wave) || cur.lastWave; cur.lastAt = at;
            }
            for (const u of players) {
                const p = cur.players[u.name] || (cur.players[u.name] = blankPlayer(u.name, u.id)); if (u.hp <= 0) u.dead = true; else revive(u.name, at);
                const raw = (m.players || [])[u.i] || {}, c = costs[u.name] || (costs[u.name] = {});
                for (const k of Object.keys(c)) if (!(k in u.levels)) delete c[k];
                for (const h of Object.keys(u.levels)) if (c[h] == null) { const inf = abilityOf(h); if (inf && inf.cost > 0) c[h] = inf.cost; }
                p.buffs = p.buffs || {};
                for (const b of Object.values(raw.combatBuffMap || {})) { const ms = (Number(b && b.duration) || 0) / 1e6, t0 = b && Date.parse(b.startTime); if (ms > 0 && ms < 3600e3 && t0 > 0 && b.uniqueHrid) addWin(p.buffs, b.uniqueHrid, t0, t0 + ms); }
                oomSince[u.name] = null; oomMark(u, at);
                // What is on this player now, each buff with its amount, its ability and who cast it; and the gear
                // part of each stat the estimate uses.
                const list = new Map(), amt = seenAmt[u.name] || (seenAmt[u.name] = {});
                for (const b of Object.values(raw.combatBuffMap || {})) {
                    if (!b || !b.uniqueHrid) continue;
                    const ms = (Number(b.duration) || 0) / 1e6, until = ms > 0 ? Date.parse(b.startTime) + ms : Infinity; if (!(until > at)) continue;
                    // An ability's buff belongs to whoever carries the ability; a drink's to the one drinking it.
                    let src = (cfg.buffSource && cfg.buffSource(b.uniqueHrid)) || null, caster = src ? (src in u.levels ? u : players.find(x => src in x.levels)) : null;
                    if (!src && ms > 0 && cfg.buffItem) { const item = cfg.buffItem(b.uniqueHrid, u.cons); if (item) { src = item; caster = u; } }
                    const rec = { type: camelType(b.typeHrid), flat: Number(b.flatBoost) || 0, ratio: Number(b.ratioBoost) || 0, until, src, by: caster ? caster.name : null };
                    if (/\/fury_(damage|accuracy)$/.test(b.uniqueHrid)) { rec.type = /damage$/.test(b.uniqueHrid) ? "damage" : "accuracy"; rec.src = "fury"; rec.by = u.name; }
                    if (/\/buff_uniques\/fortify_/.test(b.uniqueHrid)) { rec.src = "fortify"; rec.by = u.name; }
                    list.set(b.uniqueHrid, rec); amt[b.uniqueHrid] = { flat: rec.flat, ratio: rec.ratio };
                }
                const base = {};
                for (const k of ["physicalAmplify", "waterAmplify", "natureAmplify", "fireAmplify", "criticalRate", "criticalDamage"]) base[k] = (Number(u.cs[k]) || 0) - [...list.values()].reduce((a, x) => a + (x.type === k ? x.flat : 0), 0);
                // Levels and accuracy as the game sent them hold the buffs running now; the part under them is kept.
                const vals = [...list.values()], tot = (type, f) => vals.reduce((a, x) => a + (x.type === type ? x[f] : 0), 0), lvBase = {};
                for (const k of Object.keys(u.lv)) lvBase[k] = (u.lv[k] - tot(k, "flat")) / (1 + tot(k, "ratio"));
                const under = (seen, type) => ((Number(seen) || 0) - tot(type, "flat")) / (1 + tot(type, "ratio"));
                u.fx = { list, base, lvBase, acc0: tot("accuracy", "ratio"), cs0: (Number(u.res.totalCastSpeed) || 0) - tot("castSpeed", "flat"),
                    resBase: { armor: under(u.res.totalArmor, "armor"), waterResistance: under(u.res.totalWaterResistance, "waterResistance"), natureResistance: under(u.res.totalNatureResistance, "natureResistance"), fireResistance: under(u.res.totalFireResistance, "fireResistance") },
                    evaBase: Object.fromEntries(Object.keys(u.eva).map(k => [k, under(u.eva[k], "evasion")])) };
                u.pend = speedShares(u, u.prep === "auto", (Number(raw.attackOrCastInterval) || 0) / 1e6, at);
                p.ripple = Number(u.cs.ripple) || 0; p.haste = Number(u.cs.abilityHaste) || 0;
                if (Number(u.cs.taskDamage) > 0) {
                    p.taskDmg = Number(u.cs.taskDamage);
                    u.fx.t0 = { physicalAmplify: tot("physicalAmplify", "flat"), waterAmplify: tot("waterAmplify", "flat"), natureAmplify: tot("natureAmplify", "flat"), fireAmplify: tot("fireAmplify", "flat"), damage: tot("damage", "ratio"), criticalDamage: tot("criticalDamage", "flat") };
                    for (const k of ["magicLevel", "rangedLevel", "meleeLevel"]) u.fx.t0[k] = tot(k, "flat") + 1000 * tot(k, "ratio");
                }
                // Between waves (0.2.31): the attack counter carries on through the transition, where no message is sent,
                // so its jump since the last message of the wave before is what this player did in between. A cast is
                // named when one of this player's own abilities has a buff that started in that gap; the rest is counted.
                // 0.2.34: the game is not silent there. The mages go on casting at nothing and each cast sends a message,
                // so the wave's last message is often a buff cast itself, already counted when it came. A buff that
                // started no later than a second after this player's last counted cast of that ability is that cast
                // (operator's 9.5 h session, 2026-12-03: 98 Elemental Affinity casts had been counted twice).
                // 0.2.35: the new wave itself adds one to every living player's counter (recorded messages, 123 waves: the
                // mages' jump was 1 every time while each of their 1.5-1.75 casts at nothing had come with a message; the
                // others' was 1 or 2, never 0), so that one is not an action. What is left is what no message showed.
                const prev = !again && prevB && prevB.p.find(x => x.name === u.name);
                if (prev) {
                    const d = u.atk - prev.atk;
                    if (d >= 0 && d < 100) {
                        const quiet = Math.max(0, d - 1);
                        const g = p.gap || (p.gap = { waves: 0, actions: 0, casts: {} }); g.waves++; g.actions += quiet;
                        const named = new Set();
                        for (const b of Object.values(raw.combatBuffMap || {})) {
                            if (!b || !b.uniqueHrid) continue;
                            const src = cfg.buffSource && cfg.buffSource(b.uniqueHrid), t0 = Date.parse(b.startTime);
                            if (!src || !(src in u.levels) || !(t0 > prevB.lastAt - 50 && t0 <= at + 50)) continue;
                            const counted = prev.castAt && prev.castAt[src]; if (counted != null && t0 <= counted + 1000) continue;
                            named.add(src);
                        }
                        for (const src of [...named].slice(0, quiet)) { g.casts[src] = (g.casts[src] || 0) + 1; const row = abilityRow(p, src); row.casts++; row.gapCasts = (row.gapCasts || 0) + 1; p.casts++; }
                    }
                }
            }
            cur.monsters = cur.monsters || {}; for (const u of monsters) if (u.hrid) cur.monsters[u.name] = u.hrid;
            return closed;
        }
        function update(m, at) {
            if (!battle || !cur || m.battleId !== (cur.stretch ? cur.fight : cur.battleId)) return false;
            if (waveLog) { if (waveLog.length < WAVE_LOG_MAX) waveLog.push({ type: "battle_updated", at, body: m }); else waveLog.cut = (waveLog.cut || 0) + 1; }
            const prevAt = battle.lastAt;
            battle.lastAt = at; cur.lastAt = at;
            // 0.2.35: every monster of the wave was already dead before this message, so what the players do in it is
            // done between waves, at nothing.
            const afterKill = !!battle.clearAt;
            // Low HP time (2026-12-02, ZONE-185: the game has the simulator's damage taken and healing per hour and twice
            // its deaths, so where the HP bar sits is the comparison): the time since the last message, credited by the HP
            // each living player held in it, overall and per wave. Capped at 15 s a gap like the other timers.
            if (prevAt != null && at > prevAt) {
                const dt = Math.min(15000, at - prevAt), wave = battle.wave;
                for (const ps of battle.p) {
                    if (!ps || !(ps.hp > 0) || !(ps.mhp > 0)) continue;
                    const pl = cur.players[ps.name]; if (!pl) continue;
                    const f = ps.hp / ps.mhp, add = [dt, f < 0.5 ? dt : 0, f < 0.25 ? dt : 0];
                    const l = pl.lowHp || (pl.lowHp = [0, 0, 0]), byW = pl.lowByWave || (pl.lowByWave = {}), w = byW[wave] || (byW[wave] = [0, 0, 0]);
                    for (let k = 0; k < 3; k++) { l[k] += add[k]; w[k] += add[k]; }
                }
            }
            // A debuff's uptime (operator, 2026-11-23: a monster dying drops it): the time since the last message
            // during which a monster still alive carried it. Nothing runs on with a dead monster or between waves.
            {
                const live = new Map();
                for (const mu of battle.m) if (mu && mu.hp > 0 && mu.debuffs) for (const [u, x] of mu.debuffs) { if (!x.by || !(x.until > prevAt)) continue; const k = x.by + "|" + u, end = Math.min(at, x.until); if (!live.has(k) || end > live.get(k).end) live.set(k, { by: x.by, u, end }); }
                for (const v of live.values()) { const pl = cur.players[v.by]; if (!pl) continue; const o = pl.debuffs || (pl.debuffs = {}), r = o[v.u] || (o[v.u] = { ms: 0, until: 0 }); r.ms += Math.min(15000, Math.max(0, v.end - prevAt)); r.until = v.end; }
            }
            const ch = [];
            for (const [side, map] of [["p", m.pMap], ["m", m.mMap]]) for (const [k, u] of Object.entries(map || {})) {
                const s = battle[side][Number(k)]; if (!s || !u) continue;
                const hp = u.cHP != null ? Number(u.cHP) : s.hp, atk = u.atkCounter != null ? Number(u.atkCounter) : s.atk, dmg = u.dmgCounter != null ? Number(u.dmgCounter) : s.dmg;
                const newly = FLAGS.some(f => u[f] === true && !s.flags[f]);
                const mp = u.cMP != null ? Number(u.cMP) : s.mp;
                const crit = u.critCounter != null ? Number(u.critCounter) : s.crit;
                // critCounter is the number of the latest crit damage number, not a count (lab frames, 2026-11-28).
                const isCrit = crit !== s.crit && crit > s.dmg && crit <= dmg;
                const e = { s, side, dcrit: crit - s.crit, isCrit, dhp: hp - s.hp, dmp: side === "p" ? mp - (Number(s.mp) || 0) : 0, datk: atk - s.atk, ddmg: dmg - s.dmg, used: s.prep, newly };
                ch.push(e);
                if (side === "p" && e.datk > 0) timingStep(s, s.prep, u, at, e.datk, afterKill);
                // A cast dropped (0.2.31): the card moves off a spell with no action taken (a stun, a silence, a cast
                // cancelled), counted per spell.
                if (side === "p" && !(e.datk > 0) && s.prep !== "auto" && ("isAutoAtk" in u || "abilityHrid" in u)) {
                    const next = u.isAutoAtk ? "auto" : (u.abilityHrid || "auto");
                    if (next !== s.prep) { const pl = cur.players[s.name]; if (pl) { const o = pl.interrupted || (pl.interrupted = {}); o[s.prep] = (o[s.prep] || 0) + 1; } }
                }
                if (side === "p" && e.datk > 0) { actionDone(s); if (s.pend) paySaved(s); }
                s.hp = hp; s.atk = atk; s.dmg = dmg; s.mp = mp; s.crit = crit;
                for (const f of FLAGS) if (f in u) s.flags[f] = !!u[f];
                if ("isAutoAtk" in u || "abilityHrid" in u) s.prep = u.isAutoAtk ? "auto" : (u.abilityHrid || "auto");
                // A slowed monster (Ice Spear: its attack speed cut): the action it starts now takes longer by the
                // kernel's rule, interval / (1 + the attack speed buffs). Without the slow it would fit
                // (1 + all - the slow) / (1 + all) actions into that time: when this action lands, that many more
                // of the same damage is what the slow kept off the players.
                if (side === "m" && e.datk > 0) {
                    s.slowDone = s.slow || null; s.slow = null;
                    if (s.prep === "auto" && s.debuffs && s.debuffs.size) {
                        const act = [...s.debuffs.values()].filter(x => x.until > at && x.type === "attackSpeed"), all = act.reduce((a, x) => a + x.ratio, 0), cut = act.reduce((a, x) => a + (x.src && x.by && x.ratio < 0 ? x.ratio : 0), 0);
                        if (cut < 0 && 1 + all > 0) s.slow = act.filter(x => x.src && x.by && x.ratio < 0).map(x => ({ by: x.by, src: x.src, k: -x.ratio / (1 + all) }));
                    }
                }
                if (side === "p" && e.datk > 0 && u.int != null) { s.act = { key: s.prep, ms: Number(u.int) / 1e6 }; s.pend = speedShares(s, s.prep === "auto", s.act.ms, at); }
            }
            const pa = ch.filter(e => e.side === "p" && e.datk > 0), ma = ch.filter(e => e.side === "m" && e.datk > 0 && !e.newly);
            const listed = ch.filter(e => e.side === "p");
            // 0.2.88 (operator's recording of 2026-12-29: a 3.7 s drop in the connection, then one message with 11,798 HP
            // off a monster and one player in it, and a monster's death with no player at all). A unit whose attack
            // counter rose by more than one in a message that took HP off a monster: messages in between never came,
            // and who dealt what cannot be told. That HP is counted as lost while offline, credited to nobody and no
            // gap in the wave's check. In 254,762 messages recorded without a drop (2026-12-04) a counter rose by two
            // 144 times and never with a monster losing HP.
            const skipped = ch.some(e => e.datk > 1) && ch.some(e => e.side === "m" && e.dhp < 0);
            if (!battle.clearAt && battle.m.length && battle.m.every(x => !x || !(x.hp > 0))) battle.clearAt = at;
            const P = e => cur.players[e.s.name] || (cur.players[e.s.name] = blankPlayer(e.s.name, e.s.id));
            // 0.2.88 (operator's recording of 2026-12-29: 1 HP of thorns off the Luna Empress uncredited). A player a
            // monster's attack has just blinded, stunned or silenced shows a rise in their attack counter in that
            // message without having attacked (26 such messages in the 2026-12-04 recording, none with a damage number
            // on a monster). They are not the ones acting, so what the monster lost there is still a counter to it.
            const struck = ma.length > 0 && pa.length > 0 && pa.every(x => x.newly);
            const actor = pa.length === 1 && !struck ? pa[0] : null;
            // Every player who acted counts a use (0.2.31: only a lone actor did; a wave starts with everyone acting in one
            // message, which lost about 4% of auto attacks and most auras recast as a wave began).
            // 0.2.35: after the wave's last kill the use is also a between-waves one, by what it was. The counter's whole
            // rise is taken there (a swing at nothing sends no message of its own and can ride along two at a time).
            for (const e of pa) { const pl = P(e), row = abilityRow(pl, e.used); row.casts++; pl.casts++; (e.s.castAt || (e.s.castAt = {}))[e.used] = at;
                if (afterKill) { row.gapCasts = (row.gapCasts || 0) + 1; const g = pl.gap || (pl.gap = { waves: 0, actions: 0, casts: {} }); g.actions += e.datk; g.casts[e.used] = (g.casts[e.used] || 0) + 1; } }
            // Overkill banked by the kills of earlier actions is what this action's first landed hit carries.
            if (actor && Number(actor.s.cs.overkill) > 0) { const o = okOf(actor.s.name); o.store += o.gained; o.gained = 0; }
            let okFirst = true, echoed = false;
            for (const actor of pa) {
                // The windows a cast opens: on the caster, on every living player, or (a hit) as a debuff applied.
                const inf = abilityOf(actor.used), pl = P(actor);
                for (const b of (inf && inf.buffs) || []) {
                    if (b.to === "self") addWin(pl.buffs || (pl.buffs = {}), b.u, at, at + b.ms);
                    else if (b.to === "allies") { for (const u of battle.p) if (u.hp > 0) { const q = cur.players[u.name]; if (q) addWin(q.buffs || (q.buffs = {}), b.u, at, at + b.ms); } }
                }
            }
            if (actor) { const inf = abilityOf(actor.used); if (inf && inf.lifeSteal) vamp[actor.s.name] = { until: at + inf.lifeSteal.ms + 1000, amt: inf.lifeSteal.flat + inf.lifeSteal.perLevel * ((actor.s.levels && actor.s.levels[actor.used]) || 0) }; }
            const monsterLoss = ch.reduce((a, x) => a + (x.side === "m" && x.dhp < 0 ? -x.dhp : 0), 0);
            // Mana: an ability's cost on the player acting, the regeneration tick, food and drink.
            {
                const gainers = ch.filter(x => x.side === "p" && x.dmp > 0).length;
                if (gainers >= 2 && !pa.length) { regenAt = at; for (const x of ch) if (x.side === "p" && x.dmp > 0 && !(x.s.mmp > 0 && x.s.mp >= x.s.mmp)) regenMp[x.s.name] = x.dmp; }
                for (const e of ch) {
                    if (e.side !== "p" || !e.dmp) continue;
                    const pl = P(e), mana = pl.mana || (pl.mana = { spent: {}, gain: {} });
                    const lone = e.dmp > 0 && gainers === 1 && onRegenClock(at) && regenTick(regenMp[e.s.name], e.dmp, e.s.mmp > 0 && e.s.mp >= e.s.mmp);
                    const lost = e.dmp < 0, key = lost ? (e.datk > 0 ? e.used : "other") : gainers >= 2 || lone ? "regen" : !pa.length && !ma.length ? "food" : e === actor && stolen(e.s.manaLeech, monsterLoss, e.dmp) ? "leech" : "other";
                    const t = lost ? mana.spent : mana.gain, r = t[key] || (t[key] = { amt: 0, n: 0 });
                    r.amt += Math.abs(e.dmp); r.n++;
                    if (lost) pl.mpSpent = (pl.mpSpent || 0) - e.dmp; else pl.mpGain = (pl.mpGain || 0) + e.dmp;
                    if (lost && e.datk > 0 && e.used !== "auto") (costs[e.s.name] || (costs[e.s.name] = {}))[e.used] = -e.dmp;
                }
            }
            // A parry whose counter struck a thorny monster (0.2.31): the parrier loses HP to the monster's thorns, not to its
            // attack (the parry cancelled that). Only when the parrier has no thorns of their own, or it is ambiguous.
            const parryThorn = new Set();
            // The player whose parry took HP off a monster in this message.
            let parried = null;
            // Mayhem and Pierce read "the last enemy": how many monsters stood before this message's damage.
            const mDhp = new Map(ch.filter(x => x.side === "m").map(x => [x.s, x.dhp]));
            const aliveBefore = battle.m.reduce((a, u) => a + (u && u.hp - (mDhp.get(u) || 0) > 0 ? 1 : 0), 0);
            // Mayhem's carried swing (0.2.87): the enemies standing before this message, in line order, and the ones
            // this message shows a miss on. A hit on the enemy next in line after a missed one is the carried swing.
            const lineBefore = battle.m.filter(u => u && u.hp - (mDhp.get(u) || 0) > 0);
            const missedNow = new Set(ch.filter(x => x.side === "m" && x.dhp === 0 && x.ddmg > 0).map(x => x.s));
            // Damage to monsters.
            for (const e of ch) {
                if (e.side !== "m") continue;
                if (e.dhp > 0) { battle.healed += e.dhp; cur.monsterHealed += e.dhp; continue; }
                if (e.dhp === 0) { if (actor && e.ddmg > 0) { abilityRow(P(actor), actor.used).misses++; P(actor).misses++; furyAttack(actor.s, false, at); } continue; }
                let dmg = -e.dhp; battle.lost += dmg; cur.monsterHpLost += dmg;
                if (skipped) { cur.offline = (cur.offline || 0) + dmg; continue; }
                let who = null, key = null;
                if (actor) { who = actor; key = actor.used; const info = abilityOf(key); if (info && info.dot) e.s.dotBy[actor.s.name] = key; }
                else if (!pa.length || struck) {
                    // A monster acting: the listed player countered it (parry, or thorns when they took the hit).
                    // Nobody acting: the listed player's damage over time on it.
                    // 0.2.50 (operator's duo recording of 2026-12-24, a Parry holder and a player with thorns on a
                    // talisman): with several players listed, the one who countered is told by the damage number on
                    // them. An attack that reached a player puts one there, hit or miss, and thorns and retaliation
                    // answer it (5 of 5 misses on the thorns holder took HP off the monster); a parried attack puts
                    // none on the parrier. So a player with a number counts when they have thorns or retaliation, a
                    // player without one when they have Parry: the ally a parry healed (no number, no Parry) and a
                    // parrier who was simply hit are neither. It used to take every listed player with any of the
                    // three, and credited nobody when there were two. One exception, from the Pirate Cove recording of
                    // 12-04: a parry whose counter struck a thorny monster puts the monster's thorns on the parrier,
                    // number and all (50 such parries there), so against a monster with thorns a Parry holder counts
                    // with a number too.
                    let cands = listed.length <= 1 ? listed : ma.length ? listed.filter(x => (x.ddmg > 0 ? x.s.reflects || (x.s.parries && ma[0].s.counters) : x.s.parries)) : listed.filter(x => e.s.dotBy[x.s.name]);
                    // 0.2.51 (operator's second duo recording, 2026-12-24: 3 parries uncredited, 1,640 HP). A monster's
                    // thorns can come from a buff (the Evergreen Dragon's Spike Shell), which its stats never show:
                    // the parrier then carries a number and a small HP loss with no thorns on the monster's card.
                    // With nobody else to answer for the monster's loss, a listed Parry holder did it.
                    if (!cands.length && ma.length) cands = listed.filter(x => x.s.parries);
                    // 0.2.88 (operator's recording of 2026-12-29: 1 HP off the Luna Empress uncredited). One thorns
                    // holder, and Parry holders who took the hit and count only because the monster has thorns: a
                    // parrier with a number and an HP loss was most likely simply hit, so the thorns answered.
                    if (cands.length > 1 && ma.length && cands.every(x => x.ddmg > 0) && cands.filter(x => x.s.reflects).length === 1 && cands.every(x => x.s.reflects || x.dhp < 0)) cands = cands.filter(x => x.s.reflects);
                    // One parry and thorns in the same message (an attack on several players): the monster's HP is
                    // sent as one figure. Each thorns holder gets their own average thorns hit so far, the parry the
                    // rest, so the total stays what the monster lost.
                    if (cands.length > 1 && ma.length && cands.filter(x => !(x.ddmg > 0)).length === 1) {
                        let left = dmg;
                        for (const x of cands.filter(c => c.ddmg > 0)) { const q = P(x), r = abilityRow(q, "thorns"), part = Math.min(left, r.hits > 0 ? Math.round(r.dmg / r.hits) : 0); if (part > 0) { q.dealt += part; r.dmg += part; r.hits++; q.hits++; left -= part; } }
                        dmg = left; cands = cands.filter(x => !(x.ddmg > 0));
                        if (!(dmg > 0)) continue;
                    }
                    // 0.2.54 (operator's recording of 2026-12-24, both players of a duo with thorns: 42 breaths that hit
                    // both, 502 HP uncredited, no wave checked out). Several thorns holders struck by one attack: the
                    // monster's loss is one figure and each one's part is a roll the messages never show. Shared by each
                    // one's average thorns hit so far, or by their thorns figures until every one of them has a hit.
                    if (cands.length > 1 && ma.length && cands.every(x => x.ddmg > 0 && x.s.reflects)) {
                        const rows = cands.map(x => { const q = P(x); return { q, r: abilityRow(q, "thorns"), pow: x.s.thornPow || 0 }; });
                        const known = rows.every(x => x.r.hits > 0 && x.r.dmg > 0), w = rows.map(x => (known ? x.r.dmg / x.r.hits : x.pow)), sum = w.reduce((a, b) => a + b, 0);
                        let left = dmg;
                        rows.forEach((x, i) => { const part = i === rows.length - 1 ? left : Math.min(left, Math.round(dmg * (sum > 0 ? w[i] / sum : 1 / rows.length))); left -= part; x.q.dealt += part; x.r.dmg += part; x.r.hits++; x.q.hits++; });
                        continue;
                    }
                    if (cands.length === 1) { who = cands[0]; key = ma.length ? (who.dhp < 0 || !who.s.parries ? "thorns" : "parry") : `dot:${e.s.dotBy[who.s.name] || "?"}`;
                        if (key === "thorns" && who.dhp < 0 && who.s.parries && !who.s.thorny && ma.length && (ma[0].s.counters || !who.s.reflects)) { key = "parry"; parryThorn.add(who); } }
                }
                // 0.2.57 (operator's party recording of 2026-12-25: 3 waves unchecked, 8,526 HP not credited). A monster
                // can pay HP for its own ability: the Red Panda's Insanity takes 30% of the HP it has (the game's
                // spend_hp effect). The message lists the monster alone, acting, with no player in it. Nobody dealt
                // that, so it is neither party damage nor a point left uncredited; a player's own HP cost is handled
                // the same way where damage taken is sorted.
                if (!who && !actor && !listed.length && e.datk > 0 && !e.newly) { const info = abilityOf(e.used); if (info && info.spendHp) { battle.lost -= dmg; cur.monsterHpLost -= dmg; continue; } }
                if (!who) { cur.unassigned += dmg; battle.unassigned += dmg; continue; }
                let okAdd = 0;
                const p = P(who), row = abilityRow(p, key); p.dealt += dmg; row.dmg += dmg; row.hits++; p.hits++;
                // Highest hit (0.2.81, operator 2026-12-27: "just record the largest hit from each damaging ability as a
                // 'high score'"): the most HP one number took off one enemy. Two or more numbers on the enemy in one
                // message (a repeat from Echo) cannot be told apart, so each counts as their average: never above
                // the real largest. Thorns shared out between players above is an estimate and sets no record.
                { const one = e.ddmg > 1 ? Math.round(dmg / e.ddmg) : dmg; if (one > (row.top || 0)) row.top = one; }
                if (key === "parry") parried = who.s;
                if (key === "parry" && ma.length) { (cur.parryWait || (cur.parryWait = [])).push({ by: who.s.name, src: ma[0].s.name, how: ma[0].used }); parryPay(); }
                // A damage-over-time tick is a fixed share of the hit that applied it (the kernel: the ticks are set
                // from that hit's damage and nothing later changes them), so it carries that hit's shares.
                if (who === actor && e.s.debuffs) {
                    // After this hit's own damage: the curse it adds counts from the next hit on.
                    const cv = Number(who.s.cs.curse) || 0, name = who.s.name, tgt = e.s;
                    who.afterHit = () => { if (cv > 0) stackUp(tgt.debuffs, "curse", at, st => ({ type: "damageTaken", flat: cv * st, ratio: 0, src: "curse", by: name })); furyAttack(who.s, true, at); };
                }
                if (who === actor && (key === "auto" || /^\/abilities\//.test(key))) {
                    // Crit rate (operator, 2026-11-28, after the lab checked the marker): crits out of the player's own
                    // landed hits, kills included; a message with 2+ numbers on the target counts at most one.
                    row.critable = (row.critable || 0) + 1; p.critable = (p.critable || 0) + 1;
                    if (e.isCrit) { row.crits = (row.crits || 0) + 1; p.crits = (p.crits || 0) + 1; }
                    const add = overkillHit(who, e, key, dmg, okFirst); okFirst = false; okAdd = add;
                    if (add > 0) { payShares([{ by: who.s.name, src: "overkill", frac: add / dmg }], dmg, who.s.name); abilityRow(p, "overkill").casts++; }
                    // Echo: a second damage number on the target in the cast's own message is the repeat, a roll of
                    // its own at half strength. The two are not sent apart; its share is worked out with the hit's
                    // other shares below (0.2.79).
                    if (key !== "auto" && Number(who.s.cs.echo) > 0 && e.ddmg >= 2) { e.echoNow = true; if (!echoed) { echoed = true; abilityRow(p, "echo").casts++; } }
                }
                if (/^dot:/.test(key)) payShares((e.s.dotShares || {})[who.s.name] || [], dmg, who.s.name, e.s.name);
                else {
                    const tk = key === "auto" || /^\/abilities\//.test(key) ? taskRec(who.s, e.s) : null;
                    const kn = tk && cfg.taskKnown ? cfg.taskKnown(who.s.name, e.s.hrid) : -1;
                    if (kn === 1) { if (tk.v !== 1) taskSet(tk, 1, who.s.name); tk.own = true; }
                    else if (tk && tk.own) { tk.own = false; if (kn === 0) taskSet(tk, 0, who.s.name); }
                    e.s.dhpNow = e.dhp;   // Finisher reads the target's HP before this message's damage
                    e.s.lastNow = aliveBefore === 1;
                    e.s.carriedNow = key === "auto" && missedNow.size > 0 && (i => i > 0 && missedNow.has(lineBefore[i - 1]))(lineBefore.indexOf(e.s));
                    const shares = hitShares(who.s, e.s, key, at, e.dcrit > 0, !tk ? 0 : tk.v === 1 ? 1 : tk.v === -1 && tk.tries < TASK_TRIES ? 2 : 0, !!e.echoNow); payShares(shares, dmg, who.s.name, e.s.name);
                    // With no shares to be had (the hitter's stats not known), the repeat's own third as before.
                    if (e.echoNow && !shares.length && !shares.alt) payShares([{ by: who.s.name, src: "echo", frac: 1 / 3 }], dmg, who.s.name);
                    e.echoNow = false;
                    if (shares.alt) { tk.tries++; taskPend(tk, shares, shares.alt, dmg, e.s.name); }
                    const inf2 = abilityOf(key); if (inf2 && inf2.dot) (e.s.dotShares || (e.s.dotShares = {}))[who.s.name] = shares;
                    if (tk && kn !== 1 && who === actor && e.isCrit && e.ddmg === 1 && e.s.hp > 0 && !(okAdd > 0) && (tk.v === -1 || tk.run > 0 || at - tk.at >= TASK_EVERY)) { tk.at = at; taskSee(tk, critSeen(who.s, e.s, key, at, dmg), who.s.name, e.s.hrid); }
                }
                if (who.afterHit) { who.afterHit(); who.afterHit = null; }
            }
            // Bloom (a weapon stat, the Blooming Trident's 0.35/0.38): a completed cast may heal the lowest-HP ally. In the
            // capture the one player with Bloom had a heal on exactly one player with 436 of 1,198 casts (36%, a Bloom on a
            // party at full HP shows nothing), and no other player's 2,343 casts ever came with a heal (operator,
            // 2026-11-23: "healing done" missed every Bloom). The gain on the lowest-HP player before the message is it;
            // Life Drain's own heal on its caster is not.
            let bloomTarget = null;
            if (actor && actor.used !== "auto" && actor.s.bloom > 0) {
                const info = abilityOf(actor.used);
                const cands = ch.filter(e => e.side === "p" && e.dhp > 0 && !(info && info.drain && e === actor));
                const pctBefore = e => (e.s.mhp > 0 ? (e.s.hp - e.dhp) / e.s.mhp : 1);
                if (cands.length) bloomTarget = cands.reduce((x, y) => (pctBefore(y) < pctBefore(x) ? y : x));
            }
            // Each source broken down (0.2.1, operator 2026-11-23): damage taken by the monster's ability (its card's
            // name before the message, the players' rule), thorns under the monster that has them, an over-time hit
            // under the monster and ability that applied it, the HP a player's own action cost; healing by kind.
            // In the capture: regeneration is a tick every 10 s on several players at once with nobody acting; food a
            // gain on one player alone with nobody acting, which for our own character lines up with the game's
            // consumable messages (donut instant, cake over 30 s); other players' foods are not announced.
            const sub = (o, src, k) => { const t = o[src] || (o[src] = {}); return t[k] || (t[k] = { amt: 0, hits: 0, misses: 0, n: 0 }); };
            const actorInfo = actor && abilityOf(actor.used);
            const creditedHeal = x => x === bloomTarget || !!(actorInfo && (actorInfo.heal || (actorInfo.drain && actor === x)));
            const plainGains = ch.filter(x => x.side === "p" && x.dhp > 0 && !creditedHeal(x)).length;
            // What each player's regeneration tick gives, learnt from ticks on the clock with several players healing.
            if (plainGains >= 2 && !pa.length && onRegenClock(at)) for (const x of ch) if (x.side === "p" && x.dhp > 0 && !creditedHeal(x) && x.s.hp < x.s.mhp) regenHp[x.s.name] = x.dhp;
            const foodOf = (name, t) => { const f = (foods[name] || []).slice().reverse().find(x => t >= x.at - 1500 && t <= x.at + x.overMs + 1500); return f ? `food:${f.item}` : "food"; };
            const parrierOf = e => { if (parried) return parried; const all = battle.p.filter(u => u && u.parries && u.hp > 0); if (all.length === 1) return all[0]; const clean = listed.filter(x => x.s.parries && !(x.ddmg > 0) && !(x.dhp < 0)); return clean.length === 1 ? clean[0].s : e.s.parries ? e.s : null; };
            const weakenBy = (mon, pl) => { const w = Number(pl.cs.weaken) || 0; if (w > 0 && mon.debuffs) stackUp(mon.debuffs, "weaken", at, st => ({ type: "damage", flat: 0, ratio: -w * st, src: "weaken", by: pl.name })); };
            // Players: damage taken, healing, deaths. A splat with no HP lost while a monster acts: its attack missed.
            for (const e of ch) {
                if (e.side === "p" && !e.dhp && e.ddmg > 0 && ma.length) { const p = P(e), src = ma[0].s.name; p.takenMiss[src] = (p.takenMiss[src] || 0) + 1; const rm = sub(p.takenSub || (p.takenSub = {}), src, ma[0].used); rm.misses++; if (rm.hits > 0) payGuard(guardShares(ma[0].s, e.s, ma[0].used, at, false, rm.amt / rm.hits), e.s.name); weakenBy(ma[0].s, e.s); continue; }
                if (e.side !== "p" || !e.dhp) continue;
                const p = P(e);
                if (e.dhp < 0) {
                    const dmg = -e.dhp; p.taken += dmg;
                    let src, how;
                    if (ma.length && parryThorn.has(e)) { src = ma[0].s.name; how = "thorns"; }
                    else if (ma.length) { src = ma[0].s.name; how = ma[0].used; const inf = abilityOf(how); if (inf && inf.dot) e.s.dotFrom = { src, ability: how }; }
                    else if (e.datk > 0) { const thorn = ch.find(x => x.side === "m" && x.s.counters && (x.dhp < 0 || x.ddmg > 0)); if (thorn) { src = thorn.s.name; how = "thorns"; } else { src = "Own actions (HP cost)"; how = `cost:${e.used}`; } }
                    else if (e.s.dotFrom) { src = e.s.dotFrom.src; how = `dot:${e.s.dotFrom.ability}`; }
                    else { src = "Damage over time"; how = "dot:?"; }
                    p.takenBy[src] = (p.takenBy[src] || 0) + dmg; p.takenHits[src] = (p.takenHits[src] || 0) + 1;
                    const r = sub(p.takenSub || (p.takenSub = {}), src, how); r.amt += dmg; r.hits++;
                    parryPay();
                    if (ma.length && !parryThorn.has(e)) { payGuard(guardShares(ma[0].s, e.s, how, at, true, dmg), e.s.name); if (ma[0].s.slowDone) payGuard(ma[0].s.slowDone.map(x => ({ by: x.by, src: x.src, amt: dmg * x.k })), e.s.name); weakenBy(ma[0].s, e.s); fortifyHit(e.s, at); }
                    const rc = recent[e.s.name] || (recent[e.s.name] = []); rc.push({ at, src, how, dmg }); if (rc.length > 8) rc.shift();
                    if (e.s.hp <= 0 && !e.s.dead) {
                        e.s.dead = true; p.deaths++;
                        const rec = { at, wave: battle.wave, by: src, how, dmg, hpBefore: e.s.hp + dmg, mhp: e.s.mhp, recent: rc.filter(x => at - x.at <= 10000).slice(-5).map(x => ({ ago: at - x.at, src: x.src, how: x.how, dmg: x.dmg })) };
                        const log = p.deathLog || (p.deathLog = []); if (log.length < 100) log.push(rec);
                        down[e.s.name] = { at, rec };
                    }
                } else {
                    const gain = e.dhp; p.healed += gain; if (e.s.hp > 0) { e.s.dead = false; revive(e.s.name, at); }
                    const info = actor && abilityOf(actor.used);
                    const bloom = e === bloomTarget;
                    // Parry's heal (the patch of 2026-12-23; 0.2.50): each parry heals the ally lowest on HP for a flat
                    // 100, never past their maximum, whether or not the counter hit (the solo recording of 12-22: 46 of
                    // 46; the duo recording of 12-24: 3 of 3, one with the counter missing). So: a monster acting,
                    // no player acting, a gain of exactly 100 or a smaller one that fills the player. The parrier is
                    // the one whose parry took HP in this message, else the only living player with Parry, else the
                    // one listed with no damage number, else the healed player if they have it.
                    // 0.2.51: the parrier healing themself while the monster's thorns answer the counter shows the two as one
                    // figure, under 100 with a number on them (8 heals averaging 92 read "Other" in the operator's meter):
                    // what is left of the 100 is the parry's heal. The counter may have missed (4 of the 12 in the recording):
                    // thorns answer a miss too. A hit on a Parry holder takes HP; a gain under a monster's action with a
                    // number on them is only ever this.
                    const parryBy = pa.length || !ma.length ? null : e.ddmg === 0 ? (gain === 100 || (gain < 100 && e.s.hp >= e.s.mhp) ? parrierOf(e) : null) : e.s.parries && gain < 100 && (!parried || parried === e.s) ? e.s : null;
                    const healer = bloom || (info && (info.heal || (info.drain && actor === e))) ? actor : parryBy ? { s: parryBy } : null;
                    const how = bloom ? "bloom" : parryBy ? "parry" : actor && actor.used;
                    const key = !healer ? "regen" : healer.s.name === e.s.name ? how : `${healer.s.name}: ${how}`;
                    if (healer) { const h = P(healer), row = abilityRow(h, how); h.healDone += gain; row.heal += gain; if (bloom) row.hits++; }
                    p.healBy[key] = (p.healBy[key] || 0) + gain; p.healHits[key] = (p.healHits[key] || 0) + 1;
                    if (!healer) { const named = foodOf(e.s.name, at), quiet = !pa.length && !ma.length; const kind = plainGains >= 2 ? "regen" : onRegenClock(at) && regenTick(regenHp[e.s.name], gain, e.s.hp >= e.s.mhp) ? "regen" : quiet ? (listed.length >= 2 ? "regen" : named) : named !== "food" ? named : e === actor && stolen(lifeStealOf(e.s, at), monsterLoss, gain) ? "lifesteal" : "other"; const r = sub(p.healSub || (p.healSub = {}), "regen", kind); r.amt += gain; r.n++; }
                }
            }
            for (const u of battle.p) oomMark(u, at);
            // The buffs this cast put up count from the next message on: a debuff lands with the hit, after its damage.
            if (actor) {
                const inf = abilityOf(actor.used), lvl = (actor.s.levels && actor.s.levels[actor.used]) || 0;
                // 0.2.36: the level bonus counts from level 2 (the game's tooltip: Toxic Pollen at 95 takes 38.8 nature
                // resistance, 20 + 0.2 x 94). It was counted from level 1, which put critical hits on a debuffed monster
                // 2 to 5 points under the formula's figure in the lab frames.
                const up = Math.max(0, lvl - 1);
                for (const b of (inf && inf.buffs) || []) {
                    const own = { flat: (b.flat || 0) + (b.flatLv || 0) * up, ratio: (b.ratio || 0) + (b.ratioLv || 0) * up };
                    const put = (map, a) => map.set(b.u, { type: b.type, flat: a.flat, ratio: a.ratio, until: at + b.ms, src: actor.used, by: actor.s.name });
                    if (b.to === "self") { if (actor.s.fx) put(actor.s.fx.list, (seenAmt[actor.s.name] || {})[b.u] || own); }
                    else if (b.to === "allies") { for (const u of battle.p) if (u.hp > 0 && u.fx) put(u.fx.list, (seenAmt[u.name] || {})[b.u] || own); }
                    else for (const x of ch) if (x.side === "m" && x.dhp < 0) put(x.s.debuffs, own);
                }
            }
            return true;
        }
        // A copy of the session as it stands, the wave in progress counted up to now while battle messages are still
        // coming (within 15 s of the last), else to its last message.
        function snapshot(now) {
            if (!cur) return null;
            const s = JSON.parse(JSON.stringify(cur));
            if (battle) { const end = now != null && now - battle.lastAt < 15000 ? Math.max(now, battle.lastAt) : battle.lastAt; s.combatMs += Math.max(0, end - battle.startAt); }
            // Whoever is down or out of mana now counts up to now on the copy.
            const upTo = now != null && battle && now - battle.lastAt < 15000 ? Math.max(now, battle.lastAt) : s.lastAt;
            for (const [name, d] of Object.entries(down)) { const p = s.players[name]; if (!p) continue; const ms = Math.max(0, upTo - d.at); p.deadMs = (p.deadMs || 0) + ms; const rec = (p.deathLog || []).find(x => x.at === d.rec.at && x.downMs == null); if (rec) { rec.downMs = ms; rec.open = true; } }
            for (const [name, t0] of Object.entries(oomSince)) if (t0 != null && s.players[name]) s.players[name].oomMs = (s.players[name].oomMs || 0) + Math.min(15000, Math.max(0, upTo - t0));
            s.live = true; s.seq = ++seq;
            return s;
        }
        // The battle in progress added into another total (the run so far, a fresh copy), with what snapshot() puts on
        // its own copy: combat time and time down or out of mana up to now (2026-11-28, the operator's test set: the
        // meter copied the battle twice a redraw). Nothing of the session is changed; a death record it shares with
        // the total is replaced by a copy before its time down is set.
        function addLive(t, now, light) {
            if (!cur) return t;
            meterAdd(t, light ? meterLight(cur) : cur);
            if (battle) { const end = now != null && now - battle.lastAt < 15000 ? Math.max(now, battle.lastAt) : battle.lastAt; t.combatMs = (Number(t.combatMs) || 0) + Math.max(0, end - battle.startAt); }
            const upTo = now != null && battle && now - battle.lastAt < 15000 ? Math.max(now, battle.lastAt) : cur.lastAt;
            for (const [name, d] of Object.entries(down)) { const p = t.players[name]; if (!p) continue; const ms = Math.max(0, upTo - d.at); p.deadMs = (p.deadMs || 0) + ms; const log = p.deathLog || [], i = log.findIndex(x => x.at === d.rec.at && x.downMs == null); if (i >= 0) log[i] = { ...log[i], downMs: ms, open: true }; }
            for (const [name, t0] of Object.entries(oomSince)) if (t0 != null && t.players[name]) t.players[name].oomMs = (t.players[name].oomMs || 0) + Math.min(15000, Math.max(0, upTo - t0));
            return t;
        }
        function restore(s) { cur = s && typeof s === "object" ? s : null; battle = null; down = {}; recent = {}; oomSince = {}; }
        // A piece of the same battle kept by an earlier page (a reload mid-run): joined to the session in progress, or
        // taken up as it when none is. Refused when the pieces overlap or belong to another battle.
        function stitch(saved) {
            if (!saved || !saved.players) return false;
            if (!cur) { restore(saved); return true; }
            // Two pieces of one stretch on a planet: this page began at a later fight, soon after the saved piece ended.
            if (cur.stretch || saved.stretch) {
                if (!cur.stretch || !saved.stretch || !(cur.battleId > num(saved.fight ?? saved.battleId)) || !(num(cur.startAt) >= num(saved.lastAt)) || num(cur.startAt) - num(saved.lastAt) >= STRETCH_GAP_MS) return false;
                if (cur.zone != null && saved.zone != null && (cur.zone !== saved.zone || num(cur.tier) !== num(saved.tier))) return false;
                cur.battleId = saved.battleId;
            } else if (cur.battleId !== saved.battleId || num(saved.lastWave) >= num(cur.firstWave)) return false;
            meterAdd(cur, saved);
            for (const k of ["zone", "tier", "runId"]) if (cur[k] == null && saved[k] != null) cur[k] = saved[k];
            cur.stitched = (cur.stitched || 0) + (saved.stitched || 0) + 1;
            return true;
        }
        const num = v => Number(v) || 0;
        // Our own food, from the game's consumable messages (only our own are sent): the item and how long it heals.
        const foods = {};
        function food(name, item, at, overMs) { const l = foods[name] || (foods[name] = []); l.push({ item, at, overMs: Number(overMs) || 0 }); if (l.length > 6) l.shift(); }
        const newBattleLogged = (m, at) => { const r = newBattle(m, at); waveLog = battle ? [{ type: "new_battle", at, body: m }] : null; return r; };
        return { newBattle: newBattleLogged, update, close, snapshot, addLive, restore, stitch, food, get session() { return cur; }, get inWave() { return !!battle; }, get tasks() { return taskOf; },
            pendingTiming: () => (tlog && tlog.rows.length ? { battleId: tlog.battleId, startAt: tlog.startAt, part: tlog.part, players: tlog.players.slice(), kinds: tlog.kinds.slice(), rows: tlog.rows.slice() } : null) };
    }
    // What the meter's table and header read (2026-11-28, operator: the run total on every redraw): every total and
    // ability row, without the detail only a player's popup shows (deaths, damage taken and healing by source and
    // ability, mana, buff uptimes, monsters by wave). Shallow: the detail is left out, nothing is copied.
    const METER_DETAIL = ["lowByWave", "deathLog", "takenSub", "healSub", "takenBy", "healBy", "takenHits", "takenMiss", "healHits", "mana", "buffs", "debuffs", "timing", "gap", "interrupted"];
    function meterLight(o) {
        if (!o) return o;
        const out = { ...o, monsters: undefined, waveT: undefined, players: {} };
        for (const [k, p] of Object.entries(o.players || {})) { const q = { ...p }; for (const h of METER_DETAIL) q[h] = undefined; out.players[k] = q; }
        return out;
    }
    // Adds one session's counts into another: a run stitched across a reload, or the all-seen total of a dungeon.
    function meterAdd(dst, src) {
        const sum = (a, b, keys) => { for (const k of keys) a[k] = (Number(a[k]) || 0) + (Number(b[k]) || 0); };
        dst.players = dst.players || {};
        if (src.monsters) dst.monsters = Object.assign(dst.monsters || {}, src.monsters);
        sum(dst, src, ["waves", "combatMs", "monsterHpLost", "monsterHealed", "unassigned"]); if (src.offline) sum(dst, src, ["offline"]);
        for (const [w, r] of Object.entries(src.waveT || {})) { const t = dst.waveT || (dst.waveT = {}); const q = t[w] || (t[w] = { ms: 0, n: 0 }); sum(q, r, ["ms", "n"]); if (r.nf) sum(q, r, ["fight", "gap", "nf"]); if (r.mon) q.mon = r.mon; }
        if (src.nSplit) sum(dst, src, ["fightMs", "gapMs", "nSplit"]);
        const srcEnd = Number(src.endAt || src.lastAt) || 0;
        dst.check = dst.check || { waves: 0, balanced: 0, gap: 0 }; sum(dst.check, src.check || {}, ["waves", "balanced", "gap"]);
        const lo = (a, b) => (a == null ? b : b == null ? a : Math.min(a, b)), hi = (a, b) => (a == null ? b : b == null ? a : Math.max(a, b));
        dst.startAt = lo(dst.startAt, src.startAt); dst.lastAt = hi(dst.lastAt, src.lastAt); dst.endAt = hi(dst.endAt, src.endAt);
        dst.firstWave = lo(dst.firstWave, src.firstWave); dst.lastWave = hi(dst.lastWave, src.lastWave);
        for (const [name, p] of Object.entries(src.players || {})) {
            const q = dst.players[name] || (dst.players[name] = { name, id: p.id || null, dealt: 0, hits: 0, misses: 0, casts: 0, taken: 0, healed: 0, healDone: 0, deaths: 0, abilities: {}, takenBy: {}, healBy: {}, takenHits: {}, takenMiss: {}, healHits: {} });
            sum(q, p, ["dealt", "hits", "misses", "casts", "taken", "healed", "healDone", "deaths", "deadMs", "oomMs", "savedFill", "crits", "critable"]);
            if (p.ripple != null) { q.ripple = p.ripple; q.haste = p.haste; }
            if (p.taskDmg != null) q.taskDmg = p.taskDmg;
            if (p.lowHp) { const l = q.lowHp || (q.lowHp = [0, 0, 0]); for (let k = 0; k < 3; k++) l[k] += Number(p.lowHp[k]) || 0; }
            for (const [w, r] of Object.entries(p.lowByWave || {})) { const o = q.lowByWave || (q.lowByWave = {}), t = o[w] || (o[w] = [0, 0, 0]); for (let k = 0; k < 3; k++) t[k] += Number(r[k]) || 0; }
            if (p.deathLog && p.deathLog.length) q.deathLog = (q.deathLog || []).concat(p.deathLog).sort((a, b) => a.at - b.at).slice(-500);
            if (p.gap) { const g = q.gap || (q.gap = { waves: 0, actions: 0, casts: {} }); sum(g, p.gap, ["waves", "actions"]); for (const [k, v] of Object.entries(p.gap.casts || {})) g.casts[k] = (g.casts[k] || 0) + (Number(v) || 0); }
            if (p.interrupted) { q.interrupted = q.interrupted || {}; for (const [k, v] of Object.entries(p.interrupted)) q.interrupted[k] = (q.interrupted[k] || 0) + (Number(v) || 0); }
            if (p.timing) { const a = p.timing, b = q.timing || (q.timing = { fa: [0, 0, Infinity], fc: [0, 0, Infinity], fah: new Array(a.fah.length).fill(0), fch: new Array(a.fch.length).fill(0), sw: [0, 0, 0], swh: new Array(a.swh.length).fill(0) });
                for (const k of ["fa", "fc"]) { b[k][0] += num(a[k][0]); b[k][1] += num(a[k][1]); b[k][2] = Math.min(b[k][2] == null ? Infinity : b[k][2], a[k][2] == null ? Infinity : a[k][2]); }
                for (let i = 0; i < 3; i++) b.sw[i] += num(a.sw[i]);
                for (const k of ["fah", "fch", "swh"]) for (let i = 0; i < a[k].length; i++) b[k][i] = num(b[k][i]) + num(a[k][i]); }
            // A window still running at the piece's end counts only up to that end.
            for (const o of ["buffs", "debuffs"]) for (const [k, r] of Object.entries(p[o] || {})) { q[o] = q[o] || {}; const t = q[o][k] || (q[o][k] = { ms: 0, until: 0 }); const end = srcEnd ? Math.min(r.until, srcEnd) : r.until; t.ms += Math.max(0, r.ms - Math.max(0, r.until - end)); t.until = Math.max(t.until, end); }
            if (p.mana) { sum(q, p, ["mpSpent", "mpGain"]); q.mana = q.mana || { spent: {}, gain: {} }; for (const side of ["spent", "gain"]) for (const [k, r] of Object.entries(p.mana[side] || {})) sum(q.mana[side][k] || (q.mana[side][k] = {}), r, ["amt", "n"]); }
            for (const [k, a] of Object.entries(p.abilities || {})) { const qa = q.abilities[k] || (q.abilities[k] = {}); sum(qa, a, ["dmg", "hits", "misses", "casts", "heal", "added", "timeMs", "crits", "critable", "gapCasts"]); sum(qa, a, ["prevented"]); if (a.top > (qa.top || 0)) qa.top = a.top; for (const f of ["addedBy", "savedBy", "preventedBy", "byMon", "byMonN"]) if (a[f]) { qa[f] = qa[f] || {}; for (const [who, v] of Object.entries(a[f])) qa[f][who] = (qa[f][who] || 0) + (Number(v) || 0); } }
            for (const o of ["takenBy", "healBy", "takenHits", "takenMiss", "healHits"]) { if (!p[o]) continue; q[o] = q[o] || {}; for (const [k, v] of Object.entries(p[o])) q[o][k] = (q[o][k] || 0) + (Number(v) || 0); }
            for (const o of ["takenSub", "healSub"]) for (const [srcKey, subs] of Object.entries(p[o] || {})) { q[o] = q[o] || {}; const qs = q[o][srcKey] || (q[o][srcKey] = {}); for (const [k, r] of Object.entries(subs)) sum(qs[k] || (qs[k] = {}), r, ["amt", "hits", "misses", "n"]); }
        }
        return dst;
    }
    // What a total has gained since an earlier copy of itself (0.2.103, the battle panel's Reset): meterAdd undone. Only
    // the view is changed, in place; t must be a copy. Two figures cannot be split, a highest hit and a fastest time: one
    // that is still the earlier copy's is left out until it is beaten. A field the view does not carry (the light one) is passed over.
    function meterSub(t, b, at) {
        const less = (x, y) => { const v = num(x) - num(y); return v > 1e-6 ? v : 0; };
        const cut = (a, c, keys) => { if (a && c) for (const k of keys) if (a[k] != null) a[k] = less(a[k], c[k]); };
        const map = (a, c) => { if (a && c) for (const k of Object.keys(a)) if (!(a[k] = less(a[k], c[k]))) delete a[k]; };
        const rows = (a, c, keys) => { if (a && c) for (const [k, r] of Object.entries(a)) { cut(r, c[k], keys); if (!keys.some(x => num(r[x]) > 0)) delete a[k]; } };
        const list = (a, c) => { if (a && c) for (let i = 0; i < a.length; i++) a[i] = less(a[i], c[i]); };
        cut(t, b, ["waves", "combatMs", "monsterHpLost", "monsterHealed", "unassigned", "offline", "fightMs", "gapMs", "nSplit", "runs"]);
        cut(t.check, b.check, ["waves", "balanced", "gap"]); rows(t.waveT, b.waveT, ["n", "ms", "fight", "gap", "nf"]);
        t.startAt = at; if (t.firstWave != null && b.lastWave != null) t.firstWave = Math.max(num(t.firstWave), num(b.lastWave));
        for (const [name, p] of Object.entries(t.players || {})) {
            const q = (b.players || {})[name]; if (!q) continue;
            cut(p, q, ["dealt", "hits", "misses", "casts", "taken", "healed", "healDone", "deaths", "deadMs", "oomMs", "savedFill", "crits", "critable", "mpSpent", "mpGain"]);
            list(p.lowHp, q.lowHp); if (p.lowByWave && q.lowByWave) for (const [w, r] of Object.entries(p.lowByWave)) list(r, q.lowByWave[w]);
            if (p.deathLog) p.deathLog = p.deathLog.filter(x => x.at > at);
            if (p.gap && q.gap) { cut(p.gap, q.gap, ["waves", "actions"]); map(p.gap.casts, q.gap.casts); }
            map(p.interrupted, q.interrupted);
            if (p.timing && q.timing) { for (const k of ["fa", "fc"]) { const low = p.timing[k][2]; list(p.timing[k], q.timing[k].slice(0, 2)); p.timing[k][2] = low === q.timing[k][2] ? null : low; }
                list(p.timing.sw, q.timing.sw); for (const k of ["fah", "fch", "swh"]) list(p.timing[k], q.timing[k]); }
            // A window is counted to its end when it opens: of one still running at the reset, what was left then stays.
            for (const o of ["buffs", "debuffs"]) if (p[o] && q[o]) for (const [k, r] of Object.entries(p[o])) { const was = q[o][k]; if (was) r.ms = less(r.ms, num(was.ms) - Math.max(0, num(was.until) - at)); }
            if (p.mana && q.mana) for (const side of ["spent", "gain"]) rows(p.mana[side], (q.mana || {})[side], ["amt", "n"]);
            for (const [k, r] of Object.entries(p.abilities || {})) {
                const was = (q.abilities || {})[k]; if (!was) continue;
                const keys = ["dmg", "hits", "misses", "casts", "heal", "added", "timeMs", "crits", "critable", "gapCasts", "prevented"]; cut(r, was, keys);
                if (r.top != null && r.top === was.top) delete r.top;
                for (const f of ["addedBy", "savedBy", "preventedBy", "byMon", "byMonN"]) map(r[f], was[f]);
                if (!keys.some(x => num(r[x]) > 0) && !Object.keys(r.savedBy || {}).length) delete p.abilities[k];
            }
            for (const o of ["takenBy", "healBy", "takenHits", "takenMiss", "healHits"]) map(p[o], q[o]);
            for (const o of ["takenSub", "healSub"]) if (p[o] && q[o]) for (const [src, subs] of Object.entries(p[o])) rows(subs, q[o][src], ["amt", "hits", "misses", "n"]);
        }
        return t;
    }
    // Ability facts the meter needs, from the game's abilityDetailMap: heals, drains, damage over time.
    function meterAbilityInfo(detail) {
        const fx = (detail && detail.abilityEffects) || [];
        const ls = fx.flatMap(e => e.buffs || []).find(b => b && b.typeHrid === "/buff_types/life_steal");
        const out = { heal: fx.some(e => /\/(heal|revive)$/.test(String(e.effectType || ""))), drain: fx.some(e => Number(e.hpDrainRatio) > 0), dot: fx.some(e => Number(e.damageOverTimeRatio) > 0), spendHp: fx.some(e => Number(e.spendHpRatio) > 0) };
        if (ls) out.lifeSteal = { flat: Number(ls.flatBoost) || 0, perLevel: Number(ls.flatBoostLevelBonus) || 0, ms: (Number(ls.duration) || 0) / 1e6 };
        out.cost = Number(detail && detail.manaCost) || 0;
        out.cd = (Number(detail && detail.cooldownDuration) || 0) / 1e6;
        out.buffs = fx.flatMap(e => (e.buffs || []).filter(b => b && b.uniqueHrid && Number(b.duration) > 0).map(b => ({ u: b.uniqueHrid, ms: Number(b.duration) / 1e6, to: e.targetType === "self" ? "self" : e.targetType === "allAllies" ? "allies" : "enemy",
            type: String(b.typeHrid || "").split("/").pop().replace(/_(\w)/g, (_x, c) => c.toUpperCase()), flat: Number(b.flatBoost) || 0, flatLv: Number(b.flatBoostLevelBonus) || 0, ratio: Number(b.ratioBoost) || 0, ratioLv: Number(b.ratioBoostLevelBonus) || 0 })));
        const hit = fx.find(e => e.damageType);
        if (hit) { out.dtype = hit.damageType; out.style = hit.combatStyleHrid || null;
            out.ratio = Number(hit.baseDamageRatio) || 0; out.ratioLv = Number(hit.baseDamageRatioLevelBonus) || 0; out.flat = Number(hit.baseDamageFlat) || 0; out.flatLv = Number(hit.baseDamageFlatLevelBonus) || 0;
            if (Number(hit.armorDamageRatio) > 0) { out.armor = Number(hit.armorDamageRatio); out.armorLv = Number(hit.armorDamageRatioLevelBonus) || 0; } }
        return out;
    }
    // </meter>

    let buffSources = null;
    state.meter = createMeter({ isBoss: h => !!(ref.bosses && ref.bosses.has(h)), taskKnown: (name, hrid) => taskKnown(name, hrid), taskSaved: () => tasksAll(), onTask: (name, hrid, isTask) => noteTask(name, hrid, isTask), ability: h => (ref.abilities && ref.abilities[h] && ref.abilities[h].meter) || null,
        // The ability a buff comes from, by the buff's own id.
        // The drink a buff comes from: the one of that buff's drinks the player carries.
        buffItem: (u, cons) => ((ref.buffItems && ref.buffItems[u]) || []).find(h => (cons || []).includes(h)) || null,
        // 0.2.31: the action log for Export timing, a chunk at a time.
        onTiming: chunk => { if (state.record) state.record.queue("frames", { id: newId(), type: "timing", rule: "timing", direction: "in", at: serverNow(), body: chunk }); },
        // 0.2.85: a wave that failed its check, as the game sent it, into the frames "Export frames" writes. 20 waves a
        // page load (a wave is one 22 KB start and a few hundred 0.4 KB updates); the login trim keeps the newest.
        onUnchecked: (info, log) => {
            if (!state.record) return;
            const k = "unchecked-wave:waves", n = state.frameCounts.get(k) || 0;
            if (n >= UNCHECKED_WAVES) return;
            state.frameCounts.set(k, n + 1);
            state.record.queue("frames", { id: newId(), type: "unchecked_wave", rule: "unchecked-wave", direction: "in", at: serverNow(), body: { ...info, messages: log.length } });
            for (const f of log) state.record.queue("frames", { id: newId(), type: f.type, rule: "unchecked-wave", direction: "in", at: f.at, body: clone(f.body) });
        },
        buffSource: u => { if (!buffSources) { if (!ref.abilities || !Object.keys(ref.abilities).length) return null; buffSources = {}; for (const [h, a] of Object.entries(ref.abilities)) for (const b of (a.meter && a.meter.buffs) || []) buffSources[b.u] = h; } return buffSources[u] || null; } });
    // A session is one battle id: a dungeon run, or a stretch on a planet, however long. It ends with the next battle
    // id or the run's end (a few seconds later, so the last wave's final hits are in). The session in progress is kept
    // in meta at every wave and every 5 s, and a reload stitches it back together (operator, 2026-11-23). Saved as a
    // "damage" event only when it is whole: a planet stretch always; a dungeon run only when seen from wave 1 to its
    // end with no wave missing. Anything less goes into the dungeon's all-seen total (meta "damagePartial", by zone and
    // tier), so its abilities still count in the averages.
    const METER_SETTLE_MS = 5000, METER_STALE_MS = 10 * 60e3;
    let meterLast = null, meterCheckpointAt = 0;
    function meterWhole(s) {
        if (!s || !ref.dungeons[s.zone]) return true;
        return num(s.firstWave) === 1 && num(s.waves) === num(s.lastWave) && ["clear", "fail", "stop"].includes(s.result);
    }
    function meterPartial(s) {
        const key = `${s.zone || "?"}|${s.tier ?? ""}`, all = isObj(state.meta.damagePartial) ? state.meta.damagePartial : {};
        const agg = all[key] || { zone: s.zone || null, tier: s.tier ?? null, players: {}, pieces: 0 };
        meterAdd(agg, s); agg.pieces = (agg.pieces || 0) + 1;
        all[key] = agg; state.meta.damagePartial = all;
        if (state.record) state.record.queue("meta", { key: "damagePartial", value: all });
    }
    // 0.2.53 (operator, 2026-12-24: a member's record held 54,000 saved sessions from before 0.2.49, when every planet
    // fight was one; any button froze the tab at 6 GB). The newest DAMAGE_KEEP sessions stay as sessions (the picker
    // lists 300); an older one goes into its place's total, counted there as a full run, and is deleted. Done when the
    // record opens, before the sessions are read, so a record already that large opens.
    const DAMAGE_KEEP = 300;
    function meterFold(e) {
        const key = `${e.zone || "?"}|${e.tier ?? ""}`, all = isObj(state.meta.damagePartial) ? state.meta.damagePartial : {};
        const agg = all[key] || { zone: e.zone || null, tier: e.tier ?? null, players: {}, pieces: 0 };
        meterAdd(agg, e); if (meterWhole(e)) agg.whole = (agg.whole || 0) + 1; else agg.pieces = (agg.pieces || 0) + 1;
        all[key] = agg; state.meta.damagePartial = all;
    }
    function meterCheckpoint() {
        const s = state.meter.session; if (!s || !state.record || !state.ready || s.lastAt === meterCheckpointAt) return;
        const snap = state.meter.snapshot(); delete snap.live; delete snap.seq;
        // The timing rows not yet stored (up to 2000) ride along, so a reload mid-battle keeps them (2026-12-03: a reload
        // lost the battle's whole log up to then); the load stores them as a chunk of their own.
        const pend = state.meter.pendingTiming && state.meter.pendingTiming(); if (pend) snap.timing = pend;
        state.record.queue("meta", { key: "meterOpen", value: snap }); meterCheckpointAt = s.lastAt;
    }
    let meterZoneLast = null; // the last place a session was tagged with: {zone, tier, at}
    function meterTag(s) {
        if (!s) return;
        // The dungeon run of this battle wins over the queue, and corrects an earlier tag (2026-12-02): joining a party
        // straight from a solo planet, the queue still showed the planet and the whole Pirate Cove session was filed
        // under Infernal Abyss.
        // 0.2.49 (operator, 2026-12-22): a stretch on a planet is never the dungeon's, whatever the queue or an open
        // run says. With the group stopped mid-run the run stayed open, and its battle id or the dungeon action in
        // the queue filed the solo fights under the dungeon, so they were added to the party's total.
        const planet = !!s.stretch;
        const run = !planet && state.run && state.run.battleId === s.battleId && state.run.zone ? state.run : null;
        if (run && (s.zone !== run.zone || s.tier !== run.tier)) { s.zone = run.zone; s.tier = run.tier; }
        if (!s.zone) {
            const a = planet ? currentPlanetAction() : currentDungeonAction() || currentAction();
            if (a) { s.zone = a.actionHrid; s.tier = num(a.difficultyTier); }
            else if (meterZoneLast && serverNow() - meterZoneLast.at < METER_STALE_MS && !ref.dungeons[meterZoneLast.zone] === planet) { s.zone = meterZoneLast.zone; s.tier = meterZoneLast.tier; }
        }
        if (s.zone) meterZoneLast = { zone: s.zone, tier: s.tier, at: serverNow() };
        if (!planet && !s.runId && state.run && state.run.battleId === s.battleId) s.runId = state.run.id;
    }
    function meterSave(s, result) {
        if (!s || !s.waves || !s.players || !Object.keys(s.players).length) return null;
        delete s.live; delete s.seq; delete s.closeAfter;
        if (result) s.result = result;
        meterTag(s);
        if (state.record) state.record.queue("meta", { key: "meterOpen", value: null });
        meterCheckpointAt = 0;
        if (!meterWhole(s)) { meterPartial(s); return null; }
        // The same run saved once only (battle ids repeat over days, so the start time decides).
        if (state.damage.some(e => e.battleId === s.battleId && num(e.startAt) === num(s.startAt) && e.zone === s.zone)) return null;
        const ev = emit("damage", s, "battle", s.endAt || s.lastAt);
        state.damage.push(ev);
        return ev;
    }
    // The battle tab's running total (operator, 2026-11-23): every session closed on this page at one place and tier,
    // whole runs and parts alike. 0.2.49 (operator, 2026-12-22: the group stops, everyone fights solo for a while,
    // the group starts again): one total per place. state.streak is the one of the place being fought; another
    // place's is put aside and taken up again when the fight goes back there, so a stretch on a planet between two
    // dungeon runs neither joins the party's total nor ends it. A total ends two hours after its last hit (the
    // longest stop in the party log of 2026-12-04 was 80 minutes), or with Reset damage data (not on a reload, since 0.2.84). Before,
    // it ended when the place changed or ten minutes passed, and it was the planet fights filed under the dungeon
    // that kept the party's alive, with the solo damage added to it.
    const STREAK_KEEP_MS = 2 * 3600e3;
    const streakKey = s => `${s.zone || "?"}|${s.tier ?? ""}`;
    // 0.2.84 (operator, 2026-12-28: a refresh threw away eight hours of the running total "for no real reason"): the
    // totals are kept in the record and taken up again by the page that loads, when their last hit is inside the two
    // hours. What the reload missed is simply not in them; the total says "(rejoined after a reload)".
    function streakKeep() {
        if (!state.record) return;
        state.record.queue("meta", { key: "meterStreak", value: state.streak || Object.keys(state.streakAside || {}).length ? { streak: state.streak || null, aside: state.streakAside || {} } : null });
    }
    function streakRejoin(kept) {
        if (!isObj(kept)) return;
        const now = serverNow(), aside = state.streakAside || (state.streakAside = {});
        for (const old of [kept.streak, ...Object.values(isObj(kept.aside) ? kept.aside : {})]) {
            if (!isObj(old) || !old.key || !isObj(old.players) || now - num(old.lastAt) > STREAK_KEEP_MS) continue;
            old.stitched = num(old.stitched) + 1;
            // Sessions this page closed before the record opened are added on top of the kept total of their place.
            const mine = state.streak && state.streak.key === old.key ? state.streak : aside[old.key];
            if (mine) { meterAdd(old, mine); old.runs = num(old.runs) + num(mine.runs); old.ids = [...new Set([...(old.ids || []), ...(mine.ids || [])])]; old.lastId = mine.lastId ?? old.lastId; old.lastIdWave = mine.lastIdWave ?? old.lastIdWave; }
            if (state.streak && state.streak.key === old.key) state.streak = old; else aside[old.key] = old;
        }
        if (!state.streak) {
            const s = state.meter.session, k = s && s.zone ? streakKey(s) : Object.values(aside).sort((a, b) => num(b.lastAt) - num(a.lastAt)).map(x => x.key)[0];
            if (k && aside[k]) { state.streak = aside[k]; delete aside[k]; }
        }
    }
    function streakTurn(k) {
        const now = serverNow(), aside = state.streakAside || (state.streakAside = {});
        for (const [key, p] of Object.entries(aside)) if (now - num(p.lastAt) > STREAK_KEEP_MS) delete aside[key];
        if (state.streak && state.streak.key === k) return;
        if (state.streak) aside[state.streak.key] = state.streak;
        state.streak = aside[k] || null; delete aside[k];
    }
    function streakAdd(s) {
        if (!s || !s.players || !Object.keys(s.players).length) return;
        const k = streakKey(s);
        streakTurn(k);
        const st = state.streak || (state.streak = { key: k, streak: true, zone: s.zone || null, tier: s.tier ?? null, players: {}, runs: 0 });
        const gap = num(s.startAt) - num(st.lastAt);
        if (st.runs && gap > 0 && gap < 120e3) st.combatMs = num(st.combatMs) + gap;
        // "N runs" counts runs, not pieces (operator, 2026-11-23: "2 runs" matched nothing): two pieces of one run,
        // either side of a reload or a reset, are one run. A piece carries on from the piece before it: the same
        // battle id and a later wave. The id alone no longer says so, now that a total lasts across stops: a
        // dungeon's ids count its runs from 1 again each time the group starts, and every stretch on a planet
        // begins at fight 1.
        const piece = !s.stretch && s.battleId != null && s.battleId === st.lastId && num(s.firstWave) > num(st.lastIdWave);
        if (!piece) st.runs++;
        if (s.battleId != null) { const ids = st.ids || (st.ids = []); if (!ids.includes(s.battleId)) ids.push(s.battleId); st.lastId = s.battleId; st.lastIdWave = num(s.lastWave); }
        meterAdd(st, s);
        streakKeep();
    }
    function streakCheck() {
        const s = state.meter.session, now = serverNow();
        if (s && s.zone) streakTurn(streakKey(s));
        const st = state.streak; if (!st) return;
        if (now - num(st.lastAt) > STREAK_KEEP_MS && !(s && streakKey(s) === st.key && now - num(s.lastAt) < STREAK_KEEP_MS)) state.streak = null;
    }
    // The running total the meter may show: the current place's. With a fight in progress somewhere else (a place
    // not tagged yet) there is none to show, and the meter shows the fight.
    function streakShown() { const st = state.streak, s = state.meter.session; return st && (!s || streakKey(s) === st.key) ? st : null; }
    // A stretch on a planet has no last wave: it closes a few seconds after its action leaves the queue, or (the
    // timer below) after ten quiet minutes.
    function meterOnActions(rows) {
        const s = state.meter.session; if (!s || !s.stretch || !s.zone || s.closeAfter || !Array.isArray(rows)) return;
        if (rows.some(a => a && a.isDone && a.actionHrid === s.zone) && ![...queue.actions.values()].some(a => a.actionHrid === s.zone)) s.closeAfter = serverNow() + METER_SETTLE_MS;
    }
    function meterClosed(s, result) { if (result) s.result = result; if (s.battleId !== meterNoStreakBattle) streakAdd(s); else meterNoStreakBattle = null; return meterSave(s); }
    // Off (Settings → Damage meter, 0.2.1, operator 2026-11-23: some play on very old PCs): battle messages are not read
    // at all, nothing is recorded, and the battle-tab meter and the Damage tab are hidden.
    const METER_OFF_KEY = PANEL_KEY + "-meter";
    const meterEnabled = () => { try { return localStorage.getItem(METER_OFF_KEY) !== "off"; } catch (_e) { return true; } };
    function meterDisable() {
        state.meter.restore(null); state.streak = null; state.streakAside = {}; meterLast = null; meterCheckpointAt = 0;
        state.meta.meterReset = null;
        if (state.record) for (const key of ["meterOpen", "meterStreak", "meterReset"]) state.record.queue("meta", { key, value: null });
    }
    // After Reset damage data the meter records again from the next wave, but the rest of the run the reset was
    // pressed in never joins the battle tab's All runs total (operator, 2026-11-23: All runs held the last 15 waves of
    // that run and did not match the Damage tab). Skipping the rest of the run instead left the meter blank until the
    // next run, and on a planet, whose battle id never changes, for good.
    let meterNoStreakBattle = null;
    // Our own recent foods, kept across a reload (operator, 2026-11-23: an unnamed "Food" row): a cake eaten just
    // before a reload still heals after it, and the page that reloads never saw it eaten.
    const METER_FOODS_KEY = "mds-meterfoods-v1";
    function meterFoodKeep(f) { try { const l = JSON.parse(localStorage.getItem(METER_FOODS_KEY) || "[]"); l.push(f); localStorage.setItem(METER_FOODS_KEY, JSON.stringify(l.slice(-6))); } catch (_e) { /* fine */ } }
    function meterFoodRestore() {
        if (state.meterFoodsRestored) return; state.meterFoodsRestored = true;
        try { const now = serverNow(); for (const f of JSON.parse(localStorage.getItem(METER_FOODS_KEY) || "[]")) if (f && f.who === state.characterName && f.item && now <= Number(f.at) + (Number(f.overMs) || 0) + 60e3) state.meter.food(f.who, f.item, Number(f.at), f.overMs); } catch (_e) { /* fine */ }
    }
    function meterOnNewBattle(m) {
        if (!meterEnabled()) return;
        meterFoodRestore();
        // A duplicate roster send repeats the battle's start time as well (three in the test server's frames of 12-04
        // to 12-07, 4 to 7 s after the first, the fight already under way). The same id and wave with another start
        // time is a new fight: a planet's action stopped after its first fight and started again.
        const start = m.combatStartTime || null;
        if (meterLast && meterLast.battleId === m.battleId && meterLast.wave === num(m.wave) && (!start || !meterLast.start || start === meterLast.start)) return;
        meterLast = { battleId: m.battleId, wave: num(m.wave), start };
        const closed = state.meter.newBattle(m, serverNow());
        if (closed) meterClosed(closed); else if (state.meter.session && state.meter.session.stretch) delete state.meter.session.closeAfter;
        meterTag(state.meter.session); streakCheck(); meterCheckpoint(); panel.meterPing();
    }
    function meterOnUpdate(m) { if (!meterEnabled()) return; state.meter.update(m, serverNow()); panel.meterPing(); }
    // A run that ended: its session closes once the last messages are in. A clear counts its last wave in the check.
    function meterRunEnded(run, result) {
        const s = state.meter.session; if (!s || !run || s.stretch || (s.runId !== run.id && s.battleId !== run.battleId)) return;
        s.result = result; s.closeAfter = serverNow() + METER_SETTLE_MS;
    }
    setInterval(() => {
        try {
            const s = state.meter.session; if (!s) return;
            if (s.closeAfter && serverNow() >= s.closeAfter) { const r = s.result; meterClosed(state.meter.close(undefined, r === "clear"), r); panel.touch(); return; }
            if (s.stretch && serverNow() - num(s.lastAt) > METER_STALE_MS) { meterClosed(state.meter.close()); panel.touch(); return; }
            if (Date.now() % 5000 < 1000) meterCheckpoint();
        } catch (error) { warn("damage meter timer", error); }
    }, 1000);

    // ---------------------------------------------------------------------------------------------------------------
    // Events
    // ---------------------------------------------------------------------------------------------------------------
    const listeners = new Set();
    function addConsume(ev) { const t = state.consumeTotals.get(ev.item) || { qty: 0, cost: 0, unknownQty: 0 }; t.qty += num(ev.qty); if (ev.unitCost != null) t.cost += ev.unitCost * num(ev.qty); else t.unknownQty += num(ev.qty); state.consumeTotals.set(ev.item, t);
        const z = ev.runId ? String(ev.runId).split(":")[0] : null; if (!z) return;
        let m = state.consumeByZone.get(z); if (!m) state.consumeByZone.set(z, m = new Map());
        const u = m.get(ev.item) || { qty: 0, cost: 0, unknownQty: 0 }; u.qty += num(ev.qty); if (ev.unitCost != null) u.cost += ev.unitCost * num(ev.qty); else u.unknownQty += num(ev.qty); m.set(ev.item, u);
    }
    function emit(kind, fields, src, at, clockKind) {
        const ev = { id: newId(), kind, at: at || serverNow(), clock: clockKind || (at ? "server" : (clock.known ? "local+offset" : "local")), src: src || null, v: 1, ...fields };
        if (state.record) state.record.queue("events", ev);
        state.counts.events++;
        state.events.unshift(ev); if (state.events.length > 400) state.events.length = 400;
        if (kind === "consume") addConsume(ev); else if (kind === "spawns") { if (spawnStats.loaded) { spawnStats.runs.push(ev); spawnStats.rev++; } } else if (kind !== "damage") { state.timeline.push(ev); state.timelineRev++; }
        for (const l of listeners) { try { l(ev); } catch (_e) { /* a panel error never stops recording */ } }
        return ev;
    }
    function review(reason, fields, src) { state.reviews++; return emit("review", { reason, ...fields }, src); }

    // ---------------------------------------------------------------------------------------------------------------
    // Raw frame retention for the open questions. Bounded per rule.
    // ---------------------------------------------------------------------------------------------------------------
    // The test server (operator, 2026-11-25): unreleased features are measured there before the simulator models
    // them -- at this build, what the six special talisman modifiers (Smite, Consistency, Shatter, Echo, Fortify,
    // Overkill) really do, which the client data does not say. So on test.milkywayidle.com, and only there, the
    // combat stream is kept WHOLE rather than sampled: every battle message, every unit card that was clicked,
    // every message whose type or top-level keys name a talisman, and the login's equipment and talismans.
    // docs/test-server-capture.md says what to do in the game so the frames answer each question. The test server
    // is its own origin, so this record and the live game's never share a database.
    const ON_TEST_SERVER = /^test\./.test(location.hostname);
    const namesTalisman = (t, m) => /talisman/i.test(t) || (isObj(m) && Object.keys(m).some(k => /talisman/i.test(k)));
    const TEST_SERVER_RULES = !ON_TEST_SERVER ? [] : [
        { name: "test-login", max: 50, test: t => t === "init_character_data", trim: trimTestLogin },
        { name: "test-talisman", max: 5000, test: namesTalisman },
        { name: "test-battle", max: 80000, test: t => t === "battle_updated" },
        { name: "test-new-battle", max: 5000, test: t => t === "new_battle" },
        { name: "test-unit", max: 2000, test: t => t === "battle_unit_fetched" || t === "profile_shared" },
        { name: "test-cooldown", max: 20000, test: t => t === "battle_consumable_ability_updated" },
        { name: "test-equipment", max: 2000, test: (t, m) => t === "items_updated" && Array.isArray(m.endCharacterItems) && m.endCharacterItems.some(r => r && r.itemLocationHrid && r.itemLocationHrid !== INV_LOCATION) },
    ];
    const INV_LOCATION = "/item_locations/inventory";
    // The login without the bulk nobody needs for combat (chat, market, quests): who it is, what is equipped, every
    // top-level key that names a talisman or a belt whole, and the names of all the keys so a missing one shows.
    function trimTestLogin(type, m) {
        const out = { type, keys: Object.keys(m), currentTimestamp: m.currentTimestamp, gameVersion: m.gameVersion, character: m.character && { id: m.character.id, name: m.character.name } };
        for (const [k, v] of Object.entries(m)) if (/talisman|belt/i.test(k)) out[k] = v;
        out.equipped = (Array.isArray(m.characterItems) ? m.characterItems : []).filter(r => r && r.itemLocationHrid && r.itemLocationHrid !== INV_LOCATION);
        out.characterSkills = m.characterSkills; out.characterAbilities = m.characterAbilities; out.combatUnit = m.combatUnit; out.abilityCombatTriggersMap = m.abilityCombatTriggersMap;
        out.characterLoadoutMap = m.characterLoadoutMap; out.noncombatStats = m.noncombatStats;
        return out;
    }
    // A lab frame cut to the counters (operator, 2026-11-28: the full messages were far too large to send): per unit,
    // HP, attack, damage-number and crit counters and what it prepares; a wave start adds each unit's name and hrid.
    // A unit's numbers other than 0, one level down (combatDetails holds combatStats).
    function labNums(o) { const out = {}; for (const [k, v] of Object.entries(o || {})) { if (typeof v === "number") { if (v) out[k] = v; } else if (v && typeof v === "object" && !Array.isArray(v)) { const inner = {}; for (const [k2, v2] of Object.entries(v)) if (typeof v2 === "number" && v2) inner[k2] = v2; if (Object.keys(inner).length) out[k] = inner; } } return out; }
    function trimLabFrame(type, m) {
        const keep = ["cHP", "cMP", "int", "atkCounter", "dmgCounter", "critCounter", "isAutoAtk", "abilityHrid", "isBlinded", "isStunned", "isSilenced"];
        const cut = map => Object.fromEntries(Object.entries(map || {}).map(([k, u]) => [k, Object.fromEntries(Object.entries(u || {}).filter(([f]) => keep.includes(f)))]));
        if (m && m.compact) return m;
        if (type === "battle_updated") return { type, compact: true, pMap: cut(m.pMap), mMap: cut(m.mMap) };
        const unit = (u, isPlayer) => ({ name: isPlayer ? (u.character && u.character.name) || u.name : u.name, hrid: u.hrid || null, hp: u.currentHitpoints, atk: u.attackAttemptCounter, dmg: u.damageSplatCounter, crit: u.criticalDamageSplatCounter,
            prep: u.isPreparingAutoAttack ? "auto" : u.preparingAbilityHrid || "", critRate: u.combatDetails && u.combatDetails.combatStats ? u.combatDetails.combatStats.criticalRate : null,
            // 0.2.35: what sets a hit's size, for checking a simulator hit by hit: the unit's stats other than 0 and the
            // buffs with an end on it as the wave starts (the lasting ones are in the stats already): about 3 KB a
            // player, once a wave.
            max: u.maxHitpoints, mp: u.currentManapoints, int: u.attackOrCastInterval, stats: labNums(u.combatDetails), abil: (u.combatAbilities || []).filter(a => a && a.abilityHrid).map(a => [a.abilityHrid, a.level]),
            buffs: Object.values(u.combatBuffMap || {}).filter(b => b && b.uniqueHrid && b.duration > 0).map(b => [String(b.uniqueHrid).split("/").pop(), String(b.typeHrid || "").split("/").pop(), b.ratioBoost || 0, b.flatBoost || 0, Date.parse(b.startTime) || 0, Math.round(b.duration / 1e6)]) });
        return { type, compact: true, battleId: m.battleId, wave: m.wave, players: (m.players || []).map(u => unit(u || {}, true)), monsters: (m.monsters || []).map(u => unit(u || {}, false)) };
    }
    const UNCHECKED_WAVES = 20;
    const FRAME_RULES = [
        ...TEST_SERVER_RULES,
        // While the combat lab records under a label (operator, 2026-11-28: the crit counter's timing), the raw battle
        // messages are kept so the lab's "Export frames" shows exactly what the game sent. Bounded; anywhere, not only
        // test. Two sizes (operator, 2026-12-04, after a 5.6 h recording kept its last 2.35 h): 40,000 of each message
        // type, about two hours of a five-player dungeon, unless Settings -> "Long lab recording" is ticked; then
        // 500,000 updates and 10,000 wave starts, a little over a day (17,000 updates and 300 wave starts an hour, 0.4 KB
        // and 22 KB each: some 350 MB of the browser's storage when full). The count is per page load, as for every
        // rule here: a load stops adding at the cap, and the trim a minute after each login keeps the newest that many,
        // so between two logins the store can hold up to twice the cap.
        { name: "lab-battle", max: type => (labLong() ? (type === "new_battle" ? 10000 : 500000) : 40000), test: t => (t === "battle_updated" || t === "new_battle") && typeof lab !== "undefined" && !!lab && !!lab.label(), trim: trimLabFrame },
        { name: "first-of-type", max: 3, test: () => true, trim: trimFrame },
        { name: "party-chat", max: 2000, test: (t, m) => t === "chat_message_received" && m.message && m.message.chan === "/chat_channel_types/party" && m.message.isSystemMessage },
        { name: "loot-opened", max: 300, test: t => t === "loot_opened" },
        { name: "consumable", max: 40, test: (t, m) => t === "battle_consumable_ability_updated" && m.consumable },
        { name: "action-items", max: 300, test: (t, m) => t === "action_completed" && Array.isArray(m.endCharacterItems) && m.endCharacterItems.length > 0 },
        { name: "action-done", max: 40, test: (t, m) => (t === "action_completed" && m.endCharacterAction && m.endCharacterAction.isDone) || t === "actions_updated" },
        { name: "run-start", max: 100, test: (t, m) => t === "new_battle" && num(m.wave) <= 1, trim: trimFrame },
        { name: "market", max: 400, test: t => t === "market_listings_updated" || t === "post_market_order" },
        { name: "login", max: 10, test: t => t === "init_character_data", trim: trimLogin },
    ];
    function labLong() { try { return localStorage.getItem("mds-lab-long") === "on"; } catch (_e) { return false; } }
    // How many frames of a rule and message type are kept (a rule's `max` is a number, or a function of the type).
    function frameCap(rule, type) { return typeof rule.max === "function" ? rule.max(type) : rule.max; }
    function trimFrame(type, m) {
        if (type !== "new_battle") return m;
        const self = (m.players || []).find(p => p && p.character && String(p.character.id) === state.characterId) || null;
        return { type, battleId: m.battleId, wave: m.wave, combatStartTime: m.combatStartTime, playerCount: (m.players || []).length, players: (m.players || []).map(p => ({ name: p.character && p.character.name, id: p.character && p.character.id })), self: self && { totalSkillExperienceMap: self.totalSkillExperienceMap, totalLootMap: self.totalLootMap, deathCount: self.deathCount, combatConsumables: self.combatConsumables } };
    }
    function trimLogin(type, m) {
        const out = { type, keys: Object.keys(m), currentTimestamp: m.currentTimestamp, character: m.character && { id: m.character.id, name: m.character.name, lastOfflineTime: m.character.lastOfflineTime, inactiveTime: m.character.inactiveTime }, offlineItems: m.offlineItems, offlineSkills: m.offlineSkills, myMarketListings: m.myMarketListings };
        const chat = m.partyChatHistory || (m.chatHistoryByChannelMap && m.chatHistoryByChannelMap["/chat_channel_types/party"]);
        out.partyChatHistoryLength = Array.isArray(chat) ? chat.length : null; out.partyChatHistorySample = Array.isArray(chat) ? chat.slice(-12) : (chat === undefined ? "absent" : chat);
        out.chatHistoryKeys = m.chatHistoryByChannelMap ? Object.keys(m.chatHistoryByChannelMap) : null;
        return out;
    }
    function retainFrame(type, msg, direction) {
        if (!state.record) return;
        for (const rule of FRAME_RULES) {
            const k = `${rule.name}:${type}`;
            const n = state.frameCounts.get(k) || 0;
            if (n >= frameCap(rule, type)) continue;
            let ok = false; try { ok = rule.test(type, msg); } catch (_e) { ok = false; }
            if (!ok) continue;
            state.frameCounts.set(k, n + 1);
            const body = rule.trim ? rule.trim(type, msg) : msg;
            state.record.queue("frames", { id: newId(), type, rule: rule.name, direction: direction || "in", at: serverNow(), body: clone(body) });
            return;
        }
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Inventory mirror
    // ---------------------------------------------------------------------------------------------------------------
    const INV = "/item_locations/inventory";
    function applyRows(rows, replace) {
        const diffs = [];
        if (!Array.isArray(rows)) return diffs;
        if (replace) state.inventory.clear();
        for (const row of rows) {
            if (!isObj(row) || !row.itemHrid) continue;
            const hash = row.hash || `${row.characterID}::${row.itemLocationHrid}::${row.itemHrid}::${row.enhancementLevel || 0}`;
            const prev = state.inventory.get(hash);
            const count = num(row.count);
            const before = prev ? num(prev.count) : 0;
            const next = { hash, itemHrid: row.itemHrid, itemLocationHrid: row.itemLocationHrid, enhancementLevel: num(row.enhancementLevel), count, id: row.id };
            if (count <= 0) state.inventory.delete(hash); else state.inventory.set(hash, next);
            if (!replace && count !== before && row.itemLocationHrid === INV) diffs.push({ item: row.itemHrid, level: num(row.enhancementLevel), delta: count - before, count, hash });
            if (state.record) { if (count <= 0) state.record.remove("inventory", hash); else state.record.queue("inventory", next); }
        }
        return diffs;
    }
    function held(itemHrid, level = 0) { let n = 0; for (const r of state.inventory.values()) if (r.itemHrid === itemHrid && r.itemLocationHrid === INV && r.enhancementLevel === level) n += r.count; return n; }
    function coins() { return held("/items/coin", 0); }
    // Artisan buffs per action type, from any message that carries the game's consumable buff map (login, tea changes).
    const TEA_SECONDS = 300; // every tea lasts 300 s of action time
    // What a key costs a party member to craft today (operator, 2026-11-23: restock keys at crafted cost, artisan tea
    // assumed): the recipe's materials at the marketplace ask, cut by artisan tea's 10% raised by that player's
    // drink concentration (in their battle stats), plus the tea's share of the craft time. Null without an ask.
    function keyCraftCost(keyItem, drinkConcentration, ownRate) {
        const TEA = "/items/artisan_tea", rate = ownRate > 0 ? ownRate : 0.1 * (1 + (Number(drinkConcentration) || 0));
        for (const r of Object.values(ref.keyActions)) {
            const out = r.outputs.find(o => o.item === keyItem); if (!out || !(out.qty > 0)) continue;
            let cost = 0;
            for (const i of r.inputs) { if (i.item === "/items/coin") { cost += i.qty * (1 - rate); continue; } const a = askOf(i.item); if (a == null) return null; cost += a * i.qty * (1 - rate); }
            const tea = askOf(TEA); if (tea != null) cost += tea * (r.seconds || 10) / TEA_SECONDS;
            return cost / out.qty;
        }
        return null;
    }
    function noteBuffs(m) {
        const map = m && m.consumableActionTypeBuffsMap; if (!isObj(map)) return false;
        const slots = isObj(m.actionTypeDrinkSlotsMap) ? m.actionTypeDrinkSlotsMap : null;
        let changed = false;
        for (const [type, buffs] of Object.entries(map)) {
            const b = (Array.isArray(buffs) ? buffs : []).find(x => x && x.typeHrid === "/buff_types/artisan");
            const rate = b ? num(b.flatBoost) : 0;
            const teaSlot = slots && Array.isArray(slots[type]) ? slots[type].find(sl => sl && /artisan/.test(String(sl.itemHrid))) : null;
            const tea = teaSlot ? teaSlot.itemHrid : (b && b.uniqueHrid ? b.uniqueHrid.replace("/buff_uniques/", "/items/") : null);
            const prev = state.artisan[type];
            if (!prev || prev.rate !== rate || prev.tea !== tea) { state.artisan[type] = { rate, tea: rate ? tea : null, at: serverNow() }; changed = true; }
        }
        if (changed && state.record) state.record.queue("meta", { key: "artisan", value: state.artisan });
        return changed;
    }
    const artisanOf = actionHrid => { const r = ref.keyActions[actionHrid]; const a = state.artisan[(r && r.type) || "/action_types/crafting"]; return a && a.rate > 0 ? { rate: a.rate, tea: a.tea, teaSeconds: TEA_SECONDS, seconds: (r && r.seconds) || 10 } : null; };
    // What one key would cost to craft now: the recipe at purchase ledger prices (asks for materials never bought),
    // every input cut by the artisan rate, plus the tea's share of the craft time. Null when a material has no price.
    function recipePriceNow(keyItem) {
        for (const [action, r] of Object.entries(ref.keyActions)) {
            const out = r.outputs.find(o => o.item === keyItem); if (!out || !(out.qty > 0)) continue;
            const art = artisanOf(action); const cut = art ? 1 - art.rate : 1;
            let cost = 0, asks = 0;
            for (const i of r.inputs) { if (i.item === "/items/coin") { cost += i.qty * cut; continue; } const a = ledgerAvg(i.item); const p = a != null ? a : askOf(i.item); if (p == null) return null; if (a == null) asks++; cost += p * i.qty * cut; }
            if (art && art.tea) { const a = ledgerAvg(art.tea); const p = a != null ? a : askOf(art.tea); if (p != null) cost += p * art.seconds / art.teaSeconds; }
            return { unitCost: cost / out.qty, basis: `craft price${art ? `, artisan ${(art.rate * 100).toFixed(1)}%` : ""}` };
        }
        return null;
    }
    // Quantity sitting on your own open sell orders (left the bag, not sold yet).
    function listedQty(itemHrid, level = 0) { let n = 0; for (const l of state.listings.values()) if (l.isSell && l.itemHrid === itemHrid && l.level === level && !/cancel|filled|expired/i.test(String(l.status || "")) && l.orderQuantity > l.filledQuantity) n += l.orderQuantity - l.filledQuantity; return n; }

    // ---------------------------------------------------------------------------------------------------------------
    // Purchase ledger (running average per item) and key lots (first crafted, first used)
    // ---------------------------------------------------------------------------------------------------------------
    function ledgerAdd(item, qty, unitCost) {
        if (!(qty > 0) || !(unitCost >= 0)) return;
        const e = state.ledger.get(item) || { qty: 0, cost: 0 };
        e.qty += qty; e.cost += qty * unitCost; state.ledger.set(item, e);
    }
    function ledgerAvg(item) { const e = state.ledger.get(item); return e && e.qty > 0 ? e.cost / e.qty : null; }
    // Charges qty against the ledger. Returns the average charged and how much of qty the ledger actually covered;
    // the uncovered part has no known price and the caller says so instead of guessing.
    function ledgerTake(item, qty) { const e = state.ledger.get(item); if (!e || !(e.qty > 0)) return { avg: null, covered: 0 }; const avg = e.cost / e.qty; const take = Math.min(qty, e.qty); e.qty -= take; e.cost -= take * avg; if (e.qty <= 1e-9) { e.qty = 0; e.cost = 0; } return { avg, covered: take }; }
    const isKeyMaterial = hrid => Object.values(ref.keyActions).some(r => r.inputs.some(i => i.item === hrid && i.item !== "/items/coin"));
    function keyLotAdd(item, qty, unitCost, basis, craftId) { const lots = state.keyLots.get(item) || []; lots.push({ qty, unitCost, basis, craftId }); state.keyLots.set(item, lots); }
    function keyLotTake(item, qty) {
        const lots = state.keyLots.get(item) || []; let left = qty, cost = 0, basis = new Set(), taken = 0;
        while (left > 0 && lots.length) { const lot = lots[0]; const t = Math.min(left, lot.qty); lot.qty -= t; left -= t; taken += t; cost += t * lot.unitCost; basis.add(lot.basis); if (lot.qty <= 0) lots.shift(); }
        if (left > 0) { const fallback = keyAverage(item) ?? askOf(item); if (fallback != null) { cost += left * fallback; basis.add(keyAverage(item) != null ? "average" : "ask"); } else basis.add("unknown"); }
        return { unitCost: qty > 0 ? cost / qty : null, basis: [...basis].join("+"), fromLots: taken };
    }
    const keyAverages = new Map(); // keyItem -> {qty, cost} of observed crafts
    function keyAverage(item) { const e = keyAverages.get(item); return e && e.qty > 0 ? e.cost / e.qty : null; }

    // ---------------------------------------------------------------------------------------------------------------
    // Lifetime XP
    // ---------------------------------------------------------------------------------------------------------------
    function applySkills(rows) {
        const deltas = {};
        if (!Array.isArray(rows)) return deltas;
        for (const r of rows) {
            if (!isObj(r) || !r.skillHrid || r.skillHrid === "/skills/total_level") continue;
            const xp = num(r.experience); const prev = state.lifetimeXp[r.skillHrid];
            if (prev != null && xp > prev) deltas[r.skillHrid] = xp - prev;
            state.lifetimeXp[r.skillHrid] = xp; if (r.level != null) state.levels[r.skillHrid] = num(r.level);
        }
        return deltas;
    }
    function applyAbilities(rows) {
        const deltas = {};
        if (!Array.isArray(rows)) return deltas;
        xpAbilityStart(); // the snapshot is the totals before this message
        for (const r of rows) {
            if (!isObj(r) || !r.abilityHrid) continue;
            const xp = num(r.experience); const prev = state.lifetimeAbilityXp[r.abilityHrid];
            if (prev != null && xp > prev) deltas[r.abilityHrid] = xp - prev;
            state.lifetimeAbilityXp[r.abilityHrid] = xp; if (r.level != null) state.levels[r.abilityHrid] = num(r.level);
        }
        return deltas;
    }
    const levelOf = xp => { const t = ref.levelTable; if (!t.length) return null; let l = 0; for (let i = 1; i < t.length; i++) { if (xp >= t[i]) l = i; else break; } return l; };
    const toNextLevel = (xp, level) => { const t = ref.levelTable; const l = level != null && t[level + 1] > xp ? level : levelOf(xp); return l != null && t[l + 1] != null ? Math.max(0, t[l + 1] - xp) : null; };
    const xpSnapshot = () => ({ ...state.lifetimeXp });

    // XP record (milestone 4): one permanent record, no sessions. XP since the record began is the lifetime total the
    // game reports now minus the total at the record's start, per skill, so it is exact however often the script was
    // off and includes offline play. Active time is what the XP/h rate runs over: the time between XP messages when
    // that gap is 15 minutes or less, plus offline time that earned XP. A snapshot of the lifetime totals is kept at
    // the start of each day (server clock) so the tab can show today and the past days. Meta "xpRecord".
    const XP_GAP_MS = 15 * 60e3, XP_DAYS_KEEP = 90;
    // Days are on the player's own clock (2026-11-01: UTC days restarted "today" at 5 pm for a UTC-7 player).
    const xpDayKey = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
    function xpRec() {
        if (!state.xpRec) {
            const m = state.meta && isObj(state.meta.xpRecord) ? state.meta.xpRecord : null;
            state.xpRec = m ? { startAt: num(m.startAt) || null, startSnap: isObj(m.startSnap) ? m.startSnap : null, activeMs: num(m.activeMs), offlineMs: num(m.offlineMs), lastTickAt: num(m.lastTickAt) || 0, days: isObj(m.days) ? m.days : {} } : { startAt: null, startSnap: null, activeMs: 0, offlineMs: 0, lastTickAt: 0, days: {} };
            // Buckets keyed by a UTC day from the first build: one dated after today on this clock folds into today.
            const R = state.xpRec, today = xpDayKey(serverNow());
            for (const k of Object.keys(R.days)) if (k > today) { const b = R.days[k]; const t = R.days[today]; if (t) { t.activeMs += num(b.activeMs); t.offlineMs += num(b.offlineMs); } else R.days[today] = b; R.days[k] = undefined; delete R.days[k]; xpSave(); }
        }
        return state.xpRec;
    }
    function xpSave() { if (state.record && state.ready) state.record.queue("meta", { key: "xpRecord", value: xpRec() }); }
    // The start snapshot: taken when the record starts. A record from before this build takes the earliest lifetime
    // snapshot a clear left in its timeline (xpEnd), else the totals at the moment this build first saw them.
    // XP the game's Loot & XP Log puts between two times: exact for a session inside the window, split by time for a
    // session that straddles an edge (its XP runs with the action, so the split is close; it is labelled).
    function xpFromLootLog(from, to) {
        const xp = {}; let coveredMs = 0, split = false, sessions = 0;
        for (const e of state.lootLog.values()) {
            const s0 = num(e.start), s1 = num(e.end) || s0; if (!(s1 > from) || !(s0 < to) || !(s1 > s0)) continue;
            const lo = Math.max(s0, from), hi = Math.min(s1, to); const f = (hi - lo) / (s1 - s0); if (f < 0.999) split = true;
            coveredMs += hi - lo; sessions++;
            for (const [k, v] of Object.entries(e.xp || {})) if (v > 0 && k !== "/skills/total_level") xp[k] = (xp[k] || 0) + v * f;
        }
        return { xp, coveredMs, split, sessions };
    }
    // The start snapshot. A new record takes it when it starts. A record from before this build: the earliest lifetime
    // snapshot a clear left in its timeline (xpEnd), backed to the record start with the Loot & XP Log's XP for the
    // time between, and active time backfilled from the log's session time; else the totals when first seen.
    function xpEnsureStart(at) {
        const R = xpRec(); if (R.startSnap && R.basis) return R;
        const now = at || serverNow();
        let snap = null, when = null, basis = null;
        for (const e of state.timeline) if ((e.kind === "clear" || e.kind === "fail") && isObj(e.xpEnd) && Object.keys(e.xpEnd).length) { snap = { ...e.xpEnd }; when = e.at; basis = "earliest clear snapshot"; break; }
        if (!snap && Object.keys(state.lifetimeXp).length) { snap = { ...state.lifetimeXp }; when = now; basis = "totals when first seen"; }
        if (!snap) return R;
        delete snap["/skills/total_level"];
        const rs = num(state.meta.recordStart);
        if (rs > 0 && rs < when - 60e3) {
            const back = xpFromLootLog(rs, when);
            if (back.coveredMs > 0) { for (const [k, v] of Object.entries(back.xp)) snap[k] = Math.max(0, (snap[k] != null ? snap[k] : 0) - v); basis = `${basis}, then the Loot & XP Log back to the record start${back.split ? ", one session split by time" : ""}`; when = rs; }
            else basis += " (nothing in the Loot & XP Log before it)";
        }
        R.startSnap = snap; R.startAt = when; R.basis = basis;
        // Active time before this build ran: the log's session time from the start to now, once.
        const fill = xpFromLootLog(when, now); const prior = R.activeMs;
        if (fill.coveredMs > prior) R.activeMs = fill.coveredMs;
        R.lastTickAt = now;
        const k = xpDayKey(when); if (R.days[k]) { R.days[k].snap = { ...snap }; if (k === xpDayKey(now) && R.activeMs > R.days[k].activeMs) R.days[k].activeMs = R.activeMs; }
        xpSave();
        info(`XP record start ${new Date(when).toISOString()}: ${basis}; active time backfilled ${Math.round(fill.coveredMs / 60000)} min from ${fill.sessions} log sessions`);
        return R;
    }
    // Abilities: the Loot & XP Log has no ability XP, so there is nothing to back a start to; the snapshot is taken
    // when this build first sees the abilities (with the record start when that is the same moment).
    function xpAbilityStart() {
        const R = xpRec(); if (R.startAbil || !Object.keys(state.lifetimeAbilityXp).length) return R;
        R.startAbil = { ...state.lifetimeAbilityXp }; R.startAbilAt = serverNow(); xpSave();
        info(`XP record: ability snapshot taken at ${new Date(R.startAbilAt).toISOString()}`);
        return R;
    }
    function xpDay(R, at, snapBefore) { const k = xpDayKey(at); let d = R.days[k]; if (!d) { const sameDayStart = R.startSnap && R.startAt && xpDayKey(R.startAt) === k; d = R.days[k] = { snap: { ...(sameDayStart ? R.startSnap : snapBefore) }, activeMs: 0, offlineMs: 0 }; delete d.snap["/skills/total_level"]; const keys = Object.keys(R.days).sort(); while (keys.length > XP_DAYS_KEEP) delete R.days[keys.shift()]; } return d; }
    function xpTick(deltas, at) {
        at = at || serverNow(); const R = xpEnsureStart(at); if (!R.startSnap) return;
        const before = {}; for (const [k, v] of Object.entries(state.lifetimeXp)) before[k] = v - (deltas[k] || 0);
        const d = xpDay(R, at, before);
        const gap = at - R.lastTickAt; if (R.lastTickAt && gap > 0 && gap <= XP_GAP_MS) { R.activeMs += gap; d.activeMs += gap; }
        if (at > R.lastTickAt) R.lastTickAt = at;
        xpSave();
    }
    function xpOffline(from, to, bySkill) {
        const total = Object.values(bySkill || {}).reduce((a, v) => a + v, 0); if (!(total > 0) || !from || !(to > from)) return;
        const R = xpEnsureStart(from); if (!R.startSnap) return;
        // A window that ended before the record began is in the start snapshot already; one that straddles the start
        // counts from the start.
        if (R.startAt && to <= R.startAt) return;
        if (R.startAt && from < R.startAt) from = R.startAt;
        // The lifetime totals already include the offline XP (set from the login message); the day the window ended
        // starts from the totals before it when it is new.
        const before = {}; for (const [k, v] of Object.entries(state.lifetimeXp)) before[k] = v - (bySkill[k] || 0);
        const d = xpDay(R, to, before);
        R.activeMs += to - from; R.offlineMs += to - from; d.activeMs += to - from; d.offlineMs += to - from; if (to > R.lastTickAt) R.lastTickAt = to;
        xpSave();
    }
    // Since-record and per-day figures from the snapshots and the lifetime totals now.
    function xpSinceSnap(snap) { const out = {}; for (const [k, v] of Object.entries(state.lifetimeXp)) { if (k === "/skills/total_level") continue; const d = v - (snap[k] != null ? snap[k] : v); if (d > 0) out[k] = d; } return out; }
    function xpSummary(now) {
        const R = xpEnsureStart(now); if (!R.startSnap) return null;
        const since = xpSinceSnap(R.startSnap); const total = Object.values(since).reduce((a, v) => a + v, 0);
        const gap = now - R.lastTickAt; const active = R.activeMs + (R.lastTickAt && gap > 0 && gap <= XP_GAP_MS ? gap : 0);
        const keys = Object.keys(R.days).sort().reverse(); const days = [];
        for (let i = 0; i < keys.length; i++) {
            const k = keys[i]; const d = R.days[k]; const next = i > 0 ? R.days[keys[i - 1]].snap : null;
            // A day's XP: the next day's start snapshot minus this day's, or the totals now for the latest day.
            const by = {}; const end = next || state.lifetimeXp; for (const [sk, v] of Object.entries(end)) { if (sk === "/skills/total_level") continue; const dv = v - (d.snap[sk] != null ? d.snap[sk] : v); if (dv > 0) by[sk] = dv; }
            const active = d.activeMs + (i === 0 && R.lastTickAt && gap > 0 && gap <= XP_GAP_MS ? gap : 0);
            days.push({ day: k, bySkill: by, total: Object.values(by).reduce((a, v) => a + v, 0), activeMs: active, offlineMs: d.offlineMs });
        }
        const today = days.find(d => d.day === xpDayKey(now)) || null;
        const abilities = Object.entries(state.lifetimeAbilityXp).map(([h, xp]) => ({ hrid: h, xp, level: state.levels[h] != null ? state.levels[h] : levelOf(xp), since: R.startAbil && R.startAbil[h] != null ? Math.max(0, xp - R.startAbil[h]) : null })).sort((a, b) => b.xp - a.xp);
        return { startAt: R.startAt, basis: R.basis || null, since, total, activeMs: active, abilities, abilStartAt: R.startAbilAt || null, offlineMs: R.offlineMs, perHour: active > 0 ? total / (active / 3600e3) : null, days, today };
    }
    function xpDelta(from, to) { const out = {}; for (const [k, v] of Object.entries(to)) { const d = v - (from[k] || 0); if (d > 0) out[k] = Math.round(d * 10) / 10; } return out; }

    // ---------------------------------------------------------------------------------------------------------------
    // Runs (live)
    // ---------------------------------------------------------------------------------------------------------------
    function saveRun(run) { if (state.record) state.record.queue("runs", clone(run)); }
    // 0.2.75: which monsters each wave of a dungeon run held (operator, 2026-12-27: to follow over time how the game
    // draws its waves). Kept beside the run, not in its row, and written as one "spawns" event when the run ends, as
    // small as it goes: `mons` the monsters seen, `w` the waves from `first` on, one character a monster (its place
    // in `mons`), a dot between waves; a wave not seen is empty. A run joined part-way holds only the waves seen.
    const SPAWN_CHARS = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
    // 0.2.78: the waves of the run in progress are kept by dungeon and battle id, not by this script's run (a reload, as
    // a script update is, ends that run and opens another part-way), and saved with the record as they are seen, so a
    // reload loses none (operator, 2026-12-27: a whole dungeon watched and three waves kept).
    const spawnLog = { key: null, mons: [], waves: {} };
    const spawnKey = run => (run ? `${run.zone}|${run.battleId}` : null);
    const spawnSave = () => { if (state.record && state.ready) state.record.queue("meta", { key: "spawnOpen", value: spawnLog.key ? { key: spawnLog.key, mons: spawnLog.mons, waves: spawnLog.waves, at: serverNow() } : null }); };
    function spawnRestore(saved) {
        if (!isObj(saved) || !saved.key || !Array.isArray(saved.mons) || !isObj(saved.waves) || serverNow() - num(saved.at) > 3 * 3600e3) return;
        spawnLog.key = String(saved.key); spawnLog.mons = saved.mons.map(String); spawnLog.waves = { ...saved.waves };
    }
    // The run in progress as its event will read, for the Enemies tab; null with no wave seen.
    function spawnFields(run, result) {
        const waves = spawnLog.waves, seen = Object.keys(waves).map(Number).sort((x, y) => x - y); if (!seen.length) return null;
        const first = seen[0], last = seen[seen.length - 1], parts = []; for (let w = first; w <= last; w++) parts.push(waves[w] || "");
        return { zone: run.zone, tier: run.tier, battleId: run.battleId, result, gv: ref.version || null, mons: spawnLog.mons.slice(), first, w: parts.join(".") };
    }
    const spawnLive = () => { const run = state.run; if (!run || spawnLog.key !== spawnKey(run)) return null; const f = spawnFields(run, "open"); return f ? { ...f, at: serverNow(), live: true } : null; };
    const spawnStats = { loaded: false, loading: false, runs: [], rev: 0 };
    function noteSpawns(run, wave, monsters) {
        if (!run || !(wave > 0) || !(wave <= 500) || !Array.isArray(monsters)) return;
        // Another run: another dungeon or battle id, or a wave before the last one kept (a run begun again under its id).
        const key = spawnKey(run), kept = Object.keys(spawnLog.waves);
        if (spawnLog.key !== key || (kept.length && wave < Math.max(...kept.map(Number)))) { spawnLog.key = key; spawnLog.mons = []; spawnLog.waves = {}; }
        if (spawnLog.waves[wave]) return;
        let row = ""; for (const u of monsters) { const name = String((u && u.hrid) || "").split("/").pop(); if (!name) continue; let i = spawnLog.mons.indexOf(name); if (i < 0) { if (spawnLog.mons.length >= SPAWN_CHARS.length) continue; i = spawnLog.mons.push(name) - 1; } row += SPAWN_CHARS[i]; }
        if (row) { spawnLog.waves[wave] = row; spawnStats.rev++; spawnSave(); }
    }
    function emitSpawns(run, result) {
        if (spawnLog.key !== spawnKey(run)) return; const fields = spawnFields(run, result); spawnLog.key = null; spawnLog.mons = []; spawnLog.waves = {}; spawnSave();
        if (fields) emit("spawns", fields, "new_battle", run.endAt);
    }
    // A spawns event back as { wave: [monster, ...] }.
    function spawnWaves(ev) {
        const out = {}; if (!ev || typeof ev.w !== "string" || !Array.isArray(ev.mons)) return out;
        const first = num(ev.first) || 1; ev.w.split(".").forEach((row, i) => { if (row) out[first + i] = [...row].map(c => ev.mons[SPAWN_CHARS.indexOf(c)]).filter(Boolean); });
        return out;
    }
    function loadSpawns(done) {
        if (spawnStats.loaded || spawnStats.loading || !state.record) return; spawnStats.loading = true;
        state.record.getAll("events", "kind", IDBKeyRange.only("spawns")).then(list => { spawnStats.runs = Array.isArray(list) ? list : []; spawnStats.loaded = true; spawnStats.loading = false; spawnStats.rev++; if (done) done(); }, () => { spawnStats.loading = false; });
    }
    function openRun(zone, tier, battleId, startAt, party, partial, src) {
        const d = ref.dungeons[zone] || {};
        const run = { id: `${shortAction(zone)}:${startAt}`, zone, tier: num(tier), battleId, startAt, endAt: null, result: "open", waves: 0, maxWaves: d.maxWaves || null, party: party || [], keysUsed: null, chests: [], deaths: null, deathsAtStart: null, deathsTotal: null, xpBySkill: null, consumes: [], source: "live", clock: clock.known ? "local+offset" : "local", partial: !!partial, xpStart: xpSnapshot() };
        state.run = run; saveRun(run);
        emit("start", { runId: run.id, zone, tier: run.tier, battleId, party: run.party, partial: !!partial }, src, startAt);
        return run;
    }
    function closeRun(result, fields, src, at) {
        const run = state.run; if (!run) return null;
        run.endAt = at || serverNow(); run.result = result; Object.assign(run, fields || {});
        run.durationMs = run.endAt - run.startAt;
        // A run the script joined at its very end (restarted mid-run, no battle seen) has no XP to report, not zero.
        // Combat skills only (operator, 2026-12-26: combat XP and crafting XP are never combined): the difference of two
        // lifetime totals also holds whatever was crafted while the run stood open.
        run.xpBySkill = run.partial && !run.battles ? null : Object.fromEntries(Object.entries(xpDelta(run.xpStart || {}, state.lifetimeXp)).filter(([k]) => !ref.skills[k] || ref.skills[k].combat));
        run.noBattleSeen = !run.battles;
        run.deaths = run.deathsTotal != null && run.deathsAtStart != null ? Math.max(0, run.deathsTotal - run.deathsAtStart) : null;
        delete run.xpStart;
        saveRun(run); state.run = null;
        meterRunEnded(run, result);
        try { emitSpawns(run, result); } catch (error) { warn("spawns", error); }
        emit(result, { runId: run.id, zone: run.zone, tier: run.tier, battleId: run.battleId, waves: run.waves, durationMs: run.durationMs, chests: run.chests, keysCharged: run.keysUsed, keyCost: run.keyCost || null, noBattleSeen: !run.battles, xpEnd: xpSnapshot(), xpBySkill: run.xpBySkill, deaths: run.deaths, deathsTotal: run.deathsTotal, partial: run.partial }, src, run.endAt);
        return run;
    }

    // Each player's class for the trial card sort: 1 stab, 2 slash, 3 smash, 4 ranged, 5 water, 6 nature, 7 fire (the
    // combat style and damage type the battle message carries for everyone in the fight; the weapon itself is not
    // sent, so a mace, a flail and a bulwark are all "smash").
    function noteClasses(m) {
        const out = {};
        for (const u of (m && m.players) || []) {
            const cs = (u.combatDetails && u.combatDetails.combatStats) || {}, st = String((cs.combatStyleHrids || [])[0] || "").split("/").pop(), d = String(cs.damageType || "").split("/").pop();
            const name = u.name || (u.character && u.character.name); if (!name) continue;
            out[name] = st === "stab" ? 1 : st === "slash" ? 2 : st === "smash" ? 3 : st === "ranged" ? 4 : st === "magic" ? (d === "water" ? 5 : d === "nature" ? 6 : d === "fire" ? 7 : 8) : 9;
        }
        state.classOf = out;
    }
    // The guild trial (operator's message dump, 2026-11-24): new_guild_battle lists the 60 players by name with no
    // combat details, and guild_battle_updated says which ability each one is using, by their place in that list.
    // So a trial player's class is read from what they cast: every damaging ability seen is one vote for its combat
    // style (and, for magic, its damage type); the class is the one with the most votes. Buffs, auras and heals
    // carry no damage type and do not vote; a player who has only auto attacked so far has no class yet.
    function noteTrialPlayers(m) {
        state.trialNames = ((m && m.players) || []).map(u => (u && (u.name || (u.character && u.character.name))) || null);
        if (!state.trialVotes) state.trialVotes = {};
    }
    function noteTrialCasts(m) {
        const names = state.trialNames; if (!names || !m || !m.pMap) return;
        for (const [i, u] of Object.entries(m.pMap)) {
            const name = names[i], info = u && u.abilityHrid && ref.abilities && ref.abilities[u.abilityHrid] && ref.abilities[u.abilityHrid].meter;
            if (!name || !info || !info.dtype) continue;
            const st = String(info.style || "").split("/").pop(), d = String(info.dtype).split("/").pop();
            const rank = st === "stab" ? 1 : st === "slash" ? 2 : st === "smash" ? 3 : st === "ranged" ? 4 : st === "magic" ? (d === "water" ? 5 : d === "nature" ? 6 : d === "fire" ? 7 : 0) : 0;
            if (!rank) continue;
            const v = state.trialVotes[name] || (state.trialVotes[name] = {}); v[rank] = (v[rank] || 0) + 1;
        }
    }
    // A player's class: from their own combat details when a battle message carried them, else from their casts.
    function classRank(name) {
        const exact = state.classOf && state.classOf[name]; if (exact && exact < 8) return exact;
        const v = state.trialVotes && state.trialVotes[name]; if (!v) return 0;
        let best = 0, top = 0; for (const [r, n] of Object.entries(v)) if (n > top) { top = n; best = Number(r); }
        return best;
    }
    function onNewBattle(m) {
        const battleId = m.battleId, wave = num(m.wave);
        if (state.lastBattle && state.lastBattle.battleId === battleId && state.lastBattle.wave === wave) return; // duplicate roster send
        const prev = state.lastBattle; state.lastBattle = { battleId, wave };
        const players = Array.isArray(m.players) ? m.players : [];
        const self = players.find(p => p && p.character && String(p.character.id) === state.characterId) || null;
        state.battleItems = new Set((self && self.combatConsumables || []).map(c => c.itemHrid).filter(Boolean));
        // 0.2.49: a battle with no wave is a planet's (a dungeon's first wave is 1). With the group stopped mid-run the
        // run was still open, so the open run named the dungeon and every solo fight after it closed one run as
        // "ended early" and opened another (operator's report, 2026-12-22, replayed on the test page).
        const zone = wave === 0 ? null : currentDungeonZone();
        if (!zone) { if (state.run) closeRun("stop", { reason: "left dungeon" }, "new_battle"); return; }
        const party = players.map(p => p.character && p.character.name).filter(Boolean);
        const tier = currentTier();
        const at = serverNow();
        if (wave <= 1) {
            if (state.run) {
                if (state.run.battleId === battleId) closeRun("fail", { waveReached: state.run.waves }, "new_battle", at);
                else closeRun("stop", { reason: "new run began without a clear being seen", waveReached: state.run.waves }, "new_battle", at);
            }
            openRun(zone, tier, battleId, at, party, false, "new_battle");
        } else if (!state.run || state.run.battleId !== battleId) {
            if (state.run) closeRun("stop", { reason: "battle id changed mid run" }, "new_battle", at);
            openRun(zone, tier, battleId, at, party, true, "new_battle");
        }
        const run = state.run;
        noteSpawns(run, wave, m.monsters);
        if (run) { run.battles = (run.battles || 0) + 1; run.waves = Math.max(run.waves, wave); if (self) { const d = num(self.deathCount); if (run.deathsAtStart == null) run.deathsAtStart = d; run.deathsTotal = d; } if (prev && prev.battleId === battleId && wave > 1) saveRun(run); }
    }

    // The current combat action from the queue (actions_updated / action_completed keep it current).
    const queue = { actions: new Map() };
    function applyActions(rows) { if (!Array.isArray(rows)) return; for (const a of rows) if (isObj(a) && a.id != null) { if (a.isDone) queue.actions.delete(a.id); else queue.actions.set(a.id, a); } }
    function currentAction() { let best = null; for (const a of queue.actions.values()) if (a.actionHrid && a.actionHrid.startsWith("/actions/combat/")) { if (!best || num(a.ordinal) < num(best.ordinal)) best = a; } return best; }
    // A dungeon action anywhere in the queue is the one being fought (2026-12-02): a planet kept queued behind it, as
    // the operator always has, is not, whatever the order says.
    function currentDungeonAction() { for (const a of queue.actions.values()) if (a.actionHrid && ref.dungeons[a.actionHrid]) return a; return null; }
    // The planet being fought: the combat action in front that is not a dungeon.
    function currentPlanetAction() { let best = null; for (const a of queue.actions.values()) if (a.actionHrid && a.actionHrid.startsWith("/actions/combat/") && !ref.dungeons[a.actionHrid]) { if (!best || num(a.ordinal) < num(best.ordinal)) best = a; } return best; }
    function currentDungeonZone() { const a = currentDungeonAction() || currentAction(); if (a && ref.dungeons[a.actionHrid]) return a.actionHrid; if (state.run) return state.run.zone; return null; }
    function currentTier() { const a = currentDungeonAction() || currentAction(); return a ? num(a.difficultyTier) : (state.run ? state.run.tier : 0); }

    function onActionCompleted(m) {
        const a = m.endCharacterAction || {};
        const at = parseServerTime(a.updatedAt) || serverNow();
        const xpDeltas = applySkills(m.endCharacterSkills);
        if (Object.keys(xpDeltas).length) xpTick(xpDeltas, at);
        const diffs = applyRows(m.endCharacterItems, false);
        if (a.id != null) { if (a.isDone) queue.actions.delete(a.id); else queue.actions.set(a.id, a); }
        if (a.isDone) meterOnActions([a]);
        if (ref.keyActions[a.actionHrid]) return onKeyCraft(m, a, diffs, at);
        if (ref.dungeons[a.actionHrid]) {
            const d = ref.dungeons[a.actionHrid]; const wave = num(a.wave);
            if (state.run && wave > state.run.waves) { state.run.waves = wave; }
            const chestDiffs = diffs.filter(x => x.delta > 0 && ref.chestItems[x.item] && ref.chestItems[x.item].zone === a.actionHrid);
            const keyDiffs = diffs.filter(x => x.delta < 0 && x.item === d.keyItem);
            const cleared = wave >= d.maxWaves || chestDiffs.length > 0;
            if (cleared) {
                const chests = chestDiffs.map(x => ({ item: x.item, qty: x.delta }));
                const keysCharged = keyDiffs.reduce((s, x) => s + -x.delta, 0) || null;
                let keyCost = null;
                if (keysCharged) { const k = keyLotTake(d.keyItem, keysCharged); keyCost = { unitCost: k.unitCost, basis: k.basis }; }
                if (!state.run) openRun(a.actionHrid, a.difficultyTier, state.lastBattle && state.lastBattle.battleId, at, [], true, "action_completed");
                // A clear means every wave was fought, whether or not the script saw them (it may have started mid-run).
                state.run.waves = Math.max(state.run.waves, wave, num(d.maxWaves));
                closeRun("clear", { chests, keysUsed: keysCharged, keyCost, serverEnd: parseServerTime(a.updatedAt) ? at : null }, "action_completed", at);
                if (chestDiffs.length === 0) review("clear seen by wave count but no chest row in the message", { zone: a.actionHrid, wave, diffs }, "action_completed");
            } else if (a.isDone && state.run) {
                closeRun("stop", { reason: "action done before the last wave", waveReached: wave }, "action_completed", at);
            }
            if (diffs.length) onInventoryDiffs(diffs, "action_completed", m);
            return;
        }
        if (diffs.length) onInventoryDiffs(diffs, "action_completed", m);
        if (Object.keys(xpDeltas).length) noteSkillingXp(xpDeltas, a.actionHrid, at);
    }

    function noteSkillingXp(deltas, actionHrid, at) { for (const l of listeners) { try { l({ kind: "xp-tick", deltas, actionHrid, at }); } catch (_e) { /* quiet */ } } }

    // ---------------------------------------------------------------------------------------------------------------
    // Key crafting
    // ---------------------------------------------------------------------------------------------------------------
    const craftCursor = new Map(); // action id -> currentCount
    function onKeyCraft(m, a, diffs, at) {
        const recipe = ref.keyActions[a.actionHrid];
        const prevCount = craftCursor.get(a.id); craftCursor.set(a.id, num(a.currentCount));
        const crafts = prevCount != null ? Math.max(0, num(a.currentCount) - prevCount) : null;
        const outputs = diffs.filter(x => x.delta > 0 && recipe.outputs.some(o => o.item === x.item)).map(x => ({ item: x.item, qty: x.delta }));
        const inputItems = new Set(recipe.inputs.map(i => i.item));
        const inputs = diffs.filter(x => x.delta < 0 && inputItems.has(x.item) && x.item !== "/items/coin").map(x => ({ item: x.item, qty: -x.delta, unitCost: null }));
        const coinRow = diffs.find(x => x.item === "/items/coin" && x.delta < 0);
        const coinsPaid = coinRow ? -coinRow.delta : 0;
        const teas = diffs.filter(x => x.delta < 0 && isConsumable(x.item)).map(x => ({ item: x.item, qty: -x.delta }));
        if (!outputs.length) { if (diffs.length) onInventoryDiffs(diffs, "action_completed", m); return review("key craft message without a key output row", { action: a.actionHrid, crafts, diffs }, "action_completed"); }
        let cost = coinsPaid, unknown = false;
        for (const i of inputs) { const t = ledgerTake(i.item, i.qty); i.unitCost = t.avg; i.covered = t.covered; if (t.covered < i.qty) unknown = true; if (t.avg != null) cost += t.avg * t.covered; }
        for (const t of teas) { const k = ledgerTake(t.item, t.qty); t.unitCost = k.avg; t.covered = k.covered; if (k.avg != null) cost += k.avg * k.covered; if (k.covered < t.qty) unknown = true; }
        const keyQty = outputs.reduce((s, o) => s + o.qty, 0);
        const unitCost = unknown ? null : cost / keyQty;
        const ev = emit("craft", { action: a.actionHrid, crafts, inputs, coins: coinsPaid, outputs, teas, unitCost, knownCost: cost, basis: unknown ? "partly unknown" : "materials+coins" }, "action_completed", at);
        for (const o of outputs) { if (unitCost != null) { keyLotAdd(o.item, o.qty, unitCost, "craft", ev.id); const e = keyAverages.get(o.item) || { qty: 0, cost: 0 }; e.qty += o.qty; e.cost += o.qty * unitCost; keyAverages.set(o.item, e); } else keyLotAdd(o.item, o.qty, 0, "unknown", ev.id); }
        if (unknown) review("key craft used materials with no recorded purchase price", { craftId: ev.id, inputs }, "action_completed");
        // The rows that were not inputs/outputs/teas still need the ordinary treatment (e.g. nothing, usually).
        const handled = new Set([...outputs.map(o => o.item), ...inputs.map(i => i.item), "/items/coin", ...teas.map(t => t.item)]);
        const rest = diffs.filter(x => !handled.has(x.item)); if (rest.length) onInventoryDiffs(rest, "action_completed", m);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Inventory-driven events: consumes in battle, instant buys, dungeon shop redemptions
    // ---------------------------------------------------------------------------------------------------------------
    function onInventoryDiffs(diffs, src, m) {
        const now = serverNow();
        // 1. Rows that belong to an outgoing instant order. The order itself is recorded from its listing row (the game
        //    reports an instant order as a filled listing in market_listings_updated, with price and tax); these rows
        //    only have to stay out of the consume and redeem detectors below.
        state.pendingOrders = state.pendingOrders.filter(o => now - o.at < 15000);
        const ordered = new Set();
        for (const order of state.pendingOrders) { const row = diffs.find(x => x.item === order.item && x.level === order.level && (order.isSell ? x.delta < 0 : x.delta > 0)); if (row) ordered.add(row); }
        if (ordered.size) { diffs = diffs.filter(x => !ordered.has(x) && x.item !== "/items/coin"); if (!diffs.length) return; }
        // 2. Consumables used in battle (authoritative count change of a slotted consumable while fighting).
        const inBattle = !!state.run || !!(state.lastBattle);
        for (const x of diffs) {
            if (x.delta < 0 && state.battleItems.has(x.item) && inBattle && src === "items_updated") {
                const qty = -x.delta; const t = ledgerTake(x.item, qty);
                const unitCost = t.covered === qty ? t.avg : null;
                emit("consume", { item: x.item, qty, unitCost, covered: t.covered, runId: state.run ? state.run.id : null }, src);
                if (state.run) { state.run.consumes.push({ item: x.item, qty, unitCost }); saveRun(state.run); }
            }
        }
        // 3. Dungeon shop redemption: a token (untradable, "_token") down and another item up in the same message.
        const tokenDown = diffs.filter(x => x.delta < 0 && /_token$/.test(x.item));
        const gained = diffs.filter(x => x.delta > 0 && x.item !== "/items/coin");
        if (tokenDown.length === 1 && gained.length === 1 && src === "items_updated") emit("redeem", { token: tokenDown[0].item, qty: -tokenDown[0].delta, item: gained[0].item, itemQty: gained[0].delta, bid: bidOf(gained[0].item) }, src);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Market listings (your orders)
    // ---------------------------------------------------------------------------------------------------------------
    // The login's list is every order the player has: one missing from it was claimed or cancelled while the script
    // was not watching (Xtreme, 2026-12-08: two lumber buy orders kept as open, 151,000 "on order" each and 1.26b
    // added to the crafting budget), so it leaves the saved list.
    function seedListings(rows) {
        if (!Array.isArray(rows)) return;
        const ids = new Set(); for (const l of rows) if (isObj(l) && l.id != null) { ids.add(l.id); state.listings.set(l.id, snapshotListing(l)); }
        for (const id of [...state.listings.keys()]) if (!ids.has(id)) state.listings.delete(id);
    }
    const snapshotListing = l => ({ id: l.id, itemHrid: l.itemHrid, level: num(l.enhancementLevel), isSell: !!l.isSell, price: num(l.price), orderQuantity: num(l.orderQuantity), filledQuantity: num(l.filledQuantity), taxTaken: num(l.taxTaken), unclaimedCoinCount: num(l.unclaimedCoinCount), unclaimedItemCount: num(l.unclaimedItemCount), status: l.status, createdTimestamp: l.createdTimestamp });
    function onListings(m) {
        const rows = Array.isArray(m.endMarketListings) ? m.endMarketListings : [];
        for (const l of rows) {
            if (!isObj(l) || l.id == null) continue;
            const next = snapshotListing(l); const prev = state.listings.get(l.id);
            state.listings.set(l.id, next);
            const prevFilled = prev ? prev.filledQuantity : (parseServerTime(l.createdTimestamp) >= (state.meta.recordStart || 0) ? 0 : null);
            if (prevFilled == null) { if (next.filledQuantity > 0) review("listing seen for the first time with fills already on it", { listing: next }, "market_listings_updated"); continue; }
            const dFill = next.filledQuantity - prevFilled;
            if (dFill <= 0) continue;
            const at = serverNow();
            const instant = state.pendingOrders.some(o => o.item === next.itemHrid && o.level === next.level && o.isSell === next.isSell && o.qty === next.orderQuantity && at - o.at < 15000);
            if (next.isSell) {
                const gross = dFill * next.price; const tax = next.taxTaken - (prev ? prev.taxTaken : 0);
                emit("sell", { listingId: next.id, item: next.itemHrid, level: next.level, qty: dFill, unitPrice: next.price, gross, tax: tax >= 0 ? tax : null, net: tax >= 0 ? gross - tax : null, instant }, "market_listings_updated", at);
            } else {
                const total = dFill * next.price;
                emit("buy", { listingId: next.id, item: next.itemHrid, level: next.level, qty: dFill, unitPrice: next.price, coins: total, instant }, "market_listings_updated", at);
                ledgerAdd(next.itemHrid, dFill, next.price); if (ref.keyItems.has(next.itemHrid)) keyLotAdd(next.itemHrid, dFill, next.price, "bought", null);
            }
        }
        const diffs = applyRows(m.endCharacterItems, false);
        if (diffs.length) onInventoryDiffs(diffs, "market_listings_updated", m);
    }
    function onOutgoing(text) {
        let m; try { m = JSON.parse(text); } catch (_e) { return; }
        if (!isObj(m) || m.type !== "post_market_order") return;
        state.counts.frames++;
        retainFrame("post_market_order", m, "out");
        const d = m.postMarketOrderData || {};
        if (d.isInstantOrder) state.pendingOrders.push({ item: d.itemHrid, level: num(d.enhancementLevel), qty: num(d.quantity), isSell: !!d.isSell, at: serverNow() });
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Chest openings
    // ---------------------------------------------------------------------------------------------------------------
    function onLootOpened(m) {
        const opened = m.openedItem || {}; const chest = opened.itemHrid; const count = num(opened.count) || 1;
        const gains = new Map();
        for (const g of (Array.isArray(m.gainedItems) ? m.gainedItems : [])) { if (!isObj(g) || !g.itemHrid) continue; const k = `${g.itemHrid}::${num(g.enhancementLevel)}`; const e = gains.get(k) || { item: g.itemHrid, level: num(g.enhancementLevel), qty: 0 }; e.qty += num(g.count); gains.set(k, e); }
        const key = ref.chestItems[chest] ? ref.chestItems[chest].key : null;
        const at = serverNow();
        const finish = () => {
            // A dungeon token has no market price: it is worth the best bid per token among the shop items it buys,
            // recorded here so the opening keeps the value it had when the chest was opened.
            const tokenBid = hrid => { let best = null; for (const e of (ref.tokenShop[hrid] || [])) { const b = bidOf(e.item); if (!(b > 0) || !(e.tokens > 0)) continue; const per = b * (e.count || 1) / e.tokens; if (!best || per > best.tokenBid) best = { tokenBid: per, via: e.item }; } return best; };
            const list = [...gains.values()].map(g => isCounted(g.item) ? { ...g, bid: null, ask: null, counted: true } : ref.tokenShop[g.item] ? { ...g, bid: null, ask: null, ...(tokenBid(g.item) || {}) } : { ...g, bid: g.item === "/items/coin" ? 1 : bidOf(g.item), ask: g.item === "/items/coin" ? 1 : askOf(g.item) });
            const coinsGained = list.filter(g => g.item === "/items/coin").reduce((s, g) => s + g.qty, 0);
            const valueBid = list.filter(g => g.item !== "/items/coin" && !g.counted).reduce((s, g) => s + (g.bid ? g.bid * g.qty : 0), 0);
            const valueTokens = list.reduce((s, g) => s + (g.tokenBid ? g.tokenBid * g.qty : 0), 0);
            const unpriced = list.filter(g => g.item !== "/items/coin" && !g.counted && !g.bid && !g.tokenBid).map(g => g.item);
            emit("open", { chest, count, keyItem: key, zone: ref.chestItems[chest] ? ref.chestItems[chest].zone : null, gains: list, coinsGained, valueBid, valueTokens, unpriced, pricesAt: prices.at || null, keyCost: key ? keyLotTake(key, count) : null }, "loot_opened", at);
            for (const g of list) if (ref.keyItems.has(g.item)) keyLotAdd(g.item, g.qty, 0, "dropped", null);
        };
        fetchPrices(false).then(finish, finish);
        const diffs = applyRows(m.endCharacterItems, false); if (diffs.length) onInventoryDiffs(diffs, "loot_opened", m);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Party chat ledger. Confirmed 2026-11-01: partyKeyCount once per run start (one per clear, same second as the next
    // new_battle), partyWaveFailed {wave} then a fresh partyKeyCount, partyBattleEnded on a cancel, partyBattleStarted
    // + partyKeyCount on a restart. The login history holds the newest 100 party messages.
    // ---------------------------------------------------------------------------------------------------------------
    // Party consumables (operator, 2026-11-23): every new_battle carries each player's combatConsumables with the
    // count they hold (read in the 2026-11-23 capture: all five players, every wave). Per player and item: the count
    // now and how many were used since first seen on this page, for a time-left estimate. Kept per browser across a reload; a
    // slot that changes item starts over, a restock does not count as use, and a 5-minute gap starts everyone over
    // (time out of combat would dilute the rate).
    function trackPartyCons(m) {
        const at = serverNow();
        // Kept across a reload (operator, 2026-11-23: every reload emptied the times for ten minutes): the newest
        // state is saved per browser and taken up again when it is this character's and under five minutes old.
        if (!state.partyCons) { try { const v = JSON.parse(localStorage.getItem("mds-partycons-v1") || "null"); if (v && v.who === state.characterName && v.cons && typeof v.cons === "object") { state.partyCons = v.cons; state.partyConsAt = Number(v.at) || 0; } } catch (_e) { /* start fresh */ } }
        if (!state.partyCons || at - (state.partyConsAt || 0) > 300e3) state.partyCons = {};
        state.partyConsAt = at;
        const seen = new Set();
        for (const p of (m && m.players) || []) {
            const name = p && (p.name || (p.character && p.character.name)); if (!name) continue; seen.add(name);
            const rec = state.partyCons[name] || (state.partyCons[name] = {}), now = {}, where = {};
            // Slots: the list is food 1-3 then drink 1-3 when it has all six places (an empty slot is a null);
            // a shorter list is numbered in order within food and within drink.
            const list = p.combatConsumables || [], six = list.length === 6, seq = { food: 0, drink: 0 };
            list.forEach((c, i) => {
                if (!c || !c.itemHrid) return;
                const kind = ref.items[c.itemHrid] && ref.items[c.itemHrid].category === "/item_categories/drink" ? "drink" : "food";
                now[c.itemHrid] = num(c.count); where[c.itemHrid] = { kind, slot: six ? (i < 3 ? i : i - 3) : seq[kind] }; seq[kind]++;
            });
            for (const k of Object.keys(rec)) if (!(k in now)) delete rec[k];
            // 0.2.37 (operator, 2026-12-06): a fall counts as use only up to what the cooldown allows since the last
            // wave start. A teammate's count can bounce after a restock (a wave start with the new stack, then one
            // still carrying the old count, then the new one again): the fall counted ~5,000 star fruit yogurt as
            // eaten in 28 minutes and the rise back as a restock. Anything past the cap is a stock change, like a rise.
            for (const [item, count] of Object.entries(now)) { let r = rec[item]; if (!r) r = rec[item] = { t0: at, used: 0, count, t: at }; else { if (count < r.count) { const drop = r.count - count, cd = (ref.items[item] && ref.items[item].cdMs) || 0; r.used += cd > 0 ? Math.min(drop, Math.floor(Math.max(0, at - r.t) / cd) + 1) : drop; } r.count = count; r.t = at; } r.kind = where[item].kind; r.slot = where[item].slot; }
        }
        for (const k of Object.keys(state.partyCons)) if (!seen.has(k)) delete state.partyCons[k];
        try { localStorage.setItem("mds-partycons-v1", JSON.stringify({ at, who: state.characterName, cons: state.partyCons })); } catch (_e) { /* fine */ }
    }
    // Party XP/hr (operator, 2026-11-23: shown in the damage meter so the Combat Sim Helper's bars above the cards can
    // go). Every new_battle carries each player's experience gained this session by skill (totalSkillExperienceMap).
    // The rate is what was gained since this page first saw the player over the time since, read at wave starts; a
    // session first seen with nothing earned starts its clock at the first wave that shows experience (the helper's
    // rule). Kept per browser across a reload; a total that drops (a new session) or a 5-minute gap starts over.
    // The change log (0.2.12, operator 2026-11-23): gear, abilities, triggers, food and drinks can only change with
    // combat stopped, so each new battle id is compared with what that player carried at the last one, and every
    // difference is recorded with its time. The battle shows each player's abilities and consumables; our own
    // equipment and triggers come from our own messages. Another player's equipment is not sent, only their gear
    // stats (combatStats), so for them a changed stat is recorded instead -- leaving out any stat a buff running at
    // either moment acts on (in a capture of 67 waves the only stats that moved were ones with such a buff).
    const LOADOUT_KEY = "mds-loadouts-v1";
    // Our own tasks (0.2.36): the login carries the task list (characterQuests) and a changed task comes as
    // endCharacterQuests, so our own task monsters are known and need no reading. A task counts while it is in
    // progress; one finished and not yet claimed is left to the crits (it is not known here whether the badge still
    // counts on it). Before the list has been seen (taskOn null) nothing is known.
    const quests = new Map();
    let taskOn = null, taskMaybe = new Set();
    function noteQuests(list, whole) {
        if (!Array.isArray(list)) return;
        if (whole) quests.clear();
        for (const q of list) { if (!q || q.id == null) continue; if (q.status === "/quest_status/claimed" || q.status === "/quest_status/discarded") quests.delete(q.id); else quests.set(q.id, q); }
        taskOn = new Set(); taskMaybe = new Set();
        for (const q of quests.values()) if (q.monsterHrid) (q.status === "/quest_status/in_progress" ? taskOn : taskMaybe).add(q.monsterHrid);
    }
    const taskKnown = (name, hrid) => (!taskOn || !name || name !== state.characterName ? -1 : taskOn.has(hrid) ? 1 : taskMaybe.has(hrid) ? -1 : 0);
    // Another player's task monsters, as the crits gave them: kept by name for a week, so a reload does not start the
    // reading over.
    const TASKS_KEY = "mds-tasks-v1";
    let tasksSaved = null;
    function tasksAll() {
        if (tasksSaved) return tasksSaved;
        try { tasksSaved = JSON.parse(localStorage.getItem(TASKS_KEY) || "{}") || {}; } catch (_e) { tasksSaved = {}; }
        const old = Date.now() - 7 * 864e5;
        for (const [n, o] of Object.entries(tasksSaved)) { for (const [h, at] of Object.entries(o || {})) if (!(at > old)) delete o[h]; if (!o || !Object.keys(o).length) delete tasksSaved[n]; }
        return tasksSaved;
    }
    function noteTask(name, hrid, isTask) {
        const all = tasksAll(), o = all[name];
        if (isTask) (all[name] || (all[name] = {}))[hrid] = Date.now(); else if (o && o[hrid]) { delete o[hrid]; if (!Object.keys(o).length) delete all[name]; } else return;
        try { localStorage.setItem(TASKS_KEY, JSON.stringify(all)); } catch (_e) { /* kept for this page */ }
    }
    // Worn task badges (0.2.36, operator 2026-12-03: "stats should have access to party profiles"). A profile the game
    // sends (profile_shared: opened by hand, or by the helper collecting the party) carries every worn item with its
    // enhancement level, so the badge of the Task Badge row is the one the player wears, not a reading of its value.
    // Kept per browser by name, the newest 60. Our own comes from our own equipment.
    const BADGE_KEY = "mds-badges-v1", isBadge = h => /_task_badge$/.test(String(h || ""));
    let badgeMap = null;
    const badgesAll = () => { if (!badgeMap) { try { badgeMap = JSON.parse(localStorage.getItem(BADGE_KEY) || "{}") || {}; } catch (_e) { badgeMap = {}; } } return badgeMap; };
    function noteProfileBadge(m) {
        const p = (m && m.profile) || {}, name = (p.sharableCharacter || {}).name, worn = p.wearableItemMap;
        if (!name || !worn || typeof worn !== "object" || !Object.keys(worn).length) return; // a profile with its equipment hidden says nothing
        const it = Object.values(worn).find(r => r && isBadge(r.itemHrid)), all = badgesAll();
        all[name] = { item: it ? it.itemHrid : null, lvl: it ? Number(it.enhancementLevel) || 0 : 0, at: serverNow() };
        const names = Object.keys(all); if (names.length > 60) for (const n of names.sort((a, b) => all[a].at - all[b].at).slice(0, names.length - 60)) delete all[n];
        try { localStorage.setItem(BADGE_KEY, JSON.stringify(all)); } catch (_e) { /* kept for this page */ }
    }
    // Combat level on a profile's Skills tab (operator, 2026-12-08: "displays calculated CL on player profiles ... the open
    // square on the skills tab", two decimals). The game's formula on the profile's own skill levels; checked against the
    // combatLevel the game sends on five recorded profiles, all equal. Drawn as one more square in the skill grid.
    // The square's icon, drawn the way the game's skill icons are (flat fills, the same shape again in white to lighten
    // it, off-white shine, no outlines): a gold star for the level with a sword across it for combat.
    const CL_ICON = '<svg viewBox="0 0 40 40" fill="none" width="100%" height="100%" aria-hidden="true">'
        + '<path d="m20 1.5 5.4 11 12.1 1.8-8.8 8.5 2.1 12.1L20 29.2 9.2 34.9l2.1-12.1-8.8-8.5 12.1-1.8L20 1.5Z" fill="#FAA21E"/>'
        + '<path d="m20 1.5 5.4 11 12.1 1.8-8.8 8.5 2.1 12.1L20 29.2 9.2 34.9l2.1-12.1-8.8-8.5 12.1-1.8L20 1.5Z" fill="#fff" fill-opacity=".2"/>'
        + '<path d="M17.3 9.3c.8-1.6 1.6-3 2.7-4.8" stroke="#FEFEFE" stroke-width="1.8" stroke-linecap="round"/>'
        + '<path d="M11.6 26.4 28 10l4-1.5-1.5 4-16.4 16.4-2.5-2.5Z" fill="#898989"/>'
        + '<path d="M11.6 26.4 28 10l4-1.5-1.5 4-16.4 16.4-2.5-2.5Z" fill="#fff" fill-opacity=".8"/>'
        + '<path d="m9 24.8 6.2 6.2" stroke="#D0333D" stroke-width="2.6" stroke-linecap="round"/>'
        + '<path d="m12.3 28.7-4.4 4.4" stroke="#D0333D" stroke-width="2.4" stroke-linecap="round"/>'
        + '<circle cx="6.9" cy="34.1" r="1.9" fill="#D0333D"/><circle cx="6.9" cy="34.1" r="1.9" fill="#fff" fill-opacity=".3"/></svg>';
    let profileCl = null;
    function noteProfileCl(m) {
        const p = (m && m.profile) || {}, name = (p.sharableCharacter || {}).name, lv = {};
        for (const s of p.characterSkills || []) if (s && s.skillHrid) lv[String(s.skillHrid).split("/").pop()] = Number(s.level) || 0;
        if (!name || !("stamina" in lv)) return;
        const g = k => lv[k] || 0, style = Math.max(g("melee"), g("ranged"), g("magic"));
        profileCl = { name, cl: 0.1 * (g("stamina") + g("intelligence") + g("attack") + g("defense") + style) + 0.5 * Math.max(g("attack"), g("defense"), style) };
        clWatch();
    }
    // Watches the page only while a profile window is coming or open: stops once it closes, or 15 s after a profile that
    // never opened one (the Helper collecting the party, an officer check that closed it), so battles are not watched.
    let clObserver = null, clQueued = false, clSeen = false, clSince = 0;
    function clStop() { if (clObserver) { clObserver.disconnect(); clObserver = null; } }
    function clWatch() {
        clSeen = false; clSince = Date.now();
        clDraw();
        if (clObserver || typeof MutationObserver !== "function" || !document.body) return;
        clObserver = new MutationObserver(() => { if (clQueued) return; clQueued = true; Promise.resolve().then(() => { clQueued = false; try { clDraw(); } catch (error) { warn("profile combat level", error); } }); });
        clObserver.observe(document.body, { childList: true, subtree: true });
    }
    function clDraw() {
        if (!profileCl) return;
        if (document.querySelector("[class*='SharableProfile_modal']")) clSeen = true;
        else if (clSeen || Date.now() - clSince > 15000) { clStop(); return; }
        for (const grid of document.querySelectorAll("[class*='SharableProfile_skillGrid']")) {
            // The player's name is in the window's header; SharableProfile_name is a house room's or shrine's, and every
            // tab is on the page at once (hidden), so the first of those is a room name.
            const modal = grid.closest("[class*='SharableProfile_modal__']"), nameEl = modal && modal.querySelector("[class*='SharableProfile_header']");
            const text = "Lv." + profileCl.cl.toFixed(2), old = grid.querySelector(".mds-cl");
            if (nameEl && !nameEl.textContent.includes(profileCl.name)) { if (old) old.remove(); continue; } // another player's window
            if (old) { if (old !== grid.lastElementChild) grid.appendChild(old); const v = old.querySelector(".mds-cl-v"); if (v && v.textContent !== text) v.textContent = text; continue; }
            const first = grid.querySelector("[class*='Skill_skill']"); if (!first) continue;
            const levelEl = first.querySelector("[class*='Skill_level']"), iconEl = first.querySelector("[class*='Skill_iconContainer']");
            const tile = document.createElement("div"); tile.className = first.className + " mds-cl";
            tile.title = "Combat level from these skills: 0.1 × (Stamina + Intelligence + Attack + Defense + best of Melee/Ranged/Magic) + 0.5 × best of Attack/Defense/Melee/Ranged/Magic";
            const icon = document.createElement("div"); if (iconEl) icon.className = iconEl.className; else icon.style.cssText = "grid-area:1/1;margin:18%;width:64%;height:64%";
            icon.innerHTML = CL_ICON;
            const v = document.createElement("div"); if (levelEl) v.className = levelEl.className; v.classList.add("mds-cl-v"); v.textContent = text;
            tile.append(icon, v); grid.appendChild(tile);
        }
    }
    function wornBadge(name) {
        if (!name) return null;
        if (name === state.characterName) { for (const r of state.inventory.values()) if (r.itemLocationHrid && r.itemLocationHrid !== INV && r.count > 0 && isBadge(r.itemHrid)) return { item: r.itemHrid, lvl: r.enhancementLevel || 0 }; }
        const b = badgesAll()[name]; return b && b.item ? b : null;
    }
    function loadoutOf(u, me) {
        const cons = u.combatConsumables || [], camel = h => String(h || "").split("/").pop().replace(/_(\w)/g, (_x, c) => c.toUpperCase()).toLowerCase();
        const snap = { dc: Number(((u.combatDetails || {}).combatStats || {}).drinkConcentration) || 0, abilities: (u.combatAbilities || []).filter(a => a && a.abilityHrid).map(a => a.abilityHrid), food: [0, 1, 2].map(i => (cons[i] && cons[i].itemHrid) || null), drink: [3, 4, 5].map(i => (cons[i] && cons[i].itemHrid) || null) };
        if (me) {
            snap.gear = {}; for (const r of state.inventory.values()) if (r.itemLocationHrid && r.itemLocationHrid !== INV && r.count > 0) snap.gear[r.itemLocationHrid] = `${r.itemHrid}::${r.enhancementLevel || 0}`;
            if (state.triggers.ability) snap.trigA = Object.fromEntries(snap.abilities.map(h => [h, JSON.stringify(state.triggers.ability[h] || null)]));
            if (state.triggers.consumable) snap.trigC = Object.fromEntries(snap.food.concat(snap.drink).filter(Boolean).map(h => [h, JSON.stringify(state.triggers.consumable[h] || null)]));
        } else {
            const stats = (u.combatDetails && u.combatDetails.combatStats) || {};
            snap.stats = {}; for (const [k, v] of Object.entries(stats)) if (typeof v === "number") snap.stats[k] = v;
            snap.buffed = [...new Set(Object.values(u.combatBuffMap || {}).filter(b => b && Number(b.duration) > 0).map(b => camel(b.typeHrid)))];
        }
        return snap;
    }
    function loadoutDiff(a, b) {
        const out = [];
        for (const h of b.abilities) if (!a.abilities.includes(h)) out.push({ k: "ability+", to: h });
        for (const h of a.abilities) if (!b.abilities.includes(h)) out.push({ k: "ability-", from: h });
        if (!out.length && a.abilities.join() !== b.abilities.join()) out.push({ k: "order" });
        for (const kind of ["food", "drink"]) for (let i = 0; i < 3; i++) if (a[kind][i] !== b[kind][i]) out.push({ k: kind, slot: i, from: a[kind][i], to: b[kind][i] });
        if (a.gear && b.gear) for (const loc of new Set([...Object.keys(a.gear), ...Object.keys(b.gear)])) if (a.gear[loc] !== b.gear[loc]) out.push({ k: "gear", slot: loc, from: a.gear[loc] || null, to: b.gear[loc] || null });
        for (const t of ["trigA", "trigC"]) if (a[t] && b[t]) for (const h of Object.keys(b[t])) if (h in a[t] && a[t][h] !== b[t][h]) out.push({ k: "trigger", to: h });
        if (a.stats && b.stats) {
            // "damage" acts on stabDamage, "evasion" on stabEvasion, "mpRegen" on mpRegenPer10; wisdom is experience.
            const types = [...(a.buffed || []), ...(b.buffed || [])], touched = k => { const l = k.toLowerCase(); return types.some(t => t && (l.includes(t) || (t === "wisdom" && l.includes("experience")))); };
            const moved = Object.keys(b.stats).filter(k => k in a.stats && !touched(k) && Math.abs(a.stats[k] - b.stats[k]) > 1e-9);
            for (const k of moved.slice(0, 8)) out.push({ k: "stat", stat: k, from: a.stats[k], to: b.stats[k] });
            if (moved.length > 8) out.push({ k: "stats", n: moved.length - 8 });
        }
        return out;
    }
    function trackLoadouts(m) {
        if (!state.characterName || !Array.isArray(m.players)) return;
        if (state.loadoutBattle === m.battleId && Number(m.wave) !== 1) return;
        state.loadoutBattle = m.battleId;
        let saved = {}; try { const v = JSON.parse(localStorage.getItem(LOADOUT_KEY) || "null"); if (v && v.who === state.characterName && v.snaps) saved = v.snaps; } catch (_e) { saved = {}; }
        const at = serverNow(), next = {}, zone = currentDungeonZone() || (currentAction() || {}).actionHrid || null;
        for (const u of m.players) {
            const name = (u.character && u.character.name) || u.name; if (!name) continue;
            const snap = loadoutOf(u, name === state.characterName); next[name] = snap;
            const before = saved[name]; if (!before) continue;
            const items = loadoutDiff(before, snap);
            if (items.length) emit("change", { player: name, items, zone, tier: currentTier(), battleId: m.battleId }, "new_battle", at);
        }
        // Players not in this battle keep their last snapshot, so a member who sits out a run is still compared.
        state.loadoutSnaps = { ...saved, ...next };
        try { localStorage.setItem(LOADOUT_KEY, JSON.stringify({ who: state.characterName, at, snaps: state.loadoutSnaps })); } catch (_e) { /* fine */ }
    }
    function trackPartyXp(m) {
        const at = serverNow();
        if (!state.partyXp) { try { const v = JSON.parse(localStorage.getItem("mds-partyxp-v1") || "null"); if (v && v.who === state.characterName && v.xp && typeof v.xp === "object") { state.partyXp = v.xp; state.partyXpAt = Number(v.at) || 0; } } catch (_e) { /* start fresh */ } }
        if (!state.partyXp || at - (state.partyXpAt || 0) > 300e3) state.partyXp = {};
        state.partyXpAt = at;
        const seen = new Set();
        for (const p of (m && m.players) || []) {
            const name = p && (p.name || (p.character && p.character.name)); if (!name) continue; seen.add(name);
            const map = {}; let total = 0; for (const [k, v] of Object.entries(p.totalSkillExperienceMap || {})) { const n = num(v); if (n > 0) { map[k] = n; total += n; } }
            let r = state.partyXp[name];
            if (!r || total < r.total) r = state.partyXp[name] = { t0: at, base: map, baseTotal: total, t: at, map, total };
            else if (r.baseTotal === 0 && r.total === 0 && total > 0) { r.t0 = at; r.base = map; r.baseTotal = total; }
            r.t = at; r.map = map; r.total = total;
        }
        for (const k of Object.keys(state.partyXp)) if (!seen.has(k)) delete state.partyXp[k];
        try { localStorage.setItem("mds-partyxp-v1", JSON.stringify({ at, who: state.characterName, xp: state.partyXp })); } catch (_e) { /* fine */ }
    }
    function parseKeyCounts(meta) { const out = {}; let s = ""; try { s = typeof meta === "string" ? (JSON.parse(meta).keyCountString || "") : (meta && meta.keyCountString) || ""; } catch (_e) { s = String(meta || ""); } const re = /\[([^[\]-]+?)\s*-\s*([\d,]+)\]/g; let x; while ((x = re.exec(s))) out[x[1].trim()] = num(x[2].replace(/,/g, "")); return out; }
    function onChat(msg, replay) {
        const c = msg && msg.message; if (!isObj(c) || c.chan !== "/chat_channel_types/party" || !c.isSystemMessage) return;
        const at = parseServerTime(c.t) || serverNow();
        const m = String(c.m || "");
        if (/partyKeyCount/.test(m) && (!state.partyKeys || at >= state.partyKeys.at)) state.partyKeys = { at, counts: parseKeyCounts(c.systemMetadata) };
        // 0.2.60: every key-count line this page was sent (the login history and live), for the run times in party chat.
        if (/partyKeyCount/.test(m)) { const lines = state.keyLines || (state.keyLines = []); if (!lines.some(l => l.at === at)) { lines.push({ at, counts: parseKeyCounts(c.systemMetadata) }); lines.sort((a, b) => a.at - b.at); if (lines.length > 400) lines.splice(0, lines.length - 400); } }
        const keys = [`tm:${at}|${m}`]; if (c.id != null) keys.push(`id:${c.id}`);
        if (keys.some(k => state.chatSeen.has(k))) return;
        for (const k of keys) state.chatSeen.add(k);
        if (state.chatSeen.size > 1200) { const old = [...state.chatSeen].slice(0, 400); for (const k of old) state.chatSeen.delete(k); }
        state.lastChatAt = Math.max(state.lastChatAt, at);
        const fields = { m, at, chatId: c.id != null ? c.id : undefined, keyCounts: /partyKeyCount/.test(m) ? parseKeyCounts(c.systemMetadata) : undefined, meta: c.systemMetadata, replay: !!replay };
        emit("chat", fields, "chat_message_received", at);
        if (state.record) { state.record.queue("meta", { key: "chatSeen", value: [...state.chatSeen] }); state.record.queue("meta", { key: "lastChatAt", value: state.lastChatAt }); }
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Login: character, clock, inventory, baseline, offline summary, listings, chat replay
    // ---------------------------------------------------------------------------------------------------------------
    async function onInitCharacter(m) {
        const ch = m.character || {};
        const id = ch.id != null ? String(ch.id) : null;
        if (!id) return warn("init_character_data without a character id");
        const serverTs = parseServerTime(m.currentTimestamp); if (serverTs) { clock.offset = serverTs - Date.now(); clock.known = true; }
        const switched = state.characterId && state.characterId !== id;
        state.characterId = id; state.characterName = ch.name || null;
        // The action queue first: battle messages keep coming while the record opens, and the damage meter and the
        // run tracker read the dungeon from the queue (0.2.1: sessions saved with no place after a reload).
        applyActions(m.characterActions);
        if (!state.record || switched) { const t = performance.now(); await openRecord(id); perfMark("record opened", `${(state.counts.events || 0).toLocaleString()} events, ${fmtInt(Math.round(performance.now() - t))} ms with the database waits`); }
        perfTime("load: login, bag, skills and actions", () => {
        applyRows(m.characterItems, true);
        noteBuffs(m);
        for (const r of (Array.isArray(m.characterSkills) ? m.characterSkills : [])) if (isObj(r) && r.skillHrid && r.skillHrid !== "/skills/total_level") { state.lifetimeXp[r.skillHrid] = num(r.experience); if (r.level != null) state.levels[r.skillHrid] = num(r.level); }
        for (const r of (Array.isArray(m.characterAbilities) ? m.characterAbilities : [])) if (isObj(r) && r.abilityHrid) { state.lifetimeAbilityXp[r.abilityHrid] = num(r.experience); if (r.level != null) state.levels[r.abilityHrid] = num(r.level); }
        xpAbilityStart();
        applyActions(m.characterActions);
        seedListings(m.myMarketListings);
        retainFrame("init_character_data", m, "in");
        });
        // Record start and baseline, once.
        if (!state.meta.recordStart) {
            state.meta.recordStart = serverNow(); state.record.queue("meta", { key: "recordStart", value: state.meta.recordStart });
            { const R = xpRec(); if (!R.startSnap && Object.keys(state.lifetimeXp).length) { R.startSnap = { ...state.lifetimeXp }; delete R.startSnap["/skills/total_level"]; R.startAt = state.meta.recordStart; R.lastTickAt = state.meta.recordStart; xpSave(); info(`XP record start snapshot taken with the record start ${new Date(R.startAt).toISOString()}`); } else info(`XP record start: snapshot ${R.startSnap ? "already present" : "not possible, no skill totals yet"}`); }
            await fetchPrices(true);
            const items = [], keys = [], chests = [];
            for (const r of state.inventory.values()) {
                if (r.itemLocationHrid !== INV || r.enhancementLevel !== 0) continue;
                if (isConsumable(r.itemHrid) || isKeyMaterial(r.itemHrid)) { const a = askOf(r.itemHrid); items.push({ item: r.itemHrid, qty: r.count, unitCost: a, basis: "ask-at-start", kind: isConsumable(r.itemHrid) ? "consumable" : "key material" }); if (a != null) ledgerAdd(r.itemHrid, r.count, a); }
                else if (ref.keyItems.has(r.itemHrid)) { const rp = recipePriceNow(r.itemHrid); const a = rp ? rp.unitCost : askOf(r.itemHrid); const basis = rp ? rp.basis : (a != null ? "ask-at-start" : "unknown"); keys.push({ item: r.itemHrid, qty: r.count, unitCost: a, basis }); keyLotAdd(r.itemHrid, r.count, a == null ? 0 : a, rp ? "recipe" : (a == null ? "unknown" : "ask"), null); }
                else if (ref.chestItems[r.itemHrid]) chests.push({ item: r.itemHrid, qty: r.count });
            }
            emit("baseline", { items, keys, chests, coins: coins(), pricesAt: prices.at || null, priceError: prices.error }, "init_character_data");
            state.record.queue("meta", { key: "ledger", value: ledgerState() });
        }
        perfTime("load: offline summary and chat replay", () => {
        // Offline summary.
        const offItems = Array.isArray(m.offlineItems) ? m.offlineItems : null, offSkills = Array.isArray(m.offlineSkills) ? m.offlineSkills : null;
        // lastOfflineTime is the logout; inactiveTime is the game's inactivity horizon (logout + 72 h), so the window
        // ends at the login or that horizon, whichever came first. A reconnect a few seconds long with no item change
        // is not an offline block (its XP is in the lifetime totals anyway).
        const from = parseServerTime(ch.lastOfflineTime), loginAt = serverTs || serverNow(), horizon = parseServerTime(ch.inactiveTime);
        const to = horizon && horizon < loginAt ? horizon : loginAt;
        if ((offItems && offItems.length) || (offSkills && offSkills.length && from && to - from >= 60000)) {
            // Consumables used while away leave the purchase ledger here, at the average they were bought at.
            const offRows = offItems ? offItems.map(r => { const row = { item: r.itemHrid, level: num(r.enhancementLevel), delta: num(r.offlineCount), raw: r.count }; if (row.delta < 0 && isConsumable(row.item)) { const t = ledgerTake(row.item, -row.delta); row.unitCost = t.covered === -row.delta ? t.avg : null; row.covered = t.covered; } return row; }) : [];
            const offXp = offSkills ? Object.fromEntries(offSkills.filter(r => isObj(r) && r.skillHrid && r.skillHrid !== "/skills/total_level").map(r => [r.skillHrid, num(r.offlineExperience)])) : {};
            if (from && Object.keys(offXp).length) xpOffline(from, to, offXp);
            emit("offline", { from, to, loginAt, horizon, items: offRows, xpBySkill: offXp, keys: Object.keys(m).filter(k => /offline/i.test(k)) }, "init_character_data");
        }
        // Party chat replay.
        const chat = m.partyChatHistory || (m.chatHistoryByChannelMap && m.chatHistoryByChannelMap["/chat_channel_types/party"]);
        if (Array.isArray(chat)) { const sorted = chat.slice().sort((a, b) => (parseServerTime(a.t) || 0) - (parseServerTime(b.t) || 0)); let n = 0; for (const c of sorted) { const before = state.counts.events; onChat({ message: c }, true); if (state.counts.events > before) n++; } if (n) info(`replayed ${n} party system messages from the login history`); }
        state.record.queue("meta", { key: "lastChatAt", value: state.lastChatAt });
        });
        state.ready = true; panel.refresh(); perfMark("login handled");
        importToolasha("login").then(() => perfMark("Toolasha history read", TOOLASHA.listings ? `${TOOLASHA.listings.toLocaleString()} listings` : ""));
    }

    function ledgerState() { return { ledger: [...state.ledger.entries()], keyLots: [...state.keyLots.entries()], keyAverages: [...keyAverages.entries()], listings: [...state.listings.values()], lifetimeXp: state.lifetimeXp }; }
    function restoreLedger(v) { if (!isObj(v)) return; state.ledger = new Map(v.ledger || []); state.keyLots = new Map(v.keyLots || []); for (const [k, e] of (v.keyAverages || [])) keyAverages.set(k, e); if (Array.isArray(v.listings)) for (const l of v.listings) state.listings.set(l.id, l); }

    const TIMELINE_KINDS = ["start", "clear", "fail", "stop", "craft", "buy", "sell", "open", "redeem", "baseline", "offline", "chat", "review", "value", "keep", "reprice", "note"];

    // ---------------------------------------------------------------------------------------------------------------
    // Toolasha market history. Toolasha keeps every listing it has seen for this player in IndexedDB (ToolashaDB,
    // store marketListings, key marketListingTimestamps: an array of {id, createdTimestamp, itemHrid,
    // enhancementLevel, price, orderQuantity, filledQuantity, isSell}). Two uses, both recorded as events:
    //   1. once per record, stock that the baseline priced at ask is re-priced at what the player actually paid for it,
    //      walking their filled buys newest first until the held quantity is covered (a reprice event, applied to the
    //      purchase ledger and to key lots priced from the recipe);
    //   2. on every login, listings inside the record window whose fills the script did not see (another device,
    //      script off) become buy/sell events marked imported; sells carry tax at the rate in force, never measured.
    // Read-only: the database is opened without a version and never created.
    // ---------------------------------------------------------------------------------------------------------------
    // ---------------------------------------------------------------------------------------------------------------
    // Loot & XP Log. The game answers the panel with loot_log_updated: entries per character action session
    // {startTime, endTime, characterActionId, actionHrid, difficultyTier, actionCount, partyId, drops {"hrid::level": n},
    // xpGains {skill: xp}}. For a dungeon, actionCount is the clears of that party action and drops are its chests, the
    // server's own count, offline included. Entries are merged by characterActionId (the latest end time wins) and kept
    // in meta; Toolasha's persisted copy (store lootLogHistory, key lootLog_<characterId>) is merged the same way.
    // ---------------------------------------------------------------------------------------------------------------
    function normLootLog(e) {
        if (!isObj(e) || e.characterActionId == null || !e.actionHrid) return null;
        const start = parseServerTime(e.startTime), end = parseServerTime(e.endTime); if (!start) return null;
        const drops = {}; for (const [k, v] of Object.entries(isObj(e.drops) ? e.drops : {})) { const [hrid, lvl] = String(k).split("::"); drops[hrid + (lvl && lvl !== "0" ? "::" + lvl : "")] = num(v); }
        return { id: e.characterActionId, action: e.actionHrid, tier: num(e.difficultyTier), start, end: end || start, count: num(e.actionCount), party: num(e.partyId) || 0, drops, xp: isObj(e.xpGains) ? e.xpGains : {}, activeMs: num(e.totalActiveMillis) || 0 };
    }
    function mergeLootLog(list, source) {
        let changed = 0;
        for (const raw of list) {
            const e = normLootLog(raw); if (!e) continue;
            const prev = state.lootLog.get(e.id);
            if (prev && prev.first) e.first = prev.first;
            // A session the game reports as running (its end is the time of the read) gets a snapshot, so later reads
            // and this record can be compared from that moment on, exactly.
            if (!e.first && source === "game" && Math.abs(e.end - serverNow()) < 15e3) e.first = { at: serverNow(), count: e.count, drops: { ...e.drops }, xp: { ...e.xp } };
            const fresher = !prev || e.end > prev.end || e.count > prev.count || (e.end === prev.end && JSON.stringify(e.drops) !== JSON.stringify(prev.drops)) || (!prev.first && e.first);
            if (!fresher) continue;
            e.readAt = serverNow(); // a running session carries the time of the read as its end
            e.source = [...new Set(`${prev ? prev.source + "+" : ""}${source}`.split("+").filter(Boolean))].join("+");
            state.lootLog.set(e.id, e); changed++;
        }
        if (changed) { state.lootLogRev++; state.lootLogAt = serverNow(); if (state.record) state.record.queue("meta", { key: "lootLog", value: [...state.lootLog.values()] }); }
        return changed;
    }
    function onLootLog(m) {
        const list = Object.values(m).find(v => Array.isArray(v) && v.some(x => isObj(x) && x.characterActionId != null));
        if (!list) return review("loot_log_updated without a session list", { keys: Object.keys(m) }, "loot_log_updated");
        const changed = mergeLootLog(list, "game");
        state.lootLogReadThisSession = true;
        emit("note", { text: `Loot & XP Log read: ${list.length} sessions, ${changed} new or updated`, lootLog: { entries: list.length, changed } }, "loot_log_updated");
        panel.touch();
    }
    const TOOLASHA = { status: "not read", listings: 0, seeded: 0, imported: 0, at: 0, sessions: 0 };
    async function readToolashaStore(store, key) {
        try {
            if (typeof indexedDB.databases === "function") { const dbs = await indexedDB.databases(); if (!dbs.some(d => d && d.name === "ToolashaDB")) return null; }
            const db = await new Promise((res, rej) => { const q = indexedDB.open("ToolashaDB"); q.onupgradeneeded = e => { try { e.target.transaction.abort(); } catch (_e) { /* fine */ } }; q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error || new Error("open failed")); q.onblocked = () => rej(new Error("blocked")); });
            try { if (!db.objectStoreNames.contains(store)) return null; return await new Promise((res, rej) => { const q = db.transaction(store, "readonly").objectStore(store).get(key); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); } finally { db.close(); }
        } catch (_e) { return null; }
    }
    async function readToolashaListings() {
        try {
            if (typeof indexedDB.databases === "function") { const dbs = await indexedDB.databases(); if (!dbs.some(d => d && d.name === "ToolashaDB")) { TOOLASHA.status = "no ToolashaDB"; return null; } }
            const db = await new Promise((res, rej) => { const q = indexedDB.open("ToolashaDB"); q.onupgradeneeded = e => { try { e.target.transaction.abort(); } catch (_e) { /* fine */ } }; q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error || new Error("open failed")); q.onblocked = () => rej(new Error("blocked")); });
            try {
                if (!db.objectStoreNames.contains("marketListings")) { TOOLASHA.status = "no marketListings store"; return null; }
                const v = await new Promise((res, rej) => { const q = db.transaction("marketListings", "readonly").objectStore("marketListings").get("marketListingTimestamps"); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
                if (!Array.isArray(v)) { TOOLASHA.status = "no listing history"; return null; }
                TOOLASHA.status = "read"; TOOLASHA.listings = v.length; TOOLASHA.at = Date.now();
                return v.map(l => ({ id: l.id, at: parseServerTime(l.createdTimestamp) || num(l.timestamp), item: l.itemHrid, level: num(l.enhancementLevel), price: num(l.price), qty: num(l.filledQuantity), ordered: num(l.orderQuantity), isSell: !!l.isSell })).filter(l => l.id != null && l.item && l.qty > 0 && l.price > 0 && l.at > 0);
            } finally { db.close(); }
        } catch (error) { TOOLASHA.status = "unavailable: " + String(error && error.message || error); return null; }
    }
    let toolashaRunning = null;
    // Merge listings into the record's market history by listing id (a listing with more filled wins). Returns how many
    // were new or changed.
    function addMarketHistory(list, src) {
        let changed = 0;
        for (const l of list) { if (!l || l.id == null) continue; const prev = state.marketHistory.get(l.id); if (prev && prev.qty >= l.qty && prev.at) continue; state.marketHistory.set(l.id, { ...l, src: prev && prev.src && !prev.src.includes(src) ? `${prev.src}+${src}` : (prev && prev.src) || src }); changed++; }
        if (changed && state.record) state.record.queue("meta", { key: "marketHistory", value: [...state.marketHistory.values()] });
        return changed;
    }
    const marketHistoryRows = () => [...state.marketHistory.values()];
    // A market history file from another PC: Toolasha's IndexedDB array (the console download) or its Export CSV
    // (Date, Item, Enh Lvl, Type, Status, Price, Quantity, Filled, Total; items by name, ids synthesised).
    function parseMarketHistoryFile(text) {
        const t = String(text || "").trim(); if (!t) return [];
        if (t[0] === "[" || t[0] === "{") {
            let json; try { json = JSON.parse(t); } catch (_e) { return []; }
            const arr = Array.isArray(json) ? json : (Array.isArray(json.listings) ? json.listings : Array.isArray(json.marketListingTimestamps) ? json.marketListingTimestamps : []);
            return arr.map(l => ({ id: l.id, at: parseServerTime(l.createdTimestamp) || num(l.timestamp) || num(l.at), item: l.itemHrid || l.item, level: num(l.enhancementLevel != null ? l.enhancementLevel : l.level), price: num(l.price), qty: num(l.filledQuantity != null ? l.filledQuantity : l.qty), ordered: num(l.orderQuantity != null ? l.orderQuantity : l.ordered), isSell: !!l.isSell })).filter(l => l.id != null && l.item && l.qty > 0 && l.price > 0 && l.at > 0);
        }
        const lines = t.split(/\r?\n/).filter(Boolean); if (lines.length < 2) return [];
        const cell = line => { const out = []; let cur = "", q = false; for (const ch of line) { if (ch === '"') q = !q; else if (ch === "," && !q) { out.push(cur); cur = ""; } else cur += ch; } out.push(cur); return out.map(x => x.trim()); };
        const head = cell(lines[0]).map(h => h.toLowerCase());
        const col = name => head.findIndex(h => h === name || h.startsWith(name));
        const cDate = col("date"), cItem = col("item"), cLvl = col("enh"), cType = col("type"), cPrice = col("price"), cQty = col("quantity"), cFilled = col("filled");
        if (cDate < 0 || cItem < 0 || cType < 0 || cPrice < 0) return [];
        const byName = new Map(Object.entries(ref.items).map(([h, i]) => [String(i.name).toLowerCase(), h]));
        const rows = [];
        for (const line of lines.slice(1)) {
            const c = cell(line); const name = c[cItem]; const hrid = /^\/items\//.test(name) ? name : byName.get(String(name).toLowerCase()); if (!hrid) continue;
            const at = Date.parse(c[cDate]); const price = num(String(c[cPrice]).replace(/[^\d.]/g, "")); const filled = num(String(c[cFilled >= 0 ? cFilled : cQty]).replace(/[^\d.]/g, "")); const ordered = num(String(c[cQty]).replace(/[^\d.]/g, ""));
            if (!(at > 0) || !(price > 0) || !(filled > 0)) continue;
            const isSell = /sell/i.test(c[cType]); const level = cLvl >= 0 ? num(String(c[cLvl]).replace(/[^\d]/g, "")) : 0;
            rows.push({ id: `csv:${at}|${hrid}|${level}|${isSell ? "s" : "b"}|${price}|${ordered}`, at, item: hrid, level, price, qty: filled, ordered, isSell });
        }
        return rows;
    }
    // Record import (milestone 5): another device's export of the same character, merged into this record. Events
    // merge by id (ids carry the device, so two devices never collide); what both devices capture independently is
    // matched by a natural key instead: replayed party chat (chat id, or time + message), the runs derived from it
    // and anything else time-stamped by the game (same kind and subject within 3 s), and listing fills (listing id,
    // quantity, price). Record-specific events (baseline, reprice, note) stay with their own record. Meta merges:
    // record start to the earlier one, Loot & XP Log sessions by id, market history by listing id, XP sessions by id.
    const IMPORT_SKIP = new Set(["baseline", "reprice", "note"]);
    // 0.2.73 (operator, 2026-12-27: a 53 MB import froze the game for minutes with nothing to say it was still going).
    // While an import runs the Import button is off and reads what it is doing, and the work stops every few thousand
    // events so the page can draw and the game carries on.
    // 0.2.102 (operator, 2026-12-30: a sync "repeatedly shows importing > saving > checking as it catches each file"): the
    // button is one bar that only fills. importRecordData(data, label, part) with part = { from, to, text } fills that
    // stretch of a longer job's bar under the job's own text; the job (Dungeon Stats Sync) starts and clears the bar.
    const importing = { text: "", share: 0 };
    const IMPORT_LABEL = "Import record file…";
    function importProgress(text, share) {
        importing.text = text || ""; importing.share = text ? Math.max(0, Math.min(1, num(share))) : 0;
        try { const b = document.querySelector("#mds-record-file"); if (b) { b.textContent = importing.text || IMPORT_LABEL; b.disabled = !!importing.text; b.style.backgroundSize = `${(importing.share * 100).toFixed(1)}% 100%`; } } catch (_e) { /* fine */ }
    }
    const breathe = () => new Promise(resolve => { try { const ch = new MessageChannel(); ch.port1.onmessage = () => resolve(); ch.port2.postMessage(0); } catch (_e) { setTimeout(resolve, 0); } });
    function naturalKey(e) {
        switch (e.kind) {
            case "chat": return e.chatId != null ? `chat|id:${e.chatId}` : `chat|tm:${e.at}|${e.m}`;
            case "buy": case "sell": return e.listingId != null ? `${e.kind}|l:${e.listingId}|${num(e.qty)}|${num(e.unitPrice)}` : null;
            case "offline": return `offline|${num(e.from)}|${num(e.to)}`;
            default: return null;
        }
    }
    // Subject + time keys: a run start/end by zone, an open by chest and count, a craft by action, a consume by item
    // and quantity, a redeem by token and quantity. Two events of one subject within 3 s are the same event.
    function timedSubject(e) {
        switch (e.kind) {
            case "start": case "clear": case "fail": case "stop": return `${e.kind}|${e.zone || ""}`;
            case "open": return `open|${e.chest}|${num(e.count)}`;
            case "craft": return `craft|${e.action}`;
            case "consume": return `consume|${e.item}|${num(e.qty)}`;
            case "redeem": return `redeem|${e.token}|${num(e.qty)}`;
            case "damage": return `damage|${e.zone || ""}|${e.battleId}`;
            default: return null;
        }
    }
    function parseRecordFile(text) {
        let d = null; try { d = JSON.parse(text); } catch (_e) { return { error: "not JSON" }; }
        if (!isObj(d) || !/^metz-dungeon-stats\//.test(String(d.schema || "")) || !Array.isArray(d.events)) return { error: "not a Metz Dungeon Stats record export" };
        return { data: d };
    }
    async function importRecordData(d, label, part) {
        const job = isObj(part) ? part : null, at01 = x => { const v = job ? num(job.from) + (num(job.to) - num(job.from)) * x : x; importProgress(`${(job && job.text) || "Importing…"} ${Math.floor(v * 100)}%`, v); };
        if (!state.record || !state.ready) throw new Error("no record open");
        const theirs = d.character && d.character.id != null ? String(d.character.id) : null;
        if (theirs && theirs !== String(state.characterId)) return { error: `that export is for character ${d.character.name || theirs}, this record is ${state.characterName || state.characterId}` };
        await state.record.flush();
        const local = await state.record.getAll("events");
        const ids = new Map(local.map(e => [e.id, e]));
        const nat = new Set(); const timed = new Map();
        // Times by subject and 3 s bucket, so the test below looks at three buckets, not at every time seen for the subject.
        const noteTimed = e => { const k = timedSubject(e); if (!k) return; const at = num(e.at), b = `${k}|${Math.floor(at / 3000)}`; let arr = timed.get(b); if (!arr) timed.set(b, arr = []); arr.push(at); };
        for (const e of local) { const k = naturalKey(e); if (k) nat.add(k); noteTimed(e); }
        const sameTimed = e => { const k = timedSubject(e); if (!k) return false; const at = num(e.at), b = Math.floor(at / 3000); for (let i = b - 1; i <= b + 1; i++) { const arr = timed.get(`${k}|${i}`); if (arr && arr.some(t => Math.abs(t - at) <= 3000)) return true; } return false; };
        const out = { added: 0, duplicate: 0, skipped: 0, conflict: 0, byKind: {} };
        // 0.2.72 (operator, 2026-12-27: a 53 MB record imported on his other PC and nothing of it was in that PC's next
        // export). A failed write was only a console warning, so the import could say "added" with nothing saved. The
        // events now go in 2,000 at a time instead of one write for all of them, and what was added is read back
        // from the record afterwards: `unsaved` is how many are not there, `writeError` the browser's reason.
        const failuresBefore = state.record.stats().failures; const addedIds = []; let sinceFlush = 0;
        const sorted = d.events.filter(isObj).slice().sort((a, b) => num(a.at) - num(b.at));
        let done = 0;
        for (const e of sorted) {
            if (++done % 1000 === 0) { at01(0.8 * done / sorted.length); await breathe(); }
            if (!e.id || !e.kind || !(num(e.at) > 0)) { out.skipped++; continue; }
            const mine = ids.get(e.id);
            if (mine) { if (JSON.stringify(mine) === JSON.stringify(e)) out.duplicate++; else out.conflict++; continue; }
            if (IMPORT_SKIP.has(e.kind)) { out.skipped++; continue; }
            // A damage session from before the ones already moved into the totals would be counted twice.
            if (e.kind === "damage" && num(e.endAt || e.at) <= num(state.meta.damageFoldedBefore)) { out.duplicate++; continue; }
            const k = naturalKey(e);
            if ((k && nat.has(k)) || sameTimed(e)) { out.duplicate++; continue; }
            const ev = { ...e, fromRecord: d.device || label || "import" };
            fixImportedTax(ev); // a record exported before 0.1.3 still carries the old figure
            state.record.queue("events", ev); ids.set(ev.id, ev); if (k) nat.add(k); noteTimed(ev);
            if (ev.kind === "consume") addConsume(ev); else if (ev.kind === "damage") state.damage.push(ev); else if (ev.kind === "spawns") { spawnStats.loaded = false; } else state.timeline.push(ev);
            out.added++; out.byKind[ev.kind] = (out.byKind[ev.kind] || 0) + 1; state.counts.events++;
            addedIds.push(ev.id); if (++sinceFlush >= 2000) { sinceFlush = 0; await state.record.flush(); }
        }
        // Meta.
        const metaOf = key => { const r = (Array.isArray(d.meta) ? d.meta : []).find(m => m && m.key === key); return r ? (r.value !== undefined ? r.value : r) : undefined; };
        const rs = num(metaOf("recordStart"));
        if (rs > 0 && (!state.meta.recordStart || rs < state.meta.recordStart)) { state.meta.recordStart = rs; state.record.queue("meta", { key: "recordStart", value: rs }); out.recordStart = rs; }
        const ll = metaOf("lootLog"); if (Array.isArray(ll)) { let n = 0; for (const e of ll) { if (!isObj(e) || e.id == null) continue; const prev = state.lootLog.get(e.id); if (!prev || num(e.end) > num(prev.end) || num(e.count) > num(prev.count)) { if (prev && prev.first && !e.first) e.first = prev.first; state.lootLog.set(e.id, e); n++; } } if (n) { state.lootLogRev++; state.record.queue("meta", { key: "lootLog", value: [...state.lootLog.values()] }); } out.lootLog = n; }
        const mh = metaOf("marketHistory"); if (Array.isArray(mh) && mh.length) out.marketHistory = addMarketHistory(mh, `record:${d.device || label || "import"}`);
        const xpm = metaOf("xpRecord"); if (isObj(xpm)) { const R = xpRec(); let n = 0; if (isObj(xpm.startSnap) && (!R.startSnap || num(xpm.startAt) < num(R.startAt))) { R.startSnap = { ...xpm.startSnap }; R.startAt = num(xpm.startAt) || R.startAt; n++; } for (const [k, d] of Object.entries(isObj(xpm.days) ? xpm.days : {})) { if (!isObj(d) || !isObj(d.snap)) continue; const mine = R.days[k]; if (!mine) { R.days[k] = { snap: { ...d.snap }, activeMs: num(d.activeMs), offlineMs: num(d.offlineMs) }; n++; } else { for (const [sk, v] of Object.entries(d.snap)) if (mine.snap[sk] == null || v < mine.snap[sk]) mine.snap[sk] = v; mine.activeMs += num(d.activeMs); mine.offlineMs += num(d.offlineMs); } } R.activeMs += num(xpm.activeMs); R.offlineMs += num(xpm.offlineMs); if (num(xpm.lastTickAt) > R.lastTickAt) R.lastTickAt = num(xpm.lastTickAt); xpSave(); out.xp = n; }
        const cs = metaOf("chatSeen"); if (Array.isArray(cs)) { for (const k of cs) state.chatSeen.add(k); if (state.chatSeen.size > 1200) { const old = [...state.chatSeen].slice(0, state.chatSeen.size - 1200); for (const k of old) state.chatSeen.delete(k); } state.record.queue("meta", { key: "chatSeen", value: [...state.chatSeen] }); }
        if (isObj(d.talismanSpend)) { const n = importTalismanSpend(d.talismanSpend, d.device); if (n) out.talismanSpend = n; }
        state.timeline.sort((a, b) => a.at - b.at); state.timelineRev++;
        at01(0.8); await breathe();
        await state.record.flush();
        if (addedIds.length) { at01(0.9); await breathe(); }
        if (addedIds.length) { const saved = new Set((await state.record.getAll("events")).map(e => e.id)); out.unsaved = addedIds.reduce((n, id) => n + (saved.has(id) ? 0 : 1), 0); }
        const st = state.record.stats(); if (st.failures > failuresBefore) out.writeError = st.lastError || "write failed";
        state.events = await state.record.getAll("events", "at", null, "prev", 200);
        emit("note", { text: `Record import ${label || ""} from ${d.device || "another device"}: ${out.added} events added${Object.keys(out.byKind).length ? ` (${Object.entries(out.byKind).map(([k, v]) => `${v} ${k}`).join(", ")})` : ""}, ${out.duplicate} already here, ${out.skipped} record-specific skipped, ${out.conflict} conflicts kept as ours${out.lootLog ? `; ${out.lootLog} loot log sessions` : ""}${out.marketHistory ? `; ${out.marketHistory} market listings` : ""}${out.xp ? `; ${out.xp} XP sessions` : ""}${out.talismanSpend ? `; talisman spend from ${out.talismanSpend} talisman records` : ""}${out.recordStart ? `; record start moved to ${new Date(out.recordStart).toISOString()}` : ""}${out.unsaved || out.writeError ? `; NOT SAVED: ${out.unsaved || 0} events${out.writeError ? ` (${out.writeError})` : ""}` : ""}`, import: out }, "import");
        if (job) at01(1); else importProgress("");
        panel.touch();
        return out;
    }
    async function importRecordFile(file) {
        if (importing.text) return null;
        importProgress("Importing… reading the file"); await breathe();
        try { return await importRecordFileInner(file); } finally { importProgress(""); }
    }
    async function importRecordFileInner(file) {
        const text = await file.text();
        const { data, error } = parseRecordFile(text);
        // Not a record export: Toolasha's market history on its own (its listing array or its CSV) goes in the same way.
        if (error) { if (parseMarketHistoryFile(text).length) { const changed = await importMarketHistoryFile(file, text); return { history: true, changed }; } W.alert(`Could not import ${file.name}: ${error}.`); return null; }
        const r = await importRecordData(data, file.name);
        if (r && r.error) { W.alert(`Not imported: ${r.error}.`); return null; }
        return r;
    }
    async function importMarketHistoryFile(file, known) {
        const text = known != null ? known : await file.text(); const rows = parseMarketHistoryFile(text);
        if (!rows.length) { W.alert("No listings recognised in that file. Expected Toolasha's listing array (JSON) or its Market History CSV."); return 0; }
        const changed = addMarketHistory(rows, `file:${file.name}`);
        emit("note", { text: `Market history file ${file.name}: ${rows.length} listings, ${changed} new or updated; history now ${state.marketHistory.size}` }, "import");
        if (changed) await importToolasha("file", true);
        return changed;
    }
    function importToolasha(reason, reseed) {
        if (toolashaRunning) return toolashaRunning;
        toolashaRunning = (async () => {
            if (!state.record || !state.ready || !state.meta.recordStart) return;
            const fresh = await readToolashaListings();
            const added = fresh ? addMarketHistory(fresh, "toolasha:" + DEVICE) : 0;
            // Toolasha's copy of the Loot & XP Log, first and whatever else is found: the game only sends its current
            // window when the panel opens, Toolasha keeps every session it has seen, and the log is this record's count
            // of clears, chests and crafts (design 4.7). It used to sit after the market history and was skipped when
            // there was none.
            const history = await readToolashaStore("lootLogHistory", `lootLog_${state.characterId}`);
            if (Array.isArray(history)) { const n = mergeLootLog(history, "toolasha"); TOOLASHA.sessions = history.length; if (n) { emit("note", { text: `Toolasha loot log history: ${history.length} sessions, ${n} new or updated` }, "toolasha"); panel.touch(); } }
            const listings = marketHistoryRows(); if (!listings.length) return;
            perfTime("load: Toolasha history (seed prices, catch up fills)", () => {
            const start = state.meta.recordStart;
            // 1. Seed purchase prices for the stock the baseline priced at ask.
            if (!state.meta.toolashaSeeded || reseed) {
                const rows = [];
                for (const [item, e] of state.ledger) {
                    if (!(e.qty > 0)) continue;
                    const buys = listings.filter(l => !l.isSell && l.item === item && l.level === 0 && l.at < start).sort((a, b) => b.at - a.at);
                    if (!buys.length) continue;
                    let left = e.qty, cost = 0, used = 0, ids = 0;
                    for (const b of buys) { if (left <= 0) break; const t = Math.min(left, b.qty); cost += t * b.price; used += t; left -= t; ids++; }
                    const prevAvg = e.cost / e.qty;
                    const newCost = cost + left * prevAvg;
                    rows.push({ item, qty: e.qty, covered: used, listings: ids, prevAvg, avg: newCost / e.qty, oldest: buys[Math.min(ids, buys.length) - 1].at });
                    e.cost = newCost;
                }
                // Key lots priced from the recipe or at ask follow the materials.
                const keyRows = [];
                for (const [item, lots] of state.keyLots) for (const lot of lots) { if (lot.basis !== "recipe" && lot.basis !== "ask") continue; const rp = recipePriceNow(item); if (!rp) continue; keyRows.push({ item, qty: lot.qty, prev: lot.unitCost, unitCost: rp.unitCost, basis: rp.basis }); lot.unitCost = rp.unitCost; lot.basis = "recipe"; }
                state.meta.toolashaSeeded = serverNow(); state.record.queue("meta", { key: "toolashaSeeded", value: state.meta.toolashaSeeded });
                state.record.queue("meta", { key: "ledger", value: ledgerState() });
                TOOLASHA.seeded = rows.length;
                if (rows.length || keyRows.length) emit("reprice", { from: "toolasha", items: rows, keys: keyRows, listings: listings.length }, "toolasha");
            }
            // 2. Fills inside the record window that the script never recorded.
            const seen = new Map();
            for (const e of state.timeline) if ((e.kind === "buy" || e.kind === "sell") && e.listingId != null) seen.set(e.listingId, (seen.get(e.listingId) || 0) + num(e.qty));
            let imported = 0;
            for (const l of listings) {
                if (l.at < start) continue;
                const missing = l.qty - (seen.get(l.id) || 0); if (missing <= 0) continue;
                if (l.isSell) { const gross = missing * l.price; const tax = Math.round(gross * marketTaxRate(l.item, l.at)); emit("sell", { listingId: l.id, item: l.item, level: l.level, qty: missing, unitPrice: l.price, gross, tax, net: gross - tax, taxBasis: "rate", imported: true, instant: false }, "toolasha", l.at); }
                else { emit("buy", { listingId: l.id, item: l.item, level: l.level, qty: missing, unitPrice: l.price, coins: missing * l.price, imported: true, instant: false }, "toolasha", l.at); if (l.level === 0) { ledgerAdd(l.item, missing, l.price); if (ref.keyItems.has(l.item)) keyLotAdd(l.item, missing, l.price, "bought", null); } }
                imported++;
            }
            TOOLASHA.imported += imported;
            if (imported) { state.timeline.sort((a, b) => a.at - b.at); state.timelineRev++; }
            info(`toolasha history (${reason}): ${listings.length} listings, ${TOOLASHA.seeded} items seeded, ${imported} fills imported`);
            });
            panel.touch();
        })().catch(error => { warn("toolasha import failed", error); TOOLASHA.status = "failed: " + String(error && error.message || error); }).finally(() => { toolashaRunning = null; });
        return toolashaRunning;
    }
    // A sale imported from Toolasha's history carries the game's rule for its item on its day (marketTaxRate). Imports
    // before 0.1.3 stored the rate of whatever had sold last; this puts the rule's figure on the stored event itself, so
    // an export of the record is right too. True when the event changed.
    function fixImportedTax(e) {
        if (!isObj(e) || e.kind !== "sell" || !e.imported || e.taxBasis !== "rate" || !(num(e.gross) > 0)) return false;
        const tax = Math.round(e.gross * marketTaxRate(e.item, e.at));
        if (e.tax === tax && e.net === e.gross - tax) return false;
        e.tax = tax; e.net = e.gross - tax; return true;
    }
    async function openRecord(id) {
        try {
            const db = await openDb(id);
            state.record = createRecord(db);
            // Old raw frames: trimmed to each rule's cap a minute after login, off the busy start.
            { const rec = state.record; setTimeout(() => { if (state.record !== rec) return; rec.pruneFrames((rule, type) => { const r = FRAME_RULES.find(x => x.name === rule); return r ? frameCap(r, type) : rule === "unchecked-wave" ? (type === "battle_updated" ? UNCHECKED_WAVES * 3000 : UNCHECKED_WAVES) : rule === "test-lab" && type === "lab_mark" ? 500 : rule === "timing" ? 400 : 50; }).then(n => { if (n) console.info(`[Metz Dungeon Stats] pruned ${n} old frames`); }); }, 60000); }
            const metaRows = await state.record.getAll("meta");
            perfTime("load: record settings, ledger, market history and loot log", () => {
            state.meta = {}; for (const r of metaRows) state.meta[r.key] = r.value !== undefined ? r.value : r;
            if (state.meta.ledger) restoreLedger(state.meta.ledger);
            if (isObj(state.meta.artisan)) state.artisan = state.meta.artisan;
            spawnRestore(state.meta.spawnOpen);
            state.xpRec = null; xpRec();
            xpAbilityStart();
            state.marketHistory = new Map(); for (const l of (Array.isArray(state.meta.marketHistory) ? state.meta.marketHistory : [])) if (l && l.id != null) state.marketHistory.set(l.id, l);
            state.lootLog = new Map(); for (const e of (Array.isArray(state.meta.lootLog) ? state.meta.lootLog : [])) if (e && e.id != null) { e.source = [...new Set(String(e.source || "").split("+").filter(Boolean))].join("+"); state.lootLog.set(e.id, e); } state.lootLogRev++;
            state.lastChatAt = num(state.meta.lastChatAt);
            state.chatSeen = new Set(Array.isArray(state.meta.chatSeen) ? state.meta.chatSeen : []);
            });
            state.events = (await state.record.getAll("events", "at", null, "prev", 200));
            const perKind = await Promise.all(TIMELINE_KINDS.map(k => state.record.getAll("events", "kind", IDBKeyRange.only(k))));
            perfTime("load: record timeline (sort and check)", () => {
            state.timeline = perKind.flat().sort((a, b) => a.at - b.at); state.timelineRev++;
            const retaxed = state.timeline.filter(fixImportedTax);
            if (retaxed.length) { for (const e of retaxed) state.record.queue("events", e); for (const e of state.events) fixImportedTax(e); info(`imported sales re-taxed by the game's rule: ${retaxed.length}`); }
            });
            state.consumeTotals = new Map(); state.consumeByZone = new Map(); for (const c of await state.record.getAll("events", "kind", IDBKeyRange.only("consume"))) addConsume(c);
            {
                const r = await state.record.foldOld("damage", DAMAGE_KEEP, e => num(e.endAt || e.at), meterFold, at => { state.meta.damageFoldedBefore = Math.max(num(state.meta.damageFoldedBefore), at); return { key: "damagePartial", value: state.meta.damagePartial }; });
                if (r.folded) { state.record.queue("meta", { key: "damageFoldedBefore", value: state.meta.damageFoldedBefore }); info(`damage sessions: ${r.folded} older than the newest ${DAMAGE_KEEP} moved into the totals per place`); }
            }
            state.damage = await state.record.getAll("events", "kind", IDBKeyRange.only("damage"));
            { // Sessions saved with no place (the login race above): the run record that covers them names it.
                const lost = state.damage.filter(e => !e.zone);
                if (lost.length) {
                    const runs = await state.record.getAll("runs");
                    for (const e of lost) {
                        const r = runs.find(x => (e.runId && x.id === e.runId) || (x.battleId === e.battleId && num(x.startAt) <= num(e.lastAt) && num(e.startAt) <= num(x.endAt || e.lastAt) + 60e3));
                        if (r && r.zone) { e.zone = r.zone; e.tier = r.tier; e.runId = e.runId || r.id; state.record.queue("events", e); }
                    }
                }
            }
            perfTime("load: damage sessions", () => {
                const mo = state.meta.meterOpen;
                streakRejoin(state.meta.meterStreak);
                if (isObj(mo) && isObj(mo.timing)) { if (Array.isArray(mo.timing.rows) && mo.timing.rows.length) state.record.queue("frames", { id: newId(), type: "timing", rule: "timing", direction: "in", at: serverNow(), body: mo.timing }); delete mo.timing; }
                // A piece of another run than the one now in progress (the next run began during the reload, or its first
                // wave came in before the record opened): saved, and counted in the battle tab's running total when recent.
                if (isObj(mo) && isObj(mo.players) && !state.meter.stitch(mo)) { if (serverNow() - num(mo.lastAt) < METER_STALE_MS) streakAdd(mo); meterSave(mo); }
                // 0.2.0 before this change saved a reloaded run's first piece as "interrupted", and kept runs it saw
                // only part of. Stitch the first back into its run; move the rest into the all-seen total.
                const keep = [];
                for (const e of state.damage.slice().sort((a, b) => num(b.lastAt) - num(a.lastAt))) {
                    const piece = { ...e }; delete piece.id; delete piece.kind; delete piece.at; delete piece.clock; delete piece.src; delete piece.v;
                    if (e.result === "interrupted" && state.meter.session && state.meter.stitch(piece)) state.record.remove("events", e.id);
                    else if (!meterWhole(e)) { meterPartial(piece); state.record.remove("events", e.id); }
                    else keep.push(e);
                }
                state.damage = keep;
                streakKeep();
                if (state.meter.session) meterCheckpoint();
            });
            state.counts.events = await state.record.count("events");
            state.run = null;
            const openRuns = (await state.record.getAll("runs")).filter(r => r.result === "open");
            for (const r of openRuns) { r.result = "stop"; r.reason = "script restarted during the run"; r.endAt = r.endAt || serverNow(); saveRun(r); }
            info(`record open for character ${id}: ${state.counts.events} events`);
        } catch (error) { warn("could not open the record", error); }
    }
    // Persist the in-memory ledger every 30 s when it changed.
    setInterval(() => { if (state.record && state.ready) state.record.queue("meta", { key: "ledger", value: ledgerState() }); }, 30000);

    // ---------------------------------------------------------------------------------------------------------------
    // Collect All on the chat bar (0.2.76, operator 2026-12-27)
    // ---------------------------------------------------------------------------------------------------------------
    // The game's own Collect All (Marketplace, My Listings), also left of the arrow on the chat tab bar, and only while
    // a listing has something to collect. One click calls the game's own handler once (handleClaimAllMarketListings,
    // what its button calls); nothing is sent by this script and nothing is clicked for the player.
    const collectAll = { el: null, busyUntil: 0, cls: null };
    function collectableCount() { let n = 0; for (const l of state.listings.values()) if (num(l.unclaimedItemCount) >= 1 || num(l.unclaimedCoinCount) >= 1) n++; return n; }
    // The game's button classes, read from its style sheets (their endings change with a game build).
    function gameButtonClasses() {
        if (collectAll.cls) return collectAll.cls;
        const want = { button: /\.(Button_button__[\w-]+)/, success: /\.(Button_success__[\w-]+)/, small: /\.(Button_small__[\w-]+)/ }, got = {};
        try { for (const sheet of document.styleSheets) { let rules; try { rules = sheet.cssRules; } catch (_e) { continue; } for (const r of rules || []) { const sel = r.selectorText; if (!sel || sel.indexOf("Button_") < 0) continue; for (const [k, re] of Object.entries(want)) if (!got[k]) { const m = re.exec(sel); if (m) got[k] = m[1]; } } if (got.button && got.success && got.small) break; } } catch (_e) { /* own look below */ }
        if (got.button && got.success) collectAll.cls = got;
        return got;
    }
    function gameMethod(method) {
        const rootEl = document.getElementById("root"); if (!rootEl) return null;
        let first = (rootEl._reactRootContainer && (rootEl._reactRootContainer.current || (rootEl._reactRootContainer._internalRoot && rootEl._reactRootContainer._internalRoot.current))) || null;
        if (!first) { const k = Object.keys(rootEl).find(x => x.startsWith("__reactContainer$")); if (k) first = rootEl[k]; }
        const pending = first ? [first] : [], seen = new Set();
        while (pending.length && seen.size < 4000) {
            const fb = pending.pop(); if (!fb || seen.has(fb)) continue; seen.add(fb);
            const node = fb.stateNode; if (node && typeof node[method] === "function") return () => node[method]();
            if (fb.child) pending.push(fb.child); if (fb.sibling) pending.push(fb.sibling);
        }
        return null;
    }
    function drawCollectAll() {
        // 0.2.77: the chat's arrow is its tab strip's own (TabsComponent_expandCollapseButton, the last thing in the strip's
        // row); the GamePage_chatExpandCollapseButton class 0.2.76 looked for is in the game's style sheet but on no element.
        const arrow = document.querySelector('[class*="Chat_tabsComponentContainer__"] [class*="TabsComponent_expandCollapseButton__"]'), n = state.ready ? collectableCount() : 0;
        if (!arrow || !arrow.parentNode || !n) { if (collectAll.el && collectAll.el.isConnected && collectAll.el.getAttribute("style") !== "display:none") collectAll.el.setAttribute("style", "display:none"); return; }
        let b = collectAll.el;
        if (!b || !b.isConnected || b.parentNode !== arrow.parentNode) {
            if (b && b.isConnected) b.remove();
            b = collectAll.el = document.createElement("button"); b.id = "mds-collect-all"; b.type = "button";
            b.addEventListener("click", e => {
                e.preventDefault(); e.stopPropagation();
                if (Date.now() < collectAll.busyUntil) return; collectAll.busyUntil = Date.now() + 2000; b.disabled = true; setTimeout(() => { b.disabled = false; }, 2000);
                const go = gameMethod("handleClaimAllMarketListings");
                if (go) { try { go(); } catch (error) { warn("collect all failed", error); } } else W.alert(t("The game's Collect All was not found; collect in the marketplace yourself."));
            });
            arrow.parentNode.insertBefore(b, arrow);
        }
        const cls = gameButtonClasses(), name = [cls.button, cls.success, cls.small].filter(Boolean).join(" ");
        if (b.className !== name) b.className = name;
        // In the strip's row (a flex row: the tabs, then the arrow), just before the arrow; the tabs give up the room.
        // 0.2.82: never taller than the row it joins. A fixed short height and negative top and bottom margins, so the row
        // keeps the height its tabs give it whether the button is shown or not (it made the chat taller and the page jump).
        const look = "flex:0 0 auto;align-self:center;box-sizing:border-box;height:22px;min-height:0;line-height:1;padding-top:0;padding-bottom:0;margin:-6px 6px;white-space:nowrap;cursor:pointer;" + (cls.button && cls.success ? "" : "padding:0 10px;border:none;border-radius:4px;background:#4caf50;color:#000;font-weight:600;");
        if (b.getAttribute("style") !== look) b.setAttribute("style", look);
        let label = ""; const g = gameI18n(); if (g) { try { const v = g.t("marketplacePanel.collectAll", { claimableCount: n }); if (typeof v === "string" && v !== "marketplacePanel.collectAll") label = v; } catch (_e) { label = ""; } }
        if (!label) label = `Collect All (${n})`;
        if (b.textContent !== label) b.textContent = label;
        b.setAttribute("translate", "no");
    }
    if (typeof document !== "undefined") setInterval(() => { try { if (!document.hidden) drawCollectAll(); } catch (error) { warn("collect all button", error); } }, 1000);

    // ---------------------------------------------------------------------------------------------------------------
    // Talisman advice (operator, 2026-11-25: the simulator's talisman weights and crafting plans in the game)
    // ---------------------------------------------------------------------------------------------------------------
    // The Metz Combat Sim Helper carries the package the simulator sends (weights, and optionally one crafting plan) into
    // the game and leaves it in #metz-talisman-advice with an event; this script keeps its own copy and draws the advice:
    // the talisman window (each line's worth, the talisman's worth, the plan's next step, keep or use a new roll), the
    // talisman tooltip and the Talismans tab. It marks the page data-mds-talisman so the Helper, which can draw the
    // talisman window too, leaves it to this script. Nothing is sent anywhere. The rules are the simulator's own, copied
    // in below by rust_combat_Metz/scripts/sync-talisman-planner.mjs.
    // BEGIN talisman shared (written by rust_combat_Metz/scripts/sync-talisman-planner.mjs; edit server/talismanPlanner.mjs and userscripts/shared/talisman-advisor.js, never here)
    // BEGIN talismanPlanner (synced into the userscripts; edit here only)
    function talismanPlanner(data) {
        const TALISMAN_INFO = data.info, TALISMAN_MODIFIERS = data.modifiers;
        const n = v => (Number.isFinite(Number(v)) ? Number(v) : 0);

        /** The value model: a line's worth, the best talisman, a talisman's share. Lines are `{ hrid, grade, locked }`. */
        /**
          * Which specials each talisman of a belt is measured against (operator, 2026-12-29: "the belt from left to right if
          * they have no specials, but obviously if a talisman already has the special, it gets the related optimal talisman").
          * `belt`: the talismans in slot order, a new one (null) last. A special a talisman holds is its own; the specials
          * nobody holds go to the talismans without one, left to right, best first, while one is worth more than the
          * ordinary line it takes the place of. Returns one list of special hrids per talisman, for valueModel's `mine`.
          */
        function shareSpecials(weights, belt) {
            const G = TALISMAN_INFO.maxGrade, v = h => Math.max(0, n(weights?.[h]?.[G - 1]));
            const specials = TALISMAN_MODIFIERS.filter(m => m.group === "special" && v(m.hrid) > 0).map(m => m.hrid).sort((a, b) => v(b) - v(a));
            const ordinary = TALISMAN_MODIFIERS.filter(m => m.group !== "special").map(m => v(m.hrid)).sort((a, b) => b - a);
            const held = (belt || []).map(t => (t?.modifiers || []).map(m => String(m.hrid || m.modifierHrid)).filter(h => specials.includes(h)));
            const taken = new Set(held.flat()), free = specials.filter(h => !taken.has(h));
            return held.map(mine => { if (mine.length || !free.length || !(v(free[0]) > (ordinary[TALISMAN_INFO.maxModifierCount - 1] || 0))) return mine; return [free.shift()]; });
        }
        function valueModel(weights, context = [], { slots = null, keep = null, mine = null } = {}) {
            const special = new Set(TALISMAN_MODIFIERS.filter(m => m.group === "special").map(m => m.hrid));
            const w = (h, g) => n(weights?.[h]?.[g - 1]);
            // A special already on another talisman of the belt is worth nothing here: only the best copy counts in game, and a
            // player who settled for a G4 or G5 of it means to raise that one (operator, 2026-11-25), not to roll it again.
            const elsewhere = new Set();
            for (const t of context || []) for (const m of t?.modifiers || []) if (special.has(m.hrid)) elsewhere.add(m.hrid);
            // `mine` (shareSpecials): the only specials this talisman is measured with; every other one is another talisman's.
            if (Array.isArray(mine)) for (const h of special) if (!mine.includes(h)) elsewhere.add(h);
            const table = new Map(TALISMAN_MODIFIERS.map(m => [m.hrid, Array.from({ length: TALISMAN_INFO.maxGrade + 1 }, (_, g) => (g && !elsewhere.has(m.hrid) ? Math.max(0, w(m.hrid, g)) : 0))]));
            const line = (h, g) => table.get(h)?.[g] || 0;
            const top = TALISMAN_MODIFIERS.map(m => ({ hrid: m.hrid, v: line(m.hrid, TALISMAN_INFO.maxGrade) })).filter(x => x.v > 0).sort((a, b) => b.v - a.v);
            let bestTop = top.slice(0, TALISMAN_INFO.maxModifierCount), beltSpecials = bestTop.filter(x => special.has(x.hrid)).map(x => x.hrid);
            // How many specials this talisman counts: as many as its target holds (a belt with room spreads them, so a second
            // special here is worth nothing: it belongs on another talisman). Without a slot count: every one.
            let cap = TALISMAN_INFO.maxModifierCount, keptOn = [];
            // THE BEST TALISMAN ON A BELT (operator, 2026-11-26: "if only 3 uniques land in the top mods you could roll 3
            // talismans with 1 unique each, so there is never a reason to make the 3-unique talisman"). A special counts once on
            // the belt, an ordinary modifier on every talisman. With the belt's free slots known, the specials are shared out the
            // way the belt is worth most: each goes to the talisman with the fewest, displacing that one's weakest ordinary line,
            // while it is worth more than that line. The best talisman is the best of that belt. Without a slot count: as before.
            const free = Array.isArray(mine) ? 1 : Number.isFinite(Number(slots)) && Number(slots) > 0 ? Math.max(1, Math.floor(Number(slots)) - (context || []).length) : null;
            if (free) {
                const ordinary = top.filter(x => !special.has(x.hrid)).slice(0, TALISMAN_INFO.maxModifierCount);
                const belt = Array.from({ length: free }, () => []);
                // "Keep the ones it has" (operator, 2026-11-26: keeping a second special saves finding it for another talisman):
                // the specials already on the talisman being crafted stay on it, the first talisman of the belt; the rest share out.
                const kept = new Set((keep || []).filter(h => special.has(h) && line(h, TALISMAN_INFO.maxGrade) > 0));
                keptOn = [...kept];
                for (const sp of top.filter(x => kept.has(x.hrid)).slice(0, TALISMAN_INFO.maxModifierCount)) belt[0].push(sp);
                for (const sp of top.filter(x => special.has(x.hrid) && !kept.has(x.hrid))) {
                    const t = belt.reduce((a, b) => (b.length < a.length ? b : a)), j = t.length;
                    if (j >= TALISMAN_INFO.maxModifierCount) break;
                    const displaced = ordinary[TALISMAN_INFO.maxModifierCount - 1 - j]?.v || 0;
                    if (sp.v > displaced) t.push(sp); else break;
                }
                const lay = specials => [...specials, ...ordinary.slice(0, TALISMAN_INFO.maxModifierCount - specials.length)];
                // The talisman measured against: with kept specials, the one holding them; else the best of the belt.
                bestTop = kept.size ? lay(belt[0]) : belt.map(lay).reduce((a, b) => (b.reduce((s, x) => s + x.v, 0) > a.reduce((s, x) => s + x.v, 0) ? b : a));
                beltSpecials = belt.flat().sort((a, b) => b.v - a.v).map(x => x.hrid);
                cap = bestTop.filter(x => special.has(x.hrid)).length;
            }
            const best = bestTop.reduce((s, x) => s + x.v, 0);
            // Its worth: the ordinary lines, and its `cap` most valuable specials.
            const value = lines => { let v = 0; const sp = [];
                for (const l of lines) { const x = line(l.hrid, l.grade); if (special.has(l.hrid)) sp.push(x); else v += x; }
                if (sp.length) { sp.sort((a, b) => b - a); for (let i = 0; i < Math.min(cap, sp.length); i++) v += sp[i]; }
                return v; };
            // What the talisman could be worth with its grades as they are and the best types on its unlocked lines: a Focus Orb
            // rerolls the types and keeps the grades (operator, 2026-11-25: "spam Reforging Orbs after the lock for a combo of
            // higher tier mods, then Focus for the right mods"). Specials cannot be focused, so only the others count here.
            const focusable = TALISMAN_MODIFIERS.filter(m => !special.has(m.hrid)).map(m => m.hrid);
            const potential = lines => { let v = 0; const taken = new Set(), free = [];
                for (const l of lines) { if (l.locked) { v += special.has(l.hrid) && cap < 1 ? 0 : line(l.hrid, l.grade); taken.add(l.hrid); } else free.push(l.grade); }
                free.sort((a, b) => b - a);
                for (const g of free) { let bh = null, bv = 0; for (const h of focusable) if (!taken.has(h)) { const x = line(h, g); if (x > bv) { bv = x; bh = h; } } if (bh) { taken.add(bh); v += bv; } }
                return v; };
            // What each line adds to that worth, in the lines' own order: they add up to value(lines), so a special past the
            // `cap` counts for nothing here as it does there (operator, 2026-12-27: a line's worth is its share of the talisman's).
            const parts = lines => { const out = lines.map(l => line(l.hrid, l.grade));
                const sp = lines.map((l, i) => i).filter(i => special.has(lines[i].hrid)).sort((a, b) => out[b] - out[a]);
                for (const i of sp.slice(cap)) out[i] = 0;
                return out; };
            return { line, best, bestSingle: top[0]?.v || 0, bestLines: bestTop.map(x => x.hrid), beltSpecials, specialCap: cap, value, parts, kept: keptOn,
                share: lines => (best > 0 ? value(lines) / best : 0), potential, special };
        }

        /**
          * THE LOCK-AND-EXCHANGE ROUTE (operator, 2026-11-25, worked out on the test server): put the best modifier at G6 by
          * finding it at any grade with the cheapest orb, locking it, rolling the cheapest orb that reaches G6 until another
          * line is G6, moving the lock to a junk line, and Exchange Orbs until the best modifier takes the G6; then lock it again
          * and finish the other three lines with `finish`. Read off the talisman as it stands at every step, so it picks up
          * wherever a talisman already is. Moving the lock costs a Binding Orb each time (confirmed in game).
          */
        function routeNext(model, price, finish, { lines: work = TALISMAN_INFO.maxModifierCount, target = 1, exchange = "derangement", key: firstKey = model.bestLines[0], keys = null } = {}) {
            // The modifier the route is built on: any of `keys` (operator, 2026-11-26: "the plan says to specifically search for
            // smite and looks for nothing else" while Echo, the second special, turned up). The one already locked stays; else
            // the first of them on the talisman (they come best first); else the route rolls until one of them shows up.
            const keyList = keys && keys.length ? keys : [firstKey];
            const keyOf = lines => { const locked = lines.find(l => l.locked && keyList.includes(l.hrid)); if (locked) return locked.hrid;
                for (const h of keyList) if (lines.some(l => l.hrid === h)) return h; return keyList[0]; };
            // Each step names the modifier it is about (`keys` while rolling for one, else `key`), so the game's text can say it.
            const withKey = (r, lines) => (r && r.phase === "find" ? { ...r, keys: keyList } : r ? { ...r, key: keyOf(lines) } : r);
            const lockedAt = lines => lines.findIndex(l => l.locked);
            const cheapest = (lines, orbs) => { const free = lines.filter(l => !l.locked).length;
                return orbs.map(o => ({ o, per: price(o) / (o === "mutation" ? Math.min(2, free) : free) })).filter(x => Number.isFinite(x.per)).sort((a, b) => a.per - b.per)[0]?.o; };
            const has = (c, h) => c.some(l => l.hrid === h);
            const better = (c, cur) => model.value(c) > model.value(cur) + 1e-12;
            // The finishing orb: one orb, or Reshaping for the types and Attunement for the grades once every unlocked line is a
            // type worth having.
            const wanted = new Set(TALISMAN_MODIFIERS.map(m => ({ h: m.hrid, v: model.line(m.hrid, TALISMAN_INFO.maxGrade) })).filter(x => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 8).map(x => x.h));
            // "types+grades": Reshaping for the types; "mutation+grades": Mutation for the types; then Attunement for the grades.
            const typesOrb = finish === "mutation+grades" ? "mutation" : finish === "focus+grades" ? "focus" : "reshaping";
            // "specials+grades" (operator, 2026-11-25: a three-special talisman, the fourth line any acceptable one): the key
            // locked at G6, then Reforging until another special turns up, Mutation for two specials and a wanted ordinary line
            // (or three specials), a roll kept when it adds one (on a tie, when the talisman is worth more), then Attunement.
            // Only specials worth something on these weights count.
            const specialsBesides = key => new Set([...model.special].filter(h => h !== key && model.line(h, TALISMAN_INFO.maxGrade) > 0));
            const ordinary = new Set([...wanted].filter(h => !model.special.has(h)));
            const score = (lines, key) => { const specials = specialsBesides(key); let sp = 0, ok = 0; for (const l of lines) if (!l.locked) { if (specials.has(l.hrid)) sp++; else if (ordinary.has(l.hrid)) ok = 1; } return Math.min(sp, 3) * 10 + (sp >= 3 ? 1 : ok); };
            // Attunement as soon as the lines it has, raised to G6, can reach the target (operator, 2026-11-26: Echo G6 locked
            // with Magic and Combat Experience at G2 was sent on to Focus for the fourth line, when grades alone made 80% for
            // certain); before, only once every line was a type worth having.
            const gradesReach = lines => model.value(lines.map(l => (l.locked ? l : { ...l, grade: TALISMAN_INFO.maxGrade }))) >= target * model.best - 1e-12;
            const finishOrb = lines => (finish === "grades+focus" ? (model.potential(lines) >= target * model.best - 1e-12 ? "focus" : "reforging")
                : !/\+grades$/.test(finish) ? finish : lines.every(l => l.locked || wanted.has(l.hrid)) || gradesReach(lines) ? "attunement" : typesOrb);
            // Reforging for the grades keeps a roll when its grades could be worth more once focused, whatever its types.
            const finishAccept = lines => (finish === "grades+focus" && finishOrb(lines) === "reforging" ? c => model.potential(c) > model.potential(lines) + 1e-12 : better);
            if (finish === "specials+grades") {
                return lines => {
                    const key = keyOf(lines), k = lines.findIndex(l => l.hrid === key);
                    if (k >= 0 && lines[k].grade >= TALISMAN_INFO.maxGrade && lines[k].locked && lines.length === TALISMAN_INFO.maxModifierCount) {
                        const sc = score(lines, key);
                        if (sc < 21) return { orb: sc < 10 ? "reforging" : "mutation", phase: sc < 10 ? "specialFind" : "specialMut", accept: c => { const d = score(c, key) - sc; return d > 0 || (d === 0 && better(c, lines)); } };
                        return { orb: "attunement", phase: "grades", accept: c => score(c, key) >= 21 && better(c, lines) };
                    }
                    return withKey(base(lines), lines);
                };
            }
            return lines => withKey(base(lines), lines);
            function base(lines) {
                const key = keyOf(lines), k = lines.findIndex(l => l.hrid === key), lock = lockedAt(lines);
                // Every roll is kept only when it moves this step on: the modifier turns up, a G6 turns up, the Exchange hands it the
                // G6, or (finishing) the talisman is worth more.
                if (k < 0) return { orb: cheapest(lines, ["reshaping", "reforging", "mutation"]), phase: "find", accept: c => keyList.some(h => has(c, h)) || better(c, lines) };
                if (lines[k].grade >= TALISMAN_INFO.maxGrade) { // done: lock it, fill, finish
                    if (lock !== k) return { lock: k, phase: "relock" };
                    if (lines.length < TALISMAN_INFO.maxModifierCount) return { addLine: true, phase: "addLine" };
                    const orb = finishOrb(lines);
                    return { orb, accept: finishAccept(lines), phase: finish === "grades+focus" ? (orb === "reforging" ? "gradesReforge" : "focusTypes")
                        : /\+grades$/.test(finish) ? (orb === "attunement" ? "grades" : "types") : "finishOne" };
                }
                if (lines.length < work) return { addLine: true, phase: "build" };
                const six = lines.findIndex((l, i) => i !== k && !l.locked && l.grade >= TALISMAN_INFO.maxGrade);
                if (six < 0) return lock === k ? { orb: cheapest(lines, ["reforging", "mutation"]), phase: "six",
                    // A roll with no G6 is still kept when the talisman is worth more (operator, 2026-12-26: Keep Current was advised
                    // over a new roll worth more, with neither holding a G6): the next roll costs the same from either, and the
                    // better lines are what is left if the coins run out.
                    accept: c => c.some((l, i) => i !== k && !l.locked && l.grade >= TALISMAN_INFO.maxGrade) || better(c, lines) } : { lock: k, phase: "lockKey" }; // roll for a G6
                // Moving the lock onto a junk line costs a Binding Orb and makes each Exchange likelier (one in n-1 unlocked lines
                // rather than one in n, as a derangement); with Binding Orbs dear, unlock and Exchange all of them instead
                // (operator, 2026-11-25: "with live prices it will be worth not locking a mod and just using more exchanges").
                const hit = u => (exchange === "shuffle" ? 1 / u : 1 / Math.max(1, u - 1));
                const extra = price("exchange") * (1 / hit(lines.length) - 1 / hit(lines.length - 1));
                if (extra < price("binding")) {
                    if (lock >= 0) return { unlock: true, phase: "unlock" };
                    return { orb: "exchange", phase: "exchange", accept: c => c[k].grade >= TALISMAN_INFO.maxGrade };
                }
                if (lock === k || lock < 0) { // the lock onto a junk line
                    let junk = -1, jv = Infinity; lines.forEach((l, i) => { if (i !== k && i !== six) { const v = model.line(l.hrid, l.grade); if (v < jv) { jv = v; junk = i; } } });
                    return junk >= 0 ? { lock: junk, phase: "lockJunk" } : { orb: "exchange", phase: "exchange", accept: c => c[k].grade >= TALISMAN_INFO.maxGrade };
                }
                return { orb: "exchange", phase: "exchange", accept: c => c[k].grade >= TALISMAN_INFO.maxGrade }; // until the key takes the G6
            }
        }

        /**
          * THE COMMUNITY FLOWCHART (a player's "Talisman Crafting Flowchart", shared by the operator 2026-11-25; goal: three
          * lines at G5+ on the stats you want, re-read from the top after every action): fill to four lines; Reforging until any
          * line is G5+; lock it at once, junk or not; Reshaping while the other lines are all G1-G3; Attunement (or Mutation)
          * until three lines are G5+; Exchange while a junk line holds a G5+ and a wanted line does not; Focus for the types,
          * the lock moved onto a good line. Grades first, stats last: the grade steps keep a roll by what its grades could be
          * worth once focused (`potential`). Past the chart's goal and short of the target: Focus, then Attunement.
          */
        function flowNext(model, gradesOrb) {
            const G = 5;
            const wanted = new Set(TALISMAN_MODIFIERS.map(m => ({ h: m.hrid, v: model.line(m.hrid, TALISMAN_INFO.maxGrade) })).filter(x => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 8).map(x => x.h));
            const potentialUp = lines => c => model.potential(c) > model.potential(lines) + 1e-12;
            const better = (c, cur) => model.value(c) > model.value(cur) + 1e-12;
            return lines => {
                if (lines.length < TALISMAN_INFO.maxModifierCount) return { addLine: true, phase: "build" };
                if (!lines.some(l => l.grade >= G)) return { orb: "reforging", phase: "flowReforge", accept: c => c.some(l => l.grade >= G) || potentialUp(lines)(c) };
                const lock = lines.findIndex(l => l.locked);
                let top = 0; lines.forEach((l, i) => { if (l.grade > lines[top].grade || (l.grade === lines[top].grade && model.line(l.hrid, l.grade) > model.line(lines[top].hrid, lines[top].grade))) top = i; });
                // Step 3 locks a G5+ line as soon as there is one (operator: "lock a G5+ mod as soon as you hit one") and leaves
                // it there; the lock moves again only for Focus, onto a wanted stat ("lock each good one").
                if (lock < 0 || lines[lock].grade < G) return { lock: top, phase: "flowLock" };
                const free = lines.filter(l => !l.locked);
                if (free.every(l => l.grade <= 3)) return { orb: "reshaping", phase: "flowReshape", accept: potentialUp(lines) };
                if (lines.filter(l => l.grade >= G).length < 3) return { orb: gradesOrb, phase: "flowGrades", accept: potentialUp(lines) };
                if (free.some(l => l.grade >= G && !wanted.has(l.hrid)) && free.some(l => l.grade < G && wanted.has(l.hrid))) return { orb: "exchange", phase: "flowExchange", accept: better };
                // Focus: a lock on a junk line keeps it from being focused, so it moves onto the best line first.
                if (!wanted.has(lines[lock].hrid)) { let bi = -1, bv = 0; lines.forEach((l, i) => { const v = model.line(l.hrid, l.grade); if (!l.locked && v > bv) { bv = v; bi = i; } }); if (bi >= 0) return { lock: bi, phase: "flowLockGood" }; }
                const orb = free.every(l => wanted.has(l.hrid)) ? "attunement" : "focus";
                return { orb, phase: orb === "attunement" ? "grades" : "focusTypes", accept: better };
            };
        }

        /** The plans, each a rule: which orb to use on the talisman as it stands, and when to spend a Binding Orb. */
        /**
          * KEEP WHAT IT HAS (operator, 2026-11-26: "starts from my double experience base ... lock magic XP and mutate spam to
          * find other mods"): lock the most valuable line worth having, roll the others with `orb` keeping a roll only when the
          * talisman is worth more, and once every line is a type worth having, unlock it and Attunement Orbs for the grades.
          * No hunt for one modifier first: what the talisman already carries is kept.
          */
        function keepNext(model, orb, target = 1) {
            const wanted = new Set(TALISMAN_MODIFIERS.map(m => ({ h: m.hrid, v: model.line(m.hrid, TALISMAN_INFO.maxGrade) })).filter(x => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 8).map(x => x.h));
            const better = (c, cur) => model.value(c) > model.value(cur) + 1e-12;
            const allSix = lines => model.value(lines.map(l => ({ ...l, grade: TALISMAN_INFO.maxGrade }))) >= target * model.best - 1e-12;
            return lines => {
                const lock = lines.findIndex(l => l.locked);
                if (!lines.every(l => wanted.has(l.hrid)) && !allSix(lines)) {
                    if (lock < 0) { let bi = -1, bv = 0; lines.forEach((l, i) => { const v = wanted.has(l.hrid) ? model.line(l.hrid, l.grade) : 0; if (v > bv) { bv = v; bi = i; } });
                        if (bi >= 0) return { lock: bi, phase: "keepLock" }; }
                    return { orb, phase: "keepRoll", accept: better };
                }
                // Unlocked only when the locked line's own grade still has to rise: a G6 stays locked, out of Attunement's reach
                // (operator, 2026-11-26: "unlock it here makes no sense" with Echo G6 locked; each Attunement drops a line 65%).
                if (lock >= 0 && lines[lock].grade < TALISMAN_INFO.maxGrade) return { unlock: true, phase: "unlock" };
                return { orb: "attunement", phase: "grades", accept: better };
            };
        }

        function plans(model, price, target = 1, exchange = "derangement") {
            // The modifier the route locks and puts at G6: the best special among the best talisman's four lines, when there is
            // one, else the best line (operator, 2026-11-25: Focus can roll an ordinary modifier, never a special, so the lock
            // belongs on the special even when an Experience line weighs more).
            const key = model.bestLines.find(h => model.special.has(h)) || model.bestLines[0];
            // Every special in the best talisman counts as the route's modifier (operator, 2026-11-26: "similar weight uniques
            // being overlooked"), the best first: the route takes whichever turns up first and keeps the one it locks.
            const keys = model.special.has(key) ? [key, ...model.beltSpecials.filter(h => h !== key)] : [key];
            const nameOfKey = h => TALISMAN_MODIFIERS.find(m => m.hrid === h)?.name || "";
            const keyName = keys.map(nameOfKey).filter(Boolean).join(" or "), keyNames = keys.map(nameOfKey).filter(Boolean);
            // The three-special finish needs two more specials worth something besides the route's own modifier.
            const threeSpecials = [...model.special].filter(h => h !== key && model.line(h, TALISMAN_INFO.maxGrade) > 0).length >= 2;
            const lockAt = share => ({ lock: lines => { if (lines.some(l => l.locked) || lines.length < 2) return -1;
                    let bi = -1, bv = 0; lines.forEach((l, i) => { const v = model.line(l.hrid, l.grade); if (v > bv) { bv = v; bi = i; } });
                    return bi >= 0 && bv >= share * model.bestSingle ? bi : -1; }, share });
            // Reforging until the grades could reach the target once focused (a roll kept when its grades are better, whatever
            // its types), then Focus Orbs for the types, which keep the grades.
            const gradesThenFocus = { orb: lines => (model.potential(lines) >= target * model.best - 1e-12 ? "focus" : "reforging"),
                accept: orb => (orb === "reforging" ? (c, cur) => model.potential(c) > model.potential(cur) + 1e-12 : (c, cur) => model.value(c) > model.value(cur) + 1e-12),
                phaseOf: orb => (orb === "reforging" ? "gradesReforge" : "focusTypes") };
            // Holding out for G6 lines on the Reforging Orbs, then Focus for the types (operator, 2026-12-26: "rules that hold
            // out for 2 or 3 G6 on the reforging spam could potentially be the cheapest path to 90%+ outcomes"). Only one line
            // can be locked at a time (operator, the same day), so the first G6 is locked and the others reforged until the
            // talisman holds `count` G6 lines, a roll kept when it has more of them; then the lock comes off (a Focus Orb
            // passes over a locked line) and Focus Orbs roll the types, which keep the grades.
            const holdNext = count => lines => {
                const top = TALISMAN_INFO.maxGrade, g6 = ls => ls.filter(l => l.grade >= top).length, locked = lines.findIndex(l => l.locked);
                if (g6(lines) >= count) return locked >= 0 ? { unlock: true, phase: "unlock" } : { orb: "focus", phase: "focusTypes", accept: (c, cur) => model.value(c) > model.value(cur) + 1e-12 };
                if (locked >= 0 && lines[locked].grade < top) return { unlock: true, phase: "unlock" };
                const first = lines.findIndex(l => l.grade >= top);
                if (first >= 0 && locked < 0) return { lock: first, phase: "plainLock" };
                return { orb: "reforging", phase: "gradesReforge", accept: (c, cur) => g6(c) > g6(cur) || (g6(c) === g6(cur) && model.potential(c) > model.potential(cur) + 1e-12) };
            };
            return [
                ...[2, 3].map(count => ({ key: `g6x${count}-focus`, name: `Lock the first G6 line, Reforging Orb until ${count} lines are G6, then unlock and Focus Orb for the types`,
                    route: true, next: holdNext(count), uses: ["reforging", "binding", "focus"] })),
                { key: "reforging", name: "Reforging Orb until it is good enough", orb: () => "reforging", uses: ["reforging"] },
                { key: "reforging-lock60", name: "Reforging Orb; lock the first line worth 60% of the best line, then keep reforging the rest", orb: () => "reforging", uses: ["reforging", "binding"], ...lockAt(0.6) },
                { key: "reforging-lock85", name: "Reforging Orb; lock the first line worth 85% of the best line, then keep reforging the rest", orb: () => "reforging", uses: ["reforging", "binding"], ...lockAt(0.85) },
                { key: "mutation-lock60", name: "Mutation Orb (two lines at a time); lock the first line worth 60% of the best line", orb: () => "mutation", uses: ["mutation", "binding"], ...lockAt(0.6) },
                { key: "reshaping", name: "Reshaping Orb until it is good enough (lines up to G4)", orb: () => "reshaping", uses: ["reshaping"], cap: 4 },
                { key: "reshaping-lock60", name: "Reshaping Orb; lock the first line worth 60% of the best line", orb: () => "reshaping", uses: ["reshaping", "binding"], cap: 4, ...lockAt(0.6) },
                { key: "reforge-focus", name: "Reforging Orb for the grades, then Focus Orb for the types; lock at 60%", uses: ["reforging", "focus", "binding"], ...gradesThenFocus, ...lockAt(0.6) },
                { key: "flow-attunement", name: "Community flowchart: grades first (Reforging, lock the best grade, Reshaping, Attunement), Exchange, then Focus for the types", route: true, next: flowNext(model, "attunement"),
                    uses: ["reforging", "binding", "reshaping", "attunement", "exchange", "focus"] },
                { key: "flow-mutation", name: "Community flowchart, with Mutation Orbs in place of Attunement Orbs", route: true, next: flowNext(model, "mutation"),
                    uses: ["reforging", "binding", "reshaping", "mutation", "exchange", "focus", "attunement"] },
                { key: "reforge-focus-nolock", name: "Reforging Orb for the grades, then Focus Orb for the types", uses: ["reforging", "focus"], ...gradesThenFocus },
                // Which orb rolls the other lines is not decided here: each is its own plan and the odds rank them.
                ...[["mutation", "Mutation Orbs"], ["reforging", "Reforging Orbs"], ["reshaping", "Reshaping Orbs"], ["focus", "Focus Orbs (types only, grades kept)"]].map(([o, label]) => ({ key: `keep-${o}`,
                    name: `Lock the best line it has, ${label} for the others, then Attunement Orbs for the grades`,
                    template: "Lock the best line it has, {orb} for the others, then Attunement Orbs for the grades", vars: { orb: label },
                    route: true, next: keepNext(model, o, target), uses: ["binding", o, "attunement"] })),
                ...[["reshaping", "Reshaping Orb"], ["reforging", "Reforging Orb"], ["mutation", "Mutation Orb"], ["focus", "Focus Orb"], ["attunement", "Attunement Orb"],
                    ["types+grades", "Reshaping Orbs for the types, then Attunement Orbs for the grades,"], ["mutation+grades", "Mutation Orbs for the types, then Attunement Orbs for the grades,"],
                    ["grades+focus", "Reforging Orbs for the grades, then Focus Orbs for the types,"], ["focus+grades", "Focus Orbs for the types, then Attunement Orbs for the grades,"],
                    ...(threeSpecials ? [["specials+grades", "Reforging Orbs for a special, Mutation Orbs for two specials and a wanted modifier, then Attunement Orbs for the grades,"]] : [])].map(([o, label]) => ({ key: `route-${o}`,
                    name: `${keyName || "The best modifier"} to G6 by lock and Exchange, then ${label} for the other three`,
                    template: "{mod} to G6 by lock and Exchange, then {orb} for the other three", vars: { mod: keyName, mods: keyNames, orb: label },
                    route: true, next: routeNext(model, price, o, { target, exchange, key, keys }), uses: ["exchange", "binding", ...(o === "types+grades" ? ["reshaping", "attunement"] : o === "mutation+grades" ? ["mutation", "attunement"] : o === "grades+focus" ? ["reforging", "focus"] : o === "focus+grades" ? ["focus", "attunement"] : o === "specials+grades" ? ["reforging", "mutation", "attunement"] : [o])] })),
                // The same route on three lines (operator, 2026-11-25): with the junk line locked only two lines are unlocked, so
                // one Exchange is a sure swap; the fourth line is added once the best modifier is locked at G6.
                ...[["reshaping", "Reshaping Orb"], ["types+grades", "Reshaping Orbs for the types, then Attunement Orbs for the grades,"], ["grades+focus", "Reforging Orbs for the grades, then Focus Orbs for the types,"]].map(([o, label]) => ({ key: `route3-${o}`, build: 3,
                    name: `${keyName || "The best modifier"} to G6 by lock and Exchange on three lines, then the fourth line, then ${label} for the other three`,
                    template: "{mod} to G6 by lock and Exchange on three lines, then the fourth line, then {orb} for the other three", vars: { mod: keyName, mods: keyNames, orb: label },
                    route: true, next: routeNext(model, price, o, { lines: 3, target, exchange, key, keys }), uses: ["exchange", "binding", ...(o === "types+grades" ? ["reshaping", "attunement"] : o === "grades+focus" ? ["reforging", "focus"] : [o])] })),
            ];
        }

        // The order a plan's steps are told in, whatever order a trial met them.
        const PHASE_ORDER = ["build", "keepLock", "keepRoll", "find", "lockKey", "six", "lockJunk", "unlock", "exchange", "relock", "addLine", "flowReforge", "flowLock", "flowReshape", "flowGrades",
            "flowExchange", "flowLockGood", "plainLock", "specialFind", "specialMut", "gradesReforge", "types", "focusTypes", "finishOne", "plainOrb", "grades"];
        const phaseRank = ph => { const i = PHASE_ORDER.indexOf(ph); return i < 0 ? PHASE_ORDER.length : i; };

        /**
          * The next thing `plan` does to the talisman `lines` ({ hrid, grade, locked }): { done } once it is worth `target` of the
          * best talisman, else one of { addLine }, { unlock }, { lock: index } (the lock moves there), or { orb, accept } where
          * `accept(candidate, current)` says whether the new roll is kept (null: kept when the talisman is worth more). Every
          * answer has a `phase`, the plan step it belongs to.
          */
        function step(plan, model, lines, target) {
            if (model.share(lines) >= target - 1e-12) return { done: true, phase: "done" };
            // A talisman short of the lines the plan starts from is built up first, the way the crafting odds run it (runRolls
            // adds them before the first step, so there this never fires). Operator, 2026-11-26: a one-line talisman was told to
            // use orbs.
            if (lines.length < (plan.build || TALISMAN_INFO.maxModifierCount)) return { addLine: true, phase: "build" };
            const act = (() => {
                if (plan.next) return plan.next(lines);
                if (plan.lock) { const li = plan.lock(lines); if (li >= 0) return { lock: li, phase: "plainLock" }; }
                const orb = plan.orb(lines);
                return { orb, phase: plan.phaseOf ? plan.phaseOf(orb) : "plainOrb", accept: plan.accept ? plan.accept(orb) : null };
            })();
            // Keep the ones it has: a roll that loses a kept special is never taken (operator, 2026-11-26: "the first result is
            // to keep the new roll and immediately roll it away" -- Focus rolled Overkill off and the plan still counted the
            // saving of keeping it). Every plan, every orb.
            if (act && act.orb && model.kept && model.kept.length) {
                const inner = act.accept || ((c, cur) => model.value(c) > model.value(cur) + 1e-12);
                return { ...act, accept: (c, cur) => model.kept.every(h => !cur.some(l => l.hrid === h) || c.some(l => l.hrid === h)) && inner(c, cur) };
            }
            return act;
        }

        /** The lock-and-Exchange route's hunt for one modifier on its own (find it, lock it, a G6 elsewhere, Exchange the G6
          *  onto it): what landing a special at G6 on another talisman takes, the saving when a talisman keeps it instead. */
        function routeFor(model, price, key, exchange = "derangement") { return routeNext(model, price, "attunement", { key, keys: [key], target: 1, exchange }); }

        return { valueModel, shareSpecials, plans, step, routeFor, PHASE_ORDER, phaseRank };
    }
    // END talismanPlanner
    // BEGIN talismanAdvisor (synced into the userscripts; edit userscripts/shared/talisman-advisor.js only)
    function talismanAdvisor(host) {
        const t = (s, v) => host.t(s, v);
        const talismans = new Map();
        let pkg = null, built = null, lastHtml = new WeakMap();
        const ORB_NAMES = { reforging: "Reforging Orb", reshaping: "Reshaping Orb", mutation: "Mutation Orb", focus: "Focus Orb", attunement: "Attunement Orb", exchange: "Exchange Orb", binding: "Binding Orb" };
        const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
        const isCombat = tl => !tl.talismanTypeHrid || /combat/.test(String(tl.talismanTypeHrid));
        const linesOf = (tl, mods) => (Array.isArray(mods) ? mods : tl.modifiers || []).map(m => ({ hrid: String(m.hrid || m.modifierHrid || ""), grade: Number(m.grade) || 1, locked: !!tl.lockedModifierHrid && String(m.hrid || m.modifierHrid) === String(tl.lockedModifierHrid) }));

        function setPackage(p) {
            pkg = p && p.schema === "metz-talisman-advice/1" && p.weights ? p : null;
            built = null;
            lastHtml = new WeakMap();
        }
        // The planner and value model for the package; rebuilt when the package or the equipped set changes.
        function model(exceptId, weights) {
            if (!pkg) return null;
            if (!built) built = { planner: talismanPlanner({ info: pkg.info || { maxGrade: 6, maxModifierCount: 4 }, modifiers: pkg.modifiers || [] }) };
            const context = [...talismans.values()].filter(tl => isCombat(tl) && Number(tl.slotIndex) > 0 && String(tl.id) !== String(exceptId)).map(tl => ({ modifiers: linesOf(tl) }));
            // The belt's slots (the package's belt): the best talisman shares the specials out across them, as on the site.
            // With the plan's "keep the ones it has", this talisman's own specials stay in its target, as on the site.
            const own = pkg.plan && pkg.plan.keepSpecials && exceptId != null && talismans.get(String(exceptId));
            // Its own best talisman (operator, 2026-12-29: "the belt from left to right if they have no specials, but obviously
            // if a talisman already has the special, it gets the related optimal talisman"): a sent plan says which specials
            // it was made with; otherwise they are shared out here as the simulator shares them.
            let mine = pkg.plan ? (Array.isArray(pkg.plan.mine) ? pkg.plan.mine : null) : null;
            // A special on a talisman that is not on the belt is had too (operator, 2026-12-29: "I already have it, and it
            // should know that"): it stays that talisman's, and no other talisman is aimed at it.
            const special = new Set((pkg.modifiers || []).filter(m => m.group === "special").map(m => m.hrid));
            const spare = [...talismans.values()].filter(tl => isCombat(tl) && !(Number(tl.slotIndex) > 0) && String(tl.id) !== String(exceptId) && linesOf(tl).some(l => special.has(l.hrid)));
            const spareHas = new Set(spare.flatMap(tl => linesOf(tl).map(l => l.hrid).filter(h => special.has(h))));
            if (!pkg.plan && exceptId != null && typeof built.planner.shareSpecials === "function") {
                const belt = [...talismans.values()].filter(tl => isCombat(tl) && Number(tl.slotIndex) > 0).sort((a, b) => Number(a.slotIndex) - Number(b.slotIndex));
                const at = belt.findIndex(tl => String(tl.id) === String(exceptId)), me = talismans.get(String(exceptId)), list = belt.map(tl => ({ modifiers: linesOf(tl) }));
                const all = [...(at >= 0 ? list : [...list, me ? { modifiers: linesOf(me) } : null]), ...spare.map(tl => ({ modifiers: linesOf(tl) }))];
                mine = built.planner.shareSpecials(weights || pkg.weights, all)[at >= 0 ? at : list.length] || [];
            } else if (Array.isArray(mine) && spareHas.size) {
                const own = new Set(exceptId != null && talismans.get(String(exceptId)) ? linesOf(talismans.get(String(exceptId))).map(l => l.hrid) : []);
                mine = mine.filter(h => !spareHas.has(h) || own.has(h));
            }
            return { planner: built.planner, m: built.planner.valueModel(weights || pkg.weights, context, { slots: Number(pkg.belt && pkg.belt.slots) || null, keep: own ? linesOf(own).map(l => l.hrid) : null, mine }) };
        }
        // The talisman in the units it was not ranked by (operator, 2026-11-26: always show XP / h and the pace, run time for
        // a dungeon). The simulator measures every line in all of them (weightsBy, site 1.0.55 on); the run time is worked
        // from the pace against the run with no talismans the weights were measured on (baseline).
        const mmss = s => { const a = Math.round(Math.abs(s)); return `${Math.floor(a / 60)}:${String(a % 60).padStart(2, "0")}`; };
        function others(tl) {
            const by = pkg && pkg.weightsBy, metric = pkg && pkg.metric, out = [];
            if (!by) return out;
            const val = key => { const w = by[key]; if (!w) return null; const mm = model(tl.id, w); return mm ? mm.m.value(linesOf(tl)) : null; };
            if (metric !== "xp") { const v = val("xp"); if (v != null) out.push(`${fmt(v)} ${t("XP / h")}`); }
            if (metric !== "eph") {
                const v = val("eph"), b = pkg.baseline || {};
                if (v != null) {
                    let s = `${fmt(v)} ${t(pkg.paceUnit || "encounters / h")}`;
                    const runs = Number(b.clearsPerHour) + Number(b.failedPerHour || 0);
                    if (b.dungeon && runs > 0 && runs + v > 0) { const d = 3600 / runs - 3600 / (runs + v); s += ` (${t(d >= 0 ? "{t} faster a run" : "{t} slower a run", { t: mmss(d) })})`; }
                    out.push(s);
                }
            }
            return out;
        }
        function setAll(list) { talismans.clear(); for (const tl of Array.isArray(list) ? list : []) if (tl && tl.id != null) talismans.set(String(tl.id), tl); }
        function update(end, deleted) {
            for (const tl of Array.isArray(end) ? end : []) if (tl && tl.id != null) talismans.set(String(tl.id), tl);
            for (const id of Array.isArray(deleted) ? deleted : []) talismans.delete(String(id));
        }

        const nameOf = h => (pkg && (pkg.modifiers || []).find(m => m.hrid === h) || {}).name || String(h).split("/").pop().replace(/_/g, " ");
        // A window's lines: [{ name, grade }], read off the rows the game draws.
        function readRows(box, rowSel, labelSel, gradeSel) {
            return [...box.querySelectorAll(rowSel)].filter(row => !row.classList.contains("mtal-head")).map(row => {
                const label = row.querySelector(labelSel), g = row.querySelector(gradeSel);
                const name = label ? [...label.childNodes].filter(n => n.nodeType === 3).map(n => n.nodeValue).join("").trim() : "";
                const m = /G\s*(\d)/.exec(g ? g.textContent : "");
                return { row, name, grade: m ? Number(m[1]) : 0 };
            });
        }
        // The talisman these lines belong to: same grades in order (and the same pending grades when a roll waits), then
        // the names when that is not enough.
        function findTalisman(rows, pendingRows) {
            const same = (mods, rs) => Array.isArray(mods) && mods.length === rs.length && mods.every((m, i) => Number(m.grade) === rs[i].grade);
            let c = [...talismans.values()].filter(tl => isCombat(tl) && same(tl.modifiers, rows));
            if (pendingRows && pendingRows.length) { const p = c.filter(tl => same(tl.pendingModifiers, pendingRows)); if (p.length) c = p; }
            if (c.length > 1) { const byName = c.filter(tl => tl.modifiers.every((m, i) => nameOf(m.hrid || m.modifierHrid).toLowerCase() === rows[i].name.toLowerCase())); if (byName.length) c = byName; }
            return c.length === 1 ? c[0] : null;
        }
        const fmt = v => { const a = Math.abs(v); return a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : v.toFixed(3); };
        const pct = v => `${(100 * v).toFixed(v < 0.1 ? 1 : 0)}%`;
        const unit = () => (pkg && pkg.unit) || "";
        // What the window's worth is shown in (operator, 2026-11-26: "show the clears/hr worth instead of just the XP"): the
        // plan's own unit, or any unit the simulator measured (weightsBy). Only the numbers and colours follow it; the plan's
        // steps and verdicts stay on the weights the plan was made with. Kept per browser.
        let view = "plan"; try { view = localStorage.getItem("mtal-view") || "plan"; } catch (_e) { /* none */ }
        const UNIT_OF = { xp: "XP / h", profit: "coins / h" };
        const viewKey = () => (view !== "plan" && pkg && pkg.weightsBy && pkg.weightsBy[view] && view !== pkg.metric ? view : "plan");
        const viewUnit = () => (viewKey() === "plan" ? unit() : viewKey() === "eph" ? (pkg.paceUnit || "encounters / h") : UNIT_OF[viewKey()]);
        const viewModel = (tl, mm) => (viewKey() === "plan" ? mm : model(tl.id, pkg.weightsBy[viewKey()]) || mm);
        const viewSwitch = () => {
            const by = pkg && pkg.weightsBy; if (!by) return "";
            const keys = ["eph", "xp", "profit"].filter(k => by[k] && Object.keys(by[k]).length), on = viewKey() === "plan" ? pkg.metric : viewKey();
            if (keys.length < 2) return "";
            const label = k => (k === "eph" ? (pkg.paceUnit || "encounters / h") : UNIT_OF[k]);
            return `<div class="mtal-view">${esc(t("Worth in:"))} ${keys.map(k => `<button type="button" class="mtal-btn${k === on ? " mtal-on" : ""}" data-mtal-view="${k}">${esc(t(label(k)))}</button>`).join("")}</div>`;
        };
        // Clearing the advice in the game (operator, 2026-11-26): the plan alone, or everything until the next Send to game.
        // cls: the game's own button classes in the talisman window (they look like Appearance), ours elsewhere.
        // Import weights (operator, 2026-12-29: "an import weights button in game ... someone can import weights someone
        // else generated for them"): a file saved from the simulator's Talisman Stat Weighting, with or without weights held.
        const importButton = (cls = "mtal-btn") => (typeof host.importWeights !== "function" ? "" : ` <button type="button" class="${cls}" data-mtal-import="1" title="${esc(t("Load a weights file saved from the simulator's Talisman Stat Weighting"))}">${esc(t("Import weights"))}</button>`);
        const pickFile = () => { const inp = document.createElement("input"); inp.type = "file"; inp.accept = ".json,application/json"; inp.style.display = "none";
            inp.addEventListener("change", () => { const f = inp.files && inp.files[0]; inp.remove(); if (!f) return;
                f.text().then(text => { let file = null; try { file = JSON.parse(text); } catch (_e) { file = null; }
                    const a = file && file.schema === "metz-talisman-weights-file/1" ? file.advice : null;
                    if (!a || a.schema !== "metz-talisman-advice/1" || !a.weights || typeof a.weights !== "object") { window.alert(t("This is not a weights file from the Metz Combat Simulator.")); return; }
                    return host.importWeights({ advice: { ...a, plan: null, at: new Date().toISOString() }, kernel: file.kernel && file.kernel.v && file.kernel.data ? file.kernel : null });
                }).catch(error => { if (host.log) host.log("talisman weights import", error); }); });
            (document.body || document.documentElement).appendChild(inp); inp.click(); };
        const clearButtons = (withPlan, cls = "mtal-btn") => (typeof host.clear !== "function" || !pkg ? "" : " "
            + (withPlan && pkg.plan ? `<button type="button" class="${cls}" data-mtal-clear="plan" title="${esc(t("Stop showing this crafting plan in the game; the weights stay"))}">${esc(t("Clear plan"))}</button>` : "")
            + `<button type="button" class="${cls}" data-mtal-weights="1" title="${esc(t("Every modifier's worth at each grade on these weights"))}">${esc(t("View weights"))}</button>`
            + `<button type="button" class="${cls}" data-mtal-clear="all" title="${esc(t("Stop showing the simulator's talisman advice in the game until the next Send to game"))}">${esc(t("Clear weights"))}</button>`);
        // A plan worked out in the game itself (operator, 2026-12-29: "add the in game crafting solver ... It'd still need to
        // have weights sent from the site"): the button asks for the coins to spend and the script's solver does the rest.
        // The prices are the host's (its own market prices) or the ones the simulator sent with the weights.
        const ROLL_ORBS = ["reforging", "reshaping", "mutation", "focus", "attunement", "exchange"];
        const orbPrices = () => { if (!pkg) return null; let p = null; try { p = typeof host.prices === "function" ? host.prices(pkg) : pkg.orbPrices; } catch (_e) { p = null; }
            return p && ROLL_ORBS.some(k => p[k] != null) ? p : null; };
        // The best talisman this one is measured against, as a card in the game's tooltip look above the panel (operator,
        // 2026-12-29: "an image of what the 'best' talisman ... is"; "a tooltip in the game's style"; "Above the green box
        // is probably a good place for it").
        const bestCard = dm => { const lines = (dm.m.bestLines || []), top = (pkg.info && pkg.info.maxGrade) || 6;
            return !lines.length ? "" : `<div class="mtal-best"><b>${esc(t("Best for this talisman"))}</b>`
                + lines.map(h => `<span class="mtal-best-row"><span class="${dm.m.special && dm.m.special.has(h) ? "mtal-best-special" : ""}">${esc(t(nameOf(h)))}</span> <span class="mtal-g6">[G${top}]</span></span>`).join("") + `</div>`; };
        const canSolve = () => !!(pkg && host.solver && typeof host.solver.solve === "function");
        const solveButton = (tl, step) => (!canSolve() || host.solver.working(tl.id) ? "" : `<button type="button" class="mtal-btn" data-mtal-plan="solve" data-tid="${esc(tl.id)}" data-left="${esc(step && step.solver && step.solver.set ? coinsText(step.solver.left) : "")}"${host.solver.busy() || !orbPrices() ? " disabled" : ""} title="${esc(t("Work out the best use of a coin budget on this talisman, here in the game"))}">${esc(t("Work out a plan here"))}</button>`);
        const solveLine = tl => { if (!canSolve()) return "";
            const w = host.solver.working(tl.id);
            if (w) return `<div class="mtal-muted">${esc(w.total ? t("Working out a plan here: {done} of {total}", { done: w.done, total: w.total }) : t("Working out a plan here…"))}<div class="mtal-bar"><i style="width:${w.total ? Math.round(100 * w.done / w.total) : 0}%"></i></div></div>`;
            const why = host.solver.failed(tl.id);
            const note = why === "kernel" ? t("The solver has not reached the game yet: use Send to game on the simulator once more.") : why ? t("The plan could not be worked out here.")
                : !orbPrices() ? t("No orb prices to work a plan out with: use Send to game on the simulator once more.") : "";
            return note ? `<div class="mtal-muted">${esc(note)}</div>` : ""; };
        // The weights themselves (operator, 2026-12-26: "currently all you get is a line telling you they exist"): View
        // weights opens every modifier's worth at each grade, best first, in the unit of the Worth in: switch. What the
        // simulator sent, drawn; nothing is asked of the game.
        let showWeights = false;
        function drawWeights() {
            let box = document.getElementById("mtal-weights");
            if (!showWeights || !pkg) { if (box) box.remove(); return; }
            const w = (viewKey() === "plan" ? pkg.weights : pkg.weightsBy[viewKey()]) || {}, max = Number(pkg.info && pkg.info.maxGrade) || 6, mm = model(null, w);
            const rows = (pkg.modifiers || []).map(m => ({ h: m.hrid, g: Array.from({ length: max }, (_v, i) => Number((w[m.hrid] || [])[i]) || 0) })).sort((a, b) => b.g[max - 1] - a.g[max - 1] || Math.max(...b.g) - Math.max(...a.g));
            const html = `<div class="mtal-w-head"><b>${esc(t("Weights for {who}, {zone}", { who: pkg.player || "", zone: pkg.zone || "" }))}</b><span class="mtal-muted">${esc(t(viewUnit()))}</span><button type="button" class="mtal-btn" data-mtal-weights="1">${esc(t("Close"))}</button></div>`
                + viewSwitch()
                + `<table><thead><tr><th>${esc(t("Modifier"))}</th>${rows.length ? rows[0].g.map((_v, i) => `<th class="mtal-g${i + 1}">G${i + 1}</th>`).join("") : ""}</tr></thead><tbody>`
                + rows.map(x => { const r = mm ? rankOf(mm, x.h).r : 0, q = !Math.max(...x.g) ? "mtal-q-none" : r && r <= 4 ? "mtal-q-top" : r && r <= 10 ? "mtal-q-good" : "";
                    return `<tr><td class="${q}">${esc(t(nameOf(x.h)))}</td>${x.g.map(v => `<td>${v ? fmt(v) : "\u2013"}</td>`).join("")}</tr>`; }).join("") + "</tbody></table>";
            if (!box) { box = document.createElement("div"); box.id = "mtal-weights"; document.body.appendChild(box); }
            if (lastHtml.get(box) !== html) { box.innerHTML = html; lastHtml.set(box, html); }
        }
        // The questions for clicks against the plan, per window; one listener, before the game's own (capture on document).
        const guards = new WeakMap();
        let guarding = false;
        const listenGuard = () => {
            if (guarding) return;
            guarding = true;
            document.addEventListener("click", e => {
                const b = e.target && e.target.closest && e.target.closest("button"), modal = b && b.closest('[class*="TalismanModal_talismanModal"]');
                const ask = modal && guards.get(modal) && guards.get(modal).get(b);
                if (!ask || !pkg || !pkg.plan) return;
                if (passing === b) { passing = null; return; } // "Do it anyway": the click goes on to the game
                e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
                askAgainst(ask, () => { passing = b; b.click(); });
            }, true);
        };
        // The question, styled like the advice (operator, 2026-11-26: "let's style those confirmation boxes"): Follow the
        // plan is focused, so Enter or Escape keeps to the plan; Do it anyway sends the click on.
        let passing = null;
        function askAgainst(text, go) {
            const old = document.getElementById("mtal-ask"); if (old) old.remove();
            const box = document.createElement("div"); box.id = "mtal-ask";
            box.innerHTML = `<div class="mtal-ask-card" role="alertdialog" aria-modal="true" aria-labelledby="mtal-ask-h"><div class="mtal-ask-h" id="mtal-ask-h">${esc(t("Against the plan"))}</div>`
                + `<div class="mtal-ask-text">${esc(text)}</div><div class="mtal-ask-btns"><button type="button" class="mtal-ask-go">${esc(t("Do it anyway"))}</button>`
                + `<button type="button" class="mtal-ask-keep">${esc(t("Follow the plan"))}</button></div></div>`;
            const close = () => { box.remove(); document.removeEventListener("keydown", keys, true); };
            const keys = e => { if (e.key === "Escape" || e.key === "Enter") { e.preventDefault(); e.stopPropagation(); close(); if (e.key === "Enter" && document.activeElement === box.querySelector(".mtal-ask-go")) go(); } else if (e.key !== "Tab") e.stopPropagation(); };
            box.addEventListener("click", e => { e.stopPropagation(); if (e.target === box || e.target.closest(".mtal-ask-keep")) close(); else if (e.target.closest(".mtal-ask-go")) { close(); go(); } });
            document.addEventListener("keydown", keys, true);
            document.body.appendChild(box);
            box.querySelector(".mtal-ask-keep").focus();
        }
        let clicks = false;
        const listenClicks = () => {
            if (clicks || (typeof host.clear !== "function" && typeof host.toSite !== "function" && typeof host.importWeights !== "function")) return;
            clicks = true;
            document.addEventListener("click", e => {
                // With both scripts installed the panel's buttons are the leading script's: the other one answering too
                // asked for the coins twice and worked the plan out twice (operator, 2026-12-29).
                if (typeof host.yield === "function" && host.yield()) return;
                const pickView = e.target && e.target.closest && e.target.closest("button[data-mtal-view]");
                if (pickView) {
                    e.preventDefault(); e.stopPropagation();
                    const k = pickView.getAttribute("data-mtal-view"); view = pkg && k === pkg.metric ? "plan" : k;
                    try { localStorage.setItem("mtal-view", view); } catch (_e) { /* fine */ }
                    draw(); return;
                }
                const send = e.target && e.target.closest && e.target.closest("button[data-mtal-site]");
                if (send) {
                    e.preventDefault(); e.stopPropagation();
                    const modal = send.closest('[class*="TalismanModal_talismanModal"]'), tl = modal && modalTalisman.get(modal);
                    if (tl) { try { host.toSite(tl); sentAt.set(modal, Date.now()); setTimeout(draw, 4100); draw(); } catch (error) { if (host.log) host.log("talisman to simulator", error); } }
                    return;
                }
                const ib = e.target && e.target.closest && e.target.closest("button[data-mtal-import]");
                if (ib && typeof host.importWeights === "function") { e.preventDefault(); e.stopPropagation(); pickFile(); return; }
                const wb = e.target && e.target.closest && e.target.closest("button[data-mtal-weights]");
                if (wb) { e.preventDefault(); e.stopPropagation(); showWeights = !showWeights; drawWeights(); return; }
                const pb = e.target && e.target.closest && e.target.closest("button[data-mtal-plan]");
                if (pb && host.solver) { e.preventDefault(); e.stopPropagation();
                    try { if (pb.getAttribute("data-mtal-plan") === "solve") {
                            const tl = talismans.get(String(pb.getAttribute("data-tid"))), mm = tl && model(tl.id), prices = orbPrices();
                            const v = tl && mm && prices ? parseCoins(window.prompt(t("Coins to spend on this talisman (for example 1.5B or 800M)"), pb.getAttribute("data-left") || "")) : null;
                            // The most a 1% of the best talisman may cost (operator, 2026-12-29: "if it doesnt value coins spent, then
                            // it's not a cost efficiency tool at all"); the last answer is offered again. 0: no price, the budget alone decides.
                            let per = 0;
                            if (v > 0) { let last = "100M"; try { last = window.localStorage.getItem("mtal.perPoint") || last; } catch (_e) { /* no storage */ }
                                const asked = window.prompt(t("The most to pay for 1% of the best talisman (for example 100M; 0 for no limit)"), last);
                                if (asked == null) return; per = parseCoins(asked) || 0;
                                try { window.localStorage.setItem("mtal.perPoint", per > 0 ? coinsText(per) : "0"); } catch (_e) { /* no storage */ } }
                            if (v > 0) host.solver.solve({ tl, lines: linesOf(tl), mods: pkg.modifiers || [], model: mm.m, budget: v, prices, perPoint: per }).then(() => { lastHtml = new WeakMap(); draw(); }, () => {});
                        } else if (pb.getAttribute("data-mtal-plan") === "attach") host.solver.attach(pb.getAttribute("data-set"), pb.getAttribute("data-tid"));
                        else { const v = parseCoins(window.prompt(t("Coins left for this talisman (for example 1.5B or 800M)"), pb.getAttribute("data-left") || "")); if (v != null) host.solver.setLeft(pb.getAttribute("data-set"), v); }
                    } catch (error) { if (host.log) host.log("talisman plan", error); }
                    lastHtml = new WeakMap(); draw(); return; }
                const b = e.target && e.target.closest && e.target.closest("button[data-mtal-clear]");
                if (!b) return;
                e.preventDefault(); e.stopPropagation();
                try { host.clear(b.getAttribute("data-mtal-clear")); } catch (error) { if (host.log) host.log("talisman advice clear", error); }
            }, true);
        };
        const modalTalisman = new WeakMap(), sentAt = new WeakMap();
        // The docked advice panels, one per talisman window, kept beside it every frame while it is open (it can be dragged).
        const docks = new Map(), DOCK_W = 360;
        // The window's visible frame: the outermost box around the talisman content that is not the full-width layer the
        // game puts windows in (operator, 2026-11-26: Modal_modalContainer is that layer, so the panel found no room).
        function frameOf(modal) {
            let f = modal;
            for (let p = modal.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
                if (p.getBoundingClientRect().width >= window.innerWidth * 0.9) break;
                f = p;
            }
            return f;
        }
        function placeDock(modal, dock) {
            // Lined up with the window's visible frame (the game's Modal_modalContainer around the talisman content, which
            // has padding of its own: the content's edges left the panel 24 px high, operator 2026-11-26).
            const frame = frameOf(modal);
            // Bottom right by default, so the instructions sit by Reroll; top left when the right has no room (the bottom left
            // sat on the orb list the picker opens). Operator, 2026-11-26.
            const r = frame.getBoundingClientRect(), onRight = window.innerWidth - r.right >= DOCK_W + 16;
            const left = Math.round(onRight ? r.right + 10 : r.left - DOCK_W - 10), top = Math.max(8, Math.round(onRight ? r.bottom - dock.offsetHeight : r.top));
            if (dock.style.left !== `${left}px`) dock.style.left = `${left}px`;
            if (dock.style.top !== `${top}px`) dock.style.top = `${top}px`;
        }
        let docking = false;
        const followDocks = () => {
            for (const [modal, dock] of docks) { if (!modal.isConnected || !dock.isConnected) { dock.remove(); docks.delete(modal); } else placeDock(modal, dock); }
            if (docks.size) requestAnimationFrame(followDocks); else docking = false;
        };
        // A tick changes no element, so the page is drawn again on every checkbox change in a talisman window.
        let ticks = false;
        const listenTicks = () => { if (ticks) return; ticks = true;
            document.addEventListener("change", e => { if (e.target && e.target.closest && e.target.closest('[class*="TalismanModal_talismanModal"]')) draw(); }, true); };

        // What to do next with this talisman: the plan's step when a plan was sent, else nothing beyond the worth.
        // The solver's answer (host.solver) in the shape of a plan's step. The roll decision is the solver's own (accept).
        const coinsText = v => { const a = Math.abs(v); return a >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : a >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : a >= 1e3 ? `${Math.round(v / 1e3)}k` : String(Math.round(v)); };
        function solverStep(sv, tl, as) {
            const lines = as || linesOf(tl), base = { solver: sv, lines, act: sv.accept ? { accept: (cand, l, more) => sv.accept(cand, l, more) } : null };
            if (sv.none) return { solver: sv, kind: "none", done: true, text: t("No crafting plan was sent for this talisman.") };
            if (sv.loading) return { solver: sv, kind: "wait", done: true, text: t("Reading the plan…") };
            if (sv.act === "error") return { solver: sv, kind: "wait", done: true, text: t("The plan sent from the simulator could not be read. Send it again.") };
            if (sv.act === "stop") return { ...base, kind: "done", done: true, text: sv.why === "budget" ? t("Stop: the budget for this talisman is spent.") : t("Stop: nothing more is worth its cost with the coins left.") };
            if (sv.act === "build" || sv.act === "addLine") return { ...base, kind: "addLine", text: t("Upgrade: add a line with talisman cores.") };
            if (sv.act === "unlock") return { ...base, kind: "unlock", text: t("Unlock the locked line (free)."), unlock: true };
            if (sv.act === "lock") return { ...base, kind: "lock", text: t("Lock {mod} with a Binding Orb.", { mod: nameOf(lines[sv.lock] && lines[sv.lock].hrid) }), lock: sv.lock };
            const focusHrids = sv.act === "focus" ? sv.focus : null;
            return { ...base, kind: "orb", orb: sv.act, focusHrids, focus: focusHrids ? focusHrids.map(h => t(nameOf(h))) : null,
                text: t(/^[AEIOU]/.test(ORB_NAMES[sv.act] || "") ? "Use an {orb}." : "Use a {orb}.", { orb: t(ORB_NAMES[sv.act] || sv.act) }) };
        }
        const parseCoins = text => { const m = /^\s*([\d.,]+)\s*([kmb]?)\s*$/i.exec(String(text || "")); if (!m) return null; const v = Number(m[1].replace(/,/g, "")) * ({ k: 1e3, m: 1e6, b: 1e9 }[m[2].toLowerCase()] || 1); return Number.isFinite(v) && v >= 0 ? v : null; };

        function nextStep(tl, mm) {
            // The simulator's roll-by-roll answer leads when one was sent for this talisman; a named plan shows otherwise.
            const sv = host.solver ? host.solver.step(tl, linesOf(tl), l => mm.m.line(l.hrid, l.grade)) : null;
            // A plan worked out here was made for the best talisman of that moment (operator, 2026-12-29: with Smite equipped
            // again the window "still wants reshaping orbs", from a plan made while Smite was this talisman's target). When
            // the best talisman has changed since (other talismans, other weights), the plan is not followed.
            if (sv && sv.madeHere && sv.best > 0 && Math.abs(sv.best - mm.m.best) > 1e-6 * sv.best)
                return { solver: { set: sv.set, left: sv.left, budget: sv.budget }, kind: "wait", done: true, text: t("This plan was worked out for a different best talisman. Press Work out a plan here to make a new one.") };
            if (sv && !(sv.none && pkg && pkg.plan)) return solverStep(sv, tl);
            if (!pkg || !pkg.plan) return null;
            const p = pkg.plan, price = k => { const v = (p.prices || {})[k]; return v == null ? Infinity : Number(v); };
            const plan = mm.planner.plans(mm.m, price, Number(p.target) || 1, p.exchange || "derangement").find(x => x.key === p.key);
            if (!plan) return { text: t("The plan sent from the simulator is not known to this version of the script.") };
            const lines = linesOf(tl), act = mm.planner.step(plan, mm.m, lines, Number(p.target) || 1);
            // The step's own modifier in its text: "Roll until Smite or Echo shows up", "Lock Echo" (the plan's phases carry
            // {mod} from site 1.0.58 on; an older plan's text is shown as it came).
            const names = act.keys ? act.keys.map(h => t(nameOf(h))).reduce((a, b) => (a ? t("{a} or {b}", { a, b }) : b), "") : act.key ? t(nameOf(act.key)) : (p.mod || "");
            const why = String((p.phases || {})[act.phase] || "").split("{mod}").join(names);
            if (act.done) return { kind: "done", done: true, text: t("Done: this talisman reaches the plan's target ({p} of the best).", { p: pct(Number(p.target) || 1) }) };
            if (act.addLine) return { kind: "addLine", text: t("Upgrade: add a line with talisman cores."), why };
            if (act.unlock) return { kind: "unlock", text: t("Unlock the locked line (free)."), why, unlock: true };
            if (act.lock != null) return { kind: "lock", text: t("Lock {mod} with a Binding Orb.", { mod: nameOf(lines[act.lock] && lines[act.lock].hrid) }), why, lock: act.lock };
            // A Focus Orb asks which modifiers to favour: the 10 worth most at G6 (not specials), the set the crafting odds
            // assume (zoneTalismanRolls focusSet).
            // The plan's own set when the simulator sent one (site 1.0.56 on: the count that did best, 1 to 10).
            const focusHrids = act.orb === "focus" ? (Array.isArray(p.focus) && p.focus.length ? p.focus
                : (pkg.modifiers || []).filter(m => m.group !== "special").map(m => ({ h: m.hrid, v: mm.m.line(m.hrid, 6) })).filter(x => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 10).map(x => x.h)) : null;
            const sent = act.orb === "focus" && Array.isArray(p.focus) && p.focus.length ? p.focus.map(h => t(nameOf(h))) : null;
            const focus = sent || (act.orb === "focus" ? (pkg.modifiers || []).filter(m => m.group !== "special").map(m => ({ name: m.name, v: mm.m.line(m.hrid, 6) })).filter(x => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 10).map(x => t(x.name)) : null);
            return { kind: "orb", orb: act.orb, focus, focusHrids, text: t(/^[AEIOU]/.test(ORB_NAMES[act.orb] || "") ? "Use an {orb}." : "Use a {orb}.", { orb: t(ORB_NAMES[act.orb] || act.orb) }), why, act, lines };
        }

        function drawModal(modal) {
            guards.delete(modal);
            const sections = [...modal.querySelectorAll(":scope > section")];
            if (!sections.length) return;
            const current = readRows(sections[0], '[class*="TalismanModal_modifierRow"]', '[class*="TalismanModal_modifierLabel"]', '[class*="TalismanModal_grade"]');
            const pendingBox = sections.find(s => s.querySelector('[class*="TalismanModal_decisionActions"]'));
            const pending = pendingBox ? readRows(pendingBox, '[class*="TalismanModal_modifierRow"]', '[class*="TalismanModal_modifierLabel"]', '[class*="TalismanModal_grade"]') : null;
            let panel = modal.querySelector(":scope > .mtal-panel");
            const head = modal.querySelector(":scope > header");
            // Our buttons: a second row beside the icon, under the title and Appearance, the two rows lined up with the icon's
            // top and bottom (operator, 2026-11-26), in Appearance's own button look.
            const meta = (pkg && typeof host.clear === "function") || typeof host.toSite === "function" || typeof host.importWeights === "function"
                ? (head ? [...head.querySelectorAll(":scope > button, :scope > * > button")].find(b => !b.closest(".mtal-meta") && b.textContent.trim()) || null : null) : null;
            const tl = current.length ? findTalisman(current, pending) : null;
            modalTalisman.set(modal, tl);
            for (const r of modal.querySelectorAll(".mtal-meta")) if (!meta || r.previousElementSibling !== meta) r.remove();
            for (const h of modal.querySelectorAll(".mtal-wrap")) h.classList.remove("mtal-wrap");
            if (!meta) for (const c of ["mtal-hgrid", "mtal-h-icon", "mtal-h-title", "mtal-h-app"]) for (const el of modal.querySelectorAll("." + c)) el.classList.remove(c);
            // With or without advice: Send to simulator works before any weights reach the game.
            if (meta) {
                let row = meta.parentElement.querySelector(":scope > .mtal-meta");
                if (!row) { row = document.createElement("span"); row.className = "mtal-meta"; meta.insertAdjacentElement("afterend", row); }
                // The header as a grid: the icon over both rows, the title and Appearance on the first, our buttons on the second.
                const box = meta.parentElement, icon = box.firstElementChild, title = meta.previousElementSibling;
                if (icon && title && icon !== title && icon !== meta) {
                    if (!box.classList.contains("mtal-hgrid")) box.classList.add("mtal-hgrid");
                    if (!icon.classList.contains("mtal-h-icon")) icon.classList.add("mtal-h-icon");
                    if (!title.classList.contains("mtal-h-title")) title.classList.add("mtal-h-title");
                    if (!meta.classList.contains("mtal-h-app")) meta.classList.add("mtal-h-app");
                }
                const native = String(meta.className || "").split(/\s+/).filter(c => c && !/^mtal-|selected|active|disabled/i.test(c)).join(" ") || "mtal-btn";
                const bh = (tl && typeof host.toSite === "function" ? `<button type="button" class="${native}" data-mtal-site="1" title="${esc(t("Send this talisman to the simulator's Talisman Crafting, to find the best way on from it"))}">${esc(sentAt.get(modal) && Date.now() - sentAt.get(modal) < 4000 ? t("Sent") : t("Send to simulator"))}</button>` : "")
                    + clearButtons(true, native) + importButton(native);
                if (lastHtml.get(row) !== bh) { row.innerHTML = bh; lastHtml.set(row, bh); }
            }
            const mm = tl ? model(tl.id) : null;
            let html;
            if (!pkg || !tl || !mm) keepHeads(modal, []);
            // No header row to put our buttons in (the game's window as it is now): Import weights goes in the panel, on its
            // own when no weights are held.
            if (!pkg) html = meta || !importButton() ? "" : `<div class="mtal-view">${importButton().trim()}</div>`;
            else if (!tl || !mm) html = `<div class="mtal-muted">${esc(t("Talisman advice: this talisman was not found in the game's messages yet. Reload the game page once."))}</div>`;
            else {
                const lines = linesOf(tl), value = mm.m.value(lines), share = mm.m.share(lines);
                // dm: the model the window shows (the unit picked under the advice); mm stays the plan's.
                const dm = viewModel(tl, mm), atSix = ls => ls.map(l => ({ ...l, grade: 6 }));
                // A line's worth is its share of the best talisman, so the lines add up to the talisman's own share (operator,
                // 2026-12-27; against the best single line a G3 line read 46% on a talisman worth 24%).
                const parts = dm.m.parts(lines);
                current.forEach((r, i) => mark(r.row, lines[i] ? parts[i] : 0, dm.m.best, lines[i], dm));
                const heads = [heading(current, '[class*="TalismanModal_modifierLabel"]', '[class*="TalismanModal_value"]')];
                const step = nextStep(tl, mm);
                let verdict = "", rollLine = "", after = null;
                // What the next step presses, outlined (operator, 2026-11-26: "upgrade should be highlighted"): the roll
                // decision, else Upgrade, the orb picker until the plan's orb is chosen and then Reroll, or with the Binding
                // Orb chosen the line's Lock / Unlock. Everything else outlined before is cleared.
                const picks = new Set();
                // A click that goes against the plan asks first (operator, 2026-11-26): element -> the question.
                const against = new Map();
                if (pending && tl.pendingModifiers) {
                    const cand = linesOf(tl, tl.pendingModifiers);
                    const candParts = dm.m.parts(cand);
                    pending.forEach((r, i) => mark(r.row, cand[i] ? candParts[i] : 0, dm.m.best, cand[i], dm));
                    // What the new roll's modifiers are worth now and with every line at G6 (operator, 2026-11-26).
                    rollLine = t("New roll: {a} of the best now, {b} with every line at G6", { a: pct(dm.m.share(cand)), b: pct(dm.m.share(atSix(cand))) });
                    heads.push(heading(pending, '[class*="TalismanModal_modifierLabel"]', '[class*="TalismanModal_value"]'));
                    // The plan's own rule decides when its step is the orb that made the roll; otherwise the worth does, and a
                    // tie (within 0.05% of the best talisman) picks neither button (operator, 2026-11-26: a 0 → 0 roll had Keep
                    // Current outlined as if the plan wanted it).
                    // The game lists a new roll in its own order (operator, 2026-11-26: after an Exchange, Echo G6 came back
                    // third while it is second on the talisman), and the plan's rules read lines by position: the roll is put
                    // in the talisman's order, line by line by modifier, before a rule judges it.
                    const aligned = (() => { const rest = cand.slice(), out = lines.map(l => { const i = rest.findIndex(c => c.hrid === l.hrid); return i >= 0 ? rest.splice(i, 1)[0] : null; });
                        return out.map(x => x || rest.shift()); })();
                    const cv = mm.m.value(cand), planRule = step && step.act && step.act.accept;
                    const tie = !planRule && Math.abs(mm.m.share(cand) - share) < 0.0005;
                    const take = tie ? null : planRule ? planRule(aligned, lines, cv > value + 1e-13) : cv > value;
                    verdict = tie ? t("Either: the new roll is worth the same ({a} → {b}).", { a: fmt(value), b: fmt(cv) })
                        : take && cv < value ? t("Use New Roll: it is worth less now ({a} → {b}), but the plan does better from it.", { a: fmt(value), b: fmt(cv) })
                        : take ? t("Use New Roll: it moves the plan on ({a} → {b}).", { a: fmt(value), b: fmt(cv) }) : t("Keep Current: the new roll does not move the plan on ({a} → {b}).", { a: fmt(value), b: fmt(cv) });
                    // The plan's step once the roll is taken (operator, 2026-12-29: it said Use New Roll while Next and the
                    // expectation still spoke of the current lines: "the text says I shouldnt").
                    if (take && step && step.solver && host.solver) { const sv2 = host.solver.step(tl, aligned, l => mm.m.line(l.hrid, l.grade)); if (sv2 && !sv2.none) after = solverStep(sv2, tl, aligned); }
                    const buttons = [...pendingBox.querySelectorAll('[class*="TalismanModal_decisionActions"] button')];
                    if (take !== null && buttons.length) picks.add(take ? buttons[buttons.length - 1] : buttons[0]);
                    if (take !== null && buttons.length && (pkg.plan || (step && step.solver && step.act))) against.set(take ? buttons[0] : buttons[buttons.length - 1], take
                        ? t("The plan says Use New Roll: this roll moves it on. Keep the current lines anyway?")
                        : t("The plan says Keep Current: this roll does not move it on. Use the new roll anyway?"));
                }
                keepHeads(modal, heads);
                // A lock step: the Lock (or Unlock) button on that line, in the list the game shows once the Binding Orb is
                // picked (the locked line moves to the top there and in the game's messages alike, so the order matches).
                // The rows with a Lock / Unlock button, wherever the game draws them (inside the Modify section, operator's
                // screenshot 2026-11-26), in the talisman's line order.
                const actions = [...modal.querySelectorAll('[class*="TalismanModal_actionSection"]')];
                const modify = actions.find(x => x.querySelector('[class*="TalismanModal_orbPicker"]')), picker = modify && modify.querySelector('[class*="TalismanModal_orbPicker"]');
                // The Binding Orb's list: the rows with a lock button inside Modify (one per line, in the talisman's order). A
                // locked line also carries its own unlock button in the Modifiers list (operator's screenshot, 2026-11-26), which
                // is not that list: taking it for one hid the next lock step.
                const lockButtons = [...modal.querySelectorAll('[class*="TalismanModal_withLockAction"]')].filter(r => !r.classList.contains("mtal-head"));
                const lockRows = lockButtons.filter(r => (modify ? modify.contains(r) : true)).length === lines.length ? lockButtons.filter(r => (modify ? modify.contains(r) : true)) : [];
                const unlockButton = (lockRows.find(r => /TalismanModal_locked/.test(String(r.className))) || lockButtons.find(r => /TalismanModal_locked/.test(String(r.className)) || r.querySelector('[class*="TalismanModal_locked"]'))
                    || lockButtons.find(r => !lockRows.includes(r)));
                // The slot to click, not the whole picker row (operator, 2026-11-26: the outline ran far right of the box).
                // The smallest of the picker's boxes that is drawn: the slot itself, whatever the game calls it there.
                const slot = picker && ([...picker.querySelectorAll('[class*="ItemSelector_itemContainer"], [class*="ItemSelector_emptySlot"], [class*="ItemSelector_itemSelector"]')]
                    .map(el => ({ el, w: el.getBoundingClientRect().width })).filter(x => x.w > 0).sort((x, y) => x.w - y.w).map(x => x.el)[0] || picker);
                const upgrade = actions.find(x => x !== modify && x.querySelector('[class*="TalismanModal_cost"]'));
                const footBtn = sec => sec && sec.querySelector('[class*="TalismanModal_actionFooter"] > button, [class*="TalismanModal_actionFooter"] button');
                // The orb in the picker, by its icon (the same in every language): href ...#reshaping_orb.
                const named = (tile, orb) => { const names = [ORB_NAMES[orb], t(ORB_NAMES[orb] || "")].filter(Boolean).map(x => x.toLowerCase()); const nameEl = tile.querySelector('[class*="Item_name"]');
                    const text = ((nameEl && nameEl.textContent) || tile.textContent || "").replace(/[\d,.\s]+$/, "").trim().toLowerCase(); return names.includes(text) || names.some(x => text.startsWith(x)); };
                const chosen = orb => !!(picker && (picker.querySelector(`use[href$="#${orb}_orb"], use[*|href$="#${orb}_orb"]`)
                    || [...picker.querySelectorAll('[class*="Item_item"]')].some(x => named(x, orb))));
                // The Focus Orb's "Choose focus modifiers" checkboxes (operator's screenshot, 2026-11-26): the plan's set ticked,
                // nothing else. A box is found by its label, the modifier's name in English or as translated.
                const focusBoxes = modify && step && step.focusHrids ? [...modify.querySelectorAll("label")].filter(l => l.querySelector('input[type="checkbox"]')) : [];
                const wantName = new Map((step && step.focusHrids || []).flatMap(h => [nameOf(h), t(nameOf(h))].map(x => [String(x).trim().toLowerCase(), h])));
                const focusMissing = [], focusOff = [];
                for (const lb of focusBoxes) { const on = lb.querySelector('input[type="checkbox"]').checked, want = wantName.has(lb.textContent.trim().toLowerCase());
                    if (want && !on) focusMissing.push(lb); else if (!want && on) focusOff.push(lb); }
                for (const lb of focusBoxes) lb.classList.toggle("mtal-untick", focusOff.includes(lb));
                if (step && !step.done && !picks.size) {
                    if (step.kind === "orb" && step.orb === "focus" && chosen("focus") && focusOff.length + focusMissing.length) {
                        for (const b of focusMissing) picks.add(b); // ticks wanted: green; ticks to take off are red (.mtal-untick)
                    } else if (step.kind === "orb") picks.add(chosen(step.orb) ? footBtn(modify) : slot);
                    else if (step.kind === "unlock" && unlockButton) picks.add(unlockButton.querySelector("button")); // free, no orb
                    else if (step.kind === "lock" || step.kind === "unlock") {
                        if (lockRows.length) { if (step.lock != null && lockRows[step.lock]) picks.add(lockRows[step.lock].querySelector('[title] button, button')); }
                        else picks.add(slot);
                    } else if (step.kind === "addLine") picks.add(footBtn(upgrade));
                }
                // The orb list the picker opens (a popup outside the window: ItemSelector_menu, one tile per orb, each with its
                // icon ...#reshaping_orb): the orb the step wants is outlined there too.
                const want = step && !step.done && !picks.has(footBtn(modify)) ? (step.kind === "orb" ? step.orb : (step.kind === "lock" || step.kind === "unlock") && !lockRows.length ? "binding" : null) : null;
                // The orbs show as named tiles without an icon (operator's screenshot, 2026-11-26), so a tile is matched by its
                // icon when it has one, else by the orb's name (English, or as this script translates it).
                const menuTiles = [...document.querySelectorAll('[class*="ItemSelector_menu"] [class*="ItemSelector_itemContainer"], .MuiPopper-root [class*="ItemSelector_itemContainer"]')].filter((x, i, a) => a.indexOf(x) === i);
                // Outlined on the tile's own box, inside it: the list may clip anything drawn around its edge.
                if (want) for (const tile of menuTiles) if (tile.querySelector(`use[href$="#${want}_orb"], use[*|href$="#${want}_orb"]`) || named(tile, want)) picks.add(tile.querySelector('[class*="Item_item__"]') || tile);
                // Reroll, Upgrade, Lock and Unlock against the plan's next step (none while a roll waits: the game takes no
                // other action then).
                if ((step && step.solver ? step.kind !== "none" && step.kind !== "wait" : pkg.plan) && step && !verdict) {
                    const ask = t("The plan's next step is: {step} Do this anyway?", { step: step.text });
                    const reroll = footBtn(modify), up = footBtn(upgrade);
                    if (reroll && !(step.kind === "orb" && chosen(step.orb) && !(step.orb === "focus" && focusOff.length + focusMissing.length))) against.set(reroll, ask);
                    if (up && step.kind !== "addLine") against.set(up, ask);
                    lockButtons.forEach(r => {
                        const b = r.querySelector('[title] button, button'); if (!b) return;
                        const i = lockRows.indexOf(r), isLocked = /TalismanModal_locked/.test(String(r.className)) || !!r.querySelector('[class*="TalismanModal_locked"]') || i < 0;
                        const ok = (step.kind === "lock" && i >= 0 && i === step.lock && !isLocked) || (step.kind === "unlock" && isLocked);
                        if (!ok) against.set(b, ask);
                    });
                }
                guards.set(modal, against);
                picks.delete(null); picks.delete(undefined);
                for (const el of [...modal.querySelectorAll(".mtal-pick"), ...document.querySelectorAll('[class*="ItemSelector_menu"] .mtal-pick, .MuiPopper-root .mtal-pick')]) if (!picks.has(el)) el.classList.remove("mtal-pick");
                for (const el of picks) if (!el.classList.contains("mtal-pick")) el.classList.add("mtal-pick");
                const shown = viewKey() === "plan" ? [`${fmt(value)} ${t(unit())}`, ...others(tl)] : [`${fmt(dm.m.value(lines))} ${t(viewUnit())}`, `${fmt(value)} ${t(unit())}`];
                html = bestCard(dm) + `<div><b>${esc(t("Worth"))}</b> ${shown.map(esc).join(" · ")} · ${esc(t("{p} of the best talisman", { p: pct(dm.m.share(lines)) }))}`
                    + ` · ${esc(t("{p} with every line at G6", { p: pct(dm.m.share(atSix(lines))) }))}</div>`
                    + (verdict ? `<div class="mtal-verdict">${esc(verdict)}</div>` : "")
                    + (rollLine ? `<div class="mtal-muted">${esc(rollLine)}</div>` : "")
                    + (typeof host.spent === "function" && host.spent(tl) ? `<div class="mtal-muted">${esc(host.spent(tl))}</div>` : "")
                    // With a roll waiting, the game takes no other action until it is decided, so Next says that first.
                    + (step ? `<div><b>${esc(t("Next"))}</b> ${esc(after ? t("Use New Roll, then: {step}", { step: after.text }) : verdict && !step.done ? t("Decide the new roll first, then: {step}", { step: step.text }) : step.text)}${step.why ? ` <span class="mtal-muted">— ${esc(step.why)}</span>` : ""}</div>` : "")
                    + ((after || step) && (after || step).focus && (after || step).focus.length ? `<div class="mtal-muted">${esc(t("Focus on: {mods}", { mods: (after || step).focus.join(", ") }))}</div>` : "")
                    + (step && step.solver && step.solver.set ? `<div class="mtal-muted">${esc(t("Worked out roll by roll · {left} left of {budget}", { left: coinsText(step.solver.left), budget: coinsText(step.solver.budget) }))}${step.solver.perPoint > 0 ? " · " + esc(t("at most {coins} per 1%", { coins: coinsText(step.solver.perPoint) })) : ""}
                        <button type="button" class="mtal-btn" data-mtal-plan="left" data-set="${esc(step.solver.set)}" data-left="${esc(coinsText(step.solver.left))}" title="${esc(t("Correct the coins left for this talisman"))}">${esc(t("Set coins left"))}</button></div>`
                        + (step.solver.share != null && !after ? `<div class="mtal-expect">${esc(t("On average this plan ends at {p} of the best talisman and spends {coins}.", { p: pct(step.solver.share), coins: coinsText(step.solver.spend) }))}</div>` : "")
                        : step && step.solver && step.solver.offer ? `<div class="mtal-muted"><button type="button" class="mtal-btn" data-mtal-plan="attach" data-set="${esc(step.solver.offer)}" data-tid="${esc(tl.id)}" title="${esc(t("Follow the plan the simulator sent for a new talisman on this one"))}">${esc(t("Use the sent plan here"))}</button></div>` : "")
                    + `<div class="mtal-muted">${esc(pkg.plan ? t("Plan: {plan} · weights for {who}", { plan: pkg.plan.title || pkg.plan.key, who: pkg.player || "" }) : t("Weights for {who}, {zone}", { who: pkg.player || "", zone: pkg.zone || "" }))}</div>` + solveLine(tl) + ((meta || !clearButtons(true)) && !solveButton(tl, step) ? "" : `<div class="mtal-view">${solveButton(tl, step)}${meta ? "" : (clearButtons(true) + importButton()).trim()}</div>`) + legend() + viewSwitch();
            }
            // The advice in a panel of its own, docked to the window's left with its bottom level with the window's
            // (operator, 2026-11-26: the box had grown taller than the window's own content); inside the window as before
            // when the screen has no room beside it.
            let dock = docks.get(modal);
            if (!html) { if (panel) panel.remove(); if (dock) { dock.remove(); docks.delete(modal); } return; }
            const fr = frameOf(modal).getBoundingClientRect();
            const roomLeft = fr.left >= DOCK_W + 16 || window.innerWidth - fr.right >= DOCK_W + 16; // a side with room for the panel
            if (roomLeft) {
                if (panel) panel.remove();
                if (!dock || !dock.isConnected) { dock = document.createElement("div"); dock.className = "mtal-panel mtal-dock"; document.body.appendChild(dock); docks.set(modal, dock); }
                if (lastHtml.get(dock) !== html) { dock.innerHTML = html; lastHtml.set(dock, html); }
                placeDock(modal, dock);
                if (!docking) { docking = true; requestAnimationFrame(followDocks); }
            } else {
                if (dock) { dock.remove(); docks.delete(modal); }
                if (!panel) { panel = document.createElement("div"); panel.className = "mtal-panel"; const head = modal.querySelector(":scope > header"); if (head) head.insertAdjacentElement("afterend", panel); else modal.prepend(panel); }
                if (lastHtml.get(panel) !== html) { panel.innerHTML = html; lastHtml.set(panel, html); }
            }
        }
        // A line's worth, beside the game's value: as a share of the most valuable line there is.
        // How good a line is, at a glance (operator, 2026-11-26: "a text highlight based on how good the mods are"): the
        // modifier's name by its rank at G6 on these weights (top 4 = the best talisman's lines, gold; 5-10 green; worth
        // something, as it is; worth nothing, dimmed), and the grade tag by its tier (G6 orange, G5 purple, G4 blue, G3 green).
        // Column headings over the lines (operator, 2026-11-26: "2 unidentified columns of numbers"): a row built from the
        // game's own row and cell classes, so it lines up with them; the readers skip it (.mtal-head).
        function heading(rows, labelSel, valueSel) {
            const first = rows[0] && rows[0].row, list = first && first.parentElement;
            if (!list) return null;
            let head = list.querySelector(":scope > .mtal-head");
            if (head && head.nextElementSibling === first) return head;
            if (head) head.remove();
            const cls = el => (el ? String(el.className).split(/\s+/).filter(c => c && !/^mtal-|locked|withLockAction/i.test(c)).join(" ") : "");
            head = document.createElement(first.tagName); head.className = `${cls(first)} mtal-head`;
            head.innerHTML = `<span class="${cls(first.querySelector(labelSel))}" title="${esc(t("The line and its grade"))}">${esc(t("Modifier"))}</span>`
                + `<span class="${cls(first.querySelector(valueSel))}" title="${esc(t("What the line adds, as the game shows it"))}">${esc(t("Roll"))}</span>`
                + `<span class="mtal-line" title="${esc(t("This line's share of the best talisman, on the weights from the simulator. The lines add up to the talisman's own share."))}">${esc(t("Worth"))}</span>`;
            list.insertBefore(head, first);
            return head;
        }
        // Headings whose lines are gone go too: the game reuses its boxes (operator, 2026-11-26: the New Roll heading stayed
        // in the Modify box after the roll was decided).
        const keepHeads = (box, keep) => { for (const h of box.querySelectorAll(".mtal-head")) if (!keep.includes(h)) h.remove(); };
        // The key to the colours, under the advice.
        const legend = () => `<div class="mtal-legend">${esc(t("Names by rank on these weights:"))} <span class="mtal-q-top">${esc(t("top 4"))}</span> · <span class="mtal-q-good">${esc(t("5th to 10th"))}</span> · ${esc(t("worth something"))} · <span class="mtal-q-none">${esc(t("worth nothing"))}</span>`
            + ` &nbsp; ${esc(t("Grades:"))} <span class="mtal-g3">G3</span> <span class="mtal-g4">G4</span> <span class="mtal-g5">G5</span> <span class="mtal-g6">G6</span></div>`;
        let ranks = null, ranksFor = null, ranksView = null;
        function rankOf(mm, hrid) {
            // Ranked on this talisman's own model: a special is worth nothing on a talisman it is not measured with, so one
            // talisman's ranks drawn on another showed its Echo as worth nothing (operator, 2026-12-29: "they are very muted
            // and look like a trash mod").
            if (ranksFor !== pkg || ranksView !== viewKey()) { ranks = new Map(); ranksFor = pkg; ranksView = viewKey(); }
            const sig = (pkg.modifiers || []).map(m => mm.m.line(m.hrid, 6)).join();
            let own = ranks.get(sig);
            if (!own) { const list = (pkg.modifiers || []).map(m => ({ h: m.hrid, v: mm.m.line(m.hrid, 6) })).filter(x => x.v > 0).sort((a, b) => b.v - a.v);
                own = { n: list.length, of: new Map(list.map((x, i) => [x.h, i + 1])) }; if (ranks.size > 40) ranks.clear(); ranks.set(sig, own); }
            return { r: own.of.get(hrid) || 0, n: own.n };
        }
        const Q_CLASSES = ["mtal-q-top", "mtal-q-good", "mtal-q-none"], G_CLASSES = ["mtal-g1", "mtal-g3", "mtal-g4", "mtal-g5", "mtal-g6"];
        function mark(row, v, best, line, mm) {
            let s = row.querySelector(":scope > .mtal-line");
            if (!s) { s = document.createElement("span"); s.className = "mtal-line"; row.appendChild(s); }
            const text = best > 0 ? pct(v / best) : "";
            if (s.textContent !== text || !s.title) { s.textContent = text; s.title = t("This line's share of the best talisman, on the weights from the simulator. The lines add up to the talisman's own share."); }
            if (!line || !mm) return;
            const label = row.querySelector('[class*="modifierLabel"], [class*="Talisman_label"]'), grade = row.querySelector('[class*="_grade"]');
            const { r, n } = rankOf(mm, line.hrid), q = !r ? "mtal-q-none" : r <= 4 ? "mtal-q-top" : r <= 10 ? "mtal-q-good" : "";
            if (label) {
                for (const c of Q_CLASSES) if (c !== q && label.classList.contains(c)) label.classList.remove(c);
                if (q && !label.classList.contains(q)) label.classList.add(q);
                const tip = r ? t("Rank {r} of {n} modifiers on these weights", { r, n }) : t("Worth nothing on these weights");
                if (label.title !== tip) label.title = tip;
            }
            if (grade) {
                const g = line.grade >= 3 ? `mtal-g${Math.min(6, line.grade)}` : "mtal-g1"; // G1-G2 plain, not the name's colour
                for (const c of G_CLASSES) if (c !== g && grade.classList.contains(c)) grade.classList.remove(c);
                if (g && !grade.classList.contains(g)) grade.classList.add(g);
            }
        }
        function drawTooltip(tip) {
            const rows = readRows(tip, '[class*="Talisman_modifierLine"]', '[class*="Talisman_label"]', '[class*="Talisman_grade"]');
            const tl = rows.length ? findTalisman(rows, null) : null, mm = tl ? model(tl.id) : null;
            let box = tip.querySelector(":scope > .mtal-tip");
            if (!tl || !mm) { if (box) box.remove(); keepHeads(tip, []); return; }
            const lines = linesOf(tl);
            const parts = mm.m.parts(lines);
            rows.forEach((r, i) => mark(r.row, lines[i] ? parts[i] : 0, mm.m.best, lines[i], mm));
            keepHeads(tip, [heading(rows, '[class*="Talisman_label"]', '[class*="Talisman_value"]')]);
            const html = `<div>${esc(t("Worth"))} ${[`${fmt(mm.m.value(lines))} ${t(unit())}`, ...others(tl)].map(esc).join(" · ")}</div><div>${esc(t("{p} of the best talisman", { p: pct(mm.m.share(lines)) }))}</div>`;
            if (!box) { box = document.createElement("div"); box.className = "mtal-tip"; tip.appendChild(box); }
            if (lastHtml.get(box) !== html) { box.innerHTML = html; lastHtml.set(box, html); }
        }
        function drawTab(section) {
            // Only talismans with lines are rated: an equipped talisman with none has nothing to weigh.
            const worn = [...talismans.values()].filter(tl => isCombat(tl) && Number(tl.slotIndex) > 0 && (tl.modifiers || []).length);
            let box = section.querySelector(":scope > .mtal-tab");
            const mm = model(null);
            // Nothing equipped: nothing to say (operator, 2026-11-26: the line only added noise to the tab). Import weights
            // still shows, so a player with no weights yet can start here.
            let html;
            // With weights held the buttons show whatever is equipped (operator, 2026-12-29: "The weights dont show if the
            // equipped talismans are empty").
            if (!mm || !worn.length) { html = ((mm ? clearButtons(false) : "") + importButton()).trim(); if (!html) { if (box) box.remove(); return; } }
            else {
                // Each equipped talisman against the others (a special counts once), the weakest named.
                const rated = worn.map(tl => { const own = model(tl.id); return { tl, v: own.m.value(linesOf(tl)), s: own.m.share(linesOf(tl)) }; }).sort((a, b) => a.v - b.v);
                const total = rated.reduce((s, r) => s + r.v, 0);
                html = `${esc(t("Equipped combat talismans: {v} {u}", { v: fmt(total), u: t(unit()) }))} · ${esc(t("weakest: slot {n}, {p} of the best", { n: rated[0].tl.slotIndex, p: pct(rated[0].s) }))}${clearButtons(false)}${importButton()}`;
            }
            if (!box) { box = document.createElement("div"); box.className = "mtal-tab"; section.appendChild(box); }
            if (lastHtml.get(box) !== html) { box.innerHTML = html; lastHtml.set(box, html); }
        }
        // Each combat talisman's icon (Talismans tab, bag, loadouts): its share of the best talisman in the bottom-left corner
        // (operator, 2026-11-26; the game's own number sits bottom-right). An icon says nothing about which talisman it is,
        // so the talisman is read off the game's component that draws it: its props carry `talisman` (the capture of
        // 2026-11-26: { talisman, talismanClickedHandler } with the id and lines). Firefox's script sandbox sees the page's
        // objects through wrappedJSObject.
        function talismanOfIcon(el) {
            try {
                const page = el.wrappedJSObject || el;
                const key = Object.keys(page).find(k => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$"));
                for (let f = key ? page[key] : null, i = 0; f && i < 15; f = f.return, i++) {
                    const p = f.memoizedProps, tl = p && p.talisman;
                    if (tl && tl.id != null) return talismans.get(String(tl.id)) || null;
                }
            } catch (_e) { /* not reachable */ }
            // Fallback: walk the game's tree from the root (the way the capture found them) and note which element each
            // talisman's component draws; at most once a second.
            // The id is left on the icon as an attribute, which both sides of Firefox's sandbox see alike.
            // Walked again each second, so an icon the game hands to another talisman is put right.
            if (Date.now() - iconMapAt > 1000) { iconMapAt = Date.now(); mapIcons(); }
            const id = el.getAttribute("data-mtal-id");
            return id ? talismans.get(id) || null : null;
        }
        let iconMapAt = 0;
        function mapIcons() {
            try {
                const root = document.getElementById("root"), R = root && (root.wrappedJSObject || root);
                if (!R) return;
                const c = R._reactRootContainer; let first = (c && (c.current || (c._internalRoot && c._internalRoot.current))) || null;
                if (!first) { const k = Object.keys(R).find(x => x.startsWith("__reactContainer$")); if (k) first = R[k]; }
                const hostOf = f => { const todo = [f.child], seen = 0; while (todo.length && seen < 60) { const x = todo.shift(); if (!x) continue; const s = x.stateNode; if (s && typeof s.getAttribute === "function") return s; if (x.child) todo.push(x.child); if (x.sibling && x !== f.child) todo.push(x.sibling); } return null; };
                const pending = first ? [first] : [], seen = new Set();
                while (pending.length && seen.size < 30000) {
                    const f = pending.pop(); if (!f || seen.has(f)) continue; seen.add(f);
                    const tl = f.memoizedProps && f.memoizedProps.talisman;
                    if (tl && tl.id != null) {
                        const host = hostOf(f), sel = '[class*="Talisman_talisman__"]';
                        const icon = host && (host.matches && host.matches(sel) ? host : host.querySelector && host.querySelector(sel));
                        if (icon && icon.getAttribute("data-mtal-id") !== String(tl.id)) icon.setAttribute("data-mtal-id", String(tl.id));
                    }
                    if (f.child) pending.push(f.child); if (f.sibling) pending.push(f.sibling);
                }
            } catch (_e) { /* not reachable */ }
        }
        function drawIcon(el) {
            const tl = talismanOfIcon(el), mm = tl && isCombat(tl) ? model(tl.id) : null;
            let badge = el.querySelector(":scope > .mtal-icon");
            if (!mm) { if (badge) badge.remove(); return; }
            const text = pct(mm.m.share(linesOf(tl)));
            if (!badge) {
                if (getComputedStyle(el).position === "static") el.style.position = "relative";
                badge = document.createElement("span"); badge.className = "mtal-icon"; el.appendChild(badge);
            }
            if (badge.textContent !== text) { badge.textContent = text; badge.title = t("{p} of the best talisman", { p: text }); }
        }
        // The game's reroll box keeps empty space below the orb picker (121 px for a 60 px picker, operator's capture
        // 2026-11-26); it shrinks to what it holds.
        const CSS = ".mtal-dock{position:fixed;z-index:1400;width:360px;box-sizing:border-box;margin:0!important;background:#1d2b2a!important;color:#e6eff3;box-shadow:0 10px 30px rgba(0,0,0,.55);font-family:Inter,system-ui,sans-serif}"
            + ".mtal-best{display:block;margin:0 0 6px;padding:8px 10px;border-radius:6px;border:1px solid #98a7e9;background:#131419;color:#e7e7e7;font-size:12.5px;line-height:1.5;font-weight:400;box-shadow:0 4px 14px rgba(0,0,0,.6)}"
            + ".mtal-dock .mtal-best{position:absolute;left:-1px;right:-1px;bottom:calc(100% + 6px);margin:0}.mtal-best b{display:block;margin-bottom:3px;color:#98a7e9}.mtal-best-row{display:flex;justify-content:space-between;gap:14px}.mtal-best-special{color:#f0c36d}"
            + ".mtal-bar{height:4px;margin-top:3px;border-radius:2px;background:rgba(255,255,255,.14);overflow:hidden}.mtal-bar i{display:block;height:100%;background:#8fe3b5}.mtal-btn[disabled]{opacity:.45;cursor:default}"
            + ".mtal-view{margin-top:6px;font-size:11.5px;display:flex;align-items:center;gap:6px;flex-wrap:wrap}.mtal-view .mtal-btn{margin-left:0}.mtal-btn.mtal-on{border-color:#8fe3b5;color:#8fe3b5}"
            + "label.mtal-untick{outline:2px solid #e26d6d!important;outline-offset:1px}"
            + "[class*='TalismanModal_rerollBody']{min-height:0!important;height:auto!important;flex:0 0 auto!important}"
            + ".mtal-wrap{flex-wrap:wrap!important}.mtal-wrap>.mtal-meta{flex:1 0 100%;justify-content:flex-start;margin:8px 0 0!important;gap:8px}.mtal-wrap>.mtal-meta button{margin-left:0}"
            + ".mtal-head{font-size:11px!important;letter-spacing:.06em;text-transform:uppercase;opacity:.6;padding-top:0!important;padding-bottom:2px!important;min-height:0!important;border:0!important;background:none!important}"
            + ".mtal-head>span{font-size:inherit!important;font-weight:500!important;color:inherit!important}.mtal-legend{margin-top:4px;font-size:11px;opacity:.75}"
            + "#mtal-ask{position:fixed;inset:0;z-index:2147483600;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.45);padding:16px}"
            + ".mtal-ask-card{max-width:420px;width:100%;padding:14px 16px 12px;border:1px solid rgba(120,200,160,.55);border-radius:8px;background:#16222b;color:#e6eff3;box-shadow:0 16px 40px rgba(0,0,0,.6);font:400 14px/1.45 Inter,system-ui,sans-serif}"
            + ".mtal-ask-h{font-weight:600;font-size:15px;color:#ffcf5a;margin-bottom:6px}.mtal-ask-text{text-wrap:pretty}"
            + ".mtal-ask-btns{display:flex;gap:8px;justify-content:flex-end;margin-top:12px}.mtal-ask-btns button{font:500 13px/1.2 Inter,system-ui,sans-serif;padding:7px 12px;border-radius:6px;cursor:pointer}"
            + ".mtal-ask-go{background:transparent;color:#e6eff3;border:1px solid rgba(230,239,243,.3)}.mtal-ask-go:hover{border-color:#ffcf5a;color:#ffcf5a}"
            + ".mtal-ask-keep{background:#2f8f68;color:#fff;border:1px solid #8fe3b5}.mtal-ask-keep:hover{background:#38a679}.mtal-ask-btns button:focus-visible{outline:2px solid #8fe3b5;outline-offset:2px}"
            + ".mtal-q-top{color:#0b7285!important;font-weight:600}.mtal-q-good{color:#18794e!important}.mtal-q-none{color:#7d8494!important}"
            + ".mtal-g1{color:#c9d1d9!important;font-weight:400}.mtal-g3{color:#18794e!important}.mtal-g4{color:#2459c9!important;font-weight:600}.mtal-g5{color:#7a35c4!important;font-weight:600}.mtal-g6{color:#ff9d4d!important;font-weight:700}"
            // One palette for the window and the game's pale lavender tooltips (operator, 2026-11-26: "we need a palette that
            // works on the white tooltip background; any palette will be fine on the dark background"): each colour about 3.3-4.1
            // to 1 on the tooltip. In the tooltip the lines keep the game's weight. G6 alone has two shades (operator: the dark
            // one read red and hard on the tooltip, and should stay bright in the window): bright orange there, a deep amber here.
            // A modifier worth nothing is greyed by its name's colour, not by opacity, so a G6 grade on it stays bright
            // (operator, 2026-11-26: "keep the Grade bright on G6 affixes, since those are useful when crafting").
            + "[class*='Talisman_talismanTooltip'] :is(.mtal-q-top,.mtal-q-good,.mtal-g3,.mtal-g4,.mtal-g5,.mtal-g6){font-weight:inherit!important}[class*='Talisman_talismanTooltip'] .mtal-g1{color:inherit!important}[class*='Talisman_talismanTooltip'] .mtal-q-none{color:#6d6f93!important}[class*='Talisman_talismanTooltip'] .mtal-g6{color:#964b00!important}"
            + "[class*='Talisman_talismanTooltip'] .mtal-tip{border-top-color:rgba(0,0,0,.2)}"
            + ".mtal-btn{margin-left:8px;padding:1px 7px;font-size:11px;line-height:1.5;border-radius:4px;border:1px solid rgba(255,255,255,.3);background:rgba(255,255,255,.08);color:inherit;cursor:pointer;opacity:1}.mtal-btn:hover{background:rgba(255,255,255,.18)}.mtal-meta{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap}.mtal-hgrid{display:grid!important;grid-template-columns:auto auto 1fr;grid-template-rows:auto auto;column-gap:12px;row-gap:6px;align-items:start}.mtal-hgrid>.mtal-h-icon{grid-row:1/3;grid-column:1;align-self:center}.mtal-hgrid>.mtal-h-title{grid-row:1;grid-column:2;align-self:start}.mtal-hgrid>.mtal-h-app{grid-row:1;grid-column:3;justify-self:start;align-self:start}.mtal-hgrid>.mtal-meta{grid-row:2;grid-column:2/4;align-self:end;justify-self:start}.mtal-meta button{margin:0!important}"
            + ".mtal-icon{position:absolute;left:2px;bottom:1px;font-size:10px;line-height:1;padding:1px 2px;border-radius:3px;background:rgba(0,0,0,.55);color:#fff;pointer-events:none;font-variant-numeric:tabular-nums}"
            + ".mtal-panel{margin:6px 0 8px;padding:6px 9px;border:1px solid rgba(120,200,160,.45);border-radius:6px;background:rgba(40,90,70,.18);font-size:12.5px;line-height:1.45}"
            + ".mtal-panel b{font-weight:600;margin-right:4px}.mtal-muted{opacity:.7;font-size:11.5px}.mtal-verdict{font-weight:600;color:#8fe3b5}.mtal-expect{margin:4px 0;padding:4px 8px;border-left:3px solid #8fe3b5;border-radius:3px;background:rgba(143,227,181,.12);color:#eafff3;font-size:13px;font-weight:600}"
            + ".mtal-line{margin-left:8px;font-size:11px;opacity:.75;font-variant-numeric:tabular-nums}.mtal-pick{outline:2px solid #8fe3b5;outline-offset:1px}[class*='Item_item__'].mtal-pick{outline-offset:-2px;box-shadow:inset 0 0 0 2px #8fe3b5}"
            + ".mtal-tip{margin-top:4px;padding-top:4px;border-top:1px solid rgba(255,255,255,.18);font-size:11.5px}.mtal-tab{margin-top:6px;font-size:12.5px;opacity:.9}"
            + "#mtal-weights{position:fixed;right:16px;top:70px;z-index:1500;max-height:calc(100vh - 100px);max-width:calc(100vw - 32px);overflow:auto;box-sizing:border-box;background:#1d2b2a;color:#e6eff3;border:1px solid rgba(255,255,255,.25);border-radius:8px;padding:10px 12px;font:12px Inter,system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.55)}"
            + "#mtal-weights .mtal-w-head{display:flex;align-items:baseline;gap:10px}#mtal-weights .mtal-w-head .mtal-btn{margin-left:auto}#mtal-weights table{border-collapse:collapse;margin-top:8px;font-variant-numeric:tabular-nums}"
            + "#mtal-weights th,#mtal-weights td{padding:2px 8px;text-align:right;white-space:nowrap}#mtal-weights th:first-child,#mtal-weights td:first-child{text-align:left;padding-left:0}#mtal-weights thead th{border-bottom:1px solid rgba(255,255,255,.2);font-weight:600}"
            + "#mtal-weights .mtal-q-top{color:#5fd3e6!important}#mtal-weights .mtal-q-good{color:#7ddba3!important}#mtal-weights .mtal-q-none{color:#8a93a6!important}#mtal-weights tbody tr:hover{background:rgba(255,255,255,.06)";
        // The game redraws its windows and takes out what was added to them; drawn again the moment that happens, before
        // the screen is painted, so nothing blinks (operator, 2026-11-26: the Talismans tab line was cycling). The
        // interval below stays as the fallback; a draw that changes nothing writes nothing, so this settles at once.
        let observer = null, queued = false;
        const watch = () => {
            if (observer || typeof MutationObserver !== "function" || !document.body) return;
            observer = new MutationObserver(() => { if (queued) return; queued = true; Promise.resolve().then(() => { queued = false; draw(); }); });
            observer.observe(document.body, { childList: true, subtree: true });
        };
        function scan() { watch(); listenClicks(); listenGuard(); listenTicks(); draw(); }
        function draw() {
            // Docked panels: a window that is gone takes its panel with it; the others are put back beside their window.
            for (const [m, d] of docks) { if (!m.isConnected || !d.isConnected) { d.remove(); docks.delete(m); } else placeDock(m, d); }
            // Stepping aside for the other script leaves the page alone: the boxes on it are the other script's (operator,
            // 2026-11-26: the Helper took Stats' tooltip lines out every half second, the "jumping").
            if (host.yield()) return;
            drawWeights();
            const on = !!pkg;
            if (!document.getElementById("mtal-css")) { const st = document.createElement("style"); st.id = "mtal-css"; st.textContent = CSS; (document.head || document.documentElement).appendChild(st); }
            if (!on) { for (const el of document.querySelectorAll(".mtal-panel,.mtal-line,.mtal-tip,.mtal-icon" + (host.full && typeof host.importWeights === "function" ? "" : ",.mtal-tab"))) el.remove(); for (const el of document.querySelectorAll(".mtal-pick")) el.classList.remove("mtal-pick"); for (const c of [...Q_CLASSES, ...G_CLASSES]) for (const el of document.querySelectorAll("." + c)) el.classList.remove(c); for (const el of document.querySelectorAll(".mtal-head")) el.remove(); for (const el of document.querySelectorAll(".mtal-untick")) el.classList.remove("mtal-untick"); for (const [m, d] of docks) { d.remove(); docks.delete(m); } if (typeof host.toSite === "function" || typeof host.importWeights === "function") { try { for (const modal of document.querySelectorAll('[class*="TalismanModal_talismanModal"]')) drawModal(modal);
                    if (host.full && typeof host.importWeights === "function") for (const sec of document.querySelectorAll('[class*="TalismansPanel_slotsSection"]')) drawTab(sec); } catch (error) { if (host.log) host.log("talisman advisor", error); } } return; }
            try {
                for (const modal of document.querySelectorAll('[class*="TalismanModal_talismanModal"]')) drawModal(modal);
                if (host.full) {
                    for (const tip of document.querySelectorAll('[class*="Talisman_talismanTooltip"]')) drawTooltip(tip);
                    for (const sec of document.querySelectorAll('[class*="TalismansPanel_slotsSection"]')) drawTab(sec);
                    for (const el of document.querySelectorAll('[class^="Talisman_talisman__"], [class*=" Talisman_talisman__"]')) drawIcon(el);
                }
            } catch (error) { if (host.log) host.log("talisman advisor", error); }
        }
        return { setPackage, setAll, update, scan, get: id => talismans.get(String(id)) || null, get package() { return pkg; }, get count() { return talismans.size; } };
    }
    // END talismanAdvisor
    // END talisman shared
    const TALISMAN_ADVICE_KEY = "mds-talisman-advice", TALISMAN_ROLLS_KEY = "mds-talisman-rolls";
    let talismanStatus = () => null, talismanClear = () => null;
    const talismans = (() => {
        const advisor = talismanAdvisor({ t, full: true, yield: () => false, log: warn, clear: kind => clear(kind),
            // Import weights: a file saved from the simulator, kept as a package the simulator sent is, with its solver file.
            importWeights: ({ advice, kernel }) => Promise.resolve(kernel ? talismanTables.keepKernel(kernel) : null).catch(error => warn("talisman kernel", error)).then(() => { gmSet(TALISMAN_GM_KEY, advice); use(advice, "own");
                // The Helper, when it is installed too, keeps its own copy (operator, 2026-12-29): the file in a page node
                // and an event, the way the Helper hands a package to this script.
                try { let node = document.getElementById("metz-talisman-import");
                    if (!node) { node = document.createElement("script"); node.type = "application/json"; node.id = "metz-talisman-import"; (document.body || document.documentElement).appendChild(node); }
                    node.textContent = JSON.stringify({ advice, kernel: kernel || null }); document.dispatchEvent(new CustomEvent("metz-talisman-import")); } catch (error) { warn("talisman import to the Helper", error); } }),
            // Send to simulator: the talisman as the game's messages have it, for the simulator's Talisman Crafting.
            spent: tl => talismanSpendText(tl),
            solver: talismanSolver,
            // For a plan worked out here: this script's own market prices (the lowest ask), and for an item it has none
            // for, the price the simulator sent with the weights.
            prices: pkg => { try { fetchPrices(); } catch (_e) { /* the sent prices then */ } const sent = (pkg && pkg.orbPrices) || {}, out = {};
                for (const [key, item] of Object.entries(TALISMAN_GAME_ITEMS)) { const a = askOf(item); out[key] = a != null ? a : sent[key] != null ? sent[key] : null; }
                return out; },
            toSite: tl => { gmSet(GAME_TALISMAN_KEY, { ...{ schema: "metz-game-talisman/1", from: "metz-dungeon-stats", at: new Date().toISOString(), talisman: { id: tl.id, talismanTypeHrid: tl.talismanTypeHrid || null, lockedModifierHrid: tl.lockedModifierHrid || "", modifiers: (tl.modifiers || []).map(m => ({ hrid: String(m.hrid || m.modifierHrid), grade: Number(m.grade) })),
                pendingModifiers: Array.isArray(tl.pendingModifiers) && tl.pendingModifiers.length ? tl.pendingModifiers.map(m => ({ hrid: String(m.hrid || m.modifierHrid), grade: Number(m.grade) })) : null } }, player: state.characterName || null }); } });
        talismanSolverRedraw = () => { try { advisor.scan(); } catch (_e) { /* not drawn yet */ } };
        try { document.documentElement.dataset.mdsTalisman = VERSION; } catch (_e) { /* fine */ }
        // A package from the simulator reaches this page two ways: this script's own storage (it takes Send to game on
        // the simulator's page itself), and the Metz Combat Sim Helper's page node when the Helper is installed too.
        // The newer one wins (each carries the moment it was sent); an empty package from the Helper is its Clear.
        let current = null;
        const stamp = pkg => (pkg && pkg.at) || "";
        // What arrived, from where and when: __mds.talismanStatus() (operator, 2026-11-26: an open crafting window
        // did not take a package sent while it was open).
        // Clear (the talisman window's buttons, in either script): the plan alone or everything, in this script's stores
        // AND the Metz Combat Sim Helper's (operator, 2026-11-26: Clear works for both scripts). The script that is
        // clicked tells the other through the page (data-mtal-clear on <html> and the metz-talisman-clear event); each
        // clears its own storage.
        const tellOther = kind => { try { document.documentElement.setAttribute("data-mtal-clear", JSON.stringify({ kind, by: "stats", ms: Date.now() })); document.dispatchEvent(new CustomEvent("metz-talisman-clear")); } catch (_e) { /* fine */ } };
        const clear = (kind, fromOther) => {
            if (kind === "plan") {
                if (current && current.plan) {
                    const kept = { ...current, plan: null };
                    current = kept; advisor.setPackage(kept);
                    try { localStorage.setItem(TALISMAN_ADVICE_KEY, JSON.stringify(kept)); } catch (_e) { /* storage full or blocked */ }
                    gmSet(TALISMAN_GM_KEY, kept);
                }
            } else {
                current = null; advisor.setPackage(null);
                try { localStorage.removeItem(TALISMAN_ADVICE_KEY); } catch (_e) { /* storage blocked */ }
                gmSet(TALISMAN_GM_KEY, null);
            }
            if (!fromOther) tellOther(kind);
            status.lastUse = { from: (fromOther ? "helper cleared " : "cleared ") + kind, at: stamp(current), ms: Date.now() };
            try { advisor.scan(); } catch (error) { warn("talisman advice", error); }
        };
        document.addEventListener("metz-talisman-clear", () => {
            let msg = null; try { msg = JSON.parse(document.documentElement.getAttribute("data-mtal-clear") || "null"); } catch (_e) { msg = null; }
            if (msg && msg.by === "helper") clear(msg.kind === "plan" ? "plan" : "all", true);
        });
        const status = { reads: 0, lastReadMs: 0, lastReadAt: null, lastUse: null, refused: null, listener: false };
        const use = (pkg, from) => {
            if (pkg !== null && !(isObj(pkg) && pkg.schema === "metz-talisman-advice/1")) { status.refused = { from, why: "not a package", ms: Date.now() }; return; }
            // Older is refused; the same send is taken again only when it has lost its plan (Clear plan elsewhere).
            if (pkg && current && (stamp(pkg) < stamp(current) || (stamp(pkg) === stamp(current) && !(current.plan && !pkg.plan)))) return;
            if (!pkg && from !== "helper") return;
            current = pkg;
            status.lastUse = { from, at: stamp(pkg), plan: pkg && pkg.plan ? pkg.plan.key : null, ms: Date.now() };
            advisor.setPackage(pkg);
            try { advisor.scan(); } catch (error) { warn("talisman advice", error); }
            try { if (pkg) localStorage.setItem(TALISMAN_ADVICE_KEY, JSON.stringify(pkg)); else localStorage.removeItem(TALISMAN_ADVICE_KEY); } catch (_e) { /* storage full or blocked */ }
        };
        try { const saved = localStorage.getItem(TALISMAN_ADVICE_KEY); if (saved) use(JSON.parse(saved), "saved"); } catch (_e) { /* none */ }
        const read = () => { const node = document.getElementById("metz-talisman-advice"); if (!node) return; try { use(JSON.parse(node.textContent || "null"), "helper"); } catch (_e) { /* not JSON */ } };
        // The shared store emptied while it held what is shown here: Clear was pressed in another tab (the test and live
        // games share this script's storage), so it is cleared here too.
        let ownSeen = "";
        const readOwn = () => gmGet(TALISMAN_GM_KEY).then(pkg => {
            status.reads++; status.lastReadMs = Date.now(); status.lastReadAt = stamp(pkg) || null;
            if (pkg) { ownSeen = stamp(pkg); use(pkg, "own"); return; }
            if (ownSeen && current && ownSeen === stamp(current)) clear("all", true);
            ownSeen = "";
        }, () => {});
        // Told at once when the simulator's page stores a package (the script manager's change listener), the 3 s read
        // below stays as the fallback.
        try { if (typeof GM_addValueChangeListener === "function") { GM_addValueChangeListener(TALISMAN_GM_KEY, () => { readOwn(); }); status.listener = true; } } catch (_e) { /* not offered */ }
        talismanClear = kind => { clear(kind); return kind === "plan" ? "crafting plan cleared" : "talisman advice cleared"; };
        talismanStatus = () => ({ ...status, current: current ? { at: stamp(current), plan: current.plan ? current.plan.key : null, player: current.player } : null, hidden: document.hidden, now: Date.now(),
            modals: document.querySelectorAll('[class*="TalismanModal_talismanModal"]').length, panels: document.querySelectorAll(".mtal-panel").length, panelText: (document.querySelector(".mtal-panel") || {}).textContent || null });
        document.addEventListener("metz-talisman-advice", read);
        if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", read); else read();
        readOwn();
        // Every few seconds: a game tab already open when the simulator sends picks it up without a reload.
        setInterval(() => { if (!document.hidden) readOwn(); }, 3000);
        setInterval(() => { try { if (!document.hidden) advisor.scan(); } catch (error) { warn("talisman advice", error); } }, 500);
        return advisor;
    })();
    // Real rolls (the script records real game data): every new roll the game offers, with the talisman as it was, the
    // orb that made it, the lock, and whether it was kept. Kept in this browser only, newest 5,000, for checking the
    // simulator's crafting odds against the game: __mds.talismanRolls(). The orb is read off the game's own answer (the
    // capture of 2026-11-26): using an orb comes back as items_updated for that orb, just before the talismans_updated
    // that carries the new roll; the request this browser sends is not seen.
    let lastOrb = null;
    // What each talisman cost (operator, 2026-11-26: "tracking of expense per talisman"): the orbs and talisman cores
    // used on it, counted off the inventory (this runs before the inventory takes the message, so the held count is the
    // count before) and handed to the talisman the next talismans_updated changes. Kept in this browser:
    // __mds.talismanSpend(); the talisman window shows it with its worth at market prices.
    const TALISMAN_SPEND_KEY = "mds-talisman-spend";
    let usedItems = [];
    const talismanItem = h => /^\/items\/(\w+_orb|\w+_talisman_core)$/.test(String(h));
    function noteOrbUse(m) {
        for (const it of Array.isArray(m.endCharacterItems) ? m.endCharacterItems : []) {
            if (!it || it.itemLocationHrid !== INV_LOCATION || !talismanItem(it.itemHrid)) continue;
            if (/_orb$/.test(it.itemHrid)) lastOrb = { hrid: it.itemHrid, at: Date.now() };
            const used = held(it.itemHrid, Number(it.enhancementLevel) || 0) - (Number(it.count) || 0);
            if (used > 0) usedItems.push({ hrid: it.itemHrid, qty: used, at: Date.now() });
        }
    }
    function noteTalismanSpend(m) {
        const end = (Array.isArray(m.endCharacterTalismans) ? m.endCharacterTalismans : []).filter(Boolean);
        usedItems = usedItems.filter(u => Date.now() - u.at < 4000);
        if (!usedItems.length || !end.length) return;
        // The talisman that changed: a new roll, a new lock, a new line, or a new talisman altogether.
        const sig = tl => JSON.stringify([tl.modifiers, tl.pendingModifiers || null, tl.lockedModifierHrid || ""]);
        const changed = end.filter(tl => { const b = talismans.get(tl.id); return !b || sig(b) !== sig(tl); });
        const tl = changed.length === 1 ? changed[0] : end.length === 1 ? end[0] : null;
        if (!tl) return;
        let all = {}; try { all = JSON.parse(localStorage.getItem(TALISMAN_SPEND_KEY) || "{}") || {}; } catch (_e) { all = {}; }
        const rec = all[tl.id] || (all[tl.id] = { items: {}, first: Date.now() });
        for (const u of usedItems) rec.items[u.hrid] = (rec.items[u.hrid] || 0) + u.qty;
        // The same orbs and cores come off the coins left of the crafting plan tied to this talisman (talismanSolverGame).
        try { const by = {}; for (const u of usedItems) by[u.hrid] = (by[u.hrid] || 0) + u.qty; talismanSolver.used(tl.id, by); } catch (_e) { /* no plan */ }
        rec.last = Date.now(); usedItems = [];
        try { localStorage.setItem(TALISMAN_SPEND_KEY, JSON.stringify(all)); } catch (_e) { /* storage full */ }
    }
    function talismanSpend(id) {
        let all = {}; try { all = JSON.parse(localStorage.getItem(TALISMAN_SPEND_KEY) || "{}") || {}; } catch (_e) { all = {}; }
        return id == null ? all : all[id] || null;
    }
    // <spend>
    // The spend record travels in the Data tab's export (operator, 2026-12-28: orbs used on the work PC were missing at
    // home). `items` is what THIS browser saw used; `other` holds what each other browser saw, by its device id, so
    // importing the same file twice, or files from both sides in turn, never counts an orb twice: a device's entry is
    // replaced by the newer copy of it, and what a file says about this device is ignored (ours is the truth).
    function mergeTalismanSpend(mine, theirs, theirDevice, myDevice) {
        let changed = 0;
        const okItems = o => { const out = {}; if (o && typeof o === "object") for (const [h, q] of Object.entries(o)) if (/^\/items\/\w+$/.test(h) && Number(q) > 0) out[h] = Number(q); return out; };
        const take = (rec, dev, src) => {
            if (!dev || dev === myDevice || !src || typeof src !== "object") return;
            const items = okItems(src.items); if (!Object.keys(items).length) return;
            const other = rec.other || (rec.other = {}), prev = other[dev], last = Number(src.last) || 0;
            if (prev && (Number(prev.last) || 0) > last) return;
            if (prev && JSON.stringify(prev.items) === JSON.stringify(items)) return;
            other[dev] = { items, last }; changed++;
        };
        for (const [id, t] of Object.entries(theirs && typeof theirs === "object" ? theirs : {})) {
            if (!t || typeof t !== "object") continue;
            const rec = mine[id] || { items: {}, first: Number(t.first) || Date.now() };
            const before = changed;
            take(rec, theirDevice, t);
            for (const [dev, o] of Object.entries(t.other && typeof t.other === "object" ? t.other : {})) take(rec, dev, o);
            if (changed > before) { if (Number(t.first) > 0 && (!rec.first || t.first < rec.first)) rec.first = Number(t.first); mine[id] = rec; }
        }
        return changed;
    }
    // Everything used on a talisman: here and on every other browser whose record was imported.
    function talismanSpendTotal(rec) {
        const out = {}; if (!rec) return out;
        for (const src of [rec, ...Object.values(rec.other || {})]) for (const [h, q] of Object.entries((src && src.items) || {})) out[h] = (out[h] || 0) + (Number(q) || 0);
        return out;
    }
    // </spend>
    function importTalismanSpend(theirs, theirDevice) {
        const all = talismanSpend(); const n = mergeTalismanSpend(all, theirs, theirDevice ? String(theirDevice) : "", DEVICE);
        if (n) { try { localStorage.setItem(TALISMAN_SPEND_KEY, JSON.stringify(all)); } catch (_e) { return 0; } }
        return n;
    }
    // The window's line: what was used, and its worth at the market's asking price where there is one.
    function talismanSpendText(tl) {
        const rec = tl && talismanSpend(tl.id);
        const total = talismanSpendTotal(rec);
        if (!Object.keys(total).length) return "";
        const entries = Object.entries(total).sort((a, b) => b[1] - a[1]);
        let coins = 0, priced = true;
        for (const [h, q] of entries) { const a = askOf(h) || bidOf(h); if (a > 0) coins += a * q; else priced = false; }
        return `${t("Spent on this talisman: {items}", { items: entries.map(([h, q]) => `${q} ${itemName(h)}`).join(", ") })}${coins > 0 ? ` (${priced ? "" : "≥ "}${fmtCoins(coins)})` : ""}`;
    }
    function noteTalismanRolls(m) {
        const end = Array.isArray(m.endCharacterTalismans) ? m.endCharacterTalismans : [];
        if (!end.length) return;
        let list = [];
        try { list = JSON.parse(localStorage.getItem(TALISMAN_ROLLS_KEY) || "[]") || []; } catch (_e) { list = []; }
        const same = (x, y) => Array.isArray(x) && Array.isArray(y) && x.length === y.length && x.every((q, i) => q.hrid === y[i].hrid && Number(q.grade) === Number(y[i].grade));
        const key = mods => (mods || []).map(q => `${q.hrid}:${q.grade}`).sort().join("|");
        let changed = false;
        for (const tl of end) {
            if (!tl) continue;
            const before = talismans.get(tl.id), pending = Array.isArray(tl.pendingModifiers) && tl.pendingModifiers.length ? tl.pendingModifiers : null;
            if (pending && !(before && same(before.pendingModifiers, pending))) {
                const orb = lastOrb && Date.now() - lastOrb.at < 3000 ? lastOrb.hrid : null;
                lastOrb = null;
                list.push({ at: Date.now(), id: tl.id, orb, before: before ? before.modifiers : null, lock: tl.lockedModifierHrid || null, roll: pending });
                changed = true;
            } else if (!pending && before && Array.isArray(before.pendingModifiers) && before.pendingModifiers.length) {
                // The roll was decided: kept when the lines are now the roll (the locked line may have moved to the top).
                const open = [...list].reverse().find(r => r.id === tl.id && r.kept == null);
                if (open) { open.kept = key(tl.modifiers) === key(before.pendingModifiers) && key(tl.modifiers) !== key(before.modifiers); changed = true; }
            }
        }
        if (changed) try { localStorage.setItem(TALISMAN_ROLLS_KEY, JSON.stringify(list.slice(-5000))); } catch (_e) { /* storage full */ }
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Dispatcher
    // ---------------------------------------------------------------------------------------------------------------
    let msgType = null;
    function onMessage(text) {
        const t0 = performance.now(), top = PERF.depth++ === 0; msgType = null;
        try { handleMessage(text); } finally { PERF.depth--; if (msgType) perfAdd(`message ${msgType}`, performance.now() - t0, top, t0); }
    }
    function handleMessage(text) {
        if (typeof text !== "string" || text.length < 10 || text.charCodeAt(0) !== 123) return;
        let m; try { m = JSON.parse(text); } catch (_e) { return; }
        const type = m && m.type; if (!type) return;
        msgType = type; clue({ kind: "msg", type, kb: Math.round(text.length / 1024) });
        if (TESTSET && !TESTSET.stopped) testsetAdd(type, m, text);
        if (!PERF.sawMsg) { PERF.sawMsg = true; perfMark("first game message", type); }
        if (type === "init_client_data" || type === "init_character_data") perfMark(`game sent ${type}`, `${fmtInt(Math.round(text.length / 1024))} KB`);
        state.counts.frames++; state.counts.byType.set(type, (state.counts.byType.get(type) || 0) + 1);
        try {
            if (type === "init_client_data") { if (buildRef(m)) ref.source = "message"; return; }
            if (m.abilityCombatTriggersMap && typeof m.abilityCombatTriggersMap === "object") state.triggers.ability = m.abilityCombatTriggersMap;
            if (m.consumableCombatTriggersMap && typeof m.consumableCombatTriggersMap === "object") state.triggers.consumable = m.consumableCombatTriggersMap;
            if (type === "init_character_data" && Array.isArray(m.characterTalismans)) talismans.setAll(m.characterTalismans);
            if (type === "init_character_data") { try { noteQuests(m.characterQuests, true); } catch (error) { warn("tasks", error); } }
            else if (Array.isArray(m.endCharacterQuests)) { try { noteQuests(m.endCharacterQuests, false); } catch (error) { warn("tasks", error); } }
            if (type === "init_character_data") { if (ON_TEST_SERVER) { try { labLogin = trimTestLogin(type, m); if (lab) lab.setLogin(labLogin); } catch (error) { warn("lab login", error); } } onInitCharacter(m); return; }
            if (!state.characterId) return; // nothing before we know who we are
            retainFrame(type, m, "in");
            if (lab) { try { labFeed(type, m); } catch (error) { warn("lab", error); } }
            if (Array.isArray(m.endCharacterAbilities) && m.endCharacterAbilities.length) applyAbilities(m.endCharacterAbilities);
            if (type === "items_updated") { try { noteOrbUse(m); } catch (error) { warn("orb use", error); } }
            switch (type) {
                case "new_battle": onNewBattle(m); try { noteClasses(m); } catch (error) { warn("classes", error); } try { trackPartyCons(m); trackPartyXp(m); } catch (error) { warn("party consumables", error); } try { trackLoadouts(m); } catch (error) { warn("change log", error); } meterOnNewBattle(m); break;
                case "battle_updated": meterOnUpdate(m); break;
                case "profile_shared": try { noteProfileBadge(m); } catch (error) { warn("profile badge", error); } try { noteProfileCl(m); } catch (error) { warn("profile combat level", error); } break;
                case "talismans_updated": try { noteTalismanRolls(m); } catch (error) { warn("talisman rolls", error); } try { noteTalismanSpend(m); } catch (error) { warn("talisman spend", error); } talismans.update(m.endCharacterTalismans, m.deletedTalismanIds); break;
                case "new_guild_battle": try { noteTrialPlayers(m); } catch (error) { warn("trial players", error); } break;
                case "guild_battle_updated": try { noteTrialCasts(m); } catch (error) { warn("trial casts", error); } break;
                case "action_completed": onActionCompleted(m); break;
                case "actions_updated": applyActions(m.endCharacterActions); meterOnActions(m.endCharacterActions); streakCheck(); if (state.run && !currentDungeonZone()) closeRun("stop", { reason: "dungeon action removed from the queue" }, "actions_updated"); break;
                case "items_updated": { const diffs = applyRows(m.endCharacterItems, false); if (diffs.length) onInventoryDiffs(diffs, "items_updated", m); break; }
                case "skills_updated": { const d = applySkills(m.endCharacterSkills); if (Object.keys(d).length) { xpTick(d, serverNow()); noteSkillingXp(d, null, serverNow()); } break; }
                case "loot_opened": onLootOpened(m); break;
                case "loot_log_updated": onLootLog(m); break;
                case "consumable_buffs_updated": case "action_type_consumable_slots_updated": noteBuffs(m); break;
                case "market_listings_updated": onListings(m); break;
                case "market_item_order_books_updated": onOrderBooks(m); break;
                case "chat_message_received": onChat(m, false); break;
                case "battle_consumable_ability_updated": { // retained as a frame; the consume event comes from the inventory row
                    const c = m.consumable, it = c && ref.items[c.itemHrid];
                    if (it && it.hp > 0 && state.characterName && meterEnabled()) { state.meter.food(state.characterName, c.itemHrid, serverNow(), it.hpOverMs); meterFoodKeep({ who: state.characterName, item: c.itemHrid, at: serverNow(), overMs: it.hpOverMs }); }
                    break;
                }
                default: break;
            }
        } catch (error) { warn(`handler for ${type} failed`, error); }
        panel.touch();
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Socket hooks: constructor proxy, prototype listener patch, and the page's MessageEvent data getter. Plus a
    // read-only wrap of send to see our own market orders. The script never sends anything itself.
    // ---------------------------------------------------------------------------------------------------------------
    const seen = new WeakSet(), attached = new WeakSet(), listenerMap = new WeakMap();
    const isGameSocket = s => { try { return !!(s && typeof s.url === "string" && /api(?:-test)?\.milkywayidle(?:cn)?\.com\/ws/.test(s.url)); } catch (_e) { return false; } };
    const handleEvent = e => { if (!e || seen.has(e)) return; seen.add(e); try { onMessage(e.data); } catch (_e) { /* quiet */ } };
    function attach(ws) {
        if (!isGameSocket(ws) || attached.has(ws)) return;
        attached.add(ws); state.sockets++;
        ws.addEventListener("message", handleEvent);
        try { const send = ws.send; if (typeof send === "function" && !send.__mdsWrapped) { const wrapped = function (data) { try { if (typeof data === "string") onOutgoing(data); } catch (_e) { /* never in the way */ } return send.apply(this, arguments); }; wrapped.__mdsWrapped = true; ws.send = wrapped; } } catch (_e) { /* fine */ }
    }
    function hookConstructor() {
        const wrap = Original => { if (!Original || Original.__mdsWrapped) return Original; const P = new Proxy(Original, { construct(t, args, nt) { const ws = Reflect.construct(t, args, nt); attach(ws); return ws; } }); try { Object.defineProperty(P, "__mdsWrapped", { value: true }); } catch (_e) { /* fine */ } return P; };
        const desc = Object.getOwnPropertyDescriptor(W, "WebSocket"); let current = wrap(W.WebSocket);
        try { if (desc && (desc.get || desc.set)) W.WebSocket = current; else Object.defineProperty(W, "WebSocket", { configurable: true, get() { return current; }, set(n) { current = wrap(n); } }); }
        catch (error) { warn("constructor hook failed", error); try { W.WebSocket = current; } catch (_e) { /* prototype hook remains */ } }
    }
    function hookPrototype() {
        const proto = W.WebSocket && W.WebSocket.prototype; if (!proto || proto.__mdsPatched) return;
        const add = proto.addEventListener, rem = proto.removeEventListener;
        if (typeof add === "function") proto.addEventListener = function (type, listener, options) {
            if (type !== "message" || !listener) return add.call(this, type, listener, options);
            const wrapped = function (event) { if (isGameSocket(this)) { attach(this); handleEvent(event); } if (typeof listener === "function") return listener.call(this, event); if (listener && typeof listener.handleEvent === "function") return listener.handleEvent(event); return undefined; };
            listenerMap.set(listener, wrapped); return add.call(this, type, wrapped, options);
        };
        if (typeof rem === "function") proto.removeEventListener = function (type, listener, options) { return rem.call(this, type, listenerMap.get(listener) || listener, options); };
        const om = Object.getOwnPropertyDescriptor(proto, "onmessage");
        if (om && om.set) Object.defineProperty(proto, "onmessage", { configurable: true, get: om.get, set(h) { if (typeof h !== "function") return om.set.call(this, h); return om.set.call(this, function (event) { if (isGameSocket(this)) { attach(this); handleEvent(event); } return h.call(this, event); }); } });
        try { Object.defineProperty(proto, "__mdsPatched", { value: true }); } catch (_e) { proto.__mdsPatched = true; }
    }
    function hookMessageData() {
        try {
            const proto = W.MessageEvent && W.MessageEvent.prototype; const desc = proto && Object.getOwnPropertyDescriptor(proto, "data");
            if (!desc || typeof desc.get !== "function" || desc.get.__mdsData) return;
            const original = desc.get;
            const hooked = function () { const v = original.call(this); try { const s = this.currentTarget || this.target; if (isGameSocket(s)) { attach(s); if (!seen.has(this)) { seen.add(this); state.viaData++; onMessage(v); } } } catch (_e) { /* never in the way */ } return v; };
            try { Object.defineProperty(hooked, "__mdsData", { value: true }); } catch (_e) { /* fine */ }
            Object.defineProperty(proto, "data", { ...desc, get: hooked });
        } catch (error) { warn("message-data hook failed", error); }
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Runs and time, derived from the record. Pure: events in, runs + time summary out. test/derive.test.mjs runs this
    // same block over an exported record, so it uses nothing from the script's state; cfg carries what it needs.
    //
    // The party chat ledger is the clock: each systemChatMessage.partyKeyCount is a run start, and the run lasts until
    // the next party system message about the dungeon (the next key count = cleared, partyWaveFailed = failed,
    // partyBattleEnded = cancelled). That is also how Toolasha numbers runs, so the two agree to the second. Live
    // events (start/clear/fail/stop from the socket) fill in waves, chests, keys charged, deaths and XP, and stand in
    // for the ledger when there is none (solo, or chat history lost).
    // <derive>
    function derive(events, nowMs, cfg) {
        const C = Object.assign({ selfName: null, recordStart: 0, maxRunMs: 60 * 60e3, craftBurstMs: 90e3, offlineMinMs: 60e3, isChest: () => false, isKey: () => false, keyOf: () => null }, cfg || {});
        const n = v => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
        const evs = events.filter(e => e && e.kind !== "consume").sort((a, b) => a.at - b.at);
        const markers = [], liveStarts = [], liveEnds = [], crafts = [], offline = [], keyMoves = [];
        const opens = [];
        const seenChat = new Set();
        let zoneSeen = null;
        for (const e of evs) {
            switch (e.kind) {
                case "chat": {
                    const key = `${e.at}|${e.m}|${typeof e.meta === "string" ? e.meta : JSON.stringify(e.meta || "")}`;
                    if (seenChat.has(key)) break; seenChat.add(key); // a replayed history once duplicated live messages
                    const m = String(e.m || "").replace("systemChatMessage.", "");
                    let meta = e.meta; if (typeof meta === "string") { try { meta = JSON.parse(meta); } catch (_x) { meta = {}; } } meta = meta || {};
                    if (m === "partyKeyCount") markers.push({ t: e.at, type: "start", keys: C.selfName && e.keyCounts && e.keyCounts[C.selfName] != null ? n(e.keyCounts[C.selfName]) : null });
                    else if (m === "partyWaveFailed") markers.push({ t: e.at, type: "fail", wave: n(meta.wave) || null });
                    else if (m === "partyBattleEnded") markers.push({ t: e.at, type: "ended", zone: meta.actionHrid || null });
                    else if (m === "partyBattleStarted") markers.push({ t: e.at, type: "began", zone: meta.actionHrid || null });
                    break;
                }
                case "start": liveStarts.push(e); zoneSeen = e.zone || zoneSeen; break;
                case "clear": case "fail": case "stop": liveEnds.push(e); zoneSeen = e.zone || zoneSeen; break;
                case "craft": crafts.push(e); for (const o of (e.outputs || [])) if (C.isKey(o.item)) keyMoves.push({ t: e.at, item: o.item, delta: n(o.qty) }); break;
                case "buy": if (C.isKey(e.item)) keyMoves.push({ t: e.at, item: e.item, delta: n(e.qty) }); break;
                case "sell": if (C.isKey(e.item)) keyMoves.push({ t: e.at, item: e.item, delta: -n(e.qty) }); break;
                case "open": {
                    opens.push(e);
                    for (const g of (e.gains || [])) if (C.isKey(g.item)) keyMoves.push({ t: e.at, item: g.item, delta: n(g.qty) });
                    break;
                }
                case "offline": {
                    // Old records carry the game's 72 h horizon as `to`; the window can never run past the login itself.
                    const from = n(e.from), to = Math.min(n(e.to) || e.at, e.at);
                    if (to > from && (to - from >= C.offlineMinMs || (e.items || []).length)) offline.push({ from, to, items: e.items || [], xp: e.xpBySkill || {} });
                    break;
                }
                default: break;
            }
        }
        markers.sort((a, b) => a.t - b.t);
        // Deaths per run. New records carry the delta (deathsTotal beside it); older ones carry the player's cumulative
        // count for the whole party action, so the delta is taken against the previous live end of the same action.
        const deathsOf = new Map();
        { let lastTotal = null, lastAt = 0, lastB = null;
          for (const e of liveEnds.slice().sort((a, b) => a.at - b.at)) {
              if (e.deathsTotal != null || e.deaths == null) { deathsOf.set(e.id, e.deaths != null ? n(e.deaths) : null); if (e.deathsTotal != null) { lastTotal = n(e.deathsTotal); lastAt = e.at; lastB = e.battleId; } continue; }
              const cont = lastTotal != null && e.battleId != null && lastB != null && n(e.battleId) >= n(lastB) && e.at - lastAt < 2 * 3600e3;
              deathsOf.set(e.id, cont ? Math.max(0, n(e.deaths) - lastTotal) : null); lastTotal = n(e.deaths); lastAt = e.at; lastB = e.battleId;
          } }
        let curZone = null;
        for (const x of markers) { if (x.type === "began" && x.zone) curZone = x.zone; if (x.type === "start") x.zone = curZone; }
        const usedLive = new Set();
        const runs = [];
        // liveStarts, liveEnds and keyMoves are in time order (pushed while walking the sorted events), so each run
        // jumps to its stretch of them instead of scanning from the start: the scans made this loop grow with runs x
        // events (operator's record, 2026-11-28: 9,854 events, 927 ms a pass, run on every sale).
        const firstAt = (list, t, key) => { let lo = 0, hi = list.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid][key] < t) lo = mid + 1; else hi = mid; } return lo; };
        const firstAfter = (list, t, key) => { let lo = 0, hi = list.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid][key] <= t) lo = mid + 1; else hi = mid; } return lo; };
        const ownStart = new Map(); for (const e of liveStarts) if (!e.partial && e.runId && !ownStart.has(e.runId)) ownStart.set(e.runId, e);
        for (let i = 0; i < markers.length; i++) {
            const s = markers[i]; if (s.type !== "start") continue;
            let end = null; for (let j = i + 1; j < markers.length; j++) { const x = markers[j]; if (x.type === "start" || x.type === "fail" || x.type === "ended") { end = x; break; } }
            const limit = end ? end.t + (end.type === "ended" ? 60e3 : 5e3) : nowMs; // a live stop trails the chat's ended message
            let liveStart = null; for (let k = firstAt(liveStarts, s.t - 10e3, "at"); k < liveStarts.length && liveStarts[k].at <= s.t + 10e3; k++) if (!usedLive.has(liveStarts[k].id)) { liveStart = liveStarts[k]; break; }
            let liveEnd = null; for (let k = firstAfter(liveEnds, s.t, "at"); k < liveEnds.length && liveEnds[k].at <= limit; k++) if (!usedLive.has(liveEnds[k].id)) { liveEnd = liveEnds[k]; break; }
            if (liveEnd && !liveStart) { const own = liveEnd.runId ? ownStart.get(liveEnd.runId) : null; if (own && Math.abs(own.at - s.t) > 10e3) liveEnd = null; } // that clear has a start of its own elsewhere
            if (liveStart) usedLive.add(liveStart.id); if (liveEnd) usedLive.add(liveEnd.id);
            for (let k = firstAfter(liveStarts, s.t, "at"); k < liveStarts.length && liveStarts[k].at < limit; k++) if (liveStarts[k].partial) usedLive.add(liveStarts[k].id); // a join mid-run is not a run
            const zone = (liveEnd && liveEnd.zone) || (liveStart && liveStart.zone) || s.zone || zoneSeen;
            const run = { zone, startAt: s.t, endAt: null, durationMs: null, result: null, waves: null, chests: null, keysCharged: null, keysSrc: null, deaths: null, xpBySkill: null, xpPartial: !liveStart || !!liveStart.partial, battleId: liveStart ? liveStart.battleId : (liveEnd ? liveEnd.battleId : null), tier: liveStart && liveStart.tier != null ? liveStart.tier : (liveEnd && liveEnd.tier != null ? liveEnd.tier : null), source: liveEnd ? "chat+live" : "chat", keysBefore: s.keys, keysAfter: null, clearAt: null, note: null };
            if (end && end.type === "start") {
                run.keysAfter = end.keys;
                if (end.t - s.t > C.maxRunMs && !(liveEnd && liveEnd.kind === "clear")) { run.result = "unknown"; run.gapTo = end.t; run.note = "no end in the chat ledger and the next start is more than an hour later"; }
                else { run.result = liveEnd && liveEnd.kind === "fail" ? "fail" : "clear"; run.endAt = end.t; }
            } else if (end && end.type === "fail") { run.result = "fail"; run.endAt = end.t; run.waves = end.wave; }
            else if (end && end.type === "ended") { if (liveEnd && liveEnd.kind === "clear") { run.result = "clear"; run.endAt = liveEnd.at; } else { run.result = "cancelled"; run.endAt = end.t; } }
            else if (liveEnd) { run.result = liveEnd.kind === "stop" ? "cancelled" : liveEnd.kind; run.endAt = liveEnd.at; }
            else if (nowMs - s.t <= C.maxRunMs) run.result = "open";
            else { run.result = "unknown"; run.gapTo = null; run.note = "no end seen"; }
            if (liveEnd) {
                if (liveEnd.kind === "clear") run.clearAt = liveEnd.at;
                // A clear is every wave even when the script saw none of them (it started mid-run); XP and deaths it did not
                // see are unknown, not zero.
                if (liveEnd.waves > 0) run.waves = liveEnd.waves; else if (liveEnd.kind === "clear" && C.maxWavesOf) run.waves = C.maxWavesOf(run.zone) || null;
                const blind = !!liveEnd.noBattleSeen || (liveEnd.kind === "clear" && !(liveEnd.waves > 0));
                run.chests = Array.isArray(liveEnd.chests) ? liveEnd.chests : null; run.deaths = blind ? null : (deathsOf.get(liveEnd.id) ?? null); run.xpBySkill = blind || !liveEnd.xpBySkill || !Object.keys(liveEnd.xpBySkill).length ? null : liveEnd.xpBySkill; run.keyCost = liveEnd.keyCost || null; run.xpEnd = liveEnd.xpEnd || null;
                if (blind) run.note = "script was not running for the battles of this run: waves, deaths and XP not seen";
                if (liveEnd.keysCharged != null) { run.keysCharged = n(liveEnd.keysCharged); run.keysSrc = "clear message"; }
            }
            if (run.result === "clear" && run.keysCharged == null && run.keysBefore != null && run.keysAfter != null && end) {
                const keyItem = C.keyOf(zone);
                let adj = 0; for (let k = firstAfter(keyMoves, s.t, "t"); k < keyMoves.length && keyMoves[k].t <= end.t; k++) if (!keyItem || keyMoves[k].item === keyItem) adj += keyMoves[k].delta;
                const charged = run.keysBefore - run.keysAfter + adj;
                if (charged >= 0) { run.keysCharged = charged; run.keysSrc = "key count"; }
            }
            if (run.endAt != null) run.durationMs = run.endAt - run.startAt;
            runs.push(run);
        }
        // Live runs the ledger does not cover (solo, or history lost).
        const inside = (t, slack) => runs.some(r => r.result !== "unknown" && t >= r.startAt - 10e3 && (r.endAt == null ? t <= nowMs : t < r.endAt + slack));
        const endsByRun = new Map(); for (const e of liveEnds) if (e.runId) { const l = endsByRun.get(e.runId); if (l) l.push(e); else endsByRun.set(e.runId, [e]); }
        for (const ls of liveStarts) {
            if (usedLive.has(ls.id)) continue; usedLive.add(ls.id);
            if (inside(ls.at, 0)) continue;
            const le = ls.runId ? (endsByRun.get(ls.runId) || []).find(e => !usedLive.has(e.id)) || null : null; if (le) usedLive.add(le.id);
            const result = le ? (le.kind === "stop" ? "cancelled" : le.kind) : (nowMs - ls.at <= C.maxRunMs ? "open" : "unknown");
            runs.push({ zone: ls.zone, tier: ls.tier != null ? ls.tier : (le ? le.tier : null), startAt: ls.at, endAt: le ? le.at : null, durationMs: le ? le.at - ls.at : null, result, waves: le ? le.waves : null, chests: le && Array.isArray(le.chests) ? le.chests : null, keysCharged: le && le.keysCharged != null ? n(le.keysCharged) : null, keysSrc: le && le.keysCharged != null ? "clear message" : null, deaths: le ? deathsOf.get(le.id) ?? null : null, xpBySkill: le ? le.xpBySkill || null : null, xpPartial: !!ls.partial, battleId: ls.battleId, source: "live", partial: !!ls.partial, clearAt: le && le.kind === "clear" ? le.at : null, note: ls.partial ? "seen from a join, start time is the join" : null });
        }
        for (const le of liveEnds) {
            if (usedLive.has(le.id) || inside(le.at, 5e3)) continue; usedLive.add(le.id);
            const startAt = le.at - (n(le.durationMs) || 0);
            runs.push({ zone: le.zone, tier: le.tier != null ? le.tier : null, startAt, endAt: le.at, durationMs: n(le.durationMs) || null, result: le.kind === "stop" ? "cancelled" : le.kind, waves: le.waves, chests: Array.isArray(le.chests) ? le.chests : null, keysCharged: le.keysCharged != null ? n(le.keysCharged) : null, keysSrc: le.keysCharged != null ? "clear message" : null, deaths: deathsOf.get(le.id) ?? null, xpBySkill: le.xpBySkill || null, xpPartial: true, battleId: le.battleId, source: "live", clearAt: le.kind === "clear" ? le.at : null, note: "end seen without its start" });
        }
        runs.sort((a, b) => a.startAt - b.startAt);
        // The record window. Runs that began before it count only if they were still going when it began.
        const windowStart = C.recordStart || (runs.length ? runs[0].startAt : nowMs), windowEnd = nowMs;
        // XP for a run whose battles the script missed: the lifetime totals every run end records make it the total at
        // this end minus the total at the previous run's end, when that end came just before this run started (runs chain
        // back to back and XP only moves in battle). Otherwise it stays unknown.
        runs.sort((a, b) => a.startAt - b.startAt);
        for (let i = 1; i < runs.length; i++) {
            const r = runs[i], p = runs[i - 1];
            if (r.xpBySkill || !r.xpEnd || !p.xpEnd || p.endAt == null || r.startAt - p.endAt > 60e3) continue;
            const d = {}; for (const [k, v] of Object.entries(r.xpEnd)) { const dv = n(v) - n(p.xpEnd[k]); if (dv > 0 && k !== "/skills/total_level") d[k] = dv; }
            if (Object.keys(d).length) { r.xpBySkill = d; r.xpPartial = false; r.xpSrc = "lifetime totals at the two run ends"; r.note = r.note ? r.note.replace(/: waves, deaths and XP not seen/, ": deaths not seen; XP from the lifetime totals at the two run ends") : null; }
        }
        // A run's XP is combat XP only, whatever the stored event holds (records from before 0.2.68 carry crafting XP in it).
        const combatXp = x => { if (!x || !C.isCombatSkill) return x; const o = {}; for (const [k, v] of Object.entries(x)) if (C.isCombatSkill(k)) o[k] = v; return o; };
        for (const r of runs) if (r.xpBySkill) { const o = combatXp(r.xpBySkill); r.xpBySkill = Object.keys(o).length ? o : null; }
        const keptAll = runs.filter(r => r.startAt >= windowStart || (r.endAt == null ? r.result === "open" : r.endAt > windowStart));
        for (const r of keptAll) if (r.startAt < windowStart) r.spansRecordStart = true;
        // One dungeon at one tier (C.scope = { zone, tier }; the Overview follows the dungeon in progress since 0.2.68).
        // A run the chat ledger rebuilt carries no tier: C.tierAt asks the game's Loot & XP Log for the session over it,
        // and a run whose tier is still unknown is counted in tierUnknown and left out, never guessed.
        let tierUnknown = 0;
        const kept = !C.scope ? keptAll : keptAll.filter(r => { if (r.zone !== C.scope.zone) return false; if (C.scope.tier == null) return true; const tr = r.tier != null ? r.tier : (C.tierAt ? C.tierAt(r.startAt, r.zone) : null); if (tr == null) { tierUnknown++; return false; } return n(tr) === C.scope.tier; });
        const clip = (a, b) => [Math.max(a, windowStart), Math.min(b, windowEnd)];
        const merge = ivs => { const s = ivs.filter(iv => iv[1] > iv[0]).sort((x, y) => x[0] - y[0]); const out = []; for (const iv of s) { const last = out[out.length - 1]; if (last && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1]); else out.push([iv[0], iv[1]]); } return out; };
        const sum = ivs => ivs.reduce((s, iv) => s + (iv[1] - iv[0]), 0);
        const complement = (ivs, a, b) => { const out = []; let cur = a; for (const iv of ivs) { if (iv[0] > cur) out.push([cur, Math.min(iv[0], b)]); cur = Math.max(cur, iv[1]); if (cur >= b) break; } if (cur < b) out.push([cur, b]); return out.filter(iv => iv[1] > iv[0]); };
        // Both sides come out of merge or complement: sorted and non-overlapping, so one sweep finds every overlap.
        const intersect = (A, B) => { const out = []; let i = 0, j = 0; while (i < A.length && j < B.length) { const x = Math.max(A[i][0], B[j][0]), y = Math.min(A[i][1], B[j][1]); if (y > x) out.push([x, y]); if (A[i][1] < B[j][1]) i++; else j++; } return merge(out); };
        const dungeonIv = [], unknownIv = [];
        for (const r of kept) { if (r.result === "unknown") unknownIv.push(clip(r.startAt, r.gapTo || nowMs)); else dungeonIv.push(clip(r.startAt, r.endAt == null ? nowMs : r.endAt)); }
        // The game's Loot & XP Log fills the time this record did not watch (operator, 2026-11-22). A log session is one
        // action from its start to its end by the game's own clock, offline included: a dungeon session is time in
        // dungeons, a key craft session is crafting, any other session is time between runs. What stays unaccounted is
        // a stretch with no run end in the chat ledger AND no log session over it.
        const logIv = { dungeon: [], craft: [], other: [] };
        for (const e of (C.logSessions || [])) { if (C.scope && C.isDungeon && C.isDungeon(e.action) && !(e.action === C.scope.zone && (C.scope.tier == null || (e.tier != null && n(e.tier) === C.scope.tier)))) continue; const iv = clip(n(e.start), n(e.end) || n(e.start)); if (!(iv[1] > iv[0])) continue; (C.isDungeon && C.isDungeon(e.action) ? logIv.dungeon : C.isKeyCraft && C.isKeyCraft(e.action) ? logIv.craft : logIv.other).push(iv); }
        const watchedMerged = merge(dungeonIv), dungeonMerged = merge([...dungeonIv, ...logIv.dungeon]);
        const unknownOnly = intersect(merge(unknownIv), complement(merge([...dungeonMerged, ...logIv.craft, ...logIv.other]), windowStart, windowEnd));
        const between = complement(merge([...dungeonMerged, ...unknownOnly]), windowStart, windowEnd);
        const offlineIv = merge(offline.map(o => clip(o.from, o.to)));
        const bursts = []; for (const c of crafts) { const last = bursts[bursts.length - 1]; if (last && c.at - last.last <= C.craftBurstMs) { last.last = c.at; last.n++; } else bursts.push({ first: c.at, last: c.at, n: 1 }); }
        const craftIv = merge([...bursts.map(b => { const per = b.n > 1 ? (b.last - b.first) / (b.n - 1) : 10e3; return clip(b.first - per, b.last); }), ...logIv.craft]);
        const craftingBetween = intersect(between, craftIv), offlineBetween = intersect(between, offlineIv);
        const S = { windowStart, windowEnd, totalMs: windowEnd - windowStart, clears: 0, fails: 0, cancelled: 0, open: 0, unknown: 0, chests: {}, chestTotal: 0, keysCharged: 0, deaths: 0, clearMs: [], runMs: [], dungeonMs: sum(dungeonMerged), dungeonWatchedMs: sum(watchedMerged), dungeonLogMs: sum(dungeonMerged) - sum(watchedMerged), unknownMs: sum(unknownOnly), betweenMs: sum(between), craftingMs: sum(craftingBetween), offlineBetweenMs: sum(offlineBetween), offlineMs: sum(offlineIv), crafts: crafts.length, keysCrafted: crafts.reduce((s, c) => s + (c.outputs || []).reduce((a, o) => a + n(o.qty), 0), 0), counted: {} };
        // Items that are only counted (cowbells): total and per chest type, with how many chests of that type were opened.
        {
            const openedBy = {};
            for (const e of opens) { if (e.at < windowStart) continue; openedBy[e.chest] = (openedBy[e.chest] || 0) + (n(e.count) || 1); }
            for (const e of opens) { if (e.at < windowStart) continue; for (const g of (e.gains || [])) { if (!(g.counted || (C.isCounted && C.isCounted(g.item)))) continue; const c = S.counted[g.item] || (S.counted[g.item] = { qty: 0, byChest: {} }); c.qty += n(g.qty); const b = c.byChest[e.chest] || (c.byChest[e.chest] = { qty: 0, opened: 0 }); b.qty += n(g.qty); } }
            for (const c of Object.values(S.counted)) for (const [chest, b] of Object.entries(c.byChest)) b.opened = openedBy[chest] || 0;
        }
        S.otherMs = Math.max(0, S.betweenMs - S.craftingMs - S.offlineBetweenMs); S.tierUnknown = tierUnknown;
        for (const r of kept) {
            if (r.result === "clear") { S.clears++; if (r.durationMs != null) { S.clearMs.push(r.durationMs); S.runMs.push(r.durationMs); } }
            else if (r.result === "fail") { S.fails++; if (r.durationMs != null) S.runMs.push(r.durationMs); }
            else if (r.result === "cancelled") S.cancelled++; else if (r.result === "open") S.open++; else S.unknown++;
            if (r.keysCharged) S.keysCharged += r.keysCharged; if (r.deaths) S.deaths += r.deaths;
            for (const c of (r.chests || [])) { S.chests[c.item] = (S.chests[c.item] || 0) + n(c.qty); S.chestTotal += n(c.qty); }
        }
        const mean = a => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
        S.avgClearMs = mean(S.clearMs); S.avgRunMs = mean(S.runMs); S.fastestMs = S.clearMs.length ? Math.min(...S.clearMs) : null; S.slowestMs = S.clearMs.length ? Math.max(...S.clearMs) : null;
        S.failRate = S.clears + S.fails ? S.fails / (S.clears + S.fails) : null;
        const blocks = offline.map(o => { const b = { from: o.from, to: o.to, ms: o.to - o.from, chests: {}, chestTotal: 0, keys: {}, xp: combatXp(o.xp), runsInLedger: kept.filter(r => r.startAt >= o.from && r.startAt <= o.to).length }; for (const it of o.items) { if (C.isChest(it.item)) { b.chests[it.item] = (b.chests[it.item] || 0) + n(it.delta); b.chestTotal += n(it.delta); } else if (C.isKey(it.item)) b.keys[it.item] = (b.keys[it.item] || 0) + n(it.delta); } return b; }).filter(b => b.ms >= C.offlineMinMs && b.from >= windowStart); // a block that ended at the record's first login is before the record: its chests were in the baseline stock
        return { runs: kept, summary: S, offline: blocks, markers: markers.length };
    }
    // The game's own count over the record (design 4.7: "The game's count is the reference; the record adds what the
    // log does not have"). The Loot & XP Log is the server's tally of every session of a character action: clears,
    // chests and crafted keys, whichever device played them and offline included. Until 2026-11-21 the Overview
    // cards and the Keys table added up only what THIS browser had watched (plus the party chat and the offline
    // summaries), and the log was shown beside it in the Runs tab: 271 watched clears stood where the game counted
    // 2,211, and 1,093 entry keys where about 2,800 had gone (operator: "THE LOOT AND XP LOG WAS ALREADY SUPPOSED TO BE
    // THE TRUSTED SOURCE. THAT WAS IN THE INITIAL DESIGN").
    //
    // A session counts whole when it began inside the record. One that was already running when the record began
    // reports only its total, so it counts from the log's first reading of it inside the record (`first`, an exact
    // snapshot); with no such reading it is left to the record's own events and reported in `uncovered`. Outside
    // what the log covers -- since its last reading, and before that first reading -- the record's own events count,
    // so nothing is counted twice and nothing recent waits for the log to be opened.
    //   sessions: the stored log entries. d: derive()'s result. C: { isDungeon(action), isKeyCraft(action),
    //   isChest(item), isKey(item), crafts: the record's craft events }.
    function logTotals(sessions, d, C) {
        const n = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
        const ws = d.summary.windowStart;
        const T = { read: false, sessions: 0, uncovered: 0, lastEnd: 0, xpMs: 0, log: { clears: 0, chests: {}, crafted: {}, xp: {} }, own: { clears: 0, chests: {}, crafted: {}, xp: {} }, total: { clears: 0, chests: {}, crafted: {}, xp: {} } };
        const addXp = (map, xp, sign) => { for (const [k, v] of Object.entries(xp || {})) if (k !== "/skills/total_level" && n(v)) map[k] = (map[k] || 0) + sign * n(v); };
        const add = (map, drops, sign, pick) => { for (const [k, q] of Object.entries(drops || {})) { const h = String(k).split("::")[0]; if (pick(h)) map[h] = (map[h] || 0) + sign * n(q); } };
        const dungeonCover = [], craftCover = [];
        for (const e of sessions || []) {
            const dungeon = C.isDungeon(e.action), craft = !dungeon && C.isKeyCraft(e.action);
            if ((!dungeon && !craft) || !(n(e.end) > ws)) continue;
            let from = n(e.start), base = null;
            if (from < ws) { if (!(e.first && n(e.first.at) >= ws)) { T.uncovered++; continue; } from = n(e.first.at); base = e.first; }
            T.read = true; T.lastEnd = Math.max(T.lastEnd, n(e.end));
            if (dungeon) {
                // C.only (one dungeon at one tier): every dungeon session still covers its time, so what this record saw
                // of another dungeon or tier is never added as "not in the log yet"; only the chosen sessions count.
                dungeonCover.push([from, n(e.end)]);
                if (C.only && !C.only(e)) continue;
                T.sessions++; T.log.clears += n(e.count) - (base ? n(base.count) : 0);
                add(T.log.chests, e.drops, 1, C.isChest); if (base) add(T.log.chests, base.drops, -1, C.isChest);
                addXp(T.log.xp, e.xp, 1); if (base) addXp(T.log.xp, base.xp, -1); T.xpMs += Math.max(0, n(e.end) - from);
            } else {
                add(T.log.crafted, e.drops, 1, C.isKey); if (base) add(T.log.crafted, base.drops, -1, C.isKey);
                craftCover.push([from, n(e.end)]);
            }
        }
        const inside = (t, cover) => cover.some(([a, b]) => t >= a && t <= b);
        for (const r of d.runs || []) if (r.result === "clear" && r.endAt != null && r.endAt >= ws && !inside(r.endAt, dungeonCover)) {
            T.own.clears++; for (const c of r.chests || []) T.own.chests[c.item] = (T.own.chests[c.item] || 0) + n(c.qty);
        }
        // XP the log does not have yet: runs wholly outside every session it holds, combat skills only. A run's XP is read
        // from the lifetime totals at two run ends, so it also holds whatever was crafted in between (keys between runs put
        // 4M of crafting XP on a 15M card), and a run that began inside a session is already in that session's XP in part.
        // xpMs is the time those XP figures span, so a rate divides like by like.
        for (const r of d.runs || []) {
            if (r.endAt == null || !(r.endAt >= ws) || !r.xpBySkill || dungeonCover.some(([a, b]) => r.startAt <= b && r.endAt >= a)) continue;
            const x = {}; for (const [k, v] of Object.entries(r.xpBySkill)) if (!C.isCombatSkill || C.isCombatSkill(k)) x[k] = v;
            if (!Object.values(x).some(v => n(v) > 0)) continue;
            addXp(T.own.xp, x, 1); T.xpMs += Math.max(0, n(r.endAt) - n(r.startAt));
        }
        for (const b of d.offline || []) if (b.to >= ws && !inside(b.to, dungeonCover) && (!C.only || b.runsInLedger > 0)) for (const [h, q] of Object.entries(b.chests || {})) if (n(q) > 0 && (!C.only || C.isChest(h))) T.own.chests[h] = (T.own.chests[h] || 0) + n(q);
        for (const c of C.crafts || []) if (n(c.at) >= ws && !inside(n(c.at), craftCover)) for (const o of c.outputs || []) if (C.isKey(o.item)) T.own.crafted[o.item] = (T.own.crafted[o.item] || 0) + n(o.qty);
        T.total.clears = T.log.clears + T.own.clears;
        for (const part of ["chests", "crafted", "xp"]) for (const src of [T.log, T.own]) for (const [h, q] of Object.entries(src[part])) T.total[part][h] = (T.total[part][h] || 0) + q;
        return T;
    }
    // </derive>

    // ---------------------------------------------------------------------------------------------------------------
    // Money: spent, loot value at open, sold, net, and the per-item rows behind them. A pure function of the recorded
    // events plus what the bag holds now, so test/money.test.mjs can run it over an exported record.
    // ---------------------------------------------------------------------------------------------------------------
    // <money>
    // The game's market tax, by item and by date (operator, 2026-11-22, from the patch notes): a Bag of 10 Cowbells has
    // always been taxed 18%; everything else 2% until the patch of 2026-08-13, 5% until the patch of 2026-09-27, 4%
    // since. A sale this record watched carries the tax the game reported and never needs this. It is for a sale with
    // no reported tax (one imported from Toolasha's history) and for valuations with no sale behind them.
    const TAX_STEPS = [[Date.UTC(2026, 7, 13), 0.02], [Date.UTC(2026, 8, 27), 0.05]];
    const TAX_COWBELL_BAG = "/items/bag_of_10_cowbells";
    function marketTaxRate(item, at) {
        if (item === TAX_COWBELL_BAG) return 0.18;
        if (at != null) for (const [until, rate] of TAX_STEPS) if (at < until) return rate;
        return 0.04;
    }
    function deriveMoney(events, X) {
        const n = v => (typeof v === "number" && isFinite(v)) ? v : 0;
        const ws = X.recordStart || 0;
        const bump = (o, k, f) => { const e = o[k] || (o[k] = f()); return e; };
        // Old records hold an instant order twice (once from the item rows, once from the listing); the listing wins.
        const listed = events.filter(e => (e.kind === "buy" || e.kind === "sell") && e.listingId != null);
        const dup = e => (e.kind === "buy" || e.kind === "sell") && e.listingId == null && listed.some(l => l.kind === e.kind && l.item === e.item && l.qty === e.qty && Math.abs(l.at - e.at) < 20000);
        const buys = [], sells = [], crafts = [], opens = [], redeems = [], offline = [], clears = [], keeps = [], values = [];
        let baseline = null;
        for (const e of events) {
            if (e.kind === "baseline") { baseline = e; continue; }
            if (e.at < ws || dup(e)) continue;
            switch (e.kind) {
                case "buy": buys.push(e); break; case "sell": sells.push(e); break; case "craft": crafts.push(e); break;
                case "open": opens.push(e); break; case "redeem": redeems.push(e); break; case "offline": offline.push(e); break;
                case "clear": clears.push(e); break; case "keep": keeps.push(e); break; case "value": values.push(e); break;
                default: break;
            }
        }
        // Tax. The standard rate in force now is the game's rule (marketTaxRate), unless this record's own latest sale
        // says otherwise: the newest watched sale of an ordinary item priced at 10,000 or more a piece (small sales of
        // cheap items measured 4.1% to 4.7% against the 4% rule, so they are no measure; a Cowbell Bag has its own
        // rate). Per item, taxOn() adds the Cowbell Bag's 18%.
        const taxed = sells.filter(s => n(s.gross) > 0 && s.tax != null && !s.imported && s.item !== TAX_COWBELL_BAG && n(s.unitPrice) >= 10000).sort((a, b) => b.at - a.at);
        const tax = { rate: taxed.length ? Math.round(n(taxed[0].tax) / n(taxed[0].gross) * 1000) / 1000 : marketTaxRate(null, null), measured: taxed.length };
        const taxOn = item => (item === TAX_COWBELL_BAG ? marketTaxRate(item, null) : tax.rate);
        // A sale imported from Toolasha's history has no tax from the game: its tax is the rule for that item on that
        // day, whatever figure the import stored (imports before 0.1.3 copied the rate of the latest sale, which could
        // be a Cowbell Bag's 18% or a rounded-up small sale).
        const saleTax = s => {
            if (s.imported && s.taxBasis === "rate") { const t = Math.round(n(s.gross) * marketTaxRate(s.item, s.at)); return { tax: t, net: n(s.gross) - t }; }
            // Tax is always gross − net, so Net's "Sold before tax − Tax" adds up; a sale whose tax was not captured is
            // taxed at the game's rate in both.
            const net = s.net != null ? n(s.net) : n(s.gross) * (1 - marketTaxRate(s.item, s.at));
            return { tax: s.tax != null ? n(s.tax) : n(s.gross) - net, net };
        };
        // Cash out: buys and craft coins.
        const buyBy = {}; let buyTotal = 0;
        for (const b of buys) { const r = bump(buyBy, b.item, () => ({ qty: 0, coins: 0 })); r.qty += n(b.qty); r.coins += n(b.coins); buyTotal += n(b.coins); }
        const craftCoins = crafts.reduce((s, c) => s + n(c.coins), 0);
        const spent = { buys: buyTotal, craftCoins, total: buyTotal + craftCoins, buyBy };
        // A lot the record priced at the key's ask (keys held at record start, before 2026-11-01) is not a tracked
        // cost; it is re-priced like any key whose craft was never seen.
        const lotExact = kc => !!kc && kc.unitCost != null && !/ask|unknown/.test(String(kc.basis || ""));
        // Chests opened: value at bid when opened, coins, the key each opening consumed, items only counted.
        const gained = {}, chestBy = {};
        // An opening is dungeon loot when it is a dungeon chest or a container a dungeon chest can drop (the game's drop
        // tables: a Large Treasure Chest counts wherever it was opened, since it is a large part of a Pirate Chest's
        // value). A box no dungeon chest drops (a task reward and the crates inside it) goes to "other boxes", out of
        // the loot and the net.
        const droppedKeys = {};
        const other = { opened: 0, value: 0, coins: 0, kinds: {} }; const otherIds = new Set();
        // Tokens (operator, 2026-11-22): a token is worth the best bid per token among the shop items it buys, at the
        // opening, the same plain bid the rest of the loot is valued at. An opening recorded since 0.1.2 carries that
        // rate ("open"). An older one takes each shop item's bid from the opening nearest in time that recorded one
        // ("near": every shop item is also a chest drop), or today's bid when the record never saw the item ("now").
        const bidHist = {};
        for (const o of opens) for (const g of (o.gains || [])) if (n(g.bid) > 0 && g.item !== "/items/coin") (bidHist[g.item] = bidHist[g.item] || []).push([n(o.at), n(g.bid)]);
        for (const h of Object.values(bidHist)) h.sort((a, b) => a[0] - b[0]);
        const bidNear = (item, at) => { const h = bidHist[item]; if (!h || !h.length) return null; let lo = 0, hi = h.length - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (h[mid][0] < at) lo = mid + 1; else hi = mid; } const a = h[lo], b = lo > 0 ? h[lo - 1] : null; return b && Math.abs(b[0] - at) <= Math.abs(a[0] - at) ? b[1] : a[1]; };
        const tokenAt = (g, at) => {
            if (n(g.tokenBid) > 0) return { rate: n(g.tokenBid), basis: "open" };
            let best = null;
            for (const e of (X.tokenShop ? X.tokenShop(g.item) : [])) { let bid = bidNear(e.item, at), basis = "near"; if (!(bid > 0)) { bid = X.bidOf(e.item); basis = "now"; } if (!(bid > 0) || !(n(e.tokens) > 0)) continue; const per = bid * (n(e.count) || 1) / n(e.tokens); if (!best || per > best.rate) best = { rate: per, basis }; }
            return best;
        };
        const tokenLoot = { qty: 0, value: 0, open: 0, near: 0, now: 0, unpriced: 0 }, tokenRates = {};
        for (const o of opens) {
            const cnt = n(o.count) || 1;
            const derived = (X.isDungeonChest ? X.isDungeonChest(o.chest) : X.isChest(o.chest)) || (X.isDungeonLoot ? X.isDungeonLoot(o.chest) : false);
            if (!derived) {
                other.opened += cnt; other.coins += n(o.coinsGained); other.kinds[o.chest] = (other.kinds[o.chest] || 0) + cnt; otherIds.add(o.id);
                for (const g of (o.gains || [])) if (g.item !== "/items/coin" && !(g.counted || X.isCounted(g.item)) && n(g.bid) > 0) other.value += g.bid * n(g.qty);
                continue;
            }
            const cb = bump(chestBy, o.chest, () => ({ opened: 0, value: 0, coins: 0, keyCost: 0, keyBasis: {}, counted: {}, keyItem: o.keyItem || null, dungeon: X.isDungeonChest ? X.isDungeonChest(o.chest) : X.isChest(o.chest) }));
            cb.opened += cnt; cb.coins += n(o.coinsGained);
            if (lotExact(o.keyCost)) { cb.keyCost += o.keyCost.unitCost * cnt; cb.keyExact = (cb.keyExact || 0) + cnt; cb.keyBasis[o.keyCost.basis || "?"] = (cb.keyBasis[o.keyCost.basis || "?"] || 0) + cnt; } else cb.keyPending = (cb.keyPending || 0) + cnt;
            let v = 0;
            for (const g of (o.gains || [])) {
                if (g.item === "/items/coin") continue;
                if (g.counted || X.isCounted(g.item)) { cb.counted[g.item] = (cb.counted[g.item] || 0) + n(g.qty); continue; }
                // A key out of a chest goes into stock at no cost and opens a later chest, whose contents are counted then;
                // its own bid would count that chest twice (operator, 2026-12-09: 123 Pirate Chest Keys, 0.495b).
                const gi = bump(gained, g.item, () => ({ qty: 0, value: 0, priced: 0, chests: {} }));
                gi.qty += n(g.qty); gi.chests[o.chest] = (gi.chests[o.chest] || 0) + n(g.qty);
                if (X.isKey(g.item)) { droppedKeys[g.item] = (droppedKeys[g.item] || 0) + n(g.qty); continue; }
                if (n(g.bid) > 0) { gi.value += g.bid * n(g.qty); gi.priced += n(g.qty); v += g.bid * n(g.qty); }
                else if (X.isToken(g.item)) {
                    const t = tokenAt(g, n(o.at)); tokenLoot.qty += n(g.qty);
                    if (!t) { tokenLoot.unpriced += n(g.qty); continue; }
                    const worth = t.rate * n(g.qty); v += worth; cb.tokenValue = (cb.tokenValue || 0) + worth;
                    tokenLoot.value += worth; tokenLoot[t.basis] += n(g.qty); (tokenRates[o.id] = tokenRates[o.id] || {})[g.item] = t.rate;
                }
            }
            cb.value += v;
        }
        // A container that came out of a chest and was opened later (Large Treasure Chest) is worth its contents, not its
        // own bid as well: whatever bid it carried when gained comes off the total once it is opened.
        let revalued = 0;
        for (const [chest, cb] of Object.entries(chestBy)) { const gi = gained[chest]; if (!gi) continue; const avgBid = gi.priced ? gi.value / gi.priced : 0; const opened = Math.min(cb.opened, gi.qty); gi.opened = cb.opened; revalued += avgBid * opened; }
        const chestValue = Object.values(chestBy).reduce((s, c) => s + c.value, 0), chestCoins = Object.values(chestBy).reduce((s, c) => s + c.coins, 0);
        const loot = { atOpen: chestValue - revalued, atOpenRaw: chestValue, revalued, coins: chestCoins, opened: Object.values(chestBy).filter(c => c.dungeon).reduce((s, c) => s + c.opened, 0), nestedOpened: Object.values(chestBy).filter(c => !c.dungeon).reduce((s, c) => s + c.opened, 0), other, otherIds, tokens: tokenLoot, tokenRates, droppedKeys };
        // Redemptions: tokens out, items in. What came in is dungeon loot too.
        const tokens = {};
        for (const [item, gi] of Object.entries(gained)) if (X.isToken(item)) { const t = bump(tokens, item, () => ({ gained: 0, redeemed: 0, received: {} })); t.gained += gi.qty; }
        for (const r of redeems) { const t = bump(tokens, r.token, () => ({ gained: 0, redeemed: 0, received: {} })); t.redeemed += n(r.qty); t.received[r.item] = (t.received[r.item] || 0) + n(r.itemQty); const gi = bump(gained, r.item, () => ({ qty: 0, value: 0, priced: 0, chests: {} })); gi.redeemed = (gi.redeemed || 0) + n(r.itemQty); if (n(r.bid) > 0) { gi.value += r.bid * n(r.itemQty); gi.priced += n(r.itemQty); } }
        for (const [k, t] of Object.entries(tokens)) {
            t.bag = X.held(k); t.held = Math.min(t.bag, Math.max(0, t.gained - t.redeemed)); t.holdover = t.bag - t.held;
            // Worth: the best coins per token any shop item costing only this token sells for at bid, net of tax
            // (the site's rule). Null when no shop item for it has a bid.
            let best = null;
            for (const e of (X.tokenShop ? X.tokenShop(k) : [])) { const bid = X.bidOf(e.item); if (bid == null) continue; const per = bid * (1 - tax.rate) * e.count / e.tokens; if (!best || per > best.perToken) best = { perToken: per, item: e.item, tokens: e.tokens, bid }; }
            t.perToken = best ? best.perToken : null; t.via = best ? best.item : null; t.viaTokens = best ? best.tokens : null;
            t.heldValue = best ? t.held * best.perToken : null; t.holdoverValue = best ? t.holdover * best.perToken : null; t.gainedValue = best ? t.gained * best.perToken : null;
        }
        // Sold: loot (anything the record saw come out of a chest or a redemption) against everything else.
        const lootItems = new Set(Object.keys(gained));
        const sellBy = {}; const sold = { loot: { qty: 0, gross: 0, tax: 0, net: 0 }, other: { qty: 0, gross: 0, tax: 0, net: 0 } };
        for (const s of sells) {
            const r = bump(sellBy, s.item, () => ({ qty: 0, gross: 0, tax: 0, net: 0, loot: lootItems.has(s.item) }));
            const { tax: taxPaid, net } = saleTax(s);
            r.qty += n(s.qty); r.gross += n(s.gross); r.tax += taxPaid; r.net += net;
            const b = r.loot ? sold.loot : sold.other; b.qty += n(s.qty); b.gross += n(s.gross); b.tax += taxPaid; b.net += net;
        }
        // Which chest each sale came from (0.2.71; operator, 2026-12-26: "Items are supposed to be being recorded from each
        // chest opening, and we are timestamping sales. So there's no reason we can't assign alll drops to the dungeon it
        // came from"). Every opening puts its items in stock under the dungeon chest it was; a container out of a chest
        // (Large Treasure Chest) and a token redeemed carry that chest on to what they give; a sale takes the oldest
        // stock of its item first. A sale with no recorded opening behind it (held before the record) is under "".
        // One opening of several containers that came from two dungeons gives one list of items: that list is split by
        // how many of the containers came from each.
        const soldByChest = {};
        {
            const lots = {};
            const put = (item, src, qty, bid) => { if (qty > 0) (lots[item] = lots[item] || []).push({ src, qty, bid }); };
            const take = (item, qty) => { const out = [], q = lots[item] || []; while (qty > 1e-9 && q.length) { const l = q[0], t = Math.min(l.qty, qty); out.push({ src: l.src, qty: t, bid: l.bid }); l.qty -= t; qty -= t; if (l.qty <= 1e-9) q.shift(); } if (qty > 1e-9) out.push({ src: null, qty, bid: null }); return out; };
            const evs = [...opens.map(o => [n(o.at), 0, o]), ...redeems.map(r => [n(r.at), 1, r]), ...sells.map(x => [n(x.at), 2, x])].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
            for (const [, k, e] of evs) {
                if (k === 0) {
                    const cnt = n(e.count) || 1, dungeon = X.isDungeonChest ? X.isDungeonChest(e.chest) : X.isChest(e.chest);
                    if (!dungeon && !(X.isDungeonLoot && X.isDungeonLoot(e.chest))) continue;
                    const srcs = dungeon ? [{ src: e.chest, qty: cnt }] : take(e.chest, cnt);
                    for (const g of (e.gains || [])) { if (g.item === "/items/coin" || g.counted || X.isCounted(g.item)) continue; for (const c of srcs) put(g.item, c.src, n(g.qty) * c.qty / cnt, n(g.bid) > 0 ? g.bid : null); }
                } else if (k === 1) {
                    const tot = n(e.qty); if (!(tot > 0)) continue;
                    for (const u of take(e.token, tot)) put(e.item, u.src, n(e.itemQty) * u.qty / tot, n(e.bid) > 0 ? e.bid : null);
                } else {
                    const q = n(e.qty); if (!(q > 0) || !lootItems.has(e.item)) continue;
                    const { tax: taxPaid, net } = saleTax(e);
                    for (const u of take(e.item, q)) { const part = u.qty / q, b = bump(soldByChest, u.src || "", () => ({ qty: 0, gross: 0, tax: 0, net: 0, below: 0, unpriced: 0 })); b.qty += u.qty; b.gross += n(e.gross) * part; b.tax += taxPaid * part; b.net += net * part; if (u.bid != null) b.below += u.qty * u.bid - n(e.gross) * part; else b.unpriced += u.qty; }
                }
            }
        }
        // Used in runs, at ledger cost: entry keys (live clears carry the lot cost; offline and older clears fall back
        // to the craft average, then the ask), chest keys at the opening, consumables (live uses plus offline deltas).
        const keysUsed = {};
        for (const c of clears) { const k = X.keyOf(c.zone); if (!k || !n(c.keysCharged)) continue; const r = bump(keysUsed, k, () => ({ qty: 0, cost: 0, exact: 0, fallback: 0 })); r.qty += c.keysCharged; if (lotExact(c.keyCost)) { r.cost += c.keyCost.unitCost * c.keysCharged; r.exact += c.keysCharged; } else r.fallback += c.keysCharged; }
        for (const o of offline) for (const it of (o.items || [])) if (X.isKey(it.item) && n(it.delta) < 0) { const r = bump(keysUsed, it.item, () => ({ qty: 0, cost: 0, exact: 0, fallback: 0 })); r.qty += -it.delta; r.fallback += -it.delta; }
        for (const [chest, cb] of Object.entries(chestBy)) if (cb.keyItem) { const r = bump(keysUsed, cb.keyItem, () => ({ qty: 0, cost: 0, exact: 0, fallback: 0 })); r.qty += cb.opened; r.cost += cb.keyCost; r.exact += cb.keyExact || 0; r.fallback += cb.keyPending || 0; }
        // Cost per key when this record has not seen the key crafted: the recipe's materials at their purchase ledger
        // average (asks for materials never bought), plus the recipe's coins. Full recipe quantities: an Artisan saving
        // only shows once a craft has been observed.
        const recipeCost = k => {
            for (const [action, r] of Object.entries(X.keyRecipes || {})) {
                const out = (r.outputs || []).find(o => o.item === k); if (!out || !(out.qty > 0)) continue;
                const art = X.artisanOf ? X.artisanOf(action) : null; const cut = art ? 1 - art.rate : 1;
                let cost = 0, asks = 0, missing = 0;
                for (const i of r.inputs || []) { if (i.item === "/items/coin") { cost += n(i.qty) * cut; continue; } const a = X.avgOf(i.item); const p = a != null ? a : X.askOf(i.item); if (p == null) { missing++; continue; } if (a == null) asks++; cost += p * n(i.qty) * cut; }
                if (missing) return null;
                if (art && art.tea) { const a = X.avgOf(art.tea); const p = a != null ? a : X.askOf(art.tea); if (p != null) cost += p * (art.seconds || 10) / (art.teaSeconds || 300); }
                return { unitCost: cost / out.qty, basis: `craft price${art ? `, artisan ${(art.rate * 100).toFixed(1)}%` : ""}` };
            }
            return null;
        };
        const keyPrice = k => { const u = X.keyAvg(k); if (u != null) return { unitCost: u, basis: "craft average" }; const rc = recipeCost(k); if (rc) return rc; const a = X.askOf(k); return a != null ? { unitCost: a, basis: "key ask now" } : null; };
        // Entry keys by the game's own count (design 4.7): the game charges one entry key for every chest a clear awards,
        // so the log's chests are the keys that went, on any device. What this record watched keeps its exact lot cost;
        // the rest is priced like every other use the record did not watch (craft average, then recipe, then ask).
        const logKeys = (X.logKeys && X.logKeys()) || null;
        for (const [k, q] of Object.entries(logKeys || {})) { const r = bump(keysUsed, k, () => ({ qty: 0, cost: 0, exact: 0, fallback: 0 })); r.watched = r.qty; r.log = q; if (q > r.qty) { r.fallback += q - r.qty; r.qty = q; } }
        const logCrafted = (X.logCrafted && X.logCrafted()) || null;
        for (const [k, r] of Object.entries(keysUsed)) { if (r.fallback) { const p = keyPrice(k); r.fallbackBasis = p ? p.basis : "unknown"; if (p) r.cost += p.unitCost * r.fallback; else r.unknown = r.fallback; } }
        for (const cb of Object.values(chestBy)) if (cb.keyItem && cb.keyPending) { const p = keyPrice(cb.keyItem); if (p) { cb.keyCost += p.unitCost * cb.keyPending; cb.keyBasis[p.basis] = (cb.keyBasis[p.basis] || 0) + cb.keyPending; } }
        const consUsed = {};
        for (const [item, t] of (X.consumeTotals || new Map())) { const r = bump(consUsed, item, () => ({ qty: 0, cost: 0, unknown: 0, offline: 0 })); r.qty += t.qty; r.cost += t.cost; r.unknown += t.unknownQty; }
        for (const o of offline) for (const it of (o.items || [])) if (X.isConsumable(it.item) && n(it.delta) < 0) { const r = bump(consUsed, it.item, () => ({ qty: 0, cost: 0, unknown: 0, offline: 0 })); const q = -it.delta; r.qty += q; r.offline += q; const u = it.unitCost != null ? it.unitCost : X.avgOf(it.item); if (u != null) r.cost += u * q; else r.unknown += q; }
        // Teas drunk while crafting keys: counted with the consumables, costed inside the key (the craft's cost already
        // includes them), so they do not enter the used-in-runs total twice.
        for (const c of crafts) for (const t of (c.teas || [])) { const r = bump(consUsed, t.item, () => ({ qty: 0, cost: 0, unknown: 0, offline: 0 })); r.qty += n(t.qty); r.craftQty = (r.craftQty || 0) + n(t.qty); if (t.unitCost != null) r.craftCost = (r.craftCost || 0) + t.unitCost * n(t.qty); }
        const used = { keys: keysUsed, consumables: consUsed, keyCost: Object.values(keysUsed).reduce((s, r) => s + r.cost, 0), consumableCost: Object.values(consUsed).reduce((s, r) => s + r.cost, 0) };
        used.total = used.keyCost + used.consumableCost;
        used.entryKeyCost = Object.entries(keysUsed).filter(([k]) => X.isEntryKey && X.isEntryKey(k)).reduce((s, [, r]) => s + r.cost, 0); used.chestKeyCost = used.keyCost - used.entryKeyCost;
        // Spent (operator, 2026-11-01): what the runs used, charged as used: entry keys at the clear, chest keys at the
        // open, consumables as consumed, each at its lot or ledger cost. Buys and craft coins are stock, shown but not
        // counted, or they would be charged twice.
        spent.total = used.total; spent.entryKeys = used.entryKeyCost; spent.chestKeys = used.chestKeyCost; spent.consumables = used.consumableCost;
        // Per-item loot rows: what came in, what left, what is still here, what is unaccounted for.
        const keptBy = {}; for (const k of keeps) keptBy[k.item] = (keptBy[k.item] || 0) + n(k.qty);
        const valuedBy = {}; for (const v of values) { const r = bump(valuedBy, v.item, () => ({ qty: 0, value: 0 })); r.qty += n(v.qty); r.value += n(v.qty) * n(v.unitValue); }
        const rows = [];
        for (const [item, gi] of Object.entries(gained)) {
            if (X.isToken(item)) continue;
            const s = sellBy[item] || { qty: 0, gross: 0, net: 0 };
            const held = X.held(item), onMarket = X.listed(item), kept = keptBy[item] || 0, opened = gi.opened || 0;
            const gainedQty = gi.qty + (gi.redeemed || 0);
            const missing = Math.max(0, gainedQty - s.qty - opened - held - onMarket - kept);
            const recordStock = Math.max(0, gainedQty - s.qty - opened - kept);
            const holdover = Math.max(0, held + onMarket - recordStock), heldRecord = Math.max(0, held - holdover);
            const bidNow = X.bidOf(item), bidAtOpen = gi.priced ? gi.value / gi.priced : null;
            // An accepted valuation covers at most what is still missing (a later Keep or sale shrinks it).
            const acc = valuedBy[item] || { qty: 0, value: 0 };
            const accepted = { qty: Math.min(acc.qty, missing), value: acc.qty ? acc.value * Math.min(acc.qty, missing) / acc.qty : 0 };
            const remaining = Math.max(0, missing - accepted.qty);
            const drift = bidNow != null && bidAtOpen ? Math.abs(bidNow - bidAtOpen) / bidAtOpen : null;
            const sellable = !X.isKey(item) && !X.isChest(item) && X.isTradable(item);
            const review = sellable && remaining > 0 && (bidNow == null || (drift != null && drift > (X.reviewPct != null ? X.reviewPct : 0.5)));
            const netBid = bidNow != null ? bidNow * (1 - taxOn(item)) : null;
            rows.push({
                item, gained: gainedQty, fromChests: gi.qty, byChest: gi.chests, redeemed: gi.redeemed || 0, opened, sold: s.qty, soldNet: s.net, soldTax: s.tax || 0, belowBid: s.qty > 0 && gi.priced ? s.qty * (gi.value / gi.priced) - s.gross : null, held: heldRecord, bag: held, holdover, listed: onMarket, kept, missing,
                bidNow, bidAtOpen, heldValue: bidNow != null ? (held + onMarket - holdover) * bidNow : null, holdoverValue: bidNow != null ? holdover * bidNow : null, valueAtOpen: gi.value, unpricedAtOpen: gi.qty - gi.priced,
                acceptedQty: accepted.qty, acceptedValue: accepted.value, remaining, netBid, drift, review,
                missingValue: accepted.value + (!review && netBid != null ? remaining * netBid : 0),
                kind: X.isKey(item) ? "key" : X.isChest(item) ? "chest" : X.isOpenable(item) && X.isTradable(item) ? "container" : X.isTradable(item) ? "loot" : "untradable",
            });
        }
        rows.sort((a, b) => (b.valueAtOpen + b.soldNet) - (a.valueAtOpen + a.soldNet));
        const heldLoot = rows.filter(r => r.kind === "loot").reduce((s, r) => s + n(r.heldValue), 0);
        const holdoverLoot = rows.filter(r => r.kind === "loot" || r.kind === "container").reduce((s, r) => s + n(r.holdoverValue), 0);
        const missingLoot = rows.filter(r => r.kind === "loot" || r.kind === "container").reduce((s, r) => s + r.missingValue, 0);
        const reviewRows = rows.filter(r => r.review).length;
        // Sold below the bid at open (operator, 2026-12-09): each sale against the item's average bid when it came out of a
        // chest or a redemption, before tax. Negative = sold above it. Sales of an item never priced at open are left out.
        const belowBid = { value: rows.reduce((s, r) => s + (r.belowBid || 0), 0), unpriced: rows.filter(r => r.sold > 0 && r.belowBid == null).reduce((s, r) => s + r.sold, 0) };
        // Supplies: keys, consumables and key materials still on hand, at ledger cost.
        const keyItems = new Set([...Object.keys(keysUsed), ...crafts.flatMap(c => (c.outputs || []).map(o => o.item)), ...Object.keys(buyBy).filter(X.isKey), ...((baseline && baseline.keys) || []).map(k => k.item), ...X.heldKeys()]);
        const keys = {};
        for (const k of keyItems) {
            if (X.isRealKey && !X.isRealKey(k)) continue;
            const craftedWatched = crafts.reduce((s, c) => s + (c.outputs || []).filter(o => o.item === k).reduce((a, o) => a + n(o.qty), 0), 0);
            // Crafted by the game's own count when the log has been read (crafts on another device are in it); never
            // fewer than this record watched.
            const craftedByLog = !!(logCrafted && logCrafted[k] != null && logCrafted[k] >= craftedWatched);
            const crafted = craftedByLog ? logCrafted[k] : craftedWatched;
            const bought = buyBy[k] ? buyBy[k].qty : 0, boughtCoins = buyBy[k] ? buyBy[k].coins : 0;
            const u = keysUsed[k] || { qty: 0, cost: 0, exact: 0, fallback: 0 };
            const avg = X.keyAvg(k), price = keyPrice(k);
            const base = ((baseline && baseline.keys) || []).find(b => b.item === k);
            keys[k] = { craftedByLog, craftedWatched, usedByLog: u.log != null && u.qty === u.log, usedWatched: u.watched != null ? u.watched : u.qty, crafted, bought, boughtAvg: bought ? boughtCoins / bought : null, used: u.qty, usedCost: u.cost, usedExact: u.exact, usedFallback: u.fallback, fallbackBasis: u.fallbackBasis || null, held: X.held(k), costPerKey: price ? price.unitCost : null, costBasis: price ? price.basis : "unknown", craftAvg: avg, baseline: base ? base.qty : 0, dropped: gained[k] ? gained[k].qty : 0 };
        }
        const materials = {};
        for (const [action, recipe] of Object.entries(X.keyRecipes || {})) {
            if (!(recipe.outputs || []).some(o => keys[o.item])) continue;
            for (const inp of recipe.inputs) {
                if (inp.item === "/items/coin") continue;
                const m = bump(materials, inp.item, () => ({ item: inp.item, recipes: [], perCraft: n(inp.qty), bought: 0, boughtCoins: 0, consumed: 0, consumedCost: 0, held: X.held(inp.item), avg: X.avgOf(inp.item), baseline: 0 }));
                m.recipes.push(action);
                if (buyBy[inp.item]) { m.bought = buyBy[inp.item].qty; m.boughtCoins = buyBy[inp.item].coins; }
                const base = ((baseline && baseline.items) || []).find(b => b.item === inp.item); if (base) m.baseline = base.qty;
            }
        }
        for (const c of crafts) for (const i of (c.inputs || [])) { const m = materials[i.item]; if (!m) continue; m.consumed += n(i.qty); if (i.unitCost != null) m.consumedCost += i.unitCost * n(i.covered != null ? i.covered : i.qty); }
        const consumables = {};
        const consNames = new Set([...Object.keys(consUsed), ...((baseline && baseline.items) || []).filter(b => b.kind === "consumable").map(b => b.item), ...Object.keys(buyBy).filter(X.isConsumable)]);
        for (const item of consNames) { const u = consUsed[item] || { qty: 0, cost: 0, unknown: 0, offline: 0 }; consumables[item] = { used: u.qty, usedCost: u.cost + (u.craftCost || 0), unknown: u.unknown, offline: u.offline, crafting: u.craftQty || 0, held: X.held(item), avg: X.avgOf(item), bought: buyBy[item] ? buyBy[item].qty : 0 }; }
        const keptRows = Object.entries(keptBy).filter(([, q]) => q > 0).map(([item, qty]) => ({ item, qty, held: X.held(item), bidNow: X.bidOf(item) }));
        const net = sold.loot.net + loot.coins - used.total;
        return { tax, spent, loot, sold, sellBy, soldByChest, used, net, heldLoot, holdoverLoot, missingLoot, reviewRows, belowBid, rows, tokens, chests: chestBy, keys, materials, consumables, kept: keptRows, counts: { buys: buys.length, sells: sells.length, crafts: crafts.length, opens: opens.length, redeems: redeems.length, dropped: events.filter(dup).length } };
    }
    // One dungeon's share of the money (the Overview follows the dungeon in progress since 0.2.68). A key and a chest
    // belong to one dungeon by item, so keys used and loot at open are exact for the dungeon; neither records a tier,
    // so this is the dungeon at every tier. A container that came out of chests (Large Treasure Chest) is shared by
    // how many of them each chest type gave. Loot sold (0.2.71; operator, 2026-12-26: "The economy cards dont make sense
    // when things are mixed") is what deriveMoney matched to this dungeon's chests, sale by sale (M.soldByChest). Held
    // and no-longer-held value are still each item's figure by the share of it this dungeon's chests gave.
    //   M: deriveMoney()'s result. D: { entryKey, chests: [chest items], chestKeys: [key items], consumed: Map(item ->
    //   {cost}) of what this dungeon's runs used, offlineCost: consumables used offline in it, unsplit: consumables
    //   used offline that no single dungeon's runs account for }.
    function dungeonMoney(M, D) {
        const n = v => (typeof v === "number" && isFinite(v)) ? v : 0;
        const chests = new Set(D.chests || []);
        const keyCost = k => (k && M.used.keys[k] ? n(M.used.keys[k].cost) : 0);
        const entryKeys = keyCost(D.entryKey), chestKeys = [...new Set(D.chestKeys || [])].reduce((s, k) => s + keyCost(k), 0);
        let consumables = n(D.offlineCost); for (const u of (D.consumed ? D.consumed.values() : [])) consumables += n(u.cost);
        let value = 0, coins = 0, opened = 0, tokens = 0, nestedOpened = 0;
        for (const c of chests) { const cb = M.chests[c]; if (!cb) continue; value += n(cb.value); coins += n(cb.coins); opened += n(cb.opened); tokens += n(cb.tokenValue); }
        const gained = {};
        for (const r of M.rows) {
            const from = Object.entries(r.byChest || {}).filter(([c]) => chests.has(c)).reduce((s, [, q]) => s + n(q), 0);
            if (!(from > 0)) continue;
            gained[r.item] = from;
            const cb = chests.has(r.item) ? null : M.chests[r.item]; if (!cb || !(r.fromChests > 0)) continue;
            // An opened container: its share of what came out replaces its own bid, which the chest's value held.
            const share = from / r.fromChests;
            value += share * (n(cb.value) - n(r.bidAtOpen) * Math.min(n(cb.opened), r.fromChests)); coins += share * n(cb.coins); tokens += share * n(cb.tokenValue); nestedOpened += share * n(cb.opened);
        }
        const contShare = {}; for (const r of M.rows) if (gained[r.item] && r.fromChests > 0 && !chests.has(r.item) && M.chests[r.item]) contShare[r.item] = gained[r.item] / r.fromChests;
        const sold = { qty: 0, gross: 0, tax: 0, net: 0 }, belowBid = { value: 0, unpriced: 0 }, share = {}; let heldLoot = 0, missingLoot = 0;
        for (const r of M.rows) { if (!(r.fromChests > 0)) continue;
            const q = Object.entries(r.byChest || {}).reduce((t, [c, v]) => t + n(v) * (chests.has(c) ? 1 : n(contShare[c])), 0), sh = Math.min(1, q / r.fromChests); if (!(sh > 0)) continue;
            share[r.item] = sh;
            if (r.kind === "loot") heldLoot += sh * n(r.heldValue);
            if (r.kind === "loot" || r.kind === "container") missingLoot += sh * n(r.missingValue); }
        for (const c of chests) { const b = (M.soldByChest || {})[c]; if (!b) continue; sold.qty += n(b.qty); sold.gross += n(b.gross); sold.tax += n(b.tax); sold.net += n(b.net); belowBid.value += n(b.below); belowBid.unpriced += n(b.unpriced); }
        const spent = { entryKeys, chestKeys, consumables, total: entryKeys + chestKeys + consumables, unsplit: n(D.unsplit) };
        return { spent, loot: { atOpen: value, coins, opened, nestedOpened: Math.round(nestedOpened), tokens: { value: tokens }, droppedKeys: {} }, gained, share, sold, belowBid, heldLoot, missingLoot, net: sold.net + coins - spent.total };
    }
    // </money>


    // ---------------------------------------------------------------------------------------------------------------
    // Panel: Overview, Runs, Data. A "Dungeon Stats" tab in the game's Combat tab strip, and only there: it never floats.
    // ---------------------------------------------------------------------------------------------------------------
    const CSS = `
/* Every size inside the panel is in em of the root font size, so the Settings text-size control scales the whole panel.
   The simulator site's system (zone-page/spira-theme.css + its design system): sea-slate ground, water accent, gold
   only for warnings, Inter, 8px radius, hairline dividers at 16% of the text colour. */
#mds-toggle{position:fixed;left:10px;bottom:10px;z-index:2147483000;background:#1c2a35;color:#e6eff3;border:1px solid rgba(230,239,243,.16);border-radius:8px;padding:7px 12px;font:500 13px/1.2 "Inter",system-ui,sans-serif;cursor:pointer;box-shadow:0 0 0 1px #3f424d}
#mds-toggle:hover{border-color:#45c8d8;color:#a9e9f1}
#mds-toggle[hidden]{display:none}
#mds-root{position:fixed;left:10px;bottom:46px;z-index:2147483000;width:min(840px,calc(100vw - 20px));max-height:min(72vh,700px);display:flex;flex-direction:column;background:#101b24;color:#e6eff3;border-radius:8px;box-shadow:0 0 0 1px #595d6c,0 16px 40px rgba(0,0,0,.65);font:400 14px/1.5 "Inter",system-ui,sans-serif;font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased}
#mds-root[hidden]{display:none}
/* The floating panel's size (operator, 2026-11-26: away from the Combat tab strip it could not be resized). It is held
   at the bottom-left, so the grip is the top-right corner: drag up and right to grow. The size is kept per browser. */
#mds-root .mds-grip{position:absolute;top:-1px;right:-1px;width:16px;height:16px;cursor:nesw-resize;touch-action:none;z-index:4;border-top-right-radius:8px;background:linear-gradient(225deg,#45c8d8 0 3px,transparent 3px 6px,rgba(69,200,216,.6) 6px 8px,transparent 8px)}
#mds-root.docked .mds-grip{display:none}
#mds-root.mds-sized{max-height:none}
#mds-root.mds-sized .mds-body{flex:1 1 auto;min-height:0}
#mds-root.docked{width:auto!important;height:auto!important}
#mds-root.docked{position:static;z-index:auto;width:auto;max-height:none;border:0;border-radius:0;box-shadow:none;background:transparent;margin:0;text-align:left}
/* z-index:auto matters: the strip is a flex container, and a flex item's z-index makes a stacking context even when static, which put the docked panel above the game's popups (z 300). */
#mds-root *{box-sizing:border-box}
#mds-root .mds-head{display:flex;align-items:center;gap:10px;padding:10px 14px 8px}
#mds-root .mds-head strong{font-size:1.214em;font-weight:500;letter-spacing:-.015em}
#mds-root .mds-head .mds-sub{color:#c5d4de;font-size:.857em}
#mds-root .mds-head .mds-x{margin-left:auto;background:none;border:0;color:#c5d4de;font-size:1.43em;line-height:1;cursor:pointer}
#mds-root .mds-head .mds-x:hover{color:#e6eff3}
#mds-root.docked .mds-head .mds-x{display:none}
#mds-root .mds-tabs{display:inline-grid;grid-template-columns:repeat(6,auto);margin:0 14px;border:1px solid rgba(230,239,243,.16);border-radius:8px;overflow:hidden;align-self:flex-start}
#mds-root .mds-tabrow{display:flex;flex-wrap:wrap;align-items:flex-start;gap:8px 0}
#mds-root .mds-bar.mds-io{margin:0 14px;gap:6px 8px;flex:1 1 220px;justify-content:flex-end}
#mds-root #mds-record-file{background-image:linear-gradient(rgba(69,200,216,.38),rgba(69,200,216,.38));background-repeat:no-repeat;background-size:0 100%}
#mds-root #mds-record-file:disabled{cursor:progress;min-width:17em;text-align:left;font-variant-numeric:tabular-nums;transition:background-size .25s linear}
#mds-root .mds-io-l{flex:1 0 100%;text-align:right;font-size:.786em;letter-spacing:.08em;text-transform:uppercase;color:rgba(230,239,243,.6);line-height:1.2}
#mds-root .mds-tabs button{background:transparent;border:0;border-right:1px solid rgba(230,239,243,.16);border-bottom:1px solid rgba(230,239,243,.16);margin:0 -1px -1px 0;color:#e6eff3;padding:6px 14px;cursor:pointer;font:500 1em/1.2 "Inter",system-ui,sans-serif}
#mds-root .mds-tabs button.mds-drop{box-shadow:inset 0 0 0 1px #f0a830}
#mds-root .mds-tabs button:hover{background:rgba(230,239,243,.07)}
#mds-root .mds-tabs button[aria-selected="true"]{color:#45c8d8;box-shadow:inset 0 0 0 1px #45c8d8}
#mds-root .mds-body{overflow:auto;padding:12px 14px 14px}
#mds-root.docked .mds-body{overflow:visible}
#mds-root .mds-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin-bottom:12px}
#mds-root .mds-card{display:flex;flex-direction:column;gap:3px;background:#1c2a35;border-radius:8px;padding:10px 12px;box-shadow:0 0 0 1px #3f424d}
#mds-root .mds-card .l{font-size:.786em;letter-spacing:.1em;text-transform:uppercase;color:#45c8d8}
#mds-root .mds-card .n{font-size:1.643em;font-weight:500;font-variant-numeric:tabular-nums;line-height:1.2}
#mds-root .mds-card small{display:block;color:#c5d4de;font-size:.857em;line-height:1.4}
#mds-root .mds-status{margin:0 0 10px;color:#c5d4de;font-size:.929em}
#mds-root .mds-banner{display:flex;align-items:center;gap:10px;margin:0 0 10px;padding:7px 10px;border:1px solid #45c8d8;border-radius:8px;color:#a9e9f1;font-size:.929em}
#mds-root .mds-banner[hidden]{display:none}
#mds-root .mds-banner a{color:#fff;font-weight:600;text-decoration:underline;cursor:pointer}
#mds-root .mds-banner .mds-x{margin-left:auto;background:none;border:0;color:#a9e9f1;font-size:1.3em;line-height:1;cursor:pointer}
#mds-root .mds-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 10px}
#mds-root .mds-bar button,#mds-root .mds-bar select,#mds-root .mds-bar label,#mds-root button.mds-act{background:transparent;border:1px solid rgba(230,239,243,.16);color:#e6eff3;border-radius:8px;padding:6px 10px;font:500 .929em/1.2 "Inter",system-ui,sans-serif;cursor:pointer}
#mds-root .mds-bar select{background:#1c2a35}
#mds-root .mds-bar label{display:inline-flex;align-items:center;gap:6px;cursor:pointer}
#mds-root .mds-bar label input{accent-color:#45c8d8;margin:0}
#mds-root .mds-bar button:hover,#mds-root button.mds-act:hover{background:rgba(230,239,243,.07)}
#mds-root .mds-bar button.danger{border-color:#d3a13a;color:#f2d99a}
#mds-root .mds-bar button.danger:hover{background:rgba(211,161,58,.12)}
#mds-root button.mds-act{padding:3px 9px;font-size:.857em;white-space:nowrap}
#mds-root td.mds-acts{white-space:nowrap}
#mds-root .mds-head .mds-head-btn{margin-left:6px;background:transparent;border:1px solid rgba(230,239,243,.16);color:#e6eff3;border-radius:8px;padding:3px 9px;font:500 .857em/1.2 "Inter",system-ui,sans-serif;cursor:pointer}
#mds-root .mds-head .mds-head-btn:disabled{opacity:.5;cursor:default}
#mds-root td.mds-acts-plan{width:7.5em;min-width:7.5em;box-sizing:border-box}
#mds-root tr.mds-flash td,#mds-root .mds-card.mds-flash{background:rgba(69,200,216,.18)}
#mds-root td.mds-acts .mds-act+.mds-act{margin-left:6px}
#mds-root .mds-bar .mds-note{color:#c5d4de;font-size:.857em}
#mds-root table{width:100%;border-collapse:collapse;font-size:1em;font-variant-numeric:tabular-nums}
#mds-root th.mds-sort-asc::after{content:" ▲";color:#45c8d8}
#mds-root th.mds-sort-desc::after{content:" ▼";color:#45c8d8}
#mds-root table[data-key] th:hover{color:#e6eff3}
#mds-root th{position:sticky;top:0;background:#1c2a35;text-align:left;cursor:pointer;user-select:none;font-size:.786em;font-weight:500;letter-spacing:.08em;text-transform:uppercase;color:rgba(230,239,243,.6);padding:7px 9px;border-bottom:1px solid rgba(230,239,243,.16)}
#mds-root td{padding:6px 9px;border-bottom:1px solid rgba(230,239,243,.08);vertical-align:top;line-height:1.4;text-align:left}
#mds-root .mds-card,#mds-root .mds-cards,#mds-root p,#mds-root h4,#mds-root .mds-bar{text-align:left}
#mds-root tbody tr:hover td{background:rgba(230,239,243,.04)}
#mds-root td.k{white-space:nowrap;font-weight:500}
#mds-root td.t{white-space:nowrap;color:#c5d4de}
#mds-root td.d{color:#dee9ef;word-break:break-word}
#mds-root td small{display:block;color:#c5d4de;font-size:.786em;font-weight:400}
#mds-root tr.review td.k{color:#f2d99a}
#mds-root tr.clear td.k{color:#a9e9f1}
#mds-root tr.fail td.k,#mds-root tr.stop td.k{color:#e6be62}
#mds-root tr.cancelled td.k,#mds-root tr.offline td{color:#c5d4de}
#mds-root tr.offline td{font-style:italic}
#mds-root tr.open td.k{color:#45c8d8}
#mds-root .mds-wrap{max-height:400px;overflow:auto;border-radius:8px;background:#1c2a35;box-shadow:0 0 0 1px #3f424d}
#mds-root .mds-wrap-chests{max-height:460px}
#mds-root .mds-pane[hidden]{display:none}
#mds-root p.mds-note{color:#c5d4de;font-size:.857em;margin:8px 0 0;line-height:1.45}
#mds-root h4{margin:14px 0 6px;font-size:.786em;font-weight:500;letter-spacing:.08em;text-transform:uppercase;color:rgba(230,239,243,.6)}
#mds-root .mds-scope{margin-left:.8em;letter-spacing:.02em;text-transform:none;color:rgba(230,239,243,.92)}
#mds-root details.mds-fold{margin:0 0 6px}
#mds-root details.mds-fold > summary{display:flex;align-items:baseline;gap:8px;list-style:none;cursor:pointer;margin:12px 0 6px;font-size:.786em;font-weight:500;letter-spacing:.08em;text-transform:uppercase;color:rgba(230,239,243,.6);user-select:none}
#mds-root details.mds-fold:first-child > summary{margin-top:0}
#mds-root details.mds-fold > summary::-webkit-details-marker{display:none}
#mds-root details.mds-fold > summary::before{content:"▸";color:rgba(230,239,243,.5);font-size:1.1em;line-height:1}
#mds-root details.mds-fold[open] > summary::before{content:"▾"}
#mds-root details.mds-fold > summary:hover{color:#e6eff3}
#mds-root .mds-fold-sum{margin-left:auto;text-transform:none;letter-spacing:0;font-size:1.05em;color:#c5d4de}
#mds-root .mds-fold-body > .mds-set:first-child{margin-top:0}
#mds-root details{margin:8px 0}
#mds-root summary{cursor:pointer;color:#a9e9f1}
#mds-root .mds-diag{display:flex;flex-direction:column;gap:12px}
#mds-root .mds-diag-lead{font-size:1em;color:#e6eff3;line-height:1.45}
#mds-root .mds-diag-lead b{color:#a9e9f1;font-weight:600}
#mds-root .mds-diag-h{font-size:.714em;font-weight:500;letter-spacing:.08em;text-transform:uppercase;color:rgba(230,239,243,.6);margin:0 0 5px}
#mds-root .mds-diag-note{color:#c5d4de;font-size:.857em;margin:5px 0 0;line-height:1.45}
#mds-root .mds-diag td.num,#mds-root .mds-diag th.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
#mds-root .mds-diag td.warn{color:#e6be62}
#mds-root .mds-diag-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:2px 18px;background:#1c2a35;border-radius:8px;padding:8px 10px;box-shadow:0 0 0 1px #3f424d;font-size:.929em}
#mds-root .mds-diag-grid > div{display:flex;justify-content:space-between;gap:10px;padding:2px 0;border-bottom:1px solid rgba(230,239,243,.06)}
#mds-root .mds-diag-grid > div span:last-child{font-variant-numeric:tabular-nums;color:#a9e9f1}
#mds-root .mds-diag-chips{display:flex;flex-wrap:wrap;gap:5px}
#mds-root .mds-diag-chips span{background:#1c2a35;box-shadow:0 0 0 1px #3f424d;border-radius:999px;padding:2px 9px;font-size:.857em;font-variant-numeric:tabular-nums}
#mds-root .mds-diag-chips span.warn{color:#e6be62}
#mds-root pre{white-space:pre-wrap;word-break:break-word;background:#1c2a35;padding:8px 10px;border-radius:8px;max-height:220px;overflow:auto;font-size:.857em;box-shadow:0 0 0 1px #3f424d}
#mds-root .mds-flag{border-bottom:1px dotted rgba(230,239,243,.5);cursor:help;white-space:nowrap}
#mds-root .mds-card{cursor:grab}
#mds-root .mds-card.mds-dragging{opacity:.5}
#mds-root .mds-card.mds-drop{box-shadow:0 0 0 2px #45c8d8}
#mds-root .mds-icon{width:1.35em;height:1.35em;vertical-align:-.3em;margin-right:5px}
#mds-root .mds-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:8px;margin-bottom:12px}
#mds-root .mds-tile{display:flex;flex-direction:column;align-items:center;gap:2px;padding:8px 6px;background:#1c2a35;border:0;border-radius:8px;box-shadow:0 0 0 1px #3f424d;color:#e6eff3;font:inherit;cursor:pointer;text-align:center}
#mds-root .mds-tile:hover{box-shadow:0 0 0 1px #45c8d8}
#mds-root .mds-tile.slotted{box-shadow:0 0 0 1px #45c8d8,inset 0 2px 0 #45c8d8}
#mds-root .mds-tile .mds-icon{width:2.2em;height:2.2em;margin:0}
#mds-root .mds-tile strong{font-size:1.07em;font-weight:500;font-variant-numeric:tabular-nums}
#mds-root .mds-tile small{color:#c5d4de;font-size:.786em;line-height:1.2}
#mds-root a.mds-link{color:#a9e9f1;text-decoration:none;border-bottom:1px dotted rgba(169,233,241,.5)}
#mds-root a.mds-link:hover{color:#45c8d8;border-bottom-color:#45c8d8}
#mds-root a.mds-mk{color:inherit;text-decoration:none;cursor:pointer}
#mds-root a.mds-mk:hover{color:#45c8d8}
#mds-root .mds-num{width:7em;background:#1c2a35;border:1px solid rgba(230,239,243,.16);color:#e6eff3;border-radius:6px;padding:4px 6px;font:inherit}
#mds-root input.mds-num.mds-num-wide{width:11.5em;min-width:11.5em}
#mds-root th.mds-dragging{opacity:.5}
#mds-root th.mds-drop{box-shadow:inset 2px 0 0 #45c8d8}
#mds-root .mds-set{margin:4px 0 10px;padding:8px 10px;background:#1c2a35;border-radius:8px;box-shadow:0 0 0 1px #3f424d}
#mds-root .mds-set-title{display:block;font-size:.929em;font-weight:500;margin-bottom:6px}
#mds-root .mds-set .mds-bar{margin:0 0 8px}
#mds-root .mds-set > :last-child{margin-bottom:0}
/* Damage meter (0.2.0): the Damage tab and the block under the game's battle cards. :is() keeps the id's weight. */
:is(#mds-root,#mds-bm) .mds-meter{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
:is(#mds-root,#mds-bm) .mds-meter tr.mds-mrow{cursor:pointer}
:is(#mds-root,#mds-bm) .mds-meter td.mds-mname.mds-oom{color:#ff7b72}
:is(#mds-root,#mds-bm,#mds-bm-pop) p.mds-oom{color:#ff7b72}
:is(#mds-root,#mds-bm) .mds-meter td.mds-mdeaths{color:#ffb86b;text-decoration:underline dotted;text-underline-offset:2px}
:is(#mds-root,#mds-bm) .mds-meter tr.mds-mrow:hover td{background:rgba(230,239,243,.05)}
:is(#mds-root,#mds-bm) .mds-meter td.mds-mname{white-space:nowrap;font-weight:500}
:is(#mds-root,#mds-bm) .mds-meter td.mds-mname::before{content:"▸";display:inline-block;width:1.1em;color:rgba(230,239,243,.5)}
:is(#mds-root,#mds-bm) .mds-meter tr.mds-mrow.open td.mds-mname::before{content:"▾"}
:is(#mds-root,#mds-bm) .mds-meter tr.mds-me td.mds-mname{color:#a9e9f1}
:is(#mds-root,#mds-bm) .mds-meter :is(th,td).n{text-align:right;white-space:nowrap}
:is(#mds-root,#mds-bm) .mds-meter td.mds-mbar{position:relative;min-width:8em}
:is(#mds-root,#mds-bm) .mds-meter td.mds-mbar .fill{transition:width .3s ease-out;position:absolute;left:6px;top:22%;bottom:22%;max-width:calc(100% - 12px);background:rgba(69,200,216,.3);border-radius:3px}
:is(#mds-root,#mds-bm) .mds-meter td.mds-mbar .v{position:relative;padding-left:4px}
:is(#mds-root,#mds-bm) .mds-meter tr.mds-mdetail>td{background:rgba(0,0,0,.2);padding:6px 10px 10px}
:is(#mds-root,#mds-bm,#mds-bm-pop) .mds-msub{width:100%;border-collapse:collapse;font-size:.93em}
:is(#mds-root,#mds-bm,#mds-bm-pop) .mds-msub :is(th,td){padding:3px 8px;text-align:left;position:static}
:is(#mds-root,#mds-bm,#mds-bm-pop) .mds-msub :is(th,td).n{text-align:right}
:is(#mds-root,#mds-bm,#mds-bm-pop) details.mds-mfold{margin:8px 0 0}
:is(#mds-root,#mds-bm,#mds-bm-pop) details.mds-mana>details.mds-mfold{margin:4px 0 0 1.1em}
:is(#mds-root,#mds-bm,#mds-bm-pop) .mds-msub tr.mds-subhead{cursor:pointer}
:is(#mds-root,#mds-bm,#mds-bm-pop) .mds-msub tr.mds-subhead:hover td{background:rgba(230,239,243,.05)}
:is(#mds-root,#mds-bm,#mds-bm-pop) .mds-msub tr.mds-subhead>td:first-child::before{content:"▸";display:inline-block;width:1.1em;color:rgba(230,239,243,.5)}
:is(#mds-root,#mds-bm,#mds-bm-pop) .mds-msub tr.mds-subhead.open>td:first-child::before{content:"▾"}
:is(#mds-root,#mds-bm,#mds-bm-pop) .mds-msub tr:not(.mds-subhead):not(.mds-subrow)>td:first-child{padding-left:calc(8px + 1.1em)}
:is(#mds-root,#mds-bm,#mds-bm-pop) .mds-msub tr.mds-subrow>td{color:#c5d4de;font-size:.95em;background:rgba(0,0,0,.12)}
:is(#mds-root,#mds-bm,#mds-bm-pop) .mds-msub tr.mds-subrow>td:first-child{padding-left:calc(8px + 2.4em)}
:is(#mds-root,#mds-bm,#mds-bm-pop) details.mds-mfold>summary{cursor:pointer;list-style:none;display:block;padding:3px 0;color:#e6eff3;font-size:.93em}
:is(#mds-root,#mds-bm,#mds-bm-pop) details.mds-mfold>summary::-webkit-details-marker{display:none}
:is(#mds-root,#mds-bm,#mds-bm-pop) details.mds-mfold>summary::before{content:"▸";display:inline-block;width:1.1em;color:rgba(230,239,243,.5)}
:is(#mds-root,#mds-bm,#mds-bm-pop) details.mds-mfold[open]>summary::before{content:"▾"}
:is(#mds-root,#mds-bm,#mds-bm-pop) details.mds-mfold>summary b{font-weight:500}
:is(#mds-root,#mds-bm,#mds-bm-pop) details.mds-mfold>summary:hover b{color:#a9e9f1}
:is(#mds-root,#mds-bm,#mds-bm-pop) .mds-hint{color:rgba(230,239,243,.5);font-weight:400}
:is(#mds-root,#mds-bm,#mds-bm-pop) .mds-mlists{display:flex;flex-direction:column;gap:4px;margin-top:8px;font-size:.9em;color:#c5d4de}
:is(#mds-root,#mds-bm,#mds-bm-pop) .mds-mlists b{color:#e6eff3;font-weight:500}
#mds-root .mds-dmg-head{margin:0 0 10px;color:#c5d4de;font-size:.929em}
#mds-root tbody#mds-dmg-sessions tr{cursor:pointer}
#mds-root tbody#mds-dmg-sessions tr.sel td{background:rgba(69,200,216,.12)}
/* The battle panel stacks its parts in a column of fixed height. The meter keeps the height it has with every player
   folded and scrolls inside when one is opened, never more than half the panel (set by renderBattleMeter, which
   measures both: the panel is the chat-resized part of the window, not the window). */
#mds-bm{box-sizing:border-box;width:100%;flex:0 0 auto;align-self:stretch;display:flex;flex-direction:column;overflow:hidden;margin:6px 0 0;padding:6px 10px;background:#101b24;color:#e6eff3;border-radius:8px;box-shadow:0 0 0 1px #3f424d;font:400 13px/1.45 "Inter",system-ui,sans-serif;text-align:left}
#mds-bm *{box-sizing:border-box}
/* The table scrolls inside the block's fixed cap; the head line stays put. */
#mds-bm .mds-bm-body{flex:1 1 auto;min-height:0;overflow:auto}
/* The game centres the unit cards in the battle area (BattlePanel_combatUnitGrid: align-content center, read in its
   stylesheet 2026-11-23). Sat on the line above the consumables instead, the spare height goes above the cards. */
[class*="BattlePanel_combatUnitGrid__"]{align-content:end !important}
#mds-bm .mds-bm-head{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline;margin-bottom:4px}
#mds-bm .mds-bm-head strong{font-weight:500}
#mds-bm .mds-bm-head small{color:#c5d4de;font-size:12px}
#mds-bm .mds-bm-head strong{font-size:14px}
#mds-bm .mds-bm-dps{font-weight:500;color:#a9e9f1}
:is(#mds-bm,#mds-bm-pop) .mds-check{font-size:11px;font-weight:500;color:#9fd9a8;border:1px solid rgba(159,217,168,.35);border-radius:9px;padding:0 6px;cursor:help;white-space:nowrap}
:is(#mds-bm,#mds-bm-pop) .mds-check.bad{color:#f2d99a;border-color:rgba(211,161,58,.5)}
#mds-bm .mds-bm-btns{margin-left:auto;display:flex;gap:6px}
#mds-bm .mds-bm-btns button{background:transparent;border:1px solid rgba(230,239,243,.16);color:#e6eff3;border-radius:6px;padding:2px 8px;font:500 12px/1.3 "Inter",system-ui,sans-serif;cursor:pointer}
#mds-bm .mds-bm-btns button:hover{background:rgba(230,239,243,.07)}
#mds-bm th{position:sticky;top:0;z-index:1;background:#101b24;font-size:11px;font-weight:500;letter-spacing:.06em;text-transform:uppercase;color:rgba(230,239,243,.6);padding:2px 6px;border-bottom:1px solid rgba(230,239,243,.16);text-align:left}
#mds-bm td{padding:2px 6px;border-bottom:1px solid rgba(230,239,243,.08);vertical-align:top;line-height:1.35}
#mds-bm .mds-msub th{position:static;background:none}
@media (prefers-reduced-motion: reduce){:is(#mds-root,#mds-bm) .mds-meter td.mds-mbar .fill{transition:none}}
#mds-bm .mds-meter td.mds-mname::before{content:none}
/* Clicking a player opens their details: said on every row (operator, 2026-11-23). */
#mds-bm .mds-meter td.mds-mname::after{content:"details ›";float:right;margin-left:8px;margin-top:1px;padding:0 7px;border:1px solid rgba(69,200,216,.4);border-radius:9px;font-size:10px;font-weight:500;line-height:1.5;color:#a9e9f1;opacity:.75;vertical-align:1px}
#mds-bm .mds-meter tr.mds-mrow:hover td.mds-mname::after{opacity:1;background:rgba(69,200,216,.18);border-color:#45c8d8}
:is(#mds-root,#mds-bm) .mds-meter th .mds-hint{text-transform:none;letter-spacing:0;font-weight:400;color:rgba(230,239,243,.5)}
/* A player's details from the battle meter open in a popup, so the meter keeps its size (operator, 2026-11-23). */
/* Equal-width digits everywhere a number updates live (suggested 2026-11-23: the meter header jumped as its numbers changed). */
#mds-bm,#mds-bm-pop,#mds-bkeys{font-variant-numeric:tabular-nums}
/* Columns take their content's width and the damage bar the rest (operator, 2026-11-23: blank space between columns);
   a light line between columns, and a grip on each header's right edge to set a width by hand (double-click: automatic). */
:is(#mds-root,#mds-bm) .mds-meter :is(th,td).n,:is(#mds-root,#mds-bm) .mds-meter td.mds-mname,:is(#mds-root,#mds-bm) .mds-meter th[data-mcol="name"]{width:1px;white-space:nowrap}
:is(#mds-root,#mds-bm) .mds-meter :is(th,td).n{padding-left:14px;padding-right:12px}
:is(#mds-root,#mds-bm) .mds-meter tr>:is(th,td)+:is(th,td){border-left:1px solid rgba(230,239,243,.07)}
#mds-bm .mds-meter th{position:relative}
.mds-meter .mds-colrz{position:absolute;top:0;bottom:0;right:-4px;width:8px;cursor:col-resize;z-index:2}
/* The last header's grip stays inside the table: sticking out 4 px gave the meter a horizontal scroll bar. */
.mds-meter th:last-child .mds-colrz{right:0;width:5px}
.mds-meter .mds-colrz:hover{background:rgba(69,200,216,.35)}
/* Number columns keep a floor wide enough for their usual values, so a value gaining a digit does not move the
   columns beside it; the first column takes what is left (the popup's tables and the meter alike). */
.mds-fx{display:inline-block;text-align:right}
:is(#mds-root,#mds-bm) .mds-meter :is(th,td).n{min-width:4.8em}
:is(#mds-root,#mds-bm,#mds-bm-pop) .mds-msub :is(th,td).n{width:1px;min-width:5.8em;white-space:nowrap}
html[data-mds-tg] [class*="BattlePanel_guildPartyArea"] [class*="MiniUnitGrid_miniUnitGrid"]{display:grid !important;grid-template-columns:repeat(auto-fill,var(--mds-tg-w,40px));grid-auto-flow:row;justify-content:start;align-content:start;flex:1 1 auto;width:100%;position:relative;box-sizing:border-box;padding-left:var(--mds-tg-pad,100px);min-height:var(--mds-tg-leadh,0px)}
html[data-mds-tg] [class*="BattlePanel_guildPartyArea"] [class*="MiniUnitGrid_miniUnitGrid"]>[class*="MiniUnitGrid_miniUnitColumn"]{display:contents !important}
html[data-mds-tg] [class*="BattlePanel_guildPartyArea"] [class*="MiniUnitGrid_miniUnitGrid"]>[class*="CombatUnit_combatUnit"]{position:absolute;left:0;top:0}
html[data-mds-tg] [class*="MiniUnitGrid_miniUnitColumn"][data-mds-tgh]::before{content:"";order:var(--mds-tgo,0);grid-column-start:var(--mds-tgc,auto)}
html[data-mds-tg] [class*="MiniUnitGrid_miniUnitColumn"][data-mds-tgh2]::after{content:"";order:var(--mds-tgo2,0);grid-column-start:var(--mds-tgc2,auto)}
html[data-mds-tg] [class*="BattlePanel_battleArea"]:has([class*="BattlePanel_guildPartyArea"])>[class*="BattlePanel_monstersArea"]{align-self:flex-start !important;margin-top:0 !important}
html[data-mds-tg] [class*="BattlePanel_battleArea"]:has([class*="BattlePanel_guildPartyArea"])>[class*="BattlePanel_monstersArea"]>[class*="BattlePanel_combatUnitGrid"]{align-content:start !important;align-items:start !important;margin-top:0 !important}
#mds-tg-heads{position:absolute;left:0;top:0;width:0;height:0;pointer-events:none}
#mds-tg-heads .mds-tgh{position:absolute;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;box-sizing:border-box;text-align:center;font-size:10px;line-height:1.1;color:#e6eff3;background:rgba(230,239,243,.07);border:1px solid rgba(230,239,243,.26);border-radius:4px;overflow:hidden}
#mds-tg-heads .mds-tgh .mds-icon{width:20px;height:20px}
#mds-tg-heads .mds-tgh b{font-weight:600;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#mds-tg-heads .mds-tgh span{opacity:.8;font-variant-numeric:tabular-nums}
.mds-meter th[data-mcol]{cursor:pointer;user-select:none}
.mds-meter th[data-mcol]:hover{color:#e6eff3}
.mds-meter th.mds-sort-asc::after{content:" ▲";color:#45c8d8}
.mds-meter th.mds-sort-desc::after{content:" ▼";color:#45c8d8}
.mds-msub th.mds-sort-asc::after{content:" ▲";color:#45c8d8}
.mds-msub th.mds-sort-desc::after{content:" ▼";color:#45c8d8}
.mds-msub th[data-scol]{cursor:pointer;user-select:none}
.mds-msub td:first-child{white-space:nowrap}
:is(#mds-root,#mds-bm) .mds-meter tfoot tr.mds-mtotal td{font-weight:600;border-top:1px solid rgba(230,239,243,.28);cursor:default}
.mds-msub tfoot tr.mds-total td{font-weight:600;border-top:1px solid rgba(230,239,243,.28)}
/* Fixed slots for the header's two live figures (operator, 2026-11-23): damage up to 999.99m, DPS up to 5 digits. */
#mds-bm .mds-fixd{display:inline-block;min-width:6.9ch;text-align:left}
#mds-bm .mds-fixp{display:inline-block;min-width:5.6ch;text-align:right}
#mds-bm-pop{position:fixed;inset:0;z-index:2147483001;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(0,0,0,.45)}
#mds-bm-pop[hidden]{display:none}
#mds-bm-pop *{box-sizing:border-box}
#mds-bm-pop .mds-pop-card{width:min(780px,100%);max-width:100%;max-height:92vh;min-width:320px;min-height:120px;resize:both;overflow:auto;padding:10px 14px 12px;background:#101b24;color:#e6eff3;border-radius:8px;box-shadow:0 0 0 1px #595d6c,0 16px 40px rgba(0,0,0,.65);font:400 13px/1.45 "Inter",system-ui,sans-serif;text-align:left}
#mds-bm-pop .mds-pop-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px;margin-bottom:8px}
#mds-bm-pop .mds-pop-head strong{font-size:15px;font-weight:500}
#mds-bm-pop .mds-pop-head small{color:#c5d4de;font-size:12px}
#mds-bm-pop .mds-pop-card{position:relative}
#mds-bm-pop .mds-pop-head{padding-right:26px;cursor:move;user-select:none;touch-action:none}
#mds-bm-pop .mds-pop-head button{position:absolute;top:6px;right:10px;background:none;border:0;color:#c5d4de;font-size:20px;line-height:1;cursor:pointer}
#mds-bm-pop .mds-pop-head button:hover{color:#e6eff3}
#mds-bm-pop th{font-size:11px;font-weight:500;letter-spacing:.06em;text-transform:uppercase;color:rgba(230,239,243,.6);border-bottom:1px solid rgba(230,239,243,.16)}
#mds-bm-pop td{border-bottom:1px solid rgba(230,239,243,.08)}
#mds-bm-pop .mds-icon{width:1.2em;height:1.2em;vertical-align:-.25em;margin-right:4px}
#mds-bm tr.mds-flash td{background:rgba(69,200,216,.18)}
/* Keys in the battle window's bottom frame: the game's small item tile, Toolasha's time line under it. */
#mds-bkeys{flex:0 0 auto;width:max-content;font-size:var(--font-size-base);line-height:1.3;font-weight:500;text-align:center}
#mds-tip{position:fixed;z-index:100000;pointer-events:none;max-width:420px;padding:6px 9px;background:#101b24;color:#e6eff3;border-radius:6px;box-shadow:0 0 0 1px #3f424d,0 6px 18px rgba(0,0,0,.45);font:400 12px/1.5 "Inter",system-ui,sans-serif;white-space:pre;text-align:left;font-variant-numeric:tabular-nums}
#mds-tip[hidden]{display:none}
.mds-keywarn{font-size:12px;font-weight:400;white-space:nowrap;cursor:default}
#mds-bavg{flex:0 0 auto;width:max-content;font-size:var(--font-size-base);line-height:1.3;font-weight:500;text-align:center;font-variant-numeric:tabular-nums;cursor:default}
#mds-bavg .mds-ba-time{padding-top:var(--spacing-xs);font-size:var(--font-size-lg,16px);line-height:var(--item-size-small);font-weight:500}
#mds-bavg .mds-ba-sub{font-size:10px;line-height:1.3;font-weight:400;color:#8fa3b0}
.mds-chat-rt{font-variant-numeric:tabular-nums;color:#7fd6a0}
.mds-chat-rt.mds-chat-fail{color:#e88a7a}
.mds-chat-rt .mds-chat-avg{color:#c9b48a}
#mds-bkeys .mds-keywarn{margin-left:8px}
#mds-bkeys .mds-bk-only .mds-keywarn{margin-left:0}
#mds-bkeys .mds-bk-grid{padding-top:var(--spacing-xs);display:flex;gap:var(--spacing-xs);justify-content:center}
#mds-bkeys .mds-bk-tile{position:relative;width:var(--item-size-small);height:var(--item-size-small);border-radius:var(--radius-sm);background-color:var(--color-midnight-500);color:var(--color-text-dark-mode);overflow:hidden}
#mds-bkeys .mds-bk-tile svg{position:absolute;left:15%;top:15%;width:70%;height:70%}
#mds-bkeys .mds-bk-tile span{position:absolute;right:2px;bottom:-1px;font-size:var(--font-size-sm);line-height:var(--line-height-normal);font-weight:var(--font-weight-medium);text-shadow:-1px 0 var(--color-background-game),0 1px var(--color-background-game),1px 0 var(--color-background-game),0 -1px var(--color-background-game)}
#mds-bkeys .mds-bk-time{font-size:10px;line-height:1.3;font-weight:400;text-align:center}
/* The players | monsters divider as a drag handle: 10 px wide on the line, a faint bar on hover. */
#mds-split{position:absolute;top:0;bottom:0;width:10px;cursor:col-resize;z-index:3;touch-action:none}
#mds-split::after{content:"";position:absolute;top:0;bottom:0;left:4px;width:2px;border-radius:1px;background:transparent;transition:background .15s}
#mds-split:hover::after,#mds-split.dragging::after{background:#45c8d8}
#mds-bm .mds-icon{width:1.2em;height:1.2em;vertical-align:-.25em;margin-right:4px}
#mds-bm p{margin:4px 0;color:#c5d4de}
#mds-tab{white-space:nowrap}
`;

    const panel = (() => {
        let root = null, toggle = null, dirty = false, timer = null, filter = "all", open = false, tab = "overview", rowsHeld = false, runsHeld = false;
        const els = {};
        let derived = null, derivedAt = 0, derivedRev = -1, bannerDismissed = false;
        const KINDS = ["all", "start", "clear", "fail", "stop", "spawns", "damage", "craft", "buy", "sell", "open", "consume", "redeem", "chat", "offline", "baseline", "review"];
        const TABS = [["overview", "Overview"], ["runs", "Runs"], ["damage", "Damage"], ["party", "Consumables"], ["keys", "Keys"], ["loot", "Loot"], ["chests", "Chests"], ["enemies", "Enemies"], ["lifetime", "Lifetime"], ["xp", "XP"], ["data", "Data"], ["settings", "Settings"]];
        // Text size: every size in the panel is in em of the root, so one font-size scales it all. Saved per browser.
        const SCALE_KEY = PANEL_KEY + "-scale", BASE_PX = 14;
        let scale = 1;
        try { const v = Number(localStorage.getItem(SCALE_KEY)); if (v >= 0.7 && v <= 1.8) scale = v; } catch (_e) { /* fine */ }
        function applyScale() { if (!root) return; root.style.fontSize = `${Math.round(BASE_PX * scale * 10) / 10}px`; const el = root.querySelector("#mds-fs-val"); if (el) el.textContent = `${Math.round(scale * 100)}%`; }
        // Column switches, every table: a checkbox per column, grouped by tab in Settings. Keyed by the table (its
        // tbody id) and the column's original index; everything on by default except the Runs table's Seen-by.
        const COLS_KEY = PANEL_KEY + "-cols2";
        const TABLE_TITLES = { partycons: "Party consumables", restock: "Restock", wavetimes: "Time by wave", changes: "Changes", runs: "Runs", sessions: "Sessions in the game's Loot & XP Log", keys: "Keys", mats: "Materials", loot: "Loot to sell", tokens: "Dungeon tokens", supplies: "Supplies kept for future runs", missing: "Loot no longer held", chests: "Openings", "life-dungeons": "Dungeons", "life-keys": "Key crafts", "xp-skills": "Skills", "xp-days": "Days", "xp-abilities": "Abilities", "life-skills": "Combat skills", "dmg-sessions": "Damage sessions", review: "Review", tbody: "Capture log", plan: "Key crafting", enemies: "Enemies" };
        const DEFAULT_OFF = { runs: ["Seen by"] };
        let colVis = {};
        try { colVis = JSON.parse(localStorage.getItem(COLS_KEY) || "{}") || {}; } catch (_e) { colVis = {}; }
        const colVisible = (key, oi, label) => { const v = colVis[key] && colVis[key][oi]; if (typeof v === "boolean") return v; return !((DEFAULT_OFF[key] || []).includes(label)); };
        function applyCols() {
            if (!root) return;
            const rules = [];
            for (const t of root.querySelectorAll("table[data-key]")) { const key = t.dataset.key; const head = t.tHead && t.tHead.rows[0]; if (!head) continue; for (const th of head.children) { const oi = Number(th.dataset.oi); if (!colVisible(key, oi, th.textContent.trim())) rules.push(`#mds-root table[data-key="${key}"] th[data-oi="${oi}"],#mds-root table[data-key="${key}"] td[data-oi="${oi}"]{display:none}`); } }
            root.querySelector("#mds-cols-style").textContent = rules.join("");
            for (const inp of root.querySelectorAll("#mds-settings-tables input[data-key]")) { const th = root.querySelector(`table[data-key="${inp.dataset.key}"] th[data-oi="${inp.dataset.oi}"]`); inp.checked = colVisible(inp.dataset.key, Number(inp.dataset.oi), th ? th.textContent.trim() : ""); }
        }
        function setColVis(key, oi, v) { (colVis[key] = colVis[key] || {})[oi] = !!v; try { localStorage.setItem(COLS_KEY, JSON.stringify(colVis)); } catch (_e) { /* fine */ } applyCols(); if (tab === "runs") renderRuns(true); }
        // Settings: one section per tab, one block per table, built from the headers themselves.
        function buildColumnSettings() {
            const host = root.querySelector("#mds-settings-tables"); const groups = [];
            for (const [paneKey, paneLabel] of TABS) {
                const pane = root.querySelector(`.mds-pane[data-pane="${paneKey}"]`); if (!pane) continue;
                const tables = [...pane.querySelectorAll("table[data-key]")]; if (!tables.length) continue;
                groups.push(`<h4>${esc(paneLabel)} tab</h4>` + tables.map(t => { const key = t.dataset.key; const ths = [...t.tHead.rows[0].children]; return `<div class="mds-set"><span class="mds-set-title">${esc(TABLE_TITLES[key] || key)}</span><div class="mds-bar">${ths.map(th => `<label><input type="checkbox" data-key="${esc(key)}" data-oi="${th.dataset.oi}"> ${esc(th.textContent.trim() || "(blank)")}</label>`).join("")}</div></div>`; }).join(""));
            }
            host.innerHTML = groups.join("");
            host.addEventListener("change", e => { const inp = e.target.closest("input[data-key]"); if (inp) setColVis(inp.dataset.key, Number(inp.dataset.oi), inp.checked); });
        }
        // Column order, every table: drag a header onto another to move it. Each table (keyed by its tbody id) keeps its
        // own order per browser. Cells carry their original index (data-oi) so an order and the Runs column switches
        // survive re-renders and reorders alike.
        const ORDER_KEY = PANEL_KEY + "-order";
        let orders = {};
        try { orders = JSON.parse(localStorage.getItem(ORDER_KEY) || "{}") || {}; } catch (_e) { orders = {}; }
        const tableKey = t => (t.tBodies[0] && t.tBodies[0].id ? t.tBodies[0].id.replace(/^mds-/, "") : null);
        const tagCells = tr => { let i = 0; for (const c of tr.children) { if (!c.dataset.oi) c.dataset.oi = String(i); i++; } };
        function fullOrder(key, n) { const o = (orders[key] || []).filter(i => Number.isInteger(i) && i >= 0 && i < n); return [...o, ...[...Array(n).keys()].filter(i => !o.includes(i))]; }
        function applyOrder(table) {
            const key = tableKey(table); const head = table.tHead && table.tHead.rows[0]; if (!key || !head) return;
            tagCells(head); const n = head.children.length; const full = fullOrder(key, n);
            const place = tr => {
                tagCells(tr); if (tr.children.length !== n) return;
                const cur = [...tr.children].map(c => Number(c.dataset.oi)); if (cur.every((v, i) => v === full[i])) return;
                const by = {}; for (const c of tr.children) by[c.dataset.oi] = c; for (const i of full) tr.appendChild(by[i]);
            };
            place(head); for (const tb of table.tBodies) for (const tr of tb.rows) place(tr);
        }
        function applyAllOrders() { for (const t of root.querySelectorAll("table")) { applyOrder(t); applySort(t); } }
        // Sorting, every table with a key (operator, 2026-11-23): click a header to sort by that column, again to
        // reverse, a third time for the table's own order. A column is sorted by value when most of its cells are
        // numbers (amounts like 13.30b, percentages, times, dates), else alphabetically; empty cells go last either
        // way. Rows are re-made in their own order on every refresh, so the sort is applied to the DOM after each
        // one (the same observer that keeps the column order), and only moves rows when the order is not already it.
        const SORT_KEY = PANEL_KEY + "-sort";
        let sorts = {};
        try { sorts = JSON.parse(localStorage.getItem(SORT_KEY) || "{}") || {}; } catch (_e) { sorts = {}; }
        const SORT_MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
        // What a cell sorts by: its own text without sub-lines, buttons and icons, as a number when it reads as one.
        function sortValue(td) {
            if (!td) return { n: null, s: "" };
            let text = "";
            for (const nd of td.childNodes) { if (nd.nodeType === 3) text += nd.data; else if (nd.nodeType === 1 && !/^(small|button|svg)$/i.test(nd.tagName)) text += nd.textContent; }
            text = text.replace(/\s+/g, " ").trim();
            if (!text || text === "–" || text === "?" || text === "-") return { n: null, s: "" };
            let m = /^(\d{1,2})([A-Z][a-z]{2})(\d{2})(?: (\d\d):(\d\d)(?::(\d\d))?)?/.exec(text);
            if (m && SORT_MONTHS[m[2]] != null) return { n: new Date(2000 + Number(m[3]), SORT_MONTHS[m[2]], Number(m[1]), Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0)).getTime(), s: text };
            m = /^(\d+):(\d\d)(?::(\d\d))?(?!\d)/.exec(text);
            if (m) return { n: m[3] != null ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : Number(m[1]) * 60 + Number(m[2]), s: text };
            m = /^(\d+)h (\d+)m/.exec(text); if (m) return { n: Number(m[1]) * 3600 + Number(m[2]) * 60, s: text };
            m = /^(\d+)m (\d+)s/.exec(text); if (m) return { n: Number(m[1]) * 60 + Number(m[2]), s: text };
            m = /^([+\-−]?)\s*(\d[\d.,\s\u00a0\u202f']*\d|\d)\s*([kmb%])?(?![a-z])/i.exec(text.replace(/^[≈~]\s*/, ""));
            if (m) {
                let num = m[2].replace(/[\s\u00a0\u202f']/g, "");
                // Thousands groups (2,262,502 or 2.262.502) are separators; a single , or . before 1-2 digits is a decimal point.
                if (/^\d{1,3}([.,]\d{3})+$/.test(num)) num = num.replace(/[.,]/g, "");
                else num = num.replace(/,(?=\d{3}(\D|$))/g, "").replace(",", ".");
                const v = Number(num) * ({ k: 1e3, m: 1e6, b: 1e9 }[(m[3] || "").toLowerCase()] || 1);
                if (Number.isFinite(v)) return { n: m[1] === "-" || m[1] === "−" ? -v : v, s: text };
            }
            return { n: null, s: text.toLowerCase() };
        }
        function applySort(table) {
            const key = tableKey(table), head = table.tHead && table.tHead.rows[0], tb = table.tBodies[0]; if (!key || !head || !tb) return;
            const st = sorts[key] || null;
            for (const th of head.children) { const on = st && Number(th.dataset.oi) === st.oi; th.classList.toggle("mds-sort-asc", !!(on && st.dir === "asc")); th.classList.toggle("mds-sort-desc", !!(on && st.dir === "desc")); }
            const rows = [...tb.rows].filter(r => !(r.cells.length === 1 && r.cells[0].colSpan > 1)); if (rows.length < 2) return;
            if (rows.some(r => r.dataset.ord == null)) rows.forEach((r, i) => { r.dataset.ord = String(i); }); // fresh rows: this is the table's own order
            const ord = r => Number(r.dataset.ord);
            let want;
            if (!st) want = rows.slice().sort((a, b) => ord(a) - ord(b));
            else {
                const val = new Map(rows.map(r => [r, sortValue([...r.cells].find(c => Number(c.dataset.oi) === st.oi))]));
                const filled = [...val.values()].filter(v => v.n != null || v.s), numeric = filled.filter(v => v.n != null).length * 2 >= filled.length;
                const dir = st.dir === "asc" ? 1 : -1;
                want = rows.slice().sort((a, b) => {
                    const x = val.get(a), y = val.get(b);
                    const xe = numeric ? x.n == null : !x.s, ye = numeric ? y.n == null : !y.s;
                    if (xe !== ye) return xe ? 1 : -1; // empty cells last, whichever way
                    const c = xe ? 0 : numeric ? x.n - y.n : x.s.localeCompare(y.s, undefined, { numeric: true });
                    return c ? c * dir : ord(a) - ord(b);
                });
                st.numeric = numeric;
            }
            if (want.some((r, i) => rows[i] !== r)) for (const r of want) tb.appendChild(r);
        }
        function cycleSort(table, th) {
            const key = tableKey(table); if (!key) return;
            const oi = Number(th.dataset.oi), cur = sorts[key];
            if (!cur || cur.oi !== oi) {
                // First click: numbers highest first, text A to Z.
                const tb = table.tBodies[0]; const vals = tb ? [...tb.rows].map(r => sortValue([...r.cells].find(c => Number(c.dataset.oi) === oi))).filter(v => v.n != null || v.s) : [];
                const numeric = vals.filter(v => v.n != null).length * 2 >= vals.length && vals.length > 0;
                sorts[key] = { oi, dir: numeric ? "desc" : "asc", first: numeric ? "desc" : "asc" };
            } else if (cur.dir === cur.first || cur.first == null && cur.dir === "desc") sorts[key] = { ...cur, first: cur.first || "desc", dir: cur.dir === "asc" ? "desc" : "asc" };
            else delete sorts[key];
            try { localStorage.setItem(SORT_KEY, JSON.stringify(sorts)); } catch (_e) { /* fine */ }
            applySort(table);
        }
        function setOrder(key, order) { orders[key] = order; try { localStorage.setItem(ORDER_KEY, JSON.stringify(orders)); } catch (_e) { /* fine */ } applyAllOrders(); }
        let drag = null;
        function wireColumnDrag() {
            // The tabs can be dragged into any order (operator, 2026-11-23); kept per browser. A tab added by a later
            // version goes where the default order has it relative to the end.
            {
                const bar = root.querySelector(".mds-tabs"), TAB_ORDER_KEY = PANEL_KEY + "-taborder";
                try { const saved = JSON.parse(localStorage.getItem(TAB_ORDER_KEY) || "null"); if (Array.isArray(saved)) for (const k of saved) { const b = bar.querySelector(`button[data-tab="${String(k).replace(/[^a-z-]/g, "")}"]`); if (b) bar.appendChild(b); } for (const b of [...bar.children]) if (Array.isArray(saved) && !saved.includes(b.dataset.tab)) bar.appendChild(b); } catch (_e) { /* default order */ }
                let dragTab = null;
                bar.addEventListener("dragstart", e => { const b = e.target.closest("button[data-tab]"); if (!b) return; dragTab = b; e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", b.dataset.tab); } catch (_e) { /* fine */ } });
                bar.addEventListener("dragover", e => { if (!dragTab) return; const b = e.target.closest("button[data-tab]"); if (!b || b === dragTab) return; e.preventDefault(); for (const x of bar.querySelectorAll(".mds-drop")) x.classList.remove("mds-drop"); b.classList.add("mds-drop"); });
                bar.addEventListener("drop", e => { if (!dragTab) return; const b = e.target.closest("button[data-tab]"); if (!b || b === dragTab) return; e.preventDefault(); const r = b.getBoundingClientRect(); if (e.clientX > r.left + r.width / 2) b.after(dragTab); else b.before(dragTab); try { localStorage.setItem(TAB_ORDER_KEY, JSON.stringify([...bar.children].map(x => x.dataset.tab))); } catch (_e) { /* fine */ } });
                bar.addEventListener("dragend", () => { dragTab = null; for (const x of bar.querySelectorAll(".mds-drop")) x.classList.remove("mds-drop"); });
            }
            root.addEventListener("click", e => { if (e.ctrlKey || e.metaKey) return; const th = e.target.closest("thead th"); const table = th && th.closest("table"); if (th && table && tableKey(table)) cycleSort(table, th); });
            root.addEventListener("dragstart", e => { const th = e.target.closest("th"); const table = th && th.closest("table"); if (!th || !table || !tableKey(table)) return; drag = { key: tableKey(table), oi: Number(th.dataset.oi) }; th.classList.add("mds-dragging"); try { e.dataTransfer.setData("text/plain", th.textContent); e.dataTransfer.effectAllowed = "move"; } catch (_e) { /* fine */ } });
            root.addEventListener("dragend", e => { const th = e.target.closest("th"); if (th) th.classList.remove("mds-dragging"); for (const x of root.querySelectorAll("th.mds-drop")) x.classList.remove("mds-drop"); drag = null; });
            root.addEventListener("dragover", e => { const th = e.target.closest("th"); const table = th && th.closest("table"); if (!drag || !th || !table || tableKey(table) !== drag.key) return; e.preventDefault(); for (const x of table.querySelectorAll("th.mds-drop")) x.classList.remove("mds-drop"); if (Number(th.dataset.oi) !== drag.oi) th.classList.add("mds-drop"); });
            root.addEventListener("drop", e => {
                const th = e.target.closest("th"); const table = th && th.closest("table"); if (!drag || !th || !table || tableKey(table) !== drag.key) return;
                e.preventDefault();
                const n = table.tHead.rows[0].children.length; const full = fullOrder(drag.key, n).filter(i => i !== drag.oi);
                const at = full.indexOf(Number(th.dataset.oi)); const rect = th.getBoundingClientRect(); const after = e.clientX > rect.left + rect.width / 2;
                full.splice(at < 0 ? full.length : at + (after ? 1 : 0), 0, drag.oi);
                setOrder(drag.key, full);
            });
            for (const th of root.querySelectorAll("th")) th.draggable = true;
            // Re-rendered rows come back in original order; put them back in the chosen order. Idempotent, so the
            // observer's own mutations settle after one pass.
            new MutationObserver(muts => { const tables = new Set(); for (const m of muts) { const t = m.target && m.target.closest ? m.target.closest("table") : null; if (t) tables.add(t); } for (const t of tables) { applyOrder(t); applySort(t); } }).observe(root, { childList: true, subtree: true });
            applyAllOrders();
        }
        // Folds: every section header becomes a details/summary in the site's convention (chevron, no native marker, a
        // muted count at the right). Open by default; each fold's state is saved per browser.
        const FOLDS_KEY = PANEL_KEY + "-folds";
        let folds = {};
        try { folds = JSON.parse(localStorage.getItem(FOLDS_KEY) || "{}") || {}; } catch (_e) { folds = {}; }
        // Settings opens with only General unfolded (operator, 2026-11-23). Every fold used to save itself as open the
        // moment it was built, so the saved Settings states are dropped once for the new default to show.
        const foldDefault = key => !key.startsWith("settings:") || key === "settings:general";
        try { if (localStorage.getItem(FOLDS_KEY + "-settings2") !== "1") { for (const k of Object.keys(folds)) if (k.startsWith("settings:")) delete folds[k]; localStorage.setItem(FOLDS_KEY, JSON.stringify(folds)); localStorage.setItem(FOLDS_KEY + "-settings2", "1"); } } catch (_e) { /* fine */ }
        function foldify(scope) {
            for (const h of [...scope.querySelectorAll("h4")]) {
                if (h.closest("details.mds-fold")) continue;
                const parent = h.parentElement; const pane = h.closest(".mds-pane"); const key = `${pane ? pane.dataset.pane : "x"}:${cardKey(h.textContent)}`;
                const d = document.createElement("details"); d.className = "mds-fold"; d.dataset.fold = key; if (h.dataset.noun) d.dataset.noun = h.dataset.noun; d.open = folds[key] != null ? folds[key] !== false : foldDefault(key);
                const sum = document.createElement("summary"); sum.innerHTML = `<span class="mds-fold-title">${h.innerHTML}</span><span class="mds-fold-sum"></span>`;
                const body = document.createElement("div"); body.className = "mds-fold-body";
                d.append(sum, body); parent.insertBefore(d, h); h.remove();
                // The section runs to the next header, or to a container that holds sections of its own.
                let n = d.nextSibling; while (n && !(n.nodeType === 1 && (n.tagName === "H4" || n.hasAttribute("data-sections")))) { const next = n.nextSibling; body.appendChild(n); n = next; }
                d.addEventListener("toggle", () => { folds[key] = d.open; try { localStorage.setItem(FOLDS_KEY, JSON.stringify(folds)); } catch (_e) { /* fine */ } });
            }
        }
        // The count in each fold's header: real table rows, or cards, or tiles.
        // A table rewritten only when its markup changed (2026-11-28: the Loot tab rebuilt every table on each redraw,
        // about 23,000 page changes in one sell-and-close loop).
        function put(el, html) { if (!el || el.__mdsHtml === html) return; el.innerHTML = html; el.__mdsHtml = html; }
        function foldSummaries() {
            for (const d of root.querySelectorAll("details.mds-fold")) {
                const el = d.querySelector(".mds-fold-sum"); if (!el) continue;
                const body = d.querySelector(".mds-fold-body"); let n = null;
                const tb = body.querySelector("tbody"); if (tb) n = [...tb.rows].filter(r => !(r.cells.length === 1 && r.cells[0].colSpan > 1)).length;
                else if (body.querySelector(".mds-card")) n = body.querySelectorAll(".mds-card").length;
                else if (body.querySelector(".mds-tile")) n = body.querySelectorAll(".mds-tile").length;
                const txt = n != null && d.dataset.noun ? `${n.toLocaleString()} ${n === 1 ? d.dataset.noun.replace(/ies$/, "y").replace(/s$/, "") : d.dataset.noun}` : "";
                if (el.__mdsTxt !== txt) { el.textContent = txt; el.__mdsTxt = txt; }
            }
        }
        function setScale(v) { scale = Math.max(0.7, Math.min(1.8, Math.round(v * 20) / 20)); try { localStorage.setItem(SCALE_KEY, String(scale)); } catch (_e) { /* fine */ } applyScale(); }
        let money = null, moneyAt = 0, moneyRev = -1, moneyPrices = 0;
        const isToken = h => /_token$/.test(h);
        // The game's count over the record (logTotals), re-read when the log or the record changes.
        let gameT = null, gameKey = "";
        function gameTotals() {
            const d = getDerived(), key = `${state.lootLogRev}|${state.timelineRev}|${d.summary.windowEnd}`;
            if (!gameT || gameKey !== key) {
                gameT = logTotals([...state.lootLog.values()], d, { isDungeon: a => !!ref.dungeons[a], isKeyCraft: a => !!ref.keyActions[a],
                    isChest: h => !!(ref.chestItems[h] && ref.chestItems[h].zone), isKey: h => ref.keyItems.has(h), crafts: state.timeline.filter(e => e.kind === "craft") });
                gameKey = key;
            }
            return gameT;
        }
        // Entry keys the game charged, by key item: one for every chest a clear awards. A dungeon's reward chests come
        // together (a chest and, on the tiers that have one, a refinement chest), so the most numerous of them is the
        // number of awards.
        function logEntryKeys() {
            const T = gameTotals(); if (!T.read) return null;
            const out = {};
            for (const dgn of Object.values(ref.dungeons)) { if (!dgn.keyItem) continue; const q = Math.max(0, ...dgn.chests.map(c => T.total.chests[c] || 0)); if (q > 0) out[dgn.keyItem] = (out[dgn.keyItem] || 0) + q; }
            return out;
        }
        const moneyCtx = () => ({
            logKeys: logEntryKeys, logCrafted: () => { const T = gameTotals(); return T.read ? T.total.crafted : null; },
            recordStart: state.meta.recordStart || 0, reviewPct: 0.5,
            isCounted, isKey: h => ref.keyItems.has(h), isChest: h => !!ref.chestItems[h], isDungeonChest: h => !!(ref.chestItems[h] && ref.chestItems[h].zone), isDungeonLoot: h => ref.dungeonLoot.has(h), isConsumable, isToken, tokenShop: h => ref.tokenShop[h] || [], isEntryKey: h => Object.values(ref.dungeons).some(d => d.keyItem === h),
            isOpenable: h => !!(ref.items[h] && ref.items[h].openable), isTradable: h => !(ref.items[h] && ref.items[h].tradable === false),
            held: h => held(h, 0), listed: h => listedQty(h, 0), bidOf, askOf, avgOf: ledgerAvg, keyAvg: keyAverage,
            keyOf: z => (ref.dungeons[z] && ref.dungeons[z].keyItem) || null, keyRecipes: ref.keyActions, artisanOf, consumeTotals: state.consumeTotals,
            isRealKey: h => ref.realKeys.has(h),
            heldKeys: () => [...state.inventory.values()].filter(r => r.itemLocationHrid === INV && ref.realKeys.has(r.itemHrid)).map(r => r.itemHrid),
        });
        function getMoney() {
            if (!money || moneyRev !== state.timelineRev || moneyPrices !== priceRev() || Date.now() - moneyAt > 5000) { money = perfTime("money (deriveMoney)", () => deriveMoney(state.timeline, moneyCtx())); moneyAt = Date.now(); moneyRev = state.timelineRev; moneyPrices = priceRev(); }
            return money;
        }
        const deriveCfg = () => ({ selfName: state.characterName, recordStart: state.meta.recordStart || 0, isChest: h => !!ref.chestItems[h], isKey: h => ref.keyItems.has(h), isCounted, keyOf: z => (ref.dungeons[z] && ref.dungeons[z].keyItem) || null, maxWavesOf: z => (ref.dungeons[z] && ref.dungeons[z].maxWaves) || null,
            logSessions: [...state.lootLog.values()], isDungeon: a => !!ref.dungeons[a], isKeyCraft: a => !!ref.keyActions[a], isCombatSkill: k => !ref.skills[k] || ref.skills[k].combat });
        function getDerived() {
            if (!derived || derivedRev !== `${state.timelineRev}|${state.lootLogRev}` || Date.now() - derivedAt > 30000) { derived = perfTime("run summary (derive)", () => derive(state.timeline, serverNow(), deriveCfg())); derivedAt = Date.now(); derivedRev = `${state.timelineRev}|${state.lootLogRev}`; }
            return derived;
        }
        // The Overview follows one dungeon (operator, 2026-12-26: "lifetime for the in progress dungeon"; the Lifetime tab
        // has every dungeon already): the dungeon in the action queue, else the last one run. Every tier of it counts
        // together since 0.2.71 (operator, 2026-12-26: "Let's make it irrespective of tiers. So Any D5 (T0-T2)
        // adds/averages together"): the money cards cannot be split by tier, and one tier's runs beside every tier's
        // money did not read as one record. The tier in progress comes along for the two cards that are about speed
        // (operator, 2026-12-26: "can we make average run follow the tier in progress? And XP/hr"); null when the last
        // run's tier is not known.
        function overviewScope() {
            const a = currentDungeonAction(); if (a) return { zone: a.actionHrid, tier: num(a.difficultyTier) };
            const runs = getDerived().runs;
            for (let i = runs.length - 1; i >= 0; i--) { const r = runs[i]; if (!ref.dungeons[r.zone]) continue; const tr = r.tier != null ? r.tier : sessionTier(r.startAt, r.zone); return { zone: r.zone, tier: tr != null ? num(tr) : null }; }
            return null;
        }
        // Two views are kept at once (the dungeon, and the dungeon at the tier in progress), one slot each.
        const derivedSc = {}, gameSc = {};
        function getDerivedFor(scope) {
            if (!scope) return getDerived();
            const slot = scope.tier == null ? "all" : "tier", key = `${scope.zone}|${scope.tier}|${state.timelineRev}|${state.lootLogRev}`, c = derivedSc[slot];
            if (c && c.key === key && Date.now() - c.at <= 30000) return c.d;
            const d = perfTime("run summary, one dungeon (derive)", () => derive(state.timeline, serverNow(), { ...deriveCfg(), scope, tierAt: sessionTier }));
            derivedSc[slot] = { key, at: Date.now(), d }; return d;
        }
        function gameTotalsFor(scope) {
            if (!scope) return gameTotals();
            const d = getDerivedFor(scope), slot = scope.tier == null ? "all" : "tier", key = `${scope.zone}|${scope.tier}|${state.lootLogRev}|${state.timelineRev}|${d.summary.windowEnd}`;
            if (!gameSc[slot] || gameSc[slot].key !== key) {
                const g = logTotals([...state.lootLog.values()], d, { isDungeon: a => !!ref.dungeons[a], isKeyCraft: () => false, isChest: h => !!(ref.chestItems[h] && ref.chestItems[h].zone === scope.zone), isKey: () => false, crafts: [], isCombatSkill: k => !ref.skills[k] || ref.skills[k].combat,
                    only: e => e.action === scope.zone && (scope.tier == null || (e.tier != null && num(e.tier) === scope.tier)) });
                gameSc[slot] = { key, g };
            }
            return gameSc[slot].g;
        }
        // Consumables used offline, by the dungeon whose runs were going over that block: the login summary gives the
        // items, the chat ledger the runs. A block with no run over it, or runs of two dungeons, is not split.
        function offlineSpendFor(zone, runs) {
            const ws = state.meta.recordStart || 0, now = serverNow(); let cost = 0, unsplit = 0;
            for (const o of state.timeline) {
                if (o.kind !== "offline" || o.at < ws) continue;
                let c = 0; for (const x of (o.items || [])) if (isConsumable(x.item) && num(x.delta) < 0) { const u = x.unitCost != null ? x.unitCost : ledgerAvg(x.item); if (u != null) c += u * -num(x.delta); }
                if (!c) continue;
                const zones = new Set(); for (const r of runs) if (ref.dungeons[r.zone] && r.startAt <= o.to && (r.endAt != null ? r.endAt : r.gapTo || now) >= o.from) zones.add(r.zone);
                if (zones.size === 1) { if (zones.has(zone)) cost += c; } else unsplit += c;
            }
            return { cost, unsplit };
        }
        function ensure() {
            if (root || !document.body) return;
            const style = document.createElement("style"); style.textContent = CSS; document.documentElement.appendChild(style);
            // Inter, as the simulator site uses it; the panel falls back to the system face if the font does not load.
            if (!document.querySelector("link[data-mds-font]")) { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "https://fonts.googleapis.com/css2?family=Inter:wght@400;500&display=swap"; l.dataset.mdsFont = "1"; (document.head || document.documentElement).appendChild(l); }
            toggle = document.createElement("button"); toggle.id = "mds-toggle"; toggle.textContent = "Dungeon Stats"; toggle.title = "Metz Dungeon Stats"; toggle.addEventListener("click", () => setOpen(!open));
            root = document.createElement("section"); root.id = "mds-root"; root.hidden = true;
            // Built once. Refreshes touch only text and table rows, so an open dropdown, the scroll position and an
            // expanded section are never torn down.
            root.innerHTML = `<div class="mds-head"><strong>Metz Dungeon Stats</strong><span class="mds-sub" title="build ${BUILD}">v${VERSION}</span><button class="mds-refresh-prices mds-head-btn" title="Fetch the marketplace prices again now">Refresh prices</button><span class="mds-sub mds-prices-note"></span><button class="mds-next-price mds-head-btn" hidden></button><button class="mds-x" title="Close">×</button></div>
<div class="mds-tabrow"><div class="mds-tabs">${TABS.map(([k, label]) => `<button role="tab" draggable="true" data-tab="${k}" aria-selected="${k === tab}">${label}</button>`).join("")}</div><div class="mds-bar mds-io"><span class="mds-io-l">Move the record between PCs</span><button id="mds-export" title="One file with this character's whole record: runs, loot, sales, market history and XP. Import it on your other PC">Export record (JSON)</button><button id="mds-record-file" title="Merge a file from your other PC: this character's exported record, or Toolasha's market history on its own (JSON or CSV). Nothing counts twice"${importing.text ? ` disabled style="background-size:${(importing.share * 100).toFixed(1)}% 100%"` : ""}>${importing.text || IMPORT_LABEL}</button><input type="file" id="mds-record-input" accept=".json,.csv,application/json,text/csv" hidden></div></div>
<div class="mds-body">
<p class="mds-status" id="mds-status"></p>
<div class="mds-banner" id="mds-update" hidden><span id="mds-update-text" translate="no"></span><a id="mds-update-go" target="_blank" rel="noopener">Update</a><button class="mds-x" title="Dismiss for this session">×</button></div>
<div class="mds-banner" id="mds-banner" hidden><span>Open the game's Loot &amp; XP Log once this session (Combat → Loot &amp; XP Log) so the record can check its clears and chests against the game's own count.</span><button class="mds-x" title="Dismiss for this session">×</button></div>
<div class="mds-pane" data-pane="overview">
 <h4>Summary<span class="mds-scope" id="mds-ovscope" translate="no"></span></h4>
 <div class="mds-cards" id="mds-cards"></div>
 <p class="mds-note" id="mds-ovnote"></p>
 <h4 data-noun="items">Consumables</h4>
 <div class="mds-tiles" id="mds-consumables"></div>
</div>
<div class="mds-pane" data-pane="runs" hidden>
 <h4 data-noun="runs">Runs</h4>
 <div class="mds-wrap mds-wrap-runs"><table><thead><tr><th>Start</th><th>Result</th><th>Dungeon</th><th>Run time</th><th>Waves</th><th>Chests</th><th>Keys</th><th>Deaths</th><th>XP</th><th>Seen by</th></tr></thead><tbody id="mds-runs"></tbody></table></div>
 <p class="mds-note" id="mds-runsnote"></p>
 <h4 data-noun="waves">Time by wave</h4>
 <div class="mds-wrap"><table data-key="wavetimes"><thead><tr><th>Wave</th><th>Monsters</th><th>Average</th><th title="From the wave's start to its last kill">Fighting</th><th title="From the last kill to the next wave's start">Between waves</th><th>Share</th><th>Fastest</th><th>Slowest</th><th>Runs</th></tr></thead><tbody id="mds-wavetimes"></tbody></table></div>
 <p class="mds-note" id="mds-wavenote"></p>
 <h4 data-noun="changes">Changes</h4>
 <div class="mds-wrap"><table data-key="changes"><thead><tr><th>When</th><th>Player</th><th>Change</th><th title="Runs of that dungeon and tier between the change before it and this one, then between this one and the next">Runs</th><th>Run time</th><th title="This player's damage per second in those runs">Player DPS</th><th>Party DPS</th></tr></thead><tbody id="mds-changes"></tbody></table></div>
 <p class="mds-note">Recorded at the start of each battle, where the game shows what every player carries: abilities, food and drinks for everyone, and your own equipment and triggers. Another player's equipment is not sent, so for them a changed gear stat is listed instead. Each row compares the runs before the change with the runs after it, up to the changes on either side; a difference is coloured only with three runs or more on both sides.</p>
 <h4 data-noun="sessions">Sessions in the game's Loot &amp; XP Log</h4>
 <div class="mds-wrap"><table><thead><tr><th>Start</th><th>End</th><th>Action</th><th>Game: count</th><th>Game: drops</th><th>Game: XP</th><th>This record</th><th>Seen by</th></tr></thead><tbody id="mds-sessions"></tbody></table></div>
 <p class="mds-note" id="mds-sessionsnote"></p>
</div>
<div class="mds-pane" data-pane="party" hidden>
 <h4>Party consumables</h4>
 <table data-key="partycons"><thead><tr><th>Player</th><th>Entry keys <input type="checkbox" id="mds-keycost" title="Count entry keys in Cost / day" style="vertical-align:middle;margin:0 0 0 4px"></th><th>Food 1</th><th>Food 2</th><th>Food 3</th><th>Drink 1</th><th>Drink 2</th><th>Drink 3</th><th title="The row at the marketplace ask">Cost / day</th></tr></thead><tbody id="mds-partycons"></tbody></table>
 <p class="mds-note">Counts as of the last wave, for everyone in the battle. Under each count: how long it lasts at the rate that player has used it since this page opened (– until 10 minutes and one use), then how many that is a day and what a day of it costs at the marketplace ask. Entry keys are from the game's party message at each run start, at the dungeon's average run time. Cost / day adds up the food and drinks, and the entry keys (at what crafting them costs with artisan tea) when the box beside Entry keys is ticked; a + marks an item with no ask left out.</p>
 <h4 data-noun="players">Restock</h4>
 <div class="mds-bar"><label>Days to cover <input type="number" id="mds-restock-days" min="1" max="365" step="1" style="width:5em;background:#1c2a35;color:#e6eff3;border:1px solid rgba(230,239,243,.16);border-radius:6px;padding:2px 6px"></label><button id="mds-restock-copy" title="One line a player, for the party chat">Copy restock list</button></div>
 <table data-key="restock"><thead><tr><th>Player</th><th>Entry keys <input type="checkbox" id="mds-restock-keys" title="Count entry keys in Cost" style="vertical-align:middle;margin:0 0 0 4px"></th><th>Food 1</th><th>Food 2</th><th>Food 3</th><th>Drink 1</th><th>Drink 2</th><th>Drink 3</th><th title="What is missing, at the marketplace ask">Cost</th></tr></thead><tbody id="mds-restock"></tbody></table>
 <p class="mds-note">What each player is short of to cover that many days at the rate above, and what buying it costs at the marketplace ask, entry keys at what crafting them costs with artisan tea (– while the rate is not known yet, 0 when they hold enough). Entry keys count in the cost when the box beside Entry keys in this table is ticked.</p>
</div>
<div class="mds-pane" data-pane="damage" hidden>
 <h4>Damage meter</h4>
 <div class="mds-bar"><label>Session <select id="mds-dmg-pick"></select></label><button id="mds-dmg-export" title="Save the session picked here with every detail the meter keeps, as a JSON file">Export session (JSON)</button><button id="mds-dmg-timing" title="Save every action of the session picked here (when, which wave, who, what, the game's interval) as a JSON file, for timing comparisons with a simulator. Kept for sessions recorded with 0.2.31 or later">Export timing (JSON)</button><button id="mds-dmg-reset" class="danger" title="Delete every saved damage session and total; the rest of the record stays">Reset damage data</button></div>
 <p class="mds-dmg-head" id="mds-dmg-head"></p>
 <div id="mds-dmg-meter"></div>
 <h4 data-noun="sessions">Sessions</h4>
 <div class="mds-wrap"><table><thead><tr><th>End</th><th>Where</th><th>Result</th><th>Combat time</th><th>Waves</th><th>Party damage</th><th>Party DPS</th><th>Your damage</th><th>Your share</th><th title="Finished waves in which every monster was seen going to 0 HP and every point was credited to a player">Checked</th></tr></thead><tbody id="mds-dmg-sessions"></tbody></table></div>
 <p class="mds-note">Click a player for their abilities: damage, uses, hits, misses and healing, then where their damage taken came from and what healed them. Damage is the HP the monsters lost, read from the game's battle messages: overkill is not counted. DPS runs over time in combat: from the first wave's start to the last hit, without a break between waves. A dungeon run is listed here only when the script saw it from wave 1 to its end (a reload in the middle of a wave is stitched back in; installing an update reloads the page, so that run is cut). On a planet a session runs until the battle changes, across reloads. Runs seen only in part still count: pick that dungeon's totals in the Session list. Parry and thorns are counter-attacks; damage over time is put on the ability that applied it. Healing done counts heal abilities, Life Drain and Bloom; everything else a player regained (regeneration, food, passives) shows under Healed. Click a session below to show it.</p>
</div>
<div class="mds-pane" data-pane="keys" hidden>
 <h4>Key crafting</h4>
 <div class="mds-set">
  <div class="mds-bar"><label>Key <select id="mds-plan-key"></select></label><label>Keys wanted <input id="mds-plan-qty" type="number" min="1" max="100000" step="1" placeholder="as many as the budget buys" class="mds-num"></label><label>Budget <input id="mds-plan-budget" type="number" min="0" step="1" class="mds-num mds-num-wide" title="Coins to spend on materials and the recipe's coins; follows your bag until you type a figure"></label><button id="mds-plan-wallet" title="Follow the coins in the bag again">Use bag coins</button><label><input type="checkbox" id="mds-plan-owned" checked> Count owned materials</label></div>
  <div class="mds-bar"><button id="mds-plan-craft" title="Uses the game's own navigation">Open crafting page</button><button id="mds-plan-copy">Copy shopping list</button><button id="mds-plan-prices">Refresh prices</button></div>
  <div class="mds-wrap"><table><thead><tr><th>Material</th><th>Per key</th><th>Need</th><th>Owned</th><th>Buy</th><th>Ask</th><th>Cost</th><th></th></tr></thead><tbody id="mds-plan"></tbody></table></div>
  <p class="mds-note" id="mds-plan-sum"></p>
 </div>
 <h4 data-noun="keys">Keys in the record</h4>
 <div class="mds-wrap"><table><thead><tr><th>Key</th><th>Held</th><th>Crafted</th><th>Bought</th><th>Dropped</th><th>Used</th><th>Cost per key</th><th>Used at cost</th><th>At start</th><th>Crafted all time</th></tr></thead><tbody id="mds-keys"></tbody></table></div>
 <h4 data-noun="materials">Materials</h4>
 <div class="mds-wrap"><table><thead><tr><th>Material</th><th>Recipe</th><th>Bought</th><th>Avg price</th><th>Bought total</th><th>Used by crafts</th><th>Held</th><th>At start</th></tr></thead><tbody id="mds-mats"></tbody></table></div>
 <p class="mds-note" id="mds-keysnote"></p>
</div>
<div class="mds-pane" data-pane="loot" hidden>
 <h4 data-noun="items">Loot to sell</h4>
 <div class="mds-wrap"><table><thead><tr><th>Item</th><th>Gained</th><th>Sold</th><th>Sold net</th><th>Held</th><th title="In the bag before the record began; sellable from here, but not counted in held loot or net">Holdover</th><th>Listed</th><th>Kept</th><th>Held at bid</th><th></th></tr></thead><tbody id="mds-loot"></tbody></table></div>
 <h4 data-noun="tokens">Dungeon tokens</h4>
 <div class="mds-wrap"><table><thead><tr><th>Token</th><th>Gained</th><th>Redeemed</th><th>Received</th><th>Held</th><th title="In the bag before the record began">Holdover</th><th title="The best coins per token any shop item costing only this token sells for at bid, net of tax (the site's rule)">Per token</th><th title="Held × per token; the holdover's worth beneath it, not counted">Held value</th><th></th></tr></thead><tbody id="mds-tokens"></tbody></table></div>
 <h4 data-noun="items">Supplies kept for future runs</h4>
 <div class="mds-wrap"><table><thead><tr><th>Item</th><th>Kind</th><th>Held</th><th>Ledger cost</th><th>Held at cost</th><th>Used in the record</th></tr></thead><tbody id="mds-supplies"></tbody></table></div>
 <h4 data-noun="items">Loot no longer held</h4>
 <div class="mds-wrap"><table><thead><tr><th>Item</th><th>Missing</th><th>Bid at open</th><th>Bid now</th><th>Value (net of tax)</th><th>Status</th><th></th></tr></thead><tbody id="mds-missing"></tbody></table></div>
 <p class="mds-note" id="mds-lootnote"></p>
</div>
<div class="mds-pane" data-pane="chests" hidden>
 <h4>Chests</h4>
 <div class="mds-cards" id="mds-chestcards"></div>
 <h4 data-noun="openings">Openings</h4>
 <div class="mds-wrap mds-wrap-chests"><table><thead><tr><th>Time</th><th>Chest</th><th>#</th><th>Contents</th><th>Value at bid</th><th>Coins</th><th>Key cost</th></tr></thead><tbody id="mds-chests"></tbody></table></div>
 <p class="mds-note" id="mds-chestsnote"></p>
</div>
<div class="mds-pane" data-pane="enemies" hidden>
 <h4 data-noun="waves">Enemies</h4>
 <div class="mds-bar"><label>Dungeon <select id="mds-enemy-pick"></select></label></div>
 <div class="mds-wrap"><table data-key="enemies"><thead><tr><th>Wave</th><th title="Runs in which this wave was seen">Times seen</th><th>Monsters</th><th title="Times this wave held a monster that is not in its own spawn table, only in the table of an earlier stretch of waves">From an earlier table</th></tr></thead><tbody id="mds-enemies"></tbody></table></div>
 <p class="mds-note" id="mds-enemynote"></p>
</div>
<div class="mds-pane" data-pane="lifetime" hidden>
 <h4 data-noun="dungeons">Dungeons, from the game's Loot &amp; XP Log</h4>
 <div class="mds-wrap"><table><thead><tr><th>Dungeon</th><th>Sessions</th><th>Clears</th><th>Chests</th><th>Time in sessions</th><th>Per clear</th><th>XP</th><th>XP / h</th><th>From</th><th>To</th></tr></thead><tbody id="mds-life-dungeons"></tbody></table></div>
 <h4 data-noun="keys">Key crafts, from the game's Loot &amp; XP Log</h4>
 <div class="mds-wrap"><table><thead><tr><th>Key</th><th>Sessions</th><th>Crafted</th><th>Essence</th><th>First</th><th>Last</th><th>Materials bought on this PC</th><th>Cost per key</th></tr></thead><tbody id="mds-life-keys"></tbody></table></div>
 <h4 data-noun="skills">Combat skills, from the game's Loot &amp; XP Log</h4>
 <div class="mds-wrap"><table><thead><tr><th title="Each session counts for the combat skill it trained: the one with the most XP in it">Skill</th><th>Sessions</th><th>Time in sessions</th><th>XP</th><th>XP / h</th><th title="The dungeon and tier where this skill's rate was highest, over at least an hour of sessions training it">Best rate</th><th>From</th><th>To</th></tr></thead><tbody id="mds-life-skills"></tbody></table></div>
 <p class="mds-note" id="mds-lifenote"></p>
</div>
<div class="mds-pane" data-pane="xp" hidden>
 <h4>Since the record began</h4>
 <div class="mds-cards" id="mds-xpcards"></div>
 <h4 data-noun="skills">Skills</h4>
 <div class="mds-wrap"><table><thead><tr><th>Skill</th><th>Since record</th><th>Today</th><th>XP / h</th><th>Share</th></tr></thead><tbody id="mds-xp-skills"></tbody></table></div>
 <h4 data-noun="days">Days</h4>
 <div class="mds-wrap"><table><thead><tr><th>Day</th><th>XP</th><th>Active time</th><th>XP / h</th><th>Skills</th></tr></thead><tbody id="mds-xp-days"></tbody></table></div>
 <h4 data-noun="abilities">Abilities</h4>
 <div class="mds-wrap"><table><thead><tr><th>Ability</th><th>Level</th><th>Since record</th><th>XP / h</th><th>Share</th><th title="Books the next level takes, at the game's XP per book">Books to next</th><th title="Those books at the marketplace ask">Price to next</th></tr></thead><tbody id="mds-xp-abilities"></tbody></table></div>
 <p class="mds-note">XP since the record began is the game's lifetime total now less the total when the record started, so it is exact whether or not the script was running, offline play included. XP per hour runs over active time: the time between XP messages when the gap is 15 minutes or less, plus offline time that earned XP. Days are on your own clock.</p>
</div>
<div class="mds-pane" data-pane="settings" hidden>
 <h4>General</h4>
 <div class="mds-set"><span class="mds-set-title">Text size</span>
  <div class="mds-bar"><button id="mds-fs-down" title="Smaller">A −</button><span id="mds-fs-val" class="mds-note"></span><button id="mds-fs-up" title="Larger">A +</button><button id="mds-fs-reset">Reset</button><span class="mds-note">Scales every size in the panel, 70% to 180% in steps of 5%.</span></div>
 </div>
 <div class="mds-set"><span class="mds-set-title">Damage meter</span>
  <div class="mds-bar"><label><input type="checkbox" id="mds-meter-on"> Record damage</label><span class="mds-note">Off: battle messages are not read at all, nothing is recorded, and the meter and the Damage tab are hidden. For slow PCs. Sessions already saved are kept.</span></div>
  <div class="mds-bar"><label><input type="checkbox" id="mds-bm-on"> Show the meter under the battle cards (Combat → Battle)</label><span class="mds-note">The Damage tab keeps every session either way.</span></div>
  <div class="mds-bar"><label><input type="checkbox" id="mds-tg-on"> Guild trial: fill the player cards row by row</label><label><input type="checkbox" id="mds-tg-sort"> Sort them by class</label><span class="mds-note">Class order: stab, slash, smash, ranged, then water, nature and fire mages, each behind a label with its count. A trial player's class is read from the abilities they cast, so it fills in over the first seconds.</span></div>
  <div class="mds-bar" id="mds-metercols"><span class="mds-set-title">Meter columns</span></div>
  <div id="mds-subcols"></div>
  <div class="mds-bar"><label>Key and consumable times: amber under <input type="number" id="mds-key-amber" min="0" step="1" style="width:5em"> hours</label><label>red under <input type="number" id="mds-key-red" min="0" step="1" style="width:5em"> hours</label><span class="mds-note">Colours of the key and consumable times and warnings in the battle window.</span></div>
 </div>
 <div class="mds-set"><span class="mds-set-title">Talisman lab</span>
  <div class="mds-bar"><label><input type="checkbox" id="mds-lab-on"> Record with the combat lab</label><label><input type="checkbox" id="mds-lab-show"> Show the combat lab panel</label><label><input type="checkbox" id="mds-lab-long"> Long lab recording</label><button id="mds-lab-delframes" class="danger" title="Delete every raw message the lab has kept, so the next Export frames holds only what is recorded from now on. The lab's rows and the rest of the record stay">Delete lab frames</button><span class="mds-note">Off by default. Records every hit from the battle messages in a small panel at the bottom right, under a label you type: damage, misses and crit rate per ability and per enemy, with your stated crit rate beside it. Export saves it all. The raw messages behind Export frames are written to this browser's record as they arrive: about two hours of a dungeon after the page loads, or about a day with Long lab recording ticked (up to some 350 MB of browser storage). Past that the page adds no more until it is reloaded, and each login keeps the newest. Export the frames before unticking it: the next login trims them back to two hours.</span></div>
 </div>
 <div class="mds-set"><span class="mds-set-title">Column and card order</span>
  <div class="mds-bar"><button id="mds-order-reset">Reset column order</button><button id="mds-cards-reset">Reset card order</button><span class="mds-note">Drag a tab onto another to move it.</span><span class="mds-note">Drag a column header onto another, or a card onto another, to move it. Every table and the card grids remember their own order.</span><span class="mds-note">Click a column header to sort by it; click again to reverse, a third time for the table's own order.</span></div>
 </div>
 <p class="mds-note">Everything here is saved in this browser only. Below, untick a column to hide it in that table; the Runs table's Seen by (sources and notes) is off by default, and a run with a note then shows a small flag next to its result.</p>
 <div id="mds-settings-tables" data-sections></div>
</div>
<style id="mds-cols-style"></style>
<div class="mds-pane" data-pane="data" hidden>
<h4 data-noun="items">Review</h4>
<div class="mds-wrap"><table><thead><tr><th>Time</th><th>What the script could not settle</th><th>Details</th><th></th></tr></thead><tbody id="mds-review"></tbody></table></div>
<h4>Diagnostics</h4>
<div class="mds-bar"><button id="mds-diag-copy" title="Copies everything in this section as text, ready to paste into a message">Copy diagnostics</button><button id="mds-diag-save">Save diagnostics as a file</button><button id="mds-diag-clear" title="Starts the timings, freezes and message counts again from now (the page load timeline stays)">Clear diagnostics</button><button id="mds-testset" title="Reloads the page and keeps every game message from the load on, then saves them with your record as one file to send for testing">Record a test set…</button><span class="mds-note" id="mds-testset-msg" translate="no"></span><span class="mds-note" id="mds-diag-msg"></span></div>
<div id="mds-diag" class="mds-diag" translate="no"></div>
<h4 data-noun="events">Capture log</h4>
<div class="mds-bar">
 <label>Show <select id="mds-filter">${KINDS.map(k => `<option value="${k}">${k}</option>`).join("")}</select></label>
 <button id="mds-export-frames">Export raw frames</button>
 <button id="mds-prices">Refresh prices</button>
 <button id="mds-toolasha" title="Re-price stock held at record start from your own purchases and catch up fills the script did not see">Import Toolasha history</button>
 <button id="mds-reset" class="danger">Reset record</button>
 <span class="mds-note">Newest first. Source = the game message the event came from. Consumable uses are recorded but shown only under "consume".</span>
</div>
<div class="mds-wrap"><table><thead><tr><th>Time</th><th>Kind</th><th>What</th><th>Source</th></tr></thead><tbody id="mds-tbody"></tbody></table></div>
</div>
</div>`;
            for (const id of ["mds-restock", "mds-restock-days", "mds-wavetimes", "mds-wavenote", "mds-changes", "mds-status", "mds-cards", "mds-ovnote", "mds-runs", "mds-runsnote", "mds-sessions", "mds-sessionsnote", "mds-tbody", "mds-diag", "mds-filter", "mds-keys", "mds-mats", "mds-keysnote", "mds-consumables", "mds-plan", "mds-plan-key", "mds-plan-qty", "mds-plan-budget", "mds-plan-owned", "mds-plan-sum", "mds-xpcards", "mds-xp-skills", "mds-xp-days", "mds-xp-abilities", "mds-life-skills", "mds-review", "mds-loot", "mds-tokens", "mds-supplies", "mds-missing", "mds-lootnote", "mds-chestcards", "mds-chests", "mds-chestsnote", "mds-life-dungeons", "mds-life-keys", "mds-lifenote", "mds-dmg-pick", "mds-dmg-head", "mds-dmg-meter", "mds-dmg-sessions", "mds-partycons", "mds-enemy-pick", "mds-enemies", "mds-enemynote"]) els[id] = root.querySelector("#" + id);
            // Row actions: Keep N (moves loot into supplies), Accept (freezes a valuation of loot no longer held).
            root.addEventListener("click", e => {
                const b = e.target.closest("button[data-act]"); if (!b) return;
                const item = b.dataset.item;
                // "N to value" on the Net card: open the tab and bring the table with the Accept buttons into view.
                if (b.dataset.act === "goto") { setTab(b.dataset.tab); const el = els[b.dataset.target]; const tr = el && (el.querySelector("tr.review") || el); if (tr) tr.scrollIntoView({ block: "center" }); return; }
                if (b.dataset.act === "keep") {
                    const cur = Number(b.dataset.kept) || 0;
                    const v = W.prompt(t("Keep how many {item} for future runs? (now {n}; 0 clears it)", { item: itemName(item), n: cur }), String(cur || held(item, 0)));
                    if (v == null) return; const q = Math.max(0, Math.floor(Number(v))); if (!isFinite(q)) return;
                    emit("keep", { item, qty: q - cur, total: q }, "panel");
                } else if (b.dataset.act === "accept") {
                    const qty = Number(b.dataset.qty), unitValue = Number(b.dataset.unit);
                    if (!(qty > 0) || !(unitValue >= 0)) return;
                    emit("value", { item, qty, unitValue, bidNow: Number(b.dataset.bid) || null, bidAtOpen: Number(b.dataset.open) || null, taxRate: Number(b.dataset.tax) || null }, "panel");
                }
                render();
            });
            els.wrap = root.querySelector(".mds-pane[data-pane=data] .mds-wrap"); els.runsWrap = root.querySelector(".mds-wrap-runs");
            root.querySelector(".mds-head .mds-x").addEventListener("click", () => setOpen(false));
            root.querySelector("#mds-banner .mds-x").addEventListener("click", () => { bannerDismissed = true; render(); });
            root.querySelector("#mds-update .mds-x").addEventListener("click", () => { UPDATE.dismissed = UPDATE.latest; render(); });
            root.querySelector(".mds-tabs").addEventListener("click", e => { const b = e.target.closest("button[data-tab]"); if (b) setTab(b.dataset.tab); });
            els["mds-filter"].addEventListener("change", e => { filter = e.target.value; els.wrap.scrollTop = 0; renderRows(true); });
            root.querySelector("#mds-export").addEventListener("click", exportRecord);
            root.querySelector("#mds-export-frames").addEventListener("click", exportFrames);
            root.querySelector("#mds-diag-copy").addEventListener("click", async () => {
                const text = JSON.stringify(diagExport(), null, 1); let ok = true;
                try { await navigator.clipboard.writeText(text); } catch (_e) { ok = false; }
                root.querySelector("#mds-diag-msg").textContent = ok ? `copied (${Math.round(text.length / 1024)} KB): paste it into the message` : "the browser blocked the clipboard: use Save diagnostics as a file";
            });
            root.querySelector("#mds-testset").addEventListener("click", () => { if (TESTSET && !TESTSET.saved) { TESTSET.stopped = TESTSET.stopped || "stopped"; testsetSave().then(() => render()); render(); } else testsetStart(); });
            root.querySelector("#mds-diag-clear").addEventListener("click", () => { perfClear(); root.querySelector("#mds-diag-msg").textContent = `cleared at ${new Date().toLocaleTimeString()}`; render(); });
            root.querySelector("#mds-diag-save").addEventListener("click", () => { const d = new Date(); download(`metz-diagnostics-${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}.json`, JSON.stringify(diagExport(), null, 1)); });
            root.querySelector("#mds-prices").addEventListener("click", () => fetchPrices(true).then(() => render()));
            // 0.2.58: one click opens one item in the game's marketplace; the price is taken when the game shows its order
            // book. A plain click moves on down the list; Shift-click passes an item over. Nothing is bought or sold.
            // 0.2.59 (operator, 2026-12-25): the marketplace covers the panel, so the first click also puts a copy of the button on
            // the marketplace's tab bar, which stays through the list: click, read, click, with nothing to reopen.
            const nextPrice = ev => { const q = liveQueue(); if (!q.next) { drawLiveBox(); return; }
                if (ev.shiftKey) { live.skipped.add(q.next.itemHrid); render(); drawLiveBox(); return; }
                live.floating = true; drawLiveBox(); goToMarket(q.next.itemHrid); };
            let liveBox = null, liveBoxTimer = null;
            // The box is laid over the marketplace's own tab bar, at its right end under the window's X (operator,
            // 2026-12-25). It is placed from the bar's position and never put inside the game's own markup.
            const marketBar = () => { const p = document.querySelector('[class*="MarketplacePanel_marketplacePanel"]'), b = p && p.querySelector('[class*="TabsComponent_tabsContainer"]'), r = b && b.getBoundingClientRect(); return r && r.width > 0 && r.height > 0 ? r : null; };
            const placeLiveBox = () => { if (!liveBox) return; const r = marketBar();
                if (!r) { liveBox.style.visibility = "hidden"; return; }
                liveBox.style.visibility = "visible"; liveBox.style.top = `${Math.max(0, Math.round(r.top + (r.height - liveBox.offsetHeight) / 2))}px`; liveBox.style.right = `${Math.max(0, Math.round(W.innerWidth - r.right))}px`; };
            function drawLiveBox() {
                const q = live.floating && !ON_TEST_SERVER ? liveQueue() : null;
                if (!q || !q.next) { live.floating = false; if (liveBox) { liveBox.remove(); liveBox = null; } if (liveBoxTimer) { clearInterval(liveBoxTimer); liveBoxTimer = null; } return; }
                if (!liveBox || !liveBox.isConnected) {
                    liveBox = document.createElement("div"); liveBox.setAttribute("translate", "no");
                    liveBox.style.cssText = "position:fixed;top:0;right:0;visibility:hidden;z-index:99991;display:flex;gap:6px;align-items:center;font:500 13px/1.3 Inter,system-ui,sans-serif";
                    const go = document.createElement("button"), x = document.createElement("button");
                    go.type = x.type = "button"; go.className = "mds-live-go";
                    go.style.cssText = "padding:4px 11px;border:1px solid rgba(230,239,243,.3);border-radius:6px;background:#2f6f8f;color:#fff;font:inherit;cursor:pointer;white-space:nowrap";
                    x.style.cssText = "padding:3px 8px;border:1px solid rgba(230,239,243,.25);border-radius:6px;background:transparent;color:#e6eff3;font:inherit;cursor:pointer";
                    x.textContent = "×"; x.title = t("Close");
                    go.addEventListener("click", nextPrice);
                    x.addEventListener("click", () => { live.floating = false; drawLiveBox(); });
                    liveBox.append(go, x); document.body.appendChild(liveBox);
                }
                const go = liveBox.querySelector(".mds-live-go");
                go.textContent = t("Next price ({i} of {n}): {item}", { i: q.done + q.skipped + 1, n: q.total, item: itemName(q.next.itemHrid) });
                go.title = t("Opens this one item in the game's marketplace, and its price as the game shows it is used in place of the feed's. Each click is one item, the most coins first; nothing is bought or sold. Shift-click passes an item over.");
                placeLiveBox();
                if (!liveBoxTimer) liveBoxTimer = setInterval(placeLiveBox, 250);
            }
            live.onChange = drawLiveBox;
            root.querySelector("button.mds-next-price").addEventListener("click", nextPrice);
            for (const b of root.querySelectorAll("button.mds-refresh-prices")) b.addEventListener("click", () => { for (const x of root.querySelectorAll("button.mds-refresh-prices")) x.disabled = true; fetchPrices(true).then(() => render(), () => render()).then(() => { for (const x of root.querySelectorAll("button.mds-refresh-prices")) x.disabled = false; }); });
            root.querySelector("#mds-reset").addEventListener("click", resetRecord);
            root.querySelector("#mds-dmg-export").addEventListener("click", exportDamageSession);
            root.querySelector("#mds-dmg-timing").addEventListener("click", () => { exportTiming().catch(e => { warn("timing export failed", e); alert(`Export timing failed: ${(e && e.message) || e}`); }); });
            root.querySelector("#mds-dmg-reset").addEventListener("click", () => resetDamage().then(() => { dmgPick = "live"; dmgHtml = ""; dmgSessKey = ""; renderDamage(); }));
            root.querySelector("#mds-toolasha").addEventListener("click", () => importToolasha("manual").then(() => render()));
            root.querySelector("#mds-record-file").addEventListener("click", () => root.querySelector("#mds-record-input").click());
            // Ctrl+click (Cmd on a Mac) on any table row: the row as one line in the game's chat input, from the visible
            // column headers and values in the order shown. Nothing is sent; the player sends it.
            root.addEventListener("click", e => {
                if (!(e.ctrlKey || e.metaKey) || e.target.closest("button, a, input, select, th")) return;
                const tr = e.target.closest("tbody tr"); if (!tr || !root.contains(tr)) return;
                const line = rowChatLine(tr); if (!line) return;
                e.preventDefault(); toChatInput(line, tr);
            });
            chatOut = toChatInput;
            function toChatInput(line, flashEl) {
                const input = [...document.querySelectorAll('input[class*="Chat_chatInput"], [class*="Chat_chatInputContainer"] input[type="text"]')].find(el => !root.contains(el) && el.offsetParent !== null) || null;
                if (input) {
                    const setter = Object.getOwnPropertyDescriptor(W.HTMLInputElement.prototype, "value").set;
                    const prev = input.value; const next = prev && !/\s$/.test(prev) ? `${prev} ${line}` : `${prev}${line}`;
                    setter.call(input, next); input.dispatchEvent(new Event("input", { bubbles: true })); input.focus();
                } else { try { navigator.clipboard.writeText(line); } catch (_e) { /* fine */ } warn("chat input not found; row copied to the clipboard instead:", line); }
                if (flashEl) { flashEl.classList.add("mds-flash"); setTimeout(() => flashEl.classList.remove("mds-flash"), 400); }
            }
            // Ctrl+click on a card: its label, value and sub-lines as one line.
            root.addEventListener("click", e => {
                if (!(e.ctrlKey || e.metaKey) || e.target.closest("button, a, input, select")) return;
                const cardEl = e.target.closest(".mds-card"); if (!cardEl || !root.contains(cardEl)) return;
                const label = (cardEl.querySelector(".l") || {}).textContent || "", value = (cardEl.querySelector(".n") || {}).innerText || "";
                const subs = [...cardEl.querySelectorAll("small")].flatMap(el => el.innerText.split(/\n+/)).map(t => t.trim()).filter(Boolean);
                const line = [`${label.trim()} ${value.trim()}`.trim(), ...subs].join(" · "); if (!line) return;
                e.preventDefault(); toChatInput(line, cardEl);
            });
            root.querySelector("#mds-record-input").addEventListener("change", e => { const f = e.target.files && e.target.files[0]; e.target.value = ""; if (f) importRecordFile(f).then(r => { if (r && r.history) { W.alert(`Imported ${f.name}: market history, ${r.changed} listings new or updated.`); render(); } else if (r) W.alert(`Imported ${f.name}: ${r.added} events added, ${r.duplicate} already here, ${r.skipped} record-specific skipped, ${r.conflict} conflicts kept as ours.${r.talismanSpend ? ` Talisman spend added for ${r.talismanSpend} talisman records.` : ""}${r.unsaved || r.writeError ? `\n\nNOT ALL OF IT WAS SAVED: ${r.unsaved || 0} of the ${r.added} added events are not in the record${r.writeError ? ` (the browser said: ${r.writeError})` : ""}. They show until this page reloads, then they are gone. Import the file again; if it fails again, tell Metz what this says.` : ""}`); render(); }, err => { warn("record import failed", err); W.alert("Record import failed: " + (err && err.message || err)); }); });
            els["mds-review"].addEventListener("click", e => { const b = e.target.closest("button[data-dismiss]"); if (!b) return; const done = Array.isArray(state.meta.reviewDone) ? state.meta.reviewDone : []; if (!done.includes(b.dataset.dismiss)) done.push(b.dataset.dismiss); state.meta.reviewDone = done; state.record && state.record.queue("meta", { key: "reviewDone", value: done }); render(); });
            els["mds-plan-key"].addEventListener("change", e => { plan.key = e.target.value; savePlan(); renderPlan(); });
            els["mds-plan-qty"].addEventListener("input", e => { const v = Math.floor(Number(e.target.value)); plan.qty = e.target.value.trim() === "" || !(v > 0) ? null : Math.min(100000, v); savePlan(); renderPlan(); });
            els["mds-plan-budget"].addEventListener("input", e => { const v = Math.floor(Number(e.target.value)); plan.budget = e.target.value.trim() === "" || !(v >= 0) ? null : v; savePlan(); renderPlan(); });
            root.querySelector("#mds-plan-wallet").addEventListener("click", () => { plan.budget = null; savePlan(); renderPlan(); });
            // Damage tab: the session picker, a player row opens its abilities, a session row shows that session.
            els["mds-dmg-pick"].addEventListener("change", e => { dmgPick = e.target.value; dmgHtml = ""; renderDamage(); });
            els["mds-enemy-pick"].addEventListener("change", e => { enemyPick = e.target.value; enemyKey = ""; renderEnemies(); });
            els["mds-dmg-meter"].addEventListener("click", e => { if (e.ctrlKey || e.metaKey) return; if (metFoldClick(e)) return; if (metSubClick(e)) { dmgHtml = ""; renderDamage(); return; } const tr = e.target.closest("tr.mds-mrow"); if (!tr) return; const n = tr.dataset.player; if (dmgExpanded.has(n)) dmgExpanded.delete(n); else { dmgExpanded.add(n); metFoldsReset(); metFoldsFor(e); } dmgHtml = ""; renderDamage(); });
            els["mds-dmg-sessions"].addEventListener("click", e => { if (e.ctrlKey || e.metaKey) return; const tr = e.target.closest("tr[data-sid]"); if (!tr) return; dmgPick = tr.dataset.sid; dmgHtml = ""; renderDamage(); });
            {
                const on = root.querySelector("#mds-meter-on"), bmBox = root.querySelector("#mds-bm-on");
                const apply = () => { const en = meterEnabled(); on.checked = en; bmBox.disabled = !en; const tb = root.querySelector('.mds-tabs button[data-tab="damage"]'); if (tb) tb.hidden = !en; if (!en && tab === "damage") setTab("overview"); };
                on.addEventListener("change", () => { try { localStorage.setItem(METER_OFF_KEY, on.checked ? "on" : "off"); } catch (_e) { /* fine */ } if (!on.checked) { meterDisable(); bmPopClose(); } apply(); renderBattleMeter(); });
                apply();
            }
            {
                // One row a details table: its columns after the first, each with a box (operator, 2026-11-23).
                const host = root.querySelector("#mds-subcols");
                for (const [key, def] of Object.entries(SUB_TABLES)) {
                    const bar = document.createElement("div"); bar.className = "mds-bar";
                    const title = document.createElement("span"); title.className = "mds-set-title"; title.textContent = `${def.title} columns`; bar.appendChild(title);
                    def.cols.forEach((label, n) => {
                        const i = n + 1, lab = document.createElement("label"), inp = document.createElement("input"); inp.type = "checkbox"; inp.id = `mds-scol-${key}-${i}`;
                        inp.checked = !subHidden(key).includes(label);
                        inp.addEventListener("change", () => { const now = subHidden(key), st = subCols[key] || (subCols[key] = { v: 2 }); st.hidden = now.filter(x => x !== label); if (!inp.checked) st.hidden.push(label); subColsChanged(); });
                        lab.appendChild(inp); lab.appendChild(document.createTextNode(" " + label)); bar.appendChild(lab);
                    });
                    host.appendChild(bar);
                }
            }
            { const box = root.querySelector("#mds-metercols"); for (const c of METER_COLS) { const lab = document.createElement("label"), inp = document.createElement("input"); inp.type = "checkbox"; inp.id = "mds-mcol-" + c.k; inp.checked = !meterCols.hidden.includes(c.k); inp.addEventListener("change", () => { meterCols.hidden = meterCols.hidden.filter(k => k !== c.k); if (!inp.checked) meterCols.hidden.push(c.k); meterColsChanged(); }); lab.appendChild(inp); lab.appendChild(document.createTextNode(" " + c.label)); box.appendChild(lab); } }
            for (const which of ["amber", "red"]) { const inp = root.querySelector("#mds-key-" + which); inp.value = String(keyHours(which)); inp.addEventListener("change", () => { const v = Number(inp.value); try { if (inp.value !== "" && v >= 0) localStorage.setItem(KEYH_KEY + which, String(v)); else localStorage.removeItem(KEYH_KEY + which); } catch (_e) { /* fine */ } inp.value = String(keyHours(which)); bkHtml = ""; bmHtml = ""; battleKeys(); renderBattleMeter(); }); }
            for (const [id, key, get] of [["#mds-tg-on", TG_KEY, tgOn], ["#mds-tg-sort", TG_SORT_KEY, tgSort]]) { const cb = root.querySelector(id); cb.checked = get(); cb.addEventListener("change", () => { try { localStorage.setItem(key, cb.checked ? "on" : "off"); } catch (_e) { /* fine */ } trialGrid(); }); }
            // 0.2.55 (operator, 2026-12-24: "show combat lab" does nothing; the panel only shows once "record with lab"
            // is enabled): the panel belongs to the recording, so its box is greyed while recording is off.
            { const lb = root.querySelector("#mds-lab-on"), ls = root.querySelector("#mds-lab-show"), dim = () => { ls.disabled = !lb.checked; ls.parentElement.style.opacity = lb.checked ? "" : ".45"; ls.parentElement.title = lb.checked ? "" : "Tick Record with the combat lab first: the panel shows what it records"; };
                lb.checked = labOn(); ls.checked = !labHidden(); dim();
                lb.addEventListener("change", () => { labSet(lb.checked); dim(); }); ls.addEventListener("change", () => labShow(ls.checked)); }
            // Delete lab frames lives here, not in the lab's panel (operator, same day: "Why are we making them open the
            // lab to do this?"): it works with the lab off.
            root.querySelector("#mds-lab-delframes").addEventListener("click", e => {
                const b = e.currentTarget; if (b.disabled) return;
                if (!W.confirm("Delete every raw message the lab has kept? The lab's rows and the rest of the record stay.")) return;
                const label = b.textContent; b.disabled = true; b.textContent = "Deleting";
                labDeleteFrames().catch(error => { warn("delete frames", error); return 0; }).then(n => { b.textContent = `Deleted ${Number(n || 0).toLocaleString("en-US")}`; setTimeout(() => { b.disabled = false; b.textContent = label; }, 2500); });
            });
            { const ll = root.querySelector("#mds-lab-long"); ll.checked = labLong(); ll.addEventListener("change", () => { try { localStorage.setItem("mds-lab-long", ll.checked ? "on" : "off"); } catch (_e) { /* fine */ } }); }
            { const bm = root.querySelector("#mds-bm-on"); bm.checked = bmOn(); bm.addEventListener("change", () => { try { localStorage.setItem(BM_KEY, bm.checked ? "on" : "off"); } catch (_e) { /* fine */ } renderBattleMeter(); }); }
            setInterval(() => { try { if (!document.hidden) perfTime("battle screen, every second", () => { perfTime("  └ battle screen: divider", battleSplit); perfTime("  └ battle screen: keys", battleKeys); perfTime("  └ party chat: run times", chatRunTimes); perfTime("  └ battle screen: consumable tips", consTips); perfTime("  └ battle screen: trial cards", trialGrid); perfTime("  └ battle screen: meter (when changed)", meterTick); if (tipFor) tipPlace(); if (open && tab === "party") perfTime("  └ battle screen: Consumables tab", renderParty); }); } catch (error) { warn("damage meter view", error); } }, 1000);
            setInterval(() => { if (open && tab === "xp") touch(); }, 5000);
            els["mds-plan-owned"].addEventListener("change", e => { plan.owned = !!e.target.checked; savePlan(); renderPlan(); });
            root.querySelector("#mds-plan-craft").addEventListener("click", () => { const p = plan.key && planRecipe(plan.key); if (p) goToAction(p.action); });
            root.querySelector("#mds-plan-prices").addEventListener("click", () => fetchPrices(true).then(() => render()));
            root.querySelector("#mds-plan-copy").addEventListener("click", async () => {
                if (!lastPlanRows) return;
                const lines = [`${it(plan.key)} × ${lastPlanWant != null ? lastPlanWant.toLocaleString() : "?"}`, ...lastPlanRows.filter(x => x.buy > 0).map(x => `- ${itemName(x.item)} × ${x.buy.toLocaleString()}${x.cost != null ? ` ≈ ${fmtInt(Math.round(x.cost))} coins` : ""}`), `Total ≈ ${fmtInt(Math.round(lastPlanRows.reduce((s, x) => s + (x.buy > 0 && x.cost != null ? x.cost : 0), 0)))} coins`].join("\n");
                try { await navigator.clipboard.writeText(lines); } catch (_e) { W.prompt("Copy the shopping list:", lines); }
            });
            root.addEventListener("click", e => { const a = e.target.closest("a[data-market]"); if (a) { e.preventDefault(); goToMarket(a.dataset.market); return; } const b = e.target.closest("button[data-act=market]"); if (b) goToMarket(b.dataset.item); const by = e.target.closest("button[data-act=buy]"); if (by) openBuy(by.dataset.item, Number(by.dataset.qty)); const sh = e.target.closest("button[data-act=shop]"); if (sh) goToShop(); });
            root.querySelector("#mds-fs-down").addEventListener("click", () => setScale(scale - 0.05));
            root.querySelector("#mds-fs-up").addEventListener("click", () => setScale(scale + 0.05));
            root.querySelector("#mds-fs-reset").addEventListener("click", () => setScale(1));
            applyScale();
            for (const t of root.querySelectorAll("table")) { const key = tableKey(t); if (key) { t.dataset.key = key; if (t.tHead && t.tHead.rows[0]) tagCells(t.tHead.rows[0]); } }
            buildColumnSettings();
            foldify(root);
            applyCols();
            wireColumnDrag();
            wireCardDrag();
            root.querySelector("#mds-cards-reset").addEventListener("click", () => { cardOrders = {}; try { localStorage.removeItem(CARDS_KEY); } catch (_e) { /* fine */ } render(); });
            root.querySelector("#mds-order-reset").addEventListener("click", () => { orders = {}; try { localStorage.removeItem(ORDER_KEY); } catch (_e) { /* fine */ } for (const tr of root.querySelectorAll("tr")) { const cells = [...tr.children].sort((a, b) => Number(a.dataset.oi) - Number(b.dataset.oi)); for (const c of cells) tr.appendChild(c); } });
            // Rows are held while the reader is scrolled down; they catch up at the top.
            els.wrap.addEventListener("scroll", () => { if (rowsHeld && els.wrap.scrollTop <= 8) renderRows(true); }, { passive: true });
            els.runsWrap.addEventListener("scroll", () => { if (runsHeld && els.runsWrap.scrollTop <= 8) renderRuns(true); }, { passive: true });
            // The panel lives only in the Combat page's tab strip, never floating (operator, 2026-11-26: "It should never
            // float"): no floating button, and away from the Combat page there is nothing to open.
            document.body.appendChild(root);
            floatSize();
            try { open = localStorage.getItem(PANEL_KEY) === "open"; tab = localStorage.getItem(PANEL_KEY + "-tab") || tab; } catch (_e) { open = false; }
            setTab(tab, true);
            open = false; root.hidden = true;
            dockStart();
        }
        // -----------------------------------------------------------------------------------------------------------
        // Docking. The Combat page's strip (Combat Zones · Find Party · My Party · Battle · Statistics) is MUI Tabs
        // rendered by React. Our tab is a plain button React never sees. While it is selected the game's own tab panel is
        // hidden and the panel sits in its place; clicking any game tab hands the strip back exactly as it was. React may
        // re-render the strip at any time, so an observer re-applies the selection and re-hides a re-rendered panel.
        // -----------------------------------------------------------------------------------------------------------
        const dock = { strip: null, tab: null, active: false, saved: null, compMo: null, bodyMo: null, timer: null, worked: false };
        const STRIP_TABS = ["Combat Zones", "Find Party", "My Party"];
        const tabText = b => { const sp = b.querySelector(".MuiBadge-root") || b; for (const nd of sp.childNodes) if (nd.nodeType === 3 && nd.textContent.trim()) return nd.textContent.trim(); return (sp.textContent || "").trim(); };
        function findStrip() {
            for (const list of document.querySelectorAll('[class*="TabsComponent_tabsComponent"] [role="tablist"]')) {
                const tabs = [...list.querySelectorAll('[role="tab"]')].filter(t => t !== dock.tab);
                const names = [...STRIP_TABS, ...["combatZones", "findParty", "myParty"].map(k => gameName("combatPanel", k, ""))].filter(Boolean);
                // Any count of tabs: out of a party the strip has only Combat Zones and Find Party (operator, 2026-11-26:
                // the old "at least three" left the panel floating whenever he was not in a party).
                if (tabs.length && tabs.some(t => names.includes(tabText(t)))) return list;
            }
            return null;
        }
        const dockParts = () => { const comp = dock.strip && dock.strip.closest('[class*="TabsComponent_tabsComponent"]'); const cont = dock.strip && dock.strip.closest('[class*="TabsComponent_tabsContainer"]'); return comp && cont ? { comp, cont } : null; };
        function dockSchedule() { if (dock.timer) return; dock.timer = setTimeout(() => { dock.timer = null; dockTick(); }, 60); }
        function dockStart() {
            if (dock.bodyMo || !document.body) return;
            dock.bodyMo = new MutationObserver(dockSchedule);
            dock.bodyMo.observe(document.body, { childList: true, subtree: true });
            dockTick();
        }
        function dockTick() {
            const list = findStrip();
            if (!list) { if (dock.strip) dockLost(); return; }
            if (dock.strip !== list || !dock.tab || dock.tab.parentNode !== list) dockMount(list);
            else if (dock.active) dockApply();
        }
        function dockMount(list) {
            if (dock.strip && dock.strip !== list) dockLost();
            dock.strip = list;
            const model = list.querySelector('[role="tab"]');
            if (!dock.tab) {
                dock.tab = document.createElement("button"); dock.tab.id = "mds-tab"; dock.tab.type = "button"; dock.tab.setAttribute("role", "tab"); dock.tab.tabIndex = -1; dock.tab.title = "Metz Dungeon Stats";
                dock.tab.addEventListener("click", e => { e.stopPropagation(); dockActivate(); });
            }
            dock.tab.className = model ? model.className.replace(/\bMui-selected\b/g, "").replace(/\s+/g, " ").trim() : "";
            dock.tab.setAttribute("aria-selected", "false");
            const badge = model && model.querySelector(".MuiBadge-root");
            dock.tab.textContent = ""; const sp = document.createElement("span"); sp.className = badge ? badge.className : ""; sp.textContent = "Dungeon Stats"; dock.tab.appendChild(sp);
            list.appendChild(dock.tab);
            list.addEventListener("click", onStripClick, true); // capture: runs before React selects the clicked tab
            dock.worked = true;
            if (toggle) toggle.hidden = true;
            if (open && !dock.active) { open = false; root.hidden = true; } // the floating panel yields to the strip
            const parts = dockParts();
            if (parts) {
                if (dock.compMo) dock.compMo.disconnect();
                dock.compMo = new MutationObserver(() => { if (dock.active) dockSchedule(); });
                dock.compMo.observe(parts.comp, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "aria-selected"] });
            }
        }
        function onStripClick(e) { const t = e.target.closest('[role="tab"]'); if (!t || t === dock.tab) return; if (dock.active) dockDeactivate(); }
        function dockActivate() {
            const parts = dockParts(); if (!parts || !root) return;
            if (!dock.active) {
                const ind = parts.comp.querySelector(".MuiTabs-indicator");
                dock.saved = { selected: [...dock.strip.querySelectorAll('[role="tab"].Mui-selected')].filter(t => t !== dock.tab), indicator: ind ? ind.getAttribute("style") : null };
                dock.active = true;
            }
            dockApply();
            root.classList.add("docked"); root.hidden = false;
            if (root.parentNode !== parts.comp) parts.comp.appendChild(root);
            open = true; render();
        }
        // Idempotent: every write is guarded so re-applying under the observer never loops.
        function dockApply() {
            const parts = dockParts(); if (!parts || !dock.active) return;
            for (const t of dock.strip.querySelectorAll('[role="tab"]')) { const me = t === dock.tab; if (t.classList.contains("Mui-selected") !== me) t.classList.toggle("Mui-selected", me); if (t.getAttribute("aria-selected") !== String(me)) t.setAttribute("aria-selected", String(me)); }
            const ind = parts.comp.querySelector(".MuiTabs-indicator");
            if (ind) { const l = dock.tab.offsetLeft + "px", w = dock.tab.offsetWidth + "px"; if (ind.style.left !== l) ind.style.left = l; if (ind.style.width !== w) ind.style.width = w; }
            for (const el of parts.comp.children) { if (el === parts.cont || el === root) continue; if (el.style.display !== "none") { el.dataset.mdsHidden = el.style.display || ""; el.style.display = "none"; } }
            if (root.parentNode !== parts.comp) parts.comp.appendChild(root);
            if (root.hidden) root.hidden = false;
        }
        function dockRestore() {
            const parts = dockParts();
            if (parts) {
                for (const el of parts.comp.querySelectorAll("[data-mds-hidden]")) { el.style.display = el.dataset.mdsHidden; delete el.dataset.mdsHidden; }
                const ind = parts.comp.querySelector(".MuiTabs-indicator");
                if (ind && dock.saved) { if (dock.saved.indicator == null) ind.removeAttribute("style"); else ind.setAttribute("style", dock.saved.indicator); }
            }
            if (dock.strip) for (const t of dock.strip.querySelectorAll('[role="tab"]')) { const sel = !!dock.saved && dock.saved.selected.includes(t); t.classList.toggle("Mui-selected", sel); t.setAttribute("aria-selected", String(sel)); }
            if (dock.tab) { dock.tab.classList.remove("Mui-selected"); dock.tab.setAttribute("aria-selected", "false"); }
            dock.saved = null;
        }
        function dockDeactivate() {
            if (!dock.active) return;
            dock.active = false;
            dockRestore();
            root.classList.remove("docked"); root.hidden = true; open = false;
            if (root.parentNode !== document.body) document.body.appendChild(root);
        }
        function dockLost() {
            // The strip left the page (another game tab). Nothing to restore: React took its panel with it.
            if (dock.compMo) { dock.compMo.disconnect(); dock.compMo = null; }
            if (dock.strip) dock.strip.removeEventListener("click", onStripClick, true);
            if (dock.tab && dock.tab.parentNode) dock.tab.parentNode.removeChild(dock.tab);
            dock.strip = null; dock.saved = null;
            if (dock.active) { dock.active = false; root.classList.remove("docked"); root.hidden = true; open = false; }
            if (root && root.parentNode !== document.body) document.body.appendChild(root);
        }
        function setTab(k, silent) {
            if (!TABS.some(t => t[0] === k) || (k === "damage" && !meterEnabled())) k = "overview";
            tab = k;
            for (const b of root.querySelectorAll(".mds-tabs button")) b.setAttribute("aria-selected", String(b.dataset.tab === k));
            for (const p of root.querySelectorAll(".mds-pane")) p.hidden = p.dataset.pane !== k;
            try { localStorage.setItem(PANEL_KEY + "-tab", k); } catch (_e) { /* fine */ }
            if (!silent) render();
        }
        // The floating panel's resize grip (top-right corner; the panel is held at the bottom-left). Width and height are
        // kept in this browser and clamped to the window; double-click the grip for the default size.
        function floatSize() {
            const KEY = "mds-float-size";
            const grip = document.createElement("div"); grip.className = "mds-grip"; grip.title = "Drag to resize · double-click for the default size";
            root.appendChild(grip);
            const fit = (w, h) => {
                const maxW = window.innerWidth - 20, maxH = window.innerHeight - 56;
                root.style.width = `${Math.round(Math.max(360, Math.min(maxW, w)))}px`;
                root.style.height = `${Math.round(Math.max(220, Math.min(maxH, h)))}px`;
                root.classList.add("mds-sized");
            };
            const reset = () => { root.style.width = ""; root.style.height = ""; root.classList.remove("mds-sized"); };
            try { const saved = JSON.parse(localStorage.getItem(KEY) || "null"); if (saved && saved.w && saved.h) fit(saved.w, saved.h); } catch (_e) { /* none */ }
            grip.addEventListener("pointerdown", e => {
                if (root.classList.contains("docked")) return;
                e.preventDefault(); e.stopPropagation();
                const r = root.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY;
                grip.setPointerCapture(e.pointerId);
                const move = ev => fit(r.width + ev.clientX - x0, r.height - (ev.clientY - y0));
                const up = () => {
                    grip.removeEventListener("pointermove", move); grip.removeEventListener("pointerup", up); grip.removeEventListener("pointercancel", up);
                    try { localStorage.setItem(KEY, JSON.stringify({ w: root.offsetWidth, h: root.offsetHeight })); } catch (_e) { /* fine */ }
                };
                grip.addEventListener("pointermove", move); grip.addEventListener("pointerup", up); grip.addEventListener("pointercancel", up);
            });
            grip.addEventListener("dblclick", e => { e.stopPropagation(); reset(); try { localStorage.removeItem(KEY); } catch (_e) { /* fine */ } });
            // A smaller window keeps the panel inside it.
            window.addEventListener("resize", () => { if (root.classList.contains("mds-sized")) fit(root.offsetWidth, root.offsetHeight); });
        }
        function setOpen(v) {
            if (dock.active) { if (!v) dockDeactivate(); return; }
            if (v && dock.strip) { dockActivate(); return; }
            open = false; if (root) root.hidden = true;   // never floating: only the Combat strip's tab opens it
        }
        function touch() { dirty = true; if (!timer) timer = setTimeout(() => { timer = null; if (dirty && open) render(); dirty = false; }, 1000); }
        function refresh() { ensure(); touch(); }
        const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
        const it = h => esc(itemName(h));
        const xpSum = x => Object.entries(x || {}).filter(([k]) => k !== "/skills/total_level").reduce((s, [, v]) => s + v, 0);
        const fmtHm = ms => { if (!(ms >= 0)) return "?"; if (ms < 3600e3) { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}m ${pad2(s % 60)}s`; } const m = Math.round(ms / 60000); return `${Math.floor(m / 60)}h ${pad2(m % 60)}m`; };
        const pct = (a, b) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "–");
        function describe(ev) {
            switch (ev.kind) {
                case "start": return `${esc(shortAction(ev.zone))} T${ev.tier} battle ${ev.battleId}${ev.partial ? " (joined mid-run)" : ""} · party ${esc((ev.party || []).join(", "))}`;
                case "clear": return `${esc(shortAction(ev.zone))} T${ev.tier} cleared in ${fmtDur(ev.durationMs)} · ${ev.waves} waves · chests ${(ev.chests || []).map(c => `${c.qty}× ${it(c.item)}`).join(", ") || "none in message"} · keys charged ${ev.keysCharged ?? "?"} · XP ${fmtCoins(xpSum(ev.xpBySkill))}`;
                case "fail": return `${esc(shortAction(ev.zone))} T${ev.tier} failed on wave ${ev.waves} after ${fmtDur(ev.durationMs)}`;
                case "stop": return `${esc(shortAction(ev.zone))} stopped at wave ${ev.waves ?? ev.waveReached ?? "?"} · ${esc(ev.reason || "")}`;
                case "craft": return `${esc(shortAction(ev.action))} ×${(ev.outputs || []).reduce((s, o) => s + o.qty, 0)} · ${(ev.inputs || []).map(i => `${i.qty} ${it(i.item)}${i.unitCost != null ? ` @${fmtCoins(i.unitCost)}` : " @?"}`).join(", ")}${ev.coins ? ` + ${fmtCoins(ev.coins)} coins` : ""} · ${ev.unitCost != null ? `${fmtCoins(ev.unitCost)} per key` : "cost unknown"}`;
                case "buy": if (ev.imported) return `imported from Toolasha: ${ev.qty} ${it(ev.item)} @ ${fmtCoins(ev.unitPrice)} = ${fmtCoins(ev.coins)}`; return `${ev.qty}× ${it(ev.item)} ${ev.unitPrice != null ? `@ ${fmtCoins(ev.unitPrice)} = ${fmtCoins(ev.coins)}` : "price unresolved"}${ev.instant ? " · instant" : ""}`;
                case "sell": if (ev.imported) return `imported from Toolasha: ${ev.qty} ${it(ev.item)} @ ${fmtCoins(ev.unitPrice)} = ${fmtCoins(ev.gross)} gross, tax at ${(marketTaxRate(ev.item, ev.at) * 100).toFixed(0)}% (the game's rate for that item on that day, not measured), net ${fmtCoins(ev.gross - Math.round(ev.gross * marketTaxRate(ev.item, ev.at)))}`; return `${ev.qty}× ${it(ev.item)} ${ev.unitPrice != null ? `@ ${fmtCoins(ev.unitPrice)}` : ""} · net ${fmtCoins(ev.net)}${ev.tax != null ? ` (tax ${fmtCoins(ev.tax)})` : ""}${ev.instant ? " · instant" : ""}`;
                case "open": return `${ev.count}× ${it(ev.chest)} → ${(ev.gains || []).map(g => `${g.qty} ${it(g.item)}`).join(", ")} · value at bid ${fmtCoins(ev.valueBid)}${ev.coinsGained ? ` + ${fmtCoins(ev.coinsGained)} coins` : ""}${ev.unpriced && ev.unpriced.length ? ` · unpriced: ${ev.unpriced.map(it).join(", ")}` : ""}${(ev.gains || []).some(g => g.counted || isCounted(g.item)) ? ` · counted: ${(ev.gains || []).filter(g => g.counted || isCounted(g.item)).map(g => `${g.qty} ${it(g.item)}`).join(", ")}` : ""}`;
                case "consume": return `${ev.qty}× ${it(ev.item)}${ev.unitCost != null ? ` @ ${fmtCoins(ev.unitCost)}` : ` (purchase price known for ${ev.covered || 0} of ${ev.qty})`}`;
                case "redeem": return `${ev.qty}× ${it(ev.token)} → ${ev.itemQty}× ${it(ev.item)}`;
                case "baseline": return `${(ev.items || []).filter(i => i.kind !== "key material").length} consumables and ${(ev.items || []).filter(i => i.kind === "key material").length} key materials priced at ask, ${(ev.keys || []).length} key types, ${(ev.chests || []).length} chest types · ${fmtCoins(ev.coins)} coins`;
                case "offline": { const to = Math.min(ev.to || ev.at, ev.at); return `${fmtDur(to - (ev.from || 0))} offline (${fmtTime(ev.from)} to ${fmtTime(to)}) · ${(ev.items || []).length} item deltas · XP ${fmtCoins(xpSum(ev.xpBySkill))}`; }
                case "chat": return `${esc(ev.m)}${ev.keyCounts ? " · " + esc(Object.entries(ev.keyCounts).map(([n, k]) => `${n} ${k}`).join(", ")) : ""}${ev.replay ? " · replayed" : ""}`;
                case "review": return `${esc(ev.reason)}`;
                case "change": return `${esc(ev.player)}: ${(ev.items || []).map(x => esc(changeText(x))).join("; ")}`;
                case "damage": { const total = sessTotal(ev), me = ev.players && ev.players[state.characterName]; return `${meterWhere(ev)} ${esc(meterResult(ev))} · ${ev.waves} waves · ${fmtDur(num(ev.combatMs))} in combat · party ${fmtN(total)}${me ? ` · you ${fmtN(me.dealt)} (${pct1(me.dealt, total)})` : ""} · checked ${(ev.check || {}).balanced || 0}/${(ev.check || {}).waves || 0}`; }
                case "note": return esc(ev.text || "");
                case "reprice": return `from ${esc(ev.from)} (${ev.listings} listings): ${(ev.items || []).map(r => `${it(r.item)} ${fmtCoins(r.prevAvg)} → ${fmtCoins(r.avg)} (${r.covered} of ${r.qty} from ${r.listings} buys)`).join(", ") || "no stock matched"}${(ev.keys || []).length ? ` · keys: ${ev.keys.map(k => `${k.qty} ${it(k.item)} ${fmtCoins(k.prev)} → ${fmtCoins(k.unitCost)}`).join(", ")}` : ""}`;
                case "keep": return `${it(ev.item)}: kept ${ev.total} for future runs`;
                case "value": return `${ev.qty} ${it(ev.item)} valued at ${fmtCoins(ev.unitValue)} each (bid ${fmtCoins(ev.bidNow)}, at open ${fmtCoins(ev.bidAtOpen)})`;
                default: return esc(JSON.stringify(ev).slice(0, 200));
            }
        }
        function renderRows(force) {
            if (!els["mds-tbody"]) return;
            if (!force && els.wrap.scrollTop > 8) { rowsHeld = true; return; }
            rowsHeld = false;
            // The default feed leaves consumable uses out: they are kept for cost tracking, not for reading.
            renderReview();
            // 2026-11-28: this table was rebuilt (200 rows, then re-sorted by the column observer) on every redraw, about
            // 12 ms a second while the Data tab was open. Events are only ever added at the front, so the newest one, the
            // count and the filter say whether anything changed.
            const key = [filter, state.events.length, state.events[0] && state.events[0].id, state.counts.events, state.timelineRev, priceRev(), uiLang()].join("|");
            if (!force && els["mds-tbody"].__mdsKey === key) return;
            els["mds-tbody"].__mdsKey = key;
            const rows = state.events.filter(e => filter === "all" ? e.kind !== "consume" : e.kind === filter).slice(0, 200);
            put(els["mds-tbody"], rows.map(ev => `<tr class="${ev.kind}"><td class="t">${fmtTime(ev.at)}</td><td class="k">${ev.kind}</td><td class="d">${describe(ev)}</td><td class="t">${esc(ev.src || "")}</td></tr>`).join("") || `<tr><td colspan="4" class="t">Nothing recorded yet.</td></tr>`);
        }
        const cardKey = label => String(label).replace(/<[^>]*>/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
        function card(label, value, sub) { const text = Array.isArray(sub) ? sub.filter(Boolean).join("<br>") : sub; return `<div class="mds-card" data-card="${cardKey(label)}" draggable="true"><div class="l">${label}</div><div class="n">${value}</div>${text ? `<small>${text}</small>` : ""}</div>`; }
        // Card order per container (Overview, Chests), saved per browser: drag a card onto another to move it there.
        const CARDS_KEY = PANEL_KEY + "-cards";
        let cardOrders = {};
        try { cardOrders = JSON.parse(localStorage.getItem(CARDS_KEY) || "{}") || {}; } catch (_e) { cardOrders = {}; }
        // Default order of the Overview cards (operator's, 2026-11-01); a saved order replaces it, unknown cards follow.
        const DEFAULT_CARD_ORDER = { cards: ["clears", "average-run", "chests-earned", "holdover-chests", "loot-at-open", "spent", "net", "sold", "tax-paid", "cowbells", "in-dungeons", "between-runs"] };
        function sortCards(container, htmls) {
            let order = cardOrders[container] || DEFAULT_CARD_ORDER[container] || [];
            // A card added after the order was saved sits beside its neighbour in the default order, not at the end.
            const def = DEFAULT_CARD_ORDER[container] || [];
            for (const [k, after] of [["tax-paid", "sold"]]) if (def.includes(k) && !order.includes(k) && order.includes(after)) { order = order.slice(); order.splice(order.indexOf(after) + 1, 0, k); }
            const keyOf = h => (h.match(/data-card="([^"]*)"/) || [])[1] || "";
            return htmls.map((h, i) => ({ h, i, pos: order.indexOf(keyOf(h)) })).sort((a, b) => (a.pos < 0 ? 1e9 + a.i : a.pos) - (b.pos < 0 ? 1e9 + b.i : b.pos)).map(x => x.h);
        }
        function setCardOrder(container, order) { cardOrders[container] = order; try { localStorage.setItem(CARDS_KEY, JSON.stringify(cardOrders)); } catch (_e) { /* fine */ } render(); }
        let cardDrag = null;
        function wireCardDrag() {
            const containerOf = el => { const c = el.closest(".mds-cards"); return c ? c.id.replace(/^mds-/, "") : null; };
            root.addEventListener("dragstart", e => { if (e.target.closest("th")) return; const c = e.target.closest(".mds-card"); if (!c) return; cardDrag = { container: containerOf(c), key: c.dataset.card }; c.classList.add("mds-dragging"); try { e.dataTransfer.setData("text/plain", c.dataset.card); e.dataTransfer.effectAllowed = "move"; } catch (_e) { /* fine */ } });
            root.addEventListener("dragend", e => { const c = e.target.closest && e.target.closest(".mds-card"); if (c) c.classList.remove("mds-dragging"); for (const x of root.querySelectorAll(".mds-card.mds-drop")) x.classList.remove("mds-drop"); cardDrag = null; });
            root.addEventListener("dragover", e => { if (!cardDrag) return; const c = e.target.closest(".mds-card"); if (!c || containerOf(c) !== cardDrag.container) return; e.preventDefault(); for (const x of root.querySelectorAll(".mds-card.mds-drop")) x.classList.remove("mds-drop"); if (c.dataset.card !== cardDrag.key) c.classList.add("mds-drop"); });
            root.addEventListener("drop", e => {
                if (!cardDrag) return; const c = e.target.closest(".mds-card"); if (!c || containerOf(c) !== cardDrag.container) return;
                e.preventDefault();
                const keys = [...c.parentElement.children].map(x => x.dataset.card).filter(k => k !== cardDrag.key);
                const at = keys.indexOf(c.dataset.card); const r = c.getBoundingClientRect(); const after = e.clientX > r.left + r.width / 2;
                keys.splice(at < 0 ? keys.length : at + (after ? 1 : 0), 0, cardDrag.key);
                const container = cardDrag.container; cardDrag = null;
                setCardOrder(container, keys);
            });
        }
        function renderOverview() {
            // One dungeon, every tier (overviewScope): every card counts it alone. Sold, Tax paid and Net are the dungeon's
            // share of each item's sales (dungeonMoney). Between runs is time outside every dungeon and belongs to none,
            // so it is on the card only when there is no dungeon to follow.
            // Average run and XP per hour are about speed, which a tier changes: those two follow the tier in progress.
            const ov = overviewScope(), scope = ov ? { zone: ov.zone } : null, tscope = ov && ov.tier != null ? ov : null, SA = getDerived().summary;
            const d = getDerivedFor(scope), S = d.summary, ST = tscope ? getDerivedFor(tscope).summary : S, tierName = tscope ? zoneLabel(tscope.zone, tscope.tier) : "";
            const ours = h => !scope || !!(ref.chestItems[h] && ref.chestItems[h].zone === scope.zone);
            { const dg = scope && ref.dungeons[scope.zone], sc = root.querySelector("#mds-ovscope"); if (sc) sc.innerHTML = dg ? `${zoneLabel(scope.zone, scope.tier)} · ${esc(gameName("actionNames", scope.zone, dg.name))}` : ""; }
            // Chests earned since the record started and chests held before it, with openings taken out of the holdover
            // first, then out of the earned ones, so the two blocks add up to what the bag holds.
            const perType = { ...S.chests }; for (const b of d.offline) if (!scope || b.runsInLedger > 0) for (const [h, q] of Object.entries(b.chests)) perType[h] = (perType[h] || 0) + q;
            // The game's count is the reference (design 4.7): once the Loot & XP Log has been read, clears and dungeon
            // chests are its totals, with this record's own events only for what the log does not cover yet.
            const G = gameTotalsFor(scope);
            if (G.read) { for (const h of Object.keys(perType)) if (ref.chestItems[h] && ref.chestItems[h].zone) delete perType[h]; for (const [h, q] of Object.entries(G.total.chests)) perType[h] = q; }
            for (const h of Object.keys(perType)) if (!ours(h)) delete perType[h];
            const M = getMoney();
            const DM = scope ? (() => { const dg = ref.dungeons[scope.zone], off = offlineSpendFor(scope.zone, getDerived().runs); return dungeonMoney(M, { entryKey: dg.keyItem, chests: dg.chests, chestKeys: dg.chests.map(c => ref.chestItems[c] && ref.chestItems[c].key), consumed: state.consumeByZone.get(shortAction(scope.zone)), offlineCost: off.cost, unsplit: off.unsplit }); })() : null;
            const SP = DM ? DM.spent : M.spent, LT = DM ? DM.loot : M.loot, SO = DM ? DM.sold : M.sold.loot, BB = DM ? DM.belowBid : M.belowBid, NET = DM ? DM.net : M.net;
            const Mc = M.chests; const baseRows = holdover().rows.filter(c => ours(c.item)); const earnedNow = {}, holdNow = {};
            for (const h of new Set([...Object.keys(perType), ...baseRows.map(c => c.item)])) { const base = (baseRows.find(c => c.item === h) || {}).qty || 0; const opened = Mc[h] ? Mc[h].opened : 0; holdNow[h] = Math.max(0, base - opened); earnedNow[h] = perType[h] || 0; } // earned since the record began, opened or not (operator 2026-11-01: it has to line up with Loot at open, Spent, Sold and Net)
            // Containers that came out of those chests (Large Treasure Chest) count as chests earned too: a dungeon runner
            // gets nearly all of them from dungeon chests (operator, 2026-11-01).
            // With one tier on the card, those containers are a line of their own (they carry no tier) and stay out of the number.
            const nested = M.rows.map(r => (DM ? { item: r.item, fromChests: DM.gained[r.item] || 0 } : r)).filter(r => r.fromChests > 0 && ref.items[r.item] && ref.items[r.item].openable && !(ref.chestItems[r.item] && ref.chestItems[r.item].zone)).sort((a, b) => b.fromChests - a.fromChests);
            const chestLines = [...Object.entries(earnedNow).filter(([, q]) => q > 0).map(([h, q]) => `${q} ${chestName(h)}`), ...nested.map(r => `${fmtQ(r.fromChests)} ${it(r.item)}`)];
            const holdLines = Object.entries(holdNow).filter(([, q]) => q > 0).map(([h, q]) => `${q} ${chestName(h)}`);
            const holdTotal = Object.values(holdNow).reduce((a, b) => a + b, 0), earnedTotal = Math.round(Object.values(earnedNow).reduce((a, b) => a + b, 0) + nested.reduce((a, r) => a + r.fromChests, 0));
            const assumed = M.tax.measured ? "" : " assumed";
            const cards = [
                card("Clears", G.read ? G.total.clears : S.clears, [
                    G.read ? `${G.log.clears} in the game's Loot & XP Log` : "This record only: open the Loot & XP Log for the game's count", G.read && G.own.clears ? `+ ${G.own.clears} this record saw that the log doesn't have yet` : "",
                    G.read ? `${S.clears} timed by this record` : "",
                    `${S.fails} Failed${S.failRate != null ? ` (${(S.failRate * 100).toFixed(1)}%)` : ""}`, `${S.cancelled} Cancelled`, S.unknown ? `${S.unknown} End unknown` : "", S.tierUnknown ? t("{n} more with the tier not known yet", { n: S.tierUnknown }) : ""]),
                card("Average run", ST.avgClearMs != null ? fmtDur(ST.avgClearMs) : "–", [tierName, ...(ST.clearMs.length ? [ST.avgRunMs != null && ST.fails ? `${fmtDur(ST.avgRunMs)} counting fails` : "", `Fastest ${fmtDur(ST.fastestMs)}`, `Slowest ${fmtDur(ST.slowestMs)}`] : ["No completed run yet"])]),
                card("Chests earned", earnedTotal, chestLines.length ? chestLines : ["None yet"]),
                ...(holdTotal ? [card("Holdover chests", holdTotal, holdLines)] : []),
                card("In dungeons", fmtHm(S.dungeonMs), [scope ? "" : `${pct(S.dungeonMs, S.totalMs)} of ${fmtHm(S.totalMs)} recorded`, ...(S.dungeonLogMs > 0 ? [`${fmtHm(S.dungeonWatchedMs)} timed by this record`, `+ ${fmtHm(S.dungeonLogMs)} from the game's Loot & XP Log`] : [])]),
                ...(scope ? [] : [card("Between runs", fmtHm(SA.betweenMs), [`Crafting ${fmtHm(SA.craftingMs)}`, `Offline ${fmtHm(SA.offlineBetweenMs)}`, `Other ${fmtHm(SA.otherMs)}`])]),
            ];
            for (const [h, c0] of Object.entries(S.counted || {})) { const by = Object.entries(c0.byChest).filter(([chest, b]) => b.qty > 0 && ours(chest)); const c = { qty: scope ? by.reduce((a, [, b]) => a + b.qty, 0) : c0.qty }; if (c.qty > 0) cards.push(card(icon(h) + it(h) + "s", c.qty, by.map(([chest, b]) => `${b.opened ? (b.qty / b.opened).toFixed(2) : "?"} per ${chestName(chest)}`))); }
            // One dungeon and tier: the XP its sessions in the game's log gave (plus runs the log does not have yet), over its time in dungeons.
            if (scope) { const sum = g => Object.values(g.total.xp || {}).reduce((a, v) => a + v, 0), xp = sum(G), GT = tscope ? gameTotalsFor(tscope) : G, xpT = sum(GT); if (xp > 0) cards.push(card("XP", fmtCoins(xp), [GT.xpMs > 0 && xpT > 0 ? `${tierName ? tierName + ": " : ""}${fmtCoins(xpT / (GT.xpMs / 3600e3))} / h` : ""])); }
            else { const XS = xpSummary(serverNow()); if (XS && XS.total > 0) cards.push(card("XP", fmtCoins(XS.total), [XS.perHour != null ? `${fmtCoins(XS.perHour)} / h` : "", XS.today ? `Today ${fmtCoins(XS.today.total)}` : "", `Active ${fmtHm(XS.activeMs)}`])); }
            cards.push(
                card("Spent", fmtCoins(SP.total), [`Entry keys ${fmtCoins(SP.entryKeys)}`, `Chest keys ${fmtCoins(SP.chestKeys)}`, `Consumables ${fmtCoins(SP.consumables)}`, DM ? (SP.unsplit > 0 ? t("{a} used offline, not split by dungeon", { a: fmtCoins(SP.unsplit) }) : "") : `Bought ${fmtCoins(M.spent.buys + M.spent.craftCoins)} as stock, charged as used`]),
                card("Loot at open", fmtCoins(LT.atOpen), [`${LT.opened} Dungeon chest${LT.opened === 1 ? "" : "s"} opened, at bid`, LT.nestedOpened ? `${LT.nestedOpened} Chest${LT.nestedOpened === 1 ? "" : "s"} from inside them` : "", LT.tokens.value ? `${fmtCoins(LT.tokens.value)} of it Tokens` : "", ...Object.entries(LT.droppedKeys).map(([k, q]) => `${fmtQ(q)} ${it(k)}${q === 1 ? "" : "s"} dropped, used as chest keys at no cost`), `+ ${fmtCoins(LT.coins)} Coins`]),
                card("Sold", fmtCoins(SO.net), [`${fmtQ(Math.round(SO.qty))} Items, after tax`, DM ? "" : M.sold.other.net ? `Other sales ${fmtCoins(M.sold.other.net)} not counted` : ""]),
                card("Tax paid", fmtCoins(SO.tax), [`${(M.tax.rate * 100).toFixed(1)}% of ${fmtCoins(SO.gross)} loot sold${assumed}`, BB.value >= 0 ? `Sold ${fmtCoins(BB.value)} below the bid at open` : `Sold ${fmtCoins(-BB.value)} above the bid at open`, Math.round(BB.unpriced) ? `${fmtQ(Math.round(BB.unpriced))} sold with no bid at open, left out` : ""]),
                card("Net", fmtCoins(NET), [`Sold before tax ${fmtCoins(SO.gross)}`, `− Tax ${fmtCoins(SO.tax)}`, `+ Chest coins ${fmtCoins(LT.coins)}`, `− Spent ${fmtCoins(SP.total)}`, DM ? (S.dungeonMs >= 36e5 ? t("{a} / day of time in this dungeon", { a: fmtCoins(NET / (S.dungeonMs / 864e5)) }) : "") : S.totalMs >= 864e5 ? `${fmtCoins(M.net / (S.totalMs / 864e5))} / day over ${(S.totalMs / 864e5).toFixed(1)} days` : "", `Held loot ${fmtCoins(DM ? DM.heldLoot : M.heldLoot)} at bid`, !DM && M.holdoverLoot ? `Holdover ${fmtCoins(M.holdoverLoot)} not counted` : "", `No longer held ${fmtCoins(DM ? DM.missingLoot : M.missingLoot)}`, M.reviewRows ? `<button class="mds-act" data-act="goto" data-tab="loot" data-target="mds-missing" title="Loot no longer held whose bid moved more than 50% since the open, or has no bid: left out of Net until you accept a value for it on the Loot tab">${M.reviewRows} to value on the Loot tab</button>` : ""]),
            );
            els["mds-cards"].innerHTML = sortCards("cards", cards).join("");
            // Consumables as Insight laid them out: icon, quantity held, name; the tile opens the item in the marketplace.
            // Those slotted for the current fight come first, then by what was used in the record.
            const slotted = new Set(state.battleItems || []);
            const cons = Object.entries(M.consumables).filter(([h, c]) => c.used > 0 || slotted.has(h) || c.held > 0 && isConsumable(h)).sort((a, b) => (slotted.has(b[0]) - slotted.has(a[0])) || (b[1].usedCost - a[1].usedCost) || (b[1].held - a[1].held));
            els["mds-consumables"].innerHTML = cons.map(([h, c]) => `<button class="mds-tile${slotted.has(h) ? " slotted" : ""}" data-act="market" data-item="${esc(h)}" title="${esc(`${itemName(h)}: ${t("{n} held", { n: fmtQ(c.held) })} · ${t("{n} used in the record", { n: fmtQ(c.used) })}${c.crafting ? " " + t("({n} in key crafts)", { n: fmtQ(c.crafting) }) : ""}${c.avg != null ? " · " + t("{n} each at purchase price", { n: fmtCoins(c.avg) }) : ""}${slotted.has(h) ? " · " + t("slotted now") : ""}. ${t("Click to open in the marketplace.")}`)}">${icon(h)}<strong>${fmtQ(c.held)}</strong><small>${it(h)}</small></button>`).join("") || `<span class="mds-note">No consumables used yet.</span>`;
            const live = sessionsOf().find(e => (ref.dungeons[e.action] || /\/combat\//.test(e.action)) && isRunning(e) && e.end > S.windowStart);
            const check = live ? (() => { const o = recordInSpan(d, live); const t = compareText(o, live, S.windowStart); return t ? ` Game's Loot & XP Log, session since ${fmtTime(live.start)} (read ${fmtTime(state.lootLogAt)}): ${t}.` : ""; })() : "";
            els["mds-ovnote"].textContent = `${check}${t("Since {date}.", { date: fmtTime(S.windowStart) })} ${scope ? t("The cards follow the dungeon in progress, or the last one run, at every tier of it. Average run and XP per hour are for the tier in progress.") + " " : ""}${t("A run lasts from one party key-count message to the next, the way Toolasha counts it; cancelled runs are left out of the average. Runs while you were offline come from the party chat, their chests from the login summary.")}${S.open ? " " + t("One run is in progress.") : ""}`;
        }
        const fmtQ = q => (q == null ? "–" : Number.isInteger(q) ? q.toLocaleString() : q.toFixed(1));
        // The game's own navigation: its React components expose handleGoToMarketplace(item, level) and
        // handleGoToAction(action). Calling them is what a click on an item or an action does in the game; nothing is
        // sent anywhere by this script.
        function gameHandler(method) {
            const rootEl = document.getElementById("root"); if (!rootEl) return null;
            let first = (rootEl._reactRootContainer && (rootEl._reactRootContainer.current || (rootEl._reactRootContainer._internalRoot && rootEl._reactRootContainer._internalRoot.current))) || null;
            if (!first) { const k = Object.keys(rootEl).find(x => x.startsWith("__reactContainer$")); if (k) first = rootEl[k]; }
            const pending = first ? [first] : [], seen = new Set();
            while (pending.length && seen.size < 4000) {
                const f = pending.pop(); if (!f || seen.has(f)) continue; seen.add(f);
                const node = f.stateNode; if (node && typeof node[method] === "function") return (...args) => node[method](...args);
                if (f.child) pending.push(f.child); if (f.sibling) pending.push(f.sibling);
            }
            return null;
        }
        const goToMarket = item => { const f = gameHandler("handleGoToMarketplace"); if (f) { try { f(item, 0); return true; } catch (e) { warn("market navigation failed", e); } } W.alert("The game's marketplace navigation was not found; open the marketplace yourself."); return false; };
        // Any handler whose name matches: the shop's navigation handler is not yet measured (handleGoToShop or similar).
        function gameHandlerLike(re) {
            const rootEl = document.getElementById("root"); if (!rootEl) return null;
            let first = (rootEl._reactRootContainer && (rootEl._reactRootContainer.current || (rootEl._reactRootContainer._internalRoot && rootEl._reactRootContainer._internalRoot.current))) || null;
            if (!first) { const k = Object.keys(rootEl).find(x => x.startsWith("__reactContainer$")); if (k) first = rootEl[k]; }
            const pending = first ? [first] : [], seen = new Set();
            while (pending.length && seen.size < 4000) {
                const f = pending.pop(); if (!f || seen.has(f)) continue; seen.add(f);
                const node = f.stateNode;
                if (node && typeof node === "object" && !(node instanceof Node)) { const name = Object.getOwnPropertyNames(node).find(n => re.test(n) && typeof node[n] === "function"); if (name) return { name, call: (...args) => node[name](...args) }; }
                if (f.child) pending.push(f.child); if (f.sibling) pending.push(f.sibling);
            }
            return null;
        }
        // The shop: the game's top component keeps the open page as navTarget and exposes handleGoToNavTarget; the
        // shop's name is NavConsts.Shop = "shop" (read from main.8add56c3.chunk.js, 2026-11-01). The shop page then
        // renders its category tabs (General, Dungeon); the Dungeon tab is clicked once it is there, like a player would.
        const goToShop = () => {
            let f = gameHandler("handleGoToNavTarget"); let via = "handleGoToNavTarget";
            if (!f) { const h = gameHandlerLike(/^handleGoTo\w*Shop\w*$/i); if (h) { f = h.call; via = h.name; } }
            if (!f) { W.alert("The game's shop navigation was not found; open the shop yourself."); return false; }
            try { f("shop"); } catch (e) { warn("shop navigation failed", via, e); W.alert("The game's shop navigation failed; open the shop yourself."); return false; }
            // The game's tabs are MUI tab buttons whose label sits in a badge span, so the text may end in a count
            // ("My Listings0"). Match the name with any count stripped; prefer a tab inside the shop panel, since the
            // Marketplace has a Dungeon tab of its own.
            let tries = 0;
            const pick = () => {
                const tabs = [...document.querySelectorAll('[role="tab"]')].filter(el => !root.contains(el));
                const norm = el => el.textContent.replace(/\d+$/, "").trim();
                const named = tabs.filter(el => /^dungeon$/i.test(norm(el)));
                const tab = named.find(el => el.closest('[class*="Shop"]')) || (tries > 15 ? named[0] : null);
                if (tab) { if (tab.getAttribute("aria-selected") !== "true") tab.click(); return; }
                if (++tries < 40) setTimeout(pick, 100); else warn("shop Dungeon tab not found; tabs seen:", tabs.map(el => `${norm(el)} in ${(el.closest('[class*="Panel"]') || {}).className || "?"}`));
            };
            setTimeout(pick, 50);
            return true;
        };
        const goToAction = action => { const f = gameHandler("handleGoToAction"); if (f) { try { f(action); return true; } catch (e) { warn("action navigation failed", e); } } W.alert("The game's action navigation was not found; open the crafting page yourself."); return false; };
        let spriteUrl = null;
        function spriteBase() {
            if (spriteUrl) return spriteUrl;
            const use = [...document.querySelectorAll('use[href*="items_sprite"]')].find(u => !root || !root.contains(u)); if (!use) return null;
            try { const url = new URL(use.getAttribute("href"), document.baseURI); if (url.origin !== location.origin) return null; url.hash = ""; spriteUrl = url.href; } catch (_e) { return null; }
            return spriteUrl;
        }
        const spriteUrls = {};
        function spriteOf(sheet) {
            if (spriteUrls[sheet]) return spriteUrls[sheet];
            const use = [...document.querySelectorAll(`use[href*="${sheet}"]`)].find(u => !root || !root.contains(u)); if (!use) return null;
            try { const url = new URL(use.getAttribute("href"), document.baseURI); if (url.origin !== location.origin) return null; url.hash = ""; spriteUrls[sheet] = url.href; } catch (_e) { return null; }
            return spriteUrls[sheet];
        }
        const skillSpriteBase = () => spriteOf("skills_sprite");
        const abilityName = h => gameName("abilityNames", h, (ref.abilities[h] && ref.abilities[h].name) || h.split("/").pop().replace(/_/g, " ").replace(/^./, c => c.toUpperCase()));
        const abilityIcon = h => { const b = spriteOf("abilities_sprite"); return b ? `<svg class="mds-icon" aria-hidden="true"><use href="${b}#${h.split("/").pop()}"></use></svg>` : ""; };
        const skillName = h => gameName("skillNames", h, (ref.skills[h] && ref.skills[h].name) || h.split("/").pop().replace(/_/g, " ").replace(/^./, c => c.toUpperCase()));
        const skillIcon = h => { const b = skillSpriteBase(); return b ? `<svg class="mds-icon" aria-hidden="true"><use href="${b}#${h.split("/").pop()}"></use></svg>` : ""; };
        const icon = h => { const b = spriteBase(); return b && /^\/items\/[a-z0-9_]+$/.test(h) ? `<svg class="mds-icon" aria-hidden="true"><use href="${b}#${h.split("/").pop()}"></use></svg>` : ""; };
        const itIcon = h => icon(h) + it(h);
        const itemLink = h => (ref.items[h] && ref.items[h].tradable === false) || h === "/items/coin" ? itIcon(h) : `${icon(h)}<a href="#" class="mds-link" data-market="${esc(h)}" title="Open in the marketplace">${it(h)}</a>`;
        // Dungeon codes everywhere: Pirate Cove is D4, its chests "D4 Chest" and "D4 Refine", a run at tier 2 "T2D4".
        const dCode = zone => { const dg = ref.dungeons[zone]; return dg && dg.index ? `D${dg.index}` : null; };
        const zoneLabel = (zone, tier) => { const d = dCode(zone); return d ? `${tier != null ? `T${tier}` : ""}${d}` : `${esc(shortAction(zone || "?"))}${tier ? ` T${tier}` : ""}`; };
        const chestName = h => { const c = ref.chestItems[h]; const d = c && c.zone ? dCode(c.zone) : null; return d ? `${d} ${/refinement/.test(h) ? "Refine" : "Chest"}` : it(h); };
        const coinsOr = (v, dash = "–") => (v == null ? dash : fmtCoins(v));
        // Key crafting planner: the recipe at the game's artisan rate, what is owned, what to buy at ask, the cost per
        // key beside the key's own ask. A planning aid, not a record; nothing here is estimated beyond the recipe.
        const PLAN_KEY = PANEL_KEY + "-plan";
        // qty null = as many as the budget buys; budget null = follow the coins in the bag.
        let plan = { key: null, qty: null, budget: null, owned: true };
        let lastPlanWant = null; // the keys the plan shows, for the shopping list
        try { const v = JSON.parse(localStorage.getItem(PLAN_KEY) || "null"); if (v && typeof v === "object") plan = { key: v.key || null, qty: Number(v.qty) > 0 ? Math.floor(Number(v.qty)) : null, budget: Number(v.budget) >= 0 && v.budget !== null ? Math.floor(Number(v.budget)) : null, owned: v.owned !== false }; } catch (_e) { /* fine */ }
        const savePlan = () => { try { localStorage.setItem(PLAN_KEY, JSON.stringify(plan)); } catch (_e) { /* fine */ } };
        let lastPlanRows = null;
        function planRecipe(key) { for (const [action, r] of Object.entries(ref.keyActions)) if (r.outputs.some(o => o.item === key)) return { action, r }; return null; }
        // Open buy orders for a material (operator, 2026-11-23: placing an order locked coins, the budget that follows
        // the bag fell, and the plan shrank the other materials): what is still to arrive, the coins locked in it, and
        // what has filled but is not collected yet. Counted as bought, and the locked coins as part of the budget.
        function onOrder(item) {
            let qty = 0, locked = 0, unclaimed = 0;
            for (const l of state.listings.values()) {
                if (l.isSell || l.itemHrid !== item || l.level !== 0) continue;
                unclaimed += num(l.unclaimedItemCount);
                if (/cancel|filled|expired/i.test(String(l.status || ""))) continue;
                const left = Math.max(0, num(l.orderQuantity) - num(l.filledQuantity)); qty += left; locked += left * num(l.price);
            }
            return { qty, locked, unclaimed };
        }
        // The game's own buy window, opened as its Buy button opens it (handleShowPrefilledPostListing(newListing, isSell,
        // item, level, quantity, price, instant), read in the game's bundle 2026-11-23), with the plan's quantity in it:
        // an instant order at the best ask, or a new buy listing when nothing is on sale. Nothing is bought here; the
        // player confirms in the game's window.
        function marketPanelNode() {
            const rootEl = document.getElementById("root"); if (!rootEl) return null;
            let first = (rootEl._reactRootContainer && (rootEl._reactRootContainer.current || (rootEl._reactRootContainer._internalRoot && rootEl._reactRootContainer._internalRoot.current))) || null;
            if (!first) { const k = Object.keys(rootEl).find(x => x.startsWith("__reactContainer$")); if (k) first = rootEl[k]; }
            const pending = first ? [first] : [], seen = new Set();
            while (pending.length && seen.size < 8000) {
                const f = pending.pop(); if (!f || seen.has(f)) continue; seen.add(f);
                const node = f.stateNode; if (node && typeof node.handleShowPrefilledPostListing === "function") return node;
                if (f.child) pending.push(f.child); if (f.sibling) pending.push(f.sibling);
            }
            return null;
        }
        let buyTimer = null;
        function openBuy(item, qty) {
            if (!goToMarket(item)) return;
            if (!(qty > 0)) return;
            if (buyTimer) clearInterval(buyTimer);
            let tries = 0;
            buyTimer = setInterval(() => {
                tries++;
                let m = null; try { m = marketPanelNode(); } catch (_e) { m = null; }
                const books = m && m.state && m.state.marketItemOrderBooks;
                if (m && m.state.itemHrid === item && books && books.itemHrid === item) {
                    clearInterval(buyTimer); buyTimer = null;
                    try {
                        const ask = typeof m.getBestAskPrice === "function" ? num(m.getBestAskPrice(0)) : 0;
                        if (ask > 0) m.handleShowPrefilledPostListing(false, false, item, 0, qty, ask, true);
                        else m.handleShowPrefilledPostListing(true, false, item, 0, qty, typeof m.getDefaultPriceForLevel === "function" ? num(m.getDefaultPriceForLevel(0)) : num(askOf(item)), false);
                    } catch (e) { warn("the game's buy window could not be opened; the marketplace is on the item", e); }
                } else if (tries > 50) { clearInterval(buyTimer); buyTimer = null; }
            }, 100);
        }
        function renderPlan() {
            // 0.2.52 (operator, 2026-12-24: "instead of alphabetical, put the dungeons in tier order. IE D1, D2"): by the
            // dungeon the key belongs to, in the game's own order, entry key before chest key ("Let's keep entry key before
            // chest key").
            const dgOf = k => { for (const d of Object.values(ref.dungeons)) if (d.keyItem === k || d.chests.some(c => ref.chestItems[c] && ref.chestItems[c].key === k)) return (d.index || 99) * 2 + (d.keyItem === k ? 0 : 1); return 999; };
            const sel = els["mds-plan-key"]; const keys = [...ref.realKeys].filter(k => planRecipe(k)).sort((a, b) => dgOf(a) - dgOf(b) || it(a).localeCompare(it(b)));
            if (!keys.length) { sel.innerHTML = ""; els["mds-plan"].innerHTML = `<tr><td colspan="8" class="t">Key recipes come with the game data; log in first.</td></tr>`; els["mds-plan-sum"].textContent = ""; return; }
            if (!plan.key || !keys.includes(plan.key)) plan.key = keys.includes("/items/pirate_chest_key") ? "/items/pirate_chest_key" : keys[0];
            if ([...sel.options].map(o => o.value).join("|") !== keys.join("|")) sel.innerHTML = keys.map(k => `<option value="${esc(k)}">${it(k)}</option>`).join("");
            sel.value = plan.key; if (document.activeElement !== els["mds-plan-qty"]) els["mds-plan-qty"].value = plan.qty == null ? "" : String(plan.qty);
            const { action, r } = planRecipe(plan.key); const out = r.outputs.find(o => o.item === plan.key); const perCraft = out ? out.qty : 1;
            const art = artisanOf(action); const cut = art ? 1 - art.rate : 1;
            const none = { qty: 0, locked: 0, unclaimed: 0 }, ord = {};
            for (const i of r.inputs) if (i.item !== "/items/coin") ord[i.item] = onOrder(i.item);
            if (art && art.tea) ord[art.tea] = onOrder(art.tea);
            const lockedTotal = Object.values(ord).reduce((a, o) => a + o.locked, 0);
            // The bag's coins plus what is already locked in buy orders for these materials: an order placed for the
            // plan is part of what the plan spends, not money that left it.
            const budget = plan.budget != null ? plan.budget : coins() + lockedTotal;
            if (document.activeElement !== els["mds-plan-budget"]) els["mds-plan-budget"].value = String(Math.round(budget));
            els["mds-plan-owned"].checked = plan.owned;
            // What N keys take: each input at the recipe cut by artisan, the tea by craft time; what to buy is the need
            // beyond what is owned (or all of it, with owned materials not counted) at ask; coins are needed as they are.
            const rowsFor = keys => {
                const crafts = Math.ceil(keys / perCraft); const rows = []; let cost = lockedTotal; const unpriced = [];
                for (const i of r.inputs) {
                    const o = ord[i.item] || none, coming = o.qty + o.unclaimed;
                    const need = Math.ceil(i.qty * cut * crafts); const owned = i.item === "/items/coin" ? 0 : (plan.owned ? held(i.item, 0) : 0); const buy = Math.max(0, need - owned - coming);
                    const ask = i.item === "/items/coin" ? 1 : askOf(i.item); const c = ask != null ? buy * ask : null;
                    if (ask == null && buy > 0) unpriced.push(i.item); if (c != null) cost += c;
                    rows.push({ item: i.item, perKey: i.qty * cut / perCraft, need, owned: i.item === "/items/coin" ? coins() : held(i.item, 0), ordered: coming, buy, ask, cost: c });
                }
                if (art && art.tea) { const o = ord[art.tea] || none, coming = o.qty + o.unclaimed; const need = Math.ceil(crafts * (art.seconds || 10) / (art.teaSeconds || 300)); const owned = plan.owned ? held(art.tea, 0) : 0; const buy = Math.max(0, need - owned - coming); const ask = askOf(art.tea); const c = ask != null ? buy * ask : null; if (c != null) cost += c; rows.push({ item: art.tea, perKey: (art.seconds || 10) / (art.teaSeconds || 300) / perCraft, need, owned: held(art.tea, 0), ordered: coming, buy, ask, cost: c, tea: true }); }
                return { crafts, rows, cost, unpriced };
            };
            let want = plan.qty, mode = "wanted";
            if (want == null) {
                // Most keys the budget buys: cost is monotone in keys, so search.
                mode = "budget"; let lo = 0, hi = 100000;
                if (rowsFor(1).cost > budget || rowsFor(1).unpriced.length) hi = 0;
                while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); const t = rowsFor(mid); if (t.cost <= budget && !t.unpriced.length) lo = mid; else hi = mid - 1; }
                want = lo;
            }
            // 0.2.56 (operator, 2026-12-24: 500 wanted with 114 in the bag planned 500 crafts): keys already held count
            // toward Keys wanted, under the same box as owned materials. A budget plan asks for no number, so it has none.
            const have = mode === "wanted" && plan.owned ? Math.min(held(plan.key, 0), Math.max(want, 0)) : 0;
            const { crafts, rows, cost: total, unpriced } = rowsFor(Math.max(want - have, 0));
            lastPlanRows = rows;
            els["mds-plan"].innerHTML = rows.map(x => `<tr><td class="k">${itemLink(x.item)}${x.tea ? "<small>artisan tea, by craft time</small>" : ""}</td><td>${x.item === "/items/coin" ? fmtCoins(x.perKey) : x.perKey.toFixed(x.perKey >= 10 ? 1 : 3)}</td><td>${x.item === "/items/coin" ? fmtCoins(x.need) : fmtQ(x.need)}</td><td>${x.item === "/items/coin" ? fmtCoins(x.owned) : fmtQ(x.owned)}${x.ordered ? `<small translate="no">${esc(t("+{n} on order", { n: fmtQ(x.ordered) }))}</small>` : ""}</td><td>${x.buy > 0 ? (x.item === "/items/coin" ? fmtCoins(x.buy) : fmtQ(x.buy)) : "–"}</td><td>${x.item === "/items/coin" ? "–" : coinsOr(x.ask, "no ask")}</td><td>${x.buy > 0 && x.cost != null ? fmtCoins(x.cost) : "–"}</td><td class="mds-acts mds-acts-plan">${x.item !== "/items/coin" && x.buy > 0 && !(ref.items[x.item] && ref.items[x.item].tradable === false) ? `<button class="mds-act" data-act="buy" data-item="${esc(x.item)}" data-qty="${x.buy}" title="${esc(t("Opens the game's buy window with {n} filled in", { n: fmtQ(x.buy) }))}">Buy</button>` : (x.item !== "/items/coin" ? (x.ordered ? "<small>on order</small>" : "<small>enough owned</small>") : "")}</td></tr>`).join("");
            // Cost per key at ask (everything bought now) beside the key's own ask.
            let perKeyCost = 0, perKeyOk = true;
            for (const i of r.inputs) { const p = i.item === "/items/coin" ? 1 : askOf(i.item); if (p == null) { perKeyOk = false; break; } perKeyCost += p * i.qty * cut / perCraft; }
            if (perKeyOk && art && art.tea) { const tp = askOf(art.tea); if (tp != null) perKeyCost += tp * (art.seconds || 10) / (art.teaSeconds || 300) / perCraft; }
            const keyAsk = askOf(plan.key);
            const over = total - budget;
            const keyName = itemName(plan.key), craftsText = t(crafts === 1 ? "{n} craft" : "{n} crafts", { n: crafts.toLocaleString() });
            const unpricedText = unpriced.length ? " " + t("({items} unpriced)", { items: unpriced.map(itemName).join(", ") }) : "";
            const head = mode === "budget"
                ? (want > 0 ? t("A budget of {budget} buys {n} {key} ({crafts}) for {total}", { budget: fmtCoins(budget), n: want.toLocaleString(), key: keyName, crafts: craftsText, total: fmtCoins(total) }) : t("A budget of {budget} does not cover one {key}", { budget: fmtCoins(budget), key: keyName }) + unpricedText)
                : (have > 0 ? t("{n} {key}, {have} owned = {crafts}, {total} to buy", { n: want.toLocaleString(), have: have.toLocaleString(), key: keyName, crafts: craftsText, total: fmtCoins(total) }) : t("{n} {key} = {crafts}, {total} to buy", { n: want.toLocaleString(), key: keyName, crafts: craftsText, total: fmtCoins(total) })) + ", " + (over > 0 ? t("{over} over the budget of {budget}", { over: fmtCoins(over), budget: fmtCoins(budget) }) : t("within the budget of {budget}", { budget: fmtCoins(budget) })) + unpricedText;
            lastPlanWant = Math.max(want - have, 0);
            els["mds-plan-sum"].setAttribute("translate", "no");
            els["mds-plan-sum"].textContent = `${head}${lockedTotal > 0 ? " (" + t("{n} of it in buy orders", { n: fmtCoins(lockedTotal) }) + ")" : ""}, ${art ? t("artisan {pct}", { pct: (art.rate * 100).toFixed(1) + "%" }) : t("no artisan tea slotted")}. ${t("Crafting cost {cost} per key at ask", { cost: perKeyOk ? fmtCoins(perKeyCost) : "?" })}${keyAsk != null ? " " + t("against {ask} to buy a key", { ask: fmtCoins(keyAsk) }) + ` (${perKeyOk ? (perKeyCost < keyAsk ? t("crafting saves {n}", { n: fmtCoins(keyAsk - perKeyCost) }) : t("buying saves {n}", { n: fmtCoins(perKeyCost - keyAsk) })) : "?"})` : ""}.`;
        }
        function renderKeys() {
            const M = getMoney();
            renderPlan();
            const keyRows = Object.entries(M.keys).sort((a, b) => b[1].used - a[1].used);
            els["mds-keys"].innerHTML = keyRows.map(([h, k]) => `<tr><td class="k">${itIcon(h)}</td><td>${fmtQ(k.held)}</td><td>${fmtQ(k.crafted)}${k.craftedByLog ? `<small> loot log${k.craftedWatched !== k.crafted ? `, ${fmtQ(k.craftedWatched)} watched` : ""}</small>` : ""}</td><td>${k.bought ? `${fmtQ(k.bought)} @ ${fmtCoins(k.boughtAvg)}` : "–"}</td><td>${k.dropped || "–"}</td><td>${fmtQ(k.used)}${k.usedByLog ? `<small> loot log, one per chest${k.usedWatched !== k.used ? `, ${fmtQ(k.usedWatched)} watched` : ""}</small>` : ""}</td><td>${coinsOr(k.costPerKey, "?")}<small> ${esc(k.costBasis)}</small></td><td>${fmtCoins(k.usedCost)}${k.usedFallback ? `<small> ${k.usedFallback} at ${esc(k.fallbackBasis || "?")}</small>` : ""}</td><td>${fmtQ(k.baseline)}</td><td>${lifetimeCrafted(h) || "–"}<small>loot log</small></td></tr>`).join("") || `<tr><td colspan="10" class="t">No keys seen yet.</td></tr>`;
            const mats = Object.values(M.materials).sort((a, b) => (b.boughtCoins + b.consumedCost) - (a.boughtCoins + a.consumedCost));
            els["mds-mats"].innerHTML = mats.map(m => `<tr><td class="k">${itIcon(m.item)}</td><td class="t">${m.recipes.map(r => esc(shortAction(r))).join(", ")} ×${m.perCraft}</td><td>${m.bought ? fmtQ(m.bought) : "–"}</td><td>${m.bought ? fmtCoins(m.boughtCoins / m.bought) : "–"}</td><td>${m.bought ? fmtCoins(m.boughtCoins) : "–"}</td><td>${m.consumed ? `${fmtQ(m.consumed)} (${fmtCoins(m.consumedCost)})` : "–"}</td><td>${fmtQ(m.held)}${m.avg != null ? `<small> @ ${fmtCoins(m.avg)}</small>` : ""}</td><td>${m.baseline ? fmtQ(m.baseline) : "–"}</td></tr>`).join("") || `<tr><td colspan="8" class="t">No key recipes loaded yet.</td></tr>`;
            els["mds-keysnote"].textContent = "Cost per key = the average of the key crafts this record has seen (materials at their purchase price, plus the recipe's coins); until one is seen, the recipe at the materials' purchase prices (asks for materials never bought) with every input cut by the game's artisan rate (tea × Guzzling Pouch, as the game reports it) plus the tea's share of the craft time, and the key's own ask only when a material has no price at all. Keys held before the record began are priced the same way. Used at cost charges each live clear the exact lot it took; offline and older clears use the craft average. At start = held when the record began, priced at ask then.";
        }
        function renderLoot() {
            const M = getMoney();
            const lootRows = M.rows.filter(r => r.kind === "loot" || r.kind === "container");
            put(els["mds-loot"], lootRows.map(r => `<tr><td class="k">${itemLink(r.item)}${r.kind === "container" ? `<small> opened ${r.opened}</small>` : ""}</td><td>${fmtQ(r.gained)}${r.redeemed ? `<small> ${r.redeemed} redeemed</small>` : ""}</td><td>${r.sold ? fmtQ(r.sold) : "–"}</td><td>${r.sold ? `${fmtCoins(r.soldNet)}${r.soldTax || r.belowBid ? `<small> ${[r.soldTax ? `after ${fmtCoins(r.soldTax)} tax` : "", r.belowBid ? `${fmtCoins(Math.abs(r.belowBid))} ${r.belowBid > 0 ? "below" : "above"} the bid at open` : ""].filter(Boolean).join(", ")}</small>` : ""}` : "–"}</td><td>${fmtQ(r.held)}</td><td>${r.holdover ? fmtQ(r.holdover) : "–"}</td><td>${r.listed || "–"}</td><td>${r.kept || "–"}</td><td>${coinsOr(r.heldValue, "no bid")}</td><td class="mds-acts">${r.bag > 0 && !(ref.items[r.item] && ref.items[r.item].tradable === false) ? `<button class="mds-act" data-act="market" data-item="${esc(r.item)}" title="Open this item in the marketplace">Sell</button>` : ""}${r.bag > 0 || r.kept > 0 ? `<button class="mds-act" data-act="keep" data-item="${esc(r.item)}" data-kept="${r.kept}">Keep…</button>` : ""}</td></tr>`).join("") || `<tr><td colspan="10" class="t">No loot opened yet.</td></tr>`);
            const tok = Object.entries(M.tokens);
            put(els["mds-tokens"], tok.map(([h, t]) => `<tr><td class="k">${itIcon(h)}</td><td>${fmtQ(t.gained)}</td><td>${t.redeemed ? fmtQ(t.redeemed) : "–"}</td><td>${Object.entries(t.received).map(([i, q]) => `${q} ${it(i)}`).join(", ") || "–"}</td><td>${fmtQ(t.held)}</td><td>${t.holdover ? fmtQ(t.holdover) : "–"}</td><td>${t.perToken != null ? `${fmtCoins(t.perToken)}<small> via ${esc(it(t.via))}, ${fmtQ(t.viaTokens)} tokens</small>` : "<small>no shop item with a bid</small>"}</td><td>${t.heldValue != null ? `${fmtCoins(t.heldValue)}${t.holdover ? `<small> + holdover ${fmtCoins(t.holdoverValue)}</small>` : ""}` : "–"}</td><td class="mds-acts">${t.bag > 0 ? `<button class="mds-act" data-act="shop" data-item="${esc(h)}" title="Open the game's shop">Shop</button>` : ""}</td></tr>`).join("") || `<tr><td colspan="9" class="t">No tokens yet.</td></tr>`);
            const sup = [];
            for (const [h, k] of Object.entries(M.keys)) if (k.held > 0 || k.used > 0) sup.push({ item: h, kind: "key", held: k.held, cost: k.costPerKey, used: `${k.used} used` });
            for (const [h, c] of Object.entries(M.consumables)) if (c.held > 0 || c.used > 0) sup.push({ item: h, kind: "consumable", held: c.held, cost: c.avg, used: `${c.used} used${c.offline ? ` (${c.offline} offline)` : ""}${c.unknown ? ` · ${c.unknown} unpriced` : ""}` });
            for (const m of Object.values(M.materials)) if (m.held > 0) sup.push({ item: m.item, kind: "key material", held: m.held, cost: m.avg, used: m.consumed ? `${m.consumed} in crafts` : "–" });
            for (const k of M.kept) sup.push({ item: k.item, kind: "kept loot", held: k.qty, cost: k.bidNow, used: `${k.held} in the bag` });
            sup.sort((a, b) => (b.held * (b.cost || 0)) - (a.held * (a.cost || 0)));
            put(els["mds-supplies"], sup.map(r => `<tr><td class="k">${itIcon(r.item)}</td><td class="t">${r.kind}</td><td>${fmtQ(r.held)}</td><td>${coinsOr(r.cost, "?")}</td><td>${r.cost != null ? fmtCoins(r.held * r.cost) : "?"}</td><td class="t">${r.used}</td></tr>`).join("") || `<tr><td colspan="6" class="t">Nothing on hand.</td></tr>`);
            const miss = M.rows.filter(r => r.missing > 0 && (r.kind === "loot" || r.kind === "container"));
            put(els["mds-missing"], miss.map(r => {
                const status = r.acceptedQty >= r.missing ? `accepted ${fmtQ(r.acceptedQty)}` : r.review ? (r.bidNow == null ? "review: no bid now" : `review: bid moved ${Math.round(r.drift * 100)}%`) : "valued at bid now";
                const act = r.remaining > 0 && r.netBid != null ? `<button class="mds-act" data-act="accept" data-item="${esc(r.item)}" data-qty="${r.remaining}" data-unit="${r.netBid}" data-bid="${r.bidNow}" data-open="${r.bidAtOpen || ""}" data-tax="${M.tax.rate}">Accept ${fmtCoins(r.remaining * r.netBid)}</button>` : "";
                return `<tr class="${r.review ? "review" : ""}"><td class="k">${itemLink(r.item)}</td><td>${fmtQ(r.missing)}${r.acceptedQty ? `<small> ${r.acceptedQty} accepted</small>` : ""}</td><td>${coinsOr(r.bidAtOpen)}</td><td>${coinsOr(r.bidNow, "none")}</td><td>${fmtCoins(r.missingValue)}</td><td class="t">${status}</td><td>${act}</td></tr>`;
            }).join("") || `<tr><td colspan="7" class="t">Everything gained is sold, held, listed or kept.</td></tr>`);
            els["mds-lootnote"].textContent = `Loot = what this record saw come out of a chest or a token redemption. Sold net is after tax; below or above the bid at open compares each sale with the item's average bid when it came out of a chest or a redemption. Held = in the bag now; Listed = on your sell orders. No longer held = gained − sold − opened − held − listed − kept, valued at the current bid less ${(M.tax.rate * 100).toFixed(1)}% tax; a bid that moved more than 50% since opening (or no bid) is marked for review and left out of the totals until accepted. Accepting freezes that value as a recorded event.`;
        }
        // Chests held before the record began (the baseline stock), shown as their own block.
        const holdover = () => { const base = state.timeline.find(e => e.kind === "baseline"); const rows = ((base && base.chests) || []).filter(c => c.qty > 0); return { rows, total: rows.reduce((a, c) => a + c.qty, 0) }; };
        const lifetimeCrafted = key => [...state.lootLog.values()].filter(e => ref.keyActions[e.action] && ref.keyActions[e.action].outputs.some(o => o.item === key)).reduce((s, e) => s + (e.drops[key] || e.count), 0);
        // The review list: review events not yet dismissed, plus the loot rows whose value needs a decision.
        function renderReview() {
            const done = new Set(Array.isArray(state.meta.reviewDone) ? state.meta.reviewDone : []);
            const M = getMoney();
            const craftById = new Map(state.timeline.filter(e => e.kind === "craft").map(e => [e.id, e]));
            const settled = e => { if (e.reason !== "key craft used materials with no recorded purchase price") return false; const c = craftById.get(e.craftId); const outs = c ? (c.outputs || []) : []; return outs.length > 0 && outs.every(o => M.keys[o.item] && M.keys[o.item].costPerKey != null); };
            const evs = state.timeline.filter(e => e.kind === "review" && !done.has(e.id) && !settled(e)).slice(-100).reverse(); const lootReview = M.rows.filter(r => r.review);
            const detail = e => { const o = {}; for (const [k, v] of Object.entries(e)) if (!["id", "kind", "at", "clock", "src", "v", "reason", "fromRecord"].includes(k)) o[k] = v; const t = JSON.stringify(o); return t.length > 160 ? t.slice(0, 157) + "…" : t; };
            const rows = [];
            if (lootReview.length) rows.push(`<tr><td class="t">now</td><td>${lootReview.length} loot item${lootReview.length === 1 ? "" : "s"} no longer held with a bid that moved more than 50% since the open: value ${lootReview.length === 1 ? "it" : "them"} on the Loot tab</td><td class="d">${lootReview.map(r => itIcon(r.item) + " ×" + fmtQ(r.remaining)).join(", ")}</td><td></td></tr>`);
            for (const e of evs) rows.push(`<tr><td class="t">${fmtTime(e.at)}</td><td>${esc(e.reason || "")}${e.fromRecord ? ` <small>from ${esc(String(e.fromRecord))}</small>` : ""}</td><td class="d"><code title="${esc(JSON.stringify(e))}">${esc(detail(e))}</code></td><td><button class="mds-act" data-dismiss="${esc(e.id)}" title="Hide this item">Done</button></td></tr>`);
            put(els["mds-review"], rows.join("") || `<tr><td colspan="4" class="t">Nothing to review.</td></tr>`);
        }
        function renderXp() {
            const now = serverNow(); const S = xpSummary(now);
            if (!S) { els["mds-xpcards"].innerHTML = ""; els["mds-xp-skills"].innerHTML = `<tr><td colspan="5" class="t">Waiting for the game's skill totals.</td></tr>`; els["mds-xp-days"].innerHTML = ""; return; }
            const cards = [
                card("XP since record", fmtCoins(S.total), [`Since ${fmtTime(S.startAt)}`, S.today ? `Today ${fmtCoins(S.today.total)}` : "", S.basis && /Loot & XP Log/.test(S.basis) ? `Start: ${esc(S.basis)}` : ""]),
                card("XP / h", S.perHour != null ? fmtCoins(S.perHour) : "–", ["Over active time", S.today && S.today.activeMs > 0 ? `Today ${fmtCoins(S.today.total / (S.today.activeMs / 3600e3))}` : ""]),
                card("Active time", fmtHm(S.activeMs), [S.offlineMs ? `Offline ${fmtHm(S.offlineMs)}` : "", S.today ? `Today ${fmtHm(S.today.activeMs)}` : ""]),
            ];
            els["mds-xpcards"].innerHTML = sortCards("xpcards", cards).join("");
            const skills = Object.entries(S.since).sort((a, b) => b[1] - a[1]);
            els["mds-xp-skills"].innerHTML = skills.map(([h, v]) => `<tr><td class="k">${skillIcon(h)}${esc(skillName(h))}</td><td>${fmtCoins(v)}</td><td>${S.today && S.today.bySkill[h] ? fmtCoins(S.today.bySkill[h]) : "–"}</td><td>${S.activeMs > 0 ? fmtCoins(v / (S.activeMs / 3600e3)) : "–"}</td><td>${pct(v, S.total)}</td></tr>`).join("") || `<tr><td colspan="5" class="t">No XP since the record began.</td></tr>`;
            // Abilities that gained since the record, with the books the next level takes and their price at ask.
            const abRows = S.abilities.filter(a => a.since > 0).map(a => { const toNext = toNextLevel(a.xp, a.level); const book = ref.books[a.hrid] || null; const need = book && toNext != null ? Math.ceil(toNext / book.xp) : null; const ask = book ? askOf(book.item) : null; return { ...a, need, price: need != null && ask != null ? need * ask : null }; }).sort((x, y) => y.since - x.since);
            const abTotal = abRows.reduce((t, a) => t + a.since, 0);
            const fmtAb = v => Math.abs(v) < 1000 ? (Math.round(v * 10) / 10).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : fmtCoins(v);
            els["mds-xp-abilities"].innerHTML = abRows.map(a => `<tr><td class="k">${abilityIcon(a.hrid)}${esc(abilityName(a.hrid))}</td><td>${a.level != null ? a.level : "–"}</td><td>${fmtAb(a.since)}</td><td>${S.activeMs > 0 ? fmtAb(a.since / (S.activeMs / 3600e3)) : "–"}</td><td>${pct(a.since, abTotal)}</td><td>${a.need != null ? fmtQ(a.need) : "–"}</td><td>${a.price != null ? fmtCoins(a.price) : a.need != null ? "<small>no ask</small>" : "–"}</td></tr>`).join("") || `<tr><td colspan="7" class="t">${S.abilStartAt ? `No ability XP since ${fmtTime(S.abilStartAt)}.` : "Waiting for the game's ability totals."}</td></tr>`;
            if (S.abilStartAt && S.startAt && S.abilStartAt - S.startAt > 60e3) els["mds-xp-abilities"].insertAdjacentHTML("beforeend", `<tr><td colspan="7" class="t">Ability XP counted since ${fmtTime(S.abilStartAt)}, when this build first saw the abilities; the Loot &amp; XP Log has no ability XP to back that to the record start.</td></tr>`);
            const skillList = by => Object.entries(by || {}).sort((a, b) => b[1] - a[1]).map(([h, v]) => `${fmtCoins(v)} ${esc(skillName(h))}`).join(", ") || "–";
            els["mds-xp-days"].innerHTML = S.days.map(d => `<tr><td class="t">${fmtDate(Date.parse(d.day + "T12:00:00Z"))}</td><td>${fmtCoins(d.total)}</td><td>${fmtHm(d.activeMs)}${d.offlineMs ? `<small> ${fmtHm(d.offlineMs)} offline</small>` : ""}</td><td>${d.activeMs > 0 ? fmtCoins(d.total / (d.activeMs / 3600e3)) : "–"}</td><td class="d">${skillList(d.bySkill)}</td></tr>`).join("") || `<tr><td colspan="5" class="t">No days yet.</td></tr>`;
        }
        function renderLifetime() {
            const all = [...state.lootLog.values()];
            const endOf = e => isRunning(e) ? serverNow() : e.end;
            const groups = {};
            for (const e of all) {
                if (!(ref.dungeons[e.action] || /\/combat\//.test(e.action))) continue;
                const k = `${e.action}|${e.tier}`; const g = groups[k] || (groups[k] = { action: e.action, tier: e.tier, n: 0, clears: 0, chests: {}, ms: 0, xp: {}, from: e.start, to: endOf(e) });
                g.n++; g.clears += e.count; g.ms += Math.max(0, endOf(e) - e.start); g.from = Math.min(g.from, e.start); g.to = Math.max(g.to, endOf(e));
                for (const [h, q] of Object.entries(e.drops)) if (ref.chestItems[h.split("::")[0]]) g.chests[h.split("::")[0]] = (g.chests[h.split("::")[0]] || 0) + q;
                for (const [sk, v] of Object.entries(e.xp)) g.xp[sk] = (g.xp[sk] || 0) + v;
            }
            const xpSumAll = x => Object.values(x || {}).reduce((s, v) => s + v, 0);
            const rows = Object.values(groups).sort((a, b) => b.to - a.to);
            els["mds-life-dungeons"].innerHTML = rows.map(g => `<tr><td class="k"><span title="${esc((ref.dungeons[g.action] || {}).name || shortAction(g.action))}">${zoneLabel(g.action, g.tier || null)}</span></td><td>${g.n}</td><td>${fmtQ(g.clears)}</td><td class="d">${Object.entries(g.chests).map(([h, q]) => `${fmtQ(q)} ${/refinement/.test(h) ? "Refine" : "Chest"}`).join(", ") || "–"}</td><td>${fmtHm(g.ms)}</td><td>${g.clears ? fmtDur(g.ms / g.clears) : "–"}</td><td class="d">${Object.entries(g.xp).sort((a, b) => b[1] - a[1]).map(([sk, v]) => `${fmtCoins(v)} ${esc(sk.split("/").pop())}`).join(", ") || "–"}</td><td>${g.ms > 0 ? fmtCoins(xpSumAll(g.xp) / (g.ms / 3600e3)) : "–"}</td><td class="t">${fmtDate(g.from)}</td><td class="t">${fmtDate(g.to)}</td></tr>`).join("") || `<tr><td colspan="10" class="t">No sessions yet: open the game's Loot &amp; XP Log once.</td></tr>`;
            // Key crafts, with what this PC's Toolasha history shows bought of the recipe's materials (a partial view
            // when another PC bought some of them).
            const craftGroups = {};
            for (const e of all) { const r = ref.keyActions[e.action]; if (!r) continue; const key = (r.outputs[0] || {}).item; if (!key) continue; const g = craftGroups[key] || (craftGroups[key] = { key, action: e.action, n: 0, crafted: 0, essence: 0, from: e.start, to: e.end }); g.n++; g.crafted += e.drops[key] || e.count; g.essence += Object.entries(e.drops).filter(([h]) => /essence/.test(h)).reduce((s, [, q]) => s + q, 0); g.from = Math.min(g.from, e.start); g.to = Math.max(g.to, e.end); }
            const buys = marketHistoryRows().filter(l => !l.isSell);
            const devices = new Set(marketHistoryRows().map(l => String(l.src || "").split("+")).flat().filter(Boolean)).size;
            els["mds-life-keys"].innerHTML = Object.values(craftGroups).sort((a, b) => b.to - a.to).map(g => {
                // Prices from this PC's buys (an average paid is a price, whatever share of the quantity was bought here),
                // quantities from the recipe at the current artisan rate: the history has no consumption per craft.
                const art = artisanOf(g.action); const cut = art ? 1 - art.rate : 1;
                const recipe = ref.keyActions[g.action];
                const mats = recipe.inputs.filter(i => i.item !== "/items/coin").map(i => { const b = buys.filter(l => l.item === i.item); const qty = b.reduce((s, l) => s + l.qty, 0), coins = b.reduce((s, l) => s + l.qty * l.price, 0); const paid = qty ? coins / qty : null; const price = paid != null ? paid : askOf(i.item); return { item: i.item, qty, coins, paid, price, perKey: i.qty * cut, needed: g.crafted * i.qty * cut }; });
                const coinsIn = ((recipe.inputs.find(i => i.item === "/items/coin") || {}).qty || 0) * cut;
                const priced = mats.every(m => m.price != null);
                // Lifetime keys are priced at the recipe cut by the game's own artisan rate: that rate is the expected
                // consumption of every key ever crafted (the game shows it as "0.9" of each fragment), where the few
                // crafts this record has watched are a sample of it (2026-11-01: three chest-key crafts happened to
                // spare one fragment each, 3.00 against an expected 3.54, and the measured figure understated the
                // lifetime cost by 15%). The record's own keys still carry what their crafts really consumed.
                let cost = null, basis = "";
                if (priced) {
                    cost = mats.reduce((s, m) => s + m.price * m.perKey, 0) + coinsIn;
                    if (art && art.tea) { const tp = ledgerAvg(art.tea) != null ? ledgerAvg(art.tea) : askOf(art.tea); if (tp != null) cost += tp * art.seconds / art.teaSeconds; }
                    const asksN = mats.filter(m => m.paid == null && m.price != null).length;
                    const units = mats.reduce((s, m) => s + m.perKey, 0);
                    basis = `recipe at the game's artisan rate${art ? ` (${(art.rate * 100).toFixed(1)}%: ${units.toFixed(2)} materials per key)` : " (no artisan)"} at your average paid price${asksN ? ` (${asksN} at ask)` : ""}${art && art.tea ? " + tea" : ""}`;
                }
                const asks = 0;
                const coverage = mats.reduce((s, m) => s + m.needed, 0) > 0 ? mats.reduce((s, m) => s + Math.min(m.qty, m.needed), 0) / mats.reduce((s, m) => s + m.needed, 0) : 0;
                return `<tr><td class="k">${itIcon(g.key)}</td><td>${g.n}</td><td>${fmtQ(g.crafted)}</td><td>${g.essence || "–"}</td><td class="t">${fmtDate(g.from)}</td><td class="t">${fmtDate(g.to)}</td><td class="d">${mats.map(m => `${fmtQ(m.qty)} ${it(m.item)}${m.paid != null ? ` @ ${fmtCoins(m.paid)}` : " (none here)"}`).join(", ")}<small>${Math.round(coverage * 100)}% of what these crafts consumed is in the merged history (${devices} source${devices === 1 ? "" : "s"})</small></td><td>${cost != null ? `${fmtCoins(cost)}<small>${esc(basis)}</small>` : "–"}</td></tr>`;
            }).join("") || `<tr><td colspan="8" class="t">No key crafts in the log yet.</td></tr>`;
            {
                // Per combat skill: each session counts for the skill it trained, the combat skill with the most XP in it,
                // with the session's time and that skill's XP; XP/h over that time (the action's running time, offline
                // included), and the dungeon where its rate was best. Time spent levelling another skill never dilutes
                // a rate (2026-11-01: Magic's T2D4 rate had been dragged under a short Infernal Abyss stint by Attack
                // sessions in which Magic picked up a little XP).
                const per = {};
                for (const e of all) {
                    if (!(ref.dungeons[e.action] || /\/combat\//.test(e.action))) continue;
                    const ms = Math.max(0, endOf(e) - e.start); if (!(ms > 0)) continue;
                    let top = null, topXp = 0;
                    for (const [sk, v] of Object.entries(e.xp || {})) { if (!(v > 0) || sk === "/skills/total_level" || (ref.skills[sk] && !ref.skills[sk].combat)) continue; if (v > topXp) { top = sk; topXp = v; } }
                    if (!top) continue;
                    const p = per[top] || (per[top] = { skill: top, n: 0, ms: 0, xp: 0, from: e.start, to: endOf(e), by: {} });
                    p.n++; p.ms += ms; p.xp += topXp; p.from = Math.min(p.from, e.start); p.to = Math.max(p.to, endOf(e));
                    const k = `${e.action}|${e.tier}`; const b = p.by[k] || (p.by[k] = { action: e.action, tier: e.tier, ms: 0, xp: 0 }); b.ms += ms; b.xp += topXp;
                }
                const rows = Object.values(per).sort((a, b) => b.xp - a.xp);
                els["mds-life-skills"].innerHTML = rows.map(p => {
                    const best = Object.values(p.by).filter(b => b.ms >= 3600e3).sort((a, b) => b.xp / b.ms - a.xp / a.ms)[0] || null;
                    return `<tr><td class="k">${skillIcon(p.skill)}${esc(skillName(p.skill))}</td><td>${p.n}</td><td>${fmtHm(p.ms)}</td><td>${fmtCoins(p.xp)}</td><td>${fmtCoins(p.xp / (p.ms / 3600e3))}</td><td class="d">${best ? `${fmtCoins(best.xp / (best.ms / 3600e3))} in ${zoneLabel(best.action, best.tier || null)}<small> ${fmtHm(best.ms)}</small>` : "–"}</td><td class="t">${fmtDate(p.from)}</td><td class="t">${fmtDate(p.to)}</td></tr>`;
                }).join("") || `<tr><td colspan="8" class="t">No combat sessions in the log yet: open the game's Loot &amp; XP Log once.</td></tr>`;
            }
            els["mds-lifenote"].setAttribute("translate", "no");
            els["mds-lifenote"].textContent = `${t("The game's own log (server-side, complete across devices), merged with Toolasha's saved copy: {n} sessions", { n: all.length })}${all.length ? " " + t("from {date}", { date: fmtDate(Math.min(...all.map(e => e.start))) }) : ""}. ${t("Time in sessions is the log's start-to-end, so XP / h is per hour of the action running, offline included. Market history is per device, merged here by listing id from this PC's Toolasha store and any file merged on the Data tab ({n} listings); the cost per key takes the average paid price in that history (a price holds whatever share was bought on one PC) with recipe quantities at your current artisan rate, since the log has no consumption per craft; no lifetime income is shown until the records from both PCs are merged (import, milestone 5).", { n: state.marketHistory.size })}`;
        }
        // 0.2.75: what each wave of a dungeon has held, from the "spawns" events (one a run, read when the tab is first
        // opened). Two PCs online write the same run once each: the same dungeon and battle id within two minutes is one run.
        let enemyPick = "", enemyKey = "";
        function renderEnemies() {
            const body = els["mds-enemies"], note = els["mds-enemynote"], sel = els["mds-enemy-pick"]; if (!body) return;
            if (!spawnStats.loaded) { loadSpawns(() => touch()); if (!body.innerHTML) note.textContent = t("Reading the record…"); return; }
            const here = currentDungeonZone(), key = [spawnStats.rev, enemyPick, here, uiLang()].join("|"); if (key === enemyKey) return; enemyKey = key;
            const kept = [], lastOf = new Map();
            for (const ev of spawnStats.runs.slice().sort((a, b) => num(a.at) - num(b.at))) { const k = ev.zone + "|" + ev.battleId, p = lastOf.get(k); if (p && Math.abs(num(ev.at) - num(p.at)) < 120000) { if (String(ev.w || "").length > String(p.w || "").length) { kept[kept.indexOf(p)] = ev; lastOf.set(k, ev); } continue; } kept.push(ev); lastOf.set(k, ev); }
            const live = spawnLive(); if (live) kept.push(live); // the run in progress counts as it goes
            const zones = [...new Set(kept.map(e => e.zone))].filter(z => ref.dungeons[z]).sort((a, b) => ref.dungeons[a].sortIndex - ref.dungeons[b].sortIndex);
            const zone = zones.includes(enemyPick) ? enemyPick : zones.includes(here) ? here : kept.length ? kept[kept.length - 1].zone : null;
            const opts = zones.map(z => `<option value="${esc(z)}"${z === zone ? " selected" : ""}>${esc(gameName("actionNames", z, ref.dungeons[z].name))}</option>`).join("");
            if (sel.dataset.opts !== opts) { sel.innerHTML = opts; sel.dataset.opts = opts; sel.setAttribute("translate", "no"); }
            const dg = zone && ref.dungeons[zone], sp = dg && dg.spawn;
            if (!dg || !sp) { body.innerHTML = ""; note.textContent = t("No dungeon run recorded yet. Each run's waves are kept from version 0.2.75 on."); return; }
            const ownOf = w => { if (sp.fixed[w]) return { set: new Set(sp.fixed[w]), idx: 0, fixed: true }; const idx = Math.max(0, sp.keys.filter(k => w > k).length - 1); return { set: new Set(sp.own[sp.keys[idx]] || []), idx, fixed: false }; };
            const earlier = (w, idx) => new Set(sp.keys.slice(0, idx).flatMap(k => sp.own[k] || []));
            const by = new Map(), ver = new Map(); const runs = kept.filter(e => e.zone === zone);
            for (const ev of runs) {
                const v = ver.get(ev.gv || "?") || { past: 0, mixed: 0, runs: 0 }; v.runs++; ver.set(ev.gv || "?", v);
                for (const [w, mons] of Object.entries(spawnWaves(ev))) {
                    const x = by.get(w) || { w: Number(w), n: 0, c: {}, mixed: 0 }; x.n++; for (const m of mons) x.c[m] = (x.c[m] || 0) + 1;
                    const own = ownOf(Number(w)); if (!own.fixed && own.idx > 0) { v.past++; const low = earlier(Number(w), own.idx); if (mons.some(m => !own.set.has(m) && low.has(m))) { x.mixed++; v.mixed++; } }
                    by.set(w, x);
                }
            }
            const name = m => gameName("monsterNames", "/monsters/" + m, (ref.monsterNames && ref.monsterNames["/monsters/" + m]) || m);
            body.innerHTML = [...by.values()].sort((a, b) => a.w - b.w).map(x => { const own = ownOf(x.w);
                const mons = Object.entries(x.c).sort((a, b) => b[1] - a[1]).map(([m, c]) => `<span${own.set.has(m) ? "" : ` style="color:#f0a830;font-weight:600" title="${esc(t("Not in this wave's own spawn table"))}"`}>${fmtInt(c)} ${monsterIcon("/monsters/" + m)}${esc(name(m))}</span>`).join(" · ");
                return `<tr><td>${x.w}</td><td>${fmtInt(x.n)}</td><td class="t" translate="no" style="white-space:normal">${mons}</td><td>${own.fixed || own.idx === 0 ? "–" : `${fmtInt(x.mixed)} (${(100 * x.mixed / x.n).toFixed(1)}%)`}</td></tr>`; }).join("");
            const since = runs.length ? Math.min(...runs.map(e => num(e.at))) : 0;
            note.setAttribute("translate", "no");
            note.textContent = [t("{place}: {n} runs since {date}.", { place: gameName("actionNames", zone, dg.name), n: fmtInt(runs.length), date: fmtTime(since) }),
                ...[...ver.entries()].filter(([, v]) => v.past > 0).map(([g, v]) => t("Game {version}: {a} of {b} waves past the first stretch held a monster from an earlier table ({p}%).", { version: g, a: fmtInt(v.mixed), b: fmtInt(v.past), p: (100 * v.mixed / v.past).toFixed(1) }))].join(" ");
            const pane = body.closest(".mds-pane"); if (pane) localize(pane);
        }
        function renderChests() {
            const M = getMoney();
            const otherCard = M.loot.other.opened ? [card("Other boxes (not dungeon loot)", M.loot.other.opened, `${Object.entries(M.loot.other.kinds).map(([h, q]) => `${q} ${it(h)}`).join(" · ")} · value at bid ${fmtCoins(M.loot.other.value)}${M.loot.other.coins ? ` · coins ${fmtCoins(M.loot.other.coins)}` : ""} · kept out of the loot and the net`)] : [];
            const cards = otherCard.concat(Object.entries(M.chests).sort((a, b) => b[1].opened - a[1].opened).map(([h, c]) => card(icon(h) + chestName(h), c.opened, `value at bid ${fmtCoins(c.value)}${c.tokenValue ? ` (tokens ${fmtCoins(c.tokenValue)})` : ""}${c.coins ? ` · coins ${fmtCoins(c.coins)}` : ""}${c.keyItem ? ` · keys ${fmtCoins(c.keyCost)}` : ""}${Object.keys(c.counted).length ? ` · ${Object.entries(c.counted).map(([i, q]) => `${q} ${it(i)}`).join(", ")} counted` : ""}`)));
            const bag = Object.keys(ref.chestItems).map(h => [h, held(h, 0)]).filter(([, q]) => q > 0);
            els["mds-chestcards"].innerHTML = sortCards("chestcards", [...cards, ...(bag.length ? [card("In the bag now", bag.reduce((a, [, q]) => a + q, 0), bag.map(([h, q]) => `${q} ${it(h)}`).join(" · "))] : [])]).join("");
            const tokenRate = (ev, g) => (M.loot.tokenRates[ev.id] && M.loot.tokenRates[ev.id][g.item]) || 0;
            const opens = state.timeline.filter(e => e.kind === "open" && e.at >= (state.meta.recordStart || 0)).slice(-300).reverse();
            els["mds-chests"].innerHTML = opens.map(ev => `<tr class="${M.loot.otherIds.has(ev.id) ? "cancelled" : ""}"><td class="t">${fmtTime(ev.at)}</td><td class="k">${itIcon(ev.chest)}${M.loot.otherIds.has(ev.id) ? "<small>not dungeon loot</small>" : ""}</td><td>${ev.count}</td><td class="d">${(ev.gains || []).map(g => `${g.qty} ${it(g.item)}${(g.counted || isCounted(g.item)) ? " (counted)" : tokenRate(ev, g) ? ` (${fmtCoins(tokenRate(ev, g))} each)` : (g.item !== "/items/coin" && !g.bid) ? " (no bid)" : ""}`).join(", ")}</td><td>${fmtCoins((ev.gains || []).filter(g => g.item !== "/items/coin" && !g.counted && !isCounted(g.item)).reduce((s, g) => s + (g.bid ? g.bid * g.qty : tokenRate(ev, g) * g.qty), 0))}</td><td>${ev.coinsGained ? fmtCoins(ev.coinsGained) : "–"}</td><td>${ev.keyCost && ev.keyCost.unitCost != null ? `${fmtCoins(ev.keyCost.unitCost * ev.count)}<small> ${esc(ev.keyCost.basis || "")}</small>` : "–"}</td></tr>`).join("") || `<tr><td colspan="7" class="t">No chest opened yet.</td></tr>`;
            els["mds-chestsnote"].textContent = "Newest first. Value at bid = each item's highest bid when the chest was opened; a dungeon token is worth the best bid per token among the shop items it buys (an opening from before 0.1.2 takes those bids from the nearest opening that recorded them); counted items (cowbells) and unpriced items carry no value. Key cost = the chest key's lot cost; a basis of ask means the key was held before the record began.";
        }
        // Sessions the game logged (dungeons and key crafts), newest first, beside what this record counted in the
        // same span: clears from the runs, chests from the clears plus offline blocks inside it.
        const sessionsOf = () => [...state.lootLog.values()].filter(e => ref.dungeons[e.action] || ref.keyActions[e.action] || /\/combat\//.test(e.action)).sort((a, b) => b.start - a.start);
        // The game stamps a running session's end with the time of the read. Entries saved before read times were kept
        // fall back to the latest end among game-sent entries, which is the time of the last read.
        let lastReadCache = { rev: -1, at: 0 };
        const lastGameRead = () => { if (lastReadCache.rev !== state.lootLogRev) { let m = 0; for (const x of state.lootLog.values()) if (/game/.test(String(x.source || "")) && x.end > m) m = x.end; lastReadCache = { rev: state.lootLogRev, at: m }; } return lastReadCache.at; };
        // Only the newest session can still be running (2026-12-26): a character has one action at a time, so a session
        // with a later one after it has ended, even when its last read caught it mid-run and the game's log has since
        // dropped it. Without this a Pirate Cove T2 session last read on 22 December counted as running four days on,
        // and lent its tier to every later run the chat ledger rebuilt.
        let lastStartCache = { rev: -1, at: 0 };
        const lastSessionStart = () => { if (lastStartCache.rev !== state.lootLogRev) { let m = 0; for (const x of state.lootLog.values()) if (x.start > m) m = x.start; lastStartCache = { rev: state.lootLogRev, at: m }; } return lastStartCache.at; };
        const isRunning = e => e.start >= lastSessionStart() && (e.readAt ? Math.abs(e.end - e.readAt) < 15e3 : Math.abs(e.end - lastGameRead()) < 15e3);
        // The tier of a run that carries none (one the chat ledger rebuilt): that of the game's Loot & XP Log session of
        // the same dungeon over its start.
        const sessionTier = (t, zone) => { for (const x of state.lootLog.values()) if (ref.dungeons[x.action] && (!zone || x.action === zone) && x.tier != null && x.start <= t && t <= (isRunning(x) ? serverNow() : x.end) + 5000) return x.tier; return null; };
        const chestDrops = drops => Object.entries(drops || {}).filter(([h]) => ref.chestItems[h.split("::")[0]]).reduce((s, [, q]) => s + q, 0);
        function recordInSpan(d, e) {
            if (e.end <= d.summary.windowStart) return null;
            if (e.first && e.first.at >= d.summary.windowStart) {
                // Exact: both sides counted from the moment the game's log was first read for this session.
                const runs = d.runs.filter(r => r.result === "clear" && r.endAt != null && r.endAt >= e.first.at);
                return { sinceRead: e.first.at, gameClears: e.count - e.first.count, gameChests: chestDrops(e.drops) - chestDrops(e.first.drops), clears: runs.length, chests: runs.reduce((s, r) => s + (r.chests || []).reduce((a, c) => a + c.qty, 0), 0) };
            }
            const runs = d.runs.filter(r => r.startAt >= e.start - 5000 && r.startAt <= e.end);
            const clears = runs.filter(r => r.result === "clear").length;
            const chests = runs.reduce((s, r) => s + (r.chests || []).reduce((a, c) => a + c.qty, 0), 0) + d.offline.filter(b => b.from >= e.start - 5000 && b.to <= e.end + 5000).reduce((s, b) => s + b.chestTotal, 0);
            return { clears, chests, runs: runs.length, gameClears: e.count, gameChests: chestDrops(e.drops) };
        }
        const compareText = (o, e, windowStart) => {
            if (!o) return null;
            const same = o.clears === o.gameClears && o.chests === o.gameChests;
            const mine = `${o.clears} clears, ${o.chests} chests`;
            const theirs = same ? " ✓" : ` ≠ game ${o.gameClears}, ${o.gameChests}`;
            if (o.sinceRead) return `${mine} since ${fmtClock(o.sinceRead)}${theirs}`;
            if (e.start < windowStart) return `${mine} from record start`;
            return `${mine}${theirs}`;
        };
        function renderSessions(d) {
            // Rebuilt when the log, the run summary or the language changed, and once a minute for "running at".
            const key = [state.lootLogRev, uiLang(), Math.floor(serverNow() / 60000)].join("|");
            if (els["mds-sessions"].__mdsD === d && els["mds-sessions"].__mdsKey === key) return;
            els["mds-sessions"].__mdsD = d; els["mds-sessions"].__mdsKey = key;
            const list = sessionsOf().slice(0, 60);
            const xpSumAll = x => Object.values(x || {}).reduce((s, v) => s + v, 0);
            els["mds-sessions"].innerHTML = list.map(e => {
                const dungeon = !!ref.dungeons[e.action] || /\/combat\//.test(e.action);
                const dropList = Object.entries(e.drops).map(([h, q]) => `${q} ${it(h.split("::")[0])}`).join(", ") || "none";
                const chestsFirst = Object.entries(e.drops).map(([h, q]) => [h.split("::")[0], q]).sort((a, b) => (ref.chestItems[b[0]] ? 1 : 0) - (ref.chestItems[a[0]] ? 1 : 0));
                const drops = ref.dungeons[e.action] || ref.keyActions[e.action]
                    ? chestsFirst.map(([h, q]) => `${q} ${ref.chestItems[h] ? (/refinement/.test(h) ? "Refine" : "Chest") : it(h)}`).join(", ") || "none"
                    : (() => { const coins = e.drops["/items/coin"] || 0; const rest = Object.entries(e.drops).filter(([h]) => h !== "/items/coin"); return `<span class="mds-flag" title="${esc(dropList)}">${coins ? fmtCoins(coins) + " coins" : ""}${coins && rest.length ? " + " : ""}${rest.length ? `${rest.reduce((a, [, q]) => a + q, 0).toLocaleString()} items, ${rest.length} kinds` : ""}</span>`; })();
                const ours = dungeon ? recordInSpan(d, e) : null;
                const text = compareText(ours, e, d.summary.windowStart);
                const off = ours && text && /≠/.test(text) && !isRunning(e);
                return `<tr class="${off ? "review" : ""}"><td class="t">${fmtTime(e.start)}</td><td class="t">${isRunning(e) ? (serverNow() - e.readAt > 600e3 ? `running at ${fmtClock(e.readAt)}` : "running") : fmtTime(e.end)}</td><td class="k"><span title="${esc((ref.dungeons[e.action] || {}).name || shortAction(e.action))}">${zoneLabel(e.action, e.tier || null)}</span></td><td>${e.count}${dungeon ? " clears" : " crafts"}</td><td class="d">${drops}</td><td>${fmtCoins(xpSumAll(e.xp))}</td><td>${text || (dungeon ? "before this record" : "–")}</td><td class="t">${esc(e.source || "")}</td></tr>`;
            }).join("") || `<tr><td colspan="8" class="t">Open the game's Loot &amp; XP Log once (Moo Pass) and its sessions appear here; Toolasha's saved history is merged at login.</td></tr>`;
            els["mds-sessionsnote"].textContent = (d.summary.unknownMs > 0 ? `Unaccounted: ${fmtHm(d.summary.unknownMs)} of the record has no run end in the chat ledger and no session in this log. ` : "") + "The game's own log, one row per action session: its count (dungeon clears, or keys crafted), its drops and XP, offline included. \"This record\" counts the clears and chests this record has for the same span; ≠ marks a difference, highlighted once the session is over. The game's count is the reference; this record only adds times and costs the log does not have.";
        }
        // Notes on a run are shown as a short label; the full sentence is the tooltip.
        const noteLabel = t => /not running/.test(t) ? "restarted mid-run" : /no end/.test(t) ? "end unknown" : /lifetime totals/.test(t) ? "XP from run ends" : t.length > 22 ? t.slice(0, 20) + "…" : t;
        // Redrawn in place: the new markup is laid over the old node by node, so only the numbers and bar widths that
        // moved change. Hover, scroll and an open dropdown survive, and the bars slide (operator, 2026-11-23: a 1 s
        // rebuild of the whole table looked janky).
        function morph(el, html) {
            const t = document.createElement("template"); t.innerHTML = html;
            const walk = (a, b) => {
                while (a.childNodes.length > b.childNodes.length) a.removeChild(a.lastChild);
                for (let i = 0; i < b.childNodes.length; i++) {
                    const x = a.childNodes[i], y = b.childNodes[i];
                    if (!x) { a.appendChild(y.cloneNode(true)); continue; }
                    if (x.nodeType !== y.nodeType || x.nodeName !== y.nodeName) { a.replaceChild(y.cloneNode(true), x); continue; }
                    if (x.nodeType === 3) { if (x.data !== y.data) x.data = y.data; continue; }
                    if (x.nodeType !== 1) continue;
                    const xa = x.attributes, ya = y.attributes;
                    for (let j = xa.length - 1; j >= 0; j--) { const nm = xa[j].name; if (!y.hasAttribute(nm)) x.removeAttribute(nm); }
                    for (let j = 0; j < ya.length; j++) { const at = ya[j]; if (x.getAttribute(at.name) !== at.value) x.setAttribute(at.name, at.value); }
                    walk(x, y);
                }
            };
            walk(el, t.content);
        }
        // The meter's numbers in place (operator, 2026-11-28: "the shape should not be changing"). The markup is read as
        // text, tags and text in order; while its shape (the tags and their attribute names) is the one on the page, only
        // the text and attribute values that changed are set, on nodes held from the last full update. A new shape
        // (rows reordered, a player joining, other columns, a warning line) takes the full update, and the nodes are
        // held again only when the page has exactly the nodes the markup describes.
        const FM_TOK = /<[^>]*>|[^<]+/g, FM_ATTR = /([^\s"'=<>\/]+)(?:\s*=\s*"([^"]*)")?/g, FM_ENT = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };
        const fmText = v => (v.indexOf("&") < 0 ? v : /&(?!(?:amp|lt|gt|quot|#39|nbsp);)/.test(v) ? null : v.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_x, e) => FM_ENT[e]));
        function fmTokens(html) {
            const list = []; let shape = "";
            for (const m of html.matchAll(FM_TOK)) {
                const tk = m[0];
                if (tk.charCodeAt(0) !== 60) { const v = fmText(tk); if (v == null) return null; list.push({ t: 3, v }); shape += "#"; continue; }
                if (tk.charCodeAt(1) === 47) { shape += tk; continue; }
                const nm = /^<([a-zA-Z][\w-]*)/.exec(tk); if (!nm) return null;
                const raw = tk.slice(nm[0].length, tk.length - 1).replace(/\/$/, ""), attrs = [];
                for (const a of raw.matchAll(FM_ATTR)) { const v = a[2] === undefined ? "" : fmText(a[2]); if (v == null) return null; attrs.push([a[1], v]); }
                list.push({ t: 1, name: nm[1].toUpperCase(), raw, attrs }); shape += "<" + nm[1]; for (const a of attrs) shape += " " + a[0]; shape += ">";
            }
            return { list, shape };
        }
        function fastMorph(el, html) {
            const tk = fmTokens(html), F = el.__fm;
            if (tk && F && F.shape === tk.shape && F.nodes.length && el.contains(F.nodes[F.nodes.length - 1])) {
                const L = tk.list, N = F.nodes;
                for (let i = 0; i < L.length; i++) {
                    const x = L[i], nd = N[i];
                    if (x.t === 3) { if (nd.data !== x.v) nd.data = x.v; continue; }
                    if (x.raw === F.raw[i]) continue;
                    for (const [k, v] of x.attrs) if (nd.getAttribute(k) !== v) nd.setAttribute(k, v);
                    F.raw[i] = x.raw;
                }
                return true;
            }
            morph(el, html); el.__fm = null;
            if (!tk) return false;
            const nodes = [], walk = n => { for (let c = n.firstChild; c; c = c.nextSibling) { if (c.nodeType === 3 || c.nodeType === 1) nodes.push(c); if (c.nodeType === 1) walk(c); } };
            walk(el);
            if (nodes.length !== tk.list.length) return false;
            for (let i = 0; i < nodes.length; i++) {
                const x = tk.list[i], nd = nodes[i];
                if (x.t === 3 ? nd.nodeType !== 3 || nd.data !== x.v : nd.nodeType !== 1 || nd.nodeName.toUpperCase() !== x.name || nd.attributes.length !== x.attrs.length || x.attrs.some(([k, v]) => nd.getAttribute(k) !== v)) return false;
            }
            el.__fm = { shape: tk.shape, nodes, raw: tk.list.map(x => (x.t === 1 ? x.raw : null)) };
            return false;
        }
        // A battle message changed the meter: redraw on a frame, at most twice a second however many messages came in
        // (2026-11-28, operator's diagnostics: about five redraws a second at 4 ms each was the script's largest cost).
        let meterFrame = 0, meterLast = 0, meterRev = 0, meterTickKey = "";
        function meterPing() {
            meterRev++;
            if (meterFrame || document.hidden) return;
            meterFrame = 1;
            setTimeout(() => requestAnimationFrame(() => { meterFrame = 0; meterLast = performance.now(); perfTime("meter redraw after a battle message", () => { try { renderBattleMeter(); if (open && tab === "damage") renderDamage(); } catch (error) { warn("damage meter view", error); } }); }), Math.max(0, meterLast + 500 - performance.now()));
        }
        // -----------------------------------------------------------------------------------------------------------
        // Damage meter views (0.2.0): one table for the Damage tab and the block under the battle cards.
        // -----------------------------------------------------------------------------------------------------------
        const pct1 = (a, b) => (b > 0 ? `${((a / b) * 100).toFixed(1)}%` : "–");
        const fmtN = v => (Math.abs(v) >= 1000 ? fmtCoins(v) : String(Math.round(v || 0)));
        // Our words through t() where a line is built from parts (localize() translates whole text nodes only).
        const meterKeyName = k => k === "auto" ? t("Auto attack") : k === "bloom" ? t("Bloom") : k === "parry" ? t("Parry") : k === "thorns" ? t("Thorns and retaliation") : k === "dot:?" ? t("Damage over time") : /^dot:/.test(k) ? t("{ability} over time", { ability: abilityName(k.slice(4)) }) : /^\/abilities\//.test(k) ? abilityName(k) : /^\/items\//.test(k) ? itemName(k) : k === "curse" ? t("Curse (gear)") : k === "taskDamage" ? t("Task Badge") : k === "fury" ? t("Fury (gear)") : k === "weaken" ? t("Weaken (gear)") : k === "finisher" ? t("Finisher (gear)") : k === "mayhem" ? t("Mayhem (gear)") : k === "pierce" ? t("Pierce (gear)") : TALISMAN_ROWS[k] ? t(TALISMAN_ROWS[k]) : k;
        const TALISMAN_ROWS = { smite: "Smite (talisman)", shatter: "Shatter (talisman)", consistency: "Consistency (talisman)", echo: "Echo (talisman)", overkill: "Overkill (talisman)", fortify: "Fortify (talisman)" };
        const meterKeyIcon = k => { const h = /^dot:/.test(k) ? k.slice(4) : k; return /^\/abilities\//.test(h) ? abilityIcon(h) : /^\/items\//.test(h) ? icon(h) : ""; };
        const sessTotal = s => Object.values((s && s.players) || {}).reduce((a, p) => a + (p.dealt || 0), 0);
        const sessSecs = s => Math.max(1, num(s && s.combatMs) / 1000);
        // Places: a dungeon by its code (T2D4: short, and players know it; operator 2026-11-23), a planet by name, the
        // results in words ("cleared").
        const placeName = z => (z ? gameName("actionNames", z, ref.dungeons[z] ? ref.dungeons[z].name : shortAction(z).replace(/_/g, " ").replace(/^./, c => c.toUpperCase())) : t("Unknown place"));
        const meterWhere = s => (s.zone && ref.dungeons[s.zone] ? zoneLabel(s.zone, s.tier) : esc(s.zone ? `${placeName(s.zone)}${s.tier ? ` T${s.tier}` : ""}` : placeName(null)));
        const RESULT_WORDS = { clear: "cleared", fail: "failed", stop: "ended early", gap: "went quiet", interrupted: "cut short", cancelled: "cancelled", open: "in progress" };
        const resultWord = r => t(RESULT_WORDS[r] || r || "ended");
        const rejoined = s => (s.stitched ? " " + t("(rejoined after a reload)") : "");
        const meterResult = s => (s.streak ? t(s.live ? "{n} finished + this one since {time}" : "{n} finished since {time}", { n: s.runs, time: fmtClock(num(s.startAt)) }) + rejoined(s)
            : s.aggregate ? t(s.runs === 1 ? "totals: {n} full run" : "totals: {n} full runs", { n: s.runs }) + (s.pieces ? ", " + t(s.pieces === 1 ? "{n} partly seen run" : "{n} partly seen runs", { n: s.pieces }) : "")
            : s.live ? (s.result ? t("{result}, closing", { result: resultWord(s.result) }) : serverNow() - num(s.lastAt) > METER_STALE_MS ? t("paused") : t("in progress")) + rejoined(s)
            : resultWord(s.result) + rejoined(s));
        // A planet has fights, not waves (0.2.49: its sessions are whole stretches, and read "wave 0" before).
        const wavesText = s => (!num(s.lastWave) && !(s.zone && ref.dungeons[s.zone]) ? t(num(s.waves) === 1 ? "{n} fight" : "{n} fights", { n: num(s.waves).toLocaleString() })
            : s.aggregate || s.streak ? t("{n} waves", { n: num(s.waves).toLocaleString() }) : s.firstWave === s.lastWave ? t("wave {n}", { n: s.lastWave }) : t("waves {a}–{b}", { a: s.firstWave, b: s.lastWave }));
        // Live figures inside a sentence, each in a slot wide enough for its largest value, so a number changing does
        // not push the words after it (operator, 2026-11-23). Always "number label" with the number right-aligned in
        // its slot, so any blank is to the left of the number, the same everywhere. Marks are \u0001N\u0001 in the translated text.
        const fixSlots = (html, vals) => html.replace(/\u0001(\d)\u0001/g, (_m, i) => { const v = vals[Number(i) - 1]; return v ? `<span class="mds-fx" style="min-width:${v[1]}ch">${esc(v[0])}</span>` : ""; });
        function meterHead(s) {
            if (!s) return "";
            const total = sessTotal(s), secs = sessSecs(s), c = s.check || {};
            return `${meterWhere(s)} · ${esc(meterResult(s))} · ${esc(wavesText(s))} · ${esc(t("{time} in combat", { time: fmtDur(num(s.combatMs)) }))} · ${fixSlots(esc(t("{n} party damage ({dps} DPS)", { n: "\u00011\u0001", dps: "\u00012\u0001" })), [[fmtN(total), 6.2], [fmtInt(Math.round(total / secs)), 5.2]])} · ${esc(t("checked {a} of {b} finished waves", { a: c.balanced || 0, b: c.waves || 0 }))}${c.gap ? ` · <span class="mds-flag" title="${esc(t("HP left standing or not credited, over the waves that did not check out"))}">${esc(t("{n} HP unexplained", { n: fmtN(c.gap) }))}</span>` : ""}${s.unassigned ? ` · ${esc(t("{n} not credited", { n: fmtN(s.unassigned) }))}` : ""}`;
        }
        // The battle meter's head, short (operator, 2026-11-23: the long line was too wordy): the party's damage and DPS
        // beside the title, then the place and the time in combat, and the check as a badge whose tooltip says the rest.
        function meterHeadShort(s) {
            const total = sessTotal(s), secs = sessSecs(s), c = s.check || {};
            const span = s.streak || s.aggregate ? meterResult(s) : `${wavesText(s)}${s.stitched ? ", " + t("stitched after a reload") : ""}${s.live ? "" : `, ${meterResult(s)}`}`;
            // 0.2.51 (operator, 2026-12-24: "the counter on the hover seems to maybe be doubling the amount"): a wave's gap is
            // the HP its monsters kept plus the points nobody was credited with, so the two lines named the same points
            // twice. "Unexplained" is now only the HP the monsters kept.
            const left = Math.max(0, (c.gap || 0) - (s.unassigned || 0));
            const tip = `${span}. ${t("Checked {a} of {b} finished waves: every monster seen at 0 HP and every point credited to a player.", { a: c.balanced || 0, b: c.waves || 0 })}${left > 0 ? " " + t("{n} HP unexplained.", { n: fmtN(left) }) : ""}${s.unassigned ? " " + t("{n} not credited.", { n: fmtN(s.unassigned) }) : ""}${s.offline ? " " + t("{n} lost while offline.", { n: fmtN(s.offline) }) : ""}`;
            const ok = !c.gap && !s.unassigned;
            return { total: fmtN(total), dps: fmtInt(Math.round(total / secs)), line: `${meterWhere(s)} · <span title="${esc(t("Time in combat the meter has counted"))}">${fmtDur(num(s.combatMs))}</span>${s.live || s.streak ? "" : ` · ${esc(meterResult(s))}`}`, badge: `<span class="mds-check${ok ? "" : " bad"}" title="${esc(tip)}">${ok ? "✓" : "!"} ${c.balanced || 0}/${c.waves || 0}</span>` };
        }
        // A player's XP/hr for the battle meter: the total, and a tooltip with each skill (and, for our own character,
        // the time to the next level from the game's own totals).
        // The battle panel's Reset starts the rate again too (operator, 2026-12-30: "Is there a reason this reset can't also
        // reset xp/hr?"): xpSince is each player's experience at the reset, null when none applies. A count begun after
        // the reset (a player who left and came back) is already newer and stands.
        let xpSince = null;
        function partyXp(name) {
            const r = (state.partyXp || {})[name]; if (!r) return null;
            const cut = xpSince && xpSince[name], use = cut && num(cut.t) >= num(r.t0), t0 = use ? num(cut.t) : r.t0, base = use ? cut.map || {} : r.base;
            if (!(r.t > t0)) return null;
            const hrs = (r.t - t0) / 3600e3, rows = Object.entries(r.map).map(([k, v]) => ({ k, perHour: (v - (base[k] || 0)) / hrs })).filter(x => x.perHour > 0).sort((a, b) => b.perHour - a.perHour);
            const total = rows.reduce((a, x) => a + x.perHour, 0); if (!(total > 0)) return null;
            const me = name === state.characterName;
            const tip = [t("XP per hour since {time} ago", { time: runwayText((r.t - t0) / 1000) })].concat(rows.map(x => {
                let line = `${skillName(x.k)}: ${fmtCoins(x.perHour)}`;
                if (me && state.lifetimeXp[x.k] != null) { const left = toNextLevel(state.lifetimeXp[x.k], state.levels[x.k]); if (left != null && left > 0) line += ` · ${t("next level in {time}", { time: runwayText(left / x.perHour * 3600) })}`; }
                return line;
            })).join(String.fromCharCode(10));
            return { total, tip };
        }
        // The meter's columns (operator, 2026-11-23): drag a header onto another to reorder, click one to sort (again
        // to reverse, a third time for the usual order, most damage first), and switch any off in Settings. The player
        // column stays first. One choice for the battle meter and the Damage tab, kept per browser.
        let meterEdps = { secs: 1, by: {} };
        // eDPS (operator, 2026-11-23: it must not add up to more than the party's): credit is moved, not copied. A
        // player's damage, less what the others' buffs added to it, plus what theirs added to the others.
        const edpsOf = p => { const x = meterEdps.by[p.name] || {}; return Math.max(0, num(p.dealt) - (x.received || 0) + (x.others || 0)) / meterEdps.secs; };
        // Default order (operator, 2026-11-28): XP/hr first, then the damage columns, Crit rate after eDPS.
        const METER_COLS = [
            { k: "xp", label: "XP/hr", title: "Experience per hour, all skills; hover a value for each skill", xpOnly: true, val: p => (partyXp(p.name) || { total: 0 }).total, cell: p => { const x = partyXp(p.name); return x ? `<td class="n" data-mds-tip="${esc(x.tip)}">${fmtCoins(x.total)}</td>` : `<td class="n">–</td>`; } },
            { k: "dealt", label: "Damage", left: true, val: p => p.dealt, cell: (p, c) => `<td class="mds-mbar"><span class="fill" style="width:${c.top > 0 ? (100 * p.dealt / c.top).toFixed(1) : 0}%"></span><span class="v">${fmtN(p.dealt)}</span></td>` },
            { k: "share", label: "Share", val: p => p.dealt, cell: (p, c) => `<td class="n">${pct1(p.dealt, c.total)}</td>` },
            { k: "dps", label: "DPS", val: p => p.dealt, cell: (p, c) => `<td class="n">${fmtInt(Math.round(p.dealt / c.secs))}</td>` },
            { k: "edps", label: "eDPS", title: "Effective DPS, an estimate: this player's damage, less what the other players' buffs, debuffs and auras added to it, plus what theirs added to the others, per second. The column adds up to the party's DPS", val: p => edpsOf(p), cell: p => `<td class="n">${fmtInt(Math.round(edpsOf(p)))}</td>` },
            { k: "crit", label: "Crit rate", title: "Critical hits out of this player's own hits that landed, kills included. Damage over time, thorns and parry cannot crit here", val: p => (p.critable > 0 ? (p.crits || 0) / p.critable : -1), cell: p => `<td class="n">${p.critable > 0 ? pct1(p.crits || 0, p.critable) : "–"}</td>` },
            { k: "taken", label: "Taken", val: p => p.taken, cell: p => `<td class="n">${fmtN(p.taken)}</td>` },
            { k: "healDone", label: "Healing done", title: "What this player's heal abilities and Life Drain restored", val: p => p.healDone, cell: p => `<td class="n">${fmtN(p.healDone)}</td>` },
            { k: "healed", label: "Healed", title: "Every HP this player regained: heals, Life Drain, regeneration, food and passives", val: p => p.healed, cell: p => `<td class="n">${fmtN(p.healed)}</td>` },
            { k: "deaths", label: "Deaths", title: "Click a count for each death: what killed the player and how long they were down", val: p => p.deaths || 0, cell: p => `<td class="n${p.deaths ? " mds-mdeaths" : ""}" data-mdeaths="1">${p.deaths || 0}</td>` },
        ];
        const METER_COLS_KEY = PANEL_KEY + "-metercols";
        let meterCols = { order: [], hidden: [], sort: null, widths: {} };
        try { const v = JSON.parse(localStorage.getItem(METER_COLS_KEY) || "null"); if (v && typeof v === "object") meterCols = { order: Array.isArray(v.order) ? v.order : [], hidden: Array.isArray(v.hidden) ? v.hidden : [], sort: v.sort && v.sort.k ? { k: String(v.sort.k), dir: v.sort.dir === "asc" ? "asc" : "desc" } : null, widths: v.widths && typeof v.widths === "object" ? v.widths : {} }; } catch (_e) { /* defaults */ }
        const meterColsSave = () => { try { localStorage.setItem(METER_COLS_KEY, JSON.stringify(meterCols)); } catch (_e) { /* fine */ } };
        const meterColsOrdered = () => { const known = meterCols.order.map(k => METER_COLS.find(c => c.k === k)).filter(Boolean); return known.concat(METER_COLS.filter(c => !known.includes(c))); };
        function meterColsChanged(keep) { if (!keep) meterColsSave(); bmHtml = ""; dmgHtml = ""; try { renderBattleMeter(); if (open && tab === "damage") renderDamage(); } catch (error) { warn("damage meter view", error); } }
        document.addEventListener("click", e => {
            const th = e.target && e.target.closest ? e.target.closest(".mds-meter th[data-mcol]") : null; if (!th || e.target.closest(".mds-colrz")) return;
            const k = th.dataset.mcol, cur = meterCols.sort, first = k === "name" ? "asc" : "desc";
            meterCols.sort = !cur || cur.k !== k ? { k, dir: first } : cur.dir === first ? { k, dir: first === "asc" ? "desc" : "asc" } : null;
            meterColsChanged();
        });
        // A header's right edge sets that column's width by hand; a double-click gives it back to its content.
        let colRz = null;
        document.addEventListener("mousedown", e => { if (e.target && e.target.closest && e.target.closest(".mds-meter .mds-colrz")) e.preventDefault(); });
        document.addEventListener("pointerdown", e => {
            const g = e.button === 0 && e.target && e.target.closest ? e.target.closest(".mds-meter .mds-colrz") : null; if (!g) return;
            e.preventDefault(); const th = g.closest("th"); colRz = { k: th.dataset.mcol, x0: e.clientX, w0: th.getBoundingClientRect().width };
            const move = ev => { if (!colRz) return; meterCols.widths[colRz.k] = Math.max(30, Math.round(colRz.w0 + ev.clientX - colRz.x0)); meterColsChanged(true); };
            const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); colRz = null; meterColsChanged(); };
            window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
        });
        document.addEventListener("dblclick", e => { const g = e.target && e.target.closest ? e.target.closest(".mds-meter .mds-colrz") : null; if (!g) return; delete meterCols.widths[g.closest("th").dataset.mcol]; meterColsChanged(); });
        {
            let dragCol = null;
            const colTh = e => { const th = e.target && e.target.closest ? e.target.closest(".mds-meter th[data-mcol]") : null; return th && th.dataset.mcol !== "name" ? th : null; };
            document.addEventListener("dragstart", e => { const th = colTh(e); if (!th) return; if (e.target.closest(".mds-colrz") || colRz) { e.preventDefault(); return; } dragCol = th.dataset.mcol; e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", dragCol); } catch (_e) { /* fine */ } });
            document.addEventListener("dragover", e => { if (!dragCol) return; const th = colTh(e); if (th && th.dataset.mcol !== dragCol) e.preventDefault(); });
            document.addEventListener("drop", e => {
                if (!dragCol) return; const th = colTh(e); if (!th || th.dataset.mcol === dragCol) return; e.preventDefault();
                const order = meterColsOrdered().map(c => c.k).filter(k => k !== dragCol), r = th.getBoundingClientRect();
                order.splice(order.indexOf(th.dataset.mcol) + (e.clientX > r.left + r.width / 2 ? 1 : 0), 0, dragCol);
                meterCols.order = order; dragCol = null; meterColsChanged();
            });
            document.addEventListener("dragend", () => { dragCol = null; });
        }
        // Out of mana (operator, 2026-11-23): the name goes red once a player has spent 1% of the fight, and 3 s, with
        // MP below their cheapest ability; the figure is in the hover and in the details.
        const oomShown = (p, secs) => (p.oomMs || 0) >= 3000 && (p.oomMs || 0) / 1000 >= secs * 0.01;
        const oomText = (p, secs) => t("Out of mana for {time} ({pct} of the fight): MP below the cost of their cheapest ability", { time: fmtDur(p.oomMs || 0), pct: pct1((p.oomMs || 0) / 1000, secs) });
        // The tables inside a player's details (operator, 2026-11-23): like every other table, drag a header onto
        // another to reorder, click one to sort (again to reverse, a third time for the usual order). The first column
        // stays first. Built as text each redraw, so the order and sort are applied to the text: a row with the rows
        // it opened into moves as one piece. Kept per browser, one choice a table for the popup and the Damage tab.
        const SUB_TABLES = {
            abilities: { title: "Damage dealt", cols: ["Damage", "Share", "DPS", "Uses", "Hits", "Misses", "Accuracy", "Crit rate", "Healing", "Uptime", "Added", "eDPS", "Prevented", "Highest hit"], off: ["Uses", "Hits", "Misses"] }, // Uses, Hits and Misses start hidden: Accuracy says it (operator, 2026-11-23)
            taken: { title: "Damage taken", cols: ["Damage", "Share", "Per second", "Hits", "Misses"] },
            healed: { title: "Healed", cols: ["Healing", "Share", "Per second", "Times"] },
            deaths: { title: "Deaths", cols: ["Wave", "Killed by", "With", "Hit", "HP before", "Down for"] },
            mpspent: { title: "Mana spent", cols: ["Mana", "Share", "Per second", "Uses"] },
            mpgain: { title: "Mana gained", cols: ["Mana", "Share", "Per second", "Times"] },
        };
        // The columns a details table hides: the player's own choice once made, else the table's defaults.
        const subHidden = key => { const st = subCols[key] || {}; return Array.isArray(st.hidden) ? st.hidden : (SUB_TABLES[key] && SUB_TABLES[key].off) || []; };
        const SUBCOLS_KEY = PANEL_KEY + "-subcols";
        let subCols = {};
        try { const v = JSON.parse(localStorage.getItem(SUBCOLS_KEY) || "null"); if (v && typeof v === "object") subCols = v; } catch (_e) { subCols = {}; }
        // Columns are remembered by name (operator, 2026-11-23: a column added in the middle moved a saved choice
        // onto its neighbour). A choice saved by position, from before eDPS existed, is read against that list.
        for (const [key, st] of Object.entries(subCols)) {
            if (!st || typeof st !== "object" || st.v === 2) continue;
            const old = ((SUB_TABLES[key] || {}).cols || []).filter(c => !(key === "abilities" && c === "eDPS")), name = i => (Number.isInteger(i) && i > 0 ? old[i - 1] : null);
            subCols[key] = { v: 2, ...(Array.isArray(st.hidden) ? { hidden: st.hidden.map(name).filter(Boolean) } : {}), ...(Array.isArray(st.order) ? { order: st.order.map(name).filter(Boolean) } : {}), sort: st.sort && name(st.sort.i) ? { c: name(st.sort.i), dir: st.sort.dir } : null };
        }
        const subColsChanged = () => { try { localStorage.setItem(SUBCOLS_KEY, JSON.stringify(subCols)); } catch (_e) { /* fine */ } bmHtml = ""; bmPopHtml = ""; dmgHtml = ""; try { renderBattleMeter(); if (tab === "damage") renderDamage(); } catch (error) { warn("damage meter view", error); } };
        const subCellValue = html => {
            const tx = String(html).replace(/<[^>]*>/g, "").replace(/&[a-z#0-9]+;/gi, " ").replace(/^\s*≈\s*/, "").trim();
            if (!tx || tx === "–") return -Infinity;
            const tm = tx.match(/^(\d+):(\d\d)(?::(\d\d))?/); if (tm) return tm[3] != null ? Number(tm[1]) * 3600 + Number(tm[2]) * 60 + Number(tm[3]) : Number(tm[1]) * 60 + Number(tm[2]);
            const m = tx.match(/^(-?[\d,]*\.?\d+)\s*([kmbt%]?)(?=$|[\s(])/i); if (!m) return tx;
            return Number(m[1].replace(/,/g, "")) * ({ k: 1e3, m: 1e6, b: 1e9, t: 1e12 }[m[2].toLowerCase()] || 1);
        };
        function subTable(key, head, rows, foot) {
            const ths = head.match(/<th\b[\s\S]*?<\/th>/g) || [], n = ths.length, st = subCols[key] || {};
            const labels = ths.map(h => h.replace(/<[^>]*>/g, "").trim()), at = c => labels.indexOf(c);
            const saved = (Array.isArray(st.order) ? st.order : []).map(at).filter((i, k, l) => i > 0 && l.indexOf(i) === k);
            const hidden = subHidden(key).map(at).filter(i => i > 0);
            const order = [0].concat(saved, [...Array(n).keys()].filter(i => i > 0 && !saved.includes(i))).filter(i => !hidden.includes(i));
            const cellsOf = tr => tr.match(/<td\b[\s\S]*?<\/td>/g) || [];
            let list = rows.slice();
            const so = st.sort && at(st.sort.c) >= 0 ? { i: at(st.sort.c), dir: st.sort.dir } : null;
            if (so) {
                const dir = so.dir === "asc" ? 1 : -1, val = r => { const c = cellsOf((r.match(/<tr\b[\s\S]*?<\/tr>/) || [""])[0]); return c.length === n ? subCellValue(c[so.i]) : -Infinity; };
                list = list.map((r, i) => ({ r, i, v: val(r) })).sort((a, b) => ((typeof a.v === "number" && typeof b.v === "number" ? a.v - b.v : String(a.v).localeCompare(String(b.v))) * dir) || a.i - b.i).map(x => x.r);
            }
            const body = list.map(r => r.replace(/(<tr\b[^>]*>)([\s\S]*?)(<\/tr>)/g, (all, a, inner, z) => { const c = cellsOf(inner); return c.length === n ? a + order.map(i => c[i]).join("") + z : all; })).join("");
            const th = i => { const m = ths[i].match(/^<th\b([^>]*)>/), attrs = m ? m[1] : "", cls = [(attrs.match(/ class="([^"]*)"/) || [])[1] || "", so && so.i === i ? `mds-sort-${so.dir === "asc" ? "asc" : "desc"}` : ""].filter(Boolean).join(" "); return `<th data-scol="${i}" data-slabel="${esc(labels[i])}"${i > 0 ? ` draggable="true"` : ""}${cls ? ` class="${cls}"` : ""}${attrs.replace(/ class="[^"]*"/, "")}>` + ths[i].slice(m ? m[0].length : 3); };
            return `<table class="mds-msub" data-sub-key="${esc(key)}"><thead><tr>${order.map(th).join("")}</tr></thead><tbody>${body}</tbody>${foot ? `<tfoot>${foot.replace(/(<tr\b[^>]*>)([\s\S]*?)(<\/tr>)/g, (all, a, inner, z) => { const c = cellsOf(inner); return c.length === n ? a + order.map(i => c[i]).join("") + z : all; })}</tfoot>` : ""}</table>`;
        }
        {
            const subTh = e => { const th = e.target && e.target.closest ? e.target.closest(".mds-msub th[data-scol]") : null; return th && th.closest("table[data-sub-key]") ? th : null; };
            const keyOf = th => th.closest("table[data-sub-key]").dataset.subKey;
            document.addEventListener("click", e => {
                const th = subTh(e); if (!th) return;
                const key = keyOf(th), c = th.dataset.slabel, st = subCols[key] || (subCols[key] = { v: 2 }), cur = st.sort, first = th.dataset.scol === "0" ? "asc" : "desc";
                st.sort = !cur || cur.c !== c ? { c, dir: first } : cur.dir === first ? { c, dir: first === "asc" ? "desc" : "asc" } : null;
                subColsChanged();
            });
            let dragSub = null;
            document.addEventListener("dragstart", e => { const th = subTh(e); if (!th || th.dataset.scol === "0") return; dragSub = { key: keyOf(th), i: Number(th.dataset.scol), c: th.dataset.slabel }; e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", th.textContent); } catch (_e) { /* fine */ } });
            document.addEventListener("dragover", e => { if (!dragSub) return; const th = subTh(e); if (th && keyOf(th) === dragSub.key && th.dataset.scol !== "0" && Number(th.dataset.scol) !== dragSub.i) e.preventDefault(); });
            document.addEventListener("drop", e => {
                if (!dragSub) return; const th = subTh(e); if (!th || keyOf(th) !== dragSub.key || th.dataset.scol === "0" || Number(th.dataset.scol) === dragSub.i) return; e.preventDefault();
                const shown = [...th.parentElement.children].filter(x => x.dataset.scol !== "0").map(x => x.dataset.slabel).filter(c => c !== dragSub.c), r = th.getBoundingClientRect();
                shown.splice(shown.indexOf(th.dataset.slabel) + (e.clientX > r.left + r.width / 2 ? 1 : 0), 0, dragSub.c);
                const stD = subCols[dragSub.key] || (subCols[dragSub.key] = { v: 2 }); stD.order = shown.concat((stD.order || []).filter(c => !shown.includes(c))); dragSub = null; subColsChanged();
            });
            document.addEventListener("dragend", () => { dragSub = null; });
        }
        // What the time saved on each player's actions was worth: shared by a player's details and the meter's eDPS.
        function meterSpeed(s, secs) {
            const allPlayers = (s && s.players) || {}, savedTot = {};
            for (const q of Object.values(allPlayers)) for (const r of Object.values(q.abilities || {})) for (const [h, ms] of Object.entries(r.savedBy || {})) savedTot[h] = (savedTot[h] || 0) + ms;
            // What all the time saved on a player's actions was worth (operator, 2026-11-23). Saved time is not more of
            // everything: abilities on a cooldown are cast no more often, so the time goes to the filler -- auto
            // attacks, or the ability with no cooldown. Without the speed the same cooldown casts take longer and
            // the filler gets the rest:  filler damage x saved / (filler time + time saved on the filler).
            //   A Ripple weapon (the kernel: each cast has that chance to cut every running cooldown by 2 s) turns
            // filler casts into cooldown casts too: each filler cast lost is chance x 2 s of cooldown lost on every
            // ability that is on cooldown (the share of the fight it is, from its casts and cooldown with haste), so
            // casts / cooldown fewer of it, each worth its damage and what it added less the filler its cast time
            // would have held.
            const worthOf = {};
            const speedWorth = h => {
                if (h in worthOf) return worthOf[h];
                const pl = allPlayers[h], S = savedTot[h] || 0; let out = 0;
                if (pl && S > 0) {
                    const rowsH = Object.entries(pl.abilities || {}), cdOf = k => (k === "auto" ? 0 : ref.abilities[k] && ref.abilities[k].meter ? ref.abilities[k].meter.cd : null);
                    const fill = rowsH.filter(([k]) => cdOf(k) === 0), Df = fill.reduce((x, [, r]) => x + num(r.dmg), 0), Tf = fill.reduce((x, [, r]) => x + num(r.timeMs), 0), Nf = fill.reduce((x, [, r]) => x + num(r.casts), 0);
                    if (Tf > 0) {
                        const part = S / (Tf + num(pl.savedFill)); out = Df * part;
                        if (pl.ripple > 0 && Nf > 0) {
                            const lostFill = Nf * part, rate = Df / Tf, fight = secs * 1000;
                            for (const [k, r] of rowsH) {
                                const cd = cdOf(k); if (!(cd > 0) || !(r.casts > 0)) continue;
                                const cdEff = cd * 100 / (100 + num(pl.haste)), onCd = Math.min(1, r.casts * cdEff / fight), dot = pl.abilities["dot:" + k];
                                const perCast = (num(r.dmg) + num(r.added) + (dot ? num(dot.dmg) : 0)) / r.casts, castMs = num(r.timeMs) / r.casts;
                                out += lostFill * pl.ripple * 2000 * onCd / cdEff * Math.max(0, perCast - rate * castMs);
                            }
                        }
                    }
                }
                return (worthOf[h] = out);
            };
            return { allPlayers, savedTot, speedWorth };
        }
        // What each player's buffs, debuffs and drinks added, in all and to the other players only.
        function meterAdded(s, secs) {
            const { allPlayers, savedTot, speedWorth } = meterSpeed(s, secs), out = {};
            for (const name of Object.keys(allPlayers)) out[name] = { all: 0, others: 0, received: 0 };
            // `received`: what the other players' buffs added to this player's own damage.
            const give = (name, h, v) => { out[name].all += v; if (h !== name) { out[name].others += v; if (out[h]) out[h].received += v; } };
            for (const [name, p] of Object.entries(allPlayers)) for (const a of Object.values(p.abilities || {})) {
                for (const [h, v] of Object.entries(a.addedBy || {})) give(name, h, v);
                for (const [h, ms] of Object.entries(a.savedBy || {})) if (ms > 0 && savedTot[h] > 0) give(name, h, speedWorth(h) * ms / savedTot[h]);
            }
            return out;
        }
        // Ctrl+click on a column's header or on its figure in the total line: "eDPS: Nyepi 802, Metzli 781, ..." in the chat input of
        // whichever channel is open (operator, 2026-11-24: no switching tabs).
        document.addEventListener("click", e => {
            const td = (e.ctrlKey || e.metaKey) && e.target && e.target.closest ? e.target.closest('.mds-meter td[data-mtot], .mds-meter th[data-mcol]:not([data-mcol="name"])') : null; if (!td || !chatOut || e.target.closest(".mds-colrz")) return;
            const table = td.closest("table"), i = td.cellIndex, col = METER_COLS.find(c => c.k === (td.dataset.mtot || td.dataset.mcol)); if (!col) return;
            const list = [...table.tBodies[0].rows].filter(r => r.classList.contains("mds-mrow")).map(r => ({ name: r.cells[0].textContent.trim(), text: (r.cells[i] ? r.cells[i].textContent : "").trim(), v: (() => { const x = subCellValue(r.cells[i] ? r.cells[i].innerHTML : ""); return typeof x === "number" ? x : -Infinity; })() }));
            list.sort((x, y) => y.v - x.v);
            const line = `${t(col.label)}: ${list.map(x => `${x.name} ${x.text}`).join(", ")}`;
            e.preventDefault(); e.stopPropagation();
            chatOut(line, td);
        }, true);
        function meterView(s, expanded, withXp) {
            if (!s || !s.players || !Object.keys(s.players).length) return `<p class="mds-note">No battle seen yet: the meter starts with the next wave.</p>`;
            const secs = sessSecs(s), total = sessTotal(s);
            const cols = meterColsOrdered().filter(c => !meterCols.hidden.includes(c.k) && (withXp || !c.xpOnly));
            const players = Object.values(s.players).sort((a, b) => b.dealt - a.dealt || a.name.localeCompare(b.name));
            const top = players.length ? players[0].dealt : 0, ctx = { secs, total, top };
            meterEdps = { secs, by: meterAdded(s, secs) };
            const st = meterCols.sort, sc = st && (st.k === "name" ? { val: null } : cols.find(c => c.k === st.k));
            if (st && sc) { const dir = st.dir === "asc" ? 1 : -1; players.sort((a, b) => ((sc.val ? sc.val(a) - sc.val(b) : a.name.localeCompare(b.name)) * dir) || b.dealt - a.dealt || a.name.localeCompare(b.name)); }
            const sortCls = k => (st && sc && st.k === k ? ` mds-sort-${st.dir}` : "");
            const rows = players.map(p => {
                const isOpen = expanded.has(p.name), me = p.name === state.characterName;
                const main = `<tr class="mds-mrow${isOpen ? " open" : ""}${me ? " mds-me" : ""}" data-player="${esc(p.name)}" title="${esc(t("Click for {name}'s abilities", { name: p.name }))}"><td class="mds-mname${oomShown(p, secs) ? " mds-oom" : ""}" translate="no"${oomShown(p, secs) ? ` data-mds-tip="${esc(oomText(p, secs))}"` : ""}>${esc(p.name)}</td>${cols.map(c => c.cell(p, ctx)).join("")}</tr>`;
                return isOpen ? `${main}<tr class="mds-mdetail"><td colspan="${cols.length + 1}">${meterDetail(p, secs, s, p.name)}</td></tr>` : main;
            }).join("");
            const wd = k => { const w = Number(meterCols.widths[k]); return w >= 30 ? ` style="width:${w}px;min-width:${w}px;max-width:${w}px"` : ""; }, grip = `<i class="mds-colrz" title="${esc(t("Drag to set this column's width; double-click for automatic"))}"></i>`;
            // The total line (operator, 2026-11-24). Ctrl+click one of its figures: that column for every player, highest
            // first, as one line in the party chat's input.
            const sumOf = c => players.reduce((x, q) => x + num(c.val(q)), 0);
            const totCell = c => { const v = c.k === "share" ? (total > 0 ? "100.0%" : "–") : c.k === "dealt" ? fmtN(total) : c.k === "dps" ? fmtInt(Math.round(total / secs)) : c.k === "edps" ? fmtInt(Math.round(sumOf(c))) : c.k === "xp" ? fmtCoins(sumOf(c)) : c.k === "deaths" ? String(sumOf(c)) : c.k === "crit" ? (players.some(q => q.critable > 0) ? pct1(players.reduce((x, q) => x + num(q.crits), 0), players.reduce((x, q) => x + num(q.critable), 0)) : "–") : fmtN(sumOf(c)); return `<td class="${c.left ? "" : "n"}" data-mtot="${c.k}" title="${esc(t("Ctrl+click: every player's figure, in order, to the chat box"))}">${v}</td>`; };
            const foot = players.length > 1 ? `<tfoot><tr class="mds-mtotal"><td>${esc(t("Total"))}</td>${cols.map(totCell).join("")}</tr></tfoot>` : "";
            return `<table class="mds-meter"><thead><tr><th data-mcol="name" class="${sortCls("name").trim()}"${wd("name")}>Player <span class="mds-hint">· click for details</span>${grip}</th>${cols.map(c => `<th draggable="true" data-mcol="${c.k}" class="${c.left ? "" : "n"}${sortCls(c.k)}"${c.title ? ` title="${esc(c.title)}"` : ""}${c.left ? "" : wd(c.k)}>${c.label}${c.left ? "" : grip}</th>`).join("")}</tr></thead><tbody>${rows}</tbody>${foot}</table>`;
        }
        const monsterIcon = h => { const b = spriteOf("combat_monsters_sprite"); return b && h ? `<svg class="mds-icon" aria-hidden="true"><use href="${b}#${String(h).split("/").pop()}"></use></svg>` : ""; };
        const takenSubName = k => k === "old" ? t("Recorded before the breakdown (update 0.2.1)") : k === "auto" ? t("Auto attack") : k === "thorns" ? t("Thorns (damage sent back)") : k === "dot:?" ? t("Over time") : /^dot:/.test(k) ? t("{ability} over time", { ability: abilityName(k.slice(4)) }) : /^cost:/.test(k) ? (k === "cost:auto" ? t("HP cost on auto attacks") : t("HP cost with {ability}", { ability: abilityName(k.slice(5)) })) : /^\/abilities\//.test(k) ? abilityName(k) : k;
        const takenSubIcon = k => { const h = /^(dot|cost):/.test(k) ? k.slice(k.indexOf(":") + 1) : k; return /^\/abilities\//.test(h) ? abilityIcon(h) : ""; };
        const healSubName = k => k === "old" ? t("Recorded before the breakdown (update 0.2.1)") : k === "regen" ? t("Regeneration (every 10 s)") : k === "food" ? t("Food") : k === "other" ? t("Other (unidentified)") : k === "lifesteal" ? t("Life steal") : /^food:/.test(k) ? itemName(k.slice(5)) : k;
        const healSubIcon = k => (/^food:/.test(k) ? icon(k.slice(5)) : "");
        // Which source rows are open (damage taken from X, healed by Y): kept so a redraw keeps them.
        const metSubs = new Set();
        function meterDetail(p, secs, s, who) {
            const abs = Object.entries(p.abilities || {}).sort((a, b) => (b[1].dmg - a[1].dmg) || (b[1].heal - a[1].heal) || (b[1].casts - a[1].casts));
            // Uptime of the buff or debuff an ability gives (operator, 2026-11-23: a column here, not a section of its
            // own): the joined windows of its buffs on this player over the fight, a window still running counted to
            // now; for a debuff, the time within its duration of a cast that hit.
            // A total with the run in progress added in (the battle card's All runs, the Current run) keeps the last
            // finished run's endAt while its buffs run to now: read to its lastAt, or everything since that end is cut
            // from every buff (2026-12-03, operator: Elemental Affinity at 50% late in a run).
            const upEnd = Number(s && (s.live || s.streak ? Math.max(num(s.endAt), num(s.lastAt)) : (s.endAt || s.lastAt))) || 0;
            const upOf = k => { const bs = (ref.abilities[k] && ref.abilities[k].meter && ref.abilities[k].meter.buffs) || []; let best = 0; for (const b of bs) { const r = ((b.to === "enemy" ? p.debuffs : p.buffs) || {})[b.u]; if (r) best = Math.max(best, r.ms - Math.max(0, r.until - upEnd)); } return bs.length && best > 0 ? pct1(Math.min(best / 1000, secs), secs) : "–"; };
            // A row with something added opens, on a click, into whose hits it was added to (the breakdown).
            const { allPlayers, savedTot, speedWorth } = meterSpeed(s, secs);
            // Drinks are one row (operator, 2026-11-23: the table was getting busy), open on a click into each drink.
            // A drink only ever helps the one drinking it, so its rows do not open into players.
            const isDrink = k => /^\/items\//.test(k), drinks = abs.filter(([k]) => isDrink(k));
            // 0.2.80 (operator, 2026-12-27): eDPS is the credit for buffing the OTHER players, as the meter's eDPS column is;
            // what a row added to its own player's damage (Elemental Affinity, Smite, Echo, drinks) shows in Added only.
            const notOwn = by => Object.entries(by || {}).reduce((x, [h, v]) => (h === p.name ? x : x + v), 0);
            const topCell = v => `<td class="n">${v > 0 ? fmtInt(Math.round(v)) : "–"}</td>`;
            const tail = v => `<td class="n">${v.add > 0 ? `≈ ${fmtN(v.add)}` : "–"}</td><td class="n">${v.eff > 0 ? `≈ ${fmtInt(Math.round(v.eff / secs))}` : "–"}</td><td class="n">${v.prev > 0 ? `≈ ${fmtN(v.prev)}` : "–"}</td>${v.sub ? "<td></td>" : topCell(v.top)}`;
            const drinkRow = () => {
                const each = drinks.map(([k, a]) => ({ k, add: Object.values(a.addedBy || {}).reduce((x, v) => x + v, 0), eff: notOwn(a.addedBy), prev: num(a.prevented) })).filter(x => x.add > 0 || x.prev > 0).sort((x, y) => y.add - x.add);
                if (!each.length) return [];
                const id = "abilities|drinks", isOpen = metSubs.has(id), all = { add: each.reduce((x, v) => x + v.add, 0), eff: each.reduce((x, v) => x + v.eff, 0), prev: each.reduce((x, v) => x + v.prev, 0) };
                sumAdd += all.add; sumEff += all.eff; sumPrev += all.prev;
                const main = `<tr class="mds-subhead${isOpen ? " open" : ""}" data-sub="${id}" title="${esc(t("Click for each drink"))}"><td>${esc(t("Drinks"))}</td>${`<td class="n">–</td>`.repeat(10)}${tail(all)}</tr>`;
                return [isOpen ? main + each.map(x => `<tr class="mds-subrow"><td translate="no">${meterKeyIcon(x.k)}${esc(meterKeyName(x.k))}</td>${"<td></td>".repeat(10)}${tail({ ...x, sub: true })}</tr>`).join("") : main];
            };
            // The task badge (0.2.36, operator: "Task Badge" with a per monster breakdown and eDPS): what its damage
            // bonus added on this player's task monsters, open on a click into one row per monster. Hits = the hits it
            // applied to. The badge is the one the player wears: from their profile once the game has sent it, our own
            // from our own equipment (wornBadge), as long as it gives the Task Damage the battle shows (a profile can
            // be older than the badge). With no profile, or one that no longer fits, the tier is read from the value
            // (base x enhancement, an accessory's bonus counting five times). That reading is a fallback: an Advanced
            // +4 and a Basic +12 are the same 14.6%, as are Advanced +5 and Basic +13, and the higher tier is taken.
            const ENH = [0, 1, 2.1, 3.3, 4.6, 6, 7.5, 9.1, 10.8, 12.6, 14.5, 16.7, 19.2, 22, 25.1, 28.5, 32.2, 36.2, 40.5, 45.1, 50];
            const BADGE_BASE = { expert: 0.15, advanced: 0.1, basic: 0.05 };
            const badgeOf = v => {
                const b = wornBadge(who), base = b && BADGE_BASE[b.item.split("/").pop().replace(/_task_badge$/, "")];
                if (b && (!base || ENH[b.lvl] == null || Math.abs(base * (1 + ENH[b.lvl] / 10) - v) < 1e-4)) return { item: b.item, lvl: b.lvl, worn: true };
                const tier = Object.keys(BADGE_BASE).find(x => ENH.some(e => Math.abs((v / BADGE_BASE[x] - 1) * 10 - e) < 1e-3)) || (v >= 0.15 ? "expert" : v >= 0.1 ? "advanced" : "basic");
                return { item: `/items/${tier}_task_badge`, lvl: 0, worn: false };
            };
            const badgeRow = a => {
                const by = a.byMon || {}, cnt = a.byMonN || {}, mon = (s && s.monsters) || {}, list = Object.keys(by).filter(m => by[m] > 0).sort((x, y) => by[y] - by[x]), tot = list.reduce((x, m) => x + by[m], 0);
                if (!(tot > 0)) return "";
                sumAdd += tot;
                const id = "abilities|taskDamage", isOpen = metSubs.has(id), dash = `<td class="n">–</td>`, hits = m => `<td class="n">${num(cnt[m]).toLocaleString()}</td>`;
                const badge = badgeOf(num(p.taskDmg));
                const main = `<tr class="mds-subhead${isOpen ? " open" : ""}" data-sub="${id}" title="${badge.worn ? esc(`${itemName(badge.item)}${badge.lvl ? ` +${badge.lvl}` : ""}`) + "&#10;" : ""}${esc(t("What the task badge added on this player's task monsters (+{pct} damage). Your own task monsters come from the game's task list; another player's are read from critical hits, which have no roll: one landing that much above the plain figure marks the monster. Click for each monster", { pct: p.taskDmg > 0 ? `${+(p.taskDmg * 100).toFixed(2)}%` : "?" }))}"><td>${icon(badge.item)}${esc(t("Task Badge"))}</td>${dash.repeat(4)}<td class="n">${list.reduce((x, m) => x + num(cnt[m]), 0).toLocaleString()}</td>${dash.repeat(5)}${tail({ add: tot, prev: 0 })}</tr>`;
                return isOpen ? main + list.map(m => `<tr class="mds-subrow"><td translate="no">${monsterIcon(mon[m])}${esc(mon[m] ? gameName("monsterNames", mon[m], m) : m)}</td>${"<td></td>".repeat(4)}${hits(m)}${"<td></td>".repeat(5)}${tail({ add: by[m], prev: 0, sub: true })}</tr>`).join("") : main;
            };
            // The total line (operator, 2026-11-23): it stays under the rows however they are sorted.
            let sumAdd = 0, sumPrev = 0, sumEff = 0;
            const rowList = abs.filter(([k]) => !isDrink(k)).map(([k, a]) => {
                if (k === "taskDamage") return badgeRow(a);
                // Added = the hit shares, plus the time a speed buff saved on each player's actions turned into
                // damage: without it the same actions take that much longer, so in the same fight that player does
                // dealt x saved / (fight + all the time saved on them) less.
                const addBy = { ...(a.addedBy || {}) };
                for (const [h, ms] of Object.entries(a.savedBy || {})) { if (ms > 0 && savedTot[h] > 0) addBy[h] = (addBy[h] || 0) + speedWorth(h) * ms / savedTot[h]; }
                const addTot = Object.values(addBy).reduce((x, v) => x + v, 0), effTot = notOwn(addBy), prevBy = a.preventedBy || {};
                sumAdd += addTot; sumEff += effTot; sumPrev += num(a.prevented);
                const who = [...new Set([...Object.keys(addBy), ...Object.keys(prevBy)])].map(nm => [nm, addBy[nm] || 0, prevBy[nm] || 0]).filter(x => x[1] > 0 || x[2] > 0).sort((x, y) => (y[1] + y[2]) - (x[1] + x[2])), id = `abilities|${k}`, isOpen = who.length > 0 && metSubs.has(id);
                const main = `<tr${who.length ? ` class="mds-subhead${isOpen ? " open" : ""}" data-sub="${esc(id)}" title="${esc(t("Click for which players it was for"))}"` : ""}><td translate="no">${meterKeyIcon(k)}${esc(meterKeyName(k))}</td><td class="n">${fmtN(a.dmg)}</td><td class="n">${pct1(a.dmg, p.dealt)}</td><td class="n">${fmtInt(Math.round(a.dmg / secs))}</td><td class="n"${a.gapCasts ? ` title="${esc(t("{n} of them between waves, where they hit nothing", { n: a.gapCasts }))}"` : ""}>${a.casts || "–"}</td><td class="n">${a.hits || 0}</td><td class="n">${a.misses || 0}</td><td class="n">${(a.hits || 0) + (a.misses || 0) > 0 ? pct1(a.hits || 0, (a.hits || 0) + (a.misses || 0)) : "–"}</td><td class="n">${a.critable > 0 ? pct1(a.crits || 0, a.critable) : "–"}</td><td class="n">${a.heal ? fmtN(a.heal) : "–"}</td><td class="n">${upOf(k)}</td><td class="n">${addTot > 0 ? `≈ ${fmtN(addTot)}` : "–"}</td><td class="n">${effTot > 0 ? `≈ ${fmtInt(Math.round(effTot / secs))}` : "–"}</td><td class="n">${a.prevented > 0 ? `≈ ${fmtN(a.prevented)}` : "–"}</td>${topCell(a.top)}</tr>`;
                return isOpen ? main + who.map(([name, v, pv]) => `<tr class="mds-subrow"><td translate="no">${esc(name)}</td>${"<td></td>".repeat(10)}<td class="n">${v > 0 ? `≈ ${fmtN(v)}` : "–"}</td><td class="n">${v > 0 && name !== p.name ? `≈ ${fmtInt(Math.round(v / secs))}` : "–"}</td><td class="n">${pv > 0 ? `≈ ${fmtN(pv)}` : "–"}</td><td></td></tr>`).join("") : main;
            }).filter(Boolean).concat(drinkRow());
            const totAb = abs.filter(([k]) => !TALISMAN_ROWS[k]).reduce((x, [, r]) => ({ uses: x.uses + num(r.casts), hits: x.hits + num(r.hits), misses: x.misses + num(r.misses), heal: x.heal + num(r.heal) }), { uses: 0, hits: 0, misses: 0, heal: 0 });
            const footAb = abs.length ? `<tr class="mds-total"><td>${esc(t("Total"))}</td><td class="n">${fmtN(p.dealt)}</td><td class="n">${p.dealt > 0 ? "100.0%" : "–"}</td><td class="n">${fmtInt(Math.round(p.dealt / secs))}</td><td class="n">${totAb.uses || "–"}</td><td class="n">${totAb.hits}</td><td class="n">${totAb.misses}</td><td class="n">${totAb.hits + totAb.misses > 0 ? pct1(totAb.hits, totAb.hits + totAb.misses) : "–"}</td><td class="n">${p.critable > 0 ? pct1(p.crits || 0, p.critable) : "–"}</td><td class="n">${totAb.heal ? fmtN(totAb.heal) : "–"}</td><td class="n">–</td>${tail({ add: sumAdd, eff: sumEff, prev: sumPrev, top: abs.reduce((x, [, r]) => Math.max(x, num(r.top)), 0) })}</tr>` : "";
            const healName = k => k === "regen" ? t("Regeneration, food and passives") : k.includes(": ") ? t("{name}'s {ability}", { name: k.slice(0, k.indexOf(": ")), ability: meterKeyName(k.slice(k.indexOf(": ") + 2)) }) : meterKeyName(k);
            const cnt = (o, k) => (o && o[k] != null ? Number(o[k]).toLocaleString() : "–");
            // Damage taken and healing, the abilities' format: a folded header with the total, open on a click.
            const fold = (key, title, total, rows, head, noun = "source", nouns = noun + "s", foot = "") => { const n = rows.length; return `<details class="mds-mfold"${metFolds.has(key) ? " open" : ""}><summary data-fold="${key}"><b>${esc(t(title + " {n}", { n: fmtN(total) }))}</b> <span class="mds-hint">· ${esc(t(n === 1 ? "{n} " + noun : "{n} " + nouns, { n }))}</span></summary>${n ? `${subTable(key, head, rows, foot)}` : ""}</details>`; };
            const monsters = (s && s.monsters) || {};
            // A source row opens on a click into what made it up (its own rows, indented), when that was recorded.
            const head = (fold, k, label, iconHtml, cells, subs) => { const id = `${fold}|${k}`, has = subs && Object.keys(subs).length > 0, isOpen = has && metSubs.has(id); return `<tr class="${has ? `mds-subhead${isOpen ? " open" : ""}` : ""}"${has ? ` data-sub="${esc(id)}" title="${esc(t("Click for what made it up"))}"` : ""}><td translate="no">${iconHtml}${esc(label)}</td>${cells}</tr>`; };
            // A session stitched across the update to 0.2.1 holds totals from before the breakdown: the rest of a source
            // is shown as its own row, so a source with nothing broken down still opens (operator, 2026-11-23).
            const withOld = (subs, total, any, zero) => { const known = Object.values(subs || {}).reduce((a, r) => a + (r.amt || 0), 0); if (!any || total - known <= 0) return subs; return { ...(subs || {}), old: { ...zero, amt: total - known } }; };
            const anyTaken = !!(p.takenSub && Object.keys(p.takenSub).length), anyHeal = !!(p.healSub && Object.keys(p.healSub).length);
            const taken = Object.entries(p.takenBy || {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => {
                const subs = withOld(p.takenSub && p.takenSub[k], v, anyTaken, { hits: 0, misses: 0 }), id = `taken|${k}`;
                const row = head("taken", k, monsters[k] ? gameName("monsterNames", monsters[k], k) : k === "Own actions (HP cost)" || k === "Damage over time" ? t(k) : k, monsterIcon(monsters[k]), `<td class="n">${fmtN(v)}</td><td class="n">${pct1(v, p.taken)}</td><td class="n">${fmtInt(Math.round(v / secs))}</td><td class="n">${cnt(p.takenHits, k)}</td><td class="n">${p.takenHits && p.takenHits[k] != null ? Number((p.takenMiss || {})[k] || 0).toLocaleString() : "–"}</td>`, subs);
                if (!subs || !metSubs.has(id)) return row;
                return row + Object.entries(subs).sort((a, b) => b[1].amt - a[1].amt || b[1].misses - a[1].misses).map(([sk, r]) => `<tr class="mds-subrow"><td translate="no">${takenSubIcon(sk)}${esc(takenSubName(sk))}</td><td class="n">${fmtN(r.amt)}</td><td class="n">${pct1(r.amt, p.taken)}</td><td class="n">${fmtInt(Math.round(r.amt / secs))}</td><td class="n">${(r.hits || 0).toLocaleString()}</td><td class="n">${(r.misses || 0).toLocaleString()}</td></tr>`).join("");
            });
            const healIcon = k => { const h = k.includes(": ") ? k.slice(k.indexOf(": ") + 2) : k; return h === "bloom" ? icon("/items/blooming_trident") : meterKeyIcon(h); };
            const healed = Object.entries(p.healBy || {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => {
                const subs = (p.healSub && p.healSub[k]) || k === "regen" ? withOld(p.healSub && p.healSub[k], v, anyHeal, { n: 0 }) : null, id = `healed|${k}`;
                const row = head("healed", k, healName(k), healIcon(k), `<td class="n">${fmtN(v)}</td><td class="n">${pct1(v, p.healed)}</td><td class="n">${fmtInt(Math.round(v / secs))}</td><td class="n">${cnt(p.healHits, k)}</td>`, subs);
                if (!subs || !metSubs.has(id)) return row;
                return row + Object.entries(subs).sort((a, b) => b[1].amt - a[1].amt).map(([sk, r]) => `<tr class="mds-subrow"><td translate="no">${healSubIcon(sk)}${esc(healSubName(sk))}</td><td class="n">${fmtN(r.amt)}</td><td class="n">${pct1(r.amt, p.healed)}</td><td class="n">${fmtInt(Math.round(r.amt / secs))}</td><td class="n">${(r.n || 0).toLocaleString()}</td></tr>`).join("");
            });
            // Mana (0.2.8): spent by ability, gained by kind. Absent on sessions saved before it was recorded.
            const manaName = k => k === "regen" ? t("Regeneration (every 10 s)") : k === "food" ? t("Food and drinks") : k === "other" ? t("Other (unidentified)") : k === "leech" ? t("Mana leech") : meterKeyName(k);
            const manaRows = (o, total) => Object.entries(o || {}).sort((a, b) => b[1].amt - a[1].amt).map(([k, r]) => `<tr><td translate="no">${k === "regen" || k === "food" || k === "other" || k === "leech" ? "" : meterKeyIcon(k)}${esc(manaName(k))}</td><td class="n">${fmtN(r.amt)}</td><td class="n">${pct1(r.amt, total)}</td><td class="n">${(r.amt / secs).toFixed(1)}</td><td class="n">${(r.n || 0).toLocaleString()}</td></tr>`);
            // Mana (0.2.22, operator): one fold headed by the net (gained minus spent over the fight), opening into the
            // Spent and Gained tables, so "do my drinks keep up with my casts" is the first thing it says.
            const manaHtml = !p.mana ? "" : (() => {
                const gain = Number(p.mpGain) || 0, spent = Number(p.mpSpent) || 0, net = gain - spent, rate = net / secs;
                const signed = (v, txt) => (v > 0 ? "+" : v < 0 ? "−" : "") + txt;
                const inner = fold("mpspent", "Spent", spent, manaRows(p.mana.spent, spent), `<th>Ability</th><th class="n">Mana</th><th class="n">Share</th><th class="n" title="Per second in combat">Per second</th><th class="n">Uses</th>`, "ability", "abilities")
                    + fold("mpgain", "Gained", gain, manaRows(p.mana.gain, gain), `<th>Source</th><th class="n">Mana</th><th class="n">Share</th><th class="n" title="Per second in combat">Per second</th><th class="n" title="Times this source restored MP">Times</th>`);
                const hint = t("{rate} per second · gained {pct} of what was spent", { rate: signed(rate, Math.abs(rate).toFixed(1)), pct: spent ? pct1(gain, spent) : "–" });
                return `<details class="mds-mfold mds-mana"${metFolds.has("mana") ? " open" : ""}><summary data-fold="mana"><b>${esc(t("Net mana {n}", { n: signed(net, fmtN(Math.abs(net))) }))}</b> <span class="mds-hint">· ${esc(hint)}</span></summary>${inner}</details>`;
            })();
            // Deaths (0.2.12): one row a death, open on a click into the hits of the 10 s before it.
            const end = Number(s && (s.endAt || s.lastAt)) || 0;
            const fold2 = (key, title, count, rows, head, foot = "", tip = "") => `<details class="mds-mfold"${metFolds.has(key) ? " open" : ""}><summary data-fold="${key}"><b>${esc(title)}</b> <span class="mds-hint"${tip ? ` title="${esc(tip)}"` : ""}>· ${esc(count)}</span></summary>${rows.length ? `${subTable(key, head, rows, foot)}` : ""}</details>`;
            const srcName = k => (monsters[k] ? gameName("monsterNames", monsters[k], k) : k === "Own actions (HP cost)" || k === "Damage over time" ? t(k) : k);
            const deathRows = (p.deathLog || []).map(d => {
                const id = `deaths|${d.at}`, isOpen = metSubs.has(id), rc = d.recent || [];
                const row = `<tr class="mds-subhead${isOpen ? " open" : ""}" data-sub="${esc(id)}" title="${esc(t("Click for the hits before it"))}"><td>${esc(fmtTime(d.at))}</td><td class="n">${d.wave || "–"}</td><td translate="no">${monsterIcon(monsters[d.by])}${esc(srcName(d.by))}</td><td translate="no">${takenSubIcon(d.how)}${esc(takenSubName(d.how))}</td><td class="n">${fmtN(d.dmg)}</td><td class="n">${fmtN(d.hpBefore)}${d.mhp > 0 ? ` (${pct1(d.hpBefore, d.mhp)})` : ""}</td><td class="n">${d.downMs != null ? esc(fmtDur(d.downMs)) + (d.open ? "…" : "") : "–"}</td></tr>`;
                if (!isOpen) return row;
                return row + rc.map(x => `<tr class="mds-subrow"><td>${esc(x.ago > 0 ? t("{n} s before", { n: (x.ago / 1000).toFixed(1) }) : t("The killing hit"))}</td><td></td><td translate="no">${monsterIcon(monsters[x.src])}${esc(srcName(x.src))}</td><td translate="no">${takenSubIcon(x.how)}${esc(takenSubName(x.how))}</td><td class="n">${fmtN(x.dmg)}</td><td></td><td></td></tr>`).join("");
            });
            // Low HP time (0.2.28) sits in the Deaths header (0.2.29, operator): the shares there, the times in its tooltip.
            const low = p.lowHp, hasLow = !!(low && low[0] >= 60000);
            const lowHint = hasLow ? " · " + t("below half HP {pa} of the time alive, below a quarter {pb}", { pa: pct1(low[1], low[0]), pb: pct1(low[2], low[0]) }) : "";
            const lowTip = hasLow ? t("Low HP: below half for {a} ({pa} of the time alive), below a quarter for {b} ({pb})", { a: fmtDur(low[1]), pa: pct1(low[1], low[0]), b: fmtDur(low[2]), pb: pct1(low[2], low[0]) }) : "";
            const deathsHtml = fold2("deaths", t("Deaths {n}", { n: p.deaths || 0 }), (p.deaths ? t("down for {time}", { time: fmtDur(p.deadMs || 0) }) : t("none in this fight")) + lowHint, deathRows.length || !p.deaths ? deathRows : [`<tr><td colspan="7">${esc(t("Recorded before deaths were detailed (update 0.2.12)"))}</td></tr>`], `<th>When</th><th class="n">Wave</th><th>Killed by</th><th>With</th><th class="n">Hit</th><th class="n" title="HP just before the killing hit">HP before</th><th class="n" title="Until the player was above 0 HP again">Down for</th>`, "", lowTip);
            // Timing (0.2.31): how each wave starts for this player, how their swings keep time, what they did between waves.
            const timingHtml = (() => {
                const tm = p.timing, g = p.gap, intr = p.interrupted;
                if (!tm && !g && !intr) return "";
                const med = (hist, bin, from) => { const n = hist.reduce((a, v) => a + num(v), 0); if (!n) return null; let c = 0; for (let i = 0; i < hist.length; i++) { c += num(hist[i]); if (c >= n / 2) return from + (i + 0.5) * bin; } return null; };
                const s1 = ms => (ms == null || !isFinite(ms) ? "–" : t("{n} s", { n: (ms / 1000).toFixed(2) }));
                const rows = [];
                const firstRow = (label, arr, hist) => { if (!arr || !num(arr[0])) return; rows.push(`<tr><td>${esc(t(label))}</td><td class="n">${s1(med(hist, 100, 0))}</td><td class="n">${s1(arr[1] / arr[0])}</td><td class="n">${s1(arr[2])}</td><td class="n">${num(arr[0]).toLocaleString()}</td></tr>`); };
                if (tm) { firstRow("First auto attack of a wave", tm.fa, tm.fah); firstRow("First cast of a wave", tm.fc, tm.fch); }
                if (tm && num(tm.sw[0])) {
                    const m = med(tm.swh, 10, -100), n = num(tm.sw[0]), near = tm.swh.reduce((a, v, i) => a + (Math.abs(-100 + i * 10 + 5) <= 20 ? num(v) : 0), 0);
                    rows.push(`<tr title="${esc(t("The gap between two auto attacks less the interval the game gave the first: 0 is on time. A speed buff starting or ending in a swing moves it, which is why the middle value is shown"))}"><td>${esc(t("Auto attack gap less its interval"))}</td><td class="n">${m == null ? "–" : t("{n} ms", { n: m.toFixed(0) })}</td><td class="n">${esc(t("{pct} within 20 ms", { pct: pct1(near, n) }))}</td><td class="n"></td><td class="n">${n.toLocaleString()}</td></tr>`);
                }
                if (g && num(g.waves)) {
                    const named = Object.entries(g.casts || {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${meterKeyName(k)} ${v}`).join(", ");
                    rows.push(`<tr title="${esc(t("What this player did after a wave's last monster died and before the next wave began; these actions hit nothing. Counted from the game's messages, plus the attack counter's rise where it sent none. The one the new wave itself adds is left out"))}"><td>${esc(t("Actions between waves"))}</td><td class="n">${esc(t("{n} a wave", { n: (num(g.actions) / num(g.waves)).toFixed(2) }))}</td><td class="n" colspan="2" translate="no">${esc(named || "–")}</td><td class="n">${num(g.waves).toLocaleString()}</td></tr>`);
                }
                if (intr && Object.keys(intr).length) rows.push(`<tr title="${esc(t("The card moved off a spell with no action taken: a stun, a silence or a cast cancelled"))}"><td>${esc(t("Casts dropped"))}</td><td class="n" colspan="3" translate="no">${esc(Object.entries(intr).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${meterKeyName(k)} ${v}`).join(", "))}</td><td class="n">${Object.values(intr).reduce((a, v) => a + num(v), 0)}</td></tr>`);
                if (!rows.length) return "";
                return fold2("timing", t("Timing"), t("how waves start and swings keep time"), rows, `<th></th><th class="n" title="${esc(t("The middle value"))}">${esc(t("Typical"))}</th><th class="n">${esc(t("Average"))}</th><th class="n">${esc(t("Fastest"))}</th><th class="n">${esc(t("Times"))}</th>`);
            })();
            const oomHtml = (p.oomMs || 0) >= 1000 ? `<p class="mds-note${oomShown(p, secs) ? " mds-oom" : ""}">${esc(oomText(p, secs))}</p>` : "";
            // Damage nobody is credited with (a dropped connection): a line here, not a row of the meter (operator, 2026-12-30:
            // "unattributed doesnt need a row here, just in the details").
            const offHtml = num(s && s.offline) > 0 ? `<div class="mds-hint" style="margin-top:6px" title="${esc(t("Monster HP lost while the game's messages did not arrive (a dropped connection). Nobody is credited with it and it is in no total."))}">${esc(t("Unattributed (offline)"))}: ${fmtN(num(s.offline))}</div>` : "";
            return `${fold("abilities", "Damage dealt", p.dealt, rowList, `<th>Ability</th><th class="n">Damage</th><th class="n">Share</th><th class="n">DPS</th><th class="n" title="Times used. Parry, thorns and damage over time are not cast">Uses</th><th class="n" title="Enemies hit: an area ability counts each enemy it hits">Hits</th><th class="n">Misses</th><th class="n" title="Hits out of hits and misses">Accuracy</th><th class="n" title="Critical hits out of this player's own hits that landed, kills included. Damage over time, thorns and parry cannot crit here">Crit rate</th><th class="n">Healing</th><th class="n" title="Share of the fight this ability's buff was on the player, from the game's buff list at each wave start and the casts between. For a debuff: the share with a living monster carrying it, kept from the casts that hit">Uptime</th><th class="n" title="An estimate: the damage this ability's buff or debuff added to the hits it was on, the whole party's for an aura or a debuff, by the game's damage formula. Gross: the cast's time and mana are not taken off. A speed buff is counted by the time it saved: more auto attacks or no-cooldown casts, and with a Ripple weapon the cooldown casts those bring">Added</th><th class="n" title="Effective DPS: what this added to the other players' damage, per second of the fight. What it added to this player's own damage is in Added only">eDPS</th><th class="n" title="An estimate: the damage this ability's defensive buff, or its debuff on a monster, kept off the players. A dodged attack counts for that attack's average damage so far">Prevented</th><th class="n" title="The most HP one hit took off one enemy. A killing blow only counts the HP the enemy had left">Highest hit</th>`, "ability", "abilities", footAb)}${fold("taken", "Damage taken", p.taken, taken, `<th>Source</th><th class="n">Damage</th><th class="n">Share</th><th class="n" title="Per second in combat">Per second</th><th class="n" title="Attacks or ticks that took HP">Hits</th><th class="n" title="Attacks that took no HP: missed, dodged or blocked">Misses</th>`, "source", "sources", taken.length ? `<tr class="mds-total"><td>${esc(t("Total"))}</td><td class="n">${fmtN(p.taken)}</td><td class="n">${p.taken > 0 ? "100.0%" : "–"}</td><td class="n">${fmtInt(Math.round(p.taken / secs))}</td><td class="n">${Object.values(p.takenHits || {}).reduce((x, v) => x + num(v), 0).toLocaleString()}</td><td class="n">${Object.values(p.takenMiss || {}).reduce((x, v) => x + num(v), 0).toLocaleString()}</td></tr>` : "")}${fold("healed", "Healed", p.healed, healed, `<th>Source</th><th class="n">Healing</th><th class="n">Share</th><th class="n" title="Per second in combat">Per second</th><th class="n" title="Times this source restored HP">Times</th>`, "source", "sources", healed.length ? `<tr class="mds-total"><td>${esc(t("Total"))}</td><td class="n">${fmtN(p.healed)}</td><td class="n">${p.healed > 0 ? "100.0%" : "–"}</td><td class="n">${fmtInt(Math.round(p.healed / secs))}</td><td class="n">${Object.values(p.healHits || {}).reduce((x, v) => x + num(v), 0).toLocaleString()}</td></tr>` : "")}${deathsHtml}${timingHtml}${manaHtml}${oomHtml}${offHtml}`;
        }
        let dmgPick = "live", dmgHtml = "", dmgSessKey = "", dmgShown = null;
        // The session picked in the damage tab, with every detail the meter keeps (the popup's too: each death with its
        // wave, source and the hits before it; damage taken and healing by source and ability; mana; buff uptimes), as
        // the meter stores it (2026-12-02, operator: the record for comparing with the simulator).
        // The action log of the session picked (0.2.31): its chunks from the frames store and the rows not yet stored,
        // in one table. A reload starts a fresh chunk list, so each chunk's players and kinds are mapped into one list.
        // The battles of the pick (2026-12-03, operator: the button did nothing): one saved session is one battle; the
        // Current run, the default pick, is every battle since the party went into combat (its `ids`) plus the one in
        // progress; a total per place is every battle recorded there, whole sessions and runs seen in part alike,
        // found by place and tier in the saved sessions and the runs. Only battles from 0.2.31 on have a log, and the
        // oldest logs are dropped past the frame cap: `coverage` says how many of the place's battles the file holds.
        async function exportTiming() {
            const sess = dmgShown; if (!sess) return;
            let ids = sess.battleId != null ? [sess.battleId] : Array.isArray(sess.ids) ? sess.ids.slice() : [];
            if (sess.aggregate) {
                const key = `${sess.zone || "?"}|${sess.tier ?? ""}`, here = x => x && x.battleId != null && `${x.zone || "?"}|${x.tier ?? ""}` === key;
                const runs = state.record ? await state.record.getAll("runs") : [];
                ids = [...new Set([...(state.damage || []).filter(here), ...runs.filter(here)].map(x => x.battleId))];
            }
            const now = state.meter && state.meter.session;
            if (sess.live && now && now.battleId != null && !ids.includes(now.battleId)) ids.push(now.battleId);
            const want = new Set(ids);
            const frames = state.record ? (await state.record.getAll("frames", "type", IDBKeyRange.only("timing"))).filter(f => f && f.type === "timing" && f.body && want.has(f.body.battleId)).map(f => f.body) : [];
            const live = state.meter && state.meter.pendingTiming && state.meter.pendingTiming();
            if (live && want.has(live.battleId)) frames.push(live);
            if (!frames.length) { alert(t("No action log for this session: it is kept for sessions recorded with version 0.2.31 or later.")); return; }
            // Each battle's times run from its own start; `battle` indexes `battles`, in the order they started.
            const startOf = {};
            for (const c of frames) startOf[c.battleId] = Math.min(startOf[c.battleId] ?? Infinity, num(c.startAt));
            const battles = Object.entries(startOf).map(([battleId, startAt]) => ({ battleId: Number.isFinite(Number(battleId)) ? Number(battleId) : battleId, startAt })).sort((a, b) => a.startAt - b.startAt);
            const bIdx = {}; battles.forEach((b, i) => { bIdx[b.battleId] = i; });
            const players = [], kinds = [], pIdx = {}, kIdx = {}, rows = [];
            const idx = (list, map, v) => { if (map[v] == null) { map[v] = list.length; list.push(v); } return map[v]; };
            // A chunk stored twice (kept by a checkpoint, then stored again before the next one) adds nothing: the same
            // action at the same moment by the same player is one row.
            const seen = new Set();
            for (const c of frames) { const b = bIdx[c.battleId] ?? bIdx[Number(c.battleId)], s0 = startOf[c.battleId];
                for (const r of c.rows || []) { const row = [b, num(c.startAt) - s0 + r[0], r[1], idx(players, pIdx, (c.players || [])[r[2]] || `#${r[2]}`), idx(kinds, kIdx, (c.kinds || [])[r[3]] || "?"), r[4]];
                    const key = row.slice(0, 5).join("|"); if (seen.has(key)) continue; seen.add(key); rows.push(row); } }
            rows.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
            const where = String(sess.zone || "session").split("/").pop().replace(/[^\w-]+/g, "_"), tier = sess.tier != null ? `-T${sess.tier}` : "";
            download(`metz-timing-${where}${tier}-${stamp()}.json`, JSON.stringify({ schema: "metz-dungeon-stats/timing-2", version: VERSION, exportedAt: serverNow(), character: state.characterName || null,
                zone: sess.zone || null, tier: sess.tier ?? null, coverage: { battlesPicked: want.size, battlesWithLog: battles.length }, battles, columns: ["battle", "msSinceBattleStart", "wave", "player", "kind", "intervalMs"], players, kinds, rows }));
        }
        function exportDamageSession() {
            const sess = dmgShown; if (!sess) return;
            const where = String(sess.zone || "session").split("/").pop().replace(/[^\w-]+/g, "_"), tier = sess.tier != null ? `-T${sess.tier}` : "";
            download(`metz-damage-${where}${tier}-${stamp()}.json`, JSON.stringify({ schema: "metz-dungeon-stats/damage-session-1", version: VERSION, exportedAt: serverNow(),
                character: state.characterName || null, picked: dmgPick, session: sess }));
        }
        // Ctrl+click (Cmd on a Mac) on a table row, the meters' player rows included (operator, 2026-11-23): the row as
        // one line in the game's chat input, from the visible column headers and values in the order shown.
        let chatOut = null;
        function rowChatLine(tr) {
            const table = tr.closest("table"); const head = table && table.tHead && table.tHead.rows[0]; if (!head) return "";
            if (tr.cells.length === 1 && tr.cells[0].colSpan > 1) return "";
            const heads = [...head.children], cells = [...tr.cells], parts = [];
            for (let i = 0; i < cells.length; i++) {
                const th = heads[i], td = cells[i]; if (!th || !td || th.hidden || td.hidden || getComputedStyle(td).display === "none") continue;
                if (td.querySelector("button") && !td.textContent.replace(/\s+/g, "").replace(/(Sell|Keep…|Shop|Buy|Done|Value…)/g, "")) continue;
                const label = (th.firstChild && th.firstChild.nodeType === 3 ? th.firstChild.textContent : th.textContent).trim(); const value = td.innerText.replace(/\s*\n\s*/g, "; ").replace(/\s+/g, " ").trim();
                if (!value || value === "–") continue;
                parts.push(i === 0 || !label ? value : `${label} ${value}`);
            }
            return parts.join(" · ");
        }
        // Which detail folds are open (damage taken, healed): kept here so a redraw keeps them, shared by every player.
        // Every popup and every opened player starts the same way (operator, 2026-11-23): damage dealt open, damage taken
        // and healing folded, no source opened.
        const METER_FOLDS = ["abilities"];
        const metFolds = new Set(METER_FOLDS);
        // A click on a meter cell opens the details with only that column's section unfolded (operator, 2026-11-23):
        // Taken its damage taken, Healed its healing, Deaths its deaths; the name and the rest, damage dealt.
        const COL_FOLD = { taken: "taken", healed: "healed", deaths: "deaths" };
        function metFoldsFor(e) { const td = e.target.closest("td"), table = td && td.closest("table.mds-meter"), th = table && table.tHead && table.tHead.rows[0].cells[td.cellIndex]; const k = th && COL_FOLD[th.dataset.mcol]; if (k) { metFolds.clear(); metFolds.add(k); } }
        const metFoldsReset = () => { metFolds.clear(); for (const k of METER_FOLDS) metFolds.add(k); metSubs.clear(); };
        function metSubClick(e) { const tr = e.target.closest("tr[data-sub]"); if (!tr) return false; const k = tr.dataset.sub; if (metSubs.has(k)) metSubs.delete(k); else metSubs.add(k); return true; }
        function metFoldClick(e) { const sm = e.target.closest("summary[data-fold]"); if (!sm) return false; e.preventDefault(); const k = sm.dataset.fold; if (metFolds.has(k)) metFolds.delete(k); else metFolds.add(k); sm.parentElement.open = metFolds.has(k); return true; }
        const dmgExpanded = new Set();
        // The Damage tab redraws every second and on every battle message (operator, 2026-11-28: with days of sessions
        // saved the tab lagged). The sorted list and the totals per place are rebuilt only when what they are made of
        // changes: the saved sessions (array, count, newest id) or the partial runs (their count, pieces and last hit).
        const damageSig = () => { const d = state.damage, last = d.length ? d[d.length - 1] : null, pa = isObj(state.meta.damagePartial) ? Object.values(state.meta.damagePartial) : [];
            return [d.length, last ? last.id : "", pa.length, pa.reduce((x, a) => x + num(a.pieces || 1) + num(a.whole), 0), pa.reduce((x, a) => Math.max(x, num(a.lastAt)), 0)].join("|"); };
        let dmgListCache = null, dmgTotCache = null;
        function damageSessions() {
            const sig = damageSig();
            if (!dmgListCache || dmgListCache.arr !== state.damage || dmgListCache.sig !== sig) dmgListCache = { arr: state.damage, sig, list: state.damage.slice().sort((a, b) => num(b.endAt || b.at) - num(a.endAt || a.at)) };
            return dmgListCache.list;
        }
        // All seen, per place and tier: every whole session plus the pieces kept out of the session list.
        function damageTotals() {
            const sig = damageSig();
            if (dmgTotCache && dmgTotCache.arr === state.damage && dmgTotCache.sig === sig) return dmgTotCache.list;
            const by = new Map();
            const slot = (zone, tier) => { const k = `${zone || "?"}|${tier ?? ""}`; let t = by.get(k); if (!t) by.set(k, t = { id: `all:${k}`, aggregate: true, zone: zone || null, tier: tier ?? null, players: {}, runs: 0, pieces: 0 }); return t; };
            for (const e of state.damage) { const t = slot(e.zone, e.tier); meterAdd(t, e); t.runs++; }
            for (const a of Object.values(isObj(state.meta.damagePartial) ? state.meta.damagePartial : {})) { const t = slot(a.zone, a.tier); meterAdd(t, a); t.runs += num(a.whole); t.pieces += a.whole ? num(a.pieces) : a.pieces || 1; }
            const list = [...by.values()].sort((a, b) => num(b.lastAt) - num(a.lastAt));
            dmgTotCache = { arr: state.damage, sig, list };
            return list;
        }
        // Drawn by the panel's render and on every battle message: translated after each pass.
        function renderDamage() {
            const fresh = !dmgHtml, changed = renderDamagePane() || [];
            const pane = els["mds-dmg-meter"] && els["mds-dmg-meter"].closest(".mds-pane");
            if (fresh && pane) localize(pane); else for (const el of changed) localize(el);
        }
        function renderDamagePane() {
            if (!els["mds-dmg-meter"]) return;
            const changed = [];
            const live = state.meter.snapshot(serverNow()), list = damageSessions(), totals = damageTotals();
            const plain = h => h.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"');
            const isRun = s => !!(s.zone && ref.dungeons[s.zone]);
            // Current run (0.2.29, operator): the combat session -- the battle card's All runs total with the run in
            // progress added in, the way the card builds it; copied only when it is shown.
            const st = streakShown();
            const sitting = () => {
                const x = JSON.parse(JSON.stringify(st)), s0 = state.meter.session;
                if (s0 && `${s0.zone || "?"}|${s0.tier ?? ""}` === st.key) { const gap = num(s0.startAt) - num(st.lastAt); if (gap > 0 && gap < 120e3) x.combatMs = num(x.combatMs) + gap; x.liveNew = !(x.ids || []).includes(s0.battleId); state.meter.addLive(x, serverNow(), false); x.live = true; }
                return x;
            };
            const label = s => s.streak ? `${t("Current run")} · ${plain(meterWhere(s))} · ${meterResult(s)}`
                : s.live ? `${t(isRun(s) ? "Current run" : "Current session")} · ${plain(meterWhere(s))} · ${meterResult(s)}`
                : s.aggregate ? `${plain(meterWhere(s))} · ${meterResult(s)}`
                : `${fmtTime(num(s.endAt || s.at))} · ${plain(meterWhere(s))} · ${meterResult(s)} · ${fmtDur(num(s.combatMs))}`;
            // Grouped: what is happening now, the totals per place (every run seen, whole or in part), the saved runs.
            const groups = [[t("Now"), st ? [["live", label({ ...st, live: !!live })]] : live ? [["live", label(live)]] : []], [t("Totals per place (every run seen, full or in part)"), totals.map(x => [x.id, label(x)])], [t(list.some(isRun) ? "Saved runs (seen from start to end), newest first" : "Saved sessions (seen from start to end), newest first"), list.slice(0, 300).map(e => [e.id, label(e)])]];
            const opts = groups.flatMap(g => g[1]);
            const known = id => list.some(e => e.id === id) || totals.some(t => t.id === id);
            if (dmgPick === "live" && !live && !st) dmgPick = list.length ? list[0].id : totals.length ? totals[0].id : "live";
            if (dmgPick !== "live" && !known(dmgPick)) dmgPick = live ? "live" : list.length ? list[0].id : totals.length ? totals[0].id : "live";
            const sel = els["mds-dmg-pick"], optKey = opts.map(o => o.join("|")).join("\n") + "\n" + dmgPick;
            if (sel.dataset.key !== optKey) { sel.innerHTML = groups.filter(g => g[1].length).map(([name, o]) => `<optgroup label="${esc(name)}">${o.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join("")}</optgroup>`).join("") || `<option value="live">No sessions yet</option>`; sel.value = dmgPick; sel.dataset.key = optKey; changed.push(sel); }
            const s = dmgPick === "live" ? (st ? sitting() : live) : list.find(e => e.id === dmgPick) || totals.find(t => t.id === dmgPick) || null;
            dmgShown = s;
            const html = meterView(s, dmgExpanded), head = s ? meterHead(s) : "No battle seen yet. Fight a wave with the script running and the meter fills in.";
            if (html + head !== dmgHtml) { morph(els["mds-dmg-meter"], html); morph(els["mds-dmg-head"], head); dmgHtml = html + head; changed.push(els["mds-dmg-meter"], els["mds-dmg-head"]); }
            const me = state.characterName, sessKey = `${list.length}|${list.length ? list[0].id : ""}|${dmgPick}|${me}`;
            if (s && s.aggregate) els["mds-dmg-head"].title = "Every whole session here plus the runs seen only in part (joined mid-run, or a wave missed): useful for averages, not kept as sessions of their own"; else els["mds-dmg-head"].title = "";
            if (sessKey !== dmgSessKey) {
                dmgSessKey = sessKey;
                els["mds-dmg-sessions"].innerHTML = list.map(e => {
                    const total = sessTotal(e), mine = e.players && e.players[me] ? e.players[me].dealt : null, c = e.check || {};
                    return `<tr data-sid="${esc(e.id)}" class="${e.id === dmgPick ? "sel" : ""}"><td class="t">${fmtTime(num(e.endAt || e.at))}</td><td class="t">${meterWhere(e)}</td><td>${esc(meterResult(e))}</td><td>${fmtDur(num(e.combatMs))}</td><td>${e.waves}</td><td>${fmtN(total)}</td><td>${fmtInt(Math.round(total / sessSecs(e)))}</td><td>${mine == null ? "–" : fmtN(mine)}</td><td>${mine == null ? "–" : pct1(mine, total)}</td><td>${c.balanced || 0}/${c.waves || 0}</td></tr>`;
                }).join("") || `<tr><td colspan="10" class="t">No sessions saved yet.</td></tr>`;
                changed.push(els["mds-dmg-sessions"]);
            }
            return changed;
        }
        // The block under the game's battle cards: the session in progress, or the last one for ten minutes after it.
        // It sits after the panel's info area (BattlePanel_battlePanel > battleArea, infoArea in the game's bundle).
        const BM_KEY = PANEL_KEY + "-battlemeter", BM_MODE_KEY = PANEL_KEY + "-battlemeter-mode";
        const bmOn = () => { try { return localStorage.getItem(BM_KEY) !== "off"; } catch (_e) { return true; } };
        // All runs (the default): the running total since the party went into combat. This run: the session alone.
        const bmPerRun = () => { try { return localStorage.getItem(BM_MODE_KEY) === "run"; } catch (_e) { return false; } };
        // Off (0.2.103, operator 2026-12-30: a party member "turns it on and off sometimes. this should be visual display
        // only, still recording in the background"): the meter is a line with a Show button, in the same place, so turning
        // it back on is one click here. The tick in Settings still takes the whole block away.
        const BM_SHUT_KEY = PANEL_KEY + "-battlemeter-shut";
        const bmShut = () => { try { return localStorage.getItem(BM_SHUT_KEY) === "1"; } catch (_e) { return false; } };
        const bmExpanded = new Set();
        let bmEl = null, bmHtml = "", bmPop = null, bmPopName = null, bmPopHtml = "";
        // Where the popup has been dragged to, from the middle (operator, 2026-11-23); kept for the next player's.
        const bmPopPos = { x: 0, y: 0 };
        // The card resizes from its corner (operator, 2026-11-23); the size is part of its markup, like the offset, so
        // a redraw keeps it, and it is kept per browser. A double-click on the header gives back the usual size.
        const POP_SIZE_KEY = PANEL_KEY + "-popsize";
        let bmPopSize = { w: "", h: "" };
        try { const v = JSON.parse(localStorage.getItem(POP_SIZE_KEY) || "null"); if (v && /^\d+(\.\d+)?px$/.test(v.w || "0px") && /^\d+(\.\d+)?px$/.test(v.h || "0px")) bmPopSize = { w: v.w || "", h: v.h || "" }; } catch (_e) { /* the usual size */ }
        let popWatch = null, popWatched = null;
        function popObserve(card) {
            if (!card || card === popWatched || typeof ResizeObserver !== "function") return;
            if (popWatch) popWatch.disconnect();
            popWatched = card;
            popWatch = new ResizeObserver(() => {
                const w = card.style.width || "", h = card.style.height || ""; if (w === bmPopSize.w && h === bmPopSize.h) return;
                bmPopSize = { w, h }; try { localStorage.setItem(POP_SIZE_KEY, JSON.stringify(bmPopSize)); } catch (_e) { /* fine */ }
            });
            popWatch.observe(card);
        }
        function bmPopClose() { bmPopName = null; bmPopHtml = ""; if (bmPop) bmPop.hidden = true; }
        function bmPopRender(s) {
            if (!bmPopName) { if (bmPop) bmPop.hidden = true; return; }
            if (!bmPop) {
                bmPop = document.createElement("div"); bmPop.id = "mds-bm-pop"; bmPop.hidden = true;
                // Dragged by its header (not the close button); double-click the header to put it back in the middle.
                // The offset is part of the card's markup, so the in-place redraw keeps it.
                bmPop.addEventListener("pointerdown", e => {
                    const headEl = e.target.closest(".mds-pop-head"); if (!headEl || e.button !== 0 || e.target.closest("button")) return;
                    const card = bmPop.querySelector(".mds-pop-card"); if (!card) return;
                    e.preventDefault();
                    const sx = e.clientX, sy = e.clientY, ox = bmPopPos.x, oy = bmPopPos.y, r = card.getBoundingClientRect();
                    const move = ev => {
                        // Keep at least 60 px of the header on screen.
                        const nx = Math.max(-r.left - r.width + 60 + ox, Math.min(innerWidth - r.left - 60 + ox, ox + ev.clientX - sx));
                        const ny = Math.max(-r.top + oy, Math.min(innerHeight - r.top - 30 + oy, oy + ev.clientY - sy));
                        bmPopPos.x = Math.round(nx); bmPopPos.y = Math.round(ny);
                        card.style.transform = `translate(${bmPopPos.x}px,${bmPopPos.y}px)`;
                    };
                    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); bmPopHtml = ""; };
                    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
                });
                bmPop.addEventListener("dblclick", e => { if (!e.target.closest(".mds-pop-head") || e.target.closest("button")) return; bmPopPos.x = 0; bmPopPos.y = 0; bmPopSize = { w: "", h: "" }; try { localStorage.removeItem(POP_SIZE_KEY); } catch (_e) { /* fine */ } bmPopHtml = ""; renderBattleMeter(); });
                bmPop.addEventListener("click", e => { if (metFoldClick(e)) return; if (metSubClick(e)) { bmPopHtml = ""; renderBattleMeter(); return; } if (e.target === bmPop || e.target.closest("button[data-pop=close]")) bmPopClose(); });
                document.addEventListener("keydown", e => { if (e.key === "Escape" && bmPopName) bmPopClose(); });
                document.body.appendChild(bmPop);
            }
            const p = s && s.players && s.players[bmPopName], secs = sessSecs(s), total = sessTotal(s);
            const sub = p ? fixSlots(esc(t("{dmg} damage · {share} of the party · {dps} DPS · {taken} taken · {healed} healed", { dmg: "\u00011\u0001", share: "\u00012\u0001", dps: "\u00013\u0001", taken: "\u00014\u0001", healed: "\u00015\u0001" })), [[fmtN(p.dealt), 6.2], [pct1(p.dealt, total), 5.2], [fmtInt(Math.round(p.dealt / secs)), 5.2], [fmtN(p.taken), 5.4], [fmtN(p.healed), 5.4]]) + esc(p.deaths ? " · " + t(p.deaths === 1 ? "{n} death" : "{n} deaths", { n: p.deaths }) : "") : "";
            const html = `<div class="mds-pop-card" role="dialog" aria-label="${esc(bmPopName)}'s damage" style="transform:translate(${bmPopPos.x}px,${bmPopPos.y}px);${bmPopSize.w ? `width:${bmPopSize.w};` : ""}${bmPopSize.h ? `height:${bmPopSize.h};` : ""}"><div class="mds-pop-head"><strong translate="no">${esc(bmPopName)}</strong><small>${sub}</small><button type="button" data-pop="close" title="Close (Esc)">×</button></div>${p ? meterDetail(p, secs, s, bmPopName) : `<p>Nothing for ${esc(bmPopName)} in this session.</p>`}</div>`;
            if (html !== bmPopHtml) { morph(bmPop, html); bmPopHtml = html; localize(bmPop); }
            bmPop.hidden = false;
            popObserve(bmPop.querySelector(".mds-pop-card"));
        }
        // The line between the players and the monsters in the battle window, as a drag handle (operator, 2026-11-23).
        // The game gives both sides `flex: 1 1` inside BattlePanel_battleArea (read in its stylesheet); a chosen split
        // is one style rule (players `flex: 0 0 N%`, monsters the rest), so the game redrawing the panel cannot undo
        // it, and a handle of ours sits on the line. Kept per browser; double-click the line for the even split.
        // Independent of the damage meter.
        const SPLIT_KEY = PANEL_KEY + "-battlesplit";
        let splitPct = null, splitEl = null, splitStyle = null, splitDragging = false;
        try { const v = Number(localStorage.getItem(SPLIT_KEY)); if (v >= 15 && v <= 85) splitPct = v; } catch (_e) { splitPct = null; }
        function applySplit() {
            if (!splitStyle) { splitStyle = document.createElement("style"); splitStyle.id = "mds-split-style"; document.documentElement.appendChild(splitStyle); }
            const css = splitPct == null ? "" : `[class*="BattlePanel_battleArea__"]>[class*="BattlePanel_playersArea__"]{flex:0 0 ${splitPct}% !important}[class*="BattlePanel_battleArea__"]>[class*="BattlePanel_monstersArea__"]{flex:1 1 0 !important}[class*="BattlePanel_battleArea__"]::after{left:${splitPct}% !important}`; // the game's own line is battleArea::after at left:50% (its stylesheet)
            if (splitStyle.textContent !== css) splitStyle.textContent = css;
            if (splitEl) splitEl.style.left = `calc(${splitPct == null ? 50 : splitPct}% - 5px)`;
        }
        // The game's battle panel, kept while it stays on the page (2026-11-28, operator's diagnostics: five jobs each
        // searched the whole page by partial class name every second). Not on the page: looked for again at most
        // twice a second.
        let bpEl = null, bpMissAt = 0;
        function battlePanel() {
            if (bpEl && bpEl.isConnected) return bpEl;
            bpEl = null; const now = performance.now(); if (now - bpMissAt < 500) return null;
            bpEl = document.querySelector('[class*="BattlePanel_battlePanel__"]'); if (!bpEl) bpMissAt = now; return bpEl;
        }
        const battleFind = sel => { const bp = battlePanel(); return bp ? bp.querySelector(sel) : null; };
        function battleSplit() {
            const area = battleFind('[class*="BattlePanel_battleArea__"]');
            if (!area) { if (splitEl && splitEl.isConnected && !splitDragging) splitEl.remove(); return; }
            if (!splitEl) {
                splitEl = document.createElement("div"); splitEl.id = "mds-split"; splitEl.setAttribute("translate", "no");
                splitEl.addEventListener("pointerdown", e => {
                    if (e.button !== 0) return;
                    const host = splitEl.parentElement; if (!host) return;
                    e.preventDefault(); splitDragging = true; splitEl.classList.add("dragging");
                    const move = ev => { const r = host.getBoundingClientRect(); if (!(r.width > 0)) return; splitPct = Math.max(15, Math.min(85, Math.round((ev.clientX - r.left) / r.width * 1000) / 10)); applySplit(); };
                    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); splitDragging = false; splitEl.classList.remove("dragging"); try { if (splitPct != null) localStorage.setItem(SPLIT_KEY, String(splitPct)); } catch (_e) { /* fine */ } };
                    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
                });
                splitEl.addEventListener("dblclick", () => { splitPct = null; try { localStorage.removeItem(SPLIT_KEY); } catch (_e) { /* fine */ } applySplit(); });
            }
            const title = t("Drag to resize the players' and monsters' sides; double-click for an even split");
            if (splitEl.title !== title) splitEl.title = title;
            if (splitEl.parentElement !== area) area.appendChild(splitEl);
            applySplit();
        }
        // The dungeon's entry key and chest key(s) in the battle window's bottom frame, left of Consumables (operator,
        // 2026-11-23): the game's small item tile with the count held, and under it how long they last at this
        // dungeon's average run time (fails counted in), in the form and colours Toolasha uses for consumables
        // (10 px, grey; amber and red by the hours in Settings). An entry key goes one a chest award (keysPerRun, Drop Quantity included); a chest key goes one a chest,
        // at the chests per run this record has seen for that key (1 until a run is seen). Hovering the entry key
        // lists the party's counts from the newest party key-count message. Dungeons only.
        let bkEl = null, bkHtml = "";
        function runwayText(sec) {
            if (!Number.isFinite(sec)) return "–"; if (sec <= 0) return "0m";
            if (sec < 3600) return `${Math.ceil(sec / 60)}m`;
            if (sec < 86400) { const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60); return m ? `${h}h ${m}m` : `${h}h`; }
            const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600); return h ? `${d}d ${h}h` : `${d}d`;
        }
        // Amber under 72 hours, red under 24 (operator, 2026-11-23); both can be changed in Settings, per browser.
        const KEYH_KEY = PANEL_KEY + "-keyhours-";
        function keyHours(which) { let v = NaN; try { const raw = localStorage.getItem(KEYH_KEY + which); if (raw != null && raw !== "") v = Number(raw); } catch (_e) { v = NaN; } return v >= 0 ? v : which === "red" ? 24 : 72; }
        const runwayColor = (sec, calm = "#888") => (!Number.isFinite(sec) ? calm : sec < keyHours("red") * 3600 ? "#ff6b6b" : sec < keyHours("amber") * 3600 ? "#f0a830" : calm);
        // This dungeon's average run time: this tier's runs when the record has any, else every run of the dungeon.
        let zoneRunsMemo = null;
        function zoneRuns(zone) {
            const tier = currentTier(), d = getDerived();
            if (zoneRunsMemo && zoneRunsMemo.d === d && zoneRunsMemo.zone === zone && zoneRunsMemo.tier === tier) return zoneRunsMemo.out;
            const out = zoneRunsCalc(zone, tier, d); zoneRunsMemo = { d, zone, tier, out }; return out;
        }
        function zoneRunsCalc(zone, tier, d) {
            const runs = (d.runs || []).filter(r => r.zone === zone && (r.result === "clear" || r.result === "fail") && r.durationMs > 0);
            const mine = runs.filter(r => r.tier === tier), used = mine.length ? mine : runs;
            // Entry keys a run takes: the game charges one for every chest award, and Drop Quantity (the community
            // buff above all) adds awards (operator, 2026-11-26: "we overlooked Community Buff Drop Quantity's effect on
            // entry key consumption"). Measured, not assumed: the awards these runs got (a dungeon's chests come
            // together, so the most numerous of them in a run), fails counted as none, over the runs. 1 until a run is seen.
            const chests = (ref.dungeons[zone] && ref.dungeons[zone].chests) || [];
            const awards = r => Math.max(0, ...chests.map(c => (r.chests || []).filter(x => x.item === c).reduce((a, x) => a + (Number(x.qty) || 0), 0)));
            const keysPerRun = used.length ? used.reduce((a, r) => a + awards(r), 0) / used.length || 1 : 1;
            return { used, avgMs: used.length ? used.reduce((a, r) => a + r.durationMs, 0) / used.length : null, keysPerRun };
        }
        // Who in the party runs out of entry keys first, and when (operator, 2026-11-23): the fewest keys in the newest
        // party key-count message, at the dungeon's average run time. Amber under 72 hours and red under 24 unless changed in Settings (red at 3 keys or fewer while no run time is known).
        // Shown in the damage meter's header; in the Keys label when the meter is hidden or switched off.
        function keysWarning() {
            const zone = currentDungeonZone(); const pk = zone && ref.dungeons[zone] && state.partyKeys ? state.partyKeys.counts : null;
            const rows = pk ? Object.entries(pk).filter(([, k]) => Number.isFinite(k)) : []; if (!rows.length) return "";
            const [name, k] = rows.reduce((a, b) => (b[1] < a[1] ? b : a));
            const { avgMs, keysPerRun } = zoneRuns(zone); const sec = avgMs != null ? k / keysPerRun * avgMs / 1000 : NaN;
            const color = k <= 0 || (avgMs == null && k <= 3) ? "#ff6b6b" : runwayColor(sec, "#8fa3b0");
            const text = k <= 0 ? t("{name} is out of keys", { name }) : avgMs != null ? t("{name} out of keys in {time}", { name, time: runwayText(sec) }) : t("{name} has {n} keys", { name, n: k.toLocaleString() });
            const tip = [t("Party entry keys")].concat(rows.slice().sort((a, b) => a[1] - b[1]).map(([nm, n]) => `${nm}: ${n.toLocaleString()}${avgMs != null ? ` (${runwayText(n / keysPerRun * avgMs / 1000)})` : ""}`)).join(String.fromCharCode(10));
            return `<span class="mds-keywarn" translate="no" style="color:${color}" data-mds-tip="${esc(tip)}">${color === "#ff6b6b" ? "⚠ " : ""}${esc(text)}</span>`;
        }
        // Who in the party runs out of a consumable first (operator, 2026-11-23): per player and item, the count held
        // over the rate used since this page first saw it (10 minutes and one use at least), same colours and places
        // as the key line; an item at zero is always red. The tooltip lists each member's soonest item.
        function consWarning() {
            const all = [];
            for (const [name, rec] of Object.entries(state.partyCons || {})) for (const [item, r] of Object.entries(rec)) {
                const sec = consSec(r); if (sec != null) all.push({ name, item, count: Math.max(0, r.count), sec });
            }
            if (!all.length) return "";
            all.sort((a, b) => a.sec - b.sec);
            const x = all[0], color = x.sec <= 0 ? "#ff6b6b" : runwayColor(x.sec, "#8fa3b0");
            const text = x.sec <= 0 ? t("{name} is out of {item}", { name: x.name, item: itemName(x.item) }) : t("{name} out of {item} in {time}", { name: x.name, item: itemName(x.item), time: runwayText(x.sec) });
            const first = []; for (const r of all) if (!first.some(f => f.name === r.name)) first.push(r);
            const tip = [t("Party consumables")].concat(first.map(r => `${r.name}: ${itemName(r.item)} ${r.count.toLocaleString()} (${runwayText(r.sec)})`)).join(String.fromCharCode(10));
            return `<span class="mds-keywarn" translate="no" style="color:${color}" data-mds-tip="${esc(tip)}">${color === "#ff6b6b" ? "⚠ " : ""}${esc(text)}</span>`;
        }
        // Our own tooltip for the battle window's keys, consumables and warning lines (operator, 2026-11-23: the
        // browser's title tooltip takes about a second and cannot be made faster). Shown at once on hover, below the
        // element so the game's own item tooltip above it stays clear (above only when there is no room below), text from data-mds-tip, kept current while it is open.
        let tipEl = null, tipFor = null;
        // Under a consumable tile Toolasha writes its own time line: the tooltip starts below that row.
        function tipBottom(el, r) {
            let b = r.bottom; const frame = el.closest('[class*="BattlePanel_combatConsumables__"]');
            if (frame) for (const x of frame.querySelectorAll(".mwi-combat-consumable-timer")) b = Math.max(b, x.getBoundingClientRect().bottom);
            return b;
        }
        function tipPlace() {
            if (!tipFor || !tipFor.isConnected || !tipFor.getAttribute("data-mds-tip")) { tipFor = null; if (tipEl) tipEl.hidden = true; return; }
            const text = tipFor.getAttribute("data-mds-tip"); if (tipEl.textContent !== text) tipEl.textContent = text;
            tipEl.hidden = false;
            const r = tipFor.getBoundingClientRect(), w = tipEl.offsetWidth, h = tipEl.offsetHeight;
            const left = Math.max(4, Math.min(window.innerWidth - w - 4, r.left + r.width / 2 - w / 2)), bottom = tipBottom(tipFor, r), top = bottom + 6 + h <= window.innerHeight - 4 || r.top - h - 6 < 4 ? bottom + 6 : r.top - h - 6;
            tipEl.style.left = `${Math.round(left)}px`; tipEl.style.top = `${Math.round(top)}px`;
        }
        document.addEventListener("mouseover", e => {
            const el = e.target && e.target.closest ? e.target.closest("[data-mds-tip]") : null; if (el === tipFor) return;
            tipFor = el;
            if (el && !tipEl) { tipEl = document.createElement("div"); tipEl.id = "mds-tip"; tipEl.setAttribute("translate", "no"); tipEl.hidden = true; document.body.appendChild(tipEl); }
            if (tipEl) tipPlace();
        }, true);
        // Seconds a tracked consumable lasts at the rate seen so far: 0 at none, null until 10 minutes and one use.
        const consSec = r => (r.count <= 0 ? 0 : r.t - r.t0 >= 600e3 && r.used > 0 ? r.count * (r.t - r.t0) / r.used / 1000 : null);
        // Hovering one of your own consumables in the bottom frame lists the party's item in the same slot (food 1-3,
        // drink 1-3) with the count held and the time it lasts (operator, 2026-11-23). By slot, so nobody's two HP
        // foods have to be matched to another's one. The game's own item tooltip still opens beside it.
        function consTips() {
            const frame = battleFind('[class*="BattlePanel_infoContainer__"] > [class*="BattlePanel_combatConsumables__"]'); if (!frame) return;
            const all = state.partyCons || {}, mine = all[state.characterName] || {};
            for (const el of frame.querySelectorAll('[class*="CombatConsumable_combatConsumable"]')) {
                const use = el.querySelector("use"), slug = use ? String(use.getAttribute("href") || use.getAttribute("xlink:href") || "").split("#")[1] : "";
                const me = slug ? mine["/items/" + slug] : null; let tip = "";
                if (me) {
                    const rows = [];
                    for (const [name, rec] of Object.entries(all)) for (const [item, r] of Object.entries(rec)) if (r.kind === me.kind && r.slot === me.slot) rows.push({ name, item, r, sec: consSec(r) });
                    rows.sort((a, b) => (a.sec == null ? Infinity : a.sec) - (b.sec == null ? Infinity : b.sec));
                    tip = [t(me.kind === "drink" ? "Party drink slot {n}" : "Party food slot {n}", { n: me.slot + 1 })].concat(rows.map(x => `${x.name}: ${itemName(x.item)} ${x.r.count.toLocaleString()} (${x.sec == null ? "–" : runwayText(x.sec)})`)).join(String.fromCharCode(10));
                }
                if ((el.getAttribute("data-mds-tip") || "") !== tip) { if (tip) el.setAttribute("data-mds-tip", tip); else el.removeAttribute("data-mds-tip"); }
            }
        }
        // The Consumables tab (operator, 2026-11-23): the whole party at a glance, one row a member, a column a slot:
        // the count held, with the time it lasts under it in the battle window's colours; entry keys beside them.
        let partyHtml = "";
        // Entry keys count in Cost / day only when ticked (operator, 2026-11-23: people usually want the food alone).
        const KEYCOST_KEY = PANEL_KEY + "-keycost";
        const keyCostOn = () => { try { return localStorage.getItem(KEYCOST_KEY) === "1"; } catch (_e) { return false; } };
        document.addEventListener("change", e => { if (!e.target || e.target.id !== "mds-keycost") return; try { localStorage.setItem(KEYCOST_KEY, e.target.checked ? "1" : "0"); } catch (_e) { /* fine */ } renderParty(); });
        document.addEventListener("click", e => { if (e.target && (e.target.id === "mds-keycost" || e.target.id === "mds-restock-keys")) e.stopPropagation(); }, true);
        // Restock has its own box (operator, 2026-11-23): keys in the restock cost, apart from keys in Cost / day.
        const RESTOCK_KEYS_KEY = PANEL_KEY + "-restockkeys";
        const restockKeysOn = () => { try { return localStorage.getItem(RESTOCK_KEYS_KEY) === "1"; } catch (_e) { return false; } };
        document.addEventListener("change", e => { if (!e.target || e.target.id !== "mds-restock-keys") return; try { localStorage.setItem(RESTOCK_KEYS_KEY, e.target.checked ? "1" : "0"); } catch (_e) { /* fine */ } renderParty(); });
        // Restock (operator, 2026-11-23): days of consumables to hold, 14 unless changed; the list copies as one line a
        // player for the party chat.
        const RESTOCK_KEY = PANEL_KEY + "-restockdays";
        const restockDays = () => { let v = NaN; try { v = Number(localStorage.getItem(RESTOCK_KEY)); } catch (_e) { v = NaN; } return v >= 1 && v <= 365 ? Math.round(v) : 14; };
        let restockLines = [], restockHtml = "";
        document.addEventListener("change", e => { if (!e.target || e.target.id !== "mds-restock-days") return; const v = Math.round(Number(e.target.value)); if (v >= 1 && v <= 365) { try { localStorage.setItem(RESTOCK_KEY, String(v)); } catch (_e) { /* fine */ } } renderParty(); });
        document.addEventListener("click", async e => {
            const b = e.target && e.target.id === "mds-restock-copy" ? e.target : null; if (!b) return;
            const text = restockLines.length ? [t("Restock for {n} days", { n: restockDays() })].concat(restockLines).join(String.fromCharCode(10)) : t("Nobody is short for {n} days", { n: restockDays() });
            try { await navigator.clipboard.writeText(text); } catch (_e) { W.prompt("Copy the restock list:", text); }
        });
        function renderParty() {
            const body = els["mds-partycons"]; if (!body) return;
            const withKeys = keyCostOn(), box = document.getElementById("mds-keycost"); if (box && box.checked !== withKeys) box.checked = withKeys;
            const days = restockDays(), dayBox = els["mds-restock-days"]; if (dayBox && document.activeElement !== dayBox && Number(dayBox.value) !== days) dayBox.value = String(days);
            const restock = []; restockLines = [];
            const restockKeys = restockKeysOn(), rbox = document.getElementById("mds-restock-keys"); if (rbox && rbox.checked !== restockKeys) rbox.checked = restockKeys;
            const all = state.partyCons || {}, zone = currentDungeonZone(), inDungeon = !!(zone && ref.dungeons[zone]);
            const zr = inDungeon ? zoneRuns(zone) : null, pk = inDungeon && state.partyKeys ? state.partyKeys.counts : null, avgMs = zr ? zr.avgMs : null, keysPerRun = zr ? zr.keysPerRun : 1;
            const names = [...new Set([...Object.keys(all), ...Object.keys(pk || {})])];
            const time = sec => `<small style="color:${sec == null ? "#888" : runwayColor(sec, "#8fa3b0")}">${sec == null ? "–" : runwayText(sec)}</small>`;
            // A day of it (operator, 2026-11-23): the number used a day at the tracked rate and its cost at the ask.
            const perDayText = v => (v >= 10 ? fmtInt(Math.round(v)) : v.toFixed(1));
            const daily = (perDay, price) => (perDay == null ? "" : `<small style="color:#8fa3b0">${esc(t("{n}/day", { n: perDayText(perDay) }))}${price != null ? " · " + fmtCoins(perDay * price) : ""}</small>`);
            const keyItem = inDungeon ? ref.dungeons[zone].keyItem : null, keyNow = keyItem && askOf(keyItem) == null ? recipePriceNow(keyItem) : null;
            // Entry keys at each player's crafted cost; the key's own ask only when a material has none.
            if (!state.loadoutSnaps) { try { const v = JSON.parse(localStorage.getItem("mds-loadouts-v1") || "null"); state.loadoutSnaps = v && v.who === state.characterName && v.snaps ? v.snaps : {}; } catch (_e) { state.loadoutSnaps = {}; } }
            const ownArt = (state.artisan["/action_types/crafting"] || {}).rate || 0;
            const keyPriceOf = name => { if (!keyItem) return null; const c = keyCraftCost(keyItem, (state.loadoutSnaps[name] || {}).dc, name === state.characterName ? ownArt : 0); return c != null ? c : askOf(keyItem) != null ? askOf(keyItem) : keyNow ? keyNow.unitCost : null; };
            const keysDay = avgMs > 0 ? 86400e3 / avgMs * keysPerRun : null;
            // An item's icon and count open it in the marketplace (operator, 2026-11-23).
            const mk = (item, inner) => (item && !(ref.items[item] && ref.items[item].tradable === false) ? `<a href="#" class="mds-mk" data-market="${esc(item)}">${inner}</a>` : inner);
            const html = names.map(name => {
                let total = 0, priced = 0, missing = false;
                const add = (perDay, price) => { if (perDay == null) return; if (price == null) { missing = true; return; } total += perDay * price; priced++; };
                const rec = all[name] || {}, cell = (kind, slot) => {
                    const hit = Object.entries(rec).find(([, r]) => r.kind === kind && r.slot === slot); if (!hit) return `<td>–</td>`;
                    const [item, r] = hit, perDay = r.t - r.t0 >= 600e3 && r.used > 0 ? r.used / (r.t - r.t0) * 86400e3 : null, price = askOf(item);
                    add(perDay, price);
                    return `<td title="${esc(itemName(item))}">${mk(item, icon(item) + Math.max(0, r.count).toLocaleString())}${time(consSec(r))}${daily(perDay, price)}</td>`;
                };
                const k = pk && pk[name] != null ? pk[name] : null, keyPrice = keyPriceOf(name);
                if (k != null && withKeys) add(keysDay, keyPrice);
                // Restock: what is missing for the chosen days, slot by slot.
                {
                    let cost = 0, any = false, gap = false; const parts = [];
                    const need = (item, count, perDay, price, counts) => {
                        if (perDay == null) return `<td>–</td>`;
                        const n = Math.max(0, Math.ceil(perDay * days - count)); any = true;
                        if (n > 0 && counts) { parts.push(`${n.toLocaleString()} ${itemName(item)}`); if (price == null) gap = true; else cost += n * price; }
                        return `<td title="${esc(itemName(item))}">${mk(item, icon(item) + n.toLocaleString())}${n > 0 && price != null ? `<small style="color:#8fa3b0">${fmtCoins(n * price)}</small>` : ""}</td>`;
                    };
                    const slot = (kind, i) => { const hit = Object.entries(rec).find(([, r]) => r.kind === kind && r.slot === i); if (!hit) return `<td>–</td>`; const [item, r] = hit; return need(item, Math.max(0, r.count), r.t - r.t0 >= 600e3 && r.used > 0 ? r.used / (r.t - r.t0) * 86400e3 : null, askOf(item), true); };
                    const keyCell = k != null && keyItem ? need(keyItem, k, keysDay, keyPrice, restockKeys) : `<td>–</td>`;
                    const cells2 = `${[0, 1, 2].map(i => slot("food", i)).join("")}${[0, 1, 2].map(i => slot("drink", i)).join("")}`;
                    restock.push(`<tr><td class="k" translate="no">${esc(name)}</td>${keyCell}${cells2}<td>${any ? fmtCoins(cost) + (gap ? "+" : "") : "–"}</td></tr>`);
                    if (parts.length) restockLines.push(`${name}: ${parts.join(", ")}`);
                }
                const cells = `${[0, 1, 2].map(i => cell("food", i)).join("")}${[0, 1, 2].map(i => cell("drink", i)).join("")}`;
                return `<tr><td class="k" translate="no">${esc(name)}</td><td>${k == null ? "–" : mk(keyItem, k.toLocaleString()) + time(avgMs != null ? k / keysPerRun * avgMs / 1000 : null) + daily(keysDay, keyPrice)}</td>${cells}<td>${priced ? fmtCoins(total) + (missing ? "+" : "") : "–"}</td></tr>`;
            }).join("") || `<tr><td colspan="9" class="t">No battle seen on this page yet.</td></tr>`;
            if (html !== partyHtml) { body.innerHTML = html; partyHtml = html; const pane = body.closest(".mds-pane"); if (pane) localize(pane); }
            const rs = restock.join("") || `<tr><td colspan="9" class="t">No battle seen on this page yet.</td></tr>`;
            if (els["mds-restock"] && rs !== restockHtml) { els["mds-restock"].innerHTML = rs; restockHtml = rs; }
        }
        // The average run time, between Consumables and Abilities (operator, 2026-12-26: "the average including the time
        // wasted on failed attempts"; the meter "is pretty busy already"). The same figure the keys go by: this dungeon
        // and tier's clears and fails, each a run.
        let baEl = null, baHtml = "";
        function battleAvg(zone, cons) {
            const { used, avgMs } = zone && cons ? zoneRuns(zone) : { used: [], avgMs: null };
            if (!zone || !cons || avgMs == null) { if (baEl && baEl.isConnected) baEl.remove(); return; }
            const clears = used.filter(r => r.result === "clear"), fails = used.length - clears.length;
            const clearMs = clears.length ? clears.reduce((a, r) => a + r.durationMs, 0) / clears.length : null;
            const tip = [`${t("Runs")}: ${used.length.toLocaleString()}`, `${t("Clears")}: ${clears.length.toLocaleString()}${clearMs != null ? ` (${fmtDur(clearMs)})` : ""}`];
            if (fails) tip.push(`${fails.toLocaleString()} ${t("failed")}`, t("{a} counting fails", { a: fmtDur(avgMs) }));
            const html = `<div class="mds-bk-label">${esc(t("Average run"))}</div><div class="mds-ba-time">${fmtDur(avgMs)}</div><div class="mds-ba-sub">${used.length.toLocaleString()} ${esc(t("Runs")).toLowerCase()}</div>`;
            if (!baEl) { baEl = document.createElement("div"); baEl.id = "mds-bavg"; baEl.setAttribute("translate", "no"); }
            if (baHtml !== html || !baEl.firstChild) { baEl.innerHTML = html; baHtml = html; }
            baEl.setAttribute("data-mds-tip", tip.join(String.fromCharCode(10)));
            if (cons.nextElementSibling !== baEl) cons.after(baEl);
        }
        // Run times in party chat (operator, 2026-12-26: "our own party chat run time numbers that activates when that
        // setting in toolasha is off"). Each key-count line is a run start, and gets that run's time once the run is
        // over: the record's own figure for the run that started at that line (a fail is marked). Display only: a span
        // added to the line. A line Toolasha has marked (data-processed, or its timer span) is left to Toolasha.
        // The page's lines are matched to the messages by order from the newest and by their counts, so no timestamp
        // format is parsed.
        // The running average beside each time (operator, 2026-12-26: "a running average time on those lines since the last
        // time combat stopped ... to include the time wasted on failed runs like every other average run time"): the
        // mean of the clears and fails, each a run, from the first run after combat last stopped up to this one. Combat
        // stopped where the record has a run that did not finish (cancelled), a change of dungeon or tier, or more than
        // a minute between one run's end and the next one's start.
        let chatAvgMemo = null;
        function chatRunAverages() {
            const d = getDerived(); if (chatAvgMemo && chatAvgMemo.d === d) return chatAvgMemo.map;
            const map = new Map(), all = (d.runs || []).filter(r => r.startAt > 0).slice().sort((a, b) => a.startAt - b.startAt);
            let prev = null, sum = 0, n = 0;
            for (const r of all) {
                const done = x => (x.result === "clear" || x.result === "fail") && x.durationMs > 0;
                if (prev && (!done(prev) || prev.zone !== r.zone || prev.tier !== r.tier || r.startAt - (prev.endAt != null ? prev.endAt : prev.startAt + prev.durationMs) > 60000)) { sum = 0; n = 0; }
                if (done(r)) { sum += r.durationMs; n++; map.set(r, sum / n); }
                prev = r;
            }
            chatAvgMemo = { d, map }; return map;
        }
        function chatRunTimes() {
            const lines = state.keyLines || []; if (!lines.length) return;
            const nodes = [...document.querySelectorAll('[class^="ChatMessage_chatMessage"]')].filter(el => !el.closest("#mds-root"));
            // 0.2.66: no "nothing changed, skip" shortcut. It keyed on the number of chat lines, and every full chat tab holds
            // the same 100: a pass made while another tab showed drew nothing, and the Party tab then looked unchanged
            // (operator's page, 2026-12-26). Each pass only touches a line whose time is missing or different.
            const re = /\[([^[\]]+?)\s*-\s*([\d,.\s]+)\]/g;
            const countsOf = el => { const out = {}; let x, any = false; const text = [...el.childNodes].filter(c => !(c.classList && (c.classList.contains("mds-chat-rt") || c.classList.contains("dungeon-timer-annotation") || c.classList.contains("dungeon-timer-average")))).map(c => c.textContent).join("");
                re.lastIndex = 0; while ((x = re.exec(text))) { const v = Number(x[2].replace(/\D/g, "")); if (!Number.isFinite(v)) continue; out[x[1].trim()] = v; any = true; } return any ? out : null; };
            const same = (a, b) => { const ka = Object.keys(a), kb = Object.keys(b); return ka.length === kb.length && ka.every(k => b[k] === a[k]); };
            const runs = (getDerived().runs || []).filter(r => (r.result === "clear" || r.result === "fail") && r.durationMs > 0);
            // 0.2.62 (operator, 2026-12-26: "printing on the wrong runs"): the time goes on the line that STARTED the run,
            // once that run has finished; 0.2.60 put it on the line that ended it.
            const avgOf = chatRunAverages();
            const labelOf = at => { let r = null; for (const x of runs) { const g = Math.abs(at - x.startAt); if (g <= 3000 && (!r || g < Math.abs(at - r.startAt))) r = x; } return r ? { text: r.result === "fail" ? `${t("failed")} ${fmtDur(r.durationMs)}` : fmtDur(r.durationMs), fail: r.result === "fail", avg: avgOf.get(r) } : null; };
            // each chat pane on its own: the same line can be drawn in more than one
            const groups = new Map(); for (const el of nodes) { const c = countsOf(el); if (!c) continue; const p = el.parentElement; if (!groups.has(p)) groups.set(p, []); groups.get(p).push({ el, c }); }
            for (const list of groups.values()) {
                let j = lines.length - 1;
                for (let i = list.length - 1; i >= 0 && j >= 0; i--) {
                    const { el, c } = list[i]; let k = j, hit = -1;
                    for (let step = 0; step < 4 && k >= 0; step++, k--) if (same(lines[k].counts, c)) { hit = k; break; }
                    const mine = el.querySelector(".mds-chat-rt");
                    if (hit < 0) { if (mine) mine.remove(); continue; }
                    j = hit - 1;
                    const theirs = el.dataset.processed === "1" || el.querySelector(".dungeon-timer-annotation, .dungeon-timer-average");
                    const lab = theirs ? null : labelOf(lines[hit].at);
                    if (!lab) { if (mine) mine.remove(); continue; }
                    const text = ` [${lab.text}]`, avg = lab.avg != null ? ` [${t("avg {a}", { a: fmtDur(lab.avg) })}]` : "", key = `${text}|${avg}`;
                    const span = mine || document.createElement("span");
                    if (span.dataset.k !== key) { span.textContent = text; if (avg) { const a = document.createElement("span"); a.className = "mds-chat-avg"; a.textContent = avg; span.appendChild(a); } span.dataset.k = key; }
                    span.className = "mds-chat-rt" + (lab.fail ? " mds-chat-fail" : "");
                    if (!mine) { span.setAttribute("translate", "no"); el.appendChild(span); }
                }
            }
        }
        function battleKeys() {
            const zone = currentDungeonZone(), dz = zone && ref.dungeons[zone];
            battleAvg(dz ? zone : null, dz ? battleFind('[class*="BattlePanel_infoContainer__"] > [class*="BattlePanel_combatConsumables__"]') : null);
            if (!dz) {
                // No keys outside a dungeon; with the meter hidden or off the consumables line still needs a place.
                const frame = battleFind('[class*="BattlePanel_infoContainer__"] > [class*="BattlePanel_combatConsumables__"]');
                const w = frame && !(bmOn() && meterEnabled()) ? consWarning() : "";
                if (!w) { if (bkEl && bkEl.isConnected) bkEl.remove(); return; }
                if (!bkEl) { bkEl = document.createElement("div"); bkEl.id = "mds-bkeys"; bkEl.setAttribute("translate", "no"); }
                const h = `<div class="mds-bk-label mds-bk-only">${w}</div>`;
                if (bkHtml !== h || !bkEl.firstChild) { bkEl.innerHTML = h; bkHtml = h; }
                if (frame.previousElementSibling !== bkEl) frame.before(bkEl);
                return;
            }
            const cons = dz && battleFind('[class*="BattlePanel_infoContainer__"] > [class*="BattlePanel_combatConsumables__"]');
            const base = cons && spriteBase();
            if (!cons || !base) { if (bkEl && bkEl.isConnected) bkEl.remove(); return; }
            const { used, avgMs, keysPerRun } = zoneRuns(zone);
            const items = []; if (dz.keyItem) items.push({ item: dz.keyItem, perRun: keysPerRun, entry: true });
            for (const c of dz.chests || []) {
                const key = ref.chestItems[c] && ref.chestItems[c].key; if (!key) continue;
                let row = items.find(x => x.item === key && !x.entry); if (!row) { row = { item: key, perRun: 0, chests: 0 }; items.push(row); }
                for (const r of used) for (const ch of (r.chests || [])) if (ch.item === c) row.chests += Number(ch.qty) || 0;
            }
            for (const x of items) if (!x.entry) x.perRun = used.length && x.chests > 0 ? x.chests / used.length : 1;
            const pk = state.partyKeys ? state.partyKeys.counts : null; // the newest message; a run joined part-way starts later than its key-count message, so no time guard
            const html = `<div class="mds-bk-label">${esc(t("Keys"))}${bmOn() && meterEnabled() ? "" : keysWarning() + consWarning()}</div><div class="mds-bk-grid">` + items.map(x => {
                const n = held(x.item), sec = avgMs != null ? n / x.perRun * avgMs / 1000 : NaN;
                const tip = [itemName(x.item), avgMs != null ? t("Lasts about {time} at {run} a run", { time: runwayText(sec), run: fmtDur(avgMs) }) : t("No run time for this dungeon yet")];
                if (x.entry && keysPerRun !== 1) tip.push(t("{n} entry keys a run (one for every chest award)", { n: keysPerRun.toFixed(2) }));
                if (x.entry && pk && Object.keys(pk).length) { tip.push("", t("Party entry keys")); for (const [name, k] of Object.entries(pk)) tip.push(`${name}: ${k.toLocaleString()}${avgMs != null ? ` (${runwayText(k / keysPerRun * avgMs / 1000)})` : ""}`); }
                return `<div class="mds-bk-cell" data-mds-tip="${esc(tip.join(String.fromCharCode(10)))}"><div class="mds-bk-tile"><svg aria-hidden="true"><use href="${base}#${x.item.split("/").pop()}"></use></svg><span>${n}</span></div><div class="mds-bk-time" style="color:${runwayColor(sec)}">${runwayText(sec)}</div></div>`;
            }).join("") + `</div>`;
            if (!bkEl) { bkEl = document.createElement("div"); bkEl.id = "mds-bkeys"; bkEl.setAttribute("translate", "no"); }
            if (bkHtml !== html || !bkEl.firstChild) { bkEl.innerHTML = html; bkHtml = html; }
            if (cons.previousElementSibling !== bkEl) cons.before(bkEl);
        }
        // The guild trial's player cards (operator, 2026-11-24). The game lays them out as columns of three beside the
        // large card, and a column that wraps keeps its three rows, so a wider window leaves the lower block as it
        // was. Here the columns are dissolved (display: contents) and the cards flow row by row around the large
        // card in a grid: pure CSS, no card is moved in the page. Sorting by class sets each card's CSS `order`.
        const TG_KEY = PANEL_KEY + "-trialgrid", TG_SORT_KEY = PANEL_KEY + "-trialsort";
        const TG_NAMES = { 1: "Stab", 2: "Slash", 3: "Smash", 4: "Ranged", 5: "Water", 6: "Nature", 7: "Fire" };
        // The picture on a class's label: an ability of that class from the game's own sprite.
        const TG_ICONS = { 1: "/abilities/impale", 2: "/abilities/cleave", 3: "/abilities/sweep", 4: "/abilities/quick_shot", 5: "/abilities/water_strike", 6: "/abilities/entangle", 7: "/abilities/fireball" };
        const tgOn = () => { try { return localStorage.getItem(TG_KEY) !== "off"; } catch (_e) { return true; } };
        const tgSort = () => { try { return localStorage.getItem(TG_SORT_KEY) !== "off"; } catch (_e) { return true; } };
        let tgHeadsHtml = "";
        function tgClear() {
            const html = document.documentElement;
            html.removeAttribute("data-mds-tg");
            // a card the Export script has ordered keeps its order (blanking it undid that script's sort until its next pass)
            for (const el of document.querySelectorAll("[data-mds-tgo]")) { if (!el.hasAttribute("data-mwi-export-tgo")) el.style.order = ""; el.removeAttribute("data-mds-tgo"); }
            for (const el of document.querySelectorAll("[data-mds-tgh],[data-mds-tgh2]")) { el.removeAttribute("data-mds-tgh"); el.removeAttribute("data-mds-tgh2"); for (const v of ["--mds-tgo", "--mds-tgo2", "--mds-tgc", "--mds-tgc2"]) el.style.removeProperty(v); }
            const heads = document.getElementById("mds-tg-heads"); if (heads) heads.remove();
            tgHeadsHtml = "";
        }
        // Layout (operator, 2026-11-24): the large card stands alone at the left (taken out of the flow, the grid is
        // padded by its width), so every row of small cards starts on the same line. With the sort on, the cards go
        // by class and then by name; each class starts with a label in a card's place, and a class that would not fit
        // in what is left of a row starts a new one, so a class is only split when it is longer than a row. The
        // label's place is an empty ::before / ::after of a dissolved column (a cell of the grid, nothing added to
        // the game's cards); the label itself, with its icon, is drawn over that place from a layer of our own.
        let tgGridEl = null, tgScanAt = -1e9;
        function trialGrid() {
            const html = document.documentElement, GRID = '[class*="BattlePanel_guildPartyArea"] [class*="MiniUnitGrid_miniUnitGrid"]';
            let grid = tgGridEl && tgGridEl.isConnected ? tgGridEl : battleFind(GRID);
            if (!grid && performance.now() - tgScanAt > 5000) { tgScanAt = performance.now(); grid = document.querySelector(GRID); }
            tgGridEl = grid;
            // The Export script groups the same cards from the published plan (2026-11-28); while it does, this stands down.
            // Its marker drops for a moment when the game rebuilds the panel between waves, so its style element (installed
            // once, never removed) is the test: taking over in that moment made the two scripts trade the sort (2026-11-30).
            if (!grid || !tgOn() || html.hasAttribute("data-mwi-export-tg") || document.getElementById("mwi-export-tg-style")) { if (html.hasAttribute("data-mds-tg")) tgClear(); return; }
            const cols = [...grid.children].filter(el => /MiniUnitGrid_miniUnitColumn/.test(String(el.className)));
            if (!cols.length) return;
            const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
            if (!html.hasAttribute("data-mds-tg")) {
                // Measured while the game's own layout still stands: a column is one card wide.
                const w = cols[0].getBoundingClientRect().width, lead = [...grid.children].find(el => /CombatUnit_combatUnit/.test(String(el.className)));
                const lr = lead ? lead.getBoundingClientRect() : { width: 0, height: 0 };
                if (!(w > 0)) return;
                html.style.setProperty("--mds-tg-w", w + "px"); html.style.setProperty("--mds-tg-pad", (lr.width ? lr.width + gap : 0) + "px"); html.style.setProperty("--mds-tg-leadh", lr.height + "px");
                html.setAttribute("data-mds-tg", "1");
            }
            const w = parseFloat(html.style.getPropertyValue("--mds-tg-w")) || 40, pad = parseFloat(html.style.getPropertyValue("--mds-tg-pad")) || 0;
            const sort = tgSort(), cards = [];
            for (const col of cols) for (const card of col.children) {
                let rank = 9, name = "";
                if (sort) {
                    const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
                    for (let n = walker.nextNode(); n; n = walker.nextNode()) { const text = n.nodeValue.trim(); if (!text) continue; if (!name) name = text; const r = classRank(text); if (r) { rank = r; name = text; break; } }
                }
                cards.push({ card, rank, name, i: cards.length });
            }
            const setOrder = (card, order) => { if (card.style.order !== order) { card.style.order = order; if (order) card.setAttribute("data-mds-tgo", "1"); else card.removeAttribute("data-mds-tgo"); } };
            let groups = [];
            if (sort) {
                cards.sort((x, y) => x.rank - y.rank || x.name.localeCompare(y.name, undefined, { sensitivity: "base" }) || x.i - y.i);
                for (const c of cards) { const g = groups[groups.length - 1]; if (g && g.rank === c.rank) g.cards.push(c.card); else groups.push({ rank: c.rank, cards: [c.card] }); }
            } else for (const c of cards) setOrder(c.card, "");
            // Which class goes where (operator, 2026-11-24: fill the empty space with classes that fit). Rows are
            // packed: the next class in class order opens a row, then the largest remaining class that fits whole in
            // what is left of the row follows it, and so on. A class longer than a row wraps; one that has to wrap
            // anyway carries on in the row in progress instead of opening a new one. A label is never a row's last place.
            const perRow = Math.max(2, Math.floor((grid.clientWidth - pad + gap) / (w + gap)));
            {
                const left = groups.slice(), placed = [];
                let at = 0;
                const put = (g, newRow) => { left.splice(left.indexOf(g), 1); g.newRow = newRow; if (newRow) at = 0; at = (at + g.cards.length + 1) % perRow; placed.push(g); };
                while (left.length) {
                    const g = left[0], size = g.cards.length + 1;
                    const inline = at > 0 && at < perRow - 1 && size > perRow;
                    put(g, at > 0 && !inline);
                    for (;;) {
                        if (!at || at >= perRow - 1) break;
                        const room = perRow - at, fit = left.filter(x => x.cards.length + 1 <= room).sort((x, y) => y.cards.length - x.cards.length)[0];
                        if (!fit) break;
                        put(fit, false);
                    }
                }
                groups = placed;
            }
            groups.forEach((g, n) => { g.seq = n + 1; g.n = g.cards.length; g.first = g.cards[0]; g.cards.forEach((card, k) => setOrder(card, String(g.seq * 1000 + k + 1))); });
            cols.forEach((col, n) => {
                for (const [attr, po, pc, g] of [["data-mds-tgh", "--mds-tgo", "--mds-tgc", groups[2 * n]], ["data-mds-tgh2", "--mds-tgo2", "--mds-tgc2", groups[2 * n + 1]]]) {
                    if (!g) { if (col.hasAttribute(attr)) { col.removeAttribute(attr); col.style.removeProperty(po); col.style.removeProperty(pc); } continue; }
                    const order = String(g.seq * 1000), start = g.newRow ? "1" : "auto";
                    if (!col.hasAttribute(attr)) col.setAttribute(attr, "1");
                    if (col.style.getPropertyValue(po) !== order) col.style.setProperty(po, order);
                    if (col.style.getPropertyValue(pc) !== start) col.style.setProperty(pc, start);
                }
            });
            // The labels, over the empty places: one card's pitch to the left of each class's first card.
            let layer = document.getElementById("mds-tg-heads");
            if (!groups.length) { if (layer) layer.remove(); tgHeadsHtml = ""; return; }
            if (!layer || layer.parentElement !== grid) { if (layer) layer.remove(); layer = document.createElement("div"); layer.id = "mds-tg-heads"; grid.appendChild(layer); tgHeadsHtml = ""; }
            const base = grid.getBoundingClientRect();
            const out = groups.map(g => {
                const r = g.first.getBoundingClientRect(), label = t(TG_NAMES[g.rank] || "Not seen yet");
                return `<div class="mds-tgh" title="${esc(label)}" style="left:${(r.left - base.left - w - gap).toFixed(1)}px;top:${(r.top - base.top).toFixed(1)}px;width:${w.toFixed(1)}px;height:${r.height.toFixed(1)}px">${TG_ICONS[g.rank] ? abilityIcon(TG_ICONS[g.rank]) : ""}<b>${esc(label)}</b><span>${g.n}</span></div>`;
            }).join("");
            if (out !== tgHeadsHtml) { layer.innerHTML = out; tgHeadsHtml = out; }
        }
        // The every-second pass's share of the meter (2026-11-28, operator: make the battle screen's redraws cheaper).
        function meterTick() {
            const key = `${meterRev}|${Math.floor(Date.now() / 30000)}|${!!battlePanel()}|${!!(bmEl && bmEl.isConnected)}|${open ? tab : ""}|${bmOn()}|${bmShut()}|${meterEnabled()}`;
            if (key === meterTickKey || performance.now() - meterLast < 1000) { meterTickKey = key; return; }
            meterTickKey = key; meterLast = performance.now();
            renderBattleMeter(); if (open && tab === "damage") renderDamage();
        }
        let bmStreakText = null;
        // The battle panel's height, kept by a ResizeObserver (2026-11-28, the operator's test set: reading it right after
        // the meter changed the page made the browser lay the page out again on every redraw, a quarter of the redraw).
        let bmRO = null, bmROHost = null, bmHostH = 0;
        function bmHostHeight(host) {
            if (bmROHost !== host) {
                if (bmRO) bmRO.disconnect(); bmRO = null; bmROHost = host; bmHostH = host.clientHeight;
                if (typeof ResizeObserver === "function") { bmRO = new ResizeObserver(es => { for (const e of es) bmHostH = e.target.clientHeight; }); bmRO.observe(host); }
            }
            return bmRO ? bmHostH : host.clientHeight;
        }
        // The keys and consumables warning lines, kept for 5 s (their times move by the minute; counts change a few
        // times a minute): they were worked out on every redraw.
        let bmWarn = { at: -1e9, key: "", html: "" };
        function bmWarnings() {
            const key = `${currentDungeonZone() || ""}|${bmPerRun()}`, now = performance.now();
            if (bmWarn.key !== key || now - bmWarn.at > 5000) bmWarn = { at: now, key, html: keysWarning() + consWarning() };
            return bmWarn.html;
        }
        // The totals the meter shows: All runs, the running total with the battle in progress added in; else that battle.
        // Always a copy.
        function bmTotals(light) {
            const st = streakShown(), streakView = !bmPerRun() && !!st, live0 = state.meter.session;
            let s = streakView ? live0 : perfTime("  └ meter: this battle's totals", () => state.meter.snapshot(serverNow()));
            const tq = performance.now();
            if (streakView) {
                // The run so far as text, made once per change of it (a battle's end), not on every redraw (2026-11-28,
                // operator's diagnostics: this copy was half the meter's time). Each redraw still reads a fresh copy,
                // since the current battle is added into it.
                // Light (the table's totals) unless a player's popup is open, which shows the detail too.
                const stKey = `${st.key}|${st.lastAt}|${st.waves}|${st.runs}|${(st.ids || []).length}|${light}`;
                if (!bmStreakText || bmStreakText.st !== st || bmStreakText.key !== stKey) bmStreakText = { st, key: stKey, text: JSON.stringify(light ? meterLight(st) : st) };
                const same = !!(s && `${s.zone || "?"}|${s.tier ?? ""}` === st.key), t = JSON.parse(bmStreakText.text);
                if (same) { const gap = num(s.startAt) - num(st.lastAt); if (gap > 0 && gap < 120e3) t.combatMs = num(t.combatMs) + gap; t.liveNew = !(t.ids || []).includes(s.battleId); state.meter.addLive(t, serverNow(), light); }
                t.live = same; s = t;
            }
            perfAdd("  └ meter: adding the run so far", performance.now() - tq, false, tq);
            if (!s) { const last = damageSessions()[0]; if (last && serverNow() - num(last.endAt || last.at) < 10 * 60e3) s = last; }
            return s;
        }
        // Reset (0.2.103, operator 2026-12-30: "add a reset to the battle panel dps meter as well (following the all runs or
        // this run setting)"): the totals as they stood are kept, one for each setting, and the meter shows what came after.
        // Nothing recorded changes: the saved sessions, the Damage tab and the running total itself are as they were. It holds
        // for the total it was pressed on (told by its start), so This run's ends with the run, and it outlives a reload.
        const bmMode = () => (bmPerRun() ? "run" : "all");
        const bmResetOf = s => { const r = s && isObj(state.meta.meterReset) ? state.meta.meterReset[bmMode()] : null; return r && r.base && num(r.id) === num(s.startAt) ? r : null; };
        function bmReset() {
            const s = bmTotals(false); if (!s || !state.record) return;
            const base = JSON.parse(JSON.stringify(s)); delete base.monsters; for (const p of Object.values(base.players || {})) delete p.deathLog;
            state.meta.meterReset = { ...(isObj(state.meta.meterReset) ? state.meta.meterReset : {}), [bmMode()]: { id: num(s.startAt), at: serverNow(), base, xp: Object.fromEntries(Object.entries(state.partyXp || {}).map(([name, r]) => [name, { t: r.t, map: { ...r.map } }])) } };
            state.record.queue("meta", { key: "meterReset", value: state.meta.meterReset }); meterCheckpoint();
        }
        function renderBattleMeter() {
            const host = battlePanel();
            const shut = bmShut();
            if (!host || !bmOn() || !meterEnabled()) { if (bmEl && bmEl.isConnected) bmEl.remove(); bmPopClose(); document.documentElement.removeAttribute("data-mds-xp"); return; }
            // Read by the Metz Combat Sim Helper (0.7.9): while the meter shows XP/hr, its bars above the cards hide.
            if (shut) document.documentElement.removeAttribute("data-mds-xp");
            else if (!document.documentElement.hasAttribute("data-mds-xp")) document.documentElement.setAttribute("data-mds-xp", "1");
            if (!bmEl) {
                bmEl = document.createElement("div"); bmEl.id = "mds-bm";
                bmEl.addEventListener("click", e => {
                    const b = e.target.closest("button[data-bm]");
                    if (b && b.dataset.bm === "mode") { try { localStorage.setItem(BM_MODE_KEY, bmPerRun() ? "all" : "run"); } catch (_e) { /* fine */ } bmHtml = ""; renderBattleMeter(); return; }
                    if (b && b.dataset.bm === "reset") { bmReset(); bmHtml = ""; renderBattleMeter(); return; }
                    if (b) { if (b.dataset.bm === "shut") { try { localStorage.setItem(BM_SHUT_KEY, bmShut() ? "0" : "1"); } catch (_e) { /* fine */ } renderBattleMeter(); } else { tab = "damage"; dmgPick = "live"; setTab("damage", true); setOpen(true); } return; }
                    const tr = e.target.closest("tr.mds-mrow"); if (!tr) return;
                    if (e.ctrlKey || e.metaKey) { const line = rowChatLine(tr); if (line && chatOut) { e.preventDefault(); chatOut(line, tr); } return; }
                    bmPopName = tr.dataset.player; bmPopHtml = ""; metFoldsReset(); metFoldsFor(e); renderBattleMeter();
                });
            }
            const info = [...host.children].find(c => /BattlePanel_infoArea__/.test(c.className || ""));
            if (info) { if (info.nextElementSibling !== bmEl) info.after(bmEl); } else if (bmEl.parentNode !== host) host.appendChild(bmEl);
            if (shut) {
                bmPopClose();
                const line = `<div class="mds-bm-head" style="margin-bottom:0"><strong>${esc(t("Damage meter"))}</strong>${bmWarnings()}<span class="mds-bm-btns"><button data-bm="shut" title="${esc(t("Show the meter. It kept recording while hidden"))}">${esc(t("Show"))}</button></span></div>`;
                if (line !== bmHtml || !bmEl.firstChild) { fastMorph(bmEl, line); bmHtml = line; localize(bmEl); }
                return;
            }
            let s = bmTotals(!bmPopName); const cutAt = bmResetOf(s);
            if (cutAt) s = meterSub(s.live || s.streak ? s : JSON.parse(JSON.stringify(s)), cutAt.base, num(cutAt.at));
            xpSince = (cutAt && cutAt.xp) || null;
            const tm = performance.now();
            const html = `<div class="mds-bm-head">${s ? (h => `<strong>${esc(t("Damage {n}", { n: "\u0001" })).replace("\u0001", `<span class="mds-fixd">${esc(h.total)}</span>`)}</strong><span class="mds-bm-dps"><span class="mds-fixp">${h.dps}</span> DPS</span><small>${h.line}${cutAt ? ` · ${esc(t("since {time}", { time: fmtClock(num(cutAt.at)) }))}` : ""}</small>${h.badge}`)(meterHeadShort(s)) : `<strong>Damage</strong><small>starts with the next wave</small>`}${bmWarnings()}<span class="mds-bm-btns"><button data-bm="mode" title="${bmPerRun() ? "Showing this run only. Click to show every run since the party went into combat" : "Showing every run since the party went into combat, on this page. Click to show this run only"}">${bmPerRun() ? "This run" : "All runs"}</button>${s ? `<button data-bm="reset" title="${esc(t(bmPerRun() ? "Count this run from now. The recorded sessions stay as they are" : "Count all runs from now. The recorded sessions stay as they are"))}">${esc(t("Reset"))}</button>` : ""}<button data-bm="open" title="Every saved session, in Dungeon Stats">Sessions</button><button data-bm="shut" title="${esc(t("Hide the meter. It keeps recording"))}">${esc(t("Hide"))}</button></span></div>${s ? `<div class="mds-bm-body">${meterView(s, bmExpanded, true).replace(/title="Click for /g, 'title="Details for ')}</div>` : ""}`;
            perfAdd("  └ meter: building the markup", performance.now() - tm, false, tm);
            if (html !== bmHtml || !bmEl.firstChild) perfTime("  └ meter: updating the page", () => { fastMorph(bmEl, html); bmHtml = html; localize(bmEl); });
            // Players' details open in a popup, so the meter is only ever its rows high. Never more than half the battle
            // panel, whose height is what the chat panel leaves (a dump 2026-11-23: window 1197 px, panel 424 px).
            const want = `${Math.max(140, Math.round(bmHostHeight(host) * 0.5))}px`;
            if (bmEl.style.maxHeight !== want) bmEl.style.maxHeight = want;
            if (bmPop) perfTime("  └ meter: player popup", () => bmPopRender(s)); else bmPopRender(s);
        }
        // One change of a change-log row, in words.
        const gearText = v => { if (!v) return t("empty"); const [h, lvl] = String(v).split("::"); return itemName(h) + (Number(lvl) > 0 ? ` +${lvl}` : ""); };
        const slotText = loc => { const sl = String(loc).split("/").pop().replace(/_/g, " "); return sl.charAt(0).toUpperCase() + sl.slice(1); };
        const statText = v => (Math.abs(v) < 10 && v % 1 ? Number(v.toFixed(4)).toString() : fmtInt(Math.round(v)));
        function changeText(x) {
            switch (x.k) {
                case "ability+": return `+ ${abilityName(x.to)}`;
                case "ability-": return `− ${abilityName(x.from)}`;
                case "order": return t("Ability order");
                case "food": return `${t("Food {n}", { n: x.slot + 1 })}: ${x.from ? itemName(x.from) : t("empty")} → ${x.to ? itemName(x.to) : t("empty")}`;
                case "drink": return `${t("Drink {n}", { n: x.slot + 1 })}: ${x.from ? itemName(x.from) : t("empty")} → ${x.to ? itemName(x.to) : t("empty")}`;
                case "gear": return `${slotText(x.slot)}: ${gearText(x.from)} → ${gearText(x.to)}`;
                case "trigger": return t("Trigger: {name}", { name: /^\/abilities\//.test(x.to) ? abilityName(x.to) : itemName(x.to) });
                case "stat": return `${x.stat} ${statText(x.from)} → ${statText(x.to)}`;
                case "stats": return t("{n} more stats", { n: x.n });
                default: return String(x.k);
            }
        }
        // Time by wave (operator, 2026-11-23): where a run's time goes. Each saved run of the dungeon gives one time
        // a wave; the three slowest on average are marked.
        let wavesHtml = "", changesHtml = "";
        function renderWaves() {
            const body = els["mds-wavetimes"]; if (!body) return;
            const withT = state.damage.filter(e => e.waveT && Object.keys(e.waveT).length);
            const here = currentDungeonZone(), last = withT.slice().sort((a, b) => num(b.at) - num(a.at))[0];
            const zone = here && withT.some(e => e.zone === here) ? here : last ? last.zone : null;
            const tierNow = zone === here ? currentTier() : last ? last.tier : null;
            let list = withT.filter(e => e.zone === zone); if (list.some(e => e.tier === tierNow)) list = list.filter(e => e.tier === tierNow);
            list = list.sort((a, b) => num(b.at) - num(a.at)).slice(0, 50);
            const by = new Map();
            for (const e of list) for (const [w, r] of Object.entries(e.waveT)) { if (!(r.n > 0)) continue; const x = by.get(w) || { w: Number(w), times: [], fights: [], gaps: [], mon: "" }; x.times.push(r.ms / r.n); if (r.nf > 0) { x.fights.push(r.fight / r.nf); x.gaps.push(r.gap / r.nf); } if (!x.mon && r.mon) x.mon = r.mon; by.set(w, x); }
            const rows = [...by.values()].sort((a, b) => a.w - b.w).map(x => ({ ...x, avg: x.times.reduce((a, v) => a + v, 0) / x.times.length, min: Math.min(...x.times), max: Math.max(...x.times), fight: x.fights.length ? x.fights.reduce((a, v) => a + v, 0) / x.fights.length : null, gapT: x.gaps.length ? x.gaps.reduce((a, v) => a + v, 0) / x.gaps.length : null }));
            const total = rows.reduce((a, x) => a + x.avg, 0), slow = new Set(rows.slice().sort((a, b) => b.avg - a.avg).slice(0, 3).map(x => x.w));
            const sec = ms => `${(ms / 1000).toFixed(1)} s`, mons = Object.assign({}, ...list.map(e => e.monsters || {}));
            const html = rows.map(x => `<tr><td>${x.w}</td><td class="t" translate="no">${esc(x.mon.split(", ").map(nm => (mons[nm] ? gameName("monsterNames", mons[nm], nm) : nm)).join(", "))}</td><td${slow.has(x.w) && rows.length > 3 ? ` style="color:#f0a830;font-weight:600"` : ""}>${sec(x.avg)}</td><td>${x.fight == null ? "–" : sec(x.fight)}</td><td>${x.gapT == null ? "–" : sec(x.gapT)}</td><td>${pct1(x.avg, total)}</td><td>${sec(x.min)}</td><td>${sec(x.max)}</td><td>${x.times.length}</td></tr>`).join("") || `<tr><td colspan="9" class="t">No run recorded with wave times yet: they are kept from version 0.2.12 on.</td></tr>`;
            if (html !== wavesHtml) { body.innerHTML = html; wavesHtml = html; const pane = body.closest(".mds-pane"); if (pane) localize(pane); }
            const dg = zone && ref.dungeons[zone];
            els["mds-wavenote"].textContent = rows.length ? t("{place}{tier}: {n} runs, {time} a run in all. A wave runs from its start to the next wave's start, so the time between waves is in it. The three slowest waves are marked.", { place: dg ? gameName("actionNames", zone, dg.name) : shortAction(zone || ""), tier: tierNow != null ? ` T${tierNow}` : "", n: list.length, time: fmtDur(total) }) : "";
        }
        function renderChanges() {
            const body = els["mds-changes"]; if (!body) return;
            const changes = state.timeline.filter(e => e.kind === "change").sort((a, b) => b.at - a.at).slice(0, 100);
            const points = [...new Set(changes.map(c => c.at))].sort((a, b) => a - b);
            const runs = (getDerived().runs || []).filter(r => r.result === "clear" && r.durationMs > 0);
            const mean = l => (l.length ? l.reduce((a, v) => a + v, 0) / l.length : null);
            const delta = (b, a, n1, n2, lowerBetter, fmt) => { if (b == null && a == null) return "–"; if (b == null || a == null) return `${b == null ? "–" : fmt(b)} → ${a == null ? "–" : fmt(a)}`; const better = lowerBetter ? a < b : a > b, firm = n1 >= 3 && n2 >= 3 && a !== b; return `${fmt(b)} → <span${firm ? ` style="color:${better ? "#59d185" : "#ff7b72"}"` : ""}>${fmt(a)} (${a >= b ? "+" : "−"}${(Math.abs(a - b) / b * 100).toFixed(1)}%)</span>`; };
            const html = changes.map(c => {
                const i = points.indexOf(c.at), prev = i > 0 ? points[i - 1] : -Infinity, next = i < points.length - 1 ? points[i + 1] : Infinity;
                const same = r => r.zone === c.zone && (c.tier == null || r.tier == null || r.tier === c.tier);
                const rb = runs.filter(r => same(r) && r.startAt >= prev && r.startAt < c.at).slice(-20), ra = runs.filter(r => same(r) && r.startAt >= c.at && r.startAt < next).slice(0, 20);
                const sb = state.damage.filter(e => same(e) && num(e.startAt) >= prev && num(e.startAt) < c.at).slice(-20), sa = state.damage.filter(e => same(e) && num(e.startAt) >= c.at && num(e.startAt) < next).slice(0, 20);
                const dps = (l, who) => { const ms = l.reduce((a, e) => a + num(e.combatMs), 0); if (!(ms > 0)) return null; const dmg = l.reduce((a, e) => a + (who ? num(((e.players || {})[who] || {}).dealt) : Object.values(e.players || {}).reduce((x, p) => x + num(p.dealt), 0)), 0); return dmg / (ms / 1000); };
                const n0 = Math.round;
                return `<tr><td class="t">${fmtTime(c.at)}</td><td class="k" translate="no">${esc(c.player)}</td><td translate="no">${(c.items || []).map(x => esc(changeText(x))).join("<br>")}</td><td>${rb.length} → ${ra.length}</td><td>${delta(mean(rb.map(r => r.durationMs)), mean(ra.map(r => r.durationMs)), rb.length, ra.length, true, fmtDur)}</td><td>${delta(dps(sb, c.player), dps(sa, c.player), sb.length, sa.length, false, v => n0(v).toLocaleString())}</td><td>${delta(dps(sb), dps(sa), sb.length, sa.length, false, v => n0(v).toLocaleString())}</td></tr>`;
            }).join("") || `<tr><td colspan="7" class="t">No change seen yet. The first battle only notes what everyone carries; a change shows from the next one on.</td></tr>`;
            if (html !== changesHtml) { body.innerHTML = html; changesHtml = html; const pane = body.closest(".mds-pane"); if (pane) localize(pane); }
        }
        function renderRuns(force) {
            if (!els["mds-runs"]) return;
            try { renderWaves(); renderChanges(); } catch (error) { warn("runs tab", error); }
            if (!force && els.runsWrap.scrollTop > 8) { runsHeld = true; return; }
            runsHeld = false;
            const d = getDerived(); const now = serverNow();
            // 2026-11-28 (operator's diagnostics): the 300-row table was rebuilt every second, about 6,700 page changes and
            // a 200 ms freeze each time with the tab open. Rebuilt now only when what it shows changed.
            const runsKey = [state.lootLogRev, uiLang(), priceRev(), colVisible("runs", 9, "Seen by")].join("|");
            const tickSince = () => { for (const sp of els["mds-runs"].querySelectorAll("span[data-mds-since]")) { const v = `${fmtDur(serverNow() - Number(sp.dataset.mdsSince))} so far`; if (sp.textContent !== v) sp.textContent = v; } };
            if (!force && els["mds-runs"].__mdsD === d && els["mds-runs"].__mdsKey === runsKey) { tickSince(); renderSessions(d); return; }
            els["mds-runs"].__mdsD = d; els["mds-runs"].__mdsKey = runsKey;
            const items = [...d.runs.map(r => ({ t: r.startAt, run: r })), ...d.offline.map(b => ({ t: b.to, block: b }))].sort((a, b) => b.t - a.t).slice(0, 300);
            // "1 Chest, 1 Refine": the dungeon is in its own column, and a refinement chest is the only other kind.
            const chestWord = h => (/refinement/.test(h) ? "Refine" : ref.chestItems[h] ? "Chest" : it(h));
            const chestText = r => (r.chests ? (r.chests.length ? r.chests.map(c => `${c.qty} ${chestWord(c.item)}`).join(", ") : "none") : "–");
            // T2D4: tier from the run, else from the game's loot log session that covers it; D from the game's dungeon order.
            const dungeonCode = (zone, tier, at) => { const dg = ref.dungeons[zone]; const tr = tier != null ? tier : sessionTier(at, zone); return `<span title="${esc(dg ? dg.name : shortAction(zone || ""))}">${tr != null ? `T${tr}` : ""}${dg && dg.index ? `D${dg.index}` : esc(shortAction(zone || "?"))}</span>`; };
            put(els["mds-runs"], items.map(x => {
                if (x.block) { const b = x.block; return `<tr class="offline"><td class="t">${fmtTime(b.from)}</td><td class="k">offline</td><td class="t">–</td><td>${fmtDur(b.ms)}</td><td>–</td><td>${b.chestTotal ? Object.entries(b.chests).map(([h, q]) => `${q} ${chestWord(h)}`).join(", ") : "none"}</td><td>${Object.values(b.keys).reduce((s, v) => s + -v, 0) || "–"}</td><td>–</td><td>${fmtCoins(xpSum(b.xp))}</td><td class="t">login summary · ${b.runsInLedger} runs in the chat ledger</td></tr>`; }
                const r = x.run;
                const dur = r.result === "open" ? `<span data-mds-since="${r.startAt}"></span>` : (r.durationMs != null ? fmtDur(r.durationMs) : "–");
                const result = resultWord(r.result);
                return `<tr class="${r.result}"><td class="t">${fmtTime(r.startAt)}${r.spansRecordStart ? " ↰" : ""}</td><td class="k">${result}${!colVisible("runs", 9, "Seen by") && r.note ? ` <span class="mds-flag" title="${esc(r.note)}">?</span>` : ""}</td><td class="t">${dungeonCode(r.zone, r.tier, r.startAt)}</td><td>${dur}</td><td>${r.waves ?? "–"}</td><td>${chestText(r)}</td><td>${r.keysCharged ?? "–"}${r.keysSrc === "key count" ? "*" : ""}</td><td>${r.deaths ?? "–"}</td><td>${r.xpBySkill ? fmtCoins(xpSum(r.xpBySkill)) + (r.xpPartial ? "†" : "") : "–"}</td><td class="t">${r.source}${r.note ? ` · <span class="mds-flag" title="${esc(r.note)}">${esc(noteLabel(r.note))}</span>` : ""}</td></tr>`;
            }).join("") || `<tr><td colspan="10" class="t">No runs yet.</td></tr>`);
            tickSince();
            renderSessions(d);
            els["mds-runsnote"].textContent = "Newest first. * keys charged read from the party key counts (no clear message seen). † XP counted from when the script joined the run. ↰ the run was under way when the record started.";
        }
        function render() { perfTime(`panel redraw (${tab} tab)`, renderPanel); }
        // Diagnostics, laid out (operator, 2026-11-28: it was one text dump under the capture log). Performance first,
        // then what the script has read, then the session's message counts and the bag.
        let diagSrc = { size: -1, list: [] };
        function diagStatus() {
            const n = v => fmtInt(Math.round(v));
            if (diagSrc.size !== state.marketHistory.size) diagSrc = { size: state.marketHistory.size, list: [...new Set(marketHistoryRows().map(l => l.src).filter(Boolean))] };
            const st = state.record ? state.record.stats() : null;
            const art = new Map(); for (const [k, v] of Object.entries(state.artisan)) if (v.rate > 0) { const key = `${(v.rate * 100).toFixed(2)}% (${v.tea ? itemName(v.tea) : "?"})`; art.set(key, [...(art.get(key) || []), k.split("/").pop()]); }
            return [
                ["Game connection", `${n(state.counts.frames)} frames heard · ${state.sockets} socket${state.sockets === 1 ? "" : "s"}${state.viaData ? ` · ${n(state.viaData)} via data getter` : ""}`],
                ["Game data", `${ref.ready ? Object.keys(ref.dungeons).length + " dungeons" : "not loaded"} · ${ref.source || "waiting"}${ref.copy === "own" ? " (this script's own copy)" : ref.copy === "game" ? " (unpacked from the game's copy)" : ""}${ref.version ? " · " + ref.version : ""}`],
                ["Record", `${st ? `${n(st.written || 0)} written, ${n(st.pending || 0)} pending` : "none"} · timeline ${n(state.timeline.length)} events`],
                ["Script", `v${VERSION} · build ${BUILD} · device ${DEVICE}`],
                ["Loot & XP Log", `${n(state.lootLog.size)} sessions${state.lootLogAt ? ` · last read ${fmtTime(state.lootLogAt)}` : ""}${TOOLASHA.sessions ? ` · ${n(TOOLASHA.sessions)} from Toolasha` : ""}`],
                ["Market history", `${n(state.marketHistory.size)} listings${diagSrc.list.length ? " from " + diagSrc.list.join(", ") : ""}`],
                ["Toolasha history", `${TOOLASHA.status}${TOOLASHA.listings ? ` · ${n(TOOLASHA.listings)} listings · ${TOOLASHA.seeded} items seeded · ${TOOLASHA.imported} fills imported` : ""}${state.meta.toolashaSeeded ? ` · seeded ${fmtTime(state.meta.toolashaSeeded)}` : ""}`],
                ["Prices", `${prices.map ? n(Object.keys(prices.map).length) : 0} items · ${prices.at ? "fetched " + fmtTime(prices.at) : "not fetched this session"}${prices.error ? " · " + prices.error : ""}`],
                ["Artisan", [...art.entries()].map(([k, v]) => `${k}: ${v.join(", ")}`).join(" · ") || "none seen"],
            ];
        }
        // Everything in the Diagnostics section as one object, for Copy / Save (operator, 2026-11-28).
        diagExportRef = () => diagExport();
        function diagExport() {
            const r = perfReport();
            return { kind: "metz-dungeon-stats diagnostics", at: new Date().toISOString(), clearedAt: PERF.since ? new Date(Date.now() - (performance.now() - PERF.since)).toISOString() : null, version: VERSION, build: BUILD, browser: navigator.userAgent, language: uiLang(),
                minutes: r.minutes, thisScript: r.thisScript,
                freezes: { measured: r.page.source, count: r.page.stallsOver50ms, totalMs: r.page.stallMs, longestMs: r.page.worstMs, longest: r.page.longest, latest: r.page.list, load: PERF.stalls.all || [] },
                loadSteps: PERF.marks.map(m => ({ atMs: Math.round(m.t), step: m.name, detail: m.extra || "" })),
                byScript: r.byScript, status: Object.fromEntries(diagStatus()),
                messages: Object.fromEntries([...state.counts.byType.entries()].sort((x, y) => y[1] - x[1])) };
        }
        function renderDiag() {
            const host = els["mds-diag"]; if (!host) return;
            {
                const b = root.querySelector("#mds-testset"), msg = root.querySelector("#mds-testset-msg"), T = TESTSET;
                const label = T && !T.saved ? (testsetSaving ? "Saving the test set…" : "Stop and save the test set") : "Record a test set…";
                if (b && b.textContent !== label) b.textContent = label;
                const mmss = ms => `${Math.floor(ms / 60000)}:${pad2(Math.floor(ms / 1000) % 60)}`;
                const text = !T ? "" : T.saved ? (T.saved.error ? `test set not saved: ${T.saved.error}` : `test set saved: ${T.saved.name} (${T.saved.mb} MB)`)
                    : `recording: ${T.msgs.length.toLocaleString()} messages · ${(T.bytes / 1e6).toFixed(1)} MB · ${mmss(performance.now() - T.t0)} of 25:00`;
                if (msg && msg.textContent !== text) msg.textContent = text;
            }
            const fold = host.closest("details.mds-fold");
            if (fold && !fold.__mdsDiag) { fold.__mdsDiag = true; fold.addEventListener("toggle", () => { if (fold.open) renderDiag(); }); }
            if (fold && !fold.open) return;
            const thead = (head, numFrom) => `<thead><tr>${head.map((h, i) => `<th${i >= numFrom ? ' class="num"' : ""}>${esc(h)}</th>`).join("")}</tr></thead>`;
            const block = (title, html, note) => `<div><div class="mds-diag-h">${esc(title)}</div>${html}${note ? `<div class="mds-diag-note">${note}</div>` : ""}</div>`;
            if (!host.__mdsFrame) {
                host.innerHTML = [
                    `<div class="mds-diag-lead" data-d="lead"></div>`,
                    block("Where this script spends its time", `<div class="mds-wrap"><table>${thead(["Part", "Times", "Total", "Average", "Slowest", "Last 5 min"], 1)}<tbody id="mds-diag-parts" data-d="parts"></tbody></table></div>`, "Slowest over 50 ms shows in amber: that one step held the page long enough to notice."),
                    block("Page freezes over 50 ms (the game, every script and the browser together)", `<div class="mds-diag-lead" data-d="freeze"></div><div class="mds-diag-chips" style="margin-top:6px" data-d="recent"></div>`, `<span data-d="source"></span>`),
                    block("Page load", `<div data-d="load"></div>`, "Seconds after the page started. Freezes are in amber between the steps they came between; This script = its own share of each."),
                    block("Longest freezes", `<div data-d="longest"></div>`, "Likely cause is read from what the page saw during the freeze: game messages and their size, page redraws and where they hit, clicks, the tab coming back to the front, downloads. This script = its own share of the freeze, with its biggest steps under it."),
                    block("Time in long frames, by script", `<div data-d="scripts"></div>`),
                    block("What the script has read", `<div class="mds-wrap"><table>${thead(["Source", "Reading"], 9)}<tbody id="mds-diag-status" data-d="status"></tbody></table></div>`),
                    block("Game messages this session", `<div data-d="msgs"></div>`),
                    block("Keys and chests in the bag", `<div data-d="bag"></div>`),
                ].join("");
                host.__mdsFrame = Object.fromEntries([...host.querySelectorAll("[data-d]")].map(e => [e.dataset.d, e]));
            }
            const F = host.__mdsFrame, r = perfReport(), n = v => fmtInt(Math.round(v)), ms = v => `${n(v)} ms`;
            const grid = pairs => pairs.length ? `<div class="mds-diag-grid">${pairs.map(([k, v]) => `<div><span>${esc(k)}</span><span>${esc(v)}</span></div>`).join("")}</div>` : `<div class="mds-diag-note">none</div>`;
            const T = r.thisScript;
            put(F.lead, `Over the last <b>${r.minutes} min</b> this script was busy <b>${(T.busyMs / 1000).toFixed(1)} s</b>: <b>${T.shareOfTime}</b> of the time, ${n(T.busyPerMinMs)} ms a minute.`);
            put(F.parts, T.rows.map(x => `<tr><td>${esc(x.label)}</td><td class="num">${n(x.count)}</td><td class="num">${ms(x.totalMs)}</td><td class="num">${(x.totalMs / Math.max(1, x.count)).toFixed(1)} ms</td><td class="num${x.slowestMs >= 50 ? " warn" : ""}">${x.slowestMs} ms</td><td class="num">${ms(x.last5MinMs)}</td></tr>`).join("") || `<tr><td colspan="6" class="t">Nothing timed yet.</td></tr>`);
            const P = r.page;
            put(F.freeze, `<b>${n(P.stallsOver50ms)}</b> freezes, <b>${ms(P.stallMs)}</b> in all, longest <b>${ms(P.worstMs)}</b>`);
            put(F.recent, P.recent.slice().reverse().map(x => `<span${parseInt(x.split(" ").slice(-2)[0], 10) >= 200 ? ' class="warn"' : ""}>${esc(x)}</span>`).join(""));
            put(F.source, `Newest first. Measured ${esc(P.source)}.`);
            {
                const sec = t => `+${(t / 1000).toFixed(2)} s`, until = PERF.start + 30000;
                const steps = PERF.marks.map(m => ({ t: m.t, html: `<tr><td class="num">${sec(m.t)}</td><td>${esc(m.name)}</td><td>${esc(m.extra || "")}</td><td></td></tr>` }));
                const fr = (PERF.stalls.all || []).filter(x => x.tp != null && x.tp < until).map(x => ({ t: x.tp, html: `<tr><td class="num">${sec(x.tp)}</td><td class="${x.ms >= 200 ? "warn" : ""}">freeze ${ms(x.ms)}</td><td>${(x.causes || []).map(esc).join("<br>")}</td><td class="num">${ms(x.own)}${x.steps.length ? `<small>${esc(x.steps.map(y => `${y.label} ${y.ms} ms`).join(" · "))}</small>` : ""}</td></tr>` }));
                const loadRows = T.rows.filter(x => /^load: |^message init_/.test(x.label));
                put(F.load, `<div class="mds-wrap"><table>${thead(["At", "Step", "Detail", "This script"], 9)}<tbody id="mds-diag-load">${[...steps, ...fr].sort((a, b) => a.t - b.t).map(x => x.html).join("")}</tbody></table></div>${loadRows.length ? `<div class="mds-diag-note">This script's load work: ${esc(loadRows.map(x => `${x.label.replace(/^load: /, "")} ${x.totalMs} ms`).join(" · "))}</div>` : ""}`);
            }
            const when = x => `${fmtTime(x.at)}${x.loading ? " (page loading)" : ""}`;
            put(F.longest, P.longest.length ? `<div class="mds-wrap"><table>${thead(["When", "Length", "Likely cause", "This script", ...(PERF.loaf ? ["Biggest scripts"] : [])], 1)}<tbody id="mds-diag-longest">${P.longest.map(x => `<tr><td class="t">${esc(when(x))}</td><td class="num${x.ms >= 200 ? " warn" : ""}">${ms(x.ms)}</td><td>${(x.causes || []).map(esc).join("<br>")}</td><td>${ms(x.own)}${x.steps.length ? `<small>${esc(x.steps.map(y => `${y.label} ${y.ms} ms`).join(" · "))}</small>` : ""}</td>${PERF.loaf ? `<td>${esc(x.by || "")}</td>` : ""}</tr>`).join("")}</tbody></table></div>` : `<div class="mds-diag-note">none yet</div>`);
            put(F.scripts, Array.isArray(r.byScript)
                ? (r.byScript.length ? `<div class="mds-wrap"><table>${thead(["Script", "Long frames", "Total", "Slowest"], 1)}<tbody id="mds-diag-scripts">${r.byScript.map(x => `<tr><td>${esc(x.name)}</td><td class="num">${n(x.longFrames)}</td><td class="num">${ms(x.totalMs)}</td><td class="num">${ms(x.slowestMs)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="mds-diag-note">no long frames yet</div>`)
                : `<div class="mds-diag-note">${esc(r.byScript)}. In Firefox, record with the browser's profiler (profiler.firefox.com) and invert the call tree to see each script by name.</div>`);
            const status = diagStatus();
            put(F.status, status.map(([k, v]) => `<tr><td class="k">${esc(k)}</td><td class="d">${esc(v)}</td></tr>`).join(""));
            put(F.msgs, grid([...state.counts.byType.entries()].sort((x, y) => y[1] - x[1]).map(([t, c]) => [t, n(c)])));
            put(F.bag, grid([...state.inventory.values()].filter(x => x.itemLocationHrid === INV && (ref.keyItems.has(x.itemHrid) || ref.chestItems[x.itemHrid])).sort((x, y) => y.count - x.count).map(x => [itemName(x.itemHrid), n(x.count)])));
        }
        function renderPanel() {
            ensure(); if (!root) return;
            if (!prices.map && !prices.fetching && !prices.error) fetchPrices(false).then(() => touch(), () => {});
            const used = state.events.filter(e => e.kind === "consume").reduce((s, e) => { s.n += e.qty; s.cost += e.unitCost != null ? e.unitCost * e.qty : 0; return s; }, { n: 0, cost: 0 });
            const runLine = state.run ? `${zoneLabel(state.run.zone, state.run.tier)} · ${t("wave {n}", { n: state.run.waves })} · ${fmtDur(serverNow() - state.run.startAt)}` : t("between runs");
            els["mds-status"].setAttribute("translate", "no"); // put together from translated parts here; the name stays as it is
            els["mds-status"].textContent = `${state.characterName || t("waiting for login")}${state.meta.recordStart ? " · " + t("record since {date}", { date: fmtTime(state.meta.recordStart) }) : " · " + t("no record yet")} · ${t("{n} events", { n: state.counts.events })}${state.reviews ? " · " + t("{n} for review", { n: state.reviews }) : ""} · ${runLine}${used.n ? " · " + t("consumables used {n} ({cost} at purchase price, recent events)", { n: used.n, cost: fmtCoins(used.cost) }) : ""}`;
            root.querySelector("#mds-banner").hidden = bannerDismissed || state.lootLogReadThisSession || !state.ready;
            { const u = root.querySelector("#mds-update"), show = !!UPDATE.latest && UPDATE.dismissed !== UPDATE.latest; u.hidden = !show; if (show) { root.querySelector("#mds-update-text").textContent = t("Version {v} is out. You have {cur}.", { v: UPDATE.latest, cur: VERSION }); root.querySelector("#mds-update-go").href = UPDATE_SCRIPT; } }
            setTimeout(() => perfTime("panel translate and fold counts", () => { foldSummaries(); localize(root); }), 0);
            { const nLive = liveCount(), q = ON_TEST_SERVER ? { next: null } : liveQueue();
                for (const n of root.querySelectorAll(".mds-prices-note")) { n.textContent = (prices.fetching ? t("fetching…") : prices.at ? t("prices as of {date}", { date: fmtTime(prices.at) }) : prices.error ? t("prices: {error}", { error: prices.error }) : t("prices not fetched yet")) + (nLive ? " · " + t("{n} seen in the marketplace since", { n: nLive }) : "");
                    n.title = nLive ? t("A price you saw in the game's marketplace after the price feed was made is used in the feed's place, until a newer feed arrives.") : ""; }
                const b = root.querySelector("button.mds-next-price");
                b.hidden = !q.next;
                if (q.next) { b.setAttribute("translate", "no"); b.textContent = t("Next price ({i} of {n}): {item}", { i: q.done + q.skipped + 1, n: q.total, item: itemName(q.next.itemHrid) });
                    b.title = t("Opens this one item in the game's marketplace, and its price as the game shows it is used in place of the feed's. Each click is one item, the most coins first; nothing is bought or sold. Shift-click passes an item over."); } }
            if (tab === "overview") renderOverview();
            else if (tab === "runs") renderRuns(false);
            else if (tab === "damage") renderDamage();
            else if (tab === "party") renderParty();
            else if (tab === "keys") renderKeys();
            else if (tab === "loot") renderLoot();
            else if (tab === "chests") renderChests();
            else if (tab === "enemies") renderEnemies();
            else if (tab === "lifetime") renderLifetime();
            else if (tab === "xp") renderXp();
            else {
                renderRows(false);
                renderDiag();
            }
        }
        return { refresh, touch, render, moneyCtx, meterPing, dock: () => ({ docked: !!dock.strip, active: dock.active, worked: dock.worked }), show: () => setOpen(true) };
    })();

    function download(name, text) { const blob = new Blob([text], { type: "application/json" }); const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000); }
    const stamp = () => { const d = new Date(); return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}`; };
    async function exportRecord() {
        if (!state.record) return;
        await state.record.flush();
        const [events, runs, xp, meta] = await Promise.all([state.record.getAll("events", "at"), state.record.getAll("runs"), state.record.getAll("xp"), state.record.getAll("meta")]);
        download(`metz-dungeon-stats-${(state.characterName || state.characterId || "character").replace(/[^\w-]+/g, "_")}-${stamp()}.json`, JSON.stringify({ schema: "metz-dungeon-stats/1", version: VERSION, exportedAt: serverNow(), device: DEVICE, character: { id: state.characterId, name: state.characterName }, meta: meta.filter(r => r.key !== "ledger"), events, runs, xp, talismanSpend: talismanSpend() }, null, 1));
    }
    // The lab's frames alone, compact (operator, 2026-11-28: small enough to send). 0.2.35: every one kept, packed with
    // gzip where the browser can. 2026-12-04: read from the record a batch at a time and handed to the browser as
    // Blob pieces of some 8 MB, so a day-long recording (some 450 MB as text) is never held whole in the page's
    // memory; the file's shape is unchanged. Keys run in the order the frames were written, which is their time
    // order on one device; a short buffer puts back the few that crossed, and `ordered` at the end of the file says
    // whether every frame came out in time order. `onProgress(frames, packing)` is called as it goes.
    // The frames "Export frames" would write, deleted (0.2.54, operator 2026-12-24: a long recording from weeks before
    // kept every export at 33 MB and nothing but the caps ever removed it). The counts per page load start over, so a
    // label started afterwards records in full.
    const labFrame = f => f.rule === "lab-battle" || f.type === "lab_mark" || (ON_TEST_SERVER && (f.rule === "test-battle" || f.rule === "test-new-battle"));
    async function labDeleteFrames() {
        if (!state.record) return 0;
        await state.record.flush();
        const n = await state.record.deleteFrames(labFrame);
        for (const k of [...state.frameCounts.keys()]) if (/^(lab-battle|test-battle|test-new-battle):/.test(k)) state.frameCounts.delete(k);
        return n;
    }
    async function labExportFrames(onProgress) {
        if (!state.record) return 0;
        await state.record.flush();
        const blobs = []; let parts = [], size = 0;
        const put = text => { parts.push(text); size += text.length; if (size >= 8e6) { blobs.push(new Blob(parts)); parts = []; size = 0; } };
        let buf = [], count = 0, lastAt = -Infinity, ordered = true;
        const byTime = (x, y) => (x.at || 0) - (y.at || 0);
        const emit = rows => {
            if (!rows.length) return;
            let text = "";
            for (const f of rows) {
                const at = f.at || 0; if (at < lastAt) ordered = false; else lastAt = at;
                text += (count++ ? "," : "") + JSON.stringify(f.type === "lab_mark" ? f : { ...f, body: trimLabFrame(f.type, f.body) });
            }
            put(text);
            if (onProgress) onProgress(count, false);
        };
        put(`{"schema":"metz-dungeon-stats-lab-frames/2","version":${JSON.stringify(VERSION)},"build":${JSON.stringify(BUILD)},"exportedAt":${serverNow()},"gameVersion":${JSON.stringify(ref.version == null ? null : ref.version)},"frames":[`);
        await state.record.eachBatch("frames", 2000, rows => {
            // On the test server the battle messages are kept whole under the test rules, which come first in
            // FRAME_RULES, so none is ever stored as "lab-battle" there (2026-12-22: a test-server export held the
            // labels and no combat). They are the same messages; the trim below makes them the same shape.
            for (const f of rows) if (f && labFrame(f)) buf.push(f);
            if (buf.length >= 4000) { buf.sort(byTime); emit(buf.splice(0, buf.length - 2000)); }
        });
        buf.sort(byTime); emit(buf); buf = [];
        put(`],"ordered":${ordered}}`);
        if (parts.length) blobs.push(new Blob(parts));
        const plain = new Blob(blobs, { type: "application/json" });
        let name = `metz-lab-frames-${stamp()}.json`, blob = null;
        if (onProgress) onProgress(count, true);
        if (typeof CompressionStream === "function") { try { blob = await new Response(plain.stream().pipeThrough(new CompressionStream("gzip"))).blob(); name += ".gz"; } catch (_e) { blob = null; } }
        if (!blob) blob = plain;
        const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 60000);
        return count;
    }
    function testsetAdd(type, m, text) {
        const T = TESTSET;
        if ((type === "chat_message_received" || type === "chat_message_updated") && !(m.message && m.message.isSystemMessage)) { T.dropped++; return; }
        T.msgs.push({ ms: Math.round(performance.now() - T.t0), at: Date.now(), text }); T.bytes += text.length;
        if (T.bytes > TESTSET_MAX_BYTES || performance.now() - T.t0 > TESTSET_MAX_MS) { T.stopped = T.bytes > TESTSET_MAX_BYTES ? "size" : "time"; testsetSave(); }
    }
    async function testsetSave() {
        const T = TESTSET; if (!T || testsetSaving) return; testsetSaving = true; T.stopped = T.stopped || "stopped";
        try {
            try { localStorage.removeItem(TESTSET_KEY); } catch (_e) { /* fine */ }
            let record = null;
            if (state.record) {
                await state.record.flush();
                const [events, runs, xp, meta] = await Promise.all([state.record.getAll("events", "at"), state.record.getAll("runs"), state.record.getAll("xp"), state.record.getAll("meta")]);
                record = { events, runs, xp, meta };
            }
            let gameData = null; try { gameData = W.localStorage.getItem("initClientData"); } catch (_e) { /* none */ }
            const bundle = { schema: "metz-dungeon-stats-testset/1", version: VERSION, build: BUILD, browser: navigator.userAgent, startedAt: T.startedAt, savedAt: Date.now(), stopped: T.stopped,
                character: { id: state.characterId, name: state.characterName }, device: DEVICE, gameVersion: ref.version, droppedChat: T.dropped,
                settings: (() => { const o = {}; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/^mds/i.test(k) && k !== "mds-gamedata-v1") o[k] = localStorage.getItem(k); } } catch (_e) { /* fine */ } return o; })(),
                live: { streak: state.streak, session: state.meter.session || null, meterOpen: state.meta.meterOpen || null, damagePartial: state.meta.damagePartial || null },
                diagnostics: diagExportRef ? diagExportRef() : null,
                gameDataPacked: gameData, record, messages: T.msgs };
            const text = JSON.stringify(bundle);
            let blob = new Blob([text], { type: "application/json" }), name = `metz-testset-${stamp()}.json`;
            if (typeof CompressionStream === "function") { try { blob = await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"))).blob(); name += ".gz"; } catch (_e) { /* plain JSON */ } }
            const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
            T.saved = { name, mb: +(blob.size / 1e6).toFixed(1) };
        } catch (error) { warn("test set could not be saved", error); T.saved = { error: String(error && error.message || error) }; }
        finally { testsetSaving = false; }
    }
    function testsetStart() {
        if (!W.confirm("Record a test set?\n\nThe page reloads, and from then on every game message is kept in memory until you press Stop and save (at most 25 minutes or 60 MB). Other players' chat is left out. The file also holds your Dungeon Stats record and settings.")) return;
        try { localStorage.setItem(TESTSET_KEY, String(Date.now())); } catch (_e) { return; }
        location.reload();
    }
    async function exportFrames() {
        if (!state.record) return;
        await state.record.flush();
        // The combat lab's frames are left to the lab panel's own Export frames (2026-12-04: a long recording is far more
        // than one JSON text can hold); the store is read a batch at a time for the same reason.
        const frames = [];
        await state.record.eachBatch("frames", 2000, rows => { for (const f of rows) if (f && f.type !== "timing" && f.rule !== "lab-battle") frames.push(f); });
        download(`metz-dungeon-stats-frames-${stamp()}.json`, JSON.stringify({ schema: "metz-dungeon-stats-frames/1", version: VERSION, exportedAt: serverNow(), gameVersion: ref.version, messageCounts: Object.fromEntries(state.counts.byType), frames }, null, 1));
    }
    // The damage meter's data alone (operator, 2026-11-23: no need to keep testing data): saved sessions, the totals
    // per place, the session in progress and the battle tab's running total. The rest of the record is untouched.
    async function resetDamage() {
        if (!state.record) return;
        if (!W.confirm(t("Delete all damage meter data: {n} saved sessions, the totals per place and the run in progress? Runs, loot, XP and everything else stay.", { n: state.damage.length }))) return;
        for (const e of state.damage) state.record.remove("events", e.id);
        state.damage = []; state.meta.damagePartial = {}; state.streak = null; state.streakAside = {};
        state.record.queue("meta", { key: "damagePartial", value: {} }); state.record.queue("meta", { key: "meterOpen", value: null }); state.record.queue("meta", { key: "meterStreak", value: null });
        state.meta.meterReset = null; state.record.queue("meta", { key: "meterReset", value: null });
        meterNoStreakBattle = (state.meter.session && state.meter.session.battleId) ?? (meterLast && meterLast.battleId) ?? null;
        meterLast = null; // the next wave of this battle opens a fresh session
        state.meter.restore(null);
        state.events = state.events.filter(e => e.kind !== "damage");
        await state.record.flush();
        panel.render();
    }
    async function resetRecord() {
        if (!state.record) return;
        if (!W.confirm(t("Delete this character's whole Dungeon Stats record? Export it first if you want to keep it."))) return;
        await state.record.flush(); await state.record.clearAll();
        state.meta = {}; state.events = []; state.timeline = []; state.timelineRev++; state.consumeTotals.clear(); state.consumeByZone.clear(); state.damage = []; state.lootLog.clear(); state.lootLogRev++; state.marketHistory.clear(); state.chatSeen.clear(); state.counts.events = 0; state.ledger.clear(); state.keyLots.clear(); keyAverages.clear(); state.run = null;
        panel.render();
    }

    // <locales>
    // The translation tables live in i18n/locales.json (written by i18n/merge-locales.mjs from the translators' files,
    // placeholders checked) and load as the @resource mdsLocales, pinned to the commit that last changed them
    // (operator, 2026-11-28: the script passed 1 MB with them inside, and browser Claude cut it short).
    // </locales>

    // ---------------------------------------------------------------------------------------------------------------
    // Talisman lab panel: test server only (see createLab). A small panel of its own, bottom right, so the record's
    // panel and its translations are not touched by something that exists to be thrown away at release.
    // ---------------------------------------------------------------------------------------------------------------
    // Off by default (operator, 2026-11-26: "we are mostly done with it"); Settings → Talisman lab turns it back on, at
    // once and with the login it would have recorded (kept on the test server either way).
    let labLogin = null;
    function labOn() { try { return localStorage.getItem("mds-lab-panel") === "on"; } catch (_e) { return false; } }
    // Live server too since 2026-11-28 (operator: crit rate per ability and per enemy, to check the ranged crit rule in game).
    let lab = labOn() ? createLab() : null;
    const labUi = { root: null, body: null, open: true, timer: null, lastCard: null };
    function labSet(on) {
        try { localStorage.setItem("mds-lab-panel", on ? "on" : "off"); } catch (_e) { /* fine */ }
        if (on) {
            if (!lab) { lab = createLab(); if (labLogin) lab.setLogin(labLogin); }
            try { labMount(); } catch (error) { warn("lab panel", error); }
        } else {
            if (labUi.root) { labUi.root.remove(); labUi.root = null; labUi.body = null; }
            lab = null;
        }
    }
    function labFeed(type, m) {
        const at = serverNow();
        if (type === "new_battle") lab.newBattle(m, at);
        else if (type === "battle_updated") lab.update(m, at);
        else if (type === "battle_unit_fetched" || type === "profile_shared") { const d = lab.unitCard(m, at); if (d) { labUi.lastCard = { at, d }; } }
        else return;
        labDraw();
    }
    function labMark(next) {
        const at = serverNow(); lab.mark(next, at);
        // Kept with the raw frames too, so a frames export alone can be split into the same stretches.
        if (state.record) state.record.queue("frames", { id: newId(), type: "lab_mark", rule: "test-lab", direction: "in", at, body: { type: "lab_mark", label: lab.label() } });
        labDraw(true);
    }
    function labExport() {
        const d = lab.dump();
        download(`metz-talisman-lab-${stamp()}.json`, JSON.stringify({ schema: "metz-dungeon-stats-lab/1", version: VERSION, build: BUILD, exportedAt: serverNow(), gameVersion: ref.version, bosses: [...(ref.bosses || [])], summary: lab.summary(), ...d }));
    }
    function labDraw(now) {
        if (!labUi.root) return;
        if (!now) { if (labUi.timer) return; labUi.timer = setTimeout(() => { labUi.timer = null; labDraw(true); }, 500); return; }
        const esc = v => String(v).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
        const short = k => k === "auto" ? "auto" : String(k || "").split("/").pop().replace(/_/g, " ");
        const st = x => x ? `${x.n}: ${x.min}\u2013${x.max} (${Math.round(x.mean)})` : "\u2013";
        const sum = lab.summary(), cur = lab.label();
        const groups = sum.groups.filter(g => g.label === cur);
        const hits = groups.filter(g => g.kind === "hit"), taken = groups.filter(g => g.kind === "taken");
        const boss = g => (g.hrid && ref.bosses && ref.bosses.has(g.hrid) ? " \u2605" : "");
        // Your hits as a tree (operator, 2026-11-28): player > enemy > ability, every level with the same columns, added
        // up from the rows under it, so nothing a row held is lost. Crit rate: crit numbers out of damage numbers on
        // landed hits. Ranged rule: stated crit rate + 0.3 x the hit rate seen, worked out on each ability-on-enemy row
        // and added up as expected crits, so a player's or an enemy's figure weighs each row by its numbers.
        const pct = v => v == null ? "\u2013" : `${(100 * v).toFixed(1)}%`;
        const merge = (x, y) => !x ? y : !y ? x : { n: x.n + y.n, min: Math.min(x.min, y.min), max: Math.max(x.max, y.max), mean: (x.mean * x.n + y.mean * y.n) / (x.n + y.n) };
        const ruleOf = g => { const sd = sum.stated[g.by]; return sd && sd.style === "ranged" && g.hitRate != null ? sd.critRate + 0.3 * g.hitRate : null; };
        const agg = list => list.reduce((t, g) => { const r = ruleOf(g); return { n: t.n + g.n, misses: t.misses + g.misses, landed: t.landed + (g.landed || 0), splats: t.splats + (g.splats || 0), crits: t.crits + (g.crits || 0),
            multi: t.multi + (g.multiSplat || 0), plain: merge(t.plain, g.plain), crit: merge(t.crit, g.crit), ak: merge(t.ak, g.afterKill), nak: merge(t.nak, g.notAfterKill),
            expCrits: r == null ? t.expCrits : t.expCrits + r * (g.splats || 0), ruled: t.ruled + (r == null ? 0 : (g.splats || 0)) }; },
            { n: 0, misses: 0, landed: 0, splats: 0, crits: 0, multi: 0, plain: null, crit: null, ak: null, nak: null, expCrits: 0, ruled: 0 });
        // The columns, each one hideable (operator, 2026-11-28: "the overkill columns don't help anything on live yet");
        // the choice is kept in this browser, the two Overkill columns hidden until one is chosen.
        const COLS = [
            { k: "n", th: "n", tip: "Attacks", td: t => t.n },
            { k: "miss", th: "miss", td: t => t.misses },
            { k: "hit", th: "hit", tip: "Landed out of attempted", td: t => pct(t.n ? t.landed / t.n : null) },
            { k: "crits", th: "crits", tip: "Critical damage numbers out of all damage numbers on the hits that landed, kills included", td: t => `${t.crits} / ${t.splats}` },
            { k: "critRate", th: "crit rate", td: t => `<b>${pct(t.splats ? t.crits / t.splats : null)}</b>` },
            { k: "stated", th: "stated", tip: "The player's critical rate from the game, at the latest wave start", td: (t, sd) => (sd ? pct(sd.critRate) : "\u2013") },
            { k: "rule", th: "ranged rule", tip: "Ranged players: stated crit rate + 0.3 x the hit rate seen, per ability on each enemy", td: t => (t.ruled ? pct(t.expCrits / t.ruled) : "\u2013") },
            { k: "plain", th: "plain", tip: "Not crits, not kills. n: smallest\u2013largest (mean)", td: t => st(t.plain) },
            { k: "critDmg", th: "crit dmg", tip: "Critical hits that did not kill", td: t => st(t.crit) },
            { k: "multi", th: "2+ numbers", tip: "Messages where the target was shown more than one damage number: a repeat (Echo) would show here", td: t => t.multi },
            { k: "afterKill", th: "after a kill", tip: "First target of the action after one of the player's kills, where stored Overkill damage would land", td: t => st(t.ak) },
            { k: "notAfterKill", th: "not after a kill", td: t => st(t.nak) },
        ];
        const hidden = labHiddenCols(), shown = COLS.filter(c => !hidden.has(c.k));
        const cells = (t, sd) => shown.map(c => `<td>${c.td(t, sd)}</td>`).join("");
        const exp = labUi.exp || (labUi.exp = new Set());
        const caret = k => (exp.has(k) ? "\u25be" : "\u25b8");
        const byName = (x, y) => String(x).localeCompare(String(y));
        const players = [...new Set(hits.map(g => g.by))].sort(byName);
        const hitRows = players.map(who => {
            const mine = hits.filter(g => g.by === who), sd = sum.stated[who] || null, kp = "p\u0001" + who;
            let out = `<tr class="mdl-p" data-k="${esc(kp)}"><td>${caret(kp)} <b>${esc(who)}</b>${sd && sd.style ? ` <span class="mdl-dim">${esc(sd.style)}</span>` : ""}</td>${cells(agg(mine), sd)}</tr>`;
            if (!exp.has(kp)) return out;
            for (const on of [...new Set(mine.map(g => g.on))].sort(byName)) {
                const list = mine.filter(g => g.on === on), km = kp + "\u0001" + on;
                out += `<tr class="mdl-m" data-k="${esc(km)}"><td style="padding-left:18px">${caret(km)} ${esc(on)}${boss(list[0])}</td>${cells(agg(list), sd)}</tr>`;
                if (exp.has(km)) for (const g of list.slice().sort((x, y) => byName(short(x.key), short(y.key))))
                    out += `<tr class="mdl-a"><td style="padding-left:38px">${esc(short(g.key))}</td>${cells(agg([g]), sd)}</tr>`;
            }
            return out;
        }).join("");
        const takenRows = taken.map(g => `<tr><td>${esc(g.by)}${boss(g)}</td><td>${esc(short(g.key))}</td><td>${g.n}</td><td>${st(g.plain)}</td>${g.byChain.map(x => `<td>${x ? `${x.n}: ${Math.round(x.mean)}` : "\u2013"}</td>`).join("")}</tr>`).join("");
        const r1 = v => Math.round(v * 10) / 10;
        const trackRows = sum.track.filter(x => x.label === cur).map(x => `<tr><td>${esc(x.name)}</td><td>${x.n}</td><td>${r1(x.last.armor)} / ${r1(x.last.water)} / ${r1(x.last.nature)} / ${r1(x.last.fire)}</td><td>${x.armor ? `${r1(x.armor.min)}\u2013${r1(x.armor.max)}` : "\u2013"}</td>${x.armorByChain.map(v => `<td>${v ? `${v.n}: ${r1(v.mean)}` : "\u2013"}</td>`).join("")}</tr>`).join("");
        const fb = sum.track.filter(x => x.label === cur).flatMap(x => x.fortifyBuffs);
        const c = labUi.lastCard && labUi.lastCard.d, cs = (c && c.combatStats) || {};
        const pick = (o, ks) => ks.filter(k => o && o[k] != null && o[k] !== 0).map(k => `${k} ${Math.round(Number(o[k]) * 10000) / 10000}`).join(" \u00b7 ");
        const cardLine = c ? `${pick(c, ["totalArmor", "totalWaterResistance", "totalNatureResistance", "totalFireResistance"])}${pick(cs, ["armor", "armorPenetration", "smite", "consistency", "shatter", "echo", "fortify", "overkill", "talismanPower"]) ? " \u00b7 " + pick(cs, ["armor", "armorPenetration", "smite", "consistency", "shatter", "echo", "fortify", "overkill", "talismanPower"]) : ""}` : "click a unit's card in battle to read its stats here";
        const sec = (k, title, body) => `<div class="mdl-sec" data-k="${k}">${caret(k)} ${title}</div>${exp.has(k) ? body : ""}`;
        labUi.body.innerHTML = `<div class="mdl-line">${cur ? `recording <b>${esc(cur)}</b>` : "<b>not recording</b>: type a label and press Start"} \u00b7 ${sum.rows} rows${sum.dropped ? `, ${sum.dropped} dropped (limit reached: export and clear)` : ""} \u00b7 ${sum.other} unattributed${sum.otherSoonAfterCast ? ` (${sum.otherSoonAfterCast} within 0.4 s of a cast)` : ""}</div>
<div class="mdl-line mdl-dim">last card: ${esc(cardLine)}</div>
${labUi.showCols ? `<div class="mdl-cols">${COLS.map(c => `<label><input type="checkbox" data-col="${c.k}"${hidden.has(c.k) ? "" : " checked"}> ${esc(c.th)}</label>`).join("")}</div>` : ""}<table><thead><tr><th>Hits: player \u25b8 enemy (\u2605 boss) \u25b8 ability</th>${shown.map(c => `<th${c.tip ? ` title="${esc(c.tip)}"` : ""}>${esc(c.th)}</th>`).join("")}</tr></thead><tbody>${hitRows || `<tr><td colspan="${shown.length + 1}" class="mdl-dim">no hits under this label yet</td></tr>`}</tbody></table>
${sec("s\u0001taken", "Hits taken", `<table><thead><tr><th>Hits taken from</th><th>with</th><th>n</th><th>all</th><th title="Mean damage by how many hits came before this one in an unbroken run, each within 5 s of the last: the stacks Fortify would hold if every hit restarts its timer. count: mean">run of 0</th><th>1</th><th>2</th><th>3</th><th>4+</th></tr></thead><tbody>${takenRows || `<tr><td colspan="9" class="mdl-dim">none yet</td></tr>`}</tbody></table>`)}
${sec("s\u0001armor", "Armor track", `<table><thead><tr><th title="Read from the game at every wave start and every clicked card">Armor track</th><th>readings</th><th title="armor / water / nature / fire resistance at the last reading">now: armor / W / N / F</th><th>armor seen</th><th title="Mean armor by how many hits had landed on this player in an unbroken run just before the reading (each within 5 s of the last). count: mean">after a run of 0</th><th>1</th><th>2</th><th>3</th><th>4+</th></tr></thead><tbody>${trackRows || `<tr><td colspan="9" class="mdl-dim">no reading yet: one comes with every wave start</td></tr>`}</tbody></table>${fb.length ? `<div class="mdl-line mdl-dim">buffs named fortify: ${esc(fb.join(" | "))}</div>` : ""}`)}`;
    }
    // The panel can be hidden while the lab keeps recording, and moved by its title bar (operator, 2026-11-28); both remembered.
    const LAB_HIDDEN_KEY = "mds-lab-hidden", LAB_POS_KEY = "mds-lab-pos";
    function labHiddenCols() { try { const v = JSON.parse(localStorage.getItem("mds-lab-cols") || "null"); return new Set(Array.isArray(v) ? v : ["afterKill", "notAfterKill"]); } catch (_e) { return new Set(["afterKill", "notAfterKill"]); } }
    function labHidden() { try { return localStorage.getItem(LAB_HIDDEN_KEY) === "on"; } catch (_e) { return false; } }
    function labShow(on) {
        try { localStorage.setItem(LAB_HIDDEN_KEY, on ? "off" : "on"); } catch (_e) { /* fine */ }
        if (!on) { if (labUi.root) { labUi.root.remove(); labUi.root = null; labUi.body = null; } }
        else { try { labMount(); } catch (error) { warn("lab panel", error); } }
    }
    function labPlace(root, x, y) {
        const w = root.offsetWidth || 300, h = root.offsetHeight || 40;
        const left = Math.max(0, Math.min(window.innerWidth - Math.min(w, 120), x)), top = Math.max(0, Math.min(window.innerHeight - Math.min(h, 32), y));
        Object.assign(root.style, { left: left + "px", top: top + "px", right: "auto", bottom: "auto" });
        return { x: left, y: top };
    }
    function labMount() {
        if (!lab || labUi.root || !document.body || labHidden()) return;
        const root = document.createElement("div"); root.id = "mds-lab";
        root.innerHTML = `<style>#mds-lab{position:fixed;right:8px;bottom:8px;z-index:99999;width:min(760px,96vw);height:min(420px,60vh);max-width:98vw;max-height:96vh;min-width:260px;min-height:70px;resize:both;overflow:hidden;display:flex;flex-direction:column;background:#10161dee;color:#dfe6ee;border:1px solid #3b82a0;border-radius:6px;font:12px/1.35 system-ui,sans-serif}
#mds-lab.shut .mdl-main{display:none}#mds-lab.shut{width:auto !important;height:auto !important;min-height:0;resize:none}
#mds-lab .mdl-head{display:flex;gap:6px;align-items:center;padding:4px 6px;border-bottom:1px solid #26323d;cursor:move;user-select:none}
#mds-lab .mdl-head b{margin-right:auto}#mds-lab button{font:inherit;color:inherit;background:#22303b;border:1px solid #3b4a57;border-radius:4px;padding:2px 8px;cursor:pointer}
#mds-lab input{font:inherit;color:inherit;background:#0b1015;border:1px solid #3b4a57;border-radius:4px;padding:2px 6px;width:220px}
#mds-lab .mdl-main{overflow:auto;padding:6px;flex:1 1 auto;min-height:0}#mds-lab table{border-collapse:collapse;width:100%;margin-top:6px}#mds-lab th,#mds-lab td{border-bottom:1px solid #222c35;padding:2px 5px;text-align:left;white-space:nowrap}
#mds-lab th{color:#9fb3c4;font-weight:600}#mds-lab .mdl-dim{color:#8a99a8}#mds-lab .mdl-line{margin-bottom:3px}
#mds-lab tr[data-k],#mds-lab .mdl-sec{cursor:pointer}#mds-lab tr.mdl-p td{background:#17212b}#mds-lab tr.mdl-m td{background:#131b23}#mds-lab tr[data-k]:hover td{background:#1d2a35}
#mds-lab .mdl-sec{margin-top:8px;color:#9fb3c4;font-weight:600;user-select:none}
#mds-lab .mdl-cols{display:flex;flex-wrap:wrap;gap:4px 12px;margin:4px 0;color:#c9d4de}#mds-lab .mdl-cols label{white-space:nowrap;cursor:pointer}#mds-lab .mdl-cols input{width:auto;margin:0 3px 0 0}</style>
<div class="mdl-head"><b>Combat lab</b><input id="mdl-label" placeholder="label, e.g. smite on, boss" maxlength="80"><button id="mdl-start">Start</button><button id="mdl-stop">Stop</button><button id="mdl-export" title="The lab's rows, summary and cards as JSON">Export</button><button id="mdl-frames" title="The raw messages the game sent while a label was recording, as one gzipped file: about two hours of a dungeon, or about a day with Settings \u2192 Long lab recording">Export frames</button><button id="mdl-cols" title="Choose the columns of the hit table">Columns</button><button id="mdl-clear" title="Forget the lab's rows (the raw frames stay)">Clear</button><button id="mdl-fold" title="Fold to the title bar">\u2013</button><button id="mdl-hide" title="Hide the panel; the lab keeps recording. Settings \u2192 Show the combat lab panel brings it back">\u2715</button></div>
<div class="mdl-main"><div id="mdl-body"></div></div>`;
        document.body.appendChild(root); labUi.root = root; labUi.body = root.querySelector("#mdl-body");
        const input = root.querySelector("#mdl-label");
        // The game's own key handling must not see what is typed here.
        for (const ev of ["keydown", "keyup", "keypress"]) input.addEventListener(ev, e => e.stopPropagation());
        root.querySelector("#mdl-start").addEventListener("click", () => { const v = input.value.trim(); if (v) labMark(v); });
        input.addEventListener("keydown", e => { if (e.key === "Enter") { const v = input.value.trim(); if (v) labMark(v); } });
        root.querySelector("#mdl-stop").addEventListener("click", () => labMark(""));
        root.querySelector("#mdl-export").addEventListener("click", labExport);
        root.querySelector("#mdl-frames").addEventListener("click", e => {
            const b = e.currentTarget; if (b.disabled) return;
            const label = b.textContent; b.disabled = true;
            labExportFrames((done, packing) => { b.textContent = `${packing ? "Packing" : "Reading"} ${done.toLocaleString("en-US")}`; }).catch(error => warn("export frames", error)).then(() => { b.disabled = false; b.textContent = label; });
        });
        root.querySelector("#mdl-cols").addEventListener("click", () => { labUi.showCols = !labUi.showCols; labDraw(true); });
        labUi.body.addEventListener("change", e => { const box = e.target.closest("input[data-col]"); if (!box) return;
            const h = labHiddenCols(), k = box.getAttribute("data-col"); if (box.checked) h.delete(k); else h.add(k);
            try { localStorage.setItem("mds-lab-cols", JSON.stringify([...h])); } catch (_e) { /* fine */ } labDraw(true); });
        root.querySelector("#mdl-clear").addEventListener("click", () => { lab.clear(); labDraw(true); });
        labUi.body.addEventListener("click", e => { const t = e.target.closest("[data-k]"); if (!t) return; const k = t.getAttribute("data-k"), x = labUi.exp || (labUi.exp = new Set());
            if (x.has(k)) x.delete(k); else x.add(k); labDraw(true); });
        root.querySelector("#mdl-fold").addEventListener("click", () => { labUi.open = !labUi.open; root.classList.toggle("shut", !labUi.open); });
        root.querySelector("#mdl-hide").addEventListener("click", () => { labShow(false); const cb = document.querySelector("#mds-lab-show"); if (cb) cb.checked = false; });
        // Resizable from the bottom-right corner (operator, 2026-11-28); the size is remembered like the position.
        try { const sz = JSON.parse(localStorage.getItem("mds-lab-size") || "null"); if (sz && sz.w > 0 && sz.h > 0) Object.assign(root.style, { width: Math.min(sz.w, window.innerWidth * 0.98) + "px", height: Math.min(sz.h, window.innerHeight * 0.96) + "px" }); } catch (_e) { /* fine */ }
        try { const at = JSON.parse(localStorage.getItem(LAB_POS_KEY) || "null"); if (at && Number.isFinite(at.x) && Number.isFinite(at.y)) labPlace(root, at.x, at.y); } catch (_e) { /* fine */ }
        if (typeof ResizeObserver === "function") {
            let t = null;
            new ResizeObserver(() => { if (root.classList.contains("shut")) return; clearTimeout(t); t = setTimeout(() => {
                try { localStorage.setItem("mds-lab-size", JSON.stringify({ w: Math.round(root.offsetWidth), h: Math.round(root.offsetHeight) })); } catch (_e) { /* fine */ } }, 300); }).observe(root);
        }
        const head = root.querySelector(".mdl-head");
        head.addEventListener("pointerdown", e => {
            if (e.button !== 0 || e.target.closest("button,input")) return;
            const r = root.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
            head.setPointerCapture(e.pointerId); e.preventDefault();
            let last = null;
            const move = ev => { last = labPlace(root, ev.clientX - dx, ev.clientY - dy); };
            const up = () => { head.removeEventListener("pointermove", move); head.removeEventListener("pointerup", up); head.removeEventListener("pointercancel", up);
                if (last) { try { localStorage.setItem(LAB_POS_KEY, JSON.stringify(last)); } catch (_e) { /* fine */ } } };
            head.addEventListener("pointermove", move); head.addEventListener("pointerup", up); head.addEventListener("pointercancel", up);
        });
        labDraw(true);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Start
    // ---------------------------------------------------------------------------------------------------------------
    hookConstructor(); hookPrototype(); hookMessageData();
    if (!perfTime("load: game data at start", refFromCache)) setTimeout(refFromCache, 5000); else perfMark("game data read from the cache");
    const boot = () => { panel.refresh(); try { labMount(); } catch (error) { warn("lab panel", error); } };
    if (document.body) boot(); else document.addEventListener("DOMContentLoaded", boot, { once: true });
    // Diagnostics and the replay harness (test/index.html): feed() takes a frame as the game would send it.
    W.__mds = { perf: () => { const r = perfReport(); try { console.table(r.thisScript.rows); if (Array.isArray(r.byScript)) console.table(r.byScript); } catch (_e) { /* fine */ } return r; }, talismans, talismanStatus: () => JSON.stringify(talismanStatus()), talismanClear: kind => talismanClear(kind === "plan" ? "plan" : "all"), talismanSpend: id => JSON.stringify(talismanSpend(id)), talismanRolls: () => { try { return JSON.parse(localStorage.getItem(TALISMAN_ROLLS_KEY) || "[]"); } catch (_e) { return []; } }, get lab() { return lab; }, labExportFrames, state, ref, prices, version: VERSION, build: BUILD, panel, toolasha: TOOLASHA, importToolasha, xp: { record: xpRec, summary: () => xpSummary(serverNow()), levelOf, toNextLevel }, importProgress, importRecordData, meter: () => state.meter.snapshot(), damage: () => state.damage, money: () => deriveMoney(state.timeline, panel.moneyCtx()), derive: () => derive(state.timeline, serverNow(), { selfName: state.characterName, recordStart: state.meta.recordStart || 0, isChest: h => !!ref.chestItems[h], isKey: h => ref.keyItems.has(h), isCounted, keyOf: z => (ref.dungeons[z] && ref.dungeons[z].keyItem) || null, maxWavesOf: z => (ref.dungeons[z] && ref.dungeons[z].maxWaves) || null }), feed: f => onMessage(typeof f === "string" ? f : JSON.stringify(f)), feedOut: f => onOutgoing(typeof f === "string" ? f : JSON.stringify(f)), flush: () => state.record && state.record.flush(), status: () => ({ character: state.characterName, events: state.counts.events, frames: state.counts.frames, sockets: state.sockets, viaData: state.viaData, ref: ref.ready, run: state.run && { zone: state.run.zone, waves: state.run.waves }, record: state.record && state.record.stats() }) };
    info(`v${VERSION} loaded`);
})();
