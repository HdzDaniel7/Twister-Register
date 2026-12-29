#!/usr/bin/env node
/**
 * Pruebas del motor de la hoja de cálculo (src/engine/sheet.ts) y sus
 * plantillas.
 *
 *     node test/hoja.test.js
 *
 * Sale con código 1 si alguna prueba falla.
 */
import * as S from '../src/engine/sheet.ts';
import { TEMPLATES, TPL_KEYS } from '../src/engine/sheettpl.ts';

let fails = 0;
function ok(name, cond, detail = '') {
  console.log(`${cond ? ' PASA' : 'FALLA'}  ${name}${detail ? '   ' + detail : ''}`);
  if (!cond) fails++;
}

const book = (cells, extra = []) => [{ ...S.newSheet('Hoja1', 'a'), cells }, ...extra];
const other = (name, cells, id = 'b') => ({ ...S.newSheet(name, id), cells });
const show = x => x.err ?? x.v;
const ev = (formula, cells = {}, resolver) => show(S.evalOne(book(cells), 'a', formula, resolver));
function eq(formula, want, cells, resolver) {
  const got = ev(formula, cells, resolver);
  const same = typeof want === 'number' ? typeof got === 'number' && Math.abs(got - want) < 1e-9 : got === want;
  ok(`${formula} → ${JSON.stringify(want)}`, same, same ? '' : 'salió ' + JSON.stringify(got));
}

console.log('\n— números, coma y precedencia —');
eq('=1,5', 1.5);
eq('=1.5+1,5', 3);
eq('=SUMA(1;2)', 3);
eq('=SUMA(1,2)', 1.2);
eq('=SUMA(1, 2)', 3);
eq('=SUMA(A1,B2)', 7, { A1: '3', B2: '4' });
eq('=SUMA(1,5,2)', 3.5);
eq('=SUMA(A1,5)', 8, { A1: '3' });
eq('=-2^2', 4);
eq('=0-2^2', -4);
eq('=2^3^2', 64);
eq('=2+3*4', 14);
eq('=(2+3)*4', 20);
eq('=50%', 0.5);
eq('=-50%*4', -2);
eq('="a"&1+1&"b"', 'a2b');
eq('=1+1=2', true);
eq('=0,1+0,2=0,3', true);
eq('=90,3-90<=0,3', true);
eq('=2<>3', true);
eq('="abc"="ABC"', true);
eq('=VERDADERO', true);
eq('=falso', false);
eq('="di ""hola"""', 'di "hola"');
eq('=1/0', '#DIV/0!');
eq('=Z1+2', 2);
eq('=A1*2', 5, { A1: ' 2,5 ' });
eq('=A1+1', '#VALOR!', { A1: 'hola' });
eq('=ZZ1', '#REF!');
eq('=A501', '#REF!');
eq('=NADA(1)', '#NOMBRE?');
eq('=1.2.3', '#VALOR!');
eq('=1,000,5', '#VALOR!');
ok('A1 sola y vacía queda vacía, no 0', ev('=A1') === null);

