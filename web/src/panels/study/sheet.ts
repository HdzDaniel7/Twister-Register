/* =========================================================================
   PESTAÑA «HOJA» — el HTML y el repintado parcial de la cuadrícula.

   La cuadrícula solo pinta la VENTANA visible (con márgenes): 500×52 celdas no
   se pueden montar en un teléfono. El resto del ancho y del alto lo ocupan
   separadores. Mover la selección solo cambia clases; los eventos y las
   ediciones están en app/feat/sheet.ts.
   ========================================================================= */
import * as E from '../../engine.ts';
import type { Sheet } from '../../engine.ts';
import { ST } from '../../state.ts';
import { studyBars, bendName } from '../../studystate.ts';
import { T, LANG } from '../../i18n.ts';
import type { Model } from '../../types.ts';
import { esc, helpBtn, helpBox } from '../fmt.ts';
import { shUI, sheets, curSheet, recalc, valuesOf, decComma, barLabel, BAR_FUNCS } from '../../sheetstate.ts';

export const HEAD_W = 40;
export const rowH = (): number => (ST.phone ? 36 : 26);
const defW = (): number => (ST.phone ? 80 : 84);
export const colW = (s: Sheet, c: number): number => s.widths?.[c] ?? defW();
export const colX = (s: Sheet, c: number): number => {
  let x = HEAD_W;
  for (let i = 0; i < c; i++) x += colW(s, i);
  return x;
};

/** Cuánto se enseña: algo más que lo usado, para escribir más allá y crecer. */
export const dispRows = (s: Sheet): number =>
  Math.min(E.MAX_ROWS, Math.max(s.rows, shUI.act.r + 1, shUI.end.r + 1) + 5);
export const dispCols = (s: Sheet): number =>
  Math.min(E.MAX_COLS, Math.max(s.cols, shUI.act.c + 1, shUI.end.c + 1) + 2);

export const rect = (): { c1: number; r1: number; c2: number; r2: number } => ({
  c1: Math.min(shUI.act.c, shUI.end.c), c2: Math.max(shUI.act.c, shUI.end.c),
  r1: Math.min(shUI.act.r, shUI.end.r), r2: Math.max(shUI.act.r, shUI.end.r),
});

/* ------------------------------------------------------------------ HTML --- */

const act = (id: string, text: string, extra = ''): string =>
  `<button type="button" class="btn sm" data-shact="${id}" ${extra}>${text}</button>`;

function emptyState(): string {
  const cards = [...E.TEMPLATES.map(t => [t.id, E.TPL_KEYS.find(k => k.key === 'tpl.' + t.id)![LANG.cur], 'shDesc_' + t.id]),
    ['blank', T('shBlank'), 'shDesc_blank']];
  return `<div class="grp"><div class="eyebrow hh"><span class="eyt">${T('stSheet')}</span>${helpBtn('sheet')}</div>${
    helpBox('sheet', T('shHelp'))}
    <div class="body"><div class="emptynote">${T('shEmpty')}</div>
      <div class="shcards">${cards.map(([id, name, desc]) =>
        `<button type="button" class="btn shcard" data-shnew="${id}"><b>${esc(name as string)}</b><span>${T(desc as 'shDesc_blank')}</span></button>`).join('')}</div>
      <div class="shrow">${act('import', T('shImport'))}</div></div></div>`;
}
const opt = (v: string, label: string, sel: string): string =>
  `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(label)}</option>`;

/** Qué argumentos pide cada dato del diálogo. */
export const INS_NEEDS: Record<string, { bend?: true; bar?: true; sec?: true; pair?: true }> =
  Object.fromEntries(BAR_FUNCS.map(f => [f.name, {
    ...(f.args.startsWith('i') ? { bend: true } : {}),
    ...(f.args.includes('barra') ? { bar: true } : {}),
    ...(f.name === 'SECCION' ? { sec: true } : {}),
    ...(f.name === 'PAR' ? { pair: true } : {}),
  }]));

