/* =========================================================================
   BARCOMP alpha — compensación de dobleces en barra rectangular de aluminio.

   Este archivo es el arranque y el cableado: monta la escena, engancha los
   grupos de eventos y pinta la primera vez. Lo que hacen esos eventos está al
   lado, en app/:

     app/render.ts         renderAll · refresh · refreshTable · selectBend
     app/theme.ts          useTheme · setTheme · el matchMedia del sistema
     app/phone.ts          el umbral de teléfono: una columna y menús en cajón
     app/actions.ts        editores, variantes, archivos y action()
     app/events/click.ts   pestañas y el despachador de clics por data-*
     app/events/change.ts  confirmación de celda (`change`) y deslizadores
     app/events/keyboard.ts  la tabla como hoja de cálculo, y la rueda
     app/events/grips.ts   los dos tiradores y el ResizeObserver
     app/events/sign.ts    la tecla de signo del teléfono

   El motor vive en engine.ts, que desde el 2026-09-08 es el único, y el resto
   está repartido en i18n · state · scene · ribbon · panels · report · io.

   Flujo de renderizado, de más barato a más caro (ver app/render.ts):

     drawRibbon()     solo la cinta inferior (canvas 2D)
     renderStatus()   barra de estado
     renderRight()    panel derecho (reconstruye #panes entero)
     renderLeft()     panel izquierdo
     renderPanels()   = left + right + status
     rebuildScene()   destruye y reconstruye TODA la geometría de three.js
     renderShell()    header, barra de vista, leyenda, pestañas
     renderAll()      = shell + panels + escena + cinta

   Llama lo más barato que sirva.
   ========================================================================= */
import * as E from './engine.ts';
import { I18N, LANG } from './i18n.ts';
import {
  ST, REF, loadModel, commandModel, placedPath, shownPath, shownModel, heldResult, heldOfVariant,
  formUnder, shownFormOf, heldSlots, sbFromPieces,
  refModel, refModelFree,
} from './state.ts';
import {
  initScene, fitView, setOnPick, setOnPrePick, setOnResize, onResize, markDirty, rebuildScene, renderer, scene, camera,
  drawGizmo, drawLabels, groupHost, groups, captureViews, showFault,
  edgesRef, edgesGeometry,
} from './scene.ts';
import { drawRibbon, bindRibbon, setOnRibbonSelect } from './ribbon.ts';
import { reportHtml } from './report.ts';
import * as PT from './ptstate.ts';
import { renderAll, refresh, selectBend } from './app/render.ts';
import { importCsvText, importCsvBatch, openError, viewPrefs, applyView } from './app/files.ts';
import { studyUI, studyBars } from './studystate.ts';
import { initHistory, markSaved, isDirty, currentDoc, applyDoc } from './app/history.ts';
import { bindBusy, BUSY } from './app/busy.ts';
import { PACE } from './scene/stage.ts';
import { useTheme, bindScheme } from './app/theme.ts';
import { bindPhone } from './app/phone.ts';
import { bindClick } from './app/events/click.ts';
import { bindChange } from './app/events/change.ts';
import { bindBow } from './app/events/bow.ts';
import { bindKeyboard } from './app/events/keyboard.ts';
import { bindGrips } from './app/events/grips.ts';
import { bindSignKey } from './app/events/sign.ts';
import { bindSections } from './app/feat/sections.ts';
import { bindFaces } from './app/feat/faces.ts';
import { bindLevers } from './app/feat/levers.ts';
import { bindPool } from './app/feat/pool.ts';
import { bindLot } from './app/feat/lot.ts';
import { bindSheet } from './app/feat/sheet.ts';
import { bindMaterial } from './app/feat/material.ts';
import { bindEnds } from './app/feat/ends.ts';
import { bindOrder } from './app/feat/order.ts';
import { studyPick } from './scene/feat/faces.ts';
import { ptUI, ptResult } from './ptstate.ts';
import { angUI } from './panels/angles.ts';
import { proxUI } from './proxstate.ts';
import { condUI } from './condstate.ts';

/* Todas las escuchas son por delegación sobre document.body, así que da igual
   cuántas veces se reconstruyan los paneles: se enganchan una sola vez, aquí,
   y siguen valiendo para los nodos que vengan después. */
