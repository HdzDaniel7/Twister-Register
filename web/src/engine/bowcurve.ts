/* =========================================================================
   CURVATURA DEL PANDEO — cuánto se curva el material RECTO en cada punto.

   Archivo aparte y sin dependencias porque lo llama buildPath() desde
   kinematics.ts, y bow.ts a su vez llama a buildPath(): juntos serían un ciclo.

   CONVENCIÓN (la misma que el marco local de la barra, ver kinematics.ts):
     · `'T'` contra la CARA  → desvío en y local (lo grueso). Curvatura kT:
       la barra gira alrededor de z; kT > 0 lleva la punta hacia +y.
     · `'W'` contra el CANTO → desvío en z local (lo ancho). Curvatura kW:
       la barra gira alrededor de y; kW > 0 lleva la punta hacia +z.
     · `dev` es la FLECHA con signo: hacia dónde apunta la PANZA medida contra
       una regla apoyada en los extremos del tramo. Una C con la panza hacia +y
       tiene la curvatura NEGATIVA (cóncava hacia −y), y eso se resuelve aquí,
       una vez, y en ningún otro sitio.

   Formas, con L = largo del tramo y δ = |dev|:
     · arc  — C de curvatura constante: δ = (1 − cos(κL/2))/κ, exacta.
     · s    — dos medias C opuestas; cada lóbulo tiene flecha δ contra la
              cuerda del tramo, y el primero apunta hacia el signo de `dev`.
     · bump — joroba de cuartos (+ − − +): sale, llega a δ en el centro y
              vuelve a la MISMA recta con la misma dirección. κ = 16δ/L².

   Dentro de los arcos de doblez no se aplica: ahí el metal se deforma en
   plástico y la forma la impone el herramental. Lo decide buildPath(), que
   solo llama a esto en las rectas.
   ========================================================================= */
import type { BowItem } from '../types.ts';

/** Paso de las vistas de la barra recta (bowRaw), mm: fino porque se dibuja. */
export const BOW_STEP = 5;
/** Paso máximo en la trayectoria 3D (buildPath), mm. Largo a propósito: cada
 *  paso es un arco exacto (ver buildPath), y el amarre la recalcula cientos de
 *  veces. 50 mm da una polilínea que se ve curva y cuesta ~10 veces menos. */
export const BOW_PATH_STEP = 50;

/** Curvatura (1/mm, ≥ 0) de un arco de largo `L` con flecha `d` (≥ 0) contra su
 *  cuerda. Exacta por Newton; la semilla 8d/L² ya es buena a flechas chicas. */
export function curvOfSag(d: number, L: number): number {
  if (!(d > 0) || !(L > 0)) return 0;
  /* más de media circunferencia no es un pandeo, es un aro */
  const dd = Math.min(d, L / Math.PI * 0.999);
  let k = 8 * dd / (L * L);
  for (let it = 0; it < 30; it++) {
    const h = k * L / 2;
    const f = (1 - Math.cos(h)) / k - dd;
    const fp = (Math.sin(h) * (L / 2)) / k - (1 - Math.cos(h)) / (k * k);
    if (!(Math.abs(fp) > 1e-300)) break;
    const kn = k - f / fp;
    if (!(kn > 0) || !isFinite(kn)) break;
    if (Math.abs(kn - k) < 1e-15 * Math.max(1, k)) { k = kn; break; }
    k = kn;
  }
  return k;
}

/** Tramo efectivo de un pandeo [a, b] sobre la barra de largo `total`. */
export function bowSpan(it: BowItem, total: number): [number, number] {
  const a = Math.max(0, +it.at || 0);
  const L = (+it.len || 0) > 0 ? +it.len : Math.max(0, total - a);
  return [a, a + L];
}

/** Curvatura con signo de UN pandeo en la abscisa `s`, escalada por `f`
 *  (la incertidumbre de la regla: 1 = la flecha tecleada). */
export function itemCurv(it: BowItem, s: number, total: number, f = 1): number {
  const [a, b] = bowSpan(it, total);
  const L = b - a;
  if (!(L > 1e-9) || s < a || s > b) return 0;
  const dev = (+it.dev || 0) * f;
  if (!dev) return 0;
  const sg = dev > 0 ? 1 : -1, d = Math.abs(dev);
  const u = (s - a) / L;
  switch (it.shape) {
    case 's': {
      const k = curvOfSag(d, L / 2);
      return (u < 0.5 ? -1 : 1) * sg * k;
    }
    case 'bump': {
      const k = 16 * d / (L * L);
      return (u < 0.25 || u > 0.75 ? 1 : -1) * sg * k;
    }
    default:
      return -sg * curvOfSag(d, L);
  }
}

/** Curvaturas sumadas de todos los pandeos en `s`: [kT, kW], 1/mm. */
export function bowCurv(items: BowItem[], s: number, total: number, f = 1): [number, number] {
  let kT = 0, kW = 0;
  for (const it of items) {
    const k = itemCurv(it, s, total, f);
    if (it.dir === 'W') kW += k; else kT += k;
  }
  return [kT, kW];
}

/** ¿Algún pandeo toca el intervalo [s0, s1]? */
export function bowTouches(items: BowItem[] | null | undefined, s0: number, s1: number, total: number): boolean {
  if (!items || !items.length) return false;
  for (const it of items) {
    if (!(+it.dev)) continue;
    const [a, b] = bowSpan(it, total);
    if (b > s0 && a < s1) return true;
  }
  return false;
}

/** Los puntos donde cambia la curvatura (bordes de tramo y de lóbulo). Un paso
 *  de integración que los cruza promediaría dos curvaturas: se corta en ellos. */
export function bowBreaks(items: BowItem[], total: number): number[] {
  const out: number[] = [];
  for (const it of items) {
    const [a, b] = bowSpan(it, total), L = b - a;
    out.push(a, b);
    if (it.shape === 's') out.push(a + L / 2);
    if (it.shape === 'bump') out.push(a + L / 4, a + 3 * L / 4);
  }
  return out.sort((x, y) => x - y);
}
