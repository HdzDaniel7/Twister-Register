/* =========================================================================
   HOJA DE CÁLCULO DEL TALLER (motor puro)

   Una hoja pequeña, tipo Excel, para listas de chequeo y cuentas propias, con
   fórmulas que leen datos de la barra a través de `resolver`. No sabe de DOM,
   de ST ni de idiomas, y NO usa eval(): corre bajo file:// y el texto de una
   celda puede venir de un archivo ajeno.

   REGLAS DE ESCRITURA (las mismas que verá la ayuda)
   - Fórmula = empieza por `=`. Un apóstrofo inicial (`'=algo`) fuerza texto.
   - Decimales con coma o con punto. La coma es DECIMAL cuando va pegada entre
     las cifras de un número que todavía no tiene decimales: `1,5` es uno y
     medio y `SUMA(1,2)` es 1.2. En cualquier otro sitio separa argumentos:
     `SUMA(A1,B2)`, `SUMA(1, 2)` (con espacio). `;` separa SIEMPRE.
   - Precedencia de Excel, de más a menos: menos unario, %, ^, * /, + -, &,
     comparaciones. Por eso `=-2^2` vale 4 (el menos se pega al 2 antes de
     elevar) y `=0-2^2` vale -4. `^` asocia por la izquierda.
   - Trigonometría en GRADOS: es un taller de ángulos. ATAN2(x;y) lleva el orden
     de Excel.
   - Una fórmula que solo apunta a algo vacío queda VACÍA, no 0 (a diferencia de
     Excel): un «medido» sin medir no debe convertirse en un cero inventado. En
     aritmética lo vacío sí vale 0.
   ========================================================================= */

export type Sheet = {
  id: string;
  name: string;
  cols: number;
  rows: number;
  /** Texto tecleado, con claves 'A1'. Lo calculado no se guarda. */
  cells: Record<string, string>;
  widths?: Record<number, number>;
  /** celdas que se rellenan cuando la hoja se usa como guía ('B1') */
  inputs?: string[];
  /** «Solo entradas»: el resto de la hoja queda protegido */
  guide?: boolean;
};

export type CellError = '#REF!' | '#DIV/0!' | '#NOMBRE?' | '#VALOR!' | '#CICLO!' | '#N/D';
export type CellValue = { v: number | string | boolean | null; err?: CellError };
export type Resolver = (name: string, args: CellValue[]) => CellValue | undefined;
/** Posición base 0 (A1 = c 0, r 0) y qué parte lleva `$`. */
export type Ref = { c: number; r: number; absC: boolean; absR: boolean };

export const MAX_COLS = 52;
export const MAX_ROWS = 500;
export const MAX_SHEETS = 20;
export const MAX_TEXT = 500;
const DEF_COLS = 8;
const DEF_ROWS = 30;
/** Tope del texto que puede PRODUCIR una fórmula: sin él, `=A1&A1` repetido
 *  celda a celda duplica el texto hasta agotar la memoria del teléfono. */
const MAX_OUT = 5000;
const MAX_NAME = 40;

/* ------------------------------------------------------------ referencias */

export function colName(c: number): string {
  return c < 26 ? String.fromCharCode(65 + c) : colName(Math.floor(c / 26) - 1) + colName(c % 26);
}

export function refName(c: number, r: number, absC = false, absR = false): string {
  return (absC ? '$' : '') + colName(c) + (absR ? '$' : '') + (r + 1);
}

const REF_RE = /^(\$?)([A-Za-z]{1,2})(\$?)(\d{1,7})$/;

function looseRef(text: string): Ref | null {
  const m = REF_RE.exec(text);
  if (!m) return null;
  const L = m[2].toUpperCase();
  const c = L.length === 1 ? L.charCodeAt(0) - 65 : (L.charCodeAt(0) - 64) * 26 + L.charCodeAt(1) - 65;
  return { c, r: +m[4] - 1, absC: m[1] === '$', absR: m[3] === '$' };
}

const inGrid = (c: number, r: number): boolean => c >= 0 && c < MAX_COLS && r >= 0 && r < MAX_ROWS;

/** 'B12' -> {c:1, r:11}. null si no es una referencia o cae fuera de la hoja. */
export function parseRef(text: string): Ref | null {
  const p = looseRef(String(text ?? '').trim());
  return p && inGrid(p.c, p.r) ? p : null;
}

/* ------------------------------------------------------------------ hojas */

export function newSheet(name: string, id: string): Sheet {
  return { id, name, cols: DEF_COLS, rows: DEF_ROWS, cells: {} };
}

export function sheetIsEmpty(sheet: Sheet): boolean {
  return Object.values(sheet.cells).every(t => t === '');
}

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

const clampInt = (x: unknown, lo: number, hi: number, def: number): number =>
  typeof x === 'number' && isFinite(x) ? Math.min(hi, Math.max(lo, Math.round(x))) : def;

/** Sanea lo que venga de un archivo: claves que no sean celdas se tiran (así
 *  `__proto__` o `constructor` nunca llegan al objeto). */
export function normSheets(raw: unknown): Sheet[] {
  if (!Array.isArray(raw)) return [];
  const out: Sheet[] = [];
  const ids = new Set<string>(), names = new Set<string>();
  for (const s of raw) {
    if (out.length >= MAX_SHEETS) break;
    if (!isObj(s)) continue;
    let id = typeof s.id === 'string' && s.id ? s.id.slice(0, 64) : '';
    for (let i = out.length + 1; !id || ids.has(id); i++) id = 'h' + i;
    const base = (typeof s.name === 'string' ? s.name.trim().slice(0, MAX_NAME) : '') || 'Hoja' + (out.length + 1);
    let name = base;
    for (let i = 2; names.has(name.toLowerCase()); i++) name = base.slice(0, MAX_NAME - 4) + ' ' + i;
    ids.add(id);
    names.add(name.toLowerCase());
    const sh: Sheet = {
      id, name,
      cols: clampInt(s.cols, 1, MAX_COLS, DEF_COLS),
      rows: clampInt(s.rows, 1, MAX_ROWS, DEF_ROWS),
      cells: {},
    };
    if (isObj(s.cells)) {
      for (const [k, t] of Object.entries(s.cells)) {
        const p = parseRef(k);
        const text = typeof t === 'string' ? t : typeof t === 'number' && isFinite(t) ? String(t) : '';
        if (!p || !text) continue;
        sh.cells[refName(p.c, p.r)] = text.slice(0, MAX_TEXT);
        sh.cols = Math.max(sh.cols, p.c + 1);
        sh.rows = Math.max(sh.rows, p.r + 1);
      }
    }
    if (isObj(s.widths)) {
      const w: Record<number, number> = {};
      for (const [k, px] of Object.entries(s.widths)) {
        if (/^\d{1,2}$/.test(k) && +k < MAX_COLS && typeof px === 'number' && isFinite(px))
          w[+k] = clampInt(px, 20, 600, 80);
      }
      if (Object.keys(w).length) sh.widths = w;
    }
    if (Array.isArray(s.inputs)) {
      const set = new Set<string>();
      for (const k of s.inputs) {
        const p = typeof k === 'string' ? parseRef(k) : null;
        if (!p) continue;
        set.add(refName(p.c, p.r));
        sh.cols = Math.max(sh.cols, p.c + 1);
        sh.rows = Math.max(sh.rows, p.r + 1);
      }
      if (set.size) sh.inputs = [...set];
    }
    if (s.guide === true) sh.guide = true;
    out.push(sh);
  }
  return out;
}

