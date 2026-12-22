/* =========================================================================
   LECTURAS DE REGLA → FORMA Y FLECHA DEL PANDEO.

   El operador apoya una regla en los extremos de un tramo y mide con galgas
   (o con la cuña) cuánto se separa la barra de la regla en varios puntos.
   Aquí se ajusta cada forma (arc, s, bump) contra esas lecturas por mínimos
   cuadrados y se propone la de menor RMS. La forma teórica es la del PROPIO
   motor (bowRaw, respecto a la cuerda del tramo): lo que se proponga se
   dibuja y se calcula igual que lo que se teclee.

   Convención de las lecturas: `x` = distancia desde el apoyo inicial de la
   regla, mm; `g` = separación, mm, POSITIVA hacia donde apunta la panza (el
   sentido del paso 2: cara/canto, + o −). Para la S, positiva es el lado del
   primer lóbulo; la del segundo sale negativa. `sign` (±1) es ese sentido y
   solo decide el signo de la flecha resultante: dev = sign · flecha.
   ========================================================================= */
import type { BowShape } from '../types.ts';
import { BOW_SHAPES, bowRaw, newBowItem } from './bow.ts';

export type BowReading = { x: number; g: number };
export type BowFitOne = { shape: BowShape; dev: number; rms: number };
export type BowFit = {
  /** la de menor RMS; null si no hay con qué proponer */
  best: BowFitOne | null;
  /** las otras dos formas, de menor a mayor RMS */
  others: BowFitOne[];
  /** lecturas interiores usadas */
  n: number;
  /** false con solo 2 lecturas: la forma no se distingue bien */
  reliable: boolean;
  /** 'few' = menos de 2 interiores; 'flat' = todo cero; 'ok' */
  why: 'ok' | 'few' | 'flat';
};

/** Una lectura sobre el apoyo no dice nada de la forma (ahí la separación es
 *  cero por definición): se pide al menos 2 % del tramo de cada extremo. */
export const BOW_READ_MARGIN = 0.02;

/** Forma unitaria de `shape` en el tramo `span`: separación contra la cuerda
 *  con flecha `d` (misma dirección y sentido +), muestreada fina. */
function profile(shape: BowShape, span: number, d: number): (x: number) => number {
  const step = Math.max(0.25, span / 800);
  const r = bowRaw([newBowItem({ dir: 'T', shape, at: 0, len: span, dev: d })], span, 1, step);
  const n = r.tc.length - 1;
  return (x: number): number => {
    const u = Math.min(n, Math.max(0, x / span * n));
    const i = Math.min(n - 1, Math.floor(u)), f = u - i;
    return r.tc[i] + (r.tc[i + 1] - r.tc[i]) * f;
  };
}

export function bowFitReadings(reads: BowReading[], span: number, sign: 1 | -1 = 1): BowFit {
  const pts = reads.filter(r => isFinite(r.x) && isFinite(r.g)
    && r.x > BOW_READ_MARGIN * span && r.x < (1 - BOW_READ_MARGIN) * span);
  const n = pts.length;
  if (!(span > 1) || n < 2) return { best: null, others: [], n, reliable: false, why: 'few' };
  const lim = span / 4 * 0.98;
  const fits: BowFitOne[] = BOW_SHAPES.map(shape => {
    /* mínimos cuadrados en la flecha d; la forma de una C no es del todo lineal
       en d, así que se vuelve a medir la forma con la d hallada (3 vueltas) */
    let d = 1;
    for (let it = 0; it < 4; it++) {
      const dd = Math.abs(d) < 1e-3 ? 1e-3 : d;
      const p = profile(shape, span, Math.max(-lim, Math.min(lim, dd)));
      let sgg = 0, sgu = 0;
      for (const r of pts) { const u = p(r.x) / Math.max(-lim, Math.min(lim, dd)); sgg += u * u; sgu += u * r.g; }
      d = sgg > 1e-12 ? sgu / sgg : 0;
    }
    d = Math.max(-lim, Math.min(lim, d));
    const p = profile(shape, span, Math.abs(d) < 1e-3 ? 1e-3 : d);
    const dn = Math.abs(d) < 1e-3 ? 1e-3 : d;
    let ss = 0;
    for (const r of pts) { const e = r.g - d * p(r.x) / dn; ss += e * e; }
    return { shape, dev: sign * d, rms: Math.sqrt(ss / n) };
  }).sort((a, b) => a.rms - b.rms);
  const mx = pts.reduce((m, r) => Math.max(m, Math.abs(r.g)), 0);
  if (mx < 0.005) return { best: null, others: [], n, reliable: n >= 3, why: 'flat' };
  return { best: fits[0], others: fits.slice(1), n, reliable: n >= 3, why: 'ok' };
}
