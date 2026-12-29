/* --------------------------------------------------------------- cambios --
   `change` es el evento de confirmacion de una celda (dispara al salir del
   campo) e `input` el de los deslizadores, que si quieren repintar mientras
   se arrastran. Los paneles se reconstruyen enteros, asi que usar `input`
   para una celda le quitaria el foco a quien esta escribiendo.

   TODO LO QUE ENTRA POR AQUI SE COMPRUEBA. El `data-*` sale del HTML que
   pinta este mismo programa, asi que en condiciones normales la clave es
   buena — pero «en condiciones normales» no es una garantia, es una
   suposicion, y el precio de equivocarse es escribir una clave que nadie
   declaro dentro de ST.comp o un NaN dentro de la geometria, que desde ahi se
   propaga a todos los numeros de la pantalla sin un solo error en la consola.
   Las listas blancas salen de los objetos *_DEFAULT congelados: asi no pueden
   quedarse atras cuando alguien agregue un campo.                          */
import * as E from '../../engine.ts';
import { ST, V, syncModel, recomputeAll, seedDatums321, setDatum, setPlaceIn, setPlaceAngle, plAtText } from '../../state.ts';
import { rebuildScene, rebuildDev } from '../../scene.ts';
import { renderShell, renderLeft, renderRight, renderStatus, renderPanels } from '../../panels.ts';
import type { AnchorMode, DeltaKey } from '../../types.ts';
import { safeColor } from '../../safe.ts';
import { $ } from '../../dom.ts';
import { refresh } from '../render.ts';
import { commit } from '../history.ts';
import { runEdit, inBatch, batchReject } from '../busy.ts';
import { cellKey } from '../../panels/focus.ts';
import { T } from '../../i18n.ts';
import { shopRead } from '../../i18n/axes.ts';
import { angUI, angleDs, angVals, angRepIdx, parseDec, angSummary, angDispToAbs } from '../../panels/angles.ts';
import { setBoard, setReportVals, setReportUse, renameReport, reportsOf, renameDataset, syncPlan, setPlanName, setPlanNominal } from '../../state.ts';
import { drawRibbon } from '../../ribbon.ts';
import { bowUI, bowCur } from '../../panels/bow.ts';
import { bowRedraw, bowField } from '../bowedit.ts';
import { proxUI } from '../../proxstate.ts';
import type { ProxAxis } from '../../engine/proximity.ts';
import { ptUI, setPtEditTyped, setPtTarget, setPtMeas, setPtBoard } from '../../ptstate.ts';
import {
  setPivot, variantById, editBend, editStraight, editStraightDelta, editTail, editTailDelta, editDelta, editPoint, editTweak,
  setLoadOn, setRestraintOn, repaintHold,
} from '../actions.ts';

/* --- listas blancas ------------------------------------------------------
   Derivadas de los objetos congelados que ya declaran la forma, no escritas a
   mano: una lista a mano se queda vieja el dia que se agrega un campo, y lo
   hace en silencio. Seccion y tolerancias no tienen objeto por defecto y van
   con sus cuatro claves literales, que llevan sin moverse desde el principio. */
const COMP_KEYS = new Set(Object.keys(E.COMP_DEFAULT));
const PROC_KEYS = new Set(Object.keys(E.PROC_DEFAULT));
const PLACE_KEYS = new Set(Object.keys(E.PLACE_DEFAULT));
const SECTION_KEYS = new Set(['width', 'thickness', 'wall', 'chamfer', 'endLen', 'kFactor']);
const TOL_KEYS = new Set(['angle', 'rot', 'feed', 'point']);
const DELTA_SET = new Set<string>(E.DELTA_KEYS);
const POINT_KEYS = new Set(['x', 'y', 'z']);
const TWEAK_KEYS = new Set(['angle', 'rot', 'feed']);
const MARK_KEYS = new Set(['name', 'x', 'y', 'z']);
/* De PED_DEFAULT y no a mano: ver por qué en engine/fixture.ts. `visible` sale
   porque es una casilla y no pasa por setNum(). */
const PED_NUM = new Set(Object.keys(E.PED_DEFAULT).filter(k => k !== 'visible'));
const PED_KEYS = new Set(['name', ...PED_NUM]);
const ANCHORS = new Set(['pivot', 'best', 'datums']);
/* Los umbrales: la lista sale de LIMS_DEFAULT, como las demas. */
const LIMS_KEYS = new Set<string>(E.LIMS_KEYS);
/* El perfil de maquina: las columnas por un lado —son una lista— y el resto de
   campos por otro. Las dos listas salen de lo congelado en engine/machine.ts. */
const MACH_COLS = new Set<string>(E.MACHINE_COLS);
/* Pines, amarre y material: las tres listas salen de lo congelado en
   engine/pins.ts, como PED_NUM sale de PED_DEFAULT. */