/* ----------------------------------------------------------------- léxico */

type RefTok = {
  t: 'ref'; s: number; e: number;
  sheet: string | null;
  a: Ref; b: Ref | null;
};
type Tok =
  | RefTok
  | { t: 'num'; v: number; s: number; e: number }
  | { t: 'str' | 'err' | 'name' | 'op'; v: string; s: number; e: number }
  | { t: '(' | ')' | 'sep' | 'bad'; s: number; e: number };

const ERRORS: CellError[] = ['#REF!', '#DIV/0!', '#NOMBRE?', '#VALOR!', '#CICLO!', '#N/D'];

const R_SPACE = /\s+/y;
const R_STR = /"((?:[^"]|"")*)"/y;
/* La coma o el punto solo entran en el número si les sigue una cifra (el punto
   puede quedar al final): ver la regla de la cabecera. */
const R_NUM = /(?:\d+(?:[.,]\d+|\.)?|\.\d+)(?:[eE][+-]?\d+)?/y;
const R_SHEET_Q = /'((?:[^']|'')*)'!/y;
const R_SHEET = /([\p{L}_][\p{L}\p{N}_.]*)!/uy;
const R_REF = /\$?[A-Za-z]{1,2}\$?\d{1,7}(?![\p{L}\p{N}_.($!])/uy;
const R_COLON = /\s*:\s*/y;
const R_NAME = /[\p{L}_][\p{L}\p{N}_.]*/uy;
const R_OP = /<>|<=|>=|[+\-*/^&=<>%]/y;

function at(re: RegExp, src: string, i: number): RegExpExecArray | null {
  re.lastIndex = i;
  return re.exec(src);
}

/** Cada token guarda su posición: así copiar o insertar filas reescribe SOLO
 *  las referencias y deja el resto del texto como lo tecleó el usuario. */
function lex(src: string, from: number): Tok[] {
  const out: Tok[] = [];
  let i = from;
  while (i < src.length) {
    const s = i, ch = src[i];
    let m: RegExpExecArray | null;
    if ((m = at(R_SPACE, src, i))) { i += m[0].length; continue; }
    if (ch === '"') {
      if ((m = at(R_STR, src, i))) {
        i += m[0].length;
        out.push({ t: 'str', v: m[1].replace(/""/g, '"'), s, e: i });
      } else { i = src.length; out.push({ t: 'bad', s, e: i }); }
      continue;
    }
    if (ch === '#') {
      const er = ERRORS.find(x => src.substr(i, x.length).toUpperCase() === x);
      i += er ? er.length : 1;
      out.push(er ? { t: 'err', v: er, s, e: i } : { t: 'bad', s, e: i });
      continue;
    }
    if ((m = at(R_NUM, src, i))) {
      i += m[0].length;
      out.push({ t: 'num', v: parseFloat(m[0].replace(',', '.')), s, e: i });
      continue;
    }
    if (ch === '(' || ch === ')') { i++; out.push({ t: ch, s, e: i }); continue; }
    if (ch === ';' || ch === ',') { i++; out.push({ t: 'sep', s, e: i }); continue; }
    let sheet: string | null = null;
    if ((m = at(R_SHEET_Q, src, i))) { sheet = m[1].replace(/''/g, "'"); i += m[0].length; }
    else if ((m = at(R_SHEET, src, i))) { sheet = m[1]; i += m[0].length; }
    if ((m = at(R_REF, src, i))) {
      i += m[0].length;
      const tok: RefTok = { t: 'ref', s, e: i, sheet, a: looseRef(m[0])!, b: null };
      const col = at(R_COLON, src, i);
      if (col) {
        const m2 = at(R_REF, src, i + col[0].length);
        if (m2) { i += col[0].length + m2[0].length; tok.b = looseRef(m2[0]); tok.e = i; }
      }
      out.push(tok);
      continue;
    }
    if (sheet !== null) { out.push({ t: 'bad', s, e: i }); continue; }
    if ((m = at(R_NAME, src, i))) { i += m[0].length; out.push({ t: 'name', v: m[0], s, e: i }); continue; }
    if ((m = at(R_OP, src, i))) { i += m[0].length; out.push({ t: 'op', v: m[0], s, e: i }); continue; }
    i++;
    out.push({ t: 'bad', s, e: i });
  }
  return out;
}

/* ------------------------------------------------------------------ árbol */

type RefNode = { t: 'ref'; h: number; sheet: string | null; c1: number; r1: number; c2: number; r2: number; range: boolean };
type Node =
  | RefNode
  | { t: 'lit'; h: number; val: CellValue }
  | { t: 'un'; h: number; op: string; a: Node }
  | { t: 'bin'; h: number; op: string; a: Node; b: Node }
  | { t: 'call'; h: number; name: string; args: Node[] };

const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();

const num = (v: number): CellValue => isFinite(v) ? { v: v === 0 ? 0 : v } : { v: null, err: '#VALOR!' };
const bad = (err: CellError): CellValue => ({ v: null, err });
const EMPTY: CellValue = { v: null };

const lit = (val: CellValue): Node => ({ t: 'lit', h: 1, val });

const CMP = ['=', '<>', '<', '>', '<=', '>='];
/** De la que menos ata a la que más. */
const LEVELS = [CMP, ['&'], ['+', '-'], ['*', '/'], ['^']];

/** Descenso recursivo. Devuelve null si el texto no es una fórmula válida. */
function parse(src: string): Node | null {
  const toks = lex(src, 1);
  let p = 0;
  const fail = (): never => { throw new SyntaxError(); };
  const isOp = (ops: string[]): string | null => {
    const k = toks[p];
    return k && k.t === 'op' && ops.includes(k.v) ? k.v : null;
  };
  const level = (n: number): Node => {
    if (n >= LEVELS.length) return unary();
    let a = level(n + 1), op: string | null;
    while ((op = isOp(LEVELS[n]))) {
      p++;
      const b = level(n + 1);
      a = { t: 'bin', h: 1 + Math.max(a.h, b.h), op, a, b };
    }
    return a;
  };
  const unary = (): Node => {
    const op = isOp(['-', '+']);
    if (op) {
      p++;
      const a = unary();
      return { t: 'un', h: a.h + 1, op, a };
    }
    let a = primary();
    while (isOp(['%'])) { p++; a = { t: 'un', h: a.h + 1, op: '%', a }; }
    return a;
  };
  const primary = (): Node => {
    const k = toks[p++];
    if (!k) return fail();
    if (k.t === 'num') return lit(num(k.v));
    if (k.t === 'str') return lit({ v: k.v });
    if (k.t === 'err') return lit(bad(k.v as CellError));
    if (k.t === 'ref') {
      const a = k.a, b = k.b ?? k.a;
      if (!inGrid(a.c, a.r) || !inGrid(b.c, b.r)) return lit(bad('#REF!'));
      return {
        t: 'ref', h: 1, sheet: k.sheet, range: !!k.b,
        c1: Math.min(a.c, b.c), r1: Math.min(a.r, b.r), c2: Math.max(a.c, b.c), r2: Math.max(a.r, b.r),
      };
    }
    if (k.t === '(') {
      const a = level(0);
      if (toks[p++]?.t !== ')') fail();
      return a;
    }
    if (k.t !== 'name') return fail();
    const up = fold(k.v);
    if (toks[p]?.t !== '(') {
      if (up === 'VERDADERO' || up === 'TRUE') return lit({ v: true });
      if (up === 'FALSO' || up === 'FALSE') return lit({ v: false });
      return { t: 'call', h: 1, name: up, args: [] };
    }
    p++;
    const args: Node[] = [];
    if (toks[p]?.t === ')') p++;
    else for (;;) {
      const next = toks[p]?.t;
      args.push(next === 'sep' || next === ')' ? lit(EMPTY) : level(0));
      const sep = toks[p++]?.t;
      if (sep === ')') break;
      if (sep !== 'sep') fail();
    }
    return { t: 'call', h: 1 + args.reduce((h, a) => Math.max(h, a.h), 0), name: up, args };
  };
  try {
    const n = level(0);
    return p === toks.length ? n : null;
  } catch {
    return null;
  }
}

/* Las mismas fórmulas se recalculan en cada tecla: cachear el árbol es lo que
   más ahorra en el teléfono. El árbol no depende de las hojas. */
const cache = new Map<string, Node | null>();
function compiled(src: string): Node | null {
  let n = cache.get(src);
  if (n === undefined) {
    if (cache.size > 4000) cache.clear();
    cache.set(src, n = parse(src));
  }
  return n;
}

/* -------------------------------------------------------------- funciones */

/** Para la ayuda en pantalla: nombre en español, alias en inglés y argumentos. */
export const FUNCS: { name: string; alias: string; args: string }[] = (
  'SUMA|SUM|n1;n2;... ' +
  'PROMEDIO|AVERAGE|n1;n2;... ' +
  'MIN|MIN|n1;n2;... ' +
  'MAX|MAX|n1;n2;... ' +
  'ABS|ABS|x ' +
  'REDONDEAR|ROUND|x;decimales ' +
  'RAIZ|SQRT|x ' +
  'SI|IF|condicion;si_cierto;si_falso ' +
  'Y|AND|c1;c2;... ' +
  'O|OR|c1;c2;... ' +
  'NO|NOT|c ' +
  'CONTAR|COUNT|rango;... ' +
  'CONTARA|COUNTA|rango;... ' +
  'CONTAR.SI|COUNTIF|rango;criterio ' +
  'SUMAR.SI|SUMIF|rango;criterio;rango_suma ' +
  'DESVEST|STDEV|n1;n2;... ' +
  'MEDIANA|MEDIAN|n1;n2;... ' +
  'SENO|SIN|grados ' +
  'COS|COS|grados ' +
  'TAN|TAN|grados ' +
  'ASENO|ASIN|x ' +
  'ACOS|ACOS|x ' +
  'ATAN|ATAN|x ' +
  'ATAN2|ATAN2|x;y ' +
  'GRADOS|DEGREES|radianes ' +
  'RADIANES|RADIANS|grados ' +
  'PI|PI| ' +
  'POTENCIA|POWER|base;exponente ' +
  'RESIDUO|MOD|numero;divisor ' +
  'ENTERO|INT|x ' +
  'SIGNO|SIGN|x ' +
  'SI.ERROR|IFERROR|valor;si_error ' +
  'CONCATENAR|CONCAT|t1;t2;... ' +
  'BUSCARV|VLOOKUP|valor;rango;columna ' +
  'ENTRE|BETWEEN|x;min;max'
).split(' ').map(row => { const [name, alias, args] = row.split('|'); return { name, alias, args }; });

/** La ayuda debe avisar qué funciones hablan en grados. */
export const ANGLE_UNIT = 'deg';
export const TRIG_FUNCS = ['SENO', 'COS', 'TAN', 'ASENO', 'ACOS', 'ATAN', 'ATAN2'];

/** Map y no objeto: `constructor` o `__proto__` no deben encontrar nada. */
const BUILTIN = new Map<string, string>();
for (const f of FUNCS) { BUILTIN.set(f.name, f.name); BUILTIN.set(f.alias, f.name); }

/** Mínimo y máximo de argumentos. */
const ARITY = new Map<string, [number, number]>();
for (const f of FUNCS) {
  const n = f.args ? f.args.split(';').length : 0;
  ARITY.set(f.name, f.args.endsWith('...') ? [1, 255] : [n, n]);
}
ARITY.set('SI', [2, 3]);
ARITY.set('SUMAR.SI', [2, 3]);
ARITY.set('BUSCARV', [3, 4]);
ARITY.set('REDONDEAR', [1, 2]);

/* ------------------------------------------------------------- conversión */

const NUM_TEXT = /^\s*[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE][+-]?\d+)?\s*$/;

