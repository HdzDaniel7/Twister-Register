/* =========================================================================
   HOJA DE CÁLCULO — borrador de pantalla y el puente con la barra.

   Lo guardable son las hojas (`ST.ext.sheets`). Aquí va lo que no se guarda ni
   se deshace —qué celda está elegida, qué se está tecleando— y el `Resolver`:
   las funciones con las que una fórmula lee la pieza. Lo calculado no se
   guarda: se recalcula una vez por edición o repintado, y solo con la pestaña
   abierta.
   ========================================================================= */
import * as E from './engine.ts';
import type { CellValue, Resolver, Sheet } from './engine.ts';
import { ST, activeDataset, designOf } from './state.ts';
import { studyBars, sectionIn, relIn } from './studystate.ts';
import type { Bar } from './studystate.ts';
import { LANG } from './i18n.ts';

export type Pos = { c: number; r: number };
export type Edit = {
  sheet: string; c: number; r: number; text: string;
  /** 'enter' = se empezó escribiendo: las flechas confirman o señalan */
  mode: 'enter' | 'edit';
  where: 'cell' | 'bar';
  /** referencia que se está señalando: su sitio en el texto y sus esquinas */
  point: { s: number; e: number; a: Pos; b: Pos } | null;
};

export const shUI: {
  sheet: string;
  act: Pos; end: Pos;
  edit: Edit | null;
  /** el teclado estaba en la hoja: se le devuelve tras repintar */
  focused: boolean;
  touch: boolean;
  /** con el dedo: el próximo toque extiende la selección */
  extend: boolean;
  msg: string;
  confirmDel: boolean;
  renaming: string;
  insert: boolean;
  ins: { fn: string; bend: number; bar: string; sec: string; pair: string };
  scroll: Record<string, { x: number; y: number }>;
} = {
  sheet: '', act: { c: 0, r: 0 }, end: { c: 0, r: 0 }, edit: null, focused: false, touch: false,
  extend: false, msg: '', confirmDel: false, renaming: '', insert: false,
  ins: { fn: 'INTERNO', bend: 1, bar: '', sec: '', pair: '' }, scroll: {},
};

export const sheets = (): Sheet[] => ST.ext.sheets;
/** La hoja a la vista; si la elegida ya no existe (deshacer, abrir), la primera. */
export function curSheet(): Sheet | null {
  const all = sheets();
  const s = all.find(x => x.id === shUI.sheet) || all[0] || null;
  if (s && s.id !== shUI.sheet) {
    shUI.sheet = s.id;
    shUI.act = { c: 0, r: 0 };
    shUI.end = { c: 0, r: 0 };
    shUI.edit = null;
  }
  return s;
}

export const decComma = (): boolean => LANG.cur !== 'en';

/* ------------------------------------------------------------- la barra --- */

/** Las funciones propias, para la ayuda y el autocompletado. */
export const BAR_FUNCS: { name: string; args: string }[] = [
  { name: 'INTERNO', args: 'i;barra' }, { name: 'DISENO', args: 'i;barra' }, { name: 'DOBLEZ', args: 'i;barra' },
  { name: 'MEDIDO', args: 'i;barra' }, { name: 'DESV', args: 'i;barra' },
  { name: 'AVANCE', args: 'i;barra' }, { name: 'RODADO', args: 'i;barra' },
  { name: 'RADIO', args: 'i;barra' }, { name: 'DOBLECES', args: 'barra' },
  { name: 'LARGO', args: 'barra' }, { name: 'PESO', args: 'barra' },
  { name: 'TOLANG', args: '' }, { name: 'SECCION', args: 'nombre;barra' },
  { name: 'PAR', args: 'nombre;barra' },
];

const norm = (s: string): string =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** El nombre con el que una fórmula cita una barra. El tablero se llama como su
 *  diseño: lleva ' Δ' para distinguirlo. Lo compensado por
 *  el reporte de una pieza, ' · comp'. */
export const barLabel = (b: Bar): string => (b.kind === 'board' ? b.name + ' Δ' : b.kind === 'comp' ? b.name + ' · comp' : b.name);

const ND: CellValue = { v: null, err: '#N/D' };
const NOREF: CellValue = { v: null, err: '#REF!' };

