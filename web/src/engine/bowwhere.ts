/* =========================================================================
   DÓNDE CAE UN PANDEO EN LA PIEZA — rectas (R1, R2…) y arcos de doblez (B1…)
   sobre la abscisa del material, para el diagrama del panel, el aviso de «cruza
   un doblez» y la flecha del 3D. Función pura, sin DOM.

   El pandeo solo actúa en las rectas (ver bowcurve.ts): en un arco de doblez
   manda el herramental. Un tramo que cruza un doblez tiene ahí una parte que no
   se curva, y la flecha real en la pieza queda por debajo de la medida con la
   regla en la barra recta.
   ========================================================================= */
import type { Model } from '../types.ts';
import { rowLengths, legSpans, developedLength } from './kinematics.ts';

export type BowZones = {
  /** largo desarrollado de la barra, mm */
  total: number;
  /** rectas R1…Rn+1 (la última es la cola): [desde, hasta] en mm */
  legs: [number, number][];
  /** arcos de doblez B1…Bn: [desde, hasta] en mm */
  bends: [number, number][];
};

export function bowZones(model: Model): BowZones {
  const rows = rowLengths(model);
  return {
    total: developedLength(model),
    legs: legSpans(model),
    bends: rows.map(r => [r.cum - r.arc, r.cum] as [number, number]),
  };
}

/** Cuánto del tramo [a, b] cae en [c, d], mm. */
const overlap = (a: number, b: number, c: number, d: number): number =>
  Math.max(0, Math.min(b, d) - Math.max(a, c));

/** Índices (desde 0) de los arcos de doblez que el tramo [a, b] atraviesa. */
export function bowCrossed(z: BowZones, a: number, b: number): number[] {
  const out: number[] = [];
  z.bends.forEach(([c, d], i) => { if (overlap(a, b, c, d) > 0.01) out.push(i); });
  return out;
}

/** Índice de la recta que el tramo [a, b] cubre entera (con medio mm de
 *  holgura), o -1. Sirve para marcar «R2» como elegida en el diagrama. */
export function bowLegOf(z: BowZones, a: number, b: number): number {
  return z.legs.findIndex(([c, d]) => d - c > 1 && Math.abs(a - c) < 0.5 && Math.abs(b - d) < 0.5);
}

/** Dónde poner la flecha del 3D: el centro del tramo, o —si ahí hay un doblez—
 *  el centro de la parte recta del tramo más cercana al centro. Si el tramo
 *  cae entero dentro de un doblez, el centro. */
export function bowArrowStation(z: BowZones, a: number, b: number): number {
  const c = (a + b) / 2;
  let best = c, bd = Infinity;
  for (const [ls, le] of z.legs) {
    const lo = Math.max(a, ls), hi = Math.min(b, le);
    if (hi - lo <= 0.01) continue;
    if (c >= lo && c <= hi) return c;
    const m = (lo + hi) / 2, d = Math.abs(m - c);
    if (d < bd) { bd = d; best = m; }
  }
  return best;
}
