/* =========================================================================
   ORDEN LIBRE DE LAS FILAS — solo cambia CÓMO SE LISTAN los dobleces en las
   tablas. Cada fila conserva su índice real (`data-r`, `data-*`) y ningún
   cálculo lee este orden. Lo guardado es `ST.ext.study.order`; lo de aquí es
   borrador de pantalla y las piezas que comparten Modelar y Por ángulos (el
   asa se emite desde un solo sitio para que dos paneles no dupliquen el
   atributo). Reordenar la GEOMETRÍA es otra cosa y crea un modelo nuevo.
   ========================================================================= */
import * as E from './engine.ts';
import { T } from './i18n.ts';
import type { Model } from './types.ts';
import { ST, V, VAR_COLORS, newVid, syncModel, syncCommand, recomputeAll } from './state.ts';
import { esc } from './safe.ts';
import { bendName } from './studystate.ts';

export const odUI: { open: boolean; feeds: 'stay' | 'travel'; name: string; note: string; noteOf: string } =
  { open: false, feeds: 'stay', name: '', note: '', noteOf: '' };

export const odFree = (): boolean => !!ST.ext.study.order.free;

/** Los grupos que se ven. Un doblez de varias secciones sale SOLO en la primera:
 *  dos filas con los mismos campos se pisarían. */
export function odGroups(M: Model): { key: string; title: string; rows: number[] }[] {
  const o = ST.ext.study.order, n = M.bends.length;
  const secs = ST.ext.study.sections;
  const seen = new Set<number>();
  return E.orderRows(o, n, E.bendClasses(M), secs).map(g => {
    const rows = g.rows.filter(i => !seen.has(i));
    rows.forEach(i => seen.add(i));
    const sec = secs.find(s => s.id === g.key);
    const title = o.group === 'ori' ? T(g.key === 'W' ? 'odGrpW' : 'odGrpT')
      : o.group === 'section' ? (sec ? sec.name || sec.id : T('odNoSec')) : '';
    return { key: g.key, title, rows };
  }).filter(g => g.rows.length);
}
/** El orden que se ve, plano. */
export const odSeq = (M: Model): number[] => odGroups(M).flatMap(g => g.rows);
export const odDiffers = (M: Model): boolean => odSeq(M).some((v, i) => v !== i);

/** La secuencia a guardar tras mover el doblez `i` junto al `j`. Se parte de lo
 *  que se VE, para que agrupar no haga saltar los grupos al arrastrar. */
export function odMoved(M: Model, i: number, j: number, after: boolean): number[] | null {
  if (i === j) return null;
  const flat = odSeq(M);
  if (!flat.includes(i) || !flat.includes(j)) return null;
  const out = flat.filter(x => x !== i);
  out.splice(out.indexOf(j) + (after ? 1 : 0), 0, i);
  if (out.every((v, k) => v === flat[k])) return null;
  /* los índices de una barra más larga que la activa se conservan al final */
  return out.concat(ST.ext.study.order.seq.filter(x => x >= M.bends.length));
}

/** El asa de una fila: lleva el número del doblez EN LA BARRA. */
export const odHandle = (i: number): string =>
  `<button type="button" class="odh" data-odh="${i}" tabindex="-1" aria-label="${
    esc(T('odHandle').replace('{b}', bendName(i)))}"><span aria-hidden="true">⠿</span> B${i + 1}</button>`;

/** El cuerpo de una tabla: en orden de la barra, las filas tal cual. */
export function odBody(M: Model, rows: string[], cols: number): string {
  if (!odFree()) return rows.join('');
  return odGroups(M).map(g => (g.title
    ? `<tr class="odgrp" data-gridskip="1"><td colspan="${cols}">${esc(g.title)} · ${g.rows.length}</td></tr>` : '')
    + g.rows.map(i => rows[i]).join('')).join('');
}

/** El nombre propuesto para el modelo reordenado, que no choque. */
export function odNewName(): string {
  let k = 1;
  const nm = (): string => `${V().name} · ${T('odNameSuffix')}${k > 1 ? ' ' + k : ''}`;
  while (ST.variants.some(v => v.name === nm())) k++;
  return nm();
}

