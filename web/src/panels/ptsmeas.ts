/* =========================================================================
   MEDIR Y CORREGIR POR PUNTOS — la tercera mitad de la pestaña MEDICIÓN.
   Aquí se mueven los PI de una barra (Edición), o se teclean donde quedaron
   de verdad (Medido), y el motor (engine/ptfit.ts) devuelve la barra —avance,
   rodado y ángulo por doblez— que alcanza el objetivo. Este archivo solo pinta;
   lo tecleado vive en ptstate.ts (borrador de interfaz, sin pasos de deshacer).
   ========================================================================= */
import { T } from '../i18n.ts';
import { shopAxisLabel, shopShow, SHOP_ORDER } from '../i18n/axes.ts';
import * as E from '../engine.ts';
import type { Model } from '../types.ts';
import { ST } from '../state.ts';
import { ptUI, ptSync, ptResult, ptVariant, ptAllMeasured, ptFrameToTyped, ptEditTyped } from '../ptstate.ts';
import { pivotName, piName, isCoin } from '../pivotlabel.ts';
import { fx, esc, cls, sgn, eyebrowH } from './fmt.ts';
import type { I18nKey } from './fmt.ts';
import { safeColor } from '../safe.ts';

/* Nominal, edición Δ, objetivo y medida van en el marco de los puntos (taller o
   base girada), siempre con los ejes MOSTRADOS del taller y en orden X, Y, Z. */
const axL = (a: number): string => shopAxisLabel(a);
const ord = (): readonly number[] => SHOP_ORDER;
const axV = (a: number, v: number): number => shopShow(a, v);

/** Valor de un campo: vacío si no hay, 3 decimales como mucho. */
const val = (x: number | null | undefined): string =>
  x === null || x === undefined || !isFinite(x) ? '' : String(+x.toFixed(3));

/** Cuándo actuaron los límites de Compensar sobre la corrección medida, con
 *  nombres y topes. Vacío si no actuaron. Si el tope recortó algo, tono de
 *  aviso: lo que queda sin corregir es grande y hay que revisar la medida. */
function limitsNote(R: E.PtResult): string {
  if (!R.cut && !R.cutTail) return '';
  const c = ST.comp, D = E.COMP_DEFAULT;
  const maxA = c.maxStep ?? D.maxStep!, maxF = c.maxStepFeed ?? D.maxStepFeed!;
  let dead = 0;
  const items: string[] = [];
  const one = (nm: string, k: I18nKey, cut: E.PtCutKind | undefined, lim: number, u: string): void => {
    if (cut === 'dead') dead++;
    else if (cut === 'max') items.push(`${nm} ${T(k).toLowerCase()} ${lim}${u}`.trim());
  };
  (R.cut || []).forEach((x, i) => {
    one(`B${i + 1}`, 'ptAngle', x.angle, maxA, '°');
    one(`B${i + 1}`, 'ptRot', x.rot, maxA, '°');
    one(`B${i + 1}`, 'ptFeed', x.feed, maxF, ' mm');
  });
  one('', 'ptTail', R.cutTail, maxF, ' mm');
  const parts = [T('ptLimHead')];
  if (dead) parts.push(T('ptLimDead').replace('{n}', String(dead)));
  if (items.length) parts.push(T('ptLimMax').replace('{items}', items.join(', ')));
  parts.push(T('ptLimWhere'));
  return `<div class="hintline ${items.length ? 'v-warn' : ''}" role="status">${parts.join(' ')}${
    items.length ? ' ' + T('ptLimBig') : ''}</div>`;
}

