/* =========================================================================
   LA CARGA — la pieza deja de flotar donde la deja la cinemática y se cae
   contra lo que tenga debajo y al lado.

   POR QUÉ ESTO NO ES `engine/pins.ts` OTRA VEZ. El amarre resuelve un problema
   GEOMÉTRICO: los pines están puestos, la barra tiene que tocarlos, ¿qué forma
   toma? En ese problema no hay fuerzas —hay contactos que se cierran— y por eso
   la forma no depende del material (ver la cabecera de pins.ts). Aquí hay una
   FUERZA: el peso propio de la barra, o un empuje que alguien quiere probar. Y
   con una fuerza cambian tres cosas de golpe:

   · **E deja de cancelarse.** Con una carga, la forma sí depende del material:
     una barra de aluminio se cuelga tres veces más que una de acero. Es la
     diferencia práctica más grande entre este archivo y el del amarre, y hay
     una prueba dedicada a ella.
   · **Un apoyo EMPUJA pero no TIRA.** El amarre cierra el contacto por los dos
     lados: si un doblez aleja la barra de un pin, el solver la trae de vuelta,
     porque ahí un contacto es una igualdad. Con carga eso es falso —un poste no
     tiene imán— así que aquí los contactos son UNILATERALES: solo trabajan
     cuando la barra se les mete dentro. Que la pieza se separe de un pin es una
     respuesta legítima, y saber si la gravedad la devuelve a él o no es
     justamente la pregunta.
   · **Los PEDESTALES entran en la cuenta.** Sin fuerzas no sostienen nada y por
     eso el amarre los ignora. Con peso son lo único que impide que la pieza se
     vaya hacia la mesa.

   LO QUE SE MINIMIZA es la energía potencial total:

       Φ(u) = ½·Σ Kᵢ·uᵢ²  −  Σ Fₘ·(pₘ·d̂)  +  ½·κ·Σ ⟨−gapᶜ⟩²
              └ elástica ┘   └── la carga ──┘   └─ los apoyos ─┘

   El mínimo de Φ es el equilibrio: es la misma cuenta que hacer la suma de
   fuerzas, escrita de la forma en la que un solver la puede seguir. Las
   incógnitas `u` son las mismas del amarre —lo que cede cada estación— así que
   la forma que sale sigue siendo una pieza que la cadena cinemática sabe
   describir, y no una nube de puntos.

   EL PUNTO CIEGO, y hay que decirlo antes de que alguien lea un número: las
   incógnitas son los CODOS DE LAS ESTACIONES. Un tramo recto no tiene ninguna,
   así que en este modelo **una recta no se cuelga por el medio**. Eso no
   significa que no se cuelgue: significa que esa parte la da `engine/sag.ts`,
   que es una cuenta aparte y que la pestaña del fixture enseña al lado. Las dos
   miran cosas distintas de la misma barra y NO se suman: aquí se ve hacia dónde
   se va la pieza entera y contra qué apoyos acaba apretando; allí, cuánto se
   hunde un vano por su cuenta.

   Y LO QUE ESTO SIGUE SIN SER: elementos finitos. La rigidez de una estación se
   toma como `EI/L` —la energía de un codo repartido en su tramo libre— que para
   una ménsula cargada es unas cuatro veces más blanda que la exacta. El número
   que sale da el ORDEN y la DIRECCIÓN, no una flecha certificada. Cuando llegue
   el escaneo del punto A.5 con la pieza montada, esto se contrasta contra ella.
   ========================================================================= */
import { Matrix4, Vector3 } from 'three';
import { solveDense, D2R, clamp } from './math.ts';
import { buildPath, fk, axisAngles, PATH_SEG } from './kinematics.ts';
import { pedestalFit, pedestalGap, cradleBox, placePath } from './fixture.ts';
import { sampleAt } from './path.ts';
import { lineLoad } from './sag.ts';
import { sectionI, sectionIBend } from './section.ts';
import {
  MAT_DEFAULT, RESTRAINT_DEFAULT, ROT_STIFF_FAC, pinFit, restrain, restrainedFree,
  stationSpans, withDelta, gapAt, kinksOf, elasticReport, contactDrift, CONTACT_PASSES,
  worstPenetration, clashes,
} from './pins.ts';
import type { Restrained, Clash } from './pins.ts';
import type {
  Model, PathSample, Section, Pin, Pedestal, Mat, Restraint, Load,
} from '../types.ts';

export const LOAD_DEFAULT: Readonly<Load> = Object.freeze({
  /** apagada por defecto, como el amarre y por el mismo motivo: con la carga
   *  quitada el programa da EXACTAMENTE lo de antes, y hay prueba de ello */
  on: false,
  /** múltiplo de la gravedad. 1 = el peso de verdad. 2 = a ver qué aguanta */
  g: 1,
  /** hacia dónde tira. Abajo mientras nadie diga otra cosa */
  dx: 0, dy: 0, dz: -1,
  /** empuje extra en la punta libre, N. Es el dedo con el que uno prueba si la
   *  pieza se mueve, puesto donde más se nota */
  tip: 0,
  /** mordaza: el primer extremo empotrado, que es lo que hizo siempre. Ver
   *  `Load.hold` y la sección «MORDAZA O LIBRE» más abajo */
  hold: 'clamp',
});

/** Cuánto más rígido es el muelle de contacto que la barra.
 *
 *  Un apoyo de verdad es rígido y la barra no se le mete dentro; aquí se
 *  modela con un muelle que solo empuja, porque una desigualdad dura no se
 *  puede derivar y un muelle sí. κ se saca de la rigidez de la propia pieza
 *  (`E·I/L³`) multiplicada por esto, y la cuenta tiene una propiedad que
 *  conviene conocer: **el número de condición del sistema sale igual a esta
 *  constante**, sin depender del tamaño de la pieza —las L se cancelan— así que
 *  1e5 deja penetraciones de micras y quince cifras de margen en doble
 *  precisión. Lo que de verdad se hunde se enseña (`pene`): si eso crece, el
 *  muelle se quedó corto y el número hay que mirarlo con recelo. */
export const CONTACT_K = 1e5;

/** Hasta dónde se considera que un apoyo puede llegar a tocar, mm.
 *
 *  El contacto se congela con la pieza SIN cargar, igual que en el amarre. Un
 *  poste a medio metro de la barra no es un candidato: ni la va a tocar, ni la
 *  linealización del contacto valdría si la tocara. Y si la pieza de verdad se
 *  mueve veinte milímetros, esto ya no es un problema de pequeñas deformaciones
 *  y el número no se puede defender de todos modos. */
export const REACH = 20;

/** A partir de cuántos dobleces asentar la pieza deja de ser instantáneo.
 *
 *  No es un límite: el solver sigue resolviendo por encima de esto y la cifra
 *  que da es igual de buena. Es lo que hay que DECIR antes de que alguien crea
 *  que el programa se coló. Medido el 2026-09-19 en `tools/demo_escala.mjs`,
 *  sobre una barra de ~1.8 m y contra el presupuesto de 250 ms de la casa:
 *
 *      15 dobleces → 49 ms      30 → 134 ms      34 → 954 ms      60 → 16 s
 *
 *  Lo que se dispara es la CONVERGENCIA —de 3–4 vueltas a 17 y a 100— porque los
 *  contactos se encienden y se apagan durante la búsqueda. Y manda el NÚMERO de
 *  dobleces, no lo juntos que vayan: con 30 fijos y la barra estirada de 1.0 a
 *  4.6 m, el coste se queda entre 141 y 222 ms. Por eso el umbral cuenta
 *  estaciones y no mira ni el largo ni el avance.
 *
 *  30 y no 34 porque 30 es la última cifra medida DENTRO del presupuesto: el
 *  aviso tiene que salir antes de que se note, no cuando ya se notó.
 *
 *  CON LA CARGA EN «LIBRE» CUESTA MÁS, y esto no lo cubre: medido el
 *  2026-11-10 sobre la demo (15 dobleces) con siete pedestales sembrados, la
 *  mordaza resuelve en 45–70 ms y la pieza suelta en 65–320 ms según el
 *  fixture —240 ms el sembrado, 320 ms con el último pedestal bajado un
 *  milímetro—. Lo caro no son las tres incógnitas de más, que mueven la
 *  trayectoria sin reconstruirla, sino que la búsqueda directa se rinde y
 *  hay que ir por la rampa. Ver «MORDAZA O LIBRE» y el bloque de pruebas del
 *  mismo nombre en test_motor.js. */
export const LOAD_SLOW_BENDS = 30;

