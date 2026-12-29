# Start here (for an agent working on Virband)

Virband is a browser tactics game for one Dungeon Master and up to four players: heroes fight through the Vir hive
and across the Dune Sea, and the DM spends a budget on what they meet. It is a private game for one tabletop group.
"The DM" in these notes is the owner of this repository and the person you are working for.

This file says how the code fits together, how to test without harming a game somebody is playing, the working
rules, and why some things are the way they are. What every rule does is in `README.md`. Last checked against the
code on 2026-12-28.

## Where things are

| Path | What it holds |
|---|---|
| `shared/types.ts` | Every shape: `Game`, `Unit`, `Room`, `Action`, `GameEvent`, `Phase`, `AbilityDef`, `UnitTemplate` |
| `shared/data.ts` | The game as data: `ABILITIES`, `TEMPLATES` (heroes and monsters), bosses, costs, terrain, sites |
| `shared/engine.ts` | The rules of a fight (4,700 lines, in sections headed `// ====`). Start at `applyAction`, `useAbility`, `damage`, `kill` |
| `shared/ai.ts` | How ordinary monsters play themselves (Auto-act), and how bots play a boss |
| `shared/view.ts` | `makeView`: what one page is allowed to see of the game |
| `shared/overworld.ts`, `shared/chart.ts` | The hive's hex map, and the chart of the Dune Sea above it |
| `shared/growth.ts`, `hive.ts`, `shop.ts`, `jelly.ts` | Boons and relics, the DM's hive boons, what gold buys, royal jelly |
| `shared/mapgen.ts`, `rooms.ts` | Rooms, built from a seed; each hive room is laid out to its name |
| `shared/path.ts`, `program.ts`, `grapple.ts` | Small rules that the server and the screen's preview both run |
| `shared/rng.ts` | The seeded dice. Their state is saved in the game |
| `server/table.ts` | The game table: seats, every message a page can send, saves, undo. Knows nothing of the machine it runs on |
| `server/index.ts` | The table on this PC: web server, WebSocket at `/ws`, a saves folder |
| `worker/index.ts` | The same table on Cloudflare: one Durable Object, saves in its storage |
| `client/main.ts` | The page: the connection, clicks, ability bar, DM panel |
| `client/render.ts` | Drawing the board and playing back events. `drawToken` draws a unit that has no picture |
| `client/sfx.ts`, `music.ts` | Sounds (a recording, or a synthesized fallback) and music |
| `client/mapui.ts`, `chartui.ts` | The hive map's screen and the chart's screen |
| `scripts/*test.ts` | The tests, one script per part of the game. `botlib.ts` is the hero bot they share |
| `art/`, `sounds/`, `music/` | The files, a `README.txt` saying what each name is for, and `PROMPTS.md` saying how each was made |
| `setting/` | The DM's own notes on the world, kept verbatim |

## How one click becomes a change on every screen

1. The page sends a message over its WebSocket, for example `{ type: "action", action: { type: "ability", unit, ability, target } }`
   (`send` in `client/main.ts`).
2. `handle` in `server/table.ts` works out who is asking and for which unit, takes a snapshot of the game (for Undo),
   and calls the rules: `applyAction` for a hero's or monster's move, `dmAction` for a DM tool, and the `map…` and
   `chart…` functions for the two campaign screens.
3. The rules change the `Game` object in place and return `{ ok, error, events }`. Events are what happened, in
   order (`emit` in `engine.ts`): a move, a hit, a text over a tile, a sound. A refused move changes nothing and
   returns an error for that page alone. If the rules throw part-way, the table puts the snapshot back.
