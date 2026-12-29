VIRBAND CUSTOM ART
==================

Put pictures in this folder to use them in the game. PNG, JPG and WEBP all work.
PROMPTS.md in this folder lists every picture with a ready-made prompt for an image generator.

Ground textures (seamless, seen straight from above)
  floor.jpg      the cave floor
  wall.jpg       the rock around it

Room looks (every room has one of five looks, chosen from its name)
  sand    Weeping Warrens, Larval Pits, Wormwalk, The Sagging Hall        -> floor.jpg / wall.jpg
  flesh   Gaping Larder, Brood Nursery, Maw Gallery, Dripping Throat, Soap-Slick Gallery
  bone    Bone-Salt Vault, The Gnawed Crypt, Hollow Reliquary
  chapel  Chitin Cathedral, Spawning Chancel, Sanspire's Undercroft
  heart   the boss rooms
  For each look other than sand:  floor_<look>.jpg  wall_<look>.jpg   (seamless, seen from above)
  For every look:                 splash_<look>.jpg  (wide painting shown when the party enters the room)

Hazards and props
  acid.jpg       surface of an acid pool (seamless, seen from above); every pool is filled with it
  quicksand.jpg  surface of quicksand (seamless, seen from above)
  terrain.jpg    square picture holding a 3 x 3 grid of objects on a PURE BLACK background, seen from above.
                 The game removes the black. Cells, left to right, top to bottom:
                 rubble, rubble, rubble (three different heaps), tunnel mouth, barbed snare, spore pod,
                 cave-in (cracked ground), bone pile, miner's lantern (the last two are rare set dressing)
  A look can have its own version: acid_<look>.jpg, quicksand_<look>.jpg, terrain_<look>.jpg
  Pits and climbing rungs are always drawn by the game.

Key art (wide pictures, about 3:2)
  lobby.jpg      behind the lobby screen
  victory.jpg    behind "The delve is won"
  defeat.jpg     behind "The party falls"
  retreat.jpg    behind "The party withdraws" (a delve the DM ended early); without it the lobby picture is used

Icon sheets (square pictures holding a 3 x 3 grid of equal cells, read left to right, top to bottom)
  icons1.jpg     Mimic Blade, Echo Strike, Conjure Echo, Swap Places, Feed Gem, Titan Shove, Fel Shot, Twin Revolvers, Trip Shot
  icons2.jpg     Menacing Shot, Precision Shot, Slip Away, Gunslinger Dash, Frostbrand, Hasten, Divine Smite, Iron Challenge, Page Cut
  icons3.jpg     Tome-Fireball, Binding Pages, Scholar's Insight, Healing Page, Mass Healing Chapter, Blessed Margin, Harvest, Tonic, End turn
  icons4.jpg     (the Vir) Gnash, Soap-Blade, Acid Spit, Erupt, Burrow, Use Tunnel, Rotten Blessing, Maggot Bolt, Brood Call
  icons5.jpg     (the Vir) Rot Burst, Larval Bolt, Rending Maul, Dissolving Cleave, Vir-Venom Sting, Splinter Shot,
                 Maggot-Riddled Claws, Maggot Wail, Burst Open
  icons6.jpg     Hellfire Pulse, Acid Lash, Egg Barrage, Command Echo, then five spare emblems the game does not use yet
  The Dune Sea (2026-12-03; until the sheet is there its buttons show the old emoji):
  icons7.jpg     the party's gear and relics: Grappling Hook, Frost Flask, Swivel Gun, the Commodore's Flag, Hurl Flame
                 (the efreet's, and the Brass Bangle's), Stormglass Scale, Dusk Cloak, Warden's Mainspring, Call Entheranax
  icons8.jpg     the sand pirates: Cutlass, Musket, Harpoon, Powder Bomb, Thrown Knife, Captain's Sabre, Brace of Pistols,
                 Rally, Price on Your Head
  icons9.jpg     Broadside, Boarding Sabre, the hydra's Bite, Fire Breath and Dive, a hatchling's Snap, a yearling's Bite,
                 the efreet's Scimitar and Pillar of Fire
  icons10.jpg    Entheranax's Rend, Lightning Breath and Through the Sand, a wyrmling's Bite and Breath, a kobold's Spear
                 and Snare, a fanatic's Glaive and Breath
  icons11.jpg    a sentinel's Greatblade, a mephit's Claws, a xorn's Claws and Bite, an earth elemental's Slam and Tremor,
                 a magmin's Burning Touch, a fire snake's Touch of Flame, a salamander's Hot Spear and Tail Coil
  items.jpg      ruby, sapphire, topaz, emerald, jet, gold, reagent vial, Vir remains, barbed snare
  The game finds the dark lines between the cells by itself, so the cells of an icon sheet need not be exact thirds,
  but there must be a thin near-black line between them.

