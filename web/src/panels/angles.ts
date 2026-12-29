/* =========================================================================
   MEDIR POR ÁNGULOS — la mitad de la pestaña MEDICIÓN que no tiene nube.
   Quien mide la pieza con un goniómetro, o recibe de un informe externo el
   ángulo INTERNO entre cada par de rectas consecutivas, no tiene puntos: tiene
   un número por doblez. Aquí se teclea ese número al lado del nominal, se ve el
   Δ con el mismo semáforo que la tabla de la nube y se pide la corrección del
   comando. El modelo medido lo fabrica el motor (`modelFromInternal`) y entra a
   la escena como cualquier otra pieza medida: este archivo solo pinta y guarda
   lo que se está tecleando.

   LO TECLEADO ANTES DE CREAR vive en `angUI.draft`, a nivel de módulo, y no en
   ST: es un borrador de interfaz, no parte del documento, y no debe gastar un
   paso de deshacer ni viajar en el JSON. Una vez creada la pieza los valores
   viven en `Dataset.reported` y las ediciones van directas a ella.
   ========================================================================= */
import * as E from '../engine.ts';
import { T } from '../i18n.ts';
import type { AngleSummary, BowProfile, Model, Variant } from '../types.ts';
import { ST, V, activeDataset, angleSummary, reportSummary, reportsOf, usedReports, syncPlan, nominalModel, angComp, boardModel, designOf } from '../state.ts';
import { fx, esc, cls, sgn, eyebrowH } from './fmt.ts';
import type { I18nKey } from './fmt.ts';
import { odFree, odHandle, odBody, odBar } from '../orderstate.ts';

/** Estado de interfaz del método por ángulos (ver el encabezado). `rep` es qué
 *  se mira de la pieza activa: -1 la MEDIA de los reportes marcados (solo
 *  lectura), k el reporte k (es el que se teclea). `note` es el aviso de la
 *  última acción (el tablero nuevo). */
export const angUI: {
  method: string; draft: (number | null)[]; name: string; rep: number; note: string;
  inMode: 'abs' | 'adj'; out: 'piece' | 'board'; brd: string; as: 'ds' | 'model';
  /** abierto el bloque «¿Lo explica el pandeo?» */
  bow: boolean;
} = {
  method: 'cloud', draft: [], name: '', rep: -1, note: '', inMode: 'abs', out: 'piece', brd: '', as: 'ds',
  bow: false,
};

/** Lo que enseña «¿Lo explica el pandeo?», calculado UNA vez: el panel lo pinta
 *  y «Compensar solo el resto» lo consume, así que no pueden discrepar.
 *  `kind` dice por qué no hay tabla (sin lote ligado o pandeo apagado). */
export type BowView =
  | { kind: 'nolink'; bname: string }
  | { kind: 'off'; bname: string }
  | {
    kind: 'ok'; bname: string; prof: BowProfile;
    /** el tablero con el que se dobló (o el declarado, sin pieza) */
    board: Model; src: Variant;
    band: NonNullable<ReturnType<typeof E.bowScanBand>>;
    X: E.BowExplain;
    /** el informe con la lectura SIN pandeo (`measInt − pred` por doblez, y
     *  `null` donde falta la lectura o la predicción): su `rec` es lo que pide
     *  la columna «Resto». `null` si ningún doblez trae lectura y predicción. */
    fixed: AngleSummary | null;
  };

/** `S` es lo que se mira (la media o el reporte elegido de la pieza, o el
 *  borrador). Lee, no escribe: no toca ST ni gasta deshacer. */
