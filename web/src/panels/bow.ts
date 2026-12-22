/* =========================================================================
   PESTAÑA DISEÑO › PANDEO — el material llega curvo ANTES de doblar.

   Dos vistas de la barra RECTA, una sobre otra y alineadas en mm:
     · «desde la cara»  — se mira la cara ancha; se ve el desvío CONTRA EL CANTO
       (dirección 'W', eje z local, `w`/`wc` de E.bowRaw);
     · «desde el canto» — se mira de canto; se ve el desvío CONTRA LA CARA
       (dirección 'T', eje y local, `t`/`tc`).
   El desvío va EXAGERADO (el mismo factor en las dos vistas, siempre rotulado);
   la sección se dibuja a escala real, con un mínimo para que se vea.

   El asistente de cuatro pasos (¿Dónde? ¿Hacia dónde? ¿Qué forma? ¿Cuánto?)
   escribe vía app/bowedit.ts; la edición directa (arrastrar asas; tocar una
   zona vacía NO crea nada) vive en app/events/bow.ts; aquí solo se pinta. Durante el arrastre se repinta solo
   `#bowviews` (repaintBowViews) y el paso de deshacer se apila al soltar.
   `bowUI` es borrador de interfaz: no va en ST, ni al JSON, ni al deshacer.
   ========================================================================= */
import * as E from '../engine.ts';
import { T } from '../i18n.ts';
import type { Model, BowProfile, BowItem, BowDir } from '../types.ts';
import { ST } from '../state.ts';
import { bowUI, bowCur, bowSel, bowDrafts, itemSign } from '../bowstate.ts';
import { $, esc, nx, fx, fold } from './fmt.ts';

export { bowUI, bowCur };

/** Ancho del lienzo SVG (unidades de vista) y márgenes. */
export const BW = 1000, PAD_L = 34, PAD_R = 14;
const H_NORMAL = 170, H_SOLO = 300;
export const EXAG_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];

/* ----------------------------------------------------------- geometría */
export type BowGeo = {
  L: number; kx: number; ex: number; auto: number;
  raw: ReturnType<typeof E.bowRaw>;
};

export function bowGeo(p: BowProfile | null, M: Model): BowGeo {
  const L = Math.max(1, E.developedLength(M));
  const raw = E.bowRaw(p ? p.items : [], L, 1);
  const kx = (BW - PAD_L - PAD_R) / L;
  const mx = Math.max(3, ...[raw.t, raw.w, raw.tc, raw.wc].map(a =>
    a.reduce((m, v) => Math.max(m, Math.abs(v)), 0)));
  const want = 0.25 * H_NORMAL / (mx * kx);
  let auto = 1;
  for (const s of EXAG_STEPS) if (s <= want) auto = s;
  const ex = bowUI.lock || bowUI.exag || auto;
  return { L, kx, ex, auto, raw };
}

const devArr = (g: BowGeo, dir: BowDir): number[] =>
  bowUI.ref === 'chord' ? (dir === 'W' ? g.raw.wc : g.raw.tc) : (dir === 'W' ? g.raw.w : g.raw.t);

function valAt(arr: number[], s: number, g: BowGeo): number {
  const n = arr.length - 1;
  const u = Math.min(n, Math.max(0, s / g.L * n));
  const i = Math.min(n - 1, Math.floor(u)), f = u - i;
  return arr[i] + (arr[i + 1] - arr[i]) * f;
}

const f1 = (v: number): string => (Math.round(v * 10) / 10).toString();

