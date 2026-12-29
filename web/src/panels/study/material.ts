/* =========================================================================
   PESTAÑA MATERIAL — qué material lleva la barra, la biblioteca de ejemplo y
   los propios, las propiedades de la sección y el plan de corte.

   El material que MANDA en peso, esfuerzo y resorte es `ST.mat` (tres cifras).
   La biblioteca solo se las copia; el nombre que se enseña se deduce de que
   coincidan (`matchMat`), así no hay dos verdades que puedan discrepar.
   ========================================================================= */
import * as E from '../../engine.ts';
import { T } from '../../i18n.ts';
import type { Model, Section } from '../../types.ts';
import { ST } from '../../state.ts';
import { esc, fx, nx, eyebrowH, fold } from '../fmt.ts';
import { endsExtra } from './ends.ts';

/** Borrador de pantalla: no va en ST, ni al JSON, ni al deshacer. */
export const matUI = { q: '', used: '', dT: 20 };

/** La entrada de la biblioteca que corresponde a `ST.mat`; null = a medida.
 *  Se prefiere la última elegida: un duplicado sin tocar tiene las mismas tres
 *  cifras que su original. */
export function matInUse(): Readonly<E.MatDef> | null {
  const used = E.findMat(matUI.used, ST.ext.mats);
  if (used && E.matchMat(ST.mat, [used]) === used.id) return used;
  const id = E.matchMat(ST.mat, ST.ext.mats);
  return id ? E.findMat(id, ST.ext.mats) : null;
}

const GROUP_KEY = {
  al: 'mtGAl', steel: 'mtGSteel', stainless: 'mtGStain', copper: 'mtGCu', brass: 'mtGBrass', ti: 'mtGTi', other: 'mtGOther',
} as const;

/** Campo de número: texto con teclado decimal, para admitir la coma. */
const dec = (attrs: string, v: number, label: string): string =>
  `<input type="text" inputmode="decimal" ${attrs} value="${nx(v, 0)}" aria-label="${esc(label)}">`;

/** ¿La fila de la biblioteca pasa el buscador? Lo usan el pintado y el filtrado en sitio. */
export const matMatches = (hay: string): boolean =>
  matUI.q.toLowerCase().split(/\s+/).every(w => hay.includes(w));

function inUseBlock(): string {
  const d = matInUse(), m = ST.mat;
  const extra = (k: string, v: string): string => `<label>${k}</label><b>${v}</b>`;
  return `<div class="mtname" role="status"><b>${d ? esc(d.name) : T('mtCustom')}</b>
      <span class="chip">${T(!d ? 'mtCustomTag' : d.user ? 'mtOwnTag' : 'mtSampleTag')}</span></div>
    <div class="fgrid mtfields">
      <label>${T('matE')} (MPa)</label>${dec('data-mtm="E"', m.E, `${T('matE')} (MPa)`)}
      <label>${T('matYield')} (MPa)</label>${dec('data-mtm="yield"', m.yield, `${T('matYield')} (MPa)`)}
      <label>${T('matRho')} (kg/m³)</label>${dec('data-mtm="rho"', m.rho ?? 0, `${T('matRho')} (kg/m³)`)}
      ${d ? extra(`${T('mtUts')} (MPa)`, fx(d.uts, 0)) + extra(`${T('mtElong')} (%)`, fx(d.elong, 0))
        + extra(T('mtNu'), fx(d.nu, 2)) : ''}
    </div>
    <div class="row mt6"><button type="button" class="btn sm" data-mtsave="1">${T('mtSaveOwn')}</button></div>`;
}

