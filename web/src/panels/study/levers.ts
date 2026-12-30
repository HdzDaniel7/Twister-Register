/* =========================================================================
   QUÉ DOBLEZ MOVER — si una medida sale mal (una sección, un par de caras, el
   interno de un doblez, la punta), cuánto la cambia cada grado de cada doblez
   y qué Δ la dejan en la meta. Signo de siempre: + dobla más.

   Con una pieza MEDIDA la magnitud se calcula sobre la pieza y los Δ que salen
   se suman AL TABLERO con el que se hizo, igual que «Por ángulos» (ver
   applyAngleRec en state.ts): se supone que la siguiente pieza se moverá lo
   mismo que se mueva el tablero.
   ========================================================================= */
import * as E from '../../engine.ts';
import { T } from '../../i18n.ts';
import type { Model, Variant, Dataset } from '../../types.ts';
import { ST, V, REF, nominalModel, boardModel, activeDataset } from '../../state.ts';
import { sense, bendName, validOf, ownValues } from '../../studystate.ts';
import { fx, esc, eyebrowH, sgn } from '../fmt.ts';
import { parseDec } from '../angles.ts';

/** Borrador de pantalla, fuera de `ST`. */
export const lvUI: {
  q: string;
  /** forma de partida; '' = sin elegir: la pieza medida activa, o el diseño */
  src: string; goal: string; max: string;
  /** doblez → false = no se puede mover */
  no: Record<number, boolean>;
  /** de qué pieza son esos bloqueos: en otra no dicen nada */
  noOf: string;
  note: string;
} = { q: '', src: '', goal: '', max: '', no: {}, noOf: '', note: '' };

export type Mag = {
  key: string; label: string; f: E.Quantity; angular: boolean; unit: string;
  /** meta y tolerancia guardadas en la definición */
  target: number | null; tol: number | null;
  /** dobleces de los que depende: para avisar de los no medidos */
  uses: number[];
};

export function magnitudes(M: Model): Mag[] {
  const st = ST.ext.study, n = M.bends.length, all = M.bends.map((_, i) => i);
  const s = sense();
  const out: Mag[] = [];
  const same = n === REF().base.bends.length;   // las definiciones van numeradas con la referencia
  for (const x of same ? st.sections : []) {
    out.push({ key: 's:' + x.id, label: T('lvQSec').replace('{n}', x.name || x.id),
      f: m => E.sectionValue(m, x, null, s).sum, angular: false, unit: '°', target: x.target, tol: x.tol,
      uses: x.members.filter(k => k.k && k.i < n).map(k => k.i) });
  }
  for (const p of same ? st.pairs : []) {
    if (p.a.leg > n || p.b.leg > n) continue;
    const lo = Math.min(p.a.leg, p.b.leg), hi = Math.max(p.a.leg, p.b.leg);
    out.push({ key: 'p:' + p.id, label: T('lvQPair').replace('{n}', p.name || p.id),
      f: m => E.pairValue(m, p, s), angular: p.show !== 'gap', unit: p.show === 'gap' ? 'mm' : '°',
      target: p.target, tol: p.tol, uses: all.slice(lo, hi) });
  }
  for (const i of all) {
    out.push({ key: 'b:' + i, label: T('lvQBend').replace('{n}', bendName(i)),
      f: m => E.internalAngles(m)[i] ?? null, angular: false, unit: '°', target: null, tol: null, uses: [i] });
  }
  (['x', 'y', 'z'] as const).forEach(a => out.push({ key: 't:' + a, label: T('lvQTip').replace('{a}', a.toUpperCase()),
    f: m => { const p = E.fk(m).pis; return p[p.length - 1][a]; }, angular: false, unit: 'mm',
    target: null, tol: null, uses: all }));
  return out;
}

/** El diseño de la barra activa, con los internos del plano donde se teclearon. */
export const designModel = (): Model => E.planModel(nominalModel(), ST.plan);

export type Src = {
  key: string; label: string;
  /** la forma sobre la que se mide */
  model: Model;
  /** el tablero al que se suman los Δ, y la variante que se copia */
  board: Model; variant: Variant; ds: Dataset | null;
};

