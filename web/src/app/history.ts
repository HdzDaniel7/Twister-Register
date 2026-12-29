/* =========================================================================
   DESHACER Y REHACER

   La pila guarda DOCUMENTOS serializados, no parches: `toDoc()` y `fromDoc()`
   ya existían y son la única frontera del estado, así que deshacer es volver a
   cargar el documento anterior. Cuesta memoria (unos 20 KB por paso, 50 pasos)
   y no cuesta ni una línea de lógica de deshacer por cada acción nueva: lo que
   entre en el JSON entra en el deshacer solo.

   QUÉ SE DESHACE — lo que viaja en toDoc():
     el modelo y sus variantes, los comandos de máquina, las ganancias, los
     parámetros del simulador, las piezas medidas, el extremo fijo, la
     colocación, las cotas, los pines laterales con su amarre y su material
     —mover un pin con el amarre puesto cambia la FORMA de la pieza—, el
     ajuste manual de la compensación, el PLANO (internos del CAD y nombres
     de los dobleces, ver Plan) y los umbrales
     de la pestaña «Límites» — estos últimos porque cambian qué se rechaza y
     qué se avisa, o sea el resultado, y no cómo se ve la pantalla.

   QUÉ NO — lo que no está en el documento, y es deliberado:
     la cámara, el doblez seleccionado, el modo de trabajo, el cajón abierto,
     el 3D a pantalla completa, las capas, la exageración, el datum de la pieza
     medida, el tema y el idioma. Deshacer no debe mover la cámara ni cambiar
     de pantalla: se espera que devuelva DATOS, no la vista desde la que se
     estaban mirando.

   Cómo se llena: `commit()` se llama después de cada acción y de cada `change`
   confirmado, y compara con la cima de la pila. Si el documento no cambió, no
   apila nada — así un clic en una pestaña o un anclaje que no movió nada no
   gasta un paso de deshacer.
   ========================================================================= */
import { Vector3 } from 'three';
import * as E from '../engine.ts';
import { deferred } from './busy.ts';
import type { ToDocExtra } from '../engine/doc.ts';
import { ST, trackPivot, placeMatrix, loadModel, setMarks, setPedestals, setPins, syncTweak, addDataset, setReports, syncPlan, refModelFree, adoptCommand } from '../state.ts';
import type { Doc, DocIn, LoadedDoc } from '../types.ts';

/** 50 pasos: con ~20 KB por documento son 1 MB largo, y nadie deshace más de
 *  eso a mano. El más viejo se cae por el fondo. */
const MAX = 50;

const past: string[] = [];
const future: string[] = [];
/** Mientras se restaura, los renders disparan `change` y `commit()` volvería a
 *  apilar lo que se acaba de sacar. */
let restoring = false;

/** El documento del estado de AHORA. El único sitio que lo arma.
 *
 *  Lo usan «Guardar JSON» y el deshacer. Hasta el 2026-09-14 eran dos llamadas a
 *  `toDoc()` escritas a mano, cada una con su lista de capas, y la de guardar y
 *  la del deshacer tenían que coincidir de memoria: una capa nueva que entrase
 *  en una y no en la otra se guardaba pero no se deshacía, o al revés, y nada lo
 *  decía. Ahora la lista es una sola y va tipada con `Required<>`: añadir una
 *  clave a `ToDocExtra` sin ponerla aquí no compila.
 *
 *  `tweak` se canoniza: pintar la pestaña de compensación lo rellena de ceros
 *  (syncTweak), y sin esto el simple hecho de mirarla apilaría un paso que luego
 *  se comía el primer Ctrl+Z. Un ajuste todo a cero ES «sin ajuste», también en
 *  el archivo: al abrirlo, `syncTweak()` lo vuelve a rellenar igual.
 *
 *  @param ui  tema, idioma y modo. Solo los pasa quien GUARDA: ver snapshot(). */
export function currentDoc(ui?: ToDocExtra['ui']): Doc {
  const hayAjuste = ST.tweak.some(t => t.angle || t.rot || t.feed);
  const extra: Required<Omit<ToDocExtra, 'ui'>> = {
    place: ST.place, placeFrame: ST.placeFrame, marksFrame: ST.marksFrame, ptsFrame: ST.ptsFrame, marks: ST.marks, fixture: ST.fixture, datums: ST.datums,
    tweak: hayAjuste ? ST.tweak : [], lims: ST.lims, mach: ST.mach,
    pins: ST.pins, restraint: ST.restraint, load: ST.load, mat: ST.mat,
    plan: ST.plan,
    bow: ST.bow,
    extras: ST.ext,
  };
  return E.toDoc(ST.model!, ST.command, ST.comp, ST.proc, ST.datasets,
                 ST.variants, ST.ref, ST.anchor, { ...extra, ui });
}

