VIRBAND MUSIC
=============

The game plays one piece of music at a time, chosen by what is happening. Each piece is a file in this folder,
named after the moment it belongs to. MP3, OGG and WAV all work. With no file for a moment, that moment is silent.

  lobby.mp3      the lobby
  explore.mp3    setting up a room, and after a room is cleared (without it, the lobby piece is used)
  combat.mp3     a fight
  boss.mp3       a fight with a boss the player can see (without it, the combat piece is used)
  victory.mp3    "The delve is won"      (played once)
  defeat.mp3     "The party falls"       (played once)
  retreat.mp3    "The party withdraws"   (played once)

Several pieces for one moment
  combat.mp3, combat_2.mp3, combat_3.mp3 ... take turns: each new fight starts the next one, and in a long fight
  one flows into the next. The same works for every name above.

Setting a piece aside
  Files inside a sub-folder (such as unused/) are never played. Move a piece there to keep it without hearing it.

How it plays
  A piece fades in and out over about two and a half seconds when the moment changes. It keeps playing where it is
  while the moment stays the same (a whole fight, both sides' turns). Near its end the next play fades in over it,
  so a piece does not need to loop perfectly. Music is quieter than the sound effects.

Controls
  The note button (♪) in the top right corner turns music on and off for that player only. The speaker button
  next to it mutes everything. Both are there on every screen, the lobby included.

The pieces here were made with ElevenLabs Music (2026-11-18); the prompts are in PROMPTS.md.
To hear them outside a game, open  http://localhost:3000/soundcheck.html  while the game is running.
After adding or changing a file, everyone refreshes the page. No restart needed.