function libraryBlock(): string {
  const all: Readonly<E.MatDef>[] = [...ST.ext.mats, ...E.MATERIALS];
  const cur = matInUse()?.id;
  let shown = 0;
  const groups = E.MAT_GROUPS.map(g => {
    const list = all.filter(d => d.group === g);
    if (!list.length) return '';
    let any = false;
    const rows = list.map(d => {
      const hay = `${d.name} ${T(GROUP_KEY[g])}`.toLowerCase(), ok = matMatches(hay);
      if (ok) { any = true; shown++; }
      return `<tr class="${d.id === cur ? 'sel' : ''}" data-mtrow="${esc(hay)}" ${ok ? '' : 'hidden'}>
        <td><span class="mtn">${esc(d.name)}</span>${d.user ? ` <span class="v-dim">(${T('mtOwnTag')})</span>` : ''}</td>
        <td><button type="button" class="btn sm" data-mtuse="${esc(d.id)}" ${d.id === cur ? 'disabled' : ''}>${
          T(d.id === cur ? 'mtUsed' : 'mtUse')}</button>${d.user ? '' : `
          <button type="button" class="btn sm" data-mtdup="${esc(d.id)}">${T('mtDup')}</button>`}</td>
        <td>${fx(d.E, 0)}</td><td>${fx(d.yield, 0)}</td><td>${fx(d.uts, 0)}</td><td>${fx(d.rho, 0)}</td></tr>`;
    }).join('');
    return `<tr class="mtgrp" ${any ? '' : 'hidden'}><th scope="rowgroup" colspan="6">${T(GROUP_KEY[g])}</th></tr>${rows}`;
  }).join('');
  return `<input type="search" class="mtq" data-mtq="1" value="${esc(matUI.q)}"
      placeholder="${esc(T('mtSearch'))}" aria-label="${esc(T('mtSearch'))}">
    <div class="tw mt6"><table class="mtlib"><thead><tr><th scope="col">${T('mtName')}</th><th scope="col"></th>
      <th scope="col">E <span class="u">(MPa)</span></th><th scope="col">${T('mtYieldCol')} <span class="u">σy (MPa)</span></th>
      <th scope="col"><span class="u">Rm (MPa)</span></th><th scope="col"><span class="u">ρ (kg/m³)</span></th></tr></thead>
      <tbody>${groups}</tbody></table></div>
    <div class="emptynote" data-mtnone="1" ${shown ? 'hidden' : ''}>${T('mtNoMatch')}</div>`;
}

function ownBlock(): string {
  const own = ST.ext.mats;
  const file = `<button type="button" class="btn sm" data-mtimp="1">${T('mtImport')}</button>
    <button type="button" class="btn sm" data-mtexp="1" ${own.length ? '' : 'disabled'}>${T('mtExport')}</button>`;
  if (!own.length) {
    return `<div class="emptynote">${T('mtOwnEmpty')}</div>
      <div class="row">${file}</div>
      <div class="hintline">${T('mtExportOff')}</div>`;
  }
  const cell = (d: E.MatDef, k: keyof E.MatDef, label: string): string =>
    `<td>${k === 'iacs' && d.iacs === undefined
      ? `<input type="text" inputmode="decimal" data-mtd="${esc(d.id)}" data-k="iacs" value="" placeholder="—" aria-label="${esc(label)}">`
      : dec(`data-mtd="${esc(d.id)}" data-k="${k}"`, d[k] as number, label)}</td>`;
  const rows = own.map(d => `<tr>
    <td><input type="text" class="mtnm" data-mtd="${esc(d.id)}" data-k="name" value="${esc(d.name)}" aria-label="${esc(T('mtName'))}"></td>
    <td><select data-mtd="${esc(d.id)}" data-k="group" aria-label="${esc(T('mtGroup'))}">${
      E.MAT_GROUPS.map(g => `<option value="${g}" ${g === d.group ? 'selected' : ''}>${T(GROUP_KEY[g])}</option>`).join('')}</select></td>
    ${cell(d, 'E', 'E')}${cell(d, 'yield', T('mtYieldCol'))}${cell(d, 'uts', 'Rm')}${cell(d, 'elong', T('mtElong'))}${
      cell(d, 'rho', 'ρ')}${cell(d, 'nu', 'ν')}${cell(d, 'alpha', 'α')}${cell(d, 'iacs', 'IACS')}
    <td><button type="button" class="xbtn" data-mtdel="${esc(d.id)}" aria-label="${esc(T('mtDel'))} ${esc(d.name)}" title="${esc(T('mtDel'))}">✕</button></td></tr>`).join('');
  return `<div class="tw"><table class="mtown"><thead><tr><th scope="col">${T('mtName')}</th><th scope="col">${T('mtGroup')}</th>
      <th scope="col">E</th><th scope="col">${T('mtYieldCol')} <span class="u">σy</span></th><th scope="col"><span class="u">Rm</span></th>
      <th scope="col">${T('mtElong')} <span class="u">(%)</span></th><th scope="col"><span class="u">ρ</span></th><th scope="col"><span class="u">ν</span></th>
      <th scope="col"><span class="u">α (10⁻⁶/K)</span></th><th scope="col">IACS <span class="u">(%)</span></th>
      <th scope="col" aria-label="${esc(T('mtDel'))}"></th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="row mt6">${file}</div>`;
}

/** La cara de la barra con los dos ejes de doblez rotulados. Horizontal en el
 *  dibujo = ancho: alrededor de ese eje se dobla DE PLANO. */
