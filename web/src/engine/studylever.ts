/* =========================================================================
   PALANCAS Y PREDICCIÓN — cuánto cambia una medida cualquiera por cada grado
   que se compensa en cada doblez, qué dobleces mover para llegar a una meta,
   cuánto se acumulan las tolerancias y cómo va un lote.

   Todo cambio de ángulo va en sentido de `bendDelta`: + dobla más (cierra el
   interno), sea cual sea el signo del ángulo. La cuenta es numérica sobre
   fk(), así que sirve para cualquier cantidad que se sepa calcular del modelo.
   ========================================================================= */
import type { Model } from '../types.ts';
import { bendSense, wrap180, clamp } from './math.ts';
import { fk, straightOf, feedForStraight, tailStraight, tailForStraight } from './kinematics.ts';

export type Quantity = (m: Model) => number | null;

/** Modelo nuevo con `deltas[i]` grados de compensación en cada doblez. Las
 *  RECTAS se conservan (se recolocan los avances), igual que hace el programa al
 *  escribir un Δ de ángulo: ver setDelta() en model.ts. */
export function applyDeltas(model: Model, deltas: number[]): Model {
  const bends = model.bends.map((b, i) =>
    (deltas[i] ? { ...b, angle: b.angle + bendSense(b.angle) * deltas[i] } : { ...b }));
  const out: Model = { ...model, bends };
  if (!deltas.some(d => d)) return out;
  /* los trims no dependen del avance, así que una pasada basta */
  bends.forEach((b, i) => { b.feed = feedForStraight(out, i, straightOf(model, i)); });
  if (bends.length) out.tail = tailForStraight(out, tailStraight(model));
  return out;
}

const diff = (a: number, b: number, angular: boolean): number => (angular ? wrap180(a - b) : a - b);

/** Gradiente de `q` respecto a la compensación de cada doblez, alrededor de
 *  `base` + `at`. El sentido es el del modelo BASE aunque un Δ cruce el cero. */
function gradient(model: Model, at: number[], q: Quantity, h: number, angular: boolean): number[] {
  return model.bends.map((_, i) => {
    const up = at.slice(), dn = at.slice();
    up[i] += h; dn[i] -= h;
    const a = q(applyDeltas(model, up)), b = q(applyDeltas(model, dn));
    if (a === null || b === null) return 0;
    let g = diff(a, b, angular) / (2 * h);
    /* en el pico de |x| (0° o 180° justos) las dos mitades se anulan: se mira un
       solo lado, o parecería que ese doblez no mueve nada */
    if (Math.abs(g) < 1e-6) {
      const o = q(applyDeltas(model, at));
      if (o !== null && Math.abs(diff(a, o, angular)) > h * 1e-2) g = diff(a, o, angular) / h;
    }
    return Number.isFinite(g) ? g : 0;
  });
}

const zeros = (model: Model): number[] => model.bends.map(() => 0);

/** Por doblez, cuánto cambia `q` por +1° de compensación. `angular: false` para
 *  cantidades en mm. */
export function levers(
  model: Model, q: Quantity, stepDeg = 0.05, angular = true,
): { i: number; dAngle: number }[] {
  return gradient(model, zeros(model), q, stepDeg, angular).map((dAngle, i) => ({ i, dAngle }));
}

/** Por doblez, los mm que se mueve la punta por +1° (entrada fija). */
export function tipLevers(model: Model, stepDeg = 0.05): { i: number; mm: number }[] {
  const tip = (d: number[]) => { const p = fk(applyDeltas(model, d)).pis; return p[p.length - 1]; };
  return model.bends.map((_, i) => {
    const up = zeros(model), dn = zeros(model);
    up[i] = stepDeg; dn[i] = -stepDeg;
    return { i, mm: tip(up).distanceTo(tip(dn)) / (2 * stepDeg) };
  });
}

export type Suggestion = {
  deltas: number[];
  before: number | null; after: number | null;
  reached: boolean;
  /** dobleces que quedaron en el tope */
  clamped: number[];
};

/** min |Δ|² con g·Δ = c y |Δᵢ| ≤ M, por conjunto activo. Si c no cabe, todo lo
 *  que sirve queda en el tope. */
function minNorm(g: number[], c: number, M: number): number[] {
  const d = g.map(() => 0);
  const free = new Set(g.flatMap((v, i) => (v ? [i] : [])));
  let rest = c;
  while (free.size) {
    let gg = 0;
    free.forEach(i => { gg += g[i] * g[i]; });
    const lambda = rest / gg;
    const over = [...free].filter(i => Math.abs(lambda * g[i]) > M);
    if (!over.length) { free.forEach(i => { d[i] = lambda * g[i]; }); break; }
    for (const i of over) {
      d[i] = Math.sign(lambda * g[i]) * M;
      rest -= g[i] * d[i];
      free.delete(i);
    }
  }
  return d;
}

