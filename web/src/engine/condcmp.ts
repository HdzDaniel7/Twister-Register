/* =========================================================================
   COMPARAR DOS CONDICIONES — qué cambia en la MISMA pieza entre dos juegos de
   condiciones (pandeo, carga, pines), a partir de los PI de cada una ya
   colocados en el taller.

   Es solo la cuenta; quién produce los PI de cada condición (y avisa si el
   amarre o la carga no convergieron) es `formUnder()` de state.ts.

   Signo: Δ interno = B − A, + = más ABIERTO. Es el signo del escáner (ver
   engine/bowscan.ts) y NO el de la compensación (+ = dobla más): una pieza que
   en B queda más abierta tiene Δ positivo y pediría compensación positiva.
   ========================================================================= */
import { Vector3 } from 'three';
import { R2D } from './math.ts';

/** El ángulo interno aparente (°) en cada doblez, de las rectas que unen PI
 *  vecinos: el de un doblez `i` es el que forman P[i]→P[i+1] y P[i+1]→P[i+2].
 *  En una pieza pandeada los PI de `fk()` ya son los de las rectas ajustadas,
 *  así que esto es lo que vería el escáner. `null` si falta una de las dos
 *  rectas (largo cero). */
export function internalOfPis(P: Vector3[]): (number | null)[] {
  const out: (number | null)[] = [];
  for (let i = 0; i + 2 < P.length; i++) {
    const u = P[i + 1].clone().sub(P[i]), v = P[i + 2].clone().sub(P[i + 1]);
    if (u.length() < 1e-9 || v.length() < 1e-9) { out.push(null); continue; }
    out.push(180 - Math.acos(Math.max(-1, Math.min(1, u.normalize().dot(v.normalize())))) * R2D);
  }
  return out;
}

export type CondRow = {
  /** índice del doblez (base 0); su PI es el `i + 1` */
  i: number;
  intA: number | null; intB: number | null;
  /** B − A, ° (+ = más abierto); null si falta alguno de los dos */
  dInt: number | null;
  /** cuánto se mueve el PI de este doblez entre A y B, mm */
  move: number;
};

export type CondCompare = {
  rows: CondRow[];
  /** B − A de la punta (el último PI), en el marco en que vienen los PI */
  tip: Vector3;
  tipDist: number;
  /** el PI que más se mueve (índice en la lista de PI, 0 = P0) y cuánto, mm */
  maxMove: { at: number; mm: number };
  /** el doblez que más cambia de ángulo (índice base 0, −1 si ninguno) y cuánto, ° con signo */
  maxAng: { at: number; deg: number };
};

/** Compara dos listas de PI colocados (mismo número de PI). */
export function condCompare(pa: Vector3[], pb: Vector3[]): CondCompare {
  const n = Math.min(pa.length, pb.length);
  const ia = internalOfPis(pa.slice(0, n)), ib = internalOfPis(pb.slice(0, n));
  const rows: CondRow[] = ia.map((a, i) => {
    const b = ib[i];
    return {
      i, intA: a, intB: b, dInt: a === null || b === null ? null : b - a,
      move: pa[i + 1].distanceTo(pb[i + 1]),
    };
  });
  let maxMove = { at: 0, mm: 0 };
  for (let k = 0; k < n; k++) {
    const d = pa[k].distanceTo(pb[k]);
    if (d > maxMove.mm) maxMove = { at: k, mm: d };
  }
  let maxAng = { at: -1, deg: 0 };
  rows.forEach(r => {
    if (r.dInt !== null && Math.abs(r.dInt) > Math.abs(maxAng.deg)) maxAng = { at: r.i, deg: r.dInt };
  });
  const tip = n ? pb[n - 1].clone().sub(pa[n - 1]) : new Vector3();
  return { rows, tip, tipDist: tip.length(), maxMove, maxAng };
}
