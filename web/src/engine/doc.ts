/* =========================================================================
   ESQUEMA Y DOCUMENTO — el esquema `barcomp/2.6`, la lectura/escritura del
   JSON y la migración de archivos de versiones anteriores.

   El esquema lo escribe y lo lee una sola implementación desde el 2026-09-08:
   el motor gemelo en Python salió del alcance. Lo que NO cambia por eso es la
   disciplina de versionarlo — un `.json` guardado hoy se abre dentro de un año
   con una versión distinta del visor, y ahí el número de esquema es lo único
   que dice con qué convención se escribió.

   Los archivos anteriores se convierten al abrirlos — ver migrateModel():
   en barcomp/1.0 `rot` era un doblez de canto; en barcomp/2.0 era un rodado
   de verdad, que dejaba la sección girada.
   ========================================================================= */
import { Vector3 } from 'three';
import type {
  Bend, Model, Variant, AnchorMode, Place, Frame, Mark, Pedestal, Tweak, UiPrefs, Doc, DocIn, LoadedDoc,
  Lims, Pin, Mat, Restraint, Load,
  Proc, Comp, MeasMethod, Plan, Board, MeasReport,
} from '../types.ts';
import { D2R, eye, trans, rotX, rotY, rotZ, posOf } from './math.ts';
import { bendFrom, normalizeModel } from './bend.ts';
import type { RawModel } from './bend.ts';
import { syncDeltas } from './model.ts';
import { ik, straightModel } from './kinematics.ts';
import { PROC_DEFAULT, COMP_DEFAULT } from './compensate.ts';
import { MEAS_METHODS } from './measure.ts';
import { normLims } from './lims.ts';
import { normMachineFmt } from './machine.ts';
import { PIN_DEFAULT, normMat, RESTRAINT_DEFAULT } from './pins.ts';
import { normLoad } from './load.ts';
import type { MachineFmt } from './machine.ts';
import { PLACE_DEFAULT } from './fitting.ts';
import { normDatum } from './datums.ts';
import type { Datum } from './datums.ts';
import { safeColor } from '../safe.ts';
import { normPtStyle } from './ptstyle.ts';
import { normBow, bowOut } from './bow.ts';
import type { BowState } from '../types.ts';
import { extrasOut, normExtras, normView } from './extras.ts';
import type { Extras } from './extras.ts';

export const SCHEMA = 'barcomp/2.6';
/** Esquemas anteriores, cada uno con su cinemática. Se convierten al abrirlos.
 *  · 1.0  `rot` era un doblez de canto y `angle` tenía el signo contrario
 *  · 2.0  `rot` rodaba la barra de verdad y la sección salía girada
 *  · 2.1  `rot` era el eje ABSOLUTO, no el incremento */
export const SCHEMA_LEGACY: string[] = ['barcomp/1.0', 'barcomp/2.0', 'barcomp/2.1'];

/** Esquemas que se leen TAL CUAL, sin tocar un número, pero cuya etiqueta no
 *  basta para saber con qué sentido se escribieron.
 *
 *  `barcomp/2.2` es el único caso. Después de fijarlo, `ANG_DIR` y `ROT_DIR`
 *  pasaron a −1: los mismos valores describen la pieza doblada al otro lado.
 *  Fue deliberado —los datos del taller ya venían con ese sentido y lo que se
 *  cambió fue el motor, no los archivos— así que **convertirlos deshría el
 *  cambio y aquí no se convierte nada**.
 *
 *  Lo que sí hace falta es que se note: un `2.2` puede haberse escrito antes o
 *  después del cambio, y desde el archivo no hay forma de saber cuál de los dos.
 *  Se abre con la convención de hoy y se avisa. Los archivos que
 *  escribe esta versión salen ya como 2.3 y no son ambiguos. */
export const SCHEMA_AMBIGUOUS: string[] = ['barcomp/2.2'];