function textNumber(s: string): number | null {
  if (!NUM_TEXT.test(s)) return null;
  const v = parseFloat(s.trim().replace(',', '.'));
  return isFinite(v) ? v : null;
}

function toNum(x: CellValue): number | CellError {
  if (x.err) return x.err;
  if (x.v === null) return 0;
  if (typeof x.v === 'number') return x.v;
  if (typeof x.v === 'boolean') return x.v ? 1 : 0;
  return textNumber(x.v) ?? '#VALOR!';
}

const toText = (x: CellValue): string =>
  x.v === null ? '' : typeof x.v === 'boolean' ? (x.v ? 'VERDADERO' : 'FALSO')
    : typeof x.v === 'number' ? fmtNum(x.v) : x.v;

function toBool(x: CellValue): boolean | CellError {
  if (x.err) return x.err;
  if (x.v === null) return false;
  if (typeof x.v !== 'string') return !!x.v;
  const up = fold(x.v.trim());
  if (up === 'VERDADERO' || up === 'TRUE') return true;
  if (up === 'FALSO' || up === 'FALSE' || up === '') return false;
  return '#VALOR!';
}

/** Igualdad con holgura relativa: 90,3 − 90 no es 0,3 en binario, y un «dentro
 *  de tolerancia» justo en el borde saldría FUERA. */
