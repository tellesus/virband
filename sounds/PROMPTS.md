# Virband sound list

> **Totals (2026-11-18):** 76 sounds, 248 files (six takes that came back silent or too faint were deleted). Music is separate: see `music/PROMPTS.md`.
>
> **Status (2026-11-18):** every sound below was generated with ElevenLabs "Sound Effects" (model v3, length on Auto,
> prompt influence 30%) and saved in this folder as `.mp3`, four takes each where all four came out usable.
> One generation gives four takes and cost about 67 credits; the 35 generations used about 2,350 of the account's 40,000.
> `banner`, `smite`, `click` and `slash` have three takes (one missed download each, or a silent take removed).
> After downloading from ElevenLabs, `scripts\movesounds.ps1` renames the files in Downloads and moves them here.
> Nobody has listened to them yet: open `http://localhost:3000/soundcheck.html` while the game runs to hear every take,
> and delete any file that sounds wrong.

To redo a sound: paste its prompt into ElevenLabs > Sound Effects, download the takes you like as MP3, and save them here
as `name.mp3`, `name_2.mp3`, `name_3.mp3`, `name_4.mp3`. Then refresh the game.

What was learned making these:

- With length on Auto, ElevenLabs follows a length written in the prompt ("about half a second", "about two seconds").
- Some takes come back nearly silent (three of the first four arrow takes did, and one click). The game ignores
  near-silent files, and the silent ones were deleted. Adding "loud and close up" to the prompt fixed the arrow.
- The game trims silence, evens out loudness and fades out anything that runs long, so none of that needs doing by hand.

## General sounds

| File | Prompt used |
|---|---|
| `squelch` | A heavy blade chopping into a large wet insect grub: one sharp wet crunch with a slimy splatter. Very short, about half a second. Close, punchy, dry, no reverb, no music |
| `thud` | Armored body hit: a heavy blunt impact on a person wearing plate armor, one deep body thud with a short metal clank. Very short, about half a second. Close, punchy, dry, no music |
| `slash` | Sword slash: a sword swung fast through the air, one sharp whoosh ending in a bright ring of steel. Very short, about half a second. Close, dry, no music |
| `rifle` | Rifle gunshot: a single shot from a heavy old lever-action rifle in a stone cave, a hard crack, a deep boom, a short rolling echo. About one and a half seconds. Western film style, no music |
| `revolver` | Two revolver shots, one right after the other, in a stone cave, sharp cracks with a short echo. About one second. Western film style, no music |
| `boom` | Explosion of fire magic in a cave: a deep sub-bass blast, a roar of flame, falling grit and debris. About two seconds. Cinematic, no music |
| `death` | Insect monster dying: a short gurgling shriek, then a wet burst and a splatter of slime. About one second. Creature sound design, no music |
| `crit` | Critical finishing blow: a huge bass impact, a bone crack and a sharp metallic ring, like a slow-motion film hit. About one second. Cinematic, no music |
| `whiff` | Missed swing: a weapon swung hard that hits nothing, one fast airy swish. Very short, about half a second. Dry, no music |
| `cast` | Dark magic bolt being thrown: a short rising hum then a sharp hissing release. Under one second. Dark fantasy spell, no music |
| `pages` | Pages of a magic book flying out fast: a rapid flutter of paper with a faint magical shimmer. About one second. No music |
| `whoosh` | Hurled spell: a deep rushing roar of air and fire building and flying away. About one second. Dark fantasy, no music |
| `heal` | Gentle healing spell: a warm soft choir-like swell with a few small glassy chimes. About one second. Calm, holy, no melody |
| `arrow` | Arrow shot from a longbow, loud and close up: a sharp twang of the bowstring and the fast whistle of an arrow flying past. Under one second. Punchy, no music |
| `down` | Warrior in armor collapsing to the ground: a pained grunt, a heavy fall of metal and body, then a low ominous drum hit. About one and a half seconds. No music |
| `spawn` | Something large pushing up out of wet ground: a slimy bulging squelch and a low growl. Under one second. Creature sound design, no music |
| `tele` | Ghostly teleport: a quick airy shimmer and a soft pop, cold and hollow. Under one second. Fantasy magic, no music |
| `loot` | Treasure pickup: a handful of gold coins and a gem dropped into a leather pouch. Under one second. Close, bright, no music |
| `banner` | Ominous war drum: a single deep drum hit with a low brass swell and a distant church bell. About two and a half seconds. Gothic western, dark |
| `bossdeath` | Colossal monster dying: a huge roaring shriek that breaks apart, then a deep rumbling collapse and wet bursts. About four seconds. Cinematic, no music |
| `claw` | Monster claw swipe, loud and close up: a fast vicious swipe of large claws tearing into flesh with a short animal snarl. Very short, about half a second. Creature sound design, no music |
| `skitter` | Large maggot crawling, loud and close up: a quick wet slithering squirm over sand with a few small skittering legs. Very short, about half a second. Creature sound design, no music |
| `step` | One footstep of a heavy boot on gritty sand and stone. Very short, a third of a second. Close, dry, no music |
| `click` | Tiny soft click of a small brass latch. Extremely short, quiet, dry, no music |
| `ambience` | (Looping switched on) Deep inside a huge living cave hive: a low dark drone, slow wet dripping, distant skittering and the faint breathing of something enormous. About twenty seconds, seamless loop, no music, no sudden sounds |

## Ability sounds

A file named after an ability replaces the general sound for that ability only (names in `README.txt`).

