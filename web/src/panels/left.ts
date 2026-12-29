/* =========================================================================
   PANEL IZQUIERDO — variantes, anclaje, colocación, capas y datasets. Es el
   panel de "qué modelo y cómo se ve", separado del bloque de abajo que es
   "qué contiene ese modelo".
   ========================================================================= */
import { deferred } from '../app/busy.ts';
import * as E from '../engine.ts';
import { T } from '../i18n.ts';
import type { Variant } from '../types.ts';
import { shopShow, SHOP_ORDER } from '../i18n/axes.ts';
import type { Frame } from '../types.ts';
import { piName, pivotName } from '../pivotlabel.ts';
import { ST, LAYER_DEF, refModelFree, physModel, heldOfVariant, heldOn, refHeldOn, shownShift, pivotShown, plAtText, devOf } from '../state.ts';
import type { Proc } from '../types.ts';
import { $, fx, esc, cls, nfield, srcTag, fold, eyebrowH } from './fmt.ts';
import { ptStyleBody } from './ptstyle.ts';
import { saveFocus, restoreFocus, commitFocusIn } from './focus.ts';
import { proxPane } from './prox.ts';
import { datumsPane } from './datums.ts';
import { MENUS, themeSeg, langSeg } from './shell.ts';
import type { I18nKey } from './fmt.ts';

/* ------------------------------------------------- el .stp sin sólido ----
   Qué motivo de `solidBlocker()` se enseña con qué clave. El motor devuelve un
   CÓDIGO además del texto justamente para esto: el texto en español va dentro
   del archivo —que no cambia de idioma— y aquí hace falta algo que se pueda
   traducir. Reconocer el motivo por su texto habría atado el inglés y el alemán
   a una cadena española escrita en `engine/brep.ts`.

   POR QUÉ EXISTE. El botón exporta un sólido B-rep, y cuando no se puede sale en
   su lugar geometría de referencia: el eje y el perfil. Eso pasaba EN SILENCIO
   —el motivo solo viajaba en el encabezado del `.stp`, donde lo ve quien abra el
   archivo con un editor de texto— y el 2026-09-24 alguien del taller abrió el
   suyo en el CAD, vio una trayectoria y una cara suelta, y dijo «no funciona».
   Tenía razón, y el visor no había dicho nada.

   Va ANTES de exportar y no en un aviso al pulsar: así se lee mientras todavía se
   puede arreglar la pieza —quitar la torsión, darle radio al pliegue— y no
   cuando el archivo ya está descargado. */
const STP_MOTIVO: Record<E.SolidBlockCode, I18nKey> = {
  sec: 'stpNoSec', thick: 'stpNoThick', twist: 'stpTwist', kink: 'stpKink', neg: 'stpNeg',
};

/** El aviso, o cadena vacía si la pieza sí sale como sólido. Mira `ST.model` y
 *  no `commandModel()` porque es lo que exporta `exportStep()`: el CAD quiere la
 *  pieza que tiene que salir, no el comando que la produce. */
function stpAviso(): string {
  const bl = ST.model ? E.solidBlocker(ST.model) : null;
  if (!bl) return '';
  return `<div role="alert" class="warnbox mt6" data-stp="${bl.code}">`
    + T('stpNoSolid').replace('{r}', T(STP_MOTIVO[bl.code])) + '</div>';
}

/* ---------------------------------------------------------------- ayudas -- */
/** Tarjeta de un modelo. La tarjeta entera lo activa: el guardia del `click`
 *  global ignora los campos, así que escribir el nombre no cambia de modelo
 *  por debajo. */
