/* =========================================================================
   EXTREMOS Y PUNTOS MARCADOS SOBRE LA BARRA

   Marco local de la sección: x = eje, y = espesor, z = ancho.

   Una marca se guarda como (abscisa sobre el eje, cara, desplazamiento
   transversal) y NO como punto 3D: así sigue a la pieza al cambiar un doblez.
   La abscisa es la DESARROLLADA del eje de la sección (`developedLength`), no
   la longitud de corte: si K < 0.5 difieren unos mm, repartidos en los arcos.
   ========================================================================= */
import { Vector3 } from 'three';
import type { Model, PathSample, Section } from '../types.ts';
import { buildPath, developedLength, legSpans } from './kinematics.ts';
import { isHollow } from './section.ts';
import { safeColor } from '../safe.ts';

/* ---------------------------------------------------------------- extremos */

export type EndKind = 'square' | 'miter' | 'round' | 'custom';

/** `aFlat` inclina la tapa alrededor del eje del ancho (se ve de plano, en
 *  x-y); `aEdge`, alrededor del eje del espesor (x-z). En grados. Positivo = el
 *  lado +y (o +z) sobresale. Solo cuentan en 'miter' y 'custom'; en 'square' y
 *  'round' se conservan para no perderlos al cambiar de tipo y volver. */
export type EndDef = { kind: EndKind; aFlat: number; aEdge: number; note: string };
export type Ends = { a: EndDef; b: EndDef };

export const END_ANGLE_MAX = 75;

const END_DEFAULT: Readonly<EndDef> = Object.freeze({ kind: 'square' as EndKind, aFlat: 0, aEdge: 0, note: '' });
export const ENDS_DEFAULT: Readonly<Ends> = Object.freeze({ a: END_DEFAULT, b: END_DEFAULT });

const num = (v: unknown, d: number, lo: number, hi: number): number => {
  const x = typeof v === 'string' ? parseFloat(v) : v;
  return typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d;
};

function normEnd(raw: unknown): EndDef {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const kind = (['square', 'miter', 'round', 'custom'] as const).find(k => k === o.kind) || 'square';
  return {
    kind,
    aFlat: num(o.aFlat, 0, -END_ANGLE_MAX, END_ANGLE_MAX),
    aEdge: num(o.aEdge, 0, -END_ANGLE_MAX, END_ANGLE_MAX),
    note: typeof o.note === 'string' ? o.note.slice(0, 200) : '',
  };
}

export function normEnds(raw: unknown): Ends {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return { a: normEnd(o.a), b: normEnd(o.b) };
}

/** Las dos pendientes del plano de corte (mm de saliente por mm transversal). */
function slopes(e: EndDef): { f: number; e: number } {
  if (e.kind !== 'miter' && e.kind !== 'custom') return { f: 0, e: 0 };
  return { f: Math.tan(e.aFlat * Math.PI / 180), e: Math.tan(e.aEdge * Math.PI / 180) };
}

/** Normal unitaria de la tapa, hacia afuera, en el marco local. El cabo 'a'
 *  mira a −x y el 'b' a +x. En 'round' es la del punto central. */
export function endNormal(ends: Ends, which: 'a' | 'b'): Vector3 {
  const t = slopes(ends[which]);
  return new Vector3(which === 'a' ? -1 : 1, -t.f, -t.e).normalize();
}

export type EndExtra = {
  /** puntos del contorno en (y, z) con `dx`: mm que sobresale (+) o rebaja (−)
   *  respecto de la tapa recta, medido hacia afuera */
  pts: { y: number; z: number; dx: number }[];
  max: number;
  min: number;
};

/** Las cuatro esquinas (rectangular) o los cuatro puntos cardinales (redonda,
 *  donde `max` es el extremo real de la elipse y no el de esos cuatro).
 *
 *  Un inglete NO cambia la longitud de corte ni el volumen: la tapa es el plano
 *  dx = y·tan(aFlat) + z·tan(aEdge), lineal en (y, z), y la longitud se mide en
 *  la línea media. ∫∫ (L + dx) dA = L·A + tan·∫∫y dA + tan·∫∫z dA, y las dos
 *  integrales son cero porque la sección es simétrica respecto de sus ejes.
 *
 *  'round' es un SUPUESTO de dibujo: punta de media caña de radio = medio ancho
 *  cuyo vértice está en la longitud nominal; ahí sí se quita material. */
