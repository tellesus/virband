# Virband: Build Plan (draft 2)

> STATUS: the playable build exists (see README.md). This file is the original design plan; the rewrite-the-rules idea for primordium was dropped (those rewards go back to the tabletop game).


A browser tactics game for a private D&D-inspired group. 1 DM (host) + 4 players, remote, Discord for voice.
Goal: many fast encounters in one night instead of slow tabletop combat. Level-13-feeling heroes vs. the Vir hive.
All rules and ability text are written in our own words; this is "inspired by", not a D&D product.
Budget: $0. Timeline: roughly 1-2 weeks to a playable session.

## Decisions locked in
- From scratch, TypeScript, browser client, Node server that owns the true game state.
- No reactions (no opportunity attacks etc.). Simplified rules; each hero keeps signature abilities.
- Hero stats are invented by us at level-13 feel, stored in editable JSON, tweakable from the DM panel.
- Vir are NOT demons. Fel Shot only gets a small extra bonus vs. demons (the rifle is strong against everything).
- Many encounters per night: a "delve" is a chain of small rooms.
- Enemies get an auto-act button; the DM controls bosses by hand.

## Hosting ($0): DM-hosted, like Deep Rock Galactic / Helldivers
- The DM's PC runs the server (one double-click launcher). Players just open a link in their browser.
- The link comes from a free Cloudflare quick tunnel (no account, no router setup). The URL changes each launch; paste it in Discord.
- Why not true browser-to-browser P2P (WebRTC): it's also free, but some home networks fail without a paid relay,
  state lives in the DM's browser tab, and it's much harder to debug. A local server + tunnel is the same "DM hosts" feel and more reliable.
- Saves are JSON files on the DM's PC. Easy to back up.
- Fallback if the tunnel misbehaves: a free-tier cloud host (sleeps when idle, so only a backup).
- I'll verify the tunnel tool's current free terms when we set it up.

## Architecture
```
shared/   rules engine (pure functions: state + action -> new state + events), data (heroes, enemies, terrain, items)
server/   Node + WebSockets, authoritative state, per-client filtered views (hidden info), save/load
client/   browser UI: grid renderer, player HUD, DM panel
```
- Server sends each player only what they may see (no traps, hidden spawns, DM budget, unseen enemies).
- Engine is renderer-free, so it can be unit-tested and replayed.
- Every action is logged -> undo, rewind, DM override panel, and "hive memory" (below).
- Rendering/netting libraries chosen at M0 after checking what is currently maintained.

## Turn structure
- **Player phase:** the four players act in any order, each hero once per round. Fast and no waiting on initiative.
- **DM phase:** enemies act (auto-act button for normal enemies; DM drives bosses).
- Round end: hazards tick, hive budget income arrives.

## Heroes (simplified signature kits)
- **Knife Handle** (echo fighter): drop an echo within range; swap places with it; attack from the echo's tile.
  Mimic sword: feed a gem, sword gains an element/effect for the rest of the encounter (or delve). Huge strength = shoves/throws.
  Demigod resurrection: once per delve, a downed Knife Handle stands back up.
- **Fahar** (rogue/battlemaster gunslinger): the Fel Shot rifle is just plain excellent: long range, huge crit potential, small extra bonus vs. demons.
  Dual revolvers for close range (rapid hits, mobile). A few limited-use maneuvers per encounter, stealth, charm/talk actions for events.
- **Zaxon** (warforged blade-paladin): highest defense, Frostbrand (cold, fire-resist), self-haste (extra action), spider climb
  (walls/ceilings/elevation), always-on auras buffing nearby allies.
- **Zidrani** (knowledge cleric/wizard-ish): every spell is accompanied by phantom books that orbit her and flip open, fan out, or fly at targets
  (this is her visual theme: orbiting book sprites that react to each cast). "Lore" action reveals enemy stats, weaknesses and trap hints
  (uses the hidden-info system as a gameplay reward), fireball (area, friendly fire), healing, support buffs.

## Enemies (Vir) - silithid-style tunnel-and-sand hive vibe
- Maggot form: swarmy, fast, weak. Unfurled form (torso emerges): armed with soapy green-metal weapons, tougher, smarter.
- Burrowers that erupt from the sand, tunneler worms that burst out of bodies and terrain, tunnel networks that let enemies pop up elsewhere.
- Infested undead casters, infested/mutated beasts, and (bosses) infested demons.
- Bosses: DM-controlled, one guards each primordium node.
- Weapons dissolve after a while; dead Vir leave a vapor cloud + sometimes remains.

## Primordium nodes (campaign layer)
- Four or five nodes in the hive, each guarded by a boss. Primordium lets the party rewrite the game's rules.
- Claiming a node: the party picks a "rewrite", a permanent rule change (e.g. changes to movement, healing, damage types, terrain, or the DM budget).
- Implemented as data-driven rule modifiers the engine already supports, so each rewrite is a small data entry. Players choose; DM may veto/tune.
- Early/placeholder rewrites for testing; final list designed together.

## Terrain and environment
- Elevation tiers (2D grid with height), dunes/loose sand (slow), quicksand, acid pools.
- Egg sacs that burst into tunneler swarms, collapsing tunnels, noxious vapor clouds, walls only climbers reach.
- Each map is a small data file, so we can make lots of them quickly.

## DM budget and tools
- Each encounter gives the DM points to spend: spawn enemies, place treasure, arm traps/hazards. Costs live in data tables.
- Unspent points can bank (optional cap). Income per round models the hive's accelerated time.
- DM panel: place/remove units, edit HP/stats, rewind a turn, skip phases. Prevents any bug from ruining game night.
- DM sees everything; players see a filtered view.

## Loot, rewards, progression
- Remains (alchemical reagents) drop where Vir die; players spend an action to harvest before the vapor fades.
- Gems for Knife Handle's sword, reagents for consumables/upgrades, gold, simple stat tracking per hero (damage, kills, heals, downs).
- Between encounters: short recovery, spend loot, then DM sends them into the next room.

## Hive memory (adaptation between delves)
- Hive time runs fast, so the Vir adapt while the party is away (players inside the hive don't see it changing).
- Game logs damage types, kill methods, who tanks, which tools worked.
- After a delve, it proposes adaptations (e.g. fire-resistant larvae after heavy fireball use, ranged spitters after melee dominance).
- DM approves/edits; adaptations unlock new spawn options for next time and increase budget costs/complexity.

## Milestones and rough schedule
Week 1:
1. **M0 Setup:** repo, TypeScript, tests, dev server, library choices.
2. **M1 Core grid:** map, movement, one hero, one enemy, attack, turn loop (local, no network).
3. **M2 Multiplayer:** lobby, five connections, hero select, authoritative server, filtered views, tunnel launcher.
4. **M3 Hero kits:** all four heroes with signature abilities (Zidrani's books can be simple at first).
Week 2:
5. **M4 DM tools and budget:** spawn/trap/treasure spending, auto-act, DM panel, override/rewind.
6. **M5 Terrain and Vir roster:** hazards, elevation, 8-10 enemy types, a first boss, 3-5 maps.
7. **M6 Delve and persistence:** encounter chain, loot, saves, stat tracking, hive memory, primordium rewrites.
8. **M7 Polish and playtest:** art pass, sound, balance, mock session with 5 tabs, then the real group.
If time runs short: ship M0-M5 with a single delve and a simple loot screen. M6 extras can follow a later session.

## Open questions
1. Art: placeholder shapes first and art last (default), or do you want art early?
2. Primordium rewrite ideas: do you have a few in mind, or should I propose a list?
3. Rough size of the first delve: how many rooms/encounters for the first night?