export function bowView(M: Model, S: AngleSummary): BowView {
  const ds = angleDs();
  const src = ds && ds.board
    ? ST.variants.find(v => v.id === ds.board!.vid) || V() : draftBoard();
  const vid = ds && ds.board ? ds.board.vid : src.id;
  const bname = ds && ds.board ? ds.board.name : src.name;
  const pid = ST.bow.link[vid];
  const prof = pid ? ST.bow.profiles.find(p => p.id === pid) : undefined;
  if (!prof || !E.bowItemsOf(prof)) return { kind: 'nolink', bname };
  if (!ST.bow.on) return { kind: 'off', bname };
  const B = ds ? boardModel(ds) : (src === V() ? M : E.effectiveModel(src));
  const band = E.bowScanBand(B, prof);
  if (!band) return { kind: 'nolink', bname };
  /* La desviación se pasa en la convención del escáner: medido − diseño, + =
     más abierto. `AngleRow.dev` va al revés (plano − medido, + = sobredoblado),
     así que se usa `measInt − refInt`. */
  const X = E.bowExplain(S.rows.map(r => (r.measInt === null ? null : r.measInt - r.refInt)),
                         band, M.tol.angle);
  const reading = S.rows.map((r, i) => {
    const p = X.rows[i]?.pred;
    return r.measInt === null || p === null || p === undefined ? null : r.measInt - p;
  });
  /* El MISMO `angleReport` y la misma compensación completa que usan el resto
     de botones de «Por ángulos» (`angComp()`): no hay otra fórmula ni otro signo. */
  const fixed = reading.some(x => x !== null)
    ? E.angleReport(B, ST.plan, reading, angComp(), E.orientations(B),
                    ds ? designOf(ds) : nominalModel())
    : null;
  return { kind: 'ok', bname, prof, board: B, src, band, X, fixed };
}

/** «¿LO EXPLICA EL PANDEO?»: la desviación que se mira contra la que el lote
 *  de pandeo ligado al TABLERO con que se dobló finge en el escáner. Lee, no
 *  escribe: no toca ST ni gasta deshacer. Ver bowExplain() en engine/bowscan.ts. */
function bowBlock(M: Model, S: AngleSummary): string {
  const bv = bowView(M, S);
  const hint = (k: I18nKey, c = ''): string =>
    `<div class="hintline ${c}">${T(k).replace('{b}', `<b>${esc(bv.bname)}</b>`)}</div>`;
  if (bv.kind === 'nolink') return hint('angBowNoLink', 'v-warn');
  if (bv.kind === 'off') return hint('angBowOff', 'v-warn');
  const { prof, X } = bv, bname = bv.bname;
  const tol = M.tol.angle;
  const vk: Record<E.BowVerdict, [I18nKey, string]> = {
    none: ['angBowNone', 'v-dim'], ok: ['angBowOk', 'v-ok'], yes: ['angBowYes', 'v-ok'],
    partly: ['angBowPartly', 'v-warn'], no: ['angBowNo', 'v-bad'],
  };
  const [vkey, vc] = vk[X.verdict];
  const pct = Math.round(X.explained * 100);
  const rows = X.rows.map(r => `<tr><td>${esc(ST.plan.names[r.i] || 'B' + (r.i + 1))}</td>
    <td class="${r.meas === null ? 'v-dim' : cls(r.meas, tol)}">${r.meas === null ? '—' : sgn(r.meas, 2)}</td>
    <td class="${r.inBand ? 'v-ok' : ''}">${r.pred === null ? '—' : sgn(r.pred, 2)}${r.lo === null || r.hi === null ? ''
      : ` <span class="u">[${sgn(r.lo, 2)} … ${sgn(r.hi, 2)}]</span>`}</td>
    <td class="${r.resid === null ? 'v-dim' : cls(r.resid, tol)}">${r.resid === null ? '—' : sgn(r.resid, 2)}</td></tr>`).join('');
  return `<div class="hintline">${T('angBowProf')}: <b>${esc(prof.name)}</b> · ${esc(bname)}</div>
    <div class="hintline ${vc}" role="status"><b>${T(vkey)}</b></div>
    <div class="stats">
      <div class="stat"><div class="k">${T('angBowExpl')}</div><div class="v ${X.n ? vc : ''}">${X.n ? pct + '<span class="u">%</span>' : '—'}</div></div>
      <div class="stat"><div class="k">${T('angBowRmsMeas')}</div><div class="v">${fx(X.rmsMeas, 3)}<span class="u">°</span></div></div>
      <div class="stat"><div class="k">${T('angBowRmsResid')}</div><div class="v ${X.n ? cls(X.rmsResid, tol) : ''}">${fx(X.rmsResid, 3)}<span class="u">°</span></div></div>
    </div>
    <div class="tw mt6"><table class="angbow"><thead><tr><th scope="col">${T('nBend')}</th>
      <th scope="col">${T('angBowColMeas')}</th><th scope="col">${T('angBowColPred')}</th>
      <th scope="col">${T('angBowColResid')}</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="hintline">${T('angBowNote')}</div>
    ${bowRest(bv)}`;
}

/** «Compensar solo el resto» y lo que dice debajo. Con veredicto «sí lo explica»
 *  el botón queda secundario y el texto dice que no hace falta compensar; con
 *  `none` (sin lecturas) o sin lectura aprovechable, deshabilitado. */
