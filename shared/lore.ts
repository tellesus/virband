import type { LoreCard } from "./types";

// Starter lore cards. They are copied to lore.json the first time the server runs; after that lore.json is the
// library, and the DM edits it from the map screen or by hand. `text` is read by everyone, `dm` only by the DM.
export const DEFAULT_LORE: LoreCard[] = [
  {
    id: "stopped-clock",
    title: "The Stopped Clock",
    text: "A brass gear the size of a wagon wheel lies half sunk in the sand, still turning one tooth at a time. Around it the air is thick and slow. A maggotling hangs mid-leap above it, and has been hanging there for a long while.",
    dm: "A splinter of Mechanus. Time is stuck here. Anyone who touches the gear may see a few seconds ahead (give a gift), or lose an hour without noticing (the hive stirs). Good place to explain what the Vir are doing with the portal.",
  },
  {
    id: "the-prospector",
    title: "The Last Prospector",
    text: "A man sits against the tunnel wall with a lantern and a pan, humming. His boots are worn through. He looks up, unsurprised, and asks what year it is.",
    dm: "He came in looking for gems three days ago by his count. Outside it has been forty years. He knows the tunnels nearby (show the hexes next door) and will trade a gem for news of his family. Is he still human under the coat?",
  },
  {
    id: "choir",
    title: "The Choir",
    text: "Dozens of dead stand in rows in a round chamber, facing the centre, mouths open. No sound comes out. Their chests rise and fall together.",
    dm: "Infested undead, dormant, being used as a relay for the hive's thoughts. Sneaking through is possible. Disturbing one wakes them all (trap: fight). A cleric might learn where a node is by listening (show the hexes next door).",
  },
  {
    id: "green-forge",
    title: "The Green Forge",
    text: "Racks of blades line the walls, wet and green, dripping slowly onto the sand. In the middle a pit of something like soap boils without heat. Half-made weapons grow out of it like teeth.",
    dm: "Where Vir weapons are grown. They dissolve within hours of leaving the pit. Reagents can be skimmed here (gift: reagents). Tipping something into the pit ruins a batch but the hive will notice (stirs).",
  },
  {
    id: "shrine",
    title: "A Shrine Nobody Built",
    text: "A cairn of smooth stones stands untouched where the tunnel widens. The Vir have dug around it on every side, but not one track crosses the ring of clean sand at its foot.",
    dm: "Something older than the hive, and the hive is afraid of it. An offering or a prayer earns rest (mend the party). Taking a stone earns a gem and trouble later.",
  },
  {
    id: "egg-ledger",
    title: "The Ledger",
    text: "A wall of wax tablets, thousands of them, each scratched with neat rows of marks. An unfurled Vir, old and missing an arm, is still adding to the bottom row and does not turn round.",
    dm: "The hive's count of its own generations. It will talk: it is curious, not hostile, and thinks the party are a rounding error. It can say how many generations have passed since the portal opened, and why the Heart matters. Kill it and the hive stirs.",
  },
  {
    id: "drowned-wagon",
    title: "The Drowned Wagon",
    text: "A freight wagon lies on its side, swallowed to the axles in sand, its team long gone. The strongbox is still chained to the bed. Something has been at the lock, and gave up.",
    dm: "Simple treasure with a catch: quicksand, a lock, and whatever gave up on it. Let them solve it how they like (gift: gold). A bad plan wakes the neighbours (stirs).",
  },
  {
    id: "the-mirror",
    title: "The Pool That Remembers",
    text: "A still pool fills the floor of the chamber, black and perfectly flat. Each of you sees the others reflected in it, but older. One reflection is missing.",
    dm: "Pure role play. Whose reflection is missing, and what does that mean? Time magic leaking from the Heart. Drinking heals (mend), or shows the road ahead (show hexes), as you see fit.",
  },
  {
    id: "the-deserter",
    title: "The Deserter",
    text: "Something scrabbles away from your light and wedges itself into a crack. It is a Vir soldier, half unfurled, and it is holding its own weapon out to you hilt first as the blade melts over its hands.",
    dm: "A Vir cut off from the hive's voice, terrified and lucid. It can describe a nearby hex truthfully (show hexes) or beg to be taken along. Mercy or murder: either is a story. If they dither, the hive finds it first (trap: fight).",
  },
  {
    id: "bone-orchard",
    title: "The Bone Orchard",
    text: "Ribcages the height of trees arch over the path, picked clean and planted in rows. Egg sacs hang from them like fruit, pulsing gently. The ground between is soft.",
    dm: "A nursery. Crossing quietly is a test of nerve; burning it is satisfying and loud (hive stirs, but perhaps a gift of reagents from the wreckage). A dropped lantern is a fight.",
  },
  {
    id: "dead-delvers",
    title: "Those Who Came Before",
    text: "Four bedrolls, a cold fire, four packs laid out neatly. Whoever camped here meant to come back. One pack has a name burned into the strap that one of you knows.",
    dm: "An earlier party. Pick a name that matters to your table. Their gear is a fair gift (gold, gem or reagents). Their journal can show the hexes next door. What happened to them is yours to decide.",
  },
  {
    id: "listening-wall",
    title: "The Listening Wall",
    text: "The tunnel wall here is not sand but something stretched and pale, like a drumskin. When you speak, it trembles. When you stop, it keeps trembling, as if repeating you to someone far away.",
    dm: "The hive's ear. Anything said aloud here reaches the Heart. Clever players can feed it a lie (gift: next fight is easier, or show hexes). Careless ones tell it their plan (hive stirs).",
  },
  {
    id: "modron",
    title: "The Lost Modron",
    text: "A small brass thing with one eye and four legs is walking in a precise square, over and over, wearing a groove in the sand. A paper tag is wired to its leg. It stops when it sees you and announces a number.",
    dm: "A monodrone that fell through the portal from Mechanus. It counts things and wants to report to a superior. It will follow anyone who gives it a clear order. It knows the Heart is 'incorrect' and can point toward a node (show hexes).",
  },
  {
    id: "the-gambler",
    title: "The Card Table",
    text: "In a dead-end chamber somebody has set a card table, two chairs and a bottle. A tall figure in a dust coat shuffles a deck with too many fingers and nods at the empty chair.",
    dm: "A devil, or something that has stolen one's manners, waiting out the hive for reasons of its own. It will play one hand with one hero for stakes you set. Win: a gem or a secret. Lose: the hive stirs, or a debt for your tabletop game.",
  },
];
