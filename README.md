# VIRBAND

A creepy, D&D-inspired tactics game for one Dungeon Master and four players, played in the browser.
Heroes delve through the Vir hive a few miles east of Sanspire, hired by Primordia, Queen of the Thri-Kreen; the DM spends a per-room budget on enemies, traps, hazards and treasure.

## Set it up on a new PC (Windows)
Either paste this into PowerShell:

    irm https://raw.githubusercontent.com/tellesus/virband/main/install.ps1 | iex

or download the ZIP from GitHub (Code → Download ZIP), unpack it, and double-click `install.bat` inside.
Setup installs Node.js, Git and cloudflared if they're missing (Windows asks for permission for each), installs the
game's packages, and puts **Virband** and **Virband tunnel** shortcuts on the desktop. It is safe to run again.
The first time the game starts, Windows Firewall may ask about Node.js: allow it on private networks so friends on
your Wi-Fi can join (the tunnel works either way).

To get the latest version later: close the game, then double-click `update.bat`. Saves and `lore.json` are kept.

## Run it (DM)
1. Double-click `start.bat` (or the **Virband** desktop shortcut). It builds the client and starts the server.
2. It prints two links: the **player** link and your **DM** link (it ends with `?dm=TOKEN`).
3. Friends on your network use the LAN link. For friends elsewhere, run `tunnel.bat` in a second window
   (needs `winget install Cloudflare.cloudflared` once). Send them the `https://...trycloudflare.com` link.
   You open that same link with `?dm=TOKEN` appended.
   If the tunnel hiccups, every remote player drops at once while you (on localhost) stay connected. Their pages say "reconnecting…"
   and rejoin by themselves within a second or two, keeping their heroes; the big "Not connected" window only appears after 4 seconds offline.
   `tunnel.bat` runs the tunnel over TCP (`--protocol http2`), which rides out short hiccups better than the default.
4. Everyone opens the link, picks a name, players choose a hero. DM picks 4-7 rooms and clicks **Descend**.
5. Discord for voice, as planned.

The DM link stays the same between launches (the token is kept in `saves/dm-token.txt`), so you can bookmark it.

**A playtest beside the real game:** double-click `playtest.bat`. It runs a second, separate copy on port 3002 with its own saves
(`saves-playtest/`, with its own copy of the lore library and its own DM link), so nothing you do there touches the real campaign,
the game on port 3000 or the online game; both can run at once. `playtest.bat fresh` throws the playtest campaign away and starts a new one.

**Trying it alone, or a player is missing:** on the DM link, click hero cards in the lobby to run those heroes yourself.
During the hero phase, click a hero to select it, then play it like a player would. Players can take a DM-held hero over in the lobby.

**One player, several heroes:** a player can run two heroes, or the whole party, from one page. In the lobby (or the map's party list)
they click **Play every open hero**, or click a second hero and choose "Play … as well". Clicking one of their own heroes lets it go
(not once an expedition on the hive map is under way: see below).
In a fight they take a turn with each: ending one hero's turn selects the next, and clicking a hero (on the board or its card) switches.
If their page reloads they keep them all; if their link changes mid-fight, **Take every free hero** in the "Rejoin the delve" window gets them back.

**The party is four at most.** The lobby lists the four main characters and, under them, the **mercenaries** (so far: Muddle, Borc and Sutha).
A mercenary is hired for a share of the gold and can come along in place of one of the four; in play they are a party member like any other.
Once four heroes are picked the remaining cards say "The party is full": let one go to pick another. Fewer than four is allowed,
but rooms stay balanced for four, so a small party will have a hard time.

**Your own art:** drop pictures into the `art/` folder, named after the hero or monster (`zidrani.png`, `fahar.jpg`, `brute.png`…).
They become that unit's token and portrait. See `art/README.txt` for the names. Everyone refreshes the page to see them.

**Your own sounds:** drop sound files into the `sounds/` folder, named after a sound (`squelch.mp3`, `rifle.mp3`, `fireball.mp3`…).
Each one replaces the built-in synthesized sound of that name; anything without a file keeps the built-in sound.
The folder already holds a full set made with ElevenLabs. To hear every take, open `http://localhost:3000/soundcheck.html` while the game runs;
delete any file that sounds wrong. See `sounds/README.txt` for the names and `sounds/PROMPTS.md` for the prompts that were used. Everyone refreshes the page to hear changes.

**Music:** the `music/` folder holds one piece per moment of the game (`lobby`, `explore`, `combat`, `boss`, `victory`, `defeat`, `retreat`).
The game fades between them by itself; extra files such as `combat_2.mp3` take turns. Each player can switch music off with the ♪ button
in the top right corner (the speaker button next to it mutes everything). See `music/README.txt`; the prompts used are in `music/PROMPTS.md`.

If a red "Not connected to the game server" box appears, the `start.bat` window was closed. Start it again.

**A delve survives a restart.** The running delve is saved after every change (`saves/delve-current.json`), together with who plays which hero.
If the server stops mid-session, start it again: it comes back in the same room, round and phase, and everyone's page reconnects by itself
to their own hero. Only Undo history is lost. (A hero is remembered per web address, so if the tunnel link changes after a restart,
players open the new link and pick their hero again in the "Rejoin the delve" window.) To end a delve early, use **Abandon delve** (see DM tools).

**If the window says "VIRBAND DID NOT START":** a save file is there and Windows would not let the server read it, usually because
another program was holding it (a virus scan, a backup, a cloud sync). The server asks again for about a second and then stops
without touching anything, so the save is as it was: close what holds the file, or wait a minute, and start again. (Since 2026-12-28.
Before that, a save it could not read was taken for no save at all: the game opened at an empty lobby and the next change wrote over
the campaign.) A save that reads but is damaged is a different case: it is moved aside as `campaign.unreadable-….json` and a fresh one begun.

## Run it online, without this PC (Cloudflare)

The game can also live on Cloudflare: one permanent link, no tunnel, and the DM's PC can be off. It is the same game:
`server/table.ts` holds the table (seats, messages, saves) and is run by `server/index.ts` on this PC and by
`worker/index.ts` on Cloudflare, where one Durable Object holds the game and the players' connections and keeps the
saves in its own storage. The pictures, sounds and built client are served as plain files from `site/`.

- **Once:** make a free Cloudflare account, then sign this PC in with `npx wrangler login`.
- **Put the game online, or update it:** double-click `cloud-deploy.bat` (`npm run cloud:deploy`). It builds the
  site, uploads what changed and prints the players' link and the DM's link. The DM's token for the online game is
  made the first time and kept in `saves/cloud-secrets.json`; `npm run cloud:links` prints the links again.
- **Move this PC's game online:** `npm run cloud:push` puts `saves/` and `lore.json` in place of the online game
  (it first keeps a copy of the online one). Seats are emptied, because a seat belongs to a page at one address;
  add `-- --keep-seats` to keep them.
- **Back up the online game:** double-click `cloud-backup.bat` (`npm run cloud:pull`). The saves land in
  `saves/cloud-backups/<when>/`: `save.json` is the whole of it, the other three are the files this PC's game uses.
- **From the DM's page:** in the lobby, **Download the save** and **Load a save…** do the same by hand, on either
  kind of server.
- **Try the Cloudflare version on this PC:** `npm run cloud:dev`, then http://localhost:8787/?dm=localdm (the token
  is in `.dev.vars`; its saves are in `.wrangler/`).

The two games are separate: playing on one does not change the other until a save is pushed, pulled or loaded.
The online game's logs (who joined and left, any error) are in the Cloudflare dashboard under the Worker `virband`.

## The hive map (the campaign)
The Vir are feeding **primordium** into a device at the heart of the hive. It holds a portal to Mechanus open, and through it
they beam accelerated time: that is why the hive breeds and adapts so fast. Take the **Primordium Heart** and the portal shuts,
time slows, and the Vir are left listless and disoriented. That is how the hive dies, and it is the goal of the map.

In the lobby the DM clicks **Chart the hive**. The map is 19 hexes joined by tunnels, sized for two or three game nights.
The party starts at a random hex on the rim and works inward.

- **Hexes:** a **Cache** (treasure, picked up on arrival), a **Nest** (a one-room fight that starts when you walk in),
  a **Strange Place** (a lore card the DM tells, then settles with gift or setback buttons), a **Primordium Node**
  (a three-room delve with a boss; the party chooses when to go in), and **the Heart** at the centre (four rooms, the Matriarch).
- **The Heart is sealed** until the party has claimed **2 nodes** (the map holds 3).
- **Paths:** you can only walk along a tunnel. Every hex can always be reached: the tunnels are built as one connected web
  first, and barred paths only ever sit on shortcuts or in front of a dead-end cache.
- **Barred paths** each have a hero who opens them for free: a sealed gate (**Knife Handle** forces it, or **Sutha** lifts it), a collapsed tunnel
  (**Fahar** blows it open), a lightless way (**Zidrani** casts Guiding Bolt, or **Borc** brings down his Silver Beam; either also shows what is at the far end),
  a sheer drop (**Zaxon** climbs down and fixes a rope; **Muddle** does the same as a spider monkey). If nobody in the party has the knack,
  or that hero is not at the table, the party can force a way through, which costs a hive generation. The map's key shows who in *this* party opens what.
- **Moving:** any seated player (or the DM) clicks a glowing hex, then clicks it again to go. An unbeaten nest, node or the Heart
  blocks the way on: win there, or go back the way you came.
- **Wounds carry** from hex to hex. Winning gives everyone a 20% breather; losing drives the party back at 30% and loses half
  that fight's gold and reagents. A tonic (one reagent) heals 35 on the map. **Make camp** restores everyone and Knife Handle's gift.
- **Hive generations:** time runs fast in here. Every camp, every defeat and every path forced the slow way adds a generation,
  and each generation gives the DM +1 budget in every later room. Deeper hexes are richer for the DM too (+2 on the inner ring, +5 in the Heart).
- **The device at the Heart:** the Heart's last room is a fight against the machine as well as the Matriarch. Three brass **conduits**
  stand in the room, and every third round (3, 6, 9...) the device **surges** as the hive begins to move. Everyone is warned at the start
  of that round, and the top bar shows which conduits stand and how long until the next surge. Each conduit still standing adds its part:
  - **Quickening** (gold »): the lesser Vir act as if hasted that round: one more attack and 4 more movement.
  - **Hatching** (green ✣): every egg sac hatches at once, two maggotlings crawl out beside it, and the hive gains 4 budget.
  - **Mending** (blue ✚): the Matriarch heals 40 and every other Vir 10.

  A conduit has 55 HP and never fights back. Smash all three and the device falls silent: no more surges, and the Matriarch is cut off,
  slowed and at -2 defense for the rest of the fight. Killing the Matriarch still wins with conduits standing. The DM does nothing to run it.