export function sources(M: Model): Src[] {
  const v = V(), n = M.bends.length, d = designModel();
  const out: Src[] = [{ key: 'd', label: T('lvSrcDesign'), model: d, board: d, variant: v, ds: null }];
  if (ownValues(v)) {
    const b = E.effectiveModel(v);
    out.push({ key: 'b', label: T('lvSrcBoard').replace('{n}', v.name), model: b, board: b, variant: v, ds: null });
  }
  for (const ds of ST.datasets) {
    if (ds.model.bends.length !== n) continue;
    const bv = (ds.board && ST.variants.find(x => x.id === ds.board!.vid)) || v;
    if (bv.base.bends.length !== n) continue;
    const board = ds.method === 'angles' ? boardModel(ds) : E.effectiveModel(v);
    out.push({ key: 'm:' + ds.id, label: T('lvSrcMeas').replace('{n}', ds.name), model: ds.model,
      board, variant: ds.method === 'angles' ? bv : v, ds });
  }
  return out;
}

export type Ctx = {
  mags: Mag[]; srcs: Src[]; mag: Mag; src: Src;
  value: number | null; goal: number | null; designValue: number | null;
  /** dobleces de la magnitud sin lectura en la pieza */
  unread: number[];
};

export function lvContext(M: Model): Ctx {
  const of = `${M.name}|${M.bends.length}`;
  if (lvUI.noOf !== of) { if (lvUI.noOf) { lvUI.no = {}; lvUI.goal = ''; } lvUI.noOf = of; }
  const mags = magnitudes(M), srcs = sources(M);
  const mag = mags.find(x => x.key === lvUI.q) || mags[0];
  const act = activeDataset();
  const src = srcs.find(x => x.key === lvUI.src) || srcs.find(x => act && x.ds === act) || srcs[0];
  const designValue = mag.f(designModel());
  const typed = parseDec(lvUI.goal);
  const valid = src.ds ? validOf(src.ds) : null;
  const unread = valid ? mag.uses.filter(i => valid[i] === false) : [];
  /* con un doblez sin leer no hay medida de la que partir: ni cifra ni propuesta */
  return { mags, srcs, mag, src, value: unread.length ? null : mag.f(src.model), designValue,
    goal: typed ?? mag.target ?? designValue,
    unread };
}

export function lvSuggest(c: Ctx): E.Suggestion | null {
  if (c.goal === null || c.value === null) return null;
  const max = parseDec(lvUI.max);
  return E.suggest(c.src.model, c.mag.f, c.goal, {
    allow: c.src.model.bends.map((_, i) => !lvUI.no[i]),
    maxStep: max !== null && max >= 0 ? max : undefined, angular: c.mag.angular,
  });
}

/** Los dos selectores que comparten «Qué doblez mover» y «Tolerancias». */
export function lvHead(c: Ctx, withSrc: boolean): string {
  const opt = (k: string, l: string, cur: string): string =>
    `<option value="${esc(k)}" ${k === cur ? 'selected' : ''}>${esc(l)}</option>`;
  return `<div class="fgrid lvform"><label>${T('lvMag')}</label>
    <select data-lvq="1" aria-label="${esc(T('lvMag'))}">${c.mags.map(x => opt(x.key, x.label, c.mag.key)).join('')}</select>
    ${withSrc ? `<label>${T('lvSrc')}</label>
    <select data-lvsrc="1" aria-label="${esc(T('lvSrc'))}">${c.srcs.map(x => opt(x.key, x.label, c.src.key)).join('')}</select>` : ''}</div>
    ${ST.ext.study.sections.length || ST.ext.study.pairs.length ? ''
      : `<div class="hintline">${T('lvNoDefs')}</div><div class="row"><button type="button" class="btn sm" data-lvgoto="ssec">${T('lvGoSec')}</button></div>`}`;
}

