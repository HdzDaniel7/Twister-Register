/* =========================================================================
   ESTUDIO DE LA BARRA — relaciones entre caras y entre grupos de dobleces que
   define quien mide: «¿qué ángulo queda entre el primer plano y el último?»,
   «¿cuánto suman estos cuatro dobleces de plano, restando los del otro lado?».

   Dos cuentas distintas, y por eso se dan las dos:
     · la SUMA de la sección es aritmética de la tabla (lo que se suma a mano);
     · la relación REAL es 3D, sale de los marcos de fk().
   Coinciden solo si no hay nada en medio que saque la barra del plano;
   `exact` dice cuándo.

   Signos:
     · `signed` de un doblez: su ángulo llevado al eje puro de su clase (0 = de
       plano, 90 = de canto) y multiplicado por el lado que el usuario llama
       positivo (`plusFlat`, `plusEdge`). NO es la regla de compensación
       (+ = dobla más, `bendDelta`); es «hacia qué lado».
     · `flat` / `edge` de una relación llevan ese mismo signo.
     · `twist` es un giro sobre el eje de la barra (mano derecha).
   ========================================================================= */
import { Quaternion, Vector3, Matrix4 } from 'three';
import type { Model, PathSample } from '../types.ts';
import { D2R, R2D, wrap180, wrapTurn, basisOf } from './math.ts';
import { fk, axisAngles, orientations, bendTheta, trimOf, legSpans } from './kinematics.ts';
import { safeColor } from '../safe.ts';
import { normOrder } from './studyorder.ts';
import type { StudyOrder, Reading } from './studyorder.ts';

/** T± caras planas (±y) · W± cantos (±z) · C0/C1 tapas de inicio y de fin. */
export type FaceId = 'T+' | 'T-' | 'W+' | 'W-' | 'C0' | 'C1';
/** `leg`: tramo recto 0..n (0 = entrada, n = cola). */
export type PlaneRef = { leg: number; face: FaceId };
export type Plane = { n: Vector3; u: Vector3; v: Vector3; p: Vector3; ok: boolean };
export type Sense = { plusFlat: 1 | -1; plusEdge: 1 | -1 };
export type Relation = {
  angle: number; inner: number; acute: number;
  flat: number; edge: number; twist: number; gap: number; ok: boolean;
};
export type BendClass = {
  i: number; ori: 'T' | 'W';
  /** eje absoluto, ° */
  axis: number;
  /** cuánto se aparta del eje puro, ° en (−90, 90] */
  skew: number;
  side: 1 | -1; theta: number; signed: number;
};
export type StudySection = {
  id: string; name: string; color: string;
  /** `k`: peso (1 suma, −1 resta, 0 apartado) */
  members: { i: number; k: number }[];
  invert: boolean; target: number | null; tol: number | null;
};
export type SectionValue = {
  sum: number; pos: number; neg: number; count: number; nT: number; nW: number;
  mixed: boolean; missing: number[]; skipped: number[];
  real: Relation | null; exact: boolean;
};
export type PairShow = 'angle' | 'inner' | 'acute' | 'flat' | 'edge' | 'twist' | 'gap';
export type StudyPair = {
  id: string; name: string; a: PlaneRef; b: PlaneRef;
  show: PairShow; target: number | null; tol: number | null;
};
export type StudyCombo = {
  id: string; name: string; terms: { sec: string; k: number }[];
  target: number | null; tol: number | null;
};
export type ComboValue = { sum: number; missing: number[]; unknown: string[] };
export type Study = {
  sections: StudySection[]; pairs: StudyPair[]; combos: StudyCombo[];
  plusFlat: 1 | -1; plusEdge: 1 | -1;
  order: StudyOrder; pool: Reading[]; notes: string;
  /** tolerancia propia de cada doblez, °; null (o falta) = la del modelo */
  tols: (number | null)[];
};

/* ------------------------------------------------------------------ planos */

