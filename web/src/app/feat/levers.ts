/* Escuchas de «Qué doblez mover» y «Tolerancias», y la creación del modelo con
   la corrección propuesta (siempre uno NUEVO: el actual no se toca). */
import * as E from '../../engine.ts';
import { T } from '../../i18n.ts';
import { ST, VAR_COLORS, newVid, syncModel, syncCommand, recomputeAll } from '../../state.ts';
import { renderRight } from '../../panels/render.ts';
import { renderShell } from '../../panels/shell.ts';
import { renderAll } from '../render.ts';
import { rebuildScene } from '../../scene.ts';
import { drawRibbon } from '../../ribbon.ts';
import { commit } from '../history.ts';
import { editExt } from '../edit.ts';
import { parseDec } from '../../panels/angles.ts';
import { lvUI, lvContext, lvSuggest } from '../../panels/study/levers.ts';

/** Variante nueva: `target` de la forma de la que se parte + Δ propuestos. */
export function lvApply(): string {
  const c = lvContext(ST.model!), s = lvSuggest(c);
  if (!s) return '';
  let k = 1;
  const nm = (): string => `${c.src.variant.name} · ${T('lvSuffix')} ${k}`;
  while (ST.variants.some(v => v.name === nm())) k++;
  const w = E.cloneVariant(c.src.variant, nm(), VAR_COLORS[ST.variants.length % VAR_COLORS.length], newVid());
  w.visible = true;
  E.syncDeltas(w);
  /* partiendo del diseño, la copia no arrastra la compensación del modelo */
  if (c.src.key === 'd') { w.deltas = w.base.bends.map(() => E.zeroDelta()); w.tailDelta = 0; }
  c.src.board.bends.forEach((b, i) => {
    const b0 = w.base.bends[i].angle;
    const target = b.angle + E.bendSense(b.angle) * s.deltas[i];
    const d = E.bendDelta(b0, target);
    E.setDelta(w, i, 'angle', Math.abs(d) < 1e-9 ? 0 : d);
  });
  ST.variants.push(w);
  ST.active = w.id; ST.sel = -1; ST.pred = null;
  syncModel(); syncCommand(); recomputeAll();
  return w.name;
}

export function bindLevers(): void {
  document.body.addEventListener('change', e => {
    const t = e.target as HTMLInputElement, d = t.dataset;
    if (!d) return;
    if (d.lvq !== undefined) { lvUI.q = t.value; lvUI.goal = ''; }
    else if (d.lvsrc !== undefined) lvUI.src = t.value;
    else if (d.lvgoal !== undefined) lvUI.goal = t.value.trim();
    else if (d.lvmax !== undefined) lvUI.max = t.value.trim();
    else if (d.lvb !== undefined) lvUI.no[+d.lvb] = !t.checked;
    else if (d.lvtol !== undefined) {
      const x = parseDec(t.value), i = +d.lvtol;
      editExt(z => {
        const a = ST.model!.bends.map((_, k) => z.study.tols[k] ?? null);
        a[i] = x !== null && x >= 0 ? x : null;
        z.study.tols = a.some(q => q !== null) ? a : [];
      });
      return;
    }
    else return;
    lvUI.note = '';
    renderRight();
  });
  document.body.addEventListener('click', e => {
    const t = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-lvgo],[data-lvgoto]');
    if (!t || t.disabled) return;
    if (t.dataset.lvgoto !== undefined) { ST.tab = t.dataset.lvgoto; renderShell(); renderRight(); return; }
    const name = lvApply();
    if (!name) return;
    /* la forma de partida pasa a ser la de antes: se vuelve al diseño */
    lvUI.src = 'd';
    lvUI.note = T('lvDone').replace('{v}', name);
    renderAll(); rebuildScene(); drawRibbon(); commit();
  });
}
