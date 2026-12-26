/**
 * The town itself, as triangles built in code (no model files to download): a square with the OZRAN sign, a token
 * works, a launch site, a market of candle towers and a vault along one road.
 * Everything is decoration. No shape here stands for real market data.
 */
import { mix, rgb, smoothstep, type Vec3 } from "./story";

/** Floats per vertex: position, normal, colour, glow. */
export const STRIDE = 10;
/** Glow values the shader knows: a window, something lit at night, and fire. */
const WINDOW = 1, LIT = 1.2, FIRE = 2;

export type Pose = { p: Vec3; turn: number; tip?: number; size?: Vec3 };
export type Part = { start: number; count: number; move: (time: number, story: number) => Pose };
export type World = { data: Float32Array; still: [number, number][]; parts: Part[] };

const C = { white: "#ffffff", cream: "#fff4e6", red: "#ff5a36", redDark: "#d93a18", coral: "#ff6b45", blue: "#3a6bff", navy: "#27356e", ink: "#1b1030", yellow: "#ffd23f", gold: "#ffc21a", amber: "#ff9d00", pink: "#ff9fc4", mint: "#7fd8c4", green: "#1fae7a", pine: "#128a63", bark: "#8a4b2f", skin: "#ffd9bd" };
const PAINT = [C.white, C.coral, C.blue, C.yellow, C.pink, C.mint];
const TAU = Math.PI * 2;

class Mesh {
  readonly out: number[] = [];
  get count() { return this.out.length / STRIDE; }

