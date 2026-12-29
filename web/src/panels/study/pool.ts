/* LECTURAS SUELTAS — ángulos internos medidos sin saber de qué doblez son. Se
   pegan, se acomodan solas contra el diseño o a mano, y de ahí salen a una
   pieza medida. Lo guardado es `ST.ext.study.pool`. */
import * as E from '../../engine.ts';
import { T } from '../../i18n.ts';
import type { Model, Orientation } from '../../types.ts';
import type { Reading } from '../../engine.ts';
import { ST } from '../../state.ts';
import { bendName } from '../../studystate.ts';
import { angleDs } from '../angles.ts';
import { fx, esc, eyebrowH, sgn, oriTag } from '../fmt.ts';
import { designModel } from './levers.ts';

export const poUI: { text: string; filter: 'all' | 'T' | 'W'; note: string } =
  { text: '', filter: 'all', note: '' };

/** Internos de diseño, los dobleces que deja ver el filtro y el margen de duda. */
export function poContext(M: Model): { nom: number[]; ori: Orientation[]; allow: boolean[]; amb: number } {
  const ori = E.orientations(M);
  return { nom: E.internalAngles(designModel()), ori,
    allow: ori.map(o => poUI.filter === 'all' || o === poUI.filter),
    amb: Math.max(2 * M.tol.angle, 0.5) };
}

/** Otro doblez que encaja casi igual que el asignado, o null. */
export function poAlt(r: Reading, c: ReturnType<typeof poContext>): number | null {
  if (r.to === null) return null;
  const own = Math.abs(r.val - c.nom[r.to]);
  let best: number | null = null;
  c.nom.forEach((x, i) => {
    const d = Math.abs(r.val - x);
    if (i !== r.to && c.allow[i] && d <= own + c.amb && (best === null || d < Math.abs(r.val - c.nom[best]))) best = i;
  });
  return best;
}

export function panePool(M: Model): string {
  const n = M.bends.length;
  const pool = ST.ext.study.pool;
  const c = poContext(M);
  const free = pool.filter(r => r.to === null || r.to >= n);
  const used = pool.length - free.length;
  const opts = (cur: number | null): string => `<option value="-1">${T('poNone')}</option>`
    + c.nom.map((v, i) => `<option value="${i}" ${i === cur ? 'selected' : ''}>${esc(bendName(i))} (${fx(v, 2)}°)</option>`).join('');
  const handle = (r: Reading): string =>
    `<button type="button" class="odh" data-pod="${r.id}" tabindex="-1" aria-label="${esc(T('poDrag').replace('{n}', r.name || fx(r.val, 2)))}"><span aria-hidden="true">⠿</span></button>`;
  const val = (r: Reading): string =>
    `<input type="text" inputmode="decimal" class="poval" data-pov="${r.id}" value="${+r.val.toFixed(3)}" aria-label="${esc(T('poVal'))}">`;
  const name = (r: Reading): string =>
    `<input type="text" class="ponm" data-pon="${r.id}" value="${esc(r.name)}" maxlength="40" placeholder="${esc(T('poName'))}" aria-label="${esc(T('poName'))}">`;
  const sel = (r: Reading): string =>
    `<select data-posel="${r.id}" aria-label="${esc(T('poTo'))}">${opts(r.to)}</select>`;
  const del = (r: Reading): string =>
    `<button type="button" class="btn sm" data-podel="${r.id}" aria-label="${esc(T('poDel'))}">×</button>`;
  const freeRows = free.map(r => `<li class="porow">${handle(r)}${name(r)}${val(r)}${sel(r)}${del(r)}</li>`).join('');
  const rows = M.bends.map((_, i) => {
    if (!c.allow[i]) return '';
    const r = pool.find(x => x.to === i);
    const alt = r ? poAlt(r, c) : null;
    return `<tr data-pot="${i}"><td>${esc(bendName(i))} ${oriTag(c.ori[i], M.section.kind === 'round')}<span class="pod">${fx(c.nom[i], 2)}°</span></td>
      <td>${r ? `<div class="pochip">${handle(r)}${val(r)}${sel(r)}</div>${r.name ? `<span class="pod">${esc(r.name)}</span>` : ''}` : `<span class="v-dim">${T('poEmpty')}</span>`}</td>
      <td>${r ? `${sgn(r.val - c.nom[i], 2)}°${alt === null ? '' : `<span class="pod v-warn">${
        T('poDoubt').replace('{b}', esc(bendName(alt))).replace('{d}', sgn(r.val - c.nom[alt], 2))}</span>`}` : ''}</td>
      </tr>`;
  }).join('');
  const seg = (['all', 'T', 'W'] as const).map(k =>
    `<button type="button" class="btn sm ${poUI.filter === k ? 'pri' : ''}" data-pofil="${k}" aria-pressed="${poUI.filter === k}">${
      T(k === 'all' ? 'poAll' : k === 'T' ? 'poFlat' : 'poEdge')}</button>`).join('');
  const ds = angleDs();
  const canRep = !!ds && ds.model.bends.length === n;
  return `<div class="pane on"><div class="grp">${eyebrowH('pohelp', T('poTitle'), T('poHelp'))}<div class="body">
    <textarea class="potext" data-potext="1" rows="3" placeholder="${esc(T('poPaste'))}" aria-label="${esc(T('poPaste'))}">${esc(poUI.text)}</textarea>
    <div class="row mt6"><button type="button" class="btn sm pri" data-poadd="1">${T('poAdd')}</button>
      <button type="button" class="btn sm" data-poauto="1" ${free.length ? '' : 'disabled'}>${T('poAuto')}</button>
      <button type="button" class="btn sm" data-pofree="1" ${used ? '' : 'disabled'}>${T('poRelease')}</button>
      <button type="button" class="btn sm" data-poclear="1" ${pool.length ? '' : 'disabled'}>${T('poClear')}</button></div>
    ${poUI.note ? `<div class="hintline v-ok" role="status">${esc(poUI.note)}</div>` : ''}
    ${pool.length ? '' : `<div class="hintline">${T('poEmptyAll')}</div>`}
    <div class="row mt6 posel" role="group" aria-label="${esc(T('poFilter'))}">${seg}</div>
    <div class="eyebrow pob">${T('poFree')}<span class="n">${free.length}</span></div>
    <ul class="polist" data-pot="-1">${freeRows || `<li class="hintline">${T(pool.length ? 'poAllUsed' : 'poNoFree')}</li>`}</ul>
    <div class="eyebrow pob">${T('poUsed')}<span class="n">${used}/${n}</span></div>
    <div class="tw"><table class="potab"><thead><tr><th scope="col">${T('lvColBend')}</th><th scope="col">${T('poReading')}</th>
      <th scope="col">${T('poDiff')}</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="row mt6"><button type="button" class="btn sm grow" data-poto="ds" ${used ? '' : 'disabled'}>${T('poToPiece')}</button>
      <button type="button" class="btn sm grow" data-poto="rep" ${used && canRep ? '' : 'disabled'}>${T('poToRep')}</button></div>
    ${!used ? `<div class="hintline">${T('poNeed')}</div>`
      : canRep ? `<div class="hintline">${T('poRepOf').replace('{n}', esc(ds!.name))}</div>` : `<div class="hintline">${T('poNoRep')}</div>`}
  </div></div></div>`;
}
