/* =========================================================================
   ESTUDIO — lo que comparten sus pestañas: qué BARRAS hay para medir con las
   mismas definiciones, y cómo sigue el estudio a la pieza cuando se le añade o
   se le quita un doblez.

   Las definiciones (secciones, pares de caras, orden, lecturas sueltas) viven
   en `ST.ext.study` y son UNA por documento: se numeran con los dobleces de la
   REFERENCIA, igual que el plano. Lo que es de pantalla —qué sección está
   elegida, qué cara se va a tocar en el 3D— va en `studyUI`: ni al JSON ni al
   deshacer.
   ========================================================================= */
import * as E from './engine.ts';
import type { FaceId, PairShow, PlaneRef, Sense, Study } from './engine.ts';
import { T } from './i18n.ts';
import type { Dataset, Model, Variant } from './types.ts';
import { ST, V, REF, activeDataset, angleRecModel, designOf } from './state.ts';

export type BarKind = 'design' | 'board' | 'meas' | 'comp';
/** Una barra que se puede medir con las definiciones del estudio. */
export type Bar = {
  /** 'd:v1' diseño · 'b:v1' tablero (diseño + Δ) · 'm:ds1' pieza medida ·
   *  'c:ds1' el tablero compensado que pide el reporte de esa pieza */
  key: string; kind: BarKind; name: string; color: string;
  /** la forma RECTA entre dobleces: la del dato, sin pandeo ni amarre */
  model: Model;
  /** false = ese doblez no se midió; null = todos valen */
  valid: boolean[] | null;
  /** el diseño contra el que se compara */
  design: Model;
};

/** ¿Los valores del modelo dicen otra cosa que su diseño? Por un Δ, o porque los
 *  ángulos escritos en Modelar no son los del plano: ahí el plano manda en el
 *  diseño, y sin esta segunda barra lo escrito no se podría medir. */
export function ownValues(v: Variant): boolean {
  if (v.tailDelta || (v.deltas || []).some(d => Object.values(d).some(x => typeof x === 'number' && x !== 0))) return true;
  const plan = E.planModel(v.base, ST.plan).bends;
  return v.base.bends.some((b, i) => Math.abs(b.angle - plan[i].angle) > 1e-6);
}

/** Qué dobleces de una pieza medida son dato. En una nube, todos. */
export function validOf(ds: Dataset): boolean[] | null {
  if (ds.method !== 'angles') return null;
  const r = ds.reported || [];
  return ds.model.bends.map((_, i) => typeof r[i] === 'number');
}

export function barOfVariant(v: Variant, board = false): Bar {
  return { key: (board ? 'b:' : 'd:') + v.id, kind: board ? 'board' : 'design', name: v.name, color: v.color,
           model: board ? E.straightModel(E.effectiveModel(v)) : E.planModel(v.base, ST.plan), valid: null, design: v.base };
}
/** Todas las barras del documento: el diseño de cada modelo, su tablero si
 *  dice otra cosa (`ownValues`), y las piezas medidas. La activa va primero. */
export function studyBars(): Bar[] {
  const act = V(), out: Bar[] = [];
  for (const v of [act, ...ST.variants.filter(x => x !== act)]) {
    out.push(barOfVariant(v));
    if (ownValues(v)) out.push(barOfVariant(v, true));
  }
  for (const ds of ST.datasets) {
    out.push({ key: 'm:' + ds.id, kind: 'meas', name: ds.name, color: ds.color,
               model: ds.model, valid: validOf(ds), design: act.base });
    const rec = angleRecModel(ds);
    if (rec) {
      out.push({ key: 'c:' + ds.id, kind: 'comp', name: ds.name, color: ds.color,
                 model: E.straightModel(rec), valid: null, design: act.base });
    }
  }
  return out;
}
/** Las definiciones se numeran con la REFERENCIA. Una barra con otra cantidad de
 *  dobleces no tiene por qué llamar B3 al mismo: no se le da ninguna cifra. */
export const fits = (b: Bar): boolean => b.model.bends.length === REF().base.bends.length;
/** `valid` para medir con las definiciones: todo falta si la barra no casa. */
export const validIn = (b: Bar): boolean[] | null => (fits(b) ? b.valid : b.model.bends.map(() => false));

/** La suma de una sección en una barra; null si falta algún miembro (sin medir,
 *  o que la barra no tiene). */
export function sectionIn(b: Bar, sec: E.StudySection): { v: number | null; missing: number[] } {
  const r = E.sectionValue(b.model, sec, validIn(b), sense());
  const out = sec.members.filter(m => m.k && m.i >= b.model.bends.length).map(m => m.i);
  const missing = [...r.missing, ...out];
  return { v: missing.length || !sec.members.length ? null : r.sum, missing };
}

export const study = (): Study => ST.ext.study;
export const sense = (): Sense => ({ plusFlat: ST.ext.study.plusFlat, plusEdge: ST.ext.study.plusEdge });

/** El nombre de un doblez para el estudio: el del plano, o B{i+1}. */
export const bendName = (i: number): string => ST.plan.names[i] || `B${i + 1}`;

/** Un id nuevo que no esté en la lista: 's3', 'p1', … */
export function freeId(prefix: string, used: { id: string }[]): string {
  let k = 1;
  while (used.some(x => x.id === prefix + k)) k++;
  return prefix + k;
}

