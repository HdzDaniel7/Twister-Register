/* Secciones y caras (modo Estudio). */
const caB = () => window.BARCOMP;
const caE = () => window.BARCOMP.E;
const caOk = (c, what) => { if (!c) throw new Error(what); };
const caStudy = () => S().ext.study;
const caOpen = tab => { if (S().mode !== 'study') click('[data-md="study"]'); click(`#tabs [data-t="${tab}"]`); };
const caReset = () => { S().ext.study = caE().normStudy(null, S().model.bends.length); Object.assign(caB().studyUI, { sec: '', pair: '', pick: null, bar: 'd:' + S().active, a: null, b: null, next: 'a', show: 'angle', name: '', target: '', tol: '', range: {} }); };

step('caras/secciones: tocar fichas suma, resta y quita, y la suma es la del motor', () => {
  caReset(); caOpen('ssec');
  click('[data-se="new"]');
  const id = caStudy().sections[0].id;
  click(`[data-se="chip:${id}:0"]`); click(`[data-se="chip:${id}:2"]`);
  click(`[data-se="chip:${id}:3"]`); click(`[data-se="chip:${id}:3"]`);
  const sec = () => caStudy().sections[0];
  caOk(JSON.stringify(sec().members) === JSON.stringify([{ i: 0, k: 1 }, { i: 2, k: 1 }, { i: 3, k: -1 }]), 'miembros ' + JSON.stringify(sec().members));
  const bar = caB().studyBars()[0];
  const v = caE().sectionValue(bar.model, sec(), bar.valid, { plusFlat: 1, plusEdge: 1 }).sum;
  const shown = q(`.seccard[data-card="${sec().id}"] .secstats .v`).textContent;
  caOk(Math.abs(parseFloat(shown) - v) < .006, `tarjeta ${shown} motor ${v}`);
  click(`[data-se="chip:${id}:3"]`);
  caOk(sec().members.length === 2, 'el tercer toque no quitó');
  setval(`[data-sef="range:${id}"]`, '3-5, 7');
  caOk(sec().members.map(m => m.i).join() === '2,3,4,6', 'rango ' + sec().members.map(m => m.i));
  setval(`[data-sef="range:${id}"]`, '3-x');
  caOk(sec().members.length === 4 && q(`[data-sef="range:${id}"]`).value === '3-x', 'el rango malo tocó algo');
  setval(`[data-sef="range:${id}"]`, '');
  setval(`[data-sef="name:${id}"]`, '<b>uno</b>');
  setval(`[data-sef="target:${id}"]`, '12,5');
  caOk(sec().target === 12.5 && !document.querySelector('.seccard b b'), 'meta con coma o nombre sin escapar');
  caOk(caB().groups.study.children.length > 0, 'sin resalte 3D de la sección');
});

step('caras/secciones: el sentido + cambia de signo el doblez, y «canto −» es el + de canto', () => {
  const E = caE(), mk = rot => E.normalizeModel({ ...E.emptyModel(), tail: 200, bends: [E.newBend({ feed: 200, rot, angle: 30, radius: 30 })] });
  const end = m => { const P = E.fk(m).pis; return P[P.length - 1]; };
  caOk(end(mk(0)).y > 0 && end(mk(90)).z < 0, 'el rótulo de los sentidos ya no corresponde a la geometría');
  caOpen('ssec');
  const before = q('.seclive').textContent;
  click('[data-se="sense:flat:-1"]');
  caOk(caStudy().plusFlat === -1 && q('.seclive').textContent !== before, 'no cambió el signo');
  click('[data-se="sense:flat:1"]');
});

step('caras/secciones: automáticas, duplicar, invertir, borrar y operaciones', () => {
  caReset(); caOpen('ssec');
  click('[data-se="auto"]');
  const n = caStudy().sections.length;
  caOk(n >= 2, 'automáticas: ' + n);
  click('[data-se="auto"]');
  caOk(caStudy().sections.length === n, 'repetir automáticas duplica');
  const [a, b] = caStudy().sections;
  click(`[data-se="dup:${a.id}"]`); click(`[data-se="inv:${a.id}"]`);
  caOk(caStudy().sections.length === n + 1 && caStudy().sections[0].invert, 'duplicar/invertir');
  click('[data-se="cnew"]');
  const c = caStudy().combos[0].id;
  setval(`[data-sef="fac:${c}:${a.id}"]`, '1'); setval(`[data-sef="fac:${c}:${b.id}"]`, '-1');
  /* la tabla de operaciones se recorre como una hoja y el foco sobrevive */
  const fa = q(`[data-sef="fac:${c}:${a.id}"]`);
  fa.focus(); key(fa, 'ArrowRight');
  caOk(document.activeElement.dataset.sef === `fac:${c}:${b.id}`, 'flecha: ' + document.activeElement.dataset.sef);
  typeIn(document.activeElement, '-2'); key(document.activeElement, 'Enter');
  caOk(caStudy().combos[0].terms.find(t => t.sec === b.id).k === -2, 'teclear en la celda no guardó');
  document.activeElement.blur?.();
  setval(`[data-sef="fac:${c}:${b.id}"]`, '-1');
  const bar = caB().studyBars()[0];
  const want = caE().comboValue(bar.model, caStudy().combos[0], caStudy().sections, null, { plusFlat: 1, plusEdge: 1 }).sum;
  const got = q(`table.secbars tr[data-row="${c}"] td`).textContent;
  caOk(Math.abs(parseFloat(got) - want) < .006, `operación ${got} vs ${want}`);
  setval(`[data-sef="fac:${c}:${b.id}"]`, '');
  caOk(caStudy().combos[0].terms.every(t => t.sec !== b.id), 'vacío no quitó el término');
  click(`[data-se="del:${a.id}"]`);
  caOk(caStudy().combos[0].terms.every(t => t.sec !== a.id), 'borrar la sección dejó su término');
  click('[data-se="copy"]'); click('[data-se="csv"]');
});

