/* =========================================================================
   PESTAÑA «CARAS Y PLANOS» — dos caras de la barra (A es la referencia), lo que
   mide cada ángulo entre ellas, y los pares guardados en todas las barras.
   La cuenta es `relate()` (engine/study.ts) sobre la forma RECTA del dato; el
   3D vive en scene/feat/faces.ts y los clics en app/feat/faces.ts.
   ========================================================================= */
import * as E from '../../engine.ts';
import { T } from '../../i18n.ts';
import type { Model } from '../../types.ts';
import { REF } from '../../state.ts';
import { study, sense, studyUI, shownBar, bendName, legShort, faceName, refName, relIn, fits } from '../../studystate.ts';
import type { Bar } from '../../studystate.ts';
import { fx, nx, sgn, esc, eyebrowH } from '../fmt.ts';
import type { I18nKey } from '../fmt.ts';
import { trioStats, barsTable, exportButtons, barPicker, fitNote } from './sections.ts';
import type { BarRow } from './sections.ts';

export const SHOWS: E.PairShow[] = ['angle', 'inner', 'acute', 'flat', 'edge', 'twist', 'gap'];
/** En la redonda no hay caras: ni torsión ni separación que medir. */
export const showOk = (s: E.PairShow, round: boolean): boolean => !(round && (s === 'twist' || s === 'gap'));
export const showName = (s: E.PairShow): string => T(`fac_${s}` as I18nKey);
export const showUnit = (s: E.PairShow): string => (s === 'gap' ? 'mm' : '°');
const signedShow = (s: E.PairShow): boolean => s === 'flat' || s === 'edge' || s === 'twist' || s === 'gap';
export const showText = (s: E.PairShow, v: number): string => `${signedShow(s) ? sgn(v, 2) : fx(v, 2)} ${showUnit(s)}`;

export { relIn };

export const pairName = (p: E.StudyPair): string => p.name
  || `${refName(p.a)} → ${refName(p.b)} · ${showName(p.show)}`;

export const pairRows = (): BarRow[] => study().pairs.map(p => ({
  id: p.id, name: pairName(p),
  head: `<button type="button" class="faopen" data-fa="open:${p.id}" aria-pressed="${p.id === studyUI.pair}">${
    esc(pairName(p))}</button><button type="button" class="xbtn" data-fa="del:${p.id}" aria-label="${esc(T('sec_del'))}">✕</button>`,
  target: p.target, tol: p.tol, angular: p.show !== 'gap',
  value: bar => { const x = relIn(bar, p.a, p.b); return { v: x.r ? x.r[p.show] : null, missing: x.missing }; },
}));

/* Un esquema por cifra: A en el color de referencia, B en el de la otra cara, y
   en trazo grueso lo que se mide. */
const PIC: Record<E.PairShow, string> = {
  angle: '<path class="a" d="M4 28H32"/><path class="b" d="M4 28L26 8"/><path class="m" d="M18 28A14 14 0 0 0 14 19"/>',
  inner: '<path class="a" d="M22 28H44"/><path class="b" d="M22 28L5 10"/><path class="m" d="M32 28A10 10 0 0 0 15 21"/>',
  acute: '<path class="a" d="M3 20H45"/><path class="b" d="M10 31L38 7"/><path class="m" d="M36 20A12 12 0 0 0 33 12"/>',
  flat: '<path class="a" d="M3 22H24V28H3z"/><path class="b" d="M24 22L42 8l4 5-18 14"/><path class="m" d="M38 22A14 14 0 0 0 35 14"/><path class="d" d="M24 22H46"/>',
  edge: '<path class="a" d="M3 14H22V30H3z"/><path class="b" d="M22 14L40 3l6 13-24 14"/><path class="m" d="M38 22A16 16 0 0 0 35 7"/><path class="d" d="M22 22H46"/>',
  twist: '<path class="a" d="M5 13H21V23H5z"/><path class="b" d="M29 10l14 7-4 9-14-7z"/><path class="m" d="M17 7Q26 1 34 6M34 6l-6 0M34 6l-2-5"/>',
  gap: '<path class="a" d="M4 27H44"/><path class="b" d="M14 7H34"/><path class="m" d="M24 8V26M20 12l4-4 4 4M20 22l4 4 4-4"/>',
};
const pic = (s: E.PairShow): string =>
  `<svg class="fapic" viewBox="0 0 48 32" aria-hidden="true">${PIC[s]}</svg>`;

/** Los tramos con lo que los rodea, para elegir sin contar dobleces. */
function legOptions(n: number, cur: number | null): string {
  let out = cur === null ? '<option value="" selected>—</option>' : '';
  for (let k = 0; k <= n; k++) {
    const where = `${k ? bendName(k - 1) : T('fac_start')} → ${k < n ? bendName(k) : T('fac_end')}`;
    out += `<option value="${k}" ${k === cur ? 'selected' : ''}>${legShort(k)} · ${esc(where)}</option>`;
  }
  return out;
}

