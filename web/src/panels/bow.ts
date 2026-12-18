/* =========================================================================
   PESTAÑA DISEÑO › PANDEO — el material llega curvo ANTES de doblar.

   Dos vistas de la barra RECTA, una sobre otra y alineadas en mm:
     · «desde la cara»  — se mira la cara ancha; se ve el desvío CONTRA EL CANTO
       (dirección 'W', eje z local, `w`/`wc` de E.bowRaw);
     · «desde el canto» — se mira de canto; se ve el desvío CONTRA LA CARA
       (dirección 'T', eje y local, `t`/`tc`).
   El desvío va EXAGERADO (el mismo factor en las dos vistas, siempre rotulado);
   la sección se dibuja a escala real, con un mínimo para que se vea.

   La edición directa (arrastrar asas, tocar para agregar) vive en
   app/events/bow.ts; aquí solo se pinta. Durante el arrastre se repinta solo
   `#bowviews` (repaintBowViews) y el paso de deshacer se apila al soltar.
   `bowUI` es borrador de interfaz: no va en ST, ni al JSON, ni al deshacer.
   ========================================================================= */
import * as E from '../engine.ts';
import { T } from '../i18n.ts';
import type { Model, BowProfile, BowItem, BowDir } from '../types.ts';
import { ST } from '../state.ts';
import { $, esc, nx, fx, fold } from './fmt.ts';

/** Ancho del lienzo SVG (unidades de vista) y márgenes. */
export const BW = 1000, PAD_L = 34, PAD_R = 14;
const H_NORMAL = 170, H_SOLO = 300;
export const EXAG_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];

export const bowUI = {
  /** perfil que se edita ('' = el de la variante activa, o el primero) */
  sel: '',
  /** pandeo seleccionado en la tabla y las vistas (-1 = ninguno) */
  item: -1,
  /** exageración elegida; 0 = automática */
  exag: 0,
  /** exageración congelada mientras se arrastra (0 = libre) */
  lock: 0,
  ref: 'chord' as 'chord' | 'tan',
  /** true = la vista «desde el canto» va arriba */
  swap: false,
  solo: '' as '' | 'face' | 'edge',
};

