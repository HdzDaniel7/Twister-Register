/* ----------------------------------------------------------------- estado --
   Todo el estado vive en ST. Nada de localStorage / sessionStorage.

   `variants` es la lista de modelos comparables; `active` la que se edita,
   `ref` la referencia contra la que se ancla y se mide, y `model` es SOLO una
   caché del modelo efectivo (base + deltas) de la activa: todo el código que
   dibuja y mide sigue leyendo de ahí. Después de tocar una variante hay que
   llamar syncModel() o la caché miente.                                     */
import * as E from './engine.ts';
import type {
  AnchorMode, Bend, Comp, Dataset, DatumMode, Frame, Mark, Model, PathSample, Pedestal, Pin, Place, Proc,
  Lims, Mat, Restraint, State, BowItem, Deviations, Tweak, Variant, Springback, AngleSummary, Plan, MeasReport, Board,
} from './types.ts';
import { Matrix4 } from 'three';
import type { Vector3 } from 'three';
import type { Settled } from './engine/load.ts';
import { shopShow, SHOP_AXIS_LABEL } from './i18n/axes.ts';

export const LAYER_DEF = [
  ['nom', 'lNom', '#3FA9F5'], ['var', 'lVar', '#8CD65A'], ['diff', 'lDiff', '#E15FA0'],
  ['meas', 'lMeas', '#F0A02E'], ['pred', 'lPred', '#3FD68C'], ['dev', 'lDev', '#FF4D5E'],
  ['marks', 'lMarks', '#57C8D6'],
  ['pts', 'lPts', '#D8DFE9'], ['lbl', 'lLbl', '#7E8A9C'],
  ['grid', 'lGrid', '#232C3A'], ['fix', 'lFix', '#3A4658'],
  ['pins', 'lPins', '#57C8D6'], ['held', 'lHeld', '#F5A9E0'],
  ['bow', 'lBow', '#FFB347'], ['datums', 'lDatums', '#FFCC00'],
];
/* Paleta de modelos. El primero es el azul nominal: la referencia arranca ahí. */
export const VAR_COLORS = ['#3FA9F5', '#3FD68C', '#F0A02E', '#A98BF5',
                           '#E15FA0', '#57C8D6', '#8CD65A', '#FF8A65'];
export const DS_COLORS = ['#F0A02E', '#E15FA0', '#8CD65A', '#A98BF5', '#57C8D6'];
export const MARK_COLORS = ['#57C8D6', '#FFD166', '#C792EA', '#7FD8C4', '#FF8A65'];

/* `held` nace apagada porque sin amarre no dibuja nada; se enciende sola al
   encender el amarre, igual que la capa del fixture al sembrar pedestales. */
/* `bow` = la sombra RECTA de los modelos pandeados: un modelo con lote ES la
   pandeada, y su recta solo se ve si se pide. */
const OFF_BY_DEFAULT = ['fix', 'pred', 'pins', 'held', 'bow'];

export const ST: State = {
  variants: [], active: null, ref: null, anchor: 'pivot', datums: [],
  model: null, command: [], datasets: [], dsActive: null, sel: -1,
  comp: { ...E.COMP_DEFAULT }, proc: { ...E.PROC_DEFAULT },
  lims: { ...E.LIMS_DEFAULT },
  pins: [],
  restraint: { ...E.RESTRAINT_DEFAULT },
  load: { ...E.LOAD_DEFAULT },
  mat: { ...E.MAT_DEFAULT },
  held: null,
  mach: { ...E.MACHINE_DEFAULT, cols: [...E.MACHINE_DEFAULT.cols] },
  layers: Object.fromEntries(LAYER_DEF.map(([k, , c]) =>
    [k, { on: !OFF_BY_DEFAULT.includes(k), color: c }])) as State['layers'],
  view: { exag: 25, cmode: 'dev', cmp: 'design' },
  datum: 'pivot', mode: 'model', tab: 'model', drawer: null, solo: false, phone: false, pred: null,
  /* lo escribe history.ts; ver por qué en types/state.ts */
  hist: { undo: 0, redo: 0 },
  /* 'system' | 'light' | 'dark'. Sin localStorage: viaja en el JSON. */
  theme: 'system',
  ptStyle: E.ptStyleDefault(),
  /* colocación: dónde y en qué ángulo se para la pieza. Solo presentación. */
  place: { ...E.PLACE_DEFAULT },
  /* en qué marco se teclean la colocación, las cotas y los puntos de medición:
     el taller ('world') o la base girada por la colocación ('base') */
  marksFrame: 'world',
  ptsFrame: 'world',
  placeFrame: 'world',
  /* puntos de referencia sueltos: cotas contra el fixture o un datum */
  marks: [],
  /* los pedestales sobre los que se apoya la barra. Ver engine/fixture.ts */
  fixture: [],
  /* ajuste manual sobre lo que calcula el lazo, por doblez */
  tweak: [],
  /* el PLANO: internos del CAD y nombres de los dobleces, uno por documento */
  plan: { names: [], nominal: [] },
  bow: E.bowStateDefault(),
  ext: E.normExtras(null, 0),
};

let varSeq = 1, dsSeq = 0, markSeq = 0, pedSeq = 0, pinSeq = 0;

/* -------------------------------------------------------------- variantes */
export const V = () => ST.variants.find(v => v.id === ST.active) || ST.variants[0];
export const REF = () => ST.variants.find(v => v.id === ST.ref) || ST.variants[0];
/** La referencia SIN amarre: el modelo tal cual, libre en el espacio.
 *
 *  Existe aparte de `refModel()` porque hace falta un suelo sin recursión: la
 *  forma sujeta depende de dónde esté colocada la pieza, la colocación depende
 *  del anclaje, y el anclaje se mide CONTRA la referencia. Si la referencia
 *  sujeta se anclara contra sí misma sujeta, el cálculo se mordería la cola.
 *
 *  La regla que rompe el lazo, y es física: **el fixture se monta contra el
 *  nominal**. Los pines están atornillados a la mesa y la pieza se coloca
 *  respecto de la referencia LIBRE; lo que el amarre cambia es la forma que la
 *  pieza toma ahí, no dónde se decide que va. */
export const refModelFree = (bowOn: boolean = ST.bow.on): Model => physModel(REF(), bowOn);

/** La pieza FÍSICA de una variante: su modelo efectivo y, si en Modelos se le
 *  eligió un lote de pandeo («Material») y el pandeo está activo, ese pandeo
 *  como dato TRANSITORIO (`_bow`, ver modelBow() en kinematics.ts). Es lo que
 *  ESA variante es en la escena: se coloca, se sujeta, se carga, se dibuja y se
 *  mide en cotas, cercanía y puntos como pandeada; las rectas, como rectas.
 *  Vale también para la referencia (`refModelFree`). La medición contra el CAD
 *  (`boardModel`, `designOf`, `nominalModel`) y el tablero no la ven. */
export function physModel(v: Variant, bowOn: boolean = ST.bow.on): Model {
  const m = E.effectiveModel(v);
  /* `bowOn` deja preguntar «¿y con el pandeo apagado (o encendido)?» sin tocar
     ST: lo usa `formUnder()` para comparar dos condiciones */
  const items = v ? E.bowItemsOf(E.bowProfileOf(bowOn === ST.bow.on ? ST.bow : { ...ST.bow, on: bowOn }, v.id)) : null;
  return items ? { ...m, _bow: items } : m;
}
/** La pieza física de la ACTIVA: `ST.model` (el tablero) con su pandeo. */
export const physActive = (): Model => (ST.model && V() ? physModel(V()) : ST.model!);

/** ¿La pieza que se dibuja y se mide es distinta de la que dice la tabla?
 *
 *  Lo es en cuanto ALGUNO de los dos interruptores esté puesto: los pines la
 *  sujetan, la carga la cuelga, y cualquiera de las dos cosas por separado ya
 *  cambia la forma. Existe como una sola función porque media docena de sitios
 *  —la escena, el estado, el reporte, las tarjetas— tienen que estar de acuerdo
 *  en esto, y con la condición escrita seis veces solo hace falta olvidarse una
 *  para que la pantalla enseñe una pieza y la tabla mida otra. */
export const heldOn = (): boolean => ST.restraint.on || ST.load.on;

/** ¿Se está midiendo contra la barra SUJETA?
 *
 *  Son dos condiciones y hacen falta las dos: que exista una forma sujeta —algún
 *  interruptor puesto— y que se haya elegido medir contra ella. Vive aquí y no
 *  repartida por los paneles porque es la pregunta que el taller hace con un
 *  solo clic y espera que conteste TODA la pantalla: las dos tablas, las cotas,
 *  el sembrado y los colores del 3D. Escrita seis veces, basta con olvidarse una
 *  para que media pantalla mida una pieza y la otra mida otra, que es
 *  exactamente lo que se reportó. */
export const refHeldOn = (): boolean => heldOn() && !!ST.restraint.refHeld;

/** La referencia con la que se compara todo: la libre, o la que de verdad
 *  queda sujeta por los pines si se ha elegido así en la pestaña Amarre. */
export const refModel = (): Model => (
  refHeldOn()
    ? heldFor('ref', refModelFree(), refModelFree()).model
    : refModelFree()
);

/** Refresca la caché tras cualquier edición de la variante activa. */
export function syncModel(): Model {
  const v = V();
  E.syncDeltas(v);
  ST.model = E.effectiveModel(v);
  syncPlan(ST.model.bends.length);
  trackPivot(!loadingDoc);
  return ST.model;
}

/* La posición ABSOLUTA del pivote en el taller se conserva al editar el diseño:
   `pivotWorld() = d + p` (p = el PI del pivote en el diseño, d = x/y/z de la
   colocación), así que si p se mueve —un avance o un ángulo anterior— se corrige
   d por la diferencia. No se hace al cargar un documento ni al deshacer (manda
   el `place` del archivo) ni al cambiar de pivote (lo resuelve `repivot()`):
   en esos casos solo se vuelve a anotar dónde está p. */
let pivotTrack: { k: number; p: Vector3 } | null = null;
let loadingDoc = false;
export function trackPivot(adjust = false): void {
  if (!ST.variants.length) return;
  const p = E.pivotBase(pivotPoint()), k = ST.place.pivot | 0;   // p' = ZERO_ROT·p
  if (adjust && pivotTrack && pivotTrack.k === k) {
    const t = pivotTrack.p;
    if (t.x !== p.x) ST.place.x += t.x - p.x;
    if (t.y !== p.y) ST.place.y += t.y - p.y;
    if (t.z !== p.z) ST.place.z += t.z - p.z;
  }
  pivotTrack = { k, p };
}
/** Una variante SIN sus Δ, como modelo: la pieza de DISEÑO. Es contra lo que
 *  se mide, sea cual sea el método. El modelo efectivo (base + Δ) es el
 *  TABLERO —lo que se manda a la máquina— y lleva puesta la compensación:
 *  medir contra él hace que una pieza que salió igual al diseño se lea como
 *  desviada y se vuelva a pedir la compensación que ya tiene (auditoría
 *  2026-11-12, PROC-01). Sin Δ, las dos son la misma pieza. */
export function baseModelOf(v: Variant): Model {
  return E.effectiveModel({ ...v, deltas: v.base.bends.map(() => E.zeroDelta()), tailDelta: 0 });
}
/** El NOMINAL de la variante activa: su base, sin compensaciones. */
export const nominalModel = (): Model => baseModelOf(V());

/** El siguiente id de modelo, y que no sea el de ninguno de los que ya hay.
 *
 *  El contador solo no bastaba, y no es teórico: `loadModel()` lo ponía en el
 *  NÚMERO de variantes del documento —que no es el mayor de sus ids— y
 *  «Demo»/«Nuevo» lo bajaban a 1. Un documento con v2 y v3 —justo lo que queda
 *  al borrar el modelo que no es la referencia y duplicar otro— dejaba el
 *  contador en 2 y la copia siguiente nacía «v3»: DOS tarjetas con el mismo id.
 *  Desde ahí `ST.ref` apuntaba a las dos a la vez —las dos con la chapa de
 *  REFERENCIA y ninguna con el botón de fijarla, o sea no había forma de volver
 *  a elegir cuál era— y borrar una borraba las dos, que filtran por id.
 *
 *  La comprobación se queda aquí además de arreglar el contador porque el id
 *  ÚNICO es la invariante, y así no depende de que todo el que mueva `varSeq`
 *  se acuerde de por qué. */
