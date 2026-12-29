/* Escuchas de la pestaña Material, por delegación en document.body. */
import * as E from '../../engine.ts';
import { T } from '../../i18n.ts';
import { ST } from '../../state.ts';
import { renderShell, renderRight } from '../../panels.ts';
import { rebuildScene } from '../../scene.ts';
import { cellKey, markRejected } from '../../panels/focus.ts';
import { parseDec } from '../../panels/angles.ts';
import { matUI, matInUse, matMatches } from '../../panels/study/material.ts';
import { download, pickFile } from '../../io.ts';
import { freeId } from '../../studystate.ts';
import { repaintHold } from '../actions.ts';
import { editExt } from '../edit.ts';
import { commit } from '../history.ts';
import { runEdit } from '../busy.ts';

/** El mismo camino que el material de Amarre: con carga o pines la pieza puede
 *  cambiar de forma; si no, basta repintar la tabla. */
function refreshMat(): void {
  if (ST.load.on || ST.restraint.on) repaintHold();
  else renderRight();
}

function useMat(d: Readonly<E.MatDef>): void {
  matUI.used = d.id;
  Object.assign(ST.mat, E.toMat(d, ST.mat));
  refreshMat();
  commit();
}

function addOwn(src: Partial<E.MatDef>): E.MatDef | null {
  if (ST.ext.mats.length >= E.MAT_USER_MAX) { alert(T('mtFull')); return null; }
  return E.normMatDef({ ...src, id: freeId('u', ST.ext.mats) });
}

/** Lo que no se entiende se deja escrito en rojo, no se traga. */
function reject(t: HTMLInputElement, why: string): void {
  const key = cellKey(t), text = t.value;
  renderRight();
  if (key) markRejected(key, text, why);
}

function onMatField(t: HTMLInputElement, k: 'E' | 'yield' | 'rho'): void {
  const v = parseDec(t.value);
  if (v === null || v < 0) { reject(t, T('mtNaN')); return; }
  Object.assign(ST.mat, E.normMat({ ...ST.mat, [k]: v }));
  refreshMat();
  commit();
}

function onOwnField(t: HTMLInputElement, id: string, k: string): void {
  const i = ST.ext.mats.findIndex(m => m.id === id);
  if (i < 0) return;
  let v: unknown = t.value;
  if (k !== 'name' && k !== 'group') {
    v = k === 'iacs' && !t.value.trim() ? 0 : parseDec(t.value);
    if (v === null || (v as number) < 0) { reject(t, T('mtNaN')); return; }
  }
  const next = E.normMatDef({ ...ST.ext.mats[i], [k]: v });
  if (!next) return;
  /* si es el que está puesto, la barra lo sigue: si no, al editarlo pasaría a «a medida» */
  const inUse = matInUse()?.id === id;
  if (inUse) { matUI.used = id; Object.assign(ST.mat, E.toMat(next, ST.mat)); }
  editExt(x => { x.mats[i] = next; }, { paint: !inUse });
  if (inUse) refreshMat();
}

function importList(): void {
  pickFile('.json', (text, name) => {
    let list: unknown;
    try {
      const o = JSON.parse(text) as { barcompMaterials?: unknown };
      list = Array.isArray(o) ? o : o.barcompMaterials;
    } catch (_) { list = null; }
    const inc = E.normMaterials(list);
    if (!inc.length) { alert(T('mtBadFile').replace('{f}', name)); return; }
    /* volver a importar la misma lista no la duplica */
    const sig = (m: E.MatDef): string => JSON.stringify({ ...m, id: '' });
    const have = new Set(ST.ext.mats.map(sig));
    editExt(x => { x.mats = E.normMaterials([...x.mats, ...inc.filter(m => !have.has(sig(m)))]); });
  }, (name, err) => alert(`${name}: ${err.message}`));
}

function goTab(tab: string): void {
  const before = ST.tab;
  ST.mode = 'model';
  ST.tab = tab;
  renderShell(); renderRight();
  if (before === 'bow') rebuildScene();
}

export function bindMaterial(): void {
  document.body.addEventListener('change', e => {
    const t = e.target as HTMLInputElement, d = t.dataset;
    if (d.mtm !== undefined) runEdit(() => onMatField(t, d.mtm as 'E' | 'yield' | 'rho'));
    else if (d.mtd !== undefined) runEdit(() => onOwnField(t, d.mtd!, d.k!));
    else if (d.mtst !== undefined) {
      runEdit(() => {
        const v = parseDec(t.value);
        if (v === null || v < 0) { reject(t, T('mtNaN')); return; }
        editExt(x => { x.stock = E.normStock({ ...x.stock, [d.mtst!]: v }); });
      });
    } else if (d.mtdt !== undefined) {
      const v = parseDec(t.value);
      if (v === null) reject(t, T('mtNaN'));
      else { matUI.dT = v; renderRight(); }
    }
  });

  /* el buscador filtra en sitio: repintar en cada letra quitaría el teclado */
  document.body.addEventListener('input', e => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.mtq === undefined) return;
    matUI.q = t.value;
    const table = document.querySelector<HTMLTableElement>('table.mtlib');
    if (!table) return;
    let shown = 0, head: HTMLElement | null = null;
    for (const tr of table.tBodies[0].rows) {
      if (tr.dataset.mtrow === undefined) { head = tr; head.hidden = true; continue; }
      tr.hidden = !matMatches(tr.dataset.mtrow);
      if (!tr.hidden) { shown++; if (head) head.hidden = false; }
    }
    const none = document.querySelector<HTMLElement>('[data-mtnone]');
    if (none) none.hidden = shown > 0;
  });

  document.body.addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>(
      '[data-mtuse],[data-mtdup],[data-mtdel],[data-mtsave],[data-mtexp],[data-mtimp],[data-mtgo],[data-mtpin]');
    if (!b) return;
    const d = b.dataset;
    if (d.mtgo !== undefined || d.mtpin !== undefined) goTab('mat');
    else if (d.mtuse !== undefined) {
      const m = E.findMat(d.mtuse, ST.ext.mats);
      if (m) runEdit(() => useMat(m));
    } else if (d.mtdup !== undefined) {
      const m = E.findMat(d.mtdup, ST.ext.mats);
      const own = m && addOwn({ ...m, name: `${m.name} (${T('mtCopy')})` });
      if (!own) return;
      editExt(x => { x.mats.push(own); });
      document.querySelector<HTMLInputElement>(`#panes input[data-mtd="${own.id}"][data-k="name"]`)?.focus();
    } else if (d.mtsave !== undefined) {
      const cur = matInUse();
      const own = addOwn({ group: 'other', ...(cur || {}), E: ST.mat.E, yield: ST.mat.yield, rho: ST.mat.rho,
                           name: cur ? `${cur.name} (${T('mtCopy')})` : T('mtNewName') });
      if (!own) return;
      matUI.used = own.id;
      editExt(x => { x.mats.push(own); });
      document.querySelector<HTMLInputElement>(`#panes input[data-mtd="${own.id}"][data-k="name"]`)?.focus();
    } else if (d.mtdel !== undefined) editExt(x => { x.mats = x.mats.filter(m => m.id !== d.mtdel); });
    else if (d.mtexp !== undefined) download('materiales.json', JSON.stringify({ barcompMaterials: ST.ext.mats }, null, 1));
    else importList();
  });
}
