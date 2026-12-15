// desk.test.mjs — the numbers behind `/mesa`. The page draws them four
// different ways (a gauge, a chart, a canvas, a particle cloud); if the series
// underneath is wrong, all four are wrong together and none of them looks it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadTs } from '../lib/load-ts.mjs';

const {
  BANDS, agitation, bandOf, chartGeometry, coverage, sampleHistory, sessionDays,
  sessionStats, streaks, streamPaths, summarize,
} = await loadTs(new URL('../lib/desk/series.ts', import.meta.url));

const seed = JSON.parse(readFileSync(new URL('../lib/content/seed.data.json', import.meta.url), 'utf8'));
const QUOTES = seed.market.quotes;

test('sessions are weekdays, oldest first, ending on the day asked for', () => {
  // 2026-08-06 is a Thursday.
  const days = sessionDays('2026-08-06', 6);
  assert.deepEqual(days, ['2026-07-30', '2026-07-31', '2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06']);
  // Asked for a Sunday, the last session is the Friday before it.
  assert.equal(sessionDays('2026-08-09', 3).at(-1), '2026-08-07');
});

test('the sample history ends exactly on the snapshot the market bar shows', () => {
  const history = sampleHistory(QUOTES, '2026-08-06', 30);
  assert.equal(history.sample, true);
  assert.equal(history.days.length, 30);
  assert.equal(history.items.length, QUOTES.length);
  for (const [i, quote] of QUOTES.entries()) {
    const item = history.items[i];
    assert.equal(item.id, quote.id);
    assert.equal(item.closes.length, 30);
    assert.equal(item.moves.length, 30);
    // Two different numbers for the same instrument on one page is the bug.
    assert.equal(item.closes.at(-1), quote.value, `${quote.id}: last close`);
    assert.equal(item.moves.at(-1), quote.changePct, `${quote.id}: last move`);
    assert.ok(item.closes.every((value) => Number.isFinite(value) && value > 0), `${quote.id}: closes`);
  }
});

test('the sample history is the same on every boot', () => {
  assert.deepEqual(sampleHistory(QUOTES, '2026-08-06'), sampleHistory(QUOTES, '2026-08-06'));
});

test('agitation is 0–100, one value per session, and follows the size of the moves', () => {
  const flat = [{ id: 'a', closes: [], moves: [1, -1, 1, -1, 1, -1, 1, -1] }];
  // Every day moves exactly as much as usual: an ordinary day is 50.
  assert.deepEqual(agitation(flat, 3), [50, 50, 50, 50, 50, 50, 50, 50]);

  const rough = [{ id: 'a', closes: [], moves: [0.2, -0.2, 0.2, -0.2, 3, -3, 3, 0.2] }];
  const index = agitation(rough, 2);
  assert.equal(index.length, 8);
  assert.ok(index.every((value) => value >= 0 && value <= 100));
  assert.ok(index[5] > index[1], 'the rough patch must read higher than the quiet start');
  assert.equal(index[5], 100, 'more than twice the usual saturates at 100');
});

test('agitation of no instruments is an empty series, not a crash', () => {
  assert.deepEqual(agitation([]), []);
});

test('bands cover 0–100 with no gap and no overlap', () => {
  assert.equal(BANDS[0].from, 0);
  assert.deepEqual(BANDS.map((b) => b.from), [...BANDS.map((b) => b.from)].sort((a, b) => a - b));
  assert.equal(bandOf(0), 'calm');
  assert.equal(bandOf(39), 'calm');
  assert.equal(bandOf(40), 'normal');
  assert.equal(bandOf(64), 'normal');
  assert.equal(bandOf(65), 'tense');
  assert.equal(bandOf(85), 'storm');
  assert.equal(bandOf(100), 'storm');
});

test('session stats count rises and falls and find the biggest mover', () => {
  const items = [
    { id: 'a', closes: [], moves: [0.5] },
    { id: 'b', closes: [], moves: [-2] },
    { id: 'c', closes: [], moves: [0] },
  ];
  const stats = sessionStats(items, 0);
  assert.equal(stats.up, 1);
  assert.equal(stats.down, 1);
  assert.equal(stats.top, 1);
  assert.equal(stats.topMove, -2);
  assert.ok(Math.abs(stats.avg - 2.5 / 3) < 1e-9);
});

test('a summary counts directions and points at the biggest move, whatever its sign', () => {
  const s = summarize({ id: 'a', closes: [], moves: [0.4, -3.1, 0.2, 0, 1.5] });
  assert.deepEqual(s, { up: 3, down: 1, peak: 1, peakMove: -3.1 });
});

test('streaks are signed and reset on a turn or a flat day', () => {
  assert.deepEqual(streaks([1, 2, -1, -1, -1, 0, 3]), [1, 2, -1, -2, -3, 0, 1]);
});

test('the chart box keeps every point inside 0–100 and leaves head room', () => {
  const g = chartGeometry([10, 12, 11, 15]);
  assert.equal(g.pts.length, 4);
  assert.equal(g.pts[0][0], 0);
  assert.equal(g.pts[3][0], 100);
  for (const [x, y] of g.pts) {
    assert.ok(x >= 0 && x <= 100);
    assert.ok(y > 0 && y < 100, 'a line that touches the frame reads as clipped');
  }
  assert.equal(g.lo, 10);
  assert.equal(g.hi, 15);
  assert.ok(g.line.startsWith('M0.00,'));
  assert.ok(g.area.endsWith('L100,100L0,100Z'));
});

test('a flat series still draws: no division by zero', () => {
  const g = chartGeometry([5, 5, 5]);
  assert.ok(g.pts.every(([, y]) => Number.isFinite(y)));
});

test('coverage is cumulative, fills the days in between and always sums to one', () => {
  const c = coverage([
    { day: '2026-08-06', topic: 'macro' },
    { day: '2026-08-03', topic: 'macro' },
    { day: '2026-08-06', topic: 'fx' },
    { day: '2026-08-06', topic: 'unknown' },
  ], ['macro', 'fx']);
  assert.deepEqual(c.days, ['2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06']);
  assert.deepEqual(c.shares[0], [1, 0]);
  // Nothing published on the 4th: the share stands, it does not drop to zero.
  assert.deepEqual(c.shares[1], [1, 0]);
  assert.deepEqual(c.shares[3], [2 / 3, 1 / 3]);
  for (const row of c.shares) assert.ok(Math.abs(row.reduce((a, b) => a + b, 0) - 1) < 1e-9);
});

test('coverage with no stories is empty, and the stream draws nothing', () => {
  const c = coverage([], ['macro']);
  assert.deepEqual(c, { days: [], shares: [] });
  assert.deepEqual(streamPaths(c.shares), []);
});

test('the stream stacks to the full height and labels each band at its middle', () => {
  const bands = streamPaths([[0.5, 0.5], [0.25, 0.75]]);
  assert.equal(bands.length, 2);
  assert.equal(bands[0].share, 0.25);
  assert.equal(bands[0].mid, 87.5);
  assert.equal(bands[1].mid, 37.5);
  for (const band of bands) assert.match(band.d, /^M.*Z$/);
  // A single day is drawn as a bar across the whole width, not as nothing.
  const one = streamPaths([[0.4, 0.6]]);
  assert.match(one[0].d, /100\.00/);
});
