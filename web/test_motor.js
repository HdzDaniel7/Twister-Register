#!/usr/bin/env node
/**
 * Pruebas de regresión del motor de src/engine.js — sin navegador.
 *
 *     node test_motor.js          (o  npm test)
 *
 * Importa el motor como módulo ES: es exactamente el código que esbuild
 * empotra en barcomp_viewer.html, no una copia.
 * Sale con código 1 si alguna prueba falla.
 *
 * Correr esto DESPUÉS de cada cambio en src/ y ANTES de `node build.mjs`.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { Matrix4, Euler, Vector3 } from 'three';
import * as E from './src/engine.ts';
import { I18N, LANGS, LANG, setLang, T } from './src/i18n.ts';
import { FEAT_SAME } from './src/i18n/feat/index.ts';
import { esc, safeColor, COLOR_FALLBACK } from './src/safe.ts';
/* history.ts no toca el DOM —guarda documentos y los vuelve a cargar por el
   mismo camino que abrir un archivo— así que se prueba aquí y no solo en el
   banco de Edge, que corre entero o no corre. */
import { ST, loadModel, syncModel, syncTweak, addMark, addPedestal,
         heldOfVariant, heldResult, heldSlots, heldStats, seedFixture, seedPinsFor,
         placeMatrix, refModelFree, shownBasis, setPedestals, shownPath,
         addAngleDataset, renameDataset, angleSummary, applyAngleRec,
         recomputeAll, setPlanNominal, setPlanName, reportsOf, addReport, setReportVals,
         setReportUse, renameReport, removeReport, reportSummary,
         syncPlan, addDatum, setDatum, seedDatums321,
         pivotWorld, setPlaceAbs, repivot, trackPivot, bowChanged, shownPis, marksPis,
         setPlaceIn, setPlaceAngle, pivotShown, frameMatrix, placeMatrix as placeMatrixS, shownBowPath, addDataset } from './src/state.ts';
import { ptUI, ptResult, ptSceneMatrix, setPtMeas, setPtEditTyped, ptEditTyped } from './src/ptstate.ts';
import * as H from './src/app/history.ts';
import { shopShow, shopRead, shopShowXyz, shopAxisLabel, axisLabel,
         SHOP_AXIS_LABEL, SHOP_AXIS_SIGN } from './src/i18n/axes.ts';
import { plAtText, designOf, nominalModel, devOf, hasBowCmp, shownFormOf, settleLocal, physModel,
         applyAngleRecRows, sbFromPieces, formUnder, condRelease } from './src/state.ts';
import { angUI, angSummary, bowView } from './src/panels/angles.ts';
import { proxUI, proxResult } from './src/proxstate.ts';

let fails = 0;
function ok(name, cond, detail = '') {
  console.log(`${cond ? ' PASA' : 'FALLA'}  ${name}${detail ? '   ' + detail : ''}`);
  if (!cond) fails++;
}
const maxAbs = a => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0);

/* ======================================================================== */
console.log('\n— cinemática —');

const M = E.demoModel();
const P = E.fk(M).pis;

ok('fk devuelve n+2 puntos', P.length === M.bends.length + 2, `${P.length} pts`);

const back = E.ik(P, M.bends.map(b => b.radius));
let e = 0;
back.bends.forEach((b, i) => {
  e = Math.max(e,
    Math.abs(b.feed - M.bends[i].feed),
    Math.abs(b.angle - M.bends[i].angle),
    Math.abs(E.wrap180(b.rot - M.bends[i].rot)));
});
ok('ida y vuelta FK -> IK exacta', e < 1e-9, `error máx ${e.toExponential(2)}`);
ok('cola preservada', Math.abs(back.tail - M.tail) < 1e-9);

/* longitud desarrollada = sum(rectas) + sum(arcos) */
const path_ = E.buildPath(M);
const rectas = M.bends.reduce((a, b, i) =>
  a + b.feed - E.trimOf(b) - (i ? E.trimOf(M.bends[i - 1]) : 0), 0);
const arcos = M.bends.reduce((a, b) => a + (b.radius || 0) * E.bendDecomp(b).theta, 0);
const colaL = M.tail - E.trimOf(M.bends[M.bends.length - 1]);
ok('longitud desarrollada coherente',
   Math.abs(path_.total - (rectas + arcos + colaL)) < 1e-6,
   `${path_.total.toFixed(1)} mm`);

const fin = path_.samples[path_.samples.length - 1].p;
ok('trayectoria termina en la punta libre', fin.distanceTo(P[P.length - 1]) < 1e-6);

const mf = E.machineFeeds(M);
ok('avances de máquina positivos', mf.every(v => v > 0), `mín ${Math.min(...mf).toFixed(1)} mm`);

const ori = E.orientations(M);
ok('orientaciones solo W o T', ori.every(o => o === 'W' || o === 'T'),
   `W=${ori.filter(o => o === 'W').length} T=${ori.filter(o => o === 'T').length}`);

/* ======================================================================== */
console.log('\n— longitudes por doblez —');
{
  const L = E.rowLengths(M);
  ok('rowLengths da una fila por doblez', L.length === M.bends.length);

  /* `machineFeeds()` no se comprueba contra `rowLengths()`: las dos delegan en
     `straightOf()` desde que la cuenta se unificó, así que compararlas es
     comparar una función consigo misma. Lo que sí se comprueba, arriba, es que
     los avances salen positivos, y más abajo que una pieza imposible los da
     negativos. */

  ok('arco(i) coincide con radius·θ',
     maxAbs(L.map((r, i) =>
       r.arc - (M.bends[i].radius || 0) * E.bendDecomp(M.bends[i]).theta)) < 1e-12);

  ok('cum(i) = cum(i−1) + recta(i) + arco(i)',
     maxAbs(L.map((r, i) =>
       r.cum - ((i ? L[i - 1].cum : 0) + r.straight + r.arc))) < 1e-12);

  ok('developedLength = cum del último + la cola',
     Math.abs(E.developedLength(M) - E.buildPath(M).total) < 1e-9,
     `${E.developedLength(M).toFixed(3)} mm`);

  ok('la cola descuenta el trim del último doblez',
     Math.abs(E.tailStraight(M) - (M.tail - E.trimOf(M.bends[M.bends.length - 1]))) < 1e-12);

  /* la estación de la cinta cae a medio arco */
  const st = E.bendStations(M);
  ok('bendStations[i] cae en cum(i−1) + recta(i) + arco(i)/2',
     maxAbs(st.map((v, i) =>
       v - ((i ? L[i - 1].cum : 0) + L[i].straight + L[i].arc / 2))) < 1e-12);

  /* un doblez recto no genera arco */
  {
    const M0 = E.normalizeModel({
      ...M, bends: M.bends.map((b, i) => i === 2 ? { ...b, rot: 0, angle: 0 } : b),
    });
    const L0 = E.rowLengths(M0);
    ok('con desvío 0 el arco vale 0', Math.abs(L0[2].arc) < 1e-12);
    ok('con desvío 0 cum solo suma la recta',
       Math.abs(L0[2].cum - (L0[1].cum + L0[2].straight)) < 1e-12);
    ok('con desvío 0 la recta es feed − trim(1) (trim propio nulo)',
       Math.abs(L0[2].straight - (M0.bends[2].feed - E.trimOf(M0.bends[1]))) < 1e-12);
  }

  /* escritura inversa de la columna «Recta» */
  {
    const i = 5, objetivo = 87.5;
    const M2 = E.normalizeModel({
      ...M, bends: M.bends.map((b, k) =>
        k === i ? { ...b, feed: E.feedForStraight(M, i, objetivo) } : b),
    });
    ok('feedForStraight deja la recta pedida',
       Math.abs(E.straightOf(M2, i) - objetivo) < 1e-9,
       `${E.straightOf(M2, i).toFixed(4)} mm`);
    ok('feedForStraight es la inversa exacta de straightOf',
       maxAbs(M.bends.map((_, k) =>
         E.feedForStraight(M, k, E.straightOf(M, k)) - M.bends[k].feed)) < 1e-12);
    ok('tocar un feed no mueve las rectas de los demás dobleces',
       maxAbs(M.bends.map((_, k) =>
         k === i ? 0 : E.straightOf(M2, k) - E.straightOf(M, k))) < 1e-12);
  }

  /* LA COLA SE TECLEA DE TANGENCIA A TANGENCIA (2026-09-22). Era el único sitio
     donde se tecleaba un PI a PI, y la palabra «Cola» nombraba dos números: el
     campo decía 160.00 y el pie 154.66. Quien sumaba el último Σ L más la cola
     del campo se iba 5.34 mm por encima de la desarrollada, sin que nada
     estuviera mal calculado. */
  {
    ok('tailForStraight es la inversa exacta de tailStraight',
       Math.abs(E.tailForStraight(M, E.tailStraight(M)) - M.tail) < 1e-12);
    const objetivo = 120;
    const MT = E.normalizeModel({ ...M, tail: E.tailForStraight(M, objetivo) });
    ok('  y deja la recta de salida pedida',
       Math.abs(E.tailStraight(MT) - objetivo) < 1e-9, `${E.tailStraight(MT).toFixed(4)} mm`);
    const ultimo = E.rowLengths(M)[M.bends.length - 1].cum;
    ok('Σ L del último + la RECTA de la cola = la desarrollada',
       Math.abs(ultimo + E.tailStraight(M) - E.developedLength(M)) < 1e-12);
    ok('  y con el PI a PI no cerraba: sobraba el trim del último doblez',
       Math.abs((ultimo + M.tail - E.developedLength(M))
                - E.trimOf(M.bends[M.bends.length - 1])) < 1e-12,
       `${(ultimo + M.tail - E.developedLength(M)).toFixed(3)} mm de más`);
  }

  /* EL Δ DE LA COLUMNA «RECTA» ES UN Δ DE RECTA (2026-09-22). La recta no es un
     campo guardado: sale del avance menos los dos trims. Un Δ de ÁNGULO mueve
     dos rectas sin tocar ningún avance, así que una columna que enseñara el Δ
     del AVANCE marcaba cero mientras la fila cambiaba de largo, y Σ L subía
     menos de lo que sumaba la fila. */
  {
    const v = { base: M, deltas: E.zeroDeltas(M.bends.length), tailDelta: 0 };
    v.deltas[4].angle = 1.5;
    const eff = E.effectiveModel(v);
    const LB = E.rowLengths(M), LE = E.rowLengths(eff);

    ok('un Δ de ángulo NO mueve ningún avance',
       maxAbs(eff.bends.map((b, k) => b.feed - M.bends[k].feed)) < 1e-12);
    ok('  pero acorta DOS rectas: la suya y la de al lado',
       Math.abs(LE[4].straight - LB[4].straight + 0.869) < 5e-4
       && Math.abs(LE[5].straight - LB[5].straight + 0.869) < 5e-4,
       `${(LE[4].straight - LB[4].straight).toFixed(4)} y ${(LE[5].straight - LB[5].straight).toFixed(4)} mm`);
    ok('  y las ajenas no se mueven',
       maxAbs(LB.map((r, k) => (k === 4 || k === 5) ? 0 : LE[k].straight - r.straight)) < 1e-12);

    ok('straightDelta es exactamente lo que la fila tiene que enseñar',
       maxAbs(LB.map((r, k) => E.straightDelta(M, eff, k) - (LE[k].straight - r.straight))) < 1e-12);
    ok('base + Δ de recta = la recta de la PIEZA, en todas las filas',
       maxAbs(LB.map((r, k) => r.straight + E.straightDelta(M, eff, k) - LE[k].straight)) < 1e-12);
    ok('  así Σ L sube lo que suman la recta pintada, su Δ y el arco',
       maxAbs(LE.map((r, k) => r.cum - ((k ? LE[k - 1].cum : 0)
         + LB[k].straight + E.straightDelta(M, eff, k) + r.arc))) < 1e-12);

    /* la vuelta: se teclea un Δ de recta y se guarda un Δ de avance */
    for (const [k, ds] of [[4, -2.5], [5, 0.8], [0, 3]]) {
      const w = { base: M, deltas: v.deltas.map(d => ({ ...d })), tailDelta: 0 };
      /* el efectivo ANTES de escribir: effectiveModel() reemplaza w.deltas */
      const ew = E.effectiveModel(w);
      w.deltas[k].feed = E.feedDeltaForStraightDelta(M, ew, k, ds);
      ok(`feedDeltaForStraightDelta deja el Δ de recta pedido en B${k + 1}`,
         Math.abs(E.straightDelta(M, E.effectiveModel(w), k) - ds) < 1e-9,
         `${E.straightDelta(M, E.effectiveModel(w), k).toFixed(6)} vs ${ds}`);
    }
    ok('con los trims quietos, un Δ de avance Y uno de recta son el mismo número',
       Math.abs(E.feedDeltaForStraightDelta(M, M, 7, 0.8) - 0.8) < 1e-12);

    /* y la cola, que no tiene Δ que teclear pero se la come igual */
    const vu = { base: M, deltas: E.zeroDeltas(M.bends.length), tailDelta: 0 };
    vu.deltas[M.bends.length - 1].angle = 2;
    const effu = E.effectiveModel(vu);
    ok('un Δ en el ÚLTIMO doblez mueve la recta de la cola',
       Math.abs(E.tailStraightDelta(M, effu)) > 0.5,
       `${E.tailStraightDelta(M, effu).toFixed(3)} mm`);
    ok('  y el pie cierra: Σ L del último + cola + su Δ = la desarrollada',
       Math.abs(E.rowLengths(effu)[M.bends.length - 1].cum
                + E.tailStraight(M) + E.tailStraightDelta(M, effu)
                - E.developedLength(effu)) < 1e-12);
  }

  /* LA TABLA DE AJUSTES NO SE MUEVE SOLA (2026-09-22, misma tarde). Lo de
     arriba es lo que un Δ de angulo le HACE a la recta; esto es lo que el
     programa hace con ello. Pedido por el taller: «cuando modifico
     compensaciones de los angulos me modifica compensaciones de distancias, mi
     tabla se deberia conservar con los ajustes que yo de». `setDelta()`
     recoloca los Δ de avance para dejar las rectas de la PIEZA quietas, igual
     que `editBend()` en la base. El avance se mueve, y tiene que moverse. */
  {
    const nb = M.bends.length;
    const mkv = () => E.syncDeltas({ id: 'v', name: 'v', base: E.cloneModel(M),
                                     deltas: [], tailDelta: 0 });

    const v = mkv();
    E.setDelta(v, 4, 'angle', 1.5);
    const eff = E.effectiveModel(v);
    ok('setDelta: un Δ de angulo deja las DOS rectas donde estaban',
       Math.abs(E.straightOf(eff, 4) - E.straightOf(M, 4)) < 1e-9
       && Math.abs(E.straightOf(eff, 5) - E.straightOf(M, 5)) < 1e-9,
       `${E.straightOf(eff, 4).toFixed(6)} y ${E.straightOf(eff, 5).toFixed(6)}`);
    ok('  o sea que la columna del Δ de la Recta se queda en cero',
       Math.abs(E.straightDelta(M, eff, 4)) < 1e-9
       && Math.abs(E.straightDelta(M, eff, 5)) < 1e-9);
    ok('  y el angulo tecleado sigue siendo el tecleado',
       Math.abs(v.deltas[4].angle - 1.5) < 1e-12);
    ok('  el precio es el AVANCE: 0.869 mm en cada una de las dos filas',
       Math.abs(v.deltas[4].feed - 0.869) < 5e-4 && Math.abs(v.deltas[5].feed - 0.869) < 5e-4,
       `${v.deltas[4].feed.toFixed(4)} y ${v.deltas[5].feed.toFixed(4)} mm`);
    ok('  y ninguna fila ajena toca su avance',
       maxAbs(v.deltas.map((d, k) => (k === 4 || k === 5) ? 0 : d.feed)) < 1e-12);
    /* la barra CRECE: antes el doblez se comia 1.738 mm de recta y ahora no */
    ok('  con las rectas quietas la barra de corte CRECE 1.178 mm',
       Math.abs((E.cutLength(eff) - E.cutLength(M)) - 1.178) < 5e-4,
       `${(E.cutLength(eff) - E.cutLength(M)).toFixed(4)} mm`);

    /* lo que se conserva es la recta EFECTIVA, no la de la base */
    const w = mkv();
    const ew = E.effectiveModel(w);
    w.deltas[4].feed = E.feedDeltaForStraightDelta(w.base, ew, 4, 0.8);
    E.setDelta(w, 4, 'angle', 1.5);
    ok('un Δ de RECTA ya tecleado sobrevive a corregir el angulo',
       Math.abs(E.straightDelta(M, E.effectiveModel(w), 4) - 0.8) < 1e-9,
       `${E.straightDelta(M, E.effectiveModel(w), 4).toFixed(6)} vs 0.8`);

    /* el ultimo doblez no tiene fila siguiente: le toca a la cola */
    const u = mkv();
    E.setDelta(u, nb - 1, 'angle', 1.5);
    ok('un Δ en el ULTIMO doblez deja quieta la recta de la cola',
       Math.abs(E.tailStraight(E.effectiveModel(u)) - E.tailStraight(M)) < 1e-9,
       `${E.tailStraight(E.effectiveModel(u)).toFixed(6)}`);
    /* el último doblez de DEMO es negativo: +1.5 lo CIERRA (sentido de
       doblez), el trim crece y la cola se alarga, igual que en B5 */
    ok('  y lo paga tailDelta, no la recta',
       Math.abs(u.tailDelta - 0.406) < 5e-4, `${u.tailDelta.toFixed(4)} mm`);

    /* una clave que no mueve el trim entra por el camino corto */
    const t = mkv();
    E.setDelta(t, 4, 'twist', 3);
    ok('un Δ que no toca el trim no recoloca ningun avance',
       Math.abs(t.deltas[4].twist - 3) < 1e-12
       && maxAbs(t.deltas.map(d => d.feed)) < 1e-12 && t.tailDelta === 0);

    /* EL RODADO NO MUEVE EL TRIM, y por eso se fue de las dos listas de claves
       de trim el 2026-09-25. `trimOf()` es `radius * tan(theta/2)` y
       `bendDecomp()` saca theta del angulo y nada mas: el rodado inclina el
       PLANO en el que se dobla, no cuanto se dobla. Mientras estuvo en la lista,
       teclear un rodado recalculaba `straight + trim + trim` sobre la misma
       recta y devolvia el mismo avance.

       Se prueban las dos mitades. Primero la de abajo: el trim con el mismo
       doblez a cuatro rodados. Y luego la de arriba: con un Δ de recta ya
       tecleado —que es el caso en el que ese camino REESCRIBIA el Δ de avance en
       vez de dejarlo quieto—, poner el rodado no puede mover ni un avance. */
    const rotaciones = [-180, -90, 0, 33.3, 90, 180];
    const trims = rotaciones.map(r => E.trimOf({ ...M.bends[4], rot: r }));
    ok('el trim no depende del rodado: mismo doblez, seis rodados, un solo trim',
       maxAbs(trims.map(x => x - trims[0])) === 0, `${trims[0].toFixed(15)} mm`);

    {
      const g = mkv();
      E.setDelta(g, 2, 'feed', 5);
      E.setDelta(g, 3, 'angle', 1.5);
      const feedsAntes = g.deltas.map(d => d.feed), colaAntes = g.tailDelta;
      let peor = 0;
      for (const r of rotaciones) {
        E.setDelta(g, 2, 'rot', r);
        peor = Math.max(peor, maxAbs(g.deltas.map((d, i) => d.feed - feedsAntes[i])),
                        Math.abs(g.tailDelta - colaAntes));
      }
      ok('un Δ de RODADO no mueve ningun avance, ni con Δ de recta puestos',
         peor === 0, `peor ${peor.toExponential(3)} mm en ${rotaciones.length} rodados`);
      ok('  y el rodado si queda escrito', Math.abs(g.deltas[2].rot - 180) < 1e-12,
         `${g.deltas[2].rot}`);
    }

    /* un radio tambien mueve el trim, y entra por el mismo sitio */
    const r = mkv();
    E.setDelta(r, 4, 'radius', 10);
    ok('un Δ de RADIO tambien deja las rectas quietas',
       Math.abs(E.straightOf(E.effectiveModel(r), 4) - E.straightOf(M, 4)) < 1e-9
       && Math.abs(E.straightOf(E.effectiveModel(r), 5) - E.straightOf(M, 5)) < 1e-9);
    ok('  y mueve el avance de verdad, no por redondeo',
       Math.abs(r.deltas[4].feed) > 1, `${r.deltas[4].feed.toFixed(3)} mm`);

    /* fuera de rango no revienta ni escribe */
    const z = mkv();
    E.setDelta(z, nb + 3, 'angle', 5);
    ok('un indice fuera de rango no escribe nada',
       maxAbs(z.deltas.map(d => d.angle + d.feed)) < 1e-12 && z.deltas.length === nb);

    /* LA OTRA MITAD: editar el angulo en la BASE tampoco puede mover la recta
       de la PIEZA. editBend() ya dejaba quietas las rectas de la base, pero el
       Δ de avance es un desplazamiento fijo y los trims con que se descuenta
       cambian con el angulo de la base: quedaba un residuo. Esto es lo que
       hace editBend(), con holdStraights() cerrando el hueco. */
    const e = mkv();
    E.setDelta(e, 3, 'angle', 2.5);
    const rectaPieza = [3, 4].map(k => E.straightOf(E.effectiveModel(e), k));
    const rectaBase = [3, 4].map(k => E.straightOf(e.base, k));
    const guarda = E.straightsAt(e, 3);
    e.base.bends[3].angle = e.base.bends[3].angle + 5;
    e.base.bends[3].feed = E.feedForStraight(e.base, 3, rectaBase[0]);
    e.base.bends[4].feed = E.feedForStraight(e.base, 4, rectaBase[1]);
    ok('sin holdStraights, cambiar el angulo de la BASE movia la recta de la pieza',
       Math.abs(E.straightOf(E.effectiveModel(e), 3) - rectaPieza[0]) > 1e-6);
    E.holdStraights(e, 3, guarda);
    ok('holdStraights devuelve las rectas de la PIEZA a donde estaban',
       Math.abs(E.straightOf(E.effectiveModel(e), 3) - rectaPieza[0]) < 1e-9
       && Math.abs(E.straightOf(E.effectiveModel(e), 4) - rectaPieza[1]) < 1e-9);
    ok('  y las de la BASE siguen quietas: las dos cuentas cuadran a la vez',
       Math.abs(E.straightOf(e.base, 3) - rectaBase[0]) < 1e-9
       && Math.abs(E.straightOf(e.base, 4) - rectaBase[1]) < 1e-9);
    ok('  asi que el Δ de la Recta sigue marcando lo que marcaba',
       maxAbs([3, 4].map(k => E.straightDelta(e.base, E.effectiveModel(e), k))) < 1e-9);

    /* el ruido de coma flotante no puede encender una fila entera */
    const q0 = mkv();
    E.holdStraights(q0, 5, E.straightsAt(q0, 5));
    ok('recolocar sin cambiar nada deja los avances en CERO, no en 1e-16',
       q0.deltas[5].feed === 0 && q0.deltas[6].feed === 0 && !E.hasDeltas(q0));
  }

  /* LA BARRA QUE SE GASTA NO ES EL CAMINO QUE RECORRE EL EJE (2026-09-22).
     `rowLengths()` servia a dos amos: la geometria —el eje que se dibuja, la
     cinta, los pedestales, los tramos del STEP— y el material, o sea cuanta
     barra recta hay que cortar. Se separan en engine/fibre.ts porque en cuanto
     la fibra neutra deja de estar en el centro son dos numeros distintos: sobre
     DEMO-1700, 1861.867 contra 1825.431 por DIN 6935.

     Estas comprobaciones son HOY una tautologia, y estan escritas a proposito:
     en la fase siguiente `fibreLengths()` deja de reenviar a `rowLengths()` y
     entonces son el candado de que K = 0.5 —la fibra en el centro, que es lo
     que este programa ha hecho siempre— sigue dando exactamente lo de antes. */
  {
    ok('existe la cuenta en barra, separada de la geometrica',
       typeof E.fibreLengths === 'function' && typeof E.cutLength === 'function'
       && typeof E.fibreRadius === 'function');
    const G = E.rowLengths(M), F = E.fibreLengths(M);
    ok('con la fibra en el centro (K = 0.5) la barra da lo mismo que el eje',
       G.length === F.length && maxAbs(G.map((r, k) =>
         Math.max(Math.abs(r.arc - F[k].arc), Math.abs(r.cum - F[k].cum)))) === 0);
    ok('  y la longitud de corte coincide con la desarrollada, al bit',
       E.cutLength(M) === E.developedLength(M), `${E.cutLength(M).toFixed(4)} mm`);
    ok('  y el radio de la fibra es el del centro',
       maxAbs(M.bends.map((b, k) => E.fibreRadius(M, k) - b.radius)) === 0);

    /* Y lo que NO puede cambiar nunca, valga lo que valga K: la RECTA es la
       misma en las dos cuentas —sin doblez no hay estiramiento y la fibra ES el
       centro— y la cola tampoco lleva arco. */
    ok('la recta es el mismo numero en las dos cuentas',
       maxAbs(G.map((r, k) => r.straight - F[k].straight)) === 0);
    ok('  y la cola, que es recta, tambien',
       E.cutLength(M) - F[F.length - 1].cum === E.tailStraight(M));

    /* Un modelo vacio no revienta ninguna de las dos. */
    const vacio = E.normalizeModel({ name: 'X', tail: 300, bends: [] });
    ok('sin dobleces, la barra de corte es la cola',
       E.cutLength(vacio) === 300);
  }

  /* LA FIBRA NEUTRA, DE VERDAD (2026-09-22). Al doblar, la cara de fuera se
     estira y la de dentro se recalca; la fibra que ni se estira ni se recalca
     se corre HACIA DENTRO. Cortar por el centro es cortar de mas. */
  {
    const DM = E.demoModel();
    const con = (kMode, kFactor) => E.normalizeModel({
      ...DM, section: { ...DM.section, kMode, kFactor: kFactor === undefined ? 0.5 : kFactor },
    });

    /* --- cuanto mide la seccion EN EL PLANO en que se dobla --- */
    const sec = DM.section;                       // pletina 40 x 12
    ok('de plano (eje 0) manda el ESPESOR', E.sectionDepth(sec, 0) === 12);
    ok('de canto (eje 90) manda el ANCHO',
       Math.abs(E.sectionDepth(sec, 90) - 40) < 1e-12);
    ok('  y a -90 igual: el plano no tiene lado',
       Math.abs(E.sectionDepth(sec, -90) - E.sectionDepth(sec, 90)) < 1e-12);
    ok('en diagonal se reparten, como en sectionHalf',
       Math.abs(E.sectionDepth(sec, 45) - (12 + 40) / Math.SQRT2) < 1e-12);
    ok('en una redonda es el diametro, mire por donde mire',
       E.sectionDepth({ ...sec, kind: 'round', width: 25 }, 37) === 25);

    /* --- la DIN 6935, y sus tres esquinas --- */
    ok('DIN: con r/t = 2 sale 0.400', Math.abs(E.kDin(20, 10) - 0.4) < 1e-3,
       E.kDin(20, 10).toFixed(4));
    /* La norma tabula k = 1 desde r/t = 5, pero la formula no llega a 1 hasta
       r/t = 5.012 (0.65 + 0.5*log10(5) = 0.99849). La diferencia es de 8e-4 en
       K y se queda: retocar la formula para que cuadre con la tabla seria
       inventarse una norma. */
    ok('  con r/t = 5 la fibra esta ya casi en el centro',
       Math.abs(E.kDin(50, 10) - 0.5) < 1e-3, E.kDin(50, 10).toFixed(5));
    ok('  y desde r/t = 5.012 se topa en el centro clavado',
       E.kDin(100, 10) === 0.5);
    ok('  por debajo de r/t = 0.65 se topa en 0.325', E.kDin(3, 10) === 0.325);
    ok('  y un radio menor que media seccion no da NaN, da el tope',
       E.kDin(-5, 10) === 0.325);
    ok('  ni por arriba pasa del centro: r/t = 50 sigue en 0.5',
       E.kDin(500, 10) === 0.5);

    /* --- de donde sale K --- */
    ok('con `center` K es 0.5 en todas las filas',
       E.fibreInfo(con('center')).every(f => f.k === 0.5));
    ok('con `fixed` es la tecleada, la misma para toda la pieza',
       E.fibreInfo(con('fixed', 0.42)).every(f => f.k === 0.42));
    {
      const ks = E.fibreInfo(con('din')).map(f => +f.k.toFixed(3));
      ok('con `din` cambia fila a fila: el demo tiene dos r/t distintos',
         new Set(ks).size === 2 && ks.includes(0.4) && ks.includes(0.325),
         [...new Set(ks)].join(' y '));
    }

    /* --- y lo que se gasta de barra --- */
    ok('con la fibra en el centro no cambia NADA',
       E.cutLength(con('center')) === E.developedLength(DM)
       && E.fibreSaving(con('center')) === 0,
       `${E.cutLength(con('center')).toFixed(3)} mm`);
    ok('por DIN 6935 el demo se come 36.44 mm menos de barra',
       Math.abs(E.cutLength(con('din')) - 1825.431) < 5e-4
       && Math.abs(E.fibreSaving(con('din')) + 36.436) < 5e-4,
       `${E.cutLength(con('din')).toFixed(3)} mm`);
    ok('  con K fija 0.40, 23.95 menos',
       Math.abs(E.cutLength(con('fixed', 0.40)) - 1837.921) < 5e-4,
       `${E.cutLength(con('fixed', 0.40)).toFixed(3)} mm`);
    ok('  y la fibra nunca gasta MAS barra que el centro',
       E.fibreSaving(con('din')) < 0 && E.fibreSaving(con('fixed', 0.2)) < 0);

    /* --- LO QUE LA FIBRA NO PUEDE TOCAR, y es la mitad del trabajo --- */
    const Pc = E.fk(con('center')).pis, Pd = E.fk(con('din')).pis;
    ok('la fibra NO mueve ni un PI: cuenta barra, no coloca puntos',
       maxAbs(Pc.map((p, k) => Math.max(Math.abs(p.x - Pd[k].x),
         Math.abs(p.y - Pd[k].y), Math.abs(p.z - Pd[k].z)))) === 0);
    ok('  ni mueve una RECTA: sin doblez no hay estiramiento',
       maxAbs(E.fibreLengths(con('din')).map((r, k) =>
         r.straight - E.rowLengths(DM)[k].straight)) === 0);
    ok('  ni la abscisa de la cinta, que mide sobre la pieza doblada',
       maxAbs(E.bendStations(con('din')).map((x, k) => x - E.bendStations(DM)[k])) === 0);
    ok('  ni el trim, que es la tangente del centro',
       maxAbs(con('din').bends.map((b, k) => E.trimOf(b) - E.trimOf(DM.bends[k]))) === 0);
    {
      /* El acuerdo que sujeta el STEP: los tramos del eje suman la
         GEOMETRICA, no la de corte. Con la fibra puesta son dos numeros
         distintos, asi que ahora esta prueba distingue de verdad. */
      const Md = con('din');
      const suma = E.centreSegments(Md).reduce((a, t) =>
        a + (t.kind === 'line' ? t.len : t.radius * t.theta), 0);
      ok('los tramos del eje suman la desarrollada geometrica, no la de corte',
         Math.abs(suma - E.developedLength(Md)) < 1e-9
         && Math.abs(suma - E.cutLength(Md)) > 30,
         `${(suma - E.cutLength(Md)).toFixed(3)} mm de diferencia`);
    }

    /* --- el saneado: una K imposible se topa, no entra --- */
    ok('una K por encima del centro se topa en 0.5',
       E.normSection({ ...sec, kMode: 'fixed', kFactor: 0.9 }).kFactor === 0.5);
    ok('  y por debajo de cualquier valor publicado, en 0.2',
       E.normSection({ ...sec, kMode: 'fixed', kFactor: 0.05 }).kFactor === 0.2);
    ok('un kMode que no se entienda vuelve al centro',
       E.normSection({ ...sec, kMode: 'mandril' }).kMode === 'center');
    ok('y un archivo anterior, que no lo trae, tambien: es lo que quiso decir',
       E.normSection({ width: 40, thickness: 12 }).kMode === 'center');
  }

  /* un modelo sin dobleces: solo cola */
  {
    const solo = E.normalizeModel({ ...M, bends: [], tail: 250 });
    ok('sin dobleces la longitud desarrollada es la cola',
       E.rowLengths(solo).length === 0 &&
       Math.abs(E.developedLength(solo) - 250) < 1e-12);
  }
}

/* Twist: reorienta la cadena AGUAS ABAJO (cambia el rodado de la barra, así que
   el mismo `rot` comandado apunta a otro lado), pero no altera ningún avance. */
const Mt = E.cloneModel(M);
const IT = 3;                                   // twist en el doblez 4
Mt.bends[IT].twist = 12;
const Pt = E.fk(Mt).pis;
const dist = pts => pts.slice(1).map((p, i) => p.distanceTo(pts[i]));
ok('el twist no toca la cadena aguas arriba',
   Pt.slice(0, IT + 2).every((p, i) => p.distanceTo(P[i]) < 1e-9));
ok('el twist reorienta la cadena aguas abajo',
   Pt.slice(IT + 2).some((p, i) => p.distanceTo(P[i + IT + 2]) > 1),
   `punta se mueve ${Pt[Pt.length - 1].distanceTo(P[P.length - 1]).toFixed(1)} mm`);
ok('el twist preserva todos los avances',
   dist(Pt).every((d, i) => Math.abs(d - dist(P)[i]) < 1e-9));

/* ---------------------------------------------------------------------- */
console.log('\n— doblez biaxial: `rot` dobla de canto, `angle` de plano —');

const EM = E.emptyModel();
/* Convención LRA: `rot` RUEDA la pieza y elige el plano, `angle` es el doblez
   entero. El mismo ángulo con distinto rodado dobla contra otra cara. */
const uno = (rot, angle) => E.normalizeModel({ ...EM, tail: 200,
  bends: [E.newBend({ feed: 200, rot, angle, radius: 30 })] });
const punta = m => { const P = E.fk(m).pis; return P[P.length - 1]; };
const Pl = uno(0, 40), Ca = uno(90, 40);
const ppE = punta(Pl), pcE = punta(Ca);

ok('con R=0 el doblez cae contra la cara plana (espesor, y)',
   Math.abs(ppE.z) < 1e-9 && Math.abs(ppE.y) > 10,
   `y=${ppE.y.toFixed(1)}  z=${ppE.z.toExponential(1)}`);
ok('con R=90 el mismo ángulo cae contra el canto (ancho, z)',
   Math.abs(pcE.y) < 1e-9 && Math.abs(pcE.z) > 10,
   `y=${pcE.y.toExponential(1)}  z=${pcE.z.toFixed(1)}`);
ok('rodar no cambia el tamaño del doblez, solo el plano',
   Math.abs(Math.abs(ppE.y) - Math.abs(pcE.z)) < 1e-9);
/* SENTIDO DE GIRO. Un ángulo positivo desvía hacia +y: es lo contrario de lo
   que hacía el motor histórico, y se cambió sin tocar un solo dato —los mismos
   números doblan al otro lado— porque es el sentido con el que llegan los
   datos del taller. Lo decide ANG_DIR, en el motor. */
ok('un ángulo positivo desvía hacia +y', ppE.y > 10, `y=${ppE.y.toFixed(1)}`);
ok('ANG_DIR es lo único que decide el sentido del ángulo', E.ANG_DIR === -1);
/* SENTIDO DEL RODADO. Un rot de +90 inclina el eje hacia donde antes lo
   llevaba un -90: los mismos números giran al otro lado, sin tocar un dato.
   Lo decide ROT_DIR, y es independiente del sentido del ángulo. */
ok('un rodado de +90 lleva el doblez a -z', pcE.z < -10, `z=${pcE.z.toFixed(1)}`);
ok('ROT_DIR es lo único que decide el sentido del rodado', E.ROT_DIR === -1);
ok('voltear el signo del rodado voltea el plano',
   Math.abs(punta(uno(-90, 40)).z + pcE.z) < 1e-9);
ok('voltear el signo del ángulo voltea el doblez',
   Math.abs(punta(uno(0, -40)).y + ppE.y) < 1e-9);
ok('R=180 dobla lo mismo hacia el otro lado',
   Math.abs(punta(uno(180, 40)).y + ppE.y) < 1e-9);
ok('orientations lee el rodado, no el ángulo',
   E.orientations(Pl)[0] === 'T' && E.orientations(Ca)[0] === 'W' &&
   E.orientations(uno(-90, 40))[0] === 'W' && E.orientations(uno(180, 40))[0] === 'T');

const dp = E.bendDecomp(Pl.bends[0]), dc = E.bendDecomp(Ca.bends[0]);
ok('con R=0 el eje del arco es el ancho (z)',
   Math.abs(Math.abs(dp.axis.z) - 1) < 1e-12,
   `eje ${dp.axis.toArray().map(v => v.toFixed(3)).join(' ')}`);
ok('con R=90 el eje del arco pasa a ser el espesor (y)',
   Math.abs(Math.abs(dc.axis.y) - 1) < 1e-12,
   `eje ${dc.axis.toArray().map(v => v.toFixed(3)).join(' ')}`);
ok('el rodado inclina el EJE, no rueda la barra',
   Math.abs(dc.axis.z) < 1e-12);
ok('con un solo arco nunca queda rodado residual',
   Math.abs(dp.psi) < 1e-12 && Math.abs(dc.psi) < 1e-12);

/* LA prueba de este cambio: doblar de canto NO puede dejar la sección rodada,
   o el rodado estaría haciendo de twist. */
{
  const eyF = m => { const e = E.fk(m).end.elements; return [e[4], e[5], e[6]]; };
  const yc = eyF(Ca);
  ok('doblar de canto deja la sección sin rodar',
     Math.abs(yc[0]) < 1e-9 && Math.abs(yc[1] - 1) < 1e-9 && Math.abs(yc[2]) < 1e-9,
     `y del marco = (${yc.map(v => v.toFixed(3)).join(', ')})`);
  /* EL PROCESO ES SECUENCIAL: `rot` dice cuánto GIRA el eje de doblado y el eje
     se queda ahí. Dos dobleces de canto seguidos son «gira 90» y luego «no
     toques nada», no «90 y 90 otra vez». */
  const mk = (...rots) => E.normalizeModel({ ...EM, tail: 200,
    bends: rots.map(rt => E.newBend({ feed: 200, rot: rt, angle: 30, radius: 30 })) });

  ok('el eje de doblado acumula: 90, 0, 0, -90 -> 90, 90, 90, 0',
     E.axisAngles(mk(90, 0, 0, -90)).join(',') === '90,90,90,0');
  ok('dos dobleces de canto seguidos: se gira una vez y el eje se queda',
     E.orientations(mk(90, 0)).join('') === 'WW');
  ok('para volver de canto a plano hay que girar de vuelta',
     E.orientations(mk(90, -90)).join('') === 'WT');
  ok('una lista de ceros dobla siempre contra la misma cara',
     E.orientations(mk(0, 0, 0)).join('') === 'TTT');
  /* El acumulado se envuelve a (-180, 180]: media vuelta se escribe 180, que es
     como se teclea en la máquina, y no -180. La cuarta estación vuelve a 0, o
     sea al eje de partida. */
  ok('cuatro cuartos de vuelta dejan el eje donde estaba',
     E.axisAngles(mk(90, 90, 90, 90)).join(',') === '90,180,-90,0');
  ok('media vuelta se escribe 180, no -180',
     E.wrapTurn(180) === 180 && E.wrapTurn(-180) === 180 && E.wrapTurn(540) === 180 &&
     E.wrapTurn(-90) === -90 && E.wrapTurn(270) === -90);
  /* FORMA CANÓNICA: el eje elige el PLANO —0 de plano, ±90 de canto— y nunca
     media vuelta, porque voltear el doblez es cosa del signo del ángulo. */
  {
    const D = E.demoModel();
    ok('el eje del demo solo usa planos, nunca media vuelta',
       E.axisAngles(D).every(a => Math.abs(a) <= 90 + 1e-9),
       E.axisAngles(D).join(','));
    ok('los giros del demo son cuartos de vuelta o nada',
       D.bends.every(b => [0, 90, -90].some(v => Math.abs(b.rot - v) < 1e-9)),
       D.bends.map(b => b.rot).join(','));
    ok('el signo del ángulo es lo que voltea el doblez',
       D.bends.some(b => b.angle < 0) && D.bends.some(b => b.angle > 0));
    /* y la pieza es la misma: los ejes de antes eran estos módulo 180 */
    const antes = [0, -90, 180, 0, 90, 180, 0, 90, 180, 180, 90, 180, 0, 90, 180];
    ok('la pieza no se movió: cada eje coincide con el anterior módulo 180',
       E.axisAngles(D).every((a, i) => {
         const d = Math.abs(E.wrap180(a - antes[i]));
         return d < 1e-9 || Math.abs(d - 180) < 1e-9;
       }));
  }

  /* La consecuencia geométrica, que es la que importa: con el eje sostenido,
     dos dobleces seguidos salen en el MISMO plano; con la convención anterior
     —donde cada fila declaraba su eje absoluto— hacían falta dos noventas. */
  const sostenido = mk(90, 0);
  const P2 = E.fk(sostenido).pis;
  const plano = P2.every(q => Math.abs(q.y) < 1e-9);
  ok('con el eje sostenido los dos dobleces salen en el mismo plano', plano,
     `y máx ${maxAbs(P2.map(q => q.y)).toExponential(1)}`);

  /* Y la inversa devuelve INCREMENTOS, no posiciones absolutas. */
  const vuelta = E.ik(P2, [30, 30]);
  ok('ik devuelve el rodado como incremento',
     Math.abs(vuelta.bends[0].rot - 90) < 1e-9 && Math.abs(vuelta.bends[1].rot) < 1e-9,
     `${vuelta.bends[0].rot.toFixed(3)}, ${vuelta.bends[1].rot.toFixed(3)}`);
}
ok('el desvío total es el ángulo, ruede lo que ruede',
   Math.abs(dp.theta * E.R2D - 40) < 1e-9 && Math.abs(dc.theta * E.R2D - 40) < 1e-9);
ok('el desvío nunca es negativo',
   E.bendDecomp(E.newBend({ rot: 0, angle: -40 })).theta * E.R2D - 40 < 1e-9 &&
   E.bendDecomp(E.newBend({ rot: 0, angle: -40 })).theta > 0);

const Cx = E.newBend({ rot: 30, angle: 40, radius: 30 });
ok('trimOf usa el ángulo del doblez y no depende del rodado',
   Math.abs(E.trimOf(Cx) - 30 * Math.tan(40 * E.D2R / 2)) < 1e-12 &&
   Math.abs(E.trimOf(Cx) - E.trimOf(E.newBend({ rot: 0, angle: 40, radius: 30 }))) < 1e-12);

/* la torsión sigue siendo lo ÚNICO que rueda la barra */
{
  const tw = E.normalizeModel({ ...EM, tail: 150,
    bends: [E.newBend({ feed: 100, rot: 0, angle: 30, twist: 90 }),
            E.newBend({ feed: 100, rot: 0, angle: 30 })] });
  const sin = E.normalizeModel({ ...EM, tail: 150,
    bends: [E.newBend({ feed: 100, rot: 0, angle: 30 }),
            E.newBend({ feed: 100, rot: 0, angle: 30 })] });
  const pt = m => { const P = E.fk(m).pis; return P[P.length - 1]; };
  ok('la torsión sí cambia la cadena aguas abajo',
     pt(tw).distanceTo(pt(sin)) > 10, `${pt(tw).distanceTo(pt(sin)).toFixed(1)} mm`);
  ok('la torsión rueda la sección y el eje juntos: la cara no cambia',
     E.orientations(tw).join('') === 'TT');
}

/* migración desde barcomp/1.0: cambia la convención, no la pieza */
{
  const viejo = E.normalizeModel({ ...EM, tail: 160,
    bends: [E.newBend({ feed: 140, rot: 0, angle: 30, radius: 30 }),
            E.newBend({ feed: 100, rot: -40, angle: 0, radius: 45 }),
            E.newBend({ feed: 120, rot: 0, angle: -25, radius: 30 })] });
  const antes = E.fkLegacy(viejo, 'barcomp/1.0').pis;
  const nuevo = E.migrateModel(viejo, 'barcomp/1.0');
  const desp = E.fk(nuevo).pis;
  ok('migrateModel conserva la forma exacta',
     maxAbs(antes.map((q, i) => q.distanceTo(desp[i]))) < 1e-9,
     `${maxAbs(antes.map((q, i) => q.distanceTo(desp[i]))).toExponential(2)} mm`);
  ok('migrateModel conserva la cola y los radios',
     Math.abs(nuevo.tail - viejo.tail) < 1e-9 &&
     nuevo.bends.every((b, i) => b.radius === viejo.bends[i].radius));
  ok('migrateModel deja el eje en su plano y el signo en el ángulo',
     E.axisAngles(nuevo).every(a => Math.abs(a) <= 90 + 1e-9),
     E.axisAngles(nuevo).map(a => a.toFixed(1)).join(','));
  ok('migrateModel conserva la orientación de cada doblez',
     E.orientations(nuevo).join('') === 'TWT');
  /* Y con torsión, que es el caso que se contaba dos veces: `migrateModel`
     replantea la cadena con ik(), así que abrir un archivo VIEJO de una pieza
     torcida movía la pieza. Medido antes del arreglo: 63.7 mm. */
  const viejoTw = E.normalizeModel({ ...viejo,
    bends: viejo.bends.map((b, i) => ({ ...b, twist: i === 0 ? 20 : 0 })) });
  const aTw = E.fkLegacy(viejoTw, 'barcomp/1.0').pis;
  const dTw = E.fk(E.migrateModel(viejoTw, 'barcomp/1.0')).pis;
  const sepTw = maxAbs(aTw.map((q, i) => q.distanceTo(dTw[i])));
  ok('migrateModel conserva la forma de una pieza CON torsión',
     sepTw < 1e-9, `${sepTw.toExponential(2)} mm`);
  ok('isLegacyDoc distingue los esquemas anteriores',
     E.isLegacyDoc({ schema: 'barcomp/1.0' }) && E.isLegacyDoc({ schema: 'barcomp/2.0' }) &&
     !E.isLegacyDoc({ schema: E.SCHEMA }));

  /* también se convierte desde 2.0, donde `rot` sí rodaba la barra */
  const v20 = E.normalizeModel({ ...EM, tail: 160,
    bends: [E.newBend({ feed: 140, rot: 0, angle: 30, radius: 30 }),
            E.newBend({ feed: 100, rot: -40, angle: 20, radius: 45 }),
            E.newBend({ feed: 120, rot: 70, angle: -25, radius: 30 })] });
  const a20 = E.fkLegacy(v20, 'barcomp/2.0').pis;
  const d20 = E.fk(E.migrateModel(v20, 'barcomp/2.0')).pis;
  ok('migrateModel también convierte desde barcomp/2.0',
     maxAbs(a20.map((q, i) => q.distanceTo(d20[i]))) < 1e-9,
     `${maxAbs(a20.map((q, i) => q.distanceTo(d20[i]))).toExponential(2)} mm`);
}

/* El arco NO se traza como Rx(φ)·Rz(θ): eso da la posición correcta pero gira
   la sección a lo largo del arco y la endereza de un salto en el vértice. */
{
  const last = path_.samples[path_.samples.length - 1];
  const endB = E.fk(M).end.elements;
  const cols = [last.x, last.y, last.z];
  let d = 0;
  for (let c = 0; c < 3; c++) {
    d = Math.max(d, Math.abs(cols[c].x - endB[c * 4]),
                    Math.abs(cols[c].y - endB[c * 4 + 1]),
                    Math.abs(cols[c].z - endB[c * 4 + 2]));
  }
  ok('el marco de buildPath coincide con el de fk', d < 1e-9, `${d.toExponential(2)}`);
}

/* ---------------------------------------------------------------------- */
console.log('\n— torsión repartida a lo largo de una sección —');

/* La torsión se reparte sobre `twistLen` mm CENTRADOS en la recta siguiente.
   Como Rx conmuta con Trans(x), mover la zona no toca ningún PI ni el marco
   final: solo cambia DÓNDE ocurre físicamente el retorcido.                 */
{
  const spans = E.twistSpans(500, 90, 120);
  const dl = spans.reduce((a, x) => a + x[0], 0);
  const dt = spans.reduce((a, x) => a + x[1], 0) * E.R2D;
  ok('twistSpans conserva longitud y torsión totales',
     Math.abs(dl - 500) < 1e-9 && Math.abs(dt - 90) < 1e-9,
     `${dl.toFixed(6)} mm / ${dt.toFixed(6)}°`);
  ok('twistSpans deja recta sin torcer a ambos lados de la zona',
     Math.abs(spans[0][1]) < 1e-15 && Math.abs(spans[spans.length - 1][1]) < 1e-15 &&
     Math.abs(spans[0][0] - 190) < 1e-9,
     `guarda ${spans[0][0].toFixed(1)} mm`);
}

const Tw = E.normalizeModel({
  name: 'twist', tail: 500,
  bends: [E.newBend({ feed: 200, rot: 0, angle: 30, radius: 20, twist: 90, twistLen: 0 })],
});
const TwZ = E.cloneModel(Tw);
TwZ.bends[0].twistLen = 120;

ok('twistSpanOf mide la recta disponible',
   Math.abs(E.twistSpanOf(Tw, 0) - (Tw.tail - E.trimOf(Tw.bends[0]))) < 1e-9,
   `${E.twistSpanOf(Tw, 0).toFixed(2)} mm`);

const pA = E.fk(Tw).pis, pB = E.fk(TwZ).pis;
ok('twistLen no mueve ningún PI', pA.every((p, i) => p.distanceTo(pB[i]) < 1e-12));

const bpA = E.buildPath(Tw), bpB = E.buildPath(TwZ);
ok('twistLen no cambia la longitud desarrollada',
   Math.abs(bpA.total - bpB.total) < 1e-9, `${bpB.total.toFixed(3)} mm`);
ok('la trayectoria con zona acotada termina en la punta libre',
   bpB.samples[bpB.samples.length - 1].p.distanceTo(pB[pB.length - 1]) < 1e-6);

/* rodado del marco respecto al inicio de la cola, a una distancia dada */
const tailStart = bpB.total - (Tw.tail - E.trimOf(Tw.bends[0]));
const at = (bp, d) => {
  const s = tailStart + d;
  let best = bp.samples[0], bd = Infinity;
  for (const q of bp.samples) { const x = Math.abs(q.s - s); if (x < bd) { bd = x; best = q; } }
  return best;
};
const y0 = at(bpB, 0).y.clone();
const roll = (bp, d) => Math.acos(E.clamp(at(bp, d).y.dot(y0), -1, 1)) * E.R2D;

ok('fuera de la zona (antes) la barra no está torcida',
   roll(bpB, 100) < 0.5, `${roll(bpB, 100).toFixed(2)}° a 100 mm`);
ok('dentro de la zona la torsión es gradual, no un salto',
   roll(bpB, 250) > 30 && roll(bpB, 250) < 60, `${roll(bpB, 250).toFixed(2)}° a 250 mm`);
ok('fuera de la zona (después) la torsión ya está completa',
   Math.abs(roll(bpB, 420) - 90) < 0.5, `${roll(bpB, 420).toFixed(2)}° a 420 mm`);
ok('twistLen=0 reparte la torsión por toda la recta',
   roll(bpA, 100) > 10 && Math.abs(roll(bpA, 100) - roll(bpB, 100)) > 5,
   `${roll(bpA, 100).toFixed(2)}° vs ${roll(bpB, 100).toFixed(2)}° a 100 mm`);

/* ---------------------------------------------------------------------- */
console.log('\n— alineación —');

const Q = E.fk(M).pis;
const Rt = new Matrix4()
  .makeRotationFromEuler(new Euler(0.3, -0.2, 0.7)).setPosition(50, -30, 20);
const Pm = Q.map(p => p.clone().applyMatrix4(Rt));
const inv = E.kabsch(Pm, Q);
let ke = 0;
Pm.forEach((p, i) => { ke = Math.max(ke, p.clone().applyMatrix4(inv).distanceTo(Q[i])); });
ok('Kabsch recupera una transformación rígida', ke < 1e-8, `residual ${ke.toExponential(2)} mm`);

/* ---------------------------------------------------------------------- */
console.log('\n— lazo de compensación —');

const proc = { sbW: 1.6, sbT: 1.0, slip: .12, biasRot: .35,
               noiseA: .04, noiseF: .06, noiseR: .04, seed: 7 };
const comp = { gainW: .75, gainT: .75, doAngle: true, doRot: true, doFeed: true };
let cmd = M.bends.map(b => E.newBend(b));
const hist = [];
for (let it = 0; it < 4; it++) {
  proc.seed = 7 + it;
  const meas = E.simulate(cmd, proc, ori, true);
  const tip = E.fk({ ...M, bends: meas }).pis.slice(-1)[0].distanceTo(P[P.length - 1]);
  const maxA = Math.max(...meas.map((b, i) => Math.abs(b.angle - M.bends[i].angle)));
  hist.push({ it, maxA, tip });
  console.log(`       iter ${it}   Δang máx ${maxA.toFixed(4)}°   punta ${tip.toFixed(3)} mm`);
  cmd = E.compensate(cmd, M.bends, meas, comp, ori);
}
ok('el lazo reduce el error angular', hist[3].maxA < hist[0].maxA * 0.2);
ok('el lazo reduce la desviación de punta', hist[3].tip < hist[0].tip * 0.2);
ok('sin corregir nada, el comando no cambia',
   E.compensate(cmd, M.bends, M.bends,
     { gainW: .75, gainT: .75, doAngle: false, doRot: false, doFeed: false }, ori)
     .every((b, i) => Math.abs(b.angle - cmd[i].angle) < 1e-12));

/* el resorte actúa sobre el DOBLEZ; cuánto, según el plano en que se dio */
{
  const one = [E.newBend({ feed: 100, rot: 20, angle: 40, radius: 30 })];
  const sT = E.simulate(one, { ...E.PROC_DEFAULT, biasRot: 0 }, ['T'], false);
  const sW = E.simulate(one, { ...E.PROC_DEFAULT, biasRot: 0 }, ['W'], false);
  ok('simulate aplica el resorte de plano a un doblez de plano',
     Math.abs(sT[0].angle - 40 * (1 - E.PROC_DEFAULT.sbT / 100)) < 1e-12);
  ok('simulate aplica el de canto a uno de canto',
     Math.abs(sW[0].angle - 40 * (1 - E.PROC_DEFAULT.sbW / 100)) < 1e-12);
  ok('el rodado no tiene resorte: solo el sesgo del eje C',
     Math.abs(sT[0].rot - (20 + E.PROC_DEFAULT.biasRot * 0)) < 1e-12);
}
/* deviations: fuera si el doblez o el rodado se salen */
{
  const base = E.normalizeModel({ ...EM, tail: 150,
    bends: [E.newBend({ feed: 100, rot: 0, angle: 30 }),
            E.newBend({ feed: 100, rot: 90, angle: 30 })] });
  const bad = E.cloneModel(base);
  bad.bends[1].rot = 92;                       // el rodado, no el doblez
  const D = E.deviations(base, bad, 'start');
  ok('deviations marca fuera un rodado desviado', D.out === 1, `out=${D.out}`);
  ok('un rodado desviado no cambia el tamaño del doblez',
     Math.abs(D.angle[1]) < 1e-12 && Math.abs(D.rot[1] - 2) < 1e-9,
     `Δrot=${D.rot[1].toFixed(3)}°`);
  const bad2 = E.cloneModel(base);
  bad2.bends[1].angle = 32;                    // el doblez, no el rodado
  const D2 = E.deviations(base, bad2, 'start');
  ok('deviations mide la desviación del desvío TOTAL',
     Math.abs(D2.theta[1] - 2) < 1e-9, `Δθ=${D2.theta[1].toFixed(3)}°`);
}

/* ---------------------------------------------------------------------- */
console.log('\n— variantes, anclaje y edición de puntos —');

const V = E.newVariant(M, 'base', '#3FA9F5', 'v1');
const W = E.cloneVariant(V, 'variante', '#3FD68C', 'v2');
W.deltas[6].angle = 3.0;

ok('cloneVariant no comparte estado con el original',
   V.deltas[6].angle === 0 && W.deltas[6].angle === 3);

const Me = E.effectiveModel(W);
ok('effectiveModel suma el delta al valor base',
   Math.abs(Me.bends[6].angle - (M.bends[6].angle + 3)) < 1e-12);
ok('effectiveModel no toca los dobleces sin delta',
   M.bends.every((b, i) => i === 6 || Math.abs(Me.bends[i].angle - b.angle) < 1e-12));

const Vb = E.bakeDeltas(E.cloneVariant(W, 'baked', null, 'v3'));
ok('bakeDeltas funde y deja los deltas en cero',
   Math.abs(Vb.base.bends[6].angle - Me.bends[6].angle) < 1e-12 &&
   Vb.deltas.every(x => x.angle === 0));
ok('hasDeltas distingue una variante limpia de una con Δ',
   E.hasDeltas(W) && !E.hasDeltas(Vb));

/* --- anclaje --------------------------------------------------------- */
const shStart = E.piShift(Me, M, 'start');
const shEnd = E.piShift(Me, M, 'end');
ok('anclaje "start" deja quieto el extremo de amarre',
   shStart[0] < 1e-9 && shStart[shStart.length - 1] > 1,
   `punta se mueve ${shStart[shStart.length - 1].toFixed(2)} mm`);
ok('anclaje "end" deja quieto el extremo libre',
   shEnd[shEnd.length - 1] < 1e-9 && shEnd[0] > 1,
   `amarre se mueve ${shEnd[0].toFixed(2)} mm`);
{
  const A = E.anchoredPis(Me, M, 'end'), B = E.fk(Me).pis;
  ok('anclaje "end" conserva la forma (es rígido)',
     Math.abs(A[1].distanceTo(A[0]) - B[1].distanceTo(B[0])) < 1e-9);
  const Tend = E.anchorTransform(Me, M, 'end');
  ok('anchorTransform es una rotación pura + traslación',
     Math.abs(Tend.determinant() - 1) < 1e-9);
  const self = E.anchorTransform(M, M, 'end').elements;
  const idn = new Matrix4().elements;
  ok('un modelo anclado contra sí mismo no se mueve',
     maxAbs(self.map((v, i) => v - idn[i])) < 1e-9);
  const best = E.piShift(Me, M, 'best');
  ok('anclaje "best" reparte el error entre los dos extremos',
     Math.max(...best) < Math.max(...shStart),
     `máx ${Math.max(...best).toFixed(2)} vs ${Math.max(...shStart).toFixed(2)} mm`);
}

/* --- punto de coincidencia (pivote PI k compartido por todos los modelos) --- */
{
  const nPi = E.fk(M).pis.length, last = nPi - 1;
  const eqM = (A, B) => maxAbs(A.elements.map((v, i) => v - B.elements[i]));
  const eqPis = (A, B) => A.every((p, i) => p.distanceTo(B[i]) < 1e-9);
  const Mv = E.effectiveModel(W);   // doblez 6 con +3°

  ok('normAnchor: start/end/pivot/best y lo desconocido se leen bien',
     E.normAnchor('best').mode === 'best' && !E.normAnchor('best').end
     && E.normAnchor('pivot').mode === 'pivot' && !E.normAnchor('pivot').end
     && E.normAnchor('start').mode === 'pivot' && !E.normAnchor('start').end
     && E.normAnchor('end').mode === 'pivot' && E.normAnchor('end').end
     && E.normAnchor(undefined).mode === 'pivot' && E.normAnchor(null).mode === 'pivot'
     && E.normAnchor('basura').mode === 'pivot' && !E.normAnchor('basura').end);

  ok('pivote k=0 es la identidad y coincide con "start" legado',
     eqM(E.anchorTransform(Mv, M, 'pivot', 0), new Matrix4()) < 1e-9
     && eqM(E.anchorTransform(Mv, M, 'pivot', 0), E.anchorTransform(Mv, M, 'start')) < 1e-9
     && eqPis(E.anchoredPis(Mv, M, 'pivot', 0), E.anchoredPis(Mv, M, 'start')));
  ok('pivote k=último coincide con "end" legado (matriz y PI anclados)',
     eqM(E.anchorTransform(Mv, M, 'pivot', last), E.anchorTransform(Mv, M, 'end')) < 1e-9
     && eqPis(E.anchoredPis(Mv, M, 'pivot', last), E.anchoredPis(Mv, M, 'end')));
  ok('el modo por omisión es pivote en k=0',
     eqM(E.anchorTransform(Mv, M), new Matrix4()) < 1e-9
     && E.piShift(Mv, M).every((d, i) => Math.abs(d - E.piShift(Mv, M, 'start')[i]) < 1e-12));

  /* variante con dos dobleces cambiados, para que ambos extremos se muevan */
  const V2 = E.cloneVariant(V, 'dos', '#FF8800', 'v9');
  V2.deltas[2].angle = 4.0; V2.deltas[6].angle = -3.0;
  const M2 = E.effectiveModel(V2);
  const ref = E.fk(M);
  for (const k of [4, 5, 6]) {
    if (k >= last) continue;
    const A = E.anchoredPis(M2, M, 'pivot', k);
    ok(`pivote interior k=${k}: el PI k queda en el PI k de la referencia`,
       A[k].distanceTo(ref.pis[k]) < 1e-9, `${A[k].distanceTo(ref.pis[k]).toExponential(2)} mm`);
    const T = E.anchorTransform(M2, M, 'pivot', k);
    const Fm = E.frameAtPi(M2, k).premultiply(T), Fr = E.frameAtPi(M, k);
    ok(`pivote interior k=${k}: la dirección del tramo que llega también coincide`,
       eqM(Fm, Fr) < 1e-9, `${eqM(Fm, Fr).toExponential(2)}`);
    ok(`pivote interior k=${k}: la transformación es rígida`,
       Math.abs(T.determinant() - 1) < 1e-9);
    const sh = E.piShift(M2, M, 'pivot', k);
    ok(`pivote interior k=${k}: piShift[k]≈0 y los dos extremos se mueven`,
       sh[k] < 1e-9 && sh[0] > 1e-3 && sh[sh.length - 1] > 1e-3,
       `k=${sh[k].toExponential(1)} · P0=${sh[0].toFixed(3)} · PE=${sh[sh.length - 1].toFixed(3)}`);
    ok(`pivote interior k=${k}: alignsFromEnd es falso`, E.alignsFromEnd(M, 'pivot', k) === false);
  }
  ok('frameAtPi: k=0 es frames[0], k=último es fk.end, y se topa fuera de rango',
     eqM(E.frameAtPi(M, 0), ref.frames[0]) < 1e-12
     && eqM(E.frameAtPi(M, last), ref.end) < 1e-12
     && eqM(E.frameAtPi(M, 999), ref.end) < 1e-12
     && eqM(E.frameAtPi(M, -3), ref.frames[0]) < 1e-12);
  {
    const F3 = E.frameAtPi(M, 3).elements, F2 = ref.frames[2].elements;
    ok('frameAtPi en un PI interior: origen en el PI, rotación del tramo que llega',
       Math.abs(F3[12] - ref.pis[3].x) < 1e-9 && Math.abs(F3[13] - ref.pis[3].y) < 1e-9
       && Math.abs(F3[14] - ref.pis[3].z) < 1e-9
       && maxAbs([0, 1, 2, 4, 5, 6, 8, 9, 10].map(i => F3[i] - F2[i])) < 1e-12);
  }

  /* distinto número de dobleces */
  const Mc = E.deletePi(M, 4);                   // un doblez menos
  const Ml = E.insertPi(E.effectiveModel(W), 3); // uno más, y con el Δ
  for (const [nombre, X] of [['con menos dobleces', Mc], ['con más dobleces', Ml]]) {
    const nx = E.fk(X).pis.length;
    ok(`pivotIndex: ${nombre} el último de la referencia es el último del modelo`,
       E.pivotIndex(last, nPi, nx) === nx - 1);
    const A = E.anchoredPis(X, M, 'pivot', last);
    ok(`pivote en el último ${nombre}: el PE del modelo cae sobre el PE de la referencia`,
       A[A.length - 1].distanceTo(ref.pis[last]) < 1e-9);
    const sh = E.piShift(X, M, 'pivot', last);
    ok(`pivote en el último ${nombre}: se compara desde el final (largo = mínimo, última ≈ 0)`,
       sh.length === Math.min(nx, nPi) && sh[sh.length - 1] < 1e-9);
  }
  ok('pivotIndex: k=0 y PI intermedios se cuentan desde el amarre, topados',
     E.pivotIndex(0, 10, 4) === 0 && E.pivotIndex(2, 10, 4) === 2
     && E.pivotIndex(7, 10, 4) === 3 && E.pivotIndex(7, 10, 20) === 7 && E.pivotIndex(9, 10, 20) === 19);
  ok('alignsFromEnd: solo con el PE como punto común (pivote k=último o "end")',
     E.alignsFromEnd(M, 'pivot', last) === true && E.alignsFromEnd(M, 'end') === true
     && E.alignsFromEnd(M, 'pivot', 0) === false && E.alignsFromEnd(M, 'start') === false
     && E.alignsFromEnd(M, 'best') === false && E.alignsFromEnd(M, 'pivot', last - 1) === false);

  ok('farShift: máximo entre el primero y el último; vacío es 0',
     E.farShift([0, 5, 1]) === 1 && E.farShift([2, 9, 1]) === 2 && E.farShift([3, 0, 7]) === 7
     && E.farShift([4]) === 4 && E.farShift([]) === 0);

  /* deviations con punto de coincidencia */
  const meas = E.effectiveModel(V2);
  const D0 = E.deviations(M, meas, 'pivot', 0), Dst = E.deviations(M, meas, 'start');
  ok('deviations pivote k=0 es idéntico al "start" legado',
     D0.point.length === Dst.point.length && D0.point.every((d, i) => d === Dst.point[i])
     && D0.tip === Dst.tip && D0.rms === Dst.rms);
  const Dl = E.deviations(M, meas, 'pivot', last);
  ok('deviations pivote k=último: la punta no se mueve (point[último] ≈ 0)',
     Dl.point[Dl.point.length - 1] < 1e-9 && Dl.point[0] > 1e-3,
     `PE=${Dl.point[Dl.point.length - 1].toExponential(1)} · P0=${Dl.point[0].toFixed(3)}`);
  const D4 = E.deviations(M, meas, 'pivot', 4);
  ok('deviations: tip = max(point[0], point[último]) en k=0, interior y último',
     [D0, Dl, D4].every(D =>
       Math.abs(D.tip - Math.max(D.point[0], D.point[D.point.length - 1])) < 1e-12));
  ok('deviations pivote interior k=4: point[4] ≈ 0',
     D4.point[4] < 1e-9, `${D4.point[4].toExponential(1)}`);
  ok('deviations no cambia los ángulos según el pivote (solo la posición)',
     D4.angle.every((a, i) => a === D0.angle[i]) && Dl.theta.every((a, i) => a === D0.theta[i]));
  ok('deviations con medida igual al nominal: todo en cero con cualquier pivote',
     [0, 3, last].every(k => { const D = E.deviations(M, M, 'pivot', k);
       return D.tip < 1e-9 && maxAbs(D.point) < 1e-9; }));
}

/* --- edición de puntos ------------------------------------------------ */
const Mi = E.insertPi(M, 3);
ok('insertPi agrega un doblez', Mi.bends.length === M.bends.length + 1);
ok('insertPi nace colineal (ángulo 0)', Math.abs(Mi.bends[3].angle) < 1e-9,
   `${Mi.bends[3].angle.toExponential(2)}°`);
ok('insertPi no mueve ningún punto existente',
   E.fk(Mi).pis.slice(-1)[0].distanceTo(E.fk(M).pis.slice(-1)[0]) < 1e-9);

const Md = E.deletePi(Mi, 4);
ok('deletePi deshace exactamente el insertPi',
   Md.bends.length === M.bends.length &&
   E.fk(Md).pis.every((p, i) => p.distanceTo(E.fk(M).pis[i]) < 1e-9));

const target = E.fk(M).pis[5].clone().add(new Vector3(0, 0, 25));
const Mm = E.movePi(M, 5, [target.x, target.y, target.z]);
ok('movePi mueve el punto pedido',
   Math.abs(E.fk(Mm).pis[5].distanceTo(E.fk(M).pis[5]) - 25) < 1e-9);
ok('movePi deja quietos los demás puntos (edición absoluta en XYZ)',
   E.fk(Mm).pis.every((p, i) => i === 5 || p.distanceTo(E.fk(M).pis[i]) < 1e-9));
ok('movePi conserva radio y twist por índice',
   Mm.bends.every((b, i) => Math.abs(b.radius - M.bends[i].radius) < 1e-12));
ok('movePi no puede borrar dobleces', Mm.bends.length === M.bends.length);
ok('deletePi se niega a dejar el modelo sin dobleces',
   E.deletePi(E.normalizeModel({ ...EM, bends: [E.newBend()] }), 1).bends.length === 1);

/* ---------------------------------------------------------------------- */
console.log('\n— importar una pieza medida —');

/* La regla del lector: de cada línea, las TRES ÚLTIMAS columnas numéricas.
   Todo lo demás se descarta solo. */
{
  const csv = E.writePointsCsv(E.fk(M).pis);
  const back = E.readPointsCsv(csv);
  ok('writePointsCsv -> readPointsCsv es ida y vuelta',
     back.length === P.length &&
     maxAbs(back.map((q, i) => q.distanceTo(P[i]))) < 1e-3,
     `${back.length} pts, error máx ${maxAbs(back.map((q, i) => q.distanceTo(P[i]))).toExponential(1)}`);

  ok('el encabezado no entra como punto',
     E.readPointsCsv('idx,x,y,z\n0,1,2,3').length === 1);
  ok('acepta punto y coma, tabulador y espacios',
     E.readPointsCsv('1;2;3\n4\t5\t6\n7 8 9').length === 3);
  ok('toma las TRES ÚLTIMAS columnas, no las primeras',
     E.readPointsCsv('7,1,2,3')[0].x === 1);
  ok('una línea con menos de tres números se descarta',
     E.readPointsCsv('nombre,unidad\n1,2\n1,2,3').length === 1);
  ok('un archivo vacío da cero puntos y no revienta',
     E.readPointsCsv('').length === 0 && E.readPointsCsv('   \n\n').length === 0);

  /* --- El caso que motivó el cambio: un informe de inspección de ZEISS/GOM.
     Con la regla vieja («las tres últimas columnas numéricas») este archivo
     entraba entero e importaba la DESVIACIÓN como si fueran coordenadas: una
     nube de ~0 mm que parece una barra perfecta. */
  const gom = 'Punto,X,Y,Z,NomX,NomY,NomZ,Dev\n'
            + 'P1,10.1,20.2,30.3,10,20,30,0.37\n'
            + 'P2,110.4,21.1,29.8,110,21,30,0.45\n'
            + 'P3,210.9,20.7,30.2,211,21,30,0.31\n';
  const g = E.parsePointsCsv(gom);
  ok('un informe de inspección con nominal y desviación se RECHAZA',
     g.reason === 'tooManyColumns' && g.pts.length === 0, `${g.reason}, ${g.cols} columnas`);
  /* 7, no 8: `P1` no es un número y no cuenta como columna numérica. */
  ok('y dice cuántas columnas numéricas encontró', g.cols === 7, `${g.cols}`);

  /* Decimales con coma: `1,5` son dos columnas, no un número y medio. Antes
     `1,5;2,5;3,5` devolvía el punto (5, 3, 5), que parece perfectamente sano. */
  const euro = E.parsePointsCsv('1,5;2,5;3,5\n10,5;20,5;30,5');
  ok('los decimales con coma se detectan y se rechazan',
     euro.reason === 'decimalComma' && euro.pts.length === 0, `${euro.reason}`);

  /* Una línea corrupta ya no desplaza las columnas del resto: se descarta y se
     cuenta. Antes `0,NaN,20,30` devolvía el punto (0, 20, 30).
     Los puntos van separados 100 mm porque lo que se prueba aquí son las
     COLUMNAS, y tres PI idénticos los rechaza ahora la guarda de coincidencia
     (PI_MIN_MM) antes de llegar a la aserción. */
  const roto = E.parsePointsCsv('1,10,20,30\n2,NaN,20,30\n3,110,20,30\n4,210,20,30');
  ok('una línea corrupta se descarta en vez de recortarse',
     roto.pts.length === 3 && roto.skipped === 1, `${roto.pts.length} pts, ${roto.skipped} descartadas`);
  ok('y las que sí entraron conservan sus coordenadas',
     roto.pts[0].x === 10 && roto.pts[0].y === 20 && roto.pts[0].z === 30);

  /* Un archivo limpio de 3 columnas y otro de 4 siguen entrando sin ruido. */
  ok('tres columnas limpias entran sin descartes',
     E.parsePointsCsv('1,2,3\n4,5,6').skipped === 0);
  ok('cuatro columnas (índice + xyz) entran sin descartes',
     E.parsePointsCsv('0,1,2,3\n1,4,5,6').skipped === 0);

  /* measuredModel: los puntos traen la forma; radio y torsión se arrastran del
     nominal por índice, porque no viven en los puntos. */
  const same = E.measuredModel(M, P);
  ok('measuredModel sobre los PI del nominal reproduce el nominal',
     same.bends.length === M.bends.length &&
     maxAbs(E.fk(same).pis.map((q, i) => q.distanceTo(P[i]))) < 1e-9);
  ok('measuredModel arrastra radio y torsión del nominal',
     same.bends.every((b, i) => Math.abs(b.radius - M.bends[i].radius) < 1e-12 &&
                                Math.abs(b.twist - M.bends[i].twist) < 1e-12));

  /* LA TORSIÓN QUE YA SE SABE NO SE CUENTA DOS VECES.
     El demo trae todas las torsiones a cero, así que la prueba de arriba no
     podía fallar aunque `ik()` se comiera la torsión. Con una sola estación
     torcida se ve: los puntos SÍ llevan la torsión dentro —rueda el marco, y
     el rodado de la estación siguiente se lee ya girado—, así que leer el
     rodado con el marco sin rodar y encima volver a pegar la torsión del
     nominal la aplicaba dos veces. Medido antes del arreglo: 137.8 mm de
     separación entre la pieza reconstruida y los puntos de los que salió. */
  const Mt = E.normalizeModel({ ...E.demoModel() });
  Mt.bends = Mt.bends.map((b, i) => ({ ...b, twist: i === 1 ? 12 : 0 }));
  const Pt = E.fk(Mt).pis;
  const vuelta = E.measuredModel(Mt, Pt);
  const sep = maxAbs(E.fk(vuelta).pis.map((q, i) => q.distanceTo(Pt[i])));
  ok('measuredModel de una pieza CON torsión vuelve a sus propios puntos',
     sep < 1e-9, `${sep.toExponential(2)} mm`);
  ok('y el rodado sale el del nominal, no el del nominal más la torsión',
     vuelta.bends.every((b, i) => Math.abs(b.rot - Mt.bends[i].rot) < 1e-9),
     vuelta.bends.map(b => b.rot.toFixed(1)).join(','));

  /* POR QUÉ SE ARRASTRA Y NO SE LEE: la torsión y el rodado de la estación
     SIGUIENTE mueven los PI exactamente igual —`Rx` conmuta con el avance y
     gira el eje del doblez que viene— así que de unos puntos sueltos no se
     puede sacar cuál de las dos fue. En una barra RECTANGULAR se distinguen
     mirando la pieza, porque la cara cambia; en una REDONDA no se distinguen
     ni mirándola, y eso es lo que dice el aviso de la ventana de la sección
     (SEC-04). Aquí se fija la igualdad, que es la que obliga a arrastrarla. */
  const conTw = E.normalizeModel({ ...E.demoModel() });
  conTw.bends = conTw.bends.map((b, i) => ({ ...b, twist: i === 1 ? 12 : 0 }));
  const conRot = E.normalizeModel({ ...E.demoModel() });
  conRot.bends = conRot.bends.map((b, i) => ({ ...b, rot: i === 2 ? b.rot - 12 : b.rot }));
  const gemelas = maxAbs(E.fk(conTw).pis.map((q, i) => q.distanceTo(E.fk(conRot).pis[i])));
  ok('12° de torsión y 12° menos de rodado en la siguiente dan los MISMOS PI',
     gemelas < 1e-9, `${gemelas.toExponential(2)} mm`);

  /* Una pieza escaneada puede llegar con un doblez de menos. Ya reventó una
     vez, así que aquí se comprueba que entra y que se puede medir contra el
     nominal sin salirse de rango. */
  const corta = E.measuredModel(M, P.slice(0, P.length - 1));
  ok('measuredModel acepta una pieza con menos PI que el nominal',
     corta.bends.length === M.bends.length - 1);
  const dev = E.deviations(M, corta, 'start');
  ok('deviations compara una pieza corta sin desbordar',
     dev.angle.length === corta.bends.length && dev.angle.every(v => isFinite(v)));

  /* Y la de verdad: una pieza deformada tiene que verse deformada. */
  const movidos = P.map((q, i) => (i === 6 ? q.clone().add(new Vector3(0, 0, 12)) : q.clone()));
  const torcida = E.measuredModel(M, movidos);
  const dev2 = E.deviations(M, torcida, 'start');
  ok('un PI movido 12 mm se ve en la desviación de punto',
     maxAbs(dev2.point) > 5, `punta máx ${maxAbs(dev2.point).toFixed(2)} mm`);
}

/* ---------------------------------------------------------------------- */
console.log('\n— varias piezas medidas —');

{
  ok('statOf de una muestra impar da la mediana de en medio',
     E.statOf([5, 1, 3]).med === 3);
  ok('statOf de una muestra par promedia las dos de en medio',
     E.statOf([1, 3, 5, 7]).med === 4);
  ok('statOf de una muestra vacía no revienta',
     E.statOf([]).n === 0 && E.statOf([]).med === 0);
  ok('statOf descarta los no finitos',
     E.statOf([1, NaN, 3, Infinity]).n === 2);

  /* Lo que de verdad importa: un valor absurdo —un PI mal extraído— no debe
     mover la mediana, y sí movería la media. */
  const limpio = [10, 10.1, 9.9, 10.05, 9.95];
  const conBasura = [...limpio, 400];
  const media = a => a.reduce((x, y) => x + y, 0) / a.length;
  ok('un valor absurdo mueve la media pero no la mediana',
     Math.abs(E.statOf(conBasura).med - E.statOf(limpio).med) < .1 &&
     Math.abs(media(conBasura) - media(limpio)) > 50,
     `mediana ${E.statOf(conBasura).med.toFixed(2)} vs media ${media(conBasura).toFixed(1)}`);

  ok('sigma es el MAD escalado 1.4826', (() => {
    const st = E.statOf([1, 2, 3, 4, 5]);   // MAD = 1
    return Math.abs(st.mad - 1) < 1e-12 && Math.abs(st.sigma - 1.4826) < 1e-9;
  })());
  ok('una muestra sin dispersión da sigma cero',
     E.statOf([7, 7, 7]).sigma === 0);

  /* Tres piezas simuladas con semillas distintas: el lote se parece al
     nominal más que cualquiera de las piezas sueltas, que es toda la razón de
     compensar contra la mediana. */
  const ori = E.orientations(M);
  const piezas = [3, 11, 29].map(seed =>
    E.simulate(M.bends, { ...E.PROC_DEFAULT, seed }, ori, true));
  const st = E.bendStats(piezas);
  ok('bendStats da una fila por doblez y cuenta las piezas',
     st.length === M.bends.length && st.every(x => x.n === 3));
  ok('bendStats reporta dispersión donde el simulador metió ruido',
     st.some(x => x.angle.sigma > 0));

  const med = E.medianPart(piezas);
  ok('medianPart devuelve una pieza completa', med.length === M.bends.length);
  ok('medianPart arrastra radio y torsión, que no se miden',
     med.every((b, i) => Math.abs(b.radius - piezas[0][i].radius) < 1e-12));
  ok('cada ángulo de la mediana es la mediana de los tres',
     med.every((b, i) => Math.abs(b.angle - E.statOf(piezas.map(p => p[i].angle)).med) < 1e-12));
  ok('la mediana cae entre la menor y la mayor de las piezas',
     med.every((b, i) => {
       const v = piezas.map(p => p[i].angle);
       return b.angle >= Math.min(...v) - 1e-12 && b.angle <= Math.max(...v) + 1e-12;
     }));

  /* Y la que justifica el cambio: la mediana del lote está más cerca del
     proceso real (sin ruido) que la pieza suelta más ruidosa. */
  const sinRuido = E.simulate(M.bends, { ...E.PROC_DEFAULT, seed: 3 }, ori, false);
  const err = bs => Math.max(...bs.map((b, i) => Math.abs(b.angle - sinRuido[i].angle)));
  ok('la mediana del lote se acerca al proceso más que la peor pieza suelta',
     err(med) < Math.max(...piezas.map(err)),
     `mediana ${err(med).toFixed(4)}° vs peor pieza ${Math.max(...piezas.map(err)).toFixed(4)}°`);

  /* Una pieza escaneada puede traer menos dobleces. */
  const cortas = [piezas[0], piezas[1].slice(0, 10), piezas[2]];
  const st2 = E.bendStats(cortas);
  ok('bendStats llega hasta la pieza más larga y baja n donde falta muestra',
     st2.length === M.bends.length && st2[0].n === 3 && st2[12].n === 2);
  ok('medianPart se detiene en la pieza más corta',
     E.medianPart(cortas).length === 10);
  ok('medianPart de una sola pieza es esa pieza',
     E.medianPart([piezas[0]]).every((b, i) => Math.abs(b.angle - piezas[0][i].angle) < 1e-12));
  ok('medianPart sin piezas devuelve nada', E.medianPart([]).length === 0);
}

/* ---------------------------------------------------------------------- */
console.log('\n— resorte medido —');

{
  const ori = E.orientations(M);
  const cmd = M.bends;

  /* Sin ruido, la estimación tiene que devolver EXACTAMENTE las constantes con
     las que el simulador fabricó la pieza: es la prueba de que la cuenta y su
     inversa son la misma. */
  const proc = { ...E.PROC_DEFAULT, sbW: 1.6, sbT: 1.0 };
  const limpia = E.simulate(cmd, proc, ori, false);
  const sb = E.springback([{ cmd, meas: limpia }], ori);
  ok('sin ruido el resorte estimado es el que usó el simulador',
     Math.abs(sb.W.stat.med - 1.6) < 1e-9 && Math.abs(sb.T.stat.med - 1.0) < 1e-9,
     `W ${sb.W.stat.med.toFixed(4)} % · T ${sb.T.stat.med.toFixed(4)} %`);
  ok('sin ruido la dispersión es cero',
     sb.W.stat.sigma < 1e-9 && sb.T.stat.sigma < 1e-9);
  ok('las dos orientaciones se estiman por separado',
     sb.W.stat.n > 0 && sb.T.stat.n > 0 && sb.W.stat.n + sb.T.stat.n <= cmd.length);

  /* Con ruido y varias piezas, la mediana sigue cayendo cerca. */
  const piezas = [3, 11, 29, 47].map(seed =>
    ({ cmd, meas: E.simulate(cmd, { ...proc, seed }, ori, true) }));
  const sbn = E.springback(piezas, ori);
  ok('con ruido la mediana sigue cerca del valor real',
     Math.abs(sbn.W.stat.med - 1.6) < .3 && Math.abs(sbn.T.stat.med - 1.0) < .3,
     `W ${sbn.W.stat.med.toFixed(3)} ± ${sbn.W.stat.sigma.toFixed(3)}`);
  ok('con ruido la dispersión deja de ser cero', sbn.W.stat.sigma > 0);
  ok('cuatro piezas dan cuatro veces la muestra de una',
     sbn.W.stat.n === 4 * sb.W.stat.n);

  /* Un doblez casi recto no entra: ahí la división amplifica el ruido hasta
     inventar un resorte. */
  const conRecto = E.normalizeModel({
    ...M, bends: [E.newBend({ feed: 100, rot: 0, angle: 0.3, radius: 30 }), ...M.bends],
  });
  const oriR = E.orientations(conRecto);
  const sbR = E.springback(
    [{ cmd: conRecto.bends, meas: E.simulate(conRecto.bends, proc, oriR, false) }], oriR);
  ok('un doblez de 0.3° no entra en la estimación',
     sbR.W.stat.n + sbR.T.stat.n === sb.W.stat.n + sb.T.stat.n,
     `${sbR.W.stat.n + sbR.T.stat.n} muestras`);

  /* Y la señal que evita el error de fondo: si el resorte depende del ángulo,
     una constante única miente y hay que decirlo. */
  const dep = cmd.map(b => E.newBend({
    ...b, angle: b.angle * (1 - (0.5 + 0.02 * Math.abs(b.angle)) / 100),
  }));
  const sbD = E.springback([{ cmd, meas: dep }], ori);
  ok('se detecta que el resorte depende del ángulo comandado',
     Math.abs(sbD.W.r) > .9 && sbD.W.slope > 0,
     `r ${sbD.W.r.toFixed(3)}, pendiente ${sbD.W.slope.toFixed(4)} %/°`);
  ok('con resorte constante no se señala dependencia', Math.abs(sb.W.r) < 1e-9);
  ok('sin piezas no revienta y devuelve n=0',
     E.springback([], ori).W.stat.n === 0);
}

/* ---------------------------------------------------------------------- */
console.log('\n— colocación en el espacio —');

/* La colocación es SOLO presentación: mueve y gira la escena entera alrededor
   de un PI, sin tocar un solo parámetro del modelo. */
{
  const P = E.fk(M).pis;
  const pivot = P[3];
  const I = E.placeTransform(E.PLACE_DEFAULT, pivot);
  ok('sin colocación la matriz es ZERO_ROT (el cero: ancho horizontal, espesor arriba)',
     maxAbs(I.elements.map((v, i) => v - E.ZERO_ROT.elements[i])) < 1e-12);
  ok('isPlaced distingue una colocación puesta', !E.isPlaced(E.PLACE_DEFAULT) &&
     E.isPlaced({ ...E.PLACE_DEFAULT, rz: 30 }));

  const W = E.placeTransform({ ...E.PLACE_DEFAULT, rz: 37, rx: -12, x: 500 }, pivot);
  const Q = E.applyMat(W, P);
  const pivote0 = pivot.clone().applyMatrix4(E.ZERO_ROT);   // donde cae sin desplazar
  ok('el pivote solo se desplaza lo que se le pidió',
     Math.abs(Q[3].distanceTo(pivote0) - 500) < 1e-9,
     `${Q[3].distanceTo(pivote0).toFixed(3)} mm`);
  ok('la colocación es rígida: no deforma la pieza',
     P.every((p, i) => i === 0 ||
       Math.abs(Q[i].distanceTo(Q[i - 1]) - p.distanceTo(P[i - 1])) < 1e-9));
  ok('la colocación es una rotación pura + traslación',
     Math.abs(W.determinant() - 1) < 1e-9);
  ok('girar 0° alrededor de otro PI tampoco mueve nada',
     E.applyMat(E.placeTransform(E.PLACE_DEFAULT, P[7]), P)
      .every((q, i) => q.distanceTo(P[i].clone().applyMatrix4(E.ZERO_ROT)) < 1e-12));
}

/* ---------------------------------------------------------------------- */
console.log('\n— los ejes que se enseñan en la esquina —');

/* Lo que el indicador PROMETE: «x el eje de la barra, y el espesor, z el
   ancho». Son los ejes de la SECCIÓN, y eso es una estación concreta de la
   pieza, no una propiedad de la pieza entera. Hasta el 2026-09-21 pintaba el
   marco del MODELO —la estación 0— para cualquier doblez que se mirase, y en
   una barra doblada eso no describe nada: el fallo llegó del taller escrito
   como «los ejes no me coinciden con la pieza». */
{
  const S = E.buildPath(M).samples;
  const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
  const grados = (a, b) => a.angleTo(b) * 180 / Math.PI;

  ok('en la recta de entrada los ejes del modelo SÍ son los de la sección',
     grados(S[0].x, X) < 1e-9 && grados(S[0].y, Y) < 1e-9 && grados(S[0].z, Z) < 1e-9);

  /* La cifra que justifica el arreglo, y va al commit: en la demo la barra en
     la punta apunta casi justo al revés que el `x` del modelo. */
  const punta = grados(S[S.length - 1].x, X);
  ok('y en la punta de la demo no, ni de lejos: mas de 90° de desvío',
     punta > 90, `${punta.toFixed(1)}° entre el eje de la barra y el x del modelo`);

  /* stationBasis(): el marco de una estación, ya colocado. Con matriz
     identidad y el marco del amarre tiene que dar los ejes del modelo. */
  {
    const F = E.fk(M).frames;
    const [x0, y0, z0] = E.stationBasis(new Matrix4(), F[0]);
    ok('stationBasis en el amarre y sin colocar da los ejes del modelo',
       grados(x0, X) < 1e-9 && grados(y0, Y) < 1e-9 && grados(z0, Z) < 1e-9);
    ok('  y son ortonormales y a derechas',
       Math.abs(x0.length() - 1) < 1e-12 &&
       Math.abs(x0.clone().cross(y0).dot(z0) - 1) < 1e-12);
    /* El marco de la ÚLTIMA estación tiene que ser el de la punta, que es la
       recta de salida: es el mismo marco que arrastra buildPath(). */
    const [xn] = E.stationBasis(new Matrix4(), F[F.length - 1]);
    ok('  y el de la última estación es el de la punta, el mismo que buildPath',
       grados(xn, S[S.length - 1].x) < 1e-9,
       `${grados(xn, S[S.length - 1].x).toExponential(1)}°`);
  }

  /* Y lleva la colocación DENTRO: girar la pieza gira los ejes con ella. */
  {
    const F = E.fk(M).frames;
    const W = E.placeTransform({ ...E.PLACE_DEFAULT, rz: 90 }, E.fk(M).pis[0]);
    const [x1] = E.stationBasis(W, F[0]);
    ok('la colocación va dentro del marco: rz 90° lleva el eje de la barra a +y',
       grados(x1, Y) < 1e-9, `${grados(x1, Y).toFixed(6)}°`);
  }

  /* --- shownBasis(): el marco que de verdad se pinta ------------------- */
  loadModel(E.demoModel());
  ST.sel = -1;
  const a = shownBasis();
  /* El cero: la barra por +x, el ESPESOR hacia arriba (+z del taller) y el ancho
     horizontal (−y). Los ejes del modelo salen girados por ZERO_ROT. */
  const Zr = v => v.clone().transformDirection(E.ZERO_ROT);
  ok('sin doblez elegido, shownBasis da el marco del amarre (girado por ZERO_ROT)',
     grados(a[0], Zr(S[0].x)) < 1e-9 && grados(a[2], Zr(S[0].z)) < 1e-9);
  ok('en el cero el espesor apunta arriba (0,0,1) y la barra a +x',
     grados(a[1], Z) < 1e-9 && grados(a[0], X) < 1e-9 && grados(a[2], new Vector3(0, -1, 0)) < 1e-9,
     `espesor ${a[1].toArray().map(v => v.toFixed(3))}`);
  /* --- los ejes del TALLER se muestran como los de la pieza (i18n/axes.ts) --- */
  {
    ok('rótulos del taller: interno x→Y, y→X, z→Z; los de la pieza no cambian',
       SHOP_AXIS_LABEL.join('') === 'YXZ' && [0, 1, 2].map(i => axisLabel(i)).join('') === 'YZX');
    let rt = true;
    for (const i of [0, 1, 2]) for (const v of [-3.5, 0, 12.25]) rt = rt && shopRead(i, shopShow(i, v)) === v;
    ok('shopShow y shopRead son inversas exactas (y no dejan −0)', rt && Object.is(shopShow(1, 0), 0));
    /* con la colocación en cero, un movimiento tecleado +X/+Y/+Z en el taller va al
       ancho, a la barra y al espesor de la pieza (mismo sentido) */
    const from = (X_, Y_, Z_) => new Vector3(shopRead(0, Y_), shopRead(1, X_), shopRead(2, Z_));
    ok('en el cero: +X del taller = hacia el ancho de la pieza', a[2].dot(from(1, 0, 0)) > 0.999);
    ok('en el cero: +Y del taller = hacia la barra', a[0].dot(from(0, 1, 0)) > 0.999);
    ok('en el cero: +Z del taller = hacia arriba, el espesor', a[1].dot(from(0, 0, 1)) > 0.999);
    ok('el sistema mostrado es diestro: X × Y = Z', (() => {
      const m = new Vector3().crossVectors(from(1, 0, 0), from(0, 1, 0));
      return m.distanceTo(from(0, 0, 1)) < 1e-9; })());
    /* «X absoluta» = −y interno del pivote; «Giro X» = −ry */
    setPlaceAbs('y', -40);
    ok('el campo «X absoluta» muestra −pivotWorld().y', Math.abs(shopShow(1, pivotWorld().y) - 40) < 1e-9);
    ST.place.ry = -10;
    ok('«Giro X» = 10 es ry = −10', shopShow(1, ST.place.ry) === 10);
    ok('#plAt va en orden X, Y, Z con los valores mostrados',
       /^P0 \(X [-\d.]+, Y [-\d.]+, Z [-\d.]+\) · PE \(X /.test(plAtText()), plAtText());
    const p3 = shopShowXyz([1, 2, 3]);
    ok('shopShowXyz da (Y, −X…) por componentes', p3[0] === 1 && p3[1] === -2 && p3[2] === 3 && SHOP_AXIS_SIGN[1] === -1);
    ST.place = { ...E.PLACE_DEFAULT };
  }
  ST.sel = ST.model.bends.length - 1;
  const b = shownBasis();
  ok('elegir un doblez cambia el marco: es la mitad del arreglo',
     grados(b[0], a[0]) > 1, `${grados(b[0], a[0]).toFixed(1)}° de diferencia`);
  ok('  y el del último doblez es el de la punta de la barra',
     grados(b[0], Zr(S[S.length - 1].x)) < 1e-6,
     `${grados(b[0], S[S.length - 1].x).toExponential(1)}°`);
  ST.sel = 999;
  ok('un índice fuera de rango se topa y no revienta',
     shownBasis().every(v => Math.abs(v.length() - 1) < 1e-12));

  /* --- el anclaje, que era la otra mitad ------------------------------ */
  /* Con «anclar por el extremo LIBRE» la pieza dibujada gira entera para que su
     punta case con la de la referencia. El indicador llevaba solo la
     COLOCACIÓN, así que se quedaba girado respecto de la barra que estaba
     enseñando. Se mide con un doblez movido a propósito. */
  /* Hacen falta DOS modelos: anclar la referencia contra sí misma es la
     identidad, y ahí el fallo no se ve. La referencia se queda en el primero y
     el segundo lleva un doblez movido 6°. */
  {
    ST.sel = -1;
    const v0 = ST.variants[0];
    const otro = {
      ...v0, id: 'vEjes', name: 'movido', deltas: [], tailDelta: 0,
      base: { ...v0.base, bends: v0.base.bends.map((x, i) => i === 2 ? { ...x, angle: x.angle + 6 } : x) },
    };
    ST.variants.push(otro);
    ST.active = 'vEjes';
    ST.ref = v0.id;
    E.syncDeltas(otro);
    syncModel();
    ST.anchor = 'start';
    const q0 = shownBasis()[0].clone();
    ST.anchor = 'end';
    const q1 = shownBasis()[0].clone();
    ok('con anclaje por el extremo libre el marco gira con la pieza',
       grados(q0, q1) > 1, `${grados(q0, q1).toFixed(3)}° entre anclar por un cabo y por el otro`);
    /* Y gira lo MISMO que la pieza: el marco y la pieza usan la misma matriz.
       El indicador llevaba solo `placeMatrix()`, o sea `q0` con el anclaje
       puesto, y por eso se quedaba corto justo en esos grados. */
    const A = E.anchorTransform(ST.model, refModelFree(), 'end');
    const esperado = E.stationBasis(placeMatrix().multiply(A), E.fk(ST.model).frames[0])[0];
    ok('  y gira exactamente lo que gira la pieza, no un poco menos',
       grados(q1, esperado) < 1e-12);
    ST.anchor = 'start';
  }
  loadModel(E.demoModel());
  ST.sel = -1;
}

/* ---------------------------------------------------------------------- */
console.log('\n— puntos de referencia —');
{
  const P = E.fk(M).pis;
  const q = P[5].clone().add(new Vector3(0, 0, 40));
  const near = E.nearestPoint(P, q);
  ok('nearestPoint encuentra el PI correcto y su distancia',
     near.i === 5 && Math.abs(near.d - 40) < 1e-9, `PI${near.i} a ${near.d.toFixed(2)} mm`);
  ok('nearestPoint con lista vacía no revienta',
     E.nearestPoint([], q).i === -1 && !isFinite(E.nearestPoint([], q).d));
}

/* ---------------------------------------------------------------------- */
console.log('\n— expresiones en la celda de compensación —');
{
  /* Con la celda sin ajuste, `v` y `c` valen lo mismo: es el caso de siempre. */
  const cases = [
    ['2', 1.5, 2], ['+2', 1.5, 3.5], ['c+2', 1.5, 3.5], ['c-0.5', 1.5, 1],
    ['c*1.1', 2, 2.2], ['*2', 1.5, 3], ['/2', 3, 1.5], ['(c+1)/2', 3, 2],
    ['1,5', 0, 1.5], ['  c  +  2  ', 1, 3],
  ];
  let bad = '';
  for (const [t, c, exp] of cases) {
    const g = E.evalCell(t, c);
    if (g === null || Math.abs(g - exp) > 1e-9) bad += ` ${JSON.stringify(t)}->${g}`;
  }
  ok('evalCell resuelve número, atajo y cuenta sobre c', !bad, bad);

  /* Lo que cambió: un operador al principio opera sobre lo MOSTRADO, que es
     como se comporta una hoja de cálculo. `c` sigue siendo el cálculo del
     lazo, y los dos se separan en la segunda edición de la misma celda. */
  const dos = [
    /* texto, calc, mostrado, esperado */
    ['+2', 1.5, 4.0, 6.0], ['-0.3', 1.5, 4.0, 3.7], ['*2', 1.5, 4.0, 8.0],
    ['c+2', 1.5, 4.0, 3.5], ['c', 1.5, 4.0, 1.5], ['v', 1.5, 4.0, 4.0],
    ['7', 1.5, 4.0, 7.0], ['=-3', 1.5, 4.0, -3], ['= 2.5', 1.5, 4.0, 2.5],
    ['v-c', 1.5, 4.0, 2.5],
  ];
  let bad2 = '';
  for (const [t, c, v, exp] of dos) {
    const g = E.evalCell(t, c, v);
    if (g === null || Math.abs(g - exp) > 1e-9) bad2 += ` ${JSON.stringify(t)}->${g}`;
  }
  ok('un operador al principio opera sobre lo MOSTRADO, y `c` sobre el cálculo',
     !bad2, bad2);

  /* La consecuencia práctica, que es la que hay que poder explicar: teclear
     «+2» dos veces en la misma celda suma dos veces. Antes la segunda no hacía
     nada, porque ambas se medían contra el mismo cálculo del lazo. */
  const calc = 0.163;
  const uno = E.evalCell('+2', calc, calc);
  const dosVeces = E.evalCell('+2', calc, uno);
  ok('teclear «+2» dos veces suma dos veces',
     Math.abs(uno - (calc + 2)) < 1e-9 && Math.abs(dosVeces - (calc + 4)) < 1e-9,
     `${uno.toFixed(3)} -> ${dosVeces.toFixed(3)}`);

  ok('un `-` al principio ya no es un número negativo suelto',
     E.evalCell('-3', 1.5, 1.5) === -1.5 && E.evalCell('=-3', 1.5, 1.5) === -3);
  ok('sin `shown`, `v` es el cálculo: una llamada de antes significa lo mismo',
     E.evalCell('v', 2.5) === 2.5 && E.evalCell('+1', 2.5) === 3.5);

  const malos = ['', '   ', 'abc', '2+', '(2', '2)', 'c c', '1/0*0', '=', '=  '];
  ok('evalCell rechaza lo que no es una expresión',
     malos.every(t => E.evalCell(t, 1) === null),
     malos.filter(t => E.evalCell(t, 1) !== null).join(' ') || 'todos rechazados');
  ok('un número suelto ignora el valor calculado',
     E.evalCell('7', 999) === 7);

  /* parseFloat se para en el segundo punto: «1.2.3» daba 1.2, o sea la celda se
     quedaba con un valor que nadie escribió y sin decirlo. El trozo entero
     tiene que SER un número, no empezar por uno. */
  const dobles = ['1.2.3', '..5', '1..2', '3.4.', 'c+1.2.3'];
  ok('un número con dos puntos no se acepta a medias',
     dobles.every(t => E.evalCell(t, 1) === null),
     dobles.filter(t => E.evalCell(t, 1) !== null)
           .map(t => `${t} -> ${E.evalCell(t, 1)}`).join(' ') || 'todos rechazados');
  /* Y lo que SÍ es un número sigue entrando en sus tres formas. */
  ok('y las tres formas legítimas siguen entrando',
     E.evalCell('1.5', 0) === 1.5 && E.evalCell('.5', 0) === .5 && E.evalCell('2.', 0) === 2);
}

/* ---------------------------------------------------------------------- */
console.log('\n— modelos y E/S —');
ok('emptyModel es válido', E.fk(EM).pis.length === EM.bends.length + 2);
ok('un modelo de 1 doblez funciona',
   E.fk({ ...EM, bends: [E.newBend({ feed: 100, rot: 0, angle: 90, radius: 30 })] }).pis.length === 3);
{
  const extra = {
    place: { pivot: 3, x: 100, y: 0, z: 0, rx: 0, ry: 0, rz: 45 },
    marks: [{ name: 'apoyo A', color: '#57C8D6', visible: true, x: 10, y: 20, z: 30 }],
    tweak: [{ angle: .25, rot: 0, feed: 0 }],
    ui: { theme: 'light', lang: 'en' },
  };
  const doc = E.toDoc(M, M.bends, { ...E.COMP_DEFAULT }, { ...E.PROC_DEFAULT }, [],
                      [V, W], 'v1', 'end', extra);
  ok('el documento lleva el esquema compartido', doc.schema === E.SCHEMA);
  ok('y el esquema vigente es 2.6', E.SCHEMA === 'barcomp/2.6');

  /* MIGRACIÓN 2.1 -> 2.2. En 2.1 cada fila declaraba el eje ABSOLUTO; ahora
     declara cuánto gira. Un archivo anterior tiene que abrir con la MISMA
     pieza: la conversión pasa por los PI, así que no aproxima nada. */
  {
    const viejo = {
      schema: 'barcomp/2.1',
      model: { ...E.demoModel(), bends: [
        E.newBend({ feed: 200, rot: 90, angle: 30, radius: 30 }),
        E.newBend({ feed: 200, rot: 90, angle: 40, radius: 30 }),
        E.newBend({ feed: 200, rot: 0, angle: 25, radius: 30 })], tail: 150 },
      command: [], comp: {}, proc: {}, datasets: [],
    };
    /* la forma que describía ese archivo con la convención de 2.1 */
    const pisViejos = E.fkLegacy(E.normalizeModel(viejo.model), 'barcomp/2.1').pis;
    const abierto = E.fromDoc(JSON.parse(JSON.stringify(viejo)));
    const pisNuevos = E.fk(abierto.model).pis;
    ok('un archivo 2.1 abre con la misma pieza',
       pisNuevos.length === pisViejos.length &&
       maxAbs(pisNuevos.map((q, i) => q.distanceTo(pisViejos[i]))) < 1e-9,
       `error máx ${maxAbs(pisNuevos.map((q, i) => q.distanceTo(pisViejos[i]))).toExponential(1)} mm`);
    ok('y sus ejes absolutos son los que decía el archivo',
       E.axisAngles(abierto.model).map(v => Math.round(v)).join(',') === '90,90,0',
       E.axisAngles(abierto.model).map(v => v.toFixed(2)).join(','));
    ok('el segundo doblez pasa a ser «no muevas el eje»',
       Math.abs(abierto.model.bends[1].rot) < 1e-9,
       `rot = ${abierto.model.bends[1].rot.toFixed(4)}`);
  }
  const rt = E.fromDoc(JSON.parse(JSON.stringify(doc)));
  ok('el documento va y vuelve sin perder variantes',
     rt.variants.length === 2 && rt.ref === 'v1' && rt.anchor === 'end' &&
     Math.abs(rt.variants[1].deltas[6].angle - 3) < 1e-12);
  ok('el documento va y vuelve con colocación, cotas y ajuste manual',
     rt.place.rz === 45 && rt.place.pivot === 3 &&
     rt.marks.length === 1 && rt.marks[0].name === 'apoyo A' && rt.marks[0].z === 30 &&
     Math.abs(rt.tweak[0].angle - .25) < 1e-12);
  ok('el documento lleva tema e idioma',
     doc.ui.theme === 'light' && doc.ui.lang === 'en');
  ok('tema e idioma van y vuelven', rt.ui.theme === 'light' && rt.ui.lang === 'en');
  const viejo = E.fromDoc({ model: M, bends: [] });
  ok('un archivo sin colocación ni cotas abre igual que siempre',
     !E.isPlaced(viejo.place) && viejo.marks.length === 0 && viejo.tweak.length === 0);
  ok('un archivo sin `ui` no dice nada del tema ni del idioma', viejo.ui === null);
  /* estilo de los puntos: va en `ui`, se sanea y cae a los valores de fábrica */
  const PD = E.ptStyleDefault();
  ok('ptStyle de fábrica = el dibujo de siempre',
     PD.nat.shape === 'sphere' && PD.nat.size === 12 && PD.ref.shape === 'octa' && PD.ref.size === 18);
  ok('ui sin ptStyle sale con los valores de fábrica',
     JSON.stringify(doc.ui.ptStyle) === JSON.stringify(PD) && rt.ui.ptStyle.nat.size === 12);
  {
    const ps = { nat: { shape: 'cube', size: 20, show: false, label: true, opacity: .5 },
                 ref: { shape: 'ring', size: 9, color: '#112233', label: false, opacity: 1 } };
    const d2 = E.toDoc(M, M.bends, { ...E.COMP_DEFAULT }, { ...E.PROC_DEFAULT }, [], [V, W], 'v1', 'end',
                       { ...extra, ui: { theme: 'light', lang: 'en', ptStyle: ps } });
    const r2 = E.fromDoc(JSON.parse(JSON.stringify(d2)));
    ok('ptStyle va y vuelve por el JSON', JSON.stringify(r2.ui.ptStyle) === JSON.stringify(ps));
    d2.ui.ptStyle = { nat: { shape: 'dodeca', size: 9999, opacity: 0, show: 0 },
                      ref: { shape: 'x', size: -3, color: 'url(x)', opacity: 7 } };
    const s2 = E.fromDoc(JSON.parse(JSON.stringify(d2))).ui.ptStyle;
    ok('ptStyle se sanea: forma, tamaño, opacidad y color',
       s2.nat.shape === 'sphere' && s2.nat.size === 200 && s2.nat.opacity === .1 && s2.nat.show === false &&
       s2.ref.shape === 'octa' && s2.ref.size === 1 && s2.ref.opacity === 1 && s2.ref.color === PD.ref.color);
  }

  /* EL RUMBO DE LA CUNA Y LOS ARCHIVOS ANTERIORES (barcomp/2.5, 2026-09-21).
     `yaw` nace con el 2.5. Un archivo anterior NO lo trae, y antes de que
     existiera la cuna se apuntaba sola a la barra en cada repintado: abrirlo
     con el rumbo a cero pondría las siete chapas mirando a +x y la mitad del
     fixture dejaría de apoyar, o sea un archivo que se abre distinto de como se
     guardó. Por eso «no venía» y «venía a cero» tienen que poder distinguirse
     hasta `setPedestals()`, que es quien apunta la cuna una vez. */
  {
    const conRumbo = E.fromDoc({ model: M, bends: [],
      fixture: [{ name: 'A', x: 10, y: 20, h: 100, tilt: 2, yaw: 33, pad: 60 }] });
    ok('el rumbo de una cuna va y vuelve del archivo', conRumbo.fixture[0].yaw === 33);
    const sinRumbo = E.fromDoc({ model: M, bends: [],
      fixture: [{ name: 'A', x: 10, y: 20, h: 100, tilt: 2, pad: 60 }] });
    ok('un archivo anterior al rumbo NO se topa a cero: se deja sin decidir',
       sinRumbo.fixture[0].yaw === undefined, String(sinRumbo.fixture[0].yaw));
    const cero = E.fromDoc({ model: M, bends: [],
      fixture: [{ name: 'A', x: 10, y: 20, h: 100, tilt: 2, yaw: 0, pad: 60 }] });
    ok('  y un cero tecleado SÍ es un cero: son dos fixtures distintos',
       cero.fixture[0].yaw === 0);
    ok('el 2.4 se lee tal cual, sin convertir y sin avisar',
       E.SCHEMA_COMPAT.includes('barcomp/2.4'));

    /* Y el apuntado de una vez, que es lo que hace que el archivo se vea igual.
       Se prueba con la demo, que es donde las cunas NO miran a +x: si no se
       apuntaran, varias dejarían de pisar su chapa. */
    loadModel(E.demoModel());
    seedFixture(7);
    const rumbos = ST.fixture.map(q => q.yaw);
    const comoUn24 = ST.fixture.map(q => ({ ...q, yaw: undefined }));
    setPedestals(comoUn24);
    const dif = Math.max(...ST.fixture.map((q, i) => Math.abs(q.yaw - rumbos[i])));
    /* Con el cero nuevo (bobina vertical) el rumbo sale de una cuerda casi vertical y
       un ruido de float en el borde del redondeo a 0.01° vale un escalón. */
    ok('abrir un archivo sin rumbos apunta cada cuna UNA vez, contra la pieza',
       dif < 0.0101, `peor diferencia ${dif.toExponential(1)}°`);
    const path = shownPath();
    ok('  así que el fixture sigue apoyando igual que cuando se guardó',
       ST.fixture.every(q => {
         const f = E.pedestalFit(path, ST.model.section, q);
         return f && f.over && Math.abs(f.dYaw) < 1e-2;
       }));
    /* Y no se vuelve a mover: apuntar es de una vez, al abrir. */
    ST.fixture[0].yaw = +(ST.fixture[0].yaw + 40).toFixed(2);
    const torcido = ST.fixture[0].yaw;
    setPedestals(ST.fixture.map(q => ({ ...q })));
    ok('  y una cuna ya torcida se queda torcida: no se reapunta nunca más',
       ST.fixture[0].yaw === torcido, `${ST.fixture[0].yaw} vs ${torcido}`);
    loadModel(E.demoModel());
    setPedestals([]);
  }
  ok('un modelo sin twistLen se normaliza sin romperse',
     E.normalizeModel({ bends: [{ feed: 100, rot: 0, angle: 20, radius: 10 }] })
      .bends[0].twistLen === 0);
}

/* ======================================================================== */
console.log('\n— idiomas —');
{
  /* Comprobar esto a mano es justo el error que se cuela: se agrega una cadena
     en dos idiomas y en el tercero sale la clave cruda en pantalla. */
  const keys = Object.fromEntries(LANGS.map(l => [l, Object.keys(I18N[l]).sort()]));
  ok('hay tres idiomas', LANGS.length === 3 && LANGS.every(l => I18N[l]));
  const base = keys.es;
  for (const l of LANGS) {
    if (l === 'es') continue;
    const falta = base.filter(k => !(k in I18N[l]));
    const sobra = keys[l].filter(k => !(k in I18N.es));
    ok(`I18N.${l} tiene exactamente las claves de I18N.es`,
       !falta.length && !sobra.length,
       falta.length || sobra.length ? `faltan [${falta}] sobran [${sobra}]` : `${base.length} claves`);
  }
  for (const l of LANGS) {
    const vacias = keys[l].filter(k => typeof I18N[l][k] !== 'string' || !I18N[l][k].trim());
    ok(`ninguna cadena vacía en I18N.${l}`, !vacias.length, `${vacias}`);
  }
  /* Símbolos, ejes y siglas coinciden en los tres idiomas a propósito. La
     exención es POR IDIOMA: en inglés «Datum» y «Twist» son la palabra buena,
     en alemán no —Datum significa fecha, y el bezug de medición es Bezug—, así
     que ahí siguen sin exención y la prueba los vigila. */
  const COMUNES = ['dt321', 'dtPi', 'nBend', 'dcol', 'ori', 'x', 'y', 'z', 'arcL', 'cumL',
                   'isRef', 'vIso', 'cDelta', 'rad', 'name',
                   /* «SIM» es la misma sigla en los tres idiomas, como REF. La
                      medida sí cambia (MED/MEAS/MESS) y sigue vigilada. */
                   'srcSim', 'srcVerify',
                   /* «±σ» es notación, no idioma. Su tooltip sí está traducido. */
                   'spread',
                   /* «Ø» y «σ MPa» son símbolos: traducirlos sería inventarse
                      una notación que no usa nadie. */
                   'pinDia', 'pinSigma', 'pinDist', 'pedD',
                   /* «auto» se escribe igual en los tres idiomas. */
                   'pinSideAuto',
                   /* «DIN 6935» es el nombre de una norma y «K» el símbolo del
                      factor de fibra neutra: traducirlos sería renombrar una
                      norma alemana y cambiar la letra de una fórmula. El
                      tooltip que los explica sí está traducido, y esa es la
                      prueba que de verdad vigila algo aquí. */
                   'fibreDin', 'kFac'];
  const IGUALES = {
    /* «fixture» y «pedestal» son las palabras del taller y se dicen igual en
       español que en inglés —así las escribe quien monta la pieza— pero NO en
       alemán, donde son Vorrichtung y Bock: ahí la prueba las sigue vigilando. */
    en: new Set([...COMUNES, 'cmode', 'distPi', 'nearPi', 'stDatum', 'twist',
                 /* «pin» es la palabra del taller también en inglés, y «no» se
                    escribe igual en los dos idiomas. */
                 'fixture', 'addPed', 'addPin', 'pinNo', 'rcNo', 'cdNo',
                 /* «Rectangular» se escribe igual en español y en inglés. En
                    alemán es Rechteckig y ahí la prueba la sigue vigilando. */
                 'secRect',
                 /* «Total» se escribe igual en español y en inglés; en alemán es
                    Summe y ahí la prueba lo sigue vigilando. */
                 'repTotal']),
    de: new Set(COMUNES),
  };
  for (const l of ['en', 'de']) {
    const sin = base.filter(k => !IGUALES[l].has(k) && !FEAT_SAME.includes(k) && I18N[l][k] === I18N.es[k]);
    ok(`I18N.${l} no arrastra cadenas del español`, !sin.length, `${sin}`);
  }

  const antes = LANG.cur;
  setLang('de');
  ok('setLang acepta el alemán',
     LANG.cur === 'de' && T('orW') === 'Hochkantbiegung (gegen die Breite)');
  setLang('zz');
  ok('un idioma desconocido cae en español', LANG.cur === 'es');
  setLang(antes);
}

/* ======================================================================== */
console.log('\n— guardas del lazo: banda muerta, tope y ganancia —');
{
  const M = E.demoModel();
  const nom = M.bends;
  const ori = E.orientations(M);

  /* 1. BANDA MUERTA. Una diferencia por debajo del ruido de medición no es
        proceso: corregirla es perseguir ruido, y es lo que hacía que con
        σ=1.0° el lazo EMPEORARA la pieza (0.38° -> 0.80° en la auditoría). */
  const casiIgual = nom.map(b => E.newBend({ ...b, angle: b.angle + 0.02 }));
  const sinTocar = E.compensate(nom, nom, casiIgual, { ...E.COMP_DEFAULT }, ori);
  ok('una diferencia por debajo de la banda muerta no mueve el comando',
     sinTocar.every((b, i) => Math.abs(b.angle - nom[i].angle) < 1e-12));

  /* Pero una diferencia real sí se corrige: la banda no debe tapar señal. */
  const desviado = nom.map(b => E.newBend({ ...b, angle: b.angle + 2 }));
  const corregido = E.compensate(nom, nom, desviado, { ...E.COMP_DEFAULT }, ori);
  const mov = corregido.reduce((m, b, i) => Math.max(m, Math.abs(b.angle - nom[i].angle)), 0);
  ok('una desviación real sí se corrige', mov > 1, `mayor corrección ${mov.toFixed(3)}°`);

  /* 2. TOPE POR CICLO. Un salto enorme no es proceso: es un dato malo. Se
        recorta en vez de mandarlo a la máquina. */
  const absurdo = nom.map(b => E.newBend({ ...b, angle: b.angle + 90 }));
  const topado = E.compensate(nom, nom, absurdo, { ...E.COMP_DEFAULT }, ori);
  const salto = topado.reduce((m, b, i) => Math.max(m, Math.abs(b.angle - nom[i].angle)), 0);
  ok('una corrección absurda se recorta al tope',
     salto <= E.COMP_DEFAULT.maxStep + 1e-9, `mayor salto ${salto.toFixed(2)}° (tope ${E.COMP_DEFAULT.maxStep})`);

  /* 3. GANANCIA. Al 100 % el lazo oscila con el ruido: el motor no debe dejar
        pasar más, aunque el campo traiga un número mayor. */
  const g2 = E.compensate(nom, nom, desviado, { ...E.COMP_DEFAULT, gainW: 1.5, gainT: 1.5 }, ori);
  const g1 = E.compensate(nom, nom, desviado, { ...E.COMP_DEFAULT, gainW: 1.0, gainT: 1.0 }, ori);
  ok('una ganancia mayor que 1.0 se limita a 1.0',
     g2.every((b, i) => Math.abs(b.angle - g1[i].angle) < 1e-12));
  ok('GAIN_MAX es 1.0', E.GAIN_MAX === 1.0);

  /* 4. El rodado ya NO se corrige entero, y el avance ya no usa la constante
        del resorte. Son ganancias propias. */
  const rotado = nom.map(b => E.newBend({ ...b, rot: b.rot + 4 }));
  const cr = E.compensate(nom, nom, rotado, { ...E.COMP_DEFAULT, doRot: true }, ori);
  const dRot = Math.abs(E.wrap180(cr[0].rot - nom[0].rot));
  ok('el rodado se corrige a media ganancia, no entero',
     Math.abs(dRot - 4 * E.COMP_DEFAULT.gainR) < 1e-9, `${dRot.toFixed(3)}° de 4°`);
  ok('gainR y gainF existen y no son la ganancia del resorte',
     E.COMP_DEFAULT.gainR === .5 && E.COMP_DEFAULT.gainF === .5);

  /* 5. Un archivo anterior no trae las claves nuevas: tiene que abrir igual. */
  const viejo = { gainW: .75, gainT: .75, doAngle: true, doRot: false, doFeed: false };
  const conViejo = E.compensate(nom, nom, desviado, viejo, ori);
  ok('un Comp sin las claves nuevas usa los valores por defecto',
     conViejo.every((b, i) => Math.abs(b.angle - corregido[i].angle) < 1e-12));
}

/* ======================================================================== */
console.log('\n— frontera ±90: la rama del nominal —');
{
  /* El hallazgo más grave de la auditoría. Las estaciones de canto tienen eje
     absoluto exactamente 90, justo en la frontera de canonRot(). Con el sesgo
     de eje C que el propio simulador modela (+0.35), la forma canónica escribe
     -89.65 con el ángulo negado: MISMA geometría, otra rama. deviations()
     comparaba fila contra fila y leía 180 de desviación donde había 0.35, y
     compensate() respondía con un comando destructivo. */
  const M = E.demoModel();
  const nom = M.bends;

  /* Una pieza "medida" idéntica al nominal salvo un sesgo de eje pequeño. */
  const sesgo = 0.35;
  const medCrudo = nom.map(b => E.newBend({ ...b, rot: b.rot + (b.rot !== 0 ? sesgo : 0) }));

  /* Sin alinear, el eje absoluto de las estaciones de canto cruza la frontera
     al pasar por ik(). Se reconstruye por PI, que es el camino real. */
  const pisMed = E.fk({ ...M, bends: medCrudo }).pis;
  const crudo = E.ik(pisMed, medCrudo.map(b => b.radius)).bends;

  const alineado = E.alignBranch(crudo, nom);

  /* 1. Alinear NO mueve la pieza: los PI son los mismos. */
  let ePi = 0;
  const pa = E.fk({ ...M, bends: alineado }).pis;
  const pc = E.fk({ ...M, bends: crudo }).pis;
  pa.forEach((p, i) => { ePi = Math.max(ePi, p.distanceTo(pc[i])); });
  ok('alignBranch no mueve la pieza', ePi < 1e-9, `error máx ${ePi.toExponential(2)} mm`);

  /* 2. Y deja cada eje absoluto del mismo lado que el nominal. */
  const aN = E.axisAnglesOf(nom), aA = E.axisAnglesOf(alineado);
  const peor = aA.reduce((m, a, i) => Math.max(m, Math.abs(E.wrap180(a - aN[i]))), 0);
  ok('cada eje queda en la rama del nominal', peor <= 90 + 1e-9, `peor ${peor.toFixed(2)}°`);

  /* 3. Lo que importa: las desviaciones dejan de ser un abismo. */
  const dev = E.deviations(M, { ...M, bends: crudo }, 'start');
  const maxRot = dev.rot.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
  const maxAng = dev.angle.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
  ok('dev.rot ya no salta a 180', maxRot < 1, `máx ${maxRot.toFixed(3)}°`);
  ok('dev.angle ya no salta a decenas de grados', maxAng < 1, `máx ${maxAng.toFixed(3)}°`);

  /* 4. Y por lo tanto el comando compensado se queda cerca del nominal, en vez
        de irse a 62 donde el nominal pide 25. */
  const ori = E.orientations({ ...M, bends: nom });
  const cmd = E.compensate(nom, nom, dev ? E.alignBranch(crudo, nom) : crudo,
                           { ...E.COMP_DEFAULT, doRot: true }, ori);
  const salto = cmd.reduce((m, b, i) => Math.max(m, Math.abs(b.angle - nom[i].angle)), 0);
  ok('el comando compensado no se dispara', salto < 1, `mayor cambio ${salto.toFixed(3)}°`);

  /* 5. Alinear algo ya alineado no cambia nada (idempotente): deviations() lo
        llama defensivamente sobre piezas que ya pasaron por addDataset(). */
  const otraVez = E.alignBranch(alineado, nom);
  const eId = otraVez.reduce((m, b, i) => Math.max(m,
    Math.abs(b.angle - alineado[i].angle), Math.abs(E.wrap180(b.rot - alineado[i].rot))), 0);
  ok('alignBranch es idempotente', eId < 1e-12);

  /* 6. Una pieza con MENOS dobleces que el nominal no revienta. */
  const corta = E.alignBranch(crudo.slice(0, 3), nom);
  ok('acepta una pieza más corta que el nominal', corta.length === 3);
  /* Y una con más: los que sobran se dejan como están, sin nominal contra el
     que compararlos. */
  const larga = E.alignBranch([...crudo, E.newBend({ feed: 50, rot: 0, angle: 10 })], nom);
  ok('acepta una pieza más larga que el nominal', larga.length === crudo.length + 1);
}

/* ======================================================================== */
console.log('\n— eje no observable en dobleces casi rectos —');
{
  /* Un doblez de medio grado con ruido de medición no tiene eje: la dirección
     lateral es toda ruido. La guarda anterior era `lat < 1e-12`, que con datos
     reales no se cumple nunca. Y como lo que se guarda es el GIRO respecto de
     la estación anterior, un eje inventado envenena TAMBIÉN la fila siguiente. */
  const M = E.demoModel();
  const casi = [
    E.newBend({ feed: 120, rot: 0, angle: 25, radius: 30 }),
    E.newBend({ feed: 100, rot: 0, angle: 0.3, radius: 30 }),   // casi recto
    E.newBend({ feed: 110, rot: 0, angle: 30, radius: 30 }),
  ];
  const base = { ...M, bends: casi, tail: 100 };
  const pis = E.fk(base).pis;

  /* Se mete ruido de medición del orden de lo que da un escaneo. */
  const rnd = E.mulberry32(11);
  const sucios = pis.map(p => p.clone().set(
    p.x + E.gauss(rnd) * 0.5, p.y + E.gauss(rnd) * 0.5, p.z + E.gauss(rnd) * 0.5));

  const sinUmbral = E.ik(sucios, casi.map(b => b.radius), 0);
  const conUmbral = E.ik(sucios, casi.map(b => b.radius), E.LIMS_DEFAULT.axisMin);

  ok('el doblez casi recto se marca como no observable',
     conUmbral.unobservable.includes(1), `${conUmbral.unobservable}`);
  ok('y sin umbral no se marcaba nada', sinUmbral.unobservable.length === 0);

  /* El eje heredado deja el giro de esa fila en cero: «no toques el eje», que
     es lo honesto cuando no se puede leer. */
  ok('el doblez no observable hereda el eje anterior',
     Math.abs(conUmbral.bends[1].rot) < 1e-9, `rot = ${conUmbral.bends[1].rot.toFixed(4)}`);

  /* Lo que de verdad importa: el giro GUARDADO deja de ser basura, y con él la
     fila siguiente, que se calcula como diferencia contra el eje anterior.
     Se mide sobre muchas realizaciones de ruido, no sobre una: con una sola el
     resultado depende del seed y la prueba no diría nada.

     OJO: el umbral que se usa aquí (6°) está calibrado al ruido de ESTA prueba.
     `AXIS_MIN_DEG` sigue siendo provisional hasta que se mida la σ real del
     escaneo — ver A.6 en .auditoria/solicitud-datos.md. */
  const salvaje = bs => bs.slice(1, 3).some(b => Math.abs(b.rot) > 10);
  let malSin = 0, malCon = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const r = E.mulberry32(seed);
    const q = pis.map(p => p.clone().set(
      p.x + E.gauss(r) * 0.5, p.y + E.gauss(r) * 0.5, p.z + E.gauss(r) * 0.5));
    if (salvaje(E.ik(q, casi.map(b => b.radius), 0).bends)) malSin++;
    if (salvaje(E.ik(q, casi.map(b => b.radius), 6).bends)) malCon++;
  }
  ok('el umbral quita la mayoría de los ejes inventados',
     malCon * 4 < malSin, `${malSin}/200 sin umbral -> ${malCon}/200 con umbral`);

  /* El umbral es SOLO del camino medido: un modelo tecleado con un doblez de
     0.3° es deliberado y su eje es exacto. */
  const limpio = E.ik(pis, casi.map(b => b.radius), 0);
  ok('sin ruido y sin umbral, la ida y vuelta sigue siendo exacta',
     limpio.bends.every((b, i) => Math.abs(b.angle - casi[i].angle) < 1e-9));
}

/* ======================================================================== */
console.log('\n— el ángulo se envuelve y el trim no explota a 180° —');
{
  /* `trim = radio · tan(θ/2)` tiene una asíntota en θ = 180. Sin envolver ni
     topar, 180 clavados daba 4.9e17 y 181 daba trim NEGATIVO —la recta crecía
     al doblar más—, y todo eso se colaba en developedLength sin un solo NaN
     que delatara nada. */
  const con = a => E.newBend({ rot: 0, angle: a, radius: 30 });

  /* Envolver es exacto, no es un recorte: girar 200° alrededor de un eje es
     girar 160° alrededor del contrario, o sea la MISMA pieza. */
  ok('el ángulo se envuelve a (-180, 180]',
     Math.abs(E.bendTheta(con(200)) - 160) < 1e-9 &&
     Math.abs(E.bendTheta(con(-200)) - 160) < 1e-9 &&
     Math.abs(E.bendTheta(con(360))) < 1e-9 &&
     Math.abs(E.bendTheta(con(540)) - 180) < 1e-9,
     `200->${E.bendTheta(con(200)).toFixed(1)}  360->${E.bendTheta(con(360)).toFixed(1)}`);
  {
    const a200 = E.fk({ ...E.demoModel(), bends: [con(200)], tail: 100 }).pis;
    const b160 = E.fk({ ...E.demoModel(), bends: [con(-160)], tail: 100 }).pis;
    ok('envolver NO mueve la pieza: 200° y -160° son la misma vuelta',
       a200.every((p, i) => p.distanceTo(b160[i]) < 1e-9));
  }

  ok('el trim se topa en BEND_MAX_DEG y sigue siendo finito',
     isFinite(E.trimOf(con(180))) &&
     Math.abs(E.trimOf(con(180)) - 30 * Math.tan(E.BEND_MAX_DEG * E.D2R / 2)) < 1e-9,
     `${E.trimOf(con(180)).toFixed(2)} mm`);
  ok('el trim nunca sale negativo, doble lo que doble',
     [90, 170, 179, 180, 181, 200, 359, -180, -200].every(a => E.trimOf(con(a)) >= 0));

  const M = E.demoModel();
  M.bends[1].angle = 180;
  ok('developedLength con un doblez de 180° sigue siendo un largo real',
     isFinite(E.developedLength(M)) && E.developedLength(M) > 0,
     `${E.developedLength(M).toFixed(2)} mm`);
  ok('y el doblez imposible sale LISTADO, no disimulado',
     E.overBent(M).length === 1 && E.overBent(M)[0] === 1, `${E.overBent(M)}`);
  ok('un modelo sano no lista ninguno', !E.overBent(E.demoModel()).length);

  /* El tope no puede haberle movido el trim a una pieza normal. */
  ok('por debajo del tope el trim es el de siempre',
     Math.abs(E.trimOf(con(40)) - 30 * Math.tan(40 * E.D2R / 2)) < 1e-12);
}

/* ======================================================================== */
console.log('\n— fabricabilidad: rectas que no caben y dobleces imposibles —');
{
  /* `fk()` acepta un modelo con rectas negativas sin rechistar: multiplica las
     matrices igual y devuelve una trayectoria "válida" que se cruza a sí misma.
     El caso del informe: avance 40 con radio 60. */
  const M = E.demoModel();
  const malo = E.normalizeModel({ ...M, tail: 40, bends: [
    E.newBend({ feed: 40, rot: 0, angle: 90, radius: 60 }),
    E.newBend({ feed: 40, rot: 0, angle: 90, radius: 60 }),
  ] });

  ok('las rectas de máquina salen negativas y se puede comprobar',
     E.machineFeeds(malo).every(s => s < 0),
     E.machineFeeds(malo).map(s => s.toFixed(1)).join(', '));

  const f = E.feasibility(malo);
  ok('la pieza se declara no fabricable', !f.ok);
  ok('y dice QUÉ dobleces tienen la recta negativa',
     f.negative.length === 2 && f.negative[0] === 0 && f.negative[1] === 1, `${f.negative}`);
  ok('la recta de salida también se revisa', f.tailShort);

  ok('un modelo sano no dispara nada', E.feasibility(E.demoModel()).ok);

  /* Corto pero no negativo: es el caso del umbral, y va listado aparte del
     cruce de herramentales porque el umbral se puede discutir y el cruce no. */
  const justo = E.normalizeModel({ ...M, tail: 400, bends: [
    E.newBend({ feed: 200, rot: 0, angle: 20, radius: 30 }),
    E.newBend({ feed: 20 + 2 * E.trimOf(E.newBend({ angle: 20, radius: 30 })), rot: 0, angle: 20, radius: 30 }),
  ] });
  const g = E.feasibility(justo);
  ok('una recta corta pero positiva se lista como corta, no como negativa',
     g.short.includes(1) && !g.negative.includes(1),
     `short ${g.short} · negative ${g.negative}`);

  /* El doblez por encima del tope entra por la misma puerta. */
  const doblado = E.demoModel();
  doblado.bends[1].angle = 180;
  ok('un doblez de 180° también hace la pieza no fabricable',
     !E.feasibility(doblado).ok && E.feasibility(doblado).overBent[0] === 1);
}

/* ======================================================================== */
console.log('\n— PI coincidentes: dos puntos pegados inventan un doblez —');
{
  /* `ik()` normaliza P[i+1]-P[i] y solo se protegía del cero exacto. Dos PI a
     0.3 mm pasan esa guarda y dan una dirección de puro ruido: de ahí sale un
     doblez que no existe, y como se guarda el GIRO respecto de la anterior, la
     fila siguiente hereda la basura. Se ataja en la frontera, al leer. */
  const linea = pts => 'idx,x,y,z\n' +
    pts.map((p, i) => `${i},${p[0]},${p[1]},${p[2]}`).join('\n');

  const sano = E.parsePointsCsv(linea([[0, 0, 0], [100, 0, 0], [200, 30, 0], [300, 60, 0]]));
  ok('un archivo con PI separados entra como siempre',
     sano.reason === 'ok' && sano.pts.length === 4 && !sano.near.length);

  const pegado = E.parsePointsCsv(linea([[0, 0, 0], [100, 0, 0], [100.3, 0, 0], [300, 60, 0]]));
  ok('dos PI a 0.3 mm rechazan el archivo', pegado.reason === 'coincident');
  ok('y dice CUÁL punto, no solo que algo falla',
     pegado.near.length === 1 && pegado.near[0] === 2, `${pegado.near}`);
  ok('un archivo rechazado no deja puntos a medias', !pegado.pts.length);

  /* El umbral es provisional pero no puede rechazar geometría sana: entre dos
     PI de verdad hay la recta más los dos trims, decenas de milímetros. */
  const demo = E.fk(E.demoModel()).pis;
  const minDemo = demo.slice(1).reduce(
    (m, p, i) => Math.min(m, p.distanceTo(demo[i])), Infinity);
  ok('la demo está muy lejos del umbral', minDemo > 10 * E.LIMS_DEFAULT.piMin,
     `PI más juntos: ${minDemo.toFixed(1)} mm vs ${E.LIMS_DEFAULT.piMin} mm`);
}

/* ======================================================================== */
console.log('\n— escala de la nube: una columna de desviación no es una barra —');
{
  /* El agujero que quedaba abierto después de la Fase 0. Un export de
     inspección cuyas tres últimas columnas son la DESVIACIÓN pasa todas las
     guardas anteriores —tres columnas, decimales con punto, ningún par de PI
     pegado— y entra como una pieza perfecta, porque una nube de desviaciones
     de décimas de milímetro alrededor del cero es una barra rectísima y
     diminuta. Esta guarda no necesita saber el formato del archivo: compara
     contra el nominal, que el visor ya tiene cargado. */
  const nom = E.fk(E.demoModel()).pis;
  const paso = E.piStep(nom);

  ok('el nominal de la demo avanza decenas de mm por PI', paso > 20,
     `${paso.toFixed(1)} mm`);

  ok('la propia nube nominal pasa la guarda', E.csvScaleOk(nom, nom));

  /* Una pieza medida de verdad: el nominal movido unos milímetros. */
  const medida = nom.map(p => p.clone().add(new Vector3(0.4, -0.7, 0.2)));
  ok('una pieza medida real pasa la guarda', E.csvScaleOk(medida, nom));

  /* Lo que hay que cazar: la columna de desviación, ±0.5 mm sobre el cero. */
  const desv = nom.map((_, i) => new Vector3(
    Math.sin(i * 1.7) * 0.5, Math.cos(i * 2.3) * 0.5, Math.sin(i * 0.9) * 0.5));
  ok('una nube de desviaciones se rechaza', !E.csvScaleOk(desv, nom),
     `paso ${E.piStep(desv).toFixed(2)} mm vs ${paso.toFixed(1)} mm`);

  /* El mismo error con otra cara: unidades. La peor de las tres es el
     centímetro, y aun así queda a un factor 2.5 del umbral. */
  for (const [nombre, k] of [['metros', 1 / 1000], ['pulgadas', 1 / 25.4], ['centímetros', 1 / 10]]) {
    ok(`una nube en ${nombre} leída como mm se rechaza`,
       !E.csvScaleOk(nom.map(p => p.clone().multiplyScalar(k)), nom));
  }

  /* De un solo lado, a propósito: a un escaneo al que le faltan puntos
     intermedios se le funden dos tramos en uno y su paso medio SUBE. Eso no es
     un archivo malo, es una pieza medida a medias, y ya lo dice csvShort. */
  const huecos = nom.filter((_, i) => i % 2 === 0);
  ok('una pieza con puntos de menos NO se rechaza por escala',
     E.csvScaleOk(huecos, nom),
     `paso ${E.piStep(huecos).toFixed(1)} mm vs ${paso.toFixed(1)} mm`);

  /* Sin nada contra qué comparar, esta guarda no opina. */
  ok('con un nominal degenerado la guarda se calla',
     E.csvScaleOk(desv, []) && E.csvScaleOk(desv, [nom[0]]));

  /* El hueco de verdad, y el motivo de que esta guarda exista: con décimas de
     milímetro la nube de desviaciones ya la cazaba PI_MIN_MM, porque sus
     puntos caen unos encima de otros. Pero una pieza FUERA de tolerancia da
     desviaciones de varios milímetros, y esa nube pasa el guardia de PI
     pegados con holgura. Entre PI_MIN_MM y el paso nominal había una franja de
     dos órdenes de magnitud donde no miraba nadie. */
  const fuera = nom.map((_, i) => new Vector3(
    ((i % 3) - 1) * 4, i % 2 ? 3 : -3, ((i % 4) - 1.5) * 2.5));
  const minFuera = fuera.slice(1).reduce(
    (m, p, i) => Math.min(m, p.distanceTo(fuera[i])), Infinity);
  ok('una desviación de varios mm pasa el guardia de PI pegados',
     minFuera > E.LIMS_DEFAULT.piMin, `${minFuera.toFixed(1)} mm vs ${E.LIMS_DEFAULT.piMin} mm`);
  ok('y aun así se rechaza por escala', !E.csvScaleOk(fuera, nom),
     `paso ${E.piStep(fuera).toFixed(1)} mm vs ${paso.toFixed(1)} mm`);

  /* El umbral tiene que dejar sitio de sobra por arriba y por abajo. */
  ok('el umbral deja un factor 2.5 hasta el peor error de unidades real',
     E.LIMS_DEFAULT.scaleMin > 0.1 * 2 && E.LIMS_DEFAULT.scaleMin < 0.5,
     `${E.LIMS_DEFAULT.scaleMin}`);
}

/* ======================================================================== */
console.log('\n— el fixture: pedestales, apoyo y vanos —');
{
  const M = E.demoModel();
  const path = E.buildPath(M).samples;
  const ped = (o) => ({ id: 'pd1', name: 'Ped', visible: true, pad: 60, yaw: 0, ...o });

  /* --- placePath: las direcciones no son puntos ------------------------ */
  {
    /* El error que esto vigila: aplicar la matriz ENTERA a la base convierte
       `x`, `y`, `z` en puntos y la inclinación empieza a depender de dónde
       esté colocada la pieza. Una traslación pura no puede tocar la base. */
    const T2 = new Matrix4().makeTranslation(1000, -400, 250);
    const movida = E.placePath(T2, path);
    const dBase = Math.max(...movida.map((q, i) =>
      Math.max(q.x.distanceTo(path[i].x), q.y.distanceTo(path[i].y), q.z.distanceTo(path[i].z))));
    ok('una traslación no toca la base de la trayectoria', dBase < 1e-9, `máx ${dBase.toExponential(2)}`);
    const dPos = movida[5].p.distanceTo(path[5].p.clone().add(new Vector3(1000, -400, 250)));
    ok('y sí mueve la posición', dPos < 1e-9);
    ok('la longitud desarrollada no se entera', movida[7].s === path[7].s);
    /* Con una rotación, la base gira y sigue siendo unitaria. */
    const R = new Matrix4().makeRotationZ(0.7);
    const girada = E.placePath(R, path);
    ok('con una rotación la base sigue siendo unitaria',
       girada.every(q => Math.abs(q.x.length() - 1) < 1e-9));
  }

  /* --- sectionDrop: cuánto baja la barra bajo su eje -------------------- */
  {
    const sec = { width: 40, thickness: 12, chamfer: 0, endLen: 0 };
    /* de plano: `y` (el espesor) apunta a plomo, así que manda el espesor */
    const plano = { p: new Vector3(), x: new Vector3(1, 0, 0), y: new Vector3(0, 0, 1),
                    z: new Vector3(0, 1, 0), s: 0 };
    ok('de plano baja medio espesor', Math.abs(E.sectionDrop(plano, sec) - 6) < 1e-9);
    /* de canto: el ancho es el que apunta a plomo */
    const canto = { p: new Vector3(), x: new Vector3(1, 0, 0), y: new Vector3(0, 1, 0),
                    z: new Vector3(0, 0, 1), s: 0 };
    ok('de canto baja medio ancho', Math.abs(E.sectionDrop(canto, sec) - 20) < 1e-9);
    /* A 45° se reparten y queda ENTRE los dos extremos, no por encima: el
       rincón más bajo está a 45° del eje pero no apunta a plomo. */
    const c = Math.SQRT1_2;
    const sesgo = { p: new Vector3(), x: new Vector3(1, 0, 0), y: new Vector3(0, c, c),
                    z: new Vector3(0, -c, c), s: 0 };
    const d45 = E.sectionDrop(sesgo, sec);
    ok('a 45° queda entre los dos extremos', d45 > 6 && d45 < 20, `${d45.toFixed(2)} mm`);
    /* El peor giro NO es el de 45°: es atan(espesor/ancho), y ahí lo que baja
       es la media diagonal de la sección. Vale la pena dejarlo escrito, porque
       es la cota que un fixture tiene que respetar en el peor caso. */
    let peor = 0;
    for (let g = 0; g <= 360; g += 0.25) {
      const a = g * Math.PI / 180;
      const q = { p: new Vector3(), x: new Vector3(1, 0, 0),
                  y: new Vector3(0, Math.cos(a), Math.sin(a)),
                  z: new Vector3(0, -Math.sin(a), Math.cos(a)), s: 0 };
      peor = Math.max(peor, E.sectionDrop(q, sec));
    }
    const diag = Math.hypot(sec.width / 2, sec.thickness / 2);
    ok('el peor giro baja la media diagonal', Math.abs(peor - diag) < 1e-3,
       `${peor.toFixed(3)} vs ${diag.toFixed(3)} mm`);
  }

  /* --- lo que la sección sabe de sí misma ------------------------------- */
  /* Las cinco cuentas viven en engine/section.ts desde el 2026-09-17, y tres
     de ellas eran la MISMA escrita tres veces. Esto fija las que ahora son
     públicas contra el valor hecho a mano, que es lo que hará falta el día que
     entren el tubo y el redondo: la forma cambia estas cinco y nada más. */
  {
    const sec = { width: 40, thickness: 12, chamfer: 0, endLen: 0 };
    ok('el área del rectángulo es ancho por espesor',
       Math.abs(E.sectionArea(sec) - 480) < 1e-9, `${E.sectionArea(sec)} mm²`);
    const I = E.sectionI(sec);
    ok('Iz = w·t³/12, a mano', Math.abs(I.Iz - 40 * 12 ** 3 / 12) < 1e-9, `${I.Iz} mm⁴`);
    ok('Iy = t·w³/12, a mano', Math.abs(I.Iy - 12 * 40 ** 3 / 12) < 1e-9, `${I.Iy} mm⁴`);
    ok('de plano se cuelga (w/t)² veces más que de canto',
       Math.abs(I.Iy / I.Iz - (40 / 12) ** 2) < 1e-9, `${(I.Iy / I.Iz).toFixed(2)}×`);
    ok('la fibra del codo de ángulo es medio espesor',
       Math.abs(E.sectionFibre(sec, false) - 6) < 1e-9);
    ok('y la del codo de rodado, medio ancho',
       Math.abs(E.sectionFibre(sec, true) - 20) < 1e-9);
    /* `sectionHalf` contra la vertical TIENE que dar lo mismo que
       `sectionDrop`: son la misma cuenta, y ese era el motivo de juntarlas. */
    let peor = 0;
    for (let g = 0; g <= 360; g += 1) {
      const a = g * Math.PI / 180;
      const q = { p: new Vector3(), x: new Vector3(1, 0, 0),
                  y: new Vector3(0, Math.cos(a), Math.sin(a)),
                  z: new Vector3(0, -Math.sin(a), Math.cos(a)), s: 0 };
      peor = Math.max(peor, Math.abs(E.sectionHalf(q, sec, new Vector3(0, 0, 1)) - E.sectionDrop(q, sec)));
    }
    ok('sectionHalf en vertical ES sectionDrop, en las 360 posiciones',
       peor < 1e-12, `peor ${peor.toExponential(1)} mm`);
  }

  /* --- sembrar deja un fixture que ya apoya ----------------------------- */
  {
    const semilla = E.seedPedestals(path, M.section);
    ok('siembra los 7 por defecto',
       semilla.length === E.PEDESTALS_DEFAULT, `${semilla.length}`);
    const peds = semilla.map((p, i) => ({ ...p, id: `pd${i + 1}`, name: `Ped ${i + 1}` }));
    const fits = peds.map(p => E.pedestalFit(path, M.section, p));
    /* Es la propiedad que hace útil el botón: lo sembrado apoya. Si tocara
       corregir las siete filas a mano, sembrar no ahorraría nada. */
    const peorGap = Math.max(...fits.map(f => Math.abs(f.gap)));
    ok('lo sembrado apoya sin tocar nada', peorGap < 1e-9, `peor hueco ${peorGap.toExponential(2)} mm`);
    const peorTilt = Math.max(...fits.map(f => Math.abs(f.dTilt)));
    ok('y con la inclinación que la barra pide', peorTilt < 0.01, `peor Δ ${peorTilt.toExponential(2)}°`);
    ok('todos quedan debajo de la barra', fits.every(f => f.over));
    ok('ninguno se sale de la pieza',
       fits.every(f => f.s >= 0 && f.s <= E.buildPath(M).total + 1e-6));

    /* Los vanos: ninguno vacío y la suma cubre casi toda la barra. */
    const vanos = E.pedestalSpans(fits).filter(isFinite);
    ok('seis vanos entre siete pedestales', vanos.length === E.PEDESTALS_DEFAULT - 1);
    ok('ningún vano sale negativo ni cero', vanos.every(v => v > 1), `${vanos.map(v => v.toFixed(0))}`);
  }

  /* --- el hueco responde a la altura ------------------------------------ */
  {
    const s0 = E.seedPedestals(path, M.section, 1)[0];
    /* La altura EXACTA que pide la barra ahí, sin pasar por el redondeo de la
       semilla: lo que se prueba aquí es la fórmula del hueco, no lo que la
       siembra escribe en la tabla. */
    const cero = E.pedestalFit(path, M.section, ped(s0));

    /* LA LEY DEL HUECO CONTRA EL ALTO, y se prueba sobre una barra RECTA
       INCLINADA a propósito, no sobre la demo.

       El hueco se mide contra la CARA de la cuna, o sea sobre su NORMAL, y la
       normal de una cuna inclinada no es la vertical: subir el pedestal un
       milímetro no cierra un milímetro de hueco, cierra `cos(tilt)`. Eso es lo
       que hay que fijar aquí, y sobre la demo no se puede: `head` —el rumbo en
       planta de la cuna— no se guarda en el pedestal, se deduce de la barra que
       le queda encima, así que al subir el pedestal la cuna TAMBIÉN gira un
       poco y el coseno deja de salir limpio. Medido sobre los siete sembrados
       de la demo: en el pedestal tendido la pendiente sale 0.99055 contra un
       coseno de 0.99046, y en el empinado 0.61610 contra 0.53759. No es un
       error de la ley, es que ahí se está midiendo otra cosa además.

       Con la barra recta el rumbo es el mismo en todo el tramo, la cuna apoya a
       ras sobre su cara y queda solo la ley. Y la inclinación es de 30°, o sea
       coseno 0.866: si esto se hiciera con la cuna tendida, la prueba no
       distinguiría este modelo del que medía en planta. */
    {
      const secR = { width: 40, thickness: 12, chamfer: 1.2, endLen: 20 };
      const Mr = E.normalizeModel({ name: 'RAMPA', tail: 900, section: secR,
        bends: [E.newBend({ feed: 300, rot: 270, angle: 30, radius: 30 })] });
      const pr = E.buildPath(Mr).samples;
      /* El ÚLTIMO de tres: la siembra reparte del 5% al 95%, así que ese cae
         de lleno en el tramo recto de arriba. Con uno solo caía al 50%, que en
         esta pieza es el codo, y ahí la barra no lleva los 30°. */
      const sr = E.seedPedestals(pr, secR, 3)[2];
      const fr = E.pedestalFit(pr, secR, ped(sr));
      ok('en la rampa la cuna se siembra a los 30° que sube la barra',
         Math.abs(Math.abs(sr.tilt) - 30) < 0.01, `${sr.tilt}°`);
      ok('y apoyando, hueco cero', Math.abs(fr.gap) < 1e-9, `${fr.gap.toExponential(2)}`);
      const cos = Math.cos(sr.tilt * Math.PI / 180);
      const g = (d) => E.pedestalFit(pr, secR, ped({ ...sr, h: sr.h + d })).gap;
      /* Cinco milímetros MÁS de pedestal levantan la barra: el hueco se hace
         negativo, que es «el pedestal estorba». El signo importa: con el
         contrario, el aviso mandaría a subir el que ya sobra. */
      ok('cinco mm de más dan hueco −5·cos(tilt)',
         Math.abs(g(5) + 5 * cos) < 1e-9, `${g(5)} vs ${-5 * cos}`);
      ok('cinco mm de menos dan hueco +5·cos(tilt)',
         Math.abs(g(-5) - 5 * cos) < 1e-9, `${g(-5)} vs ${5 * cos}`);
      ok('y el coseno no es decorativo: esta cuna está inclinada de verdad',
         Math.abs(cos - 1) > 0.1, `cos ${cos.toFixed(4)}`);
    }

    /* Y la siembra cumple lo que promete: dos decimales, o sea medio centésimo
       de milímetro en el peor caso. Se redondea a propósito —son cotas que
       alguien lee con un flexómetro— y aquí queda dicho cuánto cuesta. */
    ok('la siembra redondea a 2 decimales y no más', Math.abs(cero.gap) < 0.005,
       `${cero.gap.toExponential(2)} mm`);
  }

  /* --- un pedestal que no sostiene nada --------------------------------- */
  {
    const s0 = E.seedPedestals(path, M.section, 1)[0];
    const lejos = E.pedestalFit(path, M.section, ped({ ...s0, y: s0.y + 500 }));
    ok('medio metro al lado: la barra no le pasa por encima', !lejos.over);
    ok('y se dice a cuánto quedó', lejos.plan > 400, `${lejos.plan.toFixed(0)} mm`);
    /* Justo en el borde de la cuna sí sostiene: el criterio es media cuna más
       medio ancho de sección, no el centro exacto. */
    const borde = E.pedestalFit(path, M.section, ped({ ...s0, y: s0.y + 25 }));
    ok('a 25 mm todavía apoya', borde.over, `${borde.plan.toFixed(1)} mm`);
  }

  /* --- el vano no depende del orden de la tabla ------------------------- */
  {
    const peds = E.seedPedestals(path, M.section, 5)
      .map((p, i) => ({ ...p, id: `pd${i + 1}`, name: `Ped ${i + 1}` }));
    const fits = peds.map(p => E.pedestalFit(path, M.section, p));
    const enOrden = E.pedestalSpans(fits);
    /* Al revés: cada pedestal tiene que conservar SU vano. Con la cuenta hecha
       fila contra fila, mover uno en la lista cambiaba una geometría que no
       se había tocado. */
    const alReves = E.pedestalSpans(fits.slice().reverse()).reverse();
    const dif = Math.max(...enOrden.map((v, i) =>
      (isFinite(v) !== isFinite(alReves[i])) ? Infinity : (isFinite(v) ? Math.abs(v - alReves[i]) : 0)));
    ok('dar la vuelta a la tabla no cambia ningún vano', dif < 1e-9, `${dif}`);
    ok('el primero A LO LARGO DE LA BARRA es el que no tiene vano',
       enOrden.filter(v => !isFinite(v)).length === 1);
  }

  /* --- LA CUNA NO SE APUNTA SOLA --------------------------------------- */
  /* Pedido por el taller el 2026-09-21: «que no se movieran para forzar que
     coincidan girando contra mi pieza». Hasta ese día la cuna no guardaba su
     rumbo: `pedestalFit()` lo leía de la barra en cada llamada, así que la
     chapa se orientaba sola y era IMPOSIBLE verla cruzada. Un fixture que
     siempre casa no sirve para entender un fixture, porque un fixture es justo
     lo que no cede. */
  {
    const sec = E.SECTION_DEFAULT;
    /* barra recta a lo largo de +x: el rumbo que pide es 0 */
    const recta = E.normalizeModel({ name: 'r', section: sec, tail: 0,
      bends: [{ feed: 1000, rot: 0, angle: 0, radius: 0, twist: 0, twistLen: 0 }] });
    const pr = E.buildPath(recta).samples;
    const base = { id: 'pd1', name: 'P', visible: true, x: 500, y: 0, h: 0, tilt: 0, pad: 60 };
    const alto = (yaw) => {
      /* a la altura que la barra pide, para que el hueco no enmascare el rumbo */
      const f0 = E.pedestalFit(pr, sec, { ...base, yaw });
      return { ...base, yaw, h: +(base.h + f0.gap).toFixed(6) };
    };
    const recto = E.pedestalFit(pr, sec, alto(0));
    ok('con la cuna alineada, la barra pisa la chapa y apoya',
       recto.over && Math.abs(recto.gap) < 1e-9 && Math.abs(recto.dYaw) < 1e-9,
       `pisa ${recto.over} hueco ${recto.gap.toExponential(1)}`);

    const cruzada = E.pedestalFit(pr, sec, alto(90));
    ok('girada 90° la cuna SE VE cruzada: 90° de Δ de rumbo',
       Math.abs(Math.abs(cruzada.dYaw) - 90) < 1e-9, `${cruzada.dYaw.toFixed(3)}°`);
    ok('  y eso es lo que antes no se podía: el rumbo sale del PEDESTAL',
       E.cradleBox({ ...base, yaw: 90 }).e[0].distanceTo(new Vector3(0, 1, 0)) < 1e-12);
    /* la chapa mide 60 de largo por 44 de ancho: cruzada 90°, la barra se sale
       por el costado 30 mm contra los 22 de media anchura */
    ok('  y el desvío lateral lo dice en milímetros, no en un booleano',
       Math.abs(cruzada.slip - 30) < 1e-9 && cruzada.slip > E.CRADLE_W / 2,
       `${cruzada.slip.toFixed(1)} mm contra ${E.CRADLE_W / 2}`);

    /* MEDIA VUELTA ES LA MISMA CHAPA. Con el envoltorio de ±180 —el normal—
       una cuna perfecta bajo una barra que va hacia −x salía con 180° de Δ. */
    const alReves = E.pedestalFit(pr, sec, alto(180));
    ok('media vuelta de cuna es la misma cuna: Δ de rumbo 0, no 180',
       Math.abs(alReves.dYaw) < 1e-9 && Math.abs(alReves.slip) < 1e-9,
       `${alReves.dYaw.toFixed(3)}°`);
    ok('wrapCradle lleva cualquier ángulo a (−90, 90]',
       [[0, 0], [180, 0], [-180, 0], [90, 90], [-90, 90], [45, 45], [-45, -45],
        [135, -45], [370, 10]].every(([a, b]) => Math.abs(E.wrapCradle(a) - b) < 1e-9));

    /* Y el Δ es una LECTURA, no una corrección: la cuna no se mueve sola. */
    const torcida = { ...alto(0), yaw: 25 };
    const f = E.pedestalFit(pr, sec, torcida);
    ok('teclear un rumbo lo deja donde se puso, no lo corrige',
       torcida.yaw === 25 && Math.abs(f.dYaw - 25) < 1e-9, `${f.dYaw.toFixed(3)}°`);
  }

  /* --- sembrar SÍ apunta, porque sembrar es proponer -------------------- */
  {
    const D = E.demoModel();
    const pd = E.buildPath(D).samples;
    const sem = E.seedPedestals(pd, D.section, 7);
    ok('el sembrado escribe el rumbo de cada cuna, no lo deja a cero',
       sem.every(q => typeof q.yaw === 'number' && isFinite(q.yaw)) &&
       sem.some(q => Math.abs(q.yaw) > 1),
       sem.map(q => q.yaw.toFixed(1)).join(' '));
    const fits = sem.map((q, i) => E.pedestalFit(pd, D.section, { id: `p${i}`, name: 'p', ...q }));
    const peorD = Math.max(...fits.map(f => Math.abs(f.dYaw)));
    const peorH = Math.max(...fits.map(f => Math.abs(f.gap)));
    /* Media centesima de grado, que es el redondeo con el que se escribe —la
       misma cifra de taller que `tilt`—. Y aqui esa centesima no cuesta nada:
       sobre media cuna son 2.6 um de desvio LATERAL, y el costado de la chapa
       no carga la barra. En `tilt` si costaba, porque ahi la centesima se paga
       en hueco y el muelle de contacto vale 6 N por micra (FIS-10a). */
    ok('  y lo apunta a la barra: los siete nacen con la cuna derecha',
       peorD <= 5e-3 + 1e-9, `peor Δ de rumbo ${peorD.toExponential(1)}°`);
    ok('  sin estropear el hueco, que es lo que el sembrado ya clavaba',
       peorH < 1e-6, `peor hueco ${peorH.toExponential(1)} mm`);
    ok('  y todos pisan su chapa', fits.every(f => f.over));
  }

  /* --- la cuna que se dibuja ES la que se mide -------------------------- */
  {
    /* `scene/layers.ts` dibuja la cuna con un Euler ZYX y la física la mide con
       `cradleBox()`. Son dos escrituras de la misma rotación, y si se separan
       nadie se entera: la chapa de la pantalla apunta a un lado y la cuenta al
       otro. Pasó —el 3D usaba `Ry(+tilt)`, que deja el eje largo de la cuna con
       el seno cambiado de signo— y con la barra tendida no se notaba.

       Aquí se comprueba la IDENTIDAD, no un caso: los tres ejes de la caja
       contra los tres ejes de la rotación que dibuja, en veinte combinaciones de
       rumbo e inclinación, incluidas las de cerca de la vertical. */
    let peor = 0;
    for (const head of [0, 37, -110, 175]) {
      for (const tilt of [0, 12, -57.5, 80, -80]) {
        const box = E.cradleBox(ped({ x: 10, y: -20, h: 100, tilt, yaw: head }));
        const m = new Matrix4().makeRotationFromEuler(
          new Euler(0, -tilt * Math.PI / 180, head * Math.PI / 180, 'ZYX'));
        [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)]
          .forEach((v, k) => { peor = Math.max(peor, v.applyMatrix4(m).distanceTo(box.e[k])); });
      }
    }
    ok('la cuna que dibuja el 3D es la misma que mide la física',
       peor < 1e-12, `peor ${peor.toExponential(2)}`);
    /* Y el eje largo de la cuna sale PARALELO a la barra cuando la cuna lleva
       la inclinación que la barra pide. Es el signo que estaba al revés, y la
       forma de verlo sin mirar la pantalla. */
    const s1 = E.seedPedestals(path, M.section, 7)[3];
    const f1 = E.pedestalFit(path, M.section, ped(s1));
    const b1 = E.cradleBox(ped(s1), f1.head);
    const q1 = E.sampleAt(path, f1.s);
    ok('  y con la inclinación que la barra pide, la cuna va a lo largo de ella',
       Math.abs(Math.abs(b1.e[0].dot(q1.x)) - 1) < 0.05,
       `cos ${b1.e[0].dot(q1.x).toFixed(4)}`);
  }

  /* --- el despegue: lo que hace comparable un Δ con una tolerancia ------ */
  {
    /* SOBRE LA RAMPA RECTA, y por el mismo motivo que la ley del hueco: `want`
       es la pendiente de la CUERDA que la cuna cubre —no la tangente de un
       punto—, así que sobre una pieza curvada cambiarle el largo a la cuna
       cambia la cuerda y con ella el Δ. Eso es lo que la medida tiene que
       decir, pero aquí lo que se fija es OTRA cosa: que un Δ dado se convierta
       en los milímetros que la barra se despega. Sobre una recta la cuerda es
       la misma para cualquier largo de cuna y queda solo el despegue. */
    const secR = { width: 40, thickness: 12, chamfer: 1.2, endLen: 20 };
    const Mr = E.normalizeModel({ name: 'RAMPA', tail: 900, section: secR,
      bends: [E.newBend({ feed: 300, rot: 270, angle: 30, radius: 30 })] });
    const pr = E.buildPath(Mr).samples;
    const s0 = E.seedPedestals(pr, secR, 3)[2];
    /* Dos grados EXACTOS sobre lo que la barra pide, sin el redondeo de la
       siembra por medio. */
    const want = E.pedestalFit(pr, secR, ped(s0)).want;
    const f = E.pedestalFit(pr, secR, ped({ ...s0, tilt: want + 2, pad: 100 }));
    ok('2° de más se convierten en despegue', Math.abs(f.dTilt - 2) < 1e-9, `${f.dTilt}`);
    ok('y el despegue es medio largo de cuna por la tangente',
       Math.abs(f.lift - 50 * Math.tan(2 * Math.PI / 180)) < 1e-9, `${f.lift.toFixed(3)} mm`);
    /* La misma inclinación en una cuna corta levanta menos: es exactamente el
       motivo de que Δ solo no se pueda juzgar contra una tolerancia. */
    const corta = E.pedestalFit(pr, secR, ped({ ...s0, tilt: want + 2, pad: 20 }));
    ok('la misma desviación en una cuna corta levanta menos', corta.lift < f.lift / 4);
    /* Y el despegue no tiene signo: una cuña de aire por delante o por detrás
       despega lo mismo. El signo lo lleva Δ, que es el que dice hacia dónde. */
    const menos = E.pedestalFit(pr, secR, ped({ ...s0, tilt: want - 2, pad: 100 }));
    ok('despegar hacia el otro lado despega igual',
       Math.abs(menos.lift - f.lift) < 1e-9 && menos.dTilt < 0);

    /* Y LO QUE Δ MIDE SOBRE UNA PIEZA CURVADA, que es donde se usa: la cuna es
       una chapa recta y la barra no, así que una cuna LARGA sobre un codo no
       puede casar con los dos extremos de lo que cubre. El Δ que sale de ahí no
       es un defecto de la cuenta: es la cuna mordiendo por una punta, y es lo
       que la columna tiene que enseñar. Se comprueba que crece con el largo. */
    const curvo = E.seedPedestals(path, M.section, 7)[3];
    const dCorta = E.pedestalFit(path, M.section, ped({ ...curvo, pad: 20 })).want;
    const dLarga = E.pedestalFit(path, M.section, ped({ ...curvo, pad: 200 })).want;
    ok('en un codo, alargar la cuna cambia la recta que la barra pide',
       Math.abs(dLarga - dCorta) > 1, `${dCorta.toFixed(2)}° a 20 mm · ${dLarga.toFixed(2)}° a 200 mm`);
  }

  /* --- casos degenerados: la guarda no puede reventar ------------------- */
  {
    ok('sin trayectoria no hay ajuste', E.pedestalFit([], M.section, ped({ x: 0, y: 0, h: 0 })) === null);
    ok('sin trayectoria no se siembra nada', E.seedPedestals([], M.section).length === 0);
    ok('sembrar cero pedestales devuelve la lista vacía', E.seedPedestals(path, M.section, 0).length === 0);
    ok('sembrar uno lo pone a media barra', E.seedPedestals(path, M.section, 1).length === 1);
    ok('los vanos de una lista vacía son una lista vacía', E.pedestalSpans([]).length === 0);
  }

  /* --- ida y vuelta por el documento ------------------------------------ */
  {
    const fixture = E.seedPedestals(path, M.section, 3)
      .map((p, i) => ({ ...p, id: `pd${i + 1}`, name: `Apoyo ${i + 1}` }));
    fixture[1].visible = false;
    const doc = E.toDoc(M, null, null, null, [], [], null, 'start', { fixture });
    const back = E.fromDoc(JSON.parse(JSON.stringify(doc)));
    ok('el fixture viaja en el JSON', back.fixture.length === 3, `${back.fixture.length}`);
    ok('con sus nombres', back.fixture[2].name === 'Apoyo 3', back.fixture[2].name);
    ok('y con la casilla de visible', back.fixture[1].visible === false);
    const peor = Math.max(...back.fixture.map((p, i) =>
      Math.max(Math.abs(p.x - fixture[i].x), Math.abs(p.y - fixture[i].y),
               Math.abs(p.h - fixture[i].h), Math.abs(p.tilt - fixture[i].tilt),
               Math.abs(p.pad - fixture[i].pad))));
    ok('sin perder un decimal', peor < 1e-9, `error máx ${peor}`);
    /* El id NO se guarda: se reasigna al abrir, igual que en las cotas. */
    ok('el id se reasigna al abrir', back.fixture.map(p => p.id).join() === 'pd1,pd2,pd3');
    ok('un archivo sin fixture abre con la lista vacía',
       E.fromDoc(JSON.parse(JSON.stringify({ ...doc, fixture: undefined }))).fixture.length === 0);
  }
}

/* ======================================================================== */
console.log('\n— colocación absoluta, marcos de cotas y de puntos —');
{
  const M4eq = (a, b) => a.elements.every((x, i) => Math.abs(x - b.elements[i]) < 1e-9);
  loadModel(E.demoModel());
  const nPi = E.fk(ST.model).pis.length;
  ST.place.pivot = nPi - 1;
  setPlaceAbs('x', 0); setPlaceAbs('y', 0); setPlaceAbs('z', 0);
  ok('setPlaceAbs con pivote PE a (0,0,0) deja el pivote en el 0 del taller',
     pivotWorld().length() < 1e-9, pivotWorld().toArray().join(','));
  setPlaceAbs('x', 123.5);
  ok('y teclear X=123.5 lo lleva ahí', Math.abs(pivotWorld().x - 123.5) < 1e-9);
  /* repivot: la matriz no cambia */
  ST.place = { ...E.PLACE_DEFAULT, pivot: 0, rz: 30, rx: -10, x: 100 };
  const W0 = placeMatrix();
  repivot(3);
  ok('repivot con giro no cambia la matriz de colocación', M4eq(W0, placeMatrix()) && ST.place.pivot === 3);
  repivot(99);
  ok('repivot topa el índice y sigue sin mover la pieza', ST.place.pivot === nPi - 1 && M4eq(W0, placeMatrix()));
  ST.place = { ...E.PLACE_DEFAULT, pivot: 0, x: 40, y: 5, z: -2 };
  repivot(2);
  ok('sin giro repivot deja x/y/z exactamente iguales',
     ST.place.x === 40 && ST.place.y === 5 && ST.place.z === -2 && ST.place.pivot === 2);

  /* formato del documento */
  loadModel(E.demoModel());
  ok('documento nuevo: colocación, cotas y puntos en «world»',
     ST.marksFrame === 'world' && ST.ptsFrame === 'world' && ST.placeFrame === 'world');
  H.initHistory();
  const d = H.currentDoc();
  ok('toDoc siempre escribe placeFrame, marksFrame y ptsFrame (y el esquema sigue en 2.6)',
     d.placeFrame === 'world' && d.marksFrame === 'world' && d.ptsFrame === 'world' && d.schema === 'barcomp/2.6', d.schema);
  const viejo = JSON.parse(JSON.stringify(d)); delete viejo.marksFrame; delete viejo.ptsFrame; delete viejo.placeFrame;
  viejo.marks = [{ name: 'a', color: '#ff0000', visible: true, x: 1, y: 2, z: 3 }];
  viejo.place = { ...E.PLACE_DEFAULT, rz: 20, x: 30 };
  const ld = E.fromDoc(viejo);
  ok('un JSON sin marksFrame trae las cotas en «piece» (viejo) y los puntos en «world»',
     ld.marksFrame === 'piece' && ld.ptsFrame === 'world' && ld.placeFrame === 'world');
  H.applyDoc(ld);
  const Wv = placeMatrixS(), qv = new Vector3(1, 2, 3).applyMatrix4(Wv);
  ok('applyDoc pasa las cotas viejas al taller, donde se veían (placeMatrix·q)',
     ST.marksFrame === 'world' && ST.marks.length === 1
     && new Vector3(ST.marks[0].x, ST.marks[0].y, ST.marks[0].z).distanceTo(qv) < 1e-5);
  H.initHistory();
  ST.marksFrame = 'base'; ST.ptsFrame = 'base'; ST.placeFrame = 'base';
  ok('el cambio de marco apila un paso y deshacer lo devuelve',
     H.commit() === true && H.undo() && ST.marksFrame === 'world' && ST.ptsFrame === 'world' && ST.placeFrame === 'world');
  ST.place = { ...E.PLACE_DEFAULT };

  /* EL CERO: colocación por defecto = ZERO_ROT, con el ancho horizontal y el
     espesor arriba. Todo lo demás cuelga de esa matriz. */
  loadModel(E.demoModel());
  ST.place = { ...E.PLACE_DEFAULT };
  ok('place por defecto: la matriz es ZERO_ROT', M4eq(placeMatrix(), E.ZERO_ROT));
  ok('  y P0 sigue en el 0 del taller', shownPis()[0].length() < 1e-9);
  ST.place = { ...E.PLACE_DEFAULT, pivot: 3 };
  ok('  con otro pivote y sin giro la matriz sigue siendo ZERO_ROT', M4eq(placeMatrix(), E.ZERO_ROT));
  ST.place = { ...E.PLACE_DEFAULT, pivot: 0, rz: 30, rx: -10, x: 100 };
  repivot(3);
  setPlaceAbs('x', 77); setPlaceAbs('y', -12); setPlaceAbs('z', 40);
  ok('con giro y pivote en un PI, setPlaceAbs + pivotWorld son exactos',
     pivotWorld().distanceTo(new Vector3(77, -12, 40)) < 1e-9, pivotWorld().toArray().join(','));
  const Wg = placeMatrix();
  repivot(5);
  ok('  y repivot con giro deja la matriz idéntica', M4eq(Wg, placeMatrix()) && ST.place.pivot === 5);
  ST.place = { ...E.PLACE_DEFAULT, pivot: 5 };
  ok('placereset (todo a cero, mismo pivote) vuelve a ZERO_ROT', M4eq(placeMatrix(), E.ZERO_ROT));
  ST.place = { ...E.PLACE_DEFAULT };

  /* cotas: en world no siguen la colocación, en piece sí */
  loadModel(E.demoModel());
  ST.sel = 1;
  const distTo = (P, mk) => Math.min(...P.map(q => q.distanceTo(new Vector3(mk.x, mk.y, mk.z))));
  ST.marksFrame = 'world';
  const q = shownPis()[2].clone();
  const mw = addMark(q.x, q.y, q.z);
  ok('world: la cota nace sobre shownPis()[k] a distancia 0', distTo(marksPis(), mw) < 1e-9);
  ST.place.rz = 25; ST.place.x = 80;
  ok('world: al mover la colocación la cota no se mueve y su distancia es > 0',
     mw.x === q.x && distTo(marksPis(), mw) > 1);
  ST.marks = []; ST.place = { ...E.PLACE_DEFAULT };

  /* LA BASE GIRADA: el mismo 0, ejes girados por los ángulos de la colocación */
  ST.placeFrame = 'base'; ST.marksFrame = 'base';
  setPlaceAngle('rz', 30); setPlaceAngle('rx', 10);
  setPlaceIn('x', 100); setPlaceIn('y', 200); setPlaceIn('z', 0);
  const Rb = E.placeRot(ST.place);
  ok('base: X/Y/Z de la colocación se leen en la base y el pivote está en R·b',
     pivotShown().distanceTo(new Vector3(100, 200, 0)) < 1e-9
     && pivotWorld().distanceTo(new Vector3(100, 200, 0).applyMatrix4(Rb)) < 1e-9);
  const qb = marksPis()[2].clone();
  const mb = addMark(qb.x, qb.y, qb.z);
  ok('base: la cota nace sobre la barra (distancia 0)', distTo(marksPis(), mb) < 1e-9);
  setPlaceAngle('ry', 15);
  ok('base: girar un ángulo conserva la X/Y/Z de base del pivote', pivotShown().distanceTo(new Vector3(100, 200, 0)) < 1e-9);
  ok('  y la cota gira con la barra (la distancia sigue en 0)', distTo(marksPis(), mb) < 1e-9);
  const wAntes = pivotWorld().clone();
  setPlaceIn('x', 150);
  /* toFixed(9) al guardar el desplazamiento: el error es de redondeo, ~1e-9 */
  const mov = pivotWorld().sub(wAntes), esperado = new Vector3(50, 0, 0).applyMatrix4(frameMatrix('base'));
  ok('base: subir X mueve la barra a lo largo del X GIRADO', mov.distanceTo(esperado) < 1e-6, mov.distanceTo(esperado));
  ok('el origen de la base es el 0 del taller', new Vector3().applyMatrix4(frameMatrix('base')).length() < 1e-12);
  ST.placeFrame = 'world';
  const wFijo = pivotWorld().clone();
  setPlaceAngle('rz', 50);
  ok('world: girar no mueve el pivote (gira en su sitio)', pivotWorld().distanceTo(wFijo) < 1e-9);
  ST.place = { ...E.PLACE_DEFAULT }; ST.marks = []; ST.marksFrame = 'world';

  /* puntos de medición */
  ptUI.vid = ''; ptUI.sig = ''; ptUI.edits = []; ptUI.meas = []; ptUI.align = 'pivot'; ptUI.dof = 'all';
  const run = () => {
    ptUI.sig = ''; ptUI.meas = [];
    const nom = ptResult().rows[3].nom;
    setPtMeas(3, 0, nom[0] + 4); setPtMeas(3, 1, nom[1]); setPtMeas(3, 2, nom[2]);
    return ptResult();
  };
  ST.ptsFrame = 'world';
  const T = [120, -35, 60];
  const poner = () => { ptUI.sig = ''; ptUI.meas = []; ptResult(); ptUI.meas[3] = T.slice(); return ptResult(); };
  /* la escena dibuja el punto en W · Ms · marco: tiene que ser lo tecleado, como una cota */
  const enEscena = (R) => new Vector3(...R.rows[3].meas).applyMatrix4(ptSceneMatrix()).applyMatrix4(placeMatrix());
  const dT = (R) => enEscena(R).distanceTo(new Vector3(...T));
  ok('ptsFrame «world»: con colocación identidad el punto en escena es lo tecleado', dT(poner()) < 1e-6, dT(poner()));
  ST.place.rz = 30; ST.place.x = 50;
  ok('y sigue fijo tras cambiar la colocación', dT(poner()) < 1e-6, dT(poner()));
  repivot(2);
  ok('y tras cambiar el pivote', dT(poner()) < 1e-6, dT(poner()));
  ST.ptsFrame = 'base';
  const Fb = frameMatrix('base');
  const enBase = (R) => enEscena(R).distanceTo(new Vector3(...T).applyMatrix4(Fb));
  ok('ptsFrame «base»: el punto tecleado está en el taller en R·t (mismo 0, ejes girados)', enBase(poner()) < 1e-6, enBase(poner()));
  /* la edición Δ se teclea en los ejes de la base: +X de base mueve el PI por el X girado */
  ptUI.sig = ''; ptUI.meas = []; ptResult();
  const n0 = new Vector3(...ptResult().rows[3].target).applyMatrix4(ptSceneMatrix()).applyMatrix4(placeMatrixS());
  setPtEditTyped(3, 0, 7);
  const n1 = new Vector3(...ptResult().rows[3].target).applyMatrix4(ptSceneMatrix()).applyMatrix4(placeMatrixS());
  ok('Δ en base: +7 en el eje x interno de la base mueve el objetivo 7 mm por ese eje girado',
     n1.sub(n0).distanceTo(new Vector3(7, 0, 0).applyMatrix4(Fb)) < 1e-6);
  ok('  y se relee igual', Math.abs(ptEditTyped(ptUI.edits[3])[0] - 7) < 1e-9 && Math.abs(ptEditTyped(ptUI.edits[3])[1]) < 1e-9);
  ST.ptsFrame = 'world'; ST.place = { ...E.PLACE_DEFAULT };
  ptUI.sig = ''; ptUI.meas = []; ptUI.edits = [];

  /* la posición absoluta del pivote sobrevive a editar el diseño */
  loadModel(E.demoModel());
  ST.place.pivot = E.fk(ST.model).pis.length - 1;
  trackPivot();
  setPlaceAbs('x', 500);
  ST.variants[0].base.bends[1].feed += 25; syncModel();
  ok('pivote en PE, X absoluta 500: editar un avance deja el pivote en 500',
     Math.abs(pivotWorld().x - 500) < 1e-9, pivotWorld().x);
  ST.variants[0].base.bends[0].angle += 4; syncModel();
  ok('y un ángulo también', Math.abs(pivotWorld().x - 500) < 1e-9, pivotWorld().x);
}

/* ======================================================================== */
console.log('\n— deshacer y rehacer: la pila de documentos —');
{
  /* `history.ts` no toca el DOM: guarda DOCUMENTOS serializados y los vuelve a
     cargar por el mismo camino que abrir un archivo. Eso lo hace probable sin
     navegador, y hacía falta: es donde van a vivir los datos reales y hasta
     ahora solo lo cubría el banco de Edge, que corre entero o no corre. */
  const ang = () => ST.variants[0].base.bends[0].angle;
  const mueve = (d) => { ST.variants[0].base.bends[0].angle += d; syncModel(); };

  loadModel(E.demoModel());
  H.initHistory();
  ok('recién cargado no hay nada que deshacer', !H.canUndo() && H.undoDepth() === 0);
  ok('ni nada que rehacer', !H.canRedo() && H.redoDepth() === 0);
  ok('deshacer sin dónde volver no revienta, devuelve false', H.undo() === false);
  ok('rehacer tampoco', H.redo() === false);

  /* --- mirar no gasta un paso ------------------------------------------- */
  ok('commit() sin haber tocado nada no apila', H.commit() === false);
  ST.sel = 3; ST.mode = 'comp'; ST.tab = 'comp'; ST.drawer = 'file'; ST.solo = true;
  ST.theme = 'dark'; ST.datum = 'best'; ST.view.exag = 40; ST.layers.fix.on = true;
  setLang('de');
  ok('la vista, el modo, el tema y el idioma NO gastan un paso de deshacer',
     H.commit() === false);
  /* Es la lista de «QUÉ NO se deshace» de la cabecera de history.ts, y estaba
     escrita pero sin vigilar. Si alguien mete una de estas en toDoc(), el
     primer Ctrl+Z se gasta en volver de pantalla en vez de deshacer. */
  setLang('es'); ST.mode = 'model'; ST.tab = 'model'; ST.solo = false; ST.drawer = null;

  /* --- un cambio de verdad ---------------------------------------------- */
  const a0 = ang();
  mueve(3);
  ok('un cambio del modelo sí apila', H.commit() === true);
  ok('y se puede deshacer', H.canUndo() && H.undoDepth() === 1);
  ok('el mismo cambio otra vez no apila dos veces', H.commit() === false);

  /* --- ida y vuelta exacta: snapshot(restore(s)) === s ------------------- */
  ok('deshacer devuelve el ángulo de antes', H.undo() && Math.abs(ang() - a0) < 1e-12,
     `${ang()} vs ${a0}`);
  /* LA propiedad que sostiene todo lo demás: si restaurar produjera un
     documento aunque fuera un decimal distinto, este commit() apilaría y la
     pila se llenaría sola de estados que nadie pidió. */
  ok('el estado restaurado serializa IGUAL que el guardado', H.commit() === false);
  ok('rehacer vuelve a llevar el ángulo', H.redo() && Math.abs(ang() - (a0 + 3)) < 1e-12);
  ok('y el rehecho también serializa igual', H.commit() === false);

  /* --- una acción nueva corta la rama de rehacer ------------------------- */
  H.undo();
  ok('tras deshacer hay algo que rehacer', H.canRedo());
  mueve(7); H.commit();
  ok('una acción nueva corta la rama de rehacer', !H.canRedo() && H.redoDepth() === 0);

  /* --- lo que viaja en el documento sobrevive al deshacer ---------------- */
  {
    const antesM = ST.marks.length, antesF = ST.fixture.length;
    addMark(10, 20, 30, 'apoyo A');
    addPedestal({ x: 100, y: 0, h: 240, tilt: 1.5, pad: 80 });
    H.commit();
    ok('una cota y un pedestal apilan un paso',
       ST.marks.length === antesM + 1 && ST.fixture.length === antesF + 1);
    H.undo();
    ok('deshacer se lleva la cota', ST.marks.length === antesM);
    ok('y el pedestal', ST.fixture.length === antesF);
    H.redo();
    ok('rehacer devuelve la cota con su nombre',
       ST.marks.length === antesM + 1 && ST.marks[antesM].name === 'apoyo A');
    ok('y el pedestal con sus cinco cifras',
       ST.fixture.length === antesF + 1 && ST.fixture[antesF].h === 240
       && ST.fixture[antesF].tilt === 1.5 && ST.fixture[antesF].pad === 80);
    ok('la ida y vuelta del fixture no ensucia la pila', H.commit() === false);
  }

  /* --- el ajuste manual todo a cero ES «sin ajuste» ---------------------- */
  {
    /* Pintar la pestaña de compensación rellena `tweak` de ceros. Sin la
       canonización, mirarla apilaba un paso que luego se comía el primer
       Ctrl+Z: se deshacía «haber mirado». */
    syncTweak(ST.model.bends.length);
    ok('rellenar el ajuste de ceros no apila nada', H.commit() === false);
    ST.tweak[0].angle = 0.4;
    ok('un ajuste de verdad sí apila', H.commit() === true);
    ST.tweak[0].angle = 0;
    ok('y volverlo a cero también, porque es otro estado', H.commit() === true);
  }

  /* --- el tope de 50 pasos ---------------------------------------------- */
  {
    loadModel(E.demoModel());
    H.initHistory();
    for (let i = 0; i < 60; i++) { mueve(0.1); H.commit(); }
    ok('la pila se corta en 50 pasos', H.undoDepth() === 50, `${H.undoDepth()}`);
    /* Y se cae por el FONDO, no por arriba: los 50 que quedan tienen que ser
       los últimos. Deshacerlos todos deja el ángulo 50 décimas por debajo del
       final, no en el de partida. */
    const fin = ang();
    let n = 0;
    while (H.undo()) n++;
    ok('se deshacen los 50 y ni uno más', n === 50, `${n}`);
    ok('los que se cayeron son los VIEJOS', Math.abs(ang() - (fin - 5)) < 1e-9,
       `${ang().toFixed(3)} vs ${(fin - 5).toFixed(3)}`);
    ok('y al fondo ya no se puede deshacer', !H.canUndo());
  }


  /* --- los contadores que lee el panel ----------------------------------- */
  {
    /* El panel ya no importa `app/history.ts` —eso invertía las capas: los
       paneles están por debajo de app/— y lee `ST.hist`. El riesgo del cambio
       es una llamada a sync() olvidada: el botón se quedaría con el número de
       antes y diría que no hay nada que deshacer cuando sí lo hay. */
    const cuadra = () => ST.hist.undo === H.undoDepth() && ST.hist.redo === H.redoDepth();
    loadModel(E.demoModel());
    H.initHistory();
    ok('al arrancar la pila, los contadores del panel están a cero',
       cuadra() && ST.hist.undo === 0 && ST.hist.redo === 0);
    mueve(1); H.commit();
    ok('apilar los actualiza', cuadra() && ST.hist.undo === 1);
    mueve(1); H.commit();
    mueve(1); H.commit();
    ok('y siguen cuadrando con tres pasos', cuadra() && ST.hist.undo === 3);
    H.undo();
    ok('deshacer los actualiza', cuadra() && ST.hist.undo === 2 && ST.hist.redo === 1);
    H.redo();
    ok('rehacer también', cuadra() && ST.hist.undo === 3 && ST.hist.redo === 0);
    H.undo(); mueve(9); H.commit();
    ok('cortar la rama de rehacer también', cuadra() && ST.hist.redo === 0);
    /* Y un commit() que no apila nada no puede moverlos. */
    const antes = { ...ST.hist };
    H.commit();
    ok('un commit que no apila no los toca',
       ST.hist.undo === antes.undo && ST.hist.redo === antes.redo);
    /* Lo que NO puede pasar: que los contadores entren en el documento. Si
       entraran, deshacer restauraría un contador y la pila se perseguiría la
       cola. */
    ST.hist.undo = 999;
    ok('los contadores NO viajan en el documento', H.commit() === false);
  }

  /* --- el aviso de cambios sin guardar ----------------------------------- */
  {
    loadModel(E.demoModel());
    H.initHistory();
    H.markSaved();
    ok('recién guardado no hay nada que perder', !H.isDirty());
    ST.sel = 5; ST.theme = 'light';
    ok('mirar la pieza no la ensucia', !H.isDirty());
    mueve(1);
    ok('tocar el modelo sí', H.isDirty());
    mueve(-1);
    /* Vuelve al MISMO documento, así que deja de estar sucio: la comparación es
       por contenido y no por «se tocó algo». Deshacer a mano hasta el estado
       guardado tiene que apagar el aviso. */
    ok('deshacer el cambio a mano apaga el aviso', !H.isDirty());
    mueve(2);
    H.markSaved();
    ok('guardar otra vez mueve la marca', !H.isDirty());
  }
}

/* ======================================================================== */
console.log('\n— el resorte: cuándo se puede creer la tendencia (M4) —');
{
  /* El aviso de «el resorte depende del ángulo» disparaba con |r| > 0.6 y tres
     muestras. Con tres puntos, una muestra de PURO RUIDO cruza ese umbral cerca
     de una de cada tres veces: el aviso salta sin motivo y quien lo ve deja de
     hacerle caso. Tres puertas, y cada una tapa una forma distinta de anunciar
     una dependencia que no existe. */
  const b = (a) => ({ feed: 100, rot: 0, angle: a, radius: 30, twist: 0, twistLen: 0 });
  /* Una pieza: los ángulos comandados, y los medidos con el resorte que se le
     pida. `sb` puede ser una constante o una función del ángulo. */
  const pieza = (angs, sb) => ({
    cmd: angs.map(b),
    meas: angs.map(a => b(a * (1 - (typeof sb === 'function' ? sb(a) : sb) / 100))),
  });
  const fit = (angs, sb) => E.springback([pieza(angs, sb)], angs.map(() => 'W')).W;

  ok('las tres puertas tienen nombre y no son números sueltos',
     E.SB_MIN_N === 5 && E.SB_MIN_SPAN_DEG === 10 && E.SB_MIN_PER_SIDE === 2,
     `n≥${E.SB_MIN_N}, ${E.SB_MIN_SPAN_DEG}°, ${E.SB_MIN_PER_SIDE}/lado`);

  /* --- puerta 1: bastantes piezas --------------------------------------- */
  {
    const f = fit([20, 40, 60], 1.5);
    ok('con tres muestras la tendencia no se puede creer', f.trend === 'few', f.trend);
    /* Y la mediana SÍ vale: son dos preguntas distintas y la puerta es solo de
       la segunda. Estimar el resorte con lo que haya está bien; afirmar que
       depende del ángulo, no. */
    ok('pero la mediana del resorte sigue valiendo',
       Math.abs(f.stat.med - 1.5) < 1e-9 && f.stat.n === 3, `${f.stat.med}`);
  }

  /* --- puerta 2: los ángulos tienen que separarse ------------------------ */
  {
    const f = fit([30, 30, 30, 30, 30, 30], 1.5);
    ok('seis piezas al MISMO ángulo tampoco dan tendencia', f.trend === 'flat', f.trend);
    const casi = fit([30, 31, 32, 33, 34, 35], 1.5);
    ok('ni seis repartidas en cinco grados', casi.trend === 'flat',
       `${casi.trend}`);
    const justo = fit([30, 31, 32, 43, 44, 45], 1.5);
    ok('quince grados de separación sí bastan', justo.trend === 'ok', justo.trend);
  }

  /* --- puerta 3: el punto de palanca ------------------------------------ */
  {
    /* Cuatro piezas a 30° y una a 60° cumplen n≥5 y separación≥10, y sin
       embargo la recta la decide esa única pieza. Si esa pieza salió mal, el
       programa anuncia una dependencia que no existe. */
    const palanca = fit([30, 30, 30, 30, 60], 1.5);
    ok('cuatro juntas y una lejos NO dan tendencia', palanca.trend === 'flat',
       palanca.trend);
    const dos = fit([30, 30, 30, 60, 60], 1.5);
    ok('con dos a cada lado ya se puede', dos.trend === 'ok', dos.trend);
  }

  /* --- lo que la puerta deja pasar tiene que seguir funcionando ---------- */
  {
    /* Una dependencia de verdad: el resorte sube medio punto por cada diez
       grados. Con muestra suficiente, se ve. */
    const f = fit([20, 25, 30, 50, 55, 60], a => 1 + 0.05 * a);
    ok('una dependencia real se detecta', f.trend === 'ok' && Math.abs(f.r) > .9,
       `r=${f.r.toFixed(3)}`);
    ok('y la pendiente sale en %/° con el valor bueno',
       Math.abs(f.slope - 0.05) < 1e-6, `${f.slope.toFixed(4)} %/°`);
    /* Un resorte constante bien medido NO puede dar tendencia por mucha
       muestra que haya: es el falso positivo que el aviso tiene que evitar. */
    const plano = fit([20, 25, 30, 50, 55, 60], 1.5);
    ok('un resorte constante no inventa una tendencia',
       plano.trend === 'ok' && Math.abs(plano.r) < 1e-6, `r=${plano.r}`);
  }

  /* --- sin muestra no hay nada que decir --------------------------------- */
  {
    const vacio = E.springback([], []);
    ok('sin piezas medidas, las dos orientaciones vienen vacías',
       vacio.W.stat.n === 0 && vacio.T.stat.n === 0);
    ok('y la tendencia dice que faltan piezas, no que no la haya',
       vacio.W.trend === 'few' && vacio.T.trend === 'few');
    /* Los dobleces casi rectos se descartan antes de todo esto: ahí la
       división amplifica el ruido hasta inventar un resorte. */
    const rectos = fit([0.5, 0.2, 0.9], 1.5);
    ok('los dobleces por debajo de 1° no entran en la muestra', rectos.stat.n === 0);
  }
}

/* ======================================================================== */
console.log('\n— candado de convención (fixture congelado) —');
{
  /* El sentido de giro no vive en los datos, vive en dos constantes. Cambiar
     una voltea la pieza entera sin romper ninguna otra prueba. Este bloque
     compara contra PI escritos en disco: si el motor deja de producir la forma
     que produce hoy, falla aquí y no en la máquina.
     Ver test/fixtures/README.md antes de regenerar el archivo. */
  const FX = JSON.parse(readFileSync(new URL('./test/fixtures/demo-2.6.json', import.meta.url), 'utf8'));

  ok('el fixture es del esquema vigente', FX.schema === E.SCHEMA, `${FX.schema}`);
  ok('ANG_DIR no ha cambiado', E.ANG_DIR === FX.ANG_DIR, `${E.ANG_DIR}`);
  ok('ROT_DIR no ha cambiado', E.ROT_DIR === FX.ROT_DIR, `${E.ROT_DIR}`);

  /* Los dobleces del demo son la ENTRADA: si cambian, el fixture ya no compara
     lo mismo y hay que regenerarlo a propósito. */
  const dm = E.demoModel();
  const mismosBends = dm.bends.length === FX.bends.length && dm.bends.every((b, i) => {
    const f = FX.bends[i];
    return b.feed === f.feed && b.rot === f.rot && b.angle === f.angle && b.radius === f.radius;
  });
  ok('demoModel() sigue siendo el mismo modelo', mismosBends && dm.tail === FX.tail);

  /* Y esta es la comprobación que importa: las COORDENADAS. */
  const pis = E.fk(dm).pis;
  let ePi = 0;
  ok('fk() devuelve tantos PI como el fixture', pis.length === FX.pis.length,
     `${pis.length} vs ${FX.pis.length}`);
  pis.forEach((p, i) => {
    const f = FX.pis[i];
    if (f) ePi = Math.max(ePi, Math.abs(p.x - f[0]), Math.abs(p.y - f[1]), Math.abs(p.z - f[2]));
  });
  ok('los PI son los congelados: la pieza NO se ha volteado', ePi < 1e-6,
     `error máx ${ePi.toExponential(2)} mm`);

  let acc = 0;
  const ejes = dm.bends.map(b => +(acc += b.rot).toFixed(6));
  ok('los ejes absolutos son los congelados',
     ejes.every((a, i) => Math.abs(a - FX.ejesAbsolutos[i]) < 1e-9), `${ejes.join(',')}`);
}

/* ======================================================================== */
console.log('\n— las formas de la sección: tubo y redondo contra la fórmula de manual —');
{
  const PI = Math.PI;
  /* RECTANGULAR HUECA. Lo de fuera menos lo de dentro, y el interior de un
     40×12 con 2 de pared es 36×8. Se comprueba contra la resta hecha aparte,
     no contra la misma expresión escrita dos veces. */
  {
    const t = E.normSection({ kind: 'rect', width: 40, thickness: 12, wall: 2, chamfer: 0, endLen: 0 });
    ok('el tubo rectangular sanea sus medidas', t.kind === 'rect' && t.wall === 2);
    ok('área = 40·12 − 36·8', Math.abs(E.sectionArea(t) - (480 - 288)) < 1e-9,
       `${E.sectionArea(t)} mm²`);
    const I = E.sectionI(t);
    ok('Iz = (40·12³ − 36·8³)/12', Math.abs(I.Iz - (40 * 1728 - 36 * 512) / 12) < 1e-9, `${I.Iz} mm⁴`);
    ok('Iy = (12·40³ − 8·36³)/12', Math.abs(I.Iy - (12 * 64000 - 8 * 46656) / 12) < 1e-9, `${I.Iy} mm⁴`);
    /* Lo que de verdad importa del hueco, dicho como lo diría el taller: quita
       mucho peso y poca rigidez, que es para lo que sirve un tubo. */
    const m = E.normSection({ kind: 'rect', width: 40, thickness: 12, chamfer: 0, endLen: 0 });
    const pesa = E.sectionArea(t) / E.sectionArea(m);
    const resiste = E.sectionI(t).Iz / E.sectionI(m).Iz;
    ok('el tubo pesa mucho menos de lo que resiste menos', resiste > pesa,
       `pesa ${(pesa * 100).toFixed(1)} % y resiste ${(resiste * 100).toFixed(1)} %`);
  }
  /* REDONDA MACIZA: A = πD²/4, I = πD⁴/64, y las dos inercias iguales. */
  {
    const r = E.normSection({ kind: 'round', width: 30, chamfer: 0, endLen: 0 });
    /* El espesor guardado no lo mira ninguna de las seis cuentas, y se conserva
       para que pasar a redonda y volver no pierda la medida que había. */
    const ida = E.normSection({ kind: 'round', width: 30, thickness: 12, chamfer: 0, endLen: 0 });
    const vuelta = E.normSection({ ...ida, kind: 'rect' });
    ok('pasar a redonda y volver no pierde el espesor',
       vuelta.thickness === 12 && vuelta.width === 30, JSON.stringify(vuelta));
    ok('área = πD²/4', Math.abs(E.sectionArea(r) - PI * 900 / 4) < 1e-9, `${E.sectionArea(r).toFixed(2)} mm²`);
    const I = E.sectionI(r);
    ok('I = πD⁴/64', Math.abs(I.Iz - PI * 30 ** 4 / 64) < 1e-9, `${I.Iz.toFixed(1)} mm⁴`);
    ok('y las dos inercias son la misma: no hay «de plano» ni «de canto»', I.Iz === I.Iy);
    ok('la fibra es el radio, se doble contra lo que se doble',
       E.sectionFibre(r, false) === 15 && E.sectionFibre(r, true) === 15);
  }
  /* TUBO REDONDO: A = π(D²−d²)/4, I = π(D⁴−d⁴)/64 con d = D − 2e. */
  {
    const t = E.normSection({ kind: 'round', width: 30, wall: 2, chamfer: 0, endLen: 0 });
    ok('área = π(30²−26²)/4', Math.abs(E.sectionArea(t) - PI * (900 - 676) / 4) < 1e-9,
       `${E.sectionArea(t).toFixed(2)} mm²`);
    ok('I = π(30⁴−26⁴)/64', Math.abs(E.sectionI(t).Iz - PI * (810000 - 456976) / 64) < 1e-9,
       `${E.sectionI(t).Iz.toFixed(1)} mm⁴`);
  }
  /* LO QUE EL CONTACTO VE, que es el motivo de que el hueco salga tan barato:
     la función soporte mira el perfil EXTERIOR y nada más. */
  {
    const m = E.normSection({ kind: 'round', width: 30, chamfer: 0, endLen: 0 });
    const t = E.normSection({ kind: 'round', width: 30, wall: 2, chamfer: 0, endLen: 0 });
    let peor = 0, minR = Infinity, maxR = 0;
    for (let g = 0; g <= 360; g += 1) {
      const a = g * Math.PI / 180;
      const q = { p: new Vector3(), x: new Vector3(1, 0, 0),
                  y: new Vector3(0, Math.cos(a), Math.sin(a)),
                  z: new Vector3(0, -Math.sin(a), Math.cos(a)), s: 0 };
      peor = Math.max(peor, Math.abs(E.sectionDrop(q, m) - E.sectionDrop(q, t)));
      const d = E.sectionDrop(q, m);
      minR = Math.min(minR, d); maxR = Math.max(maxR, d);
    }
    ok('el tubo apoya donde apoyaría el macizo del mismo tamaño', peor === 0);
    ok('y una redonda baja el radio, mire por donde mire',
       Math.abs(minR - 15) < 1e-12 && Math.abs(maxR - 15) < 1e-12,
       `entre ${minR} y ${maxR} mm`);
    /* Contra el rectángulo, que sí depende de cómo esté puesto: esa diferencia
       es justo lo que hace que el rodado mueva el fixture en uno y no en otro. */
    const rec = E.normSection({ kind: 'rect', width: 40, thickness: 12, chamfer: 0, endLen: 0 });
    const q45 = { p: new Vector3(), x: new Vector3(1, 0, 0),
                  y: new Vector3(0, Math.SQRT1_2, Math.SQRT1_2),
                  z: new Vector3(0, -Math.SQRT1_2, Math.SQRT1_2), s: 0 };
    const q0 = { p: new Vector3(), x: new Vector3(1, 0, 0), y: new Vector3(0, 0, 1),
                 z: new Vector3(0, 1, 0), s: 0 };
    ok('en el rectángulo sí cambia con la posición',
       Math.abs(E.sectionDrop(q45, rec) - E.sectionDrop(q0, rec)) > 1,
       `${E.sectionDrop(q0, rec)} vs ${E.sectionDrop(q45, rec).toFixed(2)} mm`);
  }
  /* SANEADO: lo que no se entiende no envenena el motor. */
  {
    const mala = E.normSection({ kind: 'rect', width: 40, thickness: 12, wall: 99 });
    ok('una pared mayor que media sección sale maciza, no con área negativa',
       E.sectionArea(mala) > 0 && !E.isHollow(mala), `${E.sectionArea(mala)} mm²`);
    const rara = E.normSection({ kind: 'trapecio', width: 'x', thickness: -5, wall: NaN });
    ok('una forma que no existe cae en rectangular', rara.kind === 'rect');
    ok('y las medidas imposibles vuelven a las de fábrica',
       rara.width === 40 && rara.thickness === 12 && rara.wall === 0);
  }
  /* PESO: la cadena de unidades de lineLoad tiene que seguir cerrando con una
     forma nueva. Un tubo de acero de 30×2 pesa 1.38 kg el metro, que es una
     cifra de catálogo y se puede comprobar sin este programa. */
  {
    const t = E.normSection({ kind: 'round', width: 30, wall: 2, chamfer: 0, endLen: 0 });
    const acero = { ...E.MAT_DEFAULT, rho: 7850 };
    const kgPorMetro = E.lineLoad(t, acero) * 1000 / 9.81;
    ok('un tubo de acero de 30×2 pesa 1.38 kg el metro', Math.abs(kgPorMetro - 1.38) < 0.01,
       `${kgPorMetro.toFixed(3)} kg/m`);
  }
  /* EL ARCHIVO: la forma tiene que ir y volver, y un 2.3 tiene que abrirse. */
  {
    const M = E.normalizeModel({ ...E.demoModel(),
      section: { kind: 'round', width: 30, wall: 2, chamfer: 0, endLen: 0 } });
    const doc = JSON.parse(JSON.stringify(
      E.toDoc(M, M.bends, { ...E.COMP_DEFAULT }, { ...E.PROC_DEFAULT }, [])));
    ok('el documento sale como 2.6', doc.schema === 'barcomp/2.6', doc.schema);
    const ida = E.fromDoc(doc).model.section;
    ok('la forma vuelve del archivo entera',
       ida.kind === 'round' && ida.width === 30 && ida.wall === 2, JSON.stringify(ida));
    /* Un 2.3 es por definición rectangular macizo: ni convierte ni avisa. */
    const viejo = { ...doc, schema: 'barcomp/2.3',
                    model: { ...doc.model, section: { width: 40, thickness: 12, chamfer: 1.2, endLen: 20 } } };
    const leido = E.fromDoc(viejo);
    ok('un 2.3 se abre sin convertir y sin avisar', !leido.legacy && !leido.ambiguous);
    ok('y su sección sale rectangular maciza',
       leido.model.section.kind === 'rect' && leido.model.section.wall === 0);
    /* Y uno que no conocemos sigue sin adivinarse. */
    let paro = false;
    try { E.fromDoc({ ...doc, schema: 'barcomp/9.9' }); } catch { paro = true; }
    ok('un esquema desconocido sigue parando en seco', paro);
  }
}

/* ======================================================================== */
console.log('\n— SEC-05: en una redonda no hay dos constantes, hay una —');
{
  const rec = E.normalizeModel({ ...E.demoModel() });
  const red = E.normalizeModel({ ...E.demoModel(),
    section: { kind: 'round', width: 30, wall: 0, chamfer: 0, endLen: 20 } });
  const oRec = E.orientations(rec), oRed = E.orientations(red);
  ok('en una rectangular sigue habiendo canto y plano',
     new Set(oRec).size === 2, oRec.join(''));
  ok('en una redonda todas las estaciones salen iguales',
     new Set(oRed).size === 1, oRed.join(''));

  /* Lo que de verdad importa: la letra elige el RETORNO ELÁSTICO. Con dos
     números distintos, media pieza se simulaba con el de la otra mitad. */
  const proc = { ...E.PROC_DEFAULT, sbT: 2, sbW: 6 };
  const ang = (M, o, p) => E.simulate(M.bends, p, o, false).map(b => b.angle);
  const dif = (a, b) => maxAbs(a.map((x, i) => x - b[i]));
  const redA = ang(red, oRed, proc), redB = ang(red, oRed, { ...proc, sbW: 0 });
  ok('en una redonda, mover el retorno de CANTO no mueve ni un doblez',
     dif(redA, redB) === 0, `${dif(redA, redB)}°`);
  const recA = ang(rec, oRec, proc), recB = ang(rec, oRec, { ...proc, sbW: 0 });
  ok('y en una rectangular sí lo mueve: la prueba de arriba no es vacía',
     dif(recA, recB) > 1, `${dif(recA, recB).toFixed(2)}°`);
  /* Y con el retorno de PLANO puesto, la redonda entera responde a ese. */
  const redC = ang(red, oRed, { ...proc, sbT: 0 });
  ok('en una redonda manda un solo número, y lo nota la pieza entera',
     dif(redA, redC) > 1 && red.bends.every((b, i) =>
       Math.abs(redA[i] - b.angle * (1 - 2 / 100)) < 1e-9),
     `${dif(redA, redC).toFixed(2)}°`);

  /* Lo mismo con la GANANCIA del lazo, que es el otro sitio que reparte. */
  const comp = { ...E.COMP_DEFAULT, gainT: 0.5, gainW: 1, doAngle: true,
                 dead: 0, maxStep: 90 };
  const meas = E.simulate(red.bends, proc, oRed, false);
  const corr = (c) => E.compensate(red.bends, red.bends, meas, c, oRed)
    .map(b => b.angle);
  ok('en una redonda, mover la ganancia de CANTO no mueve la corrección',
     dif(corr(comp), corr({ ...comp, gainW: 0 })) === 0);
  ok('y moverla la de PLANO sí: es la que manda',
     dif(corr(comp), corr({ ...comp, gainT: 0 })) > 0.1,
     `${dif(corr(comp), corr({ ...comp, gainT: 0 })).toFixed(3)}°`);
}

/* ======================================================================== */
console.log('\n— esquemas: qué se convierte, qué se avisa y qué se rechaza —');
{
  const M = E.demoModel();
  const base = E.toDoc(M, M.bends, { ...E.COMP_DEFAULT }, { ...E.PROC_DEFAULT }, []);

  /* 2.3: el de hoy. Ni convierte ni avisa. */
  const hoy = E.fromDoc(JSON.parse(JSON.stringify(base)));
  ok('un archivo 2.3 no es legacy ni ambiguo', !hoy.legacy && !hoy.ambiguous);

  /* 2.2: MISMOS números, sentido no verificable. Se lee tal cual —convertirlo
     desharía el cambio de bb76bde, que fue deliberado— pero se marca. */
  const doc22 = { ...JSON.parse(JSON.stringify(base)), schema: 'barcomp/2.2' };
  const d22 = E.fromDoc(doc22);
  ok('un archivo 2.2 se marca ambiguo', d22.ambiguous === true);
  ok('y NO se convierte: no es legacy', d22.legacy === false);
  let e22 = 0;
  d22.model.bends.forEach((b, i) => {
    e22 = Math.max(e22, Math.abs(b.angle - M.bends[i].angle), Math.abs(b.feed - M.bends[i].feed),
                   Math.abs(E.wrap180(b.rot - M.bends[i].rot)));
  });
  ok('y sus números llegan intactos', e22 < 1e-9, `error máx ${e22.toExponential(2)}`);

  /* 2.1 y anteriores: cinemática distinta de verdad. Sí se convierten. */
  const d21 = E.fromDoc({ ...JSON.parse(JSON.stringify(base)), schema: 'barcomp/2.1' });
  ok('un archivo 2.1 sigue siendo legacy', d21.legacy === true && d21.ambiguous === false);

  /* Un esquema que no conocemos NO se adivina. Antes caía a cinemática 1.0. */
  let lanzo = null;
  try {
    E.fromDoc({ ...JSON.parse(JSON.stringify(base)), schema: 'barcomp/9.9' });
  } catch (err) { lanzo = err; }
  ok('un esquema desconocido se rechaza', lanzo instanceof E.UnknownSchemaError);
  ok('y el mensaje dice cuál era', !!lanzo && lanzo.schema === 'barcomp/9.9', `${lanzo && lanzo.schema}`);

  /* Un JSON que no es un documento da un mensaje, no un TypeError críptico. */
  let vacio = null;
  try { E.fromDoc({ schema: E.SCHEMA }); } catch (err) { vacio = err; }
  ok('un documento sin model.bends se rechaza con mensaje',
     !!vacio && /model\.bends/.test(vacio.message), `${vacio && vacio.message}`);
  /* Y con un TIPO propio, no con un Error suelto: la interfaz lo distingue del
     JSON roto para poder decir cuál era el archivo que hacía falta. El motor
     no redacta el texto que ve el usuario. */
  ok('y con un tipo que la interfaz puede distinguir', vacio instanceof E.NotADocError);

  /* --- lo que entra de fuera y acaba dentro de un innerHTML ------------- */
  /* El .json va y viene por correo y por USB, y el programa corre bajo file://,
     donde un `<img onerror>` colado por el nombre de una cota se ejecuta con
     acceso al disco. Que lo escriba un compañero no lo hace de fiar. */
  ok('esc() cierra las etiquetas y las comillas',
     esc('<img src=x onerror="alert(1)">') === '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;',
     esc('<img src=x onerror="alert(1)">'));
  ok('un color de verdad pasa tal cual', safeColor('#3FA9F5') === '#3FA9F5');
  ok('y en las cuatro formas de hexadecimal',
     ['#fff', '#ffff', '#3FA9F5', '#3FA9F580'].every(c => safeColor(c) === c));
  /* Lo que se cuela por un atributo `style="background:..."` o por un
     `value="..."`: la comilla es la que rompe, y `url()` la que llama fuera. */
  ok('una comilla que se sale del atributo NO pasa',
     safeColor('#fff" onmouseover="alert(1)') === COLOR_FALLBACK);
  ok('una url() tampoco', safeColor('url(http://x/a.png)') === COLOR_FALLBACK);
  ok('ni una expresión de CSS', safeColor('rgb(1,2,3);position:fixed') === COLOR_FALLBACK);
  /* `red` es un color legítimo de CSS, pero este programa NUNCA lo escribe:
     todos salen de un <input type="color">, que siempre da #rrggbb. La lista
     blanca estrecha se comprueba de un vistazo; el precio es este. */
  ok('un nombre de color se cambia por el de reserva, y se dice',
     safeColor('red') === COLOR_FALLBACK);
  ok('y algo que no es texto tampoco pasa',
     [null, undefined, 42, {}].every(c => safeColor(c) === COLOR_FALLBACK));

  /* El filtro está en fromDoc(), que es el ÚNICO sitio por donde pasan todos
     los documentos que se abren. */
  const sucio = E.fromDoc({
    ...JSON.parse(JSON.stringify(base)),
    variants: [{ id: 'v1', name: 'M', color: '#fff" onload="x', base: base.model }],
    datasets: [{ name: 'p1', color: 'javascript:alert(1)', bends: base.model.bends }],
    marks: [{ name: '<b>x</b>', color: '#0f0" onerror="y', x: 1, y: 2, z: 3 }],
  });
  ok('abrir un archivo limpia el color de un modelo',
     !sucio.variants[0].color.includes('"'), sucio.variants[0].color);
  ok('el de una pieza medida', !sucio.datasets[0].color.includes(':'), sucio.datasets[0].color);
  ok('y el de una cota', sucio.marks[0].color === COLOR_FALLBACK, sucio.marks[0].color);
  /* El NOMBRE sí se conserva tal cual: es texto del usuario y ahí no hay nada
     que decidir. Lo que no puede es llegar crudo a un innerHTML, y de eso se
     encarga esc() en el sitio donde se pinta. */
  ok('el nombre de la cota se conserva entero', sucio.marks[0].name === '<b>x</b>');

  /* Las tres causas de fallo al abrir son DISTINTAS entre sí: si dos cayeran en
     la misma rama, el mensaje volvería a ser el genérico de antes. */
  const clases = [new E.UnknownSchemaError('barcomp/9.9'), new SyntaxError('x'),
                  new E.NotADocError(), new TypeError('y')]
    .map(e => e instanceof E.UnknownSchemaError ? 'schema'
            : e instanceof SyntaxError ? 'nojson'
            : e instanceof E.NotADocError ? 'nodoc' : 'roto');
  ok('cada fallo al abrir cae en su propia rama',
     clases.join(',') === 'schema,nojson,nodoc,roto', clases.join(','));
}

/* ======================================================================== */
console.log('\n— los umbrales configurables (engine/lims.ts) —');
{
  /* Que se puedan teclear no significa que se pueda teclear cualquier cosa.
     Un umbral que se lee como NaN no rechaza NUNCA —toda comparacion con NaN es
     falsa— asi que un archivo corrupto apagaria las guardas en silencio, que es
     el fallo exacto que estas guardas existen para evitar. */
  ok('un umbral no numérico cae al valor de fábrica',
     E.limOf('piMin', 'hola') === E.LIMS_DEFAULT.piMin
     && E.limOf('piMin', NaN) === E.LIMS_DEFAULT.piMin
     && E.limOf('axisMin', Infinity) === E.LIMS_DEFAULT.axisMin);
  ok('y uno fuera de rango se recorta, no se descarta',
     E.limOf('scaleMin', 5) === 1 && E.limOf('straightMin', -10) === 0,
     `${E.limOf('scaleMin', 5)} · ${E.limOf('straightMin', -10)}`);
  ok('el 0 SÍ se admite: es «no vigiles esto», no un error',
     E.limOf('piMin', 0) === 0 && E.limOf('axisMin', 0) === 0);

  const l = E.normLims({ piMin: 3 });
  ok('normLims completa lo que el archivo no trajo',
     l.piMin === 3 && l.axisMin === E.LIMS_DEFAULT.axisMin
     && l.straightMin === E.LIMS_DEFAULT.straightMin);
  ok('un documento sin `lims` abre con los de fábrica',
     E.limsAreDefault(E.normLims(null)) && E.limsAreDefault(E.normLims(undefined)));
  ok('y uno con un umbral tocado lo dice', !E.limsAreDefault(E.normLims({ piMin: 3 })));

  /* Cada umbral tiene que MORDER: uno que no cambia nada al moverlo es un campo
     de adorno, y eso es peor que no tenerlo — se teclea y no pasa nada. */
  const sano = E.demoModel();
  ok('straightMin: con el de fábrica la demo es fabricable',
     E.feasibility(sano, E.LIMS_DEFAULT).ok);
  const duro = E.feasibility(sano, E.normLims({ straightMin: 400 }));
  ok('y subiéndolo a 400 mm deja de serlo', !duro.ok && duro.short.length > 0,
     `${duro.short.length} recta(s) cortas`);
  ok('bajándolo a 0 no queda ninguna corta',
     E.feasibility(sano, E.normLims({ straightMin: 0 })).short.length === 0);

  /* tubeRfac: el umbral de radio mínimo de un TUBO, añadido el 2026-09-19.

     SEC-03 llevaba abierto desde el 09-17 esperando un criterio que no es de
     software: en un tubo el radio que aguanta lo mandan la relación
     diámetro/pared y la ovalización al doblarlo, y aquí no hay con qué
     deducirlo. Lo que sí se puede hacer sin inventar nada es poner el sitio
     donde se teclea, y dejarlo APAGADO de fábrica. Estas pruebas atan las tres
     cosas que hacen que eso no sea una trampa: que en 0 no juzgue nada, que con
     una cifra muerda, y que no muerda donde la regla no significa nada. */
  {
    const tubo = E.normalizeModel({
      name: 'TUBO', tail: 300,
      section: { kind: 'round', width: 40, thickness: 40, wall: 2, chamfer: 0, endLen: 0 },
      bends: [E.newBend({ feed: 300, rot: 0, angle: 45, radius: 30 }),
              E.newBend({ feed: 300, rot: 0, angle: 45, radius: 80 })],
    });
    ok('tubeRfac: de fábrica está en 0, o sea que no juzga ningún radio de tubo',
       E.LIMS_DEFAULT.tubeRfac === 0
       && E.feasibility(tubo, E.LIMS_DEFAULT).tightTube.length === 0);
    /* 1.5 diámetros sobre un Ø40 son R60: el primer doblez (R30) no llega y el
       segundo (R80) sí. Si marcara los dos, o ninguno, el campo sería adorno. */
    const j = E.feasibility(tubo, E.normLims({ tubeRfac: 1.5 }));
    ok('  y con 1.5 diámetros tecleados marca el radio corto y solo ese',
       !j.ok && j.tightTube.length === 1 && j.tightTube[0] === 0,
       `marcados [${j.tightTube.join(',')}] de 2 dobleces, R30 y R80 sobre Ø40`);
    /* Y NO muerde donde la regla del diámetro no significa nada. Sin esto el
       umbral rechazaría barras macizas por una norma que no es suya. */
    const macizo = E.normalizeModel({
      ...tubo, section: { ...tubo.section, wall: 0 },
    });
    ok('  pero en una redonda MACIZA no dice nada: la regla es del tubo',
       E.feasibility(macizo, E.normLims({ tubeRfac: 1.5 })).tightTube.length === 0);
    /* EL RECTANGULAR HUECO TAMBIEN SE JUZGA, desde el 2026-09-25. Antes no: la
       condicion pedia `kind === 'round'` y el motivo escrito era que «la regla
       del diametro no significa nada en un rectangular hueco». Es verdad a
       medias — lo que no significa nada es el DIAMETRO, no la regla. Lo que
       manda en los dos casos es la medida que queda EN EL PLANO DE DOBLADO, y
       esa se sabe por estacion: el espesor en un doblez de plano, el ancho en
       uno de canto. Es la misma distincion de `orientations()` y de `sagI()`.

       Con 40 x 20 de pared 2 y el factor en 1.5: un doblez de plano pide R30 y
       uno de canto R60, o sea que el MISMO factor da dos radios. Los cuatro
       dobleces de abajo son, por rodado acumulado, plano/canto/plano/canto, con
       R25, R45, R35 y R70: los dos primeros se quedan cortos y los dos ultimos
       pasan. Se comprueba contra `tubeRmin()` y no contra una lista
       escrita a mano, para que la prueba siga valiendo si cambian las medidas. */
    const rect = E.normalizeModel({
      ...tubo, section: { ...tubo.section, kind: 'rect', thickness: 20 },
      bends: [E.newBend({ feed: 300, rot: 0, angle: 45, radius: 25 }),
              E.newBend({ feed: 300, rot: 90, angle: 45, radius: 45 }),
              E.newBend({ feed: 300, rot: -90, angle: 45, radius: 35 }),
              E.newBend({ feed: 300, rot: 90, angle: 45, radius: 70 })],
    });
    const oriR = E.orientations(rect);
    ok('  el rectangular de prueba alterna plano y canto',
       oriR.join('') === 'TWTW', oriR.join(''));
    ok('  el mismo factor pide DOS radios distintos segun como este puesta',
       E.tubeRmin(rect.section, 'T', 1.5) === 30 && E.tubeRmin(rect.section, 'W', 1.5) === 60,
       `plano R${E.tubeRmin(rect.section, 'T', 1.5)}, canto R${E.tubeRmin(rect.section, 'W', 1.5)}`);
    const jr = E.feasibility(rect, E.normLims({ tubeRfac: 1.5 }));
    const esperados = rect.bends.reduce((out, b, i) =>
      (b.radius < E.tubeRmin(rect.section, oriR[i], 1.5) - 1e-9 ? (out.push(i), out) : out), []);
    ok('  y en un rectangular HUECO tambien marca, contra la medida que se dobla',
       jr.tightTube.join(',') === esperados.join(',') && jr.tightTube.length === 2,
       `marcados [${jr.tightTube.join(',')}] de 4; R25/R45/R35/R70 contra R30 de plano y R60 de canto`);
    ok('  pero en un rectangular MACIZO sigue sin decir nada: la regla es del tubo',
       E.feasibility(E.normalizeModel({ ...rect, section: { ...rect.section, wall: 0 } }),
                     E.normLims({ tubeRfac: 1.5 })).tightTube.length === 0);
    ok('  y en el redondo no cambia nada: el diametro sigue siendo la medida',
       E.tubeRmin(tubo.section, 'T', 1.5) === 60 && E.tubeRmin(tubo.section, 'W', 1.5) === 60);
    /* Y viaja en el archivo, que es media razón para que el campo exista: un
       JSON guardado dice con qué umbral se juzgó esa pieza. */
    const vuelta = E.normLims(JSON.parse(JSON.stringify(E.normLims({ tubeRfac: 1.5 }))));
    ok('  y el umbral viaja en el archivo con el resto de los límites',
       vuelta.tubeRfac === 1.5);
  }


  /* piMin: el mismo archivo, aceptado o rechazado segun el umbral. */
  const linea2 = pts => 'x,y,z\n' + pts.map(q => q.join(',')).join('\n');
  const csv = linea2([[0, 0, 0], [100, 0, 0], [102, 0, 0], [300, 60, 0]]);
  ok('piMin: dos PI a 2 mm pasan con el umbral de fábrica (1 mm)',
     E.parsePointsCsv(csv, E.LIMS_DEFAULT).reason === 'ok');
  const estricto = E.parsePointsCsv(csv, E.normLims({ piMin: 5 }));
  ok('y con 5 mm el mismo archivo se rechaza, diciendo cuál',
     estricto.reason === 'coincident' && estricto.near[0] === 2, `${estricto.near}`);

  /* scaleMin: la nube de desviaciones que motivó la guarda entera. */
  const nom2 = E.fk(sano).pis;
  const desv2 = nom2.map((q, i) => new Vector3(((i * 37) % 11) / 10 - 0.5,
                                               ((i * 53) % 7) / 10 - 0.3,
                                               ((i * 29) % 5) / 10 - 0.2));
  ok('scaleMin: la nube de desviaciones se rechaza con el de fábrica',
     !E.csvScaleOk(desv2, nom2, E.LIMS_DEFAULT));
  ok('y con scaleMin en 0 la guarda queda apagada a propósito',
     E.csvScaleOk(desv2, nom2, E.normLims({ scaleMin: 0 })));

  /* axisMin: el umbral de eje no observable, sobre el camino MEDIDO. */
  const casiRecto = E.normalizeModel({ ...sano, bends: [
    E.newBend({ feed: 200, rot: 0, angle: 30, radius: 30 }),
    E.newBend({ feed: 200, rot: 90, angle: 0.2, radius: 30 }),
    E.newBend({ feed: 200, rot: 0, angle: 30, radius: 30 }),
  ] });
  const pis2 = E.fk(casiRecto).pis;
  const conUmbral = E.measuredModel(casiRecto, pis2, E.LIMS_DEFAULT);
  const sinUmbral = E.measuredModel(casiRecto, pis2, E.normLims({ axisMin: 0 }));
  ok('axisMin: con umbral, el doblez de 0.2° hereda el eje en vez de inventarlo',
     Math.abs(conUmbral.bends[1].rot) < 1e-9,
     `rot ${conUmbral.bends[1].rot.toFixed(3)}`);
  ok('y con el umbral en 0 se le cree el eje al ruido',
     Math.abs(sinUmbral.bends[1].rot) > 1e-6,
     `rot ${sinUmbral.bends[1].rot.toFixed(3)}`);

  /* El documento: los umbrales viajan, y por eso un rechazo se puede explicar
     meses despues. */
  const doc = E.toDoc(sano, null, null, null, [], [], null, 'start',
                      { lims: { piMin: 3, straightMin: 40 } });
  ok('toDoc guarda los umbrales SIEMPRE, también los de fábrica',
     doc.lims && doc.lims.piMin === 3 && doc.lims.axisMin === E.LIMS_DEFAULT.axisMin);
  const leido = E.fromDoc(JSON.parse(JSON.stringify(doc)));
  ok('y fromDoc los devuelve enteros', leido.lims.piMin === 3 && leido.lims.straightMin === 40);
  const roto2 = E.fromDoc({ ...JSON.parse(JSON.stringify(doc)),
                            lims: { piMin: 'x', scaleMin: 99 } });
  ok('un `lims` corrupto entra saneado, no apaga las guardas',
     roto2.lims.piMin === E.LIMS_DEFAULT.piMin && roto2.lims.scaleMin === 1,
     `${roto2.lims.piMin} · ${roto2.lims.scaleMin}`);
  const viejo = JSON.parse(JSON.stringify(doc));
  delete viejo.lims;
  ok('un archivo anterior a los umbrales abre con los de fábrica',
     E.limsAreDefault(E.fromDoc(viejo).lims));
}

/* ======================================================================== */
console.log('\n— el comando que sale a la máquina (engine/machine.ts) —');
{
  const Mx = E.demoModel();
  const F = E.MACHINE_DEFAULT;
  /* Con seis decimales, para que las comparaciones numéricas de abajo midan
     la conversión y no el redondeo del perfil de fábrica. */
  const F6 = { ...F, decimals: 6 };
  const filas = E.machineTable(Mx, F6);
  ok('la primera fila es el encabezado y dice las columnas pedidas',
     filas[0].join(',') === F.cols.join(','), filas[0].join(','));
  ok('hay una fila por doblez más la de la cola',
     filas.length === 1 + Mx.bends.length + 1, `${filas.length} filas`);

  /* La fila de la cola NO es un doblez: sus columnas de ángulo salen VACÍAS.
     Un cero ahí es un doblez de cero grados, o sea una instrucción. */
  const cola = filas[filas.length - 1];
  const iAng = F.cols.indexOf('angle');
  ok('la fila de la cola deja el ángulo vacío, no en cero', cola[iAng] === '',
     `«${cola[iAng]}»`);
  ok('y sí lleva su recta de salida',
     Math.abs(parseFloat(cola[F.cols.indexOf('straight')]) - E.tailStraight(Mx)) < 1e-5);
  ok('sin la fila de la cola el archivo tiene una fila menos',
     E.machineTable(Mx, { ...F6, tailRow: false }).length === filas.length - 1);

  /* Lo que el archivo escribe es la RECTA, que es lo que consume la máquina, y
     no el `feed` de PI a PI, que es lo que se guarda. */
  const rect = E.rowLengths(Mx);
  ok('la columna de recta es la recta de tangencia a tangencia',
     Math.abs(parseFloat(filas[1][F.cols.indexOf('straight')]) - rect[0].straight) < 1e-6);

  /* Unidades: el mismo comando en pulgadas y en radianes. Este es el error que
     no se ve hasta que hay una barra doblada. */
  const pulg = E.machineTable(Mx, { ...F6, lenUnit: 'in' });
  ok('en pulgadas las longitudes se dividen por 25.4',
     Math.abs(parseFloat(pulg[1][F.cols.indexOf('straight')]) - rect[0].straight / 25.4) < 1e-5);
  const rad = E.machineTable(Mx, { ...F6, angUnit: 'rad' });
  ok('en radianes los ángulos se convierten y las longitudes NO',
     Math.abs(parseFloat(rad[1][F.cols.indexOf('angle')]) - Mx.bends[0].angle * Math.PI / 180) < 1e-6
     && Math.abs(parseFloat(rad[1][F.cols.indexOf('straight')]) - rect[0].straight) < 1e-6);

  /* Los signos invierten el ARCHIVO y no el motor: ANG_DIR y ROT_DIR siguen
     congelados, que es la decisión que manda sobre todo lo demás. */
  const inv = E.machineTable(Mx, { ...F6, signAngle: -1 });
  ok('el signo del ángulo invierte lo que se escribe',
     Math.abs(parseFloat(inv[1][F.cols.indexOf('angle')]) + Mx.bends[0].angle) < 1e-6);
  ok('y NO toca el modelo: el motor sigue dando la misma pieza',
     Math.abs(E.fk(Mx).pis[2].y - E.fk(E.demoModel()).pis[2].y) < 1e-12);

  /* El rodado: incremento o eje absoluto. Elegir mal dobla bien la primera
     estación y mal todas las demás, así que hay que poder comprobarlo. */
  const ejes = E.axisAngles(Mx);
  const abs = E.machineTable(Mx, { ...F6, rotMode: 'abs' });
  const iRot = F.cols.indexOf('rot');
  ok('con rotMode=abs la columna del rodado lleva el eje ABSOLUTO',
     Math.abs(parseFloat(abs[2][iRot]) - ejes[1]) < 1e-6,
     `${abs[2][iRot]} vs ${ejes[1].toFixed(3)}`);
  ok('y con delta lleva el giro respecto de la estación anterior',
     Math.abs(parseFloat(filas[2][iRot]) - Mx.bends[1].rot) < 1e-6);
  ok('las dos coinciden en la PRIMERA estación, que es lo que engaña',
     Math.abs(parseFloat(abs[1][iRot]) - parseFloat(filas[1][iRot])) < 1e-9);

  /* El texto: separador, fin de línea y encabezado. */
  const csv = E.machineCsv(Mx, F);
  ok('el CSV termina cada línea en CRLF cuando el perfil lo pide',
     csv.includes('\r\n') && csv.endsWith('\r\n'));
  ok('y con crlf apagado no queda ni un retorno de carro',
     !E.machineCsv(Mx, { ...F, crlf: false }).includes('\r'));
  ok('el separador se respeta',
     E.machineCsv(Mx, { ...F, sep: ';' }).split('\r\n')[0].includes(';'));
  ok('sin encabezado la primera línea ya es un doblez',
     E.machineCsv(Mx, { ...F, header: false }).split('\r\n')[0].startsWith('1'));

  /* Saneado: un perfil de un archivo puede venir con cualquier cosa, y a
     diferencia de un umbral, aquí el fallo llega a la máquina. */
  const roto = E.normMachineFmt({ cols: ['angle', 'noExiste'], sep: '|', decimals: 99,
                                  lenUnit: 'yardas', rotMode: 'x' });
  ok('un perfil corrupto se sanea: columna inventada fuera, separador válido',
     roto.cols.join(',') === 'angle' && roto.sep === ',' && roto.decimals === 6
     && roto.lenUnit === 'mm' && roto.rotMode === 'delta',
     `${roto.cols} · ${roto.sep} · ${roto.decimals}`);
  ok('y un perfil SIN columnas válidas vuelve al de fábrica, no escribe vacío',
     E.normMachineFmt({ cols: ['xx'] }).cols.join(',') === E.MACHINE_DEFAULT.cols.join(','));

  /* Viaja en el documento, como los umbrales. */
  const doc = E.toDoc(Mx, null, null, null, [], [], null, 'start',
                      { mach: { ...F, lenUnit: 'in', cols: ['n', 'angle'] } });
  ok('el perfil de máquina se guarda en el documento',
     doc.mach.lenUnit === 'in' && doc.mach.cols.join(',') === 'n,angle');
  const leido = E.fromDoc(JSON.parse(JSON.stringify(doc)));
  ok('y vuelve entero al abrir', leido.mach.lenUnit === 'in');
  const viejo = JSON.parse(JSON.stringify(doc));
  delete viejo.mach;
  ok('un archivo anterior abre con el perfil de fábrica',
     E.fromDoc(viejo).mach.cols.join(',') === E.MACHINE_DEFAULT.cols.join(','));
}

/* ======================================================================== */
console.log('\n— los pines laterales: la barra deja de estar libre (engine/pins.ts) —');
{
  /* Sistema lineal: es la pieza sobre la que se apoya el solver, y una
     eliminación gaussiana mal hecha no falla, devuelve otra cosa. */
  ok('solveDense resuelve un sistema conocido',
     (() => { const x = E.solveDense([[2, 1], [1, 3]], [5, 10]);
              return Math.abs(x[0] - 1) < 1e-12 && Math.abs(x[1] - 3) < 1e-12; })());
  ok('y dice que no cuando el sistema es singular',
     E.solveDense([[1, 2], [2, 4]], [1, 2]) === null);

  const Mp = E.demoModel();
  const path = E.buildPath(Mp).samples;

  /* sampleAt: el solver mira SIEMPRE el mismo punto de la barra, y de ahí sale
     que el jacobiano sea derivable. */
  const mid = E.sampleAt(path, path[path.length - 1].s / 2);
  ok('sampleAt cae dentro del recorrido y respeta los extremos',
     mid.s > 0 && mid.s < path[path.length - 1].s
     && E.sampleAt(path, -50).s === path[0].s
     && E.sampleAt(path, 1e9).s === path[path.length - 1].s);
  const exacto = E.sampleAt(path, path[3].s);
  ok('y en una muestra existente devuelve esa muestra',
     exacto.p.distanceTo(path[3].p) < 1e-9);

  /* Sembrar: los pines nacen TOCANDO, y alternando de lado. Todos del mismo
     lado dejarían la barra girar sobre ellos. */
  const seeds = E.seedPins(path, Mp.section, 4);
  const pins = seeds.map((q, i) => ({ ...q, id: `pn${i + 1}`, name: `Pin ${i + 1}` }));
  const fits = pins.map(q => E.pinFit(path, Mp.section, q));
  /* Menos de los pedidos, y a propósito: donde la barra pasa por debajo del
     plano de la mesa no se puede montar un poste. Ver seedPins(). */
  ok('sembrar salta las estaciones donde no cabe un poste',
     pins.length > 0 && pins.length <= 4, `${pins.length} de 4`);
  ok('los pines sembrados nacen tocando la barra',
     fits.every(f => f && Math.abs(f.gap) < .05),
     fits.map(f => f.gap.toFixed(3)).join(' '));
  ok('y llegan a su altura', fits.every(f => f.reach));
  ok('sembrados alternan de lado', fits[0].side !== fits[1].side,
     `${fits[0].side} vs ${fits[1].side}`);

  /* EL INTERRUPTOR. Es la promesa más importante de toda la función: con el
     amarre apagado, el programa se comporta como si los pines no existieran. */
  const off = E.restrain(Mp, pins, Mp.section, { ...E.RESTRAINT_DEFAULT, on: false });
  ok('con el amarre apagado la pieza es la MISMA, no una copia parecida',
     off.model === Mp && off.held.length === 0 && off.iters === 0);

  /* Un ángulo movido: la barra querría irse y los pines no la dejan. */
  const M2 = E.normalizeModel({ ...Mp,
    bends: Mp.bends.map((b, i) => (i === 3 ? { ...b, angle: b.angle + 2 } : b)) });
  const g2 = pins.map(q => E.pinFit(E.buildPath(M2).samples, Mp.section, q).gap);
  ok('mover un ángulo mete unos pines dentro de la barra y deja aire en otros',
     g2.some(v => v < -.5) && g2.some(v => v > .5), g2.map(v => v.toFixed(2)).join(' '));

  const on = { ...E.RESTRAINT_DEFAULT, on: true };
  const R = E.restrain(M2, pins, Mp.section, on, E.MAT_DEFAULT);
  ok('el solver cierra los contactos que hay que cerrar',
     R.held.length > 0 && Math.max(...R.res.map(Math.abs)) < .5,
     `${R.held.length} pines · residuo ${Math.max(...R.res.map(Math.abs)).toFixed(3)} mm`);
  ok('y lo hace moviendo ÁNGULOS, no puntos sueltos: sale un modelo',
     R.model.bends.length === M2.bends.length);
  const puntaLibre = E.fk(M2).pis, puntaSujeta = E.fk(R.model).pis;
  ok('la pieza sujeta NO está donde la libre: eso es lo que hay que ver',
     puntaLibre[puntaLibre.length - 1].distanceTo(puntaSujeta[puntaSujeta.length - 1]) > 1,
     `${puntaLibre[puntaLibre.length - 1].distanceTo(puntaSujeta[puntaSujeta.length - 1]).toFixed(2)} mm`);
  ok('la deformación se reparte y no se va entera a una estación',
     R.kink.filter(k => E.kinkOf(k) > .01).length >= 2,
     R.kink.map(k => E.kinkOf(k).toFixed(2)).join(' '));

  /* LA PROPIEDAD que decide qué se puede afirmar y qué no: la FORMA no depende
     del módulo elástico. Con sección constante E se cancela en el reparto. */
  const R2 = E.restrain(M2, pins, Mp.section, on, { E: 200000, yield: 500 });
  const dPi = E.fk(R2.model).pis.reduce((m, q, i) => Math.max(m, q.distanceTo(puntaSujeta[i])), 0);
  ok('cambiar el módulo elástico NO mueve un solo PI', dPi < 1e-9, dPi.toExponential(2));
  ok('pero sí cambia el esfuerzo, que es para lo único que hace falta E',
     Math.abs(R2.stress[0] - R.stress[0]) > 1e-6
     && Math.abs(R2.stress[0] / R.stress[0] - 200000 / 69000) < 1e-6);

  /* Un pin que no llega a la barra no sujeta nada, por bien puesto que esté. */
  const enano = pins.map(q => ({ ...q, h: 5 }));
  ok('un pin más bajo que la barra no sujeta',
     E.restrain(M2, enano, Mp.section, on).held.length === 0);
  ok('y la tabla lo dice antes de que nadie lo pregunte',
     E.pinFit(path, Mp.section, enano[0]).reach === false);

  /* Un pin con hueco a favor no empuja: el fixture puede tener más pines de
     los que esta pieza usa, y eso no es un error. */
  const lejos = pins.map(q => ({ ...q, x: q.x + 300, y: q.y + 300 }));
  ok('un pin al que la barra no llega se ignora en silencio',
     E.restrain(M2, lejos, Mp.section, on).held.length === 0);
  ok('y uno apagado tampoco cuenta, aunque esté tocando',
     E.restrain(M2, pins.map(q => ({ ...q, hold: false })), Mp.section, on).held.length === 0);

  /* Sin dobleces no hay estaciones que mover, y `restrain()` sale antes de
     construir nada. Esa guarda no la ejercitaba ninguna prueba (QA-05): si se
     cayera, lo siguiente sería un sistema de cero incógnitas y un NaN en
     pantalla, con los pines puestos y tocando. */
  const sinDobleces = E.normalizeModel({ ...Mp, bends: [], tail: 400 });
  const R0 = E.restrain(sinDobleces, pins, Mp.section, on);
  ok('una barra sin dobleces sale del amarre tal cual, sin resolver nada',
     R0.model === sinDobleces && R0.held.length === 0 && R0.iters === 0 && R0.ok && R0.worst === 0);

  /* EL MATERIAL DE UN ARCHIVO se sanea como la carga (X-07). Lo que estaba en
     juego era un veredicto: con `yield:"abc"` la comparación `yield > 0` daba
     false con NaN, y el programa decía «0 % del límite» con el esfuerzo alto. */
  const raro = E.fromDoc({ model: Mp, mat: { E: 1e15, yield: 'abc', rho: null } }).mat;
  ok('un límite elástico ilegible vuelve al de fábrica, no a NaN',
     raro.yield === E.MAT_DEFAULT.yield, String(raro.yield));
  ok('un módulo absurdo se topa', raro.E === 1e6, String(raro.E));
  ok('un null en la densidad vuelve a la de fábrica, no a cero',
     raro.rho === E.MAT_DEFAULT.rho, String(raro.rho));
  ok('una densidad CERO sí se respeta: es «falta el dato», y la flecha lo dice',
     E.normMat({ rho: 0 }).rho === 0);
  ok('un límite o un módulo a cero no pasan: con ellos todo esfuerzo sería «nada»',
     E.normMat({ yield: 0 }).yield > 0 && E.normMat({ E: -5 }).E > 0);
  ok('y lo tecleado como texto se lee como número',
     E.normMat({ E: '80000' }).E === 80000);
  const Rraro = E.restrain(M2, pins, Mp.section, on, raro);
  ok('con ese archivo el amarre sigue diciendo cuánto se acerca al límite',
     Rraro.worst > 0 && isFinite(Rraro.worst), Rraro.worst.toFixed(3));

  /* La sección vista de lado no es siempre el ancho: de canto asoma el espesor.
     Confundirlas mueve el contacto media sección. */
  const q0 = path[10];
  const n0 = E.planNormal(q0);
  const hw = E.planHalfWidth(q0, { width: 40, thickness: 12, chamfer: 0, endLen: 0 }, n0);
  ok('la media anchura en planta está entre el medio espesor y el medio ancho',
     hw >= 6 - 1e-9 && hw <= 20 + 1e-9, hw.toFixed(2));

  /* DOS FALLOS QUE CAZÓ EL BANCO DEL AMARRE (tools/demo_amarre.mjs), y que aquí
     quedan vigilados para siempre. */

  /* 1 · El contacto se buscaba sobre las MUESTRAS, y buildPath() no pone
     ninguna a lo largo de una recta: un pin en mitad de una recta larga daba
     como punto más cercano el final de esa recta, a medio metro. */
  {
    const recta = E.normalizeModel({ name: 'UNA RECTA', tail: 600,
      bends: [E.newBend({ feed: 500, rot: 0, angle: 30, radius: 30 })] });
    const p2 = E.buildPath(recta).samples;
    const q = E.sampleAt(p2, p2[p2.length - 1].s * 0.85);
    const nrm = E.planNormal(q);
    const dd = 10 + E.planHalfWidth(q, recta.section, nrm);
    const pin = { id: 'p1', name: 'p', visible: true, hold: true, dia: 20, side: 1,
                  x: q.p.x + nrm.x * dd, y: q.p.y + nrm.y * dd,
                  h: q.p.z - E.TABLE_Z + 30 };
    ok('el contacto se mide sobre la BARRA, no sobre las muestras',
       Math.abs(E.pinFit(p2, recta.section, pin).gap) < .01,
       `hueco ${E.pinFit(p2, recta.section, pin).gap.toFixed(3)} mm`);
    /* Y la prueba de la servilleta: un doblez, un pin, un contacto. La única
       forma de volver a tocar el pin es deshacer el ángulo. */
    for (const delta of [0.5, 3]) {
      const mov = E.normalizeModel({ ...recta,
        bends: [{ ...recta.bends[0], angle: recta.bends[0].angle + delta }] });
      const Rr = E.restrain(mov, [pin], recta.section,
                            { ...E.RESTRAINT_DEFAULT, on: true, doRot: false });
      ok(`con δ=${delta}° el codo deshace el ángulo movido`,
         Math.abs(Rr.kink[0].angle + delta) < .05,
         `codo ${Rr.kink[0].angle.toFixed(3)}° vs ${(-delta).toFixed(3)}°`);
    }
    /* 2 · El lado es dato del FIXTURE. Sin guardarlo, a 3° la barra rebasa el
       eje del poste, la lectura se invierte y el solver cierra el contacto por
       la cara de atrás: una pieza que atravesó el pin. */
    const mov3 = E.normalizeModel({ ...recta,
      bends: [{ ...recta.bends[0], angle: recta.bends[0].angle + 3 }] });
    const auto = E.restrain(mov3, [{ ...pin, side: 0 }], recta.section,
                            { ...E.RESTRAINT_DEFAULT, on: true, doRot: false });
    ok('sin lado guardado, la lectura invertida da otra solución (por eso existe el campo)',
       Math.abs(auto.kink[0].angle + 3) > .5,
       `codo ${auto.kink[0].angle.toFixed(3)}°`);
    ok('un pin empuja y no TIRA: si la barra se separa, no deforma nada',
       (() => {
         const lejos = E.normalizeModel({ ...recta,
           bends: [{ ...recta.bends[0], angle: recta.bends[0].angle - 2 }] });
         const Rr = E.restrain(lejos, [pin], recta.section,
                               { ...E.RESTRAINT_DEFAULT, on: true });
         return Rr.held.length === 0 && E.kinkOf(Rr.kink[0]) === 0;
       })());
  }

  /* PINES INCLINADOS. Desde que un poste puede tumbarse, la planta deja de
     decir la verdad: dos rectas cruzadas en el espacio se acercan en un punto y
     solo en uno. */
  {
    const M2 = E.demoModel();
    const p3 = E.buildPath(M2).samples;
    const base = E.seedPins(p3, M2.section, 3)[0];
    const recto = { ...base, id: 'pn1', name: 'Pin 1' };
    const f0 = E.pinFit(p3, M2.section, recto);
    ok('un pin a plomo toca por su cuerpo, no por la punta',
       f0.reach && f0.t > 0 && f0.t < .999, `t=${f0.t.toFixed(3)}`);

    /* Tumbarlo EN CONTRA de la barra lo aleja; tumbarlo HACIA ella, lo acerca.
       Los dos con el mismo valor de inclinación y rumbos opuestos, para que la
       comparación no dependa de ninguna otra cosa.
       UN GRADO, no doce: sobre un poste de 300 mm, un grado son 5 mm de punta,
       y la barra tiene 12 de espesor. Con doce grados el poste ATRAVIESA la
       barra y sale por el otro lado, y entonces lo que se está midiendo ya no
       es «se acercó», es otra cosa. */
    const q = E.sampleAt(p3, f0.s);
    const nrm = E.planNormal(q);
    const rumbo = Math.atan2(nrm.y, nrm.x) * (180 / Math.PI);
    const haciaFuera = E.pinFit(p3, M2.section, { ...recto, tilt: 1, yaw: rumbo });
    const haciaDentro = E.pinFit(p3, M2.section, { ...recto, tilt: 1, yaw: rumbo + 180 });
    ok('inclinarlo en contra de la barra abre hueco',
       haciaFuera.gap > f0.gap + .5, `${f0.gap.toFixed(2)} -> ${haciaFuera.gap.toFixed(2)} mm`);
    ok('e inclinarlo hacia la barra lo mete dentro',
       haciaDentro.gap < f0.gap - .5, `${f0.gap.toFixed(2)} -> ${haciaDentro.gap.toFixed(2)} mm`);
    /* Lo que NO cambia con una inclinación pequeña es a qué ALTURA se tocan: eso
       lo decide por dónde pasa la barra, no la inclinación del poste. Conviene
       dejarlo escrito para que nadie lo lea como un fallo. */
    ok('la altura del contacto la sigue mandando la barra, no el poste',
       Math.abs(haciaDentro.t - f0.t) < .05,
       `t ${f0.t.toFixed(3)} -> ${haciaDentro.t.toFixed(3)}`);

    /* Un poste que se queda corto toca por la PUNTA, y eso no sujeta de lado. */
    const corto = E.pinFit(p3, M2.section, { ...recto, h: 20 });
    ok('un pin que no llega toca por la punta y no sujeta',
       !corto.reach || corto.gap > 1, `t=${corto.t.toFixed(3)} hueco=${corto.gap.toFixed(1)}`);

    /* Y el eje del pin es el que dice la inclinación: con 90° se tumba entero. */
    const ax = E.pinAxis({ ...recto, tilt: 90, yaw: 0 });
    ok('pinAxis tumba el poste entero con 90°',
       Math.abs(ax.dir.z) < 1e-9 && Math.abs(ax.dir.x - 1) < 1e-9,
       `dir ${ax.dir.toArray().map(v => v.toFixed(3)).join(',')}`);

    /* PINES LEVANTADOS DEL SUELO. Largo y altura son dos cifras distintas: el
       largo es lo que mide el poste, la altura es dónde empieza. Mientras hubo
       una sola, subir un pin obligaba a alargarlo, y alargándolo tocaba también
       por abajo — donde a lo mejor pasa otro tramo de la pieza. */
    const suelo = E.pinAxis(recto);
    const aire = E.pinAxis({ ...recto, z: 50 });
    ok('la altura sube la base y la punta con ella, sin alargar el poste',
       Math.abs(aire.base.z - (suelo.base.z + 50)) < 1e-9
       && Math.abs(aire.tip.z - (suelo.tip.z + 50)) < 1e-9
       && Math.abs(aire.tip.clone().sub(aire.base).length() - recto.h) < 1e-9,
       `base ${suelo.base.z.toFixed(1)} -> ${aire.base.z.toFixed(1)}`);

    /* El corto de arriba tocaba por la PUNTA y no sujetaba. Levantándolo hasta
       donde pasa la barra —sin darle un milímetro más de largo— pasa a tocar por
       el cuerpo, que es la razón entera de que esta cifra exista. */
    const q0 = E.sampleAt(p3, f0.s);
    const alto = { ...recto, h: 60, z: q0.p.z - E.TABLE_Z - 30 };
    const fAlto = E.pinFit(p3, M2.section, alto);
    ok('un poste corto levantado hasta la barra sí sujeta de lado',
       fAlto.reach && Math.abs(fAlto.gap - f0.gap) < .5,
       `t=${fAlto.t.toFixed(3)} hueco=${fAlto.gap.toFixed(2)} mm`);

    /* Y pasarse tampoco vale: con la base por encima de la barra, la pieza pasa
       POR DEBAJO del poste. Es el mismo fallo que quedarse corto, del revés, y
       hasta que la base se pudo levantar no era posible cometerlo. */
    const pasado = E.pinFit(p3, M2.section, { ...recto, h: 60, z: q0.p.z - E.TABLE_Z + 40 });
    ok('un poste levantado por encima de la barra deja de sujetar',
       !pasado.reach, `t=${pasado.t.toFixed(3)}`);
  }

  /* El documento: los pines viajan, y un archivo anterior abre SIN amarre. */
  const doc = E.toDoc(Mp, null, null, null, [], [], null, 'start',
                      { pins, restraint: on, mat: { E: 70000, yield: 250 } });
  /* La elección de contra qué barra se mide viaja con el resto del amarre: sin
     ella, un archivo guardado midiendo contra la pieza SUJETA se vuelve a abrir
     midiendo contra la libre y las cifras cambian sin que nadie haya tocado
     nada. */
  {
    const dRef = E.toDoc(Mp, null, null, null, [], [], null, 'start',
                         { restraint: { ...on, refHeld: true } });
    ok('la referencia sujeta/libre se guarda y vuelve',
       dRef.restraint.refHeld === true
       && E.fromDoc(JSON.parse(JSON.stringify(dRef))).restraint.refHeld === true);
    const libre = E.toDoc(Mp, null, null, null, [], [], null, 'start',
                          { restraint: { ...on, refHeld: false } });
    ok('y elegir la libre también vuelve, que si no sería un interruptor de ida',
       E.fromDoc(JSON.parse(JSON.stringify(libre))).restraint.refHeld === false);
    /* Un archivo anterior a la opción abre midiendo contra la SUJETA, y no
       contra la libre como hacía cuando esta clave solo decidía con qué forma
       de la referencia se comparaban las tarjetas de modelo. Hoy decide lo que
       miden las dos tablas, las cotas y el sembrado, y con el amarre puesto la
       barra que hay encima del fixture es la sujeta: heredar la otra es heredar
       una pantalla que describe una pieza que no está ahí. */
    const viejoRef = JSON.parse(JSON.stringify(dRef));
    delete viejoRef.restraint.refHeld;
    ok('y un archivo anterior a la opción mide contra la barra que HAY',
       E.fromDoc(viejoRef).restraint.refHeld === true);
  }

  ok('los pines y el amarre se guardan en el documento',
     doc.pins.length === pins.length && doc.restraint.on === true && doc.mat.E === 70000);
  const leido = E.fromDoc(JSON.parse(JSON.stringify(doc)));
  ok('y vuelven con su id al abrir',
     leido.pins.length === pins.length && leido.pins[0].id === 'pn1' && leido.restraint.on === true);
  /* La altura de la base viaja como el resto: un pin montado sobre un dado y
     guardado así tiene que volver montado sobre el dado, no apoyado en la mesa.
     Y un archivo anterior al campo abre con el poste en el suelo, que es donde
     estaban todos cuando se guardó. */
  {
    const conZ = E.toDoc(Mp, null, null, null, [], [], null, 'start',
                         { pins: pins.map((p, i) => (i ? p : { ...p, z: 65 })) });
    ok('la altura de la base del pin se guarda y vuelve',
       conZ.pins[0].z === 65
       && E.fromDoc(JSON.parse(JSON.stringify(conZ))).pins[0].z === 65);
    const sinZ = JSON.parse(JSON.stringify(conZ));
    sinZ.pins.forEach(p => { delete p.z; });
    ok('y un archivo anterior al campo abre con los pines en la mesa',
       E.fromDoc(sinZ).pins.every(p => p.z === 0));
  }

  const viejo = JSON.parse(JSON.stringify(doc));
  delete viejo.pins; delete viejo.restraint; delete viejo.mat;
  const v2 = E.fromDoc(viejo);
  ok('un archivo anterior a los pines abre con el amarre APAGADO',
     v2.pins.length === 0 && v2.restraint.on === false && v2.mat.E === E.MAT_DEFAULT.E);

  /* La carga, igual que el amarre: viaja SIEMPRE, tambien apagada y tambien en
     valores de fabrica. Un archivo que no dice si la pieza estaba pesando no
     explica los numeros que trae. */
  {
    const dc = E.toDoc(Mp, null, null, null, [], [], null, 'start',
                       { load: { on: true, g: 2, dx: 0, dy: 1, dz: 0, tip: 35 } });
    const rc = E.fromDoc(JSON.parse(JSON.stringify(dc)));
    ok('la carga se guarda y vuelve entera',
       dc.load.on === true && rc.load.g === 2 && rc.load.dy === 1 && rc.load.tip === 35);
    const dv = E.toDoc(Mp, null, null, null, [], [], null, 'start', {});
    ok('y se guarda tambien en valores de fabrica',
       dv.load !== undefined && dv.load.on === false && dv.load.dz === -1);
    const viejoC = JSON.parse(JSON.stringify(dc));
    delete viejoC.load;
    ok('un archivo anterior a la carga abre SIN peso, como se comportaba',
       E.fromDoc(viejoC).load.on === false);
    /* Y lo que venga roto se sanea en vez de envenenar el solver. */
    const malo = JSON.parse(JSON.stringify(dc));
    malo.load = { on: true, g: 'x', dx: 0, dy: 0, dz: 0, tip: 1e9 };
    const rm = E.fromDoc(malo).load;
    ok('una carga imposible se sanea al abrirla',
       rm.g === 1 && rm.dz === -1 && rm.tip === 1000);
  }
}

/* ======================================================================== */
console.log('\n— la flecha por gravedad (M6, engine/sag.ts) —');
{
  const sec = { width: 40, thickness: 12, chamfer: 1.2, endLen: 20 };
  const mat = { E: 69000, yield: 240, rho: 2700 };

  /* La cadena de unidades es donde esto se rompe sin que nadie lo note: kg/m³,
     mm² y mm/s² tienen que salir en N/mm. Se comprueba contra el peso de la
     barra, que se puede hacer a mano: 40×12×1700 mm³ a 2.7 g/cm³ son 2.2 kg. */
  const wq = E.lineLoad(sec, mat);
  const kg = wq * 1700 / 9.81;
  ok('la carga por milímetro da el peso real de la barra',
     Math.abs(kg - 2.2) < .05, `${kg.toFixed(2)} kg`);
  ok('sin densidad no hay carga', E.lineLoad(sec, { E: 69000, yield: 240 }) === 0);

  /* La inercia efectiva: de plano hunde con la del espesor, de canto con la del
     ancho, y la razón entre las dos es (ancho/espesor)² — once veces con 40×12.
     Es la cifra que decide más que ninguna otra en esta cuenta. */
  const V = (x, y, z) => new Vector3(x, y, z);
  const plano = { p: V(0, 0, 0), x: V(1, 0, 0), y: V(0, 0, 1), z: V(0, 1, 0), s: 0 };
  const canto = { p: V(0, 0, 0), x: V(1, 0, 0), y: V(0, 1, 0), z: V(0, 0, 1), s: 0 };
  const Ip = E.sagI(plano, sec), Ic = E.sagI(canto, sec);
  ok('de plano la inercia es la del espesor', Math.abs(Ip - 40 * 12 ** 3 / 12) < 1e-9, `${Ip}`);
  ok('de canto es la del ancho', Math.abs(Ic - 12 * 40 ** 3 / 12) < 1e-9, `${Ic}`);
  ok('y la razón entre las dos es (ancho/espesor)²',
     Math.abs(Ic / Ip - (40 / 12) ** 2) < 1e-9, `${(Ic / Ip).toFixed(2)}`);
  /* Una barra a plomo no se cuelga: una columna no es una viga. */
  ok('con la barra vertical no hay flecha que calcular',
     E.sagI({ ...plano, x: V(0, 0, 1), y: V(1, 0, 0), z: V(0, 1, 0) }, sec) === Infinity);

  /* Una viga de las de libro: biapoyada, de plano, 500 mm. δ = 5wL⁴/384EI. */
  const M3 = E.normalizeModel({ name: 'RECTA', tail: 1000, section: sec,
    bends: [E.newBend({ feed: 500, rot: 0, angle: 0, radius: 30 })] });
  const path3 = E.buildPath(M3).samples;
  /* La barra arranca DE CANTO: `fk()` pone el ancho en `z`, que es la vertical
     del taller, así que la que resiste el peso es la inercia del ancho —64000
     mm⁴— y no la del espesor. Escribirlo aquí evita la trampa de comprobar la
     fórmula contra un número que sale de suponer la barra de plano: son once
     veces de diferencia, y esa es justo la cifra que más manda en esta cuenta. */
  const Icanto = 12 * 40 ** 3 / 12;
  ok('la barra de la prueba está de canto, que es como nace',
     Math.abs(E.sagI(E.sampleAt(path3, 500), sec) - Icanto) < 1e-9);
  const aMano = 5 * wq * 500 ** 4 / (384 * mat.E * Icanto);
  const apoyoEn = (path, x, id) => {
    const p = { id, name: id, visible: true, x, y: 0, h: 0, tilt: 0, yaw: 0, pad: 60 };
    /* a la altura que la barra pide: si no apoya, no cuenta como apoyo */
    const f = E.pedestalFit(path, sec, p);
    return { ...p, h: +(p.h + f.gap).toFixed(4) };
  };
  const dosApoyos = [apoyoEn(path3, 250, 'a'), apoyoEn(path3, 750, 'b')];
  const r3 = E.gravitySag(M3, path3, sec, dosApoyos, mat);
  const centro = r3.spans.find(sp => !sp.free && Math.abs(sp.L - 500) < 1);
  ok('el tramo biapoyado da la flecha del libro',
     !!centro && Math.abs(centro.sag - aMano) < 1e-9,
     `${centro ? centro.sag.toFixed(4) : '—'} vs ${aMano.toFixed(4)} mm`);
  ok('los dos extremos entran como voladizo',
     r3.spans.filter(sp => sp.free).length === 2, `${r3.spans.length} tramos`);

  /* Y el voladizo se cuelga 9.6 veces más que el tramo del mismo largo: la
     razón entre 1/8 y 5/384. Es el motivo de que la punta sea lo que hay que
     mirar y no el centro. */
  const vol = r3.spans.find(sp => sp.free && Math.abs(sp.L - 250) < 1);
  const mismo = 5 * wq * 250 ** 4 / (384 * mat.E * Icanto);
  ok('una ménsula se cuelga 9.6 veces más que un tramo igual',
     !!vol && Math.abs(vol.sag / mismo - (1 / 8) / (5 / 384)) < 1e-6,
     vol ? `${(vol.sag / mismo).toFixed(2)}x` : 'sin voladizo');

  /* Sin material no se inventa un número: se dice que falta. */
  const sinMat = E.gravitySag(M3, path3, sec, dosApoyos, { E: 69000, yield: 240 });
  ok('sin densidad la flecha dice que falta el dato, no cero',
     sinMat.noMat === true && sinMat.spans.length === 0);

  /* Doblar la longitud del vano multiplica la flecha por dieciséis: la cuarta
     potencia es lo que hace que un apoyo de más cambie tanto. */
  const M4 = E.normalizeModel({ ...M3, tail: 1500,
    bends: [E.newBend({ feed: 250, rot: 0, angle: 0, radius: 30 })] });
  const path4 = E.buildPath(M4).samples;
  const r4 = E.gravitySag(M4, path4, sec, [apoyoEn(path4, 250, 'a'), apoyoEn(path4, 1250, 'b')], mat);
  const mil = r4.spans.find(sp => !sp.free && Math.abs(sp.L - 1000) < 1);
  ok('doblar el vano multiplica la flecha por 16',
     !!mil && !!centro && Math.abs(mil.sag / centro.sag - 16) < .01,
     mil && centro ? `${(mil.sag / centro.sag).toFixed(2)}x` : 'sin tramo');

  /* Un pedestal que no toca la barra no es un apoyo, por mucho que esté en la
     lista: es la misma lectura que la tabla pinta en rojo. */
  const flotando = dosApoyos.map(p => ({ ...p, h: p.h - 50 }));
  const rF = E.gravitySag(M3, path3, sec, flotando, mat);
  ok('un pedestal que no apoya no cuenta como apoyo',
     rF.spans.length === 1 && rF.spans[0].free,
     `${rF.spans.length} tramo(s)`);
}

/* ======================================================================== */
console.log('\n— la carga: el peso propio y el empuje (engine/load.ts) —');
{
  const sec = { width: 40, thickness: 12, chamfer: 1.2, endLen: 20 };
  const mat = { E: 69000, yield: 240, rho: 2700 };
  /* Una pieza de una sola estación, y ahí está la gracia: con un solo grado de
     libertad la respuesta se puede hacer a mano y comparar cifra a cifra.
     `rot` decide en qué plano cede ese codo — con 0 cede en horizontal y con 90
     en vertical— así que la misma pieza sirve para probar la gravedad y para
     probar un empuje de lado. */
  const mk = rot => E.normalizeModel({
    name: 'CARGA', tail: 500, section: sec,
    bends: [E.newBend({ feed: 500, rot, angle: 0, radius: 30 })],
  });
  const VERT = mk(90), HORZ = mk(0);
  const RS = { ...E.RESTRAINT_DEFAULT, on: false, doRot: false, iters: 8 };
  const cae = (M, mt, load, pins = [], peds = [], rs = RS) =>
    E.settle(M, pins, peds, sec, rs, mt, { ...E.LOAD_DEFAULT, on: true, ...load });

  /* El interruptor, primero: con la carga quitada esto TIENE que ser el amarre
     de siempre, y no «parecido». */
  {
    const pin = { id: 'n1', name: 'N1', visible: true, hold: true, x: 1000, y: 16,
                  h: 300, dia: 20, tilt: 0, yaw: 0, side: 0 };
    const con = { ...RS, on: true };
    const a = E.settle(HORZ, [pin], [], sec, con, mat, E.LOAD_DEFAULT);
    const b = E.restrain(HORZ, [pin], sec, con, mat);
    const pa = E.fk(a.model).pis, pb = E.fk(b.model).pis;
    const dif = Math.max(0, ...pa.map((q, i) => q.distanceTo(pb[i])));
    ok('con la carga APAGADA la pieza es exactamente la del amarre',
       dif === 0 && a.weight === 0, `${dif.toExponential(1)} mm`);
  }

  /* Una carga sin dirección no es «sin carga»: es una división por cero. */
  ok('una dirección nula se cae a la gravedad',
     E.normLoad({ on: true, dx: 0, dy: 0, dz: 0 }).dz === -1);
  ok('la gravedad se topa por arriba', E.normLoad({ g: 500 }).g === 20);
  ok('la dirección sale unitaria',
     Math.abs(E.loadDir({ ...E.LOAD_DEFAULT, dx: 3, dy: 4, dz: 0 }).length() - 1) < 1e-12);

  /* EL PUNTO CIEGO, y se prueba a propósito para que nadie lo descubra por su
     cuenta leyendo un cero: las incógnitas son los codos de las estaciones, así
     que una recta no se cuelga por el medio. Esa parte la da engine/sag.ts. */
  ok('una recta no se cuelga por el medio: no tiene grado de libertad',
     cae(HORZ, mat, {}).drop === 0);

  /* LA ESTÁTICA, a mano. El voladizo de 500 mm pesa w·a y su centro está a a/2,
     así que pide a la estación un momento w·a²/2. La estación es un muelle de
     EI/L. De ahí sale el ángulo, y de ahí la caída de la punta. */
  const w = E.lineLoad(sec, mat);
  /* La estación de VERT está a 90°: de canto, así que lo que resiste el peso
     en vertical es el ANCHO, Iy = t·w³/12 (64 000 mm⁴), no Iz = w·t³/12
     (5 760). Hasta el 2026-12-22 la carga usaba Iz en todas las estaciones y
     esta cuenta a mano también; salía 0.229° y 2.0 mm de caída. */
  const a = 500, Ia = sec.thickness * sec.width ** 3 / 12;
  const K = mat.E * Ia / E.stationSpans(VERT)[0];
  const th = (w * a * a / 2) / K;                    // radianes
  const r1 = cae(VERT, mat, {});
  ok('la estación cede lo que pide la estática',
     Math.abs(r1.kink[0].angle - th * 180 / Math.PI) < 1e-3,
     `${r1.kink[0].angle.toFixed(5)}° vs ${(th * 180 / Math.PI).toFixed(5)}°`);
  ok('y la punta se cae 0.18 mm: de canto la barra es (40/12)² más rígida que de plano',
     Math.abs(r1.drop - th * a) < 1e-3,
     `${r1.drop.toFixed(4)} mm`);
  ok('sin nada debajo, el peso entero se queda en la mordaza',
     r1.carried === 0 && Math.abs(r1.root - w * 1000) < 1e-9,
     `${r1.root.toFixed(3)} N`);

  ok('doblar la gravedad dobla lo que se cae',
     Math.abs(cae(VERT, mat, { g: 2 }).drop / r1.drop - 2) < 1e-3);
  /* Y AQUÍ LA DIFERENCIA CON EL AMARRE, que es lo que hay que entender de este
     archivo: con una fuerza aplicada, E deja de cancelarse. La forma SUJETA no
     depende del material y hay una prueba de ello; la forma CARGADA sí. */
  ok('con carga, la mitad de módulo elástico es el doble de caída',
     Math.abs(cae(VERT, { ...mat, E: mat.E / 2 }, {}).drop / r1.drop - 2) < 1e-3);

  /* UN TOPE DEBAJO DE LA PUNTA. Momentos respecto de la estación: la reacción
     por su brazo tiene que igualar al peso del voladizo por el suyo, o sea
     R·a = w·a²/2. Sale la mitad del peso de ese voladizo y no depende de la
     rigidez, que es lo que la hace una buena prueba. */
  const tope = { id: 'p1', name: 'P1', visible: true, x: 1000, y: 0, h: 240, tilt: 0, yaw: 0, pad: 60 };
  const r2 = cae(VERT, mat, {}, [], [tope]);
  ok('un tope bajo la punta se lleva medio voladizo',
     Math.abs(r2.pedN[0] - w * a / 2) < 1e-3 * (w * a / 2), `${r2.pedN[0].toFixed(4)} N`);
  /* LO QUE κ SE COBRA POR ESE APOYO (pregunta 7 del plan). El muelle de contacto
     no es rígido: cede δ y con eso descarga la estación. De minimizar
     ½K·u² + Q·u + ½κ(J·u)² sale u = −Q/(K+κJ²), δ = |J·u| y R = κ·δ, así que la
     penetración residual es una CIFRA predecible y no un artefacto del solver.
     `tools/demo_carga.mjs` barre cuatro décadas de κ efectivo; aquí queda el
     caso nominal clavado para que no se mueva en silencio. */
  {
    const D2R = Math.PI / 180, L = 1000, d = 500;
    /* κ va sobre la inercia de PLANO, Iz, aunque la estación sea de canto (Iy):
       ver `kap` en settleShape */
    const kap = E.CONTACT_K * mat.E * (sec.width * sec.thickness ** 3 / 12) / L ** 3;      // N/mm
    const Kd = K * D2R * D2R;                           // N·mm/grado²
    const J = d * D2R, Q = w * a * a / 2 * D2R;
    const pene = Math.abs(J * Q / (Kd + kap * J * J));
    ok('la penetración del apoyo es la que predice el muelle',
       Math.abs(r2.pene - pene) < 1e-3 * pene,
       `${r2.pene.toExponential(4)} vs ${pene.toExponential(4)} mm`);
    ok('  y κ·pene ES la reacción: el muelle no tiene una vida aparte',
       Math.abs(kap * r2.pene - r2.pedN[0]) < 1e-9 * r2.pedN[0],
       `${(kap * r2.pene).toFixed(5)} vs ${r2.pedN[0].toFixed(5)} N`);
    ok('  y lo que le quita a la estática es K/(K+κJ²): micras y cuatro cienmilésimas',
       r2.pene < 1e-3 && Math.abs(1 - r2.pedN[0] / (w * a / 2)) < 1e-3,
       `${(r2.pene * 1000).toFixed(3)} µm · sesgo `
       + `${(1 - r2.pedN[0] / (w * a / 2)).toExponential(2)} contra `
       + `${(Kd / (Kd + kap * J * J)).toExponential(2)} de la fórmula`);
  }
  /* LA PALANCA, en lugar de una prueba que no probaba nada: «lo que llevan los
     apoyos más lo que aguanta la raíz suman el peso» se cumplía siempre, porque
     `root` se DEFINE como `weight − carried` (X-04). Lo que sí se comprueba a
     mano es el reparto: con el tope a `d` de la estación, momentos respecto de
     ella dan R·d = w·a²/2. Con d < a/2 el tope lleva MÁS que la pieza entera y
     la mordaza tira hacia abajo lo que sobra. El taller confirmó el 2026-09-15
     que la mordaza existe, así que eso es física y no un error; el 1 % es lo
     que se lleva el muelle de la estación. */
  {
    const d = 100;
    /* EL BRAZO LLEGA HASTA DONDE LA CUNA TOCA, no hasta el pie del pedestal, y
       desde el 2026-09-18 la cuenta lo sabe. Una cuna es una chapa de `pad`
       milímetros; debajo de una barra que BAJA, una chapa horizontal no toca en
       su centro, toca por su canto de abajo, o sea `pad/2` más allá del pie.
       Con la cuna de 60 el brazo son 130 mm y no 100, y la reacción baja de
       15.89 N a 12.22 N. Eso no es un error de la palanca: es lo que hace una
       chapa de sesenta milímetros, y quien lo dice es la estación que devuelve
       `pedestalFit()`. Con la proyección en planta esto no se veía.

       Se barren tres largos de cuna a propósito: así la prueba no comprueba un
       número, comprueba la LEY —y de paso ata la estación que se enseña en la
       tabla con la fuerza que sale del solver, que son dos columnas que tienen
       que contar lo mismo. */
    for (const pad of [60, 20, 2]) {
      const cerca = cae(VERT, mat, {}, [], [{ ...tope, id: 'p3', x: 500 + d, pad }]);
      const P = E.buildPath(cerca.model).samples;
      const sc = E.pedestalFit(P, sec, { ...tope, id: 'p3', x: 500 + d, pad }).s;
      ok(`  la cuna de ${pad} mm toca por su canto, a pad/2 del pie`,
         Math.abs(sc - (500 + d + pad / 2)) < 0.5, `s ${sc.toFixed(2)}`);
      /* Palanca R0 = w·a²/(2·brazo), menos lo que se lleva el muelle de la
         estación: R = R0·κJ²/(K+κJ²). La estación de la demo es de canto (Iy) y
         el muelle va sobre Iz, así que en el brazo corto la pérdida es ~1 % y no
         0.1 % como cuando la estación se tomaba de plano. */
      const brazo = sc - 500, Jr = brazo * Math.PI / 180;
      const kapL = E.CONTACT_K * mat.E * (sec.width * sec.thickness ** 3 / 12) / 1000 ** 3;
      const Kd2 = K * (Math.PI / 180) ** 2;
      const R = w * a * a / (2 * brazo) / (1 + Kd2 / (kapL * Jr * Jr));
      ok(`  y con brazo ${(sc - 500).toFixed(0)} mm lleva lo que pide la palanca, menos lo que cede el muelle`,
         cerca.ok && Math.abs(cerca.pedN[0] - R) < 3e-3 * R,
         `${cerca.pedN[0].toFixed(3)} N vs ${R.toFixed(3)} N`);
    }
    /* Y con la cuna corta —brazo 101 mm, casi el del pie— el tope lleva MÁS que
       la pieza entera y la mordaza tira hacia abajo lo que sobra. El taller
       confirmó el 2026-09-15 que la mordaza existe, así que eso es física. */
    const corta = cae(VERT, mat, {}, [], [{ ...tope, id: 'p3', x: 500 + d, pad: 2 }]);
    ok('  más que la pieza entera, así que la mordaza tira hacia abajo',
       corta.pedN[0] > corta.weight && corta.root < 0, `raíz ${corta.root.toFixed(3)} N`);
  }

  /* UN SOLO «APOYA» (X-05). Un tope en la punta y otro bajado 0.9 mm en mitad
     del voladizo: por geometría apoya —0.9 mm cabe en la tolerancia de punto— y
     por fuerzas no lleva nada. Con la carga resuelta manda la reacción, y la
     flecha tiene que contar los mismos apoyos que la columna de al lado. */
  {
    const bajo = { ...tope, id: 'p4', x: 750, h: 239.1 };
    const peds = [tope, bajo];
    const r = cae(VERT, mat, {}, [], peds);
    const P = E.buildPath(r.model).samples;
    const tol = VERT.tol.point;
    const f = E.pedestalFit(P, sec, bajo);
    ok('un pedestal a 0.9 mm: la geometría dice que apoya y la carga que no lleva nada',
       r.ok && E.bears(f, tol) && r.pedN[1] === 0, `hueco ${f.gap.toFixed(3)} mm · ${r.pedN[1]} N`);
    ok('  con la carga resuelta, apoya el que lleva peso',
       !E.bears(f, tol, { n: r.pedN[1], blind: r.pedBlind[1] })
       && E.bears(E.pedestalFit(P, sec, tope), tol, { n: r.pedN[0], blind: r.pedBlind[0] }));
    const carga = { n: r.pedN, blind: r.pedBlind };
    const geo = E.sagByPedestal(E.gravitySag(r.model, P, sec, peds, mat), P, sec, peds);
    const fza = E.sagByPedestal(E.gravitySag(r.model, P, sec, peds, mat, carga), P, sec, peds);
    ok('  y la flecha cuenta los mismos apoyos que la reacción',
       isFinite(geo[1]) && !isFinite(fza[1]), `geometría ${geo[1]} · carga ${fza[1]}`);
    ok('  un apoyo ciego cae a la geometría: por fuerzas no se puede juzgar',
       E.bears(f, tol, { n: 0, blind: true }));
  }
  ok('con el tope puesto, la punta ya no se cae', r2.drop < 0.01,
     `${r2.drop.toFixed(4)} mm`);
  /* El contacto es un muelle, no una pared: lo que se hunde es el error de esa
     aproximación y tiene que salir en micras. */
  ok('el apoyo se hunde micras, no décimas', r2.pene > 0 && r2.pene < 1e-3,
     `${(r2.pene * 1000).toFixed(3)} µm`);

  /* Un apoyo puesto en el tramo que NO se mueve lee cero. Es una limitación del
     modelo y está escrita: la raíz es rígida, y lo que no se hunde no empuja. */
  const arriba = { ...tope, id: 'p2', x: 250, h: 240 };
  ok('un apoyo en el tramo rígido lee cero: lo aguanta la raíz',
     cae(VERT, mat, {}, [], [arriba]).pedN[0] === 0);

  /* EMPUJA PERO NO TIRA. El mismo pin, el mismo empuje, y solo cambia hacia
     dónde: contra el pin lo frena, en contra lo deja irse. Un pin bilateral
     —el del amarre— habría frenado las dos. */
  {
    const pin = { id: 'n1', name: 'N1', visible: true, hold: true, x: 1000, y: 26,
                  h: 300, dia: 20, tilt: 0, yaw: 0, side: 0 };
    const hueco = E.pinFit(E.buildPath(HORZ).samples, sec, pin).gap;
    const con = { ...RS, on: true };
    const push = d => cae(HORZ, mat, { g: 0, tip: 20, dx: 0, dy: d, dz: 0 }, [pin], [], con);
    const contra = push(1), lejos = push(-1);
    ok('empujada CONTRA el pin, la pieza se para al tocarlo',
       Math.abs(contra.drop - hueco) < 0.02 && contra.pinN[0] > 0,
       `${contra.drop.toFixed(3)} mm de ${hueco.toFixed(3)} · ${contra.pinN[0].toFixed(2)} N`);
    ok('empujada al revés, el pin no la retiene: no tiene imán',
       lejos.drop > 5 * hueco / 4 && lejos.pinN[0] === 0,
       `${lejos.drop.toFixed(3)} mm · ${lejos.pinN[0]} N`);
  }

  /* Sin material no se inventa un número: se dice que falta, y mientras tanto
     se devuelve la pieza del amarre. */
  const sinRho = cae(VERT, { E: 69000, yield: 240 }, {});
  ok('sin densidad la carga dice que falta el dato, no cero',
     sinRho.noMat === true && sinRho.drop === 0 && sinRho.weight === 0);

  /* ---- que `ok` diga la verdad (X-01a) --------------------------------
     El criterio de parada es RELATIVO al gradiente del primer paso, así que
     `ok` significa lo que dice: se llegó a un mínimo. Antes era absoluto y
     salía al revés —truncar decía «bien», converger decía «mal»— que es la
     peor forma de equivocarse, porque el único caso que hay que diagnosticar
     era justo el que se pintaba en verde. */
  {
    const corto = cae(VERT, mat, {}, [], [], { ...RS, iters: 1 });   // maxIt = 2
    const largo = cae(VERT, mat, {}, [], [], { ...RS, iters: 8 });   // maxIt = 16
    ok('truncar por iteraciones NO se declara convergido',
       corto.ok === false && corto.iters === 2, `ok=${corto.ok} it=${corto.iters}`);
    ok('converger sí se declara convergido, y sobran iteraciones',
       largo.ok === true && largo.iters < 16, `ok=${largo.ok} it=${largo.iters}`);
    /* Y el corte por convergencia es también el que le quita las iteraciones
       de más al bucle: antes gastaba las 16 siempre (PERF-01). */
    ok('la misma respuesta con y sin iteraciones de sobra',
       Math.abs(largo.drop - cae(VERT, mat, {}, [], [], { ...RS, iters: 32 }).drop) < 1e-9);
  }

  /* ---- «no toca» y «no se puede saber» no son lo mismo (X-02) ---------
     Las incógnitas son los codos, así que un apoyo que cae en un tramo rígido
     no depende de ninguna: su hueco no se mueve por mucho que la pieza ceda.
     Lo que se lea ahí no es una reacción, y el motor lo dice en vez de dejar
     un cero que se lee como «este apoyo sobra». */
  {
    const rigido = cae(VERT, mat, {}, [], [{ ...tope, id: 'p2', x: 250, h: 240 }]);
    ok('un apoyo en el tramo rígido se marca indeterminable, no cero',
       rigido.pedBlind[0] === true && rigido.pedN[0] === 0);
    /* Y el de la punta, que sí depende de la estación, no se marca: ahí un
       cero querría decir de verdad que la pieza no lo está tocando. */
    const bajo = cae(VERT, mat, {}, [], [{ ...tope, h: 230 }]);
    ok('un apoyo que la pieza no alcanza lee cero, pero es legible',
       bajo.pedBlind[0] === false && bajo.pedN[0] === 0);
    ok('y el que trabaja tampoco se marca',
       cae(VERT, mat, {}, [], [tope]).pedBlind[0] === false);
    /* Lo indeterminable no entra en la suma: ni en lo que llevan los apoyos ni
       en la penetración. Un número inventado que además cuadre es peor. */
    ok('un apoyo indeterminable no suma a lo que llevan los apoyos',
       rigido.carried === 0 && Math.abs(rigido.root - rigido.weight) < 1e-9,
       `${rigido.carried.toFixed(4)} N`);
  }

  /* ---- lo que pesa no es una incógnita (X-06) --------------------------
     Una barra recta no tiene estaciones y este modelo no la sabe colgar; lo
     que pesa, en cambio, es densidad por sección por largo. Decir «0.0 N»
     porque no hay nada que resolver era confundir las dos cosas. */
  {
    const recta = E.normalizeModel({ name: 'RECTA', tail: 1700, section: sec, bends: [] });
    const r = cae(recta, mat, {});
    const esperado = E.lineLoad(sec, mat) * 1700;
    ok('una barra recta pesa lo que pesa, aunque no haya nada que resolver',
       r.noDof === true && Math.abs(r.weight - esperado) < 1e-6,
       `${r.weight.toFixed(2)} N`);
    ok('y sin incógnitas todo el peso queda en la raíz',
       r.carried === 0 && Math.abs(r.root - esperado) < 1e-9);
    ok('el empuje de punta también cuenta sin dobleces',
       Math.abs(cae(recta, mat, { g: 0, tip: 40 }).weight - 40) < 1e-9);
  }

  /* LO QUE EL FIXTURE SEMBRADO METE EN LA PIEZA (FIS-10), reescrito el
     2026-09-18 porque la pregunta de antes no era una ley.

     Decía «los apoyos no llevan más que la pieza entera, y la mordaza no tira
     hacia abajo». Lo segundo es falso, y hay una prueba de ello unas líneas más
     arriba: con un tope pegado a la estación, la mordaza tira hacia abajo, y
     eso es la palanca y no un error. Una barra empotrada en la raíz y posada
     sobre SIETE apoyos es hiperestática; que la raíz tire hacia abajo de 3.2 N
     sobre una pieza de 23.7 es un reparto, no una precarga.

     Lo que sí es ley, y es lo que el hallazgo decía de verdad: SEMBRAR NO METE
     FUERZA. Un fixture recién sembrado, sin peso encima, tiene que llevar cero.
     Eso se comprueba directo, sin pasar por la hiperestática.

     Y la cifra del hallazgo, re-medida: con el apoyo medido contra la CARA de
     la cuna, redondear el alto a centésimas mueve el reparto 0.33 N —27.17
     contra 26.84— y no los treinta y tantos de antes. El 47.4 N sobre 23.7 se
     midió con el apoyo en planta y con el conjunto activo decidido por el signo
     de un hueco de 1e-14; no es comparable con esto, y no se compara. */
  {
    const M = E.demoModel();
    const p0 = E.buildPath(M).samples;
    const peds = E.seedPedestals(p0, M.section, 7)
      .map((q, i) => ({ ...q, id: `pd${i + 1}`, name: `P${i + 1}` }));
    const huecos = peds.map(q => Math.abs(E.pedestalFit(p0, M.section, q).gap));
    const peor = Math.max(...huecos);
    ok('lo sembrado nace SIN precarga, no «casi sin»',
       peor < 1e-9, `peor interferencia ${peor.toExponential(2)} mm`);
    const OFF = { ...E.RESTRAINT_DEFAULT, on: false };
    const sinPeso = E.settle(M, [], peds, M.section, OFF, mat,
                             { ...E.LOAD_DEFAULT, on: true, g: 0 });
    ok('  y sin peso encima no lleva nada: sembrar no mete fuerza',
       sinPeso.carried === 0 && sinPeso.ok,
       `apoyos ${sinPeso.carried.toFixed(3)} N · ok=${sinPeso.ok}`);
    const r = E.settle(M, [], peds, M.section, OFF, mat, { ...E.LOAD_DEFAULT, on: true });
    /* Lo que SÍ tiene que cerrar siempre, converja o no: las fuerzas suman. */
    ok('  y con el peso puesto, apoyos y mordaza suman la pieza',
       Math.abs(r.carried + r.root - r.weight) < 1e-6,
       `${r.carried.toFixed(2)} + ${r.root.toFixed(2)} = ${r.weight.toFixed(2)} N`);
    /* Y el redondeo del alto ya no decide el reparto. Era el hallazgo. */
    const ayer = peds.map(q => ({ ...q, h: +q.h.toFixed(2) }));
    const ra = E.settle(M, [], ayer, M.section, OFF, mat, { ...E.LOAD_DEFAULT, on: true });
    /* Era 0.5 N (medido 0.27 N). La demo tiene estaciones de canto y desde el
       2026-12-22 su rigidez es Iy (11 veces Iz): los mismos 5 µm de redondeo del
       alto cuestan 0.73 N. Cuadra con la ley de abajo: el muelle da 6.16 N por
       micra y el redondeo mueve hasta 3.6 µm, así que 1 N sobre siete apoyos es
       menos del 5 % de lo que ese redondeo podría meter en uno solo. */
    ok('  y redondear el alto a centésimas ya no mueve el reparto un newton',
       Math.abs(ra.carried - r.carried) < 1,
       `${ra.carried.toFixed(2)} N redondeado vs ${r.carried.toFixed(2)} N sin redondear`);
  }

  /* LO QUE LA REACCIÓN DE UN APOYO PUEDE PROMETER, medido el 2026-09-19.

     Este bloque existe porque el banco de la carga decía, hasta ese día, que
     «lo que sí se puede contestar es cuánto llevan los apoyos EN TOTAL». No es
     verdad, y no se había medido. La ley que sale en su lugar:

     junto a la mordaza la barra es mucho más rígida que el muelle de contacto,
     así que subir ahí un pedestal δ no la doblega —no hay a dónde ceder— y ese
     δ entra ENTERO en el muelle: la reacción sube κ·δ, o sea 6.16 N por micra.
     Lejos de la mordaza cede antes la barra y el mismo δ casi no se nota.

     De ahí que el TOTAL tampoco sea robusto: es el peso de la pieza más lo que
     el fixture le esté metiendo. Medido en `tools/demo_carga.mjs` §6: con los
     siete altos medidos a ±0.05 mm, el total de los apoyos sale entre 23.1 y
     333.8 N sobre una pieza de 23.7. Y está dicho donde lo lee el taller, en el
     tooltip de la columna Reacción. */
  {
    const M = E.demoModel();
    const p0 = E.buildPath(M).samples;
    const L = p0[p0.length - 1].s;
    const kap = E.CONTACT_K * mat.E * E.sectionI(M.section).Iz / L ** 3;
    const peds = E.seedPedestals(p0, M.section, 7)
      .map((q, i) => ({ ...q, id: `pd${i + 1}`, name: `P${i + 1}` }));
    const OFF = { ...E.RESTRAINT_DEFAULT, on: false };
    const CARGA = { ...E.LOAD_DEFAULT, on: true };
    const corre = (l) => E.settle(M, [], l, M.section, OFF, mat, CARGA);
    const base = corre(peds).carried;
    const sub = (i, d) => corre(peds.map((q, j) => (j === i ? { ...q, h: q.h + d } : q))).carried;
    /* La ley es del apoyo QUE SE SUBE, así que se mira su reacción y no el total:
       al subirlo, los otros seis se reparten el peso de otra manera (hasta 3.8 N
       con las estaciones de canto a Iy) y eso ensuciaba la cifra con δ chicos. */
    const n0 = corre(peds).pedN[0];
    const sub0 = (d) => corre(peds.map((q, j) => (j ? q : { ...q, h: q.h + d }))).pedN[0];
    let peor = 0, lejos = 0;
    for (const d of [0.001, 0.005, 0.01, 0.05]) {
      peor = Math.max(peor, Math.abs((sub0(d) - n0) - kap * d) / (kap * d));
      lejos = Math.max(lejos, Math.abs(sub(6, d) - base));
    }
    ok('junto a la mordaza, subir un apoyo δ mete κ·δ en la pieza: cede el muelle, no la barra',
       peor < 0.005, `error ${(peor * 100).toFixed(2)} % sobre cuatro δ`);
    ok('  y en la punta el mismo δ casi no se nota: ahí cede la barra antes',
       lejos < 1, `${lejos.toFixed(2)} N con δ hasta 0.05 mm`);
    /* Y LA CONSECUENCIA, que es la que hay que poder citar: el total tampoco
       aguanta un alto medido a ojo. Sin esto las dos de arriba se leen como una
       curiosidad del solver en vez de como un límite de lo que se puede
       prometer. */
    const flexo = sub(0, 0.05);
    ok('  así que el TOTAL de los apoyos tampoco es una cifra robusta',
       flexo > 10 * corre(peds).weight,
       `${flexo.toFixed(1)} N con UN apoyo 0.05 mm alto, sobre una pieza de `
       + `${corre(peds).weight.toFixed(1)} N`);
  }


  /* HASTA DÓNDE LLEGA EL SOLVER DE LA CARGA, medido el 2026-09-19.

     El plan arrastraba desde el 09-10 una pregunta al taller —«¿cuántos
     dobleces tiene la pieza más grande? si no pasa de ~30, PERF-01 se cierra
     sin tocar código»— y PERF-01 no está escrito en ningún sitio: nace colgando
     en `8759820`, citado en las preguntas abiertas y sin hallazgo detrás. Esto
     es la medida que debería haber sido su cuerpo.

     Lo que manda es el NÚMERO de dobleces y no lo juntos que vayan: con 15 el
     solver cierra en cuatro vueltas, con 34 en la misma barra necesita 17 y
     tarda casi un segundo —3.8 veces el presupuesto de 250 ms—, y con 45 deja
     de converger. En cambio, con los dobleces quietos en 30 y la barra estirada
     cuatro veces, el coste no se mueve. Las tablas están en
     `tools/demo_escala.mjs`; aquí se clava lo que no depende del reloj de la
     máquina, que son las VUELTAS.

     No se mide en milisegundos a propósito: un banco que falla según lo ocupado
     que esté el PC no es una prueba, es una moneda al aire. */
  {
    const D = E.demoModel();
    const CARGA = { ...E.LOAD_DEFAULT, on: true };
    const ON = { ...E.RESTRAINT_DEFAULT, on: true };
    /* el patrón del demo repetido; `k` reparte los avances, así que `k` ajustado
       mantiene el largo de la barra y `k = 1` la deja crecer */
    const pieza = (n, k) => E.normalizeModel({
      ...D, tail: D.tail * k,
      bends: Array.from({ length: n }, (_, i) =>
        ({ ...E.bendFrom(D.bends[i % D.bends.length]), feed: D.bends[i % D.bends.length].feed * k })),
    });
    const igualLargo = (n) => {
      const obj = D.bends.reduce((a, b) => a + b.feed, 0) + D.tail;
      const c = pieza(n, 1);
      return obj / (c.bends.reduce((a, b) => a + b.feed, 0) + c.tail);
    };
    const asienta = (n, k) => {
      const M = pieza(n, k);
      const P = E.buildPath(M).samples;
      const pins = E.seedPins(P, M.section, 4).map((q, i) => ({ ...q, id: `pn${i}`, name: `A${i}` }));
      const peds = E.seedPedestals(P, M.section, 7).map((q, i) => ({ ...q, id: `pd${i}`, name: `P${i}` }));
      return E.settle(M, pins, peds, M.section, ON, mat, CARGA);
    };
    const s15 = asienta(15, igualLargo(15));
    const s34 = asienta(34, igualLargo(34));
    ok('la pieza del demo se asienta en pocas vueltas',
       s15.ok && s15.iters <= 6, `${s15.iters} vueltas, ok=${s15.ok}`);
    ok('  y con 34 dobleces en la MISMA barra el solver necesita muchas más',
       s34.iters >= 3 * s15.iters, `${s34.iters} contra ${s15.iters}`);
    /* El control. Sin esto, lo de arriba se leería como «los dobleces juntos son
       caros», que es la explicación cómoda y es falsa. */
    const apretada = asienta(30, 0.30), suelta = asienta(30, 1.30);
    ok('  pero con el NÚMERO quieto, juntar los dobleces cuatro veces no lo dispara',
       Math.max(apretada.iters, suelta.iters) <= 2 * s15.iters,
       `${apretada.iters} vueltas con avance de 35 mm, ${suelta.iters} con 150`);
    /* Y el umbral del aviso cae donde lo dejó la medida: 30 es la última cifra
       DENTRO del presupuesto y 34 la primera fuera, así que el aviso sale antes
       de que se note y no cuando ya se notó. Si alguien mueve la constante sin
       volver a medir, esto se entera. */
    ok('  y el umbral del aviso cae entre lo que cabe en el presupuesto y lo que no',
       E.LOAD_SLOW_BENDS >= 30 && E.LOAD_SLOW_BENDS < 34,
       `LOAD_SLOW_BENDS = ${E.LOAD_SLOW_BENDS}`);
  }

  /* LO MISMO CON LOS PINES (FIS-10c), cerrado el 2026-09-19. Quedaba abierto
     desde FIS-10a a propósito: `seedPins()` redondeaba `x` e `y` a centésimas
     por el mismo motivo por el que el fixture redondeaba el alto, y mover el
     sembrado de pines cambia las cifras del amarre, así que era una medición
     aparte y no un arreglo de paso.

     Sin carga no se nota —`restrain()` resuelve geometría, no fuerzas— y con
     carga sí: κ vale 6.16 N por micra y redondear deja hasta ±5 µm. */
  {
    const M = E.demoModel();
    const p0 = E.buildPath(M).samples;
    const pins = E.seedPins(p0, M.section, 4)
      .map((q, i) => ({ ...q, id: `pn${i + 1}`, name: `Pin ${i + 1}` }));
    const huecoDe = (l) => Math.max(...l.map(q => Math.abs(E.pinFit(p0, M.section, q).gap)));
    ok('un pin sembrado nace TOCANDO la barra, no a micras de ella',
       huecoDe(pins) < 1e-9, `peor hueco ${huecoDe(pins).toExponential(2)} mm`);
    const ON = { ...E.RESTRAINT_DEFAULT, on: true };
    const CARGA = { ...E.LOAD_DEFAULT, on: true };
    const sinPeso = E.settle(M, pins, [], M.section, ON, mat, { ...CARGA, g: 0 });
    ok('  y sin peso encima no empuja: sembrar pines tampoco mete fuerza',
       Math.max(0, ...sinPeso.pinN) === 0,
       `pinN ${sinPeso.pinN.map(v => v.toFixed(3)).join(' ')}`);
    /* Y QUE LA CIFRA IMPORTE. Sin esto la prueba de arriba pasaría igual con el
       redondeo puesto en otro sitio: se siembra, se redondea A MANO como se
       hacía hasta ayer, y se mide cuánto cambia el reparto. Medido en la demo:
       el primer pin pasa de 6.25 N a 8.83, o sea 2.58 N —el 41 %— puestos por
       el redondeo y no por la pieza. */
    const ayer = pins.map(q => ({ ...q, x: +q.x.toFixed(2), y: +q.y.toFixed(2) }));
    const fino = E.settle(M, pins, [], M.section, ON, mat, CARGA);
    const gordo = E.settle(M, ayer, [], M.section, ON, mat, CARGA);
    const dif = Math.max(...fino.pinN.map((v, i) => Math.abs(v - gordo.pinN[i])));
    ok('  y redondear su sitio a centésimas SÍ movía el reparto, más de un newton',
       huecoDe(ayer) > 1e-3 && dif > 1,
       `${huecoDe(ayer).toExponential(2)} mm de interferencia · ${dif.toFixed(2)} N`);
  }
}

/* ======================================================================== */
console.log('\n— la caché de formas sujetas —');
/* ARQ-04, solo la fuga: cada modelo abre su ranura en la caché y nada la
   cerraba. Borrar un modelo tiene que llevarse su forma sujeta, y dejar las de
   los que siguen. */
{
  loadModel(E.demoModel());
  const otra = E.newVariant(ST.model, 'otra', '#ff8800', 'v9');
  ST.variants.push(otra);
  const on0 = ST.restraint.on;
  ST.restraint.on = true;
  heldOfVariant(ST.variants[0]);
  heldOfVariant(otra);
  const antes = heldSlots();
  ST.variants = ST.variants.filter(v => v.id !== 'v9');
  heldResult();
  const despues = heldSlots();
  ok('borrar un modelo tira su forma sujeta de la caché',
     antes.includes('v-v9') && !despues.includes('v-v9'), despues.join(' '));
  ok('y deja la de los modelos que siguen', despues.includes(`v-${ST.variants[0].id}`));
  ST.restraint.on = on0;
}
/* Rendimiento, 2026-09-14: la caché va por FIRMA y no por ranura. Lo que se
   vigila aquí no es un número de la pantalla —la forma es la misma— sino
   cuántas veces se resuelve, que es lo que se nota en un PC lento. */
{
  loadModel(E.demoModel()); syncModel(); seedPinsFor(4);
  const on0 = ST.restraint.on;
  ST.restraint.on = true;
  const s0 = heldStats().solves;
  heldResult(); heldOfVariant(ST.variants[0]);
  const s1 = heldStats().solves;
  ok('la activa se resuelve una vez aunque la pidan dos ranuras', s1 - s0 === 1, `${s1 - s0} soluciones`);
  ok('  y las dos reciben la misma forma', heldResult() === heldOfVariant(ST.variants[0]));
  const x0 = ST.pins[0].x;
  ST.pins[0].x = x0 + 2; heldResult();
  ST.pins[0].x = x0; ST.restraint.on = false; heldResult(); ST.restraint.on = true;
  heldResult();
  ok('volver a un estado ya resuelto —deshacer, apagar y encender— no resuelve otra vez',
     heldStats().solves === s1 + 1, `${heldStats().solves - s1} soluciones`);
  for (let i = 0; i < 30; i++) { ST.pins[0].x = x0 + 0.5 * (i + 1); heldResult(); }
  ST.pins[0].x = x0;
  ok('  y la memoria de estados viejos tiene tope',
     heldStats().memo <= heldSlots().length + 8, `${heldStats().memo} guardadas`);
  ST.restraint.on = on0;
}

/* ======================================================================== */
console.log('\n— el fixture sujeta a todos los modelos —');
/* Reportado por el taller: con dos modelos y el amarre o la carga puestos, el
   segundo atravesaba los pines y los pedestales. Medido el 2026-09-14 sobre la
   demo con su fixture sembrado: un modelo con el doblez 3 abierto 4° se metía
   34.7 mm en un pedestal con solo los pines —el amarre ignoraba los pedestales—
   y 16.2 mm con pines y peso —los contactos se congelaban sobre la barra libre
   y se quedaban atrás—. En una barrida de 270 casos, 149 atravesaban algo más de
   un milímetro y el peor 82 mm. */
{
  loadModel(E.demoModel()); syncModel();
  seedFixture(); seedPinsFor(4);
  const on0 = { r: ST.restraint.on, l: ST.load.on };
  const B = E.cloneVariant(ST.variants[0], 'B', '#3FD68C', 'vB');
  B.deltas[3].angle = 4;
  ST.variants.push(B);
  const tol = ST.model.tol.point;
  /* Medido como la tabla, sobre la barra sujeta colocada donde de verdad está. */
  const dentro = v => {
    const P = placeMatrix().multiply(E.anchorTransform(E.effectiveModel(v), refModelFree(), ST.anchor));
    const p = E.placePath(P, E.buildPath(heldOfVariant(v).model).samples);
    return E.worstPenetration(p, ST.model.section, ST.restraint.on ? ST.pins : [], ST.fixture);
  };
  for (const [r, l, como] of [[true, false, 'con los pines'], [false, true, 'con el peso'],
                              [true, true, 'con pines y peso']]) {
    ST.restraint.on = r; ST.load.on = l;
    const d = dentro(B);
    ok(`un segundo modelo ${como} no atraviesa el fixture`, d <= tol, `${d.toFixed(2)} mm`);
    ok(`  ni lo dice como choque, porque cabe`, heldOfVariant(B).clash.length === 0);
    ok(`  y el modelo para el que se sembró sigue sin tocarlo ${como}`,
       dentro(ST.variants[0]) <= tol && heldOfVariant(ST.variants[0]).clash.length === 0);
  }

  /* EL BARRIDO DE 270, rehecho el 2026-09-18 contra el apoyo medido como cara.
     Son los 15 dobleces × 9 desviaciones × 2 signos que se midieron el
     2026-09-14: entonces 149 de los 270 atravesaban algo más de un milímetro y
     el peor se metía 82 mm. Se deja aquí porque el modelo del apoyo cambió
     entero y un número de evidencia que nadie vuelve a medir es un número que
     ya no se sabe si es verdad. Cuesta unos segundos; corre una vez. */
  {
    ST.restraint.on = true; ST.load.on = true;
    const V = E.cloneVariant(ST.variants[0], 'S', '#888888', 'vSweep');
    ST.variants.push(V);
    let peor = 0, mudos = 0, avisados = 0, casos = 0, peorAvisado = 0;
    for (let k = 0; k < V.deltas.length; k++) {
      for (const da of [-8, -6, -4, -2, 2, 4, 6, 8, 12]) {
        V.deltas.forEach(d => { d.angle = 0; });
        V.deltas[k].angle = da;
        casos++;
        const d = dentro(V);
        if (d > peor) peor = d;
        if (d <= tol) continue;
        /* No cabe. Lo único que no vale es que no lo diga. */
        if (heldOfVariant(V).clash.length) { avisados++; peorAvisado = Math.max(peorAvisado, d); }
        else mudos++;
      }
    }
    ST.variants = ST.variants.filter(v => v.id !== 'vSweep');
    /* LO QUE SE PROMETE NO ES «TODOS CABEN», y esa distinción es de FIS-08: hay
       piezas que NO caben en un fixture, y eso es una respuesta y no un fallo.
       Lo que no puede pasar es que una que no cabe se dibuje como si cupiera.
       De los 135 casos, 4 no caben —el peor se mete 82 mm en un pedestal— y los
       4 salen en la lista de choques. Eran 3 hasta el 2026-09-19: el cuarto
       aparece porque los pines sembrados dejaron de redondear su sitio
       (FIS-10c) y la pieza sujeta se posa unas micras distinta.
       Hasta el 2026-09-18 no salía ninguno: `gap` se topa cuando la barra se
       mete más que el radio de su sección, 21 mm en esta, y por encima de eso
       el aviso era mudo (ver `PedFit.deep`). */
    ok('ningún modelo atraviesa el fixture sin que se diga',
       mudos === 0,
       `${casos} casos · ${avisados} no caben y lo dicen · ${mudos} mudos · `
       + `peor ${peor.toFixed(2)} mm`);
    /* Y QUE EL BARRIDO ENCUENTRE ALGO. Sin esto la prueba de arriba pasa en
       vacío: quitando `PedFit.deep` la penetración ni se mide —el peor de los
       135 baja de 82.30 mm a 0.99— y «0 mudos de 0 que no caben» sale verde sin
       haber probado nada. Comprobado quitándolo a mano el 2026-09-18. */
    ok('  y el barrido encuentra de verdad piezas que no caben',
       avisados > 0 && peorAvisado > 10,
       `${avisados} avisadas · peor ${peorAvisado.toFixed(1)} mm`);
  }

  /* Y el que NO cabe lo tiene que decir. Con el doblez 6 abierto 16° la barra
     se va a donde están los pedestales y los atraviesa: ninguna deformación
     elástica la devuelve al otro lado de una chapa.

     ERA 8° HASTA EL 2026-09-18 y era un pin el que chocaba. Con el apoyo medido
     contra la cara de la cuna y no en planta, esa pieza SÍ entra: se queda con
     0.61 mm metidos, que caben en la tolerancia de punto. Decir que choca
     cuando entra sería tan malo como lo contrario, así que la prueba se muda al
     caso que de verdad no cabe, y de paso pasa a comprobar el aviso por
     PEDESTAL, que es el que estaba ciego: `gap` se topa cuando la barra se mete
     más que el radio de su sección —21 mm en esta— y con 16° la barra entra 90.
     Sin `PedFit.deep` esto salía como «no choca con nada». */
  /* Este caso se escribió con la pieza de canto (la de antes del cero nuevo):
     rx -90° sobre el pivote 0 deshace ZERO_ROT y la deja como entonces. Se
     resiembra el fixture para esa colocación. */
  const colocaOrig = ST.place;
  ST.place = { ...E.PLACE_DEFAULT, rx: -90 };
  ST.restraint.on = on0.r; ST.load.on = on0.l;
  seedFixture(); seedPinsFor(4);
  ST.restraint.on = true; ST.load.on = false;
  const C = E.cloneVariant(ST.variants[0], 'C', '#F0A02E', 'vC');
  C.deltas[6].angle = 16;
  ST.variants.push(C);
  const cl = heldOfVariant(C).clash;
  ok('un modelo que no cabe dice contra qué apoyo choca y cuánto se mete',
     cl.length > 0 && cl[0].depth > tol && Number.isInteger(cl[0].k),
     cl.map(c => `${c.pin ? 'pin' : 'ped'}${c.k} ${c.depth.toFixed(1)}`).join(' · '));
  ok('  y lo dice aunque se meta más que el radio de la sección, que es donde el hueco se topa',
     cl[0].depth > 30, `${cl[0].depth.toFixed(1)} mm`);
  ok('  el peor primero', cl.every((c, i) => !i || cl[i - 1].depth >= c.depth));
  ok('  y con todo apagado no hay fixture contra el que chocar',
     (() => { ST.restraint.on = false; return heldOfVariant(C).clash.length === 0; })());

  ST.variants = ST.variants.filter(v => v.id !== 'vB' && v.id !== 'vC');
  ST.place = colocaOrig;
  ST.restraint.on = on0.r; ST.load.on = on0.l;
}

/* ======================================================================== */
console.log('\n— atributos de los paneles —');
/* Los manejadores de `change` y `click` reparten por el NOMBRE del atributo
   data-*, y el primero que lo reconoce se lo queda. Dos paneles que emiten el
   mismo nombre para cosas distintas no dan ningún error: uno de los dos deja de
   funcionar en silencio. Pasó con `data-mc` —columna de máquina y color de
   cota— y el color de las cotas estuvo muerto sin que nada lo dijera (ARQ-02).
   Los que se comparten A PROPÓSITO van en la lista, cada uno con su porqué: la
   prueba no prohíbe compartir, obliga a decidirlo y a escribirlo. */
{
  const COMPARTIDOS = {
    a: 'acciones: un solo despachador, y el valor dice cuál',
    k: 'subclave de campo: va siempre con otro atributo que dice de quién es',
    r: 'fila por doblez: las tablas de modelo, puntos, desviación y compensación la usan igual',
    cell: 'celda derivada: nadie la despacha, focus.ts solo la busca para reescribirla',
    c: 'ST.comp: las guardas del lazo se editan desde Umbrales con el mismo manejador que en Compensar',
    t: 'pestañas (click, solo dentro de #tabs) y tolerancias (change, solo type=number): ni el evento ni el elemento coinciden',
    dr: 'abrir un cajón: shell.ts lo emite en la barra de menús y en el ☰, left.ts en el menú del teléfono y en su botón de volver. Un solo despachador y un solo significado: el valor es el cajón',
    md: 'modos de trabajo: shell.ts los pinta en la cabecera y left.ts repite Compensar en el cajón ☰ del teléfono (donde no cabe en la cabecera). Un solo despachador y un solo significado: el valor es el modo',
    blk: 'bloques numerados de Por ángulos (ang1..3) y Por puntos (pt1..3): solo marcan el bloque, nadie los despacha, y los dos métodos no se pintan a la vez',
  };
  const dir = new URL('./src/panels/', import.meta.url);
  const quien = {};
  for (const f of readdirSync(dir).filter(x => x.endsWith('.ts'))) {
    /* sin comentarios: focus.ts nombra atributos para explicarlos, no los emite */
    const src = readFileSync(new URL(f, dir), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const a of new Set([...src.matchAll(/data-([a-z]+)=/g)].map(m => m[1]))) {
      (quien[a] = quien[a] || []).push(f);
    }
  }
  const choques = Object.entries(quien).filter(([a, fs]) => fs.length > 1 && !COMPARTIDOS[a]);
  ok('ningún atributo data-* lo emiten dos paneles sin haberlo decidido', !choques.length,
     choques.map(([a, fs]) => `data-${a}: ${fs.join(', ')}`).join(' · '));
  const sobran = Object.keys(COMPARTIDOS).filter(a => !(quien[a] && quien[a].length > 1));
  ok('y la lista de compartidos no guarda nombres que ya no se comparten', !sobran.length,
     sobran.join(' '));
}

/* ======================================================================== */
console.log('\n— la rigidez de rodado, un solo número —');
/* El amarre (`restrain()`, engine/pins.ts) y la carga (`settle()`,
   engine/load.ts) reparten la corrección entre ángulo y rodado, y el rodado
   cede más que el ángulo por un factor. Ese factor tiene que ser EL MISMO en
   los dos: si no, las dos pantallas describen dos barras distintas y ninguna lo
   dice. Estuvo tecleado a mano en cada archivo, con un comentario en cada uno
   prometiendo que el otro usaba lo mismo. La respuesta de C.5 va a cambiarlo, y
   ese es justo el día en que se toca un archivo y se olvida el otro.

   Esto NO clava la física —el valor es un factor de juicio y puede cambiar—:
   clava que haya un solo sitio donde cambiarlo. */
{
  ok('ROT_STIFF_FAC existe y hoy vale 0.5, el factor de juicio en circulación',
     E.ROT_STIFF_FAC === 0.5, `vale ${E.ROT_STIFF_FAC}`);
  ok('  y es un muelle de verdad: positivo y no más rígido que el del ángulo',
     E.ROT_STIFF_FAC > 0 && E.ROT_STIFF_FAC <= 1);
  for (const f of ['pins.ts', 'load.ts']) {
    /* sin comentarios: los dos archivos NOMBRAN el factor para explicarlo */
    const src = readFileSync(new URL('./src/engine/' + f, import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const lineas = src.split('\n').filter(l => l.includes('if (doRot)'));
    ok(`  ${f} reparte el rodado en una sola línea`, lineas.length === 1,
       `${lineas.length} líneas con if (doRot)`);
    ok(`  y la escribe con ROT_STIFF_FAC, no con un número suelto`,
       lineas.length === 1 && lineas[0].includes('ROT_STIFF_FAC'),
       (lineas[0] || '').trim());
  }
}

/* ======================================================================== */
console.log('\n— el eje a STEP —');
/* El .stp es el ÚNICO archivo que sale de aquí con geometría dentro, y sale con
   curvas exactas: `LINE` y `CIRCLE` recortadas, no la malla del 3D. La malla
   viene de `buildPath()`, que parte cada arco en PATH_SEG = 12 tramos; un arco
   de 90° con R = 150 mm da 0.32 mm de flecha por tramo, o sea un tercio de la
   tolerancia de punto regalado antes de medir nada.

   Hay que sujetar dos cosas distintas:

   1) que `centreSegments()` describa LA MISMA barra que `buildPath()`. Son dos
      recorridos del modelo y tienen que coincidir; el día que alguien toque uno
      y no el otro, esto falla aquí y no en el taller.
   2) que el texto sea un archivo STEP y no una cadena con pinta de serlo: toda
      referencia `#n` resuelta, ids sin hueco ni repetido, unidades declaradas,
      y el bloque de comentario cerrado una sola vez. */
{
  const dist2 = (a, b) => a.distanceTo(b);
  /* Distancia de un punto al tramo, con el arco en la MISMA parametrización que
     se escribe en el archivo: si `arcPointAt()` mintiera, mentiría aquí. */
  const alTramo = (s, p) => {
    if (s.kind === 'line') {
      const d = s.p1.clone().sub(s.p0);
      const L2 = d.lengthSq();
      if (!(L2 > 0)) return dist2(p, s.p0);
      let t = p.clone().sub(s.p0).dot(d) / L2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      return dist2(p, s.p0.clone().addScaledVector(d, t));
    }
    if (!(s.radius > 0) || !(s.theta > 0)) return dist2(p, s.p0);
    const bi = s.z.clone().cross(s.ref);
    const v = p.clone().sub(s.ctr);
    let t = Math.atan2(v.dot(bi), v.dot(s.ref));
    if (t < 0) t += 2 * Math.PI;
    if (t > s.theta) t = (t - s.theta < 2 * Math.PI - t) ? s.theta : 0;
    return dist2(p, E.arcPointAt(s, t));
  };

  /* Una pieza que toca todo lo que el archivo tiene que saber escribir: rodado,
     torsión, y un doblez de radio cero (un pliegue), que es geometría que NO
     puede salir —un `CIRCLE` de radio 0 no es válido— y tiene que contarse. */
  const duro = E.normalizeModel({
    name: "Soporte nº3 'A'",
    section: { kind: 'rect', width: 40, thickness: 12 },
    tail: 180,
    bends: [
      { feed: 220, rot: 0, angle: 35, radius: 40, twist: 6, twistLen: 60 },
      { feed: 260, rot: 90, angle: 62, radius: 40, twist: 0, twistLen: 0 },
      { feed: 180, rot: -35, angle: 28, radius: 0, twist: 0, twistLen: 0 },
      { feed: 240, rot: 0, angle: 95, radius: 55, twist: 0, twistLen: 0 },
    ],
  });

  for (const [nombre, mod] of [['demo', E.demoModel()], ['dura', duro]]) {
    const segs = E.centreSegments(mod);
    const path = E.buildPath(mod);

    ok(`${nombre}: un tramo por recta y por arco, más la cola`,
       segs.length === mod.bends.length * 2 + 1, `${segs.length} tramos`);

    /* (1) el acuerdo con buildPath: toda muestra cae sobre algún tramo */
    let peor = 0;
    for (const q of path.samples) {
      let d = Infinity;
      for (const s of segs) d = Math.min(d, alTramo(s, q.p));
      peor = Math.max(peor, d);
    }
    ok('  toda muestra de buildPath() cae sobre un tramo exacto',
       peor < 1e-6, `peor ${peor.toExponential(2)} mm`);

    const largo = segs.reduce((a, s) =>
      a + (s.kind === 'line' ? s.len : s.radius * s.theta), 0);
    ok('  y las longitudes suman la longitud desarrollada',
       Math.abs(largo - E.developedLength(mod)) < 1e-9,
       `${largo.toFixed(6)} vs ${E.developedLength(mod).toFixed(6)} mm`);

    /* (2) el sentido del recorte: .T. barre de 0 a θ alrededor de +z desde
       `ref`. Si el extremo no cayera en p1, el CAD dibujaría el arco
       COMPLEMENTARIO —el de 360−θ— y la pieza saldría del revés sin que nadie
       lo notase mirando la pantalla de aquí, que está bien. */
    let ext = 0;
    for (const s of segs) {
      if (s.kind !== 'arc' || !(s.radius > 0)) continue;
      ext = Math.max(ext, dist2(E.arcPointAt(s, 0), s.p0),
                          dist2(E.arcPointAt(s, s.theta), s.p1));
    }
    ok('  el arco recortado de 0 a θ empieza en p0 y acaba en p1',
       ext < 1e-9, `peor extremo ${ext.toExponential(2)} mm`);
  }

  const meta = { name: duro.name, build: 'abc1234', date: '2026-09-20T10:00:00' };

  /* ------------------------------------------------------------ el SOLIDO
     Lo que de verdad se lleva un CAD. Un STEP de alambre lo abre FreeCAD y lo
     IGNORA SolidWorks, asi que la geometria de referencia sola no vale como
     entrega. Aqui solo se puede comprobar la estructura del texto; que el
     solido cierre y encierre el volumen que toca lo comprueba
     `tools/check_step_freecad.py` con un nucleo geometrico de verdad.

     La cuenta de caras no es decorativa: es CUATRO por tramo del eje —un lado
     de la seccion cada una— por cada casco, mas las dos tapas. Si alguna vez
     sale otra cosa, o falta una cara o sobra, y un casco al que le falta una
     cara no es un solido. */
  {
    const llana = E.normalizeModel({
      name: 'llana', section: { kind: 'rect', width: 40, thickness: 12 }, tail: 200,
      bends: [{ feed: 300, rot: 0, angle: 90, radius: 60, twist: 0, twistLen: 0 }],
    });
    const noLlana = E.solidBlocker(llana);
    ok('una pieza normal sale con solido', noLlana === null,
       noLlana ? noLlana.code + ': ' + noLlana.why : '');
    const t = E.stepText(llana, meta);
    ok('  y el archivo lo declara como ADVANCED_BREP_SHAPE_REPRESENTATION',
       t.includes('ADVANCED_BREP_SHAPE_REPRESENTATION('));
    ok('  con un MANIFOLD_SOLID_BREP sobre un CLOSED_SHELL',
       /MANIFOLD_SOLID_BREP\('barra',#\d+\)/.test(t) && t.includes('CLOSED_SHELL('));
    const shell = t.match(/CLOSED_SHELL\('',\(([^)]*)\)\)/);
    const nseg = E.centreSegments(llana).length;
    ok('  y cuatro caras por tramo mas las dos tapas',
       !!shell && shell[1].split(',').length === nseg * 4 + 2,
       shell ? `${shell[1].split(',').length} caras para ${nseg} tramos` : '');
    ok('  el archivo dice el volumen que le toca, para poder contrastarlo',
       t.includes('volumen esperado (Pappus) = '
         + (E.sectionArea(llana.section) * E.developedLength(llana)).toFixed(6)));

    /* hueca: el mismo casco otra vez por dentro, y las tapas siguen siendo dos */
    const tubo = E.normalizeModel({ ...llana, name: 'tubo',
      section: { kind: 'round', width: 30, thickness: 30, wall: 3 } });
    const tt = E.stepText(tubo, meta);
    const sh2 = tt.match(/CLOSED_SHELL\('',\(([^)]*)\)\)/);
    ok('  un tubo lleva los dos cascos, el de fuera y el del hueco',
       !!sh2 && sh2[1].split(',').length === nseg * 8 + 2,
       sh2 ? `${sh2[1].split(',').length} caras` : '');
    ok('  y sus codos son TOROS de verdad, no una malla',
       tt.includes('TOROIDAL_SURFACE('));
    ok('  mientras que en rectangular los codos son cilindros y planos',
       t.includes('CYLINDRICAL_SURFACE(') && !t.includes('TOROIDAL_SURFACE('));

    /* ---- cuando NO se puede, se dice por que y se manda la referencia ---- */
    const casos = [
      ['con torsion y seccion no redonda',
       { ...llana, bends: [{ ...llana.bends[0], twist: 5 }] }, 'torsion', 'twist'],
      ['con un doblez de radio cero, que es un pliegue',
       { ...llana, bends: [{ ...llana.bends[0], radius: 0 }] }, 'radio cero', 'kink'],
      ['con una recta negativa, que es un avance corto',
       { ...llana, bends: [{ ...llana.bends[0], feed: 10 }] }, 'longitud negativa', 'neg'],
    ];
    for (const [que, raw, motivo, codigo] of casos) {
      const m = E.normalizeModel(raw);
      const b = E.solidBlocker(m);
      /* el CODIGO es para la pantalla y el TEXTO para el archivo: se comprueban
         los dos, porque son los dos sitios donde acaba el motivo */
      ok(`  ${que}: no hay solido, y se dice por que`,
         !!b && b.why.includes(motivo) && b.code === codigo,
         b ? b.code + ': ' + b.why : 'null');
      const x = E.stepText(m, meta);
      ok('    el archivo no finge llevarlo',
         !x.includes('ADVANCED_BREP_SHAPE_REPRESENTATION('));
      ok('    y el motivo va en el encabezado, no solo en el codigo',
         x.includes('SIN SOLIDO (') && x.includes(motivo));
      ok('    pero el perfil vuelve: sin solido, hay algo que barrer',
         x.includes("GEOMETRIC_CURVE_SET('perfil'"));
    }
    /* ---- la COLA A CERO si sale con solido, y costo una pieza real ----

       Aqui se pedia que TODA recta fuera `> 0`, o sea que un cero bloqueaba
       igual que un negativo. La pieza 240-_M1 del taller --22 dobleces, seccion
       46.58 x 7.28-- tiene su recta mas corta en 11.685 mm y ninguna negativa:
       lo que valia cero era la COLA, porque la pieza acaba justo en la
       tangencia del ultimo codo. Eso es un corte al final del doblez y se
       fabrica; salia del boton sin solido. Con el arreglo salen 174 caras, y
       OCCT las lee validas y cerradas con 822582.079305 mm3 contra los
       822582.079654 de Pappus: 4.24e-10 relativo.

       El tramo de cola desaparece del archivo por degenerado, asi que el casco
       lleva una frontera menos: la cuenta de caras va sobre los tramos VIVOS y
       no sobre `centreSegments()`. */
    {
      const pegada = E.normalizeModel({ ...llana, name: 'pegada',
        tail: E.trimOf(llana.bends[llana.bends.length - 1]) });
      ok('  una cola de longitud cero no es un defecto: acaba en la tangencia',
         Math.abs(E.tailStraight(pegada)) < 1e-9,
         `cola ${E.tailStraight(pegada).toExponential(2)} mm`);
      const noPegada = E.solidBlocker(pegada);
      ok('    y por lo tanto sale CON solido', noPegada === null,
         noPegada ? noPegada.code + ': ' + noPegada.why : '');
      const tp = E.stepText(pegada, meta);
      const vivos = E.centreSegments(pegada).filter(x => x.kind === 'line'
        ? x.len > 1e-9 : (x.radius > 1e-9 && x.theta > 1e-9));
      const sh = tp.match(/CLOSED_SHELL\('',\(([^)]*)\)\)/);
      ok('    con cuatro caras por tramo VIVO mas las dos tapas',
         !!sh && sh[1].split(',').length === vivos.length * 4 + 2,
         `${sh ? sh[1].split(',').length : 0} caras para ${vivos.length} vivos`
         + ` de ${E.centreSegments(pegada).length} tramos`);
      ok('    y el archivo dice que omitio el tramo de cola',
         tp.includes('1 tramo(s) degenerado(s) omitido(s)'));
    }

    ok('  con solido el perfil suelto NO sale: no hay nada que barrer',
       !t.includes("GEOMETRIC_CURVE_SET('perfil'"));
    ok('  pero el eje y los PI se quedan, que son las referencias',
       t.includes("GEOMETRIC_CURVE_SET('eje'") && t.includes("GEOMETRIC_CURVE_SET('PI'"));
  }

  /* ---------------------------------------------------- el texto del .stp */
  const txt = E.stepText(duro, meta);

  ok('el archivo abre y cierra como un ISO-10303-21',
     txt.startsWith('ISO-10303-21;\nHEADER;')
     && txt.trimEnd().endsWith('END-ISO-10303-21;'));
  ok('  lleva las dos secciones, HEADER y DATA',
     /\nDATA;\n/.test(txt) && (txt.match(/\nENDSEC;\n/g) || []).length === 2);

  /* ids: definidos una vez, sin huecos, y toda referencia resuelta */
  const def = [...txt.matchAll(/^#(\d+)=/gm)].map(m => +m[1]);
  const set = new Set(def);
  ok('  cada entidad se define una sola vez y los ids van de 1 a N sin hueco',
     set.size === def.length && Math.min(...def) === 1 && Math.max(...def) === def.length,
     `${def.length} entidades`);
  const cuerpo = txt.slice(txt.indexOf('\nDATA;'));
  const huerfanas = [...new Set([...cuerpo.matchAll(/#(\d+)/g)].map(m => +m[1]))]
    .filter(n => !set.has(n));
  ok('  no queda ninguna referencia colgando', huerfanas.length === 0,
     huerfanas.slice(0, 5).map(n => '#' + n).join(' '));

  /* las unidades: lo que un STL no puede decir, y por eso llega a media escala */
  /* El nombre de la entidad de representación, entero y con `SHAPE_` en medio.
     No es puntillismo de norma: el 2026-09-20 salió como
     `GEOMETRICALLY_BOUNDED_WIREFRAME_REPRESENTATION`, que no existe en AP214, y
     el archivo pasaba TODAS las comprobaciones de esta tanda —sintaxis, ids,
     referencias— mientras FreeCAD 1.1 contestaba «No shapes found in file». Un
     nombre que el lector no reconoce no es un error de sintaxis: es una entidad
     que se ignora, y con ella se va lo que colgaba de `SHAPE_DEFINITION_
     REPRESENTATION`, o sea el archivo entero. Lo caro de ese fallo es que se ve
     en el CAD del taller y no aquí. */
  ok('  la representación es GEOMETRICALLY_BOUNDED_WIREFRAME_SHAPE_REPRESENTATION',
     txt.includes('GEOMETRICALLY_BOUNDED_WIREFRAME_SHAPE_REPRESENTATION('));
  ok('  y cuelga de un SHAPE_DEFINITION_REPRESENTATION, o no la lee nadie',
     /SHAPE_DEFINITION_REPRESENTATION\(#\d+,#\d+\)/.test(txt));
  /* Un BOM delante de `ISO-10303-21;` rompe el analizador de OCCT por la línea 2
     («unexpected QUID»). El texto sale por Blob y no lleva BOM; esto es para que
     nadie se lo ponga guardándolo desde otro sitio. */
  ok('  el archivo empieza por I, sin BOM delante',
     txt.charCodeAt(0) === 73);

  ok('  declara milímetros y radianes DENTRO del archivo',
     txt.includes('SI_UNIT(.MILLI.,.METRE.)') && txt.includes('SI_UNIT($,.RADIAN.)'));
  ok('  y lleva el sello de compilación, que distingue dos copias iguales',
     txt.includes("'BARCOMP abc1234'"));

  /* los grupos con nombre: son LAS REFERENCIAS que se piden al abrirlo en CAD */
  for (const g of ['eje', 'PI', 'perfil']) {
    ok(`  el grupo «${g}» sale con nombre`, txt.includes(`GEOMETRIC_CURVE_SET('${g}'`));
  }
  for (const n of ['recta 1', 'arco 1', 'cola', 'PI 2']) {
    ok(`  el tramo «${n}» va rotulado`, txt.includes(`'${n}'`));
  }

  /* --------------------------------------------------- utilizable, no solo
     mirable. Las tres cosas de aquí abajo no cambian una cifra de la geometría
     y deciden si el archivo SIRVE. Salieron de abrirlo en FreeCAD 1.1, no de
     leer la norma, y ninguna se ve en el texto:

     · con UNA sola raíz, OCCT entrega un compuesto con el eje, el perfil y los
       PI mezclados: no hay objeto «perfil» que darle al diálogo de barrido;
     · con los tramos sueltos, la trayectoria hay que clicarla arista por arista
       —31 en la demo— en vez de una vez;
     · con `.PARAMETER.` como representación maestra, el lector calcula los
       extremos en vez de usar los puntos compartidos, y el perfil redondo salía
       ABIERTO por 6.87e-07 mm: un hilo abierto no se puede barrer. */
  const raices = (txt.match(/SHAPE_DEFINITION_REPRESENTATION\(/g) || []).length;
  ok('  sale una raíz por grupo, no todo en un compuesto mezclado',
     raices === 3, `${raices} raíces`);
  ok('  y cada grupo es un PRODUCT con su nombre, que es lo que se lee en el CAD',
     ["PRODUCT('eje','eje'", "PRODUCT('perfil','perfil'", "PRODUCT('PI','PI'"]
       .every(x => txt.includes(x)));

  /* el eje, un hilo: un COMPOSITE_CURVE con todos los tramos y el último
     `.DISCONTINUOUS.`, que es como se declara una curva ABIERTA */
  const comp = txt.match(/COMPOSITE_CURVE\('eje',\(([^)]*)\)/);
  ok('  el eje sale como UN hilo y no como tramos sueltos', !!comp);
  /* nueve tramos tiene la pieza; ocho entran, porque el pliegue de radio cero
     no es geometria y se queda fuera. El hilo sigue siendo UNO: al quitarlo, sus
     vecinos se tocan, que es justo lo que dice `centreSegments()`. */
  ok('    con los ocho tramos que sobreviven al pliegue de radio cero',
     !!comp && comp[1].split(',').length === 8,
     comp ? `${comp[1].split(',').length} tramos` : '');
  ok('    y declarado ABIERTO: el último tramo es .DISCONTINUOUS.',
     (txt.match(/COMPOSITE_CURVE_SEGMENT\(\.DISCONTINUOUS\./g) || []).length === 1);
  const perfilCC = txt.match(/COMPOSITE_CURVE\('perfil',\(([^)]*)\)/);
  ok('  y el perfil sale CERRADO —ningún tramo suyo es .DISCONTINUOUS.—,',
     !!perfilCC && perfilCC[1].split(',').length === 4,
     perfilCC ? `${perfilCC[1].split(',').length} lados` : 'sin perfil');
  ok('    porque un hilo abierto no se puede barrer para sacar el sólido',
     !!perfilCC);

  /* los tramos vecinos comparten la ENTIDAD del punto de unión, no dos
     entidades con las mismas cifras: así la continuidad es exacta */
  const trims = [...txt.matchAll(/TRIMMED_CURVE\('(recta|arco|cola)[^']*',#\d+,\(#(\d+),[^)]*\)[^(]*\(#(\d+),/g)];
  ok('  los tramos del eje encadenan compartiendo el punto de unión',
     trims.length === 8 && trims.every((m, i) => i === 0 || m[2] === trims[i - 1][3]),
     `${trims.length} tramos`);

  /* la representación maestra y la incertidumbre: las dos juntas son lo que
     hace que el lector cosa la costura en vez de dejar el hilo abierto */
  ok('  los recortes son .CARTESIAN., no .PARAMETER.',
     !txt.includes('.PARAMETER.)') && txt.includes('.T.,.CARTESIAN.)'));
  ok('  y la incertidumbre declarada es 1 µm, no 0.1 nm',
     txt.includes('LENGTH_MEASURE(1.E-06)'));

  /* el nombre de la pieza lleva una comilla y una «º»: sin escapar, el archivo
     se parte por la mitad y el fallo aparece en el CAD del taller, no aquí */
  ok('  la comilla del nombre va doblada y la «º» en \\X2\\',
     txt.includes("Soporte n\\X2\\00BA\\X0\\3 ''A''"));

  /* el comentario con la tabla: se cierra UNA vez, antes de la primera entidad */
  const cierre = txt.indexOf('*/');
  ok('  el bloque de comentario cierra una sola vez y antes de los datos',
     cierre > 0 && cierre < txt.indexOf('\n#1=')
     && (txt.match(/\*\//g) || []).length === 1);
  ok('  y lleva la tabla de dobleces, que es la información que el CAD no guarda',
     txt.includes('twistLen(mm)') && txt.includes('longitud desarrollada'));

  /* el pliegue de radio cero: fuera del archivo y CONTADO, no escondido */
  ok('  el doblez de radio cero no sale como CIRCLE inválido',
     !/CIRCLE\('',#\d+,0\.0\)/.test(txt));
  ok('  y el archivo dice cuántos tramos se quedaron fuera',
     txt.includes('1 tramo(s) degenerado(s) omitido(s)'));

  /* la torsión NO viaja: barrer el perfil daría la pieza sin retorcer, y el
     archivo tiene que decirlo él, porque quien lo abra no va a preguntar */
  ok('  con torsión, el encabezado avisa de que el barrido saldría sin retorcer',
     txt.includes('ATENCION: la pieza lleva torsion'));
  const liso = E.normalizeModel({ ...duro, bends: duro.bends.map(b => ({ ...b, twist: 0 })) });
  ok('  y sin torsión dice que el barrido sí reproduce la pieza',
     E.stepText(liso, meta).includes('sin torsion: barrer el perfil'));

  /* reproducible: el reloj se inyecta, no se lee. Dos exportaciones del mismo
     modelo tienen que dar el MISMO archivo o no se pueden comparar */
  ok('  el mismo modelo da el mismo archivo byte a byte',
     E.stepText(duro, meta) === txt, `${(txt.length / 1024).toFixed(1)} KB`);
}

/* ======================================================================== */
console.log('\n— medir por ángulos —');
{
  /* La convención: interno = 180 − |ángulo de doblez|, sin importar el rodado
     ni el lado. Un 90 es un 90 y un 30 deja las rectas a 150. */
  const mk = (bends) => E.normalizeModel({ name: 'ANG', tail: 100, bends });
  const A = mk([
    { feed: 100, rot: 0, angle: 90, radius: 20 },
    { feed: 120, rot: 90, angle: 30, radius: 20 },     // de canto
    { feed: 110, rot: 0, angle: -45, radius: 20 },     // sigue de canto: el eje se sostiene
    { feed: 130, rot: -90, angle: -60, radius: 20 },   // de plano y negativa
    { feed: 140, rot: 0, angle: 0, radius: 20 },       // recto
  ]);
  const I = E.internalAngles(A);
  ok('interno = 180 − |ángulo|: 90→90, 30→150, −45→135, −60→120, 0→180',
     [90, 150, 135, 120, 180].every((v, i) => Math.abs(I[i] - v) < 1e-12), I.join(' '));

  let rt = 0;
  for (const nom of [90, 30, -45, -60, 0, 170, -170, 180, 200, -200, 12.3]) {
    const n = E.wrapTurn(nom);
    for (const d of [-3, -0.5, 0, 0.7, 4]) {
      const int = 180 - Math.abs(n) + d;
      if (int < 0 || int > 180) continue;
      const b = E.bendFromInternal(int, nom);
      rt = Math.max(rt, Math.abs((180 - Math.abs(E.wrapTurn(b))) - int));
    }
    rt = Math.max(rt, Math.abs(E.bendFromInternal(180 - Math.abs(n), nom) - nom));
  }
  ok('ida y vuelta interno ↔ doblez exacta, también en la rama negativa', rt < 1e-9,
     `error máx ${rt.toExponential(2)}`);
  ok('la vuelta conserva el SIGNO del nominal: −60 con 118 interno da −62',
     Math.abs(E.bendFromInternal(118, -60) + 62) < 1e-12);
  ok('y la VUELTA: un nominal de 200 (=−160) medido igual sigue siendo 200, no −160',
     Math.abs(E.bendFromInternal(20, 200) - 200) < 1e-12);
  ok('un recto se toma positivo', Math.abs(E.bendFromInternal(178, 0) - 2) < 1e-12);
  ok('un interno fuera de [0, 180] se topa: no voltea el doblez',
     E.bendFromInternal(190, 30) === 0 && E.bendFromInternal(-5, 30) === 180);

  /* una estación de canto que alignBranch() dejó en la rama negativa: la
     pieza por ángulos se queda en ella y no hay nada que volver a voltear */
  const Mb = E.alignModelBranch(mk([{ feed: 100, rot: -89.65, angle: -40, radius: 20 },
                                    { feed: 100, rot: 0, angle: 25, radius: 20 }]), A);
  const Mi = E.modelFromInternal(Mb, [139, 154]);
  const re = E.alignModelBranch(Mi, Mb);
  ok('canto en rama negativa: la vuelta sale negativa y alignBranch no la toca',
     Mb.bends[0].angle < 0 && Math.abs(Mi.bends[0].angle + 41) < 1e-12
     && re.bends.every((b, i) => b.angle === Mi.bends[i].angle
       && Math.abs(E.wrap180(b.rot - Mi.bends[i].rot)) < 1e-9),
     `${Mb.bends[0].rot}/${Mb.bends[0].angle} → ${Mi.bends[0].angle}`);

  /* modelFromInternal: solo cambia `angle`, solo donde hay lectura */
  const rep = [92, null, 133.5, undefined, NaN];
  const Q = E.modelFromInternal(A, rep);
  ok('modelFromInternal no toca el nominal', A.bends[0].angle === 90 && A.bends[2].angle === -45);
  ok('cambia el ángulo donde hay lectura (92 → 88, 133.5 → −46.5)',
     Math.abs(Q.bends[0].angle - 88) < 1e-12 && Math.abs(Q.bends[2].angle + 46.5) < 1e-12);
  ok('y deja el nominal donde no la hay (null, undefined, NaN)',
     Q.bends[1].angle === 30 && Q.bends[3].angle === -60 && Q.bends[4].angle === 0);
  ok('rectas, rodados, radios, torsión, cola, sección y tolerancias: intactos',
     Q.bends.every((b, i) => ['feed', 'rot', 'radius', 'twist', 'twistLen']
       .every(k => b[k] === A.bends[i][k]))
     && Q.tail === A.tail && JSON.stringify(Q.section) === JSON.stringify(A.section)
     && JSON.stringify(Q.tol) === JSON.stringify(A.tol));

  /* angleReport: TABLERO (A, con lo que dobló la máquina), PLANO (los internos
     del CAD) y REPORTE (lo medido). La desviación va en SENTIDO DE DOBLEZ
     (+ sobredoblado), que en internos es plano − reporte; la
     recomendación es un ángulo de TABLERO nuevo. */
  const comp = { ...E.COMP_DEFAULT, gainW: 0.5, gainT: 1.0, dead: 0.2, maxStep: 3,
                 doAngle: false, doRot: true, doFeed: true };
  const ori = E.orientations(A);
  ok('orientaciones del caso: T W W T T', ori.join('') === 'TWWTT', ori.join(''));
  /* el plano NO es el tablero: B1 pide 92 interno (el tablero dobla 90 para
     que el resorte lo deje en 92), B2 no lo da, B3 pide 130, B4 pide 125 */
  const plan = { names: ['codo A', '', 'B3 plano'], nominal: [92, null, 130, 125, null] };
  const R = E.angleReport(A, plan, [93, 150.1, 140, null, null], comp, ori);
  const [r0, r1, r2, r3] = R.rows;
  ok('dev = PLANO − REPORTE (sentido de doblez), no contra el tablero: 93 contra 92 es −1, le faltó',
     r0.dev === -1 && r0.planInt === 92 && r0.refInt === 92 && !r0.fromBoard
     && r0.boardInt === 90 && r0.board === 90 && r0.ok === false);
  ok('pieza CORTA (interno medido > plano), rama positiva → MÁS |doblez|: 90 → 91',
     Math.abs(r0.rec - 91) < 1e-12 && Math.abs(r0.recDelta - 1) < 1e-12, `${r0.rec}`);
  ok('pieza corta en la rama NEGATIVA → también más |doblez|: −45 → −48 (gainW, topado a 3)',
     r2.dev === -10 && Math.abs(r2.rec + 48) < 1e-12 && Math.abs(r2.recDelta - 3) < 1e-12, `${r2.rec}`);
  ok('recDelta va en SENTIDO DE DOBLEZ: +1 en la rama positiva y +3 en la negativa, los dos cierran',
     r0.recDelta > 0 && r2.recDelta > 0);
  const Rp = E.angleReport(A, plan, [90, null, 128], comp, ori);
  ok('pieza PASADA (interno medido < plano) → MENOS |doblez|, en las dos ramas: 90 → 88, −45 → −44',
     Rp.rows[0].dev === 2 && Math.abs(Rp.rows[0].rec - 88) < 1e-12
     && Rp.rows[0].recDelta < 0 && Rp.rows[2].recDelta < 0
     && Rp.rows[2].dev === 2 && Math.abs(Rp.rows[2].rec + 44) < 1e-12,
     `${Rp.rows[0].rec} ${Rp.rows[2].rec}`);
  ok('sin ángulo de plano se cae al TABLERO y lo marca: 150.1 contra 150, dentro de banda',
     r1.planInt === null && r1.fromBoard && r1.refInt === 150 && Math.abs(r1.dev + 0.1) < 1e-9
     && r1.ok === true && r1.rec === 30 && r1.recDelta === 0);
  ok('sin lectura: measInt, dev y ok a null, rec = tablero; el plano sí se informa',
     r3.measInt === null && r3.dev === null && r3.ok === null && r3.rec === -60
     && r3.recDelta === 0 && r3.planInt === 125 && !r3.fromBoard);
  ok('los nombres salen del plano; vacío o que falta = \'\'',
     r0.name === 'codo A' && r1.name === '' && r2.name === 'B3 plano' && R.rows[4].name === '');
  ok('el resumen cuenta solo los medidos, planMissing los que cayeron al tablero, pieces = 1',
     R.n === 3 && R.out === 2 && R.planMissing === 1 && R.reports === 1
     && Math.abs(R.maxAbs - 10) < 1e-12 && Math.abs(R.mean + (1 + 0.1 + 10) / 3) < 1e-9
     && Math.abs(R.rms - Math.sqrt((1 + 0.01 + 100) / 3)) < 1e-9, `mean ${R.mean} rms ${R.rms}`);
  const vacio = { names: [], nominal: [] };
  const Rb = E.angleReport(A, vacio, [92, 154], comp, ori);
  ok('plano vacío: todo contra el tablero, como antes (92 contra 90 → −2, rec 92; de canto +4·0.5)',
     Rb.rows.every(x => x.fromBoard) && Rb.rows[0].dev === -2 && Math.abs(Rb.rows[0].rec - 92) < 1e-12
     && Math.abs(Rb.rows[1].rec - 32) < 1e-12 && Rb.planMissing === 2, `${Rb.rows[1].rec}`);
  ok('la recomendación es solo de ángulo aunque el lazo tenga doAngle apagado', r0.rec !== r0.board);
  const R0 = E.angleReport(A, plan, [], comp, ori);
  ok('sin ninguna lectura: n = 0, todo a cero y rec = tablero',
     R0.n === 0 && R0.rms === 0 && R0.maxAbs === 0 && R0.mean === 0 && R0.planMissing === 0
     && R0.rows.every((x, i) => x.rec === A.bends[i].angle));
  const PM = E.planModel(A, plan);
  ok('planModel: el tablero con los ángulos del plano donde los da (92 → 88, 130 → −50, 125 → −55)',
     Math.abs(PM.bends[0].angle - 88) < 1e-12 && PM.bends[1].angle === 30
     && Math.abs(PM.bends[2].angle + 50) < 1e-12 && Math.abs(PM.bends[3].angle + 55) < 1e-12
     && PM.bends[4].angle === 0 && PM.bends.every((b, i) => b.feed === A.bends[i].feed));
  ok('meanReported: media por doblez, sin los null, al largo del más largo',
     JSON.stringify(E.meanReported([[1, null, 3], [2, null, null, 4], [9, null, 6]]))
       === '[4,null,4.5,4]'
     && JSON.stringify(E.meanReported([[1, 2], [3, NaN]])) === '[2,2]'
     && JSON.stringify(E.meanReported([])) === '[]');
  ok('spreadReported: máx − mín por doblez, null con menos de dos lecturas',
     JSON.stringify(E.spreadReported([[1, null, 3], [2, null, null, 4], [9, null, 6]]))
       === '[8,null,3,null]');
  ok('angleReport de un reporte suelto: reports = 1 y sin dispersión',
     R0.reports === 1 && R0.rows.every(x => x.spread === null));
  ok('MEAS_METHODS conoce nube, ángulos y puntos', E.MEAS_METHODS.map(x => x.id).join() === 'cloud,angles,points');

  /* el estado: alta, tablero congelado, plano, informe, lote y tablero nuevo */
  /* datum al amarre: con el mejor ajuste, el PI1 también se movería */
  loadModel(E.demoModel()); ST.datum = 'start';
  const n = ST.model.bends.length;
  ok('el plano arranca vacío y del largo de los dobleces',
     ST.plan.names.length === n && ST.plan.nominal.length === n
     && ST.plan.nominal.every(x => x === null) && ST.plan.names.every(x => x === ''));
  const nomI = E.internalAngles(ST.model);
  const lect = nomI.map((v, i) => (i % 4 === 3 ? null : v + (i % 2 ? -0.8 : 0.6)));
  const ds = addAngleDataset('CMM 1', lect);
  ok('addAngleDataset da de alta una pieza por ángulos, activa',
     ds.method === 'angles' && ds.src === 'angles' && ST.dsActive === ds.id && !!ds.dev);
  ok('y congela el TABLERO: la variante activa y sus dobleces efectivos',
     ds.board.vid === ST.active && ds.board.name === E.effectiveModel(ST.variants[0]).name
     && ds.board.bends.every((b, i) => b.angle === ST.model.bends[i].angle
       && b.feed === ST.model.bends[i].feed));
  lect[0] = 1;
  ok('y guarda una COPIA de lo tecleado', ds.reported[0] !== 1);
  ok('su modelo es el tablero con los ángulos puestos',
     ds.model.bends.every((b, i) => b.feed === ST.model.bends[i].feed
       && Math.abs((180 - Math.abs(E.wrapTurn(b.angle))) - (ds.reported[i] ?? nomI[i])) < 1e-9));
  const S = angleSummary(ds);
  ok('angleSummary da una fila por doblez y cuenta las lecturas; sin plano, todo contra el tablero',
     !!S && S.rows.length === n && S.n === n - Math.floor(n / 4) && S.planMissing === S.n);
  renameDataset(ds, '   ');
  ok('renombrar a vacío no borra el nombre', ds.name === 'CMM 1');
  renameDataset(ds, '  CMM bis ');
  ok('renombrar recorta', ds.name === 'CMM bis');

  /* el plano: uno por documento */
  setPlanNominal(0, nomI[0] + 0.6);       // la pieza 1 midió justo el plano en B1
  setPlanNominal(1, nomI[1] + 1.5);
  setPlanNominal(2, 999);
  setPlanNominal(n + 4, 50);              // fuera de rango: no hace nada
  setPlanName(1, '  codo B ');
  ok('setPlanNominal guarda, topa a [0, 180] e ignora un índice fuera de rango',
     ST.plan.nominal[0] === nomI[0] + 0.6 && ST.plan.nominal[2] === 180 && ST.plan.nominal.length === n);
  setPlanNominal(2, null);
  ok('y null lo borra; setPlanName recorta', ST.plan.nominal[2] === null && ST.plan.names[1] === 'codo B');
  const Sp = angleSummary(ds);
  ok('con plano, la desviación es contra el PLANO y el nombre sale de él',
     Math.abs(Sp.rows[0].dev) < 1e-9 && Math.abs(Sp.rows[1].dev - (0.8 + 1.5)) < 1e-9
     && !Sp.rows[1].fromBoard && Sp.rows[1].name === 'codo B' && Sp.rows[2].fromBoard
     && Sp.planMissing === S.n - 2);
  ok('B2 se pasó 2.3° contra el plano → el tablero nuevo dobla MENOS',
     Sp.rows[1].dev > 0 && Sp.rows[1].recDelta < 0 && Math.abs(Sp.rows[1].rec) < Math.abs(Sp.rows[1].board),
     `${Sp.rows[1].board} → ${Sp.rows[1].rec}`);

  /* computeDev: los colores de una pieza por ángulos son contra el PLANO */
  const planI = nomI.map((v, i) => ST.plan.nominal[i] ?? v);
  const dsP = addAngleDataset('igual al plano', planI);
  ok('una pieza que mide EXACTAMENTE el plano no tiene desviación por PI, aunque no sea el tablero',
     dsP.dev.point.every(x => x < 1e-9) && dsP.model.bends[1].angle !== ST.model.bends[1].angle);
  const dsT = addAngleDataset('igual al tablero', nomI);
  ok('y una que mide exactamente el TABLERO sí la tiene: el tablero no es el plano',
     dsT.dev.point[dsT.dev.point.length - 1] > 0.1);
  ST.datasets = ST.datasets.filter(d => d !== dsP && d !== dsT); ST.dsActive = ds.id;

  /* el tablero cambia: la pieza YA DOBLADA no se mueve */
  const antes = JSON.stringify(ds.model.bends), boardAntes = JSON.stringify(ds.board);
  const pisAntes = ds.dev.pis.map(p => p.clone());
  ST.variants[0].base.bends[2].feed += 25; ST.variants[0].base.bends[3].angle += 3;
  syncModel(); recomputeAll();
  ok('editar el tablero NO mueve una pieza por ángulos ya dada de alta',
     JSON.stringify(ds.model.bends) === antes && JSON.stringify(ds.board) === boardAntes
     && ds.dev.pis.every((p, i) => p.distanceTo(pisAntes[i]) < 1e-9));
  ok('ni su informe: sigue contra el tablero con el que se dobló',
     JSON.stringify(angleSummary(ds)) === JSON.stringify(Sp));

  /* varios REPORTES de la misma pieza: la media de los marcados manda */
  ST.variants[0].base.bends[3].angle -= 3; ST.variants[0].base.bends[2].feed -= 25;
  syncModel(); recomputeAll();
  ok('una pieza nace con UN reporte, R1, en uso, con lo tecleado',
     reportsOf(ds).length === 1 && reportsOf(ds)[0].name === 'R1' && reportsOf(ds)[0].use
     && JSON.stringify(reportsOf(ds)[0].vals) === JSON.stringify(ds.reported));
  const rr1 = ds.reported.slice();
  const k2 = addReport(ds, nomI.map((v, i) => (i < 3 ? v + 0.2 : null)));
  const k3 = addReport(ds, nomI.map((v, i) => (i < 3 ? v + 1.0 : null)), '  escáner ');
  ok('addReport añade R2 y el nombre dado, recortado',
     k2 === 1 && k3 === 2 && reportsOf(ds)[1].name === 'R2' && reportsOf(ds)[2].name === 'escáner');
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const Sm = angleSummary(ds);
  ok('la pieza es la MEDIA por doblez de los reportes en uso',
     [0, 1, 2].every(i => Math.abs(ds.reported[i]
       - avg([rr1[i], nomI[i] + 0.2, nomI[i] + 1.0])) < 1e-12)
     && ds.reported[4] === rr1[4] && ds.reported[3] === null
     && Sm.reports === 3 && Math.abs(Sm.rows[0].measInt - ds.reported[0]) < 1e-12);
  ok('y su forma sale de la media',
     ds.model.bends.every((b, i) => Math.abs((180 - Math.abs(E.wrapTurn(b.angle)))
       - (ds.reported[i] ?? nomI[i])) < 1e-9));
  ok('cada fila lleva la dispersión de los reportes; con una sola lectura, null',
     Math.abs(Sm.rows[2].spread - (Math.max(rr1[2], nomI[2] + 1) - Math.min(rr1[2], nomI[2] + 0.2))) < 1e-12
     && Sm.rows[4].spread === null);
  setReportUse(ds, 2, false);
  ok('desmarcar un reporte lo saca de la media sin borrarlo',
     reportsOf(ds).length === 3 && angleSummary(ds).reports === 2
     && Math.abs(ds.reported[0] - avg([rr1[0], nomI[0] + 0.2])) < 1e-12);
  ok('reportSummary da el informe de un reporte suelto, esté o no en la media',
     Math.abs(reportSummary(ds, 2).rows[0].measInt - (nomI[0] + 1)) < 1e-12
     && reportSummary(ds, 2).reports === 1 && reportSummary(ds, 9) === null);
  setReportVals(ds, 1, nomI.map((v, i) => (i === 0 ? v + 0.4 : null)));
  ok('editar un reporte rehace la media',
     Math.abs(ds.reported[0] - avg([rr1[0], nomI[0] + 0.4])) < 1e-12
     && Math.abs(ds.reported[1] - rr1[1]) < 1e-12);
  renameReport(ds, 1, '   ');
  renameReport(ds, 0, ' CMM a ');
  ok('renombrar un reporte recorta y a vacío no borra',
     reportsOf(ds)[0].name === 'CMM a' && reportsOf(ds)[1].name === 'R2');
  setReportUse(ds, 0, false); setReportUse(ds, 1, false);
  ok('sin ningún reporte en uso, la pieza no tiene lecturas',
     ds.reported.every(x => x === null) && angleSummary(ds).n === 0 && applyAngleRec(ds) === '');
  ok('removeReport borra uno', removeReport(ds, 2) && reportsOf(ds).length === 2);
  ok('pero nunca el último', removeReport(ds, 1) && !removeReport(ds, 0) && reportsOf(ds).length === 1);
  setReportUse(ds, 0, true); setReportVals(ds, 0, rr1);
  ok('y con el reporte original de vuelta, el informe es el de antes',
     JSON.stringify(angleSummary(ds)) === JSON.stringify(Sp));

  /* «crear tablero compensado»: una variante NUEVA, la de origen intacta */
  ST.tweak[0].angle = 0.4;
  const cmd0 = JSON.stringify(ST.command), tw0 = JSON.stringify(ST.tweak);
  const v1 = JSON.stringify(ST.variants[0]);
  const pieza0 = JSON.stringify(ds.model.bends);
  const Sx = angleSummary(ds);
  const nv = ST.variants.length;
  const id = applyAngleRec(ds);
  const w = ST.variants.find(v => v.id === id);
  ok('aplicar crea una variante nueva, activa, con nombre «tablero · comp 1»',
     !!w && ST.variants.length === nv + 1 && ST.active === id && w.id !== 'v1'
     && w.name === `${ds.board.name} · comp 1`, w && w.name);
  const W = E.effectiveModel(w), V1 = E.effectiveModel(ST.variants[0]);
  ok('sus ángulos EFECTIVOS son la recomendación donde hubo lectura, y el tablero donde no',
     Sx.rows.every((r, i) => Math.abs(W.bends[i].angle
       - (r.measInt === null ? V1.bends[i].angle : r.rec)) < 1e-9));
  ok('la corrección va en la columna Δ de ángulo (base intacta, Δ = sentido · (rec − base))',
     w.base.bends.every((b, i) => b.angle === V1.bends[i].angle)
     && Sx.rows.some(r => r.recDelta !== 0)
     && Sx.rows.every((r, i) => Math.abs(w.deltas[i].angle
       - (r.measInt === null ? 0 : E.bendSense(w.base.bends[i].angle) * (r.rec - w.base.bends[i].angle))) < 1e-9));
  ok('y las rectas de la pieza no se mueven (setDelta recoloca el avance)',
     W.bends.every((_, i) => Math.abs(E.straightOf(W, i) - E.straightOf(V1, i)) < 1e-9)
     && Math.abs(E.tailStraight(W) - E.tailStraight(V1)) < 1e-9);
  ok('la variante de origen, ST.command y el ajuste a mano quedan INTACTOS',
     JSON.stringify(ST.variants[0]) === v1 && JSON.stringify(ST.command) === cmd0
     && JSON.stringify(ST.tweak) === tw0);
  ok('y la pieza que lo pidió no se mueve: sigue con su tablero',
     JSON.stringify(ds.model.bends) === pieza0 && ds.board.vid === 'v1');
  const id2 = applyAngleRec(ds);
  ok('otra vez → «comp 2»', ST.variants.find(v => v.id === id2).name
     === `${ds.board.name} · comp 2`);
  ok('sin lecturas no crea nada', applyAngleRec(addAngleDataset('vacía', [])) === '');
  ST.datasets = ST.datasets.filter(d => d.name !== 'vacía'); ST.dsActive = ds.id;
  const kM = addReport(ds, nomI.map(v => v - 1));
  const idL = applyAngleRec(ds);
  const WL = E.effectiveModel(ST.variants.find(v => v.id === idL));
  const LL = angleSummary(ds);
  ok('con varios reportes, la recomendación sale de la media',
     LL.reports === 2 && LL.rows.every((r, i) => r.measInt === null
       || Math.abs(WL.bends[i].angle - r.rec) < 1e-9) && LL.rows[3].measInt === nomI[3] - 1);
  removeReport(ds, kM);
  ok('si la variante de origen se borró, copia la activa',
     (() => {
       const b = ds.board; ds.board = { ...b, vid: 'v999' };
       const k = applyAngleRec(ds); ds.board = b;
       const x = ST.variants.find(v => v.id === k);
       return !!x && Sx.rows.every((r, i) => r.measInt === null
         || Math.abs(E.effectiveModel(x).bends[i].angle - r.rec) < 1e-9);
     })());
  ok('una pieza de nube no tiene informe por ángulos',
     angleSummary({ model: ST.model, method: undefined }) === null
     && reportsOf({ model: ST.model, method: undefined }).length === 0);

  /* deshacer: crear el tablero compensado es UN paso, y deshacerlo lo quita */
  ST.active = 'v1'; syncModel(); recomputeAll();
  H.initHistory();
  const nv2 = ST.variants.length;
  applyAngleRec(ds);
  ok('crear el tablero compensado apila un paso', H.commit() === true);
  H.undo();
  ok('y deshacerlo quita la variante', ST.variants.length === nv2);

  /* persistencia: plano y tablero viajan en el JSON y en la pila de deshacer */
  const dsi = ST.datasets.findIndex(d => d.name === 'CMM bis');
  setReportUse(ST.datasets[dsi], addReport(ST.datasets[dsi], nomI.map(v => v + 9), 'dudoso'), false);
  const doc = H.currentDoc();
  const dd = doc.datasets[dsi];
  ok('el JSON lleva los reportes, con el apartado fuera de la media',
     dd.reports.length === 2 && dd.reports[0].use && !dd.reports[1].use
     && dd.reports[1].name === 'dudoso' && dd.reports[1].vals[0] === nomI[0] + 9
     && JSON.stringify(dd.reports[0].vals) === JSON.stringify(dd.reported));
  ok('el JSON lleva method, reported y board de la pieza por ángulos',
     dd.method === 'angles' && dd.reported.length === n && dd.reported[1] === nomI[1] - 0.8
     && dd.reported[3] === null && dd.board.vid === 'v1' && dd.board.bends.length === n);
  ok('y el plano, sin las filas vacías del final',
     doc.plan && doc.plan.nominal.length === 2 && doc.plan.names[1] === 'codo B'
     && doc.plan.nominal[0] === nomI[0] + 0.6);
  const txt = JSON.stringify(doc);
  H.applyDoc(E.fromDoc(JSON.parse(txt)));
  const dsR = ST.datasets[dsi];
  ok('abrir el JSON recupera la pieza con lo tecleado y su tablero',
     dsR.method === 'angles' && JSON.stringify(dsR.reported) === JSON.stringify(dd.reported)
     && dsR.name === 'CMM bis' && JSON.stringify(dsR.board) === JSON.stringify(dd.board)
     && JSON.stringify(dsR.reports) === JSON.stringify(dd.reports));
  ok('y el plano, rellenado al largo de los dobleces',
     ST.plan.nominal.length === n && ST.plan.nominal[1] === nomI[1] + 1.5 && ST.plan.names[1] === 'codo B');
  const { saved: s1, ...d1 } = doc, { saved: s2, ...d2 } = H.currentDoc(); void s1; void s2;
  ok('y vuelve a guardar el mismo documento, carácter por carácter',
     JSON.stringify(d1) === JSON.stringify(d2));

  H.initHistory();
  setPlanNominal(4, 100);
  ok('cambiar el plano apila un paso', H.commit() === true);
  setReportVals(ST.datasets[dsi], 0, nomI.map((v, i) => (i === 1 ? v + 3 : null)));
  ok('cambiar una lectura apila otro', H.commit() === true);
  H.undo();
  ok('deshacer devuelve la lectura anterior', ST.datasets[dsi].reported[1] === nomI[1] - 0.8);
  H.undo();
  ok('y otra vez, el plano anterior', ST.plan.nominal[4] === null && ST.plan.nominal[1] === nomI[1] + 1.5);
  ok('y lo restaurado serializa igual', H.commit() === false);
  syncPlan(n + 3); syncPlan(n);
  ok('rellenar el plano no gasta un paso de deshacer', H.commit() === false);

  /* un archivo anterior: sin plano ni tablero */
  const viejo = JSON.parse(txt);
  delete viejo.plan;
  for (const x of viejo.datasets) { delete x.board; delete x.reports; }
  const lv0 = E.fromDoc(viejo);
  ok('un archivo sin plano abre con el plano vacío',
     lv0.plan.names.length === 0 && lv0.plan.nominal.length === 0);
  H.applyDoc(lv0);
  ok('y sus piezas por ángulos adoptan el tablero activo al abrir',
     ST.datasets.filter(d => d.method === 'angles').every(d => d.board && d.board.vid === ST.active
       && d.board.bends.every((b, i) => b.angle === ST.model.bends[i].angle)));
  ok('y sin `reports` cada pieza tiene uno solo, R1, con lo que guardó en `reported`',
     ST.datasets.filter(d => d.method === 'angles').every(d => reportsOf(d).length === 1
       && reportsOf(d)[0].name === 'R1' && reportsOf(d)[0].use)
     && JSON.stringify(reportsOf(ST.datasets[dsi])[0].vals) === JSON.stringify(dd.reported));
  ok('los reportes se sanean: sin nombre R{k}, use solo false si lo dice, basura fuera',
     JSON.stringify(E.normReports([{ vals: [1, 'x'] }, 3, { name: ' a ', vals: [], use: false }]))
       === '[{"name":"R1","vals":[1,null],"use":true},{"name":"a","vals":[],"use":false}]'
     && E.normReports([]) === undefined && E.normReports('x') === undefined);
  ok('con el plano vacío, todo contra el tablero',
     angleSummary(ST.datasets[dsi]).rows.every(r => r.fromBoard));

  /* un archivo sin la clave es nube; uno con un método desconocido, también */
  const ult = viejo.datasets[viejo.datasets.length - 1];
  delete ult.method; delete ult.reported;
  viejo.datasets.push({ ...ult, method: 'marciano', reported: [1, 2], board: { vid: 'v1', bends: [] } });
  const lv = E.fromDoc(viejo);
  ok('un archivo sin `method`, o con uno desconocido, abre como nube y sin tablero',
     lv.datasets.slice(-2).every(x => x.method === undefined && x.reported === undefined
       && x.board === undefined && x.reports === undefined));
  viejo.datasets = viejo.datasets.slice(-2);
  H.applyDoc(E.fromDoc(viejo));
  ok('y sus piezas no tienen informe por ángulos', ST.datasets.every(x => angleSummary(x) === null));
  ok('reported se sanea: lo que no es número finito es null',
     JSON.stringify(E.normReported([1, 'x', null, Infinity, 2.5])) === '[1,null,null,null,2.5]');
  ok('el plano se sanea: arreglos del mismo largo, texto recortado, null donde no hay número',
     JSON.stringify(E.normPlan({ names: [' a ', 3, {}], nominal: [1, 'x'] }))
       === '{"names":["a","3",""],"nominal":[1,null,null]}'
     && JSON.stringify(E.normPlan('basura')) === '{"names":[],"nominal":[]}');
  ok('una nube no escribe method, reported, reports ni board en el JSON, y sin plano no hay clave',
     H.currentDoc().datasets.every(x => !('method' in x) && !('reported' in x) && !('board' in x)
       && !('reports' in x))
     && !('plan' in H.currentDoc()));
}

/* ---------------------------------------------------- SENTIDO DE DOBLEZ --
   El caso que lo destapó (2026-11-03): ángulo −, rodado −, Δ +, y la sección
   se ABRÍA. La regla: Δ + dobla más (cierra), Δ − desdobla, en las dos ramas
   y con cualquier rodado; una desviación + está sobredoblada. */
{
  console.log('\n— sentido de doblez —');
  ok('bendSense: + y recto dan +1, − da −1, y se envuelve (200 es −160)',
     E.bendSense(30) === 1 && E.bendSense(0) === 1 && E.bendSense(-30) === -1
     && E.bendSense(200) === -1 && E.bendSense(-200) === 1);
  const mk = () => E.newVariant(E.normalizeModel({
    name: 'signos', section: { width: 40, thickness: 12, chamfer: 1, endLen: 20 },
    tol: { angle: .3, rot: .5, feed: .5, point: 1 }, tail: 100,
    bends: [{ feed: 100, rot: 0, angle: 40, radius: 30 },
            { feed: 100, rot: -90, angle: -40, radius: 30 },
            { feed: 100, rot: 90, angle: 40, radius: 30 }],
  }), 'signos', '#3FA9F5', 'v1');
  const th = (m, i) => E.bendTheta(m.bends[i]);
  const v = mk(), m0 = E.effectiveModel(v);
  E.setDelta(v, 1, 'angle', 5);
  let m1 = E.effectiveModel(v);
  ok('ángulo −40, rodado −90, Δ +5: CIERRA a −45 (antes abría a −35)',
     m1.bends[1].angle === -45 && th(m1, 1) > th(m0, 1), `${m1.bends[1].angle}`);
  E.setDelta(v, 1, 'angle', -5);
  m1 = E.effectiveModel(v);
  ok('  y Δ −5 lo desdobla a −35', m1.bends[1].angle === -35 && th(m1, 1) < th(m0, 1));
  E.setDelta(v, 2, 'angle', 5);
  ok('en la rama + con rodado +90, Δ +5 también cierra: 40 → 45',
     E.effectiveModel(v).bends[2].angle === 45);
  const b = E.bakeDeltas(v);
  ok('hornear deja la geometría efectiva en la base y los Δ a cero',
     b.base.bends[1].angle === -35 && b.base.bends[2].angle === 45 && !E.hasDeltas(b));

  /* desviación por puntos en sentido de doblez, en la rama negativa */
  const nom = E.effectiveModel(mk());
  const over = E.cloneModel(nom); over.bends[1].angle = -42;
  const under = E.cloneModel(nom); under.bends[1].angle = -38;
  ok('deviations().angle: −42 contra −40 es +2 (sobredoblado); −38 es −2 (le faltó)',
     Math.abs(E.deviations(nom, over).angle[1] - 2) < 1e-9
     && Math.abs(E.deviations(nom, under).angle[1] + 2) < 1e-9);
  ok('  y el lazo pide lo contrario: a la sobredoblada la desdobla (|ángulo| baja)',
     Math.abs(E.compensate(nom.bends, nom.bends, over.bends,
       { ...E.COMP_DEFAULT, gainT: 1, gainW: 1, dead: 0 }, E.orientations(nom))[1].angle) < 40);
}

/* --- método «Por puntos» (engine/ptfit.ts) ---------------------------- */
console.log('\n— método por puntos —');
{
  const B = E.effectiveModel(E.newVariant(E.demoModel(), 'tablero', '#ffffff', 'vp'));
  const n = E.fk(B).pis.length, last = n - 1;
  const B2 = E.cloneModel(B);
  B2.bends[2].angle += 3; B2.bends[3].feed += 4;
  const zeros = () => Array.from({ length: n }, () => [0, 0, 0]);
  const none = () => Array.from({ length: n }, () => null);
  const anchors = [['pivot', 0], ['pivot', last], ['pivot', 5], ['best', 0]];

  /* sin nada que pedir */
  for (const [anc, k] of anchors) {
    const R = E.pointsSolve(B, { edits: zeros(), meas: none(), gain: 1, align: 'pivot' }, anc, k);
    ok(`por puntos sin pedir nada (${anc},${k}): changed=false, resid≈0, dobleces = tablero`,
       !R.changed && R.maxResid < 1e-9 && R.nEdit === 0 && R.nMeas === 0
       && R.model.bends.every((b, i) => b.angle === B.bends[i].angle && b.feed === B.bends[i].feed
                                       && b.rot === B.bends[i].rot));
  }

  /* ida y vuelta: los PI de B2 en el marco de B como ediciones */
  for (const [anc, k] of anchors) {
    const A = E.anchorTransform(B2, B, anc, k);
    const Fi = E.ptFrame(B, anc, k).invert();
    const want = E.fk(B2).pis.map(p => p.clone().applyMatrix4(A).applyMatrix4(Fi));
    const nom = E.ptNominal(B, anc, k);
    const edits = want.map((p, i) => [p.x - nom[i][0], p.y - nom[i][1], p.z - nom[i][2]]);
    const R = E.pointsSolve(B, { edits, meas: none(), gain: 1, align: 'pivot' }, anc, k);
    const dA = Math.max(...R.model.bends.map((b, i) => Math.abs(b.angle - B2.bends[i].angle)));
    const dF = Math.max(...R.model.bends.map((b, i) => Math.abs(b.feed - B2.bends[i].feed)));
    ok(`por puntos ida y vuelta (${anc},${k}): recupera ángulos y avances de B2`,
       R.changed && dA < 1e-6 && dF < 1e-6 && R.maxResid < 1e-5,
       `Δángulo ${dA.toExponential(1)} Δavance ${dF.toExponential(1)} resid ${R.maxResid.toExponential(1)}`);
    ok(`  y dAngle[2] = +3 en sentido de doblez (${anc},${k})`,
       Math.abs(R.bends[2].dAngle - 3 * E.bendSense(B.bends[2].angle)) < 1e-5
       && Math.abs(R.bends[3].dFeed - 4) < 1e-5);
  }

  /* compensación de lo medido */
  {
    const nom = E.ptNominal(B, 'pivot', 0);
    const meas = none(); meas[4] = [nom[4][0], nom[4][1] + 2, nom[4][2]];
    const g1 = E.pointsSolve(B, { edits: zeros(), meas, gain: 1, align: 'pivot' }, 'pivot', 0);
    const g5 = E.pointsSolve(B, { edits: zeros(), meas, gain: .5, align: 'pivot' }, 'pivot', 0);
    ok('medida +2 en Y del PI 4, ganancia 1: se pide nominal −2 en Y',
       Math.abs(g1.rows[4].cmd[1] - (nom[4][1] - 2)) < 1e-9 && g1.rows[4].cmd[0] === nom[4][0] && g1.nMeas === 1);
    ok('  ganancia 0.5: se pide nominal −1',
       Math.abs(g5.rows[4].cmd[1] - (nom[4][1] - 1)) < 1e-9);
    ok('  los PI sin medida piden su objetivo tal cual', g1.rows[3].cmd.every((v, a) => v === nom[3][a]));
  }

  /* alineación por mejor ajuste: la medida es el nominal movido en rígido */
  {
    const nom = E.ptNominal(B, 'pivot', 0);
    const T = new Matrix4().makeRotationFromEuler(new Euler(.3, -.5, .8)).setPosition(40, -25, 70);
    const meas = nom.map(p => { const v = new Vector3(...p).applyMatrix4(T); return [v.x, v.y, v.z]; });
    const R = E.pointsSolve(B, { edits: zeros(), meas, gain: 1, align: 'best' }, 'pivot', 0);
    ok('align best: la medida girada y movida en rígido queda con error ≈ 0',
       R.maxErr < 1e-6 && R.changed && R.nMeas === n);
    ok('  y la barra resultante sale como el tablero',
       R.model.bends.every((b, i) => Math.abs(b.angle - B.bends[i].angle) < 1e-5
                                   && Math.abs(b.feed - B.bends[i].feed) < 1e-5));
  }

  /* la pieza medida como modelo */
  for (const [anc, k] of anchors) {
    const A = E.anchorTransform(B2, B, anc, k);
    const Fi = E.ptFrame(B, anc, k).invert();
    const meas = E.fk(B2).pis.map(p => { const v = p.clone().applyMatrix4(A).applyMatrix4(Fi); return [v.x, v.y, v.z]; });
    const m = E.measuredFromPoints(B, meas, 'pivot', anc, k);
    ok(`measuredFromPoints (${anc},${k}): los dobleces son los de B2`,
       !!m && m.bends.every((b, i) => Math.abs(b.angle - B2.bends[i].angle) < 1e-6
                                     && Math.abs(b.feed - B2.bends[i].feed) < 1e-6));
    const miss = meas.slice(); miss[3] = null;
    ok(`  con un PI sin medir devuelve null (${anc},${k})`, E.measuredFromPoints(B, miss, 'pivot', anc, k) === null);
  }

  /* entradas sucias: valen cero */
  {
    const sucio = zeros();
    sucio[2] = [NaN, 1, 1]; sucio[3] = undefined; sucio[4] = null; sucio[5] = [1, 2];
    const R = E.pointsSolve(B, { edits: sucio, meas: [], gain: 1, align: 'pivot' }, 'pivot', 0);
    ok('ediciones no finitas, ausentes o incompletas cuentan como cero',
       !R.changed && R.nEdit === 0 && R.maxResid < 1e-9);
  }

  /* «Solo ángulos» (dof: 'angles'): avances y cola del tablero, bit a bit */
  {
    const B3 = E.cloneModel(B);
    B3.bends[1].angle += 2.5; B3.bends[2].rot += 4; B3.bends[3].angle -= 3; B3.bends[4].rot -= 6;
    const sameFeeds = m => m.bends.every((b, i) => b.feed === B.bends[i].feed) && m.tail === B.tail;
    for (const [anc, k] of anchors) {
      const A = E.anchorTransform(B3, B, anc, k);
      const Fi = E.ptFrame(B, anc, k).invert();
      const want = E.fk(B3).pis.map(p => p.clone().applyMatrix4(A).applyMatrix4(Fi));
      const nom = E.ptNominal(B, anc, k);
      const edits = want.map((p, i) => [p.x - nom[i][0], p.y - nom[i][1], p.z - nom[i][2]]);
      const t0 = Date.now();
      const R = E.pointsSolve(B, { edits, meas: none(), gain: 1, align: 'pivot', dof: 'angles' }, anc, k);
      const ms = Date.now() - t0;
      const dA = Math.max(...R.model.bends.map((b, i) => Math.abs(b.angle - B3.bends[i].angle)));
      /* con mejor ajuste el rollo de la pieza entera (rot del primer doblez) es libre */
      const dR = Math.max(...R.model.bends.map((b, i) =>
        (anc === 'best' && i === 0 ? 0 : Math.abs(E.wrapTurn(b.rot - B3.bends[i].rot)))));
      ok(`solo ángulos (${anc},${k}): avances y cola = tablero, dFeed = dTail = 0 exactos`,
         sameFeeds(R.model) && R.bends.every(b => b.dFeed === 0) && R.dTail === 0);
      ok(`  y con un objetivo alcanzable solo con ángulos lo recupera (${anc},${k})`,
         R.maxResid < 1e-4 && dA < 1e-4 && dR < 1e-3,
         `resid ${R.maxResid.toExponential(1)} Δángulo ${dA.toExponential(1)} Δrot ${dR.toExponential(1)} ${ms} ms`);
      const m = E.measuredFromPoints(B, want.map(p => [p.x, p.y, p.z]), 'pivot', anc, k, 'angles');
      ok(`  measuredFromPoints solo ángulos (${anc},${k}): rectas del tablero, ángulos de B3`,
         !!m && sameFeeds(m) && m.bends.every((b, i) => Math.abs(b.angle - B3.bends[i].angle) < 1e-4));
    }
    /* B2 cambia un avance: con solo ángulos no se alcanza, pero se acerca más que el tablero */
    {
      const A = E.anchorTransform(B2, B, 'pivot', 0);
      const want = E.fk(B2).pis.map(p => p.clone().applyMatrix4(A));
      const nom = E.ptNominal(B, 'pivot', 0);
      const edits = want.map((p, i) => [p.x - nom[i][0], p.y - nom[i][1], p.z - nom[i][2]]);
      const Rang = E.pointsSolve(B, { edits, meas: none(), gain: 1, align: 'pivot', dof: 'angles' }, 'pivot', 0);
      const Rall = E.pointsSolve(B, { edits, meas: none(), gain: 1, align: 'pivot', dof: 'all' }, 'pivot', 0);
      const Rdef = E.pointsSolve(B, { edits, meas: none(), gain: 1, align: 'pivot' }, 'pivot', 0);
      const ss = R => R.rows.reduce((a, r) => a + r.resid * r.resid, 0);
      const ssBoard = edits.reduce((a, e) => a + e[0] * e[0] + e[1] * e[1] + e[2] * e[2], 0);
      ok('solo ángulos con un avance cambiado: rectas fijas, residuo > 0 pero menor que no hacer nada',
         sameFeeds(Rang.model) && Rang.maxResid > 1e-3 && ss(Rang) < ssBoard,
         `resid ${Rang.maxResid.toFixed(3)}  Σ² ${ss(Rang).toFixed(3)} < ${ssBoard.toFixed(3)}`);
      ok('  dof: \'all\' es lo de siempre (igual que sin dof) y alcanza el objetivo',
         JSON.stringify(Rall.model) === JSON.stringify(Rdef.model) && Rall.maxResid < 1e-5);
    }
  }
}

/* ---------- rastreador de cercanía (engine/proximity.ts) ---------- */
{
  const mk = (n, f) => Array.from({ length: n }, (_, i) => {
    const x = i * 10;                                   // tramo recto en +X, cada 10 mm
    const q = f ? f(x) : [x, 0, 0];
    return { p: new Vector3(q[0], q[1], q[2]), x: new Vector3(1, 0, 0), y: new Vector3(0, 1, 0),
             z: new Vector3(0, 0, 1), s: x };
  });
  const A = mk(11), tol = 1;
  const same = E.proximity(A, mk(11), 'mag', tol);
  ok('proximity: piezas idénticas, todo cero y emparejado',
     same.rows.every(r => r.paired && Math.abs(r.v) < 1e-9) && same.stats.maxAbs < 1e-9
     && same.stats.within === 1 && same.stats.n === 11 && same.stats.nPaired === 11);
  ok('proxColor: cero es verde, sin par es gris',
     E.proxColor(0, tol, true).join() === E.proxColor(.2, tol, true).join()
     && E.proxColor(0, tol, true)[1] > .8 && E.proxColor(0, tol, true, false).join() === E.PROX_GRAY.join());
  const up = E.proximity(A, mk(11, x => [x, 0, 2]), 'z', tol);
  ok('proximity: B desplazada +2 en Z da v=+2 en el eje z',
     up.rows.every(r => Math.abs(r.v - 2) < 1e-9) && Math.abs(up.stats.maxPos - 2) < 1e-9 && up.stats.maxNeg === 0);
  const dn = E.proximity(mk(11, x => [x, 0, 2]), A, 'z', tol);
  ok('proximity: invertidas A y B, el signo es −2', dn.rows.every(r => Math.abs(r.v + 2) < 1e-9) && Math.abs(dn.stats.maxNeg + 2) < 1e-9);
  const mg = E.proximity(A, mk(11, x => [x, 0, 2]), 'mag', tol);
  ok('proximity: magnitud sin signo y fuera de tol', mg.rows.every(r => Math.abs(r.v - 2) < 1e-9) && mg.stats.within === 0);
  ok('proximity: espesor/ancho siguen los ejes locales de A',
     E.proximity(A, mk(11, x => [x, 2, 0]), 'thick', tol).rows.every(r => Math.abs(r.v - 2) < 1e-9)
     && E.proximity(A, mk(11, x => [x, 2, 0]), 'width', tol).rows.every(r => Math.abs(r.v) < 1e-9));
  const sh = E.proximity(A, mk(11, x => [x + 3, 0, 0]), 'mag', tol);
  ok('proximity: un corrimiento a lo largo de la tangente no cuenta', sh.rows.filter(r => r.paired).every(r => r.v < 1e-9));
  const short = E.proximity(A, mk(6), 'mag', tol);      // B llega solo hasta x=50
  ok('proximity: lo que sobresale de B queda sin par',
     short.rows.slice(0, 6).every(r => r.paired) && short.rows.slice(6).every(r => !r.paired)
     && short.stats.nPaired === 6 && short.stats.n === 11);
  const pk = E.proximity(A, mk(11, x => [x, 0, x === 50 ? 3 : 0]), 'mag', tol);
  ok('proximity: sAtMax es donde está el pico', Math.abs(pk.stats.sAtMax - 50) < 1e-9 && pk.stats.maxAbs > 2);
}


/* ======================================================================== */
console.log('\n— varios puntos de coincidencia (3-2-1) —');
{
  const R = E.demoModel();
  const Mv = E.normalizeModel({ ...R, bends: R.bends.map((b, i) => i === 2 ? { ...b, angle: b.angle + 4 } : b) });
  const mk = (p, id, ax) => E.normDatum({ ...E.DATUM_DEFAULT, ...p, ax: ax || p.ax }, id, id.toUpperCase());
  const dist = (A, B) => A.elements.reduce((m, v, i) => Math.max(m, Math.abs(v - B.elements[i])), 0);
  const seed = E.seed321(R).map((p, i) => mk(p, 'dt' + (i + 1)));
  const fid = E.datumFit(R, R, seed);
  ok('3-2-1 sobre pieza idéntica: identidad, 6 restricciones, 0 libres',
     dist(fid.M, new Matrix4()) < 1e-6 && fid.nCon === 6 && fid.free === 0,
     `dist ${dist(fid.M, new Matrix4()).toExponential(2)} nCon ${fid.nCon} free ${fid.free}`);
  const todos = E.fk(R).pis.map((_, i) => mk({ at: 'pi', i }, 'p' + i, [true, true, true]));
  const ft = E.datumFit(Mv, R, todos);
  const kb = E.kabsch(E.fk(Mv).pis, E.fk(R).pis);
  ok('todos los PI en X, Y y Z equivale a Kabsch', dist(ft.M, kb) < 1e-6 && ft.free === 0,
     `dist ${dist(ft.M, kb).toExponential(2)}`);
  const soloZ = seed.filter(d => d.ax[2] && !d.ax[0] && !d.ax[1]);
  ok('solo puntos en Z dejan 3 grados libres', E.datumFit(Mv, R, soloZ).free === 3,
     'free ' + E.datumFit(Mv, R, soloZ).free);
  const dosPi = [mk({ at: 'pi', i: 1 }, 'a', [true, true, true]), mk({ at: 'pi', i: 4 }, 'b', [true, true, true])];
  ok('dos PI completos dejan 1 grado libre (el giro sobre su recta)', E.datumFit(Mv, R, dosPi).free === 1,
     'free ' + E.datumFit(Mv, R, dosPi).free);
  let eIda = 0;
  for (const f of [0, .1, .3, .5, .77, .99, 1]) {
    const tot = E.rowLengths(R).at(-1).cum + E.tailStraight(R);
    const s = f * tot, at = E.datumAtS(R, s);
    const s2 = E.datumS(R, { ...E.DATUM_DEFAULT, ...at, id: 'x', name: 'x' });
    eIda = Math.max(eIda, Math.abs(s - s2));
  }
  ok('datumAtS y datumS son inversas', eIda < 1e-6, eIda.toExponential(2));
  ok('anchor «datums» sin puntos activos es «best»',
     dist(E.anchorTransform(Mv, R, 'datums', 0, []), E.anchorTransform(Mv, R, 'best', 0, [])) < 1e-9);
  /* el JSON: con puntos van y vuelven; sin ellos el documento NO lleva la clave */
  const mkDoc = datums => E.toDoc(R, R.bends, { ...E.COMP_DEFAULT }, { ...E.PROC_DEFAULT }, [],
                                  [], 'v1', 'datums', { datums });
  const rtD = E.fromDoc(JSON.parse(JSON.stringify(mkDoc(seed))));
  ok('los puntos viajan en el JSON y vuelven iguales',
     rtD.anchor === 'datums' && JSON.stringify(rtD.datums) === JSON.stringify(seed));
  ok('sin puntos el documento no lleva la clave datums', !('datums' in mkDoc([])) && !('datums' in mkDoc(undefined)));
  ok('y al abrirlo da una lista vacía', E.fromDoc(JSON.parse(JSON.stringify(mkDoc([])))).datums.length === 0);
  /* los ayudantes del estado */
  loadModel(E.demoModel());
  ST.anchor = 'datums';
  for (const p of E.seed321(refModelFree())) addDatum(p);
  const id0 = ST.datums[0].id;
  setDatum(id0, 'f', .9);
  const f1 = ST.datums[0].f;
  setDatum(id0, 'f', 7);
  ok('setDatum cambia su campo y recorta fuera de rango', f1 === .9 && ST.datums[0].f === 1);
  ok('setDatum rechaza claves que no son del punto', !setDatum(id0, 'id', 'zz') && ST.datums[0].id === id0);
  ok('seedDatums321 da 6 puntos con ids únicos',
     seedDatums321().length === 6 && new Set(ST.datums.map(d => d.id)).size === 6);
  ST.anchor = 'pivot'; ST.datums = [];
}

/* ======================================================================== */
console.log('\n— mordaza o libre: el asentamiento rígido (engine/load.ts) —');
/* LO QUE ESTE BLOQUE DEMUESTRA. Que la flecha entre pedestales es de MICRAS y
   el asentamiento de una pieza suelta es de DÉCIMAS O MILÍMETROS; que con
   mordaza nada cambia; que con «libre» el peso lo llevan los apoyos; y que una
   pieza que se caería se dice en vez de enseñarse.

   TIEMPOS medidos el 2026-11-10 sobre la demo con siete pedestales sembrados
   (Node, el mismo PC que LOAD_SLOW_BENDS), contra el presupuesto de 250 ms:

       mordaza            45–70 ms     4–5 vueltas
       libre, sembrado   ~240 ms      17 vueltas (directa rendida + rampa)
       libre, P1 −1 mm    ~65 ms       5 vueltas
       libre, P7 −1 mm   ~320 ms      25 vueltas (con el paso solo rígido)

   «Libre» cuesta de una a cinco veces la mordaza y puede pasarse del
   presupuesto: lo que lo encarece es el salto del hueco de la cuna sembrada
   bajo el primer doblez (ver `cradlePush()` y el paso rígido de
   `equilibrium()`), que frena el paso directo y obliga a la rampa. */
{
  const mat = { E: 69000, yield: 240, rho: 2700 };
  const OFF = { ...E.RESTRAINT_DEFAULT, on: false };
  const CARGA = { ...E.LOAD_DEFAULT, on: true };
  const LIBRE = { ...CARGA, hold: 'free' };

  /* (1) LA FLECHA DE LIBRO, y las cifras de la cabecera de sag.ts: 40×12 de
     aluminio DE PLANO, biapoyado entre dos pedestales y en voladizo. */
  {
    const sec = { width: 40, thickness: 12, chamfer: 0, endLen: 20 };
    const w = E.lineLoad(sec, mat);
    ok('40×12 de aluminio pesa 0.0127 N/mm', Math.abs(w - 0.012714) < 1e-5, `${w.toFixed(5)} N/mm`);
    const Ip = 40 * 12 ** 3 / 12;
    const libro = L => 5 * w * L ** 4 / (384 * mat.E * Ip);
    ok('  y biapoyada de plano: 300 mm se cuelgan 3 µm, 1000 mm 0.42 mm',
       Math.abs(libro(300) - 0.003375) < 5e-6 && Math.abs(libro(1000) - 0.4166) < 5e-4,
       `${(libro(300) * 1000).toFixed(2)} µm · ${libro(1000).toFixed(3)} mm`);
    /* La barra recta nace de canto (ver el bloque de M6), así que aquí la
       inercia es la del ancho; la fórmula se comprueba con la que la cuenta
       dice usar, que es lo que se está probando. */
    const M = E.normalizeModel({ name: 'RECTA', tail: 1400, section: sec,
      bends: [E.newBend({ feed: 100, rot: 0, angle: 0, radius: 30 })] });
    const path = E.buildPath(M).samples;
    const I = E.sagI(E.sampleAt(path, 700), sec);
    const peds = [400, 1200].map((x, i) => {
      const p = { id: `s${i}`, name: `S${i}`, visible: true, x, y: 0, h: 0, tilt: 0, yaw: 0, pad: 60 };
      return { ...p, h: p.h + E.pedestalFit(path, sec, p).gap };
    });
    const r = E.gravitySag(M, path, sec, peds, mat);
    const vano = r.spans.find(sp => !sp.free);
    const punta = r.spans.find(sp => sp.free && sp.s0 > 1000);
    ok('  el tramo entre dos pedestales es 5wL⁴/384EI exacto',
       !!vano && Math.abs(vano.sag - 5 * w * vano.L ** 4 / (384 * mat.E * I)) < 1e-12,
       vano ? `L=${vano.L.toFixed(1)} mm · ${(vano.sag * 1000).toFixed(1)} µm` : '—');
    ok('  y el voladizo de la punta wL⁴/8EI exacto',
       !!punta && Math.abs(punta.sag - w * punta.L ** 4 / (8 * mat.E * E.sagI(E.sampleAt(path, (punta.s0 + punta.s1) / 2), sec))) < 1e-12,
       punta ? `L=${punta.L.toFixed(1)} mm · ${(punta.sag * 1000).toFixed(2)} µm` : '—');
  }

  const M = E.demoModel();
  const p0 = E.buildPath(M).samples;
  const peds = E.seedPedestals(p0, M.section, 7)
    .map((q, i) => ({ ...q, id: `pd${i + 1}`, name: `P${i + 1}` }));

  /* (2) MORDAZA ES LO DE ANTES, bit a bit: con `hold` ausente —un archivo
     anterior— y con 'clamp' sale exactamente lo mismo. */
  {
    const sinCampo = { ...CARGA };
    delete sinCampo.hold;
    const a = E.settle(M, [], peds, M.section, OFF, mat, sinCampo);
    const b = E.settle(M, [], peds, M.section, OFF, mat, { ...CARGA, hold: 'clamp' });
    const huella = r => JSON.stringify([r.model.bends, r.pedN, r.carried, r.root, r.drop, r.iters, r.rigid]);
    ok('mordaza da lo mismo que sin el campo, bit a bit', huella(a) === huella(b),
       `${a.carried} N / ${b.carried} N`);
    ok('  y la mordaza no se asienta: identidad, 0 mm, estable',
       a.rigid.every((v, i) => v === new Matrix4().elements[i]) && a.rigidDrop === 0 && !a.unstable);
    ok('  y el campo se sanea: lo que no es «free» es mordaza',
       E.normLoad({ hold: 'x' }).hold === 'clamp' && E.normLoad({}).hold === 'clamp'
       && E.normLoad({ hold: 'free' }).hold === 'free');
    const dc = E.fromDoc(JSON.parse(JSON.stringify(E.toDoc(M, null, null, null, [], [], null, 'start',
                                                           { load: LIBRE }))));
    ok('  y «libre» viaja en el documento', dc.load.hold === 'free');
  }

  /* (3) LIBRE SOBRE EL FIXTURE SEMBRADO: el peso lo llevan los apoyos. */
  let t0 = performance.now();
  const clamp = E.settle(M, [], peds, M.section, OFF, mat, CARGA);
  const tClamp = performance.now() - t0;
  t0 = performance.now();
  const libre = E.settle(M, [], peds, M.section, OFF, mat, LIBRE);
  const tLibre = performance.now() - t0;
  ok('libre sobre la demo sembrada: la raíz no lleva nada (<2 % del peso)',
     Math.abs(libre.root) < 0.02 * libre.weight && libre.ok && !libre.unstable,
     `raíz ${libre.root.toFixed(3)} N de ${libre.weight.toFixed(2)} · mordaza ${clamp.root.toFixed(3)} N`);
  ok('  y los apoyos llevan el peso entero',
     Math.abs(libre.carried - libre.weight) < 0.02 * libre.weight,
     `${libre.carried.toFixed(2)} N · ${libre.iters} vueltas · ${tLibre.toFixed(0)} ms (mordaza ${tClamp.toFixed(0)} ms)`);
  ok('  y lo que se asienta es de décimas, no de metros',
     libre.rigidDrop >= 0 && libre.rigidDrop < 1, `${libre.rigidDrop.toFixed(3)} mm`);

  /* (4) BAJAR UN PEDESTAL UN MILÍMETRO. P1 lleva peso con la pieza suelta;
     bajado, deja de llevarlo y la barra baja ahí lo que haga falta, que nunca
     es más que lo que bajó el pedestal. */
  {
    const k = 0;
    const bajo = peds.map((q, j) => (j === k ? { ...q, h: q.h - 1 } : q));
    const r = E.settle(M, [], bajo, M.section, OFF, mat, LIBRE);
    const P = E.placePath(E.rigidMatrix(r), E.buildPath(r.model, E.PATH_SEG).samples);
    const s = E.pedestalFit(p0, M.section, peds[k]).s;
    const baja = E.sampleAt(p0, s).p.z - E.sampleAt(P, s).p.z;
    ok('bajar P1 un milímetro con «libre» cambia el reparto',
       libre.pedN[k] > 0.5 && r.pedN[k] < libre.pedN[k] - 0.5 && r.ok && !r.unstable,
       `P1 ${libre.pedN[k].toFixed(2)} → ${r.pedN[k].toFixed(2)} N · raíz ${r.root.toFixed(3)} N`);
    ok('  y la pieza baja ahí, sin pasar del milímetro',
       baja > 0.05 && baja < 1 + 0.01, `${baja.toFixed(3)} mm sobre P1 · asentamiento ${r.rigidDrop.toFixed(3)} mm`);
  }

  /* (5) UN SOLO PEDESTAL EN UNA PUNTA: la pieza se caería. Se dice, y los
     números que salen son los de la mordaza. */
  {
    const r = E.settle(M, [], [peds[0]], M.section, OFF, mat, LIBRE);
    const c = E.settle(M, [], [peds[0]], M.section, OFF, mat, CARGA);
    ok('libre con un solo pedestal: se cae, y se dice', r.unstable === true,
       `raíz ${r.root.toFixed(2)} N`);
    ok('  y enseña la cuenta con mordaza, no la de una pieza en el aire',
       r.carried === c.carried && r.rigidDrop === 0);
    const nada = E.settle(M, [], [], M.section, OFF, mat, LIBRE);
    ok('  y sin ningún apoyo, también', nada.unstable === true);
  }

  /* (6) LA REACCIÓN VA POR LA NORMAL DE LA CUNA. Una barra recta posada sobre
     una cuna CRUZADA (rumbo 90°) e inclinada 30°: apoya en la cara, la cuna
     empuja según su normal y lleva cos 30° de lo que empuja. Con la cuna
     tendida, la suma es la de antes: idéntica si la barra apoya en la cara, y
     a 1e-12 si cedió lo bastante para apoyar en el canto de la punta, donde
     empuja el canto y no la cara (ver `cradlePush()`). La estación va rodada
     90° para que su codo mueva la barra en VERTICAL: con el codo en planta el
     peso no tiene por dónde ceder y no hay reacción que repartir. */
  {
    const sec = { width: 40, thickness: 12, chamfer: 0, endLen: 20 };
    const R = E.normalizeModel({ name: 'RECTA', tail: 900, section: sec,
      bends: [E.newBend({ feed: 100, rot: 90, angle: 0, radius: 30 })] });
    const path = E.buildPath(R).samples;
    const cuna = (x, tilt, yaw) => {
      const p = { id: `c${x}`, name: `C${x}`, visible: true, x, y: 0, h: 0, tilt, yaw, pad: 60 };
      for (let i = 0; i < 4; i++) p.h += E.pedestalFit(path, sec, p).gap / Math.cos(tilt * Math.PI / 180);
      return p;
    };
    const inc = E.settle(R, [], [cuna(800, 30, 90)], sec, OFF, mat, CARGA);
    ok('una cuna inclinada 30° lleva cos 30° de lo que empuja',
       inc.pedN[0] > 0 && Math.abs(inc.carried - inc.pedN[0] * Math.cos(Math.PI / 6)) < 1e-9 * inc.pedN[0],
       `empuja ${inc.pedN[0].toFixed(3)} N · lleva ${inc.carried.toFixed(3)} N`);
    const pl = E.settle(R, [], [cuna(500, 0, 0), cuna(800, 0, 0)], sec, OFF, mat, CARGA);
    const antes = pl.pedN.reduce((a, n) => a + -n * -1, 0);
    ok('  y con cunas tendidas la suma es la de antes',
       pl.pedN.some(n => n > 0) && Math.abs(pl.carried - antes) < 1e-9 * antes,
       `${pl.carried} N vs ${antes} N`);
  }
}

console.log('\n— la regla de signo y la referencia, de punta a punta (auditoría 2026-11-12) —');
{
  /* LA REGLA: todo Δ o compensación de ángulo POSITIVA dobla más y CIERRA el
     ángulo interno; negativa dobla menos. En las dos ramas y por las tres
     rutas. Y LA REFERENCIA: se mide contra el DISEÑO (la base), no contra el
     tablero, así que una pieza igual al diseño no pide nada aunque el tablero
     ya lleve compensación. */
  const D = E.normalizeModel({
    name: 'e2e', section: { width: 40, thickness: 12, chamfer: 1, endLen: 20 },
    tol: { angle: .3, rot: .5, feed: .5, point: 1 }, tail: 100,
    bends: [{ feed: 120, rot: 0, angle: 40, radius: 30 },
            { feed: 120, rot: -90, angle: -40, radius: 30 },
            { feed: 120, rot: 90, angle: 65, radius: 30 },
            { feed: 120, rot: 180, angle: -25, radius: 30 }],
  });
  const v = E.newVariant(D, 'e2e', '#3FA9F5', 'v1');
  const base = E.effectiveModel(v), ori = E.orientations(base);
  const lit = { ...E.COMP_DEFAULT, gainW: 1, gainT: 1, dead: 0, maxStep: 90, doAngle: true };
  const vacio = { names: [], nominal: [] };
  const baseInt = E.internalAngles(base);

  ok('bendDelta es la regla: + cuando el otro está MÁS doblado, en las dos ramas',
     E.bendDelta(40, 45) === 5 && E.bendDelta(-40, -45) === 5
     && E.bendDelta(40, 35) === -5 && E.bendDelta(-40, -35) === -5);

  /* RUTA 1 · por ángulos. La pieza quedó `c` grados ABIERTA (interno = diseño + c):
     hay que doblar más → Δ +c → el tablero nuevo tiene un interno MENOR */
  for (const c of [1.5, -1.5]) {
    const R = E.angleReport(base, vacio, baseInt.map(x => x + c), lit, ori, base);
    const nuevo = E.internalAngles({ ...base, bends: base.bends.map((b, i) => ({ ...b, angle: R.rows[i].rec })) });
    ok(`ángulos: pieza ${c > 0 ? 'abierta' : 'cerrada'} ${Math.abs(c)}° → Δ ${c > 0 ? '+' : '−'} en TODOS, y el interno ${c > 0 ? 'baja' : 'sube'}`,
       R.rows.every((r, i) => Math.abs(r.recDelta - c) < 1e-9 && Math.abs((baseInt[i] - nuevo[i]) - c) < 1e-9),
       R.rows.map(r => r.recDelta.toFixed(2)).join(' '));
  }

  /* el tablero YA COMPENSADO (+2 en sentido de doblez en cada doblez) */
  base.bends.forEach((_, i) => E.setDelta(v, i, 'angle', 2));
  const board = E.effectiveModel(v);
  ok('Δ +2 cierra 2° el interno en las dos ramas',
     E.internalAngles(board).every((x, i) => Math.abs((baseInt[i] - x) - 2) < 1e-9));

  /* PROC-02 · sin plano, la pieza IGUAL AL DISEÑO no pide nada */
  const Rd = E.angleReport(board, vacio, baseInt, lit, ori, base);
  ok('ángulos sin plano: pieza igual al diseño sobre tablero compensado → corrección 0',
     Rd.rows.every(r => Math.abs(r.dev) < 1e-9 && Math.abs(r.recDelta) < 1e-9),
     Rd.rows.map(r => r.recDelta.toFixed(3)).join(' '));
  const Rv = E.angleReport(board, vacio, baseInt, lit, ori);
  ok('  (sin la base —archivo viejo— sigue contra el tablero, y por eso vuelve a pedir +2: documentado)',
     Rv.rows.every(r => Math.abs(r.recDelta - 2) < 1e-9));

  /* PROC-01 · nube: el objetivo del lazo es la base */
  const cmd = E.compensate(board.bends, base.bends, base.bends, lit, ori);
  ok('lazo: pieza igual al diseño → el comando no se mueve del tablero',
     cmd.every((b, i) => Math.abs(b.angle - board.bends[i].angle) < 1e-9));

  /* RUTA 3 · por puntos, con el diseño como referencia */
  const inp = (meas) => ({ edits: [], meas, gain: 1, align: 'pivot', ref: base });
  const Pd = E.pointsSolve(board, inp(E.ptNominal(base, 'pivot', 0)), 'pivot', 0);
  ok('puntos: pieza igual al diseño sobre tablero compensado → Δ de ángulo 0',
     Pd.bends.every(b => Math.abs(b.dAngle) < 1e-6), Pd.bends.map(b => b.dAngle.toFixed(4)).join(' '));
  const abierta = { ...base, bends: base.bends.map(b => ({ ...b, angle: b.angle - E.bendSense(b.angle) * 3 })) };
  const Pa = E.pointsSolve(base, inp(E.ptNominal(abierta, 'pivot', 0)), 'pivot', 0);
  const intA = E.internalAngles(Pa.model);
  ok('puntos: pieza 3° abierta → Δ ≈ +3 en TODOS (una pasada, no es lineal) y el interno baja',
     Pa.bends.every((b, i) => b.dAngle > 2.5 && b.dAngle < 3.5 && intA[i] < baseInt[i] - 2.5),
     Pa.bends.map(b => b.dAngle.toFixed(3)).join(' '));
}

console.log('\n— flujo de ángulos: ruido y ajuste literal (auditoría, fase B) —');
{
  ok('isNoise: una sola lectura no dice nada', E.isNoise(1, [90]) === null);
  ok('isNoise: 0.3° de media con lecturas que bailan 1° es ruido', E.isNoise(0.3, [89.2, 90.3, 90.1]) === true);
  ok('isNoise: 1° de media con lecturas juntas es tendencia', E.isNoise(1, [91.0, 91.1, 90.9]) === false);
  ok('isNoise: lecturas idénticas usan el piso, no s = 0', E.isNoise(0.01, [90, 90, 90]) === true && E.isNoise(0.5, [90, 90, 90]) === false);
  /* D2: en modo ajuste lo tecleado va tal cual. El panel lo consigue con un
     lazo de ganancia 1 sin banda ni tope: se comprueba aquí con ese lazo. */
  const D = E.normalizeModel({
    name: 'lit', section: { width: 40, thickness: 12, chamfer: 1, endLen: 20 },
    tol: { angle: .3, rot: .5, feed: .5, point: 1 }, tail: 100,
    bends: [{ feed: 120, rot: 0, angle: 40, radius: 30 }, { feed: 120, rot: 90, angle: -40, radius: 30 }],
  });
  const adj = [0.02, -7.5];
  const real = E.internalAngles(D).map((a, i) => a + adj[i]);
  const lit = { gainW: 1, gainT: 1, doAngle: true, doRot: false, doFeed: false, dead: 0, maxStep: 0 };
  const S = E.angleReport(D, { nominal: [], names: [] }, real, lit, E.orientations(D), D);
  ok('ajuste literal: +0.02 y −7.5 tecleados salen +0.02 y −7.5 de Δ, en las dos ramas',
     S.rows.every((r, i) => Math.abs(r.recDelta - adj[i]) < 1e-9), S.rows.map(r => r.recDelta.toFixed(3)).join(' '));
}

console.log('\n— pandeo del material (engine/bow.ts, bowcurve.ts) —');
{
  const near = (a, b, t) => Math.abs(a - b) <= t;
  const D = E.demoModel();
  /* 1. sin pandeo, buildPath no se entera: idéntico bit a bit */
  const p0 = JSON.stringify(E.buildPath(D).samples);
  ok('pandeo: buildPath sin bow, con null y con [] es idéntico bit a bit',
     JSON.stringify(E.buildPath(D, E.PATH_SEG, null).samples) === p0
     && JSON.stringify(E.buildPath(D, E.PATH_SEG, []).samples) === p0);
  /* pandeo con flecha 0 tampoco toca nada */
  ok('pandeo: un pandeo con flecha 0 no cambia la trayectoria',
     JSON.stringify(E.buildPath(D, E.PATH_SEG, [E.newBowItem({ dev: 0 })]).samples) === p0);
  /* 2. la curvatura de la C cumple su flecha exacta */
  const k = E.curvOfSag(3, 800);
  ok('curvOfSag: (1 − cos(κL/2))/κ = flecha', near((1 - Math.cos(k * 400)) / k, 3, 1e-9), k.toExponential(4));
  /* 3. C de 2 mm contra la cara en toda la barra: la panza sale +2 contra la regla */
  const arc = [E.newBowItem({ dir: 'T', shape: 'arc', at: 0, len: 0, dev: 2 })];
  const r = E.bowRaw(arc, 1000);
  const mxT = Math.max(...r.tc), mxW = Math.max(...r.wc.map(Math.abs));
  ok('bowRaw: C +2 mm de cara → flecha +2 contra la cuerda, canto intacto',
     near(mxT, 2, 0.01) && mxW < 1e-12, `T ${mxT.toFixed(4)}  W ${mxW}`);
  const sag = E.bowSagOf(arc, 1000);
  ok('bowSagOf: lee la misma flecha con su signo', near(sag.T, 2, 0.01) && sag.W === 0);
  /* 4. canto: solo w */
  const rw = E.bowRaw([E.newBowItem({ dir: 'W', at: 0, len: 0, dev: -1.5 })], 1000);
  ok('bowRaw: C −1.5 de canto → panza −1.5 en w, cara intacta',
     near(Math.min(...rw.wc), -1.5, 0.01) && Math.max(...rw.t.map(Math.abs)) < 1e-12);
  /* 5. joroba: vuelve a la misma recta */
  const rb = E.bowRaw([E.newBowItem({ shape: 'bump', at: 200, len: 400, dev: 1 })], 1000);
  ok('bowRaw: joroba de 1 mm sale y vuelve a la recta (sin giro neto)',
     near(Math.max(...rb.t), 1, 0.01) && Math.abs(rb.t[rb.t.length - 1]) < 1e-3,
     `pico ${Math.max(...rb.t).toFixed(4)} final ${rb.t[rb.t.length - 1].toExponential(2)}`);
  /* 6. S: dos lóbulos opuestos, el primero hacia el signo */
  const rs = E.bowRaw([E.newBowItem({ shape: 's', at: 0, len: 0, dev: 1 })], 1000);
  const half = rs.s.findIndex(s => s >= 500);
  ok('bowRaw: S de 1 mm → +1 en la primera mitad y −1 en la segunda contra la cuerda',
     near(Math.max(...rs.tc.slice(0, half)), 1, 0.02) && near(Math.min(...rs.tc.slice(half)), -1, 0.02));
  /* 7. barra recta de 1000: la C desvía la punta ≈ 4·flecha contra la tangente inicial */
  const R = E.normalizeModel({ name: 'r', section: { width: 40, thickness: 12, chamfer: 1, endLen: 20 },
    tol: { angle: .3, rot: .5, feed: .5, point: 1 }, tail: 1000, bends: [] });
  const ef = E.bowEffect(R, arc);
  ok('bowEffect: barra recta, C +2 → punta ≈ −8 mm en y (cóncava hacia −y)',
     near(ef.tip.d.y, -8, 0.05) && Math.abs(ef.tip.d.z) < 1e-9, `Δ ${ef.tip.d.y.toFixed(3)}`);
  /* 8. pieza doblada: pandeo solo en la recta de entrada mueve todo lo de después */
  const first = D.bends[0].feed;
  const ent = [E.newBowItem({ dir: 'T', at: 0, len: first * 0.8, dev: 0.5 })];
  const ed = E.bowEffect(D, ent);
  ok('bowEffect: 0.5 mm en la entrada mueve los dobleces y la punta; más lejos, más',
     ed.max > 0.5 && ed.tip.mag > ed.bends[1].mag, `doblez2 ${ed.bends[1].mag.toFixed(2)} punta ${ed.tip.mag.toFixed(2)}`);
  ok('bowEffect: sin pandeo, Δ = 0', E.bowEffect(D, null).max === 0);
  /* 9. banda: baja < tecleada < alta */
  const prof = { id: 'b1', name: 'L', spread: 30, items: ent };
  const band = E.bowBand(D, prof);
  ok('bowBand: la banda ordena la punta (baja < media < alta)',
     band.lo.tip.mag < band.mid.tip.mag && band.mid.tip.mag < band.hi.tip.mag);
  /* 10. el documento: sin perfiles no hay clave; con perfiles va y vuelve */
  const st = { on: true, profiles: [prof], link: { v1: 'b1', v9: 'nada' } };
  const d0 = E.toDoc(D, null, null, null, [], [], null, 'pivot', {});
  const d1 = E.toDoc(D, null, null, null, [], [], null, 'pivot', { bow: st });
  const back = E.fromDoc(JSON.parse(JSON.stringify(d1))).bow;
  ok('doc: sin pandeo no se escribe `bow`', !('bow' in d0));
  ok('doc: el pandeo va y vuelve; el enlace a un perfil inexistente se descarta',
     back.profiles.length === 1 && back.profiles[0].items[0].dev === 0.5
     && back.link.v1 === 'b1' && !('v9' in back.link) && back.on === true);
  ok('doc: un archivo sin `bow` abre sin pandeo', E.fromDoc(JSON.parse(JSON.stringify(d0))).bow.profiles.length === 0);
  /* 11. perfil ligado solo si está encendido */
  ok('bowProfileOf: ligado y encendido → perfil; apagado → null',
     E.bowProfileOf(st, 'v1') === prof && E.bowProfileOf({ ...st, on: false }, 'v1') === null
     && E.bowProfileOf(st, 'v2') === null);
  /* 12. saneado: la flecha no pasa de L/4 ni el signo se pierde */
  ok('normBowItem: flecha recortada a L/4 y basura a valores sanos',
     E.normBowItem({ len: 100, dev: -90 }).dev === -25 && E.normBowItem('x').dir === 'T');

  /* ---- lo que vería el escáner (bowscan.ts) ---- */
  const s0 = E.bowScan(D, null);
  ok('bowScan: el interno de diseño por rectas ajustadas = internalAngles()',
     s0.rows.every((r, i) => near(r.design, E.internalAngles(D)[i], 1e-6)));
  ok('bowScan: sin pandeo, Δ interno, Δ giro y residuos a cero',
     s0.rows.every(r => Math.abs(r.dInt) < 1e-9 && (r.dRot == null || Math.abs(r.dRot) < 1e-9))
     && s0.maxResid < 1e-9);
  /* barra recta: alinear se come el giro; queda la flecha */
  const sr = E.bowScan(R, arc);
  ok('bowScan: barra recta con C de 2 mm, alineada → residuo < flecha y ≪ los 8 mm sin alinear',
     sr.maxResid < 2 && sr.maxResid > 0.3, `max ${sr.maxResid.toFixed(3)} rms ${sr.rms.toFixed(3)}`);
  /* una L: pierna 1 de 500 con 1 mm de panza hacia +y (en el plano del doblez) */
  const Lm = E.normalizeModel({ name: 'L', section: { width: 40, thickness: 12, chamfer: 1, endLen: 20 },
    tol: { angle: .3, rot: .5, feed: .5, point: 1 }, tail: 500,
    bends: [{ feed: 500, rot: 0, angle: 90, radius: 30 }] });
  const leg = E.legSpans(Lm)[0];
  const itT = [E.newBowItem({ dir: 'T', at: leg[0], len: leg[1] - leg[0], dev: 1 })];
  const itW = [E.newBowItem({ dir: 'W', at: leg[0], len: leg[1] - leg[0], dev: 1 })];
  const kL = E.curvOfSag(1, leg[1] - leg[0]) * (leg[1] - leg[0]) / 2 * 180 / Math.PI;
  const sT = E.bowScan(Lm, itT), sW = E.bowScan(Lm, itW);
  /* La panza +y deja la pierna cóncava hacia −y: su tangente final gira κL/2
     hacia −y. Si el doblez va hacia +y, eso le quita doblez (más abierto, +);
     si va hacia −y, se lo suma (más cerrado, −). El lado sale de la geometría. */
  const tipY = E.buildPath(Lm).samples.at(-1).p.y;
  const expT = (tipY > 0 ? 1 : -1) * kL;
  ok('bowScan: 1 mm de cara en la pierna → el interno aparente cambia κL/2, con el signo del lado del doblez',
     near(sT.rows[0].dInt, expT, 0.02 * kL), `Δ ${sT.rows[0].dInt.toFixed(4)}° esperado ${expT.toFixed(4)}°`);
  ok('bowScan: el mismo pandeo de canto (fuera del plano) casi no mueve el interno',
     Math.abs(sW.rows[0].dInt) < 0.05 * Math.abs(sT.rows[0].dInt), `Δ ${sW.rows[0].dInt.toExponential(2)}°`);
  /* fuera del plano sí cambia el diedro: Z de dos dobleces, canto en la pierna del medio */
  const Z = E.normalizeModel({ name: 'Z', section: { width: 40, thickness: 12, chamfer: 1, endLen: 20 },
    tol: { angle: .3, rot: .5, feed: .5, point: 1 }, tail: 300,
    bends: [{ feed: 300, rot: 0, angle: 60, radius: 30 }, { feed: 400, rot: 0, angle: 60, radius: 30 }] });
  const mid = E.legSpans(Z)[1];
  const sZ = E.bowScan(Z, [E.newBowItem({ shape: 's', dir: 'W', at: mid[0], len: mid[1] - mid[0], dev: 1 })]);
  ok('bowScan: una S de canto en la pierna del medio aparece como giro (ángulo doble)',
     Math.abs(sZ.rows[0].dRot) > 0.05, `Δgiro ${sZ.rows[0].dRot.toFixed(3)}°`);

  /* ---- ¿lo explica el pandeo? (bowExplain) ---- */
  const pL = { id: 'b1', name: 'L', spread: 30, items: itT };
  const bandL = E.bowScanBand(Lm, pL);
  const pr = bandL.mid.rows[0].dInt;
  const xy = E.bowExplain([pr], bandL, 0.3);
  ok('bowExplain: medido = lo que finge el pandeo → «sí», 100 % y resto 0',
     xy.verdict === 'yes' && near(xy.explained, 1, 1e-9) && Math.abs(xy.rows[0].resid) < 1e-12 && xy.rows[0].inBand);
  const xn = E.bowExplain([-pr], bandL, 0.3);
  ok('bowExplain: medido con el signo contrario → «no» y 0 % explicado',
     xn.verdict === 'no' && xn.explained === 0 && near(xn.rows[0].resid, -2 * pr, 1e-12));
  ok('bowExplain: en tolerancia → «ok» (nada que explicar)', E.bowExplain([0.1], bandL, 0.3).verdict === 'ok');
  const xm = E.bowExplain([pr + 1], bandL, 0.3);
  ok('bowExplain: pandeo + 1° de máquina → el resto es el grado de máquina',
     near(xm.rows[0].resid, 1, 1e-12) && xm.verdict !== 'yes', `${xm.verdict} ${Math.round(xm.explained * 100)}%`);
  {
    /* un solo doblez fuera entre quince: el RMS queda bajo la tolerancia */
    const D15 = E.demoModel(), b15 = E.bowScanBand(D15, { id: 'q', name: 'q', spread: 30,
      items: [E.newBowItem({ shape: 'c', dir: 'T', at: 0, len: 1700, dev: 6 })] });
    const lee = b15.mid.rows.map((r, i) => r.dInt + (i === 1 ? 1 : 0));
    const x = E.bowExplain(lee, b15, 0.3);
    ok('bowExplain: un doblez 1° fuera entre quince no es «ok» ni «sí» aunque el RMS quepa en tolerancia',
       x.rmsMeas < 0.3 && x.verdict !== 'ok' && x.verdict !== 'yes', `${x.verdict} rms ${x.rmsMeas.toFixed(3)}°`);
  }
  ok('bowExplain: sin lecturas → «none»', E.bowExplain([null], bandL, 0.3).verdict === 'none');
  ok('bowScanBand: la banda ordena el Δ interno (baja < media < alta en magnitud)',
     Math.abs(bandL.lo.rows[0].dInt) < Math.abs(pr) && Math.abs(pr) < Math.abs(bandL.hi.rows[0].dInt));
}

/* --- FASE 2: dónde cae un pandeo y lecturas de regla (bowwhere.ts, bowfit.ts) --- */
console.log('\n— pandeo: zonas, tramo y lecturas de regla —');
{
  const D = E.demoModel();
  const Z = E.bowZones(D);
  ok('bowZones: n+1 rectas y n arcos, alternados y sin traslape',
     Z.legs.length === D.bends.length + 1 && Z.bends.length === D.bends.length
     && Z.bends.every(([c, d], i) => Z.legs[i][1] <= c + 1e-6 && d <= Z.legs[i + 1][0] + 1e-6 && d > c)
     && Math.abs(Z.legs[Z.legs.length - 1][1] - Z.total) < 1e-6);
  const l1 = Z.legs[1];
  ok('bowLegOf: el tramo de una recta entera la reconoce; uno corrido, no',
     E.bowLegOf(Z, l1[0], l1[1]) === 1 && E.bowLegOf(Z, l1[0] + 5, l1[1]) === -1);
  ok('bowCrossed: dentro de una recta no cruza; de una recta a la siguiente cruza su doblez',
     E.bowCrossed(Z, l1[0] + 1, l1[1] - 1).length === 0
     && E.bowCrossed(Z, Z.legs[0][1] - 5, Z.legs[1][0] + 5).join() === '0');
  const mid = (Z.bends[0][0] + Z.bends[0][1]) / 2;
  const st = E.bowArrowStation(Z, mid - 100, mid + 100);
  ok('bowArrowStation: si el centro cae en un doblez, la flecha va a una recta del tramo',
     Z.legs.some(([c, d]) => st >= c && st <= d) && Math.abs(st - mid) > 1);
  ok('bowArrowStation: el centro de una recta se queda en el centro',
     Math.abs(E.bowArrowStation(Z, l1[0], l1[1]) - (l1[0] + l1[1]) / 2) < 1e-9);

  /* lecturas generadas por el MOTOR: la separación contra la cuerda del tramo,
     en el sentido de la panza (+) como las leería la regla */
  const reads = (items, a, b, dir, sg, n, noise, seed) => {
    const Lb = 2000, raw = E.bowRaw(items, Lb, 1, 2);
    const arr = dir === 'W' ? raw.w : raw.t;
    const at = s => { const u = s / Lb * (arr.length - 1), i = Math.min(arr.length - 2, Math.floor(u)); return arr[i] + (arr[i + 1] - arr[i]) * (u - i); };
    let r = seed || 1;
    const rnd = () => { r = (r * 16807) % 2147483647; return r / 2147483647 * 2 - 1; };
    const ya = at(a), yb = at(b), out = [];
    for (let k = 1; k <= n; k++) {
      const x = (b - a) * k / (n + 1), s = a + x;
      out.push({ x, g: sg * (at(s) - (ya + (yb - ya) * x / (b - a))) + (noise ? noise * rnd() : 0) });
    }
    return out;
  };
  for (const shape of ['arc', 's', 'bump'])
    for (const dir of ['T', 'W'])
      for (const [dev, a, len] of [[2.4, 500, 800], [-1.8, 500, 800], [3, 0, 0]]) {
        const items = [E.newBowItem({ dir, shape, at: a, len, dev })];
        const b = len ? a + len : 2000, sg = dev < 0 ? -1 : 1;
        const f0 = E.bowFitReadings(reads(items, a, b, dir, sg, 9, 0), b - a, sg);
        const tag = `${shape} ${dir} ${dev} ${len ? 'tramo' : 'barra'}`;
        ok(`bowFitReadings (${tag}): sin ruido recupera forma y flecha con su signo`,
           f0.best && f0.best.shape === shape && Math.abs(f0.best.dev - dev) < 0.02 && f0.best.rms < 0.01,
           f0.best ? `${f0.best.shape} ${f0.best.dev.toFixed(3)} rms ${f0.best.rms.toFixed(4)}` : 'null');
        const f1 = E.bowFitReadings(reads(items, a, b, dir, sg, 9, 0.1, 7), b - a, sg);
        ok(`bowFitReadings (${tag}): con ruido ±0.1 mm sigue acertando la forma y la flecha a ±0.15`,
           f1.best && f1.best.shape === shape && Math.abs(f1.best.dev - dev) < 0.15,
           f1.best ? `${f1.best.shape} ${f1.best.dev.toFixed(3)} rms ${f1.best.rms.toFixed(3)}` : 'null');
      }
  {
    /* el sentido del paso 2 decide el signo: las mismas lecturas con el sentido contrario dan la flecha opuesta */
    const items = [E.newBowItem({ dir: 'T', shape: 'arc', at: 500, len: 800, dev: 2 })];
    const rd = reads(items, 500, 1300, 'T', 1, 7, 0);
    const up = E.bowFitReadings(rd, 800, 1), dn = E.bowFitReadings(rd, 800, -1);
    ok('bowFitReadings: el sentido (+/−) del paso 2 voltea el signo de la flecha',
       up.best.dev > 0 && dn.best.dev < 0 && Math.abs(up.best.dev + dn.best.dev) < 1e-9);
    ok('bowFitReadings: devuelve las otras dos formas ordenadas por RMS',
       up.others.length === 2 && up.best.rms <= up.others[0].rms && up.others[0].rms <= up.others[1].rms);
    const few = E.bowFitReadings(rd.slice(0, 1), 800, 1);
    ok('bowFitReadings: con 1 lectura interior no propone', few.best === null && few.why === 'few');
    const onSup = E.bowFitReadings([{ x: 0, g: 0 }, { x: 800, g: 0 }, { x: 400, g: 2 }], 800, 1);
    ok('bowFitReadings: las lecturas sobre los apoyos no cuentan como interiores', onSup.best === null && onSup.n === 1);
    const two = E.bowFitReadings([rd[2], rd[4]], 800, 1);
    ok('bowFitReadings: con 2 lecturas propone pero avisa que es poco fiable',
       two.best !== null && two.reliable === false && E.bowFitReadings(rd, 800, 1).reliable === true);
    ok('bowFitReadings: todo cero → sin propuesta («flat»)',
       E.bowFitReadings([{ x: 200, g: 0 }, { x: 400, g: 0 }, { x: 600, g: 0 }], 800, 1).why === 'flat');
    const sneg = E.bowFitReadings(reads([E.newBowItem({ dir: 'T', shape: 's', at: 500, len: 800, dev: 2 })], 500, 1300, 'T', 1, 9, 0), 800, 1);
    ok('bowFitReadings: la S admite separaciones negativas (segundo lóbulo)',
       sneg.best.shape === 's' && sneg.best.dev > 1.9);
  }
}

/* material POR MODELO: recto, o un lote que lo vuelve la pandeada */
{
  const near = (a, b, t) => Math.abs(a - b) <= t;
  loadModel(E.demoModel());
  const vid = ST.variants[0].id, saved = ST.bow;
  ST.bow = E.bowStateDefault();
  ok('shownBowPath: sin perfil → null', shownBowPath(vid) === null);
  const pf = { id: 'b1', name: 'L', spread: 30, items: [E.newBowItem({ at: 0, len: 0, dev: 2 })] };
  ST.bow = { on: true, profiles: [pf], link: {} };
  const link = on => { if (on) ST.bow.link[vid] = 'b1'; else delete ST.bow.link[vid]; };
  const recta = shownPath();
  link(true);
  const bp = shownBowPath(vid);
  ok('shownBowPath: con perfil la pandeada difiere de la recta en la punta',
     !!bp && bp[bp.length - 1].p.distanceTo(recta[recta.length - 1].p) > 0.1);
  const fis = shownPath();
  const same = fis.length === bp.length && fis.every((q, i) => q.p.distanceTo(bp[i].p) < 1e-6);
  ok('material = lote: shownPath() ES la pandeada', same, `${fis.length} vs ${bp.length} muestras`);
  ok('material = lote: ST.model (el tablero) no lleva el pandeo', !('_bow' in ST.model));
  ok('material = lote: la referencia libre es la pandeada (es la referencia)', !!E.modelBow(refModelFree()));
  const doc = H.currentDoc();
  ok('material = lote: el documento no guarda `_bow` y sí el vínculo',
     !JSON.stringify(doc).includes('_bow') && doc.bow.link[vid] === 'b1' && !('piece' in doc.bow));
  link(false);
  ok('material = recto: shownPath() vuelve a la recta',
     shownPath().every((q, i) => q.p.distanceTo(recta[i].p) < 1e-9));
  ok('material = recto: la referencia libre es recta', !E.modelBow(refModelFree()));
  /* el amarre sujeta la pieza FÍSICA: con lote, la pandeada */
  seedPinsFor(4);
  const on0 = ST.restraint.on;
  ST.restraint.on = true;
  const hR = heldResult();
  link(true);
  const hB = heldResult();
  ok('material = lote: los pines sujetan la pandeada (otra solución, con su `_bow`)',
     hB !== hR && !!E.modelBow(hB.model) && !E.modelBow(hR.model)
     && E.buildPath(hB.model).samples.at(-1).p.distanceTo(E.buildPath(hR.model).samples.at(-1).p) > 0.01);
  link(false);
  ok('  y al volver a recto reusa la solución recta (caché por pandeo)', heldResult() === hR);
  ST.restraint.on = on0; ST.pins = [];

  /* escena mixta: una recta y una pandeada, cada una con SU material */
  const v2 = E.cloneVariant(ST.variants[0], 'B', '#ff00ff', 'vB');
  ST.variants.push(v2);
  ST.bow.link[v2.id] = 'b1';
  const held0 = ST.restraint.on; ST.restraint.on = true; seedPinsFor(4);
  const h1 = heldOfVariant(ST.variants[0]), h2 = heldOfVariant(v2);
  ok('escena mixta: la recta se sujeta recta y la pandeada pandeada',
     !E.modelBow(h1.model) && !!E.modelBow(h2.model));
  ST.restraint.on = held0; ST.pins = [];
  ST.variants.pop(); delete ST.bow.link[v2.id];

  /* cambiar el material de la REFERENCIA mueve su pivote aparente: se anota en
     el acto, y otra opción cualquiera después (syncModel) ya no recoloca nada */
  {
    ST.place.pivot = 3; trackPivot(false);
    const w0 = pivotWorld().clone();
    link(true); bowChanged();
    const pl1 = { ...ST.place }, w1 = pivotWorld().clone();
    syncModel();
    ok('material de la referencia: el pivote sigue en su sitio del taller al cambiarlo',
       w1.distanceTo(w0) < 1e-6, `${w1.distanceTo(w0).toFixed(4)} mm`);
    ok('  y la opción siguiente no recoloca la pieza (sin salto retrasado)',
       ST.place.x === pl1.x && ST.place.y === pl1.y && ST.place.z === pl1.z,
       `Δ ${(ST.place.x - pl1.x).toFixed(3)}, ${(ST.place.y - pl1.y).toFixed(3)}, ${(ST.place.z - pl1.z).toFixed(3)}`);
    link(false); bowChanged();
    ST.place.pivot = 0; trackPivot(false);
  }
  {
    const D0 = E.effectiveModel(ST.variants[0]), Db = { ...D0, _bow: E.bowItemsOf(pf) };
    const dt = [{ id: 'd1', name: 'a', on: true, w: 1, ax: [true, true, true], at: 'pi', i: 6, f: 0 }, { id: 'd2', name: 'b', on: true, w: 1, ax: [true, true, true], at: 'pi', i: 12, f: 0 }];
    const f0 = E.datumFit(D0, D0, dt), fb = E.datumFit(Db, D0, dt);
    let dm = 0; for (let i = 0; i < 16; i++) dm = Math.max(dm, Math.abs(f0.M.elements[i] - fb.M.elements[i]));
    ok('datumFit: la caché distingue la pandeada de la recta', dm > 1e-6, `Δ matriz ${dm.toExponential(2)}`);
  }

  /* el mapa de calor de una pieza medida: contra la referencia FÍSICA */
  const nd0 = ST.datasets.length;
  const dsx = addDataset(E.effectiveModel(ST.variants[0]), 'igual al diseño', 'test');
  recomputeAll();
  const along0 = E.devAlong(E.effectiveModel(ST.variants[0]), dsx.model, ST.datum, 0);
  ok('pieza medida igual al diseño, material recto: sin devBow, dev = 0 y devAlong = 0',
     dsx.devBow === null && Math.max(...dsx.dev.point) < 1e-9 && along0(0) < 1e-9 && along0(1e9) < 1e-9);
  link(true); recomputeAll();
  ok('  con lote: devBow la compara contra la pandeada (se separa) y dev NO cambia',
     !!dsx.devBow && Math.max(...dsx.devBow.point) > 0.1 && Math.max(...dsx.dev.point) < 1e-9,
     `máx contra pandeada ${Math.max(...dsx.devBow.point).toFixed(2)} mm`);
  const pr = { ...E.effectiveModel(ST.variants[0]), _bow: E.bowItemsOf(pf) };
  const alongB = E.devAlong(pr, dsx.model, ST.datum, 0);
  ok('  devAlong contra la pandeada: 0 en el arranque, se separa en la punta',
     alongB(0) < 1e-6 && alongB(1e9) > 0.1, `punta ${alongB(1e9).toFixed(2)} mm`);
  link(false); recomputeAll();
  ST.datasets.splice(nd0);
  link(true);
  ST.bow.on = false;
  ok('pandeo apagado: el modelo ligado vuelve a ser recto', !E.modelBow(refModelFree()));
  ok('shownBowPath: apagado → null', shownBowPath(vid) === null);
  ST.bow = saved;

  /* el motor: `_bow` transitorio en buildPath() y fk() */
  const D = E.demoModel();
  const it = [E.newBowItem({ dir: 'W', shape: 's', at: 100, len: 600, dev: 1.5 })];
  const Db = { ...D, _bow: it };
  ok('buildPath: `_bow` en el modelo = pasarlo como argumento; null explícito = recta',
     JSON.stringify(E.buildPath(Db).samples) === JSON.stringify(E.buildPath(D, E.PATH_SEG, it).samples)
     && JSON.stringify(E.buildPath(Db, E.PATH_SEG, null).samples) === JSON.stringify(E.buildPath(D).samples));
  ok('modelBow: flechas a cero no cuentan como pandeo',
     E.modelBow({ ...D, _bow: [E.newBowItem({ dev: 0 })] }) === null && E.modelBow(Db) === it);
  /* con un pandeo despreciable, los PI aparentes caen sobre los de diseño */
  const tiny = { ...D, _bow: [E.newBowItem({ at: 0, len: 0, dev: 1e-7 })] };
  const f0 = E.fk(D), f1 = E.fk(tiny);
  ok('fk pandeada: con flecha despreciable, PI y marcos = los de diseño',
     f1.pis.every((p, i) => p.distanceTo(f0.pis[i]) < 1e-4)
     && f1.frames.every((F, i) => F.elements.every((x, j) => near(x, f0.frames[i].elements[j], 1e-4))),
     `máx ${Math.max(...f1.pis.map((p, i) => p.distanceTo(f0.pis[i]))).toExponential(2)} mm`);
  /* una L con la pierna 1 pandeada: el PI aparente es el cruce de las rectas */
  const Lm = E.normalizeModel({ name: 'L', section: { width: 40, thickness: 12, chamfer: 1, endLen: 20 },
    tol: { angle: .3, rot: .5, feed: .5, point: 1 }, tail: 500,
    bends: [{ feed: 500, rot: 0, angle: 90, radius: 30 }] });
  const leg = E.legSpans(Lm)[0];
  const fL = E.fk({ ...Lm, _bow: [E.newBowItem({ at: leg[0], len: leg[1] - leg[0], dev: 1 })] });
  ok('fk pandeada: P0 sigue en el origen y el PI se mueve (menos que la flecha × 4)',
     fL.pis[0].length() < 1e-12 && fL.pis[1].distanceTo(E.fk(Lm).pis[1]) > 0.05
     && fL.pis[1].distanceTo(E.fk(Lm).pis[1]) < 4, `ΔPI ${fL.pis[1].distanceTo(E.fk(Lm).pis[1]).toFixed(3)} mm`);
  ok('doc: el modelo con `_bow` se guarda recto', !('_bow' in E.toDoc(Db, null, null, null).model));
}
/* ======================================================================== */
console.log('\n— fase 1 (2026-12-22): canto, cercanía, cola de diseño, mapa y todas las funciones juntas —');
/* 1.1 y 1.2. En una estación de CANTO (eje absoluto 90) el codo de ángulo se
   dobla en el plano del ANCHO: la fibra extrema es width/2 y resiste Iy. Hasta
   hoy `elasticReport()` tomaba siempre thickness/2 y la carga y el amarre
   siempre Iz. A mano, 40×12, E = 69 000, un codo de 1° en 100 mm:
   κ = 1°·π/180/100 = 1.745e-4 mm⁻¹, σ = E·c·κ = 69000·6·κ = 72.26 MPa de plano y
   69000·20·κ = 240.86 MPa de canto. */
{
  const sec = E.normSection({ kind: 'rect', width: 40, thickness: 12 });
  const mat = { E: 69000, yield: 240, rho: 2700 };
  const k1 = [{ angle: 1, rot: 0 }];
  const sp = E.elasticReport(k1, [100], sec, mat, [0]).stress[0];
  const sc = E.elasticReport(k1, [100], sec, mat, [90]).stress[0];
  const sm = E.elasticReport(k1, [100], sec, mat, [-90]).stress[0];
  ok('esfuerzo de plano: 72.26 MPa (la fibra es el semiespesor)', Math.abs(sp - 72.26) < 0.01, `${sp.toFixed(3)} MPa`);
  ok('esfuerzo de canto: 240.86 MPa (la fibra es el semiancho)', Math.abs(sc - 240.86) < 0.01, `${sc.toFixed(3)} MPa`);
  ok('  y el eje −90 es el mismo canto', Math.abs(sm - sc) < 1e-9);
  ok('  sin ejes se supone todo de plano, como antes',
     E.elasticReport(k1, [100], sec, mat).stress[0] === sp);
  const rd = E.normSection({ kind: 'round', width: 40 });
  ok('una redonda no cambia con el eje',
     E.elasticReport(k1, [100], rd, mat, [0]).stress[0] === E.elasticReport(k1, [100], rd, mat, [90]).stress[0]);
  const kr = [{ angle: 0, rot: 1 }];
  ok('con el rodado mandando la rama se queda como estaba: manda el ancho en cualquier eje',
     E.elasticReport(kr, [100], sec, mat, [0]).stress[0] === E.elasticReport(kr, [100], sec, mat, [90]).stress[0]
     && Math.abs(E.elasticReport(kr, [100], sec, mat, [0]).stress[0] - 240.86) < 0.01);
  /* la inercia de la incógnita de ángulo */
  const I = E.sectionI(sec);
  ok('sectionIBend: de plano es Iz sin tocar un bit', E.sectionIBend(sec, 0) === I.Iz);
  ok('  de canto es Iy', Math.abs(E.sectionIBend(sec, 90) / I.Iy - 1) < 1e-12);
  ok('  a 45° es la media de las dos (forma cuadrática directa, no la inversa)',
     Math.abs(E.sectionIBend(sec, 45) - (I.Iz + I.Iy) / 2) < 1e-6 * I.Iy);
  ok('  una redonda da Iz en cualquier eje', E.sectionIBend(rd, 37) === E.sectionI(rd).Iz);
  /* y llega a la carga: la demo trae dobleces de canto y cae menos que antes */
  const Dm = E.demoModel();
  const rs = E.settle(Dm, [], [], Dm.section, { ...E.RESTRAINT_DEFAULT, on: false }, mat, { ...E.LOAD_DEFAULT, on: true });
  const sMax = Math.max(...rs.stress);
  ok('la demo cargada: el esfuerzo máximo sale finito y de canto usa el semiancho',
     isFinite(sMax) && sMax > 0 && isFinite(rs.drop), `σ máx ${sMax.toFixed(3)} MPa · caída ${rs.drop.toFixed(4)} mm`);
}

/* 1.3, 1.4, 1.5 y 1.6 sobre el estado real. */
{
  const near = (a, b, t) => Math.abs(a - b) <= t;
  const D = E.demoModel();
  loadModel(D); syncModel();
  const v0 = ST.variants[0];
  const resetAll = () => {
    ST.restraint.on = false; ST.load.on = false; ST.load.hold = 'clamp'; ST.restraint.refHeld = false;
    ST.pins = []; ST.view.cmp = 'design'; ST.bow = E.bowStateDefault();
  };
  resetAll();

  /* 1.4: la cola de DISEÑO. Cola 300 y tailDelta 10: el tablero lleva 310. */
  v0.base.tail = 300; v0.tailDelta = 10; syncModel();
  const dsA = addAngleDataset('cola', []);
  ok('el tablero lleva la cola con su Δ (310) y el nominal la de diseño (300)',
     near(ST.model.tail, 310, 1e-9) && near(nominalModel().tail, 300, 1e-9));
  ok('1.4 designOf usa la cola de DISEÑO (300), no la del tablero',
     !!designOf(dsA) && near(designOf(dsA).tail, 300, 1e-9), `${designOf(dsA) && designOf(dsA).tail}`);
  /* si la variante del tablero ya no existe, la de la activa */
  const vid0 = dsA.board.vid;
  dsA.board.vid = 'borrada';
  ok('  y si la variante del tablero ya no existe, la de la activa',
     near(designOf(dsA).tail, 300, 1e-9));
  dsA.board.vid = vid0;
  v0.tailDelta = 0; v0.base.tail = D.tail; syncModel();
  ST.datasets.length = 0;

  /* 1.3 y 1.5: la forma que se VE. Dos modelos, pines puestos y la referencia sujeta. */
  const v2 = E.cloneVariant(v0, 'B', '#ff00ff', 'vB');
  v2.deltas[1].angle = 3; ST.variants.push(v2);
  syncModel(); seedPinsFor(4);
  ST.restraint.on = true; ST.restraint.refHeld = true;
  proxUI.a = v2.id; proxUI.b = v0.id;
  const st1 = proxResult();
  const h2 = heldOfVariant(v2);
  ok('1.3 cercanía con el amarre puesto: mide la pieza SUJETA, la que dibuja la escena',
     !!st1 && st1.model === h2.model
     && JSON.stringify(h2.model.bends) !== JSON.stringify(E.effectiveModel(v2).bends));
  ok('  y la forma que se mide es la misma que da shownFormOf (la de build.ts)',
     shownFormOf(v2).model === h2.model);
  ST.restraint.refHeld = false;
  const st2 = proxResult();
  ok('  sin «medir contra sujeta» vuelve a la libre y la caché lo nota',
     st2 !== st1 && JSON.stringify(st2.model.bends) === JSON.stringify(E.effectiveModel(v2).bends));
  ST.restraint.on = false; ST.restraint.refHeld = true;
  const st3 = proxResult();
  ok('  con todo apagado, la libre (refHeld no cuenta sin interruptor)',
     JSON.stringify(st3.model.bends) === JSON.stringify(E.effectiveModel(v2).bends));
  /* una pieza consigo misma, libre y sujeta */
  for (const on of [false, true]) {
    ST.restraint.on = on; proxUI.a = v2.id; proxUI.b = v2.id;
    const s = proxResult();
    ok(`  una pieza contra sí misma da 0 (${on ? 'sujeta' : 'libre'})`,
       !!s && s.res.stats.maxAbs === 0, `${s && s.res.stats.maxAbs}`);
  }
  /* las piezas medidas no se sujetan: con el amarre puesto siguen siendo las suyas */
  ST.restraint.on = true;
  const dsM = addDataset(E.effectiveModel(v0), 'medida', 'test');
  proxUI.a = dsM.id; proxUI.b = v0.id;
  ok('  una pieza medida no se sujeta: su modelo es el suyo', proxResult().model === dsM.model);
  ST.datasets.length = 0;

  /* 1.5: la referencia del mapa de calor, en la misma condición que las barras.
     Con la carga «libre» además se asienta: su matriz entra en `A`. */
  ST.restraint.on = false; ST.load.on = true; ST.load.hold = 'free'; ST.restraint.refHeld = true;
  const fr = shownFormOf(v0), hr = heldOfVariant(v0);
  ok('1.5 la referencia del mapa sujeta/cargada es la forma cargada y no la libre',
     fr.model === hr.model && JSON.stringify(fr.model.bends) !== JSON.stringify(E.effectiveModel(v0).bends));
  const Afree = E.anchorTransform(E.effectiveModel(v0), refModelFree(), ST.anchor, 0, ST.datums);
  ok('  y su colocación lleva el asentamiento rígido de la carga «libre»',
     fr.A.equals(Afree.clone().premultiply(settleLocal(hr))));
  ST.load.on = false; ST.load.hold = 'clamp';
  ok('  apagada la carga, vuelve la libre con el anclaje solo',
     shownFormOf(v0).model === E.effectiveModel(v0) || JSON.stringify(shownFormOf(v0).model) === JSON.stringify(E.effectiveModel(v0)));
  resetAll();
  ST.variants.pop(); syncModel();

  /* 1.6: contra qué se compara */
  const vid = ST.variants[0].id;
  const pf = { id: 'b1', name: 'L', spread: 30, items: [E.newBowItem({ at: 0, len: 0, dev: 2 })] };
  const ds = addDataset(E.effectiveModel(ST.variants[0]), 'igual al diseño', 'test');
  recomputeAll();
  ok('1.6 sin lote no hay selector: devOf es dev aunque se pida «bow»',
     !hasBowCmp() && (ST.view.cmp = 'bow', devOf(ds) === ds.dev));
  ST.view.cmp = 'design';
  ST.bow = { on: true, profiles: [pf], link: { [vid]: 'b1' } }; bowChanged();
  ok('  con lote ligado y activo aparece (hasBowCmp) y por defecto se mide contra el diseño recto',
     hasBowCmp() && ST.view.cmp === 'design' && devOf(ds) === ds.dev);
  const devJson = JSON.stringify(ds.dev);
  ST.view.cmp = 'bow';
  ok('  «Diseño + pandeo» lee devBow, que se separa del diseño',
     devOf(ds) === ds.devBow && Math.max(...devOf(ds).point) > 0.1);
  ok('  y la compensación (dev, pis) no se entera del selector',
     JSON.stringify(ds.dev) === devJson && ds.pis === ds.dev.pis);
  ok('  devBow es una desviación completa (la tabla y las tarjetas la leen entera)',
     ['angle', 'rot', 'feed', 'theta', 'rms', 'maxA', 'tip', 'out'].every(k => k in ds.devBow));
  ST.view.cmp = 'design'; ST.datasets.length = 0; resetAll();
}

/* 1.9: LA MATRIZ. Pandeo × carga × pines × colocación girada × cola compensada ×
   sección. No hay números congelados: son invariantes que tienen que valer con
   cualquier combinación, porque cada función se puede encender sola o junto con
   las demás. */
{
  const polilinea = P => P.reduce((a, q, i) => (i ? a + q.p.distanceTo(P[i - 1].p) : 0), 0);
  const finito = P => P.every(q => [q.p.x, q.p.y, q.p.z].every(isFinite));
  const secs = {
    rect: E.normSection({ kind: 'rect', width: 40, thickness: 12 }),
    tubo: E.normSection({ kind: 'rect', width: 40, thickness: 12, wall: 2 }),
    redonda: E.normSection({ kind: 'round', width: 20 }),
  };
  const resetAll = () => {
    ST.restraint.on = false; ST.restraint.refHeld = false; ST.load.on = false; ST.load.hold = 'clamp';
    ST.pins = []; ST.view.cmp = 'design'; ST.bow = E.bowStateDefault(); ST.place = { ...E.PLACE_DEFAULT };
    ST.datasets.length = 0;
  };
  let n = 0, malas = [];
  for (const sk of Object.keys(secs)) for (let bits = 0; bits < 32; bits++) {
    const [bow, carga, pines, girada, cola] = [0, 1, 2, 3, 4].map(b => !!(bits >> b & 1));
    const tag = `${sk}${bow ? '+pandeo' : ''}${carga ? '+carga' : ''}${pines ? '+pines' : ''}${girada ? '+girada' : ''}${cola ? '+cola' : ''}`;
    const falla = (msg) => malas.push(`${tag}: ${msg}`);
    try {
      resetAll();
      const D = E.demoModel();
      loadModel({ ...D, section: secs[sk] }); syncModel();
      const v = ST.variants[0], vid = v.id;
      if (cola) { v.tailDelta = 5; syncModel(); }
      const ds = addAngleDataset('t', []);
      const diseno0 = JSON.stringify(designOf(ds)), nom0 = JSON.stringify(nominalModel()),
            tab0 = JSON.stringify(ST.model), eff0 = JSON.stringify(E.effectiveModel(v));
      const libre0 = JSON.stringify(shownPath());
      /* todo encendido a la vez, o lo que toque */
      if (bow) ST.bow = { on: true, profiles: [{ id: 'b1', name: 'L', spread: 30,
        items: [E.newBowItem({ at: 0, len: 0, dev: 1.5 })] }], link: { [vid]: 'b1' } };
      if (girada) { ST.place.rz = 30; ST.place.rx = 10; }
      if (pines) { seedPinsFor(4); ST.restraint.on = true; ST.restraint.refHeld = true; }
      if (carga) { ST.load.on = true; ST.restraint.refHeld = true; }
      const H = heldResult();
      if (![...H.stress, H.drop, H.weight].every(isFinite)) falla('resultado no finito');
      if (!H.model.bends.every(b => [b.angle, b.rot, b.feed].every(isFinite))) falla('dobleces no finitos');
      const sp = shownPath();
      if (!finito(sp)) falla('shownPath no finito');
      /* el diseño, el tablero y la compensación no se enteran */
      if (JSON.stringify(designOf(ds)) !== diseno0) falla('cambió el diseño');
      if (JSON.stringify(nominalModel()) !== nom0) falla('cambió el nominal');
      if (JSON.stringify(ST.model) !== tab0 || JSON.stringify(E.effectiveModel(v)) !== eff0) falla('cambió el tablero');
      /* la cercanía de una pieza consigo misma */
      proxUI.a = vid; proxUI.b = vid;
      const px = proxResult();
      /* 0 hasta el ruido de coma flotante de la matriz de colocación (1e-14 mm) */
      if (!px || !(px.res.stats.maxAbs < 1e-9)) falla(`cercanía consigo misma ${px && px.res.stats.maxAbs}`);
      /* la longitud desarrollada no depende de dónde se coloque */
      const dev = E.developedLength(physModel(v));
      const largo = () => polilinea(E.placePath(placeMatrix(), E.buildPath(physModel(v)).samples));
      const L1 = largo(), rz0 = ST.place.rz, rx0 = ST.place.rx;
      ST.place.rz = rz0 + 47; ST.place.rx = rx0 + 13;
      const L2 = largo();
      ST.place.rz = rz0; ST.place.rx = rx0;
      if (Math.abs(L1 - L2) > 1e-6 * L1) falla(`girar movió el largo ${L1} vs ${L2}`);
      if (!(Math.abs(E.developedLength(physModel(v)) - dev) < 1e-9)) falla('desarrollada cambió al colocar');
      /* apagarlo todo devuelve la pieza exacta */
      ST.restraint.on = false; ST.load.on = false; ST.restraint.refHeld = false;
      ST.bow = E.bowStateDefault(); ST.place = { ...E.PLACE_DEFAULT }; ST.pins = [];
      if (JSON.stringify(shownPath()) !== libre0) falla('apagar todo no devolvió la pieza libre');
      if (JSON.stringify(ST.model) !== tab0) falla('apagar todo cambió el tablero');
    } catch (err) { falla('excepción ' + (err && err.message)); }
    n++;
  }
  resetAll();
  ok(`matriz de combinaciones: ${n} casos (pandeo × carga × pines × girada × cola × sección) cumplen las invariantes`,
     !malas.length, malas.slice(0, 5).join(' | '));
}

/* 1.8: la flecha de la tabla del fixture. `gravitySag()` es una fórmula cerrada
   —5wL⁴/384EI por vano, con la I de la mitad del vano— que solo lee del modelo
   DÓNDE están los apoyos (la abscisa s) y cómo está girada la sección. No suma
   la deformación que ya lleva la forma cargada, así que pasarle `shownModel()`
   asentado NO cuenta nada dos veces. Se demuestra con una viga recta biapoyada y
   con otra con un doblez en el vano. */
{
  const sec = { width: 40, thickness: 12, chamfer: 1.2, endLen: 20 };
  const mat = { E: 69000, yield: 240, rho: 2700 };
  const w = E.lineLoad(sec, mat);
  const RS = { ...E.RESTRAINT_DEFAULT, on: false, doRot: false, iters: 8 };
  const apoyo = (path, x, id) => {
    let p = { id, name: id, visible: true, x, y: 0, h: 0, tilt: 0, yaw: 0, pad: 2 };
    /* en una barra inclinada el punto de contacto corre al bajar el pedestal:
       se repite hasta que toca */
    for (let i = 0; i < 12; i++) p = { ...p, h: p.h + E.pedestalFit(path, sec, p).gap };
    return p;
  };
  /* a) la viga recta biapoyada, de libro */
  {
    const M = E.normalizeModel({ name: 'V', tail: 500, section: sec,
      bends: [E.newBend({ feed: 500, rot: 90, angle: 0, radius: 30 })] });
    const P0 = E.buildPath(M).samples;
    const peds = [apoyo(P0, 250, 'a'), apoyo(P0, 750, 'b')];
    const r = E.settle(M, [], peds, sec, RS, mat, { ...E.LOAD_DEFAULT, on: true });
    const asentada = E.gravitySag(r.model, E.buildPath(r.model).samples, sec, peds, mat);
    const centro = asentada.spans.find(s => !s.free);
    const libroL = 5 * w * centro.L ** 4 / (384 * mat.E * centro.I);
    ok('1.8 flecha de Fixture, viga recta biapoyada sobre la forma asentada: 5wL⁴/384EI con su L y su I',
       Math.abs(centro.sag - libroL) < 1e-12, `${centro.sag.toFixed(5)} mm · caída del solver ${r.drop.toFixed(5)} mm`);
  }
  /* b) una pieza con dobleces en los vanos (la demo, siete pedestales): la forma
     asentada baja décimas y la columna dice lo mismo que con la libre */
  {
    const M = E.demoModel(), P0 = E.buildPath(M).samples;
    const peds = E.seedPedestals(P0, M.section, 7).map((q, i) => ({ ...q, id: `pd${i}`, name: `P${i}` }));
    const OFF = { ...E.RESTRAINT_DEFAULT, on: false };
    const r = E.settle(M, [], peds, M.section, OFF, mat, { ...E.LOAD_DEFAULT, on: true });
    const libre = E.gravitySag(M, P0, M.section, peds, mat);
    const asentada = E.gravitySag(r.model, E.buildPath(r.model).samples, M.section, peds, mat);
    const wd = E.lineLoad(M.section, mat);
    const aMano = asentada.spans.every(sp =>
      Math.abs(sp.sag - (sp.free ? 1 / 8 : 5 / 384) * wd * sp.L ** 4 / (mat.E * sp.I)) < 1e-12);
    const dif = Math.max(...asentada.spans.map((sp, i) => Math.abs(sp.sag - libre.spans[i].sag) / libre.spans[i].sag));
    ok('1.8 con dobleces en los vanos: cada vano de la asentada es la fórmula del libro',
       aMano && asentada.spans.length === libre.spans.length);
    ok('  y la asentada no suma su caída: la flecha de la columna sale igual (<1 %) que con la libre',
       r.drop > 0.05 && dif < 0.01, `caída ${r.drop.toFixed(3)} mm · flecha máx ${libre.worst.toFixed(5)} → ${asentada.worst.toFixed(5)} mm · dif ${(dif * 100).toFixed(2)} %`);
  }
}

/* --- el hueco contra una cuna: los atajos no cambian el número ------------
   `nearestToBox()` poda tramos y reconoce mínimos en una punta sin buscarlos.
   Aquí se rehace la búsqueda a lo bruto —cada tramo entero, sin podar nada— y
   tiene que salir el MISMO número, no uno parecido: el solver de la carga
   deriva esto por diferencias de 2e-4 grados. */
console.log('\n— contacto con la cuna: atajos exactos —');
{
  const bruto = (P, sec, box) => {
    const [u, v, n] = box.e, W = sec.width / 2, H = sec.thickness / 2;
    const rSec = sec.kind === 'round' ? W : Math.sqrt(W ** 2 + H ** 2);
    const hueco = (q, p) => {
      const D = p.clone().sub(box.c), a = u.dot(D), b = v.dot(D);
      if (Math.abs(a) <= box.h[0] && Math.abs(b) <= box.h[1]) {
        const c = n.dot(D);
        return c < -rSec ? Infinity : c - E.sectionHalf(q, sec, n);
      }
      D.addScaledVector(u, -Math.max(-box.h[0], Math.min(box.h[0], a)))
       .addScaledVector(v, -Math.max(-box.h[1], Math.min(box.h[1], b)));
      const L = D.length();
      return L > 1e-12 ? L - E.sectionHalf(q, sec, D.divideScalar(L)) : -E.sectionHalf(q, sec, n);
    };
    const med = (q, p) => hueco(q, p) + 1e-12 * Math.abs(u.dot(p) - u.dot(box.c));
    let bm = Infinity, bg = Infinity;
    for (const q of P) { const m = med(q, q.p); if (m < bm) { bm = m; bg = hueco(q, q.p); } }
    for (let i = 1; i < P.length; i++) {
      const at = t => P[i - 1].p.clone().lerp(P[i].p, t);
      let lo = 0, hi = 1;
      for (let k = 0; k < 40; k++) {
        const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3;
        if (med(P[i - 1], at(a)) <= med(P[i - 1], at(b))) hi = b; else lo = a;
      }
      const p = at((lo + hi) / 2), m = med(P[i - 1], p);
      if (m < bm) { bm = m; bg = hueco(P[i - 1], p); }
    }
    return bg;
  };
  let sem = 7; const az = () => (sem = (sem * 48271) % 2147483647) / 2147483647 - .5;
  const D = E.demoModel();
  let n = 0, peor = 0;
  for (let k = 0; k < 40; k++) {
    const M = E.normalizeModel({ ...D, section: k % 4 ? D.section : { ...D.section, kind: 'round', width: 20 },
      bends: D.bends.map(b => ({ ...b, angle: b.angle + az() * 20 })) });
    const P = E.buildPath(M).samples;
    for (const p of E.seedPedestals(P, M.section, 7)) {
      if (k % 5) { p.h += az() * (k % 2 ? .01 : 12); p.x += az() * 30; p.y += az() * 30; p.yaw += az() * 20; p.tilt += az() * 8; }
      const box = E.cradleBox(p), a = E.pedestalGap(P, M.section, box), b = bruto(P, M.section, box);
      n++; peor = Math.max(peor, a === b ? 0 : Math.abs(a - b));
    }
  }
  ok('el hueco de la cuna sale igual que buscando a lo bruto', n === 280 && peor <= 1e-9, `${n} cunas · peor ${peor}`);
}

/* ======================================================================== */
console.log('\n— fase 5 (2026-12-22): barra maciza, resorte estimado, resto sin pandeo, límites por puntos, comparar —');
{
  const near = (a, b, t) => Math.abs(a - b) <= t;

  /* ---- 5.1 radio mínimo de barra MACIZA ---- */
  ok('5.1 solidRfac: de fábrica 2, rango [0, 20], 2 decimales y pendiente C.4',
     E.LIMS_DEFAULT.solidRfac === 2 && E.LIMS_RANGE.solidRfac[0] === 0 && E.LIMS_RANGE.solidRfac[1] === 20
     && E.LIMS_STEP.solidRfac === 2 && E.LIMS_PENDING.solidRfac === 'C.4');
  ok('  un documento viejo sin la clave toma el de fábrica; uno fuera de rango se topa',
     E.normLims({ axisMin: 1 }).solidRfac === 2 && E.normLims({ solidRfac: 99 }).solidRfac === 20
     && E.normLims({ solidRfac: -3 }).solidRfac === 0 && E.normLims({ solidRfac: 'x' }).solidRfac === 2);
  {
    const old = E.fromDoc({ model: E.demoModel(), bends: [], lims: { axisMin: 1, piMin: 1, scaleMin: .25, straightMin: 25, tubeRfac: 0 } });
    ok('  fromDoc de un archivo con lims anteriores abre con solidRfac = 2', old.lims.solidRfac === 2);
  }
  const mk = (sec, bends) => E.normalizeModel({ name: 'M', tail: 300, section: sec, bends });
  const rectS = { kind: 'rect', width: 30, thickness: 10, wall: 0, chamfer: 0, endLen: 0 };
  /* de plano (rot 0 → 'T'): h = espesor 10, la regla pide R interior ≥ 2·10 = 20, o sea radio de
     línea media ≥ 25. R20 y R24 no llegan; R25 y R60 sí. */
  const mT = mk(rectS, [20, 24, 25, 60].map(r => E.newBend({ feed: 300, rot: 0, angle: 40, radius: r })));
  const fT = E.feasibility(mT, E.LIMS_DEFAULT);
  ok('5.1 barra maciza de plano: marca los radios interiores bajo 2 × espesor y solo esos',
     fT.tightSolid.join(',') === '0,1', `[${fT.tightSolid}]`);
  ok('  es un AVISO: no entra en `ok` (la pieza se puede fabricar)', fT.ok === true && fT.tightSolid.length === 2);
  /* de canto (rot 90 → 'W'): h = ancho 30, pide R interior ≥ 60 → línea media ≥ 75 */
  const mW = mk(rectS, [70, 80].map(r => E.newBend({ feed: 300, rot: 90, angle: 40, radius: r })));
  ok('  de canto la medida es el ancho', E.feasibility(mW, E.LIMS_DEFAULT).tightSolid.join(',') === '0');
  const mR = mk({ kind: 'round', width: 20, thickness: 20, wall: 0, chamfer: 0, endLen: 0 },
                [45, 55].map(r => E.newBend({ feed: 300, rot: 0, angle: 40, radius: r })));
  ok('  redonda: el diámetro (R interior ≥ 40 → línea media ≥ 50)', E.feasibility(mR, E.LIMS_DEFAULT).tightSolid.join(',') === '0');
  ok('  con 0 no vigila, y con un valor mayor marca más',
     E.feasibility(mT, E.normLims({ solidRfac: 0 })).tightSolid.length === 0
     && E.feasibility(mT, E.normLims({ solidRfac: 4 })).tightSolid.length === 3);
  const hueca = mk({ ...rectS, wall: 2 }, [20].map(r => E.newBend({ feed: 300, rot: 0, angle: 40, radius: r })));
  ok('  un tubo (hueca) no entra: tiene su propia regla', E.feasibility(hueca, E.LIMS_DEFAULT).tightSolid.length === 0);
  const m0 = mk(rectS, [E.newBend({ feed: 300, rot: 0, angle: 0.5, radius: 5 })]);
  ok('  un doblez de desvío ~0 no se juzga', E.feasibility(m0, E.LIMS_DEFAULT).tightSolid.length === 0);
  ok('  y la regla de tubo no cambió (mismo radio de línea media contra el diámetro)',
     E.tubeRmin(mR.section, 'T', 1.5) === 1.5 * 20);
  ok('fibreStrain = h/(2R): 10 de espesor y R25 → 20 %; redonda Ø20 R50 → 20 %; R ≤ 0 → 0',
     near(E.fibreStrain(rectS, 'T', 25), 0.2, 1e-12) && near(E.fibreStrain(mR.section, 'T', 50), 0.2, 1e-12)
     && near(E.fibreStrain(rectS, 'W', 75), 0.2, 1e-12) && E.fibreStrain(rectS, 'T', 0) === 0);

  /* ---- 5.2 recuperación elástica estimada ---- */
  const Em = 69000, sy = 240;
  const rectM = { kind: 'rect', width: 30, thickness: 10, wall: 0, chamfer: 0, endLen: 0 };
  let peor = 0;
  for (const R of [8, 15, 25, 40, 60, 120, 200, 400, 800, 1e5]) {
    const x = R * sy / (Em * 10), f = x < 0.5 ? 3 * x - 4 * x ** 3 : 1;
    peor = Math.max(peor, Math.abs(E.springSb(rectM, 'T', R, Em, sy) - f));
  }
  ok('5.2 rectangular maciza: sb = 3x − 4x³ con x = Rσy/(E·h) hasta 0.5, y 1 desde ahí', peor < 1e-4, `peor ${peor.toExponential(2)}`);
  ok('  R enorme da EXACTAMENTE 1', E.springSb(rectM, 'T', 1e9, Em, sy) === 1 && E.springSb(rectM, 'W', 1e9, Em, sy) === 1);
  /* de canto la altura es el ancho (30): x = Rσy/(E·30) */
  {
    const R = 150, x = R * sy / (Em * 30);
    ok('  de canto la altura en el plano es el ancho', near(E.springSb(rectM, 'W', R, Em, sy), 3 * x - 4 * x ** 3, 1e-4));
  }
  {
    const D = 20, rd = { kind: 'round', width: D, thickness: D, wall: 0, chamfer: 0, endLen: 0 };
    const I = Math.PI * D ** 4 / 64, R = 0.9;      /* radio diminuto: plástico total */
    const plast = sy * D ** 3 / 6 / (Em * I * (1 / R));
    ok('  redonda con R pequeño → plástico total M = σy·D³/6',
       near(E.springSb(rd, 'T', R, Em, sy), plast, 1e-3 * plast), `${E.springSb(rd, 'T', R, Em, sy).toExponential(4)} vs ${plast.toExponential(4)}`);
    ok('  y su inercia sale exacta (πD⁴/64)', near(E.springI(rd, 'T') / I, 1, 1e-12));
    ok('  redonda hueca: inercia = exterior − interior',
       near(E.springI({ ...rd, wall: 3 }, 'T') / (Math.PI / 64 * (D ** 4 - (D - 6) ** 4)), 1, 1e-12));
    ok('  rectangular hueca: inercia = exterior − interior',
       near(E.springI({ ...rectM, wall: 2 }, 'T') / ((30 * 10 ** 3 - 26 * 6 ** 3) / 12), 1, 1e-12));
  }
  {
    const s0 = E.springSb(rectM, 'T', 100, Em, sy);
    ok('  crece con R y con σy, baja con E y con h',
       E.springSb(rectM, 'T', 200, Em, sy) > s0 && E.springSb(rectM, 'T', 100, Em, 2 * sy) > s0
       && E.springSb(rectM, 'T', 100, 2 * Em, sy) < s0
       && E.springSb({ ...rectM, thickness: 20 }, 'T', 100, Em, sy) < s0);
    let todo = true;
    for (const R of [1, 5, 20, 80, 300, 1e4]) for (const s of [rectM, { ...rectM, wall: 2 }, mR.section, { ...mR.section, wall: 2 }])
      for (const o of ['T', 'W']) { const v = E.springSb(s, o, R, Em, sy); todo = todo && v > 0 && v <= 1; }
    ok('  siempre 0 < sb ≤ 1', todo);
  }
  {
    const M = E.demoModel(), rows = E.springEstimate(M, E.MAT_DEFAULT, 1);
    const rows2 = E.springEstimate(M, E.MAT_DEFAULT, 2), rows9 = E.springEstimate(M, E.MAT_DEFAULT, 99);
    ok('  springEstimate: una fila por doblez con orientación, % y grados que vuelve = desvío × sb',
       rows.length === M.bends.length && rows.every((r, i) => r.i === i && r.ori === E.orientations(M)[i]
         && near(r.deg, E.bendTheta(M.bends[i]) * r.sb / 100, 1e-12)));
    ok('  el factor multiplica (hasta el tope de 100 %)',
       rows.every((r, i) => near(rows2[i].sb, Math.min(100, 2 * r.sb), 1e-9)) && rows9.every(r => r.sb <= 100));
  }
  ok('  Mat.sbFac: de fábrica 1; normMat lo topa a [0.1, 5]; un material viejo sin él abre con 1',
     E.MAT_DEFAULT.sbFac === 1 && E.normMat({ sbFac: 99 }).sbFac === 5 && E.normMat({ sbFac: 0 }).sbFac === 0.1
     && E.normMat({ E: 70000, yield: 250 }).sbFac === 1 && E.normMat(null).sbFac === 1);
  {
    const d = E.fromDoc({ model: E.demoModel(), bends: [], mat: { E: 70000, yield: 250, rho: 2700 } });
    ok('  fromDoc de un archivo anterior (sin sbFac) → 1; y con sbFac viaja', d.mat.sbFac === 1
       && E.fromDoc({ model: E.demoModel(), bends: [], mat: { sbFac: 1.7 } }).mat.sbFac === 1.7);
  }
  /* el factor no entra en la clave del amarre: cambiarlo no obliga a resolver */
  {
    loadModel(E.demoModel()); syncModel(); seedPinsFor(4);
    const on0 = ST.restraint.on, f0 = ST.mat.sbFac;
    ST.restraint.on = true; heldResult();
    const s0 = heldStats().solves;
    ST.mat.sbFac = 3; heldResult();
    ok('  cambiar sbFac no vuelve a resolver el amarre (no entra en su física)', heldStats().solves === s0);
    ST.mat.E = ST.mat.E + 1000; heldResult();
    ok('  y cambiar E sí', heldStats().solves === s0 + 1);
    ST.mat.E -= 1000; ST.mat.sbFac = f0; ST.restraint.on = on0; ST.pins = [];
  }
  /* ajuste con piezas */
  {
    loadModel(E.demoModel()); syncModel();
    const M = ST.model, est = E.springEstimate(M, ST.mat, 1);
    ST.datasets.length = 0;
    const real = (k, src) => {
      const cmd = M.bends.map(b => E.bendFrom(b));
      const meas = cmd.map((b, i) => E.newBend({ ...b, angle: b.angle * (1 - k * est[i].sb / 100) }));
      const d = addDataset({ ...M, bends: meas }, 'p' + k + src, src, cmd);
      return d;
    };
    ok('5.2 sin piezas no se ofrece el ajuste (pocas lecturas)', sbFromPieces().why === 'few' && sbFromPieces().fac === null);
    real(1.5, 'meas'); real(1.5, 'meas');
    const p1 = sbFromPieces();
    ok('  con 2 piezas reales (más de 3 lecturas, desvío ≥ 5°) ofrece la mediana = 1.5 y n ≥ 3',
       p1.why === null && near(p1.fac, 1.5, 1e-6) && p1.n >= 3 && p1.pieces === 2, `fac ${p1.fac} n ${p1.n}`);
    ok('  la dispersión es ~0 con piezas idénticas y hay resorte medido por doblez',
       p1.sigma < 1e-6 && p1.perBend.some(b => b && b.n === 2));
    ST.datasets.length = 0;
    real(1.5, 'sim'); real(1.5, 'verify');
    ok('  las piezas inventadas (sim / verify) NO cuentan', sbFromPieces().pieces === 0 && sbFromPieces().why === 'few');
    ST.datasets.length = 0;
    real(0.02, 'meas'); real(0.02, 'meas');
    ok('  una mediana fuera de [0.1, 5] no se ofrece', sbFromPieces().why === 'range' && sbFromPieces().fac === null);
    ST.datasets.length = 0;
    real(-1, 'meas'); real(-1, 'meas');
    ok('  una mediana no positiva no se ofrece', sbFromPieces().why === 'neg');
    ST.datasets.length = 0;
    /* desvíos < 5° se descartan: un modelo de una sola curva de 3° */
    const M3 = E.normalizeModel({ ...M, bends: [E.newBend({ feed: 300, rot: 0, angle: 3, radius: 100 }),
                                                E.newBend({ feed: 300, rot: 0, angle: 3, radius: 100 }),
                                                E.newBend({ feed: 300, rot: 0, angle: 3, radius: 100 })] });
    loadModel(M3); syncModel(); ST.datasets.length = 0;
    const cmd3 = M3.bends.map(b => E.bendFrom(b));
    addDataset({ ...M3, bends: cmd3.map(b => E.newBend({ ...b, angle: b.angle * 0.9 })) }, 'poca', 'meas', cmd3);
    ok('  los desvíos menores de 5° se descartan: con 3° no hay lecturas que valgan', sbFromPieces().n === 0);
    ST.datasets.length = 0;
    loadModel(E.demoModel()); syncModel();
  }

  /* ---- 5.3 compensar solo el resto ---- */
  {
    loadModel(E.demoModel()); syncModel();
    const v0 = ST.variants[0], M = ST.model;
    const pf = { id: 'b9', name: 'Lote', spread: 20, items: [E.newBowItem({ dir: 'T', at: 0, len: 0, dev: 20 })] };
    ST.bow = { on: true, profiles: [pf], link: { [v0.id]: 'b9' } }; bowChanged();
    const band = E.bowScanBand(M, pf);
    const pred = band.mid.rows.map(r => r.dInt);
    const nomI = E.internalAngles(M);
    const orden = pred.map((p, i) => [Math.abs(p || 0), i]).sort((a, b) => b[0] - a[0]);
    const k = orden[0][1];
    const vistos = [k, orden[1][1]];
    const medir = e => nomI.map((a, i) => (vistos.includes(i) ? a + pred[i] + e : null));
    const probar = e => {
      ST.variants = ST.variants.slice(0, 1); ST.active = v0.id; syncModel();
      ST.datasets.length = 0;
      const ds = addAngleDataset('con pandeo', medir(e)); ST.dsActive = ds.id;
      angUI.rep = -1; angUI.bow = true;
      const S = angSummary(M), bv = bowView(M, S);
      const nv0 = ST.variants.length, src = bv.src;
      const intAntes = E.internalAngles(E.effectiveModel(src));
      const id = applyAngleRecRows(bv.fixed.rows, bv.src, bv.bname, T('angBowSuffix'));
      const w = ST.variants.find(v => v.id === id);
      return { ds, S, bv, w, id, nv0, intAntes, intDespues: E.internalAngles(E.effectiveModel(w)), src };
    };
    const r = probar(0.8);
    ok('5.3 el veredicto se arma con la convención del escáner (medido − diseño, + = más abierto): pandeo + 0.8° de máquina → resto 0.8',
       r.bv.kind === 'ok' && near(r.bv.X.rows[k].resid, 0.8, 1e-9), `resto ${r.bv.X.rows[k] && r.bv.X.rows[k].resid}`);
    ok('  con meas = pred + e el tablero nuevo cambia el interno en −e en cada doblez medido (bendDelta = +e)',
       vistos.every(i => near(r.intDespues[i] - r.intAntes[i], -0.8, 1e-6)
         && near(r.bv.fixed.rows[i].recDelta, 0.8, 1e-6)),
       vistos.map(i => (r.intDespues[i] - r.intAntes[i]).toFixed(4)).join(','));
    ok('  y los dobleces sin lectura no se tocan',
       r.intDespues.every((a, i) => vistos.includes(i) || near(a, r.intAntes[i], 1e-9)));
    ok('  el nombre lo distingue («… · comp 1 (sin pandeo)»), el original queda intacto y el clon no hereda el lote',
       r.w.name === `${r.ds.board.name} · comp 1 (sin pandeo)` && r.src.name === r.ds.board.name
       && ST.variants.length === r.nv0 + 1 && ST.bow.link[r.w.id] === undefined);
    ok('  la corrección es exactamente la columna «Resto» (con el signo de siempre)',
       vistos.every(i => near(r.bv.fixed.rows[i].recDelta, r.bv.X.rows[i].resid, 1e-6)));
    const z = probar(0);
    ok('  con e = 0 no cambia nada: el pandeo explica toda la desviación y no hay nada que compensar',
       z.intDespues.every((a, i) => near(a, z.intAntes[i], 1e-6)) && z.bv.X.verdict === 'yes' || z.bv.X.verdict === 'ok');
    /* sin lote, sin botón */
    ST.bow = E.bowStateDefault(); bowChanged();
    ok('  sin lote ligado no hay vista del pandeo (el botón no existe)', bowView(M, angSummary(M)).kind === 'nolink');
    /* con el borrador (sin pieza) funciona igual */
    ST.datasets.length = 0; ST.dsActive = '';
    ST.bow = { on: true, profiles: [pf], link: { [ST.active]: 'b9' } }; bowChanged();
    angUI.draft = medir(0.8); angUI.brd = '';
    const bd = bowView(M, angSummary(M));
    ok('  vale también con el borrador (sin pieza creada)',
       bd.kind === 'ok' && near(bd.fixed.rows[k].recDelta, 0.8, 1e-6));
    ST.bow = E.bowStateDefault(); bowChanged(); angUI.draft = []; angUI.bow = false;
    ST.variants = ST.variants.slice(0, 1); ST.active = ST.variants[0].id; syncModel();
    ST.datasets.length = 0;
  }

  /* ---- 5.4 «por puntos» con los límites de Compensar ---- */
  {
    const B = E.demoModel(), nom = E.ptNominal(B, 'pivot', 0);
    const base = () => ({ edits: nom.map(() => [0, 0, 0]), meas: nom.map(() => null), gain: 1, align: 'pivot', ref: B });
    const medida = (inp, i, d) => { inp.meas[i] = [nom[i][0] + d[0], nom[i][1] + d[1], nom[i][2] + d[2]]; return inp; };
    const LIM = { dead: 0.05, deadFeed: 0.1, maxStep: 5, maxStepFeed: 10 };
    const tableros = r => JSON.stringify(r.bends.map(b => [b.dFeed, b.dRot, b.dAngle]));
    const sinL = E.pointsSolve(B, medida(base(), 4, [3, 1, 0]), 'pivot', 0);
    ok('5.4 sin `limits` el resultado es el de siempre (no cambia ninguna cifra ni añade campos)',
       sinL.cut === undefined && sinL.cutTail === undefined);
    const holgados = E.pointsSolve(B, { ...medida(base(), 4, [3, 1, 0]), limits: LIM }, 'pivot', 0);
    ok('  con límites que no actúan devuelve la barra B tal cual, bit a bit',
       JSON.stringify(holgados) === JSON.stringify(sinL));
    const todoCero = E.pointsSolve(B, { ...medida(base(), 4, [3, 1, 0]), limits: { dead: 0, deadFeed: 0, maxStep: 0, maxStepFeed: 0 } }, 'pivot', 0);
    ok('  y con todo a 0 (apagados) también', JSON.stringify(todoCero) === JSON.stringify(sinL));
    const tope = E.pointsSolve(B, { ...medida(base(), 4, [3, 1, 0]), limits: { dead: 0.05, deadFeed: 0.1, maxStep: 0.2, maxStepFeed: 0.3 } }, 'pivot', 0);
    ok('  el tope recorta la corrección medida: ningún Δ pasa de 0.2° (ángulo y rodado) ni de 0.3 mm (avance)',
       tope.bends.every(b => Math.abs(b.dAngle) <= 0.2 + 1e-9 && Math.abs(b.dRot) <= 0.2 + 1e-9 && Math.abs(b.dFeed) <= 0.3 + 1e-9)
       && tope.bends.some(b => near(Math.abs(b.dAngle), 0.2, 1e-9)));
    ok('  y dice qué recortó, por doblez y por tipo',
       !!tope.cut && tope.cut.length === B.bends.length && tope.cut.some(c => c.angle === 'max') && tope.cut.some(c => c.feed === 'max')
       && tope.cut.some(c => c.rot === 'max'));
    ok('  con el recorte se recalculan got, resid y la barra: el residuo sube',
       tope.maxResid > sinL.maxResid + 0.5 && tope.model !== sinL.model
       && tableros(tope) !== tableros(sinL));
    /* banda muerta: un error de 0.02 mm da correcciones de centésimas de grado */
    const chico = E.pointsSolve(B, medida(base(), 4, [0.02, 0.01, 0]), 'pivot', 0);
    const hay = chico.bends.some(b => Math.abs(b.dAngle) > 1e-6 || Math.abs(b.dRot) > 1e-6 || Math.abs(b.dFeed) > 1e-6);
    const muerto = E.pointsSolve(B, { ...medida(base(), 4, [0.02, 0.01, 0]), limits: { dead: 0.05, deadFeed: 0.1, maxStep: 5, maxStepFeed: 10 } }, 'pivot', 0);
    ok('  banda muerta: la corrección por debajo de 0.05° / 0.1 mm se ignora y queda el tablero',
       hay && !!muerto.cut && muerto.cut.some(c => c.angle === 'dead' || c.rot === 'dead' || c.feed === 'dead')
       && muerto.bends.every(b => b.dAngle === 0 && b.dRot === 0 && b.dFeed === 0)
       && JSON.stringify(muerto.model.bends) === JSON.stringify(B.bends));
    /* la banda es sobre el ERROR (= corrección / ganancia): con ganancia 0.5 la corrección es la mitad
       pero el error que decide es el mismo */
    const g5 = E.pointsSolve(B, { ...medida(base(), 4, [0.02, 0.01, 0]), gain: 0.5, limits: { dead: 0.05, deadFeed: 0.1, maxStep: 5, maxStepFeed: 10 } }, 'pivot', 0);
    ok('  con ganancia 0.5 la banda muerta se aplica al error, no a la corrección ya escalada', !!g5.cut && g5.cut.some(c => c.angle === 'dead' || c.rot === 'dead'));
    const g0 = E.pointsSolve(B, { ...medida(base(), 4, [3, 1, 0]), gain: 0, limits: LIM }, 'pivot', 0);
    ok('  ganancia 0 no divide por cero ni da NaN', g0.bends.every(b => isFinite(b.dAngle) && isFinite(b.dRot) && isFinite(b.dFeed)) && isFinite(g0.dTail));
    /* las ediciones NUNCA se recortan */
    const conEd = (lim) => { const i = base(); i.edits[4] = [30, 0, 0]; medida(i, 7, [0.02, 0, 0]); return E.pointsSolve(B, { ...i, limits: lim }, 'pivot', 0); };
    const edSolo = (() => { const i = base(); i.edits[4] = [30, 0, 0]; return E.pointsSolve(B, i, 'pivot', 0); })();
    const edTope = conEd({ dead: 0.05, deadFeed: 0.1, maxStep: 0.1, maxStepFeed: 0.1 });
    ok('  la edición tecleada NUNCA se recorta: con un tope de 0.1 la barra sigue llevando las ediciones completas',
       edSolo.bends.some(b => Math.abs(b.dAngle) > 1) && tableros(edTope) === tableros(edSolo)
       && JSON.stringify(edTope.model.bends) === JSON.stringify(edSolo.model.bends));
    /* sin medidas, con límites: idéntico al de siempre */
    const sinM = base(); sinM.edits[4] = [10, 0, 0];
    ok('  sin ninguna medida los límites no cambian nada',
       JSON.stringify(E.pointsSolve(B, { ...sinM, limits: LIM }, 'pivot', 0)) === JSON.stringify(E.pointsSolve(B, sinM, 'pivot', 0)));
  }
  {
    /* el estado: ptResult() pasa los límites de ST.comp y el interruptor del borrador */
    loadModel(E.demoModel()); syncModel();
    ptUI.vid = ''; ptUI.sig = ''; ptUI.edits = []; ptUI.meas = []; ptUI.align = 'pivot'; ptUI.dof = 'all'; ptUI.gain = 1;
    ptResult();
    const nom = ptResult().rows[4].nom;
    setPtMeas(4, 0, nom[0] + 3); setPtMeas(4, 1, nom[1] + 1); setPtMeas(4, 2, nom[2]);
    const c0 = { ...ST.comp };
    ST.comp.maxStep = 0.2; ST.comp.maxStepFeed = 0.3;
    ptUI.limits = true;
    const con = ptResult();
    ptUI.limits = false;
    const sin = ptResult();
    ok('5.4 ptResult: con el interruptor encendido usa los límites de ST.comp (y entran en la clave de caché)',
       !!con.cut && !sin.cut && con !== sin && ptUI.limits === false);
    ptUI.limits = true; ST.comp.maxStep = 1e5; ST.comp.maxStepFeed = 1e5;
    ok('  y cambiar el tope en Límites invalida la caché', ptResult() !== con && !ptResult().cut, JSON.stringify(ptResult().cut));
    Object.assign(ST.comp, c0); ptUI.limits = true; ptUI.sig = ''; ptUI.meas = []; ptUI.edits = [];
    ok('  el borrador `limits` nace encendido y no es parte de ST ni del documento',
       ptUI.limits === true && !('limits' in ST) && !JSON.stringify(ST).includes('"limits":true'));
  }

  /* ---- 5.5 comparar dos condiciones ---- */
  {
    const resetAll = () => {
      ST.restraint.on = false; ST.load.on = false; ST.load.hold = 'clamp'; ST.restraint.refHeld = false;
      ST.pins = []; ST.view.cmp = 'design'; ST.bow = E.bowStateDefault();
    };
    loadModel(E.demoModel()); syncModel(); resetAll();
    const v0 = ST.variants[0];
    seedPinsFor(4);
    const pf = { id: 'b7', name: 'Lote', spread: 20, items: [E.newBowItem({ dir: 'T', at: 0, len: 0, dev: 2 })] };
    ST.bow = { on: true, profiles: [pf], link: { [v0.id]: 'b7' } }; bowChanged();
    const fotoST = () => JSON.stringify(ST);
    const antes = fotoST(), slots0 = heldSlots().join(',');

    /* igual que lo de pantalla, y EXACTO */
    ST.restraint.on = true; ST.restraint.refHeld = true;
    const scr = shownFormOf(v0), fu = formUnder(v0, { bow: true, load: false, pins: true }, 'cmpB');
    ok('5.5 con las condiciones de pantalla y mirando la sujeta, formUnder da EXACTAMENTE lo de shownFormOf',
       fu.model === scr.model && fu.A.equals(scr.A) && JSON.stringify(fu.A.elements) === JSON.stringify(scr.A.elements));
    ST.load.on = true; ST.load.hold = 'free';
    const scr2 = shownFormOf(v0), fu2 = formUnder(v0, { bow: true, load: true, pins: true }, 'cmpB');
    ok('  también con carga «libre» (lleva el asentamiento)', fu2.model === scr2.model && fu2.A.equals(scr2.A));
    ST.load.on = false; ST.load.hold = 'clamp'; ST.restraint.on = false; ST.restraint.refHeld = false;

    /* libre y recta: ni pandeo ni amarre ni carga, aunque la pantalla los tenga */
    ST.restraint.on = true; ST.load.on = true;
    const rec = formUnder(v0, { bow: false, load: false, pins: false }, 'cmpA');
    ok('  A = libre y recta aunque la pantalla tenga pandeo, pines y carga: la pieza efectiva, sin `_bow`',
       rec.held === null && !('_bow' in rec.model) && JSON.stringify(rec.model) === JSON.stringify(E.effectiveModel(v0)));
    const curva = formUnder(v0, { bow: true, load: false, pins: false }, 'cmpB');
    ST.load.hold = 'free';
    const cargada = formUnder(v0, { bow: false, load: true, pins: true }, 'cmpB');
    ST.load.hold = 'clamp';
    ok('  con el pandeo la pieza es la pandeada, y con la carga sobre los pines cambia otra vez (y trae lo que resolvió el solver)',
       '_bow' in curva.model && curva.held === null && !!cargada.held
       && JSON.stringify(cargada.model.bends) !== JSON.stringify(rec.model.bends));
    ST.restraint.on = false; ST.load.on = false;

    ok('  formUnder deja ST idéntico (JSON) antes y después', fotoST() === antes);
    let tiro = false;
    try { formUnder(null, { bow: true, load: true, pins: true }, 'cmpA'); } catch { tiro = true; }
    ok('  ni siquiera si lanza', tiro && fotoST() === antes);
    ok('  usa solo dos ranuras propias, que condRelease suelta, y no toca las de pantalla',
       heldSlots().filter(s => s.startsWith('cmp')).length <= 2);
    condRelease();
    ok('  condRelease las libera', !heldSlots().some(s => s.startsWith('cmp')) && heldSlots().join(',') === slots0);

    /* la cuenta de comparar */
    const P = (x) => x.map(([a, b, c]) => new Vector3(a, b, c));
    const rectos = P([[0, 0, 0], [100, 0, 0], [200, 0, 0], [300, 0, 0]]);
    const curv = P([[0, 0, 0], [100, 0, 0], [200, 0, 0], [300, 0, 0]]);
    const iden = E.condCompare(rectos, curv);
    ok('  condCompare: dos piezas iguales no se mueven ni cambian de ángulo',
       iden.tipDist === 0 && iden.maxMove.mm === 0 && iden.maxAng.at === -1 && iden.rows.every(r => near(r.intA, 180, 1e-9) && r.dInt === 0));
    const ang = P([[0, 0, 0], [100, 0, 0], [200, 0, 0], [300, 20, 0]]);
    const cc = E.condCompare(rectos, ang);
    ok('  condCompare: mover la punta 20 mm cambia el último doblez (más cerrado → Δ < 0) y sale la distancia',
       near(cc.tipDist, 20, 1e-9) && cc.maxMove.at === 3 && cc.maxAng.at === 1 && cc.maxAng.deg < 0
       && near(cc.tip.y, 20, 1e-9) && near(cc.rows[1].move, 0, 1e-9));
    ok('  y el PI de un doblez se mueve en su fila', near(E.condCompare(rectos, P([[0, 0, 0], [100, 5, 0], [200, 0, 0], [300, 0, 0]])).rows[0].move, 5, 1e-9));
    resetAll(); ST.bow = E.bowStateDefault(); bowChanged();
  }
}

console.log(`\n${fails ? fails + ' PRUEBA(S) FALLARON' : 'todas las pruebas pasaron'}\n`);
process.exit(fails ? 1 : 0);
