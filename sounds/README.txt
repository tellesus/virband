VIRBAND RECORDED SOUNDS
=======================

Put sound files in this folder to use them in the game. MP3, OGG and WAV all work.
A file named after a sound replaces the built-in (synthesized) version of that sound.
Any sound without a file keeps its built-in version, so you can add them a few at a time.
PROMPTS.md in this folder has a ready-made prompt for each sound.

Several takes of one sound
  squelch.mp3, squelch_2.mp3, squelch_3.mp3 ... are takes of the same sound. The game picks one at random
  each time, never the same one twice in a row, and shifts the pitch a little so repeats don't sound copied.

Hearing them
  While the game is running, open  http://localhost:3000/soundcheck.html  in a browser. It lists every file here with
  a button to play it. If a take sounds wrong, delete that file and refresh the game.

What the game does to each file
  It cuts the silence off the start and the end, and sets the loudness itself, so a quiet file and a loud
  file come out the same. A clip that runs long fades out (about 0.8 seconds for hits, 2 for shots, 3 for explosions).
  A file that is almost completely silent, or so faint that turning it up would mostly bring out hiss, is ignored.
  Short is better: under a second for hits and shots, up to 2-3 seconds for the big ones.

The sounds (file name without the ending), most often heard first

  Hits
    squelch     a hero's blow lands on one of the Vir
    thud        a blow lands on a hero
    crit        a critical hit (on anyone)
    whiff       an attack misses

  Attacks (played when the attack starts)
    slash       a melee attack with a blade (the heroes, and the Vir soldiers and champions)
    claw        a melee attack by any other Vir (bites, claws, stings, tendrils). Without a file, "slash" is used.
    rifle       Fahar's rifle shots
    revolver    Fahar's Twin Revolvers
    arrow       the Hollow Archer's shot
    cast        a single-target spell or spit
    pages       Zidrani's page spells
    whoosh      an area spell being thrown
    boom        an explosion landing (Tome-Fireball, Rot Burst, the boss bursting)
    heal        healing, and a hero getting back up

  Everything else
    death       one of the Vir dies
    bossdeath   a boss dies
    down        a hero goes down
    spawn       something appears (a monster placed, an egg hatching, the echo conjured)
    tele        teleport, and the echo vanishing
    loot        treasure picked up
    banner      the big text banners ("Room cleared", a new round)
    click       every click on the map (keep it tiny and soft, or leave it out)
    step        footsteps while a hero walks. There is no built-in version: without a file, walking is silent.
    skitter     one wet scuttle when one of the Vir moves. Also silent without a file.
    ambience    a loop that plays quietly under everything (replaces the built-in cave hum).
                Needs to loop cleanly: 10-30 seconds, no clear start or end.

A sound for one ability
  A file named after an ability plays instead of the general attack sound when that ability is used.
  For example fireball.mp3 replaces "whoosh" only for Tome-Fireball, and bite.mp3 replaces "slash"
  only for the maggots' Gnash. The ability names are the same short names as in art/README.txt:
    sword echoStrike echoPlace swap feed shove rifle revolvers tripShot
    menaceShot precision hide dash frostbrand haste smite challenge pagecut
    fireball bindingPages lore healWord massHeal bless harvest tonic
    bite blade2 acidSpit erupt burrow useTunnel rotBlessing maggotBolt brood
    rotBurst larvalBolt maul cleave3 imp archer fiendClaws wail burstOpen
    hellfire acidLash eggBarrage echoCmd
  Capital letters in the file name do not matter. Takes work the same way (fireball_2.mp3).

