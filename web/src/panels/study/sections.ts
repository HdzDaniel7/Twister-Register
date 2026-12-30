/* =========================================================================
   PESTAÑA «SECCIONES» — los grupos de dobleces que define quien mide, con su
   suma con signo, las operaciones entre ellos y la tabla de TODAS las barras
   medidas con las mismas definiciones.

   La tabla de barras la usa también «Caras y planos» (mismas columnas), por eso
   sale de aquí. Los clics y los cambios se atienden en app/feat/sections.ts.
   ========================================================================= */
import * as E from '../../engine.ts';
import { T } from '../../i18n.ts';
import { ST, REF } from '../../state.ts';
import type { Model } from '../../types.ts';
import { study, sense, studyBars, studyUI, shownBar, trioOf, bendName, legShort, fits, validIn, sectionIn } from '../../studystate.ts';
import type { Bar } from '../../studystate.ts';
import { fx, nx, sgn, esc, safeColor, eyebrowH } from '../fmt.ts';

/** Una fila de la tabla de barras: qué se mide y contra qué se juzga. */
export type BarRow = {
  id: string; name: string;
  /** celda de nombre ya pintada (botones incluidos) */
  head: string;
  target: number | null; tol: number | null; angular: boolean;
  value: (b: Bar) => { v: number | null; missing: number[] };
};

export const secName = (s: E.StudySection): string => s.name || s.id;

export const sectionRows = (): BarRow[] => {
  const st = study();
  const secs: BarRow[] = st.sections.map(s => ({
    id: s.id, name: secName(s),
    head: `<span class="faswatch" style="background:${safeColor(s.color)}"></span>${esc(secName(s))}`,
    target: s.target, tol: s.tol, angular: false, value: b => sectionIn(b, s),
  }));
  const combos: BarRow[] = st.combos.map(c => ({
    id: c.id, name: c.name || c.id, head: `<span class="secmark" aria-hidden="true">Σ</span> ${esc(c.name || c.id)}`,
    target: c.target, tol: c.tol, angular: false,
    value: b => {
      const r = E.comboValue(b.model, c, st.sections, validIn(b), sense());
      const missing = new Set(r.missing);
      for (const t of c.terms) {
        const s = st.sections.find(x => x.id === t.sec);
        if (s && t.k) sectionIn(b, s).missing.forEach(i => missing.add(i));
      }
      return { v: missing.size || !c.terms.length ? null : r.sum, missing: [...missing].sort((x, y) => x - y) };
    },
  }));
  return [...secs, ...combos];
};

const noFit = (b: Bar): string => T('sec_nofit').replace('{n}', String(b.model.bends.length))
  .replace('{m}', String(REF().base.bends.length));
/** El aviso para la barra que se está mirando; vacío si casa. */
export const fitNote = (b: Bar): string => (fits(b) ? '' : `<div class="hintline v-warn">${noFit(b)}</div>`);
const kindName = (b: Bar): string =>
  T(b.kind === 'design' ? 'sec_design' : b.kind === 'board' ? 'sec_board' : b.kind === 'comp' ? 'sec_comp' : 'sec_piece');

/** Los valores de una fila en todas las barras y la estadística de las medidas. */
export function rowData(row: BarRow, bars: Bar[]): { cells: ReturnType<BarRow['value']>[]; st: E.LotStats } {
  const cells = bars.map(b => row.value(b));
  const st = E.lotStats(cells.filter((_, i) => bars[i].kind === 'meas').map(c => c.v), row.target, row.tol);
  return { cells, st };
}
const rangeOf = (st: E.LotStats): number | null => (st.n ? st.max! - st.min! : null);

