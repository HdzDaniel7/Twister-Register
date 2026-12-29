/* Material, plan de corte, extremos y marcas: de la pantalla al JSON y al 3D. */
const B = window.BARCOMP;
const abre = t => { click('[data-md="model"]'); click(`#tabs [data-t="${t}"]`); };
const num = sel => Number(q(sel).textContent);

step('material: elegir otro cambia el peso y se deshace de un paso', () => {
  abre('mat');
  const de0 = document.querySelector('[data-mtuse="al-6061-t6"]');
  if (!de0.disabled) de0.click();
  const m0 = num('[data-cell="mtmass"]');
  click('[data-mtuse="cu-c110-o"]');
  if (S().mat.rho !== 8890) throw new Error('rho ' + S().mat.rho);
  const m1 = num('[data-cell="mtmass"]');
  if (Math.abs(m1 / m0 - 8890 / 2700) > 0.02) throw new Error(`peso ${m0} -> ${m1}`);
  hotkey('z', { ctrlKey: true });
  if (S().mat.rho !== 2700) throw new Error('no se deshizo: ' + S().mat.rho);
});

step('material: crear propio, editar con coma, guardar y abrir', () => {
  abre('mat');
  click('[data-mtdup="al-6061-t6"]');
  const id = S().ext.mats[0].id;
  setval(`input[data-mtd="${id}"][data-k="name"]`, 'Barra del taller <b>');
  setval(`input[data-mtd="${id}"][data-k="rho"]`, '2710,5');
  if (S().ext.mats[0].rho !== 2710.5) throw new Error('rho ' + S().ext.mats[0].rho);
  click(`[data-mtuse="${id}"]`);
  if (S().mat.rho !== 2710.5) throw new Error('no se usó');
  if (document.querySelector('.mtpane b b')) throw new Error('nombre sin escapar');
  const doc = JSON.parse(JSON.stringify(B.saveDoc()));
  click(`[data-mtdel="${id}"]`);
  if (S().ext.mats.length) throw new Error('no se borró');
  B.loadDoc(B.E.fromDoc(doc)); B.renderAll();
  if (S().ext.mats[0]?.name !== 'Barra del taller <b>' || S().mat.rho !== 2710.5) throw new Error('no volvió');
  abre('mat');
  click(`[data-mtdel="${id}"]`);
  click('[data-mtuse="al-6061-t6"]');
});

step('material: el buscador filtra sin repintar', () => {
  abre('mat');
  const i = q('input[data-mtq]');
  i.value = 'cobre'; i.dispatchEvent(new Event('input', { bubbles: true }));
  const vis = [...document.querySelectorAll('table.mtlib tr[data-mtrow]')].filter(r => !r.hidden).length;
  if (vis !== 2 || q('input[data-mtq]') !== i) throw new Error('visibles ' + vis);
  i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true }));
});

step('plan de corte: cifra hecha a mano', () => {
  abre('mat');
  setval('input[data-mtst="barLen"]', '6000');
  setval('input[data-mtst="kerf"]', '3');
  setval('input[data-mtst="clamp"]', '100');
  setval('input[data-mtst="qty"]', '13');
  const len = B.E.cutLength(S().model);
  const per = Math.floor((6000 - 100) / (len + 3));
  if (num('[data-cell="mtper"]') !== per || num('[data-cell="mtbars"]') !== Math.ceil(13 / per)) throw new Error(`per ${per} len ${len}`);
  setval('input[data-mtst="barLen"]', '100');
  if (!q('.mtpane .warnbox:not(.mtwarn)')) throw new Error('sin aviso de no cabe');
  setval('input[data-mtst="barLen"]', '6000');
});

step('extremos: inglete suma material aparte y no toca el largo', () => {
  abre('ends');
  const L = B.E.developedLength(S().model), C = B.E.cutLength(S().model);
  setval('select[data-enk="a"]', 'miter');
  setval('input[data-enf="a"][data-k="aFlat"]', '45');
  const want = S().model.section.thickness / 2;
  if (Math.abs(parseFloat(q('[data-cell="enextra"]').textContent) - want) > 0.06) throw new Error('extra ' + q('[data-cell="enextra"]').textContent);
  if (B.E.developedLength(S().model) !== L || B.E.cutLength(S().model) !== C) throw new Error('cambió el largo');
});

