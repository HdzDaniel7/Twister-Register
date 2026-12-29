/* =========================================================================
   PESTAÑA «COMPARAR» — la misma pieza bajo dos juegos de condiciones (pandeo,
   carga, pines): qué ángulo interno aparente tiene cada doblez en A y en B y
   cuánto se mueve cada PI en el taller.

   Solo lee: el borrador vive en condstate.ts (no en ST), las dos formas las da
   `formUnder()` sin tocar ST y la pestaña no escribe nada en el modelo, la
   escena ni el tablero. Ver engine/condcmp.ts para la cuenta y el signo.

   Si la carga o los pines no llegaron a una solución defendible, la columna lo
   dice con los mismos avisos de siempre y las cifras NO se enseñan: un número
   de una pieza que no cierra no es un resultado.
   ========================================================================= */
import * as E from '../engine.ts';
import { T } from '../i18n.ts';
import { shopAxisLabel, shopShow, SHOP_ORDER } from '../i18n/axes.ts';
import type { Model } from '../types.ts';
import { ST, placeMatrix } from '../state.ts';
import type { CondForm, CondSet } from '../state.ts';
import { condUI, condAvail, condEff, condForms, condSeed } from '../condstate.ts';
import { piName } from '../pivotlabel.ts';
import { fx, esc, cls, sgn, eyebrowH } from './fmt.ts';
import type { I18nKey } from './fmt.ts';

type Col = 'A' | 'B';

/** Los avisos que `Settled` ya sabe dar para una forma bajo `c`, y si por ellos
 *  las cifras no se pueden defender. */
function trouble(f: CondForm, c: CondSet): { warns: string[]; bad: boolean } {
  const R = f.held;
  const warns: string[] = [];
  let bad = false;
  if (!R) return { warns, bad };
  if (c.load) {
    if (R.noMat) warns.push(T('loadNoMat'));
    else if (R.noDof) warns.push(T('loadNoDof'));
    else if (R.weight > 0) {
      if (!R.ok) { warns.push(T('loadStuckWarn').replace('{n}', String(R.iters))); bad = true; }
      else if (ST.load.hold === 'free' && R.unstable) { warns.push(T('loadUnstable')); bad = true; }
      else if (ST.load.hold !== 'free' && R.root > 0.5 * R.weight) warns.push(T('loadHang'));
    }
  } else if (c.pins) {
    const abiertos = R.res.filter(x => Math.abs(x) > ST.restraint.tol).length;
    if (abiertos) { warns.push(T('pinOpen').replace('{n}', String(abiertos))); bad = true; }
  }
  return { warns, bad };
}

