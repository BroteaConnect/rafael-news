// What the desk does in the browser. The page is complete without this file:
// every figure is already in the HTML. This adds the replay — one range input
// that the pulse, the chart, the chips and the hall all follow — and the two
// canvases.
//
// The panels do not talk to each other. They read one piece of state (`sel`,
// the session on screen) and one function repaints whatever depends on it, so
// scrubbing never leaves two panels on two different days.
import { createCore, type Core, type Rgb } from './core';
import { HALL_H, HALL_W, createHall, type Hall, type HallMode } from './hall';
import { bandOf, chartGeometry, sessionStats, summarize, type Band, type Instrument } from './series';

interface Boot {
  intl: string;
  days: string[];
  items: { n: string; d: number; c: number[]; m: number[] }[];
  idx: number[];
  band: Record<Band, string>;
  still: string;
  live: string;
  replay: string;
}

const ARROW = { up: '▲', down: '▼', flat: '–' } as const;
const dirOf = (move: number) => (move > 0 ? 'up' : move < 0 ? 'down' : 'flat');
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;

/** Madrid's session clock. Every minute comes from the browser's clock read in
 *  the outlet's timezone, never from the server: the page is cached. */
function sessionClock() {
  const box = $('desk-session');
  const state = $('session-state');
  const fill = $('session-fill');
  if (!box || !state || !fill) return;
  const OPEN = 9 * 60;
  const CLOSE = 17 * 60 + 35;
  const clock = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Madrid', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const tick = () => {
    const parts = Object.fromEntries(clock.formatToParts(new Date()).map((p) => [p.type, p.value]));
    const minutes = Number(parts.hour) * 60 + Number(parts.minute);
    const weekend = parts.weekday === 'Sat' || parts.weekday === 'Sun';
    const phase = weekend ? 'weekend' : minutes < OPEN ? 'before' : minutes <= CLOSE ? 'open' : 'after';
    state.textContent = box.dataset[phase] ?? '';
    const done = phase === 'open' ? (minutes - OPEN) / (CLOSE - OPEN) : phase === 'after' ? 1 : 0;
    fill.style.width = `${(done * 100).toFixed(1)}%`;
  };
  tick();
  setInterval(tick, 30_000);
}

