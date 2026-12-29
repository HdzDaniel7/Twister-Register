/* Textos del lote. */
import { feature } from './feature.ts';

export const lot = feature({
  ltTitle: 'Lote', ltHelp: 'Las piezas medidas visibles, en el orden en que están (cámbialo con ↑ ↓: es el del documento). Por doblez se compara el ángulo interno con el diseño y la tolerancia del modelo. Cpk desde 5 piezas. «Deriva»: la tendencia es mayor que su propio ruido. En la gráfica, un cuadrado es una pieza fuera de tolerancia.',
  ltEmpty: 'Sin piezas medidas visibles.', ltGoMeas: 'Ir a Medir',
  ltByBend: 'Por doblez', ltBySec: 'Por sección', ltNoSec: 'Sin secciones definidas.',
  ltItem: 'Medida', ltPlot: 'Piezas', ltN: 'n', ltMean: 'Media', ltSd: 'σ', ltMin: 'Mín', ltMax: 'Máx', ltOut: 'Fuera', ltCpk: 'Cpk', ltTrend: 'Tendencia /pieza',
  ltFew: 'n<5', ltNoSd: 'σ=0', ltNoTol: 'sin tol.', ltUp: 'sube', ltDown: 'baja',
  ltUpOf: 'Subir {n}', ltDnOf: 'Bajar {n}', ltChart: 'Valores de {n} pieza por pieza',
  ltCopy: 'Copiar tabla', ltCopied: 'Tabla copiada.', ltNoCopy: 'El navegador no dejó copiar.',
}, {
  ltTitle: 'Batch', ltHelp: 'The visible measured parts, in their current order (change it with ↑ ↓: it is the document order). Per bend, the inside angle is compared with the design and the model tolerance. Cpk from 5 parts. “Drift”: the trend is larger than its own noise. In the plot, a square is a part out of tolerance.',
  ltEmpty: 'No visible measured parts.', ltGoMeas: 'Go to Measure',
  ltByBend: 'By bend', ltBySec: 'By section', ltNoSec: 'No sections defined.',
  ltItem: 'Measurement', ltPlot: 'Parts', ltN: 'n', ltMean: 'Mean', ltSd: 'σ', ltMin: 'Min', ltMax: 'Max', ltOut: 'Out', ltCpk: 'Cpk', ltTrend: 'Trend /part',
  ltFew: 'n<5', ltNoSd: 'σ=0', ltNoTol: 'no tol.', ltUp: 'rising', ltDown: 'falling',
  ltUpOf: 'Move {n} up', ltDnOf: 'Move {n} down', ltChart: 'Values of {n}, part by part',
  ltCopy: 'Copy table', ltCopied: 'Table copied.', ltNoCopy: 'The browser did not allow copying.',
}, {
  ltTitle: 'Los', ltHelp: 'Die sichtbaren Messteile in ihrer Reihenfolge (mit ↑ ↓ ändern: es ist die des Dokuments). Je Biegung wird der Innenwinkel mit Konstruktion und Modelltoleranz verglichen. Cpk ab 5 Teilen. „Drift“: der Trend ist größer als sein Rauschen. Im Diagramm ist ein Quadrat ein Teil außerhalb der Toleranz.',
  ltEmpty: 'Keine sichtbaren Messteile.', ltGoMeas: 'Zum Messen',
  ltByBend: 'Je Biegung', ltBySec: 'Je Abschnitt', ltNoSec: 'Keine Abschnitte definiert.',
  ltItem: 'Messgröße', ltPlot: 'Teile', ltN: 'n', ltMean: 'Mittel', ltSd: 'σ', ltMin: 'Min', ltMax: 'Max', ltOut: 'Außerhalb', ltCpk: 'Cpk', ltTrend: 'Trend /Teil',
  ltFew: 'n<5', ltNoSd: 'σ=0', ltNoTol: 'ohne Tol.', ltUp: 'steigt', ltDown: 'fällt',
  ltUpOf: '{n} nach oben', ltDnOf: '{n} nach unten', ltChart: 'Werte von {n} je Teil',
  ltCopy: 'Tabelle kopieren', ltCopied: 'Tabelle kopiert.', ltNoCopy: 'Der Browser hat das Kopieren nicht erlaubt.',
}, ['ltN', 'ltSd', 'ltCpk', 'ltMin', 'ltMax', 'ltNoSd', 'ltFew']);