export function paneCond2(M: Model): string {
  condSeed();
  const av = condAvail();
  const { a, b } = condForms();
  const effA = condEff(condUI.A), effB = condEff(condUI.B);
  const tA = trouble(a, effA), tB = trouble(b, effB);
  const bad = tA.bad || tB.bad;
  const same = effA.bow === effB.bow && effA.load === effB.load && effA.pins === effB.pins;

  const pis = (f: CondForm): ReturnType<typeof E.fk>['pis'] =>
    E.applyMat(placeMatrix().multiply(f.A), E.fk(f.model).pis);
  const C = bad ? null : E.condCompare(pis(a), pis(b));
  const n = M.bends.length;
  const tolA = M.tol.angle, tolP = M.tol.point;

  const sw = (col: Col, k: keyof CondSet, lab: I18nKey, ok: boolean, why: string): string => {
    const on = (col === 'A' ? effA : effB)[k];
    return `<button type="button" class="cd tog ${on ? 'on' : 'off'}" data-cx="${col}.${k}"
      aria-pressed="${on}" ${ok ? '' : 'disabled'} title="${esc(ok ? T(lab) : why)}">
      <span class="cdk" aria-hidden="true">${on ? '●' : '○'}</span><span class="cdl">${T(lab)}</span></button>`;
  };
  const colHtml = (col: Col): string => `<div class="cxcol"><div class="eyebrow">${
    T(col === 'A' ? 'cxCondA' : 'cxCondB')}</div><div class="row">
    ${sw(col, 'bow', 'cdBow', av.bow, T('cxNoBow'))}${sw(col, 'load', 'cdLoad', true, '')}${
      sw(col, 'pins', 'cdPins', av.pins, T('cxNoPins'))}</div></div>`;
  /* el motivo de un conmutador apagado se ve, no solo en el título: en el
     teléfono no hay «hover» */
  const reasons = [!av.bow ? T('cxNoBow') : '', !av.pins ? T('cxNoPins') : '']
    .filter(Boolean).map(r => `<div class="hintline v-dim">${esc(r)}</div>`).join('');

  const warn = (col: Col, w: string): string =>
    `<div role="alert" class="warnbox mt6">${T('cxWarnOf').replace('{c}', T(col === 'A' ? 'cxCondA' : 'cxCondB')).replace('{w}', w)}</div>`;
  const warns = tA.warns.map(w => warn('A', w)).join('') + tB.warns.map(w => warn('B', w)).join('')
    + (bad ? `<div role="alert" class="warnbox mt6">${T('cxBad').replace('{c}',
        [tA.bad ? T('cxCondA') : '', tB.bad ? T('cxCondB') : ''].filter(Boolean).join(' + '))}</div>` : '');

  const stat = (k: string, v: string, c = ''): string =>
    `<div class="stat"><div class="k">${k}</div><div class="v ${c}">${v}</div></div>`;
  let stats = '', sentence = '', rows = '', tip = '';
  if (C) {
    const mv = C.maxMove, ang = C.maxAng;
    stats = `<div class="stats">
      ${stat(T('cxStatMove'), `${fx(mv.mm, 2)}<span class="u">mm · ${piName(mv.at, n + 2)}</span>`, cls(mv.mm, tolP))}
      ${stat(T('cxStatAng'), ang.at < 0 ? '—' : `${sgn(ang.deg, 2)}<span class="u">° · B${ang.at + 1}</span>`,
             ang.at < 0 ? '' : cls(ang.deg, tolA))}</div>`;
    if (!same) {
      sentence = ang.at < 0 || Math.abs(ang.deg) < 0.005
        ? T('cxSumNoAng').replace('{d}', fx(C.tipDist, 1))
        : T('cxSum').replace('{d}', fx(C.tipDist, 1)).replace('{b}', `B${ang.at + 1}`)
            .replace('{v}', sgn(ang.deg, 2)).replace('{s}', T(ang.deg > 0 ? 'cxOpen' : 'cxClosed'));
    }
    rows = C.rows.map(r => `<tr class="${r.i === ST.sel ? 'sel' : ''}"><td>B${r.i + 1}</td>
      <td>${fx(r.intA, 2)}</td><td>${fx(r.intB, 2)}</td>
      <td class="${r.dInt === null ? 'v-dim' : cls(r.dInt, tolA)}">${r.dInt === null ? '—' : sgn(r.dInt, 2)}</td>
      <td class="${cls(r.move, tolP)}">${fx(r.move, 2)}</td></tr>`).join('');
    const d = [C.tip.x, C.tip.y, C.tip.z];
    tip = `<tr class="cxtip"><td>${T('cxTip')}</td><td colspan="3">${SHOP_ORDER.map(ax =>
      `Δ${shopAxisLabel(ax)} ${sgn(shopShow(ax, d[ax]), 2)}`).join(' · ')}</td>
      <td class="${cls(C.tipDist, tolP)}">${fx(C.tipDist, 2)}</td></tr>`;
  } else {
    rows = Array.from({ length: n }, (_, i) =>
      `<tr><td>B${i + 1}</td><td colspan="4" class="v-dim">—</td></tr>`).join('');
  }

  return `<div class="pane on"><div class="grp">
    ${eyebrowH('cxhelp', T('cond2'), T('cxHelp'))}<div class="body">
    <div class="cxcols">${colHtml('A')}${colHtml('B')}</div>
    ${reasons}
    <div class="row mt6">
      <button class="btn sm grow" data-a="cxnow">${T('cxNow')}</button>
      <button class="btn sm grow" data-a="cxswap">${T('cxSwap')}</button></div>
    ${warns}
    ${same ? `<div class="hintline">${T('cxSame')}</div>` : ''}
    ${stats}
    ${sentence ? `<div class="hintline" role="status">${sentence}</div>` : ''}
    <div class="tw"><table class="cxtab"><thead><tr><th scope="col">${T('nBend')}</th>
      <th scope="col">${T('cxIntA')} <span class="u">(°)</span></th>
      <th scope="col">${T('cxIntB')} <span class="u">(°)</span></th>
      <th scope="col" title="${esc(T('cxDeltaTip'))}">${T('cxDelta')} <span class="u">(°)</span></th>
      <th scope="col" title="${esc(T('cxMoveTip'))}">${T('cxMove')} <span class="u">(mm)</span></th></tr></thead>
      <tbody>${rows}${tip}</tbody></table></div>
  </div></div></div>`;
}