| File | Prompt used |
|---|---|
| `fireball` | Fireball spell launched: a crackling ignition and a roaring whoosh of flame flying away. About one second. Dark fantasy, no music |
| `bite` | Giant maggot biting: a wet lunge and a snap of many small teeth. Very short, about half a second. Creature sound design, no music |
| `acidSpit` | Creature spitting acid: a wet hawking gurgle, a spit, and a sizzling hiss. Under one second. Creature sound design, no music |
| `frostbrand` | Greatsword of ice striking: a heavy swing, a crack of ice and tinkling frost shards. Under one second. Fantasy, no music |
| `smite` | Holy smite: a heavy hammer-like strike with a bright burst of radiant energy and a short choir stab. About one second. No melody |
| `hellfire` | Ring of hellfire erupting from a pit: a deep demonic roar and a wall of flame bursting outward. About two seconds. Cinematic, no music |
| `wail` | Undead priest's wail: a hollow, echoing ghostly scream. About one and a half seconds. Horror, no music |
| `brood` | Bone horn blown deep underground: a low, rough, ugly horn call. About one and a half seconds. No music |
| `echoPlace` | Spectral double of a warrior appearing: a cold shimmering swell and a faint metallic ring. Under one second. Fantasy magic, no music |

## Second round: deaths, damage kinds, bosses, banners, flourishes, traps

Generated later the same day, three takes each (file names in `README.txt`). 43 more generations, about 2,900 credits.
Two prompts were refused or dropped by the site without an error and went through reworded ("Beast mauling" became
"Beast paw swipes", "Tunnel cave-in" became "Rockfall in a tunnel"); calm wording works better, as with the pictures.

| File | Prompt used |
|---|---|
| `death-maggotling` | Small maggot creature dying, loud and close up: a short shrill squeal cut off by a wet pop and splatter. Under one second. Creature sound design, no music |
| `death-unfurled` | Humanoid insect warrior dying, loud and close up: a hoarse rattling death cry that gurgles out, then a wet heavy collapse. About one second. Creature sound design, no music |
| `death-undead` | Skeleton collapsing, loud and close up: a dry rattling groan and a clatter of old bones falling into a heap. About one second. No music |
| `death-brute` | Huge beast dying, loud and close up: a deep bellowing roar that breaks into a groan, then a ground-shaking thud. About one and a half seconds. Creature sound design, no music |
| `death-imp` | Imp demon dying, loud and close up: a high shrill screech and a fiery pop with a hiss of smoke. Under one second. Creature sound design, no music |
| `death-eggsac` | Egg sac bursting, loud and close up: a taut wet membrane popping with a gush of thick fluid. About half a second. No music |
| `death-spitter` | Bloated acid creature bursting, loud and close up: a gurgling shriek, a wet burst and a long sizzle of acid. About one second. Creature sound design, no music |
| `death-burrower` | Giant worm dying, loud and close up: a deep rumbling groan and a long hiss as it collapses into sand. About one second. Creature sound design, no music |
| `death-pitfiend` | Towering demon dying: an enormous furious roar that turns into a scream, a blast of fire, then a rumbling collapse. About four seconds. Cinematic, no music |
| `death-matriarch` | Colossal insect queen dying: a piercing layered shriek, wet tearing and bursting, then a huge body crashing down. About four seconds. Cinematic, no music |
| `hit-fire` | Fire impact, loud and close up: a short burst of flame igniting on a body with a crackle. About half a second. No music |
| `hit-cold` | Ice impact, loud and close up: a sharp crack of ice and a quick crystalline shatter. About half a second. No music |
| `hit-lightning` | Lightning impact, loud and close up: a sharp electric zap and crackle striking a body. About half a second. No music |
| `hit-acid` | Acid impact, loud and close up: a wet splash and a fierce sizzle of acid burning. About half a second. No music |
| `hit-necrotic` | Dark curse impact, loud and close up: a hollow whispering whoosh and a dull deathly thump, like life being drained away. About half a second. Dark fantasy, no music |
| `hit-poison` | Poison impact, loud and close up: a wet hiss of venom and a quick thick bubbling. About half a second. No music |
| `hit-psychic` | Psychic impact, loud and close up: a sharp warbling mind-piercing ring with a short reversed whoosh. About half a second. No music |
| `hit-radiant` | Holy light impact, loud and close up: a bright shimmering burst with a short bell-like ring. About half a second. No melody, no music |
| `spawn-pitfiend` | Giant demon roar: a towering demon announcing itself with a deep furious roar and a rush of flames. About three seconds. Cinematic, no music |
| `spawn-matriarch` | Insect queen screech: a colossal hive queen announcing herself with a piercing layered shriek over a wet chittering rumble. About three seconds. Cinematic, no music |
| `banner-combat` | War horn blast: one deep brass war horn call with a heavy drum hit, a call to battle. About two seconds. Gothic western, no melody, no music |
| `banner-hive` | Swarm stirring: a rising swell of thousands of insects chittering and skittering with a low ominous rumble. About two seconds. Horror, no music |
| `banner-cleared` | Battle won sting: one bright church bell strike with a short proud brass chord and a final drum hit. About two seconds. No melody, no music |
| `hide` | Cloak swish, close up: a quick soft swish of a heavy cloak as someone slips into the shadows. About half a second. Dry, no music |
| `dash` | Sprint burst, loud and close up: quick boots scrambling on sand and a rush of air as someone sprints off. About half a second. No music |
| `haste` | Speed spell: a quick rising magical shimmer that accelerates like a clock winding up fast, ending in a bright ping. About one second. Fantasy magic, no music |
| `challenge` | Warrior battle shout, loud and close up: a deep metallic bellowing war cry from inside a steel helmet, with a sword struck once on a shield. About one second. No music |
| `feed` | Sword eating a gem, loud and close up: stone teeth crunching a crystal, a wet gulp, then a short magical glow. About one second. Fantasy, no music |
| `tonic` | Drinking a potion, close up: a cork pop, two quick gulps and a soft magical fizz. About one second. No music |
| `shove` | Titan shove, loud and close up: a huge armored shoulder slamming into a body with a heavy grunt and a rush of air. About half a second. Punchy, no music |
| `burrow` | Worm burrowing, loud and close up: sand and gravel churning quickly as something large digs down underground. About one second. No music |
| `erupt` | Ground eruption, loud and close up: something large bursting up out of sand and rock with a roar of flying debris. About one second. No music |
| `maul` | Beast paw swipes, loud and close up: a deep animal snarl and two heavy thumping swipes of huge paws. Under one second. Creature sound design, no music |
| `acidLash` | Tendril whip, loud and close up: a long wet tendril cracking like a whip, followed by a short acid sizzle. Under one second. Creature sound design, no music |
| `eggBarrage` | Slimy sacs launched, loud and close up: several wet thumps and splats as slimy sacs are flung through the air and land across a cave. About one and a half seconds. No music |
| `bless` | Blessing spell: a soft warm choir-like chord with a gentle chime, a protective ward settling over friends. About one second. No melody, no music |
| `bindingPages` | Paper binding spell, loud and close up: enchanted pages whipping around something and snapping tight like straps. About one second. Fantasy magic, no music |
| `fall` | Falling into a pit: a short startled shout fading downward, then a heavy thud on rock far below with a little echo. About one second. No music |
| `sink` | Quicksand, loud and close up: thick wet sand sucking and gurgling as something heavy sinks into it. About one second. No music |
| `snare` | Steel trap snapping shut, very loud and close up: a hard metallic clang and a rattle of chain and wire. About half a second. Punchy, no music |
| `spores` | Spore pod bursting, loud and close up: a dry puff and a hiss as a fungus pod bursts into a cloud of spores. Under one second. No music |
| `collapse` | Rockfall in a tunnel, loud and close up: a sharp crack, then rocks and sand tumbling down with a deep rumble. About two seconds. No music |

