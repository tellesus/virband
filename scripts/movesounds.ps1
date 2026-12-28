# Moves ElevenLabs sound-effect downloads from the Downloads folder into the game's sounds folder under game names.
# ElevenLabs names a download after the start of its prompt ("Sword_slash_a_sword__#2-1794....mp3"); the table below
# maps the start of each prompt in sounds/PROMPTS.md to the game's sound name. Take 1 becomes name.mp3, take N name_N.mp3.
# Run:  powershell -ExecutionPolicy Bypass -File scripts\movesounds.ps1
param([string]$Dest = (Join-Path (Split-Path $PSScriptRoot -Parent) "sounds"))
$map = [ordered]@{
  '^A_heavy' = 'squelch'; '^Armored' = 'thud'; '^Sword_slash' = 'slash'; '^Rifle' = 'rifle'; '^Two_revolver' = 'revolver';
  '^Explosion' = 'boom'; '^Insect_monster' = 'death'; '^Critical' = 'crit'; '^Missed' = 'whiff'; '^Dark_magic' = 'cast';
  '^Pages' = 'pages'; '^Hurled' = 'whoosh'; '^Gentle' = 'heal'; '^Longbow' = 'arrow'; '^Warrior_in' = 'down';
  '^Something' = 'spawn'; '^Ghostly_wolf' = 'pack'; '^Ghostly' = 'tele'; '^Treasure' = 'loot'; '^Ominous' = 'banner'; '^Colossal_monster' = 'bossdeath';
  '^One_footstep' = 'step'; '^Tiny' = 'click'; '^Deep_inside' = 'ambience'; '^Fireball' = 'fireball'; '^Giant_maggot' = 'bite';
  '^Creature_spit' = 'acidSpit'; '^Greatsword' = 'frostbrand'; '^Holy_smite' = 'smite'; '^Ring_of_hell' = 'hellfire';
  '^Arrow_shot' = 'arrow'; '^Monster_claw' = 'claw'; '^Large_maggot' = 'skitter'; '^Undead' = 'wail';
  # second round: deaths per monster, element hits, boss roars, banners, ability flourishes, traps
  '^Small_maggot' = 'death-maggotling'; '^Humanoid_insect' = 'death-unfurled'; '^Skeleton_collaps' = 'death-undead';
  '^Huge_beast' = 'death-brute'; '^Imp_demon' = 'death-imp'; '^Egg_sac' = 'death-eggsac'; '^Bloated_acid' = 'death-spitter';
  '^Giant_worm' = 'death-burrower'; '^Towering_demon' = 'death-pitfiend'; '^Colossal_insect' = 'death-matriarch';
  '^Fire_impact' = 'hit-fire'; '^Ice_impact' = 'hit-cold'; '^Lightning_impact' = 'hit-lightning'; '^Acid_impact' = 'hit-acid';
  '^Dark_curse' = 'hit-necrotic'; '^Poison_impact' = 'hit-poison'; '^Psychic_impact' = 'hit-psychic'; '^Holy_light' = 'hit-radiant';
  '^Giant_demon' = 'spawn-pitfiend'; '^Insect_queen' = 'spawn-matriarch';
  '^War_horn' = 'banner-combat'; '^Swarm_stirring' = 'banner-hive'; '^Battle_won' = 'banner-cleared';
  '^Cloak_swish' = 'hide'; '^Sprint_burst' = 'dash'; '^Speed_spell' = 'haste'; '^Warrior_battle' = 'challenge';
  '^Sword_eating' = 'feed'; '^Drinking_a' = 'tonic'; '^Titan_shove' = 'shove'; '^Worm_burrowing' = 'burrow';
  '^Ground_eruption' = 'erupt'; '^Beast_paw' = 'maul'; '^Tendril_whip' = 'acidLash'; '^Slimy_sacs' = 'eggBarrage';
  '^Blessing_spell' = 'bless'; '^Paper_binding' = 'bindingPages'; '^Falling_into' = 'fall'; '^Quicksand' = 'sink';
  '^Barbed_snare' = 'snare'; '^Steel_trap' = 'snare'; '^Spore_pod' = 'spores'; '^Tunnel_cave' = 'collapse'; '^Rockfall' = 'collapse'; '^Bone_horn' = 'brood'; '^Spectral' = 'echoPlace';
  # third round: the hive map, Guiding Bolt, Action Surge, Deft Hands
  '^Boots_walking' = 'map-move'; '^Fog_parting' = 'map-reveal'; '^Massive_metal' = 'map-gate'; '^Dynamite' = 'map-rubble';
  '^Radiant_bolt' = 'guidingbolt'; '^Rope_thrown' = 'map-climb'; '^Campfire' = 'map-camp'; '^Thousands' = 'map-stir';
  '^Mysterious' = 'map-lore'; '^Shovels' = 'map-force'; '^Heavy_stone' = 'map-begin'; '^Heroic' = 'surge'; '^Lockpicks' = 'disarm';
  '^Marching' = 'map-move'; '^Swarm_of' = 'map-stir'; '^Magical_chime' = 'map-lore';
  # fourth round: the Heart's device, the ping, Eldritch Blast
  '^Clockwork' = 'banner-surge'; '^Winding' = 'banner-windup'; '^Machine_powering' = 'banner-silent'; '^Brass_machine' = 'death-conduit';
  '^Bright_signal' = 'ping'; '^Eldritch' = 'eldritchblast';
  # fifth round: Muddle (plants, shape change, Bill the Bird, Thorn Whip, Monkey Lance, Falcon Dive)
  '^Thorny_vines' = 'growth'; '^Shapeshifting' = 'shape'; '^Falcon_screech' = 'mount';
  '^Vine_whip' = 'thornwhip'; '^Wooden_spear' = 'monkeylance'; '^Bird_of_prey' = 'falcondive';
  # sixth round: Borc (Silver Beam, Rejuvenation, Regrowth, Entangling Roots, Tree of Life, Tranquility, Sunbeam, Recycle)
  '^Moonlight' = 'silverbeam'; '^Nature_healing' = 'rejuvenation'; '^Blooming' = 'regrowth'; '^Roots_bursting' = 'entanglingroots';
  '^Tree_growing' = 'treeform'; '^Wave_of' = 'tranquility'; '^Sunlight' = 'sunbeam'; '^Alchemy' = 'recycle';
  # seventh round: Tranquility again, the earth spirit, the Clockwork Warden, the Infested Lich, and the last gaps
  '^Ethereal' = 'tranquility'; '^Earth_golem' = 'elemental'; '^Yanking' = 'freed'; '^Quick_green' = 'trickle'; '^Abdomen' = 'burstopen';
  '^Laser_cannon' = 'progbeam'; '^Piston_slam' = 'progslam'; '^Vise_clamp' = 'progclamp'; '^Assembling' = 'progassemble';
  '^Juggernaut' = 'progmarch'; '^Repair_welding' = 'progrepair'; '^Punch_card' = 'progannounce';
  '^Gigantic' = 'spawn-warden'; '^Destruction' = 'death-warden'; '^Little_robot' = 'death-drone'; '^Buzz_saw' = 'dronesaw';
  '^Pressurized' = 'glitchspray'; '^Metal_casing' = 'glitchburst';
  '^Lich_awakening' = 'spawn-lich'; '^Final_banish' = 'death-lich'; '^Bones_clatter' = 'lichcollapse'; '^Crystal_urn' = 'death-phylactery';
  '^Necrotic_bolt' = 'gravebolt'; '^Wet_glob' = 'rotbloom'; '^Vampiric' = 'lifedrain'; '^Hands_of' = 'graspingdead';
  '^Banshee' = 'hollowscream'; '^Summoning' = 'raisehollow'; '^Soul_pulled' = 'phylacterycall';
  # eighth round (2026-12-01): the Dune Sea (pirates, the hydra and its young, earth and fire), the shop's gear, the ship
  '^Pirate_death' = 'death-pirate'; '^Pirates_boarding' = 'spawn-pirate'; '^Reptile_beast' = 'death-beast'; '^Serpent_bursting' = 'spawn-beast';
  '^Stone_creature' = 'death-stone'; '^Rock_grinding' = 'spawn-stone'; '^Fire_creature' = 'death-flame'; '^Flames_roaring' = 'spawn-flame';
  '^Hydra_rising' = 'spawn-hydra'; '^Hydra_death' = 'death-hydra'; '^Pirate_captain' = 'spawn-captain'; '^Woman_pirate' = 'death-captain';
  '^Flintlock_musket' = 'musket'; '^Flintlock_pistol' = 'captainPistol'; '^Harpoon_throw' = 'harpoon'; '^Black_powder' = 'powderBomb'; '^Grenade_blast' = 'powderBomb';
  '^Pirate_rally' = 'rally'; '^Huge_reptile' = 'hydraBite'; '^Monster_fire' = 'fireBreath'; '^Giant_serpent' = 'sandDive';
  '^Stone_fist' = 'stoneSlam'; '^Earthquake' = 'tremor'; '^Fiery_touch' = 'flameTouch';
  '^Mechanical_grap' = 'grapple'; '^Frost_flask' = 'frostFlask'; '^Small_deck' = 'swivelGun';
  '^Steam_paddle' = 'map-sail'; '^Steam_boiler' = 'map-boiler'; '^Power_awakening' = 'map-boon'; '^Ancient_relic' = 'map-relic';
  # ninth round (2026-12-01): the three dungeons' bosses, the Commodore's guns, the efreet's fire and magma
  '^Commodore_arriving' = 'spawn-commodore'; '^Commodore_falling' = 'death-commodore'; '^Efreet_rising' = 'spawn-efreet'; '^Efreet_banished' = 'death-efreet';
  '^Cannon_broadside' = 'broadside'; '^Running_out' = 'layGun'; '^Bounty_called' = 'priceOnHead'; '^Flaming_scimitar' = 'efreetScimitar';
  '^Genie_flame' = 'hurlFlame'; '^Pillar_of_fire' = 'pillarOfFire'; '^Lava_rising' = 'risingHeat';
  # Entheranax and his lair (2026-12-01)
  '^Blue_dragon_roar' = 'spawn-entheranax'; '^Blue_dragon_dying' = 'death-entheranax'; '^Dragon_lightning' = 'lightningBreath';
  '^Dragon_jaws' = 'dragonRend'; '^Dragon_diving' = 'sandflight'; '^Thunderbolt' = 'lightningStrike'; '^Static_charge' = 'charge';
  '^Dragon_snarl' = 'greed'; '^Iron_golem_great' = 'sentinelBlade'; '^Iron_golem_coll' = 'death-arcSentinel'; '^Sand_fusing' = 'relicGlass';
  '^Wyrmling' = 'wyrmlingBreath';
  # the Vir Auditor, the bosses' throws, the leap, the prism, the lesser head, the map's last two (2026-12-25)
  '^Eye_tyrant_w' = 'spawn-auditor'; '^Eye_tyrant_d' = 'death-auditor'; '^Eyestalk_ray' = 'eyeRay'; '^Rotting_gaze' = 'rotGaze';
  '^Rolling_wave' = 'fireWave'; '^Acrobatic' = 'jump'; '^Telekinetic' = 'relicFling'; '^Crystal_prism' = 'prismTune';
  '^Backhand' = 'fiendHurl'; '^Tail_sweep' = 'tailSweep'; '^Wing_buffet' = 'wingBuffet';
  '^Lantern_bolt' = 'map-bolt'; '^Looting' = 'map-loot';
  # Sutha, the third mercenary (2026-12-26): her sword, her throw, her rage
  '^Sawtooth' = 'sharktooth'; '^Monster_throw' = 'hurl'; '^Berserker' = 'rage'
  # her second set (2026-12-27)
  '^Reckless' = 'heedless'; '^Whirling' = 'whirlingTeeth'; '^Dragged' = 'haulOut'; '^Predator' = 'bloodInWater'
  '^Commanding' = 'absolutelyNot'; '^Savage' = 'stuckIn'; '^Bonds' = 'unstoppable'; '^Long_heavy' = 'longLeap'
}
$dl = Join-Path $env:USERPROFILE "Downloads"
$files = Get-ChildItem $dl -Filter *.mp3 | Where-Object { $_.Name -match '_#(\d)-\d+( \(\d+\))?\.mp3$' }
foreach ($f in $files) {
  $null = $f.Name -match '_#(\d)-\d+( \(\d+\))?\.mp3$'
  $take = [int]$Matches[1]
  $dup = $Matches[2]
  $name = $null
  foreach ($k in $map.Keys) { if ($f.Name -match $k) { $name = $map[$k]; break } }
  if (-not $name) { Write-Output "UNKNOWN  $($f.Name)"; continue }
  if ($dup) { Remove-Item -LiteralPath $f.FullName -Confirm:$false; Write-Output "dropped duplicate  $($f.Name)"; continue }
  $target = if ($take -eq 1) { "$name.mp3" } else { "${name}_$take.mp3" }
  Move-Item -LiteralPath $f.FullName -Destination (Join-Path $Dest $target) -Force
  Write-Output "$target  ($($f.Length) bytes)"
}