function insertBox(M: Model): string {
  const u = shUI.ins, need = INS_NEEDS[u.fn] || {};
  const meas = u.fn === 'MEDIDO' || u.fn === 'DESV';
  const bars = studyBars().filter(b => !meas || b.kind === 'meas');
  if (u.bar && !bars.some(b => barLabel(b) === u.bar)) u.bar = '';
  const sel = (id: string, label: string, options: string): string =>
    `<label><span>${label}</span><select data-shi="${id}">${options}</select></label>`;
  const names = (list: { name: string }[], cur: string): string =>
    list.map(x => opt(x.name, x.name, cur)).join('');
  const st = ST.ext.study;
  const missing = (need.sec && !st.sections.length) || (need.pair && !st.pairs.length);
  return `<div class="shins" role="group" aria-label="${esc(T('shInsert'))}">
    ${sel('fn', T('shData'), BAR_FUNCS.map(f => opt(f.name, `${f.name} — ${T(('shFn_' + f.name) as 'shFn_PAR')}`, u.fn)).join(''))}
    ${need.bend ? sel('bend', T('shBend'), M.bends.map((_, i) =>
      opt(String(i + 1), `${i + 1} · ${bendName(i)}`, String(u.bend))).join('')) : ''}
    ${need.sec ? sel('sec', T('shSec'), names(st.sections, u.sec)) : ''}
    ${need.pair ? sel('pair', T('shPair'), names(st.pairs, u.pair)) : ''}
    ${need.bar ? sel('bar', T('shBar'), opt('', T(meas ? 'shBarMeas' : 'shBarAct'), u.bar)
      + bars.map(b => opt(barLabel(b), barLabel(b), u.bar)).join('')) : ''}
    <div class="shrow">${act('ins-ok', T('shWrite'), missing ? 'disabled' : '')}${act('ins-close', T('shClose'))}
      ${missing ? `<span class="hintline">${T(need.sec ? 'shNoSec' : 'shNoPair')}</span>` : ''}</div></div>`;
}

function tools(s: Sheet): string {
  const locked = !!s.guide, hasIn = !!s.inputs?.length;
  const why = locked ? `disabled title="${esc(T('shLocked'))}"` : '';
  return `<div class="shtools">
    ${act('insert', T('shInsert'), `aria-expanded="${shUI.insert}"`)}
    ${act('dump', T('shDump'), why)}
    ${act('menu', T('shCells'), 'aria-haspopup="menu"')}
    ${act('mark', T('shMark'), why)}
    ${act('guide', (locked ? '■ ' : '□ ') + T('shOnly'), `aria-pressed="${locked}" ${hasIn || locked ? '' : `disabled title="${esc(T('shNoInputs'))}"`}`)}
    ${act('clearin', T('shClearIn'), hasIn ? '' : `disabled title="${esc(T('shNoInputs'))}"`)}
    ${act('csv', 'CSV')}
    ${act('export', T('shExport'))}
    ${act('import', T('shImport'))}
    ${helpBtn('sheet')}
  </div>${helpBox('sheet', T('shHelp'))}`;
}

function tabsHtml(s: Sheet): string {
  const all = sheets(), i = all.indexOf(s), full = all.length >= E.MAX_SHEETS;
  if (shUI.confirmDel) {
    return `<span class="shconfirm">${T('shDelAsk').replace('{n}', () => esc(s.name))}</span>${
      act('del-yes', T('shDelete'))}${act('del-no', T('shCancel'))}`;
  }
  return `<div class="shlist" role="tablist">${all.map(x => shUI.renaming === x.id
    ? `<input type="text" data-shn="${esc(x.id)}" value="${esc(x.name)}" maxlength="40" aria-label="${esc(T('shRename'))}">`
    : `<button type="button" role="tab" aria-selected="${x === s}" class="shtab${x === s ? ' on' : ''}" data-shtab="${esc(x.id)}">${esc(x.name)}</button>`).join('')}</div>
    <div class="shops">${act('new', '+', `aria-label="${esc(T('shNew'))}" title="${esc(T('shNew'))}" ${full ? 'disabled' : ''}`)}
    ${act('rename', T('shRename'))}${act('dup', T('shDup'), full ? 'disabled' : '')}
    ${act('left', '◀', `aria-label="${esc(T('shMoveL'))}" title="${esc(T('shMoveL'))}" ${i <= 0 ? 'disabled' : ''}`)}
    ${act('right', '▶', `aria-label="${esc(T('shMoveR'))}" title="${esc(T('shMoveR'))}" ${i >= all.length - 1 ? 'disabled' : ''}`)}
    ${act('del', T('shDelete'))}</div>`;
}

const KEYS = ['=', '(', ')', ';', '$', ':', '±', '✓', '✕'];