const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

/** <0, 0, >0 con el orden de Excel: número < texto < lógico. */
function compare(a: CellValue, b: CellValue): number {
  const blank = (other: CellValue['v']) => typeof other === 'string' ? '' : typeof other === 'boolean' ? false : 0;
  const x = a.v ?? blank(b.v), y = b.v ?? blank(a.v);
  const rank = (v: unknown) => typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2;
  if (rank(x) !== rank(y)) return rank(x) - rank(y);
  if (typeof x === 'number') return near(x, y as number) ? 0 : x - (y as number);
  const s = String(x).toLowerCase(), t = String(y).toLowerCase();
  return s < t ? -1 : s > t ? 1 : 0;
}

const test = (op: string, d: number): boolean =>
  op === '=' ? d === 0 : op === '<>' ? d !== 0 : op === '<' ? d < 0 : op === '>' ? d > 0 : op === '<=' ? d <= 0 : d >= 0;

/** Criterio de CONTAR.SI / SUMAR.SI: un valor, o un texto como ">=3". */
function criterion(c: CellValue): (x: CellValue) => boolean {
  let op = '=', ref: CellValue = c;
  if (typeof c.v === 'string') {
    const m = /^(<>|<=|>=|=|<|>)?([\s\S]*)$/.exec(c.v)!;
    op = m[1] ?? '=';
    ref = { v: textNumber(m[2]) ?? m[2] };
  }
  return x => {
    if (x.err) return false;
    if (ref.v === '') return test(op, x.v === null || x.v === '' ? 0 : 1);
    if (x.v === null || typeof x.v !== typeof ref.v) return op === '<>';
    return test(op, compare(x, ref));
  };
}

function roundTo(x: number, d: number): number {
  const k = Math.pow(10, Math.max(-12, Math.min(12, Math.trunc(d))));
  /* El 1e-9 relativo deshace el arrastre binario: 1,005 -> 1,01 como en Excel. */
  const y = Math.abs(x) * k;
  return Math.sign(x) * Math.round(y + y * 1e-12) / k;
}

const DEG = Math.PI / 180;
const trig = (x: number): number => Math.abs(x) < 1e-12 ? 0 : x;

/* ------------------------------------------------------------- evaluación */

/** Se lanza cuando seguir por recursión arriesga la pila: el que manda evalúa
 *  primero esa celda y reintenta. `chain` son las celdas que quedan esperando. */
class Deeper { chain: number[] = []; key: number; constructor(key: number) { this.key = key; } }

const DEPTH_LIMIT = 500;
const BUSY = 1;
const SPAN = 100000;

type Book = { sheet: Sheet; raw: Map<number, string>; keys: number[] | null };