function vcard(v: Variant): string {
  const act = v.id === ST.active, isref = v.id === ST.ref;
  const vm = physModel(v);
  const nd = v.deltas.reduce((a, d) => a + E.DELTA_KEYS.filter(k => d[k]).length, 0);
  /* La cifra es la de las dos barras QUE SE VEN —libres, pandeadas o sujetas—:
     ver `shownShift()` */
  const shift = isref ? 0 : E.farShift(shownShift(v));
  return `<div class="ds ${act ? 'act' : ''}" data-vsel="${v.id}">
      <div class="top">
        <input type="checkbox" data-vv="${v.id}" ${v.visible ? 'checked' : ''}>
        <input type="color" class="sw" data-vc="${v.id}" value="${v.color}">
        <input type="text" class="nm" data-vn="${v.id}" value="${esc(v.name)}"
          title="${esc(v.name)}">
        ${isref ? `<span class="refbadge">${T('isRef')}</span>` : ''}
        <button class="xbtn" data-vd="${v.id}" title="${T('dupVar')}"
          aria-label="${esc(T('dupVar'))}">⧉</button>
        <button class="xbtn" data-vx="${v.id}" title="${T('del')}"
          aria-label="${esc(T('del'))}">✕</button></div>
      <div class="meta"><span>${vm.bends.length} ${T('dblz')}</span>
        <span>Δ<b>${nd}</b></span>
        <span title="${esc(T('dTipTip'))}">${T('dTip')} <b class="${shift > .01 ? '' : 'v-dim'}">${fx(shift, 2)}</b></span></div>
      ${choque(v)}
      ${bowLink(v)}
      ${isref ? '' : `<button class="linkbtn" data-vr="${v.id}">${T('setRef')}</button>`}
    </div>`;
}

/** Material de la variante: recto o con un perfil de pandeo (Diseño › Pandeo).
 *  Solo aparece si hay perfiles; la marca ⌒ avisa que está ligado y activo. */