export function newVid(): string {
  varSeq += 1;
  while (ST.variants.some(v => v.id === `v${varSeq}`)) varSeq += 1;
  return `v${varSeq}`;
}
/** El contador que dejan unas variantes recién puestas: el MAYOR de sus ids.
 *  Un id que no siga el patrón `v<n>` —un archivo tocado a mano— no cuenta:
 *  de eso ya se defiende `newVid()`. */
function seqOf(list: Variant[]): number {
  return list.reduce((a, v) => Math.max(a, +((/^v(\d+)$/.exec(v.id) || [])[1] || 0)), 1);
}

/** Reemplaza el espacio de trabajo entero por un modelo (o un juego de
 *  variantes venido de un archivo). */
export function loadModel(
  model: Model, variants?: Variant[] | null,
  ref?: string | null, anchor?: AnchorMode | null,
): void {
  loadingDoc = true;
  if (variants && variants.length) {
    ST.variants = variants;
  } else {
    ST.variants = [E.newVariant(model, model.name, VAR_COLORS[0], 'v1')];
  }
  /* De los ids que HAY, no de cuántos son: ver newVid(). */
  varSeq = seqOf(ST.variants);
  const ids = ST.variants.map(v => v.id);
  ST.active = ids[0];
  ST.ref = ids.includes(ref as string) ? (ref as string) : ids[0];
  /* 'start'/'end' de archivos viejos: el punto de coincidencia en P0 o en PE.
     El PE se fija más abajo, cuando ya hay modelo del que contar los PI. */
  const na = E.normAnchor(anchor);
  ST.anchor = na.mode;
  ST.datasets = []; ST.dsActive = null; ST.pred = null; ST.sel = -1;
  dsSeq = 0; markSeq = 0; pedSeq = 0; pinSeq = 0;
  ST.marks = [];
  /* el fixture es de la PIEZA: cargar otra deja los pedestales de la anterior
     apuntando a una barra que ya no está encima */
  ST.fixture = [];
  /* los puntos de coincidencia también: se definen por doblez y fracción
     de ESTA pieza */
  ST.datums = [];
  /* estudio, hojas, extremos y marcas son de la pieza; los materiales propios
     y las barras de almacén son del taller y se conservan */
  ST.ext = { ...E.normExtras(null, 0), mats: ST.ext.mats, stock: ST.ext.stock };
  ST.place = { ...E.PLACE_DEFAULT };
  ST.marksFrame = 'world'; ST.ptsFrame = 'world'; ST.placeFrame = 'world';
  /* el plano es del DOCUMENTO: otra pieza, otro dibujo. Quien abre un archivo
     pone el suyo después (ver applyDoc() en app/history.ts) */
  ST.plan = { names: [], nominal: [] };
  syncModel();
  if (na.end) ST.place.pivot = E.fk(refModelFree()).pis.length - 1;
  ST.command = ST.model!.bends.map(b => E.bendFrom(b));
  zeroTweak();
  loadingDoc = false;
  trackPivot();
}

/* ------------------------------------------------------------- colocación */
/** El PUNTO DE COINCIDENCIA: el índice del PI (de la referencia) elegido como
 *  pivote. No es solo de dónde gira la colocación: es el punto que se fija
 *  común a TODOS los modelos, las piezas medidas, la vista y los informes —
 *  donde se sujeta la pieza—. Ver `anchorTransform()`. */
export const pivotK = (): number => ST.place.pivot | 0;

/** Punto sobre el que pivota la colocación: un PI del modelo de referencia.
 *
 *  De la referencia LIBRE, siempre, y no de la que se haya elegido para
 *  comparar. Dos motivos, y el segundo es el que manda:
 *
 *  · la colocación es dónde se pone la pieza en la mesa, no con qué se compara;
 *  · y si el pivote saliera de la referencia SUJETA, calcular esa forma pediría
 *    la colocación —para saber dónde están los pines— que pediría el pivote, que
 *    pediría la forma sujeta. El cálculo se muerde la cola, y el navegador lo
 *    dice con un desbordamiento de pila. Pasó, y por eso está escrito aquí. */
export function pivotPoint(): Vector3 {
  const P = E.fk(refModelFree()).pis;
  return P[E.clamp(ST.place.pivot | 0, 0, P.length - 1)];
}
/** Matriz que acomoda TODA la escena. Sin tocar nada es ZERO_ROT (el cero:
 *  ancho horizontal, espesor arriba). */
export const placeMatrix = (): Matrix4 => E.placeTransform(ST.place, pivotPoint());

/** Dónde está el punto de pivote en el TALLER (desde el 0 global): el pivote
 *  del diseño llevado por la colocación. Es lo que enseñan los campos X/Y/Z. */
export const pivotWorld = (): Vector3 => pivotPoint().clone().applyMatrix4(placeMatrix());

/** Pone la coordenada ABSOLUTA `k` del pivote: `place.k` guarda el
 *  desplazamiento desde donde cae el pivote en el diseño. */
export function setPlaceAbs(k: 'x' | 'y' | 'z', v: number): void {
  ST.place[k] = v - E.pivotBase(pivotPoint())[k];
}

/* ------------------------------------------------------ la base girada --
   Como la base de usuario de un robot: el MISMO 0 del taller, con los ejes
   girados por los ángulos de la colocación. Una coordenada `b` tecleada en la
   base está en el taller en `R·b`, R = placeRot(ST.place). Con los ángulos en
   cero es el taller tal cual. Única fórmula: `frameMatrix()`. */

/** De un marco al taller: la identidad en 'world', el giro de la colocación en 'base'. */
export const frameMatrix = (fr: Frame): Matrix4 =>
  fr === 'base' ? E.placeRot(ST.place) : new Matrix4();

/** El pivote como se TECLEA: en el taller o en la base girada, según `placeFrame`. */
export const pivotShown = (): Vector3 =>
  pivotWorld().applyMatrix4(frameMatrix(ST.placeFrame).invert());

/** Pone el pivote en `t` (taller), corrigiendo solo el desplazamiento. */
function putPivotWorld(t: Vector3): void {
  const p = E.pivotBase(pivotPoint());
  ST.place.x = +(t.x - p.x).toFixed(9);
  ST.place.y = +(t.y - p.y).toFixed(9);
  ST.place.z = +(t.z - p.z).toFixed(9);
}

/** Coordenada `k` del pivote tecleada en el marco de la colocación. En la base
 *  girada mueve la pieza a lo largo del eje girado. */
export function setPlaceIn(k: 'x' | 'y' | 'z', v: number): void {
  if (ST.placeFrame !== 'base') { setPlaceAbs(k, v); return; }
  const b = pivotShown();
  b[k] = v;
  putPivotWorld(b.applyMatrix4(frameMatrix('base')));
}

/** Un ángulo de la colocación. En el taller la pieza gira en su sitio (el
 *  pivote no se mueve). En la base girada lo que gira es la BASE, alrededor del
 *  0: la pieza conserva su X/Y/Z de base y va con ella, como las cotas y los
 *  puntos tecleados en la base. */
export function setPlaceAngle(k: 'rx' | 'ry' | 'rz', v: number): void {
  if (ST.placeFrame !== 'base') { ST.place[k] = v; return; }
  const b = pivotShown();
  ST.place[k] = v;
  putPivotWorld(b.applyMatrix4(frameMatrix('base')));
}

/** Cambia el pivote SIN mover la pieza: la matriz de colocación queda igual.
 *  Sin giro basta con conservar x/y/z; con giro el desplazamiento se recalcula
 *  como d = W·p' − p'. */
export function repivot(i: number): void {
  const W = placeMatrix();
  const n = E.fk(refModelFree()).pis.length;
  ST.place.pivot = Math.min(Math.max(i | 0, 0), n - 1);
  const q = ST.place;
  if (!(q.rx || q.ry || q.rz)) { trackPivot(); return; }
  const p = E.pivotBase(pivotPoint());   // p' = ZERO_ROT·p
  const wp = pivotPoint().clone().applyMatrix4(W);
  q.x = +(wp.x - p.x).toFixed(9);
  q.y = +(wp.y - p.y).toFixed(9);
  q.z = +(wp.z - p.z).toFixed(9);
  trackPivot();
}

/** «En el taller (desde el 0): P0 (X a, Y b, Z c) · PE (…)» — solo lectura, con
 *  los rótulos y el signo del taller, siempre en orden X, Y, Z. */
export function plAtText(): string {
  const P = shownPis();
  const ORDER = [0, 1, 2].sort((a, b) => SHOP_AXIS_LABEL[a].localeCompare(SHOP_AXIS_LABEL[b]));   // X, Y, Z
  const f = (v: Vector3): string => `(${ORDER.map(i =>
    `${SHOP_AXIS_LABEL[i]} ${shopShow(i, [v.x, v.y, v.z][i]).toFixed(1)}`).join(', ')})`;
  if (!P.length) return '';
  return `P0 ${f(P[0])} · PE ${f(P[P.length - 1])}`;
}

/* ------------------------------------------- puntos de referencia (marks) */
export function addMark(x = 0, y = 0, z = 0, name?: string): Mark {
  markSeq += 1;
  const m: Mark = {
    id: `mk${markSeq}`,
    name: name || `P${ST.marks.length + 1}`,
    color: ST.ptStyle.ref.color,
    visible: true, x: +x || 0, y: +y || 0, z: +z || 0,
  };
  ST.marks.push(m);
  return m;
}
export function setMarks(list: Partial<Mark>[] | null | undefined): Mark[] {
  ST.marks = [];
  markSeq = 0;
  for (const m of list || []) {
    const n = addMark(m.x, m.y, m.z, m.name);
    if (m.color) n.color = m.color;
    n.visible = m.visible !== false;
  }
  return ST.marks;
}

/* ------------------------------------------------ el fixture (pedestales) */
/** La trayectoria del eje neutro COLOCADA donde de verdad está la pieza.
 *
 *  Es lo que come todo el motor del fixture. Vive aquí y no en la escena
 *  porque el panel la necesita igual que las capas, y calcularla dos veces con
 *  matrices distintas es la forma más fácil de que la tabla y el dibujo digan
 *  cosas diferentes.
 *
 *  Las DOS matrices, en el mismo orden que la escena: la barra que se ve en
 *  pantalla se dibuja bajo `root` —que lleva la colocación— y además con la
 *  transformación de anclaje de su variante. Con solo la colocación, cambiar de
 *  anclaje movía la barra y dejaba los pedestales donde estaban, que es
 *  exactamente el error que un fixture no puede tener. */
/** La matriz que lleva la pieza a donde de verdad está: el anclaje contra la
 *  referencia LIBRE, y encima la colocación.
 *
 *  Contra la referencia libre, y esto NO es un detalle: la referencia sujeta
 *  depende del fixture, así que anclar contra ella cerraba un lazo —mover un
 *  pedestal cambiaba la referencia sujeta, la referencia cambiaba el anclaje, y
 *  el anclaje movía la barra ENTERA y con ella todas las lecturas del fixture—.
 *  Se veía como que tocar la altura de un pedestal recorría la pieza. La regla
 *  que rompe el lazo está escrita arriba, en `refModelFree()`, y es física: el
 *  fixture se monta contra el nominal. Lo que el amarre cambia es la forma que
 *  la pieza toma en la mesa, no dónde se decide que va.
 *
 *  Una sola matriz para la tabla, la escena y el solver. Las tres tienen que
 *  colocar la pieza en el mismo sitio o no están hablando de la misma pieza. */