const PIN_NUM = new Set(Object.keys(E.PIN_DEFAULT).filter(k => k !== 'visible' && k !== 'hold'));
const PIN_KEYS = new Set(['name', ...PIN_NUM]);
const RS_NUM = new Set(Object.keys(E.RESTRAINT_DEFAULT).filter(k => k !== 'on' && k !== 'doRot'));
const MAT_KEYS = new Set(Object.keys(E.MAT_DEFAULT));
/* `hold` sale también: es un <select> con dos palabras, no un número. */
const LOAD_NUM = new Set(Object.keys(E.LOAD_DEFAULT).filter(k => k !== 'on' && k !== 'hold'));
const MACH_KEYS = new Set(Object.keys(E.MACHINE_DEFAULT).filter(k => k !== 'cols'));

/** Un numero que se puede escribir en el modelo, o null.
 *
 *  `+t.value` devuelve NaN con cualquier texto que el campo deje pasar, y un
 *  NaN dentro de la geometria no rompe nada de golpe: se propaga a las
 *  longitudes, a los PI y a la desviacion, y la pantalla se llena de guiones
 *  sin decir de donde salio. Es mas barato no dejarlo entrar. */
const num = (v: string): number | null => {
  const n = parseFloat(v);
  return isFinite(n) ? n : null;
};

/** Escribe `v` en `obj[k]` solo si `k` esta declarada y `v` es un numero. */
function setNum(obj: object, keys: Set<string>, k: string | undefined, v: string): boolean {
  const n = k !== undefined && keys.has(k) ? num(v) : null;
  if (n === null) return false;
  (obj as Record<string, number>)[k as string] = n;
  return true;
}

/** Como `setNum()`, para los campos que viven en el TALLER (posición de pines y
 *  pedestales, dirección de la carga): lo tecleado está en los ejes mostrados del
 *  taller y se guarda en los internos. `ax` = índice interno del eje, o -1 si el
 *  campo no es una coordenada (ángulos, largos, nombre). */
const SHOP_AX: Record<string, number> = { x: 0, y: 1, z: 2 };
function setShopNum(obj: object, keys: Set<string>, k: string | undefined, v: string, axes: Record<string, number>): boolean {
  const n = k !== undefined && keys.has(k) ? num(v) : null;
  if (n === null) return false;
  const ax = axes[k as string];
  (obj as Record<string, number>)[k as string] = ax === undefined ? n : shopRead(ax, n);
  return true;
}
/** Los ejes de la dirección de la carga (dx, dy, dz) en el taller. */
const LOAD_AX: Record<string, number> = { dx: 0, dy: 1, dz: 2 };

/** Fuera de [0,180]: se devuelve lo que había y se avisa. Pegando un rango no
 *  sale un aviso por celda: se apunta y la celda queda marcada al terminar. */
function outOfRange(t: HTMLInputElement, orig: string | undefined): true {
  const typed = t.value;
  t.value = orig ?? '';
  t.title = T('angRange');
  const key = inBatch() ? cellKey(t) : null;
  if (key) batchReject({ key, text: typed, why: T('angRange') });
  else alert(T('angRange'));
  return true;
}

export function bindChange(): void {
  /* Un `change` confirmado es una edición del documento: se apila después, y
     commit() no hace nada si el documento no cambió (una casilla de capa, por
     ejemplo, no gasta un paso de deshacer). */
  document.body.addEventListener('change', e => runEdit(() => { onChange(e); commit(); }));
  bindInput();
}

/** Reparte el `change` entre los grupos. Cada grupo devuelve true si el evento
 *  era suyo, así que el primero que lo reconozca corta la cadena. */
function onChange(e: Event): void {
  const t = e.target as HTMLInputElement, d = t.dataset;
  /* Vaciar una celda y salirse NO debe escribir un 0 que nadie pidió: se
     devuelve lo que había al entrar. Con la selección automática al enfocar,
     teclear ya reemplaza el valor entero y borrar a mano deja de hacer falta. */
  if (t.tagName === 'INPUT' && t.type === 'number' && !String(t.value).trim()) {
    if (d.orig !== undefined) t.value = d.orig;
    return;
  }
  void (onBow(t, d) || onDatum(t, d) || onProx(t, d) || onPoints(t, d) || onAngles(t, d) || onScene(t, d) || onModelField(t, d) || onCell(t, d)
        || onPlacement(t, d) || onPtStyle(t, d) || onMark(t, d) || onPedestal(t, d) || onTweak(t, d));
}

/* --- pandeo del material -------------------------------------------------
   `data-bw` = campos del perfil y de la vista (algunos son de pantalla: la
   exageración y la referencia no entran en el documento); `data-bi` + `data-k`
   = una celda de la tabla de pandeos; `data-bm` = el material de una variante
   en Modelos (vacío = recto). */
