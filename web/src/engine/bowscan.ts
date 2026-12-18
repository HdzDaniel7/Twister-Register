/* =========================================================================
   LO QUE VERÍA EL ESCÁNER EN UNA PIEZA DOBLADA CON MATERIAL PANDEADO.

   bow.ts da el desplazamiento con el cabo inicial FIJO, que exagera: nadie
   mide así. El escáner hace dos cosas, y aquí se imitan las dos:

   1. ALINEA la pieza contra el CAD por mejor ajuste (Kabsch sobre la línea
      media muestreada en la misma abscisa). El residuo es lo que de verdad
      aparece en el reporte de desviaciones por punto.
   2. AJUSTA UNA RECTA a cada pierna y da el ángulo INTERNO entre piernas
      vecinas. Una pierna curva da una recta media inclinada, así que el ángulo
      reportado cambia AUNQUE LA MÁQUINA HAYA DOBLADO BIEN. Ese cambio es lo
      que el lazo de compensación no debe perseguir.

   Signos (los del proyecto): Δ interno = aparente − diseño, + = más ABIERTO.
   La compensación que el lazo propondría por ese error es la misma cifra
   (+ dobla más), y es justo la que NO hay que aplicar si el pandeo la explica.
   Δ giro = cambio del ángulo diedro entre planos de dobleces vecinos («ángulo
   doble» / torsión aparente), °.

   Las piernas se recortan un 10 % por cada lado, como hace quien selecciona
   la zona recta en el software del escáner.
   ========================================================================= */
import { Vector3, Matrix4 } from 'three';
import type { Model, PathSample, BowItem } from '../types.ts';
import { buildPath, rowLengths, developedLength, PATH_SEG } from './kinematics.ts';
import { kabsch } from './fitting.ts';
import { pathAt } from './bow.ts';
import { R2D } from './math.ts';

/** Recorte de cada extremo de pierna al ajustar su recta. */
export const LEG_TRIM = 0.1;
/** Puntos por pierna y por la línea media en la alineación. */
const LEG_N = 24, ALIGN_STEP = 10;

/** Tramos rectos [a, b] en abscisa: n entradas (antes de cada doblez) + cola. */
export function legSpans(model: Model): [number, number][] {
  const rows = rowLengths(model);
  const out: [number, number][] = [];
  let prev = 0;
  rows.forEach(r => { out.push([prev, prev + r.straight]); prev = r.cum; });
  out.push([prev, developedLength(model)]);
  return out;
}

/** Dirección de la recta que mejor ajusta los puntos (componente principal),
 *  orientada de primero a último. */
export function fitDir(P: Vector3[]): Vector3 {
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
  return v;
}

function legDirs(S: PathSample[], spans: [number, number][]): (Vector3 | null)[] {
  return spans.map(([a, b]) => {
    const L = b - a;
    if (!(L > 1e-6)) return null;
    const a2 = a + LEG_TRIM * L, b2 = b - LEG_TRIM * L;
    const P: Vector3[] = [];
    for (let k = 0; k < LEG_N; k++) P.push(pathAt(S, a2 + (b2 - a2) * k / (LEG_N - 1)));
    return fitDir(P);
  });
}

/** Ángulos internos (°) entre rectas ajustadas de piernas vecinas, por doblez.
 *  null si una de las dos piernas no tiene largo. */
function internalFrom(d: (Vector3 | null)[]): (number | null)[] {
  const out: (number | null)[] = [];
  for (let i = 0; i + 1 < d.length; i++) {
    const u = d[i], v = d[i + 1];
    out.push(u && v ? 180 - Math.acos(Math.max(-1, Math.min(1, u.dot(v)))) * R2D : null);
  }
  return out;
}

/** Diedro (°, con signo) entre el plano del doblez i y el del i+1, girando
 *  alrededor de la pierna que comparten. */