/** El plano de una cara: normal, ejes del plano (`u` = eje de la barra; en las
 *  tapas `u` = y, porque el eje ES la normal; siempre v = n × u) y el centro de
 *  la cara a mitad de la parte RECTA del tramo. */
export function planeOf(model: Model, ref: PlaneRef, pre?: ReturnType<typeof fk>): Plane {
  const n = model.bends.length;
  const { leg, face } = ref;
  const bad = (): Plane => ({ n: new Vector3(), u: new Vector3(), v: new Vector3(), p: new Vector3(), ok: false });
  if (!Number.isInteger(leg) || leg < 0 || leg > n) return bad();
  if ((face === 'C0' && leg !== 0) || (face === 'C1' && leg !== n)) return bad();
  const K = pre || fk(model);
  const [x, y, z] = basisOf(K.frames[leg]);
  let nor: Vector3, u = x, p: Vector3;
  if (face === 'C0') { nor = x.clone().negate(); u = y; p = K.pis[0].clone(); }
  else if (face === 'C1') { nor = x.clone(); u = y; p = K.pis[n + 1].clone(); }
  else {
    const half = model.section.kind === 'round' ? model.section.width / 2
      : (face[0] === 'T' ? model.section.thickness : model.section.width) / 2;
    if (face === 'T+') nor = y.clone();
    else if (face === 'T-') nor = y.clone().negate();
    else if (face === 'W+') nor = z.clone();
    else if (face === 'W-') nor = z.clone().negate();
    else return bad();
    const len = leg < n ? model.bends[leg].feed : model.tail;
    const t0 = leg > 0 ? trimOf(model.bends[leg - 1]) : 0;
    const t1 = leg < n ? trimOf(model.bends[leg]) : 0;
    p = K.pis[leg].clone().addScaledVector(x, (t0 + len - t1) / 2).addScaledVector(nor, half);
  }
  return { n: nor, u: u.clone(), v: nor.clone().cross(u), p, ok: true };
}

const angleBetween = (a: Vector3, b: Vector3): number =>
  Math.atan2(new Vector3().crossVectors(a, b).length(), a.dot(b)) * R2D;

/** Relación del plano `b` respecto al plano `a`. `flat`/`edge`: el eje de la
 *  barra del tramo de B visto desde el marco del tramo de A, proyectado en el
 *  plano del espesor y en el del ancho. `twist`: parte de giro sobre la barra
 *  de la rotación A→B (descomposición swing-twist). `gap`: distancia con signo
 *  del centro de B al plano A, mm. */
export function relate(
  model: Model, a: PlaneRef, b: PlaneRef, sense?: Sense, pre?: ReturnType<typeof fk>,
): Relation {
  const K = pre || fk(model);
  const A = planeOf(model, a, K), B = planeOf(model, b, K);
  if (!A.ok || !B.ok) {
    return { angle: 0, inner: 0, acute: 0, flat: 0, edge: 0, twist: 0, gap: 0, ok: false };
  }
  /* En la redonda no hay caras: dos costados comparan la DIRECCIÓN de los
     tramos, que es lo único que se puede medir en la pieza. */
  const dirOnly = model.section.kind === 'round' && a.face[0] !== 'C' && b.face[0] !== 'C';
  const angle = dirOnly ? angleBetween(A.u, B.u) : angleBetween(A.n, B.n);
  const Ra = new Matrix4().extractRotation(K.frames[a.leg]);
  const R = Ra.clone().transpose().multiply(new Matrix4().extractRotation(K.frames[b.leg]));
  const d = new Vector3().setFromMatrixColumn(R, 0);
  /* Perpendicular al plano de proyección no hay giro que leer: 0, no ruido. */
  /* Y sin componente en ese plano tampoco: pasados los 90° el atan2 daría 180. */
  const proj = (s: number, c: number): number => (Math.abs(s) < 1e-9 ? 0 : Math.atan2(s, c) * R2D);
  const q = new Quaternion().setFromRotationMatrix(R);
  /* A media vuelta de swing el giro no está definido: atan2 de dos ceros. */
  const twist = Math.hypot(q.x, q.w) < 1e-9 ? 0 : wrap180(2 * Math.atan2(q.x, q.w) * R2D);
  return {
    angle, inner: 180 - angle, acute: Math.min(angle, 180 - angle),
    flat: (sense?.plusFlat ?? 1) * proj(d.y, d.x),
    edge: (sense?.plusEdge ?? 1) * proj(-d.z, d.x),
    twist,
    gap: B.p.clone().sub(A.p).dot(A.n),
    ok: true,
  };
}