  private vertex(p: Vec3, n: Vec3, c: Vec3, glow: number) { this.out.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], glow); }

  tri(a: Vec3, b: Vec3, c: Vec3, color: string, glow = 0, normals?: [Vec3, Vec3, Vec3]) {
    let n = normals;
    if (!n) {
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const x = u[1] * w[2] - u[2] * w[1], y = u[2] * w[0] - u[0] * w[2], z = u[0] * w[1] - u[1] * w[0], l = Math.hypot(x, y, z) || 1;
      const flat: Vec3 = [x / l, y / l, z / l];
      n = [flat, flat, flat];
    }
    const col = rgb(color);
    this.vertex(a, n[0], col, glow); this.vertex(b, n[1], col, glow); this.vertex(c, n[2], col, glow);
  }

  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, color: string, glow = 0) { this.tri(a, b, c, color, glow); this.tri(a, c, d, color, glow); }

  /** A box standing on `y`. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: string, glow = 0) {
    const a = x - w / 2, b = x + w / 2, t = y + h, k = z - d / 2, f = z + d / 2;
    this.quad([a, y, f], [b, y, f], [b, t, f], [a, t, f], color, glow);
    this.quad([b, y, k], [a, y, k], [a, t, k], [b, t, k], color, glow);
    this.quad([b, y, f], [b, y, k], [b, t, k], [b, t, f], color, glow);
    this.quad([a, y, k], [a, y, f], [a, t, f], [a, t, k], color, glow);
    this.quad([a, t, f], [b, t, f], [b, t, k], [a, t, k], color, glow);
  }

  /** A turned shape: a list of [radius, height], smooth around its axis. */
  turned(x: number, y: number, z: number, profile: [number, number][], color: string, sides = 20, glow = 0) {
    for (let j = 0; j < profile.length - 1; j++) {
      const [r0, h0] = profile[j], [r1, h1] = profile[j + 1], l = Math.hypot(h1 - h0, r0 - r1) || 1, ny = (r0 - r1) / l, nr = (h1 - h0) / l;
      const at = (r: number, h: number, a: number): Vec3 => [x + Math.cos(a) * r, y + h, z - Math.sin(a) * r];
      const out = (a: number): Vec3 => [Math.cos(a) * nr, ny, -Math.sin(a) * nr];
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * TAU, b = ((i + 1) / sides) * TAU, na = out(a), nb = out(b);
        this.tri(at(r0, h0, a), at(r0, h0, b), at(r1, h1, b), color, glow, [na, nb, nb]);
        this.tri(at(r0, h0, a), at(r1, h1, b), at(r1, h1, a), color, glow, [na, nb, na]);
      }
    }
  }

  cylinder(x: number, y: number, z: number, r: number, h: number, color: string, sides = 20, glow = 0) { this.turned(x, y, z, [[r, 0], [r, h], [0, h]], color, sides, glow); }

  ball(x: number, y: number, z: number, r: number, color: string, glow = 0) {
    this.turned(x, y, z, Array.from({ length: 9 }, (_, i): [number, number] => [Math.sin((i / 8) * Math.PI) * r, -Math.cos((i / 8) * Math.PI) * r]), color, 12, glow);
  }

  /** An upright hexagon, with a hole when `inner` is given. */
  hexagon(x: number, y: number, z: number, outer: number, inner: number, depth: number, front: string, side: string) {
    const at = (r: number, i: number, s: number): Vec3 => { const a = Math.PI / 2 + (i * Math.PI) / 3; return [x + Math.cos(a) * r, y + Math.sin(a) * r, z + (s * depth) / 2]; };
    for (let i = 0; i < 6; i++) {
      this.quad(at(outer, i, -1), at(outer, i + 1, -1), at(outer, i + 1, 1), at(outer, i, 1), side);
      if (inner) {
        this.quad(at(inner, i, 1), at(inner, i + 1, 1), at(inner, i + 1, -1), at(inner, i, -1), side);
        this.quad(at(inner, i, 1), at(outer, i, 1), at(outer, i + 1, 1), at(inner, i + 1, 1), front);
        this.quad(at(outer, i, -1), at(inner, i, -1), at(inner, i + 1, -1), at(outer, i + 1, -1), front);
      } else {
        this.tri([x, y, z + depth / 2], at(outer, i, 1), at(outer, i + 1, 1), front);
        this.tri([x, y, z - depth / 2], at(outer, i + 1, -1), at(outer, i, -1), front);
      }
    }
  }

  /** The OZRAN mark. */
  mark(x: number, y: number, z: number, size: number, depth: number) {
    this.hexagon(x, y, z, size, size * 0.74, depth, C.red, C.redDark);
    this.hexagon(x, y, z, size * 0.42, 0, depth, C.red, C.redDark);
  }

  coin(r: number, glow = 0) {
    this.cylinder(0, 0, 0, r, 0.16, C.gold, 22, glow);
    this.turned(0, 0.16, 0, [[r * 0.55, 0], [r * 0.55, 0.05], [0, 0.05]], C.amber, 6, glow);
    this.turned(0, -0.05, 0, [[r * 0.55, 0], [r * 0.55, 0.05], [0, 0]], C.amber, 6, glow);
  }

  tree(x: number, z: number, s: number, color: string = C.green) {
    this.cylinder(x, 0, z, 0.09 * s, 0.5 * s, C.bark, 7);
    this.ball(x, 0.95 * s, z, 0.55 * s, color);
    this.ball(x + 0.25 * s, 1.35 * s, z + 0.1 * s, 0.36 * s, color);
  }

  fir(x: number, z: number, s: number) {
    this.cylinder(x, 0, z, 0.08 * s, 0.3 * s, C.bark, 6);
    this.turned(x, 0.3 * s, z, [[0.55 * s, 0], [0.12 * s, 0.9 * s]], C.pine, 10);
    this.turned(x, 0.8 * s, z, [[0.42 * s, 0], [0, 0.95 * s]], C.green, 10);
  }

  house(x: number, z: number, w: number, h: number, d: number, color: string, roof: "flat" | "gable" | "aerial") {
    this.box(x, 0, z, w, h, d, color);
    const columns = Math.max(1, Math.round(w / 0.62)), floors = Math.max(1, Math.floor(h / 0.75));
    for (let i = 0; i < columns; i++) for (let j = 0; j < floors; j++) {
      const off = i - (columns - 1) / 2;
      this.box(x + off * 0.6, 0.32 + j * 0.72, z + d / 2, 0.3, 0.4, 0.06, C.navy, WINDOW);
      if (j) this.box(x + w / 2, 0.32 + j * 0.72, z + off * Math.min(0.6, d / columns), 0.06, 0.4, 0.28, C.navy, WINDOW);
    }
    if (roof === "gable") {
      const a = x - w / 2 - 0.12, b = x + w / 2 + 0.12, k = z - d / 2 - 0.12, f = z + d / 2 + 0.12, t = h + w * 0.42;
      this.quad([a, h, f], [x, t, f], [x, t, k], [a, h, k], C.coral);
      this.quad([x, t, f], [b, h, f], [b, h, k], [x, t, k], C.coral);
      this.tri([a, h, f], [b, h, f], [x, t, f], C.white);
      this.tri([b, h, k], [a, h, k], [x, t, k], C.white);
      return;
    }
    this.box(x, h, z, w + 0.14, 0.12, d + 0.14, C.white);
    if (roof === "aerial") { this.box(x - w * 0.2, h + 0.12, z, 0.35, 0.35, 0.35, C.mint); this.cylinder(x + w * 0.22, h + 0.12, z, 0.05, 0.8, C.ink, 6); }
  }
}