step('caras: elegir por selector, guardar par, abrir archivo y deshacer', () => {
  caReset(); caOpen('sface');
  click('[data-fa="ends"]');
  const n = S().model.bends.length;
  setval('[data-faf="leg:b"]', '2'); setval('[data-faf="face:b"]', 'W+');
  setval('[data-faf="name"]', 'P uno');
  setval('[data-faf="target"]', '90'); setval('[data-faf="tol"]', '0,5');
  click('[data-fa="save"]');
  const p = caStudy().pairs[0];
  caOk(p && p.b.leg === 2 && p.b.face === 'W+' && p.target === 90 && p.tol === 0.5, 'par ' + JSON.stringify(p));
  const want = caE().relate(caB().studyBars()[0].model, p.a, p.b, { plusFlat: 1, plusEdge: 1 }).angle;
  caOk(Math.abs(parseFloat(q(`table.secbars tr[data-row="${p.id}"] td`).textContent) - want) < .006, 'cifra del par');
  caOk(want >= 0 && want <= 180, 'fuera de rango');
  const doc = JSON.parse(JSON.stringify(caB().saveDoc()));
  click(`[data-fa="del:${p.id}"]`);
  caOk(!caStudy().pairs.length, 'no borró');
  hotkey('z', { ctrlKey: true });
  caOk(caStudy().pairs.length === 1, 'deshacer no devolvió el par');
  click('[data-fa="copy"]');
  caB().loadDoc(caE().fromDoc(doc)); caB().renderAll();
  caOk(caStudy().pairs[0].name === 'P uno', 'abrir no trajo el par');
  caOpen('sface');
  click(`[data-fa="open:${caStudy().pairs[0].id}"]`);
  caOk(caB().studyUI.b.face === 'W+' && caB().groups.study.children.length > 4, 'volver a verlo en 3D');
  click('[data-fa="between"]');
  caOk(S().tab === 'ssec' && caStudy().sections.length === 1 && caStudy().sections[0].members.length === 2, 'sección entre A y B');
  void n;
});