function onBow(t: HTMLInputElement, d: DOMStringMap): boolean {
  if (d.bm !== undefined) {
    if (!variantById(d.bm)) return true;
    if (t.value && ST.bow.profiles.some(p => p.id === t.value)) ST.bow.link[d.bm] = t.value;
    else delete ST.bow.link[d.bm];
    bowRedraw(true);
    return true;
  }
  if (d.bi !== undefined) {
    const p = bowCur(), it = p && p.items[+d.bi];
    if (!p || !it || !d.k) return true;
    const raw: Record<string, unknown> = { ...it };
    if (d.k === 'dir' || d.k === 'shape') raw[d.k] = t.value;
    else if (d.k === 'at' || d.k === 'len' || d.k === 'dev') {
      const n = parseDec(t.value);
      if (n === null) { if (d.k !== 'len') return true; raw.len = 0; } else raw[d.k] = n;
    } else return true;
    Object.assign(it, E.normBowItem(raw));
    bowUI.item = +d.bi;
    bowRedraw(true);
    return true;
  }
  if (d.bq !== undefined) { bowField(d.bq, t.value, d.k); return true; }
  if (d.bw === undefined) return false;
  const p = bowCur();
  /* el lote que se MUESTRA, la exageración y la referencia son de pantalla:
     el documento no cambia y no hay nada que recalcular, solo repintar */
  let full = true;
  switch (d.bw) {
    case 'on': ST.bow.on = t.checked; break;
    case 'sel': bowUI.sel = t.value; bowUI.item = -1; full = false; break;
    case 'link': {
      const vid = ST.active;
      if (!p || !vid) break;
      if (t.checked) ST.bow.link[vid] = p.id; else if (ST.bow.link[vid] === p.id) delete ST.bow.link[vid];
      break;
    }
    case 'name': if (p && t.value.trim()) p.name = t.value.trim(); break;
    case 'spread': { const n = parseDec(t.value); if (p && n !== null) p.spread = E.clamp(n, 0, 100); break; }
    case 'exag': bowUI.exag = Math.max(0, +t.value || 0); full = false; break;
    case 'ref': bowUI.ref = t.value === 'tan' ? 'tan' : 'chord'; full = false; break;
    default: return true;
  }
  bowRedraw(full);
  return true;
}

/* --- varios puntos de coincidencia (anclaje 'datums') --------------------
   Es del DOCUMENTO: el commit() de después lo apila y se puede deshacer. Mueve
   la pieza entera (el anclaje cambia), así que se recalcula todo como al
   cambiar de anclaje. `setDatum()` sanea cada campo contra la lista blanca. */
function onDatum(t: HTMLInputElement, d: DOMStringMap): boolean {
  if (d.dd === undefined) return false;
  const k = d.df || '';
  const dt = ST.datums.find(x => x.id === d.dd);
  if (!dt) return true;
  if (/^ax[012]$/.test(k)) {
    const ax = [...dt.ax] as [boolean, boolean, boolean];
    ax[+k[2]] = t.checked;
    setDatum(dt.id, 'ax', ax);
  } else if (k === 'on') setDatum(dt.id, 'on', t.checked);
  else if (k === 'name') setDatum(dt.id, 'name', t.value.trim() || dt.name);
  else if (k === 'at') setDatum(dt.id, 'at', t.value);
  else if (k === 'i' || k === 'f' || k === 'w') {
    const n = num(t.value);
    if (n === null) { renderLeft(); return true; }
    setDatum(dt.id, k, k === 'i' ? Math.round(n) : n);
  } else return true;
  recomputeAll(); renderLeft(); renderRight(); renderStatus(); rebuildScene();
  return true;
}

/* --- rastreador de cercanía: borrador de interfaz (proxUI), no toca el
   documento. Solo repinta la escena; los paneles se redibujan para que la
   leyenda y las cifras sigan a la elección. */
function onProx(t: HTMLInputElement, d: DOMStringMap): boolean {
  if (d.prxon !== undefined) proxUI.on = t.checked;
  else if (d.prxa !== undefined) proxUI.a = t.value;
  else if (d.prxb !== undefined) proxUI.b = t.value;
  else if (d.prxx !== undefined) proxUI.axis = t.value as ProxAxis;
  else return false;
  renderPanels(); rebuildScene();
  return true;
}

/* --- medir por puntos: edición, objetivo y medida por PI y eje -----------
   Todo es borrador de interfaz (ptUI): no toca el documento, así que el
   commit() de después no apila nada. Un texto que no es número se descarta y
   se devuelve lo que había; vacío es 0 en la edición, vuelve al nominal en el
   objetivo y «sin medir» en la medida. */
function onPoints(t: HTMLInputElement, d: DOMStringMap): boolean {
  const key = d.pe ?? d.pt ?? d.pm;
  if (key !== undefined) {
    const [si, sa] = key.split(':');
    const i = +si, ax = +sa;
    if (!Number.isInteger(i) || !Number.isInteger(ax) || i < 0 || ax < 0 || ax > 2) return true;
    const v = parseDec(t.value);
    if (v === null && t.value.trim()) { t.value = d.po ?? ''; return true; }
    /* edición, objetivo y medida se teclean en el marco de los puntos (taller o
       base girada), con los ejes MOSTRADOS: shopRead pone el signo interno */
    const vi = v === null ? null : shopRead(ax, v);
    if (d.pe !== undefined) setPtEditTyped(i, ax, vi);
    else if (d.pt !== undefined) setPtTarget(i, ax, vi);
    else setPtMeas(i, ax, vi);
    renderPanels(); rebuildScene();
    return true;
  }
  if (d.pg !== undefined) {
    const g = parseDec(t.value);
    if (g !== null) ptUI.gain = Math.min(1, Math.max(0, g));
    renderPanels(); rebuildScene();
    return true;
  }
  if (d.pbd !== undefined) { setPtBoard(t.value); renderPanels(); rebuildScene(); return true; }
  if (d.psh !== undefined) { ptUI.show = t.checked; rebuildScene(); return true; }
  if (d.pli !== undefined) { ptUI.limits = t.checked; renderPanels(); rebuildScene(); return true; }
  if (d.pnm !== undefined) { ptUI.name = t.value.trim(); return true; }
  return false;
}

