/* LOTE — cómo va la serie de piezas medidas visibles, por doblez y por sección:
   media, σ, extremos, fuera de tolerancia, Cpk y deriva. El orden de las piezas
   es el del documento y se cambia aquí. */
import * as E from '../../engine.ts';
import { T } from '../../i18n.ts';
import type { Model, Dataset } from '../../types.ts';
import { ST } from '../../state.ts';
import { sense, bendName, validOf } from '../../studystate.ts';
import { fx, esc, eyebrowH, sgn } from '../fmt.ts';
import { designModel } from './levers.ts';

export const ltUI: { note: string } = { note: '' };

export const lotPieces = (M: Model): Dataset[] =>
  ST.datasets.filter(d => d.visible && d.model.bends.length === M.bends.length);

export type LotRow = { name: string; values: (number | null)[]; target: number | null; tol: number | null; st: E.LotStats };

export function lotRows(M: Model): { bends: LotRow[]; sections: LotRow[] } {
  const pieces = lotPieces(M);
  const d = designModel(), nom = E.internalAngles(d), s = sense();
  const vals = pieces.map(p => ({ int: E.internalAngles(p.model), valid: validOf(p), p }));
  const row = (name: string, values: (number | null)[], target: number | null, tol: number | null): LotRow =>
    ({ name, values, target, tol, st: E.lotStats(values, target, tol) });
  return {
    bends: M.bends.map((_, i) => row(bendName(i),
      vals.map(v => (v.valid && v.valid[i] === false ? null : v.int[i])), nom[i], M.tol.angle)),
    sections: ST.ext.study.sections.map(sec => row(sec.name || sec.id,
      vals.map(v => {
        const x = E.sectionValue(v.p.model, sec, v.valid, s);
        return x.count && !x.missing.length ? x.sum : null;
      }), sec.target ?? E.sectionValue(d, sec, null, s).sum, sec.tol)),
  };
}

/** Las piezas en orden, con la meta y las tolerancias. Fuera de tolerancia es
 *  un cuadrado, no solo otro color. */
function spark(r: LotRow): string {
  const got = r.values.filter((v): v is number => v !== null);
  if (!got.length || r.target === null) return '';
  const W = 110, H = 30, t = r.target, tol = r.tol;
  const span = Math.max(0.05, (tol || 0) * 1.4, ...got.map(v => Math.abs(v - t) * 1.1));
  const X = (i: number): number => (r.values.length < 2 ? W / 2 : 4 + i * (W - 8) / (r.values.length - 1));
  const Y = (v: number): number => H / 2 - (v - t) / span * (H / 2 - 3);
  const line = (v: number, cl: string): string => `<line class="${cl}" x1="0" x2="${W}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/>`;
  let path = '', marks = '', pen = 'M';
  r.values.forEach((v, i) => {
    if (v === null) { pen = 'M'; return; }
    const x = X(i), y = Y(v);
    path += `${pen}${x.toFixed(1)} ${y.toFixed(1)}`;
    pen = 'L';
    const out = tol !== null && Math.abs(v - t) > tol + 1e-9;
    marks += out ? `<rect class="out" x="${(x - 2.5).toFixed(1)}" y="${(y - 2.5).toFixed(1)}" width="5" height="5"/>`
      : `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2"/>`;
  });
  return `<svg class="ltspark" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(T('ltChart').replace('{n}', r.name))}">
    ${line(t, 'mid')}${tol === null ? '' : line(t + tol, 'tol') + line(t - tol, 'tol')}<path d="${path}"/>${marks}</svg>`;
}

function table(title: string, rows: LotRow[]): string {
  const num = (v: number | null, n = 2): string => fx(v, n);
  const body = rows.map(r => {
    const s = r.st;
    const cpk = s.cpk !== null ? fx(s.cpk, 2)
      : `<span class="v-dim">${T(r.tol === null ? 'ltNoTol' : s.n < 5 ? 'ltFew' : 'ltNoSd')}</span>`;
    const trend = s.trend === null ? '—'
      : `${sgn(s.trend, 3)}${s.drift ? ` <b class="v-warn">${T(s.trend > 0 ? 'ltUp' : 'ltDown')}</b>` : ''}`;
    return `<tr><td>${esc(r.name)}<span class="pod">${r.target === null ? '' : fx(r.target, 2) + (r.tol === null ? '' : ' ±' + fx(r.tol, 2))}</span></td>
      <td>${spark(r)}</td><td>${s.n}</td><td>${num(s.mean)}</td><td>${num(s.sd, 3)}</td><td>${num(s.min)}</td><td>${num(s.max)}</td>
      <td class="${s.out ? 'v-bad' : ''}">${r.tol === null ? '—' : s.out}</td><td>${cpk}</td><td>${trend}</td></tr>`;
  }).join('');
  const head = ['ltItem', 'ltPlot', 'ltN', 'ltMean', 'ltSd', 'ltMin', 'ltMax', 'ltOut', 'ltCpk', 'ltTrend'] as const;
  return `<div class="eyebrow pob">${title}</div><div class="tw"><table class="lttab" data-grid="off"><thead><tr>${
    head.map(k => `<th scope="col">${k === 'ltSd' ? `<span class="u">${T(k)}</span>` : T(k)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
}

export function paneLot(M: Model): string {
  const pieces = lotPieces(M);
  const head = eyebrowH('lthelp', `${T('ltTitle')}<span class="n">${pieces.length}</span>`, T('ltHelp'));
  if (!pieces.length) {
    return `<div class="pane on"><div class="grp">${head}<div class="body"><div class="hintline">${T('ltEmpty')}</div>
      <div class="row"><button type="button" class="btn sm pri" data-ltmeas="1">${T('ltGoMeas')}</button></div></div></div></div>`;
  }
  const R = lotRows(M);
  const list = pieces.map((p, k) => `<li class="porow"><span class="ltk">${k + 1}</span>
    <i class="ltdot" style="background:${esc(p.color)}"></i><span class="ltnm">${esc(p.name)}</span>
    <button type="button" class="btn sm" data-ltup="${p.id}" ${k ? '' : 'disabled'} aria-label="${esc(T('ltUpOf').replace('{n}', p.name))}">↑</button>
    <button type="button" class="btn sm" data-ltdn="${p.id}" ${k < pieces.length - 1 ? '' : 'disabled'} aria-label="${esc(T('ltDnOf').replace('{n}', p.name))}">↓</button></li>`).join('');
  return `<div class="pane on"><div class="grp">${head}<div class="body">
    <ul class="polist">${list}</ul>
    ${table(T('ltByBend'), R.bends)}
    ${R.sections.length ? table(T('ltBySec'), R.sections) : `<div class="hintline">${T('ltNoSec')}</div>`}
    <div class="row mt6"><button type="button" class="btn sm" data-ltcopy="1">${T('ltCopy')}</button></div>
    ${ltUI.note ? `<div class="hintline v-ok" role="status">${esc(ltUI.note)}</div>` : ''}
  </div></div></div>`;
}
