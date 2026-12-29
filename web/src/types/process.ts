/**
 * EL PROCESO Y EL LAZO — lo que la maquina hace de mas o de menos (`Proc`), lo
 * que el lazo corrige y con que ganancias (`Comp`), y en que se aparta una
 * pieza medida de su nominal (`Deviations`).
 *
 * Unidades, siempre: milimetros y GRADOS. Los radianes viven solo dentro de
 * las funciones del motor, nunca en estas estructuras ni en el JSON.
 */
import type { Vector3 } from 'three';

/* ------------------------------------------------------ proceso y corrección */

/** Parámetros de la PIEZA VIRTUAL. Se van cuando lleguen datos reales de GOM. */
export type Proc = {
  /** recuperación elástica doblando de canto, % */
  sbW: number;
  /** recuperación elástica doblando de plano, % */
  sbT: number;
  /** deslizamiento del avance, % */
  slip: number;
  /** sesgo sistemático del eje C, ° */
  biasRot: number;
  noiseA: number;
  noiseF: number;
  noiseR: number;
  seed: number;
};

/** Ajustes del lazo: nuevo = actual + ganancia × (nominal − medido). */
export type Comp = {
  /** Consumir la MEDIANA de las piezas medidas visibles en vez de la activa.
   *  Opcional: los archivos anteriores no la traen y siguen abriendo con el
   *  comportamiento de siempre, que es compensar contra una sola pieza. */
  batch?: boolean;
  gainW: number;
  gainT: number;
  doAngle: boolean;
  doRot: boolean;
  doFeed: boolean;
  /** Ganancias propias del rodado y del avance. Antes el rodado se corregía
   *  entero (ganancia 1.0, justo lo que se prohíbe para el ángulo) y el avance
   *  usaba `gainW`/`gainT`, que son constantes de recuperación elástica y no
   *  tienen nada que ver con el deslizamiento. Opcionales: un archivo anterior
   *  abre con los valores por defecto. */
  gainR?: number;
  gainF?: number;
  /** BANDA MUERTA, en grados y mm. Por debajo de esto la diferencia contra el
   *  nominal es ruido de medición, y corregirla es perseguirlo. 0 = apagada. */
  dead?: number;
  deadFeed?: number;
  /** Tope de corrección por ciclo, en grados y mm. Un salto mayor que esto no
   *  es una desviación de proceso: es un dato malo o un doblez que cruzó de
   *  rama. Se recorta y se sigue, en vez de mandarlo a la máquina. 0 = sin
   *  tope. */
  maxStep?: number;
  maxStepFeed?: number;
};

/** LOS UMBRALES QUE JUZGAN. Ver `engine/lims.ts`: qué significa cada uno, de
 *  qué respuesta depende y entre qué valores se admite.
 *
 *  Van en el documento y no en el código para que el taller los ajuste cuando
 *  se mida σ, y para que un archivo guardado diga con qué umbrales se juzgó esa
 *  pieza. Ninguno toca la cinemática: deciden qué se rechaza y de qué dato se
 *  desconfía, no dónde cae un PI. */
export type Lims = {
  /** desvío mínimo (°) para creerle el eje a un doblez MEDIDO; 0 = creerle siempre */
  axisMin: number;
  /** distancia mínima (mm) entre dos PI de un archivo importado; 0 = no mirar */
  piMin: number;
  /** fracción mínima del paso nominal para aceptar la escala de una nube; 0 = no mirar */
  scaleMin: number;
  /** recta mínima (mm) entre tangencias para que quepan los herramentales */
  straightMin: number;
  /** radio mínimo de un TUBO, en diámetros exteriores; 0 = no vigiles esto */
  tubeRfac: number;
  /** radio INTERIOR mínimo de una barra MACIZA, en veces la medida que queda en
   *  el plano de doblado; 0 = no vigilar. Es un aviso de material, no frena la
   *  fabricación. PROVISIONAL: ver engine/lims.ts */
  solidRfac: number;
};

/** EL MATERIAL de la barra. Solo hace falta para pasar de deformación a
 *  ESFUERZO: la forma que toma una barra sujeta no depende de E (ver la
 *  cabecera de engine/pins.ts). PROVISIONAL hasta que llegue el certificado. */
export type Mat = {
  /** módulo elástico, MPa */
  E: number;
  /** límite elástico, MPa. Pasarlo significa que la pieza no vuelve al soltarla */
  yield: number;
  /** densidad, kg/m³. Solo la usa la flecha por gravedad: el peso propio de la
   *  barra. Opcional — un archivo anterior abre sin ella y la flecha dice que
   *  falta el dato en vez de inventarse un número. */
  rho?: number;
  /** factor de ajuste de la recuperación elástica ESTIMADA (engine/springest.ts):
   *  1 = la teórica. Opcional: un archivo anterior abre con 1. NO entra en la
   *  física del amarre ni de la carga; solo escala la estimación. */
  sbFac?: number;
};

