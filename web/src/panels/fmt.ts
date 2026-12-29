/* =========================================================================
   FORMATO Y ATAJOS COMPARTIDOS — el selector $, la clave I18nKey derivada de
   T(), las pestañas visibles y los formateadores que usan todos los paneles:
   fx/nx para números, nfield para inputs de tabla, esc para texto libre, cls
   para el semáforo v-ok/v-warn/v-bad, y oriTag/sgn para las celdas con
   insignia W/T y con signo.
   ========================================================================= */
import { T } from '../i18n.ts';
/* `esc` se reexporta más abajo para los paneles, pero un reexport no la trae al
   ámbito de este archivo y aquí también se usa. */
import { esc } from '../safe.ts';
import type { Mode, Orientation } from '../types.ts';
import { ST } from '../state.ts';

/** i18n.ts no exporta `I18nKey`: se deriva aquí del propio parámetro de T()
 *  para no duplicar la lista de 388 claves y para que tsc siga comprobando
 *  contra la misma unión si esa lista cambia. */
export type I18nKey = Parameters<typeof T>[0];

/* El atajo se define en src/dom.ts y se reexporta: los paneles lo piden a fmt
   como siempre, pero la firma es UNA. */
export { $ } from '../dom.ts';

/* Las pestañas de abajo. La MEDICIÓN ya no es una pestaña: sus estadísticas y
   su tabla de desviación viven fijas en el lateral derecho, porque son lo que
   se mira MIENTRAS se toca la tabla. */
/** Las sub-pestañas de cada MODO. Modelar tiene dos tablas —la LRA y la de
 *  puntos—; Medir y Compensar tienen una sola cosa que enseñar y por eso no
 *  gastan una fila de pestañas en decirlo. */
export const MODES: Mode[] = ['model', 'meas', 'comp', 'study'];
/* «Límites» vive SOLO en Modelar, y no en Compensar aunque cuatro de sus ocho
   números sean del lazo: en Compensar no hay fila de pestañas —sería una
   etiqueta de una sola opción— y añadirla le come una fila de comando a la
   tabla, que es justo lo que ese modo existe para enseñar. Los umbrales se
   dejan puestos antes de doblar, no en mitad del lazo.
   «Estilo de puntos» (`ptstyle`) ya no es pestaña: vive en el cajón Vista. */
export const TABS_OF: Record<Mode, string[]> = {
  model: ['model', 'points', 'section', 'mat', 'ends', 'bow', 'fixture', 'pins', 'cond2', 'mach', 'lims'],
  meas: [], comp: ['comp'],
  study: ['ssec', 'sface', 'slever', 'stol', 'spool', 'slot', 'sheet'],
};
/** Cómo se AGRUPAN en la barra: por PROCESO, en el orden en que se piensa una
 *  pieza (fase 3 del plan 2026-12-22). Diseño = la tabla y sus coordenadas ·
 *  Material y pandeo = de qué está hecha y cómo viene de torcida · Sujeción y
 *  carga = cómo se apoya y qué la empuja · Máquina = lo que la dobladora puede.
 *  Cada grupo es UN botón; la barra enseña al lado el selector con las
 *  pestañas del grupo. `ST.tab` sigue guardando la pestaña real, así que un
 *  archivo viejo abre donde estaba. */
export const TAB_GROUPS: Record<Mode, [string, string[]][]> = {
  model: [['tabDesign', ['model', 'points']], ['tabMat', ['section', 'mat', 'ends', 'bow']],
          ['tabHold', ['fixture', 'pins', 'cond2']], ['mach', ['mach', 'lims']]],
  meas: [], comp: [['comp', ['comp']]],
  study: [['stRel', ['ssec', 'sface']], ['stPred', ['slever', 'stol']],
          ['stRead', ['spool', 'slot']], ['stSheet', ['sheet']]],
};

/** Una pestaña que ya no existe (`ptstyle`, que se mudó al cajón Vista) o que
 *  es de otro modo cae en la primera del modo. Se llama ANTES de pintar la
 *  barra de pestañas: renderShell() corre antes que renderRight(), y con una
 *  pestaña inválida la barra se pintaba sin grupo marcado. */
export function normTab(): void {
  const tabs = TABS_OF[ST.mode];
  if (!tabs.includes(ST.tab)) ST.tab = tabs[0];
}

/* Bloques plegables que RECUERDAN si están abiertos. Un <details> a secas se
   cierra en cada repintado, porque el panel se reconstruye entero; el estado
   vive aquí, fuera de ST: es interfaz, no documento. */
const openFolds = new Set<string>();
export const setFold = (id: string, open: boolean): void => { if (open) openFolds.add(id); else openFolds.delete(id); };
export const fold = (id: string, title: string, body: string): string =>
  `<details class="fold" data-fold="${id}" ${openFolds.has(id) ? 'open' : ''}><summary>${title}</summary>${body}</details>`;

