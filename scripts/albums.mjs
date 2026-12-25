// Builds src/assets/albums.json from the song lists and the finished .m4a files.
// Run: node scripts/albums.mjs [file-name-to-leave-out ...]
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** Songs to leave out, by file name without ".m4a". */
const SKIP = ["deep-focus-contemplation"]; // has dialogue
const MAX_SECONDS = 7 * 60;
/** Famous piano pieces that may be longer. */
const LONG = ["quiet-piano-three-gnossiennes-single-file", "piano-goldberg-variations-variation-25"];
/** Playing order of the albums that got new songs; the others keep the order of the lists. */
const ORDER = {
  piano: ["Beethoven: Moonlight Sonata, 1st movement", "Chopin: Nocturne Op. 9 No. 2", "Beethoven: Für Elise", "Goldberg Variations: Aria", "Schumann: Träumerei", "Chopin: Nocturne in C-sharp minor", "Beethoven: Pathétique Sonata, 2nd movement", "Chopin: Nocturne Op. 27 No. 2", "Goldberg Variations: Variation 13", "Chopin: Nocturne Op. 32 No. 1", "Goldberg Variations: Variation 25", "Chopin: Nocturne Op. 55 No. 2", "Chopin: Nocturne Op. 62 No. 2", "Goldberg Variations: Aria da capo"],
  "quiet-piano": ["Gymnopedie No. 1", "Clair de lune (Suite bergamasque)", "Well-Tempered Clavier I: Prelude No. 1 in C major, BWV 846", "Venetian Boat Song", "Woman with Black Cravat", "Prelude Op. 28 No. 13 in F-sharp major", "Child Falling Asleep", "Three Gnossiennes", "Well-Tempered Clavier I: Prelude No. 8 in E-flat minor, BWV 853", "Gymnopedie No. 3", "Rameau in Meditation", "Prelude Op. 28 No. 6 in B minor", "Well-Tempered Clavier I: Prelude No. 4 in C-sharp minor, BWV 849", "The Poet Speaks"],
  christmas: ["Silent Night", "The First Noel", "Oh Holy Night", "Away in a Manger", "Jingle Bells (Calm)", "Oh, Little Town of Bethlehem", "Still, Still, Still", "Deck the Halls", "It Came Upon a Midnight Clear", "All Through the Night", "Angels We Have Heard on High", "Adeste Fideles (Shorter)", "What Child Is This", "Winter Chimes"],
  "deep-focus": ["Candle Flicker", "Cylinder Two", "Silver Blue Light", "An Empty Stage", "Cylinder One", "Slow Time", "Cylinder Nine", "Soaring", "Cylinder Three", "Smiling Eyes", "Winter Reflections", "Cylinder Five", "Blooming Flower"],
};

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const work = join(root, "..", "Vellum-work");
const ALBUMS = [
  ["lounge", "Lounge"], ["late-night-lounge", "Late Night Lounge"], ["sunny-beats", "Sunny Beats"], ["city-nights", "City Nights"],
  ["acoustic-morning", "Acoustic Morning"], ["deep-focus", "Deep Focus"], ["quiet-piano", "Quiet Piano"], ["cafe-jazz", "Cafe Jazz"],
  ["lofi", "Lo-Fi"], ["lofi-chill", "Lo-Fi Chill"], ["piano", "Piano"], ["christmas", "Christmas"],
];

/** Composers the lists leave out, by the start of the title. */
const COMPOSERS = { "Goldberg Variations": "J.S. Bach", "Chopin: Nocturne": "Frédéric Chopin" };

const fail = (message) => { throw new Error(message); };
const once = (seen, value, what) => (seen.has(value.toLowerCase()) ? fail(`Repeated ${what}: ${value}`) : seen.add(value.toLowerCase()));

