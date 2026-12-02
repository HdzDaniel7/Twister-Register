/* Rótulos de los ejes que se MUESTRAN. Una sola fuente de verdad.
   Las coordenadas internas (x, y, z), el JSON y los CSV no cambian: solo la
   letra que ve el usuario. Interno x (la barra) se ve Y, interno y (espesor)
   se ve Z e interno z (ancho) se ve X. En la posición cero de la colocación
   (ZERO_ROT) el espesor «Z» apunta arriba y el ancho «X» queda horizontal. */
export const AXIS_LABEL = ['Y', 'Z', 'X'] as const;
export type AxisKey = 'x' | 'y' | 'z';
export type AxisLetter = (typeof AXIS_LABEL)[number];

/** Letra mostrada de un eje interno: índice 0..2 o 'x' | 'y' | 'z'. */
export function axisLabel(a: number | AxisKey): AxisLetter {
  const i = typeof a === 'number' ? a : a === 'x' ? 0 : a === 'y' ? 1 : 2;
  return AXIS_LABEL[i];
}