/** Cuánto tiene que bajar el gradiente para dar la búsqueda por terminada.
 *
 *  RELATIVO al del primer paso, y ahí está todo el asunto: el gradiente viaja
 *  en N·mm/grado, así que su tamaño depende del peso de la pieza y de su
 *  largo. Un umbral absoluto —que es lo que había— no significa lo mismo para
 *  una pletina de medio kilo que para una barra de veinte, y dejaba `ok` al
 *  revés: truncar por iteraciones decía «bien» y converger decía «mal». */
export const GRAD_TOL = 1e-4;

/** Y el suelo, para que una pieza sin carga apreciable no gire en vano. */
const GRAD_ABS = 1e-9;

/** El otro criterio: un paso aceptado más pequeño que esto, en grados, no mueve
 *  nada que nadie pueda medir —1e-5° sobre un metro de brazo son 0.17 µm, menos
 *  de lo que se hunde un contacto— y la búsqueda terminó aunque el gradiente
 *  numérico, que sale de diferencias finitas, no siga bajando. */
const STEP_TOL = 1e-5;

/** Por debajo de esto, un contacto no se entera de que las estaciones se
 *  mueven: su hueco no cambia con NINGUNA incógnita. Ver `pinBlind`. */
const BLIND_J = 1e-6;

/** Sanea una carga venida de un archivo. Mismo trato que `normLims()`: lo que
 *  no se entienda vuelve al valor de fábrica en vez de envenenar el solver. */
export function normLoad(o: Partial<Load> | null | undefined): Load {
  const n = (v: unknown, d: number, lo: number, hi: number): number => {
    const x = typeof v === 'string' ? parseFloat(v) : (v as number);
    return isFinite(x) ? clamp(x, lo, hi) : d;
  };
  const l = o || {};
  const out: Load = {
    on: !!l.on,
    g: n(l.g, 1, 0, 20),
    dx: n(l.dx, 0, -1, 1), dy: n(l.dy, 0, -1, 1), dz: n(l.dz, -1, -1, 1),
    /* el empuje de prueba se topa: mil newton son cien kilos colgando de la
       punta, y por encima de eso nada de este modelo sigue siendo elástico */
    tip: n(l.tip, 0, -1000, 1000),
    /* Lo que no sea exactamente 'free' es mordaza: un archivo de antes de la
       opción no la trae, y así se comportaba. */
    hold: l.hold === 'free' ? 'free' : 'clamp',
  };
  /* Una dirección nula no es «sin carga», es una división por cero esperando:
     se cae a la gravedad, que es lo que el campo quiere decir el 99% de las
     veces. */
  if (!out.dx && !out.dy && !out.dz) out.dz = -1;
  return out;
}

/** La dirección de la carga, unitaria. */
export function loadDir(l: Load): Vector3 {
  const v = new Vector3(+l.dx || 0, +l.dy || 0, +l.dz || 0);
  return v.lengthSq() < 1e-12 ? new Vector3(0, 0, -1) : v.normalize();
}

/** Lo que devuelve `settle()`: todo lo del amarre, más lo que la carga añade. */
export type Settled = Restrained & {
  /** reacción de cada PIN, N, en el orden de la lista de pines. 0 = ese pin no
   *  está tocando: la pieza se le separó, que es una respuesta y no un fallo */
  pinN: number[];
  /** reacción de cada PEDESTAL, N, en el orden de la lista del fixture */
  pedN: number[];
  /** lo que más se hundió un apoyo dentro de la barra, mm. Es el error del
   *  muelle de contacto: si esto se acerca a la tolerancia, κ se quedó corto */
  pene: number;
  /** cuánto se movió el PI que más, contra la pieza libre, mm */
  drop: number;
  /** cuál es ese PI, o −1 */
  dropAt: number;
  /** lo que pesa la pieza —más el empuje de punta— en newton */
  weight: number;
  /** cuánto de ese peso llevan los apoyos, N, proyectado contra la carga */
  carried: number;
  /** y cuánto se queda aguantando la RAÍZ: la mordaza, el primer extremo.
   *
   *  Es el número que contesta «¿me hacen falta más pedestales?». Si los apoyos
   *  no llevan casi nada, la pieza está colgando de su propio extremo y lo que
   *  se ve en pantalla es una pieza en voladizo, no una pieza montada. */
  root: number;
  /** ¿falta material para poder decir un número? */
  noMat: boolean;
  /** ¿la pieza no tiene NINGUNA incógnita con la que ceder?
   *
   *  Una barra recta no tiene estaciones, así que este modelo no la puede
   *  colgar: lo que pesa sí se sabe —y se dice—, pero el reparto entre apoyos
   *  no. Es el PUNTO CIEGO de la cabecera, puesto en un campo para que la
   *  pantalla lo pueda decir en vez de enseñar ceros. */
  noDof: boolean;
  /** por cada PIN, ¿su reacción es indeterminable?
   *
   *  Un apoyo que cae en un tramo recto antes del primer doblez no se mueve por
   *  mucho que cedan las estaciones: su hueco no depende de ninguna incógnita.
   *  Lo que salga ahí no es una reacción resuelta —es la interferencia con la
   *  que se dibujó la pieza— así que se pone a cero, se saca de la suma y se
   *  marca aquí. Un 0 N en verde diría «este apoyo sobra», que es lo contrario
   *  de «este apoyo no se puede juzgar». */
  pinBlind: boolean[];
  /** lo mismo para cada PEDESTAL */
  pedBlind: boolean[];
  /** los apoyos que se quedaron metidos dentro de la barra más de la tolerancia,
   *  el peor primero. Vacío = la pieza cabe en el fixture. Ver `clashes()` */
  clash: Clash[];
  /** el ASENTAMIENTO como sólido rígido, en coordenadas del taller: la
   *  `Matrix4` (16 elementos, por columnas, como `Matrix4.elements`) que hay
   *  que aplicar DESPUÉS de `place` para que la forma `model` quede donde la
   *  carga la deja. Identidad con mordaza, que no se asienta. Ver
   *  `rigidMatrix()` y la sección «MORDAZA O LIBRE» */
  rigid: number[];
  /** cuánto bajó por asentarse el punto de la barra que más bajó, mm, en la
   *  dirección de la carga. Solo el sólido rígido: lo que cede cada estación
   *  va en `drop`. 0 con mordaza */
  rigidDrop: number;
  /** con «libre», ¿la pieza se CAERÍA? Menos apoyos de los que hacen falta
   *  para sostenerla —uno solo, o todos en línea con el peso fuera— y el
   *  asentamiento no tiene equilibrio: la búsqueda se iría a buscarlo a metros.
   *  Entonces se devuelve la cuenta CON MORDAZA y esto puesto, para que la
   *  pantalla lo diga en vez de enseñar números de una pieza volando */
  unstable: boolean;
};

/** Los 16 elementos de la identidad, la `rigid` de todo lo que no se asienta. */
const IDENT = Object.freeze(new Matrix4().elements.slice()) as readonly number[];

/** La transformación del asentamiento como `Matrix4`. Va DESPUÉS de `place`:
 *  `placePath(rigidMatrix(r).multiply(P), s)` es la pieza donde la carga la
 *  deja, si `P` es la matriz con la que se le pasó `place` a `settle()`. */
export const rigidMatrix = (r: Pick<Settled, 'rigid'>): Matrix4 =>
  new Matrix4().fromArray(r.rigid && r.rigid.length === 16 ? r.rigid : IDENT as number[]);

/** Un contacto candidato, congelado con la pieza sin cargar. */
type Touch = {
  /** ¿es un pin? Si no, es un pedestal */
  pin: boolean;
  /** su índice en la lista de pines o en la de pedestales */
  k: number;
  /** dónde toca a lo largo de la barra, mm */
  s: number;
  /** dónde toca a lo largo del PIN: 0 base, 1 punta */
  t: number;
  /** dirección del contacto en el marco de la sección; ver `PinFit.local` */
  local: [number, number];
};

/** El resultado sin carga, con los campos de la carga a cero.
 *
 *  `weight` es la excepción y va aparte: lo que pesa la pieza no depende de que
 *  el solver tenga algo que resolver. Una recta de 1700 mm pesa 21.6 N tanto si
 *  este archivo sabe repartirlos como si no. */
function noLoad(r: Restrained, nPin: number, nPed: number, noMat: boolean,
                weight = 0, noDof = false): Settled {
  return {
    ...r,
    pinN: new Array<number>(nPin).fill(0), pedN: new Array<number>(nPed).fill(0),
    pinBlind: new Array<boolean>(nPin).fill(noDof),
    pedBlind: new Array<boolean>(nPed).fill(noDof),
    pene: 0, drop: 0, dropAt: -1, weight, carried: 0, root: weight, noMat, noDof,
    clash: [], rigid: IDENT.slice(), rigidDrop: 0, unstable: false,
  };
}