4. `broadcast` sends every page its own view (`makeView`) and its own share of the events (`filterEvents` drops what
   the party cannot see from a player's page), then saves the game. Every change ends in a broadcast, so every change is saved.
5. The page keeps the new view, `playEvents` in `client/render.ts` plays the events back with their sounds, and
   `draw` paints the board.

A game moves through phases (`Phase` in `types.ts`): `lobby`, `chart` (the Dune Sea), `map` (the hive's hexes), then
in a fight `setup`, `players`, `dm`, `cleared`, and `delveEnd`. The chart holds the hive map, and both start fights
through `startDelve` (hive rooms) or `startSurface` (a deck, an outcropping, a dungeon on the sand).

Adding to the game is mostly adding data. A hero or monster is an entry in `TEMPLATES`; an ability is an entry in
`ABILITIES` whose `kind` picks a `case` in `useAbility`. Death is `kill` (some units, such as an echo or the lich,
leave it early, before the drops and the heroes' follow-ups). Things a unit does without being asked are tags on its
template that the engine looks for (`sentinel`, `relentless`, `stuckin`). "Adding a mercenary" in `README.md` walks
through it, with Borc's and Sutha's kits as worked examples.

## The copies of the game

| Copy | Port | Saves | Started by | Whose it is |
|---|---|---|---|---|
| The home game | 3000 | `saves/`, `lore.json` | `start.bat` | The DM's real campaign. Leave it alone |
| The playtest | 3002 | `saves-playtest/` | `playtest.bat` | The DM's own sandbox. Ask before restarting it |
| The test game | 3001 | `saves-test/` | `virband-test` in `.claude/launch.json` (it does not build: run `npm run build` first) | Yours, for checking your work |
| Cloudflare on this PC | 8787 | `.wrangler/` | `npm run cloud:dev` | Yours, for checking the worker |
| The online game | - | Cloudflare's storage | `npm run cloud:deploy` | The DM's and the players'. See the rules below |

- The DM's page is the player link with `?dm=TOKEN`. The three copies on this PC's own server keep the token in
  `dm-token.txt` in their saves folder. Cloudflare on this PC reads it from `.dev.vars`; the online game's is in
  `saves/cloud-secrets.json`, and `npm run cloud:links` prints its two links.
  Never write a token into a note or a commit: this repository is public.
- `.claude/launch.json` also has an entry called `virband`. That one is the home game on port 3000 with the real
  saves. Start `virband-test`, never `virband`.
- **All three local servers serve the same `dist/`.** `npm run build` changes the page that the home game and the
  playtest hand out on the next refresh, while their servers still run the rules they started with. If either is
  being played, say so and ask before building a change that alters what the page sends or expects.
- **A second DM page takes the game over from the first.** Do not open a DM page on a game somebody is playing.
- The server runs the TypeScript as it is (`tsx`), so a change to the rules needs that server restarted. A change to
  the page needs `npm run build` and a refresh. `start.bat` and `playtest.bat` build before they start.
- Before playing in the test game, copy `saves-test/` somewhere outside the repository, and put it back when you are
  done, so the next check starts from the same place. (`npm test` makes and removes its own folder,
  `saves-test/_servertest`, on port 3977; it does not touch the rest.)
- Every page has `window.__virband` for driving it from a script: `view`, `sel`, `send`, `clickTile(x, y)`,
  `tileClient`, `targetTiles`, `sfxLog` (which sound played, from a file or synthesized), `sounds`, `soundInfo`.
  `scripts/clickbot.js` plays whole delves through the real buttons with it.

## Checking your work

    npx tsc --noEmit -p .          types
    npm test                       every scripts/*test.ts and servertest.mjs (21 scripts)
    npm run build                  the page, into dist/
    npx tsx scripts/artaudit.ts    pictures the game asks for and does not have
    npx tsx scripts/soundaudit.ts  sounds the game asks for and does not have

A new rule gets a check in the test script for its part of the game (a new hero gets a script of its own, like
`suthatest.ts`). Then see it work on the page in the test game: the tests cannot tell you that a button is greyed
out for the wrong reason or that a sound did not play. The list of what each test script covers is under "Dev" in
`README.md`. Say plainly what you did not check; nobody but the DM can listen to a sound or judge a picture.

## Working rules

- **Commit only when the DM asks. A commit the DM asks for is also pushed to GitHub and put online** with
  `npm run cloud:deploy`. The DM said so on 2026-12-28: "When we commit you can also push and deploy." A push or a
  deploy with no commit asked for still needs the DM's yes.
- **Around a deploy:** first `npm run cloud:pull` (a copy of the online saves, in `saves/cloud-backups/`) and
  `npm run check`. Afterwards pull again and compare the two copies: the campaign and the lore should be the same,
  and the fight should differ only by a log line saying the server restarted. Players who are connected drop for a
  moment.
- **`npm run cloud:push` needs the DM's yes each time.** It puts this PC's saves in place of the online ones. What
  the DM said on 2026-12-28 was about deploying; it was not said of this.
- Stop only programs you started. If a running game needs a restart to pick up a change, ask.
- Creatures are the game's own. No other game's signature monsters, by name or by look (the beholder became the Vir
  Auditor for this reason). Rules and ability text are written in our own words.
- ElevenLabs credits may be spent on sounds. Anything else that costs money or publishes something: ask first.
- Keep the notes true as you go: a new rule goes in `README.md`, a new picture or sound in that folder's
  `README.txt` and `PROMPTS.md` with the prompt that made it. Write them in plain words, with the date.
- The players do not read this repository to get ahead, so DM-only notes may sit in it. Secrets may not.

## Traps

- **Line endings differ from file to file**, and git is set to convert (`core.autocrlf=true`). Most files are CRLF.
  These are LF: `client/render.ts`, `shared/hive.ts`, `shared/path.ts`, `shared/rooms.ts`, `worker/index.ts`,
  `art/PROMPTS.md`, and several scripts. `sounds/PROMPTS.md` and `music/PROMPTS.md` are mixed: only add to their
  end, never rewrite them whole. `git ls-files --eol <file>` says what a file has. Keep it; a script that rewrites a
  file with the other ending turns a ten-line change into a whole-file diff.
- **Nothing hidden may reach a player.** Traps, ambushers, the DM's budget and unexplored tiles exist in `Game` and
  are cut out in `makeView` and `filterEvents`. Anything new you add to `Game`, or any new event, needs a thought
  about who may see it. A few tests look for leaks (`maptest.ts` on the map and the budget, `roomtest.ts` on a
  room's pockets, `audittest.ts` on events meant for the DM alone), but nothing checks every secret: open a
  player's page in the test game and look at `__virband.view` yourself.
- **Ids are what a save holds** (abilities, templates, boons, relics, hive boons, lore cards). Rename the text, never
  the id. A campaign months old has to load: `FUZZ_SAVE=<a saves folder> npx tsx scripts/fuzz.ts` plays on from one.
- **All dice go through `shared/rng.ts`.** There is no `Math.random` in the rules, which is what makes a seed
  replay and the tests repeatable.
- **What the screen previews, the server must do.** Reach, paths and aiming shapes are shared code for that reason.
  Do not write a second copy of a rule in `client/`.
- The two hosts share `server/table.ts`. Anything that touches files or sockets belongs in `server/index.ts` and
  again in `worker/index.ts`, behind the `Host` and `Store` shapes, or the online game breaks. `npm run check`
  type-checks the worker too.

## Why things are the way they are

- **The server owns the game and each page gets a cut-down view**, because the game has secrets: where the traps
  are, what waits in the dark, what the DM has left to spend.
- **No initiative order.** The heroes act in any order, then the hive does. The point of the game is many quick
  fights in one evening instead of one slow one.
- **Ordinary monsters play themselves and the DM plays bosses by hand**, so the hive's turn is short and the DM's
  attention goes to the boss.
- **The hive earns budget every round**, so a party that stalls meets a bigger wave.
- **Every change is saved at once, and Undo is 40 snapshots deep.** A game night must never be lost to a crash, a
  closed window or a misclick. For the same reason the server refuses any message that is not the shape it expects
  rather than trusting the page (the audit of 2026-11-30).
- **Boons and relics only change numbers and switches the rules already have** (`shared/growth.ts`), so a new one is
  a few lines of data and cannot break a fight in a new way.
- **Hive rooms are laid out to their names** (2026-12-16). Before that every room was the same random cave and the
  name meant nothing. Each layout keeps two ways round and a dry way to every tunnel mouth.
- **A unit walks the harmless way, then the short way, then the straight way** (2026-12-15), after units zigzagged
  for no reason and waded through acid with dry floor beside it.
- **Everything has a fallback.** A missing picture is drawn by the code and a missing sound is synthesized or
  silent, so the game runs from a bare checkout and assets can arrive later.
- **The table knows nothing of its machine** (2026-12-23), so the DM's PC and Cloudflare run the same game and a
  save moves between them.
- **The Vir Auditor is summoned by the DM, never dealt into a boss room.** The players call it up through role
  play, so when it appears is the DM's decision.
- **Sand pirates are on safety lines** (2026-12-27). Open sand kills other things that go in, but a shoved deckhand
  is hauled back hurt and flat: the DM asked that the sand hurt a pirate without always killing it, and that
  officers take nothing unless they are helpless when they go in.
- **The pirates' arrival shout (`spawn-pirate`) stays exactly as it is.** A take of it says "1.5 seconds". It began
  as an accident of the recording and is now part of the world: the DM's words are "it's now their weird signature
  slang" and, on 2026-12-27, "funny enough to keep and just make part of the world lore". Do not re-record or trim
  those takes. What the phrase means to a sand pirate is the DM's to decide; do not invent a meaning for it.

## Where the rest is

- `README.md`: every system, hero and boss; "Adding a mercenary"; "Dev" (each test script and what it covers).
- `PLAN.md`: the first design plan. History, not a description of the game as built.
- `PLAYTEST.md`: a checklist for a human playtest.
- `setting/`: the world. Read it before naming or writing anything the players will read.
- `git log`: each commit says what changed and why in a few paragraphs.
