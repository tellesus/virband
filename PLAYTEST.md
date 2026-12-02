# Virband Playtest Checklist

Goal: find what breaks or feels bad before a real game night. Take notes as you go; the "Report back" section at the bottom is what I need.

## Before friends join (DM, 10 min)
- [ ] Double-click `start.bat`. It should print a player link and a DM link ending `?dm=TOKEN`.
- [ ] Open the DM link in your browser. You should see the lobby with the DM controls.
- [ ] Open the player link in a second tab to check a player view loads.
- [ ] Remote friends: run `winget install Cloudflare.cloudflared` once, then `tunnel.bat`. Check the printed `https://...trycloudflare.com` link opens on your phone over mobile data (not your wifi).
- [ ] Share ONLY the player link in Discord. Keep the DM link (with the token) private.

## Join and lobby
- [ ] All 4 friends load the page and each picks a different hero.
- [ ] Two people clicking the same hero at once: does the second get a clear refusal?
- [ ] A friend closes the tab and reopens the link: do they get their hero back?
- [ ] A friend joins from a different device mid-delve: can they reclaim their hero?
- [ ] Friends can rename their hero/player.
- [ ] One player running the whole party (new 2026-11-19): on the player link click **Play every open hero**. In a fight, does ending one hero's turn move on to the next, and is it clear whose turn is on screen? Refresh the page mid-fight: all four should still be theirs.
- [ ] A friend picks a hero and closes the tab: on the DM screen that hero should say "(away)". Click it to free the seat, and try **Reset all seats** with someone still connected (they should land back on "Choose your hero").

## Delve flow (do a full 4-7 room delve)
- [ ] DM starts a delve. Setup phase: DM spends budget on spawns, traps, hazards, treasure.
- [ ] Players can NOT see the DM budget, hidden traps, or enemies outside their vision.
- [ ] Begin combat. Players act in any order; each hero acts once per round.
- [ ] Movement reach overlay and ability targeting are understandable without explanation.
- [ ] End players phase; DM phase: try the auto-act button for minions and manual control of a boss.
- [ ] Room cleared: harvest remains/reagents, loot screen, next room.
- [ ] Try Undo as DM. Try Concede on a room that's going badly.
- [ ] Listen to the recorded sounds: open `http://localhost:3000/soundcheck.html`, play each take, delete any file that sounds wrong. Then play a room and note anything too loud, too quiet or too long.
- [ ] Music: does the right piece play in the lobby, while setting up, in a fight, against the boss, and at the end? Is it too loud or too quiet under the effects? Does the ♪ button switch it off for one player only?
- [ ] Balance pass of 2026-11-18 (first-pass numbers, tune from play): is room 1 budget (14) enough for the DM? Is the last room still too rich?
  Do Knife Handle's three attacks and Zaxon's two feel right against a swarm? Is Fahar's rifle now the big hit it should be? Do the bosses still bury the party in maggotlings (they should stop at 8)?
- [ ] Let a hero go down and leave them two rounds: the card should change from "down" to "fallen", healing should be refused, and Zidrani's Last Page should raise them.
- [ ] Try **Abandon delve…** on a throwaway delve: "Erase this delve" should put everyone back in the lobby with the loot rolled back.
- [ ] Delve end: stats shown, hive adaptations proposed, DM approves.
- [ ] "Copy tabletop summary" produces something useful for your real D&D game.
- [ ] Close and restart `start.bat`: campaign/hive memory persists (`saves/campaign.json`).
- [ ] Close and restart `start.bat` in the middle of a room: the delve comes back where it stopped and every player still has their hero.
- [ ] Start a second delve the same night: do the adaptations show up?

