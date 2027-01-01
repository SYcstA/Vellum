export type Rect = { x: number; y: number; width: number; height: number };
export type WidgetName = "todo" | "calendar" | "notes" | "log" | "settings" | "focus" | "sound";
/** What has a place of its own: Sound has one for each of its two forms. */
export type PlaceName = WidgetName | "soundBar";

export const BOTTOM = 92; // MasterDock: bottom-6 plus its height
const CONTROLS = { width: 152, height: 56 }; // window controls, top right
const HEADER = 46;
const LOGO = 80; // top centre; it takes no clicks, so it may be covered
/** Sound as a bar is always this high. */
export const BAR = 92;

type Range = [min: number, want: number, max: number];
/** `weight` is how much it hurts when a widget gets less than it wants; `grows` with a screen beyond 1920x1080. */
type Taste = { w: Range; h: Range; weight: number; grows?: boolean };
const TASTE: Record<PlaceName, Taste> = {
  calendar: { w: [300, 440, 500], h: [340, 440, 500], weight: 2 },
  todo: { w: [320, 440, 560], h: [280, 480, 800], weight: 2, grows: true },
  notes: { w: [380, 760, 1000], h: [280, 560, 800], weight: 3, grows: true },
  sound: { w: [280, 340, 400], h: [260, 640, 1000], weight: 1 },
  soundBar: { w: [360, 440, 560], h: [BAR, BAR, BAR], weight: 1 },
  focus: { w: [280, 320, 420], h: [260, 310, 360], weight: 1 },
  settings: { w: [280, 320, 400], h: [260, 380, 460], weight: 0.6 },
  log: { w: [300, 340, 480], h: [200, 240, 320], weight: 0.5 },
};
/** The least width and height of each. */
export const MIN = Object.fromEntries(Object.entries(TASTE).map(([n, { w, h }]) => [n, [w[0], h[0]]])) as Record<PlaceName, [number, number]>;
/** From left to right by the first widget of a column, and from top to bottom in it. */
export const ORDER: PlaceName[] = ["calendar", "todo", "notes", "focus", "settings", "log", "sound", "soundBar"];
const ALL = ORDER.filter((n) => n !== "soundBar");
/** Who gives way first when there is no room for all. */
export const RANK: PlaceName[] = ["notes", "todo", "calendar", "sound", "soundBar", "focus", "settings", "log"];

/** A column that ends this much above the bottom line is stretched to it. */
const NEARLY = 0.2;
const MAINS: PlaceName[] = ["calendar", "todo", "notes"];
const LEAST: PlaceName[] = ["settings", "log"];
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));

/** Rows from top to bottom; only the last one may hold widgets side by side. */
type Column = PlaceName[][];

/** All ways to split the widgets over columns. */
function groups(names: PlaceName[]): PlaceName[][][] {
  if (names.length === 0) return [[]];
  const [first, ...rest] = names;
  return groups(rest).flatMap((g) => [
    [[first], ...g],
    ...g.map((column, i) => [[first, ...column], ...g.filter((_, j) => j !== i)]),
  ]);
}
const rowsOf = (column: PlaceName[]): Column[] =>
  column.map((_, i) => [...column.slice(0, i).map((n) => [n]), column.slice(i)])
    .filter((c) => (column.length === 1 || c.length > 1) && (!column.includes("soundBar") || c[c.length - 1].length === 1));

const known = new Map<string, Column[][]>();
function arrangements(names: PlaceName[]): Column[][] {
  const key = ORDER.filter((n) => names.includes(n)).join();
  if (!known.has(key)) known.set(key, allArrangements(names));
  return known.get(key)!;
}
function allArrangements(names: PlaceName[]): Column[][] {
  const at = (column: PlaceName[]) => ORDER.indexOf(column[0]);
  return groups(ORDER.filter((n) => names.includes(n))).flatMap((g) =>
    g.sort((a, b) => at(a) - at(b)).some((c, i) => i > 0 && i < g.length - 1 && c.includes("soundBar")) ? [] : g.reduce<Column[][]>((all, column) => all.flatMap((a) => rowsOf(column).map((c) => [...a, c])), [[]]));
}