const placeAt = (): Matrix4 =>
  placeMatrix().multiply(E.anchorTransform(physActive(), refModelFree(), ST.anchor, pivotK(), ST.datums));

/* La trayectoria de una forma, guardada por su contenido. En una misma
   reconstrucción la misma barra la piden la pieza, las capas, los pedestales,
   los pines y la cercanía; y entre una reconstrucción y la siguiente casi todas
   siguen igual. Lo que devuelve es COMPARTIDO: se lee, no se modifica. */
type PathResult = ReturnType<typeof E.buildPath>;
const pathMemo = new Map<string, PathResult>();
const PATH_KEEP = 32;
export function pathOf(m: Model): PathResult {
  const key = JSON.stringify([m.bends, m.tail, m.section, (m as { _bow?: unknown })._bow ?? null]);
  let r = pathMemo.get(key);
  if (r) pathMemo.delete(key);                       // vuelve a ser la más reciente
  else {
    r = E.buildPath(m);
    if (pathMemo.size >= PATH_KEEP) pathMemo.delete(pathMemo.keys().next().value!);
  }
  pathMemo.set(key, r);
  return r;
}

export function placedPath(): PathSample[] {
  return E.placePath(placeAt(), pathOf(physActive()).samples);
}

/** La trayectoria de la pieza CONTRA LA QUE SE MIDE, colocada.
 *
 *  `placedPath()` da la LIBRE, y eso es lo que tiene que comer el solver: los
 *  contactos candidatos se congelan con la pieza sin sujetar, porque un contacto
 *  que dependiera de la respuesta haría que el problema se mordiese la cola. Pero
 *  la TABLA no está resolviendo nada: está contestando «¿qué está haciendo este
 *  pedestal ahora mismo?», y con el amarre puesto la barra que tiene encima es la
 *  sujeta. Medir la tabla contra la libre mientras el 3D dibuja la sujeta era
 *  describir una barra que no está en pantalla.
 *
 *  Cuál de las dos es «la que se mide» no se decide aquí: lo decide el
 *  interruptor de la pestaña Amarre, y se lee en un solo sitio, `shownModel()`.
 *
 *  La matriz es la MISMA que la de `placedPath()`: lo único que cambia es qué
 *  forma se coloca con ella. */
export function shownPath(): PathSample[] {
  return E.placePath(placeAt().premultiply(shownRigid()), pathOf(shownModel()).samples);
}

/** El ASENTAMIENTO de una forma cargada, en el marco de la escena: la matriz
 *  que va entre la colocación y el anclaje (`placeMatrix · esto · anclaje`).
 *
 *  `settle()` lo da en coordenadas del taller, DESPUÉS de la colocación, porque
 *  ahí es donde están las cunas; la escena cuelga la pieza de un nodo que ya
 *  lleva la colocación, así que hay que pasarlo a este lado: `P⁻¹·R·P`. Con
 *  mordaza `R` es la identidad y se devuelve la identidad tal cual, sin pasar
 *  por la cuenta —que dejaría ruido de coma flotante en una pieza que no se
 *  movió—. Ver «MORDAZA O LIBRE» en engine/load.ts. */
export function settleLocal(r: Settled): Matrix4 {
  const R = E.rigidMatrix(r);
  if (R.equals(new Matrix4())) return R;
  const P = placeMatrix();
  return P.clone().invert().multiply(R).multiply(P);
}

/** El asentamiento de la pieza CONTRA LA QUE SE MIDE, en coordenadas del
 *  taller: identidad salvo con la sujeta en pantalla y la carga en «libre». Lo
 *  comparten la tabla, las cotas y el indicador de ejes, para que midan la
 *  pieza donde el 3D la dibuja. */
const shownRigid = (): Matrix4 => (refHeldOn() && ST.load.on && ST.load.hold === 'free'
  ? E.rigidMatrix(heldResult()) : new Matrix4());

/** Los PI de esa misma pieza, anclados pero SIN colocar.
 *
 *  Es el marco en el que trabajan las cotas: la colocación la lleva el nodo
 *  `root` de la escena, así que lo que se compara contra ella tiene que quedarse
 *  a este lado de la matriz. Existe para que la tabla de cotas y la capa que las
 *  dibuja no calculen cada una la suya, que es como se llega a que la cifra
 *  escrita y la línea pintada no coincidan.
 *
 *  Se ancla con la matriz del modelo LIBRE, igual que `placeAt()` y por lo
 *  mismo: la forma sujeta cambia de sitio lo que el fixture le hace a la barra,
 *  no dónde se decide que la barra va. */
export const anchoredShownPis = (): Vector3[] =>
  E.applyMat(E.anchorTransform(physActive(), refModelFree(), ST.anchor, pivotK(), ST.datums)
               .premultiply(refHeldOn() ? settleLocal(heldResult()) : new Matrix4()),
             E.fk(shownModel()).pis);

/** Y los mismos ya puestos en la mesa, en coordenadas del taller: es lo que hay
 *  que mirar para que un pedestal o un pin nazcan debajo de la barra de verdad. */
export const shownPis = (): Vector3[] =>
  E.applyMat(placeMatrix(), anchoredShownPis());

/** Los PI contra los que se miden las cotas, en el marco de las cotas: el
 *  taller o la base girada. */
export const marksPis = (): Vector3[] =>
  ST.marksFrame === 'world' ? shownPis() : E.applyMat(frameMatrix('base').invert(), shownPis());

/** Los tres ejes de la sección DE LA PIEZA QUE SE VE, en coordenadas del
 *  taller: del doblez seleccionado si hay uno, y del amarre si no.
 *
 *  Es lo que pinta el indicador de la esquina, y lleva las DOS matrices que
 *  lleva la pieza dibujada —el anclaje de la variante y la colocación—, igual
 *  que `anchoredShownPis()` y por lo mismo. Hasta el 2026-09-21 el indicador
 *  llevaba solo la colocación, así que con el anclaje por el extremo LIBRE se
 *  quedaba girado respecto de la barra que estaba enseñando: 6.000° en un caso
 *  de un doblez movido 6°, porque ese anclaje gira la pieza entera.
 *
 *  Y del doblez SELECCIONADO, que es la otra mitad del arreglo: el marco del
 *  origen no describe una barra doblada. Ver `stationBasis()`.
 *
 *  `ST.sel` es el índice del doblez y `frames[0]` es el amarre, así que el
 *  marco del doblez `i` es `frames[i + 1]` —el de SALIR de él, que es el de la
 *  recta que se ve a continuación— y con nada seleccionado sale `frames[0]`. */
export const shownBasis = (): [Vector3, Vector3, Vector3] => {
  const F = E.fk(shownModel()).frames;
  return E.stationBasis(
    placeMatrix().multiply(E.anchorTransform(physActive(), refModelFree(), ST.anchor, pivotK(), ST.datums))
      .premultiply(shownRigid()),
    F[E.clamp(ST.sel + 1, 0, F.length - 1)]);
};

export function addPedestal(p: Partial<Pedestal> = {}): Pedestal {
  pedSeq += 1;
  const d: Pedestal = {
    id: `pd${pedSeq}`,
    name: p.name || `Ped ${ST.fixture.length + 1}`,
    visible: p.visible !== false,
    x: +p.x! || 0, y: +p.y! || 0, h: +p.h! || 0,
    tilt: +p.tilt! || 0, yaw: +p.yaw! || 0, pad: +p.pad! || E.PED_DEFAULT.pad,
  };
  ST.fixture.push(d);
  return d;
}
/** Pone la lista de pedestales, y APUNTA UNA VEZ la cuna que venga sin rumbo.
 *
 *  El rumbo (`yaw`) es un dato del fixture desde `barcomp/2.5`. Un archivo
 *  anterior no lo trae, y antes de que existiera la cuna se apuntaba sola a la
 *  barra en cada repintado: dejarla a cero enseñaría todas las cunas mirando a
 *  +x y la mitad del fixture dejaría de apoyar, o sea un archivo que se abre
 *  distinto de como se guardó. Se apunta una vez contra la pieza que hay y a
 *  partir de ahí se queda quieta, que es justo lo que se estaba pidiendo.
 *
 *  Aquí y no en `fromDoc()` porque esto necesita una pieza COLOCADA contra la
 *  que apuntar —`shownPath()`— y el motor no la tiene. `applyDoc()` ya ha
 *  puesto el modelo, la colocación y el amarre cuando llama. */
export function setPedestals(
  list: (Partial<Pedestal> & { yaw?: number })[] | null | undefined,
): Pedestal[] {
  ST.fixture = [];
  pedSeq = 0;
  const sinRumbo: number[] = [];
  for (const p of list || []) {
    if (p.yaw === undefined) sinRumbo.push(ST.fixture.length);
    addPedestal(p);
  }
  if (sinRumbo.length && ST.model) {
    const path = shownPath();
    for (const i of sinRumbo) {
      const f = E.pedestalFit(path, ST.model.section, ST.fixture[i]);
      if (f) ST.fixture[i].yaw = +f.head.toFixed(2);
    }
  }
  return ST.fixture;
}
/** Siembra un fixture de partida bajo la pieza actual y TIRA el que hubiera.
 *
 *  Reemplaza en vez de añadir a propósito: sembrar encima de un fixture ya
 *  puesto deja catorce pedestales solapados y ninguna forma evidente de
 *  distinguir los nuevos de los viejos. */
export function seedFixture(n?: number): Pedestal[] {
  if (!ST.model) return ST.fixture;
  /* Bajo la barra QUE HAY, no bajo la libre: un pedestal se siembra para tocar
     la pieza que está encima de la mesa, y sembrarlo bajo una forma que no está
     ahí lo hace nacer con el hueco puesto — catorce alturas que alguien tiene
     que corregir a mano. Cuál es «la que hay» lo decide el mismo interruptor que
     manda en las tablas. Ver `shownModel()`. */
  return setPedestals(E.seedPedestals(shownPath(), ST.model.section, n));
}

/* --------------------------------------------------------- pines laterales */
export function addPin(p: Partial<Pin> = {}): Pin {
  pinSeq += 1;
  const d: Pin = {
    id: `pn${pinSeq}`,
    name: p.name || `Pin ${ST.pins.length + 1}`,
    visible: p.visible !== false,
    hold: p.hold !== false,
    x: +p.x! || 0, y: +p.y! || 0,
    h: +p.h! || E.PIN_DEFAULT.h, dia: +p.dia! || E.PIN_DEFAULT.dia,
    /* La altura de la base va sin valor de respaldo, al revés que el largo: un
       pin sin altura escrita está apoyado en la mesa, que es lo normal. */
    tilt: +p.tilt! || 0, yaw: +p.yaw! || 0, z: +p.z! || 0,
    side: p.side! > 0 ? 1 : p.side! < 0 ? -1 : 0,
  };
  ST.pins.push(d);
  return d;
}
export function setPins(list: Partial<Pin>[] | null | undefined): Pin[] {
  ST.pins = [];
  pinSeq = 0;
  for (const p of list || []) addPin(p);
  return ST.pins;
}
/** Siembra unos pines de partida y TIRA los que hubiera, igual que
 *  `seedFixture()` y por el mismo motivo. */
export function seedPinsFor(n?: number): Pin[] {
  if (!ST.model) return ST.pins;
  /* Contra la barra que hay, igual que el fixture y por lo mismo. Hay aquí una
     vuelta que conviene dejar escrita: los pines que se tiran son los que
     sostenían esa forma, así que la de después del sembrado no es exactamente la
     de antes y los nuevos pueden nacer con unas décimas de hueco. No se esconde
     —la columna del hueco lo dice fila a fila— y se cierra sola al repetir;
     sembrar contra la libre, en cambio, nace equivocado a propósito siempre que
     lo que hay encima esté deformado. */
  return setPins(E.seedPins(shownPath(), ST.model.section, n));
}

/* ------------------------------------- varios puntos de coincidencia (3-2-1) */
/** El primer id `dt<n>` libre. Se busca entre los que hay y no con un contador
 *  suelto, por lo mismo que `newVid()`: deshacer, abrir un archivo o cargar otra
 *  pieza reponen la lista entera sin pasar por aquí, y un contador que no se
 *  entera de eso acaba dando dos puntos con el mismo id. */
