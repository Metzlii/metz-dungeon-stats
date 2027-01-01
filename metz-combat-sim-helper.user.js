// ==UserScript==
// @name         Metz Combat Sim Helper
// @namespace    mwi-party-export
// @version      0.8.34
// @license      MIT
// @description  Companion to the Metz Combat Simulator: exports your party from the game by opening each member's profile, imports it on the simulator's page with one click, and brings a loadout tuned there back into the game with a step-by-step helper. Read-only on the game's socket: it listens and sends nothing anywhere.
// @match        https://www.milkywayidle.com/*
// @match        https://milkywayidle.com/*
// @match        https://www.milkywayidlecn.com/*
// @match        https://milkywayidlecn.com/*
// @match        https://test.milkywayidle.com/*
// @match        https://metzlii.github.io/metz-combat-simulator/*
// @grant        unsafeWindow
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM_addValueChangeListener
// @grant        GM_registerMenuCommand
// @grant        GM.registerMenuCommand
// @run-at       document-start
// ==/UserScript==
// 0.8.34 (2026-12-31): the export carries each player's game mode (Standard, Ironcow, Legacy Ironcow), so the simulator can
//   turn its Iron Cow mode on by itself.
// 0.8.33 (2026-12-30), the talisman window: the open talisman is known by its id, so two with the same lines are told apart.
// 0.8.32 (2026-12-30), Work out a plan here: the orbs and talisman cores you already own are used on top of the coins you
//   type in, and used first. Needs Send to game pressed once more on the simulator (1.0.227).
// 0.8.31 (2026-12-30), Next price: the simulator takes the prices by itself, and the old list goes away when you simulate
//   another zone there. Metz Dungeon Stats now has the same box; with both installed, only one is shown.
// 0.8.30 (2026-12-30), Next price: putting it away or finishing the list now lasts through a refresh, and the panel has
// a Next price: on/off button. The tooltip says it is optional.
// 0.8.29 (2026-12-30), talismans: opening a talisman with no weights loaded froze the game. Fixed.
// 0.8.28 (2026-12-29), talismans: when the plan says Use New Roll, Next shows the step that follows from the new roll
// (it still described the current lines).
// 0.8.27 (2026-12-29), talismans: a new roll that is worth more is kept when the plan would roll again either way
// (it said Keep Current on a plainly better roll).
// 0.8.26 (2026-12-29), talismans: Work out a plan here also asks the most to pay for 1% of the best talisman. The plan
// carries on only while the next 1% costs less, and keeps a roll that gets there cheaper. Needs the engine from simulator
// 1.0.224 or later (Send to game, or a weights file saved there).
// 0.8.25 (2026-12-29), talismans: a special line on a talisman you own that is not on the belt counts as had, so no other
// talisman is aimed at it. A plan worked out in the game is not followed once the best talisman it was made
// for has changed; the window asks for a new one.
// 0.8.24 (2026-12-29): on its own (without Metz Dungeon Stats) this script now also draws the talisman tooltip's worth,
// the Talismans tab line with its buttons and the share on each talisman's icon.
// 0.8.23 (2026-12-29): weights imported from a file through Metz Dungeon Stats are kept here too.
// 0.8.22 (2026-12-29), the talisman window: Import weights shows in the panel (it was missing from the game's real window).
// 0.8.21 (2026-12-29), the talisman window: Import weights loads a weights file saved from the simulator (Save weights
// file on a Talisman Stat Weighting), so a player can use weights someone else made for them. A special line keeps its
// rank colour (it was drawn as worth nothing when another talisman's ranks were used).
// 0.8.20 (2026-12-29), the talisman window: the best talisman is a card in the game's tooltip look above the panel, not a line of text. With
// Metz Dungeon Stats also installed, the panel's buttons no longer act twice (Work out a plan here asked for the coins twice).
// 0.8.19 (2026-12-29), the talisman window: Work out a plan here. With weights sent from the simulator (1.0.217 on), the
// window asks for the coins to spend and works the roll-by-roll plan out in the game tab, with a progress bar; the
// simulator's solver file and orb prices come with the weights. The window also shows the best talisman this one is
// measured against; on a belt a special it holds is its own and the free ones go left to right, best first.
// 0.8.18 (2026-12-29), the talisman window: View weights sits on a row with Clear weights, under the weights line.
// 0.8.17 (2026-12-29), the simulator's roll-by-roll talisman plan in the game: Send to game on a worked-out row hands
//   over that talisman's tables (kept in the game tab's own store), and the talisman window shows the next step, whether
//   to keep a new roll, and the coins left of its budget, counted from the orbs and cores used on it.
// 0.8.16 (2026-12-27), a party member with no loadout selected: the panel kept asking for their View Loadout, which
// has nothing to show (Kim's report). Their party slot names no loadout, so they fight in what they wear and their
// profile is their group gear: the note no longer names them, and their chip says "no loadout selected".
// 0.8.15 (2026-12-27), enhancers: a profile window has an "Enhancing sim" button that sends that player to the
// simulator's Enhancing tab (level, tool, gear, house, shrines, achievements, belt and talismans, as far as the
// profile shows them; nothing is sent to the game). An export also carries what an enhancer's setup needs and
// was missing: your enhancing teas, the community buffs, the skilling shrines, and every enhancing piece you own
// (tools, charms, Explorer's Gloves, the pouch).
// 0.8.7 (2026-12-25), the patch's achievements: a copy left out the seven achievements the patch added to Elite and
// Champion, so the simulator showed Elite 16 of 19 and Champion 16 of 20 for a player who has them all and applied
// neither tier's buff. A copy now sends every achievement outside Beginner and Adept.
// 0.8.6 (2026-12-23), ready for the patch: an export carries the belt and the talismans from the live game as soon as
// the game has them (it was the test server only), and the first time a live login shows a talisman the simulator's
// page is told the patch is live, so it follows the new rules without waiting for its own check.
// 0.8.5 (2026-12-23), the Loadout button on a party card: it opened nothing for a member the party had not fought beside
// since the page loaded. Their character id was read from the party list's key, which is text, and the game's own menu
// sends a number; the id is now taken from the party slot, as the game takes it, and sent as a number.
// 0.8.4 (2026-11-26), talisman colours: one palette that reads on the game's pale tooltips (teal top 4, green, blue,
// purple; G6 bright orange in the window, deep amber in the tooltip); a modifier worth nothing greys its name only, its
// grade keeps its colour.
// 0.8.3 (2026-11-26), talisman planner: with Keep the ones it has, a roll that loses a kept special is never taken;
// talisman colours: top-4 names cyan (a deeper cyan on the game's pale tooltips), the tooltip lines at the game's weight.
// 0.8.2 (2026-11-26), talisman planner: send the simulator a pending roll and it weighs keeping it against spreading
// the specials (with the saving of not finding the kept special again), a second special on one talisman counts once,
// and a keep plan leaves a G6 lock on through Attunement instead of unlocking it.
// 0.8.1 (2026-11-26), talisman window: Send to simulator (the simulator's Talisman Crafting starts from that talisman,
// site 1.0.57 on), the buttons in a second row beside the icon, the step's own modifier named ("Roll until Smite or
// Echo shows up"), the lock button, the orb in the open orb list and the Focus Orb's modifiers outlined (wrong ticks in
// red), a new roll judged in the talisman's own line order, the game's reroll box no taller than what it holds; the
// planner's routes take any special of the best talisman, the keep-the-best-line plans, and Attunement as soon as the
// grades alone reach the target. The advice sits in its own panel beside the window (bottom right, by Reroll; top left
// when the right is full), with each set of lines' worth at G6, a Worth in: switch (the plan's unit, XP / h, clears / h)
// and, with Metz Dungeon Stats, what has been spent on the talisman.
// 0.8.0 (2026-11-26), talisman advice from the simulator (test server): the Talisman Stat Weighting and Talisman
// Crafting results have a Send to game button; this script stores what they send (at once, also into a game tab that
// is already open) and, in the game's talisman window, shows what each line is worth (Modifier / Roll / Worth columns,
// names coloured by rank on the weights and grades by tier, with a key), the talisman's worth in XP / h and pace, the
// plan's next step for the talisman as it stands (Upgrade first for a talisman short of its lines; a Focus Orb step names
// the modifiers to pick), and outlines what that step presses: Upgrade, the orb slot and the orb in the list, Reroll,
// Lock / Unlock, Keep Current or Use New Roll (neither on a tie). A click that goes against the plan asks first. Clear
// plan / Clear weights beside Appearance clear it here and in Metz Dungeon Stats alike. With Stats installed, Stats
// draws all of this (and more) and this script only hands it the package; either works alone.
// 0.7.11 (2026-11-25), the test server: the helper now runs on test.milkywayidle.com too, and an export made there
// carries the belt and the talismans each character wears and those of every saved loadout (a `testServer` block),
// for the simulator's Development tools. Nothing changes on the live server.
// 0.7.10 (2026-11-24), housekeeping: one space before trailing comments, nothing else changed.
// 0.7.9 (2026-11-23), XP/hr with Metz Dungeon Stats: its damage meter under the battle cards now has an XP/hr column,
// and while that meter is showing, the XP lines above the cards are hidden (the two said the same thing, and the lines
// crowded the window). With the meter hidden, switched off or not installed, the lines show as before. The panel's
// "XP/hr: on / off" button is unchanged: off hides the lines either way.
// 0.7.8 (2026-11-23), the XP lines follow the battle window: they are placed against the cards, and were redrawn on a
// browser-window resize only. Dragging the chat panel's edge (or a block opening under the cards) resizes the battle
// window alone and left them hanging until the next slow tick. The battle area and its unit grids are now watched for
// size changes and the lines redrawn on the next frame. And the panel folds: a chevron on its title hides the players
// and the simulator row and keeps the header with its buttons. Folded is the default; a loadout sent from the
// simulator, an open paste box or the loadout helper at work keep their row shown.
// 0.7.7 (2026-11-23), one click to a party member's profile or loadout: the game puts Profile and View Loadout behind
// a menu on each party card, two clicks a member, ten for a party. The My Party screen now has a "Profile" and a
// "Loadout" button under each member, and the battle window a small "Profile" under each player. A button asks the
// GAME to do what its own menu entry does: it calls the game's own handlers (handleViewProfile with the name,
// handleViewLoadout with the member's character id and the party context, read in the game's bundle 2026-11-23), so
// the game opens its own window and the script then hears the answer as before. One click of yours, one request of
// the game's; nothing is asked on a timer or without your click. The panel's "Buttons: on / off" hides them.
// Your own card: the game lays your loadout picker and Ready button over the lower part of your avatar; they are
// restyled onto the party name's line, so your card reads like the others. The XP/hr lines and that block follow a
// window resize on the next frame.
// 0.7.6 (2026-11-22), saved loadouts and their enhancement levels: a saved loadout names each item's enhancement
// level as it was when the loadout was saved (`wearableMap`: "<character>::<location>::<item>::<level>"), and with the
// game's "Use highest enhancement level" ticked (the default; the loadout's `useExactEnhancement` is then not true)
// the game equips your highest copy of the item whatever level was saved. The operator's "Solo Combat" still named a
// +16 robe and +10 earrings while he owned and wore the +17 and the +12 (no other copy).
// (1) THE EXPORT sends each saved row at the level the game equips: your highest copy, or exactly the saved level
// when the loadout has "Use highest enhancement level" unticked. The simulator no longer runs your saved loadouts on
// old levels, and your own profile matches the loadout you are wearing again.
// (2) ON THE GAME'S LOADOUT PAGE every gear tile shows the level the loadout has saved ("saved +10"), amber when it
// is below your best copy, with the tooltip saying which copy the game will equip; the Equipment heading counts the
// rows that are behind. The game shows no levels there at all. MWIPartyExport.savedLevels() reports what was read.
// 0.7.5 (2026-11-22), a profile viewed in combat is the group loadout: while your party is fighting, every member
// is wearing the loadout they selected for group combat, so the profile you open then already shows it. The script
// now takes it as their group loadout on the spot (the game's `new_battle` names who is in your battle, and the
// stream of battle messages says the fight is still on), with no View Loadout click and no "No group combat
// loadout yet" note. Out of combat nothing changes: the profile is what they wear right now, and View Loadout is
// still the way to their group loadout. The newest reading wins, whichever button it came from.
// 0.7.4 (2026-11-20), the party names the group loadout: every party slot carries the id of the loadout its
// member has selected (`partyInfo.partySlotMap[slot].characterLoadoutID`, measured 2026-11-20). (1) YOUR OWN group
// loadout is marked straight from your slot's id, with no View Loadout click on yourself: the chip reads
// "group loadout: <name>" and your name leaves the view-loadout note; outside a party your own viewing is still
// matched by content. (2) A teammate whose slot id has changed since you viewed their loadout is flagged
// "group loadout changed, view again" on the chip and in the note; the old viewing is exported until then.
// 0.7.3 (2026-11-20), View Loadout: the game's new "View Loadout" button on a party member (Settings menu) shows
// the loadout they have SELECTED FOR GROUP COMBAT, whatever they are doing right now, while View Profile shows
// what they are wearing at that moment (a solo-combat or crafting set, as often as not). The script now reads
// both: the profile stays the export's "As exported" set, and the viewed loadout rides along in `loadouts`
// marked `groupCombat: true` -- for a teammate as their one entry, for you as the mark on the matching saved
// loadout (or an extra entry when none matches). The simulator puts the marked loadout on the player at import
// and selects it in the picker, with "As exported" a pick away. The chip reads "group loadout" with the age of
// the viewing; Clear drops the stored viewings with the profiles; the panel's notes ask for View Loadout and the
// bottom row says "Loadout from the simulator: none sent to this script ...".
// 0.7.2 (2026-11-02), solo players: (1) your saved loadouts now ride every export of your own character, whatever
// order the game sent things in -- the inventory block used to be rebuilt at each login without them, and the copy
// stored for the simulator's "Import from the sim helper" button could then go out without a `loadouts` field (a
// solo player saw no loadout picker on the simulator). The stored copy is refreshed whenever the game sends the
// loadouts, and the export reads them off the game's live map. (2) A player with no party has no My Party tab, so
// the panel had nowhere to mount and there was no Copy to press: the userscript manager's menu now has "Show the
// Combat sim helper panel", which floats the panel on any screen; its Minimize button reads Hide there and puts it away.
// 0.7.1 (2026-10-30), the right copy in the picker: when you own an item at several enhancement
// levels the game's picker lists each copy with the same icon, and the loadout helper outlined the first one
// (Kim: told to pick her +12 spear while the plan wanted the +14). It now reads the picker entries' "+N" badges
// and outlines the copy at the wanted level, or the next level above it.
// 0.7.0 (2026-10-29), outsiders and loadouts: (1) profiles of players outside your party are not collected
// unless the panel's "Outsiders" switch is on (off by default: most people only ever need their party, and a
// profile opened out of curiosity used to land in the export); your own profile and anyone named on the party
// panel are always collected. (2) Your own export carries `loadouts`: every combat loadout saved in the game
// (gear with enhancement levels, abilities with their levels, food, drinks, trigger lists), so the simulator can
// offer them in a picker and sim them all against every planet. Teammates' profiles never carry loadouts.
// 0.6.12 (2026-10-23), stage XP/hr: when the "MWI 战斗动画" stage covers the game's unit cards, each shown skill
// gets a green bar under the stage actor's cast bar (the stage's `.bfx-ext` slot): filled to the skill's progress
// through its current level, labelled with its XP/hr; time to level and the profile reminder stay in the tooltip.

// Metz Combat Sim Helper 0.6.3 (2026-09-22) -- named MWI Party Export up to 0.5; the namespace, the DOM id, the storage
// keys and the MWIPartyExport console API keep the old name so installs and stored teams carry over. MIT licence.
//
// 0.6.3 (2026-09-22): the helper outlines the exact food or drink slot (the section wrapper is the slot elements
//   themselves, which a descendant query never returned); a second copy of the script stops itself with a console line.
// 0.6.2 (2026-09-22): food and drinks are matched slot by slot, empties included -- the game works the slots in order,
//   so a coffee in slot 3 with slot 2 empty was wrongly read as a match (QA). Each slot's tile is found by its position.
// 0.6.1 (2026-09-22): released under the MIT licence; the localhost test addresses left the @match list (Greasy Fork
//   classifies scripts by their domains). To test against a local build of the simulator, add its address under the
//   script's Settings > Includes/Excludes > User matches in Tampermonkey.
// 0.6 (2026-09-22): the simulator's loadout, back into the game. The loadout editor's "Send to game" button hands one
//   player's gear, abilities, food, drinks and trigger lists to this script (or copies them as JSON to paste into the
//   panel); on the party screen the panel offers "Set up this loadout", and a helper walks the player through the
//   Loadouts screen step by step -- it outlines the control to click (slots, picker entries, the picker's Remove,
//   trigger gears) and fills each Combat Triggers dialog, and never clicks a slot, a picker item, Create/Equip/Delete
//   or Save itself. Ported from the Trial Loadout Helper in MWI Combat Data Export, with the Consumables section
//   added and measured in QA. The panel is content-height under the party cards.
// 0.5 (2026-09-21): the export marks who is in the party right now (`inParty`, read off the party panel, one
//   text node per name), so the simulator seats the actual party and benches the other imports; one stored team
//   per logged-in character, and the simulator's Import button takes the newest capture across tabs.
//
// Why this exists: importing a party into the zone simulator has meant asking every member to run the combat
// export script and paste their blob back. A shared profile already carries everything the simulator needs, so
// opening a member's profile once is enough.
//
// HOW TO USE
//   1. Install as a Tampermonkey userscript (the socket is hooked at document-start; a console paste after the
//      game has loaded sees nothing until the socket reconnects).
//   2. Open each party member's profile once -- click their name in the party panel or in chat, then Profile.
//      Your own counts too: open your own profile.
//   3. The panel at the top right lists who has been collected. Press Copy and paste into the Metz Combat
//      Simulator's import box -- it reads the paste on its own, there is no button to press after it.
//   Solo (0.7.2): with no party there is no My Party tab for the panel to sit on. Open your own profile (click
//      your name in chat, then Profile), then either press "Import from the sim helper" on the simulator's page --
//      the export is stored for it the moment a profile is collected -- or pick "Show the Combat sim helper panel"
//      from the userscript manager's menu (the Tampermonkey icon) to float the panel and press Copy.
//
// WHAT A SHARED PROFILE CARRIES
//   From `profile_shared` the script reads: skill levels, every equipped item with its enhancement level, the
//   five equipped abilities with their levels, the ability/item trigger map, house room levels, guild shrine
//   levels, the equipped combat food and drinks, whether the character has a Moo Pass, and the unlocked
//   ACHIEVEMENTS -- three tiers the simulator turns into combat buffs (+2% damage, +2% wisdom, +2% rare find) and
//   the Champion tier, whose +0.2% enhancing success the site's enhancement costs read (0.6.4).
//
//   The achievements are found by SHAPE rather than by field name: the profile is walked for any map keyed by
//   `/achievements/...` or any array of rows carrying an `achievementHrid`, and a row is treated as unlocked
//   unless it says otherwise. The message they arrive in is large and the capture this script was written
//   against was size-capped before reaching them, so the key was never confirmed; walking for the shape means a
//   rename does not break it. If a profile ever comes through without them the panel says so, and
//   `MWIPartyExport.merge(thatMembersOwnExport)` attaches them by hand.
//
// WHAT VIEW LOADOUT CARRIES (0.7.3)
//   `loadout_shared` arrives when you open a party member's Settings > View Loadout: the loadout they have
//   selected for group combat -- every worn slot with its enhancement level (`wearableItemMap`), the five
//   abilities with their levels (`equippedAbilities`), the food and drinks (`combatConsumables`) and both trigger
//   maps. No skill levels, rooms, shrines or achievements: those stay with the profile. Kept per character
//   beside the collected profiles and attached to the export as the `groupCombat` loadout; the same outsiders
//   rule applies (a member of your party, you, or anyone with the Outsiders switch on).
//   The message carries no loadout id or name. The id is in the party data instead: each slot of
//   `partyInfo.partySlotMap` (the login message, then every `party_updated`) has `characterID` and
//   `characterLoadoutID`. Your own id names one of your saved loadouts, which is then the group loadout with no
//   viewing needed. A teammate's id cannot be turned into gear (their saved loadouts are never sent), but it is
//   remembered with their viewed loadout, and a different id later means they changed their selection.
//
// WHAT YOU OWN (your own character only)
//   A shared profile shows what a member is WEARING, never their bag, so nobody's inventory can be read from
//   their profile. Your own is different: the game sends it to your client at login (`init_character_data`),
//   and this script keeps the combat-relevant part of it -- every piece of equipment you own, worn or in the
//   bag, with its enhancement level and how many you hold, and every ability you have learned with its level.
//   Only gear that can matter in a fight goes: skilling tools, skilling charms and skilling outfits are left out.
//   What you are wearing and the abilities you have slotted are left out too: the export already lists them, so
//   `owned` holds your spares. Achievements are cut to the four tiers whose buffs the simulator uses.
//
// ENHANCING AND ALCHEMY (every character)
//   A cape cannot be traded, so its wearer enhances it; the upgrade finder costs a cape on the wearer's own
//   enhancing and prices the spare capes it protects with at what the wearer's alchemy gets decomposing them. So each
//   character carries `skilling: { enhancingLevel, alchemyLevel, enhancingTool, alchemyTool, speedGear }`: the two
//   levels and the two worn tools come from the profile; `speedGear` is the enhancing-speed pieces (Enhancer's Top and
//   Bottoms, Enchanted Gloves, Chance Cape, Necklace of Speed, Philosopher's Necklace) -- what a profile shows worn, and
//   for your own character everything of those in your bag too.
//   It rides on YOUR character's entry in the team export as `owned: { equipment, abilities }`, so open your own
//   profile as well. The simulator's pickers list it as an Owned group. Coins, materials and consumables are not
//   included.
//   The game's `items_updated` / `abilities_updated` messages keep it current while you play; a page reload
//   re-reads it from scratch. The same login message also carries your achievements, so your own entry gets
//   them without a merge.
//
// SKILL EXPERIENCE (2026-10-03; teammates since build teammate-xp-1, 2026-10-05)
//   A profile gives levels, and a level says nothing about how far into it a player is: the simulator's Skill
//   levelling started every curve at the start of the level, so a skill 91% of the way to its next level was costed
//   the whole level (operator: 32M XP to go, the sim assumed 369M). Your own entry carries
//   `skillExperience: { attack, magic, melee, ranged, defense, stamina, intelligence }`, each skill's TOTAL experience
//   as the game counts it -- read at login and kept current from every `action_completed`, which ends with the
//   skills' new totals. A teammate's entry carries theirs too, from their profile (each skill row has `experience`
//   as well as `level`), as it stood when you opened it -- the 0.6.5 note that profiles show levels only was wrong.
//
// XP PER HOUR IN THE BATTLE WINDOW (build xp-rate-1, 2026-10-05)
//   Above each player's card in a fight: XP/hr and time to level for up to two skills, from the game's real numbers
//   and a clock that starts when the session's first wave completes. Yours is exact. A teammate's time to level
//   needs their profile opened once; it is remembered across refreshes, and a reminder shows on their card only
//   when the count has gone stale. The details are with the code (search "XP per hour in the battle window").
//
// Read-only. It adds one listener to the game's websocket, keeps what it hears in memory and in this browser's
// localStorage, and never sends a request of its own anywhere. The one-click Profile and Loadout buttons (0.7.7) ask
// the game to open its own profile or loadout window, exactly as its menu entry does, once per click of yours.
//
// ONE CHARACTER PER TAB (build per-character-store, 2026-09-21)
//   localStorage is shared by every tab on the site, and this used to keep ONE collected party and ONE inventory
//   for the whole browser. A player running two characters in two tabs therefore saw one tab's party in the other,
//   and worse, an `items_updated` heard in the second tab was written into the first character's inventory
//   (operator, 2026-09-21). Now every store is keyed by the character the tab is logged in as -- the game names it
//   in `init_character_data` -- and an inventory update is applied only when it is that character's. Profiles
//   collected before the name arrives wait in the tab's own sessionStorage, which no other tab can read, and move
//   into the character's bucket the moment the name does. Two tabs of the SAME character share one bucket and keep
//   each other current instead of overwriting each other.

(function () {
    "use strict";

    const LOG = "[Metz Combat Sim Helper]";
    // With grants the script runs beside the page, not in it: the socket is hooked on the page's own window.
    const pageWindow = (() => { try { return typeof unsafeWindow !== "undefined" ? unsafeWindow : window; } catch (_e) { return window; } })();
    // Two copies at once (a Greasy Fork install beside a file install, 2026-09-22) drew two panels and split the
    // storage between them. The page window is shared by every copy, so the second one stops here.
    if (pageWindow.__metzCombatSimHelper) { console.warn(`${LOG} another copy of this script is already running (${pageWindow.__metzCombatSimHelper}); this one stops. Remove the duplicate in your script manager.`); return; }
    try { pageWindow.__metzCombatSimHelper = "0.6.3"; } catch (_e) { /* fine */ }
    // Every build is 0.1 until QA is done, so the build tag is what tells two installs apart.
    // The running script's own version: the header's @version, as the script manager reports it, so this can never
    // trail a release again (it read "0.6.11" all the way to 0.7.4). The literal is only for a manager without GM_info.
    const BUILD_TAG = (() => {
        try { return (typeof GM_info !== "undefined" && GM_info && GM_info.script && GM_info.script.version) || "0.7.10"; }
        catch (_e) { return "0.7.11"; }
    })();
    // The stores every build before per-character-store wrote: one party and one inventory for the whole browser.
    // Read once, by the character they describe, then removed.
    const LEGACY_STORE = "mwi.partyExport.v1";
    const LEGACY_OWNED = "mwi.partyExport.owned.v1";
    // Per character, in localStorage: `<prefix><character name>`.
    const STORE_PREFIX = "mwi.partyExport.v2.";
    const OWNED_PREFIX = "mwi.partyExport.owned.v2.";
    // This tab only, in sessionStorage, until the game names the character.
    const PENDING_STORE = "mwi.partyExport.pending";
    const PENDING_OWNED = "mwi.partyExport.pending.owned";
    const GROUP_PREFIX = "mwi.partyExport.group.v2."; // 0.7.3: the group-combat loadouts seen through View Loadout
    const PENDING_GROUP = "mwi.partyExport.pending.group";
    // Every combat DRINK in the game data ends in `_coffee` and no combat FOOD does (checked against all 54
    // combat consumables), which is how the two are told apart without shipping the item table.
    const isDrink = (hrid) => /_coffee$/.test(String(hrid || ""));
    // The five combat shrines, keyed as a character export names them. A level the game omits is 0, not unknown.
    const SHRINES = ["force", "tempo", "spirit", "rarity", "scholar"];
    const SKILL_FIELD = {
        "/skills/attack": "attackLevel", "/skills/magic": "magicLevel", "/skills/melee": "meleeLevel",
        "/skills/ranged": "rangedLevel", "/skills/defense": "defenseLevel", "/skills/stamina": "staminaLevel",
        "/skills/intelligence": "intelligenceLevel",
    };

    // The combat skills' total experience, keyed as the simulator names the skills.
    const SKILL_XP = { "/skills/attack": "attack", "/skills/magic": "magic", "/skills/melee": "melee", "/skills/ranged": "ranged",
        "/skills/defense": "defense", "/skills/stamina": "stamina", "/skills/intelligence": "intelligence" };
    // 0.8.10 (operator, 2026-12-26): the total level, which some gear asks for (Orion's Belt needs 1,500). The game
    // lists it as a skill of its own; where a profile leaves that row out, every skill's level is summed instead.
    const totalLevelOf = (rows) => {
        const list = (Array.isArray(rows) ? rows : []).filter(r => r && r.skillHrid);
        const row = list.find(r => r.skillHrid === "/skills/total_level");
        if (row && Number(row.level) > 0) return Math.floor(Number(row.level));
        return list.length >= 15 ? list.reduce((sum, r) => sum + (Math.floor(Number(r.level)) || 0), 0) : null;
    };
    const skillExperienceOf = (rows) => {
        const out = {};
        for (const row of rows || []) if (row && SKILL_XP[row.skillHrid] && Number.isFinite(Number(row.experience))) out[SKILL_XP[row.skillHrid]] = Number(row.experience);
        return out;
    };

    const characters = new Map(); // name -> { export, collectedAt, combatLevel, hasMooPass }
    const groupLoadouts = new Map(); // name -> the loadout selected for group combat, as View Loadout showed it (0.7.3)
    let socketsSeen = 0;
    // When this script started, in milliseconds since the page began loading, and how far the page had got. A start
    // after the game has opened its connection is a start the constructor hook cannot do anything about.
    const startedAtMs = (() => { try { return Math.round(performance.now()); } catch (_e) { return null; } })();
    const startedReadyState = (() => { try { return document.readyState; } catch (_e) { return null; } })();
    let messagesHeard = 0, heardViaData = 0, loginHeard = false;

    // ---- storage ---------------------------------------------------------------------------------------
    // The character this tab is logged in as. Null until `init_character_data` says; everything read or written
    // before then goes through the tab's own sessionStorage, which no other tab can see.
    let character = null;
    const area = (session) => (session ? sessionStorage : localStorage);
    const readRaw = (key, session) => { try { return JSON.parse(area(session).getItem(key) || "null"); } catch (_e) { return null; } };
    const writeRaw = (key, value, session) => { try { area(session).setItem(key, JSON.stringify(value)); } catch (_e) { /* private window, or full */ } };
    const dropRaw = (key, session) => { try { area(session).removeItem(key); } catch (_e) { /* fine */ } };
    const pending = () => !character;
    const storeKey = () => (character ? STORE_PREFIX + character : PENDING_STORE);
    const ownedKey = () => (character ? OWNED_PREFIX + character : PENDING_OWNED);
    const groupKey = () => (character ? GROUP_PREFIX + character : PENDING_GROUP);

    function load() {
        characters.clear();
        const raw = readRaw(storeKey(), pending());
        if (raw && typeof raw === "object") for (const [name, entry] of Object.entries(raw)) characters.set(name, entry);
        groupLoadouts.clear();
        const group = readRaw(groupKey(), pending());
        if (group && typeof group === "object") for (const [name, entry] of Object.entries(group)) if (entry && Array.isArray(entry.equipment)) groupLoadouts.set(name, entry);
    }
    function save() {
        try { currentPartyNames(); } catch (_e) { /* the panel is optional */ } // remember the party as of this change
        Promise.resolve().then(storeForSite); // after this write: the simulator's Import button reads the same team

        writeRaw(storeKey(), Object.fromEntries(characters), pending());
        writeRaw(groupKey(), Object.fromEntries(groupLoadouts), pending());
    }

    // ---- achievements ----------------------------------------------------------------------------------
    /**
     * Find the unlocked achievements anywhere in a shared profile and return them as the `{ hrid: true }` map
     * the importer reads. The client clearly has them -- a shared profile's own Achievements tab lists every
     * tier -- but the capture sample that this script was first written against was size-capped and cut the
     * message off before them, so the KEY is not known for certain. Rather than guess one, this walks the
     * profile for the shape: any map keyed by `/achievements/...`, or any array of rows carrying an
     * `achievementHrid`. If the game renames the field, this keeps working.
     */
    function findAchievements(root) {
        const out = {};
        const seen = new Set();
        const isHrid = (k) => typeof k === "string" && k.startsWith("/achievements/");
        // An entry counts as unlocked unless it says otherwise. A bare `true`, a row object, or a timestamp all
        // mean unlocked; only an explicit false-y completion flag is a lock.
        const unlocked = (value) => {
            if (value === false || value === null || value === undefined) return false;
            if (typeof value !== "object") return true;
            for (const flag of ["isCompleted", "completed", "isUnlocked", "unlocked"]) {
                if (flag in value) return !!value[flag];
            }
            return true;
        };
        const walk = (node, depth) => {
            if (!node || typeof node !== "object" || depth > 6 || seen.has(node)) return;
            seen.add(node);
            if (Array.isArray(node)) {
                for (const row of node) {
                    if (row && typeof row === "object" && isHrid(row.achievementHrid) && unlocked(row)) out[row.achievementHrid] = true;
                    else walk(row, depth + 1);
                }
                return;
            }
            for (const [key, value] of Object.entries(node)) {
                if (isHrid(key)) { if (unlocked(value)) out[key] = true; continue; }
                walk(value, depth + 1);
            }
        };
        walk(root, 0);
        return Object.keys(out).length ? out : null;
    }

    /**
     * Every trigger list in the profile, abilities AND consumables, as one map. The profile names its ability
     * triggers `abilityCombatTriggersMap`, and that name says abilities: if the game keeps food and drink triggers in
     * a sibling map, reading only that one drops every consumable trigger and the simulator silently falls back to
     * the items' game defaults. So, as with achievements, this finds the maps by SHAPE -- any object keyed by
     * `/abilities/...` or `/items/...` whose values are null or lists of trigger rows -- and merges them.
     * `null` values are kept: a present-but-null list is the game's empty condition set (ZONE-17).
     */
    function findTriggers(root) {
        const out = {};
        const seen = new Set();
        const isKey = (k) => typeof k === "string" && /^\/(abilities|items)\//.test(k);
        const isRow = (t) => t && typeof t === "object" && "dependencyHrid" in t && "conditionHrid" in t && "comparatorHrid" in t;
        const isList = (v) => v === null || (Array.isArray(v) && v.every(isRow));
        const walk = (node, depth) => {
            if (!node || typeof node !== "object" || depth > 6 || seen.has(node)) return;
            seen.add(node);
            if (Array.isArray(node)) { for (const item of node) walk(item, depth + 1); return; }
            const entries = Object.entries(node);
            const keyed = entries.filter(([k]) => isKey(k));
            // A trigger map is an object whose ability/item keys ALL hold trigger lists. A mixed object is not one.
            if (keyed.length && keyed.every(([, v]) => isList(v))) {
                for (const [k, v] of keyed) if (!(k in out)) out[k] = v;
                return;
            }
            for (const [, v] of entries) walk(v, depth + 1);
        };
        // The ability map first, so it wins any key collision; then everything else the walk finds.
        if (root && root.abilityCombatTriggersMap) walk({ abilityCombatTriggersMap: root.abilityCombatTriggersMap }, 0);
        walk(root, 0);
        return out;
    }

    // Every item hrid that can matter in a fight: gear with any combat stat, plus the combat-skill charms (they steer
    // combat XP). Skilling tools, skilling charms and skilling outfits and capes are left out -- 177 of the game's 532
    // equippables, which were a third of a real export's rows. Generated from init_client_data.json (2026-09-19, 355
    // items); the game never sends its item table on the socket, so it is baked in. Regenerate when the game adds gear.
    const EQUIPPABLE = new Set("acrobatic_hood,acrobatic_hood_refined,advanced_attack_charm,advanced_defense_charm,advanced_intelligence_charm,advanced_magic_charm,advanced_melee_charm,advanced_ranged_charm,advanced_stamina_charm,advanced_task_badge,anchorbound_plate_body,anchorbound_plate_body_refined,anchorbound_plate_legs,anchorbound_plate_legs_refined,arcane_bow,arcane_crossbow,arcane_fire_staff,arcane_nature_staff,arcane_shield,arcane_water_staff,azure_boots,azure_buckler,azure_bulwark,azure_gauntlets,azure_helmet,azure_mace,azure_plate_body,azure_plate_legs,azure_spear,azure_sword,bamboo_boots,bamboo_gloves,bamboo_hat,bamboo_robe_bottoms,bamboo_robe_top,basic_attack_charm,basic_defense_charm,basic_intelligence_charm,basic_magic_charm,basic_melee_charm,basic_ranged_charm,basic_stamina_charm,basic_task_badge,beast_boots,beast_bracers,beast_chaps,beast_hood,beast_tunic,birch_bow,birch_crossbow,birch_fire_staff,birch_nature_staff,birch_shield,birch_water_staff,bishops_codex,bishops_codex_refined,black_bear_shoes,blazing_trident,blazing_trident_refined,blooming_trident,blooming_trident_refined,burble_boots,burble_buckler,burble_bulwark,burble_gauntlets,burble_helmet,burble_mace,burble_plate_body,burble_plate_legs,burble_spear,burble_sword,cedar_bow,cedar_crossbow,cedar_fire_staff,cedar_nature_staff,cedar_shield,cedar_water_staff,centaur_boots,chaotic_flail,chaotic_flail_refined,cheese_boots,cheese_buckler,cheese_bulwark,cheese_gauntlets,cheese_helmet,cheese_mace,cheese_plate_body,cheese_plate_legs,cheese_spear,cheese_sword,chimerical_quiver,chimerical_quiver_refined,chrono_gloves,colossus_plate_body,colossus_plate_legs,corsair_helmet,corsair_helmet_refined,cotton_boots,cotton_gloves,cotton_hat,cotton_robe_bottoms,cotton_robe_top,crimson_boots,crimson_buckler,crimson_bulwark,crimson_gauntlets,crimson_helmet,crimson_mace,crimson_plate_body,crimson_plate_legs,crimson_spear,crimson_sword,cursed_bow,cursed_bow_refined,demonic_plate_body,demonic_plate_legs,dodocamel_gauntlets,dodocamel_gauntlets_refined,earrings_of_armor,earrings_of_critical_strike,earrings_of_rare_find,earrings_of_regeneration,earrings_of_resistance,enchanted_cloak,enchanted_cloak_refined,expert_attack_charm,expert_defense_charm,expert_intelligence_charm,expert_magic_charm,expert_melee_charm,expert_ranged_charm,expert_stamina_charm,expert_task_badge,fighter_necklace,flaming_robe_bottoms,flaming_robe_top,fluffy_red_hat,frost_staff,furious_spear,furious_spear_refined,gator_vest,giant_pouch,ginkgo_bow,ginkgo_crossbow,ginkgo_fire_staff,ginkgo_nature_staff,ginkgo_shield,ginkgo_water_staff,gluttonous_pouch,gobo_boomstick,gobo_boots,gobo_bracers,gobo_chaps,gobo_defender,gobo_hood,gobo_shooter,gobo_slasher,gobo_smasher,gobo_stabber,gobo_tunic,grandmaster_attack_charm,grandmaster_defense_charm,grandmaster_intelligence_charm,grandmaster_magic_charm,grandmaster_melee_charm,grandmaster_ranged_charm,grandmaster_stamina_charm,granite_bludgeon,griffin_bulwark,griffin_bulwark_refined,griffin_chaps,griffin_tunic,grizzly_bear_shoes,guzzling_pouch,holy_boots,holy_buckler,holy_bulwark,holy_gauntlets,holy_helmet,holy_mace,holy_plate_body,holy_plate_legs,holy_spear,holy_sword,icy_robe_bottoms,icy_robe_top,infernal_battlestaff,jackalope_staff,knights_aegis,knights_aegis_refined,kraken_chaps,kraken_chaps_refined,kraken_tunic,kraken_tunic_refined,large_pouch,linen_boots,linen_gloves,linen_hat,linen_robe_bottoms,linen_robe_top,luna_robe_bottoms,luna_robe_top,maelstrom_plate_body,maelstrom_plate_body_refined,maelstrom_plate_legs,maelstrom_plate_legs_refined,magicians_hat,magicians_hat_refined,magnetic_gloves,manticore_shield,marine_chaps,marine_tunic,marksman_bracers,marksman_bracers_refined,master_attack_charm,master_defense_charm,master_intelligence_charm,master_magic_charm,master_melee_charm,master_ranged_charm,master_stamina_charm,medium_pouch,necklace_of_speed,necklace_of_wisdom,panda_gloves,pathbreaker_boots,pathbreaker_boots_refined,pathfinder_boots,pathfinder_boots_refined,pathseeker_boots,pathseeker_boots_refined,philosophers_earrings,philosophers_necklace,philosophers_ring,pincer_gloves,polar_bear_shoes,purpleheart_bow,purpleheart_crossbow,purpleheart_fire_staff,purpleheart_nature_staff,purpleheart_shield,purpleheart_water_staff,radiant_boots,radiant_gloves,radiant_hat,radiant_robe_bottoms,radiant_robe_top,rainbow_boots,rainbow_buckler,rainbow_bulwark,rainbow_gauntlets,rainbow_helmet,rainbow_mace,rainbow_plate_body,rainbow_plate_legs,rainbow_spear,rainbow_sword,ranger_necklace,redwood_bow,redwood_crossbow,redwood_fire_staff,redwood_nature_staff,redwood_shield,redwood_water_staff,regal_sword,regal_sword_refined,reptile_boots,reptile_bracers,reptile_chaps,reptile_hood,reptile_tunic,revenant_chaps,revenant_tunic,ring_of_armor,ring_of_critical_strike,ring_of_rare_find,ring_of_regeneration,ring_of_resistance,rippling_trident,rippling_trident_refined,rough_boots,rough_bracers,rough_chaps,rough_hood,rough_tunic,royal_fire_robe_bottoms,royal_fire_robe_bottoms_refined,royal_fire_robe_top,royal_fire_robe_top_refined,royal_nature_robe_bottoms,royal_nature_robe_bottoms_refined,royal_nature_robe_top,royal_nature_robe_top_refined,royal_water_robe_bottoms,royal_water_robe_bottoms_refined,royal_water_robe_top,royal_water_robe_top_refined,shoebill_shoes,sighted_bracers,silk_boots,silk_gloves,silk_hat,silk_robe_bottoms,silk_robe_top,sinister_cape,sinister_cape_refined,small_pouch,snail_shell_helmet,snake_fang_dirk,sorcerer_boots,soul_hunter_crossbow,spiked_bulwark,stalactite_spear,sundering_crossbow,sundering_crossbow_refined,tome_of_healing,tome_of_the_elements,trainee_attack_charm,trainee_defense_charm,trainee_intelligence_charm,trainee_magic_charm,trainee_melee_charm,trainee_ranged_charm,trainee_stamina_charm,treant_shield,turtle_shell_body,turtle_shell_legs,umbral_boots,umbral_bracers,umbral_chaps,umbral_hood,umbral_tunic,vampire_fang_dirk,vampiric_bow,verdant_boots,verdant_buckler,verdant_bulwark,verdant_gauntlets,verdant_helmet,verdant_mace,verdant_plate_body,verdant_plate_legs,verdant_spear,verdant_sword,vision_helmet,vision_shield,watchful_relic,werewolf_slasher,wizard_necklace,wooden_bow,wooden_crossbow,wooden_fire_staff,wooden_nature_staff,wooden_shield,wooden_water_staff".split(",").map(s => `/items/${s}`));
    const isWorn = (item) => typeof item.itemLocationHrid === "string"
        && item.itemLocationHrid.startsWith("/item_locations/") && !/\/inventory$/.test(item.itemLocationHrid);

    // The simulator applies the buffs of four achievement tiers: Novice +2% wisdom, Veteran +2% rare find, Elite +2%
    // damage, and since 0.6.4 Champion +0.2% enhancing success (the site's enhancement costs read it for a player's
    // own cape chain). A tier's buff needs EVERY achievement in it. Beginner and Adept carry nothing the simulator
    // uses and are not sent; everything else is, so an achievement the game adds to a tier that counts goes out
    // without a new list here (the patch of 2026-12-23 added seven, and a list of names to keep dropped them all).
    // The 20 names are from init_client_data.json v1.20261223.0.
    const UNUSED_ACHIEVEMENTS = new Set("bestiary_points_40,build_room_level_1,buy_trainee_charm,collection_points_200,complete_tutorial,cook_apple_gummy,cook_peach_yogurt,craft_jewelry,craft_wooden_bow,decompose_bamboo_gloves,defeat_gobo_chieftain,defeat_jerry,defeat_luna_empress,defeat_the_watcher,enhance_to_6,equip_ginkgo_weapon,gather_milk,labyrinth_floor_2,total_level_100,total_level_500".split(",").map(s => `/achievements/${s}`));
    const combatAchievements = (map) => {
        if (!map) return map;
        const kept = Object.fromEntries(Object.entries(map).filter(([hrid]) => !UNUSED_ACHIEVEMENTS.has(hrid)));
        return Object.keys(kept).length ? kept : null;
    };

    // ---- what you own ----------------------------------------------------------------------------------
    // Your character's items and abilities as the game last described them, keyed so an update replaces its row.
    // Persisted, so a Copy after a reload that happened before the socket reconnected still has them.
    let owned = null; // { name, capturedAt, items: { key: row }, abilities: { hrid: row }, achievements }
    const itemKey = (item) => item.hash || `${item.itemHrid}|${item.itemLocationHrid}|${Number(item.enhancementLevel) || 0}`;
    const slimItem = (item) => ({ itemHrid: item.itemHrid, itemLocationHrid: item.itemLocationHrid,
        enhancementLevel: Number(item.enhancementLevel) || 0, count: item.count == null ? 1 : Number(item.count) || 0 });
    // Worn or not, only combat gear: the worn skilling tools are gear too, and just as useless to a combat sim.
    const keepItem = (item) => item && item.itemHrid && EQUIPPABLE.has(item.itemHrid);
    // The enhancing-speed pieces (every item with enhancingSpeed or skillingSpeed in init_client_data, 2026-09-19).
    // 0.8.15: every piece with an enhancing or skilling stat (init_client_data, 2026-12-27): the tools, the charms,
    // Explorer's Gloves and the pouch joined the seven speed pieces.
    const SPEED_GEAR = new Set(["chance_cape", "chance_cape_refined", "enchanted_gloves", "enhancers_bottoms", "enhancers_top",
        "necklace_of_speed", "philosophers_necklace", "necklace_of_wisdom", "explorers_gloves", "explorers_gloves_refined", "guzzling_pouch",
        "trainee_enhancing_charm", "basic_enhancing_charm", "advanced_enhancing_charm", "expert_enhancing_charm", "master_enhancing_charm", "grandmaster_enhancing_charm",
        "cheese_enhancer", "verdant_enhancer", "azure_enhancer", "burble_enhancer", "crimson_enhancer", "rainbow_enhancer", "holy_enhancer", "celestial_enhancer"].map(s => `/items/${s}`));
    // What an enhancer's setup needs beyond gear (0.8.15). Your own, from the game's messages: the drinks in the
    // Enhancing slots and your skilling shrines. The community buffs are the same for every player on the server.
    const ownEnhancing = { drinks: null, community: null, shrines: null };
    const shrineLevels = (map) => { if (!map || typeof map !== "object") return null; const lv = (k) => { const v = map[`/guild_buffs/${k}_skilling`]; return Number(v && typeof v === "object" ? v.level : v) || 0; }; return { tempo: lv("tempo"), scholar: lv("scholar") }; };
    function noteEnhancing(msg) {
        if (!msg || typeof msg !== "object") return;
        if (msg.actionTypeDrinkSlotsMap && typeof msg.actionTypeDrinkSlotsMap === "object") {
            const slots = msg.actionTypeDrinkSlotsMap["/action_types/enhancing"];
            ownEnhancing.drinks = (Array.isArray(slots) ? slots : []).filter(x => x && x.itemHrid).map(x => x.itemHrid);
        }
        if (Array.isArray(msg.communityBuffs)) {
            const now = Date.now(), level = (kind) => { const b = msg.communityBuffs.find(x => x && x.hrid === `/community_buff_types/${kind}`); return b && !(b.expireTime && Date.parse(b.expireTime) < now) ? Number(b.level) || 0 : 0; };
            ownEnhancing.community = { enhancingSpeed: level("enhancing_speed"), experience: level("experience") };
        }
        if (msg.characterGuildBuffMap && typeof msg.characterGuildBuffMap === "object") ownEnhancing.shrines = shrineLevels(msg.characterGuildBuffMap);
    }
    /** The `skilling.enhancing` block of one export entry: `own` adds what only your own game shows. */
    function enhancingBlock(base, own) {
        const out = { ...(base || {}) };
        if (ownEnhancing.community) out.communityBuffs = { ...ownEnhancing.community };
        if (own && ownEnhancing.drinks) out.drinks = ownEnhancing.drinks.slice();
        if (own && ownEnhancing.shrines) out.shrines = { ...ownEnhancing.shrines };
        return Object.keys(out).length ? out : null;
    }
    const SKILLING_LEVELS = { "/skills/enhancing": "enhancingLevel", "/skills/alchemy": "alchemyLevel" };
    const TOOL_LOCATIONS = { "/item_locations/enhancing_tool": "enhancingTool", "/item_locations/alchemy_tool": "alchemyTool" };
    const gearRow = (item) => ({ itemHrid: item.itemHrid, enhancementLevel: Number(item.enhancementLevel) || 0 });
    /** The best level of each speed piece in a list of item rows. */
    const bestSpeedGear = (rows) => {
        const best = new Map();
        for (const item of rows) {
            if (!item || !SPEED_GEAR.has(item.itemHrid) || Number(item.count) === 0) continue;
            const level = Number(item.enhancementLevel) || 0;
            if (!best.has(item.itemHrid) || best.get(item.itemHrid) < level) best.set(item.itemHrid, level);
        }
        return [...best].map(([itemHrid, enhancementLevel]) => ({ itemHrid, enhancementLevel }));
    };
    const abilityRow = (a) => ({ abilityHrid: a.abilityHrid, level: Number(a.level) || 1, slotNumber: Number(a.slotNumber) || 0 });

    // A store written by an earlier build may still hold skilling gear.
    const sanitizeOwned = (raw) => {
        for (const [key, item] of Object.entries(raw.items || {})) if (!keepItem(item)) delete raw.items[key];
        return raw;
    };
    function loadOwned() {
        owned = null;
        const raw = readRaw(ownedKey(), pending());
        // A bucket only ever holds its own character's inventory; one that somehow names another is left alone.
        if (raw && raw.name && (!character || raw.name === character)) owned = sanitizeOwned(raw);
    }
    function saveOwned() {
        if (owned) writeRaw(ownedKey(), owned, pending()); else dropRaw(ownedKey(), pending());
    }

    // ---- which character this tab is -----------------------------------------------------------------
    /**
     * The game has named the character this tab is logged in as. Switch every store to that character's own
     * bucket, carry across whatever this tab collected before the name arrived (the tab's work is the tab's,
     * whoever it turns out to be), and claim the pre-per-character stores if they describe this character.
     */
    function adopt(name) {
        if (!name || character === name) return;
        const collectedBefore = new Map(characters);
        const ownedBefore = owned;
        const groupBefore = new Map(groupLoadouts);
        if (character) console.log(`${LOG} this tab is now ${name} (was ${character})`);
        character = name;
        load();
        loadOwned();
        for (const [key, entry] of collectedBefore) {
            const existing = characters.get(key);
            if (!existing || String(entry.collectedAt || "") >= String(existing.collectedAt || "")) characters.set(key, entry);
        }
        if (ownedBefore && ownedBefore.name === name && (!owned || String(ownedBefore.capturedAt || "") >= String(owned.capturedAt || ""))) owned = ownedBefore;
        dropRaw(PENDING_STORE, true);
        for (const [key, entry] of groupBefore) {
            const existing = groupLoadouts.get(key);
            if (!existing || String(entry.viewedAt || "") >= String(existing.viewedAt || "")) groupLoadouts.set(key, entry);
        }
        dropRaw(PENDING_OWNED, true);
        dropRaw(PENDING_GROUP, true);
        migrateLegacy();
        save();
        saveOwned();
        render();
    }

    /**
     * The stores every earlier build wrote: one party and one inventory for the whole browser. The inventory
     * names its character, so only that character takes it, and the party goes with it -- the same session was
     * collecting both. A browser with no legacy inventory hands the party to the first character to log in,
     * which was the only tab there was.
     */
    function migrateLegacy() {
        const legacyOwned = readRaw(LEGACY_OWNED);
        const legacy = readRaw(LEGACY_STORE);
        if (!legacyOwned && !legacy) return;
        if (legacyOwned && legacyOwned.name !== character) return; // another character's; that tab claims it
        if (legacyOwned && !owned) owned = sanitizeOwned(legacyOwned);
        if (legacy && typeof legacy === "object") for (const [name, entry] of Object.entries(legacy)) if (!characters.has(name)) characters.set(name, entry);
        dropRaw(LEGACY_OWNED);
        dropRaw(LEGACY_STORE);
        console.log(`${LOG} moved the browser-wide store to ${character}`);
    }

    // Two tabs of the SAME character share one bucket. A write made by the other tab is merged in here, so this
    // tab's next save carries the union instead of overwriting what the other collected; an emptied bucket is a
    // Clear pressed over there. (`storage` fires only in the tabs that did NOT make the change.)
    window.addEventListener("storage", (event) => {
        if (!character || !event || event.storageArea !== localStorage) return;
        if (event.key === storeKey()) {
            const raw = readRaw(storeKey());
            if (!raw || typeof raw !== "object") return;
            if (!Object.keys(raw).length) characters.clear();
            else for (const [name, entry] of Object.entries(raw)) {
                const mine = characters.get(name);
                if (!mine || String(entry.collectedAt || "") > String(mine.collectedAt || "")) characters.set(name, entry);
            }
            render();
        } else if (event.key === ownedKey()) {
            const raw = readRaw(ownedKey());
            if (raw && raw.name === character && (!owned || String(raw.capturedAt || "") > String(owned.capturedAt || ""))) { owned = sanitizeOwned(raw); render(); }
        }
    });

    // The character's loadouts (the login message carries them all; loadouts_updated replaces the map after every
    // edit), which is what the helper below compares the simulator's loadout against.
    function captureLoadouts(msg) {
        if (!msg || !msg.characterLoadoutMap || typeof msg.characterLoadoutMap !== "object") return;
        loadouts = msg.characterLoadoutMap;
        loadoutHelper.refresh();
        // The export's copy (2026-10-29): every combat loadout in the simulator's own field shapes, kept with the
        // inventory so a later export from any tab carries them. Ability levels come from the inventory's ability
        // rows (a loadout names abilities, the character holds their levels); gear levels ride in the loadout's
        // own "<characterId>::<location>::<itemHrid>::<enhancementLevel>" strings.
        if (owned) { owned.loadouts = slimLoadouts(loadouts, owned); saveOwned(); render(); }
        // The copy stored for the simulator's Import button was built when the profile was collected; a loadout
        // list that arrives or changes after that has to reach it too (0.7.2).
        if (owned && characters.has(owned.name)) Promise.resolve().then(storeForSite);
    }
    // The levels behind a saved loadout's gear rows (0.7.6). A row names the level the item had when the loadout was
    // SAVED. Which copy the game equips is the loadout's own switch, "Use highest enhancement level": ticked (the
    // default, `useExactEnhancement` not true) it is your highest copy, unticked it is exactly the saved level. Measured
    // on the operator's export of 2026-11-20: six rows of the loadout he was wearing named levels he owned no copy of.
    //   -> [{ slot, itemHrid, saved, best (your highest copy, null when you own none), equips, exact, behind }]
    function loadoutLevels(l, inventory) {
        const best = new Map();
        // Every item row the game sent this session when there is one (skilling gear included); else the stored combat gear.
        for (const item of (allItems.size ? allItems.values() : Object.values((inventory && inventory.items) || {}))) {
            if (!item || !item.itemHrid || Number(item.count) === 0) continue;
            const level = Number(item.enhancementLevel) || 0;
            if (!best.has(item.itemHrid) || level > best.get(item.itemHrid)) best.set(item.itemHrid, level);
        }
        const exact = !!l && l.useExactEnhancement === true;
        const rows = [];
        for (const [slot, value] of Object.entries((l && l.wearableMap) || {})) {
            const parts = String(value || "").split("::");
            if (!parts[2]) continue;
            const saved = Number(parts[3]) || 0, top = best.has(parts[2]) ? best.get(parts[2]) : null;
            rows.push({ slot, location: parts[1] || slot, itemHrid: parts[2], saved, best: top, exact,
                equips: exact || top == null ? saved : top, behind: top != null && saved < top });
        }
        return rows;
    }
    function slimLoadouts(map, inventory) {
        const out = [];
        for (const [id, l] of Object.entries(map || {})) {
            if (!l || l.actionTypeHrid !== "/action_types/combat") continue;
            const equipment = [];
            for (const row of loadoutLevels(l, inventory)) {
                if (/_tool$/.test(String(row.slot || ""))) continue;
                equipment.push({ itemLocationHrid: row.location, itemHrid: row.itemHrid, enhancementLevel: row.equips });
            }
            const slots = Object.keys(l.abilityMap || {}).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
            const abilities = [];
            for (const k of slots) {
                const hrid = l.abilityMap[k] ?? l.abilityMap[String(k)];
                if (!hrid || abilities.some((a) => a.abilityHrid === hrid)) continue;
                const row = inventory && inventory.abilities && inventory.abilities[hrid];
                abilities.push({ abilityHrid: hrid, level: (row && Number(row.level)) || 1 });
            }
            const food = (l.foodItemHrids || []).filter(Boolean).map((itemHrid) => ({ itemHrid }));
            const drinks = (l.drinkItemHrids || []).filter(Boolean).map((itemHrid) => ({ itemHrid }));
            // Trigger lists for what the loadout holds, nulls kept (a null list is the game's "whenever ready").
            const held = new Set([...abilities.map((a) => a.abilityHrid), ...food.map((f) => f.itemHrid), ...drinks.map((d) => d.itemHrid)]);
            const triggerMap = {};
            for (const source of [l.abilityCombatTriggersMap, l.consumableCombatTriggersMap]) {
                for (const [hrid, rows] of Object.entries(source && typeof source === "object" ? source : {})) {
                    if (held.has(hrid) && (rows === null || Array.isArray(rows))) triggerMap[hrid] = rows;
                }
            }
            // A combat loadout with nothing in it (a fresh slot) is noise on the simulator's side; left out.
            if (!equipment.length && !abilities.length) continue;
            out.push({ id: String(id), name: String(l.name || `Loadout ${id}`), equipment, abilities, food, drinks, triggerMap });
        }
        return out;
    }

    // Every item row of this character, combat gear or not, kept in memory only (0.7.6). `owned.items` is cut to
    // combat gear for the export, so it could not say what your best skilling tool or outfit piece is, and the
    // loadout page's labels never flagged a skilling loadout (operator, 2026-11-22: a Crafting loadout with tools
    // saved at +7 and +8 beside the +10 he owns showed no flag).
    const allItems = new Map(); // the game's item key -> { itemHrid, enhancementLevel, count }
    function noteItemRows(rows, replaceAll) {
        if (replaceAll) allItems.clear();
        for (const item of rows || []) {
            if (!item || !item.itemHrid) continue;
            const key = itemKey(item);
            if (Number(item.count) === 0) allItems.delete(key);
            else allItems.set(key, { itemHrid: item.itemHrid, enhancementLevel: Number(item.enhancementLevel) || 0, count: item.count == null ? 1 : Number(item.count) || 0 });
        }
    }
    function captureOwned(msg) {
        const name = msg.character && msg.character.name;
        if (!name) return;
        adopt(name);
        noteItemRows(msg.characterItems, true);
        const items = {}, abilities = {};
        for (const item of msg.characterItems || []) if (keepItem(item)) items[itemKey(item)] = slimItem(item);
        for (const a of msg.characterAbilities || []) if (a && a.abilityHrid) abilities[a.abilityHrid] = abilityRow(a);
        const speed = {};
        for (const item of msg.characterItems || []) if (item && SPEED_GEAR.has(item.itemHrid)) speed[itemKey(item)] = slimItem(item);
        const levels = {};
        for (const row of msg.characterSkills || []) if (row && SKILLING_LEVELS[row.skillHrid]) levels[SKILLING_LEVELS[row.skillHrid]] = Number(row.level) || 1;
        const experience = skillExperienceOf(msg.characterSkills);
        // 0.7.2: the block is rebuilt at every login message, and used to come out of it without `loadouts` until the
        // same message's map was read back in -- a login message without the map (a reconnect) lost them for the
        // session. They are carried over from what this tab already holds, or rebuilt from the game's live map.
        const previous = owned;
        owned = { name, capturedAt: new Date().toISOString(), items, abilities, speed, levels, totalLevel: totalLevelOf(msg.characterSkills), achievements: findAchievements(msg),
            ...(Object.keys(experience).length ? { experience, experienceAt: new Date().toISOString() } : {}) };
        if (loadouts) owned.loadouts = slimLoadouts(loadouts, owned);
        else if (previous && previous.name === name && Array.isArray(previous.loadouts) && previous.loadouts.length) owned.loadouts = previous.loadouts;
        saveOwned(); render();
        console.log(`${LOG} your inventory: ${Object.keys(items).length} equipment rows, ${Object.keys(abilities).length} abilities (${name})`);
    }

    // Each finished action ends with the skills' new totals (`endCharacterSkills`). Kept in memory as they come and
    // written to the store at most once a minute: a fight finishes an action every few seconds.
    let experienceSavedAt = 0;
    function updateExperience(msg) {
        if (!owned || !character || owned.name !== character) return;
        const experience = skillExperienceOf(msg.endCharacterSkills);
        if (!Object.keys(experience).length) return;
        owned.experience = { ...(owned.experience || {}), ...experience };
        owned.experienceAt = new Date().toISOString();
        if (Date.now() - experienceSavedAt >= 60000) { experienceSavedAt = Date.now(); saveOwned(); }
    }

    // Updates carry the changed rows only. An item row at count 0 is gone; worn gear moving to the bag arrives as
    // the same item under a new location, so rows are keyed by the item's hash where the game sends one.
    function updateOwned(msg) {
        // Only this tab's character's own inventory. An update heard before the login message named the character
        // (a console paste, a reconnect) has nothing it may safely be written into -- this is the line that used to
        // write one character's item rows over another's.
        if (!owned || !character || owned.name !== character) return;
        noteItemRows(msg.endCharacterItems, false);
        let changed = false;
        for (const item of msg.endCharacterItems || []) {
            if (!item || !item.itemHrid) continue;
            const key = itemKey(item);
            if (SPEED_GEAR.has(item.itemHrid)) {
                owned.speed = owned.speed || {};
                if (Number(item.count) === 0) delete owned.speed[key]; else owned.speed[key] = slimItem(item);
                changed = true;
            }
            if (!keepItem(item) || Number(item.count) === 0) {
                if (key in owned.items) { delete owned.items[key]; changed = true; }
                continue;
            }
            owned.items[key] = slimItem(item);
            changed = true;
        }
        for (const a of msg.endCharacterAbilities || []) {
            if (!a || !a.abilityHrid) continue;
            owned.abilities[a.abilityHrid] = abilityRow(a);
            changed = true;
        }
        if (changed) { owned.capturedAt = new Date().toISOString(); saveOwned(); render(); }
    }

    /**
     * The `owned` block of the export: equipment grouped by item and level, and abilities. What is worn or slotted is
     * left out -- the export's own `player.equipment` and `abilities` already list it -- so every row here is a spare,
     * and `equipped` is always false. The field stays so the shape the page reads does not change.
     */
    function ownedExport() {
        if (!owned) return null;
        const groups = new Map();
        for (const item of Object.values(owned.items)) {
            if (!item.count) continue;
            const worn = isWorn(item);
            if (worn) continue;
            const key = `${item.itemHrid}|${item.enhancementLevel}|${worn}`;
            const g = groups.get(key) || { itemHrid: item.itemHrid, enhancementLevel: item.enhancementLevel, count: 0, equipped: worn };
            g.count += item.count;
            groups.set(key, g);
        }
        const equipment = [...groups.values()]
            .sort((a, b) => a.itemHrid.localeCompare(b.itemHrid) || b.enhancementLevel - a.enhancementLevel);
        const abilities = Object.values(owned.abilities)
            .filter(a => !(a.slotNumber > 0))
            .map(a => ({ abilityHrid: a.abilityHrid, level: a.level, equipped: false }))
            .sort((a, b) => a.abilityHrid.localeCompare(b.abilityHrid));
        return { capturedAt: owned.capturedAt, equipment, abilities };
    }

    // ---- the conversion --------------------------------------------------------------------------------
    /**
     * One shared profile -> the character-export shape the simulator's import takes. Field for field
     * this is the same shape a combat-export script produces, minus `achievements`, which a profile never has.
     */
    function toExport(profile) {
        const card = (profile && profile.sharableCharacter) || null;
        if (!card || !card.name) return null;
        // Only `name` and `hasMooPass` live in `sharableCharacter`; the levels, gear, abilities, rooms, shrines,
        // consumables and triggers are all SIBLINGS of it on `profile` (checked against a real message: the
        // object closes right after `inactiveTime`, and `characterSkills` onwards follow it). Read `profile`
        // first and fall back to the card, so either nesting works.
        const c = new Proxy({}, { get: (_t, key) => (profile && key in profile ? profile[key] : card[key]) });

        const player = {};
        for (const skill of Object.values(SKILL_FIELD)) player[skill] = 1;
        for (const row of c.characterSkills || []) {
            const field = SKILL_FIELD[row && row.skillHrid];
            if (field) player[field] = Number(row.level) || 1;
        }

        // Equipment: everything worn except the skilling tools, which carry no combat stats.
        player.equipment = Object.values(c.wearableItemMap || {})
            .filter(item => item && item.itemHrid && !/_tool$/.test(String(item.itemLocationHrid || "")))
            .map(item => ({
                itemLocationHrid: item.itemLocationHrid,
                itemHrid: item.itemHrid,
                enhancementLevel: Number(item.enhancementLevel) || 0,
            }));

        const abilities = (c.equippedAbilities || [])
            .filter(a => a && a.abilityHrid)
            .sort((a, b) => (Number(a.slotNumber) || 0) - (Number(b.slotNumber) || 0))
            .map(a => ({ abilityHrid: a.abilityHrid, level: Number(a.level) || 1 }));

        const houseRooms = {};
        for (const room of Object.values(c.characterHouseRoomMap || {})) {
            if (room && room.houseRoomHrid) houseRooms[room.houseRoomHrid] = Number(room.level) || 0;
        }

        // A shrine the map omits is at level 0. Stating the zero matters: the frontend marks a level it cannot
        // find as "inferred", and an inferred 0 and a real 0 are different things to look at.
        const guildCombatBuffLevels = {};
        const buffLevels = c.guildBuffLevelMap || {};
        for (const key of SHRINES) guildCombatBuffLevels[key] = Number(buffLevels[`/guild_buffs/${key}_combat`]) || 0;

        const food = [], drinks = [];
        for (const item of c.combatConsumables || []) {
            if (!item || !item.itemHrid) continue;
            (isDrink(item.itemHrid) ? drinks : food).push({ itemHrid: item.itemHrid });
        }

        // The trigger map passes through UNTOUCHED, nulls included: a present-but-null list is the game's empty
        // condition set ("as soon as it is off cooldown") and the simulator reads it differently from an absent
        // key, which means "use the ability's own defaults".
        const triggerMap = findTriggers(profile);

        const built = {
            name: c.name,
            player,
            abilities,
            triggerMap,
            houseRooms,
            guildCombatBuffLevels,
            food: { "/action_types/combat": food },
            drinks: { "/action_types/combat": drinks },
            // Not part of the import shape; carried so the operator can set the account buffs correctly.
            hasMooPass: !!c.hasMooPass,
            // "standard", "ironcow" or "legacy_ironcow": the simulator prices an iron cow's run without the market.
            gameMode: card.gameMode || undefined,
        };
        const skilling = { enhancingLevel: null, alchemyLevel: null, enhancingTool: null, alchemyTool: null, speedGear: [] };
        for (const row of c.characterSkills || []) {
            const field = SKILLING_LEVELS[row && row.skillHrid];
            if (field) skilling[field] = Number(row.level) || 1;
        }
        const worn = Object.values(c.wearableItemMap || {}).filter(item => item && item.itemHrid);
        for (const item of worn) {
            const field = TOOL_LOCATIONS[item.itemLocationHrid];
            if (field) skilling[field] = gearRow(item);
        }
        skilling.speedGear = bestSpeedGear(worn);
        { const shrines = shrineLevels(c.guildBuffLevelMap); if (shrines) skilling.enhancing = { shrines }; }
        built.skilling = skilling;
        const totalLevel = totalLevelOf(c.characterSkills);
        if (totalLevel) built.totalLevel = totalLevel;
        // Each combat skill's total experience, as the profile showed it. Your own entry is overwritten with the
        // game's live totals in team().
        const experience = skillExperienceOf(c.characterSkills);
        if (Object.keys(experience).length) built.skillExperience = experience;
        const achievements = findAchievements(profile);
        if (achievements) built.achievements = achievements;
        { const bits = talismanBits(profile); if (bits) built.testServer = { profileTalismans: bits }; } // any server that has talismans (0.8.6)
        return built;
    }

    function record(profile) {
        const built = toExport(profile);
        if (!built) return;
        // Outsiders (2026-10-29): a profile opened out of curiosity is not a teammate. Your own profile and anyone
        // named on the party panel are always taken; anyone else only with the panel's Outsiders switch on.
        if (!collectOutsidersOn() && !isOwnName(built.name) && !onPartyPanel(built.name) && !characters.has(built.name)) {
            console.info(`${LOG} not collected: ${built.name} is not in your party (the Outsiders switch is off)`);
            flash(`${built.name} not collected: not in your party. Turn Outsiders on to collect anyone.`);
            return;
        }
        const c = { name: profile.sharableCharacter.name, combatLevel: profile.combatLevel ?? profile.sharableCharacter.combatLevel, hasMooPass: profile.sharableCharacter.hasMooPass ?? profile.hasMooPass };
        // Opening a profile again must not throw away achievements merged in from that member's own export --
        // the profile never carries them, so re-reading one would silently undo the merge.
        const previous = characters.get(built.name);
        if (previous && previous.export && previous.export.achievements) built.achievements = previous.export.achievements;
        // Your own achievements come with the login message, so your entry never needs a merge.
        if (!built.achievements && owned && owned.name === built.name && owned.achievements) built.achievements = owned.achievements;
        characters.set(built.name, {
            export: built,
            collectedAt: new Date().toISOString(),
            combatLevel: Number(c.combatLevel) || null,
            hasMooPass: !!c.hasMooPass,
        });
        // In your battle right now: the profile shows their group loadout, so no View Loadout is needed (0.7.5).
        // Your own is named by your party slot and needs neither.
        const inCombat = !isOwnName(built.name) && inYourBattle(built.name) && recordGroupFromProfile(profile, built.name);
        save();
        render();
        if (inCombat) flash(`${built.name}: profile and group combat loadout captured. The party is in combat, so what they wear is their group loadout.`);
        console.log(`${LOG} collected ${built.name} (combat level ${c.combatLevel}) -- ${characters.size} in the team`);
    }

    // ---- the party's loadout selections (0.7.4) ----------------------------------------------------------
    // Every party slot names the loadout its member has selected for group combat, by id. Kept as the game last
    // sent it (the login message, then each party_updated, which replaces the whole party block).
    let partyLoadoutIds = new Map(); // characterID (as a string) -> characterLoadoutID
    let partyNoLoadout = new Set(); // characterIDs (as strings) in the party whose slot names no loadout (0.8.16)
    let ownCharacterId = null;
    const memberIds = new Map(); // character name -> characterID, from the party block and from the battle (0.7.7)
    // A character id the way the game's own menu sends it: a number (the slot's characterID). The party list is keyed
    // by id, and a key is text; View Loadout sent with text opened nothing (0.8.5, operator's report 2026-12-23: the
    // buttons stopped working once the group stopped, when no battle had given the members' ids as numbers).
    const asId = (id) => (typeof id === "string" && /^\d+$/.test(id) ? Number(id) : id);
    function capturePartyInfo(partyInfo) {
        // The party block names its members in `sharableCharacterMap` (read in the game's bundle: the party card's
        // menu takes the name from it and the id from the slot). Shape-tolerant: by key, or by an id on the entry.
        for (const [key, card] of Object.entries((partyInfo && partyInfo.sharableCharacterMap) || {})) {
            if (!card || !card.name) continue;
            const id = card.characterID != null ? card.characterID : card.id != null ? card.id : key;
            if (id != null && id !== "") memberIds.set(card.name, asId(id));
        }
        // The slot's own id, the one the game's menu uses, wins over the list's key.
        for (const slot of Object.values((partyInfo && partyInfo.partySlotMap) || {})) {
            const card = slot && slot.characterID != null ? ((partyInfo.sharableCharacterMap || {})[slot.characterID] || null) : null;
            if (card && card.name) memberIds.set(card.name, asId(slot.characterID));
        }
        const next = new Map(), none = new Set();
        for (const slot of Object.values((partyInfo && partyInfo.partySlotMap) || {})) {
            if (!slot || slot.characterID == null) continue;
            if (slot.characterLoadoutID) next.set(String(slot.characterID), slot.characterLoadoutID);
            else none.add(String(slot.characterID));
        }
        partyLoadoutIds = next;
        partyNoLoadout = none;
        try { render(); } catch (_e) { /* the panel may not be up yet */ }
    }
    /** The id of your own saved loadout selected for the party, or null outside a party. */
    const ownGroupLoadoutId = () => (ownCharacterId != null && partyLoadoutIds.get(String(ownCharacterId))) || null;
    /** In the party with no loadout selected for it: they fight in what they wear, and there is no loadout to view. */
    const noLoadoutSelected = (name) => { const id = memberIds.get(name); return id != null && partyNoLoadout.has(String(id)); };
    /** A viewed loadout is stale when its member's party slot now names a different loadout than at the viewing. */
    const groupIsStale = (group) => !!(group && group.characterID != null && group.slotLoadoutId
        && partyLoadoutIds.has(String(group.characterID))
        && String(partyLoadoutIds.get(String(group.characterID))) !== String(group.slotLoadoutId));

    // ---- View Loadout (0.7.3) ---------------------------------------------------------------------------
    // The game's `loadout_shared` message: the loadout a party member has selected for group combat, in the
    // profile's own field shapes (worn items, equipped abilities, combat consumables, both trigger maps). Kept in
    // the export's saved-loadout shape, so the simulator reads it like one of your own saved loadouts.
    function slimSharedLoadout(l) {
        const equipment = Object.values(l.wearableItemMap || {})
            .filter(item => item && item.itemHrid && !/_tool$/.test(String(item.itemLocationHrid || "")))
            .map(item => ({ itemLocationHrid: item.itemLocationHrid, itemHrid: item.itemHrid, enhancementLevel: Number(item.enhancementLevel) || 0 }));
        const abilities = (l.equippedAbilities || [])
            .filter(a => a && a.abilityHrid)
            .sort((a, b) => (Number(a.slotNumber) || 0) - (Number(b.slotNumber) || 0))
            .map(a => ({ abilityHrid: a.abilityHrid, level: Number(a.level) || 1 }));
        const food = [], drinks = [];
        for (const item of l.combatConsumables || []) {
            if (!item || !item.itemHrid) continue;
            (isDrink(item.itemHrid) ? drinks : food).push({ itemHrid: item.itemHrid });
        }
        const held = new Set([...abilities.map((a) => a.abilityHrid), ...food.map((f) => f.itemHrid), ...drinks.map((d) => d.itemHrid)]);
        const triggerMap = {};
        for (const source of [l.abilityCombatTriggersMap, l.consumableCombatTriggersMap]) {
            for (const [hrid, rows] of Object.entries(source && typeof source === "object" ? source : {})) {
                if (held.has(hrid) && (rows === null || Array.isArray(rows))) triggerMap[hrid] = rows;
            }
        }
        if (!equipment.length && !abilities.length) return null;
        // 0.8.9 (operator, 2026-12-25): the talismans of the loadout, which the game sends beside the worn items
        // (slottedTalismans) and shows in its own View Loadout window. They were left out, so a party member came
        // through with a belt and nothing on it.
        const talismans = (Array.isArray(l.slottedTalismans) ? l.slottedTalismans : []).filter(t => t && Array.isArray(t.modifiers))
            .map(t => ({ slotIndex: Number(t.slotIndex) || 0, modifiers: t.modifiers.map(m => ({ hrid: String((m && (m.hrid || m.modifierHrid)) || ""), grade: Number(m && m.grade) || 0 })) }));
        return { id: "group-combat", name: "View Loadout", equipment, abilities, food, drinks, triggerMap, ...(talismans.length ? { talismans } : {}), groupCombat: true, viewedAt: new Date().toISOString() };
    }
    // Two loadouts with the same gear (item and level), abilities, food and drinks are the same loadout: that is
    // how the viewed one is matched to one of your own saved loadouts, whose entry then carries the mark.
    function loadoutSignature(l) {
        const sorted = (rows, f) => (rows || []).map(f).sort();
        return JSON.stringify([
            // Item and level only, never the location: a saved loadout's rows name where the item sat when the
            // loadout was saved ("/item_locations/inventory"), View Loadout names the slot -- with the location in
            // the signature the operator's "T2D4 Stam" never matched its own viewed copy (2026-11-20).
            sorted(l.equipment, (i) => `${i.itemHrid}|${Number(i.enhancementLevel) || 0}`),
            sorted(l.abilities, (a) => a.abilityHrid), sorted(l.food, (x) => x.itemHrid), sorted(l.drinks, (x) => x.itemHrid),
        ]);
    }
    function recordGroupLoadout(shared) {
        const card = shared && shared.sharableCharacter;
        const name = card && card.name;
        if (!name) return;
        if (shared.hasLoadout === false) { console.info(`${LOG} ${name} has no loadout selected for group combat`); return; }
        const built = slimSharedLoadout(shared);
        if (!built) return;
        if (!collectOutsidersOn() && !isOwnName(name) && !onPartyPanel(name) && !characters.has(name)) {
            console.info(`${LOG} not collected: ${name}'s group loadout -- not in your party (the Outsiders switch is off)`);
            flash(`${name}'s loadout not collected: not in your party. Turn Outsiders on to collect anyone.`);
            return;
        }
        // Whose it is, by the id only the loadout's own rows carry, and the loadout id their party slot named at
        // this moment: a different id on that slot later means the viewing is of a loadout they no longer use.
        const rows = [...Object.values(shared.wearableItemMap || {}), ...(shared.equippedAbilities || []), ...(shared.combatConsumables || [])];
        const owner = rows.find((row) => row && row.characterID != null);
        built.characterID = owner ? owner.characterID : null;
        built.slotLoadoutId = (built.characterID != null && partyLoadoutIds.get(String(built.characterID))) || null;
        groupLoadouts.set(name, built);
        save();
        render();
        flash(`${name}'s group combat loadout captured${characters.has(name) ? "" : " \u2014 open their profile too"}.`);
        console.log(`${LOG} group combat loadout for ${name}: ${built.equipment.length} gear, ${built.abilities.length} abil, ${built.food.length} food, ${built.drinks.length} drinks`);
    }

    // ---- the party's battle (0.7.5) -------------------------------------------------------------------------
    // While your party is fighting, each member wears the loadout they selected for group combat, so a profile
    // opened then IS their group loadout (operator, 2026-11-22). `new_battle` (every wave) lists the characters in
    // your battle; the battle's own message stream (`battle_updated`, several a second) says it is still going.
    const BATTLE_QUIET_MS = 20e3; // no battle message for this long: the fight is over
    const BATTLE_WAVE_MS = 90e3; // or, if that stream is not recognised, this long since the wave began
    const battle = { names: new Set(), ids: new Map(), waveAt: 0, heardAt: 0 };
    function captureBattle(message) {
        battle.names = new Set(); battle.ids = new Map();
        for (const p of (message && message.players) || []) {
            const ch = p && p.character; if (!ch || !ch.name) continue;
            battle.names.add(ch.name); if (ch.id != null) { battle.ids.set(ch.name, ch.id); memberIds.set(ch.name, asId(ch.id)); }
        }
        battle.waveAt = battle.heardAt = Date.now();
    }
    /** True while `name` is fighting in your battle right now. */
    function inYourBattle(name) {
        const now = Date.now();
        return battle.names.has(name) && (now - battle.heardAt < BATTLE_QUIET_MS || now - battle.waveAt < BATTLE_WAVE_MS);
    }
    /** A teammate's profile opened while they fight beside you: what they wear is their group loadout. */
    function recordGroupFromProfile(profile, name) {
        const built = slimSharedLoadout(profile);
        if (!built) return false;
        built.fromProfile = true;
        built.characterID = battle.ids.has(name) ? battle.ids.get(name) : null;
        built.slotLoadoutId = (built.characterID != null && partyLoadoutIds.get(String(built.characterID))) || null;
        groupLoadouts.set(name, built);
        console.log(`${LOG} group combat loadout for ${name}, from their profile while the party is fighting: ${built.equipment.length} gear, ${built.abilities.length} abil, ${built.food.length} food, ${built.drinks.length} drinks`);
        return true;
    }

    // ---- the socket ------------------------------------------------------------------------------------
    const attached = new WeakSet(), seenEvents = new WeakSet(), listenerMap = new WeakMap();
    const isGameSocket = (socket) => {
        try { return !!socket && typeof socket.url === "string" && /milkywayidle/i.test(socket.url); }
        catch (_e) { return false; }
    };

    // ── XP per hour in the battle window (build xp-rate-1, 2026-10-05) ──────────────────────────────────────────
    // The XP/hr figures other tools show are estimates on the wrong clock (operator): they divide by the time since
    // combat started, which includes the first wave before anything was earned, or they estimate the XP itself. This
    // reads the real numbers. Every `new_battle` (the start of the next wave) carries each party member's experience
    // gained this session, by skill (`totalSkillExperienceMap`). The clock starts at the first `new_battle` that
    // shows any experience -- the moment the session's first wave completed -- and the rate is the experience gained
    // since that moment over the time since that moment, both read at a wave boundary. Nothing is extrapolated
    // between waves, so the figure moves once a wave and is exact for the waves it covers.
    //
    // Up to two skills are shown per player, each with its rate and its time to level (most players wear a charm, so
    // at most two skills are levelling at once). With more than two earning, the two are the main stat (melee, ranged
    // or magic, whichever earns most) and attack. The tooltip lists every skill.
    //
    // Time to level needs a player's total experience, which a battle does not carry:
    //   - you: the game's own skill totals (`init_character_data`, then every `action_completed`), exact;
    //   - a teammate: their profile, once you have opened it (`profile_shared` carries each skill's total -- no other
    //     message does: party_updated, new_battle and battle_unit_fetched carry levels and session gains only), plus
    //     what the battles show them earning since. Shown with a "~": the profile's total can trail by up to the
    //     wave in progress. Until their profile has been opened there is nothing to count from.
    // The profile counts are kept in this browser, so a refresh does not ask for the profiles again. A reminder to
    // open one shows on that player's card only when it would change the answer: never opened; their combat level
    // (every new_battle carries it, from base levels) has passed what the count explains, so they levelled out of
    // sight; or they went unseen long enough to have earned a twentieth of what is left to a level shown.
    //
    // The level table is the game's (`levelExperienceTable`, init_client_data.json as of 2026-10-05), baked in: the
    // game does not send its client data over the socket. Read-only like the rest of the script: it listens, draws
    // its lines above each player card, and sends nothing. The panel's "XP/hr: on / off" button hides it (localStorage["mwi.partyExport.xpDisplay"] = "off").
    const XP_LEVEL_TABLE = [
        0, 0, 33, 76, 132, 202, 286, 386, 503, 637,
        791, 964, 1159, 1377, 1620, 1891, 2192, 2525, 2893, 3300,
        3750, 4247, 4795, 5400, 6068, 6805, 7618, 8517, 9508, 10604,
        11814, 13151, 14629, 16262, 18068, 20064, 22271, 24712, 27411, 30396,
        33697, 37346, 41381, 45842, 50773, 56222, 62243, 68895, 76242, 84355,
        93311, 103195, 114100, 126127, 139390, 154009, 170118, 187863, 207403, 228914,
        252584, 278623, 307256, 338731, 373318, 411311, 453030, 498824, 549074, 604193,
        664632, 730881, 803472, 882985, 970050, 1065351, 1169633, 1283701, 1408433, 1544780,
        1693774, 1856536, 2034279, 2228321, 2440088, 2671127, 2923113, 3197861, 3497335, 3823663,
        4179145, 4566274, 4987741, 5446463, 5945587, 6488521, 7078945, 7720834, 8418485, 9176537,
        10000000, 11404976, 12904567, 14514400, 16242080, 18095702, 20083886, 22215808, 24501230, 26950540,
        29574787, 32385721, 35395838, 38618420, 42067584, 45758332, 49706603, 53929328, 58444489, 63271179,
        68429670, 73941479, 79829440, 86117783, 92832214, 100000000, 114406130, 130118394, 147319656, 166147618,
        186752428, 209297771, 233962072, 260939787, 290442814, 322702028, 357968938, 396517495, 438646053, 484679494,
        534971538, 589907252, 649905763, 715423218, 786955977, 865044093, 950275074, 1043287971, 1144777804, 1255500373,
        1376277458, 1508002470, 1651646566, 1808265285, 1979005730, 2165114358, 2367945418, 2588970089, 2829786381, 3092129857,
        3377885250, 3689099031, 4027993033, 4396979184, 4798675471, 5235923207, 5711805728, 6229668624, 6793141628, 7406162301,
        8073001662, 8798291902, 9587056372, 10444742007, 11377254401, 12390995728, 13492905745, 14690506120, 15991948361, 17406065609,
        18942428633, 20611406335, 22424231139, 24393069640, 26531098945, 28852589138, 31372992363, 34109039054, 37078841860, 40302007875,
        43799759843, 47595067021, 51712786465, 56179815564, 61025256696, 66280594953, 71979889960, 78159982881, 84860719814, 92125192822,
        100000000000,
    ];
    // <xp-tracker> (self-contained: scripts/party-export-xp-rate.test.mjs loads this block on its own)
    function createXpTracker(table) {
        const sumOf = (map) => Object.values(map || {}).reduce((a, v) => a + (Number(v) || 0), 0);
        const MAIN_STATS = ["/skills/melee", "/skills/ranged", "/skills/magic"];
        const COMBAT_SKILLS = ["stamina", "intelligence", "attack", "melee", "defense", "ranged", "magic"].map(k => `/skills/${k}`);
        // A combat restart takes seconds. A longer gap between two sessions is time the player was not seen.
        const RESTART_GAP_MS = 5 * 60000;
        const state = { session: null, ownName: null, own: {}, profiles: {}, offset: 0 };
        // The battle's own totals count from combatStartTime, a server time, and carry on while nobody is watching
        // (measured on a 42-hour battle, 2026-09-16/17: the same start time across logins, 1.12M an hour at 24 h
        // and at 33 h). So experience over wall time since then is the real rate, offline time included. Shown once
        // the battle is old enough for its slow first wave not to matter.
        const SINCE_START_MIN_HOURS = 0.25, RUNS_MIN = 3;
        /** The server's clock against this machine's, from the login message: combatStartTime is the server's. */
        function setServerTime(iso, wall = Date.now()) { const at = Date.parse(iso); if (Number.isFinite(at)) state.offset = at - wall; }
        const levelOf = (xp) => { let level = 0; while (level + 1 < table.length && table[level + 1] <= xp) level++; return level; };
        // The game's combat level, from base skill levels (checked against the sidebar: 130/131/152/140 and magic
        // 163 give 153.1). Every level in stamina, intelligence, attack, defense or the best style skill moves it.
        const combatLevelOf = (lv) => { const s = (k) => Number(lv[`/skills/${k}`]) || 0, style = Math.max(s("melee"), s("ranged"), s("magic"));
            return 0.1 * (s("stamina") + s("intelligence") + s("attack") + s("defense") + style) + 0.5 * Math.max(s("attack"), s("defense"), style); };
        // A session ended (combat restarted, or the totals went backwards): what a profile's count had gained in
        // it is folded into the profile's own total, so the count carries on from zero in the next one.
        function closeSession() {
            const last = state.session && state.session.last;
            if (last) for (const [name, p] of Object.entries(state.profiles)) {
                const now = last.totals[name]; if (!now || p.key !== state.session.key) continue;
                for (const skill of Object.keys(p.xp)) p.xp[skill] += (Number(now[skill]) || 0) - (Number(p.at[skill]) || 0);
                p.at = {}; p.key = null;
            }
            state.session = null;
        }
        /** A wave started: `msg` is the game's new_battle, `t` a monotonic clock in ms, `wall` the wall clock in ms. */
        function newBattle(msg, t, wall = Date.now()) {
            const totals = {}, observed = {};
            for (const p of (msg && msg.players) || []) {
                const name = p && p.character && p.character.name; if (!name) continue;
                const map = {}; for (const [skill, v] of Object.entries(p.totalSkillExperienceMap || {})) map[skill] = Number(v) || 0;
                totals[name] = map;
                const level = Number(p.combatDetails && p.combatDetails.combatLevel); if (Number.isFinite(level) && level > 0) observed[name] = level;
            }
            if (!Object.keys(totals).length) return;
            const key = String((msg && msg.combatStartTime) || "");
            const last = state.session && state.session.last;
            const wentBack = !!last && Object.keys(totals).some(n => last.totals[n] && sumOf(totals[n]) < sumOf(last.totals[n]) - 1e-6);
            if (!state.session || state.session.key !== key || wentBack) { closeSession(); state.session = { key, base: null, last: null, waves: 0 }; }
            const snapshot = { t, wall, totals }, earned = Object.values(totals).reduce((a, m) => a + sumOf(m), 0);
            // The clock starts once a wave has completed: the session's own first new_battle shows no experience yet.
            if (!state.session.base) { if (earned > 0) state.session.base = snapshot; }
            else state.session.waves++;
            state.session.last = snapshot;
            // A dungeon's battleId counts its runs: it moves on when a run is CLEARED. A failed run starts again at
            // wave 1 under the same number (captures of 2026-09-15 and -17: 60 -> 1 and 48 -> 1), so the number
            // before this one is the runs cleared, and the time since the start holds the failed ones too.
            const run = Number(msg.battleId);
            if (Number.isFinite(run)) {
                if (state.session.run != null && run !== state.session.run) state.session.runAt = wall; // a run just cleared
                state.session.run = run; state.session.dungeon = Number(msg.wave) > 0;
            }
            for (const name of Object.keys(totals)) {
                const p = state.profiles[name]; if (!p) continue;
                if (p.key !== key) {
                    // A session this count was not anchored in. Everything it shows was earned after the profile was
                    // read, so all of it counts; what cannot be seen is the time since this player was last seen.
                    const gap = wall - (Number(p.seenAt) || wall);
                    if (gap > RESTART_GAP_MS) p.unseenMs = (Number(p.unseenMs) || 0) + gap;
                    p.at = {}; p.key = key;
                }
                p.seenAt = wall;
                // Their combat level against the one this count explains. The first reading after a profile is the
                // baseline (a profile's totals can trail the game by a wave); a level beyond it was gained unseen.
                if (observed[name] != null) {
                    const levels = {}; for (const skill of COMBAT_SKILLS) { const total = totalOf(name, skill); levels[skill] = total ? levelOf(total.xp) : 0; }
                    const gap = observed[name] - combatLevelOf(levels);
                    if (p.levelBase == null) p.levelBase = gap;
                    p.levelGap = gap - p.levelBase;
                }
            }
        }
        function setOwn(name, skills) {
            if (name) state.ownName = name;
            for (const row of skills || []) if (row && row.skillHrid && Number.isFinite(Number(row.experience))) state.own[row.skillHrid] = Number(row.experience);
        }
        /** A profile was opened: each combat skill's total, anchored at what the battles show for them right now. */
        function setProfile(name, skills, wall = Date.now()) {
            if (!name) return;
            const xp = {}; for (const row of skills || []) if (row && COMBAT_SKILLS.includes(row.skillHrid) && Number.isFinite(Number(row.experience))) xp[row.skillHrid] = Number(row.experience);
            if (!Object.keys(xp).length) return;
            const now = state.session && state.session.last && state.session.last.totals[name];
            state.profiles[name] = { xp, at: { ...(now || {}) }, key: now ? state.session.key : null, profileAt: wall, seenAt: wall, unseenMs: 0, levelBase: null, levelGap: 0 };
        }
        /** A player's total experience in a skill now, or null when nothing says. `exact` only for your own. */
        function totalOf(name, skill) {
            if (name === state.ownName && state.own[skill] != null) return { xp: state.own[skill], exact: true };
            const p = state.profiles[name]; if (!p || p.xp[skill] == null) return null;
            const now = (state.session && p.key === state.session.key && state.session.last && state.session.last.totals[name]) || {};
            return { xp: p.xp[skill] + (Number(now[skill]) || 0) - (Number(p.at[skill]) || 0), exact: false };
        }
        /**
         * What to show for one player in the battle; null for someone who is not in it.
         * `xpPerHour` is null until two wave boundaries have been seen (one to start the clock, one to read it).
         * `profile`: "own" (exact), "ok", "missing" (never opened), or "stale" with `why`: "levelled" (their combat
         * level is past what the count explains) or "unseen" (not seen for long enough to matter).
         */
        function view(name) {
            const s = state.session, last = s && s.last;
            if (!last || !last.totals[name]) return null;
            const base = s.base, hours = base ? (last.t - base.t) / 3.6e6 : 0;
            const p = state.profiles[name], own = name === state.ownName && Object.keys(state.own).length > 0;
            const out = { name, waves: s.waves, hours, xpPerHour: null, skills: [], shown: [], profile: own ? "own" : p ? "ok" : "missing", why: null, unseenMs: p ? Number(p.unseenMs) || 0 : 0, profileAt: p ? p.profileAt : null };
            if (!own && p && Number(p.levelGap) > 0.05) { out.profile = "stale"; out.why = "levelled"; }
            // Since the battle started, on the server's clock. `startAt` is this machine's.
            const start = Date.parse(s.key), sinceHours = (Number(last.wall) + state.offset - start) / 3.6e6;
            if (Number.isFinite(sinceHours) && sinceHours >= SINCE_START_MIN_HOURS) {
                const skills = Object.entries(last.totals[name]).filter(([, v]) => Number(v) > 0).map(([skill, v]) => ({ skill, perHour: Number(v) / sinceHours })).sort((a, b) => b.perHour - a.perHour);
                if (skills.length) {
                    out.sinceStart = { startAt: start - state.offset, hours: sinceHours, xpPerHour: skills.reduce((a, x) => a + x.perHour, 0), skills };
                    // Up to the last clear seen; before one has been seen, up to now, which runs long by the part
                    // of a run in progress (`exact` false).
                    const cleared = s.dungeon ? s.run - 1 : 0;
                    if (cleared >= RUNS_MIN) { const until = s.runAt != null ? s.runAt : last.wall;
                        out.sinceStart.runs = { cleared, averageMs: (until + state.offset - start) / cleared, exact: s.runAt != null }; }
                }
            }
            if (!base || !(hours > 0) || !base.totals[name]) return out;
            for (const skill of Object.keys(last.totals[name])) {
                const gained = (last.totals[name][skill] || 0) - (base.totals[name][skill] || 0);
                if (gained > 0) out.skills.push({ skill, perHour: gained / hours });
            }
            out.skills.sort((a, b) => b.perHour - a.perHour);
            out.xpPerHour = out.skills.reduce((a, x) => a + x.perHour, 0);
            for (const x of out.skills) {
                const total = totalOf(name, x.skill); if (!total) continue;
                const level = levelOf(total.xp), next = table[level + 1];
                if (next == null || !(next > total.xp)) continue; // the last level: nothing to count down to
                x.level = level; x.xpLeft = next - total.xp; x.hoursLeft = x.xpLeft / x.perHour; x.exact = total.exact;
                const from = table[level]; x.progress = from != null && next > from ? Math.max(0, Math.min(1, (total.xp - from) / (next - from))) : null;
            }
            // The two to show: everything when there are no more than two; otherwise the main stat and attack, filled
            // from the top earners when either is not being trained.
            if (out.skills.length <= 2) out.shown = out.skills.slice();
            else {
                const main = out.skills.find(x => MAIN_STATS.includes(x.skill)), attack = out.skills.find(x => x.skill === "/skills/attack");
                const pick = [main, attack].filter(Boolean);
                for (const x of out.skills) if (pick.length < 2 && !pick.includes(x)) pick.push(x);
                out.shown = pick;
            }
            // Unseen time only matters by what it could have earned: at their rate now, a twentieth or more of
            // what is left to a level shown -- or a day, whatever the rate.
            if (out.profile === "ok" && out.unseenMs > 0) {
                const unseenHours = out.unseenMs / 3.6e6;
                if (unseenHours >= 24 || out.shown.some(x => x.xpLeft != null && unseenHours * x.perHour >= 0.05 * x.xpLeft)) { out.profile = "stale"; out.why = "unseen"; }
            }
            return out;
        }
        /** The profile counts, for the browser to keep across a refresh; and back in. */
        const exportProfiles = () => JSON.parse(JSON.stringify(state.profiles));
        function importProfiles(saved) {
            for (const [name, p] of Object.entries(saved || {})) {
                if (!p || typeof p !== "object" || !p.xp || typeof p.xp !== "object") continue;
                state.profiles[name] = { xp: { ...p.xp }, at: { ...(p.at || {}) }, key: p.key == null ? null : String(p.key), profileAt: Number(p.profileAt) || 0, seenAt: Number(p.seenAt) || Number(p.profileAt) || 0,
                    unseenMs: Number(p.unseenMs) || 0, levelBase: p.levelBase == null ? null : Number(p.levelBase), levelGap: Number(p.levelGap) || 0 };
            }
        }
        return { newBattle, setOwn, setProfile, setServerTime, view, exportProfiles, importProfiles, players: () => Object.keys((state.session && state.session.last && state.session.last.totals) || {}), state };
    }
    // </xp-tracker>
    const xpTracker = createXpTracker(XP_LEVEL_TABLE);
    const xpDisplayOn = () => { try { return localStorage.getItem("mwi.partyExport.xpDisplay") !== "off"; } catch (_e) { return true; } };
    // Profiles of players outside the party are collected only when this is on (off by default, 2026-10-29).
    const collectOutsidersOn = () => { try { return localStorage.getItem("mwi.partyExport.collectOutsiders") === "on"; } catch (_e) { return false; } };
    const xpClock = () => (typeof performance !== "undefined" && performance && performance.now ? performance.now() : Date.now());
    // Teammates' profile counts outlive a refresh (operator, 2026-10-05): kept in this browser with when they were
    // read and when each player was last seen, so a reload mid-session carries straight on and a reminder to reopen a
    // profile appears only when the count has really gone stale. Entries not seen for 30 days are dropped.
    const XP_PROFILES_KEY = "mwi.partyExport.xpProfiles.v1";
    let xpProfilesSavedAt = 0;
    function saveXpProfiles(force = false) {
        if (!force && Date.now() - xpProfilesSavedAt < 30000) return;
        xpProfilesSavedAt = Date.now();
        // Another tab (another character of yours) keeps its own counts under the same key: whichever saw a player
        // last has the better count for them.
        try {
            const mine = xpTracker.exportProfiles();
            if (!Object.keys(mine).length) return; // nothing counted: leave the store untouched
            const kept = JSON.parse(localStorage.getItem(XP_PROFILES_KEY) || "null") || {};
            for (const [name, p] of Object.entries(kept)) if (p && (!mine[name] || (Number(p.seenAt) || 0) > (Number(mine[name].seenAt) || 0))) mine[name] = p;
            localStorage.setItem(XP_PROFILES_KEY, JSON.stringify(mine));
        } catch (_e) { /* storage full or blocked: the count still works for this page */ }
    }
    try {
        const saved = JSON.parse(localStorage.getItem(XP_PROFILES_KEY) || "null") || {};
        for (const [name, p] of Object.entries(saved)) if (!p || Date.now() - (Number(p.seenAt) || 0) > 30 * 86400000) delete saved[name];
        xpTracker.importProfiles(saved);
    } catch (_e) { /* nothing kept, or unreadable: start empty */ }
    /** One of the game's messages, already parsed by onRaw, with the clocks read as it arrived. */
    function handleXpMessage(msg, t, wall) {
        if (msg.type === "new_battle") { xpTracker.newBattle(msg, t, wall); saveXpProfiles(); renderXpRates(); }
        else if (msg.type === "action_completed") xpTracker.setOwn(null, msg.endCharacterSkills);
        else if (msg.type === "init_character_data") { xpTracker.setOwn(msg.character && msg.character.name, msg.characterSkills);
            xpTracker.setServerTime(msg.currentTimestamp, wall); }
        else if (msg.type === "profile_shared") { const p = msg.profile || {}, card = p.sharableCharacter || {};
            xpTracker.setProfile(card.name, p.characterSkills || card.characterSkills, wall); saveXpProfiles(true); renderXpRates(); }
    }
    // Rates carry a third decimal past a million (`digits` 3): "1.013M" is as wide on the card as "959.7K".
    const xpRateText = (v, digits = 2) => (v >= 1e6 ? `${(v / 1e6).toFixed(digits)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(1)}K` : String(Math.round(v)));
    // The tooltip's long form: days, hours and minutes (and seconds where asked), without the leading units that are zero.
    const xpTimeText = (hours, seconds) => {
        const total = Math.max(0, Math.round(hours * (seconds ? 3600 : 60))), mins = seconds ? Math.floor(total / 60) : total;
        const parts = [[Math.floor(mins / 1440), "d"], [Math.floor(mins / 60) % 24, "hr"], [mins % 60, "min"], ...(seconds ? [[total % 60, "sec"]] : [])];
        while (parts.length > 1 && !parts[0][0]) parts.shift();
        return parts.map(([n, unit]) => `${n} ${unit}`).join(" ");
    };
    // The card is 120px wide: the lines under it use the short form, the tooltip the long one.
    // A day or more reads in days and hours, the minutes dropped: "~1459h 22m" does not fit the card, "~60d 19h" does.
    const xpShortTime = (hours) => { const minutes = Math.max(0, Math.round(hours * 60));
        if (minutes < 1440) return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
        const whole = Math.floor(minutes / 60); return `${Math.floor(whole / 24)}d ${whole % 24}h`; };
    const xpShortSkill = (hrid) => (/\/intelligence$/.test(String(hrid || "")) ? "Intel" : xpSkillName(hrid)); // the one name too long for the card
    const xpSkillName = (hrid) => { const k = String(hrid || "").split("/").pop() || ""; return k ? k[0].toUpperCase() + k.slice(1) : ""; };
    /** The tooltip's lines for the whole battle: the rate since it started, offline time included, and a dungeon's average run. */
    function xpSinceStartLines(since) {
        if (!since) return [];
        const when = (ms) => new Date(ms).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
        const clock = (ms) => { const sec = Math.round(ms / 1000); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`; };
        return [`Offline time included: ${xpRateText(since.xpPerHour, 3)} XP/hr over ${xpTimeText(since.hours)} (started ${when(since.startAt)})`,
            since.skills.map(x => `${xpSkillName(x.skill)}: ${xpRateText(x.perHour, 3)}`).join(" · "),
            ...(since.runs ? [`Average run: ${since.runs.exact ? "" : "~"}${clock(since.runs.averageMs)} over ${since.runs.cleared} cleared runs, failed runs' time counted in`] : [])];
    }
    /** The lines (two per skill shown, and a reminder when their profile is needed) and the tooltip for one player's view. */
    function xpLines(v) {
        // The reminder: only when a profile would change what is shown.
        const warn = v.profile === "missing" ? "Open profile for time to level" : v.profile === "stale" ? "Open profile to refresh" : "";
        const why = v.profile === "missing" ? "Time to level needs their total experience, which only their profile shows. Open it once; it is remembered across refreshes."
            : v.why === "levelled" ? `${v.name} has gained a level since you opened their profile, so the count is behind. Open it again to refresh.`
            : v.why === "unseen" ? `${v.name} was out of sight for ${xpTimeText(v.unseenMs / 3.6e6)} since you opened their profile; experience earned then is not counted. Open it again to refresh.` : "";
        if (v.xpPerHour == null) return { lines: ["XP/hr: next wave", ...(warn ? [] : ["To level: —"])], warn, title: ["The clock starts when the first wave of the session completes; the rate shows one wave later.", ...xpSinceStartLines(v.sinceStart), why].filter(Boolean).join("\n") };
        const lines = [];
        for (const x of v.shown) {
            lines.push(`${xpShortSkill(x.skill)}/hr: ${xpRateText(x.perHour, 3)}`);
            if (x.hoursLeft != null) lines.push(`To level: ${x.exact ? "" : "~"}${xpShortTime(x.hoursLeft)}`);
            else if (!warn) lines.push("To level: —");
        }
        const estimated = v.shown.some(x => x.hoursLeft != null && !x.exact);
        const title = [`This Session: ${xpRateText(v.xpPerHour, 3)} XP/hr in all · ${v.waves} wave${v.waves === 1 ? "" : "s"} over ${xpTimeText(v.hours, true)}`,
            ...v.skills.map(x => `${xpSkillName(x.skill)}: ${xpRateText(x.perHour, 3)} XP/hr${x.hoursLeft != null ? ` · level ${x.level + 1} in ${x.exact ? "" : "~"}${xpTimeText(x.hoursLeft)} (${xpRateText(x.xpLeft)} XP left)` : ""}`),
            ...xpSinceStartLines(v.sinceStart),
            ...(estimated && v.profileAt ? [`~ counted from their profile, opened ${new Date(v.profileAt).toLocaleString()}`] : []), why].filter(Boolean).join("\n");
        return { lines, warn, title };
    }
    // Drawn as a strip on top of each player's card, in the card's own colours; the game's layout is not moved.
    const xpBoxes = new WeakMap(); // a player's card -> its lines
    function renderXpRates() {
        let units;
        try { units = document.querySelectorAll('[class*="CombatUnit_combatUnit__"]'); } catch (_e) { return; }
        // Metz Dungeon Stats (0.2.9) marks the page while its damage meter shows XP/hr under the cards; the lines above
        // the cards then stay away (operator, 2026-11-23), and come back when the meter is hidden or switched off.
        const on = xpDisplayOn() && !document.documentElement.hasAttribute("data-mds-xp"), used = new Set();
        for (const unit of units) {
            const nameEl = unit.querySelector('[class*="CombatUnit_name__"]');
            const name = nameEl ? String(nameEl.textContent || "").trim() : "";
            const view = on && name ? xpTracker.view(name) : null;
            // The card clips its own children (overflow: hidden, measured in the game 2026-10-05), so the lines cannot
            // live inside it: they sit beside it in the grid and are placed over the gap above the card.
            const host = unit.parentElement;
            let box = xpBoxes.get(unit);
            if (!view || !host) { if (box) box.remove(); xpBoxes.delete(unit); continue; }
            if (!box || box.parentElement !== host) {
                if (box) box.remove();
                box = document.createElement("div");
                box.className = "mwi-sim-helper-xp-rate";
                box.style.cssText = "position:absolute;left:0;top:0;box-sizing:border-box;padding:3px 6px;border-radius:4px 4px 0 0;border-bottom:1px solid rgba(255,255,255,.1);background:#393a5b;font-size:12px;line-height:1.4;color:#c3c7dc;overflow:hidden;pointer-events:auto;z-index:5";
                // Drawn as the top of the card itself: the game's own card colours, read off the card (its name row,
                // else the card), so a theme or a game restyle carries over.
                try {
                    const clear = (c) => !c || c === "transparent" || /,\s*0\)$/.test(c);
                    const own = [nameEl, unit].map(e => getComputedStyle(e).backgroundColor).find(c => !clear(c));
                    if (own) box.style.background = own;
                    box.style.fontFamily = getComputedStyle(nameEl).fontFamily;
                } catch (_e) { /* keep the fallback colours */ }
                host.appendChild(box);
                xpBoxes.set(unit, box);
            }
            used.add(box);
            const shown = xpLines(view), all = shown.warn ? [...shown.lines, shown.warn] : shown.lines;
            while (box.children.length < all.length) box.appendChild(document.createElement("div"));
            while (box.children.length > all.length) box.children[box.children.length - 1].remove();
            // Each line is a label on the left and its figure on the right; the reminder is one centred line that may wrap.
            all.forEach((text, k) => {
                const line = box.children[k], isWarn = !!shown.warn && k === all.length - 1, cut = isWarn ? -1 : text.indexOf(": ");
                if (line.dataset.text === text) return;
                line.dataset.text = text;
                line.textContent = "";
                if (cut < 0) { line.style.cssText = `text-align:center;white-space:normal;color:${isWarn ? "#f5b942" : "#e7e7e7"}`; line.textContent = text; return; }
                line.style.cssText = "display:flex;justify-content:space-between;gap:6px;white-space:nowrap";
                const label = document.createElement("span"), value = document.createElement("span");
                label.style.cssText = "min-width:0;overflow:hidden;text-overflow:ellipsis"; label.textContent = text.slice(0, cut);
                value.style.cssText = "color:#e7e7e7;font-weight:600;font-variant-numeric:tabular-nums"; value.textContent = text.slice(cut + 2);
                line.append(label, value);
            });
            if (box.title !== shown.title) box.title = shown.title;
            // Above the card, as wide as the card; where there is no room above (the top of the battle area), it
            // stays inside the area and covers the top of the card instead of being cut off.
            try {
                const anchor = box.offsetParent || host, a = anchor.getBoundingClientRect(), u = unit.getBoundingClientRect();
                const left = u.left - a.left - (anchor.clientLeft || 0) + (anchor.scrollLeft || 0);
                const top = Math.max(0, u.top - a.top - (anchor.clientTop || 0) + (anchor.scrollTop || 0) - box.offsetHeight);
                const css = { left: `${Math.round(left)}px`, top: `${Math.round(top)}px`, width: `${Math.round(u.width)}px` };
                for (const [k, v] of Object.entries(css)) if (box.style[k] !== v) box.style[k] = v;
            } catch (_e) { /* no layout to read: leave it where it is */ }
        }
        // A card the game has redrawn leaves its lines behind.
        try { for (const stray of document.querySelectorAll(".mwi-sim-helper-xp-rate")) if (!used.has(stray)) stray.remove(); } catch (_e) { /* nothing to tidy */ }
        try { renderXpOnStage(on); } catch (_e) { /* the stage is someone else's page; never let it break the cards */ }
    }
    // The "MWI 战斗动画" userscript (Greasy Fork 601762) replaces the battle area with a side-view stage that covers the
    // game's cards, lines and all. Its actors carry the same player names, so the same lines go under each actor's
    // cast bar: the stage's own `.bfx-ext` slot, made here when the installed stage copy predates it. The stage
    // rebuilds its actors whenever the roster changes, which is why this runs with every repaint rather than once.
    function renderXpOnStage(on) {
        let actors;
        try { actors = document.querySelectorAll(".bfx-stage.bfx-live .bfx-actor.bfx-p"); } catch (_e) { return; }
        for (const actor of actors) {
            const nameEl = actor.querySelector(".bfx-name > span");
            const name = nameEl ? String(nameEl.textContent || "").trim() : "";
            const view = on && name ? xpTracker.view(name) : null;
            let slot = actor.querySelector(".bfx-ext");
            if (!view) { if (slot) { slot.textContent = ""; slot.removeAttribute("title"); } continue; }
            if (!slot) {
                const hud = actor.querySelector(".bfx-hud");
                if (!hud) continue;
                slot = document.createElement("div");
                slot.className = "bfx-ext";
                slot.style.cssText = "margin-top:2px;font-size:9px;line-height:1.3;text-align:center;white-space:nowrap;color:#e7ecff;text-shadow:0 0 2px #000,0 0 2px #000;pointer-events:auto";
                hud.appendChild(slot);
            }
            const shown = xpLines(view);
            const bars = view.xpPerHour == null ? [{ text: "XP/hr: next wave", fill: null }]
                : view.shown.map(x => ({ text: `${xpShortSkill(x.skill)}/hr ${xpRateText(x.perHour, 3)}`, fill: x.progress }));
            while (slot.children.length < bars.length) {
                const bar = document.createElement("div"), fill = document.createElement("i"), label = document.createElement("span");
                bar.className = "bfx-bar bfx-xp";
                bar.style.cssText = "display:block;position:relative;height:8px;margin-top:3px;background:rgba(0,0,0,.55);border-radius:2px;box-shadow:0 0 0 1px rgba(0,0,0,.4)";
                fill.style.cssText = "display:block;height:100%;width:0;border-radius:2px;background:linear-gradient(#a6ff8f,#2fb14a);transition:width .5s";
                label.style.cssText = "position:absolute;left:0;right:0;top:-1px;font-size:10px;font-weight:700;line-height:8px;text-align:center;white-space:nowrap;color:#fff;paint-order:stroke fill;-webkit-text-stroke:1.4px rgba(0,0,0,.9);text-shadow:0 0 3px #000";
                bar.append(fill, label);
                slot.appendChild(bar);
            }
            while (slot.children.length > bars.length) slot.children[slot.children.length - 1].remove();
            bars.forEach((b, k) => {
                const bar = slot.children[k], width = b.fill == null ? "0%" : `${Math.round(b.fill * 1000) / 10}%`;
                if (bar.dataset.text !== b.text) { bar.dataset.text = b.text; bar.lastChild.textContent = b.text; }
                if (bar.firstChild.style.width !== width) bar.firstChild.style.width = width;
            });
            if (slot.title !== shown.title) slot.title = shown.title;
        }
    }

    // ---- one click to a profile or a loadout (0.7.7) ---------------------------------------------------------
    // The game's top component carries the handlers its own menus call: handleViewProfile(name) and
    // handleViewLoadout(characterId, context) with context "party" (go.ViewContext.Party). Other components have a
    // handleViewProfile of their own that opens YOUR profile whatever it is given, so the one wanted is the node
    // that has both. Found by walking the page's React tree from #root, the way the game's own tools are reached.
    const quickButtonsOn = () => { try { return localStorage.getItem("mwi.partyExport.quickButtons") !== "off"; } catch (_e) { return true; } };
    let gameNode = null;
    function gameHandlers() {
        if (gameNode && typeof gameNode.handleViewProfile === "function" && typeof gameNode.handleViewLoadout === "function") return gameNode;
        gameNode = null;
        let rootEl = null;
        try { rootEl = pageWindow.document.getElementById("root"); } catch (_e) { rootEl = document.getElementById("root"); }
        if (!rootEl) return null;
        let first = null;
        try {
            const c = rootEl._reactRootContainer;
            first = (c && (c.current || (c._internalRoot && c._internalRoot.current))) || null;
            if (!first) { const k = Object.keys(rootEl).find((x) => x.startsWith("__reactContainer$")); if (k) first = rootEl[k]; }
        } catch (_e) { return null; }
        const pending = first ? [first] : [], seen = new Set();
        while (pending.length && seen.size < 6000) {
            const f = pending.pop(); if (!f || seen.has(f)) continue; seen.add(f);
            const node = f.stateNode;
            try { if (node && typeof node.handleViewProfile === "function" && typeof node.handleViewLoadout === "function") { gameNode = node; return node; } } catch (_e) { /* a node that will not be read */ }
            if (f.child) pending.push(f.child); if (f.sibling) pending.push(f.sibling);
        }
        return null;
    }
    function viewProfile(name) {
        const game = gameHandlers();
        if (!game) { flash("The game's profile window could not be reached; open it from the party card's menu."); return false; }
        try { game.handleViewProfile(name); return true; } catch (error) { console.warn(LOG, "view profile failed", error); flash("The game would not open that profile; use the party card's menu."); return false; }
    }
    function viewLoadout(name) {
        const game = gameHandlers(), id = asId(memberIds.get(name));
        if (!game || id == null) { flash(id == null ? `${name}'s character id is not known yet; use View Loadout in the party card's menu once.` : "The game's loadout window could not be reached; use the party card's menu."); return false; }
        try { game.handleViewLoadout(id, "party"); return true; } catch (error) { console.warn(LOG, "view loadout failed", error); flash("The game would not open that loadout; use the party card's menu."); return false; }
    }
    const QUICK_CLASS = "mwi-pe-quick", QUICK_SPACER = "mwi-pe-quick-spacer";
    function quickButton(label, title, act) {
        const b = document.createElement("button");
        b.type = "button"; b.textContent = label; b.title = title;
        b.style.cssText = "flex:1 1 0;min-width:0;padding:1px 4px;border:1px solid rgba(255,255,255,.22);border-radius:3px;background:rgba(77,95,200,.85);color:#fff;font:600 10px/1.4 system-ui,sans-serif;cursor:pointer;white-space:nowrap;";
        // The card under the button opens the game's menu on a click: the button's own click stops there.
        for (const type of ["click", "mousedown", "mouseup", "pointerdown", "pointerup"]) {
            b.addEventListener(type, (event) => { event.stopPropagation(); if (type === "click") { event.preventDefault(); act(); } });
        }
        return b;
    }
    function quickRow(host, name, withLoadout, style, before = null) {
        let row = Array.from(host.children).find((c) => c.classList && c.classList.contains(QUICK_CLASS) && !c.classList.contains(QUICK_SPACER));
        const want = `${name}|${withLoadout ? 1 : 0}`;
        if (row && row.dataset.for === want && (!before || row.nextElementSibling === before)) return row;
        if (row) row.remove();
        row = document.createElement("div");
        row.className = QUICK_CLASS; row.dataset.for = want;
        row.style.cssText = style;
        row.appendChild(quickButton("Profile", `Open ${name}'s profile (the same as Profile in the card's menu)`, () => viewProfile(name)));
        if (withLoadout) row.appendChild(quickButton("Loadout", `Open ${name}'s group combat loadout (the same as View Loadout in the card's menu)`, () => viewLoadout(name)));
        if (before && before.parentElement === host) host.insertBefore(row, before); else host.appendChild(row);
        return row;
    }
    // Your own loadout picker and Ready button, moved beside the party's name. Only the block's style is changed; it
    // keeps its place in the page. The spot is worked out from where the name's text ends, relative to your card
    // (the block is positioned against the card), and worked out again on every pass, so it follows a resize.
    const MOVED_ATTR = "data-mwi-pe-moved";
    function moveOwnControls(slot, block) {
        const title = document.querySelector('[class*="Party_partyName__"]');
        if (!title || getComputedStyle(slot).position === "static") return false;
        let text;
        try { const range = document.createRange(); range.selectNodeContents(title); text = range.getBoundingClientRect(); } catch (_e) { return false; }
        if (!text || !text.width) return false;
        const card = slot.getBoundingClientRect();
        // No box of its own: the game colours the block for ready / not ready, which read as a stray panel on the
        // header line, so it is see-through there and sits on the page's own background like the rest of the header
        // (operator, 2026-11-23). Centred on the name's text using the block's MEASURED height: the game's styling
        // gives it more than the height asked for, and a fixed figure left it about 5 px low.
        // The block is placed against the card's inner edge, inside its border: the card has a 4 px coloured line along
        // its top (ready / not ready), and leaving that out put the block 4 px low (operator, 2026-11-23).
        const left = Math.round(text.right + 18 - card.left - slot.clientLeft);
        const cssAt = (top) => `position:absolute;left:${left}px;top:${top}px;right:auto;bottom:auto;width:auto;height:auto;display:flex;flex-direction:row;align-items:center;gap:8px;padding:0;margin:0;border:0;border-radius:0;background:transparent;box-shadow:none;z-index:3;white-space:nowrap;box-sizing:border-box;`;
        const middle = text.top + text.height / 2 - card.top - slot.clientTop;
        let css = cssAt(Math.round(middle - (block.getBoundingClientRect().height || 30) / 2));
        if (block.getAttribute(MOVED_ATTR) !== css) {
            block.style.cssText = css;
            // Its height may differ once it is a single row: measure again and settle.
            css = cssAt(Math.round(middle - (block.getBoundingClientRect().height || 30) / 2));
            block.style.cssText = css; block.setAttribute(MOVED_ATTR, css);
        }
        for (const child of block.children) {
            if (child.classList && child.classList.contains(QUICK_CLASS)) continue;
            if (child.style.flex !== "0 0 auto") child.style.flex = "0 0 auto";
            const width = child.tagName === "BUTTON" ? "auto" : "134px";
            if (child.style.width !== width) child.style.width = width;
        }
        return true;
    }
    function restoreOwnControls() {
        for (const block of Array.from(document.querySelectorAll(`[${MOVED_ATTR}]`))) {
            block.style.cssText = ""; block.removeAttribute(MOVED_ATTR);
            for (const child of block.children) { child.style.flex = ""; child.style.width = ""; }
        }
    }
    function renderQuickButtons() {
        const on = quickButtonsOn(), keep = new Set();
        if (on) {
            // My Party: Profile and Loadout under each member's card, your own included (operator: the same on every card).
            for (const slot of document.querySelectorAll('[class*="Party_partySlot__"]')) {
                const nameEl = slot.querySelector('[class*="Party_name__"]');
                const name = nameEl ? String(nameEl.textContent || "").trim() : "";
                if (!name) continue;
                // Your own card: the game lays its loadout picker and Ready button over the card's foot as an absolutely
                // placed, bottom-anchored block (`Party_buttonsContainer__`, measured 2026-11-23), covering the lower
                // part of your avatar. That block is moved up beside the party's name (operator, 2026-11-23: "in line
                // with the Metzli's Private Party block, and then have my card match the rest of the party exactly"),
                // by restyling it where it is: it stays the game's own element in the game's own place in the page,
                // so the game can redraw it freely. Where the party's name is not found the block stays put and the
                // row goes inside it, with an empty row in the card to keep it level.
                const block = slot.querySelector('[class*="Party_buttonsContainer__"]');
                const spacer = Array.from(slot.children).find((c) => c.classList && c.classList.contains(QUICK_SPACER));
                if (block && moveOwnControls(slot, block)) {
                    const inside = Array.from(block.children).find((c) => c.classList && c.classList.contains(QUICK_CLASS));
                    if (inside) inside.remove();
                    if (spacer) spacer.remove();
                    keep.add(quickRow(slot, name, true, "display:flex;gap:4px;padding:3px 4px 4px;box-sizing:border-box;width:100%;"));
                } else if (block) {
                    const stale = Array.from(slot.children).find((c) => c.classList && c.classList.contains(QUICK_CLASS) && !c.classList.contains(QUICK_SPACER));
                    if (stale) stale.remove();
                    keep.add(quickRow(block, name, true, "display:flex;gap:4px;padding:2px 4px 3px;box-sizing:border-box;width:100%;flex:none;"));
                    let pad = spacer;
                    if (!pad) {
                        pad = document.createElement("div");
                        pad.className = `${QUICK_CLASS} ${QUICK_SPACER}`;
                        pad.style.cssText = "height:25px;flex:none;width:100%;";
                        slot.appendChild(pad);
                    }
                    keep.add(pad);
                } else keep.add(quickRow(slot, name, true, "display:flex;gap:4px;padding:3px 4px 4px;box-sizing:border-box;width:100%;"));
            }
            // The battle window: a small Profile at the foot of each player's card.
            for (const unit of document.querySelectorAll('[class*="CombatUnit_combatUnit__"]')) {
                const nameEl = unit.querySelector('[class*="CombatUnit_name__"]');
                const name = nameEl ? String(nameEl.textContent || "").trim() : "";
                if (!name || !(battle.names.has(name) || memberIds.has(name) || isOwnName(name))) continue;
                if (getComputedStyle(unit).position === "static") unit.style.position = "relative";
                keep.add(quickRow(unit, name, false, "position:absolute;left:0;right:0;bottom:1px;display:flex;justify-content:center;padding:0 22%;box-sizing:border-box;z-index:2;"));
            }
        }
        for (const row of Array.from(document.querySelectorAll(`.${QUICK_CLASS}`))) if (!keep.has(row)) row.remove();
        if (!on) restoreOwnControls();
    }

    // Test server (2026-11-25, not released: the version is not moved). The script also loads on
    // test.milkywayidle.com, and there the export carries, untouched, whatever the game says about talismans:
    // every field whose name contains "talisman" in the login message, in a profile, and in later messages. The
    // shape of those fields is not known yet, which is the point: the simulator's side is written from what
    // arrives here. A worn belt needs nothing special, it is one more item in the worn set.
    const ON_TEST_SERVER = /^test\./.test(location.hostname);
    function talismanBits(root) {
        const out = {};
        (function walk(v, path, depth) {
            if (!v || typeof v !== "object" || Array.isArray(v) || depth > 4) return;
            for (const [k, x] of Object.entries(v)) {
                if (/talisman/i.test(k)) { try { if (JSON.stringify(x).length <= 200000) out[path + k] = x; } catch (_e) { /* skip */ } }
                else walk(x, `${path}${k}.`, depth + 1);
            }
        })(root, "", 0);
        return Object.keys(out).length ? out : null;
    }
    const testTalismans = { login: null, updates: [] };
    // The patch is live (0.8.6, operator 2026-12-23): since this release the talisman fields above ride an export from
    // any server that sends them, so nothing here waits for a date. And the first time the LIVE game shows this
    // character a talisman (one owned, or a talisman item in the bag), that is stored for the simulator's page, which
    // then follows the patch's rules at once instead of waiting for its own check of the market feed. An empty
    // talisman list proves nothing (a server may send it early), so it is not taken as the sign.
    const PATCH_LIVE_KEY = "mwi-party-export.patchLive";
    let patchTold = false;
    function notePatch(talismans, items) {
        if (patchTold || ON_TEST_SERVER) return;
        const has = (Array.isArray(talismans) && talismans.length > 0) || (Array.isArray(items) && items.some(i => i && /talisman/.test(String(i.itemHrid || ""))));
        if (!has) return;
        patchTold = true;
        try { gmSet(PATCH_LIVE_KEY, { at: new Date().toISOString() }); } catch (_e) { /* the page's own check still runs */ }
    }

    const WANTED = ['"profile_shared"', '"loadout_shared"', '"party_updated"', '"init_character_data"', '"items_updated"', '"abilities_updated"', '"loadouts_updated"', '"action_completed"', '"new_battle"', '"talismans_updated"', '"market_item_order_books_updated"', '"action_type_consumable_slots_updated"', '"community_buffs_updated"', '"guild_buffs_updated"'];
    function onRaw(data) {
        if (typeof data !== "string") return;
        // The battle's own stream, several messages a second: only noted, never parsed.
        if (data.lastIndexOf('"battle_updated"', 24) >= 0) { battle.heardAt = Date.now(); return; }
        if (/talisman/i.test(data) && data.indexOf('"init_character_data"') < 0 && data.indexOf('"profile_shared"') < 0) {
            try { const m = JSON.parse(data), bits = m && talismanBits(m); if (bits) { testTalismans.updates.push({ type: m.type, at: Date.now(), ...bits }); if (testTalismans.updates.length > 30) testTalismans.updates.shift(); } } catch (_e) { /* not ours to break on */ }
        }
        if (!WANTED.some(w => data.indexOf(w) >= 0)) return;
        const at = xpClock(), wall = Date.now(); // read as the message arrives: a wave boundary is timed here
        let message;
        try { message = JSON.parse(data); } catch (_e) { return; }
        if (!message) return;
        messagesHeard++;
        if (message.type === "init_character_data") loginHeard = true;
        // The XP rate keeps its own books and must never stop the export's own handling below.
        try { handleXpMessage(message, at, wall); } catch (_e) { /* the display is best-effort */ }
        if (message.type === "new_battle") captureBattle(message);
        else if (message.type === "profile_shared") { lastProfile = message.profile || null; profileShown = true; record(message.profile); }
        else if (message.type === "loadout_shared") { profileShown = false; recordGroupLoadout(message.loadout); }
        else if (message.type === "action_type_consumable_slots_updated" || message.type === "community_buffs_updated" || message.type === "guild_buffs_updated") noteEnhancing(message);
        else if (message.type === "init_character_data") {
            ownCharacterId = (message.character && message.character.id) ?? ownCharacterId;
            testTalismans.login = talismanBits(message);
            notePatch(message.characterTalismans, message.characterItems);
            talismanUse.seed(message.characterItems);
            if (Array.isArray(message.characterTalismans)) talismanHelper.advisor.setAll(message.characterTalismans);
            noteEnhancing(message);
            captureOwned(message); captureLoadouts(message); capturePartyInfo(message.partyInfo);
        }
        else if (message.type === "party_updated") { if ("partyInfo" in message) capturePartyInfo(message.partyInfo); }
        else if (message.type === "items_updated" || message.type === "abilities_updated") { if (message.type === "items_updated") talismanUse.items(message.endCharacterItems); updateOwned(message); }
        else if (message.type === "loadouts_updated") captureLoadouts(message);
        else if (message.type === "action_completed") updateExperience(message);
        else if (message.type === "market_item_order_books_updated") livePrices.heard(message.marketItemOrderBooks);
        else if (message.type === "talismans_updated") { notePatch(message.endCharacterTalismans, null); talismanUse.talismans(message.endCharacterTalismans, id => talismanHelper.advisor.get(id)); talismanHelper.advisor.update(message.endCharacterTalismans, message.deletedTalismanIds); }
    }

    const handleEvent = (event) => {
        if (!event || seenEvents.has(event)) return;
        seenEvents.add(event);
        try { onRaw(event.data); } catch (_e) { /* ignore */ }
    };

    const attach = (socket) => {
        if (!isGameSocket(socket) || attached.has(socket)) return;
        attached.add(socket);
        socketsSeen++;
        socket.addEventListener("message", handleEvent);
    };

    function hookConstructor() {
        if (!pageWindow.WebSocket) return;
        const wrap = (Original) => {
            if (!Original || Original.__mwiPartyExportWrapped) return Original;
            const Wrapped = new Proxy(Original, {
                construct(target, args, newTarget) { const ws = Reflect.construct(target, args, newTarget); attach(ws); return ws; },
            });
            try { Object.defineProperty(Wrapped, "__mwiPartyExportWrapped", { value: true }); } catch (_e) { /* fine */ }
            return Wrapped;
        };
        const descriptor = Object.getOwnPropertyDescriptor(pageWindow, "WebSocket");
        let current = wrap(pageWindow.WebSocket);
        try {
            if (descriptor && (descriptor.get || descriptor.set)) pageWindow.WebSocket = current;
            else Object.defineProperty(pageWindow, "WebSocket", {
                configurable: true,
                get() { return current; },
                set(next) { current = wrap(next); },
            });
        } catch (error) {
            console.warn(LOG + " constructor hook failed, falling back to assignment", error);
            try { pageWindow.WebSocket = current; } catch (_e) { /* prototype hook may still catch it */ }
        }
    }

    // The third way in (2026-10-09). The two hooks above only see a socket built after this script started and a
    // listener added after it: a script manager that injects late, or another script that took the listener first,
    // leaves both blind -- a player's status() read socketsSeen 0 with the game running and another script hearing
    // every message. Whatever handles a message has to read `event.data`, so the getter is the one place every
    // message passes, whoever built the socket and whenever. The getter is the PAGE's (a sandboxed MessageEvent is
    // not the one the game's events are made from), the value is read once and handed on unchanged, and a socket
    // found this way gets the ordinary listener as well.
    function hookMessageData() {
        try {
            const proto = pageWindow.MessageEvent && pageWindow.MessageEvent.prototype;
            const descriptor = proto && Object.getOwnPropertyDescriptor(proto, "data");
            if (!descriptor || typeof descriptor.get !== "function" || descriptor.get.__mwiPartyExportData) return;
            const original = descriptor.get;
            const hooked = function () {
                const value = original.call(this);
                try {
                    const socket = this.currentTarget || this.target;
                    if (isGameSocket(socket)) {
                        attach(socket);
                        if (!seenEvents.has(this)) { seenEvents.add(this); heardViaData++; onRaw(value); }
                    }
                } catch (_e) { /* never in the way of the game's own read */ }
                return value;
            };
            try { Object.defineProperty(hooked, "__mwiPartyExportData", { value: true }); } catch (_e) { /* fine */ }
            Object.defineProperty(proto, "data", { ...descriptor, get: hooked });
        } catch (error) { console.warn(LOG + " message-data hook failed", error); }
    }

    function hookPrototype() {
        const proto = pageWindow.WebSocket && pageWindow.WebSocket.prototype;
        if (!proto || proto.__mwiPartyExportPatched) return;
        const addOriginal = proto.addEventListener, removeOriginal = proto.removeEventListener;
        if (typeof addOriginal === "function") {
            proto.addEventListener = function patchedAdd(type, listener, options) {
                if (type !== "message" || !listener) return addOriginal.call(this, type, listener, options);
                const wrapped = function (event) {
                    if (isGameSocket(this)) handleEvent(event);
                    if (typeof listener === "function") return listener.call(this, event);
                    if (listener && typeof listener.handleEvent === "function") return listener.handleEvent(event);
                    return undefined;
                };
                listenerMap.set(listener, wrapped);
                return addOriginal.call(this, type, wrapped, options);
            };
        }
        if (typeof removeOriginal === "function") {
            proto.removeEventListener = function patchedRemove(type, listener, options) {
                return removeOriginal.call(this, type, listenerMap.get(listener) || listener, options);
            };
        }
        const onmessage = Object.getOwnPropertyDescriptor(proto, "onmessage");
        if (onmessage && onmessage.set) {
            Object.defineProperty(proto, "onmessage", {
                configurable: true, get: onmessage.get,
                set(handler) {
                    if (typeof handler !== "function") return onmessage.set.call(this, handler);
                    return onmessage.set.call(this, function (event) {
                        if (isGameSocket(this)) handleEvent(event);
                        return handler.call(this, event);
                    });
                },
            });
        }
        try { Object.defineProperty(proto, "__mwiPartyExportPatched", { value: true }); } catch (_e) { proto.__mwiPartyExportPatched = true; }
    }

    /**
     * Attach an `achievements` map to a character already collected, from that member's own full combat export
     * (paste the whole export, or just its achievements object). A shared profile has no achievements, and the
     * simulator turns three of them into buffs, so this is how a member who has sent you their export once
     * keeps those buffs without sending it again.
     */
    function merge(input) {
        let parsed = input;
        if (typeof input === "string") { try { parsed = JSON.parse(input); } catch (_e) { return "that is not JSON"; } }
        const list = Array.isArray(parsed) ? parsed : [parsed];
        const done = [];
        for (const one of list) {
            if (!one || typeof one !== "object") continue;
            const name = one.name || (one.player && one.player.name);
            const achievements = one.achievements && typeof one.achievements === "object" ? one.achievements : null;
            if (!name || !achievements) continue;
            const entry = characters.get(name);
            if (!entry) { done.push(`${name}: not collected yet, open their profile first`); continue; }
            entry.export.achievements = achievements;
            entry.achievements = Object.keys(achievements).length;
            done.push(`${name}: ${entry.achievements} achievements attached`);
        }
        save(); render();
        const text = done.length ? done.join("; ") : "nothing merged -- an export with a name and an achievements map is what this takes";
        flash(done.length ? `Merged ${done.length}` : "Nothing merged");
        return text;
    }

    // ---- what comes out --------------------------------------------------------------------------------
    /** The team payload: the array the import box takes, in the order the characters were collected. */
    // Who is in the party right now, read off the party panel this script docks beside: a collected character is
    // "in" when its name stands whole in the panel's text. The last panel seen is kept, so an export made from
    // another tab (or the simulator's Import button) still says who plays. Null when no panel has been seen.
    const PARTY_KEY = "mwi-party-export.party";
    // The party panel's text, one node at a time, or null when no panel is on the page.
    // Each text node on its own, never the panel's flattened textContent: the game renders the cards with no
    // whitespace between elements, so the flat string reads "Any RoleMetzliT2D4 AttackReady" and a whole-word
    // test found nobody (operator's dump, 2026-09-21). A character is in the party when one text node is
    // exactly its name -- the name sits in its own element on the card, and "Metzli's Private party" is a
    // different node. This script's own docked panel is skipped.
    function panelPieces() {
        const panel = document.querySelector('[class*="Party_partyInfo__"]');
        if (!panel) return null;
        const own = document.getElementById("mwi-party-export");
        const walker = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
        const pieces = [];
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (own && own.contains(node)) continue;
            const t = (node.nodeValue || "").trim();
            if (t) pieces.push(t);
        }
        return pieces;
    }
    const onPartyPanel = (name) => { const pieces = panelPieces(); return !!pieces && pieces.includes(name); };
    const isOwnName = (name) => !!name && ((owned && owned.name === name) || (character && character === name));
    function currentPartyNames() {
        const pieces = panelPieces();
        if (!pieces) return null;
        const names = [...characters.keys()].filter((name) => pieces.includes(name));
        // What was read, once per change, so a party that matches nobody can be reported with this line
        // (2026-09-21: an export marked every character false, the operator's own included).
        const seen = JSON.stringify({ matched: names, pieces: pieces.slice(0, 60), collected: [...characters.keys()] });
        if (seen !== currentPartyNames.lastSeen) { currentPartyNames.lastSeen = seen; console.info(LOG + " party panel " + seen); }
        // Nobody matched: the panel is there but says nothing usable (no party, or names drawn some other way);
        // no flags then, so the simulator falls back to seating the complete profiles.
        if (!names.length) return null;
        try { localStorage.setItem(PARTY_KEY, JSON.stringify({ names, at: Date.now() })); } catch (_e) { /* fine */ }
        return names;
    }
    function partyNames() {
        const now = currentPartyNames();
        if (now) return now;
        try { const kept = JSON.parse(localStorage.getItem(PARTY_KEY) || "null"); return kept && Array.isArray(kept.names) ? kept.names : null; } catch (_e) { return null; }
    }
    function team() {
        const mine = ownedExport();
        const inParty = partyNames();
        return [...characters.values()].map(entry => {
            const out = { ...entry.export };
            // `inParty` only when a party panel has been seen: the simulator seats the flagged characters and
            // benches the rest; with no flag it falls back to seating whoever has a complete profile.
            if (inParty) out.inParty = inParty.includes(out.name);
            // Exports stored by an earlier build may still carry `isAvailable` on each piece of gear.
            if (out.player && out.player.equipment) {
                out.player = { ...out.player, equipment: out.player.equipment.map(({ isAvailable: _unused, ...item }) => item) };
            }
            if (out.name === owned.name && (testTalismans.login || testTalismans.updates.length)) {
                out.testServer = { ...(out.testServer || {}), loginTalismans: testTalismans.login, talismanUpdates: testTalismans.updates };
            }
            if (mine && out.name === owned.name) {
                out.owned = mine;
                // The game's live loadout map first (0.7.2), then what the inventory block kept from an earlier message.
                const mineLoadouts = loadouts ? slimLoadouts(loadouts, owned) : owned.loadouts;
                if (Array.isArray(mineLoadouts) && mineLoadouts.length) out.loadouts = mineLoadouts;
                const s = { ...(out.skilling || { enhancingLevel: null, alchemyLevel: null, enhancingTool: null, alchemyTool: null, speedGear: [] }) };
                for (const [field, level] of Object.entries(owned.levels || {})) if (s[field] == null) s[field] = level;
                s.speedGear = bestSpeedGear([...(s.speedGear || []), ...Object.values(owned.speed || {})]);
                { const e = enhancingBlock(s.enhancing, true); if (e) s.enhancing = e; }
                out.skilling = s;
                if (owned.totalLevel) out.totalLevel = owned.totalLevel;
                if (!out.achievements && owned.achievements) out.achievements = owned.achievements;
                if (owned.experience && Object.keys(owned.experience).length) out.skillExperience = { ...owned.experience };
            }
            // The loadout View Loadout showed for this character (0.7.3): on a teammate it is the one saved-loadout
            // entry; on you it marks the saved loadout it matches, or joins the list when none does. The simulator
            // puts the marked loadout on the player at import. `player` stays the profile's worn set, "As exported".
            // Your own: the party slot names the saved loadout by id, which is exact and needs no viewing; the
            // content match is what is left when you are in no party, or the id is not among the exported loadouts.
            const group = groupLoadouts.get(out.name);
            const ownId = mine && out.name === owned.name ? ownGroupLoadoutId() : null;
            if (group || ownId != null) {
                const list = (Array.isArray(out.loadouts) ? out.loadouts : []).map(({ groupCombat: _unused, ...l }) => l);
                const byId = ownId != null ? list.find((l) => String(l.id) === String(ownId)) : null;
                if (byId) byId.groupCombat = true;
                else if (group) {
                    const match = list.find((l) => loadoutSignature(l) === loadoutSignature(group));
                    // The script's own bookkeeping stays out of the export.
                    const { viewedAt: _v, characterID: _c, slotLoadoutId: _s, fromProfile: _p, ...viewed } = group;
                    if (match) match.groupCombat = true; else list.push(viewed);
                }
                if (list.length) out.loadouts = list;
            }
            const achievements = combatAchievements(out.achievements);
            if (achievements) out.achievements = achievements; else delete out.achievements;
            if (out.skilling && !(mine && out.name === owned.name)) { const e = enhancingBlock(out.skilling.enhancing, false); if (e) out.skilling = { ...out.skilling, enhancing: e }; }
            return out;
        });
    }
    // ---- A profile -> the simulator's Enhancing tab (0.8.15) ----
    // The last profile the game showed is held in memory only; the button in its window hands that one player to the
    // simulator's page through the script manager's store. Reads the page, sends nothing to the game.
    const ENHANCER_KEY = "mwi-party-export.enhancer";
    let lastProfile = null, profileShown = false;
    function enhancerRecord() {
        if (!lastProfile) return null;
        const built = toExport(lastProfile);
        if (!built) return null;
        const full = team().find(x => x.name === built.name);
        if (full) return full;
        if (built.skilling) { const e = enhancingBlock(built.skilling.enhancing, false); if (e) built.skilling.enhancing = e; }
        return built;
    }
    function drawEnhancerButton() {
        const header = document.querySelector('[class*="SharableProfile_header__"]');
        const had = document.getElementById("mwi-party-export-enhancer");
        if (!header || !profileShown || !lastProfile) { if (had && (!header || !header.contains(had))) had.remove(); return; }
        if (had && header.contains(had)) return;
        if (had) had.remove();
        const btn = document.createElement("button");
        btn.id = "mwi-party-export-enhancer"; btn.type = "button"; btn.textContent = "Enhancing sim";
        btn.title = "Send this player to the Metz simulator's Enhancing tab: level, tool, gear, house, shrines, belt and talismans, as far as this profile shows them";
        // The game's own button look, copied from a button on the page; a plain fallback when none is drawn yet.
        const native = document.querySelector('button[class*="Button_button__"]');
        const cls = native ? [...native.classList].filter(c => /^Button_(button|small)__/.test(c)).join(" ") : "";
        if (cls) btn.className = cls; else btn.style.cssText = "padding:2px 10px;border-radius:4px;border:1px solid rgba(255,255,255,.35);background:#4357af;color:#fff;cursor:pointer;font:inherit;font-size:13px";
        btn.style.marginLeft = "10px"; btn.style.verticalAlign = "middle";
        btn.addEventListener("click", (ev) => {
            ev.preventDefault(); ev.stopPropagation();
            const rec = enhancerRecord();
            if (!rec) { btn.textContent = "Nothing to send"; return; }
            gmSet(ENHANCER_KEY, { schema: "metz-enhancer/1", from: "mwi-party-export", at: new Date().toISOString(), character: rec });
            btn.textContent = "Sent: open the Enhancing tab";
            setTimeout(() => { if (btn.isConnected) btn.textContent = "Enhancing sim"; }, 2500);
        });
        header.appendChild(btn);
    }
    function startEnhancerSite() {
        const pull = (() => { let seen = ""; return () => gmGet(ENHANCER_KEY).then(p => {
            const at = (p && p.at) || ""; if (!at || at === seen || !document.body) return; seen = at;
            let node = document.getElementById("game-enhancer-to-site");
            if (!node) { node = document.createElement("script"); node.type = "application/json"; node.id = "game-enhancer-to-site"; document.body.appendChild(node); }
            node.textContent = JSON.stringify(p); document.dispatchEvent(new CustomEvent("game-enhancer-to-site"));
        }, () => {}); })();
        if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", pull); else pull();
        try { if (typeof GM_addValueChangeListener === "function") GM_addValueChangeListener(ENHANCER_KEY, () => { pull(); }); } catch (_e) { /* not offered */ }
        setInterval(() => { if (!document.hidden) pull(); }, 3000);
    }
    function teamJson() { return JSON.stringify(team(), null, 1); }

    // ── The simulator's page ─────────────────────────────────────────────────────────────────────────────────
    // The userscript manager's storage is one store per script, whatever site the script is on, so the team
    // collected in the game is readable on the simulator's page. GM_getValue is synchronous where it exists;
    // GM.getValue is the promise form; either is fine here.
    const STORE_KEY = "mwi-party-export.team";
    const gmGet = async (key) => {
        try {
            if (typeof GM_getValue === "function") return GM_getValue(key, null);
            if (typeof GM !== "undefined" && GM && typeof GM.getValue === "function") return await GM.getValue(key, null);
        } catch (_e) { /* no storage */ }
        return null;
    };
    const gmSet = (key, value) => {
        try {
            if (typeof GM_setValue === "function") return GM_setValue(key, value);
            if (typeof GM !== "undefined" && GM && typeof GM.setValue === "function") return GM.setValue(key, value);
        } catch (_e) { /* no storage */ }
        return undefined;
    };
    // One entry per logged-in character (a player with several game tabs collects a party in each), stamped with
    // the newest capture among its characters -- not the moment it was written, so a tab that re-saves an old
    // collection cannot look fresher than a tab that just opened a profile. The simulator's button reads the
    // newest entry (operator, 2026-09-21: "import whatever is most recent").
    const TEAMS_KEY = "mwi-party-export.teams";
    function storeForSite() {
        if (!characters.size) return;
        const owner = character || "unknown";
        const newestCapture = Math.max(0, ...[...characters.values()].map((e) => Date.parse(e.collectedAt || "") || 0)) || Date.now();
        const entry = { json: teamJson(), at: newestCapture, count: characters.size, owner };
        (async () => {
            const map = (await gmGet(TEAMS_KEY)) || {};
            map[owner] = entry;
            const newest = Object.values(map).reduce((a, b) => (!a || (b && b.at > a.at) ? b : a), null);
            gmSet(TEAMS_KEY, map);
            gmSet(STORE_KEY, newest || entry); // what the simulator's button reads: the newest tab's team
        })().catch((error) => console.warn(LOG, "could not store the team for the simulator", error));
    }
    const onSimulatorPage = () => !/milkywayidle(cn)?\.com$/.test(location.hostname);
    function siteMode() {
        const ROW_ID = "mwi-party-export-import";
        const describe = (stored) => `${stored.count} character${stored.count === 1 ? "" : "s"}${stored.owner && stored.owner !== "unknown" ? ` from ${stored.owner}'s tab` : ""}, captured ${new Date(stored.at).toLocaleString()}`;
        const place = () => {
            const box = document.getElementById("zone-export-paste");
            const old = document.getElementById(ROW_ID);
            // The page rebuilds the paste box (Clear party, the caret), so a row left beside an old box is stale:
            // its click wrote into a detached element and nothing happened (operator, 2026-09-21). One row, under
            // the box that exists now.
            if (old && (!box || old.previousElementSibling !== box)) old.remove();
            if (!box || document.getElementById(ROW_ID)) return;
            const row = document.createElement("div");
            row.id = ROW_ID;
            row.style.cssText = "display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:6px;";
            const button = document.createElement("button");
            button.type = "button";
            button.className = "btn btn-primary";
            button.style.cssText = "padding:3px 12px;font-size:13.5px;flex:none;";
            button.textContent = "Import from the sim helper";
            const note = document.createElement("span");
            note.className = "text-muted";
            note.style.cssText = "font-size:12.5px;";
            button.onclick = async () => {
                const stored = await gmGet(STORE_KEY);
                if (!stored || !stored.json) { note.textContent = "Nothing stored yet: in the game, open each party member's profile, then come back."; return; }
                // The page reads the box on input, the way a paste is read; React needs the native setter.
                const target = document.getElementById("zone-export-paste") || box; // the box that exists at click time
                const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
                setter.call(target, stored.json);
                target.dispatchEvent(new Event("input", { bubbles: true }));
                note.textContent = `Imported ${describe(stored)}.`;
            };
            row.append(button, note);
            box.insertAdjacentElement("afterend", row);
            gmGet(STORE_KEY).then((stored) => { if (stored && stored.count && !note.textContent) note.textContent = `Stored: ${describe(stored)}.`; });
        };
        const start = () => { place(); new MutationObserver(place).observe(document.documentElement, { childList: true, subtree: true }); };
        if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
        // The other direction: the page writes one player's loadout into #zone-loadout-to-game and fires the event;
        // the reply is an attribute on that node, which crosses the userscript sandbox where an event detail may not.
        // The build tag on the root element tells the page the script is here at all.
        const announce = () => { try { document.documentElement.dataset.mwiPartyExport = BUILD_TAG; } catch (_e) { /* fine */ } };
        announce();
        if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", announce);
        document.addEventListener("zone-loadout-to-game", () => {
            const node = document.getElementById(SEND_NODE_ID);
            let sent = null;
            try { sent = JSON.parse((node && node.textContent) || "null"); } catch (_e) { sent = null; }
            storeSimLoadout(sent).then((stored) => {
                if (node) node.dataset.stored = stored ? "ok" : "error";
                if (stored) console.log(`${LOG} stored ${stored.name}'s loadout for the game (${Object.keys(simLoadouts).length} stored)`);
                else console.warn(`${LOG} the page sent something that is not a loadout`, sent);
            });
        });
        console.log(`${LOG} ${BUILD_TAG} on the simulator: Import from the sim helper sits under the paste box; Send to game is heard`);
    }

    function copyTeam() {
        storeForSite();
        const text = teamJson();
        const done = () => { flash(`Copied ${characters.size} character${characters.size === 1 ? "" : "s"}`); };
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
        } else fallbackCopy(text, done);
    }
    function fallbackCopy(text, done) {
        const area = document.createElement("textarea");
        area.value = text; area.style.position = "fixed"; area.style.opacity = "0";
        document.body.appendChild(area); area.select();
        try { document.execCommand("copy"); done(); }
        catch (_e) { flash("Copy blocked -- use Download"); }
        finally { area.remove(); }
    }
    function download() {
        const blob = new Blob([teamJson()], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `mwi-party-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
        document.body.appendChild(a); a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    }

    // ---- panel -----------------------------------------------------------------------------------------
    // PLACEMENT (operator, 2026-09-16): pinned in the blank space BELOW the party's character cards, and
    // minimised to a button beside Queue Ready. Nothing here knows the game's generated CSS class names; the
    // party screen is found by the text of its own buttons and its "Combat Zone:" line, which survive a game
    // update far better than a hashed class. Off the party screen nothing is shown -- profiles keep being
    // collected in the background -- and `MWIPartyExport.show()` pins the panel to the corner anywhere.
    const MIN_KEY = "mwi.partyExport.minimized", FOLD_KEY = "mwi.partyExport.folded";
    let minimized = false;
    // Folded (0.7.8, operator 2026-11-23): the header row stays, the players and the simulator row are put away.
    // The default; "0" in the key once the reader has opened it.
    const foldedOn = () => { try { return localStorage.getItem(FOLD_KEY) !== "0"; } catch (_e) { return true; } };
    try { minimized = localStorage.getItem(MIN_KEY) === "1"; } catch (_e) { /* private window */ }

    let panel = null, chipsEl = null, warnEl = null, flashEl = null, subEl = null, toggleBtn = null, styleEl = null;
    let floating = false, lastPlacement = "not mounted";
    let minimizeBtn = null; // reads Hide while the panel floats (0.7.2)

    // `flex: 0 0 auto`, never a percentage basis: the panel's home (`Party_partyInfo__`) is a flex COLUMN, and the
    // `flex-basis: 100%` the first builds carried -- written for a wrapping row -- was 100% of the section's HEIGHT,
    // so the panel stood 293 px tall over 124 px of content whenever the section was taller than its cards
    // (operator's console dump, 2026-09-22). Content height, a 12 px gap under the cards, nothing else.
    // The Guild Trial Sims frontend's look: Nocturne's structure (Inter, 8px radii, outline buttons, surface cards,
    // uppercase accent kickers, neutral tags) with the Spira colour roles laid over it (deep-ocean surface, water
    // accent, Yevon-gold second accent). Values are copied from design/bundle/_ds/.../styles.css and
    // spira-theme.css rather than linked, so the page makes no request. Inter is used if it is installed locally
    // and falls back to the system face otherwise -- loading it would be a network call this script does not make.
    const css = `
      #mwi-party-export{
        --pe-surface:#1c2a35; --pe-text:#e6eff3; --pe-accent:#45c8d8; --pe-accent-2:#d3a13a;
        --pe-divider:rgba(230,239,243,.16); --pe-n100:#eff6f9; --pe-n400:#a4b6c3; --pe-n500:#8598a6;
        --pe-n800:#384650; --pe-a100:#edfbfd; --pe-a300:#a9e9f1;
        box-sizing:border-box;width:100%;flex:0 0 auto;margin:12px 0 0;padding:11px 14px;
        font:13px/1.45 "Inter",system-ui,sans-serif;color:var(--pe-text);background:var(--pe-surface);
        border-radius:8px;box-shadow:0 0 0 1px var(--pe-divider)}
      #mwi-party-export.floating{position:fixed;top:8px;right:8px;z-index:99999;width:auto;max-width:620px;margin:0;
        box-shadow:0 0 0 1px var(--pe-divider),0 6px 18px rgba(0,0,0,.55)}
      #mwi-party-export .head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}
      #mwi-party-export .title{font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:var(--pe-accent);font-weight:600}
      #mwi-party-export .sub{color:var(--pe-n500);font-size:12px;margin-left:10px}
      #mwi-party-export .actions{display:flex;flex-wrap:wrap;gap:6px}
      #mwi-party-export .actions button{display:inline-flex;align-items:center;justify-content:center;cursor:pointer;
        font:500 13px/1.2 "Inter",system-ui,sans-serif;color:var(--pe-text);background:transparent;
        border:1px solid var(--pe-divider);border-radius:8px;padding:5.6px 10px}
      #mwi-party-export .actions button:hover{background:rgba(230,239,243,.07)}
      #mwi-party-export .actions button:active{background:rgba(230,239,243,.14)}
      #mwi-party-export .actions button.primary{color:var(--pe-accent);border-color:var(--pe-accent)}
      #mwi-party-export .actions button.primary:hover{background:rgba(69,200,216,.12)}
      #mwi-party-export .actions button.primary:active{background:rgba(69,200,216,.22)}
      #mwi-party-export .chips{display:grid;grid-template-columns:repeat(auto-fill,minmax(var(--chip-w,170px),1fr));
        gap:6px;margin-top:10px}
      #mwi-party-export .chips.measuring{display:flex;flex-wrap:wrap}
      #mwi-party-export .chip{box-sizing:border-box;display:flex;align-items:baseline;font-size:12px;letter-spacing:.02em;
        padding:4px 10px;border-radius:6px;background:var(--pe-n800);color:var(--pe-n100);white-space:nowrap}
      #mwi-party-export .chip b{color:var(--pe-text);font-weight:600}
      #mwi-party-export .muted{color:var(--pe-n400)}
      #mwi-party-export .warn{color:var(--pe-accent-2);margin-top:8px;font-size:12px}
      #mwi-party-export .warn:empty,#mwi-party-export .flash:empty{display:none}
      #mwi-party-export .flash{color:var(--pe-a300);margin-top:6px;font-size:12px}
      #mwi-party-export .sim{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;margin-top:10px;padding-top:8px;border-top:1px solid var(--pe-divider);font-size:12px}
      #mwi-party-export .sim .line{flex:1 1 auto;min-width:0}
      #mwi-party-export .sim .paste{flex-basis:100%}
      #mwi-party-export .sim:empty{display:none}
      #mwi-party-export .fold{display:inline-flex;align-items:baseline;gap:6px;cursor:pointer;user-select:none;border-radius:4px}
      #mwi-party-export .fold .chev{color:var(--pe-n400);font-size:11px;width:10px;display:inline-block}
      #mwi-party-export .fold:hover .title,#mwi-party-export .fold:hover .chev{color:var(--pe-a300)}
      #mwi-party-export.folded .chips,#mwi-party-export.folded .sim:not(.keep){display:none}
      .mwi-party-export-toggle{white-space:nowrap !important;background:#1f7e8d !important;border-color:#2ba3b4 !important;
        color:#edfbfd !important;opacity:1 !important;cursor:pointer !important;pointer-events:auto !important}
      .mwi-party-export-toggle:hover{background:#2ba3b4 !important}
    `;

    const make = (tag, className, text) => {
        const el = document.createElement(tag);
        if (className) el.className = className;
        if (text != null) el.textContent = text;
        return el;
    };

    function ensureStyle() {
        if (styleEl && styleEl.isConnected) return;
        styleEl = make("style");
        styleEl.textContent = css;
        (document.head || document.documentElement).appendChild(styleEl);
    }

    function flash(text) {
        if (!flashEl) return;
        flashEl.textContent = text;
        setTimeout(() => { if (flashEl && flashEl.textContent === text) flashEl.textContent = ""; }, 2500);
    }

    function buildPanel() {
        panel = make("div");
        panel.id = "mwi-party-export";

        const head = make("div", "head");
        const left = make("div");
        const fold = make("span", "fold");
        const chev = make("span", "chev");
        fold.append(chev, make("span", "title", "Combat sim helper"));
        const applyFold = () => {
            const f = foldedOn();
            panel.classList.toggle("folded", f);
            chev.textContent = f ? "▸" : "▾";
            fold.title = f ? "Show the players and the simulator loadout row" : "Fold away the players and the simulator loadout row (the buttons stay)";
            if (!f) requestAnimationFrame(() => { try { equalizeChips(); } catch (_e) { /* fine */ } });
        };
        fold.onclick = (event) => {
            event.preventDefault(); event.stopPropagation();
            try { localStorage.setItem(FOLD_KEY, foldedOn() ? "0" : "1"); } catch (_e) { flash("This browser would not save the setting"); }
            applyFold();
        };
        left.appendChild(fold);
        subEl = make("span", "sub");
        left.appendChild(subEl);

        const actions = make("div", "actions");
        const button = (label, onClick, className) => {
            const b = make("button", className || "", label);
            b.type = "button";
            b.onclick = (event) => { event.preventDefault(); event.stopPropagation(); onClick(); };
            return b;
        };
        // The XP/hr lines above each player in a fight: not everyone wants them shown (operator, 2026-10-06). The
        // choice is kept in this browser under the key the console switch already used.
        const xpLabel = () => `XP/hr: ${xpDisplayOn() ? "on" : "off"}`;
        const xpToggle = button(xpLabel(), () => {
            const on = !xpDisplayOn();
            try { localStorage.setItem("mwi.partyExport.xpDisplay", on ? "on" : "off"); } catch (_e) { flash("This browser would not save the setting"); return; }
            xpToggle.textContent = xpLabel(); renderXpRates();
            flash(on ? "XP/hr shown in the battle window" : "XP/hr hidden in the battle window");
        });
        xpToggle.title = "Show or hide XP/hr and time to level above each player in the battle window";
        // Collecting profiles of players outside the party (2026-10-29): off for most people, on for the few who sim others.
        const outLabel = () => `Outsiders: ${collectOutsidersOn() ? "on" : "off"}`;
        const outToggle = button(outLabel(), () => {
            const on = !collectOutsidersOn();
            try { localStorage.setItem("mwi.partyExport.collectOutsiders", on ? "on" : "off"); } catch (_e) { flash("This browser would not save the setting"); return; }
            outToggle.textContent = outLabel();
            flash(on ? "Profiles of players outside your party are collected too" : "Only your party (and you) are collected");
        });
        outToggle.title = "Off: only your own profile and your party's are collected. On: every profile you open is.";
        // The one-click Profile / Loadout buttons on the party cards and in the battle window (0.7.7).
        const quickLabel = () => `Buttons: ${quickButtonsOn() ? "on" : "off"}`;
        const quickToggle = button(quickLabel(), () => {
            const on = !quickButtonsOn();
            try { localStorage.setItem("mwi.partyExport.quickButtons", on ? "on" : "off"); } catch (_e) { flash("This browser would not save the setting"); return; }
            quickToggle.textContent = quickLabel(); renderQuickButtons();
            flash(on ? "Profile and Loadout buttons shown on the party cards and in the battle window" : "Profile and Loadout buttons hidden");
        });
        quickToggle.title = "Show or hide the one-click Profile and Loadout buttons under each party member and in the battle window";
        // The Next price box the simulator's Get live prices brings up (0.8.30).
        const priceLabel = () => `Next price: ${livePrices.isOn() ? "on" : "off"}`;
        const priceToggle = button(priceLabel(), () => {
            const on = !livePrices.isOn();
            if (!livePrices.setOn(on)) { flash("This browser would not save the setting"); return; }
            priceToggle.textContent = priceLabel();
            flash(on ? "Next price shown after Get live prices on the simulator" : "Next price hidden");
        });
        priceToggle.title = "Show or hide the Next price buttons that come up after you press Get live prices on the simulator. They are optional: the price feed updates every hour on its own.";
        // Floating (0.7.2, a solo player's only way to see the panel), the button puts the panel away instead.
        minimizeBtn = button("Minimize", () => { if (floating) pin(); else setMinimized(true); });
        actions.append(
            button("Copy", copyTeam, "primary"),
            button("Download", download),
            button("Clear", () => { characters.clear(); groupLoadouts.clear(); save(); render(); flash("Cleared"); }), // the viewed group loadouts go with the profiles (0.7.3)
            xpToggle,
            outToggle,
            quickToggle,
            priceToggle,
            minimizeBtn,
        );
        head.append(left, actions);

        chipsEl = make("div", "chips");
        simEl = make("div", "sim");
        warnEl = make("div", "warn");
        flashEl = make("div", "flash");
        panel.append(head, chipsEl, simEl, warnEl, flashEl);
        applyFold();
        render();
    }

    /**
     * Make every chip as wide as the widest one, so the columns line up and the spacing stays even. The grid's
     * column minimum is that width and each column then stretches equally to fill the row. Measuring needs the
     * chips at their natural width, so they are laid out as plain wrapping flex for the instant of the measure.
     * Class and style changes are attribute mutations, which the observer does not watch, so this cannot loop.
     */
    function equalizeChips() {
        if (!chipsEl || !chipsEl.isConnected || !chipsEl.children.length) return;
        chipsEl.classList.add("measuring");
        let widest = 0;
        for (const chip of chipsEl.children) widest = Math.max(widest, chip.getBoundingClientRect().width || 0);
        chipsEl.classList.remove("measuring");
        if (widest >= 1) chipsEl.style.setProperty("--chip-w", `${Math.ceil(widest)}px`);
    }

    function updateToggle() {
        if (!toggleBtn) return;
        toggleBtn.textContent = `Sim Helper (${characters.size}) ${minimized ? "\u25B8" : "\u25BE"}`;
        toggleBtn.title = minimized ? "Show the combat sim helper" : "Minimize the combat sim helper";
    }

    // How long ago a stored group loadout was viewed: "now" under a minute, then minutes, hours, days.
    function ageText(iso) {
        const at = Date.parse(iso || "");
        if (!Number.isFinite(at)) return "";
        const minutes = Math.max(0, Math.floor((Date.now() - at) / 60000));
        if (minutes < 1) return "now";
        if (minutes < 60) return `${minutes}m`;
        if (minutes < 48 * 60) return `${Math.floor(minutes / 60)}h`;
        return `${Math.floor(minutes / 1440)}d`;
    }
    // The ages move with the clock, not with a message: once a minute the age spans alone are rewritten (the chips
    // are not rebuilt, so nothing the player is doing in the panel is disturbed).
    setInterval(() => {
        if (!chipsEl || !chipsEl.isConnected) return;
        for (const el of chipsEl.querySelectorAll("[data-mwi-viewed-at]")) el.textContent = `\u00A0\u00B7 group loadout ${ageText(el.dataset.mwiViewedAt)}`;
    }, 60000);

    function render() {
        updateToggle();
        if (!chipsEl) return;
        chipsEl.textContent = "";
        subEl.textContent = characters.size
            ? `${characters.size} collected \u00B7 paste into the Metz Combat Simulator, it imports itself`
            : "open each member's profile once, and their Settings › View Loadout for the loadout they fight with in the party";
        for (const [name, entry] of characters) {
            const chip = make("span", "chip");
            chip.appendChild(make("b", "", name));
            const gear = (entry.export.player.equipment || []).length;
            const abilities = (entry.export.abilities || []).length;
            const bits = [];
            // Two decimals at most: the game sends 153.10000000000002.
            if (entry.combatLevel) bits.push(String(Math.round(Number(entry.combatLevel) * 100) / 100));
            bits.push(`${gear} gear`, `${abilities} abil`);
            const mine = owned && owned.name === name;
            if (entry.export.achievements || (mine && owned.achievements)) bits.push("ach");
            if (mine) bits.push(`owns ${Object.keys(owned.items).length} gear, ${Object.keys(owned.abilities).length} abil`);
            chip.appendChild(make("span", "muted", ` \u00B7 ${bits.join(" \u00B7 ")}`));
            // The viewed group loadout with its age (operator, 2026-11-20): it is kept in the browser like a profile,
            // so a refresh still shows it -- the age says how old the viewing is, and it goes stale if the member
            // changes their group loadout. Its own span, so the minute timer below rewrites the age alone.
            const group = groupLoadouts.get(name);
            const ownId = mine ? ownGroupLoadoutId() : null;
            const ownSaved = ownId != null && loadouts && loadouts[ownId] ? loadouts[ownId] : null;
            if (ownSaved) {
                // Your own, named by your party slot: live, so it has no age.
                const own = make("span", "muted", `\u00A0\u00B7 group loadout: ${ownSaved.name || ownId}`);
                own.title = "The saved loadout your party slot has selected. It is marked as your group combat loadout in the export; no View Loadout needed.";
                chip.appendChild(own);
            } else if (groupIsStale(group)) {
                const stale = make("span", "", "\u00A0\u00B7 group loadout changed, view again");
                stale.style.color = "#e0a030";
                stale.title = "Their party slot now names a different loadout than when you viewed it. Open Settings \u203a View Loadout on their card again; until then the export still carries the old one.";
                chip.appendChild(stale);
            } else if (group) {
                const age = make("span", "muted", `\u00A0\u00B7 group loadout ${ageText(group.viewedAt)}`);
                age.dataset.mwiViewedAt = String(group.viewedAt || "");
                age.title = group.fromProfile
                    ? `Their group combat loadout, read from their profile${group.viewedAt ? ` at ${new Date(group.viewedAt).toLocaleString()}` : ""} while the party was in combat. Open their profile in combat again, or View Loadout, to refresh it; Clear drops it.`
                    : `Their group combat loadout as View Loadout showed it${group.viewedAt ? ` at ${new Date(group.viewedAt).toLocaleString()}` : ""}. View it again to refresh it; Clear drops it.`;
                chip.appendChild(age);
            } else if (noLoadoutSelected(name)) {
                const none = make("span", "muted", "\u00A0\u00B7 no loadout selected");
                none.title = "Their party slot has no loadout selected, so they fight in what they wear: their profile is their group gear. No View Loadout needed.";
                chip.appendChild(none);
            }
            chipsEl.appendChild(chip);
        }
        const missing = [...characters.values()]
            .filter(e => !e.export.achievements && !(owned && owned.name === e.export.name && owned.achievements)).length;
        const notes = [];
        if (missing) notes.push(`${missing} without achievements \u2014 +2% damage, +2% wisdom and +2% rare find are missing for them. MWIPartyExport.merge(theirExport) attaches them.`);
        if (owned && !characters.has(owned.name)) notes.push(`Your inventory (${owned.name}) is captured \u2014 open your own profile to put it in the export.`);
        const loadoutOnly = [...groupLoadouts.keys()].filter((n) => !characters.has(n));
        if (loadoutOnly.length) notes.push(`Group combat loadout seen for ${loadoutOnly.join(", ")} \u2014 open their profile too to put them in the export.`);
        // The prompt to view loadouts, the way the subtitle prompts for profiles: without it nobody knows to (operator, 2026-11-20).
        const ownName = owned && owned.name, ownKnown = ownGroupLoadoutId() != null && !!(loadouts && loadouts[ownGroupLoadoutId()]);
        const changed = [...characters.keys()].filter((n) => !(ownKnown && n === ownName) && groupIsStale(groupLoadouts.get(n)));
        if (changed.length) notes.push(`${changed.join(", ")} changed their group loadout since you viewed it \u2014 open Settings \u203a View Loadout on their card again.`);
        const noGroup = [...characters.keys()].filter((n) => !groupLoadouts.has(n) && !(ownKnown && n === ownName) && !noLoadoutSelected(n));
        if (noGroup.length) notes.push(`No group combat loadout yet for ${noGroup.join(", ")} \u2014 open Settings \u203a View Loadout on their party card, or open their profile while the party is in combat, so the simulator starts from the loadout they fight with in the party, not what they wear right now.`);
        if (!owned) notes.push("Your inventory has not been seen yet \u2014 reload the game with this script on to capture it.");
        warnEl.textContent = notes.join(" ");
        equalizeChips();
        renderSim();
    }

    // ---- where the party screen is -------------------------------------------------------------------
    const textOf = (el) => ((el && el.textContent) || "").trim();

    /**
     * The row holding Edit Party and Queue Ready, and the button the toggle goes directly after -- found by the
     * game's own class names, which are language-independent, with the English labels kept only as a fallback.
     * Placing AFTER that button, rather than at the end of the row, keeps the toggle ahead of anything else the
     * game puts there.
     */
    function findButtonRow() {
        // BY CLASS FIRST, not by label. The game ships in nine languages, and this used to look for the English
        // words "Edit Party" and "Queue Ready" -- so for a player on 中文 it found nothing, returned null, and
        // the toggle never mounted at all (operator, 2026-09-21). The game is a CRA app with CSS modules, so its
        // class names are built from its own ENGLISH source identifiers whatever the display language:
        // `Party_partyButtons__2aRgc`, `Party_leftButtons__3EH5L`. The hash after `__` changes between game
        // builds, so only the stable prefix is matched.
        const byPrefix = (root, prefix) => root.querySelector('[class*="' + prefix + '__"]');
        const mine = (b) => b === toggleBtn || (panel && panel.contains(b));
        const container = byPrefix(document, "Party_partyButtons");
        if (container) {
            // The left group holds Edit Party and Queue Ready; the toggle goes after the last of them, which is
            // where the label-based version put it and keeps it ahead of anything the game adds to the right.
            const group = byPrefix(container, "Party_leftButtons") || container;
            const buttons = Array.prototype.filter.call(group.querySelectorAll("button"), (b) => !mine(b));
            if (buttons.length) {
                const after = buttons[buttons.length - 1];
                return {
                    row: after.parentElement,
                    after,
                    before: buttons.length > 1 ? buttons[buttons.length - 2] : null,
                    template: after,
                };
            }
        }
        // The labels, still, for an English client whose class names this script has not seen -- a game build
        // that renames them should degrade to the old behaviour rather than to nothing.
        let edit = null, queue = null;
        for (const b of document.querySelectorAll("button")) {
            if (mine(b)) continue;
            const t = textOf(b);
            if (!queue && /^queue ready$/i.test(t)) queue = b;
            if (!edit && /^edit party$/i.test(t)) edit = b;
            if (queue && edit) break;
        }
        if (!queue && edit) {
            let next = edit.nextElementSibling;
            while (next && (next === toggleBtn || next.tagName !== "BUTTON")) next = next.nextElementSibling;
            if (next) queue = next;
        }
        const after = queue || edit;
        if (!after) return null;
        return { row: after.parentElement, after, before: edit && edit !== after ? edit : null, template: queue || edit };
    }

    /**
     * Give the toggle exactly the gap the game leaves between Edit Party and Queue Ready. Whatever mechanism the
     * game uses for that gap (a flex gap, a margin on its button class, a sibling selector), this measures the
     * result and corrects only the difference, so it is right in all three cases and writes nothing once it is.
     */
    function matchButtonSpacing(found) {
        if (!toggleBtn || !toggleBtn.isConnected || !found.before) return;
        const a = found.before.getBoundingClientRect(), b = found.after.getBoundingClientRect(), t = toggleBtn.getBoundingClientRect();
        if (!a.width || !b.width || !t.width) return;
        const want = b.left - a.right, have = t.left - b.right;
        if (Math.abs(want - have) < 0.5) return;
        const current = parseFloat(toggleBtn.style.marginLeft) || 0;
        toggleBtn.style.marginLeft = `${Math.round((current + want - have) * 10) / 10}px`;
    }

    /**
     * The block that holds the button row, the "Combat Zone:" line and the character cards: the nearest ancestor
     * of the button row that also contains that line. The panel goes at its END, which is the blank space below
     * the cards.
     */
    function findPartySection(row) {
        // The panel's home, so it lands directly under the character cards. This used to recognise it by the
        // English words "Combat Zone:", so for a player on 中文 -- whose client says "战斗区域:" -- it found
        // nothing (operator, 2026-09-21).
        //
        // `Party_partyInfo__` is the one to match, read off the operator's own client rather than guessed at:
        //
        //   Party_party__                       the whole tab
        //     Party_partyInfo__                 the buttons AND the character cards   <- here
        //     Party_consumablesAndAbilities…    the food and ability strip
        //
        // Anchoring on the outer `Party_party__` instead put the panel BELOW that strip, which is the second
        // place this got it wrong. `partyInfo` is also exactly where the English text search landed, since
        // textContent includes descendants and the combat-zone line lives inside it.
        let node = row;
        for (let depth = 0; depth < 8 && node && node !== document.body; depth++) {
            if (node.matches && node.matches('[class*="Party_partyInfo__"]')) return node;
            node = node.parentElement;
        }
        // The English line, still, for a build whose classes this script has not seen.
        node = row;
        for (let depth = 0; depth < 8 && node && node !== document.body; depth++) {
            if (/Combat Zone:/i.test(node.textContent || "")) return node;
            node = node.parentElement;
        }
        return null;
    }

    function buildToggle(template) {
        toggleBtn = make("button");
        toggleBtn.type = "button";
        // The game's own button classes give the same size, font and radius as Queue Ready; the colour is ours so it
        // cannot be mistaken for a second Queue Ready.
        if (template && template.className) toggleBtn.className = template.className;
        toggleBtn.classList.add("mwi-party-export-toggle");
        toggleBtn.onclick = (event) => { event.preventDefault(); event.stopPropagation(); setMinimized(!minimized); };
        updateToggle();
    }

    function setMinimized(value) {
        minimized = !!value;
        try { localStorage.setItem(MIN_KEY, minimized ? "1" : "0"); } catch (_e) { /* fine */ }
        updateToggle();
        mount();
    }

    /**
     * Put everything where it belongs, and do NOTHING when it is already there. That idempotence is what stops the
     * observer below from looping: a mount that writes nothing produces no mutation to react to.
     */
    function mount() {
        if (!document.body) return;
        ensureStyle();
        if (!panel) buildPanel();
        if (floating) { lastPlacement = "floating"; return; }

        const found = findButtonRow();
        if (!found || !found.row) {
            if (panel.isConnected) panel.remove();
            if (toggleBtn && toggleBtn.isConnected) toggleBtn.remove();
            lastPlacement = "not on the party screen";
            return;
        }
        if (!toggleBtn) buildToggle(found.template);
        if (toggleBtn.previousElementSibling !== found.after) found.after.insertAdjacentElement("afterend", toggleBtn);
        matchButtonSpacing(found);

        const section = findPartySection(found.row);
        const home = section || found.row.parentElement;
        if (minimized) {
            if (panel.isConnected) panel.remove();
            lastPlacement = "minimized beside Queue Ready";
        } else {
            if (panel.parentElement !== home || home.lastElementChild !== panel) { home.appendChild(panel); equalizeChips(); }
            lastPlacement = section ? "below the character cards" : "below the party buttons (no Combat Zone line found)";
        }
    }

    // The game re-renders constantly during combat, so mounting is debounced and our own nodes are ignored.
    let mountTimer = 0;
    function scheduleMount() {
        if (mountTimer) return;
        mountTimer = setTimeout(() => {
            mountTimer = 0;
            try { mount(); } catch (error) { console.warn(LOG, "mount failed", error); }
        }, 250);
    }
    function startObserver() {
        if (typeof MutationObserver !== "function") return;
        const observer = new MutationObserver((records) => {
            for (const record of records) {
                const target = record.target;
                if (panel && (target === panel || panel.contains(target))) continue;
                if (toggleBtn && (target === toggleBtn || toggleBtn.contains(target))) continue;
                scheduleMount();
                return;
            }
        });
        observer.observe(document.body, { childList: true, subtree: true });
    }

    function showFloating() {
        floating = true;
        ensureStyle();
        if (!panel) buildPanel();
        if (minimizeBtn) { minimizeBtn.textContent = "Hide"; minimizeBtn.title = "Put the floating panel away; the userscript manager's menu brings it back"; }
        panel.classList.add("floating");
        document.body.appendChild(panel);
        lastPlacement = "floating";
    }
    function pin() {
        floating = false;
        if (minimizeBtn) { minimizeBtn.textContent = "Minimize"; minimizeBtn.title = ""; }
        if (panel) { panel.classList.remove("floating"); panel.remove(); }
        mount();
    }
    // The userscript manager's menu (0.7.2): a player with no party has no My Party tab, so without this the
    // panel never shows and there is no Copy to press. Registered on the game only; the simulator's page has its
    // own button under the paste box.
    function registerMenu() {
        if (onSimulatorPage()) return;
        const label = "Show the Combat sim helper panel";
        try {
            if (typeof GM_registerMenuCommand === "function") GM_registerMenuCommand(label, showFloating);
            else if (typeof GM !== "undefined" && GM && typeof GM.registerMenuCommand === "function") GM.registerMenuCommand(label, showFloating);
        } catch (_e) { /* a manager without menu commands: the console API's MWIPartyExport.show() remains */ }
    }

    // ---- a loadout from the simulator, back into the game ---------------------------------------------
    // (build loadout-helper-1, 2026-09-22) The simulator's loadout editor has a "Send to game" button. It hands this
    // script ONE player's loadout -- gear with enhancement levels, the five abilities, food and drinks, and every
    // trigger list the simulator ran -- through the userscript manager's storage, the same bridge the Import button
    // uses in the other direction. In the game, the party panel offers it for the character this tab is logged in
    // as, and the helper below walks the player through the Loadouts screen one step at a time: it outlines the
    // control to click and fills in each Combat Triggers dialog, and it NEVER clicks a slot, a picker item,
    // Create/Equip/Delete or a dialog's Save -- the game only accepts the player's own clicks for those.
    //
    // The helper is the Trial Loadout Helper from MWI Combat Data Export 3.35+, with the trial-only parts (the
    // "Trial" naming rule, the sign-up step, the published plan's trigger policy) replaced by the simulator's
    // loadout as the target, and the Consumables section added -- a trial has no food or drink, a dungeon does.
    const LOADOUTS_KEY = "mwi-party-export.loadouts"; // { <character name>: { name, at, zone, loadout } }
    const SEND_NODE_ID = "zone-loadout-to-game"; // the node the simulator's page writes the loadout into
    let loadouts = null; // the game's characterLoadoutMap for this tab (init_character_data, loadouts_updated)
    let simLoadouts = {}; // what the simulator sent, by character name (the script store, read on demand)

    async function readSimLoadouts() {
        const map = await gmGet(LOADOUTS_KEY);
        simLoadouts = map && typeof map === "object" ? map : {};
        return simLoadouts;
    }
    const simLoadoutFor = (name) => (name && simLoadouts[name]) || null;
    async function storeSimLoadout(sent) {
        if (!sent || typeof sent !== "object" || !sent.name || !sent.loadout || typeof sent.loadout !== "object") return null;
        const map = (await gmGet(LOADOUTS_KEY)) || {};
        map[sent.name] = { name: String(sent.name), at: sent.at || new Date().toISOString(), zone: sent.zone ? String(sent.zone) : "", loadout: sent.loadout };
        await gmSet(LOADOUTS_KEY, map);
        simLoadouts = map;
        return map[sent.name];
    }
    async function forgetSimLoadout(name) {
        const map = (await gmGet(LOADOUTS_KEY)) || {};
        delete map[name];
        await gmSet(LOADOUTS_KEY, map);
        simLoadouts = map;
    }
    /** A pasted loadout (the JSON the simulator's button also copies to the clipboard) -> the store. */
    async function useLoadoutText(text) {
        let parsed = null;
        try { parsed = JSON.parse(String(text || "")); } catch (_e) { return "that is not JSON"; }
        const stored = await storeSimLoadout(parsed);
        if (!stored) return "that is not a loadout from the simulator (it needs a name and a loadout)";
        renderSim();
        return `stored ${stored.name}'s loadout`;
    }

    // ---- the panel row -----------------------------------------------------------------------------------
    let simEl = null, pasteBox = null;
    const simButton = (label, onClick, className) => {
        const b = make("button", className || "", label);
        b.type = "button";
        b.onclick = (event) => { event.preventDefault(); event.stopPropagation(); onClick(); };
        return b;
    };
    function renderSim() {
        if (!simEl) return;
        simEl.textContent = "";
        const entry = simLoadoutFor(character);
        const others = Object.keys(simLoadouts).filter((n) => n !== character);
        // One line: the text, then the buttons at its end (operator, 2026-09-22); the paste box wraps below.
        const line = make("span", "muted line");
        const actions = make("div", "actions");
        if (entry) {
            const l = entry.loadout || {};
            const n = (list) => (Array.isArray(list) ? list.length : 0);
            const trig = Object.keys(l.abilityTriggers || {}).length;
            line.textContent = `Loadout from the simulator for ${entry.name}:${n(l.equipment)} gear, ${n(l.abilities)} abilities, ${n(l.food) + n(l.drinks)} food & drinks, ${trig} trigger lists · sent ${new Date(entry.at).toLocaleString()}${entry.zone ? ` · ${entry.zone}` : ""}`;
            actions.append(
                simButton(loadoutHelper.isActive() ? "Stop the helper" : "Set up this loadout", () => {
                    if (loadoutHelper.isActive()) { loadoutHelper.stop(); return; }
                    loadoutHelper.start(entry);
                    renderSim();
                }, "primary"),
                simButton("Forget it", () => { forgetSimLoadout(entry.name).then(renderSim); }),
            );
        } else {
            // Said in full (Celasha, 2026-11-20: "Nothing sent from the simulator ... there, open the player" did not
            // read as "the simulator site has not sent this script a loadout"): what the row is, that it is empty,
            // and where the button that fills it lives.
            line.textContent = character
                ? `Loadout from the simulator: none sent to this script for ${character} yet. To send one, open ${character} in the loadout editor on the simulator site and press Send to game; it can then be set up here.`
                : "Loadout from the simulator: none sent to this script yet.";
            if (others.length) line.textContent += ` Sent for ${others.join(", ")} (log in as them to set those up).`;
        }
        actions.append(simButton(pasteBox ? "Close the paste box" : "Paste a loadout…", () => { if (pasteBox) closePasteBox(); else openPasteBox(); }));
        simEl.append(line, actions);
        if (pasteBox) simEl.appendChild(pasteBox);
        // Shown on a folded panel too when it wants the reader: a loadout waiting, the paste box open, the helper at work.
        let busy = false; try { busy = loadoutHelper.isActive(); } catch (_e) { /* fine */ }
        simEl.classList.toggle("keep", !!entry || !!pasteBox || busy);
    }
    function openPasteBox() {
        pasteBox = make("div", "paste");
        pasteBox.style.cssText = "display:flex;flex-direction:column;gap:6px";
        const area = make("textarea");
        area.rows = 3;
        area.placeholder = "Paste the loadout JSON the simulator's Send to game button copied";
        area.style.cssText = "width:100%;box-sizing:border-box;font:12px/1.4 monospace;color:var(--pe-text);background:rgba(0,0,0,.25);border:1px solid var(--pe-divider);border-radius:6px;padding:6px";
        for (const type of ["keydown", "keyup", "keypress"]) area.addEventListener(type, (e) => e.stopPropagation());
        const row = make("div", "actions");
        row.append(simButton("Use it", () => { useLoadoutText(area.value).then((text) => { flash(text); if (/^stored/.test(text)) closePasteBox(); }); }, "primary"));
        pasteBox.append(area, row);
        renderSim();
    }
    function closePasteBox() { pasteBox = null; renderSim(); }

    // ---- the helper --------------------------------------------------------------------------------------
    const loadoutHelper = (() => {
        const TICK_MS = 400;
        const HILITE_CLASS = "mwi-party-export-helper-hilite";
        const HELPER_POSITION_KEY = "mwi.partyExport.helperPosition";
        const T = (text) => text; // this script is English-only; the game's own labels are matched in every language below
        const languageHelpText = () => missingLabels.size
            ? `The helper could not find ${[...missingLabels].join(", ")} on this screen. If your game is not in English, that is why: send us what those controls are called in your language.`
            : "";
        const state = { active: false, context: null, targetLoadoutId: null, targetName: "", knownLoadoutIds: null, wantsNew: false,
            panel: null, box: null, arrow: null, timer: null, lastKey: "", lastGearAbility: null, filling: null, filledFor: "",
            skipped: new Set(), skipOffer: null, lastTileDump: "", lastConsumableDump: "" };

        // ── hrids and trigger text (as the Combat Triggers panel words them) ─────────────────────────────
        const shortHrid = (value) => String(value || "").split("/").pop().replace(/_/g, " ");
        const shortTriggerHrid = (hrid) => String(hrid || "").split("/").pop();
        const iconTail = (hrid) => String(hrid || "").split("/").pop();
        const TRIGGER_DEPENDENCY_NAMES = { self: "My", targeted_enemy: "Target Enemy's", all_allies: "Allies' Total", all_enemies: "Enemies' Total" };
        const TRIGGER_COMPARATOR_NAMES = { is_active: "Is Active", is_inactive: "Is Inactive", less_than_equal: "<=", greater_than_equal: ">=" };
        const triggerTitle = (text) => String(text || "").split("_").filter(Boolean).map((word) => word[0].toUpperCase() + word.slice(1)).join(" ");
        function describeTrigger(trigger) {
            const dep = shortTriggerHrid(trigger && trigger.dependencyHrid), cond = shortTriggerHrid(trigger && trigger.conditionHrid), cmp = shortTriggerHrid(trigger && trigger.comparatorHrid);
            const dependency = TRIGGER_DEPENDENCY_NAMES[dep] || triggerTitle(dep), condition = triggerTitle(cond), comparator = TRIGGER_COMPARATOR_NAMES[cmp] || triggerTitle(cmp);
            if (cmp === "less_than_equal" || cmp === "greater_than_equal") return `${dependency} ${condition} ${comparator} ${Number(trigger.value) || 0}`;
            return `${dependency} ${condition} ${comparator}`;
        }
        const NO_CONDITIONS_TEXT = "(no conditions — used whenever ready)";
        const describeTriggers = (triggers) => (Array.isArray(triggers) && triggers.length ? triggers.map(describeTrigger).join(" AND ") : NO_CONDITIONS_TEXT);
        // A condition that gates nothing (the game's own defaults on some abilities): ignored on both sides, so a
        // player is never asked to delete a row that does nothing. Kept in step with the simulator's sanitiser.
        function isBenignTrigger(trigger) {
            const part = (value) => String(value || "").split("/").pop();
            const dependency = part(trigger && trigger.dependencyHrid), condition = part(trigger && trigger.conditionHrid);
            const value = Number(trigger && trigger.value);
            if (part(trigger && trigger.comparatorHrid) !== "greater_than_equal" || !Number.isFinite(value)) return false;
            if (dependency === "all_enemies" && condition === "number_of_active_units" && value <= 1) return true;
            if (dependency === "all_enemies" && condition === "number_of_dead_units" && value <= 0) return true;
            if (dependency === "targeted_enemy" && condition === "current_hp" && value <= 1) return true;
            return dependency === "all_enemies" && condition === "current_hp" && value <= 10000;
        }
        const canonicalTriggers = (triggers) => (Array.isArray(triggers) ? triggers : []).filter(Boolean).filter((t) => !isBenignTrigger(t))
            .map((t) => [t.dependencyHrid, t.conditionHrid, t.comparatorHrid, Number(t.value) || 0].join("|")).sort();
        const sameTriggers = (left, right) => JSON.stringify(canonicalTriggers(left)) === JSON.stringify(canonicalTriggers(right));

        // ── DOM helpers ──────────────────────────────────────────────────────────────────────────────────
        const visible = (el) => !!(el && (el.isSection ? el.elements.some(visible) : (el.isConnected && el.getClientRects().length && getComputedStyle(el).visibility !== "hidden")));
        const textOf = (el) => (el && el.textContent || "").replace(/\s+/g, " ").trim();
        // Letters and digits of ANY script are kept; punctuation, spaces and case go (a Chinese client's labels
        // were deleted whole by an [a-z0-9] filter once).
        const norm = (text) => {
            const lowered = String(text || "").toLowerCase();
            try { return lowered.replace(/[^\p{L}\p{N}<>=]/gu, ""); }
            catch (_e) { return lowered.replace(/[^a-z0-9<>=]/g, ""); }
        };
        // Every label the helper looks for, in every language the game ships (read from the game's own locale
        // bundles on 2026-09-21). A concept maps to a LIST and the first match wins; a label the game renames is one
        // line here, and one that is not found is reported by name rather than failing in silence.
        const LABELS = {
            loadoutsTab: ["Loadouts", "配装", "配裝", "ロードアウト", "로드아웃", "Equipamientos", "Tenues", "Сборки"],
            createLoadout: ["Create Loadout", "创建配装", "建立配裝", "ロードアウト作成", "로드아웃 생성", "Crear equipamiento", "Créer une tenue", "Criar loadout", "Создать сборку"],
            viewAllLoadouts: ["View All Loadouts", "查看所有配装", "檢視所有配裝", "全ロードアウトを表示", "모든 로드아웃 보기", "Ver todos los equipamientos", "Voir toutes les tenues", "Ver todos os loadouts", "Все сборки"],
            equipLoadout: ["Equip Loadout", "装备配装", "裝備配裝", "ロードアウトを装備", "로드아웃 장착", "Equipar equipamiento", "Équiper la tenue", "Equipar loadout", "Экипировать сборку"],
            combatTriggers: ["Combat Triggers", "战斗自动触发", "戰鬥自動觸發", "戦闘トリガー", "전투 트리거", "Disparadores de combate", "Déclencheurs de combat", "Gatilhos de combate", "Боевые триггеры"],
            save: ["Save", "保存", "儲存", "저장", "Guardar", "Sauvegarder", "Salvar", "Сохранить"],
            edit: ["Edit", "编辑", "修改", "編輯", "編集", "수정", "Editar", "Modifier", "Изменить"],
            addCondition: ["+ Condition", "Condition", "加条件", "加條件", "+ 条件追加", "+ 조건", "+ Condición", "+ Condição", "+ Условие"],
            resetDefault: ["Reset Default", "Reset Defaults", "重置为默认", "重置為預設", "デフォルトに戻す", "기본값 초기화", "Restablecer predeterminado", "Réinitialiser par défaut", "Restaurar padrão", "Сброс по умолчанию"],
            loadout: ["Loadout", "配装", "配裝", "ロードアウト", "로드아웃", "Equipamiento", "Tenue", "Сборка"],
            newLoadout: ["New Loadout", "新配装", "新配裝", "新規ロードアウト", "새 로드아웃", "Nuevo equipamiento", "Nouvelle tenue", "Novo loadout", "Новая сборка"],
            equipment: ["Equipment", "装备", "裝備", "装備", "장비", "Equipo", "Équipement", "Equipamento", "Снаряжение"],
            abilities: ["Abilities", "技能", "アビリティ", "어빌리티", "Habilidades", "Capacités", "Técnicas", "Умения"],
            consumables: ["Consumables", "消耗品", "소모품", "Consumibles", "Consommables", "Consumíveis", "Расходники"],
            selectTargetType: ["Select Target Type", "选择目标类型", "選擇目標類型", "対象タイプを選択", "대상 유형 선택", "Seleccionar tipo de objetivo", "Sélectionner le type de cible", "Selecionar tipo de alvo", "Выбрать тип цели"],
            selectCondition: ["Select Condition", "选择条件", "選擇條件", "条件を選択", "조건 선택", "Seleccionar condición", "Sélectionner la condition", "Selecionar condição", "Выбрать условие"],
            combat: ["Combat", "战斗", "戰鬥", "戦闘", "전투", "Combate", "Бой"],
            remove: ["Remove", "移除", "削除", "外す", "제거", "eliminar", "Eliminar", "retirer", "Retirer", "remover", "Remover", "убрать", "Убрать"],
        };
        const missingLabels = new Set();
        const labelsFor = (concept) => (Array.isArray(concept) ? concept : LABELS[concept] || [concept]);
        function findByText(text, selector = "button, [role='tab'], [role='button'], a, span, div, li, strong, label, option", root = document) {
            const wanted = labelsFor(text).map(norm).filter(Boolean);
            if (!wanted.length) return null;
            const matches = Array.from(root.querySelectorAll(selector)).filter((el) => visible(el) && wanted.includes(norm(textOf(el))) && !(state.panel && state.panel.contains(el)) && !(panel && panel.contains(el)));
            const hit = matches.find((el) => !matches.some((other) => other !== el && el.contains(other))) || null;
            if (!hit && typeof text === "string") missingLabels.add(LABELS[text] ? text : `"${text}"`);
            return hit;
        }
        function tileWithIcon(root, hrid) {
            const tail = iconTail(hrid);
            if (!tail) return null;
            const use = Array.from((root || document).querySelectorAll("svg use")).find((u) => {
                const href = u.getAttribute("href") || u.getAttribute("xlink:href") || "";
                return href.endsWith("#" + tail) && visible(u.closest("svg"));
            });
            return use ? (use.closest("button, [class*='tile'], [class*='Tile'], [class*='item'], [class*='Item'], div") || use.closest("svg")) : null;
        }
        // A section of the editor is everything between one heading ("Equipment", "Abilities", "Consumables") and
        // the next, wrapped to look like one node for the searches and the outline.
        const SECTION_HEADINGS = new Set(["equipment", "abilities", "consumables"].flatMap((k) => labelsFor(k)).map(norm).filter(Boolean));
        function makeSection(elements) {
            const union = () => {
                const rects = elements.map((e) => e.getBoundingClientRect());
                const left = Math.min(...rects.map((r) => r.left)), top = Math.min(...rects.map((r) => r.top));
                const right = Math.max(...rects.map((r) => r.right)), bottom = Math.max(...rects.map((r) => r.bottom));
                return { left, top, right, bottom, width: right - left, height: bottom - top };
            };
            return { isSection: true, elements, isConnected: true,
                contains: (node) => elements.some((e) => e.contains(node)),
                querySelectorAll: (selector) => elements.flatMap((e) => Array.from(e.querySelectorAll(selector))),
                getBoundingClientRect: union, getClientRects: () => [union()],
                scrollIntoView: (options) => elements[0].scrollIntoView(options) };
        }
        function sectionAfterHeading(root, heading, nextHeading) {
            const h = findByText(heading, "div, span, strong, h1, h2, h3, h4, label", root);
            if (!h) return null;
            const stop = nextHeading ? labelsFor(nextHeading).map(norm).filter(Boolean) : null;
            const elements = [];
            // A slot never ends a section: an empty slot's placeholder can be the same word as a heading.
            const isSlotLike = (el) => !!(el.matches && (el.matches('[class*="AbilitySlot_"]') || el.querySelector('[class*="AbilitySlot_"], svg, img')));
            for (let el = h.nextElementSibling; el; el = el.nextElementSibling) {
                const label = norm(textOf(el));
                if (!isSlotLike(el) && ((stop && stop.includes(label)) || SECTION_HEADINGS.has(label))) break;
                if (visible(el)) elements.push(el);
            }
            if (!elements.length) return null;
            return elements.length === 1 ? elements[0] : makeSection(elements);
        }

        // ── Screens ─────────────────────────────────────────────────────────────────────────────────────
        let tabDumpDone = false;
        function loadoutsTab() {
            const tab = findByText("loadoutsTab", "[role='tab'], [class*='MuiTab'], button, a");
            if (tab) return tab;
            const exact = findByText("loadoutsTab", "[class*='Tab'], div, span");
            if (exact) { missingLabels.delete("loadoutsTab"); return exact; }
            const loose = Array.from(document.querySelectorAll("[role='tab'], button, [class*='MuiTab'], [class*='Tab'], a"))
                .filter((el) => visible(el) && labelsFor("loadoutsTab").map(norm).some((w) => w && norm(textOf(el)).startsWith(w)));
            if (loose.length) return loose[0];
            if (!tabDumpDone) {
                tabDumpDone = true;
                const strip = Array.from(document.querySelectorAll("[role='tab'], [class*='MuiTab-root'], [class*='NavigationBar'] a, [class*='NavigationBar'] button"))
                    .filter(visible).map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ").slice(0, 2).join(".")}="${textOf(el).slice(0, 24)}"`);
                console.warn(`${LOG} helper: no "Loadouts" tab found; visible tab-like elements: ${strip.slice(0, 20).join(" | ") || "none"}`);
            }
            return null;
        }
        const listScreen = () => findByText("createLoadout", "button");
        const editorAnchor = () => findByText("viewAllLoadouts", "button");
        function editorRoot() {
            const anchor = editorAnchor();
            if (!anchor) return null;
            let el = anchor.parentElement;
            const holds = (node) => labelsFor("equipLoadout").some((a) => textOf(node).includes(a)) && labelsFor("abilities").some((b) => textOf(node).includes(b));
            while (el && el !== document.body && !holds(el)) el = el.parentElement;
            return el && el !== document.body ? el : anchor.parentElement;
        }
        function editorShows(editor, name) {
            if (!editor || !name) return false;
            const wanted = norm(name);
            if (norm(textOf(editor)).includes(wanted)) return true;
            return Array.from(editor.querySelectorAll("input")).some((input) => visible(input) && norm(input.value) === wanted);
        }
        function triggersDialog() {
            const heading = findByText("combatTriggers", "div, span, strong, h1, h2, h3, h4, p");
            if (!heading) return null;
            let el = heading.parentElement;
            while (el && el !== document.body && !findByText("save", "button", el)) el = el.parentElement;
            return el && el !== document.body ? el : null;
        }

        // ── Saved levels on the game's loadout page (0.7.6) ───────────────────────────────────────────────
        // The game's loadout page shows no enhancement levels, though every row is saved with one. Each gear tile gets
        // a small "saved +N" in its bottom left corner, amber when your best copy is higher, and the Equipment heading
        // counts the rows that are behind. Read-only: nothing is clicked or changed in the loadout.
        const BADGE_CLASS = "mwi-pe-saved-level";
        const ownText = (el) => Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ");
        /** The game loadout the open editor is showing, by the name on the page. */
        // Which loadout the page shows. Two readings, and the gear decides between names:
        //   1. the name row: the row that holds the Edit button reads "Name <icon> <the loadout's name> Edit";
        //   2. the gear: the loadout whose saved items are the icons in the Equipment block.
        // A name found anywhere on the page is NOT enough: the operator's "Crafting" page also shows the word
        // "Enhancing" somewhere, he has a loadout of that name, and the longer name won (2026-11-22: every label on
        // the Crafting page came from the Enhancing loadout, and five tiles it does not hold got none).
        function shownLoadout(editor, section, report) {
            const named = Object.values(loadouts || {}).filter((l) => l && l.name);
            if (!named.length) return null;
            const icons = new Set(section ? Array.from(section.querySelectorAll("svg use")).map((u) => String(u.getAttribute("href") || u.getAttribute("xlink:href") || "").split("#").pop()).filter(Boolean) : []);
            // How well a loadout's saved gear is what the page shows: every saved item present, no icon left over.
            const fit = (l) => {
                const saved = Object.values(l.wearableMap || {}).map((v) => iconTail(String(v || "").split("::")[2])).filter(Boolean);
                if (!icons.size) return 0;
                const here = saved.filter((id) => icons.has(id)).length, wanted = new Set(saved);
                const extra = Array.from(icons).filter((id) => !wanted.has(id)).length;
                return here - (saved.length - here) - extra;
            };
            const best = (pool) => pool.slice().sort((a, b) => fit(b) - fit(a) || String(b.name).length - String(a.name).length)[0] || null;
            const edit = findByText(labelsFor("edit"), "button", editor);
            const row = edit && edit.parentElement;
            const rowText = row ? norm(`${textOf(row)} ${Array.from(row.querySelectorAll("input")).map((x) => x.value).join(" ")}`) : "";
            const inRow = row ? named.filter((l) => rowText.includes(norm(l.name))) : [];
            if (report) { report.nameRow = row ? textOf(row).slice(0, 80) : null; report.candidates = named.map((l) => `${l.name}:${fit(l)}${inRow.includes(l) ? ":row" : ""}`); }
            if (inRow.length) return best(inRow);
            // No name row (the name is being edited, or the Edit label is not one this script knows): the gear alone,
            // among the loadouts whose name is on the page at all.
            const onPage = named.filter((l) => editorShows(editor, l.name));
            return best(onPage.length ? onPage : named);
        }
        // Both labels are drawn by CSS from a data attribute, so they add NO text to the game's page: the helper finds
        // the editor's headings by their exact text, and a count written into the Equipment heading made the next pass
        // lose it (caught on the stand-in page, 2026-11-22). Other scripts reading a tile's text see nothing new either.
        const NOTE_ATTR = "data-mwi-pe-saved-note", NOTE_TITLE = "data-mwi-pe-saved-title";
        function savedLevelStyle() {
            if (document.getElementById("mwi-pe-saved-style")) return;
            const style = document.createElement("style");
            style.id = "mwi-pe-saved-style";
            style.textContent = `.${BADGE_CLASS}::after{content:attr(data-label)}`
                + `[${NOTE_ATTR}]::after{content:attr(${NOTE_ATTR});margin-left:8px;font:600 11px/1.2 system-ui,sans-serif;color:#ffb020;white-space:nowrap}`;
            (document.head || document.documentElement).appendChild(style);
        }
        const clearNote = (keep) => {
            for (const el of Array.from(document.querySelectorAll(`[${NOTE_ATTR}]`))) {
                if (el === keep) continue;
                el.removeAttribute(NOTE_ATTR);
                if (el.hasAttribute(NOTE_TITLE)) { el.removeAttribute(NOTE_TITLE); el.removeAttribute("title"); }
            }
        };
        const clearSavedLevels = () => { for (const el of Array.from(document.querySelectorAll(`.${BADGE_CLASS}`))) el.remove(); clearNote(null); };
        function annotateSavedLevels() {
            const report = { editor: false, loadout: null, exact: null, rows: [] };
            const editor = editorRoot();
            if (!editor) { clearSavedLevels(); return report; }
            report.editor = true;
            const section = sectionAfterHeading(editor, "equipment", "abilities");
            const shown = shownLoadout(editor, section, report);
            if (!shown) { clearSavedLevels(); return report; }
            report.loadout = shown.name; report.exact = shown.useExactEnhancement === true;
            savedLevelStyle();
            const rows = loadoutLevels(shown, owned);
            // For the console report: was the Equipment block found, and how many item icons does it hold.
            report.section = !!section;
            report.icons = section ? section.querySelectorAll("svg use").length : 0;
            const keep = new Set();
            const nameOf = (hrid) => triggerTitle(iconTail(hrid));
            for (const row of rows) {
                const tile = section ? tileWithIcon(section, row.itemHrid) : null;
                report.rows.push({ slot: String(row.slot).split("/").pop(), item: iconTail(row.itemHrid), saved: row.saved, best: row.best, equips: row.equips, behind: row.behind, tile: !!tile });
                if (!tile) continue;
                let badge = Array.from(tile.children).find((c) => c.classList && c.classList.contains(BADGE_CLASS));
                if (!badge) {
                    badge = document.createElement("span");
                    badge.className = BADGE_CLASS;
                    badge.style.cssText = "position:absolute;left:1px;bottom:1px;z-index:2;font:600 9px/1.2 system-ui,sans-serif;padding:1px 3px;border-radius:3px;background:rgba(10,14,24,.82);white-space:nowrap;letter-spacing:0;";
                    if (getComputedStyle(tile).position === "static") tile.style.position = "relative";
                    tile.appendChild(badge);
                }
                keep.add(badge);
                if (badge.dataset.label !== `saved +${row.saved}`) badge.dataset.label = `saved +${row.saved}`;
                const color = row.behind ? "#ffb020" : "#9fb0c8";
                if (badge.dataset.color !== color) { badge.dataset.color = color; badge.style.color = color; badge.style.outline = row.behind ? "1px solid rgba(255,176,32,.55)" : "none"; }
                const title = row.best == null
                    ? `${nameOf(row.itemHrid)}: this loadout has +${row.saved} saved, and you own no copy of the item now.`
                    : !row.behind
                        ? `${nameOf(row.itemHrid)}: this loadout has +${row.saved} saved, and that is your best copy.`
                        : row.exact
                            ? `${nameOf(row.itemHrid)}: this loadout has +${row.saved} saved and your best copy is +${row.best}. "Use highest enhancement level" is OFF for this loadout, so the game looks for the +${row.saved} exactly. Tick it, or wear the +${row.best} and press Import Current Setup, to use the better copy.`
                            : `${nameOf(row.itemHrid)}: this loadout has +${row.saved} saved and your best copy is +${row.best}. "Use highest enhancement level" is on, so the game equips the +${row.best}. Import Current Setup while wearing it saves the loadout at the new level.`;
                if (badge.title !== title) badge.title = title;
            }
            for (const el of Array.from(document.querySelectorAll(`.${BADGE_CLASS}`))) if (!keep.has(el)) el.remove();
            // For the console report: the icons the Equipment block shows that no saved row was matched to, by sprite id.
            if (section) {
                const matched = new Set(report.rows.filter((r) => r.tile).map((r) => r.item));
                report.unmatchedIcons = Array.from(section.querySelectorAll("svg use")).map((u) => String(u.getAttribute("href") || u.getAttribute("xlink:href") || "").split("/").pop()).filter((id) => !matched.has(id.split("#").pop()));
            }
            // The count beside the Equipment heading, only when something is behind.
            const behind = rows.filter((r) => r.behind);
            const heading = findByText("equipment", "div, span, strong, h1, h2, h3, h4, label", editor);
            report.heading = !!heading;
            if (!behind.length || !heading) { clearNote(null); return report; }
            clearNote(heading);
            const count = `· ${behind.length} saved below your best`;
            if (heading.getAttribute(NOTE_ATTR) !== count) heading.setAttribute(NOTE_ATTR, count);
            const list = `${behind.map((r) => `${nameOf(r.itemHrid)} saved +${r.saved}, best +${r.best}`).join("; ")}. ${shown.useExactEnhancement === true ? "\"Use highest enhancement level\" is OFF for this loadout: the game looks for the saved levels exactly." : "\"Use highest enhancement level\" is on: the game equips your best copies."}`;
            if (heading.getAttribute("title") !== list) { heading.setAttribute("title", list); heading.setAttribute(NOTE_TITLE, "1"); }
            return report;
        }

        // ── The simulator's loadout vs the game's ────────────────────────────────────────────────────────
        const loadoutMap = () => loadouts || {};
        const combatLoadouts = () => Object.entries(loadoutMap()).filter(([, l]) => l && l.actionTypeHrid === "/action_types/combat");
        const expected = () => (state.context && state.context.loadout) || {};
        // A two-handed weapon lives in the game's own "two_hand" location; an export or a catalogue may put it in
        // the main hand. Compare both as the one weapon slot they are.
        const comparisonSlot = (slot) => (String(slot || "").split("/").pop() === "two_hand" ? "/item_locations/main_hand" : String(slot || ""));
        const baseItem = (hrid) => String(hrid || "").replace(/_refined$/, "");
        const isRefined = (hrid) => /_refined$/.test(String(hrid || ""));
        // "<characterId>::<location>::<itemHrid>::<enhancementLevel>" per worn slot.
        function wornMap(loadout) {
            const worn = new Map();
            for (const [slot, value] of Object.entries(loadout && loadout.wearableMap || {})) {
                const parts = String(value || "").split("::");
                if (parts[2]) worn.set(comparisonSlot(slot), { itemHrid: parts[2], level: Number(parts[3]) || 0 });
            }
            return worn;
        }
        const gearKey = (item) => "gear:" + comparisonSlot(item.slot);
        // What the simulator wore that the loadout does not: a different item, a plain copy where it ran the refined
        // one, or a lower enhancement level (a HIGHER level than simulated is fine). Refining and enhancing are
        // upgrades the player may not own yet, so those steps can be skipped.
        function equipmentDiffs(loadout) {
            const worn = wornMap(loadout);
            const out = [];
            for (const item of expected().equipment || []) {
                if (!item || !item.slot || !item.itemHrid || /_tool$/.test(item.slot) || state.skipped.has(gearKey(item))) continue;
                const have = worn.get(comparisonSlot(item.slot)) || null;
                const wantLevel = Math.max(0, Number(item.enhancementLevel) || 0);
                const sameBase = !!have && baseItem(have.itemHrid) === baseItem(item.itemHrid);
                const refinedOk = !isRefined(item.itemHrid) || (have && isRefined(have.itemHrid));
                if (sameBase && refinedOk && have.level >= wantLevel) continue;
                out.push({ slot: item.slot, expectedHrid: item.itemHrid, expectedName: item.name || triggerTitle(iconTail(item.itemHrid)), expectedLevel: wantLevel,
                    actualHrid: have ? have.itemHrid : "", actualLevel: have ? have.level : null, upgradeOnly: sameBase });
            }
            return out;
        }
        const abilityHrids = (loadout) => Array.from(new Set(Object.values(loadout && loadout.abilityMap || {}).filter(Boolean))).sort();
        // The helper's ability step: order-free for the normal slots, the special in the first (the simulator lists
        // the special first, as the game does). Returns the one move to make, or null when the set already matches.
        function abilityStepFor(planOrder, abilityMap, slotNumbers) {
            const slots = planOrder.map((_, k) => (k < slotNumbers.length ? slotNumbers[k] : k + 1));
            const at = (k) => abilityMap[slots[k]] ?? abilityMap[String(slots[k])] ?? null;
            if (planOrder.length && at(0) !== planOrder[0]) return { slot: slots[0], index: 0, wanted: planOrder[0], current: at(0) };
            const normals = slots.map((_, k) => k).filter((k) => k > 0);
            const wantedNormals = new Set(planOrder.slice(1));
            const heldNormals = new Set(normals.map(at).filter(Boolean));
            for (let w = 1; w < planOrder.length; w++) {
                if (heldNormals.has(planOrder[w])) continue;
                const k = normals.find((c) => !wantedNormals.has(at(c)));
                if (k !== undefined) return { slot: slots[k], index: k, wanted: planOrder[w], current: at(k) };
            }
            return null;
        }
        // Food and drinks are compared SLOT BY SLOT, empties included (operator, 2026-09-22: the game works its
        // consumable slots in order, so a coffee in slot 3 with slot 2 empty is not the same loadout as the coffee in
        // slot 2). The first slot that differs is the step: a pick when the simulator's slot holds an item, a removal
        // when it is empty. The simulator's slot list is as long as the game's (the pouch sets both).
        const consumableKey = (kind, index, hrid) => `${kind}:${index}:${hrid || "empty"}`;
        function consumableStep(loadout) {
            for (const kind of ["food", "drinks"]) {
                const entries = expected()[kind] || [];
                const want = entries.map((e) => (typeof e === "string" ? e : (e && e.itemHrid) || ""));
                const have = (kind === "food" ? loadout.foodItemHrids : loadout.drinkItemHrids) || [];
                const n = Math.max(want.length, have.length);
                for (let k = 0; k < n; k++) {
                    const w = want[k] || "", h = have[k] || "";
                    if (w === h) continue;
                    const key = consumableKey(kind, k, w);
                    if (state.skipped.has(key)) continue;
                    if (w) { const entry = entries[k]; return { kind, wanted: w, name: (entry && entry.name) || triggerTitle(iconTail(w)), current: h || null, index: k, key }; }
                    return { kind, remove: h, name: triggerTitle(iconTail(h)), index: k, key };
                }
            }
            return null;
        }
        // One entry per trigger list the simulator ran, abilities and consumables alike. A key the simulator's map
        // does not carry means the game's own defaults (the dialog's Reset Default); null or [] means no conditions
        // (used whenever ready); rows mean exactly those rows.
        function triggerEntries() {
            const x = expected();
            const map = x.abilityTriggers && typeof x.abilityTriggers === "object" ? x.abilityTriggers : {};
            const has = (k) => Object.prototype.hasOwnProperty.call(map, k);
            const out = [];
            for (const a of x.abilities || []) {
                const hrid = a && (a.hrid || a.abilityHrid);
                if (!hrid) continue;
                const raw = has(hrid) ? map[hrid] : undefined;
                out.push({ kind: "ability", hrid, name: a.name || triggerTitle(iconTail(hrid)), mode: raw === undefined ? "default" : (Array.isArray(raw) && raw.length ? "custom" : "empty"), wanted: Array.isArray(raw) ? raw : [] });
            }
            for (const kind of ["food", "drinks"]) for (const e of x[kind] || []) {
                const hrid = typeof e === "string" ? e : e && e.itemHrid;
                if (!hrid) continue;
                const raw = e && e.triggers !== undefined ? e.triggers : (has(hrid) ? map[hrid] : undefined);
                out.push({ kind, hrid, name: (e && e.name) || triggerTitle(iconTail(hrid)), mode: raw === undefined ? "default" : (Array.isArray(raw) && raw.length ? "custom" : "empty"), wanted: Array.isArray(raw) ? raw : [] });
            }
            return out;
        }
        function triggerDiffs(loadout) {
            const held = new Set([...abilityHrids(loadout), ...(loadout.foodItemHrids || []), ...(loadout.drinkItemHrids || [])]);
            const out = [];
            for (const e of triggerEntries()) {
                if (!held.has(e.hrid)) continue;
                const map = e.kind === "ability" ? loadout.abilityCombatTriggersMap : loadout.consumableCombatTriggersMap;
                const onDefault = !(map && typeof map === "object" && Object.prototype.hasOwnProperty.call(map, e.hrid));
                const actual = !onDefault && Array.isArray(map[e.hrid]) ? map[e.hrid] : [];
                let matches;
                if (e.mode === "default") matches = onDefault;
                else if (e.mode === "empty") matches = !onDefault && !canonicalTriggers(actual).length;
                else matches = !onDefault && sameTriggers(actual, e.wanted);
                if (matches) continue;
                out.push({ kind: e.kind, hrid: e.hrid, name: e.name, expected: e.wanted, expectedMode: e.mode,
                    expectedText: e.mode === "default" ? "(the game's default rows)" : describeTriggers(e.wanted),
                    actual, actualText: onDefault ? "(the game's default rows)" : describeTriggers(actual) });
            }
            return out;
        }
        function diffsFor(loadout) {
            const planOrder = (expected().abilities || []).map((a) => a && (a.hrid || a.abilityHrid)).filter(Boolean);
            const abilityMap = (loadout && loadout.abilityMap) || {};
            const slotNumbers = Object.keys(abilityMap).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
            const have = abilityHrids(loadout);
            return {
                equipment: equipmentDiffs(loadout),
                abilityOrder: abilityStepFor(planOrder, abilityMap, slotNumbers),
                unexpectedAbilities: planOrder.length ? have.filter((h) => !planOrder.includes(h)) : [],
                consumable: consumableStep(loadout),
                triggers: triggerDiffs(loadout),
            };
        }
        const isClean = (d) => !d.equipment.length && !d.abilityOrder && !d.unexpectedAbilities.length && !d.consumable && !d.triggers.length;
        const abilityName = (hrid) => {
            const a = (expected().abilities || []).find((x) => x && (x.hrid || x.abilityHrid) === hrid);
            return (a && a.name) || triggerTitle(iconTail(hrid));
        };
        const entryName = (hrid) => { const e = triggerEntries().find((x) => x.hrid === hrid); return e ? e.name : triggerTitle(iconTail(hrid)); };
        // How many of the simulator's slots a loadout already holds: the default choice of loadout to edit.
        function matchScore(loadout) {
            const worn = wornMap(loadout);
            let score = 0;
            for (const item of expected().equipment || []) { const have = item && worn.get(comparisonSlot(item.slot)); if (have && baseItem(have.itemHrid) === baseItem(item.itemHrid)) score++; }
            const abilities = abilityHrids(loadout);
            for (const a of expected().abilities || []) if (a && abilities.includes(a.hrid || a.abilityHrid)) score++;
            return score;
        }
        function defaultTarget() {
            const list = combatLoadouts();
            if (!list.length) return null;
            let best = null, bestScore = -1;
            for (const [id, l] of list) { const s = matchScore(l); if (s > bestScore) { best = id; bestScore = s; } }
            return best;
        }

        // ── Overlay ─────────────────────────────────────────────────────────────────────────────────────
        function ensureOverlay() {
            if (state.panel && state.panel.isConnected) return;
            const box = document.createElement("div");
            box.className = "mwi-party-export-helper-panel";
            box.style.cssText = "position:fixed;z-index:100001;width:360px;max-width:92vw;padding:10px 12px;" +
                "background:rgba(12,16,28,.96);border:2px solid #45c8d8;border-radius:8px;color:#eee;font-size:13px;line-height:1.45;" +
                "box-shadow:0 4px 18px rgba(0,0,0,.5);font-family:inherit;";
            let saved = null;
            try { saved = JSON.parse(localStorage.getItem(HELPER_POSITION_KEY) || "null"); } catch (_e) { saved = null; }
            if (saved && Number.isFinite(saved.left) && Number.isFinite(saved.top)) {
                box.style.left = `${Math.min(Math.max(0, saved.left), innerWidth - 80)}px`;
                box.style.top = `${Math.min(Math.max(0, saved.top), innerHeight - 40)}px`;
            } else {
                box.style.left = "50%"; box.style.top = "50%"; box.style.transform = "translate(-50%, -50%)";
            }
            const title = document.createElement("div");
            title.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;cursor:move;user-select:none;";
            title.title = "Drag to move";
            const strong = document.createElement("strong");
            strong.textContent = "⠿ Simulator loadout helper";
            strong.style.color = "#45c8d8";
            title.addEventListener("pointerdown", (event) => {
                if (event.button !== 0 || (event.target.closest && event.target.closest("button, select"))) return;
                const rect = box.getBoundingClientRect();
                const offsetX = event.clientX - rect.left, offsetY = event.clientY - rect.top;
                box.style.transform = "none";
                const move = (e) => {
                    const left = Math.min(Math.max(0, e.clientX - offsetX), innerWidth - rect.width);
                    const top = Math.min(Math.max(0, e.clientY - offsetY), innerHeight - 40);
                    box.style.left = `${left}px`; box.style.top = `${top}px`;
                };
                const up = () => {
                    document.removeEventListener("pointermove", move, true); document.removeEventListener("pointerup", up, true);
                    document.removeEventListener("pointercancel", up, true);
                    try { localStorage.setItem(HELPER_POSITION_KEY, JSON.stringify({ left: parseFloat(box.style.left), top: parseFloat(box.style.top) })); } catch (_e) { /* private mode */ }
                };
                // Capture phase: the panel stops its own pointer events from propagating (so the game does not close
                // its dialog when the helper is clicked), and a release over the panel would never reach a bubble listener.
                document.addEventListener("pointermove", move, true); document.addEventListener("pointerup", up, true);
                document.addEventListener("pointercancel", up, true);
                try { title.setPointerCapture(event.pointerId); } catch (_e) { /* not supported */ }
                event.preventDefault();
            });
            const stop = document.createElement("button");
            stop.type = "button";
            stop.textContent = "Stop";
            stop.style.cssText = "padding:2px 8px;background:rgba(255,107,107,.15);color:#ffb0b0;border:1px solid rgba(255,107,107,.5);border-radius:4px;cursor:pointer;font-size:11px;";
            stop.addEventListener("click", () => loadoutHelper.stop());
            title.append(strong, stop);
            // Which loadout to edit: the player's choice, defaulting to the one closest to the simulator's.
            const pick = document.createElement("div");
            pick.style.cssText = "display:flex;gap:6px;align-items:center;margin-bottom:6px;font-size:12px;color:#bbb;";
            const pickLabel = document.createElement("span");
            pickLabel.textContent = "Edit:";
            const select = document.createElement("select");
            select.className = "mwi-party-export-helper-target";
            select.style.cssText = "flex:1;min-width:0;padding:2px 4px;background:#1c2a35;color:#eee;border:1px solid rgba(230,239,243,.25);border-radius:4px;font-size:12px;";
            select.addEventListener("change", () => {
                const value = select.value;
                state.skipped.clear(); state.filledFor = ""; state.lastKey = "";
                if (value === "__new__") { state.wantsNew = true; state.targetLoadoutId = null; state.targetName = ""; state.knownLoadoutIds = new Set(Object.keys(loadoutMap())); }
                else { state.wantsNew = false; state.knownLoadoutIds = null; state.targetLoadoutId = value; state.targetName = (loadoutMap()[value] || {}).name || `#${value}`; }
                tick();
            });
            pick.append(pickLabel, select);
            const step = document.createElement("div");
            step.className = "mwi-party-export-helper-step";
            const detail = document.createElement("div");
            detail.className = "mwi-party-export-helper-detail";
            detail.style.cssText = "margin-top:6px;color:#aaa;font-size:11px;";
            const skip = document.createElement("button");
            skip.type = "button";
            skip.className = "mwi-party-export-helper-skip";
            skip.textContent = "Skip this step";
            skip.style.cssText = "display:none;margin-top:6px;padding:3px 8px;background:rgba(230,239,243,.08);color:#ddd;border:1px solid rgba(230,239,243,.3);border-radius:4px;cursor:pointer;font-size:11px;";
            skip.addEventListener("click", () => { if (state.skipOffer) { state.skipped.add(state.skipOffer); state.lastKey = ""; tick(); } });
            box.append(title, pick, step, detail, skip);
            for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "touchstart", "touchend", "keydown", "keyup"]) box.addEventListener(type, (e) => e.stopPropagation());
            document.body.appendChild(box);
            state.panel = box;
            refreshTargetSelect();

            const ring = document.createElement("div");
            ring.className = HILITE_CLASS;
            ring.style.cssText = "position:fixed;z-index:100000;pointer-events:none;border:3px solid #ffd166;border-radius:6px;" +
                "box-shadow:0 0 0 4px rgba(255,209,102,.25),0 0 18px rgba(255,209,102,.6);display:none;transition:all .12s;";
            document.body.appendChild(ring);
            state.box = ring;
            const arrow = document.createElement("div");
            arrow.className = "mwi-party-export-helper-arrow";
            arrow.style.cssText = "position:fixed;z-index:100001;pointer-events:none;display:none;padding:4px 10px;border-radius:14px;" +
                "background:#ffd166;color:#1b1b1b;font-weight:700;font-size:13px;box-shadow:0 0 14px rgba(255,209,102,.8);white-space:nowrap;";
            document.body.appendChild(arrow);
            state.arrow = arrow;
        }
        function refreshTargetSelect() {
            const select = state.panel && state.panel.querySelector(".mwi-party-export-helper-target");
            if (!select) return;
            const list = combatLoadouts();
            const signature = JSON.stringify([list.map(([id, l]) => [id, l.name]), state.wantsNew ? "__new__" : state.targetLoadoutId]);
            if (select.dataset.signature === signature) return;
            select.dataset.signature = signature;
            select.textContent = "";
            for (const [id, l] of list) { const o = document.createElement("option"); o.value = id; o.textContent = l.name || `#${id}`; select.appendChild(o); }
            const fresh = document.createElement("option"); fresh.value = "__new__"; fresh.textContent = "a new loadout…"; select.appendChild(fresh);
            select.value = state.wantsNew ? "__new__" : (state.targetLoadoutId || "__new__");
        }
        function scrollClipper(el) {
            for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
                const cs = getComputedStyle(p);
                if (/(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight + 2) return p;
            }
            return null;
        }
        const NOTHING_TO_OUTLINE = Symbol("nothing to outline");
        function show(stepText, detailText, target = NOTHING_TO_OUTLINE) {
            const wanted = target !== NOTHING_TO_OUTLINE && target !== null && target !== undefined ? target : null;
            const wantedOutline = target !== NOTHING_TO_OUTLINE;
            ensureOverlay();
            refreshTargetSelect();
            const step = state.panel.querySelector(".mwi-party-export-helper-step");
            const detail = state.panel.querySelector(".mwi-party-export-helper-detail");
            step.textContent = stepText;
            const missed = !wantedOutline || (wanted && visible(wanted)) ? "" : languageHelpText()
                || "(Could not find that control on the page to outline it — please report this step.)";
            detail.textContent = (detailText || "") + (missed ? (detailText ? " " : "") + missed : "");
            state.arrow.style.display = "none";
            const refill = state.panel.querySelector(".mwi-party-export-helper-refill");
            if (refill && !triggersDialog()) refill.style.display = "none";
            const skip = state.panel.querySelector(".mwi-party-export-helper-skip");
            if (skip) skip.style.display = state.skipOffer ? "" : "none";
            if (wanted && visible(wanted)) {
                const r = wanted.getBoundingClientRect();
                const clipper = wanted.isSection ? null : scrollClipper(wanted);
                const cr = clipper ? clipper.getBoundingClientRect() : null;
                if (cr && (r.bottom <= cr.top + 4 || r.top >= cr.bottom - 4)) {
                    const below = r.top >= cr.bottom - 4;
                    state.box.style.display = "none";
                    state.arrow.textContent = below ? "▼ scroll down in the list" : "▲ scroll up in the list";
                    Object.assign(state.arrow.style, { display: "block", left: `${cr.left + cr.width / 2 - 90}px`, top: `${below ? cr.bottom - 30 : cr.top + 6}px` });
                    detail.textContent += (detail.textContent ? " " : "") + (below ? "It is further down the list — scroll until it shows." : "It is further up the list — scroll until it shows.");
                } else {
                    Object.assign(state.box.style, { display: "block", left: `${r.left - 4}px`, top: `${r.top - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px` });
                    if (r.bottom < 0 || r.top > innerHeight) wanted.scrollIntoView({ block: "center", behavior: "smooth" });
                }
            } else {
                state.box.style.display = "none";
            }
            const key = stepText + "|" + (wanted ? "t" : "-");
            if (key !== state.lastKey) {
                state.lastKey = key;
                const icons = (section) => section ? Array.from(section.querySelectorAll("svg use")).map((u) => (u.getAttribute("href") || u.getAttribute("xlink:href") || "").split("#").pop()).filter(Boolean).join(",") : "none";
                const editor = editorRoot();
                const seen = !wanted && editor ? ` [equipment icons: ${icons(sectionAfterHeading(editor, "equipment", "abilities"))}] [ability icons: ${icons(sectionAfterHeading(editor, "abilities", "consumables"))}] [consumable icons: ${icons(sectionAfterHeading(editor, "consumables", null))}]` : "";
                console.info(`${LOG} helper: ${stepText}${wanted ? "" : " (no element to highlight)"}${seen}`);
            }
        }
        function hideOverlay() {
            if (state.panel) state.panel.remove();
            if (state.box) state.box.remove();
            if (state.arrow) state.arrow.remove();
            hideVeil();
            state.panel = null; state.box = null; state.arrow = null; state.lastKey = "";
        }

        // ── Combat Triggers dialog fill (local dialog state only; Save stays the player's click) ─────────
        const setter = (proto, el, value) => { const s = Object.getOwnPropertyDescriptor(proto, "value")?.set; if (s) s.call(el, value); else el.value = value; };
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const WAIT_CAP_MS = 4000;
        const WAIT_POLL_MS = 25;
        async function until(ready, cap = WAIT_CAP_MS) {
            const started = performance.now();
            for (;;) {
                let value = null;
                try { value = ready(); } catch (_e) { value = null; }
                const took = performance.now() - started;
                if (value) { state.slowestWait = Math.max(state.slowestWait || 0, took); return value; }
                if (took >= cap) { state.slowestWait = Math.max(state.slowestWait || 0, took); state.timedOut = (state.timedOut || 0) + 1; return null; }
                await wait(WAIT_POLL_MS);
            }
        }
        const visibleOptions = () => Array.from(document.querySelectorAll("[role='listbox'] [role='option'], [role='option']")).filter(visible);
        const isDropdownBox = (el) => {
            if (el.tagName === "SELECT") return true;
            if (!(el instanceof Element) || el.tagName === "INPUT" || el.tagName === "BUTTON") return false;
            const svgs = el.querySelectorAll("svg"); if (svgs.length !== 1) return false;
            const text = textOf(el); if (!text || text.length > 40) return false;
            const r = el.getBoundingClientRect(); return r.height >= 20 && r.height <= 60 && r.width >= 60;
        };
        function dropdownBoxes(dialog) {
            const all = Array.from(dialog.querySelectorAll("select, div, span, button")).filter((el) => visible(el) && isDropdownBox(el));
            const boxes = all.filter((el) => !all.some((other) => other !== el && el.contains(other)));
            return boxes.map((el) => el.tagName === "SELECT" ? el : (el.querySelector("[role='combobox']") || el.querySelector("select") || el));
        }
        function dropdownText(el) { return el.tagName === "SELECT" ? textOf(el.options[el.selectedIndex]) : textOf(el); }
        const optionMatches = (optionText, wanted) => {
            const o = norm(optionText);
            const placeholders = [...labelsFor("selectTargetType"), ...labelsFor("selectCondition")].map(norm);
            if (!o || placeholders.includes(o)) return false;
            return o === wanted || o.endsWith(wanted) || wanted.endsWith(o) || o.startsWith(wanted) || wanted.startsWith(o);
        };
        async function chooseOption(control, wantedText) {
            const wanted = norm(wantedText);
            if (control.tagName === "SELECT") {
                const option = Array.from(control.options).find((o) => norm(o.textContent) === wanted) || Array.from(control.options).find((o) => optionMatches(o.textContent, wanted));
                if (!option) return false;
                setter(pageWindow.HTMLSelectElement.prototype, control, option.value);
                control.dispatchEvent(new pageWindow.Event("change", { bubbles: true }));
                await until(() => !control.isConnected || control.value === option.value);
                return true;
            }
            const mouse = (el, type) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: pageWindow, button: 0, buttons: type === "mousedown" ? 1 : 0 }));
            mouse(control, "mousedown");
            let options = (await until(() => { const list = visibleOptions(); return list.length ? list : null; }, 2500)) || [];
            if (!options.length) {
                mouse(control, "mouseup"); control.click();
                options = (await until(() => { const list = visibleOptions(); return list.length ? list : null; }, 2500)) || [];
            }
            const option = options.find((o) => norm(textOf(o)) === wanted) || options.find((o) => optionMatches(textOf(o), wanted)) || null;
            if (!option) {
                console.warn(`${LOG} helper: no option "${wantedText}" in the opened list; options: ${options.map(textOf).slice(0, 40).join(", ") || "none opened"}`);
                document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
                await until(() => !visibleOptions().length, 1000);
                return false;
            }
            mouse(option, "mousedown"); mouse(option, "mouseup"); option.click();
            await until(() => !visibleOptions().length && (!control.isConnected || optionMatches(dropdownText(control), wanted)));
            return true;
        }
        function setNumber(input, value) {
            setter(pageWindow.HTMLInputElement.prototype, input, String(value));
            input.dispatchEvent(new pageWindow.Event("input", { bubbles: true }));
            input.dispatchEvent(new pageWindow.Event("change", { bubbles: true }));
        }
        function dialogRows(dialog) {
            const boxes = dropdownBoxes(dialog);
            const inputs = Array.from(dialog.querySelectorAll("input[type='number']")).filter((el) => visible(el) && !boxes.some((b) => b.contains(el)));
            const controls = [...boxes, ...inputs].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) ? -1 : 1);
            const rows = []; let row = null;
            for (const c of controls) {
                if (c.tagName === "INPUT") { if (row) row.input = c; continue; }
                if (!row || row.selects.length >= 3 || row.input) { row = { selects: [], input: null }; rows.push(row); }
                row.selects.push(c);
            }
            return rows;
        }
        const DIALOG_CONDITION_LABELS = { lowest_hp_percentage: "Lowest HP %", number_of_active_units: "# of Active Units", number_of_dead_units: "# of Dead Units" };
        function triggerParts(trigger) {
            const dep = TRIGGER_DEPENDENCY_NAMES[shortTriggerHrid(trigger.dependencyHrid)] || triggerTitle(shortTriggerHrid(trigger.dependencyHrid));
            const condKey = shortTriggerHrid(trigger.conditionHrid);
            const cond = DIALOG_CONDITION_LABELS[condKey] || triggerTitle(condKey);
            const cmp = TRIGGER_COMPARATOR_NAMES[shortTriggerHrid(trigger.comparatorHrid)] || triggerTitle(shortTriggerHrid(trigger.comparatorHrid));
            const needsValue = /<=|>=/.test(cmp);
            return { dep, cond, cmp, needsValue, value: Number(trigger.value) || 0 };
        }
        const trashButtons = (dialog) => {
            const boxes = dropdownBoxes(dialog);
            const all = Array.from(dialog.querySelectorAll("button, div, span")).filter((el) => {
                if (!visible(el) || norm(textOf(el)) || el.querySelectorAll("svg, img").length !== 1) return false;
                if (boxes.some((b) => b.contains(el) || el.contains(b))) return false;
                const r = el.getBoundingClientRect(); return r.width >= 14 && r.width <= 48 && r.height >= 14 && r.height <= 48;
            });
            return all.filter((el) => !all.some((other) => other !== el && el.contains(other)));
        };
        function offerRefill(dialog, wanted, mode = "custom") {
            if (!state.panel) return;
            let button = state.panel.querySelector(".mwi-party-export-helper-refill");
            if (!button) {
                button = document.createElement("button");
                button.type = "button";
                button.className = "mwi-party-export-helper-refill";
                button.textContent = "Fill the rows again";
                button.style.cssText = "margin-top:6px;padding:3px 8px;background:rgba(255,209,102,.15);color:#ffd166;border:1px solid rgba(255,209,102,.5);border-radius:4px;cursor:pointer;font-size:11px;";
                state.panel.appendChild(button);
            }
            button.onclick = () => { if (!state.filling) fillTriggers(dialog, wanted, mode).then(() => { state.lastKey = ""; }); };
            button.style.display = "";
        }
        function showVeil(dialogOf, text) {
            let veil = state.veil;
            if (!veil || !veil.isConnected) {
                veil = document.createElement("div");
                veil.className = "mwi-party-export-helper-veil";
                veil.style.cssText = "position:fixed;z-index:100002;display:flex;align-items:center;justify-content:center;text-align:center;padding:12px;" +
                    "background:rgba(12,16,28,.78);color:#ffd166;font-weight:700;font-size:14px;border-radius:8px;border:2px solid #ffd166;box-shadow:0 0 18px rgba(255,209,102,.5);";
                document.body.appendChild(veil);
                state.veil = veil;
            }
            veil.textContent = text;
            const place = () => { const d = dialogOf(); if (!d || !d.isConnected) { veil.style.display = "none"; return; } const r = d.getBoundingClientRect(); Object.assign(veil.style, { display: "flex", left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` }); };
            place();
            if (state.veilTimer) clearInterval(state.veilTimer);
            state.veilTimer = setInterval(place, 150);
        }
        function hideVeil() {
            if (state.veilTimer) clearInterval(state.veilTimer);
            state.veilTimer = null;
            if (state.veil) state.veil.remove();
            state.veil = null;
        }
        // Clear the dialog completely, then build the simulator's rows from scratch. "empty" leaves it cleared (the
        // game uses the ability or item whenever it is ready); "default" presses Reset Default. Nothing is saved
        // unless the player clicks Save.
        async function fillTriggers(openedDialog, wanted, mode = "custom") {
            if (state.filling) return state.filling;
            showVeil(() => triggersDialog() || openedDialog, "Filling in the simulator's triggers — please wait…");
            state.slowestWait = 0; state.timedOut = 0;
            state.filling = (async () => {
                const missing = [];
                const D = () => { const d = triggersDialog(); if (!d) throw new Error("the Combat Triggers dialog closed during the fill"); return d; };
                const dialog = new Proxy({}, { get: (_t, prop) => { const d = D(); const v = d[prop]; return typeof v === "function" ? v.bind(d) : v; } });
                const describe = () => `${dialogRows(dialog).length} row(s) [${dialogRows(dialog).map((r) => r.selects.map(dropdownText).join("/") + (r.input ? "/" + r.input.value : "")).join(" | ")}], ${trashButtons(dialog).length} trash button(s), buttons: ${Array.from(dialog.querySelectorAll("button")).filter(visible).map(textOf).filter(Boolean).join(", ")}`;
                console.info(`${LOG} helper: filling ${wanted.length} trigger row(s) (${mode}); dialog before: ${describe()}`);
                const report = (missing) => {
                    const timing = `slowest wait ${Math.round(state.slowestWait || 0)} ms${state.timedOut ? `, ${state.timedOut} wait(s) timed out` : ""}`;
                    if (missing.length) console.warn(`${LOG} helper: could not fill the Combat Triggers dialog — ${missing.join(", ")}; set the rest by hand (${timing}). Dialog after: ${describe()}. Markup: ${markup()}`);
                    else console.info(`${LOG} helper: dialog after: ${describe()} (${timing})`);
                    return missing;
                };
                const markup = () => { try { const html = D().outerHTML.replace(/\s+/g, " "); const at = html.indexOf("Activate when"); return html.slice(Math.max(0, at - 200), Math.max(0, at - 200) + 2500); } catch (_e) { return "(unavailable)"; } };
                const removeRow = async (button) => { const before = dialogRows(dialog).length; button.click(); return !!(await until(() => dialogRows(dialog).length < before || !D().isConnected, 2500)); };
                const last = () => { const rows = dialogRows(dialog); return rows[rows.length - 1] || null; };
                const addRow = async () => {
                    const add = findByText("addCondition", "button", dialog);
                    if (!add || add.disabled || add.getAttribute("aria-disabled") === "true") return false;
                    const before = dialogRows(dialog).length; add.click();
                    return !!(await until(() => dialogRows(dialog).length > before, 2500));
                };
                for (let guard = 0; guard < 24; guard++) {
                    const trash = trashButtons(dialog);
                    if (!trash.length) break;
                    if (!(await removeRow(trash[trash.length - 1]))) break;
                }
                const leftOver = dialogRows(dialog).length;
                if (leftOver) { missing.push(`${leftOver} row(s) could not be removed`); return report(missing); }
                if (mode === "default") {
                    const reset = findByText("resetDefault", "button", dialog);
                    if (reset && !reset.disabled && reset.getAttribute("aria-disabled") !== "true") {
                        const before = dialogRows(dialog).length; reset.click();
                        await until(() => dialogRows(dialog).length > before, 2500);
                        return report(missing);
                    }
                    missing.push('"Reset Default" was not found');
                    return report(missing);
                }
                if (!wanted.length) return report(missing);
                for (let i = 0; i < wanted.length; i++) {
                    const parts = triggerParts(wanted[i]);
                    if (!(await addRow())) { missing.push(`row ${i + 1}: "+ Condition" did not add a row`); break; }
                    let row = last();
                    if (!row || !row.selects[0]) { missing.push(`row ${i + 1} did not appear`); break; }
                    if (!(await chooseOption(row.selects[0], parts.dep))) { missing.push(`row ${i + 1} target type "${parts.dep}"`); continue; }
                    row = await until(() => { const r = last(); return r && r.selects[1] ? r : null; });
                    if (!row || !(await chooseOption(row.selects[1], parts.cond))) { missing.push(`row ${i + 1} condition "${parts.cond}"`); continue; }
                    row = await until(() => { const r = last(); return r && r.selects[2] ? r : null; });
                    if (!row || !(await chooseOption(row.selects[2], parts.cmp))) { missing.push(`row ${i + 1} comparator "${parts.cmp}"`); continue; }
                    if (parts.needsValue) {
                        row = await until(() => { const r = last(); return r && r.input ? r : null; });
                        if (!row) { missing.push(`row ${i + 1} value ${parts.value}`); continue; }
                        setNumber(row.input, parts.value);
                        await until(() => { const r = last(); return r && r.input && Number(r.input.value) === Number(parts.value); }, 1500);
                    }
                }
                return report(missing);
            })();
            try { return await state.filling; }
            catch (error) { console.warn(`${LOG} helper: fill stopped — ${error && error.message ? error.message : error}`); return [String(error && error.message || error)]; }
            finally { state.filling = null; hideVeil(); }
        }

        // ── The one instruction that applies now ─────────────────────────────────────────────────────────
        // The small control directly BELOW a tile (same column, within 40 px of its bottom edge): the trigger gear.
        function gearUnder(tile) {
            if (!tile) return null;
            const tr = tile.getBoundingClientRect(), cx = tr.left + tr.width / 2;
            const candidates = Array.from(document.querySelectorAll("svg, button, img, span, div")).filter((g) => g !== tile && !tile.contains(g) && !g.contains(tile) && visible(g) && !(state.panel && state.panel.contains(g)));
            let best = null, bestArea = Infinity;
            for (const g of candidates) {
                const r = g.getBoundingClientRect();
                if (r.width < 8 || r.height < 8 || r.width > 48 || r.height > 48) continue;
                if (r.top < tr.bottom - 2 || r.top > tr.bottom + 40) continue;
                if (cx < r.left - 12 || cx > r.right + 12) continue;
                const area = r.width * r.height;
                if (area < bestArea) { best = g; bestArea = area; }
            }
            return best;
        }
        function tick() {
            if (!state.active) return;
            missingLabels.clear();
            state.skipOffer = null;
            const map = loadoutMap();
            // Adopt a loadout the player just created (Create Loadout adds an id we had not seen).
            if (!state.targetLoadoutId && state.knownLoadoutIds) {
                const fresh = Object.keys(map).find((id) => !state.knownLoadoutIds.has(id) && map[id] && map[id].actionTypeHrid === "/action_types/combat");
                if (fresh) { state.targetLoadoutId = fresh; state.targetName = map[fresh].name || `#${fresh}`; state.wantsNew = false; state.knownLoadoutIds = null; }
            }
            if (state.targetLoadoutId && !map[state.targetLoadoutId]) { state.targetLoadoutId = null; state.targetName = ""; }
            if (!state.targetLoadoutId && !state.wantsNew && !state.knownLoadoutIds) { const t = defaultTarget(); if (t) { state.targetLoadoutId = t; state.targetName = map[t].name || `#${t}`; } }
            const target = state.targetLoadoutId ? map[state.targetLoadoutId] : null;
            const targetName = target ? (target.name || `#${state.targetLoadoutId}`) : "";
            if (target) state.targetName = targetName;

            if (!loadouts) { show("Waiting for the game to send your loadouts…", "They arrive with the login message; reload the game with this script on if this stays."); return; }

            // Done?
            if (target && isClean(diffsFor(target))) {
                show(`Done: “${targetName}” matches the simulator's loadout.`, "Equip Loadout puts it on when you want to fight with it. Skipped steps are not checked.");
                setTimeout(() => { if (state.active && target && isClean(diffsFor(target))) loadoutHelper.stop(); }, 8000);
                return;
            }

            // Combat Triggers dialog open: fill it, then point at Save.
            const dialog = triggersDialog();
            if (!dialog) state.filledFor = "";
            if (dialog && target) {
                const d = diffsFor(target);
                const forHrid = state.lastGearAbility && d.triggers.find((x) => x.hrid === state.lastGearAbility) ? state.lastGearAbility : (d.triggers[0] && d.triggers[0].hrid);
                const diff = d.triggers.find((x) => x.hrid === forHrid);
                if (!diff) { show("This dialog's triggers already match the simulator.", "Close it (or click Save) and continue.", findByText("save", "button", dialog)); return; }
                const mode = diff.expectedMode || ((diff.expected && diff.expected.length) ? "custom" : "empty");
                const fillKey = `${state.targetLoadoutId}|${forHrid}|${mode}|${JSON.stringify(diff.expected)}`;
                if (state.filledFor !== fillKey && !state.filling) {
                    state.filledFor = fillKey;
                    show(`Filling the trigger rows for ${entryName(forHrid)}…`, "", dialog);
                    fillTriggers(dialog, diff.expected || [], mode).then((missing) => { state.lastFillMissing = missing || []; state.lastKey = ""; });
                    return;
                }
                if (state.filling) return;
                const failed = Array.isArray(state.lastFillMissing) && state.lastFillMissing.length;
                show(failed ? `${entryName(forHrid)}: the helper could not fill this dialog — set it to “${diff.expectedText}” by hand, then click Save.`
                            : mode === "empty" ? `${entryName(forHrid)}: the simulator ran it with no conditions — check the dialog has no rows, then click Save.`
                                : mode === "default" ? `${entryName(forHrid)}: the simulator ran it on the game's defaults — check the rows, then click Save.`
                                    : `${entryName(forHrid)}: check the rows read “${diff.expectedText}”, then click Save.`,
                    failed ? `Nothing was changed: ${state.lastFillMissing.join("; ")}. The console line beginning "could not fill" has the detail.` :
                    mode === "empty" ? "With no rows the game uses it as soon as it is ready, which is what the simulator ran."
                        : mode === "default" ? "These are the game's own default rows (the dialog's Reset Default), which is what the simulator ran."
                            : "The helper filled the rows; the game only keeps them when you click Save.", findByText("save", "button", dialog));
                offerRefill(dialog, diff.expected || [], mode);
                return;
            }

            // Editor open for the target loadout: equipment, then abilities, then food and drinks, then triggers.
            const editor = editorRoot();
            if (editor && target && editorShows(editor, targetName)) {
                const d = diffsFor(target);
                const equipGrid = sectionAfterHeading(editor, "equipment", "abilities");
                const abilityGrid = sectionAfterHeading(editor, "abilities", "consumables");
                const consumableGrid = sectionAfterHeading(editor, "consumables", null);
                const tileOf = (el) => { const r = el.getBoundingClientRect(); return (r.width >= 48 && r.height >= 48) ? el : (el.parentElement || el); };
                const SLOT_CLASS = '[class*="AbilitySlot_"]';
                const slotColumns = () => {
                    if (!abilityGrid) return [];
                    let els = abilityGrid.isSection ? abilityGrid.elements.slice() : [abilityGrid];
                    const holds = (el) => !!(el && el.matches && (el.matches(SLOT_CLASS) || el.querySelector(SLOT_CLASS)));
                    if (els.length === 1 && els[0].querySelectorAll(SLOT_CLASS).length >= 2) els = Array.from(els[0].children);
                    const tileIn = (slot) => {
                        const r = slot.getBoundingClientRect();
                        const kids = Array.from(slot.children).filter((k) => visible(k) && k.getBoundingClientRect().top < r.top + 8);
                        let best = null, area = 0;
                        for (const k of kids) { const kr = k.getBoundingClientRect(); if (kr.width * kr.height > area) { best = k; area = kr.width * kr.height; } }
                        return best && area >= 400 ? best : slot;
                    };
                    return els.filter((el) => visible(el) && holds(el))
                        .map((el) => { const slot = el.matches(SLOT_CLASS) ? el : el.querySelector(SLOT_CLASS); return slot && visible(slot) ? tileIn(slot) : el; });
                };
                const slotTiles = () => {
                    if (!abilityGrid) return [];
                    const cols = slotColumns();
                    if (cols.length >= 2) return cols;
                    const filled = Array.from(abilityGrid.querySelectorAll("svg use")).map((u) => u.closest("button, [class*='tile'], [class*='Tile'], div") || u.closest("svg"));
                    const byClass = Array.from(abilityGrid.querySelectorAll('[class*="AbilitySlot_abilitySlot__"], [class*="AbilitySlot_emptySlot__"]')).map(tileOf);
                    const screenOrder = (list) => list.sort((a, b) => { const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(); return (ra.top - rb.top > 20) ? 1 : (rb.top - ra.top > 20) ? -1 : ra.left - rb.left; });
                    const outermost = (list) => list.filter((el, i) => el && !list.some((other, j) => j !== i && other !== el && other.contains(el)));
                    const bigEnough = (el) => { const r = el.getBoundingClientRect(); return r.width >= 48 && r.height >= 48; };
                    if (byClass.length >= 2) return screenOrder(outermost([...new Set(byClass)]).filter(bigEnough));
                    const empty = Array.from(abilityGrid.querySelectorAll("div, span, p")).filter((el) => visible(el) && /^(special )?ability$/.test(norm(textOf(el)).replace("specialability", "special ability"))).map(tileOf);
                    const all = outermost([...new Set([...filled, ...empty])].filter(Boolean)).filter(bigEnough);
                    return screenOrder(all);
                };
                // A picker popup is open when the wanted icon is visible somewhere OUTSIDE the editor's own grids and
                // outside this script's own panels. Then the one instruction is "pick this", outlined.
                const inPicker = (hrid, level) => {
                    const tail = iconTail(hrid); if (!tail) return null;
                    const uses = Array.from(document.querySelectorAll("svg use")).filter((u) => (u.getAttribute("href") || u.getAttribute("xlink:href") || "").endsWith("#" + tail) && visible(u.closest("svg")));
                    // Not this script's own panels, not the guild page, and not the My Party tab's own food and
                    // ability strip (`Party_consumablesAndAbilitiesContainer`), which shows the same icons beside the
                    // character panel and was read as an open picker (operator's dump, 2026-09-22).
                    const foreign = (u) => u.closest("#mwi-party-export, .mwi-party-export-helper-panel, [class*='GuildPanel'], [class*='Party_']");
                    const outside = uses.filter((u) => !foreign(u) && !(equipGrid && equipGrid.contains(u)) && !(abilityGrid && abilityGrid.contains(u)) && !(consumableGrid && consumableGrid.contains(u)));
                    if (!outside.length) return null;
                    const entryOf = (u) => u.closest("button, [class*='tile'], [class*='Tile'], [class*='item'], [class*='Item'], div") || u.closest("svg");
                    // An item owned at several enhancement levels is listed once per level, every entry with the same
                    // icon: the game builds one `ItemSelector_itemContainer__` per item+level (the one in the slot
                    // left out), each holding the Item component's "+N" badge (`Item_enhancementLevel__`; a +0 has
                    // none). Kim, 2026-10-30: the first entry was her +12 spear while the plan wanted the +14, so the
                    // helper told her to pick the +12. Prefer the entry whose badge says the wanted level, then the
                    // lowest level above it, then the first entry (an ability picker has no badges and no level).
                    const badgeLevel = (u) => {
                        const entry = u.closest('[class*="ItemSelector_itemContainer__"], [class*="Item_itemContainer__"]') || entryOf(u);
                        const badge = entry && Array.from(entry.querySelectorAll('[class*="Item_enhancementLevel__"]')).map((b) => textOf(b)).find((t) => /^\+\d+$/.test(t));
                        return badge ? Number(badge.slice(1)) : 0;
                    };
                    const want = Math.max(0, Number(level) || 0);
                    const ranked = outside.map((u) => ({ u, have: badgeLevel(u) }));
                    const chosen = ranked.find((r) => r.have === want) || ranked.filter((r) => r.have > want).sort((a, b) => a.have - b.have)[0] || ranked[0];
                    return entryOf(chosen.u);
                };
                // The Remove entry of an open picker (operator's dump, 2026-09-22): the picker is a MUI popper holding
                // `ItemSelector_menu__` > `ItemSelector_itemList__`, whose first child is `ItemSelector_removeButton__`
                // followed by the OTHER owned items -- the item in the slot is not listed, so it cannot be found by
                // its icon. The class prefixes are the game's own English source names and do not translate; the
                // shape fallback is any visible popper laying out two or more tile-sized boxes, Remove being the one
                // without an icon. Never a label match.
                const isTile = (el) => { const r = el.getBoundingClientRect(); return r.width >= 40 && r.height >= 40 && r.width <= 140 && r.height <= 140; };
                const ours = (el) => !!el.closest("#mwi-party-export, .mwi-party-export-helper-panel");
                const removeEntry = () => {
                    const byClass = Array.from(document.querySelectorAll('[class*="_removeButton__"]')).find((el) => visible(el) && !ours(el));
                    if (byClass) return byClass;
                    for (const menu of Array.from(document.querySelectorAll('[class*="_itemList__"], [class*="_menu__"], .MuiPopper-root, [role="tooltip"]'))) {
                        if (!visible(menu) || ours(menu)) continue;
                        for (const box of [menu, ...Array.from(menu.querySelectorAll("div"))]) {
                            const kids = Array.from(box.children).filter((k) => visible(k) && isTile(k));
                            if (kids.length < 2) continue;
                            const blank = kids.find((k) => !k.querySelector("svg use, img"));
                            if (blank) return blank;
                        }
                    }
                    return null;
                };
                if (d.equipment.length) {
                    const diff = d.equipment[0];
                    state.skipOffer = gearKey(diff);
                    const enh = diff.expectedLevel ? ` +${diff.expectedLevel}` : "";
                    const slotName = triggerTitle(iconTail(diff.slot));
                    const pick = inPicker(diff.expectedHrid, diff.expectedLevel);
                    if (pick) { show(`Pick ${diff.expectedName}${enh}.`, "Clicking it replaces what the slot holds in one step (the game saves it).", pick); return; }
                    const worn = diff.actualHrid ? tileWithIcon(equipGrid || editor, diff.actualHrid) : null;
                    let emptyTile = null;
                    if (!worn && equipGrid) {
                        const label = findByText(slotName, "div, span, p", equipGrid);
                        if (label) { const r = label.getBoundingClientRect(); emptyTile = (r.width >= 48 && r.height >= 48) ? label : (label.parentElement || label); }
                    }
                    if (diff.upgradeOnly) {
                        const have = `${diff.actualHrid && isRefined(diff.actualHrid) && !isRefined(diff.expectedHrid) ? "" : ""}+${diff.actualLevel || 0}`;
                        show(`${slotName}: the simulator ran ${diff.expectedName}${enh}; this loadout has it at ${have}${isRefined(diff.expectedHrid) && !isRefined(diff.actualHrid) ? " (not refined)" : ""}.`,
                            "If you own the better copy, click the slot and pick it from the list. Otherwise skip this step — the simulator's numbers assumed the upgrade.", worn || emptyTile || equipGrid);
                        return;
                    }
                    show(`${slotName}: click the highlighted slot, then pick ${diff.expectedName}${enh} from the list.`,
                        `No need to remove the current item first — picking the new one replaces it.${diff.actualHrid ? ` Now: ${triggerTitle(iconTail(diff.actualHrid))} +${diff.actualLevel || 0}.` : ""} Skip if you do not own it.`, worn || emptyTile || equipGrid);
                    return;
                }
                if (d.abilityOrder) {
                    const { slot, index, wanted, current } = d.abilityOrder;
                    const pick = inPicker(wanted);
                    if (pick) { show(`Pick ${abilityName(wanted)}.`, "It goes into the slot you opened; the helper then checks the next one.", pick); return; }
                    const tiles = slotTiles();
                    const dump = JSON.stringify({ index, slot, tiles: tiles.map((t) => { const r = t.getBoundingClientRect();
                        return { tag: t.tagName, cls: String(t.className || "").slice(0, 70), text: textOf(t).slice(0, 24), x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; }) });
                    if (state.lastTileDump !== dump) { state.lastTileDump = dump; console.info(LOG + " helper: ability slots " + dump); }
                    const where = index === 0 ? "the first ability slot (the special)" : `ability slot ${slot}`;
                    const now = current ? ` (now ${abilityName(current)})` : " (empty)";
                    show(`Abilities: click ${where}${now}, then pick ${abilityName(wanted)} from the list.`,
                        index === 0 ? "The special goes in the first slot; picking it replaces what is there."
                                    : "No need to remove anything first — picking it replaces what is in that slot. The order of your other abilities is up to you.",
                        tiles[index] || (current ? tileWithIcon(abilityGrid || editor, current) : null) || abilityGrid);
                    return;
                }
                if (d.unexpectedAbilities.length) {
                    const extra = d.unexpectedAbilities[0];
                    const entry = removeEntry();
                    if (entry) { show(`Choose Remove to take ${abilityName(extra)} out of the slot.`, "The game saves the slot as empty.", entry); return; }
                    show(`Remove ${abilityName(extra)}: click it, then choose Remove.`, `The simulator did not run ${abilityName(extra)} on this character.`, tileWithIcon(abilityGrid || editor, extra) || abilityGrid);
                    return;
                }
                // The consumable slot tiles in DOM order: the food slots, then the drink slots (measured 2026-09-22:
                // one `ConsumableSlot_consumableSlotContainer__` per slot). Slot k of a kind is the k-th of its group.
                const consumableTile = (kind, index) => {
                    if (!consumableGrid) return null;
                    // The "Consumables" heading and the six slots share one container (`LoadoutsPanel_consumables__`,
                    // dump 2026-09-22), so the section wrapper IS the slot elements: match them as well as their
                    // descendants (querySelectorAll on a wrapper never returns the wrapped elements themselves).
                    const SLOT = '[class*="ConsumableSlot_consumableSlotContainer__"]';
                    const roots = consumableGrid.isSection ? consumableGrid.elements : [consumableGrid];
                    const all = roots.flatMap((e) => [e.matches && e.matches(SLOT) ? e : null, ...Array.from(e.querySelectorAll(SLOT))]).filter((e) => e && visible(e));
                    const outer = all.filter((el) => !all.some((o) => o !== el && o.contains(el)));
                    const foodCount = (target.foodItemHrids || []).length || 3;
                    const tile = outer[kind === "food" ? index : foodCount + index] || null;
                    if (!tile) return null;
                    const box = tile.querySelector('[class*="ItemSelector_itemSelector__"]');
                    return box && visible(box) ? box : tile;
                };
                if (d.consumable && d.consumable.remove) {
                    const c = d.consumable;
                    state.skipOffer = c.key;
                    const entry = removeEntry();
                    if (entry) { show(`Choose Remove to empty the slot.`, `The simulator left ${c.kind === "food" ? "food" : "drink"} slot ${c.index + 1} empty.`, entry); return; }
                    show(`Remove ${c.name} from ${c.kind === "food" ? "food" : "drink"} slot ${c.index + 1}: click it, then choose Remove.`, "The simulator left that slot empty; the game uses these slots in order.", consumableTile(c.kind, c.index) || tileWithIcon(consumableGrid || editor, c.remove) || consumableGrid || editor);
                    return;
                }
                if (d.consumable) {
                    const c = d.consumable;
                    state.skipOffer = c.key;
                    const pick = inPicker(c.wanted);
                    if (pick) { show(`Pick ${c.name}.`, "It goes into the slot you opened; the helper then checks the next one.", pick); return; }
                    // What the Consumables section looks like, once, so a wrong outline can be read off the real DOM:
                    // this section was not part of the trial helper and its slots have not been measured yet.
                    if (consumableGrid) {
                        const els = consumableGrid.isSection ? consumableGrid.elements : [consumableGrid];
                        const dump = els.map((e) => e.outerHTML.replace(/\s+/g, " ").slice(0, 1200)).join(" || ").slice(0, 4000);
                        if (state.lastConsumableDump !== dump) { state.lastConsumableDump = dump; console.info(`${LOG} helper: consumables section markup ${dump}`); }
                    }
                    const kindWord = c.kind === "food" ? "food" : "drink";
                    const slotTile = consumableTile(c.kind, c.index) || (c.current ? tileWithIcon(consumableGrid || editor, c.current) : null);
                    show(`${c.kind === "food" ? "Food" : "Drinks"}: click ${kindWord} slot ${c.index + 1}${c.current ? ` (now ${triggerTitle(iconTail(c.current))})` : " (empty)"}, then pick ${c.name} from the list.`,
                        "Picking it replaces what the slot holds; the game uses these slots in order. Skip if you do not have it.", slotTile || consumableGrid || editor);
                    return;
                }
                if (d.triggers.length) {
                    const diff = d.triggers[0];
                    const grid = diff.kind === "ability" ? abilityGrid : consumableGrid;
                    const tile = tileWithIcon(grid || editor, diff.hrid);
                    show(`${diff.name}: click the gear under it to open its Combat Triggers.`,
                        `The helper will fill in “${diff.expectedText}” (now: ${diff.actualText}); you check it and click Save.`, gearUnder(tile) || tile || grid);
                    return;
                }
                show(`“${targetName}” matches the simulator's loadout.`, "");
                return;
            }

            // Loadouts list: open the target, or create one.
            if (listScreen() && !editor) {
                if (target) {
                    const row = findByText(targetName, "div, span, li, button");
                    show(`Click your “${targetName}” loadout to open it.`, "Or choose another loadout to edit in the box above.", row ? (row.closest("li") || row.parentElement) : null);
                    return;
                }
                const label = findByText("newLoadout", "div, span, label");
                const dropdown = label && (label.parentElement.querySelector("select") || Array.from(label.parentElement.querySelectorAll("[role='button'], div, span")).find((el) => el !== label && visible(el) && /^(All Skills|Combat|Milking|Foraging|Woodcutting|Cheesesmithing|Crafting|Tailoring|Cooking|Brewing|Alchemy|Enhancing)$/.test(textOf(el))));
                const current = dropdown ? textOf(dropdown) : "";
                if (norm(current) !== "combat") {
                    const combatOption = Array.from(document.querySelectorAll("[role='option'], [role='listbox'] li, li")).filter(visible).find((el) => labelsFor("combat").map(norm).includes(norm(textOf(el))));
                    if (combatOption) { show("Choose Combat.", "", combatOption); return; }
                    show("Set the New Loadout type to Combat.", "Open the dropdown next to “New Loadout” and choose Combat.", dropdown || label);
                    return;
                }
                if (!state.knownLoadoutIds) state.knownLoadoutIds = new Set(Object.keys(map));
                show("Click Create Loadout.", "The game creates it and opens it; the helper then edits the new one. Name it after the zone if you like (Edit next to its name).", listScreen());
                return;
            }

            // Editor open, but for another loadout.
            if (editor && target) {
                show(`This is not “${targetName}”. Click View All Loadouts, then open “${targetName}”.`, "Or choose this loadout in the box above to edit it instead.", editorAnchor());
                return;
            }
            if (editor && !target) {
                if (state.knownLoadoutIds) { show("Waiting for the game to register the new loadout…", "If this stays, click View All Loadouts and try again."); return; }
                show("Click View All Loadouts, then create a new Combat loadout.", "", editorAnchor());
                return;
            }

            // Anywhere else: go to the Loadouts screen.
            show("Open your Loadouts screen.", "Character panel → Loadouts tab.", loadoutsTab());
        }

        function onDocumentClick(event) {
            if (!state.active) return;
            // Remember whose gear was clicked, so the dialog that opens is filled for the right ability or item.
            const editor = editorRoot();
            if (!editor || !editor.contains(event.target)) return;
            const cell = event.target.closest && event.target.closest("div");
            const use = cell && (cell.querySelector("svg use") || (cell.parentElement && cell.parentElement.querySelector("svg use")));
            const href = use ? (use.getAttribute("href") || use.getAttribute("xlink:href") || "") : "";
            const tail = href.split("#").pop();
            const hit = triggerEntries().map((e) => e.hrid).find((h) => h && iconTail(h) === tail);
            if (hit) state.lastGearAbility = hit;
        }

        return {
            isActive: () => state.active,
            start(entry) {
                if (!entry || !entry.loadout) return;
                this.stop();
                state.active = true;
                state.context = entry;
                state.targetLoadoutId = null; state.targetName = ""; state.knownLoadoutIds = null; state.wantsNew = false;
                state.lastGearAbility = null; state.filledFor = ""; state.skipped = new Set(); state.lastKey = "";
                document.addEventListener("click", onDocumentClick, true);
                state.timer = setInterval(tick, TICK_MS);
                tick();
                console.info(`${LOG} helper: started for ${entry.name} (sent ${entry.at || "?"})`);
            },
            stop() {
                const was = state.active;
                state.active = false;
                if (state.timer) clearInterval(state.timer);
                state.timer = null;
                document.removeEventListener("click", onDocumentClick, true);
                hideOverlay();
                if (was) renderSim();
            },
            refresh() { if (state.active) tick(); },
            savedLevels: annotateSavedLevels,
            diffs() { const t = state.targetLoadoutId ? loadoutMap()[state.targetLoadoutId] : null; return t ? diffsFor(t) : null; },
            // The comparison alone, for a test: the simulator's entry against one of the game's loadout objects.
            diffsAgainst(entry, loadout) { const before = state.context; state.context = entry; try { return diffsFor(loadout); } finally { state.context = before; } },
        };
    })();

    // ---- talisman advice (operator, 2026-11-25) ---------------------------------------------------------
    // The simulator sends talisman weights, and optionally one crafting plan, through #zone-talisman-to-game, as it sends
    // a loadout. They are kept in this script's storage. In the game they are handed to Metz Dungeon Stats, which draws
    // the advice when it is installed (it marks the page data-mds-talisman and leads), and drawn here in the talisman
    // window when it is not. The rules are the simulator's own, copied in below by scripts/sync-talisman-planner.mjs.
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
        // By its id, off the game's component that draws the window or the hover (operator, 2026-12-30: "the scripts should be
        // tracking talismans by ID"): two talismans with the same lines are two talismans. By its lines only when the id
        // cannot be read, or the drawing still shows other lines than the talisman now has.
        function findTalisman(rows, pendingRows, el) {
            const same = (mods, rs) => Array.isArray(mods) && mods.length === rs.length && mods.every((m, i) => Number(m.grade) === rs[i].grade);
            const own = el ? talismanByFiber(el) : null;
            if (own && isCombat(own) && same(own.modifiers, rows)) return own;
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
        const OWN_NAMES = { basicCore: "Basic Talisman Core", advancedCore: "Advanced Talisman Core", expertCore: "Expert Talisman Core" };
        // The player's own orbs and cores as text: "9 Reforging Orb, 2 Focus Orb".
        const ownText = own => Object.entries(own || {}).filter(([, q]) => q > 0).map(([k, q]) => `${q} ${t(OWN_NAMES[k] || ORB_NAMES[k] || k)}`).join(", ");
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
                            const owned = tl && typeof host.solver.inBag === "function" ? host.solver.inBag() : {}, mine = ownText(owned);
                            const v = tl && mm && prices ? parseCoins(window.prompt(t("Coins to spend on this talisman (for example 1.5B or 800M)") + (mine ? "\n" + t("Your own orbs and cores are used on top of that: {items}", { items: mine }) : ""), pb.getAttribute("data-left") || "")) : null;
                            // The most a 1% of the best talisman may cost (operator, 2026-12-29: "if it doesnt value coins spent, then
                            // it's not a cost efficiency tool at all"); the last answer is offered again. 0: no price, the budget alone decides.
                            let per = 0;
                            if (v > 0) { let last = "100M"; try { last = window.localStorage.getItem("mtal.perPoint") || last; } catch (_e) { /* no storage */ }
                                const asked = window.prompt(t("The most to pay for 1% of the best talisman (for example 100M; 0 for no limit)"), last);
                                if (asked == null) return; per = parseCoins(asked) || 0;
                                try { window.localStorage.setItem("mtal.perPoint", per > 0 ? coinsText(per) : "0"); } catch (_e) { /* no storage */ } }
                            if (v > 0) host.solver.solve({ tl, lines: linesOf(tl), mods: pkg.modifiers || [], model: mm.m, budget: v, prices, perPoint: per, owned }).then(() => { lastHtml = new WeakMap(); draw(); }, () => {});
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
            const tl = current.length ? findTalisman(current, pending, modal) : null;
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
            // What was used on this talisman shows with no weights held too (operator, 2026-12-30).
            const spentText = tl && typeof host.spent === "function" ? host.spent(tl) : "", spentLine = spentText ? `<div class="mtal-muted">${esc(spentText)}</div>` : "";
            let html;
            if (!pkg || !tl || !mm) keepHeads(modal, []);
            // No header row to put our buttons in (the game's window as it is now): Import weights goes in the panel, on its
            // own when no weights are held.
            if (!pkg) html = spentLine + (meta || !importButton() ? "" : `<div class="mtal-view">${importButton().trim()}</div>`);
            else if (!tl || !mm) html = `<div class="mtal-muted">${esc(t("Talisman advice: this talisman was not found in the game's messages yet. Reload the game page once."))}</div>${spentLine}`;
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
                    + spentLine
                    // With a roll waiting, the game takes no other action until it is decided, so Next says that first.
                    + (step ? `<div><b>${esc(t("Next"))}</b> ${esc(after ? t("Use New Roll, then: {step}", { step: after.text }) : verdict && !step.done ? t("Decide the new roll first, then: {step}", { step: step.text }) : step.text)}${step.why ? ` <span class="mtal-muted">— ${esc(step.why)}</span>` : ""}</div>` : "")
                    + ((after || step) && (after || step).focus && (after || step).focus.length ? `<div class="mtal-muted">${esc(t("Focus on: {mods}", { mods: (after || step).focus.join(", ") }))}</div>` : "")
                    + (step && step.solver && step.solver.set ? `<div class="mtal-muted">${esc(t("Worked out roll by roll · {left} left of {budget}", { left: coinsText(step.solver.left), budget: coinsText(step.solver.budget) }))}${step.solver.perPoint > 0 ? " · " + esc(t("at most {coins} per 1%", { coins: coinsText(step.solver.perPoint) })) : ""}${step.solver.owned ? " · " + esc(t("your own left: {items}", { items: ownText(step.solver.own) || "0" })) : ""}
                        <button type="button" class="mtal-btn" data-mtal-plan="left" data-set="${esc(step.solver.set)}" data-left="${esc(coinsText(step.solver.left))}" title="${esc(t("Correct the coins left for this talisman"))}">${esc(t("Set coins left"))}</button></div>`
                        + (step.solver.share != null && !after ? `<div class="mtal-expect">${esc(t(step.solver.owned ? "On average this plan ends at {p} of the best talisman and spends {coins}, your own orbs counted at their price after tax." : "On average this plan ends at {p} of the best talisman and spends {coins}.", { p: pct(step.solver.share), coins: coinsText(step.solver.spend) }))}</div>` : "")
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
            const tl = rows.length ? findTalisman(rows, null, tip) : null, mm = tl ? model(tl.id) : null;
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
        function talismanByFiber(el) {
            try {
                const page = el.wrappedJSObject || el;
                const key = Object.keys(page).find(k => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$"));
                for (let f = key ? page[key] : null, i = 0; f && i < 15; f = f.return, i++) {
                    const p = f.memoizedProps, tl = p && p.talisman;
                    if (tl && tl.id != null) return talismans.get(String(tl.id)) || null;
                }
            } catch (_e) { /* not reachable */ }
            return null;
        }
        function talismanOfIcon(el) {
            const own = talismanByFiber(el); if (own) return own;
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
        // Never without end: past 20 draws in one turn of the page it waits for the interval, whatever keeps changing the page.
        let observer = null, queued = false, turns = 0;
        const watch = () => {
            if (observer || typeof MutationObserver !== "function" || !document.body) return;
            observer = new MutationObserver(() => { if (queued || turns > 20) return; if (!turns++) setTimeout(() => { turns = 0; }, 0); queued = true; Promise.resolve().then(() => { queued = false; draw(); }); });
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
            // No weights held. The windows are still drawn when there is a button to show in them, and drawModal keeps or takes out
            // their panel itself: taking it out here and having it put back was a page change on every draw, so a draw without
            // end, and the game froze (a player, 2026-12-30: "freezes my game and memory usage goes up constantly").
            const windows = typeof host.toSite === "function" || typeof host.importWeights === "function";
            if (!on) { for (const el of document.querySelectorAll(".mtal-line,.mtal-tip,.mtal-icon" + (windows ? "" : ",.mtal-panel") + (host.full && typeof host.importWeights === "function" ? "" : ",.mtal-tab"))) el.remove(); for (const el of document.querySelectorAll(".mtal-pick")) el.classList.remove("mtal-pick"); for (const c of [...Q_CLASSES, ...G_CLASSES]) for (const el of document.querySelectorAll("." + c)) el.classList.remove(c); for (const el of document.querySelectorAll(".mtal-head")) el.remove(); for (const el of document.querySelectorAll(".mtal-untick")) el.classList.remove("mtal-untick"); if (!windows) for (const [m, d] of docks) { d.remove(); docks.delete(m); } if (windows) { try { for (const modal of document.querySelectorAll('[class*="TalismanModal_talismanModal"]')) drawModal(modal);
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
    // What an orb or core costs, by the simulator's own rule (operator, 2026-12-30: "The site and game are giving different
    // steps with the same budget, weights and 1% margin"): the lower of its ask and what crafting it costs, the materials
    // at their asks with artisan tea. `ask` gives this script's own market prices. An item priced by hand on the simulator,
    // or a simulator set to another price than the ask (`sent.orbPricing`), keeps the price that was sent.
    // [seconds, made from, materials]; the simulator's tests hold it to the game's recipes.
    const TALISMAN_RECIPES = {
        basic_talisman_core: [60, null, { eternal_cheese: 200, ancient_lumber: 200 }],
        advanced_talisman_core: [60, "basic_talisman_core", { elder_eye: 10, eternal_cheese: 300, ancient_lumber: 300 }],
        expert_talisman_core: [60, "advanced_talisman_core", { dracos_eye: 10, eternal_cheese: 400, ancient_lumber: 400 }],
        reforging_orb: [60, "reshaping_orb", { creation_rune: 4, change_rune: 4, destruction_rune: 4, star_fragment: 100 }],
        reshaping_orb: [30, null, { ancient_lumber: 100, dragon_leather: 100, ethereal_fabric: 100 }],
        mutation_orb: [60, "reshaping_orb", { change_rune: 15, destruction_rune: 15, power_rune: 15, chaos_rune: 8, dragon_scale: 500 }],
        focus_orb: [60, "reshaping_orb", { creation_rune: 5, destruction_rune: 5, power_rune: 10, pearl: 80, amber: 80, garnet: 80, jade: 80, amethyst: 80, moonstone: 80 }],
        attunement_orb: [60, "reshaping_orb", { creation_rune: 20, chaos_rune: 15, purity_rune: 10, balance_rune: 10, infinity_rune: 3, mirror_of_protection: 6 }],
        exchange_orb: [60, "reshaping_orb", { change_rune: 20, power_rune: 20, chaos_rune: 10, purity_rune: 5, sunstone: 100 }],
        binding_orb: [60, "reshaping_orb", { power_rune: 50, chaos_rune: 20, purity_rune: 20, balance_rune: 20, infinity_rune: 15, philosophers_stone: 1 }],
    };
    const POUCH_BONUS = [0, 1, 2.1, 3.3, 4.6, 6, 7.5, 9.1, 10.8, 12.6, 14.5, 16.7, 19.2, 22, 25.1, 28.5, 32.2, 36.2, 40.5, 45.1, 50];
    function talismanGamePrices(ask, sent) {
        const was = (sent && sent.orbPrices) || {}, how = (sent && sent.orbPricing) || {}, own = Array.isArray(how.own) ? how.own : [], out = {};
        const lv = how.pouchLevel, dc = lv == null || lv === "" || !(Number(lv) >= 0) ? 0 : 0.1 + 0.002 * POUCH_BONUS[Math.min(20, Math.floor(Number(lv)))];
        const price = name => { const a = Number(ask("/items/" + name)); return a > 0 ? a : null; }, tea = price("artisan_tea");
        const craft = name => {
            const r = TALISMAN_RECIPES[name]; if (!r || tea == null) return null;
            let coins = tea * r[0] / 300;
            for (const [item, q] of Object.entries(r[2])) { const a = price(item); if (a == null) return null; coins += a * q * (1 - 0.1 * (1 + dc)); }
            if (r[1]) { const base = lower(r[1]); if (base == null) return null; coins += base; }
            return coins;
        };
        const lower = name => { const a = price(name), c = craft(name); return a == null ? c : c == null ? a : Math.min(a, c); };
        for (const [key, item] of Object.entries(TALISMAN_GAME_ITEMS)) {
            const kept = own.includes(key) || (how.basis && how.basis !== "ask"), now = kept && was[key] != null ? null : lower(item.slice(7));
            out[key] = now != null ? now : was[key] != null ? was[key] : null;
        }
        return out;
    }
    // An owned orb is worth what selling it would bring: its price less the market's 4% (operator, 2026-12-30).
    const TALISMAN_OWN_KEEP = 0.96;
    function talismanGameInput({ mods, model, start, budget, prices, seed = 1, tries = 1000, rules = {}, perPoint = 0, owned = {} }) {
        const r = { gradeWeights: [32, 16, 8, 4, 2, 1], shiftDown: 0.65, shiftUp: 0.15, maxGrade: 6, focusWeight: 5, exchangeShuffles: false, ...rules };
        const at = new Map(mods.map((m, i) => [m.hrid, i])), coin = k => (prices[k] == null ? NaN : Number(prices[k]));
        if (start.length > 4 || start.some(l => !at.has(l.hrid))) return null;
        // Built to three lines before anything is rolled: a first line is one Basic Talisman Core, the second five, the third one Advanced.
        // Cores already owned are not bought (owned: counts by the same keys as the prices; operator, 2026-12-30).
        const have = k => Math.max(0, Number(owned[k]) || 0), buy = (k, n) => { const q = Math.max(0, n - have(k)); return q ? q * coin(k) : 0; };
        const build = buy("basicCore", (start.length ? 0 : 1) + (start.length < 2 ? 5 : 0)) + buy("advancedCore", start.length < 3 ? 1 : 0);
        const head = [budget, model.best, model.specialCap, seed, tries, r.exchangeShuffles ? 1 : 0, start.length < 3 ? build : NaN, r.shiftDown, r.shiftUp, r.maxGrade, r.focusWeight, mods.length, start.length];
        for (let i = 0; i < 4; i++) { const l = start[i]; head.push(l ? at.get(l.hrid) : 0, l ? l.grade : 0, l && l.locked ? 1 : 0); }
        head.push(...r.gradeWeights, ...TALISMAN_GAME_PRICES.map(coin));
        for (const m of mods) head.push(Number(m.weight), m.group === "special" ? 1 : 0, ...[1, 2, 3, 4, 5, 6].map(g => model.line(m.hrid, g)));
        // The most a 1% of the best talisman may cost, as a price of money (best talismans per 1e9 coins; 0: none).
        head.push(Number(perPoint) > 0 ? 1e7 / Number(perPoint) : 0);
        // The orbs and cores already owned, on top of the coins.
        head.push(...TALISMAN_GAME_PRICES.map(have), TALISMAN_OWN_KEEP);
        return Float64Array.from(head);
    }
    // Runs it. `tick(done, total)` after each piece of work; `pause()` between pieces (a promise) keeps the page alive
    // when this runs on the page's own thread. Resolves what a sent set's manifest holds, and one table per step.
    async function talismanGameRun(kernelBytes, input, mods, tick = () => {}, pause = () => null) {
        const { instance } = await WebAssembly.instantiate(kernelBytes, {}), ex = instance.exports;
        if (typeof ex.tg_new !== "function") throw new Error("old kernel");
        // A price for a 1% was given: an engine from before it could read one would work the plan out without it.
        const more = 39 + 8 * input[11];
        if (input[more] > 0 && typeof ex.tg_coin !== "function") throw new Error("old kernel");
        // The same for orbs already owned.
        if (input.subarray(more + 1, more + 9).some(q => q > 0) && typeof ex.tg_owned !== "function") throw new Error("old kernel");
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
    function talismanSolverGame({ carry, log, onChange, have = () => 0 }) {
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
        // The orbs and cores in the bag now, by price key. A plan worked out here counts them on top of its coins (operator,
        // 2026-12-30: "account for owned orbs in the budget"): one of them takes no coins, and is still valued at its price after tax.
        const inBag = () => Object.fromEntries(Object.entries(TALISMAN_GAME_ITEMS).map(([k, h]) => [k, Number(have(h)) || 0]).filter(([, q]) => q > 0));
        // What is left of a plan's own: those it began with less those used since, and never more than the bag holds.
        const ownLeft = (m, st) => { const bag = inBag(), out = {}; for (const [k, q] of Object.entries(m.owned || {})) { const n = Math.min(q - (Number(((st || {}).own || {})[k]) || 0), bag[k] || 0); if (n > 0) out[k] = n; } return out; };
        // Their worth to the rolls (Basic and Advanced cores only build the first three lines, before any roll).
        const worthOf = (m, own) => PRICE_OF.reduce((a, k) => a + (Number(own[k]) || 0) * (Number(m.prices && m.prices[k]) || 0) * TALISMAN_OWN_KEEP, 0);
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
                if (Object.keys(set.manifest.owned || {}).length) ex.ts_own(h, TALISMAN_OWN_KEEP);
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
            const m = set.manifest, st = state()[set.id] || {}, spent = Number(st.spent) || 0, left = Math.max(0, m.budget - spent), own = ownLeft(m, st);
            // Coins and own orbs together price the money; the coins alone say what can be bought.
            const pool = left + worthOf(m, own), whole = m.budget + worthOf(m, m.owned || {});
            const base = { set: set.id, budget: m.budget, left, own, owned: Object.keys(m.owned || {}).length > 0, best: Number(m.best) || 0, madeHere: !!m.madeHere, perPoint: Number(m.perPoint) || 0, ...(m.madeHere && m.mean > 0 && m.best > 0 ? { share: m.mean / m.best, spend: m.spend } : {}) };
            if (lines.length < 3) return { ...base, act: "build" };
            const byBudget = (Number(m.k) || 0.12) * m.best / Math.max(pool, 1e-9);
            if (byBudget > 6 * m.best / whole) return { ...base, act: "stop", why: "budget" };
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
            const [L, us] = stateOf(lines); f64().set(us, io / 8); const mask = PRICE_OF.reduce((a, k, i) => a + (own[k] >= 1 ? 1 << i : 0), 0);
            if (mask) ex.ts_options_own(h, e.sid, lines.length, L, io, us.length, io + 32, mask); else ex.ts_options(h, e.sid, lines.length, L, io, us.length, io + 32);
            const o = new Float64Array(ex.memory.buffer, io + 32, 67).slice(), list = Array.from({ length: o[0] }, (_, i) => ({ act: o[3 + i * 4], extra: o[4 + i * 4], v: o[5 + i * 4] }));
            // The tables arrive as 32-bit numbers, so two actions the simulator holds exactly equal can come out a hair apart
            // here (7 of 400 random talismans). Within a millionth they are treated as equal, as the simulator has them:
            // nothing a hair over stopping is taken, and between equals ORDER decides.
            const cost = a => (a === 8 ? 0 : Number(m.prices[PRICE_OF[a]]) || 0), tol = 1e-6 * Math.max(Math.abs(o[1]), 1e-12);
            const can = list.filter(a => (cost(a.act) <= left || own[PRICE_OF[a.act]] >= 1) && a.v > o[1] + tol);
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
        // { tl, lines, mods, model, budget, prices, owned }: see talismanGameInput. Resolves true when the plan is kept.
        const solve = async ({ tl, lines, mods, model, budget, prices, perPoint = 0, owned = {} }) => {
            if (working) return false;
            const tid = String(tl.id); failed = null; working = { tid, done: 0, total: 0 }; onChange();
            try {
                const bytes = await carry.engine();
                if (!bytes) throw Object.assign(new Error("no kernel"), { code: "kernel" });
                const input = talismanGameInput({ mods, model, start: lines, budget, prices, perPoint, owned });
                if (!input) throw new Error("a line of this talisman is not in the simulator's list");
                const tick = (done, total) => { if (working) { working = { tid, done, total }; onChange(); } };
                let out; try { out = await away(bytes.slice(0), input, mods, tick); }
                catch (e) { if (!e.noWorker) throw e; out = await talismanGameRun(bytes, input, mods, tick, () => new Promise(r => setTimeout(r, 0))); }
                const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
                await carry.store({ schema: "metz-talisman-tables/1", id, at: new Date().toISOString(), madeHere: true, states: out.states, steps: out.steps, best: model.best, budget, prices, owned, k: out.k, perPoint: Number(perPoint) > 0 ? Number(perPoint) : 0,
                    mean: out.mean, spend: out.spend, start: lines.map(l => ({ hrid: l.hrid, grade: l.grade })), talismanId: tid, kernel: out.kernel }, out.tables, bytes);
                const st = state(); for (const key of Object.keys(st)) if (st[key] && st[key].tid === tid) delete st[key]; st[id] = { tid, spent: 0 }; save(st);
                working = null; loaded = false; reload(); return true;
            } catch (e) { log("talisman plan: not worked out here", e); working = null; failed = { tid, code: e && e.code === "kernel" ? "kernel" : /old kernel/.test(String(e && e.message)) ? "kernel" : "failed" }; onChange(); return false; }
        };
        return { step, reload, solve, inBag,
            // How far a plan being worked out here has got ({ done, total }), and why the last one failed ("kernel": none was sent).
            working: tid => (working && working.tid === String(tid) ? working : null), busy: () => !!working,
            failed: tid => (failed && failed.tid === String(tid) ? failed.code : null),
            // Ties the set to this talisman (a new talisman has nothing to be matched by).
            attach: (setId, tid) => { const st = state(); st[setId] = { tid: String(tid), spent: 0 }; save(st); onChange(); },
            // Orbs and cores used on a talisman, { item hrid: count }: their cost at the sent prices comes off its coins left.
            used: (tid, items) => { const st = state(), set = sets.find(x => st[x.id] && st[x.id].tid === String(tid)); if (!set) return;
                // The plan's own go first and take no coins.
                const s = st[set.id], own = s.own || (s.own = {}); let coins = 0, any = false;
                for (const [hrid, qty] of Object.entries(items || {})) { const key = ITEM_PRICE[String(hrid).split("/").pop()], q = Number(qty) || 0; if (!key || !(q > 0)) continue;
                    const free = Math.min(q, Math.max(0, (Number((set.manifest.owned || {})[key]) || 0) - (Number(own[key]) || 0)));
                    if (free) { own[key] = (Number(own[key]) || 0) + free; any = true; } coins += (Number(set.manifest.prices[key]) || 0) * (q - free); }
                if (coins > 0 || any) { s.spent = (Number(s.spent) || 0) + coins; save(st); onChange(); } },
            setLeft: (setId, coins) => { const st = state(), set = sets.find(x => x.id === setId); if (!set || !st[setId] || !(coins >= 0)) return; st[setId].spent = Math.max(0, set.manifest.budget - coins); save(st); onChange(); },
            drop: setId => { const st = state(); delete st[setId]; save(st); onChange(); } };
    }
    // END talismanTables carrier
    const talismanTablesCarry = talismanTablesCarrier({ gmGet, gmSet, prefix: "mwi-party-export.talTables", log: (what, error) => console.warn(LOG, what, error) });
    let talismanTables = null, talismanSolver = null;
    const talismanSolverHost = { step: (...a) => (talismanSolver ? talismanSolver.step(...a) : null), attach: (...a) => { if (talismanSolver) talismanSolver.attach(...a); }, setLeft: (...a) => { if (talismanSolver) talismanSolver.setLeft(...a); },
        // A plan worked out in the game tab, with the prices the simulator sent with the weights.
        solve: (...a) => (talismanSolver ? talismanSolver.solve(...a) : Promise.resolve(false)), working: id => (talismanSolver ? talismanSolver.working(id) : null),
        failed: id => (talismanSolver ? talismanSolver.failed(id) : null), busy: () => !!(talismanSolver && talismanSolver.busy()), inBag: () => (talismanSolver ? talismanSolver.inBag() : {}) };
    // The orbs and talisman cores used on a talisman, for the coins left of its crafting plan: counted off the inventory
    // (an items_updated for the orb comes just before the talismans_updated with the new roll, as Metz Dungeon Stats
    // reads it) and handed to the talisman that changed. Left to Metz Dungeon Stats when it is in this tab.
    const talismanUse = (() => {
        const INV = "/item_locations/inventory", isItem = h => /^\/items\/(\w+_orb|\w+_talisman_core)$/.test(String(h)), have = new Map();
        let used = [];
        return {
            count: h => have.get(h) || 0,
            seed: rows => { have.clear(); for (const it of Array.isArray(rows) ? rows : []) if (it && it.itemLocationHrid === INV && isItem(it.itemHrid)) have.set(it.itemHrid, (have.get(it.itemHrid) || 0) + (Number(it.count) || 0)); },
            items: rows => { for (const it of Array.isArray(rows) ? rows : []) { if (!it || it.itemLocationHrid !== INV || !isItem(it.itemHrid)) continue;
                const now = Number(it.count) || 0, d = (have.get(it.itemHrid) || 0) - now; have.set(it.itemHrid, now); if (d > 0) used.push({ hrid: it.itemHrid, qty: d, at: Date.now() }); } },
            talismans: (end, before) => { used = used.filter(u => Date.now() - u.at < 4000); const list = (Array.isArray(end) ? end : []).filter(Boolean);
                if (!used.length || !list.length) return;
                const sig = tl => JSON.stringify([tl.modifiers, tl.pendingModifiers || null, tl.lockedModifierHrid || ""]);
                const changed = list.filter(tl => { const b = before(tl.id); return !b || sig(b) !== sig(tl); }), tl = changed.length === 1 ? changed[0] : list.length === 1 ? list[0] : null;
                if (!tl) return;
                const by = {}; for (const u of used) by[u.hrid] = (by[u.hrid] || 0) + u.qty; used = [];
                if (talismanSolver && !document.documentElement.hasAttribute("data-mds-talisman")) talismanSolver.used(tl.id, by); },
        };
    })();
    const TALISMAN_KEY = "mwi-party-export.talismanAdvice", GAME_TALISMAN_KEY = "mwi-party-export.gameTalisman";
    const talismanHelper = (() => {
        const fill = (text, vars) => String(text).replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] != null ? String(vars[k]) : m));
        // full (operator, 2026-12-29): the tooltip's worth, the Talismans tab line and the icons' shares here too.
        const advisor = talismanAdvisor({ t: fill, full: true, solver: talismanSolverHost, yield: () => document.documentElement.hasAttribute("data-mds-talisman"), log: (what, error) => console.warn(LOG, what, error),
            clear: (kind) => (kind === "plan" ? clearPlan() : clearAll()),
            // Import weights: a file saved from the simulator, kept as a package the simulator sent is, with its solver file.
            importWeights: ({ advice, kernel }) => Promise.resolve(kernel && talismanTables ? talismanTables.keepKernel(kernel) : null).catch((error) => console.warn(LOG, "talisman kernel", error)).then(() => gmSet(TALISMAN_KEY, advice)).then(() => refresh()),
            // Send to simulator (as in Stats): the talisman for the simulator's Talisman Crafting.
            toSite: (tl) => { gmSet(GAME_TALISMAN_KEY, { schema: "metz-game-talisman/1", from: "mwi-party-export", at: new Date().toISOString(), talisman: { id: tl.id, talismanTypeHrid: tl.talismanTypeHrid || null, lockedModifierHrid: tl.lockedModifierHrid || "", modifiers: (tl.modifiers || []).map(m => ({ hrid: String(m.hrid || m.modifierHrid), grade: Number(m.grade) })),
                pendingModifiers: Array.isArray(tl.pendingModifiers) && tl.pendingModifiers.length ? tl.pendingModifiers.map(m => ({ hrid: String(m.hrid || m.modifierHrid), grade: Number(m.grade) })) : null } }); } });
        const valid = (pkg) => !!pkg && typeof pkg === "object" && pkg.schema === "metz-talisman-advice/1" && !!pkg.weights && typeof pkg.weights === "object";
        // To Metz Dungeon Stats: the package in a page node and an event, the way the simulator hands it to this script.
        const publish = (pkg) => {
            let node = document.getElementById("metz-talisman-advice");
            if (!node) { node = document.createElement("script"); node.type = "application/json"; node.id = "metz-talisman-advice"; (document.body || document.documentElement).appendChild(node); }
            node.textContent = JSON.stringify(pkg || null);
            document.dispatchEvent(new CustomEvent("metz-talisman-advice"));
        };
        // Clear from the talisman window's buttons (or MWIPartyExport.talismans.clear()): everything, or the plan only.
        // Either script's Clear clears both (operator, 2026-11-26): the clicked one tells the other through the page
        // (data-mtal-clear on <html> and the metz-talisman-clear event), and each clears its own storage.
        const tellOther = (kind) => { try { document.documentElement.setAttribute("data-mtal-clear", JSON.stringify({ kind, by: "helper", ms: Date.now() })); document.dispatchEvent(new CustomEvent("metz-talisman-clear")); } catch (_e) { /* fine */ } };
        function clearAll(fromOther) { gmSet(TALISMAN_KEY, null); advisor.setPackage(null); seenAt = ""; if (!fromOther) { publish(null); tellOther("all"); } return "talisman advice cleared"; }
        function clearPlan(fromOther) {
            const pkg = advisor.package;
            if (pkg && pkg.plan) { const kept = { ...pkg, plan: null }; gmSet(TALISMAN_KEY, kept); advisor.setPackage(kept); if (!fromOther) publish(kept); }
            if (!fromOther) tellOther("plan");
            return "crafting plan cleared";
        }
        document.addEventListener("metz-talisman-clear", () => {
            let msg = null; try { msg = JSON.parse(document.documentElement.getAttribute("data-mtal-clear") || "null"); } catch (_e) { msg = null; }
            if (msg && msg.by === "stats") { if (msg.kind === "plan") clearPlan(true); else clearAll(true); }
        });
        let timer = null;
        // The stored package is read again every few seconds: a game tab already open when the simulator sends picks it
        // up without a reload (operator, 2026-11-26: sent to game, and the open test-server tab did not get it).
        let seenAt = null;
        const refresh = () => gmGet(TALISMAN_KEY).then((pkg) => {
            // The send time, and whether it still has its plan (a Clear plan in another tab keeps the time).
            const at = valid(pkg) ? String(pkg.at || "") + (pkg.plan ? "+plan" : "") : "";
            if (at === seenAt) return;
            // Nothing stored at the first read: leave Stats' own copy alone (only Clear sends an empty package).
            if (seenAt === null && !at) { seenAt = at; return; }
            seenAt = at;
            advisor.setPackage(valid(pkg) ? pkg : null);
            // Drawn at once: an open talisman window takes the new package without being closed (as in Stats).
            try { advisor.scan(); } catch (error) { console.warn(LOG, "talisman advice", error); }
            const send = () => publish(valid(pkg) ? pkg : null);
            if (document.body) send(); else document.addEventListener("DOMContentLoaded", send);
        });
        function startGame() {
            if (timer) return;
            refresh();
            // The solver's tables: taken here unless Metz Dungeon Stats leads in this tab.
            talismanTables = talismanTablesCarry.game({ yieldTo: () => document.documentElement.hasAttribute("data-mds-talisman") });
            talismanSolver = talismanSolverGame({ carry: talismanTables, have: h => talismanUse.count(h), log: (what, error) => console.warn(LOG, what, error), onChange: () => { try { advisor.scan(); } catch (_e) { /* not drawn yet */ } } });
            // Told at once when the simulator's page stores a package (the script manager's change listener, as in Stats);
            // the 3 s read below stays as the fallback.
            try { if (typeof GM_addValueChangeListener === "function") GM_addValueChangeListener(TALISMAN_KEY, () => { refresh(); }); } catch (_e) { /* not offered */ }
            // A weights file imported through Metz Dungeon Stats (it leads when both are installed): kept here too, so
            // the weights and the solver are still held when this script runs on its own (operator, 2026-12-29).
            document.addEventListener("metz-talisman-import", () => {
                const node = document.getElementById("metz-talisman-import"); let file = null;
                try { file = JSON.parse((node && node.textContent) || "null"); } catch (_e) { file = null; }
                if (node) node.textContent = "";
                if (!file || !valid(file.advice)) return;
                Promise.resolve(file.kernel && talismanTables ? talismanTables.keepKernel(file.kernel) : null).catch((error) => console.warn(LOG, "talisman kernel", error)).then(() => gmSet(TALISMAN_KEY, file.advice)).then(() => refresh());
            });
            timer = setInterval(() => { if (!document.hidden) advisor.scan(); }, 500);
            setInterval(() => { if (!document.hidden) refresh(); }, 3000);
        }
        function startSite() {
            talismanTablesCarry.site({ yieldTo: () => document.documentElement.hasAttribute("data-mds-talisman") });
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
            document.addEventListener("zone-talisman-to-game", () => {
                const node = document.getElementById("zone-talisman-to-game");
                let pkg = null;
                try { pkg = JSON.parse((node && node.textContent) || "null"); } catch (_e) { pkg = null; }
                if (!valid(pkg)) { if (node) node.dataset.stored = "error"; console.warn(`${LOG} the page sent something that is not talisman advice`, pkg); return; }
                Promise.resolve(gmSet(TALISMAN_KEY, pkg)).then(() => {
                    if (node) node.dataset.stored = "ok";
                    console.log(`${LOG} stored talisman advice for ${pkg.player || "?"}${pkg.plan ? ` with the plan "${pkg.plan.title || pkg.plan.key}"` : ""}`);
                }, () => { if (node) node.dataset.stored = "error"; });
            });
        }
        return {
            advisor, startGame, startSite,
            stored: () => gmGet(TALISMAN_KEY),
            clear: () => clearAll(), clearPlan: () => clearPlan(),
            // By hand: the package the simulator copies when this script is not on its page (a local copy of the site).
            load: (pkg) => {
                if (typeof pkg === "string") { try { pkg = JSON.parse(pkg); } catch (_e) { return "not JSON"; } }
                if (!valid(pkg)) return "not talisman advice";
                gmSet(TALISMAN_KEY, pkg); advisor.setPackage(pkg); publish(pkg);
                return `talisman advice loaded for ${pkg.player || "?"}${pkg.plan ? `, plan: ${pkg.plan.title || pkg.plan.key}` : ""}`;
            },
        };
    })();

    // ---- boot ------------------------------------------------------------------------------------------
    load();
    loadOwned();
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
    // 0.8.8. The simulator's Get live prices sends a short list of the items a run's profit rides on; here a small box
    // offers Next price, and ONE click opens ONE item in the game's marketplace (the game's own navigation, the same
    // as clicking the item yourself). Nothing is bought, sold or listed, and nothing loops. Every order book the game
    // sends, from the box or from the player's own browsing, is kept for an hour (the price feed is remade hourly, so an older sighting is older than the feed) and handed to the simulator's page,
    // which uses a price while it is newer than the price feed.
    const LIVE_PRICES_KEY = "mwi-party-export.livePrices", PRICE_LIST_KEY = "mwi-party-export.priceList";
    // <nextprice>
    // NEXT PRICE (operator, 2026-12-25; the same in both scripts since 2026-12-30: "this is basically a sim function").
    // The simulator's Get live prices sends the items one run's profit rides on. The game page then offers Next price:
    // ONE click opens ONE item in the game's marketplace, by the game's own navigation. Nothing is bought, sold or
    // listed, and nothing loops. Every order book the game sends is kept for an hour and handed to the simulator's
    // page, which uses a price while it is newer than the price feed. The same block is in Metz Combat Sim Helper and
    // Metz Dungeon Stats; test/liveprice.test.mjs checks it. With both installed only Dungeon Stats draws the box.
    //   host: { gmGet, gmSet, listKey, seenKey, from, lead, t, nameOf, open }
    function nextPriceBox(host) {
        const { gmGet, gmSet, t } = host, KEEP_MS = 3600e3, FRESH_MS = 20 * 60e3;
        // Only the live game the simulator prices from: the test server and the Chinese server have markets of their own.
        const OTHER_MARKET = !/^(www\.)?milkywayidle\.com$/.test(location.hostname);
        // Both scripts read and write these two, so off is off and put away is put away in both.
        const ON_KEY = "mwi.partyExport.nextPrice", PUT_AWAY_KEY = "mwi.partyExport.priceListPutAway", LEAD_ATTR = "data-mds-liveprice";
        let seen = {}, list = null, box = null, saveTimer = null, placeTimer = null, finished = 0, closedAt = 0;
        const skipped = new Set();
        const isOn = () => { try { return localStorage.getItem(ON_KEY) !== "off"; } catch (_e) { return true; } };
        const setOn = (on) => { try { localStorage.setItem(ON_KEY, on ? "on" : "off"); } catch (_e) { return false; } render(); return true; };
        // A list put away with the x, or gone through once, stays away over a refresh until the simulator sends a new one.
        const putAway = () => { try { return Math.max(closedAt, Number(localStorage.getItem(PUT_AWAY_KEY)) || 0); } catch (_e) { return closedAt; } };
        const keepAway = (at) => { try { localStorage.setItem(PUT_AWAY_KEY, String(at)); } catch (_e) { /* this page only */ } };
        // A list with no items and `clear` takes the old one away: the simulator went on to another zone.
        const isClear = (p) => !!p && p.schema === "metz-price-list/1" && p.clear === true && Array.isArray(p.items) && p.items.length === 0;
        const validList = (p) => !!p && p.schema === "metz-price-list/1" && Array.isArray(p.items) && p.items.length > 0 && p.items.length <= 200 && p.items.every(i => i && typeof i.itemHrid === "string" && /^\/items\/[a-z0-9_]+$/.test(i.itemHrid));
        const listen = (key, f) => { try { if (typeof GM_addValueChangeListener === "function") GM_addValueChangeListener(key, () => { f(); }); } catch (_e) { /* not offered */ } };
        // Several game tabs may each have seen prices: what is stored is read and joined first.
        const save = () => { saveTimer = null;
            gmGet(host.seenKey).then((stored) => { seen = mergeSeen(stored && stored.prices, seen, Date.now() - KEEP_MS); gmSet(host.seenKey, { schema: "metz-live-prices/1", from: host.from, at: Date.now(), prices: seen }); }, () => {}); };
        function heard(books) {
            if (OTHER_MARKET) return;
            const tops = bookTops(books, Date.now()); if (!tops) return;
            seen = mergeSeen(seen, { [tops.item]: tops.levels }, Date.now() - KEEP_MS);
            if (!saveTimer) saveTimer = setTimeout(save, 500);
            render();
        }
        // While the game's marketplace is open the box sits on the marketplace's own tab bar, at the right end under the
        // window's X, so the player clicks straight down the list; otherwise at the top of the page. It is laid over the
        // bar from the bar's position and never put inside the game's own markup.
        const btnCss = "padding:4px 10px;border:1px solid rgba(255,255,255,.3);border-radius:4px;background:rgba(77,95,200,.95);color:#fff;font:600 12px/1.4 system-ui,sans-serif;cursor:pointer;white-space:nowrap";
        const plainCss = btnCss.replace("rgba(77,95,200,.95)", "rgba(40,46,80,.96)");
        const marketBar = () => { const p = document.querySelector('[class*="MarketplacePanel_marketplacePanel"]'), b = p && p.querySelector('[class*="TabsComponent_tabsContainer"]'), r = b && b.getBoundingClientRect(); return r && r.width > 0 && r.height > 0 ? r : null; };
        function place() {
            if (!box) return;
            const r = marketBar();
            if (r) { box.style.top = `${Math.max(0, Math.round(r.top + (r.height - box.offsetHeight) / 2))}px`; box.style.right = `${Math.max(0, Math.round(window.innerWidth - r.right))}px`; box.style.left = "auto"; box.style.transform = "none"; }
            else { box.style.top = "6px"; box.style.right = "auto"; box.style.left = "50%"; box.style.transform = "translateX(-50%)"; }
        }
        const makeButton = (text, title, css, click) => { const b = document.createElement("button"); b.type = "button"; b.textContent = text; b.title = title; b.style.cssText = css; b.addEventListener("click", click); return b; };
        function render() {
            const at = list ? Number(list.at) : 0, led = !host.lead && Number(document.documentElement.getAttribute(LEAD_ATTR)) >= at;
            const show = !OTHER_MARKET && isOn() && list && list.items.length > 0 && (at > putAway() || (finished === at && finished > closedAt)) && document.body && !led;
            if (!show) { if (box) { box.remove(); box = null; } if (placeTimer) { clearInterval(placeTimer); placeTimer = null; } return; }
            const q = priceQueue(list.items, seen, Date.now(), skipped, FRESH_MS);
            // Gone through once: the note stays on this page, and the list does not start over as its prices get older.
            if (!q.next && finished !== at) { finished = at; keepAway(finished); }
            if (finished === at) { q.next = null; q.done = q.total - q.skipped; }
            const name = q.next ? host.nameOf(q.next) : "", want = `${at}|${q.done}|${name}|${q.skipped}`;
            if (box && box.dataset.for === want && box.isConnected) return;
            if (box) box.remove();
            box = document.createElement("div"); box.dataset.for = want; box.className = "metz-next-price"; box.setAttribute("translate", "no");
            box.style.cssText = "position:fixed;z-index:99990;display:flex;gap:6px;align-items:center";
            if (q.next) {
                const item = q.next.itemHrid;
                box.append(
                    makeButton(t("Next price ({i} of {n}): {item}", { i: q.done + q.skipped + 1, n: q.total, item: name }),
                        `${list.label ? `${list.label}. ` : ""}${t("Optional: the price feed updates every hour on its own. This is for prices accurate to the second.")} ${t("Opens this one item in the game's marketplace, and the simulator uses the price the game shows. Nothing is bought or sold.")} ${t("It can be turned off in Settings.")}`,
                        btnCss, () => { host.open(item); }),
                    makeButton(t("Skip"), t("Leave this item at the price feed's price and move on"), plainCss, () => { skipped.add(item); render(); }));
            } else {
                const done = document.createElement("span"); done.style.cssText = plainCss.replace("cursor:pointer", "cursor:default");
                done.textContent = q.skipped ? t("{done} of {n} prices seen, {skipped} skipped. The simulator updates by itself.", { done: q.done, n: q.total, skipped: q.skipped }) : t("All {n} prices seen. The simulator updates by itself.", { n: q.total });
                box.appendChild(done);
            }
            box.appendChild(makeButton("×", t("Put this away for good. The prices already seen are kept, and it only comes back if you press Get live prices on the simulator."), plainCss, () => { closedAt = at || Date.now(); keepAway(closedAt); render(); }));
            document.body.appendChild(box);
            place();
            if (!placeTimer) placeTimer = setInterval(place, 250);
        }
        const readList = () => gmGet(host.listKey).then((p) => {
            if ((validList(p) || isClear(p)) && (!list || p.at !== list.at)) { list = p; skipped.clear(); if (host.lead && !OTHER_MARKET) document.documentElement.setAttribute(LEAD_ATTR, String(p.at)); }
            render(); }, () => {});
        function startGame() {
            if (OTHER_MARKET) return;
            gmGet(host.seenKey).then((stored) => { seen = mergeSeen(stored && stored.prices, seen, Date.now() - KEEP_MS); render(); }, () => {});
            readList(); listen(host.listKey, readList);
            // The slow read is the fallback for a script manager without the listener; it also ages prices out of "seen".
            setInterval(() => { if (!document.hidden) readList(); }, 10000);
        }
        function startSite() {
            // The game's prices to the simulator's page, in #game-prices-to-site and the game-prices-to-site event (an
            // event's detail may not cross the userscript sandbox): at once, and whenever a game tab sees more.
            let told = 0;
            const push = () => gmGet(host.seenKey).then((p) => {
                if (!p || p.schema !== "metz-live-prices/1" || !(p.at > told) || !document.body) return; told = p.at;
                let node = document.getElementById("game-prices-to-site");
                if (!node) { node = document.createElement("script"); node.type = "application/json"; node.id = "game-prices-to-site"; document.body.appendChild(node); }
                node.textContent = JSON.stringify(p); document.dispatchEvent(new CustomEvent("game-prices-to-site"));
            }, () => {});
            if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", push); else push();
            listen(host.seenKey, push);
            setInterval(() => { if (!document.hidden) push(); }, 3000);
            // The other way: the page writes its list into #zone-price-list-to-game and fires the event.
            document.addEventListener("zone-price-list-to-game", () => {
                const node = document.getElementById("zone-price-list-to-game");
                let p = null; try { p = JSON.parse((node && node.textContent) || "null"); } catch (_e) { p = null; }
                if (!validList(p) && !isClear(p)) { if (node && !node.dataset.stored) node.dataset.stored = "error"; return; }
                Promise.resolve(gmSet(host.listKey, { schema: p.schema, at: Number(p.at) || Date.now(), label: String(p.label || "").slice(0, 60), ...(isClear(p) ? { clear: true } : {}), items: p.items.map(i => ({ itemHrid: i.itemHrid, name: String(i.name || "").slice(0, 60) })) }))
                    .then(() => { if (node) node.dataset.stored = "ok"; }, () => { if (node && !node.dataset.stored) node.dataset.stored = "error"; });
            });
        }
        return { heard, startGame, startSite, isOn, setOn, redraw: () => render(), seen: () => seen, list: () => list };
    }
    // </nextprice>
    const livePrices = (() => {
        function marketHandler() {
            let rootEl = null;
            try { rootEl = pageWindow.document.getElementById("root"); } catch (_e) { rootEl = document.getElementById("root"); }
            if (!rootEl) return null;
            let first = null;
            try { const c = rootEl._reactRootContainer; first = (c && (c.current || (c._internalRoot && c._internalRoot.current))) || null;
                if (!first) { const k = Object.keys(rootEl).find((x) => x.startsWith("__reactContainer$")); if (k) first = rootEl[k]; } } catch (_e) { return null; }
            const pending = first ? [first] : [], walked = new Set();
            while (pending.length && walked.size < 6000) {
                const fb = pending.pop(); if (!fb || walked.has(fb)) continue; walked.add(fb);
                const node = fb.stateNode;
                try { if (node && typeof node.handleGoToMarketplace === "function") return node; } catch (_e) { /* a node that will not be read */ }
                if (fb.child) pending.push(fb.child); if (fb.sibling) pending.push(fb.sibling);
            }
            return null;
        }
        const open = (itemHrid) => {
            const node = marketHandler();
            if (!node) { flash("The game's marketplace could not be reached from here; open the item in the marketplace yourself and its price is still taken."); return; }
            try { node.handleGoToMarketplace(itemHrid, 0); } catch (error) { console.warn(LOG, "marketplace navigation failed", error); flash("The game would not open that item; open it in the marketplace yourself."); }
        };
        return nextPriceBox({ gmGet, gmSet, listKey: PRICE_LIST_KEY, seenKey: LIVE_PRICES_KEY, from: "mwi-party-export", lead: false, open,
            t: (s, v) => (s === "It can be turned off in Settings." ? "To never see this, turn Next price off in the Combat sim helper panel." : s.replace(/\{(\w+)\}/g, (m, k) => (v && k in v ? v[k] : m))),
            nameOf: (i) => i.name || i.itemHrid.split("/").pop().replace(/_/g, " ") });
    })();
    // On the simulator's page (0.8.6): hand it the news that the patch is live, once, through the key its own check
    // sets. A value already there (the page saw it first, or the switch is held back by hand) is left alone.
    function tellSitePatch() {
        const tell = () => gmGet(PATCH_LIVE_KEY).then((seen) => {
            if (!seen || !seen.at) return;
            try { if (localStorage.getItem("mwi.zone.patchLive")) return; localStorage.setItem("mwi.zone.patchLive", String(seen.at)); } catch (_e) { return; }
            document.dispatchEvent(new CustomEvent("metz-patch-live"));
        }).catch(() => { /* the page's own check still runs */ });
        tell();
        try { if (typeof GM_addValueChangeListener === "function") GM_addValueChangeListener(PATCH_LIVE_KEY, () => { tell(); }); } catch (_e) { /* not offered */ }
    }
    if (onSimulatorPage()) { tellSitePatch(); talismanHelper.startSite(); livePrices.startSite(); startEnhancerSite(); siteMode(); return; }
    hookConstructor();
    hookPrototype();
    hookMessageData();

    // The UI is best-effort and must never take the collector down with it: an odd page state that makes a mount
    // throw would otherwise abort the script before the API below is published.
    const boot = () => {
        try { mount(); } catch (error) { console.warn(LOG, "first mount failed; profiles are still collected", error); }
        try { startObserver(); } catch (error) { console.warn(LOG, "observer failed; MWIPartyExport.remount() places it by hand", error); }
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
    else boot();
    try { registerMenu(); } catch (error) { console.warn(LOG, "menu command not registered", error); }
    readSimLoadouts().then(renderSim);
    talismanHelper.startGame();
    livePrices.startGame();
    setInterval(() => { try { if (!document.hidden) drawEnhancerButton(); } catch (_e) { /* never break the page */ } }, 400);
    setInterval(() => { readSimLoadouts().then(renderSim); }, 10000);
    // The game redraws the battle window between waves and when the tab is reopened; a slow tick puts the XP lines back.
    setInterval(() => { try { renderXpRates(); } catch (_e) { /* never break the page */ } }, 2000);
    // A window resize moves what these are placed against; waiting for the next slow tick left the XP lines and the
    // moved Ready block hanging in their old spot for a second or two (operator, 2026-11-23). Redrawn on the next frame.
    let resizeQueued = false;
    const redrawSoon = () => {
        if (resizeQueued) return;
        resizeQueued = true;
        requestAnimationFrame(() => {
            resizeQueued = false;
            try { renderQuickButtons(); } catch (_e) { /* never break the page */ }
            try { renderXpRates(); } catch (_e) { /* never break the page */ }
        });
    };
    window.addEventListener("resize", redrawSoon);
    // The battle window also changes size without the browser window doing so: dragging the chat panel's edge, or a
    // block opening under the battle cards. The cards move with it, so the battle area and its unit grids are watched
    // too (operator, 2026-11-23). React replaces them freely; the tick picks up each new one.
    const watched = new WeakSet();
    const sizeWatch = typeof ResizeObserver === "function" ? new ResizeObserver(redrawSoon) : null;
    const watchBattle = () => {
        if (!sizeWatch || document.hidden) return;
        for (const el of document.querySelectorAll('[class*="BattlePanel_battleArea__"], [class*="BattlePanel_combatUnitGrid__"], [class*="Party_partySlots__"]')) {
            if (!watched.has(el)) { watched.add(el); sizeWatch.observe(el); }
        }
    };
    setInterval(() => { try { watchBattle(); } catch (_e) { /* never break the page */ } }, 1000);
    // The one-click buttons (0.7.7): the game redraws the party cards and the battle window freely.
    setInterval(() => { try { if (!document.hidden) renderQuickButtons(); } catch (_e) { /* never break the page */ } }, 1000);
    // The saved levels on the game's loadout page (0.7.6): the game redraws the editor freely, a slow tick keeps them up.
    setInterval(() => { try { if (!document.hidden) loadoutHelper.savedLevels(); } catch (_e) { /* never break the page */ } }, 1000);

    pageWindow.MWIPartyExport = {
        team, json: teamJson, copy: copyTeam, download, merge,
        // What the XP lines are showing, per player in the battle: for checking the display against the game.
        xpRates: () => xpTracker.players().map(name => xpTracker.view(name)),
        list: () => [...characters.entries()].map(([name, e]) => {
            const keys = Object.keys((e.export && e.export.triggerMap) || {});
            return { name, combatLevel: e.combatLevel, hasMooPass: e.hasMooPass, collectedAt: e.collectedAt, loadouts: owned && owned.name === name && Array.isArray(owned.loadouts) ? owned.loadouts.length : undefined,
                // Diagnostic: if `items` reads 0 for someone who has food/drink triggers set, the profile did not carry them.
                triggers: { abilities: keys.filter(k => k.startsWith("/abilities/")).length, items: keys.filter(k => k.startsWith("/items/")).length } };
        }),
        get: (name) => (characters.get(name) || {}).export || null,
        owned: ownedExport,
        remove: (name) => { const had = characters.delete(name); groupLoadouts.delete(name); save(); render(); return had; },
        clear: () => { characters.clear(); groupLoadouts.clear(); save(); render(); },
        minimize: () => setMinimized(true),
        restore: () => setMinimized(false),
        remount: () => { mount(); return lastPlacement; },
        show: showFloating,
        pin,
        // The simulator's loadouts: what is stored, set one up (this character's, or a name), paste one by hand.
        loadouts: () => simLoadouts,
        gameLoadouts: () => loadouts,
        // The loadout page's saved levels: which loadout the page shows, and per gear row the saved level, your best
        // copy, the level the game equips, and whether its tile was found on the page.
        savedLevels: () => loadoutHelper.savedLevels(),
        // The one-click buttons: whether the game's handlers were found, and whose character ids are known.
        quick: () => ({ on: quickButtonsOn(), game: !!gameHandlers(), ids: Object.fromEntries(memberIds), noLoadout: [...memberIds.keys()].filter(noLoadoutSelected), partyCards: document.querySelectorAll('[class*="Party_partySlot__"]').length, battleCards: document.querySelectorAll('[class*="CombatUnit_combatUnit__"]').length, rows: document.querySelectorAll(`.${QUICK_CLASS}`).length }),
        viewProfile, viewLoadout,
        loadoutLevels: (id) => (loadouts && loadouts[id] ? loadoutLevels(loadouts[id], owned) : null),
        setup: (name) => { const e = simLoadoutFor(name || character); if (!e) return "nothing stored for " + (name || character); loadoutHelper.start(e); return "helper started for " + e.name; },
        useLoadout: useLoadoutText,
        helper: loadoutHelper,
        // Talisman advice from the simulator: what is stored, how many talismans the game has told us about, clear it.
        talismans: { stored: () => talismanHelper.stored(), count: () => talismanHelper.advisor.count, load: (pkg) => talismanHelper.load(pkg), clear: () => talismanHelper.clear(), clearPlan: () => talismanHelper.clearPlan() },
        // `character` is who this tab is storing for; null means the login message has not been heard yet and the
        // tab's collections are waiting in its own sessionStorage.
        status: () => ({ build: BUILD_TAG, character, characters: characters.size, socketsSeen, messagesHeard, heardViaData, loginHeard, startedAtMs, startedReadyState, minimized, floating, placement: lastPlacement,
            gameLoadouts: loadouts ? Object.keys(loadouts).length : null, simLoadouts: Object.keys(simLoadouts), helper: loadoutHelper.isActive() }),
    };
    console.log(`${LOG} ${BUILD_TAG} ready \u2014 open each party member's profile, then press Copy. API: MWIPartyExport`);
})();
