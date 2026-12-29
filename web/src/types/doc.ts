/**
 * EL DOCUMENTO — lo que se guarda en el .json y lo que sale al leerlo, mas lo
 * que cuelga de el: colocacion, cotas sueltas, piezas medidas, estadistica del
 * resorte, ajuste manual y preferencias de pantalla.
 *
 * Unidades, siempre: milimetros y GRADOS. Los radianes viven solo dentro de
 * las funciones del motor, nunca en estas estructuras ni en el JSON.
 */
import type { Vector3 } from 'three';
import type { Bend, Model, Variant, AnchorMode } from './model.ts';
import type { Comp, Lims, Load, Mat, Proc, Restraint, Deviations } from './process.ts';
import type { MachineFmt } from '../engine/machine.ts';
import type { Datum } from '../engine/datums.ts';
import type { Extras, ViewPrefs } from '../engine/extras.ts';

/* -------------------------------------------------------------- documento */

/** Marco en que se teclean coordenadas: 'world' = el taller tal cual (el 0 y
 *  sus ejes); 'base' = la BASE GIRADA: mismo 0, ejes girados por los ángulos de
 *  la colocación (como una base de usuario de robot). */
export type Frame = 'world' | 'base';

/** Colocación en el espacio. SOLO presentación: no toca ningún parámetro. */
export type Place = {
  /** índice del PI que hace de origen del giro */
  pivot: number;
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
};

/** Cota suelta: se une con el PI más cercano del modelo activo. */
export type Mark = {
  id: string;
  name: string;
  color: string;
  visible: boolean;
  x: number;
  y: number;
  z: number;
};

/** Un pedestal del fixture: dónde se para en la mesa, cuánto sube y con qué
 *  inclinación tiene la cuna.
 *
 *  Se guarda SOLO lo que alguien mide con un flexómetro en el taller. Dónde
 *  toca la barra, qué hueco queda y qué inclinación pide la pieza son cosas
 *  derivadas —salen de `pedestalFit()` cada vez que se repinta— y guardarlas
 *  sería guardar una copia que envejece en cuanto se toca un doblez. */
export type Pedestal = {
  id: string;
  name: string;
  visible: boolean;
  /** posición del pie sobre la mesa, mm */
  x: number;
  y: number;
  /** alto desde la mesa (z = TABLE_Z) hasta la cuna, mm */
  h: number;
  /** inclinación de la cuna, °. Positiva si sube en el sentido de la barra */
  tilt: number;
  /** RUMBO de la cuna en planta, medido desde +x, °. Hacia dónde mira el eje
   *  largo de la chapa.
   *
   *  Es DATO DEL FIXTURE y no una lectura, que es el motivo entero de que
   *  exista: hasta el 2026-09-21 la cuna no guardaba su rumbo y se apuntaba
   *  sola a la barra en cada repintado, así que **nunca podía salir cruzada**
   *  y el programa no sabía decir lo que un montador ve a simple vista. Es el
   *  mismo argumento que `Pin.side`, y tiene el mismo dueño: el rumbo es el
   *  que alguien atornilló, y no cambia porque la pieza se deforme.
   *
   *  Manda módulo 180: una chapa girada media vuelta es la misma chapa, así
   *  que el desajuste contra la barra se lee en (−90, 90]. */
  yaw: number;
  /** largo de la cuna a lo largo de la barra, mm. Un pedestal no apoya en un
   *  punto: apoya en un tramo, y ese tramo es lo que decide si la barra pisa
   *  el pedestal o pasa de largo por al lado */
  pad: number;
};

/** Un PIN LATERAL: un poste vertical atornillado a la mesa contra el que la
 *  barra tiene que tocar de lado.
 *
 *  A diferencia de un pedestal, que solo sostiene, un pin IMPIDE que la barra se
 *  vaya a donde la mandaría la cinemática: mientras esté puesto, cambiar un
 *  ángulo deforma la barra en vez de moverla libremente. Ver engine/pins.ts. */