console.log('\n— funciones —');
const col = { A1: '1', A2: '2', A3: 'texto', A4: '', A5: '6' };
eq('=SUMA(A1:A5)', 9, col);
eq('=sum(a1:a5)', 9, col);
eq('=PROMEDIO(A1:A5)', 3, col);
eq('=MIN(A1:A5)', 1, col);
eq('=MAX(A1:A5;10)', 10, col);
eq('=CONTAR(A1:A5)', 3, col);
eq('=CONTARA(A1:A5)', 4, col);
eq('=CONTAR.SI(A1:A5;">=2")', 2, col);
eq('=CONTAR.SI(A1:A5;"TEXTO")', 1, col);
eq('=SUMAR.SI(A1:A5;">1")', 8, col);
eq('=SUMAR.SI(A1:A2;2;B1:B2)', 20, { ...col, B1: '10', B2: '20' });
eq('=PROMEDIO(C1:C3)', '#DIV/0!');
eq('=MEDIANA(5;1;3;2)', 2.5);
eq('=DESVEST(2;4;4;4;5;5;7;9)', Math.sqrt(32 / 7));
eq('=REDONDEAR(1,005;2)', 1.01);
eq('=REDONDEAR(-2,5)', -3);
eq('=RAÍZ(9)', 3);
eq('=sqrt(-1)', '#VALOR!');
eq('=SENO(30)', 0.5);
eq('=COS(90)', 0);
eq('=TAN(90)', '#DIV/0!');
eq('=ASENO(0,5)', 30);
eq('=ATAN2(1;1)', 45);
eq('=GRADOS(PI())', 180);
eq('=RADIANES(180)', Math.PI);
eq('=POTENCIA(2;10)', 1024);
eq('=RESIDUO(-7;3)', 2);
eq('=ENTERO(-1,5)', -2);
eq('=SIGNO(-9)', -1);
eq('=ABS(-4)', 4);
eq('=SI(A1>0;"si";1/0)', 'si', { A1: '1' });
eq('=SI(0;1)', false);
eq('=Y(1;VERDADERO)', true);
eq('=O(0;FALSO)', false);
eq('=NO(0)', true);
eq('=SI.ERROR(1/0;"x")', 'x');
eq('=CONCATENAR("a";1,5;A1)', 'a1.5z', { A1: 'z' });
eq('=BUSCARV("b";A1:B3;2;FALSO)', 2, { A1: 'a', B1: '1', A2: 'B', B2: '2' });
eq('=BUSCARV("q";A1:B3;2)', '#N/D', { A1: 'a', B1: '1' });
eq('=ENTRE(5;1;5)', true);
eq('=SUMA(A1:A2)+1', '#REF!', { A1: '#REF!', A2: '=Nada!A1' });
ok('FUNCS: todas evalúan (ninguna da #NOMBRE?)',
  S.FUNCS.every(f => ev(`=${f.name}(1;1;1)`) !== '#NOMBRE?' && ev(`=${f.alias}(1;1;1)`) !== '#NOMBRE?'));

console.log('\n— otras hojas, texto y ciclos —');
const two = book({ A1: "=Hoja2!A1+'Mi hoja'!A1", A2: "=SUMA('Mi hoja'!A1:B3)", A3: '=Otra!A1' },
  [other('Hoja2', { A1: '5' }), other('Mi hoja', { A1: '7', B3: '1' }, 'c')]);
const R = S.evalSheets(two);
ok('referencia a otra hoja', show(R.get('a').get('A1')) === 12);
ok('rango en hoja con espacios', show(R.get('a').get('A2')) === 8);
ok('hoja que no existe → #REF!', show(R.get('a').get('A3')) === '#REF!');

const txt = S.evalSheets(book({ A1: '=', A2: "'=1+1", A3: 'hola =1', A4: '+5,5', A5: '1-2', A6: '=(', A7: '="', A8: '=hola mundo' })).get('a');
ok('«=» solo es texto', show(txt.get('A1')) === '=');
ok('apóstrofo fuerza texto', show(txt.get('A2')) === '=1+1');
ok('texto con = en medio', show(txt.get('A3')) === 'hola =1');
ok('número con signo y coma', show(txt.get('A4')) === 5.5);
ok('«1-2» es texto', show(txt.get('A5')) === '1-2');
ok('fórmulas rotas dan error, no excepción', ['A6', 'A7', 'A8'].every(k => txt.get(k).err === '#VALOR!'));

const cyc = S.evalSheets(book({ A1: '=A1', B1: '=B2', B2: '=B1', C1: '=SI.ERROR(C2;0)', C2: '=C1', D1: '=B1+1', E1: '=SUMA(E1:E3)', F1: '=CONTAR(F1:F2)' })).get('a');
ok('ciclos directos, dobles, con SI.ERROR y en rangos',
  ['A1', 'B1', 'B2', 'C1', 'C2', 'D1', 'E1', 'F1'].every(k => cyc.get(k).err === '#CICLO!'));
ok('SI no evalúa la rama que no toca (no inventa ciclo)', ev('=SI(1;2;A1)', { A1: '=A1' }) === 2);