/* Palanca por debajo de esto es ruido de la diferencia central: pedirle grados a
   un doblez que no mueve la cantidad daría Δ enormes. */
const DEAD = 1e-7;

/** El menor cambio total sobre los dobleces permitidos para que `q` valga
 *  `goal` (Gauss-Newton). `maxStep`: tope por doblez, °. */
export function suggest(
  model: Model, q: Quantity, goal: number,
  opts: { allow?: boolean[]; maxStep?: number; angular?: boolean } = {},
): Suggestion {
  const angular = opts.angular ?? true;
  const M = opts.maxStep !== undefined && opts.maxStep >= 0 ? opts.maxStep : Infinity;
  const before = q(model);
  let d = zeros(model), value = before;
  const resid = (v: number | null): number => (v === null ? NaN : diff(goal, v, angular));
  let r = resid(value);
  for (let it = 0; it < 40 && Number.isFinite(r); it++) {
    const g = gradient(model, d, q, 0.01, angular)
      .map((v, i) => (opts.allow?.[i] === false || Math.abs(v) < DEAD ? 0 : v));
    if (!g.some(v => v)) break;
    /* objetivo lineal completo desde CERO, no incremento: así la norma que se
       minimiza es la del cambio total */
    const next = minNorm(g, r + g.reduce((s, v, i) => s + v * d[i], 0), M);
    let moved = false;
    for (let t = 1; t > 1e-3; t /= 2) {
      const trial = d.map((v, i) => clamp(v + t * (next[i] - v), -M, M));
      const tv = q(applyDeltas(model, trial));
      const tr = resid(tv);
      if (Number.isFinite(tr) && Math.abs(tr) < Math.max(Math.abs(r), 1e-6)) {
        moved = trial.some((v, i) => Math.abs(v - d[i]) > 1e-9);
        d = trial; value = tv; r = tr;
        break;
      }
    }
    if (!moved) break;
  }
  return {
    deltas: d, before, after: value,
    reached: Number.isFinite(r) && Math.abs(r) <= 1e-6,
    clamped: d.flatMap((v, i) => (Math.abs(v) >= M - 1e-9 && M > 0 ? [i] : [])),
  };
}

/** Acumulación de tolerancias de ángulo (° por doblez) sobre `q`. */
export function tolStack(
  model: Model, q: Quantity, tol: number[], angular = true,
): { worst: number; rss: number } {
  let worst = 0, sq = 0;
  for (const { i, dAngle } of levers(model, q, 0.05, angular)) {
    const x = Math.abs(dAngle * (tol[i] || 0));
    worst += x;
    sq += x * x;
  }
  return { worst, rss: Math.sqrt(sq) };
}

export type LotStats = {
  /** piezas con dato */
  n: number;
  mean: number | null; sd: number | null; min: number | null; max: number | null;
  /** fuera de meta ± tol */
  out: number;
  cpk: number | null;
  /** pendiente por pieza */
  trend: number | null;
  drift: boolean;
};

/** Estadística de un lote en el orden de fabricación; los `null` son piezas sin
 *  dato y siguen ocupando su sitio para la tendencia. */
export function lotStats(
  values: (number | null)[], target: number | null, tol: number | null,
): LotStats {
  const pts = values.flatMap((v, i) => (v !== null && Number.isFinite(v) ? [[i, v]] : []));
  const n = pts.length;
  if (!n) return { n: 0, mean: null, sd: null, min: null, max: null, out: 0, cpk: null, trend: null, drift: false };
  const mean = pts.reduce((s, p) => s + p[1], 0) / n;
  const sd = n > 1 ? Math.sqrt(pts.reduce((s, p) => s + (p[1] - mean) ** 2, 0) / (n - 1)) : 0;
  const spec = target !== null && tol !== null;
  const out = spec ? pts.filter(p => Math.abs(p[1] - target) > tol + 1e-9).length : 0;
  const cpk = spec && n >= 5 && sd > 1e-12 ? (tol - Math.abs(mean - target)) / (3 * sd) : null;
  let trend: number | null = null, drift = false;
  if (n > 1) {
    const mx = pts.reduce((s, p) => s + p[0], 0) / n;
    const sxx = pts.reduce((s, p) => s + (p[0] - mx) ** 2, 0);
    trend = pts.reduce((s, p) => s + (p[0] - mx) * (p[1] - mean), 0) / sxx;
    if (n >= 5) {
      const ssr = pts.reduce((s, p) => s + (p[1] - mean - trend! * (p[0] - mx)) ** 2, 0);
      const se = Math.sqrt(ssr / (n - 2) / sxx);
      drift = Math.abs(trend) > 1e-9 && Math.abs(trend) > 2 * se;
    }
  }
  return {
    n, mean, sd,
    min: Math.min(...pts.map(p => p[1])), max: Math.max(...pts.map(p => p[1])),
    out, cpk, trend, drift,
  };
}