/** Lo que se hunde un apoyo dentro de la barra: la parte negativa del hueco. */
const pen = (g: number): number => (g < 0 ? -g : 0);

/** El problema de equilibrio ya planteado: lo que leen el bucle y las
 *  reacciones.
 *
 *  `settle()` eran trescientas líneas con tres trabajos seguidos —qué apoyos
 *  cuentan, la búsqueda del mínimo y el reparto de fuerzas— que compartían una
 *  docena de variables locales. Partidas sin esto, cada función pedía diez
 *  parámetros sueltos; con esto, lo que cambia entre ellas se ve en la firma y
 *  lo que no cambia viaja junto. */
type Problem = {
  model: Model; sec: Section; pins: Pin[]; peds: Pedestal[]; opt: Restraint;
  place: (s: PathSample[]) => PathSample[];
  doRot: boolean; nu: number;
  /** rigidez de cada incógnita, N·mm/grado² */
  K: number[];
  /** muelle de contacto, N/mm */
  kap: number;
  dir: Vector3;
  /** los apoyos candidatos, congelados con la pieza sin cargar */
  cs: Touch[];
  gapOf: (p: PathSample[], c: Touch) => number;
  potential: (p: PathSample[]) => number;
  phi: (u: number[], p: PathSample[]) => number;
  /** la pieza colocada para unas incógnitas `u`. Con mordaza es
   *  `place(buildPath(withDelta(model, u)))`, la cuenta de siempre; con
   *  «libre» lleva además el asentamiento rígido de las tres últimas */
  shape: (u: number[]) => PathSample[];
  /** cuántas de las incógnitas, al final de `u`, son del sólido rígido: 0 con
   *  mordaza, 3 con «libre» */
  nr: number;
};

/** Los apoyos que pueden llegar a tocar.
 *
 *  Congelados con la pieza sin cargar, y a diferencia del amarre SIN filtrar por
 *  hueco: la gracia de tener una carga es que la pieza puede caer hacia un apoyo
 *  que ahora mismo no toca. Lo que sí se filtra es lo que está fuera de alcance
 *  (ver REACH).
 *
 *  @param keep  los de la pasada anterior. Siguen siendo candidatos aunque la
 *               barra se haya alejado más de REACH: se midió que, sin esto, un
 *               pedestal que la pasada anterior dejaba 95 mm por debajo salía de
 *               la lista, y la siguiente devolvía la barra 20 mm DENTRO de él sin
 *               nadie que lo impidiera. Con la lista creciendo, las pasadas
 *               dejan de oscilar entre dos formas. */
function touches(path0: PathSample[], sec: Section, pins: Pin[], peds: Pedestal[],
                 opt: Restraint, keep: Touch[] = []): Touch[] {
  const cs: Touch[] = [];
  const kept = (pin: boolean, k: number): boolean => keep.some(c => c.pin === pin && c.k === k);
  if (opt.on) pins.forEach((pin, k) => {
    if (!pin.hold) return;
    const f = pinFit(path0, sec, pin);
    if (!f || !f.reach || (f.gap > REACH && !kept(true, k))) return;
    cs.push({ pin: true, k, s: f.s, t: f.t, local: f.local });
  });
  peds.forEach((ped, k) => {
    const f = pedestalFit(path0, sec, ped);
    /* `over` y no el hueco: un pedestal al que la barra no le pasa por encima
       no la va a sostener por mucho que esté a la altura justa. Y eso vale
       también para los de `keep`: si la barra se ha ido de lado, ya no pisa. */
    if (!f || !f.over || (f.gap > REACH && !kept(false, k))) return;
    cs.push({ pin: false, k, s: f.s, t: 0, local: [0, 0] });
  });
  return cs;
}

/** Lo que devuelve la búsqueda: dónde quedó la pieza y si llegó a un mínimo. */
type Equilibrium = {
  u: number[]; P: PathSample[]; it: number; stuck: boolean;
  /** por contacto de `cs`, ¿su hueco no depende de ninguna incógnita? */
  blind: boolean[];
};

/** El bucle: Newton amortiguado sobre Φ.
 *
 *  El jacobiano de los contactos y el gradiente de la carga salen de las MISMAS
 *  trayectorias perturbadas, así que la carga no cuesta ni una construcción más
 *  que el amarre.
 *
 *  Más pasos que el amarre a propósito: ahí los contactos son los que son, aquí
 *  se encienden y se apagan durante la búsqueda —la pieza se despega de un pin y
 *  se apoya en otro— y eso pide iteraciones. */
