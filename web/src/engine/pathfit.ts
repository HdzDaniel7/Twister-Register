/* =========================================================================
   AJUSTES SOBRE UNA TRAYECTORIA — punto en una abscisa y recta que mejor
   ajusta unos puntos. Sin dependencias: lo usan kinematics.ts (los PI de una
   pieza pandeada) y bow.ts / bowscan.ts, que a su vez importan kinematics.
   ========================================================================= */
import { Vector3 } from 'three';
import type { PathSample } from '../types.ts';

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

/** Índice de la muestra más cercana por abscisa (la de abajo). */
export function sampleIdx(S: PathSample[], s: number): number {
  let lo = 0, hi = S.length - 1;
  if (hi <= 0 || s <= S[0].s) return 0;
  if (s >= S[hi].s) return hi;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m].s <= s) lo = m; else hi = m; }
  return lo;
}

/** Recta que mejor ajusta los puntos: centroide y dirección (componente
 *  principal), orientada de primero a último. */
export function fitLine(P: Vector3[]): { c: Vector3; d: Vector3 } {
  const n = P.length, c = new Vector3();
  for (const p of P) c.add(p);
  c.multiplyScalar(1 / n);
  let xx = 0, xy = 0, xz = 0, yy = 0, yz = 0, zz = 0;
  for (const p of P) {
    const x = p.x - c.x, y = p.y - c.y, z = p.z - c.z;
    xx += x * x; xy += x * y; xz += x * z; yy += y * y; yz += y * z; zz += z * z;
  }
  const v = P[n - 1].clone().sub(P[0]);
  if (v.lengthSq() < 1e-24) v.set(1, 0, 0);
  v.normalize();
  /* potencia: la covarianza de una recta casi recta tiene un valor propio
     dominante con mucha ventaja; converge en pocas vueltas */
  for (let it = 0; it < 60; it++) {
    const w = new Vector3(xx * v.x + xy * v.y + xz * v.z,
                          xy * v.x + yy * v.y + yz * v.z,
                          xz * v.x + yz * v.y + zz * v.z);
    if (w.lengthSq() < 1e-30) break;
    w.normalize();
    if (w.distanceToSquared(v) < 1e-28) { v.copy(w); break; }
    v.copy(w);
  }
  if (v.dot(P[n - 1].clone().sub(P[0])) < 0) v.negate();
  return { c, d: v };
}
export const fitDir = (P: Vector3[]): Vector3 => fitLine(P).d;

/** Punto medio del segmento más corto entre dos rectas (c + t·d). null si son
 *  casi paralelas: ahí no hay un cruce que valga. */
export function closestMid(c1: Vector3, d1: Vector3, c2: Vector3, d2: Vector3): Vector3 | null {
  const w = c1.clone().sub(c2);
  const a = d1.dot(d1), b = d1.dot(d2), c = d2.dot(d2), d = d1.dot(w), e = d2.dot(w);
  const den = a * c - b * b;
  if (den < 1e-10) return null;
  const t1 = (b * e - c * d) / den, t2 = (a * e - b * d) / den;
  return c1.clone().addScaledVector(d1, t1).add(c2.clone().addScaledVector(d2, t2)).multiplyScalar(0.5);
}