export function paneSheet(M: Model): string {
  const s = curSheet();
  if (!s) return `<div class="pane on">${emptyState()}</div>`;
  recalc();
  return `<div class="pane on shpane">${tools(s)}${shUI.insert ? insertBox(M) : ''}
    <div class="shbar"><output class="shref" aria-label="${esc(T('shCell'))}"></output><span class="shfx" aria-hidden="true">fx</span>
      <input type="text" data-shf="bar" maxlength="${E.MAX_TEXT}" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="${esc(T('shBarLbl'))}"></div>
    <div class="shhint" aria-live="polite"></div>
    <div class="shkeys">${KEYS.map(k => `<button type="button" class="btn sm" data-shkey="${k}" tabindex="-1"${
      k === '✓' ? ` aria-label="${esc(T('shOk'))}"` : k === '✕' ? ` aria-label="${esc(T('shCancel'))}"` : ''}>${k}</button>`).join('')}</div>
    <div class="shscroll" tabindex="-1" data-shgrid style="--shrow:${rowH()}px">
      <div class="shinner">
        <table class="shtable" data-grid="off" role="grid" aria-label="${esc(s.name)}"></table>
        <input type="text" class="shed" data-shf="cell" maxlength="${E.MAX_TEXT}" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="${esc(T('shCell'))}">
        <span class="shfill" data-shfill aria-hidden="true"></span>
      </div>
    </div>
    <div class="shtabs">${tabsHtml(s)}</div></div>`;
}

/* ------------------------------------------------------------ cuadrícula --- */

export const gridEl = (): HTMLElement | null => document.querySelector<HTMLElement>('#panes .shscroll');

type Win = { c0: number; c1: number; r0: number; r1: number; cols: number; rows: number };
let win: Win = { c0: 0, c1: 0, r0: 0, r1: 0, cols: 0, rows: 0 };

/** La parte que se ve, sin márgenes (c1 y r1 excluidos). */
function visible(s: Sheet, el: HTMLElement): { c0: number; c1: number; r0: number; r1: number } {
  const h = el.clientHeight || 500, w = el.clientWidth || 760, RH = rowH();
  const cols = dispCols(s), rows = dispRows(s);
  const r0 = Math.min(rows - 1, Math.max(0, Math.floor(el.scrollTop / RH)));
  let x = HEAD_W, c0 = 0;
  while (c0 < cols - 1 && x + colW(s, c0) <= el.scrollLeft + HEAD_W) x += colW(s, c0++);
  let c1 = c0;
  while (c1 < cols && x < el.scrollLeft + w) x += colW(s, c1++);
  return { c0, c1, r0, r1: Math.min(rows, r0 + Math.ceil(h / RH)) };
}

/** ¿Lo visible se salió de lo pintado? */
export function gridStale(): boolean {
  const s = curSheet(), el = gridEl();
  if (!s || !el) return false;
  const v = visible(s, el);
  return v.c0 < win.c0 || v.c1 > win.c1 || v.r0 < win.r0 || v.r1 > win.r1 || win.cols !== dispCols(s) || win.rows !== dispRows(s);
}

function cellHtml(s: Sheet, c: number, r: number, comma: boolean): { text: string; cls: string; title: string } {
  const ref = E.refName(c, r), v = valuesOf(s.id).get(ref);
  if (!v) return { text: '', cls: '', title: '' };
  if (v.err) return { text: v.err, cls: 'err', title: T(errKey(v.err)) };
  if (typeof v.v === 'number') return { text: E.fmtCell({ v: +v.v.toFixed(4) }, undefined, comma), cls: 'n', title: '' };
  return { text: E.fmtCell(v, undefined, comma), cls: typeof v.v === 'boolean' ? 'n' : '', title: '' };
}
export const errKey = (e: E.CellError): 'shErr_ND' =>
  ('shErr_' + ({ '#REF!': 'REF', '#DIV/0!': 'DIV', '#NOMBRE?': 'NOM', '#VALOR!': 'VAL', '#CICLO!': 'CIC', '#N/D': 'ND' } as const)[e]) as 'shErr_ND';