function bind(): void {
  bindClick();
  bindChange();
  bindBow();
  bindBusy();
  bindKeyboard();
  bindGrips();
  bindSignKey();
  bindSections(); bindFaces(); bindLevers(); bindPool(); bindLot(); bindSheet(); bindMaterial(); bindEnds(); bindOrder();
  bindScheme();
  bindPhone();

  bindRibbon();
  setOnRibbonSelect(selectBend);
  setOnPick(i => selectBend(i));
  setOnPrePick(studyPick);
  setOnResize(drawRibbon);
}

/* =============================================================== arranque */
function boot(): void {
  /* loadModel() también acepta variantes/ref/anchor de un archivo (ver
     openJson en app/actions.ts); aquí se arranca sin ninguno de los tres. */
  loadModel(E.demoModel());
  initScene();
  guardFaults();
  useTheme(ST.theme);
  bind();
  renderAll();
  fitView();
  markDirty();
  /* la pila arranca con el estado inicial: sin esto el primer deshacer no
     tendría a dónde volver */
  initHistory();
  /* El estado de arranque es el modelo de demostración: no hay nada que
     perder todavía, así que cuenta como guardado. */
  markSaved();
  guardUnload();
}

/* Cerrar la pestaña con piezas medidas sin guardar las borra sin dejar rastro:
   no hay localStorage por regla dura y todo sale por «Guardar JSON». Una
   medición de GOM no se repite sin volver a montar la barra en el fixture.

   El navegador enseña su propio texto, no el nuestro —es así desde hace años,
   para que nadie use este aviso como cepo— pero el diálogo aparece, que es lo
   que hace falta. */
/* Un fallo que nadie atrapa —en un manejador de clic, en una promesa— dejaba la
   interfaz a medias sin decir nada: la tabla dice una cosa, el 3D otra, y nadie
   sabe que conviene guardar y recargar. Aquí solo se AVISA; el fallo sigue su
   camino hasta la consola. Se va después de initScene() porque el aviso vive
   sobre el 3D.
   Un evento con `error` vacío se ignora: así llegan los avisos benignos del
   navegador —«ResizeObserver loop…»—, que no son un fallo del programa. */
function guardFaults(): void {
  window.addEventListener('error', e => { if (e.error) showFault(e.error); });
  window.addEventListener('unhandledrejection', e => showFault(e.reason));
}

function guardUnload(): void {
  window.addEventListener('beforeunload', e => {
    if (!isDirty()) return;
    e.preventDefault();
    /* Chrome todavía mira el returnValue heredado; con los dos, funciona en
       todos los navegadores que este proyecto declara soportar. */
    e.returnValue = '';
  });
}
document.addEventListener('DOMContentLoaded', boot);

/* Expuesto para depurar desde la consola del navegador, y para que el banco
   pueda medir. `rebuildScene` y `renderer` están aquí por eso último: sin
   ellos, el coste de la escena solo se puede medir junto con el de los
   paneles, y las geometrías vivas (renderer.info) no se pueden contar. */
/** Forma del objeto de depuración: vive solo aquí, un cast puntual sobre
 *  `window` no necesita una declaración global nueva. */
