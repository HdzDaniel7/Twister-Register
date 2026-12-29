/* =========================================================================
   PESTAÑA EXTREMOS Y MARCAS — cómo se corta cada cabo y qué lleva la barra
   encima. Nada de esto cambia el largo desarrollado ni la pieza doblada: el
   material extra de un inglete sale como cifra APARTE.
   ========================================================================= */
import * as E from '../../engine.ts';
import { T } from '../../i18n.ts';
import type { Model, Section } from '../../types.ts';
import { ST } from '../../state.ts';
import { esc, safeColor, fx, nx, eyebrowH } from '../fmt.ts';

/** Borrador del patrón «repetir cada X mm». */
export const endsUI = { src: '', pitch: 100, count: 3 };

/** mm de barra que hay que añadir al largo de corte por los cabos en inglete. */
export const endsExtra = (sec: Section): number =>
  Math.max(0, E.endExtra(sec, ST.ext.ends.a).max) + Math.max(0, E.endExtra(sec, ST.ext.ends.b).max);

const KIND_END = { square: 'enSquare', miter: 'enMiter', round: 'enRound', custom: 'enCustom' } as const;
export const KIND_MARK = { hole: 'enHole', mark: 'enMark', weld: 'enWeld', clamp: 'enClamp', label: 'enLabel' } as const;
export const FACE_KEY = { 'T+': 'enTp', 'T-': 'enTm', 'W+': 'enWp', 'W-': 'enWm' } as const;
const WARN_KEY = { out: 'enWOut', offFace: 'enWFace', inBend: 'enWBend', nearEdge: 'enWEdge', overlap: 'enWOver' } as const;

const options = <K extends string>(map: Record<K, Parameters<typeof T>[0]>, cur: K): string =>
  (Object.keys(map) as K[]).map(k => `<option value="${k}" ${k === cur ? 'selected' : ''}>${T(map[k])}</option>`).join('');

const dec = (attrs: string, v: number, label: string): string =>
  `<input type="text" inputmode="decimal" ${attrs} value="${nx(v, 0)}" aria-label="${esc(label)}">`;

/** El cabo en una vista: la barra entra por la izquierda y la punta queda a la
 *  derecha (el cabo inicial, en espejo). `h` = medida transversal que se ve; `k` = pendiente del corte. */
function endFigure(h: number, kind: E.EndKind, deg: number, round: boolean, hw: number, label: string,
                   start: boolean): string {
  const L = Math.max(h * 1.8, hw * 2.6), x0 = L, t = Math.tan(deg * Math.PI / 180);
  const top = kind === 'miter' || kind === 'custom' ? t * h / 2 : 0, bot = -top;
  const tip = round && kind === 'round'
    ? `L${x0 - hw},${-h / 2} A${hw},${h / 2} 0 0 1 ${x0 - hw},${h / 2}`
    : `L${x0 + top},${-h / 2} L${x0 + bot},${h / 2}`;
  const over = Math.abs(top) + hw * 0.1, fs = Math.max(h, L / 6) / 4.2;
  return `<figure class="enfig"><svg class="secsvg ensvg" viewBox="${-over} ${-h / 2 - fs} ${L + 2 * over} ${h + 2 * fs}"
      role="img" aria-label="${esc(label)}" preserveAspectRatio="xMidYMid meet">
    <g ${start ? `transform="translate(${L},0) scale(-1,1)"` : ''}><path class="secout" d="M0,${-h / 2} ${tip} L0,${h / 2}"/>
    <line class="secaxis" x1="0" y1="0" x2="${x0 + over}" y2="0"/></g></svg>
    <figcaption>${label}</figcaption></figure>`;
}

function endBlock(sec: Section, w: 'a' | 'b'): string {
  const e = ST.ext.ends[w], round = sec.kind === 'round';
  const hz = sec.width / 2, H = round ? sec.width : sec.thickness;
  const angled = e.kind === 'miter' || e.kind === 'custom';
  const name = T(w === 'a' ? 'enStart' : 'enFinish');
  const ang = (k: 'aFlat' | 'aEdge', label: string): string =>
    `<label>${label} (°)</label>${dec(`data-neg data-enf="${w}" data-k="${k}" ${angled ? '' : 'disabled'}`, e[k], `${name} · ${label}`)}`;
  return `<div class="enend"><div class="eyebrow">${name}</div>
    <div class="fgrid">
      <label>${T('enKind')}</label><select data-enk="${w}" aria-label="${esc(`${name} · ${T('enKind')}`)}">${options(KIND_END, e.kind)}</select>
      ${ang('aFlat', T('enAFlat'))}${ang('aEdge', T('enAEdge'))}
      <label>${T('enNote')}</label><input type="text" class="ennote" data-enn="${w}" value="${esc(e.note)}" maxlength="200"
        aria-label="${esc(`${name} · ${T('enNote')}`)}">
    </div>
    ${angled ? '' : `<div class="hintline">${T('enAngOff')}</div>`}
    <div class="enfigs">
      ${/* la media caña se ve en la vista de canto, sobre el ancho */''}
      ${endFigure(H, e.kind, e.aFlat, round, hz, T('enViewFlat'), w === 'a')}
      ${endFigure(sec.width, e.kind, e.aEdge, true, hz, T('enViewEdge'), w === 'a')}
    </div></div>`;
}

