/* --------------------------------------------------------------- acciones --
   Lo que el usuario PIDE: editar una celda, mover un punto, duplicar un
   modelo, abrir o guardar un archivo, aplicar la compensacion. Los eventos de
   al lado solo traducen un clic o un `change` a una de estas llamadas; aqui
   no se escucha nada del DOM.                                              */
import * as E from '../engine.ts';
import { T } from '../i18n.ts';
import type { DeltaKey, Model, Variant, BowProfile } from '../types.ts';
import { bowUI, bowCur } from '../panels/bow.ts';
import { bowRedraw, bowEditAction } from './bowedit.ts';
import {
  ST, V, VAR_COLORS, syncModel, newVid, loadModel,
  activeDataset, addDataset, syncCommand, resetCommand,
  addMark, addPedestal, setPedestals, seedFixture, shownPath, shownPis,
  marksPis, repivot,
  addPin, setPins, seedPinsFor,
  syncTweak, zeroTweak, compensatedCommand, loopMeasured, loopPieces,
  measuredSpringback, sbFromPieces, addAngleDataset, setBoard, angleSummary, applyAngleRec, applyAngleRecRows, angMode, splitReports, applyAngleRecEach, reportsOf, addNominalVariant, addRealVariant, designOf, nominalModel,
  addReport, refModel, bowChanged,
} from '../state.ts';
import { bendsMoved, mapDel, mapIns } from '../studystate.ts';
import { angUI, angVals, angleDs, angRepIdx, angSummary, countTyped, draftBoard, bowView } from '../panels/angles.ts';
import { condNow, condSwap } from '../condstate.ts';
import { ptUI, applyPointsTarget, addPointsDataset, clearPt, ptAllMeasured } from '../ptstate.ts';
import { rebuildScene, fitView } from '../scene.ts';
import { drawRibbon } from '../ribbon.ts';
import {
  renderShell, renderLeft, renderSide, renderRight, renderStatus, renderPanels,
  markRejected, saveFocus, restoreFocus, dropPendingEdit,
} from '../panels.ts';
import { makeReport } from '../report.ts';
import { renderAll, refresh, refreshTable, toggleSolo, setMode, openDrawer } from './render.ts';
import { undo, redo } from './history.ts';
import {
  saveJson, openJson, importPieces, exportPoints, exportCommand, exportStep,
} from './files.ts';

const clamp = E.clamp;

/** Editar puntos trabaja sobre la geometría EFECTIVA, así que primero hay que
 *  fundir los Δ en la base o se perderían sin avisar. */
function bakeGuard(): boolean {
  const v = V();
  E.syncDeltas(v);
  if (!E.hasDeltas(v)) return true;
  if (!confirm(T('bakeAsk'))) return false;
  E.bakeDeltas(v);
  syncModel();
  return true;
}

/* Radio y ángulo mueven `trim = radio · tan(θ/2)`, que es lo que el doblez le
   come a la recta POR LOS DOS LADOS. Como ahora la recta es lo que se teclea, es
   ella la que no se mueve: se recolocan los avances.

   `rot` ESTUVO en esta lista y se fue el 2026-09-25. Era una creencia de cuando
   el rodado era una componente del doblez: el trim no depende de él, porque
   `bendDecomp()` saca theta del ángulo y nada más —`trimOf()` con el mismo
   doblez a 0°, 45°, 90° y 180° de rodado da 15.450829974269539 las cuatro
   veces—, así que teclear un rodado entraba por el camino caro, recalculaba
   `straight + trim + trim` sobre la misma recta y devolvía el avance de vuelta.
   Medido antes de quitarlo, 135 casos —los 15 dobleces de la demo por nueve
   rodados de -180 a 180—: el peor cambio de avance es 0.000e+0 mm y el de la
   cola también, o sea que la ida y vuelta salía bit a bit idéntica. Se va por lo
   que hacía de más, no porque moviera un número. */
const TRIM_KEYS = ['radius', 'angle'];

export function editBend(i: number, key: DeltaKey, val: number): void {
  const v = V();
  E.syncDeltas(v);
  const B = v.base.bends;
  if (!(i >= 0 && i < B.length)) return;
  if (!TRIM_KEYS.includes(key)) {
    B[i][key] = val;
    syncModel(); syncCommand(); refreshTable();
    return;
  }
  /* Solo cambian las rectas que tocan al doblez i: la suya y la del siguiente
     —o la cola, si es el último—. Se recolocan solo esas dos para no arrastrar
     el error de ida y vuelta en las quince filas a cada edición. */
  const rectaI = E.straightOf(v.base, i);
  const sig = i + 1 < B.length ? i + 1 : -1;
  const rectaSig = sig >= 0 ? E.straightOf(v.base, sig) : 0;
  const cola = i === B.length - 1 ? E.tailStraight(v.base) : null;
  /* Y las de la PIEZA, que con un Δ puesto NO son las mismas: el Δ de avance es
     un desplazamiento fijo, pero los trims con los que se descuenta cambian al
     cambiar el ángulo de la base. Sin esto quedaba un residuo —0.0026 mm en el
     banco— y la columna del Δ de la Recta volvía a encenderse sola. */
  const piezaAntes = E.straightsAt(v, i);

  B[i][key] = val;

  /* feedForStraight solo lee los trims, nunca los avances: una pasada basta */
  B[i].feed = E.feedForStraight(v.base, i, rectaI);
  if (sig >= 0) B[sig].feed = E.feedForStraight(v.base, sig, rectaSig);
  if (cola !== null) v.base.tail = cola + E.trimOf(B[B.length - 1]);

  E.holdStraights(v, i, piezaAntes);

  syncModel(); syncCommand(); refreshTable();
}
/** Columna «Recta»: es LA columna que se teclea. Guarda el `feed` (PI a PI),
 *  que sigue siendo el estado del JSON y lo que se manda a la máquina; el
 *  avance de la tabla es solo la lectura de ese estado.
 *
 *  Trabaja sobre la BASE, igual que el resto de columnas editables: su Δ va al
 *  lado, y sumar un Δ a `feed` suma exactamente lo mismo a la recta, porque los
 *  trims no dependen del avance. */