function axesFigure(sec: Section): string {
  const W = sec.width, H = sec.kind === 'round' ? sec.width : sec.thickness;
  const S = Math.max(W, H), fs = S / 12;
  const x = W / 2 + fs * 1.5, y = H / 2 + fs * 2.4;
  const pts = E.sectionOutline(sec, 72).map(([a, b]) => `${b},${-a}`).join(' ');
  const hw = Math.max(0, W - 2 * sec.wall), hh = Math.max(0, H - 2 * sec.wall);
  const hole = !E.isHollow(sec) ? '' : sec.kind === 'round'
    ? `<circle class="sechole" r="${hw / 2}"/>`
    : `<rect class="sechole" x="${-hw / 2}" y="${-hh / 2}" width="${hw}" height="${hh}"/>`;
  const wMin = Math.max(W / 2 + fs * 10, S * 0.75);
  return `<svg class="secsvg mtsvg" viewBox="${-wMin} ${-y - fs * 2} ${2 * wMin} ${2 * y + fs * 3.5}" role="img"
      aria-label="${esc(T('mtFig'))}" preserveAspectRatio="xMidYMid meet">
    <polygon class="secout" points="${pts}"/>${hole}
    <g class="secdim">
      <line class="mtax" x1="${-x}" y1="0" x2="${x}" y2="0"/>
      <line class="mtax" x1="0" y1="${-y + fs}" x2="0" y2="${y - fs}"/>
      <text x="${x + fs * 0.4}" y="${fs * 0.35}" font-size="${fs}" style="text-anchor:start">${T('mtAxFlat')}</text>
      <text x="0" y="${-y + fs * 0.4}" font-size="${fs}">${T('mtAxEdge')}</text>
      <text x="0" y="${y + fs * 0.6}" font-size="${fs}">${sec.kind === 'round' ? `Ø ${fx(W, 1)}` : `${fx(W, 1)} × ${fx(H, 1)}`} mm</text>
    </g></svg>`;
}

const big = (v: number): string => fx(v, v >= 100 ? 0 : v >= 10 ? 1 : 2);

function propsBlock(M: Model): string {
  const sec = M.section, L = E.cutLength(M);
  const p = E.sectionProps(sec, ST.mat, L), loads = E.bendLoads(sec, ST.mat), d = matInUse();
  const hasRho = (ST.mat.rho ?? 0) > 0;
  const kv = (k: string, v: string): string => `<label>${k}</label><b>${v}</b>`;
  const two = (k: string, a: number, b: number, u: string): string =>
    `<tr><td>${k} <span class="u">(${u})</span></td><td>${big(a)}</td><td>${big(b)}</td></tr>`;
  const R = E.resistance(sec, L, d?.iacs);
  const elec = R === null ? `<div class="hintline">${T('mtNoIacs')}</div>`
    : `<div class="fgrid">${kv(T('mtRes'), `${R.toFixed(R < 1 ? 4 : 2)} mΩ`)}</div>`;
  const therm = d && d.alpha > 0
    ? `<div class="fgrid"><label>${T('mtDT')} (°C)</label>
        <input type="text" inputmode="decimal" data-neg data-mtdt="1" value="${nx(matUI.dT, 0)}" aria-label="${esc(T('mtDT'))} (°C)">
        ${kv(T('mtGrow'), `${fx(E.thermal(L, d.alpha, matUI.dT), 2)} mm`)}</div>`
    : `<div class="hintline">${T('mtNoAlpha')}</div>`;
  return `<div class="mtwrap">${axesFigure(sec)}
    <div class="fgrid mtkv">
      ${kv(T('secArea'), `${fx(p.area, 1)} mm²`)}
      ${kv(T('mtPerim'), `${fx(p.perimeter, 1)} mm`)}
      ${kv(T('mtKgm'), hasRho ? `${fx(p.kgm, 3)} kg/m` : '—')}
      ${kv(T('mtMass'), hasRho ? `<span data-cell="mtmass">${fx(p.mass, 3)}</span> kg` : '—')}
      ${kv(T('mtSurf'), `${fx(p.surface, 0)} cm²`)}
      ${kv(T('mtTorsion'), `${big(p.J)} mm⁴`)}
    </div></div>
    <div class="hintline">${T('mtOverLen').replace('{l}', fx(L, 1))}</div>
    <div class="tw mt6"><table><thead><tr><th scope="col">${T('mtProp')}</th><th scope="col">${T('mtFlat')}</th>
      <th scope="col">${T('mtEdge')}</th></tr></thead><tbody>
      ${two(T('mtInertia'), p.Iflat, p.Iedge, 'mm⁴')}
      ${two(T('mtW'), p.Wflat, p.Wedge, 'mm³')}
      ${two(T('mtZ'), p.Zflat, p.Zedge, 'mm³')}
      ${two(T('mtGyr'), p.rFlat, p.rEdge, 'mm')}
    </tbody></table></div>
    ${fold('mtmore', T('mtMore'), `<div class="tw"><table><thead><tr><th scope="col">${T('mtProp')}</th>
        <th scope="col">${T('mtFlat')}</th><th scope="col">${T('mtEdge')}</th></tr></thead><tbody>
        ${two(T('mtMy'), loads.yieldFlat, loads.yieldEdge, 'N·m')}
        ${two(T('mtMp'), loads.plasticFlat, loads.plasticEdge, 'N·m')}
        ${two(T('mtForce'), loads.plasticFlat / 0.5, loads.plasticEdge / 0.5, 'N')}
      </tbody></table></div><div class="hintline">${T('mtLoadNote')}</div>${elec}${therm}`)}`;
}

