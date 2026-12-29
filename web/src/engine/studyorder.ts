/* =========================================================================
   ORDEN LIBRE Y LECTURAS SUELTAS — cómo acomodar los dobleces para medir o
   vaciar datos sin tocar la pieza, cómo reordenarlos DE VERDAD cuando sí se
   quiere, y a qué doblez pertenece cada ángulo medido sin nombre.

   Dos cosas distintas que no se pueden confundir:
     · el orden VISUAL (`StudyOrder`) solo cambia cómo se listan las filas;
     · `reorderBends()` devuelve OTRA pieza.
   ========================================================================= */
import type { Bend, Model } from '../types.ts';
import { wrapTurn } from './math.ts';
import { axisAngles } from './kinematics.ts';
import type { BendClass, StudySection } from './study.ts';

export type StudyOrder = {
  /** true = se enseña `seq`; false = orden natural (pero `seq` se conserva) */
  free: boolean;
  /** índices de doblez (base 0) en el orden elegido */
  seq: number[];
  group: 'none' | 'ori' | 'section';
};

/** Una lectura suelta: ángulo INTERNO medido y a qué doblez se asignó. */
export type Reading = { id: string; name: string; val: number; to: number | null };

/** `key`: 'all' · 'T' · 'W' · id de sección · '' (los que no están en ninguna) */
export type OrderGroup = { key: string; rows: number[] };

const natural = (n: number): number[] => [...Array(Math.max(0, n | 0))].map((_, i) => i);

/** Sanea un orden y deja `seq` como permutación completa de 0..n-1. */
export function normOrder(raw: unknown, n: number): StudyOrder {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const seq: number[] = [];
  const seen = new Set<number>();
  if (Array.isArray(o.seq)) {
    for (const v of o.seq) {
      if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < n && !seen.has(v)) {
        seq.push(v);
        seen.add(v);
      }
    }
  }
  for (const i of natural(n)) if (!seen.has(i)) seq.push(i);
  return { free: !!o.free, seq, group: o.group === 'ori' || o.group === 'section' ? o.group : 'none' };
}

/** Las filas que hay que pintar, en grupos. Con `free: false` la secuencia es la
 *  natural; `order.seq` no se toca, así apagar y encender no pierde nada. Un
 *  doblez puede salir en varias secciones. Los grupos vacíos no salen. */
export function orderRows(
  order: StudyOrder, n: number, classes: BendClass[], sections: StudySection[],
): OrderGroup[] {
  const seq = order.free ? normOrder(order, n).seq : natural(n);
  let groups: OrderGroup[];
  if (order.group === 'ori') {
    const first = seq.map(i => classes[i]?.ori ?? 'T').filter((o, k, a) => a.indexOf(o) === k);
    groups = first.map(key => ({ key, rows: seq.filter(i => (classes[i]?.ori ?? 'T') === key) }));
  } else if (order.group === 'section') {
    const used = new Set<number>();
    groups = sections.map(s => {
      const own = new Set(s.members.map(m => m.i));
      const rows = seq.filter(i => own.has(i));
      rows.forEach(i => used.add(i));
      return { key: s.id, rows };
    });
    groups.push({ key: '', rows: seq.filter(i => !used.has(i)) });
  } else {
    groups = [{ key: 'all', rows: seq }];
  }
  return groups.filter(g => g.rows.length);
}

/** Mueve la fila de la posición `from` a la posición `to`. No muta `seq`. */
export function moveRow(seq: number[], from: number, to: number): number[] {
  const out = seq.slice();
  if (!(Number.isInteger(from) && from >= 0 && from < out.length) || !Number.isFinite(to)) return out;
  const [x] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, Math.trunc(to))), 0, x);
  return out;
}

/** Reordena los dobleces DE VERDAD: `seq[posición nueva] = índice viejo`.
 *
 *  Cada doblez conserva su eje ABSOLUTO, ángulo, radio y torsión; el rodado, que
 *  es relativo a la fila anterior, se recalcula. Con 'stay' los avances se
 *  quedan en su posición; con 'travel' viajan con su doblez. La cola no se
 *  mueve. Un `seq` que no sea permutación devuelve una copia sin cambios. */