export function editStraight(i: number, val: number): void {
  const v = V();
  E.syncDeltas(v);
  if (!(i >= 0 && i < v.base.bends.length)) return;
  if (!isFinite(val)) return;
  v.base.bends[i].feed = E.feedForStraight(v.base, i, val);
  syncModel(); syncCommand(); refreshTable();
}
/** Δ de la columna «Recta»: se teclea un Δ de RECTA y se guarda el Δ de
 *  AVANCE, igual que la columna de arriba teclea una recta y guarda un avance.
 *
 *  El Δ del avance NO vale como columna: un Δ de ángulo mueve la recta sin
 *  tocar el avance, así que la columna marcaría cero mientras la fila cambia
 *  de largo y Σ L dejaría de cuadrar con lo que suma la fila. Ver
 *  `feedDeltaForStraightDelta()`. */
export function editStraightDelta(i: number, val: number): void {
  const v = V();
  E.syncDeltas(v);
  if (!(i >= 0 && i < v.deltas.length)) return;
  if (!isFinite(val)) return;
  /* El efectivo se saca ANTES de escribir: effectiveModel() llama por dentro a
     syncDeltas(), que reemplaza `v.deltas` por objetos nuevos, y la asignacion
     aterrizaria en el objeto viejo que se acaba de tirar. */
  const eff = E.effectiveModel(v);
  v.deltas[i].feed = E.feedDeltaForStraightDelta(v.base, eff, i, val);
  syncModel(); syncCommand(); refreshTable();
}
/** Δ de la recta de SALIDA (compensación de la cola post doblado). Se teclea
 *  en la unidad de la recta y se guarda como `tailDelta` (PI a PI). */
export function editTailDelta(val: number): void {
  const v = V();
  if (!isFinite(val)) return;
  const eff = E.effectiveModel(v);
  /* eff lleva el tailDelta viejo, pero da igual: los trims no dependen de la cola */
  v.tailDelta = E.tailDeltaForStraightDelta(v.base, eff, val);
  syncModel(); syncCommand(); refreshTable();
}
/** La cola, tecleada de TANGENCIA A TANGENCIA como el resto de longitudes.
 *  Guarda el PI a PI, que es lo que sigue yendo al JSON y a la máquina. */
export function editTail(val: number): void {
  const v = V();
  if (!isFinite(val)) return;
  v.base.tail = E.tailForStraight(v.base, val);
  syncModel(); syncCommand(); refreshTable();
}
/** Δ de una columna de la tabla. Un Δ de ángulo o de radio RECOLOCA los Δ de
 *  avance para dejar las rectas de la pieza donde estaban, igual que editar el
 *  ángulo en la BASE. La cuenta está en `setDelta()`, en el motor, porque la
 *  tabla de ajustes de quien opera no puede cambiar sola y eso hay que poder
 *  probarlo sin navegador. */
export function editDelta(i: number, key: DeltaKey, val: number): void {
  E.setDelta(V(), i, key, val);
  syncModel(); syncCommand(); refreshTable();
}
/** Edición ABSOLUTA en el espacio de los PI: mover un punto deja los demás
 *  donde están y la cadena se recalcula por inversa. Es lo contrario de editar
 *  un ángulo en la tabla LRA, que hace girar todo lo que va después. */
export function editPoint(i: number, key: 'x' | 'y' | 'z', val: number): void {
  if (!bakeGuard()) { renderRight(); return; }
  const v = V();
  const P = E.fk(v.base).pis;
  if (!(i >= 0 && i < P.length)) return;
  P[i][key] = val;
  v.base = E.movePi(v.base, i, [P[i].x, P[i].y, P[i].z]);
  E.syncDeltas(v);
  syncModel(); syncCommand(); refresh();
}

/** Deshace o rehace y repinta todo.
 *
 *  El documento vuelve entero, así que hay que repintar entero; lo que NO se
 *  toca es la cámara: `fitView()` no se llama a propósito, porque deshacer
 *  devuelve datos y no la vista desde la que se estaban mirando.
 *
 *  LO QUE SE ESTÁ TECLEANDO NO ES UNA EDICIÓN, y se tira ANTES de restaurar.
 *  Ctrl+Z vale también desde dentro de un campo (ver bindKeyboard()), y ese
 *  campo sigue sucio. Si se deja, el repintado lo arranca del documento, su
 *  `blur` dispara el `change`, y ese `change` escribe el texto sin confirmar
 *  ENCIMA del documento que se acaba de restaurar y lo apila: la pila de
 *  deshacer no baja, el rehacer se vacía y en pantalla se queda el número a
 *  medio escribir. Sin un solo error en consola. Se reprodujo en el cajón de
 *  colocación, y la tabla de abajo tenía el mismo camino.
 *
 *  Soltar el campo en el repintado, que es lo que hace renderRight(), aquí no
 *  basta: solo ordena, y el `change` sigue llegando DESPUÉS de restaurar.
 *  Confirmarlo antes tampoco: sería apilar un paso que nadie confirmó para
 *  gastar el Ctrl+Z en quitarlo. Se hace lo que hace Escape —devolver el campo
 *  a como estaba al entrar— y el cursor vuelve a su sitio, ya sobre el valor
 *  restaurado. */