/** La pieza cambió de dobleces: `map[iViejo] = iNuevo | null`. Llamar ANTES de
 *  `syncModel()`, que recorta el plano al largo nuevo por el final. Solo si la
 *  variante editada es la REFERENCIA: las definiciones se numeran con ella, y
 *  quitar un doblez en una copia de trabajo no puede correr las de todas. */
export function bendsMoved(v: Variant, map: (number | null)[], nNew: number): void {
  if (v !== REF()) return;
  ST.ext.study = E.studyRemap(ST.ext.study, map, nNew);
  const old = E.normPlan(ST.plan);
  const names = Array<string>(nNew).fill(''), nominal = Array<number | null>(nNew).fill(null);
  map.forEach((to, i) => {
    if (to === null || to >= nNew) return;
    names[to] = old.names[i] || '';
    nominal[to] = old.nominal[i] ?? null;
  });
  ST.plan = { names, nominal };
}
/** El mapa de quitar el doblez `i` de `n`, y el de meter uno en la posición `i`. */
export const mapDel = (n: number, i: number): (number | null)[] =>
  Array.from({ length: n }, (_, k) => (k === i ? null : k > i ? k - 1 : k));
export const mapIns = (n: number, i: number): (number | null)[] =>
  Array.from({ length: n }, (_, k) => (k >= i ? k + 1 : k));

/** Borrador de pantalla del estudio. */
export const studyUI: {
  /** sección elegida (la que se resalta en el 3D) */
  sec: string;
  /** par de caras elegido */
  pair: string;
  /** qué cara se está esperando que se toque en el 3D */
  pick: 'a' | 'b' | null;
  /** la cara bajo el cursor o recién tocada */
  hover: PlaneRef | null;
  /** barra elegida en «Cifras de»; '' = sin elegir (ver `shownBar`) */
  bar: string;
  /** las dos caras que se están midiendo: A es la referencia */
  a: PlaneRef | null; b: PlaneRef | null;
  /** a cuál va el próximo toque sin armar */
  next: 'a' | 'b';
  /** lo tecleado para el par que todavía no se guarda (o el que se está viendo) */
  show: PairShow; name: string; target: string; tol: string;
  /** el rango tecleado por sección, para no perderlo si no se entendió */
  range: Record<string, string>;
} = { sec: '', pair: '', pick: null, hover: null, bar: '', a: null, b: null, next: 'a',
      show: 'angle', name: '', target: '', tol: '', range: {} };

/** La barra cuyas cifras se enseñan arriba y en el 3D: la elegida; sin elegir, la
 *  pieza MEDIDA activa —quien tiene un reporte estudia lo que salió, no el
 *  dibujo— y solo si no hay ninguna que case, el diseño. */
export function shownBar(): Bar {
  const ds = activeDataset(), bars = studyBars();
  const meas = ds && bars.find(b => b.key === 'm:' + ds.id);
  return bars.find(b => b.key === studyUI.bar) || (meas && fits(meas) ? meas : bars[0]);
}

/** Las tres formas de la barra que se mira: lo que pide el plano, lo que salió y
 *  lo que hay que mandar a máquina. Lo compensado sale del reporte de la pieza;
 *  si se mira un modelo, o la pieza no es por ángulos, de los valores del modelo. */
export function trioOf(b: Bar): { design: Bar; real: Bar | null; comp: Bar | null } {
  const bars = studyBars(), id = b.key.slice(2), act = activeDataset();
  const get = (key: string): Bar | null => bars.find(x => x.key === key) || null;
  const model = b.kind === 'design' || b.kind === 'board';
  const ds = model ? act : ST.datasets.find(d => d.id === id) || null;
  const meas = ds && get('m:' + ds.id), rec = ds && get('c:' + ds.id);
  const own = get('b:' + (model ? id : V().id));
  const base = ds && !model ? designOf(ds) : undefined;
  const design = get('d:' + (model ? id : V().id)) || bars[0];
  return {
    design: base ? { ...design, model: E.planModel(base, ST.plan) } : design,
    real: meas && fits(meas) ? meas : null,
    comp: (model ? own || rec : rec || own),
  };
}

/** «T3»: el tramo recto número 3 (1 = entrada). */
export const legShort = (leg: number): string => `${T('fac_leg')}${leg + 1}`;
const FACE_KEY: Record<FaceId, Parameters<typeof T>[0]> = {
  'T+': 'fac_fTp', 'T-': 'fac_fTm', 'W+': 'fac_fWp', 'W-': 'fac_fWm', C0: 'fac_fC0', C1: 'fac_fC1',
};
export const faceName = (f: FaceId): string => T(FACE_KEY[f]);
/** «T3 ancho +»; en la redonda los costados no tienen nombre. */
export const refName = (r: PlaneRef, round = false): string =>
  (round && r.face[0] !== 'C' ? legShort(r.leg) : `${legShort(r.leg)} ${faceName(r.face)}`);
export type { FaceId };

/** La relación de dos caras en una barra; `missing` = dobleces entre ellas que
 *  la pieza no tiene medidos, y entonces no hay cifra. */
export function relIn(bar: Bar, a: E.PlaneRef, b: E.PlaneRef): { r: E.Relation | null; missing: number[] } {
  const lo = Math.min(a.leg, b.leg), hi = Math.max(a.leg, b.leg);
  const missing: number[] = [];
  for (let i = lo; i < hi; i++) {
    if (i >= bar.model.bends.length || (bar.valid && bar.valid[i] === false)) missing.push(i);
  }
  const r = E.relate(bar.model, a, b, sense());
  return { r: r.ok && !missing.length && fits(bar) ? r : null, missing };
}