/** Esquemas anteriores que se leen TAL CUAL y sin avisar de nada: misma
 *  cinemática, mismos números, misma lectura. Lo único que los separa del
 *  vigente es lo que el archivo PUEDE decir, no lo que dice.
 *
 *  `barcomp/2.3` es el primero. Del 2.3 al 2.4 no cambió ni un signo ni una
 *  fórmula: lo que cambió es que la sección ya no es forzosamente un rectángulo
 *  macizo —puede ser hueca, y puede ser redonda—. Un 2.3 es por definición
 *  rectangular macizo, así que «migrarlo» es no hacer nada: `normSection()`
 *  rellena `kind: 'rect'` y `wall: 0`, que es justo lo que ese archivo decía.
 *
 *  Entonces, ¿por qué subir el número si no hay nada que convertir? Por el otro
 *  sentido de la compatibilidad, que es el que muerde: un archivo con un TUBO
 *  abierto por una copia anterior del programa se leería como barra maciza, con
 *  más peso y más rigidez, y no avisaría nadie. Con el número subido, esa copia
 *  se para y dice que no conoce el esquema. */
export const SCHEMA_COMPAT: string[] = ['barcomp/2.3', 'barcomp/2.4', 'barcomp/2.5'];

/* `barcomp/2.4` entra en la lista de arriba el 2026-09-21 por el mismo motivo
   que el 2.3, y conviene leerlo entero porque es el caso donde «no cambió
   nada» es falso en un sentido.

   Del 2.4 al 2.5 no cambió ni un signo ni una fórmula: lo que cambió es que la
   cuna de un pedestal GUARDA SU RUMBO (`Pedestal.yaw`). Un 2.4 no lo trae, y
   hasta el 2.5 el rumbo no existía como dato: la cuna se apuntaba a la barra en
   cada repintado. O sea que un 2.4 abierto con `yaw = 0` enseñaría todas las
   cunas mirando a +x y la mitad del fixture dejaría de apoyar — un archivo que
   se abre distinto de como se guardó. Por eso, al abrirlo, **el pedestal que
   viene sin rumbo se apunta UNA VEZ contra la barra** y a partir de ahí se
   queda: el archivo se ve exactamente igual y el dato pasa a estar escrito.
   Lo hace `setPedestals()` en state.ts, que es donde hay una pieza colocada
   contra la que apuntar.

   Y en el otro sentido, que es el que obliga a subir el número: un 2.5 con una
   cuna puesta a mano, abierto por una copia anterior, se leería con la cuna
   apuntada a la barra otra vez —o sea, apoyando— y nadie avisaría. Con el
   número subido, esa copia se para y dice que no conoce el esquema.

   `barcomp/2.5` entra en la lista el 2026-09-22, y es el tercer caso de la
   misma clase: del 2.5 al 2.6 no cambió ni un signo ni una fórmula, y ni un PI
   se mueve. Lo que cambió es que la sección guarda DE DÓNDE SALE LA FIBRA
   NEUTRA (`Section.kMode` y `Section.kFactor`, ver engine/fibre.ts). Un 2.5 no
   lo trae, y se abre como `center` —la fibra en el centro, K = 0.5— que es
   exactamente lo que ese archivo quiso decir: es lo que el programa hacía
   cuando se guardó. Así que en ese sentido no hay nada que convertir.

   El sentido que obliga a subir el número es el otro, y aquí muerde más que
   en los dos casos anteriores porque lo que se pierde es MATERIAL: un 2.6
   guardado con la fibra por DIN 6935, abierto por una copia anterior, se
   leería como si la fibra estuviera en el centro y la longitud de corte
   saldría más larga sin que nadie avisara. Sobre DEMO-1700 son 36.44 mm por
   pieza. Con el número subido, esa copia se para y dice que no conoce el
   esquema. */

/* ---------------------------------------------------------------------- E/S */
/** Una pieza medida, tal como la ve `toDoc()`: solo lo que hace falta para
 *  reconstruirla — `pis`/`dev` no se guardan, se recalculan al abrir. */
type ToDocDataset = {
  name: string; color: string; src?: string; model: Model;
  /** el comando con el que se fabricó, si la pieza lo trae */
  cmd?: Bend[];
  /** cómo se midió y, si fue por ángulos, lo que se tecleó. Ver MeasMethod */
  method?: MeasMethod;
  reported?: (number | null)[];
  reports?: MeasReport[];
  /** con qué tablero se dobló, si es por ángulos. Ver Board */
  board?: Board;
};
/** Lo demás que lleva el documento: presentación y preferencias, nada de
 *  cinemática. Todo opcional porque toDoc() rellena cualquier falta.
 *
 *  Opcional AQUÍ, para las pruebas y las sondas, que escriben documentos con
 *  la mitad; quien guarda el estado de verdad lo pide con `Required<>` —ver
 *  `currentDoc()` en app/history.ts— y así una clave nueva que se añada a esta
 *  lista es un error de compilación hasta que el guardado y el deshacer la
 *  lleven. */
