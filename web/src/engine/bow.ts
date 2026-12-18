/* =========================================================================
   PANDEO DEL MATERIAL — la barra llega curva ANTES de doblar.

   Es un defecto del LOTE, no una compensación. Por eso:
     · no toca la variante {base, deltas, tailDelta} ni el tablero;
     · se liga a una variante por perfil (`BowState.link`) y se enciende o
       apaga con un interruptor general (`on`);
     · lo que produce es una SEGUNDA trayectoria —la pieza que saldría con ese
       material— para compararla contra la de diseño, nunca para sustituirla.

   La máquina no endereza nada (dato del taller, 2026-12-18): el pandeo
   sobrevive entero en las rectas. En los arcos de doblez manda el herramental.

   La flecha se pide «más o menos con regla»: `spread` (± %) da la banda
   min–max de todo lo que aquí se calcula. Ver engine/bowcurve.ts para la
   convención de signos.
   ========================================================================= */
import { Vector3 } from 'three';
import type { Model, PathSample, BowItem, BowProfile, BowState, BowDir, BowShape } from '../types.ts';
import { buildPath, bendStations, developedLength, PATH_SEG } from './kinematics.ts';
import { bowCurv, BOW_STEP } from './bowcurve.ts';

export const BOW_DIRS: BowDir[] = ['T', 'W'];
export const BOW_SHAPES: BowShape[] = ['arc', 's', 'bump'];
/** ± % de incertidumbre con que nace un perfil: la regla es aproximada */
export const BOW_SPREAD_DEFAULT = 30;

export const bowStateDefault = (): BowState => ({ on: true, profiles: [], link: {} });

export const newBowItem = (o: Partial<BowItem> = {}): BowItem =>
  normBowItem({ dir: 'T', shape: 'arc', at: 0, len: 1000, dev: 1, ...o });

const num = (v: unknown, lo: number, hi: number, def: number): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v));
  return isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def;
};

/** Sanea un pandeo: nunca lanza. `len` 0 = hasta el final de la barra. */
export function normBowItem(raw: unknown): BowItem {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const len = num(r.len, 0, 1e5, 0);
  const lim = len > 0 ? len / 4 : 1e4;
  return {
    dir: r.dir === 'W' ? 'W' : 'T',
    shape: BOW_SHAPES.includes(r.shape as BowShape) ? r.shape as BowShape : 'arc',
    at: num(r.at, 0, 1e5, 0),
    len: len > 0 && len < 1 ? 1 : len,
    dev: num(r.dev, -lim, lim, 0),
  };
}

export function normBowProfile(raw: unknown, i = 0): BowProfile {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const id = typeof r.id === 'string' && r.id ? r.id : `b${i + 1}`;
  return {
    id,
    name: typeof r.name === 'string' && r.name.trim() ? r.name.trim() : `Lote ${i + 1}`,
    spread: num(r.spread, 0, 100, BOW_SPREAD_DEFAULT),
    items: Array.isArray(r.items) ? r.items.map(normBowItem) : [],
  };
}

/** Sanea el pandeo del documento. Ids repetidos se renumeran; un enlace a un
 *  perfil que no existe se descarta. */
export function normBow(raw: unknown): BowState {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const seen = new Set<string>();
  const profiles = (Array.isArray(r.profiles) ? r.profiles : []).map((p, i) => {
    const q = normBowProfile(p, i);
    if (seen.has(q.id)) q.id = nextBowId([...seen]);
    seen.add(q.id);
    return q;
  });
  const link: Record<string, string> = {};
  const lr = (r.link && typeof r.link === 'object' ? r.link : {}) as Record<string, unknown>;
  for (const [vid, pid] of Object.entries(lr))
    if (typeof pid === 'string' && seen.has(pid)) link[vid] = pid;
  return { on: r.on === undefined ? true : !!r.on, profiles, link };
}

/** Lo que se escribe en el JSON: nada si no hay perfiles, para que un documento
 *  sin pandeo salga idéntico al de antes y el deshacer no se entere. */
export function bowOut(b: BowState | undefined): { bow?: BowState } {
  const q = normBow(b);
  return q.profiles.length ? { bow: q } : {};
}

export function nextBowId(ids: string[]): string {
  let n = 1;
  while (ids.includes(`b${n}`)) n++;
  return `b${n}`;
}

/** El perfil ligado a una variante, si el pandeo está encendido. */
export function bowProfileOf(st: BowState, vid: string | null | undefined): BowProfile | null {
  if (!st.on || !vid) return null;
  const pid = st.link[vid];
  return (pid && st.profiles.find(p => p.id === pid)) || null;
}

/** Los pandeos con la flecha escalada por `f` (1 = tecleada; 1 ± spread/100 =
 *  los bordes de la banda). Sin pandeos con flecha, null. */