function nextDatumId(): { id: string; name: string } {
  let n = 1;
  while (ST.datums.some(d => d.id === `dt${n}`)) n += 1;
  let k = n;
  while (ST.datums.some(d => d.name === `D${k}`)) k += 1;
  return { id: `dt${n}`, name: `D${k}` };
}

/** Añade un punto de coincidencia. Lo que falte sale de `DATUM_DEFAULT`. */
export function addDatum(p: Partial<E.Datum> = {}): E.Datum {
  const { id, name } = nextDatumId();
  const d = E.normDatum({ ...E.DATUM_DEFAULT, ...p, id, name: p.name || name }, id, name);
  ST.datums.push(d);
  return d;
}

/** Cuántos índices admite cada tipo de punto en la referencia: PI, doblez o
 *  recta (los dobleces más la cola). */
export function datumRange(at: E.DatumAt): number {
  const ref = refModelFree();
  if (at === 'pi') return E.fk(ref).pis.length;
  return at === 'arc' ? ref.bends.length : ref.bends.length + 1;
}

/** Cambia UN campo de un punto, con la lista blanca de `DATUM_DEFAULT` más el
 *  nombre, y lo vuelve a sanear entero con `normDatum()` al final: un valor
 *  fuera de rango se recorta aquí y no viaja al motor. El índice se topa contra
 *  la REFERENCIA, que es contra la que se define el punto. */
export function setDatum(id: string, key: string, value: unknown): boolean {
  const d = ST.datums.find(x => x.id === id);
  if (!d || !(key === 'name' || key in E.DATUM_DEFAULT)) return false;
  const o = { ...d } as Record<string, unknown>;
  o[key] = key === 'ax' && Array.isArray(value) ? [...value] : value;
  const n = E.normDatum(o as Partial<E.Datum>, d.id, d.name);
  const top = datumRange(n.at) - 1;
  if (n.i > top) n.i = Math.max(0, top);
  Object.assign(d, n);
  return true;
}

export function removeDatum(id: string): void {
  ST.datums = ST.datums.filter(d => d.id !== id);
}

/** Tira lo que hubiera y siembra un 3-2-1 sobre la referencia. */
export function seedDatums321(): E.Datum[] {
  ST.datums = [];
  if (!ST.model) return ST.datums;
  for (const p of E.seed321(refModelFree())) addDatum(p);
  return ST.datums;
}

/** Los puntos de partida SACADOS DEL FIXTURE que ya hay: un punto en Z donde
 *  apoya cada pedestal visible y uno lateral (Y) donde toca cada pin visible.
 *  Es lo que dice «apóyala por donde la apoya el taller». Si el fixture está
 *  vacío no toca nada y devuelve false. */
export function datumsFromFixture(): boolean {
  if (!ST.model) return false;
  const path = shownPath(), sec = ST.model.section, ref = refModelFree();
  const list: Partial<E.Datum>[] = [];
  for (const ped of ST.fixture) {
    if (!ped.visible) continue;
    const f = E.pedestalFit(path, sec, ped);
    if (f) list.push({ ...E.datumAtS(ref, f.s), ax: [false, false, true], name: ped.name });
  }
  for (const pin of ST.pins) {
    if (!pin.visible) continue;
    const f = E.pinFit(path, sec, pin);
    if (f) list.push({ ...E.datumAtS(ref, f.s), ax: [false, true, false], name: pin.name });
  }
  if (!list.length) return false;
  ST.datums = [];
  for (const p of list) addDatum(p);
  return true;
}

/** El ajuste por puntos de la activa contra la referencia libre. El motor ya
 *  guarda cada resultado por su contenido, así que esto se puede pedir en cada
 *  repintado sin recalcular. Null sin pieza. */
export function datumResult(): E.DatumFit | null {
  if (!ST.model) return null;
  return E.datumFit(physActive(), refModelFree(), ST.datums);
}

/** La pieza tal como la dejan los pines, con caché.
 *
 *  El solver construye una trayectoria por incógnita y por iteración —del orden
 *  de cien— así que NO se puede llamar en cada repintado: teclear una celda
 *  repinta la tabla varias veces. La caché se invalida con una firma de todo lo
 *  que entra en la cuenta; mientras esa firma no cambie, la respuesta es la
 *  misma y no hace falta volver a resolver.
 *
 *  Con el amarre apagado devuelve la pieza LIBRE y deja la caché en `null`: sin
 *  eso, apagar el interruptor dejaría en pantalla la última forma sujeta.
 *
 *  La `place` que se le pasa es la MISMA que usa `placedPath()`: los pines
 *  están atornillados a la mesa, así que miran a la pieza donde de verdad está,
 *  no donde la dibujaría el modelo en el origen. */
/** Una caché por RANURA —'act' para la variante que se edita, 'ref' para la
 *  referencia— porque desde que la referencia se puede comparar sujeta hay dos
 *  formas sujetas vivas a la vez, y una sola caché las haría turnarse: cada
 *  repintado tiraría la de la otra y volvería a resolver las dos. */
/*  La ranura guarda solo la FIRMA; el resultado va en otra tabla, indexada por
 *  firma. Hasta el 2026-09-14 cada ranura tenía su propio resultado, y la
 *  activa se resolvía DOS veces —como 'act' y como `v-<id>`, con la misma firma—
 *  y la referencia una tercera. Con seis modelos sujetos eran ocho soluciones
 *  para seis piezas. */
const heldSlot = new Map<string, string>();
const heldMemo = new Map<string, Settled>();
/** Cuántas soluciones SIN ranura se guardan además de las vivas. Son las de
 *  los estados recientes: deshacer, apagar y volver a encender el amarre o
 *  pasar de Libre a Sujeta vuelven a una firma que ya se resolvió, y resolverla
 *  otra vez es lo que hacía que esos gestos —los más repetidos al comparar— se
 *  notaran en un PC lento. Ocho y no más: cada una lleva la pieza entera. */
const HELD_SPARE = 8;
let heldSolves = 0;

/** Las dos condiciones que decide el solver. Por defecto, las de pantalla;
 *  `formUnder()` pasa otras para comparar sin tocar ST. */
type HoldCond = { restraint: Restraint; load: State['load'] };

/* Mientras dura UNA reconstrucción de la escena nada de ST cambia, así que cada
   ranura se contesta una sola vez: sin esto la firma de cada modelo se armaba
   dos o tres veces por repintado. Fuera de `inHeldPass()` no existe. */
let heldPass: Map<string, Settled> | null = null;
export function inHeldPass<T>(fn: () => T): T {
  if (heldPass) return fn();
  heldPass = new Map();
  try { return fn(); } finally { heldPass = null; }
}

function heldFor(slot: string, M: Model, refM: Model,
                 c: HoldCond = { restraint: ST.restraint, load: ST.load }): Settled {
  if (!(c.restraint.on || c.load.on)) {
    heldSlot.delete(slot);
    return E.settledFree(M, ST.pins.length, ST.fixture.length);
  }
  const done = heldPass?.get(slot);
  if (done) return done;
  /* `fixture` entra en la firma desde que hay carga: sin peso un pedestal no
     sostiene nada y por eso el amarre lo ignora, pero con peso es lo único que
     hay debajo de la pieza. Sin esta clave, mover un pedestal dejaba en pantalla
     la forma calculada con el anterior. */
  const key = JSON.stringify([M.bends, M.tail, M.section, (M as { _bow?: unknown })._bow ?? null,
                              (refM as { _bow?: unknown })._bow ?? null, ST.pins, c.restraint,
                              /* sin `sbFac`: solo escala la estimación de resorte y no
                                 entra en la física del amarre ni de la carga */
                              ST.mat.E, ST.mat.yield, ST.mat.rho,
                              c.load, ST.fixture,
                              ST.place, ST.anchor, ST.datums, refM.bends, refM.tail]);
  heldSlot.set(slot, key);
  const hit = heldMemo.get(key);
  /* borrar y volver a meter la pone la última: el orden de la tabla es el de
     uso, y `trimHeld()` tira por el principio */
  if (hit) { heldMemo.delete(key); heldMemo.set(key, hit); heldPass?.set(slot, hit); return hit; }
  /* Colocada donde de verdad está: el anclaje contra la referencia LIBRE (ver
     refModelFree()) y encima la colocación. Los pines son físicos y miran a la
     pieza en la mesa, no al modelo dibujado en el origen. */
  const P = placeMatrix().multiply(E.anchorTransform(M, refM, ST.anchor, pivotK(), ST.datums));
  /* Una sola llamada para los dos casos: con carga, `settle()` resuelve el
     EQUILIBRIO —apoyos unilaterales, peso propio—; sin ella devuelve
     `restrain()` sin tocar un número. El interruptor se decide en el motor, no
     aquí, que es donde hay una prueba que lo vigila. */
  const res = E.settle(M, ST.pins, ST.fixture, M.section, c.restraint, ST.mat,
                       c.load, s => E.placePath(P, s));
  heldSolves++;
  heldMemo.set(key, res);
  heldPass?.set(slot, res);
  trimHeld();
  return res;
}

/** Tira las soluciones más viejas que no usa ninguna ranura, dejando
 *  `HELD_SPARE`. Las vivas no se tocan nunca: tirarlas sería volver a resolver
 *  en el siguiente repintado. */
function trimHeld(): void {
  const live = new Set(heldSlot.values());
  let spare = heldMemo.size - [...heldMemo.keys()].filter(k => live.has(k)).length;
  for (const k of [...heldMemo.keys()]) {
    if (spare <= HELD_SPARE) break;
    if (!live.has(k)) { heldMemo.delete(k); spare--; }
  }
}

/** Tira las ranuras de modelos que ya no existen.
 *
 *  `heldOfVariant()` abre una por modelo y nada las cerraba: borrar un modelo,
 *  abrir otro archivo o deshacer hasta antes de un duplicado dejaba su forma
 *  sujeta en la caché para siempre, con la pieza entera dentro. No es lentitud
 *  —la clave cuesta 0.006 ms, medido, y por eso no se toca— sino memoria que
 *  solo crece. Se purga aquí, a la entrada de cada repintado, y no en cada sitio
 *  que quita un modelo: esos ya son varios y el siguiente no se acordaría. */
function pruneHeld(): void {
  for (const slot of [...heldSlot.keys()]) {
    if (slot.startsWith('v-') && !ST.variants.some(v => slot === `v-${v.id}`)) heldSlot.delete(slot);
  }
  trimHeld();
}

/** Las ranuras vivas de la caché. Solo para las pruebas: la fuga no se ve de
 *  ninguna otra forma. */
export const heldSlots = (): string[] => [...heldSlot.keys()];

/** Cuántas soluciones guarda la caché y cuántas veces se ha resuelto de verdad
 *  desde que arrancó. Solo para las pruebas: que la caché sirve no se ve en
 *  ningún número de la pantalla, solo en el tiempo. */
export const heldStats = (): { memo: number; solves: number } =>
  ({ memo: heldMemo.size, solves: heldSolves });

export function heldResult(): Settled {
  const M = ST.model;
  if (!M) return E.settledFree(E.emptyModel(), ST.pins.length, ST.fixture.length);
  pruneHeld();
  const res = heldFor('act', physActive(), refModelFree());
  /* `ST.held` sigue siendo la forma sujeta de la ACTIVA, que es la que dibuja la
     escena y la que mide la pestaña. La de la referencia vive solo en la caché:
     no se enseña, se usa para comparar. */
  ST.held = heldOn() ? res : null;
  return res;
}

/** Lo que lleva cada pedestal, si la carga lo sabe decir; si no, nada.
 *
 *  Es la mitad de `bears()` que viene de fuerzas: con la carga resuelta, apoya el
 *  pedestal que lleva peso, y la flecha y el color del 3D lo tienen que decir
 *  igual que la columna «Reacción». Solo cuando la búsqueda LLEGÓ —un reparto
 *  que no convergió no contesta nada— y cuando se está mirando la sujeta: con
 *  «Libre» las tablas miden otra barra y mezclar las dos es la contradicción
 *  que esto quita. */