/* --- medir por ángulos: el ángulo interno reportado y el nombre ----------
   El campo es de TEXTO y se lee con parseDec(), que acepta «17,5». Vacío es
   «sin medir» (null), no cero: un cero sería un doblez cerrado del todo. Si ya
   hay una pieza por ángulos activa la edición va directa a ella —y la escena y
   la cinta se repintan, porque el modelo medido cambió—; si no, es el borrador
   que «Crear medición» convertirá en pieza. */
function onAngles(t: HTMLInputElement, d: DOMStringMap): boolean {
  if (d.ann !== undefined) {
    const nm = t.value.trim();
    const ds = angleDs();
    if (ds) { if (nm) renameDataset(ds, nm); renderPanels(); } else angUI.name = nm;
    return true;
  }
  /* TABLERO DE REFERENCIA: con pieza activa se le cambia el suyo (documento,
     se deshace); sin pieza se apunta en el borrador. El modelo activo y el
     nominal contra el que se mide no se mueven. */
  if (d.abd !== undefined) {
    const v = variantById(t.value), ds = angleDs();
    if (!v) return true;
    if (ds) {
      if (!setBoard(ds, v)) { renderPanels(); return true; }
      angUI.note = '';
      renderPanels(); rebuildScene(); drawRibbon();
    } else { angUI.brd = v.id; angUI.note = ''; renderPanels(); }
    return true;
  }
  /* el PLANO (CAD): nombre y nominal por doblez. Son del documento, valen antes
     de que exista la pieza; si hay una activa su Δ se recalcula y se repinta. */
  if (d.apn !== undefined || d.apv !== undefined) {
    const n = ST.model ? ST.model.bends.length : 0;
    const i = +(d.apn ?? d.apv!);
    if (!Number.isInteger(i) || i < 0 || i >= n) return true;
    syncPlan(n);
    if (d.apn !== undefined) setPlanName(i, t.value.trim());
    else {
      const v = parseDec(t.value);
      if (v === null && t.value.trim()) { t.value = d.orig ?? ''; return true; }
      if (v !== null && (v < 0 || v > 180)) return outOfRange(t, d.orig);
      setPlanNominal(i, v);
    }
    renderPanels();
    if (angleDs()) { rebuildScene(); drawRibbon(); }
    return true;
  }
  /* reportes: entra/no entra en la media y el nombre del reporte */
  if (d.aru !== undefined || d.arn !== undefined) {
    const ds = angleDs(), k = +(d.aru ?? d.arn!);
    if (!ds || !Number.isInteger(k) || k < 0 || k >= reportsOf(ds).length) return true;
    if (d.aru !== undefined) { setReportUse(ds, k, t.checked); renderPanels(); rebuildScene(); drawRibbon(); }
    else {
      if (!t.value.trim()) t.value = d.orig ?? '';
      else renameReport(ds, k, t.value);
      renderPanels();
    }
    return true;
  }
  if (d.ai === undefined) return false;
  const i = +d.ai, n = ST.model ? ST.model.bends.length : 0;
  if (!Number.isInteger(i) || i < 0 || i >= n) return true;
  const tv = parseDec(t.value);
  /* un texto que no es número se descarta y se devuelve lo que había */
  if (tv === null && t.value.trim()) { t.value = d.orig ?? ''; return true; }
  /* en modo AJUSTE lo tecleado es la corrección sobre la referencia del doblez
     (plano, o tablero si no hay plano); se guarda siempre el absoluto */
  const v = tv === null ? null : angDispToAbs(tv, angSummary(ST.model!).rows[i].refInt);
  /* el motor topa el ángulo interno a [0,180]: fuera de eso no es una medida
     sino un error de dedo, y se rechaza en vez de dejar que se recorte solo */
  if (v !== null && (v < 0 || v > 180)) return outOfRange(t, d.orig);
  const ds = angleDs(), cur = angVals(ST.model!).slice();
  cur[i] = v;
  if (ds) { setReportVals(ds, angRepIdx(), cur); renderPanels(); rebuildScene(); drawRibbon(); }
  else { angUI.draft = cur; renderPanels(); }
  return true;
}

