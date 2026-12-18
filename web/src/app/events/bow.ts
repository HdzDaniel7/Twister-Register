/* --------------------------------------------------------------- pandeo --
   Edición directa sobre las dos vistas de la barra recta (panels/bow.ts):
     · tocar una zona vacía agrega un pandeo ahí, con la dirección de esa vista,
       y sigue como arrastre de su asa central;
     · el asa central sube y baja la flecha (relativa, con la exageración
       congelada: si se recalculara sola la asa no seguiría al dedo);
     · las asas cuadradas de los extremos cambian `at` y `len`.
   Pointer events, así que sirve igual con ratón y con dedo. Durante el arrastre
   solo se repintan las vistas; el paso de deshacer se apila UNA vez al soltar
   (commit() compara con la cima de la pila). */
import * as E from '../../engine.ts';
import { ST, bowChanged } from '../../state.ts';
import { rebuildScene } from '../../scene.ts';
import { renderLeft, renderRight } from '../../panels.ts';
import { T } from '../../i18n.ts';
import {
  bowUI, bowCur, bowGeo, repaintBowViews, syncBowTable, bowHover, BW, PAD_L,
} from '../../panels/bow.ts';
import { commit } from '../history.ts';

type Drag = {
  id: number; mode: 'a' | 'b' | 'c'; idx: number;
  y0: number; dev0: number; at0: number; len0: number;
  ex: number; kx: number; L: number; cap: Element | null;
};
let drag: Drag | null = null;

/** Coordenadas del puntero en unidades de la vista (viewBox). */
function toView(svg: Element, e: MouseEvent): { x: number; y: number } {
  const r = svg.getBoundingClientRect();
  const vb = (svg.getAttribute('viewBox') || `0 0 ${BW} 170`).split(/\s+/).map(Number);
  const sx = r.width ? vb[2] / r.width : 1, sy = r.height ? vb[3] / r.height : 1;
  return { x: (e.clientX - r.left) * sx, y: (e.clientY - r.top) * sy };
}

const r1 = (v: number): number => Math.round(v * 10) / 10;

function newProfile(): ReturnType<typeof bowCur> {
  const ids = ST.bow.profiles.map(p => p.id), id = E.nextBowId(ids);
  const p = E.normBowProfile({ id, name: T('bwDefName').replace('{n}', String(ids.length + 1)), items: [] }, ids.length);
  ST.bow.profiles.push(p);
  bowUI.sel = id;
  return p;
}

function onDown(e: PointerEvent): void {
  const tg = e.target as Element;
  const svg = tg.closest ? tg.closest('svg.bwsvg') : null;
  if (!svg || (e.button !== undefined && e.button > 0) || drag) return;
  const M = ST.model!;
  const kind = svg.getAttribute('data-bv');
  const pt = toView(svg, e);
  let p = bowCur();
  const g0 = bowGeo(p, M);
  const hg = tg.closest('[data-bg]');
  let mode: Drag['mode'], idx: number, dev0: number;
  if (hg && p) {
    const [m, i] = (hg.getAttribute('data-bg') || '').split(':');
    mode = m as Drag['mode']; idx = +i;
    if (!p.items[idx]) return;
    dev0 = p.items[idx].dev;
  } else {
    if (!p) p = newProfile()!;
    const s = Math.min(g0.L, Math.max(0, (pt.x - PAD_L) / g0.kx));
    const len = Math.round(Math.min(1000, Math.max(50, g0.L * 0.3)));
    const H = +((svg.getAttribute('viewBox') || '').split(/\s+/)[3] || 170);
    const v = (H / 2 + 2 - pt.y) / (g0.ex * g0.kx);
    const dev = (v < 0 ? -1 : 1) * Math.max(1, Math.abs(r1(v)));
    const it = E.newBowItem({
      dir: kind === 'face' ? 'W' : 'T', at: Math.round(Math.max(0, Math.min(g0.L - len, s - len / 2))),
      len: Math.min(len, Math.round(g0.L)), dev,
    });
    p.items.push(it);
    idx = p.items.length - 1; mode = 'c'; dev0 = it.dev;
  }
  const it = p.items[idx];
  bowUI.item = idx;
  bowUI.lock = g0.ex;
  drag = {
    id: e.pointerId, mode, idx, y0: pt.y, dev0, at0: it.at, len0: it.len,
    ex: g0.ex, kx: g0.kx, L: g0.L, cap: document.getElementById('bowv'),
  };
  try { drag.cap?.setPointerCapture?.(e.pointerId); } catch (_) { /* jsdom */ }
  e.preventDefault();
  repaintBowViews(); syncBowTable();
}

function onMove(e: PointerEvent): void {
  if (!drag) {
    const tg = e.target as Element;
    const svg = tg && tg.closest ? tg.closest('svg.bwsvg') : null;
    if (!svg) { if (document.querySelector('#bowviews .bwhv[visibility="visible"]')) bowHover(null); return; }
    const g = bowGeo(bowCur(), ST.model!);
    bowHover(Math.min(g.L, Math.max(0, (toView(svg, e).x - PAD_L) / g.kx)));
    return;
  }
  if (e.pointerId !== drag.id) return;
  const p = bowCur();
  const it = p && p.items[drag.idx];
  if (!p || !it) return;
  const svg = document.querySelector('#bowviews svg.bwsvg');
  if (!svg) return;
  const pt = toView(svg, e), d = drag;
  const s = Math.min(d.L, Math.max(0, (pt.x - PAD_L) / d.kx));
  const next = { ...it };
  if (d.mode === 'c') {
    next.dev = r1(d.dev0 + (d.y0 - pt.y) / (d.ex * d.kx));
  } else if (d.mode === 'a') {
    const b = d.len0 > 0 ? d.at0 + d.len0 : d.L;
    next.at = Math.round(Math.min(s, b - 10));
    if (d.len0 > 0) next.len = Math.round(b - next.at);
  } else {
    next.len = s >= d.L - 1 ? 0 : Math.max(10, Math.round(s - it.at));
  }
  Object.assign(it, E.normBowItem(next));
  repaintBowViews(); syncBowTable();
}

function onUp(e: PointerEvent): void {
  if (!drag || e.pointerId !== drag.id) return;
  try { drag.cap?.releasePointerCapture?.(e.pointerId); } catch (_) { /* nada */ }
  drag = null;
  bowUI.lock = 0;
  /* una vez, al soltar: el documento cambió o no, commit() lo decide */
  bowChanged();
  renderLeft(); renderRight(); rebuildScene();
  commit();
}

export function bindBow(): void {
  const b = document.body;
  b.addEventListener('pointerdown', onDown);
  b.addEventListener('pointermove', onMove);
  b.addEventListener('pointerup', onUp);
  b.addEventListener('pointercancel', onUp);
}