/** Everybody the same part of the way from the minimum to what it wants, or from there to its maximum. */
function share(ranges: Range[], total: number): number[] {
  const [min, want, max] = [0, 1, 2].map((i) => sum(ranges.map((r) => r[i])));
  const [from, part] = total < want ? [0, (total - min) / (want - min)] : [1, max > want ? Math.min(1, (total - want) / (max - want)) : 0];
  return ranges.map((r) => Math.floor(r[from] + (r[from + 1] - r[from]) * part));
}

type Laid = { rects: Partial<Record<PlaceName, Rect>>; cost: number; gap: number };

/** The best arrangement of all these widgets in `room` without overlap, if there is one below `limit`. */
function arrange(names: PlaceName[], room: Rect, gap: number, limit: number): Laid | null {
  let best: Laid | null = null;
  const big = clamp(Math.min(room.width / 1792, room.height / 796), 1, 1.25);
  const ranges = Object.fromEntries(names.map((n) => {
    const { w, h, grows } = TASTE[n];
    const range = ([min, want, max]: Range): Range => (grows ? [min, want * big, max * big] : [min, want, max]);
    return [n, { w: range(w), h: range(h) }];
  })) as Record<PlaceName, { w: Range; h: Range }>;
  const three = (of: (i: number) => number): Range => [of(0), of(1), of(2)];
  const gaps = (list: unknown[]) => gap * (list.length - 1);

  for (const columns of arrangements(names)) {
    // The first row of a column says how wide it may get.
    const wide = columns.map((c) => {
      const [min, want, max] = c.map((row) => three((i) => sum(row.map((n) => ranges[n].w[i])) + gaps(row)))
        .reduce((a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), a[2]]);
      return [min, want, Math.max(want, max)] as Range;
    });
    const freeW = room.width - gaps(columns);
    if (sum(wide.map((r) => r[0])) > freeW) continue;
    const tall = columns.map((c) => c.map((row) => three((i) => Math.max(...row.map((n) => ranges[n].h[i])))));
    const total = (i: number) => tall.map((rows) => sum(rows.map((r) => r[i])) + gaps(rows));
    const least = Math.max(...total(0));
    if (least > room.height) continue;
    const widths = share(wide, freeW);
    const groupW = sum(widths) + gaps(columns);

    for (const height of new Set([room.height, ...total(1), ...total(2)].map((h) => Math.floor(clamp(h, least, room.height))))) {
      const heights = tall.map((rows) => {
        const list = share(rows, height - gaps(rows));
        const short = height - sum(list) - gaps(rows);
        const elastic = rows.filter(([min, , max]) => max > min).length;
        if (short >= NEARLY * height || elastic === 0) return list;
        // Only the last row may be the bar, which is always the same height.
        return list.map((h, i) => (i < elastic ? h + Math.floor(short / elastic) + (i === elastic - 1 ? short % elastic : 0) : h));
      });
      const used = heights.map((list) => sum(list) + gaps(list));
      const holes = sum(widths.map((w, c) => w * (height - used[c]))) / (groupW * height);
      let cost = 5 * holes + 2.2 * (1 - (groupW * height) / (room.width * room.height));
      const rects: Laid["rects"] = {};
      let x = room.x + Math.floor((room.width - groupW) / 2);
      const top = room.y + Math.floor((room.height - height) / 2);
      for (let c = 0; c < columns.length && cost < limit; c++) {
        const rows = columns[c];
        const last = c === columns.length - 1, outer = c === 0 || last;
        // A column of nothing but the least relevant ones stands on the bottom line.
        let y = top + (LEAST.includes(rows[0][0]) ? height - used[c] : 0);
        if (rows.flat().filter((n) => MAINS.includes(n)).length > 1) cost += 1.2;
        rows.forEach((row, r) => {
          if (row[0] === "soundBar") y = top + height - BAR;
          const inRow = share(row.map((n) => ranges[n].w), widths[c] - gaps(row));
          // Wider than anybody's maximum: spread what is left.
          const extra = Math.floor((widths[c] - sum(inRow) - gaps(row)) / row.length);
          let left = x;
          row.forEach((n, i) => {
            let width = i === row.length - 1 ? x + widths[c] - left : inRow[i] + extra;
            if (n === "soundBar" && width > ranges[n].w[2]) {
              if (last) left += width - ranges[n].w[2]; // into the corner
              width = ranges[n].w[2];
            }
            rects[n] = { x: left, y, width, height: heights[c][r] };
            left += width + gap;
            const { w, h } = ranges[n];
            cost += TASTE[n].weight * (missing(w, width) + missing(h, heights[c][r])) + excess(w, width) + excess(h, heights[c][r]);
            if (LEAST.includes(n) && !(outer && r === rows.length - 1)) cost += 1;
            if (!last) cost += n === "sound" ? 3 : n === "soundBar" ? 1 : 0;
          });
          y += heights[c][r] + gap;
        });
        x += widths[c] + gap;
      }
      if (cost < limit) { limit = cost; best = { rects, cost, gap }; }
    }
  }
  return best;
}