/** Qué cara se tocó: el punto `p` y la normal `n` del impacto, en el marco de
 *  la propia barra, contra la trayectoria `samples` que se dibujó (buildPath,
 *  recta, pandeada o sujeta). El tramo es el más cercano a lo largo del eje; una
 *  zona de doblez cae en el borde de tramo más próximo. */
export function faceAt(model: Model, p: Vector3, n: Vector3, samples: PathSample[]): PlaneRef | null {
  if (samples.length < 2) return null;
  let best = Infinity, k = 0, t = 0;
  const d = new Vector3(), w = new Vector3();
  for (let i = 0; i + 1 < samples.length; i++) {
    d.copy(samples[i + 1].p).sub(samples[i].p);
    const l2 = d.lengthSq();
    w.copy(p).sub(samples[i].p);
    const u = l2 > 0 ? Math.max(0, Math.min(1, w.dot(d) / l2)) : 0;
    const dist = w.addScaledVector(d, -u).lengthSq();
    if (dist < best) { best = dist; k = i; t = u; }
  }
  const a = samples[k], b = samples[k + 1];
  const s = a.s + (b.s - a.s) * t;
  const mix = (u: Vector3, v: Vector3): Vector3 => u.clone().lerp(v, t).normalize();
  const x = mix(a.x, b.x), y = mix(a.y, b.y), z = mix(a.z, b.z);
  const nx = n.dot(x), ny = n.dot(y), nz = n.dot(z);
  const last = model.bends.length;
  if (Math.abs(nx) > Math.abs(ny) && Math.abs(nx) > Math.abs(nz)) {
    return s < samples[samples.length - 1].s / 2 ? { leg: 0, face: 'C0' } : { leg: last, face: 'C1' };
  }
  let leg = 0, gap = Infinity;
  legSpans(model).forEach(([s0, s1], i) => {
    const off = Math.max(s0 - s, s - s1, 0);
    if (off < gap) { gap = off; leg = i; }
  });
  /* el signo lo manda el lado del eje en que cayó el punto: así no depende de
     hacia dónde miren los triángulos de la malla */
  const out = p.clone().sub(a.p.clone().lerp(b.p, t));
  if (Math.abs(ny) >= Math.abs(nz)) return { leg, face: (out.dot(y) || ny) >= 0 ? 'T+' : 'T-' };
  return { leg, face: (out.dot(z) || nz) >= 0 ? 'W+' : 'W-' };
}

/** «3-7, 9» → dobleces (desde 0) de una barra de `n`. `bad`: algo no se entendió
 *  o no existe; lo demás se devuelve igual. */
export function parseRange(txt: string, n: number): { list: number[]; bad: boolean } {
  const set = new Set<number>();
  let bad = false;
  for (const part of txt.replace(/\s*[-–—]\s*/g, '-').split(/[,;\s]+/).filter(Boolean)) {
    const m = /^[Bb]?(\d+)(?:-[Bb]?(\d+))?$/.exec(part);
    if (!m) { bad = true; continue; }
    const a = +m[1], b = m[2] === undefined ? a : +m[2];
    const lo = Math.min(a, b), hi = Math.max(a, b);
    if (lo < 1 || hi > n) bad = true;
    for (let i = Math.max(1, lo); i <= Math.min(n, hi); i++) set.add(i - 1);
  }
  return { list: [...set].sort((a, b) => a - b), bad };
}