export function ptPane(M: Model): string {
  const n = ptSync();
  const R = ptResult();
  const tol = M.tol.point;
  const v = ptVariant();
  const stat = (k: string, x: string, c = ''): string =>
    `<div class="stat"><div class="k">${k}</div><div class="v ${c}">${x}</div></div>`;
  /* campos de TEXTO, como en ángulos: con coma decimal un type=number devuelve '' */
  const inp = (attr: string, value: string, ph: string, label: string, c2: string): string =>
    `<input type="text" inputmode="decimal" class="ptin ${c2}" data-neg ${attr} data-po="${esc(value)}"
      value="${esc(value)}" placeholder="${esc(ph)}" aria-label="${esc(label)}">`;
  const lab = (nm: string, k: I18nKey, a: number): string =>
    T('ptAxisOf').replace('{p}', nm).replace('{a}', T(k) + ' ' + axL(a));

  const frame = ST.anchor !== 'pivot'          // 'best' y 'datums' ajustan, no fijan un PI
    ? T('ptFrameBest')
    : T('ptFrameHint').replace('{p}', `<b>${esc(pivotName())}</b>`);

  const opts = ST.variants.map(x =>
    `<option value="${esc(x.id)}" ${x.id === v.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
  const swatch = `<span class="ptsw" style="background:${safeColor(v.color)}" aria-hidden="true"></span>`;

  const rows = R.rows.map(r => {
    const nm = piName(r.i, n);
    const mraw = ptUI.meas[r.i];
    const ed = ptEditTyped(r.edit);
    return `<tr class="${isCoin(r.i, n) ? 'coin' : ''}">
      <td class="${r.i === 0 || r.i === n - 1 ? 'v-dim' : ''}">${nm}</td>
      ${ord().map(a => `<td class="v-dim ptnom">${fx(axV(a, ptFrameToTyped(r.nom)[a]), 2)}</td>`).join('')}
      ${ord().map(a => `<td>${inp(`data-pe="${r.i}:${a}"`, Math.abs(ed[a]) > 5e-7 ? val(axV(a, ed[a])) : '', '0',
        T('ptAxisOf').replace('{p}', nm).replace('{a}', 'Δ' + axL(a)), 'ed')}</td>`).join('')}
      ${ord().map(a => `<td>${inp(`data-pt="${r.i}:${a}"`, val(axV(a, ptFrameToTyped(r.target)[a])), '', lab(nm, 'ptTarget', a), 'tg')}</td>`).join('')}
      ${ord().map(a => `<td>${inp(`data-pm="${r.i}:${a}"`, mraw ? val(axV(a, mraw[a])) : '', fx(axV(a, ptFrameToTyped(r.nom)[a]), 2),
        lab(nm, 'ptMeasured', a), 'ms')}</td>`).join('')}
      <td class="${r.errN === null ? 'v-dim' : cls(r.errN, tol)}">${r.errN === null ? '—' : fx(r.errN, 2)}</td>
      <td class="${cls(r.resid, tol)}">${fx(r.resid, 2)}</td></tr>`;
  }).join('');

  /* el valor de la barra resultante y, debajo, su Δ contra el tablero: la misma
     celda de dos líneas que la tabla de ángulos. Cero se pinta atenuado. */
  const dcell = (x: number, d: number, cut?: E.PtCutKind): string => {
    const z = Math.abs(d) < 5e-4;
    /* una celda que los límites tocaron lo dice: ⊘ la ignoró por ruido, ⚠ la
       recortó al tope (con tono de aviso) */
    const mark = cut === 'max'
      ? ` <span class="v-warn" title="${esc(T('ptLimCellMax'))}" aria-label="${esc(T('ptLimCellMax'))}">⚠</span>`
      : cut === 'dead'
        ? ` <span class="v-dim" title="${esc(T('ptLimCellDead'))}" aria-label="${esc(T('ptLimCellDead'))}">⊘</span>` : '';
    return `<td class="angrc">${fx(x, 2)}<span class="corr ${z ? '' : 'v-warn'}">${z ? '·' : sgn(d, 2)}${mark}</span></td>`;
  };
  const brows = R.bends.map(b => {
    const hot = Math.abs(b.dFeed) >= 5e-4 || Math.abs(b.dRot) >= 5e-4 || Math.abs(b.dAngle) >= 5e-4;
    return `<tr class="${hot ? 'ptchg' : ''}"><td>B${b.i + 1}</td>
      ${dcell(b.res.feed, b.dFeed, R.cut?.[b.i]?.feed)}${dcell(b.res.rot, b.dRot, R.cut?.[b.i]?.rot)}${dcell(b.res.angle, b.dAngle, R.cut?.[b.i]?.angle)}</tr>`;
  }).join('');
  const tail = `<tr class="${Math.abs(R.dTail) >= 5e-4 ? 'ptchg' : ''}"><td>${T('ptTail')}</td>${dcell(R.model.tail, R.dTail, R.cutTail)}<td></td><td></td></tr>`;

  const name = ptUI.name || `${T('ptDefName')} ${ST.datasets.length + 1}`;
  const axHead = (): string => ord().map(a => `<th scope="col">${axL(a)}</th>`).join('');
  const hdr = (k: I18nKey, c: string): string => `<th scope="colgroup" colspan="3" class="ptg ${c}">${T(k)}</th>`;
  const blk = (n: number, k: I18nKey, body: string, ayuda: string = ''): string =>
    `<div class="grp angblk" data-blk="pt${n}">${ayuda
      ? eyebrowH('ptflow', `${n} · ${T(k)}`, ayuda) : `<div class="eyebrow">${n} · ${T(k)}</div>`}<div class="body">${body}</div></div>`;
  const datos = `
    <label class="tag" for="ptboard">${T('ptBoard')}</label>
    <div class="row"><select id="ptboard" class="grow" data-pbd="1">${opts}</select>${swatch}</div>
    <div class="hintline">${frame}</div>
    <div class="row mt6"><span class="tag">${T('ptAlign')}</span>
      <div class="seg grow" role="group" aria-label="${esc(T('ptAlign'))}">
        <button data-pa="pivot" class="${ptUI.align === 'pivot' ? 'on' : ''}" aria-pressed="${ptUI.align === 'pivot'}"
          title="${esc(T('ptAlignPivotTip'))}">${T('ptAlignPivot')}</button>
        <button data-pa="best" class="${ptUI.align === 'best' ? 'on' : ''}" aria-pressed="${ptUI.align === 'best'}"
          title="${esc(T('ptAlignBestTip'))}">${T('ptAlignBest')}</button></div></div>
    <div class="row mt6"><span class="tag">${T('ptDof')}</span>
      <div class="seg grow" role="group" aria-label="${esc(T('ptDof'))}">
        <button data-pdof="angles" class="${ptUI.dof === 'angles' ? 'on' : ''}" aria-pressed="${ptUI.dof === 'angles'}"
          title="${esc(T('ptDofAnglesTip'))}">${T('ptDofAngles')}</button>
        <button data-pdof="all" class="${ptUI.dof !== 'angles' ? 'on' : ''}" aria-pressed="${ptUI.dof !== 'angles'}"
          title="${esc(T('ptDofAllTip'))}">${T('ptDofAll')}</button></div></div>
    <label class="tag" for="ptgain">${T('ptGain')}</label>
    <div class="rangerow"><input type="range" id="ptgain" data-pg="1" min="0" max="1" step="0.05" value="${ptUI.gain}">
      <span class="val">${fx(ptUI.gain, 2)}</span></div>
    <label class="row"><input type="checkbox" data-psh="1" ${ptUI.show ? 'checked' : ''}> ${T('ptShow')}</label>
    <label class="row" title="${esc(T('ptLimOnTip'))}"><input type="checkbox" data-pli="1" ${ptUI.limits ? 'checked' : ''}> ${T('ptLimOn')}</label>
    <div class="tw mt6"><table class="pttab"><thead>
      <tr><th></th>${hdr('ptNominal', 'nom')}${hdr('ptEdit', 'ed')}${hdr('ptTarget', 'tg')}${hdr('ptMeasured', 'ms')}<th colspan="2"></th></tr>
      <tr><th scope="col">PI</th>${axHead()}${axHead()}${axHead()}${axHead()}
      <th scope="col" title="${esc(T('ptErrTip'))}">${T('ptErr')}</th>
      <th scope="col" title="${esc(T('ptResidTip'))}">${T('ptResid')}</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  const resultado = `${eyebrowH('ptreshint', T('ptResBar'), T('ptResHint'), 'style="padding-left:0"')}
    <div class="tw"><table class="angtab pttab"><thead><tr><th scope="col">${T('nBend')}</th>
      <th scope="col">${T('ptFeed')}</th><th scope="col">${T('ptRot')}</th><th scope="col">${T('ptAngle')}</th></tr></thead>
      <tbody>${brows}${tail}</tbody></table></div>
    ${R.changed && R.maxResid > tol ? `<div class="hintline v-warn">${T('ptUnreach')}</div>` : ''}
    ${limitsNote(R)}
    <div class="stats">
      ${stat(T('ptStatResid'), fx(R.maxResid, 3) + '<span class="u">mm</span>', R.changed ? cls(R.maxResid, tol) : '')}
      ${stat(T('ptStatErr'), (R.nMeas ? fx(R.maxErr, 3) : '—') + '<span class="u">mm</span>', R.nMeas ? cls(R.maxErr, tol) : '')}
      ${stat(T('ptStatEdit'), `${R.nEdit}<span class="u">/${n}</span>`)}
      ${stat(T('ptStatMeas'), `${R.nMeas}<span class="u">/${n}</span>`)}
    </div>`;
  const aplicar = `<div class="row"><button class="btn sm grow pri" data-a="ptapply" ${R.changed ? '' : 'disabled'}>${T('ptApply')}</button>
      <button class="btn sm grow" data-a="ptclredit" ${R.nEdit ? '' : 'disabled'}>${T('ptClrEdit')}</button>
      <button class="btn sm grow" data-a="ptclrmeas" ${R.nMeas ? '' : 'disabled'}>${T('ptClrMeas')}</button></div>
    ${ptUI.note ? `<div class="hintline v-ok" role="status">${esc(ptUI.note)}</div>` : ''}
    <label class="tag" for="ptname">${T('angName')}</label>
    <input type="text" id="ptname" class="angname" data-pnm="1" value="${esc(name)}" maxlength="80">
    <div class="row mt6"><button class="btn sm grow" data-a="ptmeas" ${ptAllMeasured() ? '' : 'disabled'}
      title="${esc(T('ptMeasTip'))}">${T('ptCreateMeas')}</button></div>`;
  return blk(1, 'angB1', datos, T('ptFlow')) + blk(2, 'angB2', resultado) + blk(3, 'angB3', aplicar);
}