/** Height of the rocket above its pad at a story position. */
export const rocketLift = (story: number) => { const k = smoothstep(2.06, 2.6, story); return k * k * 24; };

const roadZ = (x: number) => 5.2 + Math.sin(x * 0.11) * 1.4;
const cube = (v: number): Vec3 => [v, v, v];

export function buildWorld(): World {
  const m = new Mesh();
  const parts: Part[] = [];
  /** A shape that moves on its own, and further copies of it. */
  const part = (make: () => void, ...moves: Part["move"][]) => {
    const start = m.count;
    make();
    for (const move of moves) parts.push({ start, count: m.count - start, move });
  };
  const times = (n: number, f: (i: number) => Part["move"]) => Array.from({ length: n }, (_, i) => f(i));
  // A fixed sequence, so the town is the same on every visit.
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const paint = () => PAINT[Math.floor(random() * PAINT.length)];

  // Road
  for (let x = -22; x < 92; x += 1.2) {
    const a = roadZ(x), b = roadZ(x + 1.2);
    m.quad([x, 0.02, a + 1], [x + 1.2, 0.02, b + 1], [x + 1.2, 0.02, b - 1], [x, 0.02, a - 1], C.cream);
    if (Math.round(x / 1.2) % 2) m.quad([x + 0.2, 0.035, a + 0.06], [x + 0.9, 0.035, b + 0.06], [x + 0.9, 0.035, b - 0.06], [x + 0.2, 0.035, a - 0.06], "#ff8a5c");
  }

  // Houses and trees between the five places
  for (let x = -20; x < 90; x += 2.1) {
    const near = Math.min(...[0, 17, 34, 51, 68].map((h) => Math.abs(x - h)));
    for (const row of [-7.5, -10.4]) {
      if (near < 4.6 && row > -9) continue;
      const h = 1.2 + random() * random() * (row < -9 ? 6 : 3.4), w = 1.1 + random() * 0.6;
      m.house(x + random() * 0.5, row + random() * 0.5, w, h, 1.3 + random() * 0.4, paint(), h < 2.1 ? "gable" : random() < 0.5 ? "aerial" : "flat");
    }
    if (near > 4.2) {
      if (random() < 0.62) m.tree(x, 1.5 + random() * 1.6, 0.8 + random() * 0.6, random() < 0.25 ? C.pink : C.green);
      else m.fir(x, 1.2 + random() * 2, 0.9 + random() * 0.7);
      if (random() < 0.5) m.house(x + 0.6, -2.8 - random(), 1.2 + random() * 0.4, 1.1 + random() * 1.2, 1.3, paint(), "gable");
    }
    // Nothing tall in front of a stop: the text sits there.
    if (near > 5.5) { m.tree(x + random(), 7.7 + random() * 0.8, 0.6 + random() * 0.4); if (random() < 0.5) m.fir(x + 1, 8.2 + random(), 0.7); }
  }

  square(m, part, times);
  tokenWorks(m, part, times, 17);
  launchSite(m, part, times, 34);
  market(m, part, 51);
  vault(m, part, times, 68);

  // Traffic
  for (let i = 0; i < 11; i++) {
    const way = i % 2 ? 1 : -1;
    part(() => {
      m.box(0, 0.14, 0, 1.05, 0.34, 0.52, PAINT[[1, 2, 3, 4, 5, 0][i % 6]]);
      if (i % 3) { m.box(-0.05, 0.48, 0, 0.55, 0.27, 0.46, C.white); m.box(-0.05, 0.52, 0, 0.57, 0.18, 0.4, C.navy, WINDOW); }
      else { m.box(0.32, 0.48, 0, 0.38, 0.3, 0.5, C.white); m.turned(-0.2, 0.48, 0, [[0.22, 0], [0.22, 0.12], [0, 0.12]], C.gold, 14); }
      for (const x of [-0.32, 0.32]) m.box(x, 0.02, 0, 0.24, 0.24, 0.6, C.ink);
      m.box(0.53, 0.24, 0, 0.03, 0.12, 0.42, "#fff6c9", LIT);
    }, (t) => {
      const x = ((((i * 9.7 + t * way * (1.5 + (i % 3) * 0.35)) % 106) + 106) % 106) - 19;
      return { p: [x, 0.03, roadZ(x) + way * 0.5], turn: -Math.atan(Math.cos(x * 0.11) * 0.154) + (way < 0 ? Math.PI : 0) };
    });
  }
  // Clouds
  part(() => { m.ball(0, 0, 0, 0.9, C.white, 0.25); m.ball(0.95, -0.15, 0.1, 0.65, C.white, 0.25); m.ball(-0.9, -0.2, 0, 0.6, C.white, 0.25); },
    ...times(9, (i) => (t) => ({ p: [((i * 11.5 + t * 0.35) % 104) - 18, 7.6 + (i % 3) * 1.1, -7 - (i % 2) * 3], turn: 0, size: [1, 0.72, 0.8] })));

  return { data: new Float32Array(m.out), still: stillRanges(m.count, parts), parts };
}