function equilibrium(pb: Problem, path0: PathSample[], u0: number[] | null): Equilibrium {
  const { opt, nu, nr, K, kap, cs, gapOf, potential, phi, shape } = pb;
  /* Desde cero en la primera pasada; en las siguientes, desde lo que ya cedió
     cada estación, con `path0` construida sobre ese mismo `u0`. */
  const u = u0 ? u0.slice() : new Array<number>(nu).fill(0);
  let P = path0;
  let F = phi(u, P);
  /** El paso con el que se perturba cada incógnita para sacar el jacobiano por
   *  diferencias hacia delante, grados.
   *
   *  ERA 0.02 HASTA EL 2026-09-18, y no por gusto: con el apoyo medido EN
   *  PLANTA el hueco tenía un codo —bajo un tramo empinado la pendiente se
   *  doblaba antes de una milésima de grado—, así que un paso fino leía la rama
   *  local del codo y la búsqueda se metía dentro de los apoyos. Medido
   *  entonces: de 0.02° a 1e-4° el reparto saltaba de 9.78/13.89 N a
   *  60.29/−36.62 N con 7.1 µm de penetración. El paso gordo era una venda.
   *
   *  Con el apoyo medido contra la CARA de la cuna el codo no está, y entonces
   *  afinar hace lo que tiene que hacer. Medido sobre la demo con siete
   *  pedestales: 0.02° da 25.83/−2.15 N sin converger en 12 vueltas, y 2e-4°
   *  da 26.84/−3.17 N con `ok=true` en CUATRO. De 2e-4 a 2e-5 no se mueve ni
   *  una centésima, o sea que la cifra ya no depende del paso, que era
   *  exactamente lo que FIS-10b pedía demostrar. */
  const H = 2e-4;
  /** por debajo de esto el signo del hueco es ruido: ver `aprieta` */
  const CONTACT_EPS = 1e-9;          // mm
  const maxIt = Math.max(2, 2 * Math.max(1, opt.iters));
  /* `stuck` empieza PUESTO y solo lo quita haber llegado a un mínimo. Al revés
     —que es como estaba— agotar las iteraciones sin converger salía como «bien»
     por no haber pasado por ninguna rama que lo desmintiera. */
  let it = 0, stuck = true, gRef = 0;
  /* Qué contactos no dependen de ninguna incógnita. Se decide en la primera
     vuelta, con el jacobiano que ya está calculado, y no cambia después: la
     estructura de la pieza es la que es. */
  const blind = cs.map(() => false);
  for (; it < maxIt; it++) {
    const g0 = cs.map(c => gapOf(P, c));
    const V0 = potential(P);
    const dV: number[] = [];
    const J: number[][] = [];
    for (let j = 0; j < nu; j++) {
      const up = [...u];
      up[j] += H;
      const pp = shape(up);
      dV.push((potential(pp) - V0) / H);
      J.push(cs.map((c, k) => (gapOf(pp, c) - g0[k]) / H));
    }
    /* Un apoyo cuyo hueco no se mueve con NINGUNA incógnita es un apoyo que
       este modelo no puede juzgar: está en un tramo rígido, típicamente antes
       del primer doblez. No hay nada que resolver ahí y lo que se lea es la
       interferencia de partida, no una reacción. */
    if (!it) cs.forEach((_, k) => { blind[k] = J.every(row => Math.abs(row[k]) <= BLIND_J); });

    /* Lo que no depende de contra qué se choque: el muelle de las estaciones y
       la carga. */
    const grad0 = K.map((k, i) => k * u[i] + dV[i]);

    /* El gradiente COMPLETO en el punto actual: lo de arriba MÁS lo que aportan
       los apoyos que de verdad están apretando. Los dos términos o ninguno —en
       el equilibrio se cancelan entre sí, y mirar solo el primero es medir
       cuánto empuja el peso, que no baja nunca por mucho que la búsqueda
       converja. Ese era el error del criterio anterior. */
    const gradWith = (act: boolean[]): number[] => {
      const g = grad0.slice();
      for (let k = 0; k < cs.length; k++) {
        if (!act[k]) continue;
        for (let i = 0; i < nu; i++) g[i] += kap * g0[k] * J[i][k];
      }
      return g;
    };
    /* TOCA EL QUE ESTÁ A CERO, no solo el que ya está metido, y ese `1e-9` no
       es una holgura física: es la frontera por debajo de la cual el SIGNO del
       hueco es ruido de coma flotante y no información. Un fixture recién
       sembrado deja los huecos en ±1e-14 mm; preguntando `g <= 0`, cinco de los
       siete pedestales de la demo entraban como activos y dos no, repartidos
       por el signo del último bit. Con ese arranque el paso de Newton sale de
       un problema que no es el que hay, la búsqueda no encuentra bajada ni
       partiendo el paso ocho veces, y `settle` devolvía CERO iteraciones: la
       pieza entera colgando de la mordaza —23.67 N— con siete apoyos debajo
       tocándola y llevando 0.00 N.

       Un picómetro de hueco son 6e-6 N con κ = 6.16 N/µm, o sea que dar por
       tocado lo que está a menos de eso no mueve ninguna cifra que nadie pueda
       medir; lo que sí mueve es que el conjunto activo deje de depender del
       ruido. Con el tope puesto, la demo sembrada resuelve 25.44 N en los
       apoyos y −1.77 N en la mordaza. */
    const aprieta = g0.map((g, k) => g <= CONTACT_EPS && !blind[k]);
    const gn = Math.max(...gradWith(aprieta).map(Math.abs));
    if (!it) gRef = gn;
    /* Criterio primero: el gradiente bajó lo que tenía que bajar. */
    if (gn <= GRAD_ABS + GRAD_TOL * gRef) { stuck = false; break; }

    /* Y AHORA EL CONTACTO, que es el único sitio delicado de todo esto.
       Un apoyo activo aporta ½·κ·(gap₀ + J·Δ)², o sea gradiente `κ·gap₀·J` y
       hessiano `κ·JJᵀ`. Las DOS mitades o ninguna: con el hessiano puesto y el
       gradiente a cero, el paso sale frenado por un muro que todavía no está
       ahí y la pieza avanza una milésima por iteración sin llegar nunca a
       tocar. Se vio en el banco, con un pin a diez milímetros y la pieza
       quedándose a ocho micras de donde estaba.
       Qué apoyos están activos hay que ADIVINARLO, porque uno que aún no toca
       puede tocar después de este paso. Sin adivinarlo pasa lo contrario y es
       peor: el paso de Newton sale como si el apoyo no existiera, la pieza
       «vuela» dos milímetros dentro del pedestal, la energía del muelle se
       dispara y la búsqueda se rinde sin haberse movido — cero iteraciones y un
       tope justo debajo de la punta sin enterarse.
       Dos pasadas: se tantea con los que ya aprietan, se mira a cuáles LLEGARÍA
       ese tanteo, y se vuelve a resolver contándolos. Cuesta una eliminación
       densa más y ni una construcción de trayectoria, que es lo caro. */
    const solveWith = (act: boolean[]): number[] | null => {
      const g = gradWith(act);
      const A: number[][] = [];
      const b: number[] = [];
      for (let i = 0; i < nu; i++) {
        const row = new Array<number>(nu).fill(0);
        for (let k = 0; k < cs.length; k++) {
          if (!act[k]) continue;
          for (let j = 0; j < nu; j++) row[j] += kap * J[i][k] * J[j][k];
        }
        row[i] += K[i] * (1 + Math.max(1e-3, opt.damp));
        A.push(row);
        b.push(-g[i]);
      }
      return solveDense(A, b);
    };
    const tanteo = solveWith(aprieta);
    if (!tanteo) break;
    const llega = g0.map((g, k) => {
      if (aprieta[k]) return true;
      if (blind[k]) return false;
      let gp = g;
      for (let j = 0; j < nu; j++) gp += J[j][k] * tanteo[j];
      return gp <= 0;
    });
    const step = llega.some((v, k) => v !== aprieta[k]) ? solveWith(llega) : tanteo;
    if (!step) break;
    /* Paso topado, como en el amarre: más de 5° de golpe no es elasticidad. */
    const big = Math.max(...step.map(Math.abs));
    let f = big > 5 ? 5 / big : 1;
    /* Búsqueda simple: si el paso sube la energía, se parte por la mitad. Un
       mínimo de energía no se puede «pasar de largo» sin que Φ suba, así que
       esto es el criterio y no una heurística. */
    let done = false;
    for (let back = 0; back < 8; back++) {
      const un = u.map((v, i) => v + step[i] * f);
      const pn = shape(un);
      const Fn = phi(un, pn);
      if (Fn <= F) {
        for (let i = 0; i < nu; i++) u[i] = un[i];
        P = pn; F = Fn; done = true;
        break;
      }
      f /= 2;
    }
    /* CON «LIBRE», UN SEGUNDO INTENTO SOLO CON EL SÓLIDO RÍGIDO antes de
       rendirse. El hueco contra una cuna no es suave del todo: la búsqueda del
       punto más cercano toma el marco de la sección del principio de cada
       tramo de la polilínea, así que al rodar una estación el mínimo puede
       saltar de tramo y el hueco con él —medido sobre la demo sembrada: 14 µm
       por una cienmilésima de grado de rodado, con una cuna justo bajo el
       primer doblez—. Con el muelle de contacto entero ese salto vale más que
       lo que el paso gana, y el paso de Newton no baja Φ ni partido ocho veces.
       Moviendo SOLO la pieza entera no cambia ningún marco, y eso es casi
       siempre lo que falta para que el peso quede en los apoyos: sin esto, la
       demo con el último pedestal bajado un milímetro se quedaba con 4.5 N
       que no llevaba nadie. */
    if (!done && nr) {
      const g = gradWith(llega);
      const A: number[][] = [];
      const b: number[] = [];
      for (let i = nu - nr; i < nu; i++) {
        const row = new Array<number>(nr).fill(0);
        for (let k = 0; k < cs.length; k++) {
          if (!llega[k]) continue;
          for (let j = nu - nr; j < nu; j++) row[j - nu + nr] += kap * J[i][k] * J[j][k];
        }
        row[i - nu + nr] += K[i] * (1 + Math.max(1e-3, opt.damp));
        A.push(row);
        b.push(-g[i]);
      }
      const sr = solveDense(A, b);
      if (sr) {
        const bigR = Math.max(...sr.map(Math.abs));
        let fr = bigR > 5 ? 5 / bigR : 1;
        for (let back = 0; back < 8 && !done; back++) {
          const un = u.slice();
          for (let j = 0; j < nr; j++) un[nu - nr + j] += sr[j] * fr;
          const pn = shape(un);
          const Fn = phi(un, pn);
          if (Fn <= F) {
            for (let i = 0; i < nu; i++) u[i] = un[i];
            P = pn; F = Fn; done = true;
          } else fr /= 2;
        }
        if (done) continue;
      }
    }
    /* Ni partiendo el paso ocho veces baja la energía, y el gradiente de arriba
       decía que todavía había por dónde bajar.
       AHORA BIEN, ¿a qué escala se rindió? Si el paso que ya no bajaba la
       energía movía MENOS de lo que nadie puede medir, eso no es un problema
       mal condicionado: es el mínimo, y el gradiente sigue diciendo que hay por
       dónde bajar solo porque sale de diferencias finitas y no es exacto. Es el
       mismo criterio de la línea de abajo —`big * f <= STEP_TOL`— aplicado al
       paso al que se RINDIÓ en vez de al que aceptó. Si se rindió con un paso
       grande, entonces sí, eso no es un mínimo y se dice. */
    if (!done) { if (big * f <= STEP_TOL) stuck = false; break; }
    /* Criterio segundo, y el que cierra la mayoría de los casos reales: si el
       paso ACEPTADO mueve menos de lo que nadie puede medir, la búsqueda
       terminó aunque el gradiente —que sale de diferencias finitas con H=0.02°
       y no es exacto— no siga bajando. */
    if (big * f <= STEP_TOL) { stuck = false; break; }
  }
  return { u, P, it, stuck, blind };
}

/** Lo que hay que contar: la reacción de cada apoyo y cuánto peso llevan.
 *
 *  Las reacciones salen del muelle: R = κ·penetración. Es una reacción de
 *  penalización, así que converge a la de verdad conforme κ crece, y por eso
 *  se enseña al lado cuánto se hundió el contacto.
 *
 *  Y la suma se compara con el PESO. Esa comparación es la que contesta la
 *  pregunta del taller: si los apoyos llevan casi todo, la pieza está montada;
 *  si llevan casi nada, está colgando de la mordaza y hacen falta pedestales.
 *  Es también la comprobación de que la cuenta cierra. */
