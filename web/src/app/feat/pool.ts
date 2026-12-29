/* Escuchas de las lecturas sueltas: pegar, acomodar, asignar (selector o
   arrastrando) y pasar a pieza medida. Una lectura por doblez; ocupar uno
   ocupado intercambia. */
import * as E from '../../engine.ts';
import { T } from '../../i18n.ts';
import type { Reading } from '../../engine.ts';
import { ST, addAngleDataset, addReport } from '../../state.ts';
import { freeId } from '../../studystate.ts';
import { renderRight } from '../../panels/render.ts';
import { angleDs, parseDec } from '../../panels/angles.ts';
import { poUI, poContext } from '../../panels/study/pool.ts';
import { renderAll } from '../render.ts';
import { rebuildScene } from '../../scene.ts';
import { drawRibbon } from '../../ribbon.ts';
import { editExt } from '../edit.ts';
import { commit } from '../history.ts';
import { dragFrom } from './order.ts';

const isAngle = (v: number | null): v is number => v !== null && v >= 0 && v <= 180;

/** Texto pegado → lecturas. En cada línea, el último número es el ángulo y lo
 *  de delante el nombre; una línea de solo números son varias lecturas. */
export function parseReadings(text: string): { list: { name: string; val: number }[]; bad: number } {
  const list: { name: string; val: number }[] = [];
  let bad = 0;
  for (const line of text.split(/\r?\n/)) {
    const tok = line.trim().replace(/°/g, '').split(/[\t;]+|\s+/).filter(Boolean);
    if (!tok.length) continue;
    const nums = tok.map(parseDec);
    if (nums.every(isAngle)) { nums.forEach(v => list.push({ name: '', val: v as number })); continue; }
    const val = nums[nums.length - 1];
    if (isAngle(val)) list.push({ name: tok.slice(0, -1).join(' ').replace(/[:=]$/, '').slice(0, 40), val });
    else bad++;
  }
  return { list, bad };
}

/** Pone la lectura `id` en el doblez `to` (null = suelta). */
export function poAssign(pool: Reading[], id: string, to: number | null): void {
  const r = pool.find(x => x.id === id);
  if (!r || r.to === to) return;
  const other = to === null ? undefined : pool.find(x => x.to === to);
  if (other) other.to = r.to;
  r.to = to;
}

const edit = (fn: (pool: Reading[]) => void): void => editExt(x => fn(x.study.pool));
const redraw = (): void => renderRight();

function auto(): void {
  const c = poContext(ST.model!);
  const pool = ST.ext.study.pool;
  const free = pool.filter(r => r.to === null);
  const taken = new Set(pool.map(r => r.to));
  const res = E.matchReadings(free.map(r => r.val), c.nom,
    { allow: c.allow.map((a, i) => a && !taken.has(i)), amb: c.amb });
  const done = res.filter(m => m.to !== null).length;
  poUI.note = T('poArranged').replace('{n}', String(done)).replace('{m}', String(free.length));
  edit(p => free.forEach((r, k) => {
    const x = p.find(y => y.id === r.id);
    if (x && res[k].to !== null) x.to = res[k].to;
  }));
}

export function bindPool(): void {
  document.addEventListener('pointerdown', e => {
    const h = (e.target as HTMLElement).closest?.<HTMLElement>('[data-pod]');
    if (!h) return;
    const id = h.dataset.pod!;
    dragFrom(e, h, '[data-pot]', to => {
      const i = +to.dataset.pot!;
      poUI.note = '';
      edit(p => poAssign(p, id, i < 0 ? null : i));
    });
  }, true);
  document.body.addEventListener('input', e => {
    const t = e.target as HTMLTextAreaElement;
    if (t.dataset && t.dataset.potext !== undefined) poUI.text = t.value;
  });
  document.body.addEventListener('change', e => {
    const t = e.target as HTMLInputElement, d = t.dataset;
    if (!d) return;
    if (d.posel !== undefined) edit(p => poAssign(p, d.posel!, +t.value < 0 ? null : +t.value));
    else if (d.pon !== undefined) edit(p => { const r = p.find(x => x.id === d.pon); if (r) r.name = t.value.trim().slice(0, 40); });
    else if (d.pov !== undefined) {
      const v = parseDec(t.value);
      if (!isAngle(v)) { redraw(); return; }
      edit(p => { const r = p.find(x => x.id === d.pov); if (r) r.val = v; });
    }
  });
  document.body.addEventListener('click', e => {
    const t = (e.target as HTMLElement).closest<HTMLButtonElement>(
      '[data-poadd],[data-poauto],[data-pofree],[data-poclear],[data-pofil],[data-podel],[data-poto]');
    if (!t || t.disabled) return;
    const d = t.dataset;
    if (d.pofil !== undefined) { poUI.filter = d.pofil as typeof poUI.filter; redraw(); return; }
    poUI.note = '';
    if (d.poadd !== undefined) {
      const { list, bad } = parseReadings(poUI.text);
      if (!list.length) { poUI.note = T('poBad'); redraw(); return; }
      poUI.text = '';
      poUI.note = bad ? T('poSkipped').replace('{n}', String(bad)) : '';
      edit(p => list.slice(0, Math.max(0, E.STUDY_MAX - p.length)).forEach(x => p.push({ id: freeId('r', p), name: x.name, val: x.val, to: null })));
    } else if (d.poauto !== undefined) auto();
    else if (d.pofree !== undefined) edit(p => p.forEach(r => { r.to = null; }));
    else if (d.poclear !== undefined) { if (window.confirm(T('poClearAsk'))) edit(p => { p.length = 0; }); }
    else if (d.podel !== undefined) edit(p => { const k = p.findIndex(x => x.id === d.podel); if (k >= 0) p.splice(k, 1); });
    else {
      const vals: (number | null)[] = ST.model!.bends.map((_, i) => ST.ext.study.pool.find(r => r.to === i)?.val ?? null);
      const ds = angleDs();
      if (d.poto === 'rep' && ds) {
        addReport(ds, vals);
        poUI.note = T('poRepDone').replace('{n}', ds.name);
      } else {
        const nm = `${T('poPieceName')} ${ST.datasets.length + 1}`;
        addAngleDataset(nm, vals);
        poUI.note = T('poPieceDone').replace('{n}', nm);
      }
      renderAll(); rebuildScene(); drawRibbon(); commit();
    }
  });
}