function dihedrals(d: (Vector3 | null)[]): (number | null)[] {
  const out: (number | null)[] = [];
  for (let i = 0; i + 2 < d.length; i++) {
    const a = d[i], m = d[i + 1], b = d[i + 2];
    if (!a || !m || !b) { out.push(null); continue; }
    const n1 = a.clone().cross(m), n2 = m.clone().cross(b);
    if (n1.lengthSq() < 1e-16 || n2.lengthSq() < 1e-16) { out.push(null); continue; }
    n1.normalize(); n2.normalize();
    out.push(Math.atan2(n1.clone().cross(n2).dot(m), n1.dot(n2)) * R2D);
  }
  return out;
}

const wrapD = (x: number) => ((x + 540) % 360) - 180;

export type BowScanRow = {
  /** interno de diseño y aparente, °; Δ = aparente − diseño, + = más abierto */
  design: number | null; apparent: number | null; dInt: number | null;
  /** cambio de diedro con el doblez SIGUIENTE, °; null en el último */
  dRot: number | null;
  /** desplazamiento del centro del arco tras alinear, mm */
  resid: number;
};
export type BowScan = {
  rows: BowScanRow[];
  /** desplazamiento de la punta tras alinear, mm */
  tipResid: number;
  /** el mayor residuo de toda la línea media tras alinear, mm */
  maxResid: number;
  /** RMS de la línea media tras alinear, mm */
  rms: number;
};

/** Matriz rígida que lleva la trayectoria pandeada `bwS` sobre la de diseño
 *  `nomS` por mejor ajuste de la línea media, como alinea el escáner. En el
 *  marco del modelo: se aplica ANTES de la colocación de la variante. */
export function bowAlignMatrix(nomS: PathSample[], bwS: PathSample[], total: number): Matrix4 {
  const n = Math.max(2, Math.ceil(total / ALIGN_STEP) + 1);
  const ss = [...Array(n)].map((_, k) => total * k / (n - 1));
  return kabsch(ss.map(s => pathAt(bwS, s)), ss.map(s => pathAt(nomS, s)));
}

/** Lo que reportaría el escáner sobre la pieza hecha con material pandeado,
 *  contra el diseño. Sin pandeo, todo a cero. */
export function bowScan(model: Model, items: BowItem[] | null): BowScan {
  const nomS = buildPath(model, PATH_SEG).samples;
  const bwS = items && items.length ? buildPath(model, PATH_SEG, items).samples : nomS;
  const spans = legSpans(model);
  const dn = legDirs(nomS, spans), db = legDirs(bwS, spans);
  const iN = internalFrom(dn), iB = internalFrom(db);
  const rN = dihedrals(dn), rB = dihedrals(db);

  /* alineación: la línea media entera, cada ALIGN_STEP mm */
  const total = developedLength(model);
  const n = Math.max(2, Math.ceil(total / ALIGN_STEP) + 1);
  const ss = [...Array(n)].map((_, k) => total * k / (n - 1));
  const P = ss.map(s => pathAt(bwS, s)), Q = ss.map(s => pathAt(nomS, s));
  const M = kabsch(P, Q);
  const Pa = P.map(p => p.clone().applyMatrix4(M));
  let sum = 0, mx = 0;
  Pa.forEach((p, k) => { const e = p.distanceTo(Q[k]); sum += e * e; mx = Math.max(mx, e); });
  const at = (s: number) => pathAt(bwS, s).applyMatrix4(M).distanceTo(pathAt(nomS, s));

  const rows = rowLengths(model);
  return {
    rows: model.bends.map((_, i) => {
      const a = iB[i], d = iN[i];
      const dr = rB[i] != null && rN[i] != null ? wrapD(rB[i]! - rN[i]!) : null;
      return {
        design: d, apparent: a,
        dInt: a != null && d != null ? a - d : null,
        dRot: dr,
        resid: at(rows[i].cum - rows[i].arc / 2),
      };
    }),
    tipResid: at(total),
    maxResid: mx,
    rms: Math.sqrt(sum / n),
  };
}