/* Las cadenas se escriben al revés (la primera depende de la última) para que
   la primera consulta tenga que bajar hasta el fondo. */
const chain = {};
for (let i = 1; i < 500; i++) chain['A' + i] = `=A${i + 1}+1`;
chain.A500 = '1';
ok('cadena de 500', show(S.evalSheets(book(chain)).get('a').get('A1')) === 500);
const long = {};
const name = i => S.refName(Math.floor(i / 500), i % 500);
const N = 26000;
for (let i = 0; i < N - 1; i++) long[name(i)] = `=${name(i + 1)}+1`;
long[name(N - 1)] = '1';
ok('cadena de 26000 sin desbordar la pila', show(S.evalSheets(book(long)).get('a').get('A1')) === N);
long[name(N - 1)] = '=A1';
ok('ciclo de 26000', S.evalSheets(book(long)).get('a').get('A1').err === '#CICLO!');
const heavy = {};
for (let i = 1; i < 500; i++) heavy['A' + i] = `=${'-'.repeat(480)}A${i + 1}`;
heavy.A500 = '1';
ok('cadena de fórmulas muy anidadas', show(S.evalSheets(book(heavy)).get('a').get('A1')) === 1);
ok('500 paréntesis', ev('=' + '('.repeat(240) + '1' + ')'.repeat(240)) === 1);
const deepRange = {};
for (let i = 1; i < 200; i++) deepRange['A' + i] = `=A${i + 1}`;
deepRange.A200 = '=SUMA(B1:H500)';
for (const c of 'BCDEFGH') for (let r = 1; r <= 500; r++) deepRange[c + r] = '=1';
const t0 = performance.now();
ok('rango grande al fondo de una cadena', show(S.evalSheets(book(deepRange)).get('a').get('A1')) === 3500);
ok('... y sin coste cuadrático', performance.now() - t0 < 1000);

console.log('\n— entrada maliciosa —');
for (const nm of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf']) {
  ok(`${nm}() y ${nm} → #NOMBRE?`, ev(`=${nm}()`) === '#NOMBRE?' && ev(`=${nm}`) === '#NOMBRE?');
  ok(`${nm}!A1 → #REF!`, ev(`=${nm}!A1`) === '#REF!');
}
const evil = S.normSheets(JSON.parse(
  '[{"id":"x","name":"__proto__","cells":{"__proto__":"1","constructor":"2","a1":"=__proto__!B1","B1":"3","ZZ9":"4","C1":{"x":1}},"widths":{"__proto__":9,"0":5000}}, null, 7, {"id":"x","name":"__PROTO__"}]'));
ok('normSheets tira claves raras', Object.keys(evil[0].cells).sort().join() === 'A1,B1' && evil[0].widths[0] === 600);
ok('normSheets no contamina el prototipo', ({}).x === undefined && Object.getPrototypeOf(evil[0].cells) === Object.prototype);
ok('ids y nombres repetidos se separan', evil.length === 2 && evil[0].id !== evil[1].id && evil[0].name.toLowerCase() !== evil[1].name.toLowerCase());
ok('hoja llamada __proto__ funciona', show(S.evalSheets(evil).get('x').get('A1')) === 3);
ok('topes', S.normSheets(Array(30).fill({ cols: 999, rows: 9999, cells: { A1: 'x'.repeat(900) } })).length === 20 &&
  S.normSheets([{ cols: 999, rows: 9999, cells: { A1: 'x'.repeat(900) } }])[0].cells.A1.length === 500 &&
  S.normSheets([{ cols: 999, rows: 9999 }])[0].cols === 52 && S.normSheets('x').length === 0);
const bomb = { A1: 'xxxxxxxxxx' };
for (let i = 2; i <= 60; i++) bomb['A' + i] = `=A${i - 1}&A${i - 1}`;
ok('texto que crece sin fin se corta', S.evalSheets(book(bomb)).get('a').get('A60').err === '#VALOR!');
ok('resolver que lanza → #VALOR!', ev('=X()', {}, () => { throw new Error('boom'); }) === '#VALOR!');
ok('resolver con NaN → #VALOR!', ev('=X()', {}, () => ({ v: NaN })) === '#VALOR!');