export function pedCarrying(): { n: number[]; blind: boolean[] } | undefined {
  if (!ST.load.on || !refHeldOn()) return undefined;
  const R = heldResult();
  if (R.noMat || R.noDof || !(R.weight > 0) || !R.ok) return undefined;
  return { n: R.pedN, blind: R.pedBlind };
}

/** La forma sujeta de UNA VARIANTE cualquiera, con su propia ranura de caché.
 *
 *  Hace falta porque el fixture es uno solo y sujeta a la pieza que haya
 *  montada, sea cual sea: si se están comparando dos modelos y el amarre está
 *  puesto, los DOS quedan sujetos. Enseñar uno sujeto y el otro libre no compara
 *  nada — es la mitad de cada cosa. */
export const heldOfVariant = (v: Variant): Settled =>
  heldFor(`v-${v.id}`, physModel(v), refModelFree());

/** La pieza de una variante TAL COMO LA DIBUJA LA ESCENA, y la matriz que la
 *  coloca (anclaje, sin la colocación): la física con su anclaje, o —si se mira
 *  la sujeta o cargada, `refHeldOn()`— la forma que toma en el fixture con su
 *  asentamiento. Es lo mismo que construye `scene/build.ts` en su lista `held`,
 *  escrito una vez para quien tiene que medir lo que se ve (la cercanía, el
 *  mapa entre modelos): la forma LIBRE es la que se ancla, y la sujeta recibe
 *  su matriz, para que el fixture no recoloque la pieza. */
export function shownFormOf(v: Variant): { model: Model; A: Matrix4 } {
  const m = physModel(v);
  const A = E.anchorTransform(m, refModelFree(), ST.anchor, pivotK(), ST.datums);
  if (!refHeldOn()) return { model: m, A };
  const hr = heldOfVariant(v);
  return { model: hr.model, A: A.premultiply(settleLocal(hr)) };
}

/** Los PI de una variante donde la escena los dibuja (sin la colocación). */
export function shownPisOf(v: Variant): Vector3[] {
  const f = shownFormOf(v);
  return E.applyMat(f.A, E.fk(f.model).pis);
}

/** Cuánto separa la pantalla cada PI de la variante del de la referencia. Es
 *  `piShift()` sobre las DOS formas que se ven —libres, pandeadas o sujetas, con
 *  su asentamiento—: la misma cuenta que la capa de desplazamiento, para que la
 *  tarjeta, la barra de estado y los rombos digan la misma cifra. */
export function shownShift(v: Variant): number[] {
  let a = shownPisOf(v), b = shownPisOf(REF());
  const n = Math.min(a.length, b.length);
  const end = E.alignsFromEnd(refModelFree(), ST.anchor, pivotK());
  a = end ? a.slice(a.length - n) : a.slice(0, n);
  b = end ? b.slice(b.length - n) : b.slice(0, n);
  return a.map((p, i) => p.distanceTo(b[i]));
}

/** Un juego de condiciones: pandeo del lote, carga (peso propio) y pines. */
export type CondSet = { bow: boolean; load: boolean; pins: boolean };
/** La pieza bajo unas condiciones: su forma, la matriz que la ancla (con el
 *  asentamiento) y, si hubo sujeción o carga, lo que resolvió el solver. */
export type CondForm = { model: Model; A: Matrix4; held: Settled | null };

/** La pieza de la variante `v` BAJO las condiciones `c`, igual que
 *  `shownFormOf()` la daría si esos tres interruptores estuvieran puestos así
 *  y se midiera contra la sujeta, pero SIN tocar ST: no hay nada que restaurar,
 *  ni siquiera si el solver lanza. Con las condiciones de pantalla y mirando la
 *  sujeta da EXACTAMENTE lo de `shownFormOf()` (misma clave de caché, mismo
 *  resultado).
 *
 *  `slot` es una ranura de caché propia ('cmpA' o 'cmpB'): vive hasta que
 *  `condRelease()` la suelta —al salir de la pestaña Comparar— y no desaloja las
 *  que usa la pantalla, porque `trimHeld()` solo tira las que no tiene ninguna
 *  ranura. */
export function formUnder(v: Variant, c: CondSet, slot: string): CondForm {
  const m = physModel(v, c.bow);
  const free = refModelFree(c.bow);
  const A = E.anchorTransform(m, free, ST.anchor, pivotK(), ST.datums);
  const restraint = { ...ST.restraint, on: c.pins }, load = { ...ST.load, on: c.load };
  if (!(restraint.on || load.on)) { heldSlot.delete(slot); return { model: m, A, held: null }; }
  const hr = heldFor(slot, m, free, { restraint, load });
  return { model: hr.model, A: A.premultiply(settleLocal(hr)), held: hr };
}
/** Suelta las ranuras de «Comparar». */
export function condRelease(): void {
  const a = heldSlot.delete('cmpA'), b = heldSlot.delete('cmpB');
  if (a || b) trimHeld();
}

/** La pieza CONTRA LA QUE SE MIDE: la sujeta o la libre, según el interruptor.
 *
 *  Un solo sitio donde se decide, y ahí está toda la gracia: de aquí cuelgan las
 *  dos tablas —la del fixture y la del amarre—, las cotas, la flecha, el
 *  sembrado y el color de los apoyos en el 3D. Mientras la respuesta estuvo
 *  escrita en cada panel, elegir «sujeta» movía unas cifras y otras no, y la
 *  pantalla acababa describiendo dos piezas a la vez.
 *
 *  Sin nada puesto —ni pines ni carga— no hay dos formas entre las que elegir y
 *  devuelve la libre sin preguntar: `refHeldOn()` ya lo tiene en cuenta, y esa
 *  igualdad es la que hace seguro el interruptor del amarre.
 *
 *  Lo que esto NO decide es qué se DIBUJA —eso es la fila «Ver» de la misma
 *  pestaña, que mueve capas— ni dónde se coloca la pieza, que se ancla siempre
 *  contra la referencia libre. Ver `placeAt()`. */
export const shownModel = (): Model => (refHeldOn() ? heldResult().model : physActive());

/* ------------------------------------------------- ajuste de compensación */
export function syncTweak(n: number): Tweak[] {
  const t = (ST.tweak || []).slice(0, n);
  while (t.length < n) t.push({ angle: 0, rot: 0, feed: 0 });
  ST.tweak = t.map(x => ({ angle: +x.angle || 0, rot: +x.rot || 0, feed: +x.feed || 0 }));
  return ST.tweak;
}
export function zeroTweak(): Tweak[] {
  ST.tweak = [];
  return syncTweak(ST.model ? ST.model.bends.length : 0);
}
/** Las piezas medidas que entran en el lazo.
 *
 *  Con `comp.batch` puesto y más de una pieza visible, entran todas; si no, la
 *  activa y nada más, que es el comportamiento de siempre. */
export function loopPieces(): Dataset[] {
  const vis = ST.datasets.filter(d => d.visible);
  if (ST.comp.batch && vis.length > 1) return vis;
  const a = activeDataset();
  return a ? [a] : [];
}

/** Los dobleces medidos que consume el lazo: la pieza sola, o la MEDIANA del
 *  lote. Compensar desde una sola pieza es perseguir la dispersión de esa
 *  pieza; con varias, la mediana separa lo sistemático de la mala puntería. */
export function loopMeasured(): Bend[] | null {
  const ps = loopPieces();
  if (!ps.length) return null;
  return ps.length === 1 ? ps[0].model.bends : E.medianPart(ps.map(d => d.model.bends));
}

/** El resorte MEDIDO de las piezas visibles.
 *
 *  Cada pieza se compara con el comando que la fabricó, no con el de ahora:
 *  aplicar una compensación cambia ST.command y la cuenta dejaría de tener
 *  sentido. Una pieza de un archivo anterior no trae ese comando; ahí se
 *  supone el actual, que es lo único que hay. */
export function measuredSpringback(): Springback | null {
  const vis = ST.datasets.filter(d => d.visible);
  if (!vis.length) return null;
  return E.springback(springSamples(vis), E.orientations(ST.model!));
}

/** Los pares (comando con que se fabricó, medida) de unas piezas. Compartido por
 *  el resorte medido y por el ajuste de la recuperación estimada: las dos
 *  cuentas tienen que leer lo mismo. */
function springSamples(ds: Dataset[]): { cmd: Bend[]; meas: Bend[] }[] {
  return ds.map(d => {
    const cmd = d.cmd && d.cmd.length ? d.cmd : ST.command;
    /* por ángulos, un doblez SIN lectura no es una medida: sale NaN y
       `springback()` lo descarta, en vez de contar un resorte inventado */
    const meas = d.method !== 'angles' ? d.model.bends : d.model.bends.map((b, i) => {
      const r = (d.reported || [])[i];
      return typeof r === 'number' && isFinite(r) ? b : { ...b, angle: NaN };
    });
    return { cmd, meas };
  });
}

/** Desvío mínimo (°) para fiarse del cociente medido/estimado: por debajo la
 *  razón de dos números pequeños es ruido. */
export const SBFIT_MIN_DEG = 5;
/** Lecturas mínimas (con estimado > 0) para ofrecer el ajuste. */
export const SBFIT_MIN_N = 3;

/** Lo que dicen las piezas REALES sobre la recuperación estimada.
 *
 *  Solo cuentan las piezas visibles que no son inventadas (`src` ni 'sim' ni
 *  'verify'): ajustar contra el simulador devuelve lo que ya está escrito en él.
 *  `perBend[i]` es el resorte medido (%) de ese doblez, mediana de las piezas;
 *  `med/sigma/n` son la razón medido/estimado(fac = 1) sobre todas las lecturas
 *  con desvío ≥ `SBFIT_MIN_DEG`. `fac` es lo que se ofrecería como factor, y
 *  `why` explica por qué no se ofrece (`null` = se ofrece). */
export type SbPieces = {
  perBend: ({ med: number; n: number } | null)[];
  med: number; sigma: number; n: number; pieces: number;
  fac: number | null;
  why: 'few' | 'neg' | 'range' | null;
};
export function sbFromPieces(): SbPieces {
  const M = ST.model!;
  const real = ST.datasets.filter(d => d.visible && d.src !== 'sim' && d.src !== 'verify');
  const est = E.springEstimate(M, ST.mat, 1);
  const per: number[][] = M.bends.map(() => []);
  const ratio: number[] = [];
  for (const s of springSamples(real)) {
    const n = Math.min(s.cmd.length, s.meas.length, est.length);
    for (let i = 0; i < n; i++) {
      const a = s.cmd[i].angle;
      if (Math.abs(a) < 1) continue;
      const sb = 100 * (1 - s.meas[i].angle / a);
      if (!isFinite(sb)) continue;
      per[i].push(sb);
      if (E.bendTheta(s.cmd[i]) >= SBFIT_MIN_DEG && est[i].sb > 0) ratio.push(sb / est[i].sb);
    }
  }
  const st = E.statOf(ratio);
  const [lo, hi] = E.SBFAC_RANGE;
  const why = st.n < SBFIT_MIN_N ? 'few' : !(st.med > 0) ? 'neg'
    : (st.med < lo || st.med > hi) ? 'range' : null;
  return {
    perBend: per.map(v => (v.length ? { med: E.statOf(v).med, n: v.length } : null)),
    med: st.med, sigma: st.sigma, n: st.n, pieces: real.length,
    fac: why ? null : st.med, why,
  };
}

/** Cuántas de las piezas visibles son inventadas. Estimar el resorte con
 *  piezas simuladas devuelve lo que ya está escrito en el simulador: es un
 *  ciclo cerrado, no una medida, y hay que decirlo. */
export const simCount = (): number =>
  ST.datasets.filter(d => d.visible && (d.src === 'sim' || d.src === 'verify')).length;