function makeEval(sheets: Sheet[], resolver: Resolver | undefined) {
  const books: Book[] = sheets.map(sheet => {
    const raw = new Map<number, string>();
    for (const k of Object.keys(sheet.cells)) {
      const p = parseRef(k);
      const text = sheet.cells[k];
      if (p && typeof text === 'string' && text !== '') raw.set(p.r * MAX_COLS + p.c, text);
    }
    return { sheet, raw, keys: null };
  });
  const byName = new Map<string, number>();
  sheets.forEach((s, i) => byName.set(s.name.toLowerCase(), i));
  const memo = new Map<number, CellValue | typeof BUSY>();
  let depth = 0;

  const sheetIx = (node: RefNode, own: number): number =>
    node.sheet === null ? own : byName.get(node.sheet.toLowerCase()) ?? -1;

  function cell(si: number, pos: number): CellValue {
    const key = si * SPAN + pos;
    const got = memo.get(key);
    if (got !== undefined) return got === BUSY ? bad('#CICLO!') : got;
    const text = books[si]?.raw.get(pos);
    if (text === undefined) return EMPTY;
    if (text[0] !== '=' || text.length === 1) {
      const n = textNumber(text);
      const val: CellValue = { v: n ?? (text[0] === "'" ? text.slice(1) : text) };
      memo.set(key, val);
      return val;
    }
    if (depth >= DEPTH_LIMIT) throw new Deeper(key);
    return compute(key);
  }

  function compute(key: number): CellValue {
    const si = Math.floor(key / SPAN);
    const node = compiled(books[si].raw.get(key % SPAN)!);
    memo.set(key, BUSY);
    const cost = (node ? node.h : 1) + 4;
    depth += cost;
    try {
      const val = node ? value(node, si) : bad('#VALOR!');
      memo.set(key, val);
      return val;
    } catch (e) {
      if (e instanceof Deeper) { e.chain.push(key); throw e; }
      const val = bad('#VALOR!');
      memo.set(key, val);
      return val;
    } finally {
      depth -= cost;
    }
  }

  /** Corre `fn` resolviendo con una pila propia las cadenas demasiado hondas. */
  function drive(fn: () => CellValue): CellValue {
    const stack: number[] = [];
    for (;;) {
      try {
        depth = 0;
        if (!stack.length) return fn();
        const key = stack[stack.length - 1];
        const got = memo.get(key);
        if (got === undefined || got === BUSY) compute(key);
        stack.pop();
      } catch (e) {
        if (!(e instanceof Deeper)) throw e;
        /* La celda de arriba de la pila ya está; se añaden las que esperaban y,
           encima, la que hay que calcular primero. */
        const skip = stack.length ? 1 : 0;
        for (let i = e.chain.length - 1 - skip; i >= 0; i--) stack.push(e.chain[i]);
        stack.push(e.key);
      }
    }
  }

  /** Valor de un nodo donde se espera UNO solo. */
  function value(n: Node, own: number): CellValue {
    switch (n.t) {
      case 'lit': return n.val;
      case 'ref': {
        if (n.range) return bad('#VALOR!');
        const si = sheetIx(n, own);
        return si < 0 ? bad('#REF!') : cell(si, n.r1 * MAX_COLS + n.c1);
      }
      case 'un': {
        const x = toNum(value(n.a, own));
        if (typeof x !== 'number') return bad(x);
        return num(n.op === '-' ? -x : n.op === '%' ? x / 100 : x);
      }
      case 'bin': {
        const a = value(n.a, own);
        if (a.err) return a;
        const b = value(n.b, own);
        if (b.err) return b;
        if (n.op === '&') {
          const s = toText(a) + toText(b);
          return s.length > MAX_OUT ? bad('#VALOR!') : { v: s };
        }
        if (CMP.includes(n.op)) return { v: test(n.op, compare(a, b)) };
        const x = toNum(a), y = toNum(b);
        if (typeof x !== 'number') return bad(x);
        if (typeof y !== 'number') return bad(y);
        if (n.op === '+') return num(x + y);
        if (n.op === '-') return num(near(x, y) ? 0 : x - y);
        if (n.op === '*') return num(x * y);
        if (n.op === '/') return y === 0 ? bad('#DIV/0!') : num(x / y);
        return x === 0 && y < 0 ? bad('#DIV/0!') : num(Math.pow(x, y));
      }
      case 'call': return call(n.name, n.args, own);
    }
  }

  /** Recorre las celdas CON CONTENIDO de un rango (para sumar y contar no
   *  importa el resto). Devuelve false si la hoja no existe. */
  function each(n: RefNode, own: number, fn: (x: CellValue) => void): boolean {
    const si = sheetIx(n, own);
    if (si < 0) return false;
    const book = books[si];
    const inside = (pos: number) => {
      const c = pos % MAX_COLS, r = (pos - c) / MAX_COLS;
      return c >= n.c1 && c <= n.c2 && r >= n.r1 && r <= n.r2;
    };
    if ((n.c2 - n.c1 + 1) * (n.r2 - n.r1 + 1) > book.raw.size) {
      book.keys ??= [...book.raw.keys()].sort((a, b) => a - b);
      for (const pos of book.keys) if (inside(pos)) fn(cell(si, pos));
    } else {
      for (let r = n.r1; r <= n.r2; r++)
        for (let c = n.c1; c <= n.c2; c++)
          if (book.raw.has(r * MAX_COLS + c)) fn(cell(si, r * MAX_COLS + c));
    }
    return true;
  }

  /** Como Excel: de una referencia solo cuentan los números; un argumento
   *  escrito a mano se convierte. */
  function numbers(args: Node[], own: number): number[] | CellError {
    const out: number[] = [];
    let err: CellError | undefined;
    for (const a of args) {
      if (a.t === 'ref') {
        const found = each(a, own, x => {
          if (x.err) err ??= x.err;
          else if (typeof x.v === 'number') out.push(x.v);
        });
        if (!found) err ??= '#REF!';
      } else {
        const x = value(a, own);
        if (x.v === null && !x.err) continue;
        const v = toNum(x);
        if (typeof v === 'number') out.push(v);
        else err ??= v;
      }
      if (err) return err;
    }
    return out;
  }

  function call(name: string, args: Node[], own: number): CellValue {
    const f = BUILTIN.get(name);
    if (f === undefined) {
      const vals: CellValue[] = [];
      for (const a of args) {
        const x = value(a, own);
        if (x.err) return x;
        vals.push(x);
      }
      if (!resolver) return bad('#NOMBRE?');
      try {
        const res = resolver(name, vals);
        if (res === undefined) return bad('#NOMBRE?');
        if (res.err) return bad(res.err);
        if (typeof res.v === 'number') return num(res.v);
        if (typeof res.v === 'string') return { v: res.v.slice(0, MAX_OUT) };
        return { v: typeof res.v === 'boolean' ? res.v : null };
      } catch {
        return bad('#VALOR!');
      }
    }
    const [lo, hi] = ARITY.get(f)!;
    if (args.length < lo || args.length > hi) return bad('#VALOR!');
    const arg = (i: number): CellValue => value(args[i], own);

    switch (f) {
      case 'SI': {
        const c = toBool(arg(0));
        if (typeof c !== 'boolean') return bad(c);
        return c ? arg(1) : args.length > 2 ? arg(2) : { v: false };
      }
      case 'SI.ERROR': {
        const x = arg(0);
        /* Un ciclo no se tapa: es un error de la hoja, no de los datos. */
        return x.err && x.err !== '#CICLO!' ? arg(1) : x;
      }
      case 'SUMA': case 'PROMEDIO': case 'MIN': case 'MAX': case 'DESVEST': case 'MEDIANA': {
        const v = numbers(args, own);
        if (typeof v === 'string') return bad(v);
        const n = v.length;
        let sum = 0, min = Infinity, max = -Infinity;
        for (const x of v) { sum += x; if (x < min) min = x; if (x > max) max = x; }
        if (f === 'SUMA') return num(sum);
        if (f === 'MIN') return num(n ? min : 0);
        if (f === 'MAX') return num(n ? max : 0);
        if (f === 'PROMEDIO') return n ? num(sum / n) : bad('#DIV/0!');
        if (f === 'DESVEST') {
          if (n < 2) return bad('#DIV/0!');
          const mean = sum / n;
          return num(Math.sqrt(v.reduce((s, x) => s + (x - mean) * (x - mean), 0) / (n - 1)));
        }
        if (!n) return bad('#N/D');
        v.sort((a, b) => a - b);
        return num(n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2);
      }
      case 'CONTAR': case 'CONTARA': {
        let count = 0, cycle = false;
        const add = (x: CellValue) => {
          if (x.err === '#CICLO!') cycle = true;
          if (f === 'CONTAR' ? !x.err && typeof x.v === 'number' : x.v !== null || !!x.err) count++;
        };
        for (const a of args) {
          if (a.t !== 'ref') add(value(a, own));
          else if (!each(a, own, add)) return bad('#REF!');
        }
        return cycle ? bad('#CICLO!') : num(count);
      }
      case 'Y': case 'O': {
        const vals: boolean[] = [];
        let err: CellError | undefined;
        const add = (x: CellValue) => {
          const b = toBool(x);
          if (typeof b === 'boolean') vals.push(b);
          else err ??= b;
        };
        for (const a of args) {
          if (a.t !== 'ref') add(value(a, own));
          else if (!each(a, own, x => { if (x.err || typeof x.v !== 'string') add(x); })) return bad('#REF!');
        }
        if (err) return bad(err);
        if (!vals.length) return bad('#VALOR!');
        return { v: f === 'Y' ? vals.every(Boolean) : vals.some(Boolean) };
      }
      case 'NO': {
        const b = toBool(arg(0));
        return typeof b === 'boolean' ? { v: !b } : bad(b);
      }
      case 'CONTAR.SI': case 'SUMAR.SI': {
        const range = args[0], crit = arg(1), target = args.length > 2 ? args[2] : range;
        if (crit.err) return crit;
        if (range.t !== 'ref' || target.t !== 'ref') return bad('#VALOR!');
        const si = sheetIx(range, own), ti = sheetIx(target, own);
        if (si < 0 || ti < 0) return bad('#REF!');
        const match = criterion(crit);
        let total = 0;
        for (let r = range.r1; r <= range.r2; r++)
          for (let c = range.c1; c <= range.c2; c++) {
            const x = cell(si, r * MAX_COLS + c);
            if (x.err === '#CICLO!') return x;
            if (!match(x)) continue;
            if (f === 'CONTAR.SI') { total++; continue; }
            const tr = target.r1 + r - range.r1, tc = target.c1 + c - range.c1;
            if (!inGrid(tc, tr)) continue;
            const y = cell(ti, tr * MAX_COLS + tc);
            if (y.err) return y;
            if (typeof y.v === 'number') total += y.v;
          }
        return num(total);
      }
      case 'BUSCARV': {
        const key = arg(0), range = args[1], col = toNum(arg(2));
        if (key.err) return key;
        if (range.t !== 'ref') return bad('#VALOR!');
        if (typeof col !== 'number') return bad(col);
        const si = sheetIx(range, own), c = range.c1 + Math.trunc(col) - 1;
        if (si < 0 || c < range.c1 || c > range.c2) return bad('#REF!');
        /* Siempre exacta: una búsqueda «aproximada» sobre datos sin ordenar
           devuelve un número creíble y falso. */
        for (let r = range.r1; r <= range.r2; r++) {
          const x = cell(si, r * MAX_COLS + range.c1);
          if (x.err === '#CICLO!') return x;
          if (!x.err && x.v !== null && key.v !== null && compare(x, key) === 0)
            return cell(si, r * MAX_COLS + c);
        }
        return bad('#N/D');
      }
      case 'CONCATENAR': {
        let s = '', err: CellError | undefined;
        const add = (x: CellValue) => {
          if (x.err) err ??= x.err;
          else if (s.length <= MAX_OUT) s += toText(x);
        };
        for (const a of args) {
          if (a.t !== 'ref') add(value(a, own));
          else if (!each(a, own, add)) return bad('#REF!');
        }
        return err ? bad(err) : s.length > MAX_OUT ? bad('#VALOR!') : { v: s };
      }
    }

    /* El resto son funciones de números sueltos. */
    const v: number[] = [];
    for (let i = 0; i < args.length; i++) {
      const x = toNum(arg(i));
      if (typeof x !== 'number') return bad(x);
      v.push(x);
    }
    const [a, b, c] = v;
    switch (f) {
      case 'ABS': return num(Math.abs(a));
      case 'REDONDEAR': return num(roundTo(a, b ?? 0));
      case 'RAIZ': return num(Math.sqrt(a));
      case 'SENO': return num(trig(Math.sin(a * DEG)));
      case 'COS': return num(trig(Math.cos(a * DEG)));
      case 'TAN': return near(Math.abs(a % 180), 90) ? bad('#DIV/0!') : num(trig(Math.tan(a * DEG)));
      case 'ASENO': return num(Math.asin(a) / DEG);
      case 'ACOS': return num(Math.acos(a) / DEG);
      case 'ATAN': return num(Math.atan(a) / DEG);
      case 'ATAN2': return a === 0 && b === 0 ? bad('#DIV/0!') : num(Math.atan2(b, a) / DEG);
      case 'GRADOS': return num(a / DEG);
      case 'RADIANES': return num(a * DEG);
      case 'PI': return num(Math.PI);
      case 'POTENCIA': return a === 0 && b < 0 ? bad('#DIV/0!') : num(Math.pow(a, b));
      case 'RESIDUO': return b === 0 ? bad('#DIV/0!') : num(a - b * Math.floor(a / b));
      case 'ENTERO': return num(Math.floor(a));
      case 'SIGNO': return num(Math.sign(a));
      case 'ENTRE': return { v: (a >= b || near(a, b)) && (a <= c || near(a, c)) };
    }
    return bad('#NOMBRE?');
  }

  return { books, cell, value, drive };
}