/** The vertex ranges that never move: everything between the moving parts. */
export function stillRanges(total: number, parts: Pick<Part, "start" | "count">[]): [number, number][] {
  const own = new Map(parts.map((p) => [p.start, p.count]));
  const out: [number, number][] = [];
  let at = 0;
  for (const start of [...own.keys()].sort((a, b) => a - b)) {
    if (start > at) out.push([at, start - at]);
    at = start + own.get(start)!;
  }
  if (total > at) out.push([at, total - at]);
  return out;
}

type AddPart = (make: () => void, ...moves: Part["move"][]) => void;
type Times = (n: number, f: (i: number) => Part["move"]) => Part["move"][];

/** The opening square: the turning sign, and people walking round it. */
function square(m: Mesh, part: AddPart, times: Times) {
  m.cylinder(0, 0, 0, 3.4, 0.18, C.cream, 36);
  m.cylinder(0, 0.18, 0, 2.5, 0.18, C.skin, 36);
  m.turned(0, 0.36, 0, [[1.5, 0], [1.15, 0.7], [1.15, 0.95], [0, 0.95]], C.white, 6);
  part(() => m.mark(0, 0, 0, 1.65, 0.52), (t) => ({ p: [0, 3.15 + Math.sin(t * 1.4) * 0.12, 0], turn: t * 0.8 }));
  for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + 0.4; m.tree(Math.cos(a) * 4.3, Math.sin(a) * 3.6 - 0.6, 0.75, i % 3 ? C.green : C.pink); }
  times(7, (i) => (t) => {
    const a = t * (0.12 + i * 0.015) * (i % 2 ? 1 : -1) + i, r = 2.75 + i * 0.05;
    return { p: [Math.cos(a) * r, 0.18 + Math.abs(Math.sin(t * 5 + i)) * 0.07, Math.sin(a) * r], turn: 0 };
  }).forEach((walk, i) => part(() => { m.turned(0, 0, 0, [[0.13, 0], [0.17, 0.34], [0.09, 0.42], [0, 0.44]], PAINT[1 + (i % 5)], 10); m.ball(0, 0.56, 0, 0.13, C.skin); }, walk));
}