function marksBlock(M: Model): string {
  const list = ST.ext.barMarks, total = E.developedLength(M);
  const add = `<button type="button" class="btn sm" data-enadd="hole">${T('enAddHole')}</button>
    <button type="button" class="btn sm" data-enadd="mark" ${list.length >= E.BARMARKS_MAX ? 'disabled' : ''}>${T('enAddMark')}</button>`;
  if (!list.length) return `<div class="emptynote">${T('enEmpty')}</div><div class="row">${add}</div>`;
  const S = E.buildPath(M).samples;
  const warns = E.markWarnings(M, list, S);
  /* la distancia a la marca anterior A LO LARGO de la barra, no en la tabla */
  const gap = new Map(E.markSpacing(M, list, S).map(x => [x.b, x.dev]));
  const rows = list.map((m, i) => {
    const id = esc(m.id), label = m.name || `#${i + 1}`;
    const n = (k: 'at' | 'off' | 'dia', name: string): string =>
      `<td>${dec(`data-enm="${id}" data-k="${k}"${k === 'off' ? ' data-neg' : ''}`, m[k], `${label} · ${name}`)}</td>`;
    const sel = (k: string, name: string, opts: string): string =>
      `<td><select data-enm="${id}" data-k="${k}" aria-label="${esc(`${label} · ${name}`)}">${opts}</select></td>`;
    const chk = (k: 'through' | 'visible', name: string, off = false): string =>
      `<td><input type="checkbox" data-enm="${id}" data-k="${k}" ${m[k] ? 'checked' : ''} ${off ? 'disabled' : ''}
        aria-label="${esc(`${label} · ${name}`)}"></td>`;
    const w = warns.get(m.id) || [];
    return `<tr data-enrow="${id}">
      <td><input type="text" class="ennm" data-enm="${id}" data-k="name" value="${esc(m.name)}" maxlength="80"
        placeholder="#${i + 1}" aria-label="${esc(`${label} · ${T('enName')}`)}"></td>
      ${sel('kind', T('enKind'), options(KIND_MARK, m.kind))}
      ${n('at', T('enAt'))}
      ${sel('from', T('enFrom'), options({ start: 'enStart', end: 'enFinish' }, m.from))}
      ${sel('face', T('enFace'), options(FACE_KEY, m.face))}
      ${n('off', T('enOff'))}${n('dia', T('enDia'))}
      ${chk('through', T('enThrough'), m.kind !== 'hole')}
      <td><input type="color" data-enm="${id}" data-k="color" value="${safeColor(m.color)}" aria-label="${esc(`${label} · ${T('enColor')}`)}"></td>
      ${chk('visible', T('enVisible'))}
      <td class="enwarn ${w.length ? 'v-warn' : 'v-dim'}">${w.length ? w.map(k => T(WARN_KEY[k])).join(' · ') : '—'}</td>
      <td class="v-dim">${gap.has(m.id) ? fx(gap.get(m.id)!, 1) : '—'}</td>
      <td><button type="button" class="btn sm" data-endup="${id}" aria-label="${esc(`${T('enDup')} ${label}`)}">${T('enDup')}</button>
        <button type="button" class="xbtn" data-endel="${id}" aria-label="${esc(`${T('enDel')} ${label}`)}" title="${esc(T('enDel'))}">✕</button></td></tr>`;
  }).join('');
  const src = list.some(m => m.id === endsUI.src) ? endsUI.src : list[0].id;
  const grams = E.holesMass(M.section, list, ST.mat.rho ?? 0) * 1000;
  return `<div class="tw"><table class="entab"><thead><tr>
      <th scope="col">${T('enName')}</th><th scope="col">${T('enKind')}</th><th scope="col">${T('enAt')} <span class="u">(mm)</span></th>
      <th scope="col">${T('enFrom')}</th><th scope="col">${T('enFace')}</th><th scope="col">${T('enOff')} <span class="u">(mm)</span></th>
      <th scope="col">${T('enDia')} <span class="u">(mm)</span></th><th scope="col">${T('enThrough')}</th>
      <th scope="col">${T('enColor')}</th><th scope="col">${T('enVisible')}</th><th scope="col">${T('enWarns')}</th>
      <th scope="col">${T('enGap')} <span class="u">(mm)</span></th><th scope="col" aria-label="${esc(T('enDel'))}"></th>
    </tr></thead><tbody>${rows}</tbody></table></div>
    <div class="row mt6">${add}</div>
    <div class="hintline">${T('enTotal').replace('{l}', fx(total, 1))}${
      grams > 0 ? ` · ${T('enHoleMass').replace('{g}', `<b data-cell="engrams">${fx(grams, 1)}</b>`)}` : ''}</div>
    <div class="enpat mt6"><div class="eyebrow">${T('enPattern')}</div>
      <div class="fgrid">
        <label>${T('enPatSrc')}</label><select data-enp="src" aria-label="${esc(T('enPatSrc'))}">${
          list.map((m, i) => `<option value="${esc(m.id)}" ${m.id === src ? 'selected' : ''}>${esc(m.name || `#${i + 1}`)}</option>`).join('')}</select>
        <label>${T('enPitch')} (mm)</label>${dec('data-enp="pitch"', endsUI.pitch, `${T('enPitch')} (mm)`)}
        <label>${T('enCount')}</label>${dec('data-enp="count"', endsUI.count, T('enCount'))}
      </div>
      <div class="row mt6"><button type="button" class="btn sm" data-enrep="1" ${list.length >= E.BARMARKS_MAX ? 'disabled' : ''}>${T('enRepeat')}</button></div>
    </div>`;
}

