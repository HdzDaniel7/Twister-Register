/* Orden libre, lecturas sueltas, «qué doblez mover», tolerancias y lote. */
{
  const B = window.BARCOMP, E = B.E;
  const ir = t => { B.ST.drawer = null; B.ST.mode = 'study'; B.ST.tab = t; B.renderAll(); };
  const docSin = () => { const d = JSON.parse(JSON.stringify(B.saveDoc())); delete d.ui; delete d.saved;
    if (d.study) delete d.study.order; if (d.study && !Object.values(d.study).some(x => Array.isArray(x) ? x.length : x === -1 || (typeof x === 'string' && x))) delete d.study;
    return JSON.stringify(d); };
  const filas = () => [...document.querySelectorAll('#panes table.lra tbody tr[data-r]')].map(r => +r.dataset.r);
  const pe = (el, type, x, y) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, button: 0, buttons: 1, clientX: x, clientY: y }));
  const arrastra = (asa, destino, despues) => {
    destino.scrollIntoView({ block: 'center', inline: 'nearest' });
    const a = asa.getBoundingClientRect(), r = destino.getBoundingClientRect();
    const x = Math.max(r.left, 0) + 8, y = r.top + r.height * (despues ? 0.75 : 0.25);
    pe(asa, 'pointerdown', a.left + 4, a.top + 4);
    pe(document, 'pointermove', x, y);
    pe(document, 'pointerup', x, y);
    /* el navegador manda un clic tras soltar, y la app se lo come: aquí se imita */
    document.body.click();
  };

  step('orden: arrastrar el asa reordena las filas y no cambia ningún número del documento', () => {
    ir('ssec'); B.ST.mode = 'model'; B.ST.tab = 'model'; B.renderAll();
    const antes = docSin(), natural = filas();
    q('#cond [data-odfree]').click();
    if (!B.ST.ext.study.order.free) throw new Error('el interruptor no activó el orden libre');
    const n = natural.length;
    if (n < 3) throw new Error('hacen falta 3 dobleces');
    arrastra(q(`#panes [data-odh="${n - 1}"]`), q('#panes table.lra tr[data-r="0"]'), false);
    if (filas()[0] !== n - 1) throw new Error('no subió: ' + filas());
    if (docSin() !== antes) throw new Error('cambió algo más que study.order');
    if (!q(`#panes table.lra tr[data-r="${n - 1}"] td`).textContent.includes('B' + n)) throw new Error('la fila perdió su número');
    if (!q(`#panes table.lra tr[data-r="${n - 1}"] input[data-bd][data-k="angle"]`).matches(`[data-bd="${n - 1}"]`)) throw new Error('el campo no lleva el índice real');
    const guardado = B.saveDoc();
    if (guardado.study.order.seq[0] !== n - 1) throw new Error('el orden no se guarda');
    hotkey('z', { ctrlKey: true });
    if (filas().join() !== natural.join()) throw new Error('deshacer no devolvió el orden: ' + filas());
    hotkey('y', { ctrlKey: true });
    if (filas()[0] !== n - 1) throw new Error('rehacer no repuso el orden');
    B.loadDoc(E.fromDoc(JSON.parse(JSON.stringify(guardado)))); B.ST.mode = 'model'; B.ST.tab = 'model'; B.renderAll();
    if (filas()[0] !== n - 1) throw new Error('abrir no repuso el orden');
  });

  step('orden: Alt+↓ mueve la fila, los campos se editan por índice real y «volver» restaura', () => {
    const primero = filas()[0], segundo = filas()[1];
    const c = q(`#panes input[data-bd="${primero}"][data-k="angle"]`);
    c.focus();
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true }));
    if (filas()[0] !== segundo || filas()[1] !== primero) throw new Error('Alt+↓: ' + filas());
    if (!document.activeElement.matches(`[data-bd="${primero}"][data-k="angle"]`)) throw new Error('perdió el foco');
    setval(`#panes input[data-bd="${primero}"][data-k="angle"]`, '2');
    if (B.ST.variants.find(v => v.id === B.ST.active).deltas[primero].angle !== 2) throw new Error('la Δ no fue al doblez real');
    hotkey('z', { ctrlKey: true });
    q('#panes [data-odback]').click();
    if (filas().some((v, i) => v !== i)) throw new Error('no volvió al orden de la barra');
  });

  step('orden: agrupar plano/canto, y aplicar a la geometría crea un modelo nuevo en un solo paso', () => {
    q('#cond [data-odfree]').click();
    setval('#cond [data-odgroup]', 'ori');
    if (!document.querySelector('#panes tr.odgrp')) throw new Error('sin encabezado de grupo');
    setval('#cond [data-odgroup]', 'none');
    if (!B.ST.ext.study.order.seq.some((v, i) => v !== i)) {
      const c = q(`#panes input[data-bd="${filas()[0]}"][data-k="angle"]`); c.focus();
      c.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true }));
    }
    const seq = filas(), n0 = B.ST.variants.length, act = B.ST.active, u = B.ST.hist.undo;
    const viejo = JSON.stringify(B.ST.variants.find(v => v.id === act));
    const m0 = E.effectiveModel(B.ST.variants.find(v => v.id === act));
    q('#panes [data-odapply]').click();
    q('#panes [data-odgo]').click();
    if (!q('#panes [role="status"]')) throw new Error('crear el modelo no avisa');
    if (B.ST.variants.length !== n0 + 1) throw new Error('no creó el modelo');
    /* la pila tiene tope: que sea UN paso lo prueba el deshacer único de abajo */
    if (u < 49 && B.ST.hist.undo !== u + 1) throw new Error('pasos apilados: ' + (B.ST.hist.undo - u));
    if (JSON.stringify(B.ST.variants.find(v => v.id === act)) !== viejo) throw new Error('tocó el modelo actual');
    const m1 = E.effectiveModel(B.ST.variants.find(v => v.id === B.ST.active));
    seq.forEach((old, j) => { if (Math.abs(m1.bends[j].angle - m0.bends[old].angle) > 1e-9) throw new Error('el doblez ' + j + ' no es el ' + old); });
    if (B.ST.ext.study.order.free) throw new Error('en el modelo nuevo el orden debe ser el de la barra');
    hotkey('z', { ctrlKey: true });
    if (B.ST.variants.length !== n0 || !B.ST.ext.study.order.free) throw new Error('un deshacer no devolvió todo');
    q('#cond [data-odfree]').click();
  });

  step('orden: Por ángulos usa el mismo orden y la ayuda de teclas está tras «?»', () => {
    const mm = B.angUI.method;
    q('#cond [data-odfree]').click();
    B.angUI.method = 'angles'; B.ST.mode = 'meas'; B.ST.dsActive = null; B.renderAll();
    const f = () => [...document.querySelectorAll('#side table.angtab tbody tr[data-r]')].map(r => +r.dataset.r);
    const o = f();
    if (!q('#side table.angtab [data-odh]')) throw new Error('sin asas');
    const c = q(`#side input[data-ai="${o[0]}"]`); c.focus();
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true }));
    if (f()[1] !== o[0]) throw new Error('Alt+↓ en Por ángulos: ' + f());
    if (!q('#side #hp-anghelp').textContent.includes(B.I18N[B.LANG.cur].kbdNote.slice(0, 20))) throw new Error('falta la ayuda de teclas');
    q('#cond [data-odfree]').click();
    B.angUI.method = mm; B.ST.mode = 'model'; B.renderAll();
  });

  step('lecturas: pegar barajadas, «Acomodar solo» las deja en su doblez, intercambiar y crear pieza', () => {
    ir('spool');
    B.ST.ext.study.pool = []; B.renderAll();
    const nom = E.internalAngles(E.effectiveModel({ ...B.ST.variants.find(v => v.id === B.ST.active), deltas: [], tailDelta: 0 }));
    const idx = nom.map((_, i) => i).reverse();
    const t = q('#panes [data-potext]');
    t.value = idx.map(i => `cara${i}\t${String(+(nom[i] + 0.01).toFixed(3)).replace('.', ',')}`).join('\n');
    t.dispatchEvent(new Event('input', { bubbles: true }));
    q('#panes [data-poadd]').click();
    const P = () => B.ST.ext.study.pool;
    if (P().length !== nom.length) throw new Error('lecturas: ' + P().length);
    q('#panes [data-poauto]').click();
    P().forEach(r => { if (r.to === null || Math.abs(nom[r.to] - r.val) > 0.02) throw new Error('mal acomodada ' + r.name + ' → ' + r.to); });
    const a = P().find(r => r.to === 0), b = P().find(r => r.to === 1);
    setval(`#panes [data-posel="${a.id}"]`, '1');
    if (P().find(r => r.id === a.id).to !== 1 || P().find(r => r.id === b.id).to !== 0) throw new Error('no intercambió');
    arrastra(q(`#panes [data-pod="${a.id}"]`), q('#panes tr[data-pot="0"]'), false);
    if (P().find(r => r.id === a.id).to !== 0) throw new Error('arrastrar no asignó');
    const g = B.saveDoc();
    if (!g.study || g.study.pool.length !== nom.length) throw new Error('las lecturas no se guardan');
    const n = B.ST.datasets.length;
    q('#panes [data-poto="ds"]').click();
    if (B.ST.datasets.length !== n + 1) throw new Error('no creó la pieza');
    const ds = B.ST.datasets[n];
    P().forEach(r => { if (ds.reported[r.to] !== r.val) throw new Error('valor de la pieza distinto en ' + r.to); });
    hotkey('z', { ctrlKey: true });
    if (B.ST.datasets.length !== n) throw new Error('deshacer no quitó la pieza');
  });

  step('palancas: la corrección propuesta, creada como modelo, deja la medida en la meta', () => {
    ir('slever');
    const act = B.ST.active;
    const v0 = () => B.ST.variants.find(v => v.id === B.ST.active);
    for (const caso of ['b:1', 't:y']) {
      B.ST.active = act; ir('slever');
      setval('#panes [data-lvq]', caso); setval('#panes [data-lvsrc]', 'd');
      const f = caso === 'b:1' ? m => E.internalAngles(m)[1] : m => { const p = E.fk(m).pis; return p[p.length - 1].y; };
      const meta = +(f(v0().base) + (caso === 'b:1' ? -1.5 : 3)).toFixed(3);
      setval('#panes [data-lvgoal]', String(meta).replace('.', ','));
      const viejo = JSON.stringify(v0()), u = B.ST.hist.undo, n = B.ST.variants.length;
      const go = q('#panes [data-lvgo]');
      if (go.disabled) throw new Error(caso + ': botón apagado');
      go.click();
      if (B.ST.variants.length !== n + 1 || (u < 49 && B.ST.hist.undo !== u + 1)) throw new Error(caso + ': no creó un paso');
      const got = f(E.effectiveModel(v0()));
      if (Math.abs(got - meta) > 1e-3) throw new Error(caso + ': quedó en ' + got + ' y la meta era ' + meta);
      if (JSON.stringify(B.ST.variants.find(v => v.id === act)) !== viejo) throw new Error('tocó el modelo actual');
      hotkey('z', { ctrlKey: true });
    }
  });

  step('palancas sobre pieza medida: el Δ se suma al tablero con que se hizo', () => {
    const act = B.ST.active, n = B.ST.datasets.length;
    const nom = E.internalAngles(B.ST.model);
    B.ST.ext.study.pool = nom.map((v, i) => ({ id: 'r' + (i + 1), name: '', val: +(v + (i === 1 ? 1.2 : 0)).toFixed(3), to: i }));
    ir('spool'); q('#panes [data-poto="ds"]').click();
    const ds = B.ST.datasets[n];
    ir('slever');
    setval('#panes [data-lvq]', 'b:1'); setval('#panes [data-lvsrc]', 'm:' + ds.id);
    setval('#panes [data-lvgoal]', String(+nom[1].toFixed(3)));
    q('#panes [data-lvgo]').click();
    const w = E.effectiveModel(B.ST.variants.find(v => v.id === B.ST.active));
    /* la pieza salió 1.2° más abierta: el tablero debe cerrar esos 1.2° */
    const cambio = E.internalAngles(w)[1] - nom[1];
    if (Math.abs(cambio + 1.2) > 1e-3) throw new Error('el tablero cambió ' + cambio + ' y debía ser -1.2');
    hotkey('z', { ctrlKey: true }); hotkey('z', { ctrlKey: true });
    if (B.ST.datasets.length !== n || B.ST.active !== act) log.push('nota: no se deshizo del todo');
    B.ST.ext.study.pool = []; B.ST.mode = 'model'; B.ST.tab = 'model'; B.renderAll();
  });

  step('tolerancias y lote: se pintan, la tolerancia por doblez cuenta y el orden de piezas se guarda', () => {
    ir('stol');
    setval('#panes [data-lvq]', 'b:0');
    const peor = () => q('#panes .stat .v').textContent;
    const a = peor();
    setval('#panes [data-lvtol="0"]', '2');
    if (peor() === a) throw new Error('la tolerancia del doblez no cambió el peor caso');
    const n0 = B.ST.datasets.length;
    const nom = E.internalAngles(B.ST.model);
    ir('spool');
    B.ST.ext.study.pool = nom.map((v, i) => ({ id: 'r' + (i + 1), name: '', val: +v.toFixed(3), to: null }));
    B.renderAll();
    if (!B.ST.ext.study.pool.length) throw new Error('sin lecturas');
    q('#panes [data-poauto]').click();
    q('#panes [data-poto="ds"]').click(); q('#panes [data-poto="ds"]').click();
    ir('slot');
    const filasLt = document.querySelectorAll('#panes table.lttab')[0].querySelectorAll('tbody tr').length;
    if (filasLt !== nom.length) throw new Error('filas del lote: ' + filasLt);
    if (!document.querySelector('#panes svg.ltspark')) throw new Error('sin gráficas');
    const ids = () => B.saveDoc().datasets.map(d => d.name).join('|');
    const antes = ids();
    const dn = [...document.querySelectorAll('#panes [data-ltdn]')].filter(x => !x.disabled).pop();
    dn.click();
    if (ids() === antes) throw new Error('no cambió el orden de las piezas');
    hotkey('z', { ctrlKey: true }); hotkey('z', { ctrlKey: true }); hotkey('z', { ctrlKey: true }); hotkey('z', { ctrlKey: true });
    if (B.ST.datasets.length !== n0) log.push('nota: quedan ' + B.ST.datasets.length + ' piezas');
    B.ST.ext.study.pool = []; B.ST.mode = 'model'; B.ST.tab = 'model'; B.renderAll();
  });
}
