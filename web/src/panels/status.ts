/* =========================================================================
   BARRA DE ESTADO — longitud total, número de dobleces, anclaje, desviación
   máxima y el chip ok/bad del dataset activo.
   ========================================================================= */
import * as E from '../engine.ts';
import { T } from '../i18n.ts';
import { ST, activeDataset, activeShift, heldResult, refHeldOn, devOf, pathOf } from '../state.ts';
import { anchorLabel, datumLabel } from '../pivotlabel.ts';
import { $, fx, cls, esc } from './fmt.ts';
import { renderConditions } from './conditions.ts';

/* ---------------------------------------------------------------- versión --
   El sello lo escribe build.mjs en <script id="ver">. Se lee UNA vez: no
   cambia durante la sesión. En desarrollo (src/ servido sin build) no existe,
   y entonces se dice «dev» en vez de mentir con un SHA inventado.            */
const BUILD: { sha: string; fecha: string; sucio: boolean } = (() => {
  const fallback = { sha: 'dev', fecha: '', sucio: false };
  try {
    const raw = document.getElementById('ver')?.textContent?.trim();
    if (!raw || raw.startsWith('/*')) return fallback;
    const v = JSON.parse(raw);
    return { sha: String(v.sha ?? 'dev'), fecha: String(v.fecha ?? ''), sucio: !!v.sucio };
  } catch {
    return fallback;
  }
})();

/** Qué copia del programa está corriendo. Con una copia en el taller y otra en
 *  Pages es la única forma de saber qué versión produjo un número. */
export const buildTag = (): string => BUILD.sha + (BUILD.sucio ? '+sucio' : '');

/** El amarre, si está puesto. En la barra de estado y no solo en su pestaña
 *  porque cambia LO QUE SE ESTÁ MIRANDO: con los pines sujetando, la pieza del
 *  3D ya no es la que describe la tabla. Nadie debería tener que acordarse de
 *  eso — y menos delante de una barra de aluminio y una dobladora.
 *
 *  Lleva el peor esfuerzo en el mismo chip: el número que decide si la pieza
 *  vuelve al soltarla o se queda deformada. */
function held(): string {
  /* solo cuando de verdad se MIRA la sujeta: con «Libre» la barra del 3D y de la
     tabla no lo está, y el interruptor sigue a la vista en la tira de condiciones */
  if (!refHeldOn()) return '';
  const R = heldResult();
  const malo = R.worst >= 1;
  /* Dos interruptores y un solo chip, así que el rótulo dice CUÁL está puesto.
     Decía «Barra sujeta por los pines» siempre, también con cero pines y solo la
     carga encendida: se leía «sujeta» donde había una pieza colgando. Y el
     número de pines que sujetan va solo si hay pines; «· 0» sin ninguno no es
     un dato, es ruido con forma de dato.

     Es un botón que lleva a Amarre: en Compensar este chip es la única señal de
     que la pieza no está libre, y desde ahí no hay pestaña que lleve a los
     interruptores. */
  const pin = ST.restraint.on, peso = ST.load.on;
  const lab = pin && peso ? T('stHoldLoad') : pin ? T('stHold') : T('stLoad');
  const tip = [pin ? T('pinOnTip') : '', peso ? T('loadOnTip') : '', T('stHoldGo')]
    .filter(Boolean).join(' ');
  return `<div class="c"><button class="chip ${malo ? 'bad' : ''}" data-a="gohold"
    title="${esc(tip)}">${lab}${ST.pins.length ? ' · ' + R.held.length : ''} · ${
    fx(R.worst * 100, 0)}% ${T('pinOfYield')}</button></div>`;
}

/* ============================================================ barra de estado */
export function renderStatus(): void {
  const M = ST.model!, D = activeDataset();
  const path = pathOf(M);
  const anchorLab = anchorLabel();
  const shift = activeShift();
  $('#st')!.innerHTML = `
   <div class="c">${T('stLen')} <b>${fx(path.total, 1)} mm</b></div>
   <div class="c">${T('stBends')} <b>${M.bends.length}</b></div>
   <div class="c">${T('anchor')} <b>${anchorLab}</b></div>
   <div class="c" title="${esc(T('dTipTip'))}">${T('dTip')} <b class="${shift > .01 ? '' : 'v-dim'}">${fx(shift, 2)} mm</b></div>
   <div class="c">${T('stDatum')} <b>${datumLabel()}</b></div>
   <div class="c">${T('stMax')} <b class="${D ? cls(devOf(D)!.maxA, M.tol.angle) : ''}">${D ? fx(devOf(D)!.maxA, 3) + ' °' : '—'}</b></div>
   <div class="c">${T('stUnits')} <b>mm / °</b></div>
   ${held()}
   <div class="c">${D ? `<span class="chip ${devOf(D)!.out ? 'bad' : 'ok'}">${devOf(D)!.out ? T('bad') : T('ok')}</span>` : ''}</div>
   <div class="c ver${BUILD.sucio ? ' v-bad' : ''}" title="${esc(T('stVerTip') + (BUILD.fecha ? ' — ' + BUILD.fecha : ''))}">${T('stVer')} <b>${esc(buildTag())}</b></div>`;
  renderConditions();
}
