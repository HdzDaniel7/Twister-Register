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
import { buildPath, rowLengths, developedLength, legSpans, LEG_TRIM, PATH_SEG } from './kinematics.ts';
import { fitDir } from './pathfit.ts';
import { kabsch } from './fitting.ts';
import { pathAt, bowItemsOf } from './bow.ts';
import type { BowProfile } from '../types.ts';
import { R2D } from './math.ts';

/** Puntos por pierna y por la línea media en la alineación. El recorte de las
 *  piernas (LEG_TRIM) y sus tramos (legSpans) viven en kinematics.ts: los
 *  comparte fk() de la pieza pandeada, y tienen que ser los mismos. */
const LEG_N = 24, ALIGN_STEP = 10;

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
  /* null explícito: la de DISEÑO aunque el modelo traiga pandeo transitorio */
  const nomS = buildPath(model, PATH_SEG, null).samples;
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

/* =========================================================================
   ¿LO EXPLICA EL PANDEO? — la desviación MEDIDA contra la que el pandeo del
   lote FINGE en el escáner.

   Las dos van en la misma convención: medido − diseño en ángulo interno,
   + = más abierto (`BowScanRow.dInt`). OJO: `AngleRow.dev` va AL REVÉS
   (plano − medido); quien llame pasa `measInt − refInt`. El resto
   (medido − predicho) es lo que el pandeo NO explica: el error de máquina de
   verdad. Ese resto es la única parte que el lazo debería corregir, y en modo
   «Desviación» va literal al tablero como cualquier otra (+ dobla más).

   El veredicto es deliberadamente grueso: la flecha se tomó «más o menos con
   regla». Explicado = 1 − Σresto²/Σmedido², sobre los dobleces con lectura.
   ========================================================================= */

/** La lectura del escáner con la flecha baja, tecleada y alta (1 ∓ spread). */
export function bowScanBand(model: Model, p: BowProfile | null | undefined):
  { lo: BowScan; mid: BowScan; hi: BowScan } | null {
  if (!p || !bowItemsOf(p)) return null;
  const k = (p.spread || 0) / 100;
  return { lo: bowScan(model, bowItemsOf(p, 1 - k)), mid: bowScan(model, bowItemsOf(p, 1)),
           hi: bowScan(model, bowItemsOf(p, 1 + k)) };
}

export type BowVerdict = 'none' | 'ok' | 'yes' | 'partly' | 'no';
export type BowExplainRow = {
  i: number;
  /** medido − diseño, ° (+ = más abierto); null = sin lectura */
  meas: number | null;
  /** lo que el pandeo finge, ° — tecleado y bordes de la banda */
  pred: number | null; lo: number | null; hi: number | null;
  /** medido − predicho: lo que queda para la máquina, ° */
  resid: number | null;
  /** la medida cae en la banda del pandeo (ensanchada ± tol/2) */
  inBand: boolean | null;
};
export type BowExplain = {
  rows: BowExplainRow[];
  /** dobleces con lectura */
  n: number;
  rmsMeas: number; rmsResid: number;
  /** fracción explicada, 0..1 (0 si el pandeo empeora el ajuste) */
  explained: number;
  verdict: BowVerdict;
};

/** Contrasta lo medido (`meas[i]`, ° con el signo de arriba) con la banda del
 *  pandeo. `tol` = tolerancia de ángulo de la pieza, °. */
export function bowExplain(meas: (number | null)[],
  band: { lo: BowScan; mid: BowScan; hi: BowScan }, tol: number): BowExplain {
  let sm = 0, sr = 0, n = 0, mm = 0, mr = 0;
  const rows = band.mid.rows.map((r, i): BowExplainRow => {
    const m = meas[i];
    const pred = r.dInt, a = band.lo.rows[i]?.dInt ?? null, b = band.hi.rows[i]?.dInt ?? null;
    const lo = a === null || b === null ? null : Math.min(a, b);
    const hi = a === null || b === null ? null : Math.max(a, b);
    if (m === null || m === undefined || !isFinite(m) || pred === null)
      return { i, meas: m ?? null, pred, lo, hi, resid: null, inBand: null };
    const resid = m - pred;
    n++; sm += m * m; sr += resid * resid;
    mm = Math.max(mm, Math.abs(m)); mr = Math.max(mr, Math.abs(resid));
    const w = tol / 2;
    return { i, meas: m, pred, lo, hi, resid,
             inBand: lo !== null && hi !== null && m >= lo - w && m <= hi + w };
  });
  const rmsMeas = n ? Math.sqrt(sm / n) : 0, rmsResid = n ? Math.sqrt(sr / n) : 0;
  const explained = sm > 0 ? Math.max(0, 1 - sr / sm) : 0;
  /* «En tolerancia» y «sí lo explica» se deciden por el PEOR doblez, no por la
     media: un solo doblez 1° fuera entre quince da un RMS de 0.26° y salía
     «no hay nada que compensar». */
  const verdict: BowVerdict = !n ? 'none'
    : mm <= tol ? 'ok'
    : explained >= 0.7 && mr <= tol ? 'yes'
    : explained >= 0.3 ? 'partly' : 'no';
  return { rows, n, rmsMeas, rmsResid, explained, verdict };
}
