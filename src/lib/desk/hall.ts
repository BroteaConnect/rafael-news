// The hall: an isometric city, one column per instrument and session, drawn by
// hand on a 2D canvas. Deliberately not WebGL — the page already has one
// context for the pulse — and at 240 columns of three faces each a plain canvas
// is not even warm.
import type { Rgb } from './core';
import { streaks } from './series';

export type HallMode = 'move' | 'dir' | 'streak';

export interface Hall {
  mode: HallMode;
  /** the session the scrubber is on; later sessions are drawn dimmed */
  sel: number;
  /** a session lit from outside (a story being hovered), or -1 */
  hot: number;
  /** the column under the pointer, or null */
  hover: { n: number; k: number } | null;
  /** signed run of same-direction sessions, per instrument and session */
  runs: number[][];
  draw(): void;
  start(): void;
  stop(): void;
  /** the column whose top face contains this point of the canvas, in its own 560×236 space */
  pick(x: number, y: number): { n: number; k: number } | null;
}

export const HALL_W = 560;
export const HALL_H = 236;
// Along a session (x) and across the instruments (k), in canvas units.
const AX = 16.6;
const AY = 4.4;
const BX = -5.4;
const BY = 6.2;
const OX = 58;
const OY = 50;
const FILL = 0.78;
/** How far from the centre of a top face a pointer still counts as on it. */
const NEAR = 9;

export interface HallColors { dim: Rgb; accent: Rgb; up: Rgb; down: Rgb; text: Rgb }