function bowLink(v: Variant): string {
  const P = ST.bow.profiles;
  if (!P.length) return '';
  const cur = ST.bow.link[v.id] || '';
  const live = !!cur && ST.bow.on && P.some(p => p.id === cur);
  return `<div class="bwlink" title="${esc(T('bwPieceHint'))}"><label>${T('bwMat')}</label>
    <select data-bm="${v.id}"><option value="">${T('bwStraight')}</option>${P.map(p =>
      `<option value="${esc(p.id)}" ${cur === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
    ${live ? `<span class="bwbadge" title="${esc(T('bwLinked'))}">⌒</span>` : ''}</div>`;
}

/** Si el modelo no cabe en el fixture: contra qué apoyo choca y cuánto se mete.
 *
 *  En la tarjeta de CADA modelo y no en la tabla del amarre, que solo mide la
 *  activa: la pregunta llega comparando —«¿y este otro, entra?»— y se contesta
 *  sin tener que activarlo. Solo el peor: la lista entera está en el 3D, con un
 *  rombo en cada sitio. */
function choque(v: Variant): string {
  /* solo si la forma sujeta está en pantalla: avisar del choque de una barra que
     no se ve —«Libre» y sin su capa— se leía como que chocaba la dibujada */
  if (!heldOn() || !(refHeldOn() || ST.layers.held.on)) return '';
  const c = heldOfVariant(v).clash[0];
  if (!c) return '';
  const quien = (c.pin ? ST.pins[c.k] : ST.fixture[c.k])?.name || '?';
  return `<div class="clash" title="${esc(T('clashTip'))}">${esc(
    T('clashCard').replace('{n}', quien).replace('{d}', fx(c.depth, 1)))}</div>`;
}

/** Opciones del pivote de la colocación: un PI del modelo de referencia. */
/** Opciones del selector de marco: el taller (el 0 y sus ejes) o la base
 *  girada por los ángulos de la colocación (el mismo 0). */
function frameOpts(cur: Frame): string {
  return (['world', 'base'] as const).map(f =>
    `<option value="${f}" ${cur === f ? 'selected' : ''}>${T(f === 'world' ? 'frWorld' : 'frBase')}</option>`).join('');
}

function pivotOptions(): string {
  const np = E.fk(refModelFree()).pis.length;
  return [...Array(np)].map((_, i) => {
    return `<option value="${i}" ${ST.place.pivot === i ? 'selected' : ''}>${piName(i, np)}${i === 0 ? ' ' + T('pivSufP0') : i === np - 1 ? ' ' + T('pivSufPE') : ''}</option>`;
  }).join('');
}

/* ========================================================= panel izquierdo */
export function renderLeft(): void {
  if (deferred('left', renderLeft)) return;
  /* Un cajón por menú. Antes esto era una columna fija de 250 px con las
     cinco cosas apiladas, y el usuario pagaba ese ancho SIEMPRE aunque casi
     todo ahí dentro se toca una vez y se olvida: capas, colocación, extremo
     fijo. Ahora se abre sobre el 3D cuando se pide y se cierra al terminar. */
  const host = $('#lf');
  if (!host) return;
  /* Soltar el campo ANTES de reconstruir, como renderRight(), que es donde está
     escrito el porqué entero. El cajón tiene campos de verdad —la colocación, el
     nombre de cada modelo— y hasta el 2026-09-12 se reconstruía con ellos
     enfocados: su `change` saltaba desde dentro de la asignación de innerHTML,
     escribía el valor y el cajón quedaba pintado con la instantánea de antes.
     También al cerrarlo: vaciar el cajón arranca el campo igual que rellenarlo. */
  const f = saveFocus();
  commitFocusIn(host);
  if (!ST.drawer) { host.innerHTML = ''; host.hidden = true; return; }
  host.hidden = false;
  /* En el teléfono se llega a un cajón DESDE el menú, así que hay que poder
     volver: sin esto el único camino de «Vista» a «Archivo» es cerrar el cajón
     tocando fuera y abrir el menú otra vez, y tocar fuera en una pantalla que
     el cajón ocupa casi entera es tocar el 3D y girar la pieza. */
  const atras = ST.phone && ST.drawer !== 'menu'
    ? `<div class="drawback"><button class="mn" data-dr="menu">‹ ${T('mnMenu')}</button></div>`
    : '';
  host.innerHTML = atras + (DRAWERS[ST.drawer] ? DRAWERS[ST.drawer]() : '');
  restoreFocus(f);
}

/** DATOS INVENTADOS — lo único del programa que no viene de una medida. Antes
 *  estaba repartido en tres sitios (Archivo › Cargar demo, Piezas › Avanzado ›
 *  Simular pieza y Medir › Avanzado · Proceso) y no había forma de saber cuál
 *  era «el de verdad». Ahora es UNA sección, la última del cajón Archivo.
 *
 *  Los deslizadores de proceso alimentan DOS cosas: las piezas inventadas que
 *  crea el botón y la predicción corregida (capa «Predicción») que se dibuja
 *  al aplicar una compensación. Por eso el bloque «Resorte medido» de Medir
 *  puede copiar ahí su resultado (`usesb`). */
function fakeBlock(): string {
  const p: Proc = ST.proc;
  const redonda = !!ST.model && ST.model.section.kind === 'round';
  const rr = (k: keyof Proc, lab: string, min: number, max: number, st: number, suf: string): string =>
    /* El tope del deslizador no recorta en silencio un valor que llegó de fuera
       (la recuperación estimada puede pasar de 4 %): se amplía hasta cubrirlo. */
    `<label>${lab}</label><div class="rangerow">
    <input type="range" data-pr="${k}" min="${min}" max="${p[k] > max ? Math.ceil(p[k]) : max}" step="${st}" value="${p[k]}"
      aria-label="${esc(lab)}">
    <span class="val">${p[k]}${suf || ''}</span></div>`;
  return `<div class="grp fake">${eyebrowH('formula-fake', T('fakeTitle'), T('formula'))}<div class="body">
    <div class="hintline v-warn">${T('fakeNote')}</div>
    <div class="col mt6">
      <button class="btn" data-a="demo">${T('bDemo')}</button>
    </div>
    ${fold('proc', T('proc'), `
    <div class="fgrid" style="grid-template-columns:1fr 1fr;gap:4px 8px">
      ${redonda ? rr('sbT', T('sbOne'), 0, 4, .05, '%')
        : rr('sbW', T('sbW'), 0, 4, .05, '%') + rr('sbT', T('sbT'), 0, 4, .05, '%')}
      ${rr('slip', T('slip'), 0, 1, .01, '%')}${rr('biasRot', T('biasR'), -2, 2, .05, '°')}
      ${rr('noiseA', T('noise') + ' °', 0, .3, .01, '')}${rr('seed', T('seed'), 1, 99, 1, '')}</div>`)}
    <button class="btn pri mt6" style="width:100%" data-a="sim">${T('simulate')}</button>
  </div></div>`;
}

/** Los cajones, uno por entrada de menú. La clave es la misma que va en
 *  `data-dr` y en ST.drawer. */
const DRAWERS: Record<string, () => string> = {
  /* El menú del teléfono. No es un quinto menú: es la BARRA de menús, que en
     la cabecera de un teléfono no cabe al lado de los tres modos. Lleva además
     el tema y el idioma, que en la cabecera se pagan siempre y se tocan una
     vez. En el escritorio no se abre nunca: el botón ☰ está escondido. */
  menu: () => `
   <div class="grp"><div class="eyebrow">${T('mnMenu')}
     <button class="xbtn" data-dr="menu" title="${esc(T('mnClose'))}"
       aria-label="${esc(T('mnClose'))}">✕</button></div>
   <div class="body">
     <div class="col">
       <!-- lo que en la cabecera de un teléfono no cabe -->
       <button class="btn ${ST.mode === 'comp' ? 'pri' : ''}" data-md="comp" ${ST.mode === 'comp' ? 'aria-current="true"' : ''}
         title="${esc(T('modeCompTip'))}">${T('modeComp')}</button>
       <button class="btn ${ST.mode === 'study' ? 'pri' : ''}" data-md="study" ${ST.mode === 'study' ? 'aria-current="true"' : ''}
         title="${esc(T('modeStudyTip'))}">${T('modeStudy')}</button>
       <button class="btn" data-a="report">${T('bRep')}</button>
       ${MENUS.map(([k, lab]) => `<button class="btn" data-dr="${k}">${T(lab)}</button>`).join('')}
     </div>
     <div class="row mt10">${themeSeg()}${langSeg()}</div>
   </div></div>`,

  file: () => `
   <div class="grp"><div class="eyebrow">${T('mnFile')}</div><div class="body">
     <div class="col">
       <button class="btn" data-a="new">${T('bNew')}</button>
       <button class="btn" data-a="open">${T('bOpen')}</button>
       <button class="btn" data-a="save">${T('bSave')}</button>
       <button class="btn pri" data-a="report">${T('bRep')}</button>
     </div>
     ${eyebrowH('histnote', T('history'), T('histNote'), 'style="padding-left:0;margin-top:8px"')}
     <div class="row">
       <button class="btn sm grow" data-a="undo" ${ST.hist.undo ? '' : 'disabled'}
         title="Ctrl+Z">${T('undo')} <b>${ST.hist.undo}</b></button>
       <button class="btn sm grow" data-a="redo" ${ST.hist.redo ? '' : 'disabled'}
         title="Ctrl+Y">${T('redo')} <b>${ST.hist.redo}</b></button>
     </div>
     <div class="eyebrow" style="padding-left:0;margin-top:8px">CSV</div>
     <div class="col">
       <button class="btn sm" data-a="expts">${T('expPts')}</button>
       <button class="btn sm" data-a="impts" title="${T('impTip')}">${T('impCsv')}</button>
       <!-- El comando de máquina también se exporta desde aquí: el perfil se
            ajusta en la pestaña Máquina, pero exportar hace falta desde
            CUALQUIER modo, y Compensar no tiene pestañas. -->
       <button class="btn sm" data-a="expcmd" title="${esc(T('machNote'))}">${T('machExport')}</button>
     </div>
     <div class="eyebrow" style="padding-left:0;margin-top:8px">CAD</div>
     <div class="col">
       <button class="btn sm" data-a="expstp" title="${esc(T('expStepTip'))}">${T('expStep')}</button>
       ${stpAviso()}
     </div>
   </div></div>
   ${fakeBlock()}`,

  models: () => `
   <div class="grp"><div class="eyebrow">${T('variants')}<span class="n">${ST.variants.length}</span></div>
   <div class="body">
     ${ST.variants.map(vcard).join('')}
     <div class="row mt6">
       <button class="btn sm grow" data-a="varnew">${T('addVar')}</button>
       <button class="btn sm" data-a="vardup">${T('dupVar')}</button></div>
   </div></div>`,

  /* REFERENCIA: dónde coinciden las barras y dónde se colocan. Estaba partido
     entre Modelos (coincidencia) y Vista (colocación, con su propio pivote);
     son la misma pregunta —«¿contra qué y desde dónde comparo?»— y se toca
     junta. */
  ref: () => `
   <div class="grp"><div class="eyebrow">${T('anchor')}</div><div class="body">
     <label class="layer">
       <input type="radio" name="anch" data-an="pivot" ${ST.anchor === 'pivot' ? 'checked' : ''}>
       <span class="nm">${T('aPivot').replace('{p}', pivotName())}</span></label>
     <div class="row mt6">
       <button class="btn sm grow" data-a="piv0">${T('aP0')}</button>
       <button class="btn sm grow" data-a="pivE">${T('aPE')}</button></div>
     <label class="layer">
       <input type="radio" name="anch" data-an="best" ${ST.anchor === 'best' ? 'checked' : ''}>
       <span class="nm">${T('aBest')}</span></label>
     <label class="layer">
       <input type="radio" name="anch" data-an="datums" ${ST.anchor === 'datums' ? 'checked' : ''}>
       <span class="nm">${T('aDatums')}</span></label>
     ${datumsPane()}
   </div></div>

   <div class="grp">${eyebrowH('plnote', T('place'), [T('pivotNote'), T('plNote'), T('frameNote')].join('<br>'))}<div class="body">
     <div class="fgrid" style="grid-template-columns:1fr 96px">
       <label title="${esc(T('pivotNote'))}">${T('pivot')}</label>
       <select data-plp title="${esc(T('pivotNote'))}">${pivotOptions()}</select>
       <label title="${esc(T('frameNote'))}">${T('placeFrame')}</label>
       <select data-plf title="${esc(T('frameNote'))}">${frameOpts(ST.placeFrame)}</select>
       ${SHOP_ORDER.map(i => [['x', 'plX'], ['y', 'plY'], ['z', 'plZ']][i]).map(([k, lab], j) => { const i = SHOP_ORDER[j];
         return `<label>${T(lab as I18nKey)} (mm)</label>
          ${nfield('10', `data-pl="${k}"`, shopShow(i, pivotShown()[k as 'x' | 'y' | 'z']))}`; }).join('')}
       ${SHOP_ORDER.map(i => [['rx', 'plRX'], ['ry', 'plRY'], ['rz', 'plRZ']][i]).map(([k, lab], j) => { const i = SHOP_ORDER[j];
         return `<label>${T(lab as I18nKey)} (°)</label>
          ${nfield('5', `data-pl="${k}"`, shopShow(i, ST.place[k as 'rx' | 'ry' | 'rz']))}`; }).join('')}
     </div>
     <div class="row mt6"><button class="btn sm grow" data-a="placereset">${T('plReset')}</button></div>
     <div class="hintline" id="plAt">${esc(T('plAt'))}: ${esc(plAtText())}</div>
     <div class="fgrid" style="grid-template-columns:1fr 130px">
       <label title="${esc(T('markFrameNote'))}">${T('markFrame')}</label>
       <select data-mkf title="${esc(T('markFrameNote'))}">${frameOpts(ST.marksFrame)}</select>
       <label title="${esc(T('ptsFrameNote'))}">${T('ptsFrame')}</label>
       <select data-ptf title="${esc(T('ptsFrameNote'))}">${frameOpts(ST.ptsFrame)}</select>
     </div>
   </div></div>`,

  view: () => `
   <div class="grp"><div class="eyebrow">${T('layers')}</div><div class="body">
    ${LAYER_DEF.map(([k, lab]) => `<div class="layer">
      <input type="checkbox" data-ly="${k}" ${ST.layers[k].on ? 'checked' : ''}>
      <input type="color" class="sw" data-lc="${k}" value="${ST.layers[k].color}">
      <span class="nm">${T(lab as I18nKey)}</span></div>`).join('')}
   </div></div>

   ${proxPane()}

   <div class="grp"><div class="body">${fold('ptstyle', T('psTitle'), ptStyleBody())}</div></div>`,

  pieces: () => `
   <div class="grp"><div class="eyebrow">${T('datasets')}<span class="n">${ST.datasets.length}</span></div>
   <div class="body">
    ${ST.datasets.length ? ST.datasets.map(d => `
      <div class="ds ${d.id === ST.dsActive ? 'act' : ''}">
        <div class="top">
          <input type="checkbox" data-dv="${d.id}" ${d.visible ? 'checked' : ''}>
          <input type="color" class="sw" data-dc="${d.id}" value="${d.color}">
          <span class="nm" data-dsel="${d.id}">${esc(d.name)}</span>
          ${srcTag(d.src)}
          <button class="xbtn" data-dx="${d.id}" title="${T('del')}"
            aria-label="${esc(T('del'))}">✕</button></div>
        <div class="meta"><span>Δmax <b class="${cls(devOf(d)!.maxA, ST.model!.tol.angle)}">${fx(devOf(d)!.maxA, 3)}°</b></span>
        <span>RMS <b>${fx(devOf(d)!.rms, 3)}°</b></span>
        <span>${T('statTip').split(' ')[0]} <b class="${cls(devOf(d)!.tip, ST.model!.tol.point)}">${fx(devOf(d)!.tip, 2)}</b></span></div>
      </div>`).join('') : `<div class="emptynote">${T('dNone')}</div>`}
    <div class="row mt6">
      <button class="btn sm grow" data-a="impts" title="${T('impTip')}">${T('impCsv')}</button>
    </div>
   </div></div>`,
};
