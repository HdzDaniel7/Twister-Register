/* =========================================================================
   LA HOJA COMO EXCEL — teclado, ratón, dedo, portapapeles y operaciones.

   La cuadrícula se maneja sola (no son campos en una tabla, así que
   app/events/grid.ts no la toca). En PC el teclado vive en un campo invisible
   sobre la celda activa: así los acentos con tecla muerta y el portapapeles
   funcionan. Con el dedo el foco va a la cuadrícula, o saldría el teclado del
   teléfono en cada toque.

   Cada edición confirmada es UN paso de deshacer (`editExt` sin repintar) y
   repinta solo la cuadrícula: la pieza y el 3D no se enteran.
   ========================================================================= */
import * as E from '../../engine.ts';
import type { Sheet } from '../../engine.ts';
import { ST } from '../../state.ts';
import { freeId, bendName } from '../../studystate.ts';
import { T, LANG } from '../../i18n.ts';
import { renderRight, renderStatus, esc } from '../../panels.ts';
import { download, pickFile, safeName } from '../../io.ts';
import { editExt } from '../edit.ts';
import {
  shUI, sheets, curSheet, recalc, valuesOf, decComma, BAR_FUNCS,
} from '../../sheetstate.ts';
import type { Pos, Edit } from '../../sheetstate.ts';
import {
  gridEl, gridStale, paintGrid, markSel, placeEditor, reveal, rect, dispRows, dispCols, colW,
  INS_NEEDS, errKey, shHooks,
} from '../../panels/study/sheet.ts';

const $p = <X extends HTMLElement = HTMLElement>(sel: string): X | null => document.querySelector<X>('#panes ' + sel);
const inPane = (n: EventTarget | null): boolean => !!(n as Element | null)?.closest?.('.shpane');

/* ------------------------------------------------------------- mensajes --- */

function say(text: string): void { shUI.msg = text; hint(); }

/* ---------------------------------------------------------- escribir -------- */

const rawOf = (s: Sheet, p: Pos): string => s.cells[E.refName(p.c, p.r)] || '';
const isInput = (s: Sheet, c: number, r: number): boolean => !!s.inputs?.includes(E.refName(c, r));
const writable = (s: Sheet, c: number, r: number): boolean => !s.guide || isInput(s, c, r);

/** Una edición de las hojas: un paso de deshacer y repintado parcial. */
function change(fn: () => void): void {
  editExt(() => fn(), { paint: false });
  recalc();
  paintGrid();
  renderStatus();
}

type Write = { c: number; r: number; text: string };

/** Escribe varias celdas como una sola edición. Las protegidas y las que caen
 *  fuera del tope se saltan; devuelve cuántas. */
function write(list: Write[]): number {
  const s = curSheet();
  if (!s) return 0;
  let lost = 0;
  const ok = list.filter(w => {
    const fits = w.c >= 0 && w.c < E.MAX_COLS && w.r >= 0 && w.r < E.MAX_ROWS && writable(s, w.c, w.r);
    if (!fits && (w.text || (w.c < E.MAX_COLS && w.r < E.MAX_ROWS && rawOf(s, w)))) lost++;
    return fits;
  });
  change(() => {
    for (const w of ok) {
      const k = E.refName(w.c, w.r), text = w.text.slice(0, E.MAX_TEXT);
      if (!text) { delete s.cells[k]; continue; }
      s.cells[k] = text;
      s.cols = Math.max(s.cols, w.c + 1);
      s.rows = Math.max(s.rows, w.r + 1);
    }
  });
  shUI.msg = lost ? T('shLost').replace('{n}', String(lost)) : '';
  hint();
  return lost;
}

/* --------------------------------------------------------------- selección - */

const clampPos = (p: Pos): Pos => ({
  c: Math.min(E.MAX_COLS - 1, Math.max(0, p.c)), r: Math.min(E.MAX_ROWS - 1, Math.max(0, p.r)),
});

/** `extend` mueve la otra esquina; la celda activa se queda. */
function select(p: Pos, extend = false, show = true): void {
  const q = clampPos(p);
  if (extend) shUI.end = q;
  else { shUI.act = q; shUI.end = { ...q }; }
  shUI.msg = '';
  if (gridStale()) paintGrid(); else markSel();
  if (show) reveal(q);
  hint();
}

function selectRect(a: Pos, b: Pos): void {
  shUI.act = clampPos(a);
  shUI.end = clampPos(b);
  if (gridStale()) paintGrid(); else markSel();
  hint();
}

/** El teclado a la cuadrícula (o a su campo, con ratón). */
function focusGrid(): void {
  const el = gridEl();
  if (!el) return;
  shUI.focused = true;
  (shUI.touch ? el : el.querySelector<HTMLElement>('.shed')!).focus({ preventScroll: true });
}

/** Última fila y columna escritas. */
function used(s: Sheet): Pos {
  let c = 0, r = 0;
  for (const k of Object.keys(s.cells)) {
    const p = E.parseRef(k)!;
    c = Math.max(c, p.c); r = Math.max(r, p.r);
  }
  return { c, r };
}

/** Ctrl+flecha de Excel: al borde del bloque de celdas llenas. */
function jump(s: Sheet, from: Pos, dc: number, dr: number): Pos {
  const full = (p: Pos): boolean => !!rawOf(s, p);
  const last = dc > 0 ? dispCols(s) - 1 : dr > 0 ? dispRows(s) - 1 : 0;
  const inside = (p: Pos): boolean => p.c >= 0 && p.r >= 0 && (dc > 0 ? p.c <= last : true) && (dr > 0 ? p.r <= last : true);
  const step = (p: Pos): Pos => ({ c: p.c + dc, r: p.r + dr });
  let p = from, n = step(p);
  if (!inside(n)) return p;
  if (full(p) && full(n)) {
    while (inside(step(n)) && full(step(n))) n = step(n);
    return n;
  }
  while (inside(n) && !full(n)) { p = n; n = step(n); }
  return inside(n) ? n : p;
}

/** La siguiente entrada en orden de lectura (con vuelta). */
function nextInput(s: Sheet, from: Pos, dir: number): Pos {
  const list = (s.inputs || []).map(k => E.parseRef(k)!).sort((a, b) => a.r - b.r || a.c - b.c);
  if (!list.length) return from;
  const at = (p: Pos): number => p.r * E.MAX_COLS + p.c;
  const hit = dir > 0 ? list.find(p => at(p) > at(from)) : [...list].reverse().find(p => at(p) < at(from));
  return hit || list[dir > 0 ? 0 : list.length - 1];
}

/** Se pulsó Esc: el próximo Tab sale de la hoja. */
let tabOut = false;
/** Columna donde empezó la racha de Tab: Enter vuelve a ella. */
let tabCol: number | null = null;

