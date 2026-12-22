/* =========================================================================
   «CALCULANDO…» — que una cuenta lenta se vea, en vez de parecer que se trabó.

   Con la carga o los pines puestos, cada edición resuelve el equilibrio de la
   barra. En un PC son decenas de milisegundos; en un teléfono, con muchos
   dobleces o varios modelos, puede pasar de un parpadeo, y como todo corre en
   el mismo hilo la pantalla se quedaba quieta sin decir por qué.

   Aquí se decide si la siguiente edición va a ser lenta —porque la última lo
   fue EN ESTE APARATO, medido y no supuesto— y en ese caso se pinta el aviso y
   se corre justo después. La edición es la misma y corre entera: no hay
   resultados a medias ni una pantalla con números de dos momentos.

   LO PENDIENTE SE TERMINA ANTES DE CUALQUIER OTRA COSA: una tecla o un botón que
   llegue en medio lo corre primero (`flushBusy`), así que guardar, deshacer o
   abrir el reporte nunca ven el valor de antes.
   ========================================================================= */
import { T } from '../i18n.ts';
import { heldOn, heldStats } from '../state.ts';
import { $ } from '../dom.ts';

/** `last` = ms de la última edición que tuvo que resolver; `limit` = a partir de
 *  cuánto se avisa. Se exporta para que el banco lo fije y no dependa de lo
 *  rápida que sea la máquina que lo corre. */
export const BUSY = { last: 0, limit: 150 };

let pending: (() => void) | null = null;

function show(on: boolean): void {
  const el = $('#busy');
  if (!el) return;
  el.textContent = on ? T('calcBusy') : '';
  el.hidden = !on;
}

/** Corre `job` y, si resolvió algo, apunta lo que costó. */
function timed(job: () => void): void {
  const n = heldStats().solves, t = performance.now();
  try { job(); } finally {
    if (heldStats().solves !== n) BUSY.last = performance.now() - t;
  }
}

/** Termina ya lo que estuviera esperando. Sin nada pendiente no hace nada. */
export function flushBusy(): void {
  const job = pending;
  if (!job) return;
  pending = null;
  try { timed(job); } finally { show(false); }
}

/** Corre una edición: en el acto si se espera rápida, o con el aviso delante. */
export function runEdit(job: () => void): void {
  flushBusy();
  if (!heldOn() || BUSY.last <= BUSY.limit) { timed(job); return; }
  pending = job;
  show(true);
  /* un fotograma para que el aviso se pinte y un turno para que la cuenta no
     corra dentro de ese mismo fotograma. El temporizador suelto es por si la
     pestaña está escondida: ahí no hay fotogramas. */
  requestAnimationFrame(() => setTimeout(() => { if (pending === job) flushBusy(); }, 0));
  setTimeout(() => { if (pending === job) flushBusy(); }, 250);
}

/** Se engancha en CAPTURA, antes que cualquier otro manejador. Un clic en un
 *  campo solo mueve el foco: no adelanta nada, o en el teléfono —donde tocar la
 *  celda siguiente confirma la anterior— el aviso no llegaría a verse nunca. */
export function bindBusy(): void {
  const campo = (e: Event): boolean => {
    const t = e.target as HTMLInputElement;
    return !!t && (/^(SELECT|TEXTAREA)$/.test(t.tagName)
      || (t.tagName === 'INPUT' && (t.type === 'text' || t.type === 'number')));
  };
  window.addEventListener('keydown', flushBusy, true);
  window.addEventListener('click', e => { if (!campo(e)) flushBusy(); }, true);
  window.addEventListener('beforeunload', flushBusy, true);
}