type DebugExports = {
  /* guardar y abrir sin diálogo, y el borrador del modo Estudio */
  saveDoc: typeof currentDoc; loadDoc: typeof applyDoc; viewPrefs: typeof viewPrefs; applyView: typeof applyView;
  studyUI: typeof studyUI; studyBars: typeof studyBars;
  condUI: typeof condUI; formUnder: typeof formUnder; shownFormOf: typeof shownFormOf;
  heldSlots: typeof heldSlots; sbFromPieces: typeof sbFromPieces;
  angUI: typeof angUI; ptUI: typeof ptUI; proxUI: typeof proxUI; ptResult: typeof ptResult;
  ST: typeof ST; E: typeof E; I18N: typeof I18N; LANG: typeof LANG;
  renderAll: typeof renderAll; refresh: typeof refresh; REF: typeof REF;
  drawGizmo: typeof drawGizmo; drawLabels: typeof drawLabels; groupHost: typeof groupHost;
  /* Los grupos por capa: contar lo que cuelga de UNA es la única forma de
     comprobar desde el banco que esa capa dibujó lo que dice. */
  groups: typeof groups;
  rebuildScene: typeof rebuildScene; markDirty: typeof markDirty;
  get renderer(): typeof renderer;
  /* la escena entera, para poder CONTAR lo que cuelga de ella. renderer.info
     no sirve para eso desde una prueba síncrona: cuenta lo subido a la GPU y
     ahí no se ha dibujado ningún fotograma todavía. */
  get scene(): typeof scene;
  /* el banco no puede abrir un diálogo de archivo: entra por aquí, que es el
     mismo camino que recorre un CSV de verdad menos el diálogo. */
  importCsvText: typeof importCsvText;
  importCsvBatch: typeof importCsvBatch;
  /* El comando como modelo. Lo expone el banco para comprobar que la vista
     previa de la pestaña Máquina es EXACTAMENTE el archivo que se escribe. */
  commandModel: typeof commandModel;
  /* El amarre: la trayectoria colocada, la pieza que se enseña y la cuenta de
     lo que los pines le hacen a la barra. El banco las necesita para comprobar
     que el interruptor de verdad devuelve la pieza libre. */
  placedPath: typeof placedPath;
  /* Y la de la pieza que DE VERDAD hay ahí: es la que miden las tablas del
     fixture y del amarre, así que el banco tiene que poder comprobar que no es
     la libre cuando un interruptor está puesto. */
  shownPath: typeof shownPath;
  shownModel: typeof shownModel;
  heldResult: typeof heldResult;
  /* la forma sujeta de CUALQUIER modelo, no solo la activa: el banco comprueba
     que el fixture sujeta a todos los que se comparan */
  heldOfVariant: typeof heldOfVariant;
  /* Las dos referencias, para poder comprobar desde el banco que elegir «sujeta»
     cambia de verdad contra qué se compara. */
  refModel: typeof refModel;
  refModelFree: typeof refModelFree;
  /* tampoco puede provocar un archivo roto desde el disco: la clasificacion
     del fallo al abrir se ejercita llamando aqui con el error ya construido. */
  openError: typeof openError;
  /* las vistas del reporte: desde que el lienzo no conserva el búfer, el
     banco comprueba que la captura no sale en blanco */
  captureViews: typeof captureViews;
  /* el reporte COMO TEXTO. Lo único que no se puede ejercitar headless es la
     ventana que lo enseña, así que el armado sale por aquí y el banco lo lee. */
  reportHtml: typeof reportHtml;
  /* el original de three contra el que el banco compara `ghost()` */
  edgesRef: typeof edgesRef;
  edgesGeometry: typeof edgesGeometry;
  /* el remedimiento del lienzo. Sale aquí porque el ResizeObserver que lo
     llama es asíncrono y el guion del banco es síncrono entero: sin esto no
     hay forma de comprobar que con la banda del 3D escondida la cámara no se
     queda en NaN. */
  onResize: typeof onResize;
  readonly camera: typeof camera;
  /* el método «Por puntos»: el banco y las capturas fijan ediciones sin pasar por el panel */
  PT: typeof PT;
  /* los umbrales de «calculando…» y de la nitidez al girar: el banco los fija
     para no depender de lo rápida que sea su máquina */
  BUSY: typeof BUSY;
  PACE: typeof PACE;
};
/* `renderer` se lee por getter porque initScene() lo asigna DESPUÉS de que
   este módulo se evalúe: copiarlo aquí guardaría el undefined de arranque. */
if (typeof window !== 'undefined') (window as unknown as { BARCOMP: DebugExports }).BARCOMP = {
  condUI, formUnder, shownFormOf, heldSlots, sbFromPieces,
  angUI, ptUI, proxUI, ptResult, ST, E, I18N, LANG, renderAll, refresh, REF, drawGizmo, drawLabels, groupHost, groups,
  rebuildScene, markDirty, importCsvText, importCsvBatch, openError, commandModel,
  placedPath, shownPath, shownModel, heldResult, heldOfVariant, refModel, refModelFree,
  captureViews, reportHtml, onResize, PT, BUSY, PACE,
  edgesRef, edgesGeometry,
  saveDoc: currentDoc, loadDoc: applyDoc, viewPrefs, applyView, studyUI, studyBars,
  get renderer() { return renderer; },
  get scene() { return scene; },
  /* la cámara, como el renderer y por lo mismo: initScene() la asigna después.
     El banco la necesita para proyectar un PI a píxeles y pinchar ahí. */
  get camera() { return camera; },
};
