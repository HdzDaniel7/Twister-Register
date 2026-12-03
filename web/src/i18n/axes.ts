/* Rótulos de los ejes que se MUESTRAN. Una sola fuente de verdad.
   Las coordenadas internas (x, y, z), el JSON y los CSV no cambian: solo la
   letra (y, en el taller, el signo) que ve el usuario.

   DOS marcos, y no se mezclan:

   · PIEZA (sección, diseño, datums, gizmo): interno x (la barra) se ve Y,
     interno y (espesor) se ve Z e interno z (ancho) se ve X. Es diestro
     (Y × Z = X).

   · TALLER (colocación, cotas y puntos —en el taller o en la base girada, que
     usa las mismas letras y signos—, pines, pedestales, carga, cercanía): con la colocación en cero (ZERO_ROT) la barra va a +x del taller,
     el espesor a +z (arriba) y el ancho a −y. Para que ahí los ejes del taller
     coincidan con los de la pieza (X = ancho, Y = barra, Z = espesor, mismo
     sentido) y siga siendo diestro, el eje interno y se muestra como X con el
     signo CAMBIADO:
         mostrado.X = −w.y     mostrado.Y = w.x     mostrado.Z = w.z
     La conversión vive solo aquí (`shopShow`/`shopRead`): nada de fórmulas sueltas. */
export const PIECE_AXIS_LABEL = ['Y', 'Z', 'X'] as const;
/** Compatibilidad: el rótulo de la PIEZA (lo que se llamó siempre así). */
export const AXIS_LABEL = PIECE_AXIS_LABEL;
export type AxisKey = 'x' | 'y' | 'z';
export type AxisLetter = (typeof PIECE_AXIS_LABEL)[number];

/** Letra mostrada, por eje INTERNO del taller (x, y, z). */
export const SHOP_AXIS_LABEL = ['Y', 'X', 'Z'] as const;
/** Signo con que se muestra cada eje interno del taller. Es su propia inversa. */
export const SHOP_AXIS_SIGN = [1, -1, 1] as const;

/** Orden de PRESENTACIÓN del taller: índices internos en el orden X, Y, Z mostrado
 *  (X = −y interno, Y = x interno, Z = z interno). Los paneles iteran por él. */
export const SHOP_ORDER = [1, 0, 2] as const;

const idx = (a: number | AxisKey): number => (typeof a === 'number' ? a : a === 'x' ? 0 : a === 'y' ? 1 : 2);

/** Letra mostrada de un eje interno de la PIEZA: índice 0..2 o 'x' | 'y' | 'z'. */
export function axisLabel(a: number | AxisKey): AxisLetter {
  return PIECE_AXIS_LABEL[idx(a)];
}
/** Letra mostrada de un eje interno del TALLER. */
export function shopAxisLabel(a: number | AxisKey): string {
  return SHOP_AXIS_LABEL[idx(a)];
}

/** Valor interno del taller → el que se muestra. (+ 0 evita un «−0».) */
export function shopShow(a: number | AxisKey, v: number): number {
  return v * SHOP_AXIS_SIGN[idx(a)] + 0;
}
/** Valor tecleado en el taller → el interno. */
export function shopRead(a: number | AxisKey, v: number): number {
  return v * SHOP_AXIS_SIGN[idx(a)] + 0;
}
/** Un punto/vector interno del taller → mostrado, y al revés. */
export function shopShowXyz<T extends readonly number[]>(p: T): [number, number, number] {
  return [shopShow(0, p[0]), shopShow(1, p[1]), shopShow(2, p[2])];
}
export const shopReadXyz = shopShowXyz;