export function paneEnds(M: Model): string {
  const sec = M.section, extra = endsExtra(sec), cut = E.cutLength(M);
  const grp = (id: string, title: string, help: string, body: string): string =>
    `<div class="grp">${eyebrowH(id, title, help)}<div class="body">${body}</div></div>`;
  return `<div class="pane on enpane">
    ${grp('enhends', T('enEnds'), T('enEndsHelp'), `<div class="enends">${endBlock(sec, 'a')}${endBlock(sec, 'b')}</div>
      <div class="stats">
        <div class="stat"><div class="k">${T('cutLen')}</div><div class="v">${fx(cut, 1)}<span class="u">mm</span></div></div>
        <div class="stat"><div class="k">${T('enExtra')}</div><div class="v" data-cell="enextra">+${fx(extra, 1)}<span class="u">mm</span></div></div>
        <div class="stat"><div class="k">${T('enCutTot')}</div><div class="v">${fx(cut + extra, 1)}<span class="u">mm</span></div></div>
      </div>`)}
    ${grp('enhmarks', T('enMarks'), T('enMarksHelp'), marksBlock(M))}
  </div>`;
}

/** El bloque del reporte: nada si no hay marcas ni cabos cortados, para que el
 *  reporte de siempre salga igual. */
export function reportEnds(M: Model): string {
  const ends = ST.ext.ends, list = ST.ext.barMarks;
  const cut = ends.a.kind !== 'square' || ends.b.kind !== 'square';
  if (!cut && !list.length) return '';
  const th = (...h: string[]): string => `<thead><tr>${h.map(x => `<th scope="col">${x}</th>`).join('')}</tr></thead>`;
  const endsTab = !cut ? '' : `<div class="tw"><table>${th(T('enEnd'), T('enKind'), `${T('enAFlat')} °`, `${T('enAEdge')} °`, T('enNote'))}<tbody>${
    (['a', 'b'] as const).map(w => {
      const e = ends[w], ang = e.kind === 'miter' || e.kind === 'custom';
      return `<tr><td>${T(w === 'a' ? 'enStart' : 'enFinish')}</td><td>${T(KIND_END[e.kind])}</td>
        <td>${ang ? fx(e.aFlat, 1) : '—'}</td><td>${ang ? fx(e.aEdge, 1) : '—'}</td><td>${esc(e.note)}</td></tr>`;
    }).join('')}</tbody></table></div>
    <p>${T('enExtra')}: +${fx(endsExtra(M.section), 1)} mm · ${T('enCutTot')}: ${fx(E.cutLength(M) + endsExtra(M.section), 1)} mm</p>`;
  const warns = list.length ? E.markWarnings(M, list) : new Map<string, E.MarkWarn[]>();
  const grams = E.holesMass(M.section, list, ST.mat.rho ?? 0) * 1000;
  const marks = !list.length ? '' : `<div class="tw"><table>${th(T('enName'), T('enKind'), `${T('enAt')} mm`, T('enFrom'),
      T('enFace'), `${T('enOff')} mm`, `${T('enDia')} mm`, T('enThrough'), T('enWarns'))}<tbody>${
    list.map((m, i) => `<tr><td>${esc(m.name || `#${i + 1}`)}</td><td>${T(KIND_MARK[m.kind])}</td><td>${fx(m.at, 1)}</td>
      <td>${T(m.from === 'end' ? 'enFinish' : 'enStart')}</td><td>${T(FACE_KEY[m.face])}</td><td>${fx(m.off, 1)}</td>
      <td>${fx(m.dia, 1)}</td><td>${m.kind === 'hole' && m.through ? '✓' : '—'}</td>
      <td>${(warns.get(m.id) || []).map(k => T(WARN_KEY[k])).join(' · ') || '—'}</td></tr>`).join('')}</tbody></table></div>${
    grams > 0 ? `<p>${T('enHoleMass').replace('{g}', fx(grams, 1))}</p>` : ''}`;
  return `<h2>${T('stEnds')}</h2>${endsTab}${marks}`;
}
