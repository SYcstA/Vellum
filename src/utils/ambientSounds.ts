/** One sound with one or more levels, quiet to strong. `usual` is where it starts. */
export type AmbientSound = { id: string; name: string; usual: number; levels: { file: string; name: string }[] };

/** Files are assets/sounds/<id>-<n>.ogg, numbered in this order. */
const sound = (id: string, name: string, levels: string[] = [""], usual = Math.floor(levels.length / 2)): AmbientSound => ({
  id, name, usual, levels: levels.map((level, i) => ({ file: `${id}-${i + 1}`, name: level })),
});
/** Made in code, see ambient.ts. */
const noise = (id: string, name: string): AmbientSound => ({ id, name, usual: 0, levels: [{ file: id, name: "" }] });

export const AMBIENT: AmbientSound[] = [
  sound("rain", "Rain", ["Light", "Steady"]),
  sound("rain-indoors", "Rain indoors"),
  sound("rain-car", "Rain in car", ["Light", "Steady", "Heavy"]),
  sound("rain-tent", "Rain on tent"),
  sound("thunder", "Thunder", ["Distant", "Low", "Rolling", "Strikes"], 2),
  sound("waves", "Waves"),
  sound("seagulls", "Seagulls", ["Morning", "Few", "Close", "Flock"], 2),
  sound("stream", "Stream", ["Light", "Steady", "Strong"]),
  sound("wind", "Wind"),
  sound("birds", "Birds", ["Dawn", "Riverside", "Deep forest"], 0),
  sound("night", "Night", ["Woods", "Crickets"], 0),
  sound("fire", "Fireplace"),
  sound("cafe", "Cafe", ["Quiet", "Chatter", "Busy"], 0),
  sound("train", "Train", ["Quiet", "Steam", "Wooden", "Diesel", "Rails"], 1),
  sound("ac", "Air conditioner", ["Hum", "Vent"]),
  sound("typing", "Typing", ["Soft", "Clicky"], 0),
  noise("white", "White noise"),
  noise("pink", "Pink noise"),
  noise("brown", "Brown noise"),
];