## The hive map (new 2026-11-19, first-pass numbers)
- [ ] In the lobby click **Chart the hive**. Is it obvious what each hex is and which hexes join? Drag two hexes to swap them, change one from the panel, then **Begin the expedition**.
- [ ] Open the player link in another tab: the players should see fog, the Heart, the entrance and only the tunnels they have found.
- [ ] Click a Strange Place before the party gets there and rewrite it. Try **Save to library**, and try editing `lore.json` in Notepad.
- [ ] Walk the party: a cache, a nest (does the fight starting at once feel right?), a lore card, a barred path with the right hero and without.
- [ ] Lose a nest on purpose: the party should be back at its mouth at 30%, with the hive one generation older. Then **Make camp**.
- [ ] Claim two nodes and take the Heart. How many rooms and how many hours did the whole map take? (The aim is two or three nights.)
- [ ] Do hive generations bite too hard or not at all? (+1 DM budget a room each.) Is wounds-carry-over fun or just a camp tax?
- [ ] Close `start.bat` with the party mid-map and start it again: the map should be exactly as you left it.
- [ ] Zidrani's **Guiding Bolt**: does lighting a target up for Fahar's rifle feel as good as it does at the table?

## Added 2026-11-19 after the first solo run (first-pass numbers)
- [ ] **Dash** (every hero, last button, key 0 for Fahar and Zidrani): does trading your attacks for a second move fix Zaxon's legs? Is it too cheap that Knife Handle can swing twice and then Dash?
- [ ] **Fahar's Dynamite** (once a room, 6d8 fire, 3×3, range 8): worth giving up a rifle shot for? Too strong, too weak?
- [ ] Revolvers: when the target drops, do the spare shots leave egg sacs alone?
- [ ] **Tall walls:** hover one to read what it does. Stand Zaxon on one: his card should say "high ground: +2 hit, +2 def". Is that enough of a reason to climb?

- [ ] **Ping** (Alt+click a tile or hex, or 📍 / P then click): do people use it? Is the marker easy to spot, and does it last long enough?
- [ ] **Zaxon's Eldritch Blast** (three beams of 1d10, costs all his attacks): is it the weak "I have to do a ranged attack" option it is at the table, or too good / too bad? Does it make standing on a tall wall worth it?
- [ ] **The Heart's last room:** do the players notice the conduits and understand the surge warning? Which conduit do they break first, and is breaking them worth the time against a 400 HP Matriarch? Is a surge every 3 rounds too often? (All first-pass numbers.)

## Mercenaries, the party of four, and gold (new 2026-11-19, first-pass numbers)
- [ ] **Picking a party:** the lobby shows the four main characters and Muddle under "Mercenaries". Pick four with Muddle among them: does the fifth card say the party is full, and is it clear how to swap one hero for another?
- [ ] **The party locks:** chart a hive map, have everyone pick, press **Begin the expedition**. Does the question that names the party make sense? Afterwards, is it clear that those four are the party for the whole map?
- [ ] **Muddle as a gnome:** Conjure Animals onto a knot of Vir (twice a room now: two packs), then Send the Pack each turn (bonus action) and Thorn Whip a straggler into its reach. Is 4d10 once a round to everything beside it too much, too little? Is it clear where the pack can bite (the dashed square) and that it never hurts the party? As DM, does it feel fair that your minions run straight past it? Is Plant Growth (the Vir pay 3 a tile) worth his one cast?
- [ ] **Muddle as a spider monkey:** Wild Shape, Call Bill, Falcon Dive, two lance attacks. Is it clear from the bar and his card which shape he is in and that he is flying? Is flying over pits, quicksand and traps too strong? Does anyone use him to stand on a tall wall?
- [ ] **Out of reach:** park Muddle on Bill over the middle of a wide pit. Melee Vir cannot get to him there. Does the hive's autopilot waste turns trying, and is that too safe a perch?
- [ ] **Muddle's numbers:** he has no character sheet behind him. Too strong or too weak next to the four? Which hero did he replace, and what did the party miss without them?
- [ ] **Gold:** monsters now carry coin by challenge rating, pouches hold 2d8 × 10, map caches are small hoards and a boss room pays a hoard of 8d8 × 1,000. Do the amounts look right for your campaign? (The DM's spawn list shows each monster's CR and what it carries.)

