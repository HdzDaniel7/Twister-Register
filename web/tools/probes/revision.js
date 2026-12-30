/* Lo que encontró la revisión de interfaz del 2026-12-29. */
{
  const B = window.BARCOMP;
  const must = (c, what) => { if (!c) throw new Error(what); };
  const caOpen = tab => { if (S().mode !== 'study') click('[data-md="study"]'); click(`#tabs [data-t="${tab}"]`); };
  const caReset = () => Object.assign(B.studyUI, { sec: '', pair: '', pick: null, bar: '', a: null, b: null, next: 'a' });
  const redo = () => { B.renderAll(); B.rebuildScene(); };

  step('revisión: con cercanía, el parche de la cara se ve por delante del mapa', () => {
    caReset(); caOpen('sface');
    B.studyUI.a = { leg: 1, face: 'T+' };
    B.proxUI.on = true; redo();
    try {
      const map = B.groups.prox.children[0];
      must(map, 'sin mapa');
      const patches = B.groups.study.children.filter(o => o.isMesh && o.name !== 'stpick');
      must(patches.length && patches.every(o => o.material.polygonOffsetFactor < map.material.polygonOffsetFactor), 'parche detrás del mapa');
    } finally { B.proxUI.on = false; caReset(); redo(); }
  });

  step('revisión: la pieza medida también se toca y lleva el parche si es la elegida', () => {
    const n0 = S().datasets.length;
    let ds = S().datasets.find(d => d.visible);
    if (!ds) { ds = B.addAngleDataset('REV', B.E.internalAngles(S().model)); }
    const vis = ds.visible, on = S().layers.meas.on;
    ds.visible = true; S().layers.meas.on = true;
    caReset(); caOpen('sface');
    B.studyUI.a = { leg: 0, face: 'T+' }; redo();
    const picks = B.groups.study.children.filter(o => o.name === 'stpick').length;
    const at = () => B.groups.study.children.find(o => o.isMesh && o.name !== 'stpick').matrix.elements.join();
    must(picks >= 2, 'mallas de toque: ' + picks);
    B.studyUI.bar = 'm:' + ds.id; redo();
    const m = B.groups.study.children.filter(o => o.name === 'stpick')[1].matrix.elements.join();
    must(at() === m, 'el parche no está sobre la pieza elegida');
    ds.visible = vis; S().layers.meas.on = on;
    if (S().datasets.length > n0) S().datasets.pop();
    caReset(); redo();
  });

  step('estudio: con un reporte, Relaciones abre en la pieza medida y lo dice si es el diseño', () => {
    const undo = JSON.parse(JSON.stringify(B.saveDoc())), n0 = S().datasets.length;
    click('[data-md="meas"]');
    B.angUI.method = 'angles'; B.angUI.draft = B.E.internalAngles(S().model).map(a => a - 2);
    B.angUI.name = 'REAL'; B.angUI.rep = -1; S().dsActive = null; B.renderAll();
    click('[data-a="angnew"]');
    must(S().datasets.length === n0 + 1, 'no se creó la pieza');
    const ds = S().datasets[n0];
    try {
      for (const [tab, at] of [['ssec', 'data-sef'], ['sface', 'data-faf']]) {
        caReset(); caOpen(tab); redo();
        const sel = () => q(`#panes [${at}="bar"]`);
        if (tab === 'ssec') click('[data-se="auto"]'); else click('[data-fa="ends"]');
        const tr = ['tdes', 'treal', 'tcomp'].map(k => q(`#panes [data-trio="${k}"] .v`).textContent);
        must(tr.every(x => /\d/.test(x)), tab + ': trío ' + tr);
        must(!!q(`#panes [${at}="bar"] option[value="c:${ds.id}"]`), tab + ': falta lo compensado en la lista');
        must(sel().value === 'm:' + ds.id, tab + ' abre en ' + sel().value);
        must(!document.querySelector('#panes [data-secdesign]'), tab + ': aviso de diseño sobre la pieza');
        setval(`#panes [${at}="bar"]`, 'd:' + S().active);
        must(q('#panes [data-secdesign]'), tab + ': sin aviso de que son nominales');
      }
    } finally { B.loadDoc(B.E.fromDoc(undo)); caReset(); redo(); }
  });

  step('revisión: los botones de la hoja devuelven el teclado, y Esc-Tab la suelta', () => {
    S().ext.sheets.length = 0; caOpen('sheet'); B.renderAll();
    const f = () => document.activeElement?.dataset?.shf === 'cell' || document.activeElement?.hasAttribute('data-shgrid');
    click('#panes [data-shnew="blank"]'); must(f(), 'En blanco');
    for (const a of ['mark', 'guide', 'guide', 'new', 'left', 'dup', 'insert', 'insert']) {
      document.activeElement.blur();
      click(`#panes [data-shact="${a}"]`); must(f(), a + ': foco en ' + document.activeElement.tagName);
    }
    const key = k => { const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }); document.activeElement.dispatchEvent(e); return e.defaultPrevented; };
    must(key('Tab'), 'Tab debe moverse por la hoja');
    key('Escape'); must(!key('Tab'), 'Esc y Tab no sale');
    S().ext.sheets.length = 0; B.renderAll();
  });

  step('revisión: el panel derecho cabe a 1024 px y el idioma se declara', () => {
    const app = q('#app'), w = app.style.width;
    click('[data-md="study"]'); app.style.width = '1024px';
    const r = q('#bt').getBoundingClientRect().right - app.getBoundingClientRect().left;
    app.style.width = w;
    must(r <= 1025, 'termina en ' + r);
    must(document.documentElement.lang === B.LANG.cur, 'lang ' + document.documentElement.lang);
    click('[data-md="model"]');
  });

  step('revisión: con el teclado del teléfono abierto, soltar el campo no corre el panel a medio toque', () => {
    const was = S().phone, app = q('#app');
    S().phone = true; click('[data-md="study"]'); S().tab = 'spool'; B.renderAll();
    q('[data-potext]').focus();
    must(app.classList.contains('kbd'), 'sin marca de teclado');
    q('[data-poadd]').focus();
    must(app.classList.contains('kbd'), 'la marca se quitó en medio del toque');
    app.classList.remove('kbd');
    S().phone = was; B.renderAll(); click('[data-md="model"]');
  });
}