/** Build: a press stamping coins on a belt. */
function tokenWorks(m: Mesh, part: AddPart, times: Times, X: number) {
  m.box(X - 0.6, 0, -1.6, 5, 2, 2.6, C.white);
  for (let i = 0; i < 4; i++) {
    const a = X - 3.1 + i * 1.25, b = a + 1.25, k = -2.9, f = -0.3;
    m.tri([a, 2, f], [b, 2, f], [b, 2.9, f], C.blue);
    m.quad([a, 2, f], [b, 2.9, f], [b, 2.9, k], [a, 2, k], C.yellow);
    m.quad([b, 2, f], [b, 2, k], [b, 2.9, k], [b, 2.9, f], C.blue);
  }
  for (let i = 0; i < 5; i++) m.box(X - 2.6 + i, 0.7, -0.3, 0.6, 0.7, 0.08, C.navy, WINDOW);
  m.turned(X + 2.6, 0, -2, [[0.5, 0], [0.36, 4]], C.coral, 16);
  m.turned(X + 2.6, 3.2, -2, [[0.41, 0], [0.4, 0.35]], C.white, 16);
  m.box(X, 0, 1.5, 8, 0.55, 1.25, C.navy);
  m.box(X, 0.55, 1.5, 8, 0.08, 1.35, C.pink);
  for (let i = 0; i < 9; i++) m.box(X - 3.6 + i * 0.9, 0.22, 2.13, 0.26, 0.14, 0.04, C.yellow);
  m.box(X - 1, 0.6, 0.72, 0.24, 3.1, 0.24, C.ink);
  m.box(X - 1, 0.6, 2.28, 0.24, 3.1, 0.24, C.ink);
  m.box(X - 1, 3.5, 1.5, 0.7, 0.4, 1.9, C.red);
  part(() => { m.cylinder(0, 0, 0, 0.52, 0.4, C.white, 22); m.cylinder(0, 0.4, 0, 0.2, 1.5, C.ink, 12); }, (t) => {
    const f = (t * 0.8) % 1, up = f < 0.12 ? 1 - f / 0.12 : f < 0.2 ? 0 : Math.min(1, (f - 0.2) / 0.4);
    return { p: [X - 1, 0.86 + up * 1.05, 1.5], turn: 0 };
  });
  part(() => m.coin(0.46), ...times(8, (i) => (t) => {
    const f = (t * 0.8) % 1;
    return { p: [X - 4 + i + f, 0.63, 1.5], turn: 0, size: i === 7 ? [1 - f, 1, 1 - f] : undefined };
  }));
  part(() => m.ball(0, 0, 0, 0.5, C.white), ...times(4, (i) => (t) => {
    const f = (t * 0.3 + i / 4) % 1;
    return { p: [X + 2.6 + f * 1.4, 4.2 + f * 2.6, -2 + Math.sin(i) * 0.3], turn: 0, size: cube((0.5 + f) * (1 - f * f)) };
  }));
}

