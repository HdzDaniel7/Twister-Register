/* =========================================================================
   PESTAÑA COMPENSACIÓN — ganancias del lazo, qué parámetros corregir, y la
   tabla de comando donde lo ÚNICO editable es la Δ aplicada. Esa celda va como
   la de una hoja de cálculo y admite tres cosas: un operador al principio
   opera sobre LO QUE MUESTRA (`+2`), `c` nombra lo que calculó el lazo
   (`c+2`), y un número suelto —o `=` delante— es ABSOLUTO. El parser está en
   engine/expr.ts, no en el motor de cinemática.
   ========================================================================= */
import * as E from '../engine.ts';
import { T } from '../i18n.ts';
import type { Model } from '../types.ts';
import { ST, activeDataset, syncTweak, loopPieces, loopMeasured, heldOn, nominalModel } from '../state.ts';
import { fx, cls, esc, nfield, oriTag, sgn, srcTag } from './fmt.ts';
import type { I18nKey } from './fmt.ts';

/** Las ganancias del RODADO y del AVANCE, cada una solo cuando su corrección
 *  está encendida: dos mandos que no hacen nada son ruido en un panel que ya
 *  está lleno.
 *
 *  Van aparte de gainW/gainT porque no son la misma magnitud. `gainW` y
 *  `gainT` son constantes de recuperación elástica —cuánto se abre la barra al
 *  soltarla, y eso depende del plano en que se dobló—. El rodado no tiene
 *  resorte: se corregía entero, o sea a ganancia 1.0, que es justo lo que se
 *  prohíbe para el ángulo porque oscila con el ruido de medición. Y el avance
 *  se corregía con la constante elástica, cuando lo que lo desvía es el
 *  deslizamiento, que es otro fenómeno.
 *
 *  La rejilla de las ganancias es `fgrid pair` —dos pares etiqueta/campo por
 *  renglón— justamente por esto: con las cuatro encendidas, un par por renglón
 *  empujaba la tabla de comandos hacia abajo y se dejaba de ver la mitad de las
 *  filas. En COMPENSAR manda la tabla. */
function gainExtra(C: typeof ST.comp): string {
  /* El porqué va en el tooltip y no en una línea de ayuda: el modo Compensar
     es el «modo taller», donde la tabla de comandos manda, y cada línea de
     texto que se añade arriba son filas de comando que se dejan de ver. */
  const tip = ` title="${esc(T('gainNote'))}"`;
  const out: string[] = [];
  if (C.doRot) {
    out.push(`<label${tip}>${T('gainR')}</label>`
      + nfield('.05', `min="0" max="1" data-c="gainR"${tip}`, C.gainR ?? E.COMP_DEFAULT.gainR));
  }
  if (C.doFeed) {
    out.push(`<label${tip}>${T('gainF')}</label>`
      + nfield('.05', `min="0" max="1" data-c="gainF"${tip}`, C.gainF ?? E.COMP_DEFAULT.gainF));
  }
  return out.join('');
}

/* --- pestaña COMPENSACIÓN ----------------------------------------------- */
/* Las medidas son fijas: en esta tabla lo ÚNICO editable es la Δ aplicada. Lo
   que se escribe ahí lo interpreta evalCell(), en engine/expr.ts.           */