function reactions(pb: Problem, P: PathSample[], blind: boolean[]
): Pick<Settled, 'pinN' | 'pedN' | 'pinBlind' | 'pedBlind' | 'pene' | 'carried'> {
  const { pins, peds, kap, dir, cs, gapOf } = pb;
  const pinN = new Array<number>(pins.length).fill(0);
  const pedN = new Array<number>(peds.length).fill(0);
  const pinBlind = new Array<boolean>(pins.length).fill(false);
  const pedBlind = new Array<boolean>(peds.length).fill(false);
  let pene = 0, carried = 0;
  for (let ci = 0; ci < cs.length; ci++) {
    const c = cs[ci];
    /* Los ciegos no suman: ni a su casilla, ni a lo que llevan los apoyos, ni a
       la penetración. Lo que se sabe de ellos es que no se sabe. */
    if (blind[ci]) { (c.pin ? pinBlind : pedBlind)[c.k] = true; continue; }
    const q0 = pen(gapOf(P, c));
    if (q0 <= 0) continue;
    if (q0 > pene) pene = q0;
    const R = kap * q0;
    if (c.pin) {
      pinN[c.k] += R;
      /* El pin empuja a lo largo de la dirección de contacto, que gira con la
         barra: se reconstruye en el marco de la sección igual que en gapAt(). */
      const q = sampleAt(P, c.s);
      const n = q.y.clone().multiplyScalar(c.local[0]).addScaledVector(q.z, c.local[1]);
      if (n.lengthSq() > 1e-12) carried += R * n.normalize().dot(dir);
    } else {
      pedN[c.k] += R;
      /* Un pedestal empuja según la NORMAL DE SU CUNA, no «hacia arriba»: el
         hueco se mide contra esa cara (ver `cradleBox()`), así que la fuerza
         del muelle va por ahí. Hasta el 2026-11-10 se sumaba `−R·dir.z`, que es
         lo mismo con la cuna tendida —n = (0, 0, 1) da exactamente `−R·dz`, bit
         a bit— y con la cuna inclinada contaba como carga lo que es empuje de
         lado: una cuna a 30° sostiene cos 30° = 0.87 de lo que empuja, no todo.
         La parte horizontal la aguanta lo que fije la pieza en planta (los
         pines, el rozamiento), que este modelo no reparte. Y si la barra no
         apoya en la cara sino en el CANTO de la cuna, empuja el canto: ver
         `cradlePush()`. */
      carried += -R * cradlePush(peds[c.k], P, c.k, pb).dot(dir);
    }
  }
  return { pinN, pedN, pinBlind, pedBlind, pene, carried };
}

/** Hacia dónde empuja una cuna a la barra: unitario, del pedestal a la pieza.
 *
 *  Es la MISMA dirección que mide `nearestToBox()`, y tiene que serlo: el
 *  muelle empuja según el gradiente del hueco, y contar la fuerza en otra
 *  dirección es descuadrar la suma. Dos casos:
 *
 *  · la barra apoya DENTRO de la cara: la normal de la cuna, `e[2]`;
 *  · la barra apoya en el CANTO —una cuna con la inclinación o el rumbo un
 *    poco cruzados toca por la punta de la chapa—: la recta que va del punto
 *    del canto más cercano al eje de la barra.
 *
 *  Lo segundo no es un detalle: sobre la demo sembrada, tres de los cinco
 *  pedestales que llevan peso tocan por el canto, y con la normal de la cara
 *  la suma vertical salía 21.97 N sobre una pieza de 23.67 asentada en
 *  equilibrio —el 7 % del peso «perdido» entre la cara y el canto—. */
function cradlePush(ped: Pedestal, P: PathSample[], k: number, pb: Problem): Vector3 {
  const box = cradleBox(ped);
  const [u, v, n] = box.e;
  const f = pedestalFit(P, pb.sec, pb.peds[k]);
  if (!f) return n;
  const D = sampleAt(P, f.s).p.clone().sub(box.c);
  const a = u.dot(D), b = v.dot(D);
  if (Math.abs(a) <= box.h[0] && Math.abs(b) <= box.h[1]) return n;
  const ca = clamp(a, -box.h[0], box.h[0]), cb = clamp(b, -box.h[1], box.h[1]);
  D.addScaledVector(u, -ca).addScaledVector(v, -cb);
  return D.lengthSq() > 1e-24 ? D.normalize() : n;
}

/** La rampa del muelle de contacto, en fracciones de κ.
 *
 *  Con la pieza para la que se montó el fixture, la interferencia de partida
 *  son décimas y el muelle entero desde el primer paso funciona: es lo que hacía
 *  siempre y no se toca. Con OTRO modelo encima del mismo fixture la
 *  interferencia son centímetros —medido: 22 mm dentro de un pedestal con un
 *  doblez 4° distinto— y un muelle de 1e5 veces la rigidez de la barra metido de
 *  golpe convierte Φ en un precipicio: el paso de Newton sale disparado, la
 *  búsqueda lo parte ocho veces, no baja, y se rinde con la barra atravesando el
 *  apoyo. Endureciéndolo por escalones, cada uno arranca donde acabó el anterior
 *  y ninguno tiene que saltar el precipicio entero. Solo se usa si sin rampa
 *  quedó algo metido más de la tolerancia. */
const KAP_RAMP = [1e-3, 1e-2, 1e-1, 1];

/** Lo que devuelve el contacto resuelto: el problema tal como quedó planteado
 *  —con los apoyos de la última pasada— y dónde acabó la pieza. */
type Solved = { pb: Problem; eq: Equilibrium; it: number };

/* =========================================================================
   MORDAZA O LIBRE — y por qué hace falta la segunda.

   Las incógnitas de arriba son los codos de las estaciones, y nada más. Eso
   deja el primer extremo de la barra CLAVADO donde lo pone `place`: la pieza
   está empotrada en su raíz, y `root = weight − carried` es lo que aguanta esa
   mordaza. Con el fixture del taller —que tiene mordaza en el primer extremo,
   confirmado el 2026-09-15— es la cuenta correcta y sigue siendo la de fábrica.

   Pero una pieza puesta SIN mordaza sobre unas cunas no hace eso. Primero se
   ASIENTA como un sólido: baja, cabecea y se ladea hasta apoyar en lo que
   tenga debajo, y solo después flecta. Y las dos cosas no son del mismo orden:

   · el asentamiento es de MILÍMETROS: un pedestal un milímetro bajo deja la
     pieza hasta un milímetro más abajo en ese sitio, y cabeceada en proporción;
   · la flecha elástica entre siete pedestales es de MICRAS. Con 40×12 de
     aluminio (w ≈ 0.0127 N/mm, E = 69 GPa, de plano I = 5760 mm⁴), un vano
     biapoyado de 300 mm se cuelga 5wL⁴/384EI ≈ 0.003 mm, y uno de 1000 mm
     ≈ 0.4 mm.

   Con la mordaza, todo lo que un fixture mal nivelado le hace a la pieza tiene
   que salir por los codos de las estaciones, que es pedirle a la barra que se
   doble para tocar lo que, suelta, tocaría moviéndose entera.

   LAS INCÓGNITAS de «libre» son las de mordaza MÁS TRES de sólido rígido,
   aplicadas DESPUÉS de `place`:

       tz   bajar/subir, mm, en la z del taller
       rx   ladearse alrededor de x, grados
       ry   cabecear alrededor de y, grados

   girando alrededor del CENTRO DE MASAS de la pieza colocada y sin cargar.
   Grados como los codos y milímetros como todo lo demás, así que el paso
   topado a 5 de `equilibrium()` sigue significando lo mismo. El giro en planta
   y el desplazamiento horizontal (tx, ty, rz) NO se sueltan, y es a propósito:
   sin rozamiento en el modelo nada los restringe salvo los pines, y una pieza
   en un fixture de verdad la pone en planta quien la monta. Soltarlos sería
   dejar que la regularización de abajo decidiera dónde queda la pieza en la
   mesa, y eso no es física. Por lo mismo, con la carga inclinada (dx o dy
   distintos de cero) la parte horizontal la aguanta esa sujeción en planta y
   sale en `root`.

   LA REGULARIZACIÓN. Un sólido rígido no tiene rigidez: K = 0 en esas tres
   direcciones, y en cualquiera que los apoyos no restrinjan —todas, antes de
   que la pieza toque— el sistema de Newton es singular. Se le pone un muelle
   MUY blando, y su tamaño se elige por lo que cuesta en la respuesta:

       k_t = RIGID_REG · peso / 1 mm          (N/mm)
       k_r = k_t · (ρ · π/180)²               (N·mm/grado²)

   o sea, cada milímetro que la pieza se asienta le roba a los apoyos una
   diezmilésima del peso (`RIGID_REG = 1e-4`), y un grado de giro cuesta lo
   mismo que mover ρ·π/180 mm el punto típico de la barra —`ρ` es el radio de
   giro alrededor del centro de masas—. Sobre la demo (23.7 N): 2.4 mN por
   milímetro, frente a un muelle de contacto de ~6 000 N/mm. El número de
   condición sube de 1e5 (ver CONTACT_K) a κ/k_t ≈ 2.6e6 por apoyo, ~1e7 con
   siete, que en doble precisión sigue dejando nueve cifras de margen.

   CUÁNDO SE CAE. Con menos apoyos de los que hacen falta —uno solo lejos del
   centro de masas, o una fila con el peso a un lado— no hay equilibrio rígido,
   y lo único que para la pieza es el muelle de regularización: diez metros más
   abajo. La búsqueda avanza a pasos topados de 5 mm hasta agotar las vueltas.
   Eso se detecta (`unstable`) y se devuelve la cuenta con mordaza, para no
   enseñar números de una pieza en el aire.
   ========================================================================= */

