/* =========================================================================
   MATERIALES DE EJEMPLO — catálogo orientativo, NO el material del taller.

   El taller todavía no ha especificado aleación. Todo lo de esta lista son
   valores TÍPICOS de manual a 20 °C, redondeados: sirven para estimar masa,
   momentos y recuperación, no para aceptar una pieza. Lo que se quiera
   afirmar de una colada concreta sale de su certificado.

   6061-T6 lleva E y límite de `MAT_DEFAULT` (69 000 / 240 MPa, el mínimo de
   norma, no los 276 típicos) para que el material con el que arranca el
   programa se reconozca como 6061-T6 y no como «personalizado».
   ========================================================================= */
import type { Mat } from '../types.ts';
import { normMat, MAT_DEFAULT } from './pins.ts';

export type MatGroup = 'al' | 'steel' | 'stainless' | 'copper' | 'brass' | 'ti' | 'other';

export type MatDef = {
  id: string;
  name: string;
  group: MatGroup;
  /** módulo elástico, MPa */
  E: number;
  /** límite elástico, MPa */
  yield: number;
  /** resistencia última, MPa */
  uts: number;
  /** alargamiento a rotura, % */
  elong: number;
  /** densidad, kg/m³ */
  rho: number;
  /** coeficiente de Poisson */
  nu: number;
  /** dilatación térmica, 1e-6/K */
  alpha: number;
  /** conductividad eléctrica, % IACS. Falta = sin dato */
  iacs?: number;
  /** definido por el usuario (no es de fábrica) */
  user?: boolean;
};

export const MAT_GROUPS: readonly MatGroup[] = ['al', 'steel', 'stainless', 'copper', 'brass', 'ti', 'other'];

export const MAT_USER_MAX = 100;

const def = (id: string, name: string, group: MatGroup, E: number, y: number, uts: number,
             elong: number, rho: number, nu: number, alpha: number, iacs?: number): Readonly<MatDef> =>
  Object.freeze({ id, name, group, E, yield: y, uts, elong, rho, nu, alpha,
                  ...(iacs === undefined ? {} : { iacs }) });

export const MATERIALS: readonly Readonly<MatDef>[] = Object.freeze([
  def('al-6061-t6', 'Al 6061-T6', 'al', 69000, 240, 310, 12, 2700, 0.33, 23.6, 43),
  def('al-6061-t4', 'Al 6061-T4', 'al', 69000, 145, 240, 22, 2700, 0.33, 23.6, 40),
  def('al-6061-o', 'Al 6061-O', 'al', 69000, 55, 125, 25, 2700, 0.33, 23.6, 47),
  def('al-6063-t5', 'Al 6063-T5', 'al', 69000, 145, 185, 12, 2690, 0.33, 23.4, 55),
  def('al-6063-t6', 'Al 6063-T6', 'al', 69000, 215, 240, 12, 2690, 0.33, 23.4, 53),
  def('al-6082-t6', 'Al 6082-T6', 'al', 70000, 260, 310, 10, 2700, 0.33, 23.1, 44),
  def('al-6101-t6', 'Al 6101-T6', 'al', 69000, 195, 220, 15, 2700, 0.33, 23.5, 57),
  def('al-1350-o', 'Al 1350-O', 'al', 69000, 28, 83, 23, 2705, 0.33, 23.8, 61.8),
  def('al-5052-h32', 'Al 5052-H32', 'al', 70000, 195, 230, 12, 2680, 0.33, 23.8, 35),
  def('al-3003-h14', 'Al 3003-H14', 'al', 69000, 145, 150, 8, 2730, 0.33, 23.2, 41),
  def('st-a36', 'Acero A36', 'steel', 200000, 250, 400, 20, 7850, 0.26, 11.7),
  def('st-1018-cd', 'Acero 1018 CD', 'steel', 205000, 370, 440, 15, 7870, 0.29, 11.7),
  def('st-1045-cd', 'Acero 1045 CD', 'steel', 205000, 530, 625, 12, 7850, 0.29, 11.5),
  def('ss-304', 'Inox 304 (recocido)', 'stainless', 193000, 215, 505, 60, 8000, 0.29, 17.3, 2.4),
  def('ss-316', 'Inox 316 (recocido)', 'stainless', 193000, 290, 580, 50, 8000, 0.29, 16, 2.3),
  def('cu-c110-o', 'Cobre C110 blando', 'copper', 115000, 70, 220, 45, 8890, 0.34, 17, 101),
  def('cu-c110-h04', 'Cobre C110 duro', 'copper', 115000, 310, 345, 12, 8890, 0.34, 17, 97),
  def('br-c260-o', 'Latón C260 recocido', 'brass', 110000, 105, 325, 60, 8530, 0.34, 19.9, 28),
  def('br-c360-h02', 'Latón C360 semiduro', 'brass', 97000, 310, 400, 25, 8500, 0.34, 20.5, 26),
  def('ti-gr2', 'Titanio Gr2', 'ti', 105000, 345, 450, 20, 4510, 0.34, 8.6, 3.1),
]);

