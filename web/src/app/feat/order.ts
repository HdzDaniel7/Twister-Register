/* Orden libre: el interruptor de la tira, el arrastre por el asa (ratón y
   dedo), Alt+↑/↓ sobre la fila y «aplicar a la geometría». `dragFrom` lo usan
   también las lecturas sueltas. */
import * as E from '../../engine.ts';
import { T } from '../../i18n.ts';
import { ST } from '../../state.ts';
import { renderRight, renderSide } from '../../panels/render.ts';
import { renderAll } from '../render.ts';
import { rebuildScene } from '../../scene.ts';
import { drawRibbon } from '../../ribbon.ts';
import { editExt } from '../edit.ts';
import { commit } from '../history.ts';
import { odUI, odSeq, odMoved, odNewName, addReorderedVariant } from '../../orderstate.ts';

const repaint = (): void => { renderRight(); renderSide(); };
const setOrder = (patch: Partial<E.StudyOrder>): void => {
  odUI.note = '';
  editExt(x => {
    const n = Math.max(ST.model!.bends.length, x.study.order.seq.length);
    x.study.order = { ...E.normOrder(x.study.order, n), ...patch };
  }, { paint: false });
  repaint();
};

const scroller = (el: Element): Element => {
  for (let b = el.parentElement; b; b = b.parentElement) {
    if (b.scrollHeight > b.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(b).overflowY)) return b;
  }
  return document.scrollingElement || document.documentElement;
};

/** Arrastre desde un asa. `sel`: los destinos; `drop(destino, después)`. Solo
 *  empieza al moverse 6 px, y solo desde el asa (`touch-action:none` va ahí):
 *  deslizar en cualquier otro sitio sigue desplazando la página. */
