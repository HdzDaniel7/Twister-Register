/* =========================================================================
   RECUPERACIÓN ELÁSTICA ESTIMADA — cuánto del desvío se pierde al soltar,
   deducido de la sección, el material y el radio, sin tener una pieza medida.

   Modelo elastoplástico PERFECTO sobre la sección real: la curvatura bajo
   carga es κ = 1/R (R, el radio de la línea media) y la fibra a distancia y del
   eje neutro lleva σ = min(E·κ·|y|, σy). El momento es M(κ) = ∫ σ(y)·y dA y al
   soltar se recupera la parte elástica, de modo que

        sb = M / (E·I·κ)        fracción del desvío que se pierde, 0 < sb ≤ 1

   Es la misma convención que `springback()` (100·(1 − medido/comandado)), así
   que las dos cifras se pueden poner en la misma columna.

   Con radio grande la sección entera sigue elástica y sb = 1: la fórmula se
   desentiende de κ. Con radio pequeño la sección se plastifica y sb baja,
   hasta M_p/(E·I·κ) con M_p el momento plástico total. En una rectangular
   maciza sale la forma cerrada  3x − 4x³  con  x = R·σy/(E·h)  (x < 0.5; desde
   ahí es 1). El programa no la usa: integra, pero la prueba la compara.

   NO es el resorte de la máquina: ignora el endurecimiento, el efecto Bauschinger,
   el chaflán y que la pieza se dobla con una matriz que la sigue apretando. Es
   una ESTIMACIÓN para ordenar magnitudes y para arrancar la predicción; el
   factor `Mat.sbFac` (ajustable con piezas medidas) la acerca a este taller.

   La integración es EXACTA, no numérica. La sección es una resta de formas con
   ancho conocido a cada altura: un rectángulo (ancho constante) y un círculo,
   donde con y = ρ·senφ las dos integrales que hacen falta tienen primitiva:

        ∫ y·w dy   = (2/3)·ρ³·(1 − cos³φ)
        ∫ y²·w dy  = (ρ⁴/4)·(φ − sen4φ/4)

   Cada tramo —elástico hasta y₀ = σy/(E·κ), plástico desde ahí— se evalúa
   con la primitiva, y el momento de inercia sale de la MISMA función con el
   tope en la fibra más lejana, así que en régimen elástico el cociente es 1
   sin que dependa de ningún redondeo. Hueca = exterior − interior.
   ========================================================================= */
import type { Bend, Mat, Model, Orientation, Section } from '../types.ts';
import { bendTheta, orientations } from './kinematics.ts';
import { isHollow } from './section.ts';

/** Una forma maciza centrada en el eje neutro, vista en el plano de doblado. */
type Shape = { c: false; b: number; h: number } | { c: true; rho: number };

/** Las formas con signo que componen la sección: el exterior y, si es hueca,
 *  el interior restado. `ori` dice qué medida queda ALTA en el plano de doblado
 *  ('W': el ancho; 'T': el espesor), que es la que lleva el gradiente. */
function shapesOf(sec: Section, ori: Orientation): { s: Shape; sign: 1 | -1 }[] {
  const e = isHollow(sec) ? sec.wall : 0;
  if (sec.kind === 'round') {
    const out: { s: Shape; sign: 1 | -1 }[] = [{ s: { c: true, rho: sec.width / 2 }, sign: 1 }];
    if (e > 0) out.push({ s: { c: true, rho: sec.width / 2 - e }, sign: -1 });
    return out;
  }
  const h = ori === 'W' ? sec.width : sec.thickness;
  const b = ori === 'W' ? sec.thickness : sec.width;
  const out: { s: Shape; sign: 1 | -1 }[] = [{ s: { c: false, b, h }, sign: 1 }];
  if (e > 0) out.push({ s: { c: false, b: b - 2 * e, h: h - 2 * e }, sign: -1 });
  return out;
}