/* --------------------------------------------------------------- vistas */
function viewSvg(kind: 'face' | 'edge', g: BowGeo, p: BowProfile | null, M: Model): string {
  const dir: BowDir = kind === 'face' ? 'W' : 'T';
  const H = bowUI.solo === kind ? H_SOLO : H_NORMAL, y0 = H / 2 + 2;
  const px = (s: number): number => PAD_L + s * g.kx;
  const py = (v: number): number => y0 - v * g.ex * g.kx;
  const arr = devArr(g, dir), n = arr.length;
  const items: BowItem[] = p ? p.items : [];
  const dim = dir === 'W' ? M.section.width : M.section.thickness;
  const half = Math.max(2.5, dim / 2 * g.kx);
  const ki = dir === 'T' ? 0 : 1;

  /* eje coloreado por |curvatura| */
  const ks: number[] = [];
  for (let i = 0; i < n - 1; i++) ks.push(Math.abs(E.bowCurv(items, (g.raw.s[i] + g.raw.s[i + 1]) / 2, g.L)[ki]));
  const kmax = ks.reduce((m, v) => Math.max(m, v), 0);
  const lv = ['', '', '', '', '', ''];
  for (let i = 0; i < n - 1; i++) {
    const l = kmax > 0 ? Math.min(5, Math.floor(ks[i] / kmax * 5.99)) : 0;
    lv[l] += `M${px(g.raw.s[i]).toFixed(1)} ${py(arr[i]).toFixed(1)}L${px(g.raw.s[i + 1]).toFixed(1)} ${py(arr[i + 1]).toFixed(1)}`;
  }
  const axis = lv.map((d, l) => d
    ? `<path d="${d}" fill="none" stroke="hsl(${210 - l * 40} ${40 + l * 9}% ${60 - l * 2}%)" stroke-width="2.2" stroke-linecap="round"/>` : '').join('');

  /* la barra con su grosor */
  const idx: number[] = [];
  for (let i = 0; i < n; i += 3) idx.push(i);
  if (idx[idx.length - 1] !== n - 1) idx.push(n - 1);
  const top = idx.map(i => `${px(g.raw.s[i]).toFixed(1)},${(py(arr[i]) - half).toFixed(1)}`);
  const bot = idx.slice().reverse().map(i => `${px(g.raw.s[i]).toFixed(1)},${(py(arr[i]) + half).toFixed(1)}`);
  const band = `<polygon class="bnd" points="${top.concat(bot).join(' ')}"/>`;

  /* escala en mm, abajo */
  const want = g.L / 8;
  const stepMm = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000].find(v => v >= want) || 10000;
  let ticks = '';
  for (let s = 0; s <= g.L + 1e-6; s += stepMm)
    ticks += `<line class="brk" x1="${px(s).toFixed(1)}" x2="${px(s).toFixed(1)}" y1="${H - 14}" y2="${H - 10}"/>`
      + `<text x="${px(s).toFixed(1)}" y="${H - 2}" text-anchor="middle">${Math.round(s)}</text>`;

  /* estaciones de doblez */
  const brk = E.bendStations(M).map((s, i) =>
    `<line class="brk" x1="${px(s).toFixed(1)}" x2="${px(s).toFixed(1)}" y1="14" y2="${H - 16}"/>`
    + `<text x="${px(s).toFixed(1)}" y="11" text-anchor="middle">B${i + 1}</text>`).join('');

  /* reglas locales, cotas y asas de los pandeos de ESTA vista */
  let rules = '', handles = '', j = 0;
  items.forEach((it, idx2) => {
    if (it.dir !== dir) return;
    const [a, b] = E.bowSpan(it, g.L);
    const ya = py(valAt(arr, a, g)), yb = py(valAt(arr, b, g));
    const xa = px(a), xb = px(b);
    const sel = idx2 === bowUI.item;
    const yd = H - 36 - (j % 3) * 9; j++;
    rules += `<line class="rul" x1="${xa.toFixed(1)}" y1="${ya.toFixed(1)}" x2="${xb.toFixed(1)}" y2="${yb.toFixed(1)}"/>`
      + `<line class="dim" x1="${xa.toFixed(1)}" x2="${xb.toFixed(1)}" y1="${yd}" y2="${yd}"/>`
      + `<line class="dim" x1="${xa.toFixed(1)}" x2="${xa.toFixed(1)}" y1="${yd - 3}" y2="${yd + 3}"/>`
      + `<line class="dim" x1="${xb.toFixed(1)}" x2="${xb.toFixed(1)}" y1="${yd - 3}" y2="${yd + 3}"/>`
      + `<text x="${((xa + xb) / 2).toFixed(1)}" y="${yd - 3}" text-anchor="middle">${f1(b - a)} mm</text>`;
    const sh = it.shape === 's' ? a + (b - a) / 4 : (a + b) / 2;
    const cx = px(sh), cy = py(valAt(arr, sh, g));
    const cls = sel ? ' sel' : '';
    handles += `<circle class="hit" data-bg="c:${idx2}" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="15"/>`
      + `<circle class="hd${cls}" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="5"/>`
      + `<text x="${(cx + 9).toFixed(1)}" y="${(cy - 7).toFixed(1)}">${it.dev > 0 ? '+' : ''}${f1(it.dev)}</text>`
      + `<rect class="hit" data-bg="a:${idx2}" x="${(xa - 12).toFixed(1)}" y="${(ya - 12).toFixed(1)}" width="24" height="24"/>`
      + `<rect class="hd${cls}" x="${(xa - 3.5).toFixed(1)}" y="${(ya - 3.5).toFixed(1)}" width="7" height="7"/>`
      + `<rect class="hit" data-bg="b:${idx2}" x="${(xb - 12).toFixed(1)}" y="${(yb - 12).toFixed(1)}" width="24" height="24"/>`
      + `<rect class="hd${cls}" x="${(xb - 3.5).toFixed(1)}" y="${(yb - 3.5).toFixed(1)}" width="7" height="7"/>`;
  });

  /* arcos de doblez sombreados: ahí el pandeo no actúa */
  const zones = E.bowZones(M).bends.map(([c, d]) =>
    `<rect class="bz" x="${px(c).toFixed(1)}" y="14" width="${Math.max(1.5, (d - c) * g.kx).toFixed(1)}" height="${H - 30}"/>`).join('');

  return `<svg class="bwsvg" data-bv="${kind}" viewBox="0 0 ${BW} ${H}" role="img"
      aria-label="${esc(T(kind === 'face' ? 'bwViewFace' : 'bwViewEdge'))}">
    ${zones}${brk}${ticks}
    <line class="ref" x1="${px(0)}" x2="${px(g.L).toFixed(1)}" y1="${y0}" y2="${y0}"/>
    ${band}${axis}${rules}${handles}
    <text class="ex" x="2" y="11">×${g.ex}</text>
    <g class="bwhv" visibility="hidden"><line x1="0" x2="0" y1="0" y2="${H}"/><text x="0" y="24"></text></g>
  </svg>`;
}

function caption(kind: 'face' | 'edge'): string {
  const isFace = kind === 'face';
  return `<div class="bwcap"><b>${T(isFace ? 'bwViewFace' : 'bwViewEdge')}</b>
    <span>· ${T(isFace ? 'bwAgainstEdge' : 'bwAgainstFace')}</span><span class="grow"></span>
    <button class="btn sm" data-a="bowsolo_${kind}">${T(bowUI.solo === kind ? 'bwBoth' : 'bwSolo')}</button></div>`;
}