function stepHistory(fn: () => boolean): void {
  const f = saveFocus();
  dropPendingEdit();
  if (fn()) renderAll();
  restoreFocus(f);
}

/** Guarda el ajuste manual de una celda de compensación.
 *  El texto puede ser un número (reemplaza) o una cuenta sobre `c`, el valor
 *  que calculó el lazo. Si no se entiende, no se toca nada. */
export function editTweak(i: number, key: 'angle' | 'rot' | 'feed', text: string): void {
  const M = ST.model!, D = activeDataset();
  if (!D) return;
  syncTweak(M.bends.length);
  if (!(i >= 0 && i < ST.tweak.length)) return;
  /* el mismo medido que muestra la tabla, o el ajuste escrito a mano se
     guardaría contra un cálculo distinto del que se ve */
  const calc = E.compensate(ST.command, M.bends, loopMeasured() || D.model.bends,
                            ST.comp, E.orientations(M));
  /* el Δ de ángulo va en sentido de doblez: + dobla más, sea cual sea el signo
     del ángulo del comando (rodado y avance, crudos) */
  const sCalc = key === 'angle' ? E.bendSense(ST.command[i][key]) : 1;
  const dCalc = sCalc * (calc[i][key] - ST.command[i][key]);
  /* lo que la celda ENSEÑA es el cálculo del lazo más el ajuste ya escrito;
     eso es `v`, y es sobre lo que opera un `+` o un `-` al principio */
  const mostrado = dCalc + (ST.tweak[i][key] || 0);
  const v = E.evalCell(text, dCalc, mostrado);
  /* Texto que no se entiende: NO se guarda, pero tampoco se esfuma. Volver al
     valor de antes sin decir nada es indistinguible de haberlo aceptado —un
     ajuste válido que no mueve la celda se ve igual—, así que el texto se
     queda a la vista en rojo y el tooltip dice qué se admite. */
  if (v === null) {
    renderRight();
    markRejected(`[data-tw="${i}"][data-k="${key}"]`, text, T('cellBad'));
    return;
  }
  ST.tweak[i][key] = v - dCalc;
  renderRight(); renderSide(); renderStatus();
}

/* -------------------------------------------------------------- sección */
/** Cambia la FORMA de la barra del modelo activo.
 *
 *  Va por `normSection()` y no escribiendo la clave a pelo, que es lo que hace
 *  que cambiar de forma sanee de paso lo que ya había: una pared de 6 mm es
 *  legal en una pletina de 40×12 y deja de serlo en una redonda de Ø10, y así
 *  sale topada en vez de dando un área negativa.
 *
 *  Escribe en `base` —el dato del modelo— y no en el efectivo, como todo lo que
 *  se edita: el efectivo se recalcula solo en `syncModel()`. */
export function setSecKind(kind: string): void {
  const v = V();
  if (kind !== 'rect' && kind !== 'round') return;
  if (v.base.section.kind === kind) return;
  v.base.section = E.normSection({ ...v.base.section, kind });
  syncModel();
  refresh();
}

/** De dónde sale la FIBRA NEUTRA de la barra del modelo activo.
 *
 *  Por `normSection()` y no escribiendo la clave a pelo, por lo mismo que
 *  `setSecKind()`: así una K fuera de rango sale topada en vez de entrar. No
 *  mueve ni un PI —la fibra cuenta barra, no coloca puntos— pero sí cambia la
 *  longitud de corte, así que se repinta entero. Ver engine/fibre.ts. */
export function setKMode(mode: string): void {
  const v = V();
  if (mode !== 'center' && mode !== 'din' && mode !== 'fixed') return;
  if (v.base.section.kMode === mode) return;
  v.base.section = E.normSection({ ...v.base.section, kMode: mode });
  syncModel();
  refresh();
}

/* ------------------------------------------------------------ variantes */
export function variantById(id: string): Variant | undefined { return ST.variants.find(v => v.id === id); }

export function varActivate(id: string): void {
  if (!variantById(id)) return;
  ST.active = id; ST.sel = -1;
  syncModel(); syncCommand(); refresh();
}
export function varDuplicate(v: Variant | undefined): void {
  if (!v) return;
  const n = ST.variants.length;
  const w = E.cloneVariant(v, `${v.name} · ${n + 1}`,
                           VAR_COLORS[n % VAR_COLORS.length], newVid());
  ST.variants.push(w);
  varActivate(w.id);
}
export function varDelete(id: string): void {
  if (ST.variants.length <= 1) return;
  ST.variants = ST.variants.filter(v => v.id !== id);
  const ids = ST.variants.map(v => v.id);
  if (!ids.includes(ST.active as string)) ST.active = ids[0];
  if (!ids.includes(ST.ref as string)) ST.ref = ids[0];
  ST.sel = -1;
  syncModel(); syncCommand(); refresh();
}

/* ----------------------------------------- los interruptores de condiciones --
   Los cuatro de la tira de condiciones (panels/conditions.ts) tienen un control
   original en su pestaña. Los dos caminos —el control y el botón de la tira—
   pasan por AQUÍ, para que cambien exactamente lo mismo y repinten lo mismo. */

/** La carga (peso propio). Encenderla enciende las capas del amarre, como el
 *  interruptor de la pestaña Pines: si no, se activa y en el 3D no cambia nada
 *  visible, que se lee como que no funcionó. Los pedestales también, que con
 *  peso pasan a ser parte del cálculo y no un adorno. */