/** Fracción del peso que le cuesta a los apoyos cada milímetro de
 *  asentamiento: el muelle de regularización del sólido rígido. Ver arriba. */
export const RIGID_REG = 1e-4;

/** A partir de cuánto se da por caída una pieza «libre»: la fracción del peso
 *  que puede quedarse sin llevar nadie (la lleva el muelle de regularización,
 *  o sea nadie) antes de decir que no está apoyada. El 5 % deja sitio al error
 *  del muelle de contacto y a lo que se lleva la regularización —2.4 mN/mm
 *  sobre la demo—, y una pieza que se cae lo supera con mucho. */
const FALL_FRAC = 0.05;

/** El sólido rígido de «libre»: alrededor de qué gira y sus dos muelles. */
type Rig = { C: Vector3; kt: number; kr: number };

/** La matriz de un asentamiento (tz mm, rx y ry grados) alrededor de `C`. */
function rigidAt(C: Vector3, tz: number, rx: number, ry: number): Matrix4 {
  return new Matrix4().makeTranslation(C.x, C.y, C.z + tz)
    .multiply(new Matrix4().makeRotationX(rx * D2R))
    .multiply(new Matrix4().makeRotationY(ry * D2R))
    .multiply(new Matrix4().makeTranslation(-C.x, -C.y, -C.z));
}

/** El centro de masas y el radio de giro de la pieza colocada, con los mismos
 *  pesos por muestra que `potential`, y de ahí los muelles de regularización. */
function rigOf(p: PathSample[], weight: number): Rig {
  const wOf = (i: number): number => {
    const a = i ? p[i - 1].s : p[0].s;
    const b = i + 1 < p.length ? p[i + 1].s : p[p.length - 1].s;
    return (b - a) / 2;
  };
  const C = new Vector3();
  let m = 0;
  for (let i = 0; i < p.length; i++) { const wi = wOf(i); C.addScaledVector(p[i].p, wi); m += wi; }
  if (m > 0) C.multiplyScalar(1 / m);
  let r2 = 0;
  for (let i = 0; i < p.length; i++) r2 += wOf(i) * p[i].p.distanceToSquared(C);
  const rho = Math.sqrt(m > 0 ? r2 / m : 0) || 1;
  const kt = RIGID_REG * Math.max(weight, 1e-9);
  return { C, kt, kr: kt * (rho * D2R) ** 2 };
}

/** Plantea el contacto y lo resuelve: la carga, la rigidez, el muelle, las
 *  pasadas y, si hace falta, la rampa.
 *
 *  Sale de `settle()` porque desde el 2026-09-14 hay dos llamadas: la de la
 *  carga, y la del amarre SIN carga cuando `restrain()` no ha podido sacar la
 *  barra de dentro de un apoyo. En esa segunda `w` y `tip` van a cero y lo único
 *  que queda es la barra contra el fixture, que es exactamente la pregunta. */