step('marcas: en 3D con pines, peso y cercanía encendidos; reporte y JSON', () => {
  const st = S(), v0 = B.viewPrefs();
 
  abre('ends'); setval('select[data-enk="a"]', 'square');
  const titulo = () => B.reportHtml().includes(`<h2>${B.I18N.es.stEnds}</h2>`);
  if (titulo()) throw new Error('el reporte sin marcas trae el bloque');
  abre('ends');
  setval('select[data-enk="a"]', 'miter');
  click('[data-enadd="hole"]');
  const id = st.ext.barMarks[0].id;
  setval(`input[data-enm="${id}"][data-k="at"]`, '60,5');
  setval(`input[data-enm="${id}"][data-k="name"]`, 'B1 <i>');
  if (st.ext.barMarks[0].at !== 60.5) throw new Error('posición ' + st.ext.barMarks[0].at);
  setval('input[data-enp="pitch"]', '100'); setval('input[data-enp="count"]', '3');
  click('[data-enrep]');
  if (st.ext.barMarks.length !== 4 || st.ext.barMarks[3].at !== 360.5) throw new Error('patrón');
  const pins = st.restraint.on, load = st.load.on;
  try {
    abre('pins'); if (!st.pins.length) click('[data-a="seedpin"]');
    st.restraint.on = true; st.load.on = true; B.proxUI.on = true; st.view.cmode = 'map';
    B.rebuildScene();
    if (!B.groups.barmk.children.length) throw new Error('sin marcas en 3D');
  } finally { st.restraint.on = pins; st.load.on = load; B.applyView(v0); B.renderAll(); B.rebuildScene(); }
  const rep = B.reportHtml();
  if (!rep.includes('B1 &lt;i&gt;')) throw new Error('reporte sin marcas');
  const doc = JSON.parse(JSON.stringify(B.saveDoc()));
  abre('ends');
  for (const m of [...st.ext.barMarks]) click(`[data-endel="${m.id}"]`);
  setval('select[data-enk="a"]', 'square');
  B.rebuildScene();
  if (B.groups.barmk.children.length) throw new Error('quedaron cosas en 3D: ' + B.groups.barmk.children.length);
  if (titulo()) throw new Error('el reporte vacío trae el bloque');
  B.loadDoc(B.E.fromDoc(doc)); B.renderAll();
  if (S().ext.barMarks.length !== 4 || S().ext.ends.a.kind !== 'miter') throw new Error('no volvió del JSON');
  abre('ends');
  for (const m of [...S().ext.barMarks]) click(`[data-endel="${m.id}"]`);
  setval('select[data-enk="a"]', 'square');
  abre('model');
});

step('marcas: la tabla es una hoja (flecha baja de celda, pegar dos filas es un paso)', () => {
  abre('ends');
  click('[data-enadd="hole"]'); click('[data-enadd="hole"]');
  const [a, b] = S().ext.barMarks.map(m => m.id);
  const celda = id => q(`input[data-enm="${id}"][data-k="at"]`);
  celda(a).focus();
  celda(a).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
  if (document.activeElement !== celda(b)) throw new Error('el foco quedó en ' + document.activeElement.outerHTML.slice(0, 80));
  celda(a).focus();
  const dt = new DataTransfer(); dt.setData('text/plain', '70,5\r\n180');
  celda(a).dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  const at = () => S().ext.barMarks.map(m => m.at).join();
  if (at() !== '70.5,180') throw new Error('pegado: ' + at());
  hotkey('z', { ctrlKey: true });
  if (at() === '70.5,180') throw new Error('no se deshizo');
  abre('ends');
  for (const m of [...S().ext.barMarks]) click(`[data-endel="${m.id}"]`);
  abre('model');
});