/* --- capas, modelos y piezas: lo que se ve y de qué color ---------------- */
function onScene(t: HTMLInputElement, d: DOMStringMap): boolean {
  if (d.ly !== undefined) {
    /* la capa tiene que EXISTIR: `ST.layers[k].on` sobre una clave que no está
       lanza, y lo hace dentro de un manejador de eventos, donde nadie lo ve */
    const L = ST.layers[d.ly as keyof typeof ST.layers];
    if (L) { L.on = t.checked; rebuildScene(); }
    return true;
  }
  if (d.lc !== undefined) {
    const L = ST.layers[d.lc as keyof typeof ST.layers];
    if (L) { L.color = safeColor(t.value, L.color); renderShell(); rebuildScene(); }
    return true;
  }
  if (d.an !== undefined) {
    if (!ANCHORS.has(d.an)) return true;
    ST.anchor = d.an as AnchorMode;
    /* «Varios puntos» sin puntos no fija nada (= mejor ajuste): se siembra un
       3-2-1 para que haya algo que mirar y tocar */
    if (ST.anchor === 'datums' && !ST.datums.length) seedDatums321();
    /* el anclaje decide contra qué se comparan las piezas, no solo cómo se ve */
    recomputeAll(); renderLeft(); renderRight(); renderStatus(); rebuildScene();
    return true;
  }
  if (d.vv !== undefined) { const x = variantById(d.vv); if (x) { x.visible = t.checked; rebuildScene(); } return true; }
  if (d.vc !== undefined) {
    const x = variantById(d.vc);
    if (x) { x.color = safeColor(t.value, x.color); renderShell(); renderLeft(); rebuildScene(); }
    return true;
  }
  /* el nombre se edita en los dos sitios: aquí, en la tarjeta del modelo, y
     en la pestaña MODELO. No se repinta el panel izquierdo, que es donde
     está el campo que se acaba de escribir. */
  if (d.vn !== undefined) {
    const x = variantById(d.vn);
    if (x) {
      x.name = t.value;
      x.base.name = t.value;
      if (x.id === ST.active) syncModel();
      renderShell(); renderRight(); renderStatus();
    }
    return true;
  }
  if (d.dv !== undefined) { const x = ST.datasets.find(z => z.id === d.dv); if (x) { x.visible = t.checked; rebuildScene(); } return true; }
  if (d.dc !== undefined) {
    const x = ST.datasets.find(z => z.id === d.dc);
    if (x) { x.color = safeColor(t.value, x.color); rebuildScene(); }
    return true;
  }
  return false;
}

/* --- cabecera del modelo: nombre, cola, sección, tolerancias, lazo ------- */
function onModelField(t: HTMLInputElement, d: DOMStringMap): boolean {
  const v = V();
  if (d.m !== undefined) {
    if (d.m === 'name') {
      v.name = t.value; v.base.name = t.value;
      syncModel(); renderShell(); renderLeft(); renderStatus();
    } else if (d.m === 'tail') {
      /* Se teclea la RECTA de salida, no el PI a PI: la conversión vive en
         editTail() y el estado guardado sigue siendo `tail`. */
      const n = num(t.value);
      if (n !== null) editTail(n);
    }
    return true;
  }
  if (d.s !== undefined) {
    if (setNum(v.base.section, SECTION_KEYS, d.s, t.value)) {
      /* `setNum` escribe el número crudo, y con la K eso no vale: por encima de
         0.5 la fibra se saldría del centro hacia AFUERA, que no es una barra
         rara sino un dato imposible. Se topa aquí y no al guardar, que es
         cuando `normSection()` pasa de oficio: entre medias la pantalla
         enseñaría una longitud de corte que la pieza no tiene. */
      if (d.s === 'kFactor') v.base.section = E.normSection(v.base.section);
      syncModel(); refresh();
    }
    return true;
  }
  if (d.t !== undefined && t.type === 'number') {
    if (setNum(v.base.tol, TOL_KEYS, d.t, t.value)) { syncModel(); refresh(); }
    return true;
  }
  if (d.c !== undefined) {
    /* las casillas del lazo son booleanas y los campos numéricos no; la clave
       tiene que estar declarada en COMP_DEFAULT en los dos casos */
    if (!COMP_KEYS.has(d.c)) return true;
    if (t.type === 'checkbox') (ST.comp as unknown as Record<string, boolean>)[d.c] = t.checked;
    else if (!setNum(ST.comp, COMP_KEYS, d.c, t.value)) return true;
    renderRight();
    return true;
  }
  if (d.pr !== undefined) { setNum(ST.proc, PROC_KEYS, d.pr, t.value); return true; }
  if (d.pn !== undefined || d.pnv !== undefined || d.pnh !== undefined
      || d.pns !== undefined || d.rs !== undefined || d.mt !== undefined
      || d.ld !== undefined || d.sbf !== undefined) return onPin(t, d);
  if (d.mc !== undefined || d.mf !== undefined) return onMachine(t, d);
  if (d.lm !== undefined) {
    if (!LIMS_KEYS.has(d.lm)) return true;
    const n = num(t.value);
    if (n === null) return true;
    /* Recortado a su rango AQUI, no solo al abrir un archivo: un umbral
       tecleado fuera de rango es el mismo fallo que uno leido fuera de rango, y
       limOf() es el unico sitio donde vive esa decision. Se repinta siempre,
       tambien cuando el recorte devuelve otro numero del que se tecleo: si no,
       la celda se queda enseñando un valor que el programa no esta usando. */
    ST.lims[d.lm as keyof typeof ST.lims] = E.limOf(d.lm as keyof typeof ST.lims, n);
    /* La escena no: ningun umbral mueve un PI. Lo que cambia es la tabla —que
       recta se pinta corta— y el aviso de fabricacion. */
    renderRight();
    return true;
  }
  return false;
}