/** Comando compensado: lo que calcula el lazo MÁS el ajuste escrito a mano.
 *  Es lo único que se aplica y lo que muestra la tabla. */
export function compensatedCommand(meas: Bend[]): Bend[] {
  const M = ST.model!;
  syncTweak(M.bends.length);
  /* el objetivo es el NOMINAL (la base), no el tablero: ver `baseModelOf()` */
  const base = E.compensate(ST.command, nominalModel().bends, meas, ST.comp, E.orientations(M));
  return base.map((b, i) => {
    const t = ST.tweak[i] || { angle: 0, rot: 0, feed: 0 };
    const o = E.bendFrom(b);
    /* el ajuste de ángulo va EN SENTIDO DE DOBLEZ del comando: + dobla más */
    if (ST.comp.doAngle) o.angle = b.angle + E.bendSense(ST.command[i]?.angle ?? b.angle) * t.angle;
    if (ST.comp.doRot) o.rot = b.rot + t.rot;
    if (ST.comp.doFeed) o.feed = b.feed + t.feed;
    return o;
  });
}

/* --------------------------------------------------------------- datasets */
export const activeDataset = (): Dataset | null =>
  ST.datasets.find(d => d.id === ST.dsActive) || null;

/** Compara una pieza contra su referencia y deja el resultado en `dev`/`pis`.
 *
 *  Una NUBE se compara contra el NOMINAL de la variante activa —su base, sin
 *  compensaciones: ver `baseModelOf()`—. Una pieza por
 *  ÁNGULOS se compara contra el PLANO puesto sobre el tablero con el que se
 *  dobló (`planModel(boardModel(ds), ST.plan)`): lo que se quiere ver en los
 *  colores de la escena y en la desviación por PI es cuánto se separa la pieza
 *  del CAD, no del tablero —el tablero ya se sabe que no es el plano: lleva el
 *  resorte compensado—. Donde el plano no da un ángulo se usa el de la BASE
 *  del tablero, igual que en el informe (`designOf()`). */
/** La referencia FÍSICA de una pieza medida: su referencia de diseño `ref`
 *  con el pandeo del modelo al que pertenece (el de su tablero; si es nube, la
 *  activa). Sin lote, `ref` tal cual. La escena colorea contra esto. */
export function physRefOf(ds: Dataset, ref?: Model): Model {
  const base = ref || (ds.method === 'angles' && ST.model
    ? E.planModel(designOf(ds) || boardModel(ds), ST.plan) : nominalModel());
  const vid = ds.method === 'angles' && ds.board ? ds.board.vid : (V() ? V().id : '');
  const items = E.bowItemsOf(E.bowProfileOf(ST.bow, vid));
  return items ? { ...base, _bow: items } : base;
}

/** ¿Alguna pieza medida tiene un diseño con pandeo contra el que poder
 *  compararse? Es lo que decide si se enseña el selector «Comparar contra». */
export const hasBowCmp = (): boolean => ST.datasets.some(d => !!d.devBow);

/** La desviación que SE MIRA de una pieza: contra el diseño recto (`dev`, por
 *  defecto) o, si se eligió y la pieza tiene pandeo ligado, contra el diseño con
 *  su pandeo (`devBow`). Una sola función para que la tabla de Medir, las
 *  tarjetas, la cinta y los colores de la escena digan lo mismo. La
 *  compensación, el tablero y el informe de ángulos NO pasan por aquí: leen
 *  `ds.dev`. */
export const devOf = (ds: Dataset): Deviations | null | undefined =>
  (ST.view.cmp === 'bow' && ds.devBow ? ds.devBow : ds.dev);

/** ¿Se está midiendo esta pieza contra el diseño con pandeo ahora mismo? */
export const cmpBowOn = (ds: Dataset): boolean => ST.view.cmp === 'bow' && !!ds.devBow;

/** La referencia contra la que salió la desviación QUE SE MIRA de una pieza:
 *  el diseño recto o, con «Diseño + pandeo», el pandeado. */
export function devRefOf(ds: Dataset): Model {
  const p = physRefOf(ds);
  return cmpBowOn(ds) ? p : E.straightModel(p);
}

/** Dónde pone la escena el marco de esa referencia: viaja con el anclaje de la
 *  activa visible (sin ella, la identidad). Con la activa pandeada y la pieza
 *  comparada contra el diseño RECTO, el anclaje es el de la recta, el mismo de
 *  la sombra recta. De aquí salen los PI medidos y los vectores. */
export function measBase(ds: Dataset): Matrix4 {
  const act = ST.variants.find(v => v.id === ST.active && v.visible);
  if (!act) return new Matrix4();
  let m = physModel(act);
  if (E.modelBow(m) && !cmpBowOn(ds)) m = E.straightModel(m);
  return E.anchorTransform(m, refModelFree(), ST.anchor, pivotK(), ST.datums);
}

/** La BARRA de una pieza medida en la escena: colocada sobre su referencia como
 *  en sus cifras (ver `measAnchor()`) y luego como `measBase()`. La usan la capa
 *  de piezas y la cercanía. */
export function measForm(ds: Dataset): { model: Model; A: Matrix4 } {
  const ref = devRefOf(ds);
  /* la rama se alinea solo para la cuenta del anclaje, como en `deviations()`:
     la barra es la misma escrita de una forma o de otra */
  const M = E.measAnchor(ref, E.alignModelBranch(ds.model, ref), ST.datum, pivotK());
  return { model: ds.model, A: measBase(ds).multiply(M) };
}

export function computeDev(ds: Dataset): Dataset {
  let ref: Model;
  if (ds.method === 'angles' && ST.model) {
    ref = E.planModel(designOf(ds) || boardModel(ds), ST.plan);
  } else ref = nominalModel();
  ds.dev = E.deviations(ref, ds.model, ST.datum, pivotK());
  ds.pis = ds.dev.pis;
  /* Si el modelo de la pieza (su tablero; la activa, si es nube) es PANDEADO,
     la escena la compara contra esa pandeada: el mismo diseño con su lote.
     Solo colores y vectores: `dev` —tabla, informe, compensación— no se toca. */
  const pr = physRefOf(ds, ref);
  ds.devBow = null;
  if (E.modelBow(pr)) {
    const d = E.deviations(pr, ds.model, ST.datum, pivotK());
    ds.devBow = d;
  }
  return ds;
}
/** La pieza de DISEÑO del tablero de una pieza por ángulos: la base de la
 *  variante con la que se dobló, congelada con él (`Board.base`). Es el
 *  respaldo del plano donde no se tecleó. `undefined` en una pieza de un
 *  archivo anterior: ahí se cae al tablero congelado, que es lo único que hay. */
export function designOf(ds: Dataset): Model | undefined {
  const b = ds.board;
  if (!b || !b.base || b.base.length !== b.bends.length || !ST.model) return undefined;
  /* La cola es la de DISEÑO: `ST.model` es el tablero y trae la cola con su
     `tailDelta` (300 + 10 = 310 donde el nominal dice 300). Se toma de la base
     de la variante con la que se dobló, si sigue existiendo, y si no de la
     activa. */
  const v = ST.variants.find(x => x.id === b.vid) || V();
  return E.normalizeModel({ ...ST.model, ...(v ? { tail: baseModelOf(v).tail } : {}),
                            bends: b.base.map(x => E.bendFrom(x)) });
}
/** El tablero de una pieza por ángulos. Si no lo tiene —un archivo anterior a
 *  la clave— adopta el de AHORA y se queda con él: es lo único que hay, y a
 *  partir de ahí ya no se mueve con el tablero. */
function ensureBoard(ds: Dataset): void {
  if (ds.board || !ST.model) return;
  const v = V();
  ds.board = { vid: v ? v.id : '', name: v ? v.name : ST.model.name,
               bends: ST.model.bends.map(b => E.bendFrom(b)),
               ...(v ? { base: baseModelOf(v).bends.map(b => E.bendFrom(b)) } : {}) };
}
/** El tablero de una pieza por ángulos como modelo entero: sus dobleces
 *  congelados con la sección, la cola y las tolerancias del modelo activo,
 *  que el informe por ángulos no ve. */
export function boardModel(ds: Dataset): Model {
  ensureBoard(ds);
  const bends = ds.board ? ds.board.bends : ST.model!.bends;
  return E.normalizeModel({ ...ST.model!, bends: bends.map(b => E.bendFrom(b)) });
}
/** Una pieza medida por ángulos no tiene forma propia: es el TABLERO con el
 *  que se dobló con los internos informados puestos. Se rehace desde ese
 *  tablero congelado y no desde `ST.model`, y esa es toda la diferencia con la
 *  primera versión, que la rehacía contra el modelo de ahora: el tablero se
 *  edita —corregirlo es el lazo entero— y la pieza ya está doblada; si
 *  siguiera al tablero, crear el tablero compensado movería la pieza que lo
 *  pidió. Lo que sí sigue al modelo activo es la sección, la cola y las
 *  tolerancias (ver `boardModel()`), que el informe no ve.
 *
 *  Se hace aquí, que es por donde pasa todo repintado (ver `refresh()`), y no
 *  en cada sitio que toca el modelo: son muchos y basta con olvidar uno. Sale
 *  barato: una copia del modelo, y `computeDev()` iba a correr igual. */
function rebuildAngles(ds: Dataset): void {
  if (ds.method !== 'angles' || !ST.model) return;
  /* LA PIEZA REAL es el NOMINAL con lo medido puesto: donde hay lectura, el
     interno del reporte; donde no, el diseño. No el tablero: un doblez sin
     medir llevaría puesta la compensación del tablero como si la pieza hubiera
     salido así, y la «pieza real» se vería igual que el tablero compensado. */
  ds.model = E.modelFromInternal(designOf(ds) || boardModel(ds), ds.reported || []);
}
export const recomputeAll = (): void => {
  ST.datasets.forEach(ds => { rebuildAngles(ds); computeDev(ds); });
};

/** Tras CUALQUIER cambio del pandeo (material de un modelo, perfil, tabla,
 *  arrastre, interruptor): la forma física de los modelos cambió sin pasar por
 *  syncModel(). El pivote de colocación sale de la referencia FÍSICA (ver
 *  pivotPoint()), así que se vuelve a anotar en el acto, conservando su sitio
 *  en el taller; si no, el siguiente syncModel() —cualquier otra opción—
 *  corregía la colocación de golpe y la escena «se arreglaba» sola más tarde.
 *  Y las piezas medidas se recomparan (devBow) contra su referencia nueva. */
export function bowChanged(): void {
  trackPivot(true);
  recomputeAll();
}

export function addDataset(model: Model, name: string, src: string, cmd?: Bend[]): Dataset {
  dsSeq += 1;
  /* Toda pieza medida pasa por aquí —importada, simulada o leída de un archivo—
     así que es el sitio donde se impone la RAMA del nominal. Sin esto, una
     estación de canto medida a 90.35 se escribe como -89.65 con el ángulo
     negado: la misma geometría, pero deviations() compara fila contra fila y
     lee una desviación de 180 donde hay 0.35. Ver alignBranch(). */
  if (ST.model) model = E.alignModelBranch(model, ST.model);
  /* `dev` lo rellena computeDev() en la línea de abajo, y por eso el tipo lo
     declara opcional: aquí no hay ningún null que el runtime llegue a ver. */
  const ds: Dataset = {
    id: `ds${dsSeq}`, name, src,
    color: DS_COLORS[ST.datasets.length % DS_COLORS.length],
    visible: true, model, pis: [],
    /* con qué comando se fabricó: hay que copiarlo AHORA, porque en cuanto se
       aplique una compensación ST.command deja de ser el de esta pieza */
    cmd: (cmd || ST.command || model.bends).map(b => E.bendFrom(b)),
  };
  ST.datasets.push(ds);
  ST.dsActive = ds.id;
  computeDev(ds);
  return ds;
}