export function barsTable(rows: BarRow[], what: 'sec' | 'pair'): string {
  const bars = studyBars();
  const body = rows.map(row => {
    const { cells, st } = rowData(row, bars);
    const tds = cells.map((c, k) => {
      if (c.v === null) {
        const miss = c.missing.length && fits(bars[k])
          ? `<span class="secmiss">${T('sec_missing')} ${esc(c.missing.map(bendName).join(', '))}</span>` : '';
        return `<td class="v-dim">—${miss}</td>`;
      }
      const j = E.judge(c.v, row.target, row.tol, row.angular);
      return `<td class="${j ? (j.ok ? 'v-ok' : 'v-bad') : ''}">${fx(c.v, 2)}${
        /* fuera de tolerancia ya lleva el «!!» de .v-bad */
        j?.ok ? `<span class="secj" role="img" aria-label="${esc(T('sec_in'))}">✓</span>` : ''}</td>`;
    }).join('');
    return `<tr data-row="${row.id}"><th scope="row">${row.head}</th>${tds}<td class="secstat">${fx(st.mean, 2)}</td><td>${
      fx(st.sd, 3)}</td><td>${fx(rangeOf(st), 2)}</td></tr>`;
  }).join('');
  const head = bars.map(b => `<th scope="col"><span class="secbar">${esc(b.name)}</span><span class="seckind">${
    kindName(b)}</span>${fits(b) ? '' : `<span class="secmiss">${noFit(b)}</span>`}</th>`).join('');
  return `<div class="tw"><table class="secbars" data-bars="${what}"><thead><tr><th scope="col">${T('sec_what')}</th>${head}
      <th scope="col" class="secstat">${T('sec_mean')}</th><th scope="col"><span class="u">σ</span></th><th scope="col">${T('sec_range')}</th></tr></thead>
      <tbody>${body}</tbody></table></div>`;
}

/** La misma tabla como matriz de texto, para copiar y para el CSV. Los nombres
 *  que Excel tomaría por fórmula llevan un apóstrofo delante. */
export function barsMatrix(rows: BarRow[]): string[][] {
  const bars = studyBars();
  const safe = (s: string): string => (/^[=+\-@]/.test(s) ? `'${s}` : s);
  const num = (v: number | null, d: number): string => (v === null ? '' : v.toFixed(d));
  return [
    [T('sec_what'), ...bars.map(b => safe(`${b.name} (${kindName(b)})`)), T('sec_mean'), 'σ', T('sec_range')],
    ...rows.map(row => {
      const { cells, st } = rowData(row, bars);
      return [safe(row.name), ...cells.map(c => num(c.v, 3)), num(st.mean, 3), num(st.sd, 3), num(rangeOf(st), 3)];
    }),
  ];
}

export const exportButtons = (attr: 'data-se' | 'data-fa'): string =>
  `<div class="row mt6"><button type="button" class="btn sm" ${attr}="copy">${T('sec_copy')}</button>
    <button type="button" class="btn sm" ${attr}="csv">CSV</button>
    <span class="secmsg" data-msg="${attr}" role="status"></span></div>`;

/** Diseño, real y compensado de una misma medida, uno al lado del otro. Nada si
 *  solo hay diseño: repetiría la cifra de arriba. */
export function trioStats(bar: Bar, value: (b: Bar) => number | null, text: (v: number) => string): string {
  const { design, real, comp } = trioOf(bar);
  if (!real && !comp) return '';
  const one = (cls: string, key: 'sec_design' | 'sec_real' | 'sec_comp', b: Bar | null): string => {
    const v = b ? value(b) : null;
    return `<div class="stat ${cls}" data-trio="${cls}"><div class="k">${T(key)}</div><div class="v">${v === null ? '—' : text(v)}</div>${
      b && cls !== 'tdes' ? `<div class="trioof">${esc(b.name)}</div>` : ''}</div>`;
  };
  return `<div class="stats secstats trio" role="group" aria-label="${esc(T('sec_trio'))}">${
    one('tdes', 'sec_design', design)}${one('treal', 'sec_real', real)}${one('tcomp', 'sec_comp', comp)}</div>`;
}