/** Launch: the rocket leaves as the visitor scrolls on. */
function launchSite(m: Mesh, part: AddPart, times: Times, X: number) {
  m.cylinder(X, 0, -0.4, 3, 0.25, C.white, 32);
  m.cylinder(X, 0.25, -0.4, 1.6, 0.3, C.navy, 24);
  for (let i = 0; i < 4; i++) { const a = i * 1.571 + 0.78; m.box(X + Math.cos(a) * 2.3, 0.25, -0.4 + Math.sin(a) * 2.3, 0.3, 0.7, 0.3, C.red); }
  for (let j = 0; j < 8; j++) {
    m.box(X - 2, 0.25 + j * 0.78, -1.2, 0.1, 0.78, 0.1, C.red);
    m.box(X - 2.7, 0.25 + j * 0.78, -1.2, 0.1, 0.78, 0.1, C.red);
    m.box(X - 2.35, 0.95 + j * 0.78, -1.2, 0.8, 0.09, 0.1, j % 2 ? C.white : C.red);
  }
  m.box(X - 1.3, 4.3, -1, 1.5, 0.14, 0.2, C.red);
  m.ball(X - 2.35, 6.7, -1.2, 0.17, "#ff2f2f", LIT);
  m.house(X + 4.6, -2.4, 1.7, 1.5, 1.6, C.mint, "flat");
  m.turned(X + 4.6, 1.7, -2.4, [[0.1, 0], [0.7, 0.55]], C.white, 16);

  part(() => {
    m.turned(0, 0, 0, [[0.42, 0], [0.62, 0.5], [0.7, 1.4], [0.64, 2.4], [0.46, 3.1]], C.white, 24);
    m.turned(0, 3.1, 0, [[0.46, 0], [0.27, 0.5], [0, 0.88]], C.red, 24);
    m.turned(0, -0.2, 0, [[0.3, 0], [0.42, 0.2]], C.ink, 16);
    m.turned(0, 1.02, 0, [[0.695, 0], [0.712, 0.18]], C.blue, 24);
    for (let i = 0; i < 3; i++) {
      const a = i * 2.094 + 0.5, c = Math.cos(a), s = Math.sin(a), at = (r: number, h: number, o: number): Vec3 => [c * r - s * o, h, s * r + c * o], o = 0.06;
      m.quad(at(0.48, 0.25, o), at(1.15, -0.35, o), at(1.15, 0.25, o), at(0.55, 1.1, o), C.red);
      m.quad(at(0.55, 1.1, -o), at(1.15, 0.25, -o), at(1.15, -0.35, -o), at(0.48, 0.25, -o), C.red);
      m.quad(at(0.55, 1.1, o), at(1.15, 0.25, o), at(1.15, 0.25, -o), at(0.55, 1.1, -o), C.red);
      m.quad(at(1.15, 0.25, o), at(1.15, -0.35, o), at(1.15, -0.35, -o), at(1.15, 0.25, -o), C.red);
    }
    for (const s of [1, -1]) { m.ball(0, 2.15, s * 0.56, 0.25, C.ink); m.ball(0, 2.15, s * 0.6, 0.225, "#8ed6ff", 0.6); }
  }, (t, story) => ({ p: [X + Math.sin(t * 31) * 0.015, 0.85 + rocketLift(story) + Math.sin(t * 2) * 0.03, -0.4], turn: t * 0.25 }));
  part(() => {
    m.turned(0, 0, 0, [[0, -1.7], [0.22, -0.8], [0.33, -0.2], [0.2, 0]], "#ffb01f", 14, FIRE);
    m.turned(0, 0.02, 0, [[0, -1], [0.13, -0.5], [0.2, 0]], "#fff6c9", 12, FIRE);
  }, (t, story) => ({ p: [X, 0.72 + rocketLift(story), -0.4], turn: t * 3, size: [1, 0.55 + smoothstep(0, 2, rocketLift(story)) * 1.1 + Math.sin(t * 38) * 0.1, 1] }));
  part(() => m.ball(0, 0, 0, 0.62, C.white), ...times(9, (i) => (t) => {
    const f = (t * 0.55 + i / 9) % 1, a = i * 2.4;
    return { p: [X + Math.cos(a) * f * 2.7, 0.3 + f * 0.35, -0.4 + Math.sin(a) * f * 2.3], turn: 0, size: cube((0.35 + f) * (1 - f * f) * 1.1) };
  }));
}