/** Mitad de la altura de la forma: hasta dónde llega y > 0. */
const top = (s: Shape): number => (s.c ? s.rho : s.h / 2);

/** ∫₀ᵗ y·w(y) dy  (media forma, y ≥ 0). `t` se topa en la fibra más lejana. */
function m1(s: Shape, t: number): number {
  const u = Math.min(Math.max(t, 0), top(s));
  if (!s.c) return s.b * u * u / 2;
  const f = Math.asin(Math.min(1, u / s.rho)), c = Math.cos(f);
  return 2 / 3 * s.rho ** 3 * (1 - c * c * c);
}

/** ∫₀ᵗ y²·w(y) dy, igual. */
function m2(s: Shape, t: number): number {
  const u = Math.min(Math.max(t, 0), top(s));
  if (!s.c) return s.b * u ** 3 / 3;
  const f = Math.asin(Math.min(1, u / s.rho));
  return s.rho ** 4 / 4 * (f - Math.sin(4 * f) / 4);
}

/** Momento de inercia de la sección en el plano de doblado, mm⁴. Por la misma
 *  primitiva que el momento, para que R enorme dé exactamente 1. */
export function springI(sec: Section, ori: Orientation): number {
  let I = 0;
  for (const { s, sign } of shapesOf(sec, ori)) I += sign * 2 * m2(s, top(s));
  return I;
}

/** La fracción del desvío que se pierde al soltar, en (0, 1].
 *
 *  `radius` es el de la línea media (mm), `E` y `yieldMPa` en MPa. Un dato
 *  inservible —radio, E o σy no positivos, o una sección sin material— devuelve
 *  1: sin información no se inventa plasticidad, y es lo que da el régimen
 *  elástico. */
export function springSb(sec: Section, ori: Orientation, radius: number,
                         E: number, yieldMPa: number): number {
  if (!(radius > 0) || !(E > 0) || !(yieldMPa > 0)) return 1;
  const sh = shapesOf(sec, ori);
  const I = springI(sec, ori);
  if (!(I > 0)) return 1;
  const kap = 1 / radius;
  const y0 = yieldMPa / (E * kap);               // dónde empieza a fluir la fibra
  const outer = top(sh[0].s);
  if (y0 >= outer) return 1;                     // todo elástico, exacto
  let M = 0;
  for (const { s, sign } of sh) {
    const t = Math.min(y0, top(s));
    const el = E * kap * m2(s, t);               // tramo elástico, σ = E·κ·y
    const pl = yieldMPa * (m1(s, top(s)) - m1(s, t)); // tramo plástico, σ = σy
    M += sign * 2 * (el + pl);
  }
  return Math.min(1, Math.max(0, M / (E * I * kap)));
}

/** La fila de una estimación, por doblez. */
export type SpringRow = {
  i: number;
  ori: Orientation;
  /** % del desvío que se pierde, ya × `fac` y topado a 100 */
  sb: number;
  /** grados que vuelve = desvío × sb */
  deg: number;
};

/** Mínimo/máximo del factor de ajuste (`Mat.sbFac`). */
export const SBFAC_RANGE: [number, number] = [0.1, 5];

/** La recuperación estimada de cada doblez del TABLERO (`model`). `fac` es el
 *  factor de ajuste del taller: 1 deja la estimación teórica. Sin tope, un
 *  factor alto pasaría de 100 % —que no tiene sentido—, así que se topa; si
 *  eso ocurre el factor está mal ajustado y la pantalla lo debe poder ver. */
export function springEstimate(model: Model, mat: Mat, fac = 1): SpringRow[] {
  const ori = orientations(model);
  return model.bends.map((b: Bend, i: number) => {
    const raw = springSb(model.section, ori[i], b.radius, mat.E, mat.yield);
    const sb = Math.min(100, 100 * raw * fac);
    return { i, ori: ori[i], sb, deg: bendTheta(b) * sb / 100 };
  });
}