/** De qué barra son las cifras de arriba y del 3D. */
export function barPicker(attr: 'data-sef' | 'data-faf'): string {
  const cur = shownBar().key;
  return `<label class="row secpick"><span>${T('sec_from')}</span><select ${attr}="bar">${studyBars().map(b =>
    `<option value="${b.key}" ${b.key === cur ? 'selected' : ''}>${esc(b.name)} — ${kindName(b)}</option>`).join('')}</select></label>${
    shownBar().kind === 'design' ? `<div class="hintline" data-secdesign>${T(ST.datasets.length ? 'sec_isDesign' : 'sec_noPiece')}</div>` : ''}`;
}

/* ----------------------------------------------------------- sentidos ---- */
function senseBox(bar: Bar): string {
  const st = study();
  const seg = (which: 'flat' | 'edge', cur: 1 | -1, opts: [1 | -1, string][]): string =>
    `<div class="secsense"><span>${T(which === 'flat' ? 'sec_plusFlat' : 'sec_plusEdge')}</span>
      <span class="seg" role="group" aria-label="${esc(T(which === 'flat' ? 'sec_plusFlat' : 'sec_plusEdge'))}">${
      opts.map(([v, lab]) => `<button type="button" class="${cur === v ? 'on' : ''}" aria-pressed="${cur === v}"
        data-se="sense:${which}:${v}">${cur === v ? '● ' : '○ '}${lab}</button>`).join('')}</span></div>`;
  const live = E.bendClasses(bar.model, sense()).map(c => {
    const miss = bar.valid && bar.valid[c.i] === false;
    return `<span class="seclive"><b>${esc(bendName(c.i))}</b> ${c.ori} ${miss ? '—' : sgn(c.signed, 1) + '°'}</span>`;
  }).join('');
  /* «+» de canto = hacia la cara canto − (ver el signo de `relate`) */
  return seg('flat', st.plusFlat, [[1, T('fac_fTp')], [-1, T('fac_fTm')]])
    + seg('edge', st.plusEdge, [[1, T('fac_fWm')], [-1, T('fac_fWp')]])
    + `<div class="secliverow" aria-live="polite">${live}</div>`;
}

/* ----------------------------------------------------------- secciones --- */
const numField = (field: string, val: number | null, label: string): string =>
  `<label class="secnum"><span>${label}</span><input type="text" inputmode="decimal" data-neg="1"
    data-sef="${field}" value="${nx(val)}"></label>`;