export function endExtra(sec: Section, end: EndDef): EndExtra {
  const hz = sec.width / 2, hy = sec.kind === 'round' ? hz : sec.thickness / 2;
  const yz: [number, number][] = sec.kind === 'round'
    ? [[hy, 0], [0, hz], [-hy, 0], [0, -hz]]
    : [[hy, hz], [hy, -hz], [-hy, -hz], [-hy, hz]];
  const t = slopes(end);
  const pts = yz.map(([y, z]) => ({
    y, z,
    dx: end.kind === 'round' ? -hz
                             : y * t.f + z * t.e,
  }));
  let max = Math.max(...pts.map(p => p.dx)), min = Math.min(...pts.map(p => p.dx));
  if (end.kind === 'round') max = 0;             // el vértice de la media caña
  if (end.kind !== 'round' && sec.kind === 'round') { max = hz * Math.hypot(t.f, t.e); min = -max; }
  return { pts, max, min };
}

/* ------------------------------------------------------------------ marcas */

export type MarkKind = 'hole' | 'mark' | 'weld' | 'clamp' | 'label';
export type Face = 'T+' | 'T-' | 'W+' | 'W-';

export type BarMark = {
  id: string;
  name: string;
  kind: MarkKind;
  /** mm de longitud desarrollada desde `from` */
  at: number;
  from: 'start' | 'end';
  /** mm transversal sobre la cara: hacia +z en T±, hacia +y en W± */
  off: number;
  face: Face;
  dia: number;
  through: boolean;
  color: string;
  visible: boolean;
};

export const BARMARKS_MAX = 200;

const KINDS: readonly MarkKind[] = ['hole', 'mark', 'weld', 'clamp', 'label'];
const FACES: readonly Face[] = ['T+', 'T-', 'W+', 'W-'];

export function normBarMarks(raw: unknown): BarMark[] {
  const out: BarMark[] = [];
  const used = new Set<string>();
  for (const item of Array.isArray(raw) ? raw : []) {
    if (out.length >= BARMARKS_MAX) break;
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const o = item as Record<string, unknown>;
    const base = typeof o.id === 'string' && o.id ? o.id.slice(0, 40) : `m${out.length + 1}`;
    let id = base;
    for (let k = 2; used.has(id); k++) id = `${base}-${k}`;
    used.add(id);
    out.push({
      id,
      name: typeof o.name === 'string' ? o.name.slice(0, 80) : '',
      kind: KINDS.includes(o.kind as MarkKind) ? o.kind as MarkKind : 'mark',
      at: num(o.at, 0, 0, 1e7),
      from: o.from === 'end' ? 'end' : 'start',
      off: num(o.off, 0, -1e4, 1e4),
      face: FACES.includes(o.face as Face) ? o.face as Face : 'T+',
      dia: num(o.dia, 0, 0, 1e4),
      through: o.through === true,
      color: safeColor(o.color),
      visible: o.visible !== false,
    });
  }
  return out;
}

export type Placement = {
  /** punto sobre la superficie */
  p: Vector3;
  /** normal hacia afuera */
  n: Vector3;
  /** eje de la barra ahí */
  x: Vector3;
  /** abscisa desde el principio, mm (topada a la barra) */
  s: number;
  zone: 'leg' | 'bend';
  /** tramo recto 0..n o doblez 0..n−1, según `zone` */
  index: number;
  ok: boolean;
  /** 'offEdge' también si la abscisa cae fuera de la barra */
  warn: 'inBend' | 'offEdge' | null;
};