## Tips

- If one sound is too loud or too quiet next to the others in the game, tell Claude: loudness and the longest playing
  time per sound are each one line in `client/sfx.ts`.
- To go back to the built-in sound for something, delete all of its files.

## Third round (2026-11-19): the hive map, Guiding Bolt, Action Surge, Deft Hands

Two takes kept of each unless noted. Quiet wording ("soft", "whispering") came back too quiet to use three times; the louder rewrites below worked.

| Sound | Prompt |
|---|---|
| `map-move` | Marching boots crunching on gravel, four heavy steps of a group, very loud and close up, punchy, about one and a half seconds, no music (one take) |
| `map-reveal` | Fog parting with a soft airy whoosh and one low mysterious chime, a hidden place revealed, about one second, no music |
| `map-gate` | Massive metal gate forced open by hand, groaning and screeching metal then a heavy clang, about two seconds, loud and close up, no music |
| `map-rubble` | Dynamite blast in a tunnel followed by rubble and stones tumbling down, about two seconds, loud and close up, no music |
| `map-climb` | Rope thrown and pulled taut with a creak, then an iron spike hammered into rock twice, about one and a half seconds, close up, no music |
| `map-camp` | Campfire crackling warmly with a few pops, about two seconds, close up, no music |
| `map-stir` | Swarm of giant insects chittering loudly, a sudden rising swell of clicking and rustling that fills a cave, very loud and close up, about two seconds, no music (one take) |
| `map-lore` | Magical chime, bright glass bells ringing out clearly with a shimmer, loud and close up, about one and a half seconds, no music |
| `map-force` | Shovels and pickaxes digging through rock and sand, hard labour, about two seconds, close up, no music |
| `map-begin` | Heavy stone door grinding open and a cold wind rushing out, about two seconds, loud, no music |
| `guidingbolt` | Radiant bolt of holy light, a bright shimmering zap with a bell-like ring streaking away, about one second, loud and close up, no music |
| `surge` | Heroic burst of energy, a fierce short battle shout with a rush of wind and a ringing sword, about one second, loud and close up, no music |
| `disarm` | Lockpicks and small tools clicking, a mechanism carefully disarmed with a final soft click, about one second, close up, no music (one take) |

## Fourth round (2026-11-19): the Heart's device, the ping, Eldritch Blast

| Name | Prompt |
|---|---|
| `banner-surge` | Clockwork time surge, a huge brass machine pulses with one deep boom followed by a rush of rapidly accelerating ticking gears, about two seconds, very loud and close up, punchy, no music |
| `banner-windup` | Winding mechanism, a giant clock spring being wound tight with heavy ratcheting metal clicks that speed up and rise in pitch, about two seconds, loud and close up, tense, no music |
| `banner-silent` | Machine powering down, a huge brass engine grinding to a halt, gears slowing, a long descending metallic groan and one final heavy clunk, about three seconds, loud and close up, no music |
| `death-conduit` | Brass machine shattering, a metal pylon smashed apart, gears and springs bursting out and clattering on stone with a crackle of electric sparks, about one and a half seconds, very loud and close up, punchy, no music |
| `ping` | Bright signal chime, two quick clear rising bell notes like a sonar ping, about half a second, loud and close up, clean and dry, no music |
| `eldritchblast` | Eldritch energy blast, a crackling beam of dark arcane force fired three times in quick succession, sharp zaps over a low hum, about one second, very loud and close up, punchy, no music (came back four seconds long; the game plays the first 2.4) |