function solveContacts(model: Model, pins: Pin[], peds: Pedestal[], sec: Section,
                       opt: Restraint, place: (s: PathSample[]) => PathSample[],
                       path0: PathSample[], w: number, tip: number, dir: Vector3,
                       E0: number, rig: Rig | null = null): Solved {
  const doRot = !!opt.doRot;
  const nb = model.bends.length;
  const ns = doRot ? 2 * nb : nb;
  /* Con «libre», tres incógnitas más al final: tz, rx, ry. Ver «MORDAZA O
     LIBRE». Sin `rig` todo lo de abajo es la cuenta de siempre. */
  const nu = rig ? ns + 3 : ns;
  const total = path0[path0.length - 1].s;

  /* La pieza para unas incógnitas. Con mordaza, la línea que estaba escrita en
     los dos sitios del bucle. Con «libre», la forma de las estaciones se
     guarda: las columnas del jacobiano de las tres incógnitas rígidas no
     cambian ningún codo, y reconstruir la trayectoria es lo caro; mover la
     que ya hay es una multiplicación por muestra. */
  let memoU: number[] | null = null, memoP: PathSample[] = [];
  const shape = (u: number[]): PathSample[] => {
    if (!rig) return place(buildPath(withDelta(model, u, doRot), PATH_SEG).samples);
    let same = memoU !== null;
    for (let i = 0; same && i < ns; i++) same = memoU![i] === u[i];
    if (!same) {
      memoP = place(buildPath(withDelta(model, u, doRot), PATH_SEG).samples);
      memoU = u.slice(0, ns);
    }
    return placePath(rigidAt(rig.C, u[ns], u[ns + 1], u[ns + 2]), memoP);
  };

  /* El hueco con signo de un contacto. Positivo = sobra aire; negativo = el
     apoyo está metido dentro de la barra y por tanto empujando.
     El pin se mide en su punto CONGELADO, por el lado: ver gapAt(). El pedestal
     no, y es a propósito: es un poste vertical que no tiene lado, y lo que lo
     toca es el trozo de barra que le pasa por encima AHORA. Congelado, en cuanto
     la barra se desplazaba de lado el punto medido ya era otro tramo —se midió
     72 mm de aire en el congelado con la barra 21 mm dentro del pedestal— y la
     pieza lo atravesaba sin que la energía se enterase. */
  const cunas = peds.map(cradleBox);
  const gapOf = (p: PathSample[], c: Touch): number => (c.pin
    ? gapAt(p, sec, pins[c.k], c.s, c.t, c.local)
    : pedestalGap(p, sec, cunas[c.k]));

  /* La energía de la carga: −Σ F·(p·d̂). Cada muestra carga con el trozo de
     barra que le toca —medio hasta la anterior y medio hasta la siguiente— y la
     punta lleva además el empuje de prueba. */
  const potential = (p: PathSample[]): number => {
    let v = 0;
    for (let i = 0; i < p.length; i++) {
      const a = i ? p[i - 1].s : p[0].s;
      const b = i + 1 < p.length ? p[i + 1].s : p[p.length - 1].s;
      v -= w * ((b - a) / 2) * p[i].p.dot(dir);
    }
    if (tip) v -= tip * p[p.length - 1].p.dot(dir);
    return v;
  };

  /* --- rigidez de cada incógnita ----------------------------------------
     `EI/L`, la energía de un codo Δθ repartido en el tramo libre de su
     estación. Aquí el E de verdad SÍ hace falta —es lo que fija cuánto se
     cuelga— al revés que en el amarre, donde se cancelaba. Sin carga vuelve a
     cancelarse: la rigidez y el muelle crecen los dos con E.

     `I` del codo de ángulo es la de su eje de doblado, `sectionIBend()`: Iz de
     plano e Iy de canto, la misma sección en el plano que ya supone el cálculo
     de esfuerzo de `elasticReport()`. El rodado cede más que el ángulo por
     `ROT_STIFF_FAC`, que es el MISMO número que reparte el amarre en engine/pins.ts —por eso se importa
     en vez de teclearlo—; el porqué, las cifras de cuánto se aparta de la
     torsión real de la sección y qué respuesta lo va a cambiar están junto a la
     constante.

     Las unidades: `u` viaja en GRADOS, como en el amarre, así que la rigidez se
     pasa a N·mm/grado² con D2R². */
  const Ia = sectionI(sec).Iz;
  const span = stationSpans(model);
  const ejes = axisAngles(model);
  const K: number[] = [];
  for (let i = 0; i < nb; i++) {
    K.push(E0 * sectionIBend(sec, ejes[i]) / span[i] * D2R * D2R);
    if (doRot) K.push(ROT_STIFF_FAC * E0 * Ia / span[i] * D2R * D2R);
  }
  /* El sólido rígido no tiene rigidez: lo que va aquí es la regularización, y
     por eso entra también en la energía —es un muelle de verdad, aunque
     blando—: así el gradiente y Φ cuentan la misma historia. */
  if (rig) K.push(rig.kt, rig.kr, rig.kr);
  /* κ se queda en la inercia de PLANO aunque haya estaciones de canto (Iy, 11
     veces más rígidas): seguir a la más rígida endurecía el muelle 11 veces
     frente a las estaciones de plano y el caso de la palanca de la pantalla
     (un pedestal suelto tras una estación) dejaba de converger. Medido el
     2026-12-22 con la demo: con κ sobre Iy, 7 vueltas y `ok` falso; sobre Iz, 4
     vueltas y `ok`. Con la estación de canto el muelle sigue siendo ~9 000 veces
     más duro que ella. */
  const kap = CONTACT_K * E0 * Ia / Math.max(1, total ** 3);

  const elastic = (u: number[]): number => {
    let v = 0;
    for (let i = 0; i < nu; i++) v += 0.5 * K[i] * u[i] * u[i];
    return v;
  };

  /* Las pasadas: se leen los apoyos, se busca el equilibrio, y si la barra ha
     acabado dentro de un apoyo que los contactos congelados no ven, se vuelven
     a leer desde donde está y se sigue. Ver CONTACT_PASSES en pins.ts, que es
     donde está medido por qué hace falta. Con la pieza para la que se montó el
     fixture no hay segunda pasada y sale lo mismo que antes. */
  const lim = Math.max(model.tol.point, opt.tol);
  const pinsOn = opt.on ? pins : [];
  const run = (kapNow: number, start: PathSample[], u0: number[] | null,
               keep0: Touch[]): Solved => {
    let P0 = start, u1 = u0, keep = keep0, it = 0;
    for (let pass = 0; ; pass++) {
      const cs = touches(P0, sec, pins, peds, opt, keep);
      const phi = (u: number[], p: PathSample[]): number => {
        let v = elastic(u) + potential(p);
        for (const c of cs) { const q = pen(gapOf(p, c)); v += 0.5 * kapNow * q * q; }
        return v;
      };
      const pb: Problem = {
        model, sec, pins, peds, opt, place, doRot, nu, K, kap: kapNow, dir, cs, gapOf, potential, phi,
        shape, nr: rig ? 3 : 0,
      };
      const eq = equilibrium(pb, P0, u1);
      it += eq.it;
      if (pass + 1 >= CONTACT_PASSES) return { pb, eq, it };
      /* Un apoyo ciego no se persigue: su hueco no depende de nada que el solver
         pueda mover, y otra pasada daría la misma interferencia. */
      const frozen = (pin: boolean, k: number): number | null => {
        const i = cs.findIndex(c => c.pin === pin && c.k === k);
        return i < 0 ? null : eq.blind[i] ? -Infinity : gapOf(eq.P, cs[i]);
      };
      if (!contactDrift(eq.P, sec, pinsOn, peds, frozen, lim, 1e-6)) return { pb, eq, it };
      P0 = eq.P; u1 = eq.u; keep = cs;
    }
  };

  /* Con «libre» se arranca de la pieza ya pasada por `shape`: la misma
     colocación con el asentamiento a cero, para que la energía del primer
     paso y la de los siguientes salgan de la misma cuenta. */
  const start = rig ? shape(new Array<number>(nu).fill(0)) : path0;
  const directo = run(kap, start, null, []);
  const dentro = (s: Solved): number => worstPenetration(s.eq.P, sec, pinsOn, peds);
  /* Con «libre» también se tira de la rampa si la búsqueda directa se rindió:
     un hueco que salta —una cuna sembrada justo bajo un doblez lo hace,
     14 µm por una cienmilésima de grado de rodado— frena el primer paso con
     el muelle entero, y con el muelle blando se cruza. Con mordaza no se toca:
     es la cuenta de siempre. */
  if (dentro(directo) <= lim && !(rig && directo.eq.stuck)) return directo;
  /* Quedó algo metido: la rampa, desde la pieza libre. Se queda la que menos se
     mete de las dos, y las iteraciones se cuentan todas, que se gastaron. */
  let rampa: Solved | null = null, it = directo.it;
  for (const f of KAP_RAMP) {
    rampa = run(kap * f, rampa ? rampa.eq.P : start, rampa ? rampa.eq.u : null,
                rampa ? rampa.pb.cs : []);
    it += rampa.it;
  }
  /* Con «libre» y la directa rendida en el sitio, la directa no se mete en
     nada porque no se movió: compararlas por lo que se meten elegiría siempre
     la que no hizo nada. Ahí gana la rampa si llegó y cabe. */
  const rendida = !!rig && directo.eq.stuck && !!rampa && dentro(rampa) <= lim;
  const mejor = rendida || (rampa && dentro(rampa) < dentro(directo)) ? rampa! : directo;
  return { ...mejor, it };
}

/** La pieza tal como la dejan la carga y los apoyos.
 *
 *  Con la carga apagada devuelve `restrain()`: el interruptor tiene que ser
 *  demostrable, no creíble. La única excepción es que `restrain()` deje la barra
 *  METIDA dentro de un apoyo más de la tolerancia —pasa con un modelo distinto
 *  del que el fixture sujeta, que es la comparación para la que existe el
 *  programa—: entonces se resuelve el mismo contacto sin peso con el solver de
 *  la carga, y se queda el que menos se mete. Sin material tampoco inventa nada —
 *  devuelve el amarre de siempre y `noMat` puesto, para que la pantalla diga qué
 *  falta.
 *
 *  Los PINES solo entran si el amarre está puesto; los PEDESTALES entran
 *  siempre que haya carga, porque con fuerzas son lo único que hay debajo, y
 *  con el amarre puesto también sin ella, porque tampoco se pueden atravesar.
 *
 *  Los trabajos, uno por función: `solveContacts()` plantea y resuelve,
 *  `touches()` decide qué apoyos cuentan, `equilibrium()` busca el mínimo de Φ y
 *  `reactions()` reparte las fuerzas. Lo que queda aquí es decidir qué caso es y
 *  juntar el resultado.
 *
 *  @param place  la misma transformación que usa el amarre: el fixture está
 *                atornillado a la mesa y mira a la pieza donde de verdad está. */