export function dragFrom(
  e: PointerEvent, handle: Element, sel: string, drop: (to: HTMLElement, after: boolean) => void,
): void {
  if (e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  const x0 = e.clientX, y0 = e.clientY, id = e.pointerId;
  const box = scroller(handle), row = handle.closest('tr,li');
  let x = x0, y = y0, on = false, over: HTMLElement | null = null, after = false, raf = 0;
  const unmark = (): void => { over?.classList.remove('od-before', 'od-after'); over = null; };
  const mark = (): void => {
    unmark();
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>(sel);
    if (!el) return;
    const r = el.getBoundingClientRect();
    over = el; after = y > r.top + r.height / 2;
    el.classList.add(after ? 'od-after' : 'od-before');
  };
  const tick = (): void => {
    if (on) {
      const page = box === document.scrollingElement;
      const r = page ? { top: 0, bottom: innerHeight } : box.getBoundingClientRect();
      const d = y < r.top + 36 ? -9 : y > r.bottom - 36 ? 9 : 0;
      if (d) { box.scrollTop += d; mark(); }
    }
    raf = requestAnimationFrame(tick);
  };
  const move = (ev: PointerEvent): void => {
    if (ev.pointerId !== id) return;
    x = ev.clientX; y = ev.clientY;
    if (!on && Math.hypot(x - x0, y - y0) < 6) return;
    on = true;
    row?.classList.add('od-drag');
    mark();
  };
  const end = (): void => {
    cancelAnimationFrame(raf);
    row?.classList.remove('od-drag');
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', up);
    document.removeEventListener('pointercancel', cancel);
  };
  const cancel = (ev: PointerEvent): void => { if (ev.pointerId === id) { end(); unmark(); } };
  const up = (ev: PointerEvent): void => {
    if (ev.pointerId !== id) return;
    end();
    const to = over;
    unmark();
    if (!on) return;
    /* el clic que cierra un arrastre no selecciona la fila */
    const eat = (c: Event): void => c.stopPropagation();
    window.addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', eat, true), 0);
    if (to) drop(to, after);
  };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', up);
  document.addEventListener('pointercancel', cancel);
  raf = requestAnimationFrame(tick);
}

/** Confirma lo que se esté tecleando antes de que el repintado se lo lleve. */
const flush = (): void => {
  const a = document.activeElement as HTMLElement | null;
  if (a && a.tagName === 'INPUT') a.blur();
};

function moveBend(i: number, j: number, after: boolean): void {
  const seq = odMoved(ST.model!, i, j, after);
  if (seq) setOrder({ seq });
}

export function bindOrder(): void {
  /* en captura y en `document`: la hoja de cálculo (grid.ts) escucha en body y
     empezaría a marcar un rango mientras se arrastra */
  document.addEventListener('pointerdown', e => {
    let h = (e.target as HTMLElement).closest?.<HTMLElement>('[data-odh]');
    if (!h) return;
    const i = +h.dataset.odh!;
    const table = (): string => (h!.closest('#side') ? '#side' : '#panes');
    const host = table();
    flush();
    /* confirmar pudo reconstruir la tabla */
    if (!h.isConnected) h = document.querySelector<HTMLElement>(`${host} [data-odh="${i}"]`);
    if (!h) return;
    dragFrom(e, h, `${host} table.odfree tr[data-r]`, (to, after) => moveBend(i, +to.dataset.r!, after));
  }, true);

  document.body.addEventListener('keydown', e => {
    if (!e.altKey || e.ctrlKey || e.metaKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    const t = e.target as HTMLElement;
    const row = t.closest?.<HTMLElement>('table.odfree tr[data-r]');
    if (!row || t.tagName === 'SELECT') return;
    e.preventDefault();
    const down = e.key === 'ArrowDown';
    const next = (down ? row.nextElementSibling : row.previousElementSibling) as HTMLElement | null;
    if (!next || next.dataset.r === undefined) return;
    const i = +row.dataset.r!, j = +next.dataset.r, host = t.closest('#side') ? '#side' : '#panes';
    const asHandle = t.dataset.odh !== undefined;
    if (!asHandle) flush();
    const cell = [...row.querySelectorAll('input,button')].indexOf(t);
    moveBend(i, j, down);
    const now = document.querySelector(`${host} table.odfree tr[data-r="${i}"]`);
    (now?.querySelectorAll<HTMLElement>('input,button')[cell])?.focus();
  });

  document.body.addEventListener('click', e => {
    const t = (e.target as HTMLElement).closest<HTMLElement>(
      '[data-odback],[data-odreset],[data-odapply],[data-odgo],[data-odcancel]');
    if (!t || (t as HTMLButtonElement).disabled) return;
    const d = t.dataset;
    if (d.odback !== undefined) { odUI.open = false; setOrder({ free: false }); return; }
    if (d.odreset !== undefined) {
      odUI.open = false;
      setOrder({ seq: Array.from({ length: Math.max(ST.model!.bends.length, ST.ext.study.order.seq.length) }, (_, i) => i) });
      return;
    }
    if (d.odapply !== undefined) { odUI.open = !odUI.open; odUI.name = ''; odUI.note = ''; repaint(); return; }
    if (d.odcancel !== undefined) { odUI.open = false; repaint(); return; }
    const name = (odUI.name || '').trim() || odNewName();
    addReorderedVariant(odSeq(ST.model!), odUI.feeds, name);
    odUI.open = false; odUI.name = '';
    odUI.note = T('odDone').replace('{v}', name);
    odUI.noteOf = ST.active!;
    renderAll(); rebuildScene(); drawRibbon(); commit();
  });

  document.body.addEventListener('change', e => {
    const d = (e.target as HTMLElement).dataset;
    if (d.odfree !== undefined) { odUI.open = false; setOrder({ free: (e.target as HTMLInputElement).checked }); }
    else if (d.odgroup !== undefined) setOrder({ group: (e.target as HTMLSelectElement).value as E.StudyOrder['group'] });
    else if (d.odfeeds !== undefined) odUI.feeds = d.odfeeds as 'stay' | 'travel';
  });
  document.body.addEventListener('input', e => {
    const t = e.target as HTMLInputElement;
    if (t.dataset && t.dataset.odname !== undefined) odUI.name = t.value;
  });
}