export type ToDocExtra = {
  place?: Partial<Place>;
  placeFrame?: Frame;
  marksFrame?: Frame;
  ptsFrame?: Frame;
  marks?: Mark[];
  fixture?: Pedestal[];
  /** los puntos de coincidencia del anclaje 'datums'. Ver engine/datums.ts */
  datums?: Datum[];
  pins?: Pin[];
  restraint?: Restraint;
  load?: Load;
  mat?: Mat;
  tweak?: Tweak[];
  lims?: Lims;
  mach?: MachineFmt;
  /** el plano del documento (internos del CAD y nombres). Ver Plan */
  plan?: Plan;
  /** el pandeo del material. Ver engine/bow.ts */
  bow?: BowState;
  /** estudio, hojas, materiales, extremos, marcas y stock. Ver engine/extras.ts */
  extras?: Extras;
  ui?: { theme?: UiPrefs['theme']; lang?: UiPrefs['lang']; mode?: UiPrefs['mode']; ptStyle?: UiPrefs['ptStyle'];
         view?: UiPrefs['view'] };
};

export function toDoc(
  model: Model,
  command: Bend[] | null | undefined,
  comp: Comp | null | undefined,
  proc: Proc | null | undefined,
  datasets: ToDocDataset[] = [],
  variants: Variant[] = [],
  ref: string | null = null,
  anchor: AnchorMode = 'pivot',
  extra: ToDocExtra = {},
): Doc {
  return {
    schema: SCHEMA,
    saved: new Date().toISOString(),
    /* sin el pandeo transitorio (_bow): es de pantalla, no de la pieza */
    model: straightModel(model),
    command: command || model.bends,
    comp: comp || { ...COMP_DEFAULT },
    proc: proc || { ...PROC_DEFAULT },
    /* Los umbrales con los que se juzgó esta pieza. Se guardan SIEMPRE, también
       cuando son los de fábrica: un archivo que no los trae no dice «los de
       fábrica», dice «no se sabe», y esa diferencia es justo la que hace falta
       para volver a explicar un rechazo de hace meses. */
    lims: normLims(extra.lims),
    /* El perfil con el que se exporta el comando viaja con la pieza por el
       mismo motivo que los umbrales: un archivo de máquina de hace tres meses
       solo se puede volver a generar igual si consta con qué perfil salió. */
    mach: normMachineFmt(extra.mach),
    datasets: datasets.map(d => ({
      name: d.name, color: d.color, src: d.src || '',
      bends: d.model.bends, tail: d.model.tail,
      /* el comando con el que se fabricó: clave opcional, y sin ella no se
         puede estimar el resorte de una pieza abierta de un archivo */
      ...(d.cmd && d.cmd.length ? { cmd: d.cmd } : {}),
      /* El método solo se escribe si NO es nube, y así un documento sin piezas
         por ángulos sale idéntico al de antes: el deshacer compara texto, y un
         `method: 'cloud'` nuevo en cada pieza no cambiaría nada y movería todo.
         Los `bends` de la pieza por ángulos se guardan igual que los de una
         nube: una copia anterior del programa, que no conoce `reported`, abre
         la misma pieza. Por eso no hace falta subir SCHEMA — la clave añade,
         no reinterpreta, como pasó con `cmd`. */
      ...(d.method && d.method !== 'cloud'
        ? { method: d.method, reported: normReported(d.reported) } : {}),
      /* Los reportes que dan la media. `reported` —la media— se sigue
         escribiendo al lado: una copia que no conoce `reports` abre la misma
         pieza con su único reporte. Sin subir SCHEMA, como `board`. */
      ...(d.method === 'angles' && normReports(d.reports) ? { reports: normReports(d.reports) } : {}),
      /* El tablero con el que se dobló: solo en las piezas por ángulos, que
         son las únicas que se rehacen desde él. */
      ...(d.method === 'angles' && d.board ? { board: normBoard(d.board) } : {}),
    })),
    // claves opcionales: los archivos viejos siguen abriendo sin ellas
    ref, anchor,
    variants: variants.map(v => ({
      id: v.id, name: v.name, color: v.color, visible: !!v.visible,
      base: straightModel(v.base), deltas: v.deltas || [], tailDelta: +(v.tailDelta || 0),
    })),
    place: { ...PLACE_DEFAULT, ...(extra.place || {}) },
    placeFrame: extra.placeFrame === 'base' ? 'base' : 'world',
    marksFrame: extra.marksFrame === 'base' ? 'base' : 'world',
    ptsFrame: extra.ptsFrame === 'base' ? 'base' : 'world',
    marks: (extra.marks || []).map(m => ({
      name: m.name, color: m.color, visible: m.visible !== false,
      x: +m.x || 0, y: +m.y || 0, z: +m.z || 0,
    })),
    /* sin `id`, igual que las cotas: es un número de orden que se reasigna al
       abrir, y guardarlo solo daría ocasión de que el archivo y el programa
       discrepen */
    fixture: (extra.fixture || []).map(f => ({
      name: f.name, visible: f.visible !== false,
      x: +f.x || 0, y: +f.y || 0, h: +f.h || 0,
      tilt: +f.tilt || 0, yaw: +f.yaw || 0, pad: +f.pad || 0,
    })),
    /* Los pines van sin `id`, igual que las cotas y los pedestales: es un
       número de orden que se reasigna al abrir. */
    /* Los puntos de coincidencia, SOLO si hay: un documento sin ellos sale
       idéntico al de antes y el deshacer, que compara texto, no se entera.
       Clave que añade y no reinterpreta, así que no sube SCHEMA. */
    ...(extra.datums && extra.datums.length
      ? { datums: extra.datums.map(x => normDatum(x, x.id, x.name)) } : {}),
    pins: (extra.pins || []).map(p => ({
      name: p.name, visible: p.visible !== false, hold: p.hold !== false,
      x: +p.x || 0, y: +p.y || 0, h: +p.h || 0, dia: +p.dia || 0,
      tilt: +p.tilt || 0, yaw: +p.yaw || 0, z: +p.z || 0,
      side: p.side > 0 ? 1 : p.side < 0 ? -1 : 0,
    })),
    /* El amarre y el material viajan SIEMPRE, también apagados: un archivo que
       no dice si la barra estaba sujeta no se puede volver a interpretar. */
    restraint: { ...RESTRAINT_DEFAULT, ...(extra.restraint || {}) },
    /* La carga viaja igual que el amarre y por lo mismo: un archivo que no dice
       si la pieza estaba pesando no explica los números que trae. */
    load: normLoad(extra.load),
    mat: normMat(extra.mat),
    tweak: (extra.tweak || []).map(t => ({
      angle: +t.angle || 0, rot: +t.rot || 0, feed: +t.feed || 0,
    })),
    /* El plano, CANÓNICO: sin las filas vacías del final, y sin la clave si no
       queda ninguna. Lo mismo que el `tweak` a cero en el deshacer: la
       pantalla rellena el plano hasta el largo de los dobleces (`syncPlan()`)
       solo con mirarlo, y si ese relleno se escribiera, mirar gastaría un paso
       de deshacer. Y un documento sin plano sale idéntico al de antes de que
       existiera la clave, que es por lo que no hace falta subir SCHEMA: la
       clave añade, no reinterpreta. */
    ...planOut(extra.plan),
    /* El pandeo, solo si hay perfiles: la clave añade, no reinterpreta, así
       que no sube SCHEMA y un documento sin pandeo sale idéntico al de antes. */
    ...bowOut(extra.bow),
    /* lo mismo con el estudio y compañía: solo lo que tenga contenido */
    ...(extra.extras ? extrasOut(extra.extras) : {}),
    /* Preferencias de la interfaz. No hay localStorage en este proyecto, así
       que tema e idioma viajan con el documento. Clave opcional: un archivo
       sin `ui` no pisa lo que el usuario tenga puesto. */
    ui: {
      theme: (extra.ui && extra.ui.theme) || 'system',
      lang: (extra.ui && extra.ui.lang) || 'es',
      /* el modo de trabajo viaja igual que el tema: es cómo estaba puesta la
         pantalla, no un dato de la pieza */
      mode: (extra.ui && extra.ui.mode) || 'model',
      ptStyle: normPtStyle(extra.ui && extra.ui.ptStyle),
      ...(extra.ui && extra.ui.view ? { view: extra.ui.view } : {}),
    },
  };
}