/** Lo que hacen Enter y Tab tras confirmar (o sin estar editando). */
function advance(key: 'Enter' | 'Tab', back: boolean): void {
  const s = curSheet()!, a = shUI.act, dir = back ? -1 : 1;
  if (s.guide) { select(nextInput(s, a, dir)); return; }
  if (key === 'Tab') {
    if (tabCol === null) tabCol = a.c;
    select({ c: a.c + dir, r: a.r });
  } else {
    select({ c: tabCol ?? a.c, r: a.r + dir });
    tabCol = null;
  }
}

/* ------------------------------------------------------------------ edición */

function startEdit(mode: Edit['mode'], where: Edit['where'], text?: string): boolean {
  const s = curSheet();
  if (!s) return false;
  const a = shUI.act;
  if (!writable(s, a.c, a.r)) { say(T('shProtected')); return false; }
  shUI.edit = { sheet: s.id, c: a.c, r: a.r, mode, where, text: text ?? rawOf(s, a), point: null };
  shUI.end = { ...a };
  shUI.msg = '';
  reveal(a);
  markSel();
  const f = $p<HTMLInputElement>(`[data-shf="${where}"]`)!;
  if (document.activeElement !== f) f.focus({ preventScroll: true });
  f.setSelectionRange(f.value.length, f.value.length);
  hint();
  return true;
}