/* --- los pines laterales, el amarre y el material -------------------------
   Todo esto puede cambiar la FORMA de la pieza —con el amarre puesto, mover un
   pin la deforma— así que después de escribir se repinta y se reconstruye la
   escena, igual que al mover un pedestal. La cuenta en sí no se dispara aquí:
   `heldResult()` la hace cuando alguien pregunta, y con caché. */
function onPin(t: HTMLInputElement, d: DOMStringMap): boolean {
  /* La barra de ESTADO también: lleva el aviso de que la pieza está sujeta y
     el peor esfuerzo. Sin esto, apagar el amarre dejaba el aviso puesto —lo
     cazó el banco— y un aviso que se queda cuando ya no toca deja de leerse. */
  const pintar = repaintHold;
  if (d.pn !== undefined) {
    const p = ST.pins.find(x => x.id === d.pn);
    if (!p || !d.k || !PIN_KEYS.has(d.k)) return true;
    if (d.k === 'name') p.name = t.value;
    else if (!setShopNum(p, PIN_NUM, d.k, t.value, { x: 0, y: 1, z: 2 })) return true;
    pintar();
    return true;
  }
  if (d.pnv !== undefined) {
    const p = ST.pins.find(x => x.id === d.pnv);
    if (p) { p.visible = t.checked; rebuildScene(); }
    return true;
  }
  if (d.pns !== undefined) {
    const p = ST.pins.find(x => x.id === d.pns);
    /* El lado es del FIXTURE, no de la forma: cambiarlo puede cambiar por qué
       cara se cierra el contacto, así que se repinta todo. */
    if (p) { p.side = t.value === '1' ? 1 : t.value === '-1' ? -1 : 0; pintar(); }
    return true;
  }
  if (d.pnh !== undefined) {
    const p = ST.pins.find(x => x.id === d.pnh);
    /* quitar el «sujeta» de un pin cambia la forma sujeta: hay que repintar la
       tabla del costo, no solo la escena */
    if (p) { p.hold = t.checked; pintar(); }
    return true;
  }
  if (d.rs !== undefined) {
    if (d.rs === 'on') setRestraintOn(t.checked);
    else if (d.rs === 'doRot') ST.restraint.doRot = t.checked;
    else if (!setNum(ST.restraint, RS_NUM, d.rs, t.value)) return true;
    pintar();
    return true;
  }
  if (d.ld !== undefined) {
    if (d.ld === 'on') setLoadOn(t.checked);
    else if (d.ld === 'hold') {
      /* Mordaza o libre: se sanea con la misma función que un archivo, así
         que lo que no sea exactamente 'free' es mordaza. */
      ST.load.hold = E.normLoad({ hold: t.value as 'clamp' | 'free' }).hold;
    } else if (!setShopNum(ST.load, LOAD_NUM, d.ld, t.value, LOAD_AX)) return true;
    pintar();
    return true;
  }
  /* el factor de la recuperación estimada (Medir): escala una estimación y no
     mueve la pieza ni la carga, así que solo repinta los paneles */
  if (d.sbf !== undefined) {
    const n = num(t.value);
    if (n !== null) {
      ST.mat.sbFac = n;
      Object.assign(ST.mat, E.normMat(ST.mat));
    }
    renderPanels();
    return true;
  }
  if (d.mt !== undefined) {
    /* El material NO mueve un PI CON LA CARGA QUITADA —ver engine/pins.ts— pero
       en cuanto la pieza pesa, E y ρ deciden cuánto se cuelga y la escena sí
       cambia. Por eso el reparto: sin carga basta con repintar la tabla. */
    if (setNum(ST.mat, MAT_KEYS, d.mt, t.value)) {
      /* Recortado en el acto con la misma función que sanea un archivo, como el
         perfil de máquina: un límite tecleado a cero es el mismo veredicto falso
         que uno leído a cero. Se repinta siempre, así la celda enseña el valor
         que se está usando y no el que se tecleó. */
      Object.assign(ST.mat, E.normMat(ST.mat));
      /* `sbFac` solo escala la estimación de resorte: no mueve la pieza ni la
         carga, así que no pide repintar la escena */
      if (ST.load.on) pintar(); else renderRight();
    }
    return true;
  }
  return false;
}

/* --- el perfil de exportación a la máquina -------------------------------
   Todo lo de aquí cambia el ARCHIVO, no la pieza: la vista previa se rehace y
   la escena ni se entera. Los valores llegan como cadenas de un <select>, así
   que se validan contra las listas congeladas y lo que no encaje se descarta —
   normMachineFmt() los volvería a sanear al guardar, pero para entonces el
   panel ya estaría enseñando algo que el motor no usa. */
