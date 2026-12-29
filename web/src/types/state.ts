/**
 * EL ESTADO DE LA APLICACION — `ST`, en state.ts. Un solo objeto mutable, sin
 * localStorage ni sessionStorage.
 */
import type { Bend, Model, Variant, AnchorMode, DatumMode } from './model.ts';
import type { Comp, Lims, Load, Mat, Proc, Restraint } from './process.ts';
import type { MachineFmt } from '../engine/machine.ts';
import type { Extras } from '../engine/extras.ts';
import type { Dataset, Place, Frame, Mark, Pedestal, Pin, Tweak, Mode, Plan, PtStyle, BowState } from './doc.ts';
import type { Settled } from '../engine/load.ts';
import type { Datum } from '../engine/datums.ts';

/* ------------------------------------------------------------ estado global */

/** Una entrada de la paleta de capas: si está prendida y de qué color se dibuja. */
export type LayerState = {
  on: boolean;
  color: string;
};

/**
 * El estado entero de la aplicación — `ST` en `state.ts`. Vive todo en un solo
 * objeto mutable; nada de localStorage ni sessionStorage.
 *
 * `model` es SOLO una caché del modelo efectivo (base + deltas) de la variante
 * activa: todo el código que dibuja y mide lee de ahí, y hay que llamar
 * `syncModel()` tras tocar una variante o la caché miente. `active`, `ref` y
 * `dsActive` son ids de CADENA ('v1', 'ds1'...), nunca índices: se comparan
 * con `===`. `sel` es el doblez seleccionado en la tabla; `-1` cuando no hay
 * ninguno.
 */