/** Un plano saneado: dos arreglos del mismo largo, nombres como texto
 *  recortado y ángulos como número finito o `null`. Lo que no es un plano es
 *  un plano vacío —«el CAD no dice nada»—, que es lo que tenía todo documento
 *  anterior a la clave. */
export function normPlan(p: unknown): Plan {
  const o = (p && typeof p === 'object' ? p : {}) as { names?: unknown; nominal?: unknown };
  const nominal = normReported(o.nominal);
  const rawN = Array.isArray(o.names) ? o.names : [];
  const len = Math.max(nominal.length, rawN.length);
  const names: string[] = [];
  for (let i = 0; i < len; i++) {
    const x = rawN[i];
    names.push(typeof x === 'string' || typeof x === 'number' ? String(x).trim() : '');
  }
  while (nominal.length < len) nominal.push(null);
  return { names, nominal };
}

/** El plano tal como se escribe: saneado y sin las filas vacías del final. Ver
 *  el comentario en `toDoc()`. Devuelve `{}` si no queda nada. */
function planOut(p: Plan | undefined): { plan?: Plan } {
  const q = normPlan(p);
  let n = q.nominal.length;
  while (n > 0 && q.nominal[n - 1] === null && !q.names[n - 1]) n--;
  return n ? { plan: { names: q.names.slice(0, n), nominal: q.nominal.slice(0, n) } } : {};
}

