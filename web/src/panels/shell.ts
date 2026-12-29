/* =========================================================================
   ARMAZÓN — cabecera con acciones globales, tema e idioma, la barra del
   viewport (vistas, exageración, modo de color), la leyenda y las pestañas
   de abajo. Todo lo que envuelve el resto de paneles.
   ========================================================================= */
import { T, LANG, LANGS } from '../i18n.ts';
import { ST, V, REF } from '../state.ts';
import { $, MODES, TAB_GROUPS, SUB_LABEL, normTab, fx, esc } from './fmt.ts';
import type { I18nKey } from './fmt.ts';
import type { Mode } from '../types.ts';
import { renderConditions } from './conditions.ts';

/* CABECERA: Modelar, Medir, Compensar y el botón Reporte, por ese orden. En
   escritorio se ven los cuatro. En el TELÉFONO no caben al lado de la marca y
   el ☰: Compensar solo sale en la cabecera si se está en él (para no perder el
   modo en que uno está) y, con Reporte, vive siempre como botón del cajón ☰
   (ver `menu` en panels/left.ts). Antes Compensar se escondía en todas partes
   por la misma razón de ancho, y se llegaba a él por Piezas › Avanzado, un
   sitio que nadie buscaba. */
/* Las etiquetas del selector de modo, escritas una por una a propósito: con
   `T(('mode' + m) as I18nKey)` el tipo dejaría de comprobar que la clave
   existe, que es justo la red que hace que falte una traducción sea un error
   de compilación y no un hueco en pantalla. */
/* Los menús. Lo que abren son cajones (ver DRAWERS en left.ts): la
   columna fija de 250 px se pagaba siempre, y casi todo lo que había ahí
   —capas, colocación, extremo fijo— se toca una vez y se olvida. */
export const MENUS: [string, I18nKey][] = [
  ['file', 'mnFile'], ['models', 'mnModel'], ['ref', 'mnRef'],
  ['view', 'mnView'], ['pieces', 'mnPieces'],
];

/* Tema e idioma se pintan DOS veces: en la cabecera de escritorio y dentro
   del cajón de menú del teléfono, donde la cabecera ya no tiene sitio. Salen
   de aquí y no copiados a mano en los dos, porque son dos listas de las que
   una se olvidaría al añadir un idioma. */
export function themeSeg(): string {
  return `<div class="seg thseg">${
    ([['system', '◐', 'thSys'], ['light', '☀', 'thLight'], ['dark', '☾', 'thDark']] as const).map(
      ([k, glifo, lab]) => `<button data-th="${k}" title="${T(lab)}" aria-label="${T(lab)}"
        class="${ST.theme === k ? 'on' : ''}">${glifo}</button>`).join('')}</div>`;
}
export function langSeg(): string {
  return `<div class="seg langseg">${
    LANGS.map(l => `<button data-l="${l}" class="${LANG.cur === l ? 'on' : ''}">${l.toUpperCase()}</button>`)
      .join('')}</div>`;
}

const MODE_LAB: Record<Mode, I18nKey> = {
  model: 'modeModel', meas: 'modeMeas', comp: 'modeComp', study: 'modeStudy',
};
const MODE_TIP: Record<Mode, I18nKey> = {
  model: 'modeModelTip', meas: 'modeMeasTip', comp: 'modeCompTip', study: 'modeStudyTip',
};