function settleShape(model: Model, pins: Pin[], peds: Pedestal[], sec: Section,
                     opt: Restraint, mat: Mat, load: Load,
                     place: (s: PathSample[]) => PathSample[]): Settled {
  const held = () => restrain(model, opt.on ? pins : [], sec, opt, mat, place, peds);
  const doRot = !!opt.doRot;
  const nb = model.bends.length;
  const nu = doRot ? 2 * nb : nb;
  if (!load.on) return noLoad(unloaded(), pins.length, peds.length, false);

  const E0 = mat.E || 0;
  const w = lineLoad(sec, mat) * (load.g || 0);
  const tip = +load.tip || 0;
  const dir = loadDir(load);
  const path0 = place(buildPath(model, PATH_SEG).samples);
  if (!path0.length) return noLoad(held(), pins.length, peds.length, false);
  const total = path0[path0.length - 1].s;
  /* Lo que pesa se calcula ANTES de cualquier salida temprana: es un dato de la
     pieza —densidad por sección por largo, más el empuje de punta— y no una
     incógnita del solver. Salir antes con «Peso: 0.0 N» era decir que una barra
     recta no pesa. */
  const weight = Math.abs(w) * total + Math.abs(tip);

  /* Sin módulo elástico no hay rigidez que repartir, y sin densidad no hay
     peso: en cualquiera de los dos casos se devuelve el amarre de siempre y se
     dice que falta el dato, que es lo mismo que hace la flecha. */
  if (!(E0 > 0) || (!(mat.rho || 0) && !tip)) {
    return noLoad(held(), pins.length, peds.length, true, weight);
  }
  if (!w && !tip) return noLoad(held(), pins.length, peds.length, false, weight);
  /* Y sin estaciones, con mordaza, no hay incógnitas: el peso se sabe, el
     reparto no. Suelta sí las hay —las tres del sólido rígido— y una recta
     posada en sus cunas se asienta como cualquier otra pieza. */
  const sinDof = (): Settled => noLoad(held(), pins.length, peds.length, false, weight, true);
  if (load.hold !== 'free') return nu ? solved(null) : sinDof();

  /* «Libre»: ver la sección MORDAZA O LIBRE. Si no hay NADA debajo que pueda
     tocar no se busca —la pieza cae y punto—; si lo hay, se busca y se mira
     después si de verdad quedó apoyada. Caída, la cuenta con mordaza. */
  const mordaza = (): Settled => ({ ...(nu ? solved(null) : sinDof()), unstable: true });
  if (!touches(path0, sec, pins, peds, opt).length) return mordaza();
  const r = solved(rigOf(path0, weight));
  return r.unstable ? mordaza() : r;

  /** Resuelve el contacto y junta el resultado; con `rig`, la pieza suelta. */
  function solved(rig: Rig | null): Settled {
    const { pb, eq, it } = solveContacts(model, pins, peds, sec, opt, place, path0, w, tip, dir, E0, rig);
    const { u, P, stuck, blind } = eq;
    const { cs, gapOf } = pb;
    const { pinN, pedN, pinBlind, pedBlind, pene, carried } = reactions(pb, P, blind);

    const model2 = withDelta(model, u, doRot);
    const kink = kinksOf(u.slice(0, nu), nb, doRot);
    const { curv, stress, worst, worstAt } = elasticReport(kink, stationSpans(model), sec, mat, axisAngles(model));

    /* Cuánto se movió la pieza: contra la LIBRE, que es la forma que tendría sin
       fixture y sin peso. Incluye por tanto lo que hacen los pines y lo que hace
       la carga; separarlas es apagar la carga y mirar el mismo número. */
    const a = fk(model).pis, b = fk(model2).pis;
    let drop = 0, dropAt = -1;
    /* Con «libre» el movimiento se mide en la MESA y con el asentamiento
       puesto: separar «lo que cedieron las estaciones» de «lo que se movió
       entera» no es único —doblar la primera estación y girar la pieza al
       revés deja igual todo menos el primer tramo—, y lo que no depende de
       cómo se reparta es dónde acaba cada PI. */
    const Rg = rig ? rigidAt(rig.C, u[nu], u[nu + 1], u[nu + 2]) : null;
    const enMesa = (v: Vector3[], R: Matrix4 | null): Vector3[] => {
      const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
      const q = place(v.map(p => ({ p, x: X, y: Y, z: Z, s: 0 }))).map(o => o.p);
      return R ? q.map(p => p.clone().applyMatrix4(R)) : q;
    };
    const aa = Rg ? enMesa(a, null) : a, bb = Rg ? enMesa(b, Rg) : b;
    for (let i = 0; i < Math.min(aa.length, bb.length); i++) {
      const d = aa[i].distanceTo(bb[i]);
      if (d > drop) { drop = d; dropAt = i; }
    }

    const res = cs.filter(c => c.pin).map(c => gapOf(P, c));

    /* El asentamiento: la matriz, cuánto bajó el punto que más bajó, cuánto se
       movió el que más, y si con eso la pieza está apoyada o cayéndose.
       Se mide con la pieza ENTERA —la que dejan el sólido rígido y los codos
       juntos, `P`— contra la colocada sin cargar, muestra a muestra por su `s`.
       Solo con la parte rígida no: el reparto entre «se movió entera» y «cedió
       la primera estación» no es único (ver el `drop` de arriba), y medido así
       la demo sembrada salía con 0.37 mm de «asentamiento» que los codos
       deshacían. */
    let rigid = IDENT.slice(), rigidDrop = 0, unstable = false;
    if (rig && Rg) {
      rigid = Rg.elements.slice();
      let mueve = 0;
      const q = new Vector3();
      for (const s of path0) {
        q.copy(sampleAt(P, s.s).p).sub(s.p);
        rigidDrop = Math.max(rigidDrop, q.dot(dir));
        mueve = Math.max(mueve, q.length());
      }
      /* Caída: se fue más allá de donde un apoyo la puede alcanzar (REACH), o
         —con la búsqueda LLEGADA y la carga a plomo, que es cuando los apoyos
         tienen que llevarlo todo— una parte del peso no la lleva nadie.
         Una búsqueda que se rindió cerca de donde empezó NO es una caída: es
         una búsqueda que no llegó, y eso ya lo dice `ok`. Confundirlas era
         decir «se cae» de una pieza bien apoyada sobre cinco pedestales a la
         que el solver no supo terminar de asentar. */
      unstable = mueve > REACH
        || (!stuck && Math.abs(dir.z) > 0.99 && Math.abs(weight - carried) > FALL_FRAC * weight);
    }
    return {
      model: model2, kink, curv, stress, worst, worstAt,
      /* `ok` aquí quiere decir «la búsqueda llegó a un mínimo», no «todos los
         contactos cerrados»: con apoyos unilaterales, un contacto ABIERTO es una
         solución correcta y no un residuo que haya que perseguir. */
      res, ok: !stuck, iters: it,
      held: cs.filter(c => c.pin && pinN[c.k] > 0).map(c => c.k),
      pinN, pedN, pinBlind, pedBlind, pene, drop, dropAt,
      /* Con «libre», `root` deja de ser una mordaza: es lo que no lleva ningún
         apoyo —la regularización, y la parte horizontal de una carga inclinada—
         y con la pieza bien apoyada tiene que salir ≈ 0. */
      weight, carried, root: weight - carried, noMat: false, noDof: false, clash: [],
      rigid, rigidDrop, unstable,
    };
  }

  /** El amarre sin carga: `restrain()`, salvo que deje la barra metida dentro
   *  de un apoyo. Ver la cabecera de `settle()`. */
  function unloaded(): Restrained {
    const r = held();
    if (!opt.on || !nu) return r;
    const lim = Math.max(model.tol.point, opt.tol);
    const dentro = (m: Model): number =>
      worstPenetration(place(buildPath(m, PATH_SEG).samples), sec, pins, peds);
    const antes = dentro(r.model);
    if (antes <= lim) return r;
    const p0 = place(buildPath(model, PATH_SEG).samples);
    if (!p0.length) return r;
    /* Sin peso la forma no depende de E —la rigidez y el muelle crecen juntos—,
       así que un material sin módulo no impide contestar dónde queda la barra. */
    const s = solveContacts(model, pins, peds, sec, opt, place, p0, 0, 0,
                            new Vector3(0, 0, -1), mat.E || MAT_DEFAULT.E);
    const m2 = withDelta(model, s.eq.u, doRot);
    if (dentro(m2) >= antes) return r;
    const kink = kinksOf(s.eq.u, nb, doRot);
    const pinsIn = s.pb.cs.filter(c => c.pin);
    const res = pinsIn.map(c => s.pb.gapOf(s.eq.P, c));
    return {
      model: m2, kink, ...elasticReport(kink, stationSpans(model), sec, mat, axisAngles(model)),
      res, ok: !s.eq.stuck && dentro(m2) <= lim, iters: r.iters + s.it,
      /* sujetan los que quedaron tocando: sin peso no hay reacción que contar,
         y un pin que la barra dejó atrás no sujeta nada */
      held: pinsIn.filter((_, i) => res[i] <= opt.tol).map(c => c.k),
    };
  }
}

/** La pieza tal como la dejan la carga y los apoyos, y dónde no cabe.
 *
 *  Es `settleShape()` —ver su cabecera, que es donde está la física— más la
 *  lista de apoyos que se quedaron metidos dentro de la barra. Va aparte, y a la
 *  salida de TODOS los caminos, porque cualquiera de ellos puede dejar una pieza
 *  que no cabe: el amarre sin carga, la carga sin material, la búsqueda que no
 *  llegó. Con los dos interruptores apagados no hay fixture que atravesar y la
 *  lista sale vacía sin medir nada. */
export function settle(model: Model, pins: Pin[], peds: Pedestal[], sec: Section,
                       opt: Restraint = RESTRAINT_DEFAULT,
                       mat: Mat = MAT_DEFAULT,
                       load: Load = LOAD_DEFAULT,
                       place: (s: PathSample[]) => PathSample[] = s => s): Settled {
  const s = settleShape(model, pins, peds, sec, opt, mat, load, place);
  if (!opt.on && !load.on) return s;
  const lim = Math.max(model.tol.point, opt.tol);
  /* La pieza donde de verdad queda: con «libre», asentada. Con mordaza la
     matriz es la identidad y no se toca nada, ni un bit. */
  const P0 = place(buildPath(s.model, PATH_SEG).samples);
  const Rg = rigidMatrix(s);
  const P = Rg.equals(new Matrix4()) ? P0 : placePath(Rg, P0);
  return { ...s, clash: clashes(P, sec, opt.on ? pins : [], peds, lim) };
}

/** La pieza libre con los campos de la carga a cero, para cuando no hay nada
 *  que resolver. Mismo papel que `restrainedFree()` y por el mismo motivo. */
export const settledFree = (model: Model, nPin = 0, nPed = 0): Settled =>
  noLoad(restrainedFree(model), nPin, nPed, false);