/** Posición y marco en la abscisa `s`, interpolando entre muestras. */
function frameAt(S: PathSample[], s: number): { p: Vector3; x: Vector3; y: Vector3; z: Vector3 } {
  let lo = 0, hi = S.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (S[m].s <= s) lo = m; else hi = m;
  }
  const A = S[lo], B = S[hi], d = B.s - A.s;
  const u = d > 1e-12 ? Math.min(1, Math.max(0, (s - A.s) / d)) : 0;
  return {
    p: A.p.clone().lerp(B.p, u),
    x: A.x.clone().lerp(B.x, u).normalize(),
    y: A.y.clone().lerp(B.y, u).normalize(),
    z: A.z.clone().lerp(B.z, u).normalize(),
  };
}

/** Dónde queda una marca sobre la pieza doblada. `samples` evita recalcular la
 *  trayectoria; sin él, `buildPath` toma ya el pandeo (`model._bow`).
 *
 *  Se avisa de doblez en barrenos (se ovalan), soldaduras y mordazas; una raya
 *  o una etiqueta en el arco no molestan. Cuenta el diámetro entero, no solo el
 *  centro. La torsión de las rectas también deforma, y eso NO se avisa. */
export function placeMark(model: Model, mark: BarMark, samples?: PathSample[]): Placement {
  const S = samples || buildPath(model).samples;
  const total = developedLength(model);
  const raw = mark.from === 'end' ? total - mark.at : mark.at;
  const s = Math.min(total, Math.max(0, raw));
  const inRange = raw >= -1e-6 && raw <= total + 1e-6;

  const sec = model.section;
  const onT = mark.face[0] === 'T', sign = mark.face[1] === '+' ? 1 : -1;
  const f = frameAt(S, s);
  const nDir = (onT ? f.y : f.z).clone().multiplyScalar(sign);
  const tDir = onT ? f.z : f.y;
  /* media cara (hasta dónde llega `off`) y media altura hasta la cara */
  const half = sec.kind === 'round' ? sec.width / 2 : (onT ? sec.width : sec.thickness) / 2;
  let height = (onT ? sec.thickness : sec.width) / 2;
  let n = nDir;
  if (sec.kind === 'round') {
    const r = sec.width / 2, o = Math.min(r, Math.max(-r, mark.off));
    height = Math.sqrt(r * r - o * o);
    n = nDir.clone().multiplyScalar(height).addScaledVector(tDir, o).normalize();
  }
  const p = f.p.addScaledVector(nDir, height).addScaledVector(tDir, mark.off);

  const legs = legSpans(model);
  const reach = mark.kind === 'mark' || mark.kind === 'label' ? 0 : mark.dia / 2;
  let zone: 'leg' | 'bend' = 'leg', index = legs.length - 1;
  for (let i = 0; i < model.bends.length; i++) {
    const a = legs[i][1], b = legs[i + 1][0];
    if (b - a > 1e-9 && s + reach > a + 1e-9 && s - reach < b - 1e-9) { zone = 'bend'; index = i; break; }
  }
  if (zone === 'leg') {
    const k = legs.findIndex(([, b]) => s <= b + 1e-9);
    if (k >= 0) index = k;
  }

  const off = !inRange || Math.abs(mark.off) + mark.dia / 2 > half + 1e-9;
  const deforms = mark.kind === 'hole' || mark.kind === 'weld' || mark.kind === 'clamp';
  const warn = off ? 'offEdge' : zone === 'bend' && deforms ? 'inBend' : null;
  return { p, n, x: f.x, s, zone, index, ok: warn === null, warn };
}

/** Kg que quitan los barrenos PASANTES (aprox.: cilindro por el grosor que
 *  atraviesa, medido en su centro; en hueca, las dos paredes). No descuenta
 *  solapes ni lo que cae fuera de la cara, y los ciegos no cuentan porque no se
 *  sabe su profundidad. Ocultar una marca no tapa el barreno. */