export function boot() {
  const root = $('desk');
  if (!root) return;
  sessionClock();

  const raw = $('desk-data')?.textContent;
  if (!raw) return;
  const data = JSON.parse(raw) as Boot;
  const items: Instrument[] = data.items.map((item) => ({ id: item.n, closes: item.c, moves: item.m }));
  const last = data.days.length - 1;
  let sel = last;
  let inst = 0;

  const quote = (value: number, decimals: number) =>
    new Intl.NumberFormat(data.intl, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value);
  const signed = new Intl.NumberFormat(data.intl, {
    style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'always',
  });
  const plain = new Intl.NumberFormat(data.intl, { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pct = (move: number) => signed.format(move / 100);

  // A token as the canvases need it: three numbers. Resolved through a probe so
  // whatever the theme declares — hex today — arrives as rgb().
  const token = (name: string): Rgb => {
    const probe = document.createElement('i');
    probe.style.color = `var(${name})`;
    root.append(probe);
    const [r = 0, g = 0, b = 0] = (getComputedStyle(probe).color.match(/[\d.]+/g) ?? []).map(Number);
    probe.remove();
    return [r / 255, g / 255, b / 255];
  };
  const accent = token('--accent');
  const text = token('--text');
  const surface = token('--surface');
  const blend = (a: Rgb, b: Rgb, t: number): Rgb =>
    [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

  // -- the two canvases ---------------------------------------------------------
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let paused = reduced;

  const coreCanvas = $<HTMLCanvasElement>('desk-core');
  // A phone gets a third of the points: the cloud reads the same and the
  // battery notices the difference.
  const core: Core | null = coreCanvas
    ? createCore(
      coreCanvas,
      // Deep, mid and hot, all derived from the accent and the text tokens.
      [[accent[0] * 0.4, accent[1] * 0.22, accent[2] * 0.9], [accent[0] * 0.8, accent[1] * 0.66, accent[2] * 0.92], blend(accent, text, 0.85)],
      window.innerWidth < 760 ? 16_000 : 48_000,
    )
    : null;

  const hallCanvas = $<HTMLCanvasElement>('desk-hall');
  const hallBox = $('desk-hall-box');
  if (hallBox) hallBox.hidden = false;
  const hall: Hall | null = hallCanvas
    ? createHall(hallCanvas, data.items.map((item) => item.m), {
      dim: blend(surface, accent, 0.24), accent, up: token('--ok'), down: token('--danger'), text,
    })
    : null;

  // Each canvas runs only while it is on screen and the reader has not paused.
  const visible = new Map<Element, boolean>();
  const sync = () => {
    if (core && coreCanvas) (paused || !visible.get(coreCanvas) ? core.stop() : core.start());
    if (hall && hallCanvas) (paused || !visible.get(hallCanvas) ? hall.stop() : hall.start());
  };
  const watcher = new IntersectionObserver((entries) => {
    for (const entry of entries) visible.set(entry.target, entry.isIntersecting);
    sync();
  });
  if (coreCanvas) watcher.observe(coreCanvas);
  if (hallCanvas) watcher.observe(hallCanvas);

  const pause = $<HTMLButtonElement>('desk-pause');
  const showPause = () => {
    if (!pause) return;
    pause.textContent = (paused ? pause.dataset.resume : pause.dataset.pause) ?? '';
    pause.setAttribute('aria-pressed', String(paused));
    root.classList.toggle('is-paused', paused);
  };
  if (pause) {
    pause.hidden = false;
    pause.addEventListener('click', () => { paused = !paused; showPause(); sync(); show(); });
    showPause();
  }

  // -- the chart ----------------------------------------------------------------
  const plot = $('desk-plot');
  let geometry = chartGeometry(items[0]!.closes);
  const place = (el: HTMLElement | null, x: number, y?: number) => {
    if (!el) return;
    el.style.left = `${x}%`;
    if (y !== undefined) el.style.top = `${y}%`;
  };

  /** Everything that changes with the instrument. */
  function drawChart() {
    const item = data.items[inst]!;
    geometry = chartGeometry(item.c);
    $('chart-line')?.setAttribute('d', geometry.line);
    $('chart-area')?.setAttribute('d', geometry.area);
    $('chart-name')!.textContent = item.n;
    $('chart-low')!.textContent = quote(geometry.lo, item.d);
    $('chart-high')!.textContent = quote(geometry.hi, item.d);
    plot?.querySelectorAll<HTMLElement>('[data-tick]').forEach((label) => {
      label.textContent = quote(geometry.ticks[Number(label.dataset.tick)]!.value, item.d);
    });
    const end = geometry.pts[last]!;
    place($('chart-last'), end[0], end[1]);
    const { peak, peakMove } = summarize(items[inst]!);
    const at = geometry.pts[peak]!;
    place($('chart-peak'), at[0], at[1]);
    const note = $('chart-note');
    if (note) {
      place(note, at[0], at[1]);
      note.classList.toggle('note-left', at[0] > 55);
      note.lastChild!.textContent = `${pct(peakMove)} · ${data.days[peak]}`;
    }
  }

  /** The figure above the chart and the cursor on it, for one session. */
  function readChart(t: number) {
    const item = data.items[inst]!;
    const move = item.m[t] ?? 0;
    const dir = dirOf(move);
    $('chart-value')!.textContent = quote(item.c[t] ?? 0, item.d);
    $('chart-day')!.textContent = data.days[t] ?? '';
    const chg = $('chart-chg')!;
    chg.className = `chg ${dir}`;
    chg.firstElementChild!.textContent = ARROW[dir];
    chg.lastChild!.textContent = ` ${pct(move)}`;
    const cursor = $('chart-cursor');
    if (cursor) {
      const at = geometry.pts[t]!;
      cursor.hidden = t === last;
      cursor.style.left = `${at[0]}%`;
      (cursor.firstElementChild as HTMLElement).style.top = `${at[1]}%`;
    }
  }

  if (plot) {
    plot.addEventListener('pointermove', (event) => {
      const box = plot.getBoundingClientRect();
      const t = Math.round(((event.clientX - box.left) / box.width) * last);
      readChart(Math.max(0, Math.min(last, t)));
    });
    plot.addEventListener('pointerleave', () => readChart(sel));
  }

  const watch = [...document.querySelectorAll<HTMLButtonElement>('#desk-watch button')];
  const watchHint = $('desk-watch-hint');
  if (watchHint) watchHint.hidden = false;
  const pickInstrument = (i: number) => {
    inst = i;
    watch.forEach((button, k) => button.setAttribute('aria-pressed', String(k === i)));
    drawChart();
    readChart(sel);
  };
  watch.forEach((button, i) => button.addEventListener('click', () => pickInstrument(i)));

  // -- the session on screen ----------------------------------------------------
  const scrub = $<HTMLInputElement>('desk-scrub');
  /** Agitation to order: a calm market sits in its bands, a storm is a cloud. */
  const order = (index: number) => Math.max(0.05, Math.min(1, 1 - (index - 35) / 60));

  function show() {
    const index = data.idx[sel] ?? 0;
    const stats = sessionStats(items, sel);
    $('pulse-index')!.textContent = String(index);
    $('pulse-band')!.textContent = data.band[bandOf(index)];
    $('pulse-mode')!.textContent = sel === last
      ? (paused ? data.still : data.live)
      : data.replay.replace('{day}', data.days[sel] ?? '');
    $('chip-up')!.textContent = String(stats.up);
    $('chip-down')!.textContent = String(stats.down);
    $('chip-avg')!.textContent = plain.format(stats.avg / 100);
    $('chip-top-name')!.textContent = data.items[stats.top]?.n ?? '';
    $('chip-top')!.textContent = pct(stats.topMove);
    $('ring-index')?.setAttribute('stroke-dasharray', `${index} 100`);
    $('ring-scrub')?.setAttribute('stroke-dasharray', `${(sel / last) * 100} 100`);
    if (scrub) {
      scrub.value = String(sel);
      scrub.style.setProperty('--p', `${(sel / last) * 100}%`);
      scrub.setAttribute('aria-valuetext', data.days[sel] ?? '');
    }
    $('scrub-day')!.textContent = data.days[sel] ?? '';
    $('scrub-back')!.hidden = sel === last;
    $('scrub-hint')!.hidden = sel !== last;
    if (core) core.prog = order(index);
    if (hall) { hall.sel = sel; if (paused) hall.draw(); }
    readChart(sel);
  }
  const go = (t: number) => { sel = Math.max(0, Math.min(last, t)); show(); };

  const scrubBox = $('desk-scrub-box');
  if (scrubBox) scrubBox.hidden = false;
  scrub?.addEventListener('input', () => go(Number(scrub.value)));
  // Letting go sends a shell of light through the cloud: the replay landed.
  scrub?.addEventListener('change', () => core?.pulse());
  $('scrub-back')?.addEventListener('click', () => { go(last); core?.pulse(); scrub?.focus(); });

  // -- pointer on the pulse -----------------------------------------------------
  if (coreCanvas && core) {
    coreCanvas.addEventListener('pointermove', (event) => {
      const box = coreCanvas.getBoundingClientRect();
      core.point(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2, true);
    });
    coreCanvas.addEventListener('pointerleave', () => core.point(0, 0, false));
  }

  // -- the hall -----------------------------------------------------------------
  const modes = $('desk-modes');
  if (modes && hall) {
    modes.hidden = false;
    // The canvas is up, so the written version can fold away.
    $('desk-hall-text')?.removeAttribute('open');
    modes.addEventListener('change', (event) => {
      hall.mode = (event.target as HTMLInputElement).value as HallMode;
      if (paused) hall.draw();
    });
  }
  const tip = $('hall-tip');
  if (hallCanvas && hall && tip) {
    const at = (event: PointerEvent) => {
      const box = hallCanvas.getBoundingClientRect();
      return hall.pick(((event.clientX - box.left) / box.width) * HALL_W, ((event.clientY - box.top) / box.height) * HALL_H);
    };
    const point = (event: PointerEvent) => {
      const hit = at(event);
      hall.hover = hit;
      tip.hidden = !hit;
      if (hit) {
        const item = data.items[hit.k]!;
        const move = item.m[hit.n] ?? 0;
        const run = hall.runs[hit.k]![hit.n] ?? 0;
        tip.textContent = hall.mode === 'streak'
          ? `${item.n} · ${data.days[hit.n]} · ${hallCanvas.dataset.streak} ${ARROW[dirOf(run)]} ${Math.abs(run)}`
          : `${item.n} · ${data.days[hit.n]} · ${ARROW[dirOf(move)]} ${pct(move)}`;
      }
      if (paused) hall.draw();
    };
    // `pointerdown` as well: a finger never hovers, it lands.
    hallCanvas.addEventListener('pointermove', point);
    hallCanvas.addEventListener('pointerdown', point);
    hallCanvas.addEventListener('pointerleave', () => {
      hall.hover = null;
      tip.hidden = true;
      if (paused) hall.draw();
    });
    // A column is a session of an instrument: clicking it takes the whole desk there.
    hallCanvas.addEventListener('click', () => {
      // The column that is outlined and named in the tip is the one that
      // opens — not whatever a second hit-test of the click's own, rounded
      // coordinates happens to find.
      const hit = hall.hover;
      if (!hit) return;
      pickInstrument(hit.k);
      go(hit.n);
      core?.pulse();
    });
  }

  // -- stories light their session ----------------------------------------------
  document.querySelectorAll<HTMLElement>('#desk-feed li').forEach((row) => {
    const session = Number(row.dataset.session);
    if (!hall || session < 0) return;
    const light = (on: boolean) => {
      hall.hot = on ? session : -1;
      if (on) core?.pulse();
      if (paused) hall.draw();
    };
    row.addEventListener('pointerenter', () => light(true));
    row.addEventListener('pointerleave', () => light(false));
    row.addEventListener('focusin', () => light(true));
    row.addEventListener('focusout', () => light(false));
  });

  show();
}
