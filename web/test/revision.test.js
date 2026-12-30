#!/usr/bin/env node
/** Lo que encontró la revisión del 2026-12-29: cada caso daba una cifra falsa.
 *      node test/revision.test.js        Sale con código 1 si algo falla. */
import * as E from '../src/engine.ts';
import { ST, V, loadModel, syncModel, addAngleDataset, syncPlan, applyAngleRec } from '../src/state.ts';
import { currentDoc, applyDoc, initHistory, commit, undo, redo, canRedo } from '../src/app/history.ts';
import { studyBars, studyUI, shownBar, trioOf, sectionIn, relIn, bendsMoved, mapDel } from '../src/studystate.ts';
import { makeResolver } from '../src/sheetstate.ts';
import { addReorderedVariant } from '../src/orderstate.ts';
import { lvUI, lvContext, lvSuggest } from '../src/panels/study/levers.ts';

let fails = 0;
function ok(name, cond, detail = '') {
  console.log(`${cond ? ' PASA' : 'FALLA'}  ${name}${detail ? '   ' + detail : ''}`);
  if (!cond) fails++;
}
const near = (a, b, t = 1e-6) => a !== null && Math.abs(a - b) <= t;
const bar = angs => E.normalizeModel({ name: 'BARRA', section: { width: 40, thickness: 12 }, tail: 150,
  bends: angs.map(a => ({ feed: 150, rot: 0, angle: a, radius: 30, twist: 0 })) });
const sec = (id, is) => ({ id, name: id, color: '#57C8D6', invert: false, target: null, tol: null, members: is.map(i => ({ i, k: 1 })) });
const cell = (f, sheets) => E.evalOne(sheets || [E.newSheet('X', 'x')], 'x', f, makeResolver());

/* plantilla de chequeo */
loadModel(bar([30, 40, 50, 20]));
addAngleDataset('PZ', [160, null, 131, 160]);
const tpl = E.TEMPLATES.find(t => t.id === 'check').build({ n: 4, names: ['', '', '', ''], L: k => k });
for (const who of ['', 'PZ']) {
  const h = structuredClone(tpl); if (who) h.cells.B1 = who;
  const v = E.evalSheets([h], makeResolver()).get(h.id);
  ok(`chequeo con B1='${who}': nominal de diseño y 2 fuera`, near(v.get('B5').v, 150) && near(v.get('D5').v, 10) && v.get('B3').v === 2,
    `B5=${v.get('B5').v} D5=${v.get('D5').v} fuera=${v.get('B3').v}`);
}
/* hueco sin medir */
ST.ext.study.sections = [sec('A', [0, 1]), sec('VACIA', []), sec('B', [0, 2])];
ok('SECCION con un doblez sin medir: #N/D', cell('=SECCION("A";"PZ")').err === '#N/D');
ok('SECCION vacía: #N/D', cell('=SECCION("VACIA")').err === '#N/D');
lvUI.q = 's:A'; lvUI.src = 'm:' + ST.datasets[0].id;
const c = lvContext(ST.model);
ok('palancas: sin lectura no hay valor ni propuesta', c.value === null && c.unread.length === 1 && lvSuggest(c) === null);
/* el plano manda */
syncPlan(4); ST.plan.nominal[0] = 145;
ok('el plano tecleado manda en Secciones y en la hoja', near(Math.abs(sectionIn(studyBars()[0], ST.ext.study.sections[2]).v), 85) && near(Math.abs(cell('=SECCION("B")').v), 85) && near(cell('=INTERNO(1)').v, 145));
ST.plan.nominal[0] = null;
/* barras que no casan con la referencia */
const v0 = V();
const w = E.cloneVariant(v0, 'COPIA', '#ffffff', 'v9'); ST.variants.push(w);
ST.ext.study.sections = [sec('A', [2])];
bendsMoved(v0, mapDel(4, 1), 3); v0.base.bends.splice(1, 1); syncModel();
const by = n => studyBars().find(b => b.name === n);
ok('borrar B2: el diseño sigue en 50 y las demás no dan cifra ajena', near(Math.abs(sectionIn(studyBars()[0], ST.ext.study.sections[0]).v), 50)
  && sectionIn(by('COPIA'), ST.ext.study.sections[0]).v === null && sectionIn(by('PZ'), ST.ext.study.sections[0]).v === null);