More exact sounds (all optional; each falls back to the general sound above, or to silence where noted)

  A death for each kind of monster (falls back to "death", or "bossdeath" for a boss)
    death-maggotling  death-spitter  death-burrower  death-brute  death-imp  death-eggsac
    death-unfurled    the Unfurled Soldier and Champion share it
    death-undead      the Hollow Archer, Infested Priest and Maggot-Mage share it
    death-pitfiend  death-matriarch    the two bosses
    A file named death-<monster> for one single monster (death-priest.mp3) wins over the shared one.
    The monster names are the picture names in art/README.txt.

  The kind of damage, heard on top of the blow (silent without a file)
    hit-fire  hit-cold  hit-lightning  hit-acid  hit-necrotic  hit-poison  hit-psychic  hit-radiant
    (also possible: hit-force, hit-slashing, hit-piercing, hit-bludgeoning)

  Boss roar, when combat begins and the players can see the boss (silent without a file)
    spawn-pitfiend  spawn-matriarch

  Banners (fall back to "banner")
    banner-combat   "COMBAT BEGINS"
    banner-hive     "THE HIVE MOVES"
    banner-cleared  "ROOM CLEARED"
    banner-surge    "TIME SURGE"               (the Heart's device pulses)
    banner-windup   "THE DEVICE WINDS UP"      (the warning, one round before)
    banner-silent   "THE DEVICE FALLS SILENT"  (the last conduit is smashed)
    The round banner ("ROUND 3") uses plain "banner".

  The Heart's device, the ping, Zaxon's blast
    death-conduit   a conduit shattering (falls back to "collapse", then "boom")
    ping            the "look here" marker (built-in: two rising notes)
    eldritchBlast   Zaxon's Eldritch Blast (falls back to "cast")
    translocate     Zaxon's Translocate, his misty step (falls back to "tele")

  Muddle (recorded 2026-11-19; the first three also have a built-in version if you delete the files)
    growth          Plant Growth taking root
    pack            a spirit pack answering Conjure Animals, and answering Guard (its bites use "maul")
    elemental       the earth spirit of Conjure Elemental rising, and each blow of its fist (recorded 2026-11-28)
    shape           a change of shape: to the gnome, the bear or the monkey
    mount           Bill the Bird taking him up (any shape to Bill)
    (2026-12-29: nothing new was recorded. A pack's bite plays "maul", the earth spirit's fist "elemental", the
     bear's Claws "claw" and his Bear Hug "maul". The twelve changes of shape share "shape" and "mount".
     packBite, stoneFist, bearClaw or bearHug dropped in here by name would be used instead.)
    thornWhip  monkeyLance  falconDive  remedy  plantGrowth  conjurePack  sendPack    his abilities, by name, like any other

  Borc (recorded 2026-11-28; "sunbeam" also has a built-in version if you delete the files):
    sunbeam         the three-lane beam of sunlight
    silverbeam      Silver Beam coming down                 (without a file: "cast")
    regrowth, tranquility   his two heals                    (without a file: "heal")
    rejuvenation    a Lifebloom bursting into healing (2026-12-29). It was recorded for Rejuvenation, the spell
                    Lifebloom took the place of. Casting Lifebloom or Living Weapon plays "heal".
    entanglingroots Entangling Roots seizing a Vir          (without a file: "cast")
    treeform        becoming a Tree of Life                 (without a file: "shape"; Walk Again always uses "shape")
    recycle         Recycle                                 (without a file: "tonic")
    trickle         one small chime at the end of a round in which a heal over time mended somebody (silent without a file)

  The two bosses of 2026-11-22 (recorded 2026-11-28; the game still makes each of the prog* sounds and "freed" itself if you delete the files)
    progbeam, progslam, progclamp, progassemble, progmarch, progrepair   the Clockwork Warden's instructions landing
    progannounce    the Warden's next orders chattering out at the end of the hive's turn (silent without a file)
    glitchspray, glitchburst, dronesaw   Maggot Spray, Casing Splits, and a drone's Saw Arm, by ability name
    death-drone     a drone smashed (without a file: "death-conduit")
    freed           an ally pulling a restrained hero loose
    spawn-lich, death-lich, spawn-warden, death-warden   the bosses' own roar and death (spawn-lich also plays when he reforms)
    lichcollapse    the lich coming apart while his phylactery still stands (without a file: "death-undead")
    death-phylactery   the phylactery shattering (without a file: "death-conduit")
    gravebolt, rotbloom, lifedrain, graspingdead, hollowscream, raisehollow, phylacterycall   the lich's spells, by ability name
    burstopen       Burst Open, for the Maw of Sanspire and the Brood-Matriarch (it used to borrow a claw swipe)

  Things that are not attacks (silent without a file)
    hide  dash  haste  challenge  feed  tonic      Slip Away, Gunslinger Dash, Hasten, Iron Challenge, Feed Gem, Tonic
    burrow  erupt  eggBarrage                      a worm digging in, bursting out, the Matriarch's Egg Barrage
    fall  sink                                     shoved into a pit, caught in quicksand
    snare  spores  collapse                        the three traps going off

  The Dune Sea (2026-12-01)
    death-pirate  spawn-pirate         any pirate dying, or coming aboard (a captain tries death-captain / spawn-captain first)
                                       KEEP the spawn-pirate takes as they are: the "1.5 seconds" one of them says is the
                                       sand pirates' own slang now, by the DM's word (2026-12-27). Do not re-record it.
    death-beast  spawn-beast           a hydra hatchling dying, or coming up out of the sand
    death-stone  spawn-stone           a thing of earth crumbling, or the rock opening for it
    death-flame  spawn-flame           a thing of fire going out, or fire roaring up out of a crack
    spawn-hydra  death-hydra           the hydra's roar when combat begins, and its death
    musket  captainPistol  harpoon  powderBomb  rally         the pirates' attacks, by ability name
    hydraBite  fireBreath  sandDive                           the hydra's bite, breath and dive
    stoneSlam  tremor  flameTouch                             the elementals' attacks
    grapple  frostFlask  swivelGun                            the grappling hook, a frost flask, the Felis Margarita's swivel gun
    map-sail  map-boiler                                      the Felis Margarita under way (also a clean outrun), and her boiler bursting
    map-boon  map-relic                                       a round of boons, and a relic found

  The three dungeons (2026-12-01)
    spawn-commodore  death-commodore   the Commodore's arrival (her roar when combat begins) and her fall
    spawn-efreet  death-efreet         the efreet rising (his roar when combat begins) and banished
    broadside  layGun                  a gun crew firing along its line, and running its gun out to lay it
    priceOnHead                        the Commodore putting a price on a hero's head
    efreetScimitar  hurlFlame  pillarOfFire   the efreet's attacks (the Brass Bangle's Hurl Flame uses hurlFlame)
    risingHeat                         the rock turning to magma when the efreet's turn begins
    (the yearling's bite uses hydraBite; the Commodore's Flag uses rally)

  Entheranax and his lair (2026-12-01)
    spawn-entheranax  death-entheranax  his roar (when he comes up: met at sea, combat begins, or called in) and his fall
    lightningBreath  dragonRend        his breath of lightning and his bite (a dragonborn's breath borrows lightningBreath)
    wyrmlingBreath                     a wyrmling's smaller breath
    sandflight                         going down into the sand, or coming up out of it
    charge  lightningStrike            his hoard: the air charging over a patch, and the lightning striking it
    greed                              his snarl when one of the party picks up his gold
    sentinelBlade  death-arcSentinel   an Arcanomechanic Sentinel's greatblade, and its fall
    relicGlass                         the Stormglass Scale fusing sand into glass
    (kobolds and dragonborn die like pirates; the wyrmling comes up and dies like a beast of the sand)

  The Vir Auditor, the bosses' throws, and the last gaps (2026-12-25)
    spawn-auditor  death-auditor       the Auditor's waking (its roar when combat begins) and its death
    eyeRay                             any of its ten rays (a ray's own name, such as rayDissolve, is tried first)
    rotGaze                            the great head's Rotting Gaze
    (its Maw uses hydraBite)
    fiendHurl  tailSweep  wingBuffet   the bosses' throws: the fiend's Backhand, the Matriarch's Tail Sweep, Entheranax's Wing Buffet
    fireWave                           the efreet's Wave of Fire
    jump                               Knife Handle's Leap
    prismTune  relicFling              turning the Prism of Changing, and the Auditor's Lesser Head throwing something
    map-bolt  map-loot                 on the hive map and the chart: lighting a dark passage, and a find (wrecks, purchases, caches)

  Sutha, the third mercenary (2026-12-26)
    sharktooth                         a cut with her shark-tooth sword (her Sentinel cut too)
    hurl                               picking a Vir up and throwing it at another
    rage                               her war cry as she rages
    her second set (2026-12-27):
    heedless                           her bark of a laugh as she drops her guard (Heedless Attack)
    whirlingTeeth                      the sword going round in a full circle (each cut then sounds as a cut)
    haulOut                            an arm into the ground and something ripped up out of it (Get Out Here)
    bloodInWater                       a drop into dark water and something turning under it (Blood in the Water)
    absolutelyNot                      the bellow
    stuckIn                            her whoop when a kill gives her another go (Stuck In; the game plays 1.4 seconds of it)
    unstoppable                        ropes and webbing torn apart, when a hold fails to take on her in her rage
    longLeap                           her own leap and landing (it used Knife Handle's jump before)

After adding or changing a file, everyone refreshes the page. No restart needed.
Remove the file to go back to the built-in sound. The speaker button in the top right corner still mutes everything.