export function makeResolver(): Resolver {
  const bars = studyBars();
  const refs = new Map<string, number[]>(), ints = new Map<string, number[]>();

  /** undefined = nombre vacío; null = no hay ninguna así */
  const named = (x: CellValue | undefined): Bar | null | undefined => {
    const t = x && x.v !== null ? norm(String(x.v)) : '';
    if (!t) return undefined;
    return bars.find(b => norm(barLabel(b)) === t) || null;
  };
  const internals = (b: Bar): number[] => {
    let v = ints.get(b.key);
    if (!v) {
      /* el plano tecleado manda sobre la base del diseño; una pieza medida y el
         tablero se leen tal cual */
      v = E.internalAngles(b.kind === 'design' ? E.planModel(b.model, ST.plan) : b.model);
      ints.set(b.key, v);
    }
    return v;
  };
  /** El diseño contra el que se compara una pieza: el plano sobre la base con la
   *  que se dobló. */
  const reference = (b: Bar): number[] => {
    let v = refs.get(b.key);
    if (!v) {
      const ds = ST.datasets.find(d => 'm:' + d.id === b.key);
      v = E.internalAngles(E.planModel((ds && designOf(ds)) || b.design, ST.plan));
      refs.set(b.key, v);
    }
    return v;
  };
  const measured = (x: CellValue | undefined): Bar | CellValue => {
    const n = named(x);
    if (n === null) return NOREF;
    if (n) return n.kind === 'meas' ? n : ND;
    const ds = activeDataset();
    return (ds && bars.find(b => b.key === 'm:' + ds.id)) || ND;
  };
  /** número de doblez (1…) o su nombre → índice base 0, o −1 */
  const bendIx = (x: CellValue | undefined, len: number): number => {
    if (!x || x.v === null) return -1;
    let i = typeof x.v === 'number' ? x.v - 1 : -1;
    if (typeof x.v === 'string') {
      const t = norm(x.v);
      i = ST.plan.names.findIndex(n => norm(n || '') === t);
      if (i < 0 && /^\d+$/.test(t)) i = +t - 1;
    }
    return Number.isInteger(i) && i >= 0 && i < len ? i : -1;
  };
  const num = (v: number | null | undefined): CellValue =>
    (typeof v === 'number' && isFinite(v) ? { v: +v.toFixed(9) } : ND);
  const isBar = (x: Bar | CellValue): x is Bar => 'model' in x;

  return (name, args) => {
    const arg = (i: number): CellValue | undefined => args[i];
    switch (name) {
      /* el diseño de esa barra: en una pieza medida, contra el que se compara */
      case 'DISENO': {
        const n = named(arg(1));
        if (n === null) return NOREF;
        const b = n || bars[0];
        if (!b) return ND;
        const i = bendIx(arg(0), b.model.bends.length);
        return i < 0 ? NOREF : num(reference(b)[i]);
      }
      case 'INTERNO': case 'DOBLEZ': case 'AVANCE': case 'RODADO': case 'RADIO': {
        const n = named(arg(1));
        if (n === null) return NOREF;
        const b = n || bars[0];
        if (!b) return ND;
        const i = bendIx(arg(0), b.model.bends.length);
        if (i < 0) return NOREF;
        if (b.valid && b.valid[i] === false) return ND;
        const bend = b.model.bends[i];
        return num(name === 'INTERNO' ? internals(b)[i] : name === 'DOBLEZ' ? bend.angle
          : name === 'AVANCE' ? bend.feed : name === 'RODADO' ? bend.rot : bend.radius);
      }
      case 'MEDIDO': case 'DESV': {
        const b = measured(arg(1));
        if (!isBar(b)) return b;
        const i = bendIx(arg(0), b.model.bends.length);
        if (i < 0) return NOREF;
        if (b.valid && b.valid[i] === false) return ND;
        if (name === 'MEDIDO') return num(internals(b)[i]);
        /* medido − diseño en interno: + = más abierto. Al revés que AngleRow.dev */
        const ref = reference(b)[i];
        return ref === undefined ? ND : num(internals(b)[i] - ref);
      }
      case 'DOBLECES': case 'LARGO': case 'PESO': {
        const n = named(arg(0));
        if (n === null) return NOREF;
        const b = n || bars[0];
        if (!b) return ND;
        if (name === 'DOBLECES') return num(b.model.bends.length);
        /* la de corte, como en Sección y en Material: con la fibra neutra fuera
           del centro no es la desarrollada */
        const len = E.cutLength(b.model);
        if (name === 'LARGO') return num(len);
        return (ST.mat.rho || 0) > 0 ? num(E.sectionProps(b.model.section, ST.mat, len).mass) : ND;
      }
      case 'TOLANG': return num(bars[0]?.design.tol.angle);
      case 'SECCION': case 'PAR': {
        const what = arg(0) && arg(0)!.v !== null ? norm(String(arg(0)!.v)) : '';
        const n = named(arg(1));
        const b = n || bars[0];
        if (n === null || !b) return NOREF;
        if (name === 'SECCION') {
          const sec = ST.ext.study.sections.find(s => norm(s.name) === what);
          if (!sec) return NOREF;
          /* una suma con dobleces sin medir, o que la barra no tiene, no es la
             de la sección */
          return num(sectionIn(b, sec).v);
        }
        const pair = ST.ext.study.pairs.find(p => norm(p.name) === what);
        if (!pair) return NOREF;
        const rel = relIn(b, pair.a, pair.b).r;   // null si falta medir algo entre las dos
        return rel ? num(rel[pair.show]) : ND;
      }
    }
    return undefined;
  };
}

/* --------------------------------------------------------------- valores --- */

let cache = new Map<string, Map<string, CellValue>>();
export function recalc(): void {
  cache = E.evalSheets(sheets(), makeResolver());
}
export const valuesOf = (id: string): Map<string, CellValue> => cache.get(id) || new Map();
