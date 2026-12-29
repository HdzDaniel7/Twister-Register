#!/usr/bin/env node
/** Lo que el documento lleva además de la pieza (engine/extras.ts).
 *      node test/guardado.test.js        Sale con código 1 si algo falla. */
import * as E from '../src/engine.ts';
import { ST, V, loadModel, syncModel } from '../src/state.ts';
import { currentDoc, applyDoc } from '../src/app/history.ts';
import { bendsMoved, mapDel, studyBars } from '../src/studystate.ts';

let fails = 0;
function ok(name, cond, detail = '') {
  console.log(`${cond ? ' PASA' : 'FALLA'}  ${name}${detail ? '   ' + detail : ''}`);
  if (!cond) fails++;
}
const KEYS = ['study', 'sheets', 'mats', 'ends', 'barMarks', 'stock'];
const plain = d => { const { saved, ...r } = d; return JSON.stringify(r); };
const reload = d => applyDoc(E.fromDoc(JSON.parse(JSON.stringify(d))));

loadModel(E.demoModel());
const vacio = currentDoc();
ok('sin nada nuevo, el documento no lleva claves nuevas', KEYS.every(k => !(k in vacio)) && !('view' in vacio.ui));

const n = ST.model.bends.length;
ST.ext.study.sections.push({ id: 's1', name: 'Zona <b>', color: '#57C8D6', invert: false, target: 12, tol: 1,
  members: [{ i: 1, k: 1 }, { i: 4, k: -1 }, { i: n - 1, k: 1 }] });
ST.ext.study.pairs.push({ id: 'p1', name: '', a: { leg: 0, face: 'T+' }, b: { leg: n, face: 'C1' }, show: 'angle', target: null, tol: null });
ST.ext.study.plusEdge = -1;
ST.ext.study.tols = ST.model.bends.map((_, i) => (i === 4 ? 0.1 : null));
const h = E.newSheet('Guía', 'h1'); h.cells.A1 = '=INTERNO(1)*2'; ST.ext.sheets.push(h);
ST.ext.mats.push(E.normMatDef({ ...E.MATERIALS[0], id: 'mio', name: 'Mío' }));
ST.ext.ends = E.normEnds({ a: { kind: 'miter', aFlat: 30 } });
ST.ext.barMarks = E.normBarMarks([{ id: 'm1', name: 'B', kind: 'hole', at: 100, dia: 8, face: 'T+' }]);
ST.ext.stock = E.normStock({ barLen: 6000 });
const lleno = currentDoc();
ok('con contenido, las seis claves', KEYS.every(k => k in lleno));
const antes = plain(lleno);
reload(lleno);
const otra = plain(currentDoc());
let k = 0; while (k < antes.length && antes[k] === otra[k]) k++;
ok('ida y vuelta idéntica', otra === antes, otra === antes ? '' : `${antes.slice(k - 60, k + 60)} | ${otra.slice(k - 20, k + 60)}`);
reload(vacio);
ok('volver al documento vacío lo deja vacío (deshacer)', plain(currentDoc()) === plain(vacio));
reload(lleno);

ST.plan.names[4] = 'CURVA'; ST.plan.nominal[4] = 120;
const v = V();
bendsMoved(v, mapDel(n, 2), n - 1); v.base.bends.splice(2, 1); syncModel();
const s = ST.ext.study.sections[0];
ok('borrar B3 corre la sección', JSON.stringify(s.members.map(m => m.i)) === JSON.stringify([1, 3, n - 2]), JSON.stringify(s.members));
ok('…y el plano con ella', ST.plan.names[3] === 'CURVA' && ST.plan.nominal[3] === 120 && ST.plan.names.length === n - 1);
ok('…y la tolerancia propia de B5 es ahora la de B4', ST.ext.study.tols[3] === 0.1 && ST.ext.study.tols.length === n - 1);
ok('…y el plano de cola sigue en la cola', ST.ext.study.pairs[0].b.leg === n - 1);

const mal = E.fromDoc({ ...JSON.parse(JSON.stringify(vacio)), study: 7, sheets: { a: 1 }, mats: 'x', ends: [], barMarks: [null], stock: { qty: 'NaN' }, ui: { view: { cmode: 'zz', layers: { nom: 'si' }, exag: 1e9 } } });
ok('basura en las claves nuevas: se abre vacío', E.studyIsEmpty(mal.extras.study) && !mal.extras.sheets.length && !mal.extras.mats.length && mal.extras.stock.qty === 1);
ok('…y la vista se topa', mal.ui.view.exag === 200 && !mal.ui.view.cmode && !('nom' in mal.ui.view.layers));
ok('barras del estudio: el diseño activo primero', studyBars()[0].kind === 'design' && JSON.stringify(studyBars()[0].model.bends) === JSON.stringify(E.planModel(V().base, ST.plan).bends));

loadModel(E.demoModel());
ok('pieza nueva: estudio limpio, biblioteca y stock conservados', E.studyIsEmpty(ST.ext.study) && ST.ext.mats.length === 1 && ST.ext.stock.barLen === 6000);
console.log(fails ? `\n${fails} FALLAS` : '\ntodas las pruebas pasaron');
process.exit(fails ? 1 : 0);