export type Pin = {
  id: string;
  name: string;
  /** ¿se dibuja? Igual que en un pedestal, es cosa de la vista */
  visible: boolean;
  /** ¿SUJETA? Un pin puede estar montado y no tocar esta pieza; y se puede
   *  querer ver qué pasa sin él sin tener que borrarlo de la lista */
  hold: boolean;
  /** posición del eje del pin sobre la mesa, mm */
  x: number;
  y: number;
  /** LARGO del poste, mm: lo que mide el cilindro desde su base. Uno que se
   *  quede corto no llega a la barra y no sujeta nada, y la tabla lo dice */
  h: number;
  /** ALTURA a la que arranca la base sobre la mesa (z = TABLE_Z), mm.
   *
   *  `0` es el poste atornillado a la mesa, que es como estaban todos hasta que
   *  hizo falta esto, y por eso un archivo anterior abre igual que se guardó.
   *  Existe porque un pin alto no es lo mismo que un pin largo: para tocar una
   *  barra que pasa arriba, alargar el poste lo hace tocar también por debajo
   *  —donde a lo mejor pasa otro tramo de la pieza— mientras que levantarlo deja
   *  el contacto solo donde se quiere. Lo que sujeta el poste a esa altura —un
   *  dado, un suplemento, el cuerpo del fixture— no se modela: esto dice dónde
   *  está el cilindro, no de qué cuelga. */
  z: number;
  /** diámetro del pin, mm: la barra toca su superficie, no su eje */
  dia: number;
  /** Inclinación del poste respecto de la vertical, °. `0` = a plomo, que es
   *  como estaba todo hasta que hizo falta poder girarlos. */
  tilt: number;
  /** Hacia dónde se inclina, medido en planta desde +x, °. Sin `tilt` no
   *  significa nada: un cilindro vertical girado sobre su propio eje es el
   *  mismo cilindro. */
  yaw: number;
  /** De qué LADO de la barra está montado: +1 o −1 sobre la normal en planta,
   *  y `0` = «decídelo por la geometría».
   *
   *  Es dato del fixture y no una lectura, y ahí está el motivo de que exista.
   *  Leerlo de la forma de cada momento funciona mientras la barra esté cerca
   *  del pin, pero en cuanto un ángulo la manda MÁS ALLÁ del eje del poste, la
   *  lectura sale invertida y el solver cierra el contacto por la cara
   *  equivocada: o sea, resuelve una pieza que atravesó el pin. Lo cazó el
   *  banco del amarre con un ángulo movido 3°. Guardado, el lado es el que
   *  alguien montó y no cambia porque la pieza se deforme. */
  side: number;
};

/** CÓMO se midió una pieza. No es de dónde salió el archivo —eso es `src`—
 *  sino qué pasó por el instrumento, y por lo tanto qué es DATO y qué es
 *  derivado:
 *
 *  `'cloud'`   la pieza entera viene de puntos (CSV, simulación, escaneo): sus
 *              dobleces SON el dato. Es lo que había antes de que existiera la
 *              clave, y por eso es lo que vale cuando falta.
 *  `'angles'`  un informe externo (CMM, brazo) dio solo el ÁNGULO INTERNO entre
 *              rectas en cada doblez. El dato es `Dataset.reported`; la pieza es
 *              el TABLERO con el que se dobló (`Dataset.board`) con esos
 *              ángulos puestos. Ver engine/measure.ts.
 *
 *  Es una unión y no un booleano a propósito: vendrán más métodos (rectas
 *  sueltas, radios, …) y cada uno añade un caso aquí y en `MEAS_METHODS`. */
export type MeasMethod = 'cloud' | 'angles' | 'points';