/** Calcula todo. La clave del Map exterior es el `id` de la hoja (no el nombre,
 *  que el usuario puede cambiar) y la interior la celda ('A1'). Solo vienen las
 *  celdas con contenido. */
export function evalSheets(sheets: Sheet[], resolver?: Resolver): Map<string, Map<string, CellValue>> {
  const ev = makeEval(sheets, resolver);
  const out = new Map<string, Map<string, CellValue>>();
  ev.books.forEach((book, si) => {
    const m = new Map<string, CellValue>();
    for (const pos of book.raw.keys()) {
      const c = pos % MAX_COLS;
      m.set(refName(c, (pos - c) / MAX_COLS), ev.drive(() => ev.cell(si, pos)));
    }
    out.set(book.sheet.id, m);
  });
  return out;
}

const findSheet = (sheets: Sheet[], hoja: string): number => {
  const i = sheets.findIndex(s => s.id === hoja);
  return i >= 0 ? i : sheets.findIndex(s => s.name.toLowerCase() === String(hoja).toLowerCase());
};

/** Vista previa de un texto como si estuviera en `hoja` (id o nombre). No se
 *  escribe en ninguna celda, así que no detecta que se cite a sí mismo. */
export function evalOne(sheets: Sheet[], hoja: string, texto: string, resolver?: Resolver): CellValue {
  const text = String(texto ?? '').slice(0, MAX_TEXT);
  if (text === '') return { v: null };
  if (text[0] !== '=' || text.length === 1)
    return { v: textNumber(text) ?? (text[0] === "'" ? text.slice(1) : text) };
  const node = compiled(text);
  if (!node) return bad('#VALOR!');
  const ev = makeEval(sheets, resolver);
  const own = findSheet(sheets, hoja);
  try {
    return ev.drive(() => ev.value(node, own));
  } catch {
    return bad('#VALOR!');
  }
}

/* -------------------------------------------------- reescribir referencias */

const isFormula = (text: string): boolean => text.length > 1 && text[0] === '=';

/** Sustituye cada referencia por lo que diga `fn` (null = dejarla igual). */
function rewrite(text: string, fn: (tok: RefTok) => string | null): string {
  if (!isFormula(text)) return text;
  let out = '', last = 0;
  for (const tk of lex(text, 1)) {
    if (tk.t !== 'ref') continue;
    const rep = fn(tk);
    if (rep === null) continue;
    out += text.slice(last, tk.s) + rep;
    last = tk.e;
  }
  return out + text.slice(last);
}