/** El contenido de #bowviews: las dos vistas (o una) con su rótulo. */
export function bowViewsHtml(): string {
  const M = ST.model!, p = bowCur(), g = bowGeo(p, M);
  const order: ('face' | 'edge')[] = bowUI.swap ? ['edge', 'face'] : ['face', 'edge'];
  const kinds = bowUI.solo ? [bowUI.solo] : order;
  return kinds.map(k => caption(k) + viewSvg(k, g, p, M)).join('')
    + `<div class="hintline">${T('bwScaleNote').replace('{n}', String(g.ex))}</div>`;
}

/** Repinta solo las vistas (arrastre): no toca la tabla ni los campos. */
export function repaintBowViews(): void {
  const h = $('#bowviews');
  if (h) h.innerHTML = bowViewsHtml();
}

/** Pasa a la tabla y a los pasos lo que cambió el arrastre, sin repintarlos. */
export function syncBowTable(): void {
  const p = bowCur();
  if (!p) return;
  const act = document.activeElement;
  const si = bowSel(), cur = si >= 0 ? p.items[si] : null;
  if (cur) {
    const M = ST.model!, L = Math.max(1, E.developedLength(M)), [a, b] = E.bowSpan(cur, L);
    const set = (k: string, v: number): void => {
      const el = document.querySelector(`#panes [data-bq="${k}"]`) as HTMLInputElement | null;
      if (el && el !== act) el.value = nx(v, 0, 2);
    };
    set('from', bowUI.from === 'end' ? L - a : a);
    set('to', bowUI.from === 'end' ? L - b : b);
    set('dev', Math.abs(cur.dev));
    const ms = $('#bowmeasure');
    if (ms) ms.innerHTML = measureSvg(cur, b - a);
    const wh = $('#bowwhere');
    if (wh) wh.innerHTML = whereSvg(M, cur);
  }
  p.items.forEach((it, i) => {
    for (const [k, v] of [['at', it.at], ['len', it.len], ['dev', it.dev]] as [string, number][]) {
      const el = document.querySelector(`#panes [data-bi="${i}"][data-k="${k}"]`) as HTMLInputElement | null;
      if (el && el !== act) el.value = k === 'len' && !v ? '' : nx(v, k === 'dev' ? 1 : 0, 2);
    }
  });
}

/* ---------------------------------------------------------- cursor / dedo */
/** Sección transversal con el centro desplazado en la abscisa `s`. */
export function secHtml(s: number | null): string {
  const M = ST.model!, w = M.section.width || 1, t = M.section.thickness || 1;
  if (s === null) return `<span class="v-dim">${T('bwHover')}</span>`;
  const g = bowGeo(bowCur(), M);
  const y = valAt(bowUI.ref === 'chord' ? g.raw.tc : g.raw.t, s, g);
  const z = valAt(bowUI.ref === 'chord' ? g.raw.wc : g.raw.w, s, g);
  const sc = Math.min(100 / w, 50 / t), cx = 70, cy = 40;
  const sg = (v: number): string => (v > 0 ? '+' : '') + v.toFixed(2);
  return `<svg class="bwsecsvg" viewBox="0 0 140 80" width="140" height="80" aria-hidden="true">
      <rect x="${cx - w * sc / 2}" y="${cy - t * sc / 2}" width="${w * sc}" height="${t * sc}" class="bwsecr"/>
      <path d="M${cx - 4} ${cy}h8M${cx} ${cy - 4}v8" class="bwsecx"/>
      <circle cx="${(cx + z * sc).toFixed(1)}" cy="${(cy - y * sc).toFixed(1)}" r="3.5" class="bwsecd"/></svg>
    <div><b>s = ${Math.round(s)} mm</b><br>y (${T('bwDirT')}) = ${sg(y)} mm<br>z (${T('bwDirW')}) = ${sg(z)} mm</div>`;
}

/** Línea vertical y rótulo en las dos vistas, y la sección. `null` = esconder. */
export function bowHover(s: number | null): void {
  const sec = $('#bowsec');
  if (sec) sec.innerHTML = secHtml(s);
  document.querySelectorAll('#bowviews .bwhv').forEach(gEl => {
    if (s === null) { gEl.setAttribute('visibility', 'hidden'); return; }
    const g = bowGeo(bowCur(), ST.model!), x = PAD_L + s * g.kx;
    gEl.setAttribute('visibility', 'visible');
    const ln = gEl.querySelector('line'), tx = gEl.querySelector('text');
    if (ln) { ln.setAttribute('x1', x.toFixed(1)); ln.setAttribute('x2', x.toFixed(1)); }
    if (tx) { tx.setAttribute('x', (x + 4).toFixed(1)); tx.textContent = `s=${Math.round(s)}`; }
  });
}


/* ======================================================= el asistente ===== */
const f0 = (v: number): string => String(Math.round(v));
const sgnTxt = (s: number): string => (s < 0 ? '−' : '+');

/** Dibujo de la sección con la flecha hacia donde apunta la panza. y local =
 *  espesor (arriba), z local = ancho (a la derecha), como en el cursor. */