export function setLoadOn(on: boolean): void {
  ST.load.on = on;
  if (on) { ST.layers.held.on = true; ST.layers.fix.on = true; }
}
/** El amarre por pines. Encenderlo enciende sus dos capas, por lo mismo. */
export function setRestraintOn(on: boolean): void {
  ST.restraint.on = on;
  if (on) { ST.layers.pins.on = true; ST.layers.held.on = true; }
}
/** Después de tocar el amarre, la carga o un pin: cambia la FORMA de la pieza,
 *  así que se repinta la cabecera y la tira, la tabla, la barra de estado (que
 *  lleva el aviso de sujeta y el peor esfuerzo), el cajón (la tarjeta del modelo
 *  dice si choca), la escena y la cinta. */
export function repaintHold(): void {
  renderShell(); renderLeft(); renderRight(); renderStatus(); rebuildScene(); drawRibbon();
}
/** «Medir contra»: diseño recto o diseño con pandeo. Es estado de VISTA: cambia
 *  lo que se mira (Medir y los colores de la escena) y no toca la compensación
 *  ni apila un paso. */
export function setCmp(v: string): void {
  ST.view.cmp = v === 'bow' ? 'bow' : 'design';
  renderAll(); rebuildScene(); drawRibbon();
}
/** Lleva a una pestaña de Modelar desde cualquier modo (el chip de la barra de
 *  estado y la tira de condiciones). La pestaña se fija ANTES de cambiar de modo,
 *  que es quien repinta. El resalte 3D del pandeo vive solo con su pestaña
 *  abierta, así que entrar o salir de ella reconstruye la escena. */
export function goTab(tab: string): void {
  const antes = ST.tab;
  ST.tab = tab;
  if (ST.mode !== 'model') { setMode('model'); return; }
  renderShell(); renderRight();
  if (antes !== tab && (antes === 'bow' || tab === 'bow')) rebuildScene();
}

/* ------------------------------------------------------------- acciones */
/** `predict()` guarda dos cifras de resumen sobre el modelo predicho que
 *  `Model` no declara (son de presentación, no del dominio): se tipan aquí,
 *  sin tocar types.ts. */
type Predicted = Model & { _maxA: number; _tip: number };

function predict(): void {
  const M = ST.model!, ori = E.orientations(M);
  const bends = E.simulate(ST.command, ST.proc, ori, false);
  const pm = { ...M, bends, tail: M.tail } as Predicted;
  const p1 = E.fk(pm).pis, p0 = E.fk(M).pis;
  pm._maxA = bends.reduce((a, b, i) => Math.max(a, Math.abs(b.angle - M.bends[i].angle)), 0);
  pm._tip = p1[p1.length - 1].distanceTo(p0[p0.length - 1]);
  ST.pred = pm;
}

function simPart(verify: boolean): void {
  const M = ST.model!;
  syncCommand();
  const bends = E.simulate(ST.command, ST.proc, E.orientations(M), true);
  addDataset({ ...M, bends, tail: M.tail },
             `${T('piece')} ${ST.datasets.length + 1}${verify ? ' ✓' : ''}`,
             verify ? 'verify' : 'sim');
  ST.proc.seed = (ST.proc.seed % 97) + 1;
  renderPanels(); rebuildScene(); drawRibbon();
}

function loadFresh(model: Model): void {
  /* loadModel() también acepta variantes/ref/anchor de un archivo (ver
     openJson); aquí se arranca desde un modelo suelto y los otros tres van
     en su valor de siempre: `undefined`. */
  loadModel(model);
  renderAll(); fitView();
}


/** Las tres acciones del fixture. Salen del `switch` de `action()`, que ya
 *  estaba en el límite de las 60 líneas antes de que existiera el fixture.
 *  Devuelve si la acción era suya. */
function fixtureAction(a: string, M: Model): boolean {
  if (a === 'addped') {
    /* Nace bajo el doblez seleccionado y CON la altura y la inclinación que la
       barra pide ahí. Un pedestal que naciera en el origen y a cero no
       sostendría nada, y la fila saldría entera en rojo: eso no es un valor
       por defecto, es una tarea.
       Bajo la barra CONTRA LA QUE SE MIDE, y con la misma matriz que la tabla:
       los PI salían de una colocación —anclada contra la referencia elegida— y
       la altura de otra, así que con el amarre puesto el pedestal nacía en un
       sitio y se medía en otro. Ver `shownPis()` en state.ts. */
    const P = shownPis();
    const q = P[E.clamp(ST.sel + 1, 0, P.length - 1)];
    const p = addPedestal({ x: q ? q.x : 0, y: q ? q.y : 0 });
    const f = E.pedestalFit(shownPath(), M.section, p);
    if (f) { p.h = +(f.low - E.TABLE_Z).toFixed(2); p.tilt = +f.want.toFixed(2); }
    showFixture();
  } else if (a === 'seedped') {
    seedFixture();
    showFixture();
  } else if (a === 'clearped') {
    setPedestals([]);
  } else if (a === 'addpin') {
    /* Nace TOCANDO la barra al lado del doblez seleccionado, por el mismo
       motivo que un pedestal nace con la altura que la pieza pide: un pin en el
       origen y a cero no sujeta nada y su fila saldría entera en rojo. Eso no
       es un valor por defecto, es una tarea pendiente disfrazada. */
    const path = shownPath();
    const q = path.length ? path[E.clamp(Math.round((ST.sel + 1) / Math.max(1, M.bends.length)
                                                   * (path.length - 1)), 0, path.length - 1)]
                          : null;
    const n = q ? E.planNormal(q) : null;
    const dia = E.PIN_DEFAULT.dia;
    if (q && n) {
      const d = dia / 2 + E.planHalfWidth(q, M.section, n);
      addPin({ x: +(q.p.x + n.x * d).toFixed(2), y: +(q.p.y + n.y * d).toFixed(2),
               h: +E.clamp(q.p.z - E.TABLE_Z + 20, 20, 400).toFixed(2), dia,
               /* nace montado del lado en el que se acaba de poner */
               side: 1 });
    } else {
      addPin({});
    }
    showPins();
  } else if (a === 'seedpin') {
    seedPinsFor();
    showPins();
  } else if (a === 'clearpin') {
    setPins([]);
  } else {
    return false;
  }
  renderRight(); rebuildScene();
  return true;
}