/** LAS TRES CIFRAS de una misma pieza, que no hay que confundir:
 *
 *  · TABLERO — lo que se teclea en Modelos (la variante activa, `ST.model`).
 *    Con eso dobla la máquina, y de ahí sale la geometría teórica.
 *  · PLANO   — los ángulos internos NOMINALES del dibujo de CAD. Es el
 *    objetivo, y NO es el tablero: el tablero es lo que hay que comandar para
 *    que la pieza, con su resorte, acabe en el plano.
 *  · REPORTE — los internos medidos en la pieza física (`Dataset.reported`).
 *
 *  El lazo es: doblar con el tablero → medir → comparar reporte contra plano →
 *  corregir el tablero → otro tablero (una variante nueva).
 *
 *  `Plan` es el PLANO, y hay UNO por documento: lo comparten todas las piezas
 *  medidas y todos los tableros, porque el dibujo es el mismo para todos.
 *  Además lleva el NOMBRE de cada doblez tal como lo dice el plano o el
 *  informe —«codo A», «B3'»—, que solo se usa en la ventana de medir y en el
 *  reporte. Los dos arreglos van por índice de doblez; `''` es «sin nombre»
 *  (la pantalla pone B{i+1}) y `null` es «el plano no da este ángulo». */
export type Plan = { names: string[]; nominal: (number | null)[] };

/* ----------------------------------------------------------------- pandeo */

/** Hacia dónde se curva el material: `'T'` = contra la CARA (desvío a lo
 *  grueso, eje y local), `'W'` = contra el CANTO (desvío a lo ancho, eje z
 *  local). Las mismas letras que `Orientation`. */
export type BowDir = 'T' | 'W';
/** Forma del pandeo dentro de su tramo:
 *  · `arc`  — curvatura constante (una C). Gira todo lo que viene después.
 *  · `s`    — dos medias C opuestas. Desplaza, casi no gira.
 *  · `bump` — joroba local: sale y vuelve a la misma recta, sin giro neto. */
export type BowShape = 'arc' | 's' | 'bump';
/** Un pandeo sobre la barra RECTA, antes de doblar. Coordenada del MATERIAL:
 *  mm desde el cabo inicial sobre la longitud desarrollada. */
export type BowItem = {
  dir: BowDir;
  shape: BowShape;
  /** dónde empieza, mm desde el cabo inicial */
  at: number;
  /** largo del tramo, mm. 0 = toda la barra (desde `at` hasta el final) */
  len: number;
  /** flecha con signo, mm: la luz bajo la regla puesta sobre el tramo.
   *  + = hacia +y (cara) o +z (canto) del marco local de la barra */
  dev: number;
};
/** Un perfil de LOTE: el pandeo típico de un material. Se liga a variantes. */
export type BowProfile = {
  /** cadena 'b1', 'b2'... Se compara con === */
  id: string;
  name: string;
  /** incertidumbre de la regla, % de la flecha (±). Da la banda min–max */
  spread: number;
  items: BowItem[];
};
/** El pandeo del documento: perfiles, a qué variante va cada uno y el
 *  interruptor general. Es DATO de material, no compensación: nunca toca la
 *  variante ni el tablero. Viaja en el JSON y entra en el deshacer. */
export type BowState = {
  /** interruptor general: apagado, todos los modelos son rectos */
  on: boolean;
  profiles: BowProfile[];
  /** id de variante → id de perfil */
  link: Record<string, string>;
};

/** El tablero con el que se dobló una pieza medida por ángulos, congelado al
 *  darla de alta. `vid`/`name` dicen qué variante era; `bends` son sus
 *  dobleces EFECTIVOS (base + Δ) en ese momento. Se copian porque el tablero
 *  se sigue editando —es lo que hace el lazo— y la pieza ya está doblada: si
 *  se rehiciera contra el tablero de ahora, corregirlo movería la pieza. */
export type Board = { vid: string; name: string; bends: Bend[];
  /** los dobleces de la BASE de esa variante (sin sus Δ), congelados igual:
   *  el respaldo del plano donde no se tecleó. Falta en archivos anteriores
   *  al 2026-11-12; ahí el respaldo es `bends`, como antes. */
  base?: Bend[] };

/** UN reporte de medición de una pieza por ángulos: los internos que dio una
 *  vuelta del escáner o del goniómetro. Una pieza junta varios —la misma
 *  pieza medida varias veces, o varias piezas del mismo tablero— y lo que
 *  manda es la MEDIA por doblez de los que tienen `use` (ver
 *  `meanReported()` en engine/measure.ts). `use = false` lo deja fuera de la
 *  media sin borrarlo: un reporte dudoso se aparta y se puede recuperar. */