function dirIcon(dir: BowDir, sg: 1 | -1): string {
  const x0 = 12, x1 = 32, y0 = 17, y1 = 27, cx = 22, cy = 22;
  const arrow = dir === 'T'
    ? (sg > 0 ? `M${cx} ${y0}V3M${cx - 4} 8l4-5 4 5` : `M${cx} ${y1}V41M${cx - 4} 36l4 5 4-5`)
    : (sg > 0 ? `M${x1} ${cy}H42M37 ${cy - 4}l5 4-5 4` : `M${x0} ${cy}H2M7 ${cy - 4}l-5 4 5 4`);
  /* la cara hacia la que va la panza, más gruesa */
  const edge = dir === 'T'
    ? (sg > 0 ? `M${x0} ${y0}H${x1}` : `M${x0} ${y1}H${x1}`)
    : (sg > 0 ? `M${x1} ${y0}V${y1}` : `M${x0} ${y0}V${y1}`);
  return `<svg class="bwi" viewBox="0 0 44 44" width="34" height="34" aria-hidden="true">
    <rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" class="bwi-f"/>
    <path d="${edge}" class="bwi-e"/><path d="${arrow}" class="bwi-a"/></svg>`;
}

/** Dibujo de la forma, con la regla (línea punteada) entre los apoyos. */
function shapeIcon(sh: BowItem['shape']): string {
  const d = sh === 'arc' ? 'M4 22Q22-4 40 22'
    : sh === 's' ? 'M4 14Q13 0 22 14T40 14'
    : 'M3 22H12C16 22 15 8 22 8C29 8 28 22 32 22H41';
  const y = sh === 's' ? 14 : 22;
  return `<svg class="bwi" viewBox="0 0 44 28" width="44" height="28" aria-hidden="true">
    <path d="M4 ${y}H40" class="bwi-r"/><path d="${d}" class="bwi-c"/></svg>`;
}

/** Etiqueta corta de un pandeo para su ficha: «R2 · Canto + · C · 2.0 mm». */
export function bowChipLabel(it: BowItem, idx: number, Z: E.BowZones): string {
  const [a, b] = E.bowSpan(it, Z.total);
  const leg = E.bowLegOf(Z, a, b);
  const where = leg >= 0 ? `R${leg + 1}` : (a < 0.5 && b >= Z.total - 0.5) ? T('bwWhole') : `${f0(a)}–${f0(b)}`;
  const sg = itemSign(idx, it);
  const sh = it.shape === 'arc' ? T('bwShArc') : it.shape === 's' ? T('bwShS') : T('bwShBump');
  return `${where} · ${T(it.dir === 'T' ? 'bwDirT' : 'bwDirW')} ${sgnTxt(sg)} · ${sh} · ${f1(Math.abs(it.dev))} mm`;
}

/** Diagrama de la barra estirada, a escala, con R1… y B1… alternados. Tocar
 *  una recta la elige entera; el tramo elegido va debajo. */
export function whereSvg(M: Model, it: BowItem): string {
  const Z = E.bowZones(M), L = Math.max(1, Z.total);
  const kx = (BW - PAD_L - PAD_R) / L, px = (s: number): number => PAD_L + s * kx;
  const [a, b] = E.bowSpan(it, L);
  const yb = 48, hb = 28, H = 128;
  let legs = '', hits = '', bends = '';
  Z.legs.forEach(([c, d], i) => {
    if (d - c <= 0.01) return;
    const w = Math.max(1.5, (d - c) * kx);
    const on = Math.min(b, d) - Math.max(a, c) > 0.01;
    legs += `<rect class="wl${on ? ' on' : ''}" x="${px(c).toFixed(1)}" y="${yb}" width="${w.toFixed(1)}" height="${hb}"/>`;
    if (w >= 40) legs += `<text class="wr" x="${(px(c) + w / 2).toFixed(1)}" y="${yb + hb / 2 + 8}" text-anchor="middle">R${i + 1}</text>`;
    const hw = Math.max(w, 44);
    hits += `<rect class="hit" data-bpl="${i}" x="${(px(c) + w / 2 - hw / 2).toFixed(1)}" y="${yb - 4}" width="${hw.toFixed(1)}" height="${hb + 8}"><title>R${i + 1}</title></rect>`;
  });
  Z.bends.forEach(([c, d], i) => {
    const w = Math.max(1.5, (d - c) * kx);
    bends += `<rect class="bz" x="${px(c).toFixed(1)}" y="${yb - 6}" width="${w.toFixed(1)}" height="${hb + 12}"/>`
      + `<text class="wb" x="${(px(c) + w / 2).toFixed(1)}" y="${yb - (i % 2 ? 32 : 10)}" text-anchor="middle">B${i + 1}</text>`;
  });
  const xa = px(a), xb = px(b), mid = Math.min(BW - 200, Math.max(200, (xa + xb) / 2));
  const span = `<rect class="wsp" x="${xa.toFixed(1)}" y="${yb + hb + 12}" width="${Math.max(2, xb - xa).toFixed(1)}" height="9"/>`
    + `<text class="ws" x="${mid.toFixed(1)}" y="${H - 6}" text-anchor="middle">${f0(a)} → ${f0(b)} mm  (L = ${f0(b - a)})</text>`;
  const cross = E.bowCrossed(Z, a, b);
  const hatch = cross.map(i => `<rect class="bzx" x="${px(Z.bends[i][0]).toFixed(1)}" y="${yb + hb + 8}" width="${Math.max(1.5, (Z.bends[i][1] - Z.bends[i][0]) * kx).toFixed(1)}" height="17"/>`).join('');
  return `<svg class="bwwhere" viewBox="0 0 ${BW} ${H}" role="img" aria-label="${esc(T('bwStep1'))}">
    ${bends}${legs}${span}${hatch}${hits}</svg>`;
}