## After the group playtest of 2026-11-21 (changed 2026-11-22; first-pass numbers where there are numbers)
- [ ] **Ping:** it was reported to drop every remote player. It could not be reproduced, on localhost or through a tunnel; the tunnel's own log shows it lost its connection twice that night (12:07 and 12:16 AM). Ping a few times with remote players connected. If anyone drops, note the time: `saves/connections.log` now records every ping, join and drop to the second, with the close code.
- [ ] **Tunnel:** `tunnel.bat` now uses `--protocol http2`. Any drops? A short one should show players only a small "reconnecting…" for a second; the big red window comes after 4 seconds offline.
- [ ] **Seats are kept:** with the expedition begun, a player clicks their own hero on the map's party list. They should be told it stays theirs. Free a seat yourself, walk into a fight: all four heroes should be there, the empty one marked "no player", and a player can press **Play … too**.
- [ ] **The hive's turn:** is half a second between monsters the right pace with eight or ten Vir on the board? Do HP bars and falling heroes now keep time with what is shown?
- [ ] **The guidance strip** above the board: does anyone miss it now that it no longer sits on the board? Is two lines enough on your screens?
- [ ] **Placing terrain** (acid, quicksand, rubble): the lag spike should be gone, for you and for players when new tiles come into view.
- [ ] **Hover cards:** hover abilities (greyed-out ones too) and everything in the DM's palette. Is anything still unclear? Does hovering Scholar's Insight, Mass Healing, Blessed Margin and Iron Challenge show their area clearly?
- [ ] **Aiming an area spell:** fireball centred on a friend: is the outline plain, and does the FRIEND! mark stop accidents?
- [ ] **Tonic for a friend:** stand beside a downed ally with a reagent in the pack: a **Tonic → name** button should appear. Too generous next to the healers?
- [ ] **High ground and restraint:** the "▲ +2" badge on a tall wall (Muddle on Bill too), and the violet HELD bands on a bound Vir: noticed without being told?
- [ ] **DM deselect:** Esc, right-click, or ✕ deselect. Enough, or do you still move a hero by accident?
- [ ] **Muddle's second pack:** two packs on one target is 2 × 4d10 a round for no action. Too much? (One line to make it one bite a round however many packs.)
- [ ] **Muddle's earth spirit** (Conjure Elemental): 8d8 and held, then 4d8 at the start of each hive turn until the Vir saves (DC 16). Worth his action? Fun against a brute? Does the DM feel robbed when a champion is held for three rounds? Should it be a creature the player moves instead of a spirit that stays put?

## Borc, the second mercenary (new 2026-11-27, first-pass numbers; the group played him, reported 2026-11-29 as "really good", no details yet)
- [ ] **Picking him:** he is under "Mercenaries" beside Muddle. Whose seat did he take, and what did the party miss?
- [ ] **Heals over time:** Rejuvenation (bonus action) and Regrowth both leave a trickle that mends at the end of each round. Does the green ring
      and the "+12" by the health bar make it clear who is being mended and by how much? Is healing after the hive has hit satisfying, or does it feel late?