function card(s: E.StudySection, bar: Bar, on: boolean): string {
  const ref = REF().base;
  const cls = E.bendClasses(ref, sense());
  const chips = cls.map(c => {
    const m = s.members.find(x => x.i === c.i);
    const k = m ? m.k : 0;
    const state = !k ? T('sec_off') : k > 0 ? T('sec_adds') : T('sec_subs');
    const mark = !k ? '' : k === 1 ? '+' : k === -1 ? '−' : `×${nx(k, 0)}`;
    return `<button type="button" class="secchip ${!k ? '' : k > 0 ? 'plus' : 'minus'}" data-se="chip:${s.id}:${c.i}"
      aria-label="${esc(`${bendName(c.i)} ${c.ori === 'W' ? T('sec_edgeK') : T('sec_flatK')}: ${state}`)}">
      <span>${esc(bendName(c.i))} <i class="ori ${c.ori}">${c.ori}</i></span><b>${mark || '·'}</b></button>`;
  }).join('');

  const r = E.sectionValue(bar.model, s, validIn(bar), sense());
  const val = sectionIn(bar, s);
  const j = E.judge(val.v, s.target, s.tol);
  const stat = (k: string, v: string, c = ''): string =>
    `<div class="stat"><div class="k">${k}</div><div class="v ${c}">${v}</div></div>`;
  let notes = '';
  if (!fits(bar)) notes += fitNote(bar);
  else if (val.missing.length) notes += `<div class="hintline v-warn">${T('sec_missing')} ${esc(val.missing.map(bendName).join(', '))}</div>`;
  else if (r.real && r.count && !r.exact) {
    const own = s.members.map(m => m.i);
    const lo = Math.min(...own), hi = Math.max(...own) + 1;
    /* entre DIRECCIONES de los tramos: entre normales, dos dobleces de canto dan 0 */
    const dir = E.planeOf(bar.model, { leg: lo, face: 'T+' }).u
      .angleTo(E.planeOf(bar.model, { leg: hi, face: 'T+' }).u) * E.R2D;
    notes += `<div class="hintline secnot" role="note">${T(Math.abs(dir - Math.abs(r.sum)) < .01 ? 'sec_notTwist' : 'sec_notReal')
      .replace('{s}', fx(r.sum, 2)).replace('{r}', fx(dir, 2))
      .replace('{a}', legShort(lo)).replace('{b}', legShort(hi))}</div>`;
  }
  if (j) notes += `<div class="hintline ${j.ok ? 'v-ok' : 'v-bad'}">${T(j.ok ? 'sec_in' : 'sec_out')} · ${
    T('sec_dev')} ${sgn(j.dev, 2)}°</div>`;

  return `<div class="seccard ${on ? 'on' : ''}" data-card="${s.id}">
    <div class="row sechead">
      <input type="color" data-sef="color:${s.id}" value="${safeColor(s.color)}" aria-label="${esc(T('sec_color'))}">
      <input type="text" class="secname" data-sef="name:${s.id}" value="${esc(s.name)}" placeholder="${esc(T('sec_nameH'))}" aria-label="${esc(T('sec_nameH'))}">
      <button type="button" class="btn sm" data-se="show:${s.id}" aria-pressed="${on}">${on ? '● ' : '○ '}${T('sec_in3d')}</button>
    </div>
    <div class="secchips">${chips || `<span class="hintline">${T('sec_noBends')}</span>`}</div>
    <div class="row">
      <button type="button" class="btn sm" data-se="allT:${s.id}">${T('sec_allFlat')}</button>
      <button type="button" class="btn sm" data-se="allW:${s.id}">${T('sec_allEdge')}</button>
      <label class="secnum secrange"><span>${T('sec_rangeSel')}</span><input type="text" data-sef="range:${s.id}"
        class="${studyUI.range[s.id] ? 'badcell' : ''}" value="${esc(studyUI.range[s.id] || '')}" placeholder="3-7, 9"></label>
    </div>
    ${studyUI.range[s.id] ? `<div class="hintline v-bad" role="alert">${T('sec_rangeBad')}</div>` : ''}
    <div class="stats secstats">
      ${stat(T('sec_sum'), val.v === null ? '—' : `${sgn(val.v, 2)}<span class="u">°</span>`, j ? (j.ok ? 'v-ok' : 'v-bad') : '')}
      ${stat(T('sec_pos'), val.v === null ? '—' : sgn(r.pos, 2))}
      ${stat(T('sec_neg'), val.v === null ? '—' : sgn(r.neg, 2))}
    </div>
    ${trioStats(bar, b => sectionIn(b, s).v, v => `${sgn(v, 2)}°`)}
    ${notes}
    <div class="row">
      ${numField(`target:${s.id}`, s.target, T('sec_target'))}${numField(`tol:${s.id}`, s.tol, T('sec_tol'))}
      <span class="secgap"></span>
      <button type="button" class="btn sm" data-se="inv:${s.id}" aria-pressed="${s.invert}">${s.invert ? '● ' : ''}${T('sec_invert')}</button>
      <button type="button" class="btn sm" data-se="dup:${s.id}">${T('sec_dup')}</button>
      <button type="button" class="btn sm" data-se="del:${s.id}">${T('sec_del')}</button>
    </div>
  </div>`;
}