export function holesMass(sec: Section, marks: readonly BarMark[], rho: number): number {
  if (!(rho > 0)) return 0;
  let vol = 0;
  for (const m of marks) {
    if (m.kind !== 'hole' || !m.through || !(m.dia > 0)) continue;
    let depth: number;
    if (sec.kind === 'round') {
      const chord = (r: number): number => 2 * Math.sqrt(Math.max(0, r * r - m.off * m.off));
      depth = chord(sec.width / 2) - (isHollow(sec) ? chord(sec.width / 2 - sec.wall) : 0);
    } else {
      depth = isHollow(sec) ? 2 * sec.wall : m.face[0] === 'T' ? sec.thickness : sec.width;
    }
    vol += Math.PI / 4 * m.dia ** 2 * depth;
  }
  return vol * 1e-9 * rho;
}

export type MarkSpacing = {
  a: string;
  b: string;
  /** mm a lo largo del eje */
  dev: number;
  /** mm en línea recta entre los dos puntos de superficie (lo del calibre) */
  straight: number;
};

/** Distancias entre marcas consecutivas a lo largo de la barra (ordenadas por
 *  abscisa). Las que caen fuera de la barra se saltan. */
export function markSpacing(model: Model, marks: readonly BarMark[],
                            samples?: PathSample[]): MarkSpacing[] {
  const S = samples || buildPath(model).samples;
  const total = developedLength(model);
  const at = marks
    .filter(m => m.at <= total + 1e-6)
    .map(m => ({ id: m.id, q: placeMark(model, m, S) }))
    .sort((u, v) => u.q.s - v.q.s);
  return at.slice(1).map((v, i) => ({
    a: at[i].id, b: v.id,
    dev: v.q.s - at[i].q.s,
    straight: at[i].q.p.distanceTo(v.q.p),
  }));
}

export type MarkWarn = 'out' | 'offFace' | 'inBend' | 'nearEdge' | 'overlap';

/** Todos los avisos de cada marca, para escribirlos en su fila. Separa lo que
 *  `placeMark` junta en 'offEdge' (fuera de la barra / fuera de la cara) y
 *  añade dos de taller para barrenos: queda menos de MEDIO DIÁMETRO de material
 *  hasta el borde o la punta (regla usual, no una norma de este taller), y dos
 *  barrenos de la misma cara que se pisan. */
export function markWarnings(model: Model, marks: readonly BarMark[],
                             samples?: PathSample[]): Map<string, MarkWarn[]> {
  const S = samples || buildPath(model).samples;
  const total = developedLength(model);
  const sec = model.section;
  const out = new Map<string, MarkWarn[]>();
  const placed = marks.map(m => ({ m, q: placeMark(model, m, S) }));
  for (const { m, q } of placed) {
    const w: MarkWarn[] = [];
    const raw = m.from === 'end' ? total - m.at : m.at;
    const half = sec.kind === 'round' || m.face[0] === 'T' ? sec.width / 2 : sec.thickness / 2;
    const side = half - Math.abs(m.off) - m.dia / 2;
    if (raw < -1e-6 || raw > total + 1e-6) w.push('out');
    if (side < -1e-9) w.push('offFace');
    const deforms = m.kind === 'hole' || m.kind === 'weld' || m.kind === 'clamp';
    if (deforms && q.zone === 'bend') w.push('inBend');
    if (m.kind === 'hole' && m.dia > 0 && !w.includes('out') && !w.includes('offFace')
        && (Math.min(side, Math.min(q.s, total - q.s) - m.dia / 2) < m.dia / 2 - 1e-9)) w.push('nearEdge');
    out.set(m.id, w);
  }
  const holes = placed.filter(o => o.m.kind === 'hole' && o.m.dia > 0);
  for (let i = 0; i < holes.length; i++) {
    for (let j = i + 1; j < holes.length; j++) {
      const a = holes[i], b = holes[j];
      if (a.m.face !== b.m.face || a.q.p.distanceTo(b.q.p) >= (a.m.dia + b.m.dia) / 2) continue;
      for (const id of [a.m.id, b.m.id]) if (!out.get(id)!.includes('overlap')) out.get(id)!.push('overlap');
    }
  }
  return out;
}
