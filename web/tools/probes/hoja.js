/* La hoja de cálculo (pestaña «sheet» de Estudio): se maneja como Excel. */
{
  const B = window.BARCOMP;
  const Ev = (C, t, o = {}) => t.dispatchEvent(new window[C](o.type, { bubbles: true, cancelable: true, ...o }));
  const at = () => document.activeElement;
  const key = (k, o = {}) => Ev('KeyboardEvent', at(), { type: 'keydown', key: k, ...o });
  /* escribir como el navegador: tecla y, si nadie la corta, `input` */
  const type = text => {
    for (const ch of text) {
      if (!key(ch)) continue;
      const f = at();
      f.value += ch;
      f.setSelectionRange(f.value.length, f.value.length);
      Ev('Event', f, { type: 'input' });
    }
  };
  const sh = () => S().ext.sheets[0];
  const bar = () => q('#panes [data-shf="bar"]');
  const td = ref => { const c = ref.charCodeAt(0) - 65, r = +ref.slice(1) - 1; return q(`#panes td[data-shc="${c},${r}"]`); };
  const down = (el, o = {}) => Ev('MouseEvent', el, { type: 'pointerdown', button: 0, ...o });
  const up = el => Ev('MouseEvent', el, { type: 'pointerup' });
  const pick = ref => { down(td(ref)); up(document.body); };
  const clipboard = (kind, text) => {
    const data = { text: text || '', getData() { return this.text; }, setData(_, v) { this.text = v; } };
    const e = new window.Event(kind, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: data });
    at().dispatchEvent(e);
    return data.text;
  };
  const want = (got, exp, what) => { if (got !== exp) throw new Error(`${what}: ${JSON.stringify(got)} en vez de ${JSON.stringify(exp)}`); };
  const open = () => {
    S().drawer = null;
    if (S().mode !== 'study') click('[data-md="study"]');
    if (S().tab !== 'sheet') click('#tabs [data-t="sheet"]');
  };

  step('Hoja: estado vacío con plantillas, y hoja en blanco', () => {
    S().ext.sheets.length = 0;
    open();
    want(document.querySelectorAll('#panes [data-shnew]').length, 5, 'tarjetas');
    click('#panes [data-shnew="blank"]');
    want(S().ext.sheets.length, 1, 'hojas');
    if (!td('A1')) throw new Error('no hay cuadrícula');
  });
  step('Hoja: escribir con teclado, Tab y Enter como Excel', () => {
    pick('A1'); type('10'); key('Tab'); type('2,5'); key('Enter'); type('=A1*B1'); key('Enter');
    want(sh().cells.A1, '10', 'A1'); want(sh().cells.B1, '2,5', 'B1'); want(sh().cells.A2, '=A1*B1', 'A2');
    want(td('A2').textContent, '25', 'A2 calculada');
    key('ArrowUp'); key('F2'); want(at().value, '=A1*B1', 'F2');
    key('Escape'); key('Delete'); want(sh().cells.A2, undefined, 'Supr');
  });
  step('Hoja: fórmula con INTERNO leyendo la barra, y cambia con la pieza', () => {
    pick('A3'); type('=INTERNO(1'); key('Enter');
    want(sh().cells.A3, '=INTERNO(1)', 'se cierra el paréntesis');
    const b = B.ST.variants.find(v => v.id === B.ST.active).base.bends[0], a0 = b.angle;
    const val = () => parseFloat(td('A3').textContent.replace(',', '.'));
    if (Math.abs(val() - (180 - Math.abs(a0))) > 0.01 && !(S().plan.nominal[0] > 0)) throw new Error('INTERNO: ' + td('A3').textContent);
    pick('B3'); type('=MEDIDO(99)'); key('Enter');
    if (!/^#/.test(td('B3').textContent)) throw new Error('sin doblez debe dar error: ' + td('B3').textContent);
  });
  step('Hoja: señalar celdas al escribir una fórmula, F4 fija y autocompletar', () => {
    pick('C1'); type('=');
    down(td('A1')); up(document.body);
    want(at().value, '=A1', 'referencia tocada');
    key('F4'); want(at().value, '=$A$1', 'F4');
    key('Escape');
    pick('C1'); type('=SU'); key('Tab'); want(at().value, '=SUMA(', 'autocompletado');
    key('ArrowLeft'); want(at().value, '=SUMA(B1', 'flecha señala');
    key('Escape'); want(sh().cells.C1, undefined, 'Esc no escribe');
  });
  step('Hoja: un paso de deshacer por edición, y Ctrl+Z del programa', () => {
    pick('D1'); const n = S().hist.undo;
    type('7'); key('Enter');
    want(S().hist.undo, Math.min(50, n + 1), 'un paso');
    key('z', { ctrlKey: true });
    want(sh().cells.D1, undefined, 'deshecho');
    if (!at() || !at().dataset || !at().dataset.shf) throw new Error('el teclado no volvió a la hoja: ' + (at() && at().tagName));
    key('y', { ctrlKey: true });
    want(sh().cells.D1, '7', 'rehecho');
  });
  step('Hoja: copiar y pegar TSV (hacia y desde Excel), desplazando fórmulas', () => {
    pick('E1'); const n = S().hist.undo;
    clipboard('paste', '1\t2\r\n3\t4\r\n');
    want([sh().cells.E1, sh().cells.F1, sh().cells.E2, sh().cells.F2].join(), '1,2,3,4', 'pegado externo');
    want(S().hist.undo, Math.min(50, n + 1), 'pegar es un paso');
    pick('G1'); type('=E1+F1'); key('Enter'); pick('G1');
    const t = clipboard('copy'); want(t, '3', 'se copian valores a Excel');
    pick('G2'); clipboard('paste', t);
    want(sh().cells.G2, '=E2+F2', 'dentro de la hoja se desplaza');
    pick('G3'); key('v', { ctrlKey: true, shiftKey: true }); clipboard('paste', t);
    want(sh().cells.G3, '3', 'pegar valores');
    pick('E1'); key('ArrowRight', { shiftKey: true }); key('ArrowDown', { shiftKey: true });
    want(clipboard('copy').replace(/\r/g, ''), '1\t2\n3\t4', 'bloque');
  });
  step('Hoja: Ctrl+D, Ctrl+flecha y tope que crece', () => {
    pick('G1'); key('ArrowDown', { shiftKey: true }); key('ArrowDown', { shiftKey: true }); key('d', { ctrlKey: true });
    want(sh().cells.G3, '=E3+F3', 'Ctrl+D');
    pick('E1'); key('ArrowDown', { ctrlKey: true }); want(q('#panes .shref').textContent, 'E2', 'Ctrl+flecha');
    pick('A1'); const rows = sh().rows;
    clipboard('paste', Array(rows + 5).fill('x').join('\n'));
    want(sh().rows, rows + 5, 'pegar hace crecer la hoja');
    key('z', { ctrlKey: true });
  });
  step('Hoja: insertar fila desde el menú corrige las referencias', () => {
    pick('A1');
    Ev('MouseEvent', q('#panes th[data-shh="r0"]'), { type: 'contextmenu' });
    click('.shmenu [data-shm="rowa"]');
    want(sh().cells.G2, '=E2+F2', 'referencias corridas');
    want(sh().cells.A2, '10', 'contenido corrido');
    key('z', { ctrlKey: true });
    want(sh().cells.G1, '=E1+F1', 'deshacer');
  });
  step('Hoja: guardar y abrir conserva las hojas, anchos y entradas', () => {
    click('#panes [data-shact="mark"]');
    const before = JSON.stringify(sh()), doc = JSON.parse(JSON.stringify(B.saveDoc()));
    S().ext.sheets.length = 0;
    B.loadDoc(B.E.fromDoc(doc)); B.renderAll(); open();
    const s = sh();
    want(JSON.stringify(s.cells), JSON.stringify(JSON.parse(before).cells), 'celdas');
    want((s.inputs || []).join(), JSON.parse(before).inputs.join(), 'entradas');
  });
  step('Hoja: plantillas en los tres idiomas', () => {
    const seen = [];
    for (const l of ['en', 'de', 'es']) {
      click(`[data-l="${l}"]`); open();
      S().ext.sheets.length = 0; B.renderAll();
      click('#panes [data-shnew="check"]');
      seen.push(sh().name + '|' + sh().cells.A2);
      if (!td('A5') || /^#/.test(td('B5').textContent)) throw new Error('plantilla sin datos: ' + td('B5')?.textContent);
    }
    want(new Set(seen).size, 3, 'textos distintos: ' + seen);
  });
  step('Hoja: guía rellenable — solo entradas, Tab salta y se vacían', () => {
    S().ext.sheets.length = 0; B.renderAll();
    click('#panes [data-shnew="cost"]');
    click('#panes [data-shact="guide"]');
    want(sh().guide, true, 'guardada como guía');
    want(q('#panes .shref').textContent, 'B1', 'empieza en la primera entrada');
    key('Tab'); want(q('#panes .shref').textContent, 'B5', 'Tab salta a la siguiente');
    type('12'); key('Enter'); want(sh().cells.B5, '12', 'escribe');
    pick('A5'); type('zzz'); key('Delete');
    if (sh().cells.A5 === undefined || /zzz/.test(sh().cells.A5)) throw new Error('el rótulo no está protegido');
    if (!td('B5').classList.contains('in')) throw new Error('sin marca de entrada');
    click('#panes [data-shact="clearin"]');
    want(sh().cells.B5, undefined, 'vaciar entradas');
    click('#panes [data-shact="guide"]');
  });
  step('Hoja: insertar dato, volcar tabla, renombrar, duplicar y borrar', () => {
    S().ext.sheets.length = 0; B.renderAll();
    click('#panes [data-shnew="blank"]');
    click('#panes [data-shact="insert"]');
    setval('#panes [data-shi="fn"]', 'LARGO');
    click('#panes [data-shact="ins-ok"]');
    want(sh().cells.A1, '=LARGO()', 'insertar dato');
    pick('A3'); click('#panes [data-shact="dump"]');
    want(sh().cells.B4, '=INTERNO(1)', 'volcar tabla');
    click('#panes [data-shact="rename"]');
    const inp = q('#panes [data-shn]'); inp.value = 'Guía 1'; key('Enter');
    want(sh().name, 'Guía 1', 'renombrar');
    click('#panes [data-shact="dup"]'); want(S().ext.sheets.length, 2, 'duplicar');
    click('#panes [data-shact="left"]'); want(S().ext.sheets[1].name, 'Guía 1', 'mover');
    click('#panes [data-shact="del"]'); click('#panes [data-shact="del-yes"]');
    want(S().ext.sheets.length, 1, 'borrar');
  });
  step('Hoja: en el teléfono, primer toque selecciona y el segundo edita en la barra', () => {
    telOn(); open();
    try {
      const tap = ref => { down(td(ref), { button: 0 }); click(`#panes td[data-shc="${ref.charCodeAt(0) - 65},${+ref.slice(1) - 1}"]`); };
      /* sin pointerType el evento sintético se toma por el ST.phone de ahora */
      tap('C2'); want(q('#panes .shref').textContent, 'C2', 'selecciona');
      if (at() === bar()) throw new Error('el primer toque abrió el teclado');
      tap('C2'); want(at(), bar(), 'segundo toque edita en la barra');
      click('#panes [data-shkey="="]'); click('#panes [data-shkey="("]');
      want(bar().value, '=(', 'teclas cortas');
      click('#panes [data-shkey="✕"]');
    } finally { telOff(); }
  });
  step('Hoja: MEDIDO y DESV (+ = más abierto) contra el diseño, SECCION y sin medida #N/D', () => {
    S().ext.sheets.length = 0; B.renderAll(); open();
    click('#panes [data-shnew="blank"]');
    const nsets = S().datasets.length, keep = S().dsActive;
    const cell = (ref, text) => { pick(ref); key('Delete'); type(text); key('Enter'); return td(ref).textContent; };
    const num = t => parseFloat(t.replace(',', '.'));
    S().dsActive = null; B.renderAll();
    want(cell('A1', '=DESV(1)'), '#N/D', 'sin pieza medida');
    /* una pieza con el doblez 1 dos grados MÁS doblado: interno más cerrado */
    const M = JSON.parse(JSON.stringify(S().model));
    const th = Math.abs(M.bends[0].angle);
    M.bends[0].angle += Math.sign(M.bends[0].angle || 1) * 2;
    const csv = 'idx;x;y;z\n' + B.E.fk(M).pis.map((p, i) => `${i};${p.x.toFixed(4)};${p.y.toFixed(4)};${p.z.toFixed(4)}`).join('\n');
    B.importCsvText(csv, 'Pieza Hoja');
    S().dsActive = S().datasets[S().datasets.length - 1].id; B.renderAll();
    const desv = num(cell('A2', '=DESV(1)'));
    if (Math.abs(desv + 2) > 0.05) throw new Error('DESV con 2° de más: ' + desv);
    const dif = num(cell('A3', '=MEDIDO(1;"pieza hoja")-INTERNO(1)'));
    if (Math.abs(dif - desv) > 0.01) throw new Error('MEDIDO-INTERNO ' + dif + ' y DESV ' + desv);
    if (th && Math.abs(num(cell('A4', '=INTERNO(1)')) - (180 - th)) > 0.01 && !(S().plan.nominal[0] > 0)) throw new Error('INTERNO');
    want(cell('A5', '=INTERNO(1;"no existe")'), '#REF!', 'barra inexistente');
    const secs = S().ext.study.sections, n = secs.length;
    secs.push({ id: 'zz', name: 'Sección ñ', color: '#888888', members: [{ i: 0, k: 1 }, { i: 1, k: 1 }], invert: false, target: null, tol: null });
    B.renderAll();
    const sum = B.E.sectionValue(B.studyBars()[0].model, secs[n], null, { plusFlat: S().ext.study.plusFlat, plusEdge: S().ext.study.plusEdge }).sum;
    if (Math.abs(num(cell('A6', '=SECCION("seccion n")')) - sum) > 0.001) throw new Error('SECCION: ' + td('A6').textContent + ' / ' + sum);
    if (!(num(cell('A7', '=PESO()')) > 0) || !(num(cell('A8', '=LARGO()')) > 0)) throw new Error('peso/largo');
    secs.length = n; S().datasets.length = nsets; S().dsActive = keep;
    S().ext.sheets.length = 0; B.renderAll();
  });
  step('Hoja: arrastrar para elegir, tirador de relleno y ancho de columna', () => {
    S().ext.sheets.length = 0; B.renderAll(); open();
    click('#panes [data-shnew="blank"]');
    q('#panes .shscroll').scrollIntoView();
    pick('A1'); type('2'); key('Enter'); type('4'); key('Enter');
    const mid = el => { const r = el.getBoundingClientRect(); return { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }; };
    down(td('A1')); Ev('MouseEvent', document.body, { type: 'pointermove', ...mid(td('A2')) }); up(document.body);
    want(q('#panes .shref').textContent, 'A1:A2', 'arrastre');
    down(q('#panes .shfill')); Ev('MouseEvent', document.body, { type: 'pointermove', ...mid(td('A5')) }); up(document.body);
    want([sh().cells.A3, sh().cells.A4, sh().cells.A5].join(), '6,8,10', 'serie');
    const h = q('#panes [data-shrz="0"]'), w = q('#panes th[data-shh="c0"]').offsetWidth;
    down(h, { clientX: 100 }); Ev('MouseEvent', document.body, { type: 'pointermove', clientX: 160 }); up(document.body);
    want(sh().widths && sh().widths[0], 144, 'ancho guardado');
    if (q('#panes th[data-shh="c0"]').offsetWidth <= w) throw new Error('la columna no se ensanchó');
  });
  step('Hoja: guardar guía, abrirla como hoja nueva y CSV', () => {
    const files = [], Real = window.Blob, pickSave = window.showSaveFilePicker;

    window.Blob = function (parts, o) { files.push(parts.join('')); return new Real(parts, o); };
    window.showSaveFilePicker = undefined;
    const aClick = window.HTMLAnchorElement.prototype.click;
    window.HTMLAnchorElement.prototype.click = function () { /* sin descargar de verdad */ };
    try {
      click('#panes [data-shact="export"]');
      click('#panes [data-shact="csv"]');
    } finally {
      window.Blob = Real; window.showSaveFilePicker = pickSave;
      window.HTMLAnchorElement.prototype.click = aClick;
    }
    const guide = JSON.parse(files[0]);
    want(guide.barcompSheet, 1, 'marca de guía');
    want(guide.sheet.cells.A5, '10', 'celdas en la guía');
    if (files[1].replace('\ufeff', '').split('\r\n')[4] !== '10') throw new Error('CSV: ' + JSON.stringify(files[1]));
    if (!B.E.normSheets([guide.sheet]).length) throw new Error('guía no saneable');
    S().ext.sheets.length = 0; B.renderAll(); click('[data-md="model"]');
  });
  step('Hoja: 200×20 con fórmulas — tiempo de repintar y de editar', () => {
    S().ext.sheets.length = 0; B.renderAll(); open();
    click('#panes [data-shnew="blank"]');
    const s = sh(); s.rows = 200; s.cols = 20;
    for (let r = 0; r < 200; r++) for (let c = 0; c < 20; c++) {
      const col = String.fromCharCode(65 + c);
      s.cells[col + (r + 1)] = c === 0 ? String(r) : c === 1 ? `=INTERNO(1)+A${r + 1}` : `=${String.fromCharCode(64 + c)}${r + 1}*1,01`;
    }
    let t = performance.now(); B.renderAll(); const full = performance.now() - t;
    const painted = document.querySelectorAll('#panes td[data-shc]').length;
    pick('A1'); t = performance.now(); type('5'); key('Enter'); const edit = performance.now() - t;
    t = performance.now(); for (let i = 0; i < 20; i++) key('ArrowDown'); const move = (performance.now() - t) / 20;
    log.push(`ok   hoja 200×20 (Edge headless): repintar ${full.toFixed(0)} ms, confirmar ${edit.toFixed(0)} ms, mover ${move.toFixed(1)} ms, ${painted} celdas montadas`);
    if (painted > 900) throw new Error('se montan demasiadas celdas: ' + painted);
    S().ext.sheets.length = 0; B.renderAll();
    click('[data-md="model"]');
  });
}
