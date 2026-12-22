/* =========================================================================
   EDITAR EL PANDEO DESDE EL ASISTENTE (Diseño › Pandeo) — los cuatro pasos
   escriben sobre el pandeo elegido con una sola función de saneo
   (E.normBowItem) y repintan una vez. Cada clic o cambio es UN paso de
   deshacer: commit() lo apila desde el despachador de eventos.

   Lo que es solo de pantalla (desde dónde se cuentan las distancias, las
   lecturas de regla, la propuesta) vive en bowUI y no va al documento.
   ========================================================================= */
import * as E from '../engine.ts';
import { ST, bowChanged } from '../state.ts';
import { rebuildScene } from '../scene.ts';
import { renderLeft, renderRight, renderStatus } from '../panels.ts';
import { bowUI, bowSel, bowSelItem, itemSign } from '../bowstate.ts';
import { parseDec } from '../panels/angles.ts';
import type { BowItem } from '../types.ts';

/** Repinta tras tocar el pandeo. Un modelo con lote ES la pandeada, así que
 *  lo que la mira —amarre, fixture, cotas, piezas medidas— se recalcula. Con
 *  `full` en false (vistas y selección: nada del documento cambió) basta con
 *  repintar. */
export function bowRedraw(full: boolean): void {
  if (full) bowChanged();
  renderLeft(); renderRight(); renderStatus(); rebuildScene();
}

const r2 = (v: number): number => Math.round(v * 100) / 100;
const totalLen = (): number => Math.max(1, E.developedLength(ST.model!));

/** Aplica un parche al pandeo elegido, saneado. Devuelve false si no hay. */
function patch(p: Partial<BowItem>): boolean {
  const it = bowSelItem();
  if (!it) return false;
  Object.assign(it, E.normBowItem({ ...it, ...p }));
  return true;
}

/** Un tramo [a, b] (mm desde el inicio): `len` 0 si llega al final. */
function setSpan(a: number, b: number): void {
  const L = totalLen();
  a = Math.max(0, a); b = Math.min(L, b);
  patch({ at: r2(a), len: b >= L - 0.01 ? 0 : r2(b - a) });
}

/** Paso 1: una recta entera (R1…). La cola llega al final: len 0. */
export function bowLeg(i: number): void {
  const Z = E.bowZones(ST.model!), l = Z.legs[i];
  if (!l || l[1] - l[0] <= 0.01) return;
  if (patch({})) { setSpan(l[0], l[1]); bowRedraw(true); }
}

export function bowWhole(): void {
  if (patch({ at: 0, len: 0 })) bowRedraw(true);
}

/** «Desde/hasta»: si estaba la barra entera, propone la mitad central. */
export function bowRange(): void {
  const it = bowSelItem();
  if (!it) return;
  const L = totalLen(), [a, b] = E.bowSpan(it, L);
  if (a < 0.005 && b >= L - 0.005) { setSpan(L * 0.25, L * 0.75); bowRedraw(true); }
}

/** Paso 2: «T+», «T-», «W+», «W-». El signo de la flecha sale de aquí. */
export function bowDir(code: string): void {
  const it = bowSelItem(), i = bowSel();
  if (!it || !/^[TW][+-]$/.test(code)) return;
  const s: 1 | -1 = code[1] === '-' ? -1 : 1;
  bowUI.sgn[i] = s;
  patch({ dir: code[0] === 'W' ? 'W' : 'T', dev: s * Math.abs(it.dev) });
  bowRedraw(true);
}

/** Paso 3. */
export function bowShape(sh: string): void {
  if (patch({ shape: E.BOW_SHAPES.includes(sh as BowItem['shape']) ? sh as BowItem['shape'] : 'arc' })) bowRedraw(true);
}

/** Campos nuevos del asistente: `data-bq` = from | to | dev | frm | rx | rg. */
export function bowField(k: string, raw: string, idx: string | undefined): void {
  const it = bowSelItem(), i = bowSel();
  if (k === 'frm') { bowUI.from = raw === 'end' ? 'end' : 'start'; bowRedraw(false); return; }
  if (k === 'rx' || k === 'rg') {
    const r = bowUI.reads[+(idx ?? -1)];
    if (r) { r[k === 'rx' ? 'x' : 'g'] = raw.trim(); bowUI.fit = null; }
    renderRight();
    return;
  }
  if (!it) return;
  const n = parseDec(raw);
  if (n === null) { renderRight(); return; }
  if (k === 'dev') {
    patch({ dev: itemSign(i, it) * Math.abs(n) });
    bowRedraw(true);
    return;
  }
  if (k !== 'from' && k !== 'to') return;
  const L = totalLen(), end = bowUI.from === 'end';
  const [a0, b0] = E.bowSpan(it, L);
  /* lo que el campo muestra → mm desde el inicio */
  const A = end ? L - a0 : a0, B = end ? L - b0 : b0;
  const A2 = k === 'from' ? n : A, B2 = k === 'to' ? n : B;
  let a = end ? L - A2 : A2, b = end ? L - B2 : B2;
  if (a > b) [a, b] = [b, a];
  a = Math.max(0, a); b = Math.min(L, b);
  if (b - a < 1) { renderRight(); return; }
  setSpan(a, b);
  bowRedraw(true);
}

/** Acciones del asistente que no son del lote. Devuelve true si la atendió. */
export function bowEditAction(a: string): boolean {
  const it = bowSelItem(), i = bowSel();
  switch (true) {
    case a === 'bowwhole': bowWhole(); return true;
    case a === 'bowrange': bowRange(); return true;
    case a === 'bowrd_add': bowUI.reads.push({ x: '', g: '' }); bowUI.fit = null; renderRight(); return true;
    case a === 'bowrd_clear': bowUI.reads = []; bowUI.fit = null; renderRight(); return true;
    case a.startsWith('bowrd_del:'): bowUI.reads.splice(+a.slice(10), 1); bowUI.fit = null; renderRight(); return true;
    case a === 'bowfit': {
      if (!it) return true;
      const [x0, x1] = E.bowSpan(it, totalLen());
      const reads = bowUI.reads.map(r => ({ x: parseDec(r.x), g: parseDec(r.g) }))
        .filter((r): r is { x: number; g: number } => r.x !== null && r.g !== null);
      bowUI.fit = E.bowFitReadings(reads, x1 - x0, itemSign(i, it));
      renderRight();
      return true;
    }
    case a === 'bowuse': {
      const f = bowUI.fit;
      if (!it || !f || !f.best) return true;
      bowUI.sgn[i] = f.best.dev < 0 ? -1 : 1;
      patch({ shape: f.best.shape, dev: f.best.dev });
      bowUI.fit = null;
      bowRedraw(true);
      return true;
    }
    default: return false;
  }
}
