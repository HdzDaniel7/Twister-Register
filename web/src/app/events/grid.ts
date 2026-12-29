/* =========================================================================
   LAS TABLAS COMO UNA HOJA DE CÁLCULO

   Vale para cualquier `table > tr > td > campo`, sin código en el panel; una
   tabla que no deba comportarse así lleva `data-grid="off"`.

   Una celda está SELECCIONADA (teclear reemplaza, las flechas mueven) o en
   EDICIÓN (F2, doble clic o un segundo toque: ← → mueven el cursor). El rango
   es un rectángulo de filas y columnas VISUALES (cuenta los `colspan`), y
   abarca también las celdas de solo lectura.

   TODO LO QUE SE ESCRIBE PASA POR EL `change` DE SIEMPRE: aquí no se toca ST.
   Pegar, rellenar y vaciar van en lote (`runBatch`): un repintado y un paso de
   deshacer.

   El estado vive en posiciones (contenedor, número de tabla, fila, columna) y
   no en nodos: cualquier confirmación puede reconstruir el panel entero.

   El portapapeles va por los eventos `copy` y `paste`, que funcionan en file://.
   ========================================================================= */
import { LANG, T } from '../../i18n.ts';
import { cellKey, markRejected } from '../../panels/focus.ts';
import { runEdit, runBatch } from '../busy.ts';

type Field = HTMLInputElement | HTMLSelectElement;
type Pos = { r: number; c: number };
type Loc = { host: string; ti: number };
/** `r,c` = celda activa · `a`–`e` = esquinas del rango. */
type State = Loc & Pos & { a: Pos; e: Pos; edit: boolean };

const FIELD = 'input:not([type=hidden]):not([type=button]):not([type=submit]):not([type=range]):not([type=file]),select,textarea';
const HOSTS = '#panes,#side,#lf';

let S: State | null = null;
/** Columna donde empezó la racha de Tab: Enter vuelve a ella. */
let tabStart: number | null = null;
/** La hoja está moviendo el foco: ese foco no corta la racha. */
let moving = false;

/* ------------------------------------------------------ funciones puras --- */

/** Texto del portapapeles → matriz. Excel entrecomilla las celdas que llevan
 *  tabulador, salto de línea o comillas, y termina con un salto de más. */