console.log('\n— resolver —');
const seen = [];
const res = (n, a) => { seen.push([n, a.map(x => x.v)]); return n === 'SECCION' ? { v: 12 } : n === 'TOLANG' ? { v: 0.5 } : undefined; };
eq('=Sección("ancho";"B1")*2', 24, {}, res);
ok('nombre en mayúsculas sin acentos y argumentos evaluados', seen[0][0] === 'SECCION' && seen[0][1].join() === 'ancho,B1');
eq('=TOLANG', 0.5, {}, res);

console.log('\n— referencias: copiar, insertar, borrar, renombrar —');
ok('parseRef / refName', S.parseRef('B12').c === 1 && S.parseRef('B12').r === 11 && S.parseRef('$AZ$500').c === 51 &&
  S.parseRef('BA1') === null && S.parseRef('A0') === null && S.refName(26, 0) === 'AA1' && S.refName(1, 1, true) === '$B2');
ok('shiftFormula respeta $ y texto', S.shiftFormula('=A1+$B$2+A$3+$C4+"A1"+SUMA(A1:B2)', 1, 2) ===
  '=B3+$B$2+B$3+$C6+"A1"+SUMA(B3:C4)');
ok('shiftFormula fuera de rango', S.shiftFormula('=A1+B5', -1, 0) === '=#REF!+A5');
ok('el #REF! se evalúa', ev('=#REF!+1') === '#REF!');
ok('shiftFormula no toca texto ni funciones', S.shiftFormula('A1', 1, 1) === 'A1' && S.shiftFormula('=ATAN2(1;A1)', 0, 1) === '=ATAN2(1;A2)');

const base = () => book({ A1: '1', A2: '2', A3: '3', B1: '=SUMA(A1:A3)', B3: '=$A$3' }, [other('Hoja2', { A1: '=Hoja1!A2+A2' })]);
let x = S.insertRow(base(), 'Hoja1', 1);
ok('insertRow mueve y reescribe', x[0].cells.A3 === '2' && x[0].cells.B1 === '=SUMA(A1:A4)' && x[0].cells.B4 === '=$A$4' &&
  x[1].cells.A1 === '=Hoja1!A3+A2' && x[0].rows === 31);
x = S.deleteRow(base(), 'a', 1);
ok('deleteRow encoge rangos y marca #REF!', x[0].cells.B1 === '=SUMA(A1:A2)' && x[0].cells.B2 === '=$A$2' &&
  x[1].cells.A1 === '=#REF!+A2' && x[0].cells.A2 === '3');
x = S.insertCol(base(), 'a', 0);
ok('insertCol', x[0].cells.C1 === '=SUMA(B1:B3)' && x[1].cells.A1 === '=Hoja1!B2+A2');
x = S.deleteCol(base(), 'a', 0);
ok('deleteCol', x[0].cells.A1 === '=SUMA(#REF!)' && x[1].cells.A1 === '=Hoja1!#REF!+A2' || x[0].cells.A1 === '=SUMA(#REF!)' && x[1].cells.A1 === '=#REF!+A2', x[0].cells.A1 + ' ' + x[1].cells.A1);
const full = book({ A500: '9' });
ok('insertar no tira datos por el final', S.insertRow(full, 'a', 0) === full);
x = S.renameSheet(base(), 'Hoja1', "Turno d'hoy");
ok('renameSheet cita con comillas', x[0].name === "Turno d'hoy" && x[1].cells.A1 === "='Turno d''hoy'!A2+A2");
ok('... y la fórmula sigue viva', show(S.evalSheets(x).get('b').get('A1')) === 2);
const b0 = base();
ok('renameSheet no acepta vacío ni repetido', S.renameSheet(b0, 'a', ' ') === b0 && S.renameSheet(b0, 'a', 'hoja2') === b0);