export function paneLevers(M: Model): string {
  if (!M.bends.length) return `<div class="pane on"><div class="grp"><div class="body"><div class="hintline">${T('lvNoBends')}</div></div></div></div>`;
  const c = lvContext(M), u = c.mag.unit;
  const lev = E.levers(c.src.model, c.mag.f, 0.05, c.mag.angular);
  const tip = E.tipLevers(c.src.model);
  const max = Math.max(...lev.map(x => Math.abs(x.dAngle)));
  const dead = !(max > 1e-6);
  const s = dead ? null : lvSuggest(c);
  const moves = s ? s.deltas.map((d, i) => ({ d, i })).filter(x => Math.abs(x.d) >= 0.0005) : [];
  const off = c.value === null || c.goal === null ? null
    : c.mag.angular ? E.wrap180(c.value - c.goal) : c.value - c.goal;
  const tol = c.mag.tol ?? (u === '°' ? M.tol.angle : M.tol.point);
  const stat = (k: string, v: string, cl = ''): string => `<div class="stat"><div class="k">${k}</div><div class="v ${cl}">${v}</div></div>`;
  const unit = `<span class="u">${u}</span>`;
  const rows = lev.slice().sort((a, b) => Math.abs(b.dAngle) - Math.abs(a.dAngle)).map(x => {
    const w = max > 1e-9 ? Math.abs(x.dAngle) / max * 100 : 0;
    const d = s ? s.deltas[x.i] : 0;
    return `<tr><td><label class="lvchk"><input type="checkbox" data-lvb="${x.i}" ${lvUI.no[x.i] ? '' : 'checked'}
        aria-label="${esc(T('lvCan').replace('{b}', bendName(x.i)))}"> ${esc(bendName(x.i))}</label></td>
      <td>${sgn(x.dAngle, 3)}<span class="lvbar" aria-hidden="true"><i style="width:${w.toFixed(1)}%"></i></span></td>
      <td class="v-dim">${fx(tip[x.i].mm, 2)}</td>
      <td class="${Math.abs(d) >= 0.0005 ? 'lvd' : 'v-dim'}">${Math.abs(d) >= 0.0005 ? sgn(d, 2) + '°' : '0'}${
        s && s.clamped.includes(x.i) ? ` <span class="v-warn">${T('lvTop')}</span>` : ''}</td></tr>`;
  }).join('');
  const why = c.unread.length ? T('lvNoRead') : dead ? T('lvDead') : !s ? T('lvNoValue') : !moves.length ? T('lvNothing') : '';
  return `<div class="pane on"><div class="grp">${eyebrowH('lvhelp', T('lvTitle'), T('lvHelp'))}<div class="body">
    ${lvHead(c, true)}
    ${c.unread.length ? `<div class="hintline v-warn">${T('lvUnread').replace('{b}', c.unread.map(bendName).map(esc).join(', '))}</div>` : ''}
    ${c.src.ds ? `<div class="hintline">${T(c.src.ds.method === 'angles' ? 'lvToBoard' : 'lvToActive').replace('{n}', esc(c.src.variant.name))}</div>` : ''}
    <div class="stats">${stat(T('lvNow'), fx(c.value, 3) + unit)}
      ${stat(T('lvDesignV'), fx(c.designValue, 3) + unit)}
      ${stat(T('lvOff'), off === null ? '—' : sgn(off, 3) + unit, off === null ? '' : Math.abs(off) <= tol ? 'v-ok' : 'v-bad')}</div>
    <div class="fgrid lvform"><label>${T('lvGoal')} (${u})</label>
      <input type="text" inputmode="decimal" data-neg data-lvgoal="1" aria-label="${esc(T('lvGoal'))} (${u})" value="${esc(lvUI.goal)}" placeholder="${fx(c.goal, 3)}">
      <label>${T('lvMax')}</label>
      <input type="text" inputmode="decimal" data-lvmax="1" aria-label="${esc(T('lvMax'))}" value="${esc(lvUI.max)}" placeholder="${esc(T('lvNoMax'))}"></div>
    <div class="tw"><table class="lvtab"><thead><tr><th scope="col">${T('lvColBend')}</th>
      <th scope="col">${T('lvColPer').replace('{u}', u)}</th><th scope="col">${T('lvColTip')}</th>
      <th scope="col">${T('lvColDelta')}</th></tr></thead><tbody>${rows}</tbody></table></div>
    ${s && moves.length ? `<div class="hintline ${s.reached ? 'v-ok' : 'v-warn'}" role="status"><b>${fx(s.before, 3)} → ${fx(s.after, 3)} ${u}</b> · ${
      T(s.reached ? 'lvReached' : s.clamped.length ? 'lvClamped' : 'lvNotReached')}</div>` : ''}
    <div class="row mt6"><button type="button" class="btn sm pri grow" data-lvgo="1" ${why ? 'disabled' : ''}>${T('lvCreate')}</button></div>
    ${why ? `<div class="hintline ${dead ? 'v-warn' : ''}">${why}</div>` : ''}
    ${lvUI.note ? `<div class="hintline v-ok" role="status">${esc(lvUI.note)}</div>` : ''}
  </div></div></div>`;
}