Replacing one ability picture
  A square picture named icon_<ability>.jpg is used instead of that ability's cell on its sheet.
  icon_eggBarrage.jpg   Egg Barrage (replaces the third cell of icons6.jpg)
  icon_surge.jpg        Action Surge (Knife Handle)      these three abilities were added after the sheets were made,
  icon_disarm.jpg       Deft Hands (Fahar)               so their own file is the only picture they have
  icon_revive.jpg       Last Page (Zidrani)
  Borc's buttons: icon_silverbeam, icon_regrowth, icon_entanglingroots, icon_treeform, icon_tranquility,
  icon_borcrevert, icon_sunbeam, icon_recycle (all painted 2026-11-27), and icon_livingweapon and icon_lifebloom
  (2026-12-29, see the end of this file). icon_rejuvenation is kept for a spell that is no longer on his bar.
  Muddle's buttons each have their own file too: icon_thornwhip, icon_conjurepack, icon_sendpack (Guard), icon_plantgrowth,
  icon_remedy, icon_monkeylance, icon_falcondive, and the bear's and the twelve changes of shape (2026-12-29, see the
  end of this file). icon_wildshape, icon_callbill and icon_revert are kept for buttons that are no longer on his bars.
  pack.jpg is the token of a spirit pack and elemental.jpg the token of his earth spirit. They are creatures on the
  board since 2026-12-29 (before that they were marks on the floor, drawn faintly over whatever stood there).
  icon_conjureelemental.jpg is the earth spirit's button (without it the button shows a mountain glyph). Painted 2026-11-28.
  The two bosses of 2026-11-22 (painted 2026-11-28; without a file the game draws each one itself):
  lich.jpg (a crowned skeleton in violet robes), phylactery.jpg (his soul in a jar of glass, bone and gold),
  warden.jpg (a one-eyed brass machine with a clamp and a cannon, the hive in its seams), drone.jpg (a brass spider-drone with
  a saw arm and a grub riding under a glass dome).
  A boss token shows the middle nine tenths of its picture inside a round frame, so keep the head well below the top edge
  (warden.jpg was shrunk and moved down on its own background for that reason).
  Their buttons, one file each: icon_gravebolt, icon_rotbloom, icon_lifedrain, icon_graspingdead, icon_hollowscream,
  icon_raisehollow, icon_phylacterycall (the lich); icon_progbeam, icon_progslam, icon_progclamp, icon_progassemble,
  icon_progmarch, icon_progrepair, icon_progclear (Rewrite), icon_glitchspray, icon_glitchburst (the Warden);
  icon_dronesaw (the drone).
  The <ability> part is the ability's short name inside the game. The names are, in the order of the sheets above:
    icons1: sword echoStrike echoPlace swap feed shove rifle revolvers tripShot
    icons2: menaceShot precision hide dash frostbrand haste smite challenge pagecut
    icons3: fireball bindingPages lore healWord massHeal bless harvest tonic endturn
    icons4: bite blade2 acidSpit erupt burrow useTunnel rotBlessing maggotBolt brood
    icons5: rotBurst larvalBolt maul cleave3 imp archer fiendClaws wail burstOpen
    icons6: hellfire acidLash eggBarrage echoCmd
    icons7: grapple frostFlask swivelGun relicFlag hurlFlame relicGlass relicHide relicStride callEntheranax
    icons8: cutlass musket harpoon powderBomb thrownKnife sabre captainPistol rally priceOnHead
    icons9: broadside boardingSabre hydraBite fireBreath sandDive hatchlingBite yearlingBite efreetScimitar pillarOfFire
    icons10: dragonRend lightningBreath sandflight wyrmlingBite wyrmlingBreath koboldSpear koboldSnare fanaticGlaive fanaticBreath
    icons11: sentinelBlade mephitClaws xornClaws stoneSlam tremor magminTouch flameTouch hotSpear tailCoil
  icon_translocate.jpg   Zaxon's Translocate (2026-12-05): until it exists the button shows ✧
  To find what still has no picture:  npx tsx scripts/artaudit.ts
  Capital letters in the file name do not matter. Delete the file to go back to the sheet.