export function reorderBends(model: Model, seq: number[], feeds: 'stay' | 'travel'): Model {
  const n = model.bends.length;
  const valid = seq.length === n && new Set(seq).size === n
    && seq.every(i => Number.isInteger(i) && i >= 0 && i < n);
  if (!valid) return { ...model, bends: model.bends.map(b => ({ ...b })) };
  const abs = axisAngles(model);
  const bends: Bend[] = seq.map((old, j) => {
    const src = model.bends[old];
    const prev = j ? seq[j - 1] : -1;
    /* Si la pareja ya iba junta, el rodado tecleado vale tal cual: así la
       identidad devuelve la misma pieza bit a bit, sin redondeos. */
    const rot = prev === old - 1 ? src.rot : wrapTurn(abs[old] - (j ? abs[prev] : 0));
    return { ...src, rot, feed: feeds === 'travel' ? src.feed : model.bends[j].feed };
  });
  return { ...model, bends };
}

export type Match = {
  /** doblez asignado, o null si la lectura sobra */
  to: number | null;
  /** lectura − nominal, ° (interno: + = más abierto); null sin asignar */
  diff: number | null;
  /** false si otra asignación cuesta casi lo mismo (o si no hay asignación) */
  sure: boolean;
};

/* Coste de un emparejamiento prohibido: enorme frente a cualquier diferencia de
   ángulos, pero sin Infinity, que rompe los potenciales del húngaro. */
const BAN = 1e9;

/** Algoritmo húngaro (potenciales, O(filas²·columnas)) con filas ≤ columnas.
 *  Devuelve la columna de cada fila. */
function hungarian(C: number[][]): number[] {
  const n = C.length, m = n ? C[0].length : 0;
  const u = new Array<number>(n + 1).fill(0), v = new Array<number>(m + 1).fill(0);
  const p = new Array<number>(m + 1).fill(0), way = new Array<number>(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array<number>(m + 1).fill(Infinity);
    const used = new Array<boolean>(m + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity, j1 = 0;
      for (let j = 1; j <= m; j++) {
        if (used[j]) continue;
        const cur = C[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= m; j++) {
        if (used[j]) { u[p[j]] += delta; v[j] -= delta; }
        else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const out = new Array<number>(n).fill(-1);
  for (let j = 1; j <= m; j++) if (p[j]) out[p[j] - 1] = j - 1;
  return out;
}

/** Asignación de costo total mínimo lecturas ↔ dobleces: cada doblez recibe como
 *  mucho una lectura y se emparejan tantas como se pueda (min(lecturas, libres)).
 *  `amb` (°): si prohibiendo una pareja el total sube `amb` o menos, esa pareja
 *  sale con `sure: false` — cubre tanto el doblez libre como el intercambio. */
export function matchReadings(
  vals: number[], nominal: number[], opts: { allow?: boolean[]; amb: number },
): Match[] {
  const out: Match[] = vals.map(() => ({ to: null, diff: null, sure: false }));
  const rs = natural(vals.length).filter(r => Number.isFinite(vals[r]));
  const bs = natural(nominal.length)
    .filter(b => Number.isFinite(nominal[b]) && opts.allow?.[b] !== false);
  if (!rs.length || !bs.length) return out;
  const flip = rs.length > bs.length;
  const rows = flip ? bs : rs, cols = flip ? rs : bs;
  const C = rows.map(a => cols.map(c => Math.abs(vals[flip ? c : a] - nominal[flip ? a : c])));
  const total = (as: number[]): number => as.reduce((s, c, r) => s + C[r][c], 0);
  const best = hungarian(C);
  const bestCost = total(best);
  const amb = Math.max(0, opts.amb || 0);
  best.forEach((c, r) => {
    const reading = flip ? cols[c] : rows[r], bend = flip ? rows[r] : cols[c];
    const keep = C[r][c];
    C[r][c] = BAN;
    const alt = total(hungarian(C));
    C[r][c] = keep;
    out[reading] = { to: bend, diff: vals[reading] - nominal[bend], sure: !(alt - bestCost <= amb + 1e-9) };
  });
  return out;
}
