// The numbers behind the desk (`/mesa`): series, the agitation index, chart
// geometry and the coverage stream. Self-contained on purpose — no imports —
// for two reasons: `node --test` loads it through load-ts.mjs, which cannot
// resolve relative imports, and the browser bundle imports the same functions,
// so the server and the scrubber can never disagree about a figure.

// -- deterministic noise --------------------------------------------------------

/** mulberry32: a seeded generator, so the sample series is the same on every
 *  boot, on every replica and in the gate. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a, to turn an instrument id into a seed. */
export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

// -- sessions ---------------------------------------------------------------------

/** The `n` weekdays that end on `endDay` (`YYYY-MM-DD`), oldest first. Weekends
 *  are skipped; holidays are not known here and are not pretended to be. */
export function sessionDays(endDay: string, n: number): string[] {
  const days: string[] = [];
  // Noon UTC, not midnight: stepping a whole day at a time from midnight is
  // where off-by-one days come from.
  const cursor = new Date(`${endDay}T12:00:00Z`);
  while (days.length < n) {
    const weekday = cursor.getUTCDay();
    if (weekday !== 0 && weekday !== 6) days.unshift(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return days;
}

export interface QuoteLike { id: string; value: number; decimals: number; changePct: number }

export interface Instrument {
  id: string;
  /** closing value per session, oldest first */
  closes: number[];
  /** day-on-day change in percent, same length as `closes` */
  moves: number[];
}

export interface History {
  /** `YYYY-MM-DD` per session, oldest first */
  days: string[];
  items: Instrument[];
  /** true while the series is generated instead of coming from a provider */
  sample: boolean;
}

// How much each instrument typically moves in a day, in percent. Only the
// sample generator reads it: a currency pair that swung like bitcoin would make
// the sample look broken rather than merely invented.
const SWING: Record<string, number> = { btc: 2.2, brent: 1.4, eurusd: 0.35, gold: 0.7 };

/**
 * A sample history that ENDS on today's snapshot: the last close is the quote's
 * value and the last move is its `changePct`, so the desk and the market bar
 * show the same number. Everything before that is generated, and the caller
 * says so on the page (`History.sample`).
 *
 * The series shares one stress curve — quiet, one rough patch around two thirds
 * of the window, quiet again — so the pulse has something to replay.
 */
export function sampleHistory(quotes: readonly QuoteLike[], endDay: string, sessions = 30): History {
  const days = sessionDays(endDay, sessions);
  const stress = (t: number) => 0.7 + 1.7 * Math.exp(-(((t - 0.62) / 0.07) ** 2));
  const items = quotes.map((quote) => {
    const next = rng(hash(quote.id));
    const swing = SWING[quote.id] ?? 0.8;
    const moves: number[] = [];
    for (let i = 0; i < sessions; i += 1) {
      // Three uniforms summed: close enough to a bell curve for a sample.
      const bell = (next() + next() + next() - 1.5) * 1.4;
      moves.push(swing * stress(i / (sessions - 1)) * bell);
    }
    moves[sessions - 1] = quote.changePct;
    const closes = new Array<number>(sessions);
    closes[sessions - 1] = quote.value;
    for (let i = sessions - 1; i > 0; i -= 1) closes[i - 1] = closes[i]! / (1 + moves[i]! / 100);
    const digits = 10 ** quote.decimals;
    return {
      id: quote.id,
      closes: closes.map((value) => Math.round(value * digits) / digits),
      moves: moves.map((value) => Math.round(value * 100) / 100),
    };
  });
  return { days, items, sample: true };
}

// -- the agitation index --------------------------------------------------------------

export type Band = 'calm' | 'normal' | 'tense' | 'storm';

/** Where each band starts. One list, read by the gauge, the chips and the test. */
export const BANDS: readonly { id: Band; from: number }[] = [
  { id: 'calm', from: 0 },
  { id: 'normal', from: 40 },
  { id: 'tense', from: 65 },
  { id: 'storm', from: 85 },
];

export function bandOf(index: number): Band {
  let band: Band = 'calm';
  for (const step of BANDS) if (index >= step.from) band = step.id;
  return band;
}

const mean = (values: readonly number[]) =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;

/**
 * Agitation per session, 0–100. For every instrument: how much it moved over
 * the last `window` sessions against how much it usually moves over the whole
 * series; then the average across instruments. 50 is an ordinary day, 100 is
 * twice the usual or more.
 *
 * It describes what already happened. It is not a forecast, and the page says so.
 */
export function agitation(items: readonly Instrument[], window = 5): number[] {
  const sessions = items[0]?.moves.length ?? 0;
  const usual = items.map((item) => mean(item.moves.map(Math.abs)) || 1);
  const out: number[] = [];
  for (let t = 0; t < sessions; t += 1) {
    const from = Math.max(0, t - window + 1);
    const ratio = mean(items.map((item, i) =>
      mean(item.moves.slice(from, t + 1).map(Math.abs)) / usual[i]!));
    out.push(Math.max(0, Math.min(100, Math.round(ratio * 50))));
  }
  return out;
}

export interface SessionStats { up: number; down: number; avg: number; top: number; topMove: number }

/** One session across every instrument: how many rose, how many fell, the
 *  average absolute move, and which one moved the most (as an index). */
export function sessionStats(items: readonly Instrument[], t: number): SessionStats {
  let up = 0;
  let down = 0;
  let top = 0;
  for (let i = 0; i < items.length; i += 1) {
    const move = items[i]!.moves[t] ?? 0;
    if (move > 0) up += 1;
    else if (move < 0) down += 1;
    if (Math.abs(move) > Math.abs(items[top]!.moves[t] ?? 0)) top = i;
  }
  return {
    up,
    down,
    avg: mean(items.map((item) => Math.abs(item.moves[t] ?? 0))),
    top,
    topMove: items[top]?.moves[t] ?? 0,
  };
}

export interface InstrumentSummary { up: number; down: number; peak: number; peakMove: number }

/** A whole series in one sentence's worth of facts: the text alternative of
 *  the hall, which is a canvas and says nothing to a screen reader. */
export function summarize(item: Instrument): InstrumentSummary {
  let peak = 0;
  for (let i = 1; i < item.moves.length; i += 1) {
    if (Math.abs(item.moves[i]!) > Math.abs(item.moves[peak]!)) peak = i;
  }
  return {
    up: item.moves.filter((move) => move > 0).length,
    down: item.moves.filter((move) => move < 0).length,
    peak,
    peakMove: item.moves[peak] ?? 0,
  };
}

/** Consecutive sessions in the same direction, ending at each session. Signed:
 *  +3 is three rises in a row, -2 two falls. */
export function streaks(moves: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < moves.length; i += 1) {
    const dir = Math.sign(moves[i]!);
    const prev = out[i - 1] ?? 0;
    out.push(dir !== 0 && Math.sign(prev) === dir ? prev + dir : dir);
  }
  return out;
}

// -- geometry ------------------------------------------------------------------------

export type Pt = [number, number];

const n2 = (value: number) => value.toFixed(2);

export const linePath = (pts: readonly Pt[]) =>
  pts.map((p, i) => `${i ? 'L' : 'M'}${n2(p[0])},${n2(p[1])}`).join('');

/** Catmull-Rom through the points, as cubic béziers. */
export function smoothPath(pts: readonly Pt[], tension = 0.5): string {
  if (pts.length < 2) return '';
  let d = `M${n2(pts[0]![0])},${n2(pts[0]![1])}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[i - 1] ?? pts[i]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[i + 2] ?? p2;
    const k = tension / 3;
    d += `C${n2(p1[0] + (p2[0] - p0[0]) * k)},${n2(p1[1] + (p2[1] - p0[1]) * k)} `
      + `${n2(p2[0] - (p3[0] - p1[0]) * k)},${n2(p2[1] - (p3[1] - p1[1]) * k)} `
      + `${n2(p2[0])},${n2(p2[1])}`;
  }
  return d;
}

export interface ChartGeometry {
  /** every close as a point in a 0–100 box, y down */
  pts: Pt[];
  line: string;
  area: string;
  lo: number;
  hi: number;
  /** three values for the grid, with their y in the box */
  ticks: { value: number; y: number }[];
}

/**
 * The chart, in a 0–100 box. The SVG stretches that box to whatever size the
 * panel has (`preserveAspectRatio="none"`) and the labels are HTML positioned
 * in percent — so the same geometry is right on a phone and on a wide screen,
 * and no label is ever scaled down to four pixels.
 */
export function chartGeometry(closes: readonly number[]): ChartGeometry {
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  // Head room above and below: a line that touches the frame reads as clipped.
  const pad = (max - min || Math.abs(max) || 1) * 0.12;
  const lo = min - pad;
  const hi = max + pad;
  const x = (i: number) => (closes.length > 1 ? (i / (closes.length - 1)) * 100 : 50);
  const y = (value: number) => 100 - ((value - lo) / (hi - lo)) * 100;
  const pts: Pt[] = closes.map((value, i) => [x(i), y(value)]);
  const line = linePath(pts);
  return {
    pts,
    line,
    area: `${line}L100,100L0,100Z`,
    lo: min,
    hi: max,
    ticks: [0.2, 0.5, 0.8].map((f) => {
      const value = lo + (hi - lo) * f;
      return { value, y: y(value) };
    }),
  };
}

// -- coverage ------------------------------------------------------------------------

export interface Coverage {
  /** `YYYY-MM-DD`, every calendar day between the first and the last story */
  days: string[];
  /** per day, the share of each topic in everything published up to that day */
  shares: number[][];
}

/**
 * What the portal has covered, by topic, as running shares. Cumulative rather
 * than per day because a newsroom that publishes three or four stories a day
 * has days with a single topic — a per-day stream would be a row of spikes.
 */
export function coverage(
  stories: readonly { day: string; topic: string }[], topics: readonly string[], maxDays = 30,
): Coverage {
  const sorted = [...stories].sort((a, b) => a.day.localeCompare(b.day));
  const last = sorted[sorted.length - 1]?.day;
  if (!last) return { days: [], shares: [] };

  const days: string[] = [];
  const cursor = new Date(`${sorted[0]!.day}T12:00:00Z`);
  for (;;) {
    const key = cursor.toISOString().slice(0, 10);
    days.push(key);
    if (key >= last) break;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  const counts = topics.map(() => 0);
  let total = 0;
  const shares = days.map((day) => {
    for (const story of sorted) {
      if (story.day !== day) continue;
      const i = topics.indexOf(story.topic);
      if (i < 0) continue;
      counts[i] = (counts[i] ?? 0) + 1;
      total += 1;
    }
    return counts.map((count) => (total ? count / total : 0));
  });
  return { days: days.slice(-maxDays), shares: shares.slice(-maxDays) };
}

/** The stream as closed paths in a 0–100 box, one per topic, bottom to top,
 *  plus where to hang each label on the right edge. */
export function streamPaths(shares: readonly (readonly number[])[]): { d: string; mid: number; share: number }[] {
  const first = shares[0];
  if (!first) return [];
  const x = (i: number) => (shares.length > 1 ? (i / (shares.length - 1)) * 100 : 0);
  // One day is a single column, not a line: draw it as a full-width bar.
  const rows = shares.length > 1 ? shares : [first, first];
  const px = (i: number) => (shares.length > 1 ? x(i) : i * 100);
  const sum = (row: readonly number[], to: number) => row.slice(0, to).reduce((a, b) => a + b, 0);
  return first.map((_, topic) => {
    const top: Pt[] = rows.map((row, i) => [px(i), 100 - sum(row, topic + 1) * 100]);
    const bottom: Pt[] = rows.map((row, i) => [px(i), 100 - sum(row, topic) * 100]);
    const back = [...bottom].reverse();
    const end = rows[rows.length - 1]!;
    return {
      d: `${smoothPath(top)}L${n2(back[0]![0])},${n2(back[0]![1])}${smoothPath(back).replace(/^M[^C]*/, '')}Z`,
      mid: 100 - (sum(end, topic) + (end[topic] ?? 0) / 2) * 100,
      share: end[topic] ?? 0,
    };
  });
}