const missing = ([min, want]: Range, is: number) => (is < want ? ((want - is) / (want - min)) ** 1.5 : 0);
const excess = ([, , max]: Range, is: number) => 3 * Math.max(0, is / max - 1);

const overlap = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

/** The place in `room` that covers the least of `taken` and of their headers, bottom corners first. */
function leastCovering(size: { width: number; height: number }, taken: Rect[], room: Rect, gap: number): Rect & { covers: number } {
  const width = Math.min(size.width, room.width), height = Math.min(size.height, room.height);
  const right = room.x + room.width - width, bottom = room.y + room.height - height;
  const xs = [right, room.x, ...taken.flatMap((t) => [t.x + t.width + gap, t.x - gap - width])].filter((x) => x >= room.x && x <= right);
  const ys = [bottom, room.y, ...taken.flatMap((t) => [t.y - gap - height, t.y + t.height + gap])].filter((y) => y >= room.y && y <= bottom);
  let best: (Rect & { covers: number }) | undefined;
  for (const y of ys) for (const x of xs) {
    const at = { x, y, width, height };
    const covers = sum(taken.map((t) => overlap(at, t) + 3 * overlap(at, { ...t, height: HEADER })));
    if (!best || covers < best.covers) best = { ...at, covers };
  }
  return best!;
}

type Room = { room: Rect; gap: number; cost: number };
type Places = Partial<Record<PlaceName, Rect>>;

const memo = new Map<string, Places>();
/** Tidy places in the best of `rooms`. What does not fit goes over the others, the least relevant first. */
function tidyIn(names: PlaceName[], rooms: Room[]): Places {
  const key = JSON.stringify([names, rooms]);
  if (!memo.has(key)) memo.set(key, search(names, rooms));
  return memo.get(key)!;
}
function search(names: PlaceName[], rooms: Room[]): Places {
  // Sound goes to the right edge, as a bar into the corner, if the others leave that free.
  const sound = names.find((n) => n === "sound" || n === "soundBar");
  if (sound) {
    const { room } = rooms[0], { w, h } = TASTE[sound];
    const width = Math.min(w[1], room.width), height = Math.min(h[2], room.height);
    const at = { x: room.x + room.width - width, y: room.y + room.height - height, width, height };
    const rest = tidyIn(names.filter((n) => n !== sound), rooms);
    if (height >= h[0] && Object.values(rest).every((r) => overlap(r, at) === 0)) return { ...rest, [sound]: at };
  }
  const kept = RANK.filter((n) => names.includes(n));
  const over: PlaceName[] = [];
  let best: Laid | null = null;
  while (kept.length > 0) {
    let limit = Infinity;
    for (const { room, gap, cost } of rooms) {
      const laid = arrange(kept, room, gap, limit - cost);
      if (laid) { best = laid; limit = laid.cost + cost; }
    }
    if (best) break;
    over.unshift(kept.pop()!);
  }
  const { rects, gap }: Pick<Laid, "rects" | "gap"> = best ?? { rects: {}, gap: 0 };
  for (const n of over) {
    const { covers: _, ...at } = leastCovering({ width: MIN[n][0], height: MIN[n][1] }, Object.values(rects), rooms[0].room, gap);
    rects[n] = at;
  }
  return rects;
}

