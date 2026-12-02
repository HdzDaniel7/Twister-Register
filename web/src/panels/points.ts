/* =========================================================================
   PESTAÑA PUNTOS — la tabla de PI editables con su desplazamiento respecto al
   modelo de referencia, y los puntos de referencia (marcas) con la distancia
   al PI más cercano.
   ========================================================================= */
import { Vector3 } from 'three';
import * as E from '../engine.ts';
import { T } from '../i18n.ts';
import { axisLabelFor, frameShow, axisOrder } from '../i18n/axes.ts';
import type { Model } from '../types.ts';
import { ST, pivotK, refModel, marksPis, shownModel } from '../state.ts';
import { piName, coinBtn, isCoin } from '../pivotlabel.ts';
import { fx, esc, cls, nfield } from './fmt.ts';

/* --- pestaña PUNTOS ----------------------------------------------------- */
export function panePoints(M: Model): string {
  const ref = refModel();
  const P = E.fk(M).pis;
  let sh: number[] = [];
  /* Las coordenadas de la tabla son el DISEÑO y se teclean, así que se quedan
     libres; el desplazamiento no: dice cuánto se separa la barra que se muestra
     de la referencia en su misma forma, igual que la tarjeta de cada modelo. */
  try { sh = E.piShift(shownModel(), ref, ST.anchor, pivotK(), ST.datums); } catch { sh = []; }
  const n = P.length;
  /* si el punto de coincidencia cae en la mitad final, piShift() alinea las
     listas POR EL FINAL, así que el desplazamiento del PI i vive desplazado. */
  const off = E.alignsFromEnd(ref, ST.anchor, pivotK()) ? n - sh.length : 0;
  const rows = P.map((p, i) => {
    const j = i - off;
    const dv = (j >= 0 && j < sh.length) ? sh[j] : 0;
    const nm = piName(i, n);
    return `<tr class="clk ${i - 1 === ST.sel ? 'sel' : ''} ${isCoin(i, n) ? 'coin' : ''}" data-r="${i - 1}">
      <td class="${i === 0 || i === n - 1 ? 'v-dim' : ''}">${coinBtn(i, n)}${nm}</td>
      ${['x', 'y', 'z'].map(k =>
        `<td>${nfield('.1', `data-p="${i}" data-k="${k}"`, p[k as 'x' | 'y' | 'z'])}</td>`).join('')}
      <td class="${dv > .01 ? 'dv' : 'v-dim'}">${fx(dv, 2)}</td></tr>`;
  }).join('');
  return `<div class="pane on"><div class="grp">
    <div class="eyebrow">${T('points')}<span class="n">${n}</span></div><div class="body">
    <div class="tw"><table><thead><tr><th scope="col">PI</th><th scope="col">${axisLabelFor('piece', 0)}</th><th scope="col">${axisLabelFor('piece', 1)}</th>
      <th scope="col">${axisLabelFor('piece', 2)}</th><th scope="col" title="${esc(T('dTipTip'))}">${T('dTip')}</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="row mt6"><button class="btn sm" data-a="insp">${T('insPt')}</button>
      <button class="btn sm" data-a="delp">${T('delPt')}</button>
      <span class="grow"></span><button class="btn sm" data-a="expts">CSV ↓</button></div>
    <div class="hintline">${T('ptNote')}</div>
  </div></div>
  ${paneMarks(M)}</div>`;
}

/* --- puntos de referencia (dentro de la pestaña PUNTOS) ----------------- */
export function paneMarks(M: Model): string {
  /* Contra la barra CONTRA LA QUE SE MIDE. Una cota es una distancia a la pieza
     que está en la mesa, así que con el amarre puesto tiene que medirse contra
     la forma sujeta: mientras miró siempre la libre, poner los pines dejaba las
     cotas contestando sobre una pieza que ya no estaba ahí. La lista sale de
     `marksPis()`, la misma que dibuja la capa de cotas en el 3D. */
  const P = marksPis();
  /* las cotas viven en el marco que diga el selector: taller (con su signo) o pieza */
  const fr = ST.marksFrame;
  const rows = ST.marks.map(mk => {
    const q = new Vector3(mk.x, mk.y, mk.z);
    const near = E.nearestPoint(P, q);
    const nm = near.i < 0 ? '—'
      : (near.i === 0 ? 'P0' : (near.i === P.length - 1 ? 'PE' : 'PI' + near.i));
    return `<tr>
      <td><input type="checkbox" data-mv="${mk.id}" ${mk.visible ? 'checked' : ''}>
        <input type="color" class="sw" data-mkc="${mk.id}" value="${mk.color}"></td>
      <td><input type="text" data-mk="${mk.id}" data-k="name" value="${esc(mk.name)}" style="min-width:70px"></td>
      ${axisOrder(fr).map(i => ['x', 'y', 'z'][i]).map((k, j) => { const i = axisOrder(fr)[j];
        return `<td>${nfield('1', `data-mk="${mk.id}" data-k="${k}"`, frameShow(fr, i, mk[k as 'x' | 'y' | 'z']))}</td>`; }).join('')}
      <td class="v-dim">${nm}</td>
      <td class="${cls(near.d, M.tol.point)}">${fx(near.d, 2)}</td>
      <td><button class="xbtn" data-mx="${mk.id}" title="${T('del')}">✕</button></td></tr>`;
  }).join('');
  return `<div class="grp">
    <div class="eyebrow">${T('marks')}<span class="n">${ST.marks.length}</span></div><div class="body">
    ${ST.marks.length ? `<div class="tw"><table class="marks"><thead><tr>
      <th scope="col"></th><th scope="col">${T('name')}</th>${axisOrder(fr).map(i => `<th scope="col">${axisLabelFor(fr, i)}</th>`).join('')}
      <th scope="col">${T('nearPi')}</th><th scope="col">${T('distPi')}</th><th scope="col"></th></tr></thead>
      <tbody>${rows}</tbody></table></div>` : ''}
    <div class="row mt6"><button class="btn sm grow" data-a="addmark">${T('addMark')}</button>
</div>
    <div class="hintline">${T('markNote')}</div>
  </div></div>`;
}
