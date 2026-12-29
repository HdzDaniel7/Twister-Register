/* =========================================================================
   PROPIEDADES DE LA SECCIÓN Y CUENTAS DE TALLER

   «flat» = doblez de plano (la altura es el espesor); «edge» = de canto (la
   altura es el ancho). En una redonda son iguales.

   El CHAFLÁN SE IGNORA en todo: quita material de las esquinas, así que área,
   inercias y masa salen ligeramente por ARRIBA (lo mismo que hace
   `engine/section.ts`). Unidades: mm, MPa, kg/m³.
   ========================================================================= */
import type { Mat, Section } from '../types.ts';
import { sectionArea, sectionI, isHollow } from './section.ts';

export type SectionProps = {
  area: number;                       // mm²
  perimeter: number;                  // mm, exterior
  Iflat: number; Iedge: number;       // mm⁴
  Wflat: number; Wedge: number;       // módulo elástico, mm³
  Zflat: number; Zedge: number;       // módulo plástico, mm³
  rFlat: number; rEdge: number;       // radio de giro, mm
  J: number;                          // torsión, mm⁴
  kgm: number;                        // kg/m (0 = falta la densidad)
  mass: number;                       // kg
  surface: number;                    // cm², lateral exterior, sin las tapas
};

/** Las medidas interiores; ceros si es maciza. */
function inner(sec: Section): { w: number; t: number } {
  const e = sec.wall || 0;
  if (!(e > 0)) return { w: 0, t: 0 };
  return { w: Math.max(0, sec.width - 2 * e), t: Math.max(0, sec.thickness - 2 * e) };
}

/** Constante de torsión J, mm⁴.
 *
 *  · redonda (maciza o tubo): π(D⁴ − d⁴)/32, exacta.
 *  · rectangular maciza: Roark, a·b³·(1/3 − 0.21·(b/a)·(1 − b⁴/12a⁴)), con
 *    a el lado largo. Error < 1 % en cualquier proporción.
 *  · tubo rectangular: Bredt de pared delgada sobre la línea media,
 *    4·Am²·t/pm. Ignora los radios de esquina y se queda corta con pared
 *    gruesa (con la pared a media sección ya no es la maciza). */
function torsionJ(sec: Section): number {
  if (sec.kind === 'round') return Math.PI / 32 * (sec.width ** 4 - inner(sec).w ** 4);
  if (isHollow(sec)) {
    const e = sec.wall, w = sec.width - e, t = sec.thickness - e;
    return 4 * (w * t) ** 2 * e / (2 * (w + t));
  }
  const a = Math.max(sec.width, sec.thickness), b = Math.min(sec.width, sec.thickness);
  return a * b ** 3 * (1 / 3 - 0.21 * (b / a) * (1 - b ** 4 / (12 * a ** 4)));
}

function plastic(sec: Section): { flat: number; edge: number } {
  const h = inner(sec);
  if (sec.kind === 'round') {
    const z = (sec.width ** 3 - h.w ** 3) / 6;
    return { flat: z, edge: z };
  }
  return {
    flat: (sec.width * sec.thickness ** 2 - h.w * h.t ** 2) / 4,
    edge: (sec.thickness * sec.width ** 2 - h.t * h.w ** 2) / 4,
  };
}

export function sectionProps(sec: Section, mat: Pick<Mat, 'rho'>, len: number): SectionProps {
  const area = sectionArea(sec);
  const { Iz, Iy } = sectionI(sec);
  const hFlat = sec.kind === 'round' ? sec.width : sec.thickness;
  const perimeter = sec.kind === 'round' ? Math.PI * sec.width : 2 * (sec.width + sec.thickness);
  const Z = plastic(sec);
  const L = len > 0 ? len : 0;
  const kgm = area * 1e-6 * ((mat.rho as number) > 0 ? mat.rho as number : 0);
  return {
    area, perimeter,
    Iflat: Iz, Iedge: Iy,
    Wflat: Iz / (hFlat / 2), Wedge: Iy / (sec.width / 2),
    Zflat: Z.flat, Zedge: Z.edge,
    rFlat: Math.sqrt(Iz / area), rEdge: Math.sqrt(Iy / area),
    J: torsionJ(sec),
    kgm, mass: kgm * L / 1000,
    surface: perimeter * L / 100,
  };
}

export type BendLoads = {
  /** momento de primera fluencia σy·W, N·m */
  yieldFlat: number; yieldEdge: number;
  /** momento plástico σy·Z (sin endurecimiento), N·m */
  plasticFlat: number; plasticEdge: number;
};

export function bendLoads(sec: Section, mat: Pick<Mat, 'yield'>): BendLoads {
  const p = sectionProps(sec, {}, 0);
  const s = mat.yield > 0 ? mat.yield / 1000 : 0;   // N·mm → N·m
  return {
    yieldFlat: s * p.Wflat, yieldEdge: s * p.Wedge,
    plasticFlat: s * p.Zflat, plasticEdge: s * p.Zedge,
  };
}

export type StockPlan = {
  perBar: number;
  bars: number;
  /** mm que sobran de una barra llena (incluye lo que se queda en la mordaza) */
  leftover: number;
  /** mm que sobran de la última barra */
  leftoverLast: number;
  /** % de la barra comprada que acaba en pieza */
  use: number;
};

/** Cuántas barras comerciales hacen falta. `kerf` es lo que se come la sierra
 *  por corte; `clamp`, lo que no se puede aprovechar por barra. Con mordaza, la
 *  última pieza también hay que cortarla (n cortes); sin ella, la última puede
 *  ser el propio cabo (n − 1). Si no cabe ni una, o falta un dato, todo ceros. */
export function stockPlan(cutLen: number, qty: number, barLen: number,
                          kerf = 0, clamp = 0): StockPlan {
  const none: StockPlan = { perBar: 0, bars: 0, leftover: 0, leftoverLast: 0, use: 0 };
  const k = kerf > 0 ? kerf : 0, c = clamp > 0 ? clamp : 0, n = Math.floor(qty);
  if (!(cutLen > 0) || !(barLen > 0) || !(n > 0)) return none;
  const perBar = Math.max(0, Math.floor((barLen - c + (c > 0 ? 0 : k)) / (cutLen + k) + 1e-9));
  if (!perBar) return none;
  const bars = Math.ceil(n / perBar);
  const rest = (m: number): number => Math.max(0, barLen - m * (cutLen + k));
  return {
    perBar, bars,
    leftover: rest(perBar),
    leftoverLast: rest(n - (bars - 1) * perBar),
    use: 100 * n * cutLen / (bars * barLen),
  };
}

/** Resistividad del cobre patrón (100 % IACS) a 20 °C, Ω·mm²/m. */
const RHO_IACS = 1 / 58;

/** Resistencia en corriente continua a 20 °C, mΩ; `null` sin dato. No cuenta
 *  uniones, temperatura ni efecto pelicular. */
export function resistance(sec: Section, len: number, iacs?: number | null): number | null {
  const A = sectionArea(sec);
  if (!iacs || !(iacs > 0) || !(A > 0) || !(len >= 0)) return null;
  return 1000 * (RHO_IACS / (iacs / 100)) * (len / 1000) / A;
}

/** Cuánto se alarga (mm) al calentar `dT` K; negativo si se enfría. */
export const thermal = (len: number, alpha: number, dT: number): number => len * alpha * 1e-6 * dT;
