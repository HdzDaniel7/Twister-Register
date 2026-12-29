/* Escuchas de la pestaña Extremos y marcas, por delegación en document.body. */
import * as E from '../../engine.ts';
import { T } from '../../i18n.ts';
import { ST } from '../../state.ts';
import { renderRight } from '../../panels.ts';
import { cellKey, markRejected } from '../../panels/focus.ts';
import { parseDec } from '../../panels/angles.ts';
import { endsUI } from '../../panels/study/ends.ts';
import { freeId } from '../../studystate.ts';
import { editExt } from '../edit.ts';
import { runEdit } from '../busy.ts';

const edit = (fn: Parameters<typeof editExt>[0]): void => editExt(fn, { scene: true });

function reject(t: HTMLInputElement): void {
  const key = cellKey(t), text = t.value;
  renderRight();
  if (key) markRejected(key, text, T('mtNaN'));
}

function onEnd(t: HTMLInputElement, w: 'a' | 'b', k: 'kind' | 'aFlat' | 'aEdge' | 'note'): void {
  let v: unknown = t.value;
  if (k === 'aFlat' || k === 'aEdge') {
    v = parseDec(t.value);
    if (v === null) { reject(t); return; }
  }
  edit(x => { x.ends = E.normEnds({ ...x.ends, [w]: { ...x.ends[w], [k]: v } }); });
}

function onMark(t: HTMLInputElement, id: string, k: keyof E.BarMark): void {
  let v: unknown = t.type === 'checkbox' ? t.checked : t.value;
  if (k === 'at' || k === 'off' || k === 'dia') {
    v = parseDec(t.value);
    if (v === null || (k !== 'off' && (v as number) < 0)) { reject(t); return; }
  }
  edit(x => { x.barMarks = E.normBarMarks(x.barMarks.map(m => (m.id === id ? { ...m, [k]: v } : m))); });
}

/** La marca nueva entra a 50 mm de la anterior, con su misma cara y medida. */
function add(kind: E.MarkKind): void {
  const list = ST.ext.barMarks;
  if (list.length >= E.BARMARKS_MAX) return;
  const last = list[list.length - 1];
  const id = freeId('m', list);
  edit(x => {
    x.barMarks = E.normBarMarks([...x.barMarks, {
      id, kind, name: '', at: last ? last.at + 50 : 50, from: last?.from ?? 'start', face: last?.face ?? 'T+', off: 0,
      dia: kind === 'hole' ? (last?.kind === 'hole' ? last.dia : 8) : 0, through: kind === 'hole', color: '#f0a02e', visible: true,
    }]);
  });
  document.querySelector<HTMLInputElement>(`#panes input[data-enm="${id}"][data-k="at"]`)?.focus();
}

function copies(src: E.BarMark, pitch: number, n: number): void {
  edit(x => {
    const list = [...x.barMarks];
    for (let k = 1; k <= n && list.length < E.BARMARKS_MAX; k++) {
      list.push({ ...src, id: freeId('m', list), at: src.at + k * pitch,
                  name: src.name ? `${src.name} ${k + 1}` : '' });
    }
    x.barMarks = E.normBarMarks(list);
  });
}

export function bindEnds(): void {
  document.body.addEventListener('change', e => {
    const t = e.target as HTMLInputElement, d = t.dataset;
    if (d.enk !== undefined) runEdit(() => onEnd(t, d.enk as 'a' | 'b', 'kind'));
    else if (d.enf !== undefined) runEdit(() => onEnd(t, d.enf as 'a' | 'b', d.k as 'aFlat' | 'aEdge'));
    else if (d.enn !== undefined) runEdit(() => onEnd(t, d.enn as 'a' | 'b', 'note'));
    else if (d.enm !== undefined) runEdit(() => onMark(t, d.enm!, d.k as keyof E.BarMark));
    else if (d.enp !== undefined) {
      if (d.enp === 'src') { endsUI.src = t.value; return; }
      const v = parseDec(t.value);
      if (v === null || v <= 0) { reject(t); return; }
      if (d.enp === 'pitch') endsUI.pitch = v;
      else endsUI.count = Math.min(E.BARMARKS_MAX, Math.max(1, Math.round(v)));
    }
  });

  document.body.addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-enadd],[data-endup],[data-endel],[data-enrep]');
    if (!b) return;
    const d = b.dataset, list = ST.ext.barMarks;
    if (d.enadd !== undefined) add(d.enadd as E.MarkKind);
    else if (d.endup !== undefined) {
      const src = list.find(m => m.id === d.endup);
      if (src) edit(x => { x.barMarks = E.normBarMarks([...x.barMarks, { ...src, id: freeId('m', x.barMarks), at: src.at + 20 }]); });
    } else if (d.endel !== undefined) edit(x => { x.barMarks = x.barMarks.filter(m => m.id !== d.endel); });
    else {
      const src = list.find(m => m.id === endsUI.src) || list[0];
      if (src) copies(src, endsUI.pitch, endsUI.count);
    }
  });
}