export function bowItemsOf(p: BowProfile | null | undefined, f = 1): BowItem[] | null {
  if (!p) return null;
  const xs = p.items.filter(it => +it.dev).map(it => ({ ...it, dev: it.dev * f }));
  return xs.length ? xs : null;
}

/* --------------------------------------------------------- barra recta */

/** Forma de la barra RECTA de largo `length` con sus pandeos, para las dos
 *  vistas del menú. Planos desacoplados (lo son a flechas de taller).
 *  Por muestra: `t`/`w` = desvío en mm contra la tangente del cabo inicial;
 *  `tc`/`wc` = contra la cuerda entre los dos cabos (lo que ve una regla
 *  apoyada en los extremos). */
export function bowRaw(items: BowItem[], length: number, f = 1, step = BOW_STEP):
  { s: number[]; t: number[]; w: number[]; tc: number[]; wc: number[] } {
  const L = Math.max(0, length);
  const n = Math.max(2, Math.ceil(L / step));
  const s: number[] = [0], t: number[] = [0], w: number[] = [0];
  let aT = 0, aW = 0, x = 0, y = 0, z = 0;
  const ds = L / n;
  for (let i = 0; i < n; i++) {
    const [kT, kW] = bowCurv(items, (i + 0.5) * ds, L, f);
    /* punto medio: media rotación, avance, media rotación */
    aT += kT * ds / 2; aW += kW * ds / 2;
    x += ds * Math.cos(aT) * Math.cos(aW); y += ds * Math.sin(aT); z += ds * Math.sin(aW);
    aT += kT * ds / 2; aW += kW * ds / 2;
    s.push((i + 1) * ds); t.push(y); w.push(z);
  }
  void x;
  const yt = t[n], zt = w[n];
  const tc = t.map((v, i) => v - yt * s[i] / (L || 1));
  const wc = w.map((v, i) => v - zt * s[i] / (L || 1));
  return { s, t, w, tc, wc };
}

/** Flecha máxima contra la cuerda de la barra entera, por dirección (mm, con
 *  signo del lado de la panza). El número que el operador comprobaría. */
export function bowSagOf(items: BowItem[], length: number, f = 1): { T: number; W: number } {
  const r = bowRaw(items, length, f);
  const pick = (a: number[]) => a.reduce((m, v) => Math.abs(v) > Math.abs(m) ? v : m, 0);
  return { T: pick(r.tc), W: pick(r.wc) };
}

/* -------------------------------------------------------- pieza doblada */

/** Punto de una trayectoria en la abscisa `s`, interpolado. */
export function pathAt(S: PathSample[], s: number): Vector3 {
  if (!S.length) return new Vector3();
  if (s <= S[0].s) return S[0].p.clone();
  let lo = 0, hi = S.length - 1;
  if (s >= S[hi].s) return S[hi].p.clone();
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m].s <= s) lo = m; else hi = m; }
  const a = S[lo], b = S[hi], u = b.s > a.s ? (s - a.s) / (b.s - a.s) : 0;
  return a.p.clone().lerp(b.p, u);
}

export type BowDelta = { s: number; d: Vector3; mag: number };
export type BowEffect = {
  /** por doblez: el centro del arco, desplazado */
  bends: BowDelta[];
  /** el cabo final */
  tip: BowDelta;
  /** el mayor desplazamiento de los anteriores, mm */
  max: number;
};

/** Cuánto se mueve cada doblez y la punta cuando el material trae `items`.
 *  En el marco del MODELO (cabo inicial en el origen, eje x de la barra), mm.
 *  La pieza de diseño es la referencia: Δ = con pandeo − sin pandeo. */
export function bowEffect(model: Model, items: BowItem[] | null): BowEffect {
  const nom = buildPath(model, PATH_SEG).samples;
  const bw = items && items.length ? buildPath(model, PATH_SEG, items).samples : nom;
  const at = (s: number): BowDelta => {
    const d = pathAt(bw, s).sub(pathAt(nom, s));
    return { s, d, mag: d.length() };
  };
  const bends = bendStations(model).map(at);
  const tip = at(developedLength(model));
  const max = Math.max(tip.mag, ...bends.map(b => b.mag));
  return { bends, tip, max };
}

/** La banda: el efecto con la flecha baja, tecleada y alta (1 ∓ spread). */
export function bowBand(model: Model, p: BowProfile | null):
  { lo: BowEffect; mid: BowEffect; hi: BowEffect } | null {
  if (!bowItemsOf(p)) return null;
  const k = (p!.spread || 0) / 100;
  return {
    lo: bowEffect(model, bowItemsOf(p, 1 - k)),
    mid: bowEffect(model, bowItemsOf(p, 1)),
    hi: bowEffect(model, bowItemsOf(p, 1 + k)),
  };
}