function bowRest(bv: Extract<BowView, { kind: 'ok' }>): string {
  const v = bv.X.verdict;
  const off = v === 'none' || !bv.fixed;
  const explained = v === 'yes' || v === 'ok';
  return `<div class="row mt6"><button class="btn sm grow ${explained ? '' : 'pri'}" data-a="angbowrec"
      ${off ? 'disabled' : ''}>${T('angBowRest')}</button></div>
    <div class="hintline">${T(explained ? 'angBowRestNo' : 'angBowRestNote')}</div>`;
}

/** El TABLERO DECLARADO del borrador (sin pieza todavía): el modelo de Modelar
 *  que el usuario dice que lleva los valores de tablero. Por defecto, o si el
 *  elegido ya no existe o no tiene los mismos dobleces, el activo. */
export const draftBoard = (): Variant => {
  const n = ST.model ? ST.model.bends.length : -1;
  return ST.variants.find(v => v.id === angUI.brd && v.base.bends.length === n) || V();
};

/** `inMode`: cómo se ve y se teclea la columna del reporte. 'abs' = ángulo
 *  interno medido; 'adj' = AJUSTE, la corrección a aplicar en sentido de
 *  doblez (+ doblar más, − doblar menos) sobre la referencia `refInt` (el
 *  plano, o el tablero si no hay plano): real = refInt + ajuste. Lo GUARDADO es
 *  siempre el absoluto; esto solo cambia lo que se pinta y se interpreta. */
export const angAbsToDisp = (abs: number | null | undefined, ref: number): number | null =>
  abs === null || abs === undefined || !isFinite(abs) ? null
    : angUI.inMode === 'adj' ? +(abs - ref).toFixed(3) : +(+abs).toFixed(3);
/** Lo tecleado (ya numérico) → ángulo interno absoluto a guardar. */
export const angDispToAbs = (v: number | null, ref: number): number | null =>
  v === null ? null : angUI.inMode === 'adj' ? +(ref + v).toFixed(6) : v;
/** Texto de un valor en pantalla: el ajuste lleva signo explícito. */
export const angDispText = (v: number | null): string =>
  v === null ? '' : angUI.inMode === 'adj' && v > 0 ? '+' + v : String(v === 0 ? 0 : v);

/** El reporte que se mira de la pieza activa: -1 = la media. Un índice que ya
 *  no existe (se borró el reporte, se cambió de pieza) cuenta como la media. */
export const angRepIdx = (): number => {
  const a = angleDs();
  return a && angUI.rep >= 0 && angUI.rep < reportsOf(a).length ? angUI.rep : -1;
};

/** La pieza por ángulos ACTIVA, o null: es la que se edita en vivo. */
export const angleDs = () => {
  const D = activeDataset();
  return D && D.method === 'angles' ? D : null;
};

/** Cuántos valores hay tecleados (no nulos). */
export const countTyped = (v: (number | null)[]): number =>
  v.filter(x => x !== null && isFinite(x)).length;

/** Número de un campo de texto, con coma o con punto decimal; null si vacío o
 *  no numérico. Los campos de ángulo son de TEXTO a propósito: un
 *  `type=number` devuelve '' con «17,5» según el idioma del navegador, y el
 *  taller teclea con coma. */
export function parseDec(s: string): number | null {
  const t = String(s).trim().replace(',', '.').replace(/[−–]/g, '-');
  if (!t) return null;
  const n = Number(t);
  return isFinite(n) ? n : null;
}

/** Los valores que se están mirando: los de la pieza activa o el borrador. */
export function angVals(M: Model): (number | null)[] {
  const ds = angleDs();
  const k = angRepIdx();
  const src = ds ? (k >= 0 ? reportsOf(ds)[k].vals : ds.reported || []) : angUI.draft;
  return Array.from({ length: M.bends.length }, (_, i) => (src[i] === undefined ? null : src[i]));
}

/** Sin pieza todavía: el resumen en vivo de lo tecleado contra el tablero. */
const draftSummary = (M: Model): AngleSummary => {
  /* desviación contra el NOMINAL del modelo activo; la compensación, sobre los
     valores del tablero declarado */
  const bv = draftBoard(), B = bv === V() ? M : E.effectiveModel(bv);
  return E.angleReport(B, ST.plan, angVals(M), angComp(), E.orientations(B), nominalModel());
};