export function paneComp(M: Model): string {
  const D = activeDataset(), C = ST.comp, ori = E.orientations(M);
  const redonda = M.section.kind === 'round';
  if (!D) return `<div class="pane on"><div class="grp"><div class="body">
    <div role="alert" class="warnbox mt10">${T('noMeas')}</div></div></div></div>`;
  const cmd = ST.command;
  syncTweak(M.bends.length);
  /* lo que sugiere el lazo, sin tocar */
  /* lo que consume el lazo: la pieza activa, o la mediana de las visibles */
  const piezas = loopPieces();
  /* A1-bis. Compensar desde menos de LOOP_MIN_N piezas persigue la dispersión
     de esa pieza y la siguiente puede salir peor: la constante existe desde la
     Fase 0 y hasta hoy no la leía nadie. El botón se apaga y dice por qué; la
     salida es marcar la casilla del lote, que es lo que sube la cuenta. */
  const pocas = piezas.length < E.LOOP_MIN_N;
  /* la casilla cuenta las que ENTRARÍAN si se marca —las visibles—, no las que
     entran ahora: con la casilla apagada siempre sería «1» y no diría nada */
  const vis = ST.datasets.filter(d => d.visible);
  const meas = loopMeasured() || D.model.bends;
  const calc = E.compensate(cmd, nominalModel().bends, meas, C, ori);
  /* Con el amarre o la carga puestos, el 3D puede estar enseñando la pieza
     ASENTADA mientras el lazo corrige contra la LIBRE: `compensate()` recibe
     `M.bends`, que es el nominal sin fixture, y ni siquiera mira los
     interruptores. Hasta el 2026-09-19 eso no se decía en esta pantalla, que es
     justo donde se decide sobre material. No es una opinión sobre cuál de las
     dos debe mandar —esa pregunta sigue abierta en C.3—: es lo que el programa
     hace HOY, dicho donde se nota. */
  const sujeta = heldOn();
  const pred = ST.pred;
  const n = Math.min(M.bends.length, calc.length, cmd.length);

  /* una tríada de columnas por parámetro, y solo de los que se están
     corrigiendo: con doAngle solo, la tabla se queda en 6 columnas */
  const cols: { k: 'angle' | 'rot' | 'feed'; lab: string; u: string; d: number }[] = [];
  if (C.doAngle) cols.push({ k: 'angle', lab: T('ang'), u: '°', d: 3 });
  if (C.doRot) cols.push({ k: 'rot', lab: T('rot'), u: '°', d: 3 });
  if (C.doFeed) cols.push({ k: 'feed', lab: T('feed'), u: 'mm', d: 2 });

  const head = cols.map(c => `<th scope="col">${c.lab} ${T('cNow')}</th>
    <th scope="col"${c.k === 'angle' ? ` title="${esc(T('angSenseTip'))}"` : ''}>${T('cCalc')}</th><th scope="col" class="dcol"${c.k === 'angle' ? ` title="${esc(T('angSenseTip'))}"` : ''}>${T('cAdj')}</th><th scope="col">${T('cNew')} ${c.u}</th>`).join('');

  /* Hasta dónde llega la MEDIDA. Más allá, `compensate()` devuelve el comando
     sin tocar, y la tabla lo pintaba como «+0.000» — que se lee igual que un
     doblez que salió perfecto. Un CSV con 12 puntos sobre un modelo de 15
     dejaba B13, B14 y B15 dando por buenos unos dobleces que nadie midió. */
  const medidos = meas.length;

  /* DE DÓNDE SALEN ESTOS NÚMEROS.
     La insignia SIM/MED existía, pero solo se veía en el lateral `#rt` y en el
     cajón de piezas — y el modo Compensar oculta `#rt` a propósito («modo
     taller»). O sea que el único sitio donde se decide sobre material era el
     único donde no se veía si el medido era una pieza escaneada o una que
     inventó simulate(). */
  const usadas = C.batch && piezas.length > 1 ? piezas : [D];
  const simuladas = usadas.filter(d => d.src === 'sim' || d.src === 'verify');
  const fuente = C.batch && piezas.length > 1
    ? `<span class="srcbadge meas" title="${T('batchTip')}">${T('batchUse')} ${piezas.length}</span>`
      + (simuladas.length ? srcTag('sim') : srcTag(usadas[0].src))
    : srcTag(D.src);
  const avisoSim = simuladas.length
    ? `<div role="alert" class="warnbox mb6">${T('compSim').replace('{n}', String(simuladas.length))}</div>` : '';
  const avisoSujeta = sujeta
    ? `<div role="alert" class="warnbox mb6">${T('compHeld')}</div>` : '';
  /* Y cuántos dobleces sostienen de verdad la cuenta. */
  const avisoCorto = medidos < M.bends.length
    ? `<div role="alert" class="warnbox mb6">${T('compShort')
        .replace('{a}', String(medidos)).replace('{b}', String(M.bends.length))}</div>` : '';

  const rows: string[] = [];
  for (let i = 0; i < n; i++) {
    const sinMedir = i >= medidos;
    const cells = cols.map(c => {
      const now = cmd[i][c.k];
      if (sinMedir) {
        /* Guion, no cero: no hay número que enseñar, y la celda de ajuste no se
           puede editar porque no hay cálculo sobre el que operar. */
        return `<td class="v-dim">${fx(now, c.d)}</td>
          <td class="v-dim nomeas">—</td>
          <td class="dcol v-dim nomeas">—</td>
          <td class="v-dim">${fx(now, c.d)}</td>`;
      }
      /* el Δ de ÁNGULO va en sentido de doblez (+ dobla más), sea cual sea el
         signo del ángulo base; rodado y avance, con su signo crudo */
      const s = c.k === 'angle' ? E.bendSense(now) : 1;
      const dCalc = s * (calc[i][c.k] - now);
      const tw = ST.tweak[i][c.k];
      const dApp = dCalc + tw;
      return `<td class="v-dim">${fx(now, c.d)}</td>
        <td class="v-dim">${sgn(dCalc, c.d)}</td>
        <td class="dcol"><input type="text" data-tw="${i}" data-k="${c.k}"
          class="${tw ? '' : 'z'}" title="c = ${fx(dCalc, c.d)}" value="${sgn(dApp, c.d)}"></td>
        <td class="${Math.abs(dApp) > 1e-4 ? 'v-warn' : 'v-dim'}">${fx(now + s * dApp, c.d)}</td>`;
    }).join('');
    const dirty = ST.tweak[i].angle || ST.tweak[i].rot || ST.tweak[i].feed;
    rows.push(`<tr class="clk ${i === ST.sel ? 'sel' : ''} ${dirty ? 'hasd' : ''} ${sinMedir ? 'nomeas' : ''}"
      title="${sinMedir ? T('rowNoMeas') : (dirty ? T('tweakOn') : '')}" data-r="${i}">
      <td>B${i + 1}</td><td>${oriTag(ori[i], redonda)}</td>${cells}</tr>`);
  }

  return `<div class="pane on"><div class="grp"><div class="eyebrow">${T('gains')}</div><div class="body">
    ${/* En una redonda `gainW` y `gainT` son dos nombres de un número (ver
          `orientations()`), y el motor ya solo lee uno. Enseñar los dos campos
          invitaba a teclear en el que no se usa. */''}
    <div class="fgrid pair">${redonda
      ? `<label>${T('gainOne')} ${oriTag('T', true)}</label>
      ${nfield('.05', 'min="0" max="1" data-c="gainT"', C.gainT)}`
      : `<label>${T('gainW')} ${oriTag('W')}</label>
      ${nfield('.05', 'min="0" max="1" data-c="gainW"', C.gainW)}
      <label>${T('gainT')} ${oriTag('T')}</label>
      ${nfield('.05', 'min="0" max="1" data-c="gainT"', C.gainT)}`}
      ${gainExtra(C)}</div>
    ${redonda ? `<div class="hintline">${T('secOneConst')}</div>` : ''}
    <div class="eyebrow" style="padding-left:0">${T('what')}</div>
    <div class="row wrap">
      ${[['doAngle', 'cAng'], ['doRot', 'cRot'], ['doFeed', 'cFeed']].map(([k, l]) =>
      `<label class="row" style="gap:4px"><input type="checkbox" data-c="${k}" ${C[k as 'doAngle' | 'doRot' | 'doFeed'] ? 'checked' : ''}>${T(l as I18nKey)}</label>`).join('')}</div>
    <label class="row" style="gap:4px;margin-top:4px" title="${T('batchTip')}">
      <input type="checkbox" data-c="batch" ${C.batch ? 'checked' : ''}>
      <span class="lbt">${T('batchUse').replace(/\s(\S+\s\S+)$/, ' <span class="nw">$1')}&nbsp;<b>${vis.length}</b></span></span></label>
    <div class="hintline">${T('formula')}</div>
    ${C.batch && piezas.length > 1
      ? `<div class="hintline">${T('batchOn').replace('%n', String(piezas.length))}</div>`
      : (ST.datasets.filter(d => d.visible).length > 1
         ? `<div class="hintline">${T('batchHint')}</div>` : '')}
    ${pocas ? `<div role="alert" class="warnbox mt6">${T('compFewN')
      .replace('{a}', String(piezas.length)).replace('{n}', String(E.LOOP_MIN_N))}</div>` : ''}
    <div class="row mt6"><button class="btn pri grow" data-a="apply" ${pocas ? 'disabled' : ''}
      ${pocas ? `title="${esc(T('compFewN').replace('{a}', String(piezas.length)).replace('{n}', String(E.LOOP_MIN_N)))}"` : ''}>${T('apply')}</button>
      <button class="btn" data-a="resetcmd">${T('reset')}</button></div>
  </div></div>
  <div class="grp"><div class="eyebrow">${T('cmdTbl')} ${fuente}</div><div class="body">
    ${avisoSujeta}${avisoSim}${avisoCorto}
    ${cols.length ? `<div class="tw"><table class="cmd"
      style="min-width:${106 + cols.length * 174}px"><thead><tr>
      <th scope="col">${T('nBend')}</th><th scope="col">${T('ori')}</th>${head}</tr></thead>
      <tbody>${rows.join('')}</tbody></table></div>
    <div class="row mt6"><span class="grow"></span>
      <button class="btn sm" data-a="zerotw">${T('zeroTw')}</button></div>
    <div class="hintline">${T('cellNote')}</div>`
    : `<div role="alert" class="warnbox mt10">${T('what')}: —</div>`}
    ${pred ? `<div class="eyebrow" style="padding-left:0">${T('predict')}</div>
      <div class="stats"><div class="stat"><div class="k">${T('statMaxA')}</div>
        <div class="v ${cls(pred._maxA as number, M.tol.angle)}">${fx(pred._maxA as number, 3)}<span class="u">°</span></div></div>
      <div class="stat"><div class="k">${T('statTip')}</div>
        <div class="v ${cls(pred._tip as number, M.tol.point)}">${fx(pred._tip as number, 2)}<span class="u">mm</span></div></div></div>` : ''}
    <button class="btn mt6" style="width:100%" data-a="verify">${T('verify')}</button>
  </div></div></div>`;
}