const sheetPrefix = (name: string | null): string =>
  name === null ? ''
    : (/^[\p{L}_][\p{L}\p{N}_]*$/u.test(name) && !looseRef(name) ? name : "'" + name.replace(/'/g, "''") + "'") + '!';

const writeRef = (sheet: string | null, a: Ref, b: Ref | null): string =>
  sheetPrefix(sheet) + refName(a.c, a.r, a.absC, a.absR) + (b ? ':' + refName(b.c, b.r, b.absC, b.absR) : '');

/** Mueve las referencias relativas al copiar o rellenar; las `$` no se mueven. */
export function shiftFormula(text: string, dc: number, dr: number): string {
  const move = (p: Ref): Ref | null => {
    const q = { ...p, c: p.absC ? p.c : p.c + dc, r: p.absR ? p.r : p.r + dr };
    return inGrid(q.c, q.r) ? q : null;
  };
  return rewrite(text, tk => {
    const a = move(tk.a), b = tk.b ? move(tk.b) : null;
    return !a || (tk.b && !b) ? '#REF!' : writeRef(tk.sheet, a, b);
  });
}

/** Aplica `fn` al texto de todas las celdas. null si alguna fórmula ya no cabe:
 *  mejor no hacer la operación que guardar una fórmula cortada. */
function mapCells(sheet: Sheet, fn: (text: string) => string): Record<string, string> | null {
  const cells: Record<string, string> = {};
  for (const k of Object.keys(sheet.cells)) {
    const t = fn(sheet.cells[k]);
    if (t.length > MAX_TEXT && t.length > sheet.cells[k].length) return null;
    cells[k] = t;
  }
  return cells;
}

/** Insertar o borrar una fila o columna en la posición `k` (base 0). Devuelve
 *  hojas NUEVAS; si no se puede (empujaría datos fuera del tope, o sería la
 *  última fila) devuelve el MISMO arreglo, para que la interfaz lo note. */
function restructure(sheets: Sheet[], hoja: string, k: number, axis: 'r' | 'c', delta: 1 | -1): Sheet[] {
  const target = findSheet(sheets, hoja);
  const max = axis === 'r' ? MAX_ROWS : MAX_COLS;
  const size = axis === 'r' ? 'rows' : 'cols';
  if (target < 0 || !Number.isInteger(k) || k < 0 || k >= max) return sheets;
  const T = sheets[target];
  if (delta < 0 && T[size] <= 1) return sheets;
  if (delta > 0 && Object.keys(T.cells).some(key => {
    const p = parseRef(key);
    return !!p && p[axis] === max - 1 && p[axis] >= k;
  })) return sheets;
  const name = T.name.toLowerCase();

  const move = (tk: RefTok): string | null => {
    const a = { ...tk.a }, b = tk.b ? { ...tk.b } : null;
    if (!b) {
      if (delta < 0 && a[axis] === k) return '#REF!';
      if (a[axis] < k) return null;
      a[axis] += delta;
      return a[axis] >= max ? '#REF!' : writeRef(tk.sheet, a, null);
    }
    const lo = a[axis] <= b[axis] ? a : b, hi = lo === a ? b : a;
    if (hi[axis] < k) return null;
    if (delta < 0 && lo[axis] === k && hi[axis] === k) return '#REF!';
    if (delta > 0) {
      if (lo[axis] >= k) lo[axis] = Math.min(max - 1, lo[axis] + 1);
      hi[axis] = Math.min(max - 1, hi[axis] + 1);
    } else {
      if (lo[axis] > k) lo[axis]--;
      hi[axis]--;
    }
    return writeRef(tk.sheet, a, b);
  };

  const out: Sheet[] = [];
  for (let i = 0; i < sheets.length; i++) {
    const S = sheets[i];
    const cells = mapCells(S, t => rewrite(t, tk =>
      (tk.sheet === null ? i === target : tk.sheet.toLowerCase() === name) ? move(tk) : null));
    if (!cells) return sheets;
    if (i !== target) { out.push({ ...S, cells }); continue; }
    const moved: Record<string, string> = {};
    for (const key of Object.keys(cells)) {
      const p = parseRef(key);
      if (!p || (delta < 0 && p[axis] === k)) continue;
      if (p[axis] >= k) p[axis] += delta;
      moved[refName(p.c, p.r)] = cells[key];
    }
    const next: Sheet = { ...S, cells: moved };
    next[size] = Math.max(1, Math.min(max, S[size] + delta));
    if (S.inputs) {
      const marks: string[] = [];
      for (const key of S.inputs) {
        const p = parseRef(key);
        if (!p || (delta < 0 && p[axis] === k)) continue;
        if (p[axis] >= k) p[axis] += delta;
        if (inGrid(p.c, p.r)) marks.push(refName(p.c, p.r));
      }
      if (marks.length) next.inputs = marks; else delete next.inputs;
    }
    if (axis === 'c' && S.widths) {
      const w: Record<number, number> = {};
      for (const [key, px] of Object.entries(S.widths)) {
        const c = +key;
        if (delta < 0 && c === k) continue;
        const to = c >= k ? c + delta : c;
        if (to < max) w[to] = px;
      }
      if (Object.keys(w).length) next.widths = w; else delete next.widths;
    }
    out.push(next);
  }
  return out;
}

export const insertRow = (sheets: Sheet[], hoja: string, k: number): Sheet[] => restructure(sheets, hoja, k, 'r', 1);
export const deleteRow = (sheets: Sheet[], hoja: string, k: number): Sheet[] => restructure(sheets, hoja, k, 'r', -1);
export const insertCol = (sheets: Sheet[], hoja: string, k: number): Sheet[] => restructure(sheets, hoja, k, 'c', 1);
export const deleteCol = (sheets: Sheet[], hoja: string, k: number): Sheet[] => restructure(sheets, hoja, k, 'c', -1);

/** Cambia el nombre y las fórmulas que lo citan. Nombre vacío o repetido:
 *  devuelve el mismo arreglo. */
export function renameSheet(sheets: Sheet[], hoja: string, nombre: string): Sheet[] {
  const target = findSheet(sheets, hoja);
  const next = String(nombre ?? '').trim().slice(0, MAX_NAME);
  if (target < 0 || !next) return sheets;
  if (sheets.some((s, i) => i !== target && s.name.toLowerCase() === next.toLowerCase())) return sheets;
  const old = sheets[target].name.toLowerCase();
  const out: Sheet[] = [];
  for (let i = 0; i < sheets.length; i++) {
    const cells = mapCells(sheets[i], t => rewrite(t, tk =>
      tk.sheet !== null && tk.sheet.toLowerCase() === old ? writeRef(next, tk.a, tk.b) : null));
    if (!cells) return sheets;
    out.push({ ...sheets[i], name: i === target ? next : sheets[i].name, cells });
  }
  return out;
}

/* ------------------------------------------------- portapapeles y exportar */

/** Texto pegado desde Excel (TSV). Una celda con saltos de línea viene entre
 *  comillas; una comilla suelta se toma tal cual. */
export function parseClipboard(text: string): string[][] {
  const src = String(text ?? '').replace(/\r\n?/g, '\n');
  if (!src) return [];
  const rows: string[][] = [];
  let row: string[] = [], i = 0;
  const quoted = /"((?:[^"]|"")*)"(?=[\t\n]|$)/y;
  const plain = /[^\t\n]*/y;
  for (;;) {
    let m = src[i] === '"' ? at(quoted, src, i) : null;
    const cellText = m ? m[1].replace(/""/g, '"') : (m = at(plain, src, i)!)[0];
    i += m[0].length;
    if (row.length < MAX_COLS) row.push(cellText);
    if (src[i] === '\t') { i++; continue; }
    rows.push(row);
    row = [];
    i++;
    /* El salto final que añade Excel no es una fila más. */
    if (i >= src.length || rows.length >= MAX_ROWS) return rows;
  }
}

