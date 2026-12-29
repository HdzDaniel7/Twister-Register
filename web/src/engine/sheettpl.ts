/* =========================================================================
   PLANTILLAS DE HOJA

   Puntos de partida rellenables: el usuario las cambia como quiera. Los textos
   se piden con L(clave) (TPL_KEYS trae los de fábrica en es/en/de); las
   fórmulas van siempre en español, que el motor acepta en cualquier idioma.

   La barra se elige en una celda de cada plantilla y se pasa como último
   argumento: vacía = la barra activa. Así la misma hoja sirve para otra pieza
   sin reescribir fórmulas. `names` son los nombres de los dobleces.
   ========================================================================= */
import { colName, newSheet, MAX_COLS, MAX_ROWS } from './sheet.ts';
import type { Sheet } from './sheet.ts';

export type TplCtx = { n: number; names: string[]; L: (k: string) => string };
export type Template = { id: string; build(ctx: TplCtx): Sheet };

export const TPL_KEYS: { key: string; es: string; en: string; de: string }[] = ([
  ['tpl.check', 'Chequeo de pieza', 'Part check', 'Teileprüfung'],
  ['tpl.batch', 'Lote de 5 piezas', 'Batch of 5 parts', 'Los mit 5 Teilen'],
  ['tpl.shift', 'Arranque de turno', 'Shift start', 'Schichtbeginn'],
  ['tpl.cost', 'Costo y peso', 'Cost and weight', 'Kosten und Gewicht'],
  ['tpl.bar', 'Barra (vacío = activa)', 'Bar (blank = active)', 'Stab (leer = aktiver)'],
  ['tpl.tol', 'Tolerancia ±°', 'Tolerance ±°', 'Toleranz ±°'],
  ['tpl.bend', 'Doblez', 'Bend', 'Biegung'],
  ['tpl.nominal', 'Nominal °', 'Nominal °', 'Sollwert °'],
  ['tpl.measured', 'Medido °', 'Measured °', 'Gemessen °'],
  ['tpl.dev', 'Desviación ° (+ abierto)', 'Deviation ° (+ open)', 'Abweichung ° (+ offen)'],
  ['tpl.state', 'Estado', 'Status', 'Status'],
  ['tpl.ok', 'DENTRO', 'IN', 'i.O.'],
  ['tpl.out', 'FUERA', 'OUT', 'n.i.O.'],
  ['tpl.outCount', 'Fuera de tolerancia', 'Out of tolerance', 'Außerhalb Toleranz'],
  ['tpl.piece', 'Pieza', 'Part', 'Teil'],
  ['tpl.mean', 'Media', 'Mean', 'Mittelwert'],
  ['tpl.range', 'Rango', 'Range', 'Spannweite'],
  ['tpl.std', 'Desv. estándar', 'Std. deviation', 'Standardabw.'],
  ['tpl.meanDev', 'Media − nominal', 'Mean − nominal', 'Mittel − Soll'],
  ['tpl.date', 'Fecha', 'Date', 'Datum'],
  ['tpl.who', 'Quién', 'Who', 'Wer'],
  ['tpl.item', 'Punto a revisar', 'Item to check', 'Prüfpunkt'],
  ['tpl.done', 'Hecho (marcar x)', 'Done (mark x)', 'Erledigt (x)'],
  ['tpl.note', 'Nota', 'Note', 'Notiz'],
  ['tpl.progress', 'Avance', 'Progress', 'Fortschritt'],
  ['tpl.tooling', 'Herramental: dado y radio correctos', 'Tooling: correct die and radius', 'Werkzeug: richtige Matrize und Radius'],
  ['tpl.clamp', 'Herramental: mordaza y apoyo ajustados', 'Tooling: clamp and pressure die set', 'Werkzeug: Spann- und Gleitbacke eingestellt'],
  ['tpl.material', 'Material: aleación y temple', 'Material: alloy and temper', 'Material: Legierung und Zustand'],
  ['tpl.section', 'Material: medidas de la sección', 'Material: section dimensions', 'Material: Querschnittsmaße'],
  ['tpl.batchNo', 'Material: número de lote', 'Material: lot number', 'Material: Chargennummer'],
  ['tpl.program', 'Programa y compensación cargados', 'Program and compensation loaded', 'Programm und Korrektur geladen'],
  ['tpl.safety', 'Seguridad: paro de emergencia probado', 'Safety: emergency stop tested', 'Sicherheit: Not-Aus geprüft'],
  ['tpl.firstBent', 'Primera pieza doblada', 'First part bent', 'Erstes Teil gebogen'],
  ['tpl.firstMeas', 'Primera pieza medida', 'First part measured', 'Erstes Teil gemessen'],
  ['tpl.firstOk', 'Primera pieza aprobada', 'First part approved', 'Erstes Teil freigegeben'],
  ['tpl.length', 'Largo (mm)', 'Length (mm)', 'Länge (mm)'],
  ['tpl.weight', 'Peso por pieza (kg)', 'Weight per part (kg)', 'Gewicht je Teil (kg)'],
  ['tpl.bends', 'Número de dobleces', 'Number of bends', 'Anzahl Biegungen'],
  ['tpl.priceKg', 'Precio del material por kg', 'Material price per kg', 'Materialpreis je kg'],
  ['tpl.scrap', 'Merma %', 'Scrap %', 'Verschnitt %'],
  ['tpl.minBend', 'Minutos por doblez', 'Minutes per bend', 'Minuten je Biegung'],
  ['tpl.rate', 'Costo por hora de máquina', 'Machine cost per hour', 'Maschinenstundensatz'],
  ['tpl.matCost', 'Costo de material', 'Material cost', 'Materialkosten'],
  ['tpl.workCost', 'Costo de doblado', 'Bending cost', 'Biegekosten'],
  ['tpl.unitCost', 'Costo por pieza', 'Cost per part', 'Kosten je Teil'],
  ['tpl.qty', 'Cantidad de piezas', 'Number of parts', 'Stückzahl'],
  ['tpl.totalCost', 'Costo del pedido', 'Order cost', 'Auftragskosten'],
  ['tpl.totalKg', 'Peso del pedido (kg)', 'Order weight (kg)', 'Auftragsgewicht (kg)'],
] as const).map(([key, es, en, de]) => ({ key, es, en, de }));