/* ------------------------------------------------------- clases y secciones */

/** Plano geométrico del eje. Coincide con `ori` salvo en la redonda, donde `ori`
 *  es siempre 'T' pero el lado y `flat`/`edge` siguen dependiendo del eje. */
const planeClass = (axis: number): 'T' | 'W' => (Math.abs(Math.sin(axis * D2R)) > Math.SQRT1_2 ? 'W' : 'T');

export function bendClasses(model: Model, sense?: Sense): BendClass[] {
  const axes = axisAngles(model), oris = orientations(model);
  const round = model.section.kind === 'round';
  return model.bends.map((b, i) => {
    const plane = round ? planeClass(axes[i]) : oris[i];
    let skew = wrap180(axes[i] - (plane === 'W' ? 90 : 0));
    let side: 1 | -1 = 1;
    if (skew > 90 || skew <= -90) { skew = wrapTurn(skew + 180); side = -1; }
    const plus = (plane === 'W' ? sense?.plusEdge : sense?.plusFlat) ?? 1;
    return {
      i, ori: oris[i], axis: axes[i], skew, side, theta: bendTheta(b),
      signed: plus * side * wrapTurn(b.angle || 0),
    };
  });
}

/* Tolerancia de «la suma ES el ángulo real»: la que se pide en la especificación. */
const EXACT_DEG = 0.01;

export function sectionValue(
  model: Model, sec: StudySection, valid?: boolean[] | null, sense?: Sense,
): SectionValue {
  const n = model.bends.length;
  const cls = bendClasses(model, sense);
  const inv = sec.invert ? -1 : 1;
  let sum = 0, pos = 0, neg = 0, count = 0, nT = 0, nW = 0, raw = 0, gT = 0, gW = 0;
  const missing: number[] = [];
  const members = sec.members.filter(m => m.i >= 0 && m.i < n);
  for (const m of members) {
    if (!m.k) continue;
    if (valid && valid[m.i] === false) { missing.push(m.i); continue; }
    const c = cls[m.i];
    const x = c.signed * m.k;
    raw += x;
    const v = x * inv;
    sum += v;
    if (v > 0) pos += v; else neg += v;
    count++;
    if (c.ori === 'W') nW++; else nT++;
    if ((model.section.kind === 'round' ? planeClass(c.axis) : c.ori) === 'W') gW++; else gT++;
  }
  const own = new Set(members.map(m => m.i));
  const first = Math.min(...own), last = Math.max(...own);
  const skipped: number[] = [];
  for (let i = first + 1; i < last; i++) if (!own.has(i)) skipped.push(i);
  /* con un doblez intermedio sin medir no hay ángulo real que enseñar */
  const blind = !!valid && Array.from({ length: Math.max(0, last - first + 1) }).some((_, k) => valid[first + k] === false);
  const real = own.size && !blind
    ? relate(model, { leg: first, face: 'T+' }, { leg: last + 1, face: 'T+' }, sense) : null;
  /* Exacta = la rotación entre los dos tramos es un giro puro, de la suma, en el
     plano de la clase. Solo mirar la proyección no basta: una torsión deja
     `flat` igual y voltea la cara. `invert` es presentación y no cuenta. */
  let exact = false;
  if (real && count && !missing.length && !(gT && gW)) {
    const near = (a: number, b: number): boolean => Math.abs(wrap180(a - b)) <= EXACT_DEG;
    exact = near(real.twist, 0) && (gT
      ? near(real.flat, raw) && near(real.angle, Math.abs(wrap180(raw)))
      /* en la redonda `angle` es la dirección, no las normales de las caras T */
      : near(real.edge, raw) && near(real.angle, model.section.kind === 'round' ? Math.abs(wrap180(raw)) : 0));
  }
  return { sum, pos, neg, count, nT, nW, mixed: nT > 0 && nW > 0, missing, skipped, real, exact };
}