const songs = [["songs.json", "music"], ["songs2.json", "music"], ["songs3.json", "music-new"]].flatMap(([f, dir]) => JSON.parse(readFileSync(join(work, f), "utf8")).map((s) => ({ ...s, dir })));
const unused = new Set(["music", "music-new"].flatMap((dir) => readdirSync(join(work, dir))));
const skip = new Set([...SKIP, ...process.argv.slice(2)].map((s) => s.replace(/\.m4a$/, "")));
const files = new Set(), titles = new Set();
const byAlbum = new Map(ALBUMS.map(([id]) => [id, []]));

for (const s of songs) {
  const name = s.raw.replace(/\.[^.]+$/, "");
  const file = `${name}.m4a`;
  const list = byAlbum.get(s.album) ?? fail(`Unknown album: ${s.album}`);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.m4a$/.test(file)) fail(`Bad file name: ${file}`);
  once(files, file, "file name");
  once(titles, `${s.album}/${s.title.replace(/[<>:"/\\|?*]/g, "_")}`, "title");
  if (!unused.delete(file)) fail(`No file for: ${file}`);
  if (skip.delete(name) || (!(s.sec <= MAX_SECONDS) && !LONG.includes(name))) continue;
  // A note in brackets ("composition public domain", where two pages differ) is not part of the licence.
  const licence = /^(Public domain|CC0(?: 1\.0)?|CC BY (?:2\.5|3\.0|4\.0))(?: \(.*\))?$/.exec(s.licence)?.[1].replace("CC0 1.0", "CC0") ?? fail(`Unknown licence of ${file}: ${s.licence}`);
  if (!s.title || !s.artist || !/^https:\/\/\S+$/.test(s.source)) fail(`Title, artist or source missing: ${file}`);
  const title = s.title.replace(/ \(single file\)$/, "");
  const composer = s.artist.includes("composer") ? undefined : Object.entries(COMPOSERS).find(([start]) => title.startsWith(start))?.[1];
  const artist = composer ? `${s.artist}; composer ${composer}` : s.artist;
  // Where a copy elsewhere names another licence, link the page that gives this one.
  const source = s.licence.includes("artist's Bandcamp") ? s.licencePage : s.source;
  const data = readFileSync(join(work, s.dir, file));
  list.push({ title, artist, file, bytes: data.length, sha256: createHash("sha256").update(data).digest("hex"), licence, source });
}
if (unused.size) fail(`No song for: ${[...unused].join(", ")}`);
if (skip.size) fail(`Nothing to leave out called: ${[...skip].join(", ")}`);

const albums = ALBUMS.map(([id, name]) => {
  const tracks = byAlbum.get(id);
  const order = ORDER[id];
  if (order) {
    if (order.length !== tracks.length) fail(`${name}: ${tracks.length} songs, ${order.length} in ORDER`);
    const place = (t) => { const at = order.indexOf(t.title); return at < 0 ? fail(`Not in ORDER of ${name}: ${t.title}`) : at; };
    tracks.sort((a, b) => place(a) - place(b));
  }
  const artists = [...new Set(tracks.map((t) => t.artist.split(";")[0]))];
  return { id, name, artist: artists.length > 2 ? "Various artists" : artists.join(", "), tracks };
}).filter((a) => a.tracks.length);

writeFileSync(join(root, "src/assets/albums.json"), JSON.stringify(albums, null, 2) + "\n");
// Songs that leave the list stay in this one: people who have them still see the credit and can remove them.
const releasedFile = join(root, "src/assets/released-songs.json");
const released = JSON.parse(readFileSync(releasedFile, "utf8"));
for (const { id, tracks } of albums) {
  const now = new Map(tracks.map(({ title, artist, licence, source }) => [title.toLowerCase(), { title, artist, licence, source }]));
  released[id] = [...(released[id] ?? []).filter((t) => !now.has(t.title.toLowerCase())), ...now.values()];
}
writeFileSync(releasedFile, JSON.stringify(released, null, 2) + "\n");
console.log(`${albums.length} albums, ${albums.reduce((n, a) => n + a.tracks.length, 0)} songs`);