/** Bajo una tabla en orden libre: volver, reiniciar y aplicar a la geometría. */
export function odBar(M: Model): string {
  /* al crear el modelo se vuelve al orden de la barra: el aviso sale igual */
  if (odUI.note && ST.active !== odUI.noteOf) odUI.note = '';
  if (!odFree()) return odUI.note ? `<div class="hintline v-ok" role="status">${esc(odUI.note)}</div>` : '';
  const differs = odDiffers(M);
  const st = ST.ext.study;
  const numbered = st.sections.length || st.pairs.length
    || ST.plan.names.some(x => x) || ST.plan.nominal.some(x => x !== null);
  const radio = (k: 'stay' | 'travel'): string =>
    `<label class="odradio"><input type="radio" name="odfeeds" data-odfeeds="${k}" ${odUI.feeds === k ? 'checked' : ''}>
      ${T(k === 'stay' ? 'odStay' : 'odTravel')}</label>`;
  const dlg = odUI.open && differs ? `<div class="odbox">
      <div class="hintline">${T('odApplyWhat')}</div>
      ${radio('stay')}${radio('travel')}
      <label class="tag">${T('odName')}</label>
      <input type="text" class="odname" data-odname="1" maxlength="80" value="${esc(odUI.name || odNewName())}">
      ${numbered ? `<div class="hintline v-warn">${T('odRenumber')}</div>` : ''}
      <div class="row mt6"><button type="button" class="btn sm pri" data-odgo="1">${T('odCreate')}</button>
        <button type="button" class="btn sm" data-odcancel="1">${T('odCancel')}</button></div></div>` : '';
  return `<div class="odbar"><div class="hintline">${T('odNote')}</div>
    <div class="row mt6"><button type="button" class="btn sm" data-odback="1">${T('odBack')}</button>
      <button type="button" class="btn sm" data-odreset="1" ${differs ? '' : 'disabled'}>${T('odReset')}</button>
      <button type="button" class="btn sm" data-odapply="1" ${differs ? '' : 'disabled'} aria-expanded="${odUI.open}">${T('odApply')}</button></div>
    ${differs ? '' : `<div class="hintline">${T('odSame')}</div>`}
    ${odUI.note ? `<div class="hintline v-ok" role="status">${esc(odUI.note)}</div>` : ''}${dlg}</div>`;
}

/** EL ORDEN APLICADO A LA PIEZA: una variante nueva y activa; la actual no se
 *  toca. Se reordenan la base y el tablero por separado y el Δ es su resta:
 *  así los dos conservan los ejes absolutos de cada doblez. No apila: eso lo
 *  hace quien llama. */
export function addReorderedVariant(seq: number[], feeds: 'stay' | 'travel', name: string): string {
  const v = V();
  E.syncDeltas(v);
  const base = E.reorderBends(v.base, seq, feeds);
  const w = E.cloneVariant(v, name, VAR_COLORS[ST.variants.length % VAR_COLORS.length], newVid());
  w.visible = true;
  w.base = { ...base, name };
  /* Los Δ que mueven trims (ángulo, radio…) se vuelven a escribir con setDelta():
     el Δ de avance que los acompaña conserva las RECTAS y depende del vecino, así
     que no se puede copiar. Aparte va el Δ de avance que alguien tecleó: lo que
     sobra al quitar esa parte automática. */
  const auto = E.cloneVariant(v, name, v.color, 'auto');
  auto.deltas = v.base.bends.map(() => E.zeroDelta()); auto.tailDelta = 0;
  w.deltas = base.bends.map(() => E.zeroDelta()); w.tailDelta = 0;
  const trims = E.DELTA_KEYS.filter(k => k !== 'feed' && k !== 'rot');
  v.deltas.forEach((d, i) => trims.forEach(k => { if (d[k]) E.setDelta(auto, i, k, d[k]); }));
  seq.forEach((old, j) => trims.forEach(k => { const x = v.deltas[old][k]; if (x) E.setDelta(w, j, k, x); }));
  const typed = v.deltas.map((d, i) => d.feed - auto.deltas[i].feed);
  /* el rodado es relativo a la fila anterior: sale de los ejes absolutos */
  const eff = E.reorderBends(E.effectiveModel(v), seq, feeds);
  w.deltas.forEach((d, j) => {
    const f = d.feed + typed[feeds === 'travel' ? seq[j] : j], r = E.wrap180(eff.bends[j].rot - base.bends[j].rot);
    d.feed = Math.abs(f) < 1e-9 ? 0 : f;
    d.rot = Math.abs(r) < 1e-9 ? 0 : r;
  });
  const tail = w.tailDelta + v.tailDelta - auto.tailDelta;
  w.tailDelta = Math.abs(tail) < 1e-9 ? 0 : tail;
  ST.variants.push(w);
  ST.active = w.id; ST.sel = -1; ST.pred = null;
  /* en el modelo nuevo ese orden YA es el de la barra: dejarlo puesto lo
     permutaría dos veces. `seq` se conserva. */
  ST.ext.study.order = { ...ST.ext.study.order, free: false };
  syncModel(); syncCommand(); recomputeAll();
  return w.id;
}