/** Analyze: candle towers that keep growing and shrinking. They follow a sine, not a price. */
function market(m: Mesh, part: AddPart, X: number) {
  m.box(X, 0, -0.8, 8.6, 0.3, 3.4, C.white);
  m.box(X, 0.3, -0.8, 8.2, 0.06, 3, "#cfe0ff");
  for (let i = 0; i < 9; i++) {
    const color = i === 2 || i === 5 ? "#ff4d5e" : "#19d98a", x = X - 3.6 + i * 0.9, h = 0.9 + i * 0.16, sway = (t: number) => i * 0.2 + Math.sin(t * 0.8 + i) * 0.12;
    part(() => m.box(0, 0, 0, 0.52, 1, 0.52, color, LIT), (t) => ({ p: [x, 0.5 + sway(t), -0.8], turn: 0, size: [1, h + Math.sin(t * 1.1 + i * 1.3) * 0.35 + Math.sin(t * 2.3 + i * 2.1) * 0.15, 1] }));
    part(() => m.box(0, -0.32, 0, 0.1, 1.6, 0.1, color, LIT), (t) => ({ p: [x, 0.68 + sway(t), -0.8], turn: 0, size: [1, h * 0.98, 1] }));
  }
  part(() => m.coin(0.3, LIT), ...Array.from({ length: 6 }, (_, i): Part["move"] => (t) => {
    const f = (t * 0.16 + i / 6) % 1;
    return { p: [X - 4 + f * 8, 3.3 + f * 1.7 + Math.sin(f * 9 + t) * 0.2, 0.8], turn: t * 1.4 + i, tip: Math.PI / 2 };
  }));
}

/** Manage: a vault with several keys above it, because one key alone opens nothing. */
function vault(m: Mesh, part: AddPart, times: Times, X: number) {
  for (let i = 0; i < 3; i++) m.box(X, i * 0.2, -1 + i * 0.05, 6.2 - i * 0.5, 0.2, 4.2 - i * 0.5, C.white);
  m.box(X, 0.6, -1.5, 4.3, 2.6, 2.2, "#ffe9b8");
  m.box(X, 0.6, -0.36, 1.1, 1.9, 0.12, C.navy, WINDOW);
  for (let i = 0; i < 6; i++) {
    const x = X - 2.25 + i * 0.9;
    m.box(x, 0.6, 0.5, 0.56, 0.14, 0.56, C.red);
    m.turned(x, 0.74, 0.5, [[0.22, 0], [0.18, 2.2]], C.white, 14);
    m.box(x, 2.94, 0.5, 0.52, 0.16, 0.52, C.red);
  }
  m.box(X, 3.1, -0.5, 5.5, 0.36, 2.7, C.white);
  const a = X - 2.9, b = X + 2.9, y = 3.46, t = 4.9, f = 0.95, k = -1.95;
  m.tri([a, y, f], [b, y, f], [X, t, f], C.white);
  m.tri([b, y, k], [a, y, k], [X, t, k], C.white);
  m.quad([a, y, f], [X, t, f], [X, t, k], [a, y, k], C.blue);
  m.quad([X, t, f], [b, y, f], [b, y, k], [X, t, k], C.blue);
  m.mark(X, 4, 0.98, 0.42, 0.12);
  times(3, (i) => (time) => ({ p: [X - 1.9 + i * 1.9, 5.7 + Math.sin(time * 1.6 + i * 1.2) * 0.25, 0.6], turn: time * 0.9 + i * 2, tip: Math.PI / 2, size: cube(1.6) })).forEach((move, i) => part(() => {
    const color = PAINT[1 + i];
    m.turned(0, 0, 0, [[0.3, 0], [0.3, 0.12], [0, 0.12]], color, 18);
    m.box(0.55, 0, 0, 0.6, 0.12, 0.12, color);
    m.box(0.75, 0, 0.12, 0.1, 0.12, 0.2, color);
  }, move));
  part(() => m.coin(0.55), ...times(7, (i) => (time) => {
    const left = i > 3, level = left ? i - 4 : i, hop = i === 3 || i === 6 ? Math.max(0, Math.sin(time * 1.5 + i)) * 1.2 : 0;
    return { p: [X + mix(3.8, -3.7, left ? 1 : 0), 0.02 + level * 0.21 + hop, 1.4], turn: time };
  }));
}