/** Enciende la capa de los pines al crear uno, por el mismo motivo que
 *  `showFixture()`: sembrar cuatro pines y que el 3D siga igual se lee como que
 *  no funcionó. */
function showPins(): void {
  if (!ST.layers.pins.on) { ST.layers.pins.on = true; renderShell(); }
}

/** Enciende la capa del fixture al crear pedestales.
 *
 *  La capa nace APAGADA —un fixture vacío no tiene nada que dibujar y estorba
 *  a quien solo mira la pieza— pero sembrar siete pedestales y que el 3D siga
 *  igual se lee como que no funcionó. Se enciende sola la primera vez y a
 *  partir de ahí manda el interruptor de siempre. */
function showFixture(): void {
  if (!ST.layers.fix.on) { ST.layers.fix.on = true; renderShell(); }
}

/** Fija el punto de coincidencia en el PI `i`. Un solo camino para la lista de
 *  Vista, los atajos P0/PE y los botones ⊕ de las tablas: es común a modelos,
 *  piezas, vista y reportes, así que cambia las cifras y se recalcula todo. */
export function setPivot(i: number): void {
  const n = E.fk(refModel()).pis.length;
  repivot(Math.min(Math.max(i | 0, 0), n - 1));
  ST.anchor = 'pivot';
  refresh(); renderLeft(); renderStatus();
}

/** Perfiles de pandeo: nuevo, duplicar, borrar, agregar un pandeo, y el orden y el
 *  tamaño de las vistas (estas dos últimas son de pantalla y no recalculan). */
function bowAction(a: string): void {
  if (bowEditAction(a)) return;
  const P = ST.bow.profiles, cur = bowCur();
  /* un lote nuevo desde el panel queda ligado al modelo activo si este no
     tenía ninguno; si ya tenía otro, no se le quita */
  const mk = (src: BowProfile | null, name: string): void => {
    const id = E.nextBowId(P.map(p => p.id));
    const p = E.normBowProfile({ ...(src || {}), id, name, items: src ? src.items.map(i => ({ ...i })) : [] }, P.length);
    P.push(p); bowUI.sel = id; bowUI.item = -1;
    const vid = ST.active;
    if (vid && !ST.bow.link[vid]) ST.bow.link[vid] = id;
  };
  let full = true;
  switch (a) {
    case 'bowadd': mk(null, T('bwDefName').replace('{n}', String(P.length + 1))); break;
    case 'bowdup': if (cur) mk(cur, cur.name + ' · ' + (P.length + 1)); break;
    case 'bowdel':
      if (!cur) break;
      ST.bow.profiles = P.filter(p => p.id !== cur.id);
      for (const k of Object.keys(ST.bow.link)) if (ST.bow.link[k] === cur.id) delete ST.bow.link[k];
      bowUI.sel = ''; bowUI.item = -1;
      break;
    case 'bowitemadd': {
      const p = cur || (mk(null, T('bwDefName').replace('{n}', String(P.length + 1))), bowCur()!);
      /* nace sobre la recta más larga: es donde cabe una regla de verdad */
      const Z = E.bowZones(ST.model!);
      let li = 0;
      Z.legs.forEach((l, i) => { if (l[1] - l[0] > Z.legs[li][1] - Z.legs[li][0]) li = i; });
      const [c, d] = Z.legs[li];
      const r2 = (v: number): number => Math.round(v * 100) / 100;
      p.items.push(E.newBowItem({ at: r2(c), len: d >= Z.total - 0.01 ? 0 : r2(d - c), dev: 1 }));
      bowUI.item = p.items.length - 1;
      break;
    }
    case 'bowswap': bowUI.swap = !bowUI.swap; full = false; break;
    case 'bowsolo_face': case 'bowsolo_edge': {
      const k = a === 'bowsolo_face' ? 'face' : 'edge';
      bowUI.solo = bowUI.solo === k ? '' : k;
      full = false;
      break;
    }
    default: return;
  }
  bowRedraw(full);
}