export type MeasReport = {
  /** nombre libre; vacío no (la pantalla y el JSON ponen R{k}) */
  name: string;
  /** internos informados, °, uno por doblez; null = sin lectura */
  vals: (number | null)[];
  /** entra en la media */
  use: boolean;
};

/** Una fila de «Medir por ángulos»: un doblez, en ÁNGULO INTERNO entre rectas
 *  —que es lo que imprimen el plano y el informe— y la recomendación en
 *  ÁNGULO DE DOBLEZ —que es lo que se teclea en el tablero—. Ver
 *  engine/measure.ts. */
export type AngleRow = {
  /** índice del doblez, desde 0 */
  i: number;
  /** nombre del doblez según el plano; `''` = sin nombre (la pantalla pone B{i+1}) */
  name: string;
  /** interno del PLANO (CAD), °; null = el plano no lo da */
  planInt: number | null;
  /** contra qué se mide: `planInt ?? boardInt` */
  refInt: number;
  /** true cuando `refInt` cayó al tablero porque el plano no da ese doblez */
  fromBoard: boolean;
  /** interno que sale del TABLERO con el que se dobló, ° */
  boardInt: number;
  /** interno informado, °; null = ese doblez no se midió */
  measInt: number | null;
  /** refInt − measInt, °. Positivo = más cerrado que el plano = SOBREDOBLADO.
   *  Es el contrario de `bowScan` y de «Comparar» (medido − diseño) */
  dev: number | null;
  /** true = la desviación media no supera el ruido entre reportes (ver
   *  `isNoise()`); null/ausente = menos de dos lecturas */
  noise?: boolean | null;
  /** |dev| <= tol.angle */
  ok: boolean | null;
  /** ángulo de doblez del tablero con el que se hizo la pieza, ° */
  board: number;
  /** ángulo de doblez que se recomienda para el tablero nuevo, ° */
  rec: number;
  /** rec − board, ° */
  recDelta: number;
  /** dispersión de los reportes promediados en este doblez: máx − mín de
   *  los internos, °. null con menos de dos lecturas */
  spread: number | null;
};

/** El informe entero: las filas y su resumen sobre las que SÍ tienen lectura.
 *  `n` cuántas, `out` cuántas fuera de tolerancia; `maxAbs`, `rms` y `mean`
 *  de `dev`, en °, y a cero si no hay ninguna. `planMissing`: cuántas de las
 *  medidas no tienen ángulo de plano y se compararon contra el tablero.
 *  `reports`: cuántos reportes se promediaron (1 si es uno solo). */
export type AngleSummary = {
  rows: AngleRow[]; n: number; maxAbs: number; rms: number; mean: number; out: number;
  planMissing: number; reports: number;
};

/** Una pieza medida tal como viaja en el JSON: solo lo que hace falta para
 *  reconstruirla, sin `dev` ni `pis`. La comparten `Doc` y `LoadedDoc`. */
export type DocDataset = {
  name: string; color: string; src: string; bends: Bend[]; tail: number;
  cmd?: Bend[];
  /** solo si no es `'cloud'`: un archivo sin la clave es una nube, como
   *  todos los anteriores a «Medir por ángulos» */
  method?: MeasMethod;
  /** los ángulos internos TAL COMO SE TECLEARON, con `null` donde no hubo
   *  lectura. Los `bends` de al lado también se guardan —una copia anterior
   *  del programa abre la misma pieza, aunque como nube—, pero al abrir manda
   *  esto: la pieza se rehace contra su tablero (`board`). */
  reported?: (number | null)[];
  /** los reportes de la pieza (ver `MeasReport`). `reported` es su media, que
   *  se sigue escribiendo para las versiones que no conocen la clave; al
   *  abrir manda esto. Sin la clave, la pieza tiene un solo reporte: `reported`. */
  reports?: MeasReport[];
  /** solo con `method === 'angles'`: el tablero con el que se dobló. Un
   *  archivo anterior no lo trae y la pieza adopta el tablero que haya al
   *  abrir. Ver `Board`. */
  board?: Board;
};