const PIECES = 5;

/** Dobleces que caben con sus filas de encabezado. */
const bendCount = (ctx: TplCtx): number => Math.max(1, Math.min(MAX_ROWS - 20, Math.floor(ctx.n) || 1));
const bendName = (ctx: TplCtx, i: number): string => ctx.names[i] || 'D' + (i + 1);
/** Un nombre de doblez o una traducción nunca debe acabar siendo fórmula. */
const plain = (s: string): string => s.startsWith('=') || s.startsWith("'") ? "'" + s : s;
/** Texto dentro de una fórmula. */
const quote = (s: string): string => '"' + s.replace(/"/g, '""') + '"';

/** Hoja nueva rellenada por filas; '' deja la celda vacía. */
function build(id: string, name: string, rows: string[][], widths: number[], inputs: string[]): Sheet {
  const sh = newSheet(name, 'tpl-' + id);
  let cols = widths.length;
  rows.forEach((row, r) => {
    cols = Math.max(cols, row.length);
    row.forEach((text, c) => { if (text !== '') sh.cells[colName(c) + (r + 1)] = text; });
  });
  sh.cols = Math.min(MAX_COLS, cols);
  sh.rows = Math.min(MAX_ROWS, rows.length + 5);
  sh.widths = Object.fromEntries(widths.map((w, i) => [i, w]));
  /* una celda con fórmula no es entrada: «Vaciar entradas» la borraría */
  sh.inputs = inputs.filter(k => !(sh.cells[k] || '').startsWith('='));
  return sh;
}

/** Las celdas de esas columnas entre dos filas. */
const span = (cols: string, a: number, b: number): string[] => {
  const out: string[] = [];
  for (let r = a; r <= b; r++) for (const c of cols) out.push(c + r);
  return out;
};

export const TEMPLATES: Template[] = [
  {
    id: 'check',
    build(ctx) {
      const { L } = ctx, n = bendCount(ctx), first = 5, last = first + n - 1;
      const rows: string[][] = [
        [plain(L('tpl.bar')), ''],
        [plain(L('tpl.tol')), '=TOLANG()'],
        [plain(L('tpl.outCount')), `=CONTAR.SI(E${first}:E${last};${quote(L('tpl.out'))})`],
        ['tpl.bend', 'tpl.nominal', 'tpl.measured', 'tpl.dev', 'tpl.state'].map(k => plain(L(k))),
      ];
      for (let i = 0; i < n; i++) {
        const r = first + i;
        rows.push([
          plain(bendName(ctx, i)),
          /* con una pieza, el diseño contra el que ELLA se compara; nunca lo medido */
          `=SI.ERROR(MEDIDO(${i + 1};$B$1)-DESV(${i + 1};$B$1);DISENO(${i + 1};$B$1))`,
          `=SI.ERROR(MEDIDO(${i + 1};$B$1);"")`,
          `=SI(C${r}="";"";C${r}-B${r})`,
          `=SI(D${r}="";"";SI(ABS(D${r})<=$B$2;${quote(L('tpl.ok'))};${quote(L('tpl.out'))}))`,
        ]);
      }
      return build('check', L('tpl.check'), rows, [190, 90, 90, 190, 90], ['B1']);
    },
  },
  {
    id: 'batch',
    build(ctx) {
      const { L } = ctx, n = bendCount(ctx), first = 4;
      const head = [plain(L('tpl.bend')), plain(L('tpl.nominal'))];
      for (let p = 1; p <= PIECES; p++) head.push(plain(L('tpl.piece') + ' ' + p));
      for (const k of ['tpl.mean', 'tpl.range', 'tpl.std', 'tpl.meanDev', 'tpl.state']) head.push(plain(L(k)));
      const rows: string[][] = [
        [plain(L('tpl.bar')), ''],
        [plain(L('tpl.tol')), '=TOLANG()'],
        head,
      ];
      for (let i = 0; i < n; i++) {
        const r = first + i, data = `C${r}:G${r}`;
        rows.push([
          plain(bendName(ctx, i)),
          `=DISENO(${i + 1};$B$1)`,
          '', '', '', '', '',
          `=SI(CONTAR(${data})=0;"";PROMEDIO(${data}))`,
          `=SI(CONTAR(${data})=0;"";MAX(${data})-MIN(${data}))`,
          `=SI(CONTAR(${data})<2;"";DESVEST(${data}))`,
          `=SI(H${r}="";"";H${r}-B${r})`,
          /* Dentro solo si TODAS las piezas caben, no solo la media. */
          `=SI(H${r}="";"";SI(Y(MIN(${data})>=B${r}-$B$2;MAX(${data})<=B${r}+$B$2);` +
            `${quote(L('tpl.ok'))};${quote(L('tpl.out'))}))`,
        ]);
      }
      return build('batch', L('tpl.batch'), rows, [150, 90, 70, 70, 70, 70, 70, 80, 70, 110, 120, 80],
        ['B1', ...span('CDEFG', first, first + n - 1)]);
    },
  },
  {
    id: 'shift',
    build(ctx) {
      const { L } = ctx;
      const items = ['tooling', 'clamp', 'material', 'section', 'batchNo', 'program', 'safety',
        'firstBent', 'firstMeas', 'firstOk'];
      const first = 5, last = first + items.length - 1;
      const rows: string[][] = [
        [plain(L('tpl.date')), ''],
        [plain(L('tpl.who')), ''],
        [plain(L('tpl.progress')), `=CONTARA(B${first}:B${last})&" / ${items.length}"`],
        ['tpl.item', 'tpl.done', 'tpl.date', 'tpl.note'].map(k => plain(L(k))),
        ...items.map(k => [plain(L('tpl.' + k))]),
      ];
      return build('shift', L('tpl.shift'), rows, [260, 110, 90, 180], ['B1', 'B2', ...span('BCD', first, last)]);
    },
  },
  {
    id: 'cost',
    build(ctx) {
      const { L } = ctx;
      const row = (k: string, text = ''): string[] => [plain(L(k)), text];
      /* Los datos sin rellenar dejan el resultado vacío, no un costo de 0. */
      const need = (cells: string[], formula: string): string =>
        `=SI(O(${cells.map(c => c + '=""').join(';')});"";${formula})`;
      const rows = [
        row('tpl.bar'),                                              // 1
        row('tpl.length', '=LARGO($B$1)'),                           // 2
        row('tpl.weight', '=PESO($B$1)'),                            // 3
        row('tpl.bends', '=DOBLECES($B$1)'),                             // 4
        row('tpl.priceKg'),                                          // 5
        row('tpl.scrap', '0'),                                       // 6
        row('tpl.minBend'),                                          // 7
        row('tpl.rate'),                                             // 8
        row('tpl.matCost', need(['B3', 'B5'], 'B3*B5*(1+B6%)')),     // 9
        row('tpl.workCost', need(['B4', 'B7', 'B8'], 'B4*B7*B8/60')),// 10
        row('tpl.unitCost', need(['B9', 'B10'], 'B9+B10')),          // 11
        row('tpl.qty'),                                              // 12
        row('tpl.totalCost', need(['B11', 'B12'], 'B11*B12')),       // 13
        row('tpl.totalKg', need(['B3', 'B12'], 'B3*B12*(1+B6%)')),   // 14
      ];
      return build('cost', L('tpl.cost'), rows, [230, 110], ['B1', 'B5', 'B6', 'B7', 'B8', 'B12']);
    },
  },
];