/** El tablero de una pieza por ángulos venido de un archivo, o `undefined` si
 *  no es uno: entonces la pieza adopta el tablero que haya al abrir. */
export function normBoard(b: unknown): Board | undefined {
  if (!b || typeof b !== 'object') return undefined;
  const o = b as { vid?: unknown; name?: unknown; bends?: unknown; base?: unknown };
  if (!Array.isArray(o.bends)) return undefined;
  const base = Array.isArray(o.base) && o.base.length === o.bends.length
    ? { base: (o.base as Bend[]).map(x => bendFrom(x)) } : {};
  return { vid: String(o.vid ?? ''), name: String(o.name ?? ''),
           bends: (o.bends as Bend[]).map(x => bendFrom(x)), ...base };
}

/** Un método de medida venido de un archivo: lo que no se conoce es nube, que
 *  es lo que era toda pieza antes de que existiera la clave. */
export const normMethod = (m: unknown): MeasMethod =>
  MEAS_METHODS.some(x => x.id === m) ? (m as MeasMethod) : 'cloud';

/** Los ángulos informados venidos de un archivo: un número finito o `null`.
 *  Una celda que no es número —texto, NaN escrito como `null` por
 *  JSON.stringify, lo que sea— es «no se midió», nunca un cero. */
export const normReported = (r: unknown): (number | null)[] =>
  Array.isArray(r) ? r.map(x => (typeof x === 'number' && isFinite(x) ? x : null)) : [];

/** Los reportes de una pieza venidos de un archivo (ver `MeasReport`). Lo que
 *  no es un objeto se cae; sin nombre, R{k}; `use` solo es false si lo dice
 *  explícitamente —un reporte guardado sin la clave estaba en la media—.
 *  `undefined` si no hay ninguno: la pieza nace de `reported` como antes. */
export function normReports(r: unknown): MeasReport[] | undefined {
  if (!Array.isArray(r)) return undefined;
  const out = r.filter(x => x && typeof x === 'object').map((x, k) => {
    const o = x as { name?: unknown; vals?: unknown; use?: unknown };
    return { name: String(o.name ?? '').trim() || `R${k + 1}`,
             vals: normReported(o.vals), use: o.use !== false };
  });
  return out.length ? out : undefined;
}

/* ---------------------------------------------------------- migración ------
   Tres cinemáticas han existido. Los mismos números describen otra pieza en
   cada una, así que abrir un archivo viejo sin convertirlo daría la forma
   equivocada y en silencio.

     1.0   T <- T · Trans(feed) · Ry(rot) · Rz( angle) · Rx(twist)
           `rot` era un doblez de CANTO y `angle` tenía el signo contrario.
     2.0   T <- T · Trans(feed) · Rx(rot) · Rz(-angle) · Rx(twist)
           `rot` rodaba la barra de verdad: la sección salía girada del doblez.
     2.1   T <- T · Trans(feed) · Rot(n(rot), angle) · Rx(twist)
           `rot` solo inclina el eje del arco; la sección no se rueda.

   La conversión no aproxima nada: del modelo viejo se saca la FORMA real —sus
   PI en el espacio— y de ahí se replantea la cadena con ik(), que ya habla la
   convención de hoy. Es la ida y vuelta que test_motor.js verifica a 1e-9. */

