/* =========================================================================
   PESTAÑA MEDICIÓN (lateral derecho) — estadísticas del dataset activo, la
   tabla de desviación por doblez y el resorte medido. El simulador de proceso
   (deslizadores y «Generar pieza inventada») ya no vive aquí: está en el cajón
   Archivo › Datos inventados, el único sitio con datos que no son medidas.
   ========================================================================= */
import * as E from '../engine.ts';
import { T } from '../i18n.ts';
import type { Model, Deviations } from '../types.ts';
import { ST, activeDataset, measuredSpringback, simCount, devOf, hasBowCmp, cmpBowOn,
         sbFromPieces, SBFIT_MIN_N, SBFIT_MIN_DEG } from '../state.ts';
import { pivotName } from '../pivotlabel.ts';
import { fx, esc, cls, oriTag, sgn, srcTag, eyebrowH, nfield } from './fmt.ts';
import { angUI, angPane } from './angles.ts';
import { ptPane } from './ptsmeas.ts';
import type { I18nKey } from './fmt.ts';

/* --- pestaña MEDICIÓN --------------------------------------------------- */
export function paneMeas(M: Model): string {
  const D = activeDataset(), ori = E.orientations(M);
  const redonda = M.section.kind === 'round';
  /* lo que SE MIRA de la pieza activa: contra el diseño recto o, si se eligió
     y tiene pandeo ligado, contra el diseño con pandeo. Ver `devOf()`. */
  const DV = (D ? devOf(D) : null) as Deviations;
  /* Con dos piezas o más, la dispersión por doblez es lo que dice si un doblez
     está sistemáticamente fuera o solo tuvo mala puntería. Con una sola pieza
     la columna no existe: no hay nada que dispersar. */
  const vis = ST.datasets.filter(d => d.visible);
  const lote = vis.length > 1;
  const st = lote ? E.bendStats(vis.map(d => d.model.bends)) : [];
  /* EL RESORTE MEDIDO. sbW/sbT son dos deslizadores de «Datos inventados»
     (Archivo): alimentan las piezas inventadas y la predicción corregida del 3D.
     Con piezas medidas se pueden estimar. Se enseña con dispersión y con n,
     porque un número solo no dice si vale. */
  const sb = measuredSpringback();
  const sbSim = simCount();
  const sbLine = (k: 'W' | 'T', lab: string): string => {
    const f = sb ? sb[k] : null;
    if (!f || !f.stat.n) return `<div class="sbrow"><span class="k">${lab}</span><span class="v-dim">—</span></div>`;
    /* |r| alto = el resorte cambia con el ángulo comandado, y entonces una
       constante única no describe el proceso por bien medida que esté.
       Pero SOLO si la recta se puede creer: el umbral de 0.6 sobre tres puntos
       lo dispara una muestra de puro ruido una de cada tres veces, y un aviso
       que salta sin motivo se deja de mirar. `trend` es la puerta (M4). */
    const dep = f.trend === 'ok' && Math.abs(f.r) > .6;
    /* Y cuando no se puede creer, se dice QUÉ FALTA en vez de callarse: la
       diferencia entre «no hay dependencia» y «no se puede saber todavía» es
       la que decide si alguien va a doblar cinco cupones más. */
    const falta = f.trend === 'few'
      ? { txt: T('sbFew'), tip: T('sbFewTip').replace('%n', String(E.SB_MIN_N)) }
      : f.trend === 'flat'
        ? { txt: T('sbFlat'), tip: T('sbFlatTip')
            .replace('%p', String(E.SB_MIN_PER_SIDE))
            .replace('%s', String(E.SB_MIN_SPAN_DEG)) }
        : null;
    return `<div class="sbrow"><span class="k">${lab}</span>
      <span class="v">${fx(f.stat.med, 2)}<span class="u">%</span></span>
      <span class="pm" title="${T('sbSpreadTip')}">±${fx(f.stat.sigma, 2)}</span>
      <span class="n">n=${f.stat.n}</span>
      ${dep ? `<span class="warn" title="${T('sbTrendTip')}">${T('sbTrend')
        .replace('%s', fx(f.slope, 3)).replace('%r', fx(f.r, 2))}</span>` : ''}
      ${falta ? `<span class="n" title="${esc(falta.tip)}">${falta.txt}</span>` : ''}</div>`;
  };
  const sbBlock = `<div class="grp">${eyebrowH('sbnote', T('sbMeas'), T('sbNote'))}<div class="body">
    ${redonda ? sbLine('T', T('sbOne')) : sbLine('W', T('sbW')) + sbLine('T', T('sbT'))}
    <div class="row mt6"><button class="btn sm grow" data-a="usesb"
      ${sb && (sb.W.stat.n || sb.T.stat.n) ? '' : 'disabled'}>${T('sbUse')}</button></div>
    ${sbSim ? `<div class="hintline v-warn">${T('sbCircular').replace('%n', String(sbSim))}</div>` : ''}
  </div></div>`;
  /* LA RECUPERACIÓN ESTIMADA: lo que dice la teoría, junto a lo medido. Es una
     ESTIMACIÓN y no toca el tablero; ver engine/springest.ts. */
  const sbEstBlock = (): string => {
    const fac = ST.mat.sbFac ?? 1;
    const rows = E.springEstimate(M, ST.mat, fac);
    const pieces = sbFromPieces();
    const capped = E.springEstimate(M, ST.mat, 1).some(r => r.sb * fac > 100);
    const wide = rows.some(r => r.sb > 4);
    const prov = ST.mat.E === E.MAT_DEFAULT.E && ST.mat.yield === E.MAT_DEFAULT.yield;
    const [lo, hi] = E.SBFAC_RANGE;
    const why = pieces.why === 'few'
      ? T('sbEstFitFew').replace('{n}', String(pieces.n)).replace('{m}', String(SBFIT_MIN_N))
          .replace('{d}', String(SBFIT_MIN_DEG))
      : pieces.why === 'neg' ? T('sbEstFitNeg').replace('{v}', fx(pieces.med, 2))
      : pieces.why === 'range' ? T('sbEstFitRange').replace('{v}', fx(pieces.med, 2))
          .replace('{lo}', String(lo)).replace('{hi}', String(hi))
      : T('sbEstFitOk').replace('{v}', fx(pieces.med, 2)).replace('{s}', fx(pieces.sigma, 2))
          .replace('{n}', String(pieces.n));
    return `<div class="grp">${eyebrowH('sbest', T('sbEst'), T('sbEstNote'))}<div class="body">
    <div class="tw"><table><thead><tr><th scope="col">${T('nBend')}</th><th scope="col">${T('ori')}</th>
      <th scope="col">${T('sbEstEst')} <span class="u">(%)</span></th>
      <th scope="col">${T('sbEstDeg')} <span class="u">(°)</span></th>
      <th scope="col">${T('sbEstMeas')} <span class="u">(%)</span></th></tr></thead><tbody>
      ${rows.map(r => {
        const m = pieces.perBend[r.i];
        return `<tr><td>B${r.i + 1}</td><td>${oriTag(r.ori, redonda)}</td>
          <td>${fx(r.sb, 2)}</td><td>${fx(r.deg, 2)}</td>
          <td class="${m ? '' : 'v-dim'}">${m ? fx(m.med, 2) : '—'}</td></tr>`;
      }).join('')}</tbody></table></div>
    <div class="hintline">${T('sbEstMat').replace('{E}', String(ST.mat.E)).replace('{y}', String(ST.mat.yield))}
      ${prov ? `<span class="v-warn">· ${T('sbEstProv')}</span>` : ''}
      <button class="btn sm" data-a="sbgopins" title="${esc(T('sbEstGoTip'))}">${T('sbEstGo')}</button></div>
    <div class="fgrid mt6"><label title="${esc(T('sbEstFacTip'))}">${T('sbEstFac')}</label>
      ${nfield('.05', `data-sbf="1" min="${lo}" max="${hi}" title="${esc(T('sbEstFacTip'))}"`, fac)}</div>
    <div class="row mt6">
      <button class="btn sm grow" data-a="sbfit" ${pieces.fac === null ? 'disabled' : ''}>${T('sbEstFit')}</button>
      <button class="btn sm grow" data-a="usesbest" title="${esc(T('sbEstUseTip'))}">${T('sbEstUse')}</button></div>
    <div class="hintline ${pieces.why ? 'v-dim' : ''}">${why}</div>
    ${capped ? `<div class="hintline v-warn">${T('sbEstCap')}</div>` : ''}
    ${wide ? `<div class="hintline">${T('sbEstWide')}</div>` : ''}
  </div></div>`;
  };
  /* EL MÉTODO DE MEDIDA. La nube/CSV es lo de siempre; «Por ángulos» es la
     pieza que se midió con goniómetro y solo tiene un número por doblez. El
     selector sale de una lista (`E.MEAS_METHODS`) para que el siguiente método
     no toque este archivo más que en una rama. */
  /* «Comparar contra»: solo existe si alguna pieza tiene pandeo ligado y activo.
     Gobierna a la vez la tabla de Medir y los colores y vectores de la escena;
     la compensación y el tablero van SIEMPRE contra el diseño recto. */
  const cmpOn = ST.view.cmp === 'bow';
  const cmpRow = hasBowCmp() ? `<div class="row mt6"><span class="tag" title="${esc(T('cmpTip'))}">${T('cmpVs')}</span>
    <div class="seg grow" role="group" aria-label="${esc(T('cmpVs'))}">
      <button data-cmp="design" class="${cmpOn ? '' : 'on'}" aria-pressed="${!cmpOn}">${T('cmpDesign')}</button>
      <button data-cmp="bow" class="${cmpOn ? 'on' : ''}" aria-pressed="${cmpOn}">${T('cmpBow')}</button></div></div>
    <div class="hintline">${T(cmpOn ? 'cmpNowBow' : 'cmpNowDesign')}</div>` : '';
  const selector = `<div class="grp"><div class="body"><div class="row"><span class="tag">${T('mmMethod')}</span>
    <div class="seg grow" role="group" aria-label="${esc(T('mmMethod'))}">${E.MEAS_METHODS.map(m =>
      `<button data-mm="${m.id}" class="${angUI.method === m.id ? 'on' : ''}"
        aria-pressed="${angUI.method === m.id}">${T(m.label as I18nKey)}</button>`).join('')}</div></div>${cmpRow}</div></div>`;
  if (angUI.method === 'angles') return `<div class="pane on">${selector}${angPane(M)}</div>`;
  if (angUI.method === 'points') return `<div class="pane on">${selector}${ptPane(M)}</div>`;
  /* primero lo que se mira mientras se edita la tabla; el resorte medido, que
     se consulta de vez en cuando, va al final del lateral. */
  return `<div class="pane on">
  ${selector}${!D ? `<div class="grp"><div class="body"><div class="emptynote">${T('dNone')}</div></div></div>` : `
  <div class="grp"><div class="eyebrow">${esc(D.name)} ${srcTag(D.src)}${D.devBow
    ? ` <span class="tag">${T('cmpVs')}: ${T(cmpBowOn(D) ? 'cmpBow' : 'cmpDesign')}</span>` : ''}</div><div class="body">
    <div class="stats">
      <div class="stat"><div class="k">${T('statMaxA')}</div><div class="v ${cls(DV.maxA, M.tol.angle)}">${fx(DV.maxA, 3)}<span class="u">°</span></div></div>
      <div class="stat"><div class="k">${T('statRms')}</div><div class="v">${fx(DV.rms, 3)}<span class="u">°</span></div></div>
      <div class="stat"><div class="k">${T('statTip')}</div><div class="v ${cls(DV.tip, M.tol.point)}">${fx(DV.tip, 2)}<span class="u">mm</span></div></div>
      <div class="stat"><div class="k">${T('statOut')}</div><div class="v ${DV.out ? 'v-bad' : 'v-ok'}">${DV.out}<span class="u">/${M.bends.length}</span></div></div></div>
    <div class="row mt6"><span class="tag">${T('stDatum')}</span>
      <div class="seg"><button data-dm="pivot" class="${ST.datum !== 'best' ? 'on' : ''}">${T('dPivot').replace('{p}', pivotName())}</button>
      <button data-dm="best" class="${ST.datum === 'best' ? 'on' : ''}">${T('dBest')}</button></div></div>
    <div class="eyebrow" style="padding-left:0">${T('deltas')}</div>
    <div class="tw"><table><thead><tr><th scope="col">${T('nBend')}</th><th scope="col">${T('ori')}</th><th scope="col" title="${esc(T('angDevTip'))}">${T('dA')}</th>
      ${lote ? `<th scope="col" title="${T('spreadTip')}">${T('spread')}</th>` : ''}
      <th scope="col">${T('dR')}</th><th scope="col">${T('dF')}</th><th scope="col">${T('dP')}</th></tr></thead><tbody>
      ${M.bends.slice(0, DV.angle.length).map((b, i) => `<tr class="clk ${i === ST.sel ? 'sel' : ''}" data-r="${i}"
        tabindex="0" aria-label="${T('devRowTip').replace('{b}', 'B' + (i + 1))}"
        ${i === ST.sel ? 'aria-current="true"' : ''}><td>B${i + 1}</td>
        <td>${oriTag(ori[i], redonda)}</td>
        <td class="${cls(DV.angle[i], M.tol.angle)}">${sgn(DV.angle[i], 3)}</td>
        ${lote ? `<td class="v-dim">${st[i] ? '±' + fx(st[i].angle.sigma, 3) : '—'}</td>` : ''}
        <td class="${cls(DV.rot[i], M.tol.rot)}">${sgn(DV.rot[i], 3)}</td>
        <td class="${cls(DV.feed[i], M.tol.feed)}">${sgn(DV.feed[i], 2)}</td>
        <td class="${cls(DV.point[i + 1], M.tol.point)}">${fx(DV.point[i + 1], 2)}</td></tr>`).join('')}
    </tbody></table></div>
  </div></div>`}${sbBlock}${sbEstBlock()}</div>`;
}
