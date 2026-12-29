/* El modo Estudio (armazón): se abre, reparte sus pestañas y no gasta deshacer. */
step('Estudio: cuatro grupos, y entrar o cambiar de pestaña no apila un paso', () => {
  click('[data-md="model"]');
  const antes = S().hist.undo;
  click('[data-md="study"]');
  const g = [...document.querySelectorAll('#tabs > [data-t]')].map(b => b.dataset.t);
  if (g.join(',') !== 'ssec,slever,spool,sheet') throw new Error('grupos: ' + g);
  for (const t of ['sface', 'ssec', 'stol', 'slever', 'slot', 'spool', 'sheet']) {
    click(`#tabs [data-t="${t}"]`);
    if (S().tab !== t) throw new Error('no abrió ' + t);
  }
  if (S().hist.undo !== antes) throw new Error('cambiar de pestaña apiló ' + (S().hist.undo - antes));
  click('[data-md="model"]');
});
step('Guardar: la vista (color, capas, cercanía) va en ui.view y vuelve', () => {
  const B = window.BARCOMP, st = S(), v0 = B.viewPrefs();
  try {
    st.view.cmode = 'map'; st.layers.lbl.on = !v0.layers.lbl; B.proxUI.on = true; B.proxUI.axis = 'x';
    const v = JSON.parse(JSON.stringify(B.viewPrefs()));
    B.applyView(v0);
    if (st.view.cmode !== v0.cmode || B.proxUI.on !== v0.prox.on) throw new Error('no volvió a lo de antes');
    B.applyView(v);
    if (st.view.cmode !== 'map' || !B.proxUI.on || B.proxUI.axis !== 'x' || st.layers.lbl.on === v0.layers.lbl) throw new Error('no restauró');
  } finally { B.applyView(v0); B.renderAll(); }
});