/** La barra comercial a escala: mordaza, piezas, cortes y sobrante. */
function strip(st: E.Stock, len: number, n: number): string {
  const H = st.barLen / 16;
  let x = st.clamp, out = st.clamp > 0 ? `<rect class="mtclamp" x="0" y="0" width="${st.clamp}" height="${H}"/>` : '';
  /* a partir de cientos de piezas el dibujo ya no se distingue */
  const draw = Math.min(n, 300);
  for (let i = 0; i < draw; i++) {
    out += `<rect class="mtpiece" x="${x}" y="0" width="${len}" height="${H}"/>`;
    x += len + st.kerf;
  }
  return `<svg class="mtstrip" viewBox="0 0 ${st.barLen} ${H}" preserveAspectRatio="none" role="img"
    aria-label="${esc(T('mtStrip').replace('{n}', String(n)))}">
    <rect class="mtrest" x="0" y="0" width="${st.barLen}" height="${H}"/>${out}</svg>`;
}

function stockBlock(M: Model): string {
  const st = ST.ext.stock, extra = endsExtra(M.section), len = E.cutLength(M) + extra;
  const P = E.stockPlan(len, st.qty, st.barLen, st.kerf, st.clamp);
  const f = (k: keyof E.Stock, label: string): string =>
    `<label>${label}</label>${dec(`data-mtst="${k}"`, st[k], label)}`;
  const stat = (k: string, v: string): string => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div></div>`;
  return `<div class="fgrid mtfields">
      ${f('barLen', `${T('mtBarLen')} (mm)`)}${f('kerf', `${T('mtKerf')} (mm)`)}
      ${f('clamp', `${T('mtClamp')} (mm)`)}${f('qty', T('mtQty'))}
    </div>
    <div class="hintline">${T('mtPieceLen').replace('{l}', `<b data-cell="mtlen">${fx(len, 1)}</b>`)}${
      extra > 0 ? ' ' + T('mtWithEnds').replace('{x}', fx(extra, 1)) : ''}</div>
    ${P.perBar ? `<div class="stats">
        ${stat(T('mtPerBar'), `<span data-cell="mtper">${P.perBar}</span>`)}
        ${stat(T('mtBars'), `<span data-cell="mtbars">${P.bars}</span>`)}
        ${stat(T('mtLeft'), `${fx(P.leftover, 0)}<span class="u">mm</span>`)}
        ${stat(T('mtLeftLast'), `${fx(P.leftoverLast, 0)}<span class="u">mm</span>`)}
        ${stat(T('mtUse'), `${fx(P.use, 1)}<span class="u">%</span>`)}</div>
      ${strip(st, len, Math.min(P.perBar, st.qty))}
      <div class="hintline">${T('mtStripKey')}</div>`
    : `<div role="alert" class="warnbox mt6">${T('mtNoFit')}</div>`}`;
}

export function paneMaterial(M: Model): string {
  const grp = (id: string, title: string, help: string, body: string): string =>
    `<div class="grp">${eyebrowH(id, title, help)}<div class="body">${body}</div></div>`;
  return `<div class="pane on mtpane">
    <div class="warnbox mtwarn">${T('mtSampleWarn')}</div>
    ${grp('mthuse', T('mtInUse'), T('mtInUseHelp'), inUseBlock())}
    ${grp('mthprops', T('mtProps'), T('mtPropsHelp'), propsBlock(M))}
    ${grp('mthstock', T('mtStock'), T('mtStockHelp'), stockBlock(M))}
    ${grp('mthlib', T('mtLib'), T('mtLibHelp'), libraryBlock())}
    ${grp('mthown', T('mtOwn'), T('mtOwnHelp'), ownBlock())}
  </div>`;
}