export function createHall(canvas: HTMLCanvasElement, moves: number[][], colors: HallColors): Hall | null {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const rows = moves.length;
  const cols = moves[0]?.length ?? 0;
  const usual = moves.map((row) => row.reduce((a, b) => a + Math.abs(b), 0) / (row.length || 1) || 1);
  const runs = moves.map((row) => streaks(row));
  // Where each top face ended up, for hit-testing: 4 points per column.
  const tops = new Float32Array(rows * cols * 8);

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const resize = () => {
    const scale = (canvas.clientWidth / HALL_W) * dpr;
    if (!scale) return;
    canvas.width = Math.round(HALL_W * scale);
    canvas.height = Math.round(HALL_H * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
  };

  const mix = (a: Rgb, b: Rgb, t: number): Rgb =>
    [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const css = (c: Rgb, k: number, lift: number) =>
    `rgb(${Math.min(255, c[0] * 255 * k + lift)},${Math.min(255, c[1] * 255 * k + lift)},${Math.min(255, c[2] * 255 * k + lift)})`;

  let raf = 0;
  let t0 = 0;
  let wave = -1;

  const self: Hall = {
    mode: 'move',
    sel: cols - 1,
    hot: -1,
    hover: null,
    runs,
    draw() {
      ctx.clearRect(0, 0, HALL_W, HALL_H);
      for (let k = 0; k < rows; k += 1) {
        for (let n = 0; n < cols; n += 1) {
          const move = moves[k]![n] ?? 0;
          const size = Math.min(1, Math.abs(move) / (usual[k]! * 3));
          const run = Math.min(1, Math.abs(runs[k]![n] ?? 0) / 6);
          const value = self.mode === 'streak' ? run : size;
          // A wave crosses the hall, oldest session to newest: time passing.
          const dist = wave * (cols + 6) - n;
          const swell = wave >= 0 && dist > 0 && dist < 6 ? Math.sin((dist / 6) * Math.PI) : 0;
          const h = 3 + value * 36 + swell * 3;

          let colour = mix(colors.dim, colors.accent, value);
          if (self.mode === 'dir') {
            colour = mix(colors.dim, move > 0 ? colors.up : move < 0 ? colors.down : colors.dim, 0.35 + size * 0.65);
          }
          const lift = swell * 34;
          ctx.globalAlpha = n > self.sel ? 0.28 : 1;

          const bx = OX + n * AX + k * BX;
          const by = OY + n * AY + k * BY;
          const q = [
            bx, by,
            bx + AX * FILL, by + AY * FILL,
            bx + AX * FILL + BX * FILL, by + AY * FILL + BY * FILL,
            bx + BX * FILL, by + BY * FILL,
          ];
          // right face
          ctx.beginPath();
          ctx.moveTo(q[2]!, q[3]! - h);
          ctx.lineTo(q[4]!, q[5]! - h);
          ctx.lineTo(q[4]!, q[5]!);
          ctx.lineTo(q[2]!, q[3]!);
          ctx.closePath();
          ctx.fillStyle = css(colour, 0.5, lift);
          ctx.fill();
          // front face
          ctx.beginPath();
          ctx.moveTo(q[6]!, q[7]! - h);
          ctx.lineTo(q[4]!, q[5]! - h);
          ctx.lineTo(q[4]!, q[5]!);
          ctx.lineTo(q[6]!, q[7]!);
          ctx.closePath();
          ctx.fillStyle = css(colour, 0.7, lift);
          ctx.fill();
          // top
          ctx.beginPath();
          const o = (k * cols + n) * 8;
          for (let i = 0; i < 4; i += 1) {
            const px = q[i * 2]!;
            const py = q[i * 2 + 1]! - h;
            if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
            tops[o + i * 2] = px;
            tops[o + i * 2 + 1] = py;
          }
          ctx.closePath();
          ctx.fillStyle = css(colour, 1, lift);
          ctx.fill();
          const lit = n === self.hot || (self.sel < cols - 1 && n === self.sel)
            || (self.hover?.n === n && self.hover.k === k);
          if (lit) {
            ctx.globalAlpha = 1;
            ctx.strokeStyle = css(colors.text, 1, 0);
            ctx.lineWidth = self.hover?.n === n && self.hover.k === k ? 1.4 : 0.8;
            ctx.stroke();
          }
        }
      }
      ctx.globalAlpha = 1;
    },
    start() {
      if (raf) return;
      const frame = (now: number) => {
        t0 ||= now;
        // One sweep every 3.2 s, crossing in the first 1.1 s of it.
        const phase = ((now - t0) / 1000) % 3.2;
        wave = phase < 1.1 ? phase / 1.1 : -1;
        self.draw();
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
    },
    stop() {
      cancelAnimationFrame(raf);
      raf = 0;
      wave = -1;
      self.draw();
    },
    pick(x, y) {
      // Nearest column first: the reverse of the order they were painted in.
      for (let k = rows - 1; k >= 0; k -= 1) {
        for (let n = cols - 1; n >= 0; n -= 1) {
          const o = (k * cols + n) * 8;
          let inside = true;
          for (let i = 0; i < 4 && inside; i += 1) {
            const ax = tops[o + i * 2]!;
            const ay = tops[o + i * 2 + 1]!;
            const bx = tops[o + ((i + 1) % 4) * 2]!;
            const by = tops[o + ((i + 1) % 4) * 2 + 1]!;
            if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) < 0) inside = false;
          }
          if (inside) return { n, k };
        }
      }
      // Between two tops there is a sliver of wall. A pointer resting on it
      // means the column next to it, not nothing: take the nearest top.
      let near: { n: number; k: number } | null = null;
      let best = NEAR * NEAR;
      for (let k = 0; k < rows; k += 1) {
        for (let n = 0; n < cols; n += 1) {
          const o = (k * cols + n) * 8;
          const dx = (tops[o]! + tops[o + 4]!) / 2 - x;
          const dy = (tops[o + 1]! + tops[o + 5]!) / 2 - y;
          if (dx * dx + dy * dy < best) { best = dx * dx + dy * dy; near = { n, k }; }
        }
      }
      return near;
    },
  };

  resize();
  new ResizeObserver(() => { resize(); if (!raf) self.draw(); }).observe(canvas);
  self.draw();
  return self;
}