/** Una pieza medida. `model` son sus parámetros; `dev`, su comparación. */
export type Dataset = {
  /** cadena, siempre: 'ds1', 'ds2'... */
  id: string;
  name: string;
  color: string;
  visible: boolean;
  /** de dónde salió la pieza: 'sim', 'verify' o lo que dijera el archivo.
   *  Viaja en el JSON (ver Doc.datasets) y hoy nadie lo enseña; es lo único
   *  que distingue una pieza inventada por simulate() de una medida. */
  src: string;
  model: Model;
  pis: Vector3[];
  /** opcional a propósito: addDataset() crea la pieza sin `dev` y computeDev()
   *  la rellena en la línea siguiente. Todo lo que la lee después usa `dev!`. */
  dev?: Deviations | null;
  /** Si el modelo de la pieza es pandeado: la desviación completa contra la
   *  pieza PANDEADA (la misma referencia que `dev`, con el lote de su tablero).
   *  Es caché: no viaja en el JSON. Solo se LEE con «Comparar contra: Diseño +
   *  pandeo» (`devOf()` en state.ts); la compensación y el tablero leen `dev`
   *  (el diseño recto) siempre. null = no aplica. */
  devBow?: Deviations | null;
  /** EL COMANDO CON EL QUE SE FABRICÓ esta pieza, copiado al darla de alta.
   *
   *  Sin esto no se puede estimar el resorte: `sb = 1 − medido/comandado`, y el
   *  comando de ahora ya no es el de entonces en cuanto se aplica una
   *  compensación. Opcional: los archivos anteriores no lo traen y ahí solo
   *  queda suponer el comando actual. */
  cmd?: Bend[];
  /** cómo se midió; sin la clave, `'cloud'`. Ver MeasMethod */
  method?: MeasMethod;
  /** con `method === 'angles'`: los ángulos internos de la pieza, °, uno por
   *  doblez y `null` donde no hubo lectura: la MEDIA de los `reports` en uso,
   *  DERIVADA —se rehace con `syncReported()` en state.ts, nunca se teclea—.
   *  `model` sale de aquí y del tablero. */
  reported?: (number | null)[];
  /** con `method === 'angles'`: los reportes de la pieza, el DATO. Ver
   *  `MeasReport`. */
  reports?: MeasReport[];
  /** con `method === 'angles'`: el tablero con el que se dobló, congelado.
   *  La pieza es `modelFromInternal(tablero, reported)`, y por eso editar el
   *  tablero de ahora NO la mueve. Ver `Board`. */
  board?: Board;
};

/** Por qué se puede o no creer la recta de tendencia del resorte.
 *
 *  `'few'`   faltan piezas: con pocas, |r| alto es ruido y no dependencia.
 *  `'flat'`  todas se doblaron casi al mismo ángulo, o hay un solo punto
 *            lejos arrastrando la recta él solo. Sin dos niveles de ángulo
 *            poblados, la pendiente no se puede medir por definición.
 *  `'ok'`    hay con qué: la pendiente y r significan algo. */
export type SbTrend = 'ok' | 'few' | 'flat';

/** El resorte estimado de una orientación: la muestra resumida, más la recta
 *  que dice si depende del ángulo comandado. `slope` en %/° y `r` la
 *  correlación: con |r| alto, una constante única no describe el proceso.
 *
 *  `trend` es la puerta: `slope` y `r` SIEMPRE vienen calculados, pero solo
 *  se pueden creer con `trend === 'ok'`. Se separan a propósito en vez de
 *  poner ceros — así la pantalla puede decir qué FALTA para poder creerlos,
 *  que es lo accionable, en vez de callarse. */
export type SbFit = { stat: Stat; slope: number; r: number; trend: SbTrend };

/** El resorte medido, separado por orientación: de canto (W) y de plano (T)
 *  tienen constantes elásticas distintas y no se pueden mezclar. */
export type Springback = { W: SbFit; T: SbFit };

/** Resumen robusto de una muestra: mediana, MAD y el MAD escalado a sigma.
 *  Mediana y MAD porque un PI mal extraído produce un doblez absurdo y una
 *  media se lo traga entero. */
export type Stat = { med: number; mad: number; sigma: number; n: number };