export function action(a: string): void {
  if (a.startsWith('bow')) return bowAction(a);
  const M = ST.model!, v = V();
  if (fixtureAction(a, M)) return;
  switch (a) {
    case 'demo': return loadFresh(E.demoModel());
    case 'new': if (confirm(T('confirmNew'))) loadFresh(E.emptyModel()); return;
    case 'open': return openJson();
    case 'save': return saveJson();
    case 'report': return makeReport();
    case 'expts': return exportPoints();
    case 'impts': return importPieces();
    case 'sim': return simPart(false);
    case 'verify': return simPart(true);

    case 'addb':
      bendsMoved(v, mapIns(v.base.bends.length, v.base.bends.length), v.base.bends.length + 1);
      v.base.bends.push(E.newBend({ feed: 100, rot: 0, angle: 30, radius: 30 }));
      E.syncDeltas(v); syncModel(); syncCommand(); return refresh();
    case 'delb':
      if (ST.sel >= 0 && ST.sel < v.base.bends.length && v.base.bends.length > 1) {
        bendsMoved(v, mapDel(v.base.bends.length, ST.sel), v.base.bends.length - 1);
        v.base.bends.splice(ST.sel, 1);
        E.syncDeltas(v); ST.sel = -1;
        syncModel(); resetCommand(); refresh();
      }
      return;
    case 'expcmd': return exportCommand();
    case 'expstp': return exportStep();
    case 'machdef':
      ST.mach = { ...E.MACHINE_DEFAULT, cols: [...E.MACHINE_DEFAULT.cols] };
      return refresh();

    case 'limsdef':
      /* Los cuatro umbrales Y las cuatro guardas del lazo: el boton dice
         «volver a los de fabrica» y dejar la mitad puesta seria mentir. */
      Object.assign(ST.lims, E.LIMS_DEFAULT);
      ST.comp.dead = E.COMP_DEFAULT.dead;
      ST.comp.deadFeed = E.COMP_DEFAULT.deadFeed;
      ST.comp.maxStep = E.COMP_DEFAULT.maxStep;
      ST.comp.maxStepFeed = E.COMP_DEFAULT.maxStepFeed;
      return refresh();

    case 'bake':
      E.bakeDeltas(v); syncModel(); return refresh();
    case 'zerod':
      v.deltas = E.zeroDeltas(v.base.bends.length); v.tailDelta = 0;
      syncModel(); return refresh();

    case 'insp': {
      if (!bakeGuard()) return;
      const n = E.fk(v.base).pis.length;
      const at = clamp(ST.sel + 1, 0, n - 2), nb = v.base.bends.length;
      v.base = E.insertPi(v.base, at);
      bendsMoved(v, mapIns(nb, at), v.base.bends.length);
      E.syncDeltas(v); ST.sel = -1;
      syncModel(); resetCommand(); return refresh();
    }
    case 'delp': {
      if (ST.sel < 0) return;
      if (!bakeGuard()) return;
      const nb = v.base.bends.length;
      v.base = E.deletePi(v.base, ST.sel + 1);
      if (v.base.bends.length < nb) bendsMoved(v, mapDel(nb, ST.sel), v.base.bends.length);
      E.syncDeltas(v); ST.sel = -1;
      syncModel(); resetCommand(); return refresh();
    }

    case 'varnew': case 'vardup': return varDuplicate(v);

    case 'apply': {
      const D = activeDataset();
      if (!D) { alert(T('noMeas')); return; }
      /* A1-bis. El botón ya sale deshabilitado, pero la guarda vive AQUÍ: es el
         único sitio por el que se escribe ST.command, y un panel es una opinión
         sobre lo que se puede hacer, no la puerta. Con menos de LOOP_MIN_N
         piezas el lazo corrige la dispersión de una pieza suelta. */
      const nP = loopPieces().length;
      if (nP < E.LOOP_MIN_N) {
        alert(T('compFewN').replace('{a}', String(nP)).replace('{n}', String(E.LOOP_MIN_N)));
        return;
      }
      /* lo que se aplica es lo que muestra la tabla: cálculo del lazo MÁS el
         ajuste escrito a mano. Una vez aplicado, el ajuste ya está dentro del
         comando, así que se pone a cero. */
      ST.command = compensatedCommand(loopMeasured() || D.model.bends);
      zeroTweak();
      predict();
      renderPanels(); rebuildScene(); drawRibbon();
      return;
    }
    case 'resetcmd':
      resetCommand(); zeroTweak(); ST.pred = null;
      renderPanels(); rebuildScene(); return;
    case 'usesb': {
      /* adoptar el resorte medido NO es automático, a propósito: el número
         viene con dispersión y con un aviso si depende del ángulo, y decidir
         si vale es del ingeniero, no del programa */
      const sb = measuredSpringback();
      if (!sb) { alert(T('noMeas')); return; }
      if (sb.W.stat.n) ST.proc.sbW = +sb.W.stat.med.toFixed(3);
      if (sb.T.stat.n) ST.proc.sbT = +sb.T.stat.med.toFixed(3);
      /* los deslizadores viven en el cajón Archivo › Datos inventados */
      renderSide(); renderLeft(); renderRight(); return;
    }
    /* «Comparar»: dos botones de borrador de interfaz; no tocan ST */
    case 'cxnow': condNow(); renderRight(); return;
    case 'cxswap': condSwap(); renderRight(); return;
    /* LA RECUPERACIÓN ESTIMADA. Ninguna de las tres toca el tablero: una escribe
       el factor de ajuste, otra los deslizadores de la predicción —por el mismo
       camino que `usesb`— y la tercera lleva a donde se teclean E y σy. */
    case 'sbgopins': return goTab('pins');
    case 'sbfit': {
      const p = sbFromPieces();
      if (p.fac === null) return;
      ST.mat.sbFac = +p.fac.toFixed(3);
      Object.assign(ST.mat, E.normMat(ST.mat));
      renderRight(); return;
    }
    case 'usesbest': {
      const rows = E.springEstimate(M, ST.mat, ST.mat.sbFac ?? 1);
      const med = (o: 'W' | 'T'): number | null => {
        const v = rows.filter(r => r.ori === o).map(r => r.sb);
        return v.length ? +E.statOf(v).med.toFixed(3) : null;
      };
      const w = med('W'), t = med('T');
      if (w !== null) ST.proc.sbW = w;
      if (t !== null) ST.proc.sbT = t;
      renderSide(); renderLeft(); renderRight(); return;
    }
    /* MEDIR POR ÁNGULOS. «Crear» convierte lo tecleado en una pieza medida
       más —queda activa y visible, y el panel se queda en su método— y deja el
       borrador vacío para la siguiente. */
    case 'angnew': {
      const vals = angVals(M);
      if (!countTyped(vals)) { alert(T('angNoneTyped')); return; }
      /* con una pieza a la vista, lo que se crea es la pieza real del REPORTE
         que se mira: mismo tablero que la pieza de la que sale */
      const cur = angleDs(), k = angRepIdx();
      /* «modelo editable»: la misma pieza real, pero como modelo de Modelar */
      if (angUI.as === 'model') {
        const src = (cur && cur.board && ST.variants.find(v => v.id === cur.board!.vid)) || draftBoard();
        const base = cur ? `${cur.name} · ${k >= 0 ? reportsOf(cur)[k].name : T('angMean')}`
          : angUI.name || `${T('angDefName')} ${ST.datasets.length + 1}`;
        const id = addRealVariant(src, `${base} · real`, (cur && designOf(cur)) || nominalModel(), vals);
        const nv = variantById(id);
        angUI.note = T('angRealDone').replace('{v}', nv ? nv.name : id);
        if (!cur) { angUI.draft = []; angUI.name = ''; }
        predict();
        renderAll(); rebuildScene(); drawRibbon();
        return;
      }
      const nm = cur ? `${cur.name} · ${k >= 0 ? reportsOf(cur)[k].name : T('angMean')}`
        : angUI.name || `${T('angDefName')} ${ST.datasets.length + 1}`;
      const ds = addAngleDataset(nm, vals, cur || undefined);
      /* pieza nueva del borrador: su tablero es el DECLARADO, no el activo */
      if (!cur && draftBoard() !== V()) setBoard(ds, draftBoard());
      if (cur) cur.visible = false;   /* misma lectura dos veces en el lote: no */
      ds.visible = true; ST.dsActive = ds.id;
      angUI.method = 'angles'; ptUI.on = false; angUI.draft = []; angUI.name = ''; angUI.note = '';
      renderPanels(); rebuildScene(); drawRibbon();
      return;
    }
    /* interruptores del panel: qué se teclea (absoluto/ajuste) y qué se crea */
    case 'angbow':
      /* solo abre o cierra la lectura: no toca ST ni gasta deshacer */
      angUI.bow = !angUI.bow;
      renderPanels(); return;
    case 'anginmode':
      angUI.inMode = angUI.inMode === 'adj' ? 'abs' : 'adj';
      angMode.literal = angUI.inMode === 'adj';
      renderPanels(); return;
    case 'angas': angUI.as = angUI.as === 'model' ? 'ds' : 'model'; renderPanels(); return;
    case 'angout': angUI.out = angUI.out === 'board' ? 'piece' : 'board'; renderPanels(); return;
    /* «Crear» en modo tablero: la recomendación de lo tecleado (o de lo que se
       mira de la pieza activa) va directa a un tablero compensado nuevo, sin
       dar de alta pieza medida. Sale del mismo núcleo que «angrec». */
    case 'angboard': {
      const ds = angleDs(), S = angSummary(M);
      if (!S.n) { alert(T('angNoneTyped')); return; }
      const src = (ds && ds.board && ST.variants.find(v => v.id === ds.board!.vid)) || draftBoard();
      const id = applyAngleRecRows(S.rows, src, (ds && ds.board && ds.board.name) || src.name);
      const nv = variantById(id);
      angUI.note = T('angRecDone').replace('{v}', nv ? nv.name : id);
      predict();
      renderAll(); rebuildScene(); drawRibbon();
      return;
    }
    /* «Compensar solo el resto»: lo mismo que «angboard» pero con la lectura sin
       el pandeo del lote (`bowView().fixed`, la columna «Resto»). El panel y esto
       leen la misma función, así que el tablero que sale es el que se ve. */
    case 'angbowrec': {
      const bv = bowView(M, angSummary(M));
      if (bv.kind !== 'ok' || !bv.fixed || !bv.fixed.n) { alert(T('noMeas')); return; }
      const id = applyAngleRecRows(bv.fixed.rows, bv.src, bv.bname, T('angBowSuffix'));
      const nv = variantById(id);
      angUI.note = T('angBowRestDone').replace('{v}', nv ? nv.name : id);
      predict();
      renderAll(); rebuildScene(); drawRibbon();
      return;
    }
    /* «Crear tablero compensado»: el ángulo recomendado de los dobleces medidos
       se escribe en un tablero NUEVO (una variante más, que queda activa) y el
       viejo se conserva intacto. Donde no hay medida no hay corrección que
       inventar. Ir a Modelos a verlo es decisión del usuario: aquí solo se
       avisa cómo se llama. */
    /* «Una por reporte»: lo que diga el interruptor —pieza real o tablero—,
       una vez por cada reporte marcado de la pieza activa */
    /* «Pieza nominal»: el tablero sin compensaciones, con el plano tecleado */
    case 'angnom': {
      const ds = angleDs();
      const src = (ds && ds.board && ST.variants.find(v => v.id === ds.board!.vid)) || draftBoard();
      const id = addNominalVariant(src, (ds && ds.board && ds.board.name) || src.name);
      const nv = variantById(id);
      angUI.note = T('angNomDone').replace('{v}', nv ? nv.name : id);
      predict();
      renderAll(); rebuildScene(); drawRibbon();
      return;
    }
    case 'angeach': {
      const ds = angleDs();
      if (!ds) return;
      if (angUI.out === 'board') {
        const ids = applyAngleRecEach(ds);
        if (!ids.length) { alert(T('noMeas')); return; }
        angUI.note = T('angEachBoardDone').replace('{n}', String(ids.length));
        predict();
        renderAll(); rebuildScene(); drawRibbon();
        return;
      }
      if (angUI.as === 'model') {
        const src = (ds.board && ST.variants.find(v => v.id === ds.board!.vid)) || V();
        const des = designOf(ds) || nominalModel();
        const ids = reportsOf(ds).filter(r => r.use)
          .map(r => addRealVariant(src, `${ds.name} · ${r.name} · real`, des, r.vals)).filter(Boolean);
        if (!ids.length) { alert(T('noMeas')); return; }
        angUI.note = T('angEachRealDone').replace('{n}', String(ids.length));
        predict();
        renderAll(); rebuildScene(); drawRibbon();
        return;
      }
      const made = splitReports(ds);
      if (!made.length) { alert(T('noMeas')); return; }
      angUI.note = T('angEachPieceDone').replace('{n}', String(made.length));
      renderPanels(); rebuildScene(); drawRibbon();
      return;
    }
    case 'angrec': {
      const ds = angleDs(), S = ds ? angleSummary(ds) : null;
      if (!ds || !S || !S.n) { alert(T('noMeas')); return; }
      const id = applyAngleRec(ds);
      const nv = variantById(id);
      angUI.note = T('angRecDone').replace('{v}', nv ? nv.name : id);
      predict();
      renderAll(); rebuildScene(); drawRibbon();
      return;
    }
    /* MEDIR POR PUNTOS. «Crear barra objetivo» da de alta la barra que alcanza
       los puntos como una variante nueva (activa): toca el documento, así que
       el commit() del clic la apila. Borrar ediciones o medidas es borrador. */
    case 'ptapply': {
      const id = applyPointsTarget();
      if (!id) return;
      const nv = variantById(id);
      ptUI.note = T('ptApplied').replace('{v}', nv ? nv.name : id);
      predict();
      renderAll(); rebuildScene(); drawRibbon();
      return;
    }
    /* «Crear pieza medida»: con todos los PI medidos, una nube más (activa y
       visible); el borrador se queda, por si hay que repetirla con otro ajuste */
    case 'ptmeas': {
      if (!ptAllMeasured()) { alert(T('ptMeasTip')); return; }
      const nm = ptUI.name || `${T('ptDefName')} ${ST.datasets.length + 1}`;
      const ds = addPointsDataset(nm);
      if (!ds) return;
      ds.visible = true; ST.dsActive = ds.id;
      ptUI.name = '';
      renderPanels(); rebuildScene(); drawRibbon();
      return;
    }
    case 'ptclredit': clearPt('edits'); renderPanels(); rebuildScene(); return;
    case 'ptclrmeas': clearPt('meas'); renderPanels(); rebuildScene(); return;
    /* Pieza | Lote: qué resumen se mira. Es estado de interfaz. */
    /* + Reporte: uno vacío, que queda seleccionado para teclearlo. Tocar los
       reportes es del documento: commit() lo apila (deshacer). */
    case 'angradd': {
      const ds = angleDs();
      if (!ds) return;
      angUI.rep = addReport(ds);
      angUI.note = '';
      renderPanels(); rebuildScene(); drawRibbon();
      return;
    }
    case 'undo': return stepHistory(undo);
    case 'redo': return stepHistory(redo);
    case 'solo': return toggleSolo();
    case 'gohold':
      /* el chip del amarre en la barra de estado: lleva a donde están los dos
         interruptores, también desde Compensar y Medir, que no tienen esa
         pestaña. */
      return goTab('pins');
    /* la tira de condiciones (panels/conditions.ts) */
    case 'cdbow': return goTab('bow');
    case 'cdpinsgo': return goTab('pins');
    case 'cdload': setLoadOn(!ST.load.on); repaintHold(); return;
    case 'cdpins': setRestraintOn(!ST.restraint.on); repaintHold(); return;
    case 'cdvs': return setCmp(ST.view.cmp === 'bow' ? 'design' : 'bow');
    case 'zerotw':
      zeroTweak(); renderRight(); return;

    /* atajos del punto de coincidencia: el amarre (P0) o la punta (PE) */
    case 'piv0': case 'pivE':
      return setPivot(a === 'piv0' ? 0 : E.fk(refModel()).pis.length - 1);

    case 'placereset':
      /* devuelve la pieza a su sitio pero NO toca el punto de coincidencia:
         ese decide contra qué se compara, no dónde se ve */
      ST.place = { ...E.PLACE_DEFAULT, pivot: ST.place.pivot };
      renderLeft(); rebuildScene(); fitView(); renderRight();
      return;

    case 'psapply': {
      /* todas las cotas al color de referencia: es del documento y el clic se apila */
      for (const mk of ST.marks) mk.color = ST.ptStyle.ref.color;
      renderLeft(); renderRight(); rebuildScene(); return;
    }
    case 'addmark': {
      /* Nace sobre el doblez seleccionado: es donde uno quiere acotar. Y sobre
         la barra contra la que luego se va a medir, que es la misma lista que
         lee la tabla de cotas: naciendo en la libre y midiéndose contra la
         sujeta, una cota recién puesta ya salía con distancia. */
      const P = marksPis();
      const q = P[E.clamp(ST.sel + 1, 0, P.length - 1)];
      addMark(q ? q.x : 0, q ? q.y : 0, q ? q.z : 0);
      renderLeft(); renderRight(); rebuildScene(); return;
    }
    default: return;
  }
}