The three `banner-*` sounds play with the TIME SURGE, THE DEVICE WINDS UP and THE DEVICE FALLS SILENT banners. `banner-silent` has one take.

## Fifth round: Muddle (2026-11-19)

Each prompt ended with "very loud and close up, punchy, no music". About 68 credits a generation, four takes each.

| File | Prompt |
|---|---|
| `growth` | Thorny vines and roots bursting up out of dry ground, creaking wood, snapping twigs and rustling leaves, about one second |
| `shape` | Shapeshifting spell, a quick magical whoosh of swirling leaves and a bright shimmer ending in a soft pop, about one second |
| `mount` | Falcon screech, one piercing hawk cry followed by a heavy flap of large wings, about one second |
| `thornwhip` | Vine whip crack, a long thorny plant whip lashing through the air and snapping hard, about half a second |
| `monkeylance` | Wooden spear thrust, a fast jab with a small wooden lance, a sharp woody impact, about half a second (two of the four takes were too quiet and were dropped) |
| `falcondive` | Bird of prey diving, a fast rushing swoop of wings and air ending in a heavy thudding impact, about one second |
| `pack` | Ghostly wolf pack howl, three spectral wolves howling together with an eerie airy echo, about one and a half seconds, very loud and close up, no music (2026-11-20, for Conjure Animals) |

## Sixth round: Borc (2026-11-28)

Eight generations, four takes each, 67 credits a generation (536 in all; 18,045 left afterwards). Each prompt ended with
"very loud and close up, punchy, no music" unless shown otherwise. The blast or the chime comes first in each prompt on purpose:
the picture on the board follows the sound by a sixth of a second, so a sound that winds up before it lands would be late.

| File | Prompt |
|---|---|
| `silverbeam` | Moonlight beam strike, a column of silvery arcane light slams down with an instant bright crystalline crack and a deep thump, then a short shimmering ring, about one second |
| `rejuvenation` | Nature healing spell, a quick bright rising shimmer of chimes with a rustle of fresh leaves, about one second, very loud and close up, clear and punchy, no music |
| `regrowth` | Blooming flower spell, a warm magical swell that opens at once into bright bells with a rush of leaves and one deep resonant note, about one and a half seconds (take 1 was too quiet and was dropped; the other three are on the quiet side) |
| `entanglingroots` | Roots bursting from the ground and coiling tight around a creature, cracking earth, creaking twisting wood and a hard squeezing crunch, about one and a half seconds |
| `treeform` | Tree growing rapidly, deep groaning and creaking of thick wood stretching, bark cracking, then a full rustle of leaves, about one and a half seconds |
| `tranquility` | Wave of healing magic, a wide warm swell of shimmering tones and wind chimes washing outward, bright and full, about two seconds, very loud and close up, no music (take 2 was too quiet and was dropped; the other three are on the quiet side) |
| `sunbeam` | Sunlight beam blast, a massive searing ray of solar fire erupts instantly with a huge roaring burn that sustains and then fades in a bright ringing tail, about two and a half seconds, very loud and close up, powerful, no music |
| `recycle` | Alchemy bubbling, slimy remains dissolving with a wet fizz into bubbling liquid, then small glass bottles clinking and a cork pop, about one and a half seconds |