/** Lo que dispersan varias piezas medidas en un mismo doblez. `n` es cuántas
 *  piezas llegaron a tener ese doblez: una pieza escaneada puede traer menos. */
export type BendStat = { angle: Stat; rot: Stat; feed: Stat; n: number };

/** Ajuste manual de la compensación, por doblez. Se guarda la DIFERENCIA. */
export type Tweak = {
  angle: number;
  rot: number;
  feed: number;
};

/** Forma del marcador de un punto en el 3D. */
export type PtShape = 'sphere' | 'cube' | 'octa' | 'cross' | 'ring';
/** Estilo de los puntos en pantalla (diámetro en mm). Va en `ui`, no en el deshacer. */
export type PtStyle = {
  nat: { shape: PtShape; size: number; show: boolean; label: boolean; opacity: number };
  ref: { shape: PtShape; size: number; color: string; label: boolean; opacity: number };
};

/** Tema e idioma. Sin localStorage, viajan en el JSON. */
export type UiPrefs = {
  theme: 'system' | 'light' | 'dark';
  lang: 'es' | 'en' | 'de';
  /** modo de trabajo; opcional, un archivo sin él abre en Modelar */
  mode?: Mode;
  ptStyle?: PtStyle;
  /** color, capas y par comparado. Ver ViewPrefs en engine/extras.ts */
  view?: Partial<ViewPrefs>;
};

/** Los cuatro trabajos del programa. No son pestañas de una tabla: cada uno se
 *  queda la pantalla entera y deja de solo lectura lo que no le toca.
 *
 *  `comp` es además el modo taller: al no haber en pantalla nada que no sea
 *  compensación, no hace falta un interruptor de bloqueo aparte. */
export type Mode = 'model' | 'meas' | 'comp' | 'study';

/**
 * Documento del esquema `barcomp/2.3`, tal como lo ESCRIBE `toDoc()`: todas las
 * claves, siempre, también las que valen lo de fábrica.
 *
 * Son requeridas a propósito. Mientras este tipo describió a la vez lo que se
 * escribe y lo que se lee, casi todo era opcional —un archivo viejo no trae la
 * mitad— y el compilador no tenía nada que vigilar: una capa nueva podía
 * quedarse fuera del guardado o del deshacer sin que nadie lo notara. Lo que se
 * LEE, con sus faltas, es `DocIn`.
 *
 * `Recta`, `L` y `Σ L` no viven aquí: son derivadas de `feed`, `radius` y los
 * ángulos, y no se guardan.
 */
export type Doc = {
  schema: string;
  saved: string;
  model: Model;
  /** lo que se manda a la máquina */
  command: Bend[];
  comp: Comp;
  proc: Proc;
  /** los umbrales con los que se juzgó esta pieza. Ver engine/lims.ts */
  lims: Lims;
  /** el perfil con el que se exporta el comando de máquina. Ver engine/machine.ts */
  mach: MachineFmt;
  /** piezas medidas: solo lo que hace falta para reconstruirlas, sin `dev` */
  datasets: DocDataset[];
  ref: string | null;
  anchor: AnchorMode;
  variants: Variant[];
  place: Place;
  /** marcos de lectura de la colocación, las cotas y los puntos de medición.
   *  Opcionales. 'piece' solo llega en archivos viejos (y sin la clave, las
   *  cotas eran 'piece'): al abrir se pasan al taller, ver applyDoc(). */
  placeFrame?: Frame;
  marksFrame?: Frame | 'piece';
  ptsFrame?: Frame | 'piece';
  /** sin `id`: se reasigna al abrir, ver fromDoc() */
  marks: { name: string; color: string; visible: boolean; x: number; y: number; z: number }[];
  /** el fixture. Sin `id`: se reasigna al abrir, igual que en `marks` */
  fixture: Omit<Pedestal, 'id'>[];
  /** los puntos de coincidencia; opcional, solo si hay */
  datums?: Datum[];
  /* (el `yaw` de cada cuna viaja desde `barcomp/2.5`; los anteriores no lo
     traen y se apuntan una vez al abrirlos) */
  /** los pines laterales. Sin `id`, por lo mismo */
  pins: Omit<Pin, 'id'>[];
  /** el amarre: si la barra se considera sujeta y con qué ajustes */
  restraint: Restraint;
  /** la carga: el peso de la pieza y el empuje con el que se la prueba */
  load: Load;
  /** el material, para pasar de deformación a esfuerzo */
  mat: Mat;
  tweak: Tweak[];
  /** el PLANO: ángulos internos del CAD y nombres de los dobleces. Opcional y
   *  solo si tiene algo: un documento sin plano sale idéntico al de antes de
   *  que existiera la clave. Ver `Plan`. */
  plan?: Plan;
  /** el pandeo del material. Opcional y solo si hay perfiles: un documento
   *  sin pandeo sale idéntico al de antes. Ver `BowState`. */
  bow?: BowState;
  ui: Required<Omit<UiPrefs, 'view'>> & Pick<UiPrefs, 'view'>;
} & Partial<Extras>;

