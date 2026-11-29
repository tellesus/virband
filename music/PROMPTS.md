# Virband music list

> **Status (2026-11-18):** all eight pieces below were generated with ElevenLabs Music (model v2.5, one variant,
> lyrics set to Instrumental) and saved in this folder. Music cost 900 credits per minute: 10,350 credits in all.
> Michael listened on 2026-11-18 and liked all of it except the victory piece, which was replaced by three new
> candidates (another 1,350 credits) that take turns until he picks. Delete the ones he does not want; if only
> `victory_2.mp3` or `victory_3.mp3` is left it still works under that name.
> Hear them at `http://localhost:3000/soundcheck.html` while the game runs.

To redo a piece: ElevenLabs > Music, set **variants to 1** (the default is 2, which doubles the cost), set the length,
set lyrics to **Instrumental**, paste the prompt, generate, download as MP3 and save it here under the file name shown.
ElevenLabs gives each piece a title of its own; the title it gave is listed so you can find it in your history.

| File | Length | ElevenLabs title | Prompt used |
|---|---|---|---|
| `lobby.mp3` | 2:00 | Lamplit Saloon at the Curse Edge | Slow brooding main menu theme for a dark fantasy gothic western game. A lone baritone guitar with tremolo over a low cello drone, a mournful fiddle melody, sparse deep war drum, a distant church bell and faint wind. Ominous but inviting, like a lamplit saloon at the edge of a cursed desert before a descent into a monster hive. Steady slow tempo, no big climax, should loop well. Instrumental, no vocals. |
| `explore.mp3` | 2:00 | Heart of the Hive | Quiet tense exploration music for a dark fantasy game, deep inside a living cave hive. Low sustained strings and a bowed bass drone, slow sparse notes on a detuned baritone guitar, soft hand drum heartbeat, eerie high fiddle harmonics, occasional distant bell. Uneasy calm between fights, creeping dread, no melody that demands attention, no big climax, steady and loopable. Instrumental, no vocals. |
| `combat.mp3` | 2:00 | Cave Hunt Berserk | Driving battle music for a dark fantasy gothic western game. Galloping low string ostinato, pounding war drums and stomps, an aggressive twanging baritone guitar riff, snarling low brass stabs, tense fiddle runs and anvil hits. Fast, relentless and dangerous: a fight against a swarm of monsters in a cave. Starts at full intensity straight away and stays there the whole way, loopable. Instrumental, no vocals. |
| `combat_2.mp3` | 1:50 | Last Stand at Black Mesa | Tense tactical battle music for a dark fantasy gothic western game. A stalking mid-tempo groove with heavy tom drums and rattling chains, dark slide guitar over a distorted baritone guitar riff, a menacing cello ostinato, dissonant low brass swells and a rattlesnake shaker. Grim and determined: outnumbered heroes holding the line against a hive of monsters. Constant drive from the first bar, no quiet break, loopable. Instrumental, no vocals. |
| `boss.mp3` | 2:00 | Queen of the Hive | Epic boss battle music for a dark fantasy gothic western game. Massive low brass and pipe organ chords, thunderous taiko and war drums, a frantic string ostinato, a wailing fiddle and a snarling baritone guitar, tolling iron bells. Terrifying and colossal: the heroes face the towering queen of a monster hive. Maximum intensity from the first bar to the last, no quiet break, loopable. Instrumental, no vocals, no choir. |
| `victory.mp3` | 0:30 | Crown of the Dawn | Triumphant heroic victory fanfare for a dark fantasy gothic western game. Bold bright brass and French horns play a rising major-key theme over galloping strings and big celebratory war drums, with a ringing church bell and a twanging baritone guitar. Energetic, proud and uplifting from the first second: the heroes have won. Ends on a big held final chord. Instrumental, no vocals. |
| `victory_2.mp3` | 0:30 | Home Rich at Dusk | Rousing spaghetti-western victory theme for a game. A whistled-style fiddle melody and bright trumpet over a driving strummed acoustic guitar, stomping boots, hand claps, a snare drum roll and a cracking whip of percussion, building to a joyful major-key finish with a final bell. Swaggering, fun and celebratory: the gang rides home rich. Instrumental, no vocals. |
| `victory_3.mp3` | 0:30 | Sunlit Victory | Soaring victorious orchestral finale for a fantasy adventure game. Full strings sweep upward into a warm, relieved major-key melody carried by heroic horns, with timpani rolls, a cymbal crash and bright tubular bells. It starts with a breath of relief and swells into pure triumph: the long fight is over and the heroes stand in the sunlight. Ends with one grand final chord. Instrumental, no vocals. |
| `unused/victory_first.mp3` | 0:30 | Last Ride Home | (The first victory piece. Michael heard the whole set on 2026-11-18, liked everything else and said this one could be redone, so it was set aside and the three above were made in its place. Not played by the game.) Short triumphant victory fanfare for a dark fantasy gothic western game. Solemn low brass and a church organ swell rise into a bright major chord, with a twanging baritone guitar, a tolling bell and one big war drum hit. Weary heroes walking out alive. Cinematic orchestral, ends on a clear final chord. Instrumental, no vocals. |
| `defeat.mp3` | 0:30 | Hive Funeral | Short somber defeat music for a dark fantasy gothic western game. A slow funeral bell tolls, a low mournful cello and a lone baritone guitar play a few falling notes, one final deep drum, then it fades to silence. The heroes have fallen in the hive. Instrumental, no vocals. |
| `retreat.mp3` | 0:30 | Dusk at the Cave Mouth | Short weary retreat music for a dark fantasy gothic western game. A slow walking rhythm on a soft drum, a lone bittersweet fiddle melody over a gently strummed baritone guitar, a warm low cello, resolving quietly. Tired survivors leaving a cave at dusk with what they could carry. Instrumental, no vocals. |

## Ideas for more

- A third combat piece (`combat_3.mp3`) so fights repeat less.
- A piece per kind of room (the game does not pick music by room yet; ask Claude to add it).
- If music is too loud or too quiet against the sound effects, its level is one number (`VOL`) in `client/music.ts`.

## Added 2026-11-19 (the hive map)

| File | Length | Prompt |
|---|---|---|
| `map.mp3` ("Lantern Map") | 2:00 | Slow brooding expedition theme for a dark fantasy western. Lonely baritone guitar with tremolo, a low string drone, distant wordless choir, a sparse frame drum like a slow heartbeat, and a quiet ticking clockwork motif that comes and goes. Mysterious and patient, like a map spread out by lantern light before a dangerous journey. Steady mood throughout with no big climax, so it can loop. Instrumental. |
| `heartwon.mp3` ("Dust and Dawn") | 1:00 | Solemn triumphant finale for a dark fantasy western. It opens with a great machine winding down: slowing clockwork ticks and a fading low drone. Then a warm theme swells with baritone guitar, strings, wordless choir and a tolling bell. A hard-won victory: relief, awe, dust settling. Ends on a long peaceful chord. Instrumental. |

`map` plays on the hive map (falls back to `explore`). `heartwon` plays once when the Heart is claimed (falls back to `victory`).