function onMachine(t: HTMLInputElement, d: DOMStringMap): boolean {
  if (d.mc !== undefined) {
    if (!MACH_COLS.has(d.mc)) return true;
    const col = d.mc as (typeof E.MACHINE_COLS)[number];
    const on = t.checked;
    const cols = ST.mach.cols.filter(c => c !== col);
    /* La ULTIMA columna no se puede quitar. Sin ninguna no hay archivo que
       escribir, y machineCsv() volveria al perfil de fabrica: el panel
       ensenaria cero columnas marcadas y el archivo saldria con cinco, que es
       justo el fallo que este panel existe para no tener. La casilla vuelve a
       marcarse sola al repintar. */
    if (!on && !cols.length) { renderRight(); return true; }
    /* El orden del archivo es el de MACHINE_COLS, no el de marcado: reordenar
       a mano pediría arrastrar, y el panel se reconstruye entero. */
    ST.mach.cols = on ? E.MACHINE_COLS.filter(c => c === col || cols.includes(c)) : cols;
    renderRight();
    return true;
  }
  const k = d.mf;
  if (k === undefined || !MACH_KEYS.has(k)) return true;
  const M = ST.mach as unknown as Record<string, unknown>;
  if (t.type === 'checkbox') M[k] = t.checked;
  else if (k === 'decimals') { const n = num(t.value); if (n === null) return true; M[k] = n; }
  else if (k === 'signAngle' || k === 'signRot') M[k] = t.value === '-1' ? -1 : 1;
  else M[k] = t.value;
  /* Saneado en el acto, con la misma función que sanea un archivo: un perfil a
     medias tiene que dar un archivo válido, y el sitio donde vive esa decisión
     es uno solo. */
  Object.assign(ST.mach, E.normMachineFmt(ST.mach));
  renderRight();
  return true;
}

/* --- celdas de las tablas: dobleces, rectas, Δ y puntos ------------------ */
function onCell(t: HTMLInputElement, d: DOMStringMap): boolean {
  const n = num(t.value);
  if (d.b !== undefined) {
    if (n !== null && d.k && DELTA_SET.has(d.k)) editBend(+d.b, d.k as DeltaKey, n);
    return true;
  }
  if (d.st !== undefined) { if (n !== null) editStraight(+d.st, n); return true; }
  if (d.bd !== undefined) {
    /* `straight` no es un DeltaKey: es la LECTURA del Δ de avance en la misma
       unidad que la columna de al lado. Se teclea aquí y se guarda como avance. */
    if (n !== null && d.k === 'straight' && d.bd === 'tail') editTailDelta(n);
    else if (n !== null && d.k === 'straight') editStraightDelta(+d.bd, n);
    else if (n !== null && d.k && DELTA_SET.has(d.k)) editDelta(+d.bd, d.k as DeltaKey, n);
    return true;
  }
  if (d.p !== undefined) {
    if (n !== null && d.k && POINT_KEYS.has(d.k)) editPoint(+d.p, d.k as 'x' | 'y' | 'z', n);
    return true;
  }
  return false;
}

/* --- colocación: solo presentación, no toca ningún dato del modelo ------- */
function onPlacement(t: HTMLInputElement, d: DOMStringMap): boolean {
  if (d.pl !== undefined) {
    const abs = d.pl === 'x' || d.pl === 'y' || d.pl === 'z';
    const ri = ['rx', 'ry', 'rz'].indexOf(d.pl);
    const n = abs || ri >= 0 ? num(t.value) : null;
    /* X/Y/Z son la posición ABSOLUTA del pivote, en el taller o en la base
       girada (setPlaceIn); los giros, en ejes del taller. Ambos se teclean en
       los ejes MOSTRADOS (shopRead): el signo de «X» y de «Giro X» está en una
       sola parte, i18n/axes.ts. No se repinta el panel izquierdo: se perdería
       el foco con Tab. */
    if (n !== null && (abs || (ri >= 0 && PLACE_KEYS.has(d.pl)))) {
      if (abs) setPlaceIn(d.pl as 'x' | 'y' | 'z', shopRead(d.pl as 'x' | 'y' | 'z', n));
      else setPlaceAngle(d.pl as 'rx' | 'ry' | 'rz', shopRead(ri, n));
      const at = document.getElementById('plAt');
      if (at) at.textContent = `${T('plAt')}: ${plAtText()}`;
      renderStatus(); rebuildScene();
      /* la tabla «Por puntos» y las distancias de las cotas dependen de la colocación */
      renderRight();
    }
    return true;
  }
  /* en qué marco se teclean la colocación, las cotas y los puntos de medición:
     no convierte coordenadas, solo cambia cómo se interpretan */
  if (d.plf !== undefined) {
    ST.placeFrame = t.value === 'base' ? 'base' : 'world';
    renderLeft();
    return true;
  }
  if (d.mkf !== undefined) {
    ST.marksFrame = t.value === 'base' ? 'base' : 'world';
    rebuildScene(); renderRight();
    return true;
  }
  if (d.ptf !== undefined) {
    ST.ptsFrame = t.value === 'base' ? 'base' : 'world';
    rebuildScene(); renderRight();
    return true;
  }
  if (d.plp !== undefined) {
    const n = num(t.value);
    if (n !== null) {
      /* el punto de coincidencia es común a modelos, piezas, vista y reportes:
         cambia las cifras, así que se recalculan todas las piezas medidas */
      setPivot(n);
    }
    return true;
  }
  return false;
}