export function toClipboard(matriz: string[][]): string {
  return matriz.map(row => row.map(t =>
    /[\t\n\r]/.test(t) || t.startsWith('"') ? '"' + t.replace(/"/g, '""') + '"' : t).join('\t')).join('\n');
}

/** CSV de lo que se VE (valores, no fórmulas). `values` es el Map de esa hoja
 *  que devuelve evalSheets. Con `;` los números salen con coma decimal. */
export function toCsv(sheet: Sheet, values: Map<string, CellValue>, sep: string = ';'): string {
  let cols = 0, rows = 0;
  for (const k of Object.keys(sheet.cells)) {
    const p = parseRef(k);
    if (p && sheet.cells[k] !== '') { cols = Math.max(cols, p.c + 1); rows = Math.max(rows, p.r + 1); }
  }
  const lines: string[] = [];
  for (let r = 0; r < rows; r++) {
    const line: string[] = [];
    for (let c = 0; c < cols; c++) {
      const val = values.get(refName(c, r)) ?? EMPTY;
      let t = fmtCell(val, undefined, sep === ';');
      /* Un texto que empieza por =, +, - o @ se ejecutaría como fórmula al abrir
         el CSV en Excel: se desactiva con un apóstrofo. */
      if (typeof val.v === 'string' && !val.err && /^[=+\-@\t]./.test(t) && textNumber(t) === null) t = "'" + t;
      line.push(t.includes(sep) || /["\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t);
    }
    lines.push(line.join(sep));
  }
  return lines.join('\r\n');
}

/* ----------------------------------------------------------------- relleno */

/** Las `n` celdas que siguen a `textos` al arrastrar el relleno hacia abajo o a
 *  la derecha: fórmulas desplazadas, series de paso constante, sufijos
 *  numéricos (B1, B2 -> B3); si no hay patrón, se repite el bloque. */
export function fillSeries(textos: string[], n: number, dir: 'abajo' | 'derecha' = 'abajo'): string[] {
  const len = textos.length;
  if (!len || !(n > 0)) return [];
  const count = Math.min(Math.floor(n), MAX_ROWS);
  const formulas = textos.some(isFormula);
  const step = (v: number[]): number | null => {
    const d = v[1] - v[0];
    return v.every((x, i) => i === 0 || near(x - v[i - 1], d)) ? d : null;
  };

  if (!formulas && len >= 2) {
    const v = textos.map(textNumber);
    if (v.every(x => x !== null)) {
      const d = step(v as number[]);
      if (d !== null) {
        const comma = textos.some(t => t.includes(','));
        return Array.from({ length: count }, (_, i) =>
          fmtCell({ v: (v[len - 1] as number) + d * (i + 1) }, undefined, comma));
      }
    }
  }
  if (!formulas && textos.every(t => textNumber(t) === null)) {
    const parts = textos.map(t => /^([\s\S]*?\D)(\d{1,12})$/.exec(t));
    if (parts.every(m => m && m[1] === parts[0]![1])) {
      const v = parts.map(m => +m![2]);
      const d = len === 1 ? 1 : step(v);
      if (d !== null) {
        const last = parts[len - 1]![2];
        const pad = last.startsWith('0') ? last.length : 0;
        return Array.from({ length: count }, (_, i) =>
          parts[0]![1] + String(Math.max(0, v[len - 1] + d * (i + 1))).padStart(pad, '0'));
      }
    }
  }
  return Array.from({ length: count }, (_, i) => {
    const from = i % len, off = len + i - from;
    return dir === 'abajo' ? shiftFormula(textos[from], 0, off) : shiftFormula(textos[from], off, 0);
  });
}

/* ------------------------------------------------------------------ mostrar */

function fmtNum(x: number, dec?: number): string {
  let s: string;
  if (dec !== undefined) s = roundTo(x, Math.min(12, Math.max(0, dec))).toFixed(Math.min(12, Math.max(0, dec)));
  else {
    s = x.toFixed(6);
    if (s.includes('.') && !s.includes('e')) s = s.replace(/\.?0+$/, '');
  }
  return /^-0(\.0*)?$/.test(s) ? s.slice(1) : s;
}

/** Texto a mostrar: sin arrastre binario, hasta 6 decimales y sin ceros de más
 *  (o exactamente `dec` si se pide). `comma` pone coma decimal. */
export function fmtCell(value: CellValue, dec?: number, comma = false): string {
  if (value.err) return value.err;
  if (typeof value.v !== 'number') return toText(value);
  const s = fmtNum(value.v, dec);
  return comma ? s.replace('.', ',') : s;
}

/** Una coma entre cifras DENTRO de los paréntesis de una función sin ningún «;»:
 *  casi siempre quería separar datos. Devuelve el trozo ('90,91') o null. */
export function commaTrap(text: string): string | null {
  if (!text.startsWith('=')) return null;
  const bare = text.replace(/"(?:[^"]|"")*"/g, '""');
  for (const m of bare.matchAll(/[\p{L}][\p{L}\p{N}_.]*\(([^()]*)\)/gu)) {
    if (m[1].includes(';')) continue;
    const c = /\d+,\d+/.exec(m[1]);
    if (c) return c[0];
  }
  return null;
}