/** Recorre la cadena con la cinemática de un esquema anterior y devuelve los
 *  PI. Es lo único que hace falta para convertir: la forma. */
export function fkLegacy(model: Model, schema = 'barcomp/1.0'): { pis: Vector3[] } {
  let T = eye();
  const pis = [posOf(T)];
  for (const b of model.bends) {
    T = T.multiply(trans(b.feed));
    pis.push(posOf(T));
    /* Tres convenciones han existido, y los mismos números describen otra
       pieza en cada una:
         1.0  Ry(rot)·Rz(angle)                 rot era el doblez de canto
         2.0  Rx(rot)·Rz(-angle)                rot rodaba la barra de verdad
         2.1  Rx(rot)·Rz(-angle)·Rx(-rot)       rot era el eje ABSOLUTO
       En 2.2 `rot` pasa a ser el INCREMENTO del eje, así que un archivo 2.1 se
       relee aquí con su eje absoluto y sale por ik() convertido a giros. */
    T = schema === 'barcomp/2.1'
      ? T.multiply(rotX(b.rot * D2R)).multiply(rotZ(-b.angle * D2R))
          .multiply(rotX(-b.rot * D2R))
      : schema === 'barcomp/2.0'
        ? T.multiply(rotX(b.rot * D2R)).multiply(rotZ(-b.angle * D2R))
        : T.multiply(rotY(b.rot * D2R)).multiply(rotZ(b.angle * D2R));
    if (b.twist) T = T.multiply(rotX(b.twist * D2R));
  }
  T = T.multiply(trans(model.tail));
  pis.push(posOf(T));
  return { pis };
}

/** Pasa un modelo de un esquema anterior a la convención de hoy, sin mover la
 *  pieza. `schema` dice de cuál viene. */
export function migrateModel(model: RawModel, schema = 'barcomp/1.0'): Model {
  const m = normalizeModel(model);
  if (!m.bends.length) return m;
  const out = ik(fkLegacy(m, schema).pis, m.bends.map(b => b.radius), 0,
                 m.bends.map(b => b.twist));
  /* la torsión no depende de la convención: viaja tal cual */
  out.bends.forEach((b, i) => {
    b.twist = m.bends[i].twist || 0;
    b.twistLen = m.bends[i].twistLen || 0;
  });
  return normalizeModel({ ...m, bends: out.bends, tail: out.tail });
}

/** Esquema declarado por el archivo. Sin `schema` es de los primeros: 1.0. */
const schemaOf = (d: DocIn | null | undefined): string => (d && d.schema) || 'barcomp/1.0';

/** ¿El documento trae una cinemática anterior que hay que CONVERTIR? */
export const isLegacyDoc = (d: DocIn | null | undefined): boolean =>
  !!d && SCHEMA_LEGACY.includes(schemaOf(d));

/** ¿El documento se lee tal cual pero su sentido de giro no es verificable? */
export const isAmbiguousDoc = (d: DocIn | null | undefined): boolean =>
  !!d && SCHEMA_AMBIGUOUS.includes(schemaOf(d));

/** Se lanza al abrir un archivo cuyo esquema no conocemos. Antes caía al `else`
 *  de fkLegacy() y se reinterpretaba como cinemática 1.0 —o sea, un archivo del
 *  futuro, escrito por una versión posterior del visor, se abría con la
 *  convención más vieja de todas y sin decir nada. */
export class UnknownSchemaError extends Error {
  readonly schema: string;
  constructor(schema: string) {
    super(`esquema desconocido: ${schema}`);
    this.name = 'UnknownSchemaError';
    this.schema = schema;
  }
}

/** Se lanza cuando el archivo es JSON válido pero no describe una pieza: le
 *  falta `model.bends`. Es una clase y no un `Error` suelto para que la capa de
 *  interfaz pueda distinguirla del resto y decir qué archivo hacía falta, en el
 *  idioma que toque. El motor no redacta mensajes para el usuario. */