ok('…ni entre caras', relIn(by('COPIA'), { leg: 0, face: 'T+' }, { leg: 1, face: 'T+' }).r === null);
/* tapa final con otra variante más larga, y ningún paso fantasma */
ST.ext.study.pairs = [{ id: 'p1', name: '', a: { leg: 0, face: 'T+' }, b: { leg: 3, face: 'C1' }, show: 'angle', target: null, tol: null }];
ST.ext.study.order = { free: true, seq: [2, 0, 1], group: 'none' };
ST.active = w.id; syncModel();
initHistory();
ST.ext.study.notes = 'x'; commit();
ST.ext.study.notes = 'y'; commit();
undo();
ok('deshacer conserva el par con la tapa final', ST.ext.study.pairs.length === 1 && ST.ext.study.pairs[0].b.leg === 3);
ok('un commit sin cambios tras deshacer no apila ni borra el rehacer', commit() === false && canRedo() && redo() && ST.ext.study.notes === 'y');
/* reordenar con Δ */
loadModel(E.demoModel());
{ const v = V(); E.setDelta(v, 2, 'angle', 2); E.setDelta(v, 7, 'angle', 3); v.deltas[4].feed += 1.5; syncModel(); }
const seq = [0, 1, 3, 4, 5, 6, 7, 8, 9, 2, 10, 11, 12, 13, 14];
const src = V(), srcEff = E.effectiveModel(src);
for (const feeds of ['stay', 'travel']) {
  ST.active = src.id; syncModel();
  addReorderedVariant(seq, feeds, 'R ' + feeds);
  const r = V(), eff = E.effectiveModel(r);
  const d = eff.bends.map((_, j) => E.straightOf(eff, j) - E.straightOf(r.base, j));
  const at = feeds === 'stay' ? 4 : 3;
  ok(`reordenar (${feeds}): solo cambia la recta con Δ tecleado`, d.every((x, j) => near(x, j === at ? 1.5 : 0, 2e-3)), d.map(x => x.toFixed(2)).join(' '));
  ok(`…y cada Δ de ángulo viaja con su doblez`, near(E.bendDelta(r.base.bends[9].angle, eff.bends[9].angle), 2) && near(eff.bends[9].angle, srcEff.bends[2].angle));
}
/* proyecciones y extremos */
const pl = bar([30, 30, 30, 30]);
ok('barra solo de plano, 120°: de canto 0', near(E.relate(pl, { leg: 0, face: 'T+' }, { leg: 4, face: 'T+' }).edge, 0));
const cero = E.suggest(bar([0, 30]), m => E.internalAngles(m)[0], 178, {});
ok('palanca desde 0° justos', cero.reached && near(Math.abs(cero.deltas[0]), 2, 1e-3), JSON.stringify(cero.deltas));
/* hoja */
ok('coma dentro de función: se avisa', E.commaTrap('=MAX(90,91)') === '90,91' && E.commaTrap('=MAX(1,5;2)') === null && E.commaTrap('=A1*1,5') === null && E.commaTrap('=SI(A1="1,2";1;2)') === null);
{ const h = E.newSheet('X', 'x'); h.cells.A1 = '1'; h.inputs = ['A1']; h.widths = { 0: 90 };
  const r = E.deleteCol(E.deleteRow([h], 'x', 0), 'x', 0)[0];
  ok('borrar la única entrada no deja claves vacías', !('inputs' in r) && !('widths' in r)); }
{ ST.model.section.kMode = 'din'; V().base.section.kMode = 'din'; syncModel();
  ok('LARGO es la longitud de corte', near(cell('=LARGO()').v, E.cutLength(studyBars()[0].model), 1e-6)); }
{ loadModel(bar([30, 40])); lvContext(ST.model); lvUI.no = { 1: true }; lvUI.goal = '90';
  loadModel({ ...bar([30, 40, 50]), name: 'OTRA' }); lvContext(ST.model);
  ok('palancas: otra pieza no hereda bloqueos ni meta', !lvUI.no[1] && lvUI.goal === ''); }
{ /* lo medido manda: con un reporte, el estudio no se queda en los nominales */
  loadModel(bar([30, 40, 50])); studyUI.bar = ''; lvUI.src = ''; lvUI.q = 's:A'; ST.plan.nominal = [];
  ST.ext.study.sections = [sec('A', [0, 1])];
  const sum = () => Math.abs(sectionIn(shownBar(), ST.ext.study.sections[0]).v);
  ok('sin pieza medida, el estudio da el diseño', shownBar().kind === 'design' && near(sum(), 70));
  addAngleDataset('REP', [148, 137, 131]);
  ok('con reporte, Secciones suma los ángulos REALES', shownBar().kind === 'meas' && near(sum(), 32 + 43), `suma=${sum()}`);
  const rel = relIn(shownBar(), { leg: 0, face: 'T+' }, { leg: 2, face: 'T+' }).r;
  ok('…y Caras también', near(rel.angle, 75, 1e-4), `ángulo=${rel.angle}`);
  const k = lvContext(ST.model);
  ok('…y Predicción parte de la pieza con la meta del diseño', k.src.ds === ST.datasets[0] && near(Math.abs(k.value), 75) && near(Math.abs(k.goal), 70));
  const S0 = ST.ext.study.sections[0], val = b => (b ? Math.abs(sectionIn(b, S0).v) : null);
  const t3 = trioOf(shownBar());
  ok('trío: diseño 70, real 75, compensado 65', near(val(t3.design), 70) && near(val(t3.real), 75) && near(val(t3.comp), 65), [t3.design, t3.real, t3.comp].map(val).join(' '));
  ok('la hoja puede citar lo compensado', near(Math.abs(cell('=SECCION("A";"REP · comp")').v), 65));
  const v1 = ST.active, id = applyAngleRec(ST.datasets[0]);
  ok('…y es lo mismo que el modelo que se crea', near(val(studyBars().find(b => b.key === 'b:' + id)), 65) && near(val(trioOf(shownBar()).comp), 65));
  ST.datasets[0].visible = true;
  const cols = trioOf(studyBars().find(b => b.key === 'b:' + id));
  ok('mirando el modelo compensado, su diseño sigue siendo el nominal', near(val(cols.design), 70) && near(val(cols.comp), 65));
  ST.variants = ST.variants.filter(v => v.id !== id); ST.active = v1; syncModel();
  addAngleDataset('HUECO', [148, null, 131]);
  const h3 = trioOf(shownBar());
  ok('sin lectura: lo real falta y lo compensado deja ese doblez como estaba', sectionIn(h3.real, S0).v === null && near(val(h3.comp), 28 + 40), String(val(h3.comp)));
  ST.datasets.pop(); ST.dsActive = ST.datasets[0].id;
  studyUI.bar = 'd:' + V().id;
  ok('el diseño se puede elegir a mano', near(sum(), 70)); studyUI.bar = '';
  ST.datasets.length = 0; ST.dsActive = null;
  ok('modelo igual a su plano: una sola barra', studyBars().length === 1);
  syncPlan(3); ST.plan.nominal[0] = 145;
  const own = studyBars().find(b => b.kind === 'board');
  ok('ángulos escritos en Modelar distintos del plano: se pueden medir', !!own && near(Math.abs(sectionIn(own, ST.ext.study.sections[0]).v), 70)); }
console.log(fails ? `\n${fails} FALLAS` : '\ntodas las pruebas pasaron');
process.exit(fails ? 1 : 0);
