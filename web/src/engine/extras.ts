/* =========================================================================
   LO QUE EL DOCUMENTO LLEVA ADEMÁS DE LA PIEZA — estudio, hojas, materiales
   propios, extremos, marcas sobre la barra y material en stock.

   Un solo sitio que dice cuándo algo está VACÍO y cómo se sanea. Todas las
   claves son opcionales y solo se escriben si tienen contenido: un documento
   que no use nada de esto sale idéntico al de antes —el deshacer compara
   texto— y por eso no sube SCHEMA. Añaden, no reinterpretan.
   ========================================================================= */
import type { Study } from './study.ts';
import { normStudy, studyIsEmpty } from './study.ts';
import type { Sheet } from './sheet.ts';
import { normSheets } from './sheet.ts';
import type { MatDef } from './materials.ts';
import { normMaterials } from './materials.ts';
import type { Ends, BarMark } from './barmarks.ts';
import { normEnds, normBarMarks } from './barmarks.ts';

/** Con qué barras de almacén se corta la pieza. mm, y `qty` en piezas. */
export type Stock = { barLen: number; kerf: number; clamp: number; qty: number };
export const STOCK_DEFAULT: Readonly<Stock> = Object.freeze({ barLen: 4000, kerf: 3, clamp: 0, qty: 1 });

export type Extras = {
  study: Study;
  sheets: Sheet[];
  /** materiales dados de alta por el usuario; los de ejemplo no se guardan */
  mats: MatDef[];
  ends: Ends;
  barMarks: BarMark[];
  stock: Stock;
};

const num = (v: unknown, lo: number, hi: number, d: number): number => {
  const x = typeof v === 'string' ? parseFloat(v) : v;
  return typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d;
};

export function normStock(raw: unknown): Stock {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    barLen: num(o.barLen, 1, 1e5, STOCK_DEFAULT.barLen),
    kerf: num(o.kerf, 0, 100, STOCK_DEFAULT.kerf),
    clamp: num(o.clamp, 0, 1e4, STOCK_DEFAULT.clamp),
    qty: Math.round(num(o.qty, 1, 1e6, STOCK_DEFAULT.qty)),
  };
}

/** Lo que llegue de un archivo, saneado. `nBends`: los dobleces de la barra más
 *  larga del documento, para no tirar una sección que usa otra variante. */
export function normExtras(raw: unknown, nBends: number, nRef = nBends): Extras {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    study: normStudy(o.study, nBends, nRef),
    sheets: normSheets(o.sheets),
    mats: normMaterials(o.mats),
    ends: normEnds(o.ends),
    barMarks: normBarMarks(o.barMarks),
    stock: normStock(o.stock),
  };
}

const plainEnds = (e: Ends): boolean =>
  [e.a, e.b].every(x => x.kind === 'square' && !x.aFlat && !x.aEdge && !x.note);

/** Las claves en orden, a cualquier profundidad. El deshacer compara TEXTO: un
 *  objeto editado a mano y el mismo recién leído traen las claves en otro orden,
 *  y eso apilaría un paso fantasma que borra el «rehacer». */
const canon = <V>(x: V): V => {
  if (Array.isArray(x)) return x.map(canon) as V;
  if (!x || typeof x !== 'object') return x;
  const o = x as Record<string, unknown>, r: Record<string, unknown> = {};
  for (const k of Object.keys(o).sort()) if (o[k] !== undefined) r[k] = canon(o[k]);
  return r as V;
};

/** Lo que se escribe: solo las claves con contenido. No se sanea aquí —lo que
 *  hay en ST ya lo está— porque el deshacer llama a esto en cada clic. */
export function extrasOut(x: Partial<Extras>): Partial<Extras> {
  const out: Partial<Extras> = {};
  if (x.study && !studyIsEmpty(x.study)) {
    /* el orden de la barra se escribe vacío: al abrir se rellena 0…n−1 */
    const o = x.study.order;
    out.study = o.seq.every((v, i) => v === i) ? { ...x.study, order: { ...o, seq: [] } } : x.study;
  }
  if (x.sheets?.length) out.sheets = x.sheets;
  if (x.mats?.length) out.mats = x.mats;
  if (x.ends && !plainEnds(x.ends)) out.ends = x.ends;
  if (x.barMarks?.length) out.barMarks = x.barMarks;
  const s = x.stock;
  if (s && (s.barLen !== STOCK_DEFAULT.barLen || s.kerf !== STOCK_DEFAULT.kerf
            || s.clamp !== STOCK_DEFAULT.clamp || s.qty !== STOCK_DEFAULT.qty)) out.stock = s;
  return canon(out);
}

/** Cómo estaba puesta la vista: qué se colorea, qué capas hay y qué par se
 *  compara. Es de PANTALLA: viaja en `ui`, no entra en el deshacer. */
export type ViewPrefs = {
  cmode: 'solid' | 'dev' | 'map';
  cmp: 'design' | 'bow';
  exag: number;
  datum: string;
  /** encendido de cada capa por su clave */
  layers: Record<string, boolean>;
  prox: { on: boolean; a: string; b: string; axis: string };
};

/** Devuelve solo lo que se entiende; `null` si no hay nada que aplicar. */
export function normView(raw: unknown): Partial<ViewPrefs> | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>, out: Partial<ViewPrefs> = {};
  if (o.cmode === 'solid' || o.cmode === 'dev' || o.cmode === 'map') out.cmode = o.cmode;
  if (o.cmp === 'design' || o.cmp === 'bow') out.cmp = o.cmp;
  if (typeof o.exag === 'number' && Number.isFinite(o.exag)) out.exag = Math.min(200, Math.max(0, o.exag));
  if (typeof o.datum === 'string') out.datum = o.datum;
  if (o.layers && typeof o.layers === 'object') {
    out.layers = Object.fromEntries(Object.entries(o.layers as Record<string, unknown>)
      .filter(([, v]) => typeof v === 'boolean')) as Record<string, boolean>;
  }
  if (o.prox && typeof o.prox === 'object') {
    const p = o.prox as Record<string, unknown>;
    out.prox = { on: p.on === true, a: typeof p.a === 'string' ? p.a : '',
                 b: typeof p.b === 'string' ? p.b : '', axis: typeof p.axis === 'string' ? p.axis : 'mag' };
  }
  return Object.keys(out).length ? out : null;
}