/* La cara que mejor mira a la cámara, proyectada a píxeles. */
function caTargets() {
  const B = caB(), E = caE(), cam = B.camera, cv = q('#vp'), r = cv.getBoundingClientRect();
  cam.updateMatrixWorld(true);
  const f = B.shownFormOf(S().variants.find(v => v.id === S().active));
  B.groups.study.updateWorldMatrix(true, false);
  const W = B.groups.study.matrixWorld;
  const M = f.A.clone().premultiply(W);
  const out = [];
  for (let leg = 0; leg <= f.model.bends.length; leg++) {
    for (const face of ['T+', 'T-', 'W+', 'W-']) {
      const pl = E.planeOf(f.model, { leg, face });
      const p = pl.p.clone().applyMatrix4(M), nw = pl.n.clone().transformDirection(M);
      const facing = nw.dot(cam.position.clone().sub(p).normalize());
      const s = p.project(cam);
      if (Math.abs(s.x) < .9 && Math.abs(s.y) < .9 && facing > .4) {
        out.push({ leg, face, facing, x: r.left + (s.x + 1) / 2 * r.width, y: r.top + (1 - s.y) / 2 * r.height });
      }
    }
  }
  return out.sort((a, b) => b.facing - a.facing);
}
const caPtr0 = el => el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 0 }));
const caPtr = (el, type, x, y) => el.dispatchEvent(new PointerEvent(type,
  { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
const caTap = (t, dx) => { caPtr(q('#vp'), 'pointerdown', t.x, t.y); if (dx) caPtr(q('#vp'), 'pointermove', t.x + dx, t.y); caPtr(q('#vp'), 'pointerup', t.x + (dx || 0), t.y); };

step('caras: un toque en el 3D elige la cara; un arrastre no; fuera de Caras no se consume', () => {
  caReset(); caOpen('sface');
  /* La cámara pide capturar el puntero, y con un evento sintético eso revienta:
     se calla mientras dura el paso. Un paso anterior pinchó sin soltar y dejó
     el puntero 0 apuntado en ella: se suelta aquí. */
  const cv = q('#vp'), cap = cv.setPointerCapture, rel = cv.releasePointerCapture;
  cv.setPointerCapture = () => {}; cv.releasePointerCapture = () => {};
  try {
  const flush = () => caPtr0(cv);
  const view = () => { click('[data-v="iso"]'); click('[data-v="fit"]'); };
  flush(); view();
  const ts = caTargets();
  caOk(ts.length > 2, 'sin caras a la vista');
  /* alguna puede quedar tapada por otro tramo: basta con que acierten las
     primeras que se prueban contra lo proyectado */
  let hit = null;
  for (const t of ts.slice(0, 6)) {
    caB().studyUI.a = null; caB().studyUI.next = 'a';
    caTap(t);
    const a = caB().studyUI.a;
    if (a && a.leg === t.leg && a.face === t.face) { hit = t; break; }
  }
  caOk(hit, 'ningún toque cayó en la cara proyectada: ' + JSON.stringify(caB().studyUI.a));
  caOk(caB().studyUI.next === 'b', 'no alterna');
  caTap(hit);
  caOk(caB().studyUI.b && caB().studyUI.b.face === hit.face, 'el segundo toque no fue a B');
  click('[data-fa="pick:a"]');
  caOk(caB().studyUI.pick === 'a', 'no armó');
  caB().studyUI.a = null;
  caTap(hit);
  caOk(caB().studyUI.a && caB().studyUI.pick === null, 'armado no eligió A');
  /* el arrastre al final: gira la cámara y lo proyectado deja de valer */
  caB().studyUI.a = null; caB().studyUI.b = null; caB().studyUI.next = 'a';
  caTap(hit, 60);
  caOk(caB().studyUI.a === null && caB().studyUI.b === null, 'un arrastre eligió una cara');
  view();
  caOpen('ssec');
  const before = JSON.stringify(caB().studyUI.a);
  caTap(hit);
  caOk(JSON.stringify(caB().studyUI.a) === before, 'en Secciones el toque cambió una cara');
  click('[data-md="model"]');
  caOk(caB().groups.study.children.length === 0, 'fuera de Estudio sigue dibujado');
  } finally { cv.setPointerCapture = cap; cv.releasePointerCapture = rel; }
});

step('caras: la tabla de todas las barras, con una pieza por ángulos con un hueco', () => {
  caReset();
  const B = caB(), n = S().model.bends.length, keep = S().datasets.length;
  const undo = JSON.parse(JSON.stringify(B.saveDoc()));
  click('[data-md="meas"]');
  B.angUI.method = 'angles';
  B.angUI.draft = S().model.bends.map((b, i) => (i === 1 ? null : 180 - Math.abs(b.angle) + .4));
  B.angUI.name = 'Hueco'; B.angUI.rep = -1; S().dsActive = null;
  B.renderAll();
  click('[data-a="angnew"]');
  caOk(S().datasets.length === keep + 1, 'no se creó la pieza');
  S().ext.study = caE().normStudy({ sections: [
    { id: 's1', name: 'con hueco', members: [{ i: 0, k: 1 }, { i: 1, k: 1 }] },
    { id: 's2', name: 'entera', members: [{ i: 3, k: 1 }] }] }, n);
  caOpen('ssec');
  const bars = B.studyBars(), col = bars.findIndex(b => b.name === 'Hueco');
  const cell = id => document.querySelectorAll(`table.secbars tr[data-row="${id}"] td`)[col];
  caOk(cell('s1').textContent.startsWith('—') && /B2/.test(cell('s1').textContent), 'hueco: ' + cell('s1').textContent);
  caOk(isFinite(parseFloat(cell('s2').textContent)), 'sección entera: ' + cell('s2').textContent);
  caOk(q('table.secbars thead').textContent.includes('Hueco'), 'sin columna');
  B.loadDoc(B.E.fromDoc(undo)); B.renderAll();
});

step('caras: barra redonda sin caras, y en alemán no queda clave cruda', () => {
  const B = caB(), keep = JSON.parse(JSON.stringify(B.saveDoc()));
  caReset();
  S().model.section.kind = 'round'; S().variants.forEach(v => { v.base.section.kind = 'round'; });
  caOpen('sface');
  click('[data-fa="ends"]');
  caOk(q('[data-fa="show:twist"]').disabled && q('[data-fa="show:gap"]').disabled, 'torsión/separación activas en redonda');
  caOk(!document.querySelector('[data-faf="face:a"] option[value="W+"]'), 'ofrece cantos en redonda');
  click('[data-l="de"]');
  for (const t of ['sface', 'ssec']) {
    caOpen(t);
    const raw = q('#panes').textContent.match(/\b(sec|fac)_\w+/);
    caOk(!raw, 'clave cruda ' + raw);
  }
  click('[data-l="es"]');
  B.loadDoc(B.E.fromDoc(keep)); B.renderAll();
  caReset();
  click('[data-md="model"]');
});