function slot(which: 'a' | 'b', n: number, round: boolean): string {
  const r = studyUI[which];
  const faces: E.FaceId[] = ['T+', 'T-', 'W+', 'W-', 'C0', 'C1'];
  const ok = (f: E.FaceId): boolean => !!r && (f === 'C0' ? r.leg === 0 : f === 'C1' ? r.leg === n : !round);
  const opts = faces.filter(ok).map(f =>
    `<option value="${f}" ${r!.face === f ? 'selected' : ''}>${faceName(f)}</option>`).join('')
    /* la redonda no tiene costados con nombre: el tramo es solo su dirección */
    + (round && r && r.face[0] !== 'C' ? `<option value="${r.face}" selected>${T('fac_dir')}</option>` : '')
    + (round && r && r.face[0] === 'C' ? `<option value="T+">${T('fac_dir')}</option>` : '');
  const armed = studyUI.pick === which;
  const lab = which.toUpperCase();
  return `<div class="faslot ${which}">
    <div class="falab"><b>${lab}</b> <span>${T(which === 'a' ? 'fac_refA' : 'fac_refB')}</span></div>
    <label><span>${T('fac_stretch')}</span><select data-faf="leg:${which}">${legOptions(n, r ? r.leg : null)}</select></label>
    <label><span>${T('fac_face')}</span><select data-faf="face:${which}" ${r ? '' : 'disabled'}>${opts || '<option>—</option>'}</select></label>
    <button type="button" class="btn sm ${armed ? 'pri' : ''}" data-fa="pick:${which}" aria-pressed="${armed}">${
      armed ? T('fac_picking').replace('{x}', lab) : T('fac_pick')}</button>
  </div>`;
}

export function paneFaces(M: Model): string {
  void M;
  const bar = shownBar();
  const n = REF().base.bends.length;
  const round = bar.model.section.kind === 'round';
  const { a, b } = studyUI;
  const x = a && b ? relIn(bar, a, b) : null;

  let between = '';
  if (a && b) {
    const lo = Math.min(a.leg, b.leg), hi = Math.max(a.leg, b.leg);
    const rows = Array.from({ length: hi - lo }, (_, k) => lo + k);
    if (rows.length) {
      const sum = E.sectionValue(bar.model, { id: '', name: '', color: '', invert: false, target: null, tol: null,
        members: rows.map(i => ({ i, k: 1 })) }, bar.valid, sense());
      between = `<div class="hintline">${T('fac_between')} ${esc(rows.map(bendName).join(', '))}${
        x && x.r && fits(bar) ? ` · ${T('sec_sum')} ${sgn(sum.sum, 2)}°` : ''}</div>
        <button type="button" class="btn sm" data-fa="between">${T('fac_toSec')}</button>`;
    } else between = `<div class="hintline">${T('fac_same')}</div>`;
  }

  let result: string;
  if (!a || !b) {
    result = `<div class="emptynote">${T('fac_empty')}</div>
      <button type="button" class="btn sm" data-fa="ends">${T('fac_ends')}</button>`;
  } else {
    const list = SHOWS.map(s => {
      const can = showOk(s, round);
      const on = studyUI.show === s;
      return `<button type="button" role="radio" aria-checked="${on}" class="fares ${on ? 'on' : ''}" data-fa="show:${s}" ${can ? '' : 'disabled'}>
        ${pic(s)}<span class="fatxt"><b>${on ? '● ' : ''}${showName(s)}</b><small>${
          can ? T(`fac_d_${s}` as I18nKey) : T('fac_noRound')}</small></span>
        <span class="faval">${can && x && x.r ? showText(s, x.r[s]) : '—'}</span></button>`;
    }).join('');
    const miss = x && x.missing.length
      ? `<div class="hintline v-warn">${T('sec_missing')} ${esc(x.missing.map(bendName).join(', '))}</div>` : '';
    const field = (k: 'target' | 'tol', label: string): string =>
      `<label class="secnum"><span>${label}</span><input type="text" inputmode="decimal" data-neg="1" data-faf="${k}" value="${esc(studyUI[k])}"></label>`;
    const saved = study().pairs.some(p => p.id === studyUI.pair);
    result = `${miss}<div class="falist" role="radiogroup" aria-label="${esc(T('fac_result'))}">${list}</div>
      ${showOk(studyUI.show, round) ? trioStats(bar, w => { const y = relIn(w, a, b).r; return y ? y[studyUI.show] : null; }, v => showText(studyUI.show, v)) : ''}
      <div class="row mt6">
        <label class="secnum fanm"><span>${T('sec_nameH')}</span><input type="text" data-faf="name" value="${esc(studyUI.name)}"></label>
        ${field('target', T('sec_target'))}${field('tol', T('sec_tol'))}
      </div>
      <div class="row mt6">
        ${saved ? `<button type="button" class="btn sm pri grow" data-fa="update">${T('fac_update')}</button>` : ''}
        <button type="button" class="btn sm grow ${saved ? '' : 'pri'}" data-fa="save">${T(saved ? 'fac_saveNew' : 'fac_save')}</button>
      </div>`;
  }

  const rows = pairRows();
  return `<div class="pane on">
    <div class="grp">${eyebrowH('fac_hf', T('fac_title'), T('fac_help'))}<div class="body">
      ${barPicker('data-faf')}${fitNote(bar)}
      ${round ? `<div class="hintline v-warn" role="note">${T('fac_round')}</div>` : ''}
      <div class="faslots">${slot('a', n, round)}${slot('b', n, round)}</div>
      <div class="row mt6"><button type="button" class="btn sm" data-fa="swap" ${a && b ? '' : 'disabled'}>${T('fac_swap')}</button></div>
      ${between}
    </div></div>
    <div class="grp">${eyebrowH('fac_hr', T('fac_result'), T('fac_resultHelp'))}<div class="body">${result}</div></div>
    <div class="grp">${eyebrowH('fac_hp', T('fac_pairs'), T('sec_allHelp'))}<div class="body">${
      rows.length ? barsTable(rows, 'pair') + exportButtons('data-fa') : `<div class="emptynote">${T('fac_noPairs')}</div>`}</div></div>
  </div>`;
}
/** Para rellenar los campos al volver a abrir un par. */
export const pairDraft = (p: E.StudyPair): void => {
  studyUI.pair = p.id; studyUI.a = { ...p.a }; studyUI.b = { ...p.b }; studyUI.show = p.show;
  studyUI.name = p.name; studyUI.target = nx(p.target); studyUI.tol = nx(p.tol);
};