export class NotADocError extends Error {
  constructor() {
    super('el archivo no tiene `model.bends`');
    this.name = 'NotADocError';
  }
}

/** Normaliza un documento leído de JSON. Gemelo de load_json() de core.py. */
export function fromDoc(d: DocIn): LoadedDoc {
  /* Un archivo anterior a barcomp/2.0 describe la misma pieza con otra
     convención: se convierte antes de tocar nada, o se abriría con la forma
     equivocada y en silencio. Quien llama se entera por `legacy`. */
  const from = schemaOf(d);
  /* Un esquema que no conocemos NO se adivina. Antes caía a la cinemática 1.0
     y abría la pieza con la forma equivocada, en silencio. */
  if (from !== SCHEMA && !SCHEMA_LEGACY.includes(from)
      && !SCHEMA_AMBIGUOUS.includes(from) && !SCHEMA_COMPAT.includes(from)) {
    throw new UnknownSchemaError(from);
  }
  if (!d || !d.model || !Array.isArray(d.model.bends)) throw new NotADocError();
  const legacy = isLegacyDoc(d);
  const conv = (m: RawModel): Model => (legacy ? migrateModel(m, from) : normalizeModel(m));
  const model = conv(d.model);
  const variants = (d.variants || []).map((v, i) => syncDeltas({
    id: v.id || `v${i + 1}`,
    name: v.name ?? 'MODELO',
    /* El color entra de un archivo y sale a un atributo `value="..."` y a
       three.js. Se filtra AQUI, en el unico sitio por donde pasan todos los
       documentos que se abren. */
    color: safeColor(v.color, '#3FA9F5'),
    visible: v.visible !== false,
    base: conv(v.base),
    /* los Δ son incrementos sobre parámetros que cambiaron de significado: no
       hay conversión honesta, así que un archivo viejo llega con ellos en cero */
    deltas: legacy ? [] : (v.deltas || []),
    tailDelta: legacy ? 0 : +(v.tailDelta || 0),
  }));
  return {
    model,
    /* el comando de máquina también estaba en la convención vieja */
    command: legacy
      ? migrateModel({ ...d.model, bends: d.command || d.model.bends }, from).bends
      : (d.command || model.bends).map(bendFrom),
    legacy,
    ambiguous: isAmbiguousDoc(d),
    comp: { ...COMP_DEFAULT, ...(d.comp || {}) },
    proc: { ...PROC_DEFAULT, ...(d.proc || {}) },
    /* Un archivo sin `lims` abre con los de fábrica, que es el comportamiento
       que tenía cuando se guardó. Uno con un umbral absurdo o corrupto lo ve
       recortado a su rango: ver limOf() y por qué un NaN aquí apagaría la
       guarda en silencio. */
    lims: normLims(d.lims),
    mach: normMachineFmt(d.mach),
    /* En un archivo anterior el `cmd` no existía, y si existiera estaría en la
       cinemática vieja: se descarta en vez de migrarlo a medias. */
    datasets: (d.datasets || []).map(x => ({
      ...(legacy
        ? { ...x, cmd: undefined, bends: migrateModel({ ...d.model, bends: x.bends || [], tail: x.tail ?? d.model.tail }, from).bends }
        : x),
      /* Un `color` vacio deja que quien crea la pieza elija el siguiente de la
         paleta: eso se conserva, y por eso no se cae al color de reserva. */
      color: x.color ? safeColor(x.color) : x.color,
      /* El método se sanea y una nube no lleva claves de más. Los ángulos
         internos no dependen de la cinemática —son el desvío, sin lado—, así
         que un archivo convertido los conserva tal cual: al abrir, la pieza se
         rehace con ellos sobre el nominal ya convertido. */
      method: undefined, reported: undefined, board: undefined, reports: undefined,
      ...(normMethod(x.method) !== 'cloud'
        ? { method: normMethod(x.method), reported: normReported(x.reported) } : {}),
      ...(normMethod(x.method) === 'angles' && normReports(x.reports)
        ? { reports: normReports(x.reports) } : {}),
      /* El tablero viaja en la cinemática del archivo; uno anterior a la
         conversión no lo puede traer —la clave es posterior a 2.2—, y si lo
         trajera se descarta como el `cmd`: la pieza adopta el tablero de
         ahora, que es lo que hacía antes de que existiera. */
      ...(!legacy && normMethod(x.method) === 'angles' && normBoard(x.board)
        ? { board: normBoard(x.board) } : {}),
    })),
    anchor: d.anchor || 'start',
    variants,
    ref: d.ref || (variants.length ? variants[0].id : null),
    // claves opcionales: un archivo sin ellas abre igual que siempre
    place: { ...PLACE_DEFAULT, ...(d.place || {}) },
    placeFrame: d.placeFrame === 'base' ? 'base' : 'world',
    /* sin la clave (archivo viejo) las cotas eran 'piece': se devuelve así y
       applyDoc() las pasa al taller. Los puntos de medición no se guardan
       (son borrador), así que su 'piece' viejo es simplemente el taller. */
    marksFrame: d.marksFrame === 'world' || d.marksFrame === 'base' ? d.marksFrame : 'piece',
    ptsFrame: d.ptsFrame === 'base' ? 'base' : 'world',
    marks: (d.marks || []).map((m, i) => ({
      id: `mk${i + 1}`,
      name: m.name || `P${i + 1}`,
      color: safeColor(m.color),
      visible: m.visible !== false,
      x: +m.x || 0, y: +m.y || 0, z: +m.z || 0,
    })),
    /* El RUMBO se deja como venga y no se topa a 0: `undefined` significa «este
       archivo es anterior al rumbo», y quien lo resuelve es `setPedestals()`,
       apuntando la cuna una vez contra la barra. Toparlo aquí borraría la
       diferencia entre «no lo traía» y «lo traía a cero», que son dos fixtures
       distintos. Ver SCHEMA_COMPAT. */
    fixture: (d.fixture || []).map((f, i) => ({
      id: `pd${i + 1}`,
      name: f.name || `Ped ${i + 1}`,
      visible: f.visible !== false,
      x: +f.x || 0, y: +f.y || 0, h: +f.h || 0,
      tilt: +f.tilt || 0, yaw: f.yaw === undefined ? undefined : +f.yaw || 0,
      pad: +f.pad || 0,
    })),
    datums: (Array.isArray(d.datums) ? d.datums : [])
      .map((x, i) => normDatum(x, `dt${i + 1}`, `D${i + 1}`)),
    pins: (d.pins || []).map((p, i) => ({
      id: `pn${i + 1}`,
      name: p.name || `Pin ${i + 1}`,
      visible: p.visible !== false,
      hold: p.hold !== false,
      x: +p.x || 0, y: +p.y || 0,
      h: +p.h || PIN_DEFAULT.h, dia: +p.dia || PIN_DEFAULT.dia,
      /* Un archivo anterior a estos campos abre con 0, que es el pin a plomo,
         apoyado en la mesa y con el lado leído de la geometría: como se
         comportaba cuando se guardó. */
      tilt: +p.tilt || 0, yaw: +p.yaw || 0, z: +p.z || 0,
      side: p.side > 0 ? 1 : p.side < 0 ? -1 : 0,
    })),
    /* Un archivo anterior a los pines abre con el amarre APAGADO, que es como
       se comportaba cuando se guardó. */
    restraint: { ...RESTRAINT_DEFAULT, ...(d.restraint || {}) },
    /* Un archivo anterior a la carga abre con la carga APAGADA, que es como se
       comportaba cuando se guardó. */
    load: normLoad(d.load),
    mat: normMat(d.mat),
    tweak: (d.tweak || []).map(t => ({
      angle: +t.angle || 0, rot: +t.rot || 0, feed: +t.feed || 0,
    })),
    /* sin `plan`, plano vacío: el CAD no dice nada y cada pieza se compara
       contra su tablero, que es lo que hacía antes de que existiera */
    plan: normPlan(d.plan),
    /* sin `bow`, sin pandeo: la barra recta, como antes de que existiera */
    bow: normBow(d.bow),
    extras: normExtras(d, Math.max(model.bends.length, ...variants.map(v => v.base.bends.length)),
      (variants.find(v => v.id === d.ref) || variants[0])?.base.bends.length ?? model.bends.length),
    /* null = el archivo no dijo nada: no se pisa la preferencia actual */
    ui: d.ui ? { theme: d.ui.theme || null, lang: d.ui.lang || null,
                 mode: d.ui.mode || null,
                 ptStyle: d.ui.ptStyle ? normPtStyle(d.ui.ptStyle) : null,
                 view: normView(d.ui.view) } : null,
  };
}