/** Dibujo que explica la medida: la regla apoyada en los extremos del tramo y
 *  la flecha en el centro del arco (S: en el centro de cada lóbulo). */
export function measureSvg(it: BowItem, span: number): string {
  const W = 300, H = 118, x0 = 22, x1 = 278, yc = 54, amp = 30;
  const r = E.bowRaw([E.newBowItem({ shape: it.shape, at: 0, len: Math.max(1, span), dev: 1 })],
    Math.max(1, span), 1, Math.max(0.5, span / 120));
  const mx = r.tc.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
  const X = (i: number): number => x0 + (x1 - x0) * i / (r.tc.length - 1);
  const Y = (i: number): number => yc - r.tc[i] / mx * amp;
  const curve = r.tc.map((_, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(i).toFixed(1)}`).join('');
  const at = it.shape === 's' ? [0.25, 0.75] : [0.5];
  const d = Math.abs(it.dev);
  const marks = at.map((u, k) => {
    const i = Math.round(u * (r.tc.length - 1)), x = X(i), y = Y(i);
    return `<path d="M${x.toFixed(1)} ${yc}V${y.toFixed(1)}" class="bwm-d"/>`
      + `<path d="M${(x - 4).toFixed(1)} ${y.toFixed(1)}h8M${(x - 4).toFixed(1)} ${yc}h8" class="bwm-d"/>`
      + `<text x="${(k && it.shape === 's' ? x - 7 : x + 7).toFixed(1)}" y="${((y + yc) / 2 + 4).toFixed(1)}" text-anchor="${k && it.shape === 's' ? 'end' : 'start'}" class="bwm-t">${k && it.shape === 's' ? '−' : ''}${f1(d)} mm</text>`;
  }).join('');
  return `<svg class="bwmeas" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(T('bwMeasAria'))}">
    <path d="M${x0} ${yc}H${x1}" class="bwm-r"/>
    <path d="M${x0} ${yc - 8}V${yc + 8}M${x1} ${yc - 8}V${yc + 8}" class="bwm-r"/>
    <path d="${curve}" class="bwm-c"/>${marks}
    <text x="${x0}" y="${yc + 24}" class="bwm-t">${T('bwMeasRule')}</text>
    <path d="M${x0} ${H - 18}H${x1}M${x0} ${H - 22}v8M${x1} ${H - 22}v8" class="bwm-d"/>
    <text x="${W / 2}" y="${H - 4}" text-anchor="middle" class="bwm-t">L = ${f0(span)} mm</text></svg>`;
}

const tf = (attrs: string, val: string, neg = false): string =>
  `<input type="text" inputmode="decimal" ${neg ? 'data-neg' : ''} ${attrs} value="${esc(val)}">`;

function itemRows(p: BowProfile): string {
  const sel = (i: number, k: string, cur: string, opts: [string, string][]): string =>
    `<select data-bi="${i}" data-k="${k}">${opts.map(([v, l]) =>
      `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  return p.items.map((it, i) => `<tr data-bs="${i}" class="${i === bowSel() ? 'bwsel' : ''}">
    <td>${sel(i, 'dir', it.dir, [['T', T('bwDirT')], ['W', T('bwDirW')]])}</td>
    <td>${sel(i, 'shape', it.shape, [['arc', T('bwShArc')], ['s', T('bwShS')], ['bump', T('bwShBump')]])}</td>
    <td>${tf(`data-bi="${i}" data-k="at"`, nx(it.at, 0, 2))}</td>
    <td>${tf(`data-bi="${i}" data-k="len"`, it.len ? nx(it.len, 0, 2) : '')}</td>
    <td>${tf(`data-bi="${i}" data-k="dev"`, nx(it.dev, 1, 2), true)}</td>
    <td><button class="xbtn" data-bx="${i}" title="${esc(T('del'))}" aria-label="${esc(T('del'))}">✕</button></td></tr>`).join('');
}

const rng = (a: number | null, b: number | null, c: number | null, n: number, sg = false): string => {
  const v = [a, b, c].filter((x): x is number => x != null);
  if (!v.length) return '—';
  const lo = Math.min(...v), hi = Math.max(...v);
  const m = (x: number): string => sg && x > 0 ? '+' + x.toFixed(n) : x.toFixed(n);
  return `<span class="v-dim">[${m(lo)} … ${m(hi)}]</span>`;
};
const sg2 = (v: number | null, n = 2): string => v == null ? '—' : (v > 0 ? '+' : '') + v.toFixed(n);

/** Una línea: el doblez cuyo ángulo aparente cambia más y la punta, tal como
 *  los vería el escáner (E.bowScan, cabo alineado por mejor ajuste). */
function resultLine(p: BowProfile, mid: E.BowScan | null): string {
  if (!mid) return `<div class="hintline">${T('bwNoDev')}</div>`;
  let bi = -1, bm = 0.005;
  mid.rows.forEach((r, i) => { if (r.dInt != null && Math.abs(r.dInt) > bm) { bm = Math.abs(r.dInt); bi = i; } });
  const tip = fx(mid.tipResid, 1);
  const txt = bi >= 0
    ? T('bwResBend').replace('{b}', 'B' + (bi + 1)).replace('{v}', sg2(mid.rows[bi].dInt, 2)).replace('{t}', tip)
    : T('bwResNone').replace('{t}', tip);
  return `<div class="bwres" role="status"><b>${T('bwResult')}</b> ${txt}</div>`;
}

/** Lo que vería el escáner con este material (principal) y los
 *  desplazamientos con el cabo inicial fijo (secundario). */
function effect(M: Model, p: BowProfile, mid: E.BowScan | null): string {
  if (!mid) return `<div class="hintline">${T('bwNoDev')}</div>`;
  const k = (p.spread || 0) / 100;
  const sc = (f: number) => E.bowScan(M, E.bowItemsOf(p, f));
  const lo = sc(Math.max(0, 1 - k)), hi = sc(1 + k);
  const rows = mid.rows.map((r, i) => `<tr><td>B${i + 1}</td>
    <td>${sg2(r.dInt)} ${rng(lo.rows[i].dInt, r.dInt, hi.rows[i].dInt, 2, true)}</td>
    <td>${sg2(r.dRot)}</td>
    <td>${fx(r.resid, 2)} ${rng(lo.rows[i].resid, r.resid, hi.rows[i].resid, 2)}</td></tr>`).join('');
  const bd = E.bowBand(M, p)!;
  const fixedRows = bd.mid.bends.map((b, i) => `<tr><td>B${i + 1}</td><td>${fx(b.mag, 2)}</td>
    <td>${fx(bd.lo.bends[i].mag, 2)} … ${fx(bd.hi.bends[i].mag, 2)}</td></tr>`).join('')
    + `<tr><td>${T('bwTip')}</td><td>${fx(bd.mid.tip.mag, 2)}</td>
    <td>${fx(bd.lo.tip.mag, 2)} … ${fx(bd.hi.tip.mag, 2)}</td></tr>`;
  const sag = E.bowSagOf(E.bowItemsOf(p, 1)!, Math.max(1, E.developedLength(M)));
  return `<div class="tw"><table><thead><tr><th scope="col">${T('bwColBend')}</th>
      <th scope="col">${T('bwColInt')} <span class="u">(°)</span></th>
      <th scope="col">${T('bwColRot')} <span class="u">(°)</span></th>
      <th scope="col">${T('bwColResid')} <span class="u">(mm)</span></th></tr></thead>
    <tbody>${rows}
    <tr><td>${T('bwTip')}</td><td></td><td></td><td>${fx(mid.tipResid, 2)} ${rng(lo.tipResid, mid.tipResid, hi.tipResid, 2)}</td></tr>
    <tr><td>${T('bwMax')}</td><td></td><td></td><td>${fx(mid.maxResid, 2)} ${rng(lo.maxResid, mid.maxResid, hi.maxResid, 2)}</td></tr>
    </tbody></table></div>
    <div class="hintline">${T('bwScanNote')}</div>
    <div class="hintline">${T('bwSag')}: ${T('bwDirT')} ${sg2(sag.T)} mm · ${T('bwDirW')} ${sg2(sag.W)} mm</div>
    ${fold('bowfixed', T('bwFixed'), `<div class="tw"><table><thead><tr><th scope="col">${T('bwColBend')}</th>
      <th scope="col">${T('bwFixedMid')} <span class="u">(mm)</span></th>
      <th scope="col">${T('bwFixedBand')} <span class="u">(mm)</span></th></tr></thead>
      <tbody>${fixedRows}</tbody></table></div><div class="hintline">${T('bwFixedNote')}</div>`)}`;
}

/** Lecturas de regla: tabla en borrador, «Proponer» y su resultado. */
function rulesBody(it: BowItem, idx: number, span: number): string {
  const rows = bowUI.reads.map((r, i) => `<tr>
    <td>${tf(`data-bq="rx" data-k="${i}"`, r.x)}</td>
    <td>${tf(`data-bq="rg" data-k="${i}"`, r.g, true)}</td>
    <td><button class="xbtn" data-a="bowrd_del:${i}" title="${esc(T('del'))}" aria-label="${esc(T('del'))}">✕</button></td></tr>`).join('');
  const sh = (s: string): string => s === 'arc' ? T('bwShArc') : s === 's' ? T('bwShS') : T('bwShBump');
  const sg = itemSign(idx, it);
  const f = bowUI.fit;
  let res = '';
  if (f) {
    if (!f.best) res = `<div class="warnbox mt6">${T(f.why === 'flat' ? 'bwFitFlat' : 'bwFitFew')}</div>`;
    else {
      const o = (x: E.BowFitOne): string => `${sh(x.shape)} ${f1(Math.abs(x.dev))} mm (RMS ${fx(x.rms, 2)})`;
      res = `<div class="bwres mt6" role="status"><b>${T('bwFitBest')}</b> ${sh(f.best.shape)} · ${f1(Math.abs(f.best.dev))} mm
          · RMS ${fx(f.best.rms, 2)} mm
        <div class="hintline">${T('bwFitOthers')}: ${f.others.map(o).join(' · ')}</div>
        ${f.reliable ? '' : `<div class="v-warn">${T('bwFitWeak')}</div>`}
        <button class="btn bwbtn mt6" data-a="bowuse">${T('bwFitUse')}</button></div>`;
    }
  }
  return `<div class="hintline">${T('bwRulesHint').replace('{L}', f0(span)).replace('{d}', T(it.dir === 'T' ? 'bwDirT' : 'bwDirW') + ' ' + sgnTxt(sg))}</div>
    ${rows ? `<div class="tw"><table class="bwtab bwrd"><thead><tr>
      <th scope="col">${T('bwReadX')} <span class="u">(mm)</span></th>
      <th scope="col">${T('bwReadG')} <span class="u">(mm)</span></th><th scope="col"></th></tr></thead>
      <tbody>${rows}</tbody></table></div>` : ''}
    <div class="row wrap mt6">
      <button class="btn bwbtn" data-a="bowrd_add">${T('bwReadAdd')}</button>
      <button class="btn bwbtn" data-a="bowrd_clear" ${bowUI.reads.length ? '' : 'disabled'}>${T('bwReadClear')}</button>
      <button class="btn bwbtn pri" data-a="bowfit">${T('bwFitGo')}</button></div>${res}`;
}

/** Los cuatro pasos del pandeo elegido, visibles a la vez. */
function stepsHtml(M: Model, p: BowProfile, idx: number, it: BowItem, mid: E.BowScan | null): string {
  const Z = E.bowZones(M), L = Math.max(1, Z.total);
  const [a, b] = E.bowSpan(it, L), span = b - a;
  const sg = itemSign(idx, it);
  const whole = a < 0.005 && b >= L - 0.005;
  const end = bowUI.from === 'end';
  const cross = E.bowCrossed(Z, a, b);
  const pb = (on: boolean): string => `aria-pressed="${on}" class="bwbtn${on ? ' on' : ''}"`;
  const dirBtn = (dir: BowDir, s: 1 | -1): string => {
    const on = it.dir === dir && sg === s;
    return `<button data-bpd="${dir}${s > 0 ? '+' : '-'}" ${pb(on)}>${dirIcon(dir, s)}<span>${T(dir === 'T' ? 'bwDirT' : 'bwDirW')} ${sgnTxt(s)}</span></button>`;
  };
  const shBtn = (sh: BowItem['shape'], lab: string): string =>
    `<button data-bph="${sh}" ${pb(it.shape === sh)}>${shapeIcon(sh)}<span>${lab}</span></button>`;
  const crossTxt = cross.length
    ? `<div class="warnbox mt6">${T('bwCross').replace('{b}', cross.map(i => 'B' + (i + 1)).join(', '))}</div>` : '';
  return `<div class="bwsteps">
    <section class="bwstep wide" aria-labelledby="bws1"><h4 id="bws1"><span class="bwn">1</span>${T('bwStep1')}</h4>
      <div class="hintline">${T('bwStep1Hint')}</div>
      <div id="bowwhere">${whereSvg(M, it)}</div>
      <div class="row wrap mt6">
        <button data-a="bowwhole" ${pb(whole)}>${T('bwWhole')}</button>
        <button data-a="bowrange" ${pb(!whole)}>${T('bwRange')}</button>
        <label>${T('bwFrom')}</label>${tf('data-bq="from" aria-label="' + esc(T('bwFrom')) + '"', nx(end ? L - a : a, 0, 2))}
        <label>${T('bwTo')}</label>${tf('data-bq="to" aria-label="' + esc(T('bwTo')) + '"', nx(end ? L - b : b, 0, 2))}
        <span class="u">mm</span>
        <label>${T('bwCountFrom')}</label>
        <select data-bq="frm" class="bwfrm" aria-label="${esc(T('bwCountFrom'))}">
          <option value="start" ${end ? '' : 'selected'}>${T('bwFromStart')}</option>
          <option value="end" ${end ? 'selected' : ''}>${T('bwFromEnd')}</option></select></div>
      ${crossTxt}</section>
    <section class="bwstep s2" aria-labelledby="bws2"><h4 id="bws2"><span class="bwn">2</span>${T('bwStep2')}</h4>
      <div class="hintline">${T('bwStep2Hint')}</div>
      <div class="bwgrid4">${dirBtn('T', 1)}${dirBtn('T', -1)}${dirBtn('W', 1)}${dirBtn('W', -1)}</div></section>
    <section class="bwstep s3" aria-labelledby="bws3"><h4 id="bws3"><span class="bwn">3</span>${T('bwStep3')}</h4>
      <div class="hintline">${T('bwStep3Hint')}</div>
      <div class="bwgrid3">${shBtn('arc', T('bwShArc'))}${shBtn('s', T('bwShS'))}${shBtn('bump', T('bwShBump'))}</div></section>
    <section class="bwstep s4" aria-labelledby="bws4"><h4 id="bws4"><span class="bwn">4</span>${T('bwStep4')}</h4>
      <div class="hintline">${T('bwStep4Hint')}</div>
      <div class="row wrap"><label>${T('bwDev')}</label>${tf('data-bq="dev" aria-label="' + esc(T('bwDev')) + '"', nx(Math.abs(it.dev), 1, 2))}<span class="u">mm</span></div>
      <div class="row wrap mt6"><label title="${esc(T('bwSpreadTip'))}">${T('bwSpread')}</label>${tf('data-bw="spread" aria-label="' + esc(T('bwSpread')) + '"', nx(p.spread, 0, 1))}</div>
      <div id="bowmeasure">${measureSvg(it, span)}</div>
      ${fold('bowrules', T('bwRules'), rulesBody(it, idx, span))}</section>
    </div>
    ${resultLine(p, mid)}`;
}

/** Tras pintar: en el teléfono el diagrama «¿Dónde?» desplaza en horizontal, y
 *  tras repintar volvería al inicio; se centra en el tramo elegido. */
export function bowAfterRender(): void {
  const el = $('#bowwhere'), M = ST.model, p = bowCur(), i = bowSel();
  if (!el || !M || !p || i < 0 || el.scrollWidth <= el.clientWidth + 1) return;
  const L = Math.max(1, E.developedLength(M)), [a, b] = E.bowSpan(p.items[i], L);
  const x = (PAD_L + (a + b) / 2 * (BW - PAD_L - PAD_R) / L) / BW * el.scrollWidth;
  el.scrollLeft = Math.max(0, x - el.clientWidth / 2);
}

export function paneBow(M: Model): string {
  bowDrafts();
  const p = bowCur();
  const P = ST.bow.profiles;
  const act = ST.variants.find(v => v.id === ST.active);
  const linked = !!p && ST.bow.link[ST.active ?? ''] === p.id;
  const si = bowSel(), it = p && si >= 0 ? p.items[si] : null;
  const Z = E.bowZones(M);
  const items = p ? E.bowItemsOf(p, 1) : null;
  const mid = items ? E.bowScan(M, items) : null;
  const notes = (!ST.bow.on ? `<div class="warnbox mt6">${T('bwOffNote')}</div>` : '')
    + (p && !linked ? `<div class="hintline">${T('bwNotLinked')}</div>` : '');
  const chips = p ? p.items.map((q, i) =>
    `<button class="bwchip" data-bc="${i}" aria-pressed="${i === si}">${esc(bowChipLabel(q, i, Z))}</button>`).join('') : '';
  return `<div class="pane on">
    <div class="grp"><div class="eyebrow">${T('bwProfiles')}<span class="n">${P.length}</span></div><div class="body">
      <div class="row wrap">
        <select data-bw="sel" class="grow" aria-label="${esc(T('bwProfiles'))}">${P.map(q =>
          `<option value="${esc(q.id)}" ${p && p.id === q.id ? 'selected' : ''}>${esc(q.name)}</option>`).join('')}</select>
        <button class="btn bwbtn" data-a="bowadd">${T('bwNew')}</button>
        <button class="btn bwbtn" data-a="bowdup" ${p ? '' : 'disabled'}>${T('bwDup')}</button>
        <button class="btn bwbtn" data-a="bowdel" ${p ? '' : 'disabled'}>${T('bwDel')}</button></div>
      ${p ? `<div class="row wrap mt6"><input type="text" data-bw="name" value="${esc(p.name)}" class="grow" aria-label="${esc(T('bwName'))}">
        <label class="layer"><input type="checkbox" data-bw="on" ${ST.bow.on ? 'checked' : ''}> ${T('bwOn')}</label></div>
        <div class="row mt6"><label class="layer"><input type="checkbox" data-bw="link" ${linked ? 'checked' : ''}>
          ${T('bwApply').replace('{n}', esc(act ? act.name : '—'))}</label></div>`
        : `<div class="hintline">${T('bwNoProf')}</div>`}
      <div class="hintline">${T('bwPieceHint')}</div>
      ${notes}
    </div></div>
    ${p ? `<div class="grp"><div class="eyebrow">${T('bwItems')}<span class="n">${p.items.length}</span></div><div class="body">
      <div class="bwchips">${chips}${p.items.length ? '' : `<span class="hintline">${T('bwNoItems')}</span>`}</div>
      <div class="row wrap mt6"><button class="btn bwbtn pri" data-a="bowitemadd">+ ${T('bwAddItem')}</button>
        ${it ? `<button class="btn bwbtn" data-bx="${si}">${T('bwDelItem')}</button>` : ''}</div>
      ${it ? stepsHtml(M, p, si, it, mid) : ''}
    </div></div>` : ''}
    <div class="grp"><div class="eyebrow">${T('bwViews')}</div><div class="body">
      <div id="bowv"><div id="bowviews">${bowViewsHtml()}</div>
        <div id="bowsec" class="bwsec">${secHtml(null)}</div></div>
      <div class="hintline">${T('bwHelp')}</div>
    </div></div>
    ${p ? `<div class="grp"><div class="eyebrow">${T('bwEffect')}</div><div class="body">
      ${fold('bowfx', T('bwEffectFold'), effect(M, p, mid))}</div></div>` : ''}
    <div class="grp"><div class="body">${fold('bowadv', T('bwAdv'), `
      <div class="row wrap">
        <label>${T('bwExag')}</label>
        <select data-bw="exag"><option value="0" ${bowUI.exag ? '' : 'selected'}>${T('bwAuto')}</option>${
          [1, 5, 10, 20, 50, 100].map(v => `<option value="${v}" ${bowUI.exag === v ? 'selected' : ''}>×${v}</option>`).join('')}</select>
        <label>${T('bwRef')}</label>
        <select data-bw="ref"><option value="chord" ${bowUI.ref === 'chord' ? 'selected' : ''}>${T('bwRefChord')}</option>
          <option value="tan" ${bowUI.ref === 'tan' ? 'selected' : ''}>${T('bwRefTan')}</option></select>
        <button class="btn sm" data-a="bowswap">⇅ ${T('bwSwap')}</button></div>
      <div class="eyebrow mt6">${T('bwTable')}<span class="n">${p ? p.items.length : 0}</span></div>
      ${p && p.items.length ? `<div class="tw"><table class="bwtab"><thead><tr>
        <th scope="col">${T('bwDir')}</th><th scope="col">${T('bwShape')}</th>
        <th scope="col">${T('bwAt')} <span class="u">(mm)</span></th>
        <th scope="col" title="${esc(T('bwUntilEnd'))}">${T('bwLen')} <span class="u">(mm)</span></th>
        <th scope="col">${T('bwDev')} <span class="u">(mm)</span></th><th scope="col"></th></tr></thead>
        <tbody>${itemRows(p)}</tbody></table></div>` : `<div class="hintline">${T('bwNoItems')}</div>`}`)}
    </div></div>
  </div>`;
}