/** Lee un número de archivo o de campo; lo ilegible cae al de reserva. */
const num = (v: unknown, d: number, lo: number, hi: number): number => {
  const x = typeof v === 'string' ? parseFloat(v) : v;
  return typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d;
};

/** Sanea un material del usuario. `null` si no es un objeto: no se inventa una
 *  entrada de la nada. E, límite y densidad pasan por `normMat` para que los
 *  topes sean los mismos que los del material de la barra. Siempre sale
 *  `user: true`: lo que viene de fuera nunca se hace pasar por fábrica. */
export function normMatDef(raw: unknown): MatDef | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const str = (v: unknown, d: string): string =>
    (typeof v === 'string' && v.trim() ? v.trim().slice(0, 80) : d);
  const m = normMat({ E: o.E, yield: o.yield, rho: o.rho });
  const name = str(o.name, 'Material');
  const out: MatDef = {
    id: str(o.id, 'user'),
    name,
    group: MAT_GROUPS.includes(o.group as MatGroup) ? o.group as MatGroup : 'other',
    E: m.E,
    yield: m.yield,
    /* la última nunca por debajo del límite elástico */
    uts: Math.max(m.yield, num(o.uts, m.yield, 0, 6000)),
    elong: num(o.elong, 0, 0, 100),
    rho: m.rho as number,
    nu: num(o.nu, 0.3, 0, 0.5),
    alpha: num(o.alpha, 0, 0, 100),
    user: true,
  };
  const iacs = num(o.iacs, 0, 0, 110);
  if (iacs > 0) out.iacs = iacs;
  return out;
}

/** La lista del usuario: tope de 100, ids únicos y sin pisar los de fábrica
 *  (se renombra con sufijo en vez de tirar la entrada: es un dato tecleado). */
export function normMaterials(raw: unknown): MatDef[] {
  const out: MatDef[] = [];
  const used = new Set(MATERIALS.map(m => m.id));
  for (const item of Array.isArray(raw) ? raw : []) {
    if (out.length >= MAT_USER_MAX) break;
    const m = normMatDef(item);
    if (!m) continue;
    let id = m.id;
    for (let k = 2; used.has(id); k++) id = `${m.id}-${k}`;
    used.add(id);
    out.push({ ...m, id });
  }
  return out;
}

export function findMat(id: string, own: readonly MatDef[] = []): Readonly<MatDef> | null {
  return MATERIALS.find(m => m.id === id) || own.find(m => m.id === id) || null;
}

/** El `Mat` de la barra a partir de una entrada. `sbFac` es el ajuste medido en
 *  este taller, no una propiedad del catálogo: se conserva el que hubiera. */
export function toMat(d: Readonly<MatDef>, prev?: Mat | null): Mat {
  return normMat({ E: d.E, yield: d.yield, rho: d.rho, sbFac: prev?.sbFac ?? MAT_DEFAULT.sbFac });
}

/** Id de la entrada cuyas E, límite y densidad coinciden; `null` =
 *  «personalizado». Las del usuario se miran primero: si copió una de fábrica
 *  y le puso su nombre, ese es el que quiere leer. `sbFac` no cuenta. */
export function matchMat(mat: Mat, own: readonly MatDef[] = []): string | null {
  const m = normMat(mat);
  const eq = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b));
  const hit = [...own, ...MATERIALS].find(d =>
    eq(m.E, d.E) && eq(m.yield, d.yield) && eq(m.rho as number, d.rho));
  return hit ? hit.id : null;
}