- [ ] **Too much healing?** With Borc and Zidrani both in a party, can the hive still bring anyone down? Without Zidrani, do you miss Last Page?
- [ ] **Tree of Life:** worth giving up his beams and half his speed for heals half as much again and Tranquility? Does anyone stay a tree all fight?
- [ ] **Entangling Roots:** 3d8, two rounds held, 3d8 more each hive turn. "Reasonably strong", too strong on a champion, or wasted on bosses (they save on a 5)?
- [ ] **Sunbeam:** three lanes to the far wall, 10d8 in all, and it passes over the party. Did the outline make it easy to line up? Is once a delve the right price?
- [ ] **Once a delve on the hive map:** every hex's fight is its own delve there, so Sunbeam and Recycle come back for every nest. Recycle is then up
      to 1d6 extra tonics a fight. That is the rule as chosen (2026-11-28). Too generous in play? (The fallback: they come back only when the
      party makes camp, like Knife Handle's gift.)
- [ ] **Recycle:** does the party hoard reagents for it? Do the extra tonics make the DM's rooms too easy to shrug off?
- [ ] **His look:** the portrait, the tree and the nine icons were painted from the description (robes, big green afro). The painter gave him a mossy beard. Keep it?

## Two new bosses (new 2026-11-22, first-pass numbers; the group played them, reported 2026-11-29 as "really good", no details yet)
Place either from **Bosses (free)** in the palette, or let a boss room draw one.
- [ ] **Infested Lich:** his phylactery drops beside him. The players see it once it is in their sight (normal fog). Do they find it in time?
- [ ] While he stands the phylactery reads "WARDED: HALF DAMAGE"; when he drops it reads "REFORMS IN 2" and the top bar counts down.
- [ ] He comes back beside it two rounds later at half health. Did the party understand that the jar is the target? Did they split up?
- [ ] Is 260 HP for him and 180 for the phylactery the right race? Too easy to ignore him and break the jar through the ward?
- [ ] His seven spells: does the DM use most of them, or just two? Is Grasping Dead annoying or interesting?
- [ ] **Clockwork Warden:** its two orders are painted on the floor (amber 1, blue 2) and read out in the top bar. Can everyone read them?
- [ ] Does dodging feel like a puzzle, or is it trivial? (Use your other Vir to block the way out of a marked row.)
- [ ] Clamp, then a Beam through the held hero next round: does the party use **Free name** to pull them out?
- [ ] Does standing on the Assemble tile to block the drone occur to anyone?
- [ ] Below two thirds health the second order shows "???" to the players; below a third it gets Maggot Spray / Casing Splits. Does the
      fight get tenser, or just more random?
- [ ] DM: is queueing two instructions a turn quick enough? Did you use Rewrite, or leave slots empty for it to fill?
- [ ] **Their look and sound** (painted and recorded 2026-11-28): the lich, his phylactery, the Warden and its drone have paintings, and
      every ability of theirs has a button picture and a recording. Do the tokens read at a glance on the board? Is the Warden's start of
      combat (horn, roar, orders) too much noise at once?

## Boons and relics (new 2026-11-29, first-pass numbers and placeholder names; nobody has played them)
Chart a new map and tick **Boons and relics** before Begin (your current map was begun without them and stays that way).
- [ ] Is it clear to the players, without you explaining, that a claimed node means "everyone picks a boon"? Did anyone miss theirs?
- [ ] Were the three boons on offer a real choice, or was one always the obvious pick? Which did each player take?
- [ ] Any boon too strong at the table? My guesses for the ones to watch: Careful Fire (Fireball that spares friends), Second Surge,
      Second Stick, Second Sunrise (with "every fight" that is two Sunbeams a hex).
- [ ] Any boon nobody would take? (Bots do not tell me this.)
- [ ] Relics: did the table hand them round sensibly, and was "in the pack it does nothing" understood? Is three to a hero right?
- [ ] Three relic caches plus one per node boss gives about five or six relics by the Heart. Too many, too few?
- [ ] The Heart's hoard holds a relic the party can no longer use on this map. Fine as a trophy for the table, or pointless?
- [ ] DM: +2 budget a room per round of boons. Did the hive keep up with the party, fall behind, or pull ahead?
- [ ] The lich's shard comes back at a camp (like the gift), not every fight. Right call?
- [ ] "Copy relics for the table" and the tabletop summary: is the rarity and the one line per relic what you want to paste?

## The chart of the Dune Sea (new 2026-11-29, first-pass numbers; nobody has played it)
Lobby, "Chart the Dune Sea". It needs no hive map under way: finish or throw away the one you have first.
- [ ] Does the chart read at a glance: the two ports, the river, the scattered marks, the days on each place, the day rings?
- [ ] **The scattered layout (new 2026-11-30):** does it look like destinations out on the sand now, or is there still a shape to it?
- [ ] The players see six uncharted marks and learn what each holds from a day's sail off. Too little to plan with, or right?
- [ ] One travel card a day (5 quiet, 2 wrecks, 2 sights, 2 pirates, 1 brood in twelve). Too many fights on the way, too few?
- [ ] **Sailing anywhere (new 2026-11-30):** a straight course is 2 or 3 days and a card a day. Did anyone cut across, or is the ring still the better road? Is 3 days to the far marks the right price?
- [ ] The river run is two days and only one card. Should the quiet road stay quiet?
- [ ] Two or three things met on one long voyage, one after another: tense, or a slog?
- [ ] The boiler roll: a d20 the game rolls for everyone, a 1 strands the ship. Is "no other limit on outrunning" right?
- [ ] Each dungeon is one fight for now. Does winning one feel like it earned a boon for everyone?
- [ ] Days: a generation every 3. A full tour is about 13 days. Did the table feel the clock, or ignore it?
- [ ] The hive starts 6 generations old on a chart. Did anyone want to walk straight in on day one? How did that go?
- [ ] Boons won at sea do not raise your budget in the hive (only at sea). Fair to you?
- [ ] Rest in port costs a day; Celenthia's church at Midhaven mends wounds free but not Knife Handle's gift. Right split?
- [ ] The sand covers an outcropping each time the ship makes port. Did it matter, or was it just noise?
- [ ] Your cards (the Queen's audience, Midhaven, sights at sea): is the editor on the chart enough to write them?
- [ ] Walking into the hive and back out by the entrance hex: clear where the button is?

## What gold buys (new 2026-11-30; nobody has played it)
In either port, on the chart: the panel's Trade section.
- [ ] Prices by D&D rarity (400 / 4,000 / 40,000). Does your purse feel right against them? Is one of each per chart the right limit?
- [ ] **The grappling hook:** a bonus action, three times a room. Too often, too seldom? Should it cost movement instead?
- [ ] The hook's "high place": a tall wall in the hive; on a deck or a rock anything that stands up (tanks, wheelhouse, mast, boulder). Right?
- [ ] The long glass sights two days' sail instead of one. Enough to be worth 1,000?
- [ ] The swivel gun: one 6d6 line a fight, from a fixed spot at the rail. Did anyone walk over to it?
- [ ] Frost flasks hit friends too, like dynamite. Three a port call at 200: too cheap for stopping a hydra's heads?
- [ ] **Royal jelly addiction:** a second dose in a day rolls a d20, 10 or lower addicts. Is even odds what "can" meant?
- [ ] Addicted: no rest without a dose, a dose is half health only, 4 worse to hit, a week to clear. Did it bite, or did Celenthia's free mending let the party shrug it off?
- [ ] Wait out the withdrawal: only in port (days) or in the hive (a generation a night). Should the ship be able to lie up at sea?
- [ ] The tables: a d20 against the house, tie to the house. Fun, or noise?

## A fight on the Dune Sea (new 2026-11-29, first-pass numbers; nobody has played it)
Lobby, "Pirates alongside!". One fight on the deck of the Felis Margarita. (Put the map away first; it is kept.)
- [ ] Does the deck read at a glance: which ship is yours, where the planks are, what is sand?
- [ ] Is it clear that the open sand cannot be walked on, and what happens to whatever goes in?
- [ ] Titan Shove at the rail removes a pirate outright. Fun, or does it end the fight too fast? (A captain can only be thrown 2 tiles.)
- [ ] The harpooner dragging a hero overboard (6d6, back on deck, prone): frightening enough, too much, or a shrug?
- [ ] Bots win every deck fight in four or five rounds at a budget of 26. With you playing the pirates, is it a fight?
- [ ] Two planks, two tiles wide: do they make a good chokepoint, or does everything jam there?
- [ ] DM: reinforcements only at the three hatches. Enough ways to keep the pressure on?
- [ ] The pirates use recordings you already have (blades, boots, gunshots). Anything that sounds wrong for people instead of Vir?
- [ ] The five paintings and the title picture: do they fit your Firelands?
- [ ] If Knife Handle falls and his gift raises him, it throws every enemy within 2 tiles 3 tiles back. Beside a rail that can
      clear several pirates at once. A great moment, or too much?

## The fire hydra (new 2026-11-29, first-pass numbers; nobody has played it)
Lobby, "Something in the sand!". The ship alone in open sand; the hydra is already there. You play it by hand.
- [ ] Do the players understand the heads without being told: the arc of dots, a bite for each, the hover card?
- [ ] Does anyone find out about cold on their own (the journal says "Cold damage would have stopped it" every time it mends)?
- [ ] With Zaxon in the party his Frostbrand stops the regrowth every round he connects. Too easy an answer? Without him nothing
      in the party is cold unless Knife Handle has a sapphire: is 25 a round too much then?
- [ ] Bots with Zaxon win every time in about nine rounds and are hardly hurt; bots without him win about half. With you
      playing it (coming aboard after the healer, breathing on a knot of them), how does it go?
- [ ] Its bites only reach the tile beside it, so heroes who step back from the rail force it aboard. Good, or should the necks reach 2?
- [ ] Dive (twice, costs its bites that turn): did you use it? Did it feel fair from the other side?
- [ ] Hatchlings coming up anywhere in the sand: pressure, or just chores?
- [ ] Nine rounds is long. Should it have less health?

## An outcropping (new 2026-11-29, first-pass numbers; nobody has played it)
Lobby, "Go ashore". Bare rock in open sand, three gems lying in it, six creatures of earth and fire on your palette.
- [ ] Does the rock read at a glance: boulders, scree, fissures, the pools of open sand inside it?
- [ ] Earth and fire on one rock: right, or should they be two different places?
- [ ] Fire things are immune to fire (Fireball does nothing). Right, or should they only resist it like the hydra?
- [ ] The fire elemental burns whoever hits it hand to hand (1d6 a blow). Does that push Knife Handle and Zaxon off it, as meant?
- [ ] Throwing a fire thing into a pool of sand kills it outright; an earth elemental just wades. Did anyone use the pools?
- [ ] Dust mephit's grit (blinded, 4 worse to hit) and the magmin's burst: do they change who the party kills where?
- [ ] The xorn leaving a gem, and three gems lying about: too generous for one fight?
- [ ] Bots win every time and are hardly hurt, even at a budget of 30. They all come on foot with one kind of attack. Does it
      need something that shoots, or just more of them?

## The stranded ship (new 2026-11-29, first-pass numbers; nobody has played it)
Lobby, "The boiler's blown!". Your rule: a 1 on the roll to outrun breaks the boiler, and the party holds the deck
against three waves. The roll itself waits for the chart; this is the fight.
- [ ] Three waves of sand pirates (budgets 20, 28, 38; the captain only with the third). Is "progressively harder" right, or should
      a wave be something else (hatchlings out of the sand, things off an outcropping)?
- [ ] A wave comes when the deck is cleared, or 4 rounds after the last one at the latest. Did waves ever overlap? Should they?
- [ ] Nothing is refreshed between waves (Action Surge, Fireball, Sunbeam stay spent). Right for a punishment, or too mean?
- [ ] Bringing a wave over the rail anywhere, in plain sight: fair, or should there be a few boarding points the party can hold?
- [ ] About 13 rounds for bots. Is one fight that long welcome at the table, or should the waves be smaller?
- [ ] Does the top bar's count ("the next in 2 rounds, or sooner") tell the players what they need?

## The three dungeons (new 2026-12-01, your draft built as drawn; nobody has played them)
Only on a chart drawn from 2026-12-01: an older chart keeps one fight per dungeon. Every number is still the draft's.
- [ ] Three rooms a dungeon, one day for all three. Does a dungeon now feel like a place you went into? Too long for one sitting?
- [ ] **The Commodore's guns**: two lines painted across your deck, fired when the pirates' turn begins. Do players see them in
      time and get out of them? Does hitting her own pirates feel right, or should her guns spare them?
- [ ] **Price on Your Head**: +3 for every pirate against one hero for 3 rounds, twice a fight. Noticeable? Too much?
- [ ] **The yearling** before the hydra: does it teach the cold rule, or is it just another fight?
- [ ] **The efreet's magma**: three tiles a turn round the fissures. Does it push the party to press him, or just hurt?
- [ ] The stash, the salvage and the gems are not laid out again on a second try. Fair?
- [ ] The names (the Commodore, the efreet), the yearling, and one day per dungeon are still my picks: keep, rename or change.
- [ ] The relics: the Commodore's Flag, Hydra's Blood, the Brass Bangle. Worth having?

## Entheranax (new 2026-12-01, your design; nobody has played him)
Only on a chart drawn from 2026-12-01. Every number is mine except the price and the four rounds.
- [ ] **The meeting**: his card comes up in the first five days. Did the table argue about paying? Is 100,000 the right price
      for one call, against about 70,000 gold and a relic for raiding him?
- [ ] **Calling him in**: did the table settle whose turn he was without fuss? Did four rounds of him feel worth the gold?
- [ ] **His breath sparing the party** while hired (your yes): does it make him too easy to use well?
- [ ] **Through the sand**: free to go under, but only before he bites. Fun to play against, or frustrating?
- [ ] **Glass**: did anyone bait his breath across the sand to make a road? (My idea; take it out if it never matters.)
- [ ] **Charged ground**: two patches a turn, struck next turn. Did players step out? Too much on top of everything else?
- [ ] **The thief**: did anyone grab his gold mid-fight and regret it?
- [ ] **The sentinels**: nothing hides near them, lightning heals them. Did the party notice he can breathe through them?
- [ ] **Without Zaxon** my bots lose this lair almost every time. If your table has a night without him, warn them.
- [ ] The names Brotherhood's Camp, the Gallery and the Hoard, the relic (Stormglass Scale), and the lair as a seventh mark
      (rather than one of the six) are mine: keep or change.

## Hero checks (each player tests their own kit)
- [ ] **Knife Handle:** drop an echo, swap with it, attack from it; feed a gem to the sword; resurrection fires once when downed.
- [ ] **Fahar:** rifle at long range, revolvers up close, stealth works.
- [ ] **Zaxon:** haste gives an extra action; spider climb crosses tall walls; auras apply to nearby allies.
- [ ] **Zidrani:** books orbit and animate on casts; Lore reveals enemy info; fireball friendly fire; heals.

## Feel and balance (ask the table)
- [ ] Is a room taking too long? (Target: a few minutes each.)
- [ ] Was any room unfairly lethal? Which one, and what did you spend on it?
- [ ] Boss fight: is it a threat but beatable? Remember a fully-spent DM beat my bots every time; try spending about half.
- [ ] Any ability that feels useless or broken?
- [ ] Was anything confusing about the UI, such as what's clickable or whose turn it is?
- [ ] Any lag on friends' connections over the tunnel?

## Stress tests (optional)
- [ ] A player refreshes mid-turn.
- [ ] A player disconnects during the DM phase.
- [ ] DM refreshes using the DM link: control returns.
- [ ] Spam-click End Turn / abilities quickly.

## Report back
Send me:
1. Anything that crashed, froze, or showed a wrong state (what you clicked right before).
2. Rooms/fights that felt too easy or too hard, with the budget you spent.
3. Top 3 things that felt fun.
4. Top 3 things that felt annoying.
5. Tunnel result: worked or not, and any lag.
6. Server console errors: copy the text from the `start.bat` window if anything looks red.

## Fixed in the bug hunt of 2026-11-30: things you will feel at the table
These were bugs by the game's own text, but they change how fights go. Say so if any should go back to how it played.
- [ ] **Knocked flat now costs a hero half their next turn's movement.** It never did before: Tremor, the worm's Erupt, the Warden's March, a fall into a pit and going overboard all said "prone" and cost nothing. Too punishing now, or right? (The Sailor's Lifeline's "not knocked flat" now buys something.)
- [ ] **Restrained means no moving at all.** A held hero could still walk on Cunning Dash, Hasten or the Mainspring's movement; a held Vir could still take a tunnel, and a rooted worm could burrow away. No longer.
- [ ] **A lost fight takes half of what is still carried from it.** Tonics drunk during the fight are counted first, so the pack can no longer end below nothing (it could, and the save kept it).
- [ ] **A wave that arrives on the timer is owed one DM turn, not two**, so beating the last wave wins the fight at once.
- [ ] **A hero healed back up, or a worm surfacing, with somebody on their tile comes up on the tile beside it.** Two units could share a tile, and clicks on it then went to the wrong one.
- [ ] **An ambusher that has not shown itself cannot be shot by guessing its tile**, and taking one back in setup returns its full cost.
- [ ] **The echo cannot be conjured over a pit.**
- [ ] **A hive map keeps at least the two nodes the Heart needs** when you arrange it (one with fewer could never be won).
- [ ] **A long voyage's days pass one at a time** (you said to fix this). Before, all of a voyage's days were counted as she set out: pirates met on the first day of three were fought on day three, with the hive already bred, a withdrawal perhaps already over, the later days' wrecks already in the purse and the place she was making for already sighted. Now each day passes, then its card is drawn and answered, then the next day; she arrives (sights her neighbours, the sand shifts, the port's stock is fresh) only when the last day is done. The banner says "Day 1 of 3 out" and the journal "The first day out." One-day voyages play as they did. Does a three-day voyage with two fights on it now feel like three days?
- [ ] If `lore.json` or `campaign.json` will not read after a hand-edit, the game now keeps your file beside it (`...unreadable-<number>.json`) and tells you, instead of writing over it.