export function bowCur(): BowProfile | null {
  const P = ST.bow.profiles;
  return P.find(p => p.id === bowUI.sel)
    || P.find(p => p.id === ST.bow.link[ST.active ?? '']) || P[0] || null;
}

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

  return `<svg class="bwsvg" data-bv="${kind}" viewBox="0 0 ${BW} ${H}" role="img"
      aria-label="${esc(T(kind === 'face' ? 'bwViewFace' : 'bwViewEdge'))}">
    ${brk}${ticks}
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

/** Pasa a la tabla lo que cambió el arrastre, sin repintarla. */
export function syncBowTable(): void {
  const p = bowCur();
  if (!p) return;
  const act = document.activeElement;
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

/* ---------------------------------------------------------------- panel */
const tf = (attrs: string, val: string, neg = false): string =>
  `<input type="text" inputmode="decimal" ${neg ? 'data-neg' : ''} ${attrs} value="${esc(val)}">`;

function itemRows(p: BowProfile): string {
  const sel = (i: number, k: string, cur: string, opts: [string, string][]): string =>
    `<select data-bi="${i}" data-k="${k}">${opts.map(([v, l]) =>
      `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  return p.items.map((it, i) => `<tr data-bs="${i}" class="${i === bowUI.item ? 'bwsel' : ''}">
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

/** Lo que vería el escáner con este material (principal) y los
 *  desplazamientos con el cabo inicial fijo (secundario). */
function effect(M: Model, p: BowProfile): string {
  if (!E.bowItemsOf(p, 1)) return `<div class="hintline">${T('bwNoDev')}</div>`;
  const k = (p.spread || 0) / 100;
  const sc = (f: number) => E.bowScan(M, E.bowItemsOf(p, f));
  const mid = sc(1), lo = sc(Math.max(0, 1 - k)), hi = sc(1 + k);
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

export function paneBow(M: Model): string {
  const p = bowCur();
  const P = ST.bow.profiles;
  const linked = p && ST.bow.link[ST.active ?? ''] === p.id;
  const notes = (!ST.bow.on ? `<div class="warnbox mt6">${T('bwOffNote')}</div>` : '')
    + (p && !linked ? `<div class="hintline">${T('bwNotLinked')}</div>` : '');
  return `<div class="pane on">
    <div class="grp"><div class="eyebrow">${T('bwProfiles')}<span class="n">${P.length}</span></div><div class="body">
      <div class="row"><label class="layer"><input type="checkbox" data-bw="on" ${ST.bow.on ? 'checked' : ''}> ${T('bwOn')}</label></div>
      <div class="row"><label class="layer" title="${esc(T('bwPieceHint'))}"><input type="checkbox" data-bw="piece"
        ${ST.bow.piece ? 'checked' : ''} ${ST.bow.on ? '' : 'disabled'}> ${T('bwPiece')}</label></div>
      <div class="hintline">${T('bwPieceHint')}</div>
      <div class="row mt6">
        <select data-bw="sel" class="grow">${P.map(q =>
          `<option value="${esc(q.id)}" ${p && p.id === q.id ? 'selected' : ''}>${esc(q.name)}</option>`).join('')}</select>
        <button class="btn sm" data-a="bowadd">${T('bwNew')}</button>
        <button class="btn sm" data-a="bowdup" ${p ? '' : 'disabled'}>${T('bwDup')}</button>
        <button class="btn sm" data-a="bowdel" ${p ? '' : 'disabled'}>${T('bwDel')}</button></div>
      ${p ? `<div class="fgrid mt6"><label>${T('bwName')}</label>
        <input type="text" data-bw="name" value="${esc(p.name)}">
        <label title="${esc(T('bwSpreadTip'))}">${T('bwSpread')}</label>
        ${tf('data-bw="spread"', nx(p.spread, 0, 1))}</div>` : `<div class="hintline">${T('bwNoProf')}</div>`}
      ${notes}
    </div></div>
    <div class="grp"><div class="eyebrow">${T('bwViews')}</div><div class="body">
      <div class="row">
        <label>${T('bwExag')}</label>
        <select data-bw="exag"><option value="0" ${bowUI.exag ? '' : 'selected'}>${T('bwAuto')}</option>${
          [1, 5, 10, 20, 50, 100].map(v => `<option value="${v}" ${bowUI.exag === v ? 'selected' : ''}>×${v}</option>`).join('')}</select>
        <label>${T('bwRef')}</label>
        <select data-bw="ref"><option value="chord" ${bowUI.ref === 'chord' ? 'selected' : ''}>${T('bwRefChord')}</option>
          <option value="tan" ${bowUI.ref === 'tan' ? 'selected' : ''}>${T('bwRefTan')}</option></select>
        <button class="btn sm" data-a="bowswap">⇅ ${T('bwSwap')}</button></div>
      <div id="bowv"><div id="bowviews">${bowViewsHtml()}</div>
        <div id="bowsec" class="bwsec">${secHtml(null)}</div></div>
      <div class="hintline">${T('bwHelp')}</div>
    </div></div>
    <div class="grp"><div class="eyebrow">${T('bwTable')}<span class="n">${p ? p.items.length : 0}</span></div><div class="body">
      ${p && p.items.length ? `<div class="tw"><table class="bwtab"><thead><tr>
        <th scope="col">${T('bwDir')}</th><th scope="col">${T('bwShape')}</th>
        <th scope="col">${T('bwAt')} <span class="u">(mm)</span></th>
        <th scope="col" title="${esc(T('bwUntilEnd'))}">${T('bwLen')} <span class="u">(mm)</span></th>
        <th scope="col">${T('bwDev')} <span class="u">(mm)</span></th><th scope="col"></th></tr></thead>
        <tbody>${itemRows(p)}</tbody></table></div>` : `<div class="hintline">${T('bwNoItems')}</div>`}
      <div class="row mt6"><button class="btn sm" data-a="bowitemadd">${T('bwAddItem')}</button></div>
    </div></div>
    ${p ? `<div class="grp"><div class="eyebrow">${T('bwEffect')}</div><div class="body">${effect(M, p)}</div></div>` : ''}
  </div>`;
}