/* ---------------------------------------------------------- operaciones -- */
function combosTable(bar: Bar): string {
  const st = study();
  if (!st.sections.length) {
    return `<div class="emptynote">${T('sec_comboNeeds')}</div>
      <button type="button" class="btn sm" disabled>${T('sec_newCombo')}</button>`;
  }
  const add = `<button type="button" class="btn sm mt6" data-se="cnew">${T('sec_newCombo')}</button>`;
  if (!st.combos.length) return `<div class="emptynote">${T('sec_comboEmpty')}</div>${add}`;
  const row = sectionRows();
  const body = st.combos.map(c => {
    const val = row.find(r => r.id === c.id)!.value(bar);
    const j = E.judge(val.v, c.target, c.tol);
    const factors = st.sections.map(s => {
      const t = c.terms.find(x => x.sec === s.id);
      return `<td><input type="text" inputmode="decimal" data-neg="1" class="secfac" data-sef="fac:${c.id}:${s.id}"
        value="${t ? nx(t.k, 0) : ''}" aria-label="${esc(T('sec_factor') + ' ' + secName(s))}"></td>`;
    }).join('');
    const formula = c.terms.map((t, i) => {
      const s = st.sections.find(x => x.id === t.sec);
      const k = Math.abs(t.k) === 1 ? '' : `${nx(Math.abs(t.k), 0)}·`;
      return `${t.k < 0 ? '− ' : i ? '+ ' : ''}${k}${esc(s ? secName(s) : t.sec)}`;
    }).join(' ');
    return `<tr><td><input type="text" class="secname" data-sef="cname:${c.id}" value="${esc(c.name)}" placeholder="${c.id}" aria-label="${esc(T('sec_nameH'))}">
      <span class="secformula">${formula}</span></td>${factors}
      <td class="${j ? (j.ok ? 'v-ok' : 'v-bad') : ''}">${val.v === null ? '—' : sgn(val.v, 2)}${j?.ok ? ' ✓' : ''}</td>
      <td><input type="text" inputmode="decimal" data-neg="1" class="secfac" data-sef="ctarget:${c.id}" value="${nx(c.target)}" aria-label="${esc(T('sec_target'))}"></td>
      <td><input type="text" inputmode="decimal" class="secfac" data-sef="ctol:${c.id}" value="${nx(c.tol)}" aria-label="${esc(T('sec_tol'))}"></td>
      <td><button type="button" class="xbtn" data-se="cdel:${c.id}" aria-label="${esc(T('sec_del'))}">✕</button></td></tr>`;
  }).join('');
  return `<div class="tw"><table class="seccombos"><thead><tr><th scope="col">${T('sec_nameH')}</th>${st.sections.map(s =>
    `<th scope="col"><span class="faswatch" style="background:${safeColor(s.color)}"></span>${esc(secName(s))}</th>`).join('')}
    <th scope="col">${T('sec_result')}</th><th scope="col">${T('sec_target')}</th><th scope="col">${T('sec_tol')}</th>
    <th scope="col" aria-label="${esc(T('sec_del'))}"></th></tr></thead><tbody>${body}</tbody></table></div>${add}`;
}

export function paneSections(M: Model): string {
  void M;
  const st = study();
  const bar = shownBar();
  const sel = st.sections.find(s => s.id === studyUI.sec) || st.sections[0];
  if (ST.tab === 'ssec' && sel) studyUI.sec = sel.id;
  const rows = sectionRows();
  const tools = `<div class="row"><button type="button" class="btn sm" data-se="new">${T('sec_new')}</button>
    <button type="button" class="btn sm" data-se="auto">${T('sec_auto')}</button></div>`;
  const cards = st.sections.length
    ? tools + st.sections.map(s => card(s, bar, s.id === studyUI.sec)).join('')
    : `<div class="emptynote">${T('sec_empty')}</div>${tools}`;

  return `<div class="pane on">
    <div class="grp">${eyebrowH('sec_hs', T('sec_senses'), T('sec_sensesHelp'))}<div class="body">
      ${barPicker('data-sef')}${senseBox(bar)}</div></div>
    <div class="grp">${eyebrowH('sec_hl', T('sec_title'), T('sec_help'))}<div class="body">${cards}</div></div>
    <div class="grp">${eyebrowH('sec_hc', T('sec_combos'), T('sec_combosHelp'))}<div class="body">${combosTable(bar)}</div></div>
    <div class="grp">${eyebrowH('sec_hb', T('sec_all'), T('sec_allHelp'))}<div class="body">${
      rows.length ? barsTable(rows, 'sec') + exportButtons('data-se') : `<div class="emptynote">${T('sec_allEmpty')}</div>`}</div></div>
  </div>`;
}