Entangling Roots used to borrow `growth` (Muddle's Plant Growth) on top of the ordinary spell sound; with its own recording it plays that alone.

## Seventh round: rounding out (2026-11-28)

Twenty-nine generations, four takes each, 67 credits a generation (1,943 in all; about 16,100 left afterwards). None was refused.
Unless shown otherwise each prompt ended with "very loud and close up, punchy, no music". `npx tsx scripts/soundaudit.ts` lists what is still unrecorded.

| File | Prompt |
|---|---|
| `tranquility` (again) | Ethereal choir swell, angelic wordless voices and a glass harp bloom at once into one shimmering major chord with a rising harp glissando and airy chimes, heavenly and musical, about two and a half seconds, loud and clear, close up (replaces the sixth-round takes, which he found not ethereal or musical enough; no "no music" this time) |
| `elemental` | Earth golem rising, heavy boulders grinding and rumbling up out of the ground then a huge stone fist clenching with a crunch, about one and a half seconds |
| `freed` | Yanking free of bindings, a strained grunt of effort as roots and tendrils tear and snap apart, about one second |
| `trickle` | Quick green sparkle, three tiny bright bell notes with a leafy flutter, about half a second, very loud and close up, clear, no music |
| `burstopen` | Abdomen splitting open, a huge bloated insect body ruptures with a wet tearing rip and a gush of slime and squealing larvae pouring out, about one and a half seconds |
| `progbeam` | Laser cannon blast from a brass automaton, an instant searing energy beam with a deep electric hum and crackle, about one and a half seconds |
| `progslam` | Piston slam, a colossal iron fist hammers the stone floor with an instant huge metallic boom and a rattle of gears, about one second |
| `progclamp` | Vise clamp snapping shut, heavy iron jaws slam closed with a sharp clang then a ratchet tightening, about one second |
| `progassemble` | Assembling a small robot, quick ratchets, bolts driven in, plates snapping together and a little servo whir starting up, about one and a half seconds (takes 1 and 2 were too quiet and were dropped) |
| `progmarch` | Juggernaut charging, a huge iron machine stomps forward with three thunderous metal footfalls, grinding gears and steam, about one and a half seconds |
| `progrepair` | Repair welding, bright sparking arc welder bursts, a rivet gun hammering three times and a steam hiss, about one and a half seconds |
| `progannounce` | Punch card reader chattering, a fast mechanical ticker clatter then two flat brass tones like a machine announcing orders, about one and a half seconds, very loud and close up, no music |
| `spawn-warden` | Gigantic automaton powering up, a deep rising mechanical drone, gears engaging and a blaring metallic foghorn bellow, about three seconds, very loud, powerful, no music (came back on the quiet side) |
| `death-warden` | Destruction of a giant machine, a boiler bursting, an enormous metal structure groaning and collapsing in a long crash of gears, plates and springs, about four seconds, very loud, powerful, no music |
| `death-drone` | Little robot breaking, a small clockwork drone smashed apart with a metallic crunch, a spring twang and a dying buzz, about one second |
| `dronesaw` | Buzz saw attack, a small circular saw revving up and biting into armor with a harsh metallic screech and sparks, about one second (take 3 was too quiet and was dropped) |
| `glitchspray` | Pressurized spray of slime, a ruptured pipe blasting out a hissing wet jet of squirming maggots and steam, about one second |
| `glitchburst` | Metal casing splitting open, a riveted iron plate tearing and popping loose then wet squirming things spilling out and skittering, about one and a half seconds |
| `spawn-lich` | Lich awakening, a dry ancient undead sorcerer rasps a long rattling hollow breath that swells into a chilling echoing moan over a low drone, about three seconds, very loud, powerful, no music |
| `death-lich` | Final banishment of a lich, a long hollow wail tearing apart into dust with a deep imploding boom and scattering bones, about four seconds, very loud, powerful, no music |
| `lichcollapse` | Bones clattering down, a robed skeleton falls apart into a heap of bones and dust and a breathy spirit whooshes away, about one and a half seconds |
| `death-phylactery` | Crystal urn shattering, a glass and bone reliquary bursts with a sharp crash, tinkling shards and a released ghostly wail fading away, about two seconds |
| `gravebolt` | Necrotic bolt, a cold hissing missile of grave energy launched with a sharp hollow crack and a dry whispering trail, about one second |
| `rotbloom` | Wet glob lobbed through the air, a sloppy rotten mass flung with a heavy whoosh and a trailing buzz of flies, about one second (the throw only: the ordinary explosion follows when it lands) |
| `lifedrain` | Vampiric siphon, life force sucked out in a reversed breathy whoosh with a low throbbing hum and a faint gasp, about one and a half seconds |
| `graspingdead` | Hands of the dead bursting from the earth, dirt crumbling, dry bony fingers scrabbling and clutching tight with creaking bone, about one and a half seconds |
| `hollowscream` | Banshee scream, an instant piercing hollow shriek from a dead throat that echoes through a cavern, about one and a half seconds, very loud and close up, no music |
| `raisehollow` | Summoning skeletons, a low chanted incantation then bones rattling and assembling as two skeletons rise from the ground, about two seconds, very loud and close up, no music |
| `phylacterycall` | Soul pulled back, a reversed ghostly whoosh rushing inward and snapping shut with a glassy chime, about one second |

## Eighth round (2026-12-01): the Dune Sea, the shop's gear, the ship

Recorded after the DM said "Also you can use credits to make the sounds". Until then the pirates, the hydra and the
elementals borrowed the hive's recordings (an insect's death cry, the pit fiend's fire and roar, the cave-in).
31 generations, about 2,100 credits; 14,024 left on the account afterwards.

| File | Prompt used |
|---|---|
| `death-pirate` | Pirate death cry: a rough man's short pained shout cut off, then his body hitting wooden deck boards with a heavy thud. About one second. Very loud and close up, punchy, no music |
| `spawn-pirate` | Pirates boarding: an iron grappling hook clanking onto a wooden rail, then heavy boots thumping onto deck boards and a gruff shout. About one and a half seconds. Very loud and close up, no music |
| `death-beast` | Reptile beast dying: a young serpent's hissing shriek fading as it slides down into dry sand with a soft rushing hiss. About one second. Very loud and close up, creature sound design, no music |
| `spawn-beast` | Serpent bursting out of dry sand: sand erupting and pouring off scales, then a sharp reptile hiss. About one second. Very loud and close up, punchy, no music |
| `death-stone` | Stone creature crumbling: a rock golem breaking apart, cracking stone and a cascade of rubble and gravel hitting the ground. About one and a half seconds. Very loud and close up, no music |
| `spawn-stone` | Rock grinding open: heavy stone slabs grinding and splitting apart, a deep rumble, gravel trickling. About one and a half seconds. Very loud and close up, no music |
| `death-flame` | Fire creature dying: a living flame guttering out with a sharp hiss of steam and a last crackle of embers. About one second. Very loud and close up, no music |
| `spawn-flame` | Flames roaring up from a crack in the rock: a burst of fire whooshing upward with crackling embers. About one second. Very loud and close up, punchy, no music |
| `spawn-hydra` | Hydra rising out of the sand: several huge reptile roars overlapping from many throats, sand pouring off a giant body, a deep rumble. About three seconds. Cinematic monster, very loud and close up, no music |
| `death-hydra` | Hydra death roar: a huge many-voiced reptile roar breaking into gurgles, then a massive body collapsing into sand. About four seconds. Cinematic monster, very loud and close up, no music |
| `spawn-captain` | Pirate captain arriving: a flintlock pistol fired into the air, then a woman's commanding battle shout and her crew cheering. About two seconds. Very loud and close up, no music |
| `death-captain` | Woman pirate captain falling: a fierce woman's pained cry, a sabre clattering on wooden deck boards, a heavy fall. About one and a half seconds. Very loud and close up, no music |
| `musket` | Flintlock musket shot: a flint snap, a hiss of the priming pan, then a deep heavy black-powder boom with a short echo. About one and a half seconds. Very loud and close up, no music |
| `captainPistol` | Flintlock pistol shot: a quick flint click and a sharp black-powder bang, short and punchy. About one second. Very loud and close up, no music |
| `harpoon` | Harpoon throw: a heavy barbed harpoon thrown hard, rope whizzing out behind it, a solid thunk as it strikes. About one second. Very loud and close up, punchy, no music |
| `powderBomb` | Grenade blast: a fizzing fuse sputtering, then a sharp loud bang of a black powder grenade bursting, clay shards rattling. About one and a half seconds. Very loud and close up, punchy, no music (the first wording, "Black powder bomb: a short fizzing fuse...", came back near-silent four times out of four) |
| `rally` | Pirate rally cry: a captain bellowing a war cry and a crew of rough sailors roaring back and banging their weapons. About two seconds. Very loud and close up, no music |
| `hydraBite` | Huge reptile jaws snapping shut: a giant serpent's bite, a crunch of teeth and a short hiss. Under one second. Very loud and close up, punchy, no music |
| `fireBreath` | Monster fire breath: a huge roaring gout of flame blasting out of a beast's throat, crackling fire. About two seconds. Very loud and close up, no music |
| `sandDive` | Giant serpent diving into sand: a huge body plunging into dry sand with a deep rushing hiss, sand pouring after it. About one and a half seconds. Very loud and close up, no music (three takes: one came back too faint and was deleted) |
| `stoneSlam` | Stone fist slam: a massive rock fist smashing down, a deep crunching impact and a spray of gravel. Under one second. Very loud and close up, punchy, no music (three takes: one came back too faint and was deleted) |
| `tremor` | Earthquake tremor: the ground heaving under your feet, a deep rumble and cracking rock for a moment. About two seconds. Very loud and close up, no music |
| `flameTouch` | Fiery touch: a burning hand striking a person, a sharp sizzle and a whoomp of flame. Under one second. Very loud and close up, punchy, no music |
| `grapple` | Mechanical grappling hook launch: a spring-loaded gun firing a hook, a steel cable whirring out, a clank as it catches, then a fast whoosh of swinging. About two seconds. Very loud and close up, no music |
| `frostFlask` | Frost flask shattering: a glass bottle smashing, then a crackling burst of ice freezing over. About one second. Very loud and close up, punchy, no music |
| `swivelGun` | Small deck cannon firing: a swivel gun's sharp heavy boom and a scatter of grapeshot whistling away. About one and a half seconds. Very loud and close up, no music |
| `map-sail` | Steam paddlewheel ship under way: two big paddlewheels churning through sand, a rhythmic chuff of steam and a hiss from the stacks. About two seconds. Very loud and close up, no music |
| `map-boiler` | Steam boiler bursting: a loud metallic bang, a scream of escaping steam and rattling pipes. About two seconds. Very loud and close up, no music |
| `map-boon` | Power awakening: a deep resonant magical swell rising into a bright shimmering chord. About two seconds. Very loud and close up, no melody |
| `map-relic` | Ancient relic found: a heavy stone lid grinding open and a deep mystical chime ringing out. About one and a half seconds. Very loud and close up, no music |

## Ninth round (2026-12-01): the three dungeons

The Commodore, her guns, the efreet and his fire. 11 generations, about 740 credits; 13,288 left afterwards. All 44 takes
passed the loudness check.

| File | Prompt used |
|---|---|
| `spawn-commodore` | Commodore arriving: a cannon fires a salute, then a fierce woman's commanding battle cry and a crew of sailors roaring back. About three seconds. Very loud and close up, no music |
| `death-commodore` | Commodore falling: a proud woman's last defiant shout, a heavy sabre clattering on wooden deck boards, then the crew falling silent. About two seconds. Very loud and close up, no music |
| `spawn-efreet` | Efreet rising: a huge column of fire roaring up out of rock, and a deep booming laugh from a giant genie. About three seconds. Cinematic, very loud and close up, no music |
| `death-efreet` | Efreet banished: a great roar of flame collapsing into a whirl of sparks, a fading booming cry, then the hiss of cooling rock. About three seconds. Cinematic, very loud and close up, no music |
| `broadside` | Cannon broadside: a ship's cannon firing a heavy shot, a deep boom, a whistling cannonball and a crash of splintering wood. About two seconds. Very loud and close up, no music |
| `layGun` | Running out a cannon: heavy iron cannon wheels rumbling over wooden deck boards and a ramrod clank. About one and a half seconds. Very loud and close up, no music |
| `priceOnHead` | Bounty called: a bag of gold coins slammed down with a heavy jingle, and a woman shouting a sharp order. About one and a half seconds. Very loud and close up, no music |
| `efreetScimitar` | Flaming scimitar strike: a curved blade wreathed in fire swung hard, a roaring whoosh of flame and a sharp sizzling impact. About one second. Very loud and close up, punchy, no music |
| `hurlFlame` | Genie flame throw: a ball of fire thrown hard, a rushing roar through the air and a crackling burst on impact. About one second. Very loud and close up, punchy, no music |
| `pillarOfFire` | Pillar of fire: a column of flame crashing down from above with a thunderous roar and a blast of heat. About two seconds. Very loud and close up, no music |
| `risingHeat` | Lava rising: rock cracking and melting, thick magma bubbling and glooping, a low rumble of heat. About two seconds. Very loud and close up, no music |

## Entheranax and his lair (2026-12-01)
Twelve sounds, four takes each, all usable (816 credits). Filed by `scripts/movesounds.ps1`.

| Name | Prompt |
|---|---|
| `spawn-entheranax` | Blue dragon roar: an enormous dragon's roar, deep and rumbling, with crackling electricity and sand pouring off it. About three seconds. Very loud and close up, no music |
| `death-entheranax` | Blue dragon dying: a huge dragon's dying groan, a long low rumble fading out with the last crackles of electricity. About three seconds. Very loud and close up, no music |
| `lightningBreath` | Dragon lightning breath: a sharp crackling bolt of lightning blasting out in a straight line, sizzling and booming. About two seconds. Very loud and close up, no music |
| `dragonRend` | Dragon jaws snapping: massive jaws snapping shut with a heavy crunch and a crack of electricity. About one second. Very loud and close up, punchy, no music |
| `sandflight` | Dragon diving into sand: a huge creature plunging into loose desert sand, a deep whoosh and a long pouring hiss of sand. About two seconds. Very loud and close up, no music |
| `lightningStrike` | Thunderbolt striking rock: an instant blinding thunder crack and boom of lightning hitting stone. About two seconds. Very loud and close up, punchy, no music |
| `charge` | Static charge building: crackling static electricity building in the air, a rising electric hum and snapping sparks. About two seconds. Very loud and close up, no music |
| `greed` | Dragon snarl of outrage: an angry dragon's sharp hiss and snarling growl. About one and a half seconds. Very loud and close up, punchy, no music |
| `sentinelBlade` | Iron golem greatsword swing: a giant iron construct swinging an enormous sword, a heavy whoosh, clanking plates and whirring gears. About one second. Very loud and close up, punchy, no music |
| `death-arcSentinel` | Iron golem collapsing: grinding gears and heavy iron plates crashing to the ground, a fading electric whine. About three seconds. Very loud and close up, no music |
| `relicGlass` | Sand fusing into glass: a quick electric sizzle and crackle ending in a bright glassy ringing chime. About one and a half seconds. Very loud and close up, no music |
| `wyrmlingBreath` | Wyrmling lightning spit: a small dragon's short sharp crackling zap of lightning. About one second. Very loud and close up, punchy, no music |

## The Vir Auditor, the bosses' throws, and the last gaps (2026-12-25)
Thirteen sounds, four takes each, all usable (871 credits; 21,208 left). Filed by `scripts/movesounds.ps1`. (The boss was given its own shape and the name Vir Auditor on 2026-12-26. Its sounds were kept and its two files renamed with it; the prompts below are as they were typed.)

| Name | Prompt |
|---|---|
| `spawn-auditor` | Eye tyrant waking: a huge floating monster opening its eyes, a deep wet gurgling growl rising into a many-voiced hissing roar, with a swarm of insects chittering inside it. About three seconds. Creature sound design, very loud and close up, no music |
| `death-auditor` | Eye tyrant dying: a huge floating monster bursting apart, a many-voiced shriek breaking into wet gurgles, a heavy slumping fall and a swarm of insects pouring out and scattering. About four seconds. Creature sound design, very loud and close up, no music |
| `eyeRay` | Eyestalk ray: a magical beam fired from a monster's eye, a quick wet blink, a rising whine and a sharp sizzling zap of energy. About one second. Dark fantasy, very loud and close up, punchy, no music |
| `rotGaze` | Rotting gaze: a giant eye opening with a wet peel, then a low sickly droning hum and a hiss of things withering to dust. About two seconds. Dark fantasy, very loud and close up, no music |
| `fireWave` | Rolling wave of fire: a wall of flame sweeping across the ground like an ocean wave, a deep building roar that rushes past and fades into crackling. About two and a half seconds. Cinematic, very loud and close up, no music |
| `jump` | Acrobatic leap: an armoured warrior jumping high, a quick push off stone, a swish of cloak through the air and a solid two-footed landing. About one second. Very loud and close up, punchy, no music |
| `relicFling` | Telekinetic throw: an invisible force seizing something heavy and hurling it away, a deep warping hum, a sharp whoosh and a distant crash. About one and a half seconds. Dark fantasy, very loud and close up, no music |
| `prismTune` | Crystal prism turning: a small crystal twisted in the fingers, a soft glassy click and a bright shimmering chime that shifts in pitch. About one second. Clean, loud and close up, no music |
| `fiendHurl` | Backhand blow: a giant demon's fist smashing into an armoured warrior and sending them flying, a huge meaty impact, a clang of plate and a rush of air. About one second. Very loud and close up, punchy, no music |
| `tailSweep` | Tail sweep: an enormous insect's armoured tail whipping round in a full circle, a heavy rushing whoosh, a crack like a whip and bodies knocked down. About one and a half seconds. Very loud and close up, no music |
| `wingBuffet` | Wing buffet: a dragon's huge leathery wings slamming down once, a deep thump of air, a blast of wind and scattering sand. About one and a half seconds. Very loud and close up, no music |
| `map-bolt` | Lantern bolt in a tunnel: a bright bolt of holy light fired down a dark stone tunnel, a ringing shimmer flying away and echoing. About one and a half seconds. Fantasy magic, loud and close up, no music |
| `map-loot` | Looting a cache: a heavy chest lid creaking open, then a rush of gold coins poured into a sack with a bright jingle. About one and a half seconds. Loud and close up, no music |

What was learned:

- The ten rays share one recording, `eyeRay` (a ray's own id is tried first, so one ray can still be given its own).
  The Auditor's Maw uses `hydraBite`.
- "About two seconds" came back as three for `rotGaze`; every other length was as asked.
- The quietest takes (`map-bolt`, `prismTune`, `rotGaze_3`) are faint but above the game's cut-off, and the game evens them out.
- Downloading: each take's download button opens a small menu (MP3, WAV, Save to assets). Chrome lets a page start one
  download for each real click or key press. A script that starts several in a row gets the rest held back with no message,
  and they stay held back until the tab is closed. Opening the History tab in a new tab and choosing MP3 by hand
  (or by key presses) for each take works.
- Nobody has listened to these yet: `soundcheck.html` plays every take.

## Sutha, the third mercenary (2026-12-26)
Three sounds, four takes each, all usable (201 credits; 21,007 left). Filed by `scripts/movesounds.ps1`.

| Name | Prompt |
|---|---|
| `sharktooth` | Sawtooth sword cut: a heavy sword edged with shark teeth ripping through leather and flesh, a fast swing, a ragged tearing bite and a wet rip. About one second. Very loud and close up, punchy, no music |
| `hurl` | Monster throw: a huge warrior woman heaving a heavy chitinous creature through the air, a strained grunt of effort, a rushing whoosh and a crunching crash as it smashes into another body. About one and a half seconds. Very loud and close up, punchy, no music |
| `rage` | Berserker war cry: a big powerful orc woman's furious roar, building from a low growl into a full-throated battle scream. About two seconds. Very loud and close up, no music |

- "About one second" came back as two for `sharktooth`; the game stops it at 1.2 seconds.
- Downloading, again: one click on MP3 in a take's menu saved the file twice, and the menu stays open afterwards. Pressing
  Esc before opening the next take's menu, and waiting three seconds after each MP3, got all twelve from one History tab.
  `movesounds.ps1` throws the second copies away.
- Nobody has listened to these yet: `soundcheck.html` plays every take.

## Sutha's second set (2026-12-27)
Eight sounds, four takes each, all usable by their levels (536 credits; 20,471 left). Filed by `scripts/movesounds.ps1`.

| Name | Prompt |
|---|---|
| `heedless` | Reckless charge laugh: a big powerful orc woman's wild fearless bark of laughter turning into a snarling shout as she throws herself into a fight. About one and a half seconds. Very loud and close up, no music |
| `whirlingTeeth` | Whirling blade spin: a heavy sword edged with shark teeth swung in one full fast circle, a deep rising whoosh that spins all the way round with a ragged tearing buzz of teeth through the air. About one and a half seconds. Very loud and close up, punchy, no music |
| `haulOut` | Dragged out of the ground: a strong arm punched deep into dry sandy earth, a woman's strained grunt of effort, then a big worm ripped up out of the ground in a burst of dirt and stones with a wet squeal. About two seconds. Very loud and close up, no music |
| `bloodInWater` | Predator scent sting: one heavy drop of blood falling into still dark water, then a low menacing swell like something huge turning underwater and a sharp hungry sniff. About one and a half seconds. Dark fantasy, loud and close up, no music |
| `absolutelyNot` | Commanding bellow: a big powerful orc woman shouting one enormous furious NO that shakes the room, with a deep thump of air bursting outward from her. About one and a half seconds. Very loud and close up, no music |
| `stuckIn` | Savage whoop: a big powerful orc woman's short fierce whoop of delight in the middle of a fight, then two pounding heavy footsteps charging off. About one second. Very loud and close up, punchy, no music |
| `unstoppable` | Bonds snapping: thick ropes and sticky webbing torn apart by sheer strength, a woman's strained growl, a creak and several sharp snaps at once. About one second. Very loud and close up, punchy, no music |
| `longLeap` | Long heavy jump: a very big strong warrior woman in leather and scale armour launching into a long leap, a hard push off stone with a grunt, a rush of air and a heavy ground-shaking two-footed landing. About one and a half seconds. Very loud and close up, punchy, no music |

- "About one second" came back as three for `stuckIn`: half a second of quiet, the whoop, a gap, then the footsteps. The game
  skips the quiet and stops at 1.4 seconds, so only the whoop is heard. Every other length was as asked.
- The quietest takes are `whirlingTeeth_2` and two of `bloodInWater` (peaks 11 to 13 dB down); the game evens them out.
  `haulOut` is mostly one hard hit at the start; only take 3 has the second burst of the thing coming up.
- `stuckIn` and `unstoppable` are asked for by name by the rules (in `kill` and `shrugOff`), and `whirlingTeeth` once at the
  start of the whirl; the other five ride on what the game already sent (the ability's own name is tried first).
- Downloading: focusing a take's download button from a script, then real key presses (Enter to open its menu with MP3
  already picked, Enter again, three seconds, Esc, one second) saved every take once. Without the second's pause after
  Esc the focus goes back to the previous take's button and that take is saved twice. The History page loads twenty takes
  at a time; scrolling down loads the rest.
- Nobody has listened to these yet: `soundcheck.html` plays every take.