/** El resumen de lo que se mira: la media o el reporte elegido de la pieza, o
 *  uno en vivo del borrador. */
export function angSummary(M: Model): AngleSummary {
  const ds = angleDs();
  if (!ds) return draftSummary(M);
  const k = angRepIdx();
  return (k >= 0 ? reportSummary(ds, k) : angleSummary(ds)) || draftSummary(M);
}

/** Colores del gráfico. En la aplicación son los tokens del tema —así sigue al
 *  claro y al oscuro—; el reporte, que no tiene esa hoja, pasa los suyos. */
export type ChartPal = {
  ok: string; warn: string; bad: string; dim: string; line: string; band: string;
};
export const APP_PAL: ChartPal = {
  ok: 'var(--ok)', warn: 'var(--warn)', bad: 'var(--bad)', dim: 'var(--dim)',
  line: 'var(--line2)', band: 'var(--ok)',
};

/** Δ por doblez como barras, con la banda ±tolerancia. Escala vertical: la
 *  banda más un margen, o el mayor |Δ| si la pasa, para que una barra fuera de
 *  rango se vea fuera y no se corte. Sin Δ (sin medir) no hay barra, solo la
 *  marca del doblez: un cero dibujado sería una medida que nadie tomó. */
export function angleChart(rows: AngleSummary['rows'], tol: number, pal: ChartPal, h = 130): string {
  const W = 340, padL = 34, padR = 8, padT = 8, padB = 18;
  const n = Math.max(1, rows.length);
  const mx = rows.reduce((a, r) => (r.dev === null ? a : Math.max(a, Math.abs(r.dev))), 0);
  const ymax = Math.max(tol * 2.2, mx * 1.15) || 1;
  const y0 = padT + (h - padT - padB) / 2, sc = (h - padT - padB) / 2 / ymax;
  const slot = (W - padL - padR) / n, bw = Math.min(26, slot * .6);
  const Y = (v: number): number => y0 - v * sc;
  const col = (d: number): string => {
    const a = Math.abs(d);
    return a <= tol ? pal.ok : a <= 2 * tol ? pal.warn : pal.bad;
  };
  const txt = (x: number, y: number, s: string, a = 'middle'): string =>
    `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${a}" style="fill:${pal.dim}" font-size="9">${s}</text>`;
  const bars = rows.map((r, i) => {
    const cx = padL + slot * (i + .5);
    const nm = r.name || `B${i + 1}`;
    const lab = txt(cx, h - 5, esc(nm.length > 6 ? nm.slice(0, 5) + '…' : nm));
    if (r.dev === null) return lab;
    const y = Y(Math.max(r.dev, 0)), hh = Math.max(1, Math.abs(r.dev) * sc);
    return `<rect x="${(cx - bw / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${hh.toFixed(1)}"
      rx="1.5" style="fill:${col(r.dev)}"><title>${esc(nm)}: ${sgn(r.dev, 3)}° (Δ ${esc(T('angVsPlan'))})</title></rect>${lab}`;
  }).join('');
  const guide = (v: number, dash: boolean): string =>
    `<line x1="${padL}" x2="${W - padR}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"
      style="stroke:${dash ? pal.ok : pal.line}"${dash ? ' stroke-dasharray="3 3" opacity=".6"' : ''}/>`;
  return `<svg class="angchart" viewBox="0 0 ${W} ${h}" role="img" aria-label="${esc(T('angChartTip'))}"
      preserveAspectRatio="xMidYMid meet" style="width:100%;height:auto;display:block">
    <rect x="${padL}" y="${Y(tol).toFixed(1)}" width="${W - padL - padR}" height="${(2 * tol * sc).toFixed(1)}"
      style="fill:${pal.band}" opacity=".14"/>
    ${guide(tol, true)}${guide(-tol, true)}${guide(0, false)}
    ${txt(padL - 4, Y(tol) + 3, '+' + fx(tol, 2), 'end')}${txt(padL - 4, Y(-tol) + 3, '−' + fx(tol, 2), 'end')}
    ${txt(padL - 4, y0 + 3, '0', 'end')}${bars}</svg>`;
}

/** Barrita horizontal de una celda: centrada en 0, el extremo es ±2·tol (donde
 *  el semáforo pasa a rojo), y se recorta ahí. Es una ayuda para el ojo: la
 *  cifra manda. */