export function paintGrid(): void {
  const s = curSheet(), el = gridEl();
  if (!s || !el) return;
  const t = el.querySelector('table')!, RH = rowH(), comma = decComma();
  const cols = dispCols(s), rows = dispRows(s), v = visible(s, el);
  win = { cols, rows, c0: Math.max(0, v.c0 - 3), c1: Math.min(cols, v.c1 + 3), r0: Math.max(0, v.r0 - 8), r1: Math.min(rows, v.r1 + 8) };
  const left = colX(s, win.c0) - HEAD_W, right = colX(s, cols) - colX(s, win.c1);
  const ws: number[] = [];
  for (let c = win.c0; c < win.c1; c++) ws.push(colW(s, c));
  const inputs = new Set(s.inputs || []);
  let h = `<colgroup><col style="width:${HEAD_W}px"><col style="width:${left}px">${
    ws.map(w => `<col style="width:${w}px">`).join('')}<col style="width:${right}px"></colgroup>`;
  h += `<thead><tr><th class="shcorner" data-shh="all" scope="col" aria-label="${esc(T('shAll'))}"></th><th class="shgap"></th>`;
  for (let c = win.c0; c < win.c1; c++) {
    h += `<th scope="col" data-shh="c${c}">${E.colName(c)}<span class="shrz" data-shrz="${c}" aria-hidden="true"></span></th>`;
  }
  h += '<th class="shgap"></th></tr></thead><tbody>';
  const spacer = (n: number): string => n > 0
    ? `<tr aria-hidden="true"><td class="shgap" colspan="${ws.length + 3}" style="height:${n * RH}px"></td></tr>` : '';
  h += spacer(win.r0);
  for (let r = win.r0; r < win.r1; r++) {
    h += `<tr><th scope="row" data-shh="r${r}">${r + 1}</th><td class="shgap"></td>`;
    for (let c = win.c0; c < win.c1; c++) {
      const x = cellHtml(s, c, r, comma), isIn = inputs.has(E.refName(c, r));
      h += `<td data-shc="${c},${r}" class="${x.cls}${isIn ? ' in' : ''}"${x.title ? ` title="${esc(x.title)}"` : ''}${
        isIn ? ` aria-label="${esc(T('shInput') + ' ' + E.refName(c, r) + ': ' + x.text)}"` : ''}>${esc(x.text)}</td>`;
    }
    h += '<td class="shgap"></td></tr>';
  }
  h += spacer(rows - win.r1) + '</tbody>';
  t.style.width = colX(s, cols) + 'px';
  t.innerHTML = h;
  markSel();
}

/** Las referencias de una fórmula que apuntan a ESTA hoja, como rectángulos. */
export function refsIn(text: string, s: Sheet): { c1: number; r1: number; c2: number; r2: number }[] {
  if (!text.startsWith('=')) return [];
  const out: { c1: number; r1: number; c2: number; r2: number }[] = [];
  const re = /(?:'((?:[^']|'')*)'!|([\p{L}_][\p{L}\p{N}_]*)!)?(\$?[A-Za-z]{1,2}\$?\d{1,7})(?:\s*:\s*(\$?[A-Za-z]{1,2}\$?\d{1,7}))?(?![\p{L}\p{N}_(])/gu;
  for (const m of text.replace(/"[^"]*"/g, '""').matchAll(re)) {
    const sheet = m[1] ?? m[2];
    if (sheet && sheet.toLowerCase() !== s.name.toLowerCase()) continue;
    const a = E.parseRef(m[3].replace(/\$/g, '')), b = m[4] ? E.parseRef(m[4].replace(/\$/g, '')) : a;
    if (a && b) out.push({ c1: Math.min(a.c, b.c), c2: Math.max(a.c, b.c), r1: Math.min(a.r, b.r), r2: Math.max(a.r, b.r) });
  }
  return out;
}