/** El número que enseña un par de caras; null si algún tramo no existe. */
export function pairValue(model: Model, pair: StudyPair, sense?: Sense): number | null {
  const r = relate(model, pair.a, pair.b, sense);
  return r.ok ? r[pair.show] : null;
}

/** Σ k · suma de cada sección. `unknown`: ids de sección que ya no existen. */
export function comboValue(
  model: Model, combo: StudyCombo, sections: StudySection[],
  valid?: boolean[] | null, sense?: Sense,
): ComboValue {
  let sum = 0;
  const missing = new Set<number>(), unknown: string[] = [];
  for (const t of combo.terms) {
    const sec = sections.find(s => s.id === t.sec);
    if (!sec) { unknown.push(t.sec); continue; }
    const v = sectionValue(model, sec, valid, sense);
    sum += t.k * v.sum;
    if (t.k) v.missing.forEach(i => missing.add(i));
  }
  return { sum, missing: [...missing].sort((a, b) => a - b), unknown };
}

/** null sin meta (o sin valor). Sin tolerancia solo está bien lo exacto. La
 *  resta es la llana: una suma de 370 no es lo mismo que una de 10. Con
 *  `angular` va por el lado corto: entre −179 y 179 hay 2° y no 358. */
export function judge(
  value: number | null, target: number | null, tol: number | null, angular = false,
): { dev: number; ok: boolean } | null {
  if (value === null || target === null || !Number.isFinite(value) || !Number.isFinite(target)) return null;
  const dev = angular ? wrap180(value - target) : value - target;
  return { dev, ok: Math.abs(dev) <= (tol ?? 0) + 1e-9 };
}

/* --------------------------------------------------------------- el estudio */
/** tope de cada lista del estudio, el mismo al abrir un archivo */
export const STUDY_MAX = 200;
const MAX_ITEMS = STUDY_MAX, MAX_NAME = 80, MAX_NOTES = 20000;
const FACES: FaceId[] = ['T+', 'T-', 'W+', 'W-', 'C0', 'C1'];
const SHOWS: PairShow[] = ['angle', 'inner', 'acute', 'flat', 'edge', 'twist', 'gap'];

export const STUDY_EMPTY = (): Study => ({
  sections: [], pairs: [], combos: [], plusFlat: 1, plusEdge: 1,
  order: { free: false, seq: [], group: 'none' }, pool: [], notes: '', tols: [],
});

type Raw = Record<string, unknown>;
const obj = (x: unknown): Raw => (x && typeof x === 'object' ? x : {}) as Raw;
const list = (x: unknown): Raw[] =>
  (Array.isArray(x) ? x.filter(v => v && typeof v === 'object').slice(0, MAX_ITEMS) : []) as Raw[];
const fin = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const tolOf = (x: unknown): number | null => { const v = fin(x); return v !== null && v >= 0 ? v : null; };
const text = (x: unknown, max = MAX_NAME): string => (typeof x === 'string' ? x.slice(0, max) : '');
const idx = (x: unknown, max: number): number | null =>
  (typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= max ? x : null);

/** Da ids únicos: conserva el que venga si sirve y no está repetido. */
function idMaker(prefix: string): (x: unknown) => string {
  const seen = new Set<string>();
  let k = 0;
  return x => {
    /* Solo caracteres que no pueden salirse de un atributo HTML. */
    let id = typeof x === 'string' && /^[\w-]{1,40}$/.test(x) ? x : '';
    while (!id || seen.has(id)) id = prefix + (++k);
    seen.add(id);
    return id;
  };
}

function planeRef(x: unknown, n: number, nRef: number): PlaneRef | null {
  const o = obj(x);
  const leg = idx(o.leg, n), face = o.face as FaceId;
  if (leg === null || !FACES.includes(face)) return null;
  if (face === 'C0' && leg !== 0) return null;
  /* la tapa final es la de la referencia, tenga los dobleces que tenga la otra */
  if (face === 'C1') return { leg: nRef, face };
  return { leg, face };
}