export type State = {
  /** modelos comparables cargados */
  variants: Variant[];
  /** id de la variante que se edita */
  active: string | null;
  /** id de la variante contra la que se ancla y se mide */
  ref: string | null;
  /** extremo fijo al comparar variantes entre sí */
  anchor: AnchorMode;
  /** los puntos de coincidencia del anclaje 'datums' (3-2-1 de fixture).
   *  Son de la PIEZA, como el fixture: viajan en el JSON y en el deshacer */
  datums: Datum[];
  /** caché del modelo efectivo (base + deltas) de la variante activa */
  model: Model | null;
  /** comando de máquina: lo que calcula el lazo, sin el ajuste manual (`tweak`) */
  command: Bend[];
  /** piezas medidas */
  datasets: Dataset[];
  /** id del dataset activo */
  dsActive: string | null;
  /** doblez seleccionado en la tabla de comandos; -1 si no hay ninguno */
  sel: number;
  comp: Comp;
  proc: Proc;
  /** los umbrales con los que se juzga un dato. Ver engine/lims.ts */
  lims: Lims;
  /** el perfil de exportación a la máquina. Ver engine/machine.ts */
  mach: MachineFmt;
  /** una entrada por capa dibujable, indexada por su clave ('nom', 'meas'...) */
  layers: Record<string, LayerState>;
  view: { exag: number; cmode: 'solid' | 'dev' | 'map';
          /** contra qué se mide una pieza con pandeo ligado: el diseño recto
           *  (por defecto) o el diseño CON su pandeo. Solo cambia lo que se MIRA
           *  —Medir y los colores de la escena—; la compensación y el tablero van
           *  siempre contra el diseño recto. Ver `devOf()`. */
          cmp: 'design' | 'bow' };
  /** alineación de la pieza MEDIDA contra su nominal */
  datum: DatumMode;
  /** pestaña activa del panel derecho ('model' | 'points' | 'comp', ver TABS) */
  /** el trabajo que se está haciendo: manda sobre TODA la distribución */
  mode: Mode;
  /** el 3D a pantalla completa: se pliega lo demás sin perder el modo ni el
   *  sitio en la tabla. Estado de pantalla, no del documento. */
  solo: boolean;
  /** la pantalla es de TELÉFONO: una sola columna y los menús en un cajón.
   *
   *  Estado de pantalla como `solo`, no del documento: no viaja en el JSON ni
   *  entra en el deshacer. Lo pone un `matchMedia` al arrancar y al cruzar el
   *  umbral (ver app/phone.ts), pero vive aquí y no en una `@media` porque el
   *  CSS solo no basta: el cajón de menú cambia lo que se PINTA, no solo cómo
   *  se ve, y una consulta de medios no se puede forzar desde dentro de la
   *  página, así que el diseño de teléfono se quedaría entero fuera del banco. */
  phone: boolean;
  /** cajón abierto ('file', 'models', 'view', 'pieces') o null.
   *  Es estado de pantalla, no del documento: no viaja en el JSON ni entra en
   *  el deshacer, igual que la selección o la cámara. */
  drawer: string | null;
  /** sub-pestaña dentro de Modelar: 'model' (la tabla LRA) o 'points' */
  tab: string;
  /** cuántos pasos hay para atrás y para adelante.
   *
   *  Vive aquí para que el panel no tenga que importar `app/history.ts`: los
   *  paneles están por DEBAJO de app/ y un panel que importa de app invierte
   *  las capas. `history.ts` ya conoce ST y el panel también, así que el
   *  estado es el sitio donde los dos se encuentran sin que ninguno dependa
   *  del otro.
   *
   *  Es derivado y de PANTALLA: no entra en `toDoc()` y por tanto no gasta un
   *  paso de deshacer. La pila sigue siendo la única dueña de los números;
   *  esto es la copia que el panel lee. */
  hist: { undo: number; redo: number };
  /** predicción de la 2.ª pieza tras aplicar la compensación; null si no se corrió */
  pred: Model | null;
  /** 'system' | 'light' | 'dark'. Sin localStorage: viaja en el JSON */
  theme: 'system' | 'light' | 'dark';
  /** forma/tamaño/rótulo de los puntos en el 3D. De pantalla: viaja en `ui`, sin deshacer */
  ptStyle: PtStyle;
  /** colocación: dónde y en qué ángulo se para la pieza. Solo presentación */
  place: Place;
  /** en qué marco se leen las cotas (`marks`): 'world' = taller, 'base' = base girada por la colocación */
  marksFrame: Frame;
  /** en qué marco se leen los puntos de medición «Por puntos» */
  ptsFrame: Frame;
  /** en qué marco se teclea la posición X/Y/Z de la colocación */
  placeFrame: Frame;
  /** puntos de referencia sueltos: cotas contra el fixture o un datum */
  marks: Mark[];
  /** los pedestales sobre los que se apoya la barra. Ver engine/fixture.ts */
  fixture: Pedestal[];
  /** los pines laterales que la sujetan. Ver engine/pins.ts */
  pins: Pin[];
  /** si la barra se considera sujeta, y con qué ajustes */
  restraint: Restraint;
  /** el peso de la pieza y el empuje de prueba. Ver engine/load.ts */
  load: Load;
  /** el material, para pasar deformación a esfuerzo */
  mat: Mat;
  /** la pieza tal como la dejan los pines Y LA CARGA, y lo que costó llegar
   *  ahí. `null` con los dos apagados: entonces la pieza sujeta ES la libre, y
   *  guardar una copia solo daría ocasión de que las dos se separaran. Es CACHÉ
   *  —sale de `model` + `pins` + `load`— y por eso no viaja en el JSON ni entra
   *  en el deshacer. */
  held: Settled | null;
  /** ajuste manual sobre lo que calcula el lazo, por doblez */
  tweak: Tweak[];
  /** el PLANO del documento: internos del CAD y nombres de los dobleces. Uno
   *  solo para todas las piezas y todos los tableros. Entra en el JSON y en el
   *  deshacer. `syncPlan()` lo mantiene del largo de los dobleces. Ver `Plan`. */
  plan: Plan;
  /** el pandeo del material por lote. Entra en el JSON y en el deshacer.
   *  Ver `BowState` y engine/bow.ts */
  bow: BowState;
  /** estudio, hojas, materiales propios, extremos, marcas y stock. Un objeto
   *  solo: entra entero en el JSON y en el deshacer. Ver engine/extras.ts */
  ext: Extras;
};