/** What is left of a window of this size; whole pixels. */
function inside(width: number, height: number, gap: number, top: number, bottom: number, right = 0): Rect {
  const y = Math.round(clamp(height - bottom, 0, top));
  return { x: Math.min(gap, Math.floor(width)), y, width: Math.max(0, Math.floor(width) - 2 * gap - right), height: Math.max(0, Math.floor(height - bottom) - y) };
}

/** Tidy places in the Dashboard: clear of the dock, the window controls and, if there is room, the logo. */
export const tidyLayout = (width: number, height: number, names: PlaceName[] = ALL): Places => tidyIn(names, [
  { room: inside(width, height, 16, LOGO, BOTTOM + 12), gap: 16, cost: 0 },
  { room: inside(width, height, 16, CONTROLS.height, BOTTOM + 12), gap: 16, cost: 0.3 },
  { room: inside(width, height, 8, CONTROLS.height, BOTTOM + 4), gap: 8, cost: 0.8 },
  // Beside the window controls rather than on top of each other.
  { room: inside(width, height, 4, 0, BOTTOM, CONTROLS.width), gap: 4, cost: 2 },
]);

/** Tidy places on a screen of which `top` and `bottom` are taken by the dock. */
export const tidyScreen = (width: number, height: number, top: number, bottom: number, names: PlaceName[] = ALL): Places => tidyIn(names, [
  { room: inside(width, height, 16, top + 16, bottom + 16), gap: 16, cost: 0 },
  { room: inside(width, height, 4, top + 4, bottom + 4), gap: 4, cost: 1 },
]);

/** Places for widgets nobody has moved yet: the everyday ones have the room to themselves. */
export function untouched(tidy: (names: PlaceName[]) => Places, bar = false): Places {
  const all = ALL.map((n) => (bar && n === "sound" ? "soundBar" : n));
  return { ...tidy(all), ...tidy(all.filter((n) => !LEAST.includes(n))) };
}

/** How far the list folds out of the bar. */
const LIST = 372;
/** The bar with its list folded out; to the side with more room if there is not enough below. */
export function unfold(bar: Rect, room: Rect, zoom = 1): Rect & { up: boolean } {
  const below = room.y + room.height - bar.y - bar.height, above = bar.y - room.y;
  const up = below < LIST * zoom && above > below;
  const by = Math.round(clamp(up ? above : below, 0, LIST * zoom));
  return { ...bar, y: up ? bar.y - by : bar.y, height: bar.height + by, up };
}

/** Where the Dashboard has room for a widget. */
export const dashboardRoom = (width: number, height: number): Rect => inside(width, height, 16, CONTROLS.height, BOTTOM + 12);

/** For a widget that would open on top of another one: a free place for it at the same size, if there is any. */
export function freePlace(own: Rect, taken: Rect[], room: Rect, gap = 16): Rect | null {
  if (!taken.some((t) => overlap(own, t) >= 0.5 * Math.min(own.width * own.height, t.width * t.height))) return null;
  const { covers, ...at } = leastCovering(own, taken, room, gap);
  return covers === 0 && at.width === own.width && at.height === own.height ? at : null;
}
