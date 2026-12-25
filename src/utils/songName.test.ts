import { expect, it } from "vitest";
import { FREE_ALBUMS, songName } from "./albums";

/** What the lists call every free song, by album: classical ones with their composer in one short form, the others by their title alone. */
const NAMES: Record<string, string[]> = {
  "Lounge": [
    "Ultralounge", "Green Salon", "Backbay Lounge", "Through the looking glass",
    "BossaBossa", "Santorini (chillout version)", "Backed Vibes (clean)", "Daydream",
    "Jazz Brunch",
  ],
  "Late Night Lounge": [
    "Dream keeper", "Study And Relax", "Evening whispers", "Vibing Over Venus",
    "Shades of purple", "Just As Soon", "Do not disturb", "Night in Venice",
    "Subtle seduction",
  ],
  "Sunny Beats": [
    "Cafezinho com Leite", "Day Bird", "Smoothie", "Easy nostalgia with melodica !",
    "Georgetown Cafe", "Night Owl", "Crazy Cat Lady", "Road 1 Chill",
    "East Side Manhattan", "Mell's Parade", "Chilling", "My Always Mood",
  ],
  "City Nights": [
    "Cloudloop", "Limit 70", "Madrugada", "HEAVN",
    "Chill Wave", "My Luck", "Systematic", "Floating Cities",
    "Decompress", "Inspired",
  ],
  "Acoustic Morning": [
    "Morning", "Fire Tree", "Clear Air", "Sincere Love",
    "Windswept", "Solitary Bee", "Somewhere Sunny (ver 2)", "Stay Quiet",
    "Breezy May (Acoustic)", "Midnight Tale", "Bluebell (Acoustic)", "Enchanted Journey",
    "Pachelbel: Canon in D for Two Harps", "Pachelbel: Canon in D Major",
  ],
  "Deep Focus": [
    "Candle Flicker", "Cylinder Two", "Silver Blue Light", "An Empty Stage",
    "Cylinder One", "Slow Time", "Cylinder Nine", "Soaring",
    "Cylinder Three", "Smiling Eyes", "Winter Reflections", "Cylinder Five",
    "Blooming Flower",
  ],
  "Quiet Piano": [
    "Satie: Gymnopedie No. 1", "Debussy: Clair de lune", "Bach: Prelude No. 1 in C major", "Mendelssohn: Venetian Boat Song",
    "Woman with Black Cravat", "Chopin: Prelude Op. 28 No. 13 in F-sharp major", "Schumann: Child Falling Asleep", "Satie: Three Gnossiennes",
    "Bach: Prelude No. 8 in E-flat minor", "Satie: Gymnopedie No. 3", "Rameau in Meditation", "Chopin: Prelude Op. 28 No. 6 in B minor",
    "Bach: Prelude No. 4 in C-sharp minor", "Schumann: The Poet Speaks",
  ],
  "Cafe Jazz": [
    "George Street Shuffle", "Lobby Time", "Airport Lounge", "Cool Vibes",
    "Smooth Lovin", "Bossa Antigua", "Poppers and Prosecco", "74 Frank Street",
    "Long Stroll", "Apero Hour", "Walking Along",
  ],
  "Lo-Fi": [
    "Sweet You", "Old Saga", "Love Him", "Love Her",
    "Softly", "Sweet Me", "Beach", "Shoepop",
  ],
  "Lo-Fi Chill": [
    "Drowning in your smile", "Dancing in the street", "Aeroplane", "I'm glad you are here with me",
    "This pain is soft but here", "Where I'm High", "Happy Sadie", "Soft as a dry pillow",
  ],
  "Piano": [
    "Beethoven: Moonlight Sonata, 1st movement", "Chopin: Nocturne Op. 9 No. 2", "Beethoven: Für Elise", "Bach: Goldberg Variations, Aria",
    "Schumann: Träumerei", "Chopin: Nocturne in C-sharp minor", "Beethoven: Pathétique Sonata, 2nd movement", "Chopin: Nocturne Op. 27 No. 2",
    "Bach: Goldberg Variations, Variation 13", "Chopin: Nocturne Op. 32 No. 1", "Bach: Goldberg Variations, Variation 25", "Chopin: Nocturne Op. 55 No. 2",
    "Chopin: Nocturne Op. 62 No. 2", "Bach: Goldberg Variations, Aria da capo",
  ],
  "Christmas": [
    "Silent Night", "The First Noel", "Oh Holy Night", "Away in a Manger",
    "Jingle Bells (Calm)", "Oh, Little Town of Bethlehem", "Still, Still, Still", "Deck the Halls",
    "It Came Upon a Midnight Clear", "All Through the Night", "Angels We Have Heard on High", "Adeste Fideles (Shorter)",
    "What Child Is This", "Winter Chimes",
  ],
};

it("every free song has one short name", () => {
  expect(Object.values(NAMES).flat()).toHaveLength(136);
  expect(Object.fromEntries(FREE_ALBUMS.map((a) => [a.name, a.tracks.map(songName)]))).toEqual(NAMES);
});
