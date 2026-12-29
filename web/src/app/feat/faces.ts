/* Clics y cambios de «Caras y planos» (data-fa*), el toque en el 3D y el
   resalte que sigue a la pestaña abierta. */
import * as E from '../../engine.ts';
import { ST, REF } from '../../state.ts';
import { T } from '../../i18n.ts';
import { study, studyUI, freeId } from '../../studystate.ts';
import { editExt } from '../edit.ts';
import { renderRight } from '../../panels.ts';
import { rebuildScene } from '../../scene.ts';
import { parseDec } from '../../panels/angles.ts';
import { pairRows, pairDraft, SHOWS, showOk } from '../../panels/study/faces.ts';
import { barsMatrix } from '../../panels/study/sections.ts';
import { newSection, copyMatrix, csvMatrix } from './sections.ts';
import { setOnFace } from '../../scene/feat/faces.ts';

const repaint = (): void => { renderRight(); rebuildScene(); };

/** Un toque en el 3D: a la ranura armada, y si no, A y B alternando. */
function tapped(ref: E.PlaneRef): void {
  const which = studyUI.pick || studyUI.next;
  studyUI[which] = ref;
  studyUI.next = which === 'a' ? 'b' : 'a';
  studyUI.pick = null;
  repaint();
}

/** El par con lo que hay en pantalla. */
function draft(id: string): E.StudyPair {
  const num = parseDec(studyUI.target), tol = parseDec(studyUI.tol);
  return {
    id, name: studyUI.name.slice(0, 80), a: { ...studyUI.a! }, b: { ...studyUI.b! }, show: studyUI.show,
    target: num, tol: tol !== null && tol >= 0 ? tol : null,
  };
}

function click(action: string): void {
  const [act, arg] = action.split(':');
  const n = REF().base.bends.length;
  switch (act) {
    case 'pick': {
      const w = arg as 'a' | 'b';
      studyUI.pick = studyUI.pick === w ? null : w;
      renderRight();
      return;
    }
    case 'show':
      if (SHOWS.includes(arg as E.PairShow)) studyUI.show = arg as E.PairShow;
      repaint();
      return;
    case 'swap': [studyUI.a, studyUI.b] = [studyUI.b, studyUI.a]; repaint(); return;
    case 'ends':
      studyUI.a = { leg: 0, face: 'T+' }; studyUI.b = { leg: n, face: 'T+' };
      studyUI.pair = '';
      repaint();
      return;
    case 'between': {
      const { a, b } = studyUI;
      if (!a || !b) return;
      const lo = Math.min(a.leg, b.leg), hi = Math.max(a.leg, b.leg);
      ST.tab = 'ssec';
      editExt(x => {
        newSection(x.study, Array.from({ length: hi - lo }, (_, k) => ({ i: lo + k, k: 1 })));
      }, { scene: true });
      /* la barra de pestañas también cambia */
      document.querySelector<HTMLElement>('#tabs [data-t="ssec"]')?.click();
      return;
    }
    case 'save': case 'update': {
      if (!studyUI.a || !studyUI.b) return;
      if (!showOk(studyUI.show, REF().base.section.kind === 'round')) studyUI.show = 'angle';
      editExt(x => {
        const list = x.study.pairs;
        const i = list.findIndex(p => p.id === studyUI.pair);
        if (act === 'update' && i >= 0) list[i] = draft(list[i].id);
        else {
          studyUI.pair = freeId('p', list);
          list.push(draft(studyUI.pair));
        }
      }, { scene: true });
      return;
    }
    case 'open': {
      const p = study().pairs.find(x => x.id === arg);
      if (p) { pairDraft(p); repaint(); }
      return;
    }
    case 'del':
      if (studyUI.pair === arg) studyUI.pair = '';
      editExt(x => { x.study.pairs = x.study.pairs.filter(p => p.id !== arg); }, { scene: true });
      return;
    case 'copy': copyMatrix(barsMatrix(pairRows()), 'data-fa'); return;
    case 'csv': csvMatrix(barsMatrix(pairRows()), T('fac_pairs')); return;
  }
}

function change(field: string, raw: string): void {
  const [f, which] = field.split(':');
  const n = REF().base.bends.length;
  if (f === 'bar') { studyUI.bar = raw; repaint(); return; }
  if (f === 'leg') {
    const w = which as 'a' | 'b';
    if (raw === '') return;
    const leg = +raw;
    let face: E.FaceId = studyUI[w]?.face || 'T+';
    if ((face === 'C0' && leg !== 0) || (face === 'C1' && leg !== n)) face = 'T+';
    studyUI[w] = { leg, face };
    repaint();
    return;
  }
  if (f === 'face') {
    const w = which as 'a' | 'b';
    if (studyUI[w]) { studyUI[w] = { leg: studyUI[w]!.leg, face: raw as E.FaceId }; repaint(); }
  }
}

/** Escuchas propias de esta función, por delegación en document.body. */
export function bindFaces(): void {
  setOnFace(tapped);
  document.body.addEventListener('click', e => {
    const el = e.target as HTMLElement;
    const t = el.closest<HTMLElement>('[data-fa]');
    if (t && ST.mode === 'study') { click(t.dataset.fa!); return; }
    /* cambiar de pestaña no reconstruye la escena, y lo resaltado es de la
       pestaña abierta; va después de click.ts, así que ST.tab ya es la nueva */
    if (ST.mode === 'study' && el.closest('[data-t]')) { studyUI.pick = null; rebuildScene(); }
  });
  const field = (e: Event): void => {
    const t = e.target as HTMLInputElement;
    const f = t.dataset?.faf;
    if (f === undefined) return;
    /* nombre, meta y tolerancia son borrador: se apuntan sin repintar */
    if (f === 'name' || f === 'target' || f === 'tol') studyUI[f] = t.value;
    else if (e.type === 'change') change(f, t.value);
  };
  document.body.addEventListener('input', field);
  document.body.addEventListener('change', field);
}