/** El documento de ahora mismo, en texto. Es exactamente lo que escribe
 *  «Guardar JSON» menos las preferencias de pantalla. */
function snapshot(): string {
  if (!ST.model) return '';
  /* SIN `ui`, y esto importa: el tema, el idioma y el modo de trabajo viajan en
     el documento que se GUARDA, pero no son datos de la pieza. Si entraran
     aquí, cambiar de modo apilaría un paso y el primer Ctrl+Z se gastaría en
     volver de modo en vez de deshacer la última edición.
     Y sin `saved`, que es la hora de guardado y cambia en cada llamada: si se
     queda, dos documentos idénticos salen distintos, la comparación de commit()
     no sirve de nada y CUALQUIER clic gasta un paso de deshacer. */
  const { saved, ui, ...doc } = currentDoc();
  void saved; void ui;
  return JSON.stringify(doc);
}

/** Vuelca en ST un documento ya leído. El único sitio que lo hace.
 *
 *  Gemelo de `currentDoc()` y por el mismo motivo: abrir un archivo y deshacer
 *  un paso cargaban el documento cada uno con su propia lista, y la del deshacer
 *  era una copia de la de abrir que había que acordarse de mantener. Lo que es
 *  solo de abrir un archivo —las capas que se encienden, el tema, el idioma—
 *  sigue en `openJson()`: deshacer no cambia de pantalla. */
export function applyDoc(d: LoadedDoc): void {
  loadModel(d.model, d.variants, d.ref, d.anchor);
  ST.command = d.command;
  adoptCommand();
  Object.assign(ST.comp, d.comp);
  Object.assign(ST.proc, d.proc);
  /* Los umbrales del archivo mandan sobre los que hubiera puestos: son parte de
     la pieza, no una preferencia de pantalla. Uno anterior a ellos los trae de
     fábrica, que es como se juzgó cuando se guardó. */
  Object.assign(ST.lims, d.lims);
  Object.assign(ST.mach, d.mach);
  /* El amarre viaja con la pieza: un archivo guardado con la barra sujeta se
     vuelve a abrir sujeta, o los números que trae no se explican. */
  setPins(d.pins);
  Object.assign(ST.restraint, d.restraint);
  Object.assign(ST.load, d.load);
  Object.assign(ST.mat, d.mat);
  ST.place = { ...E.PLACE_DEFAULT, ...(d.place || {}) };
  /* Un archivo anterior al punto de coincidencia con anclaje 'end': la punta
     era lo común, así que el pivote pasa a ser el PE. Ver `normAnchor()`. */
  if (E.normAnchor(d.anchor).end) ST.place.pivot = E.fk(refModelFree()).pis.length - 1;
  trackPivot();
  ST.placeFrame = d.placeFrame === 'base' ? 'base' : 'world';
  ST.ptsFrame = d.ptsFrame === 'base' ? 'base' : 'world';
  setMarks(d.marks);
  /* Cotas de un archivo viejo en el marco 'piece' (que ya no existe): colgaban
     de la pieza colocada, así que en el taller están en placeMatrix·q. Se pasan
     una vez y quedan en el taller, en el mismo sitio en que se veían. */
  if (d.marksFrame === 'piece') {
    const W = placeMatrix();
    for (const mk of ST.marks) {
      const w = new Vector3(mk.x, mk.y, mk.z).applyMatrix4(W);
      mk.x = +w.x.toFixed(6); mk.y = +w.y.toFixed(6); mk.z = +w.z.toFixed(6);
    }
  }
  ST.marksFrame = d.marksFrame === 'base' ? 'base' : 'world';
  setPedestals(d.fixture);
  ST.datums = (d.datums || []).map(x => ({ ...x, ax: [...x.ax] as [boolean, boolean, boolean] }));
  ST.tweak = d.tweak || [];
  syncTweak(ST.model!.bends.length);
  /* el plano antes que las piezas: las piezas por ángulos se comparan contra
     él en cuanto se dan de alta */
  ST.plan = d.plan ? { names: d.plan.names.slice(), nominal: d.plan.nominal.slice() }
                   : { names: [], nominal: [] };
  syncPlan(ST.model!.bends.length);
  /* copia honda: el deshacer guarda texto, pero ST se edita en sitio */
  ST.bow = E.normBow(d.bow);
  /* recién salido de fromDoc(): nadie más lo tiene, no hace falta copiarlo */
  ST.ext = d.extras;
  for (const x of d.datasets) {
    const ds = addDataset({ ...d.model, bends: (x.bends || []).map(E.bendFrom),
                            tail: x.tail ?? d.model.tail },
                          x.name || '?', x.src || '', x.cmd);
    ds.color = x.color || ds.color;
    /* Una pieza por ángulos se rehace desde lo TECLEADO y no desde los `bends`
       guardados: esos son una copia para las versiones que no conocen el
       método, y lo que manda es el dato. Contra SU tablero, el que viaja en
       `board`; un archivo anterior a la clave no lo trae y la pieza adopta el
       tablero activo al abrir (ver ensureBoard() en state.ts), que es contra
       el que se comparaba cuando se guardó. */
    if (x.method === 'angles') {
      ds.method = 'angles';
      /* con su `base`: sin ella la pieza real y la referencia caen al tablero */
      ds.board = x.board ? E.normBoard(x.board) : undefined;
      /* sin `reports` —archivo anterior— la pieza tiene un solo reporte: lo
         que guardó en `reported` */
      setReports(ds, x.reports && x.reports.length ? x.reports
        : [{ name: 'R1', vals: x.reported || [], use: true }]);
    }
  }
}