/**
 * Un documento tal como puede LLEGAR de un archivo: el de hoy o uno de cualquier
 * versión anterior. Solo el modelo es obligatorio; lo demás lo pone `fromDoc()`
 * con el valor por defecto que reproduce cómo se comportaba ese archivo cuando
 * se guardó. Un archivo sin `lims` abre con los de fábrica, uno sin `restraint`
 * con el amarre apagado, y así cada clave.
 */
export type DocIn = Partial<Omit<Doc, 'model' | 'ui'>> & { model: Model; ui?: Partial<UiPrefs> };

/**
 * Lo que devuelve `fromDoc()`: el documento ya normalizado a la convención
 * vigente (esquema 2.1), listo para volcarse en el estado de la aplicación.
 */
export type LoadedDoc = {
  model: Model;
  /** el comando de máquina, ya convertido si el archivo era de un esquema anterior */
  command: Bend[];
  /** true si el archivo venía de una cinemática anterior y se CONVIRTIÓ */
  legacy: boolean;
  /** true si el archivo es `barcomp/2.2`: se lee tal cual, sin tocar un número,
   *  pero pudo escribirse antes o después de que `ANG_DIR`/`ROT_DIR` pasaran a
   *  −1, así que la pieza puede salir doblada al otro lado. No se convierte —
   *  ver SCHEMA_AMBIGUOUS en engine/doc.ts— pero hay que avisarlo. */
  ambiguous: boolean;
  comp: Comp;
  proc: Proc;
  /** completos y dentro de rango, venga lo que venga del archivo */
  lims: Lims;
  /** el perfil de exportación, saneado */
  mach: MachineFmt;
  datasets: DocDataset[];
  anchor: AnchorMode;
  variants: Variant[];
  ref: string | null;
  place: Place;
  placeFrame: Frame;
  /** 'piece' = cotas de un archivo viejo, aún sin pasar al taller */
  marksFrame: Frame | 'piece';
  ptsFrame: Frame;
  marks: Mark[];
  /** El fixture. El RUMBO puede faltar: un archivo anterior a `barcomp/2.5` no
   *  lo trae, y la diferencia entre «no venía» y «venía a cero» son dos
   *  fixtures distintos. Lo resuelve `setPedestals()`, que es quien tiene una
   *  pieza colocada contra la que apuntar la cuna. Ver SCHEMA_COMPAT. */
  fixture: (Omit<Pedestal, 'yaw'> & { yaw?: number })[];
  /** los puntos de coincidencia, saneados; vacío si no venían */
  datums: Datum[];
  pins: Pin[];
  restraint: Restraint;
  load: Load;
  mat: Mat;
  tweak: Tweak[];
  /** el plano, saneado; vacío si el archivo no lo traía */
  plan: Plan;
  /** el pandeo, saneado; vacío y apagado si el archivo no lo traía */
  bow: BowState;
  /** estudio, hojas, materiales, extremos, marcas y stock; vacíos si no venían */
  extras: Extras;
  /** null = el archivo no dijo nada: no se pisa la preferencia actual */
  ui: { theme: string | null; lang: string | null; mode: string | null; ptStyle: PtStyle | null;
        view: Partial<ViewPrefs> | null } | null;
};