const devBar = (dev: number | null, tol: number): string => {
  if (dev === null) return '';
  const f = Math.max(-1, Math.min(1, dev / (2 * tol || 1))) * 50;
  const c = cls(dev, tol).replace('v-', '');
  return `<span class="abar" aria-hidden="true"><i class="${c}" style="${f >= 0
    ? `left:50%;width:${f.toFixed(1)}%` : `left:${(50 + f).toFixed(1)}%;width:${(-f).toFixed(1)}%`}"></i></span>`;
};

/** Interruptor de dos estados: texto de la izquierda (off) · pista · texto de la
 *  derecha (on). Es un botón con role=switch: el clic lo atiende `data-a`. */
const sw = (act: string, label: string, on: boolean, offK: string, onK: string): string =>
  `<div class="angsw"><span class="swl ${on ? '' : 'on'}">${T(offK as I18nKey)}</span>
    <button type="button" class="swb" role="switch" aria-checked="${on}" data-a="${act}"
      aria-label="${esc(T(label as I18nKey))}: ${esc(T((on ? onK : offK) as I18nKey))}"><i></i></button>
    <span class="swl ${on ? 'on' : ''}">${T(onK as I18nKey)}</span></div>`;

/** Un chip de la tira de leyenda: color del conjunto de valores y su nombre. */
const chip = (c: string, k: string, tip: string): string =>
  `<span class="angchip ${c}" title="${esc(T(tip as I18nKey))}">${T(k as I18nKey)}</span>`;

/** El bloque completo del método «Por ángulos».
 *  TRES conjuntos de valores de la MISMA pieza, y la interfaz los separa:
 *  PLANO (el CAD, lo que se quiere; se teclea aquí), REPORTE (lo que midió el
 *  escáner) y TABLERO (lo de Modelos, con lo que dobló la máquina; aquí solo
 *  se corrige). Δ en sentido de doblez: + sobredoblado, − le faltó doblar. */