/** Selección, referencias resaltadas y tirador: solo clases y posiciones. */
export function markSel(): void {
  const s = curSheet(), el = gridEl();
  if (!s || !el) return;
  const q = rect(), a = shUI.act, many = q.c1 !== q.c2 || q.r1 !== q.r2;
  const text = shUI.edit ? shUI.edit.text : s.cells[E.refName(a.c, a.r)] || '';
  const refs = refsIn(text, s);
  for (const td of el.querySelectorAll<HTMLElement>('td[data-shc]')) {
    const [c, r] = td.dataset.shc!.split(',').map(Number);
    const k = refs.findIndex(x => c >= x.c1 && c <= x.c2 && r >= x.r1 && r <= x.r2);
    const on = c === a.c && r === a.r;
    td.classList.toggle('act', on);
    td.classList.toggle('sel', many && c >= q.c1 && c <= q.c2 && r >= q.r1 && r <= q.r2);
    td.classList.remove('ref0', 'ref1', 'ref2');
    if (k >= 0) td.classList.add('ref' + (k % 3));
    td.setAttribute('aria-selected', String(on));
  }
  for (const th of el.querySelectorAll<HTMLElement>('th[data-shh]')) {
    const h = th.dataset.shh!, i = +h.slice(1);
    th.classList.toggle('on', h[0] === 'c' ? i >= q.c1 && i <= q.c2 : h[0] === 'r' && i >= q.r1 && i <= q.r2);
  }
  placeEditor();
}

/** El campo de la celda (sobre la activa), el tirador y la barra de fórmula. */
export function placeEditor(): void {
  const s = curSheet(), el = gridEl();
  if (!s || !el) return;
  const RH = rowH(), a = shUI.act, q = rect(), ed = shUI.edit;
  const cell = el.querySelector<HTMLInputElement>('.shed')!;
  const bar = document.querySelector<HTMLInputElement>('#panes [data-shf="bar"]')!;
  const ref = E.refName(a.c, a.r), raw = s.cells[ref] || '';
  const locked = !!s.guide && !(s.inputs || []).includes(ref);
  cell.style.left = colX(s, a.c) + 'px';
  cell.style.top = RH * (a.r + 1) + 'px';
  cell.style.height = RH + 'px';
  const inCell = !!ed && ed.where === 'cell';
  cell.classList.toggle('on', inCell);
  cell.style.width = (inCell ? Math.max(colW(s, a.c), Math.min(420, ed!.text.length * 8 + 24)) : colW(s, a.c)) + 'px';
  cell.readOnly = bar.readOnly = locked;
  const want = ed ? ed.text : raw;
  if (cell.value !== (inCell ? want : '')) cell.value = inCell ? want : '';
  if (bar.value !== want) bar.value = want;
  const range = q.c1 !== q.c2 || q.r1 !== q.r2;
  document.querySelector('#panes .shref')!.textContent = range ? E.refName(q.c1, q.r1) + ':' + E.refName(q.c2, q.r2) : ref;
  const fill = el.querySelector<HTMLElement>('.shfill')!;
  fill.hidden = !!ed || !!s.guide;
  fill.style.left = colX(s, q.c2 + 1) + 'px';
  fill.style.top = RH * (q.r2 + 2) + 'px';
}

/** Deja a la vista la celda (la activa o la esquina de la selección). */
export function reveal(p: { c: number; r: number }): void {
  const s = curSheet(), el = gridEl();
  if (!s || !el || !el.clientHeight) return;
  const RH = rowH(), top = p.r * RH, x = colX(s, p.c) - HEAD_W, w = colW(s, p.c);
  if (top < el.scrollTop) el.scrollTop = top;
  else if (top + 2 * RH > el.scrollTop + el.clientHeight) el.scrollTop = top + 2 * RH - el.clientHeight;
  if (x < el.scrollLeft) el.scrollLeft = x;
  else if (HEAD_W + x + w > el.scrollLeft + el.clientWidth) el.scrollLeft = Math.min(x, HEAD_W + x + w - el.clientWidth);
}

/** La línea de ayuda la escribe quien atiende el teclado (app/feat/sheet.ts),
 *  que sabe qué se está tecleando. */
export const shHooks: { hint(): void } = { hint: () => { /* sin enganchar */ } };

/** Tras `renderRight()`: repone el desplazamiento, la ventana y el foco. */
export function sheetAfterRender(): void {
  const s = curSheet(), el = gridEl();
  if (!s || !el) return;
  const keep = shUI.scroll[s.id];
  paintGrid();
  if (keep) { el.scrollLeft = keep.x; el.scrollTop = keep.y; if (gridStale()) paintGrid(); }
  if (shUI.edit) {
    const f = document.querySelector<HTMLInputElement>(`#panes [data-shf="${shUI.edit.where}"]`);
    f?.focus({ preventScroll: true });
  } else if (shUI.focused && !shUI.renaming) {
    (shUI.touch ? el : el.querySelector<HTMLElement>('.shed')!).focus({ preventScroll: true });
  }
  shHooks.hint();
}