/** Deja en ST la profundidad de las dos pilas, para que el panel la enseñe sin
 *  tener que importar este archivo.
 *
 *  Se llama al final de TODO lo que toca `past` o `future`. Con una sola
 *  llamada olvidada, el botón se queda con el número de antes y dice que no hay
 *  nada que deshacer cuando sí lo hay — que es peor que no enseñar el número.
 *  Ver types/state.ts para por qué vive en ST y no se importa. */
function sync(): void {
  ST.hist.undo = undoDepth();
  ST.hist.redo = redoDepth();
}

/** Arranca la pila con el estado inicial. Sin esto, el primer deshacer no
 *  tendría a dónde volver. */
export function initHistory(): void {
  past.length = 0;
  future.length = 0;
  const s = snapshot();
  if (s) past.push(s);
  sync();
}

/** Apila el estado de AHORA si cambió algo. Devuelve true si apiló. */
export function commit(): boolean {
  if (restoring) return false;
  /* un lote es UN paso de deshacer: se apila al cerrarlo */
  if (deferred('commit', commit)) return false;
  const s = snapshot();
  if (!s || s === past[past.length - 1]) return false;
  past.push(s);
  if (past.length > MAX + 1) past.shift();
  /* una acción nueva corta la rama de rehacer, como en cualquier editor */
  future.length = 0;
  sync();
  return true;
}

/* ------------------------------------------------------ cambios sin guardar
   El programa no usa localStorage por regla dura y todo sale por «Guardar
   JSON»: cerrar la pestaña con media hora de piezas medidas encima las borra
   sin dejar rastro, y una medición de GOM no se repite sin volver a montar la
   barra. `snapshot()` ya es la comparación exacta que hace falta —el mismo
   texto que decide si un cambio gasta un paso de deshacer— así que basta con
   recordar cuál era al guardar.                                             */
let savedMark = '';

/** Marca el estado de ahora como guardado. La llama quien escribe el archivo. */
export const markSaved = (): void => { savedMark = snapshot(); };

/** ¿Hay algo que se perdería al cerrar? */
export const isDirty = (): boolean => {
  const s = snapshot();
  return !!s && s !== savedMark;
};

export const canUndo = (): boolean => past.length > 1;
export const canRedo = (): boolean => future.length > 0;
export const undoDepth = (): number => Math.max(0, past.length - 1);
export const redoDepth = (): number => future.length;

/** Carga un documento serializado en ST. Es el mismo camino que abrir un
 *  archivo, menos el tema, el idioma y el modo: deshacer no cambia de
 *  pantalla. */
function restore(text: string): void {
  const d = E.fromDoc(JSON.parse(text) as DocIn);
  restoring = true;
  try {
    applyDoc(d);
  } finally {
    restoring = false;
  }
  /* Lo que se comparará en el próximo commit() es lo que QUEDÓ, no el texto que
     se leyó: si al sanearlo cambia algo (la variante activa, un orden de claves),
     el siguiente clic apilaría un paso fantasma y borraría el «rehacer». */
  const now = snapshot();
  if (savedMark === text) savedMark = now;
  past[past.length - 1] = now;
}

/** Deshace un paso. Devuelve false si no había a dónde volver. */
export function undo(): boolean {
  if (!canUndo()) return false;
  const actual = past.pop()!;
  future.push(actual);
  restore(past[past.length - 1]);
  sync();
  return true;
}

/** Rehace el paso deshecho. */
export function redo(): boolean {
  if (!canRedo()) return false;
  const s = future.pop()!;
  past.push(s);
  restore(s);
  sync();
  return true;
}