/* --------------------------------------------------------------- comandos */
let cmdVid = '';
/** Tras restaurar `ST.command` de un documento (abrir, deshacer): el comando
 *  que viene es el bueno, sea cual sea la variante activa; no se rehace. */
export const adoptCommand = (): void => { cmdVid = ''; };
/** El comando sigue al TABLERO activo. Se rehace si cambia el número de
 *  dobleces o si se ACTIVA OTRA variante: antes solo miraba el número, y tras
 *  crear un «· comp k» Compensar seguía partiendo del comando del tablero
 *  viejo (auditoría 2026-11-12, PROC-06). La primera vez adopta el comando que
 *  haya —el de un archivo recién leído— sin tocarlo. */
export function syncCommand(): void {
  const vid = ST.active;
  const otra = cmdVid !== '' && !!vid && vid !== cmdVid;
  if (!ST.command || ST.command.length !== ST.model!.bends.length || otra) {
    ST.command = ST.model!.bends.map(b => E.bendFrom(b));
    if (otra) ST.tweak = [];
  }
  cmdVid = vid || '';
  syncTweak(ST.model!.bends.length);
}
export const resetCommand = (): void => { ST.command = ST.model!.bends.map(b => E.bendFrom(b)); };

/** El COMANDO como modelo: los dobleces que van a la máquina, con la sección,
 *  la cola y las tolerancias de la pieza activa.
 *
 *  Hace falta porque `rowLengths()` y `axisAngles()` piden un modelo entero —la
 *  recta de una fila depende del trim de su vecina y de la cola— y el comando
 *  es solo la lista de dobleces. Lo consume la exportación a la máquina, que
 *  tiene que escribir las rectas del COMANDO y no las del nominal: son distintas
 *  en cuanto el lazo corrige algo, y esa diferencia es el trabajo entero. */
export function commandModel(): Model {
  const M = ST.model!;
  syncCommand();
  return E.normalizeModel({ ...M, bends: ST.command.map(b => E.bendFrom(b)) });
}

/** Cuánto se movió el extremo más lejano del punto de coincidencia del modelo
 *  activo respecto a la referencia (ver `farShift()`). */
export function activeShift(): number {
  if (ST.active === ST.ref) return 0;
  try {
    /* Como en las tarjetas de modelo: si se mide contra la sujeta, esta también,
       o el número mezcla la diferencia de diseño con lo que el fixture le hace a
       la barra. Que es justo lo que contesta `shownModel()`. */
    return E.farShift(shownShift(V()));
  } catch { return 0; }
}

/* -------------------------------------------------- medir por ángulos */
/** Mantiene el plano del largo de los dobleces: rellena con «sin nombre» y
 *  «sin ángulo» y corta lo que sobra. Lo llama `syncModel()`, así que toda
 *  edición que cambia el número de dobleces lo arrastra. El relleno no gasta
 *  un paso de deshacer: `toDoc()` escribe el plano sin las filas vacías del
 *  final (ver engine/doc.ts). */
export function syncPlan(n: number): Plan {
  const p = E.normPlan(ST.plan);
  /* el plano se numera con la referencia: editar una copia más corta no lo recorta */
  const k = Math.max(0, n | 0, ST.variants.length ? REF().base.bends.length : 0);
  p.names = p.names.slice(0, k);
  p.nominal = p.nominal.slice(0, k);
  while (p.names.length < k) p.names.push('');
  while (p.nominal.length < k) p.nominal.push(null);
  ST.plan = p;
  return p;
}
/** Las piezas por ángulos se comparan contra el plano: cambiarlo cambia su
 *  desviación, y la escena la lee de `dev`. Las nubes no lo miran. */
function recomputeAngles(): void {
  ST.datasets.forEach(ds => { if (ds.method === 'angles') computeDev(ds); });
}
/** El interno del PLANO para el doblez `i`, °; `null` o algo que no sea un
 *  número finito lo borra («el plano no da este ángulo»). Se topa a [0, 180]
 *  como cualquier interno: ver `bendFromInternal()`. */
export function setPlanNominal(i: number, v: number | null): void {
  const n = ST.model ? ST.model.bends.length : 0;
  syncPlan(n);
  if (!(i >= 0 && i < n)) return;
  ST.plan.nominal[i] = typeof v === 'number' && isFinite(v) ? Math.min(180, Math.max(0, v)) : null;
  recomputeAngles();
}
/** El nombre del doblez `i` según el plano. Vacío vuelve al de fábrica
 *  (B{i+1}, lo pone la pantalla). */
export function setPlanName(i: number, name: string): void {
  const n = ST.model ? ST.model.bends.length : 0;
  syncPlan(n);
  if (!(i >= 0 && i < n)) return;
  ST.plan.names[i] = String(name ?? '').trim();
}

/** Los reportes de una pieza por ángulos (ver `MeasReport`). Una pieza que
 *  no los tiene —de un archivo anterior a la clave, o recién creada— nace con
 *  UNO: lo que tuviera en `reported`. Una nube no tiene: `[]`. */
export function reportsOf(ds: Dataset): MeasReport[] {
  if (ds.method !== 'angles') return [];
  if (!ds.reports || !ds.reports.length) {
    ds.reports = [{ name: 'R1', vals: (ds.reported || []).slice(), use: true }];
  }
  return ds.reports;
}
/** Los reportes que ENTRAN en la media. */
export const usedReports = (ds: Dataset): MeasReport[] => reportsOf(ds).filter(r => r.use);

/** Rehace lo DERIVADO de una pieza por ángulos tras tocar sus reportes: la
 *  media (`reported`), la forma y la desviación. Sin ningún reporte en uso la
 *  media queda vacía —todo null—: la pieza no tiene lectura, no se inventa. */
function syncReported(ds: Dataset): void {
  if (ds.method !== 'angles') return;
  ds.reported = E.meanReported(usedReports(ds).map(r => r.vals));
  rebuildAngles(ds);
  computeDev(ds);
}

/** Da de alta una pieza medida por ÁNGULOS INTERNOS. Pasa por `addDataset()`
 *  como cualquier otra —número, color, comando con el que se hizo, activa—, y
 *  lo propio es que guarda lo TECLEADO como su primer reporte y el TABLERO con
 *  el que se dobló: la variante activa y sus dobleces efectivos de ahora.
 *  `model` se deriva de los dos. Las copias son a propósito: el borrador del
 *  panel sigue vivo y el tablero se va a seguir editando, y ninguno de los dos
 *  debe poder tocar una pieza ya dada de alta. Ver engine/measure.ts. */
export function addAngleDataset(name: string, reported: (number | null)[], from?: Dataset): Dataset {
  const r = reported.slice();
  const ds = addDataset(E.modelFromInternal(ST.model!, r), name, 'angles', from ? from.cmd : undefined);
  ds.method = 'angles';
  ds.reports = [{ name: 'R1', vals: r, use: true }];
  /* `from`: la pieza sale de un reporte de OTRA pieza y se dobló con el mismo
     tablero que ella, no con el de ahora */
  if (from && from.board) ds.board = copyBoard(from.board);
  else ensureBoard(ds);
  syncReported(ds);
  return ds;
}
/** EL TABLERO DE REFERENCIA lo DECLARA el usuario: la variante `v` tal como
 *  está AHORA (sus valores de Modelar, base + Δ) son los valores de tablero
 *  con los que se hicieron las piezas de `ds`, y sobre ellos se suma la
 *  compensación media de los reportes. El DISEÑO (nominal) de la pieza NO se
 *  toca: la desviación sigue siendo medido − nominal, no medido − tablero; un
 *  modelo declarado puede llevar los valores de máquina escritos en su base.
 *  No vale una variante con otro número de dobleces: los reportes van por
 *  índice de doblez. */
export function setBoard(ds: Dataset, v: Variant): boolean {
  if (ds.method !== 'angles' || !ST.model) return false;
  E.syncDeltas(v);
  const eff = E.effectiveModel(v);
  if (eff.bends.length !== ST.model.bends.length) return false;
  const old = ds.board && ds.board.base && ds.board.base.length === eff.bends.length ? ds.board.base : null;
  ds.board = { vid: v.id, name: v.name, bends: eff.bends.map(b => E.bendFrom(b)),
               base: (old || nominalModel().bends).map(b => E.bendFrom(b)) };
  rebuildAngles(ds); computeDev(ds);
  return true;
}
const copyBoard = (b: Board): Board => ({
  vid: b.vid, name: b.name, bends: b.bends.map(x => E.bendFrom(x)),
  ...(b.base ? { base: b.base.map(x => E.bendFrom(x)) } : {}),
});
const hasVals = (v: (number | null)[]): boolean => v.some(x => typeof x === 'number' && isFinite(x));

/** UNA PIEZA REAL POR REPORTE: cada reporte marcado de `ds` sale como pieza
 *  medida aparte (`{pieza} · {reporte}`), con el mismo tablero. La de origen
 *  no se toca y sigue activa. Devuelve las creadas. */
export function splitReports(ds: Dataset): Dataset[] {
  if (ds.method !== 'angles') return [];
  const out = usedReports(ds).filter(r => hasVals(r.vals))
    .map(r => addAngleDataset(`${ds.name} · ${r.name}`, r.vals, ds));
  ST.dsActive = ds.id;
  /* la de origen es la MEDIA de esas mismas lecturas: visible junto a ellas,
     el lote y el resorte contarían cada lectura dos veces. Se oculta. */
  if (out.length) ds.visible = false;
  return out;
}

/** LA PIEZA NOMINAL como modelo aparte: copia del tablero `src` SIN ninguna
 *  compensación (Δ a cero) y con el ángulo del PLANO donde se tecleó; donde
 *  no, el de la base. Queda activa; la de origen no se toca. Devuelve su id. */
export function addNominalVariant(src: Variant, base: string): string {
  let k = 1;
  const nm = (): string => `${base} · nominal${k > 1 ? ' ' + k : ''}`;
  while (ST.variants.some(v => v.name === nm())) k += 1;
  const w = E.cloneVariant(src, nm(), VAR_COLORS[ST.variants.length % VAR_COLORS.length], newVid());
  w.visible = true;
  const P = E.planModel(baseModelOf(src), ST.plan).bends;
  w.base.bends.forEach((b, i) => { if (P[i]) b.angle = P[i].angle; });
  w.deltas = w.base.bends.map(() => E.zeroDelta());
  w.tailDelta = 0;
  ST.variants.push(w);
  ST.active = w.id; ST.sel = -1;
  syncModel(); syncCommand();
  recomputeAll();
  return w.id;
}

/** LA PIEZA REAL COMO MODELO EDITABLE: una variante nueva (copia de `src`)
 *  cuya base es el DISEÑO (`design` con el plano tecleado) y cuyo Δ de ángulo
 *  es lo que la pieza se apartó de él, en sentido de doblez (− = quedó más
 *  abierta). Su ángulo efectivo es el medido; los dobleces sin lectura quedan
 *  en el diseño. Queda activa. `''` si no hay ninguna lectura. */
export function addRealVariant(src: Variant, name: string, design: Model, vals: (number | null)[]): string {
  if (!hasVals(vals)) return '';
  let k = 1;
  const nm = (): string => `${name}${k > 1 ? ' ' + k : ''}`;
  while (ST.variants.some(v => v.name === nm())) k += 1;
  const w = E.cloneVariant(src, nm(), VAR_COLORS[ST.variants.length % VAR_COLORS.length], newVid());
  w.visible = true;
  const P = E.planModel(design, ST.plan);
  const R = E.modelFromInternal(P, vals).bends;
  w.base.bends.forEach((b, i) => { if (P.bends[i]) b.angle = P.bends[i].angle; });
  w.deltas = w.base.bends.map(() => E.zeroDelta());
  w.tailDelta = 0;
  E.syncDeltas(w);
  w.base.bends.forEach((b, i) => {
    const x = vals[i];
    if (typeof x === 'number' && isFinite(x) && R[i]) E.setDelta(w, i, 'angle', E.bendDelta(b.angle, R[i].angle));
  });
  ST.variants.push(w);
  ST.active = w.id; ST.sel = -1;
  syncModel(); syncCommand();
  recomputeAll();
  return w.id;
}