export function angPane(M: Model): string {
  const ds = angleDs();
  const tol = M.tol.angle;
  syncPlan(M.bends.length);
  if (!ds) while (angUI.draft.length < M.bends.length) angUI.draft.push(null);
  const rep = angRepIdx(), edit = !ds || rep >= 0;
  const S = angSummary(M), vals = angVals(M);
  /* la compensación sale SIEMPRE de la media; al mirar un reporte suelto el Δ
     es el suyo pero la columna del tablero sigue siendo la de la media */
  const SM = ds ? angleSummary(ds) || S : S;
  const nm = ds ? ds.name : (angUI.name || `${T('angDefName')} ${ST.datasets.length + 1}`);
  const boardName = ds && ds.board ? ds.board.name : draftBoard().name;
  /* EL TABLERO DE REFERENCIA se elige: cualquier modelo de Modelar con los
     mismos dobleces. Con pieza activa es el suyo (congelado); sin pieza, el
     modelo activo. Un tablero cuya variante ya se borró sale como opción fija. */
  const brdId = ds && ds.board ? ds.board.vid : draftBoard().id;
  const brdVars = ST.variants.filter(v => v.base.bends.length === M.bends.length);
  const brdOpts = (brdVars.some(v => v.id === brdId) ? '' : `<option value="" selected disabled>${esc(boardName)}</option>`)
    + brdVars.map(v => `<option value="${esc(v.id)}" ${v.id === brdId ? 'selected' : ''}>${esc(v.name)}</option>`).join('');
  const stat = (k: string, v: string, c = ''): string =>
    `<div class="stat"><div class="k">${k}</div><div class="v ${c}">${v}</div></div>`;
  const U = '<span class="u">°</span>';
  const body = S.rows.map((r, i) => {
    const pv = ST.plan.nominal[i], rm = SM.rows[i] || r;
    const bad = (x: number | null | undefined): string =>
      x !== null && x !== undefined && (x < 0 || x > 180) ? 'aria-invalid="true"' : '';
    const vv = angAbsToDisp(vals[i], r.refInt), vt = angDispText(vv);
    const lbl = T(angUI.inMode === 'adj' ? 'angMeasAdjOf' : 'angMeasOf').replace('{b}', 'B' + (i + 1));
    const cell = edit
      ? `<input type="text" inputmode="decimal" class="angin rep" ${angUI.inMode === 'adj' ? 'data-neg' : ''} ${bad(vals[i])} data-ai="${i}" data-orig="${vt}"
        value="${vt}" aria-label="${esc(lbl)}" title="${esc(lbl)}">`
      : `<span class="angmean" title="${esc(T('angMeanTip'))}">${vv === null ? '—' : vt}</span>${rm.spread === null || rm.spread === undefined
        ? '' : `<span class="spr" title="${esc(T('angSpreadTip'))}">r ${fx(rm.spread, 2)}</span>`}${rm.noise
        ? `<span class="spr v-warn" title="${esc(T('angNoiseTip'))}">${T('angNoiseTag')}</span>` : ''}`;
    return `<tr class="clk ${i === ST.sel ? 'sel' : ''}" data-r="${i}" ${i === ST.sel ? 'aria-current="true"' : ''}>
      <td>${odFree() ? odHandle(i) : ''}<input type="text" class="angnm" data-apn="${i}" data-orig="${esc(ST.plan.names[i] || '')}" maxlength="24"
        value="${esc(ST.plan.names[i] || '')}" placeholder="B${i + 1}" aria-label="${esc(T('angNameOf').replace('{b}', 'B' + (i + 1)))}"></td>
      <td><input type="text" inputmode="decimal" class="angin plan" ${bad(pv)} data-apv="${i}" data-orig="${pv ?? ''}"
        value="${pv === null || pv === undefined ? '' : +(+pv).toFixed(3)}" placeholder="${fx(r.refInt, 2)}"
        aria-label="${esc(T('angPlanOf').replace('{b}', 'B' + (i + 1)))}">${r.planInt === null
        ? `<span class="nopl" title="${esc(T('angNoPlanTip'))}">≈</span>` : ''}</td>
      <td class="${edit ? '' : 'angmc'}">${cell}</td>
      <td class="${r.dev === null ? 'v-dim' : cls(r.dev, tol)}">${r.dev === null ? '—'
        : sgn(angUI.inMode === 'adj' ? r.recDelta : r.dev, 3)}${devBar(r.dev === null ? null : angUI.inMode === 'adj' ? r.recDelta : r.dev, tol)}</td>
      <td class="angrc" title="${esc(T('angBoardNow'))}: ${fx(rm.board, 2)}°">${rm.measInt === null
        ? `<span class="v-dim">${fx(rm.board, 2)}</span>`
        : `${fx(rm.rec, 2)}<span class="corr" title="${esc(T('angCorrTip'))}">Δ ${sgn(rm.recDelta, 2)}</span>`}</td></tr>`;
  });
  /* LA LISTA DE REPORTES: una fila para la media y una por reporte */
  let lista = '';
  if (ds) {
    const R = reportsOf(ds), m = usedReports(ds).length;
    const mx = (x: AngleSummary | null): string =>
      x && x.n ? `<span class="rmx ${cls(x.maxAbs, tol)}" title="${esc(T('angMaxAbs'))}">${fx(x.maxAbs, 2)}°</span>` : '<span class="rmx v-dim">—</span>';
    const rows = R.map((r, k) => `<li class="reprow ${rep === k ? 'sel' : ''} ${r.use ? '' : 'off'}" data-arv="${k}"
        ${rep === k ? 'aria-current="true"' : ''} title="${esc(T('angRepSelTip'))}">
      <input type="checkbox" data-aru="${k}" ${r.use ? 'checked' : ''} title="${esc(T('angUseTip'))}" aria-label="${esc(T('angUseTip'))}">
      <input type="text" class="repnm" data-arn="${k}" data-orig="${esc(r.name)}" maxlength="24" value="${esc(r.name)}"
        aria-label="${esc(T('angRepName'))}">
      ${mx(reportSummary(ds, k))}
      <button class="repx" data-a="angrdel" data-k="${k}" ${R.length < 2 ? 'disabled' : ''} title="${esc(T('angRepDel'))}"
        aria-label="${esc(T('angRepDel'))}">×</button></li>`).join('');
    lista = `<div class="angreps"><div class="eyebrow" style="padding-left:0">${T('angReports')}</div>
      <ul class="replist" role="list"><li class="reprow mean ${rep < 0 ? 'sel' : ''}" data-arv="-1" ${rep < 0 ? 'aria-current="true"' : ''}>
        <span class="repnm">${T('angMeanOf').replace('{m}', String(m)).replace('{n}', String(R.length))}</span>${mx(angleSummary(ds))}</li>${rows}</ul>
      <button class="btn sm" data-a="angradd">${T('angAddRep')}</button>
      <div class="hintline">${T(rep < 0 ? 'angMeanHint' : 'angRecFromMean')}</div></div>`;
  }
  const nUsed = ds ? usedReports(ds).length : 0;
  const applyTip = ds ? T('angApplyMean').replace('{n}', String(nUsed)) : T('angRecApplyTip');
  const noisy = ds ? SM.rows.filter(r => r.noise).length : 0;
  /* D1: cada botón dice de dónde saca el tablero. Con la media a la vista el
     botón de «lo que se mira» sería el mismo que el de la media: se quita. */
  const toBoard = angUI.out === 'board';
  /* EL INTERRUPTOR MANDA: en «pieza real» ningún botón crea tablero, y en
     «tablero» ninguno crea pieza. La pieza a la vista YA es la real de la
     media, así que en ese lado el botón solo sale al mirar un reporte suelto. */
  const repName = ds && rep >= 0 ? esc(reportsOf(ds)[rep].name) : '';
  const first = ds && rep < 0 && toBoard ? '' : `<button class="btn sm grow" data-a="${toBoard ? 'angboard' : 'angnew'}" ${countTyped(vals) ? '' : 'disabled'}>${
    !toBoard ? (ds ? (rep < 0 ? T('angCreatePieceMean').replace('{n}', String(nUsed)) : T('angCreatePieceRep').replace('{r}', repName)) : T('angCreate'))
      : ds ? T('angCreateBoardRep').replace('{r}', repName) : T('angCreateBoardDraft')}</button>`;
  const second = ds && toBoard ? `<button class="btn sm grow" data-a="angrec" ${SM.n ? '' : 'disabled'} title="${esc(applyTip)}">${T('angApply').replace('{n}', String(nUsed))}</button>` : '';
  const each = ds && nUsed > 1 ? `<button class="btn sm grow" data-a="angeach" title="${esc(T(toBoard ? 'angEachBoardTip' : 'angEachPieceTip'))}">${
    T(toBoard ? 'angEachBoard' : 'angEachPiece').replace('{n}', String(nUsed))}</button>` : '';
  const outHint = T(toBoard ? 'angOutBoardHint' : ds ? 'angOutPieceIs' : 'angOutPieceHint').replace('{n}', String(nUsed));
  /* Δ PARA MÁQUINA: lo que lleva el tablero ACTIVO sobre su base, que es lo
     que se teclea en la dobladora. Así no hace falta ir a Modelar a leerlo. */
  const av = V(), fmtG = (x: number | undefined): string => fx(+(x ?? 0), 2);
  const dl = M.bends.map((b, i) => ({ i, d: +(av.deltas[i]?.angle || 0), a: b.angle })).filter(x => Math.abs(x.d) > 1e-9);
  const mach = `${eyebrowH('anggain', T('angMachTitle').replace('{b}', esc(av.name)), T('angGainLit'), 'style="padding-left:0"')}
    ${dl.length ? `<div class="angmach" title="${esc(T('angCorrTip'))}">${dl.map(x => `<span>${esc(ST.plan.names[x.i] || 'B' + (x.i + 1))}</span><b class="${x.d > 0 ? 'v-ok' : 'v-warn'}">Δ ${sgn(x.d, 2)}°</b><span>${fx(x.a, 2)}°</span>`).join('')}</div>`
      : `<div class="hintline">${T('angMachNone')}</div>`}`;
  const flow = `<div class="angflow">${chip('plan', 'angPlan', 'angPlanTip')}<span>·</span>${chip('rep', 'angRep', 'angRepTip')}<span>→ Δ →</span>${chip('brd', 'angBoard', 'angBoardTip')}</div>
      <div>${T('angFlowHint')}</div>
      <div>${T('angAdjHint')}</div>
      <div>${T('kbdNote')}</div>`;
  /* TRES BLOQUES, en el orden en que se trabaja: se teclean los DATOS, se mira
     el RESULTADO, y solo entonces se APLICA al tablero. Antes eran una sola
     columna de treinta controles y el botón que escribe en el tablero quedaba
     entre el interruptor y las estadísticas. */
  const blk = (n: number, k: I18nKey, body: string, ayuda: string = ''): string =>
    `<div class="grp angblk" data-blk="ang${n}">${ayuda
      ? eyebrowH('anghelp', `${n} · ${T(k)}`, ayuda) : `<div class="eyebrow">${n} · ${T(k)}</div>`}<div class="body">${body}</div></div>`;
  const datos = `
    <label class="tag" for="angbrd">${T('angBoardSel')}</label>
    <select id="angbrd" class="angname" data-abd="1" title="${esc(T('angBoardSelTip'))}">${brdOpts}</select>
    <div class="hintline">${T('angBoardInfo').replace('{b}', `<b>${esc(boardName)}</b>`)}</div>
    <label class="tag" for="angname">${T('angName')}</label>
    <input type="text" id="angname" class="angname" data-ann="1" value="${esc(nm)}" maxlength="80">
    ${lista}
    ${sw('anginmode', 'angInMode', angUI.inMode === 'adj', 'angInAbs', 'angInAdj')}
    <div class="tw mt6"><table class="angtab ${odFree() ? 'odfree' : ''}"><colgroup><col class="c0"><col class="c1"><col class="c2"><col class="c3"><col class="c4"></colgroup><thead><tr><th scope="col">${T('nBend')}</th>
      <th scope="col" class="hplan" title="${esc(T('angPlanTip'))}">${T('angPlan')}</th>
      <th scope="col" class="hrep" title="${esc(T('angRepTip') + ' · ' + T(angUI.inMode === 'adj' ? 'angInAdj' : 'angInAbs'))}">${angUI.inMode === 'adj' ? T(ds && rep < 0 ? 'angAdjMeanCol' : 'angAdjCol') : ds && rep < 0 ? T('angMeanCol') : T('angRep')}</th>
      <th scope="col" title="${esc(T(angUI.inMode === 'adj' ? 'angAdjOutTip' : 'angDeltaTip'))}">${T(angUI.inMode === 'adj' ? 'angAdjOut' : 'angDevCol')}</th>
      <th scope="col" class="hbrd" title="${esc(T('angBoardTip'))}">${T('angBoardNew')}</th></tr></thead><tbody>${odBody(M, body, 5)}</tbody></table></div>
    ${odBar(M)}
    <div class="row mt6"><button class="btn sm grow" data-a="angnom" title="${esc(T('angNomTip'))}">${T('angNom')}</button></div>
    ${S.planMissing > 0 ? `<div class="hintline v-warn">${T('angPlanMissing').replace('{n}', String(S.planMissing))}</div>` : ''}
    ${noisy ? `<div class="hintline v-warn">${T('angNoiseWarn').replace('{n}', String(noisy)).replace('{m}', String(nUsed))}</div>` : ''}
    ${!ds || nUsed < 2 ? `<div class="hintline v-warn">${T('angOneNote')}</div>` : ''}`;
  const resultado = `<div class="stats">
      ${stat(T('angMaxAbs'), fx(S.maxAbs, 3) + U, S.n ? cls(S.maxAbs, tol) : '')}
      ${stat(T('statRms'), fx(S.rms, 3) + U)}
      ${stat(T('angMean'), (S.n ? sgn(S.mean, 3) : '—') + U)}
      ${stat(T('statOut'), `${S.n ? S.out : '—'}<span class="u">/${S.n}</span>`, S.n ? (S.out ? 'v-bad' : 'v-ok') : '')}
      ${stat(T('angN'), `${S.n}<span class="u">/${S.rows.length}</span>`)}
    </div>
    <div class="eyebrow" style="padding-left:0">${T('angChart')}</div>
    ${angleChart(S.rows, tol, APP_PAL)}
    <div class="row mt6"><button class="btn sm grow" data-a="angbow" aria-expanded="${angUI.bow}"
      title="${esc(T('angBowTip'))}">${T('angBow')}</button></div>
    ${angUI.bow ? `<div class="angbowbox">${bowBlock(M, S)}</div>` : ''}`;
  const aplicar = `${sw('angout', 'angOutMode', toBoard, 'angOutPiece', 'angOutBoard')}
    <div class="hintline">${outHint}</div>
    ${toBoard ? '' : `${sw('angas', 'angAsMode', angUI.as === 'model', 'angAsDs', 'angAsModel')}
    <div class="hintline">${T(angUI.as === 'model' ? 'angAsModelHint' : 'angAsDsHint')}</div>`}
    <div class="row mt6">${first}${second}${each}
      <button class="btn sm grow" data-a="report">${T('bRep')}</button></div>
    ${angUI.note ? `<div class="hintline v-ok" role="status">${esc(angUI.note)}</div>` : ''}
    ${mach}`;
  return blk(1, 'angB1', datos, flow) + blk(2, 'angB2', resultado) + blk(3, 'angB3', aplicar);
}