Interface surfaces
  panel.jpg      tall picture (2:3) stretched over each side panel: dark leather, very dark and low contrast
  bar.jpg        wide picture (3:2) behind the top bar and the ability bar: dark wooden planks
  frame.jpg      square picture of a window frame that touches all four edges of the picture, with a PURE BLACK inside.
                 It goes around the lobby, "Room cleared", rejoin and end-of-delve windows. The game makes the black
                 inside see-through, keeps the four corners as they are and repeats the bars between them.
                 The frame's bars should be about 6% of the picture thick, the corner pieces at most 12%.

The DM's spawn list shows a small round picture on every button. It uses the pictures already here:
the monster and boss pictures, terrain.jpg, acid.jpg, quicksand.jpg and items.jpg. Nothing extra is needed.

Heroes
  knife.png      Knife Handle (his echo uses the same picture, tinted)
  fahar.png      Fahar
  zaxon.png      Zaxon
  zidrani.png    Zidrani
Mercenaries
  muddle.png           Muddle, the gnome druid
  muddle_monkey.png    Muddle as a spider monkey (Wild Shape)
  muddle_mounted.png   the monkey riding Bill the Bird (Call Bill)
  borc.png             Borc, the firbolg druid
  borc_tree.png        Borc as a Tree of Life
  sutha.png            Sutha, the half-orc berserker
  A hero who changes shape uses <hero>_<shape>.png while in that shape and <hero>_mounted.png while something carries
  them. Without those files the hero's ordinary picture is used.

Monsters
  maggotling  soldier  spitter  burrower  archer  priest  mage
  brute  champion  imp  eggsac
Bosses
  pitfiend (Maw of Sanspire)   matriarch (Hive Matriarch)

How characters are shown
  The game crops a square from the picture, a little below the top (where faces usually are),
  and shows it as a round token in a metal frame. Portrait-shaped character art works well.
  If the face gets cut off, crop the picture to a square around the face first.

Standing figures (instead of the round token)
  fig_<unit>.png   the whole body, head to feet, on a SEE-THROUGH background, facing RIGHT, feet at the bottom.
                   With this file the unit stands on its base like a painted miniature and the game moves it:
                   it breathes, rocks from foot to foot as it walks (and turns to face its path), leans into
                   its blows, flashes and reels when hit, thins to a line and back when it teleports, and
                   topples over when it falls. Without the file the round token is used, as before.
  Margins are trimmed by the game. About 320 pixels tall is plenty (420 for a boss). Save them as WEBP:
  a see-through PNG of a figure is 150-450 KB, the same picture as WEBP 30-110 KB, and it looks the same.
  A shape needs its own file: fig_muddle_monkey, fig_muddle_mounted (with Bill), fig_borc_tree.
  Knife Handle's echo uses fig_knife, washed pale blue. The Heart's three conduits keep their round tokens.
  How tall each one stands is set in client/render.ts (FIG_TALL): a grub is knee-high, a boss nearly two tiles.
  The round portrait (zaxon.jpg) still shows in the party panel, the lobby and the hover card.
  Every unit in the game has one (2026-12-14, 48 files, 2.5 MB in all). `npx tsx scripts/artaudit.ts` lists any missing.

After adding or changing a picture, everyone refreshes the page. No restart needed.
Remove the file to go back to the built-in look.

