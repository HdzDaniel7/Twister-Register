/* =========================================================================
   TIRA DE CONDICIONES — una línea siempre visible, en los tres modos, que dice
   bajo qué condiciones se está mirando la pieza: el pandeo del material, la
   carga (peso propio), los pines y contra qué se mide.

   Por qué existe: esos cuatro interruptores cambian LA FORMA de lo que hay en
   pantalla y vivían en cuatro pestañas distintas. Con el amarre o la carga
   puestos, el 3D ya no es la pieza que describe la tabla, y desde Medir o
   Compensar no había manera de saberlo sin buscarlo.

   Cuatro botones. Los que CONMUTAN llevan `aria-pressed` y un círculo lleno o
   vacío (no dependen solo del color); los que NAVEGAN llevan «›». Todos van
   por `data-a` y recorren el MISMO camino que el control de su pestaña (ver
   `setLoadOn`, `setRestraintOn`, `setCmp` y `goTab` en app/actions.ts).

   Se repinta desde renderShell() y renderStatus(): entre los dos los alcanzan
   todos los caminos que tocan estos datos (deshacer, abrir archivo, cambiar de
   variante, cambiar de idioma). Un repintado le quita el foco al botón pulsado
   y aquí se le devuelve, o el teclado perdería el sitio en cada pulsación.
   ========================================================================= */
import { T } from '../i18n.ts';
import { ST, V, hasBowCmp } from '../state.ts';
import { $, esc } from './fmt.ts';
import type { I18nKey } from './fmt.ts';

/** El lote de pandeo que de verdad se está aplicando al modelo activo: ligado,
 *  existente y con el pandeo encendido. Si no, null. */
function liveBow(): { name: string } | null {
  const id = ST.bow.link[V().id];
  if (!id || !ST.bow.on) return null;
  const p = ST.bow.profiles.find(x => x.id === id);
  return p ? { name: p.name } : null;
}

/** Un botón de la tira. `tog` = conmuta (lleva aria-pressed); si no, navega
 *  (lleva «›») o es solo lectura (`dis`). */
function btn(o: {
  a?: string; label: I18nKey; short?: I18nKey; val: string; tip: string;
  tog?: boolean; on?: boolean; nav?: boolean; dis?: boolean;
}): string {
  const attrs = [
    o.a ? `data-a="${o.a}"` : '',
    o.tog ? `aria-pressed="${!!o.on}"` : '',
    o.dis ? 'aria-disabled="true"' : '',
  ].filter(Boolean).join(' ');
  const mark = o.tog
    ? `<span class="cdk" aria-hidden="true">${o.on ? '●' : '○'}</span>` : '';
  return `<button type="button" class="cd ${o.tog ? 'tog ' + (o.on ? 'on' : 'off') : o.nav ? 'nav' : 'ro'}"
    ${attrs} title="${esc(o.tip)}">${mark}<span class="cdl cdf">${T(o.label)}:</span>${
    o.short ? `<span class="cdl cds">${T(o.short)}:</span>` : ''} <b>${esc(o.val)}</b>${
    o.nav ? '<span class="cdg" aria-hidden="true">›</span>' : ''}</button>`;
}

export function renderConditions(): void {
  const host = $('#cond');
  if (!host || !ST.model) return;
  const act = document.activeElement as HTMLElement | null;
  const keep = act && host.contains(act) ? act.dataset.a : undefined;
  const keepOd = act && host.contains(act)
    ? act.dataset.odfree !== undefined ? '[data-odfree]' : act.dataset.odgroup !== undefined ? '[data-odgroup]' : '' : '';
  /* el orden de las filas: no es una condición de la pieza, pero tiene que
     estar a la vista en los tres modos y fuera de los menús */
  const od = ST.ext.study.order;
  const opt = (v: string, k: I18nKey): string => `<option value="${v}" ${od.group === v ? 'selected' : ''}>${T(k)}</option>`;

  const bow = liveBow();
  const linkedOff = !bow && !!ST.bow.link[V().id] && !ST.bow.on;
  const nPins = ST.pins.length;
  const cmpOn = ST.view.cmp === 'bow';
  const canCmp = hasBowCmp();

  host.setAttribute('role', 'group');
  host.setAttribute('aria-label', T('cdAria'));
  host.innerHTML = [
    btn({ a: 'cdbow', label: 'cdBow', nav: true,
      val: bow ? bow.name : T('cdNo'), tip: T('cdBowTip') }),
    btn({ a: 'cdload', label: 'cdLoad', tog: true, on: ST.load.on,
      val: T(ST.load.on ? 'cdYes' : 'cdNo'), tip: T('cdLoadTip') }),
    nPins
      ? btn({ a: 'cdpins', label: 'cdPins', tog: true, on: ST.restraint.on,
          val: ST.restraint.on ? String(nPins) : T('cdLoose'),
          tip: T(ST.restraint.on ? 'cdPinsOnTip' : 'cdPinsOffTip') })
      : btn({ a: 'cdpinsgo', label: 'cdPins', nav: true, val: T('cdNone'), tip: T('cdPinsNoneTip') }),
    canCmp
      ? btn({ a: 'cdvs', label: 'cdVs', short: 'cdVsShort', tog: true, on: cmpOn,
          val: T(cmpOn ? 'cdVsBow' : 'cdVsDesign'), tip: T('cdVsTip') })
      : btn({ label: 'cdVs', short: 'cdVsShort', dis: true, val: T('cdVsDesign'), tip: T('cdVsNoTip') }),
    `<label class="cd tog odsw ${od.free ? 'on' : 'off'}" title="${esc(T('odTip'))}">
      <input type="checkbox" role="switch" data-odfree="1" ${od.free ? 'checked' : ''}><span class="cdk" aria-hidden="true">${od.free ? '●' : '○'}</span><span class="cdl">${T('odLabel')}:</span> <b>${
      T(od.free ? 'odFreeV' : 'odBarV')}</b></label>`,
    od.free ? `<select class="odgsel" data-odgroup="1" aria-label="${esc(T('odGroup'))}">${
      opt('none', 'odNone')}${opt('ori', 'odOri')}${opt('section', 'odSec')}</select>` : '',
  ].join('');
  if (linkedOff) host.querySelector('[data-a="cdbow"]')?.setAttribute('title', T('cdBowOffTip'));
  if (keep) (host.querySelector(`[data-a="${keep}"]`) as HTMLElement | null)?.focus();
  if (keepOd) (host.querySelector(keepOd) as HTMLElement | null)?.focus();
}