/* AYUDA DETRÁS DE «?». Los párrafos largos y fijos que explican un panel se
   quedan escondidos hasta que se piden, y RECUERDAN si estaban abiertos (el
   panel se reconstruye entero, y el estado vive aquí, fuera de ST). Siguen
   siempre a la vista los avisos, los resultados, los estados y las frases cortas
   que dicen qué hacer ahora: esos NO pasan por aquí.
   El texto va en el DOM aunque esté cerrado (atributo `hidden`), así que un
   lector de pantalla o una búsqueda lo encuentra. El clic se atiende en
   app/events/click.ts SIN repintar: cambia `aria-expanded` y `hidden` en sitio. */
const openHelps = new Set<string>();
export const setHelp = (id: string, open: boolean): void => { if (open) openHelps.add(id); else openHelps.delete(id); };
export const helpIsOpen = (id: string): boolean => openHelps.has(id);
/** El botón «?». Nunca gasta una línea propia: va a la derecha de un título
 *  (`eyebrowH`) o de una línea que ya existe (`lineH`). */
export const helpBtn = (id: string): string =>
  `<button type="button" class="helpbtn" data-help="${id}" aria-expanded="${openHelps.has(id)}"
    aria-controls="hp-${id}" aria-label="${esc(T('helpBtn'))}" title="${esc(T('helpBtn'))}"><span aria-hidden="true">?</span></button>`;
/** El texto que despliega, justo debajo de lo que explica. */
export const helpBox = (id: string, text: string): string =>
  `<div class="hintline helptext" id="hp-${id}" ${openHelps.has(id) ? '' : 'hidden'}>${text}</div>`;
/** ÚNICO ayudante de ayuda: un título (`.eyebrow`) con su «?» a la derecha y el
 *  texto desplegado justo debajo. `title` puede llevar el contador `.n`;
 *  `attrs` va al título (p. ej. el relleno cuando está dentro de un cuerpo). */
export const eyebrowH = (id: string, title: string, text: string, attrs: string = ''): string =>
  `<div class="eyebrow hh" ${attrs}><span class="eyt">${title}</span>${helpBtn(id)}</div>${helpBox(id, text)}`;
/** Lo mismo para una línea o fila que no tiene título: el «?» comparte su línea. */
export const lineH = (id: string, line: string, text: string, cls: string = 'hintline'): string =>
  `<div class="${cls} lh"><div class="lht">${line}</div>${helpBtn(id)}</div>${helpBox(id, text)}`;

/** Rótulo de una sub-pestaña cuando no es la clave de su id. */
export const SUB_LABEL: Record<string, string> = {
  model: 'tabTable', points: 'tabCoords', section: 'secCross', bow: 'bwTab',
  fixture: 'fixture', pins: 'tabPins', cond2: 'cond2', mach: 'mach', lims: 'lims',
  mat: 'stMat', ends: 'stEnds', ssec: 'stSec', sface: 'stFace', slever: 'stLever', stol: 'stTol',
  spool: 'stPool', slot: 'stLot', sheet: 'stSheet',
};

/** Compatibilidad: la lista plana que usaba renderRight() antes de los modos. */
export const TABS = ['model', 'points', 'section', 'bow', 'fixture', 'pins', 'cond2', 'mach', 'lims', 'comp'];
export const fx = (v: number | null | undefined, n: number = 2): string =>
  (v === null || v === undefined || !isFinite(v)) ? '—' : v.toFixed(n);
/** Valor para un campo EDITABLE. Al menos `min` decimales y hasta `max`, sin
 *  ceros de relleno de más: 30 se ve «30.00», 17.905 se ve entero. Es lo que
 *  impide que repintar la tabla se coma el tercer decimal que alguien tecleó.
 *
 *  fx() se queda para las celdas de LECTURA, donde el ancho fijo alinea mejor. */
export const nx = (v: number | null | undefined, min: number = 2, max: number = 3): string => {
  if (v === null || v === undefined || !isFinite(v)) return '';
  const r = +(+v).toFixed(max);
  const dec = (String(r).split('.')[1] || '').length;
  return r.toFixed(Math.max(min, dec));
};

/** Campo numérico de tabla o de formulario.
 *
 *  `step="any"` a propósito: con un paso declarado el navegador marca inválido
 *  todo lo que no cae en la rejilla —con step=".1" un 17.905 es un error— y
 *  redondea al usar las flechas. El paso vive en `data-step`, que es lo que
 *  leen la rueda del ratón y Ctrl+flecha (ver stepField() en app/events/keyboard.ts). */