The Dune Sea (fights on the surface, 2026-11-29)
  pirate.jpg, musketeer.jpg, harpooner.jpg, grenadier.jpg, captain.jpg   the five sand pirates (tokens)
  floor_deck.jpg    the planks of a ship's deck (repeats, 5 tiles to a copy)
  wall_deck.jpg     brass plating: boilers, wheelhouse, mast (4 tiles to a copy)
  dunesea.jpg       the open sand round the ships (8 tiles to a copy)
  splash_deck.jpg   the wide picture shown as the fight opens
  Without any of these the game draws its own planks, brass, sand and little pirates.

The fire hydra and an outcropping (2026-11-29)
  hydra.jpg, hatchling.jpg     the fire hydra (a boss: a big token) and its young
  splash_hydra.jpg             the wide picture as that fight opens (a place's own picture is splash_<place>.jpg;
                               without it the look's picture is used: splash_deck.jpg)
  dustmephit.jpg, xorn.jpg, earthel.jpg      things of the plane of earth
  magmin.jpg, salamander.jpg, fireel.jpg     things of the plane of fire
  floor_rock.jpg    the bare rock of an outcropping (repeats, 6 tiles to a copy; the game darkens it a little so the shore reads)
  wall_rock.jpg     boulders (3 tiles to a copy)
  splash_outcrop.jpg   the wide picture as a fight on an outcropping opens
  splash_stranded.jpg  the wide picture as the stranded ship's fight opens (the boiler venting, three sails closing in)
  chart.jpg            the parchment behind the chart of the Dune Sea (16:10, no river and no labels: the game draws those)
  Without any of these the game draws its own.

The Vir Auditor and the last ability buttons (2026-12-25; the Auditor's own pictures repainted 2026-12-26)
  auditor.jpg, fig_auditor.webp      the Vir Auditor (a summoned boss: a big token) and its standing figure
  icon_rayWhisper  icon_rayCocoon  icon_rayDread  icon_rayMire  icon_rayWither  icon_rayFling  icon_rayTorpor
  icon_rayChitin  icon_rayDissolve  icon_rayHatch      the ten rays of its lesser heads
  icon_auditorBite  icon_rotGaze                       its Maw and its Rotting Gaze
  icon_jump                                            Knife Handle's Leap
  icon_fiendHurl  icon_tailSweep  icon_wingBuffet      the bosses' throws: Backhand, Tail Sweep, Wing Buffet
  icon_fireWave                                        the efreet's Wave of Fire
  icon_prismTune  icon_relicFling                      the Prism of Changing and the Auditor's Lesser Head
  With these every token, figure and ability button has a picture (npx tsx scripts/artaudit.ts lists any that do not).

Sutha, the third mercenary (2026-12-26)
  sutha.jpg, fig_sutha.webp                            her token and her standing figure (320 tall, drawn a little taller than the others)
  icon_sharktooth  icon_hurl  icon_longLeap  icon_rage her sword, her throw, her leap and her rage
  icon_heedless  icon_whirlingTeeth  icon_haulOut     her second set (2026-12-27): fighting heedless, the whirl, hauling a burrower up,
  icon_bloodInWater  icon_absolutelyNot                the mark on a wounded enemy, and the bellow
  (while her picture is loading, or if it is missing, the game draws her itself, as it does the other heroes)

Muddle's bear and the druids' new buttons (2026-12-29)
  muddle_bear.png                                      Muddle as a bear, still in his hat (192 square). No standing figure yet, so
                                                       on the board the bear shows this round token.
  icon_bearclaw  icon_bearhug                          the bear's Claws and Bear Hug
  icon_packbite  icon_stonefist                        a spirit pack's bite and the earth spirit's fist (shown when a spirit is selected)
  icon_gnomebear  icon_gnomemonkey  icon_gnomebill     the twelve changes of shape, one button for each way
  icon_beargnome  icon_bearmonkey  icon_bearbill       from one shape into another (each shows the shape he is going into)
  icon_monkeygnome  icon_monkeybear  icon_monkeybill
  icon_billgnome  icon_billbear  icon_billmonkey
  icon_livingweapon  icon_lifebloom                    Borc's Living Weapon and Lifebloom
  All of these are .png, 128 square, copied from the sister project (Virband3D, art-src/ui/out); see PROMPTS.md.
  pack.jpg and elemental.jpg are now the tokens of the spirit pack and the earth spirit, which are creatures on the board.