/* --- puntos de referencia ------------------------------------------------ */
/* --- estilo de los puntos en el 3D (ST.ptStyle) -------------------------
   Es de pantalla: no entra en el deshacer, así que commit() no apila nada. */
function onPtStyle(t: HTMLInputElement, d: DOMStringMap): boolean {
  if (d.ps === undefined) return false;
  const [who, k] = d.ps.split('.');
  if (who !== 'nat' && who !== 'ref') return true;
  const raw = { ...ST.ptStyle[who] } as Record<string, unknown>;
  raw[k] = t.type === 'checkbox' ? t.checked : t.value;
  ST.ptStyle = E.normPtStyle({ ...ST.ptStyle, [who]: raw });
  renderLeft(); rebuildScene();
  return true;
}

function onMark(t: HTMLInputElement, d: DOMStringMap): boolean {
  if (d.mk !== undefined) {
    const mk = ST.marks.find(x => x.id === d.mk);
    if (!mk || !d.k || !MARK_KEYS.has(d.k)) return true;
    if (d.k === 'name') mk.name = t.value;
    else if (!setShopNum(mk, POINT_KEYS, d.k, t.value, SHOP_AX)) return true;
    renderRight(); rebuildScene();
    return true;
  }
  if (d.mv !== undefined) {
    const mk = ST.marks.find(x => x.id === d.mv);
    if (mk) { mk.visible = t.checked; rebuildScene(); }
    return true;
  }
  /* `data-mkc` y no `data-mc`: ese nombre ya era de las columnas de máquina, y
     onModelField() corre antes y se lo quedaba —lo descartaba en silencio porque
     un id de cota no es una columna—, así que este color no llegaba nunca aquí.
     La prueba de «atributos de los paneles» en test_motor.js impide el próximo. */
  if (d.mkc !== undefined) {
    const mk = ST.marks.find(x => x.id === d.mkc);
    if (mk) { mk.color = safeColor(t.value, mk.color); renderRight(); rebuildScene(); }
    return true;
  }
  return false;
}

/* --- el fixture: los pedestales ------------------------------------------ */
function onPedestal(t: HTMLInputElement, d: DOMStringMap): boolean {
  if (d.pd !== undefined) {
    const p = ST.fixture.find(x => x.id === d.pd);
    if (!p || !d.k || !PED_KEYS.has(d.k)) return true;
    if (d.k === 'name') p.name = t.value;
    else if (!setShopNum(p, PED_NUM, d.k, t.value, { x: 0, y: 1 })) return true;
    /* La escena también: mover un pedestal cambia de color al que deja de
       sostener la barra, y ese es el aviso que se ve sin leer la tabla. */
    renderRight(); rebuildScene();
    return true;
  }
  if (d.pv !== undefined) {
    const p = ST.fixture.find(x => x.id === d.pv);
    if (p) { p.visible = t.checked; rebuildScene(); }
    return true;
  }
  return false;
}

/* --- ajuste manual de la compensación ------------------------------------ */
/* La celda acepta cuentas sobre lo que calculó el lazo (`c`) y sobre lo que
   MUESTRA. Se guarda la DIFERENCIA contra el cálculo, no el valor absoluto: si
   después cambias la ganancia o llega otra pieza medida, el ajuste sigue
   significando lo mismo («dos décimas más de lo que sugiera el lazo»). */
function onTweak(t: HTMLInputElement, d: DOMStringMap): boolean {
  if (d.tw === undefined || !d.k || !TWEAK_KEYS.has(d.k)) return false;
  editTweak(+d.tw, d.k as 'angle' | 'rot' | 'feed', t.value);
  return true;
}

function bindInput(): void {
  document.body.addEventListener('input', e => {
    const t = e.target as HTMLInputElement, d = t.dataset;
    if (t.id === 'exag') {
      const n = num(t.value);
      if (n === null) return;
      ST.view.exag = n;
      $('#exagv')!.textContent = t.value + '×';
      rebuildDev();
    }
    /* la ganancia de «Por puntos»: solo el número junto al deslizador; el
       repintado entero es del `change`, al soltar */
    if (d.pg !== undefined) {
      const val = t.parentElement!.querySelector('.val');
      if (val) val.textContent = (+t.value).toFixed(2);
    }
    if (d.pr !== undefined) {
      if (!setNum(ST.proc, PROC_KEYS, d.pr, t.value)) return;
      const val = t.parentElement!.querySelector('.val');
      if (val) {
        const suf = d.pr === 'biasRot' ? '°'
          : ['sbW', 'sbT', 'slip'].includes(d.pr) ? '%' : '';
        val.textContent = t.value + suf;
      }
    }
  });
}