/* ============================================================== armazón == */
export function renderShell(): void {
  normTab();
  document.documentElement.lang = LANG.cur;
  $('#hd')!.innerHTML = `
   <div class="brand"><b>BARCOMP</b><span class="v">α</span><span class="sub">${T('sub')}</span></div>
   <div class="seg modes" role="group" aria-label="${esc(T('modesAria'))}" style="margin-left:14px">
     ${MODES.filter(m => (m !== 'comp' && m !== 'study') || ST.mode === m || !ST.phone).map(m => `<button data-md="${m}" title="${T(MODE_TIP[m])}"
       class="${ST.mode === m ? 'on' : ''}" ${ST.mode === m ? 'aria-current="true"' : ''}>${T(MODE_LAB[m])}</button>`).join('')}</div>
   ${ST.phone ? '' : `<button class="btn hdrep" data-a="report">${T('bRep')}</button>`}
   <div class="hspace"></div>
   <div class="menubar">
     ${MENUS.map(([k, lab]) => `<button class="mn ${ST.drawer === k ? 'on' : ''}"
       data-dr="${k}" aria-expanded="${ST.drawer === k}">${T(lab)}</button>`).join('')}
   </div>
   <!-- En el teléfono los cuatro menús no caben al lado de los modos, y tema e
        idioma tampoco: se van los tres a un cajón detrás de este botón. El CSS
        decide cuál de los dos se ve, la barra o el botón; los dos se pintan
        siempre para que cambiar de tamaño no tenga que reconstruir nada. -->
   <button class="mn burger ${ST.drawer === 'menu' ? 'on' : ''}" data-dr="menu"
     aria-expanded="${ST.drawer === 'menu'}" title="${esc(T('mnMenu'))}"
     aria-label="${esc(T('mnMenu'))}">☰</button>
   ${themeSeg()}
   ${langSeg()}`;

  /* los dos tiradores viven en el HTML estático: sus tooltips se ponen aquí,
     que es lo único que se vuelve a correr al cambiar de idioma */
  const grip = (id: string, k: I18nKey): void => { const el = $(id); if (el) el.title = T(k); };
  grip('#rtgrip', 'gripW');
  grip('#btgrip', 'gripH');

  $('#vptool')!.innerHTML = `
    <span class="tag">${T('view')}</span>
    ${['iso', 'top', 'front', 'side'].map(v =>
      `<button class="btn sm" data-v="${v}">${T(('v' + v[0].toUpperCase() + v.slice(1)) as I18nKey)}</button>`).join('')}
    <button class="btn sm" data-v="fit">${T('vFit')}</button>
    <button class="btn sm ${ST.solo ? 'pri' : ''}" data-a="solo"
      title="${T('soloTip')}">${T(ST.solo ? 'soloOff' : 'soloOn')}</button>
    <span class="tag" style="margin-left:6px">${T('exag')}</span>
    <input type="range" id="exag" min="0" max="120" step="1" value="${ST.view.exag}" style="width:80px">
    <span id="exagv" style="width:30px;text-align:right;color:var(--nominal)">${ST.view.exag}×</span>
    <span class="tag" style="margin-left:6px">${T('cmode')}</span>
    <div class="seg"><button data-cm="solid" class="${ST.view.cmode === 'solid' ? 'on' : ''}">${T('cSolid')}</button>
    <button data-cm="dev" class="${ST.view.cmode === 'dev' ? 'on' : ''}">${T('cDev')}</button>
    <button data-cm="map" class="${ST.view.cmode === 'map' ? 'on' : ''}" title="${esc(T('cMapTip'))}">${T('cMap')}</button></div>`;

  const tol = ST.model ? ST.model.tol.point : 1;
  const act = V(), ref = REF();
  $('#vplegend')!.innerHTML = `
    <div class="tag" style="margin-bottom:4px">${T('legend')}</div>
    <div class="row"><span class="dot" style="background:${act ? act.color : '#3FA9F5'}"></span>${esc(act ? act.name : '')}</div>
    ${ref && ref.id !== act.id ? `<div class="row"><span class="dot" style="background:${ref.color}"></span>${esc(ref.name)} · ${T('isRef')}</div>` : ''}
    <div class="row"><span class="dot" style="background:${ST.layers.meas.color}"></span>${T('lMeas')}</div>
    <div class="row"><span class="dot" style="background:${ST.layers.pred.color}"></span>${T('lPred')}</div>
    <div class="scalebar"><div class="tag">${T('devscale')}</div><div class="grad"></div>
      <div class="ends"><span>0</span><span>${fx(tol, 2)}</span><span>${fx(tol * 2, 2)} mm</span></div></div>`;

  $('#hint')!.textContent = T('hint');
  /* La clase del #app es la que reparte la pantalla: una rejilla por modo. */
  const app = $('#app');
  if (app) {
    app.className = 'm-' + ST.mode + (ST.solo ? ' solo' : '') + (ST.phone ? ' phone' : '');
  }

  /* Sub-pestañas solo donde hay más de una tabla que enseñar: en Medir y en
     Compensar la fila de pestañas sería una etiqueta de una sola opción. */
  const groups = TAB_GROUPS[ST.mode] || [];
  const bar = $('#tabs');
  if (bar) {
    bar.style.display = groups.length > 1 ? '' : 'none';
    /* Un botón por grupo. El del grupo abierto lleva la pestaña real, y a su
       derecha sale el selector de las pestañas del grupo si hay más de una. */
    const cur = groups.find(([, ts]) => ts.includes(ST.tab));
    bar.setAttribute('aria-label', T('tabsAria'));
    bar.innerHTML = groups.map(([lab, ts]) => {
      const on = ts.includes(ST.tab);
      return `<button data-t="${on ? ST.tab : ts[0]}" class="${on ? 'on' : ''}" ${on ? 'aria-current="true"' : ''}>${T(lab as I18nKey)}</button>`;
    }).join('') + (cur && cur[1].length > 1
      ? `<span class="subtabs" role="group" aria-label="${esc(T('subtabsAria'))}">${cur[1].map(t =>
          `<button data-t="${t}" class="${ST.tab === t ? 'on' : ''}" ${ST.tab === t ? 'aria-current="true"' : ''}>${T((SUB_LABEL[t] || t) as I18nKey)}</button>`).join('')}</span>`
      : '');
  }
  renderConditions();
}