console.log('\n— portapapeles, CSV, relleno y formato —');
const m = S.parseClipboard('a\t"l1\nl2"\t"di ""x"""\r\n1,5\t\t"suelta\r\n');
ok('parseClipboard', JSON.stringify(m) === JSON.stringify([['a', 'l1\nl2', 'di "x"'], ['1,5', '', '"suelta']]), JSON.stringify(m));
ok('toClipboard ida y vuelta', JSON.stringify(S.parseClipboard(S.toClipboard(m))) === JSON.stringify(m));
const cs = book({ A1: 'a;b', B1: '=1/4', A2: "'=cmd", B2: '-3' });
const csv = S.toCsv(cs[0], S.evalSheets(cs).get('a'), ';');
ok('toCsv', csv === '"a;b";0,25\r\n\'=cmd;-3', JSON.stringify(csv));
const fill = (t, n, d) => S.fillSeries(t, n, d).join('|');
ok('serie numérica', fill(['1', '3'], 3) === '5|7|9' && fill(['0,1', '0,2'], 2) === '0,3|0,4');
ok('número solo se copia', fill(['4'], 2) === '4|4');
ok('sufijo numérico', fill(['B1', 'B2'], 2) === 'B3|B4' && fill(['Pieza 09'], 2) === 'Pieza 10|Pieza 11');
ok('sin patrón repite', fill(['x', 'y'], 3) === 'x|y|x');
ok('fórmulas se desplazan', fill(['=A1*$B$1'], 2) === '=A2*$B$1|=A3*$B$1' && fill(['=A1'], 2, 'derecha') === '=B1|=C1');
ok('fmtCell', S.fmtCell({ v: 0.1 + 0.2 }) === '0.3' && S.fmtCell({ v: 2 }) === '2' && S.fmtCell({ v: -1e-9 }) === '0' &&
  S.fmtCell({ v: 1.5 }, 3, true) === '1,500' && S.fmtCell({ v: null }) === '' && S.fmtCell({ v: true }) === 'VERDADERO' &&
  S.fmtCell({ v: null, err: '#N/D' }) === '#N/D' && S.fmtCell({ v: 100 }) === '100');
ok('sheetIsEmpty', S.sheetIsEmpty(S.newSheet('h', 'h')) && !S.sheetIsEmpty(base()[0]));

console.log('\n— plantillas —');
const keys = new Map(TPL_KEYS.map(k => [k.key, k]));
ok('claves únicas y completas', keys.size === TPL_KEYS.length && TPL_KEYS.every(k => k.es && k.en && k.de));
const bar = (n, a) => {
  if (n === 'TOLANG') return { v: 0.5 };
  if (n === 'INTERNO' || n === 'DISENO') return { v: 90 };
  if (n === 'MEDIDO') return a[0].v === 1 ? { v: 90.5 } : a[0].v === 2 ? { v: 91 } : { v: null, err: '#N/D' };
  if (n === 'LARGO') return { v: 1200 };
  if (n === 'PESO') return { v: 2 };
  if (n === 'DOBLECES') return { v: 3 };
  return undefined;
};
for (const lang of ['es', 'en', 'de']) {
  const missing = [];
  const L = k => { if (!keys.has(k)) missing.push(k); return keys.get(k)?.[lang] ?? k; };
  const sheets = TEMPLATES.map(t => t.build({ n: 3, names: ['D1', '=malo'], L }));
  const all = S.evalSheets(sheets, bar);
  const errs = [];
  for (const [id, cells] of all) for (const [k, v] of cells) if (v.err) errs.push(`${id}!${k} ${v.err}`);
  ok(`[${lang}] sin claves sueltas ni errores`, !missing.length && !errs.length, [...missing, ...errs].join(' '));
  ok(`[${lang}] normSheets las deja igual`, JSON.stringify(S.normSheets(sheets)) === JSON.stringify(sheets));
}
const L = k => keys.get(k).es;
const tpl = id => TEMPLATES.find(t => t.id === id).build({ n: 3, names: [], L });
let sh = tpl('check');
let V = S.evalSheets([sh], bar).get(sh.id);
ok('chequeo: dentro, fuera y sin medir', V.get('E5').v === 'DENTRO' && V.get('E6').v === 'FUERA' && V.get('E7').v === '' && V.get('B3').v === 1);
sh = tpl('batch');
Object.assign(sh.cells, { C4: '90', D4: '90,4', E4: '89,8' });
V = S.evalSheets([sh], bar).get(sh.id);
ok('lote: media, rango, desviación', Math.abs(V.get('H4').v - 270.2 / 3) < 1e-9 && Math.abs(V.get('I4').v - 0.6) < 1e-9 &&
  V.get('J4').v > 0 && V.get('L4').v === 'DENTRO' && V.get('H5').v === '');