export const nfield = (
  step: string, attrs: string, val: number | null | undefined, extra: string = '',
): string =>
  `<input type="number" step="any" data-step="${step}" ${attrs}
    value="${nx(val)}" ${extra}>`;

/** Encabezado de columna.
 *
 *  `scope="col"` para que un lector de pantalla diga de qué columna es cada
 *  celda. La unidad va aparte y en su propio `<span>` porque los encabezados
 *  van en mayúsculas y «MM» ya no se lee como milímetros. Y un encabezado sin
 *  texto —la casilla de ver, la ✕— se nombra con `aria-label`: una tabla con
 *  columnas sin nombre se oye como una lista de números sueltos. */
export const th = (label: string, unit: string = '', tip: string = ''): string =>
  `<th scope="col"${tip ? ` title="${esc(tip)}"` : ''}${label || !tip ? '' : ` aria-label="${esc(tip)}"`}>${
    label}${unit ? ` <span class="u">(${unit})</span>` : ''}</th>`;

/* `esc` se define en safe.ts y se reexporta aquí: los paneles lo piden a fmt
   como siempre, pero la definición es UNA, la misma que usa el 3D. Dos copias
   era la vía corta a que una se quedara sin una comilla. */
export { esc, safeColor } from '../safe.ts';
export const cls = (v: number, t: number): string => Math.abs(v) <= t ? 'v-ok' : Math.abs(v) <= 2 * t ? 'v-warn' : 'v-bad';
/** La casilla de la reacción de un apoyo, que tiene TRES estados y no dos.
 *
 *  Un número es una reacción. Un guion es «la pieza no lo está tocando», que es
 *  una respuesta legítima con apoyos que empujan pero no tiran. Y «n/d» es «ese
 *  apoyo cae en un tramo que el modelo no sabe doblar, así que aquí no se puede
 *  decir nada» — que no es lo mismo ni de lejos, y hasta hoy se pintaba como un
 *  0.0 en verde, o sea como «este apoyo sobra». Ver `pedBlind` en
 *  engine/load.ts. La usan la tabla del fixture y la de pines, y va aquí para
 *  que las dos no se separen. */
export const reacCell = (reac: number, ciego: boolean): string =>
  ciego
    ? `<td class="v-nd" title="${esc(T('loadNdTip'))}">${T('loadNd')}</td>`
    : `<td class="${reac > 0 ? 'v-ok' : 'v-dim'}" title="${esc(T('loadNTip'))}">${
        reac > 0 ? fx(reac, 1) : '—'}</td>`;
/** Insignia W/T. La letra sola no dice nada a quien llega nuevo: el tooltip
 *  lleva la explicación larga, que ya estaba traducida en los tres idiomas. */
/** Insignia de ORIENTACIÓN del doblez. En una sección REDONDA no hay ninguna
 *  —`Iz = Iy`, ver `orientations()`— y `W`/`T` ahí serían una letra inventada,
 *  así que se pinta `Ø` y el título dice por qué. */
export const oriTag = (o: Orientation, redonda = false): string => (redonda
  ? `<span class="ori R" title="${esc(T('orR'))}">Ø</span>`
  : `<span class="ori ${o}" title="${T(('or' + o) as I18nKey)}">${o}</span>`);
export const sgn = (v: number, n: number): string => (v > 0 ? '+' : '') + fx(v, n);

/* El ángulo se enseña TAL CUAL lo guarda el modelo. Hubo una temporada en que
   la interfaz lo volteaba (angOut/angIn), pero eso dejaba la pantalla diciendo
   una cosa y el archivo otra. Lo que se voltea ahora es el SENTIDO DE GIRO, y
   vive en el motor: `ANG_DIR`, en engine/kinematics.ts. Los mismos números
   doblan al otro lado y en pantalla se ven como están en los datos. */
/** Insignia de PROCEDENCIA de una pieza. `src` viaja en el JSON desde siempre
 *  ('sim' cuando la inventó el simulador, 'verify' cuando es la verificación
 *  posterior a compensar) pero no se enseñaba en ninguna parte, así que una
 *  pieza inventada y una medida se veían igual — y con eso se puede compensar
 *  contra números que no existen. Un archivo anterior puede no traer nada:
 *  eso es 'S/D', no 'medida'. */
export const srcTag = (src: string | undefined): string => {
  const k = src === 'sim' ? ['sim', 'srcSim', 'srcSimTip']
    : src === 'verify' ? ['sim', 'srcVerify', 'srcVerifyTip']
    : src ? ['meas', 'srcMeas', 'srcMeasTip']
    : ['unk', 'srcUnk', 'srcUnkTip'];
  return `<span class="srcbadge ${k[0]}" title="${T(k[2] as I18nKey)}">${T(k[1] as I18nKey)}</span>`;
};