/** UN TABLERO COMPENSADO POR REPORTE: como `applyAngleRec()` pero con la
 *  recomendación de cada reporte marcado por separado, todos sobre el tablero
 *  con el que se dobló la pieza. Queda activo el último. Devuelve los ids. */
export function applyAngleRecEach(ds: Dataset): string[] {
  if (ds.method !== 'angles' || !ds.board) return [];
  const src = ST.variants.find(v => v.id === ds.board!.vid) || V();
  const base = ds.board.name || src.name;
  const ids: string[] = [];
  reportsOf(ds).forEach((r, k) => {
    if (!r.use) return;
    const S = reportSummary(ds, k);
    const id = S && S.n ? applyAngleRecRows(S.rows, src, `${base} · ${r.name}`) : '';
    if (id) ids.push(id);
  });
  return ids;
}

/** Sustituye TODOS los reportes de una pieza (al abrir un archivo). Copia. */
export function setReports(ds: Dataset, reports: MeasReport[]): void {
  if (ds.method !== 'angles') return;
  ds.reports = reports.map(r => ({ name: r.name, vals: r.vals.slice(), use: r.use }));
  syncReported(ds);
}

/** Añade un reporte a la pieza —vacío, o con `vals`— y devuelve su índice. El
 *  nombre por defecto es R{n} con el primer n libre. Entra en la media. */
export function addReport(ds: Dataset, vals: (number | null)[] = [], name = ''): number {
  if (ds.method !== 'angles') return -1;
  const R = reportsOf(ds);
  let k = R.length + 1;
  while (R.some(r => r.name === `R${k}`)) k += 1;
  R.push({ name: String(name).trim() || `R${k}`, vals: vals.slice(), use: true });
  syncReported(ds);
  return R.length - 1;
}

/** Cambia los internos de UN reporte y rehace la pieza. */
export function setReportVals(ds: Dataset, k: number, vals: (number | null)[]): void {
  const r = reportsOf(ds)[k];
  if (!r) return;
  r.vals = vals.slice();
  syncReported(ds);
}

/** Mete o saca un reporte de la media. */
export function setReportUse(ds: Dataset, k: number, use: boolean): void {
  const r = reportsOf(ds)[k];
  if (!r) return;
  r.use = !!use;
  syncReported(ds);
}

/** Nombre de un reporte. Vacío no: un campo borrado deja el que había. */
export function renameReport(ds: Dataset, k: number, name: string): void {
  const r = reportsOf(ds)[k], n = String(name ?? '').trim();
  if (r && n) r.name = n;
}

/** Borra un reporte. El último no: una pieza por ángulos sin reportes no es
 *  nada; para eso se borra la pieza. Devuelve si lo borró. */
export function removeReport(ds: Dataset, k: number): boolean {
  const R = reportsOf(ds);
  if (R.length < 2 || !R[k]) return false;
  R.splice(k, 1);
  syncReported(ds);
  return true;
}

/** Nombre de una pieza medida. Vacío no: una pieza sin nombre no se puede
 *  elegir en la lista, así que un campo borrado deja el que había. */
export function renameDataset(ds: Dataset, name: string): void {
  const n = String(name ?? '').trim();
  if (n) ds.name = n;
}

/** AJUSTE LITERAL (decisión D2 de la auditoría 2026-11-12). Con la entrada en
 *  modo «Ajuste» lo tecleado ES la corrección a aplicar: va al tablero tal
 *  cual, sin ganancia, banda muerta ni tope. En modo absoluto manda el lazo
 *  (`ST.comp`). Es estado de interfaz: lo pone el interruptor de entrada. */
export const angMode = { literal: false };
/* Por ángulos la compensación es SIEMPRE la desviación completa, se teclee
   el ángulo absoluto o la desviación: los dos modos dan el mismo tablero.
   El lazo con ganancia/banda/tope (`ST.comp`) queda para Compensar. */
export const angComp = (): Comp => ({ ...ST.comp, gainW: 1, gainT: 1, dead: 0, maxStep: 0 });

/** El informe de una pieza por ángulos: la MEDIA de sus reportes en uso
 *  contra el plano del documento, y la recomendación sobre el tablero con el
 *  que se dobló. Cada fila lleva la dispersión de los reportes promediados, y
 *  `reports` cuántos fueron. `null` si la pieza no es por ángulos. */
export function angleSummary(ds: Dataset): AngleSummary | null {
  if (ds.method !== 'angles' || !ST.model) return null;
  const B = boardModel(ds);
  const used = usedReports(ds).map(r => r.vals);
  const S = E.angleReport(B, ST.plan, E.meanReported(used), angComp(), E.orientations(B), designOf(ds));
  const sp = E.spreadReported(used);
  S.rows.forEach(r => {
    r.spread = sp[r.i] ?? null;
    r.noise = r.dev === null ? null : E.isNoise(r.dev, E.readingsOf(used, r.i));
  });
  S.reports = used.length;
  return S;
}

/** El informe de UN reporte suelto de la pieza (`k`), contra el mismo plano y
 *  sobre el mismo tablero: para verlo y decidir si entra en la media. */
export function reportSummary(ds: Dataset, k: number): AngleSummary | null {
  const r = reportsOf(ds)[k];
  if (!r || !ST.model) return null;
  const B = boardModel(ds);
  return E.angleReport(B, ST.plan, r.vals, angComp(), E.orientations(B), designOf(ds));
}

/** Crea el TABLERO COMPENSADO: una variante nueva, copia del tablero que dobló
 *  la pieza, con el ángulo recomendado POR LA MEDIA de sus reportes en uso en cada doblez medido. Queda activa, y
 *  la de origen se queda como estaba para poder seguir el rastro de qué
 *  tablero dio qué pieza. Devuelve el id de la nueva, o `''` si no había nada
 *  que aplicar.
 *
 *  Cómo se escribe la corrección: como Δ DE ÁNGULO sobre la base de la copia
 *  (`setDelta()`), que es la columna que ya existe para eso —«la compensación
 *  al lado del dato sin perder el valor original», ver engine/model.ts—, y así
 *  en Modelos se ve QUÉ se corrigió y cuánto. El Δ es `rec − base` EN SENTIDO
 *  DE DOBLEZ (`bendSense()`: + dobla más), no
 *  `Δ anterior + recDelta`: el ángulo efectivo de la copia sale exactamente
 *  `rec`, que se calculó sobre el tablero con el que se DOBLÓ aunque la
 *  variante se haya editado después. Un Δ de ángulo que ya tuviera la variante
 *  queda absorbido en el nuevo. `setDelta()` recoloca los Δ de avance para que
 *  las rectas de la pieza no se muevan, igual que al teclear un Δ a mano. Los
 *  dobleces sin lectura conservan lo que tuviera la variante.
 *
 *  Si la variante de origen ya no existe se copia la activa: los dobleces
 *  medidos salen igual en `rec`, y lo demás es lo único que hay.
 *
 *  NO toca `ST.command` ni el ajuste a mano: el lazo de Compensar es otro
 *  camino. No apila el paso de deshacer: eso lo hace el `commit()` del clic. */
export function applyAngleRec(ds: Dataset): string {
  const S = angleSummary(ds);
  if (!S || !S.n || !ds.board) return '';
  const src = ST.variants.find(v => v.id === ds.board!.vid) || V();
  return applyAngleRecRows(S.rows, src, ds.board.name || src.name);
}

/** La copia de `src` con lo recomendado en cada fila medida, SIN meterla al
 *  documento. La comparten «crear tablero compensado» y el Estudio, que la mide
 *  antes de crearla: así las dos cifras no pueden separarse. */
function recVariant(rows: AngleSummary['rows'], src: Variant, name: string, color: string, id: string): Variant {
  const w = E.cloneVariant(src, name, color, id);
  w.visible = true;
  E.syncDeltas(w);
  for (const r of rows) {
    if (r.measInt === null || !isFinite(r.rec) || r.i >= w.base.bends.length) continue;
    const b0 = w.base.bends[r.i].angle;
    E.setDelta(w, r.i, 'angle', E.bendDelta(b0, r.rec));
  }
  return w;
}
/** El tablero que crearía `applyAngleRec(ds)`, sin crearlo; `null` si la pieza
 *  no es por ángulos o no trae ninguna lectura. */
export function angleRecModel(ds: Dataset): Model | null {
  const S = angleSummary(ds);
  if (!S || !S.n || !ds.board) return null;
  const src = ST.variants.find(v => v.id === ds.board!.vid) || V();
  return E.effectiveModel(recVariant(S.rows, src, src.name, src.color, 'rec'));
}

/** El núcleo común de «tablero compensado»: clona `src` como `${base} · comp k`,
 *  escribe en su Δ de ángulo la recomendación de cada fila MEDIDA (`rows` de
 *  `angleReport`) y la deja activa y visible. Sirve tanto a una pieza ya creada
 *  como a lo tecleado en el borrador. `''` si ninguna fila trae lectura.
 *  `suffix` va tras el número: «{base} · comp 2 (sin pandeo)». El clon NO hereda
 *  el enlace al lote de pandeo (el enlace es por id de variante y el id es
 *  nuevo): igual que «comp k» de siempre. */
export function applyAngleRecRows(rows: AngleSummary['rows'], src: Variant, base: string,
                                  suffix = ''): string {
  if (!rows.some(r => r.measInt !== null)) return '';
  let k = 1;
  while (ST.variants.some(v => v.name === `${base} · comp ${k}${suffix}`)) k += 1;
  const n = ST.variants.length;
  const w = recVariant(rows, src, `${base} · comp ${k}${suffix}`, VAR_COLORS[n % VAR_COLORS.length], newVid());
  ST.variants.push(w);
  ST.active = w.id; ST.sel = -1;
  syncModel(); syncCommand();
  /* las nubes se comparan contra el modelo activo, que acaba de cambiar; las
     piezas por ángulos no se mueven: van con su tablero */
  recomputeAll();
  return w.id;
}

/* ------------------------------------------------- la pieza CON PANDEO */
/* La pieza con el material de su lote. Un modelo con «Material: <lote>» ES la
   pandeada (ver physModel) y entra en el amarre y la carga, porque buildPath()
   y fk() leen el `_bow` transitorio. La capa `bow` solo añade, de sombra, su
   versión RECTA. La medición sigue contra el diseño. */
type BowPathResult = ReturnType<typeof E.buildPath>;
const bowCache = new Map<string, BowPathResult>();
/** buildPath con pandeo, cacheado por (modelo efectivo, pandeos). Integra a
 *  pasos de 5 mm, así que no se reconstruye en cada cuadro. */
export function bowedPath(m: Model, items: BowItem[]): BowPathResult {
  const key = JSON.stringify([m.bends, m.tail, m.section, items]);
  let r = bowCache.get(key);
  if (!r) {
    if (bowCache.size > 64) bowCache.clear();
    r = E.buildPath(m, E.PATH_SEG, items);
    bowCache.set(key, r);
  }
  return r;
}

/** La trayectoria COLOCADA de la variante `vid` con el pandeo de su perfil
 *  (f = 1 tecleada; 1 ± spread/100 = bordes de la banda), LIBRE, colocada como
 *  la escena coloca la pieza pandeada: anclada contra la referencia libre por
 *  sus PI aparentes (ver fk() en kinematics.ts). Null si no hay perfil ligado, el pandeo está apagado
 *  o el perfil no tiene flechas. */
export function shownBowPath(vid: string, f = 1): PathSample[] | null {
  const v = ST.variants.find(x => x.id === vid);
  const items = E.bowItemsOf(E.bowProfileOf(ST.bow, vid), f);
  if (!v || !items) return null;
  const vm = E.effectiveModel(v);
  const A = E.anchorTransform({ ...vm, _bow: items }, refModelFree(), ST.anchor, pivotK(), ST.datums);
  return E.placePath(placeMatrix().multiply(A), bowedPath(vm, items).samples);
}