sh = tpl('shift');
Object.assign(sh.cells, { B5: 'x', B6: 'x' });
ok('turno: avance', S.evalSheets([sh], bar).get(sh.id).get('B3').v === '2 / 10');
sh = tpl('cost');
ok('costo: vacío sin precios', S.evalSheets([sh], bar).get(sh.id).get('B11').v === '');
Object.assign(sh.cells, { B5: '4', B6: '10', B7: '2', B8: '60', B12: '100' });
V = S.evalSheets([sh], bar).get(sh.id);
ok('costo por pieza y pedido', Math.abs(V.get('B11').v - 14.8) < 1e-9 && Math.abs(V.get('B13').v - 1480) < 1e-9 && Math.abs(V.get('B14').v - 220) < 1e-9);
ok('plantilla grande cabe en los topes', TEMPLATES.every(t => {
  const s = t.build({ n: 9999, names: [], L });
  return s.rows <= 500 && s.cols <= 52 && Object.keys(s.cells).every(k => S.parseRef(k));
}));

console.log('\n— guía: entradas marcadas —');
{
  const g = S.normSheets([{ id: 'g', name: 'Guía', cols: 2, rows: 2, cells: { A1: 'x' }, guide: true,
    inputs: ['B1', 'b1', 'C5', 'nada', 7, '__proto__'] }])[0];
  ok('entradas saneadas, sin repetir, y la hoja crece para caberlas',
    JSON.stringify(g.inputs) === '["B1","C5"]' && g.guide === true && g.cols === 3 && g.rows === 5, JSON.stringify(g));
  const plain = S.normSheets([{ id: 'p', name: 'P', cells: {}, inputs: [], guide: 'sí' }])[0];
  ok('sin entradas no aparecen las claves', !('inputs' in plain) && !('guide' in plain));
  const ins = S.insertRow([g], 'g', 0)[0];
  ok('insertar fila mueve las entradas', JSON.stringify(ins.inputs) === '["B2","C6"]', JSON.stringify(ins.inputs));
  const del = S.deleteCol([g], 'g', 1)[0];
  ok('borrar columna quita y corre las entradas', JSON.stringify(del.inputs) === '["B5"]', JSON.stringify(del.inputs));
  ok('las plantillas marcan entradas y ninguna es una fórmula', TEMPLATES.every(t => {
    const s = t.build({ n: 4, names: [], L });
    return s.inputs.length > 0 && s.inputs.every(k => !(s.cells[k] || '').startsWith('='));
  }));
}

console.log('\n— rendimiento (50×20 con dependencias) —');
const perf = {};
for (let c = 0; c < 20; c++)
  for (let r = 0; r < 50; r++)
    perf[S.refName(c, r)] = c === 0 ? String(r) : r === 0 ? `=${S.refName(c - 1, r)}+1,5`
      : `=REDONDEAR(${S.refName(c - 1, r)}+SUMA(A1:A10)/10+${S.refName(c, r - 1)}*0,001;3)`;
const ps = book(perf);
const times = [];
for (let i = 0; i < 8; i++) {
  const t = performance.now();
  S.evalSheets(ps);
  times.push(performance.now() - t);
}
const best = Math.min(...times);
ok('1000 celdas por debajo de 150 ms (objetivo 30)', best < 150,
  `primera ${times[0].toFixed(1)} ms, mejor ${best.toFixed(1)} ms`);

console.log(fails ? `\n${fails} prueba(s) fallaron` : '\ntodas las pruebas pasaron');
process.exit(fails ? 1 : 0);