/** Como Excel: los paréntesis que faltan se cierran al confirmar. */
function closeParens(t: string): string {
  if (!t.startsWith('=')) return t;
  const bare = t.replace(/"[^"]*"/g, '');
  if ((bare.match(/"/g) || []).length) return t;
  const n = (bare.match(/\(/g) || []).length - (bare.match(/\)/g) || []).length;
  return n > 0 ? t + ')'.repeat(n) : t;
}

/** Confirma lo tecleado. `fillSel`: Ctrl+Enter lo pone en toda la selección. */
function commitEdit(fillSel = false): void {
  const ed = shUI.edit;
  if (!ed) return;
  shUI.edit = null;
  /* clic, escribir, Enter y volver a la misma celda no es un doble clic */
  last = { key: '', time: 0 };
  const s = sheets().find(x => x.id === ed.sheet);
  if (!s || s !== curSheet()) return;
  const text = closeParens(ed.text);
  const list: Write[] = [];
  if (fillSel) {
    const q = rect();
    for (let r = q.r1; r <= q.r2; r++) {
      for (let c = q.c1; c <= q.c2; c++) list.push({ c, r, text: E.shiftFormula(text, c - ed.c, r - ed.r) });
    }
  } else if (text !== rawOf(s, ed)) list.push({ c: ed.c, r: ed.r, text });
  if (list.length) write(list);
  else { markSel(); hint(); }
  /* `=MAX(90,91)` es válido y vale 90,91: hay que decirlo, no se nota solo */
  const m = list.length ? E.commaTrap(text) : null;
  if (m) say(T('shComma').replace('{x}', m).replace('{y}', m.replace(',', ';')));
}

function cancelEdit(): void {
  shUI.edit = null;
  markSel();
  focusGrid();
  hint();
}

/** El campo donde se está escribiendo. */
const edField = (): HTMLInputElement => $p<HTMLInputElement>(`[data-shf="${shUI.edit!.where}"]`)!;

/** Cambia el texto en edición desde código (referencia, tecla, función). */
function setText(text: string, caret: number): void {
  const ed = shUI.edit!;
  ed.text = text.slice(0, E.MAX_TEXT);
  markSel();
  const f = edField();
  f.focus({ preventScroll: true });
  f.setSelectionRange(caret, caret);
  hint();
}

function insertText(piece: string): void {
  const f = edField(), a = f.selectionStart ?? f.value.length, b = f.selectionEnd ?? a;
  shUI.edit!.point = null;
  setText(f.value.slice(0, a) + piece + f.value.slice(b), a + piece.length);
}

/* ------------------------------------------------------ señalar y F4 ----- */

/** ¿Tocar una celda ahora mete su referencia en la fórmula? */
function canPoint(): boolean {
  const ed = shUI.edit;
  if (!ed || !ed.text.startsWith('=')) return false;
  const f = edField(), at = f.selectionStart ?? ed.text.length;
  if (ed.point && at === ed.point.e) return true;
  return /[=(;,+\-*/^&<>:]\s*$/.test(ed.text.slice(0, at));
}

function pointAt(a: Pos, b: Pos): void {
  const ed = shUI.edit!, f = edField();
  const from = clampPos(a), to = clampPos(b);
  const one = from.c === to.c && from.r === to.r;
  const ref = one ? E.refName(from.c, from.r)
    : E.refName(Math.min(from.c, to.c), Math.min(from.r, to.r)) + ':' + E.refName(Math.max(from.c, to.c), Math.max(from.r, to.r));
  const s = ed.point ? ed.point.s : f.selectionStart ?? ed.text.length;
  const e = ed.point ? ed.point.e : f.selectionEnd ?? s;
  const text = ed.text.slice(0, s) + ref + ed.text.slice(e);
  ed.point = { s, e: s + ref.length, a: from, b: to };
  setText(text, s + ref.length);
}

/** A1 → $A$1 → A$1 → $A1 → A1 en la referencia donde está el cursor. */
export function cycleAbs(text: string, caret: number): { text: string; caret: number } | null {
  const re = /\$?[A-Za-z]{1,2}\$?\d+(?:\s*:\s*\$?[A-Za-z]{1,2}\$?\d+)?/g;
  for (const m of text.matchAll(re)) {
    const s = m.index, e = s + m[0].length;
    if (caret < s || caret > e) continue;
    const next = m[0].replace(/(\$?)([A-Za-z]{1,2})(\$?)(\d+)/g, (_, c: string, col: string, r: string, row: string) => {
      const [nc, nr] = !c && !r ? ['$', '$'] : c && r ? ['', '$'] : r ? ['$', ''] : ['', ''];
      return nc + col + nr + row;
    });
    return { text: text.slice(0, s) + next + text.slice(e), caret: s + next.length };
  }
  return null;
}

/* ------------------------------------------- ayuda al escribir fórmulas --- */

const ALL_FUNCS: { name: string; args: string }[] = [...E.FUNCS, ...BAR_FUNCS];
let acList: { name: string; args: string }[] = [], acSel = 0, acFrom = 0;

const sig = (f: { name: string; args: string }): string => `${f.name}(${f.args})`;

/** La línea bajo la barra: sugerencias, firma de la función, aviso o el motivo
 *  del error de la celda. */
function hint(): void {
  const box = $p('.shhint');
  if (!box) return;
  const ed = shUI.edit;
  acList = [];
  if (ed && ed.text.startsWith('=')) {
    const at = edField().selectionStart ?? ed.text.length, before = ed.text.slice(0, at);
    const m = /[=(;,+\-*/^&<>:]\s*([\p{L}][\p{L}\p{N}.]*)$/u.exec(before);
    if (m) {
      const q = m[1].toUpperCase();
      acList = ALL_FUNCS.filter(f => f.name.startsWith(q)).slice(0, 8);
      acFrom = at - m[1].length;
    }
    if (acList.length) {
      acSel = Math.min(acSel, acList.length - 1);
      box.innerHTML = acList.map((f, i) =>
        `<button type="button" class="shac${i === acSel ? ' on' : ''}" data-shac="${i}" tabindex="-1">${f.name}</button>`).join('')
        + `<span>${esc(sig(acList[acSel]))}</span>`;
      return;
    }
    /* la función en cuyo paréntesis está el cursor */
    const stack: string[] = [];
    for (const k of before.replace(/"[^"]*"/g, '""').matchAll(/([\p{L}][\p{L}\p{N}.]*)?\(|\)/gu)) {
      if (k[0] === ')') stack.pop(); else stack.push((k[1] || '').toUpperCase());
    }
    const f = ALL_FUNCS.find(x => x.name === stack[stack.length - 1]);
    box.textContent = f ? sig(f) : T('shPointTip');
    return;
  }
  const s = curSheet();
  const v = s && valuesOf(s.id).get(E.refName(shUI.act.c, shUI.act.r));
  box.textContent = shUI.msg || (v?.err ? `${v.err} · ${T(errKey(v.err))}`
    : s?.guide ? T('shLocked') : s && isInput(s, shUI.act.c, shUI.act.r) ? T('shInput') : '');
}

function accept(i: number): void {
  const f = acList[i];
  if (!f || !shUI.edit) return;
  const field = edField(), at = field.selectionStart ?? field.value.length;
  const tail = field.value.slice(at), open = tail.startsWith('(') ? '' : f.args ? '(' : '()';
  shUI.edit.point = null;
  setText(field.value.slice(0, acFrom) + f.name + open + tail, acFrom + f.name.length + open.length);
}

/* --------------------------------------------------------- portapapeles --- */

type Clip = { tsv: string; raw: string[][]; vals: string[][]; c: number; r: number; cut: string };
let clip: Clip | null = null;
/** Ctrl+Shift+V: el evento `paste` no dice que iba Shift. */
let valuesOnly = false;

function copySel(cut: boolean): string {
  const s = curSheet()!, q = rect(), u = used(s), vals = valuesOf(s.id), comma = decComma();
  /* seleccionar toda una columna no debe copiar 500 filas vacías */
  const r2 = Math.max(q.r1, Math.min(q.r2, u.r)), c2 = Math.max(q.c1, Math.min(q.c2, u.c));
  const raw: string[][] = [], out: string[][] = [];
  for (let r = q.r1; r <= r2; r++) {
    const a: string[] = [], b: string[] = [];
    for (let c = q.c1; c <= c2; c++) {
      a.push(s.cells[E.refName(c, r)] || '');
      b.push(E.fmtCell(vals.get(E.refName(c, r)) || { v: null }, undefined, comma));
    }
    raw.push(a); out.push(b);
  }
  const tsv = E.toClipboard(out);
  clip = { tsv, raw, vals: out, c: q.c1, r: q.r1, cut: cut ? s.id : '' };
  say(T(cut ? 'shCut' : 'shCopied'));
  return tsv;
}

function pasteText(text: string): void {
  const s = curSheet();
  if (!s) return;
  const norm = (t: string): string => t.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  const own = clip && norm(clip.tsv) === norm(text) ? clip : null;
  const plain = (t: string): string => (t.startsWith('=') ? "'" + t : t);
  const m = own ? (valuesOnly ? own.vals.map(x => x.map(plain)) : own.raw) : E.parseClipboard(text);
  const vo = valuesOnly;
  valuesOnly = false;
  if (!m.length) return;
  const q = rect(), one = m.length === 1 && m[0].length === 1;
  const list: Write[] = [];
  const moved = !!own && !vo;
  const conv = (t: string, i: number, j: number, c: number, r: number): string =>
    moved && !own!.cut ? E.shiftFormula(t, c - (own!.c + j), r - (own!.r + i)) : t;
  let w = 1, h = m.length;
  if (one && (q.c1 !== q.c2 || q.r1 !== q.r2)) {
    for (let r = q.r1; r <= q.r2; r++) {
      for (let c = q.c1; c <= q.c2; c++) list.push({ c, r, text: conv(m[0][0], 0, 0, c, r) });
    }
    w = q.c2 - q.c1 + 1; h = q.r2 - q.r1 + 1;
  } else {
    m.forEach((row, i) => row.forEach((t, j) => {
      list.push({ c: q.c1 + j, r: q.r1 + i, text: conv(t, i, j, q.c1 + j, q.r1 + i) });
      w = Math.max(w, j + 1);
    }));
  }
  if (own && own.cut === s.id && moved) {
    /* cortar y pegar MUEVE: el origen se vacía en el mismo paso */
    const target = new Set(list.map(x => E.refName(x.c, x.r)));
    own.raw.forEach((row, i) => row.forEach((_, j) => {
      const c = own.c + j, r = own.r + i;
      if (!target.has(E.refName(c, r))) list.unshift({ c, r, text: '' });
    }));
    clip = null;
  }
  shUI.act = { c: q.c1, r: q.r1 };
  shUI.end = clampPos({ c: q.c1 + w - 1, r: q.r1 + h - 1 });
  write(list);
}

function clearSel(): void {
  const s = curSheet()!, q = rect();
  const list: Write[] = [];
  for (const k of Object.keys(s.cells)) {
    const p = E.parseRef(k)!;
    if (p.c >= q.c1 && p.c <= q.c2 && p.r >= q.r1 && p.r <= q.r2) list.push({ c: p.c, r: p.r, text: '' });
  }
  if (list.length) write(list);
  else if (!writable(s, shUI.act.c, shUI.act.r)) say(T('shProtected'));
}

/** Ctrl+D / Ctrl+R: la primera fila (o columna) del rango sobre las demás. */
function fillFrom(down: boolean): void {
  const s = curSheet()!, q = rect(), list: Write[] = [];
  const [a, b] = down ? [q.r1, q.r2] : [q.c1, q.c2];
  const src = a === b ? a - 1 : a;
  if (src < 0) return;
  const [u, v] = down ? [q.c1, q.c2] : [q.r1, q.r2];
  for (let k = u; k <= v; k++) {
    const text = s.cells[down ? E.refName(k, src) : E.refName(src, k)] || '';
    for (let i = src + 1; i <= b; i++) {
      list.push(down ? { c: k, r: i, text: E.shiftFormula(text, 0, i - src) }
        : { c: i, r: k, text: E.shiftFormula(text, i - src, 0) });
    }
  }
  if (list.length) write(list);
}

/** El tirador: series y fórmulas desplazadas hacia abajo o a la derecha. */
function fillTo(to: Pos): void {
  const s = curSheet()!, q = rect(), list: Write[] = [];
  const dn = to.r - q.r2, rt = to.c - q.c2;
  if (dn <= 0 && rt <= 0) return;
  const down = dn >= rt, n = down ? dn : rt;
  const [u, v] = down ? [q.c1, q.c2] : [q.r1, q.r2];
  for (let k = u; k <= v; k++) {
    const src: string[] = [];
    for (let i = down ? q.r1 : q.c1; i <= (down ? q.r2 : q.c2); i++) src.push(s.cells[down ? E.refName(k, i) : E.refName(i, k)] || '');
    E.fillSeries(src, n, down ? 'abajo' : 'derecha').forEach((text, i) => {
      list.push(down ? { c: k, r: q.r2 + 1 + i, text } : { c: q.c2 + 1 + i, r: k, text });
    });
  }
  shUI.end = clampPos(down ? { c: q.c2, r: q.r2 + n } : { c: q.c2 + n, r: q.r2 });
  shUI.act = { c: q.c1, r: q.r1 };
  write(list);
}

/* ------------------------------------------------- filas, columnas, guía --- */

function structure(fn: (all: Sheet[], id: string, k: number) => Sheet[], k: number): void {
  if (clip) clip.cut = '';   // el origen del corte ya no está donde estaba
  const s = curSheet()!;
  if (s.guide) { say(T('shLocked')); return; }
  const next = fn(sheets(), s.id, k);
  if (next === sheets()) { say(T('shNoRoom')); return; }
  change(() => { ST.ext.sheets = next; });
}

function toggleMark(): void {
  const s = curSheet()!, q = rect(), cells: string[] = [];
  for (let r = q.r1; r <= q.r2; r++) for (let c = q.c1; c <= q.c2; c++) cells.push(E.refName(c, r));
  const set = new Set(s.inputs || []);
  const off = cells.every(k => set.has(k));
  cells.forEach(k => (off ? set.delete(k) : set.add(k)));
  change(() => {
    if (set.size) s.inputs = [...set]; else delete s.inputs;
    s.cols = Math.max(s.cols, q.c2 + 1);
    s.rows = Math.max(s.rows, q.r2 + 1);
  });
  renderRight();
}

/* --------------------------------------------------------------- menú ----- */

const closeMenu = (): void => { document.querySelector('.shmenu')?.remove(); };

/** Menú de celdas. `what`: la fila, la columna o la celda desde donde se abre. */
function openMenu(x: number, y: number, what: 'row' | 'col' | 'cell'): void {
  closeMenu();
  const s = curSheet()!, lock = !!s.guide;
  const item = (id: string, key: string, off = false): string =>
    `<button type="button" role="menuitem" data-shm="${id}" ${off ? 'disabled' : ''}>${T(key as 'shCopy')}</button>`;
  const rows = item('rowa', 'shRowAbove', lock) + item('rowb', 'shRowBelow', lock) + item('rowx', 'shRowDel', lock);
  const cols = item('colL', 'shColLeft', lock) + item('colR', 'shColRight', lock) + item('colx', 'shColDel', lock)
    + item('colw', 'shColAuto', !s.widths?.[shUI.act.c]);
  const cell = item('copy', 'shCopy') + item('cut', 'shCutDo') + item('paste', 'shPaste') + item('pastev', 'shPasteVal')
    + item('filld', 'shFillD') + item('fillr', 'shFillR') + item('clear', 'shClear') + item('range', 'shRange');
  const m = document.createElement('div');
  m.className = 'shmenu';
  m.setAttribute('role', 'menu');
  m.innerHTML = (lock ? `<div class="hintline">${T('shLocked')}</div>` : '')
    + (what === 'row' ? rows + cell : what === 'col' ? cols + cell : cell + rows + cols)
    + item('close', 'shClose');
  document.querySelector('.shpane')!.appendChild(m);
  const W = m.offsetWidth || 210, H = m.offsetHeight || 300;
  m.style.left = Math.max(4, Math.min(x, innerWidth - W - 4)) + 'px';
  m.style.top = Math.max(4, Math.min(y, innerHeight - H - 4)) + 'px';
  m.querySelector<HTMLElement>('button:not(:disabled)')?.focus();
}

type ClipApi = { writeText(t: string): Promise<void>; readText(): Promise<string> };
const clipApi = (): ClipApi | undefined => (navigator as unknown as { clipboard?: ClipApi }).clipboard;

function menuDo(id: string): void {
  closeMenu();
  const a = shUI.act;
  switch (id) {
    case 'rowa': structure(E.insertRow, rect().r1); break;
    case 'rowb': structure(E.insertRow, rect().r2 + 1); break;
    case 'rowx': structure(E.deleteRow, a.r); break;
    case 'colL': structure(E.insertCol, rect().c1); break;
    case 'colR': structure(E.insertCol, rect().c2 + 1); break;
    case 'colx': structure(E.deleteCol, a.c); break;
    case 'colw': { const s = curSheet()!; change(() => { delete s.widths![a.c]; }); break; }
    case 'copy': case 'cut': {
      const tsv = copySel(id === 'cut');
      void clipApi()?.writeText(tsv).catch(() => { /* queda el portapapeles propio */ });
      break;
    }
    case 'paste': case 'pastev': {
      valuesOnly = id === 'pastev';
      const api = clipApi();
      /* sin permiso para leer el portapapeles queda lo copiado en la hoja */
      const own = (): void => { if (clip) pasteText(clip.tsv); else say(T('shNoClip')); };
      if (api) api.readText().then(t => (t ? pasteText(t) : own()), own); else own();
      break;
    }
    case 'filld': fillFrom(true); break;
    case 'fillr': fillFrom(false); break;
    case 'clear': clearSel(); break;
    case 'range': shUI.extend = true; say(T('shRangeTip')); break;
  }
  focusGrid();
}

/* ---------------------------------------------------------------- hojas --- */

const uniqueName = (base: string): string => {
  const taken = new Set(sheets().map(s => s.name.toLowerCase()));
  let name = base.slice(0, 40);
  for (let i = 2; taken.has(name.toLowerCase()); i++) name = base.slice(0, 36) + ' ' + i;
  return name;
};

function addSheet(s: Sheet, at = sheets().length): void {
  if (sheets().length >= E.MAX_SHEETS) { say(T('shFull')); return; }
  s.id = freeId('h', sheets());
  s.name = uniqueName(s.name);
  editExt(x => { x.sheets.splice(at, 0, s); }, { paint: false });
  openSheet(s.id);
}

/** Repintar deja el teclado en el `body`: vuelve a la cuadrícula. */
function backToGrid(): void {
  if (document.activeElement === document.body && !document.querySelector('.shmenu')) focusGrid();
}

function openSheet(id: string): void {
  if (shUI.edit) commitEdit();
  shUI.sheet = '';
  curSheet();
  shUI.sheet = id;
  shUI.act = { c: 0, r: 0 };
  shUI.end = { c: 0, r: 0 };
  shUI.confirmDel = false;
  shUI.renaming = '';
  shUI.msg = '';
  renderRight();
  renderStatus();
}

function newFrom(kind: string): void {
  const L = (k: string): string => {
    const t = E.TPL_KEYS.find(x => x.key === k);
    return t ? t[LANG.cur] : k;
  };
  const tpl = E.TEMPLATES.find(t => t.id === kind);
  const n = ST.model!.bends.length;
  addSheet(tpl ? tpl.build({ n, names: Array.from({ length: n }, (_, i) => bendName(i)), L })
    : E.newSheet(T('shName') + ' ' + (sheets().length + 1), 'h'));
}

function rename(id: string, name: string): void {
  if (shUI.renaming !== id) return;
  shUI.renaming = '';
  const next = E.renameSheet(sheets(), id, name);
  if (next !== sheets()) editExt(x => { x.sheets = next; }, { paint: false });
  else if (name.trim() && sheets().find(s => s.id === id)?.name !== name.trim()) shUI.msg = T('shDupName');
  renderRight();
  renderStatus();
}

function importGuide(): void {
  pickFile('.json,application/json', text => {
    let s: Sheet | undefined;
    try {
      const raw = JSON.parse(text) as { barcompSheet?: unknown; sheet?: unknown };
      if (raw && raw.barcompSheet) s = E.normSheets([raw.sheet])[0];
    } catch { /* se avisa abajo */ }
    if (s) addSheet(s); else { say(T('shBadFile')); }
  }, () => say(T('shBadFile')));
}

/* ------------------------------------------------------- dato de la barra - */

const q = (s: string): string => '"' + s.replace(/"/g, '""') + '"';

function formulaFromDialog(): string {
  const u = shUI.ins, need = INS_NEEDS[u.fn] || {}, st = ST.ext.study;
  const args: string[] = [];
  if (need.bend) args.push(String(u.bend));
  if (need.sec) args.push(q(st.sections.some(x => x.name === u.sec) ? u.sec : st.sections[0]?.name || ''));
  if (need.pair) args.push(q(st.pairs.some(x => x.name === u.pair) ? u.pair : st.pairs[0]?.name || ''));
  if (need.bar && u.bar) args.push(q(u.bar));
  return `=${u.fn}(${args.join(';')})`;
}

/** La tabla de dobleces como fórmulas a partir de la celda activa. */
function dump(): void {
  const a = shUI.act, n = ST.model!.bends.length;
  const bar = shUI.ins.bar && (shUI.ins.fn === 'MEDIDO' || shUI.ins.fn === 'DESV') ? ';' + q(shUI.ins.bar) : '';
  const list: Write[] = ['shColBend', 'shColDesign', 'shColMeas', 'shColDev']
    .map((k, j) => ({ c: a.c + j, r: a.r, text: T(k as 'shColBend') }));
  for (let i = 0; i < n; i++) {
    const name = bendName(i);
    [name.startsWith('=') ? "'" + name : name, `=INTERNO(${i + 1})`,
      `=SI.ERROR(MEDIDO(${i + 1}${bar});"")`, `=SI.ERROR(DESV(${i + 1}${bar});"")`]
      .forEach((text, j) => list.push({ c: a.c + j, r: a.r + 1 + i, text }));
  }
  const s = curSheet()!, over = list.filter(w => rawOf(s, w) && rawOf(s, w) !== w.text && writable(s, w.c, w.r)).length;
  shUI.end = clampPos({ c: a.c + 3, r: a.r + n });
  if (!write(list) && over) say(T('shOver').replace('{n}', String(over)));
}

/* -------------------------------------------------------------- botones --- */

function toolbar(id: string, btn: HTMLElement): void {
  if (shUI.edit && id !== 'ins-ok') commitEdit();
  const s = curSheet();
  if (id === 'import') { importGuide(); return; }
  if (!s) return;
  const i = sheets().indexOf(s);
  switch (id) {
    case 'insert': shUI.insert = !shUI.insert; renderRight(); break;
    case 'ins-close': shUI.insert = false; renderRight(); break;
    case 'ins-ok': {
      const f = formulaFromDialog();
      /* escribiendo una fórmula, el dato entra donde está el cursor */
      if (shUI.edit && shUI.edit.text.startsWith('=')) { insertText(f.slice(1)); break; }
      shUI.edit = null;
      write([{ ...shUI.act, text: f }]);
      break;
    }
    case 'dump': dump(); break;
    case 'menu': { const b = btn.getBoundingClientRect(); openMenu(b.left, b.bottom, 'cell'); break; }
    case 'mark': toggleMark(); break;
    case 'guide': {
      change(() => { if (s.guide) delete s.guide; else s.guide = true; });
      if (s.guide && !isInput(s, shUI.act.c, shUI.act.r)) select(nextInput(s, { c: -1, r: 0 }, 1));
      renderRight();
      break;
    }
    case 'clearin': {
      change(() => { for (const k of s.inputs || []) delete s.cells[k]; });
      say(T('shCleared'));
      break;
    }
    case 'csv': {
      const sep = decComma() ? ';' : ',';
      recalc();
      download(safeName(s.name) + '.csv', '\ufeff' + E.toCsv(s, valuesOf(s.id), sep), 'text/csv');
      break;
    }
    case 'export': download(safeName(s.name) + '.guia.json', JSON.stringify({ barcompSheet: 1, sheet: s }, null, 1)); break;
    case 'new': addSheet(E.newSheet(T('shName') + ' ' + (sheets().length + 1), 'h')); break;
    case 'rename': shUI.renaming = s.id; renderRight(); $p<HTMLInputElement>('[data-shn]')?.focus(); break;
    case 'dup': addSheet(JSON.parse(JSON.stringify(s)) as Sheet, i + 1); break;
    case 'left': case 'right': {
      const j = i + (id === 'left' ? -1 : 1);
      if (j < 0 || j >= sheets().length) break;
      editExt(x => { [x.sheets[i], x.sheets[j]] = [x.sheets[j], x.sheets[i]]; }, { paint: false });
      renderRight(); renderStatus();
      break;
    }
    case 'del': shUI.confirmDel = true; renderRight(); $p('[data-shact="del-no"]')?.focus(); break;
    case 'del-no': shUI.confirmDel = false; renderRight(); break;
    case 'del-yes':
      editExt(x => { x.sheets.splice(i, 1); }, { paint: false });
      openSheet(sheets()[Math.max(0, i - 1)]?.id || '');
      break;
  }
}

function keyButton(k: string): void {
  if (k === '✕') { if (shUI.edit) cancelEdit(); return; }
  if (k === '✓') { if (shUI.edit) { commitEdit(); focusGrid(); } return; }
  if (!shUI.edit && !startEdit('edit', shUI.touch ? 'bar' : 'cell', k === '=' ? '' : undefined)) return;
  if (k === '±') {
    const t = shUI.edit!.text;
    if (/^-?\d+([.,]\d*)?$/.test(t)) {
      const next = t.startsWith('-') ? t.slice(1) : '-' + t;
      setText(next, next.length);
      return;
    }
    insertText('-');
    return;
  }
  insertText(k);
}

/* --------------------------------------------------------------- teclado -- */

const ARROWS: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };

function editKey(e: KeyboardEvent): void {
  const ed = shUI.edit!, f = e.target as HTMLInputElement, k = e.key, ctrl = e.ctrlKey || e.metaKey;
  const stop = (): void => { e.preventDefault(); e.stopPropagation(); };
  /* deshacer mientras se escribe es el del texto, no el del documento */
  if (ctrl && /^[zy]$/i.test(k)) { e.stopPropagation(); return; }
  if (acList.length && (k === 'Tab' || k === 'ArrowUp' || k === 'ArrowDown')) {
    stop();
    if (k === 'Tab') { accept(acSel); return; }
    acSel = (acSel + (k === 'ArrowDown' ? 1 : acList.length - 1)) % acList.length;
    hint();
    return;
  }
  if (k === 'Enter' || k === 'Tab') {
    stop();
    commitEdit(k === 'Enter' && ctrl);
    if (!ctrl) advance(k, e.shiftKey);
    focusGrid();
    return;
  }
  if (k === 'Escape') { stop(); cancelEdit(); return; }
  if (k === 'F2') { stop(); ed.mode = ed.mode === 'edit' ? 'enter' : 'edit'; ed.point = null; return; }
  if (k === 'F4') {
    stop();
    const r = cycleAbs(f.value, f.selectionStart ?? f.value.length);
    if (r) { ed.point = null; setText(r.text, r.caret); }
    return;
  }
  const d = ARROWS[k];
  if (d && ed.mode === 'enter' && !e.altKey) {
    stop();
    if (canPoint()) {
      const from = ed.point ? (e.shiftKey ? ed.point.b : ed.point.a) : { c: ed.c, r: ed.r };
      const to = clampPos({ c: from.c + d[0], r: from.r + d[1] });
      if (e.shiftKey && ed.point) pointAt(ed.point.a, to); else pointAt(to, to);
      reveal(to);
      return;
    }
    commitEdit();
    select({ c: shUI.act.c + d[0], r: shUI.act.r + d[1] });
    focusGrid();
  }
  if (d) e.stopPropagation();
}

function gridKey(e: KeyboardEvent): void {
  const s = curSheet()!, k = e.key, ctrl = e.ctrlKey || e.metaKey, a = shUI.act;
  const stop = (): void => { e.preventDefault(); e.stopPropagation(); };
  const move = (p: Pos): void => { stop(); tabCol = null; select(p, e.shiftKey); };
  const from = e.shiftKey ? shUI.end : a;
  const d = ARROWS[k];
  if (d) { move(ctrl ? jump(s, from, d[0], d[1]) : { c: from.c + d[0], r: from.r + d[1] }); return; }
  /* Esc y luego Tab: salir de la hoja con el teclado */
  const leave = tabOut;
  tabOut = k === 'Escape' || (leave && k === 'Shift');
  if (k === 'Tab' && !ctrl && !e.altKey) {
    if (leave) return;
    /* en la primera celda Shift+Tab sale de la hoja, para no atrapar el foco */
    if (e.shiftKey && !s.guide && a.c === 0) return;
    stop(); advance('Tab', e.shiftKey); return;
  }
  if (k === 'Enter' && !ctrl) { stop(); advance('Enter', e.shiftKey); return; }
  if (k === 'Home') { move(ctrl ? { c: 0, r: 0 } : { c: 0, r: from.r }); return; }
  if (k === 'End') {
    let c = 0;
    for (let i = 0; i < s.cols; i++) if (rawOf(s, { c: i, r: from.r })) c = i;
    move(ctrl ? used(s) : { c, r: from.r });
    return;
  }
  if (k === 'PageUp' || k === 'PageDown') {
    const dir = k === 'PageUp' ? -1 : 1;
    if (ctrl) {
      stop();
      const all = sheets(), next = all[all.indexOf(s) + dir];
      if (next) { openSheet(next.id); focusGrid(); }
      return;
    }
    const n = Math.max(1, Math.floor((gridEl()!.clientHeight || 300) / (ST.phone ? 36 : 26)) - 2);
    move({ c: from.c, r: from.r + dir * n });
    return;
  }
  if (k === 'F2') { stop(); startEdit('edit', 'cell'); return; }
  if (k === 'Delete') { stop(); clearSel(); return; }
  if (k === 'Backspace') { stop(); startEdit('edit', 'cell', ''); return; }
  if (k === 'Escape') { if (clip?.cut) { clip.cut = ''; say(''); } shUI.extend = false; return; }
  if (k === ' ' && (ctrl || e.shiftKey)) {
    stop();
    if (ctrl) selectRect({ c: a.c, r: 0 }, { c: shUI.end.c, r: used(s).r });
    else selectRect({ c: 0, r: a.r }, { c: dispCols(s) - 1, r: shUI.end.r });
    return;
  }
  if (k === 'ContextMenu' || (k === 'F10' && e.shiftKey)) {
    stop();
    const b = gridEl()!.querySelector('td.act')?.getBoundingClientRect();
    openMenu(b?.left || 20, b?.bottom || 20, 'cell');
    return;
  }
  if (ctrl && !e.altKey) {
    const l = k.toLowerCase();
    if (l === 'a') { stop(); selectRect({ c: 0, r: 0 }, used(s)); return; }
    if (l === 'd') { stop(); fillFrom(true); return; }
    if (l === 'r') { stop(); fillFrom(false); return; }
    if (l === 'v') valuesOnly = e.shiftKey;
    return;                       // copiar, pegar y deshacer siguen su curso
  }
  if (k.length === 1) {
    /* una letra en la hoja no es un atajo del programa (F pliega el 3D) */
    e.stopPropagation();
    if (!writable(s, a.c, a.r)) { e.preventDefault(); say(T('shProtected')); return; }
    /* en el campo de la celda la letra entra sola (y dispara `input`) */
    if ((e.target as HTMLElement).tagName !== 'INPUT') { e.preventDefault(); startEdit('enter', 'bar', k); }
  }
}

/* -------------------------------------------------------------- puntero --- */

type Drag =
  | { t: 'sel' | 'point'; from: Pos }
  | { t: 'fill'; to: Pos }
  | { t: 'width'; c: number; x: number; w: number; now: number };
let drag: Drag | null = null;
let last: { key: string; time: number } = { key: '', time: 0 };

const posOfCell = (n: EventTarget | Element | null): Pos | null => {
  const td = (n as Element | null)?.closest?.('td[data-shc]') as HTMLElement | null;
  if (!td) return null;
  const [c, r] = td.dataset.shc!.split(',').map(Number);
  return { c, r };
};

/** Un toque o clic sobre una celda. */
function tapCell(p: Pos, shift: boolean): void {
  const s = curSheet()!;
  if (shUI.edit) {
    if (canPoint()) { pointAt(p, p); return; }
    commitEdit();
  }
  tabCol = null;
  if (shift || shUI.extend) { shUI.extend = false; select(p, true, false); focusGrid(); return; }
  /* recién abierta, A1 ya nace activa: el primer toque solo la elige */
  const again = shUI.focused && p.c === shUI.act.c && p.r === shUI.act.r;
  select(p, false, false);
  /* con el dedo, el segundo toque edita en la barra, que no la tapa el teclado */
  if (again && shUI.touch && writable(s, p.c, p.r)) startEdit('edit', 'bar');
  else focusGrid();
}

function header(h: string, shift: boolean): void {
  const s = curSheet()!, u = used(s), i = +h.slice(1);
  if (shUI.edit) commitEdit();
  if (h === 'all') selectRect({ c: 0, r: 0 }, u);
  else if (h[0] === 'c') selectRect({ c: shift ? shUI.act.c : i, r: 0 }, { c: i, r: Math.max(u.r, s.rows - 1) });
  else selectRect({ c: 0, r: shift ? shUI.act.r : i }, { c: Math.max(u.c, s.cols - 1), r: i });
  focusGrid();
}

function onDown(e: PointerEvent): void {
  const t = e.target as HTMLElement;
  if (!t.closest?.('.shmenu')) closeMenu();
  shUI.touch = e.pointerType ? e.pointerType !== 'mouse' : ST.phone;
  if (!inPane(t)) return;
  /* las teclas y las sugerencias no le quitan el foco al campo */
  if (t.closest('[data-shkey],[data-shac]')) { e.preventDefault(); return; }
  const rz = t.closest<HTMLElement>('[data-shrz]');
  const s = curSheet();
  if (!s) return;
  if (rz) {
    e.preventDefault();
    if (shUI.edit) commitEdit();
    const c = +rz.dataset.shrz!;
    drag = { t: 'width', c, x: e.clientX, w: colW(s, c), now: colW(s, c) };
    return;
  }
  if (t.closest('[data-shfill]')) { e.preventDefault(); drag = { t: 'fill', to: { c: rect().c2, r: rect().r2 } }; return; }
  if (e.button > 0 || shUI.touch) return;          // el dedo desplaza; elige en `click`
  const p = posOfCell(t);
  if (p) {
    e.preventDefault();
    const point = !!shUI.edit && canPoint();
    const dbl = !shUI.edit && last.key === p.c + ',' + p.r && e.timeStamp - last.time < 450;
    last = { key: p.c + ',' + p.r, time: e.timeStamp };
    tapCell(p, e.shiftKey);
    if (dbl) { startEdit('edit', 'cell'); return; }
    drag = point ? { t: 'point', from: p } : { t: 'sel', from: shUI.act };
  }
}

function onMove(e: PointerEvent): void {
  if (!drag) return;
  if (drag.t === 'width') {
    drag.now = Math.min(600, Math.max(20, Math.round(drag.w + e.clientX - drag.x)));
    const s = curSheet()!, el = gridEl()!;
    const col = el.querySelector(`th[data-shh="c${drag.c}"]`) as HTMLTableCellElement | null;
    if (col) (el.querySelectorAll('col')[col.cellIndex] as HTMLElement).style.width = drag.now + 'px';
    el.querySelector('table')!.style.width = (el.querySelector('table')!.offsetWidth || 0) + drag.now - colW(s, drag.c) + 'px';
    return;
  }
  const p = posOfCell(document.elementFromPoint(e.clientX, e.clientY));
  if (!p) return;
  if (drag.t === 'fill') {
    drag.to = p;
    const q = rect();
    for (const td of gridEl()!.querySelectorAll<HTMLElement>('td[data-shc]')) {
      const [c, r] = td.dataset.shc!.split(',').map(Number);
      td.classList.toggle('fill', p.r - q.r2 >= p.c - q.c2 ? r > q.r2 && r <= p.r && c >= q.c1 && c <= q.c2
        : c > q.c2 && c <= p.c && r >= q.r1 && r <= q.r2);
    }
  } else if (drag.t === 'point') {
    if (shUI.edit?.point) pointAt(drag.from, p);
  } else if (p.c !== shUI.end.c || p.r !== shUI.end.r) select(p, true);
}

function onUp(): void {
  const d = drag;
  drag = null;
  if (!d) return;
  if (d.t === 'width') {
    const s = curSheet()!;
    if (d.now !== d.w) change(() => { s.widths = { ...s.widths, [d.c]: d.now }; });
  } else if (d.t === 'fill') {
    fillTo(d.to);
    paintGrid();
    focusGrid();
  }
}

/* ------------------------------------------------------------- enganche --- */

/** Escuchas propias de esta función, por delegación en document.body. */
export function bindSheet(): void {
  const body = document.body;
  shHooks.hint = hint;

  body.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.isComposing) return;
    const t = e.target as HTMLElement;
    const menu = t.closest?.('.shmenu');
    if (menu) {
      const items = [...menu.querySelectorAll<HTMLElement>('button:not(:disabled)')];
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(); focusGrid(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation();
        items[(items.indexOf(t) + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
      }
      return;
    }
    if (!inPane(t)) return;
    if (t.dataset.shn !== undefined) {
      if (e.key === 'Enter') { e.preventDefault(); rename(t.dataset.shn, (t as HTMLInputElement).value); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shUI.renaming = ''; renderRight(); }
      return;
    }
    if (t.dataset.shf !== undefined) {
      if (shUI.edit) editKey(e); else gridKey(e);
    } else if (t.hasAttribute('data-shgrid')) gridKey(e);
  });
  /* los cursores del texto cambian qué firma toca */
  body.addEventListener('keyup', e => {
    if (shUI.edit && (e.target as HTMLElement).dataset?.shf && /^(Arrow(Left|Right)|Home|End)$/.test(e.key)) hint();
  });

  body.addEventListener('input', e => {
    const f = e.target as HTMLInputElement;
    if (!f.dataset?.shf || !curSheet()) return;
    if (!shUI.edit) {
      if (f.readOnly) return;
      const s = curSheet()!;
      shUI.edit = { sheet: s.id, ...shUI.act, mode: 'enter', where: f.dataset.shf as Edit['where'], text: '', point: null };
      shUI.end = { ...shUI.act };
    }
    shUI.edit.text = f.value;
    shUI.edit.point = null;
    shUI.msg = '';
    acSel = 0;
    markSel();
    hint();
  });

  body.addEventListener('focusin', e => {
    const f = e.target as HTMLInputElement;
    if (!inPane(f)) return;
    shUI.focused = !!f.dataset.shf || f.hasAttribute('data-shgrid');
    if (f.dataset.shf === 'bar') {
      if (!shUI.edit) { if (!f.readOnly) startEdit('edit', 'bar'); }
      else if (shUI.edit.where !== 'bar') { shUI.edit.where = 'bar'; shUI.edit.mode = 'edit'; placeEditor(); }
      f.setSelectionRange(f.value.length, f.value.length);
    }
  });
  body.addEventListener('focusout', e => {
    const f = e.target as HTMLInputElement;
    if (!inPane(f)) return;
    const name = f.dataset.shn, value = f.value;
    /* al repintar el foco pasa por el body y vuelve: se mira un turno después */
    setTimeout(() => {
      const now = document.activeElement;
      if (name !== undefined) {
        if (now?.getAttribute('data-shn') !== name) { rename(name, value); backToGrid(); }
        return;
      }
      if (inPane(now) || now?.closest?.('.shmenu')) return;
      shUI.focused = false;
      if (shUI.edit) commitEdit();
    }, 0);
  });

  body.addEventListener('click', e => {
    const t = e.target as HTMLElement;
    const m = t.closest<HTMLElement>('[data-shm]');
    if (m) { menuDo(m.dataset.shm!); return; }
    const nu = t.closest<HTMLElement>('[data-shnew]');
    if (nu) { newFrom(nu.dataset.shnew!); backToGrid(); return; }
    const a = t.closest<HTMLElement>('[data-shact]');
    if (a) { toolbar(a.dataset.shact!, a); backToGrid(); return; }
    const k = t.closest<HTMLElement>('[data-shkey]');
    if (k) { keyButton(k.dataset.shkey!); return; }
    const ac = t.closest<HTMLElement>('[data-shac]');
    if (ac) { accept(+ac.dataset.shac!); return; }
    const tab = t.closest<HTMLElement>('[data-shtab]');
    if (tab) {
      const id = tab.dataset.shtab!;
      /* segundo toque sobre la pestaña abierta = renombrar */
      const dbl = last.key === 'tab' + id && e.timeStamp - last.time < 450;
      last = { key: 'tab' + id, time: e.timeStamp };
      if (dbl) { shUI.renaming = id; renderRight(); $p<HTMLInputElement>('[data-shn]')?.focus(); }
      else { if (id !== shUI.sheet) openSheet(id); backToGrid(); }
      return;
    }
    const h = t.closest<HTMLElement>('th[data-shh]');
    if (h && inPane(h) && !t.closest('[data-shrz]')) { header(h.dataset.shh!, e.shiftKey); return; }
    const p = shUI.touch ? posOfCell(t) : null;
    if (p && inPane(t)) tapCell(p, false);
  });

  body.addEventListener('change', e => {
    const f = e.target as HTMLSelectElement;
    if (!f.dataset?.shi) return;
    const k = f.dataset.shi as keyof typeof shUI.ins;
    if (k === 'bend') shUI.ins.bend = +f.value; else shUI.ins[k] = f.value;
    if (k === 'fn') renderRight();
  });

  /* botón derecho, y toque largo en Android: menú de filas y columnas */
  body.addEventListener('contextmenu', e => {
    const t = e.target as HTMLElement;
    if (!inPane(t)) return;
    const h = t.closest<HTMLElement>('th[data-shh]'), p = posOfCell(t);
    if (!h && !p) return;
    e.preventDefault();
    drag = null;
    if (shUI.edit) commitEdit();
    if (h && h.dataset.shh !== 'all') {
      const i = +h.dataset.shh!.slice(1), col = h.dataset.shh![0] === 'c', q0 = rect();
      if (col ? i < q0.c1 || i > q0.c2 : i < q0.r1 || i > q0.r2) header(h.dataset.shh!, false);
      openMenu(e.clientX, e.clientY, col ? 'col' : 'row');
    } else if (p) {
      const q0 = rect();
      if (p.c < q0.c1 || p.c > q0.c2 || p.r < q0.r1 || p.r > q0.r2) select(p, false, false);
      openMenu(e.clientX, e.clientY, 'cell');
    }
  });

  body.addEventListener('pointerdown', onDown);
  /* con el dedo, tocar una celda mientras se escribe no debe cerrar el teclado:
     puede ser para meter su referencia */
  body.addEventListener('mousedown', e => {
    if (shUI.edit && (e.target as Element).closest?.('.shscroll th, .shscroll td')) e.preventDefault();
  });
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', onUp);
  document.addEventListener('pointercancel', () => { drag = null; });

  document.addEventListener('scroll', e => {
    const el = e.target as HTMLElement;
    if (!el.classList?.contains('shscroll')) return;
    const s = curSheet();
    if (!s) return;
    shUI.scroll[s.id] = { x: el.scrollLeft, y: el.scrollTop };
    if (gridStale()) paintGrid();
  }, true);

  /* portapapeles: por los eventos, que funcionan en file:// */
  const ours = (e: Event): boolean => !shUI.edit && inPane(document.activeElement) && !!curSheet()
    && !!(document.activeElement as HTMLElement).closest('.shscroll') && !!e;
  const out = (e: ClipboardEvent, cut: boolean): void => {
    if (!ours(e) || !e.clipboardData) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', copySel(cut));
  };
  document.addEventListener('copy', e => out(e, false));
  document.addEventListener('cut', e => out(e, true));
  document.addEventListener('paste', e => {
    const text = e.clipboardData?.getData('text/plain');
    if (!text) return;
    /* un bloque pegado en la barra de fórmula va a las celdas, no a una línea */
    const block = /[\t\n]/.test(text.replace(/\r?\n$/, ''));
    const bar = (document.activeElement as HTMLElement | null)?.dataset?.shf === 'bar' && block;
    if (bar) shUI.edit = null;
    else if (!ours(e)) return;
    e.preventDefault();
    pasteText(text);
  });
}