/** Sanea un JSON cualquiera para una barra de `nBends` dobleces. Los nombres y
 *  las notas NO salen escapados: quien los pinte usa `esc()`. `nRef`: los de la
 *  REFERENCIA, si `nBends` es el máximo entre varias variantes. */
export function normStudy(raw: unknown, nBends: number, nRef = nBends): Study {
  const o = obj(raw), n = Math.max(0, nBends | 0);
  const secId = idMaker('s'), pairId = idMaker('p'), comboId = idMaker('c'), readId = idMaker('r');
  const sections: StudySection[] = list(o.sections).map(s => {
    const seen = new Set<number>();
    const members: StudySection['members'] = [];
    for (const m of list(s.members)) {
      const i = idx(m.i, n - 1);
      if (i === null || seen.has(i)) continue;
      seen.add(i);
      members.push({ i, k: fin(m.k) ?? 1 });
    }
    return {
      id: secId(s.id), name: text(s.name), color: safeColor(s.color), members,
      invert: !!s.invert, target: fin(s.target), tol: tolOf(s.tol),
    };
  });
  const pairs: StudyPair[] = [];
  for (const p of list(o.pairs)) {
    const a = planeRef(p.a, n, nRef), b = planeRef(p.b, n, nRef);
    if (!a || !b) continue;
    pairs.push({
      id: pairId(p.id), name: text(p.name), a, b,
      show: SHOWS.includes(p.show as PairShow) ? p.show as PairShow : 'angle',
      target: fin(p.target), tol: tolOf(p.tol),
    });
  }
  const known = new Set(sections.map(s => s.id));
  const combos: StudyCombo[] = list(o.combos).map(c => ({
    id: comboId(c.id), name: text(c.name),
    terms: list(c.terms).filter(t => typeof t.sec === 'string' && known.has(t.sec))
      .map(t => ({ sec: t.sec as string, k: fin(t.k) ?? 1 })),
    target: fin(c.target), tol: tolOf(c.tol),
  }));
  const taken = new Set<number>();
  const pool: Reading[] = [];
  for (const r of list(o.pool)) {
    const val = fin(r.val);
    if (val === null) continue;
    let to = idx(r.to, n - 1);
    if (to !== null && taken.has(to)) to = null;
    if (to !== null) taken.add(to);
    pool.push({ id: readId(r.id), name: text(r.name), val, to });
  }
  return {
    sections, pairs, combos,
    plusFlat: o.plusFlat === -1 ? -1 : 1, plusEdge: o.plusEdge === -1 ? -1 : 1,
    order: normOrder(o.order, nRef), pool, notes: text(o.notes, MAX_NOTES),
    tols: (Array.isArray(o.tols) ? o.tols : []).slice(0, n).map(tolOf),
  };
}

export const studyIsEmpty = (s: Study): boolean =>
  !s.sections.length && !s.pairs.length && !s.combos.length && !s.pool.length && !s.notes && !s.tols.some(t => t !== null)
  && s.plusFlat === 1 && s.plusEdge === 1 && !s.order.free && s.order.group === 'none'
  && s.order.seq.every((v, i) => v === i);

/** Traslada el estudio tras insertar, borrar o reordenar dobleces.
 *  `map[iViejo] = iNuevo | null`; `nNew` = dobleces que quedan (hay que darlo si
 *  se AÑADE un doblez al final o si hay insertados tras el último superviviente).
 *
 *  Tramos (los planos viven en ellos):
 *    · el de entrada (0) y la cola (n) siguen siendo los extremos;
 *    · uno interior sigue al doblez que lo PRECEDE (tramo map[k−1]+1); si ese se
 *      borró, al que lo sigue (tramo map[k]); si no, al superviviente anterior;
 *    · si el reordenamiento deja a ese doblez de último —su tramo sería la cola,
 *      que no se mueve— el tramo ocupa el hueco que dejó el antiguo último. Así
 *      una permutación y su inversa devuelven lo mismo. */
