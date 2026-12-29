/* --------------------------------------------------- teclado y rueda -------
   Atajos globales, las filas de la tabla de desviacion, la seleccion al
   enfocar y el paso numerico (rueda y Ctrl+flecha). Las tablas con campos se
   manejan como hoja de calculo en grid.ts. */
import { nx } from '../../panels.ts';
import { bindGrid, holdCell } from './grid.ts';
import { $ } from '../../dom.ts';
import { ST } from '../../state.ts';
import { openDrawer, toggleSolo } from '../render.ts';
import { action } from '../actions.ts';

/** Sube o baja un campo numérico un paso. Mismo cuerpo para la rueda y para
 *  Ctrl+↑ / Ctrl+↓, o los dos se separan en cuanto alguien toque uno.
 *
 *  El paso viene de `data-step`: el atributo `step` vale "any" a propósito, o
 *  el navegador marcaría inválido todo lo que no cae en su rejilla. No se
 *  redondea al paso, solo se limpia el ruido de coma flotante — así sumar un
 *  paso sobre 17.905 da 18.005 y no 18. */
function stepField(t: HTMLInputElement, dir: number): void {
  const st = parseFloat(t.dataset.step as string) || parseFloat(t.step) || 1;
  let v = (parseFloat(t.value) || 0) + dir * st;
  if (t.min !== '' && isFinite(+t.min)) v = Math.max(+t.min, v);
  if (t.max !== '' && isFinite(+t.max)) v = Math.min(+t.max, v);
  t.value = nx(v);
  t.dispatchEvent(new Event('change', { bubbles: true }));
}

/** La tabla de desviacion con el teclado.
 *
 *  Sus filas seleccionan un doblez al pulsarlas —eso ya estaba— pero solo con
 *  el raton: no habia forma de llegar a ellas tabulando, y quien no usa raton
 *  se quedaba sin la unica manera de saltar de la desviacion al doblez que la
 *  produjo. Ahora la fila es enfocable (`tabindex` en panels/meas.ts) y aqui
 *  van las teclas: Enter y Espacio la eligen, y las flechas suben y bajan sin
 *  salir de la tabla, que es lo que hace un `<select>` o cualquier lista.
 *
 *  El foco se vuelve a poner DESPUES del repintado, buscando la fila por su
 *  `data-r`: seleccionar reconstruye el panel entero y el nodo de antes ya no
 *  esta en el documento — el mismo motivo por el que moveCell() rebusca. */
function bindDevRows(): void {
  document.body.addEventListener('keydown', e => {
    const fila = (e.target as HTMLElement).closest('tr[data-r]') as HTMLTableRowElement | null;
    if (!fila) return;
    /* SOLO cuando el foco está en la FILA, no en algo que haya dentro.
     *
     * `data-r` no es exclusivo de la tabla de desviación: la del modelo y la de
     * compensación también lo llevan, y ahí dentro hay celdas editables. Sin
     * esta línea, un Enter para confirmar una Δ subía hasta aquí, seleccionaba
     * la fila y reconstruía #panes ENTERO — con lo que el <input> que tenía el
     * texto recién escrito desaparecía a media edición. El resultado era el
     * peor posible: el valor llegaba a escribirse (el navegador dispara
     * `change` al arrancar del documento un campo sucio) pero el panel se
     * repintaba con la instantánea de ANTES, así que la geometría cambiaba y la
     * casilla se quedaba en 0.00. Había que teclear el mismo número dos veces
     * para verlo, y la segunda no movía nada. Lo reportó el taller.
     *
     * Enfocable solo lo es la fila de desviación (`tabindex` en panels/meas.ts),
     * así que exigir que el objetivo SEA la fila deja fuera a las otras dos
     * tablas sin tener que nombrarlas. */
    if (e.target !== fila) return;
    const i = +(fila.dataset.r as string);
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fila.click();
      const vivo = $<HTMLElement>(`tr[data-r="${i}"]`);
      if (vivo) vivo.focus();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const paso = e.key === 'ArrowDown' ? 1 : -1;
    const dest = $<HTMLElement>(`tr[data-r="${i + paso}"]`);
    if (dest) dest.focus();
  });
}

export function bindKeyboard(): void {
  bindDevRows();
  /* Escape cierra el cajón de menú, como en cualquier menú. Solo cuando el
     foco NO está en un campo: dentro de una celda, Escape ya significa
     «descarta lo que escribí», y esa es la que manda. */
  /* Ctrl+Z / Ctrl+Y, también dentro de una celda: lo que se deshace es la
     edición confirmada, no el texto que se está tecleando —para eso está
     Escape, que devuelve la celda a como estaba al entrar. */
  document.body.addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    const esRehacer = k === 'y' || (k === 'z' && e.shiftKey);
    if (k !== 'z' && k !== 'y') return;
    e.preventDefault();
    const volver = holdCell();
    action(esRehacer ? 'redo' : 'undo');
    volver();
  });

  /* F pliega y despliega el 3D. Fuera de los campos, claro: dentro, la F es
     una letra. */
  document.body.addEventListener('keydown', e => {
    if (e.key !== 'f' && e.key !== 'F') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement;
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return;
    e.preventDefault();
    toggleSolo();
  });

  document.body.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    /* Escape sale primero de pantalla completa y luego cierra el cajón */
    const t0 = e.target as HTMLElement;
    if (ST.solo && !/^(INPUT|SELECT|TEXTAREA)$/.test(t0.tagName)) { toggleSolo(); return; }
    if (!ST.drawer) return;
    const t = e.target as HTMLElement;
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return;
    openDrawer(null);
  });

  /* rueda del ratón sobre un campo numérico ENFOCADO = sube/baja un paso.
     Sustituye a las flechas nativas, que se ocultaron para no tapar cifras.
     Dentro de una tabla las flechas navegan (ver el manejador de teclado), así
     que ahí el incremento por teclado es Ctrl+↑ / Ctrl+↓. */
  document.body.addEventListener('wheel', e => {
    const t = e.target as HTMLInputElement;
    if (!t || t.tagName !== 'INPUT' || t.type !== 'number') return;
    if (document.activeElement !== t) return;
    e.preventDefault();
    stepField(t, e.deltaY < 0 ? 1 : -1);
  }, { passive: false });

  /* Al entrar en un campo se guarda el valor de partida (Escape lo devuelve) y
     se selecciona entero: teclear reemplaza, que es lo que se espera de una
     tabla, y no hay que borrar a mano cifra por cifra. */
  document.body.addEventListener('focusin', e => {
    const t = e.target as HTMLInputElement;
    if (!t || t.tagName !== 'INPUT') return;
    t.dataset.orig = t.value;
    delete t.dataset.sent;
    if (t.type !== 'number' && t.type !== 'text') return;
    try { t.select(); } catch (_) { return; }
    /* el `mouseup` que cierra un clic deshace la selección: se le quita el
       efecto una sola vez, o hacer clic en la celda la dejaría sin seleccionar */
    const keep = (ev: MouseEvent) => ev.preventDefault();
    t.addEventListener('mouseup', keep, { once: true });
    setTimeout(() => t.removeEventListener('mouseup', keep), 300);
  });

  /* La hoja de cálculo —moverse, rangos, copiar y pegar— vive en grid.ts. El
     paso numérico de Ctrl+↑ ↓ es el mismo de la rueda y se le presta. */
  bindGrid(stepField);
}