- **The hive adapts** only after a full node delve, not after every small fight.
- **The party is fixed when the expedition begins.** While the DM is still arranging the map, everyone picks their hero in the party list
  (four at most, mercenaries included). **Begin the expedition** names the party and asks the DM to confirm; from then on those are the
  heroes for the whole campaign. Only charting a new map frees the choice again. (With the map put away, a single delve from the lobby
  may still take anyone; a hero from outside the expedition steps out again when you return to the map.)
- **Seats are kept once the expedition is under way.** A player cannot let go of a hero by clicking it, and picking up a second hero
  adds it instead of swapping (a stray click once sent a party into a fight a hero short). The DM can still free a seat (click it in the
  party list) or **Reset all seats**, for a player who has to leave.
- **The whole party goes into every fight,** whoever is at the table. A hero with no player is marked "no player": the DM can run it
  (click it in the hero phase), or a player can press **Play … too** on its card in the Party panel, even mid-fight. The DM is told when it happens.
- The map is saved after every step. **Put the map away** returns to the lobby and keeps it for next week.

**For the DM, before the expedition begins:** you see the whole map; the players see only fog. Drag one hex onto another to swap
what they hold (or use **Swap with another hex**), change what a hex is from the panel, or **Roll a different map**. The Heart stays
at the centre. Once you click **Begin the expedition** the layout is fixed, and you make no moves on the map yourself.

**Lore cards** stay editable until the party has played them. Click a Strange Place: pick a card from the library, or type a title,
the text everyone reads, and notes only you see, then **Put on this hex**. **Save to library** keeps a card for other maps.
The library is the file `lore.json` beside `start.bat` (created with 14 starter cards the first time the DM connects); you can edit it in Notepad,
and the game picks the change up without a restart. A picture named `art/lore_<card id>.jpg` is shown on that card; otherwise `art/lore.jpg`.