export function studyRemap(s: Study, map: (number | null)[], nNew?: number): Study {
  const n = map.length;
  const n2 = Math.max(0, nNew ?? map.reduce<number>((m, v) => (v === null ? m : Math.max(m, v + 1)), 0));
  const to = (i: number): number | null => {
    const v = i >= 0 && i < n ? map[i] : null;
    return v !== null && v !== undefined && v >= 0 && v < n2 ? v : null;
  };
  const leg = (k: number): number => {
    if (k <= 0) return 0;
    if (k >= n) return n2;
    const left = to(k - 1);
    if (left !== null) {
      if (left + 1 < n2) return left + 1;
      const tailLeft = to(n - 1);
      return tailLeft !== null && tailLeft + 1 < n2 ? tailLeft + 1 : n2;
    }
    const right = to(k);
    if (right !== null) return right;
    for (let j = k - 2; j >= 0; j--) { const v = to(j); if (v !== null) return v + 1; }
    return 0;
  };
  const ref = (r: PlaneRef): PlaneRef =>
    ({ leg: r.face === 'C0' ? 0 : r.face === 'C1' ? n2 : leg(r.leg), face: r.face });
  /* Orden visual: se trasladan los que quedan y cada nuevo entra detrás del que
     le precede en la barra. */
  const seq: number[] = [];
  for (const i of s.order.seq) { const v = to(i); if (v !== null) seq.push(v); }
  const have = new Set(seq);
  for (let j = 0; s.order.seq.length && j < n2; j++) {
    if (have.has(j)) continue;
    seq.splice(j ? seq.indexOf(j - 1) + 1 : 0, 0, j);
    have.add(j);
  }
  return {
    ...s,
    sections: s.sections.map(x => ({
      ...x,
      members: x.members.flatMap(m => { const i = to(m.i); return i === null ? [] : [{ i, k: m.k }]; }),
    })),
    pairs: s.pairs.map(p => ({ ...p, a: ref(p.a), b: ref(p.b) })),
    combos: s.combos.map(c => ({ ...c, terms: c.terms.map(t => ({ ...t })) })),
    order: { ...s.order, seq },
    pool: s.pool.map(r => ({ ...r, to: r.to === null ? null : to(r.to) })),
    tols: s.tols.length ? Array.from({ length: n2 }, (_, j) => {
      const i = map.indexOf(j);
      return i >= 0 ? s.tols[i] ?? null : null;
    }) : [],
  };
}

export const SECTION_COLORS = ['#57C8D6', '#F2A93B', '#8BD450', '#E26D9B', '#9D8CF0', '#F0655A'];

/** Secciones que casi siempre se quieren: todo lo de plano, todo lo de canto y
 *  cada racha seguida del mismo tipo (≥ 2). Nombres neutros (sin idioma):
 *  'T', 'W', 'T B3–B6'. */
export function autoSections(model: Model): StudySection[] {
  const oris = orientations(model);
  const out: StudySection[] = [];
  const add = (id: string, name: string, rows: number[]): void => {
    if (!rows.length || out.some(s => s.members.length === rows.length
      && s.members.every((m, k) => m.i === rows[k]))) return;
    out.push({
      id, name, color: SECTION_COLORS[out.length % SECTION_COLORS.length],
      members: rows.map(i => ({ i, k: 1 })), invert: false, target: null, tol: null,
    });
  };
  for (const o of ['T', 'W'] as const) add('auto-' + o, o, oris.flatMap((v, i) => (v === o ? [i] : [])));
  for (let a = 0, b = 1; b <= oris.length; b++) {
    if (b < oris.length && oris[b] === oris[a]) continue;
    if (b - a >= 2) {
      add(`auto-run-${a + 1}`, `${oris[a]} B${a + 1}–B${b}`, [...Array(b - a)].map((_, k) => a + k));
    }
    a = b;
  }
  return out;
}