/** EL AMARRE: qué se hace con los pines laterales. Ver engine/pins.ts. */
export type Restraint = {
  /** ¿la barra está sujeta? Apagado, el programa se comporta exactamente como
   *  si los pines no existieran, y hay una prueba de que los PI son idénticos */
  on: boolean;
  /** ¿el rodado también cede, o solo el ángulo? */
  doRot: boolean;
  /** tolerancia de contacto, mm */
  tol: number;
  /** amortiguación del reparto entre estaciones: 0 lo concentra, 1 lo reparte */
  damp: number;
  /** iteraciones del solver */
  iters: number;
  /** ¿se mide contra la barra SUJETA o contra la LIBRE?
   *
   *  Nació decidiendo solo contra qué forma de la REFERENCIA se comparaban los
   *  demás modelos, y esa media medida era el problema: el taller elegía
   *  «sujeta» y el fixture, los pines y las cotas seguían contestando sobre la
   *  barra libre, así que la pantalla mezclaba dos piezas distintas sin decirlo.
   *  Hoy es UN solo interruptor y manda sobre todo lo que lee la forma de la
   *  pieza —las dos tablas del fixture y del amarre, las cotas, el sembrado, la
   *  flecha, el color de los apoyos en el 3D y las cifras de cada tarjeta de
   *  modelo—. Ver `shownModel()` en state.ts, que es donde se decide una vez.
   *
   *  Las dos respuestas siguen siendo legítimas y contestan preguntas distintas:
   *  la libre dice en qué se diferencian los DISEÑOS y dónde estaría la pieza
   *  sin nada que la sujetara; la sujeta, en qué se diferencian las piezas que
   *  van a salir del fixture. Lo que no puede pasar es que media pantalla
   *  conteste una y media la otra.
   *
   *  Lo que NO mueve, y es a propósito: dónde se COLOCA la pieza. El anclaje se
   *  mide siempre contra la referencia libre, porque la forma sujeta depende del
   *  fixture y anclar contra ella cierra un lazo —mover un pedestal recorría la
   *  barra entera—. Ver `refModelFree()` y `placeAt()` en state.ts.
   *
   *  Opcional: un archivo anterior a la opción abre midiendo contra la barra
   *  SUJETA, que es la que de verdad hay encima del fixture. */
  refHeld?: boolean;
};

/** LA CARGA: el peso propio de la pieza, y el empuje con el que se la prueba.
 *  Ver engine/load.ts — y sobre todo el punto ciego que ahí queda escrito. */
export type Load = {
  /** ¿la pieza tiene peso? Apagada, el programa da exactamente lo que daba
   *  antes de que esto existiera, y hay una prueba que lo compara PI a PI */
  on: boolean;
  /** múltiplo de la gravedad. 1 = el peso de verdad; 0 = ingravidez */
  g: number;
  /** hacia dónde tira la carga. (0,0,−1) es abajo, que es lo que hace la
   *  gravedad; se puede apuntar a otro lado para empujar la pieza contra un
   *  amarre concreto y ver si aguanta */
  dx: number;
  dy: number;
  dz: number;
  /** empuje extra en el extremo libre, N, en la misma dirección */
  tip: number;
  /** CÓMO está sujeta la pieza mientras pesa.
   *
   *  · `'clamp'` —mordaza— es lo de siempre: el primer extremo queda EMPOTRADO
   *    donde lo deja la colocación y lo que los apoyos no llevan lo aguanta él
   *    (`root`). Es el fixture con mordaza que el taller confirmó.
   *  · `'free'` —libre— suelta la pieza: antes de flectar se ASIENTA como un
   *    sólido rígido sobre las cunas (baja, cabecea y se ladea hasta apoyar), y
   *    el peso entero lo tienen que llevar los apoyos.
   *
   *  Opcional en el tipo por los archivos de antes: `normLoad()` lo rellena con
   *  `'clamp'`, que es exactamente como se comportaban. */
  hold?: 'clamp' | 'free';
};

/** Lo que devuelve `deviations()`: una pieza medida contra su nominal. */
export type Deviations = {
  /** los PI de la medida, ya alineados según el datum */
  pis: Vector3[];
  /** distancia PI a PI, mm */
  point: number[];
  angle: number[];
  rot: number[];
  feed: number[];
  /** desviación del DESVÍO TOTAL del doblez, °. El número honesto */
  theta: number[];
  rms: number;
  maxA: number;
  /** desviación del extremo libre, mm */
  tip: number;
  /** cuántos dobleces tienen alguna componente fuera de tolerancia */
  out: number;
};