export function parseTsv(text: string): string[][] {
  const s = String(text).replace(/\r\n?/g, '\n').replace(/\n$/, '');
  const rows: string[][] = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (s[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (ch === '"' && !cell) quoted = true;
    else if (ch === '\t') { rows[rows.length - 1].push(cell); cell = ''; }
    else if (ch === '\n') { rows[rows.length - 1].push(cell); cell = ''; rows.push([]); }
    else cell += ch;
  }
  rows[rows.length - 1].push(cell);
  return rows;
}

/** Matriz → TSV. `comma` = coma decimal en las celdas que son un número. */
export function gridCopyMatrix(m: string[][], comma: boolean): string {
  const one = (v: string): string => {
    const t = v.trim().replace(/^−/, '-');
    if (/^[+-]?\d+(\.\d+)?$/.test(t)) return comma ? t.replace('.', ',') : t;
    return /[\t\n"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  return m.map(row => row.map(one).join('\t')).join('\r\n');
}

/** Número con coma o punto decimal, con o sin separador de millares (el último
 *  de los dos signos es el decimal). null si no se entiende. */
export function toNumber(v: string): number | null {
  let t = String(v).replace(/[\s ]/g, '').replace(/[−–]/g, '-');
  if (t.includes(',') && t.includes('.')) {
    const dec = t.lastIndexOf(',') > t.lastIndexOf('.') ? ',' : '.';
    t = t.split(dec === ',' ? '.' : ',').join('');
  }
  t = t.replace(',', '.');
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i.test(t)) return null;
  return Number(t);
}

/* ------------------------------------------------------------- la rejilla - */

/** La tabla de este nodo, si se maneja como hoja. */
function tableOf(el: Element | null): HTMLTableElement | null {
  const td = el && el.closest('td');
  const t = td && td.closest('table');
  if (!t || t.dataset.grid === 'off' || td!.parentElement!.parentElement!.tagName === 'THEAD') return null;
  if (td!.parentElement!.dataset.gridskip) return null;
  return t;
}
/** El nodo como campo de una celda, o null. */
const asCell = (el: EventTarget | null): Field | null => {
  const f = el as Field | null;
  return f && f.matches && f.matches(FIELD) && tableOf(f) ? f : null;
};

const rowsOf = (t: HTMLTableElement): HTMLTableRowElement[] =>
  [...t.rows].filter(r => r.parentElement!.tagName !== 'THEAD' && !r.dataset.gridskip);
/** Las celdas de una fila por columna VISUAL: una con `colspan` se repite. */
function colsOf(tr: HTMLTableRowElement): HTMLTableCellElement[] {
  const out: HTMLTableCellElement[] = [];
  for (const td of tr.cells) for (let i = 0; i < td.colSpan; i++) out.push(td);
  return out;
}
const fieldIn = (td: Element | undefined): Field | null => {
  const f = td && td.querySelector<Field>(FIELD);
  return f && !f.disabled && !(f as HTMLInputElement).readOnly ? f : null;
};
const at = (t: HTMLTableElement, r: number, c: number): Field | null => {
  const tr = rowsOf(t)[r];
  return tr ? fieldIn(colsOf(tr)[c]) : null;
};
function posOf(t: HTMLTableElement, el: Element): Pos {
  const td = el.closest('td')!, tr = td.parentElement as HTMLTableRowElement;
  return { r: rowsOf(t).indexOf(tr), c: colsOf(tr).indexOf(td) };
}
const sizeOf = (t: HTMLTableElement): { rows: number; cols: number } => {
  const rows = rowsOf(t);
  return { rows: rows.length, cols: rows.reduce((n, r) => Math.max(n, colsOf(r).length), 0) };
};

const hostSel = (el: Element): string => {
  const h = el.closest(HOSTS);
  return h ? '#' + h.id : 'body';
};
function locOf(t: HTMLTableElement): Loc {
  const host = hostSel(t);
  return { host, ti: [...document.querySelector(host)!.querySelectorAll('table')].indexOf(t) };
}
const tableAt = (l: Loc): HTMLTableElement | null =>
  document.querySelector(l.host)?.querySelectorAll('table')[l.ti] ?? null;
const sameLoc = (a: Loc, b: Loc): boolean => a.host === b.host && a.ti === b.ti;

function stateFor(f: Field): State {
  const t = tableOf(f)!, l = locOf(t), p = posOf(t, f);
  if (!S || !sameLoc(S, l) || S.r !== p.r || S.c !== p.c) {
    S = { ...l, ...p, a: { ...p }, e: { ...p }, edit: false };
  }
  return S;
}

const rectOf = (s: State): { r1: number; r2: number; c1: number; c2: number } => ({
  r1: Math.min(s.a.r, s.e.r), r2: Math.max(s.a.r, s.e.r),
  c1: Math.min(s.a.c, s.e.c), c2: Math.max(s.a.c, s.e.c),
});
const isRange = (s: State): boolean => s.a.r !== s.e.r || s.a.c !== s.e.c;
const collapse = (s: State): void => { s.a = { r: s.r, c: s.c }; s.e = { r: s.r, c: s.c }; };

function unpaint(): void {
  document.querySelectorAll('td.gact,td.gsel').forEach(x => x.classList.remove('gact', 'gedit', 'gsel'));
}
function paint(): void {
  unpaint();
  const t = S && tableAt(S);
  if (!t) return;
  const rows = rowsOf(t);
  const act = rows[S!.r] && colsOf(rows[S!.r])[S!.c];
  if (act) { act.classList.add('gact'); if (S!.edit) act.classList.add('gedit'); }
  if (!isRange(S!)) return;
  const q = rectOf(S!);
  for (let r = q.r1; r <= q.r2; r++) {
    const cols = rows[r] ? colsOf(rows[r]) : [];
    for (let c = q.c1; c <= q.c2; c++) cols[c]?.classList.add('gsel');
  }
}

/* -------------------------------------------------- foco y confirmación --- */

const isText = (f: Field): f is HTMLInputElement =>
  f.tagName === 'INPUT' && /^(text|number)$/.test((f as HTMLInputElement).type);
/** ¿Hay algo tecleado que todavía no pasó por `change`? */
const pending = (f: Field): boolean => {
  const was = f.dataset.sent ?? f.dataset.orig;
  return isText(f) && was !== undefined && f.value !== was;
};

/** Suelta el campo y se asegura de que su valor pasó por `change` UNA vez: el
 *  navegador solo lo dispara solo si lo escribió la persona. */
function commitField(f: Field): void {
  const dirty = pending(f);
  let fired = false;
  const seen = (): void => { fired = true; };
  f.addEventListener('change', seen);
  f.blur();
  f.removeEventListener('change', seen);
  if (!fired && dirty) f.dispatchEvent(new Event('change', { bubbles: true }));
}

/** El campo vivo que corresponde a `f` después de un posible repintado. */
function finder(f: Field): () => Field | null {
  const t = tableOf(f)!, l = locOf(t), p = posOf(t, f), key = cellKey(f);
  return () => {
    if (f.isConnected) return f;
    const byKey = key ? document.querySelector<Field>(`${l.host} ${key}`) : null;
    if (byKey) return byKey;
    const now = tableAt(l);
    return now ? at(now, p.r, p.c) : null;
  };
}

function selectAll(f: Field): void {
  if (isText(f)) { try { f.select(); } catch (_) { /* un tipo sin selección */ } }
}
function focusCell(f: Field): void {
  moving = true;
  try { f.focus({ preventScroll: true }); } finally { moving = false; }
  if (document.activeElement !== f) return;
  const s = stateFor(f);
  s.edit = false;
  collapse(s);
  selectAll(f);
  f.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  paint();
}
/** Confirma `from` y deja el cursor en `to`. */
function go(from: Field, to: Field): void {
  if (to === from) { settle(from); return; }
  const next = finder(to);
  commitField(from);
  const live = next();
  if (live) focusCell(live);
}
/** Confirma sin moverse. */
function settle(f: Field): Field | null {
  const here = finder(f);
  if (pending(f)) commitField(f);
  const live = here();
  if (live) focusCell(live);
  return live;
}

/** La siguiente celda con campo en esa dirección, saltando las calculadas. */
function step(t: HTMLTableElement, p: Pos, dr: number, dc: number, times = 1): Field | null {
  const { rows, cols } = sizeOf(t);
  let last: Field | null = null;
  const here = at(t, p.r, p.c);
  for (let r = p.r + dr, c = p.c + dc; times > 0 && r >= 0 && r < rows && c >= 0 && c < cols; r += dr, c += dc) {
    const f = at(t, r, c);
    if (f && f !== here && f !== last) { last = f; times--; }
  }
  return last;
}

/** El primer (o último) campo de las filas [r1, r2]. */
function edgeField(t: HTMLTableElement, r1: number, r2: number, last: boolean): Field | null {
  const all = rowsOf(t).slice(r1, r2 + 1).flatMap(r => colsOf(r).map(fieldIn)).filter(Boolean) as Field[];
  return (last ? all[all.length - 1] : all[0]) || null;
}

/** Filas que caben en lo que se ve. */
function pageRows(f: Field): number {
  let box = f.closest('table')!.parentElement;
  while (box && !(box.scrollHeight > box.clientHeight + 1
      && /(auto|scroll)/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
  const h = box ? box.clientHeight : window.innerHeight;
  const row = f.closest('tr')!.getBoundingClientRect().height || 30;
  return Math.max(1, Math.floor(h / row) - 1);
}

/** Lo que Tab recorre dentro de la tabla: campos y botones, en orden. */
const tabbables = (t: HTMLTableElement): HTMLElement[] =>
  rowsOf(t).flatMap(r => [...r.querySelectorAll<HTMLElement>(FIELD + ',button,a[href]')])
    .filter(x => !(x as HTMLInputElement).disabled && x.tabIndex >= 0 && x.getClientRects().length > 0);

/* --------------------------------------------------- copiar y escribir ---- */

const numeric = (f: Field): boolean => f.tagName === 'INPUT'
  && ((f as HTMLInputElement).type === 'number' || (f as HTMLInputElement).inputMode === 'decimal'
      || f.dataset.tw !== undefined);
/** Ángulos, puntos y nombres de doblez: vacío es un valor («sin medir»). */
const admitsEmpty = (f: Field): boolean => f.tagName === 'INPUT' && (f as HTMLInputElement).type === 'text'
  && ((f as HTMLInputElement).inputMode === 'decimal' || f.dataset.apn !== undefined);

/** Lo que se copia de una celda, con punto decimal. */
function cellText(td: HTMLTableCellElement | undefined): string {
  if (!td) return '';
  const f = td.querySelector<Field>(FIELD);
  if (f) {
    if (f.tagName === 'SELECT') return (f as HTMLSelectElement).selectedOptions[0]?.textContent?.trim() ?? '';
    if ((f as HTMLInputElement).type === 'checkbox') return (f as HTMLInputElement).checked ? '1' : '0';
    return f.value;
  }
  const x = td.cloneNode(true) as HTMLElement;
  x.querySelectorAll('button,svg,.corr,.spr,.sr,.nopl').forEach(n => n.remove());
  const t = (x.textContent || '').replace(/\s+/g, ' ').trim();
  return t === '—' ? '' : t;
}

/** Escribe `raw` en el campo y lo manda por su `change`. `fresh` = en este lote
 *  no se cambió nada todavía, así que lo pintado está al día y lo que ya es
 *  igual no se reescribe (ni se redondea lo guardado). */
function write(f: Field, raw: string, fresh: boolean): 'sent' | 'same' | 'skip' | 'bad' {
  const fire = (): 'sent' => { f.dispatchEvent(new Event('change', { bubbles: true })); return 'sent'; };
  const v = raw.trim();
  if ((f as HTMLInputElement).type === 'checkbox') {
    const on = /^(1|true|x|s[ií]|yes|ja)$/i.test(v);
    if (!on && !/^(0|false|no|nein)?$/i.test(v)) return 'bad';
    const box = f as HTMLInputElement;
    if (box.checked === on) return 'same';
    box.checked = on;
    return fire();
  }
  if (f.tagName === 'SELECT') {
    const low = v.toLowerCase();
    const o = [...(f as HTMLSelectElement).options].find(x =>
      x.value.toLowerCase() === low || (x.textContent || '').trim().toLowerCase() === low);
    if (!o) return v ? 'bad' : 'skip';
    if (f.value === o.value) return 'same';
    f.value = o.value;
    return fire();
  }
  const old = f.value;
  let next = v;
  if (!v) {
    if (!admitsEmpty(f)) return 'skip';
  } else if (numeric(f)) {
    const n = toNumber(v);
    if (f.dataset.tw !== undefined) {
      /* la celda de ajuste entiende cuentas, y un «-2» ahí RESTA: un número
         pegado es un valor, o sea absoluto (`=`) */
      if (n !== null && fresh && toNumber(old) === n) return 'same';
      next = n === null ? v : '=' + n;
    } else {
      if (n === null) return 'bad';
      if (fresh && toNumber(old) === n) return 'same';
      next = String(n);
    }
  }
  if (next === old && fresh) return 'same';
  f.dataset.orig = old;
  f.value = next;
  fire();
  /* el manejador lo devolvió a como estaba: no lo aceptó */
  if (next !== old && f.dataset.tw === undefined && f.value === old) return 'bad';
  return 'sent';
}

type Edit = { f: Field; raw: string };

/** Escribe muchas celdas como una sola edición. */
function apply(edits: Edit[], lost: number, notify: boolean): void {
  if (!edits.length && !lost) return;
  runEdit(() => {
    let ok = 0, fresh = true;
    const bad: { key: string; text: string; why: string }[] = [];
    const late = runBatch(() => {
      for (const { f, raw } of edits) {
        const key = cellKey(f);
        const res = write(f, raw, fresh);
        if (res === 'sent') fresh = false;
        if (res === 'sent' || res === 'same') ok++;
        else if (res === 'bad' && key) bad.push({ key, text: raw, why: T('gridBad') });
      }
    });
    /* lo que rechazó el propio manejador trae su motivo: manda sobre el genérico */
    const all = new Map([...bad, ...late].map(x => [x.key, x]));
    all.forEach(x => markRejected(x.key, x.text, x.why));
    ok -= late.filter(x => !bad.some(b => b.key === x.key)).length;
    const no = all.size + lost;
    if (notify && no) say(T('gridPasted').replace('{ok}', String(ok)).replace('{no}', String(no)));
    /* el repintado repone el cursor de antes: una celda seleccionada se vuelve
       a elegir entera, o lo que se teclee se añadiría en vez de reemplazar */
    const act = asCell(document.activeElement);
    if (act && !stateFor(act).edit) selectAll(act);
    paint();
  });
}

let msgTimer = 0;
function say(text: string): void {
  let el = document.getElementById('gridmsg');
  if (!el) {
    el = document.createElement('div');
    el.id = 'gridmsg';
    el.setAttribute('role', 'status');
    (document.getElementById('app') || document.body).appendChild(el);
  }
  el.textContent = text;
  el.hidden = false;
  clearTimeout(msgTimer);
  msgTimer = window.setTimeout(() => { el!.hidden = true; }, 6000);
}

/** Los campos del rango, por filas. */
function rangeFields(t: HTMLTableElement, s: State): Field[] {
  const q = rectOf(s), out: Field[] = [];
  for (let r = q.r1; r <= q.r2; r++) {
    for (let c = q.c1; c <= q.c2; c++) {
      const f = at(t, r, c);
      if (f && !out.includes(f)) out.push(f);
    }
  }
  return out;
}

function fillDown(f: Field): void {
  const live = keepRange(f);
  if (!live) return;
  const t = tableOf(live)!, q = rectOf(S!), edits: Edit[] = [];
  /* con una sola fila se copia la de encima, como Excel */
  const src = q.r1 === q.r2 ? q.r1 - 1 : q.r1;
  const from = rowsOf(t)[src];
  if (!from) return;
  const head = colsOf(from);
  for (let c = q.c1; c <= q.c2; c++) {
    const td = head[c];
    if (!fieldIn(td)) continue;
    const s = fieldIn(td)!;
    const raw = s.tagName === 'SELECT' ? s.value : cellText(td);
    for (let r = src + 1; r <= q.r2; r++) {
      const to = at(t, r, c);
      if (to) edits.push({ f: to, raw });
    }
  }
  apply(edits, 0, true);
}

/** Confirma lo pendiente de la celda activa sin perder el rango. */
function keepRange(f: Field): Field | null {
  const s = stateFor(f), a = { ...s.a }, e = { ...s.e };
  const live = settle(f);
  if (live && S) { S.a = a; S.e = e; paint(); }
  return live;
}

function paste(f: Field, m: string[][]): void {
  const live = keepRange(f);
  if (!live) return;
  const t = tableOf(live)!, s = S!, q = rectOf(s), edits: Edit[] = [];
  let lost = 0;
  if (m.length === 1 && m[0].length === 1 && isRange(s)) {
    for (const x of rangeFields(t, s)) edits.push({ f: x, raw: m[0][0] });
  } else {
    const r0 = isRange(s) ? q.r1 : s.r, c0 = isRange(s) ? q.c1 : s.c;
    let wide = 1;
    m.forEach((row, i) => row.forEach((raw, j) => {
      const to = at(t, r0 + i, c0 + j);
      if (to) edits.push({ f: to, raw });
      else if (raw.trim()) lost++;
      wide = Math.max(wide, j + 1);
    }));
    /* lo pegado queda elegido, como en Excel */
    const { rows, cols } = sizeOf(t);
    s.a = { r: r0, c: c0 };
    s.e = { r: Math.min(rows, r0 + m.length) - 1, c: Math.min(cols, c0 + wide) - 1 };
  }
  apply(edits, lost, true);
}

/* --------------------------------------------------------------- teclas --- */

function setEdit(f: Field, on: boolean): void {
  const s = stateFor(f);
  s.edit = on && isText(f);
  collapse(s);
  if (isText(f)) {
    if (!s.edit) selectAll(f);
    else if (f.type === 'text') f.setSelectionRange(f.value.length, f.value.length);
    /* un number no tiene selectionRange: reponer el valor deja el cursor al
       final. Solo sin nada pendiente, o el navegador olvidaría que se tecleó. */
    else if (!pending(f)) { const v = f.value; f.value = ''; f.value = v; }
  }
  paint();
}

const DELTA: Record<string, [number, number]> = {
  ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1],
};

function onKey(e: KeyboardEvent, f: Field, stepValue: (t: HTMLInputElement, dir: number) => void): void {
  const t = tableOf(f)!, s = stateFor(f), k = e.key, ctrl = e.ctrlKey || e.metaKey;
  const box = f.tagName === 'INPUT' && (f as HTMLInputElement).type === 'checkbox';
  const stop = (): void => e.preventDefault();
  /* un <input type=number> sube o baja SOLO con ↑ ↓: ninguna combinación que
     aquí se deje pasar puede cambiar la cifra */
  const numberStep = (k === 'ArrowUp' || k === 'ArrowDown') && (f as HTMLInputElement).type === 'number';

  if (k === 'Tab') {
    if (ctrl || e.altKey) return;
    const list = tabbables(t), next = list[list.indexOf(f) + (e.shiftKey ? -1 : 1)];
    /* en el borde sale como en cualquier página: confirma, se queda un instante
       y deja que el navegador siga */
    if (!next) { tabStart = null; if (pending(f)) settle(f); return; }
    stop();
    if (tabStart === null) tabStart = s.c;
    if (next.matches(FIELD)) go(f, next as Field);
    else { commitField(f); if (next.isConnected) next.focus(); }
    return;
  }
  if (k === 'Enter') {
    if (ctrl || e.altKey) return;
    stop();
    const p = { r: s.r, c: tabStart ?? s.c };
    tabStart = null;
    const dir = e.shiftKey ? -1 : 1;
    go(f, step(t, p, dir, 0) || f);
    return;
  }
  if (k === 'Escape') {
    stop();
    const was = f.dataset.sent ?? f.dataset.orig;
    if (isText(f) && was !== undefined) f.value = was;
    s.edit = false;
    collapse(s);
    selectAll(f);
    paint();
    return;
  }
  if (k === 'F2') { stop(); setEdit(f, !s.edit); return; }
  if (k === 'Shift' || k === 'Control' || k === 'Meta' || k === 'Alt') return;

  const d = DELTA[k];
  if (d && e.altKey) {
    /* Alt+↓ abre la lista (lo hace el navegador) o conmuta la casilla */
    if (box && k === 'ArrowDown') { stop(); (f as HTMLInputElement).click(); }
    if (numberStep) stop();
    return;
  }
  if (d && ctrl) {
    if (d[0] && (f as HTMLInputElement).type === 'number') { stop(); stepValue(f as HTMLInputElement, -d[0]); }
    else if (d[0]) { stop(); go(f, step(t, s, d[0], 0) || f); }
    return;
  }
  if (d && s.edit && d[1]) return;                 // en edición ← → son del texto
  if (d && s.edit && e.shiftKey) { if (numberStep) stop(); return; }
  if (d) {
    stop();
    if (e.shiftKey) { extend(t, s, s.e.r + d[0], s.e.c + d[1]); return; }
    tabStart = null;
    go(f, step(t, s, d[0], d[1]) || f);
    return;
  }

  if (k === 'Home' || k === 'End' || k === 'PageUp' || k === 'PageDown') {
    if (e.altKey || (s.edit && (k === 'Home' || k === 'End'))) return;
    stop();
    tabStart = null;
    const { rows, cols } = sizeOf(t), end = k === 'End';
    if (k === 'PageUp' || k === 'PageDown') {
      const n = pageRows(f), dir = k === 'PageUp' ? -1 : 1;
      if (e.shiftKey) extend(t, s, s.e.r + dir * n, s.e.c);
      else go(f, step(t, s, dir, 0, n) || f);
    } else if (e.shiftKey) extend(t, s, ctrl ? (end ? rows - 1 : 0) : s.e.r, end ? cols - 1 : 0);
    else go(f, (ctrl ? edgeField(t, 0, rows - 1, end) : edgeField(t, s.r, s.r, end)) || f);
    return;
  }

  if (ctrl && !e.altKey && k.toLowerCase() === 'a' && !s.edit) {
    stop();
    const { rows, cols } = sizeOf(t);
    s.a = { r: 0, c: 0 };
    s.e = { r: rows - 1, c: cols - 1 };
    paint();
    return;
  }
  if (ctrl && !e.altKey && k.toLowerCase() === 'd') { stop(); fillDown(f); return; }
  if (k === 'Delete' && !ctrl && !s.edit) {
    if (isRange(s)) {
      stop();
      const live = keepRange(f);
      if (live) apply(rangeFields(tableOf(live)!, S!).filter(admitsEmpty).map(x => ({ f: x, raw: '' })), 0, false);
    } else if (admitsEmpty(f)) { stop(); apply([{ f, raw: '' }], 0, false); }
    else if ((f as HTMLInputElement).type === 'number') stop();
  }
}

function extend(t: HTMLTableElement, s: State, r: number, c: number): void {
  const { rows, cols } = sizeOf(t);
  s.e = { r: Math.min(rows - 1, Math.max(0, r)), c: Math.min(cols - 1, Math.max(0, c)) };
  paint();
  colsOf(rowsOf(t)[s.e.r])[s.e.c]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
}

/** Los campos sueltos en rejilla (tolerancias, material, carga): Enter confirma
 *  y pasa al siguiente del mismo bloque. */
function onBlockKey(e: KeyboardEvent): void {
  const f = e.target as Field;
  if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.altKey || !f.matches?.(FIELD)) return;
  const block = f.closest('.fgrid');
  if (!block) return;
  e.preventDefault();
  const list = [...block.querySelectorAll<Field>(FIELD)].filter(x => !x.disabled);
  const to = list[list.indexOf(f) + (e.shiftKey ? -1 : 1)] || f;
  const host = hostSel(f);
  const bi = [...document.querySelector(host)!.querySelectorAll('.fgrid')].indexOf(block);
  const i = list.indexOf(to), key = cellKey(to);
  commitField(f);
  const live = to.isConnected ? to
    : (key && document.querySelector<Field>(`${host} ${key}`))
      || document.querySelector(host)!.querySelectorAll('.fgrid')[bi]?.querySelectorAll<Field>(FIELD)[i];
  if (live) { live.focus(); selectAll(live); }
}

/** Para lo que repinta tirando antes el foco (deshacer desde una celda):
 *  apunta la celda y devuelve cómo volver a ella. */
export function holdCell(): () => void {
  const f = asCell(document.activeElement);
  if (!f) return () => {};
  const here = finder(f);
  return () => { const live = here(); if (live && document.activeElement !== live) focusCell(live); };
}

/* --------------------------------------------------------------- enganche - */

export function bindGrid(stepValue: (t: HTMLInputElement, dir: number) => void): void {
  const body = document.body;
  body.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.isComposing) return;
    const f = asCell(e.target);
    if (f) onKey(e, f, stepValue);
    else onBlockKey(e);
  });

  /* lo confirmado deja de estar pendiente. En `window`: corre DESPUÉS de los
     manejadores, que todavía leen `data-orig` para rechazar */
  window.addEventListener('change', e => {
    const f = e.target as Field;
    if (f && f.dataset && f.tagName === 'INPUT') f.dataset.sent = f.value;
  });

  body.addEventListener('focusin', e => {
    const f = asCell(e.target);
    const el = e.target as HTMLElement;
    /* la tecla «Ir» del teclado del teléfono manda un Enter: baja de celda.
       («Siguiente» movería el foco por su cuenta, sin pasar por aquí) */
    if (el.matches?.(FIELD) && (f || el.closest('.fgrid'))) el.setAttribute('enterkeyhint', 'go');
    if (!f) return;
    const before = S;
    /* llegar a OTRA celda por cualquier otro camino corta la racha de Tab; el
       repintado devuelve el foco a la misma y no la corta */
    if (stateFor(f) !== before && !moving) tabStart = null;
    paint();
  });
  body.addEventListener('focusout', () => setTimeout(() => {
    /* entre dos celdas, o al repintar, el foco pasa por el body */
    const a = document.activeElement;
    if (asCell(a)) return;
    if (S) { S.edit = false; collapse(S); }
    tabStart = null;
    unpaint();
  }, 0));

  /* ------------------------------------------------- ratón y dedo ------- */
  let again = false;
  let drag: (Loc & Pos & { on: boolean }) | null = null;

  body.addEventListener('mousedown', e => {
    const f = asCell(e.target), cur = asCell(document.activeElement);
    again = !!f && f === cur;
    /* tocar otra celda con algo sin confirmar: el `change` puede reconstruir la
       tabla y llevarse la celda tocada antes de que reciba el foco */
    if (f && cur && f !== cur && pending(cur) && !e.shiftKey) {
      const next = finder(f);
      commitField(cur);
      if (!f.isConnected) { e.preventDefault(); const live = next(); if (live) focusCell(live); }
    }
  });
  body.addEventListener('pointerdown', e => {
    drag = null;
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const td = (e.target as HTMLElement).closest?.('td');
    const t = td && tableOf(td);
    if (!t) return;
    const p = posOf(t, td!), l = locOf(t);
    const cur = asCell(document.activeElement);
    if (e.shiftKey && cur && S && sameLoc(S, l)) {
      e.preventDefault();
      S.edit = false;
      S.a = { r: S.r, c: S.c };
      S.e = p;
      paint();
      return;
    }
    tabStart = null;
    if (S && sameLoc(S, l)) { collapse(S); paint(); }
    drag = { ...l, ...p, on: false };
  });
  document.addEventListener('pointermove', e => {
    if (!drag) return;
    if (!(e.buttons & 1)) { drag = null; return; }
    const td = document.elementFromPoint(e.clientX, e.clientY)?.closest('td');
    const t = td && tableOf(td);
    if (!t || !sameLoc(drag, locOf(t))) return;
    const p = posOf(t, td!);
    if (!drag.on && p.r === drag.r && p.c === drag.c) return;
    drag.on = true;
    t.classList.add('gdrag');
    getSelection()?.removeAllRanges();
    /* empezado en una celda de solo lectura: el foco va a un campo del rango */
    let cur = asCell(document.activeElement);
    if (!cur || !sameLoc(drag, locOf(tableOf(cur)!))) {
      cur = at(t, drag.r, drag.c) || edgeField(t, Math.min(drag.r, p.r), Math.max(drag.r, p.r), false)
        || edgeField(t, 0, rowsOf(t).length - 1, false);
      if (!cur) return;
      cur.focus({ preventScroll: true });
    }
    const s = stateFor(cur);
    s.edit = false;
    s.a = { r: drag.r, c: drag.c };
    s.e = p;
    selectAll(cur);
    paint();
  });
  /* entrar en una celda la deja seleccionada entera, y arrastrar desde texto
     seleccionado mueve ese TEXTO (y corta los eventos del puntero) */
  body.addEventListener('dragstart', e => { if (drag) e.preventDefault(); });
  document.addEventListener('pointercancel', () => { drag = null; });
  document.addEventListener('pointerup', () => {
    if (!drag) return;
    const dragged = drag.on;
    drag = null;
    if (!dragged) return;
    document.querySelectorAll('table.gdrag').forEach(t => t.classList.remove('gdrag'));
    /* el clic que cierra un arrastre no selecciona la fila */
    const eat = (ev: Event): void => ev.stopPropagation();
    window.addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', eat, true), 0);
  });
  /* segundo clic (o toque) en la celda ya activa, y doble clic: edición */
  body.addEventListener('click', e => {
    const f = asCell(e.target);
    if (f && again && isText(f) && S && !S.edit && !e.shiftKey && !isRange(stateFor(f))) {
      S.edit = true;
      paint();
    }
    again = false;
  });
  body.addEventListener('dblclick', e => {
    const f = asCell(e.target);
    if (f && isText(f)) { stateFor(f).edit = true; collapse(S!); paint(); }
  });

  /* ------------------------------------------------------ portapapeles --- */
  document.addEventListener('copy', e => {
    const f = asCell(document.activeElement);
    if (!f || !e.clipboardData) return;
    const s = stateFor(f);
    if (s.edit) return;
    /* con solo un trozo del texto elegido, se copia ese trozo */
    if (!isRange(s) && isText(f) && f.selectionStart !== null && f.selectionStart !== f.selectionEnd
        && f.selectionEnd! - f.selectionStart < f.value.length) return;
    const rows = rowsOf(tableOf(f)!), q = rectOf(s), m: string[][] = [];
    for (let r = q.r1; r <= q.r2; r++) {
      const cols = colsOf(rows[r]), line: string[] = [];
      for (let c = q.c1; c <= q.c2; c++) line.push(cols[c] === cols[c - 1] && c > q.c1 ? '' : cellText(cols[c]));
      m.push(line);
    }
    e.preventDefault();
    e.clipboardData.setData('text/plain', gridCopyMatrix(m, LANG.cur !== 'en'));
  });
  document.addEventListener('paste', e => {
    const f = asCell(document.activeElement);
    const text = e.clipboardData?.getData('text/plain');
    if (!f || !text) return;
    const m = parseTsv(text), s = stateFor(f);
    if (s.edit && m.length === 1 && m[0].length === 1) return;
    e.preventDefault();
    s.edit = false;
    paste(f, m);
  });
}