Gold is the `TREASURE` block in `shared/data.ts` (the dice for each row, which row a pouch and a cache use) and the `cr` on each monster there
(the challenge ratings are estimates from each monster's HP and damage, not from a book).
Numbers to tune after a real night are in two blocks: `MAP_PLAN` in `shared/overworld.ts` (how many of each hex, rooms per delve, nodes needed)
and `MAP_RULES` in `shared/engine.ts` (breather, defeat, budget per generation and per ring). The Heart's device is the `DEVICE` block
in `shared/engine.ts` (rounds between surges, healing, spawns) and the three conduit entries in `shared/data.ts` (their HP).
Bots take 10 to 16 rooms (11 or 12 on average) going straight for the Heart and 18 clearing everything; how long a room takes at your table is the unknown.

## Boons and relics (the first piece of the campaign layer)
A switch the DM sets while charting a hive map: **Boons and relics**, in the Dungeon Master part of the map's panel. It is
off unless ticked, and a map without it plays exactly as it always has. It cannot be changed once the expedition has begun.
A map that was already begun before this existed stays as it is; chart a new one to try it.

- **Boons.** Each time the party claims a primordium node, every hero of the party is owed one boon: their pick of three
  (two of their own, one anyone can take). The offer sits under the hero's name on the map and stays the same until they
  choose. Whoever plays the hero picks; a hero nobody is playing tonight can be picked for by anyone at the table, and one
  the DM is running is the DM's to pick for. A boon cannot be changed once taken. Every hero has three of their own
  (a second Action Surge, a rifle that crits on 17+, a Fireball that spares friends, and so on) and there are four general
  ones (+20 HP, +1 defense, +1 speed, +1 saves).
- **Relics.** Three caches on the map hold a minor relic (the DM sees which, marked ◈, and can drag them about while
  arranging), and every node boss's hoard and the Heart's holds one: the lich's or the Warden's own relic the first time,
  otherwise a strong one. A found relic goes in the pack and does nothing until someone carries it. Anyone at the table
  hands it to a hero with a click, three to a hero; click it under a hero to put it back.
- **The hive answers.** Every round of boons gives the DM +2 budget in every later room, by itself.
- **Where it shows.** Under each hero on the map; on the hero's card in a fight (hover for what it does); on the button
  of any ability it changes; in the journal when it is gained; on the end-of-fight screen. "Copy tabletop summary" lists
  the relics found (with a rarity and a line on what each would do at your table) and the boons taken, and the DM has
  "Copy relics for the table" on the map.
- **The lich's shard** (get back up once after falling) works once between camps, like Knife Handle's gift, and a camp
  can be made for it alone.

Every name, text and number is in `shared/growth.ts`: `BOONS`, `RELICS` and `GROWTH_RULES` (relics to a hero, relic
caches a map, budget per round of boons). The names are placeholders; the ids beside them are what a save holds, so
rename freely but leave the ids. A boon or relic can only change things the rules already read: `mods` (numbers and the
switches listed in `MOD_NOTES`), extra `uses` of an ability, `tags`, `resist`, or abilities it `grant`s. A new kind
of effect is a new line in `MOD_NOTES` and one place in `shared/engine.ts` that reads it.

## The chart of the Dune Sea (the campaign)
The campaign's top level, sized for five or six nights: the party sails the **Felis Margarita** from Sanspire to
Midhaven and back, and the hive (the hex map above) lies a short walk east of Sanspire. In the lobby the DM clicks
**Chart the Dune Sea**. There is **one expedition at a time**: while a hive map is under way the button is greyed out
and says so, and the game never throws a map away for you.

- **The chart.** **Sanspire** (home port) is its western anchor and **Midhaven** (the far port, on Lake Desire) its
  eastern; the **Widebloom** runs between them. Six **marks** lie scattered over the sand (the DM's request of
  2026-11-30: "destinations distributed across the sand", not a ring): dealt differently on every chart, spread out
  but irregular, on both banks of the river and with one out in the middle, each clear of the river, the lake, the
  hive and the others. The six marks hold three **dungeons** and three small **outcroppings**. No lanes are drawn:
  the only charted road is the river run (2 days). A chart saved before that day keeps its two lanes of marks and
  the rules that went with them.
- **Before the expedition begins** the DM sees everything and the players see six uncharted marks. Drag one mark onto
  another to swap what they hold, **Roll a different chart**, or **Arrange the hive** (its hex map, as on a stand-alone
  hive map; **Back to the chart** returns). **Begin the expedition** fixes the party for the whole campaign, at sea and
  in the hive, and after that you make no moves on the chart.
- **Yours to write, at any time:** the name of every place (the three dungeon names are placeholders), and **Your
  cards** in the chart's panel: the Queen's audience and Midhaven start blank, and the strange sights at sea are
  placeholders that say so. They are kept with the chart, not in `lore.json`.
- **Sailing.** Any seated player (or the DM) clicks a place, then clicks it again. The ship can make for **any place
  on the chart** (the DM's rule of 2026-11-30: "you should be able to travel to any POI, not just around the ring,
  it's just longer journeys use more time and have more possibility for random encounter"). A voyage takes as long
  as it is far: a day for about every quarter of the chart's width, one day at least. The river run between the
  ports is 2 days, quicker than the open sand between them. Every place shows its days from where the ship lies (red
  when the hive will breed on the way), two faint rings round the ship show a day's sail and two, and what is a
  day away glows. The party knows what a mark holds once the ship has lain within a day's sail of it, and may sail
  blind for one it has not sighted. Every chart has something in sight of each port.
- **Travel cards.** The game draws one card for **each day** of a voyage (the two-day river run is the quiet road and
  draws one), so a longer voyage meets more. Wrecks are looted in passing; whatever stops the ship is answered one
  at a time, in order, with the ship shown part-way along her course. A voyage is sailed **a day at a time**: each
  day passes and then its card is drawn, so a fight on the first day of three is fought on the first day (the hive
  has not bred on the days still to come, a withdrawal has not run down on them, and their wrecks are not yet
  looted), and the ship has not arrived until the last day is done: nothing is sighted, the sand does not shift and
  nothing ashore can be done before then. The journal and the banner say which day of the voyage it is. (The river's
  one card is met on the first of its two days.) The deck is twelve cards, reshuffled when it
  runs out: 5 quiet runs, 2 wrecks (gold, sometimes a gem, taken at once), 2 strange sights (one of your cards, held up for
  everyone; you hand out gold, a gem, reagents, mending or a lost day, then **Sail on**), 2 **sails astern** (sand
  pirates) and 1 **brood** (hydra young).
- **Fight or outrun.** Pirates and the brood stop the ship until the table answers. **Fight** is that fight on the
  deck. **Outrun** is the DM's rule: the Felis Margarita is experimental, so the game rolls a **d20** for everyone to
  see, and on a **1** the boiler was pushed too hard. Then the party holds the stranded ship against three waves (the
  section "The stranded ship" below) and the repair costs a day. There is no other limit on outrunning.
- **Going ashore.** At a dungeon or an outcropping the panel offers **Go ashore**. Each dungeon is **three rooms**,
  fought one after another (see "The three dungeons" below). Winning one takes the rest of the day, teaches **every
  hero a boon**, and its boss leaves its own relic (no gold hoard, as the draft had it). A small outcropping is the "Go ashore" fight and its
  gems, nothing more. (A chart drawn before 2026-12-01 keeps its dungeons as the one fight each they were: the fight
  alongside, the fire hydra, an outcropping, each with 6 more budget than from the lobby.)
- **Fights at sea are part of the campaign.** The whole party goes in with the wounds, boons and relics it has. A win
  gives the 20% breather; a loss leaves everyone at 30%, costs a day, and half that fight's gold. Abilities that are
  once a delve come back for every fight, as on the hive map.
- **Ports.** In either port, **A day ashore** makes everyone whole and restores what is once between camps, for a
  day. At Midhaven **the church of Celenthia** mends every wound for nothing and takes no time, but restores nothing
  else. At each port you can **hold up** your card for everyone to read.
- **The shifting sand.** Each time the ship makes port, the sand covers one small outcropping (one the party has not
  landed on, if there is one) and uncovers another where a mark lies empty. What was sighted has to be sighted again.
  The three dungeons are stable rock and never move.
- **Days and the hive.** Sailing, a rest in port, a dungeon, a fight lost at sea and a broken boiler all cost days, and
  **every 3 days the hive breeds a generation** (+1 to your budget in every hive room). A hive on a chart also starts
  **6 generations old**. A full tour of every mark and Midhaven is about 14 days, so about 4 more; the three dungeons alone by straight
  courses are about 11.
- **Boons won at sea do not feed the hive.** On a hive map every round of boons gives you +2 budget a room. On a chart
  that is only true of rounds won inside the hive; rounds won at sea raise your budget in later fights *at sea* by 2
  each instead. (As first drafted they fed the hive too, and bot parties that sailed first did worse in the hive than
  parties that walked straight in.)
- **The hive.** At Sanspire, **Walk to the hive** opens the hex map with the same party and everything it has gained.
  Inside, the hive's own rules hold (camping there is a generation, not a day). The party leaves by the hex it came
  in at: **Walk back to Sanspire**. Claiming the Heart wins the campaign.
- **Put the chart away** keeps it for next week; the lobby's button brings the table back to where it was, chart or
  hive. **Throw this chart away** takes its hive with it.

Bots (a first pass, like every number here): a full tour is 13 days and about 7 fights at sea, of which they lose 1.
With the hive 6 generations old they then lose no hive fights whether they sailed first or walked straight in; at 10,
the party that walked straight in loses 0.3 fights and the one that sailed first none; at 14, 2.5 against 1.6. So
sailing first helps, modestly, and the head start is the number to raise if your table walks east on the first day.

Not built yet: anything for the ship's crew of four, and primitive Vir and Vir-infested undead on the surface.

### The three dungeons (built 2026-12-01)

Each dungeon is three rooms, like a node of the hive: a skirmish, an elite room, then its boss. Between rooms the
party gets 40% of its health back and anything once a delve stays spent. Breaking off ("Break off…" between rooms, or
the Abandon button) keeps what was taken but wins nothing: next time the dungeon starts again from its first room. A
stash or gems the party carried out are not laid out again. The whole dungeon is one day. The swivel gun, if fitted, is
loaded again in every room. A dungeon's boss carries its purse like any monster you place, but leaves no hoard (a hive
boss's hoard at CR 14-15 is about 36,000 gold, three times over: say if you want it). Your budget in each room is
the number below plus 2 for every round of boons won at sea.

| Dungeon | Room 1 | Room 2 | Room 3 |
|---|---|---|---|
| The Pirates' Anchorage | Their picket ship boards the Felis Margarita (the deck fight), 22 | **The Anchorage**: their rock, the crew ashore, and their **stash** (two piles, a small hoard each), 28 | **Alongside the Flagship**: **the Commodore** and her two gun crews, 16 |
| The Hydra's Ground | A brood of hatchlings, 18 | **Among the Wrecks**: a **hydra yearling** already there, hatchlings, and **salvage** on the wreck (two piles), 20 | The fire hydra, 12 |
| The Burning Rock | **The Shore**: things of earth only, 26 | **The Fissures**: things of fire only, and three gems, 32 | **The Heart**: **the efreet**, and the rock running to magma, 16 |

- **The Commodore** (320 health, defense 19, two actions): two Boarding Sabre cuts of 2d10+8 a turn. **Price on Your
  Head**, a bonus action twice a fight: one hero she can see, and for 3 rounds every pirate is 3 better to hit them.
  Her **gun crews** (50 health, defense 14) stand at their guns on the flagship's rail and never leave them. **Broadside**:
  each lays its gun on a line of 5 tiles straight across the Felis Margarita's deck, painted where everyone sees it;
  when the pirates' next turn begins it fires along the line, 6d10 to **everyone** on it (pirates too), DC 16 for half.
  A gun you leave unlaid lays itself on the line with the most of the party on it when your turn ends. Kill a crew and
  its gun is silent. Her relic: **The Commodore's Flag** (once a room, a bonus action: the hero and every ally within 5
  are 2 better to hit for 2 rounds).
- **The hydra yearling** (150 health, two heads of 75, defense 16): a bite for each head, 2d6+4 and 1d6 fire. It grows
  back 15 when its turn begins unless cold reached it, and fire only half hurts it. It is there to teach the cold rule
  before the hydra itself. The hydra's relic: **Hydra's Blood** (heal 5 as your turn begins, unless cold reached you).
- **The efreet** (380 health, defense 19, two actions, flies; immune to fire, cold hurts him half as much again): two
  scimitar cuts of 2d6+7 and 2d6 fire, or **Hurl Flame** at 12 tiles (5d6 fire), and twice a fight **Pillar of Fire**
  (8d6 fire within 1, DC 17). **Rising Heat**: when his turn begins, three tiles of rock beside a fissure or the magma
  turn to **magma** (2d10 fire to whoever steps in, or stands there as a round ends; things of fire and whatever flies
  are not hurt). A frost flask's blast cools the magma it covers; all of it cools when he dies. His relic: **Brass
  Bangle** (half damage from fire, and once a room Hurl Flame).

Bots, sixteen runs each: the main four win all three dungeons every time (a hero downed 0 to 1 times a dungeon).
Without Zaxon (Knife Handle, Fahar, Zidrani, Borc) the Hydra's Ground is won 12 of 16, every loss at the hydra itself;
the Burning Rock without Zaxon (with Muddle) 16 of 16. Bots do not step out of a painted gun line, so the guns are
harder on them than on people, and they play the two bosses plainly: you will play them better.

Where it lives: `DUNGEONS` in `shared/chart.ts` (the rooms and their budgets), the six new places in `SITES`
(`shared/data.ts`: anchorRock, flagship, wrecks, shore, fissures, burningHeart), the guns and the magma in
`shared/engine.ts` (`fireGuns`, `risingHeat`, `MAGMA`), `scripts/dungeontest.ts` (55 checks and the bot runs).

Where it lives: `shared/chart.ts` (`CHART_PLAN`: the deck, the boiler die, the hive's head start; `DUNGEONS`,
`PLACE_INFO`, `TRAVEL_INFO`, `DEFAULT_SIGHTS`: every word the chart says), `SEA_RULES` in `shared/engine.ts` (what
costs a day, days to a generation, the dungeon's extra budget), `client/chartui.ts` (the screen), `art/chart.jpg`
(the parchment; the river, the lake and every label are drawn over it).

### Entheranax, the blue dragon (built 2026-12-01)

Your design (your words are in `setting/firelands.md`), built on a chart drawn from 2026-12-01 on. An older chart
has no Entheranax.

- **Meeting him.** His card is shuffled into the first five days' cards of every new chart, so the party meets him
  early on the way somewhere. The ship stops and he makes his offer. The players answer, like buying in port:
  **Pay him 100,000 gold**, or **Send him off**. Sent off, he goes, and his lair is charted where his wake led: a
  seventh mark, **Entheranax's Lair**. The offer still stands there: off his lair the party can pay him instead of
  going ashore. Once he is paid, his lair cannot be raided.
- **The bargain.** Paid, every hero has **Call Entheranax** on the bar in every fight, anywhere (the hive too), once in
  the whole campaign. He comes up on an open tile the party can see within 6 of whoever calls him, and fights for the
  party for four rounds, the one he is called in included; he goes as the fifth begins. Any player at the table may
  move him and use his abilities: you settle between you whose turn he is. His breath spares the party. Monsters fight
  him like one of the party. Beaten to nothing, he leaves early, bleeding; he never dies for you. He is not a hero:
  no wounds kept, no boons. Called, the bargain is spent for everyone.
- **His lair** (if not paid), three rooms, one day, a dungeon like the other three:

| Room | What is there | Your budget |
|---|---|---|
| **The Brotherhood's Camp** (skirmish) | Kobolds and dragonborn of the Brotherhood of the Scale; wyrmlings come up out of any open sand | 26 |
| **The Gallery** (elite) | **Two Arcanomechanic Sentinels**, standing there free, and whatever you add | 24 |
| **The Hoard** (boss) | **Entheranax**, one more sentinel, four piles of his gold and two gems lying about, more open sand to move through | 14 |

- **Entheranax** (CR 16; 420 health, defense 19, +14 to hit, two actions, flies). **Rend**, reach 2: 2d10+7 piercing
  and 1d10 lightning, two a turn. **Lightning Breath**, twice a fight: a straight line 12 tiles long toward the tile
  you pick, stopped by rock, 10d10 lightning to everyone on it (DC 18 for half), **his own side too**; open sand on
  the line fuses into **glass**, which anyone can stand on and nothing can swim under. **Through the Sand** (your rule:
  the sand is air to him): free, from open sand, before he attacks: he goes under it, nobody can reach him, everyone
  sees the sand move where he is, he moves through open sand only; he comes up the moment he bites or breathes, or for
  nothing. Lightning does nothing to him.
- **In his hoard**: **the thief**: whoever of the party picks up one of his piles while he lives is a thief for the rest
  of the fight, and he and the Brotherhood are 3 better to hit them. **Charged ground**: as his side's turn ends, two
  3×3 patches crackle, each round a hero, drawn for everyone; when his side's next turn begins lightning strikes them,
  4d10 (DC 17 for half), his own side too.
- **Blue Wyrmling** (cost 4; 65 health, defense 17): a bite of 1d10+3 and 1d10 lightning; once a fight a 6-tile breath
  of 4d10 (DC 13); goes through the sand as he does. **Kobold of the Scale** (cost 1; 22 health): a spear; 2 better to
  hit a hero with another monster beside them; once a fight it lays a hidden barbed snare beside itself (everyone sees
  it kneel; Fahar can spot and disarm it). **Dragonborn Fanatic** (cost 5; 80 health, defense 16): two glaive cuts at
  reach 2; once a fight a 6-tile breath of 3d10 (DC 14); the first time it falls it stands on at 1 health until its next
  turn is done. **Arcanomechanic Sentinel** (never bought: two in the gallery, one in the hoard; 190 health, defense 19,
  two swings): a greatblade at reach 2, 3d10, that goes on through anyone of the party beside its target (a roll each);
  nobody hides within 10 tiles of one, and anyone hidden near one is seen when your turn begins; **lightning heals it**.
- **What a raid wins**: a boon for every hero, his relic **Stormglass Scale** (half damage from lightning; once a room,
  fuse a line of open sand 8 tiles long into glass), and **his hoard**: a boss's hoard (8d8 × 1,000) and 4d6 × 1,000
  on top, and 1d4+2 gemstones (your "bonus gold and gems"), besides the four piles (8d10 × 100 each) and the gems on
  the floor. About 70,000 gold in all.

Bots, sixteen raids each (they never step out of a breath line, and walk into his gold):
the main four win 13 of 16, every loss in the hoard; with Muddle for Fahar 15 of 16; **without Zaxon** (Borc for him)
0 of 16, nearly all at the hoard, and still only 2 of 16 when the bots step off charged ground. This lair is hard on
a party without its paladin. Called into the last room of the Hydra's Ground, he turns that same Zaxon-less party's
11 of 16 into 16 of 16 (about 180 damage from him a dungeon).

Where it lives: `ENTHERANAX` and `CHARGE` in `shared/data.ts` (the price, his four rounds, the charged ground),
his templates, abilities and the three places (`lairMouth`, `sentinelHall`, `dragonHoard`) there too;
`DUNGEONS.lair`, `chartDragon` and `dragonOffer` in `shared/chart.ts`; the breath, glass, the call, the thief, the
sentinels and the fanatics in `shared/engine.ts` (`breathTiles`, `chargeLair`, `strikeCharge`, `dismissDragon`);
`scripts/dragontest.ts` (71 checks and the bot runs); click-bot `runDragon`.

### What gold buys (the two ports)

Built 2026-11-30 from a draft the DM marked up. Once the expedition has begun, the panel of the port the ship lies in
has a **Trade** section. Anyone seated buys, out of the party's one purse; the game asks first, and **gold spent is
not given back**. You make no moves: the stock is the same on every chart. Prices follow D&D rarity (uncommon 400,
rare 4,000, very rare 40,000; a consumable half): that is the game author's memory of the 2024 DMG, so check it
against your book.

| Item | Port | Price | In the game | At your table |
|---|---|---|---|---|
| Lookout's Long Glass | Midhaven | 1,000 | The party sights what every mark within **two days' sail** holds (one day without it) | A spyglass |
| Swivel Gun | Midhaven | 4,000 | In every fight on her deck, **once a fight**, a hero standing at it fires: 6d6 to every enemy on one straight line | Ship only |
| Sailor's Lifeline | Midhaven | 400 | Hauled out of the open sand for half the 6d6, and not knocked flat | Uncommon |
| Salamander-Hide Coat | Midhaven | 4,000 | Half damage from fire | Rare |
| Frost Flask | Midhaven | 200 | Three for sale each port call. Any hero throws one: an action, 6 tiles, 3d6 cold to everything within 1 tile, friend or foe | Uncommon, used up |
| Resin Respirator | Sanspire | 4,000 | Half damage from poison | Rare |
| **Arcanomechanic Grappling Hook** | Sanspire | 40,000 | The DM's item: **attach to a high place within 7 squares and swing to any spot within 7 squares of that high place** | Very rare |

- **Worn goods** (the lifeline, the coat, the respirator, the hook) are relics in all but where they come from: they
  go in the pack, take one of a hero's three slots, are handed round on the chart or the hive map, and are in **Copy
  relics for the table**. They are never dealt to a cache or a hoard, so the dungeons keep their own. There is one of
  each on a chart.
- **Ship's fittings** (the glass, the gun) stay with the ship and the chart. The gun stands at her rail on the side
  the trouble comes from, in every fight on her deck that belongs to the expedition (not on an outcropping, and not
  in a fight started from the lobby).
- **The hook.** His words are the rule; these are the game author's and his to change: it is a **bonus action, three
  times a room**; in the hive a "high place" is a tall wall, and under the open sky it is anything that stands up
  from the deck or the rock (the boiler tanks and stacks, the wheelhouse, a mast, a boulder); the throw to the high
  place and the swing from it both need a clear line; only a climber can land on a tall wall itself; nobody lands in
  the open sand. Arm it and the board outlines every tile it reaches.
- **Royal jelly** is not for sale. At Sanspire, **Primordia** has a single dose brought out for **100 reagents** (his
  rule), as often as the party brings them. Shared out on the chart or in the hive (the party list has the button),
  a dose is **a full rest for the whole party with no time lost** (his ruling). A dose and any flasks stay in the
  pack if the chart is thrown away, like reagents.
- **Too much of it** (his rule, 2026-11-30: "if it is used more than once in a day it can create addiction, and then
  you need some just to rest normally, it only gives a short rest for the party, and you have to survive a week of
  withdrawal where you are considered poisoned"):
  - A **second dose in one day** rolls a d20 for everyone to see, and on **10 or lower** the party is addicted. The
    game warns before the click. That dose is still a full rest.
  - **Addicted**, the party cannot take a day ashore or make camp without a dose (the rest uses one up); a dose by
    itself is only a **short rest** (every hero gets half their health back, nothing else); and in a fight every
    hero is **poisoned: 4 worse to hit**.
  - It ends after **a week with no dose**. Days sailed count. Any dose, a rest's included, starts the week again.
  - **Wait out the withdrawal** (the party list): the party lies up for the days that are left and the addiction is
    broken. It mends nobody. In port the days pass as days, and the hive breeds on them as on any others; inside the
    hive every night is a generation, as a camp is. There is no lying up out on the sand.
  - A "day" for royal jelly ends when the party sleeps: any day that passes on the chart, or a camp in the hive.
  - The d20 and its 10 are confirmed by the DM ("Yes, keep the roll", 2026-11-30), and so is that days at sea count
    toward the week ("Days also pass as the ship travels the sands").
  - The game author's numbers, his to change: half health as the short rest; 4 worse to hit as
    "poisoned"; waiting only in port or in the hive; the wait being the days left of the week rather than a fresh
    seven. The church of Celenthia still mends an addicted party's wounds for nothing, which softens the rule.
- **The tables** (Midhaven, from his notes on the town): one throw each port call, for 100, 500 or 2,000 gold. The
  game rolls a d20 for the party and one for the house where everyone can see; the higher wins the stake and a tie is
  the house's, so the party wins 47.5% of the time.
- **What is not sold, by his word:** anything that raises defense ("their AC is already too high"), and coal: the
  Felis Margarita runs on a magical stone whose heat is turned up and down. She still has stacks and vents steam.
- **Where the gold comes from:** a boss's hoard in the hive averages 36,000; a fight at sea pays 100 to 400 and a
  wreck about 500. So the 40,000 hook is about one hoard.

Where it lives: `shared/shop.ts` (`GOODS`, `SHOP_RULES`), the worn goods in `RELICS` (`shared/growth.ts`, tier
"shop"), the hook's rule in `shared/grapple.ts` (used by the server and by the board's outline), the three abilities
at the end of `ABILITIES` in `shared/data.ts`.

## The Dune Sea (fights on the surface)
Four fights so far (a fifth, a brood of hydra young, is only met on the chart), each started from the lobby under "Or a fight on the Dune Sea" (with an expedition under way, put
the map away first; it is kept exactly as it is). Each is one room, the party starts fresh, and none is part of any
hive map: the hive learns nothing from it and it is not counted as a delve. Gold, gems and tonics are the party's real
ones. **Pirates alongside!** is the deck of the Felis Margarita against sand pirates (this section); **Something in
the sand!** is the fire hydra and **Go ashore** is an outcropping with things of earth and fire (the two sections after), and **The boiler's blown!** is
the stranded ship, held against three waves (the section after those).

- **The open sand** round both ships holds nothing up. Nobody can walk onto it or be placed on it. A hero who goes in is on a line: hauled
  straight back to the tile they left, 6d6 damage, flat on the deck. **The pirates work on lines too**: a pirate shoved,
  thrown or dragged in is hauled back the same way, 6d6 and flat (so the sand finishes only one that was nearly dead, and
  its purse stays on it). **A pirate officer** (a captain, the Commodore) is back aboard on her line unhurt, unless
  something had her helpless when she went in (held fast, rooted, asleep): then the sand batters her like a deckhand.
  Anything else that goes in is gone, with whatever it carried. What flies (Muddle on Bill) crosses it freely.
- **Under the open sky** the party sees the whole board. So once the fight is on, the DM's reinforcements can only come
  up through a hatch on the pirates' deck (in setup, anywhere on either deck).
- **The pirates** (the DM's palette shows them, and nothing of the hive): Sand Pirate (two cutlass swings), Musketeer
  (shoots across the gap), Harpooner (a hit drags a hero 2 tiles toward him: off the edge, if the sand lies between),
  Grenadier (two powder bombs a fight), and the Captain (two sabre cuts, pistols, Rally: +2 to hit for the crew within
  5; too heavy to be thrown more than 2 tiles). They are not Vir: no hive adaptations, no reagents left behind, and
  the hive's traps and ground cannot be laid on a deck. "Hidden ambush" still works in setup (+1 budget): a pirate lying
  low behind the cargo, unseen until it acts or Scholar's Insight finds it.
- **Their sounds** are recordings the game already had (steel, boots, gunshots, a blow on armour), chosen so that nothing
  about them sounds like the Vir. The same goes for the hydra (a bite, sand erupting, the pit fiend's fire and roar
  standing in for its own) and the things of earth and fire (a blow, a rush of flame, the cave-in for stone giving way). Nothing was recorded for them: a file named `death-pirate`, `spawn-pirate`, or after
  one of their abilities (`musket`, `harpoon`, `powderbomb`, `rally`...) in `sounds/` is used as soon as it is there.
- **The deck** is the same shape every time (her hull bow to the east, boilers aft, wheelhouse amidships, a paddlewheel
  housing each side); the pirates lie to the north or the south and their two boarding planks land in slightly
  different places.

Where it lives: `SITES` in `shared/data.ts` (the place, its room name, its roster of creatures, its extra budget) and
`generateSite` in `shared/mapgen.ts` (the deck). A new kind of surface creature is one more template and one more name
in a roster. Surface creatures are deliberately not in `SPAWNABLE` or `BOSSES`, so they never turn up in the hive.
The sinking rule is `overboard` in `shared/engine.ts`; a creature tagged `sandswim` is safe in the sand (the hydra,
its young, the earth elemental), and one tagged `pirate` is on a safety line (`elite` or `boss` with it: an officer). The DM's setting notes that all of this is built from are in `setting/firelands.md`.
Each place carries its own words (`SITES`: the banner, the name of the DM's turn, the end screen), its own boss if it
has one, and its own rule for where more can arrive once the fight is on.

### The fire hydra ("Something in the sand!")
The Felis Margarita lies alone in open sand, and a fire hydra is already there when the fight is built: free, one
only, played by the DM by hand like any boss. All numbers are a first pass.

- **Heads.** 450 health, five heads: every 90 health is a head, counted in an arc over its token (dark for a head it
  has lost). It bites once a turn for each head it has (2d6+5 and 1d6 fire, +12 to hit, at whoever is beside it; each
  bite can go to a different hero).
- **Growing back.** When its turn begins it mends 25, and a head comes back whenever that crosses a line. Not if it
  took any cold damage since its last turn: its stumps freeze (the lost heads turn ice-blue, and the journal says so
  both ways). Cold in the party: Zaxon's Frostbrand on every hit, and a sapphire fed to Knife Handle's sword.
- **Fire** only half hurts it (Fireball, Dynamite and a ruby still work, at half). Everything else in full.
- **Fire Breath**: once a turn on top of its bites, three times a fight; 7d6 fire within 2 tiles of a spot within 6,
  DC 17 for half.
- **The sand is its home.** It swims the open sand and can haul itself onto the deck. Thrown over the rail it simply
  swims (and as a boss it is thrown 2 tiles at most). Whoever it can bite can strike it back, even from the rail.
- **Dive**: twice a fight, from open sand, instead of biting that turn. Under the sand nothing can reach it and it
  grows nothing back; it comes up where it is the moment it bites or breathes. The players see the sand moving.
- **Its young.** The DM's budget here is small (12) and buys Hydra Hatchlings (cost 2; one bite). They are this
  game's addition, not the DM's: something for the budget to buy. Once the fight is on they come up on any tile of
  open sand, in plain sight.
- Left to itself (Auto-act selected, or the bots) it breathes on two or more heroes, bites whoever it can reach and
  climbs aboard for the rest. It never dives on its own: that is the DM's trick.

Where it lives: `HYDRA` and `headsOf` in `shared/data.ts`; `regrowHeads` and the `submerge` ability in
`shared/engine.ts`; the `hydra` branch in `shared/ai.ts`. It is deliberately not in `BOSSES`, so the hive never
deals it into a boss room.

### An outcropping ("Go ashore")
A rough island of bare rock in the open sand, different every time: pools of open sand inside it, boulders for cover,
loose scree (2 to cross), three fissures, and three gemstones lying in the rock for whoever is left to pick them up.
The party lands on the west side. Everything is in sight, so once the fight is on more can only come up at a fissure.
The DM's budget is 30. All numbers are a first pass, and so is putting earth and fire on the same rock: split them
into two places if they should not meet.

| | Cost | Health | Def | What it does |
|---|---|---|---|---|
| Dust Mephit | 2 | 26 | 13 | Flies (crosses the sand). Claws 1d8+3. Dies in a cloud of grit: heroes beside it are blinded through their next turn (4 worse to hit), DC 13. |
| Xorn | 5 | 85 | 18 | Sinks into the rock and comes up under someone with three blows (1d8+4 each). One the DM placed leaves a gem where it dies. |
| Earth Elemental | 6 | 150 | 17 | Two slams (2d8+7). Tremor once a fight: 3d8 within 2 and knocked prone, DC 15. Thrown 2 tiles at most, and it wades the open sand. |
| Magmin | 2 | 24 | 14 | Touch 2d6 fire and sets a hero alight (burning two rounds). Dies in a burst: 2d6 fire to heroes beside it, DC 13 for half. |
| Salamander | 5 | 95 | 16 | Hot spear with a reach of 2 (2d8+6 and 1d6 fire). Tail Coil twice a fight: 2d6 fire and held fast, DC 15. |
| Fire Elemental | 6 | 110 | 15 | Fast (8). Two touches (2d6+5 fire), each sets alight. Whoever strikes it hand to hand is burned 1d6 a blow. |

- **Earth** (the first three) is immune to poison. The elemental is at home in sand; a xorn on its feet is not.
- **Fire** (the last three) is immune to fire, so Fireball, Dynamite and a ruby do nothing to them, and takes half as
  much again from cold. The open sand smothers them like anything else: the pools are where to throw them.
- The hydra, by contrast, only resists fire. That difference is deliberate and easy to change (`resist` on each
  template: 0 is immune, 0.5 half, 1.5 half as much again).

Where it lives: the six templates and `SITES.outcrop` in `shared/data.ts`; `tryOutcrop` in `shared/mapgen.ts`;
`deathBurst` on a template, and `ignite`, `scalding`, `gemgut` and `blinded` in `shared/engine.ts`. No template is
named `elemental`: that name is Muddle's earth spirit (its picture and its sound).

### The stranded ship ("The boiler's blown!")
The DM's rule: the Felis Margarita is experimental, and when the party uses her speed to outrun an enemy, a roll of 1
means the boiler was pushed too hard. While it is mended she lies stranded, and the party fights **three waves of
progressively harder attackers** who take her for easy prey. The roll belongs to the chart of the Dune Sea, which is
not built yet; this is the fight, playable from the lobby in the meantime.

- **The place** is her deck alone in open sand: no second ship, no hatches. The open sand works as in the other fights.
- **Three waves of sand pirates.** The DM gets each wave's budget when it arrives, and nothing per round.

  | Wave | Budget | What it can bring |
  |---|---|---|
  | 1. Scavengers | 20 | Sand Pirates, Musketeers |
  | 2. A boarding crew | 28 | and Harpooners, Grenadiers |
  | 3. The captain's own | 38 | and the Pirate Captain |

- **When a wave comes.** The first is placed anywhere on her deck in setup. The next arrives the moment the deck is
  clear of the one before, or by itself 4 rounds after that one came, whatever still stands. The top bar counts it
  down for everyone and the journal says it at the end of each round.
- **Over the rail.** Once the fight is on, the DM brings pirates aboard on any free deck tile that touches the open
  sand, in plain sight. The party cannot block the rail: it is more than thirty tiles long.
- **A wave always gets its turn.** A wave that has just arrived cannot be "beaten" before the DM has had a turn to
  bring it aboard. If he brings nobody, the next wave comes (or the fight is won) when his turn ends.
- **Winning** is beating the third wave. Nothing is rested or refreshed between waves: once-a-room abilities stay
  spent, which is what makes the third wave the hard one.
- Bots (the DM's side on autopilot, landing each wave whole) lose about one fight in thirty, take about 13 rounds and
  end at about half health with one hero dropped along the way.

Not from the DM, and first-pass: that all three waves are sand pirates, the budgets, the 4 rounds, and that a wave
comes early when the deck is cleared. Where it lives: `SITES.stranded` in `shared/data.ts` (`waves`, `waveEvery`,
`rail`); `wavesOf`, `nextWave` and `atRail` in `shared/engine.ts`. Any surface place can be given waves the same way.

## How a room plays
- **Setup:** the DM spends the room's budget (spawns, hidden traps, terrain), then **Begin combat**. Every room already has
  two or three small treasures lying about. The DM can add more for free, and each one *raises* the budget (gold +1, reagent +2, gem +3):
  more loot for the party, more monsters to earn it.
- **Hero phase:** the four heroes act in any order (move, action, bonus action). The phase ends when all click End turn.
- **Hive phase:** the DM moves enemies by hand or hits **Auto-act minions** (bosses are always manual; select one and use its ability bar).
  Then spend income, spawn from darkness or tunnel mouths, and **End hive phase**.
- Clear the room (or **Concede**) to rest and descend. The last room holds a boss guarding a primordium node.
- Budget income arrives each round (hive time runs fast), so stalling makes the next wave bigger.
  A room starts with 14 budget, plus 2 for each room already cleared, plus a little for ambush, elite and boss rooms; income is 2 a round.
- **Tonics:** a reagent is a tonic, a bonus action: 35 HP for yourself, or for an ally beside you who is hurt or down
  (a **Tonic → name** button appears in the bar when there is one).
- **Downed heroes:** any healing (Healing Page, Mass Healing, a tonic from a friend beside them) gets a hero back up if they fell this round or last round.
  After that they are *fallen* and only Zidrani's **Last Page** (once a room) raises them. The hero's card says which. Everyone is back up for the next room.
- **Ping:** anyone can show the table a spot. **Alt+click** a tile, or press the 📍 button (or **P**) and then click. Everyone sees rings and
  your name there for a few seconds. It works on the hexes of the map too, and never moves or attacks anything.
- **Hover cards:** hover any ability, or anything in the DM's palette, for the full rule (cost, uses left, range, why it is greyed out).
  Hovering an ability also shows its reach on the board; abilities with no target (Scholar's Insight, Mass Healing, Blessed Margin,
  Iron Challenge) show the area they cover. While you aim an area spell its blast has a bright pulsing outline, everything in it is ringed,
  and a friend inside a harmful blast is marked FRIEND!.
- **On the board:** a climber on a tall wall wears a "▲ +2" badge (high ground: +2 to hit, +2 defense; Muddle keeps it on Bill's back).
  A restrained unit wears violet bands marked HELD with the rounds left.
- **The hive's turn** is played back one monster at a time, half a second apart (`MONSTER_BEAT` in `client/render.ts`); HP bars and
  falling heroes follow the playback instead of jumping ahead.
- **The guidance line** sits in its own strip above the board and never covers a tile.
- **The DM lets go of a selected unit** with Esc, a right-click on the board, or **✕ deselect** in the Selected panel, so a click on the
  board does not move a hero by accident.
- **Summoning has a ceiling:** nothing can call more brood while 8 or more maggotlings and egg sacs are on the field.
- **Freeing a held friend:** a hero who is restrained (the lich's Grasping Dead, the Warden's Clamp, a barbed snare) cannot move. Any ally
  standing beside them gets a **Free name** button in the bar: one action (one attack), the friend is loose and can move half their speed.

## Bosses
The last room of a delve draws one of four bosses (the Heart always has the Matriarch). The DM can also place any of them for free
from the palette, and plays them by hand. Numbers for the two new ones are first guesses; all of them are in `shared/data.ts`.
- **Maw of Sanspire** and **Hive Matriarch:** two actions a turn from a short bar (claws or lash, a wail, a brood call, hellfire or egg sacs).
- **Infested Lich** (260 HP): seven spells, two a turn: Grave Bolt, Bloom of Rot (area), Life Drain (heals him), Grasping Dead
  (restrains a hero through their next turn), Hollow Scream (fear), Raise the Hollow (two Hollow Archers) and Phylactery's Call
  (a bonus action: back beside his phylactery).
  - **The phylactery is what has to die.** It drops beside the tile he is placed on: 180 HP, in plain sight (nothing hides it, but
    it is under the same fog as everything else: the party sees it once it is in their sight). While he stands it is *warded* and takes half damage.
  - At 0 HP he **collapses** and leaves the board. The phylactery then takes full damage, and the top bar counts down: he **reforms
    beside it when the hive moves two rounds later**, at half health, with whatever spells he had left.
  - Break the phylactery and he is gone for good, standing or collapsed. A room is not won while a collapsed lich's phylactery stands.
- **Clockwork Warden** (520 HP, speed 3): a machine from Mechanus with the hive in its casing. It never acts at once. Each hive turn it
  **runs the two instructions queued the round before**, takes its short step, and then the DM **queues the next two** from its bar.
  Queued instructions lock to their tiles (measured from where it stands, so writing a program roots it for the turn) and are painted on
  the floor for everyone, numbered, until they run; the top bar reads them out too. A hero standing in one is ringed in red and warned
  in their guidance line. Whatever is locked is what gets hit, even if the Warden has been shoved since.
  - **Beam:** a line one tile wide in one of four directions, to the rock: 10d10 force (DC 17 half).
  - **Slam:** everything within 2: 8d8, and thrown 2 tiles on a failed save.
  - **Clamp:** the nearest hero in the 5×5 round it: 4d8 and restrained through their next turn (DC 17: no hold). Follow it with a Beam.
  - **Assemble** (3 a room): builds a Gear-Grub Drone on a tile within 3, unless someone is standing there (the party can block it).
  - **March:** up to 6 tiles in a straight line, trampling heroes (6d8, knocked aside, prone on a failed save). What is queued after it
    is measured from where the March ends. It stops short of a pit, a tall wall and the open sand round an outcropping (the sand
    since 2026-12-28: it used to march off the rock and stand on the sand unharmed).
  - **Repair** (2 a room): mends 60, unless the party deals it 40 or more between the queueing and the running.
  - **Rewrite** wipes this turn's queue. Slots left empty when the DM ends the hive's turn fill themselves, and its first two orders are
    written for it when combat begins, so every round is announced. **Auto-act selected** has it step and write its own program.
  - **No shelter up high, and no hiding:** Slam and Clamp reach a climber on a tall wall, and a Beam strikes the first tall wall it
    meets (and whoever is on it) before it stops. The Warden cannot be placed as a hidden ambush. The journal announces a program when
    the hive's turn ends, never while the DM is still writing or rewriting it.
  - **The infestation:** below two thirds of its health its second instruction reaches the players as "???" (not painted, not named in
    the journal; the DM still sees it). Below one third it also gets one unannounced Vir action a turn: Maggot Spray or Casing Splits.

## Heroes
An "attack" is one click on one enemy. A hero with several attacks can spread them over different enemies.
Every hero can **Dash**: give up every attack left this turn (at least one) to move again, up to their speed. Bonus actions are kept.
- **Knife Handle** - **three attacks a turn** with the Mimic Blade (feed gems for elements), from himself or his echo; Titan Shove uses one of them.
  **Action Surge** once a room for three more. Conjure Echo / Swap, free resurrection once per delve.
- **Fahar** - one Fel Shot a turn, and it is the biggest hit in the party (5d10+10, crit 18+ for triple dice, bonus vs demons).
  **Sneak attack** adds 5d6 once a turn when he fires from hiding, a friend stands beside the target, or the target is prone, restrained or frightened.
  Twin Revolvers (four shots that move to the next enemy when one drops, but never onto an egg sac unless he aimed at one), maneuvers, Slip Away,
  Cunning Dash (a bonus-action dash, twice a room). **Dynamite**, once a room: 6d8 fire in a 3×3 area up to 8 tiles away, DC 17 for half.
  It hurts friends, bursts egg sacs and flattens rubble.
  **Deft Hands** disarms a trap or makes a tile of acid, quicksand, spores or vapor safe; he spots hidden traps within 2 tiles and will not step on one.
- **Zaxon** - **two attacks a turn** with Frostbrand, **three while hasted**; Divine Smite, Iron Challenge, auras (+2 def nearby).
  **Eldritch Blast** is his one ranged option and a modest one, as on his sheet: three beams of 1d10 force at up to 12 tiles, for every attack
  he has left that turn (at least one). No smite or frost rides on it, and a plain click on a far enemy never fires it: pick it from the bar.
  **Spider climb:** only he can walk onto a tall wall (rock with bone rungs). Up there he has the high ground: +2 to hit and +2 defense,
  and nothing on the floor can follow him, though enemies beside the wall can still strike at him. Tall walls block sight like any wall.
  **Translocate** (a misty step, added 2026-12-05): a bonus action, **twice a delve** (the uses do not come back between rooms), to any
  open tile he can see within 6, whatever lies between. He keeps his attacks and his walk. It shakes off a hold (restrained, or sinking in
  quicksand), and he can step up onto a tall wall.
- **Muddle** (mercenary) - gnome druid with a staff. 120 HP, DEF 16, speed 5. Reworked on 2026-12-29 to match Virband3D: his spirits are
  creatures, and he has four shapes that each go into every other.
  As a gnome: **Thorn Whip** (3d6+6 at 6 tiles, and a hit drags the target 2 tiles toward him; brutes come 1, bosses none; a hit also sets every
  pack of his on that target, see below), **Conjure Animals** (twice a room), **Conjure Elemental** (once a room),
  **Plant Growth** (once a room: within 3 tiles for 4 rounds the Vir pay 3 movement a tile; it parts for the party),
  **Forest Remedy** (bonus action, 2d8+8, three a room, in every shape; it gets the freshly downed up, and mends a spirit).
  **A spirit pack** (Conjure Animals, a tile within 10) is a creature on the party's side: 45 HP, DEF 14, speed 8. The hive can attack it and
  kill it (at 0 it is gone: it is never down), it blocks the hive's way like a hero, and healing mends it. Nobody steers it. Once a round it runs
  at the nearest enemy the party has seen (one asleep counts 2 tiles farther off) and bites it and up to 2 more enemies beside the pack: 4d10
  slashing each, with no roll to hit (DC 18: half, and slowed). It goes at once when it is called if it can reach something; after that, when
  the party's turn ends, before the hive moves. Two packs at most: a third makes the one out longest leave. A pack does not show the party
  anything, never goes for what the party has not seen, ignores egg sacs and machines, and the party's own blasts pass through it.
  **Guard** (free, as often as he likes, in every shape, any distance): the nearer pack runs to a hero and keeps by them. A guarding pack goes
  only for enemies within 3 tiles of that hero, and once a round, when an enemy beside the pack strikes the hero it guards (hit or miss), it
  bites that one enemy. That answer is apart from its own turn, and Sutha's Sentinel does not answer the same blow.
  A **Thorn Whip** that hits calls every pack off guard and sets it on the target until that is dead: a pack that has not bitten this round
  goes at once, one that has goes next round.
  **The earth spirit** (Conjure Elemental, a tile within 8) is a creature too: 90 HP, DEF 15, speed 4, heavy, and the hive does not single it
  out. It walks for 3 rounds, the one it is called in included, and is gone as the fourth begins. Once a round it goes for the nearest enemy
  the party has seen and strikes one beside it: 5d8 bludgeoning (DC 18: half, and slowed); on a failed save the enemy is also restrained until
  the round ends. Thorn Whip and Guard are nothing to it.
  Every spirit goes when Muddle goes down, and when the room is won.
  **"Half, and slowed"**: every save against a druid's spell (the pack's bite, the earth spirit's fist, Bear Hug, Entangling Roots, Sunbeam)
  that succeeds takes half damage and costs the enemy 2 tiles of movement on its next turn (or off the rest of this one, if it was struck
  in the middle of it). One slow does not stack on another. Egg sacs and machines are not slowed.
  **His shapes.** Each bar has a button for each of the other three: a bonus action, with no limit, and his health, statuses and uses stay as
  they are. Held fast he can still change, but only where he stands. The tile has to hold the new shape (no bear on a tall wall, no gnome over a pit).
  **The bear** (still wearing the hat): DEF 16, speed 6, heavy, two attacks a turn; blades, points and blows do a third less to him, and the
  hive goes for him before anyone else. **Claws** (2d8+8 slashing) and **Bear Hug** (one attack, no roll: 3d8 bludgeoning, DC 18 for half and
  slowed; if it fails he has hold of it, restrained for as long as he is up, a bear, and beside it; each time the hive's turn begins it
  strains to get out, DC 18, and is free with its whole turn or crushed for 2d8 more; one at a time; bosses can be hugged, egg sacs and
  machines cannot). *Leaving the bear* throws every enemy beside him back 2 tiles (heavy ones and bosses 1), the hugged one first.
  **The spider monkey**: speed 7, DEF 17, two **Monkey Lance** attacks a turn (1d10+6 plus 1d8 piercing, 2 tiles of reach), and he climbs
  tall walls like Zaxon. *Leaving the monkey* is a free leap over anything: a free tile he can see within 4, or his own to stay.
  **On Bill the Bird**: speed 10, DEF 17, flying over pits, rubble, quicksand, acid, traps and open sand, with the lance and **Falcon Dive**
  (twice a room: land beside an enemy up to 8 tiles away for 3d10+6 and knock it prone). *Leaving Bill*, he is set down on a free tile
  within 5, or where he is. If he goes down in any shape he is a gnome on solid ground.
  He has no character sheet behind him, so these numbers are Virband3D's (its handoff note of 2026-12-29).
- **Borc** (mercenary) - firbolg druid in robes with a great cloud of green hair, and the best healer in the game. 130 HP, DEF 15, speed 6.
  Reworked on 2026-12-29 with Muddle: he makes his friends hit harder, and Lifebloom took the place of Rejuvenation.
  **Silver Beam** (at will, 12 tiles): 2d8 force + 2d8 radiant on one foe. A hit leaves it **moonlit** (3 worse on its saves until the round
  ends, so it goes before Roots, a Bear Hug or a Fireball) and **marked**: the next friend to hit it does 2d8 more, which spends the mark
  (a miss does not; Borc's own hits do not; it waits until the end of the next round).
  **Living Weapon** (bonus action, four a room, a friend within 10 or himself): for this round and the next every attack of theirs that hits does 1d8 more.
  **Lifebloom** (bonus action, three a room, a friend within 10 or himself): a flower waits on them for 4 rounds, and they have +2 defense
  while it does. When damage leaves them standing below 40% of their health (39% bursts it, exactly 40% does not) it bursts at once: 3d8+10
  healing, half as much again if Borc is a tree at that moment. It does not stop the blow that drops them, cannot be put on somebody who is
  down, and does nothing if the wait runs out. One flower to a hero: casting it again starts the wait afresh.
  **Regrowth** (action, three a room): 4d8+12 now and 6 a round for 3 rounds; it gets a freshly downed ally up.
  A trickle only mends the standing: it ends when its hero goes down and cannot raise anyone. A hero with one wears a breathing green ring
  and a "+N" by their health bar, and their card says what is running.
  **Entangling Roots** (action, three a room, 10 tiles, DC 19): 3d8 piercing and restrained for 2 rounds, and 3d8 more each time the hive's turn
  begins while the roots hold; on a save, half damage, no hold, and slowed. Every hit by a friend on what his roots hold does 1d6 more.
  Not on egg sacs or machines.
  **Tree of Life** (bonus action, twice a room) roots him as a tree: every heal he casts is half as much again (a trickle keeps the bonus it was
  cast with), DEF 17, speed 3, and no Silver Beam or Sunbeam. Friends within 2 tiles of the tree do 1d6 more with every hit, and heal 5
  at the end of each round if they are up and hurt. Roots, Living Weapon, Lifebloom, Regrowth and Recycle still work, and the tree alone has
  **Tranquility** (once a room): he and every ally within 4 tiles heal 3d8, half as much again. **Walk Again** (bonus action) changes him back.
  **What the druids add to a hit** (Living Weapon, the tree, the roots, the mark) is rolled as extra dice on a hero's attack that hits, all
  four together if they all apply, and doubled on a critical hit (doubled, never tripled). Spells that ask for a save, and the spirits'
  strikes, take none of it. The dice behind the log line say which was which.
  **Sunbeam** (action, once a delve): a beam of sunlight three tiles wide from him to the far wall, in one of four directions: 5d8 radiant and
  5d8 fire to every Vir in it (DC 20: half, and slowed). It passes over the party without harm, burns egg sacs to ash (nothing hatches), and each of its
  three lanes stops at its own rock. Aim it by moving the mouse over a lane: the outline shows what burns as far as the party has explored, and the beam carries on through any dark beyond, to the wall.
  **Recycle** (bonus action, once a delve): roll 1d6; that many of the reagents the party holds (never more than it holds) each stretch into two.
  The extra ones are reagents like any other, on the delve's report too. He needs at least one in the pack.
  (A fight saved before 2026-12-29 still loads: Muddle's old spirits are taken off the board with the castings given back, a Rejuvenation
  still running runs out as it would have, and the old buttons, Wild Shape, Call Bill, Gnome Again and Rejuvenation, are still known to the
  game though they are on no bar.)
  *Once a delve* means what it says: spent in room one, still spent in room four. On the hive map every hex's fight is a delve of its own, so there
  both come back each time the party goes in somewhere. He cannot raise the long fallen; that is still Zidrani's Last Page. He has no character
  sheet behind him, so every number is a first pass.
- **Sutha** (mercenary) - half-orc berserker, big, built like a powerlifter and far faster than she looks. 170 HP, DEF 16, speed 8, two attacks a turn.
  **Sharktooth** (at will): one cut with her shark-tooth sword for 2d8+7 slashing, and it tears deeper the less armour is in the way:
  +2 for every point the target's defense is under 19, up to +12. Nothing extra against a boss in plate; 12 more against a maggotling.
  **Heedless Attack** (free, any time in her turn, cannot be taken back): until her next turn every cut is 4 better to hit and crits on 18+
  (the Sentinel cut too), and every enemy is 4 better to hit her.
  **Whirling Teeth** (every attack she has left, twice a room): one Sharktooth cut at every enemy beside her. Egg sacs are left alone.
  **Rage** (bonus action, once a room, 4 rounds): half damage from everything but psychic, 3 more on every cut and every throw, and a third
  attack each turn (the first one at once). While it lasts she is **Unstoppable**: she cannot be restrained, slowed or frightened, and
  starting it breaks any hold already on her. A snare or quicksand she walks into still hurts and still ends that step, but she keeps
  the rest of her movement (2026-12-28). And she gets **Stuck In**: once in each of her own turns, dropping an enemy gives her her
  movement back and one more attack, to spend as the player likes.
  **Hurl** (one attack, three a room): she picks up an enemy beside her, anything but a boss, and throws it up to 5 tiles; a heavy one
  (a brute, a captain, anything a shove moves only 2 tiles) goes 2. Two clicks: the one to pick up, then where it goes. No roll to hit.
  At another enemy she can see: 2d8+7 bludgeoning to each, and the thrown one lands flat beside the other. At an empty tile she can see:
  it takes the 2d8+7 and lies flat. Into a wall: 3d8 more. Down a pit: the 6d6 fall as well. Into acid or magma: what that does. Out
  into open sand: gone, unless it flies, swims in sand or is a pirate on a line.
  **Get Out Here** (one attack): every burrowed enemy within 1 tile of her, under her own feet too, is hauled up into the open, and one of
  them gets a free Sharktooth cut. With nothing down there the attack is spent.
  **Blood in the Water** (bonus action, twice a room): she marks a wounded enemy she can see within 8 tiles. For 3 rounds her cuts do 2d8
  more to it and reckon its defense 4 lower for the thin-armour bonus. Her answer to a boss in plate.
  **Absolutely Not** (bonus action, twice a room): a bellow. Every enemy within 3 tiles is frightened for 2 rounds (4 worse to hit) unless
  it saves against DC 16, and every ally within 3 tiles, herself too, stops being frightened.
  **Long Leap** (once a turn, part of her movement): up to 5 tiles to any open spot she can see, over pits, acid and anyone in the way.
  **Sentinel** (always on, once a round): an enemy beside her that attacks anyone but her gets a free cut from the sword, and if it lands that
  enemy goes nowhere for the rest of its turn. It answers single-target attacks, not blasts and breaths. With the Vir Auditor's Whisper
  in her head she cannot cut the Auditor this way either (2026-12-28; the same holds for anyone's held Overwatch shot).
  **Relentless** (always on, once a delve; on a map with boons, once between camps): the blow that should have dropped her leaves her standing at 1 HP.
  She lifts a sealed gate on the hive map, as Knife Handle does. Her numbers are a first pass from a fifth-level sheet grown to stand beside the others.
- **Zidrani** - phantom-book spells: Page Cut, **Guiding Bolt** (7d6 radiant, three a room; the target glows, so the next attack on it gets +5 to hit and Fahar gets his sneak attack), Tome-Fireball, Binding Pages, Scholar's Insight (reveals stats/traps/burrowers), heals, Blessed Margin,
  and **Last Page**: raise a fallen ally within 2 tiles, once a room.

## Rewards and the hive's memory
- Remains dropped by Vir vaporize in 3 rounds; harvest them (bonus action, adjacent) for reagents (a reagent is a 35 HP tonic).
- Gems feed Knife Handle's sword. Gold, gems, reagents and per-hero stats persist in `saves/campaign.json`.
- **Gold follows the 2024 Dungeon Master's Guide** (the treasure tables in chapter 7), read by challenge rating and kept in gold pieces:
  - **Carried treasure:** every monster the DM places has coin on it, paid out when it dies. CR 0-4 (maggotling to soldier): 3d6 gp.
    CR 5-10 (priest, mage, brute, champion): 2d8 × 10 gp. A boss (CR 11-16): 2d10 × 10 pp, counted as 2d10 × 100 gp
    (this one row is from memory and was not confirmed against a copy of the table: check it against page 120 of your book).
    What hatches, bleeds out of a brute or is summoned mid-fight carries nothing. The DM's spawn list shows each monster's CR.
  - **A pouch** on the floor (the ones every room starts with, and the ones the DM places) is a dead delver's purse: 2d8 × 10 gp.
  - **A cache** on the hive map is a small hoard: 2d4 × 100 gp on the rim, 8d10 × 100 gp on the inner ring. A lore card's gift of gold is worth the same.
  - **A boss's hoard** is paid when its room is won: 8d8 × 1,000 gp (the book prints "× 10,000" beside an average of 36,000; the average only fits × 1,000).
  - Losing a fight still costs half the gold picked up in it. Gold buys nothing inside the game: it is for your table.
- After each delve the game proposes **adaptations** based on how the party fought (fire-heavy -> fire-resistant Vir, etc.). The DM approves them.
- **Copy tabletop summary** on the end screen exports the loot and stats as text for your real D&D game.

## DM tools
- Click enemy or hero to inspect. Teleport, +/- HP, remove, and budget +5 / +1 / −1 are in the right panel.
  The budget buttons are silent: players never see the budget and nothing is written to the log. Setting a hero to 0 HP downs them.
- **Undo** rewinds the last action (up to 40). **Concede room** ends a room instantly.
- **Abandon delve…** (right panel, and on the "Room cleared" window) ends the whole delve early. It asks which way:
  - **Retreat with the loot:** the summary screen appears. Loot and stats so far are kept, the hive may still adapt, it is not counted as a win and nothing is lost.
  - **Erase this delve:** back to the lobby as if it never started. Loot, spent gems and tonics, and stats from this delve are rolled back. Good for a test run.
  Neither can be undone. Players keep their heroes.
- **Seats:** a player who closes their page keeps their hero, so they get it back when they return; their card says **(away)**.
  In the lobby or on the map, click a hero a player holds to free that seat, or use **Reset all seats** to empty every seat
  and put everyone back at "Choose your hero". Nothing else changes (map, loot and campaign stay).
- Spawn rules after setup: only in darkness (tiles the party can't see) or on tunnel mouths. Ambush spawns start hidden.

## Adding a mercenary
Everything about a hero is in `shared/data.ts`:
1. Add its abilities to the ability list and a hero entry to the unit list (stats, `abilities`, `color`, and optionally `threat`, how much the Vir
   single it out, and `talents`, the barred map paths it opens for free with the journal line for each).
2. Put its id in `MERCENARIES`. It then appears in the lobby and the map's party list, can be seated, carries wounds on the map and has its own stats.
3. A hero that changes shape lists its other shapes under `forms` (their own ability bar, attacks a turn, speed, defense, extra tags).
   Traits are tags: `climber` (tall walls, no quicksand), `aura` (+2 defense to friends within 2), `godgift` (the free resurrection),
   `trapsense`, `sneak`, `books`, `flying`.
4. Pictures: `art/<id>.jpg` for the token and portrait, `art/<id>_<form>.jpg` for another shape, `art/<id>_mounted.jpg` while it rides,
   and `art/icon_<ability id in lower case>.jpg` for each ability button. Without them the game draws something simple itself.
A kit made of abilities the game already has needs no other code. A new kind of ability is a new `case` in `useAbility` in `shared/engine.ts`.
Borc's kit shows the other hooks: a heal over time is `param.hot: { amt, turns }` on a `heal` ability (or kind `hot` for one that is all trickle),
`healMult` on a form multiplies the healing its owner casts, `perDelve: true` makes an ability's uses last the whole delve, and a spell shaped
like a wide line uses `laneTiles` in `shared/program.ts` for both the server and the aiming outline.
A sound the engine asks for by name (`emit({ t: "sfx", name, special })`) tries a recording called `special` first, which is how Recycle and
Tree of Life have their own sounds and still fall back to the tonic's and the shape change's.
Sutha's kit shows three more: `param.rend: { under, per, max }` on an attack adds damage for every point the target's defense is under a mark;
a tag on the template can stand for something a hero does without being asked (`sentinel`, answered in `sentinelStrike`, and `relentless`, in `kill`);
and an ability that needs two targets (Hurl) sends the unit in `targetUnit` and the second one's tile in `target`, with the client holding the first click in `armed.first`.
Her second set (2026-12-27) adds: statuses she puts on herself or a target that the attack code reads (`heedless` in `hitBonus`, `blooded` beside `rend`);
`shrugOff` (which also asks for the sound `unstoppable`; Stuck In asks for `stuckIn` in `kill`), run whenever an action has been settled, which is how Unstoppable takes off whatever was just put on her without every source of
fear or restraint having to know about her; and Stuck In, which is answered in `kill`.
Plant Growth is the `ZONES` block in `shared/data.ts` (movement cost), with its size and duration on the ability.
Muddle's kit (2026-12-29) shows how a hero has creatures of his own and several shapes. A spirit is a template with the tag `spirit`
(`spiritpack`, `earthspirit`) whose one ability is its strike; Conjure Animals and Conjure Elemental (kind `callSpirit`) say which template,
how many at once and for how many rounds. A spirit is on the party's side but is no hero (`isSpirit`, and `isHero` leaves it out): nobody
is sent its turn, it gives no sight, and `spiritsTurn` plays it when the party's turn ends (`spiritAct`, `spiritTarget`, `spiritStrike` in
`shared/engine.ts`). His shapes are `forms` on his template; a form can carry `resist`, `threat` and `ridden` (the kit he has while
something carries him), and the twelve buttons are made from the `MUDDLE_SHAPE` table. What a save that succeeds does to an enemy is
`hobble`; a hold that lasts until something lets go (Bear Hug) is `grabBy` with `release` and `loosen`; and the dice a hero's hit gains
from Borc are all in `gifts`.

## Dev
- New to the code? Start with `AGENTS.md`: how the code fits together, the copies of the game and how to test without
  touching a game somebody is playing, the working rules, and why things are the way they are.
- `npm run build` (client), `npm run server`, `npm run check` (types), `npm run sim` (headless bot delves), `node scripts/nettest.mjs` (protocol test, server must be running).
- `npx tsx scripts/maptest.ts` checks the hive map: 1,000 generated maps (every hex reachable, nothing leaked to players), each map rule, and whole expeditions played by bots.
- `scripts/sliceart.ps1` cuts a sheet of several small pictures into separate files in `art/` (used for the hex and path icons).
- A room where only egg sacs are left now ends by itself (nobody has to walk round popping them).
- Auto-acting minions wade through quicksand or acid when it is the only way to the party, and still take a dry way round when one is close.
- `npx tsx scripts/balancetest.ts` checks the balance rules one by one (attacks, heal window and revive, sneak attack, traps, budget, treasure, brood ceiling).
- `npx tsx scripts/soundaudit.ts` lists what still has no recording in `sounds/`: abilities, monsters' deaths and roars, and every sound the code asks for by name.
- `npx tsx scripts/borctest.ts` checks Borc rule by rule (Regrowth's trickle, the tree and what it mends, Lifebloom, Living Weapon, the dice he adds to a friend's hit told exactly from the seeded dice, the silver mark, Roots, Sunbeam, Recycle, once-a-delve) and has bots play delves with him.
- `npx tsx scripts/muddletest.ts` checks Muddle rule by rule (his four bars, a spirit pack as a creature, how a spirit takes its turn and what it will not go for, Guard and Thorn Whip, the earth spirit's three rounds, the bear and his hug, every change of shape and what leaving each one does, and a save from before 2026-12-29 loading with the old spirits on the board).
- `npx tsx scripts/suthatest.ts` checks Sutha rule by rule (the sword against thin armour, Rage, the leap, Hurl at enemies, floors, walls, pits and sand, Sentinel, Relentless, Heedless Attack, Whirling Teeth, Stuck In, Unstoppable, Blood in the Water, Absolutely Not, Get Out Here) and has bots play delves with her.
- `npx tsx scripts/growthtest.ts` checks boons and relics: every boon and relic one by one in a bare room, the whole flow on a map, and that
  a map charted without them is unchanged. `maptest.ts` also plays its bot expeditions a second time with them switched on.
- `npx tsx scripts/surfacetest.ts` checks fights on the surface: 300 generated decks, the open sand, each pirate, that the hive and the
  surface keep to themselves, and whole deck fights played by bots (it prints how often someone goes overboard).
- `npx tsx scripts/hydratest.ts` checks the fire hydra (heads, growing back, cold, the dive, what arrives) and has bots fight it with
  four different parties; `npx tsx scripts/outcroptest.ts` checks 300 generated outcroppings, each of the six creatures, and bot fights.
- `npx tsx scripts/charttest.ts` checks the chart of the Dune Sea: 300 generated charts, one expedition at a time, arranging, sailing and
  days, every travel card, the boiler roll (and that taking a move back does not roll again), going ashore, the ports, the shifting sand,
  the hive inside the chart, and whole campaigns played by bots. `charttest.ts 8 6,10,14` plays 8 campaigns against hives of those ages.
- `npx tsx scripts/shoptest.ts` checks what gold buys: buying and every refusal, the worn goods in a fight, the long glass, the tables'
  odds, royal jelly and its addiction (the second-dose roll, the short rest, no rest without a dose, the week, waiting it out in port
  and in the hive), frost flasks, the grappling hook tried on every tile of a deck and in fogged hive rooms, and the swivel gun.
- `npx tsx scripts/audittest.ts` holds a check for every rules bug found in the audit of 2026-11-30: actions that are not the
  shape the rules expect, getting up or surfacing on a tile somebody stands on, knocked flat, held fast, reagents after a lost
  fight, waves on the timer, the echo over a pit, an unseen ambusher, a hive's nodes, a lore hex's gifts.
- `node scripts/servertest.mjs` starts its own server on a spare port with a throwaway saves folder (it never touches a game
  somebody is playing) and checks that nothing a browser or anything else on the link sends can stop it or spoil its game: paths
  that will not decode, frames that break the WebSocket protocol, rubbish messages, tiles that are not tiles, saves that will not read
  (a damaged one is kept aside; one the machine will not hand over stops the server from starting, so nothing is written over it).
- `npx tsx scripts/fuzz.ts [campaigns] [steps] [first seed]` plays random campaigns through the rule functions the server calls
  (legal moves, illegal ones, rubbish arguments, the shop's goods used in fights, fights won, lost and run from) and reports anything
  that throws, a number gone bad, two units on one tile, a refused move that changed something, or a chart or map where nothing can
  be done. `FUZZ_SAVE=<a saves folder>` starts every campaign from that save, to check an old save still plays. It prints what it
  found; "nothing found" is the pass.
- `npx tsx scripts/strandedtest.ts` checks the stranded ship: how each wave arrives (deck cleared, the count running out, a DM who
  holds back), coming over the rail, what players are told, and whole fights played by bots with three parties.
- `npx tsx scripts/bosstest.ts` checks the lich and the Warden rule by rule and has bots fight each boss alone; with `COMPARE=1` it also
  prints how the four bosses compare in a full room.
- `npx tsx scripts/dungeontest.ts` checks the three dungeons of the Dune Sea room by room (the Commodore's guns, the yearling, the efreet and
  the magma, the relics); `npx tsx scripts/dragontest.ts` checks Entheranax (the bargain, calling him into a fight, his lair and hoard). Both end
  with bot runs.
- `npx tsx scripts/roomtest.ts` checks the hive's rooms: 150 of each layout are sound (a dry way to every tunnel mouth, room to fight in),
  each is like its name, and players are never sent what lies in its pockets.
- `npx tsx scripts/tablefixtest.ts` checks the fixes after the first night (2026-12-15): straight paths that go round acid, the start box,
  gems that are a mystery until tasted, the dice behind each line of the chronicle. `npx tsx scripts/newrulestest.ts` checks the list of
  2026-12-22: overwatch, fleeing, captains and gun crews, the Vir Auditor, the hive's own boons.
- The review of 2026-12-28 changed six rules, each with a check in the script for its part of the game: the Warden's March stops at
  the open sand (`outcroptest`); the hive's boons, like the heroes', count only in a fight of the expedition (a hex of the map or a
  fight met on the chart) and no charge can be spent in a fight started from the lobby; a hero charmed by the Whisper holds an
  Overwatch shot or a Sentinel cut at the Auditor; when everyone still standing has called for the party to run, it runs, without
  a fresh call, even if the one who would not has only just fallen (`newrulestest`); a snare or quicksand does not take a raging
  Sutha's movement; and an action that is refused leaves the dice where they were (`suthatest`).
- `npx tsx scripts/zaxontest.ts` checks Zaxon's Translocate; `npx tsx scripts/enginetest.ts` is a few early checks (an ambusher is seen once it acts).
- The lich's rules are under "the lich and his phylactery" in `shared/engine.ts`; the Warden's under "the Clockwork Warden" there, with the
  shapes of its instructions in `shared/program.ts` (shared with the DM's screen, so the preview is what the server locks). A new boss
  goes in `BOSSES` in `shared/data.ts`; give it an `ai` branch in `shared/ai.ts` so the bots and Auto-act selected can play it.
- Click-bots (`scripts/clickbot.js`, run from the DM tab at a fresh lobby): `runBosses`, `runDelve`, `runAbandon`, `runMap`, `runGrowth`, `runChart`, `runSurface`, `runHydra`, `runOutcrop`, `runStranded`, `runMerc`, `runBorc`, `run`. `runShop` stands apart: it needs a purse of 51,000 gold and 100 reagents, so seed the test server's `campaign.json` before starting it.
- Rules engine is `shared/engine.ts`; abilities and enemies are data in `shared/data.ts`.
- The project is a git repository, published at `https://github.com/tellesus/virband` (public). The saves folders
  (`saves/`, `saves-test/`, `saves-playtest/`), `backups/`, `dist/`, `site/` and `node_modules/` are left out of it. `git log --oneline`
  lists the snapshots. Line endings differ from file to file: most are CRLF, some are LF (`client/render.ts` among them) and two notes
  are mixed. `git ls-files --eol <file>` says which, and an editing script should keep whatever a file has.
